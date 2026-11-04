import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { ImportDialog } from './ImportDialog'
import { InterviewForm } from './InterviewForm'

// 左カラム：インタビュー一覧（コード・日付・タグ数）
export function InterviewList() {
  const { doc, ui } = useStore()
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const counts = useMemo(() => {
    const uttIv = new Map(doc.utterances.map((u) => [u.id, u.interview_id]))
    const m = new Map<string, { confirmed: number; candidate: number; utts: number }>()
    for (const iv of doc.interviews) m.set(iv.id, { confirmed: 0, candidate: 0, utts: 0 })
    for (const u of doc.utterances) {
      const e = m.get(u.interview_id)
      if (e) e.utts += 1
    }
    for (const t of doc.tags) {
      const e = m.get(uttIv.get(t.utterance_id) ?? '')
      if (!e) continue
      if (t.status === 'confirmed') e.confirmed += 1
      else if (t.status === 'candidate') e.candidate += 1
    }
    return m
  }, [doc.interviews, doc.utterances, doc.tags])

  return (
    <div className="col-left">
      <div className="pane-head">
        インタビュー
        <span className="spacer" />
        <button className="small primary" onClick={() => setImporting(true)}>＋取り込み</button>
      </div>
      {doc.interviews.length === 0 && <div className="empty">まだありません。「＋取り込み」から書き起こしを読み込んでください。</div>}
      {doc.interviews.map((iv) => {
        const c = counts.get(iv.id)!
        return (
          <div
            key={iv.id}
            className={'interview-item' + (ui.current_interview_id === iv.id ? ' active' : '')}
            onClick={() => store.setUi({ current_interview_id: iv.id, current_utterance_id: null })}
            onDoubleClick={() => setEditing(iv.id)}
          >
            <div>
              <span className="code">{iv.code}</span> {iv.name}
            </div>
            <div className="meta">
              {iv.date} ・ {c.utts}発話 ・ タグ {c.confirmed}
              {c.candidate > 0 ? `（候補 ${c.candidate}）` : ''}
            </div>
            <div className="meta">
              <button className="small" onClick={(e) => { e.stopPropagation(); setEditing(iv.id) }}>属性</button>
            </div>
          </div>
        )
      })}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      {editing && <InterviewForm interview_id={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
