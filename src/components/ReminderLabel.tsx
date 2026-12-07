import {useLayoutEffect,useRef,useState} from 'react'
export function ReminderLabel({time,title}:{time:string;title:string}){
 const ref=useRef<HTMLSpanElement>(null),[showTime,setShowTime]=useState(true)
 useLayoutEffect(()=>{
  const node=ref.current,parent=node?.parentElement;if(!node||!parent)return
  const context=document.createElement('canvas').getContext('2d');if(!context)return
  const measure=()=>{
   const style=getComputedStyle(node);context.font=style.font||`${style.fontSize} ${style.fontFamily}`
   const limit=parseFloat(style.maxWidth)
   const available=parent.classList.contains('week-scale-reminder')?(Number.isFinite(limit)?limit:220):Math.max(0,parent.clientWidth-24)
   if(available<=0)return
   const word=title.trim().split(/\s+/)[0]||title
   const minimum=context.measureText(word+'…').width
   const titleSpace=Math.max(minimum,Math.min(context.measureText(title).width,available*.5))
   const fits=context.measureText(time+' · ').width+titleSpace<=available
   setShowTime(current=>current===fits?current:fits)
  }
  measure();const observer=new ResizeObserver(measure);observer.observe(parent);observer.observe(node);return()=>observer.disconnect()
 },[time,title])
 return <span ref={ref} data-reminder-time={showTime?'visible':'hidden'}>{showTime&&<>{time} · </>}{title||'(No title)'}</span>
}
