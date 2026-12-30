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
