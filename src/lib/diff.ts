// 2つの文字列の違う部分を [共通の先頭, 旧の変更部, 新の変更部, 共通の末尾] に分ける（提案の表示用）
export function splitDiff(a: string, b: string): { pre: string; oldMid: string; newMid: string; suf: string } {
  let pre = 0
  const max = Math.min(a.length, b.length)
  while (pre < max && a[pre] === b[pre]) pre += 1
  let suf = 0
  while (suf < max - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf += 1
  return { pre: a.slice(0, pre), oldMid: a.slice(pre, a.length - suf), newMid: b.slice(pre, b.length - suf), suf: a.slice(a.length - suf) }
}
