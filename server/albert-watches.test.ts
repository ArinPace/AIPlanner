import test from 'node:test'
import assert from 'node:assert/strict'
import {albertWatchSchema,albertEnrollmentInstructions} from './albert-watches.js'
import {shouldRunVm} from './vm-power.js'
const base={title:'Class 12345',url:'https://albert.nyu.edu/fixture',rowSelector:'#course',statusSelector:'.status',identityText:'Class 12345',enabled:true}
test('Albert monitors are bounded read-only configs on trusted HTTPS NYU hosts',()=>{
 const parsed=albertWatchSchema.parse(base);assert.equal(parsed.intervalMinutes,5);assert.equal(parsed.notify,'main')
 for(const url of ['https://albert.nyu.edu.evil.test/','http://albert.nyu.edu/','https://albert.nyu.edu/enroll','https://name:password@albert.nyu.edu/'])assert(!albertWatchSchema.safeParse({...base,url}).success)
 assert(!albertWatchSchema.safeParse({...base,intervalMinutes:0}).success)
 assert(!albertWatchSchema.safeParse({...base,steps:[{action:'evaluate',selector:'body',value:'arbitrary code'}]}).success)
 assert(!albertWatchSchema.safeParse({...base,notify:'whatsapp:SomeoneElse'}).success)
 assert(shouldRunVm({hasMonitors:true,scheduled:false,jobs:[]}));assert(!shouldRunVm({scheduled:false,jobs:[]}))
})

test('exact conditional alternatives require both class identities and explicit swap authorization',async()=>{
 const {albertEnrollmentInstructions}=await import('./albert-watches.js')
 const autoEnroll={mode:'conditionalSwap',term:'1274',classNumber:'1234',fromClassNumber:'2765',fromCourse:'SOIM-UB 125-029 Hall',toCourse:'SOIM-UB 125 Caruana verified section',authorizedAt:'2026-12-02T19:40:00Z',swapAuthorizedAt:'2026-12-02T19:40:00Z'}
 assert(albertWatchSchema.safeParse({...base,autoEnroll}).success)
 for(const field of ['fromClassNumber','fromCourse','toCourse','swapAuthorizedAt']){const incomplete={...autoEnroll};delete incomplete[field as keyof typeof incomplete];assert(!albertWatchSchema.safeParse({...base,autoEnroll:incomplete}).success)}
 assert(!albertWatchSchema.safeParse({...base,autoEnroll:{...autoEnroll,classNumber:'2765'}}).success)
 const instruction=albertEnrollmentInstructions(autoEnroll,'open');assert.match(instruction,/1234/);assert.match(instruction,/2765/);assert.match(instruction,/STILL ENROLLED/);assert.match(instruction,/mutually exclusive/);assert.match(instruction,/Never separately drop/)
 for(const status of ['closed','unknown'])assert.match(albertEnrollmentInstructions(autoEnroll,status),/Do not enroll/)
 assert.match(albertEnrollmentInstructions({...autoEnroll,swapAuthorizedAt:undefined},'open'),/Do not enroll/)
 const existing={term:'1274',classNumber:'2764',authorizedAt:'2026-11-23T19:55:50Z',mode:'conditionalSwap',fromSection:'029',toSection:'028',swapAuthorizedAt:'2026-11-23T20:01:52Z'}
 assert(albertWatchSchema.safeParse({...base,autoEnroll:existing}).success);assert.match(albertEnrollmentInstructions(existing,'open'),/old class2765 and replacement2764/)
})

test('listener-native replacements never depend on Albert Swap and stop on add-first constraints',async()=>{
 const {albertEnrollmentInstructions}=await import('./albert-watches.js')
 const plan={mode:'listenerNativeSwap',term:'1274',classNumber:'1234',fromClassNumber:'2765',fromCourse:'SOIM-UB125 Hall029',toCourse:'SOIM-UB125 verified alternative',authorizedAt:'2026-12-02T19:40:00Z',swapAuthorizedAt:'2026-12-02T19:40:00Z'}
 assert(albertWatchSchema.safeParse({...base,autoEnroll:plan}).success)
 const text=albertEnrollmentInstructions(plan,'open');assert.match(text,/Do not open or depend on Albert built-in Swap/);assert.match(text,/WITHOUT dropping the original first/);assert.match(text,/fresh enrolled roster/);assert.match(text,/disable sibling listener alternatives/);assert.match(text,/credit/);assert.match(text,/STOP/);assert.match(text,/BOTH courses remain/)
 assert.match(albertEnrollmentInstructions(plan,'unknown'),/Do not enroll/)
})

 test('conditional swap cart cleanup never becomes enrolled-class drop',()=>{
 const plan={mode:'conditionalSwap',term:'1274',classNumber:'2762',fromClassNumber:'2765',fromCourse:'Hall section 029',toCourse:'DiYanni section 026',authorizedAt:'2026-12-02T19:40:00Z',swapAuthorizedAt:'2026-12-02T19:40:00Z',removeCartClassNumber:'2764'};
 const text=albertEnrollmentInstructions(plan,'open');assert.match(text,/remove only class 2764/);assert.match(text,/SHOPPING CART/);assert.match(text,/class 2762 to the shopping cart/);assert.match(text,/original class 2765/);assert.match(text,/Never separately drop/);assert.doesNotMatch(text,/ordinary Add\/Enroll/);assert.match(albertEnrollmentInstructions(plan,'closed'),/Do not enroll/);
 })

test('unchanged and failed listener checks skip Main Chat creation; opening and closing alerts retain it',async()=>{
 const {workerAlbertWatch}=await import('./albert-watches.js')
 process.env.SUPABASE_URL='https://albert-load.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const original=globalThis.fetch;let prior='closed';const calls:string[]=[]
 globalThis.fetch=async(input,init)=>{const request=new Request(input,init),table=new URL(request.url).pathname.split('/').at(-1)!;calls.push(table)
  if(table==='planner_albert_watches')return Response.json({title:'Fixture',url:base.url,config:{notify:'main'},last_status:prior})
  if(table==='planner_ensure_main_chat')return Response.json('00000000-0000-4000-8000-000000000003')
  if(table==='planner_report_albert_watch'){const body=await request.json() as {p_chat:string|null};assert.equal(body.p_chat!==null,calls.includes('planner_ensure_main_chat'));return Response.json(true)}
  throw Error('Unexpected listener query '+table)
 }
 try{for(const [previous,status,alert] of [['closed','closed',false],['closed','unknown',false],['open','open',false],['closed','open',true],['open','closed',true]]){prior=previous as string;calls.length=0;await workerAlbertWatch({id:'host',username:'owner'},{action:'report',id:'00000000-0000-4000-8000-000000000001',lease:'00000000-0000-4000-8000-000000000002',status,detail:'Fixture'});assert.equal(calls.includes('planner_ensure_main_chat'),alert);assert.equal(calls.length,alert?3:2)}}finally{globalThis.fetch=original}
})
