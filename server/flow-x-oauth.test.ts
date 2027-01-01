import test from 'node:test'
import assert from 'node:assert/strict'
import {xAuthorizationUrl,exchangeXToken,X_SCOPES,handleFlowXPublic} from './flow-x-oauth.js'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {sealVmCredential} from './vm-vault.js'
test('X authorization uses S256, exact callback, and explicit refresh/message scopes',()=>{
 const url=new URL(xAuthorizationUrl('public-client','state-value','v'.repeat(43)))
 assert.equal(url.origin,'https://x.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('redirect_uri'),'https://flowgetapp.vercel.app/api/flow-connect/x/callback')
 assert.notEqual(url.searchParams.get('code_challenge'),'v'.repeat(43));assert.equal(url.searchParams.get('scope'),X_SCOPES.join(' '));assert.equal(url.searchParams.has('client_secret'),false)
})
test('OAuth callback requires the initiating browser and state, saves direct API access once, and rejects replay',async()=>{
 const original=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','CONNECTION_ENCRYPTION_KEY'],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://oauth.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service';delete process.env.SUPABASE_SECRET_KEY;process.env.CONNECTION_ENCRYPTION_KEY='a'.repeat(64)
 const hash=(v:string)=>createHash('sha256').update(v).digest('hex'),state=randomBytes(32).toString('base64url'),browser=randomBytes(32).toString('base64url'),id=randomUUID()
 const row:any={id,username:'owner',receiver_id:null,grant_id:null,state_hash:hash(state),browser_hash:hash(browser),consumed_at:null,expires_at:new Date(Date.now()+600000).toISOString(),verifier_cipher:sealVmCredential({verifier:'v'.repeat(43),clientId:'public-client',secretCipher:null})}
 let exchanges=0,stored:any=null
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url)
  if(url.host==='api.x.com'){exchanges++;return Response.json({access_token:'synthetic-access-token',refresh_token:'synthetic-refresh-token',expires_in:7200,token_type:'bearer',scope:X_SCOPES.join(' ')})}
  const table=url.pathname.split('/').at(-1)
  if(table==='planner_x_connections'){assert.equal(request.method,'POST');stored=await request.json();return Response.json(null)}
  assert.equal(table,'planner_flow_x_oauth')
  const matches=[...url.searchParams].every(([key,v])=>{if(key==='select')return true;if(v==='is.null')return row[key]==null;if(v.startsWith('eq.'))return row[key]===v.slice(3);if(v.startsWith('gt.'))return row[key]>v.slice(3);throw Error('Unexpected filter')})
  if(!matches)return Response.json(null)
  if(request.method==='PATCH')Object.assign(row,await request.json())
  return Response.json({...row})
 }
 const callback=(s=state,cookie=browser)=>handleFlowXPublic(new Request('https://flowgetapp.vercel.app/api/flow-connect/x/callback?state='+s+'&code=one-use-code',{headers:{Cookie:'flow-x-'+id+'='+cookie}}),'/api/flow-connect/x/callback')
 try{
  assert.equal((await callback(state,'wrong-browser')).status,400);assert.equal(exchanges,0)
  assert.equal((await callback('bad-state')).status,400);assert.equal(exchanges,0)
  const response=await callback();assert.equal(response.status,200);assert.equal(exchanges,1);assert.equal(stored.username,'owner');assert.equal(stored.credentials.includes('synthetic-access-token'),false);assert.equal(row.verifier_cipher,null)
  assert.equal((await callback()).status,400);assert.equal(exchanges,1)
 }finally{globalThis.fetch=original;for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k]}}
})
test('confidential token exchange keeps client secret out of URL and errors',async()=>{
 const saved=process.env.CONNECTION_ENCRYPTION_KEY;process.env.CONNECTION_ENCRYPTION_KEY='a'.repeat(64)
 try{
  const secretCipher=sealVmCredential({clientSecret:'synthetic-secret'})
  const result=await exchangeXToken({grant_type:'authorization_code',code:'one-use-code',code_verifier:'v'.repeat(43)},{clientId:'public-client',secretCipher},async(url,options)=>{
   assert.equal(String(url),'https://api.x.com/2/oauth2/token');const headers=options!.headers as Record<string,string>;assert.ok(headers.Authorization.startsWith('Basic '));assert.ok(!String(options!.body).includes('synthetic-secret'))
   return Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:7200,scope:X_SCOPES.join(' ')})
  });assert.equal(result.token_type,'bearer')
  await assert.rejects(()=>exchangeXToken({grant_type:'refresh_token',refresh_token:'synthetic-refresh'},{clientId:'public-client',secretCipher},async()=>Response.json({secret:'must-not-relay'},{status:401})),error=>error instanceof Error&&!error.message.includes('must-not-relay'))
 }finally{if(saved===undefined)delete process.env.CONNECTION_ENCRYPTION_KEY;else process.env.CONNECTION_ENCRYPTION_KEY=saved}
})
