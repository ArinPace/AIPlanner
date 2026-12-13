import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {quickTunnelOrigin} from './quick-tunnel.mjs'
const process=()=>Object.assign(new EventEmitter(),{stderr:new EventEmitter(),exitCode:null})
test('tunnel hostname can span chunks; completion removes listeners',async()=>{
 const child=process(),result=quickTunnelOrigin(child)
 child.stderr.emit('data','token=private https://hello-world.trycloud');child.stderr.emit('data','flare.com | connected')
 assert.equal(await result,'https://hello-world.trycloudflare.com');assert.equal(child.listenerCount('exit'),0);assert.equal(child.stderr.listenerCount('data'),0)
})
test('exited and failed tunnels fail immediately; missing hostname has a bounded timeout',async()=>{
 for(const event of ['exit','error']){const child=process(),result=quickTunnelOrigin(child);child.emit(event,new Error('private log'));await assert.rejects(result,/secure sign-in browser/);assert.equal(child.stderr.listenerCount('data'),0)}
 const child=process();await assert.rejects(quickTunnelOrigin(child,{timeout:10}),/timed out/);assert.equal(child.listenerCount('exit'),0)
})
test('provider failures report a safe category without leaking logs',async()=>{
 const child=process(),result=quickTunnelOrigin(child);child.stderr.emit('data','private-token HTTP 429 Too Many Requests');child.emit('exit',1)
 await assert.rejects(result,error=>/rate-limiting/.test(error.message)&&!error.message.includes('private-token'))
})
