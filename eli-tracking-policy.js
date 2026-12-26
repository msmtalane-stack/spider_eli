/* ELI Tracking Policy
 * Only explicitly classified, allowlisted inanimate objects may be tracked.
 * Human subjects, ambiguous labels, and unknown categories fail closed.
 */
(function(root){
  "use strict";
  if(root.ELITrackingPolicy) return;
  const deny=/(?:انسان|آدم|شخص|مرد|زن|کودک|بچه|دختر|پسر|چهره|صورت|بدن|فرد|پلیس|مظنون|خلافکار|رهگذر|راننده|عابر|human|person|people|man|woman|child|face|suspect|criminal)/i;
  const allow=/(?:گوشی|موبایل|تلفن|بطری|لیوان|فنجان|کیف|کوله|صندلی|میز|جعبه|کارتن|کتاب|توپ|دوچرخه|خودرو|ماشین|موتور|ابزار|آچار|پیچ.?گوشتی|کلید|قلم|خودکار|لپ.?تاپ|رایانه|مانیتور|چراغ|گلدان|گیاه|در|پنجره|کفش|لباس|ساعت|هدفون|اسپیکر|قوطی|ظرف|سنگ|چوب|قطعه|object|bottle|cup|phone|mobile|bag|chair|table|box|book|ball|bicycle|car|motorcycle|tool|wrench|screwdriver|key|pen|laptop|computer|monitor|lamp|plant|door|window|shoe|watch|headphone|speaker|can|container|rock|stone|wood|part)/i;
  function isTrackableTarget(target){
    if(!target||typeof target!=="object") return false;
    const label=String(target.label||"").trim();
    if(target.kind!=="inanimate_object"||!label||deny.test(label)||!allow.test(label)) return false;
    const x=Number(target.x),y=Number(target.y),w=Number(target.w),h=Number(target.h),confidence=Number(target.confidence);
    return [x,y,w,h,confidence].every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=1.01&&y+h<=1.01&&confidence>=0.45;
  }
  root.ELITrackingPolicy=Object.freeze({version:"1.0.0",isTrackableTarget});
})(window);
