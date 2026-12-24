import {isCustomChecklistPage} from '../src/lib/checklistPages.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {ApiError,db,json,body} from './cloud.js'
import {storage} from './mcp-auth.js'
import type {FilesState,PlannerTextFile} from '../src/lib/files.js'
function reviewableListContent(file:PlannerTextFile){
 if(!file.richText||file.richTextSource!==file.content)return file.content.trim()
 try{
  const drafts:boolean[]=[]
  const visit=(node:any,parentDraft=false)=>{const draft=parentDraft||node.attrs?.entryDraft===true;if(node.type==='taskItem')drafts.push(draft);for(const child of node.content||[])visit(child,draft)}
  visit(JSON.parse(file.richText))
  const rows=checklistItems(file.content)
  if(drafts.length!==rows.length)return file.content.trim()
  const omitted=new Set(rows.filter((_,index)=>drafts[index]).map(row=>row.line))
  return file.content.split('\n').filter((_,index)=>!omitted.has(index)).join('\n').trim()
 }catch{return file.content.trim()}
}
function reviewFingerprint(file:PlannerTextFile|undefined,urgentOnly:boolean){
 if(!file)return JSON.stringify([[],urgentOnly?'':[]])
 const content=reviewableListContent(file),rows=checklistItems(content),lines=content.split('\n')
 const plain=(text:string)=>text.replace(/\[item:[^\]]+\]\s*/g,'').replace(/\[urgency:\d{1,2}\]\s*/g,'').replace(/[*_`~#]/g,'').replace(/\s+/g,' ').trim()
 const tasks=rows.filter(row=>!urgentOnly||Number(lines[row.line].match(/\[urgency:(\d{1,2})\]/)?.[1]||0)>85).map(row=>JSON.stringify([row.checked,Number(lines[row.line].match(/\[urgency:(\d{1,2})\]/)?.[1]||0),plain(row.label)])).sort()
 const taskLines=new Set(rows.map(row=>row.line))
 return JSON.stringify([tasks,urgentOnly?'':lines.filter((_,index)=>!taskLines.has(index)).map(plain).filter(Boolean)])
}
export function taskListReviewSource(before:PlannerTextFile|undefined,after:PlannerTextFile):'task'|'work'|null{
 const source=after.systemRole==='work'||after.name==='Work'&&after.folderId===null?'work':isCustomChecklistPage(after)||after.systemRole==='todo'||after.format==='note'&&/^to[ -]?do(?: list)?$/i.test(after.name.trim())?'task':null
 if(!source)return null
 if(reviewFingerprint(before,source==='task')===reviewFingerprint(after,source==='task'))return null
 return source
}
export function workspaceReviewEvents(before:FilesState,after:FilesState){return after.files.flatMap(file=>{const source=taskListReviewSource(before.files.find(old=>old.id===file.id),file);return source?[{source,noteId:file.id}]:[]})}
export function authorizeReviewTick(request:Request){
 const secret=process.env.CRON_SECRET||'',stamp=request.headers.get('x-planner-timestamp')||'',signature=request.headers.get('x-planner-signature')||''
 const hash=(value:string)=>createHash('sha256').update(value).digest()
 const bearer=secret&&timingSafeEqual(hash(request.headers.get('authorization')||''),hash('Bearer '+secret))
 const signed=secret&&/^\d{13}$/.test(stamp)&&Math.abs(Date.now()-Number(stamp))<120000&&timingSafeEqual(hash(signature),hash(createHmac('sha256',secret).update(stamp).digest('hex')))
 if(!bearer&&!signed)throw new ApiError(401,'Unauthorized.')
}
export async function reviewTriggerSettings(username:string,input?:unknown){
 if(input!==undefined){const settings=z.object({taskUpdates:z.boolean().optional(),gmail:z.boolean().optional()}).strict().parse(input);storage(await db().from('planner_review_triggers').upsert({username,...(settings.taskUpdates===undefined?{}:{task_updates:settings.taskUpdates}),...(settings.gmail===undefined?{}:{gmail:settings.gmail}),updated_at:new Date().toISOString()},{onConflict:'username'}))}
 const row=storage(await db().from('planner_review_triggers').select('task_updates,gmail,sequence,dispatched_sequence,ready_at,last_job_id').eq('username',username).maybeSingle())
 const gmail=storage(await db().from('planner_gmail_cursors').select('account_id,history_id,next_check_at,error,updated_at').eq('username',username))
 return {taskUpdates:row?.task_updates===true,gmail:row?.gmail===true,pending:!!row&&row.sequence>row.dispatched_sequence,readyAt:row?.ready_at||null,lastJobId:row?.last_job_id||null,gmailMode:'history-api',checkIntervalSeconds:60,mailboxes:gmail}
}
export async function runReviewTriggerTick(username?:string){
 const mail=await (await import('./gmail-listener.js')).checkEnabledGmail(username)
 const dispatched=storage(await db().rpc('planner_dispatch_review_events',username?{p_username:username}:{}))
 return {mail,dispatched}
}
export async function handleReviewTriggers(request:Request,username:string){if(!['GET','POST'].includes(request.method))throw new ApiError(405,'Use GET or POST.');return json(await reviewTriggerSettings(username,request.method==='POST'?await body(request):undefined))}
