import { describe, expect, it } from 'vitest'
import { buildMatrix, codeRows, mergeIntoTheme, similarCodes, themeRows, unmergeTheme } from '../lib/analysis'
import { makeDoc, tag } from './helpers'

describe('統合（Theme）とマトリクス集計', () => {
  it('2つのコードを Theme に統合すると束ねた数が出る', () => {
    let d = makeDoc()
    const [A, K] = d.interviews
    const uA = d.utterances.filter((u) => u.interview_id === A.id)
    const uK = d.utterances.filter((u) => u.interview_id === K.id)
    const c1 = d.codes[0], c2 = d.codes[1], c3 = d.codes[2]
    tag(d, uA[0], c1); tag(d, uA[1], c1); tag(d, uA[1], c2)
    tag(d, uK[0], c2); tag(d, uK[2], c3); tag(d, uK[3], c1, 'candidate'); tag(d, uK[4], c1, 'rejected')

    const m = buildMatrix(d, codeRows(d.codes))
    expect(m.get(c1.id)!.get(A.id)).toMatchObject({ confirmed: 2, candidate: 0 })
    expect(m.get(c1.id)!.get(K.id)).toMatchObject({ confirmed: 0, candidate: 1 })
    expect(m.get(c2.id)!.get(A.id)!.confirmed).toBe(1)
    expect(m.get(c2.id)!.get(K.id)!.confirmed).toBe(1)
    expect(m.get(c3.id)!.get(A.id)).toBeUndefined()

    d = mergeIntoTheme(d, { id: 'th1', label: 'テーマ', member_code_ids: [c1.id, c2.id], rationale: '' })
    expect(d.codes).toHaveLength(makeDoc().codes.length) // 元のコードは残る
    const tm = buildMatrix(d, themeRows(d.themes))
    expect(tm.get('th1')!.get(A.id)).toMatchObject({ confirmed: 3, candidate: 0 })
    expect(tm.get('th1')!.get(K.id)).toMatchObject({ confirmed: 1, candidate: 1 })

    d = unmergeTheme(d, 'th1')
    expect(d.themes).toHaveLength(0)
  })
  it('似たタグ：共起上位が出る', () => {
    const d = makeDoc()
    const u = d.utterances
    const c1 = d.codes[0], c2 = d.codes[1], c3 = d.codes[2]
    tag(d, u[0], c1); tag(d, u[0], c2)
    tag(d, u[1], c1); tag(d, u[1], c2)
    tag(d, u[2], c1); tag(d, u[2], c3)
    const sims = similarCodes(d, c1)
    expect(sims[0].code_id).toBe(c2.id)
    expect(sims[0].cooccur).toBe(2)
    expect(sims.find((s) => s.code_id === c3.id)?.cooccur).toBe(1)
  })
})
