// 音声の再生（ローカルサーバ経由）。時刻をクリックした発話の位置から聞く
import { useSyncExternalStore } from 'react'
import { serverSync } from './serversync'

interface AudioState { file: string; playing: boolean; time: number; rate: number; duration: number }

class Player {
  state: AudioState = { file: '', playing: false, time: 0, rate: 1, duration: 0 }
  private el: HTMLAudioElement | null = null
  private listeners = new Set<() => void>()
  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l) }
  getSnapshot = () => this.state
  private set(p: Partial<AudioState>) { this.state = { ...this.state, ...p }; for (const l of this.listeners) l() }

  private ensure(file: string): HTMLAudioElement {
    if (!this.el) {
      this.el = new Audio()
      this.el.preload = 'metadata'
      this.el.addEventListener('play', () => this.set({ playing: true }))
      this.el.addEventListener('pause', () => this.set({ playing: false }))
      this.el.addEventListener('durationchange', () => this.set({ duration: Number.isFinite(this.el!.duration) ? Math.floor(this.el!.duration) : 0 }))
      this.el.addEventListener('timeupdate', () => { const t = Math.floor(this.el!.currentTime); if (t !== this.state.time) this.set({ time: t }) })
    }
    if (this.state.file !== file) {
      this.el.src = serverSync.audioUrl(file)
      this.el.playbackRate = this.state.rate
      this.set({ file, time: 0, duration: 0 })
    }
    return this.el
  }
  playAt(file: string, seconds: number) {
    const el = this.ensure(file)
    const seek = () => { el.currentTime = Math.max(0, seconds); void el.play() }
    if (el.readyState >= 1) seek()
    else el.addEventListener('loadedmetadata', seek, { once: true })
  }
  // 再生はせず、ファイルだけ読み込む（長さを表示するため）
  load(file: string) { this.ensure(file) }
  seek(t: number) { if (this.el) { this.el.currentTime = Math.max(0, t); this.set({ time: Math.floor(t) }) } }
  toggle() { if (!this.el) return; if (this.el.paused) void this.el.play(); else this.el.pause() }
  skip(d: number) { if (this.el) this.el.currentTime = Math.max(0, this.el.currentTime + d) }
  setRate(r: number) { if (this.el) this.el.playbackRate = r; this.set({ rate: r }) }
  stop() { this.el?.pause() }
}

export const player = new Player()
export function usePlayer() { return useSyncExternalStore(player.subscribe, player.getSnapshot) }
export function toSeconds(hms: string): number {
  const p = hms.split(':').map((x) => parseInt(x, 10) || 0)
  while (p.length < 3) p.unshift(0)
  return p[0] * 3600 + p[1] * 60 + p[2]
}
export function fromSeconds(s: number): string {
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
