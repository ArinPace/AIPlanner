import {isChecklistNote} from '../src/lib/checklistPages.js'
import {removedChecklistItems,saveChecklistPage} from './checklist-pages.js'
import {taskListReviewSource} from './review-triggers.js'
import {z} from 'zod'
import {createHash} from 'node:crypto'
import {filesWorkspaceLimit,validateFilesState,type PlannerTextFile,type FilesState} from '../src/lib/files.js'
import type {FilesManifest,FilesSection,WorkspaceItem} from '../src/lib/filesTransfer.js'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
export function filesManifest(state:FilesState,username:string):FilesManifest{
 let inlineBytes=0
 return {format:'files-manifest',revision:state.revision||0,storageLimitBytes:filesWorkspaceLimit(username),items:(['folders','files','documents'] as const).flatMap(section=>(state[section]||[]).map((value,index)=>{
  const text=JSON.stringify(value),inline=section!=='files'&&Buffer.byteLength(text)<2048&&inlineBytes<512*1024
  if(inline)inlineBytes+=Buffer.byteLength(text)
  return {section,id:value.id,index,bytes:Buffer.byteLength(text),etag:createHash('md5').update(text).digest('hex'),...(inline?{value}: {})}
 }))}
}
export async function cloudFilesManifest(username:string):Promise<FilesManifest>{
 const data=storage(await db().rpc('planner_files_manifest',{p_username:username})) as FilesManifest|null
 if(!data)throw new ApiError(404,'Files not found.')
 return {...data,format:'files-manifest',storageLimitBytes:filesWorkspaceLimit(username)}
}
export async function readFilesMetadata(username:string){
 const metadata=storage(await db().rpc('planner_files_metadata',{p_username:username})) as {revision:number;folders:FilesState['folders'];files:Pick<FilesState['files'][number],'id'|'folderId'|'name'|'format'|'pinned'|'tags'|'updatedAt'|'systemRole'|'color'>[];documents:FilesState['documents']}|null
 if(!metadata)throw new ApiError(404,'Files not found.')
 return metadata
}
export async function readFilesTransferItem(username:string,url:URL){
 const section=url.searchParams.get('section') as FilesSection,index=Number(url.searchParams.get('index')),revision=Number(url.searchParams.get('revision')),id=url.searchParams.get('id')
 if(!['files','folders','documents'].includes(section)||!Number.isSafeInteger(index)||index<0||!Number.isSafeInteger(revision)||revision<0||!id)throw new ApiError(400,'Choose a valid file and revision.')
 const row=storage(await db().from('planner_files').select(`revision,item:state->${section}->${index}`).eq('username',username).eq('revision',revision).maybeSingle()) as {revision:number;item:WorkspaceItem}|null
 if(!row||row.item?.id!==id)throw new ApiError(409,'Files changed while loading. Retry with the latest index.')
 return row
}

// Read one item and its revision in a single database snapshot. No workspace
// manifest hashing or separate index lookup on every pagination/readback call.
export async function readFilesItemById(username:string,id:string){
 const row=storage(await db().rpc('planner_read_file_item',{p_username:username,p_id:id})) as {revision:number;section:FilesSection;item:WorkspaceItem}|null
 if(!row||!['files','documents'].includes(row.section)||row.item?.id!==id)throw new ApiError(404,'File not found.')
 return row
}

export function singleFilePatch(patch:import('../src/lib/filesTransfer.js').FilesPatch,state:FilesState){
 if(patch.removeIds?.length||patch.upserts?.folders?.length||patch.upserts?.documents?.length||patch.upserts?.files?.length!==1)return null
 return state.files.find(file=>file.id===patch.upserts!.files![0].id)||null
}
export async function commitFileItem(username:string,revision:number,file:PlannerTextFile,reviewSource?:'task'|'work'|null){
 const {data,error}=await db().rpc(reviewSource?'planner_save_user_file_item':'planner_save_file_item',{p_username:username,p_revision:revision,p_item:file,...(reviewSource?{p_review_source:reviewSource}:{})})
 if(error){console.error('File item commit failed',{code:error.code});throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?'Files changed. Read the latest revision before saving.':'Could not save this file. Read it back before retrying.')}
 return data as {revision:number}
}
// Content-only edits need the old note and its manifest, not every note body.
export async function commitExistingNotePatch(username:string,patch:import('../src/lib/filesTransfer.js').FilesPatch,userInitiated=false){
 if(patch.removeIds?.length||patch.upserts?.folders?.length||patch.upserts?.documents?.length||patch.upserts?.files?.length!==1||!Number.isSafeInteger(patch.revision))return null
 const file=patch.upserts.files[0] as PlannerTextFile
 if(!file||typeof file.id!=='string')return null
 let old:Awaited<ReturnType<typeof readFilesItemById>>
 try{old=await readFilesItemById(username,file.id)}catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error}
 if(old.revision!==patch.revision)throw new ApiError(409,'Files changed in another tab. Reload before saving again.')
 const metadata=(value:unknown)=>JSON.stringify(Object.entries(value as Record<string,unknown>).filter(([key])=>!['content','richText','richTextSource','updatedAt'].includes(key)).sort(([a],[b])=>a.localeCompare(b)))
 if(old.section!=='files'||(old.item as PlannerTextFile).format!=='note'||file.format!=='note'||metadata(old.item)!==metadata(file))return null
 // Folder/name/role are unchanged and were verified against the stored item.
 validateFilesState({folders:file.folderId?[{id:file.folderId,name:'Parent',parentId:null,color:'#000000',labels:[],updatedAt:file.updatedAt}]:[],files:[file],documents:[]},filesWorkspaceLimit(username))
 const manifest=await cloudFilesManifest(username),entry=manifest.items.find(item=>item.section==='files'&&item.id===file.id)
 if(manifest.revision!==patch.revision||!entry)throw new ApiError(409,'Files changed in another tab. Reload before saving again.')
 if(manifest.items.some(item=>!Number.isSafeInteger(item.bytes)||(item.bytes??-1)<0))return null
 const upperBytes=manifest.items.reduce((sum,item)=>sum+item.bytes!,0)-entry.bytes!+Buffer.byteLength(JSON.stringify(file))+manifest.items.length*4+10000
 if(upperBytes>filesWorkspaceLimit(username))return null // Full validation near the quota boundary.
 const saved=isChecklistNote(file)&&removedChecklistItems(old.item as PlannerTextFile,file).length?await saveChecklistPage(username,file,patch.revision!):await commitFileItem(username,patch.revision!,file,userInitiated?taskListReviewSource(old.item as PlannerTextFile,file):null)
 return {...saved,checklistChanges:(await import('../src/lib/checklistItems.js')).checklistChanges([old.item as PlannerTextFile],[file])}
}

export function workspaceDelta(previous:FilesState,next:FilesState):import('../src/lib/filesTransfer.js').FilesPatch{
 const upserts:Partial<Record<import('../src/lib/filesTransfer.js').FilesSection,WorkspaceItem[]>>={},keep=new Set<string>()
 for(const section of ['folders','files','documents'] as const){
  const old=new Map((previous[section]||[]).map(item=>[item.id,JSON.stringify(item)]))
  const changed=(next[section]||[]).filter(item=>{keep.add(item.id);return old.get(item.id)!==JSON.stringify(item)})
  if(changed.length)upserts[section]=changed
 }
 return {upserts,removeIds:[...previous.folders,...previous.files,...(previous.documents||[])].filter(item=>!keep.has(item.id)).map(item=>item.id)}
}
export async function commitWorkspaceDelta(username:string,revision:number,patch:import('../src/lib/filesTransfer.js').FilesPatch,bin:{add?:unknown;remove?:string[];restore?:boolean;reviewEvents?:{source:string;noteId:string}[]}={}){
 const {data,error}=await db().rpc(bin.reviewEvents?.length?'planner_workspace_user_delta_commit':'planner_workspace_delta_commit',{p_username:username,p_revision:revision,p_upserts:patch.upserts||{},p_remove_ids:patch.removeIds||[],p_bin_add:bin.add??null,p_bin_remove:bin.remove||[],p_restore:bin.restore!==false,...(bin.reviewEvents?.length?{p_review_events:bin.reviewEvents}:{})})
 if(error){console.error('Workspace delta commit failed',{code:error.code});throw new ApiError(error.code==='P0001'?409:503,error.code==='P0001'?'Files or Bin changed. Read the latest revision before retrying.':'Could not commit this workspace change. Read current state before retrying.')}
 return data as {revision:number;binId?:string|null}
}

export async function readFilesBatch(username:string,input:unknown){
 const args=z.object({revision:z.number().int().nonnegative(),ids:z.array(z.string().min(1).max(200)).min(1).max(40)}).parse(input)
 if(new Set(args.ids).size!==args.ids.length)throw new ApiError(400,'Choose unique file IDs.')
 const result=await db().rpc('planner_files_batch',{p_username:username,p_revision:args.revision,p_ids:args.ids})
 if(result.error)throw new ApiError(result.error.code==='P0001'?409:400,result.error.code==='P0001'?'Files changed while loading. Please retry.':'Read fewer file items per batch.')
 return result.data
}

export async function readCanonicalNote(username:string,role:unknown){
 const key=z.enum(['todo','work']).parse(role),result=storage(await db().rpc('planner_canonical_note',{p_username:username,p_role:key}))
 if(!result)throw new ApiError(404,'Canonical note not found.')
 return {...result,storageLimitBytes:filesWorkspaceLimit(username)}
}
