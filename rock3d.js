(function(){
"use strict";
const canvas=document.getElementById("eaRockSection");if(!canvas)return;
const fallback=document.getElementById("rock3dFallback");
const gl=canvas.getContext("webgl",{alpha:false,antialias:true,powerPreference:"low-power"})||canvas.getContext("experimental-webgl");
if(!gl){if(fallback)fallback.hidden=false;return;}
let webglLost=false;
canvas.addEventListener("webglcontextlost",event=>{
 event.preventDefault();webglLost=true;
 if(fallback){fallback.hidden=false;fallback.textContent="شتاب‌دهنده سه‌بعدی موقتاً متوقف شد؛ برای بازسازی صحنه، صفحه را تازه‌سازی کن. داده‌های اسکن در این پیام تغییر نمی‌کنند.";}
 canvas.setAttribute("aria-label","نمایشگر سه‌بعدی موقتاً متوقف شده است؛ صفحه را تازه‌سازی کنید.");
});
canvas.addEventListener("webglcontextrestored",()=>{
 if(fallback){fallback.hidden=false;fallback.textContent="شتاب‌دهنده برگشته است؛ برای ساخت دوباره منابع سه‌بعدی، صفحه را تازه‌سازی کن.";}
});
const vs=`attribute vec3 aPosition;attribute vec3 aNormal;attribute vec2 aUV;attribute float aSignal;uniform mat4 uMVP;uniform mat4 uModel;varying vec3 vNormal;varying vec3 vPos;varying vec2 vUV;varying float vSignal;void main(){vNormal=mat3(uModel)*aNormal;vPos=aPosition;vUV=aUV;vSignal=aSignal;gl_Position=uMVP*vec4(aPosition,1.0);}`;
const fs=`precision mediump float;uniform vec3 uColor;uniform float uAlpha;uniform float uUseTexture;uniform sampler2D uTexture;varying vec3 vNormal;varying vec3 vPos;varying vec2 vUV;varying float vSignal;void main(){vec3 n=normalize(vNormal);vec3 light=normalize(vec3(-0.45,0.8,0.9));float d=max(dot(n,light),0.0);float grain=0.94+0.06*sin(vPos.x*48.0+sin(vPos.y*31.0)*2.0)*sin(vPos.z*39.0);float rim=pow(1.0-max(dot(n,normalize(vec3(0.0,0.0,1.0))),0.0),2.0);vec3 c=uColor*grain*(0.27+0.73*d)+vec3(0.08,0.34,0.43)*rim*0.28;vec3 photo=texture2D(uTexture,vUV).rgb; c=mix(c,photo*(0.72+0.28*d),uUseTexture);if(vSignal < -0.5){float hatch=step(0.5,fract((vUV.x+vUV.y)*34.0));c=mix(c,vec3(0.16,0.24,0.30),0.22+0.12*hatch);}else{c=mix(c,vec3(0.20,0.72,0.86),0.07+0.12*clamp(vSignal,0.0,1.0));}gl_FragColor=vec4(c,uAlpha);}`;
function shader(t,s){const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(x));return x;}
let program;
try{program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));}
catch(e){if(fallback){fallback.hidden=false;fallback.textContent="مدل سه‌بعدی اجرا نشد: "+e.message;}return;}
const L={p:gl.getAttribLocation(program,"aPosition"),n:gl.getAttribLocation(program,"aNormal"),uv:gl.getAttribLocation(program,"aUV"),sig:gl.getAttribLocation(program,"aSignal"),m:gl.getUniformLocation(program,"uMVP"),u:gl.getUniformLocation(program,"uModel"),c:gl.getUniformLocation(program,"uColor"),a:gl.getUniformLocation(program,"uAlpha"),useTex:gl.getUniformLocation(program,"uUseTexture"),tex:gl.getUniformLocation(program,"uTexture")};
let photoTexture=null,hasPhoto=false;
function setPhoto(src){const img=new Image();img.onload=()=>{if(!photoTexture)photoTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,photoTexture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);hasPhoto=true;render(vals,stability,yaw,pitch,zoom);};img.onerror=()=>{const f=document.getElementById("rock3dFallback");if(f){f.hidden=false;f.textContent="خواندن عکس ناموفق بود؛ یک عکس JPG یا PNG انتخاب کن.";} };img.src=src;}
function mesh(kind,phi0,phi1,lat=52,lon=84){
  if(!window.ELIEchoGeometry)throw new Error("هندسه سه‌بعدی پژواک بارگیری نشده است.");
  const data=window.ELIEchoGeometry.generate(kind,phi0,phi1,lat,lon);
  const pb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pb);gl.bufferData(gl.ARRAY_BUFFER,data.positions,gl.STATIC_DRAW);
  const nb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,nb);gl.bufferData(gl.ARRAY_BUFFER,data.normals,gl.STATIC_DRAW);
  const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.indices,gl.STATIC_DRAW);
  const ub=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,ub);gl.bufferData(gl.ARRAY_BUFFER,data.uv,gl.STATIC_DRAW);
  const sb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,sb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data.positions.length/3),gl.DYNAMIC_DRAW);
  return{pb,nb,ub,sb,ib,count:data.indices.length,lat,lon,phi0,phi1,kind};
}
const start=0,end=Math.PI*2;
const shell=mesh(0,start,end), halfShell=mesh(0,start,Math.PI), plainShell=mesh(0,start,end), cavityMesh=mesh(7,0,Math.PI*2,36,52), innerObjectMesh=mesh(8,0,Math.PI*2,36,52), strata=[mesh(1,start,end),mesh(2,start,end),mesh(3,start,end),mesh(4,start,end)];
let viewMode="transparent";
const layerDefaults=[{y:.72,rot:0,visible:false},{y:.27,rot:0,visible:false},{y:-.20,rot:0,visible:false},{y:-.63,rot:0,visible:false}];
let layerState=layerDefaults.map(v=>({...v}));
const interiorDefaults={cavity:{visible:false,x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1},object:{visible:false,x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1}};
let interiorState=JSON.parse(JSON.stringify(interiorDefaults));
const directionMarker=mesh(0,0,Math.PI*2,18,24);
let spatialEvidence=[];
const anomalyVolume=mesh(6,0,Math.PI*2,28,40);
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function persp(f,asp,n,far){const q=1/Math.tan(f/2),z=1/(n-far);return new Float32Array([q/asp,0,0,0,0,q,0,0,0,0,(far+n)*z,-1,0,0,2*far*n*z,0]);}
function tr(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rx(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function ry(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function rz(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]);}
function sc(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function draw(o,model,mvp,color,textured=false,alpha=1){gl.bindBuffer(gl.ARRAY_BUFFER,o.pb);gl.enableVertexAttribArray(L.p);gl.vertexAttribPointer(L.p,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.nb);gl.enableVertexAttribArray(L.n);gl.vertexAttribPointer(L.n,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.ub);gl.enableVertexAttribArray(L.uv);gl.vertexAttribPointer(L.uv,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.sb);gl.vertexAttribPointer(L.sig,1,gl.FLOAT,false,0,0);gl.enableVertexAttribArray(L.sig);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,o.ib);gl.uniform1f(L.useTex,textured&&hasPhoto?1:0);gl.activeTexture(gl.TEXTURE0);if(photoTexture)gl.bindTexture(gl.TEXTURE_2D,photoTexture);gl.uniform1i(L.tex,0);gl.uniformMatrix4fv(L.u,false,model);gl.uniformMatrix4fv(L.m,false,mvp);gl.uniform3fv(L.c,color);gl.uniform1f(L.a,alpha);gl.drawElements(gl.TRIANGLES,o.count,gl.UNSIGNED_SHORT,0);}
function updateSignalMesh(o,values,angles){
 const valid=[];
 // A scalar slot index is not a measured bearing. Until calibrated azimuth/elevation
 // metadata is supplied, do not paint arbitrary sectors onto the rock surface.
 // Keep the measurements in the diagnostics panel; the renderer must not invent coordinates.
 const p=[],n=[],uv=[],sig=[];
 for(let y=0;y<=o.lat;y++){
  const th=Math.PI*y/o.lat;
  for(let x=0;x<=o.lon;x++){
   const ph=o.phi0+(o.phi1-o.phi0)*x/o.lon;
   const wave=1+0.018*Math.sin(3*ph+0.7)*Math.sin(4*th)+0.010*Math.sin(7*ph-1.1)*Math.cos(5*th)+0.006*Math.sin(13*ph+2*th);
   const r=wave*(1+0.004*Math.sin(21*ph+9*th));
   const xx=Math.sin(th)*Math.cos(ph)*r,yy=Math.cos(th)*r,zz=Math.sin(th)*Math.sin(ph)*r;
   p.push(xx,yy,zz);n.push(xx,yy,zz);uv.push(x/o.lon,1-y/o.lat);
   let weighted=0,total=0,nearest=Math.PI;
   const az=Math.atan2(zz,xx);
   valid.forEach(a=>{
    const delta=Math.atan2(Math.sin(az-a.theta),Math.cos(az-a.theta));
    const distance=Math.abs(delta);
    nearest=Math.min(nearest,distance);
    if(distance<=0.72){
     const w=Math.exp(-7.5*distance*distance);
     weighted+=a.value*w;total+=w;
    }
   });
   sig.push(total>0&&nearest<=0.72?weighted/total:-1);
  }
 }
 gl.bindBuffer(gl.ARRAY_BUFFER,o.pb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(p),gl.DYNAMIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.nb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(n),gl.DYNAMIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.ub);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(uv),gl.STATIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.sb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(sig),gl.DYNAMIC_DRAW);
 const count=valid.length;
 window.ELIRock3DPattern=count?"داده ثبت‌شده موجود است · مختصات فضایی/سمت‌نما موجود نیست":"بدون داده جهت‌دار";
 canvas.dataset.pattern=window.ELIRock3DPattern;
 canvas.dataset.observedDirections=String(count);
 canvas.setAttribute("aria-label","نمای هندسی سنگ؛ تا زمان دریافت سمت‌نمای کالیبره‌شده، هیچ ناحیه‌ای به داده اسکن نسبت داده نمی‌شود؛ اجسام داخلی شماتیک و به‌صورت پیش‌فرض پنهان هستند");
}
function resize(){const d=Math.min(2,devicePixelRatio||1),w=Math.max(1,Math.floor(canvas.clientWidth*d)),h=Math.max(1,Math.floor(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);}
let yaw=0,pitch=-.18,zoom=1,vals=Array(12).fill(0),stability=0,angleValues=[];
function render(v,s,y,p,z,angles){
 vals=Array.isArray(v)?v.slice(0,12):vals;stability=s||0;yaw=y||0;pitch=p||0;zoom=z||1;angleValues=Array.isArray(angles)?angles.slice(0,5):angleValues;
 updateSignalMesh(shell,vals,angleValues);resize();gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
 gl.clearColor(.018,.055,.085,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);
 const projection=persp(Math.PI/4,canvas.width/canvas.height,.1,100),view=tr(0,0,-(viewMode==="exploded"?5.25:4.65)/zoom),rotation=mul(ry(yaw),rx(pitch)),base=mul(view,rotation);
 const stone=(x,y,z,sx,sy,sz,color,alpha=1,showSignal=false)=>{const model=mul(base,mul(tr(x,y,z),sc(sx,sy,sz)));draw(showSignal?shell:plainShell,model,mul(projection,model),color,false,alpha);};
 // Draw the three surrounding stones as independent solid meshes.
 stone(0,-.88,-.02,1.00,.34,.82,[.37,.39,.35],1);
 stone(-1.22,-.20,.04,.57,.48,.66,[.43,.42,.37],1);
 stone(1.22,-.18,.02,.59,.46,.64,[.39,.42,.39],1);
 // Exploded view offsets illustrative interior meshes far enough to clear the shell silhouette. They remain schematic, not scan-derived discoveries.
 const innerShift=viewMode==="exploded"?1.70:0;
 // Four schematic strata remain controllable in every view mode.
 // In exploded mode they separate clearly; otherwise they sit nested within the shell.
 // They are interface illustrations, never inferred from acoustic measurements.
 const layerSpecs=[
  {scale:[.43,.30,.39],color:[.30,.66,.76]},
  {scale:[.48,.29,.43],color:[.48,.62,.43]},
  {scale:[.42,.27,.38],color:[.72,.57,.34]},
  {scale:[.34,.23,.31],color:[.68,.43,.36]}
 ];
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.disable(gl.CULL_FACE);
 layerSpecs.forEach((layer,index)=>{
  const state=layerState[index]||layerDefaults[index];if(!state.visible)return;
  const separated=viewMode==="exploded";
  const x=0;
  const y=separated?state.y*1.32:.12+state.y*.035;
  const scale=separated?layer.scale:layer.scale.map(value=>value*(.78+index*.045));
  const model=mul(base,mul(tr(x,y,0),mul(rz(state.rot),sc(scale[0],scale[1],scale[2]))));
  draw(strata[index],model,mul(projection,model),layer.color,false,separated?.34:.13);
 });
 gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);
 const cavity=interiorState.cavity;
 const cavityModel=mul(base,mul(tr(innerShift+cavity.x,.12+cavity.y,.035+cavity.z),mul(rx(cavity.rx),mul(ry(cavity.ry),mul(rz(cavity.rz),sc(.48*cavity.scale,.27*cavity.scale,.39*cavity.scale))))));
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.disable(gl.CULL_FACE);
 if(cavity.visible)draw(cavityMesh,cavityModel,mul(projection,cavityModel),[.025,.10,.16],false,.24);
 gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);
 const object=interiorState.object;
 const objectModel=mul(base,mul(tr(innerShift+.055+object.x,.12+object.y,-.14+object.z),mul(rx(object.rx),mul(ry(object.ry),mul(rz(object.rz),sc(.205*object.scale,.155*object.scale,.245*object.scale))))));
 if(object.visible)draw(innerObjectMesh,objectModel,mul(projection,objectModel),[.92,.56,.20],false,.98);
 // A transparent shell (or half-shell cutaway) reveals the separate illustrative interior.
 const shellModel=mul(base,mul(tr(0,.12,0),sc(1.08,.78,.91)));
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
 if(viewMode==="cutaway")gl.disable(gl.CULL_FACE);else gl.enable(gl.CULL_FACE);
 draw(viewMode==="cutaway"?halfShell:shell,shellModel,mul(projection,shellModel),[.56,.53,.44],true,viewMode==="cutaway"?.30:.20);
 spatialEvidence.forEach(point=>{
  // Coordinates are normalized rock-local positions, while uncertaintyMeters is metric.
  // Keep those units separate: use a fixed locator marker and report metric uncertainty in diagnostics.
  const markerRadius=.035;
  const model=mul(base,mul(tr(point.x*.92,.12+point.y*.70,point.z*.82),sc(markerRadius,markerRadius,markerRadius)));
  draw(directionMarker,model,mul(projection,model),[.96,.28,.16],false,.95);
 });
 gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);
 const label=document.getElementById("rockAnomalyLabel");
 const count=angleValues.filter(v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))).length;
 if(label)label.textContent="نمای اصلی فقط هندسه نمایشی سنگ است؛ در حالت جداسازی، اجزای داخلی شماتیک به بیرون پوسته منتقل می‌شوند. لایه‌ها، حفره و جسم داخلی به‌صورت پیش‌فرض پنهان‌اند؛ در صورت فعال‌کردن دستی، صرفاً اجزای شماتیک برای ابزارهای برش و چرخش هستند و یافته اسکن نیستند. "+(count?count+" ثبت دارای شاخص عددی است، اما سمت‌نما و مختصات فضایی کالیبره‌شده در دسترس نیست؛ بنابراین هیچ نقطه یا ناحیه‌ای روی سنگ مکان‌یابی نمی‌شود.":"هنوز داده ثبت‌شده‌ای برای نمایش وجود ندارد.")+" بازسازی عمق و شکل داخلی انجام نشده است.";
 // No directional markers are drawn from array positions alone.
 if(fallback)fallback.hidden=true;
}
function bindInteriorControls(){
 const root=document.getElementById("rockInteriorControls");if(!root||root.dataset.bound)return;root.dataset.bound="1";
 root.querySelectorAll("[data-interior]").forEach(row=>{const key=row.dataset.interior,visible=row.querySelector("[data-visible]");const update=()=>{const next={visible:!!visible.checked};row.querySelectorAll("[data-axis]").forEach(input=>{const axis=input.dataset.axis,value=Number(input.value);next[axis]=axis==="scale"?value/100:axis==="rx"||axis==="ry"||axis==="rz"?value*Math.PI/180:value/100;});interiorState[key]=next;render(vals,stability,yaw,pitch,zoom,angleValues);};row.querySelectorAll("input").forEach(input=>input.addEventListener("input",update));});
 const reset=document.getElementById("rockInteriorReset");if(reset)reset.addEventListener("click",()=>{interiorState=JSON.parse(JSON.stringify(interiorDefaults));root.querySelectorAll("[data-interior]").forEach(row=>{row.querySelector("[data-visible]").checked=false;row.querySelectorAll("[data-axis]").forEach(input=>input.value=input.dataset.axis==="scale"?"100":"0");});render(vals,stability,yaw,pitch,zoom,angleValues);});
}
function bindLayerControls(){
 const root=document.getElementById("rockLayerControls");if(!root||root.dataset.bound)return;root.dataset.bound="1";
 root.querySelectorAll(".rock-layer-control").forEach(row=>{const index=Number(row.dataset.layer),visible=row.querySelector("[data-layer-visible]"),y=row.querySelector("[data-layer-y]"),rot=row.querySelector("[data-layer-rot]");const update=()=>{layerState[index]={visible:!!visible.checked,y:Number(y.value)/100,rot:Number(rot.value)*Math.PI/180};render(vals,stability,yaw,pitch,zoom,angleValues);};[visible,y,rot].forEach(control=>control.addEventListener("input",update));});
 const reset=document.getElementById("rockLayersReset");if(reset)reset.addEventListener("click",()=>{layerState=layerDefaults.map(v=>({...v}));root.querySelectorAll(".rock-layer-control").forEach((row,index)=>{row.querySelector("[data-layer-visible]").checked=false;row.querySelector("[data-layer-y]").value=String([72,27,-20,-63][index]);row.querySelector("[data-layer-rot]").value="0";});render(vals,stability,yaw,pitch,zoom,angleValues);});
}
function syncInteriorRow(key){
 const row=document.querySelector('#rockInteriorControls [data-interior="'+key+'"]');if(!row)return;
 const item=interiorState[key];const visible=row.querySelector("[data-visible]");if(visible)visible.checked=item.visible;
 row.querySelectorAll("[data-axis]").forEach(input=>{const axis=input.dataset.axis;const value=item[axis];input.value=axis==="scale"?String(Math.round(value*100)):axis==="rx"||axis==="ry"||axis==="rz"?String(Math.round(value*180/Math.PI)):String(Math.round(value*100));});
}
function syncLayerRow(index){
 const row=document.querySelector('#rockLayerControls .rock-layer-control[data-layer="'+index+'"]');if(!row)return;
 const item=layerState[index];const visible=row.querySelector("[data-layer-visible]"),y=row.querySelector("[data-layer-y]"),rot=row.querySelector("[data-layer-rot]");
 if(visible)visible.checked=item.visible;if(y)y.value=String(Math.round(item.y*100));if(rot)rot.value=String(Math.round(item.rot*180/Math.PI));
}
window.ELIRock3D={
 render,setPhoto,
 setSpatialEvidence(points){spatialEvidence=Array.isArray(points)?points.filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)):[];render(vals,stability,yaw,pitch,zoom,angleValues);return spatialEvidence.length;},
 setMode(mode){if(["transparent","cutaway","exploded"].includes(mode)){viewMode=mode;render(vals,stability,yaw,pitch,zoom,angleValues);}},
 setLayer(index,patch){if(index<0||index>=layerState.length)return false;layerState[index]={...layerState[index],...patch};syncLayerRow(index);render(vals,stability,yaw,pitch,zoom,angleValues);return true;},
 setInterior(key,patch){if(!interiorState[key])return false;interiorState[key]={...interiorState[key],...patch};syncInteriorRow(key);render(vals,stability,yaw,pitch,zoom,angleValues);return true;},
 rotateInterior(key,axis,delta){if(!interiorState[key]||!["rx","ry","rz"].includes(axis))return false;interiorState[key][axis]+=delta;syncInteriorRow(key);render(vals,stability,yaw,pitch,zoom,angleValues);return true;},
 resetLayers(){layerState=layerDefaults.map(v=>({...v}));layerState.forEach((_,i)=>syncLayerRow(i));render(vals,stability,yaw,pitch,zoom,angleValues);},
 resetInterior(){interiorState=JSON.parse(JSON.stringify(interiorDefaults));Object.keys(interiorState).forEach(syncInteriorRow);render(vals,stability,yaw,pitch,zoom,angleValues);}
};
["rockViewTransparent","rockViewCutaway","rockViewExploded"].forEach((id,index)=>{const button=document.getElementById(id);if(button)button.addEventListener("click",()=>window.ELIRock3D.setMode(["transparent","cutaway","exploded"][index]));});
const imageInput=document.getElementById("rockImageInput");if(imageInput)imageInput.addEventListener("change",()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(!/^image\//.test(file.type)){alert("لطفاً یک فایل تصویری انتخاب کن.");return;}const reader=new FileReader();reader.onload=()=>setPhoto(String(reader.result));reader.onerror=()=>{const f=document.getElementById("rock3dFallback");if(f){f.hidden=false;f.textContent="خواندن فایل عکس ناموفق بود.";} };reader.readAsDataURL(file);});let lastCssWidth=0,lastCssHeight=0;
function refreshCanvasSize(){
 const width=Math.max(1,Math.floor(canvas.clientWidth)),height=Math.max(1,Math.floor(canvas.clientHeight));
 if(width!==lastCssWidth||height!==lastCssHeight){lastCssWidth=width;lastCssHeight=height;render(vals,stability,yaw,pitch,zoom,angleValues);}
}
window.addEventListener("resize",refreshCanvasSize,{passive:true});
window.addEventListener("orientationchange",()=>setTimeout(refreshCanvasSize,120),{passive:true});
if(typeof ResizeObserver!=="undefined"){
 const canvasObserver=new ResizeObserver(refreshCanvasSize);
 canvasObserver.observe(canvas);
}
bindLayerControls();bindInteriorControls();render(vals,0,0,-.18,1);
})();