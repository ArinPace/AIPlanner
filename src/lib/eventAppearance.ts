import { contrastText } from './colors'
import {freeTimeAppearance} from './freeTime'

export function eventAppearance(color: string, reminder?: boolean, translucent=true) {
 if (!reminder && color.toLowerCase() === '#ffffff') return freeTimeAppearance
 const fill = `color-mix(in srgb, ${color} ${translucent?'20%':'var(--calendar-color-strength, 100%)'}, var(--calendar-color-base, transparent))`
 return {
  '--event-accent':color,
  '--event-shadow-accent':translucent?color:'transparent',
  background: reminder ? 'transparent' : fill,
  color: reminder ? color : translucent?'var(--text)':`var(--calendar-event-text, ${contrastText(color)})`,
  ...(reminder ? {border: '1px solid ' + color} : {}),
 }
}
