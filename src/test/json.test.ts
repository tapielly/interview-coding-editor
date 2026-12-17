import { describe, expect, it } from 'vitest'
import { exportJsonSafe, importJson } from '../lib/json'
import { makeDoc, tag } from './helpers'
import { collectQuotes, quotesToMarkdown } from '../lib/exporters'

describe('JSON の往復', () => {
  it('書き出して読み込むと同じ状態になる（API キーは除く）', () => {
    const d = makeDoc()
    tag(d, d.utterances[0], d.codes[0], 'confirmed', [0, 3])
    d.themes = [{ id: 't', label: 'T', member_code_ids: [d.codes[0].id], rationale: 'r' }]
    d.memos = [{ id: 'm', target: 'utterance', target_id: d.utterances[0].id, text: 'メモ', created_at: '' }]
    d.claims = [{ id: 'x', theme_id: 't', interview_id: d.interviews[0].id, mark: '○' }]
    d.settings.api_key = 'secret'
    d.settings.speaker_map = { X: { name: 'Xさん', role: '語り手' } }
    const json = exportJsonSafe(d)
    expect(json).not.toContain('secret')
    const back = importJson(json)
    // グループの色は読み込み時に固定される。それ以外は同じ
    expect(back).toEqual({ ...d, settings: { ...d.settings, api_key: '', group_colors: back.settings.group_colors } })
    expect(importJson(exportJsonSafe(back))).toEqual(back)
  })
  it('引用集 Markdown に span が太字で出る', () => {
    const d = makeDoc()
    tag(d, d.utterances[0], d.codes[0], 'confirmed', [0, 3])
    const md = quotesToMarkdown('t', collectQuotes(d, [d.codes[0].id]))
    expect(md).toContain('**A の**発話')
    expect(md).toContain('## ' + d.codes[0].label)
  })
})
