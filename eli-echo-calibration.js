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
  global.ELIEchoCalibration={summarize,compare};
})(window);
