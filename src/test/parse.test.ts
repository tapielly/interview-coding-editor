import { describe, expect, it } from 'vitest'
import { TEST_BRACKET, TEST_VTT } from './helpers'
import { detectFormat, groupConsecutive, parseBracket, parseVtt, parseTranscript } from '../lib/parse'

const vtt = TEST_VTT
const bracket = TEST_BRACKET

describe('取り込み（VTT→発話）', () => {
  it('WebVTT を発話に分解する', () => {
    expect(detectFormat(vtt)).toBe('vtt')
    const u = parseVtt(vtt)
    expect(u).toHaveLength(5)
    expect(u[0]).toEqual({ start_time: '00:00:01', speaker: 'Interviewer', text: '今日はよろしくお願いします。まず、普段の様子を教えてください。' })
    expect(u[1].speaker).toBe('A')
    expect(u[4].start_time).toBe('00:00:31')
  })
  it('[hh:mm:ss] 話者: 本文 形式を分解する', () => {
    expect(detectFormat(bracket)).toBe('bracket')
    const u = parseBracket(bracket)
    expect(u).toHaveLength(5)
    expect(u[1]).toMatchObject({ start_time: '00:00:10', speaker: 'K' })
    expect(u[4].text).toContain('研究の話に転換')
  })
  it('複数行の本文と mm:ss 形式の時刻を扱う', () => {
    const u = parseTranscript('[01:02] X: 一行目\n二行目\n[1:02:03] Y: 次')
    expect(u[0].text).toBe('一行目\n二行目')
    expect(u[0].start_time).toBe('00:01:02')
    expect(u[1].start_time).toBe('01:02:03')
  })
  it('同じ話者の連続発話を結合できる', () => {
    const g = groupConsecutive(parseVtt(vtt))
    expect(g.map((x) => x.length)).toEqual([1, 2, 1, 1])
  })
})
