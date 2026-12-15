import {ApiError,db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {normalizeEventFolders} from '../src/lib/eventFolders.js'

export async function readCalendarSnapshot(username:string,since:string|null){
 if(since!==null){
  if(!/^\d+$/.test(since)||!Number.isSafeInteger(Number(since)))throw new ApiError(400,'Invalid calendar revision.')
  const row=storage(await db().from('planner_calendars').select('revision').eq('username',username).single())
  if(row.revision===Number(since))return {unchanged:true as const,revision:row.revision}
 }
 // Read state and its revision together; a publish between the revision probe
 // and this read must return the newer complete snapshot.
 const row=storage(await db().from('planner_calendars').select('state,revision').eq('username',username).single())
 return {...row.state,events:normalizeEventFolders(row.state.events),revision:row.revision}
}
export async function readIntensitySettings(username:string){
 const row=storage(await db().from('planner_planning').select('calibration:state->intensityCalibration').eq('username',username).maybeSingle())
 return {profile:{intensityCalibration:row?.calibration||{}}}
}
