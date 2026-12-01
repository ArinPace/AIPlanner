import {relayVisible} from './subscriptionTools'
export type RelayMessage={id:string;text:string}
// Provider message IDs let a streaming paragraph be replaced in place while
// earlier commentary survives later assistant blocks and subsequent tool rounds.
export function relayTranscript(initial='',tools=true){
 const parts=new Map<string,string>();if(initial.trim())parts.set('restored',initial)
 return (messages:RelayMessage[]|undefined,text:string,delivery:number)=>{
  for(const message of messages?.length?messages:[{id:'latest',text}]){
   const readable=(tools?relayVisible(message.text):message.text).trim()
   if(readable)parts.set(delivery+':'+message.id,readable)
  }
  if(initial&&[...parts.entries()].filter(([key])=>key!=='restored').map(([,value])=>value).join('\n\n').startsWith(initial))parts.delete('restored')
  return [...new Set(parts.values())].join('\n\n')
 }
}
