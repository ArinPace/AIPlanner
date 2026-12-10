import {connectLocalBrowser} from './browser-cdp.mjs'
import {googleBrowser,sources} from './browser.mjs'
import {googleCdp} from './browser-routing.mjs'

// An operator-only queued check: no shell, arbitrary URL, credentials, or writes.
export async function diagnosePrivateBrowser(dataDir,source,{initialize=googleBrowser,connect=connectLocalBrowser,send=fetch}={}) {
 if(source!=='brightspace')throw Error('Unsupported browser diagnostic source.')
 const result={source,checks:[]},started=Date.now()
 try{
  const response=await send(googleCdp+'/json/version',{signal:AbortSignal.timeout(3000),redirect:'error'})
  result.checks.push({step:'discovery',ok:response.ok,status:response.status,milliseconds:Date.now()-started})
 }catch{result.checks.push({step:'discovery',ok:false,milliseconds:Date.now()-started})}
 let connection,page
 try{
  await initialize(dataDir)
  connection=await connect(googleCdp)
  result.checks.push({step:'connection',ok:true})
  page=await connection.contexts()[0].newPage()
  await page.goto(sources[source],{waitUntil:'domcontentloaded',timeout:30000})
  const text=await page.locator('body').innerText({timeout:10000})
  const url=new URL(page.url()),expected=new URL(sources[source])
  const signIn=await page.locator('input[type=password]:visible').count()>0||/\/login(?:\/|$)/i.test(url.pathname)
  const authenticated=url.hostname===expected.hostname&&!signIn&&/My Courses|Select a course|Course Selector|Log Out|Log out|Logout/i.test(text)
  result.checks.push({step:'authenticated-page-read',ok:authenticated,host:url.hostname,title:await page.title(),bodyCharacters:text.length,needsLogin:signIn})
  await connection.close();connection=await connect(googleCdp)
  result.checks.push({step:'reconnect',ok:true})
  result.ok=authenticated
 }catch(error){result.ok=false;result.error=String(error.message||error).slice(0,500)}
 finally{await page?.close().catch(()=>{});await connection?.close().catch(()=>{})}
 result.milliseconds=Date.now()-started
 return result
}
