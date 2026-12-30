/* ELI Goal Intelligence v3
 * Goal-first Persian command understanding. Analysis only: never executes device actions.
 * Voice-chat transport and lifecycle are intentionally outside this module.
 */
(function(root){
  "use strict";
  if(root.ELIIntelligence && root.ELIIntelligence.version === "3.0.0") return;

  const rules = [
    {id:"vision",label:"تحلیل دیداری",weight:4,re:/دوربین|تصویر|عکس|ببین|می.?بین|محیط|اطراف|مانع|سوژه|نشون بده|چی جلو/},
    {id:"safety",label:"ایمنی و امنیت",weight:4,re:/تهدید|خطر|امنیت|بدافزار|هک|آتش.?سوزی|نجات|حادثه|نگهبان|هشدار/},
    {id:"location",label:"موقعیت و مسیر",weight:4,re:/مکان|موقعیت|جی.?پی.?اس|مسیر|راه|نقشه|نزدیک|آدرس|کجا هستم/},
    {id:"echo",label:"تحلیل پژواک",weight:4,re:/پژواک|اکو|بازتاب صوتی|سنگ|حفره|ترک|لایه/},
    {id:"connectivity",label:"اتصالات دستگاه",weight:4,re:/وای.?فای|بلوتوث|شبکه|اتصال|جفت.?سازی|دستگاه.?های اطراف/},
    {id:"hardware",label:"سخت.?افزار و حسگر",weight:3,re:/حسگر|سنسور|تجهیزات|ماژول|سخت.?افزار|فلزیاب/},
    {id:"workshop",label:"کارگاه و تعمیر",weight:3,re:/تعمیر|خراب|عیب.?یابی|ساخت|مونتاژ|قطعه|مدار/},
    {id:"communication",label:"ارتباطات",weight:4,re:/پیام|تماس|ارسال|مخاطب|شماره|تلگرام|واتساپ|پیامک/},
    {id:"apps",label:"کنترل برنامه‌ها",weight:4,re:/برنامه|اپلیکیشن|باز کن|ببند|اجرا کن|وارد شو|برو داخل|تلگرام|واتساپ|مرورگر|تنظیمات/},
    {id:"files",label:"فایل و محتوا",weight:3,re:/فایل|پوشه|دانلود|ذخیره|عکس|سند|پی.?دی.?اف|گالری/},
    {id:"planning",label:"برنامه‌ریزی و حل مسئله",weight:2,re:/برنامه.?ریزی|طراحی|راه.?حل|حل.?مسئله|تصمیم|مقایسه|بهینه|چطور|چگونه/}
  ];
  const riskRules = [
    {id:"delete",level:"high",re:/حذف|پاک.?کردن|خالی.?کردن|فرمت/},
    {id:"external_communication",level:"high",re:/ارسال|فرستادن|بفرست|پیام بده|تماس بگیر|انتشار|اشتراک.?گذاری/},
    {id:"financial",level:"high",re:/خرید|پرداخت|انتقال وجه|واریز/},
    {id:"security_or_access",level:"high",re:/رمز|گذرواژه|قفل|مجوز|دسترسی|جفت.?سازی|اتصال به/},
    {id:"device_change",level:"medium",re:/روشن کن|خاموش کن|فعال کن|غیرفعال کن|تغییر بده|تنظیم کن/}
  ];
  const appAliases = [
    ["تلگرام","تلگرام"],["واتساپ","واتساپ"],["گوگل","گوگل"],["کروم","کروم"],
    ["مرورگر","مرورگر"],["گالری","گالری"],["دوربین","دوربین"],["تنظیمات","تنظیمات"],
    ["یوتیوب","یوتیوب"],["نقشه","نقشه"]
  ];
  const normalize = value => String(value || "").normalize("NFC")
    .replace(/[يى]/g,"ی").replace(/ك/g,"ک")
    .replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[\u200c\u200d\u200f\u0640]/g," ")
    .replace(/^(?:لطفاً|لطفا|خواهشاً|خواهشا)\s+/,"")
    .replace(/[؟?!.،,؛;]+$/g,"").replace(/\s+/g," ").trim();

  function classify(text){
    const value=normalize(text);
    const found=rules.map(rule=>({
      rule,
      count:(value.match(new RegExp(rule.re.source,"giu"))||[]).length
    })).filter(item=>item.count>0)
      .sort((a,b)=>(b.count*b.rule.weight)-(a.count*a.rule.weight));
    return found.length
      ? found.slice(0,5).map(item=>({id:item.rule.id,label:item.rule.label,score:item.count*item.rule.weight}))
      : [{id:"general",label:"درخواست عمومی",score:0}];
  }

  function detectApp(value){
    const alias=appAliases.find(item=>value.includes(item[0]));
    return alias ? alias[1] : "";
  }
  function inferGoal(text,intents){
    const value=normalize(text),ids=(intents||classify(value)).map(item=>item.id);
    let action="understand_and_solve",target="",confidence=0.42,query="";
    const open=value.match(/(?:برنامه\s+)?(.+?)\s+(?:رو|را)?\s*(?:باز کن|اجرا کن|بازش کن|راه بنداز|وارد شو)$/u)
      || value.match(/^(?:برو داخل|باز کن)\s+(.+)$/u);
    const close=value.match(/(?:برنامه\s+)?(.+?)\s+(?:رو|را)?\s*(?:ببند|خارج شو|متوقف کن)$/u);
    const search=value.match(/^(?:در گوگل|گوگل|وب|اینترنت)\s*(?:دنبال|جستجو کن|بگرد)?\s*(.+)$/u)
      || value.match(/^دنبال\s+(.+?)\s+(?:بگرد|جستجو کن)$/u);
    const send=value.match(/(?:پیام|متن)\s+(.+?)\s+(?:به|برای)\s+(.+?)\s*(?:بفرست|ارسال کن|ارسال کنه)?$/u);
    const del=value.match(/(?:حذف|پاک کن|پاکش کن)\s+(.+)$/u);
    const app=detectApp(value);
    if(open||/^(?:الی\s+)?(?:برنامه\s+)?(?:تلگرام|واتساپ|گوگل|کروم|مرورگر|گالری|دوربین|تنظیمات)(?:\s+رو)?\s+باز کن$/u.test(value)){
      action="open_app";target=normalize((open&&open[1])||app||value.replace(/\s*(?:رو)?\s*باز کن$/,""));confidence=0.91;
    } else if(close){action="close_app";target=normalize(close[1]);confidence=0.87;}
    else if(search){action="web_search";query=normalize(search[1]);target=query;confidence=0.88;}
    else if(send){action="send_message";target=normalize(send[2]||"");query=normalize(send[1]||"");confidence=0.84;}
    else if(/(?:پیام|متن).*(?:بفرست|ارسال کن|ارسال کنه)/u.test(value)){action="send_message";confidence=0.72;}
    else if(del){action="delete_data";target=normalize(del[1]);confidence=0.82;}
    else if(/(?:مسیر|راهنمایی مسیر|ببرم|مسیریابی)/u.test(value)){action="navigate";confidence=0.82;}
    else if(ids.includes("location")){action="get_location";confidence=0.8;}
    else if(ids.includes("vision")){action="analyze_scene";confidence=0.78;}
    else if(ids.includes("connectivity")){action=/وصل|اتصال|جفت/u.test(value)?"change_connection":"inspect_connections";confidence=0.75;}
    else if(ids.includes("communication")){action="communication_task";confidence=0.68;}
    else if(ids.includes("files")){action="file_task";confidence=0.66;}
    else if(ids.includes("planning")||value.length>45){action="decompose_problem";confidence=0.6;}
    const risk=riskRules.filter(rule=>rule.re.test(value)).map(rule=>({id:rule.id,level:rule.level}));
    const requiredSlots=[];
    if(action==="send_message"){if(!query)requiredSlots.push("message_text");if(!target)requiredSlots.push("recipient");}
    if(action==="web_search"&&!query)requiredSlots.push("search_query");
    if(["open_app","close_app"].includes(action)&&!target)requiredSlots.push("app_name");
    if(action==="navigate"&&!/(به|تا|سمت)\s+\S+/u.test(value))requiredSlots.push("destination");
    if(action==="delete_data"&&!target)requiredSlots.push("target");
    return {action,target,query,confidence,risks:risk,requiredSlots,needsClarification:requiredSlots.length>0};
  }

  function plan(text,capabilities,context){
    const value=normalize(text),intents=classify(value),goal=inferGoal(value,intents);
    const caps=Array.isArray(capabilities)?capabilities:[];
    const byId=new Map(caps.map(item=>[item.id,item]));
    const steps=["هدف، مقصد و نتیجه قابل قبول درخواست را از متن و زمینه استخراج کن."];
    const add=(id,step)=>{if(intents.some(item=>item.id===id))steps.push(step);};
    add("apps","نام دقیق برنامه و وجود آن روی دستگاه را بررسی کن؛ برنامه مشابه یا مبهم را خودسرانه انتخاب نکن.");
    add("vision","مجوز و وضعیت واقعی دوربین را بررسی کن؛ فقط با اجازه کاربر تصویر دریافت کن.");
    add("safety","خطر فوری را کاهش بده؛ شواهد قابل مشاهده را از حدس جدا کن.");
    add("location","مجوز و دقت موقعیت را بررسی کن؛ مقصد مسیر باید مشخص باشد.");
    add("echo","وجود ورودی واقعی و داده خام را بررسی کن؛ عمق یا ساختار پشت مانع را حدس نزن.");
    add("connectivity","محدودیت نسخه اندروید و مجوز اتصال را بررسی کن؛ جفت‌سازی فقط با انتخاب کاربر.");
    add("communication","گیرنده، متن و مقصد را پیش از هر ارسال یا تماس نمایش بده.");
    add("files","فایل و مقصد را دقیق مشخص کن؛ حذف یا بازنویسی نیازمند تأیید جداگانه است.");
    steps.push("قابلیت واقعی، مجوز و پیش‌نیازها را تطبیق بده؛ ابزار غایب را موجود فرض نکن.");
    steps.push("اقدام را مرحله‌بندی کن و نتیجه هر مرحله را مستقل راستی‌آزمایی کن.");
    const capabilityMap={
      vision:["camera.live"],location:["location.gps"],echo:["echo.acoustic"],
      connectivity:["connectivity.wifi","connectivity.bluetooth"],
      apps:["device.control"],communication:["device.control"],files:["device.control"]
    };
    const relevant=[...new Set(intents.flatMap(item=>capabilityMap[item.id]||[]))]
      .map(id=>{const cap=byId.get(id);return {id,status:cap?.state||"unavailable",available:!!(cap&&cap.available&&cap.state!=="error")};});
    const risks=goal.risks||[];
    return Object.freeze({
      version:"3.0.0",objective:value,goal,intents,steps,
      requiresConfirmation:risks.some(item=>item.level==="high"),
      riskLevel:risks.some(item=>item.level==="high")?"high":risks.length?"medium":"low",
      capabilityStatus:relevant,executionPolicy:"analysis_only",
      instruction:"این موتور فقط هدف و طرح را استخراج می‌کند؛ اجرای دستگاه فقط از درگاه ثبت‌شده، با مجوز معتبر و تأیید لازم مجاز است."
    });
  }
  function decide(text,capabilities,context){
    const base=plan(text,capabilities,context);
    const available=base.capabilityStatus.filter(item=>item.available);
    const unavailable=base.capabilityStatus.filter(item=>!item.available);
    const alternatives=[];
    if(available.length)alternatives.push({id:"assisted_tool",label:"استفاده از ابزار واقعی دستگاه",feasibility:"مشروط به مجوز و تأیید",prerequisites:available.map(item=>item.id),execution:"نیازمند تأیید صریح"});
    alternatives.push({id:"guided_manual",label:"راهنمایی مرحله‌ای",feasibility:"قابل انجام در گفتگو",prerequisites:["اطلاعات کافی از هدف"],execution:"بدون کنترل خودکار دستگاه"});
    if(unavailable.length)alternatives.push({id:"resolve_blocker",label:"رفع مانع ابزار",feasibility:"نیازمند بررسی اتصال، مجوز یا نسخه برنامه",prerequisites:unavailable.map(item=>item.id),execution:"بدون جعل وضعیت قابلیت"});
    let learningGuidance=null;
    try {
      const engine=root.ELILearningEngine;
      if(engine&&typeof engine.recommend==="function") {
        learningGuidance=engine.recommend(base.objective,base.capabilityStatus.map(item=>({id:item.id,available:item.available})),context);
      }
    } catch (_) {}
    return Object.freeze({
      version:"3.1.0",objective:base.objective,goal:base.goal,intents:base.intents,
      learningGuidance,
      recommendedAlternative:available.length?"assisted_tool":"guided_manual",alternatives,
      blockers:unavailable.map(item=>({capability:item.id,reason:"قابلیت ثبت نشده، مجوز ندارد یا در وضعیت خطاست"})),
      decisionBasis:"تحلیل هدف، ابهام درخواست، ریسک، وضعیت واقعی قابلیت‌ها و سابقه نتایج ثبت‌شده",
      nextStep:base.goal.needsClarification?"پیش از اقدام، اطلاعات ناقص را با یک پرسش روشن کن.":learningGuidance&&learningGuidance.selected&&learningGuidance.selected.successRate<80?"مسیر قبلی در نمونه‌های ثبت‌شده خطای بیشتری داشته؛ پیش‌نیاز و مسیر جایگزین را بررسی کن.":available.length?"اقدام دقیق و پیامد آن را نشان بده و تأیید لازم را بگیر.":"محدودیت را اعلام کن و گام جایگزین یا رفع مانع پیشنهاد بده.",
      stopConditions:["کاربر توقف یا لغو کرده است.","مجوز یا قابلیت لازم موجود نیست.","نتیجه اجرا قابل راستی‌آزمایی نیست."],
      requiresConfirmation:base.requiresConfirmation,riskLevel:base.riskLevel,
      executionPolicy:"analysis_only"
    });
  }
  root.ELIIntelligence=Object.freeze({version:"3.1.0",normalize,classify,inferGoal,plan,decide});
})(window);
