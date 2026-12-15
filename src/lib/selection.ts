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

// 選択範囲が複数の発話にまたがるとき、発話ごとの範囲に分けて返す（質問と答え、相槌を挟んだ一続きの語りなど）
export function getSelectionSpans(textLength: (utterance_id: string) => number): SelectionSpan[] {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return []
  const range = sel.getRangeAt(0)
  const out: SelectionSpan[] = []
  const root = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE ? (range.commonAncestorContainer as Element) : range.commonAncestorContainer.parentElement
  const scope: Element | Document = root?.closest('[data-utt-text]')?.parentElement ?? root?.closest('.transcript') ?? document
  for (const el of Array.from(scope.querySelectorAll<HTMLElement>('[data-utt-text]'))) {
    if (!range.intersectsNode(el)) continue
    const uid = el.dataset.uttText!
    const len = textLength(uid)
    const r = document.createRange()
    r.selectNodeContents(el)
    let start = 0
    let end = len
    if (el.contains(range.startContainer)) {
      const pre = document.createRange()
      pre.selectNodeContents(el)
      pre.setEnd(range.startContainer, range.startOffset)
      start = pre.toString().length
    }
    if (el.contains(range.endContainer)) {
      const pre = document.createRange()
      pre.selectNodeContents(el)
      pre.setEnd(range.endContainer, range.endOffset)
      end = pre.toString().length
    }
    start = Math.max(0, Math.min(start, len))
    end = Math.max(0, Math.min(end, len))
    if (end > start) out.push({ utterance_id: uid, span: [start, end] })
  }
  return out
}

export function clearSelection() {
  window.getSelection()?.removeAllRanges()
}
