import {useEffect,useRef,useState} from 'react'
import {nativeRequest} from '../lib/platform'
export function LiveCodexChat({account,chatId,url,active,onConnect,setup=false,onSetupClose}:{account:string;chatId?:string;url?:string|null;active:boolean;onConnect:()=>void;setup?:boolean;onSetupClose?:()=>void}){
 const host=useRef<HTMLDivElement>(null)
 const connect=useRef(onConnect);connect.current=onConnect
 const [error,setError]=useState(''),[stage,setStage]=useState(''),[retry,setRetry]=useState(0)
 const [apiConnectionsOpen,setApiConnectionsOpen]=useState(false)
 useEffect(()=>{const changed=(event:Event)=>setApiConnectionsOpen((event as CustomEvent).detail?.open===true);window.addEventListener('planner-api-connections',changed);return()=>window.removeEventListener('planner-api-connections',changed)},[])
 useEffect(()=>{
  const openConnections=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.account===account&&detail?.chatId===chatId)connect.current()}
  window.addEventListener('planner-live-chat-connect',openConnections)
  return()=>{window.removeEventListener('planner-live-chat-connect',openConnections);}
 },[account,chatId])
 useEffect(()=>{
  if(!active||apiConnectionsOpen||(!setup&&(!chatId||!url)))return
  let stopped=false,frame=0,lastGeometry=''
  const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const r=host.current?.getBoundingClientRect();if(stopped||!r||r.width<=0||r.height<=0)return;const pixel=devicePixelRatio||1,round=(value:number)=>Math.round(value*pixel)/pixel,rect={x:round(r.x),y:round(r.y),width:round(r.width),height:round(r.height)},geometry=JSON.stringify([rect,innerWidth]);if(geometry===lastGeometry)return;lastGeometry=geometry;void nativeRequest({action:setup?'chatGPTMCPSettings':'chatGPTLiveChat',account,chatId,url,visible:true,rect,viewportWidth:innerWidth}).then(result=>{if(!stopped){setError('');setStage(String((result as {stage?:string})?.stage||''))}}).catch(e=>{lastGeometry='';if(!stopped)setError(e instanceof Error?e.message:'Could not open live chat.')})})}
  const restore=()=>{lastGeometry='';update()};const observer=new ResizeObserver(update);if(host.current)observer.observe(host.current);window.addEventListener('resize',update);window.addEventListener('planner-native-session-closed',restore);update()
  return()=>{stopped=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('planner-native-session-closed',restore);void nativeRequest({action:'chatGPTLiveChat',account,visible:false}).catch(()=>{})}
 },[account,chatId,url,active,setup,retry,apiConnectionsOpen])
 return <div className="live-codex-chat" aria-label={setup?'Connect Flow Planner MCP':'Live ChatGPT conversation'} style={setup?{display:'flex',flexDirection:'column'}:undefined}>{setup&&<div className="live-mcp-head"><button type="button" onClick={onSetupClose}>← Back to chat</button><strong>Connect Flow Planner MCP</strong></div>}<div ref={host} style={{flex:1,height:'100%',minHeight:0,position:'relative'}}>{error?<div role="alert"><p>{error}</p>{setup&&<button type="button" onClick={()=>setRetry(value=>value+1)}>Try again</button>}</div>:setup?<p role="status">{stage==='developer'?'Enable Developer mode in ChatGPT, then choose Create app.':stage?'Complete the setup below, then return to chat.':'Opening ChatGPT’s MCP setup…'}</p>:!url?<p>Preparing your ChatGPT conversation…</p>:null}</div></div>
}
