import assert from 'node:assert/strict'
import http from 'node:http'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {CodexRpc} from '../worker/rpc.mjs'
import {ensurePlannerTools} from '../worker/planner-tools-ready.mjs'
const names=['planner_calendar_read','planner_calendar_stage_prepare','planner_calendar_stage_edit','planner_calendar_stage_publish'],seen=[]
const server=http.createServer(async(req,res)=>{
 if(req.method!=='POST'){res.writeHead(405);res.end();return}
 const chunks=[];for await(const chunk of req)chunks.push(chunk)
 const input=JSON.parse(Buffer.concat(chunks).toString());seen.push({method:input.method,job:req.headers['x-planner-job'],lease:req.headers['x-planner-lease']})
 if(input.id===undefined){res.writeHead(202);res.end();return}
 const result=input.method==='initialize'?{protocolVersion:input.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'planner-test',version:'1'}}:input.method==='tools/list'?{tools:names.map(name=>({name,description:'Read-only startup fixture',inputSchema:{type:'object',properties:{}}}))}:{}
 res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id:input.id,result}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const temp=await mkdtemp(path.join(os.tmpdir(),'planner-tool-startup-'));await mkdir(path.join(temp,'codex'))
let rpc
try{
 rpc=new CodexRpc(path.resolve('worker/node_modules/.bin/codex'),['app-server','--listen','stdio://'],{env:{...process.env,CODEX_HOME:path.join(temp,'codex')},cwd:temp})
 await rpc.initialize()
 const thread=await rpc.request('thread/start',{cwd:temp,approvalPolicy:'never',sandbox:'read-only',config:{'mcp_servers.planner.url':`http://127.0.0.1:${server.address().port}`,'mcp_servers.planner.http_headers':{'X-Planner-Job':'current-job','X-Planner-Lease':'current-lease'},'mcp_servers.planner.startup_timeout_sec':60}},90000)
 await ensurePlannerTools(rpc,thread.thread.id)
 assert(seen.some(x=>x.method==='tools/list'&&x.job==='current-job'&&x.lease==='current-lease'))
 console.log('PASS: pinned Codex runtime discovers required Planner tools with current thread job credentials before any model turn.')
}finally{rpc?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true})}
