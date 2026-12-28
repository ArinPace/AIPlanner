import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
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
 assert.equal(await page.locator('[role=dialog]').evaluate(n=>Math.round(n.getBoundingClientRect().width)),380)
 assert.equal(await page.locator('aside').isVisible(),false)
 await page.evaluate(()=>window.__plannerMCPSurface.stop());assert.equal(await page.locator('aside').isVisible(),true)
 await page.setContent('<aside>Navigation</aside><main><h1>Flow</h1><button>Connect</button></main>')
 assert.deepEqual(await page.evaluate(script),{stage:'connect'},'Existing Flow connection is reused rather than duplicated')
 const policy=execFileSync('npx',['--yes','tsx@4.21.0','-e',"import {oauthFormPolicy} from './server/mcp-auth.ts';console.log(oauthFormPolicy('https://chatgpt.com/connector_platform_oauth_redirect'))"],{encoding:'utf8'}).trim()
 const auth=await browser.newPage()
 await auth.route('https://flowgetapp.vercel.app/qa-authorize',route=>route.request().method()==='POST'?route.fulfill({status:303,headers:{Location:'https://chatgpt.com/connector_platform_oauth_redirect?qa=1'}}):route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':policy},body:'<form method="post"><button>Authorize Flow</button></form>'}))
 await auth.route('https://chatgpt.com/connector_platform_oauth_redirect?qa=1',route=>route.fulfill({body:'Connected'}))
 await auth.goto('https://flowgetapp.vercel.app/qa-authorize');await auth.getByRole('button',{name:'Authorize Flow'}).click();await auth.waitForURL('https://chatgpt.com/connector_platform_oauth_redirect?qa=1');await auth.getByText('Connected',{exact:true}).waitFor()
 assert.equal(await auth.locator('body').innerText(),'Connected','Validated OAuth callback survives browser CSP after POST')
 console.log('PASS: modern Plugins → Add → custom MCP form, exact prefill, sidebar sizing, untouched consent/submit, existing Flow connection, crop restore and cross-origin OAuth callback after POST.')
}finally{await browser.close()}
