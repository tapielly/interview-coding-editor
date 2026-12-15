// ===== IndexedDB（Dexie）保存層 =====
import Dexie, { Table } from 'dexie'
import { ClaimCell, Code, Doc, Interview, JournalEntry, Memo, Premises, Settings, Tag, Theme, ThemeExtract, Utterance, DEFAULT_SETTINGS, emptyDoc } from './types'

export class CodingDb extends Dexie {
  interviews!: Table<Interview, string>
  utterances!: Table<Utterance, string>
  codes!: Table<Code, string>
  tags!: Table<Tag, string>
  themes!: Table<Theme, string>
  memos!: Table<Memo, string>
  claims!: Table<ClaimCell, string>
  theme_extracts!: Table<ThemeExtract, string>
  journal!: Table<JournalEntry, string>
  kv!: Table<{ key: string; value: unknown }, string>

  constructor(name = 'interview-coding-editor') {
    super(name)
    this.version(1).stores({
      interviews: 'id, code',
      utterances: 'id, interview_id, index',
      codes: 'id, group',
      tags: 'id, utterance_id, code_id, status',
      themes: 'id',
      memos: 'id, target, target_id',
      claims: 'id, theme_id, interview_id',
      kv: 'key',
    })
    this.version(2).stores({
      theme_extracts: 'id, theme_id, tag_id',
      journal: 'id, created_at',
    })
  }
}

export type TableName = 'interviews' | 'utterances' | 'codes' | 'tags' | 'themes' | 'memos' | 'claims' | 'theme_extracts' | 'journal'
export const TABLE_NAMES: TableName[] = ['interviews', 'utterances', 'codes', 'tags', 'themes', 'memos', 'claims', 'theme_extracts', 'journal']

export async function loadDoc(db: CodingDb): Promise<Doc | null> {
  const marker = await db.kv.get('initialized')
  if (!marker) return null
  const [interviews, utterances, codes, tags, themes, memos, claims, settings, theme_extracts, journal, premises] = await Promise.all([
    db.interviews.toArray(),
    db.utterances.toArray().then((us) => us.map((u) => ({ ...u, hidden: u.hidden ?? false }))),
    db.codes.toArray(),
    db.tags.toArray(),
    db.themes.toArray(),
    db.memos.toArray(),
    db.claims.toArray(),
    db.kv.get('settings'),
    db.theme_extracts.toArray(),
    db.journal.toArray(),
    db.kv.get('premises'),
  ])
  const d = emptyDoc()
  return {
    ...d,
    interviews,
    utterances,
    codes,
    tags,
    themes,
    memos,
    claims,
    theme_extracts,
    journal: journal.sort((a, b) => a.created_at.localeCompare(b.created_at)),
    premises: (premises?.value as Premises) ?? {},
    settings: { ...DEFAULT_SETTINGS, ...((settings?.value as Partial<Settings>) ?? {}) },
  }
}

// 変更のあったテーブルだけを丸ごと書き直す（1人用・数千行なら十分速い）
export async function saveTables(db: CodingDb, doc: Doc, dirty: Set<TableName | 'settings'>): Promise<void> {
  const tables = TABLE_NAMES.filter((t) => dirty.has(t))
  await db.transaction('rw', [...tables.map((t) => db[t]), db.kv], async () => {
    for (const t of tables) {
      await db[t].clear()
      await (db[t] as Table<unknown, string>).bulkAdd(doc[t] as unknown[])
    }
    if (dirty.has('settings')) {
      await db.kv.put({ key: 'settings', value: doc.settings })
      await db.kv.put({ key: 'premises', value: doc.premises })
    }
    await db.kv.put({ key: 'initialized', value: true })
  })
}

export async function wipe(db: CodingDb): Promise<void> {
  await db.transaction('rw', [...TABLE_NAMES.map((t) => db[t]), db.kv], async () => {
    for (const t of TABLE_NAMES) await db[t].clear()
    await db.kv.clear()
  })
}
