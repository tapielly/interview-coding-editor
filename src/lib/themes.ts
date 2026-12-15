/// <reference lib="es2022.intl" />
import { Code, Doc, Interview, MemoKind, PREMISE_FIELDS, Premises, Tag, Theme, ThemeExtract, Utterance } from '../types'
import { boldSpan } from './exporters'
import { extractText, uniqueExtracts } from './analysis'

export interface Extract extends Pick<ThemeExtract, 'role' | 'note' | 'include'> {
  tag: Tag
  utterance: Utterance
  interview: Interview
  code: Code
  via: 'code' | 'added'
}

// 一覧とレポートでは発話の突き合わせ・並べ替えを全テーマで共有する。
export function indexExtracts(doc: Doc) {
  const utterances = new Map(doc.utterances.map(u => [u.id, u]))
  const interviews = new Map(doc.interviews.map(i => [i.id, i]))
  const codes = new Map(doc.codes.map(c => [c.id, c]))
  // 複数の発話にまたがる抜粋は、先頭のタグを代表にして1件として扱う
  const tags = uniqueExtracts(doc.tags).flatMap(tag => {
    if (tag.status === 'rejected') return []
    const utterance = utterances.get(tag.utterance_id)
    const interview = utterance && interviews.get(utterance.interview_id)
    const code = codes.get(tag.code_id)
    return utterance && interview && code ? [{ tag, utterance, interview, code }] : []
  }).sort((a, b) => a.interview.code.localeCompare(b.interview.code) || a.utterance.index - b.utterance.index)

  return (theme_id: string, withAvailable = false) => {
    const theme = doc.themes.find(t => t.id === theme_id)
    const members = new Set(theme?.member_code_ids)
    const overrides = new Map(doc.theme_extracts.filter(x => x.theme_id === theme_id).map(x => [x.tag_id, x]))
    const included: Extract[] = [], excluded: Extract[] = [], available: Extract[] = []
    if (!theme) return { included, excluded, available }
    for (const row of tags) {
      const x = overrides.get(row.tag.id)
      const via = members.has(row.code.id) ? 'code' : 'added'
      if (!withAvailable && via === 'added' && x?.include == null) continue
      const item: Extract = { tag: row.tag, utterance: row.utterance, interview: row.interview, code: row.code,
        via, role: x?.role ?? '', note: x?.note ?? '', include: x?.include ?? null }
      if (item.include ?? (via === 'code')) included.push(item)
      else {
        if (item.include === false) excluded.push(item)
        if (withAvailable && row.tag.status === 'confirmed') available.push(item)
      }
    }
    return { included, excluded, available }
  }
}

export function themeExtracts(doc: Doc, theme_id: string) {
  return indexExtracts(doc)(theme_id).included
}

export function excludedExtracts(doc: Doc, theme_id: string) {
  return indexExtracts(doc)(theme_id).excluded
}

export function extractContext(doc: Doc, utterance_id: string, before: number, after: number) {
  const current = doc.utterances.find(u => u.id === utterance_id)
  if (!current) return []
  const rows = doc.utterances.filter(u => u.interview_id === current.interview_id).sort((a, b) => a.index - b.index)
  const i = rows.indexOf(current)
  return rows.slice(Math.max(0, i - before), i + after + 1)
}

// 抜粋を表示するための行。複数の発話にまたがる抜粋は全部の発話を含め、前後に context 発話ずつ足す
export function extractLines(doc: Doc, tag: Tag, context = 0): Array<{ u: Utterance; member: boolean; span: [number, number] | null }> {
  const members = new Map((tag.group_id ? doc.tags.filter(t => t.group_id === tag.group_id && t.code_id === tag.code_id) : [tag]).map(t => [t.utterance_id, t]))
  const first = doc.utterances.find(u => u.id === tag.utterance_id)
  if (!first) return []
  const rows = doc.utterances.filter(u => u.interview_id === first.interview_id).sort((a, b) => a.index - b.index)
  const idx = rows.map((u, i) => (members.has(u.id) ? i : -1)).filter(i => i >= 0)
  if (idx.length === 0) return []
  return rows.slice(Math.max(0, idx[0] - context), idx[idx.length - 1] + context + 1)
    .map(u => ({ u, member: members.has(u.id), span: members.get(u.id)?.span ?? null }))
}

// 循環を閉じる辺だけを無視し、親から順に深さを付けて返す。
export function themeTree(doc: Doc) {
  const parents = new Map<string, string>()
  const ids = new Set(doc.themes.map(t => t.id))
  for (const t of doc.themes) {
    if (!t.parent_id || !ids.has(t.parent_id)) continue
    let p: string | undefined = t.parent_id
    while (p && p !== t.id) p = parents.get(p)
    if (!p) parents.set(t.id, t.parent_id)
  }
  const rows: { theme: Theme; depth: number; parentId: string | null }[] = []
  function visit(parentId: string | null, depth: number) {
    for (const theme of doc.themes) {
      if ((parents.get(theme.id) ?? null) !== parentId) continue
      rows.push({ theme, depth, parentId })
      visit(theme.id, depth + 1)
    }
  }
  visit(null, 0)
  return rows
}

export function extractSpread(rows: Extract[]) {
  function count(tension: boolean) {
    const matches = rows.filter(x => (x.role === 'tension') === tension)
    return { interviews: new Set(matches.map(x => x.interview.id)).size, count: matches.length }
  }
  return { support: count(false), tension: count(true) }
}

export function themeSpread(doc: Doc, theme_id: string) {
  return extractSpread(themeExtracts(doc, theme_id))
}

export function domainSummaryHints(theme: Theme, premises: Premises) {
  const hints: string[] = []
  const name = theme.label.trim()
  // 日本語の分かち書きにはブラウザ標準の Segmenter を使う。
  const singleWord = 'Segmenter' in Intl
    ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(name)].filter(part => part.isWordLike).length === 1
    : /^(?:[一-龯々]{1,8}|[ァ-ヶー]+|[ぁ-ん]{1,5}|[\w-]+)$/.test(name)
  if (singleWord ||
      /(?:の種類|の利点|の欠点|について|に関する)$|^(?:種類|利点|欠点|について|に関する)/.test(name)) {
    hints.push('話題の名前から一歩進めると、このテーマが言いたいことは何ですか？')
  }
  const clean = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
  const label = clean(name)
  if (label && premises.interview_questions?.split('\n').some(line => {
    const q = clean(line)
    if (!q) return false
    if (q === label || (label.length >= 2 && q.includes(label))) return true
    const pairs = Array.from(label.slice(1), (_, i) => label.slice(i, i + 2))
    return pairs.length >= 3 && pairs.filter(pair => q.includes(pair)).length >= pairs.length * 0.7
  })) hints.push('参加者に尋ねた質問と重なる部分を、語りから読み取った意味で言い換えるとどうなりますか？')
  if (!theme.concept?.trim()) hints.push('抜粋を結びつける中心となる概念を、どんな一文で表せますか？')
  return hints
}

export const memoKinds: [MemoKind, string][] = [
  ['reading', '最初の読み'], ['alt', '別の読み'], ['premise', 'そう読んだ自分の前提'], ['', 'ただのメモ'],
]

export function premisesToMarkdown(doc: Doc) {
  return ['# 分析の前提', ...PREMISE_FIELDS.flatMap(f => ['## ' + f.label, doc.premises[f.key] || '—'])].join('\n\n') + '\n'
}

export function journalToMarkdown(doc: Doc) {
  const entries = [...doc.journal].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return ['# 分析日誌', ...entries.flatMap(e => [
    '## ' + e.created_at + (e.kind === 'log' ? ' 自動記録' : ' 日誌'), e.text,
  ])].join('\n\n') + '\n'
}

function quote({ interview, utterance: u, tag, note }: Extract, doc: Doc) {
  const source = [interview.code, u.start_time, u.speaker]
  if (tag.status === 'candidate') source.push('候補タグ')
  const text = (tag.group_id ? extractText(doc, tag).text : boldSpan(u.text, tag.span)).replace(/\n/g, ' ')
  return '- ' + (u.starred ? '★' : '') + source.join('・') + '　' + text + (note ? '\n  - ' + note.replace(/\n/g, '\n    ') : '')
}

export function themeReportMarkdown(doc: Doc) {
  const lines = ['# テーマ別レポート']
  const tree = themeTree(doc)
  const resolve = indexExtracts(doc)
  for (const { theme: t } of tree) {
    const children = tree.filter(r => r.parentId === t.id).map(r => r.theme.label)
    lines.push('', '## ' + t.label, '')
    for (const [label, value] of [
      ['中心概念', t.concept], ['定義', t.definition], ['何であるか', t.includes],
      ['何でないか', t.excludes], ['RQ への貢献', t.rq_contribution], ['サブテーマ', children.join('、')],
    ]) lines.push('- ' + label + '：' + (value || '—').replace(/\n/g, '\n  '))
    if (t.rationale) lines.push('- コードを束ねた理由：' + t.rationale)
    const { included } = resolve(t.id)
    const priority = (x: Extract) => Number(x.utterance.starred || x.role === 'support')
    const support = included.filter(x => x.role !== 'tension').sort((a, b) => priority(b) - priority(a))
    lines.push('', '### 支持する抜粋（未設定を含む）', '', ...support.slice(0, 5).map(x => quote(x, doc)))
    lines.push('', '### 緊張・反例の抜粋', '', ...included.filter(x => x.role === 'tension').map(x => quote(x, doc)))
    lines.push('', '### 解釈メモ', '')
    for (const [kind, label] of memoKinds) {
      for (const m of doc.memos) {
        if (m.target === 'theme' && m.target_id === t.id && (m.kind ?? '') === kind)
          lines.push('- ' + label + '：' + m.text.replace(/\n/g, '\n  '))
      }
    }
  }
  return lines.join('\n') + '\n'
}
