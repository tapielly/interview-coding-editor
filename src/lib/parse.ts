// ===== 取り込み（仕様書 §2.1） =====
// Zoom の WebVTT（.vtt / .txt）と `[hh:mm:ss] 話者: 本文` 形式を発話に分解する。

export interface RawUtterance {
  start_time: string // hh:mm:ss
  speaker: string
  text: string
}

export type Format = 'vtt' | 'bracket'

export function detectFormat(src: string): Format {
  if (/^﻿?WEBVTT/m.test(src) || /-->/.test(src)) return 'vtt'
  return 'bracket'
}

export function normalizeTime(t: string): string {
  // "00:01:02.345" / "01:02.345" / "1:02" → "hh:mm:ss"
  const main = t.trim().split(/[.,]/)[0]
  const parts = main.split(':').map((p) => parseInt(p, 10) || 0)
  while (parts.length < 3) parts.unshift(0)
  const [h, m, s] = parts.slice(-3)
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

export function parseVtt(src: string): RawUtterance[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: RawUtterance[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const m = line.match(/(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/)
    if (!m) {
      i += 1
      continue
    }
    const start = normalizeTime(line.split('-->')[0])
    i += 1
    const body: string[] = []
    while (i < lines.length && lines[i].trim() !== '') {
      body.push(lines[i])
      i += 1
    }
    const joined = body.join('\n').trim()
    if (!joined) continue
    const sm = joined.match(/^([^:：\n]{1,40})[:：]\s*([\s\S]*)$/)
    if (sm) out.push({ start_time: start, speaker: sm[1].trim(), text: sm[2].trim() })
    else out.push({ start_time: start, speaker: '', text: joined })
  }
  return out
}

export function parseBracket(src: string): RawUtterance[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: RawUtterance[] = []
  let cur: RawUtterance | null = null
  for (const line of lines) {
    const m = line.match(/^\s*\[(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?)\]\s*([^:：]{1,40})[:：]\s*(.*)$/)
    if (m) {
      if (cur) out.push(cur)
      cur = { start_time: normalizeTime(m[1]), speaker: m[2].trim(), text: m[3].trim() }
    } else if (cur && line.trim() !== '') {
      cur.text = (cur.text + '\n' + line.trim()).trim()
    }
  }
  if (cur) out.push(cur)
  return out
}

export function parseTranscript(src: string, format?: Format): RawUtterance[] {
  const f = format ?? detectFormat(src)
  return f === 'vtt' ? parseVtt(src) : parseBracket(src)
}

// 同じ話者の連続発話を1つに結合する（表示用）。
// 戻り値は「元の index の配列」のグループ。
// 手で「つなげる／分ける」を指定した発話（join）は、その指定に従う。
// 非表示の発話と表示中の発話は、同じブロックにしない。
// 非表示を除いた並びを渡したときは、間に非表示が挟まっていた所を自動ではつなげず、手で「つなげる」とした所だけつなげる。
export function groupConsecutive<T extends { speaker: string; join?: 'merge' | 'break'; hidden?: boolean; index?: number }>(items: T[]): T[][] {
  const groups: T[][] = []
  for (const it of items) {
    const last = groups[groups.length - 1]
    const prev = last?.[last.length - 1]
    const adjacent = !prev || prev.index === undefined || it.index === undefined || it.index === prev.index + 1
    const joins = !!prev && !!prev.hidden === !!it.hidden && it.join !== 'break' && (it.join === 'merge' || (prev.speaker === it.speaker && adjacent))
    if (joins) last.push(it)
    else groups.push([it])
  }
  return groups
}

export function uniqueSpeakers(items: RawUtterance[]): string[] {
  const s = new Set<string>()
  for (const it of items) s.add(it.speaker)
  return [...s]
}
