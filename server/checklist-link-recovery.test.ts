import test from 'node:test'
import assert from 'node:assert/strict'
import {restoreLinkedChecklistItem} from './checklist-link-recovery.js'
const id='11111111-1111-4111-8111-111111111111',base={id:'work',name:'Work',folderId:null,format:'note' as const,content:'- [ ] Existing task',updatedAt:'2026-12-18T00:00:00Z'}
test('restores only exact historically linked ID and preserves existing rows',()=>{
 const history={...base,content:`- [x] [urgency:85] [item:${id}] Original assignment`}
 const restored=restoreLinkedChecklistItem(base,history,id)!
 assert(restored.content.startsWith(base.content));assert(restored.content.includes(history.content))
 assert.equal(restoreLinkedChecklistItem(base,history,'22222222-2222-4222-8222-222222222222'),null)
 assert.equal(restoreLinkedChecklistItem(base,{...history,content:history.content+'\n'+history.content},id),null)
 assert.equal(restoreLinkedChecklistItem(restored,history,id),null)
})
