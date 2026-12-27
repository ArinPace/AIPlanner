import {safeBrowserDiagnostic} from './browser-diagnostic.js'
import {startFileUpload,finishFileUpload} from './mcp-files.js'
import {readFilesMetadata} from './files-transfer.js'
import {z} from 'zod'
import {vmAvailability} from './vm-availability.js'
import {modelCatalog,generationOptions} from '../worker/model-options.mjs'
import {whoopRetryMessage} from './whoop-review.js'
import {WHOOP_SLEEP_REVIEW_RULE} from '../worker/whoop-sleep-review.mjs'
import { randomBytes } from 'node:crypto'
import { ApiError, body, db, json, handlePdfUpload } from './cloud.js'
import { createPlannerMcp } from './mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { hostOnline, safeWorkerStatus, safeDeviceAuthorization, uuid, vmHash, vmMessage } from './vm-validation.js'
import { openVmCredential, sealVmCredential } from './vm-vault.js'
import { DEFAULT_VM_SCHEDULE, scheduleSlot, deferredReviewSlot, validateSchedule, scheduledReviewMessage, type VmSchedule } from './vm-power.js'
import { touchVmActivity } from './vm-host.js'
import { VM_SOURCES,type VmJob } from '../src/lib/vm.js'
import { googleCalendarStatus, readGoogleCalendar, startGoogleCalendar, selectGoogleAccount, removeGoogleAccount, setGoogleReadEnabled } from './agent.js'
import { observeAccounts, editBrowserAccount } from './browser-accounts.js'
import { bulkManageChats,ensureMainChat,ensureMainWelcome } from './vm-chats.js'
import {workerHeartbeatPatch} from './vm-heartbeat.js'
import { workerApproval, answerApproval, rememberedBrowserTools } from './vm-approvals.js'
import {validateAttachments,attachmentSummaries} from './chat-attachments.js'
import {readAgentInstructions} from './agent-instructions.js'
import {chatWebRelay,chatWebRelayWorker} from './chat-web-relay.js'

function checked<T>({ data, error }: { data: T; error: { code?: string } | null }): NonNullable<T> {
  if (error) throw new ApiError(error.code === '23505' ? 409 : 503, error.code === '23505' ? 'Another message is already waiting in this chat.' : 'Could not access your agent workspace.')
  return data as NonNullable<T>
}
const publicJob = 'id,chat_id,kind,status,message,reply,error,created_at,started_at,finished_at,result,attachments,is_welcome'
async function queueScheduledReview(username: string, hostId: string, schedule: VmSchedule, slot: string) {
  const mainId = await ensureMainChat(username)
  checked(await db().from('planner_vm_jobs').upsert({
    username, host_id: hostId, chat_id: mainId, kind: 'sync', status: 'waiting',
    schedule_slot: slot, message: scheduledReviewMessage(schedule),
  }, {onConflict: 'username,schedule_slot', ignoreDuplicates: true}))
}

const publicHost = 'id,label,heartbeat_at,capabilities,created_at'
async function confirmBrowserConnection(username:string,source:string){
  checked(await db().from('planner_vm_jobs').update({result:{connected:true,source,connectedAt:new Date().toISOString()}}).eq('username',username).eq('kind','browser_login').eq('status','completed').in('message',[source,'open:'+source,'manage:'+source]).not('result->liveUrl','is',null))
}
// Explicit personal self-hosted account only. Do not turn this into a public
// hosted subscription flow without an approved OpenAI client integration.
const personalChatGptAllowed = (username: string) => (process.env.PLANNER_PERSONAL_CHATGPT_USERS || 'arin').split(',').map(x => x.trim()).includes(username)
export async function workerIdentity(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
  if (!/^pvm_[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(401, 'Worker authorization required.')
  const host = checked(await db().from('planner_vm_hosts').select('id,username,heartbeat_at,capabilities').eq('token_hash', vmHash(token)).is('revoked_at', null).maybeSingle())
  if (!host) throw new ApiError(401, 'Worker authorization expired. Pair the VM again.')
  return host
}
export async function handleVmWorker(request: Request, path: string) {
  if (request.method !== 'POST') throw new ApiError(405, 'Use POST.')
  if (path === '/api/agent/vm/worker/enroll') {
    const input = await body(request)
    const code = String(input.code || '')
    if (!/^[A-Za-z0-9_-]{32}$/.test(code)) throw new ApiError(400, 'Invalid or expired pairing code.')
    const token = 'pvm_' + randomBytes(32).toString('base64url')
    const result = checked(await db().rpc('planner_vm_enroll', { p_code_hash: vmHash(code), p_token_hash: vmHash(token), p_label: 'Personal VM' }))
    if (!result) throw new ApiError(401, 'Pairing code expired or already used.')
    return json({ ...result, token }, 201)
  }
  const host = await workerIdentity(request)
  if(path.startsWith('/api/agent/vm/worker/chat-web/'))return chatWebRelayWorker(request,host.username,path.split('/').at(-1)!)
  if (path === '/api/agent/vm/worker/config') {
    const settings = checked(await db().from('planner_vm_settings').select('*').eq('username', host.username).single())
    const approvals=checked(await db().from('planner_vm_approvals').select('questions,answers,answered_at').eq('username',host.username).eq('host_id',host.id).not('answered_at','is',null).order('answered_at',{ascending:false}).limit(1000))
    const albertWatches=settings.sources.includes('albert')?checked(await db().from('planner_albert_watches').select('id').eq('username',host.username).eq('enabled',true).limit(1)):[]
    const approvedBrowserTools=rememberedBrowserTools(approvals,settings.sources.includes('whatsapp')?settings.whatsapp_read_consent_at:null,settings.sources.includes('slack')?settings.message_read_consent?.slack:null)
    return json({ albertMonitorEnabled:albertWatches.length>0,canonicalOrigin:process.env.APP_ORIGIN||'https://flowgetapp.vercel.app',automaticToolApprovals:host.username==='arin',browserControlEnabled:host.username==='arin',accountBehaviorInstructions:host.username==='arin'?WHOOP_SLEEP_REVIEW_RULE:'',tutorEnabled:settings.tutor_enabled===true,agentInstructions:await readAgentInstructions(host.username), sources: settings.sources, approvedBrowserTools, messageReadConsent:settings.message_read_consent, whatsappReadConsentAt: settings.whatsapp_read_consent_at, generationOptions:settings.generation_options||{}, aiProvider: settings.ai_provider, credential: settings.credential ? openVmCredential(settings.credential) : null, personalChatGptAllowed: personalChatGptAllowed(host.username) })
  }
  if(path.startsWith('/api/agent/vm/worker/pdf-upload/')||path.startsWith('/api/agent/vm/worker/file-upload/')){
    const jobId=request.headers.get('x-planner-job'),lease=request.headers.get('x-planner-lease')
    if(!uuid(jobId)||!uuid(lease))throw new ApiError(401,'An active job lease is required.')
    const job=checked(await db().from('planner_vm_jobs').select('id').eq('id',jobId).eq('host_id',host.id).eq('username',host.username).eq('lease',lease).eq('status','running').gt('lease_until',new Date().toISOString()).maybeSingle())
    if(!job)throw new ApiError(409,'The run was cancelled or expired.')
    if(path.startsWith('/api/agent/vm/worker/file-upload/')){
      const input=await body(request)
      if(path.endsWith('/start'))return json(await startFileUpload(host.username,z.object({name:z.string().min(1).max(100),mime:z.string().min(1).max(150),size:z.number().int().positive().max(25*1024*1024)}).parse(input)))
      if(path.endsWith('/finish')){
        const args=z.object({id:z.string().uuid(),folderId:z.string().min(1).max(100)}).parse(input)
        for(let attempt=0;attempt<3;attempt++){
          const current=await readFilesMetadata(host.username)
          try{return json(await finishFileUpload(host.username,{...args,revision:current.revision}))}catch(error){if(!(error instanceof ApiError)||error.status!==409||attempt===2)throw error}
        }
      }
      throw new ApiError(400,'Unsupported file upload action.')
    }
    return handlePdfUpload(request,path.replace('/api/agent/vm/worker/pdf-upload/','/api/files/upload/'),host.username)
  }
  if (path === '/api/agent/vm/worker/mcp') {
    const jobId = request.headers.get('x-planner-job'), lease = request.headers.get('x-planner-lease')
    if (!uuid(jobId) || !uuid(lease)) throw new ApiError(401, 'An active job lease is required.')
    const job = checked(await db().from('planner_vm_jobs').select('id').eq('id', jobId).eq('host_id', host.id).eq('username', host.username).eq('lease', lease).eq('status', 'running').gt('lease_until', new Date().toISOString()).maybeSingle())
    if (!job) throw new ApiError(409, 'The run was cancelled or expired.')
    const server = createPlannerMcp(host.username, ['planner:read', 'planner:write'],true)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try { return await transport.handleRequest(request) } finally { await server.close() }
  }
  const input = await body(request)
  if (path === '/api/agent/vm/worker/albert-watch')return (await import('./albert-watches.js')).workerAlbertWatch(host,input)
  if (path === '/api/agent/vm/worker/approval') return workerApproval(host,input)
  if (path === '/api/agent/vm/worker/claim') {
    const capabilities = safeWorkerStatus(input)
    if (capabilities.workerStartedAt && capabilities.workerStartedAt !== host.capabilities?.workerStartedAt) {
      checked(await db().from('planner_vm_jobs').update({ result: { interrupted: true } }).eq('username', host.username).eq('host_id', host.id).eq('kind','browser_login').eq('status','completed').lt('finished_at',capabilities.workerStartedAt).not('result->liveUrl','is',null))
    }
    if (input.activateClaude === true && input.claudeConnected === true) checked(await db().from('planner_vm_settings').update({ ai_provider: 'claude_code', credential: null }).eq('username', host.username))
    const heartbeat=workerHeartbeatPatch(host,capabilities)
    if(heartbeat)checked(await db().from('planner_vm_hosts').update(heartbeat).eq('id', host.id).is('revoked_at', null))
    // Once authorized, remove the spent device code and its keep-awake window.
    // The user must retain no live sign-in secret just to keep chatting.
    if (input.signedIn === true) checked(await db().from('planner_vm_jobs').update({ result: {} }).eq('username', host.username).eq('kind', 'browser_login').eq('message', 'chatgpt_device').eq('status', 'completed').not('result->deviceCode', 'is', null))
    const settings = checked(await db().from('planner_vm_settings').select('sources,sites,schedule_enabled,schedule').eq('username', host.username).single())
    if (input.observedSites && typeof input.observedSites === 'object') {
      const observed = input.observedSites as Record<string, { ready?: boolean; identity?: unknown; completedConnection?: boolean }>
      await observeAccounts(host.username, observed, settings.sources)
      const verified = Object.fromEntries(Object.keys(VM_SOURCES).filter(k => settings.sources.includes(k) && observed[k]?.ready === true).map(k => [k, { ready: true, verifiedAt: new Date().toISOString() }]))
      if (Object.keys(verified).length) {
        checked(await db().rpc('planner_merge_browser_sites', { p_username: host.username, p_sites: verified }))
        // Expired connection views must not continue holding the VM awake.
        for (const source of Object.keys(verified)) if(observed[source].completedConnection===true)await confirmBrowserConnection(host.username,source)
      }
    }
    checked(await db().rpc('planner_queue_subject_rollover',{p_username:host.username,p_host:host.id,p_message:(await import('./subject-rollover.js')).subjectRolloverMessage()}))
    const slot = scheduleSlot(new Date(), settings.schedule || DEFAULT_VM_SCHEDULE, false)
    if (settings.schedule_enabled && settings.sources.length && slot) {
      await queueScheduledReview(host.username, host.id, settings.schedule || DEFAULT_VM_SCHEDULE, slot)
    }
    if (settings.schedule_enabled && settings.sources.includes('whoop')) {
      checked(await db().rpc('planner_queue_whoop_review',{p_username:host.username,p_host:host.id,p_message:whoopRetryMessage()}))
    }
    checked(await db().rpc('planner_dispatch_review_events',{p_username:host.username}))
    const job = checked(await db().rpc('planner_vm_claim', { p_host: host.id }))
    if(job?.kind==='chat'&&job.chat_id){
      const context=await db().from('planner_vm_chats').select('title,tutor_subject_id').eq('username',host.username).eq('id',job.chat_id).maybeSingle()
      if(!context.error&&context.data?.tutor_subject_id)job.tutor_subject={name:context.data.title,folderId:context.data.tutor_subject_id}
    }
    return json({ job: job || null })
  }
  if (path === '/api/agent/vm/worker/progress' || path === '/api/agent/vm/worker/finish') {
    if (!uuid(input.id) || !uuid(input.lease)) throw new ApiError(400, 'Invalid job lease.')
    const finished = path.endsWith('/finish')
    let reply = typeof input.reply === 'string' ? input.reply.slice(0, 80000) : ''
    const error = typeof input.error === 'string' ? input.error.slice(0, 1000) : null
    const finishedJob = finished ? checked(await db().from('planner_vm_jobs').select('reply,kind,started_at')
      .eq('id', input.id).eq('username', host.username).eq('host_id', host.id).eq('lease', input.lease).maybeSingle()) : null
    if (error && !reply) reply = finishedJob?.reply || ''
    const threadId = uuid(input.threadId) ? input.threadId : null
    const output: Record<string, unknown> = {}
    if (input.result && typeof input.result === 'object') {
      const value = input.result as Record<string, unknown>
      if (typeof value.liveUrl === 'string' && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/[A-Za-z0-9_-]{32}\//.test(value.liveUrl) && value.liveUrl.length < 1000) {
        output.liveUrl = value.liveUrl; output.expiresAt = new Date(Date.now() + 20 * 60000).toISOString()
        output.signInRequired=value.signInRequired===true
      }
      if (value.sites && typeof value.sites === 'object') output.sites = Object.fromEntries(Object.keys(VM_SOURCES).filter(k => k in (value.sites as object)).map(k => [k, { ready: (value.sites as Record<string, { ready?: boolean }>)[k]?.ready === true }]))
      const diagnostic=finishedJob?.kind==='browser_check'?safeBrowserDiagnostic(value):null
      if(diagnostic)output.browserDiagnostic=diagnostic
      const device = safeDeviceAuthorization(value.deviceCode, personalChatGptAllowed(host.username))
      if (device) { output.deviceCode = device; output.expiresAt = new Date(Date.now() + 10 * 60000).toISOString() }
    }
    const result = checked(await db().rpc('planner_vm_report', { p_host: host.id, p_job: input.id, p_lease: input.lease, p_reply: reply, p_error: error, p_finished: finished, p_thread: threadId, p_result: output }))
    if (!result) throw new ApiError(409, 'This job was cancelled or its lease expired.')
    if(typeof input.turnId==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(input.turnId))checked(await db().from('planner_vm_jobs').update({native_turn_id:input.turnId}).eq('id',input.id).eq('username',host.username).eq('host_id',host.id).eq('lease',input.lease))
    checked(await db().from('planner_vm_hosts').update({heartbeat_at:new Date().toISOString()}).eq('id',host.id).eq('username',host.username).is('revoked_at',null))
    if (finished && !error && input.result && typeof input.result === 'object' && 'sites' in input.result) {
      const settings = checked(await db().from('planner_vm_settings').select('sources').eq('username',host.username).single())
      await observeAccounts(host.username, (input.result as { sites: Record<string,{ready?:boolean;identity?:unknown}> }).sites, settings.sources)
    }
    if (finishedJob?.kind === 'chat' && finishedJob.started_at) {
      // The worker cannot poll for a review while it is executing a long chat.
      // Catch the most recent slot that became due during that chat.
      try {
        const now = new Date()
        if (now.getTime() - Date.parse(finishedJob.started_at) >= 60 * 60000) {
          const settings = checked(await db().from('planner_vm_settings').select('schedule_enabled,schedule,sources')
            .eq('username', host.username).single())
          const schedule = settings.schedule || DEFAULT_VM_SCHEDULE
          const slot = settings.schedule_enabled && settings.sources.length
            ? deferredReviewSlot(new Date(finishedJob.started_at), now, schedule) : null
          if (slot) await queueScheduledReview(host.username, host.id, schedule, slot)
        }
      } catch {
        console.error('Could not check for a deferred calendar review after a worker run.')
      }
    }
    if (finished && !error && output.sites) for(const [source,site] of Object.entries(output.sites as Record<string,{ready:boolean}>))if(site.ready)await confirmBrowserConnection(host.username,source)
    return json({ ok: true })
  }
  throw new ApiError(404, 'Unknown worker action.')
}

export async function handleVmRequest(request: Request, path: string, username: string) {
  if(path==='/api/agent/vm/chat-web')return chatWebRelay(request,username)
  const url = new URL(request.url)
  if(path==='/api/agent/vm/flow')throw new ApiError(410,'Flow Chat now uses the ChatGPT website relay. Reload Planner.')
  if (request.method === 'GET' && path === '/api/agent/vm') {
    const polling=url.searchParams.get('poll')==='1'
    const mainId=polling?null:await ensureMainChat(username)
    let tutorError:string|null=null
    // Folder writes already synchronize Tutor chats; explicit Refresh subjects
    // remains available. Opening a status view must not scan the Files blob.
    if(!polling)checked(await db().from('planner_vm_settings').upsert({ username }, { onConflict: 'username', ignoreDuplicates: true }))
    const [hosts, chats, settings, runs, provisioning, accounts, deletedChats, queue] = await Promise.all([
      db().from('planner_vm_hosts').select(publicHost).eq('username', username).is('revoked_at', null).order('created_at', { ascending: false }),
      db().from('planner_vm_chats').select('id,title,is_main,pinned,tutor_subject_id,archived,parent_chat_id,parent_job_id,created_at,updated_at').eq('username', username).is('deleted_at',null).order('is_main',{ascending:false}).order('tutor_subject_id',{ascending:true,nullsFirst:false}).order('pinned',{ascending:false}).order('updated_at', { ascending: false }).limit(100),
      db().from('planner_vm_settings').select('sources,schedule_enabled,sites,ai_provider,schedule,whatsapp_read_consent_at,message_read_consent,tutor_enabled,generation_options').eq('username', username).single(),
      db().from('planner_vm_jobs').select('id,chat_id,kind,status,error,created_at,started_at,finished_at,result').eq('username', username).order('created_at', { ascending: false }).limit(20),
      db().from('planner_vm_provisioning').select('status,error,wake_until,power_state,power_updated_at,controller:planner_vm_pools(heartbeat_at)').eq('username', username).maybeSingle(),
      db().from('planner_browser_accounts').select('id,source,identity,label,active,verified_at').eq('username',username).order('verified_at',{ascending:false}),
      db().from('planner_vm_chats').select('id,title,tutor_subject_id,archived,parent_chat_id,parent_job_id,created_at,updated_at,deleted_at').eq('username',username).not('deleted_at','is',null).gt('deleted_at',new Date(Date.now()-30*86400000).toISOString()).order('deleted_at',{ascending:false}).limit(1000),
      db().from('planner_vm_jobs').select('id,chat_id,kind,status,started_at').eq('username',username).in('status',['queued','running','waiting']).order('created_at',{ascending:true}).limit(100),
    ])
    const machine = checked(provisioning) || null
    const connectedHosts = checked(hosts).map(h => ({ ...h, online: hostOnline(h.heartbeat_at) }))
    const prefs=checked(settings)
    const readyHost=connectedHosts.find(h=>prefs.ai_provider==='openai_api'||(h.capabilities?.signedIn&&(prefs.ai_provider==='claude_code'?h.capabilities.runtime==='claude':h.capabilities.runtime!=='claude')))
    if(readyHost&&mainId)await ensureMainWelcome(username,mainId,readyHost.id)
    const wantsWake = Date.parse(machine?.wake_until || '') > Date.now() || checked(runs).some(r => ['queued','running'].includes(r.status))
    const controller=Array.isArray(machine?.controller)?machine.controller[0]:machine?.controller
    const {power,hostController}=vmAvailability({hasHosts:connectedHosts.length>0,workerOnline:connectedHosts.some(h=>h.online),wantsWake,powerState:machine?.power_state,powerUpdatedAt:machine?.power_updated_at,controller})
    const bin=checked(deletedChats),removed=new Set(bin.map(c=>c.id))
    // Checklist writes synchronize completion at their write endpoints.
    const planning=checked(await db().from('planner_planning').select('started_at,revision,onboarded:state->onboarded').eq('username',username).maybeSingle())
    return json({ tutorError,planning:{startedAt:planning?.started_at||null,ready:planning?.onboarded===true,revision:Number(planning?.revision||0)},queue:{active:checked(queue).find(job=>job.status==='running')||null,queuedIds:checked(queue).filter(job=>['queued','waiting'].includes(job.status)).map(job=>job.id)}, hosts: connectedHosts, power, hostController, accounts:checked(accounts), google:await googleCalendarStatus(username), chats: checked(chats), deletedChats:bin, settings: checked(settings), runs: checked(runs).filter(r=>!removed.has(r.chat_id)).map(r=>({...r,message:'',reply:''})), provisioning: machine, personalChatGptAvailable: personalChatGptAllowed(username), hostedChatGptAvailable: false, recordings: false })
  }
  if(request.method==='GET'&&path==='/api/agent/vm/main'){
    const id=await ensureMainChat(username)
    return handleVmRequest(new Request(new URL('/api/agent/vm/messages?chat='+id+'&limit=8&compact=1',request.url)), '/api/agent/vm/messages',username)
  }
  if (request.method === 'GET' && path === '/api/agent/vm/messages') {
    const chatId = url.searchParams.get('chat')
    if (!uuid(chatId)) throw new ApiError(400, 'Choose a chat.')
    const owned=checked(await db().from('planner_vm_chats').select('id,title,is_main,pinned,tutor_subject_id,archived,updated_at').eq('username',username).eq('id',chatId).is('deleted_at',null).maybeSingle())
    if(!owned)throw new ApiError(404,'Chat not found. Restore deleted chats from the Bin first.')
    const limit=Number(url.searchParams.get('limit')||20)
    if(!Number.isInteger(limit)||limit<1||limit>20)throw new ApiError(400,'Choose a message page size from 1 to 20.')
    const before=url.searchParams.get('before')
    const compact=url.searchParams.get('compact')==='1'
    let query=db().from('planner_vm_jobs').select(compact?publicJob.replace(',result,',',display_steered:result->steered,display_returned:result->returnedToDraft,'):publicJob).eq('username',username).eq('chat_id',chatId)
      .or('kind.neq.sync,status.neq.waiting')
    if(before){
      if(!uuid(before))throw new ApiError(400,'Choose a valid message cursor.')
      const cursor=checked(await db().from('planner_vm_jobs').select('id,created_at').eq('username',username).eq('chat_id',chatId).eq('id',before).maybeSingle())
      if(!cursor)throw new ApiError(404,'Message cursor not found.')
      query=query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
    }
    const page=checked(await query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit+1).overrideTypes<(Omit<VmJob,'result'>&{result?:VmJob['result'];display_steered?:boolean;display_returned?:boolean})[],{merge:false}>())
    const hasMore=page.length>limit,jobs=page.slice(0,limit).reverse()
    const ids=jobs.filter(j=>j.status==='running').map(j=>j.id)
    const approvals=ids.length?checked(await db().from('planner_vm_approvals').select('id,job_id,questions,expires_at').eq('username',username).in('job_id',ids).is('answers',null).gt('expires_at',new Date().toISOString())):[]
    return json({chat:owned, hasMore, jobs:jobs.map(j=>{const {display_steered,display_returned,...row}=j;return {...row,result:compact?{steered:display_steered===true,returnedToDraft:display_returned===true}:j.result||{},message:j.kind==='sync'?'Scheduled calendar review':j.message,approvals:approvals.filter(a=>a.job_id===j.id)}}) })
  }
  if(request.method==='GET' && path==='/api/agent/vm/attachment'){
    const jobId=url.searchParams.get('job'),id=url.searchParams.get('id')
    if(!uuid(jobId)||!uuid(id))throw new ApiError(400,'Choose an attachment.')
    const row=checked(await db().from('planner_vm_jobs').select('attachment_payload').eq('username',username).eq('id',jobId).maybeSingle())
    const attachment=row?.attachment_payload?.find((a:{id:string})=>a.id===id)
    if(!attachment)throw new ApiError(404,'Attachment not found.')
    const comma=attachment.data.indexOf(',');const bytes=Buffer.from(attachment.data.slice(comma+1),'base64')
    return new Response(new Uint8Array(bytes),{headers:{'Content-Type':attachment.data.slice(5,attachment.data.indexOf(';')),'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(attachment.name),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
  }
  if (request.method !== 'POST') throw new ApiError(405, 'Use POST.')
  const input = await body(request)
  if (path === '/api/agent/vm/whatsapp/permission') {
    if (typeof input.allow !== 'boolean') throw new ApiError(400, 'Choose whether to allow selected WhatsApp chat reads.')
    checked(await db().from('planner_vm_settings').upsert({ username, whatsapp_read_consent_at: input.allow ? new Date().toISOString() : null }, { onConflict: 'username' }))
    return json({ ok: true })
  }
  if (path === '/api/agent/vm/approval') return answerApproval(username,input)
  if (path === '/api/agent/vm/messages/permission') {
    if(!['instagram','x','linkedin','slack'].includes(String(input.source)) || typeof input.allow!=='boolean')throw new ApiError(400,'Choose a supported message source and permission.')
    const previous=checked(await db().from('planner_vm_settings').select('message_read_consent,updated_at').eq('username',username).single())
    const consent={...previous.message_read_consent,[String(input.source)]:input.allow?new Date().toISOString():null}
    const rows=checked(await db().from('planner_vm_settings').update({message_read_consent:consent,updated_at:new Date().toISOString()}).eq('username',username).eq('updated_at',previous.updated_at).select('username'))
    if(!rows.length)throw new ApiError(409,'Settings changed. Refresh and try again.')
    return json({ok:true})
  }
  if (path === '/api/agent/vm/google/connect') return startGoogleCalendar(username,input.mail===true,input.readOnly===true,input.native===true?undefined:new URL(request.url).origin)
  if (path === '/api/agent/vm/browser/accounts') {
    if (!uuid(input.id)) throw new ApiError(400,'Choose an account.')
    await editBrowserAccount(username,input)
    return json({ok:true})
  }
  if (path === '/api/agent/vm/google/check') {
    if (input.id !== undefined && !uuid(input.id)) throw new ApiError(400,'Choose a Google account.')
    return json(await readGoogleCalendar(username,undefined,undefined,input.id as string | undefined))
  }
  if (path === '/api/agent/vm/google/disconnect') {
    if(!uuid(input.id))throw new ApiError(400,'Choose a Google account.')
    await removeGoogleAccount(username,input.id)
    return json({ok:true})
  }
  if(path==='/api/agent/vm/google/source') {if(!uuid(input.id)||typeof input.enabled!=='boolean')throw new ApiError(400,'Choose a Google account and read setting.');await setGoogleReadEnabled(username,input.id,input.enabled);return json({ok:true})}
  if(path==='/api/agent/vm/google/select') {if(!uuid(input.id))throw new ApiError(400,'Choose a Google account.');await selectGoogleAccount(username,input.id);return json({ok:true})}
  if (path === '/api/agent/vm/activity') return json({ wakeUntil: input.scope==='site' ? await touchVmActivity(username) : null })
  if (path === '/api/agent/vm/provider') {
    if (!['chatgpt', 'claude_code'].includes(String(input.provider))) throw new ApiError(400, 'Choose a connected AI.')
    if (input.provider === 'chatgpt' && !personalChatGptAllowed(username)) throw new ApiError(403, 'Personal ChatGPT is not available for this account.')
    const host = checked(await db().from('planner_vm_hosts').select('capabilities').eq('username', username).is('revoked_at', null).maybeSingle())
    const caps = host?.capabilities || {}
    const connected = input.provider === 'chatgpt' ? caps.chatgptConnected === true || (caps.signedIn === true && caps.runtime !== 'claude' && caps.identity !== 'OpenAI API') : caps.claudeConnected === true || (caps.signedIn === true && caps.runtime === 'claude')
    if (!connected) throw new ApiError(409, 'Connect this AI before selecting it.')
    checked(await db().from('planner_vm_settings').update({ ai_provider: input.provider === 'chatgpt' ? null : 'claude_code', credential: null }).eq('username', username))
    return json({ ok: true })
  }
  if (path === '/api/agent/vm/claude/connect' || path === '/api/agent/vm/claude/disconnect') {
    const host = checked(await db().from('planner_vm_hosts').select('id').eq('username', username).is('revoked_at', null).maybeSingle())
    if (!host) throw new ApiError(409, 'Your private computer is still being prepared.')
    if (path.endsWith('/disconnect')) checked(await db().from('planner_vm_settings').update({ ai_provider: null }).eq('username', username).eq('ai_provider', 'claude_code'))
    return json(checked(await db().from('planner_vm_jobs').insert({ username, host_id: host.id, kind: 'browser_login', message: path.endsWith('/connect') ? 'claude_connect' : 'claude_disconnect' }).select(publicJob).single()), 202)
  }
  if (path === '/api/agent/vm/chatgpt/connect' || path === '/api/agent/vm/chatgpt/disconnect') {
    if (!personalChatGptAllowed(username)) throw new ApiError(403, 'Hosted ChatGPT subscription sign-in is awaiting provider approval. Use an API key instead.')
    const host = checked(await db().from('planner_vm_hosts').select('id,heartbeat_at').eq('username', username).is('revoked_at', null).maybeSingle())
    if (!host) throw new ApiError(409, 'Your personal VM is still being prepared.')
    if (path.endsWith('/connect')) checked(await db().from('planner_vm_settings').update({ credential: null, ai_provider: null }).eq('username', username))
    checked(await db().from('planner_vm_jobs').update({ result: {} }).eq('username', username).eq('kind', 'browser_login').eq('status', 'completed'))
    return json(checked(await db().from('planner_vm_jobs').insert({ username, host_id: host.id, kind: 'browser_login', message: path.endsWith('/disconnect') ? 'chatgpt_disconnect' : input.method === 'oauth' ? 'chatgpt_oauth' : 'chatgpt_device' }).select(publicJob).single()), 202)
  }
  if (path === '/api/agent/vm/ai') {
    const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
    if (!/^sk-[A-Za-z0-9_-]{20,400}$/.test(apiKey)) throw new ApiError(400, 'Enter a valid OpenAI API key.')
    const verify = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) })
    if (!verify.ok) throw new ApiError(400, 'OpenAI could not verify this API key. Check its permissions and billing.')
    checked(await db().from('planner_vm_settings').upsert({ username, ai_provider: 'openai_api', credential: sealVmCredential({ apiKey }), updated_at: new Date().toISOString() }, { onConflict: 'username' }))
    return json({ ok: true })
  }
  if (path === '/api/agent/vm/ai/disconnect') {
    checked(await db().from('planner_vm_settings').update({ credential: null, ai_provider: null }).eq('username', username))
    return json({ ok: true })
  }
  if(path==='/api/agent/vm/model-options'){
    const hosts=checked(await db().from('planner_vm_hosts').select('capabilities').eq('username',username).is('revoked_at',null).order('heartbeat_at',{ascending:false}).limit(1))
    const parsed=generationOptions(input.options,modelCatalog(hosts[0]?.capabilities?.modelCatalog));const options=Object.keys(parsed).length?parsed:{reset:true}
    checked(await db().from('planner_vm_settings').update({generation_options:options,updated_at:new Date().toISOString()}).eq('username',username))
    return json({options})
  }
  if (path === '/api/agent/vm/settings') {
    if (!Array.isArray(input.sources) || input.sources.some(s => typeof s !== 'string' || !(s in VM_SOURCES)) || typeof input.schedule_enabled !== 'boolean') throw new ApiError(400, 'Choose supported websites.')
    if (input.schedule_enabled && !input.sources.length) throw new ApiError(400, 'Choose websites before enabling daily checks.')
    let schedule
    try { schedule = input.schedule === undefined ? undefined : validateSchedule(input.schedule) } catch (e) { throw new ApiError(400, (e as Error).message) }
    checked(await db().from('planner_vm_settings').upsert({ username, ...(schedule ? { schedule } : {}), sources: [...new Set(input.sources)], schedule_enabled: input.schedule_enabled, updated_at: new Date().toISOString() }, { onConflict: 'username' }))
    if (input.schedule_enabled) checked(await db().from('planner_agent_settings').update({ schedule_enabled: false }).eq('username', username))
    return json({ ok: true })
  }
  if (path === '/api/agent/vm/browser/open' || path === '/api/agent/vm/browser/check') {
    const source = String(input.source || '')
    if ((path.endsWith('/open')||source) && !(source in VM_SOURCES)) throw new ApiError(400, 'Choose a website.')
    const host = checked(await db().from('planner_vm_hosts').select('id,heartbeat_at').eq('username', username).is('revoked_at', null).maybeSingle())
    if (!host) throw new ApiError(409, 'Your private computer is still being prepared.')
    if (source) {
      const settings = checked(await db().from('planner_vm_settings').select('sources').eq('username', username).single())
      if (!settings.sources.includes(source)) throw new ApiError(400, 'Select this website in setup first.')
    }
    const job = checked(await db().from('planner_vm_jobs').insert({ username, host_id: host.id, kind: path.endsWith('/open') ? 'browser_login' : 'browser_check', message: input.intent === 'open' ? 'open:' + source : input.intent==='manage' ? 'manage:'+source : source }).select(publicJob).single())
    return json(job, 202)
  }
  if (path === '/api/agent/vm/pair') {
    const code = randomBytes(24).toString('base64url')
    const expiresAt = new Date(Date.now() + 15 * 60000).toISOString()
    checked(await db().from('planner_vm_pairings').delete().eq('username', username))
    checked(await db().from('planner_vm_pairings').insert({ code_hash: vmHash(code), username, expires_at: expiresAt }))
    return json({ code, expiresAt })
  }
  if (path === '/api/agent/vm/revoke') {
    if (!uuid(input.id)) throw new ApiError(400, 'Choose a VM.')
    checked(await db().from('planner_vm_hosts').update({ revoked_at: new Date().toISOString() }).eq('id', input.id).eq('username', username))
    checked(await db().from('planner_vm_jobs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('username', username).eq('host_id', input.id).in('status', ['queued', 'running','paused','waiting']))
    return json({ ok: true })
  }
  if(path==='/api/agent/vm/chats/tutor')return json(await (await import('./vm-tutor.js')).syncTutorChats(username,true))
  if (path === '/api/agent/vm/chats') {
    const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim().slice(0, 100) : 'New conversation'
    return json(checked(await db().from('planner_vm_chats').insert({ username, title }).select('id,title,created_at,updated_at').single()), 201)
  }
  if (path === '/api/agent/vm/chats/bulk') return json(await bulkManageChats(username,input))
  if(path === '/api/agent/vm/chats/branch'){
    if(!uuid(input.jobId))throw new ApiError(400,'Choose a message to branch.')
    await (await import('./chat-branch-policy.js')).assertBranchableJob(username,input.jobId)
    let edited:string|undefined
    if(input.message!==undefined){try{edited=vmMessage(input.message)}catch{throw new ApiError(400,'Enter a message between 1 and 12000 characters.')}}
    const {data,error}=await db().rpc('planner_branch_chat',{p_username:username,p_job:input.jobId,...(edited===undefined?{}:{p_edit:edited})})
    if(error)throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?error.message:'Could not branch this chat.')
    return json(data,201)
  }
  if(path === '/api/agent/vm/chats/pin'){
    if(!uuid(input.id)||typeof input.pinned!=='boolean')throw new ApiError(400,'Choose a chat and pin state.');
    const chat=checked(await db().from('planner_vm_chats').select('id,is_main').eq('username',username).eq('id',input.id).is('deleted_at',null).maybeSingle());
    if(!chat)throw new ApiError(404,'Chat not found.');
    if(chat.is_main&&!input.pinned)throw new ApiError(409,'Main Chat is permanently pinned.');
    const saved=checked(await db().from('planner_vm_chats').update({pinned:input.pinned}).eq('username',username).eq('id',input.id).is('deleted_at',null).select('id,pinned').maybeSingle());
    if(!saved)throw new ApiError(404,'Chat not found.');
    return json({ok:true,chat:saved});
  }
  if (path === '/api/agent/vm/chats/rename') {
    if(!uuid(input.id) || typeof input.title!=='string' || !input.title.trim() || input.title.trim().length>100)throw new ApiError(400,'Use a chat name between 1 and 100 characters.')
    const rows=checked(await db().from('planner_vm_chats').update({title:input.title.trim(),updated_at:new Date().toISOString()}).eq('username',username).eq('id',input.id).is('deleted_at',null).select('id,title'))
    if(!rows.length)throw new ApiError(404,'Chat not found. Restore it from the Bin before renaming.')
    return json({ok:true,chat:rows[0]})
  }
  if (path === '/api/agent/vm/chats/archive' || path === '/api/agent/vm/chats/delete') {
    if (!uuid(input.id)) throw new ApiError(400,'Choose a chat.')
    if(path.endsWith('/archive') && typeof input.archived!=='boolean')throw new ApiError(400,'Choose archive or restore.')
    return json(await bulkManageChats(username,{ids:[input.id],action:path.endsWith('/delete')?'delete':input.archived?'archive':'restore'}))
  }
  if(path==='/api/agent/vm/edit-queued'){
    if(!uuid(input.id)||!uuid(input.chatId))throw new ApiError(400,'Choose a queued message and chat.')
    const message=vmMessage(input.message)
    return json(await (await import('./queued-message.js')).editQueuedMessage(username,input.id,input.chatId,message))
  }
  if (path === '/api/agent/vm/cancel') {
    if (!uuid(input.id)) throw new ApiError(400, 'Choose a run.')
    if(input.returnToDraft===true){
      if(!uuid(input.chatId))throw new ApiError(400,'Choose a chat.')
      return json({ok:true,draft:await (await import('./queued-message.js')).returnQueuedMessage(username,input.id,input.chatId)})
    }
    checked(await db().from('planner_vm_jobs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('id', input.id).eq('username', username).in('status', ['queued', 'running','paused','waiting']))
    return json({ ok: true })
  }
  if(path === '/api/agent/vm/send-now'){
    if(!uuid(input.id) || !uuid(input.chatId))throw new ApiError(400,'Choose a queued message and chat.')
    const {data,error}=await db().rpc('planner_vm_send_queued_now',{p_username:username,p_chat:input.chatId,p_job:input.id})
    if(error)throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?'This queued message already finished, changed, or is unavailable. Refresh the chat.':'Could not send this queued message.')
    return json(data)
  }
  if(path === '/api/agent/vm/pause' || path === '/api/agent/vm/resume'){
    if(!uuid(input.id) || !uuid(input.chatId))throw new ApiError(400,'Choose a task and chat.')
    const {data,error}=await db().rpc('planner_vm_chat_control',{p_username:username,p_chat:input.chatId,p_action:path.endsWith('/pause')?'pause':'resume',p_job:input.id})
    if(error)throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?'This task already finished, changed, or is unavailable. Refresh the chat.':'Could not update this task.')
    return json(data)
  }
  if (path === '/api/agent/vm/send') {
    if (!uuid(input.chatId)) throw new ApiError(400, 'Choose a chat.')
    if(input.queue!==undefined && typeof input.queue!=='boolean')throw new ApiError(400,'Choose whether to queue this message.')
    const attachments=validateAttachments(input.attachments)
    let message: string
    try { message = vmMessage(attachments.length && !String(input.message||'').trim()?'Please review the attached files.':input.message) } catch (e) { throw new ApiError(400, (e as Error).message) }
    const chat = checked(await db().from('planner_vm_chats').select('id,thread_id,archived,is_main').eq('id', input.chatId).eq('username', username).is('deleted_at',null).maybeSingle())
    if (!chat) throw new ApiError(404, 'Chat not found.')
    if (chat.archived) throw new ApiError(409,'Restore this archived chat before sending a message.')
    const host = checked(await db().from('planner_vm_hosts').select('id').eq('username', username).is('revoked_at', null).maybeSingle())
    if (!host) throw new ApiError(409, 'Pair your personal VM before sending a message.')
    const deliveryArgs={p_username:username,p_chat:chat.id,p_action:input.queue===true?'queue':'send',p_message:message,p_attachments:attachmentSummaries(attachments),p_payload:attachments}
    let delivery=await db().rpc('planner_vm_chat_control',deliveryArgs)
    // A concurrent claim may win the active-slot constraint; the failed transaction rolled back.
    if(delivery.error?.code==='23505')delivery=await db().rpc('planner_vm_chat_control',deliveryArgs)
    const {data:sent,error:sendError}=delivery
    if(sendError)throw new ApiError(['P0001','23505'].includes(sendError.code)?409:503,'Could not send this message. Refresh the chat and try again.')
    checked(await db().from('planner_vm_chats').update({ updated_at: new Date().toISOString(), ...(!chat.is_main&&String(input.title || '') ? { title: String(input.title).slice(0, 100) } : {}) }).eq('id', chat.id).eq('username', username))
    return json(sent, 202)
  }
  throw new ApiError(404, 'Unknown VM action.')
}
