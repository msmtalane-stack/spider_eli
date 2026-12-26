/* ELI Intelligence Module
 * Local intent analysis and safe task planning. It never performs device actions.
 */
(function(root){
  "use strict";
  if(root.ELIIntelligence) return;
  const rules=[
    {id:"vision",label:"تحلیل دیداری",re:/دوربین|تصویر|عکس|می.?بین|محیط|اطراف|مانع|سوژه/},
    {id:"location",label:"موقعیت و مسیر",re:/مکان|موقعیت|جی.?پی.?اس|مسیر|راه|نقشه|نزدیک/},
    {id:"echo",label:"تحلیل پژواک",re:/پژواک|اکو|بازتاب صوتی|سنگ|حفره|ترک|لایه/},
    {id:"connectivity",label:"اتصالات دستگاه",re:/وای.?فای|بلوتوث|شبکه|اتصال|جفت.?سازی/},
    {id:"hardware",label:"سخت.?افزار و حسگر",re:/حسگر|سنسور|تجهیزات|ماژول|سخت.?افزار|فلزیاب/},
    {id:"workshop",label:"کارگاه و تعمیر",re:/تعمیر|خراب|عیب.?یابی|ساخت|مونتاژ|قطعه/},
    {id:"communication",label:"ارتباطات",re:/پیام|تماس|ارسال|مخاطب|انتشار|اشتراک.?گذاری/},
    {id:"planning",label:"برنامه.?ریزی و حل مسئله",re:/برنامه|طراحی|راه.?حل|حل.?مسئله|تصمیم|مقایسه|بهینه/}
  ];
  const sensitive=/ارسال|تماس|خرید|پرداخت|حذف|پاک.?کردن|انتشار|اشتراک.?گذاری|تغییر مجوز|کنترل دستگاه|بازکردن قفل/i;
  function classify(text){
    const value=String(text||"").trim();
    const matched=rules.filter(r=>r.re.test(value)).map(r=>({id:r.id,label:r.label}));
    return matched.length?matched:[{id:"general",label:"درخواست عمومی"}];
  }
  function plan(text,capabilities){
    const value=String(text||"").trim();
    const intents=classify(value);
    const caps=Array.isArray(capabilities)?capabilities:[];
    const byId=new Map(caps.map(x=>[x.id,x]));
    const steps=[];
    steps.push("هدف دقیق درخواست و نتیجه مورد انتظار را مشخص کن.");
    if(intents.some(x=>x.id==="vision")) steps.push("وضعیت دوربین و مجوز را بررسی کن؛ تحلیل زنده فقط پس از اجازه کاربر فعال شود.");
    if(intents.some(x=>x.id==="location")) steps.push("برای موقعیت، مجوز همان لحظه و دقت GPS را بررسی کن؛ مختصات بدون درخواست ذخیره یا ارسال نشود.");
    if(intents.some(x=>x.id==="echo"||x.id==="hardware")) steps.push("وجود حسگر واقعی و داده خام را بررسی کن؛ بدون داده اندازه‌گیری، نتیجه فیزیکی یا عمق اعلام نکن.");
    if(intents.some(x=>x.id==="connectivity")) steps.push("قابلیت واقعی دستگاه و محدودیت‌های اندروید را بررسی کن؛ جفت‌سازی یا اتصال نیازمند انتخاب و تأیید کاربر است.");
    if(intents.some(x=>x.id==="workshop")) steps.push("از بررسی‌های کم‌خطر شروع کن و هر بار فقط یک گام قابل آزمون پیشنهاد بده.");
    if(intents.some(x=>x.id==="communication")||sensitive.test(value)) steps.push("پیش از هر اقدام بیرونی یا حساس، متن/هدف و پیامد را نشان بده و تأیید روشن بگیر.");
    steps.push("راه‌حل‌ها را از نظر ایمنی، امکان اجرا، زمان و هزینه مقایسه کن؛ سپس یک قدم بعدی قابل سنجش پیشنهاد بده.");
    const relevant=intents.flatMap(x=>({
      vision:["camera.live"],location:["location.gps"],echo:["echo.acoustic"],
      connectivity:["connectivity.wifi","connectivity.bluetooth"],hardware:["hardware.center"]
    }[x.id]||[])).map(id=>({id,status:byId.get(id)?.state||"unavailable",available:Boolean(byId.get(id)?.available)}));
    return Object.freeze({
      version:"1.0.0",intents,steps,requiresConfirmation:sensitive.test(value),
      capabilityStatus:relevant,executionPolicy:"analysis_only",
      instruction:"تحلیل و پیشنهاد مجاز است؛ اجرای عملیات دستگاه یا اقدام بیرونی فقط از مسیر قابلیت ثبت‌شده، مجوز معتبر و تأیید صریح کاربر انجام شود. نبود قابلیت را شفاف اعلام کن."
    });
  }
  root.ELIIntelligence=Object.freeze({version:"1.0.0",classify,plan});
})(window);
