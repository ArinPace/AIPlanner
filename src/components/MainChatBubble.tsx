import {usesPhoneLayout} from '../lib/platform'
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {SubscriptionChatView} from './SubscriptionChatView'
import {CloseIcon} from './Icons'
export function MainChatBubble({username,open,onOpenChange,blocked=false}:{username:string;open:boolean;blocked?:boolean;onOpenChange:(open:boolean)=>void}){
 const [desktop,setDesktop]=useState(()=>!usesPhoneLayout()&&matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)').matches)
 useEffect(()=>{const media=matchMedia('(min-width:700px) and (any-hover:hover) and (any-pointer:fine)'),update=()=>setDesktop(!usesPhoneLayout()&&media.matches);media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[])
 const dialog=useRef<HTMLDialogElement>(null),launcher=useRef<HTMLButtonElement>(null)
 const [viewport,setViewport]=useState(()=>window.innerWidth)
 const widthKey='planner-main-chat-width:'+username
 const [width,setWidth]=useState(()=>{try{const saved=Number(localStorage.getItem(widthKey));if(Number.isFinite(saved)&&saved>=280)return saved}catch{}return Math.min(420,window.innerWidth*.45)})
 const maximumWidth=Math.max(280,viewport-120),chatWidth=Math.round(Math.max(280,Math.min(maximumWidth,width)))
 const widthDrag=useRef<{x:number;width:number}|null>(null)
 const rememberWidth=(value:number)=>{const next=Math.round(Math.max(280,Math.min(maximumWidth,value)));setWidth(next);try{localStorage.setItem(widthKey,String(next))}catch{}}
 useEffect(()=>{const resize=()=>setViewport(window.innerWidth);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[])
 useLayoutEffect(()=>{const shell=dialog.current?.closest<HTMLElement>('.app-shell');if(!shell||!desktop)return;shell.style.setProperty('--main-chat-width',chatWidth+'px');return()=>{shell.style.removeProperty('--main-chat-width')}},[desktop,chatWidth])

 const [height,setHeight]=useState<number|null>(null),[offset,setOffset]=useState(0),[closing,setClosing]=useState(false)
 const drag=useRef<{y:number;height:number}|null>(null),closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null),closeRef=useRef(onOpenChange);closeRef.current=onOpenChange
 const dismiss=useCallback(()=>{if(desktop){closeRef.current(false);return}if(closeTimer.current)return;setClosing(true);setOffset((dialog.current?.offsetHeight||window.innerHeight)+48);closeTimer.current=setTimeout(()=>{closeTimer.current=null;closeRef.current(false)},window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:240)},[desktop])
 useEffect(()=>()=>{if(closeTimer.current)clearTimeout(closeTimer.current)},[])
 useEffect(()=>{if(open){setClosing(false);setOffset(0)}else{drag.current=null;if(closeTimer.current){clearTimeout(closeTimer.current);closeTimer.current=null}}},[open])
 useEffect(()=>{const node=dialog.current;if(!node)return;if(open){if(node.open)node.close();if(desktop)node.show();else node.showModal()}else if(node.open){node.close();launcher.current?.focus()}},[open,desktop])
 useEffect(()=>{if(!open||!desktop||blocked)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog:modal')){event.preventDefault();dismiss()}};document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape)},[open,desktop,blocked,dismiss])

 return <><button ref={launcher} type="button" className="main-ai-bubble" disabled={blocked} aria-label="Open Main Chat" aria-haspopup="dialog" aria-expanded={open} onClick={()=>onOpenChange(!open)}><span className="flow-chat-logo" style={{width:44,height:44}} aria-hidden="true"/></button>
 <dialog id="flow-main-chat" inert={blocked} ref={dialog} className={"main-ai-sheet"+(closing?" is-closing":"")} style={{...(desktop||height===null?{}:{height}),...(!desktop&&offset?{transform:`translateY(${offset}px)`}:{})}} aria-label="Main Chat" onCancel={event=>{event.preventDefault();dismiss()}} onClick={event=>{if(event.target===dialog.current){const rect=dialog.current.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dismiss()}}}>
 <div className="main-ai-sheet-top"><button type="button" className="main-ai-handle" role="slider" aria-label="Resize chat sheet" aria-orientation="vertical" aria-valuemin={220} aria-valuemax={Math.max(220,window.innerHeight-64)} aria-valuenow={Math.round(height??window.innerHeight*.78)} onPointerDown={event=>{event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);drag.current={y:event.clientY,height:dialog.current!.getBoundingClientRect().height}}} onPointerMove={event=>{if(!drag.current)return;const proposed=drag.current.height+drag.current.y-event.clientY;setHeight(Math.max(220,Math.min(window.innerHeight-64,proposed)));setOffset(Math.max(0,220-proposed))}} onPointerUp={event=>{if(drag.current){const distance=event.clientY-drag.current.y,proposed=drag.current.height-distance;if(proposed<220||distance>drag.current.height*.3)dismiss();else setOffset(0)}drag.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}} onPointerCancel={()=>{drag.current=null;setOffset(0)}} onKeyDown={event=>{if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();setHeight(current=>Math.max(220,Math.min(window.innerHeight-64,event.key==='Home'?220:event.key==='End'?window.innerHeight-64:(current??dialog.current!.offsetHeight)+(event.key==='ArrowUp'?40:-40))))}}}/><div><span className="main-ai-identity"><span aria-hidden="true"><span className="flow-chat-logo" style={{width:24,height:24}} aria-hidden="true"/></span> Main Chat</span><button type="button" className="icon-btn" aria-label="Close Main Chat" onClick={dismiss}><CloseIcon/></button></div></div>
 <SubscriptionChatView key={username} username={username} active={open} sidebar={false} setSidebar={()=>{}}/>
 </dialog>
 {desktop&&open&&<div className="main-ai-resize" role="separator" tabIndex={blocked?-1:0} aria-label="Resize chat width" aria-controls="flow-main-chat" aria-disabled={blocked||undefined} aria-orientation="vertical" aria-valuemin={280} aria-valuemax={maximumWidth} aria-valuenow={chatWidth} aria-valuetext={chatWidth+' pixels'} title="Drag left to widen chat. Double-click to expand."
 onPointerDown={event=>{if(blocked||event.button!==0)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);widthDrag.current={x:event.clientX,width:chatWidth}}}
 onPointerMove={event=>{if(!widthDrag.current)return;setWidth(Math.max(280,Math.min(maximumWidth,widthDrag.current.width+widthDrag.current.x-event.clientX)))}}
 onPointerUp={event=>{if(widthDrag.current)rememberWidth(widthDrag.current.width+widthDrag.current.x-event.clientX);widthDrag.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}}
 onPointerCancel={()=>{widthDrag.current=null}}
 onLostPointerCapture={()=>{widthDrag.current=null}}
 onDoubleClick={()=>{if(!blocked)rememberWidth(chatWidth>viewport*.7?Math.min(420,viewport*.45):viewport*.85)}}
 onKeyDown={event=>{if(blocked||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();rememberWidth(event.key==='Home'?280:event.key==='End'?maximumWidth:chatWidth+(event.key==='ArrowLeft'?40:-40))}}/>}
 </>
}
