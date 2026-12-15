// ===== ローカルサーバ同期：起動.command / 起動.bat で開いたとき =====
// local/server.py が data/coding.json の読み書きを受け持つ。ファイルを選ぶ操作も再接続も要らない。
//  - 起動時：ファイルがあれば読み込む（このブラウザに未保存の変更が残っていれば衝突として尋ねる）
//  - 変更は 1 秒後に保存。保存のたびに「自分が最後に見た版」を添え、別の PC が先に書いていたら止める
//  - 5 秒ごとに版を見て、別の PC が保存していれば読み込む
import { useSyncExternalStore } from 'react'
import { store } from '../store'
import { exportJsonSafe, importJson } from './json'
import type { SyncState } from './filesync'
import { emptyDoc } from '../types'

export interface TranscriptFile { name: string; size: number; mtime: number }
export interface ServerInfo { app: string; host: string; others: string[]; version: string; transcripts_dir: string; has_transcripts: boolean; audio: string[] }
export interface ServerSyncState extends SyncState { active: boolean; others: string[] }

const LS_PENDING = 'coding-tool:pending'
const LS_VERSION = 'coding-tool:version'
const HEADERS = { 'Content-Type': 'application/json', 'X-Coding-Tool': '1' }

function ls(key: string, value?: string | null): string | null {
  try {
    if (value === undefined) return localStorage.getItem(key)
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { /* プライベートモードなど */ }
  return null
}

class ServerSync {
  state: ServerSyncState = { active: false, status: 'disconnected', fileName: 'data/coding.json', message: '', lastSynced: 0, others: [] }
  info: ServerInfo | null = null
  private version = ''
  private dirty = false
  private writing = false
  private writeTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<() => void>()

  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l) }
  getSnapshot = () => this.state
  private set(patch: Partial<ServerSyncState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  // ローカルサーバから開かれているか
  async detect(): Promise<boolean> {
    if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return false
    if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return false
    try {
      const r = await fetch('/api/info', { cache: 'no-store' })
      if (!r.ok) return false
      const info = (await r.json()) as ServerInfo
      if (info.app !== 'coding-tool') return false
      this.info = info
      this.set({ active: true, others: info.others ?? [] })
      return true
    } catch { return false }
  }

  async init() {
    store.onChange((reason) => { if (reason === 'local') this.onLocalChange() })
    window.addEventListener('beforeunload', (e) => { if (this.dirty) { e.preventDefault(); e.returnValue = '' } })
    try {
      const { version, content } = await this.fetchData()
      const pending = ls(LS_PENDING) === '1'
      if (!content.trim()) {
        // データファイルがまだ無い。このブラウザに別のフォルダで使ったときの写しが残っていても持ち込まず、空から始める
        if (!pending) store.replaceDoc(emptyDoc(), { remote: true, updatedAt: Date.now() })
        this.version = ''
        this.dirty = true
        await this.writeNow()
      } else if (!pending) {
        this.load(content, version)
      } else if (ls(LS_VERSION) === version) {
        // 前回、保存しきれなかった変更がこのブラウザに残っていて、ファイルはその後だれも書いていない
        this.version = version
        this.dirty = true
        await this.writeNow()
      } else {
        this.version = version
        this.dirty = true
        this.set({ status: 'conflict', message: 'このブラウザに保存しきれなかった変更があり、ファイルも別の場所で更新されています。どちらを採るか選んでください。' })
      }
      setInterval(() => void this.poll(), 5000)
      if (this.state.status !== 'conflict' && this.state.status !== 'error') this.set({ status: 'connected' })
    } catch (e) {
      this.set({ status: 'error', message: '読み込みに失敗: ' + (e as Error).message })
    }
  }

  private async fetchData(): Promise<{ version: string; content: string }> {
    const r = await fetch('/api/data', { cache: 'no-store' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }

  private load(content: string, version: string) {
    const doc = importJson(content)
    const m = content.match(/"exported_at":\s*"([^"]+)"/)
    store.replaceDoc(doc, { remote: true, updatedAt: (m && Date.parse(m[1])) || Date.now() })
    this.version = version
    this.dirty = false
    ls(LS_PENDING, null)
    ls(LS_VERSION, version)
    this.set({ lastSynced: Date.now(), message: '' })
  }

  private onLocalChange() {
    this.dirty = true
    ls(LS_PENDING, '1')
    if (this.writeTimer) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => void this.writeNow(), 1000)
  }

  async writeNow(force = false) {
    if (!this.dirty || this.writing) return
    if (this.state.status === 'conflict' && !force) return
    this.writing = true
    this.set({ status: 'syncing' })
    try {
      const content = exportJsonSafe(store.doc)
      const sentAt = store.updatedAt
      const r = await fetch('/api/data', { method: 'POST', headers: HEADERS, body: JSON.stringify({ expected: this.version, content, force }) })
      if (r.status === 409) {
        this.set({ status: 'conflict', message: '別の場所で保存されたデータと、ここでの変更の両方があります。どちらを採るか選んでください。' })
        return
      }
      if (!r.ok) throw new Error('HTTP ' + r.status)
      this.version = ((await r.json()) as { version: string }).version
      ls(LS_VERSION, this.version)
      // 送っている間に次の変更が入っていたら、もう一度書く
      if (store.updatedAt === sentAt) { this.dirty = false; ls(LS_PENDING, null) }
      this.set({ status: 'connected', lastSynced: Date.now(), message: '' })
    } catch (e) {
      this.set({ status: 'error', message: '保存に失敗: ' + (e as Error).message + '（起動した黒い画面が閉じていないか確認してください）' })
    } finally {
      this.writing = false
      if (this.dirty && this.state.status === 'connected') {
        if (this.writeTimer) clearTimeout(this.writeTimer)
        this.writeTimer = setTimeout(() => void this.writeNow(), 300)
      }
    }
  }

  private async poll() {
    if (this.writing || this.state.status === 'conflict') return
    try {
      const r = await fetch('/api/version', { cache: 'no-store' })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      const { version, others } = (await r.json()) as { version: string; others: string[] }
      if ((others ?? []).join() !== this.state.others.join()) this.set({ others: others ?? [] })
      if (this.state.status === 'error') { this.set({ status: 'connected', message: '' }); if (this.dirty) void this.writeNow() }
      if (version === this.version) return
      if (this.dirty) {
        this.set({ status: 'conflict', message: '別の場所で保存されたデータと、ここでの変更の両方があります。どちらを採るか選んでください。' })
        return
      }
      const d = await this.fetchData()
      if (d.content.trim()) this.load(d.content, d.version)
      this.set({ status: 'connected' })
    } catch (e) {
      this.set({ status: 'error', message: 'サーバに届きません: ' + (e as Error).message + '（起動した黒い画面が閉じていないか確認してください）' })
    }
  }

  async retry() {
    this.set({ status: 'connected', message: '' })
    await this.poll()
    if (this.dirty) await this.writeNow()
  }

  async resolveConflict(choice: 'file' | 'local') {
    if (choice === 'file') {
      const d = await this.fetchData()
      this.load(d.content, d.version)
      this.set({ status: 'connected' })
    } else {
      this.dirty = true
      await this.writeNow(true) // サーバ側で、上書きされる版を backup に退避する
    }
  }

  // 未保存の変更を書き込んでから、ローカルのサーバを止める
  async quit(): Promise<boolean> {
    if (this.writeTimer) { clearTimeout(this.writeTimer); this.writeTimer = null }
    if (this.dirty) await this.writeNow()
    if (this.dirty) return false // 保存できていないなら止めない
    const r = await fetch('/api/quit', { method: 'POST', headers: HEADERS, body: '{}' }).catch(() => null)
    return !!r?.ok
  }

  async backupNow(): Promise<string | null> {
    const r = await fetch('/api/backup', { method: 'POST', headers: HEADERS, body: '{}' })
    return r.ok ? ((await r.json()) as { name: string | null }).name : null
  }

  // ---- 書き起こしフォルダ・音声 ----
  async listTranscripts(): Promise<{ dir: string; files: TranscriptFile[] }> {
    const r = await fetch('/api/transcripts', { cache: 'no-store' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }
  async getTranscript(name: string): Promise<{ name: string; mtime: number; text: string }> {
    const r = await fetch('/api/transcript?name=' + encodeURIComponent(name), { cache: 'no-store' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }
  audioUrl(name: string) { return '/api/audio?name=' + encodeURIComponent(name) }
  // 書き起こしのファイル名に対応する音声（拡張子違いの同名）を探す
  audioFor(source_file: string): string | null {
    const stem = source_file.replace(/\.[^.]+$/, '').normalize('NFC')
    return this.info?.audio.find((a) => a.replace(/\.[^.]+$/, '').normalize('NFC') === stem) ?? null
  }
}

export const serverSync = new ServerSync()
export function useServerSync() {
  return useSyncExternalStore(serverSync.subscribe, serverSync.getSnapshot)
}
