import test from 'node:test'
import assert from 'node:assert/strict'
import {connectLocalBrowser} from './browser-cdp.mjs'
const endpoint='http://127.0.0.1:9223',ws='ws://localhost:9223/devtools/browser/test'
test('bounded discovery connects directly to the same local browser websocket',async()=>{
 let seen
 const result=await connectLocalBrowser(endpoint,{send:async(url,options)=>{assert.equal(url.href,endpoint+'/json/version');assert.equal(options.redirect,'error');assert(options.signal);return Response.json({webSocketDebuggerUrl:ws})},connect:async(url,options)=>{seen={url,options};return 'connected'}})
 assert.equal(result,'connected');assert.deepEqual(seen,{url:ws.replace('localhost','127.0.0.1'),options:{timeout:6000,noDefaults:true}})
})
test('rejects foreign debugger redirects and failed discovery without connecting',async()=>{
 for(const url of ['ws://evil.test:9223/devtools/browser/test','ws://127.0.0.1:9222/devtools/browser/test','ws://user:secret@127.0.0.1:9223/devtools/browser/test'])await assert.rejects(()=>connectLocalBrowser(endpoint,{send:async()=>Response.json({webSocketDebuggerUrl:url}),connect:()=>assert.fail('must not connect')}),/invalid debugger/)
 await assert.rejects(()=>connectLocalBrowser(endpoint,{send:async()=>new Response('',{status:503})}),/HTTP 503/)
})
test('real Chrome navigation and reconnect preserve the existing browser session',async()=>{
 const {mkdtemp,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{spawn}=await import('node:child_process'),path=await import('node:path')
 const directory=await mkdtemp(path.join(tmpdir(),'planner-cdp-test-'))
 const child=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port=0','--user-data-dir='+directory,'--no-first-run','about:blank'],{stdio:'ignore'})
 let connection
 try{
  let port;for(let i=0;i<100;i++){try{port=(await readFile(path.join(directory,'DevToolsActivePort'),'utf8')).split('\n')[0];break}catch{await new Promise(r=>setTimeout(r,100))}}
  assert(port,'Chrome exposes its debugger')
  const endpoint='http://127.0.0.1:'+port
  connection=await connectLocalBrowser(endpoint)
  const page=await connection.contexts()[0].newPage();await page.goto('data:text/html,<title>Planner live browser test</title><h1>Working</h1>');assert.equal(await page.locator('h1').innerText(),'Working')
  await connection.close();connection=await connectLocalBrowser(endpoint)
  const saved=connection.contexts()[0].pages().find(p=>p.url().startsWith('data:text/html'))
  assert(saved,'Reconnect retains tabs rather than replacing the profile');assert.equal(await saved.title(),'Planner live browser test')
 }finally{await connection?.close();child.kill('SIGTERM');await new Promise(r=>child.exitCode===null?child.once('exit',r):r());await rm(directory,{recursive:true,force:true})}
})
