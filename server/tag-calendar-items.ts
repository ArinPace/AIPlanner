import {randomUUID} from 'node:crypto'
import {checklistItems} from '../src/lib/checklistItems.js'
import {checklistTagId,isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {expandEvents} from '../src/lib/recurrence.js'
import {occurrenceChecked,repeatsWithAncestors} from '../src/lib/eventChecklist.js'
import {canonicalJson} from '../src/lib/canonicalJson.js'
import {refreshRecurringChecklistRows} from './checklist-edit-sync.js'
import type {PlannerTextFile} from '../src/lib/files.js'
import type {StoredState,Occurrence} from '../src/types.js'

export const tagTaskKey=(title:string)=>title.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
const rowLabel=(label:string)=>label.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\\([\\`*_\[\]()#+.!<>|~-])/g,'$1')

export function tagCalendarOccurrences(calendar:StoredState,note:PlannerTextFile,itemId:string){
 const entry=note.calendarItems?.find(row=>row.itemId===itemId)
 if(!entry)return []
 const start=Date.parse(entry.occurrenceStart),ids=new Set(entry.eventIds)
 return expandEvents(calendar.events,new Date(start-1),new Date(start+1)).filter(row=>ids.has(row.event.id)&&row.start.getTime()===start&&row.event.checklistLinks?.some(link=>link.calendarMirror&&link.noteId===note.id&&link.itemId===itemId))
}

// Calendar mirrors are views of existing activities, never new allocations.
export function populateTagCalendarItems(calendar:StoredState,notes:PlannerTextFile[],now:string){
 notes=refreshRecurringChecklistRows(calendar,notes,now)
 const at=new Date(now),from=new Date(at.getTime()-1),until=new Date(at.getTime()+366*86400000)
 const pages=notes.filter(isCustomChecklistPage),tagIds=new Set(pages.map(checklistTagId))
 const byId=new Map(calendar.events.map(event=>[event.id,event])),needed=new Set<string>()
 for(const event of calendar.events)if(event.eventKind!=='folder'&&event.tagIds.some(id=>tagIds.has(id))){
  let current:typeof event|undefined=event
  while(current&&!needed.has(current.id)){needed.add(current.id);current=current.folderId?byId.get(current.folderId):undefined}
 }
 const occurrences=expandEvents(calendar.events.filter(event=>needed.has(event.id)),from,until).filter(row=>row.event.eventKind!=='folder'&&row.event.title.trim())
 const represented=new Set(occurrences.map(row=>row.event.id))
 for(const event of calendar.events)if(needed.has(event.id)&&event.eventKind!=='folder'&&!represented.has(event.id)){
  if(!event.title.trim())continue
  if(!repeatsWithAncestors(event,calendar.events)){if(Date.parse(event.end)>=at.getTime())occurrences.push({event,start:new Date(event.start),end:new Date(event.end)});continue}
  const ancestry=[event],seen=new Set([event.id]);let root=event
  while(root.folderId&&byId.has(root.folderId)&&!seen.has(root.folderId)){root=byId.get(root.folderId)!;ancestry.push(root);seen.add(root.id)}
  const recurrence=root.recurrence
  const days=(recurrence.frequency==='yearly'?366:recurrence.frequency==='monthly'||recurrence.customMode==='monthdates'?31:recurrence.frequency==='weekly'||recurrence.frequency==='custom'?7:1)*recurrence.interval
  const expires=recurrence.until?Date.parse(recurrence.until+'T23:59:59Z'):NaN
  if(expires<at.getTime()-86400000)continue
  const anchor=expires<from.getTime()?expires:Date.parse(root.start)>until.getTime()?Date.parse(root.start):at.getTime()
  occurrences.push(...expandEvents(ancestry,new Date(anchor-(days*2+1)*86400000),new Date(anchor+(days*2+1)*86400000)).filter(row=>row.event.id===event.id))
 }
 const links=new Map<string,{noteId:string;itemId:string;calendarMirror:true}[]>()
 const updated=notes.map(note=>{
  if(!isCustomChecklistPage(note))return note
  const tag=checklistTagId(note),groups=new Map<string,Occurrence[]>()
  for(const row of occurrences)if(row.end.getTime()>=at.getTime()&&row.event.tagIds.includes(tag!)){
   const key=tagTaskKey(row.event.title),group=groups.get(key)||[];group.push(row);groups.set(key,group)
  }
  const rows=checklistItems(note.content),oldManaged=new Set((note.calendarItems||[]).filter(row=>row.generated).map(row=>row.itemId))
  const removed=new Set<number>(),assign=new Map<number,string>(),seen=new Map<string,typeof rows[number]>()
  for(const row of rows){
   if(row.id&&oldManaged.has(row.id)){removed.add(row.index);continue}
   const key=tagTaskKey(rowLabel(row.label))
   if(!key)continue
   if(seen.has(key)){removed.add(row.index);continue}
   seen.set(key,row)
  }
  const generated:{id:string;label:string;checked:boolean;urgency?:number}[]=[],metadata:NonNullable<PlannerTextFile['calendarItems']>=[],usedIds=new Set<string>()
  for(const [key,slots] of groups){
   slots.sort((a,b)=>a.start.getTime()-b.start.getTime())
   const first=slots.find(slot=>slot.end>=at)||slots[slots.length-1],eventIds=[...new Set(slots.map(slot=>slot.event.id))].sort()
   const nearest=slots.filter(slot=>slot.start.getTime()===first.start.getTime())
   const manual=seen.get(key)
   const previous=(note.calendarItems||[]).find(item=>{
    if(usedIds.has(item.itemId)||(!item.generated&&manual?.id!==item.itemId)||!item.eventIds.some(id=>eventIds.includes(id)))return false
    const original=rows.find(row=>row.id===item.itemId),oldKey=original?tagTaskKey(rowLabel(original.label)):''
    return !groups.has(oldKey)||oldKey===key
   })
   const candidate=manual?.id||previous?.itemId,itemId=candidate&&!usedIds.has(candidate)?candidate:randomUUID(),isGenerated=!manual
   usedIds.add(itemId)
   if(manual)assign.set(manual.index,itemId)
   else {
    generated.push({id:itemId,label:first.event.title.replace(/\s+/g,' ').trim(),checked:nearest.every(slot=>occurrenceChecked(slot.event,slot.start)),urgency:first.event.urgency??undefined})
   }
   metadata.push({itemId,eventIds,generated:isGenerated,occurrenceStart:new Date(first.start.getTime()).toISOString()})
   for(const id of new Set(nearest.map(slot=>slot.event.id))){const values=links.get(id)||[];values.push({noteId:note.id,itemId,calendarMirror:true});links.set(id,values)}
  }
  const removedLines=new Set(rows.filter(row=>removed.has(row.index)).map(row=>row.line)),assignedLines=new Map(rows.filter(row=>assign.has(row.index)).map(row=>[row.line,assign.get(row.index)!]))
  const generatedById=new Map(generated.map(row=>[row.id,row])),rowsByLine=new Map(rows.map(row=>[row.line,row])),emitted=new Set<string>()
  const markdown=(row:typeof generated[number])=>`- [${row.checked?'x':' '}] ${row.urgency==null?'':`[urgency:${row.urgency}] `}[item:${row.id}] ${row.label.replace(/([\\`*_\[\]<>])/g,'\\$1')}`
  const lines=note.content.split('\n').flatMap((line,index)=>{
   const previous=rowsByLine.get(index),row=previous?.id?generatedById.get(previous.id):undefined
   if(row){
    emitted.add(row.id)
    const score=line.match(/\[urgency:(\d{1,2})\]/)?.[1]
    return [previous!.checked===row.checked&&rowLabel(previous!.label)===row.label&&(score===undefined?undefined:Number(score))===row.urgency?line:markdown(row)]
   }
   if(removedLines.has(index))return []
   const id=assignedLines.get(index)
   return [id?(/\[item:[0-9a-f-]{36}\]/i.test(line)?line.replace(/\[item:[0-9a-f-]{36}\]/i,`[item:${id}]`):line.replace(/(\[[ xX]\]\s+)/,`$1[item:${id}] `)):line]
  })
  const additions=generated.filter(row=>!emitted.has(row.id)).map(markdown)
  const content=[lines.join('\n').trimEnd(),...additions].filter(Boolean).join('\n')
  if(content===note.content&&canonicalJson(metadata)===canonicalJson(note.calendarItems||[]))return note
  let richText:string|undefined
  if(note.richText&&note.richTextSource===note.content){
   try{
    const doc=JSON.parse(note.richText);let index=0
    const retainedRich=new Set<string>()
    const visit=(node:any):any=>{
     if(node.type==='taskItem'){
      const text=(value:any):string=>(value.text||'')+(value.content||[]).map(text).join('')
      if(!text(node).trim()&&!node.attrs?.checklistId&&node.attrs?.urgency==null)return null
      const position=index++
      const old=rows[position],replacement=old?.id?generatedById.get(old.id):undefined
      if(replacement){
       retainedRich.add(replacement.id);node.attrs={...node.attrs,checked:replacement.checked,checklistId:replacement.id,urgency:replacement.urgency??null}
       const paragraph=node.content?.find((child:any)=>child.type==='paragraph')
       if(paragraph&&text(paragraph)!==replacement.label)paragraph.content=[{type:'text',text:replacement.label}]
      }else if(removed.has(position)){if(node.content?.some((child:any)=>child.type==='taskList'))throw Error('Preserve nested task text through Markdown');return null}
      if(assign.has(position))node.attrs={...node.attrs,checklistId:assign.get(position)}
     }
     if(node.content)node.content=node.content.map(visit).filter(Boolean)
     return node.type==='taskList'&&!node.content?.length?null:node
    }
    visit(doc)
    const added=generated.filter(row=>!retainedRich.has(row.id))
    if(added.length)doc.content=[...(doc.content||[]),{type:'taskList',content:added.map(row=>({type:'taskItem',attrs:{checked:row.checked,checklistId:row.id,urgency:row.urgency??null},content:[{type:'paragraph',content:[{type:'text',text:row.label}]}]}))}]
    richText=JSON.stringify(doc)
   }catch{/* Fall back to the authoritative Markdown, preserving manual text. */}
  }
  return {...note,content,calendarItems:metadata,richText,richTextSource:richText?content:undefined,updatedAt:now}
 })
 const customIds=new Set(pages.map(note=>note.id))
 const events=calendar.events.map(event=>{
  const retained=(event.checklistLinks||[]).filter(link=>!link.calendarMirror||!customIds.has(link.noteId))
  const next=[...retained,...(links.get(event.id)||[])]
  return canonicalJson(next)===canonicalJson(event.checklistLinks||[])?event:{...event,checklistLinks:next}
 })
 return {calendar:{...calendar,events},notes:updated}
}
