const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
test("Wi-Fi scan requests location permission and declares required Android permissions",()=>{
 const plugin=fs.readFileSync("native/android/com/msm/eli/EliConnectivityPlugin.java","utf8");
 const manifest=fs.readFileSync("scripts/patch-android-manifest.js","utf8");
 assert.match(plugin,/wifiScanLocation/);
 assert.match(plugin,/ACCESS_FINE_LOCATION/);
 assert.match(manifest,/android\.permission\.ACCESS_WIFI_STATE/);
 assert.match(manifest,/android\.permission\.CHANGE_WIFI_STATE/);
 assert.match(manifest,/android\.permission\.ACCESS_FINE_LOCATION/);
});
test("Wi-Fi scan observes Android scan broadcasts and labels cached results honestly",()=>{
 const plugin=fs.readFileSync("native/android/com/msm/eli/EliConnectivityPlugin.java","utf8");
 assert.match(plugin,/WifiManager\.SCAN_RESULTS_AVAILABLE_ACTION/);
 assert.match(plugin,/wifi\.startScan\(\)/);
 assert.match(plugin,/wifi\.getScanResults\(\)/);
 assert.match(plugin,/freshResults/);
 assert.match(plugin,/unregisterReceiver\(wifiScanReceiver\)/);
 assert.match(plugin,/Android 10\+ throttles background scans/);
});
test("Wi-Fi scan is surfaced in ELI settings and Persian voice command",()=>{
 const app=fs.readFileSync("app.js","utf8"),html=fs.readFileSync("index.html","utf8");
 assert.match(html,/id="scanWifiNetworks"/);
 assert.match(html,/id="wifiNetworksList"/);
 assert.match(app,/plugin\.scanWifiNetworks\(\)/);
 assert.match(app,/جست‌وجوی شبکه‌های وای‌فای را شروع کردم/);
});
