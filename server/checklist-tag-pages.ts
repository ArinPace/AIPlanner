import {randomUUID} from 'node:crypto'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {CHECKLIST_PAGE_TAG,CHECKLIST_TAG_PREFIX,checklistTagId,isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {deleteLinkedChecklistTasks} from './checklist-pages.js'
import {populateTagCalendarItems} from './tag-calendar-items.js'
import {canonicalJson} from '../src/lib/canonicalJson.js'
import type {PlannerTextFile} from '../src/lib/files.js'
import type {StoredState,Tag} from '../src/types.js'
import type {PlanningProfile} from '../src/lib/planning.js'
export function checklistStorageName(name:string,names:Set<string>,current?:string){
 const base=name.replace(/[/\\\u0000-\u001f]/g,' — ').replace(/\s+/g,' ').trim().slice(0,85)||'Checklist'
 let candidate=base,index=1
 while(names.has(candidate.toLowerCase())&&candidate!==current)candidate=base+' checklist'+(index++>1?' '+index:'')
 names.add(candidate.toLowerCase());return candidate
}
export function bindChecklistPage(note:PlannerTextFile,tag:Tag,now:string){
 const tags=[...new Set([...(note.tags||[]).filter(value=>!/^tag:[0-9a-f-]{36}$/i.test(value)),CHECKLIST_TAG_PREFIX+tag.id])]
 if(note.color===tag.color&&JSON.stringify(note.tags)===JSON.stringify(tags))return note
 return {...note,tags,color:tag.color,updatedAt:now}
}
export function reconcileChecklistTagPages(calendar:StoredState,planning:PlanningProfile,notes:PlannerTextFile[],fileNames:string[],now=new Date().toISOString()){
 let current=structuredClone(calendar),profile=structuredClone(planning)
 const tags=[...current.tags],updates:PlannerTextFile[]=[],removed:string[]=[],used=new Set<string>(),names=new Set(fileNames.map(name=>name.toLowerCase()))
 for(const original of notes){
  const id=checklistTagId(original),existing=id?tags.find(tag=>tag.id===id):undefined
  // A deleted custom calendar tag removes its paired page, using the same
  // task deletion rules, rather than resurrecting the deleted category.
  if(id&&!existing&&isCustomChecklistPage(original)){
   const result=deleteLinkedChecklistTasks(current,profile,original);current={...result.calendar,events:result.calendar.events.map(event=>({...event,checklistLinks:event.checklistLinks?.filter(link=>link.noteId!==original.id)}))};profile=result.planning;removed.push(original.id);continue
  }
  let tag=existing
  if(!tag){const aliases=original.systemRole==='todo'?['to-do','to do','todo','tasks']:original.systemRole==='work'?['work']:[original.name.toLowerCase()];tag=tags.find(tag=>!used.has(tag.id)&&aliases.includes(tag.name.trim().toLowerCase()))}
  if(!tag){tag={id:randomUUID(),name:original.systemRole==='todo'?'Tasks':original.name,color:original.color||(original.systemRole==='todo'?'#d50000':'#1a73e8')};tags.push(tag)}
  used.add(tag.id);updates.push(bindChecklistPage(original,tag,now))
 }
 for(const tag of tags){if(used.has(tag.id))continue
  if(updates.filter(isCustomChecklistPage).length>=100)throw new ApiError(400,'Use up to 100 tag checklist pages.')
  updates.push({id:randomUUID(),name:checklistStorageName(tag.name,names),format:'note',folderId:null,tags:[CHECKLIST_PAGE_TAG,CHECKLIST_TAG_PREFIX+tag.id],color:tag.color,content:'',updatedAt:now});used.add(tag.id)
 }
 const byNote=new Map(updates.map(note=>[note.id,checklistTagId(note)!]))
 const events=current.events.map(event=>{const inherited=(event.checklistLinks||[]).flatMap(link=>!link.calendarMirror&&byNote.has(link.noteId)?[byNote.get(link.noteId)!]:[]);const tagIds=[...new Set([...event.tagIds,...inherited])];return tagIds.length===event.tagIds.length?event:{...event,tagIds}})
 const populated=populateTagCalendarItems({...current,tags,events},updates,now)
 return {...populated,planning:profile,removed}
}
export async function syncChecklistTagPages(username:string){
 for(let attempt=0;attempt<4;attempt++){
  const c=storage(await db().rpc('planner_event_check_context',{p_username:username})) as {calendar:{state:StoredState;revision:number};planning:{state:PlanningProfile;revision:number};filesRevision:number;notes:PlannerTextFile[]}
  let names=c.notes.map(note=>note.name)
  // Only a new page needs the full filename inventory to avoid naming collisions.
  if(c.calendar.state.tags.some(tag=>!c.notes.some(note=>checklistTagId(note)===tag.id))){
   const metadata=await (await import('./files-transfer.js')).readFilesMetadata(username)
   if(metadata.revision!==c.filesRevision)continue
   names=metadata.files.map(note=>note.name)
  }
  const result=reconcileChecklistTagPages(c.calendar.state,c.planning.state,c.notes,names)
  const changedNotes=result.notes.filter(note=>canonicalJson(note)!==canonicalJson(c.notes.find(old=>old.id===note.id)))
  const changedCalendar=canonicalJson(result.calendar)!==canonicalJson(c.calendar.state)
  if(!changedNotes.length&&!result.removed.length&&!changedCalendar)return {changed:false,calendarRevision:c.calendar.revision,filesRevision:c.filesRevision}
  const saved=await db().rpc('planner_commit_checklist_tag_pages',{p_username:username,p_calendar_revision:c.calendar.revision,p_files_revision:c.filesRevision,p_planning_revision:c.planning.revision,p_calendar:result.calendar,p_notes:changedNotes,p_remove_ids:result.removed,p_planning:result.planning})
  if(saved.error){
   if(saved.error.code==='P0001'){if(attempt<3)continue;throw new ApiError(409,'Checklists changed during tag import. Please retry.')}
   console.error('Tag checklist sync failed',{code:saved.error.code||'storage_error'})
   throw new ApiError(503,'Could not sync tag checklist pages. Please retry.')
  }
  const revisions=storage(saved) as {calendarRevision:number;filesRevision:number}
  return {changed:true,...revisions,...(changedCalendar?{calendar:{...result.calendar,revision:revisions.calendarRevision}}:{})}
 }
 throw new ApiError(409,'Checklists changed during tag import. Please retry.')
}
