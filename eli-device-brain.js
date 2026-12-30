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
    .replace(/[\u200c\u200f]/g," ").replace(/[؟?!.،,؛;]+$/g,"").replace(/\s+/g," ").trim().toLowerCase();
  const METHODS=[
    "openApp","listLaunchableApps","openSettings","openAppDetails","getDeviceStatus",
    "getActiveScreen","accessibilityCommand","requestRuntimePermission",
    "openAccessibilitySettings","openNotificationSettings","openNotificationAccessSettings",
    "getRecentNotifications","adjustVolume","setBrightness","media","openFilePicker",
    "openSelectedFile","pickContact","dialNumber","composeSms","createContact",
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
  async function inspect(){
    const p=plugin();
    if(!p) throw new Error("کنترل کامل دستگاه فقط در نسخه اندروید ELI قابل بررسی است؛ سایت به‌تنهایی دسترسی سیستمی ندارد.");
    const result={capabilities:snapshot(),device:null,apps:[],activeScreen:null};
    const tasks=[
      typeof p.getDeviceStatus==="function"?p.getDeviceStatus():Promise.resolve(null),
      typeof p.listLaunchableApps==="function"?p.listLaunchableApps():Promise.resolve({apps:[]}),
      typeof p.getActiveScreen==="function"?p.getActiveScreen().catch(()=>null):Promise.resolve(null)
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
  async function handle(input){
    const q=normal(input),p=plugin();
    if(!q) return false;
    const inspectIntent=/^(?:گزارش کامل گوشی|گزارش قابلیت های گوشی|قابلیت های گوشی رو بررسی کن|الی همه قابلیت های گوشی رو بررسی کن|خودت رو بررسی کن)$/i.test(q);
    if(inspectIntent){
      if(!p){speak("این بررسی کامل به نسخه اندروید ELI نیاز دارد؛ سایت به سخت‌افزار و تنظیمات سیستمی دسترسی ندارد.");return true;}
      try{
        const data=await inspect(),d=data.device||{};
        const count=data.apps.length;
        const ready=Object.entries(d).filter(([k,v])=>v===true).map(([k])=>k);
        const summary="بررسی اولیه گوشی انجام شد. "+count+" برنامه قابل اجرا شناسایی شد. "+
          "باتری "+(d.batteryPercent>=0?d.batteryPercent+" درصد":"نامشخص")+
          "؛ دسترس‌پذیری "+(d.accessibilityEnabled?"فعال":"غیرفعال")+
          "؛ مجوز مکان "+(d.locationPermission?"مجاز":"نیازمند اجازه")+
          "؛ میکروفون "+(d.microphonePermission?"مجاز":"نیازمند اجازه")+
          "؛ دوربین "+(d.cameraPermission?"مجاز":"نیازمند اجازه")+
          "؛ وای‌فای "+(d.wifiState===3?"روشن":d.wifiState===1?"خاموش":"نامشخص")+
          ". این گزارش فقط دسترسی‌های قابل مشاهده را نشان می‌دهد؛ مجوزهای جدید باید از خود اندروید صادر شوند.";
        speak(summary);
      }catch(e){speak("بررسی کامل انجام نشد: "+(e?.message||"خطای ناشناخته"));}
      return true;
    }
    const appMatch=q.match(/^(?:(?:الی )?(?:برنامه|اپلیکیشن) )?(.{2,70}?)(?: رو| را)? (?:باز کن|اجرا کن|برو داخلش|برو توش)$/i);
    if(appMatch){
      if(!p||typeof p.openApp!=="function"){speak("بازکردن مستقیم برنامه‌ها به نسخه اندروید ELI نیاز دارد.");return true;}
      const name=appMatch[1].trim().replace(/^(?:برنامه|اپلیکیشن) /,"");
      try{
        const result=await p.openApp({name});
        if(result?.opened===false) throw new Error(result.message||"اندروید برنامه را باز نکرد.");
        speak("درخواست بازکردن "+(result?.appName||name)+" به اندروید تحویل شد.");
      }catch(e){speak("برنامه باز نشد: "+(e?.message||"برنامه پیدا نشد یا قابل اجرا نیست."));}
      return true;
    }
    const settingsMatch=q.match(/^(?:الی )?(?:برو به |باز کن )?(?:تنظیمات )?(.{2,45}?) تنظیمات(?: رو)? باز کن$/i);
    if(settingsMatch){
      if(!p||typeof p.openSettings!=="function"){speak("تنظیمات سیستمی فقط از نسخه اندروید قابل بازکردن است.");return true;}
      const section=SETTINGS[settingsMatch[1].trim()];
      if(!section){speak("بخش تنظیمات مشخص نیست؛ نام بخش را دقیق‌تر بگو.");return true;}
      try{await p.openSettings({section});speak("تنظیمات "+settingsMatch[1]+" باز شد.");}
      catch(e){speak("بازکردن تنظیمات ناموفق بود: "+(e?.message||"خطای اندروید"));}
      return true;
    }
    if(/^(?:الی )?(?:صفحه فعلی رو بخون|ببین الان تو کدوم صفحه ام|محتوای صفحه رو بررسی کن)$/i.test(q)){
      if(!p||typeof p.getActiveScreen!=="function"){speak("خواندن صفحه به سرویس دسترس‌پذیری نسخه اندروید نیاز دارد.");return true;}
      try{
        const screen=await p.getActiveScreen();
        speak(screen?.text?"متن قابل مشاهده صفحه: "+String(screen.text).slice(0,1600):"متن قابل خواندن در صفحه فعلی پیدا نشد.");
      }catch(e){speak("خواندن صفحه ممکن نشد: "+(e?.message||"سرویس دسترس‌پذیری فعال نیست."));}
      return true;
    }
    return false;
  }
  root.ELIDeviceBrain=Object.freeze({version:"1.0.0",snapshot,inspect,handle});
})(window);
