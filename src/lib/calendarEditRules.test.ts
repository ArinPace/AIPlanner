import test from 'node:test'
import assert from 'node:assert/strict'
import {validateCalendarEdits} from './calendarEditRules.js'
import {freeTimeGaps} from './freeTime.js'
import {normalizeEventFolders} from './eventFolders.js'
import type {CalendarEvent} from '../types.js'
const make=(id:string,minutes=5):CalendarEvent=>({id,title:id,description:'',allDay:false,tagIds:[],start:'2026-11-29T10:00:00Z',end:new Date(Date.parse('2026-11-29T10:00:00Z')+minutes*60000).toISOString(),recurrence:{frequency:'none',interval:1,until:null}})
test('minimum durations, reminders and existing unchanged allocations',()=>{
 assert.throws(()=>validateCalendarEdits([make('short',4)]),/5 minutes/)
 assert.throws(()=>validateCalendarEdits([{...make('folder',19),eventKind:'folder'}]),/20 minutes/)
 validateCalendarEdits([make('ok'),{...make('folder',20),eventKind:'folder'},{...make('reminder',0),reminder:true}])
 const legacy=make('legacy',1);validateCalendarEdits([{...legacy,title:'Renamed'}],[legacy]);assert.throws(()=>validateCalendarEdits([{...legacy,start:'2026-11-29T10:00:30Z'}],[legacy]),/5 minutes/)
})
test('new nested folders are rejected; existing hierarchy is preserved on unrelated saves',()=>{
 const legacy={...make('nested',20),eventKind:'folder' as const,folderId:'parent'}
 assert.throws(()=>validateCalendarEdits([legacy]),/inside other folders/);validateCalendarEdits([legacy],[legacy])
 const parent={...make('parent',20),eventKind:'folder' as const};const child={...make('child'),folderId:'parent'}
 assert.equal(Date.parse(normalizeEventFolders([parent,child]).find(e=>e.id==='parent')!.end)-Date.parse(parent.start),20*60000)
})
test('gaps over five minutes include completed time and ignore reminders',()=>{
 const date=(m:number)=>new Date(Date.parse('2026-11-29T10:00:00Z')+m*60000)
 const rows=[{event:make('busy',5),start:date(0),end:date(5)},{event:{...make('done',5),completedStarts:[date(10).toISOString()]},start:date(10),end:date(15)},{event:{...make('reminder',0),reminder:true},start:date(20),end:date(20)}]
 assert.deepEqual(freeTimeGaps(rows,date(0),date(30)).map(r=>[r.start.getTime(),r.end.getTime()]),[[date(5).getTime(),date(30).getTime()]])
 assert.equal(freeTimeGaps([],date(0),date(5)).length,0);assert.equal(freeTimeGaps([],date(0),date(6)).length,1)
})
