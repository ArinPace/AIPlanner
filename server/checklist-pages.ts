import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {CHECKLIST_PAGE_TAG,checklistTagId,isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {completedTodoTasks} from './todo-completion.js'
import {validateFilesState,type PlannerTextFile} from '../src/lib/files.js'
import type {StoredState} from '../src/types.js'
import type {PlanningProfile} from '../src/lib/planning.js'
export function removedChecklistItems(before:PlannerTextFile,after?:PlannerTextFile){
 const oldRows=checklistItems(before.content),nextRows=after?checklistItems(after.content):[],remaining=new Set(nextRows.flatMap(row=>row.id?[row.id]:[]))
 return oldRows.filter(row=>row.id?!remaining.has(row.id):(!after||nextRows.length<oldRows.length)&&!nextRows.some(next=>next.label===row.label)&&oldRows.filter(old=>old.label===row.label).length===1)
}
export function deleteLinkedChecklistTasks(calendar:StoredState,planning:PlanningProfile,before:PlannerTextFile,after?:PlannerTextFile){
 const removedRows=removedChecklistItems(before,after),deleted=new Set(removedRows.flatMap(row=>row.id?[row.id]:[]))
 const removedMirrorEvents=new Set((before.calendarItems||[]).filter(row=>!after||deleted.has(row.itemId)).flatMap(row=>row.eventIds))
 const removedSources={...before,content:removedRows.map(row=>`- [x] ${row.id?`[item:${row.id}] `:''}${row.label}`).join('\n')}
 const sourceTasks=completedTodoTasks({folders:[],files:[removedSources]},planning.tasks)
 const matches=(link:{noteId:string;itemId:string})=>link.noteId===before.id&&(!after||deleted.has(link.itemId))
 const removedIds=new Set<string>(),planningIds=new Set<string>(sourceTasks),parents=new Set<string>()
 let events=calendar.events.flatMap(event=>{
  if(!removedMirrorEvents.has(event.id)&&!event.checklistLinks?.some(matches)&&!(event.planning?.taskId&&sourceTasks.has(event.planning.taskId)))return [event]
  const remaining=(event.checklistLinks||[]).filter(link=>!matches(link))
  const removingMirror=removedMirrorEvents.has(event.id)||event.checklistLinks?.some(link=>matches(link)&&link.calendarMirror)
  // A shared activity still belongs to the other explicitly linked tasks.
  if(!removingMirror&&remaining.some(link=>!link.calendarMirror))return [{...event,checklistLinks:remaining}]
  removedIds.add(event.id);if(event.folderId)parents.add(event.folderId);if(event.planning?.taskId)planningIds.add(event.planning.taskId)
  return []
 })
 let pruned=true
 while(pruned){pruned=false;events=events.filter(event=>{if(event.eventKind!=='folder'||!parents.has(event.id)||events.some(child=>child.folderId===event.id))return true;removedIds.add(event.id);if(event.folderId)parents.add(event.folderId);pruned=true;return false})}
 // Never remove a scheduling task still used by a surviving activity.
 for(const event of events)if(event.planning?.taskId)planningIds.delete(event.planning.taskId)
 return {calendar:{...calendar,events},planning:{...planning,tasks:planning.tasks.filter(task=>!planningIds.has(task.id))},removedEvents:removedIds.size}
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
  const result=old?deleteLinkedChecklistTasks(calendar,c.planning.state,old,remove?undefined:savedNote):{calendar,planning:c.planning.state,removedEvents:0}
  if(remove&&options.removeTag&&old){const id=checklistTagId(old);if(id)result.calendar={...result.calendar,tags:result.calendar.tags.filter(tag=>tag.id!==id),hiddenTagIds:result.calendar.hiddenTagIds.filter(tagId=>tagId!==id),events:result.calendar.events.map(event=>({...event,tagIds:event.tagIds.filter(tagId=>tagId!==id)}))}}
  const response=await db().rpc('planner_commit_checklist_page',{p_username:username,p_files_revision:revision,p_calendar_revision:c.calendar.revision,p_planning_revision:c.planning.revision,p_note:savedNote,p_calendar:result.calendar,p_planning:result.planning,p_delete:remove})
  if(response.error){if(response.error.code==='P0001'&&attempt<2)continue;throw new ApiError(response.error.code==='P0001'?409:400,response.error.code==='P0001'?'Your workspace changed. Retry this edit.':response.error.message)}
  const saved=storage(response) as {filesRevision:number;calendarRevision:number}
  return {revision:saved.filesRevision,removedEvents:result.removedEvents}
 }
 throw new ApiError(409,'Your workspace is busy. Retry this edit.')
}
export async function changeChecklistPage(username:string,input:unknown){
 const args=z.object({action:z.enum(['create','rename','delete']),id:z.string().uuid().optional(),name:z.string().trim().min(1).max(100).optional(),revision:z.number().int().nonnegative()}).strict().parse(input)
 const c=await workspace(username)
 if(c.filesRevision!==args.revision)throw new ApiError(409,'Checklists changed. Reload and retry.')
 const old=args.id?c.notes.find(note=>note.id===args.id):undefined
 if(args.action!=='create'&&(!old||!isCustomChecklistPage(old)))throw new ApiError(400,'The three default pages cannot be renamed or deleted.')
 if(args.name&&/^(combined|tasks|work|to[ -]?do)$/i.test(args.name))throw new ApiError(400,'Choose a name different from the default pages.');
 if(args.action!=='delete'&&!args.name)throw new ApiError(400,'Enter a page name.')
 if(args.action==='create'&&c.notes.filter(isCustomChecklistPage).length>=100)throw new ApiError(400,'Use up to 100 custom checklist pages.')
 const note:PlannerTextFile=old?{...old,name:args.name||old.name,updatedAt:new Date().toISOString()}:{id:randomUUID(),folderId:null,name:args.name!,format:'note',tags:[CHECKLIST_PAGE_TAG],content:'',updatedAt:new Date().toISOString()}
 const saved=await saveChecklistPage(username,note,args.revision,args.action==='delete',args.action==='delete'?{removeTag:true}:{tagName:args.name!})
 return {ok:true,...saved,id:note.id}
}
