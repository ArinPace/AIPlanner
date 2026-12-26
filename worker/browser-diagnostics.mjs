import {connectLocalBrowser} from './browser-cdp.mjs'
import {googleBrowser,sources} from './browser.mjs'
import {googleCdp} from './browser-routing.mjs'
import {browserDeadline} from './browser-recovery.mjs'

// An operator-only queued check: no shell, arbitrary URL, credentials, or writes.
export async function diagnosePrivateBrowser(dataDir,source,{initialize=googleBrowser,connect=connectLocalBrowser,send=fetch,timeout=50000}={}) {
 if(source!=='brightspace')throw Error('Unsupported browser diagnostic source.')
 const result={source,checks:[]},started=Date.now()
 try{
  const at=Date.now(),response=await send(sources[source],{signal:AbortSignal.timeout(8000),redirect:'manual'})
  result.checks.push({step:'site-http',ok:response.status>=200&&response.status<400,status:response.status,milliseconds:Date.now()-at})
  await response.body?.cancel().catch(()=>{})
 }catch{result.checks.push({step:'site-http',ok:false})}
 try{
  const response=await send(googleCdp+'/json/version',{signal:AbortSignal.timeout(3000),redirect:'error'})
  result.checks.push({step:'discovery',ok:response.ok,status:response.status,milliseconds:Date.now()-started})
 }catch{result.checks.push({step:'discovery',ok:false,milliseconds:Date.now()-started})}
 let connection,page,finished=false,step='initialization'
 try{
  const inspect=async()=>{
  await initialize(dataDir)
  if(finished)return
  step='connection'
  connection=await connect(googleCdp)
  if(finished){await connection.close().catch(()=>{});return}
  result.checks.push({step:'connection',ok:true})
  step='new-page'
  page=await connection.contexts()[0].newPage()
  if(finished){await page.close().catch(()=>{});return}
  step='navigation'
  try{await page.goto(sources[source],{waitUntil:'domcontentloaded',timeout:30000})}
  catch(error){
   // A slow deferred script can hold DOMContentLoaded after the authenticated
   // document is visible. Verify the actual page rather than inferring logout.
   if(!/Timeout.*exceeded/i.test(error.message||''))throw error
   result.checks.push({step:'navigation',ok:false})
  }
  const text=await page.locator('body').innerText({timeout:10000})
  const url=new URL(page.url()),expected=new URL(sources[source])
  const signIn=await page.locator('input[type=password]:visible').count()>0||/\/login(?:\/|$)/i.test(url.pathname)
  const authenticated=url.hostname===expected.hostname&&!signIn&&/My Courses|Select a course|Course Selector|Log Out|Log out|Logout/i.test(text)
  result.checks.push({step:'authenticated-page-read',ok:authenticated,host:url.hostname,title:await page.title(),bodyCharacters:text.length,needsLogin:signIn})
  step='reconnect'
  await browserDeadline(connection.close(),1000);connection=await connect(googleCdp)
  if(finished){await connection.close().catch(()=>{});return}
  result.checks.push({step:'reconnect',ok:true})
  result.ok=authenticated
  }
  await browserDeadline(inspect(),timeout)
 }catch(error){result.ok=false;result.failedStep=step;result.error=String(error.message||error).slice(0,500)}
 finally{finished=true;await browserDeadline(page?.close()||Promise.resolve(),1000).catch(()=>{});await browserDeadline(connection?.close()||Promise.resolve(),1000).catch(()=>{})}
 result.milliseconds=Date.now()-started
 return result
}
