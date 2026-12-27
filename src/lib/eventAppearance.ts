import { contrastText } from './colors'
import {freeTimeAppearance} from './freeTime'

export function eventAppearance(color: string, reminder?: boolean, translucent=true) {
 if (!reminder && color.toLowerCase() === '#ffffff') return freeTimeAppearance
 return tagAppearance(color,reminder,translucent)
}

/** Tag controls represent the chosen color, including white, rather than free-time gaps. */
export function tagAppearance(color: string, reminder=false, translucent=true) {
 const fill = translucent ? `color-mix(in srgb, ${color} 20%, transparent)` : color
 return {
  '--event-accent':color,
  '--event-shadow-accent':translucent?color:'transparent',
  background: reminder ? 'transparent' : fill,
  color: reminder ? color : translucent?'var(--text)':contrastText(color),
  ...(reminder ? {border: '1px solid ' + color} : {}),
 }
}
