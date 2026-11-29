export function vmAvailability(input:{hasHosts:boolean;workerOnline:boolean;wantsWake:boolean;powerState?:string|null;powerUpdatedAt?:string|null;controller?:{heartbeat_at:string|null}|null},now=Date.now()){
 const fresh=(value:string|null|undefined,limit:number)=>Number.isFinite(Date.parse(value||''))&&now-Date.parse(value||'')<limit
 const controller=input.controller?{online:fresh(input.controller.heartbeat_at,90000),lastSeenAt:input.controller.heartbeat_at}:undefined
 const power=!input.hasHosts?'preparing':input.workerOnline?'online':controller?.online===false?'offline':fresh(input.powerUpdatedAt,60000)&&input.powerState==='Running'?'online':input.wantsWake&&(controller?.online===true||fresh(input.powerUpdatedAt,300000))?'starting':'offline'
 return {power,hostController:controller} as {power:'online'|'offline'|'starting'|'preparing';hostController?:{online:boolean;lastSeenAt:string|null}}
}
