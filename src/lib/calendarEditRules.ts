import type {CalendarEvent} from '../types.js'
/** New/changed allocations obey current rules; unrelated saves retain legacy data. */
export function validateCalendarEdits(events:CalendarEvent[],previous:CalendarEvent[]=[]){
 const old=new Map(previous.map(event=>[event.id,event]))
 for(const event of events){
  const before=old.get(event.id)
  if(event.eventKind==='folder'&&event.folderId&&(!before||before.eventKind!=='folder'||before.folderId!==event.folderId))throw Error('Folders cannot be placed inside other folders.')
  if(event.allDay||event.reminder)continue
  if(before&&Date.parse(before.start)===Date.parse(event.start)&&Date.parse(before.end)===Date.parse(event.end)&&before.eventKind===event.eventKind&&before.reminder===event.reminder&&before.allDay===event.allDay)continue
  const minimum=event.eventKind==='folder'?20:5
  if(!Number.isFinite(Date.parse(event.end)-Date.parse(event.start))||Date.parse(event.end)-Date.parse(event.start)<minimum*60000)throw Error(`${event.eventKind==='folder'?'Folders':'Events'} must last at least ${minimum} minutes.`)
 }
}
