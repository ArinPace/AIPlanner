import test from 'node:test'
import assert from 'node:assert/strict'
import {vmCalendarDraft} from './vm-calendar-draft.js'
import {gzipSync} from 'node:zlib'
test('VM draft prepare/read/edit make no staging writes; signed finished draft publishes once and rejects tampering',async()=>{
 const previous=globalThis.fetch,env={...process.env}
 process.env.SUPABASE_URL='https://local-draft.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test-key';delete process.env.SUPABASE_SECRET_KEY
 let stage:any=null,revision=4,writes=0,publishes=0
 const calendar={events:[{id:'study',title:'Study',description:'',start:'2026-12-15T15:00:00Z',end:'2026-12-15T16:00:00Z',allDay:false,tagIds:[],scheduleType:'planned',recurrence:{frequency:'none',interval:1,until:null}}],tags:[],hiddenTagIds:[]}
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),url=new URL(request.url),table=url.pathname.split('/').at(-1)
  if(table==='planner_vm_settings')return Response.json({google_export_enabled:false,google_review_required:false})
  if(table==='planner_google_accounts')return Response.json([])
  if(table==='planner_calendars')return Response.json({revision,state:calendar})
  if(table==='planner_calendar_staging'){assert.equal(request.method,'GET');return Response.json(stage)}
  if(table==='planner_prepare_calendar_stage'){writes++;stage=(await request.json() as any).p_stage;return Response.json({id:stage.id})}
  if(table==='planner_publish_calendar_stage'){publishes++;stage.status='published';stage.approved_revision=++revision;return Response.json(revision)}
  throw Error('Unexpected '+request.method+' '+table)
 }
 try{
  const prepared=await vmCalendarDraft('owner','prepare',{}) as any
  assert.equal(writes,0)
  const edited=await vmCalendarDraft('owner','edit',{id:prepared.id,version:1,events:[{id:'study',title:'Finished plan'}]},prepared.envelope) as any
  assert.equal(writes,0);assert.equal(edited.version,2)
  const read=await vmCalendarDraft('owner','read',{section:'planner'},edited.envelope) as any
  assert.equal(read.items[0].title,'Finished plan');assert.equal(writes,0)
  const tampered=structuredClone(edited.envelope);tampered.stage.payload.calendar.events[0].title='Tampered'
  await assert.rejects(()=>vmCalendarDraft('owner','publish',{id:edited.id,version:2,reviewSummary:'Reviewed the complete plan and retained all manual edits.'},tampered),/invalid/)
  await assert.rejects(()=>vmCalendarDraft('other','read',{},edited.envelope),/invalid/)
  const compressed=(value:unknown)=>({encoding:'gzip-base64',data:gzipSync(JSON.stringify(value)).toString('base64')})
  await assert.rejects(()=>vmCalendarDraft('owner','read',{},compressed(tampered)),/invalid/)
  await assert.rejects(()=>vmCalendarDraft('owner','read',{},compressed('x'.repeat(8*1024*1024))),/too large/)
  assert.equal((await vmCalendarDraft('owner','read',{},compressed(edited.envelope)) as any).id,edited.id)
  const newId='00000000-0000-4000-8000-000000000001'
  const args={id:edited.id,version:3,edits:[{args:{id:prepared.id,version:1,events:[{id:'study',title:'Finished plan'},{title:'New local event',start:'2026-12-15T16:00:00Z',end:'2026-12-15T17:00:00Z',scheduleType:'planned'}]},createdIds:[newId]},{args:{id:prepared.id,version:2,events:[{id:newId,title:'Locally refined event'}]},createdIds:[]}],reviewSummary:'Reviewed the complete plan and retained all manual edits.'}
  assert.equal((await vmCalendarDraft('owner','publish',args,compressed(prepared.envelope)) as any).publishedToPlanner,true)
  assert.equal(writes,1);assert.equal(publishes,1);assert.equal(stage.payload.calendar.events.find((event:any)=>event.id===newId).title,'Locally refined event')
  assert.equal((await vmCalendarDraft('owner','publish',args,prepared.envelope) as any).publishedToPlanner,true)
  assert.equal(publishes,1,'Retry after a lost publication response must not publish twice')
 }finally{globalThis.fetch=previous;for(const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY']){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}}
})
