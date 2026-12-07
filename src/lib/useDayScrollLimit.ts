import {useEffect,type RefObject} from 'react'

/** A single touch/trackpad gesture may enter only the immediately adjacent day. */
export function useDayScrollLimit(ref:RefObject<HTMLElement|null>,enabled:boolean){
 useEffect(()=>{
  const node=ref.current;if(!node||!enabled)return
  let anchor:string|null=null,lastWheel=0
  const sections=()=>[...node.querySelectorAll<HTMLElement>('[data-calendar-day]')]
  function begin(){
   const top=node!.getBoundingClientRect().top+1
   anchor=sections().find(section=>section.getBoundingClientRect().bottom>top)?.dataset.calendarDay||null
  }
  function touch(event:TouchEvent){if(event.touches.length===1)begin();else anchor=null}
  function wheel(event:WheelEvent){
   if(event.ctrlKey||event.metaKey){anchor=null;return}
   if(Math.abs(event.deltaY)<=Math.abs(event.deltaX))return
   const now=event.timeStamp||performance.now();if(now-lastWheel>220||!anchor)begin();lastWheel=now
  }
  function scroll(){
   if(!anchor)return
   const days=sections(),index=days.findIndex(section=>section.dataset.calendarDay===anchor)
   if(index<0){anchor=null;return}
   const top=node!.getBoundingClientRect().top,first=days[Math.max(0,index-1)],last=days[Math.min(days.length-1,index+1)]
   const minimum=node!.scrollTop+first.getBoundingClientRect().top-top
   const maximum=node!.scrollTop+last.getBoundingClientRect().bottom-top-2
   const target=Math.max(0,Math.min(maximum,Math.max(minimum,node!.scrollTop)))
   if(Math.abs(target-node!.scrollTop)>.5)node!.scrollTop=target
  }
  const zoom=()=>{anchor=null}
  node.addEventListener('touchstart',touch,{passive:true});node.addEventListener('wheel',wheel,{passive:true});node.addEventListener('scroll',scroll,{passive:true});node.addEventListener('gesturestart',zoom)
  return()=>{node.removeEventListener('touchstart',touch);node.removeEventListener('wheel',wheel);node.removeEventListener('scroll',scroll);node.removeEventListener('gesturestart',zoom)}
 },[ref,enabled])
}
