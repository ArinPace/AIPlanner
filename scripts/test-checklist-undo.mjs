import {build} from 'vite'
import {chromium} from 'playwright-core'
import {mkdtemp,writeFile,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const directory=await mkdtemp(tmpdir()+'/flow-undo-'),file='checklist-undo-'+process.pid+'.html'
let browser
try{
 await build({configFile:false,publicDir:false,logLevel:'error',build:{ssr:true,target:'node22',outDir:directory,emptyOutDir:false,rollupOptions:{input:'server/event-checklist.ts',output:{entryFileNames:'completion.mjs'}}}})
 await symlink(process.cwd()+'/node_modules',directory+'/node_modules')
 const {applyChecklistChanges}=await import(pathToFileURL(directory+'/completion.mjs').href)
 const item='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222'
 let revision=1,notes=['todo','work','tag'].map(id=>({id,name:id==='todo'?'To do':id==='work'?'Work':'Tag page',tags:['planner:checklist-page'],format:'note',folderId:null,content:`- [ ] [urgency:90] [item:${item}] High priority\n- [ ] [urgency:50] [item:${other}] Another task`,updatedAt:new Date().toISOString()}))
 const start=new Date(Date.now()+3600000).toISOString()
 let calendar={events:[{id:'event',title:'High priority',description:'',allDay:false,start,end:new Date(Date.parse(start)+1800000).toISOString(),recurrence:{frequency:'none',interval:1,until:null},tagIds:[],checklistLinks:notes.map(note=>({noteId:note.id,itemId:item}))}],tags:[],hiddenTagIds:[]}
 const writes=[],errors=[]
 await writeFile(file,`<div id="root"></div><script type="module">
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {FilesView} from '/src/components/FilesView.tsx';import {CombinedChecklist} from '/src/components/CombinedChecklist.tsx';import '/src/index.css';
function App(){const [combined,setCombined]=useState(false);window.showCombined=()=>setCombined(true);return combined?React.createElement(CombinedChecklist,{active:true,events:[]}):React.createElement(FilesView,{standaloneTodo:true,active:true,todoRequest:1,username:'fixture',sidebar:false,setSidebar:()=>{},onUnsavedChange:()=>{}})}
createRoot(document.getElementById('root')).render(React.createElement(App));</script>`)
 browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url())
  if(url.pathname==='/api/files/metadata')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.map(({content,richText,richTextSource,...note})=>note)}})
  if(url.pathname==='/api/files/system-note')return route.fulfill({json:{revision,folders:[],documents:[],files:notes.filter(note=>note.systemRole===url.searchParams.get('role'))}})
  if(url.pathname==='/api/files/by-id')return route.fulfill({json:{revision,item:notes.find(note=>note.id===url.searchParams.get('id'))}})
  if(url.pathname==='/api/files'&&request.method()==='PATCH'){
   const patch=request.postDataJSON(),before=notes.find(note=>note.id===patch.upserts.files[0].id),saved=patch.upserts.files[0]
   const changed=(id,note)=>note.content.split('\n').find(line=>line.includes(id))?.startsWith('- [x]')===true
   const changes=[item,other].filter(id=>changed(id,before)!==changed(id,saved)).map(itemId=>({noteId:saved.id,itemId,checked:changed(itemId,saved)}))
   notes=notes.map(note=>note.id===saved.id?saved:note)
   const result=applyChecklistChanges(calendar,notes,changes);calendar=result.calendar;notes=notes.map(note=>result.notes.find(saved=>saved.id===note.id)||note)
   writes.push({syncChecks:patch.syncChecks,changes});return route.fulfill({json:{ok:true,revision:++revision,completionChangedFiles:result.notes.length>0}})
  }
  return route.fulfill({json:{}})
 })
 await page.goto((process.env.PLANNER_TEST_ORIGIN||'http://127.0.0.1:5176')+'/'+file)
 const high=page.locator('input[aria-label="Task item checkbox for High priority"]'),another=page.locator('input[aria-label="Task item checkbox for Another task"]')
 await high.waitFor();await high.check()
 await assert.doesNotReject(async()=>{for(let i=0;i<100&&!notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)})
 assert(notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`)),'checkbox reaches all linked pages')
 assert.equal(calendar.events[0].completedStarts.length,1)
 assert(await high.isVisible(),'Checked custom-list item remains visible')
 assert.equal(await page.locator('.apple-note-document li[data-checked]').last().innerText().then(text=>text.includes('High priority')),true,'Checked item moves beneath unchecked items')
 assert.equal(await high.locator('xpath=ancestor::li[1]').evaluate(node=>Number(getComputedStyle(node).opacity)),.72,'Completed row is only slightly dimmed')

 await page.keyboard.press('Meta+z')
 await high.waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('input[aria-label="Task item checkbox for High priority"]')?.checked===false)
 for(let i=0;i<100&&notes.some(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 assert(notes.every(note=>note.content.includes(`[ ] [urgency:90] [item:${item}]`)),'undo reopens every linked page')
 assert.equal(calendar.events[0].completedStarts.length,0,'undo reopens calendar block')
 assert(writes.filter(write=>write.changes.length).every(write=>write.syncChecks===true),'undo requests immediate cross-view synchronization')
 await page.keyboard.press('Meta+Shift+z')
 for(let i=0;i<100&&!notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 assert(notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`)),'redo checks every linked page again')
 await another.check();await page.keyboard.press('Meta+z');assert.equal(await another.isChecked(),false);assert.equal(await high.isChecked(),true,'undo affects only latest checkbox, after sort moves the first row')
 for(let i=0;i<100&&!notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 await page.keyboard.press('Meta+z');for(let i=0;i<100&&notes.some(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 await page.evaluate(()=>window.showCombined())
 const combined=page.getByRole('checkbox',{name:'Complete High priority',exact:true}).first();await combined.waitFor();await combined.click()
 await page.waitForFunction(()=>document.querySelector('.combined-checklist-row[data-checked="true"]')!==null)
 assert(await combined.isVisible(),'Completed custom-page items stay visible in Combined')
 assert.equal(await page.locator('.combined-checklist-row').last().getAttribute('data-checked'),'true','Combined sorts completed rows last')
 assert.equal(await page.locator('.combined-checklist-row[data-checked="true"]').first().evaluate(node=>Number(getComputedStyle(node).opacity)),.72)
 await page.keyboard.press('Meta+z')
 for(let i=0;i<100&&notes.some(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 await combined.waitFor({state:'visible'})
 assert(notes.every(note=>note.content.includes(`[ ] [urgency:90] [item:${item}]`)),'Combined undo synchronizes the same linked task')
 await page.keyboard.press('Meta+Shift+z')
 for(let i=0;i<100&&!notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`));i++)await page.waitForTimeout(50)
 assert(notes.every(note=>note.content.includes(`[x] [urgency:90] [item:${item}]`)),'Combined redo synchronizes the same linked task')
 assert.deepEqual(errors,[])
 console.log('PASS: Command-Z and redo from Tasks and Combined synchronize all linked pages and calendar after saves and sorting; rapid toggles remain separate undo steps')
}finally{if(browser)await browser.close();await rm(file,{force:true});await rm(directory,{recursive:true,force:true})}
