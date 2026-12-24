(function(){
"use strict";
const canvas=document.getElementById("eaRockSection");if(!canvas)return;
const fallback=document.getElementById("rock3dFallback");
const gl=canvas.getContext("webgl",{alpha:false,antialias:true,powerPreference:"low-power"})||canvas.getContext("experimental-webgl");
if(!gl){if(fallback)fallback.hidden=false;return;}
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
 const p=[],n=[],uv=[],sig=[],ix=[];
 for(let y=0;y<=lat;y++){const th=Math.PI*y/lat;for(let x=0;x<=lon;x++){
  const ph=phi0+(phi1-phi0)*x/lon;
  const wave=1+0.018*Math.sin(3*ph+0.7)*Math.sin(4*th)+0.010*Math.sin(7*ph-1.1)*Math.cos(5*th)+0.006*Math.sin(13*ph+2*th);
  const r=wave*(1+0.004*Math.sin(21*ph+9*th));
  const xx=Math.sin(th)*Math.cos(ph)*r, yy=Math.cos(th)*r, zz=Math.sin(th)*Math.sin(ph)*r;
  p.push(xx,yy,zz);n.push(xx,yy,zz);uv.push(x/lon,1-y/lat);sig.push(0);
 }}
 for(let y=0;y<lat;y++)for(let x=0;x<lon;x++){const a=y*(lon+1)+x,b=a+lon+1;ix.push(a,a+1,b,b,a+1,b+1);}
 const pb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(p),gl.STATIC_DRAW);
 const nb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,nb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(n),gl.STATIC_DRAW);
 const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(ix),gl.STATIC_DRAW);
 const ub=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,ub);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(uv),gl.STATIC_DRAW);
 const sb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,sb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(sig),gl.DYNAMIC_DRAW);
 return{pb,nb,ub,sb,ib,count:ix.length,lat,lon,phi0,phi1};
}
function primitive(pos,norm,uvs,indices){
 const make=(target,data,usage)=>{const b=gl.createBuffer();gl.bindBuffer(target,b);gl.bufferData(target,data,usage);return b;};
 return{pb:make(gl.ARRAY_BUFFER,new Float32Array(pos),gl.STATIC_DRAW),nb:make(gl.ARRAY_BUFFER,new Float32Array(norm),gl.STATIC_DRAW),ub:make(gl.ARRAY_BUFFER,new Float32Array(uvs),gl.STATIC_DRAW),sb:make(gl.ARRAY_BUFFER,new Float32Array(pos.length/3).fill(0),gl.STATIC_DRAW),ib:make(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW),count:indices.length};
}
function boxGeometry(){
 const p=[],n=[],uv=[],ix=[];
 const faces=[
  [[0,0,1],[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]],
  [[0,0,-1],[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]],
  [[1,0,0],[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]],
  [[-1,0,0],[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]],
  [[0,1,0],[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]],
  [[0,-1,0],[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]]
 ];
 faces.forEach(f=>{const b=p.length/3;for(let j=1;j<=4;j++){p.push(...f[j]);n.push(...f[0]);uv.push(j===2||j===3?1:0,j>=3?1:0);}ix.push(b,b+1,b+2,b,b+2,b+3);});
 return primitive(p,n,uv,ix);
}
function cylinderGeometry(segments=16){
 const p=[],n=[],uv=[],ix=[];
 for(let i=0;i<=segments;i++){const a=i/segments*Math.PI*2,x=Math.cos(a),z=Math.sin(a);p.push(x,-.5,z,x,.5,z);n.push(x,0,z,x,0,z);uv.push(i/segments,0,i/segments,1);}
 for(let i=0;i<segments;i++){const a=i*2,b=a+1,c=a+2,d=a+3;ix.push(a,c,b,b,c,d);}
 return primitive(p,n,uv,ix);
}
const packMesh=boxGeometry(), cigaretteMesh=cylinderGeometry();const start=0,end=Math.PI*2;
const shell=mesh(0,start,end), halfShell=mesh(0,start,Math.PI), plainShell=mesh(0,start,end), cavityMesh=mesh(7,0,Math.PI*2,36,52), innerObjectMesh=mesh(8,0,Math.PI*2,36,52), strata=[mesh(1,start,end),mesh(2,start,end),mesh(3,start,end),mesh(4,start,end)];
let viewMode="transparent";
let objectModel={label:"جسمی از دوربین تحلیل نشده",shape:"unknown",packageOpen:false,cigaretteCount:null,cigarettesVisible:false,stoneVisible:false,stoneShape:"unknown",notes:""};
const directionMarker=mesh(5,0,Math.PI*2,18,24);
const anomalyVolume=mesh(6,0,Math.PI*2,28,40);
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function persp(f,asp,n,far){const q=1/Math.tan(f/2),z=1/(n-far);return new Float32Array([q/asp,0,0,0,0,q,0,0,0,0,(far+n)*z,-1,0,0,2*far*n*z,0]);}
function tr(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rx(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function ry(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function sc(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function draw(o,model,mvp,color,textured=false,alpha=1){gl.bindBuffer(gl.ARRAY_BUFFER,o.pb);gl.enableVertexAttribArray(L.p);gl.vertexAttribPointer(L.p,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.nb);gl.enableVertexAttribArray(L.n);gl.vertexAttribPointer(L.n,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.ub);gl.enableVertexAttribArray(L.uv);gl.vertexAttribPointer(L.uv,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.sb);gl.vertexAttribPointer(L.sig,1,gl.FLOAT,false,0,0);gl.enableVertexAttribArray(L.sig);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,o.ib);gl.uniform1f(L.useTex,textured&&hasPhoto?1:0);gl.activeTexture(gl.TEXTURE0);if(photoTexture)gl.bindTexture(gl.TEXTURE_2D,photoTexture);gl.uniform1i(L.tex,0);gl.uniformMatrix4fv(L.u,false,model);gl.uniformMatrix4fv(L.m,false,mvp);gl.uniform3fv(L.c,color);gl.uniform1f(L.a,alpha);gl.drawElements(gl.TRIANGLES,o.count,gl.UNSIGNED_SHORT,0);}
function updateSignalMesh(o,values,angles){
 const valid=[];
 (Array.isArray(angles)?angles:[]).forEach((v,i)=>{
  if(v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v)))
   valid.push({i,value:Math.max(0,Math.min(100,Number(v)))/100,theta:-Math.PI/2+i*Math.PI*2/5});
 });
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
 window.ELIRock3DPattern=count===5?"پوشش پنج‌جهته":count?"پوشش محدود · "+count+" جهت از ۵":"بدون داده جهت‌دار";
 canvas.dataset.pattern=window.ELIRock3DPattern;
 canvas.dataset.observedDirections=String(count);
 canvas.setAttribute("aria-label","مدل سه‌بعدی سنگ؛ بخش رنگی فقط جهت‌های ثبت‌شده و بخش هاشورخورده ناحیه بدون داده را نشان می‌دهد؛ بدون بازسازی عمق داخلی");
}
function resize(){const d=Math.min(2,devicePixelRatio||1),w=Math.max(1,Math.floor(canvas.clientWidth*d)),h=Math.max(1,Math.floor(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);}
let yaw=0,pitch=-.18,zoom=1,vals=Array(12).fill(0),stability=0,angleValues=[];
function render(v,s,y,p,z,angles){
 vals=Array.isArray(v)?v.slice(0,12):vals;stability=s||0;yaw=y||0;pitch=p||0;zoom=z||1;angleValues=Array.isArray(angles)?angles.slice(0,5):angleValues;
 updateSignalMesh(shell,vals,angleValues);resize();gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
 gl.clearColor(.018,.055,.085,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);
 const projection=persp(Math.PI/4,canvas.width/canvas.height,.1,100),view=tr(0,0,-4.65/zoom),rotation=mul(ry(yaw),rx(pitch)),base=mul(view,rotation);
 const stone=(x,y,z,sx,sy,sz,color,alpha=1,showSignal=false)=>{const model=mul(base,mul(tr(x,y,z),sc(sx,sy,sz)));draw(showSignal?shell:plainShell,model,mul(projection,model),color,false,alpha);};
 // Render only camera-confirmed visible geometry; do not invent package contents or hidden stones.
 const showStone=objectModel.stoneVisible===true;
 const knownShape=objectModel.shape;
 const hasObject=knownShape!=="unknown";
 const objectBox=objectModel.objectBox&&typeof objectModel.objectBox==="object"?objectModel.objectBox:null;
 const boxNum=(key,fallback)=>objectBox&&Number.isFinite(Number(objectBox[key]))?Math.max(0,Math.min(1,Number(objectBox[key]))):fallback;
 const boxW=boxNum("width",knownShape==="rectangular"?.46:knownShape==="cylindrical"?.25:.36);
 const boxH=boxNum("height",knownShape==="rectangular"?.56:.58);
 const boxX=boxNum("x",.27),boxY=boxNum("y",.20);
 const objectX=(boxX+boxW/2-.5)*1.55,objectY=.72-(boxY+boxH/2)*1.05;
 const objectScale=knownShape==="rectangular"?[Math.max(.22,boxW*1.55),Math.max(.28,boxH*1.18),Math.max(.18,boxW*.78)]:knownShape==="cylindrical"?[Math.max(.18,boxW*.82),Math.max(.28,boxH*1.18),Math.max(.18,boxW*.82)]:[Math.max(.22,boxW*1.3),Math.max(.25,boxH*1.05),Math.max(.2,boxW*1.15)];
 const objectMatrix=mul(base,mul(tr(objectX,objectY,0),sc(...objectScale)));
 const cigCount=objectModel.cigarettesVisible&&Number.isInteger(objectModel.cigaretteCount)?Math.max(0,Math.min(30,objectModel.cigaretteCount)):0;
 // Draw only visibly counted contents, then overlay an open package translucently.
 if(cigCount>0){
  const cols=Math.min(5,Math.max(1,cigCount)),rows=Math.ceil(cigCount/cols);
  for(let i=0;i<cigCount;i++){
   const col=i%cols,row=Math.floor(i/cols),x=objectX+(col-(cols-1)/2)*Math.max(.035,objectScale[0]*.24),y=objectY+(row-(rows-1)/2)*Math.max(.035,objectScale[1]*.16),z=.025;
   const cm=mul(base,mul(tr(x,y,z),mul(ry(.04),sc(Math.max(.018,objectScale[0]*.045),Math.max(.12,objectScale[1]*.42),Math.max(.018,objectScale[0]*.045)))));
   draw(cigaretteMesh,cm,mul(projection,cm),[.83,.78,.63]);
  }
 }
 if(hasObject){
  if(objectModel.packageOpen){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);}
  if(knownShape==="cylindrical")draw(cigaretteMesh,objectMatrix,mul(projection,objectMatrix),[.10,.35,.55],false,(objectModel.packageOpen ? 0.38 : 1));
  else if(knownShape==="irregular")draw(plainShell,objectMatrix,mul(projection,objectMatrix),[.34,.40,.45],false,(objectModel.packageOpen ? 0.38 : 1));
  else draw(packMesh,objectMatrix,mul(projection,objectMatrix),[.10,.35,.55],false,(objectModel.packageOpen ? 0.38 : 1));
  if(objectModel.packageOpen){gl.depthMask(true);gl.disable(gl.BLEND);}
 }

 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
 if(viewMode==="cutaway")gl.disable(gl.CULL_FACE);else gl.enable(gl.CULL_FACE);
 if(showStone){
  const stoneBox=objectModel.stoneBox&&typeof objectModel.stoneBox==="object"?objectModel.stoneBox:null;
  const sbn=(key,fallback)=>stoneBox&&Number.isFinite(Number(stoneBox[key]))?Math.max(0,Math.min(1,Number(stoneBox[key]))):fallback;
  const sw=sbn("width",.72),sh=sbn("height",.38),sx=(sbn("x",.14)+sw/2-.5)*1.55,sy=.72-(sbn("y",.50)+sh/2)*1.05;
  const stoneScale=objectModel.stoneShape==="flat"?[Math.max(.5,sw*1.55),Math.max(.14,sh*.9),.92]:[Math.max(.5,sw*1.55),Math.max(.24,sh*1.15),.91];
  const shellModel=mul(base,mul(tr(sx,sy,0),sc(...stoneScale)));
  draw(viewMode==="cutaway"?halfShell:shell,shellModel,mul(projection,shellModel),[.56,.53,.44],false,viewMode==="cutaway"?.42:.88);
 }
 gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);
 const label=document.getElementById("rockAnomalyLabel");
 const count=angleValues.filter(v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))).length;
 if(label)label.textContent="مدل دیداری: "+objectModel.label+" · شکل: "+(knownShape==="rectangular"?"مستطیلی":knownShape==="cylindrical"?"استوانه‌ای":knownShape==="irregular"?"نامنظم":"نامشخص")+(objectModel.cigarettesVisible?" · "+cigCount+" سیگارِ واقعاً قابل مشاهده":objectModel.packageOpen?" · تعداد سیگار قابل شمارش نیست":" · محتویات بسته بسته قابل مشاهده نیست")+(showStone?" · سنگ زیر جسم در تصویر دیده شده":" · سنگ زیر جسم در تصویر تأیید نشده")+". "+(objectModel.notes||"هندسه سه‌بعدی تقریبی است و از عکس عمق واقعی استخراج نمی‌شود.")+" "+(count?count+" جهت صوتی ثبت شده؛ نشانگرها فقط جهت‌ها را نشان می‌دهند.":"داده جهت‌دار صوتی موجود نیست.");
 if(count){
  angleValues.forEach((value,i)=>{if(!Number.isFinite(Number(value)))return;const strength=Math.max(0,Math.min(1,Number(value)/100));const theta=-Math.PI/2+i*Math.PI*2/5;const x=Math.cos(theta)*.91,z=Math.sin(theta)*.79;const size=.035+.035*strength;const marker=mul(base,mul(tr(x,.02,z),sc(size,size,size)));draw(directionMarker,marker,mul(projection,marker),strength>.55?[1,.34,.08]:[.08,.82,.92]);});
 }
 if(fallback)fallback.hidden=true;
}
window.ELIRock3D={render,setPhoto,resetObjectModel(){objectModel={label:"هنوز از تصویر تحلیل نشده",shape:"unknown",packageOpen:false,cigaretteCount:null,cigarettesVisible:false,stoneVisible:false,stoneShape:"unknown",objectBox:null,stoneBox:null,notes:"برای تشخیص جسم و سنگ، تحلیل تصویر دوربین را اجرا کن."};render(vals,stability,yaw,pitch,zoom,angleValues);},setObjectModel(model){if(!model||typeof model!=="object")return;objectModel={label:"جسم دیده‌شده",shape:"unknown",packageOpen:false,cigaretteCount:null,cigarettesVisible:false,stoneVisible:false,stoneShape:"unknown",objectBox:null,stoneBox:null,notes:"",...model};render(vals,stability,yaw,pitch,zoom,angleValues);},setMode(mode){if(["transparent","cutaway"].includes(mode)){viewMode=mode;render(vals,stability,yaw,pitch,zoom,angleValues);}}};
["rockViewTransparent","rockViewCutaway"].forEach((id,index)=>{const button=document.getElementById(id);if(button)button.addEventListener("click",()=>window.ELIRock3D.setMode(index===1?"cutaway":"transparent"));});

const imageInput=document.getElementById("rockImageInput");if(imageInput)imageInput.addEventListener("change",()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(!/^image\//.test(file.type)){alert("لطفاً یک فایل تصویری انتخاب کن.");return;}const reader=new FileReader();reader.onload=()=>setPhoto(String(reader.result));reader.onerror=()=>{const f=document.getElementById("rock3dFallback");if(f){f.hidden=false;f.textContent="خواندن فایل عکس ناموفق بود.";} };reader.readAsDataURL(file);});window.addEventListener("resize",()=>render(vals,stability,yaw,pitch,zoom));render(vals,0,0,-.18,1);
})();