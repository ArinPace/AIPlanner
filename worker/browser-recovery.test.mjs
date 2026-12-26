import test from 'node:test'
import assert from 'node:assert/strict'
import {ownedChromeProcesses,recoverChrome,browserDeadline} from './browser-recovery.mjs'
test('process discovery excludes other profiles, owners, helpers and binaries',async()=>{
 const args={1:['--user-data-dir=/data/google-browser'],2:['--user-data-dir=/data/other'],3:['--user-data-dir=/data/google-browser','--type=renderer'],4:['--user-data-dir=/data/google-browser'],5:['--user-data-dir=/data/google-browser']}
 const fields=Array(24).fill('0');fields[0]='S';fields[19]='100'
 const result=await ownedChromeProcesses('/data',{uid:7,list:async()=>['self','1','2','3','4','5'],read:async file=>file.endsWith('/cmdline')?args[Number(file.split('/')[2])].join('\0'):'1 (chrome) '+fields.join(' '),info:async file=>({uid:file.endsWith('/4')?8:7}),link:async file=>file.includes('/5/')?'/bin/other':'/opt/google/chrome/chrome'})
 assert.deepEqual(result,[{pid:1,start:'100'}])
})
test('healthy or transient connections do not restart the browser',async()=>{
 for(const initial of [true,false]){let calls=0;const result=await recoverChrome({probe:async()=>({ok:initial||calls++>0}),delay:async()=>{},discover:()=>assert.fail('no process inspection needed')});assert.equal(result.ok,true);assert.equal(result.restarted,false)}
})
test('recovery restarts only a verified owned process and preserves the profile',async()=>{
 let probes=0,running=true,initialized=false;const signals=[]
 const result=await recoverChrome({dataDir:'/data',probe:async()=>({ok:++probes>2,httpOk:true}),discover:async()=>running?[{pid:44,start:'same'}]:[],disconnect:async()=>{},initialize:async dir=>{assert.equal(dir,'/data');initialized=true},signal:(pid,name)=>{signals.push([pid,name]);running=false},delay:async()=>{}})
 assert.equal(result.ok,true);assert.equal(result.profilePreserved,true);assert.equal(initialized,true);assert.deepEqual(signals,[[44,'SIGTERM']])
})
test('an unidentified endpoint or changed PID is never killed',async()=>{
 await assert.rejects(()=>recoverChrome({probe:async()=>({ok:false,httpOk:true}),discover:async()=>[],delay:async()=>{},signal:()=>assert.fail('no kill')}),/identify/)
 let calls=0
 await assert.rejects(()=>recoverChrome({probe:async()=>({ok:false,httpOk:true}),discover:async()=>[{pid:44,start:++calls===1?'old':'new'}],disconnect:async()=>{},delay:async()=>{},signal:()=>assert.fail('PID was reused')}),/changed/)
})
test('a missing browser starts normally; hung operations are bounded',async()=>{
 let probes=0,started=false
 const result=await recoverChrome({dataDir:'/data',probe:async()=>({ok:++probes>2,httpOk:false}),discover:async()=>[],disconnect:async()=>{},initialize:async()=>{started=true},delay:async()=>{},signal:()=>assert.fail('no process exists')})
 assert.equal(started,true);assert.equal(result.started,true)
 await assert.rejects(browserDeadline(new Promise(()=>{}),5),/timed out/)
})

test('an explicit restart still requires one verified owned process and preserves its profile',async()=>{
 let running=true;const signals=[]
 const result=await recoverChrome({dataDir:'/data',forceRestart:true,probe:async()=>({ok:true,httpOk:true}),discover:async()=>running?[{pid:44,start:'same'}]:[],disconnect:async()=>{},initialize:async()=>{},signal:(pid,name)=>{signals.push([pid,name]);running=false},delay:async()=>{}})
 assert.equal(result.ok,true);assert.equal(result.profilePreserved,true);assert.deepEqual(signals,[[44,'SIGTERM']])
 await assert.rejects(()=>recoverChrome({forceRestart:true,probe:async()=>({ok:true,httpOk:true}),discover:async()=>[],delay:async()=>{},signal:()=>assert.fail('Unidentified process must not be stopped')}),/identify/)
})
