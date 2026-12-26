import test from 'node:test'
import assert from 'node:assert/strict'
import {populateTagCalendarItems} from './tag-calendar-items.js'
import {reconcileChecklistTagPages} from './checklist-tag-pages.js'
import {applyChecklistChanges,completeChecklistBlocks} from './event-checklist.js'
import {deleteLinkedChecklistTasks} from './checklist-pages.js'
import {todoChecklist} from './todo-completion.js'
import {checklistItems} from '../src/lib/checklistItems.js'
import {checklistSchedule} from '../src/lib/checklistSchedule.js'
import {CHECKLIST_PAGE_TAG} from '../src/lib/checklistPages.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import type {CalendarEvent,StoredState} from '../src/types.js'
import type {PlannerTextFile} from '../src/lib/files.js'

const now='2037-01-01T15:00:00Z'
const tag={id:'11111111-1111-4111-8111-111111111111',name:'Studying',color:'#123456'}
const other={id:'22222222-2222-4222-8222-222222222222',name:'Events',color:'#654321'}
const note=(id='page',tagId=tag.id):PlannerTextFile=>({id,name:'Studying',folderId:null,format:'note',tags:[CHECKLIST_PAGE_TAG,'tag:'+tagId],content:'',updatedAt:now})
const event=(id:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({id,title:'Practice',description:'',allDay:false,start:'2037-01-01T16:00:00Z',end:'2037-01-01T17:00:00Z',tagIds:[tag.id],recurrence:{frequency:'none',interval:1,until:null},...extra})
const state=(events:CalendarEvent[]):StoredState=>({events,tags:[tag,other],hiddenTagIds:[]})

test('calendar tags populate once per title and tag, preserve defaults, and synchronize idempotently',()=>{
 const calendar=state([event('first'),event('duplicate',{title:'  PRACTICE  ',start:'2037-01-02T16:00:00Z',end:'2037-01-02T17:00:00Z'}),event('shared',{title:'Meeting',tagIds:[tag.id,other.id]}),event('past',{title:'Past lecture',start:'2036-12-01T16:00:00Z',end:'2036-12-01T17:00:00Z'}),event('folder',{eventKind:'folder',title:'Container'})])
 const todo:PlannerTextFile={id:'todo',systemRole:'todo',name:'Tasks',format:'note',folderId:null,content:'- [ ] Practice',tags:[],updatedAt:now}
 const result=populateTagCalendarItems(calendar,[todo,note(),note('second',other.id)],now)
 assert.deepEqual(result.notes[0],todo,'Tasks is preserved even when it contains the same title')
 assert.deepEqual(checklistItems(result.notes[1].content).map(row=>row.label).sort(),['Meeting','Practice'])
 assert.deepEqual(checklistItems(result.notes[2].content).map(row=>row.label),['Meeting'])
 const practice=result.notes[1].calendarItems!.find(row=>row.eventIds.includes('first'))!
 assert.deepEqual(practice.eventIds,['duplicate','first']);assert.equal(practice.occurrenceStart,'2037-01-01T16:00:00.000Z')
 assert.equal(result.calendar.events.length,calendar.events.length,'No duplicate events are created')
 assert.equal(todoChecklist({folders:[],files:result.notes}).length,1,'Generated calendar mirrors do not become new planning obligations')
 assert.deepEqual(result.calendar.events.map(row=>[row.id,row.start,row.end]),calendar.events.map(row=>[row.id,row.start,row.end]))
 assert.deepEqual(populateTagCalendarItems(result.calendar,result.notes,now),result)
})

test('recurring rows use the nearest occurrence, respect excluded dates and inherited folder repeats',()=>{
 const repeated=event('repeat',{title:'Daily practice',start:'2036-12-30T16:00:00Z',end:'2036-12-30T17:00:00Z',recurrence:{frequency:'daily',interval:1,until:null},excludedStarts:['2037-01-01T16:00:00Z']})
 const parent=event('parent',{eventKind:'folder',tagIds:[],start:'2036-12-30T18:00:00Z',end:'2036-12-30T19:00:00Z',recurrence:{frequency:'daily',interval:1,until:null}})
 const child=event('child',{title:'Inside recurring folder',folderId:parent.id,start:parent.start,end:parent.end})
 const result=populateTagCalendarItems(state([repeated,parent,child]),[note()],now)
 assert.equal(checklistItems(result.notes[0].content).length,2)
 const entries=result.notes[0].calendarItems!
 assert.equal(entries.find(row=>row.eventIds.includes('repeat'))!.occurrenceStart,'2037-01-02T16:00:00.000Z')
 assert.equal(entries.find(row=>row.eventIds.includes('child'))!.occurrenceStart,'2037-01-01T18:00:00.000Z')
 const labels=checklistSchedule(result.calendar.events,'page',new Date(now),{calendarMirror:true})
 const daily=entries.find(row=>row.eventIds.includes('repeat'))!
 assert.equal(labels[daily.itemId].minutes,60,'Duration is one occurrence, not a year of repeated work')
 assert.match(labels[daily.itemId].text,/11:00 AM/)
})

test('manual prose and rich formatting survive imports; matching manual rows are reused and duplicate rows merged',()=>{
 const page={...note(),content:'Keep this paragraph\n- [ ] Practice\n- [ ] practice\n- [ ] Manual item',richTextSource:'Keep this paragraph\n- [ ] Practice\n- [ ] practice\n- [ ] Manual item',richText:JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Keep this paragraph',marks:[{type:'bold'}]}]},{type:'taskList',content:['Practice','practice','Manual item'].map(text=>({type:'taskItem',attrs:{checked:false},content:[{type:'paragraph',content:[{type:'text',text}]}]}))}]})}
 const result=populateTagCalendarItems(state([event('first'),event('new',{title:'New event'})]),[page],now)
 const rows=checklistItems(result.notes[0].content)
 assert.deepEqual(rows.map(row=>row.label),['Practice','Manual item','New event'])
 assert(rows[0].id);assert.equal(result.notes[0].calendarItems![0].generated,false)
 const rich=JSON.parse(result.notes[0].richText!)
 assert.equal(rich.content[0].content[0].marks[0].type,'bold')
 assert.equal(rich.content[1].content.length,2)
 assert.deepEqual(populateTagCalendarItems(result.calendar,result.notes,now),result)
})

test('retagged and deleted events remove generated rows without resurrecting tags or removing manual text',()=>{
 const initial=populateTagCalendarItems(state([event('first')]),[{...note(),content:'Manual prose'}],now)
 const retagged={...initial.calendar,events:initial.calendar.events.map(row=>({...row,tagIds:[other.id]}))}
 const result=reconcileChecklistTagPages(retagged,structuredClone(DEFAULT_PLANNING),initial.notes,initial.notes.map(row=>row.name),now)
 assert.equal(result.notes.find(row=>row.id==='page')!.content,'Manual prose')
 assert(!result.calendar.events[0].tagIds.includes(tag.id),'An old mirror cannot re-add a removed tag')
 assert.equal(result.calendar.events.length,1)
 const gone=populateTagCalendarItems({...initial.calendar,events:[]},initial.notes,now)
 assert.equal(gone.notes[0].content,'Manual prose')
})

test('recurring mirror checkboxes complete only their displayed occurrence and work both directions',()=>{
 const calendar=state([event('repeat',{title:'Daily practice',start:'2036-12-30T16:00:00Z',end:'2036-12-30T17:00:00Z',recurrence:{frequency:'daily',interval:1,until:null}})])
 const initial=populateTagCalendarItems(calendar,[note()],now),entry=initial.notes[0].calendarItems![0]
 const checked={...initial.notes[0],content:initial.notes[0].content.replace('- [ ]','- [x]')}
 const result=applyChecklistChanges(initial.calendar,[checked],[{noteId:'page',itemId:entry.itemId,checked:true}],now)
 assert.deepEqual(result.calendar.events[0].completedStarts?.map(Date.parse),[Date.parse(entry.occurrenceStart)])
 const synced=populateTagCalendarItems(result.calendar,[checked],now)
 assert(checklistItems(synced.notes[0].content)[0].checked)
 const tomorrow=populateTagCalendarItems(result.calendar,synced.notes,'2037-01-02T15:00:00Z')
 assert.equal(tomorrow.notes[0].calendarItems![0].itemId,entry.itemId)
 assert.equal(checklistItems(tomorrow.notes[0].content)[0].checked,false)
 const fromCalendar=completeChecklistBlocks(initial.calendar,initial.notes,{revision:1,eventId:'repeat',occurrenceStart:entry.occurrenceStart,checked:true},now)
 assert(checklistItems(fromCalendar.notes[0].content)[0].checked)
 const reopened=completeChecklistBlocks(fromCalendar.calendar,fromCalendar.notes,{revision:1,eventId:'repeat',occurrenceStart:entry.occurrenceStart,checked:false},now)
 assert.equal(checklistItems(reopened.notes[0].content)[0].checked,false)
})

test('calendar mirrors do not shield an event when its source task is deleted',()=>{
 const id='33333333-3333-4333-8333-333333333333'
 const todo:PlannerTextFile={id:'todo',name:'Tasks',folderId:null,format:'note',systemRole:'todo',content:`- [ ] [item:${id}] Practice`,updatedAt:now}
 const initial=populateTagCalendarItems(state([event('first',{checklistLinks:[{noteId:'todo',itemId:id}]})]),[todo,note()],now)
 const deleted=deleteLinkedChecklistTasks(initial.calendar,structuredClone(DEFAULT_PLANNING),todo,{...todo,content:''})
 assert.equal(deleted.calendar.events.length,0)
})

test('historical allocations stay out of tag pages while upcoming allocations retain their links',()=>{
 const calendar=state([event('old',{title:'Practice',start:'2010-01-01T16:00:00Z',end:'2010-01-01T17:00:00Z'}),event('next'),event('historical',{title:'Old exam',start:'2011-01-01T16:00:00Z',end:'2011-01-01T17:00:00Z'})])
 const result=populateTagCalendarItems(calendar,[note()],now),entry=result.notes[0].calendarItems!.find(row=>row.eventIds.includes('next'))!
 assert.equal(result.calendar.events.find(row=>row.id==='old')!.checklistLinks?.length||0,0)
 const checked={...result.notes[0],content:result.notes[0].content.split('\n').map(line=>line.includes(entry.itemId)?line.replace('- [ ]','- [x]'):line).join('\n')}
 const completed=applyChecklistChanges(result.calendar,[checked],[{noteId:'page',itemId:entry.itemId,checked:true}],now)
 assert.equal(completed.calendar.events.find(row=>row.id==='old')!.completedStarts?.length||0,0)
 assert.equal(completed.calendar.events.find(row=>row.id==='next')!.completedStarts?.length,1)
 assert.equal(result.notes[0].calendarItems!.some(row=>row.eventIds.includes('historical')),false)
 assert.equal(result.notes[0].content.includes('Old exam'),false)
})

test('yearly events beyond ninety days have their next date and time assigned',()=>{
 const repeated=event('annual',{start:'2036-12-31T16:00:00Z',end:'2036-12-31T17:00:00Z',recurrence:{frequency:'yearly',interval:1,until:null}})
 const result=populateTagCalendarItems(state([repeated]),[note()],now),entry=result.notes[0].calendarItems![0]
 assert.equal(Date.parse(entry.occurrenceStart),Date.parse('2037-12-31T16:00:00Z'))
 const labels=checklistSchedule(result.calendar.events,'page',new Date(now),{calendarMirror:true,occurrences:result.notes[0].calendarItems})
 assert.equal(labels[entry.itemId].timestamp,Date.parse(entry.occurrenceStart));assert.match(labels[entry.itemId].text,/11:00 AM/)
})

test('deleting a collapsed calendar task removes its represented allocations without deleting unrelated events',()=>{
 const result=populateTagCalendarItems(state([event('first'),event('duplicate',{start:'2037-01-02T16:00:00Z',end:'2037-01-02T17:00:00Z'}),event('unrelated',{title:'Keep'})]),[note()],now)
 const entry=result.notes[0].calendarItems!.find(row=>row.eventIds.includes('first'))!
 const updated={...result.notes[0],content:result.notes[0].content.split('\n').filter(line=>!line.includes(entry.itemId)).join('\n')}
 const deleted=deleteLinkedChecklistTasks(result.calendar,structuredClone(DEFAULT_PLANNING),result.notes[0],updated)
 assert.deepEqual(deleted.calendar.events.map(row=>row.id),['unrelated'])
})

test('an expired recurring series does not populate a current tag page',()=>{
 const repeated=event('expired',{start:'2010-01-01T16:00:00Z',end:'2010-01-01T17:00:00Z',recurrence:{frequency:'daily',interval:1,until:'2010-01-03'}})
 const result=populateTagCalendarItems(state([repeated]),[note()],now)
 assert.equal(result.notes[0].calendarItems?.length||0,0)
 assert.equal(result.notes[0].content,'')
})

test('renaming one member of a collapsed group keeps distinct row IDs and preserves unrelated manual rows',()=>{
 const initial=populateTagCalendarItems(state([event('first'),event('duplicate',{start:'2037-01-02T16:00:00Z',end:'2037-01-02T17:00:00Z'})]),[note()],now)
 const original=initial.notes[0].calendarItems![0].itemId
 const changed={...initial.calendar,events:initial.calendar.events.map(row=>row.id==='first'?{...row,title:'Renamed practice'}:row)}
 const result=populateTagCalendarItems(changed,initial.notes,now)
 const ids=result.notes[0].calendarItems!.map(row=>row.itemId)
 assert.equal(new Set(ids).size,2)
 assert.equal(result.notes[0].calendarItems!.find(row=>row.eventIds.includes('duplicate'))!.itemId,original)
 const manual=populateTagCalendarItems(state([event('first')]),[{...note(),content:'- [ ] Practice'}],now)
 const renamed=populateTagCalendarItems({...manual.calendar,events:manual.calendar.events.map(row=>({...row,title:'Renamed practice'}))},manual.notes,now)
 assert.equal(new Set(checklistItems(renamed.notes[0].content).map(row=>row.id)).size,2)
 assert(renamed.notes[0].content.includes('Practice'))
})

test('JSONB object-key reordering does not rewrite pages or links on subsequent syncs',()=>{
 const initial=populateTagCalendarItems(state([event('first')]),[note()],now)
 const roundTrip=JSON.parse(JSON.stringify(initial,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).reverse().map(key=>[key,item[key]])):item))
 const again=populateTagCalendarItems(roundTrip.calendar,roundTrip.notes,'2037-01-01T15:01:00Z')
 assert.deepEqual(again.notes,roundTrip.notes)
 assert.deepEqual(again.calendar,roundTrip.calendar)
 assert.equal(again.notes[0].updatedAt,now)
})

test('editor ordering and Markdown escaping do not create a save-sync feedback loop',()=>{
 const initial=populateTagCalendarItems(state([event('first',{title:'Read [notes] *today*'}),event('second',{title:'#Reminder',urgency:99})]),[note()],now)
 const edited={...initial.notes[0],content:initial.notes[0].content.split('\n').reverse().map(line=>line.replace(' #Reminder',' \\#Reminder')).join('\n')}
 const result=populateTagCalendarItems(initial.calendar,[edited],'2037-01-01T15:01:00Z')
 assert.deepEqual(result.notes[0],edited)
})

test('refresh removes old imported rows and mirror links without deleting calendar history',()=>{
 const past=event('past',{title:'Past exam',start:'2036-12-01T16:00:00Z',end:'2036-12-01T17:00:00Z'})
 const initial=populateTagCalendarItems(state([past,event('future')]),[note()],'2036-11-30T15:00:00Z')
 assert.equal(initial.notes[0].calendarItems?.length,2)
 const refreshed=populateTagCalendarItems(initial.calendar,initial.notes,now)
 assert.deepEqual(checklistItems(refreshed.notes[0].content).map(row=>row.label),['Practice'])
 assert.equal(refreshed.calendar.events.length,2)
 assert.equal(refreshed.calendar.events.find(event=>event.id==='past')!.checklistLinks?.length,0)
 assert.deepEqual(populateTagCalendarItems(refreshed.calendar,refreshed.notes,now),refreshed)
})
