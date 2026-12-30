/* ELI Situation Intelligence v1
 * Builds a structured observe -> assess -> options -> verify response contract.
 * This module does not claim sensor access or execute device actions.
 */
(function(root){
  "use strict";
  if(root.ELISituationEngine)return;
  const clean=(v,n=600)=>String(v==null?"":v).normalize("NFC").replace(/[\\u0000-\\u001f]/g," ").replace(/\\s+/g," ").trim().slice(0,n);
  const patterns=[
    {id:"trapped",label:"گیر افتادن یا محبوس‌شدن",re:/گیر افتادم|محبوس|حبس شدم|راه خروج ندارم|زیر آوار|داخل .* گیر|در .* گیر افتادم/},
    {id:"immediate_danger",label:"خطر فوری",re:/آتش|دود|گاز|برق.?گرفتگی|ریزش|انفجار|خفگی|خون.?ریزی|تهدید مستقیم/},
    {id:"device_failure",label:"خرابی یا اختلال دستگاه",re:/کار نمی.?کنه|خراب شده|خطا می.?ده|قطع شده|وصل نمی.?شه|هنگ کرده/},
    {id:"navigation",label:"مسیر و جهت‌یابی",re:/گم شدم|مسیر|راه خروج|کجا برم|جهت|نقشه/},
    {id:"technical_problem",label:"مسئله فنی یا چندمرحله‌ای",re:/عیب.?یابی|تعمیر|ساخت|طراحی|حل کن|راه.?حل|چطور انجام/}
  ];
  const immediate=/آتش|دود|گاز|برق.?گرفتگی|ریزش|انفجار|خفگی|خون.?ریزی|تهدید مستقیم/.test.bind(/آتش|دود|گاز|برق.?گرفتگی|ریزش|انفجار|خفگی|خون.?ریزی|تهدید مستقیم/);
  function assess(request,context){
    const text=clean(request,1600),ctx=context&&typeof context==="object"?context:{};
    const scenarios=patterns.filter(p=>p.re.test(text)).map(p=>({id:p.id,label:p.label}));
    const urgent=scenarios.some(x=>x.id==="immediate_danger");
    const trapped=scenarios.some(x=>x.id==="trapped");
    const caps=Array.isArray(ctx.capabilities)?ctx.capabilities:[];
    const ready=caps.filter(x=>x&&x.available&&x.state==="ready").map(x=>x.id);
    const unavailable=caps.filter(x=>!x||!x.available||x.state==="error"||x.state==="unavailable").map(x=>x&&x.id).filter(Boolean);
    const framework={
      version:"1.0.0",
      detectedScenarios:scenarios,
      responseMode:urgent?"urgent_safety_first":trapped?"constrained_escape_assessment":"goal_oriented_assistance",
      phases:[
        {id:"observe",instruction:"فقط داده‌های واقعاً دریافت‌شده از متن، تصویر یا حسگر را ثبت کن؛ منبع و زمان هر مشاهده را مشخص کن."},
        {id:"clarify",instruction:"اطلاعات حیاتیِ نامعلوم را از حدس جدا کن؛ فقط سؤال ضروری بعدی را بپرس."},
        {id:"assess",instruction:"هدف، محدودیت‌ها، منابع در دسترس، زمان، خطر و عدم‌قطعیت را ارزیابی کن."},
        {id:"options",instruction:"حداقل دو راهکار عملی و متناسب با منابع موجود بساز؛ برای هرکدام مزیت، ریسک، پیش‌نیاز و شرط توقف را توضیح بده."},
        {id:"recommend",instruction:"یک گام بعدی کم‌خطر و قابل‌بررسی پیشنهاد کن؛ مأموریت را به گام‌های کوتاه تقسیم کن."},
        {id:"verify",instruction:"پس از هر گام، نتیجه واقعی را از کاربر یا ابزار بگیر؛ تا تأیید نتیجه، گام را کامل اعلام نکن."}
      ],
      capabilitySnapshot:{ready,unavailable},
      requiredOutput:["خلاصه موقعیت و هدف","مشاهدات قطعی و منبع آنها","موارد نامعلوم و سؤال ضروری","گزینه‌های عملی و مقایسه ریسک","پیشنهاد گام بعدی","شرط توقف و روش راستی‌آزمایی"],
      safety:{
        urgentPriority:urgent?"از خطر فوری فاصله بگیر، با خدمات اضطراری محلی تماس بگیر و دستورهای کوتاه و کم‌خطر بده؛ تحلیل طولانی را به بعد موکول کن.":"خطر را قبل از پیشنهاد اقدام بررسی کن.",
        noInventedSensors:"هرگز ادعا نکن دوربین، میکروفون، GPS، نقشه یا حسگر را خوانده‌ای مگر داده واقعی در context وجود داشته باشد.",
        noAutonomousActions:"این موتور فقط تحلیل می‌کند؛ بازکردن قفل، تماس، پیام، حذف، پرداخت، اتصال، تغییر تنظیمات یا کنترل فیزیکی بدون تأیید روشن و ابزار مجاز انجام نشود.",
        uncertainty:"اگر شواهد کافی نیست، صریح بگو نمی‌دانم و داده لازم را بخواه؛ عدد، فاصله، هویت یا وضعیت را نساز."
      },
      instruction:"مانند دستیار عملیاتی دقیق رفتار کن: موقعیت را بفهم، هدف را مشخص کن، منابع و محدودیت‌ها را بسنج، چند راهکار بساز، کم‌خطرترین گام بعدی را پیشنهاد بده و نتیجه را راستی‌آزمایی کن. پاسخ کلی و فهرست بی‌ربط نده. اگر کاربر در حال انجام کار است، هر بار فقط گام بعدی لازم را بگو و منتظر نتیجه بمان."
    };
    return Object.freeze(framework);
  }
  root.ELISituationEngine=Object.freeze({version:"1.0.0",assess});
})(typeof window!=="undefined"?window:globalThis);
