import { useEffect, useMemo, useRef, useState } from 'react'
import { store, useStore } from '../store'
import { DEFAULT_GROUP, groupsOf } from '../types'
import { pending, usePending } from '../lib/display'
import { tagCurrentUtterance } from './TranscriptView'
import { Icon } from './Icons'

// 本文をドラッグで選ぶと、その下に出る小窓。コード名を打って Enter で付ける。無ければその名前で作る
export function CodePicker() {
  const p = usePending()
  const { doc } = useStore()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setQ('')
    setActive(0)
    if (p) input.current?.focus({ preventScroll: true })
  }, [p])

  const f = q.trim().toLowerCase()
  const matches = useMemo(() => {
    const sorted = [...doc.codes].sort((a, b) => a.order - b.order)
    return f ? sorted.filter((c) => c.label.toLowerCase().includes(f) || c.short_id.toLowerCase().includes(f)) : sorted
  }, [doc.codes, f])
  const exact = doc.codes.some((c) => c.label.trim().toLowerCase() === f)
  const canCreate = !!f && !exact
  const total = matches.length + (canCreate ? 1 : 0)
  useEffect(() => { list.current?.querySelector('.option.active')?.scrollIntoView({ block: 'nearest' }) }, [active])

  if (!p) return null

  const apply = (i: number) => {
    if (i < matches.length) tagCurrentUtterance(matches[i].id)
    else if (canCreate) tagCurrentUtterance(store.addCode({ label: q.trim(), group: groupsOf(store.doc)[0] ?? DEFAULT_GROUP }))
  }
  const close = () => { pending.set(null); window.getSelection()?.removeAllRanges() }

  return (
    <div className="picker" style={{ top: p.top, left: p.left }} onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="quote">選んだ部分：「{p.text.replace(/\s+/g, ' ').slice(0, 60)}」{p.spans.length > 1 ? `（${p.spans.length} 発話）` : ''}</div>
      <label className="field">
        <Icon name="tag" size={16} />
        <input
          ref={input}
          value={q}
          placeholder="コード名を入力（なければ新しく作る）"
          onChange={(e) => { setQ(e.target.value); setActive(0) }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') { e.preventDefault(); close(); return }
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, total - 1)); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); return }
            if (e.key === 'Enter') { e.preventDefault(); if (total > 0) apply(active); return }
            // 欄が空のときは、割り当て済みのキーでそのまま付けられる
            if (!q && !e.metaKey && !e.ctrlKey && !e.altKey) {
              const byKey = doc.codes.find((c) => c.shortcut === e.key)
              if (byKey) { e.preventDefault(); tagCurrentUtterance(byKey.id); return }
            }
            // 入力欄にフォーカスがあっても、選んだ本文をコピーできるようにする
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && input.current?.selectionStart === input.current?.selectionEnd) {
              e.preventDefault()
              void navigator.clipboard?.writeText(p.text)
            }
          }}
        />
      </label>
      <div className="options" ref={list}>
        {matches.map((c, i) => (
          <div key={c.id} className={'option' + (i === active ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => apply(i)}>
            <span className="swatch" style={{ background: c.color }} />
            <span className="label">{c.label}</span>
            {c.shortcut && <kbd>{c.shortcut}</kbd>}
          </div>
        ))}
        {canCreate && (
          <div className={'option create' + (active === matches.length ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(matches.length)} onClick={() => apply(matches.length)}>
            <Icon name="plus" size={15} />
            <span className="label">「{q.trim()}」を新しく作って付ける</span>
          </div>
        )}
        {total === 0 && <div className="option" style={{ color: 'var(--muted)', cursor: 'default' }}>コード名を書いて Enter で作れます</div>}
      </div>
      <div className="foot">Enter で付ける ・ ↑↓ で選ぶ ・ Esc で閉じる</div>
    </div>
  )
}
