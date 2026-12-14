import test from 'node:test'
import assert from 'node:assert/strict'
import {workerHeartbeatPatch} from './vm-heartbeat.js'
test('unchanged worker polls skip writes while heartbeat and changed capabilities remain timely',()=>{
 const now=Date.parse('2026-12-14T20:00:00Z'),caps={signedIn:true,modelCatalog:[{id:'a'}]}
 const host={heartbeat_at:new Date(now-5000).toISOString(),capabilities:{modelCatalog:[{id:'a'}],signedIn:true}}
 assert.equal(workerHeartbeatPatch(host,caps,now),null)
 assert.deepEqual(workerHeartbeatPatch({...host,heartbeat_at:new Date(now-15000).toISOString()},caps,now),{heartbeat_at:new Date(now).toISOString()})
 assert.deepEqual(workerHeartbeatPatch(host,{...caps,signedIn:false},now),{heartbeat_at:new Date(now).toISOString(),capabilities:{...caps,signedIn:false}})
 assert(workerHeartbeatPatch({capabilities:caps},caps,now))
})
