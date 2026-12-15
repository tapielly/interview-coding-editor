import { useEffect, useRef, useState } from 'react'
import { store, useStore } from './store'
import { InterviewList } from './components/InterviewList'
import { TranscriptView, tagCurrentUtterance } from './components/TranscriptView'
import { CodebookPanel } from './components/CodebookPanel'
import { AnalysisView } from './components/AnalysisView'
import { MatrixView } from './components/MatrixView'
import { ExportView } from './components/ExportView'
import { SettingsView } from './components/SettingsView'
import { SyncBar } from './components/SyncBar'
import { JournalView } from './components/JournalView'
import { Icon } from './components/Icons'
import { display, useDisplay } from './lib/display'

const VIEWS = [
  ['transcript', '書き起こし'],
  ['codebook', 'コードとテーマ'],
  ['matrix', '横断'],
  ['journal', '前提・日誌'],
  ['export', '書き出し'],
  ['settings', '設定・AI'],
] as const

// 表示の設定（文字サイズ・行間・ブロック間）
function DisplayMenu() {
  const d = useDisplay()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const row = (label: string, key: 'font' | 'leading' | 'gap', min: number, max: number, step: number, unit: string) => (
    <div className="line">
      <span>{label}</span>
      <span className="muted">{d[key]}{unit}</span>
      <input type="range" min={min} max={max} step={step} value={d[key]} onChange={(e) => display.set({ [key]: Number(e.target.value) })} aria-label={label} />
    </div>
  )
  return (
    <span ref={ref} style={{ position: 'relative' }}>
      <button className={'flat' + (open ? ' on' : '')} title="文字サイズ・行間" onClick={() => setOpen((o) => !o)}><Icon name="sliders" /></button>
      {open && (
        <div className="popover">
          {row('本文の文字サイズ', 'font', 13, 24, 1, 'px')}
          {row('行間', 'leading', 1.3, 2.2, 0.05, '倍')}
          {row('ブロック間', 'gap', 0, 20, 1, 'px')}
        </div>
      )}
    </span>
  )
}

export default function App() {
  // 狭い画面では、左の一覧は本文の上に重なる。狭くなった時点でいったん閉じておく
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1000px)')
    const close = () => { if (mq.matches) display.set({ sidebar: false }) }
    close()
    mq.addEventListener('change', close)
    return () => mq.removeEventListener('change', close)
  }, [])
  const { doc, ui } = useStore()
  const d = useDisplay()

  // ===== キーボード操作（仕様書 §3） =====
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      const mod = e.metaKey || e.ctrlKey
      // 文字を打っている間の ⌘Z / Ctrl+Z は、入力欄の中の取り消しに任せる（分析データは戻さない）
      if (typing || e.isComposing || e.defaultPrevented) return
      if (mod && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        e.preventDefault()
        if (e.shiftKey || e.key.toLowerCase() === 'y') store.redo()
        else store.undo()
        return
      }
      if (e.altKey || mod) return
      if (store.ui.view !== 'transcript') return

      const s = store
      const key = e.key
      // ショートカット割り当て済みのコードが最優先
      const byKey = s.doc.codes.find((c) => c.shortcut === key)
      if (byKey) { e.preventDefault(); tagCurrentUtterance(byKey.id); return }

      const ids = (window as unknown as { __visibleUtteranceIds?: string[] }).__visibleUtteranceIds ?? []
      const cur = s.ui.current_utterance_id
      const idx = cur ? ids.indexOf(cur) : -1
      switch (key) {
        case 'j': case 'ArrowDown':
          e.preventDefault()
          if (ids.length) s.setUi({ current_utterance_id: ids[Math.min(idx + 1, ids.length - 1)] })
          break
        case 'k': case 'ArrowUp':
          e.preventDefault()
          if (ids.length) s.setUi({ current_utterance_id: ids[Math.max(idx - 1, 0)] })
          break
        case 's':
          if (cur) { e.preventDefault(); s.toggleStar(cur) }
          break
        case 'h': {
          if (!cur) break
          e.preventDefault()
          const block = s.displayBlocks(s.ui.current_interview_id ?? '').find((b) => b[0].id === cur) ?? []
          const hidden = block.every((u) => u.hidden)
          // 非表示にすると行が消えるので、先に次の行へ移っておく
          const next = ids[Math.min(idx + 1, ids.length - 1)]
          s.setHidden(block.map((u) => u.id), !hidden)
          if (!hidden && s.ui.filter !== 'full' && next && next !== cur) s.setUi({ current_utterance_id: next })
          break
        }
        case 'y': case 'n': {
          if (!cur) break
          e.preventDefault()
          // 結合表示のときは同じブロックの候補をまとめて処理
          const block = s.displayBlocks(s.ui.current_interview_id ?? '').find((b) => b[0].id === cur) ?? []
          const uids = new Set(block.map((u) => u.id))
          const cands = s.doc.tags.filter((t) => uids.has(t.utterance_id) && t.status === 'candidate')
          s.batch(() => { for (const c of cands) s.setTagStatus(c.id, key === 'y' ? 'confirmed' : 'rejected') })
          break
        }
        case '/':
          e.preventDefault()
          window.dispatchEvent(new Event('focus-search'))
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!ui.loaded) return <div className="empty">読み込み中…</div>

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo"><Icon name="tag" size={19} /></span>分析ノート</div>
        <span className="tabs">
          {VIEWS.map(([k, label]) => (
            <button key={k} className={ui.view === k || (k === 'codebook' && ui.view === 'themes') ? 'active' : ''} onClick={() => store.setUi({ view: k })}>{label}</button>
          ))}
        </span>
        <span className="spacer" />
        <span className="status">{doc.interviews.length} 本 ・ 抜粋 {new Set(doc.tags.filter((t) => t.status === 'confirmed').map((t) => t.group_id ? t.code_id + t.group_id : t.id)).size}</span>
        <SyncBar />
        <span className="divider" />
        <button className="flat" disabled={!store.canUndo} onClick={() => store.undo()} title="元に戻す（⌘Z / Ctrl+Z）"><Icon name="undo" /></button>
        <button className="flat" disabled={!store.canRedo} onClick={() => store.redo()} title="やり直し（⇧⌘Z / Ctrl+Shift+Z）"><Icon name="redo" /></button>
        <DisplayMenu />
        <button className="flat" title="配色を切り替え" onClick={() => display.set({ dark: !d.dark })}><Icon name={d.dark ? 'sun' : 'moon'} /></button>
      </header>
      <div className="main">
        {ui.view === 'transcript' && (<>{(d.sidebar || !ui.current_interview_id) && <InterviewList />}<TranscriptView />{d.codes && <CodebookPanel />}</>)}
        {(ui.view === 'codebook' || ui.view === 'themes') && <AnalysisView />}
        {ui.view === 'matrix' && <MatrixView />}
        {ui.view === 'journal' && <JournalView />}
        {ui.view === 'export' && <ExportView />}
        {ui.view === 'settings' && <SettingsView />}
      </div>
    </div>
  )
}
