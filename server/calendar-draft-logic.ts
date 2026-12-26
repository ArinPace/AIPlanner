import {ApiError} from './api-error.js'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {eventPatch} from './event-schema.js'
import {removeCalendarItems} from './calendar-removal.js'
import {expandEvents} from '../src/lib/recurrence.js'
import {validateCalendarEdits} from '../src/lib/calendarEditRules.js'
import {resizeWidgetOccurrence,verifyFreeTimeRequest} from '../src/lib/widgetTaskFeedback.js'
import {eventType} from '../src/lib/eventType.js'
import {normalizeEventFolders,validateEventFolders} from '../src/lib/eventFolders.js'
import {fixedEventPayload} from './fixed-event-payload.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {Stage} from './calendar-staging.js'
type Remote=Record<string,any>
export function sameGoogleEvent(a:Remote,b:Remote){
 const time=(v:any)=>v?.date|| (v?.dateTime?new Date(v.dateTime).toISOString():null)
 return (a.summary||'')===(b.summary||'')&&(a.description||'')===(b.description||'')&&time(a.start)===time(b.start)&&time(a.end)===time(b.end)&&JSON.stringify([...(a.recurrence||[])].sort())===JSON.stringify([...(b.recurrence||[])].sort())
}
export function sourceCalendarIssues(calendar:StoredState,sources:NonNullable<Stage['payload']['google']['sources']>){
 return sources.flatMap(source=>stageIssues(calendar,{events:source.events,mappings:[],timeMin:'',timeMax:''}).filter(issue=>issue.id.startsWith('google-overlap:')).map(issue=>({...issue,id:'source:'+source.accountId+':'+issue.id,message:source.identity+': '+issue.message})))
}
export function stageIssues(calendar:StoredState,google:Stage['payload']['google']){
 const issues:Stage['payload']['issues']=[]
 const fixed=calendar.events.filter(e=>e.eventKind!=='folder'&&eventType(e,calendar.tags)==='fixed')
 for(const mapping of google.mappings){
  const event=fixed.find(e=>e.id===mapping.local_id),remote=google.events.find(e=>e.id===mapping.remote_id)
  if(!event)issues.push({id:'removed:'+mapping.local_id,message:'Local fixed event was removed or reclassified. Review authorized removal; original adopted Google events are preserved.'})
  else if(!remote||remote.status==='cancelled')issues.push({id:'missing:'+event.id,message:'Linked Google event is missing/cancelled. Decide whether the commitment should be restored or the internal plan corrected.'})
  else if(!sameGoogleEvent(fixedEventPayload(event),remote))issues.push({id:'different:'+event.id,message:'Planner and linked Google event differ. Review both; preserve verified manual edits rather than choosing a side blindly.'})
 }
 const linked=new Set(google.mappings.map(m=>m.remote_id))
 for(const remote of google.events.filter(e=>!linked.has(e.id)&&e.status!=='cancelled')){
  const start=remote.start?.dateTime,end=remote.end?.dateTime
  if(!start||!end)continue
  for(const event of fixed.filter(e=>!e.allDay&&!e.reminder)){
   if(Date.parse(event.start)>=Date.parse(end)||Date.parse(event.end)<=Date.parse(start))continue
   const sameTime=Date.parse(event.start)===Date.parse(start)&&Date.parse(event.end)===Date.parse(end)
   if(sameTime&&sameGoogleEvent(fixedEventPayload(event),remote))continue
   issues.push({id:'google-overlap:'+event.id+':'+remote.id,message:'An unlinked Google event overlaps this fixed base event: '+event.title+' / '+(remote.summary||remote.id)+'. Reconcile duplicates, details, or actual timing conflicts before publishing.'})
  }
 }
 // Expand the complete tree so folder recurrence and inherited exclusions apply.
 const candidates=fixed.filter(e=>!e.allDay&&!e.reminder),ids=new Set(candidates.map(e=>e.id))
 if(candidates.length){
  const start=Date.parse(google.timeMin),end=Date.parse(google.timeMax)
  const from=new Date(Number.isFinite(start)?start:Math.min(...candidates.map(e=>Date.parse(e.start))))
  const until=new Date(Number.isFinite(end)?end:Math.max(...candidates.map(e=>Date.parse(e.end)))+1)
  // Only fixed events and their ancestors can affect fixed-event conflicts.
  // Expanding unrelated planned routines for every replayed edit is costly.
  const byId=new Map(calendar.events.map(event=>[event.id,event])),required=new Set(ids)
  for(const event of candidates){
   let parent=event.folderId
   const visited=new Set<string>()
   while(parent&&!visited.has(parent)){
    visited.add(parent);required.add(parent);parent=byId.get(parent)?.folderId
   }
  }
  const timed=expandEvents(calendar.events.filter(event=>required.has(event.id)),from,until).filter(o=>ids.has(o.event.id)).sort((a,b)=>a.start.getTime()-b.start.getTime()),seen=new Set<string>()
  for(let i=0;i<timed.length;i++)for(let j=i+1;j<timed.length&&timed[j].start<timed[i].end;j++){
   if(timed[i].event.id===timed[j].event.id)continue
   const pair=[timed[i].event.id,timed[j].event.id].sort(),id='overlap:'+pair.join(':')
   if(seen.has(id))continue;seen.add(id)
   issues.push({id,message:'Fixed occurrences overlap at '+timed[j].start.toISOString()+': '+timed[i].event.title+' / '+timed[j].event.title+'. Verify whether this is intentional.'})
  }
 }
 return issues
}
export function stageSummary(stage:Stage){return {id:stage.id,version:stage.version,status:stage.status,baseRevision:stage.base_revision,approvedRevision:stage.approved_revision,accountId:stage.account_id,issues:stage.payload.issues,resolutions:stage.payload.resolutions,calendarEvents:stage.payload.calendar.events.length,googleEvents:stage.payload.google.events.length+(stage.payload.google.sources||[]).reduce((n,s)=>n+s.events.length,0),sourceAccounts:(stage.payload.google.sources||[]).map(({accountId,identity,events})=>({accountId,identity,events:events.length,readOnly:true})),widgetFeedback:stage.payload.widgetFeedback||[],googleDecisions:stage.payload.googleDecisions||{},googleWindow:{timeMin:stage.payload.google.timeMin,timeMax:stage.payload.google.timeMax},googleReviewSkipped:stage.payload.google.reviewSkipped===true,coverage:stage.payload.google.reviewSkipped?'Google checks skipped by your setting. Planner revision, task coverage, folder and internal conflict checks still apply.':'Google series/occurrences in the stated window plus every linked Google event; internal overlap checks expand recurrence and folder exclusions within the stated window; Google overlap hints still require explicit recurrence review.',download:'/api/calendar/staging.json'}}
export const widgetFeedbackSchema=z.object({id:z.string().uuid(),task:z.object({id:z.string().min(1).max(500),title:z.string().max(300),start:z.number().finite(),end:z.number().finite(),planningTaskId:z.string().max(100).optional(),sourceEventId:z.string().max(100).optional()}),remainingMinutes:z.number().int().nonnegative(),done:z.boolean(),reportedAt:z.number().finite(),requestedEnd:z.number().finite().optional(),kind:z.literal('fillFreeTime').optional()})
const draftPatch=z.object(eventPatch).omit({revision:true,activityType:true,bufferForEventId:true,planningLocked:true})

export function applyLocalStageEdit(stage:Stage,args:{id:string;version:number;events?:unknown[];widgetFeedback?:unknown;removeIds?:string[];removalScope?:'event'|'series'|'occurrence';occurrenceStart?:string;userConfirmed?:boolean;resolutions?:{issueId:string;decision:string;googleAction?:'restore'|'preserve_cancelled'}[]},createdIds?:string[]){
 if(!stage||stage.id!==args.id||stage.version!==args.version||stage.status!=='draft')throw new ApiError(409,'Read the current staging ID/version before editing.')
 if(createdIds&&createdIds.length!==(args.events||[]).filter(event=>!(event as {id?:string}).id).length)throw new ApiError(400,'Draft creation IDs do not match the saved edits.')
 if(args.widgetFeedback){
  const feedback=widgetFeedbackSchema.parse(args.widgetFeedback)
  if(!stage.payload.widgetFeedback?.some(f=>f.id===feedback.id)){
   const change=feedback.kind==='fillFreeTime'?{events:stage.payload.calendar.events,result:verifyFreeTimeRequest(stage.payload.calendar.events,stage.payload.calendar.tags,feedback)}:resizeWidgetOccurrence(stage.payload.calendar.events,feedback,stage.payload.calendar.tags)
   stage.payload.calendar.events=change.events
   const completedTask=feedback.done?stage.payload.calendar.events.find(e=>e.id===change.result.eventId)?.planning?.taskId:undefined
   if(completedTask&&completedTask===feedback.task.planningTaskId){
    stage.payload.calendar.events=stage.payload.calendar.events.filter(e=>!(e.planning?.taskId===completedTask&&e.recurrence.frequency==='none'&&Date.parse(e.start)>=feedback.reportedAt*1000))
   }
   stage.payload.widgetFeedback=[...(stage.payload.widgetFeedback||[]),feedback].slice(-200)
   stage.payload.calendar.resolvedWidgetFeedbackIds=[...new Set([...(stage.payload.calendar.resolvedWidgetFeedbackIds||[]),feedback.id])].slice(-200)
   stage.payload.issues.push({id:'widget-feedback:'+feedback.id,message:'Review the complete schedule for this widget request, including its requested duration/completion, downstream work, travel, recovery and recurrence/folder membership. '+change.result.note})
  }
 }
 if(args.removeIds?.length){
  stage.payload.calendar=removeCalendarItems(stage.payload.calendar,args.removeIds,'events',args.removalScope||'event',args.occurrenceStart)
 }
 const editedIds:string[]=[]
 for(const input of args.events||[]){
  const patch=draftPatch.parse(input),old=patch.id?stage.payload.calendar.events.find(e=>e.id===patch.id):undefined
  if(patch.id&&!old)throw new ApiError(404,'Draft event not found. Omit id to add an event.')
  const event={description:'',allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null},...old,...patch,id:old?.id||(createdIds?.shift()||randomUUID())} as CalendarEvent
  if(!old&&stage.payload.calendar.events.some(value=>value.id===event.id))throw new ApiError(400,'A generated draft event ID already exists.')
  if(!event.title||!event.start||!event.end||Date.parse(event.end)<Date.parse(event.start)||event.tagIds.some(id=>!stage.payload.calendar.tags.some(t=>t.id===id)))throw new ApiError(400,'Draft events need a title, valid start/end, and existing tag IDs.')
  if(event.recurrence.until&&(!Number.isFinite(Date.parse(event.recurrence.until))||event.recurrence.until<event.start.slice(0,10)))throw new ApiError(400,'Recurrence end must be valid and on/after its start.')
  if(event.reminder&&!event.allDay)event.end=new Date(Date.parse(event.start)+1).toISOString()
  validateCalendarEdits([event],old?[old]:[])
  if(old)Object.assign(old,event);else stage.payload.calendar.events.push(event)
  editedIds.push(event.id)
 }
 stage.payload.calendar.events=normalizeEventFolders(stage.payload.calendar.events);validateEventFolders(stage.payload.calendar.events)
 // Retain original issues as a review checklist even after correcting their fields.
 for(const issue of [...stageIssues(stage.payload.calendar,stage.payload.google),...sourceCalendarIssues(stage.payload.calendar,stage.payload.google.sources||[])])if(!stage.payload.issues.some(i=>i.id===issue.id))stage.payload.issues.push(issue)
 for(const resolution of args.resolutions||[]){
  if(!stage.payload.issues.some(i=>i.id===resolution.issueId)||resolution.decision.trim().length<10)throw new ApiError(400,'Provide a specific resolution for an existing issue.')
  if(resolution.googleAction){
   if(!resolution.issueId.startsWith('missing:'))throw new ApiError(400,'Google cancellation actions apply only to missing linked Google events.')
   const decisions=stage.payload.googleDecisions||={}
   decisions[resolution.issueId.slice('missing:'.length)]=resolution.googleAction
  }
  stage.payload.resolutions[resolution.issueId]=resolution.decision.trim()
 }

 return {...stageSummary({...stage,version:stage.version+1}),localStage:{...stage,version:stage.version+1},savedEvents:editedIds.map(id=>stage.payload.calendar.events.find(event=>event.id===id||event.mergedEventIds?.includes(id))).map(event=>event?{id:event.id,title:event.title,start:event.start,end:event.end,eventKind:event.eventKind||'event',folderId:event.folderId||null}:null)}
}
export function readLocalStage(stage:Stage,section='summary',offset=0,limit=100){
 const items=section==='google'?[...stage.payload.google.events.map(e=>({...e,accountId:stage.account_id,exportTarget:true})),...(stage.payload.google.sources||[]).flatMap(source=>source.events.map(e=>({...e,accountId:source.accountId,accountIdentity:source.identity,exportTarget:false})))]:stage.payload.calendar.events
 return section==='summary'?{...stageSummary(stage),tags:stage.payload.calendar.tags,mappings:stage.payload.google.mappings}:{...stageSummary(stage),items:items.slice(offset,offset+limit),total:items.length,offset,hasMore:offset+limit<items.length}
}
