import {connectLocalBrowser} from './browser-cdp.mjs'
import {googleBrowser,sources} from './browser.mjs'
import {googleCdp} from './browser-routing.mjs'
import {browserDeadline} from './browser-recovery.mjs'
import {lookup} from 'node:dns/promises'
import https from 'node:https'

export function loginIPv4(address,{get=https.get,deadline=6000}={}){return new Promise(resolve=>{
 // A pinned, already-resolved address performs no DNS lookup. Its lookup
 // event may fire synchronously before the socket listener is installed.
 let phase=address?'tcp':'dns'
 const options={family:4,timeout:5000,...(address?{lookup:(_hostname,options,callback)=>options.all?callback(null,[{address,family:4}]):callback(null,address,4)}:{})}
 const request=get('https://shibboleth.nyu.edu/',options,response=>{clearTimeout(timer);response.resume();resolve({status:response.statusCode})})
 request.once('socket',socket=>{socket.once('lookup',()=>{phase='tcp'});socket.once('connect',()=>{phase='tls'});socket.once('secureConnect',()=>{phase='headers'})})
 const expire=()=>request.destroy(Object.assign(Error('Timed out'),{code:phase.toUpperCase()+'_TIMEOUT'}))
 const timer=setTimeout(expire,deadline)
 request.once('timeout',expire)
 request.once('error',error=>{clearTimeout(timer);resolve({error:String(error.code||'request-failed')})})
})}

// An operator-only queued check: no shell, arbitrary URL, credentials, or writes.
export async function diagnosePrivateBrowser(dataDir,source,{initialize=googleBrowser,connect=connectLocalBrowser,send=fetch,resolve=lookup,probeIPv4=loginIPv4,endpoint=googleCdp,timeout=50000}={}) {
 if(source!=='brightspace')throw Error('Unsupported browser diagnostic source.')
 const result={source,profile:new URL(endpoint).port==='9222'?'legacy':'stable',checks:[],network:[]},started=Date.now()
 const record=value=>{if(result.network.length<20)result.network.push(value)}
 const host=value=>{try{return new URL(value).hostname}catch{return ''}}
 let addresses=[]
 try{addresses=await browserDeadline(resolve('shibboleth.nyu.edu',{all:true}),5000);record({kind:'dns',host:'shibboleth.nyu.edu',addresses:addresses.slice(0,10).map(row=>row.address)})}catch{record({kind:'dns',host:'shibboleth.nyu.edu',error:'lookup-failed'})}
 const candidates=addresses.filter(row=>row.family===4).slice(0,3)
 await Promise.all((candidates.length?candidates:[{}]).map(async({address})=>record({kind:'ipv4',host:'shibboleth.nyu.edu',...(address?{address}:{}),...await probeIPv4(address)})))
 try{const response=await send('https://shibboleth.nyu.edu/',{signal:AbortSignal.timeout(8000),redirect:'manual'});record({kind:'http-root',host:'shibboleth.nyu.edu',status:response.status});await response.body?.cancel().catch(()=>{})}catch(error){record({kind:'http-root',host:'shibboleth.nyu.edu',error:String(error.cause?.code||error.code||error.name||'request-failed').slice(0,100)})}
 let target=sources[source]
 try{
  for(let hop=0;hop<4;hop++){
   const at=Date.now(),response=await send(target,{signal:AbortSignal.timeout(8000),redirect:'manual'})
   if(!hop)result.checks.push({step:'site-http',ok:response.status>=200&&response.status<400,status:response.status,milliseconds:Date.now()-at})
   record({kind:'http',host:host(target),status:response.status})
   const location=response.headers.get('location');await response.body?.cancel().catch(()=>{})
   if(response.status<300||response.status>=400||!location)break
   const next=new URL(location,target);record({kind:'redirect',host:next.hostname})
   if(next.protocol!=='https:'||next.username||next.password||!(next.hostname==='nyu.edu'||next.hostname.endsWith('.nyu.edu')))break
   target=next.href
  }
 }catch(error){result.checks.push({step:'site-http',ok:false});record({kind:'http-failure',host:host(target),error:String(error.cause?.code||error.code||error.name||'request-failed').slice(0,100)})}
 try{
  const response=await send(endpoint+'/json/version',{signal:AbortSignal.timeout(3000),redirect:'error'})
  result.checks.push({step:'discovery',ok:response.ok,status:response.status,milliseconds:Date.now()-started})
 }catch{result.checks.push({step:'discovery',ok:false,milliseconds:Date.now()-started})}
 let connection,page,finished=false,step='initialization'
 try{
  const inspect=async()=>{
  await initialize(dataDir)
  if(finished)return
  step='connection'
  connection=await connect(endpoint)
  if(finished){await connection.close().catch(()=>{});return}
  result.checks.push({step:'connection',ok:true})
  step='new-page'
  page=await connection.contexts()[0].newPage()
  if(finished){await page.close().catch(()=>{});return}
  page.on?.('request',request=>{if(request.isNavigationRequest())record({kind:'browser-request',host:host(request.url())})})
  page.on?.('response',response=>{if(response.request().isNavigationRequest())record({kind:'browser-response',host:host(response.url()),status:response.status()})})
  page.on?.('requestfailed',request=>{if(request.isNavigationRequest())record({kind:'browser-failure',host:host(request.url()),error:(request.failure()?.errorText?.match(/net::[A-Z_]+/)||['navigation-failed'])[0]})})
  step='navigation'
  try{await page.goto(sources[source],{waitUntil:'domcontentloaded',timeout:30000})}
  catch(error){
   // A slow deferred script can hold DOMContentLoaded after the authenticated
   // document is visible. Verify the actual page rather than inferring logout.
   if(!/Timeout.*exceeded/i.test(error.message||''))throw error
   result.checks.push({step:'navigation',ok:false})
  }
  let text
  try{text=await page.locator('body').innerText({timeout:10000})}
  catch(error){
   // Compare the renderer directly with Playwright's frame model. Return only
   // document metadata and sign-in indicators, never the actual page contents.
   const context=connection.contexts()[0]
   if(context.newCDPSession){
    let session
    try{
     session=await context.newCDPSession(page)
     const raw=await browserDeadline(session.send('Runtime.evaluate',{expression:"({host:location.hostname,readyState:document.readyState,bodyCharacters:document.body?.innerText?.length||0,hasCourses:/My Courses|Select a course|Course Selector|Log Out|Logout/i.test(document.body?.innerText||''),needsLogin:!!document.querySelector('input[type=password]')})",returnByValue:true}),3000)
     result.rawDocument=raw.result?.value
    }catch{/* The renderer may itself be unresponsive. */}
    finally{await session?.detach().catch(()=>{})}
   }
   throw error
  }
  const url=new URL(page.url()),expected=new URL(sources[source])
  const signIn=await page.locator('input[type=password]:visible').count()>0||/\/login(?:\/|$)/i.test(url.pathname)
  const authenticated=url.hostname===expected.hostname&&!signIn&&/My Courses|Select a course|Course Selector|Log Out|Log out|Logout/i.test(text)
  result.checks.push({step:'authenticated-page-read',ok:authenticated,host:url.hostname,title:await page.title(),bodyCharacters:text.length,needsLogin:signIn})
  step='reconnect'
  await browserDeadline(connection.close(),1000);connection=await connect(endpoint)
  if(finished){await connection.close().catch(()=>{});return}
  result.checks.push({step:'reconnect',ok:true})
  result.ok=authenticated
  }
  await browserDeadline(inspect(),timeout)
 }catch(error){result.ok=false;result.failedStep=step;result.finalHost=page?host(page.url()):undefined;result.error=String(error.message||error).slice(0,500)}
 finally{finished=true;await browserDeadline(page?.close()||Promise.resolve(),1000).catch(()=>{});await browserDeadline(connection?.close()||Promise.resolve(),1000).catch(()=>{})}
 result.milliseconds=Date.now()-started
 return result
}
