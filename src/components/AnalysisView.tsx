import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { groupsOf } from '../types'
import { countByCode } from '../lib/analysis'
import { indexExtracts, themeTree } from '../lib/themes'
import { codeDrag, groupDrop } from '../lib/dragcode'
import { CodeDetail, GroupHead, MergeBox } from './CodebookView'
import { NewTheme, ThemeDetail } from './ThemesView'
import { ThemeMap } from './ThemeMap'
import { Icon } from './Icons'
import '../themes.css'

// コードとテーマを1つの画面で扱う。左に両方の一覧、右に選んだものの詳細か、テーママップ
export function AnalysisView() {
  const { doc, ui } = useStore()
  const counts = useMemo(() => countByCode(doc.tags), [doc.tags])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const tree = useMemo(() => themeTree(doc), [doc.themes])
  const resolve = useMemo(() => indexExtracts(doc), [doc])
  const showTheme = ui.view === 'themes'
  const theme = showTheme ? doc.themes.find((t) => t.id === ui.selected_theme_id) ?? tree[0]?.theme : undefined
  const extracts = useMemo(() => theme && resolve(theme.id, true), [resolve, theme])
  const code = !showTheme ? doc.codes.find((c) => c.id === ui.selected_code_id) ?? null : null
  const rows = useMemo(() => tree.map((row) => { const inc = resolve(row.theme.id).included; return { ...row, extracts: inc.length, interviews: new Set(inc.map((x) => x.interview.id)).size } }), [tree, resolve])
  const sorted = [...doc.codes].sort((a, b) => a.order - b.order)
  const inTheme = useMemo(() => new Set(doc.themes.flatMap((t) => t.member_code_ids)), [doc.themes])

  return (
    <div className="ta analysis">
      <aside>
        <div className="pane-head">
          テーマ
          <span className="spacer" />
          <button className={'small' + (ui.map_open ? ' on' : '')} onClick={() => store.setUi({ map_open: !ui.map_open })} title="テーマ・サブテーマ・コードの関係を図で見る"><Icon name="map" size={15} />テーママップ</button>
        </div>
        <NewTheme />
        {rows.map(({ theme: t, depth, extracts: n, interviews }) => (
          <button key={t.id} className="ta-item" aria-current={!ui.map_open && showTheme && t.id === theme?.id} style={{ paddingLeft: 12 + depth * 16 }} onClick={() => store.setUi({ view: 'themes', selected_theme_id: t.id, map_open: false })}>
            <b>{t.label}</b>
            <span className="help">{t.status === 'theme' ? '● 確定' : '○ 候補'}　コード {t.member_code_ids.length} ・ 抜粋 {n} ・ インタビュー {interviews} 本</span>
          </button>
        ))}
        {rows.length === 0 && <p className="help" style={{ padding: '4px 12px 10px' }}>名前を書いて候補を作るか、下でコードにチェックを入れて束ねます。</p>}

        <div className="pane-head" style={{ borderTop: '1px solid var(--line)' }}>
          コード
          <span className="spacer" />
          <button className="small" onClick={() => { const id = store.addCode({ label: '新しいコード', group: code?.group }); store.setUi({ view: 'codebook', selected_code_id: id, map_open: false }) }}><Icon name="plus" size={15} />追加</button>
        </div>
        {picked.size > 0 && <div className="merge-box"><MergeBox selected={picked} onDone={() => setPicked(new Set())} /></div>}
        {groupsOf(doc).map((g) => {
          const items = sorted.filter((c) => c.group === g)
          return (
            <div key={g} className="group-zone" {...groupDrop(g)}>
              <GroupHead name={g} count={items.length} />
              {items.map((c) => {
                const n = counts.get(c.id)
                return (
                  <div key={c.id} {...codeDrag(c.id)} title="ドラッグすると、別のグループへ移せます" className={'code-item' + (c.parent_id ? ' child' : '') + (!ui.map_open && code?.id === c.id ? ' selected' : '')} onClick={() => store.setUi({ view: 'codebook', selected_code_id: c.id, map_open: false })}>
                    <input type="checkbox" checked={picked.has(c.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => { const s = new Set(picked); e.target.checked ? s.add(c.id) : s.delete(c.id); setPicked(s) }} title="チェックしたコードを束ねて、テーマ候補を作る" />
                    <span className="swatch" style={{ background: c.color }} />
                    <span className="label">{c.label}</span>
                    {!inTheme.has(c.id) && <span className="help" title="まだどのテーマにも入っていません">未</span>}
                    <span className="count">{n?.confirmed ?? 0}{n?.candidate ? <span style={{ color: 'var(--candidate)' }}>({n.candidate})</span> : null}</span>
                  </div>
                )
              })}
            </div>
          )
        })}
        {doc.codes.length === 0 && <p className="help" style={{ padding: '4px 12px' }}>コードはまだありません。書き起こし画面で本文をドラッグして選ぶと作れます。</p>}
        <div style={{ padding: '8px 12px 40px' }}>
          <button className="small" onClick={() => { const n = prompt('新しいグループの名前'); if (n?.trim()) store.addGroup(n) }}>＋グループ</button>
          <p className="help" style={{ marginTop: 8 }}>コードにチェックを入れると、束ねてテーマ候補を作れます。「未」は、まだどのテーマにも入っていないコードです。</p>
        </div>
      </aside>
      {ui.map_open ? <ThemeMap /> : theme && extracts ? <ThemeDetail key={theme.id} doc={doc} theme={theme} extracts={extracts} /> : code ? (
        <section><div className="ta-body"><CodeDetail code={code} /></div></section>
      ) : (
        <section className="ta-body">
          <h3>コードとテーマ</h3>
          <p style={{ marginTop: 8 }}>左でコードかテーマを選ぶと、ここに詳細が出ます。</p>
          <ul style={{ lineHeight: 2 }}>
            <li>コードにチェックを入れて束ねると、テーマ候補になります。</li>
            <li>テーマを選ぶと、定義を書き、集まった抜粋を読み直して見直せます。</li>
            <li>「テーママップ」で、テーマ・サブテーマ・コードの関係を図にできます。</li>
          </ul>
        </section>
      )}
    </div>
  )
}
