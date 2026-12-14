import test from 'node:test'
import assert from 'node:assert/strict'
import {gmailChanges} from './gmail-listener.js'
const cursor={history_id:'100',updated_at:'2026-12-14T12:00:00Z'}
test('initial Gmail listener establishes a checkpoint without replaying the inbox',async()=>{
 const paths:string[]=[];const result=await gmailChanges('token',{...cursor,history_id:null},async input=>{paths.push(String(input));return Response.json({historyId:'200'})})
 assert.equal(result.baseline,true);assert.deepEqual(result.messageIds,[]);assert.equal(paths.length,1);assert(paths[0].endsWith('/profile'))
})
test('history reads all pages and deduplicates only received messages, ignoring labels, drafts, spam and sent mail',async()=>{
 let reads=0;const result=await gmailChanges('token',cursor,async input=>{
  const url=new URL(String(input));assert.equal(url.searchParams.get('startHistoryId'),'100');assert.equal(url.searchParams.get('historyTypes'),'messageAdded');reads++
  return Response.json(reads===1?{historyId:'220',nextPageToken:'next',history:[{messagesAdded:[{message:{id:'in',labelIds:['INBOX']}},{message:{id:'sent',labelIds:['SENT']}},{message:{id:'draft',labelIds:['DRAFT']}},{message:{id:'spam',labelIds:['SPAM']}}],labelsAdded:[{message:{id:'not-new'}}]}]}:{historyId:'230',history:[{messagesAdded:[{message:{id:'in',labelIds:['INBOX']}},{message:{id:'archived',labelIds:[]}},{message:{id:'self',labelIds:['INBOX','SENT']}}]}]})
 })
 assert.equal(reads,2);assert.deepEqual(result,{historyId:'230',messageIds:['in','archived','self']})
})
test('label-only mailbox changes do not start an AI review',async()=>{
 assert.deepEqual(await gmailChanges('token',cursor,async()=>Response.json({historyId:'110',history:[{labelsRemoved:[{message:{id:'old'}}]}]})),{historyId:'110',messageIds:[]})
})
test('expired cursor recovers from last successful checkpoint, retaining messages arriving during recovery without replaying recent IDs',async()=>{
 const paths:string[]=[]
 const result=await gmailChanges('token',{...cursor,updated_at:'2026-12-14T15:00:00Z',checkpoint_at:'2026-12-14T12:00:00Z',recent_ids:['seen']},async input=>{
  const url=new URL(String(input));paths.push(url.pathname)
  if(url.pathname.endsWith('/history'))return Response.json({}, {status:404})
  if(url.pathname.endsWith('/profile'))return Response.json({historyId:'250'})
  assert(url.searchParams.get('q')?.includes('after:'+String(Date.parse(cursor.updated_at)/1000-1)))
  return Response.json({messages:[{id:'new'},{id:'seen'}]})
 })
 assert.equal(result.resynced,true);assert.deepEqual(result.messageIds,['new']);assert.equal(result.historyId,'250');assert.deepEqual(paths.map(path=>path.split('/').at(-1)),['history','profile','messages'])
})
test('incomplete pagination and authorization failures never return a new checkpoint',async()=>{
 await assert.rejects(()=>gmailChanges('token',cursor,async()=>Response.json({historyId:'999',nextPageToken:'more',history:[]})),/pagination is incomplete/)
 await assert.rejects(()=>gmailChanges('token',cursor,async()=>Response.json({}, {status:401})),/authorization/)
})
