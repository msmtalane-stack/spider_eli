/* ELI Network Guardian
 * Diagnoses app/core connectivity, performs only safe reversible recovery,
 * and never changes Wi-Fi, VPN, DNS, credentials, or device settings silently.
 */
(function(root){
  "use strict";
  if(root.ELINetworkGuardian) return;
  const CORE="https://eli-core.msmtalane.workers.dev";
  const CACHE_KEY="eli-network-guardian-v1";
  const now=()=>Date.now();
  async function timedFetch(url,timeout=6500){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    const started=now();
    try{
      const response=await fetch(url,{method:"GET",cache:"no-store",mode:"cors",signal:controller.signal,headers:{Accept:"application/json"}});
      const body=await response.text();
      let data={};try{data=body?JSON.parse(body):{};}catch(_){}
      return {ok:response.ok,status:response.status,latencyMs:now()-started,data};
    }finally{clearTimeout(timer);}
  }
  async function inspect(){
    const checks=[];
    checks.push({id:"browser",label:"وضعیت اتصال دستگاه",ok:navigator.onLine===true,detail:navigator.onLine?"سیستم‌عامل اتصال شبکه را گزارش می‌کند؛ اینترنت هنوز باید جداگانه آزمایش شود.":"دستگاه آفلاین است یا سیستم‌عامل اتصال شبکه ندارد."});
    let core={ok:false};
    try{
      core=await timedFetch(CORE+"/health?eli_check="+now());
      const valid=core.ok&&core.data?.ok===true;
      checks.push({id:"core",label:"اتصال هسته ELI",ok:valid,latencyMs:core.latencyMs,detail:valid?(core.data.configured?"هسته پاسخ سالم داد و پیکربندی شده است.":"هسته پاسخ داد اما کلید هوش مصنوعی پیکربندی نشده است."):"هسته پاسخ سالم نداد؛ احتمال اختلال اینترنت، DNS، CORS یا خود هسته وجود دارد."});
      core.ok=valid;
    }catch(error){
      checks.push({id:"core",label:"اتصال هسته ELI",ok:false,detail:error?.name==="AbortError"?"مهلت پاسخ هسته تمام شد.":"ارتباط با هسته برقرار نشد: "+String(error?.message||error).slice(0,140)});
    }
    let sw={supported:"serviceWorker" in navigator,controlled:Boolean(navigator.serviceWorker?.controller),cacheCount:0,registration:false};
    try{
      if("caches" in root) sw.cacheCount=(await caches.keys()).filter(key=>key.startsWith("eli-")).length;
      if(sw.supported){const registration=await navigator.serviceWorker.getRegistration();sw.registration=Boolean(registration);}
    }catch(error){sw.error=String(error?.message||error);}
    checks.push({id:"offline",label:"آمادگی حالت آفلاین",ok:sw.supported&&sw.registration&&sw.cacheCount>0,detail:sw.supported&&sw.registration&&sw.cacheCount>0?"پوسته برنامه و حداقل یک حافظه کش ثبت شده است؛ پاسخ هوش ابری آفلاین نمی‌شود.":"حافظه آفلاین کامل تأیید نشد."});
    let storage={supported:false,usage:null,quota:null};
    try{if(navigator.storage?.estimate){const estimate=await navigator.storage.estimate();storage={supported:true,usage:estimate.usage||0,quota:estimate.quota||0};}}
    catch(error){storage.error=String(error?.message||error);}
    checks.push({id:"storage",label:"حافظه محلی",ok:!storage.supported||!storage.quota||storage.usage/storage.quota<0.9,detail:storage.supported&&storage.quota?"مصرف تقریبی "+Math.round(storage.usage/Math.max(1,storage.quota)*100)+"٪ از سهمیه مرورگر.":"جزئیات سهمیه حافظه در دسترس نیست."});
    const result={version:"1.0.0",checkedAt:now(),online:Boolean(navigator.onLine),coreOnline:Boolean(core.ok),checks,serviceWorker:sw,storage};
    try{localStorage.setItem(CACHE_KEY,JSON.stringify(result));}catch(_){}
    return result;
  }
  async function safeRepair(){
    const actions=[];
    if(!navigator.onLine) return {attempted:false,actions:[{id:"offline",ok:false,detail:"اینترنت دستگاه قطع است؛ تغییر تنظیمات شبکه بدون اجازه یا دسترسی بومی انجام نمی‌شود."}]};
    try{
      if("serviceWorker" in navigator){
        const registration=await navigator.serviceWorker.getRegistration();
        if(registration){await registration.update();actions.push({id:"service-worker-update",ok:true,detail:"بررسی نسخه تازه سرویس‌ورکر انجام شد."});}
        else actions.push({id:"service-worker-update",ok:false,detail:"سرویس‌ورکر ثبت‌شده‌ای برای به‌روزرسانی وجود ندارد."});
      }
    }catch(error){actions.push({id:"service-worker-update",ok:false,detail:String(error?.message||error)});}
    try{
      const retry=await timedFetch(CORE+"/health?eli_recheck="+now(),4500);
      actions.push({id:"core-retry",ok:retry.ok&&retry.data?.ok===true,detail:retry.ok&&retry.data?.ok===true?"اتصال هسته در بررسی دوباره برقرار شد.":"اختلال هسته با بازیابی امن خودکار برطرف نشد."});
    }catch(error){actions.push({id:"core-retry",ok:false,detail:"بررسی دوباره هسته ناموفق بود."});}
    return {attempted:true,actions};
  }
  function offlineReply(question,state){
    const q=String(question||"").trim();
    const memories=Array.isArray(state?.memories)?state.memories:[];
    const locations=Array.isArray(state?.savedLocations)?state.savedLocations:[];
    const messages=Array.isArray(state?.messages)?state.messages:[];
    if(state?.aiQuotaBlocked || state?.modelLastStatus==="limited"){
      return "اتصال هسته و اینترنت دستگاه لزوماً قطع نیست؛ سرویس مدل هوش مصنوعی در درخواست قبلی محدودیت نرخ یا سهمیه برگردانده است. پیام فعلی روی گوشی ذخیره شد و پس از زمان بررسی دوباره ارسال می‌شود. وضعیت /health فقط سلامت هسته و وجود تنظیمات کلید را نشان می‌دهد و موفقیت مدل را تضمین نمی‌کند.";
    }
    if(/شبکه|اینترنت|اتصال|آفلاین|هسته|وای.?فای|بلوتوث/i.test(q)){
      return "الان در حالت آفلاین هستم. می‌توانم روی همین گوشی با حافظه ذخیره‌شده و ابزارهای محلی کمک کنم، اما پاسخ زنده هسته ابری در دسترس نیست.\n\nبرای عیب‌یابی: ۱) حالت پرواز را بررسی کن؛ ۲) وای‌فای یا داده همراه را در تنظیمات گوشی بررسی کن؛ ۳) اگر شبکه وصل است ولی هسته پاسخ نمی‌دهد، ممکن است DNS، محدودیت شبکه یا سرویس هسته مشکل داشته باشد. من هنوز نمی‌توانم بدون دسترسی بومی و تأیید تو تنظیمات شبکه را تغییر بدهم.\n\nفرمان «الی، عیب‌یابی شبکه» را وقتی اتصال برگشت اجرا کن تا آزمایش کامل انجام شود.";
    }
    if(/یادت|حافظه|قبلا|قبلاً|پروژه|قرار بود|ادامه/i.test(q)&&memories.length){
      const snippets=memories.slice(-5).map(item=>typeof item==="string"?item:(item.text||item.content||"")).filter(Boolean);
      if(snippets.length)return "اتصال ابری قطع است، اما این موارد از حافظه محلی در دسترس‌اند:\n"+snippets.join("\n");
    }
    if(/موقعیت|آدرس ذخیره|جای ذخیره/i.test(q)&&locations.length){
      return "این موقعیت‌ها قبلاً روی دستگاه ذخیره شده‌اند:\n"+locations.slice(-5).map(item=>typeof item==="string"?item:(item.name||item.label||"موقعیت ذخیره‌شده")).join("، ");
    }
    return navigator.onLine===false
      ? "اتصال شبکه دستگاه قطع گزارش شده است. پیام تو روی گوشی ذخیره شد و پس از برگشت اتصال دوباره بررسی می‌شود."
      : "درخواست فعلی از هسته پاسخ به‌موقع نگرفت؛ این به‌تنهایی به معنی قطع اینترنت گوشی نیست. ممکن است مسیر هسته، زمان پاسخ یا سرویس مدل موقتاً مشکل داشته باشد. پیام تو روی گوشی ذخیره شد و برای بررسی دوباره نگه داشته شد.";
  }
  root.ELINetworkGuardian=Object.freeze({version:"1.0.0",inspect,safeRepair,offlineReply,lastReport:()=>{try{return JSON.parse(localStorage.getItem(CACHE_KEY)||"null");}catch(_){return null;}}});
})(window);
