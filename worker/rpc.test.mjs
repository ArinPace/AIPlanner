import {test} from 'node:test'
import assert from 'node:assert/strict'
import {CodexRpc} from './rpc.mjs'
test('requests fail immediately after runtime exit',async()=>{
 const rpc=new CodexRpc(process.execPath,['-e','process.exit(0)'],{})
 await assert.rejects(rpc.request('initialize'),/runtime stopped/)
 await assert.rejects(rpc.request('model/list'),/runtime stopped/)
 assert.equal(rpc.pending.size,0)
})
test('timeout identifies the stalled operation without request data',async()=>{
 const rpc=new CodexRpc(process.execPath,['-e','process.stdin.resume()'],{})
 try {await assert.rejects(rpc.request('model/list',{secret:'never-print'},25),error=>error.message==='The agent runtime did not respond in time (model/list).');assert.equal(rpc.pending.size,0)}finally{rpc.close()}
})
