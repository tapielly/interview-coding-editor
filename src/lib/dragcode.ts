import type { DragEvent } from 'react'
import { store } from '../store'

// コードの行をドラッグして、グループの上に落とすとそのグループへ移す
let dragging: string | null = null

export function codeDrag(id: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => { dragging = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); document.body.classList.add('dragging-code') },
    onDragEnd: () => { dragging = null; document.body.classList.remove('dragging-code'); document.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over')) },
  }
}

export function groupDrop(group: string) {
  return {
    onDragOver: (e: DragEvent) => { if (!dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('drop-over') },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.classList.remove('drop-over') },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.currentTarget.classList.remove('drop-over')
      if (dragging) store.moveCodeToGroup(dragging, group)
      dragging = null
      document.body.classList.remove('dragging-code')
    },
  }
}
