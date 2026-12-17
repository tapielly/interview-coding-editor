// ===== JSON の書き出し／読み込み（仕様書 §2.5） =====
import { DEFAULT_SETTINGS, Doc, emptyDoc, pinGroupColors } from '../types'

export const JSON_VERSION = 1

export interface ExportedJson {
  version: number
  exported_at: string
  doc: Doc
}

export function exportJson(doc: Doc): string {
  const payload: ExportedJson = { version: JSON_VERSION, exported_at: new Date().toISOString(), doc }
  return JSON.stringify(payload, null, 2)
}

export function importJson(src: string): Doc {
  const parsed = JSON.parse(src) as Partial<ExportedJson>
  const d = (parsed.doc ?? parsed) as Partial<Doc>
  const base = emptyDoc()
  const doc: Doc = {
    interviews: d.interviews ?? base.interviews,
    utterances: d.utterances ?? base.utterances,
    codes: d.codes ?? base.codes,
    tags: d.tags ?? base.tags,
    themes: d.themes ?? base.themes,
    memos: d.memos ?? base.memos,
    claims: d.claims ?? base.claims,
    theme_extracts: d.theme_extracts ?? base.theme_extracts,
    journal: d.journal ?? base.journal,
    premises: d.premises ?? base.premises,
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) },
  }
  if (!Array.isArray(doc.settings.groups) || doc.settings.groups.length === 0) doc.settings.groups = [...DEFAULT_SETTINGS.groups]
  if (!doc.settings.group_colors) doc.settings.group_colors = {}
  doc.settings = pinGroupColors(doc).settings
  // API キーはバックアップに含めない方が安全なので読み込み時も持ち越さない
  doc.settings.api_key = ''
  for (const u of doc.utterances) {
    if (typeof u.starred !== 'boolean') u.starred = false
    if (typeof u.hidden !== 'boolean') u.hidden = false
  }
  return doc
}

// 書き出し時に API キーを落とす
export function exportJsonSafe(doc: Doc): string {
  return exportJson({ ...doc, settings: { ...doc.settings, api_key: '' } })
}
