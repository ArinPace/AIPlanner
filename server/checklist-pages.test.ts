import test from 'node:test'
import assert from 'node:assert/strict'
import {deleteLinkedChecklistTasks,removedChecklistItems} from './checklist-pages.js'
import {CHECKLIST_PAGE_TAG} from '../src/lib/checklistPages.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import {todoChecklist,completedTodoTasks} from './todo-completion.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {PlannerTextFile} from '../src/lib/files.js'
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
const note:PlannerTextFile={id:'custom',folderId:null,name:'Personal',format:'note',tags:[CHECKLIST_PAGE_TAG],content:`- [ ] [item:${a}] First\n- [ ] [item:${b}] Second`,updatedAt:'2026-12-24T12:00:00Z'}
const event=(id:string,itemId=a):CalendarEvent=>({id,title:id,description:'',start:'2026-12-24T13:00:00Z',end:'2026-12-24T14:00:00Z',tagIds:[],allDay:false,recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[{noteId:note.id,itemId}]})
const calendar=(events:CalendarEvent[]):StoredState=>({events,tags:[],hiddenTagIds:[]})
test('task deletion removes exact-linked events and empty folders but only skips one recurring date',()=>{
 const parent={...event('folder'),eventKind:'folder' as const,checklistLinks:undefined},child={...event('child'),folderId:'folder'},series={...event('series'),recurrence:{frequency:'daily' as const,interval:1,until:null}}
 const original=calendar([parent,child,series,event('keep',b)]),profile=structuredClone(DEFAULT_PLANNING)
 const result=deleteLinkedChecklistTasks(original,profile,note,{...note,content:`- [ ] [item:${b}] Second`},'2026-12-24T12:00:00Z')
 assert.deepEqual(result.calendar.events.map(e=>e.id),['series','keep']);assert.equal(result.removedEvents,3);assert.equal(original.events.length,4)
 assert.deepEqual(result.calendar.events[0].excludedStarts,['2026-12-24T13:00:00.000Z'])
})
test('deleting a page removes all its events but preserves shared activities and strips only deleted links',()=>{
 const shared=event('shared');shared.checklistLinks!.push({noteId:'work',itemId:b})
 const result=deleteLinkedChecklistTasks(calendar([event('first'),event('second',b),shared]),structuredClone(DEFAULT_PLANNING),note)
 assert.deepEqual(result.calendar.events.map(e=>e.id),['shared']);assert.deepEqual(result.calendar.events[0].checklistLinks,[{noteId:'work',itemId:b}]);assert.equal(result.removedEvents,2)
})
test('renaming task text and checking it does not delete its event; source-matched planner tasks are removed with deleted rows',()=>{
 assert.equal(removedChecklistItems(note,{...note,content:note.content.replace('First','Renamed').replace('[ ]','[x]')}).length,0)
 const profile=structuredClone(DEFAULT_PLANNING),source=todoChecklist({folders:[],files:[note]})[0].source
 profile.tasks=[{id:'task',title:'First',source,status:'todo',minutes:30,urgency:50,category:'personal',deadline:null,earliestDate:null,preferredDays:[],goal:''}]
 const result=deleteLinkedChecklistTasks(calendar([event('first')]),profile,note,{...note,content:`- [ ] [item:${b}] Second`})
 assert.equal(result.planning.tasks.length,0)
 const same={...note,id:'other',content:`- [x] [item:${a}] First`}
 const matched=completedTodoTasks({folders:[],files:[{...note,content:note.content.replace('[ ]','[x]')},same]},profile.tasks)
 assert(matched.has('task'),'identical titles on other pages do not prevent exact source matching')
})

test('legacy tasks without item markers remove source-linked allocations only on actual row deletion',()=>{
 const legacy={...note,content:'- [ ] Legacy errand\n- [ ] Keep this'}
 assert.equal(removedChecklistItems(legacy,{...legacy,content:legacy.content.replace('Legacy errand','Renamed errand')}).length,0)
 const profile=structuredClone(DEFAULT_PLANNING),source=todoChecklist({folders:[],files:[legacy]})[0].source
 profile.tasks=[{id:'task',title:'Legacy errand',source,status:'todo',minutes:30,urgency:50,category:'personal',deadline:null,earliestDate:null,preferredDays:[],goal:''}]
 const allocation={...event('allocation'),checklistLinks:undefined,planning:{taskId:'task',kind:'task' as const,locked:false}}
 const result=deleteLinkedChecklistTasks(calendar([allocation]),profile,legacy,{...legacy,content:'- [ ] Keep this'})
 assert.equal(result.calendar.events.length,0);assert.equal(result.planning.tasks.length,0)
})
