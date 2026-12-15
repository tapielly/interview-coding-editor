import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { collectQuotes, interviewToDigestMarkdown, quotesToCsv, quotesToMarkdown } from '../lib/exporters'
import { themeReportMarkdown } from '../lib/themes'
import { exportJsonSafe, importJson } from '../lib/json'
import { downloadText, readFileAsText } from '../lib/download'

// 書き出し（仕様書 §2.5）
export function ExportView() {
  const { doc } = useStore()
  const [mode, setMode] = useState<'code' | 'theme'>('code')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [withCand, setWithCand] = useState(false)
  const [digestIv, setDigestIv] = useState(doc.interviews[0]?.id ?? '')

  const codeIds = useMemo(() => {
    if (mode === 'code') return [...sel]
    return doc.themes.filter((t) => sel.has(t.id)).flatMap((t) => t.member_code_ids)
  }, [mode, sel, doc.themes])
  const rows = useMemo(() => collectQuotes(doc, codeIds, withCand), [doc, codeIds, withCand])
  const title = mode === 'code' ? doc.codes.filter((c) => sel.has(c.id)).map((c) => c.label).join('、') : doc.themes.filter((t) => sel.has(t.id)).map((t) => t.label).join('、')
  const md = useMemo(() => quotesToMarkdown(title, rows), [title, rows])
  const digest = useMemo(() => (digestIv ? interviewToDigestMarkdown(doc, digestIv) : ''), [doc, digestIv])

  const toggle = (id: string) => { const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); setSel(s) }

  return (
    <div className="page">
      <button disabled={!doc.themes.length} onClick={() => downloadText('themes.md', themeReportMarkdown(doc), 'text/markdown;charset=utf-8')}>テーマ別レポート（Markdown）</button>
      <p className="help">個別に追加・除外した抜粋を反映します。</p>
      <h2>引用集</h2>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
        <button className={'small' + (mode === 'code' ? ' primary' : '')} onClick={() => { setMode('code'); setSel(new Set()) }}>コードで選ぶ</button>
        <button className={'small' + (mode === 'theme' ? ' primary' : '')} onClick={() => { setMode('theme'); setSel(new Set()) }}>テーマで選ぶ（構成コード）</button>
        <label className="help"><input type="checkbox" checked={withCand} onChange={(e) => setWithCand(e.target.checked)} /> 候補も含める</label>
        <span style={{ flex: 1 }} />
        <span className="help">{rows.length} 件</span>
        <button className="small" disabled={!rows.length} onClick={() => downloadText(`quotes_${Date.now()}.md`, md, 'text/markdown;charset=utf-8')}>Markdown</button>
        <button className="small" disabled={!rows.length} onClick={() => downloadText(`quotes_${Date.now()}.csv`, quotesToCsv(rows), 'text/csv;charset=utf-8')}>CSV</button>
      </div>
      <div className="multi">
        {mode === 'code'
          ? [...doc.codes].sort((a, b) => a.order - b.order).map((c) => <label key={c.id} className={sel.has(c.id) ? 'on' : ''} onClick={() => toggle(c.id)}>{c.short_id} {c.label}</label>)
          : doc.themes.map((t) => <label key={t.id} className={sel.has(t.id) ? 'on' : ''} onClick={() => toggle(t.id)}>{t.label}</label>)}
      </div>
      {rows.length > 0 && <pre style={{ marginTop: 8 }}>{md}</pre>}

      <h2 style={{ marginTop: 28 }}>発言集 PDF 用（インタビュー別）</h2>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
        <select value={digestIv} onChange={(e) => setDigestIv(e.target.value)}>
          {doc.interviews.map((iv) => <option key={iv.id} value={iv.id}>{iv.code} {iv.name}</option>)}
        </select>
        <button className="small" disabled={!digest} onClick={() => downloadText(`digest_${doc.interviews.find((i) => i.id === digestIv)?.code ?? 'x'}.md`, digest, 'text/markdown;charset=utf-8')}>Markdown</button>
        <span className="help">★付き／確定タグあり／候補のみ</span>
      </div>
      {digest && <pre>{digest}</pre>}

      <h2 style={{ marginTop: 28 }}>全データの JSON</h2>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button className="primary" onClick={() => downloadText(`coding_backup_${new Date().toISOString().slice(0, 10)}.json`, exportJsonSafe(doc), 'application/json')}>JSON を書き出す</button>
        <label>
          <span className="help">読み込む（現在のデータを置き換え）：</span>
          <input type="file" accept=".json" onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            if (!confirm('現在のデータを JSON の内容で置き換えます（Undo 可）。よろしいですか？')) return
            try { store.replaceDoc(importJson(await readFileAsText(f))) } catch (err) { alert('読み込みに失敗: ' + (err as Error).message) }
            e.target.value = ''
          }} />
        </label>
      </div>
      <div className="help" style={{ marginTop: 4 }}>インタビュー {doc.interviews.length}・発話 {doc.utterances.length}・コード {doc.codes.length}・タグ {doc.tags.length}・テーマ {doc.themes.length}・メモ {doc.memos.length}（API キーは含めません）</div>
    </div>
  )
}
