import test from 'node:test'
import assert from 'node:assert/strict'
import {changeChecklistPage} from './checklist-pages.js'
import {reconcileChecklistTagPages,syncChecklistTagPages} from './checklist-tag-pages.js'
import {patchPlannerNote} from './planner-notes.js'
import {isPermanentPlannerNote} from '../src/lib/files.js'
import {CHECKLIST_PAGE_TAG,checklistTagId} from '../src/lib/checklistPages.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import type {PlannerTextFile} from '../src/lib/files.js'
import type {StoredState} from '../src/types.js'
const todo='11111111-1111-4111-8111-111111111111',work='22222222-2222-4222-8222-222222222222',tagTodo='33333333-3333-4333-8333-333333333333',tagWork='44444444-4444-4444-8444-444444444444'
const note=(id:string,name:string,tag:string):PlannerTextFile=>({id,name,folderId:null,format:'note',content:'- [ ] Keep existing task',tags:[CHECKLIST_PAGE_TAG,'tag:'+tag],updatedAt:'2037-01-01T00:00:00Z'})

test('Tasks and Work support the same create/rename/delete lifecycle as every other tag page',async()=>{
 process.env.SUPABASE_URL='https://ordinary-checklists.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
 const originalFetch=globalThis.fetch
 let notes=[note(todo,'Tasks',tagTodo),note(work,'Work',tagWork)],revision=1
 let calendar:StoredState={events:[],tags:[{id:tagTodo,name:'Tasks',color:'#d50000'},{id:tagWork,name:'Work',color:'#1a73e8'}],hiddenTagIds:[]}
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),path=new URL(request.url).pathname,args=await request.json() as any
  if(path.endsWith('planner_event_check_context'))return Response.json({calendar:{state:calendar,revision},planning:{state:DEFAULT_PLANNING,revision},filesRevision:revision,notes})
  if(path.endsWith('planner_files_metadata'))return Response.json({revision,folders:[],documents:[],files:notes})
  if(path.endsWith('planner_commit_checklist_tag_pages')){
   assert.equal(args.p_files_revision,revision);calendar=args.p_calendar
   notes=notes.filter(note=>!args.p_remove_ids.includes(note.id));for(const saved of args.p_notes){const index=notes.findIndex(note=>note.id===saved.id);if(index<0)notes.push(saved);else notes[index]=saved}
   revision++;return Response.json({filesRevision:revision,calendarRevision:revision})
  }
  throw Error('Unexpected request '+path)
 }
 try{
  for(const [id,name] of [[todo,'Personal'],[work,'School']]){
   await changeChecklistPage('owner',{action:'rename',id,name,revision})
   assert.equal(notes.find(note=>note.id===id)!.name,name);assert.equal(notes.find(note=>note.id===id)!.content,'- [ ] Keep existing task')
  }
  await changeChecklistPage('owner',{action:'delete',id:work,revision})
  assert(!notes.some(note=>note.id===work));assert(!calendar.tags.some(tag=>tag.id===tagWork))
  const synced=reconcileChecklistTagPages(calendar,structuredClone(DEFAULT_PLANNING),notes,notes.map(note=>note.name))
  assert.equal(synced.notes.length,1);assert.equal(synced.calendar.tags.length,1,'Deleted Work tag is never recreated')
  const created=await changeChecklistPage('owner',{action:'create',name:'Work',revision})
  assert(notes.some(note=>note.id===created.id&&note.name==='Work'))
  await changeChecklistPage('owner',{action:'delete',id:todo,revision})
  await changeChecklistPage('owner',{action:'delete',id:created.id,revision})
  assert.equal(notes.length,0);assert.equal(calendar.tags.length,0)
  assert.equal(reconcileChecklistTagPages(calendar,structuredClone(DEFAULT_PLANNING),notes,[]).notes.length,0)
  await changeChecklistPage('owner',{action:'create',name:'Tasks',revision})
  assert.equal(notes.length,1);assert.equal(notes[0].name,'Tasks');assert.equal(notes[0].systemRole,undefined)
 }finally{globalThis.fetch=originalFetch}
})

test('tag deletion removes either former default page; name edits preserve its binding',()=>{
 for(const [id,name,tag] of [[todo,'Tasks',tagTodo],[work,'Work',tagWork]]){
  const page=note(id,name,tag)
  assert.equal(isPermanentPlannerNote(page),false)
  const updated=patchPlannerNote(page,{name:'Renamed',content:'- [ ] Edited task'})
  assert.equal(checklistTagId(updated),tag);assert(updated.tags!.includes(CHECKLIST_PAGE_TAG))
  const result=reconcileChecklistTagPages({events:[],tags:[],hiddenTagIds:[]},structuredClone(DEFAULT_PLANNING),[updated],[updated.name])
  assert.deepEqual(result.removed,[id]);assert.equal(result.notes.length,0);assert.equal(result.calendar.tags.length,0)
 }
 assert.equal(isPermanentPlannerNote({...note(todo,'Goals',tagTodo),systemRole:'goals'}),true)
})

test('tag sync retries fresh revisions, skips unnecessary metadata, and reports exhausted conflicts as 409',async()=>{
 process.env.SUPABASE_URL='https://ordinary-checklists.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
 const originalFetch=globalThis.fetch
 let revision=1,commits=0,reads=0,conflicts=1
 let notes=[{...note(todo,'Tasks',tagTodo),color:'#000000'}]
 const calendar:StoredState={events:[],tags:[{id:tagTodo,name:'Tasks',color:'#d50000'}],hiddenTagIds:[]}
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),path=new URL(req.url).pathname,args=await req.json() as any
  if(path.endsWith('planner_event_check_context')){reads++;return Response.json({calendar:{state:calendar,revision},planning:{state:DEFAULT_PLANNING,revision},filesRevision:revision,notes})}
  if(path.endsWith('planner_files_metadata'))throw Error('Existing pages must not fetch the full filename inventory')
  if(path.endsWith('planner_commit_checklist_tag_pages')){
   commits++;assert.equal(args.p_files_revision,revision)
   if(conflicts-->0){revision++;return Response.json({code:'P0001',message:'Workspace changed'},{status:400})}
   notes=args.p_notes;revision++;return Response.json({filesRevision:revision,calendarRevision:revision})
  }
  throw Error('Unexpected request '+path)
 }
 try{
  assert.equal((await syncChecklistTagPages('owner')).changed,true)
  assert.equal(commits,2);assert.equal(reads,2,'A conflict reloads the latest workspace before recomputing')
  assert.equal((await syncChecklistTagPages('owner')).changed,false);assert.equal(commits,2,'Recovered no-op sync does not write')
  notes=[{...notes[0],color:'#000000'}];conflicts=10;const before=commits
  await assert.rejects(()=>syncChecklistTagPages('owner'),(error:unknown)=>Boolean(error&&typeof error==='object'&&'status' in error&&error.status===409))
  assert.equal(commits-before,4,'Conflict retries are bounded')
 }finally{globalThis.fetch=originalFetch}
})
