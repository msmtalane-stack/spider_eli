/* ELI Dynamic Screen Agent v1.0
 * Reads the active Android accessibility surface and executes bounded, serial UI plans.
 * Plans are data, not code. Risky steps pause for a spoken owner decision through the app bridge.
 */
(function(root){
  "use strict";
  if(root.ELIScreenAgent)return;
  const MAX_STEPS=20,MAX_TEXT=7000;
  const clean=(v,n=240)=>String(v==null?"":v).replace(/[\\u0000-\\u001f]/g," ").replace(/\\s+/g," ").trim().slice(0,n);
  const norm=v=>clean(v,500).replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\\u200c\\u200f]/g,"").toLocaleLowerCase("fa");
  const risky=/حذف|پاک(?:سازی|کردن)?|ارسال|انتشار|پرداخت|خرید|ثبت نهایی|لغو اشتراک|تغییر رمز|رمز عبور|تماس بگیر|delete|send|publish|pay|purchase|unsubscribe|password/i;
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
    if(!text)throw new Error("صفحه فعال خالی است یا مجوز دسترس‌پذیری فعال نیست.");
    return Object.freeze({packageName:clean(raw.packageName,180),text,observedAt:Date.now()});
  }
  function validatePlan(plan){
    if(!plan||typeof plan!=="object")throw new Error("طرح اجرایی معتبر نیست.");
    const objective=clean(plan.objective,500);
    if(!objective||!Array.isArray(plan.steps)||!plan.steps.length||plan.steps.length>MAX_STEPS)throw new Error("طرح باید هدف و بین ۱ تا ۲۰ گام داشته باشد.");
    const steps=plan.steps.map((s,i)=>{
      if(!s||typeof s!=="object")throw new Error("گام "+(i+1)+" معتبر نیست.");
      const action=clean(s.action,30),target=clean(s.target,180),value=clean(s.value,1000);
      if(!["tap","type","scrollDown","scrollUp","back","home"].includes(action))throw new Error("عملیات گام "+(i+1)+" مجاز نیست.");
      if((action==="tap"||action==="type")&&!target)throw new Error("هدف گام "+(i+1)+" مشخص نیست.");
      return {action,target,value,verifyContains:clean(s.verifyContains,180),title:clean(s.title||action,180)};
    });
    return Object.freeze({objective,steps});
  }
  async function run(plan){
    const checked=validatePlan(plan),p=plugin(),history=[];
    let initial=await inspect(),current=initial;
    for(let i=0;i<checked.steps.length;i++){
      const step=checked.steps[i];
      if(current.packageName!==initial.packageName)throw new Error("برنامه فعال در میانه مأموریت تغییر کرد؛ برای جلوگیری از اقدام در برنامه اشتباه، اجرا متوقف شد.");
      if(step.action==="tap"&&!current.text.includes(step.target))throw new Error("هدف «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      if(step.action==="type"&&!current.text.includes(step.target))throw new Error("فیلد «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      const isRisky=risky.test(step.title+" "+step.target+" "+step.value);
      const execute=async()=>{
        let result;
        if(step.action==="tap")result=await p.accessibilityCommand({action:"clickText",text:step.target});
        else if(step.action==="type")result=await p.accessibilityCommand({action:"setText",text:step.target,value:step.value});
        else result=await p.accessibilityCommand({action:step.action});
        if(!result||result.success!==true)throw new Error("اندروید اجرای گام «"+step.title+"» را تأیید نکرد.");
        await new Promise(resolve=>setTimeout(resolve,450));
        const after=await inspect();
        if(after.packageName!==initial.packageName)throw new Error("برنامه فعال تغییر کرد؛ ادامه مأموریت متوقف شد.");
        if(step.verifyContains&&!norm(after.text).includes(norm(step.verifyContains)))throw new Error("نشانه تأیید مورد انتظار پس از گام «"+step.title+"» پیدا نشد.");
        current=after;
        history.push({step:i+1,title:step.title,success:true,packageName:after.packageName});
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
