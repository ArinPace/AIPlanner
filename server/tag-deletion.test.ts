import test from 'node:test'
import assert from 'node:assert/strict'
import {removeTaggedEvents} from '../src/lib/eventFolders.js'
import {removeCalendarItems} from './planner-control.js'
import type {CalendarEvent} from '../src/types.js'
const event=(id:string,tags:string[],extra:Partial<CalendarEvent>={}):CalendarEvent=>({id,title:id,start:'2026-12-08T10:00:00-05:00',end:'2026-12-08T11:00:00-05:00',allDay:false,description:'Keep',tagIds:tags,recurrence:{frequency:'none',interval:1,until:null},...extra})
test('deleting a tag removes matching events and recurring series while preserving unrelated children',()=>{
 const input=[event('recurring',['remove'],{recurrence:{frequency:'daily',interval:1,until:null}}),event('shared',['keep','remove']),event('folder',['remove'],{eventKind:'folder'}),event('untagged-child',[],{folderId:'folder'}),event('keep',['keep'])]
 const result=removeTaggedEvents(input,['remove'])
 assert.deepEqual(result.map(e=>e.id).sort(),['keep','untagged-child'])
 assert.equal(result.find(e=>e.id==='untagged-child')?.folderId,null)
 assert.equal(result.find(e=>e.id==='keep')?.description,'Keep')
 const state=removeCalendarItems({events:input,tags:[{id:'remove',name:'Remove',color:'#123456'},{id:'keep',name:'Keep',color:'#654321'}],hiddenTagIds:['remove']},['remove'],'tags')
 assert.deepEqual(state.events,result);assert.deepEqual(state.tags.map(t=>t.id),['keep']);assert.deepEqual(state.hiddenTagIds,[])
})
