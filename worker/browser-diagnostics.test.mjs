import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnosePrivateBrowser,loginIPv4} from './browser-diagnostics.mjs'
import {EventEmitter} from 'node:events'
test('diagnostic reads authenticated Brightspace and reconnects without returning private content',async()=>{
 let connections=0,closed=0,pageClosed=false
 const page={goto:async(url)=>assert.equal(new URL(url).hostname,'brightspace.nyu.edu'),url:()=> 'https://brightspace.nyu.edu/d2l/home',title:async()=> 'My Home - Brightspace',locator:selector=>selector==='body'?{innerText:async()=> 'My Courses Private student contents'}:{count:async()=>0},close:async()=>{pageClosed=true}}
 const result=await diagnosePrivateBrowser('/test','brightspace',{resolve:async()=>[],probeIPv4:async()=>({status:200}),send:async()=>Response.json({}),initialize:async()=>{},connect:async()=>{connections++;return {contexts:()=>[{newPage:async()=>page}],close:async()=>{closed++}}}})
 assert(result.ok);assert.equal(connections,2);assert.equal(closed,2);assert(pageClosed);assert(!JSON.stringify(result).includes('Private student'))
})
test('failed connection is not reported as signed out; unsupported sources never connect',async()=>{
 const result=await diagnosePrivateBrowser('/test','brightspace',{resolve:async()=>[],probeIPv4:async()=>({status:200}),send:async()=>{throw Error('timeout')},initialize:async()=>{throw Error('CDP unavailable')}})
 assert.equal(result.ok,false);assert.equal(result.checks[0].ok,false);assert.equal(result.needsLogin,undefined)
 await assert.rejects(()=>diagnosePrivateBrowser('/test','unrelated'),/Unsupported/)
})

test('diagnostics stop at the deadline and close a page that arrives late',async()=>{
 let ready,closed=0
 const page={close:async()=>{closed++}}
 const result=await diagnosePrivateBrowser('/test','brightspace',{timeout:10,resolve:async()=>[],probeIPv4:async()=>({status:200}),send:async()=>Response.json({}),initialize:async()=>{},connect:async()=>({contexts:()=>[{newPage:()=>new Promise(resolve=>{ready=resolve})}],close:async()=>{}})})
 assert.equal(result.ok,false);assert.equal(result.failedStep,'new-page')
 ready(page);await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,1)
})

test('a delayed DOMContentLoaded is only accepted after checking authenticated content',async()=>{
 const page={goto:async()=>{throw Error('page.goto: Timeout 30000ms exceeded.')},url:()=> 'https://brightspace.nyu.edu/d2l/home',title:async()=> 'My Home',locator:selector=>selector==='body'?{innerText:async()=> 'My Courses'}:{count:async()=>0},close:async()=>{}}
 const result=await diagnosePrivateBrowser('/test','brightspace',{resolve:async()=>[],probeIPv4:async()=>({status:200}),send:async()=>Response.json({}),initialize:async()=>{},connect:async()=>({contexts:()=>[{newPage:async()=>page}],close:async()=>{}})})
 assert(result.ok);assert(result.checks.some(check=>check.step==='navigation'&&!check.ok))
 assert(result.checks.some(check=>check.step==='authenticated-page-read'&&check.ok))
})

test('login probes test each resolved IPv4 address without changing browser DNS or returning request URLs',async()=>{
 const seen=[]
 const result=await diagnosePrivateBrowser('/test','brightspace',{resolve:async()=>[{family:4,address:'192.0.2.1'},{family:4,address:'192.0.2.2'},{family:6,address:'2001:db8::1'}],probeIPv4:async address=>{seen.push(address);return {error:'TCP_TIMEOUT'}},send:async()=>Response.json({}),initialize:async()=>{throw Error('Stop after network probes')}})
 assert.deepEqual(seen.sort(),['192.0.2.1','192.0.2.2'])
 assert.equal(result.network.filter(row=>row.kind==='ipv4'&&row.error==='TCP_TIMEOUT').length,2)
 assert(!JSON.stringify(result.network).includes('https://'))
})

test('an already resolved address cannot be mislabeled as a DNS timeout',async()=>{
 const request=new EventEmitter();request.destroy=error=>request.emit('error',error)
 const result=await loginIPv4('192.0.2.1',{deadline:5,get:(_url,options)=>{
  options.lookup('shibboleth.nyu.edu',{all:true},(error,addresses)=>{assert.equal(error,null);assert.deepEqual(addresses,[{address:'192.0.2.1',family:4}])})
  return request
 }})
 assert.equal(result.error,'TCP_TIMEOUT')
})
