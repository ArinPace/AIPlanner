import test from 'node:test'
import assert from 'node:assert/strict'
import {previewCompletes} from './checklistPreview'
import type {CalendarEvent} from '../types'
const event=(id:string):CalendarEvent=>({id,title:'Task',description:'',start:'2026-12-18T12:00:00Z',end:'2026-12-18T13:00:00Z',allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[{noteId:'todo',itemId:'task'}]})
test('checkbox previews every linked one-off block, excluding unrelated and recurring work',()=>{
 const a=event('a'),b=event('b'),other={...event('other'),checklistLinks:[{noteId:'todo',itemId:'another'}]},folder={...event('folder'),eventKind:'folder' as const,recurrence:{frequency:'daily' as const,interval:1,until:null}},child={...event('child'),folderId:'folder'},repeat={...event('repeat'),recurrence:folder.recurrence},reminder={...event('reminder'),reminder:true}
 const events=[a,b,other,folder,child,repeat,reminder],notes=new Map([['todo',['task']]])
 assert.deepEqual(events.filter(e=>previewCompletes(e,events,notes)).map(e=>e.id),['a','b'])
 assert.equal(previewCompletes(a,events,new Map()),false)
})
