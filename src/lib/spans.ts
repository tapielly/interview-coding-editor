// 本文を編集したとき、タグの文字範囲（span）を追従させる。
// 変更前後の共通の先頭・末尾を求め、変更部分と重なる範囲は変更部分に合わせて伸縮させる。
export function adjustSpan(span: [number, number], oldText: string, newText: string): [number, number] | null {
  if (oldText === newText) return span
  let pre = 0
  const max = Math.min(oldText.length, newText.length)
  while (pre < max && oldText[pre] === newText[pre]) pre += 1
  let suf = 0
  while (suf < max - pre && oldText[oldText.length - 1 - suf] === newText[newText.length - 1 - suf]) suf += 1
  const oldEnd = oldText.length - suf // 変更部分（旧）は [pre, oldEnd)
  const newEnd = newText.length - suf // 変更部分（新）は [pre, newEnd)
  const delta = newEnd - oldEnd
  const [s, e] = span
  if (e <= pre) return [s, e] // 変更より前
  if (s >= oldEnd) return [s + delta, e + delta] // 変更より後
  // 変更部分と重なる：始点は変更前なら据え置き、終点は変更後に合わせてずらす
  const ns = Math.min(s, pre)
  const ne = e >= oldEnd ? e + delta : Math.min(e, newEnd)
  if (ne <= ns) return null
  return [ns, Math.min(ne, newText.length)]
}
