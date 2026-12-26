import {applyLocalStageEdit,readLocalStage} from './calendar-draft-logic.mjs'
// Preserve the Planner MCP tool surface while keeping draft bodies on the VM.
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {Server} from '@modelcontextprotocol/sdk/server/index.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js'
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import path from 'node:path'
import {gzipSync} from 'node:zlib'
const remote=new Client({name:'planner-vm-local-drafts',version:'1'})
await remote.connect(new StreamableHTTPClientTransport(new URL('/api/agent/vm/worker/mcp',process.env.PLANNER_ORIGIN),{requestInit:{headers:{Authorization:'Bearer '+process.env.PLANNER_WORKER_TOKEN,'X-Planner-Job':process.env.PLANNER_JOB_ID,'X-Planner-Lease':process.env.PLANNER_JOB_LEASE}}}))
const directory=path.join(process.env.PLANNER_DATA_DIR||'/var/lib/planner','calendar-drafts')
await mkdir(directory,{recursive:true,mode:0o700})
const key=process.env.PLANNER_CHAT_ID||process.env.PLANNER_JOB_ID
if(!/^[a-f0-9-]+$/i.test(key||''))throw Error('Missing draft owner')
const filename=path.join(directory,key+'.json')
let draft;try{draft=JSON.parse(await readFile(filename,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
const server=new Server({name:'planner',version:'1'},{capabilities:{tools:{}}})
server.setRequestHandler(ListToolsRequestSchema,async()=>{const tools=[];let cursor;do{const page=await remote.listTools({cursor});tools.push(...page.tools.filter(tool=>tool.name!=='planner_vm_calendar_draft'));cursor=page.nextCursor}while(cursor);return {tools}})
const callRemote=params=>remote.callTool(params,undefined,{timeout:120000})
let queue=Promise.resolve()
server.setRequestHandler(CallToolRequestSchema,request=>{const run=queue.then(()=>call(request.params));queue=run.catch(()=>{});return run})
async function persist(){const temporary=filename+'.tmp';await writeFile(temporary,JSON.stringify(draft),{mode:0o600});await rename(temporary,filename)}
const answer=value=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:{result:value}})
async function call({name,arguments:args={}}){
 const operation=name.replace('planner_calendar_stage_','')
 if(!['prepare','read','edit','publish'].includes(operation)||!name.startsWith('planner_calendar_stage_')){
  if(draft?.stage.payload.widgetFeedback?.length&&['planner_save_event','planner_restore_event','planner_delete_events','planner_save_tag','planner_delete_tags','planner_apply_updates','google_calendar_save_event','planner_task_feedback','planner_task_save','planner_planning_update','planner_replan'].includes(name))return {isError:true,content:[{type:'text',text:'Finish and publish the VM-local widget draft before changing the live calendar.'}]}
  return callRemote({name,arguments:args})
 }
 if(operation==='prepare'&&draft&&!args.refresh)return answer(readLocalStage(draft.stage))
 if(operation==='read'&&(!draft||args.id&&args.id!==draft.stage.id))return callRemote({name,arguments:args})
 if(operation!=='prepare'&&!draft)return {isError:true,content:[{type:'text',text:'Prepare a VM-local calendar draft first.'}]}
 if(operation==='read')return answer(readLocalStage(draft.stage,args.section,args.offset,args.limit))
 if(operation==='edit'){
  try{
   const result=applyLocalStageEdit(structuredClone(draft.stage),args)
   const createdIds=(args.events||[]).flatMap((event,index)=>event.id?[]:[result.savedEvents[index].id])
   draft={...draft,stage:result.localStage,edits:[...draft.edits,{args,createdIds}]};await persist()
   const visible={...result};delete visible.localStage
   return answer(visible)
  }catch(error){return {isError:true,content:[{type:'text',text:error.message}]}}
 }
 // Signed snapshots contain both base and working calendars. Compress only the
 // transfer, preserving the original signed bytes and durable local draft.
 const envelope=draft?(operation==='publish'?{encoding:'gzip-base64',data:gzipSync(JSON.stringify(draft.base)).toString('base64')}:draft.base):undefined
 let result
 const publicationReceipt=async()=>{
  try{
   const receipt=await callRemote({name:'planner_calendar_stage_read',arguments:{id:draft.stage.id}})
   const saved=receipt.structuredContent?.result
   if(!receipt.isError&&saved?.id===draft.stage.id&&['approved','published'].includes(saved.status)&&Number.isInteger(saved.approvedRevision))return answer({publishedToPlanner:true,revision:saved.approvedRevision,googleStatus:'Publication confirmed from the saved receipt after the response was interrupted. Check Google sync status separately.'})
  }catch{/* Preserve the original error and local draft when no commit is verified. */}
 }
 try{result=await callRemote({name:'planner_vm_calendar_draft',arguments:{operation,args:{...args,...(operation==='publish'?{edits:draft.edits}:{})},...(draft?{envelope}:{})}})}
 catch(error){if(operation==='publish')result=await publicationReceipt();if(!result)throw error}
 if(result.isError&&operation==='publish')result=await publicationReceipt()||result
 const value=result.structuredContent?.result
 if(!result.isError&&operation==='prepare'&&value?.envelope){
  draft={base:value.envelope,stage:structuredClone(value.envelope.stage),edits:[]};await persist()
  const visible={...value};delete visible.envelope
  return answer(visible)
 }
 if(!result.isError&&operation==='publish'&&value?.publishedToPlanner){await rename(filename,path.join(directory,draft.stage.id+'.published.json'));draft=null}
 return result
}

await server.connect(new StdioServerTransport())
