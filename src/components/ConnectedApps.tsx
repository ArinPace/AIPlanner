import {nativeRequest} from '../lib/platform'
import {EightSleepConnection} from './EightSleepConnection'
import {GmailAccounts} from './GmailAccounts'
import type {ChatAppAccount} from '../lib/chatAppAccounts'
import {WhoopConnection} from './WhoopConnection'
import {useState,type ReactNode} from 'react'
import {VM_SOURCES,type VmSource,type VmState} from '../lib/vm'
import {GoogleCalendarAccounts} from './GoogleCalendarAccounts'
function AppIcon({app}:{app:string}){
 const icon=app==='brightspace'||app==='albert'?'nyu':app
 return <span className="connected-app-icon"><img src={'/app-icons/'+icon+(['gmail','calendar'].includes(icon)?'.ico':['nyu','whatsapp'].includes(icon)?'.svg':'.png')} width="32" height="32" alt="" aria-hidden="true"/></span>
}
export function ConnectedApps({signedIn,checking,native,google,gmailAccounts,sites,onSession,onSource,onGmailAccount,refresh}:{signedIn:boolean;checking:boolean;native:boolean;google:VmState['google'];gmailAccounts?:ChatAppAccount[];sites?:VmState['settings']['sites'];onGmailAccount:(add:boolean)=>void;onSession:()=>void;onSource:(source:VmSource)=>void;refresh:()=>Promise<void>}){
 const [calendarOpen,setCalendarOpen]=useState(false)
 const [connectionError,setConnectionError]=useState('')
 const openSource=(source:VmSource)=>{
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
 return <div className="connected-apps">{connectionError&&<p role="alert">{connectionError}</p>}<p className="quiet">Website access is verified separately in this chat. Saved connections can require sign-in again.</p>{groups.map(group=>section(group.title,group.title==='Calendars'?calendars:<>{group.title==='Messaging'&&<div className="connected-app-row"><AppIcon app="chatgpt"/><span><strong>ChatGPT</strong><small>{signedIn?'Connected':checking?'Checking session…':'Sign-in needed'}</small></span><button type="button" onClick={onSession}>{signedIn?'Manage':'Connect'}</button></div>}{group.title==='Messaging'&&<GmailAccounts accounts={gmailAccounts} native={native} onAdd={()=>onGmailAccount(true)} onManage={()=>onGmailAccount(true)}/>} {group.apps.map(app=>app==='eightsleep'?<EightSleepConnection key={app}/>:app==='whoop'?<div className="connected-app-row" key={app}><AppIcon app={app}/><WhoopConnection/></div>:<div className="connected-app-row" key={app}><AppIcon app={app}/><span><strong>{VM_SOURCES[app].name}</strong><small>{app==='gmail'?(gmailAccounts?.some(account=>account.readVerified)?'Connected':'Not connected'):sites===undefined?'Checking connection…':sites[app]?.ready?'Previously verified':sites[app]?'Sign-in needed':'Not connected'}</small></span><button type="button" disabled={!native} onClick={()=>openSource(app)}>{app==='gmail'&&gmailAccounts?.some(account=>account.readVerified)?'Manage':'Connect'}</button></div>)}</>))}</div>
}
