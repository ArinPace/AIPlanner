import {createHash,randomBytes} from 'node:crypto'
import {z} from 'zod'
import {ApiError,body,db,json} from './cloud.js'
import {storage} from './mcp-auth.js'
import {sealVmCredential,openVmCredential} from './vm-vault.js'
const origin='https://flowgetapp.vercel.app',callback=origin+'/api/flow-connect/x/callback'
export const X_SCOPES=['dm.read','tweet.read','users.read','offline.access']
const hash=(s:string)=>createHash('sha256').update(s).digest('hex'),random=()=>randomBytes(32).toString('base64url'),now=()=>new Date().toISOString()
const appSchema=z.object({clientId:z.string().min(5).max(500).regex(/^[A-Za-z0-9._~+-]+$/),clientSecret:z.string().max(1000).optional()}).strict()
export async function xApp(username:string){return storage(await db().from('planner_flow_x_apps').select('client_id,secret_cipher').eq('username',username).maybeSingle())}
const app=xApp
export async function flowXConfigured(username:string){return Boolean(await app(username))}
export async function handleFlowXApp(request:Request,username:string){
 if(request.method==='GET')return json({configured:await flowXConfigured(username),callbackUrl:callback,scopes:X_SCOPES})
 if(request.method!=='POST')throw new ApiError(405,'Use GET or POST.')
 const input=appSchema.parse(await body(request))
 storage(await db().from('planner_flow_x_apps').upsert({username,client_id:input.clientId,secret_cipher:input.clientSecret?sealVmCredential({clientSecret:input.clientSecret}):null,updated_at:now()},{onConflict:'username'}))
 return json({configured:true,callbackUrl:callback})
}
export async function beginFlowXOAuth(link:{id:string|null;username:string;receiver_id:string|null}){
 const config=await app(link.username)
 if(!config)throw new ApiError(409,'Configure the X OAuth app in Flow first.')
 storage(await db().from('planner_flow_x_oauth').delete().lt('expires_at',now()))
 if(link.receiver_id){const receiver=storage(await db().from('planner_flow_receivers').select('id').eq('id',link.receiver_id).eq('username',link.username).is('revoked_at',null).maybeSingle());if(!receiver)throw new ApiError(409,'The cloud destination is unavailable.')}
 const state=random(),start=random(),verifier=random()
 const row=storage(await db().from('planner_flow_x_oauth').insert({username:link.username,receiver_id:link.receiver_id,grant_id:link.id,state_hash:hash(state),start_hash:hash(start),verifier_cipher:sealVmCredential({verifier,state,clientId:config.client_id,secretCipher:config.secret_cipher})}).select('id').single())
 return {url:origin+'/api/flow-connect/x/start?id='+row.id+'&start='+start}
}
export function xAuthorizationUrl(clientId:string,state:string,verifier:string){
 const url=new URL('https://x.com/i/oauth2/authorize')
 for(const [key,value] of Object.entries({response_type:'code',client_id:clientId,redirect_uri:callback,scope:X_SCOPES.join(' '),state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}))url.searchParams.set(key,value)
 return url.href
}
export async function exchangeXToken(values:Record<string,string>,config:{clientId:string;secretCipher:string|null},send:typeof fetch=fetch){
 const headers:Record<string,string>={'Content-Type':'application/x-www-form-urlencoded'},form=new URLSearchParams(values)
 if(config.secretCipher){const secret=(openVmCredential(config.secretCipher) as unknown as {clientSecret:string}).clientSecret;headers.Authorization='Basic '+Buffer.from(encodeURIComponent(config.clientId)+':'+encodeURIComponent(secret)).toString('base64')}
 else form.set('client_id',config.clientId)
 const response=await send('https://api.x.com/2/oauth2/token',{method:'POST',headers,body:form,signal:AbortSignal.timeout(20000)})
 if(!response.ok)throw new ApiError(409,'X could not authorize this app. Check its OAuth settings and try again.')
 const value=await response.json()
 return z.object({access_token:z.string().min(10).max(10000),refresh_token:z.string().min(10).max(10000).optional(),token_type:z.string(),expires_in:z.number().positive(),scope:z.string()}).parse(value)
}
function page(success:boolean,message:string){return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flow Connect</title><body style="background:#17181c;color:#eee;font:18px system-ui;padding:48px"><h1>Flow Connect</h1><p>'+message+'</p><p>You can close this window and return to Flow.</p>',{status:success?200:400,headers:{'Content-Type':'text/html','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}})}
export async function handleFlowXPublic(request:Request,path:string){
 if(request.method!=='GET')throw new ApiError(405,'Use GET.')
 const url=new URL(request.url)
 if(path.endsWith('/start')){
  const id=z.string().uuid().parse(url.searchParams.get('id')),start=z.string().min(30).max(100).parse(url.searchParams.get('start'))
  const row=storage(await db().from('planner_flow_x_oauth').select('*').eq('id',id).eq('start_hash',hash(start)).is('started_at',null).gt('expires_at',now()).maybeSingle())
  if(!row)throw new ApiError(409,'The sign-in link expired. Start again from Flow.')
  const browser=random(),saved=storage(await db().from('planner_flow_x_oauth').update({started_at:now(),browser_hash:hash(browser)}).eq('id',id).is('started_at',null).select('id').maybeSingle())
  if(!saved)throw new ApiError(409,'The sign-in link was already used.')
  const payload=openVmCredential(row.verifier_cipher) as unknown as {verifier:string;state:string;clientId:string}
  return new Response(null,{status:303,headers:{Location:xAuthorizationUrl(payload.clientId,payload.state,payload.verifier),'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':`flow-x-${id}=${browser}; Path=/api/flow-connect/x/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=600`}})
 }
 if(!path.endsWith('/callback'))throw new ApiError(404,'Unknown X authorization endpoint.')
 const state=url.searchParams.get('state')||''
 if(!/^[A-Za-z0-9_-]{43}$/.test(state))return page(false,'The X sign-in request could not be verified. Start again from Flow.')
 const row=storage(await db().from('planner_flow_x_oauth').select('*').eq('state_hash',hash(state)).is('consumed_at',null).gt('expires_at',now()).maybeSingle())
 if(!row)return page(false,'This X sign-in request expired or was already used.')
 const cookie=request.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('flow-x-'+row.id+'='))?.split('=').slice(1).join('=')||''
 if(!cookie||hash(cookie)!==row.browser_hash)return page(false,'Open the sign-in link in the same browser window that started it.')
 const claimed=storage(await db().from('planner_flow_x_oauth').update({consumed_at:now(),verifier_cipher:null}).eq('id',row.id).is('consumed_at',null).select('id').maybeSingle())
 if(!claimed)return page(false,'This X sign-in request was already used.')
 if(url.searchParams.has('error'))return page(false,'X authorization was cancelled. No connection was changed.')
 const payload=openVmCredential(row.verifier_cipher) as unknown as {verifier:string;clientId:string;secretCipher:string|null}
 try{
  const code=url.searchParams.get('code')||'';if(!code||code.length>3000)throw Error('No code')
  const tokens=await exchangeXToken({grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:payload.verifier},payload)
  if(!X_SCOPES.every(scope=>tokens.scope.split(' ').includes(scope)))return page(false,'X did not grant the required connection permissions. Review the app settings and reconnect.')
  if(!row.receiver_id){
   await (await import('./x-api.js')).saveXAuthorization(row.username,{...tokens,expires_at:Date.now()+tokens.expires_in*1000,client_id:payload.clientId})
   return page(true,'X is authorized for Flow MCP. Return to Flow to see the connection status.')
  }
  const receiver=storage(await db().from('planner_flow_receivers').select('id').eq('id',row.receiver_id).eq('username',row.username).is('revoked_at',null).maybeSingle())
  if(!receiver)return page(false,'Your destination machine changed. Reconnect from Flow.')
  storage(await db().from('planner_flow_jobs').insert({username:row.username,receiver_id:row.receiver_id,grant_id:row.grant_id,kind:'oauth',request_cipher:sealVmCredential({...tokens,expires_at:Date.now()+tokens.expires_in*1000,client_id:payload.clientId})}))
  return page(true,'X authorized Flow. Your cloud receiver will now save and verify the API connection. No browser session was copied.')
 }catch{return page(false,'X authorization could not be completed. Review the app settings and reconnect from Flow.')}
}
export async function refreshFlowX(username:string,input:unknown){
 const value=z.object({refreshToken:z.string().min(10).max(10000)}).strict().parse(input),config=await app(username)
 if(!config)throw new ApiError(409,'The X app is no longer configured.')
 const tokens=await exchangeXToken({grant_type:'refresh_token',refresh_token:value.refreshToken},{clientId:config.client_id,secretCipher:config.secret_cipher})
 return {...tokens,expires_at:Date.now()+tokens.expires_in*1000,client_id:config.client_id}
}
