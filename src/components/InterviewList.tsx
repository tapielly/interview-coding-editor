import { useMemo, useState } from 'react'
import { uniqueExtracts } from '../lib/analysis'
import { store, useStore } from '../store'
import { ImportDialog } from './ImportDialog'
import { InterviewForm } from './InterviewForm'
import { FolderImport } from './FolderImport'
import { useServerSync } from '../lib/serversync'
import { Icon } from './Icons'

// 左カラム：インタビュー一覧（コード・日付・タグ数）
export function InterviewList() {
  const { doc, ui } = useStore()
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [folder, setFolder] = useState(false)
  const server = useServerSync()

  const counts = useMemo(() => {
    const uttIv = new Map(doc.utterances.map((u) => [u.id, u.interview_id]))
    const m = new Map<string, { confirmed: number; candidate: number; utts: number }>()
    for (const iv of doc.interviews) m.set(iv.id, { confirmed: 0, candidate: 0, utts: 0 })
    for (const u of doc.utterances) {
      const e = m.get(u.interview_id)
      if (e) e.utts += 1
    }
    for (const t of uniqueExtracts(doc.tags)) {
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
        {server.active && <button className="small" onClick={() => setFolder(true)} title="書き起こしフォルダからまとめて取り込む／更新を取り込む"><Icon name="folder" size={15} />取り込み</button>}
        <button className={'small' + (server.active ? ' flat' : ' primary')} onClick={() => setImporting(true)} title="ファイルを1つ選ぶか、貼り付けて取り込む"><Icon name="plus" size={15} /></button>
      </div>
      {doc.interviews.length === 0 && <div className="empty">まだありません。{server.active ? '「取り込み」で書き起こしをまとめて読み込めます。' : '「＋」から書き起こしを読み込んでください。'}</div>}
      {doc.interviews.map((iv) => {
        const c = counts.get(iv.id)!
        return (
          <div
            key={iv.id}
            className={'interview-item' + (ui.current_interview_id === iv.id ? ' active' : '')}
            onClick={() => store.setUi({ current_interview_id: iv.id, current_utterance_id: null })}
            onDoubleClick={() => setEditing(iv.id)}
          >
            <div className="name">{iv.name || iv.code}</div>
            <div className="meta">
              {iv.date} ・ {c.utts} 発話 ・ 抜粋 {c.confirmed}
              {c.candidate > 0 ? `（候補 ${c.candidate}）` : ''}
            </div>
            <div className="meta iv-checks" onClick={(e) => e.stopPropagation()}>
              <label title="コーディングの前に、最初から最後まで一度読んだ"><input type="checkbox" checked={!!iv.read_through} onChange={(e) => store.updateInterview(iv.id, { read_through: e.target.checked })} />通読</label>
              <label title="音声と照らして書き起こしを確かめた"><input type="checkbox" checked={!!iv.audio_checked} onChange={(e) => store.updateInterview(iv.id, { audio_checked: e.target.checked })} />音声照合</label>
              <button className="small" onClick={() => setEditing(iv.id)}>属性</button>
            </div>
          </div>
        )
      })}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      {folder && <FolderImport onClose={() => setFolder(false)} />}
      {editing && <InterviewForm interview_id={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
