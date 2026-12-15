import { describe, expect, it } from 'vitest'
import { Store } from '../store'
import { buildCodebook } from '../lib/codebook'
import { parseVtt } from '../lib/parse'
import { countByCode, extractText, buildMatrix, codeRows } from '../lib/analysis'
import { collectQuotes } from '../lib/exporters'
import { exportJson, importJson } from '../lib/json'
import { TEST_CODES, TEST_VTT } from './helpers'

function setup() {
  const s = new Store()
  s.doc = { ...s.doc, codes: buildCodebook(TEST_CODES) }
  const id = s.addInterview({ code: 'A', name: 'A', date: '', attrs: {}, source_file: 'A.vtt', source_mtime: 1 }, parseVtt(TEST_VTT), {})
  return { s, id }
}

describe('複数の発話にまたがる抜粋', () => {
  it('同じ group_id のタグは1件として数え、本文はつないで書き出す', () => {
    const { s, id } = setup()
    const utts = s.doc.utterances.filter((u) => u.interview_id === id)
    const c = s.doc.codes[0]
    s.addTag(utts[1].id, c.id, [5, utts[1].text.length], 'human', '', 'g1')
    s.addTag(utts[2].id, c.id, null, 'human', '', 'g1')
    expect(s.doc.tags).toHaveLength(2)
    expect(countByCode(s.doc.tags).get(c.id)?.confirmed).toBe(1)
    expect(buildMatrix(s.doc, codeRows(s.doc.codes)).get(c.id)?.get(id)?.confirmed).toBe(1)
    expect(extractText(s.doc, s.doc.tags[0]).text).toBe(utts[1].text.slice(5) + ' ' + utts[2].text)
    const q = collectQuotes(s.doc, [c.id])
    expect(q).toHaveLength(1)
    expect(q[0].group_text).toContain(utts[2].text)
  })
})

describe('書き起こしの取り込み直し', () => {
  it('本文が直されてもタグは残り、範囲は追従する', () => {
    const { s, id } = setup()
    const utts = s.doc.utterances.filter((u) => u.interview_id === id)
    const c = s.doc.codes[0]
    const target = utts[4]
    const at = target.text.indexOf('声')
    s.addTag(target.id, c.id, [at, at + 1])
    const raws = parseVtt(TEST_VTT.replace('名札を見て', 'まず名札を見て').replace('最初は緊張しました。', '')).filter((r) => r.text)
    const stat = s.resyncInterview(id, raws, 5)
    expect(stat.changed).toBe(1)
    expect(stat.removed).toBe(1)
    const after = s.doc.utterances.find((u) => u.id === target.id)!
    expect(after.text.startsWith('まず名札')).toBe(true)
    const span = s.doc.tags[0].span!
    expect(after.text.slice(span[0], span[1])).toBe('声')
    expect(s.doc.interviews[0].source_mtime).toBe(5)
  })
  it('消えた発話でもタグがあれば残す', () => {
    const { s, id } = setup()
    const utts = s.doc.utterances.filter((u) => u.interview_id === id)
    s.addTag(utts[2].id, s.doc.codes[0].id)
    const raws = parseVtt(TEST_VTT).filter((r) => r.text !== utts[2].text)
    const stat = s.resyncInterview(id, raws)
    expect(stat.kept).toBe(1)
    expect(s.doc.utterances.some((u) => u.id === utts[2].id)).toBe(true)
    expect(s.doc.tags).toHaveLength(1)
  })
})

describe('聞き手の判定・グループ・変更履歴・JSON', () => {
  it('interviewer_pattern に合う話者は聞き手になる', () => {
    const s = new Store()
    s.updateSettings({ interviewer_pattern: 'Inter' })
    s.addInterview({ code: 'A', name: 'A', date: '', attrs: {}, source_file: 'A.vtt' }, parseVtt(TEST_VTT), {})
    expect(s.doc.utterances[0].role).toBe('聞き手')
    expect(s.doc.utterances[1].role).toBe('語り手')
  })
  it('コードの作成・改名・統合が日誌に残り、グループは自由に変えられる', () => {
    const s = new Store()
    const a = s.addCode({ label: 'あ', group: '入口' })
    const b = s.addCode({ label: 'い', group: '入口' })
    expect(s.doc.settings.groups).toContain('入口')
    s.updateCode(a, { label: 'ああ' })
    s.renameGroup('入口', '出会い')
    expect(s.doc.codes.every((c) => c.group === '出会い')).toBe(true)
    s.addInterview({ code: 'A', name: 'A', date: '', attrs: {}, source_file: 'A.vtt' }, parseVtt(TEST_VTT), {})
    s.addTag(s.doc.utterances[0].id, a)
    s.mergeCodes(a, b)
    expect(s.doc.codes).toHaveLength(1)
    expect(s.doc.tags[0].code_id).toBe(b)
    const logs = s.doc.journal.filter((j) => j.kind === 'log').map((j) => j.action)
    expect(logs).toEqual(expect.arrayContaining(['create', 'rename', 'merge']))
  })
  it('新しい項目も JSON の往復で失われない', () => {
    const s = new Store()
    const t = s.addTheme('テーマ', [], '', { concept: '中心' })
    s.setPremise('rq', '問い')
    s.addJournal('気づき')
    s.setThemeExtract(t, 'tag_x', { role: 'tension', note: 'n' })
    const back = importJson(exportJson(s.doc))
    expect(back.themes[0].concept).toBe('中心')
    expect(back.premises.rq).toBe('問い')
    expect(back.journal.some((j) => j.text === '気づき')).toBe(true)
    expect(back.theme_extracts[0].role).toBe('tension')
  })
})
