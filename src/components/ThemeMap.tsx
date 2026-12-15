import { useEffect, useMemo, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { store, useStore } from '../store'
import { MapData, MapNode, newId, nowIso } from '../types'
import { bounds, buildMap, mapState } from '../lib/map'
import { useDisplay } from '../lib/display'
import { downloadText } from '../lib/download'
import { Icon } from './Icons'

interface Palette { bg: string; ink: string; muted: string; edge: string; themeFill: string; themeStroke: string; subFill: string; codeFill: string; link: string; sel: string }
const LIGHT: Palette = { bg: '#ffffff', ink: '#202d33', muted: '#627179', edge: '#b9c6c3', themeFill: '#e4f3ee', themeStroke: '#106d60', subFill: '#ffffff', codeFill: '#f3f5f5', link: '#b3661a', sel: '#f79f55' }
const DARK: Palette = { bg: '#1c242a', ink: '#e1e9ec', muted: '#a6b6bd', edge: '#52636c', themeFill: '#233e3b', themeStroke: '#79d7bf', subFill: '#1c242a', codeFill: '#243036', link: '#f3bf75', sel: '#f79f55' }
const FONT = '"Noto Sans JP","Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif'

// 図そのもの。画面表示と書き出し（SVG / PNG）で同じものを使う
function MapSvg({ data, pal, selected, onNodeDown, onEdgeClick, onNodeDouble }: {
  data: MapData; pal: Palette; selected?: string | null
  onNodeDown?: (e: React.PointerEvent, n: MapNode) => void
  onEdgeClick?: (id: string) => void
  onNodeDouble?: (n: MapNode) => void
}) {
  const { w, h } = bounds(data)
  const at = new Map(data.nodes.map((n) => [n.id, n]))
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} fontFamily={FONT}>
      <rect width={w} height={h} fill={pal.bg} />
      {data.trayY !== undefined && (
        <g>
          <line x1={24} x2={w - 24} y1={data.trayY} y2={data.trayY} stroke={pal.edge} strokeDasharray="3 5" />
          <text x={40} y={data.trayY + 20} fontSize={12} fill={pal.muted}>どのテーマにも入っていないコード（テーマの上へドラッグすると入ります）</text>
        </g>
      )}
      {data.edges.map((e) => {
        const a = at.get(e.a), b = at.get(e.b)
        if (!a || !b) return null
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
        const on = selected === e.id
        const stroke = on ? pal.sel : e.kind === 'sub' ? pal.themeStroke : e.kind === 'link' ? pal.link : pal.edge
        return (
          <g key={e.id} onClick={e.kind === 'link' && onEdgeClick ? (ev) => { ev.stopPropagation(); onEdgeClick(e.id) } : undefined} style={e.kind === 'link' && onEdgeClick ? { cursor: 'pointer' } : undefined}>
            {e.kind === 'link' && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} />}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={e.kind === 'sub' ? 2.2 : e.kind === 'link' ? 1.8 : 1.1} strokeDasharray={e.kind === 'link' ? '7 5' : undefined} />
            {e.label && (
              <g>
                <rect x={mx - (e.label.length * 12 + 14) / 2} y={my - 11} width={e.label.length * 12 + 14} height={22} rx={11} fill={pal.bg} stroke={stroke} />
                <text x={mx} y={my + 4} fontSize={12} textAnchor="middle" fill={pal.ink}>{e.label}</text>
              </g>
            )}
          </g>
        )
      })}
      {data.nodes.map((n) => {
        const on = selected === n.id
        const size = n.kind === 'theme' ? 15 : n.kind === 'sub' ? 13 : 12
        const lh = n.kind === 'code' ? 16 : size + 5
        const top = n.y - ((n.lines.length - 1) * lh) / 2 + size * 0.36
        return (
          <g key={n.id} onPointerDown={onNodeDown ? (e) => onNodeDown(e, n) : undefined} onDoubleClick={onNodeDouble ? () => onNodeDouble(n) : undefined} style={onNodeDown ? { cursor: 'grab' } : undefined}>
            {n.kind === 'code' ? (
              <>
                <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={n.h / 2 > 14 ? 12 : n.h / 2} fill={pal.codeFill} stroke={on ? pal.sel : pal.edge} strokeWidth={on ? 2.5 : 1} />
                <circle cx={n.x - n.w / 2 + 11} cy={n.y} r={4.5} fill={n.color} />
              </>
            ) : (
              <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={n.kind === 'theme' ? 14 : 10} fill={n.kind === 'theme' ? pal.themeFill : pal.subFill} stroke={on ? pal.sel : pal.themeStroke} strokeWidth={on ? 3 : n.kind === 'theme' ? 2 : 1.5} strokeDasharray={n.candidate && !on ? '6 4' : undefined} />
            )}
            {n.lines.map((l, i) => (
              <text key={i} x={n.kind === 'code' ? n.x + 6 : n.x} y={top + i * lh} fontSize={size} fontWeight={n.kind === 'code' ? 500 : 700} textAnchor="middle" fill={pal.ink} style={{ userSelect: 'none' }}>{l}</text>
            ))}
          </g>
        )
      })}
    </svg>
  )
}

function stamp() { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}` }

export function ThemeMap() {
  const { doc } = useStore()
  const d = useDisplay()
  const st = mapState(doc)
  const live = useMemo(() => buildMap(doc), [doc.themes, doc.codes, doc.settings.map])
  const [snapId, setSnapId] = useState('')
  const snap = st.snapshots.find((s) => s.id === snapId)
  const [sel, setSel] = useState<string | null>(null)
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const move = useRef<{ id: string; ox: number; oy: number; moved: boolean } | null>(null)

  const data: MapData = useMemo(() => {
    if (snap) return snap.data
    if (!drag) return live
    return { ...live, nodes: live.nodes.map((n) => (n.id === drag.id ? { ...n, x: drag.x, y: drag.y } : n)) }
  }, [live, snap, drag])
  const pal = d.dark ? DARK : LIGHT
  // 開いたときと版を切り替えたときは、全体が横に収まる倍率にする
  const fit = () => { const box = ref.current; if (!box) return; const b = bounds(snap ? snap.data : live); setZoom(Math.max(0.4, Math.min(1, +Math.min((box.clientWidth - 8) / b.w, (box.clientHeight - 8) / b.h).toFixed(2)))) }
  useEffect(fit, [snapId]) // eslint-disable-line react-hooks/exhaustive-deps
  const node = live.nodes.find((n) => n.id === sel)
  const link = st.links.find((l) => l.id === sel)
  const isTheme = (n?: MapNode) => !!n && n.kind !== 'code'

  const point = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left + ref.current!.scrollLeft) / zoom, y: (e.clientY - r.top + ref.current!.scrollTop) / zoom }
  }
  const onNodeDown = (e: React.PointerEvent, n: MapNode) => {
    e.stopPropagation()
    // 関係線を引いている途中なら、相手のテーマを選ぶ
    if (linkFrom) {
      if (isTheme(n) && n.id !== linkFrom) {
        const label = prompt('2つのテーマの関係（例：対立する／前提になる／支える）。空でもかまいません', '') ?? null
        if (label !== null) store.updateMap((m) => ({ ...m, links: [...m.links, { id: newId('ln'), a: linkFrom, b: n.id, label: label.trim() }] }), 'テーママップに関係線を追加')
      }
      setLinkFrom(null)
      return
    }
    if (e.button !== 0) return
    const p = point(e)
    move.current = { id: n.id, ox: p.x - n.x, oy: p.y - n.y, moved: false }
    setSel(n.id)
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  }
  // ドラッグ中の位置。ノードが左や上にはみ出さないところで止める
  const where = (e: { clientX: number; clientY: number }, m: { id: string; ox: number; oy: number }) => {
    const n = live.nodes.find((x) => x.id === m.id)
    const p = point(e)
    return { x: Math.max((n?.w ?? 60) / 2 + 10, p.x - m.ox), y: Math.max((n?.h ?? 30) / 2 + 10, p.y - m.oy) }
  }
  const onMove = (e: React.PointerEvent) => {
    const m = move.current
    if (!m) return
    const { x, y } = where(e, m)
    const n = live.nodes.find((k) => k.id === m.id)
    if (!m.moved && Math.hypot(x - (n?.x ?? x), y - (n?.y ?? y)) < 4) return
    m.moved = true
    setDrag({ id: m.id, x, y })
  }
  // ウィンドウの切り替えなどでドラッグが途切れたら、動かさずにやめる
  const cancelDrag = () => { move.current = null; setDrag(null) }
  const onUp = (e: React.PointerEvent) => {
    const m = move.current
    move.current = null
    if (!m || !m.moved) { setDrag(null); return }
    const drag = where(e, m)
    const moved = live.nodes.find((n) => n.id === m.id)
    // コードをテーマの上に落としたら、そのテーマに入れる
    const target = moved?.kind === 'code' ? live.nodes.find((n) => n.kind !== 'code' && Math.abs(drag.x - n.x) < n.w / 2 && Math.abs(drag.y - n.y) < n.h / 2) : undefined
    if (target) {
      const t = store.doc.themes.find((x) => x.id === target.id)
      store.batch(() => {
        if (t && !t.member_code_ids.includes(m.id)) store.updateTheme(t.id, { member_code_ids: [...t.member_code_ids, m.id] })
        store.updateMap((s) => { const pos = { ...s.pos }; delete pos[m.id]; return { ...s, pos } })
      })
    } else {
      store.updateMap((s) => ({ ...s, pos: { ...s.pos, [m.id]: { x: Math.round(drag.x), y: Math.round(drag.y) } } }))
    }
    setDrag(null)
  }
  const open = (n: MapNode) => (n.kind === 'code' ? store.setUi({ view: 'codebook', selected_code_id: n.id, map_open: false }) : store.setUi({ view: 'themes', selected_theme_id: n.id, map_open: false }))

  const svgText = (dataFor: MapData) => '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(<MapSvg data={dataFor} pal={LIGHT} />)
  const savePng = () => {
    const { w, h } = bounds(data)
    const img = new Image()
    const url = URL.createObjectURL(new Blob([svgText(data)], { type: 'image/svg+xml;charset=utf-8' }))
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = w * 2; c.height = h * 2
      const g = c.getContext('2d')!
      g.scale(2, 2); g.drawImage(img, 0, 0)
      URL.revokeObjectURL(url)
      c.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `thematic-map_${stamp()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) })
    }
    img.src = url
  }
  const themesOf = node?.kind === 'code' ? doc.themes.filter((t) => t.member_code_ids.includes(node.id)) : []

  return (
    <section className="map-view">
      <div className="toolbar">
        <b>テーママップ</b>
        <select value={snapId} onChange={(e) => { setSnapId(e.target.value); setSel(null) }} aria-label="表示するマップ" title="保存した時点のマップを見比べる">
          <option value="">いまの状態</option>
          {st.snapshots.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.created_at.slice(0, 10)}）</option>)}
        </select>
        {!snap && <>
          <label className="check" title="テーマに入っているコードと、まだ入っていないコードも図に出す"><input type="checkbox" checked={st.show_codes} onChange={(e) => store.updateMap((m) => ({ ...m, show_codes: e.target.checked }))} />コードも出す</label>
          <button className="small" title="自分で動かした位置を捨てて、自動で並べ直す" onClick={() => { if (confirm('自分で動かした位置を捨てて、自動で並べ直しますか？')) store.updateMap((m) => ({ ...m, pos: {} })) }}>並べ直す</button>
          <button className="small" title="いまの図を名前を付けて残す（初期のマップ → 見直し後 → 最終、と変化を追える）" disabled={live.nodes.length === 0} onClick={() => {
            const name = prompt('このマップの名前（例：初期のマップ、見直し後、最終）', `マップ ${st.snapshots.length + 1}`)
            if (name?.trim()) store.updateMap((m) => ({ ...m, snapshots: [...m.snapshots, { id: newId('snap'), name: name.trim(), created_at: nowIso(), data: JSON.parse(JSON.stringify(live)) }] }), `テーママップを保存「${name.trim()}」`)
          }}>この時点を残す</button>
        </>}
        {snap && <button className="small danger" onClick={() => { if (confirm(`保存したマップ「${snap.name}」を消しますか？`)) { store.updateMap((m) => ({ ...m, snapshots: m.snapshots.filter((s) => s.id !== snap.id) })); setSnapId('') } }}>この版を消す</button>}
        <span className="spacer" />
        <button className="small flat" onClick={fit} title="全体が収まる大きさにする">全体</button>
        <button className="small flat" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} title="縮小">−</button>
        <span className="muted">{Math.round(zoom * 100)}%</span>
        <button className="small flat" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} title="拡大">＋</button>
        <button className="small" onClick={() => downloadText(`thematic-map_${stamp()}.svg`, svgText(data), 'image/svg+xml;charset=utf-8')} title="論文の図に使える形式（白地）">SVG</button>
        <button className="small" onClick={savePng}>PNG</button>
      </div>
      <div className="map-canvas">
        {linkFrom && <div className="map-note">関係線：相手のテーマをクリックしてください。<button className="small flat" onClick={() => setLinkFrom(null)}>やめる</button></div>}
        {snap && <div className="map-note">「{snap.name}」（{new Date(snap.created_at).toLocaleString()} に保存）を表示しています。見るだけで、動かせません。</div>}
        <div className="map-scroll" ref={ref} style={{ background: pal.bg }} onPointerMove={snap ? undefined : onMove} onPointerUp={snap ? undefined : onUp} onPointerCancel={cancelDrag} onLostPointerCapture={() => { if (move.current) cancelDrag() }} onPointerDown={() => { setSel(null) }}>
        {data.nodes.length === 0 ? (
          <div className="empty">テーマ候補がまだありません。左の「テーマ」に名前を書いて候補を作るか、コードにチェックを入れて束ねると、ここに図ができます。</div>
        ) : (
          <div style={{ transform: `scale(${zoom})`, transformOrigin: '0 0', width: 'max-content' }}>
            <MapSvg data={data} pal={pal} selected={sel} onNodeDown={snap ? undefined : onNodeDown} onEdgeClick={snap ? undefined : setSel} onNodeDouble={snap ? undefined : open} />
          </div>
        )}
        </div>
        {!snap && (node || link) && (
          <div className="map-card" onPointerDown={(e) => e.stopPropagation()}>
            {node && <>
              <b>{node.label}</b>
              <div className="muted">{node.kind === 'code' ? 'コード' : node.kind === 'sub' ? 'サブテーマ' : 'テーマ'}{node.kind !== 'code' && node.candidate ? '（候補）' : ''}</div>
              <button className="small" onClick={() => open(node)}>詳細を開く</button>
              {isTheme(node) && <button className="small" onClick={() => setLinkFrom(node.id)}>別のテーマとの関係線を引く</button>}
              {themesOf.map((t) => <button key={t.id} className="small" onClick={() => store.updateTheme(t.id, { member_code_ids: t.member_code_ids.filter((c) => c !== node.id) })}>「{t.label}」から外す</button>)}
              {st.pos[node.id] && <button className="small flat" onClick={() => store.updateMap((m) => { const pos = { ...m.pos }; delete pos[node.id]; return { ...m, pos } })}>自動の位置に戻す</button>}
            </>}
            {link && <>
              <b>関係線</b>
              <button className="small" onClick={() => { const l = prompt('関係の名前', link.label); if (l !== null) store.updateMap((m) => ({ ...m, links: m.links.map((x) => (x.id === link.id ? { ...x, label: l.trim() } : x)) })) }}>名前を変える</button>
              <button className="small danger" onClick={() => { store.updateMap((m) => ({ ...m, links: m.links.filter((x) => x.id !== link.id) })); setSel(null) }}>線を消す</button>
            </>}
          </div>
        )}
      </div>
      <div className="map-foot"><Icon name="check" size={14} />ドラッグで動かす ・ コードをテーマに重ねると、そのテーマに入る ・ ダブルクリックで詳細 ・ 破線の枠は候補、実線は確定したテーマ</div>
    </section>
  )
}
