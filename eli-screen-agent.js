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
  const risky=/حذف|پاک(?:سازی|کردن)?|پنهان|مخفی|هیدن|برگردون|برگردان|آشکار|restore|unhide|hide|show|ارسال|انتشار|پرداخت|خرید|ثبت نهایی|لغو اشتراک|تغییر رمز|رمز عبور|تماس بگیر|حالت پرواز|هواپیما|داده همراه|خاموش|روشن|حالت پرواز|هواپیما|داده همراه|مجوز|دسترسی|تغییر تنظیم|setChecked|delete|send|publish|pay|purchase|unsubscribe|password|enable|disable|permission|settings change|lock screen|screenshot/i;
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
    const elements=Array.isArray(raw&&raw.elements)?raw.elements.slice(0,180).map((item,index)=>({
      index,path:clean(item.path,120),text:clean(item.text,240),description:clean(item.description,240),hintText:clean(item.hintText,240),viewId:clean(item.viewId,240),
      className:clean(item.className,160),clickable:item.clickable===true,editable:item.editable===true,
      checkable:item.checkable===true,checked:item.checked===true,scrollable:item.scrollable===true,rangeMin:Number(item.rangeMin),rangeMax:Number(item.rangeMax),rangeCurrent:Number(item.rangeCurrent),
      enabled:item.enabled!==false,left:Number(item.left)||0,top:Number(item.top)||0,right:Number(item.right)||0,bottom:Number(item.bottom)||0
    })):[];
    return Object.freeze({packageName,text,elements,observedAt:Date.now()});
  }
  function validatePlan(plan){
    if(!plan||typeof plan!=="object")throw new Error("طرح اجرایی معتبر نیست.");
    const objective=clean(plan.objective,500);
    if(!objective||!Array.isArray(plan.steps)||!plan.steps.length||plan.steps.length>MAX_STEPS)throw new Error("طرح باید هدف و بین ۱ تا ۲۰ گام داشته باشد.");
    const steps=plan.steps.map((s,i)=>{
      if(!s||typeof s!=="object")throw new Error("گام "+(i+1)+" معتبر نیست.");
      const action=clean(s.action,30),target=clean(s.target,180),value=clean(s.value,1000),appName=clean(s.appName,180),section=clean(s.section,30);
      if(!["tap","type","setChecked","setProgress","scrollDown","scrollUp","swipeUp","swipeDown","swipeLeft","swipeRight","back","home","recents","notifications","quickSettings","openApp","openSettings","lockScreen","screenshot"].includes(action))throw new Error("عملیات گام "+(i+1)+" مجاز نیست.");
      if((action==="tap"||action==="type"||action==="setChecked"||action==="setProgress")&&!target)throw new Error("هدف گام "+(i+1)+" مشخص نیست.");
      if(action==="setChecked"&&typeof s.checked!=="boolean")throw new Error("وضعیت روشن/خاموش در گام "+(i+1)+" مشخص نیست.");
      if(action==="setProgress"&&(!Number.isFinite(Number(s.progress))||Number(s.progress)<0||Number(s.progress)>100))throw new Error("مقدار نوار تنظیم باید بین صفر تا صد باشد.");
      if(action==="openApp"&&!appName)throw new Error("نام برنامه در گام "+(i+1)+" مشخص نیست.");
      if(action==="openSettings"&&!["general","display","sound","wifi","bluetooth","apps","location","battery"].includes(section||"general"))throw new Error("بخش تنظیمات در گام "+(i+1)+" مجاز نیست.");
      if(s.allowAppChange===true&&action!=="openApp"&&action!=="openSettings")throw new Error("تغییر برنامه فقط برای بازکردن برنامه یا تنظیمات مجاز است.");
      return {action,target,value,appName,section,verifyContains:clean(s.verifyContains,180),title:clean(s.title||action,180),checked:s.checked,progress:Number(s.progress),allowAppChange:s.allowAppChange===true};
    });
    return Object.freeze({objective,steps});
  }
  async function track(goal,tool,action){
    try{
      const result=await action();
      const verified=result&&result.verified===false||result&&result.needsClarification===true||result&&result.changed===false||result&&result.success===false;
      try{root.ELILearningEngine?.recordAttempt?.({goal:clean(goal,120),tool:clean(tool,120),success:!verified,reason:verified?"نتیجه از صفحه به‌طور کافی تأیید نشد.":"",evidence:verified?"":"نتیجه قابل مشاهده و تأیید شد.",source:"screen-agent",context:{platform:"android",network:root.navigator&&root.navigator.onLine===false?"offline":"online",appState:root.document&&root.document.visibilityState==="hidden"?"background":"foreground"}});}catch(_){}
      return result;
    }catch(error){
      try{root.ELILearningEngine?.recordAttempt?.({goal:clean(goal,120),tool:clean(tool,120),success:false,reason:clean(error&&error.message,240),source:"screen-agent",context:{platform:"android",network:root.navigator&&root.navigator.onLine===false?"offline":"online",appState:root.document&&root.document.visibilityState==="hidden"?"background":"foreground"}});}catch(_){}
      throw error;
    }
  }
  function findElement(screen,label,kind){
    const wanted=norm(label);
    if(!wanted)throw new Error("نام گزینه مشخص نیست.");
    const pool=screen.elements.filter(item=>item.enabled&&(kind==="editable"?item.editable:kind==="clickable"?item.clickable:kind==="checkable"?item.checkable:kind==="range"?Number.isFinite(item.rangeMin)&&Number.isFinite(item.rangeMax):true));
    const exact=pool.filter(item=>norm(item.text)===wanted||norm(item.description)===wanted);
    if(exact.length===1)return exact[0];
    if(exact.length>1)throw new Error("چند گزینه با همین نام وجود دارد؛ جزئیات بیشتری بده.");
    const partial=pool.filter(item=>norm(item.text).includes(wanted)||norm(item.description).includes(wanted));
    if(partial.length===1)return partial[0];
    if(partial.length>1)throw new Error("چند گزینه مشابه پیدا شد؛ نام دقیق‌تر یا موقعیت گزینه را بگو.");
    throw new Error("گزینه «"+label+"» در صفحه فعلی پیدا نشد؛ صفحه را بخوان یا پیمایش کن.");
  }
  function findSemanticElement(screen,role){
    const rules={
      search:/search|جستجو|جستجوگر|یافتن|پیدا کن|کادر جستجو|نوار جستجو/i,
      message:/message|پیام|نوشتن پیام|متن پیام|type a message/i,
      list:/recycler|listview|list|فهرست|لیست|گفتگو|مخاطب|نتیجه|feed/i
    };
    const re=rules[role]; if(!re)throw new Error("نقش عنصر ناشناخته است.");
    const candidates=screen.elements.filter(item=>item.enabled&&(role==="search"?item.editable:true)&&
      re.test([item.text,item.description,item.hintText,item.viewId,item.className].join(" ")));
    if(candidates.length===1)return candidates[0];
    if(candidates.length>1){
      const editable=candidates.filter(x=>x.editable);
      if(role==="search"&&editable.length===1)return editable[0];
      throw new Error("چند عنصر محتمل برای این کار وجود دارد؛ صفحه مبهم است و اقدامی انجام نشد.");
    }
    if(role==="search"){
      const editable=screen.elements.filter(item=>item.enabled&&item.editable);
      if(editable.length===1)return editable[0];
      if(editable.length>1)throw new Error("چند کادر قابل نوشتن وجود دارد؛ کادر جست‌وجو را نمی‌توان با اطمینان تشخیص داد.");
    }
    throw new Error("عنصر مناسب برای "+role+" در صفحه قابل دسترس نیست.");
  }
  function rankTargets(screen,query,role){
    const wanted=norm(query);if(!wanted)throw new Error("هدف گفتگو یا عنصر مشخص نیست.");
    const words=Array.from(wanted.split(/\s+/).filter(x=>x.length>1));
    const pool=screen.elements.filter(item=>item.enabled&&item.clickable&&
      (role!=="conversation"||item.text||item.description));
    const ranked=pool.map(item=>{
      const descendants=screen.elements.filter(child=>child.path&&item.path&&child.path.startsWith(item.path+"."));
      const parts=[item.text,item.description,item.hintText,item.viewId,...descendants.flatMap(child=>[child.text,child.description])].filter(Boolean);
      const label=norm(parts.join(" "));
      const hits=words.filter(word=>label.includes(word)).length;
      const exact=label===wanted?1:0;
      const score=exact?1:hits/Math.max(1,words.length);
      return {path:item.path,label:parts.join(" · ").slice(0,180)||item.className,
        score,bounds:{left:item.left,top:item.top,right:item.right,bottom:item.bottom},
        evidence:{text:!!item.text||descendants.some(x=>!!x.text),description:!!item.description||descendants.some(x=>!!x.description),resourceId:!!item.viewId}};
    }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
    if(!ranked.length)return {selected:null,candidates:[],needsClarification:true,reason:"no_match"};
    const best=ranked[0],ties=ranked.filter(x=>x.score===best.score);
    if(best.score<0.5||ties.length>1)return {selected:null,candidates:ranked.slice(0,6),needsClarification:true,reason:ties.length>1?"ambiguous":"weak_match"};
    return {selected:best,candidates:ranked.slice(0,6),needsClarification:false,reason:"unique_match"};
  }
  async function findConversation(query){
    const screen=await inspect(),ranked=rankTargets(screen,query,"conversation");
    if(!ranked.needsClarification)return {...ranked,packageName:screen.packageName,screenText:screen.text,source:"accessibility"};
    if(typeof root.eliFindConversationVisually!=="function")return {...ranked,packageName:screen.packageName,screenText:screen.text,source:"accessibility"};
    const visual=await root.eliFindConversationVisually(query);
    const matches=(visual.candidates||[]).filter(x=>norm(x.name).includes(norm(query))||norm(query).includes(norm(x.name)));
    if(matches.length!==1)return {selected:null,candidates:matches.map(x=>({label:x.name,x:x.x,y:x.y,score:x.confidence})),needsClarification:true,reason:matches.length?"visual_ambiguous":"visual_no_match",packageName:screen.packageName,source:"vision"};
    const item=matches[0];
    return {selected:{label:item.name,x:item.x,y:item.y,score:item.confidence},candidates:matches.map(x=>({label:x.name,x:x.x,y:x.y,score:x.confidence})),needsClarification:false,reason:"visual_unique",packageName:screen.packageName,source:"vision"};
  }
  async function captureVisual(){
    const p=plugin();if(typeof p.captureActiveScreen!=="function")throw new Error("گرفتن تصویر صفحه در این نسخه اندروید در دسترس نیست.");
    const image=await p.captureActiveScreen();
    if(!image||!image.base64||image.mimeType!=="image/jpeg")throw new Error("تصویر صفحه معتبر دریافت نشد.");
    return {mimeType:image.mimeType,data:image.base64,packageName:clean(image.packageName,180)};
  }
  async function openConversation(query){
    const match=await findConversation(query);
    if(match.needsClarification)return match;
    const before=await inspect();
    const result=match.selected.path?await plugin().accessibilityCommand({action:"clickElement",path:match.selected.path}):await plugin().accessibilityCommand({action:"tapAt",x:match.selected.x,y:match.selected.y});
    if(!result||result.success!==true)throw new Error("بازکردن گفتگوی انتخاب‌شده ناموفق بود.");
    await new Promise(resolve=>setTimeout(resolve,650));
    const after=await inspect();
    if(after.packageName!==before.packageName)throw new Error("برنامه فعال تغییر کرد؛ بازکردن گفتگو تأیید نشد.");
    const target=norm(query);
    const visible=after.elements.some(x=>norm(x.text+" "+x.description).includes(target))||norm(after.text).includes(target);
    return {success:true,verified:visible,selected:match.selected,candidates:match.candidates,packageName:after.packageName,screenText:after.text};
  }
  async function searchFor(query){
    const value=clean(query,300); if(!value)throw new Error("عبارت جست‌وجو خالی است.");
    let before=await inspect(),field;
    try{field=findElement(before,"جستجو","editable");}
    catch(_){field=findSemanticElement(before,"search");}
    const result=await plugin().accessibilityCommand({action:"setTextElement",path:field.path,value});
    if(!result||result.success!==true)throw new Error("ورود عبارت به کادر جست‌وجو ناموفق بود.");
    await new Promise(resolve=>setTimeout(resolve,650));
    const after=await inspect();
    const observed=after.elements.some(x=>x.editable&&norm(x.text).includes(norm(value)))||norm(after.text).includes(norm(value));
    return {success:true,verified:observed,packageName:after.packageName,screenText:after.text};
  }
  async function nextItem(direction){
    if(!["next","previous"].includes(direction))throw new Error("جهت حرکت معتبر نیست.");
    const before=await inspect();
    const action=direction==="next"?"scrollDown":"scrollUp";
    const result=await plugin().accessibilityCommand({action:action==="scrollDown"?"scrollDown":"scrollUp"});
    if(!result||result.success!==true)throw new Error("حرکت در محتوای صفحه انجام نشد.");
    await new Promise(resolve=>setTimeout(resolve,500));
    const after=await inspect();
    if(after.packageName!==before.packageName)throw new Error("برنامه فعال تغییر کرده؛ حرکت متوقف شد.");
    return {success:true,packageName:after.packageName,screenText:after.text,changed:after.text!==before.text};
  }
  async function tap(label){
    const before=await inspect(),item=findElement(before,label,"clickable");
    const result=await plugin().accessibilityCommand({action:"clickElement",path:item.path});
    if(!result||result.success!==true)throw new Error("اندروید کلیک روی «"+label+"» را نپذیرفت.");
    await new Promise(resolve=>setTimeout(resolve,500));
    const after=await inspect();
    return {success:true,packageName:after.packageName,screenText:after.text,selected:item.text||item.description};
  }
  async function typeInto(label,value){
    const before=await inspect(),item=findElement(before,label,"editable");
    const result=await plugin().accessibilityCommand({action:"setTextElement",path:item.path,value:String(value==null?"":value)});
    if(!result||result.success!==true)throw new Error("نوشتن در فیلد «"+label+"» انجام نشد.");
    await new Promise(resolve=>setTimeout(resolve,350));
    const after=await inspect();
    return {success:true,packageName:after.packageName,screenText:after.text,field:item.text||item.description};
  }
  async function setToggle(label,desired){
    const before=await inspect(),item=findElement(before,label,"checkable");
    const result=await plugin().accessibilityCommand({action:"setCheckedElement",path:item.path,checked:desired===true});
    if(!result||result.success!==true)throw new Error("تغییر وضعیت «"+label+"» انجام نشد.");
    await new Promise(resolve=>setTimeout(resolve,500));
    const after=await inspect(),updated=findElement(after,label,"checkable");
    if(updated.checked!==(desired===true))throw new Error("وضعیت جدید «"+label+"» تأیید نشد.");
    return {success:true,checked:updated.checked,packageName:after.packageName,screenText:after.text};
  }
  async function setProgress(label,percent){
    const before=await inspect(),item=findElement(before,label,"range");
    const result=await plugin().accessibilityCommand({action:"setProgressElement",path:item.path,progress:Math.max(0,Math.min(100,Number(percent)))});
    if(!result||result.success!==true)throw new Error("تنظیم مقدار «"+label+"» انجام نشد.");
    await new Promise(resolve=>setTimeout(resolve,350));
    const after=await inspect(),updated=findElement(after,label,"range");
    const actual=((updated.rangeCurrent-updated.rangeMin)/(updated.rangeMax-updated.rangeMin))*100;
    const expected=Math.max(0,Math.min(100,Number(percent)));
    if(!Number.isFinite(actual)||Math.abs(actual-expected)>5)throw new Error("مقدار جدید «"+label+"» تأیید نشد؛ مقدار مشاهده‌شده "+(Number.isFinite(actual)?Math.round(actual):"نامشخص")+" درصد است.");
    return after;
  }
  async function scroll(direction){
    if(!["up","down"].includes(direction))throw new Error("جهت پیمایش معتبر نیست.");
    const result=await plugin().accessibilityCommand({action:direction==="down"?"scrollDown":"scrollUp"});
    if(!result||result.success!==true)throw new Error("پیمایش صفحه انجام نشد.");
    await new Promise(resolve=>setTimeout(resolve,400));
    return inspect();
  }
  function targetObserved(screen,label){
    const wanted=norm(label);
    if(!wanted)return false;
    if(norm(screen.text).includes(wanted))return true;
    return screen.elements.some(item=>norm(item.text).includes(wanted)||norm(item.description).includes(wanted));
  }
  async function run(plan){
    const checked=validatePlan(plan),p=plugin(),history=[];
    let current=await inspect();
    for(let i=0;i<checked.steps.length;i++){
      const step=checked.steps[i];
      if(step.action==="tap"&&!targetObserved(current,step.target))throw new Error("هدف «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      if(step.action==="type"&&!targetObserved(current,step.target))throw new Error("فیلد «"+step.target+"» در صفحه فعلی دیده نمی‌شود؛ گام متوقف شد.");
      const isRisky=step.action==="setChecked"||(!["openSettings","quickSettings","back","home","recents","notifications","scrollDown","scrollUp","swipeUp","swipeDown","swipeLeft","swipeRight"].includes(step.action)&&risky.test(step.action+" "+step.title+" "+step.target+" "+step.value));
      const execute=async()=>{
        let result;
        if(step.action==="tap"){if(current.elements.length){const item=findElement(current,step.target,"clickable");result=await p.accessibilityCommand({action:"clickElement",path:item.path});}else result=await p.accessibilityCommand({action:"clickText",text:step.target});}
        else if(step.action==="type"){if(current.elements.length){const item=findElement(current,step.target,"editable");result=await p.accessibilityCommand({action:"setTextElement",path:item.path,value:step.value});}else result=await p.accessibilityCommand({action:"setText",text:step.target,value:step.value});}
        else if(step.action==="setChecked"){
          const item=findElement(current,step.target,"checkable");
          result=await p.accessibilityCommand({action:"setCheckedElement",path:item.path,checked:step.checked});
        }else if(step.action==="setProgress"){
          const item=findElement(current,step.target,"range");
          result=await p.accessibilityCommand({action:"setProgressElement",path:item.path,progress:step.progress});
        }
        else if(step.action==="openApp")result=await p.openApp({name:step.appName});
        else if(step.action==="openSettings")result=await p.openSettings({section:step.section||"general"});
        else result=await p.accessibilityCommand({action:step.action});
        if(!result||(result.success!==true&&result.opened!==true))throw new Error("اندروید اجرای گام «"+step.title+"» را تأیید نکرد.");
        await new Promise(resolve=>setTimeout(resolve,450));
        const after=await inspect();
        const mayChangePackage=step.allowAppChange||["home","recents","notifications","quickSettings","lockScreen"].includes(step.action);
        if(after.packageName!==current.packageName&&!mayChangePackage)throw new Error("برنامه فعال تغییر کرد، اما برای این گام مجوز تغییر برنامه داده نشده بود؛ ادامه مأموریت متوقف شد.");
        let verification="verified";
        if(step.action==="type"){
          const updated=findElement(after,step.target,"editable");
          const observed=norm(updated.text),expected=norm(step.value);
          if(/password/i.test(updated.className)||!observed)verification="not_observable";
          else if(expected&&!observed.includes(expected))throw new Error("مقدار واردشده در فیلد «"+step.target+"» با متن قابل مشاهده مطابقت ندارد؛ ادامه مأموریت متوقف شد.");
          else if(!expected&&observed)throw new Error("فیلد «"+step.target+"» پس از پاک‌سازی هنوز مقدار قابل مشاهده دارد.");
        }
        if(step.action==="setChecked"){
          const updated=findElement(after,step.target,"checkable");
          if(updated.checked!==step.checked)throw new Error("وضعیت روشن/خاموش گزینه «"+step.target+"» تأیید نشد.");
        }
        if(step.action==="setProgress"){
          const updated=findElement(after,step.target,"range");
          const actual=((updated.rangeCurrent-updated.rangeMin)/(updated.rangeMax-updated.rangeMin))*100;
          if(!Number.isFinite(actual)||Math.abs(actual-step.progress)>5)throw new Error("مقدار جدید «"+step.target+"» تأیید نشد؛ مقدار مشاهده‌شده "+(Number.isFinite(actual)?Math.round(actual):"نامشخص")+" درصد است.");
        }
        if(step.verifyContains&&!norm(after.text).includes(norm(step.verifyContains)))throw new Error("نشانه تأیید مورد انتظار پس از گام «"+step.title+"» پیدا نشد.");
        current=after;
        history.push({step:i+1,title:step.title,success:true,verified:verification==="verified",verification,packageName:after.packageName});
      };
      if(isRisky){
        if(typeof root.eliScreenAgentConfirm!=="function")throw new Error("درگاه تأیید صوتی در دسترس نیست؛ عملیات حساس اجرا نشد.");
        await root.eliScreenAgentConfirm("گام "+(i+1)+" از "+checked.steps.length+": "+step.title,execute);
      }else await execute();
    }
    return Object.freeze({success:true,verified:history.every(item=>item.verified),completedSteps:history.length,verifiedSteps:history.filter(item=>item.verified).length,unverifiedSteps:history.filter(item=>!item.verified).length,history,finalScreen:current});
  }
  root.ELIScreenAgent=Object.freeze({version:"1.5.0",inspect,track,findElement,findSemanticElement,rankTargets,findConversation,openConversation,captureVisual,searchFor,nextItem,tap,typeInto,setToggle,setProgress,scroll,validatePlan,run});
})(window);
