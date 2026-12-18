import {checklistItems} from './checklistItems'
import {repeatsWithAncestors} from './eventChecklist'
import type {PlannerTextFile} from './files'
import type {CalendarEvent} from '../types'
export function previewChecklistCompletion(note:PlannerTextFile){
 const rows=checklistItems(note.content)
 const ids=rows.filter(row=>row.checked&&row.id&&rows.filter(other=>other.id===row.id).length===1).map(row=>row.id!)
 window.dispatchEvent(new CustomEvent('planner-checklist-preview',{detail:{noteId:note.id,itemIds:ids}}))
}
export function clearChecklistPreview(noteId:string){window.dispatchEvent(new CustomEvent('planner-checklist-preview',{detail:{noteId,itemIds:[]}}))}
export function previewCompletes(event:CalendarEvent,events:CalendarEvent[],notes:Map<string,string[]>){
 return event.eventKind!=='folder'&&!event.reminder&&!event.allDay&&!repeatsWithAncestors(event,events)&&Boolean(event.checklistLinks?.some(link=>notes.get(link.noteId)?.includes(link.itemId)))
}
