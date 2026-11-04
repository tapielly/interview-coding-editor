import { useState } from 'react'
import { store, useStore } from '../store'
import { Format, RawUtterance, detectFormat, parseTranscript, uniqueSpeakers } from '../lib/parse'
import { readFileAsText } from '../lib/download'
import { Speaker } from '../types'
import { ATTR_KEYS } from './InterviewForm'

// 取り込みダイアログ（仕様書 §2.1）
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { doc } = useStore()
  const [fileName, setFileName] = useState('')
  const [src, setSrc] = useState('')
  const [format, setFormat] = useState<Format>('vtt')
  const [raws, setRaws] = useState<RawUtterance[]>([])
  const [speakerMap, setSpeakerMap] = useState<Record<string, { name: string; role: Speaker }>>({})
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [attrs, setAttrs] = useState<Record<string, string>>({})

  const load = (text: string, fname: string) => {
    const f = detectFormat(text)
    const parsed = parseTranscript(text, f)
    setSrc(text)
    setFileName(fname)
    setFormat(f)
    setRaws(parsed)
    const map: Record<string, { name: string; role: Speaker }> = {}
    for (const s of uniqueSpeakers(parsed)) {
      map[s] = doc.settings.speaker_map[s] ?? { name: s, role: /interviewer|聞き手|インタビュア/i.test(s) ? '聞き手' : '語り手' }
    }
    setSpeakerMap(map)
    const m = fname.match(/^([A-Za-z]{1,3})[_\-\s]/)
    if (m && !code) setCode(m[1])
  }

  const reparse = (f: Format) => {
    setFormat(f)
    setRaws(parseTranscript(src, f))
  }

  const submit = () => {
    store.addInterview({ code: code || fileName.slice(0, 2), name, date, attrs, source_file: fileName }, raws, speakerMap)
    onClose()
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>書き起こしを取り込む</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="file"
            accept=".vtt,.txt,.md"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) load(await readFileAsText(f), f.name)
            }}
          />
          <span className="help">または下に貼り付け</span>
          <span style={{ flex: 1 }} />
          <label className="help">
            形式{' '}
            <select value={format} onChange={(e) => reparse(e.target.value as Format)}>
              <option value="vtt">WebVTT（Zoom）</option>
              <option value="bracket">[hh:mm:ss] 話者: 本文</option>
            </select>
          </label>
        </div>
        <textarea
          style={{ marginTop: 8, minHeight: 80 }}
          placeholder="ここに貼り付けてもよい"
          value={src}
          onChange={(e) => load(e.target.value, fileName || 'pasted.txt')}
        />
        {raws.length > 0 && (
          <>
            <div className="help" style={{ margin: '8px 0 4px' }}>{raws.length} 発話を検出</div>
            <div className="preview">
              {raws.slice(0, 8).map((r, i) => (
                <div key={i}>
                  [{r.start_time}] {r.speaker}: {r.text.slice(0, 60)}
                </div>
              ))}
              {raws.length > 8 && <div>…</div>}
            </div>

            <h2 style={{ marginTop: 12 }}>話者のマッピング</h2>
            {Object.entries(speakerMap).map(([raw, m]) => (
              <div key={raw} className="speaker-row">
                <div>{raw || '（話者なし）'}</div>
                <input value={m.name} onChange={(e) => setSpeakerMap({ ...speakerMap, [raw]: { ...m, name: e.target.value } })} placeholder="表示名" />
                <select value={m.role} onChange={(e) => setSpeakerMap({ ...speakerMap, [raw]: { ...m, role: e.target.value as Speaker } })}>
                  <option value="聞き手">聞き手</option>
                  <option value="語り手">語り手</option>
                </select>
              </div>
            ))}
            <div className="help">同じ話者の連続発話は1行にまとめて表示します（元の分割と時刻は保持）。</div>

            <h2 style={{ marginTop: 12 }}>インタビューの属性</h2>
            <div className="form-grid">
              <label>コード</label>
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="A / K / N / F / Ku / Yo" />
              <label>名前</label>
              <input value={name} onChange={(e) => setName(e.target.value)} />
              <label>日付</label>
              <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="2026-10-xx" />
              {ATTR_KEYS.map((k) => (
                <AttrRow key={k} k={k} v={attrs[k] ?? ''} onChange={(v) => setAttrs({ ...attrs, [k]: v })} />
              ))}
            </div>
          </>
        )}
        <div className="actions">
          <button onClick={onClose}>キャンセル</button>
          <button className="primary" disabled={raws.length === 0} onClick={submit}>取り込む</button>
        </div>
      </div>
    </div>
  )
}

function AttrRow({ k, v, onChange }: { k: string; v: string; onChange: (v: string) => void }) {
  return (
    <>
      <label>{k}</label>
      <input value={v} onChange={(e) => onChange(e.target.value)} />
    </>
  )
}
