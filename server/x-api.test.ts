import test from 'node:test'
import assert from 'node:assert/strict'
import {xReadPath,xReadSchema,registerXApiTools,readXApi} from './x-api.js'
import {sealVmCredential} from './vm-vault.js'
test('X reads allow only bounded official read endpoints',()=>{
 assert.equal(xReadPath({kind:'profile'}),'/2/users/me')
 const url=new URL(xReadPath({kind:'direct_messages',conversationId:'12-34',limit:5,nextToken:'page2'}),'https://api.x.com')
 assert.equal(url.pathname,'/2/dm_conversations/12-34/dm_events');assert.equal(url.searchParams.get('max_results'),'5');assert.equal(url.searchParams.get('pagination_token'),'page2')
 assert.equal(xReadSchema.safeParse({kind:'send_message'}).success,false)
 assert.equal(xReadSchema.safeParse({kind:'direct_messages',conversationId:'../../users/me'}).success,false)
 assert.equal(xReadSchema.safeParse({kind:'direct_messages',limit:1000}).success,false)
 assert.throws(()=>xReadPath({kind:'chat_events'}),/conversation ID/)
})
test('X tools register within Flow with read-only scope and no credential inputs',()=>{
 const tools:any[]=[];registerXApiTools((...args)=>tools.push(args),'owner')
 assert.deepEqual(tools.map(t=>t[0]),['planner_x_read','planner_x_api_read'])
 for(const t of tools){assert.equal(t[3],'planner:read');assert.equal(t[4],true);assert.equal('access_token' in t[2],false)}
})
test('X reads are owner-scoped and never expose OAuth tokens or provider error bodies',async()=>{
 const old=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','CONNECTION_ENCRYPTION_KEY'],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://x-api.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service';delete process.env.SUPABASE_SECRET_KEY;process.env.CONNECTION_ENCRYPTION_KEY='a'.repeat(64)
 let denied=false,providerCalls=0
 const credentials=sealVmCredential({access_token:'synthetic-private-access',expires_at:Date.now()+3600000,client_id:'synthetic-client'})
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url)
  if(url.host==='x-api.test'){
   assert.equal(url.searchParams.get('username'),'eq.owner')
   if(request.method==='PATCH')return Response.json(null)
   return Response.json({username:'owner',credentials,connected_at:new Date().toISOString()})
  }
  assert.equal(url.origin,'https://api.x.com');assert.equal(request.method,'GET');assert.equal(request.headers.get('Authorization'),'Bearer synthetic-private-access');providerCalls++
  return denied?Response.json({detail:'private-provider-error'},{status:402}):Response.json({data:{id:'123',username:'Example'}})
 }
 try{
  const result=await readXApi('owner',{kind:'profile'});assert.equal(JSON.stringify(result).includes('synthetic-private-access'),false);assert.equal((result.data as any).data.username,'Example')
  denied=true;await assert.rejects(()=>readXApi('owner',{kind:'profile'}),e=>e instanceof Error&&e.message.includes('credits')&&!e.message.includes('private-provider-error'))
  assert.equal(providerCalls,2)
 }finally{globalThis.fetch=old;for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k]}}
})
