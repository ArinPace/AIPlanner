import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcileChecklistTagPages} from './checklist-tag-pages.js'
import {CHECKLIST_PAGE_TAG,checklistTagId,checklistBindingTags} from '../src/lib/checklistPages.js'
import {DEFAULT_PLANNING} from '../src/lib/planning.js'
import type {PlannerTextFile} from '../src/lib/files.js'
import type {StoredState} from '../src/types.js'
const todoTag={id:'11111111-1111-4111-8111-111111111111',name:'To-do',color:'#d50000'},quizTag={id:'22222222-2222-4222-8222-222222222222',name:'Quizzes/Tests',color:'#F59E0B'}
const notes:PlannerTextFile[]=[{id:'todo',name:'To do',systemRole:'todo',folderId:null,format:'note',content:'- [ ] Existing task',tags:[],updatedAt:'2026-12-24T12:00:00Z'},{id:'work',name:'Work',systemRole:'work',folderId:null,format:'note',content:'- [x] Existing assignment',tags:[],updatedAt:'2026-12-24T12:00:00Z'}]
const calendar:StoredState={events:[],tags:[todoTag,quizTag],hiddenTagIds:[]}
test('imports every tag as one page, reuses To-do for Tasks, creates Work tag and preserves all task content',()=>{
 const result=reconcileChecklistTagPages(calendar,structuredClone(DEFAULT_PLANNING),notes,['To do','Work'])
 assert.equal(result.calendar.tags.length,3);assert.equal(result.notes.length,3)
 assert.equal(checklistTagId(result.notes.find(note=>note.id==='todo')!),todoTag.id)
 assert.equal(result.notes.find(note=>note.id==='todo')!.content,notes[0].content);assert.equal(result.notes.find(note=>note.id==='work')!.content,notes[1].content)
 const quizzes=result.notes.find(note=>checklistTagId(note)===quizTag.id)!
 assert.equal(quizzes.content,'');assert(!quizzes.name.includes('/'));assert.equal(quizzes.color,quizTag.color)
 assert(quizzes.tags!.includes(CHECKLIST_PAGE_TAG));assert.equal(new Set(result.notes.map(checklistTagId)).size,3)
 const again=reconcileChecklistTagPages(result.calendar,result.planning,result.notes,result.notes.map(note=>note.name))
 assert.deepEqual(again.calendar,result.calendar);assert.deepEqual(again.notes,result.notes,'repeated imports do not duplicate or rewrite pages')
})
test('recolor follows tag and an externally deleted custom tag deletes its page rather than resurrecting the tag',()=>{
 const result=reconcileChecklistTagPages(calendar,structuredClone(DEFAULT_PLANNING),notes,['To do','Work'])
 const changed={...result.calendar,tags:result.calendar.tags.map(tag=>tag.id===quizTag.id?{...tag,color:'#123456'}:tag)}
 const recolored=reconcileChecklistTagPages(changed,result.planning,result.notes,result.notes.map(note=>note.name));assert.equal(recolored.notes.find(note=>checklistTagId(note)===quizTag.id)!.color,'#123456')
 const removed=reconcileChecklistTagPages({...recolored.calendar,tags:recolored.calendar.tags.filter(tag=>tag.id!==quizTag.id)},recolored.planning,recolored.notes,recolored.notes.map(note=>note.name))
 assert.equal(removed.removed.length,1);assert(!removed.calendar.tags.some(tag=>tag.id===quizTag.id));assert(!removed.notes.some(note=>checklistTagId(note)===quizTag.id))
})
test('new and existing calendar task links inherit their page tag and saved hashtags preserve bindings',()=>{
 const result=reconcileChecklistTagPages({...calendar,events:[{id:'event',title:'Existing',start:'2037-01-01T13:00:00Z',end:'2037-01-01T14:00:00Z',allDay:false,description:'',tagIds:[quizTag.id],recurrence:{frequency:'none',interval:1,until:null},checklistLinks:[{noteId:'todo',itemId:'item'}]}]},structuredClone(DEFAULT_PLANNING),notes,['To do','Work'])
 assert.deepEqual(result.calendar.events[0].tagIds,[quizTag.id,todoTag.id]);assert.equal(result.calendar.events[0].start,'2037-01-01T13:00:00Z')
 const custom=result.notes.find(note=>note.tags?.includes(CHECKLIST_PAGE_TAG))!
 assert.deepEqual(checklistBindingTags(custom),[CHECKLIST_PAGE_TAG,'tag:'+quizTag.id])
})
