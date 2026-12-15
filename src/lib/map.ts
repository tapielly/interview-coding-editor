// テーママップ：テーマ・サブテーマ・コードの関係を図にするための配置計算
import { Doc, MapData, MapEdge, MapNode, MapState, normalizeMap } from '../types'

export function mapState(doc: Doc): MapState { return normalizeMap(doc.settings.map) }

// 日本語は語の切れ目がないので、文字数で折り返す
export function wrap(label: string, per: number, max: number): string[] {
  const chars = [...label.trim()]
  const lines: string[] = []
  for (let i = 0; i < chars.length && lines.length < max; i += per) lines.push(chars.slice(i, i + per).join(''))
  if (chars.length > per * max) lines[max - 1] = [...lines[max - 1]].slice(0, per - 1).join('') + '…'
  return lines.length ? lines : ['（名前なし）']
}
const width = (lines: string[], size: number, pad: number) => Math.max(...lines.map((l) => [...l].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 0.58 : 1), 0))) * size + pad

export function buildMap(doc: Doc): MapData {
  const st = mapState(doc)
  const ids = new Set(doc.themes.map((t) => t.id))
  const parentOf = new Map<string, string>()
  for (const t of doc.themes) {
    if (!t.parent_id || !ids.has(t.parent_id) || t.parent_id === t.id) continue
    // 循環になる親子は無視する
    let p: string | undefined = t.parent_id
    const seen = new Set([t.id])
    while (p && !seen.has(p)) { seen.add(p); p = parentOf.get(p) }
    if (!p) parentOf.set(t.id, t.parent_id)
  }
  const roots = doc.themes.filter((t) => !parentOf.has(t.id))
  const kids = (id: string) => doc.themes.filter((t) => parentOf.get(t.id) === id)
  const codes = new Map(doc.codes.map((c) => [c.id, c]))
  const nodes = new Map<string, MapNode>()
  const edges: MapEdge[] = []
  const auto = new Map<string, { x: number; y: number }>()

  const themeNode = (id: string, sub: boolean) => {
    const t = doc.themes.find((x) => x.id === id)!
    const lines = wrap(t.label, sub ? 9 : 10, 3)
    const size = sub ? 13 : 15
    nodes.set(id, { id, kind: sub ? 'sub' : 'theme', label: t.label, lines, color: '', candidate: t.status !== 'theme', x: 0, y: 0, w: Math.max(sub ? 96 : 120, width(lines, size, sub ? 28 : 36)), h: lines.length * (size + 5) + (sub ? 16 : 22) })
  }
  const codeNode = (id: string) => {
    if (nodes.has(id)) return
    const c = codes.get(id)
    if (!c) return
    const lines = wrap(c.label, 12, 2)
    nodes.set(id, { id, kind: 'code', label: c.label, lines, color: c.color, candidate: false, x: 0, y: 0, w: width(lines, 12, 30), h: lines.length * 16 + 10 })
  }

  // テーマを格子に置き、その周りにサブテーマとコードを輪に並べる
  const cols = Math.max(1, Math.ceil(Math.sqrt(roots.length)))
  const cellW = st.show_codes ? 620 : 400
  const cellH = st.show_codes ? 500 : 300
  const ring = (cx: number, cy: number, ids: string[], rx: number, ry: number, from = -Math.PI / 2) => {
    ids.forEach((id, i) => {
      if (auto.has(id)) return
      const a = from + (i * 2 * Math.PI) / Math.max(ids.length, 1)
      auto.set(id, { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) })
    })
  }
  const place = (id: string, cx: number, cy: number, depth: number) => {
    const t = doc.themes.find((x) => x.id === id)!
    auto.set(id, { x: cx, y: cy })
    themeNode(id, depth > 0)
    const subs = kids(id).map((k) => k.id)
    const own = st.show_codes ? t.member_code_ids.filter((c) => codes.has(c)) : []
    own.forEach(codeNode)
    const around = [...subs, ...own.filter((c) => !auto.has(c))]
    const far = depth === 0 ? 1 : 0.55
    ring(cx, cy, around, 215 * far, 165 * far, depth === 0 ? -Math.PI / 2 : Math.PI / 6)
    for (const c of own) edges.push({ id: `${id}>${c}`, a: id, b: c, kind: 'code', label: '' })
    for (const s of subs) {
      edges.push({ id: `${id}>${s}`, a: id, b: s, kind: 'sub', label: '' })
      const p = auto.get(s)!
      // サブテーマは親から少し遠ざけて、自分のコードを置く場所を空ける
      const fx = cx + (p.x - cx) * 1.25, fy = cy + (p.y - cy) * 1.25
      auto.delete(s)
      place(s, fx, fy, depth + 1)
    }
  }
  roots.forEach((t, i) => place(t.id, 330 + (i % cols) * cellW, 270 + Math.floor(i / cols) * cellH, 0))

  // どのテーマにも入っていないコードは、下にまとめて並べる
  let trayY: number | undefined
  if (st.show_codes) {
    const used = new Set(doc.themes.flatMap((t) => t.member_code_ids))
    const free = [...doc.codes].sort((a, b) => a.order - b.order).filter((c) => !used.has(c.id))
    if (free.length) {
      const rows = Math.max(1, Math.ceil(roots.length / cols))
      trayY = (roots.length ? 270 + (rows - 1) * cellH + 300 : 80)
      let x = 40, y = trayY + 44
      const maxW = Math.max(cols * cellW, 900)
      for (const c of free) {
        codeNode(c.id)
        const n = nodes.get(c.id)!
        if (x + n.w > maxW) { x = 40; y += 44 }
        auto.set(c.id, { x: x + n.w / 2, y })
        x += n.w + 12
      }
    }
  }

  for (const n of nodes.values()) {
    const p = st.pos[n.id] ?? auto.get(n.id) ?? { x: 100, y: 100 }
    n.x = Math.max(n.w / 2 + 12, p.x)
    n.y = Math.max(n.h / 2 + 12, p.y)
  }
  for (const l of st.links) if (nodes.has(l.a) && nodes.has(l.b)) edges.push({ id: l.id, a: l.a, b: l.b, kind: 'link', label: l.label })
  return { nodes: [...nodes.values()], edges, trayY }
}

export function bounds(data: MapData): { w: number; h: number } {
  let w = 700, h = 420
  for (const n of data.nodes) { w = Math.max(w, n.x + n.w / 2 + 60); h = Math.max(h, n.y + n.h / 2 + 60) }
  // 関係線の名前も図の中に収める
  const at = new Map(data.nodes.map((n) => [n.id, n]))
  for (const e of data.edges) { const a = at.get(e.a), b = at.get(e.b); if (e.label && a && b) w = Math.max(w, (a.x + b.x) / 2 + e.label.length * 6 + 30) }
  return { w, h }
}
