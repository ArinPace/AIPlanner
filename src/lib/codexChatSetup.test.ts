import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareCodexChat} from './codexChatSetup.js'
const url='https://chatgpt.com/c/11111111-1111-4111-8111-111111111111'
test('setup is the first message and its URL is bound before completion',async()=>{
 const calls:Record<string,unknown>[]=[],events:string[]=[]
 const statuses=[{phase:'running',url},{phase:'completed',url}]
 const result=await prepareCodexChat({account:'owner',chatId:'chat',title:'Main Chat',pending:null,active:()=>true,pause:async()=>{},request:async message=>{calls.push(message);return message.action==='chatGPTRelaySend'?{}:statuses.shift()!},savePending:value=>events.push(value?'pending':'clear'),bind:async value=>{assert.equal(value,url);events.push('bound')}})
 assert.equal(result,url);assert.equal(calls.filter(c=>c.action==='chatGPTRelaySend').length,1);assert.equal(calls[0].title,'Main Chat');assert.equal(calls[0].text,'Main Chat');assert.equal(calls[0].mode,'chatgpt');assert.equal(calls[0].direct,true);assert.deepEqual(events,['pending','pending','bound','clear'])
})
test('saved chats are reopened without a setup send',async()=>{
 assert.equal(await prepareCodexChat({account:'owner',chatId:'chat',title:'Main Chat',url,pending:null,active:()=>true,request:async()=>{throw Error('must not send')},savePending:()=>{},bind:async()=>{}}),url)
})
test('interrupted setup resumes its receipt without creating another chat',async()=>{
 const calls:string[]=[]
 assert.equal(await prepareCodexChat({account:'owner',chatId:'chat',title:'Main Chat',pending:{turnId:'existing',url},active:()=>true,request:async message=>{calls.push(String(message.action));return {phase:'completed',url}},savePending:()=>{},bind:async()=>{}}),url)
 assert.deepEqual(calls,['chatGPTRelayResume'])
})
