import {relayVisible} from './subscriptionTools'
export type RelayMessage={id:string;text:string}
// Provider message IDs let a streaming paragraph be replaced in place while
// earlier commentary survives later assistant blocks and subsequent tool rounds.
export function relayTranscript(initial='',tools=true){
 const parts=new Map<string,string>();if(initial.trim())parts.set('restored',initial)
 return (messages:RelayMessage[]|undefined,text:string,delivery:number,streaming=false)=>{
  for(const message of messages?.length?messages:[{id:'latest',text}]){
   const readable=(tools?relayVisible(message.text,streaming):message.text).trim()
   if(readable)parts.set(delivery+':'+message.id,readable)
   else if(tools){const key=delivery+':'+message.id,prior=parts.get(key);if(prior){const safe=relayVisible(prior,true).trim();if(safe)parts.set(key,safe);else parts.delete(key)}}
  }
  if(initial&&[...parts.entries()].filter(([key])=>key!=='restored').map(([,value])=>value).join('\n\n').startsWith(initial))parts.delete('restored')
  return [...new Set(parts.values())].join('\n\n')
 }
}
