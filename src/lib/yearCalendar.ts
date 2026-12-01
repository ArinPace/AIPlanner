import {expandEvent} from './recurrence.js'
import {addDays} from './dates.js'
import { PlannerDate as Date } from './timezone.js'
import type {Occurrence, Tag} from '../types.js'
import {DEFAULT_EVENT_COLOR, isEventVisible} from './colors.js'

// Occurrences are already expanded for the visible year, including recurrence.
export function yearDaySummary(day: Date, occurrences: Occurrence[], tags: Tag[], hiddenTagIds: Set<string>) {
  day=new Date(day)
  const start=new Date(day.getFullYear(),day.getMonth(),day.getDate())
  const end=new Date(day.getFullYear(),day.getMonth(),day.getDate()+1)
  const colors=new Map<string,Set<string>>()
  let count=0
  for(const item of occurrences) {
    if(item.start>=end || item.end<=start || !isEventVisible(item.event,hiddenTagIds))continue
    count++
    const visibleTags=item.event.tagIds.flatMap(id=>{
      const tag=tags.find(tag=>tag.id===id)
      return tag && !hiddenTagIds.has(id)?[tag]:[]
    })
    for(const tag of visibleTags.length?visibleTags:[{color:DEFAULT_EVENT_COLOR,name:'Untagged'}]) {
      if(!colors.has(tag.color))colors.set(tag.color,new Set())
      colors.get(tag.color)!.add(tag.name)
    }
  }
  return {count,segments:[...colors].map(([color,names])=>({color,label:[...names].join(', ')}))}
}

// Year view needs only root date/recurrence/tag metadata, never task bodies or
// the full folder occurrence tree used by the day/week editors.
export type YearIndicator=import('../types.js').CalendarEvent
export function yearIndicatorEvents(events:import('../types.js').CalendarEvent[]){
 const byId=new Map(events.map(event=>[event.id,event]))
 const compact=events.filter(event=>{const parent=event.folderId?byId.get(event.folderId):undefined;return !parent||parent.eventKind!=='folder'||Date.parse(event.start)<Date.parse(parent.start)||Date.parse(event.end)>Date.parse(parent.end)}).map(({id,start,end,allDay,reminder,eventKind,tagIds,recurrence,excludedStarts,inheritedExcludedStarts})=>({id,start,end,allDay,reminder,eventKind,tagIds,recurrence,excludedStarts,inheritedExcludedStarts,title:'',description:''}))
 const patterns=new Map<string,YearIndicator>()
 for(const event of compact){const {id:_id,...pattern}=event,key=JSON.stringify(pattern),prior=patterns.get(key);if(!prior)patterns.set(key,event)}
 return [...patterns.values()]
}
export function yearColorIndex(start:Date,end:Date,events:YearIndicator[],tags:Tag[],hiddenTagIds:Set<string>){
 const tagMap=new Map(tags.map(tag=>[tag.id,tag])),possible=new Set<string>()
 const candidates=events.filter(event=>isEventVisible(event,hiddenTagIds)).flatMap(event=>{
  const from=Date.parse(event.start),to=Date.parse(event.end),recurrence=event.recurrence
  if(from>=+end||recurrence.frequency==='none'&&to<=+start)return []
  if(recurrence.until&&+new Date(recurrence.until+'T23:59:59')+Math.max(0,to-from)<+start)return []
  const visible=event.tagIds.flatMap(id=>{const tag=tagMap.get(id);return tag&&!hiddenTagIds.has(id)?[tag]:[]})
  const palette=visible.length?visible:[{color:DEFAULT_EVENT_COLOR,name:'Untagged'}]
  palette.forEach(tag=>possible.add(tag.color))
  return [{event,from,to,palette,lookback:Math.max(1,Math.ceil((to-from)/86400000)),once:recurrence.frequency==='none',intervals:undefined as [number,number][]|undefined}]
 }).sort((a,b)=>a.from-b.from)
 const days=new Map<number,{segments:{color:string;label:string}[]}>()
 for(let day=new Date(start);day<end;day=addDays(day,1)){
  const next=addDays(day,1),found=new Map<string,string>()
  // Only answer whether a colour occurs on this day. Once found, no other
  // event for that colour is inspected; all colours found ends the day scan.
  for(const candidate of candidates){
   if(found.size===possible.size)break
   const needed=candidate.palette.filter(tag=>!found.has(tag.color));if(!needed.length)continue
   if(candidate.from>=+next||candidate.once&&candidate.to<=+day)continue
   if(!candidate.once&&!candidate.intervals)candidate.intervals=expandEvent(candidate.event,addDays(start,-candidate.lookback),end).map(item=>[+item.start,+item.end])
   const present=candidate.once||candidate.intervals!.some(([from,to])=>from<+next&&to>+day)
   if(present)for(const tag of needed)found.set(tag.color,tag.name)
  }
  if(found.size)days.set(+day,{segments:[...found].map(([color,label])=>({color,label}))})
 }
 return days
}
