// ===== データモデル（仕様書 §1） =====

export type Speaker = '聞き手' | '語り手'

export interface Interview {
  id: string
  code: string // A / K / N / F / Ku / Yo …
  name: string
  date: string
  attrs: Record<string, string> // 所属・参加回数・発表回数・発表有無・同行者・外伝 など
  source_file: string
  created_at: string
  source_mtime?: number // 取り込み元ファイルの更新時刻（フォルダ取り込みのとき）
  read_through?: boolean // コーディング前に通読した
  audio_checked?: boolean // 音声と照合した
  audio_file?: string // 対応する音声ファイル名
  case_note?: string // その人の語り全体についての分析メモ
  category?: string // 語り手の区分（ビギナー／ベテラン など）。名前の一覧は Settings.categories
}

export interface Utterance {
  id: string
  interview_id: string
  index: number
  start_time: string // "hh:mm:ss"
  speaker_raw: string // 取り込み元の話者名
  speaker: string // 表示名（マッピング後）
  role: Speaker
  text: string
  starred: boolean
  hidden: boolean // 相槌などを非表示にする（削除はしない）
  // ここから下は、このツールの中だけの編集。取り込み元の書き起こしファイルは書き換えない
  source_text?: string // 本文を直したときの、元ファイルの文（直していなければ無い）
  join?: 'merge' | 'break' // 表示のブロック：前の発話とつなげる／ここで分ける（無ければ、同じ話者が続くあいだ1つ）
  piece?: boolean // 発話を途中で分けたときの、後ろ側
}

// コードのグループは自由な文字列。並びと色は Settings.groups / group_colors が持つ
export type CodeGroup = string
export const DEFAULT_GROUP = '未分類'
export const GROUP_PALETTE = ['#2f80ed', '#27ae60', '#eb5757', '#f2994a', '#9b51e0', '#00a3a3', '#d4a017', '#e056a0', '#6c7ae0', '#a3b82c', '#56b4e9', '#c46a3a', '#8d6e63', '#b565d9', '#4fb39a', '#d98880', '#7f8c9a', '#5d6d9e']

export interface Code {
  id: string
  label: string
  short_id: string
  group: CodeGroup
  description: string
  color: string
  parent_id: string | null
  shortcut: string | null // 1〜9・a〜z
  order: number
}

export type TagOrigin = 'human' | 'ai'
export type TagStatus = 'candidate' | 'confirmed' | 'rejected'

export interface Tag {
  id: string
  utterance_id: string
  code_id: string
  span: [number, number] | null
  note: string
  origin: TagOrigin
  status: TagStatus
  created_at: string
  group_id?: string // 複数の発話にまたがる1つの抜粋を成すタグ同士が共有する ID
}

export interface Theme {
  id: string
  label: string
  member_code_ids: string[]
  rationale: string
  // ---- テーマ定義カード（Braun & Clarke 段階5）。どれも空でよい ----
  concept?: string // 中心となる概念（central organizing concept）
  definition?: string // 2文ほどの説明
  includes?: string // 何であるか
  excludes?: string // 何でないか
  rq_contribution?: string // RQ への答えにどう貢献するか
  parent_id?: string | null // サブテーマのときの親テーマ
  status?: 'candidate' | 'theme' // 候補か、定義まで済んだテーマか
}

// 抜粋（＝タグ）単位でのテーマへの所属。コードの所属とは別に、1件ずつ上書きできる
export type ExtractRole = '' | 'support' | 'tension'
export interface ThemeExtract {
  id: string // `${theme_id}:${tag_id}`
  theme_id: string
  tag_id: string
  include: boolean | null // null＝コードの所属に従う／true＝個別に足す／false＝このテーマからは外す
  role: ExtractRole // support＝テーマを支える／tension＝反例・緊張・逸脱
  note: string
}

// 分析日誌（手書き）と変更履歴（自動）
export interface JournalEntry {
  id: string
  created_at: string
  kind: 'journal' | 'log'
  text: string
  ref?: string // 自動記録の対象（code:xxx / theme:xxx など）
  action?: string // 自動記録の種類（create / rename / delete / group など）
}

// 分析の前提（6つの決定と3種類の問い）。キーは PREMISE_FIELDS を参照
export type Premises = Record<string, string>
export const PREMISE_FIELDS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'rq', label: '研究全体の問い（RQ）', hint: '分析を進めるうちに洗練されてよい' },
  { key: 'interview_questions', label: '参加者に尋ねた質問', hint: 'これをそのままテーマ名にしない' },
  { key: 'coding_questions', label: 'コーディングと分析を導く問い', hint: 'データに向かうときに自分が立てる問い' },
  { key: 'ta_type', label: 'どの TA を使うか', hint: 'reflexive / codebook / coding reliability と、その理由' },
  { key: 'theme_criteria', label: '何をテーマと数えるか', hint: '出現の多さと keyness。どの単位で数え、数に何を意味させるか' },
  { key: 'scope', label: '全体の記述か、一側面の詳細か', hint: '' },
  { key: 'orientation', label: '帰納と理論をどう混ぜるか', hint: '二者択一にしない' },
  { key: 'level', label: 'semantic と latent をどう混ぜるか', hint: '二者択一にしない' },
  { key: 'epistemology', label: '認識論', hint: '語りを経験の報告として扱うのか、社会的に作られたものとして扱うのか' },
  { key: 'positionality', label: '自分の立場と前提', hint: '研究者の主観性は資源。自分がこのデータをどう読みがちか' },
]

export type MemoTarget = 'interview' | 'utterance' | 'code' | 'theme'
// reading＝最初の読み／alt＝別の読み／premise＝そう読んだ自分の前提
export type MemoKind = '' | 'reading' | 'alt' | 'premise'

export interface Memo {
  id: string
  target: MemoTarget
  target_id: string
  text: string
  created_at: string
  kind?: MemoKind
}

export type ClaimMark = '○' | '△' | '×' | '—' | ''

// 主張×人の表：theme_id × interview_id → ○／△／×／—
export interface ClaimCell {
  id: string // `${theme_id}:${interview_id}`
  theme_id: string
  interview_id: string
  mark: ClaimMark
}

export interface Settings {
  speaker_map: Record<string, { name: string; role: Speaker }>
  api_key: string
  ai_model: string
  typo_model: string // 誤字修正の提案に使うモデル
  merge_consecutive: boolean
  groups: string[] // コードのグループの並び
  group_colors: Record<string, string>
  interviewer_pattern: string // 聞き手の話者名に含まれる語（正規表現、| 区切り可）
  map?: MapState // テーママップの配置・関係線・保存した版
  categories?: string[] // 語り手の区分の名前（並び順）
}

// ===== テーママップ（thematic map）=====
export interface MapNode { id: string; kind: 'theme' | 'sub' | 'code'; label: string; lines: string[]; color: string; candidate: boolean; x: number; y: number; w: number; h: number }
export interface MapEdge { id: string; a: string; b: string; kind: 'sub' | 'code' | 'link'; label: string }
export interface MapData { nodes: MapNode[]; edges: MapEdge[]; trayY?: number }
export interface MapLink { id: string; a: string; b: string; label: string } // テーマ同士の関係（対立する、前提になる、など）
export interface MapSnapshot { id: string; name: string; created_at: string; data: MapData }
export interface MapState {
  pos: Record<string, { x: number; y: number }> // 自分で動かしたノードの位置
  links: MapLink[]
  snapshots: MapSnapshot[] // 初期のマップ → 発展 → 最終、と変化を残す
  show_codes: boolean
}
export const EMPTY_MAP: MapState = { pos: {}, links: [], snapshots: [], show_codes: true }
// 古いデータや壊れた値が来ても、図が描ける形に整える
export function normalizeMap(m: Partial<MapState> | undefined | null): MapState {
  const pos: MapState['pos'] = {}
  for (const [id, p] of Object.entries(m?.pos ?? {})) if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) pos[id] = { x: p.x, y: p.y }
  return {
    pos,
    links: Array.isArray(m?.links) ? m!.links.filter((l) => l && l.id && l.a && l.b) : [],
    snapshots: Array.isArray(m?.snapshots) ? m!.snapshots.filter((x) => x && x.data && Array.isArray(x.data.nodes) && Array.isArray(x.data.edges)) : [],
    show_codes: m?.show_codes !== false,
  }
}
// コードの色の上に載せる文字色（明るい色には濃い字、暗い色には白い字）
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '')
  if (!m) return '#fff'
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 165 ? '#1d2a30' : '#fff'
}

export interface Doc {
  interviews: Interview[]
  utterances: Utterance[]
  codes: Code[]
  tags: Tag[]
  themes: Theme[]
  memos: Memo[]
  claims: ClaimCell[]
  theme_extracts: ThemeExtract[]
  journal: JournalEntry[]
  premises: Premises
  settings: Settings
}

export const DEFAULT_SETTINGS: Settings = {
  speaker_map: {},
  api_key: '',
  ai_model: 'claude-opus-5-5',
  typo_model: 'claude-fable-5-1',
  merge_consecutive: true,
  groups: [DEFAULT_GROUP],
  group_colors: {},
  interviewer_pattern: '',
}

export function emptyDoc(): Doc {
  return {
    interviews: [],
    utterances: [],
    codes: [],
    tags: [],
    themes: [],
    memos: [],
    claims: [],
    theme_extracts: [],
    journal: [],
    premises: {},
    settings: { ...DEFAULT_SETTINGS, groups: [...DEFAULT_SETTINGS.groups], group_colors: {} },
  }
}

let counter = 0
export function newId(prefix = 'x'): string {
  counter += 1
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

// グループの並び：設定にあるもの → コードにだけ現れるもの
export function groupsOf(doc: Pick<Doc, 'codes' | 'settings'>): string[] {
  const out = [...(doc.settings.groups ?? [])]
  for (const c of doc.codes) if (!out.includes(c.group)) out.push(c.group)
  if (out.length === 0) out.push(DEFAULT_GROUP)
  return out
}
// グループの色を決めて覚えておく（並べ替えても色が変わらないように）。
// まだ色が決まっていないグループには、中のコードの色、なければまだ使っていない色を割り当てる。
export function pinGroupColors<T extends Pick<Doc, 'codes' | 'settings'>>(doc: T): T {
  const colors: Record<string, string> = { ...(doc.settings.group_colors ?? {}) }
  const names = groupsOf(doc)
  let changed = false
  for (const g of names) {
    if (colors[g]) continue
    const used = new Set(Object.values(colors).map((c) => c.toLowerCase()))
    const own = doc.codes.find((c) => c.group === g && c.color)?.color
    colors[g] = own && !used.has(own.toLowerCase()) ? own : GROUP_PALETTE.find((c) => !used.has(c)) ?? GROUP_PALETTE[names.indexOf(g) % GROUP_PALETTE.length]
    changed = true
  }
  return changed ? { ...doc, settings: { ...doc.settings, group_colors: colors } } : doc
}
export function groupColor(doc: Pick<Doc, 'codes' | 'settings'>, group: string): string {
  const set = doc.settings.group_colors?.[group]
  if (set) return set
  const i = Math.max(0, groupsOf(doc).indexOf(group))
  return GROUP_PALETTE[i % GROUP_PALETTE.length]
}

// 聞き手かどうかを話者名から判定する
export function isInterviewerName(name: string, pattern: string): boolean {
  const p = (pattern || '').trim()
  if (p) {
    try { if (new RegExp(p, 'i').test(name)) return true } catch { if (name.toLowerCase().includes(p.toLowerCase())) return true }
  }
  return /interviewer|聞き手|インタビュア/i.test(name)
}

// ===== 語り手の区分（ビギナー／ベテラン など）=====
export const DEFAULT_CATEGORIES = ['ビギナー', 'ベテラン']
const CATEGORY_COLORS = ['#2a9d8f', '#e08a2e', '#8a6fd1', '#c0577a', '#5b8def', '#7a9a3a']
export function categoriesOf(doc: { settings: Settings }): string[] {
  const c = doc.settings.categories
  return Array.isArray(c) ? c.filter((x) => typeof x === 'string' && x.trim()) : DEFAULT_CATEGORIES
}
export function categoryColor(doc: { settings: Settings }, name: string | undefined): string {
  const i = name ? categoriesOf(doc).indexOf(name) : -1
  return i < 0 ? '#8a949c' : CATEGORY_COLORS[i % CATEGORY_COLORS.length]
}
// 区分ごとにインタビューを並べる（区分の並び順 → 区分なし。区分の中は元の順）
export function byCategory<T extends { category?: string }>(doc: { settings: Settings }, list: T[]): { name: string; items: T[] }[] {
  const cats = categoriesOf(doc)
  const out = cats.map((name) => ({ name, items: list.filter((x) => x.category === name) }))
  const rest = list.filter((x) => !x.category || !cats.includes(x.category))
  if (rest.length) out.push({ name: '', items: rest })
  return out.filter((g) => g.items.length > 0)
}

// 語り手の番号（P01, P02 …）。名前の代わりに画面と書き出しに出す
export function nextParticipantCode(doc: Doc): string {
  const used = doc.interviews.map((i) => /^P(\d+)$/.exec(i.code)).filter(Boolean).map((m) => Number(m![1]))
  return 'P' + String(Math.max(0, ...used) + 1).padStart(2, '0')
}
