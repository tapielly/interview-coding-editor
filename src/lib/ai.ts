// ===== AI 補助（仕様書 §2.6）：候補タグを Claude API に出させる =====
// 返ってきたものは全て status=candidate で入れる。API キーは設定画面に置き、コードに埋めない。
import Anthropic from '@anthropic-ai/sdk'
import { Code, Utterance } from '../types'

export interface AiSuggestion {
  utterance_id: string
  code_id: string
  reason: string
}

const SYSTEM = `あなたは質的研究（テーマ分析）の補助者です。インタビューの発話に、与えられたコードブックのコードを候補として付けます。
- 付けるべきコードがない発話には何も付けない。
- 1発話に複数付けてよい。
- 推測を広げず、発話の内容に直接根拠があるものだけ。
- 必ず次の JSON だけを返す（前後に説明文を付けない）:
{"suggestions":[{"utterance_id":"...","code_id":"...","reason":"短い根拠"}]}`

export async function suggestTags(opts: {
  apiKey: string
  model: string
  codes: Code[]
  utterances: Utterance[]
  context?: string
}): Promise<AiSuggestion[]> {
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true })
  const codebook = opts.codes
    .map((c) => `- code_id=${c.id} [${c.short_id}] ${c.label}${c.description ? '：' + c.description : ''}（${c.group}）`)
    .join('\n')
  const utts = opts.utterances
    .map((u) => `<utt id="${u.id}" time="${u.start_time}" speaker="${u.speaker}">${u.text}</utt>`)
    .join('\n')
  const user = `# コードブック\n${codebook}\n\n${opts.context ? `# インタビューの背景\n${opts.context}\n\n` : ''}# 発話\n${utts}`

  const res = await client.messages.create({
    model: opts.model,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  })
  if (res.stop_reason === 'refusal') throw new Error('モデルが応答を拒否しました')
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) throw new Error('JSON が見つかりません: ' + text.slice(0, 200))
  const parsed = JSON.parse(m[0]) as { suggestions?: AiSuggestion[] }
  const validCodes = new Set(opts.codes.map((c) => c.id))
  const validUtts = new Set(opts.utterances.map((u) => u.id))
  return (parsed.suggestions ?? []).filter((s) => validCodes.has(s.code_id) && validUtts.has(s.utterance_id))
}

// 候補の承認率（コード別）
export function approvalRates(tags: Array<{ code_id: string; origin: string; status: string }>) {
  const m = new Map<string, { confirmed: number; rejected: number; candidate: number }>()
  for (const t of tags) {
    if (t.origin !== 'ai') continue
    const e = m.get(t.code_id) ?? { confirmed: 0, rejected: 0, candidate: 0 }
    e[t.status as 'confirmed' | 'rejected' | 'candidate'] += 1
    m.set(t.code_id, e)
  }
  return m
}

// ===== 書き起こしの誤字修正の提案 =====
// 返ってきた修正は「提案」として並べ、人が1件ずつ適用する。
export interface TypoSuggestion {
  utterance_id: string
  text: string // 修正後の本文（全文）
  reason: string
}

const TYPO_SYSTEM = `あなたは日本語インタビューの書き起こし（Zoom の自動書き起こし）の校正者です。
直すのは次だけ：誤変換・同音異義語の取り違え・聞き間違いと思われる語・明らかな脱字や重複・固有名詞の表記ゆれ。
直さないもの：言い回し・話し言葉のくだけた表現・フィラー（「えっと」「まあ」など）・句読点の好み・敬語の統一。意味や内容は絶対に変えない。
自信のない箇所は直さない。直す発話だけを、修正後の本文を丸ごと入れて返す。
必ず次の JSON だけを返す（前後に説明文を付けない）:
{"corrections":[{"utterance_id":"...","text":"修正後の本文（全文）","reason":"どこをどう直したか（短く）"}]}`

export async function suggestCorrections(opts: {
  apiKey: string
  model: string
  utterances: Utterance[]
  glossary?: string // 固有名詞など
}): Promise<TypoSuggestion[]> {
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true })
  const utts = opts.utterances.map((u) => `<utt id="${u.id}" speaker="${u.speaker}">${u.text}</utt>`).join('\n')
  const user = `${opts.glossary ? `# 固有名詞・用語（この表記に合わせる）\n${opts.glossary}\n\n` : ''}# 発話\n${utts}`
  const res = await client.messages.create({
    model: opts.model,
    max_tokens: 16000,
    system: TYPO_SYSTEM,
    messages: [{ role: 'user', content: user }],
  })
  if (res.stop_reason === 'refusal') throw new Error('モデルが応答を拒否しました')
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) throw new Error('JSON が見つかりません: ' + text.slice(0, 200))
  const parsed = JSON.parse(m[0]) as { corrections?: TypoSuggestion[] }
  const byId = new Map(opts.utterances.map((u) => [u.id, u]))
  return (parsed.corrections ?? []).filter((c) => {
    const u = byId.get(c.utterance_id)
    return u && typeof c.text === 'string' && c.text.trim() && c.text !== u.text
  })
}
