import test from 'node:test'
import assert from 'node:assert/strict'
import {handleVmRequest} from './vm.js'
test('Send now promotes the existing job with the authenticated owner and chat',async()=>{
 const fetch=globalThis.fetch,url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY
 process.env.SUPABASE_URL='https://queue.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service'
 const id='11111111-1111-4111-8111-111111111111',chatId='22222222-2222-4222-8222-222222222222'
 let calls=0
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init);calls++
  assert.equal(new URL(request.url).pathname,'/rest/v1/rpc/planner_vm_send_queued_now')
  assert.deepEqual(await request.json(),{p_username:'owner',p_chat:chatId,p_job:id})
  return Response.json({id,status:'queued'})
 }
 try{
  const response=await handleVmRequest(new Request('https://planner.test/api/agent/vm/send-now',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,chatId,username:'other-user'})}),'/api/agent/vm/send-now','owner')
  assert.deepEqual(await response.json(),{id,status:'queued'});assert.equal(calls,1)
 }finally{globalThis.fetch=fetch;if(url===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=url;if(key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=key}
})
