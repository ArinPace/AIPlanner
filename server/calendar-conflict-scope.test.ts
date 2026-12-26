import test from 'node:test'
import assert from 'node:assert/strict'
import {stageIssues} from './calendar-draft-logic.js'
import {expandEvents} from '../src/lib/recurrence.js'
import type {CalendarEvent,StoredState} from '../src/types.js'

test('fixed conflict checks retain recurring planned ancestors and inherited exclusions',()=>{
 const event=(id:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({id,title:id,description:'',start:'2026-12-01T15:00:00Z',end:'2026-12-01T16:00:00Z',allDay:false,tagIds:[],scheduleType:'planned',recurrence:{frequency:'none',interval:1,until:null},...extra})
 const parent=event('parent',{eventKind:'folder',recurrence:{frequency:'weekly',interval:1,until:null},excludedStarts:['2026-12-08T15:00:00Z']})
 const nested=event('nested',{eventKind:'folder',folderId:parent.id})
 const fixed=event('fixed',{folderId:nested.id,scheduleType:'fixed'})
 const other=event('other',{scheduleType:'fixed',start:'2026-12-15T15:30:00Z',end:'2026-12-15T16:30:00Z'})
 const events=[parent,nested,fixed,other,...Array.from({length:50},(_,i)=>event('routine'+i,{recurrence:{frequency:'daily',interval:1,until:null}}))]
 const calendar:StoredState={events,tags:[],hiddenTagIds:[]}
 const google={events:[],mappings:[],timeMin:'2026-12-01T00:00:00Z',timeMax:'2026-12-22T00:00:00Z'}
 const full=expandEvents(events,new Date(google.timeMin),new Date(google.timeMax)).filter(row=>row.event.scheduleType==='fixed')
 assert.equal(full.filter(row=>row.event.id==='fixed').length,2,'Excluded parent occurrence suppresses its descendants')
 assert(stageIssues(calendar,google).some(issue=>issue.id==='overlap:fixed:other'))
 const excluded={...other,start:'2026-12-08T15:30:00Z',end:'2026-12-08T16:30:00Z'}
 assert.equal(stageIssues({...calendar,events:events.map(row=>row.id===other.id?excluded:row)},google).length,0)
})
