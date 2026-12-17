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
    // グループの並び順 → その中での並び順（右のコード一覧と同じ順）
    const gi = new Map(groupsOf(doc).map((g, i) => [g, i]))
    const sorted = [...doc.codes].sort((a, b) => (gi.get(a.group) ?? 999) - (gi.get(b.group) ?? 999) || a.order - b.order)
    if (!f) return sorted
    // 名前がぴったり同じもの → 前から一致 → 途中に含む、の順
    const rank = (label: string) => { const l = label.trim().toLowerCase(); return l === f ? 0 : l.startsWith(f) ? 1 : l.includes(f) ? 2 : 9 }
    return sorted.map((c) => ({ c, r: Math.min(rank(c.label), c.short_id && c.short_id.toLowerCase() === f ? 1 : 9) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r).map((x) => x.c)
  }, [doc.codes, doc.settings.groups, f])
  const manyGroups = new Set(doc.codes.map((c) => c.group)).size > 1
  // この範囲にもう付いているコード
  const applied = useMemo(() => {
    const first = p?.spans[0]
    return new Set(first ? doc.tags.filter((t) => t.utterance_id === first.utterance_id && t.status !== 'rejected' && t.span?.[0] === first.span[0] && t.span?.[1] === first.span[1]).map((t) => t.code_id) : [])
  }, [doc.tags, p])
  const exact = doc.codes.some((c) => c.label.trim().toLowerCase() === f)
  const canCreate = !!f && !exact
  const total = matches.length + (canCreate ? 1 : 0)
  useEffect(() => { list.current?.querySelector('.option.active')?.scrollIntoView({ block: 'nearest' }) }, [active])

  if (!p) return null

  // keep：付けたあとも選択と小窓を残す（同じ部分に続けて別のコードを付けるとき）
  const create = (keep: boolean) => store.batch(() => tagCurrentUtterance(store.addCode({ label: q.trim(), group: groupsOf(store.doc)[0] ?? DEFAULT_GROUP }), { keep, fromPicker: true }))
  const apply = (i: number, keep = false) => {
    if (i < matches.length) tagCurrentUtterance(matches[i].id, { keep, fromPicker: true })
    else if (canCreate) create(keep)
    else return
    if (keep) { setQ(''); setActive(0); input.current?.focus({ preventScroll: true }) }
  }
  const close = () => { pending.set(null); window.getSelection()?.removeAllRanges() }

  return (
    <div className={'picker' + (p.above ? ' above' : '')} style={{ top: p.top, left: p.left }} onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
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
            if (e.key === 'Enter') {
              e.preventDefault()
              // ⌘ / Ctrl + Enter：似た名前のコードがあっても、打った名前で新しく作る
              if ((e.metaKey || e.ctrlKey) && canCreate) create(e.shiftKey)
              else if (total > 0) apply(active, e.shiftKey)
              return
            }
            // 欄が空のときは、数字のキーを割り当てたコードをそのまま付けられる（文字のキーは名前の入力に使う）
            if (!q && !e.metaKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key)) {
              const byKey = doc.codes.find((c) => c.shortcut === e.key)
              if (byKey) { e.preventDefault(); tagCurrentUtterance(byKey.id, { keep: e.shiftKey, fromPicker: true }); return }
            }
            // 入力欄にフォーカスがあっても、選んだ本文をコピーできるようにする
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && input.current?.selectionStart === input.current?.selectionEnd) {
              e.preventDefault()
              void navigator.clipboard?.writeText(p.text)
            }
          }}
        />
      </label>
      <div className="options" ref={list} role="listbox" style={{ maxHeight: p.room }}>
        {matches.map((c, i) => (
          <div key={c.id} role="option" aria-selected={i === active} className={'option' + (i === active ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={(e) => apply(i, e.shiftKey)}>
            <span className="swatch" style={{ background: c.color }} />
            <span className="label">{c.label}</span>
            {applied.has(c.id) && <span className="muted">付与済み</span>}
            {manyGroups && <span className="muted">{c.group}</span>}
            {c.shortcut && /^[1-9]$/.test(c.shortcut) && <kbd>{c.shortcut}</kbd>}
          </div>
        ))}
        {canCreate && (
          <div className={'option create' + (active === matches.length ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(matches.length)} onClick={(e) => apply(matches.length, e.shiftKey)}>
            <Icon name="plus" size={15} />
            <span className="label">「{q.trim()}」を新しく作って付ける</span>
          </div>
        )}
        {total === 0 && <div className="option" style={{ color: 'var(--muted)', cursor: 'default' }}>コード名を書いて Enter で作れます</div>}
      </div>
      <div className="foot">Enter：付ける ・ Shift+Enter：付けて続ける ・ {navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'}+Enter：新しく作る ・ Esc：閉じる</div>
    </div>
  )
}
