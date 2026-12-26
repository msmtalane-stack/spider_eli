(function(global){
  "use strict";
  const TAU=Math.PI*2;
  const finite=(v,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
  function profileRadius(t){
    const points=[[0,.055],[.06,.20],[.18,.29],[.43,.36],[.62,.34],[.73,.25],[.82,.16],[.91,.16],[.96,.23],[1,.20]];
    for(let i=1;i<points.length;i++){
      if(t<=points[i][0]){
        const a=points[i-1],b=points[i],u=(t-a[0])/(b[0]-a[0]);
        return a[1]+(b[1]-a[1])*u;
      }
    }
    return points[points.length-1][1];
  }
  function vertex(kind,t,phi){
    t=Math.max(0,Math.min(1,finite(t)));
    phi=finite(phi);
    if(kind===7){
      // Neutral, irregular cavity-volume illustration. This is deliberately NOT a torus/ring
      // and must never be interpreted as an object detected by the acoustic scan.
      const theta=Math.PI*t;
      const wave=1+.035*Math.sin(3*phi+.4)*Math.sin(2*theta)+.018*Math.sin(5*phi-1.2)*Math.cos(3*theta);
      const x=.78*Math.sin(theta)*Math.cos(phi)*wave;
      const y=.62*Math.cos(theta)*wave;
      const z=.70*Math.sin(theta)*Math.sin(phi)*wave;
      const nx=x/(.78*.78),ny=y/(.62*.62),nz=z/(.70*.70);
      const length=Math.hypot(nx,ny,nz)||1;
      return {position:[x,y,z],normal:[nx/length,ny/length,nz/length]};
    }
    if(kind===8){
      const radius=profileRadius(t),delta=.0005;
      const dr=(profileRadius(Math.min(1,t+delta))-profileRadius(Math.max(0,t-delta)))/(Math.min(1,t+delta)-Math.max(0,t-delta)||1);
      const length=Math.hypot(1.24,dr);
      return {position:[radius*Math.cos(phi),-.62+1.24*t,radius*Math.sin(phi)],
        normal:[1.24*Math.cos(phi)/length,-dr/length,1.24*Math.sin(phi)/length]};
    }
    const theta=Math.PI*t;
    const wave=1+.018*Math.sin(3*phi+.7)*Math.sin(4*theta)+.010*Math.sin(7*phi-1.1)*Math.cos(5*theta)+.006*Math.sin(13*phi+2*theta);
    const radius=wave*(1+.004*Math.sin(21*phi+9*theta));
    const x=Math.sin(theta)*Math.cos(phi)*radius,y=Math.cos(theta)*radius,z=Math.sin(theta)*Math.sin(phi)*radius;
    const length=Math.hypot(x,y,z)||1;
    return {position:[x,y,z],normal:[x/length,y/length,z/length]};
  }
  function generate(kind,phi0,phi1,lat,lon){
    lat=Math.max(3,Math.floor(finite(lat,32)));lon=Math.max(3,Math.floor(finite(lon,48)));
    const positions=[],normals=[],uv=[],indices=[];
    for(let y=0;y<=lat;y++)for(let x=0;x<=lon;x++){
      const t=y/lat,phi=phi0+(phi1-phi0)*x/lon,v=vertex(kind,t,phi);
      positions.push(...v.position);normals.push(...v.normal);uv.push(x/lon,1-t);
    }
    for(let y=0;y<lat;y++)for(let x=0;x<lon;x++){
      const a=y*(lon+1)+x,b=a+lon+1;
      if(kind===7||kind===8)indices.push(a,b,a+1,b,a+1,b+1);
      else indices.push(a,a+1,b,b,a+1,b+1);
    }
    return {positions:new Float32Array(positions),normals:new Float32Array(normals),uv:new Float32Array(uv),indices:new Uint16Array(indices)};
  }
  global.ELIEchoGeometry=Object.freeze({vertex,generate,profileRadius});
})(window);
