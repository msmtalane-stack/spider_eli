const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadPolicy(){
  const window={};
  vm.runInNewContext(fs.readFileSync("eli-tracking-policy.js","utf8"),{window,Number,String,Object});
  return window.ELITrackingPolicy;
}

test("allowlisted inanimate objects with valid geometry can be tracked",()=>{
  const policy=loadPolicy();
  assert.equal(policy.isTrackableTarget({kind:"inanimate_object",label:"بطری آب",x:.1,y:.2,w:.2,h:.3,confidence:.9}),true);
  assert.equal(policy.isTrackableTarget({kind:"inanimate_object",label:"گوشی موبایل",x:0,y:0,w:.2,h:.2,confidence:.45}),true);
});

test("people and human-related labels are always rejected",()=>{
  const policy=loadPolicy();
  for(const label of ["مرد","زن","کودک","چهره یک شخص","مظنون","person","human"]){
    assert.equal(policy.isTrackableTarget({kind:"inanimate_object",label,x:.1,y:.1,w:.2,h:.2,confidence:.99}),false,label);
  }
});

test("unknown categories and ambiguous object labels fail closed",()=>{
  const policy=loadPolicy();
  assert.equal(policy.isTrackableTarget({kind:"person",label:"بطری",x:.1,y:.1,w:.2,h:.2,confidence:.99}),false);
  assert.equal(policy.isTrackableTarget({kind:"inanimate_object",label:"چیز نامشخص",x:.1,y:.1,w:.2,h:.2,confidence:.99}),false);
  assert.equal(policy.isTrackableTarget(null),false);
});

test("invalid coordinates and low confidence are rejected",()=>{
  const policy=loadPolicy();
  const base={kind:"inanimate_object",label:"بطری",x:.1,y:.1,w:.2,h:.2,confidence:.9};
  assert.equal(policy.isTrackableTarget({...base,x:-.1}),false);
  assert.equal(policy.isTrackableTarget({...base,w:0}),false);
  assert.equal(policy.isTrackableTarget({...base,x:.9,w:.2}),false);
  assert.equal(policy.isTrackableTarget({...base,confidence:.2}),false);
});

test("app integrates the policy and disables unclassified manual box tracking",()=>{
  const app=fs.readFileSync("app.js","utf8");
  assert.match(app,/ELITrackingPolicy/);
  assert.match(app,/trackingTargetApproved/);
  assert.match(app,/انتخاب دستی کادر غیرفعال است/);
  assert.match(app,/inanimate_object/);
  assert.match(app,/policy\.isTrackableTarget\(t\)/);
});

test("stopTracking clears the timer, template, box, and approval state",()=>{
  const app=fs.readFileSync("app.js","utf8");
  const start=app.indexOf("function stopTracking()");
  assert.notEqual(start,-1);
  const end=app.indexOf("\n  function ",start+10);
  const body=app.slice(start,end<0?undefined:end);
  for(const token of ["clearInterval(trackingTimer)","trackingTimer=null","trackingTemplate=null","trackingBox=null","trackingTargetApproved=false"]){
    assert.ok(body.includes(token),"missing cleanup: "+token);
  }
});
