import {createHash,randomBytes} from 'node:crypto'
import {z} from 'zod'
import {ApiError,body,db,json} from './cloud.js'
import {storage} from './mcp-auth.js'
import {openVmCredential,sealVmCredential} from './vm-vault.js'
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const now=()=>new Date().toISOString()
const stateSchema=z.object({connected:z.boolean(),pending:z.boolean().optional(),account:z.string().max(200).nullable().optional(),needsInput:z.boolean().optional(),fields:z.array(z.object({id:z.string().regex(/^[a-z0-9_.-]{1,120}$/i),name:z.string().max(200),type:z.enum(['text','password','2fa_code'])})).max(8).optional(),instructions:z.string().max(1000).optional(),error:z.enum(['X_IMPORT_FAILED','X_STEP_FAILED','CONNECTOR_UNAVAILABLE']).optional()}).strict()
export const flowReadSchema=z.discriminatedUnion('operation',[
 z.object({operation:z.literal('list_chats'),limit:z.number().int().min(1).max(20).default(20)}).strict(),
 z.object({operation:z.literal('read_chat'),chat_id:z.string().min(1).max(500),before:z.string().datetime({offset:true}).optional(),limit:z.number().int().min(1).max(20).default(10)}).strict(),
 z.object({operation:z.literal('search_messages'),query:z.string().min(1).max(500),chat_id:z.string().min(1).max(500).optional(),limit:z.number().int().min(1).max(20).default(10)}).strict(),
])
const secret=z.string().regex(/^[A-Za-z0-9_-]{10,2048}$/)
export const xImportSchema=z.object({cookies:z.object({auth_token:secret,ct0:secret}).strict()}).strict()
const inputSchema=z.object({fields:z.record(z.string().regex(/^[a-z0-9_.-]{1,120}$/i),z.string().min(1).max(300))}).strict()
const receiverFields='id,label,fingerprint,username,heartbeat_at,state,revoked_at,pairing_expires_at'
const jobFields='id,kind,status,result,created_at,expires_at,finished_at'
async function receiverFor(username:string){return storage(await db().from('planner_flow_receivers').select(receiverFields).eq('username',username).is('revoked_at',null).maybeSingle())}
function receiverView(row:any){return row?{id:row.id,label:row.label,fingerprint:row.fingerprint,online:Date.now()-Date.parse(row.heartbeat_at||'')<90000,state:stateSchema.parse(row.state||{connected:false})}:null}
async function machine(request:Request){
 const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||''
 if(!/^fcr_[a-f0-9]{64}$/.test(token))throw new ApiError(401,'Receiver authorization required.')
 const row=storage(await db().from('planner_flow_receivers').select(receiverFields).eq('token_hash',hash(token)).is('revoked_at',null).maybeSingle())
 if(!row)throw new ApiError(401,'Receiver authorization required.')
 if(!row.username&&Date.parse(row.pairing_expires_at)<Date.now())throw new ApiError(401,'Receiver pairing expired. Register again from that machine.')
 return row
}
async function grant(request:Request,readOnly=false){
 const token=request.headers.get('authorization')?.replace(/^Bearer /,'')||''
 if(!/^fcl_[a-f0-9]{64}$/.test(token))throw new ApiError(401,'Sign-in link authorization required.')
 const row=storage(await db().from('planner_flow_link_grants').select('id,username,receiver_id,expires_at').eq('token_hash',hash(token)).gt(readOnly?'created_at':'expires_at',readOnly?new Date(Date.now()-30*86400000).toISOString():now()).maybeSingle())
 if(!row)throw new ApiError(401,'This sign-in link expired. Open Flow Connect from Flow again.')
 const receiver=await receiverFor(row.username)
 if(!receiver||receiver.id!==row.receiver_id)throw new ApiError(409,'The destination machine changed. Open a new sign-in link.')
 return row
}
export async function handleFlowConnectPublic(request:Request,path:string){
 if(path==='/api/flow-connect/receiver/register'){
  if(request.method!=='POST')throw new ApiError(405,'Use POST.')
  const input=z.object({tokenHash:z.string().regex(/^[a-f0-9]{64}$/),label:z.string().min(1).max(120)}).strict().parse(await body(request))
  const prior=storage(await db().from('planner_flow_receivers').select(receiverFields).eq('token_hash',input.tokenHash).maybeSingle())
  if(prior?.revoked_at)throw new ApiError(401,'This receiver was revoked.')
  if(prior){if(!prior.username)storage(await db().from('planner_flow_receivers').update({pairing_expires_at:new Date(Date.now()+900000).toISOString()}).eq('id',prior.id));return json({id:prior.id,fingerprint:prior.fingerprint,paired:!!prior.username})}
  const recent=await db().from('planner_flow_receivers').select('id',{count:'exact',head:true}).gt('created_at',new Date(Date.now()-60000).toISOString())
  if(recent.error||Number(recent.count)>20)throw new ApiError(429,'Receiver registration is busy. Try later.')
  const saved=storage(await db().from('planner_flow_receivers').insert({token_hash:input.tokenHash,label:input.label,fingerprint:input.tokenHash.slice(0,12),state:{connected:false}}).select('id,fingerprint').single())
  return json({...saved,paired:false})
 }
 if(path.startsWith('/api/flow-connect/receiver/')){
  if(request.method!=='POST')throw new ApiError(405,'Use POST.')
  const receiver=await machine(request)
  if(path.endsWith('/claim')){
   const input=z.object({state:stateSchema}).strict().parse(await body(request))
   storage(await db().from('planner_flow_receivers').update({heartbeat_at:now(),state:input.state}).eq('id',receiver.id).is('revoked_at',null))
   if(!receiver.username)return json({paired:false,job:null})
   // Destroy expired handoff ciphertext instead of keeping a credential archive.
   storage(await db().from('planner_flow_jobs').update({status:'expired',request_cipher:null,request_data:null}).eq('receiver_id',receiver.id).eq('status','queued').lt('expires_at',now()))
   const row=storage(await db().from('planner_flow_jobs').select('id,kind,request_cipher,request_data').eq('receiver_id',receiver.id).eq('username',receiver.username).eq('status','queued').gt('expires_at',now()).order('created_at').limit(1).maybeSingle())
   if(!row)return json({paired:true,job:null})
   const claimed=storage(await db().from('planner_flow_jobs').update({status:'delivered',request_cipher:null,request_data:null}).eq('id',row.id).eq('status','queued').select('id').maybeSingle())
   if(!claimed)return json({paired:true,job:null})
   const value=row.request_cipher?openVmCredential(row.request_cipher):row.request_data
   return json({paired:true,job:{id:row.id,kind:row.kind,input:value}})
  }
  if(path.endsWith('/finish')){
   if(!receiver.username)throw new ApiError(403,'Pair this receiver first.')
   const input=z.object({id:z.string().uuid(),ok:z.boolean(),state:stateSchema,result:z.unknown().optional()}).strict().parse(await body(request))
   const job=storage(await db().from('planner_flow_jobs').select('kind').eq('id',input.id).eq('username',receiver.username).eq('receiver_id',receiver.id).eq('status','delivered').maybeSingle())
   if(!job)throw new ApiError(409,'This machine does not own that active request.')
   // Connection results have an exact schema that cannot include provider secrets.
   const result=job.kind==='read'?input.result:input.state
   if(JSON.stringify(result??null).length>80000)throw new ApiError(413,'Use a smaller message page.')
   storage(await db().from('planner_flow_jobs').update({status:input.ok?'completed':'failed',result,finished_at:now()}).eq('id',input.id).eq('receiver_id',receiver.id).eq('status','delivered'))
   storage(await db().from('planner_flow_receivers').update({state:input.state,heartbeat_at:now()}).eq('id',receiver.id).is('revoked_at',null))
   return json({saved:true})
  }
  throw new ApiError(404,'Unknown receiver action.')
 }
 if(path==='/api/flow-connect/link'){
  const link=await grant(request,request.method==='GET')
  if(request.method==='GET'){
   const receiver=await receiverFor(link.username)
   const jobs=storage(await db().from('planner_flow_jobs').select(jobFields).eq('grant_id',link.id).eq('username',link.username).order('created_at',{ascending:false}).limit(1))
   return json({receiver:receiverView(receiver),job:jobs[0]||null})
  }
  if(request.method!=='POST')throw new ApiError(405,'Use GET or POST.')
  const input=await body(request),kind=input.action==='import'?'import':input.action==='input'?'input':null
  if(!kind)throw new ApiError(400,'Choose a supported sign-in step.')
  const value=kind==='import'?xImportSchema.parse({cookies:input.cookies}):inputSchema.parse({fields:input.fields})
  if(kind==='input'){
   const receiver=await receiverFor(link.username)
   if(!receiver?.state?.needsInput)throw new ApiError(409,'No sign-in input is pending on this machine.')
   const ids=new Set((receiver.state.fields||[]).map((x:any)=>x.id))
   if(Object.keys((value as {fields:Record<string,string>}).fields).some(k=>!ids.has(k)))throw new ApiError(400,'Unexpected sign-in field.')
  }
  const saved=await db().from('planner_flow_jobs').insert({username:link.username,receiver_id:link.receiver_id,grant_id:link.id,kind,request_cipher:sealVmCredential(value)}).select('id').single()
  if(saved.error?.code==='23505')throw new ApiError(409,'This sign-in was already submitted. Open Flow Connect again for a new link.')
  return json({id:storage(saved).id,submitted:true})
 }
 throw new ApiError(404,'Unknown Flow Connect route.')
}
export async function handleFlowConnect(request:Request,username:string){
 if(request.method==='GET')return json({receiver:receiverView(await receiverFor(username))})
 if(request.method!=='POST')throw new ApiError(405,'Use GET or POST.')
 const input=z.object({receiverId:z.string().uuid()}).strict().parse(await body(request))
 const target=storage(await db().from('planner_flow_receivers').select(receiverFields).eq('id',input.receiverId).is('revoked_at',null).maybeSingle())
 if(!target||target.username&&target.username!==username)throw new ApiError(404,'Receiver not found for this account.')
 if(!target.username){
  if(Date.parse(target.pairing_expires_at)<Date.now())throw new ApiError(409,'Receiver pairing expired.')
  if(await receiverFor(username))throw new ApiError(409,'This account already has a receiver. Preserve it until a deliberate migration is prepared.')
  const linked=storage(await db().from('planner_flow_receivers').update({username}).eq('id',target.id).is('username',null).is('revoked_at',null).select('id').maybeSingle())
  if(!linked)throw new ApiError(409,'Receiver pairing changed. Read its state again.')
 }
 const token='fcl_'+randomBytes(32).toString('hex'),expiresAt=new Date(Date.now()+900000).toISOString()
 storage(await db().from('planner_flow_jobs').update({status:'expired',request_cipher:null}).eq('username',username).eq('receiver_id',target.id).eq('status','queued').in('kind',['import','input']))
 storage(await db().from('planner_flow_link_grants').update({expires_at:now()}).eq('username',username).eq('receiver_id',target.id))
 storage(await db().from('planner_flow_link_grants').insert({username,receiver_id:target.id,token_hash:hash(token),expires_at:expiresAt}))
 // This capability goes only to trusted native connection code, never an MCP tool.
 return json({receiver:receiverView({...target,username}),transferToken:token,expiresAt})
}
export async function readFlowConnect(username:string,operation:unknown){
 const receiver=await receiverFor(username)
 if(operation==='status')return {receiver:receiverView(receiver)}
 if(!receiver)throw new ApiError(409,'Connect Flow Connect to this account first.')
 if(!Number.isFinite(Date.parse(receiver.heartbeat_at||''))||Date.now()-Date.parse(receiver.heartbeat_at||'')>90000)throw new ApiError(409,'The cloud receiver is offline. Start Flow Connect on its machine; the Mac is not the data source.')
 if(receiver.state?.connected!==true)throw new ApiError(409,'X is not connected on the cloud machine. Finish sign-in through Flow Connect.')
 const input=flowReadSchema.parse(operation)
 const queued=storage(await db().from('planner_flow_jobs').insert({username,receiver_id:receiver.id,kind:'read',request_data:input}).select('id').single())
 for(let i=0;i<24;i++){
  const row=storage(await db().from('planner_flow_jobs').select('status,result').eq('id',queued.id).eq('username',username).eq('receiver_id',receiver.id).single())
  if(row.status==='completed')return row.result
  if(['failed','expired'].includes(row.status))throw new ApiError(409,'The cloud connector could not complete this read. Check status and use a smaller page.')
  await new Promise(r=>setTimeout(r,1000))
 }
 throw new ApiError(504,'The cloud read has not completed. Check status before retrying.')
}
