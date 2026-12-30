/* ELI Mission Planner v1.0
 * Converts ordinary Persian requests into a reviewable, non-executable task plan.
 * It never invokes device capabilities or creates execution approvals.
 */
(function(root){
  "use strict";
  if(root.ELIMissionPlanner)return;
  const clean=(v,n=240)=>String(v==null?"":v).replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const rules=[
    {id:"echo",re:/پژواک|اکو|بازتاب صوتی|سنگ|حفره|ترک|لایه/,steps:["بررسی وضعیت ماژول پژواک و نسخه تنظیمات فعلی","بررسی دوربین و مجوزهای لازم بدون فعال‌سازی خودکار","ثبت پنج پالس و داده خام هر جهت در صورت آمادگی سخت‌افزار","مقایسه کیفیت سیگنال‌ها و علامت‌گذاری داده‌های نامطمئن","بازبینی مدل سه‌بعدی و گزارش محدودیت‌ها؛ بدون ادعای عمق تأییدنشده"]},
    {id:"vision",re:/دوربین|تصویر|عکس|محیط|اطراف|مانع/,steps:["بررسی وضعیت دوربین و مجوز کاربر","دریافت تصویر فقط پس از اجازه صریح","تحلیل صحنه و تفکیک مشاهده از حدس","ارائه گزینه‌ها و محدودیت‌های تحلیل","گزارش نتیجه و موارد نیازمند بررسی انسانی"]},
    {id:"gps",re:/مکان|موقعیت|جی.?پی.?اس|مسیر|نقشه/,steps:["بررسی دسترسی موقعیت‌یابی و دقت قابل‌دریافت","درخواست اجازه موقعیت در صورت نیاز","دریافت موقعیت فقط با فرمان کاربر","بررسی مسیرها و محدودیت داده نقشه","نمایش نتیجه بدون ارسال یا ذخیره ناخواسته مختصات"]},
    {id:"connectivity",re:/وای.?فای|بلوتوث|شبکه|اتصال|جفت.?سازی/,steps:["بررسی قابلیت‌های اتصال موجود در دستگاه","نمایش وضعیت قابل‌خواندن و محدودیت‌های سیستم‌عامل","نمایش گزینه‌های مجاز برای انتخاب کاربر","درخواست تأیید پیش از تغییر اتصال یا جفت‌سازی","بررسی نتیجه واقعی و گزارش وضعیت نهایی"]},
    {id:"safety",re:/خطر|تهدید|ایمنی|حادثه|آتش|نجات/,steps:["اولویت‌دادن به دورشدن از خطر و ایمنی افراد","جمع‌آوری فقط اطلاعاتی که کاربر مجازانه ارائه می‌کند","تفکیک شواهد، گزارش کاربر و احتمال‌ها","ارائه گزینه‌های کم‌خطر و راه تماس با خدمات اضطراری در صورت لزوم","ثبت نتیجه بدون اقدام تهاجمی یا تماس خودکار"]}
  ];
  function build(request){
    const objective=clean(request,1000);
    if(!objective)throw new Error("شرح مأموریت خالی است.");
    const brain=root.ELIIntelligence;
    const intelligence=brain&&typeof brain.decide==="function"?brain.decide(objective,root.ELICapabilities&&root.ELICapabilities.all?root.ELICapabilities.all():[]):null;
    const matches=rules.filter(rule=>rule.re.test(objective));
    const selected=matches.length?matches:[{id:"general",steps:["تعریف نتیجه دقیق و معیار موفقیت","جمع‌آوری اطلاعات و پیش‌نیازهای لازم","تقسیم کار به گام‌های کوچک و قابل بررسی","مقایسه راه‌حل‌ها از نظر ایمنی، زمان و هزینه","بازبینی نتیجه و ثبت موارد باقی‌مانده"]}];
    const steps=selected.flatMap(rule=>rule.steps).slice(0,20).map((title,index)=>({number:index+1,title,kind:"manual_review",execution:"not_executable"}));
    return Object.freeze({
      version:"1.1.0",objective,intents:selected.map(x=>x.id),steps,
      goal:intelligence?intelligence.goal:null,
      decision:intelligence?intelligence:null,
      requiresClarification:!!(intelligence&&intelligence.goal&&intelligence.goal.needsClarification),
      requiredDetails:intelligence&&intelligence.goal?intelligence.goal.requiredSlots:[],
      riskLevel:intelligence?intelligence.riskLevel:"unknown",
      blockers:intelligence?intelligence.blockers:[],
      recommendedAlternative:intelligence?intelligence.recommendedAlternative:"guided_manual",
      requiresApprovalBeforeAnyDeviceAction:true,autoExecution:false,
      executionPolicy:"plan_only",
      warning:"این فقط طرح پیشنهادی است؛ هیچ دوربین، GPS، اتصال یا ابزار دیگری فعال نشده است."
    });
  }
  function format(plan){
    return "طرح پیشنهادی برای «"+plan.objective+"»: "+plan.steps.map(s=>s.number+") "+s.title).join("؛ ")+". "+plan.warning;
  }
  root.ELIMissionPlanner=Object.freeze({version:"1.1.0",build,format});
})(window);
