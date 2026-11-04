// ===== 集計・類似・統合（仕様書 §2.3, §2.4） =====
import { Code, Doc, Tag, Theme, Utterance } from '../types'

export type CountMode = 'confirmed' | 'candidate'

export function isCounted(t: Tag): boolean {
  return t.status === 'confirmed'
}

// コード別タグ数（全体）
export function countByCode(tags: Tag[]): Map<string, { confirmed: number; candidate: number }> {
  const m = new Map<string, { confirmed: number; candidate: number }>()
  for (const t of tags) {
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
  for (const t of doc.tags) {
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
