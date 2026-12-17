// 表示の設定（配色・文字サイズ・行間・ブロック間・一覧の開閉）と、本文の選択の一時保存。PC ごとにブラウザへ覚えさせる
import { useSyncExternalStore } from 'react'
import type { SelectionSpan } from './selection'

export interface Display { dark: boolean; font: number; leading: number; gap: number; sidebar: boolean; codes: boolean; follow: boolean; codesWidth: number }
const KEY = 'coding-tool:display'
const DEFAULTS: Display = { dark: true, font: 15, leading: 1.7, gap: 4, sidebar: true, codes: true, follow: true, codesWidth: 0 }

function load(): Display {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULTS }
}

class DisplayStore {
  state = load()
  private listeners = new Set<() => void>()
  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l) }
  getSnapshot = () => this.state
  set(patch: Partial<Display>) {
    this.state = { ...this.state, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(this.state)) } catch { /* 保存できなくても表示は変える */ }
    this.apply()
    for (const l of this.listeners) l()
  }
  apply() {
    const r = document.documentElement
    r.classList.toggle('dark', this.state.dark)
    r.style.setProperty('--size', this.state.font + 'px')
    r.style.setProperty('--leading', String(this.state.leading))
    r.style.setProperty('--block-gap', this.state.gap + 'px')
    // 右のコード一覧の幅（0 は自動）
    if (this.state.codesWidth > 0) r.style.setProperty('--codes-width', this.state.codesWidth + 'px')
    else r.style.removeProperty('--codes-width')
  }
}
export const display = new DisplayStore()
export function useDisplay() { return useSyncExternalStore(display.subscribe, display.getSnapshot) }

// ---- 本文の選択の一時保存 ----
// コード名を打ち始めるとブラウザの選択は消えるので、ドラッグし終えた時点の範囲を覚えておき、色を付けて見せる
export interface Pending { spans: SelectionSpan[]; texts: string[]; text: string; interview_id: string; top: number; left: number; above: boolean; room: number }
class PendingStore {
  state: Pending | null = null
  private listeners = new Set<() => void>()
  subscribe = (l: () => void) => { this.listeners.add(l); return () => this.listeners.delete(l) }
  getSnapshot = () => this.state
  set(p: Pending | null, range?: Range) {
    if (!p && !this.state) return
    this.state = p
    const hl = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> }; Highlight?: new (...r: Range[]) => unknown })
    try {
      if (p && range && hl.Highlight && hl.CSS?.highlights) hl.CSS.highlights.set('chosen', new hl.Highlight(range.cloneRange()))
      else hl.CSS?.highlights?.delete('chosen')
    } catch { /* 色付けは補助。使えないブラウザでは何もしない */ }
    for (const l of this.listeners) l()
  }
}
export const pending = new PendingStore()
export function usePending() { return useSyncExternalStore(pending.subscribe, pending.getSnapshot) }
