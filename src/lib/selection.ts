// 発話本文内の文字範囲の選択を [start, end] に変換する
export interface SelectionSpan {
  utterance_id: string
  span: [number, number]
}

export function getSelectionSpan(): SelectionSpan | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  const node = range.commonAncestorContainer
  const el = (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)?.closest('[data-utt-text]') as HTMLElement | null
  if (!el) return null
  const uid = el.dataset.uttText!
  const pre = document.createRange()
  pre.selectNodeContents(el)
  pre.setEnd(range.startContainer, range.startOffset)
  const start = pre.toString().length
  const len = range.toString().length
  if (len <= 0) return null
  return { utterance_id: uid, span: [start, start + len] }
}

export function clearSelection() {
  window.getSelection()?.removeAllRanges()
}
