(function(global){
  "use strict";
  const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const cv=a=>{if(a.length<2)return null;const m=mean(a);if(m===null||Math.abs(m)<1e-12)return null;return Math.sqrt(mean(a.map(v=>(v-m)*(v-m))))/Math.abs(m);};
  function summarize(scan){
    const p=Array.isArray(scan&&scan.pulseDiagnostics)?scan.pulseDiagnostics:[];
    const quality=scan&&scan.pulseQuality;
    if(!quality||!Array.isArray(quality.pulses)||quality.pulses.length!==p.length||p.length<3||p.length>10)return null;
    const good=p.filter((x,i)=>quality.pulses[i]?.accepted===true&&x&&x.playbackCompleted===true);
    const valid=good.filter(x=>finite(x.signalRms)!==null&&finite(x.snrDb)!==null&&finite(x.noiseRms)!==null&&finite(x.activeRms)!==null);
    if(valid.length<3)return null;
    const rms=valid.map(x=>finite(x.signalRms)),snr=valid.map(x=>finite(x.snrDb));
    const delays=(Array.isArray(scan.echoMetrics)?scan.echoMetrics:[]).filter((x,i)=>x&&x.resolved&&finite(x.delayMs)!==null&&quality.pulses[i]?.accepted===true&&p[i]?.playbackCompleted===true).map(x=>finite(x.delayMs));
    return {count:valid.length,meanRms:mean(rms),rmsCv:cv(rms),meanSnr:mean(snr),snrCv:cv(snr),meanDelay:mean(delays),resolved:delays.length,sampleRate:finite(scan.sampleRate),angle:finite(scan.angle),timestamp:scan.timestamp||null,settings:scan.audioSettings||{}};
  }
  function settingsKey(s){const x=s||{};return ["sampleRate","channelCount","echoCancellation","noiseSuppression","autoGainControl"].map(k=>k+"="+String(x[k]??"")).join("|");}
  function compare(reference,current){
    const a=summarize(reference),b=summarize(current);
    if(!a||!b)return {valid:false,reason:"برای مقایسه معتبر، دست‌کم ۳ پالس دارای RMS و SNR در هر دو ثبت لازم است."};
    if(a.angle!==b.angle)return {valid:false,reason:"زاویه ثبت‌ها یکسان نیست؛ برای مقایسه، هر دو را از یک جهت بگیر."};
    if(a.sampleRate===null||b.sampleRate===null||a.sampleRate!==b.sampleRate||settingsKey(a.settings)!==settingsKey(b.settings))return {valid:false,reason:"نرخ نمونه‌برداری یا تنظیمات میکروفون متفاوت یا نامشخص است؛ این دو ثبت مستقیماً قابل مقایسه نیستند."};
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
    const count=Math.min(left.length,right.length,10);
    const qualityReady=scan=>Array.isArray(scan&&scan.pulseQuality?.pulses)&&scan.pulseQuality.pulses.length>=3&&scan.pulseQuality.pulses.length<=10&&Array.isArray(scan.pulseDiagnostics)&&scan.pulseDiagnostics.length===scan.pulseQuality.pulses.length&&Array.isArray(scan.waveforms)&&scan.waveforms.length===scan.pulseDiagnostics.length;
    if(finite(reference&&reference.sampleRate)===null||finite(current&&current.sampleRate)===null||finite(reference&&reference.sampleRate)!==finite(current&&current.sampleRate))return {valid:false,reason:"نرخ نمونه‌برداری دو موج خام متفاوت یا نامشخص است."};
    if(finite(reference&&reference.angle)!==finite(current&&current.angle))return {valid:false,reason:"جهت دو ثبت یکسان نیست؛ مقایسه موج خام فقط برای یک جهت مشترک معتبر است."};
    if(settingsKey(reference.audioSettings)!==settingsKey(current.audioSettings))return {valid:false,reason:"تنظیمات ورودی میکروفون بین دو ثبت متفاوت است."};
    if(!qualityReady(reference)||!qualityReady(current))return {valid:false,reason:"گزارش کیفیت پالس‌ها یا تعداد موج‌های خام با هم سازگار نیست؛ برای جلوگیری از مقایسه داده نامطمئن، ابتدا اسکن تازه بگیر."};
    const accepted=(scan,index)=>scan.pulseQuality.pulses[index]?.accepted===true&&scan.pulseDiagnostics?.[index]?.playbackCompleted===true;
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
        if(xx<=1e-12||yy<=1e-12)continue;
        const corr=dot/Math.sqrt(xx*yy);
        if(Math.abs(corr)>Math.abs(best)){best=corr;bestLag=lag;}
      }
      if(best===0)continue;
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
      const noise=finite(p&&p.noiseRms),active=finite(p&&p.activeRms),chunks=finite(p&&p.chunkCount),duration=finite(p&&p.captureDurationMs),captureOffset=finite(p&&p.captureStartOffsetMs);
      if(rms===null||snr===null||clip===null||noise===null||active===null)reasons.push("شاخص‌های اصلی یا خط مبنای نویز ناقص است");
      if(samples===null||samples<256)reasons.push("تعداد نمونه صوتی نامشخص یا ناکافی");
      if(chunks===null||chunks<2)reasons.push("قطعه‌های ضبط کافی دریافت نشد");
      if(duration===null||duration<250)reasons.push("مدت واقعی ضبط کوتاه یا نامشخص است");
      if(captureOffset===null||captureOffset<100||captureOffset>450)reasons.push("زمان شروع پالس در موج خام هم‌تراز یا قابل تأیید نیست");
      if(!p||!Array.isArray(p.noiseWindowMs)||p.noiseWindowMs.length!==2||!p.noiseWindowMs.every(v=>finite(v)!==null)||p.noiseWindowMs[1]>=captureOffset-15)reasons.push("پنجره خط مبنای نویز پیش از پالس معتبر نیست");
      if(!p||!Array.isArray(p.activeWindowMs)||p.activeWindowMs.length!==2||!p.activeWindowMs.every(v=>finite(v)!==null)||p.activeWindowMs[0]>captureOffset+5||p.activeWindowMs[1]<captureOffset+200)reasons.push("پنجره اندازه‌گیری سیگنال فعال کامل نیست");
      if(!p||!["playbackTime","estimated"].includes(p.timingSource))reasons.push("منبع زمان‌بندی قطعه ضبط نامشخص است");
      else if(p.timingSource==="estimated")warnings.push("زمان شروع با زمان تقریبی قطعه ضبط محاسبه شد؛ دقت هم‌ترازی کمتر است");
      if(!p||p.playbackCompleted!==true)reasons.push("پایان پخش پالس بلندگو تأیید نشده است");
      if(rms!==null&&rms<=1e-5)reasons.push("سیگنال نزدیک کف نویز");
      if(snr!==null&&snr<6)reasons.push("تفکیک ضعیف از نویز");
      if(clip!==null&&clip>=.01)reasons.push("اشباع بیش از یک درصد");
      if(noise!==null&&active!==null&&snr!==null){
        const expectedSnr=20*Math.log10(Math.max(active,1e-8)/Math.max(noise,1e-8));
        if(!Number.isFinite(expectedSnr)||Math.abs(expectedSnr-snr)>1.5)reasons.push("محاسبه نسبت سیگنال به نویز با داده خام سازگار نیست");
      }
      if(noise!==null&&active!==null&&rms!==null){
        const expectedSignal=Math.sqrt(Math.max(0,active*active-noise*noise));
        if(Math.abs(expectedSignal-rms)>Math.max(1e-5,expectedSignal*.08))reasons.push("محاسبه شدت سیگنال با خط مبنای نویز سازگار نیست");
      }
      if(peak!==null&&peak>=.999&&clip!==null&&clip<.01)warnings.push("قله نزدیک حد اشباع");
      if(p&&p.motionStable===false)reasons.push("حرکت گوشی هنگام ثبت تأیید شد؛ این پالس برای اندازه‌گیری ثابت پذیرفته نمی‌شود");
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
    const list=Array.isArray(scans)?scans.slice().filter(scan=>scan&&scan.directionAccepted!==false).sort((a,b)=>Number(a.angle)-Number(b.angle)):[ ];
    const valid=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value));
    const baseline=list.find(x=>x.orientation&&valid(x.orientation.alpha));
    if(!baseline)return {available:false,lines:["حسگر جهت برای هیچ‌کدام از جهت‌ها داده قابل استفاده نداده است؛ ترتیب پنج جهت فقط دستی است."],duplicates:[],note:"بدون داده حسگر، استقلال فیزیکی جهت‌ها قابل تأیید نیست."};
    const lines=[],duplicates=[],accepted=[];
    const wrap=value=>((value+180)%360+360)%360-180;
    const compareOrientation=(a,b)=>{
      const x=a&&a.orientation,y=b&&b.orientation;
      if(!x||!y||!valid(x.alpha)||!valid(y.alpha))return null;
      const yaw=Math.abs(wrap(Number(x.alpha)-Number(y.alpha)));
      const tilt=valid(x.beta)&&valid(y.beta)?Math.abs(wrap(Number(x.beta)-Number(y.beta))):null;
      const roll=valid(x.gamma)&&valid(y.gamma)?Math.abs(wrap(Number(x.gamma)-Number(y.gamma))):null;
      return {same:yaw<12&&(tilt===null||tilt<15)&&(roll===null||roll<15),yaw,tilt,roll};
    };
    for(const scan of list){
      const angle=Number(scan.angle),o=scan.orientation;
      if(!o||!valid(o.alpha)){lines.push("جهت "+angle+": داده جهت‌سنج موجود نیست؛ استقلال این جهت تأیید نشده است.");continue;}
      let duplicateOf=null,comparison=null;
      for(const prior of accepted){
        const result=compareOrientation(scan,prior);
        if(result&&result.same){duplicateOf=Number(prior.angle)||null;comparison=result;break;}
      }
      const yaw=Math.abs(wrap(Number(o.alpha)-Number(baseline.orientation.alpha)));
      const tilt=valid(o.beta)&&valid(baseline.orientation.beta)?Math.abs(wrap(Number(o.beta)-Number(baseline.orientation.beta))):null;
      const roll=valid(o.gamma)&&valid(baseline.orientation.gamma)?Math.abs(wrap(Number(o.gamma)-Number(baseline.orientation.gamma))):null;
      if(duplicateOf!==null){duplicates.push(angle);lines.push("جهت "+angle+": تکراری/نزدیک به جهت "+duplicateOf+"؛ اختلاف افقی "+comparison.yaw.toFixed(0)+"°"+(comparison.tilt===null?"":" · شیب "+comparison.tilt.toFixed(0)+"°")+(comparison.roll===null?"":" · رول "+comparison.roll.toFixed(0)+"°")+".");}
      else {accepted.push(scan);lines.push("جهت "+angle+": چرخش نسبی نسبت به مرجع "+yaw.toFixed(0)+"°"+(tilt===null?"":" · شیب "+tilt.toFixed(0)+"°")+(roll===null?"":" · رول "+roll.toFixed(0)+"°")+(o.absolute?" · مرجع حسگر مطلق":" · مرجع نسبی گوشی"));}
    }
    return {available:true,baselineAngle:Number(baseline.angle),lines,duplicates,
      note:"مقایسه فقط وضعیت گوشی را تخمین می‌زند؛ جهت سطح سنگ، فاصله و ارتفاع را اندازه نمی‌گیرد و جای فیکسچر مکانیکی را نمی‌گیرد."};
  }
  global.ELIEEchoCalibration={summarize,compare,compareWaveforms,evaluatePulses,summarizeDirections};
})(window);
