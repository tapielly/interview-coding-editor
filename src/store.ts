// ===== 状態管理：メモリ上の Doc ＋ Undo/Redo ＋ 自動保存 =====
import { useSyncExternalStore } from 'react'
import { CodingDb, TableName, loadDoc, saveTables } from './db'
import { buildInitialCodebook } from './lib/codebook'
import {
  ClaimCell, ClaimMark, Code, Doc, Interview, Memo, MemoTarget, Settings, Tag, Theme, Utterance,
  emptyDoc, newId, nowIso,
} from './types'
import { RawUtterance, groupConsecutive } from './lib/parse'
import { adjustSpan } from './lib/spans'

type Listener = () => void

interface UiState {
  view: 'transcript' | 'codebook' | 'matrix' | 'export' | 'settings'
  current_interview_id: string | null
  current_utterance_id: string | null
  selected_code_id: string | null
  filter: 'all' | 'full' | 'untagged' | 'candidate' | 'starred'
  search: string
  loaded: boolean
  saving: boolean
}

const MUTABLE_KEYS: Array<TableName | 'settings'> = ['interviews', 'utterances', 'codes', 'tags', 'themes', 'memos', 'claims', 'settings']

export class Store {
  doc: Doc = emptyDoc()
  ui: UiState = {
    view: 'transcript',
    current_interview_id: null,
    current_utterance_id: null,
    selected_code_id: null,
    filter: 'all',
    search: '',
    loaded: false,
    saving: false,
  }
  private undoStack: Doc[] = []
  private redoStack: Doc[] = []
  private listeners = new Set<Listener>()
  private dirty = new Set<TableName | 'settings'>()
  private changeListeners = new Set<(reason: 'local' | 'remote') => void>()
  updatedAt = 0 // 最後にデータが変わった時刻（ms）。ファイル同期の新旧判定に使う
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  db: CodingDb | null = null
  snapshot = { doc: this.doc, ui: this.ui }

  subscribe = (l: Listener) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getSnapshot = () => this.snapshot
  private emit() {
    this.snapshot = { doc: this.doc, ui: this.ui }
    for (const l of this.listeners) l()
  }

  // データが変わったときに呼ばれる（ファイル同期など）
  onChange(cb: (reason: 'local' | 'remote') => void) {
    this.changeListeners.add(cb)
    return () => this.changeListeners.delete(cb)
  }
  private notifyChange(reason: 'local' | 'remote') {
    for (const cb of this.changeListeners) cb(reason)
  }

  async init(db: CodingDb) {
    this.db = db
    this.updatedAt = Number((await db.kv.get('updated_at'))?.value ?? 0)
    const loaded = await loadDoc(db)
    if (loaded) this.doc = loaded
    else {
      this.doc = { ...emptyDoc(), codes: buildInitialCodebook() }
      this.markDirty(this.doc, emptyDoc())
      this.dirty.add('codes')
      this.scheduleSave()
    }
    this.ui = { ...this.ui, loaded: true, current_interview_id: this.doc.interviews[0]?.id ?? null }
    this.emit()
  }

  setUi(patch: Partial<UiState>) {
    this.ui = { ...this.ui, ...patch }
    this.emit()
  }

  // ---- 変更の入口。undo 可能にしたい操作は全部ここを通す ----
  apply(fn: (d: Doc) => Doc, opts: { undoable?: boolean; remote?: boolean } = {}) {
    const prev = this.doc
    const next = fn(prev)
    if (next === prev) return
    if (opts.undoable !== false) {
      this.undoStack.push(prev)
      if (this.undoStack.length > 200) this.undoStack.shift()
      this.redoStack = []
    }
    this.doc = next
    this.markDirty(next, prev)
    this.touch()
    this.scheduleSave()
    this.emit()
    this.notifyChange(opts.remote ? 'remote' : 'local')
  }
  private touch() {
    this.updatedAt = Date.now()
    this.dirty.add('settings') // kv の updated_at も一緒に書く
  }

  undo() {
    const prev = this.undoStack.pop()
    if (!prev) return
    this.redoStack.push(this.doc)
    this.markDirty(prev, this.doc)
    this.doc = prev
    this.touch()
    this.scheduleSave()
    this.emit()
    this.notifyChange('local')
  }
  redo() {
    const next = this.redoStack.pop()
    if (!next) return
    this.undoStack.push(this.doc)
    this.markDirty(next, this.doc)
    this.doc = next
    this.touch()
    this.scheduleSave()
    this.emit()
    this.notifyChange('local')
  }
  get canUndo() { return this.undoStack.length > 0 }
  get canRedo() { return this.redoStack.length > 0 }

  private markDirty(next: Doc, prev: Doc) {
    for (const k of MUTABLE_KEYS) if (next[k] !== prev[k]) this.dirty.add(k)
  }
  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => void this.flush(), 400)
  }
  async flush() {
    if (!this.db || this.dirty.size === 0) return
    const dirty = new Set(this.dirty)
    this.dirty.clear()
    this.ui = { ...this.ui, saving: true }
    this.emit()
    try {
      await saveTables(this.db, this.doc, dirty)
      await this.db.kv.put({ key: 'updated_at', value: this.updatedAt })
    } finally {
      this.ui = { ...this.ui, saving: false }
      this.emit()
    }
  }

  // ---- 読み替え（全置換：JSON 読み込み） ----
  // remote=true はファイル同期からの読み込み（Undo 履歴に積まず、ファイルへ書き戻さない）
  replaceDoc(doc: Doc, opts: { remote?: boolean; updatedAt?: number } = {}) {
    const keepKey = this.doc.settings.api_key
    this.apply(() => ({ ...doc, settings: { ...doc.settings, api_key: doc.settings.api_key || keepKey } }), { undoable: !opts.remote, remote: opts.remote })
    if (opts.updatedAt) this.updatedAt = opts.updatedAt
    const stillThere = this.doc.interviews.some((i) => i.id === this.ui.current_interview_id)
    this.ui = { ...this.ui, current_interview_id: stillThere ? this.ui.current_interview_id : doc.interviews[0]?.id ?? null, current_utterance_id: stillThere ? this.ui.current_utterance_id : null }
    this.emit()
  }

  // ===== インタビュー =====
  addInterview(
    meta: Omit<Interview, 'id' | 'created_at'>,
    raws: RawUtterance[],
    speakerMap: Settings['speaker_map'],
  ): string {
    const id = newId('iv')
    const interview: Interview = { ...meta, id, created_at: nowIso() }
    const utts: Utterance[] = raws.map((r, i) => {
      const m = speakerMap[r.speaker]
      return {
        id: newId('u'),
        interview_id: id,
        index: i,
        start_time: r.start_time,
        speaker_raw: r.speaker,
        speaker: m?.name ?? r.speaker,
        role: m?.role ?? '語り手',
        text: r.text,
        starred: false,
        hidden: false,
      }
    })
    this.apply((d) => ({
      ...d,
      interviews: [...d.interviews, interview],
      utterances: [...d.utterances, ...utts],
      settings: { ...d.settings, speaker_map: { ...d.settings.speaker_map, ...speakerMap } },
    }))
    this.setUi({ current_interview_id: id, current_utterance_id: utts[0]?.id ?? null })
    return id
  }
  updateInterview(id: string, patch: Partial<Interview>) {
    this.apply((d) => ({ ...d, interviews: d.interviews.map((i) => (i.id === id ? { ...i, ...patch } : i)) }))
  }
  deleteInterview(id: string) {
    this.apply((d) => {
      const uids = new Set(d.utterances.filter((u) => u.interview_id === id).map((u) => u.id))
      return {
        ...d,
        interviews: d.interviews.filter((i) => i.id !== id),
        utterances: d.utterances.filter((u) => u.interview_id !== id),
        tags: d.tags.filter((t) => !uids.has(t.utterance_id)),
        memos: d.memos.filter((m) => !(m.target === 'interview' && m.target_id === id) && !(m.target === 'utterance' && uids.has(m.target_id))),
        claims: d.claims.filter((c) => c.interview_id !== id),
      }
    })
    if (this.ui.current_interview_id === id) this.setUi({ current_interview_id: this.doc.interviews[0]?.id ?? null, current_utterance_id: null })
  }
  // 話者マッピングを変えたとき、既存の発話にも反映
  applySpeakerMap(map: Settings['speaker_map']) {
    this.apply((d) => ({
      ...d,
      settings: { ...d.settings, speaker_map: map },
      utterances: d.utterances.map((u) => {
        const m = map[u.speaker_raw]
        return m ? { ...u, speaker: m.name, role: m.role } : u
      }),
    }))
  }

  // ===== 発話 =====
  toggleStar(utterance_id: string) {
    this.apply((d) => ({ ...d, utterances: d.utterances.map((u) => (u.id === utterance_id ? { ...u, starred: !u.starred } : u)) }))
  }
  // 複数の発話（結合ブロック）をまとめて非表示／表示
  setHidden(utterance_ids: string[], hidden: boolean) {
    const set = new Set(utterance_ids)
    this.apply((d) => ({ ...d, utterances: d.utterances.map((u) => (set.has(u.id) && u.hidden !== hidden ? { ...u, hidden } : u)) }))
  }
  // 本文を手で直す。既存タグの span は変更に追従させる
  updateUtteranceText(utterance_id: string, text: string) {
    this.apply((d) => {
      const u = d.utterances.find((x) => x.id === utterance_id)
      if (!u || u.text === text) return d
      return {
        ...d,
        utterances: d.utterances.map((x) => (x.id === utterance_id ? { ...x, text } : x)),
        tags: d.tags.map((t) => (t.utterance_id === utterance_id && t.span ? { ...t, span: adjustSpan(t.span, u.text, text) } : t)),
      }
    })
  }

  // ===== コード =====
  addCode(partial: Partial<Code> & { label: string }): string {
    const id = newId('code')
    this.apply((d) => ({
      ...d,
      codes: [
        ...d.codes,
        {
          id,
          short_id: partial.short_id ?? '',
          group: partial.group ?? 'その他',
          description: partial.description ?? '',
          color: partial.color ?? '#4f4f4f',
          parent_id: partial.parent_id ?? null,
          shortcut: partial.shortcut ?? null,
          order: d.codes.length,
          label: partial.label,
        },
      ],
    }))
    return id
  }
  updateCode(id: string, patch: Partial<Code>) {
    this.apply((d) => ({ ...d, codes: d.codes.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
  }
  deleteCode(id: string) {
    this.apply((d) => ({
      ...d,
      codes: d.codes.filter((c) => c.id !== id).map((c) => (c.parent_id === id ? { ...c, parent_id: null } : c)),
      tags: d.tags.filter((t) => t.code_id !== id),
      themes: d.themes.map((t) => ({ ...t, member_code_ids: t.member_code_ids.filter((m) => m !== id) })),
      memos: d.memos.filter((m) => !(m.target === 'code' && m.target_id === id)),
    }))
  }

  // ===== タグ =====
  addTag(utterance_id: string, code_id: string, span: [number, number] | null = null, origin: 'human' | 'ai' = 'human', note = ''): string {
    const id = newId('tag')
    const tag: Tag = {
      id,
      utterance_id,
      code_id,
      span,
      note,
      origin,
      status: origin === 'human' ? 'confirmed' : 'candidate',
      created_at: nowIso(),
    }
    this.apply((d) => ({ ...d, tags: [...d.tags, tag] }))
    return id
  }
  // 同じ発話・同じコード・span なし のタグがあれば外し、なければ付ける
  toggleTag(utterance_id: string, code_id: string, span: [number, number] | null = null) {
    const existing = this.doc.tags.find((t) => t.utterance_id === utterance_id && t.code_id === code_id && t.span === null && span === null)
    if (existing) this.removeTag(existing.id)
    else this.addTag(utterance_id, code_id, span)
  }
  updateTag(id: string, patch: Partial<Tag>) {
    this.apply((d) => ({ ...d, tags: d.tags.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  }
  removeTag(id: string) {
    this.apply((d) => ({ ...d, tags: d.tags.filter((t) => t.id !== id) }))
  }
  setTagStatus(id: string, status: Tag['status']) {
    this.updateTag(id, { status })
  }

  // ===== Theme =====
  addTheme(label: string, member_code_ids: string[], rationale = ''): string {
    const id = newId('theme')
    this.apply((d) => ({ ...d, themes: [...d.themes, { id, label, member_code_ids, rationale }] }))
    return id
  }
  updateTheme(id: string, patch: Partial<Theme>) {
    this.apply((d) => ({ ...d, themes: d.themes.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  }
  deleteTheme(id: string) {
    this.apply((d) => ({ ...d, themes: d.themes.filter((t) => t.id !== id), claims: d.claims.filter((c) => c.theme_id !== id) }))
  }

  // ===== メモ =====
  addMemo(target: MemoTarget, target_id: string, text: string): string {
    const id = newId('memo')
    this.apply((d) => ({ ...d, memos: [...d.memos, { id, target, target_id, text, created_at: nowIso() }] }))
    return id
  }
  updateMemo(id: string, text: string) {
    this.apply((d) => ({ ...d, memos: d.memos.map((m) => (m.id === id ? { ...m, text } : m)) }))
  }
  deleteMemo(id: string) {
    this.apply((d) => ({ ...d, memos: d.memos.filter((m) => m.id !== id) }))
  }

  // ===== 主張×人 =====
  setClaim(theme_id: string, interview_id: string, mark: ClaimMark) {
    const id = `${theme_id}:${interview_id}`
    this.apply((d) => {
      const rest = d.claims.filter((c) => c.id !== id)
      const cell: ClaimCell = { id, theme_id, interview_id, mark }
      return { ...d, claims: mark === '' ? rest : [...rest, cell] }
    })
  }

  // ===== 設定 =====
  updateSettings(patch: Partial<Settings>) {
    this.apply((d) => ({ ...d, settings: { ...d.settings, ...patch } }), { undoable: false })
  }

  // ===== 表示用ヘルパ =====
  // 同じ話者の連続発話は常に1行に結合して表示する（元の分割と時刻は保持）
  displayBlocks(interview_id: string): Utterance[][] {
    const utts = this.doc.utterances.filter((u) => u.interview_id === interview_id).sort((a, b) => a.index - b.index)
    return groupConsecutive(utts)
  }
}

export const store = new Store()

export function useStore() {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export type { UiState, Memo }
