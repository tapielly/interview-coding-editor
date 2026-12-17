import { useEffect, useMemo, useState } from 'react'
import { codeDrag, groupDrag, groupDrop } from '../lib/dragcode'
import { store, useStore } from '../store'
import { Code, groupsOf, groupColor } from '../types'
import { countByCode, uniqueExtracts } from '../lib/analysis'
import { tagCurrentUtterance } from './TranscriptView'
import { display, pending } from '../lib/display'
import { Icon } from './Icons'

// 右カラム：コードブック（クリックでタグ付け、ショートカット割り当て）
export function CodebookPanel() {
  const { doc, ui } = useStore()
  const counts = useMemo(() => countByCode(doc.tags), [doc.tags])
  const [listening, setListening] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const groups = groupsOf(doc)

  // 現在のインタビュー内の件数
  const ivCounts = useMemo(() => {
    const m = new Map<string, number>()
    if (!ui.current_interview_id) return m
    const uids = new Set(doc.utterances.filter((u) => u.interview_id === ui.current_interview_id).map((u) => u.id))
    for (const t of uniqueExtracts(doc.tags.filter((x) => x.status === 'confirmed'))) if (uids.has(t.utterance_id)) m.set(t.code_id, (m.get(t.code_id) ?? 0) + 1)
    return m
  }, [doc.tags, doc.utterances, ui.current_interview_id])

  // キーの割り当て待ちの間は、押されたキーをここで受け取る（フォーカスの位置に頼らない）
  useEffect(() => {
    if (!listening) return
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Backspace' || e.key === 'Delete') store.updateCode(listening, { shortcut: null })
      else if (/^[1-9a-z]$/.test(e.key)) {
        if ('jkshyn'.includes(e.key) && !confirm(`「${e.key}」は移動・★・非表示・候補の承認などに使っているキーです。このコードに割り当てると、その操作はキーでできなくなります。割り当てますか？`)) { setListening(null); return }
        store.updateCode(listening, { shortcut: e.key }) // 同じキーを持つ別のコードからは store が外す
      }
      setListening(null)
    }
    const cancel = () => setListening(null)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', cancel)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', cancel) }
  }, [listening])

  const f = filter.trim().toLowerCase()
  const sorted = [...doc.codes].sort((a, b) => a.order - b.order)
  const parents = sorted.filter((c) => !c.parent_id)
  const childrenOf = (id: string) => sorted.filter((c) => c.parent_id === id)
  const matches = (c: Code) => !f || c.label.toLowerCase().includes(f) || c.short_id.toLowerCase().includes(f)
  const exact = doc.codes.find((c) => c.label.trim().toLowerCase() === f)
  const canCreate = !!f && !exact
  // 欄の名前でコードを作り（同名があればそれを使い）、今の発話か選択範囲に付ける
  const createAndTag = () => {
    const label = filter.trim()
    if (!label) return
    store.batch(() => {
      const id = exact?.id ?? store.addCode({ label, group: newGroup || groups[0] })
      if (store.ui.current_utterance_id || pending.state) tagCurrentUtterance(id)
    })
    setFilter('')
  }

  return (
    <div className="col-right">
      <div
        className="col-resize"
        title="ドラッグで幅を変える（ダブルクリックで元の幅）"
        onDoubleClick={() => display.set({ codesWidth: 0 })}
        onPointerDown={(e) => {
          e.preventDefault()
          const handle = e.currentTarget, panel = handle.parentElement!
          const startX = e.clientX, startW = panel.getBoundingClientRect().width
          handle.classList.add('on'); document.body.classList.add('resizing')
          const move = (ev: PointerEvent) => display.set({ codesWidth: Math.round(Math.max(160, Math.min(window.innerWidth * 0.6, startW + startX - ev.clientX))) })
          const up = () => { handle.classList.remove('on'); document.body.classList.remove('resizing'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
        }}
      />
      <div className="pane-head">
        コード
        <span className="spacer" />
        <button className="small flat" onClick={() => store.setUi({ view: 'codebook', map_open: false })}>整理する</button>
      </div>
      <div className="code-tools">
        <label className="field">
          <Icon name="search" size={16} />
          <input
            placeholder="絞り込み／新しいコード名"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); createAndTag() } if (e.key === 'Escape') { setFilter(''); (e.target as HTMLInputElement).blur() } }}
          />
        </label>
        {canCreate && (
          <div className="quick-create" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault() }}>
            <button className="small primary" onClick={createAndTag}>＋「{filter.trim()}」を作って付ける</button>
            <select value={newGroup || groups[0]} onChange={(e) => setNewGroup(e.target.value)} title="入れるグループ">{groups.map((g) => <option key={g}>{g}</option>)}</select>
          </div>
        )}
        <div className="help" style={{ marginTop: 6 }}>本文をドラッグで選ぶと、その場でコードを付けられます。選ばずにここをクリックすると、今の行全体に付きます。</div>
      </div>
      <div className="code-list">
        {doc.codes.length === 0 && <div className="empty">コードはまだありません。本文の気になる部分をドラッグで選ぶと、名前を付けて作れます。</div>}
        {groups.map((g) => {
          const items = parents.filter((c) => c.group === g && (matches(c) || childrenOf(c.id).some(matches)))
          // 中身のないグループも、ドラッグの落とし先として出しておく（絞り込み中は隠す）
          if (items.length === 0 && f) return null
          return (
            <div key={g} className="group-zone" {...groupDrop(g)}>
              <div className="code-group" {...groupDrag(g)} title="ドラッグでグループごと並べ替え"><span className="swatch" style={{ background: groupColor(doc, g) }} />{g}{items.length === 0 && <span className="help">（空）</span>}</div>
              {items.map((c) => (
                <div key={c.id}>
                  <CodeRow code={c} />
                  {childrenOf(c.id).filter(matches).map((ch) => <CodeRow key={ch.id} code={ch} child />)}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )

  function CodeRow({ code, child }: { code: Code; child?: boolean }) {
    const n = counts.get(code.id)
    const here = ivCounts.get(code.id) ?? 0
    return (
      <div
        className={'code-item' + (child ? ' child' : '') + (ui.selected_code_id === code.id ? ' selected' : '')}
        {...codeDrag(code.id)}
        onClick={() => tagCurrentUtterance(code.id)}
        onContextMenu={(e) => { e.preventDefault(); store.setUi({ selected_code_id: code.id, view: 'codebook', map_open: false }) }}
        title={`${code.label}\n${code.description}\n左クリック：タグ付け／右クリック：コードの詳細／ドラッグ：別のグループへ移す`}
      >
        <span className="swatch" style={{ background: code.color }} />
        <kbd
          tabIndex={0}
          className={(code.shortcut ? '' : 'unset ') + (listening === code.id ? 'listening' : '')}
          title="クリックしてから 1〜9・a〜z を押すと、そのキーでこのコードを付けられます（Delete で解除）"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setListening(listening === code.id ? null : code.id) }}
        >
          {listening === code.id ? '?' : code.shortcut ?? '·'}
        </kbd>
        <span className="sid">{code.short_id}</span>
        <span className="label">{code.label}</span>
        <span className="count">
          {here}/{n?.confirmed ?? 0}
          {n?.candidate ? <span style={{ color: 'var(--candidate)' }}>({n.candidate})</span> : null}
        </span>
      </div>
    )
  }
}
