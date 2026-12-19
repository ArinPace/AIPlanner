import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnoseTerminal} from './terminal-diagnostics.mjs'
test('terminal diagnosis uses fixed probes, bounded execution and the workspace sandbox',async()=>{
 const calls=[]
 const result=await diagnoseTerminal({dataDir:'/data',root:'/worker',read:async file=>file==='/proc/self/status'?'Name: private\nNoNewPrivs:\t1\nSeccomp:\t2\n':'1\n',exists:async()=>{},run:async(file,args,options)=>{calls.push({file,args,options});if(file==='/usr/bin/bwrap')throw Object.assign(Error('failed'),{code:1,stderr:'bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted'});return {stdout:'ok'}}})
 assert.equal(result.bubblewrap.ok,false);assert.equal(result.codex.ok,true);assert.equal(calls.length,3)
 assert.deepEqual(calls[2].args.slice(0,2),['sandbox','-c']);assert(!calls[2].args.includes('linux'));assert(calls[2].args.includes('sandbox_mode="workspace-write"'));assert(!JSON.stringify(calls.map(call=>call.args)).includes('danger-full-access'))
 for(const call of calls){assert.equal(call.options.timeout,20000);assert.equal(call.options.cwd,'/data/workspace')}
 assert.deepEqual(result.process,['NoNewPrivs:\t1','Seccomp:\t2'])
})
