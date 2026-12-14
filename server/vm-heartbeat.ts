import {isDeepStrictEqual} from 'node:util'

// Polling can stay responsive without rewriting unchanged capability JSON.
export function workerHeartbeatPatch(host:{heartbeat_at?:string;capabilities?:unknown},capabilities:unknown,now=Date.now()){
 const changed=!isDeepStrictEqual(host.capabilities,capabilities)
 if(!changed&&now-Date.parse(host.heartbeat_at||'')<15000)return null
 return {heartbeat_at:new Date(now).toISOString(),...(changed?{capabilities}:{})}
}
