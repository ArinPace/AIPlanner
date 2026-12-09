import test from 'node:test'
import assert from 'node:assert/strict'
import {ensurePlannerTools} from './planner-tools-ready.mjs'
const names=['planner_calendar_read','planner_calendar_stage_prepare','planner_calendar_stage_edit','planner_calendar_stage_publish']
const ready={data:[{name:'planner',runtimeStatus:'connected',tools:Object.fromEntries(names.map(name=>['mcp__planner__'+name,{name}]))}]}
test('checks calendar read and publication tools on the same resumed thread',async()=>{
 const calls=[];await ensurePlannerTools({request:async(...args)=>{calls.push(args);return ready}},'thread-current')
 assert.equal(calls.length,1);assert.equal(calls[0][0],'mcpServerStatus/list');assert.equal(calls[0][1].threadId,'thread-current');assert.equal(calls[0][1].serverName,'planner')
})
test('a missing catalog reloads connections once before any model turn',async()=>{
 const methods=[];let lists=0
 await ensurePlannerTools({request:async(method,params)=>{methods.push(method);if(method==='config/mcpServer/reload'){assert.equal(params,null);return {}}return ++lists===1?{data:[]}:ready}},'thread-current')
 assert.deepEqual(methods,['mcpServerStatus/list','config/mcpServer/reload','mcpServerStatus/list'])
})
test('persistent failure and read-only catalogs cannot start a tool-less run',async()=>{
 for(const catalog of [{data:[]},{data:[{...ready.data[0],tools:{planner_calendar_read:{name:'planner_calendar_read'}}}]},{data:[{...ready.data[0],runtimeStatus:'failed',toolsError:'private credentials must not appear'}]}]){
  const methods=[];await assert.rejects(ensurePlannerTools({request:async(method)=>{methods.push(method);return catalog}},'thread-current'),/No AI turn was started/)
  assert.equal(methods.filter(m=>m==='config/mcpServer/reload').length,1);assert(!methods.includes('turn/start'))
 }
})
