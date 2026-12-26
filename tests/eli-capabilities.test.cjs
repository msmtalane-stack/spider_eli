const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadRegistry(){
  const window={};
  vm.runInNewContext(fs.readFileSync("eli-capabilities.js","utf8"),{
    window, Set, Map, Object, Array, Date, TypeError, Error, String, Boolean
  });
  return window.ELICapabilities;
}

test("capability registry registers and reports a ready adapter",()=>{
  const api=loadRegistry();
  const adapter={ping:async()=>({ok:true})};
  api.register("test.adapter",adapter,{transport:"test",state:"ready"});
  assert.equal(api.get("test.adapter"),adapter);
  assert.equal(api.status("test.adapter").state,"ready");
  assert.equal(api.status("test.adapter").available,true);
});

test("invoke transitions start and stop operations and returns adapter results",async()=>{
  const api=loadRegistry();
  const adapter={start:async()=> "started",stop:async()=> "stopped"};
  api.register("test.lifecycle",adapter);
  assert.equal(await api.invoke("test.lifecycle","start"),"started");
  assert.equal(api.status("test.lifecycle").state,"running");
  assert.equal(await api.invoke("test.lifecycle","stop"),"stopped");
  assert.equal(api.status("test.lifecycle").state,"ready");
});

test("unavailable adapters cannot be invoked",async()=>{
  const api=loadRegistry();
  api.register("test.missing",{ping:()=>true},{available:false});
  assert.equal(api.get("test.missing"),null);
  await assert.rejects(()=>api.invoke("test.missing","ping"),/در دسترس نیست/);
});

test("adapter failures are surfaced and recorded in capability status",async()=>{
  const api=loadRegistry();
  api.register("test.failure",{start:async()=>{throw new Error("permission denied");}});
  await assert.rejects(()=>api.invoke("test.failure","start"),/permission denied/);
  assert.equal(api.status("test.failure").state,"error");
  assert.match(api.status("test.failure").error,/permission denied/);
});

test("subscribers receive capability state changes and can unsubscribe",()=>{
  const api=loadRegistry();
  const seen=[];
  const unsubscribe=api.subscribe(item=>seen.push(item.state));
  api.register("test.events",{});
  api.setState("test.events","paused");
  unsubscribe();
  api.setState("test.events","ready");
  assert.deepEqual(seen,["ready","paused"]);
});

test("ELI source registers GPS, camera and ECHO adapters with expected methods",()=>{
  const app=fs.readFileSync("app.js","utf8");
  assert.match(app,/register\("location\.gps"/);
  assert.match(app,/getCurrentPosition:\s*options\s*=>\s*getEliGpsPosition/);
  assert.match(app,/startTracking:\s*\(\)\s*=>\s*startEliGpsTracking/);
  assert.match(app,/register\("camera\.live"/);
  assert.match(app,/startAnalysis:/);
  assert.match(app,/stopAnalysis:/);
  assert.match(app,/register\("echo\.acoustic"/);
  assert.match(app,/startCamera:\s*async\s*\(\)\s*=>\s*\{/);
  assert.match(app,/runStage:\s*async\s*\(\)\s*=>\s*\{/);
});

test("capability registry script loads before app.js",()=>{
  const html=fs.readFileSync("index.html","utf8");
  assert.ok(html.indexOf("eli-capabilities.js")>=0);
  assert.ok(html.indexOf("eli-capabilities.js")<html.indexOf("app.js"));
});
