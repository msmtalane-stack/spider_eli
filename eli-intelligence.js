/* ELI Goal Intelligence v2
 * Goal-first local reasoning. Produces plans and tool recommendations only;
 * all device actions remain behind the explicit execution gateway.
 */
(function(root){
  "use strict";
  if(root.ELIIntelligence) return;
  const rules=[
    {id:"vision",label:"تحلیل دیداری",weight:3,re:/دوربین|تصویر|عکس|می.?بین|محیط|اطراف|مانع|سوژه|نشون بده/},
    {id:"safety",label:"ایمنی و پاسخ دفاعی",weight:4,re:/تهدید|خطر|امنیت|بدافزار|هک|آتش.?سوزی|نجات|حادثه|نگهبان/},
    {id:"location",label:"موقعیت و مسیر",weight:3,re:/مکان|موقعیت|جی.?پی.?اس|مسیر|راه|نقشه|نزدیک|آدرس/},
    {id:"echo",label:"تحلیل پژواک",weight:4,re:/پژواک|اکو|بازتاب صوتی|سنگ|حفره|ترک|لایه/},
    {id:"connectivity",label:"اتصالات دستگاه",weight:3,re:/وای.?فای|بلوتوث|شبکه|اتصال|جفت.?سازی/},
    {id:"hardware",label:"سخت.?افزار و حسگر",weight:3,re:/حسگر|سنسور|تجهیزات|ماژول|سخت.?افزار|فلزیاب/},
    {id:"workshop",label:"کارگاه و تعمیر",weight:2,re:/تعمیر|خراب|عیب.?یابی|ساخت|مونتاژ|قطعه/},
    {id:"communication",label:"ارتباطات",weight:3,re:/پیام|تماس|ارسال|مخاطب|انتشار|اشتراک.?گذاری/},
    {id:"apps",label:"کنترل برنامه‌ها",weight:3,re:/برنامه|اپلیکیشن|باز کن|ببند|وارد شو|برو داخل|تلگرام|واتساپ|مرورگر/},
    {id:"files",label:"فایل و محتوا",weight:2,re:/فایل|پوشه|دانلود|ذخیره|عکس|سند|پی.?دی.?اف/},
    {id:"planning",label:"برنامه.?ریزی و حل مسئله",weight:2,re:/برنامه.?ریزی|طراحی|راه.?حل|حل.?مسئله|تصمیم|مقایسه|بهینه|چطور|چگونه/}
  ];
  const sensitive=/(ارسال|تماس|خرید|پرداخت|حذف|پاک.?کردن|انتشار|اشتراک.?گذاری|تغییر مجوز|کنترل دستگاه|بازکردن قفل|جفت.?سازی|اتصال به)/i;
  const normalize=s=>String(s||"").normalize("NFC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d\u0640]/g," ").replace(/^(?:لطفاً|لطفا|خواهشاً|خواهشا)\s+/,"").replace(/\s+/g," ").trim();
  function classify(text){
    const value=normalize(text);
    const found=rules.map(r=>({rule:r,score:(value.match(new RegExp(r.re.source,"gi"))||[]).length*r.weight})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
    return found.length?found.map(x=>({id:x.rule.id,label:x.rule.label,score:x.score})).slice(0,4):[{id:"general",label:"درخواست عمومی",score:0}];
  }
  function inferGoal(text,intents){
    const value=normalize(text),ids=intents.map(x=>x.id);
    let action="understand_and_solve",target="",confidence=0.42;
    const app=value.match(/(?:برنامه|اپلیکیشن|وارد)\s+([\p{L}\p{N} _-]{2,40}?)(?:\s+(?:رو|را))?\s+(?:باز کن|اجرا کن|بازش کن|وارد شو)/u);
    const open=value.match(/^(?:لطفا\s+)?(?:برو داخل|باز کن)\s+(.+)$/u);
    const send=value.match(/(?:پیام|متن)\s+(.+?)\s+(?:به|برای)\s+(.+)$/u);
    if(app||open){action="open_app";target=normalize((app&&app[1])||(open&&open[1]));confidence=0.86;}
    else if(send){action="send_message";target=normalize(send[2]);confidence=0.76;}
    else if(ids.includes("location")){action=/مسیر|راه/.test(value)?"navigate":"get_location";confidence=0.7;}
    else if(ids.includes("vision")){action="analyze_scene";confidence=0.72;}
    else if(ids.includes("connectivity")){action=/وصل|اتصال|جفت/.test(value)?"change_connection":"inspect_connections";confidence=0.68;}
    else if(ids.includes("communication")){action="communication_task";confidence=0.6;}
    else if(ids.includes("files")){action="file_task";confidence=0.58;}
    else if(ids.includes("planning")||value.length>45){action="decompose_problem";confidence=0.55;}
    return {action,target,confidence};
  }
  function plan(text,capabilities){
    const value=normalize(text);
    const intents=classify(value),goal=inferGoal(value,intents);
    const caps=Array.isArray(capabilities)?capabilities:[];
    const byId=new Map(caps.map(x=>[x.id,x]));
    const steps=["هدف و نتیجه قابل قبول درخواست را از متن و زمینه استخراج کن."];
    const add=(id,s)=>{if(intents.some(x=>x.id===id))steps.push(s);};
    add("apps","برنامه یا مقصد را شناسایی کن؛ قبل از اجرا وجود بسته و مسیر بازشدن را بررسی کن.");
    add("vision","مجوز دوربین و وضعیت واقعی حسگر را بررسی کن؛ تصویر فقط با اجازه کاربر دریافت شود.");
    add("safety","ابتدا خطر فوری را کاهش بده؛ شواهد را از حدس جدا کن و فقط ابزار دفاعی مجاز به‌کار ببر.");
    add("location","مجوز و دقت موقعیت را بررسی کن؛ مکان فقط در محدوده درخواست کاربر خوانده شود.");
    add("echo","وجود ورودی واقعی و داده خام را بررسی کن؛ بدون اندازه‌گیری معتبر ساختار داخلی یا عمق اعلام نکن.");
    add("connectivity","محدودیت نسخه اندروید و مجوز اتصال را بررسی کن؛ تغییر اتصال یا جفت‌سازی نیازمند انتخاب کاربر است.");
    add("communication","گیرنده، متن و مقصد را پیش از هر ارسال یا تماس به کاربر نشان بده.");
    add("files","فایل و مقصد ذخیره‌سازی را دقیق مشخص کن؛ حذف یا بازنویسی نیازمند تأیید جداگانه است.");
    steps.push("قابلیت واقعی و پیش‌نیازهای آن را تطبیق بده؛ اگر ابزار موجود نیست، مانع و جایگزین را شفاف اعلام کن.");
    steps.push("اقدام را به گام‌های کوچک تقسیم کن، نتیجه هر گام را بررسی کن و فقط سپس ادامه بده.");
    const map={vision:["camera.live"],location:["location.gps"],echo:["echo.acoustic"],connectivity:["connectivity.wifi","connectivity.bluetooth"],apps:["device.control"],communication:["device.control"],files:["device.control"]};
    const relevant=[...new Set(intents.flatMap(x=>map[x.id]||[]))].map(id=>{const c=byId.get(id);return {id,status:c?.state||"unavailable",available:!!(c&&c.available&&c.state!=="error")};});
    return Object.freeze({version:"2.0.0",objective:value,goal,intents,steps,requiresConfirmation:sensitive.test(value),capabilityStatus:relevant,executionPolicy:"analysis_only",instruction:"این موتور فقط هدف و طرح را استخراج می‌کند. اجرای دستگاه فقط از درگاه ثبت‌شده، با مجوز معتبر و تأیید لازم مجاز است."});
  }
  function decide(text,capabilities){
    const base=plan(text,capabilities),available=base.capabilityStatus.filter(x=>x.available),unavailable=base.capabilityStatus.filter(x=>!x.available);
    const alternatives=[];
    if(available.length)alternatives.push({id:"assisted_tool",label:"استفاده از ابزار واقعی دستگاه",feasibility:"مشروط به مجوز و تأیید",prerequisites:available.map(x=>x.id),execution:"نیازمند تأیید صریح"});
    alternatives.push({id:"guided_manual",label:"راهنمایی مرحله‌ای",feasibility:"قابل انجام در گفتگو",prerequisites:["اطلاعات کافی از هدف"],execution:"بدون کنترل خودکار دستگاه"});
    if(unavailable.length)alternatives.push({id:"resolve_blocker",label:"رفع مانع ابزار",feasibility:"نیازمند بررسی اتصال، مجوز یا نسخه برنامه",prerequisites:unavailable.map(x=>x.id),execution:"بدون جعل وضعیت قابلیت"});
    return Object.freeze({version:"2.0.0",objective:base.objective,goal:base.goal,intents:base.intents,recommendedAlternative:available.length?"assisted_tool":"guided_manual",alternatives,blockers:unavailable.map(x=>({capability:x.id,reason:"قابلیت ثبت نشده، مجوز ندارد یا در وضعیت خطاست"})),decisionBasis:"تحلیل هدف و وضعیت واقعی رجیستری قابلیت‌ها",nextStep:available.length?"اقدام دقیق و پیامد آن را به کاربر نشان بده و تأیید لازم را بگیر.":"محدودیت را اعلام کن و گام جایگزین یا رفع مانع پیشنهاد بده.",stopConditions:["کاربر توقف یا لغو کرده است.","مجوز یا قابلیت لازم موجود نیست.","نتیجه اجرا قابل راستی‌آزمایی نیست."],requiresConfirmation:base.requiresConfirmation,executionPolicy:"analysis_only"});
  }
  root.ELIIntelligence=Object.freeze({version:"2.0.0",normalize,classify,inferGoal,plan,decide});
})(window);
