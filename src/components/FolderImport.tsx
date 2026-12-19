import { useEffect, useState } from 'react'
import { store, useStore } from '../store'
import { serverSync, TranscriptFile } from '../lib/serversync'
import { parseTranscript } from '../lib/parse'
import { isInterviewerName, nextParticipantCode, Settings } from '../types'

// ファイル名から日付と名前を読む（例: 20260101_山田さんインタビュー.txt）
export function metaFromFileName(name: string): { date: string; name: string; code: string } {
  const stem = name.replace(/\.[^.]+$/, '')
  const m = stem.match(/^(\d{4})(\d{2})(\d{2})(?:_\d+)?_?(.*)$/)
  const date = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  const person = (m ? m[4] : stem).replace(/インタビュー$/, '').trim()
  const code = person.replace(/(さん|先生|氏|くん|ちゃん)$/, '') || stem.slice(0, 4)
  return { date, name: person, code }
}

// 書き起こしフォルダ（既定は「文字起こし確定版」）からまとめて取り込む。更新されたファイルは、タグを保ったまま取り込み直す
export function FolderImport({ onClose }: { onClose: () => void }) {
  const { doc } = useStore()
  const [files, setFiles] = useState<TranscriptFile[] | null>(null)
  const [dir, setDir] = useState('')
  const [error, setError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [pattern, setPattern] = useState(doc.settings.interviewer_pattern)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<string[]>([])

  const bySource = new Map(doc.interviews.map((i) => [i.source_file.normalize('NFC'), i]))
  const statusOf = (f: TranscriptFile): 'new' | 'same' | 'updated' => {
    const iv = bySource.get(f.name)
    if (!iv) return 'new'
    return iv.source_mtime && f.mtime > iv.source_mtime + 1000 ? 'updated' : 'same'
  }

  useEffect(() => {
    serverSync.listTranscripts().then((r) => {
      setFiles(r.files)
      setDir(r.dir)
      const known = new Map(store.doc.interviews.map((i) => [i.source_file.normalize('NFC'), i]))
      setPicked(new Set(r.files.filter((f) => { const iv = known.get(f.name); return !iv || (iv.source_mtime && f.mtime > iv.source_mtime + 1000) }).map((f) => f.name)))
    }).catch((e) => setError(String((e as Error).message)))
  }, [])

  const run = async () => {
    if (!files) return
    setBusy(true)
    const lines: string[] = []
    if (pattern !== store.doc.settings.interviewer_pattern) store.updateSettings({ interviewer_pattern: pattern })
    const first = store.ui.current_interview_id
    for (const f of files) {
      if (!picked.has(f.name)) continue
      try {
        const t = await serverSync.getTranscript(f.name)
        const raws = parseTranscript(t.text)
        if (raws.length === 0) { lines.push(`${f.name}：発話を読み取れませんでした`); continue }
        const iv = store.doc.interviews.find((i) => i.source_file.normalize('NFC') === f.name)
        if (iv) {
          const s = store.resyncInterview(iv.id, raws, t.mtime)
          lines.push(`${f.name}：更新（本文の変更 ${s.changed}・追加 ${s.added}・削除 ${s.removed}${s.kept ? `・タグ等があるため残した発話 ${s.kept}` : ''}）`)
        } else {
          // 名前は画面に出さない：語り手は番号（P01 …）、聞き手は「聞き手」と表示する
          const meta = metaFromFileName(f.name)
          const code = nextParticipantCode(store.doc)
          const map: Settings['speaker_map'] = {}
          let narrators = 0
          for (const raw of [...new Set(raws.map((r) => r.speaker))]) {
            if (store.doc.settings.speaker_map[raw]) continue
            if (isInterviewerName(raw, store.doc.settings.interviewer_pattern)) map[raw] = { name: '聞き手', role: '聞き手' }
            else { narrators++; map[raw] = { name: narrators === 1 ? code : `${code}-${narrators}`, role: '語り手' } }
          }
          store.addInterview({ code, name: '', date: meta.date, attrs: {}, source_file: f.name, source_mtime: t.mtime, audio_file: serverSync.audioFor(f.name) ?? undefined }, raws, map)
          lines.push(`${f.name}：取り込み（${raws.length} 発話）`)
        }
      } catch (e) {
        lines.push(`${f.name}：失敗（${(e as Error).message}）`)
      }
    }
    if (first) store.setUi({ current_interview_id: first })
    else store.setUi({ current_interview_id: store.doc.interviews[0]?.id ?? null, current_utterance_id: null })
    setReport(lines)
    setBusy(false)
    setPicked(new Set())
  }

  const label = { new: '未取り込み', same: '取り込み済み', updated: '更新あり' }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>「{dir || '書き起こし'}」フォルダから取り込む</h2>
        {error && <div className="help" style={{ color: 'var(--bad)' }}>読み込めませんでした：{error}</div>}
        {!files && !error && <div className="help">読み込み中…</div>}
        {files && files.length === 0 && <div className="help">フォルダにファイルがありません。</div>}
        {files && files.length > 0 && (
          <>
            <div className="help" style={{ marginBottom: 6 }}>
              取り込み済みのファイルが後から直されていれば「更新あり」と出ます。取り込み直しても、付けたタグ・メモ・★は残ります。
            </div>
            <table className="folder-table">
              <tbody>
                {files.map((f) => {
                  const st = statusOf(f)
                  return (
                    <tr key={f.name} className={st}>
                      <td><input type="checkbox" disabled={st === 'same'} checked={picked.has(f.name)} onChange={(e) => { const s = new Set(picked); e.target.checked ? s.add(f.name) : s.delete(f.name); setPicked(s) }} /></td>
                      <td>{f.name}</td>
                      <td className="st">{label[st]}</td>
                      <td className="help">{new Date(f.mtime).toLocaleString()}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>聞き手の名前</label>
              <div>
                <input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="話者名に含まれる語（例：Yamada|山田）" style={{ width: '100%' }} />
                <div className="help">この語を含む話者を「聞き手」として緑で表示します。あとで「設定・AI」の話者マッピングでも変えられます。</div>
              </div>
            </div>
          </>
        )}
        {report.length > 0 && <div className="preview" style={{ marginTop: 8 }}>{report.map((l, i) => <div key={i}>{l}</div>)}</div>}
        <div className="actions">
          <button onClick={onClose}>{report.length ? '閉じる' : 'キャンセル'}</button>
          <button className="primary" disabled={busy || picked.size === 0} onClick={run}>{busy ? '取り込み中…' : `${picked.size} 件を取り込む`}</button>
        </div>
      </div>
    </div>
  )
}
