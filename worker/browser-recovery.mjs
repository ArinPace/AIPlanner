import {readFile,readdir,stat,readlink} from 'node:fs/promises'
import path from 'node:path'
import {connectLocalBrowser} from './browser-cdp.mjs'
import {googleCdp} from './browser-routing.mjs'
export async function browserDeadline(operation,ms){let timer;try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Browser operation timed out.')),ms)})])}finally{clearTimeout(timer)}}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
// Only the service user's main Chrome process for this exact private profile.
// Never return command lines, cookies, or credentials, and never remove locks.
export async function ownedChromeProcesses(dataDir,{list=readdir,read=readFile,info=stat,link=readlink,uid=process.getuid?.()}={}){
 const profile=path.join(dataDir,'google-browser'),result=[]
 for(const entry of await list('/proc')){
  if(!/^\d+$/.test(entry))continue
  try{
   const root='/proc/'+entry,args=(await read(root+'/cmdline','utf8')).split('\0')
   if(!args.includes('--user-data-dir='+profile)||args.some(arg=>arg.startsWith('--type=')))continue
   if((await info(root)).uid!==uid||await link(root+'/exe')!=='/opt/google/chrome/chrome')continue
   const value=await read(root+'/stat','utf8'),fields=value.slice(value.lastIndexOf(')')+1).trim().split(/\s+/)
   if(fields[0]==='Z'||!/^\d+$/.test(fields[19]||''))continue
   result.push({pid:Number(entry),start:fields[19]})
  }catch{/* Processes can exit while /proc is being inspected. */}
 }
 return result
}
export async function probeChrome({connect=connectLocalBrowser,send=fetch}={}){
 let browser,page,httpOk=false
 try{
  httpOk=(await send(googleCdp+'/json/version',{signal:AbortSignal.timeout(2000),redirect:'error'})).ok
  if(!httpOk)return {ok:false,httpOk}
  browser=await connect(googleCdp,{timeout:5000})
  page=await browserDeadline(browser.contexts()[0].newPage(),3000)
  await browserDeadline(page.evaluate(()=>1),3000)
  return {ok:true,httpOk,pageCount:browser.contexts()[0].pages().length}
 }catch{return {ok:false,httpOk}}
 finally{await browserDeadline(page?.close()||Promise.resolve(),1000).catch(()=>{});await browserDeadline(browser?.close()||Promise.resolve(),1000).catch(()=>{})}
}
export async function recoverChrome({dataDir,disconnect,initialize,forceRestart=false,probe=probeChrome,discover=()=>ownedChromeProcesses(dataDir),signal=(pid,name)=>process.kill(pid,name),delay=pause}={}){
 const first=await probe()
 if(first.ok&&!forceRestart)return {ok:true,restarted:false}
 await delay(1000)
 const second=await probe()
 if(second.ok&&!forceRestart)return {ok:true,restarted:false,transient:true}
 const targets=await discover()
 if(targets.length>1||(!targets.length&&(first.httpOk||second.httpOk)))throw Error('Browser recovery could not identify one owned Chrome process. No process was stopped.')
 await disconnect()
 const same=async target=>(await discover()).some(row=>row.pid===target.pid&&row.start===target.start)
 for(const target of targets){
  if(!await same(target))throw Error('Chrome process changed before recovery. No process was stopped.')
  signal(target.pid,'SIGTERM')
  for(let i=0;i<20&&await same(target);i++)await delay(250)
  if(await same(target)){signal(target.pid,'SIGKILL');for(let i=0;i<8&&await same(target);i++)await delay(250)}
  if(await same(target))throw Error('The owned Chrome process did not stop. Its profile was preserved.')
 }
 await browserDeadline(initialize(dataDir),30000)
 const result=await probe()
 return {ok:result.ok,restarted:targets.length>0,started:targets.length===0,profilePreserved:true,...(Number.isInteger(first.pageCount)?{pagesBefore:first.pageCount}:{}),...(Number.isInteger(result.pageCount)?{pagesAfter:result.pageCount}:{})}
}
