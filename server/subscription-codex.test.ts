import test from 'node:test'
import assert from 'node:assert/strict'
import {handleSubscriptionChat} from './subscription-chat.js'
test('Codex Cloud /local conversation links bind to the authenticated subscription chat',async()=>{
 const previous=globalThis.fetch,oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY
 process.env.SUPABASE_URL='https://codex.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service'
 const id='11111111-1111-4111-8111-111111111111',url='https://chatgpt.com/local/22222222-2222-4222-8222-222222222222';let linked=false
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init),address=new URL(req.url);assert.equal(address.pathname,'/rest/v1/planner_subscription_chats');assert.equal(address.searchParams.get('username'),'eq.owner');assert.equal(address.searchParams.get('id'),'eq.'+id);if(req.method==='PATCH'){assert.deepEqual(await req.json(),{provider_url:url});linked=true;return Response.json({id})}return Response.json({id,provider_url:null})}
 const bind=(target:string)=>handleSubscriptionChat(new Request('https://planner.test/api/subscription-chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'relay_bind',chatId:id,url:target})}),'owner')
 try{assert.deepEqual(await(await bind(url)).json(),{ok:true});assert(linked);await assert.rejects(()=>bind('https://evil.test/local/22222222-2222-4222-8222-222222222222'))}finally{globalThis.fetch=previous;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey}
})
