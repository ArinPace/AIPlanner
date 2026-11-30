import {useEffect,useLayoutEffect,useRef,type RefObject} from 'react'
import {clampZoom,MIN_ZOOM,MAX_ZOOM} from './zoom'

type Gesture=Event&{scale:number;clientY?:number;clientX?:number}
type Anchor={host:HTMLElement;content:HTMLElement;fraction:number;y:number;x?:number;axis?:'x'}
/** Scale calendar intervals, leaving browser zoom and fixed-height folder rows alone. */
export function useCalendarPinch(nodeRef:RefObject<HTMLElement|null>,zoom:number,onZoom:(value:number)=>void,enabled=true){
 const current=useRef(zoom),change=useRef(onZoom),anchor=useRef<Anchor|null>(null)
 current.current=zoom;change.current=onZoom
 useLayoutEffect(()=>{
  const point=anchor.current;anchor.current=null
  if(!point?.content.isConnected)return
  if(point.axis==='x'){point.host.scrollLeft=point.fraction*point.content.scrollWidth-((point.x??0)-point.host.getBoundingClientRect().left);return}
  const rect=point.content.getBoundingClientRect()
  point.host.scrollTop+=rect.top+rect.height*point.fraction-point.y
 },[zoom])
 useEffect(()=>{
  const node=nodeRef.current;if(!enabled||!node)return
  let distance=0,startZoom=current.current,wheelZoom=current.current,lastWheel=0,gestureZoom=current.current,touching=false,gesturing=false
  const ignore=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest('input,textarea,select,[contenteditable="true"]'))
  function apply(value:number,target:EventTarget|null,y:number,x=0){
   const next=clampZoom(value);if(next===current.current)return
   const element=target instanceof Element?target:null
   const content=element?.closest<HTMLElement>('.day-clock,.time-body')
   const host=content?.closest<HTMLElement>('.time-scroll,.time-view-scroll')
   if(content&&host){const rect=content.getBoundingClientRect();anchor.current={content,host,y,fraction:(y-rect.top)/Math.max(1,rect.height)}}
   else{const horizontal=element?.closest<HTMLElement>('.week-scale-track,.week-event-strip');const scroll=horizontal?.classList.contains('week-event-strip')?horizontal:horizontal?.closest<HTMLElement>('.week-scale-scroll');if(horizontal&&scroll)anchor.current={content:horizontal,host:scroll,y,x,axis:'x',fraction:(scroll.scrollLeft+x-scroll.getBoundingClientRect().left)/Math.max(1,horizontal.scrollWidth)}}
   current.current=next;change.current(next)
  }
  function wheel(event:WheelEvent){
   if(!event.ctrlKey||ignore(event.target))return
   event.preventDefault();if(gesturing||touching)return
   const now=performance.now();if(now-lastWheel>180)wheelZoom=current.current
   lastWheel=now
   const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?node!.clientHeight:1)
   wheelZoom=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,wheelZoom*Math.exp(-delta*.008)))
   apply(wheelZoom,event.target,event.clientY,event.clientX)
  }
  const span=(event:TouchEvent)=>Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY)
  function touchStart(event:TouchEvent){
   if(event.touches.length!==2||ignore(event.target))return
   event.preventDefault();touching=true;distance=span(event);startZoom=current.current
  }
  function touchMove(event:TouchEvent){
   if(!touching||event.touches.length!==2||distance<=0)return
   event.preventDefault()
   apply(startZoom*span(event)/distance,event.target,(event.touches[0].clientY+event.touches[1].clientY)/2,(event.touches[0].clientX+event.touches[1].clientX)/2)
  }
  function touchEnd(event:TouchEvent){if(event.touches.length<2){touching=false;distance=0}}
  function gestureStart(event:Event){if(ignore(event.target))return;event.preventDefault();gesturing=true;gestureZoom=current.current}
  function gestureChange(event:Event){
   if(!gesturing)return
   event.preventDefault();if(touching)return
   const gesture=event as Gesture
   if(Number.isFinite(gesture.scale)&&gesture.scale>0)apply(gestureZoom*gesture.scale,event.target,gesture.clientY??node!.getBoundingClientRect().top+node!.clientHeight/2,gesture.clientX??node!.getBoundingClientRect().left+node!.clientWidth/2)
  }
  function gestureEnd(){gesturing=false}
  const options={passive:false}
  node.addEventListener('wheel',wheel,options);node.addEventListener('touchstart',touchStart,options);node.addEventListener('touchmove',touchMove,options);node.addEventListener('touchend',touchEnd);node.addEventListener('touchcancel',touchEnd)
  node.addEventListener('gesturestart',gestureStart,options);node.addEventListener('gesturechange',gestureChange,options);node.addEventListener('gestureend',gestureEnd)
  return()=>{node.removeEventListener('wheel',wheel);node.removeEventListener('touchstart',touchStart);node.removeEventListener('touchmove',touchMove);node.removeEventListener('touchend',touchEnd);node.removeEventListener('touchcancel',touchEnd);node.removeEventListener('gesturestart',gestureStart);node.removeEventListener('gesturechange',gestureChange);node.removeEventListener('gestureend',gestureEnd)}
 },[enabled,nodeRef])
}
