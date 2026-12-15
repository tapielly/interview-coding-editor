import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { Code, groupsOf } from '../types'
import { countByCode, uniqueExtracts } from '../lib/analysis'
import { tagCurrentUtterance } from './TranscriptView'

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

  const onKeyCapture = (code: Code, e: React.KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') { setListening(null); return }
    if (e.key === 'Backspace' || e.key === 'Delete') { store.updateCode(code.id, { shortcut: null }); setListening(null); return }
    if (/^[1-9a-z]$/.test(e.key)) {
      // 既に同じキーを持つコードからは外す
      for (const c of doc.codes) if (c.shortcut === e.key && c.id !== code.id) store.updateCode(c.id, { shortcut: null })
      store.updateCode(code.id, { shortcut: e.key })
      setListening(null)
    }
  }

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
    const id = exact?.id ?? store.addCode({ label, group: newGroup || groups[0] })
    if (store.ui.current_utterance_id) tagCurrentUtterance(id)
    setFilter('')
  }

  return (
    <div className="col-right">
      <div className="pane-head">
        コードブック
        <span className="spacer" />
        <button className="small" onClick={() => store.setUi({ view: 'codebook' })}>編集</button>
      </div>
      <div style={{ padding: '6px 10px' }}>
        <input
          style={{ width: '100%' }}
          placeholder="絞り込み／新しいコード名（Enter で作って付ける）"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); createAndTag() } if (e.key === 'Escape') { setFilter(''); (e.target as HTMLInputElement).blur() } }}
        />
        {canCreate && (
          <div className="quick-create" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault() }}>
            <button className="small primary" onClick={createAndTag}>＋「{filter.trim()}」を作って付ける</button>
            <select value={newGroup || groups[0]} onChange={(e) => setNewGroup(e.target.value)} title="入れるグループ">{groups.map((g) => <option key={g}>{g}</option>)}</select>
          </div>
        )}
        <div className="help" style={{ marginTop: 4 }}>クリックで現在の発話にタグ。本文の一部を選択してからクリックすると、その部分だけに付きます。新しいコードは上の欄に名前を書いて Enter。</div>
      </div>
      <div className="code-list">
        {doc.codes.length === 0 && <div className="empty">コードはまだありません。読みながら、上の欄に名前を書いて Enter で作れます。</div>}
        {groups.map((g) => {
          const items = parents.filter((c) => c.group === g && (matches(c) || childrenOf(c.id).some(matches)))
          if (items.length === 0) return null
          return (
            <div key={g}>
              <div className="code-group">{g}</div>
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
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => tagCurrentUtterance(code.id)}
        onContextMenu={(e) => { e.preventDefault(); store.setUi({ selected_code_id: code.id, view: 'codebook' }) }}
        title={`${code.label}\n${code.description}\n左クリック：タグ付け／右クリック：コードの詳細`}
      >
        <span className="swatch" style={{ background: code.color }} />
        <kbd
          tabIndex={0}
          className={(code.shortcut ? '' : 'unset ') + (listening === code.id ? 'listening' : '')}
          onClick={(e) => { e.stopPropagation(); setListening(code.id) }}
          onKeyDown={(e) => listening === code.id && onKeyCapture(code, e)}
          onBlur={() => listening === code.id && setListening(null)}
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
