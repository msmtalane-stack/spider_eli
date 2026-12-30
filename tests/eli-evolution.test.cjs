const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
function load(fetch){
 const store=new Map();
 const window={localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))},fetch};
 const context={window,Date,Math,Object,Array,String,Number,Boolean,Error,Promise,Set,Map,JSON};
 vm.runInNewContext(fs.readFileSync("eli-evolution.js","utf8"),context,{filename:"eli-evolution.js"});
 return {api:window.ELIEvolution,window};
}
test("daily review reports unavailable and failed capabilities without invoking them",()=>{
 const {api,window}=load();let invoked=0;
 window.ELICapabilities={all:()=>[
  {id:"camera",state:"permission_required",available:false,transport:"native"},
  {id:"voice",state:"error",available:true,transport:"native",error:"microphone busy"},
  {id:"gps",state:"ready",available:true,transport:"native"}
 ],invoke:()=>{invoked++;}};
 const first=api.dailyReview(true),again=api.dailyReview(false);
 assert.equal(first.review.capabilityCount,3);
 assert.equal(first.review.readyCount,1);
 assert.equal(first.review.gaps.length,2);
 assert.equal(again.skipped,true);
 assert.equal(invoked,0);
});
test("owner approval is required and decisions cannot be repeated",()=>{
 const {api}=load();
 const p=api.propose({title:"بهبود فارسی",description:"آزمون تشخیص گفتار فارسی"});
 assert.equal(p.status,"awaiting_owner");
 assert.equal(api.status().proposals.length,1);
 assert.equal(api.decide(p.id,true).status,"approved_for_development");
 assert.throws(()=>api.decide(p.id,false),/قبلاً بررسی شده/);
});
test("update discovery accepts HTTPS manifests and rejects insecure URLs",async()=>{
 const {api}=load(async url=>({ok:true,status:200,json:async()=>({version:"1.2.0",releaseUrl:"https://github.com/example/release",notes:"بهبود پایداری"})}));
 await assert.rejects(api.checkUpdates("http://example.com/version.json",true),/HTTPS/);
 const result=await api.checkUpdates("https://example.com/version.json",true);
 assert.equal(result.check.version,"1.2.0");
 assert.equal(result.check.updateAvailable,true);
});
