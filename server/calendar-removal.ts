import {ApiError} from './api-error.js'
import {expandEvents} from '../src/lib/recurrence.js'
import {normalizeEventFolders,removeEventSeries,removeTaggedEvents} from '../src/lib/eventFolders.js'
import type {StoredState} from '../src/types.js'
export function removeCalendarItems(state:StoredState,ids:string[],kind:'events'|'tags',scope?:'event'|'series'|'occurrence',occurrenceStart?:string){
 const selected=new Set(ids)
 if(ids.some(id=>!state[kind].some(item=>item.id===id)))throw new ApiError(404,'A selected '+(kind==='events'?'event':'tag')+' no longer exists. Read the calendar again.')
 if(kind==='events'){
  if(scope==='occurrence'){
   if(ids.length!==1||!occurrenceStart||!Number.isFinite(Date.parse(occurrenceStart)))throw new ApiError(400,'Select one recurring event and its exact occurrenceStart with timezone.')
   const event=state.events.find(event=>event.id===ids[0])!
   if(event.recurrence.frequency==='none')throw new ApiError(400,'Choose a recurring event for occurrence removal.')
   const instant=Date.parse(occurrenceStart),canonical=new Date(instant).toISOString()
   if(!(event.excludedStarts||[]).some(value=>Date.parse(value)===instant)&&!expandEvents(state.events,new Date(instant-1),new Date(instant+1)).some(item=>item.event.id===event.id&&item.start.getTime()===instant))throw new ApiError(400,'No occurrence starts at that exact time. Read the series and select its actual start.')
   return {...state,events:normalizeEventFolders(state.events.map(item=>item.id===event.id?{...item,excludedStarts:[...new Set([...(item.excludedStarts||[]),canonical])]}:item))}
  }
  if(scope!=='series' && state.events.some(e=>selected.has(e.id)&&e.recurrence.frequency!=='none'))throw new ApiError(400,'This is a recurring event. Use scope occurrence with occurrenceStart to skip one date/time, or scope series for whole-series removal.')
  return {...state,events:removeEventSeries(state.events,ids)}
 }
 return {...state,tags:state.tags.filter(t=>!selected.has(t.id)),hiddenTagIds:state.hiddenTagIds.filter(id=>!selected.has(id)),events:removeTaggedEvents(state.events,ids)}
}
