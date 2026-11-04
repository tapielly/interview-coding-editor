import { Code, Doc, Interview, Tag, Utterance, emptyDoc, newId } from '../types'
import { CodebookEntry, buildCodebook } from '../lib/codebook'

export const TEST_CODES: CodebookEntry[] = [
  ['学習', 'L1', '新しい知識を得た'],
  ['学習', 'L1', '既に知っていた'],
  ['接触', 'C1', '挨拶のきっかけ'],
  ['接触', 'C2', '話しかける不安'],
  ['着手', 'S1', '時間がない'],
  ['その他', 'X1', 'その他'],
]

export const TEST_VTT = `WEBVTT

1
00:00:01.000 --> 00:00:05.000
Interviewer: 今日はよろしくお願いします。まず、普段の様子を教えてください。

2
00:00:06.000 --> 00:00:15.000
A: よろしくお願いします。だいたい年に二回くらいです。

3
00:00:16.000 --> 00:00:21.000
A: 最初は緊張しました。

4
00:00:22.000 --> 00:00:30.000
Interviewer: 挨拶のきっかけはありましたか。

5
00:00:31.000 --> 00:00:40.000
A: 名札を見て声をかけました。
`

export const TEST_BRACKET = `[00:00:02] 聞き手: 新しい知識を得た場面はありましたか。
[00:00:10] K: ありました。話を聞いてすぐ役に立ちました。
[00:00:30] K: でも時間がなくて、全部はできませんでした。
[00:00:45] 聞き手: 二回目はどうでしたか。
[00:00:50] K: 二回目は同じ人と会えて、研究の話に転換できました。
`

export function makeDoc(): Doc {
  const d = emptyDoc()
  d.codes = buildCodebook(TEST_CODES)
  const ivs: Interview[] = ['A', 'K'].map((code) => ({ id: newId('iv'), code, name: code + 'さん', date: '2026-10-01', attrs: {}, source_file: code + '.vtt', created_at: '' }))
  d.interviews = ivs
  const utts: Utterance[] = []
  for (const iv of ivs) for (let i = 0; i < 5; i++) utts.push({ id: newId('u'), interview_id: iv.id, index: i, start_time: `00:00:0${i}`, speaker_raw: 'X', speaker: 'X', role: '語り手', text: `${iv.code} の発話 ${i} です。挨拶の話。`, starred: false, hidden: false })
  d.utterances = utts
  return d
}

export function tag(d: Doc, u: Utterance, c: Code, status: Tag['status'] = 'confirmed', span: [number, number] | null = null): Tag {
  const t: Tag = { id: newId('tag'), utterance_id: u.id, code_id: c.id, span, note: '', origin: status === 'candidate' ? 'ai' : 'human', status, created_at: '' }
  d.tags = [...d.tags, t]
  return t
}
