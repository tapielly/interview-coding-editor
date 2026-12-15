import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { buildMatrix, codeRows, themeRows } from '../lib/analysis'
import { matrixToCsv } from '../lib/exporters'
import { downloadText } from '../lib/download'
import { byCategory, categoryColor, ClaimMark } from '../types'

const MARKS: ClaimMark[] = ['', '○', '△', '×', '—']

// 横断ビュー（仕様書 §2.4）：マトリクスと主張×人の表
export function MatrixView() {
  const { doc } = useStore()
  const [mode, setMode] = useState<'code' | 'theme'>('code')
  const [open, setOpen] = useState<{ rowId: string; ivId: string } | null>(null)

  const rows = useMemo(() => (mode === 'code' ? codeRows([...doc.codes].sort((a, b) => a.order - b.order)) : themeRows(doc.themes)), [mode, doc.codes, doc.themes])
  const matrix = useMemo(() => buildMatrix(doc, rows), [doc, rows])
  const rowLabel = (id: string) => (mode === 'code' ? (() => { const c = doc.codes.find((x) => x.id === id); return c ? `${c.short_id} ${c.label}` : id })() : doc.themes.find((t) => t.id === id)?.label ?? id)
  const rowColor = (id: string) => (mode === 'code' ? doc.codes.find((x) => x.id === id)?.color : undefined)

  // 区分ごとに列を並べる
  const groups = byCategory(doc, doc.interviews)
  const ivs = groups.flatMap((g) => g.items)
  const split = doc.interviews.some((i) => i.category)
  const groupHead = split && <tr>
    <th></th>
    {groups.map((g) => <th key={g.name || '-'} colSpan={g.items.length} className="cat-col" style={{ color: categoryColor(doc, g.name) }}>{g.name || '区分なし'}</th>)}
  </tr>

  const openTags = open ? matrix.get(open.rowId)?.get(open.ivId)?.tag_ids ?? [] : []
  const utts = new Map(doc.utterances.map((u) => [u.id, u]))

  const exportCsv = () => {
    const csv = matrixToCsv(
      rows.map((r) => ({ id: r.id, label: rowLabel(r.id) })),
      ivs.map((i) => ({ id: i.id, label: i.category ? `${i.code}（${i.category}）` : i.code })),
      (r, c) => { const cell = matrix.get(r)?.get(c); return cell ? `${cell.confirmed}${cell.candidate ? `(${cell.candidate})` : ''}` : '' },
    )
    downloadText(`matrix_${mode}.csv`, csv, 'text/csv;charset=utf-8')
  }

  return (
    <div className="matrix-view">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>マトリクス</h2>
        <button className={'small' + (mode === 'code' ? ' primary' : '')} onClick={() => setMode('code')}>コード</button>
        <button className={'small' + (mode === 'theme' ? ' primary' : '')} onClick={() => setMode('theme')}>テーマ</button>
        <span className="help">セル＝確定タグ数（候補は括弧）。テーマは構成コード単位。クリックで該当発話。</span>
        <span style={{ flex: 1 }} />
        <button className="small" onClick={exportCsv}>CSV</button>
      </div>
      <table className="matrix">
        <thead>
          {groupHead}
          <tr>
            <th></th>
            {ivs.map((iv) => <th key={iv.id}>{iv.code}</th>)}
            <th>計</th>
            {split && groups.map((g) => <th key={g.name || '-'} style={{ color: categoryColor(doc, g.name) }} title="抜粋の数（その区分で、1件以上ある人の数）">{g.name || '区分なし'}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const row = matrix.get(r.id)!
            let total = 0, totalC = 0
            for (const c of row.values()) { total += c.confirmed; totalC += c.candidate }
            return (
              <tr key={r.id}>
                <td className="rowhead"><span className="swatch" style={{ background: rowColor(r.id), display: 'inline-block', width: 8, height: 8, borderRadius: 2, marginRight: 4 }} />{rowLabel(r.id)}</td>
                {ivs.map((iv) => {
                  const cell = row.get(iv.id)
                  return (
                    <td key={iv.id} className="cell" onClick={() => setOpen({ rowId: r.id, ivId: iv.id })} style={{ background: cell?.confirmed ? `rgba(47,128,237,${Math.min(0.08 + cell.confirmed * 0.06, 0.5)})` : undefined }}>
                      {cell?.confirmed || ''}
                      {cell?.candidate ? <span className="cand">({cell.candidate})</span> : null}
                    </td>
                  )
                })}
                <td><b>{total || ''}</b>{totalC ? <span className="cand">({totalC})</span> : null}</td>
                {split && groups.map((g) => {
                  const n = g.items.reduce((a, iv) => a + (row.get(iv.id)?.confirmed ?? 0), 0)
                  const people = g.items.filter((iv) => (row.get(iv.id)?.confirmed ?? 0) > 0).length
                  return <td key={g.name || '-'} className="cat-sum">{n ? <>{n}<span className="cand">（{people}/{g.items.length}人）</span></> : ''}</td>
                })}
              </tr>
            )
          })}
        </tbody>
      </table>

      {open && (
        <div className="matrix-hits">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <b>{rowLabel(open.rowId)}</b> × <b>{doc.interviews.find((i) => i.id === open.ivId)?.code}</b>
            <span className="help">{openTags.length} 件</span>
            <span style={{ flex: 1 }} />
            <button className="small" onClick={() => setOpen(null)}>閉じる</button>
          </div>
          {openTags.map((tid) => {
            const t = doc.tags.find((x) => x.id === tid)!
            const u = utts.get(t.utterance_id)!
            const c = doc.codes.find((x) => x.id === t.code_id)
            return (
              <div key={tid} className="hit" onClick={() => store.setUi({ view: 'transcript', current_interview_id: u.interview_id, current_utterance_id: u.id, filter: 'full', search: '' })}>
                <div className="meta">{u.start_time} ・ {u.speaker} ・ {c?.short_id}{t.status === 'candidate' ? ' ・ 候補' : ''}{t.note ? ' ・ note: ' + t.note : ''}</div>
                <div>{u.text}</div>
              </div>
            )
          })}
        </div>
      )}

      <div className="section" style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: 16 }}>主張×人（○／△／×／—）</h2>
        <div className="help" style={{ marginBottom: 6 }}>テーマごとに、各人の発言がその主張を支持するかを手で入力（発言集 PDF 1ページ目の形式）。</div>
        {doc.themes.length === 0 && <div className="help">テーマを作るとここに行が出ます。</div>}
        {doc.themes.length > 0 && (
          <table className="matrix">
            <thead>{groupHead}<tr><th></th>{ivs.map((iv) => <th key={iv.id}>{iv.code}</th>)}</tr></thead>
            <tbody>
              {doc.themes.map((t) => (
                <tr key={t.id}>
                  <td className="rowhead">{t.label}</td>
                  {ivs.map((iv) => {
                    const cur = doc.claims.find((c) => c.theme_id === t.id && c.interview_id === iv.id)?.mark ?? ''
                    return (
                      <td key={iv.id}>
                        <select value={cur} onChange={(e) => store.setClaim(t.id, iv.id, e.target.value as ClaimMark)}>
                          {MARKS.map((m) => <option key={m} value={m}>{m || '　'}</option>)}
                        </select>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
