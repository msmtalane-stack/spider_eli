/* ELI Intelligence Module
 * Local intent analysis and safe task planning. It never performs device actions.
 */
(function(root){
  "use strict";
  if(root.ELIIntelligence) return;
  const rules=[
    {id:"vision",label:"تحلیل دیداری",re:/دوربین|تصویر|عکس|می.?بین|محیط|اطراف|مانع|سوژه/},
    {id:"safety",label:"ایمنی و پاسخ دفاعی",re:/تهدید|خطر|امنیت|بدافزار|هک|آتش.?سوزی|نجات|حادثه|نگهبان/},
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
    if(intents.some(x=>x.id==="safety")) steps.push("ابتدا جان انسان‌ها و دورشدن از خطر را در اولویت بگذار؛ از درگیری، نفوذ، خرابکاری یا کنترل سامانه‌های دیگران خودداری کن. گزارش را تأییدنشده بدان و فقط از ابزارهای دفاعی مجاز استفاده کن.");
    if(intents.some(x=>x.id==="location")) steps.push("برای موقعیت، مجوز همان لحظه و دقت GPS را بررسی کن؛ مختصات بدون درخواست ذخیره یا ارسال نشود.");
    if(intents.some(x=>x.id==="echo"||x.id==="hardware")) steps.push("وجود حسگر واقعی و داده خام را بررسی کن؛ بدون داده اندازه‌گیری، نتیجه فیزیکی یا عمق اعلام نکن.");
    if(intents.some(x=>x.id==="connectivity")) steps.push("قابلیت واقعی دستگاه و محدودیت‌های اندروید را بررسی کن؛ جفت‌سازی یا اتصال نیازمند انتخاب و تأیید کاربر است.");
    if(intents.some(x=>x.id==="workshop")) steps.push("از بررسی‌های کم‌خطر شروع کن و هر بار فقط یک گام قابل آزمون پیشنهاد بده.");
    if(intents.some(x=>x.id==="communication")||sensitive.test(value)) steps.push("پیش از هر اقدام بیرونی یا حساس، متن/هدف و پیامد را نشان بده و تأیید روشن بگیر.");
    steps.push("راه‌حل‌ها را از نظر ایمنی، امکان اجرا، زمان و هزینه مقایسه کن؛ سپس یک قدم بعدی قابل سنجش پیشنهاد بده.");
    const relevant=intents.flatMap(x=>({
      vision:["camera.live"],safety:["camera.live"],location:["location.gps"],echo:["echo.acoustic"],
      connectivity:["connectivity.wifi","connectivity.bluetooth"],hardware:["hardware.center"]
    }[x.id]||[])).map(id=>({id,status:byId.get(id)?.state||"unavailable",available:Boolean(byId.get(id)?.available)}));
    return Object.freeze({
      version:"1.0.0",intents,steps,requiresConfirmation:sensitive.test(value),
      capabilityStatus:relevant,executionPolicy:"analysis_only",
      instruction:"تحلیل و پیشنهاد مجاز است؛ اجرای عملیات دستگاه یا اقدام بیرونی فقط از مسیر قابلیت ثبت‌شده، مجوز معتبر و تأیید صریح کاربر انجام شود. نبود قابلیت را شفاف اعلام کن."
    });
  }

  function decide(text,capabilities){
    const value=String(text||"").trim();
    const base=plan(value,capabilities);
    const byId=new Map((Array.isArray(capabilities)?capabilities:[]).map(item=>[item.id,item]));
    const relevant=base.capabilityStatus;
    const available=relevant.filter(item=>item.available&&item.status!=="error");
    const unavailable=relevant.filter(item=>!item.available||item.status==="error");
    const alternatives=[];
    if(available.length){
      alternatives.push({
        id:"assisted_tool",
        label:"استفاده از ابزار واقعی دستگاه",
        feasibility:"مشروط به مجوز و تأیید لازم",
        prerequisites:available.map(item=>item.id),
        risks:["ممکن است مجوز سیستم‌عامل یا سخت‌افزار سازگار لازم باشد."],
        execution:"فقط پس از فرمان روشن کاربر؛ در این مرحله صرفاً پیشنهاد"
      });
    }
    alternatives.push({
      id:"guided_manual",
      label:"راهنمایی مرحله‌ای بدون اجرای خودکار",
      feasibility:"قابل انجام در گفتگو",
      prerequisites:["توضیح کافی درباره هدف و شرایط"],
      risks:["ممکن است به داده یا اندازه‌گیری واقعی دسترسی نداشته باشد."],
      execution:"ارائه گام‌های قابل بررسی به کاربر"
    });
    if(unavailable.length){
      alternatives.push({
        id:"resolve_blocker",
        label:"رفع محدودیت ابزار",
        feasibility:"نیازمند بررسی نسخه برنامه، مجوز یا اتصال سخت‌افزار",
        prerequisites:unavailable.map(item=>item.id),
        risks:["تا رفع محدودیت، نتیجه ابزار قابل اتکا نیست."],
        execution:"تشخیص علت؛ بدون جعل وضعیت یا نتیجه"
      });
    }
    const recommended=available.length?"assisted_tool":"guided_manual";
    const blockers=unavailable.map(item=>({capability:item.id,reason:item.status==="error"?"خطای ثبت‌شده":"قابلیت یا اتصال در دسترس نیست"}));
    const stopConditions=[
      "مجوز لازم داده نشده یا کاربر درخواست توقف داده است.",
      "داده خام کافی یا ابزار واقعی در دسترس نیست.",
      "نتیجه با شواهد قابل بررسی سازگار نیست."
    ];
    return Object.freeze({
      version:"1.1.0",
      objective:value,
      intents:base.intents,
      recommendedAlternative:recommended,
      alternatives,
      blockers,
      decisionBasis:"وضعیت رجیستری قابلیت‌ها و متن درخواست؛ بدون حدس درباره داده‌های اندازه‌گیری‌نشده",
      nextStep:available.length
        ?"ابتدا هدف و اقدام دقیق را به کاربر بازگو کن؛ سپس مجوز و تأیید لازم را بگیر."
        :"محدودیت را شفاف بگو و یک گام راهنمایی یا رفع مانع پیشنهاد بده.",
      stopConditions,
      requiresConfirmation:base.requiresConfirmation,
      executionPolicy:"analysis_only"
    });
  }
  root.ELIIntelligence=Object.freeze({version:"1.1.0",classify,plan,decide});
})(window);
