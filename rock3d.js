(function(){
"use strict";
const canvas=document.getElementById("eaRockSection");if(!canvas)return;
const fallback=document.getElementById("rock3dFallback");
const gl=canvas.getContext("webgl",{alpha:false,antialias:true,powerPreference:"low-power"})||canvas.getContext("experimental-webgl");
if(!gl){if(fallback)fallback.hidden=false;return;}
const vs=`attribute vec3 aPosition;attribute vec3 aNormal;uniform mat4 uMVP;uniform mat4 uModel;varying vec3 vNormal;void main(){vNormal=mat3(uModel)*aNormal;gl_Position=uMVP*vec4(aPosition,1.0);}`;
const fs=`precision mediump float;uniform vec3 uColor;uniform float uAlpha;varying vec3 vNormal;void main(){vec3 n=normalize(vNormal);vec3 light=normalize(vec3(-0.45,0.8,0.9));float d=max(dot(n,light),0.0);float rim=pow(1.0-max(dot(n,normalize(vec3(0.0,0.0,1.0))),0.0),2.0);vec3 c=uColor*(0.34+0.66*d)+vec3(0.12,0.42,0.55)*rim*0.35;gl_FragColor=vec4(c,uAlpha);}`;
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}
let program;
try{program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));}
catch(e){if(fallback){fallback.hidden=false;fallback.textContent="مدل سه‌بعدی اجرا نشد: "+e.message;}return;}
const loc={pos:gl.getAttribLocation(program,"aPosition"),normal:gl.getAttribLocation(program,"aNormal"),mvp:gl.getUniformLocation(program,"uMVP"),model:gl.getUniformLocation(program,"uModel"),color:gl.getUniformLocation(program,"uColor"),alpha:gl.getUniformLocation(program,"uAlpha")};
function makeMesh(phiStart,phiEnd,lat=36,lon=64){
 const p=[],n=[],idx=[];
 for(let y=0;y<=lat;y++){const th=Math.PI*y/lat;for(let x=0;x<=lon;x++){const ph=phiStart+(phiEnd-phiStart)*x/lon;const nx=Math.sin(th)*Math.cos(ph),ny=Math.cos(th),nz=Math.sin(th)*Math.sin(ph);p.push(nx,ny,nz);n.push(nx,ny,nz);}}
 for(let y=0;y<lat;y++)for(let x=0;x<lon;x++){const a=y*(lon+1)+x,b=a+lon+1;idx.push(a,b,a+1,b,b+1,a+1);}
 const pb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(p),gl.STATIC_DRAW);
 const nb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,nb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(n),gl.STATIC_DRAW);
 const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx),gl.STATIC_DRAW);
 return {pb,nb,ib,count:idx.length};
}
const shell=makeMesh(Math.PI*.75,Math.PI*2.25,40,72),inner=makeMesh(Math.PI*.75,Math.PI*2.25,34,64);
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function perspective(fovy,aspect,near,far){const f=1/Math.tan(fovy/2),nf=1/(near-far);return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);}
function translate(x,y,z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);}
function rotateX(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function rotateY(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function scale(x,y,z){return new Float32Array([x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]);}
function draw(mesh,model,mvp,color,alpha){gl.bindBuffer(gl.ARRAY_BUFFER,mesh.pb);gl.enableVertexAttribArray(loc.pos);gl.vertexAttribPointer(loc.pos,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,mesh.nb);gl.enableVertexAttribArray(loc.normal);gl.vertexAttribPointer(loc.normal,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.ib);gl.uniformMatrix4fv(loc.model,false,model);gl.uniformMatrix4fv(loc.mvp,false,mvp);gl.uniform3fv(loc.color,color);gl.uniform1f(loc.alpha,alpha);gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);}
function resize(){const dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(1,Math.floor(canvas.clientWidth*dpr)),h=Math.max(1,Math.floor(canvas.clientHeight*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);}
let lastValues=Array(12).fill(0),lastStability=0,lastYaw=0,lastPitch=0,lastZoom=1;
function render(values,stability,yaw,pitch,zoom){
 lastValues=values||lastValues;lastStability=stability||0;lastYaw=yaw||0;lastPitch=pitch||0;lastZoom=zoom||1;resize();
 gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.clearColor(.018,.055,.085,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);
 const proj=perspective(Math.PI/4,canvas.width/canvas.height,.1,100),view=translate(0,0,-3.65/lastZoom),rot=mul(rotateY(lastYaw),rotateX(lastPitch)),base=mul(view,rot);
 let model=mul(base,scale(1.36,.91,1.02));draw(shell,model,mul(proj,model),[.19,.43,.55],1);
 const layers=[{s:.79,c:[.35,.55,.49]},{s:.61,c:[.58,.43,.25]},{s:.43,c:[.37,.32,.39]},{s:.25,c:[.23,.47,.59]}];
 layers.forEach((l,i)=>{const m=mul(base,mul(translate(.03-i*.012,0,.015),scale(1.36*l.s,.91*l.s,1.02*l.s)));draw(inner,m,mul(proj,m),l.c,1);});
 if(fallback)fallback.hidden=true;
}
window.ELIRock3D={render};window.addEventListener("resize",()=>render(lastValues,lastStability,lastYaw,lastPitch,lastZoom));render(lastValues,lastStability,0,-.18,1);
})();