const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("ELI device brain is loaded in web and Android builds and routes generic device requests", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const prep = fs.readFileSync("scripts/prepare-android.js", "utf8");
  const app = fs.readFileSync("app.js", "utf8");
  const brain = fs.readFileSync("eli-device-brain.js", "utf8");
  assert.match(html, /eli-device-brain\.js/);
  assert.match(prep, /'eli-device-brain\.js'/);
  assert.match(app, /ELIDeviceBrain\.handle\(q\)/);
  assert.match(brain, /listLaunchableApps/);
  assert.match(brain, /getDeviceStatus/);
  assert.match(brain, /getActiveScreen/);
  assert.match(brain, /openApp/);
  assert.match(brain, /Android remains the authority for permissions/);
});

test("ELI device brain discovers available native methods and can open any exact app label", async () => {
  const calls = [];
  const plugin = {
    openApp: async ({name}) => { calls.push(name); return {opened:true,appName:name}; },
    getDeviceStatus: async () => ({batteryPercent:72,accessibilityEnabled:true,locationPermission:true,microphonePermission:true,cameraPermission:false,wifiState:3}),
    listLaunchableApps: async () => ({apps:[{name:"Maps"},{name:"Telegram"}]}),
    getActiveScreen: async () => ({text:"صفحه آزمایشی"})
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:message=>calls.push(message)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.snapshot().androidControlAvailable,true);
  assert.equal(window.ELIDeviceBrain.handle("تلگرام رو باز کن"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.includes("تلگرام"));
  assert.equal(window.ELIDeviceBrain.handle("گزارش کامل گوشی"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.some(value=>typeof value==="string"&&value.includes("2 برنامه قابل اجرا")));
  assert.equal(window.ELIDeviceBrain.handle("این جمله فرمان دستگاه نیست"),false);
});

test("ELI device brain routes generic screen actions and gates sensitive button presses", async () => {
  const calls = [], replies = [], approvals = [];
  const plugin = {
    accessibilityCommand: async args => { calls.push(args); return {success:true}; },
    openAppDetails: async args => { calls.push(args); return {opened:true}; },
    listLaunchableApps: async () => ({apps:[{name:"Settings",packageName:"com.android.settings"}]})
  };
  const window = {
    Capacitor:{Plugins:{EliDeviceControl:plugin}},
    eliDeviceBrainReply:message=>replies.push(message),
    eliDeviceBrainConfirm:(label,action)=>approvals.push({label,action})
  };
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("روی دکمه ادامه بزن"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[0],{action:"clickText",text:"ادامه"});
  assert.equal(window.ELIDeviceBrain.handle("دکمه حذف بزن"),true);
  assert.equal(approvals.length,1);
  assert.match(approvals[0].label,/حساس/);
  await approvals[0].action();
  assert.deepEqual(calls[1],{action:"clickText",text:"حذف"});
  assert.equal(window.ELIDeviceBrain.handle("برگرد"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[2],{action:"back"});
  assert.ok(replies.length>=2);
});

test("ELI routes device-brain feedback and approvals into its existing UI confirmation system", () => {
  const app = fs.readFileSync("app.js","utf8");
  assert.match(app,/window\.eliDeviceBrainReply = message => say/);
  assert.match(app,/window\.eliDeviceBrainConfirm = \(label, action\) =>/);
  assert.match(app,/pendingAction = \{ label: String\(label/);
  assert.match(app,/updatePendingConfirmation\(\);/);
});

test("ELI dynamically discovers only methods present on the installed native plugin", async () => {
  const plugin = {
    getDeviceStatus: async () => ({batteryPercent:55,accessibilityEnabled:true,locationPermission:false,bluetooth:"on",wifiState:3}),
    listLaunchableApps: async () => ({apps:[{name:"Maps",packageName:"maps"}]}),
    getActiveScreen: async () => ({text:"Home"}),
    adjustVolume: async () => ({success:true}),
    media: async () => ({success:true})
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  const found = await window.ELIDeviceBrain.discover();
  assert.equal(found.apps.length,1);
  assert.equal(found.access.accessibility,true);
  assert.equal(found.access.location,false);
  assert.equal(found.access.bluetooth,"on");
  assert.ok(found.capabilities.find(x=>x.id==="audio").available);
  assert.equal(found.capabilities.find(x=>x.id==="display").available,false);
});

test("ELI generic audio and brightness commands call native controls", async () => {
  const calls = [], replies = [];
  const plugin = {
    adjustVolume: async args => { calls.push({method:"volume",args}); return {success:true}; },
    setBrightness: async args => { calls.push({method:"brightness",args}); return {success:true}; },
    media: async args => { calls.push({method:"media",args}); return {success:true}; }
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("صدا رو زیاد کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("روشنایی روی ۷۵ درصد تنظیم کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("آهنگ بعدی"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.map(x=>x.method),["volume","brightness","media"]);
  assert.deepEqual(calls[0].args,{direction:"up"});
  assert.deepEqual(calls[1].args,{percent:75});
  assert.deepEqual(calls[2].args,{action:"next"});
  assert.equal(replies.length,3);
});


test("ELI notification capability inventory includes every implemented native notification control", () => {
  const brain = fs.readFileSync("eli-device-brain.js", "utf8");
  const native = fs.readFileSync("native/android/com/msm/eli/EliDeviceControlPlugin.java", "utf8");
  for (const method of ["getRecentNotifications", "clearRecentNotifications", "openNotificationSettings", "openNotificationAccessSettings"]) {
    assert.match(native, new RegExp("@PluginMethod\\s+public void " + method + "\\s*\\("), "Native plugin must implement " + method);
    assert.match(brain, new RegExp('"' + method + '"'), "Device brain must discover " + method);
  }
  assert.ok(brain.includes('id:"notifications",label:"اعلان‌ها",methods:["getRecentNotifications","openNotificationSettings","openNotificationAccessSettings","clearRecentNotifications"]'));
});

test("ELI device brain reports notification controls when native methods are present", () => {
  const methods = ["getRecentNotifications", "clearRecentNotifications", "openNotificationSettings", "openNotificationAccessSettings"];
  const plugin = Object.fromEntries(methods.map(name => [name, async () => ({success:true})]));
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  const snapshot = window.ELIDeviceBrain.snapshot();
  for (const method of methods) assert.ok(snapshot.availableMethods.includes(method), method + " should be discoverable");
  const notifications = window.ELIDeviceBrain.capabilityInventory().find(item => item.id === "notifications");
  assert.equal(notifications.available, true);
  assert.deepEqual(Array.from(notifications.missing), []);
});


test("ELI device diagnostics preserve healthy results when one native inspection method fails", async () => {
  const plugin = {
    getDeviceStatus: async () => { throw new Error("device status unavailable"); },
    listLaunchableApps: async () => ({apps:[{name:"Maps",packageName:"maps"}]}),
    getActiveScreen: async () => { throw new Error("accessibility service disabled"); },
    openNotificationSettings: async () => ({opened:true}),
    getRecentNotifications: async () => ({notifications:[]}),
    openNotificationAccessSettings: async () => ({opened:true}),
    clearRecentNotifications: async () => ({success:true})
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  const report = await window.ELIDeviceBrain.discover();
  assert.equal(report.apps.length,1);
  assert.equal(report.apps[0].name,"Maps");
  assert.equal(report.device,null);
  assert.equal(report.activeScreen,null);
  assert.deepEqual(Array.from(report.errors.map(x=>x.source)).sort(),["activeScreen","device"]);
  const notifications = report.capabilities.find(x=>x.id==="notifications");
  assert.ok(notifications.methods.includes("openNotificationSettings"));
  assert.deepEqual(Array.from(notifications.missing),[]);
});


test("ELI device brain registry stays in sync with all native Android plugin methods", () => {
  const brain = fs.readFileSync("eli-device-brain.js", "utf8");
  const native = fs.readFileSync("native/android/com/msm/eli/EliDeviceControlPlugin.java", "utf8");
  const start = brain.indexOf("const METHODS=[");
  const end = brain.indexOf("];", start);
  assert.ok(start >= 0 && end > start, "Device brain method registry must exist");
  const registered = new Set(brain.slice(start, end).split('"').filter((value, index) => index % 2 === 1));
  const nativeMethods = native.split("@PluginMethod").slice(1).map(block => {
    const signature = block.split("public void ")[1];
    return signature ? signature.split("(")[0].trim() : "";
  }).filter(Boolean);
  assert.ok(nativeMethods.length >= 20, "Native device-control plugin method inventory unexpectedly shrank");
  for (const method of nativeMethods) assert.ok(registered.has(method), "Missing native method in device brain: " + method);
});


test("device brain requires spoken approval before lock-screen and screenshot actions", () => {
  const calls = [], approvals = [], replies = [];
  const plugin = {accessibilityCommand: async args => {calls.push(args);return {success:true};}};
  const window = {
    Capacitor:{Plugins:{EliDeviceControl:plugin}},
    eliDeviceBrainReply:message=>replies.push(message),
    eliDeviceBrainConfirm:(label,action)=>approvals.push({label,action})
  };
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("گوشی رو قفل کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("از صفحه عکس بگیر"),true);
  assert.equal(calls.length,0,"neither privacy-sensitive action may run before approval");
  assert.equal(approvals.length,2);
  assert.match(approvals[0].label,/قفل/);
  assert.match(approvals[1].label,/تصویر/);
});

test("legacy direct command router gates lock and screenshot behind pending approval", () => {
  const app=fs.readFileSync("app.js","utf8");
  const lockStart=app.indexOf('if(/^(?:الی )?(?:قفل صفحه|گوشی رو قفل کن)$/i.test(q)){');
  const screenshotStart=app.indexOf('if(/^(?:الی )?(?:اسکرین شات بگیر|از صفحه عکس بگیر)$/i.test(q)){');
  assert.ok(lockStart>=0 && screenshotStart>lockStart);
  const lock=app.slice(lockStart,app.indexOf("return true;}",lockStart));
  const screenshot=app.slice(screenshotStart,app.indexOf("return true;}",screenshotStart));
  assert.ok(lock.includes("pendingAction") && lock.includes("updatePendingConfirmation"));
  assert.ok(screenshot.includes("pendingAction") && screenshot.includes("updatePendingConfirmation"));
});
