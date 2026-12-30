(function(){
"use strict";
const canvas=document.getElementById("eli3dCanvas"),scene=document.getElementById("eliAvatarScene");
if(!canvas||!scene)return;
const gl=canvas.getContext("webgl",{alpha:true,antialias:true,powerPreference:"low-power"});
if(!gl){canvas.hidden=true;return;}
const vs="attribute vec3 p;attribute vec3 n;uniform mat4 mvp;uniform mat4 model;varying vec3 N;void main(){N=normalize(mat3(model)*n);gl_Position=mvp*vec4(p,1.0);}";
const fs="precision mediump float;uniform vec3 color;uniform float glow;varying vec3 N;void main(){vec3 nn=normalize(N);vec3 L=normalize(vec3(-.4,.7,1.0));float d=max(dot(nn,L),0.0);float rim=pow(1.0-max(dot(nn,vec3(0.0,0.0,1.0)),0.0),2.0);vec3 c=color*(.30+.70*d)+vec3(.08,.58,.88)*rim*glow;gl_FragColor=vec4(c,1.0);}";
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
let program;
try{program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));}catch(e){canvas.hidden=true;return;}
const loc={p:gl.getAttribLocation(program,"p"),n:gl.getAttribLocation(program,"n"),mvp:gl.getUniformLocation(program,"mvp"),model:gl.getUniformLocation(program,"model"),color:gl.getUniformLocation(program,"color"),glow:gl.getUniformLocation(program,"glow")};
const verts=[],inds=[],lat=24,lon=32;
for(let y=0;y<=lat;y++){const th=Math.PI*y/lat;for(let x=0;x<=lon;x++){const ph=2*Math.PI*x/lon,xx=Math.sin(th)*Math.cos(ph),yy=Math.cos(th),zz=Math.sin(th)*Math.sin(ph);verts.push(xx,yy,zz,xx,yy,zz);}}
for(let y=0;y<lat;y++)for(let x=0;x<lon;x++){const a=y*(lon+1)+x,b=a+lon+1;inds.push(a,a+1,b,b,a+1,b+1);}
const vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.STATIC_DRAW);
const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(inds),gl.STATIC_DRAW);
function I(){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);}
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function T(x,y,z){const m=I();m[12]=x;m[13]=y;m[14]=z;return m;}
function S(x,y,z){const m=I();m[0]=x;m[5]=y;m[10]=z;return m;}
function RX(a){const c=Math.cos(a),s=Math.sin(a),m=I();m[5]=c;m[6]=s;m[9]=-s;m[10]=c;return m;}
function RY(a){const c=Math.cos(a),s=Math.sin(a),m=I();m[0]=c;m[2]=-s;m[8]=s;m[10]=c;return m;}
function RZ(a){const c=Math.cos(a),s=Math.sin(a),m=I();m[0]=c;m[1]=s;m[4]=-s;m[5]=c;return m;}
function perspective(f,asp,n,far){const q=1/Math.tan(f/2),z=1/(n-far);return new Float32Array([q/asp,0,0,0,0,q,0,0,0,0,(far+n)*z,-1,0,0,2*far*n*z,0]);}
let proj=I(),yaw=0,pitch=0,drag=false,lastX=0,lastY=0,lastFrame=0;
function part(parent,pos,scale,rot,color,glow=1){let m=mul(parent,T(pos[0],pos[1],pos[2]));if(rot)m=mul(m,rot);m=mul(m,S(scale[0],scale[1],scale[2]));gl.uniformMatrix4fv(loc.model,false,m);gl.uniformMatrix4fv(loc.mvp,false,mul(proj,m));gl.uniform3fv(loc.color,color);gl.uniform1f(loc.glow,glow);gl.drawElements(gl.TRIANGLES,inds.length,gl.UNSIGNED_SHORT,0);}
const C={
 suit:[.018,.035,.065],suitHi:[.035,.09,.15],edge:[.025,.48,.68],edgeLite:[.10,.78,.96],
 hair:[.008,.014,.028],hairHi:[.035,.075,.13],skin:[.88,.62,.56],skinLight:[1,.79,.70],
 white:[.9,.97,1],iris:[.025,.55,.88],pupil:[.006,.025,.06],lip:[.48,.16,.25],neck:[.55,.34,.34],metal:[.12,.28,.39]
};
function resize(){const d=Math.min(1.5,window.devicePixelRatio||1),w=Math.max(1,Math.floor(canvas.clientWidth*d)),h=Math.max(1,Math.floor(canvas.clientHeight*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);proj=perspective(Math.PI/4,w/h,.1,30);}
function draw(t){
 if(canvas.hidden)return;resize();gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);
 gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.enableVertexAttribArray(loc.p);gl.vertexAttribPointer(loc.p,3,gl.FLOAT,false,24,0);gl.enableVertexAttribArray(loc.n);gl.vertexAttribPointer(loc.n,3,gl.FLOAT,false,24,12);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);
 const speaking=scene.classList.contains("is-speaking"),blink=(Math.sin(t*.0017)+1)/2>.992,blinkScale=blink?.10:1;
 const idle=Math.sin(t*.00065)*.035,thinkingPose=scene.classList.contains("mood-thinking"),happyPose=scene.classList.contains("mood-happy")||scene.classList.contains("mood-excited"),headTilt=Math.sin(t*.0013)*.018+(thinkingPose?-.045:0),head=mul(T(Math.sin(t*.0008)*.025,.35+Math.sin(t*.0011)*.025,-4.15),mul(RY(yaw+idle+(thinkingPose?.10:0)),mul(RX(pitch+Math.sin(t*.0009)*.022),RZ(headTilt))));
 // Half-body ninja silhouette: fitted armored shoulders, chest and high collar.
 const torso=mul(mul(head,T(0,-1.23,-.02)),RZ(Math.sin(t*.00105)*.012+(talking?Math.sin(t*.004)*.012:0)));
 part(torso,[0,-.17,0],[.88,.62,.43],null,C.suit,.8);
 part(torso,[-.62,.02,.02],[.38,.47,.42],RZ(-.22),C.suitHi,.9);
 part(torso,[.62,.02,.02],[.38,.47,.42],RZ(.22),C.suitHi,.9);
 part(torso,[0,.25,.20],[.48,.22,.25],null,C.suitHi,.8);
 part(torso,[0,.43,.18],[.50,.055,.27],null,C.edge,1.5);
 part(torso,[0,.10,.39],[.07,.42,.035],null,C.edge,.9);
 part(torso,[-.34,-.08,.38],[.035,.28,.025],RZ(-.38),C.edge,.8);
 part(torso,[.34,-.08,.38],[.035,.28,.025],RZ(.38),C.edge,.8);
 // Neck and face
 part(head,[0,-.63,.02],[.25,.43,.25],null,C.neck,.6);
 part(head,[0,.02,.36],[.62,.83,.43],null,C.skin,1.05);
 part(head,[-.62,-.04,.31],[.12,.22,.12],null,C.skin,.6);
 part(head,[.62,-.04,.31],[.12,.22,.12],null,C.skin,.6);
 // Black hair cap and long high ponytail, tied at the back
 part(head,[0,.34,-.13],[.78,.98,.62],null,C.hair,.5);
 part(head,[0,.78,.015],[.79,.58,.65],null,C.hairHi,.8);
 part(head,[.46,.40,-.48],[.22,.25,.22],null,C.edge,1.1); // hair tie
 part(head,[.59,.18,-.78],[.22,.62,.22],RZ(-.30),C.hair,.7);
 part(head,[.76,-.28,-1.02],[.18,.68,.18],RZ(-.42),C.hairHi,.9);
 part(head,[.91,-.75,-1.22],[.14,.58,.14],RZ(-.52),C.hair,.8);
 part(head,[.39,.18,.05],[.24,.82,.29],RZ(-.08),C.hair,.6);
 part(head,[-.51,.18,.03],[.22,.75,.27],RZ(.12),C.hair,.6);
 // Swept fringe and ninja forehead band
 part(head,[-.16,.60,.59],[.55,.19,.12],RZ(-.22),C.hairHi,1.2);
 part(head,[.28,.48,.58],[.25,.25,.10],RZ(.42),C.hair,.9);
 part(head,[0,.48,.66],[.64,.105,.075],RZ(-.02),C.suit,.9);
 part(head,[.49,.47,.61],[.24,.055,.06],RZ(-.18),C.edge,1.4);
 // Bright blue eyes
 for(const x of [-.27,.27]){
  part(head,[x,.14,.735],[.205,.115*blinkScale,.055],null,C.white,1.3);
  part(head,[x,.14,.786],[.067,.09*blinkScale,.035],null,C.iris,2.0);
  part(head,[x,.14,.817],[.032,.055*blinkScale,.02],null,C.pupil,.6);
  part(head,[x-.02,.18,.84],[.018,.02,.012],null,[1,1,1],1.8);
  part(head,[x,.29,.72],[.23,.035,.045],RZ(x<0?-.08:.08),C.hair,.7);
 }
 part(head,[0,-.08,.78],[.075,.17,.10],null,C.skinLight,.9);
 part(head,[0,-.19,.79],[.095,.035,.055],null,C.skin,.8);
 part(head,[-.38,-.20,.69],[.16,.075,.025],null,[.82,.38,.40],.35);
 part(head,[.38,-.20,.69],[.16,.075,.025],null,[.82,.38,.40],.35);
 const mouthOpen=speaking?(.07+.055*(.5+.5*Math.sin(t*.022))):.018;
 part(head,[0,-.39,.755],[.15,mouthOpen,.035],null,C.lip,1.1);
 part(head,[0,-.405,.787],[.075,mouthOpen*.42,.012],null,[.95,.58,.62],.8);
 part(head,[0,-.68,.22],[.42,.12,.17],null,C.skin,.55);
 // Extended upper body to the navel: waist, abdomen and articulated arms.
 part(torso,[0,-.78,.015],[.64,.52,.34],null,C.suit,.85);
 part(torso,[0,-1.12,.025],[.57,.22,.31],null,C.suitHi,.7);
 part(torso,[0,-1.19,.30],[.34,.035,.035],null,C.edge,1.1);
 // Shoulders, upper arms, forearms and hands move independently for idle / thinking / speech.
 const thinking=scene.classList.contains("mood-thinking");
 const talking=scene.classList.contains("is-speaking");
 const wave=Math.sin(t*.0022),breath=Math.sin(t*.0011);
 for(const side of [-1,1]){
   const shoulderX=side*.78;
   const lift=thinking?(side===1?-.78+wave*.045:-.22+wave*.025):talking?(side===1?-.38+Math.sin(t*.006)*.30:-.12+Math.sin(t*.006+1.4)*.12):happyPose?(side===1?-.20+Math.sin(t*.003)*.10:-.12+breath*.04):-.10+breath*.035;
   const upper=mul(torso,T(shoulderX,.18,.01));
   part(upper,[side*.16,-.25,0],[.23,.43,.25],RZ(side*(.18+lift*.22)),C.suitHi,.8);
   const elbow=mul(upper,T(side*.24,-.56,.04));
   part(elbow,[side*.025,-.18,.015],[.19,.39,.19],RZ(side*(.10+lift*.35)),C.suit,.75);
   const wrist=mul(elbow,T(side*.04,-.48,.04));
   part(wrist,[0,-.10,.035],[.15,.19,.15],RZ(talking&&side===1?Math.sin(t*.006)*.16:thinking&&side===1?-.18:0),C.skinLight,.8);
 }
}
function loop(t){if(t-lastFrame>32){draw(t);lastFrame=t;}requestAnimationFrame(loop);}
canvas.addEventListener("pointerdown",e=>{drag=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener("pointermove",e=>{if(!drag)return;yaw+=(e.clientX-lastX)*.009;pitch=Math.max(-.55,Math.min(.55,pitch+(e.clientY-lastY)*.008));lastX=e.clientX;lastY=e.clientY;});
canvas.addEventListener("pointerup",()=>drag=false);canvas.addEventListener("pointercancel",()=>drag=false);
canvas.hidden=false;const old=document.querySelector(".eli-head");if(old)old.style.display="none";
if("ResizeObserver" in window){const ro=new ResizeObserver(resize);ro.observe(canvas);}else window.addEventListener("resize",resize);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)resize();});
requestAnimationFrame(loop);
window.ELI3D={reset(){yaw=0;pitch=0;}};
})();