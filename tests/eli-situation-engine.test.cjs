const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
function load(){
 const window={};
 vm.runInNewContext(fs.readFileSync("eli-situation-engine.js","utf8"),{window,Object,Array,String,RegExp});
 return window.ELISituationEngine;
}
test("situation engine detects a trapped user and structures a safe response",()=>{
 const api=load(),result=api.assess("من داخل انبار گیر افتادم و راه خروج ندارم",{
  capabilities:[{id:"camera.live",available:true,state:"ready"},{id:"location.gps",available:false,state:"permission_required"}]
 });
 assert.equal(result.responseMode,"constrained_escape_assessment");
 assert.ok(result.detectedScenarios.some(x=>x.id==="trapped"));
 assert.deepEqual(Array.from(result.capabilitySnapshot.ready),["camera.live"]);
 assert.ok(result.requiredOutput.includes("گزینه‌های عملی و مقایسه ریسک"));
 assert.match(result.safety.noAutonomousActions,/تأیید روشن/);
});
test("urgent hazards switch to safety-first mode",()=>{
 const result=load().assess("داخل اتاق دود و آتش هست");
 assert.equal(result.responseMode,"urgent_safety_first");
 assert.match(result.safety.urgentPriority,/خطر فوری/);
});
test("engine does not invent sensor availability",()=>{
 const result=load().assess("محیط اطراف را بررسی کن",{capabilities:[]});
 assert.deepEqual(Array.from(result.capabilitySnapshot.ready),[]);
 assert.match(result.safety.noInventedSensors,/مگر داده واقعی/);
});

test("situation layer preserves ELI identity and uses mission continuity",()=>{
 const result=load().assess("ادامه مأموریت قبلی",{
  activeMissions:[{title:"عیب‌یابی گوشی",status:"in_progress",progress:"2/4",nextStep:"بررسی اتصال"}],
  incidentSummary:{open:1,urgent:0},
  visionRequested:false
 });
 assert.match(result.instruction,/همان ELI هستی/);
 assert.equal(result.suppliedEvidence.activeMissions[0].nextStep,"بررسی اتصال");
 assert.equal(result.suppliedEvidence.visionRequested,false);
 assert.match(result.companionBehavior.oneStepAtATime,/گام بعدی/);
});
test("simple requests remain concise while complex requests get structured options",()=>{
 const api=load();
 assert.ok(api.assess("سلام").requiredOutput.includes("پاسخ مستقیم"));
 assert.ok(api.assess("برای تعمیر و عیب‌یابی دستگاه راهکار بده").requiredOutput.includes("گزینه‌های عملی و مقایسه ریسک"));
});
