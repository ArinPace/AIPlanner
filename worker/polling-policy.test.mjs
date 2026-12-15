import test from 'node:test'
import assert from 'node:assert/strict'
import {cachedWorkerConfig} from './polling-policy.mjs'
test('idle claims share one settings read per minute and expired settings refresh',async()=>{
 let clock=0,calls=0
 const read=cachedWorkerConfig(async()=>({version:++calls}),{now:()=>clock})
 assert.deepEqual(await Promise.all([read(),read()]),[{version:1},{version:1}])
 for(clock=15000;clock<60000;clock+=15000)assert.equal((await read()).version,1)
 assert.equal((await read()).version,2)
})
test('failed refresh is retried and does not extend stale settings',async()=>{
 let clock=0,calls=0
 const read=cachedWorkerConfig(async()=>{if(++calls===2)throw Error('offline');return {version:calls}},{now:()=>clock})
 await read();clock=60000
 await assert.rejects(read(),/offline/)
 assert.equal((await read()).version,3)
})
