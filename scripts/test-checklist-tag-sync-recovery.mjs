import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8')})
 await page.addInitScript(()=>{
  const original=window.fetch;window.tagSyncCalls=0
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href)
   if(url.pathname==='/api/files/metadata')return Response.json({revision:1,files:[],folders:[],documents:[]})
   if(url.pathname==='/api/checklist-pages/sync-tags'){
    window.tagSyncCalls++
    if(window.tagSyncCalls<=2)return Response.json({error:'Checklists changed during tag import. Please retry.'},{status:409})
    return Response.json({changed:false,calendarRevision:1,filesRevision:1})
   }
   return original(input,options)
  }
 })
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.getByText('Checklists changed during tag import. Please retry.',{exact:true}).waitFor()
 await page.waitForFunction(()=>window.tagSyncCalls===3)
 await page.getByText('Checklists changed during tag import. Please retry.',{exact:true}).waitFor({state:'hidden'})
 assert.equal(await page.locator('.save-banner').count(),0,'Successful no-op recovery clears its sync error: '+await page.locator('.save-banner').allTextContents())
 assert.equal(await page.evaluate(()=>window.tagSyncCalls),3)
 console.log('PASS: workspace conflicts retry automatically and a successful no-op sync clears the banner')
}finally{await browser.close()}
