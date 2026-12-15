import { useState } from 'react'
import { store, useStore } from '../store'
import { PREMISE_FIELDS } from '../types'
import { downloadText } from '../lib/download'
import { journalToMarkdown, premisesToMarkdown } from '../lib/themes'
import '../themes.css'

export function BlurField({ label, value = '', save, rows = 2, required = false }: {
  label: string; value?: string; save: (text: string) => void; rows?: number; required?: boolean
}) {
  return <textarea key={value} aria-label={label} placeholder={label} rows={rows} defaultValue={value}
    onBlur={e => {
      const text = e.currentTarget.value
      if (required && !text.trim()) e.currentTarget.value = value
      else if (text !== value) save(text)
    }} />
}

export function JournalView() {
  const { doc } = useStore()
  const [text, setText] = useState('')
  const [logs, setLogs] = useState(true)
  const entries = doc.journal.filter(e => logs || e.kind === 'journal').reverse()
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const day = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { dateStyle: 'long' })
  function add() {
    if (!text.trim()) return
    store.addJournal(text.trim())
    setText('')
  }
  return <div className="ta journal-view">
    <section>
      <div className="pane-head">分析の前提</div>
      <div className="ta-body">
        <div className="help">これらは分析の途中で書き換えてよい。書き換えは右の履歴に残る。</div>
        {PREMISE_FIELDS.map(f => <label className="ta-field" key={f.key}>
          <b>{f.label}</b>
          {f.hint && <span className="help">{f.hint}</span>}
          <BlurField label={f.label} rows={3} value={doc.premises[f.key]} save={v => store.setPremise(f.key, v)} />
        </label>)}
      </div>
    </section>
    <section>
      <div className="pane-head">日誌<span className="spacer" />
        <button className="small" onClick={() => downloadText('methods.md',
          premisesToMarkdown(doc) + '\n' + journalToMarkdown(doc), 'text/markdown;charset=utf-8')}>方法の節の下書きを書き出す</button>
      </div>
      <div className="ta-body">
        <textarea rows={4} aria-label="日誌の新しい記入" placeholder="分析の途中で考えたこと、判断した理由など" value={text}
          onChange={e => setText(e.target.value)} onKeyDown={e => {
            if (!e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }} />
        <div className="ta-row">
          <button className="primary" disabled={!text.trim()} onClick={add}>追加</button>
          <span className="help">⌘ / Ctrl + Enter</span>
          <label className="help"><input type="checkbox" checked={logs} onChange={e => setLogs(e.target.checked)} /> 自動記録を表示</label>
        </div>
        {!entries.length && <div className="empty">表示する記録がありません。</div>}
        {entries.map((entry, i) => <div key={entry.id}>
          {(!i || day(entries[i - 1].created_at) !== day(entry.created_at)) && <h3>{day(entry.created_at)}</h3>}
          <div className="ta-entry">
            <span className="help">{new Date(entry.created_at).toLocaleTimeString('ja-JP')}</span>
            {entry.kind === 'log' ? <span className="help utt-text">自動記録　{entry.text}</span> : <>
              <BlurField label="日誌の編集" value={entry.text} required save={v => store.updateJournal(entry.id, v)} />
              <button className="small" onClick={() => store.deleteJournal(entry.id)}>削除</button>
            </>}
          </div>
        </div>)}
      </div>
    </section>
  </div>
}
