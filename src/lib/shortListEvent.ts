import type {Occurrence} from '../types'
export function shortListEvent(item:Occurrence){const duration=item.end.getTime()-item.start.getTime();return !item.event.allDay&&duration>=0&&duration<=5*60000}
