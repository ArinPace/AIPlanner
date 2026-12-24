import test from 'node:test'
import assert from 'node:assert/strict'
import {syncTodoCompletion} from './planning.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import {todoChecklist} from './todo-completion.js'

test('saved checklist completion persists task state and cleans calendar with owner/revision guards, but never before activation',async()=>{
 const oldFetch=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY'] as const,oldEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://todo-sync.test';delete process.env.SUPABASE_SECRET_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const files={folders:[],files:[{id:'todo',systemRole:'todo' as const,name:'To do',folderId:null,content:'- [x] Done task',updatedAt:''}]}
 const source=todoChecklist(files)[0].source
 const state=structuredClone(DEFAULT_PLANNING)
 state.tasks=[{id:'task1',title:'Done task',category:'personal',urgency:0,minutes:30,deadline:null,preferredDays:[],earliestDate:null,status:'todo',source,goal:''}]
 let planning={state,revision:1,started_at:null as string|null}
 const future=new Date(Date.now()+86400000).toISOString()
 let calendar={state:{events:[{id:'remove',start:future,end:future,planning:{taskId:'task1',locked:true},recurrence:{frequency:'none'}},{id:'keep-series',start:future,end:future,planning:{taskId:'task1'},recurrence:{frequency:'daily'}}],tags:[],hiddenTagIds:[]},revision:4}
 let calendarWrites=0,conflictOnce=true
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url),table=url.pathname.split('/').at(-1)
  if(table==='planner_event_check_context')return Response.json({calendar,planning:{state:planning.state,revision:planning.revision},filesRevision:1,notes:files.files})
  if(table==='planner_planning_todo'){assert.deepEqual(await req.json(),{p_username:'arin'});return Response.json(files)}
  if(req.method==='POST'){assert.equal(table,'planner_planning');assert.equal(((await req.json()) as {username:string}).username,'arin');return Response.json(null)}
  assert.equal(url.searchParams.get('username'),'eq.arin')
  if(req.method==='GET')return Response.json(table==='planner_files'?{state:files}:table==='planner_planning'?planning:calendar)
  assert.equal(req.method,'PATCH')
  const row=table==='planner_planning'?planning:calendar
  assert.equal(url.searchParams.get('revision'),'eq.'+row.revision)
  if(table==='planner_calendars'&&conflictOnce){conflictOnce=false;return Response.json([])}
  const patch=await req.json() as any
  if(table==='planner_planning')planning={...planning,...patch};else{calendar={...calendar,...patch};calendarWrites++}
  return Response.json([{revision:patch.revision}])
 }
 try{
  await syncTodoCompletion('arin');assert.equal(planning.state.tasks[0].status,'done');assert.equal(calendarWrites,0)
  planning.started_at=new Date().toISOString();await syncTodoCompletion('arin')
  assert.equal(calendarWrites,1);assert.deepEqual(calendar.state.events.map(e=>e.id),['keep-series'])
  const revision=planning.revision;await syncTodoCompletion('arin');assert.equal(planning.revision,revision);assert.equal(calendarWrites,1)
 }finally{globalThis.fetch=oldFetch;for(const key of keys){if(oldEnv[key]===undefined)delete process.env[key];else process.env[key]=oldEnv[key]}}
})

test('Work-only linked completion saves atomically and retries a concurrent checkbox change without completing stale work',async()=>{
 const {syncCheckedChecklistBlocks}=await import('./event-checklist.js')
 const oldFetch=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY'] as const,oldEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://linked-sync.test';delete process.env.SUPABASE_SECRET_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const itemId='11111111-1111-4111-8111-111111111111'
 let checked=true,revision=1,writes=0,conflict=false
 const profile=structuredClone(DEFAULT_PLANNING)
 const base={events:['a','b'].map(id=>({id,title:'Work',description:'',allDay:false,tagIds:[],start:'2037-01-01T13:00:00Z',end:'2037-01-01T14:00:00Z',recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[{noteId:'work',itemId}]})),tags:[],hiddenTagIds:[]}
 let calendar=structuredClone(base)
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url),table=url.pathname.split('/').at(-1)
  if(table==='planner_planning_todo')return Response.json(null)
  if(table==='planner_event_check_context'){assert.deepEqual(await req.json(),{p_username:'owner'});return Response.json({calendar:{state:calendar,revision},planning:{state:profile,revision:1},filesRevision:revision,notes:[{id:'work',systemRole:'work',name:'Renamed Work',format:'note',folderId:null,updatedAt:'',content:`- [${checked?'x':' '}] [item:${itemId}] Work`}]})}
  if(table==='planner_commit_event_checks'){
   const args=await req.json() as {p_username:string;p_files_revision:number;p_calendar_revision:number;p_calendar:typeof calendar};assert.equal(args.p_username,'owner');assert.equal(args.p_files_revision,revision);assert.equal(args.p_calendar_revision,revision)
   if(conflict){conflict=false;checked=false;revision++;return Response.json({code:'P0001'},{status:409})}
   calendar=args.p_calendar;writes++;revision++;return Response.json({calendarRevision:revision,filesRevision:revision})
  }
  if(req.method==='POST'&&table==='planner_planning')return Response.json(null)
  if(req.method==='GET'&&table==='planner_planning')return Response.json({state:profile,revision:1,started_at:null})
  if(req.method==='GET')return Response.json({revision:0,state:{},active:false})
  throw Error('Unexpected request '+url.pathname)
 }
 try{
  await syncTodoCompletion('owner');assert.equal(writes,1);assert(calendar.events.every(e=>(e as typeof e&{completedStarts?:string[]}).completedStarts?.length===1))
  await syncTodoCompletion('owner');assert.equal(writes,1,'Already completed blocks replay safely')
  calendar=structuredClone(base);checked=true;conflict=true;const before=writes
  await syncCheckedChecklistBlocks('owner');assert.equal(writes,before);assert(calendar.events.every(e=>!('completedStarts' in e)),'Concurrent uncheck wins when the transaction retries')
 }finally{globalThis.fetch=oldFetch;for(const key of keys){if(oldEnv[key]===undefined)delete process.env[key];else process.env[key]=oldEnv[key]}}
})

test('Tasks uncheck reopens its scheduler task even when calendar blocks lack planning metadata',async()=>{
 const {syncCheckedChecklistBlocks}=await import('./event-checklist.js')
 const oldFetch=globalThis.fetch,keys=['SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY'] as const,oldEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.SUPABASE_URL='https://reopen-source.test';delete process.env.SUPABASE_SECRET_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const itemId='11111111-1111-4111-8111-111111111111',note={id:'todo',systemRole:'todo' as const,format:'note' as const,name:'To do',folderId:null,updatedAt:'',content:`- [ ] [item:${itemId}] Task`}
 const profile=structuredClone(DEFAULT_PLANNING);profile.tasks=[{id:'task',title:'Task',source:todoChecklist({folders:[],files:[note]})[0].source,status:'done',minutes:30,urgency:50,category:'personal',deadline:null,earliestDate:null,preferredDays:[],goal:''}]
 const event={id:'event',title:'Task',description:'',start:'2037-01-01T13:00:00Z',end:'2037-01-01T14:00:00Z',allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null},completedStarts:['2037-01-01T13:00:00Z'],checklistLinks:[{noteId:'todo',itemId}]}
 let writes=0
 globalThis.fetch=async(input,init)=>{const req=new Request(input,init),path=new URL(req.url).pathname
  if(path.endsWith('planner_event_check_context'))return Response.json({calendar:{state:{events:[event],tags:[],hiddenTagIds:[]},revision:1},planning:{state:profile,revision:1},filesRevision:1,notes:[note]})
  if(path.endsWith('planner_commit_event_checks')){const args=await req.json() as any;assert.equal(args.p_planning.tasks[0].status,'todo');assert.deepEqual(args.p_calendar.events[0].completedStarts,[]);writes++;return Response.json({calendarRevision:2,filesRevision:1})}
  throw Error('Unexpected request '+path)
 }
 try{await syncCheckedChecklistBlocks('owner',[{noteId:'todo',itemId,checked:false}]);assert.equal(writes,1)}finally{globalThis.fetch=oldFetch;for(const key of keys){if(oldEnv[key]===undefined)delete process.env[key];else process.env[key]=oldEnv[key]}}
})
