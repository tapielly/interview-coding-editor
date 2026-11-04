import { describe, expect, it } from 'vitest'
import { adjustSpan } from '../lib/spans'

describe('本文編集に span が追従する', () => {
  it('変更より前の範囲はそのまま', () => {
    expect(adjustSpan([0, 3], 'あいうえお', 'あいうえおかき')).toEqual([0, 3])
  })
  it('変更より後の範囲はずれる', () => {
    expect(adjustSpan([5, 8], 'あいうえおかきくけこ', 'あいうXえおかきくけこ')).toEqual([6, 9])
    expect(adjustSpan([5, 8], 'あいうえおかきくけこ', 'あえおかきくけこ')).toEqual([3, 6])
  })
  it('変更と重なる範囲は伸縮する', () => {
    expect(adjustSpan([2, 6], 'あいうえおかきく', 'あいうXXXおかきく')).toEqual([2, 8])
    expect(adjustSpan([2, 4], 'あいうえおかきく', 'あいかきく')).toBeNull()
  })
})
