import fibreAsset from '../assets/flow-wave.bin?url'
export type WaveStrand={points:Float32Array;flat:Float32Array;normals:Float32Array;tones:Uint8Array;layer:number;phase:number}
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const ease=(n:number)=>{const t=clamp(n);return t*t*(3-2*t)}
export function waveState(time:number){
 const half=Math.floor(time/10.4),t=time-half*10.4,direction=half%2===0?1:-1
 const ripples=t>=3.5&&t<6.1?ease((t-3.5)/.7)*Math.exp(-Math.max(0,t-4.2)*2.2)*(1-ease((t-5.7)/.4)):0
 if(t<1.2)return {direction,sea:0,crash:0,travel:10*Math.sin(t*Math.PI/4),ripples,still:false,phase:'wave',half}
 if(t<4.9)return {direction,sea:ease((t-1.2)/3.7),crash:0,travel:10*Math.sin(t*Math.PI/4)*(1-ease((t-1.2)/3.7)),ripples,still:false,phase:'shrink',half}
 if(t<6.5)return {direction,sea:1,crash:0,travel:0,ripples,still:t>=6.1,phase:'ocean',half}
 return {direction:-direction,sea:1-ease((t-6.5)/3.9),crash:0,travel:0,ripples:.65*Math.sin(Math.PI*ease((t-6.5)/1.4)),still:false,phase:'rise',half}
}
export function strandMotion(time:number,phase:number){
 const t=time%10.4,state=waveState(time)
 // Reverse the same independent strand clocks as the next curl grows.
 const delay=.18+.18*Math.sin(phase),duration=3.05+.28*Math.cos(phase*1.7)
 const local=t<6.5?t:1.2+(10.4-t)/3.9*3.7
 const sea=ease((local-1.2-delay)/duration)
 return {sea,amplitude:(1-sea)**1.35,ripples:state.ripples}
}
export async function loadWave():Promise<WaveStrand[]>{
 const response=await fetch(fibreAsset)
 if(!response.ok)throw Error('Wave geometry unavailable')
 const view=new DataView(await response.arrayBuffer())
 if(view.getUint32(0,false)!==0x464c5732)throw Error('Invalid wave geometry')
 const count=view.getUint16(4,true),strands:WaveStrand[]=[]
 let offset=6
 for(let strand=0;strand<count;strand++){
  const layer=view.getUint8(offset++),length=view.getUint16(offset,true);offset+=2
  const points=new Float32Array(length*2),flat=new Float32Array(length*2),normals=new Float32Array(length*2),tones=new Uint8Array(length),phase=strand*2.3999632297
  for(let i=0;i<length;i++){points[i*2]=view.getUint16(offset,true)/8;points[i*2+1]=view.getUint16(offset+2,true)/8;tones[i]=view.getUint8(offset+4);offset+=5}
  const level=710+Math.sin(phase)*24+Math.cos(phase*1.7)*8
  for(let i=0;i<length;i++){
   const x=points[i*2],y=points[i*2+1]
   let angle=Math.atan2(y-500,x-500)
   if(angle>2.65)angle-=Math.PI*2
   flat[i*2]=900-clamp((2.5-angle)/5.7)*780;flat[i*2+1]=level+Math.sin(x*.012+phase)*.4
   const before=Math.max(0,i-1)*2,after=Math.min(length-1,i+1)*2,dx=points[after]-points[before],dy=points[after+1]-points[before+1],size=Math.hypot(dx,dy)||1
   normals[i*2]=-dy/size;normals[i*2+1]=dx/size
  }
  strands.push({points,flat,normals,tones,layer,phase})
 }
 return strands
}
type Context=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D
const colors=Array.from({length:32},(_,i)=>{const l=i*8;return `rgb(${Math.min(255,Math.round(l*1.035))},${l},${Math.round(l*.925)})`})
export function drawWave(ctx:Context,strands:WaveStrand[],time:number,width:number,height:number,reduced=false){
 const state=waveState(reduced?0:time)
 ctx.clearRect(0,0,width,height);ctx.save();ctx.scale(width/1024,height/1024);ctx.lineCap='round';ctx.lineJoin='round'
 // A quiet bed of independent water filaments remains after the crest breaks.
 // Its geometry is symmetric, so changing the next wave's direction is seamless.
 if(state.sea>0){
  ctx.lineWidth=.9
  const ink=ctx.createLinearGradient(120,0,904,0)
  ink.addColorStop(0,'rgba(224,216,201,0)');ink.addColorStop(.18,'rgb(224,216,201)');ink.addColorStop(.82,'rgb(224,216,201)');ink.addColorStop(1,'rgba(224,216,201,0)')
  for(let lane=0;lane<64;lane++){
   const phase=lane*2.3999632297,level=698+lane/63*24,settling=state.ripples*10
   ctx.globalAlpha=state.sea*(.08+.035*Math.sin(phase)**2)
   ctx.strokeStyle=ink;ctx.beginPath()
   for(let step=0;step<=40;step++){
    const u=step/40,x=120+u*784,y=level+Math.sin(u*Math.PI)*(Math.sin(u*9+phase)*.5+settling*(Math.sin(u*17-time*(2.1+.25*Math.sin(phase))+phase)*.7+Math.sin(u*31+time*3.2+phase)*.3))
    if(step===0)ctx.moveTo(x,y);else ctx.lineTo(x,y)
   }
   ctx.stroke()
  }
 }

 const paths=Array.from({length:96},()=>new Path2D())
 for(const {points,flat,normals,tones,layer,phase} of strands){
  let previousX=0,previousY=0,previousBucket=-1
  const motion=strandMotion(reduced?0:time,phase)
  const sway=reduced?0:Math.sin(time*Math.PI*2/10.4+phase)*1.5+Math.sin(time*Math.PI*4/10.4+phase*1.3)*.6
  for(let i=0;i<tones.length;i++){
   const x=points[i*2],y=points[i*2+1],crest=clamp((600-y)/400)*clamp((650-x)/450)
   const sea=motion.sea,amplitude=motion.amplitude
   const sourceX=x-state.travel-crest*state.crash*100+normals[i*2]*sway,sourceY=y+crest*state.crash*130+normals[i*2+1]*sway
   const waveX=state.direction===1?sourceX:1024-sourceX
   const seaX=state.direction===1?flat[i*2]:1024-flat[i*2]
   const flatten=ease((.16-amplitude)/.16),smallX=500+(waveX-500)*amplitude,smallY=710+(sourceY-710)*amplitude
   const px=smallX*(1-flatten)+seaX*flatten,py=smallY*(1-flatten)+flat[i*2+1]*flatten+Math.sin(x*.018-time*2.4+phase)*8*Math.sin(sea*Math.PI)*(1-sea)
   if(i){
    const tone=(tones[i]+tones[i-1])*.49,bucket=layer*32+Math.max(0,Math.min(31,Math.round(tone/8)))
    if(bucket!==previousBucket)paths[bucket].moveTo(previousX,previousY)
    paths[bucket].lineTo(px,py);previousBucket=bucket
   }
   previousX=px;previousY=py
  }
 }
 for(let layer=0;layer<3;layer++){
  ctx.lineWidth=layer?.9:3.2;ctx.globalAlpha=(layer===1?.75:1)*(1-state.sea)
  for(let tone=0;tone<32;tone++){ctx.strokeStyle=colors[tone];ctx.stroke(paths[layer*32+tone])}
 }
 ctx.restore()
 return state
}
