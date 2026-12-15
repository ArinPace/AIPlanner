// Keep host claims responsive without downloading settings on every idle poll.
export function cachedWorkerConfig(load,{now=Date.now,ttl=60000}={}){
 let value,expires=0,pending
 return async()=>{
  if(value&&now()<expires)return value
  if(pending)return pending
  pending=Promise.resolve().then(load).then(next=>{value=next;expires=now()+ttl;return next}).finally(()=>{pending=undefined})
  return pending
 }
}
