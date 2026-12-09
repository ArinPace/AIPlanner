const required=['planner_calendar_read','planner_calendar_stage_prepare','planner_calendar_stage_edit','planner_calendar_stage_publish']

/** Check the actual resumed thread's catalog, not an unrelated discovery session. */
export async function ensurePlannerTools(rpc,threadId){
 for(let attempt=0;attempt<2;attempt++){
  try{
   const response=await rpc.request('mcpServerStatus/list',{threadId,serverName:'planner',detail:'toolsAndAuthOnly',limit:100},90000)
   const server=response.data?.find(server=>server.name==='planner')
   const tools=new Set(Object.entries(server?.tools||{}).flatMap(([key,tool])=>[key.replace(/^mcp__planner__/,''),tool.name]))
   if(server&&!server.toolsError&&(!server.runtimeStatus||server.runtimeStatus==='connected')&&required.every(name=>tools.has(name)))return
  }catch{/* Retry discovery once before starting any model turn. */}
  if(attempt===0){
   try{await rpc.request('config/mcpServer/reload',null,90000)}catch{break}
  }
 }
 throw new Error('Planner calendar tools could not connect. No AI turn was started. Retry this message to reconnect.')
}
