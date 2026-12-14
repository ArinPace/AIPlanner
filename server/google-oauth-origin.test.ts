import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {startGoogleCalendar,handleAgentRequest} from './agent.js'
const sha=(value:string)=>createHash('sha256').update(value).digest('hex')
test('Google connection uses the initiating Planner origin and mismatched browsers cannot consume its attempt',async()=>{
 const original=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET'] as const,env=Object.fromEntries(keys.map(key=>[key,process.env[key]]))
 Object.assign(process.env,{SUPABASE_URL:'https://oauth-origin.test',SUPABASE_SERVICE_ROLE_KEY:'service',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret'});delete process.env.SUPABASE_SECRET_KEY
 let attempt:any,deletes=0
 globalThis.fetch=async(input,init)=>{const request=new Request(input,init),url=new URL(request.url);assert(url.pathname.endsWith('/planner_oauth_attempts'));if(request.method==='POST'){attempt=await request.json();return new Response(null,{status:201})}if(request.method==='DELETE'){deletes++;assert.equal(url.searchParams.get('browser_hash'),'eq.'+attempt.browser_hash);return Response.json({state_hash:attempt.state_hash})}return Response.json(attempt)}
 try{
  const response=await startGoogleCalendar('arin',true,true,'https://flowgetapp.vercel.app'),data=await response.json() as {url:string},url=new URL(data.url)
  assert.equal(url.searchParams.get('redirect_uri'),'https://flowgetapp.vercel.app/api/agent/oauth/callback/google')
  const browserToken=response.headers.get('set-cookie')!.match(/planner-oauth=([^;]+)/)![1]
  assert.equal(attempt.browser_hash,sha(browserToken))
  const callback='https://flowgetapp.vercel.app/api/agent/oauth/callback/google?state='+url.searchParams.get('state')+'&error=access_denied'
  await assert.rejects(()=>handleAgentRequest(new Request(callback),'\/api/agent/oauth/callback/google',null),/different browser/)
  assert.equal(deletes,0,'A mismatched browser must not burn a valid callback attempt')
  const cancelled=await handleAgentRequest(new Request(callback,{headers:{cookie:'planner-oauth='+browserToken}}),'/api/agent/oauth/callback/google',null)
  assert.equal(cancelled.status,303);assert.equal(cancelled.headers.get('location'),'https://flowgetapp.vercel.app/?connection=cancelled');assert.equal(deletes,1)
  await assert.rejects(()=>startGoogleCalendar('arin',true,true,'https://attacker.example'),/Planner website/)
 }finally{globalThis.fetch=original;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})
