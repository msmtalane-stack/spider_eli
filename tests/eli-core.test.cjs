const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function load(file, extra = {}) {
  const store = new Map();
  const window = {
    localStorage: {
      getItem: key => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    },
    ...extra
  };
  const context = { window, Date, Math, Object, Array, String, Number, Boolean, Error, Map, Set, JSON, Promise };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  return { window, store };
}

test("capability registry blocks unavailable capabilities and records failures", async () => {
  const { window } = load("eli-capabilities.js");
  const registry = window.ELICapabilities;
  registry.register("demo", { run: async () => { throw new Error("device error"); } }, { available: true });
  await assert.rejects(registry.invoke("missing", "run"), /در دسترس نیست/);
  await assert.rejects(registry.invoke("demo", "run"), /device error/);
  assert.equal(registry.status("demo").state, "error");
  assert.equal(registry.status("demo").available, true);
});

test("safe execution requires one-shot confirmation and rechecks capability", async () => {
  const { window } = load("eli-capabilities.js");
  window.ELICapabilities.register("camera.live", { start: async () => ({ active: true }) });
  vm.runInNewContext(fs.readFileSync("eli-execution.js", "utf8"), { window, Date, Math, Object, String, Error, Map, Promise });
  const gateway = window.ELIExecution;
  const prepared = gateway.prepare({ capability: "camera.live", method: "start", summary: "Start camera" });
  assert.equal(prepared.willExecute, false);
  assert.equal(gateway.pendingCount(), 1);
  const result = await gateway.confirm(prepared.token);
  assert.equal(result.success, true);
  assert.equal(gateway.pendingCount(), 0);
  await assert.rejects(gateway.confirm(prepared.token), /پیدا نشد/);
  assert.throws(() => gateway.prepare({ capability: "camera.live", method: "deleteAll", summary: "bad" }), /فهرست مجاز/);
});

test("mission orchestrator locks next step until explicit verification", async () => {
  const { window } = load("eli-mission-orchestrator.js");
  let executed = 0;
  window.ELIExecution = {
    prepare: () => ({ token: "one-shot-token", summary: "prepared" }),
    confirm: async () => { executed++; return { message: "done" }; },
    cancel: () => true
  };
  const api = window.ELIMissionOrchestrator;
  const mission = api.create("two steps", [
    { title: "first", capability: "camera.live", operation: "start" },
    { title: "second", capability: "camera.live", operation: "stop" }
  ]);
  const prepared = api.prepareNext(mission.id);
  assert.equal(prepared.willExecute, false);
  await api.confirmStep(mission.id);
  assert.equal(executed, 1);
  assert.throws(() => api.prepareNext(mission.id), /راستی‌آزمایی/);
  const updated = api.verifyStep(mission.id, 0, true, "camera preview appeared");
  assert.equal(updated.status, "ready");
  assert.equal(updated.currentStep, 1);
});

test("mission planner creates a non-executable plan", () => {
  const { window } = load("eli-mission-planner.js");
  const plan = window.ELIMissionPlanner.build("دوربین و محیط را بررسی کن");
  assert.equal(plan.autoExecution, false);
  assert.equal(plan.requiresApprovalBeforeAnyDeviceAction, true);
  assert.ok(plan.steps.length > 0);
  assert.ok(plan.steps.every(step => step.execution === "not_executable"));
  assert.throws(() => window.ELIMissionPlanner.build("   "), /خالی/);
});

test("echo calibration rejects weak captures and accepts three usable pulses", () => {
  const { window } = load("eli-echo-calibration.js");
  const calibration = window.ELIEEchoCalibration;
  const weak = calibration.evaluatePulses([{ signalRms: 0, snrDb: 1, clipRate: 0, sampleCount: 100 }]);
  assert.equal(weak.usable, false);
  const good = Array.from({ length: 5 }, (_, i) => {
    const signalRms = 0.02 + i * 0.001;
    const noiseRms = 0.01;
    const activeRms = Math.sqrt(signalRms * signalRms + noiseRms * noiseRms);
    return {
      pulse: i + 1, signalRms, noiseRms, activeRms,
      snrDb: 20 * Math.log10(activeRms / noiseRms),
      clipRate: 0, sampleCount: 1024, peak: 0.4,
      chunkCount: 2, captureDurationMs: 300, captureStartOffsetMs: 200,
      noiseWindowMs: [0, 150], activeWindowMs: [205, 450],
      timingSource: "playbackTime", playbackCompleted: true,
      motionStable: true
    };
  });
  const accepted = calibration.evaluatePulses(good);
  assert.equal(accepted.usable, true);
  assert.equal(accepted.acceptedCount, 5);
  const summary = calibration.summarize({
    pulseDiagnostics: good, pulseQuality: accepted,
    angle: 1, sampleRate: 48000, echoMetrics: []
  });
  assert.equal(summary?.count, 5);
});
test("Persian command normalizer handles script variants and preserves mission syntax", () => {
  const { window } = load("eli-command-normalizer.js");
  const normalize = window.ELICommandNormalizer.normalize;
  assert.equal(normalize("  ایلی، وای‌فای رو باز کن؟ "), "الی وای فای رو باز کن");
  assert.equal(normalize("جی‌پی‌اس رو روشن کن"), "جی پی اس رو روشن کن");
  assert.equal(normalize("ماموریت بساز: بررسی دوربین | camera.live.startAnalysis: شروع تحلیل زنده"),
    "مأموریت بساز: بررسی دوربین | camera.live.startAnalysis: شروع تحلیل زنده");
  assert.equal(normalize("روشنایی رو روی ۷۵ درصد بذار"), "روشنایی رو روی 75 درصد بذار");
  assert.equal(normalize("روشنایی رو روی ٧٥ درصد بذار"), "روشنایی رو روی 75 درصد بذار");
  const app = fs.readFileSync("app.js", "utf8");
  assert.match(app, /function normalizeEliCommand/);
  assert.match(app, /const q = normalizeEliCommand\(raw\)/);
  assert.match(app, /handleEchoVoiceCommand\(normalizedQuestion\)/);
  assert.match(app, /تأیید/);
});
test("Android voice session supports Persian wake, one-shot input, reply handoff and recovery", () => {
  const service = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
  const plugin = fs.readFileSync("native/android/com/msm/eli/EliWakeWordPlugin.java", "utf8");
  const prepare = fs.readFileSync("scripts/prepare-android.js", "utf8");
  const manifestPatch = fs.readFileSync("scripts/patch-android-manifest.js", "utf8");
  assert.match(service, /RecognizerIntent\.EXTRA_LANGUAGE, "fa-IR"/);
  assert.match(service, /SpeechRecognizer\.createOnDeviceSpeechRecognizer/);
  assert.match(service, /scheduleRestart\(retryDelay\)/);
  assert.match(service, /consecutiveRecognitionErrors >= 3/);
  assert.match(service, /resetRecognizer\(\)/);
  assert.match(service, /ACTION_PAUSE_FOR_REPLY/);
  assert.match(service, /ACTION_RESUME_AFTER_REPLY/);
  assert.ok(service.includes("followUpMode = true"));
  assert.ok(service.includes("followUpDeadline = System.currentTimeMillis() + 30000L"));
  assert.ok(service.includes("ادامه گفتگوی صوتی"));
  const app = fs.readFileSync("app.js", "utf8");
  assert.ok(app.includes("if (nativeWakeActive && plugin && typeof plugin.resumeAfterReply"));
  assert.ok(app.includes("await plugin.resumeAfterReply();"));
  assert.match(service, /wakeLock\.release\(\)/);
  assert.match(plugin, /public void listenOnce\(PluginCall call\)/);
  assert.match(plugin, /public void setConversationContext\(PluginCall call\)/);
  assert.match(plugin, /public void pauseForReply\(PluginCall call\)/);
  assert.match(plugin, /public void resumeAfterReply\(PluginCall call\)/);
  assert.match(prepare, /'EliWakeWordService\.java'/);
  assert.match(manifestPatch, /android\.permission\.FOREGROUND_SERVICE_MICROPHONE/);
  assert.match(manifestPatch, /android\.permission\.WAKE_LOCK/);
});
test("Android manifest patch declares modern and legacy Bluetooth permissions", () => {
  const patch = fs.readFileSync("scripts/patch-android-manifest.js", "utf8");
  assert.match(patch, /android\.permission\.BLUETOOTH_CONNECT/);
  assert.match(patch, /android\.permission\.BLUETOOTH'.*maxSdkVersion: 30/);
  assert.match(patch, /android\.permission\.BLUETOOTH_ADMIN'.*maxSdkVersion: 30/);
  assert.match(patch, /const declaration = .*\\n/);
  const activity = fs.readFileSync("native/android/com/msm/eli/MainActivity.java", "utf8");
  assert.match(activity, /registerPlugin\(EliConnectivityPlugin\.class\)/);
});
