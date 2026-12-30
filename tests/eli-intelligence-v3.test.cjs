const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function load(){
  const window={};
  vm.runInNewContext(fs.readFileSync("eli-intelligence.js","utf8"),{
    window,Date,Math,Object,Array,String,Number,Boolean,Error,Map,Set,Promise
  });
  return window.ELIIntelligence;
}

test("v3 normalizes Persian/Arabic text and infers app open and close goals",()=>{
  const brain=load();
  assert.equal(brain.normalize("لطفاً واتساپ را باز کن؟"),"واتساپ را باز کن");
  assert.equal(brain.inferGoal("برو داخل تلگرام").action,"open_app");
  assert.equal(brain.inferGoal("تلگرام رو ببند").action,"close_app");
});

test("v3 extracts web search, message recipient and missing details",()=>{
  const brain=load();
  const search=brain.inferGoal("در گوگل دنبال آب و هوای فردا بگرد");
  assert.equal(search.action,"web_search");
  assert.match(search.query,/آب و هوای فردا/);
  const message=brain.inferGoal("پیام سلام خوبی به سارا");
  assert.equal(message.action,"send_message");
  assert.equal(message.target,"سارا");
  assert.equal(message.query,"سلام خوبی");
  assert.equal(brain.inferGoal("برای کسی پیام بفرست").needsClarification,true);
  const incomplete=brain.inferGoal("برای کسی پیام بفرست");
  assert.equal(incomplete.action,"send_message");
  assert.deepEqual(Array.from(incomplete.requiredSlots),["message_text","recipient"]);
  const parsed=brain.inferGoal("پیام سلام خوبی به سارا بفرست");
  assert.equal(parsed.action,"send_message");
  assert.equal(parsed.query,"سلام خوبی");
  assert.equal(parsed.target,"سارا");
});

test("v3 classifies device domains and detects destructive/external risks",()=>{
  const brain=load();
  assert.ok(brain.classify("بلوتوث گوشی را بررسی کن").some(item=>item.id==="connectivity"));
  const deletion=brain.decide("همه فایل‌ها را حذف کن",[]);
  assert.equal(deletion.riskLevel,"high");
  assert.equal(deletion.requiresConfirmation,true);
  assert.equal(deletion.executionPolicy,"analysis_only");
});

test("v3 preserves existing public API and reports real capability blockers",()=>{
  const brain=load();
  const decision=brain.decide("لطفاً برو داخل تلگرام",[
    {id:"device.control",state:"ready",available:true}
  ]);
  assert.equal(decision.goal.action,"open_app");
  assert.equal(decision.recommendedAlternative,"assisted_tool");
  const unavailable=brain.decide("دوربین را روشن کن",[]);
  assert.ok(unavailable.blockers.some(item=>item.capability==="camera.live"));
  assert.equal(unavailable.executionPolicy,"analysis_only");
});
