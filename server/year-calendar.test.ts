import { PlannerDate as Date } from '../src/lib/timezone.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import type {CalendarEvent,Occurrence,Tag} from '../src/types.js'
import {yearDaySummary} from '../src/lib/yearCalendar.js'

const tags:Tag[]=[{id:'study',name:'Study',color:'#1a73e8'},{id:'work',name:'Work',color:'#d50000'},{id:'personal',name:'Personal',color:'#0b8043'}]
function occurrence(id:string,start:string,end:string,tagIds:string[]):Occurrence {
  const event:CalendarEvent={id,title:id,start,end,tagIds,description:'',allDay:false,recurrence:{frequency:'none',interval:1,until:null}}
  return {event,start:new Date(start),end:new Date(end)}
}
test('year bars include every visible tag color once, exclude hidden tags and use blue for untagged events',()=>{
  const day=new Date(2026,9,18),items=[occurrence('one','2026-10-18T09:00','2026-10-18T10:00',['study','work']),occurrence('two','2026-10-18T11:00','2026-10-18T12:00',['study']),occurrence('three','2026-10-18T13:00','2026-10-18T14:00',['personal'])]
  assert.deepEqual(yearDaySummary(day,items,tags,new Set()).segments.map(s=>s.color),tags.map(t=>t.color))
  const hidden=yearDaySummary(day,items,tags,new Set(['study','personal']))
  assert.equal(hidden.count,1)
  assert.deepEqual(hidden.segments,[{color:'#d50000',label:'Work'}])
  const plain=yearDaySummary(day,[occurrence('plain','2026-10-18T09:00','2026-10-18T10:00',[])],tags,new Set(tags.map(t=>t.id)))
  assert.equal(plain.count,1)
  assert.deepEqual(plain.segments,[{color:'#1a73e8',label:'Untagged'}])
})
test('multi-day and expanded recurring occurrences color only days they overlap, with midnight ends exclusive',()=>{
  const items=[occurrence('span','2026-10-17T12:00','2026-10-19T00:00',['work']),occurrence('repeat','2026-10-18T09:00','2026-10-18T10:00',['study']),occurrence('repeat','2026-10-25T09:00','2026-10-25T10:00',['study'])]
  const summary=(day:number)=>yearDaySummary(new Date(2026,9,day),items,tags,new Set())
  assert.equal(summary(17).count,1)
  assert.equal(summary(18).count,2)
  assert.equal(summary(19).count,0)
  assert.equal(summary(25).count,1)
  assert.equal(summary(26).count,0)
})

test('monthly color index matches day summaries across recurrence, overnight spans and tag filters',async()=>{
 const {yearColorIndex,yearIndicatorEvents}=await import('../src/lib/yearCalendar.js')
 const source=[occurrence('daily','2026-10-01T23:00','2026-10-02T01:00',['study']).event,occurrence('span','2026-10-17T12:00','2026-10-19T00:00',['work']).event]
 source[0].recurrence={frequency:'daily',interval:1,until:null};source[0].excludedStarts=[new Date('2026-10-18T23:00').toISOString()]
 const {expandEvents}=await import('../src/lib/recurrence.js')
 const start=new Date(2026,9,1),end=new Date(2026,10,1),items=expandEvents(source,start,end)
 for(const hidden of [new Set<string>(),new Set(['study'])]){const index=yearColorIndex(start,end,yearIndicatorEvents(source),tags,hidden);for(let n=1;n<=31;n++){const day=new Date(2026,9,n);const normalize=(value:{segments:{color:string;label:string}[]})=>[...value.segments].sort((a,b)=>a.color.localeCompare(b.color));assert.deepEqual(normalize(index.get(+day)||{segments:[]}),normalize(yearDaySummary(day,items,tags,hidden)))}}
})
test('year indicator metadata omits contained folder tasks and task bodies, retaining orphan and outside events',async()=>{
 const {yearIndicatorEvents}=await import('../src/lib/yearCalendar.js')
 const folder={...occurrence('folder','2026-10-18T09:00','2026-10-18T12:00',['work']).event,eventKind:'folder' as const},child={...occurrence('child','2026-10-18T10:00','2026-10-18T11:00',['study']).event,folderId:'folder',description:'Large task body',checklistLinks:[{noteId:'note',itemId:'task'}]},outside={...child,id:'outside',end:'2026-10-18T13:00'},orphan={...child,id:'orphan',folderId:'missing'}
 const result=yearIndicatorEvents([folder,child,outside,orphan]);assert.deepEqual(result.map(event=>event.id),['folder','outside','orphan']);assert(result.every(event=>event.description===''&&!('checklistLinks' in event)))
})

test('a day scan stops inspecting recurrence once all tag colors are found',async()=>{
 const {yearColorIndex}=await import('../src/lib/yearCalendar.js')
 const first=occurrence('first','2026-10-18T08:00','2026-10-18T09:00',['study','work','personal']).event
 const later=occurrence('later','2026-10-18T10:00','2026-10-18T11:00',['study']).event
 let reads=0;Object.defineProperty(later.recurrence,'frequency',{get(){if(++reads>2)throw Error('Later recurrence should not be searched');return 'daily'}})
 const result=yearColorIndex(new Date(2026,9,18),new Date(2026,9,19),[first,later],tags,new Set())
 assert.equal(result.get(+new Date(2026,9,18))?.segments.length,3)
})
