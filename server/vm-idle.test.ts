import test from 'node:test'
import assert from 'node:assert/strict'
import {handleVmRequest} from './vm.js'
import {shouldRunVm} from './vm-power.js'

test('legacy planner activity cannot renew a VM lease or access VM storage',async()=>{
 for(const activity of [{},{scope:'calendar'},{scope:'files'}]){
  const response=await handleVmRequest(new Request('https://planner.test/api/agent/vm/activity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(activity)}),'/api/agent/vm/activity','idle-test')
  assert.deepEqual(await response.json(),{wakeUntil:null})
 }
})
test('idle accounts stop after their lease expires while queued work still wakes them',()=>{
 const now=new Date('2026-12-08T21:06:00Z')
 const idle={scheduled:false,jobs:[],wakeUntil:'2026-12-08T21:05:00Z'}
 assert.equal(shouldRunVm(idle,now),false)
 assert.equal(shouldRunVm({...idle,jobs:[{kind:'chat',status:'queued'}]},now),true)
 assert.equal(shouldRunVm({...idle,jobs:[{kind:'chat',status:'completed',finished_at:'2026-12-08T20:30:00Z'}]},now),false)
})
