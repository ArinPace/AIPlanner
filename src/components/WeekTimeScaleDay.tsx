import type {CSSProperties,ReactNode} from 'react'
import type {Occurrence} from '../types'
import {addDays,formatHour,formatTimeCompact} from '../lib/dates'
import {timelineBounds} from '../lib/dayTimeline'
import {layoutTimeCards} from '../lib/timeLayout'
import {freeTimeGaps,isFreeTimeRow} from '../lib/freeTime'
export function WeekTimeScaleDay({day,items,zoom,showFreeTime,hidden,open,childrenFor,renderCard,onSelect}:{day:Date;items:Occurrence[];zoom:number;showFreeTime:boolean;hidden:(item:Occurrence)=>boolean;open:(item:Occurrence)=>boolean;childrenFor:(item:Occurrence)=>Occurrence[];renderCard:(item:Occurrence,nested?:boolean)=>ReactNode;onSelect:(item:Occurrence)=>void}){
 const pixels=180*zoom/60
 const busy=items.filter(item=>!item.event.allDay&&!item.event.reminder&&!isFreeTimeRow(item))
 const completed=items.filter(item=>!item.event.allDay&&!item.event.reminder&&isFreeTimeRow(item)&&item.event.title.toLowerCase()!=='free time')
 const placed=layoutTimeCards(busy.map(item=>{const bounds=timelineBounds(item,day);return {item,top:bounds.start,bottom:bounds.end}}))
 const lanes=Math.max(1,...placed.map(item=>item.cols)),heights=Array.from({length:lanes},(_,lane)=>placed.some(row=>row.col===lane&&row.item.event.eventKind==='folder'&&open(row.item))?212:104)
 const laneTop=(lane:number)=>56+heights.slice(0,lane).reduce((a,b)=>a+b,0),height=56+heights.reduce((a,b)=>a+b,0)
 function contentRows(item:Occurrence):Occurrence[]{const rows=childrenFor(item);const start=item.start<day?day:item.start,end=item.end>addDays(day,1)?addDays(day,1):item.end;return [...rows,...(showFreeTime?freeTimeGaps(rows,start,end):[])].sort((a,b)=>a.start.getTime()-b.start.getTime()).flatMap(child=>[child,...(child.event.eventKind==='folder'&&open(child)?contentRows(child):[])])}
 const gaps=showFreeTime?freeTimeGaps(busy,day,addDays(day,1)):[]
 return <div className="week-scale-day">
  {items.some(item=>item.event.allDay&&!hidden(item))&&<div className="week-scale-all-day-strip">{items.filter(item=>item.event.allDay&&!hidden(item)).map(item=><div key={item.event.id}>{renderCard(item)}</div>)}</div>}
  {completed.length>0&&<details className="week-scale-history"><summary>Completed ({completed.length})</summary><div>{completed.filter(item=>!hidden(item)).map(item=><div key={item.event.id}>{renderCard(item)}</div>)}</div></details>}
  <div className="week-scale-scroll" data-ignore-week-swipe tabIndex={0} aria-label="Hourly week timeline">
   <div className="week-scale-track" style={{width:1440*pixels,height} as CSSProperties}>
    {Array.from({length:24},(_,hour)=><div key={hour} className="week-scale-hour" style={{left:hour*60*pixels}}><span>{formatHour(hour)}</span></div>)}
    {gaps.map(item=>{const bounds=timelineBounds(item,day);return <button key={item.event.id} className="week-scale-free" style={{left:bounds.start*pixels,width:(bounds.end-bounds.start)*pixels,top:56,height:96}} title={'Free time · '+formatTimeCompact(item.start)+'–'+formatTimeCompact(item.end)} onClick={()=>onSelect(item)}><span>Free time</span></button>})}
    {placed.filter(row=>!hidden(row.item)).map(({item,top,bottom,col})=><div className="week-scale-event" data-week-scale-event={item.event.id} key={item.event.id+item.start.toISOString()} style={{left:top*pixels+2,width:Math.max(1,(bottom-top)*pixels-4),top:laneTop(col),height:96}}>
     {renderCard(item)}
     {item.event.eventKind==='folder'&&open(item)&&<div className="week-scale-folder-contents" data-ignore-week-swipe role="region" aria-label={item.event.title+' contents'} tabIndex={0}>{contentRows(item).filter(child=>!hidden(child)).map(child=><div key={child.event.id}>{renderCard(child,true)}</div>)}</div>}
    </div>)}
    {items.filter(item=>item.event.reminder&&!hidden(item)).map(item=><button key={item.event.id} className={'week-scale-reminder'+(timelineBounds(item,day).start>1260?' is-late':'')} style={{left:timelineBounds(item,day).start*pixels}} onClick={()=>onSelect(item)} title={item.event.title}><span>{formatTimeCompact(item.start)} · {item.event.title}</span></button>)}

   </div>
  </div>
 </div>
}
