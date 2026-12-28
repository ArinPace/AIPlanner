import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {createPlannerMcp} from './mcp.js'
import {plannerMcpConnection} from './mcp-connection.js'
test('workspace tools are discoverable and deny missing scopes before accessing storage',async()=>{
 const server=createPlannerMcp('owner',[]),client=new Client({name:'workspace-test',version:'1'})
 const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(b);await client.connect(a)
 try{
  const tools=(await client.listTools()).tools
  for(const [name,args,scope] of [
   ['planner_agent_model_read',{},'planner:read'],['planner_agent_model_update',{expected:{},options:{reset:true}},'planner:write'],['planner_lists_read',{},'planner:read'],['planner_lists_manage',{action:'create',name:'Example',revision:0},'planner:write'],
   ['planner_subscription_chats_read',{},'planner:read'],['planner_subscription_messages_read',{chatId:'a1111111-1111-4111-8111-111111111111'},'planner:read'],
   ['planner_subscription_chat_update',{id:'a1111111-1111-4111-8111-111111111111',title:'New'},'planner:write'],
  ] as const){assert(tools.some(t=>t.name===name));const result=await client.callTool({name,arguments:args});assert(result.isError);assert.match(JSON.stringify(result),new RegExp(scope))}
 }finally{await client.close();await server.close()}
})
test('subscription history rejects an unowned chat and connection status reads only grant metadata',async()=>{
 const old=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'],env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://workspace.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';delete process.env.SUPABASE_SECRET_KEY
 const server=createPlannerMcp('owner',['planner:read']),client=new Client({name:'ownership-test',version:'1'})
 const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(b);await client.connect(a)
 globalThis.fetch=async(input,init)=>{
  const url=new URL(new Request(input,init).url);assert.equal(url.searchParams.get('username'),'eq.owner')
  if(url.pathname.endsWith('planner_mcp_tokens')){assert.equal(url.searchParams.get('select'),'scope');assert.equal(url.searchParams.get('revoked_at'),'is.null');assert(url.searchParams.get('refresh_expires_at')?.startsWith('gt.'));return Response.json([])}
  assert(url.pathname.endsWith('planner_subscription_chats'),'Foreign chat must never reach message storage');return Response.json(null)
 }
 try{
  const result=await client.callTool({name:'planner_subscription_messages_read',arguments:{chatId:'a1111111-1111-4111-8111-111111111111'}});assert(result.isError);assert.match(JSON.stringify(result),/Chat not found/)
  assert.deepEqual(await plannerMcpConnection('owner'),{connected:false,serverUrl:'https://flowgetapp.vercel.app/api/mcp',scopes:[]})
 }finally{globalThis.fetch=old;await client.close();await server.close();for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k]}}
})
