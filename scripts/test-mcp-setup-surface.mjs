import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const script=source.split('private static let mcpSetupScript = #"""')[1].split('"""#')[0]
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:380,height:740}})
 await page.route('https://chatgpt.com/**',route=>route.fulfill({body:'<html><body></body></html>',contentType:'text/html'}));await page.goto('https://chatgpt.com/settings/plugins-settings')
 await page.setContent('<aside>Full provider navigation</aside><main><button id="directory">Browse directory</button></main>')
 await page.evaluate(()=>{
  document.querySelector('#directory').onclick=()=>{document.querySelector('main').innerHTML='<button id="add">Add</button>';document.querySelector('#add').onclick=()=>{const item=document.createElement('button');item.setAttribute('role','menuitem');item.textContent='Add custom MCP server';item.onclick=()=>{document.querySelector('main').innerHTML='<div role="dialog"><h1>Add custom MCP server</h1><label>Name<input id="name"/></label><input type="url" aria-labelledby="url-label"/><span id="url-label">Server URL</span><input type="checkbox"/><button id="create">Create as a plugin</button></div>';document.querySelector('#create').onclick=()=>window.created=true};document.body.append(item)}}
 })
 assert.deepEqual(await page.evaluate(script),{stage:'create'})
 assert.equal(await page.locator('input[type=url]').inputValue(),'https://flowgetapp.vercel.app/api/mcp')
 assert.equal(await page.locator('#name').inputValue(),'Flow')
 assert.equal(await page.locator('input[type=checkbox]').isChecked(),false,'Consent is left for the user')
 assert.equal(await page.evaluate(()=>Boolean(window.created)),false,'Setup never silently submits the connection')
 assert.equal(await page.locator('#planner-mcp-surface').count(),0,'MCP setup does not inject crop or layout styles')
 assert.equal(await page.locator('aside').isVisible(),true,'Provider navigation remains visible during setup')
 await page.evaluate(()=>window.__plannerMCPSurface.stop());assert.equal(await page.locator('aside').isVisible(),true)
 await page.setContent('<aside>Navigation</aside><main><a href="/settings/plugins-settings/flow"><div>Flow</div><div>Read and edit your planner</div></a></main>')
 await page.evaluate(()=>{document.querySelector('a').onclick=e=>{e.preventDefault();document.querySelector('main').innerHTML='<h1>Flow</h1><button>Disconnect</button>'}})

 assert.deepEqual(await page.evaluate(script),{stage:'connect'},'Existing Flow connection is reused rather than duplicated')
 const callback=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<body>Connected</body>')});await new Promise(resolve=>callback.listen(0,'127.0.0.1',resolve))
 const callbackURL='http://127.0.0.1:'+callback.address().port+'/callback'
 const policy=execFileSync('npx',['--yes','tsx@4.21.0','-e',"import {oauthFormPolicy} from './server/mcp-auth.ts';console.log(oauthFormPolicy("+JSON.stringify(callbackURL)+"))"],{encoding:'utf8'}).trim()
 const authorization=createServer((req,res)=>{if(req.method==='POST'){res.writeHead(303,{Location:callbackURL});res.end();return}res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',policy);res.end('<form method="post"><button>Authorize Flow</button></form>')});await new Promise(resolve=>authorization.listen(0,'127.0.0.1',resolve))
 try{
  const auth=await browser.newPage();await auth.goto('http://127.0.0.1:'+authorization.address().port+'/authorize');await auth.getByRole('button',{name:'Authorize Flow'}).click();await auth.waitForURL(callbackURL,{timeout:5000});await auth.waitForLoadState('domcontentloaded')
  assert.equal(await auth.locator('body').innerText(),'Connected','Validated cross-origin OAuth callback survives browser CSP after POST')
 }finally{authorization.close();callback.close()}
 console.log('PASS: modern Plugins → Add → custom MCP form, exact prefill, full provider UI, untouched consent/submit, existing Flow connection, crop restore and cross-origin OAuth callback after POST.')
}finally{await browser.close()}
