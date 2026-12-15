// ===== 集計・類似・統合（仕様書 §2.3, §2.4） =====
import { Code, Doc, Tag, Theme, Utterance } from '../types'

export type CountMode = 'confirmed' | 'candidate'

export function isCounted(t: Tag): boolean {
  return t.status === 'confirmed'
}

// 複数の発話にまたがる抜粋は、同じ group_id を持つタグの集まり。数えるときは1件として扱う
export function extractKey(t: Tag): string {
  return t.group_id ? `${t.code_id}|${t.group_id}` : t.id
}
// 抜粋ごとに代表のタグを1つだけ残す（並びは元のまま）
export function uniqueExtracts(tags: Tag[]): Tag[] {
  const seen = new Set<string>()
  const out: Tag[] = []
  for (const t of tags) {
    const k = extractKey(t)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
  }
  return out
}
// 抜粋の本文。複数の発話にまたがるときは、発話の順につないで返す
export function extractText(doc: Doc, tag: Tag): { text: string; utterances: Utterance[] } {
  const utts = new Map(doc.utterances.map((u) => [u.id, u]))
  const members = tag.group_id ? doc.tags.filter((t) => t.group_id === tag.group_id && t.code_id === tag.code_id) : [tag]
  const rows = members.map((t) => ({ t, u: utts.get(t.utterance_id) })).filter((r): r is { t: Tag; u: Utterance } => !!r.u).sort((a, b) => a.u.index - b.u.index)
  const parts: string[] = []
  let last = ''
  for (const { t, u } of rows) {
    const body = t.span ? u.text.slice(t.span[0], t.span[1]) : u.text
    parts.push(rows.some((r) => r.u.speaker !== rows[0].u.speaker) && u.speaker !== last ? `${u.speaker}：${body}` : body)
    last = u.speaker
  }
  return { text: parts.join(' '), utterances: rows.map((r) => r.u) }
}

// コード別タグ数（全体）
export function countByCode(tags: Tag[]): Map<string, { confirmed: number; candidate: number }> {
  const m = new Map<string, { confirmed: number; candidate: number }>()
  for (const t of uniqueExtracts(tags.filter((x) => x.status !== 'rejected'))) {
    if (t.status === 'rejected') continue
    const e = m.get(t.code_id) ?? { confirmed: 0, candidate: 0 }
    if (t.status === 'confirmed') e.confirmed += 1
    else e.candidate += 1
    m.set(t.code_id, e)
  }
  return m
}

export interface MatrixCell {
  confirmed: number
  candidate: number
  tag_ids: string[]
}

// マトリクス：行＝コード（または Theme）、列＝インタビュー
export function buildMatrix(
  doc: Doc,
  rows: Array<{ id: string; code_ids: string[] }>,
): Map<string, Map<string, MatrixCell>> {
  const uttToInterview = new Map<string, string>()
  for (const u of doc.utterances) uttToInterview.set(u.id, u.interview_id)
  const codeToRows = new Map<string, string[]>()
  for (const r of rows) for (const cid of r.code_ids) codeToRows.set(cid, [...(codeToRows.get(cid) ?? []), r.id])
  const out = new Map<string, Map<string, MatrixCell>>()
  for (const r of rows) out.set(r.id, new Map())
  for (const t of uniqueExtracts(doc.tags.filter((x) => x.status !== 'rejected'))) {
    if (t.status === 'rejected') continue
    const iv = uttToInterview.get(t.utterance_id)
    if (!iv) continue
    for (const rid of codeToRows.get(t.code_id) ?? []) {
      const row = out.get(rid)!
      const cell = row.get(iv) ?? { confirmed: 0, candidate: 0, tag_ids: [] }
      if (t.status === 'confirmed') cell.confirmed += 1
      else cell.candidate += 1
      cell.tag_ids.push(t.id)
      row.set(iv, cell)
    }
  }
  return out
}

export function codeRows(codes: Code[]) {
  return codes.map((c) => ({ id: c.id, code_ids: [c.id] }))
}

export function themeRows(themes: Theme[]) {
  return themes.map((t) => ({ id: t.id, code_ids: t.member_code_ids }))
}

// ---- 似たタグ ----
export interface SimilarCode {
  code_id: string
  cooccur: number // 同じ発話に付いた回数
  label_overlap: number // ラベルの語の重なり
  score: number
}

export type SimilarityFn = (doc: Doc, code: Code) => SimilarCode[]

function tokens(label: string): Set<string> {
  // 日本語ラベルは文字 bigram、英数は語単位
  const s = new Set<string>()
  const cleaned = label.replace(/[（）()／/・、。「」\s]/g, '')
  for (let i = 0; i < cleaned.length - 1; i++) s.add(cleaned.slice(i, i + 2))
  for (const w of label.match(/[A-Za-z0-9]+/g) ?? []) s.add(w.toLowerCase())
  return s
}

export const similarByCooccurrenceAndLabel: SimilarityFn = (doc, code) => {
  const byUtt = new Map<string, Set<string>>()
  for (const t of doc.tags) {
    if (t.status === 'rejected') continue
    const s = byUtt.get(t.utterance_id) ?? new Set()
    s.add(t.code_id)
    byUtt.set(t.utterance_id, s)
  }
  const co = new Map<string, number>()
  for (const s of byUtt.values()) {
    if (!s.has(code.id)) continue
    for (const other of s) if (other !== code.id) co.set(other, (co.get(other) ?? 0) + 1)
  }
  const base = tokens(code.label)
  const out: SimilarCode[] = []
  for (const c of doc.codes) {
    if (c.id === code.id) continue
    const tk = tokens(c.label)
    let overlap = 0
    for (const x of tk) if (base.has(x)) overlap += 1
    const cooccur = co.get(c.id) ?? 0
    const score = cooccur * 2 + overlap
    if (score > 0) out.push({ code_id: c.id, cooccur, label_overlap: overlap, score })
  }
  return out.sort((a, b) => b.score - a.score)
}

// 差し替え可能な類似関数（将来、埋め込みによる類似を足す）
let currentSimilarity: SimilarityFn = similarByCooccurrenceAndLabel
export function setSimilarityFn(fn: SimilarityFn) {
  currentSimilarity = fn
}
export function similarCodes(doc: Doc, code: Code): SimilarCode[] {
  return currentSimilarity(doc, code)
}

// ---- 統合（Theme） ----
export function mergeIntoTheme(doc: Doc, theme: Theme): Doc {
  return { ...doc, themes: [...doc.themes, theme] }
}
export function unmergeTheme(doc: Doc, theme_id: string): Doc {
  return { ...doc, themes: doc.themes.filter((t) => t.id !== theme_id), claims: doc.claims.filter((c) => c.theme_id !== theme_id) }
}

// ---- 検索 ----
export function searchUtterances(utts: Utterance[], q: string): Utterance[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  return utts.filter((u) => u.text.toLowerCase().includes(needle))
}

export function utteranceTags(tags: Tag[], utterance_id: string): Tag[] {
  return tags.filter((t) => t.utterance_id === utterance_id)
}
