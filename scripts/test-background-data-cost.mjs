import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}})
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8'))
 await page.addInitScript(()=>{
  const send=window.fetch,interval=window.setInterval
  window.costStats={probes:0,full:0,planning:0,intensity:0,writes:0};window.remoteRevision=1
  window.setInterval=(fn,ms,...args)=>interval(fn,ms===15000?50:ms,...args)
  window.fetch=async(input,options={})=>{
   const url=new URL(typeof input==='string'?input:input.url,location.origin),method=options.method||'GET'
   if(url.pathname==='/api/planning/intensity'){window.costStats.intensity++;return Response.json({profile:{intensityCalibration:{gain:1}}})}
   if(url.pathname==='/api/planning'&&method==='GET')window.costStats.planning++
   if(url.pathname==='/api/calendar'){
    if(method!=='GET')window.costStats.writes++
    else{
     if(url.searchParams.has('since')){window.costStats.probes++;if(url.searchParams.get('since')===String(window.remoteRevision))return Response.json({unchanged:true,revision:window.remoteRevision})}
     window.costStats.full++;const data=await (await send('/api/calendar')).json();data.revision=window.remoteRevision
     if(window.remoteRevision>1){const start=new Date(),end=new Date(+start+1800000);data.events.push({id:'cost-remote',title:'Remote revision update',description:'',start:start.toISOString(),end:end.toISOString(),allDay:false,tagIds:[],recurrence:{frequency:'none',interval:1,until:null}})}
     return Response.json(data)
    }
   }
   return send(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5174')
 await page.waitForFunction(()=>window.costStats.probes>=3)
 const before=await page.evaluate(()=>({...window.costStats}))
 await page.waitForFunction(count=>window.costStats.probes>=count+3,before.probes)
 assert.equal(await page.evaluate(()=>window.costStats.full),before.full,'Unchanged refreshes must not download calendar state')
 assert.equal(before.planning,0,'Intensity must not load planning tasks/To-do files');assert(before.intensity>0)
 await page.evaluate(()=>{window.remoteRevision=2;window.dispatchEvent(new Event('planner-calendar-refresh'))})
 await page.waitForFunction(()=>window.costStats.full>1)
 await page.waitForFunction(()=>window.costStats.probes>=8)
 const after=await page.evaluate(()=>({...window.costStats}))
 assert.equal(after.full,before.full+1,'One changed revision downloads one full calendar')
 assert.equal(after.writes,0,'Reading a changed calendar must not write it back')
 console.log('PASS: unchanged calendar checks stay small, external changes load once, intensity never loads planning/files, no read-triggered writes')
}finally{await browser.close()}
