import test from 'node:test'
import assert from 'node:assert/strict'
import {editQueuedMessage,returnQueuedMessage} from './queued-message.js'

test('queued editing preserves order and attachments; returning to draft is owner-scoped and rejects started jobs',async()=>{
 process.env.SUPABASE_URL='https://queued-message.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
 const original=globalThis.fetch
 const attachment={id:'attachment',data:'private-payload'}
 let job={id:'job',chat_id:'chat',username:'owner',kind:'chat',status:'waiting',message:'Before',created_at:'2026-12-26T12:00:00Z',attachment_payload:[attachment],result:{}}
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url),patch=await req.json() as Partial<typeof job>
  assert.equal(req.method,'PATCH')
  for(const [key,value] of Object.entries({username:'owner',id:'job',chat_id:'chat',kind:'chat',status:'waiting'}))assert.equal(url.searchParams.get(key),'eq.'+value)
  if(job.status!=='waiting')return Response.json([])
  job={...job,...patch}
  return Response.json([job])
 }
 try{
  await editQueuedMessage('owner','job','chat','After')
  assert.equal(job.message,'After');assert.equal(job.created_at,'2026-12-26T12:00:00Z');assert.equal(job.status,'waiting');assert.deepEqual(job.attachment_payload,[attachment])
  const draft=await returnQueuedMessage('owner','job','chat')
  assert.deepEqual(draft,{chatId:'chat',message:'After',attachments:[attachment]});assert.equal(job.status,'cancelled');assert.deepEqual(job.result,{returnedToDraft:true})
  await assert.rejects(()=>returnQueuedMessage('owner','job','chat'),(error:any)=>error.status===409)
  job.status='running'
  await assert.rejects(()=>editQueuedMessage('owner','job','chat','Too late'),(error:any)=>error.status===409)
  assert.equal(job.message,'After');assert.equal(job.status,'running')
 }finally{globalThis.fetch=original}
})
