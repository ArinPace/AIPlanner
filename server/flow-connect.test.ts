import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {sealVmCredential} from './vm-vault.js'
import {handleFlowConnectPublic,handleFlowConnect,flowReadSchema} from './flow-connect.js'
const digest=(x:string)=>createHash('sha256').update(x).digest('hex')
test('cloud sign-in transfer is owner-bound, opaque to read APIs, and claimed only once',async()=>{
 const previous=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','CONNECTION_ENCRYPTION_KEY'],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://flow-receiver.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service';process.env.CONNECTION_ENCRYPTION_KEY='a'.repeat(64);delete process.env.SUPABASE_SECRET_KEY
 const tables:Record<string,any[]>={planner_flow_receivers:[],planner_flow_link_grants:[],planner_flow_jobs:[],planner_flow_x_apps:[]}
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url),table=url.pathname.split('/').at(-1)!,rows=tables[table];assert.ok(rows,'unexpected table')
  const match=(row:any)=>[...url.searchParams].every(([key,raw])=>{
   if(['select','order','limit'].includes(key))return true
   const dot=raw.indexOf('.'),op=raw.slice(0,dot),value=raw.slice(dot+1),field=row[key]
   if(op==='eq')return String(field)===value;if(op==='is')return value==='null'&&field==null;if(op==='gt')return String(field)>value;if(op==='lt')return String(field)<value
   if(op==='in')return value.slice(1,-1).split(',').includes(field)
   throw Error('unsupported query filter')
  })
  let output=rows.filter(match)
  if(req.method==='POST'){
   const value=await req.json() as any
   if(table==='planner_flow_jobs'&&value.kind==='import'&&rows.some(r=>r.kind==='import'&&r.grant_id===value.grant_id))return Response.json({code:'23505'},{status:409})
   const row={id:randomUUID(),username:null,revoked_at:null,state:{},created_at:new Date().toISOString(),pairing_expires_at:new Date(Date.now()+900000).toISOString(),expires_at:new Date(Date.now()+120000).toISOString(),status:'queued',...value};rows.push(row);output=[row]
  }else if(req.method==='PATCH'){const value=await req.json();output.forEach(row=>Object.assign(row,value))}
  else if(req.method==='DELETE'){tables[table]=rows.filter(r=>!match(r))}
  if(url.searchParams.get('order')?.includes('desc'))output=output.slice().reverse()
  if(url.searchParams.has('limit'))output=output.slice(0,Number(url.searchParams.get('limit')))
  const fields=url.searchParams.get('select')?.split(',');if(fields)output=output.map(row=>Object.fromEntries(fields.map(k=>[k,row[k]])))
  if(req.method==='HEAD')return new Response(null,{headers:{'content-range':'0-0/'+output.length}})
  return Response.json(req.headers.get('accept')?.includes('vnd.pgrst.object')?output[0]||null:output)
 }
 const publicCall=(path:string,token:string|undefined,value?:unknown)=>handleFlowConnectPublic(new Request('https://flow.test'+path,{method:value===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(value===undefined?{}:{body:JSON.stringify(value)})}),path)
 try{
  const machineToken='fcr_'+'b'.repeat(64)
  const registered=await (await publicCall('/api/flow-connect/receiver/register',undefined,{tokenHash:digest(machineToken),label:'Test cloud'})).json() as any
  const pair=await (await handleFlowConnect(new Request('https://flow.test/api/flow-connect',{method:'POST',body:JSON.stringify({receiverId:registered.id})}),'owner')).json() as any
  assert.ok(pair.transferToken.startsWith('fcl_'))
  await assert.rejects(()=>handleFlowConnect(new Request('https://flow.test/api/flow-connect',{method:'POST',body:JSON.stringify({receiverId:registered.id})}),'other'),/not found/)
  const tokens={access_token:'synthetic-oauth-access-token',refresh_token:'synthetic-oauth-refresh-token'}
  await assert.rejects(()=>publicCall('/api/flow-connect/link',pair.transferToken,{action:'import',cookies:{auth_token:'not-accepted',ct0:'not-accepted'}}),/official X OAuth/)
  // Simulate the authenticated OAuth callback delivering its encrypted token payload.
  const queued={id:randomUUID()};tables.planner_flow_jobs.push({...queued,username:'owner',receiver_id:registered.id,grant_id:tables.planner_flow_link_grants[0].id,kind:'oauth',status:'queued',request_cipher:sealVmCredential(tokens),created_at:new Date().toISOString(),expires_at:new Date(Date.now()+120000).toISOString()})
  assert.ok(!JSON.stringify(tables.planner_flow_jobs).includes(tokens.access_token));assert.ok(tables.planner_flow_jobs[0].request_cipher)
  const status=await (await publicCall('/api/flow-connect/link',pair.transferToken)).json();assert.ok(!JSON.stringify(status).includes(tokens.access_token));assert.ok(!JSON.stringify(status).includes('request_cipher'))
  const first=await (await publicCall('/api/flow-connect/receiver/claim',machineToken,{state:{connected:false}})).json() as any
  assert.equal(first.job.id,queued.id);assert.deepEqual(first.job.input,tokens);assert.equal(tables.planner_flow_jobs[0].request_cipher,null)
  const again=await (await publicCall('/api/flow-connect/receiver/claim',machineToken,{state:{connected:false}})).json() as any;assert.equal(again.job,null)
  await assert.rejects(()=>publicCall('/api/flow-connect/receiver/claim','fcr_'+'c'.repeat(64),{state:{connected:false}}),/authorization/)
  await publicCall('/api/flow-connect/receiver/finish',machineToken,{id:queued.id,ok:true,state:{connected:true,account:'example'}})
  const final=await (await publicCall('/api/flow-connect/link',pair.transferToken)).json() as any;assert.equal(final.receiver.state.connected,true)
  tables.planner_flow_link_grants[0].expires_at=new Date(Date.now()-1).toISOString()
  await assert.rejects(()=>publicCall('/api/flow-connect/link',pair.transferToken,{action:'oauth_start'}),/expired/)
 }finally{globalThis.fetch=previous;for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key]}}
})
test('X transfer and reads accept only expected bounded fields',()=>{
 assert.equal(flowReadSchema.safeParse({operation:'send_message',text:'no'}).success,false)
 assert.equal(flowReadSchema.safeParse({operation:'read_chat',chat_id:'a',limit:1000}).success,false)
})
