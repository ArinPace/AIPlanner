import {unzipSync} from 'fflate'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile,symlink} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {persistCapture,saveBrowserArtifact,screenshotZip,saveScreenshotPack} from './browser-artifacts.mjs'
test('captured pixels survive on disk and save directly to Files without execution tools',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'capture-'))
 try{
  const bytes=Buffer.from('89504e470d0a1a0a','hex'),capture=await persistCapture(root,bytes)
  assert.deepEqual(await readFile(path.join(root,capture.localFile)),bytes)
  let uploaded=false;const calls=[]
  const workerCall=async(action,input)=>{calls.push(action);if(action==='start'){assert.equal(input.mime,'image/png');assert.equal(input.size,bytes.length);return {id:'ticket',uploadUrl:'https://storage.example/upload'}}assert(uploaded);assert.equal(input.folderId,'agent-folder');return {saved:true,document:{chatFileId:'ticket',name:'Slide 1.png'}}}
  const saved=await saveBrowserArtifact(root,{localFile:capture.localFile,name:'Slide 1.png',folderId:'agent-folder'},{workerCall,upload:async(url,options)=>{assert.deepEqual(options.body,bytes);uploaded=true;return {ok:true}}})
  assert.deepEqual(calls,['start','finish']);assert.equal(saved.link,'[Slide 1.png](#planner-chat-file/ticket)')
  await assert.rejects(()=>saveBrowserArtifact(root,{localFile:capture.localFile,name:'Slide.png',folderId:'agent-folder'},{workerCall,upload:async()=>({ok:false})}),/Upload failed/)
  await assert.rejects(()=>saveBrowserArtifact(root,{localFile:'../outside',folderId:'agent-folder'},{workerCall}),/ENOENT|working folder/)
  await writeFile(path.join(root,'empty.png'),'');await assert.rejects(()=>saveBrowserArtifact(root,{localFile:'empty.png',folderId:'agent-folder'},{workerCall}),/nonempty/)
  await symlink('/etc/hosts',path.join(root,'outside'));await assert.rejects(()=>saveBrowserArtifact(root,{localFile:'outside',folderId:'agent-folder'},{workerCall}),/working folder/)
 }finally{await rm(root,{recursive:true,force:true})}
})

test('screenshot ZIP preserves ordered filenames and exact bytes, then uploads without shell',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'capture-pack-'))
 try{
  const bytes=Buffer.from('89504e470d0a1a0a','hex'),capture=await persistCapture(root,bytes)
  const zipped=screenshotZip([{name:'Slide.png',bytes},{name:'Slide.png',bytes:Buffer.from('second')}])
  const unpacked=unzipSync(zipped);assert.deepEqual(Object.keys(unpacked),['001-Slide.png','002-Slide.png']);assert.deepEqual(Buffer.from(unpacked['001-Slide.png']),bytes)
  const saved=await saveScreenshotPack(root,{localFiles:[capture.localFile],name:'Lecture',folderId:'agent-folder'},{workerCall:async(action,input)=>action==='start'?(assert.equal(input.mime,'application/zip'),{id:'pack',uploadUrl:'https://storage.example/upload'}):{saved:true,document:{chatFileId:'pack'}},upload:async(url,options)=>{assert.equal(Object.keys(unzipSync(options.body)).length,1);return {ok:true}}})
  assert.equal(saved.link,'[Lecture.zip](#planner-chat-file/pack)')
 }finally{await rm(root,{recursive:true,force:true})}
})
