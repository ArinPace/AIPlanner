import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try {
 const page=await browser.newPage();await page.goto(process.env.PLANNER_TEST_URL||'http://127.0.0.1:5181')
 const crash=async(message)=>page.evaluate(async(message)=>{
  const reactModule=await import('/node_modules/.vite/deps/react.js');const React=reactModule.default??reactModule
  const domModule=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=domModule.createRoot??domModule.default.createRoot
  const {AppErrorBoundary}=await import('/src/components/AppErrorBoundary.tsx')
  document.getElementById('root').style.display='none'
  const target=document.createElement('div');document.body.append(target)
  function BrokenView(){throw new Error(message)}
  createRoot(target).render(React.createElement(AppErrorBoundary,null,React.createElement(BrokenView)))
 },message)
 await crash('Deliberate render failure for recovery test')
 const reload=page.getByRole('button',{name:'Reload Planner',exact:true});await reload.waitFor()
 assert.equal(await page.getByText('Your saved calendar and files are still in your account.',{exact:true}).isVisible(),true)
 const poster=page.locator('.flow-recovery img')
 assert.equal(await poster.evaluate(img=>img.complete&&img.naturalWidth>0),true)
 assert.equal(await poster.evaluate(img=>getComputedStyle(img).animationName),'none')
 assert.equal(await reload.evaluate(button=>getComputedStyle(button).borderRadius),'999px')
 await reload.click()
 await page.getByRole('textbox',{name:'Username or email',exact:true}).waitFor()
 const navigation=page.waitForEvent('framenavigated',frame=>frame===page.mainFrame())
 await crash('Failed to fetch dynamically imported module: /expired.js')
 await navigation
 await page.getByRole('textbox',{name:'Username or email',exact:true}).waitFor()
 assert.ok(await page.evaluate(()=>Number(sessionStorage.getItem('flow-asset-recovery-at')))>0)
 await crash('Failed to fetch dynamically imported module: /expired.js')
 await page.getByRole('button',{name:'Reload Planner',exact:true}).waitFor()
 assert.equal(await page.locator('.flow-recovery').isVisible(),true)
 console.log('Render recovery passed: static logo, rounded button, manual recovery, automatic asset retry and loop guard.')
}finally{await browser.close()}
