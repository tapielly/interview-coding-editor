import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { Code, groupColor, groupsOf } from '../types'
import { countByCode, similarCodes } from '../lib/analysis'

// コードブック編集ビュー（仕様書 §2.3）
export function CodebookView() {
  const { doc, ui } = useStore()
  const counts = useMemo(() => countByCode(doc.tags), [doc.tags])
  const selected = doc.codes.find((c) => c.id === ui.selected_code_id) ?? null
  const [mergeSel, setMergeSel] = useState<Set<string>>(new Set())
  const sorted = [...doc.codes].sort((a, b) => a.order - b.order)

  return (
    <div className="codebook-view">
      <div className="list">
        <div className="pane-head">
          コード
          <span className="spacer" />
          <button className="small primary" onClick={() => { const id = store.addCode({ label: '新しいコード', group: selected?.group }); store.setUi({ selected_code_id: id }) }}>＋追加</button>
        </div>
        {groupsOf(doc).map((g) => {
          const items = sorted.filter((c) => c.group === g)
          return (
            <div key={g}>
              <GroupHead name={g} count={items.length} />
              {items.map((c) => {
                const n = counts.get(c.id)
                return (
                  <div key={c.id} className={'code-item' + (c.parent_id ? ' child' : '') + (selected?.id === c.id ? ' selected' : '')} onClick={() => store.setUi({ selected_code_id: c.id })}>
                    <input type="checkbox" checked={mergeSel.has(c.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => { const s = new Set(mergeSel); e.target.checked ? s.add(c.id) : s.delete(c.id); setMergeSel(s) }} title="統合の対象に含める" />
                    <span className="swatch" style={{ background: c.color }} />
                    <span className="sid">{c.short_id}</span>
                    <span className="label">{c.label}</span>
                    <span className="count">{n?.confirmed ?? 0}{n?.candidate ? <span style={{ color: 'var(--candidate)' }}>({n.candidate})</span> : null}</span>
                  </div>
                )
              })}
            </div>
          )
        })}
        <div style={{ padding: '6px 10px' }}>
          <button className="small" onClick={() => { const n = prompt('新しいグループの名前'); if (n?.trim()) store.addGroup(n) }}>＋グループ</button>
        </div>
        <div style={{ padding: 10, borderTop: '1px solid var(--line)' }}>
          <MergeBox selected={mergeSel} onDone={() => setMergeSel(new Set())} />
        </div>
      </div>
      <div className="detail">
        {selected ? <CodeDetail code={selected} /> : <ThemeList />}
      </div>
    </div>
  )
}

// グループの見出し：名前の変更・色・並べ替え・削除
function GroupHead({ name, count }: { name: string; count: number }) {
  const { doc } = useStore()
  return (
    <div className="code-group group-head">
      <input type="color" value={groupColor(doc, name)} onChange={(e) => store.setGroupColor(name, e.target.value)} title="グループの色（中のコードも同じ色になります）" />
      <span className="name" onDoubleClick={() => { const n = prompt('グループの名前', name); if (n?.trim()) store.renameGroup(name, n) }} title="ダブルクリックで名前を変更">{name}</span>
      <span className="help">{count}</span>
      <span style={{ flex: 1 }} />
      <button className="small" onClick={() => store.moveGroup(name, -1)} title="上へ">↑</button>
      <button className="small" onClick={() => store.moveGroup(name, 1)} title="下へ">↓</button>
      <button className="small" onClick={() => { const n = prompt('グループの名前', name); if (n?.trim()) store.renameGroup(name, n) }}>名前</button>
      <button className="small" onClick={() => { if (confirm(`グループ「${name}」を消しますか？（中のコードは先頭のグループへ移ります）`)) store.deleteGroup(name) }}>✕</button>
    </div>
  )
}

function MergeBox({ selected, onDone }: { selected: Set<string>; onDone: () => void }) {
  const { doc } = useStore()
  const [label, setLabel] = useState('')
  const [rationale, setRationale] = useState('')
  const ids = [...selected]
  return (
    <div>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>選んだコードからテーマ候補を作る（{ids.length} 件選択）</div>
      <div className="multi" style={{ marginBottom: 6 }}>
        {ids.map((id) => { const c = doc.codes.find((x) => x.id === id); return c ? <label key={id} className="on">{c.short_id} {c.label}</label> : null })}
      </div>
      <input style={{ width: '100%', marginBottom: 4 }} placeholder="テーマ候補の名前（話題ではなく、言いたいこと）" value={label} onChange={(e) => setLabel(e.target.value)} />
      <input style={{ width: '100%', marginBottom: 4 }} placeholder="なぜこれらを束ねるのか" value={rationale} onChange={(e) => setRationale(e.target.value)} />
      <button className="primary small" disabled={ids.length < 1 || !label.trim()} onClick={() => { const tid = store.addTheme(label.trim(), ids, rationale); setLabel(''); setRationale(''); onDone(); store.setUi({ selected_code_id: null, selected_theme_id: tid, view: 'themes' }) }}>テーマ候補を作成</button>
      <span className="help" style={{ marginLeft: 6 }}>元のコードは残ります</span>
    </div>
  )
}

function CodeDetail({ code }: { code: Code }) {
  const { doc } = useStore()
  const [draft, setDraft] = useState<Code>(code)
  const [draftId, setDraftId] = useState(code.id)
  if (draftId !== code.id) { setDraft(code); setDraftId(code.id) }

  const sims = useMemo(() => similarCodes(doc, code).slice(0, 12), [doc, code])
  const hits = useMemo(() => {
    const utts = new Map(doc.utterances.map((u) => [u.id, u]))
    const ivs = new Map(doc.interviews.map((i) => [i.id, i]))
    return doc.tags
      .filter((t) => t.code_id === code.id && t.status !== 'rejected')
      .map((t) => ({ tag: t, u: utts.get(t.utterance_id)!, iv: ivs.get(utts.get(t.utterance_id)?.interview_id ?? '') }))
      .filter((h) => h.u)
      .sort((a, b) => (a.iv?.code ?? '').localeCompare(b.iv?.code ?? '') || a.u.index - b.u.index)
  }, [doc, code.id])
  const perIv = useMemo(() => {
    const m = new Map<string, number>()
    for (const h of hits) if (h.tag.status === 'confirmed') m.set(h.iv?.code ?? '?', (m.get(h.iv?.code ?? '?') ?? 0) + 1)
    return m
  }, [hits])
  const memos = doc.memos.filter((m) => m.target === 'code' && m.target_id === code.id)
  const themes = doc.themes.filter((t) => t.member_code_ids.includes(code.id))
  const dirty = JSON.stringify(draft) !== JSON.stringify(code)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{code.short_id} {code.label}</h2>
        <span style={{ flex: 1 }} />
        <button className="small" onClick={() => store.setUi({ selected_code_id: null })}>Theme 一覧へ</button>
      </div>
      <div className="form-grid" style={{ marginTop: 10 }}>
        <label>ラベル</label><input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        <label>short_id</label><input value={draft.short_id} onChange={(e) => setDraft({ ...draft, short_id: e.target.value })} />
        <label>グループ</label>
        <select value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value, color: groupColor(doc, e.target.value) })}>{groupsOf(doc).map((g) => <option key={g}>{g}</option>)}</select>
        <label>説明</label><input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        <label>色</label>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
          <button className="small" onClick={() => setDraft({ ...draft, color: groupColor(doc, draft.group) })}>グループの色に</button>
        </div>
        <label>親コード</label>
        <select value={draft.parent_id ?? ''} onChange={(e) => setDraft({ ...draft, parent_id: e.target.value || null })}>
          <option value="">（なし）</option>
          {doc.codes.filter((c) => c.id !== code.id && !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.short_id} {c.label}</option>)}
        </select>
        <label>ショートカット</label>
        <input value={draft.shortcut ?? ''} maxLength={1} onChange={(e) => setDraft({ ...draft, shortcut: e.target.value.toLowerCase().replace(/[^1-9a-z]/g, '') || null })} placeholder="1〜9・a〜z" />
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button className="primary" disabled={!dirty} onClick={() => store.updateCode(code.id, draft)}>保存</button>
        <button disabled={!dirty} onClick={() => setDraft(code)}>戻す</button>
        <span style={{ flex: 1 }} />
        <button className="danger" onClick={() => { if (confirm(`コード「${code.label}」を削除しますか？付いたタグも消えます（Undo 可）`)) { store.deleteCode(code.id); store.setUi({ selected_code_id: null }) } }}>削除</button>
      </div>

      <div className="section">
        <h3>タグ数</h3>
        <div>全体：確定 {hits.filter((h) => h.tag.status === 'confirmed').length} ／ 候補 {hits.filter((h) => h.tag.status === 'candidate').length}</div>
        <div className="help">インタビュー別：{[...perIv.entries()].map(([k, v]) => `${k}=${v}`).join('、') || '—'}</div>
        {themes.length > 0 && <div className="help">所属 Theme：{themes.map((t) => t.label).join('、')}</div>}
      </div>

      <div className="section">
        <h3>似たタグ（共起＋ラベルの語の重なり）</h3>
        {sims.length === 0 && <div className="help">まだ手がかりがありません（タグが増えると出ます）</div>}
        <div className="similar">
          {sims.map((s) => { const c = doc.codes.find((x) => x.id === s.code_id)!; return (
            <span key={s.code_id} className="item" onClick={() => store.setUi({ selected_code_id: s.code_id })} title={`共起 ${s.cooccur} / 語の重なり ${s.label_overlap}`}>
              <span className="swatch" style={{ background: c.color, width: 8, height: 8, borderRadius: 2, display: 'inline-block' }} />
              {c.short_id} {c.label} <span className="help">共起{s.cooccur}・語{s.label_overlap}</span>
            </span>
          )})}
        </div>
      </div>

      <div className="section">
        <h3>メモ</h3>
        {memos.map((m) => <div key={m.id} className="utt-memo" style={{ marginBottom: 4 }}>{m.text} <button className="small" onClick={() => store.deleteMemo(m.id)}>削除</button></div>)}
        <button className="small" onClick={() => { const t = prompt('このコードについてのメモ'); if (t?.trim()) store.addMemo('code', code.id, t.trim()) }}>＋メモ</button>
      </div>

      <div className="section">
        <h3>このコードが付いた発話（{hits.length}）</h3>
        {hits.map((h) => (
          <div key={h.tag.id} className="hit" onClick={() => store.setUi({ view: 'transcript', current_interview_id: h.u.interview_id, current_utterance_id: h.u.id, filter: 'full', search: '' })}>
            <div className="meta">{h.iv?.code} ・ {h.u.start_time} ・ {h.u.speaker}{h.tag.status === 'candidate' ? ' ・ 候補' : ''}{h.tag.note ? ' ・ note: ' + h.tag.note : ''}</div>
            <div>{h.tag.span ? <>{h.u.text.slice(0, h.tag.span[0])}<b>{h.u.text.slice(h.tag.span[0], h.tag.span[1])}</b>{h.u.text.slice(h.tag.span[1])}</> : h.u.text}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ThemeList() {
  const { doc } = useStore()
  const counts = useMemo(() => countByCode(doc.tags), [doc.tags])
  return (
    <div>
      <h2 style={{ margin: 0, fontSize: 16 }}>Theme（統合したコードの束）</h2>
      <div className="help" style={{ margin: '4px 0 12px' }}>左でコードを選ぶと詳細。チェックを入れて下の欄から統合。</div>
      {doc.themes.length === 0 && <div className="help">まだ Theme はありません。</div>}
      {doc.themes.map((t) => {
        const total = t.member_code_ids.reduce((a, id) => a + (counts.get(id)?.confirmed ?? 0), 0)
        return (
          <div key={t.id} className="theme-card">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input value={t.label} onChange={(e) => store.updateTheme(t.id, { label: e.target.value })} style={{ fontWeight: 600 }} />
              <span className="help">確定 {total}</span>
              <span style={{ flex: 1 }} />
              <button className="small danger" onClick={() => { if (confirm('統合を解除しますか？（コードは残ります）')) store.deleteTheme(t.id) }}>解除</button>
            </div>
            <input style={{ width: '100%', marginTop: 4 }} placeholder="rationale" value={t.rationale} onChange={(e) => store.updateTheme(t.id, { rationale: e.target.value })} />
            <div className="members">
              {t.member_code_ids.map((id) => { const c = doc.codes.find((x) => x.id === id); return c ? (
                <span key={id} className="chip" style={{ background: c.color }} onClick={() => store.setUi({ selected_code_id: id })}>
                  {c.short_id} {c.label}
                  <span onClick={(e) => { e.stopPropagation(); store.updateTheme(t.id, { member_code_ids: t.member_code_ids.filter((m) => m !== id) }) }} title="外す">✕</span>
                </span>
              ) : null })}
              <select value="" onChange={(e) => { if (e.target.value) store.updateTheme(t.id, { member_code_ids: [...t.member_code_ids, e.target.value] }) }}>
                <option value="">＋コードを足す</option>
                {doc.codes.filter((c) => !t.member_code_ids.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.short_id} {c.label}</option>)}
              </select>
            </div>
          </div>
        )
      })}
    </div>
  )
}
