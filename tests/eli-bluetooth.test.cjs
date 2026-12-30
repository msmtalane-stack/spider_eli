const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
test("Bluetooth scan requests the correct Android 11 and Android 12 permissions",()=>{
 const plugin=fs.readFileSync("native/android/com/msm/eli/EliConnectivityPlugin.java","utf8");
 const manifest=fs.readFileSync("scripts/patch-android-manifest.js","utf8");
 assert.match(plugin,/BLUETOOTH_SCAN/);
 assert.match(plugin,/bluetoothLocation/);
 assert.match(plugin,/ACCESS_FINE_LOCATION/);
 assert.match(manifest,/android\.permission\.BLUETOOTH_SCAN/);
 assert.match(manifest,/android\.permission\.BLUETOOTH_CONNECT/);
 assert.match(manifest,/android\.permission\.ACCESS_FINE_LOCATION/);
});
test("Bluetooth discovery collects nearby devices and always unregisters its receiver",()=>{
 const plugin=fs.readFileSync("native/android/com/msm/eli/EliConnectivityPlugin.java","utf8");
 assert.match(plugin,/BluetoothDevice\.ACTION_FOUND/);
 assert.match(plugin,/BluetoothAdapter\.ACTION_DISCOVERY_FINISHED/);
 assert.match(plugin,/adapter\.startDiscovery\(\)/);
 assert.match(plugin,/unregisterReceiver\(discoveryReceiver\)/);
 assert.match(plugin,/postDelayed\(\(\) -> finishBluetoothScan\(null\), 15000\)/);
});
test("Bluetooth pairing is address-validated and delegated to Android system confirmation",()=>{
 const plugin=fs.readFileSync("native/android/com/msm/eli/EliConnectivityPlugin.java","utf8");
 assert.match(plugin,/address\.matches\(/);
 assert.match(plugin,/device\.createBond\(\)/);
 assert.match(plugin,/systemConfirmationRequired/);
});
test("Bluetooth scan and pair are exposed to the UI and Persian voice command",()=>{
 const app=fs.readFileSync("app.js","utf8"),html=fs.readFileSync("index.html","utf8");
 assert.match(html,/scanBluetoothDevices/);
 assert.match(html,/discoveredBluetoothList/);
 assert.match(app,/plugin\.scanDevices\(\)/);
 assert.match(app,/plugin\.pairDevice\(\{ address: device\.address \}\)/);
 assert.match(app,/جست‌وجوی دستگاه‌های اطراف بلوتوث را شروع کردم/);
});
