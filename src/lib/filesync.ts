// ===== ファイル同期：同期フォルダ（Google Drive など）内の JSON ファイルへ自動保存・自動読み込み =====
// ブラウザの File System Access API（Chrome / Edge）を使う。サーバもアカウントも不要。
// 仕組み：
//  - 保存先ファイルのハンドルを IndexedDB に覚えておき、次回起動時に再接続する（許可はユーザー操作が要る）
//  - ローカルの変更は 1 秒後にファイルへ書く
//  - 10 秒ごとにファイルの更新時刻を見て、別の PC が書いていたら読み込む
//  - 両方に変更があるときは「衝突」として止め、どちらを採るか選んでもらう
import { useSyncExternalStore } from 'react'
import { CodingDb } from '../db'
import { store } from '../store'
import { exportJsonSafe, importJson } from './json'

// TypeScript の標準型に無い API を最小限だけ宣言
type FSHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (o: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}
type PickerOpts = { suggestedName?: string; types?: Array<{ description: string; accept: Record<string, string[]> }>; multiple?: boolean }
declare global {
  interface Window {
    showSaveFilePicker?: (o?: PickerOpts) => Promise<FileSystemFileHandle>
    showOpenFilePicker?: (o?: PickerOpts) => Promise<FileSystemFileHandle[]>
  }
}

export type SyncStatus = 'unsupported' | 'disconnected' | 'needs-permission' | 'connected' | 'syncing' | 'conflict' | 'error'
export interface SyncState {
  status: SyncStatus
  fileName: string
  message: string
  lastSynced: number
}

const JSON_TYPE = [{ description: 'コーディングデータ (JSON)', accept: { 'application/json': ['.json'] } }]
const KV_HANDLE = 'sync_handle'

class FileSync {
  state: SyncState = { status: 'disconnected', fileName: '', message: '', lastSynced: 0 }
  private handle: FSHandle | null = null
  private db: CodingDb | null = null
  private lastSeenModified = 0 // 最後に読んだ／書いたときのファイル更新時刻
  private localDirty = false // ファイルに未反映のローカル変更があるか
  private writeTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<() => void>()
  private writing = false

  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l) }
  getSnapshot = () => this.state
  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  get supported() { return typeof window !== 'undefined' && !!window.showSaveFilePicker && !!window.showOpenFilePicker }

  async init(db: CodingDb) {
    this.db = db
    if (!this.supported) { this.set({ status: 'unsupported', message: 'このブラウザはファイル同期に対応していません（Chrome / Edge を使ってください）' }); return }
    store.onChange((reason) => { if (reason === 'local') this.onLocalChange() })
    window.addEventListener('beforeunload', () => { if (this.localDirty && this.handle) void this.writeNow() })
    const saved = (await db.kv.get(KV_HANDLE))?.value as FSHandle | undefined
    if (!saved) return
    this.handle = saved
    this.set({ fileName: saved.name })
    const perm = (await saved.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt'
    if (perm === 'granted') await this.connect()
    else this.set({ status: 'needs-permission', message: '保存先ファイルへの接続を再開するには「再接続」を押してください' })
  }

  // 新しいファイルを作って保存先にする（今のデータを書き込む）
  async pickNew() {
    if (!window.showSaveFilePicker) return
    try {
      const h = (await window.showSaveFilePicker({ suggestedName: 'coding.json', types: JSON_TYPE })) as FSHandle
      await this.adopt(h, 'write')
    } catch (e) { if ((e as Error).name !== 'AbortError') this.set({ status: 'error', message: (e as Error).message }) }
  }
  // 既存のファイルを保存先にする（ファイルの内容を読み込む）
  async pickExisting() {
    if (!window.showOpenFilePicker) return
    try {
      const [h] = (await window.showOpenFilePicker({ types: JSON_TYPE, multiple: false })) as FSHandle[]
      await this.adopt(h, 'read')
    } catch (e) { if ((e as Error).name !== 'AbortError') this.set({ status: 'error', message: (e as Error).message }) }
  }
  private async adopt(h: FSHandle, first: 'read' | 'write') {
    this.stopPolling()
    this.handle = h
    await this.db?.kv.put({ key: KV_HANDLE, value: h })
    this.set({ fileName: h.name, message: '' })
    if (first === 'write') { this.localDirty = true; await this.writeNow() }
    else await this.loadFromFile()
    this.startPolling()
    this.set({ status: this.state.status === 'conflict' ? 'conflict' : 'connected' })
  }

  async reconnect() {
    if (!this.handle) return
    const perm = (await this.handle.requestPermission?.({ mode: 'readwrite' })) ?? 'granted'
    if (perm !== 'granted') { this.set({ status: 'needs-permission', message: '許可されませんでした' }); return }
    await this.connect()
  }

  async disconnect() {
    this.stopPolling()
    this.handle = null
    await this.db?.kv.delete(KV_HANDLE)
    this.set({ status: 'disconnected', fileName: '', message: '' })
  }

  // 接続：ファイルとローカルの新しい方を採る
  private async connect() {
    if (!this.handle) return
    try {
      const f = await this.handle.getFile()
      const text = await f.text()
      const fileTime = parseExportedAt(text)
      if (text.trim() && fileTime > store.updatedAt) {
        await this.loadFromFile(text, f.lastModified)
      } else if (store.updatedAt > fileTime || !text.trim()) {
        this.localDirty = true
        this.lastSeenModified = f.lastModified
        await this.writeNow()
      } else {
        this.lastSeenModified = f.lastModified
      }
      this.startPolling()
      this.set({ status: 'connected', message: '', lastSynced: Date.now() })
    } catch (e) {
      this.set({ status: 'error', message: '接続に失敗: ' + (e as Error).message })
    }
  }

  private async loadFromFile(text?: string, modified?: number) {
    if (!this.handle) return
    if (text === undefined) {
      const f = await this.handle.getFile()
      text = await f.text()
      modified = f.lastModified
    }
    if (!text.trim()) return
    const doc = importJson(text)
    const t = parseExportedAt(text)
    store.replaceDoc(doc, { remote: true, updatedAt: t || modified })
    this.localDirty = false
    this.lastSeenModified = modified ?? 0
    this.set({ lastSynced: Date.now(), message: '' })
  }

  private onLocalChange() {
    if (!this.handle || this.state.status === 'needs-permission' || this.state.status === 'unsupported') return
    this.localDirty = true
    if (this.writeTimer) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => void this.writeNow(), 1000)
  }

  private async writeNow() {
    if (!this.handle || !this.localDirty || this.writing) return
    if (this.state.status === 'conflict') return
    this.writing = true
    try {
      const f = await this.handle.getFile()
      if (this.lastSeenModified && f.lastModified > this.lastSeenModified + 1000) {
        // 自分が最後に見た後に、別の PC がファイルを書いている
        this.set({ status: 'conflict', message: '別の場所で保存されたデータと、ここでの変更の両方があります。どちらを採るか選んでください。' })
        return
      }
      this.set({ status: 'syncing' })
      const json = exportJsonSafe(store.doc).replace(/"exported_at": "[^"]*"/, `"exported_at": "${new Date(store.updatedAt).toISOString()}"`)
      const w = await this.handle.createWritable()
      await w.write(json)
      await w.close()
      this.lastSeenModified = (await this.handle.getFile()).lastModified
      this.localDirty = false
      this.set({ status: 'connected', lastSynced: Date.now(), message: '' })
    } catch (e) {
      this.set({ status: 'error', message: '書き込みに失敗: ' + (e as Error).message })
    } finally {
      this.writing = false
    }
  }

  private startPolling() {
    this.stopPolling()
    this.pollTimer = setInterval(() => void this.poll(), 10000)
  }
  private stopPolling() { if (this.pollTimer) clearInterval(this.pollTimer); this.pollTimer = null }

  private async poll() {
    if (!this.handle || this.writing || this.state.status === 'conflict') return
    try {
      const f = await this.handle.getFile()
      if (f.lastModified <= this.lastSeenModified + 1000) return
      if (this.localDirty) {
        this.set({ status: 'conflict', message: '別の場所で保存されたデータと、ここでの変更の両方があります。どちらを採るか選んでください。' })
        return
      }
      const text = await f.text()
      await this.loadFromFile(text, f.lastModified)
      this.set({ status: 'connected' })
    } catch (e) {
      this.set({ status: 'error', message: '読み込みに失敗: ' + (e as Error).message })
    }
  }

  // 衝突の解決
  async resolveConflict(choice: 'file' | 'local') {
    if (!this.handle) return
    if (choice === 'file') {
      await this.loadFromFile()
      this.set({ status: 'connected' })
    } else {
      const f = await this.handle.getFile()
      this.lastSeenModified = f.lastModified
      this.localDirty = true
      this.set({ status: 'connected' })
      await this.writeNow()
    }
  }
}

function parseExportedAt(text: string): number {
  const m = text.match(/"exported_at":\s*"([^"]+)"/)
  if (!m) return 0
  const t = Date.parse(m[1])
  return Number.isFinite(t) ? t : 0
}

export const fileSync = new FileSync()
export function useSyncState() {
  return useSyncExternalStore(fileSync.subscribe, fileSync.getSnapshot)
}
