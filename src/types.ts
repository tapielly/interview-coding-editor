// ===== データモデル（仕様書 §1） =====

export type Speaker = '聞き手' | '語り手'

export interface Interview {
  id: string
  code: string // A / K / N / F / Ku / Yo …
  name: string
  date: string
  attrs: Record<string, string> // 所属・参加回数・発表有無・同行者・懇親会・外伝 など
  source_file: string
  created_at: string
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
}

export type CodeGroup =
  | '学習'
  | '識別・準備'
  | '接触'
  | '相互理解・再接触'
  | '着手'
  | '設計への批評'
  | '謎解きの外'
  | 'その他'

export const CODE_GROUPS: CodeGroup[] = [
  '学習',
  '識別・準備',
  '接触',
  '相互理解・再接触',
  '着手',
  '設計への批評',
  '謎解きの外',
  'その他',
]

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
}

export interface Theme {
  id: string
  label: string
  member_code_ids: string[]
  rationale: string
}

export type MemoTarget = 'interview' | 'utterance' | 'code' | 'theme'

export interface Memo {
  id: string
  target: MemoTarget
  target_id: string
  text: string
  created_at: string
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
}

export interface Doc {
  interviews: Interview[]
  utterances: Utterance[]
  codes: Code[]
  tags: Tag[]
  themes: Theme[]
  memos: Memo[]
  claims: ClaimCell[]
  settings: Settings
}

export const DEFAULT_SETTINGS: Settings = {
  speaker_map: {},
  api_key: '',
  ai_model: 'claude-opus-5-5',
  typo_model: 'claude-fable-5-1',
  merge_consecutive: true,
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
    settings: { ...DEFAULT_SETTINGS },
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
