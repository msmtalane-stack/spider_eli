/* ELI Dynamic Screen Agent v1.0
 * Reads the active Android accessibility surface and executes bounded, serial UI plans.
 * Plans are data, not code. Risky steps pause for a spoken owner decision through the app bridge.
 */
(function(root){
  "use strict";
  if(root.ELIScreenAgent)return;
  const MAX_STEPS=20,MAX_TEXT=7000;
  const clean=(v,n=240)=>String(v==null?"":v).replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const norm=v=>clean(v,500).replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200f]/g,"").toLocaleLowerCase("fa");
  const risky=/حذف|پاک(?:سازی|کردن)?|پنهان|مخفی|هیدن|برگردون|برگردان|آشکار|restore|unhide|hide|show|ارسال|انتشار|پرداخت|خرید|ثبت نهایی|لغو اشتراک|تغییر رمز|رمز عبور|تماس بگیر|فعال(?:سازی)?|غیرفعال(?:سازی)?|خاموش|روشن|قفل|اسکرین ?شات|مجوز|دسترسی|تغییر تنظیم|delete|send|publish|pay|purchase|unsubscribe|password|enable|disable|permission|settings change|lock screen|screenshot/i;
  function plugin(){
    const p=root.Capacitor&&root.Capacitor.Plugins&&root.Capacitor.Plugins.EliDeviceControl;
    if(!p)throw new Error("کنترل دسترس‌پذیری اندروید در این نسخه در دسترس نیست.");
    return p;
  }
  async function inspect(){
    const p=plugin();
    if(typeof p.getActiveScreen!=="function")throw new Error("خواندن صفحه فعال پشتیبانی نمی‌شود.");
    const raw=await p.getActiveScreen();
    const text=clean(raw&&raw.text,MAX_TEXT);
    const packageName=clean(raw&&raw.packageName,180);
    if(!packageName)throw new Error("برنامه فعال یا سرویس دسترس‌پذیری قابل شناسایی نیست.");
    return Object.freeze({packageName,text,observedAt:Date.now()});
  }
  function validatePlan(plan){
    if(!plan||typeof plan!=="object")throw new Error("طرح اجرایی معتبر نیست.");
    const objective=clean(plan.objective,500);
    if(!objective||!Array.isArray(plan.steps)||!plan.steps.length||plan.steps.length>MAX_STEPS)throw new Error("طرح باید هدف و بین ۱ تا ۲۰ گام داشته باشد.");
    const steps=plan.steps.map((s,i)=>{
      if(!s||typeof s!=="object")throw new Error("گام "+(i+1)+" معتبر نیست.");
      const action=clean(s.action,30),target=clean(s.target,180),value=clean(s.value,1000),appName=clean(s.appName,180),section=clean(s.section,30);
      if(!["tap","type","scrollDown","scrollUp","swipeUp","swipeDown","swipeLeft","swipeRight","back","home","recents","notifications","quickSettings","openApp","openSettings","lockScreen","screenshot"].includes(action))throw new Error("عملیات گام "+(i+1)+" مجاز نیست.");
      if((action==="tap"||action==="type")&&!target)throw new Error("هدف گام "+(i+1)+" مشخص نیست.");
      if(action==="openApp"&&!appName)throw new Error("نام برنامه در گام "+(i+1)+" مشخص نیست.");
      if((action==="openApp"||action==="openSettings")&&s.allowAppChange!==true)throw new Error("تغییر برنامه یا ورود به تنظیمات باید در طرح به‌صورت صریح مجاز شده باشد؛ گام "+(i+1)+" اجرا نشد.");
      if(action==="openSettings"&&!["general","display","sound","wifi","bluetooth","apps","location","battery"].includes(section||"general"))throw new Error("بخش تنظیمات در گام "+(i+1)+" مجاز نیست.");
      if(s.allowAppChange===true&&action!=="openApp"&&action!=="openSettings")throw new Error("تغییر برنامه فقط برای بازکردن برنامه یا تنظیمات مجاز است.");
      return {action,target,value,appName,section,verifyContains:clean(s.verifyContains,180),title:clean(s.title||action,180),allowAppChange:s.allowAppChange===true};
    });
    return Object.freeze({objective,steps});
  }
  async function run(plan){
    const checked=validatePlan(plan),p=plugin(),history=[];
    let current=await inspect();
    for(let i=0;i<checked.steps.length;i++){
      const step=checked.steps[i];
      if(step.action==="tap"&&!current.text.includes(step.target))throw new Error("هدف «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      if(step.action==="type"&&!current.text.includes(step.target))throw new Error("فیلد «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      const isRisky=risky.test(step.action+" "+step.title+" "+step.target+" "+step.value);
      const execute=async()=>{
        let result;
        if(step.action==="tap")result=await p.accessibilityCommand({action:"clickText",text:step.target});
        else if(step.action==="type")result=await p.accessibilityCommand({action:"setText",text:step.target,value:step.value});
        else if(step.action==="openApp")result=await p.openApp({name:step.appName});
        else if(step.action==="openSettings")result=await p.openSettings({section:step.section||"general"});
        else result=await p.accessibilityCommand({action:step.action});
        if(!result||(result.success!==true&&result.opened!==true))throw new Error("اندروید اجرای گام «"+step.title+"» را تأیید نکرد.");
        await new Promise(resolve=>setTimeout(resolve,450));
        const after=await inspect();
        const mayChangePackage=step.allowAppChange||["home","recents","notifications","quickSettings","lockScreen"].includes(step.action);
        if(after.packageName!==current.packageName&&!mayChangePackage)throw new Error("برنامه فعال تغییر کرد، اما برای این گام مجوز تغییر برنامه داده نشده بود؛ ادامه مأموریت متوقف شد.");
        if(step.verifyContains&&!norm(after.text).includes(norm(step.verifyContains)))throw new Error("نشانه تأیید مورد انتظار پس از گام «"+step.title+"» پیدا نشد.");
        let verification="command_acknowledged";
        if(step.verifyContains)verification="expected_text_observed";
        else if(step.action==="type"&&step.value&&norm(after.text).includes(norm(step.value)))verification="entered_text_observed";
        else if(after.packageName!==current.packageName||norm(after.text)!==norm(current.text))verification="screen_changed";
        current=after;
        history.push({step:i+1,title:step.title,success:true,verification,packageName:after.packageName});
      };
      if(isRisky){
        if(typeof root.eliScreenAgentConfirm!=="function")throw new Error("درگاه تأیید صوتی در دسترس نیست؛ عملیات حساس اجرا نشد.");
        await root.eliScreenAgentConfirm("گام "+(i+1)+" از "+checked.steps.length+": "+step.title,execute);
      }else await execute();
    }
    return Object.freeze({success:true,objective:checked.objective,completedSteps:history.length,history,finalScreen:current});
  }
  root.ELIScreenAgent=Object.freeze({version:"1.0.0",inspect,validatePlan,run});
})(window);
