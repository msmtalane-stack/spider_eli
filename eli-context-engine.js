/* ELI Context Engine v1.0
 * Context-aware intent support. It proposes interpretations and research needs;
 * it never executes device actions or treats guesses as facts.
 */
(function(root){
  "use strict";
  if(root.ELIContextEngine)return;
  const clean=(v,n=1200)=>String(v==null?"":v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const normalize=v=>clean(v,4000).toLocaleLowerCase("fa").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[؟?!.،,؛;]+/g," ").replace(/\s+/g," ").trim();
  const pronouns=/(اون|اونو|اون رو|همونو|همون|اینو|این رو|این|اونا|همون قبلی|قبلی|دوباره|ادامه بده|بفرستش|بازش کن|پیداش کن|همون چیزی که)/;
  const vague=/^(این|اون|همون|قبلی|ادامه|دوباره|بفرست|بازش کن|پیداش کن|درستش کن|انجام بده|همینو)$/;
  const unknownCue=/(?:اسمش|اصطلاح|کلمه|عبارت|معنی|منظور از|چیست|چیه|یعنی چی|میگن|بهش میگن|یوکا)/;
  const searchCue=/(?:جستجو|سرچ|تحقیق|اینترنت|گوگل|وب|منبع|لینک|آخرین|جدیدترین|قیمت|مقایسه|بررسی کن|پیدا کن)/;
  const sensitive=/(?:ارسال|بفرست|تماس|خرید|پرداخت|حذف|پاک کن|انتشار|اشتراک|تغییر رمز|تغییر مجوز|بازکردن قفل)/;
  function getHistory(history){
    return (Array.isArray(history)?history:[]).filter(x=>x&&["user","assistant"].includes(x.role)&&clean(x.content,4000)).slice(-24);
  }
  function analyze(input,history){
    const text=clean(input,2000),norm=normalize(text),items=getHistory(history);
    const previous=items.filter(x=>x.role==="user").slice(-8).reverse();
    const references=previous.map(x=>clean(x.content,600)).filter(x=>x&&normalize(x)!==norm);
    const isFragment=vague.test(norm)||/^(میشه|می تونی|لطفا|اون چیزی که|همون کاری که|برای همون|در موردش|ادامه|بعدش|همون رو)/.test(norm);
    const hasReference=pronouns.test(norm)||isFragment;
    const candidate=hasReference?references.find(x=>x.length>8&&!vague.test(normalize(x))):null;
    const quoted=[...text.matchAll(/[«"“']([^»"”']{2,80})[»"”']/g)].map(m=>m[1]);
    const term=quoted[0]||((unknownCue.test(norm)&&text.split(/\s+/).length<=8)?text:"");
    const needsResearch=Boolean(term&&unknownCue.test(norm))||searchCue.test(norm);
    const ambiguous=hasReference&&!candidate;
    const goal=clean(text,1000);
    const steps=[
      "نتیجه‌ای را که کاربر می‌خواهد از متن و زمینه گفتگو استخراج کن.",
      "ابهام‌ها و فرضیه‌ها را از واقعیت‌های گفته‌شده جدا کن.",
      "هدف را به عملیات کوچک، مرتب و قابل راستی‌آزمایی تقسیم کن.",
      "برای هر عملیات، قابلیت واقعی و وضعیت مجوز آن را از رجیستری بررسی کن.",
      "اقدام حساس را متوقف نگه دار تا تأیید صریح و مشخص کاربر دریافت شود.",
      "پس از اجرا، خروجی واقعی ابزار را بررسی کن و فقط با شواهد، موفقیت را اعلام کن."
    ];
    return Object.freeze({
      version:"1.0.0",goal,contextUsed:!!candidate,contextCandidate:candidate||null,
      referenceDetected:hasReference,ambiguous,clarificationRequired:ambiguous,
      possibleUnknownTerm:term||null,shouldResearch:needsResearch,
      sensitiveAction:sensitive.test(norm),steps,
      policy:"زمینه برای تفسیر استفاده شود، نه برای جعل قطعیت. اگر چند مرجع محتمل است یک سؤال کوتاه بپرس. اصطلاح ناشناخته را با جست‌وجو و مقایسه منابع بررسی کن. ابزار ناموجود را موجود فرض نکن. هیچ اقدام بیرونی یا حساس بدون تأیید روشن انجام نشود."
    });
  }
  function shouldResearch(input,history){return analyze(input,history).shouldResearch;}
  root.ELIContextEngine=Object.freeze({version:"1.0.0",analyze,shouldResearch});
})(typeof window!=="undefined"?window:globalThis);
