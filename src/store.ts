// ===== 状態管理：メモリ上の Doc ＋ Undo/Redo ＋ 自動保存 =====
import { useSyncExternalStore } from 'react'
import { CodingDb, TableName, loadDoc, saveTables } from './db'
import { buildInitialCodebook } from './lib/codebook'
import {
  ClaimCell, ClaimMark, Code, DEFAULT_GROUP, Doc, ExtractRole, Interview, JournalEntry, Memo, MemoKind, MemoTarget, Settings, Tag, Theme, ThemeExtract, Utterance,
  emptyDoc, MapState, normalizeMap, categoriesOf, groupColor, groupsOf, pinGroupColors, isInterviewerName, newId, nowIso,
} from './types'
import { RawUtterance, groupConsecutive } from './lib/parse'
import { adjustSpan } from './lib/spans'

type Listener = () => void

interface UiState {
  view: 'transcript' | 'codebook' | 'themes' | 'matrix' | 'journal' | 'export' | 'settings'
  selected_theme_id: string | null
  map_open: boolean // コードとテーマの画面で、右側にテーママップを出しているか
  reading_mode: boolean // コード・ハイライト・候補を隠して読み直す
  current_interview_id: string | null
  current_utterance_id: string | null
  selected_code_id: string | null
  filter: 'all' | 'full' | 'untagged' | 'candidate' | 'starred'
  search: string
  loaded: boolean
  saving: boolean
}

const MUTABLE_KEYS: Array<TableName | 'settings'> = ['interviews', 'utterances', 'codes', 'tags', 'themes', 'memos', 'claims', 'theme_extracts', 'journal', 'settings']

// 変更履歴（自動記録）を1件足す。同じ対象・同じ種類の記録が直前60秒以内にあれば、それを書き換える（1文字ごとの記録を避ける）
export function withLog(d: Doc, ref: string, action: string, text: string): Doc {
  const last = d.journal[d.journal.length - 1]
  const now = Date.now()
  if (last && last.kind === 'log' && last.ref === ref && last.action === action && now - Date.parse(last.created_at) < 60000) {
    const head = last.text.split(' → ')[0]
    const tail = text.split(' → ')[1]
    const merged = tail !== undefined && last.text.includes(' → ') ? `${head} → ${tail}` : text
    return { ...d, journal: [...d.journal.slice(0, -1), { ...last, text: merged }] }
  }
  const e: JournalEntry = { id: newId('log'), created_at: new Date(now).toISOString(), kind: 'log', text, ref, action }
  return { ...d, journal: [...d.journal, e] }
}

export class Store {
  doc: Doc = emptyDoc()
  ui: UiState = {
    view: 'transcript',
    current_interview_id: null,
    current_utterance_id: null,
    selected_code_id: null,
    selected_theme_id: null,
    map_open: false,
    reading_mode: false,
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
    if (opts.undoable !== false && this.batchDepth === 0) this.pushUndo(prev)
    this.doc = next
    this.markDirty(next, prev)
    this.touch()
    this.scheduleSave()
    this.emit()
    this.notifyChange(opts.remote ? 'remote' : 'local')
  }
  private batchDepth = 0
  private pushUndo(prev: Doc) {
    this.undoStack.push(prev)
    if (this.undoStack.length > 200) this.undoStack.shift()
    this.redoStack = []
  }
  // 複数の変更を Undo 1回分にまとめる。途中の状態は履歴に積まず、終わったときに1回だけ積む
  batch(fn: () => void) {
    const before = this.doc
    this.batchDepth += 1
    try { fn() } finally { this.batchDepth -= 1 }
    if (this.batchDepth === 0 && this.doc !== before) { this.pushUndo(before); this.emit() }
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
    if (next.premises !== prev.premises) this.dirty.add('settings')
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
        role: m?.role ?? (isInterviewerName(r.speaker, this.doc.settings.interviewer_pattern) ? '聞き手' : '語り手'),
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
  // 取り込み元の書き起こしが更新されたとき、付けたタグを保ったまま本文を取り込み直す。
  // 時刻＋話者が同じ発話を同じものとみなす。消えた発話でも、タグ・メモ・★があるものは残す。
  resyncInterview(id: string, raws: RawUtterance[], source_mtime?: number): { changed: number; added: number; removed: number; kept: number } {
    const stat = { changed: 0, added: 0, removed: 0, kept: 0 }
    this.apply((d) => {
      const old = d.utterances.filter((u) => u.interview_id === id).sort((a, b) => a.index - b.index)
      const key = (t: string, sp: string) => t + '|' + sp
      const pool = new Map<string, Utterance[]>()
      for (const u of old) { const k = key(u.start_time, u.speaker_raw); pool.set(k, [...(pool.get(k) ?? []), u]) }
      const byText = new Map<string, Utterance[]>()
      for (const u of old) { const t = u.source_text ?? u.text; byText.set(t, [...(byText.get(t) ?? []), u]) }
      const used = new Set<string>()
      let tags = d.tags
      const take = (list?: Utterance[]) => list?.find((u) => !used.has(u.id))
      const next: Utterance[] = raws.map((r) => {
        const hit = take(pool.get(key(r.start_time, r.speaker))) ?? take(byText.get(r.text))
        if (hit) {
          used.add(hit.id)
          const m0 = d.settings.speaker_map[r.speaker]
          const who = { start_time: r.start_time, speaker_raw: r.speaker, speaker: m0?.name ?? r.speaker, role: m0?.role ?? (isInterviewerName(r.speaker, d.settings.interviewer_pattern) ? '聞き手' as const : '語り手' as const) }
          // このツールの中で直した本文は、そのまま保つ（元の文だけ新しいものに差し替える）
          if (hit.source_text !== undefined) {
            if (hit.source_text !== r.text) stat.changed += 1
            const { source_text: _old, ...rest } = hit
            return { ...rest, ...who, ...(r.text === hit.text ? {} : { source_text: r.text }) }
          }
          if (hit.text !== r.text) {
            stat.changed += 1
            tags = tags.map((t) => (t.utterance_id === hit.id && t.span ? { ...t, span: adjustSpan(t.span, hit.text, r.text) } : t))
          }
          const m = d.settings.speaker_map[r.speaker]
          return { ...hit, start_time: r.start_time, speaker_raw: r.speaker, speaker: m?.name ?? r.speaker, role: m?.role ?? (isInterviewerName(r.speaker, d.settings.interviewer_pattern) ? '聞き手' : '語り手'), text: r.text }
        }
        stat.added += 1
        const m = d.settings.speaker_map[r.speaker]
        return { id: newId('u'), interview_id: id, index: 0, start_time: r.start_time, speaker_raw: r.speaker, speaker: m?.name ?? r.speaker, role: m?.role ?? (isInterviewerName(r.speaker, d.settings.interviewer_pattern) ? '聞き手' : '語り手'), text: r.text, starred: false, hidden: false }
      })
      const tagged = new Set(tags.map((t) => t.utterance_id))
      const memoed = new Set(d.memos.filter((m) => m.target === 'utterance').map((m) => m.target_id))
      const gone = old.filter((u) => !used.has(u.id))
      const keep = gone.filter((u) => tagged.has(u.id) || memoed.has(u.id) || u.starred || u.piece)
      stat.kept = keep.length
      stat.removed = gone.length - keep.length
      // 残す発話は、時刻の順で元の位置の近くに差し込む
      const merged = [...next]
      for (const u of keep) {
        let at = merged.findIndex((x) => x.start_time > u.start_time)
        if (at < 0) at = merged.length
        merged.splice(at, 0, u)
      }
      const goneIds = new Set(gone.filter((u) => !keep.includes(u)).map((u) => u.id))
      return {
        ...d,
        interviews: d.interviews.map((i) => (i.id === id ? { ...i, source_mtime: source_mtime ?? i.source_mtime } : i)),
        utterances: [...d.utterances.filter((u) => u.interview_id !== id), ...merged.map((u, i) => ({ ...u, index: i }))],
        tags: tags.filter((t) => !goneIds.has(t.utterance_id)),
      }
    })
    return stat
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

  // 聞き手の名前（話者名に含まれる語）を変え、話者マッピングで決めていない発話の役割を付け直す
  applyInterviewerPattern(pattern: string) {
    this.apply((d) => ({
      ...d,
      settings: { ...d.settings, interviewer_pattern: pattern },
      utterances: d.utterances.map((u) => {
        if (d.settings.speaker_map[u.speaker_raw]) return u
        const role = isInterviewerName(u.speaker_raw, pattern) ? '聞き手' : '語り手'
        return role === u.role ? u : { ...u, role }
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
  // 本文を手で直す（このツールの中だけ。元のファイルは変えない）。既存タグの span は変更に追従させる
  updateUtteranceText(utterance_id: string, text: string) {
    this.apply((d) => {
      const u = d.utterances.find((x) => x.id === utterance_id)
      if (!u || u.text === text) return d
      const source = u.source_text ?? u.text
      const { source_text: _s, ...rest } = u
      const next: Utterance = text === source ? { ...rest, text } : { ...rest, text, source_text: source }
      return {
        ...d,
        utterances: d.utterances.map((x) => (x.id === utterance_id ? next : x)),
        tags: d.tags.map((t) => (t.utterance_id === utterance_id && t.span ? { ...t, span: adjustSpan(t.span, u.text, text) } : t)),
      }
    })
  }
  // 直した本文を、元のファイルの文に戻す
  revertUtteranceText(utterance_id: string) {
    const u = this.doc.utterances.find((x) => x.id === utterance_id)
    if (u?.source_text !== undefined) this.updateUtteranceText(utterance_id, u.source_text)
  }
  // 表示のブロック：前の発話とつなげる（merge）／この発話から分ける（break）
  setJoin(utterance_id: string, join: 'merge' | 'break') {
    this.apply((d) => ({ ...d, utterances: d.utterances.map((u) => (u.id === utterance_id ? { ...u, join } : u)) }))
  }
  // 1つの発話を、文の途中で2つに分ける。後ろ側は新しい発話になり、別のブロックとして表示する
  splitUtterance(utterance_id: string, at: number) {
    this.apply((d) => {
      const u = d.utterances.find((x) => x.id === utterance_id)
      if (!u) return d
      const head = u.text.slice(0, at).trimEnd(), tail = u.text.slice(at).trimStart()
      if (!head || !tail) return d
      const tailAt = u.text.length - tail.length
      const nu: Utterance = { ...u, id: newId('u'), text: tail, starred: false, join: 'break', piece: true }
      delete nu.source_text
      const first: Utterance = { ...u, text: head, source_text: u.source_text ?? u.text }
      const list = d.utterances.filter((x) => x.interview_id === u.interview_id).sort((a, b) => a.index - b.index)
      const i = list.findIndex((x) => x.id === u.id)
      // 次の発話が自動でつながっていたなら、そのまま後ろ側につながる
      const ordered = [...list.slice(0, i), first, nu, ...list.slice(i + 1)].map((x, k) => ({ ...x, index: k }))
      const tags = d.tags.map((t) => {
        if (t.utterance_id !== u.id || !t.span) return t
        if (t.span[0] >= tailAt) return { ...t, utterance_id: nu.id, span: [t.span[0] - tailAt, t.span[1] - tailAt] as [number, number] }
        return { ...t, span: [t.span[0], Math.min(t.span[1], head.length)] as [number, number] }
      })
      return { ...d, utterances: [...d.utterances.filter((x) => x.interview_id !== u.interview_id), ...ordered], tags }
    })
  }
  // コードを別のグループへ移す（子のコードも一緒に。色は移った先のグループの色になる）
  moveCodeToGroup(code_id: string, group: string) {
    this.apply((d) => {
      const c = d.codes.find((x) => x.id === code_id)
      if (!c || c.group === group) return d
      const color = groupColor(d, group)
      const ids = new Set([code_id, ...d.codes.filter((x) => x.parent_id === code_id).map((x) => x.id)])
      const parentLeaves = c.parent_id && d.codes.find((x) => x.id === c.parent_id)?.group !== group
      const codes = d.codes.map((x) => (ids.has(x.id) ? { ...x, group, color, ...(x.id === code_id && parentLeaves ? { parent_id: null } : {}) } : x))
      return withLog({ ...d, codes }, 'code:' + code_id, 'group', `コード「${c.label}」のグループ「${c.group}」 → 「${group}」`)
    })
  }

  // ===== コード =====
  addCode(partial: Partial<Code> & { label: string }): string {
    const id = newId('code')
    this.apply((d) => {
      const group = partial.group ?? (d.settings.groups[0] ?? DEFAULT_GROUP)
      d = pinGroupColors(d.settings.groups.includes(group) ? d : { ...d, settings: { ...d.settings, groups: [...d.settings.groups, group] } })
      const code: Code = {
        id,
        short_id: partial.short_id ?? '',
        group,
        description: partial.description ?? '',
        color: partial.color ?? groupColor(d, group),
        parent_id: partial.parent_id ?? null,
        shortcut: partial.shortcut ?? null,
        order: d.codes.reduce((a, c) => Math.max(a, c.order), -1) + 1,
        label: partial.label,
      }
      const groups = d.settings.groups.includes(group) ? d.settings.groups : [...d.settings.groups, group]
      return withLog(pinGroupColors({ ...d, codes: [...d.codes, code], settings: { ...d.settings, groups } }), 'code:' + id, 'create', `コード作成「${partial.label}」`)
    })
    return id
  }
  updateCode(id: string, patch: Partial<Code>) {
    this.apply((d) => {
      const before = d.codes.find((c) => c.id === id)
      if (!before) return d
      // 同じキーを持つ別のコードからは、キーを外す
      let next: Doc = { ...d, codes: d.codes.map((c) => (c.id === id ? { ...c, ...patch } : patch.shortcut && c.shortcut === patch.shortcut ? { ...c, shortcut: null } : c)) }
      if (patch.label !== undefined && patch.label !== before.label) next = withLog(next, 'code:' + id, 'rename', `コード改名「${before.label}」 → 「${patch.label}」`)
      if (patch.description !== undefined && patch.description !== before.description) next = withLog(next, 'code:' + id, 'describe', `コード「${patch.label ?? before.label}」の説明を変更 → 「${patch.description}」`)
      if (patch.group !== undefined && patch.group !== before.group) next = withLog(next, 'code:' + id, 'group', `コード「${patch.label ?? before.label}」のグループ「${before.group}」 → 「${patch.group}」`)
      return next
    })
  }
  // タグを別のコードへ移す（コードの分割・統合に使う）
  moveTags(tag_ids: string[], to_code_id: string) {
    const set = new Set(tag_ids)
    this.apply((d) => ({ ...d, tags: d.tags.map((t) => (set.has(t.id) ? { ...t, code_id: to_code_id } : t)) }))
  }
  // コード A を B に統合する（A のタグを B に移して A を消す）
  mergeCodes(from_id: string, to_id: string) {
    this.apply((d) => {
      const a = d.codes.find((c) => c.id === from_id), b = d.codes.find((c) => c.id === to_id)
      if (!a || !b || a.id === b.id) return d
      const next: Doc = {
        ...d,
        codes: d.codes.filter((c) => c.id !== from_id).map((c) => (c.parent_id === from_id ? { ...c, parent_id: null } : c)),
        tags: d.tags.map((t) => (t.code_id === from_id ? { ...t, code_id: to_id } : t)),
        themes: d.themes.map((t) => ({ ...t, member_code_ids: [...new Set(t.member_code_ids.map((m) => (m === from_id ? to_id : m)))] })),
        memos: d.memos.map((m) => (m.target === 'code' && m.target_id === from_id ? { ...m, target_id: to_id } : m)),
      }
      return withLog(next, 'code:' + to_id, 'merge', `コード統合「${a.label}」 → 「${b.label}」`)
    })
  }
  // ---- グループ ----
  addGroup(name: string) {
    const n = name.trim()
    if (!n || this.doc.settings.groups.includes(n)) return
    this.apply((d) => pinGroupColors({ ...pinGroupColors(d), settings: { ...pinGroupColors(d).settings, groups: [...d.settings.groups, n] } }))
  }
  renameGroup(from: string, to: string) {
    const n = to.trim()
    if (!n || n === from) return
    this.apply((d) => {
      const colors = { ...d.settings.group_colors }
      if (colors[from]) { colors[n] = colors[from]; delete colors[from] }
      const groups = d.settings.groups.includes(from) ? d.settings.groups.map((g) => (g === from ? n : g)) : [...d.settings.groups, n]
      return withLog({ ...d, codes: d.codes.map((c) => (c.group === from ? { ...c, group: n } : c)), settings: { ...d.settings, groups: [...new Set(groups)], group_colors: colors } }, 'group:' + n, 'rename', `グループ改名「${from}」 → 「${n}」`)
    })
  }
  // グループを消す（中のコードは先頭のグループへ移す）
  deleteGroup(name: string) {
    this.apply((d) => {
      const rest = d.settings.groups.filter((g) => g !== name)
      const groups = rest.length ? rest : [DEFAULT_GROUP]
      return { ...d, codes: d.codes.map((c) => (c.group === name ? { ...c, group: groups[0] } : c)), settings: { ...d.settings, groups } }
    })
  }
  moveGroup(name: string, dir: -1 | 1) {
    this.apply((d) => {
      const g = [...d.settings.groups]
      const i = g.indexOf(name), j = i + dir
      if (i < 0 || j < 0 || j >= g.length) return d
      ;[g[i], g[j]] = [g[j], g[i]]
      const p = pinGroupColors(d) // 並べ替える前に色を固定する
      return { ...p, settings: { ...p.settings, groups: g } }
    })
  }
  // グループを、別のグループの位置へ動かす（ドラッグでの並べ替え）
  moveGroupTo(name: string, target: string) {
    this.apply((d) => {
      const p = pinGroupColors(d)
      const g = [...groupsOf(p)]
      const i = g.indexOf(name), j = g.indexOf(target)
      if (i < 0 || j < 0 || i === j) return d
      g.splice(i, 1)
      g.splice(j, 0, name)
      return { ...p, settings: { ...p.settings, groups: g } }
    })
  }
  // グループの色を変え、そのグループのコードも同じ色にする
  setGroupColor(name: string, color: string) {
    this.apply((d) => ({ ...d, codes: d.codes.map((c) => (c.group === name ? { ...c, color } : c)), settings: { ...d.settings, group_colors: { ...d.settings.group_colors, [name]: color } } }))
  }
  deleteCode(id: string) {
    this.apply((d) => withLog({
      ...d,
      codes: d.codes.filter((c) => c.id !== id).map((c) => (c.parent_id === id ? { ...c, parent_id: null } : c)),
      tags: d.tags.filter((t) => t.code_id !== id),
      themes: d.themes.map((t) => ({ ...t, member_code_ids: t.member_code_ids.filter((m) => m !== id) })),
      memos: d.memos.filter((m) => !(m.target === 'code' && m.target_id === id)),
      theme_extracts: d.theme_extracts.filter((x) => d.tags.some((t) => t.id === x.tag_id && t.code_id !== id)),
    }, 'code:' + id, 'delete', `コード削除「${d.codes.find((c) => c.id === id)?.label ?? ''}」（タグ ${d.tags.filter((t) => t.code_id === id).length} 件）`))
  }

  // ===== タグ =====
  addTag(utterance_id: string, code_id: string, span: [number, number] | null = null, origin: 'human' | 'ai' = 'human', note = '', group_id?: string): string {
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
      ...(group_id ? { group_id } : {}),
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
    // 複数の発話にまたがる抜粋は、まとめて外す
    this.apply((d) => {
      const tag = d.tags.find((t) => t.id === id)
      if (!tag) return d
      const gone = new Set(tag.group_id ? d.tags.filter((t) => t.group_id === tag.group_id && t.code_id === tag.code_id).map((t) => t.id) : [id])
      return { ...d, tags: d.tags.filter((t) => !gone.has(t.id)), theme_extracts: d.theme_extracts.filter((x) => !gone.has(x.tag_id)) }
    })
  }
  setTagStatus(id: string, status: Tag['status']) {
    this.updateTag(id, { status })
  }

  // ===== Theme =====
  addTheme(label: string, member_code_ids: string[], rationale = '', extra: Partial<Theme> = {}): string {
    const id = newId('theme')
    this.apply((d) => withLog({ ...d, themes: [...d.themes, { id, label, member_code_ids, rationale, status: 'candidate', parent_id: null, ...extra }] }, 'theme:' + id, 'create', `テーマ候補を作成「${label}」`))
    return id
  }
  updateTheme(id: string, patch: Partial<Theme>) {
    this.apply((d) => {
      const before = d.themes.find((t) => t.id === id)
      if (!before) return d
      let next: Doc = { ...d, themes: d.themes.map((t) => (t.id === id ? { ...t, ...patch } : t)) }
      if (patch.label !== undefined && patch.label !== before.label) next = withLog(next, 'theme:' + id, 'rename', `テーマ改名「${before.label}」 → 「${patch.label}」`)
      if (patch.concept !== undefined && patch.concept !== (before.concept ?? '')) next = withLog(next, 'theme:' + id, 'concept', `テーマ「${patch.label ?? before.label}」の中心概念を変更 → 「${patch.concept}」`)
      if (patch.status !== undefined && patch.status !== before.status) next = withLog(next, 'theme:' + id, 'status', `テーマ「${before.label}」を${patch.status === 'theme' ? 'テーマとして確定' : '候補に戻した'}`)
      if (patch.parent_id !== undefined && patch.parent_id !== (before.parent_id ?? null)) next = withLog(next, 'theme:' + id, 'parent', `テーマ「${before.label}」の親を変更 → 「${d.themes.find((t) => t.id === patch.parent_id)?.label ?? 'なし'}」`)
      return next
    })
  }
  deleteTheme(id: string) {
    this.apply((d) => withLog({
      ...d,
      themes: d.themes.filter((t) => t.id !== id).map((t) => (t.parent_id === id ? { ...t, parent_id: null } : t)),
      claims: d.claims.filter((c) => c.theme_id !== id),
      theme_extracts: d.theme_extracts.filter((x) => x.theme_id !== id),
      memos: d.memos.filter((m) => !(m.target === 'theme' && m.target_id === id)),
    }, 'theme:' + id, 'delete', `テーマ削除「${d.themes.find((t) => t.id === id)?.label ?? ''}」`))
    this.apply((d) => Store.cleanMap(d), { undoable: false })
  }
  // 抜粋（タグ）1件ごとの、テーマへの所属・役割・メモ
  setThemeExtract(theme_id: string, tag_id: string, patch: Partial<Pick<ThemeExtract, 'include' | 'role' | 'note'>>) {
    const id = `${theme_id}:${tag_id}`
    this.apply((d) => {
      const cur = d.theme_extracts.find((x) => x.id === id) ?? { id, theme_id, tag_id, include: null, role: '' as ExtractRole, note: '' }
      const next = { ...cur, ...patch }
      const rest = d.theme_extracts.filter((x) => x.id !== id)
      const empty = next.include === null && next.role === '' && !next.note
      return { ...d, theme_extracts: empty ? rest : [...rest, next] }
    })
  }

  // ===== 分析の前提・日誌 =====
  private static cleanMap(d: Doc): Doc {
    const m = d.settings.map
    if (!m) return d
    const alive = new Set([...d.themes.map((t) => t.id), ...d.codes.map((c) => c.id)])
    const pos = Object.fromEntries(Object.entries(m.pos ?? {}).filter(([id]) => alive.has(id)))
    const links = (m.links ?? []).filter((l) => alive.has(l.a) && alive.has(l.b))
    if (Object.keys(pos).length === Object.keys(m.pos ?? {}).length && links.length === (m.links ?? []).length) return d
    return { ...d, settings: { ...d.settings, map: { ...m, pos, links } } }
  }
  // テーママップの配置・関係線・保存した版
  updateMap(fn: (m: MapState) => MapState, log?: string) {
    this.apply((d) => {
      const cur = normalizeMap(d.settings.map)
      const next = fn(cur)
      if (next === cur) return d
      const out: Doc = { ...d, settings: { ...d.settings, map: next } }
      return log ? withLog(out, 'map', 'map', log) : out
    })
  }
  setPremise(key: string, value: string) {
    this.apply((d) => (d.premises[key] === value ? d : withLog({ ...d, premises: { ...d.premises, [key]: value } }, 'premise:' + key, 'edit', `分析の前提「${key}」を更新`)))
  }
  addJournal(text: string): string {
    const id = newId('jr')
    this.apply((d) => ({ ...d, journal: [...d.journal, { id, created_at: nowIso(), kind: 'journal', text }] }))
    return id
  }
  updateJournal(id: string, text: string) {
    this.apply((d) => ({ ...d, journal: d.journal.map((j) => (j.id === id ? { ...j, text } : j)) }))
  }
  deleteJournal(id: string) {
    this.apply((d) => ({ ...d, journal: d.journal.filter((j) => j.id !== id) }))
  }

  // ===== メモ =====
  addMemo(target: MemoTarget, target_id: string, text: string, kind: MemoKind = ''): string {
    const id = newId('memo')
    this.apply((d) => ({ ...d, memos: [...d.memos, { id, target, target_id, text, created_at: nowIso(), ...(kind ? { kind } : {}) }] }))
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
  // 区分の名前の一覧を変える。同じ位置の名前を書き換えたときは、付けてある区分も新しい名前にする
  setCategories(next: string[]) {
    this.apply((d) => {
      const cur = categoriesOf(d)
      const names = [...new Set(next.map((x) => x.trim()).filter(Boolean))]
      const renamed = new Map<string, string>()
      if (names.length === cur.length) cur.forEach((old, i) => { if (old !== names[i] && !names.includes(old)) renamed.set(old, names[i]) })
      return {
        ...d,
        settings: { ...d.settings, categories: names },
        interviews: d.interviews.map((i) => (i.category && renamed.has(i.category) ? { ...i, category: renamed.get(i.category) } : i)),
      }
    })
  }
  updateSettings(patch: Partial<Settings>) {
    this.apply((d) => ({ ...d, settings: { ...d.settings, ...patch } }), { undoable: false })
  }

  // ===== 表示用ヘルパ =====
  // 同じ話者の連続発話は常に1行に結合して表示する（元の分割と時刻は保持）
  // 「全文」「★」の表示では非表示の発話も並べる（非表示のものは別のブロックになる）。
  // それ以外では非表示の発話を除き、見た目で隣り合うブロックどうしをつなげられる。
  displayBlocks(interview_id: string, withHidden = this.ui.filter === 'full' || this.ui.filter === 'starred'): Utterance[][] {
    const utts = this.doc.utterances.filter((u) => u.interview_id === interview_id && (withHidden || !u.hidden)).sort((a, b) => a.index - b.index)
    return groupConsecutive(utts)
  }
}

export const store = new Store()

export function useStore() {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export type { UiState, Memo }
