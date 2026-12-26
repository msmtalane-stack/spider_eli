/* ELI Guardian Module
 * Defensive, consent-based incident triage. No scanning, intrusion, retaliation,
 * device disabling, weapon control, or external contact is performed here.
 * Reports are user-provided and are never treated as verified detections.
 */
(function(root){
  "use strict";
  if(root.ELIGuardian) return;
  const KEY="eli-guardian-reports-v1";
  const MAX=20;
  const patterns={
    immediate:/خطر جانی|جان .*در خطر|حمله|خشونت|تعقیب|آتش.?سوزی|انفجار|سلاح|تهدید فوری|فوراً کمک|فوری کمک/,
    digital:/بدافزار|باج.?افزار|ویروس|هک|نفوذ|جاسوس.?افزار|فیشینگ|نرم.?افزار مخرب|دسترسی غیرمجاز|حسابم هک/,
    environment:/دوربین مشکوک|ورود غیرمجاز|شخص مشکوک|بوی گاز|نشت گاز|سیم لخت|برق.?گرفتگی|مانع خطرناک|حادثه/
  };
  function read(){
    try{const value=JSON.parse(root.localStorage.getItem(KEY)||"[]");return Array.isArray(value)?value.slice(-MAX):[];}
    catch(_){return [];}
  }
  function analyze(input){
    const text=String(input||"").trim().slice(0,1200);
    if(!text) throw new Error("شرح وضعیت خالی است.");
    const immediate=patterns.immediate.test(text);
    const digital=patterns.digital.test(text);
    const environment=patterns.environment.test(text);
    const category=immediate?"possible_immediate_physical":digital?"possible_digital_security":environment?"possible_environmental": "unclassified";
    const severity=immediate?"urgent":digital||environment?"elevated":"unknown";
    let steps;
    if(immediate) steps=[
      "اگر خطر فوری است، بدون نزدیک‌شدن یا درگیری به محل امن و دور از خطر برو.",
      "با خدمات اضطراری محل تماس بگیر؛ نشانی و آنچه واقعاً مشاهده کرده‌ای را کوتاه و دقیق بگو.",
      "اگر امن است، افراد در معرض خطر را از فاصله مطمئن آگاه کن؛ برای متوقف‌کردن فرد یا وسیله اقدام فیزیکی نکن.",
      "پس از رسیدن به امنیت، زمان و مشاهدات را ثبت کن؛ حدس را از واقعیت جدا نگه دار."
    ];
    else if(digital) steps=[
      "این گزارش هنوز تشخیص فنی تأییدشده نیست؛ روی پیوندها یا فایل‌های مشکوک کلیک نکن و آن‌ها را اجرا نکن.",
      "اگر دستگاه احتمالاً در حال ارسال داده یا آلوده‌شدن است، فقط در صورتی که قطع شبکه خطر دیگری ایجاد نمی‌کند، اتصال همان دستگاه را موقتاً قطع کن.",
      "فایل‌ها و پیام‌های مشکوک را حذف یا دستکاری نکن؛ زمان، پیام خطا و تصویر شواهد را نگه دار.",
      "از یک دستگاه سالم، با ابزار امنیتی معتبر و پشتیبانی رسمی سازمان/ارائه‌دهنده بررسی کن؛ رمزهای مهم را از دستگاه سالم عوض و تأیید دومرحله‌ای را فعال کن.",
      "برای سامانه‌های صنعتی، پزشکی یا زیرساختی، هیچ کنترلی را خودسرانه قطع نکن؛ فوراً مسئول ایمنی یا تیم فنی مجاز را خبر کن."
    ];
    else if(environment) steps=[
      "از منبع احتمالی خطر فاصله بگیر و به آن دست نزن یا وارد محدوده ناامن نشو.",
      "اگر خطر جانی یا خطر فوری برای دیگران وجود دارد، با خدمات اضطراری محل تماس بگیر.",
      "فقط از محل امن، آنچه را واقعاً دیده‌ای ثبت کن؛ چهره یا هویت اشخاص را حدس نزن.",
      "برای بررسی دوربین یا سامانه، فقط از حساب و دستگاهی استفاده کن که مالک آن هستی یا مجوز صریح مدیریت آن را داری."
    ];
    else steps=[
      "شرح بیشتری از آنچه خودت مشاهده کرده‌ای جمع‌آوری کن؛ بین واقعیت، شنیده‌ها و حدس تفاوت بگذار.",
      "بدون مجوز به دوربین، حساب یا نرم‌افزار دیگران متصل نشو و با مورد مشکوک مواجهه مستقیم نکن.",
      "اگر احتمال خطر فوری برای جان کسی وجود دارد، از محل امن با خدمات اضطراری محل تماس بگیر."
    ];
    const report={
      id:"incident-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),
      createdAt:new Date().toISOString(),description:text,category,severity,
      source:"user_report",verified:false,confidence:"low",status:"open",steps
    };
    const reports=read();reports.push(report);
    try{root.localStorage.setItem(KEY,JSON.stringify(reports.slice(-MAX)));}catch(_){}
    return Object.freeze(report);
  }
  function list(){return read().map(item=>Object.freeze({...item,status:["open","in_review","resolved"].includes(item.status)?item.status:"open"}));}
  function updateStatus(id,status){
    if(!["open","in_review","resolved"].includes(status))throw new Error("وضعیت گزارش معتبر نیست.");
    const reports=read(),report=reports.find(item=>item.id===id);
    if(!report)throw new Error("گزارش پیدا نشد.");
    report.status=status;report.updatedAt=new Date().toISOString();
    root.localStorage.setItem(KEY,JSON.stringify(reports.slice(-MAX)));
    return Object.freeze({...report});
  }
  function updateLatestStatus(status){
    const reports=read(),latest=reports[reports.length-1];
    if(!latest)throw new Error("هنوز گزارشی ثبت نشده است.");
    return updateStatus(latest.id,status);
  }
  function summary(){
    const reports=list();
    return Object.freeze({
      count:reports.length,
      urgent:reports.filter(item=>item.severity==="urgent").length,
      elevated:reports.filter(item=>item.severity==="elevated").length,
      open:reports.filter(item=>item.status==="open").length,
      inReview:reports.filter(item=>item.status==="in_review").length,
      resolved:reports.filter(item=>item.status==="resolved").length,
      latest:reports.length?reports[reports.length-1]:null
    });
  }
  root.ELIGuardian=Object.freeze({version:"1.1.0",analyze,list,updateStatus,updateLatestStatus,summary});
})(window);
