import test from 'node:test'
import assert from 'node:assert/strict'
import {readCalendarSnapshot,readIntensitySettings} from './display-metadata.js'

test('unchanged calendar polls never read event JSON; changed polls return one consistent snapshot',async()=>{
 process.env.SUPABASE_URL='https://display.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test-only'
 const original=globalThis.fetch,reads:string[]=[]
 globalThis.fetch=async(input,init)=>{
  const url=new URL(new Request(input,init).url);assert.equal(url.pathname,'/rest/v1/planner_calendars');assert.equal(url.searchParams.get('username'),'eq.owner')
  const select=url.searchParams.get('select')!;reads.push(select)
  return Response.json(select==='revision'?{revision:7}:{state:{events:[],tags:[],hiddenTagIds:[],zoom:1},revision:8})
 }
 try{
  assert.deepEqual(await readCalendarSnapshot('owner','7'),{unchanged:true,revision:7});assert.deepEqual(reads,['revision'])
  reads.length=0;assert.equal((await readCalendarSnapshot('owner','6')).revision,8);assert.deepEqual(reads,['revision','state,revision'])
  reads.length=0;assert.equal((await readCalendarSnapshot('owner',null)).revision,8);assert.deepEqual(reads,['state,revision'])
  await assert.rejects(readCalendarSnapshot('owner','NaN'),/Invalid calendar revision/)
 }finally{globalThis.fetch=original}
})
test('intensity displays read only their JSON setting with no workspace or planning writes',async()=>{
 const original=globalThis.fetch
 globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(req.method,'GET');assert.equal(url.pathname,'/rest/v1/planner_planning');assert.equal(url.searchParams.get('select'),'calibration:state->intensityCalibration')
  return Response.json({calibration:{gain:1.2}})
 }
 try{assert.deepEqual(await readIntensitySettings('owner'),{profile:{intensityCalibration:{gain:1.2}}})}finally{globalThis.fetch=original}
})
