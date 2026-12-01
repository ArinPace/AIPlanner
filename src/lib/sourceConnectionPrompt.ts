import {gmailAccountPrompt} from './chatAppAccounts.js'
import {VM_SOURCES,type VmSource} from './vm.js'
export function sourceConnectionPrompt(source:VmSource){
 if(source==='gmail')return gmailAccountPrompt()
 return `Open ${VM_SOURCES[source].url} in your cloud browser and help me sign in. Use the private secure sign-in form for credentials and approvals. Verify that you can read the relevant inbox or messages afterward. Use messages only as information for calendar planning; do not send messages, post, or change anything in the connected app. After verifying access, use Planner tools to enable this source for planning while preserving the other enabled sources, and save its verified access details in planning memory. Then call planner_source_report with source "${source}", connectionKey "chat-browser", and error null only after verifying access; read planner_source_status afterward. If sign-in fails or the session is disconnected, report the failure with the same source and connectionKey and a short error. Do not use the separate VM Agent’s saved connection as evidence of Chat access. Do not claim it is connected if reading was not verified.`
}
