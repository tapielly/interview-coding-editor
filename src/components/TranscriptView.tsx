import { useEffect, useMemo, useRef, useState } from 'react'
import { store, useStore } from '../store'
import { Code, Memo, Tag, Utterance } from '../types'
import { TagChip } from './TagChip'
import { getSelectionSpan } from '../lib/selection'
import { EditTextIcon, EyeIcon, PencilIcon, StarIcon } from './Icons'
import { TypoReview } from './TypoReview'

// 中央：発話を時刻・話者つきで縦に表示（仕様書 §2.2）
export function TranscriptView() {
  const { doc, ui } = useStore()
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const iv = doc.interviews.find((i) => i.id === ui.current_interview_id)
  const [typoOpen, setTypoOpen] = useState(false)

  const codeMap = useMemo(() => new Map(doc.codes.map((c) => [c.id, c])), [doc.codes])
  const tagsByUtt = useMemo(() => {
    const m = new Map<string, Tag[]>()
    for (const t of doc.tags) m.set(t.utterance_id, [...(m.get(t.utterance_id) ?? []), t])
    return m
  }, [doc.tags])
  const memosByUtt = useMemo(() => {
    const m = new Map<string, Memo[]>()
    for (const x of doc.memos) if (x.target === 'utterance') m.set(x.target_id, [...(m.get(x.target_id) ?? []), x])
    return m
  }, [doc.memos])

  // 全文検索（インタビューをまたぐ）
  const q = ui.search.trim().toLowerCase()
  const searchHits = useMemo(() => (q ? doc.utterances.filter((u) => u.text.toLowerCase().includes(q)) : []), [doc.utterances, q])

  const blocks = useMemo(() => (iv ? store.displayBlocks(iv.id) : []), [iv, doc.utterances])

  const visible = useMemo(() => {
    return blocks.filter((b) => {
      const hidden = b.every((u) => u.hidden)
      if (q && !b.some((u) => u.text.toLowerCase().includes(q))) return false
      const tags = b.flatMap((u) => tagsByUtt.get(u.id) ?? [])
      switch (ui.filter) {
        case 'full':
          return true
        case 'untagged':
          return !hidden && !tags.some((t) => t.status !== 'rejected')
        case 'candidate':
          return !hidden && tags.some((t) => t.status === 'candidate')
        case 'starred':
          return b.some((u) => u.starred)
        default:
          return !hidden
      }
    })
  }, [blocks, ui.filter, q, tagsByUtt])

  // 現在の発話をスクロールして見えるように
  useEffect(() => {
    if (!ui.current_utterance_id) return
    const el = listRef.current?.querySelector(`[data-utt="${ui.current_utterance_id}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [ui.current_utterance_id])

  // 検索ボックスへフォーカス（/ キー）
  useEffect(() => {
    const h = (e: Event) => {
      searchRef.current?.focus()
      searchRef.current?.select()
      e.preventDefault()
    }
    window.addEventListener('focus-search', h)
    return () => window.removeEventListener('focus-search', h)
  }, [])

  // j/k の移動対象として「見えている発話の順序」を公開
  useEffect(() => {
    ;(window as unknown as { __visibleUtteranceIds: string[] }).__visibleUtteranceIds = visible.map((b) => b[0].id)
  }, [visible])

  if (!iv) return <div className="col-center"><div className="empty">左の一覧からインタビューを選ぶか、取り込んでください。</div></div>

  const hiddenCount = blocks.filter((b) => b.every((u) => u.hidden)).length

  return (
    <div className="col-center">
      <div className="transcript-toolbar">
        <strong>{iv.code}</strong> {iv.name}
        <span className="filters" style={{ display: 'flex', gap: 2 }}>
          {(
            [
              ['all', '通常'],
              ['full', `全文表示${hiddenCount ? `（非表示 ${hiddenCount}）` : ''}`],
              ['untagged', '未タグ'],
              ['candidate', '候補あり'],
              ['starred', '★'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className={'small' + (ui.filter === k ? ' active' : '')} onClick={() => store.setUi({ filter: k })}>
              {label}
            </button>
          ))}
        </span>
        <input
          ref={searchRef}
          type="search"
          placeholder="全文検索（/）… インタビューをまたいで検索"
          value={ui.search}
          onChange={(e) => store.setUi({ search: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        />
        <span className="help">
          {visible.length}/{blocks.length}
        </span>
        <button className={'small' + (typoOpen ? ' active' : '')} title="AI に誤字・誤変換の修正案を出させる" onClick={() => setTypoOpen((o) => !o)}>誤字チェック</button>
      </div>
      {typoOpen && <TypoReview interview_id={iv.id} onClose={() => setTypoOpen(false)} />}
      {q && searchHits.length > 0 && (
        <div className="transcript-toolbar" style={{ maxHeight: 140, overflow: 'auto', display: 'block' }}>
          <div className="help">他のインタビューを含むヒット：{searchHits.length}件</div>
          {searchHits.slice(0, 50).map((u) => {
            const hitIv = doc.interviews.find((i) => i.id === u.interview_id)
            return (
              <div key={u.id} className="hit" onClick={() => store.setUi({ current_interview_id: u.interview_id, current_utterance_id: u.id, filter: 'full' })}>
                <span className="meta">{hitIv?.code} {u.start_time} {u.speaker}：</span> {u.text.slice(0, 80)}
              </div>
            )
          })}
        </div>
      )}
      <div className="transcript" ref={listRef}>
        {visible.map((b) => (
          <UtteranceBlock
            key={b[0].id}
            block={b}
            codeMap={codeMap}
            tagsByUtt={tagsByUtt}
            memos={b.flatMap((u) => memosByUtt.get(u.id) ?? [])}
            current={b.some((u) => u.id === ui.current_utterance_id)}
            highlight={q}
          />
        ))}
        {visible.length === 0 && <div className="empty">該当する発話がありません</div>}
      </div>
    </div>
  )
}

function UtteranceBlock({
  block, codeMap, tagsByUtt, memos, current, highlight,
}: {
  block: Utterance[]
  codeMap: Map<string, Code>
  tagsByUtt: Map<string, Tag[]>
  memos: Memo[]
  current: boolean
  highlight: string
}) {
  const first = block[0]
  const [memoOpen, setMemoOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // 編集中の発話 id
  const tags = block.flatMap((u) => tagsByUtt.get(u.id) ?? [])
  const starred = block.some((u) => u.starred)
  const hidden = block.every((u) => u.hidden)
  return (
    <div
      className={'utt' + (current ? ' current' : '') + (first.role === '聞き手' ? ' interviewer' : ' narrator') + (hidden ? ' hidden' : '')}
      data-utt={first.id}
      onClick={() => store.setUi({ current_utterance_id: first.id })}
    >
      <div className="utt-head">
        <div className="utt-time">{first.start_time}</div>
        <div className="utt-speaker" title={first.speaker}>{first.speaker}</div>
      </div>
      <div className="utt-body">
        <div className="utt-textwrap">
          {block.map((u) =>
            editing === u.id ? (
              <TextEditor key={u.id} utterance={u} onDone={() => setEditing(null)} />
            ) : (
              <span key={u.id} className="utt-text" data-utt-text={u.id} title="ダブルクリックで本文を編集" onDoubleClick={(e) => { e.stopPropagation(); setEditing(u.id) }}>
                <HighlightedText text={u.text} tags={(tagsByUtt.get(u.id) ?? []).filter((t) => t.span && t.status !== 'rejected')} codeMap={codeMap} q={highlight} />
                {' '}
              </span>
            ),
          )}
        </div>
        {(tags.some((t) => t.status !== 'rejected') || memos.length > 0 || memoOpen) && (
          <div className="utt-sub">
            {tags
              .filter((t) => t.status !== 'rejected')
              .map((t) => (
                <TagChip key={t.id} tag={t} code={codeMap.get(t.code_id)} utteranceText={block.find((u) => u.id === t.utterance_id)?.text ?? ''} />
              ))}
            {memos.map((m) => <MemoItem key={m.id} memo={m} />)}
            {memoOpen && <MemoEditor initial="" onSave={(t) => { if (t) store.addMemo('utterance', first.id, t); setMemoOpen(false) }} onCancel={() => setMemoOpen(false)} />}
          </div>
        )}
      </div>
      <div className="utt-actions" onClick={(e) => e.stopPropagation()}>
        <button className={'icon' + (starred ? ' star-on' : '')} title="面白い（s）" onClick={() => store.toggleStar(first.id)}><StarIcon on={starred} /></button>
        <button className={'icon' + (hidden ? ' on' : '')} title={hidden ? '表示に戻す（h）' : '非表示にする（h）'} onClick={() => store.setHidden(block.map((u) => u.id), !hidden)}><EyeIcon off={hidden} /></button>
        <button className={'icon' + (memoOpen ? ' on' : '')} title="メモ" onClick={() => setMemoOpen((o) => !o)}><PencilIcon /></button>
        <button className={'icon' + (editing ? ' on' : '')} title="本文を編集（ダブルクリックでも可）" onClick={() => setEditing(editing ? null : first.id)}><EditTextIcon /></button>
      </div>
    </div>
  )
}

// 本文のインライン編集
function TextEditor({ utterance, onDone }: { utterance: Utterance; onDone: () => void }) {
  const [text, setText] = useState(utterance.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  const save = () => { store.updateUtteranceText(utterance.id, text); onDone() }
  return (
    <span className="text-editor" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); onDone() }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() }
        }}
        rows={Math.max(2, Math.ceil(text.length / 60))}
      />
      <span className="row">
        <button className="small primary" onClick={save}>保存（⌘Enter）</button>
        <button className="small" onClick={onDone}>キャンセル（Esc）</button>
        <span className="help">タグの範囲は編集に合わせてずれます</span>
      </span>
    </span>
  )
}

// メモの表示と編集（Web 上の UI で完結）
function MemoItem({ memo }: { memo: Memo }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <MemoEditor
        initial={memo.text}
        onSave={(t) => { if (t) store.updateMemo(memo.id, t); else store.deleteMemo(memo.id); setEditing(false) }}
        onCancel={() => setEditing(false)}
        onDelete={() => { store.deleteMemo(memo.id); setEditing(false) }}
      />
    )
  }
  return (
    <span className="utt-memo" onClick={(e) => { e.stopPropagation(); setEditing(true) }} title="クリックで編集">
      <PencilIcon /> {memo.text}
    </span>
  )
}

function MemoEditor({ initial, onSave, onCancel, onDelete }: { initial: string; onSave: (t: string) => void; onCancel: () => void; onDelete?: () => void }) {
  const [text, setText] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <span className="memo-editor" onClick={(e) => e.stopPropagation()}>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="この発話についてのメモ"
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); onCancel() }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(text.trim()) }
        }}
      />
      <span className="row">
        <button className="small primary" onClick={() => onSave(text.trim())}>保存（⌘Enter）</button>
        <button className="small" onClick={onCancel}>キャンセル</button>
        {onDelete && <button className="small danger" onClick={onDelete}>削除</button>}
      </span>
    </span>
  )
}

function hexToRgba(hex: string, alpha: number): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (!m) return hex
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`
}

// span 付きタグの範囲を蛍光ペンのように塗り、検索語をハイライトする
function HighlightedText({ text, tags, codeMap, q }: { text: string; tags: Tag[]; codeMap: Map<string, Code>; q: string }) {
  if (tags.length === 0 && !q) return <>{text}</>
  const cuts = new Set<number>([0, text.length])
  for (const t of tags) { cuts.add(t.span![0]); cuts.add(t.span![1]) }
  if (q) {
    const lower = text.toLowerCase()
    let i = lower.indexOf(q)
    while (i >= 0) { cuts.add(i); cuts.add(i + q.length); i = lower.indexOf(q, i + q.length) }
  }
  const pts = [...cuts].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b)
  const out: JSX.Element[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i + 1]
    if (s === e) continue
    const seg = text.slice(s, e)
    const covering = tags.filter((t) => t.span![0] <= s && t.span![1] >= e)
    const isHit = q && seg.toLowerCase() === q
    if (covering.length === 0 && !isHit) { out.push(<span key={s}>{seg}</span>); continue }
    const colors = covering.map((t) => codeMap.get(t.code_id)?.color ?? '#999')
    // 複数のコードが重なる所は色を縞にする
    const bg = colors.length === 0 ? undefined : colors.length === 1 ? hexToRgba(colors[0], 0.35) : `repeating-linear-gradient(135deg, ${colors.map((c, k) => `${hexToRgba(c, 0.35)} ${k * 6}px, ${hexToRgba(c, 0.35)} ${(k + 1) * 6}px`).join(', ')})`
    out.push(
      <span
        key={s}
        className={(covering.length ? 'span-hl' : '') + (isHit ? ' search-hit' : '')}
        style={{ background: bg, borderBottomColor: covering[0]?.status === 'candidate' ? 'var(--candidate)' : undefined }}
        title={covering.map((t) => `${codeMap.get(t.code_id)?.short_id ?? ''} ${codeMap.get(t.code_id)?.label ?? ''}${t.status === 'candidate' ? '（候補）' : ''}`).join('\n')}
      >
        {seg}
      </span>,
    )
  }
  return <>{out}</>
}

// キー操作・コードのクリックからのタグ付け：選択範囲があれば span つき
export function tagCurrentUtterance(code_id: string) {
  const ui = store.ui
  const sel = getSelectionSpan()
  if (sel) {
    store.addTag(sel.utterance_id, code_id, sel.span)
    store.setUi({ current_utterance_id: sel.utterance_id })
    window.getSelection()?.removeAllRanges()
    return
  }
  if (!ui.current_utterance_id) return
  store.toggleTag(ui.current_utterance_id, code_id)
}
