import {db} from './cloud.js'
import {storage} from './mcp-auth.js'
import {VM_SOURCES,type VmState} from '../src/lib/vm.js'

// ChatGPT's cloud browser and the VM Agent have separate cookie jars.
// Never infer Chat access from planner_vm_settings.sites or generic browser reports.
export async function readChatSites(username:string):Promise<VmState['settings']['sites']>{
 const rows=storage(await db().from('planner_source_health').select('source,error,checked_at').eq('username',username).eq('connection_key','chat-browser'))
 return Object.fromEntries(rows.filter(row=>row.source in VM_SOURCES).map(row=>[row.source,{ready:row.error===null,verifiedAt:row.checked_at}]))
}
export function chatSourceArguments(name:string,args:Record<string,unknown>){
 if(name!=='planner_source_report')return args
 const key=args.connectionKey
 // The report tool also accepts document labels and URLs; scope every browser
 // report from this relay, leaving explicitly scoped reports unchanged.
 return typeof key==='string'&&!key.startsWith('chat-browser')?{...args,connectionKey:key==='browser'?'chat-browser':'chat-browser:'+key}:args
}
