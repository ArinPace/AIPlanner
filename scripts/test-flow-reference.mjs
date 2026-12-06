import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1500,height:340},colorScheme:'dark'})
 await page.goto('http://127.0.0.1:5181/ios/AIPlanner/Assets.xcassets/FlowLoading.dataset/loader.html');await page.waitForTimeout(500)
 const result=await page.evaluate(async()=>{
  const{loadWave,drawWave,referenceBackend:referenceRendererKind,referenceLoaded:hasReferenceSequence,waveReferenceClock:referenceClock}=await import('/src/lib/flowWaveRenderer.ts'),asset=(await import('/src/assets/flow-reference.bin?url')).default
  const strands=await loadWave(),bytes=await(await fetch(asset)).arrayBuffer(),view=new DataView(bytes);let offset=6;const expected=[]
  for(let i=0;i<5;i++){const length=view.getUint32(offset,true);offset+=4;expected.push(await createImageBitmap(new Blob([bytes.slice(offset,offset+length)],{type:'image/webp'})));offset+=length}
  document.body.innerHTML='';document.body.style.cssText='display:flex;flex-direction:row;background:black;color:white'
  const errors=[],samples=[],bounds=[];let backend=''
  for(const [i,time] of [0,2,3,4,5].entries()){
   const wrapper=document.createElement('div'),canvas=document.createElement('canvas');canvas.width=canvas.height=300;canvas.style.cssText='width:300px;height:300px';wrapper.append(canvas,document.createTextNode('Reference '+(i+1)));document.body.append(wrapper)
   const ctx=canvas.getContext('2d',{willReadFrequently:true});drawWave(ctx,strands,time,300,300);backend=referenceRendererKind(ctx,strands);const actual=ctx.getImageData(0,0,300,300).data
   const target=document.createElement('canvas');target.width=target.height=300;const tc=target.getContext('2d');tc.drawImage(expected[i],0,0,300,300);const data=tc.getImageData(0,0,300,300).data
   let sum=0,n=0,minX=300,maxX=0;for(let j=0;j<data.length;j+=4){for(let c=0;c<3;c++){sum+=Math.abs(actual[j+c]-Math.max(0,data[j+c]-7.65)/.97);n++}if(actual[j]>45){const x=j/4%300;minX=Math.min(minX,x);maxX=Math.max(maxX,x)}}errors.push(sum/n);bounds.push(maxX-minX);samples.push(actual)
  }
  const c=document.createElement('canvas');c.width=c.height=300;const ctx=c.getContext('2d');drawWave(ctx,strands,0,300,300);const start=Array.from(ctx.getImageData(0,0,300,300).data);drawWave(ctx,strands,24,300,300);const loop=ctx.getImageData(0,0,300,300).data
  return {loaded:hasReferenceSequence(strands),backend,errors,bounds,seam:start.reduce((sum,v,i)=>sum+Math.abs(v-loop[i]),0)/start.length,returnStage:[8,9,10,11,12].map(t=>referenceClock(t).stage)}
 })
 assert(result.loaded);assert.equal(result.backend,'webgl','Measured flow is rendered on the GPU');assert(result.errors.every(error=>error<12),JSON.stringify(result));assert(result.bounds.every(width=>width>170),'Reference poses keep their broad water footprint');assert(result.seam<.1);assert.deepEqual(result.returnStage,[4,3,2,1,0])
 await page.screenshot({path:'/tmp/flow-measured-reference-poses.png'});console.log(JSON.stringify(result))
}finally{await browser.close()}
