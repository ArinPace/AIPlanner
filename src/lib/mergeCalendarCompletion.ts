import type {CalendarEvent,StoredState} from '../types.js'
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
/** Rebase edits made during a completion request without losing server changes. */
export function mergeCalendarCompletion(before:StoredState,local:StoredState,remote:StoredState):StoredState{
 const original=new Map(before.events.map(event=>[event.id,event])),edited=new Map(local.events.map(event=>[event.id,event]))
 const events=remote.events.flatMap(event=>{
  const base=original.get(event.id),next=edited.get(event.id)
  if(base&&!next)return []
  if(!next)return [event]
  const merged={...event} as CalendarEvent&Record<string,unknown>
  for(const key of new Set([...Object.keys(base||{}),...Object.keys(next)])){
   if(key==='completedStarts')continue
   if(!base||!equal((base as unknown as Record<string,unknown>)[key],(next as unknown as Record<string,unknown>)[key]))merged[key]=(next as unknown as Record<string,unknown>)[key]
  }
  return [merged]
 })
 const remoteIds=new Set(remote.events.map(event=>event.id))
 for(const event of local.events)if(!original.has(event.id)&&!remoteIds.has(event.id))events.push(event)
 return {...remote,events,tags:equal(before.tags,local.tags)?remote.tags:local.tags,hiddenTagIds:equal(before.hiddenTagIds,local.hiddenTagIds)?remote.hiddenTagIds:local.hiddenTagIds,zoom:before.zoom===local.zoom?remote.zoom:local.zoom}
}
