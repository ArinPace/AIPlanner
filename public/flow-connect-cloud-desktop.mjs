// Flow Connect cloud desktop sign-in. AGPL-3.0-only; see ../selfhost/LICENSE.
// Both the visible browser and connector run on THIS machine. No session export.
import {mkdir,chmod,access} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {FlowConnectTaskRuntime} from './task-runtime.mjs'

export function localOrigin(raw){
 const url=new URL(raw)
 if(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Flow Connect must use a loopback URL on this machine.')
 return url.origin
}
export function acceptsDesktopAction(source,portal,origin,input){
 return source.page===portal&&source.frame===portal.mainFrame()&&new URL(source.frame.url()).origin===origin&&input?.action==='connectX'&&Object.keys(input).length===1
}
export async function attachCloudDesktop(context,{desktopToken,base='http://localhost:8787',pollMs=2000}={}){
 const origin=localOrigin(base)
 if(!/^[a-f0-9]{64}$/.test(desktopToken||''))throw Error('Flow Connect private desktop configuration is unavailable.')
 const request=async(endpoint,value)=>{
  const options={headers:{Authorization:'Bearer '+desktopToken},timeout:60000,maxRedirects:0}
  const response=value===undefined?await context.request.get(origin+endpoint,options):await context.request.post(origin+endpoint,{...options,data:value})
  if(![200,303].includes(response.status()))throw Error('The local Flow Connect service rejected this step.')
  return response
 }
 const bootstrap=await request('/desktop/session',{})
 const sessionCookie=(await context.cookies(origin)).find(cookie=>cookie.name==='connectchats_session')
 if(bootstrap.status()!==303||!sessionCookie)throw Error('Flow Connect did not authenticate the browser. Verify the local desktop endpoint and its private FLOW_DESKTOP_TOKEN; do not create a passkey or display the token.')
 await context.addInitScript(({origin})=>{
  if(location.origin!==origin)return
  const host={postMessage:input=>window.flowConnectDesktopAction(input).catch(()=>window.flowConnectResult?.('Could not open X sign-in on this desktop. Reopen Flow Connect to retry.'))}
  window.webkit={messageHandlers:{flowConnect:host}}
 },{origin})
 const portal=await context.newPage()
 let login=null,submitting=false,checking=false,closed=false
 const notice=async message=>{if(!portal.isClosed())await portal.evaluate(value=>window.flowConnectResult?.(value),message).catch(()=>{})}
 await context.exposeBinding('flowConnectDesktopAction',async(source,input)=>{
  if(!acceptsDesktopAction(source,portal,origin,input))throw Error('Unsupported desktop action.')
  submitting=false
  if(login&&!login.isClosed()){await login.bringToFront();return}
  login=await context.newPage()
  login.once('close',()=>{if(!submitting)void notice('X sign-in closed. Click Connect to try again.')})
  await login.goto('https://x.com/i/flow/login',{waitUntil:'domcontentloaded',timeout:60000}).catch(()=>{})
  await login.bringToFront()
 })
 await portal.goto(origin,{waitUntil:'domcontentloaded'})
 if(await portal.locator('[data-passkey]').count())await portal.reload({waitUntil:'domcontentloaded'})
 if(await portal.locator('[data-passkey]').count())throw Error('Flow Connect opened an unauthenticated portal. Verify that this browser uses the same localhost service and authenticated session. Do not enter an X password or PIN in the passkey page.')
 await portal.bringToFront()
 const timer=setInterval(async()=>{
  if(closed||checking||submitting||!login||login.isClosed())return
  checking=true
  try{
   const current=new URL(login.url())
   if(current.protocol!=='https:'||current.hostname!=='x.com'||current.pathname.includes('/flow/'))return
   const cookies=Object.fromEntries((await context.cookies('https://x.com')).filter(c=>['auth_token','ct0'].includes(c.name)&&['x.com','.x.com'].includes(c.domain)).map(c=>[c.name,c.value]))
   if(!cookies.auth_token||!cookies.ct0)return
   submitting=true
   // Private data travels only to loopback on this same cloud machine.
   await request('/desktop/x/session',{cookies})
   await login.close();login=null
   await portal.goto(origin+'/?add=x#app-x',{waitUntil:'domcontentloaded'})
   await portal.bringToFront()
   const state=await (await request('/desktop/status')).json()
   await notice(state.connected?'X connected on this cloud machine.':state.pending?'Continue the requested X Chat PIN or verification step in Flow Connect.':'X sign-in was submitted. Wait for the connection status before starting a task.')
  }catch{
   submitting=true
   if(login&&!login.isClosed())await login.close().catch(()=>{});login=null
   await portal.goto(origin+'/?add=x#app-x',{waitUntil:'domcontentloaded'}).catch(()=>{})
   await portal.bringToFront().catch(()=>{})
   await notice('X sign-in could not finish. Continue any requested verification in Flow Connect, or click Connect to retry.')
  }
  finally{checking=false}
 },pollMs)
 context.once('close',()=>{closed=true;clearInterval(timer)})
 return {portal,stop:()=>{closed=true;clearInterval(timer)}}
}
export async function startCloudDesktop(){
 if(process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY)throw Error('Open the cloud desktop first. A visible display is required for private sign-in.')
 const runtime=new FlowConnectTaskRuntime({connectWaitMs:0});await runtime.ensure()
 const directory=fileURLToPath(new URL('.',import.meta.url)),profile=path.join(directory,'.desktop-profile')
 await mkdir(profile,{recursive:true,mode:0o700});await chmod(profile,0o700)
 const candidates=process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']:['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser','/opt/google/chrome/chrome']
 let executablePath
 for(const candidate of candidates){try{await access(candidate);executablePath=candidate;break}catch{}}
 if(!executablePath)throw Error('A supported Chrome or Chromium installation is required on this desktop.')
 const {chromium}=await import('playwright-core')
 let context
 try{context=await chromium.launchPersistentContext(profile,{executablePath,headless:false,chromiumSandbox:true,viewport:null,args:['--window-size=1024,800']})}catch{throw Error('Flow Connect could not open its browser. Close any existing Flow Connect sign-in window and verify the cloud desktop is available.')}
 try{await attachCloudDesktop(context,{desktopToken:runtime.desktopToken})}catch(error){await context.close();throw error}
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{void context.close()})
 console.log('Flow Connect is open on this cloud desktop. Click Connect and sign in privately in its X window. No paid X API is used.')
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))startCloudDesktop().catch(error=>{const message=error instanceof Error&&/^Flow Connect (did not authenticate the browser|opened an unauthenticated portal)\./.test(error.message)?error.message:'Flow Connect cloud sign-in could not start. Check the visible desktop, prepared local service and private flow/.env configuration. No credentials were printed or transferred to another machine.';console.error(message);process.exitCode=1})
