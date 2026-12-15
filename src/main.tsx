import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { CodingDb } from './db'
import { store } from './store'
import { fileSync } from './lib/filesync'
import { serverSync } from './lib/serversync'
import { display } from './lib/display'
import './styles.css'

display.apply()

const db = new CodingDb()
// 起動.command / 起動.bat から開いたときはローカルサーバが保存先。それ以外はファイル同期
void store.init(db).then(async () => {
  if (await serverSync.detect()) await serverSync.init()
  else await fileSync.init(db)
})

// 開発者ツールから触れるように（デバッグ用）
;(window as unknown as { __store: unknown; __fileSync: unknown }).__store = store
;(window as unknown as { __store: unknown; __fileSync: unknown }).__fileSync = fileSync

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
