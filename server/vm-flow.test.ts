import test from 'node:test'
import assert from 'node:assert/strict'
import {handleVmRequest} from './vm.js'
test('stale Flow VM requests cannot create or reconnect a VM conversation',async()=>{
 const original=globalThis.fetch
 globalThis.fetch=async()=>{throw Error('Flow must not provision or query VM chats')}
 try{await assert.rejects(handleVmRequest(new Request('https://planner.test/api/agent/vm/flow'),'/api/agent/vm/flow','owner'),/ChatGPT website relay/)}finally{globalThis.fetch=original}
})
