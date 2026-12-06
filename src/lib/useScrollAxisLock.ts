import {useEffect,type RefObject} from 'react'

/** Keep vertical scrolling native; deliberate horizontal gestures pan only days. */
export function useScrollAxisLock(ref:RefObject<HTMLElement|null>){
 useEffect(()=>{
  const node=ref.current;if(!node)return
  let gesture:{x:number;y:number;left:number;top:number;axis:'x'|'y'|null;snap:string}|null=null
  function finish(){
   const ended=gesture;gesture=null
   if(!ended)return
   node!.style.scrollSnapType=ended.snap
   if(ended.axis==='x'){
    const width=node!.querySelector('.week-column')?.getBoundingClientRect().width
    if(width)node!.scrollTo({left:Math.round(node!.scrollLeft/width)*width,top:ended.top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
   }
  }
  function start(event:TouchEvent){
   finish()
   if(event.touches.length!==1)return
   const touch=event.touches[0]
   node!.scrollTo({left:node!.scrollLeft,top:node!.scrollTop,behavior:'instant'})
   gesture={x:touch.clientX,y:touch.clientY,left:node!.scrollLeft,top:node!.scrollTop,axis:null,snap:node!.style.scrollSnapType}
  }
  function move(event:TouchEvent){
   if(!gesture)return
   if(event.touches.length!==1){finish();return}
   const dx=event.touches[0].clientX-gesture.x,dy=event.touches[0].clientY-gesture.y
   if(!gesture.axis){
    if(Math.hypot(dx,dy)<8)return
    // Favor vertical scrolling unless sideways movement is clearly intentional.
    gesture.axis=Math.abs(dx)>Math.abs(dy)*1.35?'x':'y'
    if(gesture.axis==='x')node!.style.scrollSnapType='none'
   }
   if(gesture.axis==='x'){
    if(event.cancelable)event.preventDefault()
    node!.scrollLeft=gesture.left-dx
    node!.scrollTop=gesture.top
   }
  }
  node.addEventListener('touchstart',start,{passive:true})
  node.addEventListener('touchmove',move,{passive:false})
  node.addEventListener('touchend',finish)
  node.addEventListener('touchcancel',finish)
  return()=>{node.removeEventListener('touchstart',start);node.removeEventListener('touchmove',move);node.removeEventListener('touchend',finish);node.removeEventListener('touchcancel',finish)}
 },[ref])
}
