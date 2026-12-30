const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
function load(){
 const window={};
 for(const file of ["eli-capabilities.js","eli-intelligence.js","eli-mission-planner.js"]){
  vm.runInNewContext(fs.readFileSync(file,"utf8"),{window,Date,Math,Object,Array,String,Number,Boolean,Error,Map,Set,JSON,Promise});
 }
 return window;
}
test("mission planner consumes goal intelligence and exposes clarification and risk without executing",()=>{
 const w=load();
 const p=w.ELIMissionPlanner.build("پیام سلام به سارا بفرست");
 assert.equal(p.version,"1.1.0");
 assert.equal(p.goal.action,"send_message");
 assert.equal(p.requiredDetails.length,0);
 assert.equal(p.riskLevel,"high");
 assert.equal(p.requiresApprovalBeforeAnyDeviceAction,true);
 assert.equal(p.autoExecution,false);
 assert.equal(p.executionPolicy,"plan_only");
});
test("mission planner marks missing information and unavailable device capabilities",()=>{
 const w=load();
 const p=w.ELIMissionPlanner.build("برای کسی پیام بفرست");
 assert.equal(p.requiresClarification,true);
 assert.ok(p.requiredDetails.includes("message_text"));
 assert.ok(p.requiredDetails.includes("recipient"));
 const camera=w.ELIMissionPlanner.build("دوربین را بررسی کن");
 assert.ok(camera.blockers.some(x=>x.capability==="camera.live"));
 assert.equal(camera.autoExecution,false);
});
