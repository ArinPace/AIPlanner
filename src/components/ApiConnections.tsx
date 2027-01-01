import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {WhoopConnection} from './WhoopConnection'
import {agentRequest,agentAction} from '../lib/agent'
import {isIPhoneApp,nativeRequest} from '../lib/platform'
import {CloseIcon} from './Icons'
type XStatus={configured:boolean;connected:boolean;needsReconnect:boolean;error:string|null}
export function ApiConnections({onClose}:{onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [status,setStatus]=useState<XStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[url,setUrl]=useState('')
 useEffect(()=>{
  dialog.current?.showModal();window.dispatchEvent(new CustomEvent('planner-api-connections',{detail:{open:true}}))
  let active=true
  const read=()=>void agentRequest<XStatus>('x').then(value=>{if(active)setStatus(value)}).catch(()=>{if(active)setError('Could not check X API access. Reopen this panel to retry.')})
  read();const timer=window.setInterval(read,5000);window.addEventListener('focus',read)
  return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',read);window.dispatchEvent(new CustomEvent('planner-api-connections',{detail:{open:false}}))}
 },[])
 async function connect(){
  setBusy(true);setError('')
  try{const result=await agentAction<{url:string}>('x',{action:'connect'});const target=new URL(result.url);if(target.origin!=='https://flowgetapp.vercel.app'||target.pathname!=='/api/flow-connect/x/start')throw Error('Invalid X authorization link.');setUrl(result.url);if(isIPhoneApp())await nativeRequest({action:'openExternalLink',url:result.url});else window.open(result.url,'_blank','noopener,noreferrer')}
  catch(e){setError(e instanceof Error?e.message:'Could not open X authorization.')}
  finally{setBusy(false)}
 }
 return createPortal(<dialog ref={dialog} className="api-connections-dialog" aria-label="API connections" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===dialog.current){const r=dialog.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose()}}}>
  <header className="files-dialog-head"><h2>API connections</h2><button type="button" className="icon-btn" aria-label="Close API connections" onClick={onClose}><CloseIcon/></button></header>
  <p className="quiet">Connect accounts for the Flow MCP. Saved API access works while your Mac is closed.</p>
  <section className="api-connection-card"><WhoopConnection/></section>
  <section className="api-connection-card"><div className="whoop-connection-heading"><span><strong>X API</strong><small>{!status?'Checking connection…':!status.configured?'App setup needed':status.needsReconnect?'Reconnect needed':status.connected?'Authorized':'Not connected'}</small></span><button type="button" disabled={busy||!status?.configured} onClick={()=>void connect()}>{busy?'Opening…':status?.connected?'Reconnect':'Connect'}</button></div>
   <p className="quiet">Read-only access through X’s API. X API credits and message-history limits apply; encrypted chats require additional key setup.</p>
   {status?.configured===false&&<p>Flow’s X developer app still needs configuring before sign-in is available.</p>}
   {status?.connected&&<button type="button" className="text-btn" disabled={busy} onClick={()=>{setBusy(true);void agentRequest('x',{method:'DELETE'}).then(()=>agentRequest<XStatus>('x')).then(setStatus).catch(()=>setError('Could not disconnect X.')).finally(()=>setBusy(false))}}>Disconnect X API</button>}
   {url&&!status?.connected&&<p><a href={url} target="_blank" rel="noreferrer">Continue X authorization</a></p>}
   {status?.error&&<p role="status">{({credits_required:'X requires API credits before data can be read.',rate_limited:'X is rate limiting requests. Retry later.',access_denied:'X denied API access. Check app permissions.',reconnect:'Reconnect X to renew access.'} as Record<string,string>)[status.error]||'X API needs another attempt.'}</p>}
  </section>{error&&<p role="alert" className="form-error">{error}</p>}
 </dialog>,document.body)
}
