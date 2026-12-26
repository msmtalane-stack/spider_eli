(function(global){
  "use strict";
  const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
  function collect(scans){
    const points=[],rejected=[];
    (Array.isArray(scans)?scans:[]).forEach((scan,index)=>{
      const e=scan&&scan.spatialEvidence;
      if(!e){return;}
      const p=e.localPosition;
      const coords=p&&[finite(p.x),finite(p.y),finite(p.z)];
      const valid=scan.directionAccepted===true
        &&scan.pulseQuality?.usable===true
        &&Number(scan.pulseQuality?.acceptedCount)>=3
        &&e.method==="multi-sensor-tdoa"
        &&e.coordinateFrame==="rock-local-calibrated-v1"
        &&typeof e.calibrationId==="string"&&e.calibrationId.trim().length>0
        &&coords&&coords.every(v=>v!==null&&v>=-1&&v<=1)
        &&finite(e.uncertaintyMeters)!==null&&finite(e.uncertaintyMeters)>0
        &&finite(e.uncertaintyMeters)<=0.05;
      if(!valid){rejected.push({index,reason:"مختصات سه‌بعدی به کالیبراسیون مکانی معتبر و TDOA چندحسگری نیاز دارد."});return;}
      points.push({x:coords[0],y:coords[1],z:coords[2],uncertaintyMeters:Number(e.uncertaintyMeters),calibrationId:e.calibrationId,sourceIndex:index});
    });
    return {points,rejectedCount:rejected.length,rejected,available:points.length>0,
      status:points.length?"مختصات کالیبره‌شده چندحسگری موجود است؛ نشانگرها فقط محدوده عدم‌قطعیت را نمایش می‌دهند."
        :"مختصات فضایی معتبر موجود نیست؛ ثبت‌های فعلی گوشی به‌تنهایی مکان حفره یا جسم داخل سنگ را تعیین نمی‌کنند."};
  }
  global.ELIEEchoSpatial=Object.freeze({collect});
})(window);
