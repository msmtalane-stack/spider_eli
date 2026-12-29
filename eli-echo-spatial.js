(function(global){
  "use strict";
  const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
  function collect(scans){
    const points=[],rejected=[];
    (Array.isArray(scans)?scans:[]).forEach((scan,index)=>{
      const e=scan&&scan.spatialEvidence;
      if(!e)return;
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
      if(!valid){
        rejected.push({index,reason:"مختصات سه‌بعدی به کالیبراسیون مکانی معتبر و TDOA چندحسگری نیاز دارد."});
        return;
      }
      const region=e.region==="interior"||e.region==="surface"?e.region:null;
      points.push({x:coords[0],y:coords[1],z:coords[2],uncertaintyMeters:Number(e.uncertaintyMeters),calibrationId:e.calibrationId.trim(),sourceIndex:index,...(region?{region}:{})});
    });
    const calibrationIds=[...new Set(points.map(point=>point.calibrationId))];
    if(calibrationIds.length>1){
      points.forEach(point=>rejected.push({index:point.sourceIndex,reason:"ثبت‌ها به شناسه‌های کالیبراسیون متفاوت تعلق دارند؛ ادغام مختصات آن‌ها مجاز نیست."}));
      return {
        points:[],rejectedCount:rejected.length,rejected,available:false,calibrationId:null,
        status:"ثبت‌ها با کالیبراسیون‌های متفاوت گرفته شده‌اند؛ برای جلوگیری از جابه‌جایی کاذب نقاط، آن‌ها روی یک مدل ادغام نشدند. همه جهت‌ها را با یک کالیبراسیون مشترک دوباره ثبت کن."
      };
    }
    return {
      points,rejectedCount:rejected.length,rejected,available:points.length>0,
      layerFindings:[],layerDetectionAvailable:false,
      layerStatus:"لایه‌بندی واقعی از این نقاط استخراج نمی‌شود؛ داده عمق‌سنجی و الگوریتم قطعه‌بندی معتبر در دسترس نیست.",
      calibrationId:calibrationIds[0]||null,
      status:points.length
        ?"مختصات کالیبره‌شده چندحسگری موجود است؛ نشانگرها فقط نقاط ثبت/کالیبراسیون‌اند و به معنی کشف جسم یا لایه نیستند."
        :"مختصات فضایی معتبر موجود نیست؛ ثبت‌های فعلی گوشی به‌تنهایی مکان حفره یا جسم داخل سنگ را تعیین نمی‌کنند."
    };
  }
  global.ELIEEchoSpatial=Object.freeze({collect});
})(window);
