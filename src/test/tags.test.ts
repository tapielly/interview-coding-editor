import { beforeEach, describe, expect, it } from 'vitest'
import { Store } from '../store'
import { parseVtt } from '../lib/parse'
import { buildCodebook } from '../lib/codebook'
import { TEST_CODES, TEST_VTT } from './helpers'

const vtt = TEST_VTT

describe('タグの付け外し', () => {
  let s: Store
  let ivId: string
  beforeEach(() => {
    s = new Store()
    s.doc = { ...s.doc, codes: buildCodebook(TEST_CODES) }
    ivId = s.addInterview({ code: 'A', name: 'A', date: '', attrs: {}, source_file: 'A.vtt' }, parseVtt(vtt), { Interviewer: { name: '聞き手', role: '聞き手' } })
  })
  it('取り込みで話者マッピングが反映される', () => {
    const utts = s.doc.utterances.filter((u) => u.interview_id === ivId)
    expect(utts).toHaveLength(5)
    expect(utts[0].speaker).toBe('聞き手')
    expect(utts[0].role).toBe('聞き手')
    expect(utts[1].role).toBe('語り手')
  })
  it('付ける・外す・span・候補の承認、Undo/Redo', () => {
    const u = s.doc.utterances[4]
    const c = s.doc.codes.find((x) => x.label.includes('挨拶'))!
    s.toggleTag(u.id, c.id)
    expect(s.doc.tags).toHaveLength(1)
    expect(s.doc.tags[0]).toMatchObject({ utterance_id: u.id, code_id: c.id, origin: 'human', status: 'confirmed', span: null })
    s.toggleTag(u.id, c.id)
    expect(s.doc.tags).toHaveLength(0)
    s.undo()
    expect(s.doc.tags).toHaveLength(1)
    s.redo()
    expect(s.doc.tags).toHaveLength(0)

    const id = s.addTag(u.id, c.id, [0, 6], 'ai', '根拠')
    expect(s.doc.tags[0].status).toBe('candidate')
    s.setTagStatus(id, 'confirmed')
    expect(s.doc.tags[0].status).toBe('confirmed')
    s.updateTag(id, { note: 'メモ' })
    expect(s.doc.tags[0].note).toBe('メモ')
    s.removeTag(id)
    expect(s.doc.tags).toHaveLength(0)
  })
  it('コードを消すとそのタグも消える', () => {
    const u = s.doc.utterances[1]
    const c = s.doc.codes[0]
    s.addTag(u.id, c.id)
    s.deleteCode(c.id)
    expect(s.doc.tags).toHaveLength(0)
    expect(s.doc.codes.find((x) => x.id === c.id)).toBeUndefined()
  })
})
