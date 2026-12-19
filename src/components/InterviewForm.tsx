import { useState } from 'react'
import { store, useStore } from '../store'
import { categoriesOf } from '../types'

export const ATTR_KEYS = ['所属', '参加回数', '発表回数', '発表有無', '同行者', '外伝']

// インタビューの属性（attrs）を編集するフォーム
export function InterviewForm({ interview_id, onClose }: { interview_id: string; onClose: () => void }) {
  const { doc } = useStore()
  const iv = doc.interviews.find((i) => i.id === interview_id)
  const [code, setCode] = useState(iv?.code ?? '')
  const [name, setName] = useState(iv?.name ?? '')
  const [date, setDate] = useState(iv?.date ?? '')
  const [attrs, setAttrs] = useState<Record<string, string>>({ ...(iv?.attrs ?? {}) })
  const [extraKey, setExtraKey] = useState('')
  const [caseNote, setCaseNote] = useState(iv?.case_note ?? '')
  const [category, setCategory] = useState(iv?.category ?? '')
  const cats = categoriesOf(doc)
  if (!iv) return null
  const keys = [...ATTR_KEYS, ...Object.keys(attrs).filter((k) => !ATTR_KEYS.includes(k))]
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
        <h2>インタビューの属性</h2>
        <div className="form-grid">
          <label>コード</label>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="A / K / N …" />
          <label>名前</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <label>日付</label>
          <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="2026-10-xx" />
          <label>区分</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">区分なし</option>
            {[...cats, ...(category && !cats.includes(category) ? [category] : [])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {keys.map((k) => (
            <FragmentRow key={k} k={k} v={attrs[k] ?? ''} onChange={(v) => setAttrs({ ...attrs, [k]: v })} />
          ))}
          <label>項目を追加</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={extraKey} onChange={(e) => setExtraKey(e.target.value)} placeholder="項目名" />
            <button className="small" onClick={() => { if (extraKey.trim()) { setAttrs({ ...attrs, [extraKey.trim()]: '' }); setExtraKey('') } }}>追加</button>
          </div>
          <label>この人の語りについて</label>
          <textarea value={caseNote} onChange={(e) => setCaseNote(e.target.value)} rows={5} placeholder="置かれた状況、語りの転換点、前後で食い違う発言、受けた印象など。テーマに切り分ける前の、その人全体の読み。" />
          <details style={{ marginTop: 10 }}>
            <summary className="help" style={{ cursor: 'pointer' }}>元ファイルの名前を見る（名前が入っていることがあります）</summary>
            <div className="help">{iv.source_file}</div>
          </details>
        </div>
        <div className="actions">
          <button className="danger" onClick={() => { if (confirm(`インタビュー ${iv.code} を削除しますか？発話とタグも消えます（Undo 可）`)) { store.deleteInterview(iv.id); onClose() } }}>削除</button>
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>キャンセル</button>
          <button className="primary" onClick={() => { store.updateInterview(iv.id, { code, name, date, attrs, case_note: caseNote, category: category || undefined }); onClose() }}>保存</button>
        </div>
      </div>
    </div>
  )
}

function FragmentRow({ k, v, onChange }: { k: string; v: string; onChange: (v: string) => void }) {
  return (
    <>
      <label>{k}</label>
      <input value={v} onChange={(e) => onChange(e.target.value)} />
    </>
  )
}
