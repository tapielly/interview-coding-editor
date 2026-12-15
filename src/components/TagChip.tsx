import { useState } from 'react'
import { categoryColor, Code, inkOn, Tag } from '../types'
import { store } from '../store'

// タグチップ：クリックで note 編集・削除。origin=ai は「候補」表示で承認／却下ボタンを持つ
export function TagChip({ tag, code, utteranceText }: { tag: Tag; code: Code | undefined; utteranceText: string }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(tag.note)
  if (!code) return null
  const isCand = tag.status === 'candidate'
  const spanText = tag.span ? utteranceText.slice(tag.span[0], tag.span[1]) : ''
  return (
    <span style={{ position: 'relative' }}>
      <span
        className={'chip' + (isCand ? ' candidate' : '')}
        style={{ background: code.color, color: isCand ? undefined : inkOn(code.color) }}
        title={`${code.label}${spanText ? '\n「' + spanText + '」' : ''}${tag.note ? '\nnote: ' + tag.note : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        {isCand && <span>候補</span>}
        <span className="label">
          {code.short_id} {code.label}
        </span>
        {tag.span && <span>“</span>}
        {tag.note && <span className="note-mark">✎</span>}
        {isCand && (
          <>
            <span className="ok" onClick={(e) => { e.stopPropagation(); store.setTagStatus(tag.id, 'confirmed') }} title="承認 (y)">✓</span>
            <span className="ng" onClick={(e) => { e.stopPropagation(); store.setTagStatus(tag.id, 'rejected') }} title="却下 (n)">✕</span>
          </>
        )}
      </span>
      {open && (
        <div className="chip-editor" onClick={(e) => e.stopPropagation()}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            {code.short_id} {code.label}
          </div>
          {spanText && <div className="help">範囲：「{spanText}」</div>}
          <div className="help">origin: {tag.origin} / status: {tag.status}</div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="note（このタグについての補足）" />
          <div className="actions">
            <button className="primary small" onClick={() => { store.updateTag(tag.id, { note }); setOpen(false) }}>保存</button>
            {tag.span && <button className="small" onClick={() => store.updateTag(tag.id, { span: null })}>範囲を外す</button>}
            {tag.status === 'rejected' && <button className="small" onClick={() => store.setTagStatus(tag.id, 'candidate')}>候補に戻す</button>}
            <span style={{ flex: 1 }} />
            <button className="danger small" onClick={() => { store.removeTag(tag.id); setOpen(false) }}>削除</button>
            <button className="small" onClick={() => setOpen(false)}>閉じる</button>
          </div>
        </div>
      )}
    </span>
  )
}

// 語り手の区分（ビギナー／ベテラン など）の小さなラベル
export function CategoryBadge({ name }: { name?: string }) {
  if (!name) return null
  const c = categoryColor(store.doc, name)
  return <span className="cat-badge" style={{ color: c, borderColor: c }}>{name}</span>
}
