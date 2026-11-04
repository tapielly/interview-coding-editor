import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { CodingDb } from './db'
import { store } from './store'
import { fileSync } from './lib/filesync'
import './styles.css'

const db = new CodingDb()
void store.init(db).then(() => fileSync.init(db))

// 開発者ツールから触れるように（デバッグ用）
;(window as unknown as { __store: unknown; __fileSync: unknown }).__store = store
;(window as unknown as { __store: unknown; __fileSync: unknown }).__fileSync = fileSync

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
