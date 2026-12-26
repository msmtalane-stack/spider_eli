(function(global){
  "use strict";
  const finite=v=>Number.isFinite(Number(v))?Number(v):null;
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const cv=a=>{if(a.length<2)return null;const m=mean(a);if(m===null||Math.abs(m)<1e-12)return null;return Math.sqrt(mean(a.map(v=>(v-m)*(v-m))))/Math.abs(m);};
  function summarize(scan){
    const p=Array.isArray(scan&&scan.pulseDiagnostics)?scan.pulseDiagnostics:[];
    const quality=scan&&scan.pulseQuality;
    const good=p.filter((x,i)=>!quality||!Array.isArray(quality.pulses)||quality.pulses[i]?.accepted!==false);
    const valid=good.filter(x=>finite(x.signalRms)!==null&&finite(x.snrDb)!==null);
    if(valid.length<3)return null;
    const rms=valid.map(x=>finite(x.signalRms)),snr=valid.map(x=>finite(x.snrDb));
    const delays=(Array.isArray(scan.echoMetrics)?scan.echoMetrics:[]).filter((x,i)=>x&&x.resolved&&finite(x.delayMs)!==null&&(!quality||!Array.isArray(quality.pulses)||quality.pulses[i]?.accepted!==false)).map(x=>finite(x.delayMs));
    return {count:valid.length,meanRms:mean(rms),rmsCv:cv(rms),meanSnr:mean(snr),snrCv:cv(snr),meanDelay:mean(delays),resolved:delays.length,sampleRate:finite(scan.sampleRate),angle:finite(scan.angle),timestamp:scan.timestamp||null,settings:scan.audioSettings||{}};
  }
  function settingsKey(s){const x=s||{};return ["sampleRate","channelCount","echoCancellation","noiseSuppression","autoGainControl"].map(k=>k+"="+String(x[k]??"")).join("|");}
  function compare(reference,current){
    const a=summarize(reference),b=summarize(current);
    if(!a||!b)return {valid:false,reason:"برای مقایسه معتبر، دست‌کم ۳ پالس دارای RMS و SNR در هر دو ثبت لازم است."};
    if(a.angle!==b.angle)return {valid:false,reason:"زاویه ثبت‌ها یکسان نیست؛ برای مقایسه، هر دو را از یک جهت بگیر."};
    if(a.sampleRate!==b.sampleRate||settingsKey(a.settings)!==settingsKey(b.settings))return {valid:false,reason:"نرخ نمونه‌برداری یا تنظیمات میکروفون متفاوت است؛ این دو ثبت مستقیماً قابل مقایسه نیستند."};
    const rmsDrift=(b.meanRms-a.meanRms)/Math.max(Math.abs(a.meanRms),1e-9)*100;
    const snrDrift=b.meanSnr-a.meanSnr;
    const cvA=a.rmsCv===null?0:a.rmsCv*100,cvB=b.rmsCv===null?0:b.rmsCv*100;
    const stability= Math.max(0,Math.min(100,100-(cvA*.35+cvB*.35+Math.abs(rmsDrift)*.2+Math.abs(snrDrift)*1.2)));
    return {valid:true,score:Math.round(stability),rmsDrift,snrDrift,reference:a,current:b,delayDrift:a.meanDelay!==null&&b.meanDelay!==null?b.meanDelay-a.meanDelay:null,
      note:"امتیاز فقط سازگاری و تکرارپذیری شاخص‌های ضبط را توصیف می‌کند؛ وجود حفره، جسم یا عمق را تشخیص نمی‌دهد."};
  }
    function compareWaveforms(reference,current){
    const left=Array.isArray(reference&&reference.waveforms)?reference.waveforms:[];
    const right=Array.isArray(current&&current.waveforms)?current.waveforms:[];
    const count=Math.min(left.length,right.length,5);
    const accepted=(scan,index)=>!Array.isArray(scan&&scan.pulseQuality?.pulses)||scan.pulseQuality.pulses[index]?.accepted!==false;
    const indices=Array.from({length:count},(_,i)=>i).filter(i=>accepted(reference,i)&&accepted(current,i));
    if(indices.length<3)return {valid:false,reason:"پس از کنارگذاشتن پالس‌های نامعتبر، کمتر از سه جفت موج معتبر برای مقایسه باقی مانده است."};
    const results=[];
    for(const p of indices){
      const a=left[p],b=right[p];if(!a||!b||a.length<256||b.length<256)continue;
      const stride=Math.max(1,Math.ceil(Math.max(a.length,b.length)/4096)),x=[],y=[];
      for(let i=0;i<a.length;i+=stride)x.push(Number(a[i]));
      for(let i=0;i<b.length;i+=stride)y.push(Number(b[i]));
      const n=Math.min(x.length,y.length);if(n<128)continue;
      let mx=0,my=0;for(let i=0;i<n;i++){mx+=x[i];my+=y[i];}mx/=n;my/=n;
      let best=0,bestLag=0;const maxLag=Math.min(100,Math.floor(n*.02));
      for(let lag=-maxLag;lag<=maxLag;lag++){
        let dot=0,xx=0,yy=0;const start=Math.max(0,-lag),end=Math.min(n,n-lag);
        for(let i=start;i<end;i++){const u=x[i]-mx,v=y[i+lag]-my;dot+=u*v;xx+=u*u;yy+=v*v;}
        const corr=xx>0&&yy>0?dot/Math.sqrt(xx*yy):0;
        if(Math.abs(corr)>Math.abs(best)){best=corr;bestLag=lag;}
      }
      results.push({pulse:p+1,correlation:best,lagSamples:bestLag,stride});
    }
    if(results.length<3)return {valid:false,reason:"سه جفت موج قابل‌تحلیل پیدا نشد؛ ممکن است داده خام ناقص باشد."};
    const avg=results.reduce((s,x)=>s+Math.abs(x.correlation),0)/results.length;
    return {valid:true,score:Math.round(avg*100),meanAbsoluteCorrelation:avg,pulses:results,
      note:"همبستگی شکل موج فقط شباهت الگوی ضبط‌شده را می‌سنجد؛ به‌تنهایی نشانه وجود حفره، جسم یا عمق نیست."};
  }
  function evaluatePulses(diagnostics){
    const items=Array.isArray(diagnostics)?diagnostics:[];
    const pulses=items.map((p,index)=>{
      const reasons=[],warnings=[];
      const rms=finite(p&&p.signalRms),snr=finite(p&&p.snrDb),clip=finite(p&&p.clipRate),samples=finite(p&&p.sampleCount),peak=finite(p&&p.peak);
      if(rms===null||snr===null||clip===null)reasons.push("شاخص‌های اصلی ناقص");
      if(samples===null||samples<256)reasons.push("تعداد نمونه صوتی نامشخص یا ناکافی");
      if(rms!==null&&rms<=1e-5)reasons.push("سیگنال نزدیک کف نویز");
      if(snr!==null&&snr<6)reasons.push("تفکیک ضعیف از نویز");
      if(clip!==null&&clip>=.01)reasons.push("اشباع بیش از یک درصد");
      if(peak!==null&&peak>=.999&&clip!==null&&clip<.01)warnings.push("قله نزدیک حد اشباع");
      if(p&&p.motionStable===false)warnings.push("حرکت گوشی هنگام ثبت تشخیص داده شد");
      if(p&&p.motionStable===null)warnings.push("حسگر حرکت یا داده شتاب‌سنج در دسترس نبود؛ ثبات گوشی تأیید نشده است");
      if(p&&p.motionReport&&p.motionReport.available&&p.motionReport.maxRotationRate===null)warnings.push("سرعت چرخش از حسگر گزارش نشد؛ بررسی حرکت ناقص است");
      const accepted=reasons.length===0;
      return {index,pulse:finite(p&&p.pulse)||index+1,accepted,status:accepted?(warnings.length?"قابل استفاده با هشدار":"قابل استفاده"):"کنار گذاشته شد",reasons,warnings};
    });
    const acceptedIndices=pulses.filter(p=>p.accepted).map(p=>p.index);
    return {pulses,acceptedIndices,rejectedCount:pulses.length-acceptedIndices.length,acceptedCount:acceptedIndices.length,minimumRequired:3,
      usable:acceptedIndices.length>=3,
      summary:acceptedIndices.length>=3?acceptedIndices.length+" پالس از "+pulses.length+" پالس برای محاسبه پذیرفته شد.": "کمتر از سه پالس معتبر است؛ نتیجه این جهت نباید در میانگین چندجهته وارد شود."};
  }
  function summarizeDirections(scans){
    const list=Array.isArray(scans)?scans.slice().sort((a,b)=>Number(a.angle)-Number(b.angle)):[];
    const baseline=list.find(x=>x&&x.orientation&&finite(x.orientation.alpha)!==null);
    if(!baseline)return {available:false,lines:["حسگر جهت برای هیچ‌کدام از جهت‌ها داده قابل استفاده نداده است؛ ترتیب پنج جهت فقط دستی است."],duplicates:[]};
    const base=baseline.orientation,lines=[],duplicates=[];
    const wrap=value=>((value+180)%360+360)%360-180;
    for(const scan of list){
      const angle=Number(scan&&scan.angle),o=scan&&scan.orientation;
      if(!o||finite(o.alpha)===null){lines.push("جهت "+angle+": داده جهت‌سنج موجود نیست.");continue;}
      const yaw=wrap(Number(o.alpha)-Number(base.alpha));
      const tilt=finite(o.beta)!==null&&finite(base.beta)!==null?wrap(Number(o.beta)-Number(base.beta)):null;
      const roll=finite(o.gamma)!==null&&finite(base.gamma)!==null?wrap(Number(o.gamma)-Number(base.gamma)):null;
      const same=Math.abs(yaw)<12&&(tilt===null||Math.abs(tilt)<15)&&(roll===null||Math.abs(roll)<15);
      if(scan!==baseline&&same)duplicates.push(angle);
      lines.push("جهت "+angle+": چرخش نسبی تقریبی "+yaw.toFixed(0)+"°"+(tilt===null?"":" · شیب "+tilt.toFixed(0)+"°")+(roll===null?"":" · رول "+roll.toFixed(0)+"°")+(o.absolute?" · مرجع حسگر مطلق":" · مرجع نسبی گوشی"));
    }
    return {available:true,baselineAngle:Number(baseline.angle),lines,duplicates,
      note:"این اختلاف‌ها فقط وضعیت گوشی را توصیف می‌کنند؛ جهت سطح سنگ را اندازه نمی‌گیرند و جای فیکسچر یا کالیبراسیون مکانیکی را نمی‌گیرند."};
  }
  global.ELIEEchoCalibration={summarize,compare,compareWaveforms,evaluatePulses,summarizeDirections};
})(window);
