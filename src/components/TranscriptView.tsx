import { Fragment, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react'
import { store, useStore } from '../store'
import { Code, Memo, Tag, Utterance } from '../types'
import { TagChip } from './TagChip'
import { getSelectionSpans } from '../lib/selection'
import { uniqueExtracts } from '../lib/analysis'
import { newId } from '../types'
import { serverSync, useServerSync } from '../lib/serversync'
import { fromSeconds, player, toSeconds, usePlayer } from '../lib/audio'
import { EditTextIcon, EyeIcon, Icon, PencilIcon, StarIcon } from './Icons'
import { CodePicker } from './CodePicker'
import { display, pending, useDisplay } from '../lib/display'
import { TypoReview } from './TypoReview'

// 中央：発話を時刻・話者つきで縦に表示（仕様書 §2.2）
export function TranscriptView() {
  const { doc, ui } = useStore()
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const iv = doc.interviews.find((i) => i.id === ui.current_interview_id)
  const [typoOpen, setTypoOpen] = useState(false)
  const server = useServerSync()
  const audio = usePlayer()
  // 取り込んだ後に音声が置かれた場合も、同じ名前のファイルを探して使う
  const audioFile = server.active && iv ? iv.audio_file || serverSync.audioFor(iv.source_file) || '' : ''
  const d = useDisplay()
  // インタビューを替えたら、覚えていた選択は捨てる
  // インタビュー・絞り込み・検索・本文が変わったら、覚えていた選択は捨てる（ずれた位置に付けないため）
  useEffect(() => { pending.set(null) }, [ui.current_interview_id, ui.reading_mode, ui.filter, ui.search, ui.view, doc.utterances])
  // 音声の長さを表示するため、開いた時点で読み込んでおく（再生はしない）
  // インタビューを替えたら前の音声は止め、新しい音声を読み込む（長さの表示のため。再生はしない）
  useEffect(() => {
    if (player.state.file && player.state.file !== audioFile) player.stop()
    if (audioFile && player.state.file !== audioFile) player.load(audioFile)
  }, [audioFile, iv?.id])

  // ドラッグで選び終えたら、その範囲を覚えて小窓を出す
  const onMouseUp = (e: React.MouseEvent) => {
    if (ui.reading_mode || e.detail >= 2) return
    if ((e.target as HTMLElement).closest('textarea, input, button, .chip, .chip-editor')) return
    setTimeout(() => {
      const box = listRef.current
      const sel = window.getSelection()
      if (!box || !sel || sel.rangeCount === 0 || sel.isCollapsed) return
      const lens = new Map(store.doc.utterances.map((u) => [u.id, u.text.length]))
      const spans = getSelectionSpans((id) => lens.get(id) ?? 0)
      if (spans.length === 0) return
      const range = sel.getRangeAt(0)
      const rects = range.getClientRects()
      const frame = box.getBoundingClientRect()
      // マウスを離した側の端を基準にし、下に空きがなければ上に出す
      const backward = sel.anchorNode && sel.focusNode ? sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING || (sel.anchorNode === sel.focusNode && sel.focusOffset < sel.anchorOffset) : false
      const edge = rects.length ? rects[backward ? 0 : rects.length - 1] : range.getBoundingClientRect()
      const width = Math.min(320, box.clientWidth - 16)
      // 一覧をなるべく長く出す。下が足りなければ、広いほう（上か下）に出して、その空きに合わせる
      const below = frame.bottom - edge.bottom - 16, over = edge.top - frame.top - 16
      const above = below < 560 && over > below
      const room = Math.max(120, Math.min(480, (above ? over : below) - 130))
      const top = (above ? edge.top - 8 : edge.bottom + 8) - frame.top + box.scrollTop
      const left = Math.max(8, Math.min((backward ? edge.left : edge.right) - frame.left - width / 2, box.clientWidth - width - 8))
      const all = new Map(store.doc.utterances.map((u) => [u.id, u.text]))
      const texts = spans.map((sp) => (all.get(sp.utterance_id) ?? '').slice(sp.span[0], sp.span[1]))
      pending.set({ spans, texts, text: texts.join(' '), interview_id: store.ui.current_interview_id ?? '', top, left, above, room }, range)
    }, 0)
  }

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

  const blocks = useMemo(() => (iv ? store.displayBlocks(iv.id) : []), [iv, doc.utterances, ui.filter])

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
  const firstRun = useRef(true)
  useEffect(() => {
    // 画面に戻ってきた直後は、覚えていた位置を優先する
    if (firstRun.current) { firstRun.current = false; if (scrollMemo.has(ui.current_interview_id ?? '')) return }
    if (!ui.current_utterance_id) return
    const el = listRef.current?.querySelector(`[data-utt="${ui.current_utterance_id}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [ui.current_utterance_id])
  // 別のタブから戻ったとき・インタビューを切り替えたときに、前に見ていた位置へ戻す
  useLayoutEffect(() => {
    const box = listRef.current
    if (box) box.scrollTop = scrollMemo.get(ui.current_interview_id ?? '') ?? 0
  }, [ui.current_interview_id])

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

  const hasCandidates = doc.tags.some((t) => t.status === 'candidate')
  // 再生中のブロック：開始時刻が再生位置以下の、最後のブロック
  let playingId = ''
  if (audioFile && audio.file === audioFile && (audio.playing || audio.time > 0)) {
    for (const b of visible) { if (toSeconds(b[0].start_time) <= audio.time) playingId = b[0].id; else break }
  }

  return (
    <div className="col-center">
      <div className="toolbar">
        <button className={'flat' + (d.sidebar ? ' on' : '')} title="インタビューの一覧を開く・閉じる" onClick={() => display.set({ sidebar: !d.sidebar })}><Icon name="list" /></button>
        <select className="choose" aria-label="インタビューの切り替え" value={iv.id} onChange={(e) => store.setUi({ current_interview_id: e.target.value, current_utterance_id: null })}>
          {doc.interviews.map((i) => <option key={i.id} value={i.id}>{i.name || i.code}{i.date ? `（${i.date.slice(5).replace('-', '/')}）` : ''}{i.category ? `〔${i.category}〕` : ''}</option>)}
        </select>
        <span className="seg">
          {(
            [
              ['all', '通常'],
              ['full', `全文${hiddenCount ? `（非表示 ${hiddenCount}）` : ''}`],
              ['untagged', '未コード'],
              ['candidate', '候補あり'],
              ['starred', '★'],
            ] as const
          ).filter(([k]) => k !== 'candidate' || hasCandidates || ui.filter === 'candidate').map(([k, label]) => (
            <button key={k} className={ui.filter === k ? 'active' : ''} onClick={() => store.setUi({ filter: k })}>
              {label}
            </button>
          ))}
        </span>
        <label className="field">
          <Icon name="search" size={16} />
          <input
            ref={searchRef}
            type="search"
            placeholder="全インタビューから検索（/）"
            value={ui.search}
            onChange={(e) => store.setUi({ search: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          />
        </label>
        <span className="muted">{visible.length}/{blocks.length}</span>
        <span className="spacer" />
        <button className={'flat' + (ui.reading_mode ? ' on' : '')} title="コード・蛍光ペン・候補・メモを隠して、まっさらな目で読み直す" onClick={() => store.setUi({ reading_mode: !ui.reading_mode })}>読み直し</button>
        <button className={'flat' + (typoOpen ? ' on' : '')} title="AI に誤字・誤変換の修正案を出させる" onClick={() => setTypoOpen((o) => !o)}>誤字チェック</button>
        <button className={'flat' + (d.codes ? ' on' : '')} title="右のコード一覧を開く・閉じる（閉じても、本文をドラッグすればコードを付けられます）" onClick={() => display.set({ codes: !d.codes })}><Icon name="tag" /></button>
      </div>
      {typoOpen && <TypoReview interview_id={iv.id} onClose={() => setTypoOpen(false)} />}
      {q && searchHits.length > 0 && (
        <div className="search-hits">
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
      <div className="transcript" ref={listRef} onScroll={(e) => scrollMemo.set(ui.current_interview_id ?? '', e.currentTarget.scrollTop)} onMouseDown={() => pending.set(null)} onMouseUp={onMouseUp}>
        {visible.map((b) => (
          <UtteranceBlock
            key={b[0].id}
            block={b}
            codeMap={codeMap}
            tagsByUtt={tagsByUtt}
            memos={b.flatMap((u) => memosByUtt.get(u.id) ?? [])}
            current={b.some((u) => u.id === ui.current_utterance_id)}
            highlight={q}
            reading={ui.reading_mode}
            audioFile={audioFile}
            playing={b[0].id === playingId}
          />
        ))}
        {visible.length === 0 && <div className="empty">該当する発話がありません</div>}
        <CodePicker />
      </div>
      {audioFile && <PlayerBar file={audioFile} follow={d.follow} playingId={playingId} box={listRef} />}
    </div>
  )
}

// 下の再生バー（編集ツールと同じ並び：再生・戻る・進む・位置・速度・自動スクロール）
function PlayerBar({ file, follow, playingId, box }: { file: string; follow: boolean; playingId: string; box: React.RefObject<HTMLDivElement> }) {
  const audio = usePlayer()
  const mine = audio.file === file
  const time = mine ? audio.time : 0
  const duration = mine ? audio.duration : 0
  // 再生中のブロックを画面に入れておく
  useEffect(() => {
    if (!follow || !audio.playing || !playingId || pending.state || !window.getSelection()?.isCollapsed) return
    box.current?.querySelector(`[data-utt="${playingId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [follow, audio.playing, playingId, box])
  const start = () => {
    if (mine) { player.toggle(); return }
    const cur = store.doc.utterances.find((u) => u.id === store.ui.current_utterance_id)
    player.playAt(file, cur ? toSeconds(cur.start_time) : 0)
  }
  return (
    <footer className="player">
      <button className="play primary" onClick={start} title="再生・停止">{mine && audio.playing ? <Icon name="pause" /> : <Icon name="play" />}</button>
      <button className="flat" disabled={!mine} onClick={() => player.skip(-5)} title="5秒戻る">−5秒</button>
      <button className="flat" disabled={!mine} onClick={() => player.skip(5)} title="5秒進む">＋5秒</button>
      <b className="now">{fromSeconds(time)}</b>
      <input
        className="seek"
        type="range"
        min={0}
        max={duration || 1}
        step={1}
        value={Math.min(time, duration || 1)}
        aria-label="再生位置"
        style={{ '--played': `${duration ? (time / duration) * 100 : 0}%` } as React.CSSProperties}
        disabled={!mine}
        onChange={(e) => player.seek(Number(e.target.value))}
      />
      <span className="muted">{duration ? fromSeconds(duration) : '--:--:--'}</span>
      <select value={audio.rate} onChange={(e) => player.setRate(Number(e.target.value))} aria-label="再生速度">{[0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}倍</option>)}</select>
      <label title="再生している発話が画面から外れないように送る"><input type="checkbox" checked={follow} onChange={(e) => display.set({ follow: e.target.checked })} />自動スクロール</label>
    </footer>
  )
}

function UtteranceBlock({
  block, codeMap, tagsByUtt, memos, current, highlight, reading, audioFile, playing,
}: {
  block: Utterance[]
  codeMap: Map<string, Code>
  tagsByUtt: Map<string, Tag[]>
  memos: Memo[]
  current: boolean
  highlight: string
  reading: boolean
  audioFile: string
  playing: boolean
}) {
  const first = block[0]
  const [memoOpen, setMemoOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // 編集中の発話 id
  const [redraw, setRedraw] = useState(0) // 打ちかけの編集を捨てて描き直す
  const tags = reading ? [] : block.flatMap((u) => tagsByUtt.get(u.id) ?? [])
  if (reading) memos = []
  const starred = block.some((u) => u.starred)
  const hidden = block.every((u) => u.hidden)
  return (
    <div
      className={'utt' + (current ? ' current' : '') + (first.role === '聞き手' ? ' interviewer' : ' narrator') + (hidden ? ' hidden' : '') + (playing ? ' playing' : '')}
      data-utt={first.id}
      onClick={() => store.setUi({ current_utterance_id: first.id })}
    >
      <div className="utt-head">
        <div className="utt-speaker" title={first.speaker}>{first.speaker}</div>
        <div className={'utt-time' + (audioFile ? ' playable' : '')} title={audioFile ? 'クリックでここから再生' : undefined} onClick={audioFile ? (e) => { e.stopPropagation(); player.playAt(audioFile, toSeconds(first.start_time)) } : undefined}>{first.start_time}</div>
      </div>
      <div className="utt-body">
        <div className="utt-textwrap">
          {block.map((u, k) =>
            editing === u.id ? (
              <TextEditor key={u.id} utterance={u} onDone={() => setEditing(null)} />
            ) : (
              <Fragment key={u.id + ':' + redraw}>
              {k > 0 && !reading && <button className="split-mark" tabIndex={-1} title="ここでブロックを分ける" onClick={(e) => { e.stopPropagation(); store.setJoin(u.id, 'break') }} />}
              {k > 0 && u.speaker !== block[k - 1].speaker && <b className="inline-speaker">{u.speaker}</b>}
              <span
                key={u.text}
                className="utt-text"
                data-utt-text={u.id}
                title={u.source_text !== undefined ? 'このツールの中で直した文です（元のファイルはそのまま）。元の文：' + u.source_text : undefined}
                onClick={(e) => {
                  // 本文をクリックすると、その場で打って直せる（ドラッグで選んだときはコード付けなので、編集にしない）
                  const el = e.currentTarget, sel = window.getSelection()
                  if (reading || el.isContentEditable || (sel && !sel.isCollapsed)) return
                  el.contentEditable = 'plaintext-only'
                  if (!el.isContentEditable) el.contentEditable = 'true'
                  el.spellcheck = false
                  el.focus({ preventScroll: true })
                  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY)
                  if (r && sel && el.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r) }
                }}
                onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ')) }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
                  if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.dataset.cancel = '1'; e.currentTarget.blur() }
                }}
                onBlur={(e) => {
                  // そのまま打って直した文を保存する（Esc のときは元に戻す）
                  const el = e.currentTarget
                  if (!el.isContentEditable) return
                  el.removeAttribute('contenteditable')
                  const next = (el.textContent ?? '').replace(/\s+$/, '')
                  if (el.dataset.cancel || !next) { delete el.dataset.cancel; if ((el.textContent ?? '').trimEnd() !== u.text.trimEnd()) setRedraw((n) => n + 1); return }
                  if (next !== u.text.replace(/\s+$/, '')) store.updateUtteranceText(u.id, next)
                }}
              >
                <HighlightedText text={u.text} tags={reading ? [] : (tagsByUtt.get(u.id) ?? []).filter((t) => t.span && t.status !== 'rejected')} codeMap={codeMap} q={highlight} />
                {' '}
              </span>
              </Fragment>
            ),
          )}
        </div>
        {(tags.some((t) => t.status !== 'rejected') || memos.length > 0 || memoOpen) && (
          <div className="utt-sub">
            {uniqueExtracts(tags.filter((t) => t.status !== 'rejected'))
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
        {first.index > 0 && !hidden && <button className="icon" title="前のブロックとつなげる（分けるときは、つなぎ目に出る縦線をクリック）" onClick={() => store.setJoin(first.id, 'merge')}><JoinIcon /></button>}
        <button className={'icon' + (editing ? ' on' : '')} title="編集欄を開く（文の途中で分ける・元の文に戻す）" onClick={() => setEditing(editing ? null : first.id)}><EditTextIcon /></button>
      </div>
    </div>
  )
}

function JoinIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13h10M8 10V3M5 5.5 8 2.5l3 3" /></svg>
}

// 本文のインライン編集（このツールの中だけの編集。元のファイルは変えない）
function TextEditor({ utterance, onDone }: { utterance: Utterance; onDone: () => void }) {
  const [text, setText] = useState(utterance.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  const save = () => { store.updateUtteranceText(utterance.id, text); onDone() }
  const split = () => {
    const at = ref.current?.selectionStart ?? 0
    if (at <= 0 || at >= text.length) { alert('分けたい位置にカーソルを置いてから押してください。'); return }
    store.batch(() => { store.updateUtteranceText(utterance.id, text); store.splitUtterance(utterance.id, at) })
    onDone()
  }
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
        <button className="small" onClick={split} title="カーソルの位置から後ろを、別のブロックにします">カーソルの位置で分ける</button>
        {utterance.source_text !== undefined && <button className="small" onClick={() => { store.revertUtteranceText(utterance.id); onDone() }}>元の文に戻す</button>}
        <span className="help">ここでの編集はこのツールの中だけで、元の書き起こしファイルは変わりません。タグの範囲は編集に合わせてずれます</span>
      </span>
      {utterance.source_text !== undefined && <span className="help source-text">元の文：{utterance.source_text}</span>}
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
  const hits: Array<[number, number]> = []
  if (q) {
    const lower = text.toLowerCase()
    let i = lower.indexOf(q)
    while (i >= 0) { cuts.add(i); cuts.add(i + q.length); hits.push([i, i + q.length]); i = lower.indexOf(q, i + q.length) }
  }
  const pts = [...cuts].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b)
  const out: JSX.Element[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i + 1]
    if (s === e) continue
    const seg = text.slice(s, e)
    const covering = tags.filter((t) => t.span![0] <= s && t.span![1] >= e)
    const isHit = hits.some(([a, b]) => a <= s && b >= e)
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

// キー操作・コードのクリックからのタグ付け。
// 選択範囲があればその部分だけに付ける。選択が複数の発話にまたがるときは、1つの抜粋としてまとめて付ける。
// 選択がなければ、今の行（同じ話者の一続き）全体に付ける／外す。
// インタビューごとの、書き起こしのスクロール位置
const scrollMemo = new Map<string, number>()

export function tagCurrentUtterance(code_id: string, opts: { keep?: boolean; fromPicker?: boolean } = {}) {
  const ui = store.ui
  const texts = new Map(store.doc.utterances.map((u) => [u.id, u.text]))
  let spans = getSelectionSpans((id) => texts.get(id)?.length ?? 0)
  const saved = pending.state
  if (spans.length === 0 && saved) {
    // 覚えておいた選択。選んだ後に本文や表示が変わっていたら、付けずにやめる
    const ok = saved.interview_id === ui.current_interview_id && saved.spans.every((sp, i) => texts.get(sp.utterance_id)?.slice(sp.span[0], sp.span[1]) === saved.texts[i])
    if (!ok) { pending.set(null); return }
    spans = saved.spans
  }
  if (!opts.keep) pending.set(null)
  if (spans.length > 0) {
    // 同じ範囲に同じコードが既にあれば、重ねて付けない
    const dup = spans.every((sp) => store.doc.tags.some((t) => t.utterance_id === sp.utterance_id && t.code_id === code_id && t.status !== 'rejected' && t.span?.[0] === sp.span[0] && t.span?.[1] === sp.span[1]))
    if (!dup) {
      const group = spans.length > 1 ? newId('ex') : undefined
      store.batch(() => {
        for (const sp of spans) store.addTag(sp.utterance_id, code_id, sp.span, 'human', '', group)
      })
    }
    if (!opts.keep) window.getSelection()?.removeAllRanges()
    return
  }
  if (opts.fromPicker) return
  if (!ui.current_utterance_id) return
  const block = store.displayBlocks(ui.current_interview_id ?? '').find((b) => b.some((u) => u.id === ui.current_utterance_id)) ?? []
  if (block.length <= 1) { store.toggleTag(ui.current_utterance_id, code_id); return }
  // 一続きの行：すでに行全体に付いていれば外す。なければ全部の発話に、1つの抜粋として付ける
  const ids = new Set(block.map((u) => u.id))
  const existing = store.doc.tags.filter((t) => ids.has(t.utterance_id) && t.code_id === code_id && t.span === null && t.status !== 'rejected')
  store.batch(() => {
    if (existing.length > 0) for (const t of existing) store.removeTag(t.id)
    else { const group = newId('ex'); for (const u of block) store.addTag(u.id, code_id, null, 'human', '', group) }
  })
}
