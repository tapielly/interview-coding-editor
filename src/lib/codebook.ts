import { Code, CodeGroup, GROUP_PALETTE, newId } from '../types'

export type CodebookEntry = [CodeGroup, string, string]

// 初期状態のコードブックは空。コードは読みながら作る
export function buildInitialCodebook(): Code[] {
  return []
}

// [グループ, 変数ID, ラベル] の並びからコードを作る。同じ変数 ID が複数ある場合は C1a, C1b … と枝番を振る
export function buildCodebook(entries: CodebookEntry[]): Code[] {
  const seen = new Map<string, number>()
  const counts = new Map<string, number>()
  const groups: string[] = []
  for (const [g, vid] of entries) { counts.set(vid, (counts.get(vid) ?? 0) + 1); if (!groups.includes(g)) groups.push(g) }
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
      color: GROUP_PALETTE[groups.indexOf(group) % GROUP_PALETTE.length],
      parent_id: null,
      shortcut: null,
      order: i,
    }
  })
}
