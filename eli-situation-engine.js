/* ELI Situation Intelligence v1.1
 * Additive reasoning layer inspired by Karen-style situational assistance.
 * Keeps ELI's existing identity, voice, UI and device adapters unchanged.
 * It reasons over supplied context only; it does not activate sensors or execute actions.
 */
(function(root){
  "use strict";
  if(root.ELISituationEngine)return;
  const clean=(v,n=600)=>String(v==null?"":v).normalize("NFC").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const patterns=[
    {id:"trapped",label:"گیر افتادن یا محبوس‌شدن",re:/گیر افتادم|محبوس|حبس شدم|راه خروج ندارم|زیر آوار|داخل .{0,35} گیر|در .{0,35} گیر افتادم/},
    {id:"immediate_danger",label:"خطر فوری",re:/آتش|دود|گاز|برق.?گرفتگی|ریزش|انفجار|خفگی|خون.?ریزی|تهدید مستقیم/},
    {id:"device_failure",label:"خرابی یا اختلال دستگاه",re:/کار نمی.?کنه|خراب شده|خطا می.?ده|قطع شده|وصل نمی.?شه|هنگ کرده/},
    {id:"navigation",label:"مسیر و جهت‌یابی",re:/گم شدم|مسیر|راه خروج|کجا برم|جهت|نقشه/},
    {id:"technical_problem",label:"مسئله فنی یا چندمرحله‌ای",re:/عیب.?یابی|تعمیر|ساخت|طراحی|حل کن|راه.?حل|چطور انجام/}
  ];
  const complexity=/(گیر افتادم|محبوس|خطر|نجات|خراب|عیب.?یابی|تعمیر|طراحی|برنامه.?ریزی|چند مرحله|مأموریت|مسیر|گم شدم)/;
  function assess(request,context){
    const text=clean(request,1600),ctx=context&&typeof context==="object"?context:{};
    const scenarios=patterns.filter(p=>p.re.test(text)).map(p=>({id:p.id,label:p.label}));
    const urgent=scenarios.some(x=>x.id==="immediate_danger");
    const trapped=scenarios.some(x=>x.id==="trapped");
    const caps=Array.isArray(ctx.capabilities)?ctx.capabilities:[];
    const capabilityStatus=caps.filter(Boolean).map(x=>({
      id:clean(x.id,80),
      state:clean(x.state||"unknown",40),
      available:!!x.available,
      transport:clean(x.transport||"unknown",40),
      error:x.error?clean(x.error,160):null
    }));
    const ready=capabilityStatus.filter(x=>x.available&&["ready","running"].includes(x.state)).map(x=>x.id);
    const blocked=capabilityStatus.filter(x=>!x.available||["error","unavailable","permission_required"].includes(x.state)).map(x=>({id:x.id,state:x.state,error:x.error}));
    const missions=Array.isArray(ctx.activeMissions)?ctx.activeMissions.slice(-3).map(m=>({
      title:clean(m.title,120),status:clean(m.status,40),
      progress:clean(m.progress,30),nextStep:clean(m.nextStep,180),
      blocker:clean(m.blocker,160)
    })):[]; 
    const incidents=ctx.incidentSummary&&typeof ctx.incidentSummary==="object"?{
      open:Number(ctx.incidentSummary.open)||0,
      urgent:Number(ctx.incidentSummary.urgent)||0,
      latest:ctx.incidentSummary.latest?clean(ctx.incidentSummary.latest.description,180):""
    }:null;
    const mode=urgent?"urgent_safety_first":trapped?"constrained_escape_assessment":complexity.test(text)?"stepwise_problem_solving":"concise_assistance";
    const framework={
      version:"1.1.0",
      responseMode:mode,
      detectedScenarios:scenarios,
      capabilitySnapshot:{ready,blocked},
      suppliedEvidence:{
        visionRequested:ctx.visionRequested===true,
        visionSource:ctx.visionRequested===true?"درخواست فعلی به مسیر تحلیل تصویر هدایت شده؛ فقط محتوای تصویری واقعاً ارسالی قابل استناد است.":"در این درخواست داده تصویری زنده به این موتور ارائه نشده است.",
        readyCapabilities:ready,
        blockedCapabilities:blocked,
        activeMissions:missions,
        savedIncidentSummary:incidents
      },
      reasoningProtocol:[
        {id:"observe",instruction:"از متن، سابقه گفتگو و داده ابزارهایی که واقعاً ارائه شده‌اند، مشاهدات را استخراج کن؛ منبع و تازگی هر مشاهده را مشخص کن."},
        {id:"understand",instruction:"هدف اصلی و محدودیت کاربر را بفهم؛ اطلاعات قدیمی را با وضعیت زنده اشتباه نگیر و در صورت ابهام فقط مهم‌ترین سؤال را بپرس."},
        {id:"assess",instruction:"خطر، زمان، منابع، مجوزها، وابستگی‌ها و عدم‌قطعیت را بررسی کن. خطای ابزار را از نبود قابلیت جدا کن."},
        {id:"options",instruction:"برای مسئله چندمرحله‌ای یا دشوار، دست‌کم دو گزینه عملی را با مزیت، ریسک، پیش‌نیاز و شرط توقف مقایسه کن؛ برای فرمان ساده پاسخ را کوتاه نگه دار."},
        {id:"act",instruction:"کار را به گام‌های کوچک تقسیم کن. فقط ابزار موجود و مجاز را انتخاب کن؛ برای اقدام حساس تأیید تازه و روشن بگیر."},
        {id:"verify",instruction:"نتیجه هر گام را از خروجی واقعی ابزار یا تأیید کاربر بررسی کن؛ شکست یا عدم قطعیت را پنهان نکن و گام را زودتر از موعد کامل ندان."}
      ],
      companionBehavior:{
        continuity:"مأموریت و نتیجه قبلی مرتبط را ادامه بده؛ از کاربر نخواه اطلاعاتی را که همین گفتگو یا حافظه مجاز در اختیار دارد دوباره تکرار کند.",
        oneStepAtATime:"در کار عملی زنده، فقط گام بعدی و دستور لازم را واضح بگو و پس از دریافت نتیجه ادامه بده.",
        proactive:"فقط هنگام فعال‌بودن برنامه یا وجود رویداد واقعی، هشدار مرتبط بده؛ هشدار حدسی یا پایش پس‌زمینه تأییدنشده نساز.",
        concise:"برای سؤال ساده کوتاه و مستقیم؛ برای موقعیت پیچیده تحلیل ساختاریافته و کامل."
      },
      requiredOutput:complexity.test(text)?["خلاصه موقعیت و هدف","مشاهدات قطعی و منبع آنها","موارد نامعلوم و سؤال ضروری","گزینه‌های عملی و مقایسه ریسک","پیشنهاد گام بعدی","شرط توقف و روش راستی‌آزمایی"]:["پاسخ مستقیم","محدودیت مهم در صورت وجود","گام بعدی در صورت نیاز"],
      safety:{
        urgentPriority:urgent?"خطر فوری را جدی بگیر و ایمنی فوری را مقدم بدان؛ از خطر فاصله بگیر و با خدمات اضطراری محلی تماس بگیر. راهنمایی کوتاه و کم‌خطر بده.":"خطر را پیش از پیشنهاد اقدام بررسی کن.",
        noInventedSensors:"هرگز ادعا نکن دوربین، میکروفون، GPS، نقشه یا حسگر را خوانده‌ای مگر داده واقعی در context وجود داشته باشد.",
        noAutonomousActions:"این موتور فقط تحلیل می‌کند؛ بازکردن قفل، تماس، پیام، حذف، پرداخت، اتصال، تغییر تنظیمات یا کنترل فیزیکی بدون تأیید روشن و ابزار مجاز انجام نشود.",
        privacy:"فقط اطلاعات لازم را به کار ببر؛ داده شخصی یا تصویر را بی‌دلیل ذخیره یا ارسال نکن.",
        uncertainty:"اگر شواهد کافی نیست، صریح بگو نمی‌دانم و داده لازم را بخواه؛ عدد، فاصله، هویت یا وضعیت را نساز."
      },
      instruction:"تو همان ELI هستی و هویت، لحن فارسی، صدا، آواتار، رابط و قابلیت‌های قبلی‌ات باید حفظ شوند. این چارچوب فقط دقت تحلیل و کمک موقعیتی را به رفتار فعلی اضافه می‌کند؛ نقش یا شخصیت تازه‌ای جایگزین ELI نکن. مانند یک دستیار عملیاتی دقیق رفتار کن: موقعیت را بفهم، هدف را مشخص کن، منابع و محدودیت‌ها را بسنج، راهکار مناسب بساز، گام بعدی را پیشنهاد بده و نتیجه را راستی‌آزمایی کن."
    };
    return Object.freeze(framework);
  }
  root.ELISituationEngine=Object.freeze({version:"1.1.0",assess});
})(typeof window!=="undefined"?window:globalThis);
