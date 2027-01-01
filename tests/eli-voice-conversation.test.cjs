const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const service = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
const worker = fs.readFileSync("worker.js", "utf8");

test("foreground voice conversation accepts natural turns without repeating ELI", () => {
  assert.match(service, /boolean foregroundConversationTurn = conversationMode && isUiVisible\(\)/);
  assert.match(service, /else if \(foregroundConversationTurn\)/);
  assert.match(service, /The user deliberately opened the live-chat UI/);
  assert.match(service, /if \(text\.isEmpty\(\)\) \{\s*awaitingCommand = true;/);
});

test("background voice accepts continuous chained turns after the user starts a session", () => {
  assert.match(service, /if \(wakeMatcher\.find\(\)\)/);
  assert.match(service, /else if \(conversationMode && followUpMode\)/);
  assert.match(service, /Outside an explicitly started session, background speech still requires the wake phrase/);
  assert.match(service, /MIN_COMMAND_CONFIDENCE/);
});

test("live voice continues natural Persian turns while rejecting obvious background audio", () => {
  const liveStart = worker.indexOf("const system=");
  const liveEnd = worker.indexOf("+memoryText", liveStart);
  assert.notEqual(liveStart, -1);
  assert.notEqual(liveEnd, -1);
  const prompt = worker.slice(liveStart, liveEnd);
  assert.match(prompt, /گفتار روشن و نزدیک کاربر/);
  assert.match(prompt, /بدون نیاز به تکرار نام الی/);
  assert.match(prompt, /صدای واضح تلویزیون، موسیقی، مکالمه دوردست/);
  assert.match(prompt, /درخواست تکرار/);
});

const app = fs.readFileSync("app.js", "utf8");

test("continuous voice turns request spoken replies while background wake mode stays silent by default", () => {
  assert.match(app, /currentRequestWantsResponse = destination === "avatar" \|\| nativeConversationActive \|\| \(listeningWanted && state\.voiceConversationEnabled === true\) \|\| isExplicitResponseRequest\(question\)/);
  assert.match(app, /if \(state\.silentExecutionEnabled !== false && !currentRequestWantsResponse && speak\) return/);
});

test("browser fallback marks its persistent conversation as voice-response mode", () => {
  const fallback = app.indexOf('const fallbackStarted = startRecognition();');
  const end = app.indexOf('} else {', fallback);
  assert.notEqual(fallback, -1);
  assert.notEqual(end, -1);
  assert.match(app.slice(fallback, end), /state\.voiceConversationEnabled = true;/);
  assert.match(app, /if \(state\.handsFreeEnabled \|\| state\.voiceConversationEnabled\)/);
});

test("stopping listening clears continuous voice-response mode", () => {
  const stop = app.indexOf("function stopListening()");
  const end = app.indexOf("function shutdownELI()", stop);
  assert.notEqual(stop, -1);
  assert.match(app.slice(stop, end), /state\.voiceConversationEnabled = false;/);
});


test("a spoken stop command closes the persistent session in foreground and background", () => {
  const handler = service.slice(service.indexOf("private void handleTranscript"), service.indexOf("private boolean isUiVisible"));
  assert.match(handler, /conversationMode && text\.matches\(/);
  assert.match(handler, /دیگه گوش نده/);
  assert.match(handler, /putBoolean\("conversation_mode_active", false\)/);
  assert.match(handler, /نشست صوتی به درخواست تو پایان یافت/);
});
