(function(global){
  "use strict";
  const finite=v=>Number.isFinite(Number(v))?Number(v):null;
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const cv=a=>{if(a.length<2)return null;const m=mean(a);if(m===null||Math.abs(m)<1e-12)return null;return Math.sqrt(mean(a.map(v=>(v-m)*(v-m))))/Math.abs(m);};
  function summarize(scan){
    const p=Array.isArray(scan&&scan.pulseDiagnostics)?scan.pulseDiagnostics:[];
    const good=p.filter(x=>finite(x.signalRms)!==null&&finite(x.snrDb)!==null);
    if(good.length<3)return null;
    const rms=good.map(x=>finite(x.signalRms)),snr=good.map(x=>finite(x.snrDb));
    const delays=(Array.isArray(scan.echoMetrics)?scan.echoMetrics:[]).filter(x=>x&&x.resolved&&finite(x.delayMs)!==null).map(x=>finite(x.delayMs));
    return {count:good.length,meanRms:mean(rms),rmsCv:cv(rms),meanSnr:mean(snr),snrCv:cv(snr),meanDelay:mean(delays),resolved:delays.length,sampleRate:finite(scan.sampleRate),angle:finite(scan.angle),timestamp:scan.timestamp||null,settings:scan.audioSettings||{}};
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
    if(count<3)return {valid:false,reason:"برای مقایسه موج خام، دست‌کم سه جفت پالس ذخیره‌شده لازم است."};
    const results=[];
    for(let p=0;p<count;p++){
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
global.ELIEEchoCalibration={summarize,compare,compareWaveforms};
})(window);
