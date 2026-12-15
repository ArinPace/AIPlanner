import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeNote} from './mergeNote'
import type {PlannerTextFile} from './files'
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003'
const row=(id:string,text:string,checked=false,urgency=50)=>`- [${checked?'x':' '}] [urgency:${urgency}] [item:${id}] ${text}`
const note=(content:string):PlannerTextFile=>({id:'note',name:'Work',format:'note',folderId:null,content,updatedAt:'2026-12-15T10:00:00Z'})
test('checkbox, urgency and task descriptions reconcile independently by stable item ID',()=>{
 const base=note([row(a,'Original'),row(b,'Other')].join('\n')),local=note([row(a,'Original',true),row(b,'Other')].join('\n')),remote=note([row(a,'Updated description',false,85),row(b,'Agent changed another task'),row(c,'New task')].join('\n'))
 const merged=mergeNote(base,local,remote)
 assert.equal(merged.conflicts,0);assert(merged.item.content.includes(row(a,'Updated description',true,85)));assert(merged.item.content.includes('Agent changed another task'));assert(merged.item.content.includes('New task'))
})
test('different tasks edited concurrently preserve both edits, including additions and deletions',()=>{
 const base=note([row(a,'A'),row(b,'B')].join('\n')),local=note(row(b,'Local B')),remote=note([row(a,'A'),row(b,'B'),row(c,'Remote C')].join('\n'))
 const merged=mergeNote(base,local,remote)
 assert.equal(merged.conflicts,0);assert(!merged.item.content.includes(a));assert(merged.item.content.includes('Local B'));assert(merged.item.content.includes('Remote C'))
})
test('same-field collisions explicitly report a conflict and keep the user edit for the current version',()=>{
 const merged=mergeNote(note(row(a,'Original')),note(row(a,'User wording')),note(row(a,'Agent wording')))
 assert.equal(merged.conflicts,1);assert(merged.item.content.includes('User wording'))
})
test('independent plain-note edits merge and incompatible rich text is discarded',()=>{
 const base=note('one\ntwo\nthree'),local={...note('local\ntwo\nthree'),richText:'local-rich',richTextSource:'local\ntwo\nthree'},remote={...note('one\ntwo\nremote'),richText:'remote-rich'}
 const merged=mergeNote(base,local,remote)
 assert.equal(merged.item.content,'local\ntwo\nremote');assert.equal(merged.conflicts,0);assert.equal(merged.item.richText,undefined)
})
test('metadata edits and remote content survive together; unchanged rich text stays intact',()=>{
 const base=note('Original'),local={...base,name:'Renamed'},remote={...note('Remote content'),richText:'remote-rich',richTextSource:'Remote content'}
 const merged=mergeNote(base,local,remote)
 assert.equal(merged.item.name,'Renamed');assert.equal(merged.item.content,'Remote content');assert.equal(merged.item.richText,'remote-rich')
})
test('insertion beside a replacement does not delete either edit',()=>{
 const merged=mergeNote(note('a\nb\nc'),note('a\ninsert\nb\nc'),note('a\nreplace\nc'))
 assert.equal(merged.item.content,'a\ninsert\nreplace\nc');assert.equal(merged.conflicts,0)
})
test('typing during an in-flight save rebases onto the saved version without deleting new agent tasks',()=>{
 const submitted=note(row(a,'Submitted')),typing=note(row(a,'Submitted and continued typing')),saved=note([row(a,'Submitted'),row(b,'Agent addition')].join('\n'))
 const merged=mergeNote(submitted,typing,saved)
 assert.equal(merged.conflicts,0);assert(merged.item.content.includes('continued typing'));assert(merged.item.content.includes('Agent addition'))
})
test('a formatting-only user edit is not silently discarded when remote text also changes',()=>{
 const base={...note('Original'),richText:'old formatting'},local={...base,richText:'user formatting',richTextSource:'Original'},remote=note('Agent changed text')
 const merged=mergeNote(base,local,remote)
 assert.equal(merged.conflicts,1);assert.equal(merged.item.content,'Original');assert.equal(merged.item.richText,'user formatting')
})
