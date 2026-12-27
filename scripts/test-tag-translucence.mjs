import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  const original=window.fetch
  const now=new Date(),end=new Date(now.getTime()+3600000)
  let state=JSON.parse(localStorage.getItem('tag-test-calendar')||'null')||{revision:1,hiddenTagIds:[],tags:[{id:'solid',name:'Solid',color:'#d50000',translucent:false},{id:'soft',name:'Soft',color:'#d50000'},{id:'white',name:'White',color:'#ffffff',translucent:false}],events:['solid','soft'].map(id=>({id,title:id+' event',start:now.toISOString(),end:end.toISOString(),allDay:false,description:'',tagIds:[id],recurrence:{frequency:'none',interval:1,until:null}}))}
  window.fetch=async(input,options)=>{
   const u=new URL(typeof input==='string'?input:input.url,location.href)
   if(u.pathname==='/api/calendar'){
    if(options?.method==='PUT'){state={...JSON.parse(options.body),revision:state.revision+1};localStorage.setItem('tag-test-calendar',JSON.stringify(state));return Response.json({ok:true,revision:state.revision})}
    return Response.json(state)
   }
   return original(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.getByRole('button',{name:'Month',exact:true}).click()
 const card=id=>page.locator('.event-chip[data-calendar-tags~="'+id+'"]')
 await card('solid').first().waitFor()
 for(const theme of ['light','dark']){
  await page.locator('html').evaluate((e,t)=>e.dataset.theme=t,theme)
  assert.notEqual(await card('solid').first().evaluate(e=>getComputedStyle(e).backgroundColor),await card('soft').first().evaluate(e=>getComputedStyle(e).backgroundColor),'Tags control fill independently in '+theme)
  assert.equal(await card('solid').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(213, 0, 0)','Solid tags retain the full chosen color in '+theme)
  const alpha=await card('soft').first().evaluate(e=>{const n=document.createElement('canvas');n.width=n.height=1;const ctx=n.getContext('2d');ctx.fillStyle=getComputedStyle(e).backgroundColor;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3]})
  assert(Math.abs(alpha-51)<=1,'Translucent tags retain 20% alpha in '+theme)
  for(const id of ['solid','soft']){
   const check=page.getByRole('checkbox',{name:'Show '+(id==='solid'?'Solid':'Soft')+' events',exact:true})
   assert.equal(await check.evaluate(e=>getComputedStyle(e).backgroundColor),await card(id).first().evaluate(e=>getComputedStyle(e).backgroundColor),'Tag checkmark mirrors its events')
  }

 }
 await page.getByRole('button',{name:'Edit Solid tag',exact:true}).click()
 const toggle=page.getByRole('checkbox',{name:'Translucent events',exact:true})
 assert.equal(await toggle.isChecked(),false)
 assert.equal(await page.locator('.tag-color-palette .color-row').count(),7)
 const colors=await page.locator('.tag-color-palette .color-dot').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')))
 assert.equal(colors.length,50);assert.equal(new Set(colors).size,50)
 await toggle.check();await page.getByRole('button',{name:'Save',exact:true}).click()
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tag-test-calendar')||'null')?.tags.find(t=>t.id==='solid').translucent===true)
 await page.reload();await page.getByRole('button',{name:'Edit Solid tag',exact:true}).click();assert(await toggle.isChecked(),'Per-tag setting survives reload')
 await page.getByRole('button',{name:'Cancel',exact:true}).click()
 const white=page.getByRole('checkbox',{name:'Show White events',exact:true})
 for(const theme of ['light','dark']){
  await page.locator('html').evaluate((e,t)=>e.dataset.theme=t,theme)
  assert.equal(await white.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)','Solid white tag fills its checkbox in '+theme)
  assert.notEqual(await white.evaluate(e=>getComputedStyle(e,'::after').borderColor),'rgb(255, 255, 255)','White tag checkmark contrasts with its fill')
 }
 await page.getByRole('button',{name:'Edit White tag',exact:true}).click()
 await toggle.check();await page.getByRole('button',{name:'Save',exact:true}).click()
 assert.notEqual(await white.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)','White translucent setting updates the checkbox immediately')
 await page.getByRole('button',{name:'Edit White tag',exact:true}).click()
 await toggle.uncheck();await page.getByRole('button',{name:'Save',exact:true}).click()
 await page.reload()
 assert.equal(await white.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)','Solid white checkbox survives save and reload')
 await page.screenshot({path:'/tmp/flow-tag-palette.png'})
 console.log('PASS: independent tag fills in both themes, grouped unique colours, setting saved and restored.')
}finally{await browser.close()}
