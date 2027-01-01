import {nativeRequest} from '../lib/platform'
import {flowConnectRequest} from '../lib/api'
import {EightSleepConnection} from './EightSleepConnection'
import {GmailAccounts} from './GmailAccounts'
import type {ChatAppAccount} from '../lib/chatAppAccounts'
import {WhoopConnection} from './WhoopConnection'
import {useEffect,useState,type ReactNode} from 'react'
import {VM_SOURCES,type VmSource,type VmState} from '../lib/vm'
import {GoogleCalendarAccounts} from './GoogleCalendarAccounts'
function AppIcon({app}:{app:string}){
 const icon=app==='brightspace'||app==='albert'?'nyu':app
 return <span className="connected-app-icon"><img src={'/app-icons/'+icon+(['gmail','calendar'].includes(icon)?'.ico':['nyu','whatsapp'].includes(icon)?'.svg':'.png')} width="32" height="32" alt="" aria-hidden="true"/></span>
}
export function ConnectedApps({signedIn,checking,native,plannerMcp,onPlannerMcp,google,gmailAccounts,sites,onSession,onSource,onGmailAccount,refresh}:{signedIn:boolean;checking:boolean;native:boolean;plannerMcp?:{connected:boolean;serverUrl:string};onPlannerMcp:()=>void;google:VmState['google'];gmailAccounts?:ChatAppAccount[];sites?:VmState['settings']['sites'];onGmailAccount:(add:boolean)=>void;onSession:()=>void;onSource:(source:VmSource)=>void;refresh:()=>Promise<void>}){
 const [flowConnect,setFlowConnect]=useState<{available:boolean;running?:boolean;connected?:boolean;account?:string}|null>(null)
 useEffect(()=>{
  if(!native||!window.plannerNativeDesktop)return
  let active=true
  const check=()=>void nativeRequest<{available:boolean;running?:boolean;connected?:boolean;account?:string}>({action:'flowConnectStatus'}).then(async value=>{try{const cloud=await flowConnectRequest<{receiver:null|{id:string;online:boolean;state:{connected:boolean;account?:string}}}>();if(cloud.receiver)value={available:true,running:cloud.receiver.online,connected:cloud.receiver.state.connected,account:cloud.receiver.state.account};}catch{}if(active)setFlowConnect(value)}).catch(()=>{})
  check();const timer=window.setInterval(check,10000);return()=>{active=false;window.clearInterval(timer)}
 },[native])
 const openFlowConnect=()=>{setConnectionError('');void (async()=>{const cloud=await flowConnectRequest<{receiver:null|{id:string}}>();if(cloud.receiver&&window.flowConnectPair){await window.flowConnectPair(cloud.receiver.id)}else await nativeRequest({action:'openFlowConnect'})})().catch(()=>setConnectionError('Could not open Flow Connect. Open it from Applications.'))}
 const [calendarOpen,setCalendarOpen]=useState(false)
 const [connectionError,setConnectionError]=useState('')
 const openSource=(source:VmSource)=>{
  if(source==='x'&&flowConnect?.available){openFlowConnect();return}
  if(source==='gmail'){onGmailAccount(true);return}
  if(['slack','teams','drive'].includes(source)){
   setConnectionError('')
   void nativeRequest({action:'openExternalLink',url:'https://chatgpt.com/apps/'}).catch(()=>setConnectionError('Could not open ChatGPT apps. Open chatgpt.com/apps to manage this connection.'))
   return
  }
  onSource(source)
 }
 const groups:{title:string;apps:(VmSource|'eightsleep')[]}[]=[{title:'Messaging',apps:['gmail','slack','teams','discord','whatsapp']},{title:'Education',apps:['brightspace','gradescope','albert']},{title:'Calendars',apps:[]},{title:'Social media',apps:['instagram','x','linkedin']},{title:'Files',apps:['drive']},{title:'Health',apps:['whoop','eightsleep']}]
 const section=(title:string,children:ReactNode)=><section className="connected-app-group" key={title}><h3>{title}</h3>{children}</section>
 const calendars=<><div className="connected-app-row"><AppIcon app="calendar"/><span><strong>Google Calendar</strong><small>{google?.connected?'Connected · reading enabled':'Not connected'}</small></span><button type="button" onClick={()=>setCalendarOpen(value=>!value)}>{google?.connected?'Manage':'Connect'}</button></div><details open={calendarOpen} onToggle={e=>setCalendarOpen(e.currentTarget.open)} className="connected-calendar-details"><summary>Accounts & preferences</summary><GoogleCalendarAccounts google={google} refresh={refresh} compact/></details></>
 return <div className="connected-apps">{connectionError&&<p role="alert">{connectionError}</p>}<section className="connected-app-group"><h3>Planner tools</h3>{flowConnect?.available&&<div className="connected-app-row"><span className="connected-app-icon"><img src="/flow-icon.png" width="32" height="32" alt=""/></span><span><strong>Flow Connect</strong><small>{flowConnect.connected?'X connected'+(flowConnect.account?' · '+flowConnect.account:''):flowConnect.running?'X not connected':'Desktop service offline'}</small></span><button type="button" onClick={openFlowConnect}>Open</button></div>}<div className="connected-app-row"><span className="connected-app-icon"><img src="/flow-icon.png" width="32" height="32" alt=""/></span><span><strong>Flow Planner MCP</strong><small>{plannerMcp?.connected?'Connected':'Not connected'}</small></span><button type="button" disabled={!native} onClick={onPlannerMcp}>{plannerMcp?.connected?'Manage':'Connect'}</button></div>{!plannerMcp?.connected&&<details><summary>Connection details</summary><p>Add this MCP server in ChatGPT, then authorize your Flow account:</p><code>{plannerMcp?.serverUrl||'https://flowgetapp.vercel.app/api/mcp'}</code><p><button type="button" onClick={()=>void navigator.clipboard.writeText(plannerMcp?.serverUrl||'https://flowgetapp.vercel.app/api/mcp').catch(()=>setConnectionError('Select and copy the server URL above.'))}>Copy server URL</button></p></details>}</section><p className="quiet">Website access is verified separately in this chat. Saved connections can require sign-in again.</p>{groups.map(group=>section(group.title,group.title==='Calendars'?calendars:<>{group.title==='Messaging'&&<div className="connected-app-row"><AppIcon app="chatgpt"/><span><strong>ChatGPT</strong><small>{signedIn?'Connected':checking?'Checking session…':'Sign-in needed'}</small></span><button type="button" onClick={onSession}>{signedIn?'Manage':'Connect'}</button></div>}{group.title==='Messaging'&&<GmailAccounts accounts={gmailAccounts} native={native} onAdd={()=>onGmailAccount(true)} onManage={()=>onGmailAccount(true)}/>} {group.apps.map(app=>app==='eightsleep'?<EightSleepConnection key={app}/>:app==='whoop'?<div className="connected-app-row" key={app}><AppIcon app={app}/><WhoopConnection/></div>:<div className="connected-app-row" key={app}><AppIcon app={app}/><span><strong>{VM_SOURCES[app].name}</strong><small>{app==='gmail'?(gmailAccounts?.some(account=>account.readVerified)?'Connected':'Not connected'):app==='x'&&flowConnect?.available?(flowConnect.connected?'Connected':'Not connected'):sites?.[app]?.ready?'Connected':'Not connected'}</small></span><button type="button" disabled={!native} onClick={()=>openSource(app)}>{app==='gmail'&&gmailAccounts?.some(account=>account.readVerified)?'Manage':'Connect'}</button></div>)}</>))}</div>
}
