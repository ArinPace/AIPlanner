import test from 'node:test'
import assert from 'node:assert/strict'
import {handleVmRequest} from './vm.js'
test('Flow gets a dedicated account-owned Codex conversation without resetting Agent main',async()=>{
 const previousFetch=globalThis.fetch,oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY
 process.env.SUPABASE_URL='https://flow-chat.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service'
 const id='11111111-1111-4111-8111-111111111111',calls:string[]=[]
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url),table=url.pathname.split('/').at(-1)!
  calls.push(table)
  if(table==='planner_ensure_flow_chat'){assert.deepEqual(await request.json(),{p_username:'owner'});return Response.json(id)}
  assert.equal(table,'planner_vm_chats');assert.equal(request.method,'GET');assert.equal(url.searchParams.get('username'),'eq.owner');assert.equal(url.searchParams.get('id'),'eq.'+id)
  return Response.json({id,title:'Flow Chat',is_main:false})
 }
 try{
  const result=await handleVmRequest(new Request('https://planner.test/api/agent/vm/flow'),'/api/agent/vm/flow','owner')
  assert.deepEqual(await result.json(),{chat:{id,title:'Flow Chat',is_main:false}})
  assert.deepEqual(calls,['planner_ensure_flow_chat','planner_vm_chats'])
 }finally{globalThis.fetch=previousFetch;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey}
})
