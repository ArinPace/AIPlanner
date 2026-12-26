import {Extension} from '@tiptap/core'
import {Plugin} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import type {CalendarEvent} from '../types.js'
import {expandEvents} from './recurrence.js'
import {PlannerDate} from './timezone.js'
export function isLongChecklistTask(text:string){return text.trim().split(/\s+/).length>5&&text.length>35}
export type ScheduleLabels=Record<string,{text:string;title:string;timestamp?:number;endTimestamp?:number;minutes?:number;eventId?:string}>
export function checklistSchedule(events:CalendarEvent[],noteId:string,now=new PlannerDate(),options:{calendarMirror?:boolean;occurrences?:{itemId:string;occurrenceStart:string}[]}={}):ScheduleLabels{
 const start=new PlannerDate(now);start.setDate(start.getDate()-(options.calendarMirror?366:7))
 const end=new PlannerDate(now);end.setDate(end.getDate()+(options.calendarMirror?366:90))
 const candidates=new Map<string,{start:Date;end:Date;eventId:string;allDay:boolean}[]>()
 const byId=new Map(events.map(event=>[event.id,event])),linked=new Set<string>()
 for(const event of events)if(event.checklistLinks?.some(link=>link.noteId===noteId)){let current:CalendarEvent|undefined=event;while(current&&!linked.has(current.id)){linked.add(current.id);current=current.folderId?byId.get(current.folderId):undefined}}
 for(const item of expandEvents(events.filter(event=>linked.has(event.id)),start,end))for(const link of item.event.checklistLinks||[]){if(link.noteId!==noteId)continue;const slots=candidates.get(link.itemId)||[];slots.push({start:item.start,end:item.end,eventId:item.event.id,allDay:item.event.allDay});candidates.set(link.itemId,slots)}
 for(const entry of options.occurrences||[])if(!candidates.has(entry.itemId)){
  const timestamp=Date.parse(entry.occurrenceStart)
  for(const item of expandEvents(events.filter(event=>linked.has(event.id)),new Date(timestamp-1),new Date(timestamp+1)))if(item.start.getTime()===timestamp&&item.event.checklistLinks?.some(link=>link.noteId===noteId&&link.itemId===entry.itemId))candidates.set(entry.itemId,[{start:item.start,end:item.end,eventId:item.event.id,allDay:item.event.allDay}])
 }
 const result:ScheduleLabels={}
 for(const [id,slots] of candidates){
  slots.sort((a,b)=>a.start.getTime()-b.start.getTime())
  const next=slots.find(slot=>slot.end.getTime()>=now.getTime())||slots[slots.length-1]
  const day=next.start.toLocaleDateString('en-US',{month:'short',day:'numeric'}),time=next.start.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
  const duration=Math.max(0,(next.end.getTime()-next.start.getTime())/60000)
  result[id]={eventId:next.eventId,minutes:options.calendarMirror?duration:slots.filter(s=>s.end.getTime()>=now.getTime()).reduce((sum,s)=>sum+Math.max(0,(s.end.getTime()-s.start.getTime())/60000),0)||duration,timestamp:next.start.getTime(),endTimestamp:next.end.getTime(),text:!next.allDay&&(options.calendarMirror||Math.abs(next.start.getTime()-now.getTime())<=2*86400000)?`${day}, ${time}`:day,title:(options.calendarMirror?[next]:slots).map(s=>s.start.toLocaleString('en-US')+' – '+s.end.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})).join('\n')+' (New York time)'}
 }
 return result
}
export const ChecklistSchedule=Extension.create<{labels:()=>ScheduleLabels;placeholder:boolean}>({
 name:'checklistSchedule',
 addOptions(){return {labels:()=>({}),placeholder:false}},
 addProseMirrorPlugins(){
  const labels=this.options.labels,placeholder=this.options.placeholder
  return [new Plugin({props:{decorations(state){
   const decorations:Decoration[]=[]
   state.doc.descendants((node,pos)=>{
    const schedule=labels()[node.attrs.checklistId]||(placeholder?{text:'--:--',title:'No calendar time assigned'}:undefined)
    if(node.type.name==='taskItem'&&schedule)decorations.push(Decoration.node(pos,pos+node.nodeSize,{'data-long-task':String(isLongChecklistTask(node.textContent)),class:'eventId' in schedule&&schedule.eventId?'has-time-link':'','data-scheduled-label':schedule.text,'data-scheduled-event':'eventId' in schedule?schedule.eventId||'':'','data-task-length':String('minutes' in schedule?schedule.minutes??'':''),'data-scheduled-time':String('timestamp' in schedule?schedule.timestamp||'':''),'aria-description':schedule.title}))
   })
   return DecorationSet.create(state.doc,decorations)
  }}})]
 }
})
