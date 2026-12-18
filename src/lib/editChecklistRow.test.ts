import test from 'node:test'
import assert from 'node:assert/strict'
import {editChecklistRow} from './editChecklistRow'
test('Combined edits preserve checkbox, stable links, other rows and rich checklist attributes',()=>{
 const id='11111111-1111-4111-8111-111111111111',content=`- [x] [urgency:20] [item:${id}] Original\n- [ ] Keep this`
 const doc={type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true,checklistId:id,urgency:20},content:[{type:'paragraph',content:[{type:'text',text:'Original'}]}]},{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph',content:[{type:'text',text:'Keep this'}]}]}]}]}
 const note={id:'todo',name:'Tasks',folderId:null,format:'note' as const,content,richTextSource:content,richText:JSON.stringify(doc),updatedAt:'2026-12-18T00:00:00Z'}
 const next=editChecklistRow(note,0,'Revised',72)
 assert.equal(next.content,`- [x] [urgency:72] [item:${id}] Revised\n- [ ] Keep this`)
 const saved=JSON.parse(next.richText!).content[0].content
 assert.deepEqual(saved[0].attrs,{checked:true,checklistId:id,urgency:72})
 assert.deepEqual(saved[1],doc.content[0].content[1]);assert.equal(next.richTextSource,next.content)
})
