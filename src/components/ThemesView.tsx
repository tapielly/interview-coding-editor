import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { Doc, ExtractRole, MemoKind, Theme } from '../types'
import { countByCode } from '../lib/analysis'
import { domainSummaryHints, Extract, extractLines, extractSpread, indexExtracts, memoKinds, themeTree } from '../lib/themes'
import { BlurField } from './JournalView'
import '../themes.css'

const fields = [
  ['label', '名前'], ['concept', '中心となる概念（1文）'], ['definition', '定義（2文ほど）'],
  ['includes', '何であるか'], ['excludes', '何でないか'], ['rq_contribution', 'RQ への貢献'],
] as const
const roles = [['support', '支持'], ['tension', '緊張・反例'], ['', '未設定']] as const
const questions = [
  'このテーマは何を意味するか', '根底にある前提は何か', 'このテーマの含意は何か',
  'どんな条件がこれを生んだと考えられるか', 'なぜ人々はこのことを他の仕方ではなくこの仕方で語るのか',
  'テーマ全体はこの話題についてどんな話を明らかにするか',
]

function NewTheme() {
  const [name, setName] = useState('')
  return <form className="ta-row ta-new" onSubmit={e => {
    e.preventDefault()
    if (!name.trim()) return
    store.setUi({ selected_theme_id: store.addTheme(name.trim(), []) })
    setName('')
  }}>
    <input aria-label="テーマ候補の名前" placeholder="候補の名前" value={name} onChange={e => setName(e.target.value)} />
    <button className="small primary" disabled={!name.trim()}>＋テーマ候補</button>
  </form>
}

export function ThemesView() {
  const { doc, ui } = useStore()
  const tree = useMemo(() => themeTree(doc), [doc.themes])
  const theme = doc.themes.find(t => t.id === ui.selected_theme_id) ?? tree[0]?.theme
  const resolve = useMemo(() => indexExtracts(doc), [doc])
  const extracts = useMemo(() => theme && resolve(theme.id, true), [resolve, theme])
  const rows = useMemo(() => tree.map(row => {
    const data = row.theme === theme && extracts ? extracts : resolve(row.theme.id)
    return { ...row, spread: extractSpread(data.included) }
  }), [tree, resolve, theme, extracts])
  return <div className="ta themes-view">
    <aside>
      <div className="pane-head">テーマ</div>
      <NewTheme />
      {rows.map(({ theme: t, depth, spread: { support } }) =>
        <button key={t.id} className="ta-item" aria-current={t.id === theme?.id}
          style={{ paddingLeft: 12 + depth * 16 }} onClick={() => store.setUi({ selected_theme_id: t.id })}>
          <b>{t.label}</b>
          <span className="help">{t.status === 'theme' ? '● 確定' : '○ 候補'}　支持 {support.interviews}人・{support.count}件</span>
        </button>)}
      {rows.length > 0 && <p className="help ta-body">支持には未設定も含みます。人数はインタビューの本数です。</p>}
    </aside>
    {theme && extracts ? <ThemeDetail key={theme.id} doc={doc} theme={theme} extracts={extracts} /> :
      <section className="ta-body">
        <h3>コードからテーマを作る</h3>
        <p>コードブックでコードを選んでテーマ候補を作れます。左の名前欄から空の候補を作り、後でコードや抜粋を足してもかまいません。</p>
        <button onClick={() => store.setUi({ view: 'codebook' })}>コードブックへ</button>
      </section>}
  </div>
}

type Props = { theme: Theme; doc: Doc }
type Extracts = ReturnType<ReturnType<typeof indexExtracts>>

function ThemeDetail({ doc, theme, extracts }: Props & { extracts: Extracts }) {
  const [deleting, setDeleting] = useState(false)
  const update = (patch: Partial<Theme>) => store.updateTheme(theme.id, patch)
  const counts = countByCode(doc.tags)
  const members = theme.member_code_ids
  const descendants = new Set([theme.id])
  for (const row of themeTree(doc)) {
    if (row.parentId && descendants.has(row.parentId)) descendants.add(row.theme.id)
  }
  return <section>
    <div className="ta-body">
      {doc.premises.rq && <p className="help utt-text">RQ　{doc.premises.rq}</p>}
      <div className="theme-card">
        <b>テーマの定義</b>
        <div className="ta-grid">
          {fields.map(([key, label]) => <label className="ta-field" key={key}>
            {label}
            <BlurField label={label} rows={key === 'label' ? 1 : 2} required={key === 'label'}
              value={theme[key]} save={v => update({ [key]: v })} />
            {key === 'label' && domainSummaryHints(theme, doc.premises).map(q => <span key={q} className="help">{q}</span>)}
          </label>)}
        </div>
        <div className="ta-row">
          <label>親テーマ <select value={theme.parent_id ?? ''} onChange={e => update({ parent_id: e.target.value || null })}>
            <option value="">なし</option>
            {doc.themes.filter(t => !descendants.has(t.id)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select></label>
          <label>状態 <select value={theme.status ?? 'candidate'} onChange={e => update({ status: e.target.value as Theme['status'] })}>
            <option value="candidate">候補</option><option value="theme">テーマ</option>
          </select></label>
        </div>
      </div>
      <div className="section">
        <h3>構成コード</h3>
        <div className="ta-row">
          {doc.codes.filter(c => members.includes(c.id)).map(c =>
            <button className="chip" key={c.id} style={{ background: c.color }} title={c.label + 'を外す'}
              onClick={() => update({ member_code_ids: members.filter(id => id !== c.id) })}>
              <span className="label">{c.short_id} {c.label}</span> 確定 {counts.get(c.id)?.confirmed ?? 0}　×
            </button>)}
          <select aria-label="コードを足す" value="" onChange={e => update({ member_code_ids: [...members, e.target.value] })}>
            <option value="" disabled>＋コードを足す</option>
            {doc.codes.filter(c => !members.includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.short_id} {c.label}（確定 {counts.get(c.id)?.confirmed ?? 0}）</option>)}
          </select>
        </div>
        <BlurField label="なぜこれらを束ねるのか" rows={1} value={theme.rationale} save={rationale => update({ rationale })} />
      </div>
      <Review theme={theme} doc={doc} extracts={extracts} />
      <AddExtract theme={theme} available={extracts.available} />
      <Memos theme={theme} doc={doc} />
      <details className="section">
        <summary>終盤の問い</summary>
        <ul>{questions.map(q => <li key={q}>{q}</li>)}</ul>
      </details>
      <div className="section ta-row">
        {deleting ? <>
          「{theme.label}」の定義・抜粋の設定・解釈メモ・主張の記録も削除します。コードとタグは残ります。
          <button onClick={() => setDeleting(false)}>キャンセル</button>
          <button className="danger" onClick={() => {
            store.deleteTheme(theme.id)
            store.setUi({ selected_theme_id: store.doc.themes[0]?.id ?? null })
          }}>削除する</button>
        </> : <button className="danger small" onClick={() => setDeleting(true)}>テーマを削除</button>}
      </div>
    </div>
  </section>
}

function Review({ doc, theme, extracts: { included, excluded } }: Props & { extracts: Extracts }) {
  const [role, setRole] = useState('all')
  const [iv, setIv] = useState('')
  const filtered = included.filter(x => (!iv || x.interview.id === iv) && (role === 'all' || x.role === role))
  const { support, tension } = extractSpread(included)
  return <div className="section">
    <h3>見直し（レベル1）</h3>
    <div className="help">支持（未設定を含む）{support.interviews}人・{support.count}件　緊張・反例 {tension.interviews}人・{tension.count}件</div>
    <div className="ta-row">
      <select aria-label="役割で絞り込む" value={role} onChange={e => setRole(e.target.value)}>
        <option value="all">すべて</option>
        {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="インタビューで絞り込む" value={iv} onChange={e => setIv(e.target.value)}>
        <option value="">全インタビュー</option>
        {doc.interviews.map(i => <option key={i.id} value={i.id}>{i.code}</option>)}
      </select>
      <span className="help">{filtered.length} 件</span>
    </div>
    {filtered.map(x => <ReviewItem key={x.tag.id} doc={doc} theme={theme} item={x} />)}
    <details>
      <summary>外した抜粋（{excluded.length} 件）</summary>
      {excluded.map(x => <article key={x.tag.id}>
        <Passage item={x} />
        <button className="small" onClick={() => store.setThemeExtract(theme.id, x.tag.id, { include: x.via === 'code' ? null : true })}>戻す</button>
      </article>)}
    </details>
  </div>
}

function Passage({ item, context = 0 }: { item: Extract; context?: number; doc?: Doc }) {
  const { utterance: u, tag, interview, code } = item
  // 複数の発話にまたがる抜粋は全部の発話を並べ、その前後に文脈を足す
  const rows = extractLines(store.doc, tag, context)
  const many = rows.length > 1
  return <>
    <div className="ta-row help">
      {u.starred && '★'} {interview.code} ・ {u.start_time} ・ {u.speaker}
      <span className="chip" style={{ background: code.color }}>{code.short_id} {code.label}</span>
      {tag.status === 'candidate' && '候補タグ'}
      {item.include === true && '個別追加'}
    </div>
    {rows.map(({ u: line, member, span }) => <div key={line.id} className={'utt-text ' + (line.role === '聞き手' ? 'ta-interviewer ' : '') +
      (!member ? 'ta-context' : context ? 'ta-focus' : '')}>
      {line.hidden && '〔非表示〕'}{many && <b>{line.speaker}　</b>}
      {member && span ? <>{line.text.slice(0, span[0])}<mark>{line.text.slice(...span)}</mark>{line.text.slice(span[1])}</> : line.text}
    </div>)}
  </>
}

function ReviewItem({ doc, theme, item }: Props & { item: Extract }) {
  const [context, setContext] = useState(0)
  const { tag, utterance: u } = item
  const remove = () => store.setThemeExtract(theme.id, tag.id, { include: false })
  return <article>
    <Passage item={item} doc={doc} context={context} />
    <div className="ta-row">
      <button className="small" onClick={() => setContext(context + 2)}>前後を見る（＋2）</button>
      {context > 0 && <button className="small" onClick={() => setContext(0)}>閉じる</button>}
      <button className="small" onClick={() => store.setUi({ view: 'transcript', current_interview_id: u.interview_id,
        current_utterance_id: u.id, filter: 'full', search: '' })}>書き起こしで開く</button>
      <select aria-label="抜粋の役割" value={item.role} onChange={e => store.setThemeExtract(theme.id, tag.id, { role: e.target.value as ExtractRole })}>
        {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="別のテーマへ移す" value="" disabled={doc.themes.length < 2} onChange={e => {
        store.setThemeExtract(e.target.value, tag.id, { include: true })
        remove()
      }}>
        <option disabled value="">別のテーマへ移す</option>
        {doc.themes.filter(t => t.id !== theme.id).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <button className="small" onClick={remove}>このテーマから外す</button>
    </div>
    <BlurField label="このテーマでの抜粋メモ" value={item.note} rows={item.note.includes('\n') ? 3 : 1}
      save={note => store.setThemeExtract(theme.id, tag.id, { note })} />
  </article>
}

function AddExtract({ theme, available }: { theme: Theme; available: Extract[] }) {
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const matches = q ? available.filter(x => [x.utterance.text, x.code.label, x.code.short_id, x.interview.code]
    .some(s => s.toLowerCase().includes(q))) : []
  return <div className="section">
    <h3>抜粋を個別に足す</h3>
    <input type="search" placeholder="本文・コード・インタビューコードで確定タグを検索" value={search} onChange={e => setSearch(e.target.value)} />
    {q && <div className="help">{matches.length} 件</div>}
    {matches.map(x => <article key={x.tag.id}>
      <Passage item={x} />
      <button className="small" onClick={() => store.setThemeExtract(theme.id, x.tag.id, { include: true })}>＋このテーマに足す</button>
    </article>)}
  </div>
}

function Memos({ doc, theme }: Props) {
  const [kind, setKind] = useState<MemoKind>('reading')
  const [text, setText] = useState('')
  const memos = doc.memos.filter(m => m.target === 'theme' && m.target_id === theme.id)
  return <div className="section">
    <h3>解釈メモ</h3>
    <textarea aria-label="新しい解釈メモ" placeholder="ここに解釈を記入" value={text} onChange={e => setText(e.target.value)} />
    <div className="ta-row">
      <select aria-label="メモの種類" value={kind} onChange={e => setKind(e.target.value as MemoKind)}>
        {memoKinds.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
      <button className="small primary" disabled={!text.trim()} onClick={() => {
        store.addMemo('theme', theme.id, text.trim(), kind)
        setText('')
      }}>＋メモ</button>
    </div>
    {memoKinds.map(([key, label]) => {
      const group = memos.filter(m => (m.kind ?? '') === key)
      return group.length > 0 && <div key={key}>
        <b>{label}</b>
        {group.map(m => <div className="ta-entry" key={m.id}>
          <BlurField label={label} value={m.text} required save={v => store.updateMemo(m.id, v)} />
          <button className="small" onClick={() => store.deleteMemo(m.id)}>削除</button>
        </div>)}
      </div>
    })}
  </div>
}
