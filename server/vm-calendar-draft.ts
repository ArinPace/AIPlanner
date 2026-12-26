import {applyLocalStageEdit} from './calendar-draft-logic.js'
import {z} from 'zod'
import {createHmac,timingSafeEqual} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {prepareCalendarStage,readCalendarStage,editCalendarStage,publishCalendarStage,stagingRow,type Stage} from './calendar-staging.js'
function signature(stage:Stage){const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)throw new ApiError(503,'Draft signing is unavailable.');return createHmac('sha256',key).update('vm-calendar-draft-v1\n'+JSON.stringify(stage)).digest('hex')}
function verified(username:string,envelope:any):Stage{
 if(envelope?.encoding==='gzip-base64'){
  try{
   if(typeof envelope.data!=='string'||envelope.data.length>4*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.data))throw Error('Invalid transfer')
   envelope=JSON.parse(gunzipSync(Buffer.from(envelope.data,'base64'),{maxOutputLength:8*1024*1024}).toString('utf8'))
  }catch{throw new ApiError(400,'The compressed local draft is invalid or too large. The saved VM draft was not changed.')}
 }
 const stage=envelope?.stage,mac=envelope?.signature
 if(!stage||stage.username!==username||typeof mac!=='string'||!/^[a-f0-9]{64}$/.test(mac)||!timingSafeEqual(Buffer.from(signature(stage),'hex'),Buffer.from(mac,'hex')))throw new ApiError(400,'The local draft is invalid. Prepare it again; no calendar was changed.')
 return structuredClone(stage)
}
export async function vmCalendarDraft(username:string,operation:string,args:any,envelope?:unknown){
 const started=performance.now()
 if(operation==='prepare'){
  const result=await prepareCalendarStage(username,true,true) as any
  const stage=result.localStage;delete result.localStage
  return {...result,envelope:{stage,signature:signature(stage)}}
 }
 let stage=verified(username,envelope)
 if(args.id&&args.id!==stage.id)throw new ApiError(409,'Choose the saved local draft ID.')
 // A retry after a lost response must use the durable receipt immediately,
 // without replaying the same expensive history or publishing a second time.
 const existing=operation==='publish'?await stagingRow(username,stage.id):null
 if(existing&&(existing.status==='approved'||existing.status==='published'))return {publishedToPlanner:true,revision:existing.approved_revision,googleStatus:'Already published. Check Google sync status.'}
 if(operation==='publish'&&args.edits){const edits=z.array(z.object({args:z.record(z.string(),z.unknown()),createdIds:z.array(z.string().uuid()).max(250)})).max(1000).parse(args.edits);for(const edit of edits)stage=applyLocalStageEdit(stage,edit.args as Parameters<typeof applyLocalStageEdit>[1],[...edit.createdIds]).localStage}
 if(operation==='publish')console.info('Calendar draft replay finished',{edits:args.edits?.length||0,milliseconds:Math.round(performance.now()-started)})
 if(args.id&&args.id!==stage.id)throw new ApiError(409,'Choose the saved local draft ID.')
 if(operation==='read')return readCalendarStage(username,args.section,args.offset,args.limit,stage.id,stage)
 if(args.version!==stage.version)throw new ApiError(409,'Read the latest local draft version.')
 if(operation==='edit'){
  const result=await editCalendarStage(username,args,stage) as any
  const next=result.localStage;delete result.localStage
  return {...result,envelope:{stage:next,signature:signature(next)}}
 }
 if(operation!=='publish')throw new ApiError(400,'Unknown local draft operation.')
 // Persist only the finished, server-signed draft. Existing publication performs
 // live revision/Google etag checks and the atomic Planner commit.
 if(existing&&existing.status!=='draft')throw new ApiError(409,'This submitted draft is stale. Prepare a fresh local draft.');
 if(existing){const updated=storage(await db().from('planner_calendar_staging').update({payload:stage.payload,base_revision:stage.base_revision,version:existing.version+1,updated_at:new Date().toISOString()}).eq('username',username).eq('id',stage.id).eq('version',existing.version).eq('status','draft').select('id'));if(!updated?.length)throw new ApiError(409,'The submitted draft changed. Retry publication.')}
 if(!existing){const saved=storage(await db().rpc('planner_prepare_calendar_stage',{p_username:username,p_stage:{...stage,version:1}}));if(!saved?.id)throw new ApiError(409,'Could not submit the completed draft.')}
 return publishCalendarStage(username,{...args,id:stage.id,version:existing?existing.version+1:1})
}
