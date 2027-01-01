const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const plain = value => JSON.parse(JSON.stringify(value));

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
  assert.deepEqual(plain(calls[0]),{action:"clickText",text:"ادامه"});
  assert.equal(window.ELIDeviceBrain.handle("دکمه حذف بزن"),true);
  assert.equal(approvals.length,1);
  assert.match(approvals[0].label,/حساس/);
  await approvals[0].action();
  assert.deepEqual(plain(calls[1]),{action:"clickText",text:"حذف"});
  assert.equal(window.ELIDeviceBrain.handle("برگرد"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls[2]),{action:"back"});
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
  assert.deepEqual(plain(calls[0].args),{direction:"up"});
  assert.deepEqual(plain(calls[1].args),{percent:75});
  assert.deepEqual(plain(calls[2].args),{action:"next"});
  assert.equal(replies.length,3);
});

test("ELI opens apps from natural Persian destination-first and verb-first phrases", async () => {
  const calls = [], replies = [];
  const plugin = {
    openApp: async ({name}) => { calls.push({method:"app",name}); return {opened:true,appName:name}; },
    openSettings: async ({section}) => { calls.push({method:"settings",section}); return {opened:true}; }
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  for (const phrase of ["الی برو تلگرام","برو توی تلگرام","برو داخل برنامه تلگرام","تلگرام رو باز کن","برنامه تلگرام رو اجرا کن"]) {
    assert.equal(window.ELIDeviceBrain.handle(phrase),true,phrase);
  }
  assert.equal(window.ELIDeviceBrain.handle("برو تنظیمات"),true);
  assert.equal(window.ELIDeviceBrain.handle("برو تنظیمات وای فای"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.filter(x=>x.method==="app").map(x=>x.name),["تلگرام","تلگرام","تلگرام","تلگرام","تلگرام"]);
  assert.deepEqual(calls.filter(x=>x.method==="settings").map(x=>x.section),["general","wifi"]);
  assert.equal(replies.length,7);
});


test("profile requests use the native accessibility profile opener and keep exact target text", async () => {
  const calls = [], replies = [];
  const plugin = {
    accessibilityCommand: async args => { calls.push(args); return {success:true}; }
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("پروفایل سارا رو باز کن"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls[0]),{action:"openProfile",text:"سارا"});
  assert.equal(replies.length,1);
});


test("speakerphone and ringer mode commands use dedicated native controls", async () => {
  const calls = [], replies = [];
  const plugin = {
    setCallSpeakerphone: async args => { calls.push({method:"speaker",args}); return {success:true}; },
    setRingerMode: async args => { calls.push({method:"ringer",args}); return {success:true}; }
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("بلندگوی تماس رو روشن کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("گوشی رو سایلنت کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("گوشی رو از سکوت دربیار"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.map(x=>x.method),["speaker","ringer","ringer"]);
  assert.deepEqual(plain(calls[0].args),{enabled:true});
  assert.deepEqual(plain(calls[1].args),{mode:"silent"});
  assert.deepEqual(plain(calls[2].args),{mode:"normal"});
  assert.equal(replies.length,3);
});


test("outgoing calls require explicit owner confirmation before Android call permission", async () => {
  const calls = [], approvals = [];
  const plugin = { placeCall: async args => { calls.push(args); return {success:true,callRequested:true}; } };
  const window = {
    Capacitor:{Plugins:{EliDeviceControl:plugin}},
    eliDeviceBrainReply:message=>calls.push(message),
    eliDeviceBrainConfirm:(label,action)=>approvals.push({label,action})
  };
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("به شماره 09123456789 زنگ بزن"),true);
  assert.equal(approvals.length,1);
  assert.match(approvals[0].label,/09123456789/);
  assert.equal(calls.length,0);
  await approvals[0].action();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls[0]),{number:"09123456789"});
});


test("SMS sending requires explicit confirmation and Android SEND_SMS permission", async () => {
  const calls = [], approvals = [];
  const plugin = { sendSms: async args => { calls.push(args); return {success:true,sentToSmsManager:true}; } };
  const window = {
    Capacitor:{Plugins:{EliDeviceControl:plugin}},
    eliDeviceBrainReply:message=>calls.push(message),
    eliDeviceBrainConfirm:(label,action)=>approvals.push({label,action})
  };
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("به شماره 09123456789 پیامک بفرست: سلام، حالت چطوره؟"),true);
  assert.equal(approvals.length,1);
  assert.match(approvals[0].label,/تأیید ارسال پیامک/);
  assert.equal(calls.length,0);
  await approvals[0].action();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls[0]),{number:"09123456789",body:"سلام، حالت چطوره؟"});
});


test("incoming call answer and reject use the verified Android call UI", async () => {
  const calls = [], replies = [];
  const plugin = { accessibilityCommand: async args => { calls.push(args); return {success:true}; } };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("تماس ورودی رو جواب بده"),true);
  assert.equal(window.ELIDeviceBrain.handle("تماس رو رد کن"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls),[{action:"answerCall"},{action:"rejectCall"}]);
  assert.equal(replies.length,2);
});


test("capability inventory includes outgoing call and direct SMS methods", () => {
  const methods = ["pickContact","createContact","dialNumber","placeCall","composeSms","sendSms"];
  const plugin = Object.fromEntries(methods.map(name=>[name,async()=>({success:true})]));
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  const inventory = window.ELIDeviceBrain.capabilityInventory();
  const contacts = inventory.find(item=>item.id==="contacts");
  const messaging = inventory.find(item=>item.id==="messaging");
  assert.ok(contacts.methods.includes("placeCall"));
  assert.equal(contacts.permission,"call_phone_runtime_and_owner_confirmation");
  assert.ok(messaging.methods.includes("sendSms"));
  assert.equal(messaging.permission,"send_sms_runtime_and_owner_confirmation");
});


test("generic screen navigation commands are routed to screen agent", async () => {
 const calls=[],spoken=[];
 const agent={inspect:async()=>({packageName:"com.instagram.android",text:"Settings",elements:[{}]}),tap:async label=>{calls.push(["tap",label]);return {success:true}},typeInto:async(label,value)=>{calls.push(["type",label,value]);return {success:true}},scroll:async direction=>{calls.push(["scroll",direction]);return {packageName:"com.instagram.android"}}};
 const window={ELIScreenAgent:agent,Capacitor:{Plugins:{EliDeviceControl:{}}},eliDeviceBrainReply:m=>spoken.push(m),eliDeviceBrainConfirm:(label,action)=>{calls.push(["confirm",label]);return action();}};
 vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
 assert.equal(window.ELIDeviceBrain.handle("روی حریم خصوصی بزن"),true);
 assert.equal(window.ELIDeviceBrain.handle("صفحه رو پایین ببر"),true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(calls.some(x=>x[0]==="tap"&&x[1]==="حریم خصوصی"));
 assert.ok(calls.some(x=>x[0]==="scroll"&&x[1]==="down"));
});


test("notification capability inventory includes the implemented clear action", () => {
  const plugin = {
    getRecentNotifications: async () => ({notifications:[]}),
    clearRecentNotifications: async () => ({success:true})
  };
  const window = {Capacitor:{Plugins:{EliDeviceControl:plugin}}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  const notification = window.ELIDeviceBrain.capabilityInventory().find(item=>item.id==="notifications");
  assert.ok(notification.methods.includes("clearRecentNotifications"));
  assert.ok(!notification.missing.includes("clearRecentNotifications"));
});

test("natural in-app search and next-post requests route through the semantic screen agent", async () => {
  const calls=[],replies=[];
  const agent={
    searchFor:async value=>{calls.push(["search",value]);return {verified:true}},
    nextItem:async direction=>{calls.push(["next",direction]);return {changed:true}}
  };
  const window={ELIScreenAgent:agent,Capacitor:{Plugins:{EliDeviceControl:{}}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("دنبال مریم بگرد"),true);
  assert.equal(window.ELIDeviceBrain.handle("اسم سارا رو پیدا کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("پست بعدی"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls),[["search","مریم"],["search","سارا"],["next","next"]]);
  assert.equal(replies.length,3);
});

test("visual screen analysis and spoken conversation selection route to the screen and vision agents", async () => {
  const calls=[],replies=[];
  const agent={openConversation:async name=>{calls.push(["conversation",name]);return {needsClarification:false,verified:true};}};
  const window={ELIScreenAgent:agent,Capacitor:{Plugins:{EliDeviceControl:{}}},eliDeviceBrainReply:m=>replies.push(m),
    eliAnalyzeActiveScreen:async prompt=>{calls.push(["visual",prompt]);return "اینستاگرام؛ فهرست پست‌ها";}};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("صفحه رو تصویری تحلیل کن"),true);
  assert.equal(window.ELIDeviceBrain.handle("گفتگوی سارا رو باز کن"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.some(x=>x[0]==="visual"));
  assert.ok(calls.some(x=>x[0]==="conversation"&&x[1]==="سارا"));
  assert.equal(replies.length,2);
});

test("ELI applies an owner correction to the exact repeated voice command", async () => {
  const calls=[],replies=[];
  const store=new Map();
  const learning={
    last:"",
    setLastCommand:value=>{learning.last=value;store.set("last",value);},
    learnCorrection:value=>{learning.mapping={input:learning.last,correction:value};},
    resolve:value=>learning.mapping&&learning.mapping.input===value?{matched:true,command:learning.mapping.correction}:{matched:false,command:value}
  };
  const agent={nextItem:async direction=>{calls.push(["next",direction]);return {changed:true};},
    openConversation:async name=>{calls.push(["conversation",name]);return {verified:true,needsClarification:false};}};
  const window={ELILearning:learning,ELIScreenAgent:agent,Capacitor:{Plugins:{EliDeviceControl:{}}},eliDeviceBrainReply:m=>replies.push(m)};
  vm.runInNewContext(fs.readFileSync("eli-device-brain.js","utf8"),{window,CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}});
  assert.equal(window.ELIDeviceBrain.handle("پست بعدی"),true);
  assert.equal(window.ELIDeviceBrain.handle("نه منظورم گفتگوی سارا رو باز کن بود"),true);
  assert.equal(window.ELIDeviceBrain.handle("پست بعدی"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(plain(calls),[["next","next"],["conversation","سارا"]]);
});
