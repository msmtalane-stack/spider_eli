/* ELI Device Brain v1
 * Device-wide discovery and natural command broker.
 * Android remains the authority for permissions and protected operations.
 * This module never bypasses Android security or silently grants access.
 */
(function(root){
  "use strict";
  if(root.ELIDeviceBrain) return;
  const PLUGIN_NAME="EliDeviceControl";
  const plugin=()=>root.Capacitor?.Plugins?.[PLUGIN_NAME]||null;
  const normal=value=>String(value||"").replace(/[يى]/g,"ی").replace(/ك/g,"ک")
    .replace(/[\u200c\u200f]/g," ").replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[؟?!.،,؛;]+$/g,"").replace(/\s+/g," ").trim().toLowerCase();
  const METHODS=[
    "openApp","listLaunchableApps","openSettings","openAppDetails","getDeviceStatus",
    "getActiveScreen","accessibilityCommand","openProfile","setBrightness","setCallSpeakerphone","setRingerMode","requestRuntimePermission",
    "openAccessibilitySettings","openNotificationSettings","openNotificationAccessSettings",
    "getRecentNotifications","clearRecentNotifications","adjustVolume","setBrightness","media","openFilePicker",
    "openSelectedFile","pickContact","dialNumber","placeCall","composeSms","sendSms","createContact",
    "createReminder","openUrl","shareText","requestBatteryOptimizationExemption"
  ];
  const SETTINGS={
    "نمایشگر":"display","صفحه نمایش":"display","صفحه":"display","صدا":"sound",
    "وای فای":"wifi","وایفای":"wifi","شبکه":"wifi","بلوتوث":"bluetooth",
    "برنامه ها":"apps","اپلیکیشن ها":"apps","مکان":"location","موقعیت مکانی":"location",
    "باتری":"battery","گوشی":"general","سیستم":"general"
  };
  function snapshot(){
    const p=plugin();
    return Object.freeze({
      transport:p?"capacitor":"web",
      availableMethods:p?METHODS.filter(name=>typeof p[name]==="function"):[],
      missingMethods:p?METHODS.filter(name=>typeof p[name]!=="function"):METHODS.slice(),
      androidControlAvailable:Boolean(p)
    });
  }
  const CATALOG=[
    {id:"apps",label:"برنامه‌های نصب‌شده",methods:["listLaunchableApps","openApp","openAppDetails"],permission:"system"},
    {id:"screen",label:"کنترل عمومی صفحه",methods:["getActiveScreen","accessibilityCommand"],permission:"accessibility"},
    {id:"settings",label:"تنظیمات سیستم",methods:["openSettings"],permission:"system"},
    {id:"audio",label:"صدا، حالت زنگ و بلندگوی تماس",methods:["adjustVolume","media","setRingerMode","setCallSpeakerphone"],permission:"system_or_active_call"},
    {id:"display",label:"روشنایی نمایشگر",methods:["setBrightness"],permission:"writeSettings"},
    {id:"files",label:"انتخاب و بازکردن فایل",methods:["openFilePicker","openSelectedFile"],permission:"user_picker"},
    {id:"notifications",label:"اعلان‌ها",methods:["getRecentNotifications","openNotificationAccessSettings","clearRecentNotifications"],permission:"notification_listener"},
    {id:"contacts",label:"مخاطبین و تماس",methods:["pickContact","createContact","dialNumber","placeCall"],permission:"call_phone_runtime_and_owner_confirmation"},
    {id:"messaging",label:"پیامک",methods:["composeSms","sendSms"],permission:"send_sms_runtime_and_owner_confirmation"},
    {id:"reminders",label:"یادآورها",methods:["createReminder"],permission:"system"},
    {id:"sharing",label:"اشتراک‌گذاری",methods:["shareText","openUrl"],permission:"user_confirmation"},
    {id:"permissions",label:"مجوزها و دسترسی‌ها",methods:["requestRuntimePermission","openAccessibilitySettings","requestBatteryOptimizationExemption"],permission:"android_settings"},
    {id:"device",label:"وضعیت سخت‌افزار",methods:["getDeviceStatus"],permission:"system"}
  ];
  function capabilityInventory(){
    const methods=snapshot().availableMethods;
    return CATALOG.map(item=>{
      const available=item.methods.filter(method=>methods.includes(method));
      return {id:item.id,label:item.label,available:available.length>0,methods:available,missing:item.methods.filter(method=>!methods.includes(method)),permission:item.permission};
    });
  }
  async function discover(){
    const data=await inspect(),d=data.device||{};
    const inventory=capabilityInventory();
    const access={
      accessibility:d.accessibilityEnabled===true,camera:d.cameraPermission===true,
      microphone:d.microphonePermission===true,location:d.locationPermission===true,
      notifications:d.notificationPermission===true,
      notificationListener:typeof d.notificationListenerEnabled==="boolean"?d.notificationListenerEnabled:null,
      writeSettings:d.writeSettingsAllowed===true,bluetooth:d.bluetooth||"unknown",wifi:d.wifiState
    };
    return {capabilities:inventory,access,apps:data.apps,device:d,activeScreen:data.activeScreen};
  }
  async function inspect(){
    const p=plugin();
    if(!p) throw new Error("کنترل کامل دستگاه فقط در نسخه اندروید ELI قابل بررسی است؛ سایت به‌تنهایی دسترسی سیستمی ندارد.");
    const result={capabilities:snapshot(),device:null,apps:[],activeScreen:null};
    const tasks=[
      typeof p.getDeviceStatus==="function"?p.getDeviceStatus():Promise.resolve(null),
      typeof p.listLaunchableApps==="function"?p.listLaunchableApps():Promise.resolve({apps:[]}),
      typeof p.getActiveScreen==="function"?Promise.resolve(p.getActiveScreen()).catch(()=>null):Promise.resolve(null)
    ];
    const [device,apps,screen]=await Promise.all(tasks);
    result.device=device;
    result.apps=Array.isArray(apps?.apps)?apps.apps:[];
    result.activeScreen=screen;
    return result;
  }
  function speak(message){
    if(typeof root.eliDeviceBrainReply==="function") root.eliDeviceBrainReply(message);
    else if(typeof root.dispatchEvent==="function") root.dispatchEvent(new CustomEvent("eli-device-brain-message",{detail:{message}}));
  }
  function execute(promise,success){
    Promise.resolve(promise).then(result=>{
      if(result && (result.success===false || result.opened===false)) throw new Error(result.message||"اندروید عملیات را تأیید نکرد.");
      speak(result?.message||success);
    }).catch(error=>speak("اجرای فرمان ناموفق بود: "+(error?.message||"خطای اندروید")));
  }
  function handle(input){
    let q=normal(input);
    const raw=String(input||"").normalize("NFC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/\s+/g," ").trim(),p=plugin();
    if(!q) return false;
    const correction=q.match(/^(?:نه[، ]*)?(?:منظورم|قصدم)\s+(.{2,240}?)(?:\s+بود)?$/i);
    if(correction&&root.ELILearning&&typeof root.ELILearning.learnCorrection==="function"){
      try{root.ELILearning.learnCorrection(correction[1]);speak("اصلاح را یاد گرفتم؛ دفعه بعد همین فرمان قبلی را با منظور درستت تطبیق می‌دهم.");}
      catch(error){speak("برای یادگیری اصلاح، فرمان قبلی پیدا نشد: "+(error.message||"خطا"));}
      return true;
    }
    const learned=root.ELILearning&&typeof root.ELILearning.resolve==="function"?root.ELILearning.resolve(q):null;
    if(learned&&learned.matched)q=normal(learned.command);
    if(root.ELILearning&&typeof root.ELILearning.setLastCommand==="function")root.ELILearning.setLastCommand(raw);
    const inspectIntent=/^(?:گزارش کامل گوشی|گزارش قابلیت های گوشی|قابلیت های گوشی رو بررسی کن|الی همه قابلیت های گوشی رو بررسی کن|خودت رو بررسی کن)$/i.test(q);
    if(inspectIntent){
      if(!p){speak("این بررسی کامل به نسخه اندروید ELI نیاز دارد؛ سایت به سخت‌افزار و تنظیمات سیستمی دسترسی ندارد.");return true;}
      inspect().then(data=>{
        const d=data.device||{},count=data.apps.length;
        const summary="بررسی اولیه گوشی انجام شد. "+count+" برنامه قابل اجرا شناسایی شد. "+
          "باتری "+(d.batteryPercent>=0?d.batteryPercent+" درصد":"نامشخص")+
          "؛ دسترس‌پذیری "+(d.accessibilityEnabled?"فعال":"غیرفعال")+
          "؛ مجوز مکان "+(d.locationPermission?"مجاز":"نیازمند اجازه")+
          "؛ میکروفون "+(d.microphonePermission?"مجاز":"نیازمند اجازه")+
          "؛ دوربین "+(d.cameraPermission?"مجاز":"نیازمند اجازه")+
          "؛ وای‌فای "+(d.wifiState===3?"روشن":d.wifiState===1?"خاموش":"نامشخص")+
          ". این گزارش فقط دسترسی‌های قابل مشاهده را نشان می‌دهد؛ مجوزهای جدید باید از خود اندروید صادر شوند.";
        speak(summary);
      }).catch(e=>speak("بررسی کامل انجام نشد: "+(e?.message||"خطای ناشناخته")));
      return true;
    }
    if(/^(?:الی )?(?:چه کارهایی بلدی|قابلیت های گوشی|قابلیت های خودت|فهرست توانایی ها|امکانات گوشی رو بگو)$/i.test(q)){
      if(!p){speak("نسخه وب به قابلیت‌های سیستمی گوشی دسترسی ندارد. برای فهرست واقعی، نسخه اندروید لازم است.");return true;}
      discover().then(data=>{
        const ready=data.capabilities.filter(x=>x.available).map(x=>x.label);
        const blocked=data.capabilities.filter(x=>!x.available).map(x=>x.label);
        speak("بررسی پویا انجام شد. "+data.apps.length+" برنامه قابل اجرا پیدا کردم. قابلیت‌های متصل: "+ready.join("، ")+
          ". دسترسی‌پذیری "+(data.access.accessibility?"فعال":"غیرفعال")+
          "؛ بلوتوث "+data.access.bluetooth+"؛ مجوز مکان "+(data.access.location?"مجاز":"نیازمند اجازه")+
          (blocked.length?". بخش‌های نیازمند توسعه یا اتصال: "+blocked.join("، "):"")+
          ". فهرست بر اساس متدهای واقعی نسخه نصب‌شده ساخته شده است.");
      }).catch(e=>speak("کشف قابلیت‌ها ناموفق بود: "+(e?.message||"خطای اندروید")));
      return true;
    }
    const speaker=q.match(/^(?:الی )?(?:بلندگو|اسپیکر)(?:ی تماس)? (رو )?(روشن کن|فعال کن|خاموش کن|غیرفعال کن)$/i);
    if(speaker){
      if(!p||typeof p.setCallSpeakerphone!=="function"){speak("کنترل مستقیم بلندگوی تماس در این نسخه در دسترس نیست.");return true;}
      const enabled=/روشن|فعال/.test(speaker[2]);
      execute(p.setCallSpeakerphone({enabled}),enabled?"بلندگوی تماس فعال شد.":"بلندگوی تماس غیرفعال شد.");
      return true;
    }
    if(/^(?:الی )?(?:گوشی رو سایلنت کن|گوشی را سایلنت کن|حالت سکوت|گوشی رو بی صدا کن|زنگ گوشی رو قطع کن)$/i.test(q)){
      if(!p||typeof p.setRingerMode!=="function"){speak("تغییر حالت زنگ در این نسخه در دسترس نیست.");return true;}
      execute(p.setRingerMode({mode:"silent"}),"درخواست حالت سکوت انجام شد؛ اگر تنظیم مجوز باز شد، دسترسی مزاحم نشوید را تأیید کن.");
      return true;
    }
    if(/^(?:الی )?(?:حالت عادی|سایلنت رو خاموش کن|گوشی رو از سکوت دربیار|زنگ گوشی رو روشن کن)$/i.test(q)){
      if(!p||typeof p.setRingerMode!=="function"){speak("تغییر حالت زنگ در این نسخه در دسترس نیست.");return true;}
      execute(p.setRingerMode({mode:"normal"}),"حالت زنگ عادی فعال شد.");
      return true;
    }
    if(/^(?:الی )?(?:فقط لرزش|حالت لرزش|گوشی رو روی ویبره بذار)$/i.test(q)){
      if(!p||typeof p.setRingerMode!=="function"){speak("تغییر حالت زنگ در این نسخه در دسترس نیست.");return true;}
      execute(p.setRingerMode({mode:"vibrate"}),"حالت لرزش فعال شد.");
      return true;
    }
    const volume=q.match(/^(?:الی )?(?:صدا رو |صدای گوشی رو )?(زیاد کن|بیشتر کن|کم کن|پایین بیار|قطع کن|بی صدا کن|وصل کن|از بی صدایی دربیار)$/i);
    if(volume){
      if(!p||typeof p.adjustVolume!=="function"){speak("کنترل صدا در این نسخه در دسترس نیست.");return true;}
      const v=volume[1],direction=/زیاد|بیشتر/.test(v)?"up":/قطع|بی صدا/.test(v)?"mute":/وصل|در بی صدایی/.test(v)?"unmute":"down";
      execute(p.adjustVolume({direction}),"درخواست تنظیم صدای گوشی اجرا شد.");
      return true;
    }
    const brightness=q.match(/^(?:الی )?(?:روشنایی|نور صفحه)(?: رو)? (?:روی )?(\d{1,3}) ?(?:درصد)? (?:تنظیم کن|بذار|قرار بده)$/i);
    if(brightness){
      if(!p||typeof p.setBrightness!=="function"){speak("تنظیم روشنایی در این نسخه در دسترس نیست.");return true;}
      const percent=Math.max(1,Math.min(100,Number(brightness[1])));
      execute(p.setBrightness({percent}),"روشنایی روی "+percent+" درصد تنظیم شد یا صفحه مجوز آن باز شد.");
      return true;
    }
    const media=q.match(/^(?:الی )?(?:موسیقی|آهنگ|پخش)(?: رو)? (پخش کن|متوقف کن|مکث کن|بعدی|قبلی)$/i);
    if(media){
      if(!p||typeof p.media!=="function"){speak("کنترل رسانه در این نسخه در دسترس نیست.");return true;}
      const action=/بعدی/.test(media[1])?"next":/قبلی/.test(media[1])?"previous":/متوقف|مکث/.test(media[1])?"pause":"play";
      execute(p.media({action}),"فرمان رسانه ارسال شد.");
      return true;
    }
    if(/^(?:الی )?(?:صفحه رو قفل کن|گوشی رو قفل کن|قفل صفحه)$/i.test(q)){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("قفل‌کردن صفحه به دسترس‌پذیری فعال نیاز دارد.");return true;}
      execute(p.accessibilityCommand({action:"lockScreen"}),"فرمان قفل صفحه ارسال شد.");
      return true;
    }
    if(/^(?:الی )?(?:از صفحه عکس بگیر|اسکرین شات بگیر|عکس از صفحه بگیر)$/i.test(q)){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("گرفتن تصویر صفحه به دسترس‌پذیری فعال نیاز دارد.");return true;}
      execute(p.accessibilityCommand({action:"screenshot"}),"درخواست تصویر صفحه ارسال شد.");
      return true;
    }
    // Natural app intents: accept the destination first or last, with or without
    // the words "برنامه/اپلیکیشن". Keep this intent ahead of generic screen actions.
    const outgoingSms=raw.match(/^(?:به شماره |برای شماره |شماره )?(\+?[0-9۰-۹٠-٩][0-9۰-۹٠-٩ ()-]{5,22}) (?:پیامک بفرست|پیامک بده|اس ام اس بفرست|sms بفرست)[:： ]+(.+)$/i);
    if(outgoingSms){
      const number=outgoingSms[1].replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ ()-]/g,"");
      const body=outgoingSms[2].trim();
      if(!p||typeof p.sendSms!=="function"){speak("ارسال مستقیم پیامک در این نسخه در دسترس نیست؛ می‌توانم صفحه پیامک را با متن آماده باز کنم.");return true;}
      if(typeof root.eliDeviceBrainConfirm!=="function"){speak("برای ارسال پیامک، تأیید صریح داخل برنامه لازم است.");return true;}
      root.eliDeviceBrainConfirm("تأیید ارسال پیامک به "+number+" با متن: "+body,()=>execute(p.sendSms({number,body}),"درخواست ارسال پیامک به اندروید تحویل شد؛ گزارش تحویل اپراتور هنوز دریافت نشده است."));
      return true;
    }
    const outgoingCall=q.match(/^(?:به شماره |با شماره |شماره )?(\+?[0-9۰-۹٠-٩][0-9۰-۹٠-٩ ()-]{5,22}) (?:زنگ بزن|تماس بگیر|تماس برقرار کن)$/i);
    if(outgoingCall){
      const number=outgoingCall[1].replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ ()-]/g,"");
      if(!p||typeof p.placeCall!=="function"){speak("تماس مستقیم در این نسخه در دسترس نیست؛ می‌توانم شماره را در شماره‌گیر باز کنم.");return true;}
      if(typeof root.eliDeviceBrainConfirm!=="function"){speak("برای تماس خروجی، تأیید صریح داخل برنامه لازم است.");return true;}
      root.eliDeviceBrainConfirm("تأیید تماس خروجی با شماره "+number,()=>execute(p.placeCall({number}),"درخواست تماس به اندروید ارسال شد."));
      return true;
    }
    if(/^(?:الی )?(?:تماس ورودی رو جواب بده|تماس رو جواب بده|به تماس پاسخ بده|پاسخ تماس رو بده|جواب تماس رو بده)$/i.test(q)){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("برای پاسخ تماس، دسترس‌پذیری ELI باید فعال باشد.");return true;}
      execute(p.accessibilityCommand({action:"answerCall"}),"دکمه پاسخ تماس انتخاب شد؛ وضعیت اتصال را از رابط گوشی بررسی می‌کنم.");
      return true;
    }
    if(/^(?:الی )?(?:تماس ورودی رو رد کن|تماس رو رد کن|تماس رو قطع کن|رد تماس)$/i.test(q)){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("برای رد تماس، دسترس‌پذیری ELI باید فعال باشد.");return true;}
      execute(p.accessibilityCommand({action:"rejectCall"}),"دکمه رد تماس انتخاب شد.");
      return true;
    }
    const agent=root.ELIScreenAgent;
    const trackScreen=(goal,tool,action)=>agent&&typeof agent.track==="function"?agent.track(goal,tool,action):action();
    if(/^(?:صفحه رو تصویری تحلیل کن|تصویر صفحه رو بررسی کن|صفحه فعلی رو ببین|با دوربین صفحه رو تحلیل کن)$/i.test(q)){
      if(typeof root.eliAnalyzeActiveScreen!=="function"){speak("تحلیل تصویری صفحه در این نسخه بارگذاری نشده است.");return true;}
      root.eliAnalyzeActiveScreen("صفحه فعال را تحلیل کن؛ نوع صفحه، فهرست‌ها، گفتگوها، کادرهای جست‌وجو و دکمه‌های قابل استفاده را شناسایی کن.").then(reply=>speak(reply||"تحلیل تصویر صفحه پاسخی نداشت.")).catch(e=>speak("تحلیل تصویری صفحه ناموفق بود: "+(e.message||"خطای تصویر")));
      return true;
    }
    const conversationIntent=q.match(/^(?:گفتگوی|چت|مکالمه)\s+(.{2,100}?)(?:\s+رو)?\s+(?:باز کن|پیدا کن|برو داخلش)$/i);
    if(conversationIntent){
      if(!agent||typeof agent.openConversation!=="function"){speak("تشخیص گفتگو در این نسخه در دسترس نیست.");return true;}
      trackScreen("بازکردن گفتگوی "+conversationIntent[1],"screen.openConversation",()=>agent.openConversation(conversationIntent[1])).then(result=>{
        if(result.needsClarification){
          const options=(result.candidates||[]).slice(0,4).map(x=>x.label).filter(Boolean);
          speak(options.length?"چند گفتگوی مشابه پیدا کردم: "+options.join("، ")+"؛ نام دقیق‌تر را بگو.":"گفتگوی موردنظر در عناصر قابل دسترس صفحه پیدا نشد.");
        }else speak(result.verified?"گفتگوی "+conversationIntent[1]+" باز شد و صفحه بررسی شد.":"گفتگو انتخاب شد، اما بازشدن آن هنوز از متن صفحه قابل تأیید نیست.");
      }).catch(e=>speak("بازکردن گفتگو ناموفق بود: "+(e.message||"خطای صفحه")));
      return true;
    }
    const searchIntent=q.match(/^(?:تو (?:این برنامه|برنامه|صفحه) )?(?:(?:اسم|نام)\s+(.{1,100}?)\s+رو\s+پیدا کن|(?:دنبال|جستجوی|جستجو کن|جستجو)\s+(.{1,100}?)(?: رو)?(?: پیدا کن| بگرد| جستجو کن)?)$/i);
    if(searchIntent){
      if(!agent||typeof agent.searchFor!=="function"){speak("جست‌وجوی هوشمند صفحه در این نسخه در دسترس نیست.");return true;}
      const term=(searchIntent[1]||searchIntent[2]||"").trim().replace(/\s+(?:رو|را)$/,"");
      trackScreen("جستجوی داخل برنامه: "+term,"screen.search",()=>agent.searchFor(term)).then(result=>speak(result.verified?"عبارت در کادر جست‌وجو وارد شد و در صفحه قابل مشاهده است.":"عبارت وارد کادر جست‌وجو شد؛ نتیجهٔ جست‌وجو هنوز قابل تأیید نیست.")).catch(e=>speak("جست‌وجوی داخل برنامه انجام نشد: "+(e.message||"خطای صفحه")));
      return true;
    }
    if(/^(?:پست بعدی|برو پست بعدی|بعدی رو بیار|مورد بعدی|برو مورد بعدی)$/i.test(q)){
      if(!agent||typeof agent.nextItem!=="function"){speak("پیمایش هوشمند محتوا در دسترس نیست.");return true;}
      trackScreen("رفتن به محتوای بعدی","screen.navigate.next",()=>agent.nextItem("next")).then(result=>speak(result.changed?"محتوای بعدی نمایش داده شد.":"حرکت انجام شد، اما تغییر محتوا از اطلاعات صفحه قابل تأیید نیست.")).catch(e=>speak("رفتن به مورد بعدی ناموفق بود: "+e.message));
      return true;
    }
    if(/^(?:پست قبلی|برو پست قبلی|مورد قبلی)$/i.test(q)){
      if(!agent||typeof agent.nextItem!=="function"){speak("پیمایش هوشمند محتوا در دسترس نیست.");return true;}
      trackScreen("رفتن به محتوای قبلی","screen.navigate.previous",()=>agent.nextItem("previous")).then(result=>speak(result.changed?"محتوای قبلی نمایش داده شد.":"حرکت انجام شد، اما تغییر محتوا قابل تأیید نیست.")).catch(e=>speak("رفتن به مورد قبلی ناموفق بود: "+e.message));
      return true;
    }
    const screenRead=/^(?:صفحه فعلی رو بخون|صفحه رو بخون|بگو تو کدوم صفحه ام|محتوای این صفحه رو بخون)$/i.test(q);
    if(screenRead){
      if(!agent){speak("عامل کنترل صفحه در این نسخه بارگذاری نشده است.");return true;}
      agent.inspect().then(screen=>speak("برنامه فعال: "+screen.packageName+". محتوای قابل مشاهده: "+(screen.text||"متن قابل خواندن نیست.")+". "+screen.elements.length+" عنصر صفحه شناسایی شد.")).catch(e=>speak(e.message||"خواندن صفحه ناموفق بود."));
      return true;
    }
    const tapIntent=q.match(/^(?:روی |رو |گزینه |دکمه )(.+?)(?: رو| را)? (?:بزن|انتخاب کن|باز کن|فعال کن)$/i);
    if(tapIntent){
      const target=tapIntent[1].trim().replace(/^(?:دکمه|گزینه)\s+/,"");
      const action=()=>agent?agent.tap(target).then(result=>speak("گزینه «"+target+"» انتخاب شد؛ صفحه دوباره بررسی شد.")):
        p&&typeof p.accessibilityCommand==="function"?execute(p.accessibilityCommand({action:"clickText",text:target}),"درخواست لمس گزینه «"+target+"» اجرا شد."):speak("کنترل صفحه در این نسخه در دسترس نیست.");
      if(/حذف|ارسال|پرداخت|خرید|انتشار|تماس|رمز|فعال کن|غیرفعال کن/i.test(target)&&typeof root.eliDeviceBrainConfirm==="function")root.eliDeviceBrainConfirm("تأیید حساس برای انتخاب گزینه "+target,action);
      else action();
      return true;
    }
    const typeIntent=raw.match(/^(?:داخل |توی |در )(.{1,100}?) بنویس(?:ه| )?[:： ]+(.+)$/i);
    if(typeIntent){
      if(!agent){speak("عامل کنترل عمومی صفحه در دسترس نیست.");return true;}
      const field=typeIntent[1].trim(),value=typeIntent[2].trim();
      if(typeof root.eliDeviceBrainConfirm!=="function"){speak("برای واردکردن اطلاعات، تأیید داخل برنامه لازم است.");return true;}
      root.eliDeviceBrainConfirm("تأیید نوشتن در فیلد "+field+": "+value,()=>agent.typeInto(field,value).then(()=>speak("متن در فیلد وارد شد؛ صفحه بررسی شد.")).catch(e=>speak("نوشتن انجام نشد: "+(e.message||"خطای صفحه"))));
      return true;
    }
    if(/^(?:صفحه رو |این صفحه رو )?(?:یکم )?(?:پایین|پایین ببر|ببر پایین|اسکرول پایین)$/i.test(q)){
      if(!agent){speak("عامل کنترل صفحه در دسترس نیست.");return true;}
      agent.scroll("down").then(()=>speak("صفحه پایین رفت.")).catch(e=>speak(e.message));return true;
    }
    if(/^(?:صفحه رو |این صفحه رو )?(?:بالا|ببر بالا|اسکرول بالا)$/i.test(q)){
      if(!agent){speak("عامل کنترل صفحه در دسترس نیست.");return true;}
      agent.scroll("up").then(()=>speak("صفحه بالا رفت.")).catch(e=>speak(e.message));return true;
    }
    const profile=q.match(/^(?:پروفایل|صفحه شخصی|حساب کاربری) (.+?)(?: رو| را)? (?:باز کن|برو|نشون بده)$/i);
    if(profile){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("برای بازکردن پروفایل، دسترس‌پذیری ELI باید در اندروید فعال باشد.");return true;}
      const target=profile[1].trim();
      execute(p.accessibilityCommand({action:"openProfile",text:target}),
        "درخواست بازکردن پروفایل «"+target+"» اجرا شد. اگر شخص در صفحه دیده نمی‌شود، ابتدا نتیجه جست‌وجوی او را باز کن.");
      return true;
    }
    const appPatterns=[
      /^(?:(?:الی )?(?:برو|برو به|برو تو|برو توی|برو داخل|وارد شو)\s+)(?:(?:داخل|توی|تو|به)\s+)?(?:(?:برنامه|اپلیکیشن)\s+)?(.{2,70})$/i,
      /^(?:(?:الی )?(?:برنامه|اپلیکیشن)\s+)?(.{2,70}?)(?: رو| را)?\s+(?:باز کن|بازش کن|اجرا کن|بیار بالا|برو داخلش|برو توش)$/i
    ];
    const appMatch=appPatterns.map(pattern=>q.match(pattern)).find(Boolean);
    if(appMatch){
      if(!p||typeof p.openApp!=="function"){speak("بازکردن مستقیم برنامه‌ها به نسخه اندروید ELI نیاز دارد.");return true;}
      const name=appMatch[appMatch.length-1].trim().replace(/^(?:برنامه|اپلیکیشن) /,"").replace(/(?: رو| را)$/,"").trim();
      const settingsIntent=name.match(/^(?:تنظیمات|تنظیمات گوشی|ستینگ|settings)(?:\s+(.+))?$/i);
      if(settingsIntent){
        if(typeof p.openSettings!=="function"){speak("تنظیمات سیستمی فقط از نسخه اندروید قابل بازکردن است.");return true;}
        const sectionName=(settingsIntent[1]||"").trim();
        const section=sectionName?SETTINGS[sectionName]:"general";
        if(!section){speak("بخش تنظیمات مشخص نیست؛ نام بخش را دقیق‌تر بگو.");return true;}
        execute(p.openSettings({section}),sectionName?"تنظیمات "+sectionName+" باز شد.":"تنظیمات گوشی باز شد.");
        return true;
      }
      Promise.resolve(p.openApp({name})).then(result=>{
        if(result?.opened===false) throw new Error(result.message||"اندروید برنامه را باز نکرد.");
        speak("برنامه "+(result?.appName||name)+" باز شد.");
      }).catch(e=>speak("برنامه باز نشد: "+(e?.message||"برنامه پیدا نشد یا قابل اجرا نیست.")));
      return true;
    }
    if(/^(?:الی )?(?:برو )?(?:به )?(?:تنظیمات|تنظیمات گوشی|ستینگ|settings)$/i.test(q)){
      if(!p||typeof p.openSettings!=="function"){speak("تنظیمات سیستمی فقط از نسخه اندروید قابل بازکردن است.");return true;}
      execute(p.openSettings({section:"general"}),"تنظیمات گوشی باز شد.");
      return true;
    }
    const naturalSettings=q.match(/^(?:الی )?(?:برو به |برو |باز کن )?تنظیمات\s+(.{2,45})$/i);
    if(naturalSettings){
      if(!p||typeof p.openSettings!=="function"){speak("تنظیمات سیستمی فقط از نسخه اندروید قابل بازکردن است.");return true;}
      const section=SETTINGS[naturalSettings[1].trim()];
      if(!section){speak("بخش تنظیمات مشخص نیست؛ نام بخش را دقیق‌تر بگو.");return true;}
      execute(p.openSettings({section}),"تنظیمات "+naturalSettings[1]+" باز شد.");
      return true;
    }
    const settingsMatch=q.match(/^(?:الی )?(?:برو به |باز کن )?(?:تنظیمات )?(.{2,45}?) تنظیمات(?: رو)? باز کن$/i);
    if(settingsMatch){
      if(!p||typeof p.openSettings!=="function"){speak("تنظیمات سیستمی فقط از نسخه اندروید قابل بازکردن است.");return true;}
      const section=SETTINGS[settingsMatch[1].trim()];
      if(!section){speak("بخش تنظیمات مشخص نیست؛ نام بخش را دقیق‌تر بگو.");return true;}
      Promise.resolve(p.openSettings({section})).then(()=>speak("تنظیمات "+settingsMatch[1]+" باز شد."))
        .catch(e=>speak("بازکردن تنظیمات ناموفق بود: "+(e?.message||"خطای اندروید")));
      return true;
    }
    const tap=q.match(/^(?:روی (?:متن |دکمه )?|دکمه |متن )(.{1,100}?) (?:بزن|کلیک کن|انتخاب کن)$/i);
    if(tap){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("برای لمس عناصر برنامه‌ها، سرویس دسترس‌پذیری ELI باید در اندروید فعال باشد.");return true;}
      const target=tap[1].trim();
      const sensitive=/(حذف|پاک ?کن|ارسال|پرداخت|خرید|تماس|انتشار|فرمت|بازنشانی|مسدود|لغو اشتراک|خروج از حساب|delete|send|pay|purchase|call|post|format|reset|block)/i.test(target);
      const action=()=>p.accessibilityCommand({action:"clickText",text:target});
      if(sensitive && typeof root.eliDeviceBrainConfirm==="function"){
        root.eliDeviceBrainConfirm("لمس گزینه حساس «"+target+"»",action);
        speak("این گزینه می‌تواند عملیات حساس انجام دهد. برای ادامه تأیید لازم است.");
      }else execute(action(),"روی گزینه «"+target+"» لمس شد.");
      return true;
    }
    const type=q.match(/^(?:داخل |در )(.{1,80}?) (?:بنویس|وارد کن) (.+)$/i);
    if(type){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("برای نوشتن در برنامه‌ها، دسترس‌پذیری ELI باید فعال باشد.");return true;}
      execute(p.accessibilityCommand({action:"setText",text:type[1].trim(),value:type[2].trim()}),"متن به فیلد انتخاب‌شده ارسال شد.");
      return true;
    }
    const gestures=[
      [/^(?:الی )?(?:برگرد|بازگشت|صفحه قبل|برگرد صفحه قبل|به صفحه قبل برگرد|صفحه قبلی)$/i,"back","به صفحه قبل برگشتم."],
      [/^(?:الی )?(?:برو خانه|صفحه اصلی گوشی|خانه گوشی)$/i,"home","به صفحه اصلی گوشی برگشتم."],
      [/^(?:الی )?(?:برنامه های اخیر|اپ های باز|برنامه های باز)$/i,"recents","نمای برنامه‌های اخیر باز شد."],
      [/^(?:الی )?(?:اعلان ها|پنل اعلان ها)(?: رو)? باز کن$/i,"notifications","پنل اعلان‌ها باز شد."],
      [/^(?:الی )?(?:تنظیمات سریع|پنل سریع)(?: رو)? باز کن$/i,"quickSettings","تنظیمات سریع باز شد."],
      [/^(?:الی )?(?:صفحه رو )?(?:پایین ببر|اسکرول پایین|برو پایین)$/i,"scrollDown","صفحه به پایین پیمایش شد."],
      [/^(?:الی )?(?:صفحه رو )?(?:بالا ببر|اسکرول بالا|برو بالا)$/i,"scrollUp","صفحه به بالا پیمایش شد."],
      [/^(?:الی )?(?:به بالا بکش|صفحه رو به بالا بکش)$/i,"swipeUp","حرکت به بالا انجام شد."],
      [/^(?:الی )?(?:به پایین بکش|صفحه رو به پایین بکش)$/i,"swipeDown","حرکت به پایین انجام شد."]
    ];
    const gesture=gestures.find(([pattern])=>pattern.test(q));
    if(gesture){
      if(!p||typeof p.accessibilityCommand!=="function"){speak("این کنترل به سرویس دسترس‌پذیری ELI در اندروید نیاز دارد.");return true;}
      execute(p.accessibilityCommand({action:gesture[1]}),gesture[2]);
      return true;
    }
    const appInfo=q.match(/^(?:الی )?(?:اطلاعات برنامه|جزئیات برنامه) (.+?) رو باز کن$/i);
    if(appInfo){
      if(!p||typeof p.openAppDetails!=="function"){speak("بازکردن جزئیات برنامه به نسخه اندروید ELI نیاز دارد.");return true;}
      const apps=typeof p.listLaunchableApps==="function"?p.listLaunchableApps():Promise.resolve({apps:[]});
      Promise.resolve(apps).then(result=>{
        const target=normal(appInfo[1]);
        const matches=(result?.apps||[]).filter(app=>normal(app.name)===target);
        if(matches.length!==1) throw new Error(matches.length?"چند برنامه با این نام پیدا شد؛ نام دقیق‌تر را بگو.":"برنامه‌ای با این نام پیدا نشد.");
        return p.openAppDetails({packageName:matches[0].packageName});
      }).then(()=>speak("جزئیات برنامه باز شد.")).catch(error=>speak("بازکردن جزئیات برنامه ناموفق بود: "+(error?.message||"خطای اندروید")));
      return true;
    }
    if(/^(?:الی )?(?:صفحه فعلی رو بخون|ببین الان تو کدوم صفحه ام|محتوای صفحه رو بررسی کن)$/i.test(q)){
      if(!p||typeof p.getActiveScreen!=="function"){speak("خواندن صفحه به سرویس دسترس‌پذیری نسخه اندروید نیاز دارد.");return true;}
      Promise.resolve(p.getActiveScreen()).then(screen=>
        speak(screen?.text?"متن قابل مشاهده صفحه: "+String(screen.text).slice(0,1600):"متن قابل خواندن در صفحه فعلی پیدا نشد.")
      ).catch(e=>speak("خواندن صفحه ممکن نشد: "+(e?.message||"سرویس دسترس‌پذیری فعال نیست.")));
      return true;
    }
    return false;
  }
  root.ELIDeviceBrain=Object.freeze({version:"1.1.0",snapshot,inspect,discover,capabilityInventory,handle});
})(window);
