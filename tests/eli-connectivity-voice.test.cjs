const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("foreground Persian voice commands route Wi-Fi and Bluetooth on/off requests to Android settings", () => {
  const app = fs.readFileSync("app.js", "utf8");
  assert.match(app, /وای \?فای\|وایرلس\).*روشن کن\|خاموش کن/);
  assert.match(app, /بلوتوث\(\?: رو\)\? \(\?:باز کن\|روشن کن\|خاموش کن/);
  assert.match(app, /capability:"connectivity\.wifi", method:"openSettings"/);
  assert.match(app, /capability:"connectivity\.bluetooth", method:"openSettings"/);
  assert.match(app, /تغییر نهایی روشن یا خاموش‌کردن را در کنترل اندروید انجام بده/);
});

test("background wake-word service accepts Wi-Fi and Bluetooth on/off phrases and opens official system controls", () => {
  const service = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
  const handler = service.slice(service.indexOf("private boolean tryHandleBackgroundDeviceCommand"), service.indexOf("private String normalizeBackgroundCommand"));
  assert.match(handler, /وای فای\|بلوتوث[\s\S]*روشن کن\|خاموش کن/);
  assert.match(handler, /Settings\.Panel\.ACTION_WIFI/);
  assert.match(handler, /Settings\.ACTION_BLUETOOTH_SETTINGS/);
  assert.match(handler, /تغییر نهایی را در کنترل اندروید انجام بده/);
  assert.doesNotMatch(handler, /setWifiEnabled\s*\(/);
  assert.doesNotMatch(handler, /BluetoothAdapter\.enable\s*\(/);
});

test("connectivity voice routing does not modify the live voice-chat implementation", () => {
  const app = fs.readFileSync("app.js", "utf8");
  const service = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
  assert.match(app, /async function startRealtimeLiveVoice/);
  assert.match(app, /new RTCPeerConnection/);
  assert.match(service, /private void handleTranscript\(String raw, float confidence\)/);
  assert.match(service, /private boolean tryHandleBackgroundDeviceCommand/);
});
