import {isChecklistNote} from './checklistPages'
import {completionNotice} from './completionNotice'
import {clearChecklistPreview} from './checklistPreview'
import {mergeNote} from './mergeNote'
import {clearChatCache} from './chatCache'
import type {SourceAlert} from './sourceAlerts'
import type {TaskNotificationSettings} from './taskNotifications'
import {activateReplica,recordReplica,replicaContext,saveReplica,readReplica} from './localReplica'
import {isIPhoneApp,nativeRequest} from './platform'
import type { StoredState } from '../types'
import { DEFAULT_TAGS } from './storage'
import {validateFilesState,type FilesState,type PlannerTextFile} from './files'
import {applyFilesPatch,filesPatches,type FilesManifest,type WorkspaceItem} from './filesTransfer'

const TOKEN_KEY = 'ai-planner-token'
export function fixedCalendarSync<T>(run=false){return request<T>('/api/calendar/google-sync',run?{method:'POST',body:'{}'}:{})}
export function intensityCalibrationRequest<T>():Promise<T>{return request<T>('/api/planning/intensity')}
export function planningRequest<T>(input?:unknown):Promise<T>{return request<T>('/api/planning',input===undefined?{}:{method:'POST',body:JSON.stringify(input)})}
export function noteHistoryRequest<T>(noteId:string,options:{before?:number;versionId?:number;offset?:number}={}):Promise<T>{return request<T>('/api/files/history?'+new URLSearchParams({noteId,...Object.fromEntries(Object.entries(options).map(([key,value])=>[key,String(value)]))}))}
export function calendarHistoryRequest<T>(options:{before?:number;versionId?:number}={}):Promise<T>{return request<T>('/api/calendar/history?'+new URLSearchParams(Object.fromEntries(Object.entries(options).map(([key,value])=>[key,String(value)]))))}
export function restoreCalendarVersion(input:{versionId:number;revision:number;side:'before'|'after';overwrite:boolean}){return request('/api/calendar/restore',{method:'POST',body:JSON.stringify(input)})}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if(token!==getToken()){calendarRevision=undefined;clearFilesCache();clearChatCache()}
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else {localStorage.removeItem(TOKEN_KEY);activateReplica(null)}
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const context=replicaContext()
  let response: Response
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.')
  }

  if(token!==getToken())throw new Error('Your account changed. Reload your current plan.')
  const data = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    throw Object.assign(new Error(data.error || (response.status>=500?'Server temporarily unavailable. Please try again.':'Request failed')),{status:response.status})
  }
  if(['/api/session','/api/login','/api/register','/api/auth/google/finish','/api/auth/google/link','/api/auth/google/create'].includes(path)){
    const identity=(data as unknown as {username?:unknown})?.username
    if(typeof identity==='string'||identity===null)activateReplica(identity)
  }
  recordReplica(path,options.method||'GET',data,options.body,context)
  return data
}

export function login(username: string, password: string) {
  return request<{ token: string; username: string }>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
}

export function register(username: string, password: string, email?: string) {
  return request<{ token: string; username: string }>('/api/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, email }),
  })
}

export async function logout() {
  try{return await request<{ ok: boolean }>('/api/logout', { method: 'POST' })}finally{activateReplica(null)}
}

export function getSession() {
  return request<{ username: string | null }>('/api/session')
}

let calendarRevision: number | undefined
export function adoptCalendarRevision(revision: number | undefined) { calendarRevision = revision }
export async function loadCalendar({ adopt = true }: { adopt?: boolean } = {}) {
  const state = await request<StoredState>('/api/calendar')
  if (adopt) adoptCalendarRevision(state.revision)
  return state
}

export async function loadCalendarUpdate(){
 const context=replicaContext()
 const value=await request<StoredState|{unchanged:true;revision:number}>('/api/calendar'+(calendarRevision===undefined?'':'?since='+calendarRevision))
 if('unchanged' in value)return null
 recordReplica('/api/calendar','GET',value,undefined,context)
 return value
}

export async function saveCalendar(state: StoredState) {
  const saved = await request<{ ok: boolean; revision?: number;calendar?:StoredState;completionChangedFiles?:boolean }>('/api/calendar', {
    method: 'PUT',
    body: JSON.stringify({ ...state, revision: calendarRevision }),
  })
  calendarRevision = saved.revision
  if(saved.completionChangedFiles){clearFilesCache();await loadChecklistFiles({refresh:true})}
  return saved
}

export function emptyCalendar(): StoredState {
  return { events: [], tags: DEFAULT_TAGS, hiddenTagIds: [], zoom: 1 }
}

let filesCacheToken:string|null=null,filesBase:FilesState|null=null,filesCheckedAt=0
let filesLoading:{token:string|null;promise:Promise<FilesState>}|null=null
const filesItems=new Map<string,{etag:string;item:WorkspaceItem}>()
let checklistCache:{token:string|null;state:FilesState}|null=null
let checklistLoading:{token:string|null;promise:Promise<FilesState>}|null=null
export function peekChecklistCache(){return checklistCache?.token===getToken()?checklistCache.state:null}
function clearFilesCache(){checklistCache=null;checklistLoading=null;filesCheckedAt=0;filesBase=null;filesItems.clear();filesLoading=null;filesCacheToken=getToken()}
export function invalidateFilesCache(){filesCheckedAt=0;checklistCache=null}
export function peekFilesCache(){return filesCacheToken===getToken()?filesBase:null}
export async function warmFilesCache(username:string){
 const token=getToken();if(filesCacheToken!==token)clearFilesCache()
 if(filesBase)return filesBase
 const replica=await readReplica();if(token!==getToken()||replica.account!==username)return null
 const part=replica.parts.find(p=>p.kind==='files');if(!part)return null
 const state=part.data as unknown as FilesState;validateFilesState(state,state.storageLimitBytes)
 const manifest=part.data._manifest as FilesManifest|undefined
 if(manifest)for(const entry of manifest.items){const item=(state[entry.section]||[]).find(item=>item.id===entry.id);if(item)filesItems.set(entry.section+':'+entry.id,{etag:entry.etag,item})}
 if(!filesBase)filesBase=state
 return filesBase
}
async function loadFilesParts():Promise<FilesState>{
 const token=getToken(),context=replicaContext()
 if(filesCacheToken!==token)clearFilesCache()
 const response=await request<FilesManifest|FilesState>('/api/files?manifest=1')
 // Older local servers and isolated test fixtures still return a complete state.
 if(!('format' in response)||response.format!=='files-manifest'){
  const state=response as FilesState;validateFilesState(state);filesBase=state
  void saveReplica('files',state as unknown as Record<string,unknown>,context);return state
 }
 const manifest=response as FilesManifest
 filesCheckedAt=Date.now()
 if(filesBase&&!filesBase.partial&&filesBase.revision===manifest.revision){for(const entry of manifest.items){const item=(filesBase[entry.section]||[]).find(item=>item.id===entry.id);if(item)filesItems.set(entry.section+':'+entry.id,{etag:entry.etag,item})}return filesBase}
 const state:FilesState={revision:manifest.revision,storageLimitBytes:manifest.storageLimitBytes,files:[],folders:[],documents:[]}
 const values=new Map<string,WorkspaceItem>(),missing:typeof manifest.items=[]
 for(const entry of manifest.items){const key=entry.section+':'+entry.id,cached=filesItems.get(key),item=entry.value??(cached?.etag===entry.etag?cached.item:undefined);if(item)values.set(entry.id,item);else missing.push(entry)}
 const batches:typeof missing[]=[];let batch:typeof missing=[],bytes=0
 for(const entry of missing){const size=entry.bytes??3000000;if(batch.length&&(batch.length>=40||bytes+size>768000)){batches.push(batch);batch=[];bytes=0}batch.push(entry);bytes+=size}if(batch.length)batches.push(batch)
 let cursor=0
 async function consume(){while(cursor<batches.length){const group=batches[cursor++];if(group.length===1){const e=group[0],item=(await request<{item:WorkspaceItem}>('/api/files/item?'+new URLSearchParams({section:e.section,id:e.id,index:String(e.index),revision:String(manifest.revision)}))).item;values.set(e.id,item)}else{const result=await request<{items:WorkspaceItem[]}>('/api/files/batch',{method:'POST',body:JSON.stringify({revision:manifest.revision,ids:group.map(e=>e.id)})});for(const item of result.items)values.set(item.id,item)}}}
 await Promise.all(Array.from({length:2},consume))
 for(const entry of manifest.items){const item=values.get(entry.id);if(!item||item.id!==entry.id)throw Error('Files changed while loading. Please retry.');filesItems.set(entry.section+':'+entry.id,{etag:entry.etag,item});(state[entry.section] as WorkspaceItem[]).push(item)}
 if(token!==getToken())throw new Error('Your account changed. Reload your current files.')
 validateFilesState(state,state.storageLimitBytes)
 if(filesBase?.revision!==undefined&&filesBase.revision>manifest.revision)return filesBase
 filesBase=state
 const keep=new Set(manifest.items.map(item=>item.section+':'+item.id));for(const key of filesItems.keys())if(!keep.has(key))filesItems.delete(key)
 void saveReplica('files',{...state,_manifest:manifest} as unknown as Record<string,unknown>,context)
 return state
}
// Browsing the library never fetches unopened note bodies.
export async function loadFilesLabels(maxAge=0):Promise<FilesState>{
 if(peekFilesCache()&&Date.now()-filesCheckedAt<maxAge)return filesBase!
 const token=getToken();if(filesCacheToken!==token)clearFilesCache()
 const metadata=await request<FilesState>('/api/files/metadata')
 const previous=filesBase
 const files=metadata.files.map(file=>{const cached=previous?.files.find(old=>old.id===file.id&&old.updatedAt===file.updatedAt&&old.contentLoaded!==false);return cached?{...cached,...file,format:file.format==='note'?'note' as const:undefined}:{...file,format:file.format==='note'?'note' as const:undefined,content:'',contentLoaded:false}})
 if(token!==getToken())throw new Error('Your account changed. Reload your current files.')
 filesBase={...metadata,files,partial:true};filesCheckedAt=Date.now();return filesBase
}
export async function loadOpenedFile(id:string){
 const token=getToken(),result=await request<{revision:number;item:PlannerTextFile}>('/api/files/by-id?'+new URLSearchParams({id}))
 if(token!==getToken())throw new Error('Your account changed. Reload your current files.')
 const item={...result.item}
 if(filesBase&&filesBase.revision===result.revision)filesBase={...filesBase,files:filesBase.files.map(file=>file.id===id?item:file)}
 return {...result,item}
}
export function loadFiles(options:{maxAge?:number;contents?:boolean}={}):Promise<FilesState>{
 if(!options.contents)return loadFilesLabels(options.maxAge||0)
 if(peekFilesCache()&&!filesBase?.partial&&Date.now()-filesCheckedAt<(options.maxAge||0))return Promise.resolve(filesBase!)
 const token=getToken()
 if(filesLoading?.token===token)return filesLoading.promise
 const promise=loadFilesParts().catch(error=>{if(error instanceof Error&&error.message.startsWith('Files changed while loading'))return loadFilesParts();throw error}).finally(()=>{if(filesLoading?.promise===promise)filesLoading=null})
 filesLoading={token,promise};return promise
}
export function loadChecklistFiles({refresh=false}:{refresh?:boolean}={}):Promise<FilesState>{
 const token=getToken()
 if(checklistLoading?.token===token)return checklistLoading.promise
 const cached=peekChecklistCache();if(cached&&!refresh)return Promise.resolve(cached)
 const promise=(async()=>{
  for(let attempt=0;attempt<2;attempt++){
   const metadata=await loadFiles({maxAge:refresh||attempt?0:30000})
   const notes=await Promise.all(metadata.files.filter(isChecklistNote).map(note=>loadOpenedFile(note.id).then(result=>({revision:result.revision,files:[result.item]}))))
   if(notes.some(note=>note&&note.revision!==metadata.revision)){if(!attempt)continue;throw Error('Checklists changed while opening. Please retry.')}
   if(token!==getToken())throw Error('Your account changed. Reload your checklists.')
   const loaded=notes.flatMap(note=>note?.files||[])
   const state={...metadata,files:metadata.files.map(file=>loaded.find(note=>note.id===file.id)||file)}
   filesBase=state;checklistCache={token,state};window.dispatchEvent(new Event('planner-checklists-changed'));return state
  }
  throw Error('Could not load checklists.')
 })().finally(()=>{if(checklistLoading?.promise===promise)checklistLoading=null})
 checklistLoading={token,promise};return promise
}
export async function saveFiles(state:FilesState,options:{syncCheckIds?:string[]}={}){
 const context=replicaContext(),token=getToken()
 const hadChecklist=!!peekChecklistCache()
 const previous=filesBase??await loadFiles()
 if(previous.revision!==state.revision)throw new Error('Files changed. Reload the latest version before saving.')
 validateFilesState(state,state.storageLimitBytes)
 let completionChangedFiles=false,current=previous,saved:{ok:boolean;revision?:number;planningSyncError?:string;completionChangedFiles?:boolean;completionSummary?:string;removedEvents?:number}={ok:true,revision:previous.revision}
 for(const patch of filesPatches(previous,state)){
  for(const file of patch.upserts?.files||[])if('contentLoaded' in file&&file.contentLoaded!==false)delete file.contentLoaded
  if(patch.upserts?.files?.some(file=>options.syncCheckIds?.includes(file.id)))patch.syncChecks=true
  patch.revision=current.revision
  saved=await request('/api/files',{method:'PATCH',body:JSON.stringify(patch)})
  current={...applyFilesPatch(current,patch),revision:saved.revision??current.revision}
  if(token!==getToken())throw new Error('Your account changed. Reload your current files.')
  filesBase=current
  if(saved.completionChangedFiles){completionChangedFiles=true;clearFilesCache();current=hadChecklist?await loadChecklistFiles({refresh:true}):await loadFiles({maxAge:0});saved.revision=current.revision}
  void saveReplica('files',current as unknown as Record<string,unknown>,context)
 }
 if(hadChecklist){checklistCache={token,state:current};window.dispatchEvent(new Event('planner-checklists-changed'))}
 window.dispatchEvent(new Event('planner-calendar-refresh'))
 if(saved.removedEvents)completionNotice(`Task deleted. ${saved.removedEvents} linked calendar event(s) removed.`)
 else if(options.syncCheckIds?.length)completionNotice(saved.planningSyncError||saved.completionSummary||'Checklist saved. No linked calendar blocks changed.',!!saved.planningSyncError)
 return {...saved,completionChangedFiles}
}
export async function saveNoteVersion(base:PlannerTextFile,local:PlannerTextFile,{syncChecks=false}:{syncChecks?:boolean}={}){
 const token=getToken(),context=replicaContext(),hadChecklist=!!peekChecklistCache()
 for(let attempt=0;attempt<3;attempt++){
  const remote=await loadOpenedFile(local.id)
  const {item,conflicts}=mergeNote(base,local,remote.item)
  try{
   const saved=await request<{ok:boolean;revision:number;planningSyncError?:string;completionChangedFiles?:boolean;completionSummary?:string;removedEvents?:number}>('/api/files',{method:'PATCH',body:JSON.stringify({revision:remote.revision,upserts:{files:[item]},...(syncChecks?{syncChecks:true}:{})})})
   if(token!==getToken())throw Error('Your account changed. Reload your current files.')
   if(saved.planningSyncError)clearChecklistPreview(local.id)
   const current=filesBase??await loadFiles()
   filesBase={...current,revision:saved.revision,files:current.files.some(file=>file.id===item.id)?current.files.map(file=>file.id===item.id?item:file):[...current.files,item]}
   if(saved.completionChangedFiles){clearFilesCache();filesBase=hadChecklist?await loadChecklistFiles({refresh:true}):await loadFiles()}
   if(hadChecklist){checklistCache={token,state:filesBase};window.dispatchEvent(new Event('planner-checklists-changed'))}
   void saveReplica('files',filesBase as unknown as Record<string,unknown>,context)
   window.dispatchEvent(new Event('planner-calendar-refresh'))
   if(saved.removedEvents)completionNotice(`Task deleted. ${saved.removedEvents} linked calendar event(s) removed.`)
   else if(syncChecks)completionNotice(saved.planningSyncError||saved.completionSummary||'Checklist saved. No linked calendar blocks changed.',!!saved.planningSyncError)
   return {...saved,state:filesBase,conflicts}
  }catch(error){if(!(error instanceof Error)||!('status' in error)||error.status!==409||attempt===2)throw error}
 }
 throw Error('The note is still changing. Your edit is kept here; try saving again.')
}
export interface FileBinEntry {id:string;names:string[];item_count:number;deleted_at:string;expires_at:string}
export function loadFileBin(){return request<{items:FileBinEntry[]}>('/api/files/bin')}
export async function fileBinAction(action:'trash'|'restore'|'purge',ids:string[],revision:number){await request('/api/files/'+action+'?summary=1',{method:'POST',body:JSON.stringify({ids,revision})});filesLoading=null;return loadFiles()}

export async function uploadPdf(folderId: string | null, file: File) {
  if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw new Error('Choose a valid PDF file.')
  const ticket = await request<{ mode: 'local' | 'signed'; id?: string; uploadUrl?: string }>('/api/files/upload/start', {
    method: 'POST', body: JSON.stringify({ folderId, name: file.name, size: file.size }),
  })
  if (ticket.mode === 'local') {
    await request(`/api/files/upload?summary=1&folderId=${encodeURIComponent(folderId ?? '')}`, {
      method: 'POST', body: file, headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(file.name) },
    })
    filesLoading=null;return loadFiles()
  }
  try {
    const upload = await fetch(ticket.uploadUrl!, { method: 'PUT', headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: file })
    if (!upload.ok) throw new Error('Could not upload the PDF. Please try again.')
    await request('/api/files/upload/finish?summary=1', { method: 'POST', body: JSON.stringify({ id: ticket.id }) });filesLoading=null;return loadFiles()
  } catch (error) {
    await request('/api/files/upload/cancel', { method: 'POST', body: JSON.stringify({ id: ticket.id }) }).catch(() => undefined)
    throw error
  }
}

export async function loadPdfSource(id: string, signal?: AbortSignal) {
  const token = getToken()
  const response = await fetch(`/api/files/documents/${encodeURIComponent(id)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}, signal,
  })
  if (!response.ok) throw new Error('Could not open this PDF. Please try again.')
  if (response.headers.get('Content-Type')?.includes('application/json')) {
    return { url: (await response.json() as { downloadUrl: string }).downloadUrl }
  }
  return { data: new Uint8Array(await response.arrayBuffer()) }
}

export async function downloadPdf(id: string, name: string) {
  const source = await loadPdfSource(id)
  const blob = source.url
    ? await fetch(source.url).then(response => {
        if (!response.ok) throw new Error('Could not download PDF.')
        return response.blob()
      })
    : new Blob([source.data!], {type: 'application/pdf'})
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = /\.pdf$/i.test(name) ? name : `${name}.pdf`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}


export type GoogleLoginResult={username:string;token:string;pending?:false}|{pending:true;email:string;existingAccount:boolean}
export function authOptions(){return request<{googleEnabled:boolean;pendingGoogle:boolean}>('/api/auth/options')}
export function startGoogleLogin(){return request<{url:string}>('/api/auth/google/start',{method:'POST',body:'{}'})}
let googleFinish:Promise<GoogleLoginResult>|undefined
export function finishGoogleLogin(){return googleFinish??=request<GoogleLoginResult>('/api/auth/google/finish',{method:'POST',body:'{}'}).finally(()=>{setTimeout(()=>{googleFinish=undefined},1000)})}
export function linkGoogleLogin(identifier:string,password:string){return request<GoogleLoginResult>('/api/auth/google/link',{method:'POST',body:JSON.stringify({identifier,password})})}
export function createGoogleLogin(){return request<GoogleLoginResult>('/api/auth/google/create',{method:'POST',body:'{}'})}


export async function downloadCalendarJson(staging=false){
 const data=await request<unknown>(staging?'/api/calendar/staging.json':'/api/calendar/export.json')
 if(isIPhoneApp()){await nativeRequest({action:'downloadText',name:staging?'calendar-staging.json':'calendar.json',text:JSON.stringify(data,null,2)});return}
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download=staging?'calendar-staging.json':'calendar.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export function taskNotificationsRequest(settings?:TaskNotificationSettings){return request<TaskNotificationSettings>('/api/notifications',settings?{method:'PUT',body:JSON.stringify(settings)}:{})}

export function sourceStatusRequest(){return request<{issues:SourceAlert[];checkedAt:string}>('/api/sources/status')}

export async function subscriptionChatRequest<T=import('./subscriptionChat').SubscriptionWorkspace>(chat?:string,action?:Record<string,unknown>,before?:string,fast=false){
 const query=new URLSearchParams();if(fast)query.set('fast','1');if(chat)query.set('chat',chat);if(before)query.set('before',before)
 const token=getToken(),retryable=!action||['tool_begin','tool_call','tool_finish','relay_bind','relay_save','relay_attempt_start','relay_attempt_update'].includes(String(action.action))
 for(let attempt=0;;attempt++){
  try{return await request<T>('/api/subscription-chat'+(query.size?'?'+query:''),{...(action?{method:'POST',body:JSON.stringify(action)}:{}),signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(20000):undefined})}
  catch(error){
   // These writes have stable turn/call receipts or set the same owned URL.
   // Never resend ChatGPT messages or non-idempotent chat creation here.
   if(!retryable||attempt>=2||token!==getToken()||!(error instanceof Error)||!(error.message==='Could not reach the server. Check your connection and try again.'||[408,429,500,502,503,504].includes((error as Error&{status?:number}).status||0)))throw error
   await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)))
   if(token!==getToken())throw new Error('Your account changed. Reload your current plan.')
  }
 }
}

export function calendarAccounts<T>(){return request<T>('/api/calendar/google-accounts',{})}

export function notificationInboxRequest<T>(input?:{id:string;checked:boolean}){return request<T>('/api/agent/notifications',input?{method:'PATCH',body:JSON.stringify(input)}:{})}

export function calendarDisplayRequest(patch?:Partial<import('./calendarDisplay').CalendarDisplay>){return request<import('./calendarDisplay').CalendarDisplay>('/api/calendar/display-settings',patch?{method:'PATCH',body:JSON.stringify(patch)}:{})}

export function deviceCommandsRequest<T>(input:unknown){return request<T>('/api/device/commands',{method:'POST',body:JSON.stringify(input)})}

export function cloudDNSRequest<T>(method='GET',input?:unknown){return request<T>('/api/screentime/dns',{method,...(input?{body:JSON.stringify(input)}:{})})}

export async function loadCanonicalNote(role:'todo'|'work'){const result=await request<FilesState>('/api/files/system-note?role='+role);if(filesBase&&filesBase.revision===result.revision)filesBase={...filesBase,files:[...filesBase.files.filter(file=>!result.files.some(note=>note.id===file.id)),...result.files]};return result}

export async function completeCalendarBlock(input:{revision:number;eventId:string;occurrenceStart:string;checked?:boolean}){
 const result=await request<{saved:boolean;revision:number;blocks?:number;progress:{checked:boolean;completed:number;total:number;recurring:boolean;blocked?:boolean}[]}>('/api/calendar/checklist-done',{method:'POST',body:JSON.stringify(input)})
 invalidateFilesCache();window.dispatchEvent(new Event('planner-files-refresh'));window.dispatchEvent(new Event('planner-preferences-refresh'))
 const completed=result.progress.filter(item=>item.checked).length,open=result.progress.length-completed
 completionNotice(input.checked===false?`Calendar block reopened. ${result.progress.length} linked checklist item(s) reopened.`:`Calendar block checked. ${completed} linked checklist item(s) checked.${open?` ${open} still open: ${result.progress.some(item=>!item.checked&&item.blocked)?'additional required work is not fully mapped.':'other required blocks remain.'}`:''}`)
 return result
}

export function sendWidgetCompletion(feedback: import('./widgetTaskFeedback').TaskFeedback) {
 return request<{ok: boolean; merged?: boolean}>('/api/widget/feedback', {method: 'POST', body: JSON.stringify(feedback)})
}

export function setGoogleReviewRequired(requireGoogleReview:boolean){return request('/api/calendar/google-sync',{method:'PATCH',body:JSON.stringify({requireGoogleReview})})}
export function setGoogleExportEnabled(exportEnabled:boolean){return request('/api/calendar/google-sync',{method:'PATCH',body:JSON.stringify({exportEnabled})})}

export async function changeChecklistPage(input:{action:'create'|'rename'|'delete';id?:string;name?:string;revision:number}){
 const result=await request<{ok:boolean;id:string;revision:number;removedEvents:number}>('/api/checklist-pages',{method:'POST',body:JSON.stringify(input)})
 clearFilesCache();await loadChecklistFiles({refresh:true});window.dispatchEvent(new Event('planner-calendar-refresh'))
 if(input.action==='delete')completionNotice(`Page and its tasks deleted. ${result.removedEvents} linked calendar event(s) removed.`)
 return result
}

export async function syncChecklistTags(){
 const result=await request<{changed:boolean;calendarRevision:number;filesRevision:number;calendar?:StoredState}>('/api/checklist-pages/sync-tags',{method:'POST',body:'{}'})
 if(result.changed||peekChecklistCache()?.revision!==result.filesRevision){clearFilesCache();await loadChecklistFiles({refresh:true})}
 return result
}

export function flowConnectRequest<T>(input?:unknown){return request<T>('/api/flow-connect',input===undefined?{}:{method:'POST',body:JSON.stringify(input)})}
