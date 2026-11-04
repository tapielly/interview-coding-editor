import { Code, CodeGroup, newId } from '../types'

export const GROUP_COLORS: Record<CodeGroup, string> = {
  '学習': '#2f80ed',
  '識別・準備': '#27ae60',
  '接触': '#eb5757',
  '相互理解・再接触': '#f2994a',
  '着手': '#9b51e0',
  '設計への批評': '#219653',
  '謎解きの外': '#828282',
  'その他': '#4f4f4f',
}

export type CodebookEntry = [CodeGroup, string, string]

// 初期状態のコードブックは空。コードは同期フォルダの coding.json（または JSON 読み込み）から入る
export function buildInitialCodebook(): Code[] {
  return []
}

// [グループ, 変数ID, ラベル] の並びからコードを作る。同じ変数 ID が複数ある場合は C1a, C1b … と枝番を振る
export function buildCodebook(entries: CodebookEntry[]): Code[] {
  const seen = new Map<string, number>()
  const counts = new Map<string, number>()
  for (const [, vid] of entries) counts.set(vid, (counts.get(vid) ?? 0) + 1)
  return entries.map(([group, vid, label], i) => {
    const n = seen.get(vid) ?? 0
    seen.set(vid, n + 1)
    const short_id = (counts.get(vid) ?? 0) > 1 ? `${vid}${String.fromCharCode(97 + n)}` : vid
    return {
      id: newId('code'),
      label,
      short_id,
      group,
      description: '',
      color: GROUP_COLORS[group],
      parent_id: null,
      shortcut: null,
      order: i,
    }
  })
}
