import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage()
 await page.addInitScript('window.__plannerFixtureSignedIn=true;'+fs.readFileSync('ios/AIPlanner/UITestFixture.js','utf8'))
 await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const result=await page.evaluate(async()=>{
  const api=await import('/src/lib/api.ts'),{applyFilesPatch}=await import('/src/lib/filesTransfer.ts')
  let files={revision:1,folders:[],files:['work','todo'].map(id=>({id,systemRole:id,name:id==='work'?'Work':'To do',format:'note',folderId:null,updatedAt:new Date().toISOString(),content:'- [ ] Shared task'}))},first=true;const revisions=[]
  const original=window.fetch
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.origin)
   if(url.pathname!=='/api/files')return original(input,options)
   if((options?.method||'GET')==='GET')return Response.json(structuredClone(files))
   const patch=JSON.parse(options.body);revisions.push(patch.revision)
   if(patch.revision!==files.revision)return Response.json({error:'stale revision'},{status:409})
   files={...applyFilesPatch(files,patch),revision:files.revision+1}
   const completionChangedFiles=first
   if(first){first=false;files={...files,revision:files.revision+1,files:files.files.map(note=>({...note,content:note.content.replace('[ ]','[x]')}))}}
   return Response.json({ok:true,revision:files.revision,completionChangedFiles})
  }
  const state=await api.loadFiles({maxAge:0}),next={...state,files:state.files.map(note=>note.id==='work'?{...note,content:note.content.replace('[ ]','[x]')}:note)}
  const saved=await api.saveFiles(next),cached=api.peekFilesCache()
  const reflected=cached.revision===3&&cached.files.every(note=>note.content.includes('[x]'))
  await api.saveFiles({...cached,files:cached.files.map(note=>note.id==='work'?{...note,content:note.content+'\nDetails'}:note)})
  return {reflected,completionChangedFiles:saved.completionChangedFiles,revisions}
 })
 assert.equal(result.reflected,true);assert.equal(result.completionChangedFiles,true);assert.deepEqual(result.revisions,[1,3])
 console.log('PASS linked-list updates refresh Files cache and the next save uses the committed revision')
}finally{await browser.close()}
