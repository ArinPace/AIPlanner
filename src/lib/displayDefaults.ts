/** Shared display preset captured from the owner's settings. Theme and zoom stay personal. */
export const sharedDisplayDefaults={
 'planner-week-columns':'true',
 'planner-week-columns-time-scale':'true',
 'planner-desktop-week-time-scale':'false',
 'planner-translucence':'on',
 'planner-sticky-calendar-titles':'off',
 'planner-calendar-row-controls':'right',
 'planner-show-intensity':'off',
 'planner-event-difficulty':'off',
 'planner-folder-item-counts':'off',
 'planner-folder-animations':'on',
} as const
export function applySharedDisplayDefaults(){
 try {
  if(localStorage.getItem('planner-display-preset')==='2026-12-06')return
  for(const [key,value] of Object.entries(sharedDisplayDefaults))localStorage.setItem(key,value)
  localStorage.setItem('planner-display-preset','2026-12-06')
 }catch{/* Read helpers supply these defaults when storage is unavailable. */}
}
