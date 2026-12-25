import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {inspectAlbertPage} from './albert-inspect.mjs'
import {availability,checkAlbertWatch} from './albert-monitor.mjs'
const config={steps:[],rowSelector:'#course',statusSelector:'.status',identityText:'Class 12345',openValues:['Open','Available'],closedValues:['Closed','Waitlist','Wait List','Full']}
test('only exact unambiguous availability states count as open',()=>{
 assert.equal(availability(' Open ',config),'open');assert.equal(availability('Wait List',config),'closed')
 for(const text of ['not open','Open seats: 0','Loading','login','Open Closed',''])assert.equal(availability(text,config),'unknown')
 assert.equal(availability('Open',{...config,closedValues:['Open']}),'unknown')
 assert.equal(availability('Wait List (9)',config),'closed')
 assert.equal(availability('Wait List (0)',config),'closed')
 for(const text of ['Open (9)','Wait List (-1)','Wait List (9) Open','Wait List (unknown)'])assert.equal(availability(text,config),'unknown')
})
test('Albert checks read the verified class, reject enrollment and never infer from missing identity',async()=>{
 const browser=await chromium.launch({executablePath:process.env.PLANNER_TEST_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
 const context=await browser.newContext();let status='Open',identity='Class 12345',image=false
 await context.route('https://albert.nyu.edu/fixture',route=>route.fulfill({contentType:'text/html',body:`<div id=course><strong>${identity}</strong> <span class=status>${image?'<img alt="Open" src="data:,">':status}</span></div><button id=enroll onclick="window.wasEnrolled=true">Enroll</button>`}))
 const watch={url:'https://albert.nyu.edu/fixture',config}
 try{
  assert.equal((await checkAlbertWatch(context,watch)).status,'open')
  const inspectionPage=await context.newPage();await inspectionPage.goto(watch.url)
  const inspected=await inspectAlbertPage(inspectionPage,'Class 12345')
  const candidate=inspected.frames[0].candidates[0]
  assert.equal(candidate.statuses[0].status,'Open')
  assert.equal((await checkAlbertWatch(context,{...watch,config:{...config,rowSelector:candidate.rowSelector,statusSelector:candidate.statuses[0].statusSelector}})).status,'open')
  await inspectionPage.close()
  status='Closed';assert.equal((await checkAlbertWatch(context,watch)).status,'closed')
  status='not open';assert.equal((await checkAlbertWatch(context,watch)).status,'unknown')
  image=true;assert.equal((await checkAlbertWatch(context,watch)).status,'open')
  identity='Class 123456';assert.equal((await checkAlbertWatch(context,watch)).status,'unknown')
  identity='Class 54321';assert.equal((await checkAlbertWatch(context,watch)).status,'unknown')
  const denied=await checkAlbertWatch(context,{...watch,config:{...config,steps:[{action:'click',selector:'#enroll'}]}});assert.equal(denied.status,'unknown');assert.match(denied.detail,/read-only/)
  assert.equal(context.pages().length,0,'Polling closes only its own temporary page')
 }finally{await browser.close()}
})

test('a timed-out check closes its own page before its caller disconnects',async()=>{
 let closed=0
 const page={goto:()=>new Promise(()=>{}),close:async()=>{closed++}}
 const result=await checkAlbertWatch({newPage:async()=>page},{url:'https://albert.nyu.edu/fixture',config},{timeout:5})
 assert.equal(result.status,'unknown');assert.match(result.detail,/timed out/);assert.equal(closed,1)
})
test('a page that becomes ready after the deadline is closed rather than leaked',async()=>{
 let resolvePage,closed=0
 const creating=new Promise(resolve=>{resolvePage=resolve})
 const result=await checkAlbertWatch({newPage:()=>creating},{url:'https://albert.nyu.edu/fixture',config},{timeout:5})
 assert.equal(result.status,'unknown')
 resolvePage({close:async()=>{closed++}});await new Promise(resolve=>setTimeout(resolve,0));assert.equal(closed,1)
})
test('transient CDP failures retry once, disconnect each connection, and never retry unknown class identity',async()=>{
 const {checkAlbertConnection}=await import('./albert-monitor.mjs')
 let attempts=0,disconnects=0,checks=0
 const result=await checkAlbertConnection({connect:async()=>{if(++attempts===1)throw Error('connectOverCDP: connection reset');return {contexts:()=>[{}],close:async()=>{disconnects++}}},watch:{},check:async()=>{checks++;return {status:'closed',detail:'Verified closed'}},delay:async()=>{}})
 assert.equal(result.status,'closed');assert.equal(attempts,2);assert.equal(disconnects,1);assert.equal(checks,1)
 attempts=0;disconnects=0
 const unknown=await checkAlbertConnection({connect:async()=>{attempts++;return {contexts:()=>[{}],close:async()=>{disconnects++}}},watch:{},check:async()=>({status:'unknown',detail:'The displayed class does not match the configured class identity.'}),delay:async()=>{}})
 assert.equal(unknown.status,'unknown');assert.equal(attempts,1);assert.equal(disconnects,1)
})
test('a disconnected inspection reconnects, while repeated connection failures stay unknown',async()=>{
 const {checkAlbertConnection}=await import('./albert-monitor.mjs')
 let attempts=0,closed=0
 const result=await checkAlbertConnection({connect:async()=>({contexts:()=>[{}],close:async()=>{closed++}}),watch:{},check:async()=>++attempts===1?{status:'unknown',detail:'Target page, context or browser has been closed'}:{status:'closed',detail:'Verified closed'},delay:async()=>{}})
 assert.equal(result.status,'closed');assert.equal(closed,2)
 attempts=0
 const unavailable=await checkAlbertConnection({connect:async()=>{attempts++;throw Error('Connection timed out')},watch:{},delay:async()=>{}})
 assert.equal(unavailable.status,'unknown');assert.equal(attempts,2);assert.match(unavailable.detail,/after a retry \(timeout\)/)
})

test('retry work stays inside the claim budget and expired claims do not open a browser',async()=>{
 const {checkAlbertConnection}=await import('./albert-monitor.mjs')
 const expired=await checkAlbertConnection({deadline:Date.now()-1,connect:async()=>assert.fail('no time left for a connection'),watch:{}})
 assert.equal(expired.status,'unknown')
 const result=await checkAlbertConnection({deadline:Date.now()+2000,connect:async()=>({contexts:()=>[{}],close:async()=>{}}),watch:{},check:async(_context,_watch,{timeout})=>{assert(timeout>0&&timeout<=2000);return {status:'closed',detail:'Verified closed'}}})
 assert.equal(result.status,'closed')
})
