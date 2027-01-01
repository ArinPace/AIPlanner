// Flow Connect cloud receiver. AGPL-3.0; credentials never appear on stdout/stderr.
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const execute=promisify(execFile),directory=path.dirname(fileURLToPath(import.meta.url)),origin='https://flowgetapp.vercel.app'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),digest=x=>createHash('sha256').update(x).digest('hex')
const identityFile=path.join(directory,'.cloud-receiver.json');let identity
try{if(((await stat(identityFile)).mode&0o077)!==0)throw Error('private-mode');identity=JSON.parse(await readFile(identityFile,'utf8'))}catch(error){if(error.code!=='ENOENT')throw Error('Cloud receiver private identity is unreadable.');identity={token:'fcr_'+randomBytes(32).toString('hex')};await writeFile(identityFile,JSON.stringify(identity),{mode:0o600,flag:'wx'})}
if(!/^fcr_[a-f0-9]{64}$/.test(identity.token))throw Error('Invalid receiver identity.')
const envText=await readFile(path.join(directory,'.env'),'utf8'),env=Object.fromEntries(envText.trim().split('\n').filter(x=>x.includes('=')).map(x=>{const at=x.indexOf('=');return[x.slice(0,at),x.slice(at+1)]}))
if(((await stat(path.join(directory,'.env'))).mode&0o077)!==0)throw Error('Private connector setup must have mode 0600.')
async function remote(action,body,authorized=true){
 const r=await fetch(origin+'/api/flow-connect/receiver/'+action,{method:'POST',headers:{'Content-Type':'application/json',...(authorized?{Authorization:'Bearer '+identity.token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)})
 if(!r.ok)throw Error('Receiver service request failed ('+r.status+').');return r.json()
}
async function local(endpoint,body){
 const r=await fetch('http://localhost:8787'+endpoint,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+env.FLOW_DESKTOP_TOKEN,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)})
 if(!r.ok)throw Error('Local connector action failed.');return r.json()
}
async function status(){
 const s=await local('/desktop/status');let step={}
 try{step=await local('/desktop/x/login-state')}catch{}
 return {connected:s.connected===true,pending:step.pending===true||s.pending===true,account:typeof s.account==='string'?s.account.slice(0,200):null,needsInput:step.needsInput===true,...(Array.isArray(step.fields)?{fields:step.fields.map(f=>({id:f.id,name:String(f.name||f.id).slice(0,200),type:['password','2fa_code'].includes(f.type)?f.type:'text'})).slice(0,8),instructions:String(step.instructions||'').slice(0,1000)}:{})}
}
try{await local('/desktop/status')}catch{
 try{await execute('docker',['compose','--env-file',path.join(directory,'.env'),'-f',path.join(directory,'compose.yml'),'up','-d','--wait','--no-build'],{cwd:path.dirname(directory),timeout:120000,maxBuffer:64000})}catch{throw Error('Prepare the local Flow Connect Docker service before starting this receiver.')}
}
const registered=await remote('register',{tokenHash:digest(identity.token),label:'Codex Flow cloud machine'},false)
identity.id=registered.id;await writeFile(identityFile,JSON.stringify(identity),{mode:0o600})
// Only public pairing metadata is printed; the receiver bearer stays in its private file.
console.log(JSON.stringify({receiverId:registered.id,fingerprint:registered.fingerprint,paired:registered.paired,ready:true}))
async function rpc(method,params){
 const r=await fetch('http://localhost:8787/mcp',{method:'POST',headers:{Authorization:'Bearer '+env.ACCESS_TOKEN,'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2025-03-26'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(30000)})
 if(!r.ok)throw Error('Local read failed.');const result=await r.json();if(result.error)throw Error('Local read failed.');return result.result
}
async function read(input){
 const names={list_chats:'list_chats',read_chat:'read_chat',search_messages:'search_messages'}
 if(!names[input.operation])throw Error('Unsupported read.')
 const args={...input};delete args.operation;if(input.operation==='list_chats')args.network='x'
 await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'flow-cloud-receiver',version:'1.0'}})
 const value=await rpc('tools/call',{name:names[input.operation],arguments:args})
 if(value.isError)throw Error('Local read failed.')
 const result=value.structuredContent||JSON.parse(value.content.find(c=>c.type==='text').text)
 // Keep remote pages bounded and mark any truncation explicitly.
 if(result.messages)result.messages=result.messages.map(m=>({...m,text:[...String(m.text||'')].slice(0,1500).join(''),text_truncated:[...String(m.text||'')].length>1500}))
 if(JSON.stringify(result).length>78000)throw Error('Use a smaller message page.')
 return result
}
let stopped=false;process.on('SIGTERM',()=>{stopped=true});process.on('SIGINT',()=>{stopped=true})
while(!stopped){
 try{
  const state=await status(),claim=await remote('claim',{state})
  if(claim.job){
   const job=claim.job;let ok=false,result
   try{
    if(job.kind==='import'){await local('/desktop/x/session',job.input);await sleep(1200);ok=true}
    else if(job.kind==='input'){await local('/desktop/x/input',job.input);await sleep(1200);ok=true}
    else if(job.kind==='read'){result=await read(job.input);ok=true}
   }catch{}
   const next=await status();if(!ok&&job.kind!=='read')next.error=job.kind==='import'?'X_IMPORT_FAILED':'X_STEP_FAILED'
   await remote('finish',{id:job.id,ok,state:next,...(result===undefined?{}:{result})})
  }
 }catch{/* No raw provider, network, credential or message logs. Retry heartbeat only. */}
 await sleep(2500)
}
