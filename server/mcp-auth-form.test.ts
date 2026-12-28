import test from 'node:test'
import assert from 'node:assert/strict'
import {oauthFormPolicy,MCP_SCOPES} from './mcp-auth.js'
test('OAuth form allows its validated callback redirect without arbitrary destinations',()=>{
 const policy=oauthFormPolicy('https://chatgpt.com/connector_platform_oauth_redirect')
 assert.match(policy,/form-action 'self' https:\/\/chatgpt\.com;/)
 assert.match(policy,/default-src 'none'/);assert.match(policy,/frame-ancestors 'none'/)
 assert(!policy.includes('*'))
 assert.match(oauthFormPolicy('http://127.0.0.1:4317/callback'),/form-action 'self' http:\/\/127\.0\.0\.1:4317;/)
 for(const url of ['https://evil.example/callback','https://chatgpt.com.evil.example/callback','https://user:pass@chatgpt.com/callback'])assert.throws(()=>oauthFormPolicy(url))
})

test('Flow OAuth advertises only Planner data scopes',()=>{assert.deepEqual(MCP_SCOPES,['planner:read','planner:write'])})

test('legacy browser scope is discarded when a ChatGPT client reconnects',async()=>{
 const {oauthRoute,MCP_RESOURCE}=await import('./mcp-auth.js')
 const savedFetch=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'],env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://scope.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';delete process.env.SUPABASE_SECRET_KEY
 let savedScope=''
 const redirect='https://chatgpt.com/connector_platform_oauth_redirect'
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),path=new URL(request.url).pathname
  if(path.endsWith('/planner_mcp_clients'))return Response.json({id:'client',name:'ChatGPT',redirect_uris:[redirect]})
  assert(path.endsWith('/planner_mcp_requests'));const row=await request.json() as {scope:string};savedScope=row.scope;return Response.json({id:'request'})
 }
 try{
  const query=new URLSearchParams({client_id:'client',redirect_uri:redirect,response_type:'code',code_challenge_method:'S256',code_challenge:'a'.repeat(43),state:'fixture',resource:MCP_RESOURCE,scope:'planner:read planner:write browser:read'})
  const response=await oauthRoute(new Request('https://flowgetapp.vercel.app/api/mcp/oauth/authorize?'+query),'/api/mcp/oauth/authorize')
  assert.equal(savedScope,'planner:read planner:write');assert(!((await response.text()).includes('Browser Use sessions')))
 }finally{globalThis.fetch=savedFetch;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})
