import type { DragEvent } from 'react'
import { store } from '../store'

// コードの行をドラッグして、グループの上に落とすとそのグループへ移す
let dragging: string | null = null
let draggingGroup: string | null = null
const clear = () => { dragging = null; draggingGroup = null; document.body.classList.remove('dragging-code', 'dragging-group'); document.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over')) }

// グループの見出しをドラッグして、別のグループの上に落とすと、その位置へ並べ替える
export function groupDrag(name: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => { if ((e.target as HTMLElement).closest('input,button')) { e.preventDefault(); return } e.stopPropagation(); draggingGroup = name; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); document.body.classList.add('dragging-group') },
    onDragEnd: clear,
  }
}

export function codeDrag(id: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => { e.stopPropagation(); dragging = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); document.body.classList.add('dragging-code') },
    onDragEnd: () => { dragging = null; document.body.classList.remove('dragging-code'); document.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over')) },
  }
}

export function groupDrop(group: string) {
  return {
    onDragOver: (e: DragEvent) => { if (!dragging && (!draggingGroup || draggingGroup === group)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('drop-over') },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.classList.remove('drop-over') },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.currentTarget.classList.remove('drop-over')
      if (dragging) store.moveCodeToGroup(dragging, group)
      else if (draggingGroup) store.moveGroupTo(draggingGroup, group)
      clear()
    },
  }
}
