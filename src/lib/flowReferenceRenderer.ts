import referenceAsset from '../assets/flow-reference.bin?url'

type ReferenceContext=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D
type ReferenceCanvas=HTMLCanvasElement|OffscreenCanvas
type ReferencePainter={canvas:ReferenceCanvas;gl:WebGLRenderingContext;program:WebGLProgram;textures:WebGLTexture[];uniforms:Record<string,WebGLUniformLocation|null>}
type ReferenceSequence={images:ImageBitmap[];painters:WeakMap<object,ReferencePainter|null>}
const referenceSequences=new WeakMap<object,ReferenceSequence>()
const referenceEase=(n:number)=>{const p=Math.max(0,Math.min(1,n));return p*p*(3-2*p)}

/** Measured keyframes followed by damped surface motion; reverse from the other side. */
export function referenceClock(time:number){
 const half=Math.floor(time/12),t=time-half*12
 let stage=0,damping=1,ripple=0
 if(t<1)ripple=Math.sin(t*Math.PI)*.001
 else if(t<5){stage=t-1;ripple=Math.sin((stage%1)*Math.PI)*.001}
 else if(t<7){stage=4;const p=referenceEase((t-5)/1.4);damping=1-p*.94;ripple=.004*(1-p)**2}
 else if(t<8){stage=4;damping=.06+.94*referenceEase(t-7);ripple=.004*Math.sin((t-7)*Math.PI)}
 else{stage=12-t;ripple=Math.sin((stage%1)*Math.PI)*.001}
 return {half,t,stage,damping,ripple,mirror:t>=7?half%2===0:half%2!==0,still:t>=6.4&&t<7}
}
export async function loadReferenceSequence(key:object){
 const response=await fetch(referenceAsset)
 if(!response.ok)throw Error('Reference wave unavailable')
 const bytes=await response.arrayBuffer(),view=new DataView(bytes)
 if(view.getUint32(0,false)!==0x46575231)throw Error('Invalid reference wave')
 const count=view.getUint16(4,true);if(count!==13)throw Error('Incomplete reference wave')
 let offset=6
 const blobs:Blob[]=[]
 for(let i=0;i<count;i++){const length=view.getUint32(offset,true);offset+=4;blobs.push(new Blob([bytes.slice(offset,offset+length)],{type:i<5?'image/webp':'image/png'}));offset+=length}
 const images=await Promise.all(blobs.map(blob=>createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})))
 referenceSequences.set(key,{images,painters:new WeakMap()})
}
export function hasReferenceSequence(key:object){return referenceSequences.has(key)}

export function referenceRendererKind(ctx:object,key:object){const painter=referenceSequences.get(key)?.painters.get(ctx);return painter===undefined?'pending':painter===null?'canvas':'webgl'}

function createReferencePainter(sequence:ReferenceSequence):ReferencePainter|null{
 const canvas:ReferenceCanvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas')
 const gl=canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:false}) as WebGLRenderingContext|null
 if(!gl)return null
 const compile=(type:number,source:string)=>{const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'Wave shader failed');return shader}
 const vertex=compile(gl.VERTEX_SHADER,`attribute vec2 position;varying vec2 uv;void main(){uv=vec2(position.x*.5+.5,.5-position.y*.5);gl_Position=vec4(position,0.,1.);}`)
 const fragment=compile(gl.FRAGMENT_SHADER,`precision highp float;
 varying vec2 uv;uniform sampler2D imageA,imageB,flowA,flowB;uniform float blend,damping,mirror,time,ripple,calm;
 vec2 flow(sampler2D field,vec2 p){vec4 sampled=texture2D(field,clamp(p,0.,1.));return vec2(sampled.r+sampled.g*256.,sampled.b+sampled.a*256.)*255./65535.*2.-1.;}
 vec3 water(vec2 p){
  if(blend<.0001)return texture2D(imageA,p).rgb;
  if(blend>.9999)return texture2D(imageB,p).rgb;
  vec2 a=p,b=p;
  // Advect through coherent velocity fields in small steps; a single large warp
  // can fold the lip over itself and tear fine strands during contact.
  for(int i=0;i<8;i++){a-=blend*.125*flow(flowA,a);b-=(1.-blend)*.125*flow(flowB,b);}
  vec2 fa=flow(flowA,a),fb=flow(flowB,b);
  float confidenceA=exp(-length(fa+flow(flowB,a+fa))*35.);
  float confidenceB=exp(-length(fb+flow(flowA,b+fb))*35.);
  vec3 colorA=texture2D(imageA,a).rgb,colorB=texture2D(imageB,b).rgb;
  float coverageA=smoothstep(.025,.09,max(colorA.r,max(colorA.g,colorA.b)));
  float coverageB=smoothstep(.025,.09,max(colorB.r,max(colorB.g,colorB.b)));
  float wa=(1.-blend)*max(.2,confidenceA)*(.04+.96*coverageA),wb=blend*max(.2,confidenceB)*(.04+.96*coverageB);
  return (colorA*wa+colorB*wb)/max(.0001,wa+wb);
 }
 void main(){
  vec2 p=vec2(mirror>.5?1.-uv.x:uv.x,uv.y);
  // A small divergence-free eddy field moves nearby strands coherently.
  float a=p.x*21.-time*1.4,b=p.y*17.+time*.9;
  p+=vec2(sin(a)*cos(b),-cos(a)*sin(b))*ripple;
  p.y=.782+(p.y-.782)/max(.06,damping);
  if(p.y<0.||p.y>1.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
  vec3 color=water(p);
  if(calm>0.)color=mix(color,(color+water(vec2(1.-p.x,p.y)))*.5,calm);
  gl_FragColor=vec4(max(vec3(0.),color-vec3(.03))/ .97,1.);
 }`)
 const program=gl.createProgram()!;gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Wave program failed')
 gl.useProgram(program)
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW)
 const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
 gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
 const textures=sequence.images.map(image=>{const texture=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);return texture})
 const uniforms=Object.fromEntries(['imageA','imageB','flowA','flowB','blend','damping','mirror','time','ripple','calm'].map(name=>[name,gl.getUniformLocation(program,name)]))
 return {canvas,gl,program,textures,uniforms}
}
export function drawReferenceSequence(ctx:ReferenceContext,key:object,time:number,width:number,height:number,reduced:boolean){
 const sequence=referenceSequences.get(key);if(!sequence)return false
 const clock=referenceClock(reduced?0:time),index=Math.min(3,Math.floor(clock.stage)),blend=clock.stage-index
 let painter=sequence.painters.get(ctx)
 if(painter===undefined){try{painter=createReferencePainter(sequence)}catch{painter=null}sequence.painters.set(ctx,painter)}
 if(painter){
  const{canvas,gl,program,textures,uniforms}=painter
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  gl.viewport(0,0,width,height);gl.useProgram(program)
  for(const [unit,image] of [index,index+1,5+index*2,6+index*2].entries()){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[image])}
  for(const [unit,name] of ['imageA','imageB','flowA','flowB'].entries())gl.uniform1i(uniforms[name],unit)
  for(const [name,value] of Object.entries({blend,damping:clock.damping,mirror:clock.mirror?1:0,time,ripple:clock.ripple,calm:(1-clock.damping)/.94}))gl.uniform1f(uniforms[name],value)
  gl.drawArrays(gl.TRIANGLES,0,6)
  ctx.clearRect(0,0,width,height);ctx.drawImage(canvas,0,0,width,height)
 }else{
  // Keep the real reference poses even on devices without an available GPU.
  ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,0,width,height)
  if(clock.mirror){ctx.translate(width,0);ctx.scale(-1,1)}
  ctx.translate(0,height*.782);ctx.scale(1,clock.damping);ctx.translate(0,-height*.782)
  ctx.globalAlpha=1;ctx.drawImage(sequence.images[index],0,0,width,height)
  ctx.globalAlpha=blend;ctx.drawImage(sequence.images[index+1],0,0,width,height);ctx.restore()
 }
 return true
}
