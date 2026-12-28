import {useEffect,useRef,useState} from 'react'
import {nativeRequest} from '../lib/platform'
export function LiveCodexChat({account,chatId,url,active,onConnect}:{account:string;chatId?:string;url?:string|null;active:boolean;onConnect:()=>void}){
 const host=useRef<HTMLDivElement>(null)
 const connect=useRef(onConnect);connect.current=onConnect
 const [error,setError]=useState('')
 useEffect(()=>{
  const openConnections=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.account===account&&detail?.chatId===chatId)connect.current()}
  window.addEventListener('planner-live-chat-connect',openConnections)
  return()=>{window.removeEventListener('planner-live-chat-connect',openConnections);}
 },[account,chatId])
 useEffect(()=>{
  if(!active||!chatId||!url)return
  let stopped=false,frame=0
  const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const r=host.current?.getBoundingClientRect();if(stopped||!r)return;void nativeRequest({action:'chatGPTLiveChat',account,chatId,url,visible:true,rect:{x:r.x,y:r.y,width:r.width,height:r.height},viewportWidth:innerWidth}).then(()=>{if(!stopped)setError('')}).catch(e=>{if(!stopped)setError(e instanceof Error?e.message:'Could not open live chat.')})})}
  const observer=new ResizeObserver(update);if(host.current)observer.observe(host.current);window.addEventListener('resize',update);window.addEventListener('planner-native-session-closed',update);update()
  return()=>{stopped=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('planner-native-session-closed',update);void nativeRequest({action:'chatGPTLiveChat',account,visible:false}).catch(()=>{})}
 },[account,chatId,url,active])
 return <div ref={host} className="live-codex-chat" aria-label="Live Codex conversation">{error?<p role="alert">{error}</p>:!url?<p>Preparing your Codex conversation…</p>:null}</div>
}
