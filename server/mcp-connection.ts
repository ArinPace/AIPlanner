import {db} from './cloud.js'
import {storage,MCP_ORIGIN} from './mcp-auth.js'
export async function plannerMcpConnection(username:string){
 const grants=storage(await db().from('planner_mcp_tokens').select('scope').eq('username',username).is('revoked_at',null).gt('refresh_expires_at',new Date().toISOString()).limit(20))
 return {connected:grants.length>0,serverUrl:MCP_ORIGIN+'/api/mcp',scopes:[...new Set(grants.flatMap(row=>String(row.scope).split(' ')))]}
}
