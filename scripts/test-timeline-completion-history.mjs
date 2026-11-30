import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 let fixture=fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8')
 fixture=fixture.replace('let calendar={revision:1,events:[],',`let calendar={revision:1,events:[0,1].map(i=>{const start=new Date();start.setHours(i?19:17,i?0:30,0,0);const end=new Date(start);end.setHours(20,i?0:35);return {id:i?'finished':'live',title:i?'Reading':'Assignment',start:start.toISOString(),end:end.toISOString(),description:'',allDay:false,checklistLinks:[{noteId:'todo',itemId:'item-'+i}],tagIds:['school'],completedStarts:i?[start.toISOString()]:[],recurrence:{frequency:'none',interval:1,until:null}}}),`)
 fixture=fixture.replace("else if(path==='/api/calendar'){",`else if(path==='/api/calendar/checklist-done'){const input=JSON.parse(options.body);calendar={...calendar,revision:calendar.revision+1,events:calendar.events.map(e=>e.id===input.eventId?{...e,completedStarts:input.checked?[input.occurrenceStart]:[]}:e)};value={saved:true,revision:calendar.revision,progress:[]}}
 else if(path==='/api/calendar'){`)
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:844},timezoneId:'America/New_York'});await page.addInitScript(`window.__plannerFixtureSignedIn=true;localStorage.setItem('fixture-calendar-display',JSON.stringify({week:false,month:false,dayTimeMarkers:true}));`+fixture);await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const active=page.locator('.day-clock-events [data-timeline-event=live]:visible');await active.waitFor();assert.equal(await page.locator('.day-clock-events [data-timeline-event=finished]').count(),0)
 assert(await active.evaluate(el=>Math.abs(el.getBoundingClientRect().width-(el.closest('.day-clock-events').clientWidth-6))<1),'Active assignment uses full width')
 const history=page.locator('.day-clock-history');await history.locator('summary').click();await history.getByRole('button',{name:'Undo completion: Reading',exact:true}).click()
 const restored=page.locator('.day-clock-events [data-timeline-event=finished]:visible');await restored.waitFor()
 const a=await active.boundingBox(),b=await restored.boundingBox();assert(a.x+a.width<=b.x||b.x+b.width<=a.x,'Restored busy tasks occupy separate, nonoverlapping columns')
 await page.locator('.day-clock-events [aria-label="Mark done: Reading"]:visible').click();await page.waitForFunction(()=>!document.querySelector('.day-clock-events [data-timeline-event=finished]'));assert.equal(await history.locator('[data-timeline-event=finished]').count(),1)
 await page.close()
 }
 console.log('PASS: real calendar at phone/laptop widths separates completed history, restores into distinct lanes and removes completed overlays immediately')
}finally{await browser.close()}
