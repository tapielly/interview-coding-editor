import { describe, expect, it } from 'vitest'
import { Doc, Theme, ThemeExtract } from '../types'
import { domainSummaryHints, excludedExtracts, extractContext, indexExtracts, journalToMarkdown, premisesToMarkdown,
  themeExtracts, themeReportMarkdown, themeSpread, themeTree } from '../lib/themes'
import { makeDoc, tag } from './helpers'

function setup() {
  const d = makeDoc()
  const theme: Theme = { id: 'a', label: '項目', member_code_ids: [d.codes[0].id], rationale: '' }
  d.themes.push(theme)
  return d
}

function override(d: Doc, tag_id: string, patch: Partial<ThemeExtract>) {
  d.theme_extracts.push({ id: 'a:' + tag_id, theme_id: 'a', tag_id, role: '', note: '', include: null, ...patch })
}

describe('テーマの抜粋', () => {
  it('コード経由と個別追加を並べ、個別除外と却下を区別する', () => {
    const d = setup()
    const [a, b] = d.codes
    const late = tag(d, d.utterances[5], a, 'candidate')
    const removed = tag(d, d.utterances[0], a)
    const added = tag(d, d.utterances[2], b)
    const first = tag(d, d.utterances[1], a)
    const other = tag(d, d.utterances[1], b)
    tag(d, d.utterances[3], b, 'candidate')
    override(d, removed.id, { include: false })
    override(d, added.id, { include: true, note: '個別' })
    override(d, tag(d, d.utterances[0], a, 'rejected').id, { include: true })
    expect(themeExtracts(d, 'a')).toMatchObject([
      { tag: first, via: 'code', include: null }, { tag: added, via: 'added', note: '個別' }, { tag: late, via: 'code' },
    ])
    expect(excludedExtracts(d, 'a').map(x => x.tag)).toEqual([removed])
    expect(indexExtracts(d)('a', true).available.map(x => x.tag)).toEqual([removed, other])
    d.themes[0].member_code_ids = []
    expect(themeExtracts(d, 'a').map(x => x.tag)).toEqual([added])
  })

  it('支持に未設定を含め、緊張とは別に人数と件数を数える', () => {
    const d = setup()
    const ids = [0, 1, 5, 2, 3].map(i => tag(d, d.utterances[i], d.codes[0]).id)
    override(d, ids[0], { role: 'support' })
    for (const id of ids.slice(3)) override(d, id, { role: 'tension' })
    expect(themeSpread(d, 'a')).toEqual({ support: { interviews: 2, count: 3 }, tension: { interviews: 1, count: 2 } })
  })

  it('前後の発話は非表示の印を保ちインタビューをまたがない', () => {
    const d = setup()
    d.utterances[3].hidden = true
    const rows = extractContext(d, d.utterances[4].id, 2, 2)
    expect(rows.map(u => u.index)).toEqual([2, 3, 4])
    expect(rows[1].hidden).toBe(true)
  })
})

it('親子順に並べ、循環・自己参照があっても各テーマを一度だけ返す', () => {
  const d = setup()
  const a = d.themes[0]
  d.themes.push({ ...a, id: 'b', parent_id: 'a' }, { ...a, id: 'c', parent_id: 'c' })
  expect(themeTree(d).map(r => r.depth)).toEqual([0, 1, 0])
  a.parent_id = 'b'
  expect(themeTree(d).map(r => r.theme.id).sort()).toEqual(['a', 'b', 'c'])
})

it('領域要約、質問との重なり、空の中心概念を問いの形で示す', () => {
  const t = setup().themes[0]
  const hints = domainSummaryHints({ ...t, label: '項目の種類' }, { interview_questions: '別の行\n項目の種類は？' })
  expect(hints).toHaveLength(3)
  expect(hints.every(h => h.endsWith('？'))).toBe(true)
  expect(domainSummaryHints({ ...t, concept: '記入済み' }, {})).toHaveLength(1)
  expect(domainSummaryHints({ ...t, label: '二つの項目がつながる', concept: '記入済み' }, {})).toEqual([])
})

it('レポートでは★と支持を優先し、緊張やメモを別に残す', () => {
  const d = setup()
  const tags = d.utterances.map((u, i) => {
    u.text = '抜粋' + i
    return tag(d, u, d.codes[0], 'confirmed', i === 8 ? [0, 2] : null)
  })
  d.utterances[7].starred = true
  override(d, tags[8].id, { role: 'support' })
  override(d, tags[9].id, { role: 'tension', note: '別の視点' })
  d.memos.push({ id: 'm', target: 'theme', target_id: 'a', text: '記録', kind: 'alt', created_at: '' })
  const report = themeReportMarkdown(d)
  expect(report).toContain('★K・00:00:02・X')
  expect(report).toContain('**抜粋**8')
  expect(report).not.toContain('抜粋3')
  expect(report).toMatch(/緊張・反例[\s\S]*抜粋9[\s\S]*別の視点/)
  expect(report).toContain('別の読み：記録')
})

it('方法の下書きに前提と日誌・自動記録を含める', () => {
  const d = setup()
  d.premises.rq = '問いの本文'
  d.journal.push({ id: '1', created_at: '2026-01-02', kind: 'journal', text: '記入' },
    { id: '2', created_at: '2026-01-01', kind: 'log', text: '変更' })
  expect(premisesToMarkdown(d)).toContain('問いの本文')
  expect(journalToMarkdown(d)).toMatch(/自動記録[\s\S]*変更[\s\S]*記入/)
})
