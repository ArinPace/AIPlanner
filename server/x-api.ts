import {z} from 'zod'
import {ApiError,body,db,json} from './cloud.js'
import {storage} from './mcp-auth.js'
import {openVmCredential,sealVmCredential} from './vm-vault.js'
import {beginFlowXOAuth,exchangeXToken,flowXConfigured,xApp} from './flow-x-oauth.js'
type Tokens={access_token:string;refresh_token?:string;expires_at:number;client_id:string}
type Connection={username:string;credentials:string;connected_at:string;refresh_lease_until:string|null}
const fields='username,credentials,connected_at,refresh_lease_until'
const readConnection=async(username:string):Promise<Connection|null>=>storage(await db().from('planner_x_connections').select(fields).eq('username',username).maybeSingle())
export async function saveXAuthorization(username:string,tokens:Tokens){storage(await db().from('planner_x_connections').upsert({username,credentials:sealVmCredential(tokens),connected_at:new Date().toISOString(),refresh_lease_until:null,last_error:null},{onConflict:'username'}))}
export async function xStatus(username:string){
 const row=storage(await db().from('planner_x_connections').select('connected_at,last_error').eq('username',username).maybeSingle())
 return {configured:await flowXConfigured(username),connected:!!row,connectedAt:row?.connected_at||null,needsReconnect:row?.last_error==='reconnect',error:row?.last_error||null,execution:'Flow MCP accesses the X API in the cloud; your Mac can be closed.',coverage:'Read-only profile, API-visible direct messages and X Chat metadata. Encrypted X Chat text requires separate official key setup.'}
}
async function token(c:Connection){
 const prior=openVmCredential(c.credentials) as unknown as Tokens
 if(prior.expires_at>Date.now()+60000)return prior.access_token
 const lease=new Date(Date.now()+45000).toISOString()
 const locked=storage(await db().from('planner_x_connections').update({refresh_lease_until:lease}).eq('username',c.username).eq('connected_at',c.connected_at).or('refresh_lease_until.is.null,refresh_lease_until.lt.'+new Date().toISOString()).select('credentials').maybeSingle())
 if(!locked)throw new ApiError(409,'X access is refreshing. Retry shortly.')
 try{
  const latest=openVmCredential(locked.credentials) as unknown as Tokens
  if(latest.expires_at>Date.now()+60000)return latest.access_token
  const app=await xApp(c.username)
  if(!app||app.client_id!==latest.client_id||!latest.refresh_token)throw new ApiError(401,'Reconnect X to renew API access.')
  const result=await exchangeXToken({grant_type:'refresh_token',refresh_token:latest.refresh_token},{clientId:app.client_id,secretCipher:app.secret_cipher})
  const fresh={...latest,...result,expires_at:Date.now()+result.expires_in*1000,refresh_token:result.refresh_token||latest.refresh_token}
  const saved=storage(await db().from('planner_x_connections').update({credentials:sealVmCredential(fresh),last_error:null}).eq('username',c.username).eq('connected_at',c.connected_at).select('username').maybeSingle())
  if(!saved)throw new ApiError(409,'The X connection changed. Retry.')
  return fresh.access_token
 }finally{storage(await db().from('planner_x_connections').update({refresh_lease_until:null}).eq('username',c.username).eq('connected_at',c.connected_at).eq('refresh_lease_until',lease))}
}
export const xReadSchema=z.object({kind:z.enum(['profile','direct_messages','chat_conversations','chat_events']),conversationId:z.string().regex(/^[A-Za-z0-9:_-]{1,200}$/).optional(),nextToken:z.string().min(1).max(2000).optional(),limit:z.number().int().min(1).max(25).default(10)}).strict()
export function xReadPath(input:unknown){
 const args=xReadSchema.parse(input),query=new URLSearchParams()
 if(args.kind==='profile')return '/2/users/me'
 query.set('max_results',String(args.limit))
 if(args.nextToken)query.set(args.kind==='direct_messages'?'pagination_token':'pagination_token',args.nextToken)
 if(args.kind==='direct_messages'){query.set('dm_event.fields','id,text,event_type,dm_conversation_id,created_at');return '/2/'+(args.conversationId?'dm_conversations/'+encodeURIComponent(args.conversationId)+'/dm_events':'dm_events')+'?'+query}
 if(args.kind==='chat_conversations')return '/2/chat/conversations?'+query
 if(!args.conversationId)throw new ApiError(400,'Choose an X Chat conversation ID.')
 return '/2/chat/conversations/'+encodeURIComponent(args.conversationId)+'/events?'+query
}
export async function readXApi(username:string,input:unknown){
 const path=xReadPath(input),c=await readConnection(username)
 if(!c)throw new ApiError(409,'Connect X API in Flow first.')
 const access=await token(c)
 const response=await fetch('https://api.x.com'+path,{headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(20000)})
 if(!response.ok){
  const error=response.status===402?'credits_required':response.status===429?'rate_limited':response.status===403?'access_denied':response.status===401?'reconnect':'temporarily_unavailable'
  storage(await db().from('planner_x_connections').update({last_error:error}).eq('username',username).eq('connected_at',c.connected_at))
  throw new ApiError(response.status===402?402:response.status===429?429:409,{credits_required:'X requires API credits. No credits have been purchased.',rate_limited:'X API is rate limited. Retry later.',access_denied:'X denied API access. Check the app permissions.',reconnect:'Reconnect X to renew API access.',temporarily_unavailable:'X API is temporarily unavailable.'}[error])
 }
 const data=await response.json()
 storage(await db().from('planner_x_connections').update({last_error:null}).eq('username',username).eq('connected_at',c.connected_at))
 return {data,source:'Official X API',coverage:'Only data returned by X is included. Encoded X Chat events are encrypted, not readable message text. API history and access limits apply.'}
}
export async function handleXApi(request:Request,username:string){
 if(request.method==='GET')return json(await xStatus(username))
 if(request.method==='DELETE'){storage(await db().from('planner_x_connections').delete().eq('username',username));return json({connected:false})}
 if(request.method!=='POST')throw new ApiError(405,'Use GET, POST or DELETE.')
 const input=await body(request)
 if(input.action==='connect')return json(await beginFlowXOAuth({username,id:null,receiver_id:null}))
 throw new ApiError(400,'Unknown X API action.')
}
type Add=(name:string,description:string,schema:z.ZodRawShape,scope:string,readOnly:boolean,execute:(args:any)=>Promise<unknown>)=>void
export function registerXApiTools(add:Add,username:string){
 add('planner_x_read','Read X API authorization status for this Flow account. No tokens are returned and no browser or local machine is required.',{},'planner:read',true,()=>xStatus(username))
 add('planner_x_api_read','Read the connected user’s X profile, API-visible direct messages, X Chat conversations or events. Read-only; cannot send, delete or post. Follow nextToken for pagination. Encrypted encoded_event is not plaintext; never claim encrypted messages were read. X API credits and access limits apply.',xReadSchema.shape,'planner:read',true,input=>readXApi(username,input))
}
