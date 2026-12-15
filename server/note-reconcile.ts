import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {patchPlannerNote} from './planner-notes.js'
import {commitFileItem} from './files-transfer.js'
import {mergeNote} from '../src/lib/mergeNote.js'
import {validateFilesState,filesWorkspaceLimit,type FilesState,type PlannerTextFile} from '../src/lib/files.js'

/** Agent writes commit live, using note history as their original edit base. */
export async function saveAgentNote(username:string,id:string,revision:number,patch:Parameters<typeof patchPlannerNote>[1],firstSnapshot?:{state:FilesState;revision:number}){
 let base:PlannerTextFile|undefined,intended:PlannerTextFile|undefined
 for(let attempt=0;attempt<3;attempt++){
  const row=attempt===0&&firstSnapshot?firstSnapshot:storage(await db().from('planner_files').select('state,revision').eq('username',username).single()) as {state:FilesState;revision:number}
  const current=row.state.files.find(file=>file.id===id)
  if(!current)throw new ApiError(404,'Note was removed. Read current Files before recreating anything.')
  if(row.revision<revision)throw new ApiError(409,'Read the current Files revision before saving.')
  if(!base){
   const history=row.revision===revision?null:storage(await db().from('planner_note_history').select('before').eq('username',username).eq('note_id',id).gt('files_revision',revision).order('files_revision',{ascending:true}).order('id',{ascending:true}).limit(1).maybeSingle())
   if(history&&!history.before)throw new ApiError(409,'This note did not exist at the supplied revision. Read it before editing.')
   base=history?.before as PlannerTextFile||current
   intended=patchPlannerNote(base,{...patch,updatedAt:new Date().toISOString()})
  }
  // Current saved edits win same-field collisions; independent agent changes
  // still merge. Browser saves apply the user's draft with the same algorithm.
  const merged=mergeNote(base,current,intended!)
  const state={...row.state,files:row.state.files.map(file=>file.id===id?merged.item:file)}
  try{validateFilesState(state,filesWorkspaceLimit(username))}catch(error){throw new ApiError(400,error instanceof Error?error.message:'Invalid note.')}
  try{
   const saved=await commitFileItem(username,row.revision,merged.item)
   return {saved:true,revision:saved.revision,fileId:id,file:merged.item,item:merged.item,reconciled:row.revision!==revision,conflictsPreserved:merged.conflicts}
  }catch(error){if(!(error instanceof ApiError)||error.status!==409||attempt===2)throw error}
 }
 throw new ApiError(409,'The note is still changing. Read the current version and retry.')
}
