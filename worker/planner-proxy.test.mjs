import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {gunzipSync} from 'node:zlib'
import {mkdtemp,readFile,rm,readdir} from 'node:fs/promises'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
for(const lostResponse of [false,true])test('Planner proxy resumes and archives publication '+(lostResponse?'after a lost response':'normally'),async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'planner-draft-')),calls=[]
 const stage={username:'owner',id:'00000000-0000-4000-8000-000000000001',version:1,status:'draft',base_revision:4,approved_revision:null,account_id:null,payload:{calendar:{events:[],tags:[],hiddenTagIds:[]},google:{events:[],mappings:[],sources:[],timeMin:'2026-12-14T00:00:00Z',timeMax:'2026-12-15T00:00:00Z'},issues:[],resolutions:{}}},envelope={stage,signature:'test'}
 const api=http.createServer(async(request,response)=>{
  let raw='';for await(const chunk of request)raw+=chunk
  const message=JSON.parse(raw||'{}');if(message.id===undefined){response.writeHead(202);response.end();return}
  let result
  if(message.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'fake-planner',version:'1'}}
  else if(message.method==='tools/list')result={tools:['planner_vm_calendar_draft','planner_calendar_stage_prepare','planner_calendar_stage_edit','planner_calendar_stage_read','planner_calendar_stage_publish'].map(name=>({name,inputSchema:{type:'object'}}))}
  else if(message.method==='tools/call'){
   assert.equal(request.headers['x-planner-job'],'00000000-0000-4000-8000-000000000002')
   if(message.params.name==='planner_calendar_stage_read'){
    assert(lostResponse);assert.equal(message.params.arguments.id,stage.id)
    response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify({jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:'Published'}],structuredContent:{result:{id:stage.id,status:'published',approvedRevision:5}}}}));return
   }
   assert.equal(message.params.name,'planner_vm_calendar_draft');const args=message.params.arguments;calls.push(args.operation)
   let value
   if(args.operation==='prepare')value={id:stage.id,version:1,envelope}
   else if(args.operation==='edit'){assert.equal(args.envelope.stage.version,1);value={id:stage.id,version:2,envelope:{...envelope,stage:{...stage,version:2}}}}
   else if(args.operation==='read'){assert.equal(args.envelope.stage.version,2);value={id:stage.id,version:2}}
   else {assert.equal(args.envelope.encoding,'gzip-base64');assert.equal(JSON.parse(gunzipSync(Buffer.from(args.envelope.data,'base64'))).stage.version,1);assert.equal(args.args.edits.length,1);value={publishedToPlanner:true,revision:5}}
   result={content:[{type:'text',text:JSON.stringify(value)}],structuredContent:{result:value}}
   if(lostResponse&&args.operation==='publish')result={isError:true,content:[{type:'text',text:'Publication response timed out'}]}
  }else throw Error('Unexpected '+message.method)
  response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify({jsonrpc:'2.0',id:message.id,result}))
 })
 await new Promise(resolve=>api.listen(0,'127.0.0.1',resolve))
 const env={...process.env,PLANNER_DATA_DIR:directory,PLANNER_ORIGIN:'http://127.0.0.1:'+api.address().port,PLANNER_JOB_ID:'00000000-0000-4000-8000-000000000002',PLANNER_JOB_LEASE:'lease',PLANNER_WORKER_TOKEN:'test',PLANNER_CHAT_ID:'00000000-0000-4000-8000-000000000003'}
 const connect=async()=>{const client=new Client({name:'test',version:'1'});await client.connect(new StdioClientTransport({command:process.execPath,args:[new URL('./planner-proxy.mjs',import.meta.url).pathname],env,stderr:'pipe'}));return client}
 let client
 try{
  client=await connect();assert(!(await client.listTools()).tools.some(tool=>tool.name==='planner_vm_calendar_draft'))
  const prepared=await client.callTool({name:'planner_calendar_stage_prepare',arguments:{}});assert(!JSON.stringify(prepared).includes('signature'))
  await client.callTool({name:'planner_calendar_stage_edit',arguments:{id:stage.id,version:1,events:[]}})
  const filename=path.join(directory,'calendar-drafts',env.PLANNER_CHAT_ID+'.json')
  assert.equal(JSON.parse(await readFile(filename,'utf8')).stage.version,2)
  await client.close();client=await connect()
  const resumed=await client.callTool({name:'planner_calendar_stage_prepare',arguments:{}});assert.equal(resumed.structuredContent.result.version,2)
  await client.callTool({name:'planner_calendar_stage_publish',arguments:{id:stage.id,version:2,reviewSummary:'Reviewed.'}})
  assert.deepEqual(calls,['prepare','publish']);assert((await readdir(path.dirname(filename))).includes(stage.id+'.published.json'))
 }finally{await client?.close();await new Promise(resolve=>api.close(resolve));await rm(directory,{recursive:true,force:true})}
})
