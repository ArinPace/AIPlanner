import {checklistItems} from '../src/lib/checklistItems.js'
import {expandEvents} from '../src/lib/recurrence.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {PlannerTextFile} from '../src/lib/files.js'

export const plainChecklistLabel=(value:string)=>value.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\\([\\`*_\[\]()#+.!<>|~-])/g,'$1')
const escaped=(value:string)=>value.replace(/([\\`*_\[\]<>])/g,'\\$1')
export function nearestChecklistOccurrence(events:CalendarEvent[],ids:string[],now:string){
 const byId=new Map(events.map(event=>[event.id,event])),needed=new Set(ids)
 for(const id of ids){let event=byId.get(id);while(event?.folderId&&!needed.has(event.folderId)){needed.add(event.folderId);event=byId.get(event.folderId)}}
 const sources=events.filter(event=>needed.has(event.id)),at=Date.parse(now)
 // Include active slots and sparse multi-year routines without expanding years of daily events.
 for(const days of [366,3660]){
  const slots=expandEvents(sources,new Date(at-86400000),new Date(at+days*86400000)).filter(slot=>ids.includes(slot.event.id)&&slot.end.getTime()>=at).sort((a,b)=>a.start.getTime()-b.start.getTime())
  if(slots.length)return slots.filter(slot=>slot.start.getTime()===slots[0].start.getTime())
 }
 return []
}

type RowEdit={title?:string;urgency?:number|null;checked?:boolean;remove?:boolean}
// Keep stable IDs, checkmarks, unrelated text and rich formatting when changing a linked label.
export function patchChecklistRows(note:PlannerTextFile,edits:Map<string,RowEdit>,now:string){
 const rows=checklistItems(note.content),byLine=new Map(rows.map(row=>[row.line,row]))
 const content=note.content.split('\n').flatMap((line,index)=>{
  const row=byLine.get(index),edit=row?.id?edits.get(row.id):undefined
  if(!edit)return [line]
  if(edit.remove)return []
  const prefix=line.match(/^(\s*(?:[-+*]|\d+[.)])\s+\[[ xX]\]\s+)/)![1]
  const urgency=edit.urgency===undefined?line.match(/\[urgency:(\d{1,2})\]/)?.[1]:edit.urgency
  return [(edit.checked===undefined?prefix:prefix.replace(/\[[ xX]\]/,edit.checked?'[x]':'[ ]'))+(urgency==null?'':`[urgency:${urgency}] `)+`[item:${row!.id}] `+(edit.title===undefined?row!.label:escaped(edit.title))]
 }).join('\n')
 if(content===note.content)return note
 let richText:string|undefined
 if(note.richText&&note.richTextSource===note.content){try{
  const doc=JSON.parse(note.richText)
  const visit=(node:any):any=>{
   const edit=node.type==='taskItem'?edits.get(node.attrs?.checklistId):undefined
   if(edit?.remove)return null
   if(edit){
    if(edit.checked!==undefined)node.attrs={...node.attrs,checked:edit.checked}
    if(edit.urgency!==undefined)node.attrs={...node.attrs,urgency:edit.urgency}
    const paragraph=node.content?.find((child:any)=>child.type==='paragraph')
    if(edit.title!==undefined&&paragraph)paragraph.content=[{type:'text',text:edit.title,...(paragraph.content?.[0]?.marks?{marks:paragraph.content[0].marks}:{})}]
   }
   if(node.content)node.content=node.content.map(visit).filter(Boolean)
   return node.type==='taskList'&&!node.content?.length?null:node
  }
  visit(doc);richText=JSON.stringify(doc)
 }catch{/* Markdown remains authoritative. */}}
 return {...note,content,richText,richTextSource:richText?content:undefined,updatedAt:now}
}

export function refreshRecurringChecklistRows(calendar:StoredState,notes:PlannerTextFile[],now:string){
 const byId=new Map(calendar.events.map(event=>[event.id,event]))
 const recurring=(event:CalendarEvent)=>{const seen=new Set<string>();let current:CalendarEvent|undefined=event;while(current&&!seen.has(current.id)){if(current.recurrence.frequency!=='none')return true;seen.add(current.id);current=current.folderId?byId.get(current.folderId):undefined}return false}
 return notes.map(note=>{
  const edits=new Map<string,RowEdit>()
  for(const row of checklistItems(note.content)){
   if(!row.id||note.calendarItems?.some(item=>item.itemId===row.id))continue
   const events=calendar.events.filter(event=>event.checklistLinks?.some(link=>link.noteId===note.id&&link.itemId===row.id&&!link.calendarMirror))
   if(!events.some(recurring)||events.some(event=>event.checklistLinks?.some(link=>link.noteId===note.id&&link.itemId===row.id&&link.completionReady===false)))continue
   const next=nearestChecklistOccurrence(calendar.events,events.map(event=>event.id),now)
   if(!next.length)continue
   const checked=next.every(slot=>slot.event.completedStarts?.some(start=>Date.parse(start)===slot.start.getTime()))
   if(checked!==row.checked)edits.set(row.id,{checked})
  }
  return edits.size?patchChecklistRows(note,edits,now):note
 })
}

export function applyLinkedChecklistEdits(calendar:StoredState,before:PlannerTextFile,after:PlannerTextFile){
 const rows=checklistItems(after.content),changes=new Map<string,RowEdit>()
 for(const old of checklistItems(before.content)){
  const row=old.id?rows.find(row=>row.id===old.id):undefined
  if(!row)continue
  const oldScore=before.content.split('\n')[old.line].match(/\[urgency:(\d{1,2})\]/)?.[1],score=after.content.split('\n')[row.line].match(/\[urgency:(\d{1,2})\]/)?.[1]
  const title=plainChecklistLabel(row.label)
  if(title&&title!==plainChecklistLabel(old.label)||score!==oldScore)changes.set(old.id!,{...(title&&title!==plainChecklistLabel(old.label)?{title}:{}),...(score!==oldScore?{urgency:score===undefined?null:Number(score)}:{})})
 }
 return {...calendar,events:calendar.events.map(event=>{
  const ids=new Set([...(event.checklistLinks||[]).filter(link=>link.noteId===before.id).map(link=>link.itemId),...(before.calendarItems||[]).filter(item=>item.eventIds.includes(event.id)).map(item=>item.itemId)])
  const edit=[...ids].map(id=>changes.get(id)).find(Boolean)
  return edit?{...event,...(edit.title===undefined?{}:{title:edit.title}),...(edit.urgency===undefined?{}:{urgency:edit.urgency})}:event
 })}
}

export function reconcileCalendarChecklistNotes(before:StoredState,after:StoredState,notes:PlannerTextFile[],now:string){
 const next=new Map(after.events.map(event=>[event.id,event])),edits=new Map<string,Map<string,RowEdit>>()
 for(const old of before.events){
  const event=next.get(old.id)
  for(const link of old.checklistLinks||[]){
   if(link.calendarMirror)continue // Generated tag rows are rebuilt from the calendar below.
   const note=notes.find(note=>note.id===link.noteId),row=note&&checklistItems(note.content).find(row=>row.id===link.itemId)
   if(!row)continue
   const remaining=after.events.filter(event=>event.checklistLinks?.some(other=>other.noteId===link.noteId&&other.itemId===link.itemId))
   const edit:RowEdit=!event&&!remaining.length?{remove:true}:event?{...(event.title!==old.title?{title:event.title}:{}),...(event.urgency!==old.urgency?{urgency:event.urgency??null}:{})}:{}
   if(!Object.keys(edit).length)continue
   const values=edits.get(link.noteId)||new Map<string,RowEdit>();values.set(link.itemId,{...values.get(link.itemId),...edit});edits.set(link.noteId,values)
  }
 }
 return notes.map(note=>edits.has(note.id)?patchChecklistRows(note,edits.get(note.id)!,now):note)
}
