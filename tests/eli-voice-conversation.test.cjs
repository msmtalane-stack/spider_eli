const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const service = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
const worker = fs.readFileSync("worker.js", "utf8");

test("explicitly started foreground conversation accepts natural follow-up turns", () => {
  const foregroundGate = service.indexOf("conversationMode && isUiVisible()");
  const wakeGate = service.indexOf("} else if (commandAfterWake)", foregroundGate);
  assert.notEqual(foregroundGate, -1, "foreground conversation gate must exist");
  assert.notEqual(wakeGate, -1, "background wake-word gate must remain");
  assert.ok(foregroundGate < wakeGate, "foreground conversation must be accepted before wake-word-only fallback");
  assert.match(service.slice(foregroundGate, wakeGate), /Treat every subsequent utterance as the next chat turn/);
});

test("background wake-word mode still requires an explicit ELI wake phrase", () => {
  assert.match(service, /Outside an explicitly started foreground conversation, require ELI/);
  assert.match(service, /if \(wakeMatcher\.find\(\)\)/);
});

test("live voice session does not require repeating ELI before every sentence", () => {
  const liveStart = worker.indexOf("const system=");
  const liveEnd = worker.indexOf("+memoryText", liveStart);
  assert.notEqual(liveStart, -1);
  assert.notEqual(liveEnd, -1);
  const prompt = worker.slice(liveStart, liveEnd);
  assert.match(prompt, /هرگز لازم نیست برای هر جمله دوباره نام/);
  assert.doesNotMatch(prompt, /فقط وقتی کاربر نام «الی»/);
});
