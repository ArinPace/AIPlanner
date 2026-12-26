import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {CHECKLIST_PAGE_TAG,checklistTagId,isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {completedTodoTasks,recurringTodoTasks} from './todo-completion.js'
import {validateFilesState,type PlannerTextFile} from '../src/lib/files.js'
import type {StoredState} from '../src/types.js'
import type {PlanningProfile} from '../src/lib/planning.js'
import {applyLinkedChecklistEdits,nearestChecklistOccurrence,reconcileCalendarChecklistNotes} from './checklist-edit-sync.js'
import {populateTagCalendarItems} from './tag-calendar-items.js'
import {repeatsWithAncestors} from '../src/lib/eventChecklist.js'
import {canonicalJson} from '../src/lib/canonicalJson.js'
import {checklistChanges} from '../src/lib/checklistItems.js'
export function removedChecklistItems(before:PlannerTextFile,after?:PlannerTextFile){
 const oldRows=checklistItems(before.content),nextRows=after?checklistItems(after.content):[],remaining=new Set(nextRows.flatMap(row=>row.id?[row.id]:[]))
 return oldRows.filter(row=>row.id?!remaining.has(row.id):(!after||nextRows.length<oldRows.length)&&!nextRows.some(next=>next.label===row.label)&&oldRows.filter(old=>old.label===row.label).length===1)
}
export function deleteLinkedChecklistTasks(calendar:StoredState,planning:PlanningProfile,before:PlannerTextFile,after?:PlannerTextFile,now=new Date().toISOString()){
 const removedRows=removedChecklistItems(before,after),deleted=new Set(removedRows.flatMap(row=>row.id?[row.id]:[]))
 const removedMirrorEvents=new Set((before.calendarItems||[]).filter(row=>!after||deleted.has(row.itemId)).flatMap(row=>row.eventIds))
 const removedSources={...before,content:removedRows.map(row=>`- [x] ${row.id?`[item:${row.id}] `:''}${row.label}`).join('\n')}
 const sourceTasks=completedTodoTasks({folders:[],files:[removedSources]},planning.tasks)
 const matches=(link:{noteId:string;itemId:string})=>link.noteId===before.id&&(!after||deleted.has(link.itemId))
 const removedIds=new Set<string>(),planningIds=new Set<string>(sourceTasks),parents=new Set<string>()
 const recurringIds=calendar.events.filter(event=>repeatsWithAncestors(event,calendar.events)&&(removedMirrorEvents.has(event.id)||event.checklistLinks?.some(matches)||Boolean(event.planning?.taskId&&sourceTasks.has(event.planning.taskId)))).map(event=>event.id)
 const excluded=new Map<string,string>()
 const preserved=new Set<string>()
 for(const row of removedRows){
  const rowTasks=completedTodoTasks({folders:[],files:[{...before,content:`- [x] ${row.id?`[item:${row.id}] `:''}${row.label}`}]},planning.tasks)
  const ids=calendar.events.filter(event=>before.calendarItems?.some(item=>item.itemId===row.id&&item.eventIds.includes(event.id))||event.checklistLinks?.some(link=>link.noteId===before.id&&link.itemId===row.id)||Boolean(event.planning?.taskId&&rowTasks.has(event.planning.taskId))).map(event=>event.id)
  if(!ids.some(id=>recurringIds.includes(id)))continue
  const slots=nearestChecklistOccurrence(calendar.events,ids,now),selected=new Set(slots.map(slot=>slot.event.id))
  for(const id of ids)if(!selected.has(id))preserved.add(id)
  for(const slot of slots)excluded.set(slot.event.id,new Date(slot.start.getTime()).toISOString())
 }
 let removedOccurrences=0
 let events=calendar.events.flatMap(event=>{
  if(!removedMirrorEvents.has(event.id)&&!event.checklistLinks?.some(matches)&&!(event.planning?.taskId&&sourceTasks.has(event.planning.taskId)))return [event]
  if(preserved.has(event.id))return [event]
  const remaining=(event.checklistLinks||[]).filter(link=>!matches(link))
  if(recurringIds.includes(event.id)){
   const start=excluded.get(event.id)
   if(!start)return [event]
   removedOccurrences++
   return [{...event,excludedStarts:[...new Set([...(event.excludedStarts||[]),start])]}]
  }
  const removingMirror=removedMirrorEvents.has(event.id)||event.checklistLinks?.some(link=>matches(link)&&link.calendarMirror)
  // A shared activity still belongs to the other explicitly linked tasks.
  if(!after&&!removingMirror&&remaining.some(link=>!link.calendarMirror))return [{...event,checklistLinks:remaining}]
  removedIds.add(event.id);if(event.folderId)parents.add(event.folderId);if(event.planning?.taskId)planningIds.add(event.planning.taskId)
  return []
 })
 let pruned=true
 while(pruned){pruned=false;events=events.filter(event=>{if(event.eventKind!=='folder'||!parents.has(event.id)||events.some(child=>child.folderId===event.id))return true;removedIds.add(event.id);if(event.folderId)parents.add(event.folderId);pruned=true;return false})}
 // Never remove a scheduling task still used by a surviving activity.
 for(const event of events)if(event.planning?.taskId)planningIds.delete(event.planning.taskId)
 return {calendar:{...calendar,events},planning:{...planning,tasks:planning.tasks.filter(task=>!planningIds.has(task.id))},removedEvents:removedIds.size+removedOccurrences}
}
async function workspace(username:string){return storage(await db().rpc('planner_event_check_context',{p_username:username})) as {calendar:{state:StoredState;revision:number};planning:{state:PlanningProfile;revision:number};filesRevision:number;notes:PlannerTextFile[]}}
export async function saveChecklistPage(username:string,note:PlannerTextFile,revision:number,remove=false,options:{tagName?:string;removeTag?:boolean}={}){
 for(let attempt=0;attempt<3;attempt++){
  const c=await workspace(username)
  if(c.filesRevision!==revision)throw new ApiError(409,'Your checklist changed. Reload before saving.')
  const old=c.notes.find(item=>item.id===note.id)
  if(remove&&(!old||!isCustomChecklistPage(old)))throw new ApiError(400,'Only custom checklist pages can be deleted.')
  if(!old&&!isCustomChecklistPage(note))throw new ApiError(400,'Create a custom checklist page.')
  let savedNote={...note},calendar=c.calendar.state
  if(options.tagName!==undefined){
   const {bindChecklistPage,checklistStorageName}=await import('./checklist-tag-pages.js')
   const id=old&&checklistTagId(old),bound=id?calendar.tags.find(tag=>tag.id===id):undefined
   const existing=bound||calendar.tags.find(tag=>tag.name.trim().toLowerCase()===options.tagName!.toLowerCase())
   if(existing&&c.notes.some(other=>other.id!==note.id&&checklistTagId(other)===existing.id))throw new ApiError(400,'A checklist page already uses that tag.')
   const tag=existing?{...existing,name:options.tagName}:{id:randomUUID(),name:options.tagName,color:note.color||'#1a73e8'}
   calendar={...calendar,tags:existing?calendar.tags.map(item=>item.id===existing.id?tag:item):[...calendar.tags,tag]}
   const metadata=await (await import('./files-transfer.js')).readFilesMetadata(username)
   savedNote=bindChecklistPage({...note,name:checklistStorageName(options.tagName,new Set(metadata.files.filter(other=>other.id!==note.id).map(other=>other.name.toLowerCase())))},tag,note.updatedAt)
  }
  validateFilesState({folders:savedNote.folderId?[{id:savedNote.folderId,name:'Parent',parentId:null,color:'#000000',labels:[],updatedAt:savedNote.updatedAt}]:[],files:remove?[]:[savedNote],documents:[]})
  const now=new Date().toISOString()
  const edited=old&&!remove?applyLinkedChecklistEdits(calendar,old,savedNote):calendar
  const result=old?deleteLinkedChecklistTasks(edited,c.planning.state,old,remove?undefined:savedNote,now):{calendar:edited,planning:c.planning.state,removedEvents:0}
  if(remove&&options.removeTag&&old){const id=checklistTagId(old);if(id)result.calendar={...result.calendar,tags:result.calendar.tags.filter(tag=>tag.id!==id),hiddenTagIds:result.calendar.hiddenTagIds.filter(tagId=>tagId!==id),events:result.calendar.events.map(event=>({...event,tagIds:event.tagIds.filter(tagId=>tagId!==id)}))}}
  // Removing a recurring row skips one date. Its row remains available for the next date.
  if(old&&!remove)for(const row of removedChecklistItems(old,savedNote))if(row.id&&!old.calendarItems?.some(item=>item.itemId===row.id&&item.generated)&&result.calendar.events.some(event=>repeatsWithAncestors(event,result.calendar.events)&&event.checklistLinks?.some(link=>link.noteId===old.id&&link.itemId===row.id))){savedNote={...savedNote,content:[savedNote.content,old.content.split('\n')[row.line]].filter(Boolean).join('\n'),richText:undefined,richTextSource:undefined}}
  if(remove)result.calendar={...result.calendar,events:result.calendar.events.map(event=>({...event,checklistLinks:event.checklistLinks?.filter(link=>link.noteId!==savedNote.id)}))}
  const notes=c.notes.filter(note=>!remove||note.id!==savedNote.id).map(note=>note.id===savedNote.id?savedNote:note)
  if(!old&&!remove)notes.push(savedNote)
  const reconciled=reconcileCalendarChecklistNotes(calendar,result.calendar,notes,now)
  const completion=await (await import('./event-checklist.js')).applyChecklistChanges(result.calendar,reconciled,old&&!remove?checklistChanges([old],[savedNote]):[],now)
  const completedNotes=reconciled.map(note=>completion.notes.find(saved=>saved.id===note.id)||note)
  const populated=populateTagCalendarItems(completion.calendar,completedNotes,now)
  const completed=completedTodoTasks({folders:[],files:populated.notes},result.planning.tasks),previouslyCompleted=completedTodoTasks({folders:[],files:c.notes},result.planning.tasks)
  const standing=recurringTodoTasks(populated.calendar.events,populated.notes,result.planning.tasks)
  result.planning={...result.planning,tasks:result.planning.tasks.map(task=>standing.has(task.id)?{...task,status:'todo' as const}:completed.has(task.id)?{...task,status:'done' as const}:previouslyCompleted.has(task.id)||completion.reopenTaskIds.includes(task.id)?{...task,status:'todo' as const}:task)}
  const changedNotes=populated.notes.filter(note=>canonicalJson(note)!==canonicalJson(c.notes.find(old=>old.id===note.id)))
  const response=await db().rpc('planner_commit_checklist_tag_pages',{p_username:username,p_files_revision:revision,p_calendar_revision:c.calendar.revision,p_planning_revision:c.planning.revision,p_notes:changedNotes,p_calendar:populated.calendar,p_planning:result.planning,p_remove_ids:remove?[savedNote.id]:[]})
  if(response.error){if(response.error.code==='P0001'&&attempt<2)continue;throw new ApiError(response.error.code==='P0001'?409:400,response.error.code==='P0001'?'Your workspace changed. Retry this edit.':response.error.message)}
  const saved=storage(response) as {filesRevision:number;calendarRevision:number}
  const source=(await import('./review-triggers.js')).taskListReviewSource(old,savedNote)
  if(source)storage(await db().rpc('planner_mark_review_event',{p_username:username,p_source:source,p_key:String(saved.filesRevision),p_payload:{noteId:savedNote.id,revision:saved.filesRevision}}))
  return {revision:saved.filesRevision,removedEvents:result.removedEvents,checksSynced:true,completionSummary:`Checklist saved. ${completion.eventIds.length} linked calendar block(s) synced.`,completionChangedFiles:changedNotes.some(note=>note.id!==savedNote.id)||canonicalJson(populated.notes.find(note=>note.id===savedNote.id))!==canonicalJson(savedNote)}
 }
 throw new ApiError(409,'Your workspace is busy. Retry this edit.')
}
export async function changeChecklistPage(username:string,input:unknown){
 const args=z.object({action:z.enum(['create','rename','delete']),id:z.string().uuid().optional(),name:z.string().trim().min(1).max(100).optional(),revision:z.number().int().nonnegative()}).strict().parse(input)
 const c=await workspace(username)
 if(c.filesRevision!==args.revision)throw new ApiError(409,'Checklists changed. Reload and retry.')
 const old=args.id?c.notes.find(note=>note.id===args.id):undefined
 if(args.action!=='create'&&(!old||!isCustomChecklistPage(old)))throw new ApiError(400,'Choose an existing tag checklist page.')
 if(args.name&&/^combined$/i.test(args.name))throw new ApiError(400,'Combined is reserved for the aggregate view.');
 if(args.action!=='delete'&&!args.name)throw new ApiError(400,'Enter a page name.')
 if(args.action==='create'&&c.notes.filter(isCustomChecklistPage).length>=100)throw new ApiError(400,'Use up to 100 custom checklist pages.')
 const note:PlannerTextFile=old?{...old,name:args.name||old.name,updatedAt:new Date().toISOString()}:{id:randomUUID(),folderId:null,name:args.name!,format:'note',tags:[CHECKLIST_PAGE_TAG],content:'',updatedAt:new Date().toISOString()}
 const saved=await saveChecklistPage(username,note,args.revision,args.action==='delete',args.action==='delete'?{removeTag:true}:{tagName:args.name!})
 return {ok:true,...saved,id:note.id}
}

export async function saveCalendarChecklistState(username:string,calendar:StoredState,revision:number){
 for(let attempt=0;attempt<3;attempt++){
  const c=await workspace(username)
  if(c.calendar.revision!==revision)throw new ApiError(409,'Your calendar changed. Reload before saving.')
  const now=new Date().toISOString(),notes=reconcileCalendarChecklistNotes(c.calendar.state,calendar,c.notes,now)
  let fileNames=notes.map(note=>note.name)
  if(calendar.tags.some(tag=>!notes.some(note=>checklistTagId(note)===tag.id))){const metadata=await (await import('./files-transfer.js')).readFilesMetadata(username);if(metadata.revision!==c.filesRevision)continue;fileNames=metadata.files.map(note=>note.name)}
  const populated=(await import('./checklist-tag-pages.js')).reconcileChecklistTagPages(calendar,c.planning.state,notes,fileNames,now)
  const changedNotes=populated.notes.filter(note=>canonicalJson(note)!==canonicalJson(c.notes.find(old=>old.id===note.id)))
  const remainingTasks=new Set(populated.calendar.events.flatMap(event=>event.planning?.taskId?[event.planning.taskId]:[])),removedTasks=new Set(c.calendar.state.events.filter(event=>event.planning?.taskId&&!remainingTasks.has(event.planning.taskId)&&!populated.calendar.events.some(next=>next.id===event.id)).map(event=>event.planning!.taskId!))
  const planning={...populated.planning,tasks:populated.planning.tasks.filter(task=>!removedTasks.has(task.id))}
  const response=await db().rpc('planner_commit_checklist_tag_pages',{p_username:username,p_calendar_revision:revision,p_files_revision:c.filesRevision,p_planning_revision:c.planning.revision,p_calendar:populated.calendar,p_notes:changedNotes,p_remove_ids:populated.removed,p_planning:planning})
  if(response.error){if(response.error.code==='P0001'&&attempt<2)continue;throw new ApiError(response.error.code==='P0001'?409:503,'Your calendar or checklist changed. Reload and retry.')}
  const saved=storage(response) as {calendarRevision:number;filesRevision:number}
  return {ok:true,revision:saved.calendarRevision,filesRevision:saved.filesRevision,completionChangedFiles:changedNotes.length>0||populated.removed.length>0,...(canonicalJson(populated.calendar)!==canonicalJson(calendar)?{calendar:{...populated.calendar,revision:saved.calendarRevision}}:{})}
 }
 throw new ApiError(409,'Your workspace is busy. Retry this edit.')
}
