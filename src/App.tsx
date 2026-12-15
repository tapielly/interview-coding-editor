import { useEffect } from 'react'
import { store, useStore } from './store'
import { InterviewList } from './components/InterviewList'
import { TranscriptView, tagCurrentUtterance } from './components/TranscriptView'
import { CodebookPanel } from './components/CodebookPanel'
import { CodebookView } from './components/CodebookView'
import { MatrixView } from './components/MatrixView'
import { ExportView } from './components/ExportView'
import { SettingsView } from './components/SettingsView'
import { SyncBar } from './components/SyncBar'
import { ThemesView } from './components/ThemesView'
import { JournalView } from './components/JournalView'

const VIEWS = [
  ['transcript', '書き起こし'],
  ['codebook', 'コードブック'],
  ['themes', 'テーマ'],
  ['matrix', '横断'],
  ['journal', '前提・日誌'],
  ['export', '書き出し'],
  ['settings', '設定・AI'],
] as const

export default function App() {
  const { doc, ui } = useStore()

  // ===== キーボード操作（仕様書 §3） =====
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) store.redo()
        else store.undo()
        return
      }
      if (typing) return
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
          for (const c of cands) s.setTagStatus(c.id, key === 'y' ? 'confirmed' : 'rejected')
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
      <div className="topbar">
        <span className="title">インタビュー・コーディングエディタ</span>
        <span className="tabs">
          {VIEWS.map(([k, label]) => (
            <button key={k} className={ui.view === k ? 'active' : ''} onClick={() => store.setUi({ view: k })}>{label}</button>
          ))}
        </span>
        <span className="spacer" />
        <SyncBar />
        <button className="small" disabled={!store.canUndo} onClick={() => store.undo()} title="⌘Z">↶ Undo</button>
        <button className="small" disabled={!store.canRedo} onClick={() => store.redo()} title="⇧⌘Z">↷ Redo</button>
        <span className="status">{ui.saving ? '保存中…' : '自動保存'} ・ {doc.interviews.length} 本 ・ 抜粋 {new Set(doc.tags.filter((t) => t.status === 'confirmed').map((t) => t.group_id ? t.code_id + t.group_id : t.id)).size}</span>
      </div>
      <div className="main">
        {ui.view === 'transcript' && (<><InterviewList /><TranscriptView /><CodebookPanel /></>)}
        {ui.view === 'codebook' && <CodebookView />}
        {ui.view === 'themes' && <ThemesView />}
        {ui.view === 'matrix' && <MatrixView />}
        {ui.view === 'journal' && <JournalView />}
        {ui.view === 'export' && <ExportView />}
        {ui.view === 'settings' && <SettingsView />}
      </div>
    </div>
  )
}
