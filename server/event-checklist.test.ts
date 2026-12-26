import test from 'node:test'
import assert from 'node:assert/strict'
import {completeChecklistBlocks,linkChecklistBlocks,completeEventChecklist,completeCheckedChecklistBlocks} from './event-checklist.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {mergeAdjacentEvents} from '../src/lib/eventFolders.js'
import {calendarScheduleIdentity} from '../src/lib/eventChecklist.js'
import {todoChecklist} from './todo-completion.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {PlannerTextFile} from '../src/lib/files.js'
const item='11111111-1111-4111-8111-111111111111'
const note:PlannerTextFile={id:'work',systemRole:'work',format:'note',name:'Work',folderId:null,updatedAt:'2026-11-10T12:00:00Z',content:`- [ ] [urgency:90] [item:${item}] Assignment — 90 minutes remaining\n- [ ] Another assignment`}
function event(id:string,start='2026-11-10T13:00:00Z',end='2026-11-10T14:00:00Z'):CalendarEvent{return {id,title:'Same name',description:'',start,end,allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[{noteId:'work',itemId:item}]}}
const state=(...events:CalendarEvent[]):StoredState=>({events,tags:[],hiddenTagIds:[]})
const done=(eventId:string,occurrenceStart='2026-11-10T13:00:00Z')=>({eventId,occurrenceStart,revision:1})
test('multiple required blocks check parent only after last block; repeated clicks are idempotent',()=>{
 const c=state(event('a'),event('b','2026-11-11T13:00:00Z','2026-11-11T14:00:00Z'))
 const first=completeChecklistBlocks(c,[note],done('a'));assert.equal(first.notes.length,0);assert.equal(first.progress[0].completed,1);assert.equal(first.progress[0].checked,false)
 assert.equal(completeChecklistBlocks(first.calendar,[note],done('a')).changed,false)
 const last=completeChecklistBlocks(first.calendar,[note],done('b','2026-11-11T13:00:00Z'));assert.equal(checklistItems(last.notes[0].content)[0].checked,true);assert.equal(checklistItems(last.notes[0].content)[1].checked,false)
})
test('same titles never imply a link; stale or ambiguous item IDs make no changes',()=>{
 const other=event('other');other.checklistLinks=[{noteId:'work',itemId:'22222222-2222-4222-8222-222222222222'}]
 assert.throws(()=>completeChecklistBlocks(state(other),[note],done('other')),/removed or changed/)
 assert.throws(()=>completeChecklistBlocks(state(event('a')),[{...note,content:note.content+'\n'+note.content}],done('a')),/removed or changed/)
 const unlinked=event('u');delete unlinked.checklistLinks;assert.throws(()=>completeChecklistBlocks(state(unlinked),[note],done('u')),/one-off activities linked/)
})
test('folder Done checks linked leaves but not unrelated blocks; outside required blocks stay pending',()=>{
 const folder={...event('folder'),eventKind:'folder' as const,end:'2026-11-10T16:00:00Z',checklistLinks:undefined}
 const child={...event('child'),folderId:'folder'};const other=event('outside','2026-11-11T13:00:00Z','2026-11-11T14:00:00Z')
 const result=completeChecklistBlocks(state(folder,child,other),[note],done('folder'))
 assert.equal(result.blocks,1);assert.equal(result.progress[0].checked,false);assert.equal(result.calendar.events.find(e=>e.id==='outside')!.completedStarts,undefined)
})
test('Done completes one dated occurrence of recurring tasks and folder children', () => {
 const recurrence = {frequency: 'daily' as const, interval: 1, until: null}
 const routine = {...event('routine'), recurrence}
 const folder = {...event('folder'), eventKind: 'folder' as const, recurrence, checklistLinks: undefined}
 const child = {...event('child'), folderId: 'folder'}
 const calendar = state(routine, folder, child)
 for (const id of ['routine', 'folder', 'child']) {
  const result=completeChecklistBlocks(calendar,[note],done(id,'2026-11-11T13:00:00Z'),'2026-11-11T12:00:00Z')
  assert(result.calendar.events.some(event=>event.completedStarts?.includes('2026-11-11T13:00:00.000Z')))
  assert(result.calendar.events.every(event=>!event.completedStarts?.includes('2026-11-12T13:00:00.000Z')))
 }
 assert.ok(calendar.events.every(event => event.completedStarts === undefined))
})
test('link installs stable invisible ID preserving rich formatting and checks survive label/time changes',()=>{
 const n={...note,content:'- [ ] [urgency:90] Original',richTextSource:'- [ ] [urgency:90] Original',richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:false,urgency:90},content:[{type:'paragraph',content:[{type:'text',text:'Original',marks:[{type:'bold'}]}]}]}]}]})}
 const linked=linkChecklistBlocks(state({...event('a'),checklistLinks:undefined}),n,{calendarRevision:1,filesRevision:1,noteId:'work',itemIndex:0,itemText:'Original',eventIds:['a']})
 const repeated=linkChecklistBlocks(linked.calendar,linked.note,{calendarRevision:2,filesRevision:2,noteId:'work',itemIndex:0,itemText:'Original',eventIds:['a']},'2030-01-01T00:00:00Z');assert.deepEqual(repeated.calendar,linked.calendar);assert.deepEqual(repeated.note,linked.note)
 const doc=JSON.parse(linked.note.richText!);assert.equal(doc.content[0].content[0].attrs.checklistId,linked.itemId);assert.equal(doc.content[0].content[0].content[0].content[0].marks[0].type,'bold')
 const renamed={...linked.note,content:linked.note.content.replace('Original','Renamed — 20 minutes remaining')};delete renamed.richText;delete renamed.richTextSource
 const result=completeChecklistBlocks(linked.calendar,[renamed],done('a'));assert.equal(checklistItems(result.notes[0].content)[0].checked,true)
 assert.throws(()=>linkChecklistBlocks(linked.calendar,linked.note,{calendarRevision:1,filesRevision:1,noteId:'work',itemIndex:0,itemText:'Wrong row',eventIds:['a']}),/row changed/)
})
test('automatic completion remains authoritative without manually checking every block',()=>{
 const checked={...note,content:note.content.replace('- [ ]','- [x]')}
 const result=completeChecklistBlocks(state(event('a'),event('b','2026-11-11T13:00:00Z','2026-11-11T14:00:00Z')),[checked],done('a'));assert.equal(result.progress[0].checked,true);assert.equal(result.notes.length,0)
})
test('stable marker does not change existing To-do source hash and merges cannot erase check state',()=>{
 const base={...note,id:'todo',systemRole:'todo' as const,content:'- [ ] Original'}
 const a=todoChecklist({folders:[],files:[base]})[0],b=todoChecklist({folders:[],files:[{...base,content:`- [ ] [item:${item}] Original`}]})[0];assert.equal(a.source,b.source);assert.equal(b.title,'Original')
 const e=event('a'),next=event('b',e.end,'2026-11-10T15:00:00Z');next.completedStarts=[next.start];assert.equal(mergeAdjacentEvents([e,next]).length,2);assert.equal(mergeAdjacentEvents([e,{...next,completedStarts:undefined}]).length,2,'individually linked blocks retain their independent Done controls')
})

test('Google review identity ignores progress only, never timing, tags or task identity',()=>{
 const original=state(event('a')),progress=structuredClone(original);progress.events[0].completedStarts=[progress.events[0].start];progress.events[0].checklistLinks=[]
 assert.equal(calendarScheduleIdentity(original),calendarScheduleIdentity(progress))
 progress.events[0].end='2026-11-10T15:00:00Z';assert.notEqual(calendarScheduleIdentity(original),calendarScheduleIdentity(progress))
 progress.events[0].end=original.events[0].end;progress.events[0].tagIds=['other'];assert.notEqual(calendarScheduleIdentity(original),calendarScheduleIdentity(progress))
})

test('prerequisite-only or incompletely mapped parent cannot complete from its current blocks',()=>{
 const e=event('prerequisite');e.checklistLinks![0].completionReady=false
 const result=completeChecklistBlocks(state(e),[note],done(e.id));assert.equal(result.progress[0].blocked,true);assert.equal(result.progress[0].checked,false);assert.equal(result.notes.length,0)
})

test('folder Done releases its unlinked buffers as well as linked work without adding checklist requirements', () => {
 const folder = {...event('folder'), eventKind: 'folder' as const, end: '2026-11-10T16:00:00Z', checklistLinks: undefined}
 const work = {...event('work'), folderId: folder.id}
 const buffer = {...event('buffer', '2026-11-10T14:00:00Z', '2026-11-10T14:15:00Z'), folderId: folder.id, checklistLinks: undefined}
 const result = completeChecklistBlocks(state(folder, work, buffer), [note], done('folder'))
 assert.equal(result.blocks, 2)
 assert.ok(result.calendar.events.filter(event => event.eventKind !== 'folder').every(event => event.completedStarts?.length === 1))
 assert.equal(result.progress[0].total, 1)
 assert.equal(result.progress[0].checked, true)
})

test('explicit undo restores one block and reopens its parent while retaining sibling progress',()=>{
 const original=state(event('a'),event('b','2026-11-11T13:00:00Z','2026-11-11T14:00:00Z'))
 const first=completeChecklistBlocks(original,[note],done('a'))
 const finished=completeChecklistBlocks(first.calendar,[note],done('b','2026-11-11T13:00:00Z'))
 const undone=completeChecklistBlocks(finished.calendar,finished.notes,{...done('a'),checked:false})
 assert.equal(undone.progress[0].checked,false)
 assert.equal(checklistItems(undone.notes[0].content)[0].checked,false)
 assert.equal(undone.calendar.events[0].completedStarts?.length,0)
 assert.equal(undone.calendar.events[1].completedStarts?.length,1)
 assert.equal(completeChecklistBlocks(undone.calendar,undone.notes,{...done('a'),checked:false}).changed,false)
 const redone=completeChecklistBlocks(undone.calendar,undone.notes,done('a'))
 assert.equal(checklistItems(redone.notes[0].content)[0].checked,true)
 assert.equal(original.events[0].completedStarts,undefined,'Input and sibling records are not mutated')
})

test('undo atomically reopens the linked planning task without reopening unrelated completed tasks',async()=>{
 const originalFetch=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY'] as const,env=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://undo.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';delete process.env.SUPABASE_SECRET_KEY
 const block={...event('a'),planning:{kind:'task',taskId:'linked-task'},completedStarts:['2026-11-10T13:00:00Z']}
 let committed:any
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url),args=await request.json() as any
  assert.equal(args.p_username,'owner')
  if(url.pathname.endsWith('/rpc/planner_event_check_context'))return Response.json({calendar:{revision:1,state:state(block as CalendarEvent)},planning:{revision:2,state:{tasks:[{id:'linked-task',title:'Task',source:'fixture',status:'done'},{id:'other-task',title:'Other',source:'fixture',status:'done'}]}},filesRevision:3,notes:[{...note,content:note.content.replace('- [ ]','- [x]')}]})
  assert(url.pathname.endsWith('/rpc/planner_commit_event_checks'));committed=args;return Response.json({calendarRevision:2,filesRevision:4})
 }
 try{
  await completeEventChecklist('owner',{...done('a'),checked:false})
  assert.equal(committed.p_planning.tasks[0].status,'todo');assert.equal(committed.p_planning.tasks[1].status,'done')
  assert.equal(checklistItems(committed.p_notes[0].content)[0].checked,false)
  assert.equal(committed.p_calendar.events[0].completedStarts.length,0)
 }finally{globalThis.fetch=originalFetch;for(const key of keys){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})

test('checking Work or Tasks completes all stable-linked blocks, including history, without relying on planning task IDs',()=>{
 for(const role of ['work','todo'] as const){
  const checked={...note,systemRole:role,content:note.content.replace('[ ]','[x]')}
  const calendar=state(event('past'),event('future','2037-01-01T13:00:00Z','2037-01-01T14:00:00Z'),{...event('same-title-unlinked'),checklistLinks:[]})
  const result=completeCheckedChecklistBlocks(calendar,[checked])
  assert.equal(result.blocks,2);assert.equal(result.changed,true)
  assert.deepEqual(result.calendar.events.slice(0,2).map(e=>e.completedStarts),calendar.events.slice(0,2).map(e=>[new Date(e.start).toISOString()]))
  assert.equal(result.calendar.events[2].completedStarts,undefined);assert.equal(calendar.events[0].completedStarts,undefined)
  assert.equal(completeCheckedChecklistBlocks(result.calendar,[checked]).changed,false)
 }
})
test('parent completion matches clicking each linked event, including linked Work/Tasks rows',()=>{
 const todoItem='22222222-2222-4222-8222-222222222222',todo={...note,id:'todo',systemRole:'todo' as const,content:`- [ ] [item:${todoItem}] Assignment`}
 const checked={...note,content:note.content.replace('[ ]','[x]')}
 const calendar=state(...['a','b'].map(id=>({...event(id),checklistLinks:[...event(id).checklistLinks!,{noteId:'todo',itemId:todoItem}]})))
 const actual=completeCheckedChecklistBlocks(calendar,[checked,todo])
 const first=completeChecklistBlocks(calendar,[checked,todo],done('a'))
 const expected=completeChecklistBlocks(first.calendar,[checked,todo],done('b'))
 assert.deepEqual(actual.calendar.events.map(e=>e.completedStarts?.map(Date.parse)),expected.calendar.events.map(e=>e.completedStarts?.map(Date.parse)));assert.equal(checklistItems(actual.notes[0].content)[0].checked,true)
})
test('parent checkbox preserves repeating events/children, folders, reminders, and unchecked or ambiguous tasks',()=>{
 const checked={...note,content:note.content.replace('[ ]','[x]')},folder={...event('folder'),eventKind:'folder' as const,recurrence:{frequency:'daily' as const,interval:1,until:null},checklistLinks:[]}
 const calendar=state(folder,{...event('child'),folderId:'folder'},{...event('repeat'),recurrence:folder.recurrence},{...event('reminder'),reminder:true},{...event('all-day'),allDay:true},event('one-off'))
 const result=completeCheckedChecklistBlocks(calendar,[checked]);assert.equal(result.blocks,1);assert.equal(result.calendar.events.filter(e=>e.completedStarts?.length).length,1)
 assert.equal(completeCheckedChecklistBlocks(state(event('a')),[note]).changed,false)
 assert.equal(completeCheckedChecklistBlocks(state(event('a')),[{...checked,content:checked.content+'\n'+note.content.split('\n')[0]}]).changed,false)
})

test('explicit checklist toggles reopen all exact-linked blocks and mirrored rows, preserving partial unrelated progress',async()=>{
 const {applyChecklistChanges}=await import('./event-checklist.js')
 const mirror={...note,id:'todo',systemRole:'todo' as const,content:note.content.replace('- [ ]','- [x]')}
 const checked={...note,content:note.content.replace('- [ ]','- [x]')}
 const a=event('a'),b=event('b');a.completedStarts=[a.start];b.completedStarts=[b.start]
 a.checklistLinks!.push({noteId:'todo',itemId:item});b.checklistLinks!.push({noteId:'todo',itemId:item})
 const partial=event('unrelated');partial.checklistLinks=[{noteId:'work',itemId:'22222222-2222-4222-8222-222222222222'}];partial.completedStarts=[partial.start]
 const reopened=applyChecklistChanges(state(a,b,partial),[note,mirror],[{noteId:'work',itemId:item,checked:false}])
 assert(reopened.calendar.events.slice(0,2).every(e=>e.completedStarts?.length===0))
 assert.equal(reopened.calendar.events[2].completedStarts?.length,1)
 assert.equal(checklistItems(reopened.notes.find(n=>n.id==='todo')!.content)[0].checked,false)
 const completed=applyChecklistChanges(reopened.calendar,[checked,...reopened.notes],[{noteId:'work',itemId:item,checked:true}])
 assert(completed.calendar.events.slice(0,2).every(e=>e.completedStarts?.length===1))
 assert.equal(checklistItems(completed.notes.find(n=>n.id==='todo')!.content)[0].checked,true)
 const stale=applyChecklistChanges(state(a),[checked],[{noteId:'work',itemId:item,checked:false}])
 assert.equal(stale.changed,false,'stale uncheck cannot overwrite a newer checked row')
})

test('only checkbox transitions with unique stable IDs sync, including labels renamed in the same save',async()=>{
 const {checklistChanges}=await import('../src/lib/checklistItems.js')
 assert.deepEqual(checklistChanges([note],[{...note,content:note.content.replace('- [ ]','- [x]').replace('Assignment','Renamed')}]),[{noteId:'work',itemId:item,checked:true}])
 assert.deepEqual(checklistChanges([note],[note]),[])
 assert.deepEqual(checklistChanges([note],[{...note,content:note.content+'\n'+note.content}]),[])
})

test('blank draft rows do not shift linking or completion onto the wrong rich-text task',()=>{
 const content='- [ ] \n- [ ] [urgency:90] Actual task'
 const draft={...note,content,richTextSource:content,richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{entryDraft:true,checked:false},content:[{type:'paragraph'}]},{type:'taskItem',attrs:{checked:false,urgency:90},content:[{type:'paragraph',content:[{type:'text',text:'Actual task'}]}]}]}]})}
 const linked=linkChecklistBlocks(state({...event('a'),checklistLinks:undefined}),draft,{calendarRevision:1,filesRevision:1,noteId:note.id,itemIndex:0,itemText:'Actual task',eventIds:['a']})
 const nodes=JSON.parse(linked.note.richText!).content[0].content
 assert.equal(nodes[0].attrs.checklistId,undefined);assert.equal(nodes[1].attrs.checklistId,linked.itemId)
 const result=completeChecklistBlocks(linked.calendar,[linked.note],done('a')),saved=JSON.parse(result.notes[0].richText!).content[0].content
 assert.equal(saved[0].attrs.checked,false);assert.equal(saved[1].attrs.checked,true)
 assert.equal(checklistItems(result.notes[0].content)[0].checked,true)
})
