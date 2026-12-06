import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
const origin=process.env.PLANNER_TEST_URL||'http://127.0.0.1:5173'
const fixture=fs.readFileSync(new URL('../ios/AIPlanner/UITestFixture.js',import.meta.url),'utf8')
const previewName='.flow-wave-test-'+process.pid+'.html',previewPath=new URL('../'+previewName,import.meta.url)
fs.writeFileSync(previewPath,`<!doctype html><html><body><div id="wave-test" style="width:280px;height:280px;margin:24px"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {FlowFibres} from '/src/components/FlowFibres.tsx';import '/src/index.css';
const root=createRoot(document.getElementById('wave-test'));root.render(React.createElement(FlowFibres));window.unmountWave=()=>root.unmount();
</script></body></html>`,{flag:'wx'})
async function mount(page){await page.goto(origin+'/'+previewName);await page.waitForSelector('#wave-test canvas')}

try{
 const page=await browser.newPage({viewport:{width:390,height:500},deviceScaleFactor:2})
 let workers=0;page.on('worker',()=>workers++)
 await page.addInitScript(()=>{window.mainDraws=0;const draw=CanvasRenderingContext2D.prototype.clearRect;CanvasRenderingContext2D.prototype.clearRect=function(...args){window.mainDraws++;return draw.apply(this,args)}})
 await mount(page);await page.waitForSelector('#wave-test canvas[data-ready=true]');assert(workers>0,'Rendering uses a worker');assert.equal(await page.evaluate(()=>window.mainDraws),0,'Animation does not draw on the main UI thread')
 const phases=await page.evaluate(async()=>{
  const {loadWave,drawWave,waveState,strandMotion,referenceWavePoint}=await import('/src/lib/flowWaveRenderer.ts'),strands=await loadWave(),canvas=document.createElement('canvas');canvas.width=canvas.height=280;const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const sample=t=>{drawWave(ctx,strands,t,280,280);return Array.from(ctx.getImageData(0,0,280,280).data)}
  const sampleRipple=sample(5.5),calm=sample(6.6),later=sample(6.8),oppositeCalm=sample(18.6),start=sample(0),loop=sample(24)
  const widths=[0,.2,.4,.6,.8].map(p=>referenceWavePoint(900,760,900,800,p,0,0).x-referenceWavePoint(120,760,120,800,p,0,0).x),crest=[0,.2,.4,.6,.8].map(p=>referenceWavePoint(550,220,550,800,p,0,0).y),lipDrop=referenceWavePoint(220,482,220,800,.2,0,0).y-482,crestDrop=referenceWavePoint(550,220,550,800,.2,0,0).y-220;
  return {widths,crest,lipDrop,crestDrop,strands:strands.length,vertices:strands.reduce((n,s)=>n+s.tones.length,0),calmEqual:calm.every((n,i)=>Math.abs(n-later[i])<=1&&Math.abs(n-oppositeCalm[i])<=1),seamMean:start.reduce((n,v,i)=>n+Math.abs(v-loop[i]),0)/start.length,directions:[waveState(0).direction,waveState(12).direction],growing:[7,8,9,10,12].map(t=>strandMotion(t,0).amplitude),riseSpread:Math.max(...strands.map(s=>strandMotion(8.5,s.phase).sea))-Math.min(...strands.map(s=>strandMotion(8.5,s.phase).sea)),shrinking:[1.5,2.5,3.5,4.9].map(t=>strandMotion(t,0).amplitude),spread:Math.max(...strands.map(s=>strandMotion(2.5,s.phase).sea))-Math.min(...strands.map(s=>strandMotion(2.5,s.phase).sea)),ripplesChange:sample(4.95).some((n,i)=>n!==sampleRipple[i]),phases:[0,2,6,9].map(t=>waveState(t).phase)}
 })
 assert(phases.widths.every(w=>w>=775),'Wave footprint stays broad instead of collapsing inward');assert(phases.crest.every((y,i,a)=>i===0||y>a[i-1]),'Reference crest progressively lowers');assert(phases.lipDrop>phases.crestDrop*2,'Lip falls ahead of the crest');assert(phases.strands<=900&&phases.vertices<22000);assert(phases.calmEqual,'Ocean is truly still between waves');assert(phases.seamMean<.1,'Full opposite-wave loop is seamless');assert.deepEqual(phases.directions,[1,-1]);assert.deepEqual(phases.phases,['wave','break','ocean','rise']);assert(phases.spread>.05,'Filaments have different retreat timing');assert(phases.shrinking.every((v,i,a)=>i===0||v<a[i-1]),'Wave shrinks progressively');assert(phases.growing.every((v,i,a)=>i===0||v>a[i-1]),'Returning curl grows progressively');assert(phases.riseSpread>.05,'Returning filaments rise at different times');assert(phases.ripplesChange,'Surface keeps moving before settling');await page.close()
 const fallback=await browser.newPage();await fallback.addInitScript(()=>Object.defineProperty(HTMLCanvasElement.prototype,'transferControlToOffscreen',{value:undefined}));await mount(fallback);await fallback.waitForSelector('#wave-test canvas[data-ready=true]');await fallback.close()
 const reduced=await browser.newPage();await reduced.emulateMedia({reducedMotion:'reduce'});let geometryRequests=0;reduced.on('request',r=>{const u=new URL(r.url());if(u.pathname.endsWith('flow-wave.bin')&&!u.search)geometryRequests++});await mount(reduced);await reduced.waitForTimeout(500);assert.equal(geometryRequests,0,'Reduced motion never downloads strand geometry');await reduced.close()
 const fast=await browser.newPage();let fastWorkers=0;fast.on('worker',()=>fastWorkers++);await mount(fast);await fast.waitForSelector('#wave-test canvas');await fast.evaluate(()=>window.unmountWave());await fast.waitForTimeout(350);assert.equal(fastWorkers,0,'Short loading screens never initialize the animator');await fast.close()
 const app=await browser.newPage(),pending=[]
 await app.addInitScript({content:'globalThis.__plannerFixtureSignedIn=true;'+fixture})
 await app.addInitScript(()=>{const send=window.fetch;window.fetch=async(input,options)=>{if(new URL(typeof input==='string'?input:input.url,location.origin).pathname==='/api/calendar'&&(!options?.method||options.method==='GET')){await new Promise(r=>setTimeout(r,650));window.calendarResolved=performance.now()}return send(input,options)};new MutationObserver(()=>{if(!window.calendarShown&&document.querySelector('.app-header'))window.calendarShown=performance.now()}).observe(document,{childList:true,subtree:true})})
 await app.route('**/src/assets/flow-wave.bin',route=>pending.push(route));await app.goto(origin);await app.locator('.app-header').waitFor();const timing=await app.evaluate(()=>({shown:window.calendarShown,resolved:window.calendarResolved}));assert(pending.length>0,'Geometry was stalled during loading');assert(timing.shown-timing.resolved<300,'Calendar appears immediately when data resolves, despite stalled animation download');for(const route of pending)await route.abort().catch(()=>{});await app.close()
 console.log(JSON.stringify({passed:'Worker rendering, lightweight fallback, still ocean, opposite directions, seamless loop, reduced-motion and short-load skipping, nonblocking calendar readiness',phases,dataToCalendarMs:timing.shown-timing.resolved}))
}finally{await browser.close();fs.unlinkSync(previewPath)}
