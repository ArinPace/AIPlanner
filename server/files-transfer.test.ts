import test from 'node:test'
import assert from 'node:assert/strict'
import {filesManifest,readFilesTransferItem} from './files-transfer.js'
import {applyFilesPatch,filesPatches} from '../src/lib/filesTransfer.js'
import {isPermanentPlannerNote,isVisiblePlannerFile,filesWorkspaceLimit,validateFilesState,FILES_ITEM_MAX_BYTES,type FilesState} from '../src/lib/files.js'
const note=(i:number,content='Note '+i)=>({id:'note-'+i,name:'Note '+i,folderId:null,format:'note' as const,content,updatedAt:'2026-11-03T00:00:00Z'})
test('25MB allowance is arin-only and a large workspace transfers one changed note at a time',()=>{
 const original:FilesState={revision:7,folders:[],documents:[],files:Array.from({length:28},(_,i)=>note(i,'x'.repeat(900000)))}
 assert(Buffer.byteLength(JSON.stringify(original))>24*1024*1024)
 assert.doesNotThrow(()=>validateFilesState(original,filesWorkspaceLimit('arin')))
 assert.throws(()=>validateFilesState({...original,storageLimitBytes:filesWorkspaceLimit('arin')},filesWorkspaceLimit('another-user')),/up to 4 MB/)
 const manifest=filesManifest(original,'arin');assert.equal(manifest.storageLimitBytes,25*1024*1024)
 assert(Buffer.byteLength(JSON.stringify(manifest))<10000)
 assert(manifest.items.every(entry=>!entry.value))
 const next={...original,files:original.files.map((item,i)=>i===8?{...item,content:'Corrected error report'}:item)}
 const patches=filesPatches(original,next)
 assert.equal(patches.length,1);assert.deepEqual(patches[0].upserts?.files?.map(f=>f.id),['note-8'])
 assert(Buffer.byteLength(JSON.stringify(patches[0]))<500)
 const merged=applyFilesPatch(original,{...patches[0],revision:7})
 assert.deepEqual(merged,next);assert.equal(merged.files[0],original.files[0]);assert.equal(original.files[8].content.length,900000)
 const multiple={...next,files:next.files.map((item,i)=>i<2?{...item,content:'y'.repeat(900000)}:item)}
 assert(filesPatches(next,multiple).every(patch=>patch.upserts?.files?.length===1))
 assert.throws(()=>applyFilesPatch(original,{upserts:{files:[note(1),note(1)]}}),/Invalid Files patch/)
 assert.throws(()=>validateFilesState({folders:[],files:[note(0,'界'.repeat(FILES_ITEM_MAX_BYTES/3+1))]}),/per-note transfer/)
})
test('one-item reads enforce owner, revision, collection and index without selecting the whole corpus',async()=>{
 const before=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'] as const,env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://transfer.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test';delete process.env.SUPABASE_SECRET_KEY
 let queries=0
 globalThis.fetch=async(input,init)=>{
  const url=new URL(new Request(input,init).url);queries++
  assert.equal(url.searchParams.get('username'),'eq.arin');assert.equal(url.searchParams.get('revision'),'eq.7')
  assert.equal(url.searchParams.get('select'),'revision,item:state->files->8')
  return Response.json({revision:7,item:note(8)})
 }
 try{
  const url=new URL('https://planner.test/api/files/item?section=files&index=8&revision=7&id=note-8')
  assert.equal((await readFilesTransferItem('arin',url)).item.id,'note-8')
  url.searchParams.set('id','different');await assert.rejects(()=>readFilesTransferItem('arin',url),/Files changed/)
  url.searchParams.set('section','credentials');await assert.rejects(()=>readFilesTransferItem('arin',url),/valid file/)
  assert.equal(queries,2)
 }finally{globalThis.fetch=before;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})


test('deployed API entry point forwards PATCH into authenticated handling',async()=>{
 const {PATCH}=await import('../api/index.js')
 const response=await PATCH(new Request('https://planner.test/api/files',{method:'PATCH',body:'{}'}))
 assert.equal(response.status,401)
 const result=await response.json() as {error:string}
 assert.match(result.error,/sign in/)
})

test('agent item reads return one owner-scoped item and matching revision without computing a manifest',async()=>{
 const {readFilesItemById}=await import('./files-transfer.js')
 const before=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'] as const,env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://transfer.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test';delete process.env.SUPABASE_SECRET_KEY
 let reads=0
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert(url.pathname.endsWith('/rpc/planner_read_file_item'),'No full Files manifest is needed')
  const args=await req.json() as {p_username:string;p_id:string};assert.equal(args.p_username,'arin');reads++
  return Response.json(args.p_id==='note-8'?{revision:8,section:'files',item:note(8)}:args.p_id==='link'?{revision:9,section:'documents',item:{id:'link',kind:'link',url:'https://example.org',name:'Reading'}}:null)
 }
 try{
  const result=await readFilesItemById('arin','note-8');assert.equal(result.item.id,'note-8');assert.equal(result.revision,8);assert.equal(reads,1)
  const link=await readFilesItemById('arin','link');assert.equal(link.item.id,'link');assert.equal(link.revision,9)
  await assert.rejects(()=>readFilesItemById('arin','missing'),/File not found/)
 }finally{globalThis.fetch=before;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})

test('single-note commits send only the validated note with owner/revision and preserve conflict errors',async()=>{
 const {singleFilePatch,commitFileItem}=await import('./files-transfer.js')
 const item=note(8),state:FilesState={revision:7,folders:[],files:[item]}
 assert.equal(singleFilePatch({upserts:{files:[item]}},state),item)
 for(const patch of [{removeIds:['other'],upserts:{files:[item]}},{upserts:{files:[item],folders:[{id:'f'}]}},{upserts:{files:[item,item]}},{upserts:{files:[]}}])assert.equal(singleFilePatch(patch as any,state),null)
 const before=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'] as const,env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://transfer.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test';delete process.env.SUPABASE_SECRET_KEY
 let conflict=false
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init);assert(req.url.endsWith('/rpc/planner_save_file_item'))
  const payload=await req.json();assert.deepEqual(payload,{p_username:'arin',p_revision:7,p_item:item});assert(!('state' in payload))
  return conflict?Response.json({code:'P0001',message:'Files changed'},{status:400}):Response.json({revision:8})
 }
 try{assert.deepEqual(await commitFileItem('arin',7,item),{revision:8});conflict=true;await assert.rejects(()=>commitFileItem('arin',7,item),error=>(error as {status:number}).status===409)}
 finally{globalThis.fetch=before;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})

test('workspace deltas omit unchanged note bodies while preserving atomic moves and removals',async()=>{
 const {workspaceDelta}=await import('./files-transfer.js')
 const base:FilesState={folders:[{id:'folder',parentId:null,name:'Old',color:'#123456',labels:[],updatedAt:'2026-11-05T00:00:00Z'}],files:[note(1,'x'.repeat(900000)),note(2,'y'.repeat(900000))],documents:[{id:'link',folderId:null,name:'Link',kind:'link',url:'https://example.com',updatedAt:'2026-11-05T00:00:00Z'}]}
 const next={...base,folders:[{...base.folders[0],name:'New'}],documents:[{...base.documents![0],folderId:'folder'}]}
 const delta=workspaceDelta(base,next)
 assert.equal(delta.upserts?.files,undefined);assert(Buffer.byteLength(JSON.stringify(delta))<1000)
 assert.deepEqual(JSON.parse(JSON.stringify(applyFilesPatch(base,delta))),JSON.parse(JSON.stringify(next)))
 const removed=workspaceDelta(base,{...base,files:[base.files[0]]});assert.deepEqual(removed.removeIds,['note-2']);assert.equal(removed.upserts?.files,undefined)
})
test('workspace RPC sends owner/revision/delta and Bin metadata without a full corpus',async()=>{
 const original=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'] as const,saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://transfer.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test';delete process.env.SUPABASE_SECRET_KEY
 let sent:any
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init);assert(req.url.endsWith('/rpc/planner_workspace_delta_commit'));sent=await req.json();return Response.json({revision:8,binId:null})}
 try{const {commitWorkspaceDelta}=await import('./files-transfer.js');assert.equal((await commitWorkspaceDelta('arin',7,{removeIds:['qa-note']},{remove:['00000000-0000-4000-8000-000000000001']})).revision,8);assert.equal(sent.p_username,'arin');assert.equal(sent.p_revision,7);assert.deepEqual(sent.p_remove_ids,['qa-note']);assert.equal(sent.p_state,undefined);assert(Buffer.byteLength(JSON.stringify(sent))<1000)}finally{globalThis.fetch=original;for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key]}}
})

test('bounded batch reads preserve owner and revision guards and reject duplicate IDs',async()=>{
 const {readFilesBatch}=await import('./files-transfer.js'),previous=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'],env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://batch.test';process.env.SUPABASE_SERVICE_ROLE_KEY='service';delete process.env.SUPABASE_SECRET_KEY
 let requests=0
 globalThis.fetch=async(input,init)=>{const request=new Request(input,init),url=new URL(request.url);assert.equal(url.pathname,'/rest/v1/rpc/planner_files_batch');const data=await request.json() as any;assert.equal(data.p_username,'owner');requests++;return data.p_revision===3?Response.json({revision:3,items:[note(1),note(2)]}):Response.json({code:'P0001',message:'stale'},{status:400})}
 try{const value=await readFilesBatch('owner',{revision:3,ids:['note-1','note-2']});assert.equal(value.items.length,2);await assert.rejects(()=>readFilesBatch('owner',{revision:2,ids:['note-1']}),/Files changed/);await assert.rejects(()=>readFilesBatch('owner',{revision:3,ids:['note-1','note-1']}),/unique/);assert.equal(requests,2)}finally{globalThis.fetch=previous;for(const k of keys){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k]}}
})


test('Work is an ordinary tag page after moving under Agent',()=>{
 const state:FilesState={folders:[{id:'agent',parentId:null,name:'Agent',color:'#123456',labels:[],updatedAt:'2026-11-05'}],files:[{...note(1),name:'Work',folderId:'agent',tags:['planner:checklist-page']}],documents:[]}
 assert.doesNotThrow(()=>validateFilesState(state));assert.equal(isPermanentPlannerNote(state.files[0]),false);assert.equal(isVisiblePlannerFile(state.files[0]),false)
})

test('content-only note patches read one note and its manifest, preserving revision checks',async()=>{
 const {commitExistingNotePatch}=await import('./files-transfer.js'),originalFetch=globalThis.fetch
 const env={url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY};process.env.SUPABASE_URL='https://transfer.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test'
 const item={...note(0,'Original'),folderId:'agent',name:'Document'},next={...item,content:'Checked task',updatedAt:'2026-12-14T21:00:00Z'}
 let revision=7,writes=0;const calls:string[]=[]
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),name=new URL(req.url).pathname.split('/').at(-1)!,args=await req.json() as any;calls.push(name);assert.equal(args.p_username,'arin')
  if(name==='planner_read_file_item')return Response.json({section:'files',revision,item})
  if(name==='planner_files_manifest')return Response.json({revision,items:[{section:'files',id:item.id,index:0,bytes:JSON.stringify(item).length,etag:'test'}]})
  if(name==='planner_save_user_file_item'){writes++;assert.equal(args.p_review_source,'work');assert.equal(args.p_revision,7);return Response.json({revision:8})}
  if(name==='planner_save_file_item'){writes++;assert.equal(args.p_revision,7);assert.deepEqual(args.p_item,next);return Response.json({revision:8})}
  throw Error('Must not read full workspace: '+name)
 }
 try{
  assert.deepEqual(await commitExistingNotePatch('arin',{revision:7,upserts:{files:[next]}}),{revision:8,checklistChanges:[]});assert.equal(writes,1)
  revision=8;await assert.rejects(()=>commitExistingNotePatch('arin',{revision:7,upserts:{files:[next]}}),/changed/);assert.equal(writes,1)
  revision=7;assert.equal(await commitExistingNotePatch('arin',{revision:7,upserts:{files:[{...next,name:'Renamed'}]}}),null);assert.equal(writes,1)
  assert.deepEqual(await commitExistingNotePatch('arin',{revision:7,upserts:{files:[next]}},true),{revision:8,checklistChanges:[]});assert.equal(writes,2);assert.equal(calls.at(-1),'planner_save_file_item')
 }finally{globalThis.fetch=originalFetch;if(env.url===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=env.url;if(env.key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=env.key}
})
