import {readChecklistSort,taskLengthMinutes} from './checklistSortMode'
import { Fragment } from '@tiptap/pm/model'
import { Plugin, TextSelection } from '@tiptap/pm/state'

export const SORT_CHECKLISTS = 'sort-checklists-by-urgency'
export const SETTLE_CHECKLISTS = 'settle-checklist-edit'
export const CHECK_CHECKLISTS = 'check-checklist-item'
export function checklistSortPlugin() {
 let editorFocused = () => false
 let editable = () => true
 return new Plugin({
  view: view => {
   let destroyed = false
   editorFocused = () => view.hasFocus()
   editable = () => view.editable
   let timer:ReturnType<typeof setTimeout>|undefined
   let viewportHeight=window.visualViewport?.height??window.innerHeight
   const finish=(blur=false)=>{
    if(destroyed||!view.dom.getClientRects().length||Boolean(view.dom.closest('[data-checklist-active="false"]')))return
    if(blur&&view.dom.contains(document.activeElement))(document.activeElement as HTMLElement)?.blur()
    view.dispatch(view.state.tr.setMeta(SORT_CHECKLISTS,true).setMeta(SETTLE_CHECKLISTS,true))
   }
   const onBlur=()=>queueMicrotask(()=>{if(!view.dom.contains(document.activeElement))finish()})
   const onPointer=(event:PointerEvent)=>{
    if(!(event.target instanceof Element)||view.dom.contains(event.target)||event.target.closest('[role="slider"],.checklist-add-item'))return
    clearTimeout(timer);timer=setTimeout(()=>finish(!view.dom.contains(event.target as Node)),0)
   }
   const onChange=(event:Event)=>{if(event.target instanceof HTMLInputElement&&event.target.type==='checkbox')queueMicrotask(()=>finish())}
   const onViewport=()=>{const next=window.visualViewport?.height??window.innerHeight;if(next>viewportHeight+60)finish(true);viewportHeight=next}
   const onWindowBlur=()=>finish(true)
   view.dom.addEventListener('focusout',onBlur)
   view.dom.addEventListener('change',onChange,true)
   document.addEventListener('pointerup',onPointer,true)
   window.addEventListener('blur',onWindowBlur);window.addEventListener('planner-checklist-sort',onWindowBlur)
   window.addEventListener('resize',onViewport);window.visualViewport?.addEventListener('resize',onViewport)
   queueMicrotask(()=>{if(!destroyed)view.dispatch(view.state.tr.setMeta(SORT_CHECKLISTS,true))})
   return {destroy:()=>{destroyed=true;clearTimeout(timer);view.dom.removeEventListener('focusout',onBlur);view.dom.removeEventListener('change',onChange,true);document.removeEventListener('pointerup',onPointer,true);window.removeEventListener('blur',onWindowBlur);window.removeEventListener('planner-checklist-sort',onWindowBlur);window.removeEventListener('resize',onViewport);window.visualViewport?.removeEventListener('resize',onViewport)}}
  },
  appendTransaction(transactions, _old, state) {
   if (!editable()) return null
   if (!transactions.some(tr => tr.docChanged || tr.getMeta(SORT_CHECKLISTS))) return null
   // Finish entering both digits before moving the task out from under the input.
   const checking=transactions.some(tr=>tr.getMeta(CHECK_CHECKLISTS))
   if (!checking&&document.activeElement?.classList.contains('task-urgency')) return null
   if (editorFocused() && !transactions.some(tr => tr.getMeta(SORT_CHECKLISTS))) return null
   const tr = state.tr
   // Blank paragraphs can split one visual checklist into multiple taskList nodes.
   // Join only these adjacent sections; headings and nonempty text stay boundaries.
   const blocks: {node: typeof state.doc; pos: number}[] = []
   state.doc.forEach((node,pos) => blocks.push({node,pos}))
   for (let index = blocks.length - 1; index >= 0; index--) {
    if (blocks[index].node.type.name !== 'taskList') continue
    let first = index
    while (first > 0) {
     let previous = first - 1
     while (previous >= 0 && blocks[previous].node.type.name === 'paragraph' && blocks[previous].node.childCount === 0) previous--
     if (previous < 0 || blocks[previous].node.type.name !== 'taskList') break
     first = previous
    }
    if (first === index) continue
    const items: {node: typeof state.doc; start: number}[] = []
    for (let i = first; i <= index; i++) if (blocks[i].node.type.name === 'taskList') {
     blocks[i].node.forEach((node,offset) => items.push({node,start:blocks[i].pos + 1 + offset}))
    }
    const from = tr.mapping.map(blocks[first].pos)
    const to = tr.mapping.map(blocks[index].pos + blocks[index].node.nodeSize)
    let offset = 0
    let anchor: number | null = null, head: number | null = null
    for (const item of items) {
     const oldStart = tr.mapping.map(item.start)
     if (tr.selection.anchor >= oldStart && tr.selection.anchor < oldStart + item.node.nodeSize) anchor = from + 1 + offset + tr.selection.anchor - oldStart
     if (tr.selection.head >= oldStart && tr.selection.head < oldStart + item.node.nodeSize) head = from + 1 + offset + tr.selection.head - oldStart
     offset += item.node.nodeSize
    }
    const wasText = tr.selection instanceof TextSelection
    tr.replaceWith(from,to,blocks[first].node.copy(Fragment.fromArray(items.map(item=>item.node))))
    if (wasText && anchor !== null && head !== null) tr.setSelection(TextSelection.create(tr.doc,anchor,head))
    index = first
   }
   const positions: number[] = []
   tr.doc.descendants((node, pos) => { if (node.type.name === 'taskList') positions.push(pos) })
   const mappingStart = tr.mapping.maps.length
   for (const originalPos of positions.reverse()) {
    const pos = tr.mapping.slice(mappingStart).map(originalPos)
    const list = tr.doc.nodeAt(pos)
    if (!list) continue
    const items: { node: typeof list; offset: number }[] = []
    list.forEach((node, offset) => items.push({node, offset}))
    const movable = items.filter(item=>!item.node.attrs.entryDraft).sort((a,b) => Number(Boolean(a.node.attrs.checked))-Number(Boolean(b.node.attrs.checked)) || (readChecklistSort()==='length'?taskLengthMinutes(a.node.textContent,Number(document.querySelector(`[data-checklist-id="${a.node.attrs.checklistId}"]`)?.getAttribute('data-task-length')||'')||undefined)-taskLengthMinutes(b.node.textContent,Number(document.querySelector(`[data-checklist-id="${b.node.attrs.checklistId}"]`)?.getAttribute('data-task-length')||'')||undefined):readChecklistSort()==='time'?((Number(document.querySelector(`[data-checklist-id="${a.node.attrs.checklistId}"]`)?.getAttribute('data-scheduled-time')||'')||Infinity)-(Number(document.querySelector(`[data-checklist-id="${b.node.attrs.checklistId}"]`)?.getAttribute('data-scheduled-time')||'')||Infinity)):(b.node.attrs.urgency ?? -1) - (a.node.attrs.urgency ?? -1)))
    let movableIndex=0
    const sorted=items.map(item=>item.node.attrs.entryDraft?item:movable[movableIndex++])
    if (sorted.every((item, index) => item === items[index])) continue
    // Leave a newly inserted blank task in place until its text has been entered.
    if (!checking&&items.some(item => !item.node.attrs.entryDraft&&!item.node.textContent.trim() && tr.selection.from > pos + item.offset && tr.selection.from < pos + item.offset + item.node.nodeSize + 1)) continue
    const selection = tr.selection
    function movedPosition(position: number) {
     let offset = 0
     for (const item of sorted) {
      const start = pos + 1 + item.offset
      if (position >= start && position < start + item.node.nodeSize) return pos + 1 + offset + position - start
      offset += item.node.nodeSize
     }
     return null
    }
    const anchor = movedPosition(selection.anchor), head = movedPosition(selection.head)
    tr.replaceWith(pos + 1, pos + list.nodeSize - 1, Fragment.fromArray(sorted.map(item => item.node)))
    if (selection instanceof TextSelection && anchor !== null && head !== null) tr.setSelection(TextSelection.create(tr.doc, anchor, head))
   }
   return tr.docChanged ? tr : null
  },
 })
}
