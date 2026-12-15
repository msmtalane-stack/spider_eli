(function(){
"use strict";
const canvas=document.getElementById("eaRockSection");if(!canvas)return;
const fallback=document.getElementById("rock3dFallback");
const gl=canvas.getContext("webgl",{alpha:false,antialias:true,powerPreference:"low-power"})||canvas.getContext("experimental-webgl");
if(!gl){if(fallback)fallback.hidden=false;return;}
const vs=`attribute vec3 aPosition;attribute vec3 aNormal;attribute vec2 aUV;attribute float aSignal;uniform mat4 uMVP;uniform mat4 uModel;varying vec3 vNormal;varying vec3 vPos;varying vec2 vUV;varying float vSignal;void main(){vNormal=mat3(uModel)*aNormal;vPos=aPosition;vUV=aUV;vSignal=aSignal;gl_Position=uMVP*vec4(aPosition,1.0);}`;
const fs=`precision mediump float;uniform vec3 uColor;uniform float uAlpha;uniform float uUseTexture;uniform sampler2D uTexture;varying vec3 vNormal;varying vec3 vPos;varying vec2 vUV;varying float vSignal;void main(){vec3 n=normalize(vNormal);vec3 light=normalize(vec3(-0.45,0.8,0.9));float d=max(dot(n,light),0.0);float grain=0.94+0.06*sin(vPos.x*48.0+sin(vPos.y*31.0)*2.0)*sin(vPos.z*39.0);float rim=pow(1.0-max(dot(n,normalize(vec3(0.0,0.0,1.0))),0.0),2.0);vec3 c=uColor*grain*(0.27+0.73*d)+vec3(0.08,0.34,0.43)*rim*0.28;vec3 photo=texture2D(uTexture,vUV).rgb; c=mix(c,photo*(0.72+0.28*d),uUseTexture);vec3 heat=mix(vec3(0.05,0.65,0.78),vec3(1.0,0.34,0.08),vSignal);c=mix(c,heat,0.10+0.62*vSignal);gl_FragColor=vec4(c,uAlpha);}`;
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
const start=Math.PI*.70,end=Math.PI*2.30;
const shell=mesh(0,start,end), strata=[mesh(1,start,end),mesh(2,start,end),mesh(3,start,end),mesh(4,start,end)];
const directionMarker=mesh(5,0,Math.PI*2,18,24);
const anomalyVolume=mesh(6,0,Math.PI*2,28,40);
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function persp(f,asp,n,far){const q=1/Math.tan(f/2),z=1/(n-far);return new Float32Array([q/asp,0,0,0,0,q,0,0,0,0,(far+n)*z,-1,0,0,2*far*n*z,0]);}
function tr(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rx(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function ry(a){let c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function sc(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function draw(o,model,mvp,color,textured=false,alpha=1){gl.bindBuffer(gl.ARRAY_BUFFER,o.pb);gl.enableVertexAttribArray(L.p);gl.vertexAttribPointer(L.p,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.nb);gl.enableVertexAttribArray(L.n);gl.vertexAttribPointer(L.n,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.ub);gl.enableVertexAttribArray(L.uv);gl.vertexAttribPointer(L.uv,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,o.sb);gl.vertexAttribPointer(L.sig,1,gl.FLOAT,false,0,0);gl.enableVertexAttribArray(L.sig);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,o.ib);gl.uniform1f(L.useTex,textured&&hasPhoto?1:0);gl.activeTexture(gl.TEXTURE0);if(photoTexture)gl.bindTexture(gl.TEXTURE_2D,photoTexture);gl.uniform1i(L.tex,0);gl.uniformMatrix4fv(L.u,false,model);gl.uniformMatrix4fv(L.m,false,mvp);gl.uniform3fv(L.c,color);gl.uniform1f(L.a,alpha);gl.drawElements(gl.TRIANGLES,o.count,gl.UNSIGNED_SHORT,0);}
function updateSignalMesh(o,values){
 const data=Array.from({length:12},(_,i)=>Math.max(0,Number(values[i])||0));
 const peak=Math.max(0,...data),norm=data.map(v=>peak>0?v/peak:0);
 const active=norm.map(v=>v>=.62),activeCount=active.filter(Boolean).length;
 let clusters=0;for(let i=0;i<12;i++)if(active[i]&&!active[(i+11)%12])clusters++;
 const mean=norm.reduce((s,v)=>s+v,0)/12;
 const variance=norm.reduce((s,v)=>s+(v-mean)*(v-mean),0)/12;
 const alternating=norm.reduce((s,v,i)=>s+(i?Math.abs(v-norm[i-1]):0),0)/11;
 let pattern="نامنظم";
 if(peak<=0.000001||activeCount===0)pattern="بدون تغییر مشخص";
 else if(activeCount<=2&&clusters<=2)pattern="الگوی باریک شبیه ترک";
 else if(activeCount>=4&&clusters<=2)pattern="الگوی پهن شبیه حفره";
 else if(alternating>0.42&&variance>0.055)pattern="الگوی لایه‌ای";
 window.ELIRock3DPattern=pattern;
 canvas.dataset.pattern=pattern;
 canvas.setAttribute("aria-label","مدل سه‌بعدی پاسخ پالس: "+pattern+"؛ نمایش شماتیک و غیرمکانی");
 const p=[],n=[],sig=[];
 for(let y=0;y<=o.lat;y++){
  const th=Math.PI*y/o.lat;
  for(let x=0;x<=o.lon;x++){
   const ph=o.phi0+(o.phi1-o.phi0)*x/o.lon;
   const k=Math.min(11,Math.floor(x/o.lon*12));
   const raw=norm[k]||0;
   const left=norm[Math.max(0,k-1)]||0,right=norm[Math.min(11,k+1)]||0;
   const local=Math.max(0,Math.min(1,raw*.72+(left+right)*.14));
   const wave=1+0.018*Math.sin(3*ph+0.7)*Math.sin(4*th)+0.010*Math.sin(7*ph-1.1)*Math.cos(5*th)+0.006*Math.sin(13*ph+2*th);
   const angular=Math.sin(th);
   let relief=0;
   if(pattern==="الگوی باریک شبیه ترک"){
    const ridge=Math.max(0,local-.28)/.72;
    relief= Math.pow(ridge,1.35)*(.12+.12*Math.pow(Math.sin(th),.7));
   }else if(pattern==="الگوی پهن شبیه حفره"){
    relief=Math.pow(local,1.25)*(.12+.13*Math.pow(Math.sin(th),1.2));
   }else if(pattern==="الگوی لایه‌ای"){
    relief=local*(.045+.045*Math.sin(th*18+local*4));
   }else{
    relief=local*(.15+.05*Math.sin(ph*9+th*5));
   }
   const r=wave*(1+0.004*Math.sin(21*ph+9*th))-relief*angular;
   const xx=Math.sin(th)*Math.cos(ph)*r,yy=Math.cos(th)*r,zz=Math.sin(th)*Math.sin(ph)*r;
   p.push(xx,yy,zz);n.push(xx,yy,zz);sig.push(local);
  }
 }
 gl.bindBuffer(gl.ARRAY_BUFFER,o.pb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(p),gl.DYNAMIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.nb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(n),gl.DYNAMIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.sb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(sig),gl.DYNAMIC_DRAW);
}
function resize(){const d=Math.min(2,devicePixelRatio||1),w=Math.max(1,Math.floor(canvas.clientWidth*d)),h=Math.max(1,Math.floor(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);}
let yaw=0,pitch=-.18,zoom=1,vals=Array(12).fill(0),stability=0,angleValues=[];
function render(v,s,y,p,z,angles){vals=Array.isArray(v)?v.slice(0,12):vals;stability=s||0;yaw=y||0;pitch=p||0;zoom=z||1;angleValues=Array.isArray(angles)?angles.slice(0,5):angleValues;updateSignalMesh(shell,vals);resize();gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.clearColor(.018,.055,.085,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);
 const projection=persp(Math.PI/4,canvas.width/canvas.height,.1,100),view=tr(0,0,-3.35/zoom),rotation=mul(ry(yaw),rx(pitch)),base=mul(view,rotation);
 const shape=mul(base,sc(1.28,.88,1.02));
 const layers=[{k:0.83,c:[.67,.43,.24]},{k:.66,c:[.43,.53,.42]},{k:.49,c:[.63,.57,.39]},{k:.32,c:[.36,.44,.53]},{k:.16,c:[.22,.31,.38]}];
 layers.forEach((v,i)=>{const m=mul(base,mul(tr(.02-i*.012,0,.012),sc(1.28*v.k,.88*v.k,1.02*v.k)));draw(strata[Math.min(i,3)],m,mul(projection,m),v.c);});
 const pattern=canvas.dataset.pattern||"بدون تغییر مشخص";
 const label=document.getElementById("rockAnomalyLabel");
 const active=pattern!=="بدون تغییر مشخص"&&pattern!=="نامنظم";
 const hasAngles=angleValues.length===5&&angleValues.some(v=>Number(v)>0);
 if(label)label.textContent=hasAngles?("نمای پنج‌جهته: حجم هر ناحیه متناسب با اختلاف ثبت همان زاویه است؛ این‌ها نواحی پاسخ صوتی‌اند، نه جسم بازسازی‌شده."):active?("الگوی زمانی فعلی: "+pattern+" · حجم شماتیک است و مکان و اندازه واقعی کالیبره نشده."):"هنوز ناهنجاری پایدار قابل نمایش نیست؛ ثبت‌های بیشتری لازم است.";
 if(active||hasAngles){
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  if(hasAngles){
   angleValues.forEach((value,i)=>{
    const strength=Math.max(0,Math.min(1,(Number(value)||0)/100));
    if(strength<.025)return;
    const theta=-Math.PI/2+i*Math.PI*2/5;
    const x=Math.cos(theta)*.43,y0=Math.sin(theta)*.30;
    const length=.10+.30*strength, width=.055+.12*strength, depth=.075+.11*strength;
    const lobe=mul(base,mul(tr(x,y0,.015),mul(ry(theta),sc(length,width,depth))));
    const color=strength>.65?[1,.28,.08]:strength>.35?[1,.62,.12]:[.08,.78,.96];
    draw(anomalyVolume,lobe,mul(projection,lobe),color,false,.72);
   });
  }else if(active){
   let dims=[.20,.14,.18],color=[.08,.82,.96];
   if(pattern==="الگوی باریک شبیه ترک"){dims=[.39,.045,.075];color=[1,.43,.12];}
   else if(pattern==="الگوی پهن شبیه حفره"){dims=[.22,.17,.19];color=[1,.30,.10];}
   else if(pattern==="الگوی لایه‌ای"){dims=[.30,.055,.23];color=[.12,.72,1];}
   const volume=mul(base,mul(tr(0,-.015,-.035),sc(dims[0],dims[1],dims[2])));
   draw(anomalyVolume,volume,mul(projection,volume),color,false,.62);
  }
  gl.depthMask(true);gl.disable(gl.BLEND);
 }
 angleValues.forEach((value,i)=>{const strength=Math.max(0,Math.min(1,(Number(value)||0)/100));const theta=-Math.PI/2+i*Math.PI*2/5;const x=Math.cos(theta)*.48,y0=Math.sin(theta)*.30;const size=.055+.075*strength;const marker=mul(base,mul(tr(x,y0,.20),sc(size,size,size)));draw(directionMarker,marker,mul(projection,marker),strength>.55?[1,.34,.08]:[.08,.82,.92]);});
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.disable(gl.DEPTH_TEST);draw(shell,shape,mul(projection,shape),[.30,.55,.63],true,.24);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);
 if(fallback)fallback.hidden=true;
}
window.ELIRock3D={render,setPhoto};
const imageInput=document.getElementById("rockImageInput");if(imageInput)imageInput.addEventListener("change",()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(!/^image\//.test(file.type)){alert("لطفاً یک فایل تصویری انتخاب کن.");return;}const reader=new FileReader();reader.onload=()=>setPhoto(String(reader.result));reader.onerror=()=>{const f=document.getElementById("rock3dFallback");if(f){f.hidden=false;f.textContent="خواندن فایل عکس ناموفق بود.";} };reader.readAsDataURL(file);});window.addEventListener("resize",()=>render(vals,stability,yaw,pitch,zoom));render(vals,0,0,-.18,1);
})();