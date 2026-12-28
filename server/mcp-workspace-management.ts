import {z} from 'zod'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {readFilesMetadata} from './files-transfer.js'
import {isChecklistNote,checklistTagId} from '../src/lib/checklistPages.js'
import {changeChecklistPage} from './checklist-pages.js'
import {handleSubscriptionChat} from './subscription-chat.js'
type Add=(name:string,description:string,schema:z.ZodRawShape,scope:string,readOnly:boolean,execute:(args:any)=>Promise<unknown>)=>void
const pagination={offset:z.number().int().nonnegative().default(0),limit:z.number().int().min(1).max(100).default(50)}
export function registerWorkspaceManagement(add:Add,username:string){
 add('planner_agent_model_read','Read Flow Agent model/thinking/speed preferences and the public model catalog reported by its worker. No provider credentials or configuration are exposed. These settings affect future Agent runs, not the separate ChatGPT composer.',{},'planner:read',true,()=>readAgentModel(username))
 add('planner_agent_model_update','Change Flow Agent model, thinking effort and speed using the same catalog validation as the app. Read planner_agent_model_read and pass expected options first; options reset:true selects provider defaults. Does not change a current run or the separate ChatGPT model.',{expected:z.record(z.string(),z.unknown()),options:z.object({model:z.string().max(120).optional(),effort:z.string().max(40).optional(),serviceTier:z.string().max(40).optional(),reset:z.boolean().optional()}).strict()},'planner:write',false,async({expected,options})=>{
  const current=await readAgentModel(username)
  const {canonicalJson}=await import('../src/lib/canonicalJson.js')
  if(canonicalJson(current.options)!==canonicalJson(expected))throw new ApiError(409,'Agent model settings changed. Read them before retrying.')
  const {handleVmRequest}=await import('./vm.js')
  await handleVmRequest(new Request('https://planner.internal/api/agent/vm/model-options',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({options})}),'/api/agent/vm/model-options',username)
  return {saved:true,...await readAgentModel(username)}
 })

 add('planner_lists_read','List all owned Lists/To-do/Work checklist pages, including their bound calendar tag and current Files revision. Combined is a computed aggregate, not a separate stored list. Read/edit item content using planner_read_file/planner_update_item. Paginate until hasMore is false.',pagination,'planner:read',true,async({offset,limit})=>{
  const metadata=await readFilesMetadata(username),all=metadata.files.filter(isChecklistNote)
  return {revision:metadata.revision,lists:all.slice(offset,offset+limit).map(note=>({...note,tagId:checklistTagId(note)||null})),total:all.length,offset,hasMore:offset+limit<all.length}
 })
 add('planner_lists_manage','Create, rename or delete a custom list through the same revision-checked workflow as the app. Renaming also renames its bound tag; deleting also removes its bound tag and linked allocations. Read the exact list and current Files revision first. To-do/Work system lists and Combined cannot be deleted here. This changes list structure; use planner_update_item for list/checklist content.',{action:z.enum(['create','rename','delete']),id:z.string().uuid().optional(),name:z.string().trim().min(1).max(100).optional(),revision:z.number().int().nonnegative()},'planner:write',false,args=>changeChecklistPage(username,args))
 add('planner_subscription_chats_read','Read this account saved Main Chat and other subscription/Codex chat records, including private provider URLs, archive and Bin state. These are separate from Agent chats. Provider-only messages not saved to Flow remain in ChatGPT. Does not claim a ChatGPT history export.',{...pagination,state:z.enum(['active','archived','bin','all']).default('active')},'planner:read',true,async({offset,limit,state})=>{
  let query=db().from('planner_subscription_chats').select('id,title,is_main,pinned,archived,deleted_at,provider_url,created_at,updated_at',{count:'exact'}).eq('username',username)
  if(state==='bin')query=query.not('deleted_at','is',null)
  else if(state!=='all')query=query.is('deleted_at',null).eq('archived',state==='archived')
  const response=await query.order('updated_at',{ascending:false}).range(offset,offset+limit-1)
  return {chats:storage(response),total:response.count,offset,hasMore:offset+limit<(response.count||0)}
 })
 add('planner_subscription_messages_read','Read saved Flow copies of messages in one owned subscription/Codex chat, oldest first. This does not fetch unsaved ChatGPT-only history. Use the active conversation context for direct chat messages; unavailable external history must be reported, not invented.',{chatId:z.string().uuid(),...pagination},'planner:read',true,async({chatId,offset,limit})=>{
  const chat=storage(await db().from('planner_subscription_chats').select('id,title,provider_url').eq('username',username).eq('id',chatId).maybeSingle())
  if(!chat)throw new ApiError(404,'Chat not found.')
  const response=await db().from('planner_subscription_messages').select('id,role,content,created_at',{count:'exact'}).eq('username',username).eq('chat_id',chatId).order('created_at',{ascending:true}).range(offset,offset+limit-1)
  return {chat,messages:storage(response),total:response.count,offset,hasMore:offset+limit<(response.count||0)}
 })
 add('planner_subscription_chat_update','Rename, pin, archive or restore an owned subscription chat record, or move it into/out of Flow Bin. Does not edit or delete the provider conversation or send a message. Active Main Chat stays pinned and active; ordinary saved chats can be archived/trashed. Use exact IDs from planner_subscription_chats_read.',{id:z.string().uuid(),title:z.string().trim().min(1).max(120).optional(),pinned:z.boolean().optional(),archived:z.boolean().optional(),deleted:z.boolean().optional()},'planner:write',false,async args=>{
  const chat=storage(await db().from('planner_subscription_chats').select('id,is_main').eq('username',username).eq('id',args.id).maybeSingle())
  if(!chat)throw new ApiError(404,'Chat not found.')
  if(chat.is_main&&(args.archived===true||args.deleted===true||args.pinned===false))throw new ApiError(409,'Main Chat stays active and pinned. Start a fresh chat explicitly in Flow instead of hiding its active conversation.')
  if(Object.keys(args).every(key=>key==='id'))throw new ApiError(400,'Choose chat fields to change.')
  const response=await handleSubscriptionChat(new Request('https://planner.internal/api/subscription-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update',...args})}),username)
  return response.json()
 })
}

async function readAgentModel(username:string){
 const [settings,hosts]=await Promise.all([
  db().from('planner_vm_settings').select('generation_options').eq('username',username).maybeSingle(),
  db().from('planner_vm_hosts').select('capabilities').eq('username',username).is('revoked_at',null).order('heartbeat_at',{ascending:false}).limit(1)
 ])
 const {modelCatalog}=await import('../worker/model-options.mjs')
 return {options:storage(settings)?.generation_options||{},catalog:modelCatalog(storage(hosts)[0]?.capabilities?.modelCatalog)}
}
