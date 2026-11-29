import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeCalendarCompletion} from './mergeCalendarCompletion.js'
import type {StoredState} from '../types.js'
const base:StoredState={events:[{id:'a',title:'Study',description:'',start:'2026-11-29T15:00:00Z',end:'2026-11-29T16:00:00Z',allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null}}],tags:[],hiddenTagIds:[],zoom:1}
test('preserves a local rename and remote completion plus schedule change',()=>{
 const local=structuredClone(base),remote=structuredClone(base)
 local.events[0].title='New title';remote.events[0].completedStarts=[base.events[0].start];remote.events[0].end='2026-11-29T17:00:00Z';remote.revision=3
 const result=mergeCalendarCompletion(base,local,remote)
 assert.equal(result.events[0].title,'New title');assert.equal(result.events[0].end,remote.events[0].end);assert.deepEqual(result.events[0].completedStarts,remote.events[0].completedStarts);assert.equal(result.revision,3)
})
test('preserves local deletion, new event, and tag edits without restoring remote deletions',()=>{
 const local=structuredClone(base),remote=structuredClone(base)
 local.events=[{...base.events[0],id:'new'}];local.hiddenTagIds=['school'];remote.events.push({...base.events[0],id:'remote'})
 const result=mergeCalendarCompletion(base,local,remote)
 assert.deepEqual(result.events.map(e=>e.id),['remote','new']);assert.deepEqual(result.hiddenTagIds,['school'])
 const deleted=mergeCalendarCompletion(base,base,{...remote,events:[]});assert.equal(deleted.events.length,0)
})
