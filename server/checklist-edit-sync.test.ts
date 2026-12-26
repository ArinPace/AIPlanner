import test from 'node:test'
import assert from 'node:assert/strict'
import {applyLinkedChecklistEdits,reconcileCalendarChecklistNotes} from './checklist-edit-sync.js'
import {populateTagCalendarItems} from './tag-calendar-items.js'
import {applyChecklistChanges,completeChecklistBlocks} from './event-checklist.js'
import {deleteLinkedChecklistTasks} from './checklist-pages.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {expandEvents} from '../src/lib/recurrence.js'
import {removeEventOccurrence} from '../src/lib/eventFolders.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import {recurringTodoTasks,todoChecklist} from './todo-completion.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {PlannerTextFile} from '../src/lib/files.js'
const now='2037-01-01T15:00:00Z',item='11111111-1111-4111-8111-111111111111',workItem='22222222-2222-4222-8222-222222222222'
const tags=[{id:'33333333-3333-4333-8333-333333333333',name:'Tag A',color:'#123456'},{id:'44444444-4444-4444-8444-444444444444',name:'Tag B',color:'#654321'}]
const note=(id:string,extra:Partial<PlannerTextFile>={}):PlannerTextFile=>({id,name:id,folderId:null,format:'note',content:'',updatedAt:now,...extra})
const notes=()=>[note('todo',{systemRole:'todo',content:`- [ ] [urgency:50] [item:${item}] Practice`}),note('work',{systemRole:'work',content:`- [ ] [urgency:50] [item:${workItem}] Practice`}),...tags.map((tag,index)=>note('page'+index,{tags:['planner:checklist-page','tag:'+tag.id]}))]
const event=(id='repeat',extra:Partial<CalendarEvent>={}):CalendarEvent=>({id,title:'Practice',description:'',start:'2036-12-30T16:00:00Z',end:'2036-12-30T17:00:00Z',allDay:false,urgency:50,tagIds:tags.map(tag=>tag.id),recurrence:{frequency:'daily',interval:1,until:null},checklistLinks:[{noteId:'todo',itemId:item},{noteId:'work',itemId:workItem}],...extra})
const state=(events=[event()]):StoredState=>({events,tags,hiddenTagIds:[]})
const merge=(all:PlannerTextFile[],changes:PlannerTextFile[])=>all.map(note=>changes.find(updated=>updated.id===note.id)||note)

test('all four pages check and reopen the same recurring occurrence, never tomorrow',()=>{
 for(const source of ['todo','work','page0','page1']){
  const initial=populateTagCalendarItems(state(),notes(),now),note=initial.notes.find(note=>note.id===source)!,row=checklistItems(note.content)[0]
  const checked={...note,content:note.content.replace('- [ ]','- [x]')}
  const result=applyChecklistChanges(initial.calendar,merge(initial.notes,[checked]),[{noteId:note.id,itemId:row.id!,checked:true}],now)
  assert.deepEqual(result.calendar.events[0].completedStarts,['2037-01-01T16:00:00.000Z'])
  const synced=populateTagCalendarItems(result.calendar,merge(merge(initial.notes,[checked]),result.notes),now)
  assert(synced.notes.every(note=>checklistItems(note.content)[0].checked),source+' updates all linked pages')
  const calendar=completeChecklistBlocks(synced.calendar,synced.notes,{revision:1,eventId:'repeat',occurrenceStart:'2037-01-01T16:00:00Z',checked:false},now)
  const reopened=populateTagCalendarItems(calendar.calendar,merge(synced.notes,calendar.notes),now)
  assert(reopened.notes.every(note=>!checklistItems(note.content)[0].checked))
  const tomorrow=populateTagCalendarItems(result.calendar,synced.notes,'2037-01-02T15:00:00Z')
  assert(tomorrow.notes.every(note=>!checklistItems(note.content)[0].checked),'all recurring page checkmarks roll forward')
 }
})

test('deleting recurring rows excludes only nearest date, including inherited folder recurrence',()=>{
 for(const inherited of [false,true]){
  const parent=event('folder',{eventKind:'folder',checklistLinks:undefined,tagIds:[]})
  const leaf=inherited?event('repeat',{folderId:'folder',recurrence:{frequency:'none',interval:1,until:null}}):event()
  const initial=populateTagCalendarItems(state(inherited?[parent,leaf]:[leaf]),notes(),now)
  for(const source of ['todo','work','page0','page1']){
   const original=initial.notes.find(note=>note.id===source)!
   const result=deleteLinkedChecklistTasks(initial.calendar,structuredClone(DEFAULT_PLANNING),original,{...original,content:''},now)
   assert.equal(result.calendar.events.length,initial.calendar.events.length)
   assert.deepEqual(result.calendar.events.find(event=>event.id==='repeat')!.excludedStarts,['2037-01-01T16:00:00.000Z'])
   const slots=expandEvents(result.calendar.events,new Date('2037-01-01T15:00:00Z'),new Date('2037-01-03T18:00:00Z')).filter(slot=>slot.event.id==='repeat')
   assert.deepEqual(slots.map(slot=>new Date(slot.start.getTime()).toISOString()),['2037-01-02T16:00:00.000Z','2037-01-03T16:00:00.000Z'])
   const synced=populateTagCalendarItems(result.calendar,initial.notes,now)
   assert(synced.notes.filter(note=>note.calendarItems).every(note=>note.calendarItems![0].occurrenceStart==='2037-01-02T16:00:00.000Z'))
  }
 }
})

test('title and urgency edits from every linked page reach calendar and other pages',()=>{
 for(const source of ['todo','work','page0','page1']){
  const initial=populateTagCalendarItems(state(),notes(),now),old=initial.notes.find(note=>note.id===source)!
  const edited={...old,content:old.content.replace('Practice','Renamed practice').replace('urgency:50','urgency:65')}
  const changed=applyLinkedChecklistEdits(initial.calendar,old,edited)
  assert.equal(changed.events[0].title,'Renamed practice');assert.equal(changed.events[0].urgency,65)
  const reconciled=reconcileCalendarChecklistNotes(initial.calendar,changed,merge(initial.notes,[edited]),now)
  const result=populateTagCalendarItems(changed,reconciled,now)
  assert(result.notes.every(note=>checklistItems(note.content)[0].label==='Renamed practice'))
  assert(result.notes.every(note=>note.content.includes('[urgency:65]')))
  assert(result.notes.every(note=>checklistItems(note.content).length===1))
 }
})

test('calendar edits and deletes propagate by stable links without touching unrelated same-name tasks',()=>{
 const initial=populateTagCalendarItems(state([event('one',{recurrence:{frequency:'none',interval:1,until:null},start:'2037-01-01T16:00:00Z',end:'2037-01-01T17:00:00Z'})]),[...notes(),note('unrelated',{content:'- [ ] Practice'})],now)
 const changed={...initial.calendar,events:initial.calendar.events.map(event=>({...event,title:'Edited on calendar',urgency:70,start:'2037-01-01T18:00:00Z',end:'2037-01-01T19:00:00Z'}))}
 const edited=populateTagCalendarItems(changed,reconcileCalendarChecklistNotes(initial.calendar,changed,initial.notes,now),now)
 assert(edited.notes.slice(0,4).every(note=>checklistItems(note.content)[0].label==='Edited on calendar'))
 assert(edited.notes.slice(2,4).every(note=>note.calendarItems![0].occurrenceStart==='2037-01-01T18:00:00.000Z'))
 assert.equal(edited.notes[4].content,'- [ ] Practice')
 const gone={...changed,events:[]}
 const deleted=populateTagCalendarItems(gone,reconcileCalendarChecklistNotes(changed,gone,edited.notes,now),now)
 assert(deleted.notes.slice(0,4).every(note=>checklistItems(note.content).length===0))
 assert.equal(deleted.notes[4].content,'- [ ] Practice')
})

test('recurring checkmarks do not retire the scheduler task, even without planning IDs on the event',()=>{
 const pages=notes(),source=todoChecklist({folders:[],files:pages})[0].source
 const task={id:'task',title:'Practice',source,status:'todo' as const,minutes:30,urgency:50,category:'personal',deadline:null,earliestDate:null,preferredDays:[],goal:''}
 assert.deepEqual([...recurringTodoTasks([event()],pages,[task])],['task'])
})

test('deleting a recurring mirror preserves a later same-title standalone allocation',()=>{
 const later=event('later',{start:'2037-01-03T16:00:00Z',end:'2037-01-03T17:00:00Z',recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[]})
 const initial=populateTagCalendarItems(state([event(),later]),notes(),now),source=initial.notes[2]
 const result=deleteLinkedChecklistTasks(initial.calendar,structuredClone(DEFAULT_PLANNING),source,{...source,content:''},now)
 assert.equal(result.calendar.events.length,2)
 assert.deepEqual(result.calendar.events.find(event=>event.id==='repeat')!.excludedStarts,['2037-01-01T16:00:00.000Z'])
 assert.equal(result.calendar.events.find(event=>event.id==='later')!.excludedStarts,undefined)
})

test('calendar Delete skips only the selected date for routines and recurring folder children',()=>{
 const parent=event('folder',{eventKind:'folder',checklistLinks:undefined,tagIds:[]}),child=event('child',{folderId:'folder',recurrence:{frequency:'none',interval:1,until:null}})
 for(const id of ['folder','child']){
  const remaining=removeEventOccurrence([parent,child],id,'2037-01-01T16:00:00Z')
  assert.equal(remaining.length,2)
  const slots=expandEvents(remaining,new Date('2037-01-01T15:00:00Z'),new Date('2037-01-02T18:00:00Z')).filter(slot=>slot.event.id==='child')
  assert.deepEqual(slots.map(slot=>slot.start.getTime()),[Date.parse('2037-01-02T16:00:00Z')])
 }
})
