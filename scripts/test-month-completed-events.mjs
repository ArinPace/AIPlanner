import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 const start=new Date();start.setHours(9,0,0,0)
 const tags=[{id:'school',name:'Classes',color:'#e9542a'},{id:'study',name:'Studying',color:'#8628a9'}]
 const events=tags.map((tag,i)=>({id:'test-'+i,title:tag.name+' task',start:new Date(+start+i*3600000).toISOString(),end:new Date(+start+(i+1)*3600000).toISOString(),description:'',allDay:false,tagIds:[tag.id],recurrence:{frequency:'none',interval:1,until:null}}))
 const fixture=fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8').replace("events:[],tags:[{id:'school',name:'Classes',color:'#1a73e8'}]",`events:${JSON.stringify(events.map(event=>({...event,completedStarts:[event.start]})))},tags:${JSON.stringify(tags)}`).replaceAll('{"week":false,"month":false}','{"week":false,"month":false,"dayTimeMarkers":true}')
 await page.addInitScript({content:`globalThis.__name=fn=>fn;globalThis.__plannerFixtureSignedIn=true;${fixture}`})
 await page.goto('http://127.0.0.1:5181');await page.locator('[data-sidebar-tag="study"]').waitFor()
 await page.getByRole('button',{name:'Month',exact:true}).click()
 const chip=page.locator('.event-chip[title="Classes task"]');await chip.waitFor()
 assert.equal(await chip.getAttribute('data-calendar-tags'),'school','Completed event keeps its real tag')
 await page.locator('.tag-list input[aria-label="Show Free time events"]').hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('.event-chip[title="Classes task"]')).filter.includes('blur(1.2px)'))
 await page.locator('.tag-list input[aria-label="Show Free time events"]').uncheck()
 await page.mouse.move(1200,20);await chip.waitFor();assert.equal(await chip.isEnabled(),true,'Hiding Free time does not hide completed events')
 await page.evaluate(()=>{window.completionWrites=0;const original=window.fetch;window.fetch=(url,options)=>{if(String(url).includes('/checklist-done'))window.completionWrites++;return original(url,options)}})
 await chip.click();await page.getByRole('dialog',{name:'Calendar event',exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.completionWrites),0,'Opening a completed month event must not restore it')
 console.log('Completed month events retain tags, remain clickable with Free time hidden, and open on first click without completion writes')
} finally {await browser.close()}
