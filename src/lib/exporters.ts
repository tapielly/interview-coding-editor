// ===== 書き出し（仕様書 §2.5） =====
import { Doc, Interview, Tag, Utterance } from '../types'
import { extractText, uniqueExtracts } from './analysis'

function csvCell(s: string): string {
  return '"' + s.replace(/"/g, '""') + '"'
}

export interface QuoteRow {
  interview: Interview
  utterance: Utterance
  tag: Tag
  code_label: string
  group_text?: string // 複数の発話にまたがる抜粋のとき、つないだ本文
}

export function collectQuotes(doc: Doc, code_ids: string[], includeCandidates = false): QuoteRow[] {
  const ivs = new Map(doc.interviews.map((i) => [i.id, i]))
  const utts = new Map(doc.utterances.map((u) => [u.id, u]))
  const codes = new Map(doc.codes.map((c) => [c.id, c]))
  const set = new Set(code_ids)
  const rows: QuoteRow[] = []
  for (const t of uniqueExtracts(doc.tags.filter((x) => x.status !== 'rejected'))) {
    if (!set.has(t.code_id)) continue
    if (t.status === 'rejected') continue
    if (t.status === 'candidate' && !includeCandidates) continue
    const u = utts.get(t.utterance_id)
    if (!u) continue
    const iv = ivs.get(u.interview_id)
    if (!iv) continue
    rows.push({ interview: iv, utterance: u, tag: t, code_label: codes.get(t.code_id)?.label ?? '', ...(t.group_id ? { group_text: extractText(doc, t).text } : {}) })
  }
  rows.sort((a, b) => a.interview.code.localeCompare(b.interview.code) || a.utterance.index - b.utterance.index)
  return rows
}

export function boldSpan(text: string, span: [number, number] | null): string {
  if (!span) return text
  const [s, e] = span
  return text.slice(0, s) + '**' + text.slice(s, e) + '**' + text.slice(e)
}

export function quotesToMarkdown(title: string, rows: QuoteRow[]): string {
  const lines = [`# 引用集：${title}`, '']
  let lastCode = ''
  for (const r of rows) {
    if (r.code_label !== lastCode) {
      lines.push(`## ${r.code_label}`, '')
      lastCode = r.code_label
    }
    lines.push(`- **${r.interview.code}**（${r.interview.category ? r.interview.category + '・' : ''}${r.utterance.start_time}・${r.utterance.speaker}）${(r.group_text ?? boldSpan(r.utterance.text, r.tag.span)).replace(/\n/g, ' ')}`)
    if (r.tag.note) lines.push(`  - note: ${r.tag.note}`)
  }
  return lines.join('\n') + '\n'
}

export function quotesToCsv(rows: QuoteRow[]): string {
  const head = ['code', 'interview', 'category', 'time', 'speaker', 'text', 'span_text', 'note', 'status'].join(',')
  const body = rows.map((r) =>
    [
      r.code_label,
      r.interview.code,
      r.interview.category ?? '',
      r.utterance.start_time,
      r.utterance.speaker,
      r.group_text ?? r.utterance.text,
      r.group_text ? '' : r.tag.span ? r.utterance.text.slice(r.tag.span[0], r.tag.span[1]) : '',
      r.tag.note,
      r.tag.status,
    ]
      .map(csvCell)
      .join(','),
  )
  return [head, ...body].join('\n') + '\n'
}

// 発言集 PDF 用：★付き／確定タグあり／候補のみ
export function interviewToDigestMarkdown(doc: Doc, interview_id: string): string {
  const iv = doc.interviews.find((i) => i.id === interview_id)
  if (!iv) return ''
  const utts = doc.utterances.filter((u) => u.interview_id === interview_id).sort((a, b) => a.index - b.index)
  const codes = new Map(doc.codes.map((c) => [c.id, c]))
  const tagsOf = new Map<string, typeof doc.tags>()
  for (const t of doc.tags) tagsOf.set(t.utterance_id, [...(tagsOf.get(t.utterance_id) ?? []), t])
  const memos = doc.memos.filter((m) => m.target === 'interview' && m.target_id === interview_id)

  const fmt = (u: Utterance) => `- （${u.start_time}・${u.speaker}）${u.text.replace(/\n/g, ' ')}`
  const codeList = (u: Utterance, status: 'confirmed' | 'candidate') =>
    (tagsOf.get(u.id) ?? [])
      .filter((t) => t.status === status)
      .map((t) => `[${codes.get(t.code_id)?.short_id ?? '?'} ${codes.get(t.code_id)?.label ?? ''}]`)
      .join(' ')

  const lines: string[] = [`# 発言集：${iv.code} ${iv.name}`, '']
  lines.push(`- 日付：${iv.date}`)
  if (iv.category) lines.push(`- 区分：${iv.category}`)
  for (const [k, v] of Object.entries(iv.attrs)) if (v) lines.push(`- ${k}：${v}`)
  if (memos.length) {
    lines.push('', '## メモ', '')
    for (const m of memos) lines.push(`- ${m.text}`)
  }
  lines.push('', '## ★付き', '')
  for (const u of utts) if (u.starred) lines.push(fmt(u) + (codeList(u, 'confirmed') ? ' ' + codeList(u, 'confirmed') : ''))
  lines.push('', '## 確定タグあり', '')
  for (const u of utts) {
    if (u.starred) continue
    const c = codeList(u, 'confirmed')
    if (c) lines.push(fmt(u) + ' ' + c)
  }
  lines.push('', '## 候補のみ', '')
  for (const u of utts) {
    const hasConfirmed = (tagsOf.get(u.id) ?? []).some((t) => t.status === 'confirmed')
    const c = codeList(u, 'candidate')
    if (!hasConfirmed && c) lines.push(fmt(u) + ' ' + c)
  }
  return lines.join('\n') + '\n'
}

export function matrixToCsv(
  rowLabels: Array<{ id: string; label: string }>,
  colLabels: Array<{ id: string; label: string }>,
  cell: (rowId: string, colId: string) => string,
): string {
  const head = ['', ...colLabels.map((c) => c.label)].map(csvCell).join(',')
  const body = rowLabels.map((r) => [r.label, ...colLabels.map((c) => cell(r.id, c.id))].map(csvCell).join(','))
  return [head, ...body].join('\n') + '\n'
}
