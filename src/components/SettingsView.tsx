import { useMemo, useState } from 'react'
import { store, useStore } from '../store'
import { Speaker, byCategory, categoriesOf } from '../types'
import { approvalRates, suggestTags } from '../lib/ai'
import { wipe } from '../db'
import { SyncSettings } from './SyncBar'

// 設定と AI 補助（仕様書 §2.6）
export function SettingsView() {
  const { doc } = useStore()
  const [apiKey, setApiKey] = useState(doc.settings.api_key)
  const [model, setModel] = useState(doc.settings.ai_model)
  const [typoModel, setTypoModel] = useState(doc.settings.typo_model)
  const [target, setTarget] = useState(doc.interviews[0]?.id ?? '')
  const [onlyUntagged, setOnlyUntagged] = useState(true)
  const [onlyNarrator, setOnlyNarrator] = useState(true)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState('')
  const rates = useMemo(() => approvalRates(doc.tags), [doc.tags])

  const run = async () => {
    const key = apiKey.trim()
    if (!key) { alert('API キーを入れてください'); return }
    const tagged = new Set(doc.tags.filter((t) => t.status !== 'rejected').map((t) => t.utterance_id))
    const utts = doc.utterances
      .filter((u) => u.interview_id === target)
      .filter((u) => !onlyUntagged || !tagged.has(u.id))
      .filter((u) => !onlyNarrator || u.role === '語り手')
      .sort((a, b) => a.index - b.index)
    if (!utts.length) { setLog('対象の発話がありません'); return }
    setBusy(true)
    setLog(`${utts.length} 発話を送信中…`)
    try {
      const iv = doc.interviews.find((i) => i.id === target)
      const context = iv ? Object.entries(iv.attrs).filter(([, v]) => v).map(([k, v]) => `${k}：${v}`).join('、') : ''
      // 長すぎる場合は 60 発話ずつに分ける
      let added = 0
      for (let i = 0; i < utts.length; i += 60) {
        const chunk = utts.slice(i, i + 60)
        const sugg = await suggestTags({ apiKey: key, model, codes: doc.codes, utterances: chunk, context })
        for (const s of sugg) {
          const dup = doc.tags.some((t) => t.utterance_id === s.utterance_id && t.code_id === s.code_id && t.status !== 'rejected')
          if (!dup) { store.addTag(s.utterance_id, s.code_id, null, 'ai', s.reason); added += 1 }
        }
        setLog(`${Math.min(i + 60, utts.length)}/${utts.length} 発話を処理、候補 ${added} 件`)
      }
      setLog(`完了：候補 ${added} 件を追加しました（書き起こしビューで承認／却下してください）`)
    } catch (e) {
      setLog('エラー: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <h2>保存と同期</h2>
      <SyncSettings />

      <h2 style={{ marginTop: 28 }}>聞き手の名前</h2>
      <div className="help" style={{ marginBottom: 6 }}>話者名にこの語を含む人を「聞き手」として緑で表示します（複数は | で区切る）。下の話者マッピングで個別に決めた話者は、そちらが優先です。</div>
      <input style={{ width: 320 }} defaultValue={doc.settings.interviewer_pattern} key={doc.settings.interviewer_pattern} onBlur={(e) => { if (e.target.value !== doc.settings.interviewer_pattern) store.applyInterviewerPattern(e.target.value) }} placeholder="例：Yamada|山田" />

      <h2 style={{ marginTop: 28 }}>語り手の区分</h2>
      <div className="help" style={{ marginBottom: 6 }}>語り手を分けておく区分の名前です（「、」か「,」で区切る。3つ以上でもかまいません）。各インタビューの区分は、書き起こし画面の左の一覧で選びます。同じ位置の名前を書き換えると、付けてある区分も新しい名前になります。</div>
      <input style={{ width: 320 }} defaultValue={categoriesOf(doc).join('、')} key={categoriesOf(doc).join('、')} onBlur={(e) => { const next = e.target.value.split(/[、,，]/).map((x) => x.trim()).filter(Boolean); if (next.join('、') !== categoriesOf(doc).join('、')) store.setCategories(next) }} placeholder="例：ビギナー、ベテラン" />
      <div className="help" style={{ marginTop: 4 }}>{byCategory(doc, doc.interviews).map((g) => `${g.name || '区分なし'} ${g.items.length} 本`).join(' ・ ')}</div>

      <h2 style={{ marginTop: 28 }}>話者のマッピング</h2>
      <div className="help" style={{ marginBottom: 6 }}>書き起こしファイルの話者名と、画面に出す名前の対応です。変更すると既存の発話にも反映します。</div>
      <details>
        <summary className="help" style={{ cursor: 'pointer' }}>対応表を開く（元の話者名が出ます）</summary>
      {Object.entries(doc.settings.speaker_map).map(([raw, m]) => (
        <div key={raw} className="speaker-row" style={{ maxWidth: 600 }}>
          <div>{raw || '（話者なし）'}</div>
          <input value={m.name} onChange={(e) => store.applySpeakerMap({ ...doc.settings.speaker_map, [raw]: { ...m, name: e.target.value } })} />
          <select value={m.role} onChange={(e) => store.applySpeakerMap({ ...doc.settings.speaker_map, [raw]: { ...m, role: e.target.value as Speaker } })}>
            <option value="聞き手">聞き手</option>
            <option value="語り手">語り手</option>
          </select>
        </div>
      ))}
      </details>

      <h2 style={{ marginTop: 28 }}>AI 補助（候補タグ）</h2>
      <div className="help" style={{ marginBottom: 6 }}>Claude API に未タグの発話とコードブックを渡し、候補を返させます。誤字チェック（書き起こし画面の右上）も同じキーを使います。候補は人が承認して初めて本タグになります。API キーはこのブラウザの IndexedDB にだけ保存され、JSON 書き出しには含めません。</div>
      <div className="form-grid">
        <label>API キー</label>
        <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} onBlur={() => store.updateSettings({ api_key: apiKey })} placeholder="sk-ant-…" />
        <label>モデル</label>
        <input value={model} onChange={(e) => setModel(e.target.value)} onBlur={() => store.updateSettings({ ai_model: model })} />
        <label>誤字チェック</label>
        <input value={typoModel} onChange={(e) => setTypoModel(e.target.value)} onBlur={() => store.updateSettings({ typo_model: typoModel })} placeholder="claude-fable-5-1" />
        <label>対象</label>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {doc.interviews.map((iv) => <option key={iv.id} value={iv.id}>{iv.code} {iv.name}</option>)}
        </select>
        <label></label>
        <div>
          <label className="help"><input type="checkbox" checked={onlyUntagged} onChange={(e) => setOnlyUntagged(e.target.checked)} /> 未タグの発話だけ</label>{' '}
          <label className="help"><input type="checkbox" checked={onlyNarrator} onChange={(e) => setOnlyNarrator(e.target.checked)} /> 語り手の発話だけ</label>
        </div>
      </div>
      <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
        <button className="primary" disabled={busy || !target} onClick={run}>{busy ? '処理中…' : '候補を出す'}</button>
        <span className="help">{log}</span>
      </div>

      <h3 style={{ marginTop: 16, fontSize: 14 }}>AI 候補の扱い（コード別）</h3>
      <div className="help" style={{ marginBottom: 4 }}>AI 補助の運用の目安です。分析の正確さを示す数字ではありません。</div>
      {rates.size === 0 && <div className="help">まだ AI 候補がありません。</div>}
      {rates.size > 0 && (
        <table className="matrix">
          <thead><tr><th>コード</th><th>承認</th><th>却下</th><th>未処理</th><th>承認率</th></tr></thead>
          <tbody>
            {[...rates.entries()].map(([cid, r]) => {
              const c = doc.codes.find((x) => x.id === cid)
              const done = r.confirmed + r.rejected
              return (
                <tr key={cid}>
                  <td className="rowhead">{c?.short_id} {c?.label}</td>
                  <td>{r.confirmed}</td><td>{r.rejected}</td><td>{r.candidate}</td>
                  <td>{done ? Math.round((r.confirmed / done) * 100) + '%' : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <h2 style={{ marginTop: 28 }}>キーボード</h2>
      <table className="matrix">
        <tbody>
          <tr><td className="rowhead"><kbd>j</kbd> / <kbd>k</kbd></td><td>次／前の発話</td></tr>
          <tr><td className="rowhead"><kbd>1</kbd>〜<kbd>9</kbd>, <kbd>a</kbd>〜<kbd>z</kbd></td><td>割り当てたコードでタグ付け（文字範囲を選択していれば span つき）</td></tr>
          <tr><td className="rowhead"><kbd>s</kbd></td><td>星（面白い）</td></tr>
          <tr><td className="rowhead"><kbd>h</kbd></td><td>非表示にする／戻す（相槌など。「全文表示」で薄く見える）</td></tr>
          <tr><td className="rowhead"><kbd>y</kbd> / <kbd>n</kbd></td><td>現在の発話の候補を承認／却下</td></tr>
          <tr><td className="rowhead"><kbd>/</kbd></td><td>検索</td></tr>
          <tr><td className="rowhead"><kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd></td><td>Undo／Redo</td></tr>
          <tr><td className="rowhead"><kbd>Esc</kbd></td><td>検索・入力から抜ける</td></tr>
        </tbody>
      </table>
      <div className="help" style={{ marginTop: 4 }}>s・y・n・j・k をコードのショートカットに割り当てると、タグ付けが優先されます。</div>

      <h2 style={{ marginTop: 28 }}>危険な操作</h2>
      <button className="danger" onClick={async () => { if (confirm('このブラウザの全データを消します。JSON を書き出してからにしてください。本当に消しますか？') && store.db) { await wipe(store.db); location.reload() } }}>全データを消去</button>
    </div>
  )
}
