import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1200,height:900}})
 let fixture=fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8')
 fixture=fixture.replace("let calendar={revision:1,events:[],",`let calendar={revision:1,events:[0,1,2].map(i=>{const start=new Date();start.setHours(10+i,0,0,0);return {id:'race-'+i,title:'Race block '+i,start:start.toISOString(),end:new Date(+start+3600000).toISOString(),description:'',allDay:false,checklistLinks:[{noteId:'todo',itemId:'task-'+i}],tagIds:['school'],recurrence:{frequency:'none',interval:1,until:null}}}),`)
 fixture=fixture.replace("else if(path==='/api/calendar'){",`else if(path==='/api/calendar/checklist-done'){const input=JSON.parse(options.body);window.completionCalls=(window.completionCalls||0)+1;await new Promise(r=>setTimeout(r,350));calendar={...calendar,revision:calendar.revision+1,events:calendar.events.map(e=>e.id===input.eventId?{...e,completedStarts:input.checked?[input.occurrenceStart]:[]}:e)};value={saved:true,revision:calendar.revision,progress:[]}}
  else if(path==='/api/calendar'){if(method==='PUT'){window.calendarWrites=(window.calendarWrites||0)+1;await new Promise(r=>setTimeout(r,200))}`)
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fixture)
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 await page.locator('[aria-label="Mark done: Race block 0"]:visible').waitFor({timeout:8000}).catch(async e=>{console.log((await page.locator('body').innerText()).slice(0,2500));throw e})
 // Change zoom then tap during the 250 ms persistence debounce.
 await page.keyboard.press('Control+=')
 for(let i=0;i<3;i++){await page.locator('[aria-label="Mark done: Race block '+i+'"]:visible').click();assert.equal(await page.locator('[aria-label="Undo completion: Race block '+i+'"]:visible').count(),1,'UI updates immediately while the write is pending')}
 await page.waitForFunction(()=>window.completionCalls===3)
 await page.waitForTimeout(900)
 assert.equal(await page.locator('[aria-label^="Undo completion: Race block"]:visible').count(),3)
 const saved=await page.evaluate(async()=>await (await fetch('/api/calendar')).json());assert.equal(saved.events.filter(e=>e.completedStarts?.length).length,3,'All completions persisted through queued writes')
 assert.equal(await page.locator('.has-sync-error').count(),0)
 assert.equal(await page.getByText('Calendar changes are still saving.',{exact:false}).count(),0)
 assert((await page.evaluate(()=>window.calendarWrites))>=1,'Pending edit was saved')
 console.log('PASS: pending debounce + three rapid completion taps preserve all completions without an error overlay')
}finally{await browser.close()}
