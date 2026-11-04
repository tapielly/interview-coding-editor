import { useState } from 'react'
import { store, useStore } from '../store'
import { TypoSuggestion, suggestCorrections } from '../lib/ai'
import { splitDiff } from '../lib/diff'

// AI による誤字修正の提案を並べ、1件ずつ適用／却下する
export function TypoReview({ interview_id, onClose }: { interview_id: string; onClose: () => void }) {
  const { doc } = useStore()
  const [items, setItems] = useState<TypoSuggestion[]>([])
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState('')
  const [glossary, setGlossary] = useState('')
  const [scope, setScope] = useState<'all' | 'visible'>('visible')

  const run = async () => {
    const key = doc.settings.api_key.trim()
    if (!key) { setLog('設定・AI タブで API キーを入れてください'); return }
    const utts = doc.utterances
      .filter((u) => u.interview_id === interview_id)
      .filter((u) => scope === 'all' || !u.hidden)
      .sort((a, b) => a.index - b.index)
    if (!utts.length) { setLog('対象の発話がありません'); return }
    setBusy(true)
    setItems([])
    const found: TypoSuggestion[] = []
    try {
      for (let i = 0; i < utts.length; i += 40) {
        const chunk = utts.slice(i, i + 40)
        setLog(`${i + 1}〜${Math.min(i + 40, utts.length)} / ${utts.length} 発話を確認中…（提案 ${found.length} 件）`)
        const res = await suggestCorrections({ apiKey: key, model: doc.settings.typo_model, utterances: chunk, glossary })
        found.push(...res)
        setItems([...found])
      }
      setLog(`完了：${found.length} 件の提案`)
    } catch (e) {
      setLog('エラー: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const apply = (s: TypoSuggestion) => {
    store.updateUtteranceText(s.utterance_id, s.text)
    setItems((xs) => xs.filter((x) => x !== s))
  }
  const reject = (s: TypoSuggestion) => setItems((xs) => xs.filter((x) => x !== s))
  const applyAll = () => { for (const s of items) store.updateUtteranceText(s.utterance_id, s.text); setItems([]) }

  const utts = new Map(doc.utterances.map((u) => [u.id, u]))

  return (
    <div className="typo-panel">
      <div className="row" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>誤字修正の提案（AI）</b>
        <span className="help">モデル：{doc.settings.typo_model}</span>
        <select value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'visible')}>
          <option value="visible">表示中の発話だけ</option>
          <option value="all">非表示も含めて全部</option>
        </select>
        <button className="primary small" disabled={busy} onClick={run}>{busy ? '確認中…' : '提案を出す'}</button>
        <span className="help">{log}</span>
        <span style={{ flex: 1 }} />
        {items.length > 1 && <button className="small" onClick={applyAll}>残り {items.length} 件をすべて適用</button>}
        <button className="small" onClick={onClose}>閉じる</button>
      </div>
      <input style={{ width: '100%', marginTop: 4 }} placeholder="固有名詞・用語（任意。例：固有名詞や専門用語を読点区切りで）" value={glossary} onChange={(e) => setGlossary(e.target.value)} />
      <div className="typo-list">
        {items.map((s) => {
          const u = utts.get(s.utterance_id)
          if (!u) return null
          const d = splitDiff(u.text, s.text)
          return (
            <div key={s.utterance_id + s.text} className="typo-item" onClick={() => store.setUi({ current_utterance_id: u.id })}>
              <div className="meta">{u.start_time} ・ {u.speaker} ・ {s.reason}</div>
              <div className="typo-text">
                {d.pre}<del>{d.oldMid}</del><ins>{d.newMid}</ins>{d.suf}
              </div>
              <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                <button className="small primary" onClick={(e) => { e.stopPropagation(); apply(s) }}>適用</button>
                <button className="small" onClick={(e) => { e.stopPropagation(); reject(s) }}>却下</button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
