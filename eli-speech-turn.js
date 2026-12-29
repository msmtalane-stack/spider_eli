/* ELI Speech Turn Manager v1.0
 * Distinguishes a completed utterance from hesitation, stuttering and unfinished speech.
 * It never invents missing words; it only recommends a patient listening window.
 */
(function(root){
  "use strict";
  if(root.ELISpeechTurn)return;
  const normalize=value=>String(value||"").toLocaleLowerCase("fa")
    .replace(/[يى]/g,"ی").replace(/ك/g,"ک")
    .replace(/[\\u064B-\\u065F\\u0670]/g,"")
    .replace(/[،؛:!?؟.,]+/g," ").replace(/\\s+/g," ").trim();
  const completeShort=/^(سلام|سلام الی|درود|خوبی|خوب هستی|بله|آره|اره|نه|خیر|تأیید|تایید|لغو|صبر کن|بس کن|ساکت شو|کمک|جانم|الو|الی|ایلی)$/;
  const openEnding=/(?:\\s|^)(?:به|از|برای|با|در|روی|رو|را|که|چون|اگر|وقتی|تا|و|یا|اما|ولی|مثل|مثلا|مثلاً|اون|این|همون|یه|یک|میخواستم|می‌خواستم|میخوام|می‌خوام|می‌تونی|میتونی|میشه|می‌شه|باید|چطوری|چجوری|بعد|قبل|چونکه)$/;
  const hesitation=/(?:^|\\s)(?:اِ+|آ+|اا+|ام+|اُم+|خب+|یعنی+|صبر کن|یه لحظه|بذار فکر کنم)(?:\\s|$)/;
  const commandEnding=/(?:کن|کنید|بکن|بکنید|بده|بدید|بفرست|باز کن|روشن کن|خاموش کن|پیدا کن|بگو|نشون بده|نمایش بده|بگیر|بذار|بگذار|برو|بیا|قطع کن|وصل کن|تأیید کن|لغو کن)$/;
  function assess(value,options){
    const text=String(value||"").trim(),q=normalize(text),opts=options||{},words=q?q.split(" "):[];
    if(!q)return {state:"empty",reason:"empty",waitMs:0};
    if(completeShort.test(q))return {state:"complete",reason:"short_explicit_phrase",waitMs:0};
    const repeated=words.some((w,i)=>w.length>=2&&i>0&&w===words[i-1]);
    const tiny=words.filter(w=>w.length<=2).length;
    const commonShort=new Set(["من","تو","به","از","با","در","رو","را","که","هم","نه","تا","یه","یک","می","و","یا","او","ما","چی","کی","کو"]);\n    const adjacentFragments=words.some((w,i)=>i>0&&w.length<=3&&words[i-1].length<=3&&!commonShort.has(w)&&!commonShort.has(words[i-1]));\n    const disfluent=repeated||adjacentFragments||hesitation.test(q)||/(?:^|\\s)([آ-ی]{1,2})\\s+\\1(?:\\s|$)/.test(q);
    const lowConfidence=Number.isFinite(opts.confidence)&&opts.confidence>0&&opts.confidence<0.38;
    if(openEnding.test(q))return {state:"incomplete",reason:"open_grammatical_ending",waitMs:3800};
    if(disfluent||lowConfidence)return {state:"hesitation",reason:lowConfidence?"low_recognition_confidence":"speech_disfluency",waitMs:4200};
    if(words.length<=2&&!commandEnding.test(q))return {state:"uncertain",reason:"very_short_utterance",waitMs:3200};
    if(tiny>=Math.ceil(words.length*0.75)&&words.length>=3&&!commandEnding.test(q))return {state:"uncertain",reason:"fragment_like_transcript",waitMs:3000};
    return {state:"complete",reason:"utterance_has_a_complete_shape",waitMs:0};
  }
  function nextDelay(value,options){
    const result=assess(value,options);
    return result.waitMs;
  }
  root.ELISpeechTurn=Object.freeze({version:"1.0.0",assess,nextDelay});
})(typeof window!=="undefined"?window:globalThis);
