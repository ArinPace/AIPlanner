import {loadReferenceSequence,drawReferenceSequence,referenceClock,hasReferenceSequence,referenceRendererKind} from './flowReferenceRenderer'
import fibreAsset from '../assets/flow-wave.bin?url'
export function referenceLoaded(key:object){return hasReferenceSequence(key)}
export function referenceBackend(ctx:object,key:object){return referenceRendererKind(ctx,key)}
export function waveReferenceClock(time:number){return referenceClock(time)}
export type WaveStrand={points:Float32Array;flat:Float32Array;normals:Float32Array;tones:Uint8Array;layer:number;phase:number}
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const ease=(n:number)=>{const t=clamp(n);return t*t*(3-2*t)}
export function waveState(time:number){
 const clock=referenceClock(time),direction=clock.mirror?-1:1
 return {direction,sea:clock.stage/4,crash:0,travel:0,ripples:clock.ripple,still:clock.still,phase:clock.t<1?'wave':clock.t<5?'break':clock.t<7?'ocean':'rise',half:clock.half}
}
export function strandMotion(time:number,phase:number){
 const t=time%12,state=waveState(time)
 // Reverse the same independent strand clocks as the next curl grows.
 const delay=.06+.06*Math.sin(phase),duration=3.4+.12*Math.cos(phase*1.7)
 const local=t<7?t:1.2+(12-t)/5*3.7
 const sea=ease((local-1.2-delay)/duration)
 return {sea,amplitude:(1-sea)**1.35,ripples:state.ripples}
}
// Five reference poses: open curl, falling lip, closing curl, impact, low rollers.
// The footprint stays anchored; the crest rolls down rather than scaling inward.
const poses=[
 [760,1,0,0,1,0,0],
 [765,.95,125,8,1,2,0],
 [780,.72,160,20,1.02,8,0],
 [790,.45,130,38,1.06,22,0],
 [800,.25,78,48,1.1,26,0],
 [800,0,0,0,1,0,1],
]
export function referenceWavePose(progress:number){
 const position=clamp(progress)*5,index=Math.min(4,Math.floor(position)),t=position-index
 return poses[0].map((_,field)=>{
  const a=poses[Math.max(0,index-1)][field],b=poses[index][field],c=poses[index+1][field],d=poses[Math.min(5,index+2)][field]
  return .5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t)
 })
}
export function referenceWavePoint(x:number,y:number,flatX:number,flatY:number,progress:number,time:number,phase:number,pose=referenceWavePose(progress)){
 const [base,height,lip,reach,width,foam,surface]=pose,tip=clamp((490-x)/245)*ease((y-300)/160)*(1-ease((y-570)/140)),u=clamp((x-100)/830)
 const rolling=foam*Math.sin(u*Math.PI)*(Math.sin(u*15-time*1.6+phase*.08)*.55+Math.sin(u*25+time*1.3)*.25+.8)
 const px=500+(x-500)*width-reach*tip,py=base+(y-760)*Math.max(0,height)+Math.max(0,lip)*tip-rolling
 const blend=clamp(surface)
 return {x:px*(1-blend)+flatX*blend,y:py*(1-blend)+flatY*blend}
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
  const level=800+Math.sin(phase)*12+Math.cos(phase*1.7)*4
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
 try{await loadReferenceSequence(strands)}catch{/* The original lightweight geometry remains a fallback. */}
 return strands
}
type Context=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D
const colors=Array.from({length:32},(_,i)=>{const l=i*8;return `rgb(${Math.min(255,Math.round(l*1.035))},${l},${Math.round(l*.925)})`})
export function drawWave(ctx:Context,strands:WaveStrand[],time:number,width:number,height:number,reduced=false){
 const state=waveState(reduced?0:time)
 if(drawReferenceSequence(ctx,strands,time,width,height,reduced))return state
 ctx.clearRect(0,0,width,height);ctx.save();ctx.scale(width/1024,height/1024);ctx.lineCap='round';ctx.lineJoin='round'
 // A quiet bed of independent water filaments remains after the crest breaks.
 // Its geometry is symmetric, so changing the next wave's direction is seamless.
 if(state.sea>0){
  ctx.lineWidth=.9
  const ink=ctx.createLinearGradient(120,0,904,0)
  ink.addColorStop(0,'rgba(224,216,201,0)');ink.addColorStop(.18,'rgb(224,216,201)');ink.addColorStop(.82,'rgb(224,216,201)');ink.addColorStop(1,'rgba(224,216,201,0)')
  for(let lane=0;lane<64;lane++){
   const phase=lane*2.3999632297,level=792+lane/63*16,settling=state.ripples*10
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
  const motion=strandMotion(reduced?0:time,phase),pose=referenceWavePose(motion.sea)
  const sway=reduced?0:Math.sin(time*Math.PI*2/10.4+phase)*1.5+Math.sin(time*Math.PI*4/10.4+phase*1.3)*.6
  for(let i=0;i<tones.length;i++){
   const x=points[i*2],y=points[i*2+1],sea=motion.sea
   const point=referenceWavePoint(x-state.travel+normals[i*2]*sway,y+normals[i*2+1]*sway,flat[i*2],flat[i*2+1],sea,time,phase,pose)
   const px=state.direction===1?point.x:1024-point.x,py=point.y
   if(i){
    const tone=(tones[i]+tones[i-1])*.49,bucket=layer*32+Math.max(0,Math.min(31,Math.round(tone/8)))
    if(bucket!==previousBucket)paths[bucket].moveTo(previousX,previousY)
    paths[bucket].lineTo(px,py);previousBucket=bucket
   }
   previousX=px;previousY=py
  }
 }
 for(let layer=0;layer<3;layer++){
  ctx.lineWidth=layer?.9:3.2;ctx.globalAlpha=(layer===1?.75:1)*(1-ease((state.sea-.8)/.2))
  for(let tone=0;tone<32;tone++){ctx.strokeStyle=colors[tone];ctx.stroke(paths[layer*32+tone])}
 }
 const impact=Math.sin(Math.PI*clamp((state.sea-.38)/.48))*(1-state.sea)
 if(impact>.01){
  ctx.strokeStyle='rgb(224,216,201)';ctx.lineWidth=.8
  for(let i=0;i<28;i++){
   const phase=i*2.3999632297,spread=14+50*(.5+.5*Math.sin(phase)),x=150+Math.cos(phase)*spread,y=790-Math.abs(Math.sin(phase))*spread*impact*2
   ctx.globalAlpha=impact*.3
   const px=state.direction===1?x:1024-x
   ctx.beginPath();ctx.moveTo(px,y);ctx.lineTo(px+Math.cos(phase)*4,y+3);ctx.stroke()
  }
 }
 ctx.restore()
 return state
}
