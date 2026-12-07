import {useLayoutEffect,useRef,useState} from 'react'
import {formatTimeCompact} from '../lib/dates'

/** Keep at least a whole title word before spending horizontal space on time. */
export function CompactEventTime({start,end,title}:{start:Date;end:Date;title:string}){
 const ref=useRef<HTMLElement>(null),[mode,setMode]=useState<'range'|'start'|'hidden'>('range')
 const from=formatTimeCompact(start),range=from+'–'+formatTimeCompact(end)
 useLayoutEffect(()=>{
  const node=ref.current,heading=node?.parentElement,strong=heading?.querySelector('strong')
  if(!node||!heading||!strong)return
  let context:CanvasRenderingContext2D|null=null
  const measure=()=>{
   if(!heading.closest('.is-inline-time')){setMode(current=>current==='range'?current:'range');return}
   context??=document.createElement('canvas').getContext('2d');if(!context)return
   const style=getComputedStyle(heading),font=getComputedStyle(strong),timeFont=getComputedStyle(node)
   const available=heading.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
   if(available<=0)return
   context.font=font.font||`${font.fontSize} ${font.fontFamily}`
   const first=title.trim().split(/\s+/)[0]||title,badge=strong.querySelector('.event-urgency-badge') as HTMLElement|null
   const minimum=context.measureText(first+'…').width+(badge?badge.offsetWidth+6:0)
   const reserve=Math.max(minimum,Math.min(context.measureText(title).width,available*.5))
   context.font=timeFont.font||`${timeFont.fontSize} ${timeFont.fontFamily}`
   const gap=parseFloat(style.columnGap)||0
   const next=context.measureText(range).width+gap+reserve<=available?'range':context.measureText(from).width+gap+reserve<=available?'start':'hidden'
   setMode(current=>current===next?current:next)
  }
  measure();const observer=new ResizeObserver(measure);observer.observe(heading)
  return()=>observer.disconnect()
 },[from,range,title])
 return <small ref={ref} data-time-mode={mode} style={mode==='hidden'?{display:'none'}:undefined}>{mode==='range'?range:from}</small>
}
