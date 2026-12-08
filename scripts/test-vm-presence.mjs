import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'
const source=readFileSync('src/lib/useVmActivity.ts','utf8').replace(/^import .*$/gm,'').replace('export function','function')
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
let time=100000,calls=0,tick,cleanup
const events=new Map()
const document={visibilityState:'visible',addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)}
const window={setInterval:fn=>{tick=fn;return 1},clearInterval:()=>{tick=null},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)}
const context=vm.createContext({document,window,Date:{now:()=>time},useEffect:fn=>{cleanup=fn()},agentAction:async(path,body)=>{assert.equal(path,'vm/activity');assert.equal(body.scope,'site');calls++}})
vm.runInContext(code+'\nuseVmActivity("arin2",true)',context)
assert.equal(calls,1)
time+=60000;tick();assert.equal(calls,2,'visible idle tab stays awake without mouse input')
document.visibilityState='hidden';events.get('visibilitychange')()
for(let i=0;i<12;i++){time+=60000;tick()}
assert.equal(calls,2,'hidden tabs never renew the lease')
document.visibilityState='visible';events.get('visibilitychange')();assert.equal(calls,3)
cleanup();assert.equal(tick,null);assert.equal(events.size,0)
console.log('VM presence passed: visible heartbeat, hidden inactivity, return wake and cleanup.')
