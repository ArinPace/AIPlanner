import {checklistTagId} from '../src/lib/checklistPages.js'
import {tagCalendarOccurrences} from './tag-calendar-items.js'
import {nearestChecklistOccurrence} from './checklist-edit-sync.js'
import {restoreLinkedChecklistItem} from './checklist-link-recovery.js'
import {expandEvents} from '../src/lib/recurrence.js'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {DEFAULT_PLANNING,type PlanningProfile} from '../src/lib/planning.js'
import {checklistItems,type ChecklistChange} from '../src/lib/checklistItems.js'
import {checklistLeaves,occurrenceChecked,repeatsWithAncestors} from '../src/lib/eventChecklist.js'
import {completedTodoTasks,recurringTodoTasks} from './todo-completion.js'
import type {PlannerTextFile} from '../src/lib/files.js'
import type {Occurrence,StoredState} from '../src/types.js'
const iso=z.string().datetime({offset:true})
const linkArgs=z.object({calendarRevision:z.number().int().nonnegative(),filesRevision:z.number().int().nonnegative(),noteId:z.string().min(1).max(100),itemIndex:z.number().int().nonnegative(),itemText:z.string().min(1).max(2000),eventIds:z.array(z.string().min(1).max(100)).min(1).max(200),replaceLinks:z.boolean().optional(),completionReady:z.boolean().optional()}).strict()
const doneArgs=z.object({revision:z.number().int().nonnegative(),eventId:z.string().min(1).max(100),occurrenceStart:iso,checked:z.boolean().optional()}).strict()
// Preserve all rich formatting: change the target task item's attributes, not its document.
function patchNote(note:PlannerTextFile,index:number,itemId:string,checked:boolean|undefined,now:string){
 const copy=structuredClone(note),rows=checklistItems(copy.content),row=rows[index]
 if(!row)throw new ApiError(409,'Checklist changed. Read it before linking.')
 const lines=copy.content.split('\n');let line=lines[row.line]
 if(!row.id)line=line.replace(/(\[[ xX]\]\s+(?:\[urgency:\d{1,2}\]\s*)?)/,`$1[item:${itemId}] `)
 if(checked!==undefined)line=line.replace(/^(\s*(?:[-+*]|\d+[.)])\s+\[)[ xX](\])/,'$1'+(checked?'x':' ')+'$2')
 lines[row.line]=line;copy.content=lines.join('\n')
 if(copy.richText&&copy.richTextSource===note.content){
  type RichNode={type:string;text?:string;attrs?:Record<string,unknown>;content?:RichNode[]}
  const doc=JSON.parse(copy.richText) as RichNode,tasks:RichNode[]=[]
  const walk=(node:RichNode)=>{if(node.type==='taskItem')tasks.push(node);for(const child of node.content||[])walk(child)};walk(doc)
  const exact=tasks.filter(node=>node.attrs?.checklistId===itemId)
  if(exact.length>1)throw new ApiError(409,'Duplicate checklist item IDs in the note document. Repair this note before completing it.')
  // Blank entry drafts have no Markdown checklist row. Never count them as
  // another task, and prefer the stable ID over the visible/sorted position.
  const hasLabel=(node:RichNode):boolean=>Boolean(node.text?.trim()||node.type==='image'||node.content?.some(child=>child.type!=='taskList'&&hasLabel(child)))
  const target=exact[0]||tasks.filter(node=>hasLabel(node)||node.attrs?.urgency!=null||node.attrs?.checklistId)[index]
  if(!target)throw new ApiError(409,'Checklist document changed. Reload this note before completing it.')
  target.attrs={...target.attrs,checklistId:itemId,...(checked===undefined?{}:{checked})}
  copy.richText=JSON.stringify(doc);copy.richTextSource=copy.content
 }
 if(copy.content!==note.content||copy.richText!==note.richText||copy.richTextSource!==note.richTextSource)copy.updatedAt=now
 return copy
}
export function linkChecklistBlocks(calendar:StoredState,note:PlannerTextFile,args:z.infer<typeof linkArgs>,now=new Date().toISOString()){
 const rows=checklistItems(note.content),row=rows[args.itemIndex]
 if(!row||row.label!==args.itemText)throw new ApiError(409,'The selected checklist row changed. Read its current index and label.')
 if(row.id&&rows.filter(item=>item.id===row.id).length!==1)throw new ApiError(409,'Duplicate checklist item IDs; correct the note before linking.')
 const events=structuredClone(calendar.events),selected=events.filter(e=>args.eventIds.includes(e.id))
 if(selected.length!==new Set(args.eventIds).size||selected.some(e=>e.eventKind==='folder'||e.reminder||e.allDay))throw new ApiError(400,'Link existing timed activity blocks, not folders or reminders.')
 const itemId=row.id||randomUUID(),link={noteId:note.id,itemId,...(args.completionReady===undefined?{}:{completionReady:args.completionReady})}
 for(const event of selected){const tag=checklistTagId(note);if(tag&&!event.tagIds.includes(tag))event.tagIds.push(tag);const old=event.checklistLinks?.find(l=>l.noteId===note.id&&l.itemId===itemId);if(!args.replaceLinks&&old){if(args.completionReady!==undefined)old.completionReady=args.completionReady;continue}event.checklistLinks=[...(args.replaceLinks?[]:event.checklistLinks||[]).filter(old=>old.noteId!==note.id||old.itemId!==itemId),link]}
 return {calendar:{...calendar,events},note:patchNote(note,args.itemIndex,itemId,undefined,now),itemId,linked:selected.length}
}
export function completeChecklistBlocks(calendar:StoredState,notes:PlannerTextFile[],args:z.infer<typeof doneArgs>,now=new Date().toISOString()){
 const copy=structuredClone(calendar),start=new Date(args.occurrenceStart),leaves=checklistLeaves(copy.events,args.eventId,start)
 if(!leaves.length)throw new ApiError(409,'Done is available for one-off activities linked to Work or To-do.')
 return completeLeaves(copy,notes,leaves,args.checked!==false,now)
}
function completeLeaves(copy:StoredState,notes:PlannerTextFile[],leaves:Occurrence[],checked:boolean,now:string){
 const links=new Map(leaves.flatMap(item=>item.event.checklistLinks||[]).map(link=>[link.noteId+':'+link.itemId,link]))
 for(const link of links.values()){
  const note=notes.find(n=>n.id===link.noteId),matches=note&&checklistItems(note.content).filter(row=>row.id===link.itemId)
  if(!matches||matches.length!==1)throw new ApiError(409,'A linked checklist item was removed or changed. Ask Main Chat to repair its link; nothing was checked off.')
 }
 let changed=false
 for(const leaf of leaves)if(occurrenceChecked(leaf.event,leaf.start)!==checked){leaf.event.completedStarts=checked?[...(leaf.event.completedStarts||[]),new Date(leaf.start.getTime()).toISOString()]:(leaf.event.completedStarts||[]).filter(value=>Date.parse(value)!==leaf.start.getTime());changed=true}
 const updates=new Map<string,PlannerTextFile>(),progress=[]
 for(const link of links.values()){
  const required=copy.events.filter(e=>e.eventKind!=='folder'&&e.checklistLinks?.some(l=>l.noteId===link.noteId&&l.itemId===link.itemId))
  const blocked=required.some(e=>e.checklistLinks?.some(l=>l.noteId===link.noteId&&l.itemId===link.itemId&&l.completionReady===false))
  const recurring=required.some(e=>repeatsWithAncestors(e,copy.events))
  const completed=required.filter(e=>!repeatsWithAncestors(e,copy.events)&&occurrenceChecked(e,new Date(e.start))).length
  const note=updates.get(link.noteId)||notes.find(n=>n.id===link.noteId)!,row=checklistItems(note.content).find(r=>r.id===link.itemId)!
  const mirror=link.calendarMirror?tagCalendarOccurrences(copy,note,link.itemId):[]
  const dated=mirror.length?mirror:recurring&&!blocked?nearestChecklistOccurrence(copy.events,required.map(event=>event.id),now):[]
  const mirrorChecked=dated.length?dated.every(slot=>occurrenceChecked(slot.event,slot.start)):undefined
  const done=mirrorChecked??(!recurring&&!blocked&&completed===required.length)
  if(done&&!row.checked){updates.set(note.id,patchNote(note,row.index,link.itemId,true,now));changed=true}
  if((mirrorChecked===false||(!checked&&mirrorChecked===undefined))&&row.checked){updates.set(note.id,patchNote(note,row.index,link.itemId,false,now));changed=true}
  progress.push({...link,completed,total:required.length,checked:mirrorChecked??(checked&&(row.checked||done)),recurring,blocked})
 }
 return {calendar:copy,notes:[...updates.values()],progress,changed,blocks:leaves.length}
}
// Checking a parent checklist item is explicit completion of every linked
// one-off block, including past blocks, using the exact calendar Done behavior.
export function completeCheckedChecklistBlocks(calendar:StoredState,notes:PlannerTextFile[],now=new Date().toISOString()){
 const checked=new Set<string>()
 for(const note of notes){const rows=checklistItems(note.content);for(const row of rows)if(row.checked&&row.id&&rows.filter(other=>other.id===row.id).length===1)checked.add(note.id+':'+row.id)}
 const copy=structuredClone(calendar)
 const leaves=copy.events.filter(event=>event.eventKind!=='folder'&&!event.reminder&&!event.allDay&&!repeatsWithAncestors(event,copy.events)&&event.checklistLinks?.some(link=>checked.has(link.noteId+':'+link.itemId))).map(event=>({event,start:new Date(event.start),end:new Date(event.end)}))
 return completeLeaves(copy,notes,leaves,true,now)
}
async function recoverMissingLinks(username:string,notes:PlannerTextFile[],leaves:{event:import('../src/types.js').CalendarEvent}[]){
 const restored=new Map<string,PlannerTextFile>()
   for(const link of new Map(leaves.flatMap(leaf=>leaf.event.checklistLinks||[]).map(link=>[link.noteId+':'+link.itemId,link])).values()){
    const note=restored.get(link.noteId)||notes.find(note=>note.id===link.noteId)
    if(!note||checklistItems(note.content).some(row=>row.id===link.itemId))continue
    const history=storage(await db().from('planner_note_history').select('before').eq('username',username).eq('note_id',link.noteId).filter('before->>content','like','%[item:'+link.itemId+']%').order('id',{ascending:false}).limit(1).maybeSingle())
    if(history?.before){const repaired=restoreLinkedChecklistItem(note,history.before as PlannerTextFile,link.itemId);if(repaired)restored.set(note.id,repaired)}
   }
 return restored
}
function preserveRecoveredNotes(result:ReturnType<typeof completeChecklistBlocks>,restored:Map<string,PlannerTextFile>){
 if(restored.size){result.notes=[...restored.values()].map(note=>result.notes.find(saved=>saved.id===note.id)||note).concat(result.notes.filter(note=>!restored.has(note.id)));result.changed=true}
 return result
}
export function applyChecklistChanges(calendar:StoredState,notes:PlannerTextFile[],changes:ChecklistChange[],now=new Date().toISOString()){
 let current=structuredClone(calendar),currentNotes=structuredClone(notes),changed=false
 const updated=new Map<string,PlannerTextFile>(),eventIds=new Set<string>(),reopenTaskIds=new Set<string>()
 let items=0
 for(const change of changes){
  const note=currentNotes.find(note=>note.id===change.noteId),rows=note?checklistItems(note.content).filter(row=>row.id===change.itemId):[]
  // A concurrent edit wins; never replay a stale toggle over it.
  if(rows.length!==1||rows[0].checked!==change.checked)continue
  const mirror=note?tagCalendarOccurrences(current,note,change.itemId):[]
  const required=current.events.filter(event=>event.eventKind!=='folder'&&!event.reminder&&!event.allDay&&event.checklistLinks?.some(link=>link.noteId===change.noteId&&link.itemId===change.itemId))
  const recurring=required.filter(event=>repeatsWithAncestors(event,current.events))
  const leaves=mirror.length?mirror:[...required.filter(event=>!repeatsWithAncestors(event,current.events)).map(event=>({event,start:new Date(event.start),end:new Date(event.end)})),...nearestChecklistOccurrence(current.events,recurring.map(event=>event.id),now)]
  if(!leaves.length)continue
  const result=completeLeaves(current,currentNotes,leaves,change.checked,now)
  current=result.calendar;changed ||= result.changed;items++
  for(const leaf of leaves){eventIds.add(leaf.event.id);if(!change.checked&&leaf.event.planning?.taskId)reopenTaskIds.add(leaf.event.planning.taskId)}
  for(const saved of result.notes){updated.set(saved.id,saved);currentNotes=currentNotes.map(note=>note.id===saved.id?saved:note)}
 }
 return {calendar:current,notes:[...updated.values()],changed,eventIds:[...eventIds],reopenTaskIds:[...reopenTaskIds],items}
}
export async function syncCheckedChecklistBlocks(username:string,changes?:ChecklistChange[]){
 for(let attempt=0;attempt<4;attempt++){
  let c:Awaited<ReturnType<typeof context>>
  try{c=await context(username)}catch(error){if(error instanceof ApiError&&error.status===404)return;throw error}
  const explicit=applyChecklistChanges(c.calendar.state,c.notes,changes||[])
  const currentNotes=c.notes.map(note=>explicit.notes.find(saved=>saved.id===note.id)||note)
  const checked=new Set(currentNotes.flatMap(note=>checklistItems(note.content).filter(row=>row.checked&&row.id).map(row=>note.id+':'+row.id)))
  const leaves=explicit.calendar.events.filter(event=>event.eventKind!=='folder'&&!event.reminder&&!event.allDay&&!repeatsWithAncestors(event,explicit.calendar.events)&&event.checklistLinks?.some(link=>checked.has(link.noteId+':'+link.itemId))).map(event=>({event}))
  const restored=changes?new Map<string,PlannerTextFile>():await recoverMissingLinks(username,currentNotes,leaves)
  const result=changes?{calendar:explicit.calendar,notes:explicit.notes,changed:explicit.changed}:preserveRecoveredNotes(completeCheckedChecklistBlocks(explicit.calendar,currentNotes.map(note=>restored.get(note.id)||note)),restored)
  result.notes=[...new Map([...explicit.notes,...result.notes].map(note=>[note.id,note])).values()]
  result.changed ||= explicit.changed
  const checkedCount=(changes||[]).filter(change=>change.checked).length,uncheckedCount=(changes||[]).filter(change=>!change.checked).length
  const summary=changes?.length?`${checkedCount?`${checkedCount} checklist item(s) checked. `:''}${uncheckedCount?`${uncheckedCount} checklist item(s) reopened. `:''}${explicit.eventIds.length} linked calendar block(s) synced.`:undefined
  if(!result.changed&&!changes?.length)return {calendarRevision:c.calendar.revision,filesRevision:c.filesRevision,notesChanged:false,summary}
  const reopenedSources=(changes||[]).filter(change=>!change.checked).flatMap(change=>{
   const note=currentNotes.find(note=>note.id===change.noteId),row=note&&checklistItems(note.content).find(row=>row.id===change.itemId)
   return note&&row&&!row.checked?[{...note,content:`- [x] [item:${change.itemId}] ${row.label}`}]:[]
  })
  const reopenTaskIds=[...new Set([...explicit.reopenTaskIds,...completedTodoTasks({folders:[],files:reopenedSources},c.planning.profile.tasks)])]
  try{const saved=await commit(username,c,result.calendar,result.notes,true,reopenTaskIds);return {...saved,notesChanged:result.notes.length>0,summary}}catch(error){if(!(error instanceof ApiError)||error.status!==409||attempt===3)throw error}
 }
}

async function context(username:string){
 const result=await db().rpc('planner_event_check_context',{p_username:username})
 if(result.error){console.error('Checklist context read failed',{code:result.error.code});throw new ApiError(result.error.code==='P0002'?404:503,result.error.code==='P0002'?'Canonical Work/To-do workspace not found.':'Could not read current completion links. Retry after the current save finishes.')}
 const row=storage(result) as {calendar:{state:StoredState;revision:number};planning:{state:PlanningProfile;revision:number};filesRevision:number;notes:PlannerTextFile[]}
 return {calendar:row.calendar,planning:{rawState:row.planning.state,profile:{...structuredClone(DEFAULT_PLANNING),...row.planning.state},revision:Number(row.planning.revision)},filesRevision:row.filesRevision,notes:row.notes}
}

async function commit(username:string,c:Awaited<ReturnType<typeof context>>,calendar:StoredState,notes:PlannerTextFile[],syncTasks=false,reopenTaskIds:string[]=[],userInitiated=false){
 const files={folders:[],files:c.notes.map(n=>notes.find(v=>v.id===n.id)||n)}
 const profile=structuredClone(c.planning.profile),stored=structuredClone(c.planning.rawState)
 if(syncTasks){const done=completedTodoTasks(files,profile.tasks),before=completedTodoTasks({folders:[],files:c.notes},profile.tasks),standing=recurringTodoTasks(calendar.events,files.files,profile.tasks);for(const task of profile.tasks){if(standing.has(task.id))task.status='todo';else if(done.has(task.id))task.status='done';else if(reopenTaskIds.includes(task.id)||before.has(task.id))task.status='todo'}}
 if(syncTasks&&JSON.stringify(profile.tasks)!==JSON.stringify(c.planning.profile.tasks))stored.tasks=profile.tasks
 const {data,error}=await db().rpc(userInitiated&&notes.length?'planner_commit_user_event_checks':'planner_commit_event_checks',{p_username:username,p_calendar_revision:c.calendar.revision,p_files_revision:c.filesRevision,p_planning_revision:c.planning.revision,p_calendar:calendar,p_notes:notes,p_planning:stored})
 if(error){console.error('Checklist transaction failed',{code:error.code});throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?'Your calendar or checklist changed. Refresh and retry.':error.code==='57014'?'Saving this batch timed out. Read current state and retry with fewer event IDs.':'Could not save completion. Read current state before retrying.'+(error.code&&/^[A-Z0-9]{5,8}$/.test(error.code)?' ['+error.code+']':''))}
 return data as {calendarRevision:number;filesRevision:number}
}
export async function readChecklistLinks(username:string,noteId:string){const c=await context(username),note=c.notes.find(n=>n.id===noteId);if(!note)throw new ApiError(404,'Choose Tasks, Work, or a custom checklist page.');return {calendarRevision:c.calendar.revision,filesRevision:c.filesRevision,noteId,items:checklistItems(note.content),calendarItems:note.calendarItems||[]}}
export async function linkEventChecklist(username:string,input:unknown){
 const args=linkArgs.parse(input),c=await context(username)
 if(c.calendar.revision!==args.calendarRevision||c.filesRevision!==args.filesRevision)throw new ApiError(409,'Calendar or Files changed. Read current revisions.')
 const note=c.notes.find(n=>n.id===args.noteId);if(!note)throw new ApiError(404,'Choose Tasks, Work, or a custom checklist page.')
 const result=linkChecklistBlocks(c.calendar.state,note,args);const saved=await commit(username,c,result.calendar,[result.note]);return {saved:true,...saved,itemId:result.itemId,linked:result.linked}
}
export async function completeEventChecklist(
 username: string,
 input: unknown,
 widget?: {feedbackId: string; expectedEnd: number},
 userInitiated=false,
) {
 const args = doneArgs.parse(input)
 for (let attempt = 0; attempt < 4; attempt++) {
  const c = await context(username)
  if (!widget && attempt === 0 && c.calendar.revision !== args.revision) {
   throw new ApiError(409, 'Calendar changed. Retry this completion.')
  }
  const start = new Date(args.occurrenceStart)
  const widgetOccurrence = widget
   ? expandEvents(c.calendar.state.events, new Date(start.getTime() - 1), new Date(widget.expectedEnd * 1000 + 1))
      .find(item => item.event.id === args.eventId && item.start.getTime() === start.getTime())
   : undefined
  if (widget && (!widgetOccurrence || widgetOccurrence.event.eventKind === 'folder'
      || widgetOccurrence.event.allDay || widgetOccurrence.event.reminder
      || Math.abs(widgetOccurrence.end.getTime() - widget.expectedEnd * 1000) > 1000)) {
   throw new ApiError(409, 'This widget activity changed. Refresh the widget before completing it.')
  }
  const leaves = checklistLeaves(c.calendar.state.events, args.eventId, new Date(args.occurrenceStart))
  let result: ReturnType<typeof completeChecklistBlocks>
  if (leaves.length) {
   const restored=await recoverMissingLinks(username,c.notes,leaves)
   result = preserveRecoveredNotes(completeChecklistBlocks(c.calendar.state,c.notes.map(note=>restored.get(note.id)||note),args),restored)
  } else if (widget) {
   const calendar = structuredClone(c.calendar.state)
   const event = calendar.events.find(item => item.id === args.eventId)!
   const changed = !occurrenceChecked(event, start)
   if (changed) event.completedStarts = [...(event.completedStarts || []), start.toISOString()]
   result = {calendar, notes: [], progress: [], changed, blocks: 1}
  } else {
   throw new ApiError(409, 'Done is available for one-off activities linked to Work or To-do.')
  }
  if (widget) {
   if (!result.calendar.resolvedWidgetFeedbackIds?.includes(widget.feedbackId)) {
    result.calendar.resolvedWidgetFeedbackIds = [...(result.calendar.resolvedWidgetFeedbackIds || []), widget.feedbackId].slice(-200)
    result.changed = true
   }
  }
  if (!result.changed) return {saved: true, duplicate: true, revision: c.calendar.revision, progress: result.progress}
  try {
   const saved = await commit(username, c, result.calendar, result.notes, true,args.checked===false?leaves.flatMap(leaf=>leaf.event.planning?.taskId?[leaf.event.planning.taskId]:[]):[],userInitiated||!!widget)
   return {saved: true, revision: saved.calendarRevision, progress: result.progress, blocks: result.blocks}
  } catch (error) {
   if (!(error instanceof ApiError) || error.status !== 409 || attempt === 3) throw error
  }
 }
 throw new ApiError(409, 'The calendar is busy. Retry this completion.')
}
export function registerEventChecklistTools(add:(name:string,description:string,schema:z.ZodRawShape,scope:string,readOnly:boolean,execute:(args:any)=>Promise<unknown>)=>void,username:string){
 add('planner_complete_event','Perform the calendar Done action for one linked one-off activity occurrence. Read the calendar first and pass its revision and exact occurrenceStart. Updates linked Work/To-do only after all required linked blocks are completed; recurring maintenance never completes automatically. Folders cannot be completed. Already completed events replay safely. Read calendar/checklist state back; do not infer completed work from elapsed time.',doneArgs.shape,'planner:write',false,async args=>{const row=await (await import('./planner-workspace.js')).calendarRow(username);if(row.state.events.find(e=>e.id===args.eventId)?.eventKind==='folder')throw new ApiError(400,'Complete individual events, not folders.');return completeEventChecklist(username,args)})
 add('planner_checklist_read','Read stable checklist IDs, row indices, labels, checked state and current calendar/Files revisions for Tasks, Work, or a custom checklist page. calendarItems identifies auto-maintained calendar mirrors, not new planning obligations; preserve those links. Use before explicitly linking blocks; never guess from similar titles.',{noteId:z.string().min(1).max(100)},'planner:read',true,args=>readChecklistLinks(username,args.noteId))
 add('planner_link_event_checklist','Link every real required homework/preparation/To-do activity block to its exact Work or To-do checklist row. Read checklist first; pass exact itemText and itemIndex plus both revisions. The tool installs an invisible stable item ID, preserving formatting. Multiple blocks can share a row; the Done button checks the parent only when ALL linked non-recurring blocks are done. Link all required blocks before use, not just the current one. Set completionReady=false on a parent with unscheduled/unknown required steps or prerequisite-only work; those blocks can record progress but cannot complete the parent. Only set true for every linked block once its complete required work is accounted for, not merely a booking/research prerequisite. Reuse the existing canonical checklist row; do not copy the same task into both Work and To-do merely to link it. Link both only when they are distinct obligations with their own completion criteria. Preserve item markers on note rewrites. The linked activity inherits its checklist page calendar tag. No date/time or checkmarks change. Folders are containers: link their real children. Recurring blocks, including children of repeating folders, complete only the selected dated occurrence and never the entire standing routine.',linkArgs.shape,'planner:write',false,args=>linkEventChecklist(username,args))
}
