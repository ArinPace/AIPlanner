import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {taskListReviewSource,workspaceReviewEvents,authorizeReviewTick} from './review-triggers.js'
const note={id:'todo',name:'To do',format:'note' as const,systemRole:'todo' as const,folderId:null,content:'- [ ] Task',updatedAt:'2026-12-14T00:00:00Z'}
test('only eligible task/Work content changes request review',()=>{
 assert.equal(taskListReviewSource(note,{...note,content:'- [x] Task'}),null)
 assert.equal(taskListReviewSource({...note,systemRole:'work'},{...note,systemRole:'work',content:'- [ ] Updated'}),'work')
 assert.equal(taskListReviewSource(note,{...note,updatedAt:'2026-12-15T00:00:00Z'}),null)
 assert.equal(taskListReviewSource({...note,name:'Other',systemRole:undefined},{...note,name:'Other',systemRole:undefined,content:'Updated'}),null)
 assert.deepEqual(workspaceReviewEvents({folders:[],files:[note]},{folders:[],files:[{...note,content:'- [ ] [urgency:99] Task'}]}),[{source:'task',noteId:'todo'}])
})
test('review tick accepts only the scheduler secret or a fresh signed timestamp',()=>{
 const previous=process.env.CRON_SECRET;process.env.CRON_SECRET='secret'
 try{
  assert.throws(()=>authorizeReviewTick(new Request('https://test/api/agent/review-triggers/tick')),/Unauthorized/)
  assert.doesNotThrow(()=>authorizeReviewTick(new Request('https://test',{headers:{Authorization:'Bearer secret'}})))
  const stamp=String(Date.now()),signature=createHmac('sha256','secret').update(stamp).digest('hex')
  assert.doesNotThrow(()=>authorizeReviewTick(new Request('https://test',{headers:{'x-planner-timestamp':stamp,'x-planner-signature':signature}})))
  assert.throws(()=>authorizeReviewTick(new Request('https://test',{headers:{'x-planner-timestamp':'0','x-planner-signature':signature}})),/Unauthorized/)
 }finally{if(previous===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=previous}
})

test('unfinished new task rows do not use agent runs until Enter submits them',()=>{
 const existing={type:'taskItem',attrs:{entryDraft:false},content:[{type:'paragraph',content:[{type:'text',text:'Task'}]}]}
 const content='- [ ] Task\n- [ ] Still typing',draft={...note,content,richTextSource:content,richText:JSON.stringify({type:'doc',content:[{type:'taskList',content:[existing,{...existing,attrs:{entryDraft:true}}]}]})}
 assert.equal(taskListReviewSource(note,draft),null)
 const submitted={...draft,richText:draft.richText.replace('"entryDraft":true','"entryDraft":false')}
 assert.equal(taskListReviewSource(draft,submitted),null)
})

test('only changed Tasks above 85 trigger; formatting and sorting do not',()=>{
 const urgent={...note,content:'- [ ] [urgency:90] Important\n- [ ] [urgency:40] Later'}
 assert.equal(taskListReviewSource(urgent,{...urgent,content:urgent.content.replace('Later','Edited later')}),null)
 assert.equal(taskListReviewSource(urgent,{...urgent,content:urgent.content.replace('Important','Updated important')}),'task')
 assert.equal(taskListReviewSource(note,{...note,content:'- [ ] [urgency:85] New'}),null)
 assert.equal(taskListReviewSource(note,{...note,content:'- [ ] [urgency:86] New'}),'task')
 assert.equal(taskListReviewSource(urgent,{...urgent,content:urgent.content.split('\n').reverse().join('\n')}),null)
 assert.equal(taskListReviewSource(urgent,{...urgent,content:urgent.content.replace('Important','**Important**')}),null)
 const work={...urgent,systemRole:'work' as const}
 assert.equal(taskListReviewSource(work,{...work,content:work.content.replace('Later','Work change')}),'work')
})
