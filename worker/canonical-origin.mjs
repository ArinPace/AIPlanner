const canonical='https://flowgetapp.vercel.app'
export function canonicalWorkerOrigin(current,announced){
 const origin=new URL(current)
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Use the HTTPS Planner origin.')
 return announced===canonical?canonical+'/':origin.href
}
