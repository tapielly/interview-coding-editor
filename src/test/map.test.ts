import { describe, expect, it } from 'vitest'
import { Store } from '../store'
import { buildMap, wrap } from '../lib/map'
import { groupColor } from '../types'
import { exportJson, importJson } from '../lib/json'

describe('テーママップ', () => {
  it('テーマ・サブテーマ・コードと、どこにも入っていないコードを図にする', () => {
    const s = new Store()
    const a = s.addCode({ label: 'あ' }), b = s.addCode({ label: 'い' }), c = s.addCode({ label: 'う' })
    const t1 = s.addTheme('親', [a])
    const t2 = s.addTheme('子', [b], '', { parent_id: t1 })
    const m = buildMap(s.doc)
    expect(m.nodes.find((n) => n.id === t1)?.kind).toBe('theme')
    expect(m.nodes.find((n) => n.id === t2)?.kind).toBe('sub')
    expect(m.nodes.filter((n) => n.kind === 'code')).toHaveLength(3)
    expect(m.edges.map((e) => e.kind).sort()).toEqual(['code', 'code', 'sub'])
    expect(m.trayY).toBeDefined() // 「う」はどのテーマにも入っていない
    expect(m.nodes.find((n) => n.id === c)!.y).toBeGreaterThan(m.trayY!)
  })
  it('動かした位置・関係線・保存した版は JSON の往復で残り、コードを隠せる', () => {
    const s = new Store()
    const a = s.addCode({ label: 'あ' })
    const t1 = s.addTheme('一', [a]), t2 = s.addTheme('二', [])
    s.updateMap((m) => ({ ...m, pos: { [t1]: { x: 500, y: 400 } }, links: [{ id: 'l1', a: t1, b: t2, label: '対立する' }] }))
    s.updateMap((m) => ({ ...m, snapshots: [{ id: 's1', name: '初期', created_at: '2026-01-01T00:00:00Z', data: buildMap(s.doc) }] }), 'テーママップを保存「初期」')
    const back = importJson(exportJson(s.doc))
    const m = buildMap(back)
    expect(m.nodes.find((n) => n.id === t1)).toMatchObject({ x: 500, y: 400 })
    expect(m.edges.find((e) => e.kind === 'link')?.label).toBe('対立する')
    expect(back.settings.map?.snapshots[0].data.nodes.length).toBe(3)
    expect(back.journal.some((j) => j.text.includes('テーママップを保存'))).toBe(true)
    s.updateMap((x) => ({ ...x, show_codes: false }))
    expect(buildMap(s.doc).nodes.some((n) => n.kind === 'code')).toBe(false)
    // テーマを消すと、その線も図から消える
    s.deleteTheme(t2)
    expect(buildMap(s.doc).edges.some((e) => e.kind === 'link')).toBe(false)
  })
  it('長い名前は折り返して省略する', () => {
    expect(wrap('あいうえおかきくけこさしすせそ', 5, 2)).toEqual(['あいうえお', 'かきくけ…'])
  })
})

describe('Undo のまとめ', () => {
  it('履歴が上限に達していても、まとめた操作は1回で戻る', () => {
    const s = new Store()
    const code = s.addCode({ label: 'c', group: 'g' })
    for (let i = 0; i < 205; i++) s.updateCode(code, { description: 'd' + i })
    const before = s.doc
    s.batch(() => { s.updateCode(code, { description: 'x' }); s.updateCode(code, { description: 'y' }); s.updateCode(code, { description: 'z' }) })
    s.undo()
    expect(s.doc.codes[0].description).toBe(before.codes[0].description)
    s.undo()
    expect(s.doc.codes[0].description).toBe('d203')
  })
  it('同じキーを別のコードに割り当てると、前のコードからは外れる', () => {
    const s = new Store()
    const a = s.addCode({ label: 'a', group: 'g' }), b = s.addCode({ label: 'b', group: 'g' })
    s.updateCode(a, { shortcut: '1' }); s.updateCode(b, { shortcut: '1' })
    expect(s.doc.codes.map((c) => c.shortcut)).toEqual([null, '1'])
  })
})

describe('語り手の区分', () => {
  it('区分の名前を書き換えると、付けてある区分も新しい名前になる', () => {
    const s = new Store()
    s.apply((d) => ({ ...d, interviews: [{ id: 'i1', code: 'A', name: 'A', date: '', attrs: {}, source_file: '', created_at: '', category: 'ビギナー' }] }))
    s.setCategories(['初参加', 'ベテラン'])
    expect(s.doc.interviews[0].category).toBe('初参加')
    expect(importJson(exportJson(s.doc)).interviews[0].category).toBe('初参加')
    expect(importJson(exportJson(s.doc)).settings.categories).toEqual(['初参加', 'ベテラン'])
  })
})

describe('このツールの中だけの本文の編集', () => {
  const setup = () => {
    const s = new Store()
    const id = s.addInterview({ code: 'A', name: 'A', date: '', source_file: 'a.vtt' } as never, [
      { start_time: '00:00:01', speaker: 'X', text: 'あいうえお。かきくけこ。' },
      { start_time: '00:00:05', speaker: 'X', text: 'さしすせそ' },
      { start_time: '00:00:09', speaker: 'Y', text: 'たちつてと' },
    ], {})
    return { s, id, us: () => s.doc.utterances.filter((u) => u.interview_id === id).sort((a, b) => a.index - b.index) }
  }
  it('直した文は、元の文を覚えたまま、取り込み直しても保たれる', () => {
    const { s, id, us } = setup()
    s.updateUtteranceText(us()[1].id, 'さしすせそ（直した）')
    expect(us()[1].source_text).toBe('さしすせそ')
    s.resyncInterview(id, [
      { start_time: '00:00:01', speaker: 'X', text: 'あいうえお。かきくけこ。' },
      { start_time: '00:00:05', speaker: 'X', text: 'さしすせそ' },
      { start_time: '00:00:09', speaker: 'Y', text: 'たちつてと' },
    ])
    expect(us()[1].text).toBe('さしすせそ（直した）')
    s.revertUtteranceText(us()[1].id)
    expect(us()[1].text).toBe('さしすせそ')
    expect(us()[1].source_text).toBeUndefined()
  })
  it('ブロックをつなげる・分ける・文の途中で分ける', () => {
    const { s, id, us } = setup()
    expect(s.displayBlocks(id).map((b) => b.length)).toEqual([2, 1])
    s.setJoin(us()[2].id, 'merge')
    expect(s.displayBlocks(id).map((b) => b.length)).toEqual([3])
    s.setJoin(us()[1].id, 'break')
    expect(s.displayBlocks(id).map((b) => b.length)).toEqual([1, 2])
    s.addTag(us()[0].id, s.addCode({ label: 'c', group: 'g' }), [6, 11])
    s.splitUtterance(us()[0].id, 6)
    expect(us().map((u) => u.text)).toEqual(['あいうえお。', 'かきくけこ。', 'さしすせそ', 'たちつてと'])
    expect(s.doc.tags[0].utterance_id).toBe(us()[1].id)
    expect(s.doc.tags[0].span).toEqual([0, 5])
    expect(importJson(exportJson(s.doc)).utterances.find((u) => u.piece)?.join).toBe('break')
  })
})

describe('グループの色と並べ替え', () => {
  it('並べ替えても色は変わらず、新しいグループには使っていない色が付く', () => {
    const s = new Store()
    s.addGroup('あ'); s.addGroup('い'); s.addGroup('う')
    const before = Object.fromEntries(['あ', 'い', 'う'].map((g) => [g, groupColor(s.doc, g)]))
    expect(new Set(Object.values(before)).size).toBe(3)
    s.moveGroup('う', -1); s.moveGroupTo('あ', 'う')
    expect(Object.fromEntries(['あ', 'い', 'う'].map((g) => [g, groupColor(s.doc, g)]))).toEqual(before)
    expect(s.doc.settings.groups.slice(-3)).toEqual(['う', 'あ', 'い'])
  })
})

describe('非表示をまたぐブロックの結合', () => {
  it('通常の表示では隣り合うブロックがつながり、全文では元どおり分かれる', () => {
    const s = new Store()
    const id = s.addInterview({ code: 'A', name: 'A', date: '', source_file: 'a.vtt' } as never, [
      { start_time: '00:00:01', speaker: 'X', text: 'あ' },
      { start_time: '00:00:05', speaker: 'Y', text: 'うん' },
      { start_time: '00:00:09', speaker: 'X', text: 'い' },
    ], {})
    const us = s.doc.utterances.filter((u) => u.interview_id === id).sort((a, b) => a.index - b.index)
    s.setHidden([us[1].id], true)
    // 非表示にしただけでは、自動ではつながらない
    expect(s.displayBlocks(id, false).map((b) => b.map((u) => u.text))).toEqual([['あ'], ['い']])
    s.setJoin(us[2].id, 'merge')
    expect(s.displayBlocks(id, false).map((b) => b.map((u) => u.text))).toEqual([['あ', 'い']])
    expect(s.displayBlocks(id, true).map((b) => b.map((u) => u.text))).toEqual([['あ'], ['うん'], ['い']])
  })
})
