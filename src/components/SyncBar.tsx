import { useState } from 'react'
import { fileSync, useSyncState } from '../lib/filesync'
import { serverSync, useServerSync } from '../lib/serversync'

// 上部バー：ファイル同期の状態と操作
export function SyncBar() {
  const sv = useServerSync()
  if (sv.active) return <ServerBar />
  return <FileBar />
}

// ローカルサーバで開いているとき
function ServerBar() {
  const s = useServerSync()
  const label = { connected: '保存済み', syncing: '保存中…', conflict: '衝突', error: '保存できていません', disconnected: '接続中…' }[s.status as string] ?? s.status
  const cls = { conflict: ' bad', error: ' bad', connected: ' ok', syncing: ' ok' }[s.status as string] ?? ''
  return (
    <>
      {s.others.length > 0 && <span className="syncbar warn" title="同時に編集すると衝突します。片方を閉じてください">別の PC でも開いています：{s.others.join('、')}</span>}
      <span className={'syncbar' + cls} title={s.message || (s.lastSynced ? '最終保存 ' + new Date(s.lastSynced).toLocaleTimeString() + '（data/coding.json）' : '')}>
        <span>{label}</span>
        {s.status === 'conflict' && <button className="small primary" onClick={() => serverSync.resolveConflict('file')}>ファイルを採る</button>}
        {s.status === 'conflict' && <button className="small" onClick={() => serverSync.resolveConflict('local')}>こちらを採る</button>}
        {s.status === 'error' && <button className="small" onClick={() => serverSync.retry()}>再試行</button>}
      </span>
    </>
  )
}

function FileBar() {
  const s = useSyncState()
  const label = {
    unsupported: '同期：非対応',
    disconnected: '同期：未接続',
    'needs-permission': '同期：再接続が必要',
    connected: `同期：${s.fileName}`,
    syncing: '同期：書き込み中…',
    conflict: '同期：衝突',
    error: '同期：エラー',
  }[s.status]
  const cls = { conflict: ' bad', error: ' bad', 'needs-permission': ' warn', connected: ' ok', syncing: ' ok' }[s.status as string] ?? ''
  return (
    <span className={'syncbar' + cls} title={s.message || (s.lastSynced ? '最終同期 ' + new Date(s.lastSynced).toLocaleTimeString() : '')}>
      <span>{label}</span>
      {s.status === 'disconnected' && <button className="small" onClick={() => fileSync.pickExisting()}>ファイルを開く</button>}
      {s.status === 'disconnected' && <button className="small" onClick={() => fileSync.pickNew()}>新規作成</button>}
      {s.status === 'needs-permission' && <button className="small primary" onClick={() => fileSync.reconnect()}>再接続</button>}
      {s.status === 'conflict' && <button className="small primary" onClick={() => fileSync.resolveConflict('file')}>ファイルを採る</button>}
      {s.status === 'conflict' && <button className="small" onClick={() => fileSync.resolveConflict('local')}>こちらを採る</button>}
      {s.status === 'error' && <button className="small" onClick={() => fileSync.reconnect()}>再試行</button>}
    </span>
  )
}

// 設定画面の同期セクション
export function SyncSettings() {
  const sv = useServerSync()
  if (sv.active) return <ServerSettings />
  return <FileSettings />
}

function ServerSettings() {
  const s = useServerSync()
  const [msg, setMsg] = useState('')
  return (
    <div>
      <div className="help" style={{ marginBottom: 6 }}>
        このツールのフォルダにある <code>data/coding.json</code> に自動で保存しています。約10分ごとに <code>data/backup</code> へ控えも取ります。
        Google Drive が各 PC に配るので、別の PC でも同じフォルダの「起動」から続きができます。同時に2台で開かないでください。
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>状態：</b><span>{s.status === 'connected' ? '保存済み' : s.status === 'syncing' ? '保存中' : s.status}</span>
        {s.message && <span className="help">{s.message}</span>}
        <button className="small" onClick={async () => setMsg((await serverSync.backupNow()) ? '控えを取りました' : '控えを取れませんでした')}>いま控えを取る</button>
        {msg && <span className="help">{msg}</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <button className="small" onClick={async () => {
          if (!confirm('ツールを終了しますか？（保存してから、起動した黒い画面のプログラムを止めます）')) return
          if (await serverSync.quit()) document.body.innerHTML = '<div style="padding:48px;font-size:16px">保存して終了しました。このタブと、起動した黒い画面は閉じてかまいません。</div>'
          else setMsg('保存できていないので、終了しませんでした')
        }}>ツールを終了</button>
        <span className="help">起動した黒い画面で Enter を押しても終了できます。</span>
      </div>
      {s.lastSynced > 0 && <div className="help" style={{ marginTop: 4 }}>最終保存：{new Date(s.lastSynced).toLocaleString()}</div>}
    </div>
  )
}

function FileSettings() {
  const s = useSyncState()
  return (
    <div>
      <div className="help" style={{ marginBottom: 6 }}>
        Google Drive などの同期フォルダにある JSON ファイルを保存先にすると、変更が自動でそのファイルに書かれ、別の PC で同じファイルを開けば続きができます。
        Chrome / Edge で動きます。同時に2台で編集すると衝突になるので、1台ずつ使ってください。
      </div>
      <div className="help" style={{ marginBottom: 6 }}>
        推奨：Google Drive for desktop で同期しているフォルダの中の <code>coding.json</code>。コードブックもこのファイルに入っているので、初回はこのファイルを開くとコードが揃います。
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>状態：</b>
        <span>{s.status === 'connected' || s.status === 'syncing' ? `接続中（${s.fileName}）` : s.status === 'disconnected' ? '未接続' : s.status === 'unsupported' ? '非対応ブラウザ' : s.status}</span>
        {s.message && <span className="help">{s.message}</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="primary" disabled={!fileSync.supported} onClick={() => fileSync.pickNew()}>新しいファイルを作って保存先にする</button>
        <button disabled={!fileSync.supported} onClick={() => fileSync.pickExisting()}>既存のファイルを開いて保存先にする</button>
        {s.status === 'needs-permission' && <button onClick={() => fileSync.reconnect()}>再接続</button>}
        {s.fileName && <button className="danger" onClick={() => { if (confirm('ファイル同期を切りますか？（ファイルは消えません。このブラウザ内のデータも残ります）')) fileSync.disconnect() }}>同期を切る</button>}
      </div>
      {s.lastSynced > 0 && <div className="help" style={{ marginTop: 4 }}>最終同期：{new Date(s.lastSynced).toLocaleString()}</div>}
    </div>
  )
}
