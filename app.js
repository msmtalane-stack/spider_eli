(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const CORE_URL = "https://eli-core.msmtalane.workers.dev";
  const STORE = "eli-v1";
  const defaults = { apiUrl: CORE_URL, memories: [], messages: [], echoScans: [], savedLocations: [], offlineQueue: [], trainingCoach: null, liveWorkshop: null, voiceEnabled: true, ownerBiometricRequired: false, ownerVoiceProfile: null, modelTested: false, modelLastStatus: "untested", modelLastTestAt: 0, voiceQuotaBlocked: false, voiceQuotaNextProbeAt: 0, handsFreeEnabled: false, voiceConversationEnabled: false, silentExecutionEnabled: true, cameraAnalysisEnabled: false, avatarEnabled: false, hiddenButtons: [], blankScreen: false, conciseReplies: true, proactiveStart: true, appLaunchEnabled: true };
  let state = { ...defaults, ...load() };
  // ELI uses one canonical production core. Ignore stale/custom URLs saved by older builds.
  state.apiUrl = CORE_URL;
  if (!Array.isArray(state.messages)) state.messages = [];
  if (!Array.isArray(state.avatarMessages)) state.avatarMessages = [];
  if (!Array.isArray(state.memories)) state.memories = [];
  if (!Array.isArray(state.echoScans)) state.echoScans = [];
  if (!Array.isArray(state.savedLocations)) state.savedLocations = [];
  if (!Array.isArray(state.offlineQueue)) state.offlineQueue = [];
  if (state.trainingCoach && (typeof state.trainingCoach !== "object" || typeof state.trainingCoach.discipline !== "string")) state.trainingCoach = null;
  if (state.liveWorkshop && typeof state.liveWorkshop !== "object") state.liveWorkshop = null;
  if (typeof state.voiceEnabled !== "boolean") state.voiceEnabled = true;
  if (typeof state.ownerBiometricRequired !== "boolean") state.ownerBiometricRequired = false;
  if (typeof state.voiceQuotaBlocked !== "boolean") state.voiceQuotaBlocked = false;
  if (!Number.isFinite(Number(state.voiceQuotaNextProbeAt))) state.voiceQuotaNextProbeAt = 0;
  if (typeof state.silentExecutionEnabled !== "boolean") state.silentExecutionEnabled = true;
  if (typeof state.handsFreeEnabled !== "boolean") state.handsFreeEnabled = false;
  if (typeof state.cameraAnalysisEnabled !== "boolean") state.cameraAnalysisEnabled = false;
  if (typeof state.avatarEnabled !== "boolean") state.avatarEnabled = false;
  if (!Array.isArray(state.hiddenButtons)) state.hiddenButtons = [];
  // One-time speech recovery: keep assistant speech independent from UI click sounds.
  if (!state.speechRestoreV3) {
    state.voiceEnabled = true;
    state.buttonSoundsEnabled = false;
    state.soundSettingsSeparated = true;
    state.speechRestoreV3 = true;
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {}
  }
  // Temporary user-requested mute: keep microphone input and command recognition active.
  if (!state.speechRestoreV4) {
    state.voiceEnabled = false;
    state.speechRestoreV4 = true;
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (_) {}
  }
  if (typeof state.buttonSoundsEnabled !== "boolean") state.buttonSoundsEnabled = false;

  let stream = null;
  let facing = "environment";
  let selectedCameraDeviceId = "";
  let availableCameraDevices = [];
  let visionTimer = null;
  let visionTask = "general";
  let visionEpoch = 0;
  let analyzing = false;
  let lastObservation = "";
  let recognition = null;
  let recognitionRetryTimer = null;
  let recognitionRetryAttempt = 0;
  let recognitionCommitTimer = null;
  let recognitionCaptureParts = [];
  let recognitionLastSegment = "";
  const RECOGNITION_END_SILENCE_MS = 950;
  let lastVoiceTranscript = "";
  let lastVoiceTranscriptAt = 0;
  let avatarRecognition = null;
  let avatarRecognitionRetryTimer = null;
  let avatarListeningWanted = false;
  let lastAvatarVoiceTranscript = "";
  let lastAvatarVoiceTranscriptAt = 0;
  let listeningWanted = false;
  let realtimeLivePeer = null;
  let realtimeLiveMedia = null;
  let realtimeLiveAudio = null;
  let realtimeLiveChannel = null;
  let realtimeLiveActive = false;
  let realtimeLiveConnecting = false;
  let realtimeLiveSpeaking = false;
  const realtimeLiveTranscripts = new Map();
  let nativeWakeActive = false;
  let nativeConversationActive = false;
  let nativeWakeListener = null;
  let nativeBargeInListener = null;
  let nativeBargeInDetected = false;
  let nativeWakeHandling = false;
  let nativeVoiceTurn = false;
  let lastNativeWakeId = 0;
  const nativeWakeQueue = [];
  const nativeWakeQueuedIds = new Set();
  let nativeOneShotActive = false;
  let speechActive = false;
  let speechToken = 0;
  let currentSpeechText = "";
  let sending = false;
  let currentRequestWantsResponse = false;
  let pendingAction = null;
  let blankMode = false;
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordingStream = null;
  let lastPhotoCanvas = null;
  let cameraDigitalZoom = 1;
  let nightVisionEnabled = false;
  let trackingMode = false;
  let trackingActive = false;
  let trackingMissCount = 0;
  const TRACKING_MAX_CONSECUTIVE_MISSES = 5;
  let trackingTimer = null;
  let trackingTemplate = null;
  let trackingBox = null;
  let trackingFrameCanvas = null;
  let pendingVisionTargets = [];
  let pendingCameraMapObservations = [];
  const buttonNames = {
    "ارسال": "sendButton", "میکروفون": "voiceButton", "صدا": "stopSpeaking",
    "تنظیمات": "settingsButton", "دوربین": "cameraStart", "خاموش کردن دوربین": "cameraStop",
    "تعویض دوربین": "cameraSwitch", "عکس": "takePhoto", "ثبت تصویر": "takePhoto"
  };

  function normalizeEliCommand(value) {
    const normalizer = window.ELICommandNormalizer;
    if (normalizer && typeof normalizer.normalize === "function") return normalizer.normalize(value);
    return String(value || "").replace(/[يى]/g, "ی").replace(/ك/g, "ک")
      .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[\u200c\u200f]/g, "").replace(/[؟?!.،,؛;]+$/g, "")
      .replace(/\s+/g, " ").trim();
  }

  function load() {
    try {
      const current = localStorage.getItem(STORE);
      if (current) return JSON.parse(current);
      for (const key of ["spider-eli-v3", "spider-eli-v2", "spider-eli-v1"]) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const old = JSON.parse(raw);
        const migrated = { ...old, apiUrl: old.apiUrl || CORE_URL,
          memories: Array.isArray(old.memories) ? old.memories : [],
          messages: Array.isArray(old.messages) ? old.messages : [],
          legacySettings: old.settings || {} };
        localStorage.setItem(STORE, JSON.stringify(migrated));
        return migrated;
      }
    } catch (error) { console.warn("ELI storage read:", error); }
    return {};
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); return true; }
    catch (_) { setMessage("حافظه گوشی پر شده است؛ از داده‌های پژواک خروجی پشتیبان بگیر و پوشه‌های غیرضروری را حذف کن."); return false; }
  }
  // Raw ECHO waveforms live in IndexedDB, separate from localStorage.
  const ECHO_DB_NAME = "eli-echo-waveforms-v1";
  const ECHO_DB_STORE = "captures";
  function openEchoDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("حافظه IndexedDB در این مرورگر در دسترس نیست."));
      const request = indexedDB.open(ECHO_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ECHO_DB_STORE)) db.createObjectStore(ECHO_DB_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("باز کردن حافظه موج خام ناموفق بود."));
    });
  }
  async function saveEchoWaveforms(id, waveforms, metadata) {
    const db = await openEchoDatabase();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ECHO_DB_STORE, "readwrite");
        tx.objectStore(ECHO_DB_STORE).put({ id, savedAt: new Date().toISOString(), metadata, waveforms: waveforms.map(samples => new Float32Array(samples)) });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("ذخیره موج خام ناموفق بود."));
        tx.onabort = () => reject(tx.error || new Error("ذخیره موج خام لغو شد."));
      });
    } finally { db.close(); }
  }
  async function readEchoWaveforms() {
    const db = await openEchoDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(ECHO_DB_STORE, "readonly");
        const request = tx.objectStore(ECHO_DB_STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("خواندن موج‌های خام ناموفق بود."));
      });
    } finally { db.close(); }
  }
  // Keep raw ECHO data aligned with the 50 scans retained in local history.
  // Delete only orphaned waveform records; never touch scans still referenced by history.
  async function pruneEchoWaveforms(retainedScans) {
    const keep = new Set((Array.isArray(retainedScans) ? retainedScans : [])
      .map(scan => scan && scan.rawDataSaved && scan.rawDataId)
      .filter(id => typeof id === "string" && id));
    const db = await openEchoDatabase();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ECHO_DB_STORE, "readwrite");
        const store = tx.objectStore(ECHO_DB_STORE);
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (!keep.has(cursor.value && cursor.value.id)) cursor.delete();
          cursor.continue();
        };
        request.onerror = () => reject(request.error || new Error("خواندن فهرست موج‌های قدیمی ناموفق بود."));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("پاک‌سازی موج‌های قدیمی ناموفق بود."));
        tx.onabort = () => reject(tx.error || new Error("پاک‌سازی موج‌های قدیمی لغو شد."));
      });
    } finally { db.close(); }
  }
  async function deleteEchoWaveforms(ids) {
    const targets=[...new Set((Array.isArray(ids)?ids:[ids]).filter(id=>typeof id==="string"&&id))];
    if(!targets.length)return;
    const db=await openEchoDatabase();
    try{
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(ECHO_DB_STORE,"readwrite"),store=tx.objectStore(ECHO_DB_STORE);
        targets.forEach(id=>store.delete(id));
        tx.oncomplete=resolve;
        tx.onerror=()=>reject(tx.error||new Error("حذف فایل موج خام ناموفق بود."));
        tx.onabort=()=>reject(tx.error||new Error("حذف فایل موج خام لغو شد."));
      });
    }finally{db.close();}
  }

  async function importEchoWaveforms(captures) {
    if (!Array.isArray(captures)) throw new Error("ساختار موج‌های خام پشتیبان معتبر نیست.");
    if (!captures.length) return 0;
    if (captures.length > 100) throw new Error("تعداد ثبت‌های موج خام در پشتیبان بیش از حد مجاز است.");
    const normalized = captures.map((item, index) => {
      if (!item || typeof item.id !== "string" || !item.id || !Array.isArray(item.waveforms)) {
        throw new Error("ساختار ثبت موج خام شماره " + (index + 1) + " معتبر نیست.");
      }
      const waveforms = item.waveforms.map(samples => {
        if (!Array.isArray(samples) || samples.length > 2000000) throw new Error("اندازه شکل موج در پشتیبان معتبر نیست.");
        const values = samples.map(Number);
        if (!values.every(Number.isFinite)) throw new Error("داده غیرعددی در شکل موج پشتیبان وجود دارد.");
        return new Float32Array(values);
      });
      return { id: item.id, savedAt: item.savedAt || new Date().toISOString(), metadata: item.metadata || {}, waveforms };
    });
    const db = await openEchoDatabase();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(ECHO_DB_STORE, "readwrite");
        const store = tx.objectStore(ECHO_DB_STORE);
        normalized.forEach(item => store.put(item));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("بازیابی موج‌های خام ناموفق بود."));
        tx.onabort = () => reject(tx.error || new Error("بازیابی موج‌های خام لغو شد."));
      });
    } finally { db.close(); }
    return normalized.length;
  }
  function downloadEchoFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = filename; link.style.display = "none";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  async function exportEchoRawJson() {
    try {
      const captures = await readEchoWaveforms();
      const payload = {
        format: "ELI-ECHO-RAW-v1", exportedAt: new Date().toISOString(),
        note: "Raw microphone waveforms and capture metadata; not proof of internal objects.",
        scans: state.echoScans || [],
        captures: captures.map(item => ({ id: item.id, savedAt: item.savedAt, metadata: item.metadata, waveforms: item.waveforms.map(samples => Array.from(samples)) }))
      };
      downloadEchoFile("eli-echo-raw-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json", JSON.stringify(payload), "application/json;charset=utf-8");
      $("echoStatus").textContent = "پشتیبان JSON آماده شد: " + captures.length + " ثبت موج خام.";
    } catch (error) { $("echoStatus").textContent = "خروجی JSON ناموفق بود: " + error.message; }
  }
  function exportEchoDiagnosticsCsv() {
    const rows = [["scan_timestamp","session_id","folder_name","pulse_count","archived_at","angle","orientation_alpha_deg","orientation_beta_deg","orientation_gamma_deg","orientation_absolute","pulse","sample_rate_hz","sample_count","capture_start_offset_ms","timing_source","noise_window_start_ms","noise_window_end_ms","active_window_start_ms","active_window_end_ms","direct_correlation","direct_offset_error_ms","secondary_correlation","secondary_candidate","secondary_delay_ms","signal_rms","noise_rms","active_rms","peak","snr_db","clip_rate","motion_stable","motion_sensor_available","motion_sample_count","motion_acceleration_source","motion_max_linear_acceleration","motion_max_rotation_rate","motion_stable_duration_ms","motion_reason","quality","gate_status","gate_reasons","gate_warnings","angle_usable","delayed_correlation","delay_ms"]];
    (state.echoScans || []).forEach(scan => (scan.pulseDiagnostics || []).forEach((pulse, index) => {
      const metric = (scan.echoMetrics || [])[index] || {};
      const orientation=scan.orientation||{};
      const gate=scan.pulseQuality?.pulses?.[index]||{};rows.push([scan.timestamp||"",scan.sessionId||"",scan.folderName||"",scan.pulseCount??(scan.pulseDiagnostics||[]).length,scan.archivedAt||"",scan.angle??"",orientation.alpha??"",orientation.beta??"",orientation.gamma??"",orientation.absolute??"",pulse.pulse??index+1,scan.sampleRate||"",pulse.sampleCount??"",pulse.captureStartOffsetMs??"",pulse.timingSource||"",pulse.noiseWindowMs?.[0]??"",pulse.noiseWindowMs?.[1]??"",pulse.activeWindowMs?.[0]??"",pulse.activeWindowMs?.[1]??"",pulse.directCorrelation??metric.direct??"",metric.directOffsetErrorMs??"",pulse.secondaryCorrelation??metric.delayed??"",pulse.secondaryCandidate??metric.resolved??"",pulse.secondaryDelayMs??metric.delayMs??"",pulse.signalRms??"",pulse.noiseRms??"",pulse.activeRms??"",pulse.peak??"",pulse.snrDb??"",pulse.clipRate??"",pulse.motionStable??"",pulse.motionReport?.available??"",pulse.motionReport?.samples??"",pulse.motionReport?.accelerationSource||"",pulse.motionReport?.maxLinearAcceleration??"",pulse.motionReport?.maxRotationRate??"",pulse.motionReport?.stableDurationMs??"",pulse.motionReport?.reason||"",pulse.quality||"",gate.status||"",Array.isArray(gate.reasons)?gate.reasons.join(" | "):"",Array.isArray(gate.warnings)?gate.warnings.join(" | "):"",scan.pulseQuality?.usable??"",metric.delayed??"",metric.delayMs??""]);
    }));
    const csv = rows.map(row => row.map(value => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")).join("\r\n");
    downloadEchoFile("eli-echo-diagnostics-" + new Date().toISOString().replace(/[:.]/g, "-") + ".csv", "\uFEFF" + csv, "text/csv;charset=utf-8");
    $("echoStatus").textContent = "گزارش CSV شاخص‌های هر پالس آماده شد؛ شکل موج کامل در خروجی JSON قرار دارد.";
  }

  function status(value) { $("connectionStatus").textContent = value; syncRealtimeVoiceUI(); }
  function setMessage(value) { $("assistantMessage").textContent = value; }
  function showPanel(show) { $("settingsPanel").classList.toggle("hidden", !show); }
  let speechAudio = null;
  let speechAudioUrl = null;
  function stopSpeaking() {
    speechToken++;
    speechActive = false;
    if (speechAudio) { try { speechAudio.pause(); speechAudio.currentTime = 0; speechAudio.removeAttribute("src"); speechAudio.load(); } catch (_) {} speechAudio = null; }
    if (speechAudioUrl) { URL.revokeObjectURL(speechAudioUrl); speechAudioUrl = null; }
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (_) {}
    $("eliAvatarScene")?.classList.remove("is-speaking");
    if ($("avatarStatus")) $("avatarStatus").textContent = "الی آماده گفت‌وگو است.";
    if (listeningWanted && !nativeWakeActive) startRecognition();
  }
  function setVoiceEnabled(enabled) {
    state.voiceEnabled = Boolean(enabled);
    save();
    const control = $("voiceEnabled");
    if (control) control.checked = state.voiceEnabled;
    if (!state.voiceEnabled) {
      // Mute output only. Keep voice input available so the user can say the wake command.
      stopSpeaking();
      if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "پاسخ صوتی خاموش است؛ می‌توانی همچنان فرمان صوتی بدهی.";
    }
  }
  function persianSpeechText(value) {
    // Keep on-screen answers intact, but speak Persian-only text.
    return String(value || "")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/[A-Za-z][A-Za-z0-9._:/-]*/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([،؛.!؟])/g, "$1")
      .trim();
  }
  function splitSpeechText(value, max = 800) {
    const clean = persianSpeechText(value);
    if (!clean) return [];
    const sentences = clean.match(/[^.!؟?\n]+[.!؟?]?|\n+/g) || [clean];
    const chunks = []; let part = "";
    for (const sentence of sentences) {
      const next = (part + " " + sentence).trim();
      if (next.length > max && part) { chunks.push(part); part = sentence.trim(); }
      else part = next;
      while (part.length > max) { chunks.push(part.slice(0, max)); part = part.slice(max).trim(); }
    }
    if (part) chunks.push(part);
    return chunks;
  }
  function nativeSpeak(text, token) {
    return new Promise(resolve => {
      if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return resolve(false);
      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "fa-IR"; utterance.rate = 0.94; utterance.pitch = 1.03; utterance.volume = 1;
        const voices = synth.getVoices();
        const faVoice = voices.find(v => /^fa([-_]|$)/i.test(v.lang)) || voices.find(v => /persian|farsi|فارسی/i.test(v.name));
        // Never fall back to an arbitrary system voice: that can read Persian as English.
        if (!faVoice) return resolve(false);
        utterance.voice = faVoice;
        let settled = false, timer = null;
        const finish = ok => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(ok && token === speechToken);
        };
        utterance.onstart = () => {
          if (token === speechToken) {
            $("eliAvatarScene")?.classList.add("is-speaking");
            if ($("avatarStatus")) $("avatarStatus").textContent = "الی در حال صحبت است...";
          }
        };
        utterance.onend = () => finish(true);
        utterance.onerror = () => finish(false);
        synth.resume();
        synth.speak(utterance);
        timer = setTimeout(() => {
          if (!settled && token === speechToken) {
            finish(false);
            try { synth.cancel(); } catch (_) {}
          }
        }, Math.min(90000, Math.max(20000, text.length * 90)));
      } catch (error) { console.warn("ELI native TTS:", error); resolve(false); }
    });
  }
  async function serverSpeak(text, token) {
    const data = await coreRequest("/api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: "Kore" }) }, 45000);
    if (!data.audio || token !== speechToken) return false;
    const raw = atob(data.audio), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const mime = String(data.mimeType || "audio/wav").toLowerCase();
    let audioBlob;
    if (mime.includes("l16") || mime.includes("audio/pcm")) {
      // Gemini TTS returns raw 16-bit mono PCM; wrap it in a WAV container for mobile browsers.
      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const wav = new ArrayBuffer(44 + bytes.length);
      const view = new DataView(wav);
      const write = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
      write(0, "RIFF"); view.setUint32(4, 36 + bytes.length, true); write(8, "WAVE");
      write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
      view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, bytes.length, true);
      new Uint8Array(wav, 44).set(bytes);
      audioBlob = new Blob([wav], { type: "audio/wav" });
    } else {
      audioBlob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
    }
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    speechAudioUrl = audioUrl;
    speechAudio = audio;
    audio.preload = "auto"; audio.playsInline = true;
    // Keep browser playback on the normal media output path and improve quiet TTS
    // without changing microphone capture or the native Voice Chat lifecycle.
    audio.volume = 1;
    let speechGainContext = null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        speechGainContext = new AudioContextClass();
        const source = speechGainContext.createMediaElementSource(audio);
        const compressor = speechGainContext.createDynamicsCompressor();
        compressor.threshold.value = -20;
        compressor.knee.value = 16;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.22;
        const gain = speechGainContext.createGain();
        gain.gain.value = 1.35;
        source.connect(compressor);
        compressor.connect(gain);
        gain.connect(speechGainContext.destination);
        if (speechGainContext.state === "suspended") await speechGainContext.resume();
      }
    } catch (audioRouteError) {
      console.warn("ELI speaker gain enhancement unavailable; using standard media playback:", audioRouteError);
      try { await speechGainContext?.close(); } catch (_) {}
      speechGainContext = null;
    }
    if ($("avatarStatus")) $("avatarStatus").textContent = "الی در حال صحبت است...";
    $("eliAvatarScene")?.classList.add("is-speaking");
    const ended = new Promise((resolve, reject) => {
      audio.onended = resolve;
      audio.onerror = () => reject(new Error("فایل صوتی پخش نشد."));
      audio.onpause = () => { if (token !== speechToken) resolve(); };
    });
    try {
      await audio.play();
      await ended;
      return token === speechToken;
    } finally {
      audio.onended = null; audio.onerror = null; audio.onpause = null;
      if (speechAudio === audio) speechAudio = null;
      if (speechAudioUrl === audioUrl) {
        URL.revokeObjectURL(audioUrl);
        speechAudioUrl = null;
      }
    }
  }
  function normalizeSpeech(value) {
    return String(value || "").toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "").replace(/[،؛:!?؟.,\s]+/g, " ").trim();
  }
  function isLikelyEcho(transcript) {
    if (!speechActive || !currentSpeechText) return false;
    const heard = normalizeSpeech(transcript), spoken = normalizeSpeech(currentSpeechText);
    if (!heard || !spoken) return false;
    if (spoken.includes(heard) || heard.includes(spoken)) return true;
    const wordsA = new Set(heard.split(" ")), wordsB = new Set(spoken.split(" "));
    let overlap = 0;
    for (const word of wordsA) if (wordsB.has(word)) overlap++;
    return overlap / Math.max(1, Math.min(wordsA.size, wordsB.size)) >= 0.6;
  }
  function persianOnlySpeech(value) {
    return String(value || "")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/\b[A-Za-z][A-Za-z0-9._+/#:-]*\b/g, " ")
      .replace(/[_*#~]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function notifyNativeVoiceQuota(available) {
    const plugin = nativeWakePlugin();
    if (!plugin || typeof plugin.setVoiceQuotaState !== "function") return;
    Promise.resolve(plugin.setVoiceQuotaState({ available: Boolean(available) })).catch(error => {
      console.warn("ELI voice quota notification:", error);
    });
  }
  function clearSpeechAfterQuota() {
    speechActive = false;
    currentSpeechText = "";
    $("eliAvatarScene")?.classList.remove("is-speaking");
    if (listeningWanted && !nativeWakeActive && !recognition && !recognitionRetryTimer) startRecognition();
    updateMic();
  }
  async function speakText(value) {
    const spokenText = persianOnlySpeech(value);
    if (!spokenText) return;
    const token = ++speechToken;
    speechActive = true;
    syncRealtimeVoiceUI();
    // Keep the microphone active during TTS so the user can interrupt Eli.
    if (listeningWanted && !recognition && !nativeWakeActive) startRecognition();
    for (const chunk of splitSpeechText(spokenText)) {
      if (token !== speechToken) return;
      currentSpeechText = chunk;
      if (nativeConversationActive) {
        const plugin = nativeWakePlugin();
        if (plugin && typeof plugin.monitorReply === "function") {
          Promise.resolve(plugin.monitorReply({ text: chunk })).catch(error => {
            status("شنود هنگام پاسخ فعال نشد: " + (error?.message || "خطای سرویس گفتار"));
          });
        }
      }
      const quotaWasBlocked = state.voiceQuotaBlocked === true;
      const nextQuotaProbeAt = Number(state.voiceQuotaNextProbeAt || 0);
      if (quotaWasBlocked && Date.now() < nextQuotaProbeAt) {
        if ($("avatarStatus")) $("avatarStatus").textContent = "پاسخ متنی فعال است؛ بررسی دوباره سهمیه در فرصت بعدی انجام می‌شود.";
        clearSpeechAfterQuota();
        return;
      }
      let cloudPlayed = false;
      try {
        cloudPlayed = await serverSpeak(chunk, token);
        if (quotaWasBlocked && cloudPlayed) {
          state.voiceQuotaBlocked = false;
          state.voiceQuotaNextProbeAt = 0;
          save();
          notifyNativeVoiceQuota(true);
          status("سهمیه پاسخ صوتی برگشت؛ صدای فارسی دوباره فعال شد.");
        }
      } catch (error) {
        const detail = String(error?.message || error || "");
        console.warn("ELI cloud TTS fallback:", error);
        if (isQuotaOrRateLimitError(error)) {
          const firstQuotaFailure = state.voiceQuotaBlocked !== true;
          state.voiceQuotaBlocked = true;
          state.voiceQuotaNextProbeAt = Date.now() + 15 * 60 * 1000;
          save();
          if (firstQuotaFailure) notifyNativeVoiceQuota(false);
          const notice = "سرویس گفتار درخواست را با محدودیت نرخ یا سهمیه رد کرده است؛ پاسخ متنی فعال می‌ماند تا سرویس دوباره اجازه پاسخ بدهد.";
          status(notice);
          if ($("avatarStatus")) $("avatarStatus").textContent = "پاسخ متنی فعال است؛ منتظر بازگشت سهمیه صدا.";
          clearSpeechAfterQuota();
          return;
        }
        if (quotaWasBlocked) {
          state.voiceQuotaNextProbeAt = Date.now() + 15 * 60 * 1000;
          save();
          clearSpeechAfterQuota();
          return;
        }
      }
      if (token !== speechToken) return;
      if (quotaWasBlocked && !cloudPlayed) {
        state.voiceQuotaNextProbeAt = Date.now() + 15 * 60 * 1000;
        save();
        clearSpeechAfterQuota();
        return;
      }
      if (!cloudPlayed) {
        const fallbackPlayed = await nativeSpeak(chunk, token);
        if (!fallbackPlayed) {
          if ($("avatarStatus")) $("avatarStatus").textContent = "صدای فارسی در دسترس نیست؛ موتور گفتار گوشی را بررسی کن.";
          status("پخش صدا ناموفق بود؛ اتصال و صدای گوشی را بررسی کن.");
          speechActive = false;
          currentSpeechText = "";
          $("eliAvatarScene")?.classList.remove("is-speaking");
          syncRealtimeVoiceUI();
          return;
        }
      }
    }
    if (token === speechToken) {
      currentSpeechText = "";
      speechActive = false;
      $("eliAvatarScene")?.classList.remove("is-speaking");
      if ($("avatarStatus")) $("avatarStatus").textContent = "الی آماده گفت‌وگو است.";
      if (listeningWanted && !nativeWakeActive && !recognition && !recognitionRetryTimer) startRecognition();
      syncRealtimeVoiceUI();
    }
  }
  function say(value, speak = true, display = true) {
    const text = String(value || "");
    // Silent execution is the default: suppress routine success chatter, never explicit replies or errors/confirmations.
    if (state.silentExecutionEnabled !== false && !currentRequestWantsResponse && speak) return;
    setAvatarEmotion(text);
    if (display) setMessage(text);
    if (!speak || !state.voiceEnabled || !text.trim()) return;
    // Speech output is best-effort only: a TTS/network/audio failure must never
    // reject the command path or prevent the next microphone turn.
    Promise.resolve().then(() => speakText(text)).catch(error => {
      speechActive = false;
      currentSpeechText = "";
      $("eliAvatarScene")?.classList.remove("is-speaking");
      if ($("avatarStatus")) $("avatarStatus").textContent = "پاسخ متنی فعال است؛ خروجی صوتی در دسترس نیست.";
      status("فرمان پردازش شد؛ پخش صدا ناموفق بود: " + String(error?.message || error || "خطای صوتی").slice(0, 120));
      syncRealtimeVoiceUI();
    });
  }
  // Bridge device-brain replies into ELI's existing response pipeline.
  // Voice Chat and wake-word services are deliberately not modified.
  window.eliDeviceBrainReply = message => say(String(message || ""), state.silentExecutionEnabled === false || currentRequestWantsResponse, true);
  window.eliDeviceBrainConfirm = (label, action) => {
    pendingAction = { label: String(label || "عملیات حساس"), run: action };
    updatePendingConfirmation();
  };
  // Dynamic screen plans pause at sensitive steps and await a spoken decision.
  window.eliScreenAgentConfirm = (label, action) => new Promise((resolve, reject) => {
    const actionLabel = String(label || "عملیات حساس");
    const needsDeviceIdentity = /حذف|پاک|ارسال|انتشار|پرداخت|خرید|لغو اشتراک|تغییر رمز|رمز عبور|delete|send|publish|pay|purchase|unsubscribe|password/i.test(actionLabel);
    pendingAction = {
      label: actionLabel,
      requiresBiometric: needsDeviceIdentity,
      run: async () => {
        try { const result = await action(); resolve(result); return result; }
        catch (error) { reject(error); throw error; }
      },
      cancel: () => reject(new Error("کاربر اجرای این گام را لغو کرد."))
    };
    updatePendingConfirmation();
    const announceApproval = () => {
      if (speechActive) { setTimeout(announceApproval, 250); return; }
      say("برای ادامه این گام بگو «الی، تأیید»؛ برای توقف بگو «الی، لغو». نیازی به لمس صفحه نیست.");
    };
    setTimeout(announceApproval, 900);
  });
  window.eliRunScreenPlan = async plan => {
    if (!window.ELIScreenAgent) throw new Error("موتور درک صفحه بارگیری نشده است.");
    const result = await window.ELIScreenAgent.run(plan);
    say("مأموریت صفحه با موفقیت تمام شد؛ "+result.completedSteps+" گام اجرا و بررسی شد.");
    return result;
  };

  function testVoice() {
    if (!state.voiceEnabled) { say("ابتدا صدای الی را در تنظیمات فعال کن.", false); return; }
    const sample = "سلام، من الی هستم. صدای من فعاله و آماده‌ام باهات صحبت کنم.";
    setMessage(sample);
    setAvatarEmotion(sample);
    // Exercise the exact same cloud-first Persian voice pipeline used in real replies.
    speakText(sample);
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }

  let avatarVisionTimer = null;
  let avatarDetector = null;
  function setAvatarEmotion(message) {
    const scene = $("eliAvatarScene");
    if (!scene) return;
    const value = String(message || "");
    const rules = [
      ["excited", /ذوق|هیجان|وای|باورم نمیشه|چه عالی/],
      ["love", /دوستت دارم|عاشقتم|عزیزم|قربونت/],
      ["crying", /گریه|اشکم|دلم شکست|خیلی ناراحتم/],
      ["worried", /نگران|میترسم|خطر|مواظب|نگرانم/],
      ["thinking", /فکر کنم|بذار فکر|بررسی کنم|تحلیل|مطمئن نیستم/],
      ["doubt", /شک دارم|شاید|بعید|مطمئنی|درسته؟/],
      ["shy", /خجالت|خجالت میکشم|وای نه/],
      ["happy", /عالی|خوشحال|آفرین|ممنون|خوبه|خوبم|مرسی/],
      ["sad", /ناراحت|قهر|دلخور|متأسف|متاسف/],
      ["angry", /عصبانی|دعوا|بس کن|نه دیگه/],
      ["surprised", /چی؟|واقعاً|جدی|عجب|تعجب/],
      ["playful", /شیطون|شوخی|ناز|بامزه/],
      ["curious", /چطور|چرا|چه جوری|کجا|چی هست/]
    ];
    const match = rules.find(([, pattern]) => pattern.test(value));
    const mood = match ? match[0] : "calm";
    scene.classList.remove("mood-calm","mood-happy","mood-sad","mood-angry","mood-surprised","mood-playful","mood-excited","mood-love","mood-crying","mood-worried","mood-thinking","mood-doubt","mood-shy","mood-curious");
    scene.classList.add("mood-" + mood);
    if ($("avatarStatus")) {
      const labels = {excited:"الی هیجان‌زده است!",love:"الی با محبت نگاه می‌کند.",crying:"حالت ناراحتی فعال است.",worried:"الی نگران است.",thinking:"الی در حال فکر کردن است.",doubt:"الی با تردید نگاه می‌کند.",shy:"الی کمی خجالتی شده.",happy:"الی خوشحال است.",sad:"الی ناراحت است.",angry:"الی اخم کرده است.",surprised:"الی تعجب کرده است.",playful:"الی شیطنت می‌کند.",curious:"الی کنجکاو شده.",calm:"الی آماده گفت‌وگو است."};
      $("avatarStatus").textContent = labels[mood];
    }
  }
  function setEliTheme(theme, announce = true) {
    const allowed = ["blue","purple","emerald","rose","amber"];
    const selected = allowed.includes(theme) ? theme : "blue";
    document.documentElement.dataset.eliTheme = selected;
    state.theme = selected; save();
    const names = {blue:"آبی",purple:"بنفش",emerald:"سبز",rose:"صورتی",amber:"کهربایی"};
    if (announce) say("رنگ برنامه به تم " + names[selected] + " تغییر کرد.");
  }
  function setMaskMode(enabled) {
    const root = document.documentElement;
    if (enabled) {
      openAvatar();
      root.classList.add("eli-mask-mode");
      $("eliAvatarPanel")?.classList.remove("avatar-floating");
      say("حالت نمایش ماسک فعال شد. برای خروج بگو «الی، خروج از حالت ماسک».");
    } else {
      root.classList.remove("eli-mask-mode");
      closeAvatar();
      say("به حالت عادی برگشتم.");
    }
  }
  function setAvatarFloating(floating) {
    const panel = $("eliAvatarPanel");
    if (!panel) return;
    if (floating) {
      panel.classList.remove("hidden");
      panel.classList.add("avatar-floating");
      state.avatarEnabled = true; save();
      say("تصویر الی به حالت شناور در پس‌زمینه رفت.");
    } else {
      panel.classList.remove("avatar-floating");
      if (panel.classList.contains("hidden")) panel.classList.remove("hidden");
      say("تصویر الی به حالت بزرگ برگشت.");
    }
  }
  function openAvatar() {
    $("eliAvatarPanel")?.classList.remove("hidden");
    $("eliAvatarPanel")?.classList.remove("avatar-floating");
    $("settingsPanel")?.classList.add("hidden");
    state.avatarEnabled = true; save();
    setAvatarEmotion("الی آماده است");
  }
  function closeAvatar() {
    document.documentElement.classList.remove("eli-mask-mode");
    $("eliAvatarPanel")?.classList.add("hidden");
    $("eliAvatarPanel")?.classList.remove("avatar-floating");
    state.avatarEnabled = false; save();
    stopAvatarVision();
  }
  function stopAvatarVision() {
    if (avatarVisionTimer) clearInterval(avatarVisionTimer);
    avatarVisionTimer = null;
    if ($("avatarStatus")) $("avatarStatus").textContent = "دیدن محیط خاموش است.";
  }
  async function startAvatarVision() {
    try {
      if (!stream) await startCamera();
      if (!stream) {
        if ($("avatarStatus")) $("avatarStatus").textContent = "برای دیدن چهره، ابتدا اجازه دوربین لازم است.";
        return;
      }
      const preview = $("avatarSelfPreview");
      if (preview) {
        preview.srcObject = stream;
        await preview.play().catch(() => {});
      }
      if (!("FaceDetector" in window)) {
        if ($("avatarStatus")) $("avatarStatus").textContent = "تصویر دوربین فعال است؛ تشخیص خودکار چهره در این مرورگر پشتیبانی نمی‌شود.";
        return;
      }
      avatarDetector = new FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      stopAvatarVision();
      if ($("avatarStatus")) $("avatarStatus").textContent = "در حال بررسی تصویر دوربین روی گوشی...";
      avatarVisionTimer = setInterval(async () => {
        if (!stream || !preview?.videoWidth || !avatarDetector) return;
        try {
          const faces = await avatarDetector.detect(preview);
          if ($("avatarStatus")) $("avatarStatus").textContent = faces.length ? "چهره‌ای در تصویر دیده شد؛ الی آماده گفت‌وگو است." : "دوربین فعال است؛ هنوز چهره‌ای در کادر نیست.";
        } catch (_) {
          if ($("avatarStatus")) $("avatarStatus").textContent = "تحلیل چهره در این دستگاه در دسترس نیست.";
          stopAvatarVision();
        }
      }, 1200);
    } catch (error) {
      if ($("avatarStatus")) $("avatarStatus").textContent = "فعال‌سازی دوربین ناموفق بود: " + (error.message || "خطا");
    }
  }
  function vibrateMicOpened() {
    try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate([45, 65, 45]); } catch (_) {}
  }
  function scheduleAvatarRecognitionRestart(delay = 650) {
    if (avatarRecognitionRetryTimer) clearTimeout(avatarRecognitionRetryTimer);
    avatarRecognitionRetryTimer = setTimeout(() => {
      avatarRecognitionRetryTimer = null;
      if (!avatarListeningWanted) return;
      if (sending) { scheduleAvatarRecognitionRestart(350); return; }
      startAvatarRecognition();
    }, delay);
  }
  function startAvatarRecognition() {
    if (!avatarListeningWanted || avatarRecognition || sending) return false;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      avatarListeningWanted = false;
      if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود؛ از کادر نوشتن استفاده کن.";
      if ($("avatarVoiceButton")) { $("avatarVoiceButton").classList.remove("listening"); $("avatarVoiceButton").textContent = "🎙"; }
      return false;
    }
    try {
      const current = new SpeechRecognition();
      avatarRecognition = current;
      current.lang = "fa-IR";
      current.interimResults = true;
      current.continuous = true;
      current.maxAlternatives = 1;
      if ($("avatarVoiceButton")) { $("avatarVoiceButton").classList.add("listening"); $("avatarVoiceButton").textContent = "■"; }
      if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "گفتگوی صوتی پیوسته فعال است؛ صحبت کن...";
      current.onstart = () => vibrateMicOpened();
      current.onresult = event => {
        let finalTranscript = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = String(result[0]?.transcript || "").trim();
          if (!transcript) continue;
          if (!result.isFinal) {
            if (speechActive && transcript.length >= 10 && !isLikelyEcho(transcript)) stopSpeaking();
            continue;
          }
          if (isLikelyEcho(transcript)) continue;
          finalTranscript = transcript;
          break;
        }
        if (!finalTranscript) return;
        const normalized = normalizeSpeech(finalTranscript);
        const now = Date.now();
        if (normalized && normalized === lastAvatarVoiceTranscript && now - lastAvatarVoiceTranscriptAt < 1800) return;
        lastAvatarVoiceTranscript = normalized;
        lastAvatarVoiceTranscriptAt = now;
        stopSpeaking();
        current.stop();
        ask(finalTranscript, "avatar");
      };
      current.onerror = event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") {
          avatarListeningWanted = false;
          if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "مجوز میکروفون یا سرویس گفتار در دسترس نیست.";
        } else if ($("avatarChatStatus")) {
          $("avatarChatStatus").textContent = "اتصال صدا ناپایدار است؛ تلاش برای اتصال دوباره...";
        }
      };
      current.onend = () => {
        if (avatarRecognition === current) avatarRecognition = null;
        if ($("avatarVoiceButton")) {
          $("avatarVoiceButton").classList.toggle("listening", avatarListeningWanted);
          $("avatarVoiceButton").textContent = avatarListeningWanted ? "■" : "🎙";
        }
        if (avatarListeningWanted) scheduleAvatarRecognitionRestart(650);
        else if ($("avatarChatStatus") && !sending) $("avatarChatStatus").textContent = "آماده گفت‌وگو با صدا یا متن.";
      };
      current.start();
      return true;
    } catch (error) {
      avatarRecognition = null;
      if (/not.?allowed|permission|denied/i.test(String(error?.message || error))) {
        avatarListeningWanted = false;
        if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "مجوز میکروفون داده نشده است.";
      } else {
        scheduleAvatarRecognitionRestart(900);
      }
      return false;
    }
  }
  function startAvatarVoice() {
    if (avatarListeningWanted) {
      avatarListeningWanted = false;
      if (avatarRecognitionRetryTimer) { clearTimeout(avatarRecognitionRetryTimer); avatarRecognitionRetryTimer = null; }
      const old = avatarRecognition;
      avatarRecognition = null;
      if (old) { old.onend = null; try { old.stop(); } catch (_) {} }
      if ($("avatarVoiceButton")) { $("avatarVoiceButton").classList.remove("listening"); $("avatarVoiceButton").textContent = "🎙"; }
      if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "گفتگوی صوتی متوقف شد.";
      return;
    }
    avatarListeningWanted = true;
    startAvatarRecognition();
  }
  function renderConversation() {
    const root = $("conversationHistory");
    if (!root) return;
    const messages = state.messages.slice(-35);
    root.innerHTML = messages.length ? messages.map(message =>
      `<div class="bubble ${message.role === "user" ? "user" : "eli"}"><small>${message.role === "user" ? "تو" : "الی"}</small><div>${escapeHtml(message.content)}</div></div>`
    ).join("") : '<div class="empty-state">هنوز گفت‌وگویی شروع نشده است.</div>';
    root.scrollTop = root.scrollHeight;
  }
  function renderAvatarConversation() {
    const root = $("avatarChatHistory");
    if (!root) return;
    const messages = state.avatarMessages.slice(-30);
    root.innerHTML = messages.length ? messages.map(message =>
      `<div class="bubble ${message.role === "user" ? "user" : "eli"}"><small>${message.role === "user" ? "تو" : "الی"}</small><div>${escapeHtml(message.content)}</div></div>`
    ).join("") : '<div class="avatar-chat-empty">گفتگو را با نوشتن پیام شروع کن.</div>';
    root.scrollTop = root.scrollHeight;
  }
  function syncNativeConversationContext() {
    const plugin = nativeWakePlugin();
    if (!plugin || !nativeWakeActive) return;
    const history = getConversationContext().slice(-12).map(item => ({
      role: item.role,
      content: String(item.content || "").slice(0, 1200)
    }));
    const memories = state.memories.slice(-12).map(item => String(item || "").slice(0, 500)).filter(Boolean);
    Promise.resolve(plugin.setConversationContext({ history, memories })).catch(() => {});
  }
  function addAvatarMessage(role, content) {
    state.avatarMessages.push({ role, content: String(content), time: Date.now() });
    state.avatarMessages = state.avatarMessages.slice(-60);
    save(); renderAvatarConversation(); syncNativeConversationContext();
  }
  function coreUrl(path) { return state.apiUrl.replace(/\/+$/, "") + path; }
  // Cloud history mirroring stays off until per-user authentication and isolation exist.
  // Conversation history and memory remain on this device and accompany chat requests.
  function syncChatMessage() { return; }
  async function coreRequest(path, options = {}, timeoutMs = 30000) {
    const method = String(options.method || "GET").toUpperCase();
    const maxAttempts = method === "GET" ? 2 : 1;
    let lastError;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(coreUrl(path), { ...options, cache: "no-store", mode: "cors", signal: controller.signal });
        const raw = await response.text();
        let data = {};
        try { data = raw ? JSON.parse(raw) : {}; }
        catch (_) { throw new Error("پاسخ هسته JSON معتبر نیست؛ نشانی هسته یا سرویس اشتباه است."); }
        if (!response.ok) {
          const error = new Error(data.error || data.message || ("HTTP " + response.status));
          error.status = response.status;
          error.code = String(data.code || "");
          error.upstreamStatus = Number(data.upstreamStatus || 0) || 0;
          error.quotaViolations = Array.isArray(data.quotaViolations) ? data.quotaViolations.slice(0, 8) : [];
          error.retryDelay = String(data.retryDelay || "").slice(0, 40);
          error.requestId = String(data.requestId || "").slice(0, 120);
          if (!(maxAttempts > 1 && attempt + 1 < maxAttempts && [502, 503, 504].includes(response.status))) throw error;
          lastError = error;
        } else return data;
      } catch (error) {
        lastError = error;
        const retryable = error instanceof TypeError || [502, 503, 504].includes(error.status);
        if (!retryable || attempt + 1 >= maxAttempts) {
          if (error?.name === "AbortError") throw new Error("پاسخ هسته در زمان تعیین‌شده نرسید.");
          if (error instanceof TypeError) throw new Error("ارتباط شبکه یا مجوز CORS برقرار نشد؛ اینترنت و نشانی هسته را بررسی کن.");
          throw error;
        }
      } finally { clearTimeout(timer); }
      if (attempt + 1 < maxAttempts) await new Promise(resolve => setTimeout(resolve, 450 * (attempt + 1)));
    }
    throw lastError || new Error("ارتباط با هسته برقرار نشد.");
  }
  async function checkConnection(announce = false) {
    status("در حال بررسی هسته...");
    try {
      const data = await coreRequest("/health?_=" + Date.now(), {
        method: "GET",
        headers: { "Accept": "application/json" }
      }, 10000);
      if (!data || data.ok !== true) throw new Error(data?.error || "پاسخ سلامت هسته معتبر نیست.");
      const modelState = state.modelLastStatus === "limited" ? (state.modelTested ? "مدل قبلاً پاسخ داده؛ اکنون محدودیت سرویس" : "مدل هنوز تأیید نشده؛ سرویس محدود است") : (state.modelTested ? "مدل پاسخ‌گویی را با موفقیت گذرانده" : "اتصال برقرار؛ کلید ثبت؛ مدل هنوز آزموده نشده");
      status(data.configured
        ? (state.modelTested || state.modelLastStatus === "limited"
          ? "هسته فعال است · کلید ثبت · " + modelState
          : "هسته فعال است · " + modelState)
        : "هسته فعال است · کلید تنظیم نیست");
      if (announce) say(data.configured ? "هسته متصل است؛ " + modelState + "." : "هسته فعال است، اما کلید هوش مصنوعی تنظیم نشده است.");
      return Boolean(data.configured);
    } catch (error) {
      const reason = error?.message || "خطای ناشناخته";
      status("اتصال ناموفق: " + reason.slice(0, 34));
      if (announce) say("بررسی هسته ناموفق بود: " + reason, false);
      return false;
    }
  }
  function addMessage(role, content) {
    state.messages.push({ role, content: String(content), time: Date.now() });
    state.messages = state.messages.slice(-100);
    save(); renderConversation(); syncNativeConversationContext();
  }
  function getConversationContext() {
    return [...state.messages, ...state.avatarMessages]
      .filter(item => item && (item.role === "user" || item.role === "assistant") && String(item.content || "").trim())
      .map(item => ({ role: item.role, content: String(item.content).slice(0, 4000), time: Number(item.time) || 0 }))
      .sort((a, b) => a.time - b.time)
      .slice(-24)
      .map(({ role, content }) => ({ role, content }));
  }
  function handleLiveWorkshopIntent(input) {
    const raw = String(input || "").trim().replace(/[؟?!.،]/g, " ").replace(/\s+/g, " ");
    const start = raw.match(/^(?:الی[، ]*)?(?:حالت زنده|کارگاه زنده|حالت تعمیر|کارگاه تعمیر)(?: رو| را)?\s*(?:روشن کن|فعال کن|شروع کن)$/i)
      || raw.match(/^(?:الی[، ]*)?(?:این|قطعه|دستگاه)\s+(?:رو|را)?\s*(?:بررسی کن|عیب یابی کن|تعمیرش رو یاد بده|ساختش رو یاد بده)$/i);
    if (start) {
      state.liveWorkshop = state.liveWorkshop || { active: true, mode: "diagnose", subject: "", stage: "observe", updatedAt: Date.now() };
      state.liveWorkshop.active = true;
      state.liveWorkshop.stage = "observe";
      state.liveWorkshop.updatedAt = Date.now();
      save();
      return { started: true, profile: state.liveWorkshop };
    }
    const next = raw.match(/^(?:الی[، ]*)?(?:مرحله بعد|قدم بعد|ادامه تعمیر|ادامه ساخت|بعدش چی کار کنم)$/i);
    if (next && state.liveWorkshop?.active) {
      state.liveWorkshop.stage = "next";
      state.liveWorkshop.updatedAt = Date.now();
      save();
      return { next: true, profile: state.liveWorkshop };
    }
    const stop = raw.match(/^(?:الی[، ]*)?(?:کارگاه زنده رو متوقف کن|حالت زنده رو خاموش کن|پایان تعمیر|توقف کارگاه)$/i);
    if (stop && state.liveWorkshop?.active) {
      state.liveWorkshop.active = false;
      state.liveWorkshop.stage = "paused";
      state.liveWorkshop.updatedAt = Date.now();
      save();
      return { stopped: true };
    }
    return state.liveWorkshop?.active ? { active: true, profile: state.liveWorkshop } : null;
  }
  function handleTrainingIntent(input) {
    const raw = String(input || "").trim().replace(/[؟?!.،]/g, " ").replace(/\s+/g, " ");
    const start = raw.match(/^(?:الی[، ]*)?(?:به من )?(.{2,48}?)\s+(?:یاد بده|آموزش بده|رو یاد بده|را یاد بده|رو آموزش بده|را آموزش بده)$/i)
      || raw.match(/^(?:الی[، ]*)?(?:آموزش|دوره)\s+(.{2,48}?)\s+(?:رو|را)?\s*(?:شروع کن|آغاز کن)$/i);
    if (start) {
      const discipline = start[1].trim().replace(/^(?:ورزش|هنر رزمی)\s+/, "");
      if (discipline.length < 2) return null;
      state.trainingCoach = {
        discipline,
        level: "مبتدی",
        lesson: 1,
        startedAt: Date.now(),
        updatedAt: Date.now()
      };
      save();
      return { started: true, profile: state.trainingCoach };
    }
    if (state.trainingCoach && /^(?:الی[، ]*)?(?:جلسه بعد|درس بعد|ادامه آموزش|ادامه بده|بریم جلسه بعد)$/i.test(raw)) {
      state.trainingCoach.lesson = Math.min(100, (Number(state.trainingCoach.lesson) || 1) + 1);
      state.trainingCoach.updatedAt = Date.now();
      save();
      return { next: true, profile: state.trainingCoach };
    }
    if (state.trainingCoach && /^(?:الی[، ]*)?(?:پایان آموزش|مربی رو متوقف کن|آموزش رو متوقف کن|دوره رو ببند)$/i.test(raw)) {
      const previous = state.trainingCoach;
      state.trainingCoach = null;
      save();
      return { stopped: true, previous };
    }
    return state.trainingCoach ? { active: true, profile: state.trainingCoach } : null;
  }
  function handleMemoryCommand(input) {
    const raw = String(input || "").trim().replace(/[؟?!.،]/g, " ").replace(/\s+/g, " ");
    const normalize = value => String(value || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("fa");
    if (/^(?:الی[، ]*)?(?:حافظه(?:ات)?|خاطرات)(?: رو| را)? پاک کن$/.test(raw)) {
      pendingAction = { requiresBiometric: true, label: "پاک‌کردن حافظه الی", run: () => { state.memories = []; save(); syncNativeConversationContext(); say("حافظه محلی پاک شد."); } };
      updatePendingConfirmation();
      say("پاک‌کردن همه خاطرات ذخیره‌شده را تأیید می‌کنی؟ بگو «تأیید» یا «لغو»، یا دکمه‌های روی صفحه را لمس کن.");
      return true;
    }
    const remember = raw.match(/^(?:الی[، ]*)?(?:یادت باشه|یادت بمونه|به خاطر بسپار|فراموش نکن|این رو یادت نگه دار|این را یادت نگه دار)\s*[:،-]?\s*(.+)$/i);
    if (remember) {
      const fact = String(remember[1] || "").trim().slice(0, 300);
      if (!fact) { say("بگو دقیقاً چه چیزی را ذخیره کنم."); return true; }
      if (/رمز عبور|گذرواژه|کلمه عبور|کد یکبار مصرف|رمز پویا|cvv|شماره کارت/i.test(fact)) {
        say("اطلاعات ورود و بانکی را در حافظه ذخیره نمی‌کنم؛ این اطلاعات محرمانه‌اند.");
        return true;
      }
      const exists = state.memories.some(item => normalize(item) === normalize(fact));
      if (!exists) state.memories = [...state.memories, fact].slice(-40);
      save();
      syncNativeConversationContext();
      say(exists ? "این مورد از قبل در حافظه‌ام بود." : "ذخیره شد؛ در گفتگوهای بعدی هم از آن استفاده می‌کنم.");
      return true;
    }
    if (/^(?:الی[، ]*)?(?:چی از من یادت هست|چه چیزهایی از من یادت هست|حافظه(?:ات)? چیه|خاطرات ذخیره شده رو بگو)$/.test(raw)) {
      say(state.memories.length ? "این‌ها مواردی‌اند که صریحاً برای یادآوری ذخیره کرده‌ای: " + state.memories.slice(-12).map((item, index) => (index + 1) + "، " + item).join("؛ ") : "هنوز موردی را به‌عنوان حافظه دائمی ذخیره نکرده‌ای. هر وقت گفتی «یادت باشه»، ذخیره می‌کنم.");
      return true;
    }
    const forget = raw.match(/^(?:الی[، ]*)?(?:این رو فراموش کن|این را فراموش کن|از حافظه پاک کن)\s*[:،-]?\s*(.+)$/i);
    if (forget) {
      const needle = normalize(forget[1]);
      const before = state.memories.length;
      state.memories = state.memories.filter(item => normalize(item) !== needle);
      save();
      syncNativeConversationContext();
      say(state.memories.length < before ? "از حافظه پاک شد." : "مورد دقیقی با این عبارت در حافظه پیدا نکردم.");
      return true;
    }
    return false;
  }
  function imageFromCamera(maxWidth = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
      if (!stream || !$("cameraVideo").videoWidth) return reject(new Error("دوربین آماده نیست."));
      const video = $("cameraVideo");
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext("2d", { alpha: false });
      const cropWidth=video.videoWidth/cameraDigitalZoom, cropHeight=video.videoHeight/cameraDigitalZoom;
      context.drawImage(video,(video.videoWidth-cropWidth)/2,(video.videoHeight-cropHeight)/2,cropWidth,cropHeight,0,0,canvas.width,canvas.height);
      canvas.toBlob(async blob => {
        if (!blob) return reject(new Error("ساخت تصویر دوربین ناموفق بود."));
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          resolve({ mimeType: blob.type || "image/jpeg", data: btoa(binary) });
        } catch (error) { reject(error); }
      }, "image/jpeg", quality);
    });
  }
  async function captureVisionSequence(count = 6, intervalMs = 800, maxWidth = 720, quality = 0.58) {
    const frames = [];
    for (let index = 0; index < count; index++) {
      if (!stream) throw new Error("دوربین در زمان ثبت توالی خاموش شد.");
      frames.push(await imageFromCamera(maxWidth, quality));
      if (index < count - 1) await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    return frames;
  }
  async function postVision(message, history = getConversationContext(), images = null) {
    const payload = { message, history: history.slice(-10), memories: state.memories.slice(-20), conciseReplies: state.conciseReplies };
    if (Array.isArray(images) && images.length) payload.images = images;
    else payload.image = await imageFromCamera();
    const data = await coreRequest("/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(payload)
    }, 45000);
    return String(data.reply || "پاسخی دریافت نشد.");
  }
  window.eliAnalyzeActiveScreen = async function(message) {
    const agent=window.ELIScreenAgent;
    if(!agent||typeof agent.inspect!=="function"||typeof agent.captureVisual!=="function")throw new Error("موتور تصویر صفحه هنوز در این نسخه بارگذاری نشده است.");
    const context=await agent.inspect();
    const image=await agent.captureVisual();
    const safe=sanitizeScreenContextForCloud(context);
    const prompt=String(message||"صفحه فعلی را تحلیل کن. برنامه، نوع صفحه، کادرهای جست‌وجو، فهرست‌ها، گفتگوها و گزینه‌های قابل انتخاب را توضیح بده.").slice(0,700);
    return postVision(prompt+"\nبرنامه فعال: "+safe.packageName+"\nمتن قابل دسترس صفحه: "+safe.text, getConversationContext(), [image]);
  };

  window.eliFindConversationVisually = async function(query) {
    const agent=window.ELIScreenAgent;
    if(!agent||typeof agent.inspect!=="function"||typeof agent.captureVisual!=="function")throw new Error("تصویر صفحه در دسترس نیست.");
    const context=await agent.inspect(),image=await agent.captureVisual(),safe=sanitizeScreenContextForCloud(context);
    const prompt="در این تصویر فقط فهرست گفتگوها/چت‌ها را بررسی کن و گفتگوهایی را که نامشان با این هدف مطابقت دارد پیدا کن: "+String(query||"").slice(0,100)+". فقط JSON معتبر و بدون توضیح برگردان با ساختار {\\"candidates\\":[{\\"name\\":\\"نام دقیق قابل مشاهده\\",\\"x\\":عدد مرکز افقی،\\"y\\":عدد مرکز عمودی،\\"confidence\\":عدد بین 0 و 1}]}. مختصات بر حسب پیکسل تصویر اصلی باشند. اگر مطمئن نیستی candidates را خالی بگذار. هیچ نام یا مختصاتی را حدس نزن.";
    const reply=await postVision(prompt+"\\nبرنامه: "+safe.packageName+"\\nمتن قابل دسترس: "+safe.text,getConversationContext(),[image]);
    const start=reply.indexOf("{"),end=reply.lastIndexOf("}");
    if(start<0||end<=start)throw new Error("پاسخ بینایی ساختار قابل بررسی نداشت.");
    const parsed=JSON.parse(reply.slice(start,end+1));
    const candidates=Array.isArray(parsed.candidates)?parsed.candidates.slice(0,8).map(x=>({
      name:String(x.name||"").slice(0,100),x:Number(x.x),y:Number(x.y),confidence:Number(x.confidence)
    })).filter(x=>x.name&&Number.isFinite(x.x)&&Number.isFinite(x.y)&&x.confidence>=0.75):[];
    return {candidates,packageName:context.packageName,source:"vision"};
  };

  function sanitizeScreenContextForCloud(context) {
    if (!context || typeof context !== "object") return context;
    const sensitive = /رمز(?: عبور| ورود| یکبار مصرف)?|گذرواژه|password|passcode|otp|cvv|cvc|شماره کارت|کارت بانکی|شماره شبا|کد تایید|کد تأیید|verification code|security code|token|secret/i;
    const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    const phone = /(?:\+?\d[\d\s().-]{7,}\d)/g;
    const longDigits = /\b\d{12,19}\b/g;
    const parts = String(context.text || "").split(/\s*\|\s*/).filter(part => !sensitive.test(part));
    const text = parts.map(part => part
      .replace(email, "[ایمیل پنهان شد]")
      .replace(phone, "[شماره تماس پنهان شد]")
      .replace(longDigits, "[عدد حساس پنهان شد]")
      .replace(/([?&](?:token|key|code|auth|session)=)[^&\s]+/ig, "$1[پنهان شد]"))
      .join(" | ").slice(0, 4500);
    const elements=Array.isArray(context.elements)?context.elements.slice(0,100).filter(item=>{
      const label=String(item.text||"")+" "+String(item.description||"");
      return !sensitive.test(label);
    }).map(item=>({
      path:String(item.path||"").slice(0,100),
      text:String(item.text||"").replace(email,"[ایمیل پنهان شد]").replace(phone,"[شماره تماس پنهان شد]").slice(0,120),
      description:String(item.description||"").replace(email,"[ایمیل پنهان شد]").replace(phone,"[شماره تماس پنهان شد]").slice(0,120),
      className:String(item.className||"").slice(0,100),clickable:item.clickable===true,editable:item.editable===true,
      checkable:item.checkable===true,checked:item.checked===true,scrollable:item.scrollable===true,enabled:item.enabled!==false,
      rangeMin:Number(item.rangeMin),rangeMax:Number(item.rangeMax),rangeCurrent:Number(item.rangeCurrent),
      left:Number(item.left)||0,top:Number(item.top)||0,right:Number(item.right)||0,bottom:Number(item.bottom)||0
    })):[];
    return { ...context, text, elements };
  }

  function isScreenActionIntent(message) {
    return /باز ?(?:کن|ش کن)|برو (?:به|داخل|تو|توی)|ببر (?:به|داخل)|بیار (?:بالا|پایین)|اجرا کن|راه ?اندازی کن|وارد شو|برگرد|روی .{1,80} (?:بزن|کلیک کن|لمس کن)|لمس کن|کلیک کن|اسکرول|پایین ببر|بالا ببر|بنویس|وارد کن|پر کن|ارسال کن|بفرست|پیام بده|پیام بفرست|چت کن|چت کن با|با .{1,60} چت کن|جواب بده|پاسخ بده|بهش جواب بده|به او جواب بده|در تلگرام|در واتساپ|تماس بگیر|زنگ بزن|شماره بگیر|حذف کن|پاک کن|خالی کن|تنظیم کن|فعال کن|غیرفعال کن|روشن کن|خاموش کن|کم کن|زیاد کن|عوض کن|تغییر بده|انتخاب کن|جستجو کن|سرچ کن|دانلود کن|ذخیره کن|کپی کن|بچسبان|پخش کن|متوقف کن|آهنگ بعدی|آهنگ قبلی|رد کن|قبول کن|اشتراک ?گذاری|پنهان کن|مخفی کن|هیدن کن|مخفی‌سازی کن|از حالت مخفی دربیار|از حالت مخفی در بیار|از حالت مخفی درش بیار|از حالت پنهان درش بیار|از حالت مخفی خارجش کن|برگردون|برگردان|نمایشش بده|آشکار کن|hide|unhide|show|restore|نمایش بده|قفل کن|قفل گوشی|اسکرین ?شات|اسکرین ?بگیر|عکس بگیر|عکس بفرست|برنامه(?: رو| را)? باز|گوشی رو|گوشی را/i.test(String(message || ""));
  }

  async function postChat(message, history = getConversationContext()) {
    const screenActionRequested = isScreenActionIntent(message);
    let screenContext = null;
    if (screenActionRequested && window.ELIScreenAgent) {
      try { screenContext = await window.ELIScreenAgent.inspect(); }
      catch (error) { screenContext = { unavailable: true, reason: String(error?.message || error).slice(0, 180) }; }
    }
    const data = await coreRequest("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ message, history: history.slice(-16), memories: state.memories.slice(-20), conciseReplies: state.conciseReplies, screenActionRequested, screenContext: sanitizeScreenContextForCloud(screenContext), useGoogleSearch: /جستجو|سرچ|تحقیق|اینترنت|گوگل|وب ?سایت|سایت ها|پیدا کن|بررسی کن|مقایسه کن|منبع|لینک|آخرین|جدیدترین|قیمت|آب ?و ?هوا|هوا چطوره|هوا چجوره|چند درجه|پیش ?بینی هوا|بارندگی|دمای هوا|وضعیت فعلی|امروز چه خبر|الان چند|امروز چند/i.test(message) })
    }, 45000);
    const reply = String(data.reply || "پاسخی دریافت نشد.");
    if (screenActionRequested && screenContext && !screenContext.unavailable) {
      try {
        const parsed = JSON.parse(reply);
        if (parsed && parsed.eli_action_plan && window.eliRunScreenPlan) {
          const userFacing = String(parsed.reply || "طرح اجرایی آماده شد.");
          // Do not block the native wake-event queue while waiting for a later spoken approval.
          window.eliRunScreenPlan(parsed.eli_action_plan).catch(error => say("اجرای مأموریت صفحه متوقف شد: " + String(error?.message || error).slice(0, 220), false));
          return userFacing;
        }
      } catch (error) {
        if (error instanceof SyntaxError) return reply;
        throw error;
      }
    }
    return reply;
  }
  function setBlankMode(enabled) {
    blankMode = Boolean(enabled);
    $("blankScreen").classList.toggle("active", blankMode);
    document.body.classList.toggle("eli-blank-mode", blankMode);
    if (blankMode) { listeningWanted = true; updateMic(); }
    if (!blankMode) say("صفحه برگشت. در خدمتم.");
    else if (state.voiceEnabled) say("صفحه را خالی کردم. هنوز صدایت را می‌شنوم.");
    status(blankMode ? "حالت صفحه خالی · فرمان صوتی فعال" : "رابط کاربری فعال");
  }
  function applyHiddenButtons() {
    document.querySelectorAll("button[id]").forEach(button => {
      button.classList.toggle("ui-hidden", state.hiddenButtons.includes(button.id));
    });
  }
  function hideAllButtons() {
    state.hiddenButtons = Array.from(document.querySelectorAll("button[id]"))
      .filter(button => !["closeSettings", "voiceButton"].includes(button.id)).map(button => button.id);
    save(); applyHiddenButtons();
    say("دکمه‌های رابط را مخفی کردم. برای برگرداندنشان بگو الی دکمه‌ها رو برگردون.");
  }
  function hideNamedButton(name) {
    const id = buttonNames[name];
    if (!id || !$(id)) return false;
    if (!state.hiddenButtons.includes(id)) state.hiddenButtons.push(id);
    save(); applyHiddenButtons();
    say("دکمه «" + name + "» را مخفی کردم. هر وقت خواستی می‌توانم برگردانمش.");
    return true;
  }
  function nativeCapability(id, pluginName) {
    const plugin = window.Capacitor?.Plugins?.[pluginName] || null;
    const registry = window.ELICapabilities;
    if (plugin && registry) registry.register(id, plugin, { transport: "capacitor", state: "ready" });
    return registry?.get(id) || plugin;
  }
  function nativeDevicePlugin() { return nativeCapability("device.control", "EliDeviceControl"); }
  function runNativeDeviceCommand(q) {
    const plugin = nativeDevicePlugin();
    const monitorPermissionPrompt = (nativePlugin, appName) => {
      if (!nativePlugin || typeof nativePlugin.getActiveScreen !== "function") return;
      let attempts = 0;
      const inspect = () => {
        if (attempts++ >= 8 || pendingAction) return;
        Promise.resolve(nativePlugin.getActiveScreen()).then(screen => {
          const raw = String(screen?.text || "");
          const normalized = normalizeEliCommand(raw).toLowerCase();
          const permissionVisible = /(اجازه|دسترسی|مجوز|permission)/i.test(normalized);
          const allowOptions = ["هنگام استفاده از برنامه", "فقط این بار", "اجازه دادن", "اجازه بده", "Allow", "While using the app", "Only this time"];
          const denyOptions = ["اجازه ندادن", "رد کردن", "عدم اجازه", "Don't allow", "Deny"];
          const allowLabel = allowOptions.find(label => normalized.includes(normalizeEliCommand(label).toLowerCase()));
          const denyLabel = denyOptions.find(label => normalized.includes(normalizeEliCommand(label).toLowerCase()));
          if (permissionVisible && allowLabel && denyLabel) {
            pendingAction = {
              label: "اجازه دسترسی در برنامه " + appName,
              run: () => nativePlugin.accessibilityCommand({ action: "clickText", text: allowLabel }),
              cancel: () => nativePlugin.accessibilityCommand({ action: "clickText", text: denyLabel })
            };
            updatePendingConfirmation();
            say("صفحه اجازه دسترسی را دیدم. اگر موافقی بگو «وارد شو»، اگر نه بگو «وارد نشو»؛ یا بگو «صبر کن».");
            return;
          }
          setTimeout(inspect, 550);
        }).catch(() => setTimeout(inspect, 550));
      };
      setTimeout(inspect, 450);
    };
    const digits = value => String(value).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
    const run = (promise, success) => Promise.resolve(promise).then(result => { if (result && (result.success === false || result.opened === false)) throw new Error(result.message || "عملیات در برنامه فعال انجام نشد یا نتیجه آن تأیید نشد."); say(result?.message || success); }).catch(error => say("اجرای فرمان ناموفق بود: " + (error?.message || "خطای اندروید"), false));
    const unavailable = () => say("این فرمان به نسخه اندروید به‌روز ELI نیاز دارد؛ نسخه وب امکان کنترل مستقیم گوشی را ندارد.", false);
    const permissionRequest = q.match(/^(?:الی )?(?:مجوز|دسترسی) (میکروفون|دوربین|مکان|موقعیت|اعلان(?:ها)?|بلوتوث) (?:رو )?(?:درخواست کن|فعال کن|بگیر)$/i);
    if (permissionRequest) {
      if (!plugin || typeof plugin.requestRuntimePermission !== "function") { unavailable(); return true; }
      const permissionMap = { "میکروفون": "microphone", "دوربین": "camera", "مکان": "location", "موقعیت": "location", "اعلان": "notifications", "اعلانها": "notifications", "اعلان ها": "notifications", "بلوتوث": "bluetoothConnect" };
      const alias = permissionMap[permissionRequest[1].replace(/\\s/g, "")] || permissionMap[permissionRequest[1]];
      if (!alias) { say("نوع مجوز را متوجه نشدم."); return true; }
      const permissionLabels = { microphone: "میکروفون", camera: "دوربین", location: "موقعیت مکانی", notifications: "اعلان‌ها", bluetoothConnect: "بلوتوث" };
      run(plugin.requestRuntimePermission({ alias }).then(result => ({
        message: result?.granted
          ? "مجوز " + permissionLabels[alias] + " صادر شده است."
          : "مجوز " + permissionLabels[alias] + " صادر نشد. اگر قبلاً چند بار رد شده باشد، باید از تنظیمات برنامه آن را فعال کنی."
      })), "درخواست مجوز به اندروید ارسال شد.");
      return true;
    }
    if (/^(?:الی )?(?:وضعیت مجوزها|مجوزهای گوشی|دسترسی های گوشی)(?: رو)? بگو$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.getDeviceStatus().then(s => ({
        message: "وضعیت مجوزها: میکروفون " + (s.microphonePermission ? "مجاز" : "نیازمند اجازه") +
          "، دوربین " + (s.cameraPermission ? "مجاز" : "نیازمند اجازه") +
          "، موقعیت مکانی " + (s.locationPermission ? "مجاز" : "نیازمند اجازه") +
          "، بلوتوث " + (s.bluetooth === "permission_required" ? "نیازمند اجازه" : "قابل بررسی") +
          "، اعلان‌ها " + (s.notificationsEnabled && s.notificationPermission ? "فعال" : "نیازمند بررسی") +
          "، دسترسی ویژه تغییر تنظیمات " + (s.writeSettingsAllowed ? "مجاز" : "غیرفعال") +
          "، دسترس‌پذیری " + (s.accessibilityEnabled ? "فعال" : "غیرفعال") + "."
      })), "وضعیت مجوزها دریافت شد.");
      return true;
    }
    const media = q.match(/^(?:الی )?(?:آهنگ|موسیقی) (?:رو )?(پخش کن|ادامه بده|متوقف کن|مکث کن|بعدی|قبلی)$/i);
    if (media) {
      if (!plugin) { unavailable(); return true; }
      const word=media[1], action=/بعدی/.test(word)?"next":/قبلی/.test(word)?"previous":/متوقف|مکث/.test(word)?"pause":"play";
      run(plugin.media({action}), action==="play"?"فرمان پخش به برنامه موسیقی ارسال شد.":action==="pause"?"فرمان توقف پخش ارسال شد.":"فرمان تغییر آهنگ ارسال شد.");
      return true;
    }
    if (/^(?:الی )?(?:آهنگ پخش کن|یه آهنگ باز کن|موسیقی رو باز کن|برنامه موسیقی رو باز کن)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.openApp({name:"موسیقی"}), "برنامه موسیقی باز شد.");
      return true;
    }
    const volume=q.match(/^(?:الی )?(?:صدای گوشی|صدا)(?: رو)? (کم کن|زیاد کن|بی صدا کن|از بی صدا دربیار)$/i);
    if(volume){if(!plugin){unavailable();return true;}const dir=/زیاد/.test(volume[1])?"up":/بی صدا کن/.test(volume[1])?"mute":/در بی/.test(volume[1])?"unmute":"down";run(plugin.adjustVolume({direction:dir}),"صدای رسانه تنظیم شد.");return true;}
    const setting=q.match(/^(?:الی )?(?:(?:برو )?(?:به )?)?(?:تنظیمات(?: گوشی)? )?(?:قسمت )?(نمایشگر|صفحه نمایش|صدا|وای ?فای|بلوتوث|برنامه ها|موقعیت مکانی|باتری|گوشی) (?:رو )?(?:باز کن|برو)$/i);
    if(setting){if(!plugin){unavailable();return true;}const map={"نمایشگر":"display","صفحه نمایش":"display","صدا":"sound","وای فای":"wifi","وایفای":"wifi","بلوتوث":"bluetooth","برنامه ها":"apps","موقعیت مکانی":"location","باتری":"battery","گوشی":"general"};run(plugin.openSettings({section:map[setting[1]]||"general"}),"بخش تنظیمات گوشی باز شد.");return true;}
    if (/^(?:الی )?(?:وضعیت گوشی|وضعیت دستگاه)(?: رو)? بگو$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.getDeviceStatus().then(s => {
        const wifi = s.wifiState === 3 ? "روشن" : s.wifiState === 1 ? "خاموش" : "در حال تغییر یا نامشخص";
        const bt = s.bluetooth === "on" ? "روشن" : s.bluetooth === "off" ? "خاموش" : s.bluetooth === "permission_required" ? "نیازمند مجوز" : "نامشخص";
        return { message: "وضعیت گوشی: باتری " + (s.batteryPercent >= 0 ? s.batteryPercent + " درصد" : "نامشخص") +
          "، وای‌فای " + wifi + "، بلوتوث " + bt + "، مکان‌یاب " + (s.gpsEnabled ? "روشن" : "خاموش") +
          "، صفحه " + (s.screenInteractive ? "روشن" : "خاموش") +
          "، میکروفون " + (s.microphonePermission ? "مجاز" : "بدون مجوز") +
          "، دوربین " + (s.cameraPermission ? "مجاز" : "بدون مجوز") +
          "، مکان " + (s.locationPermission ? "مجاز" : "بدون مجوز") +
          "، اعلان‌ها " + (s.notificationsEnabled && s.notificationPermission ? "فعال" : "نیازمند تنظیم") +
          "، دسترس‌پذیری " + (s.accessibilityEnabled ? "فعال" : "غیرفعال") +
          "، محدودیت باتری " + (s.ignoringBatteryOptimizations ? "برای الی برداشته شده" : "هنوز فعال است") + "." };
      }), "وضعیت گوشی دریافت شد.");
      return true;
    }
    if (/^(?:الی )?(?:فهرست برنامه ها|برنامه های نصب شده|چه برنامه هایی نصب دارم)(?: رو)? بگو$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.listLaunchableApps().then(result => {
        const names = (result?.apps || []).map(app => app.name).filter(Boolean);
        return { message: names.length ? "برنامه‌های قابل اجرا: " + names.slice(0, 18).join("، ") + (names.length > 18 ? " و " + (names.length - 18) + " برنامه دیگر." : ".") : "برنامه قابل اجرایی پیدا نشد." };
      }), "فهرست برنامه‌ها دریافت شد.");
      return true;
    }
    if (/^(?:الی )?(?:اعلان های الی|تنظیم اعلان های الی|اعلان ها رو تنظیم کن)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.openNotificationSettings(), "تنظیمات اعلان‌های ELI باز شد.");
      return true;
    }
    if (/^(?:الی )?(?:محدودیت باتری رو بردار|الی رو از بهینه سازی باتری خارج کن|اجازه اجرای پس زمینه بده)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.requestBatteryOptimizationExemption(), "درخواست تنظیم استثنای باتری باز شد؛ انتخاب نهایی با خودت است.");
      return true;
    }
    const brightness=q.match(/^(?:الی )?روشنایی(?: صفحه)? رو روی ([۰-۹0-9]{1,3}) درصد بذار$/i);
    if(brightness){if(!plugin){unavailable();return true;}const percent=Number(digits(brightness[1]));if(percent<1||percent>100){say("درصد روشنایی باید بین ۱ تا ۱۰۰ باشد.");return true;}run(plugin.setBrightness({percent}),"درخواست تنظیم روشنایی ارسال شد؛ اگر مجوز ویژه خواسته شد آن را در تنظیمات اندروید فعال کن.");return true;}

    if (/^(?:الی )?(?:با یکی از مخاطب ها|با یکی از مخاطبام|تماس با مخاطب)(?: تماس بگیر| بگیر)?$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      plugin.pickContact().then(contact => {
        if (!contact?.number) { say("مخاطبی انتخاب نشد."); return; }
        pendingAction = { requiresBiometric: true, label: "بازکردن شماره‌گیر برای " + (contact.name || "مخاطب انتخاب‌شده"), run: () => plugin.dialNumber({ number: contact.number }) };
        updatePendingConfirmation();
        say("مخاطب " + (contact.name || "") + " با شماره " + contact.number + " انتخاب شد. برای بازکردن شماره‌گیر تأیید کن؛ تماس نهایی را خودت آغاز می‌کنی.");
      }).catch(error => say("انتخاب مخاطب ناموفق بود: " + (error?.message || "خطای اندروید"), false));
      return true;
    }
    const contactSms=q.match(/^(?:الی )?به مخاطب پیام بده متن (.+)$/i);
    if (contactSms) {
      if (!plugin) { unavailable(); return true; }
      plugin.pickContact().then(contact => {
        if (!contact?.number) { say("مخاطبی انتخاب نشد."); return; }
        pendingAction = { requiresBiometric: true, label: "آماده‌سازی پیامک برای " + (contact.name || contact.number), run: () => plugin.composeSms({number:contact.number,body:contactSms[1].trim()}) };
        updatePendingConfirmation();
        say("متن پیام برای " + (contact.name || "مخاطب انتخاب‌شده") + " آماده است. تأیید کن تا برنامه پیامک باز شود؛ ارسال نهایی با خودت است.");
      }).catch(error => say("انتخاب مخاطب ناموفق بود: " + (error?.message || "خطای اندروید"), false));
      return true;
    }
    const smsCommand=q.match(/^(?:الی )?به شماره ([+۰-۹٠-٩0-9 -]{7,}) پیامک بفرست متن (.+)$/i);
    if (smsCommand) {
      if (!plugin) { unavailable(); return true; }
      const number=digits(smsCommand[1]).replace(/[ -]/g,""), body=smsCommand[2].trim();
      if (!/^\+?\d{7,15}$/.test(number) || !body) { say("شماره یا متن پیام معتبر نیست."); return true; }
      pendingAction = { requiresBiometric: true, label: "آماده‌سازی پیامک به " + number, run: () => plugin.composeSms({number,body}) };
      updatePendingConfirmation();
      say("پیامک برای " + number + " آماده می‌شود؛ بعد از تأیید، متن را در برنامه پیامک می‌بینی و ارسال نهایی با لمس خودت است.");
      return true;
    }
    if (/^(?:الی )?(?:فایل ها|فایل‌ها|انتخاب فایل)(?: رو)? (?:باز کن|انتخاب کن)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      plugin.openFilePicker().then(file => {
        if (!file?.uri) { say("فایلی انتخاب نشد."); return; }
        say("فایل «" + (file.name || "انتخاب‌شده") + "» انتخاب شد؛ برنامه مناسب را برای بازکردنش پیدا می‌کنم.", false);
        return plugin.openSelectedFile({uri:file.uri,mimeType:file.mimeType || "*/*"});
      }).then(result => { if (result) say("درخواست بازکردن فایل ارسال شد."); }).catch(error => say("بازکردن فایل ناموفق بود: " + (error?.message || "خطای اندروید"), false));
      return true;
    }
    if (/^(?:الی )?(?:دسترسی اعلان های برنامه ها|دسترسی اعلان برنامه های دیگر|خواندن اعلان برنامه ها رو فعال کن)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.openNotificationAccessSettings(), "تنظیمات دسترسی اعلان‌ها باز شد؛ فقط اگر موافقی دسترسی ELI را فعال کن.");
      return true;
    }
    if (/^(?:الی )?(?:اعلان های اخیر|اعلان‌های اخیر|اعلان های برنامه ها)(?: رو)? بخون$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      run(plugin.getRecentNotifications().then(result => {
        const items=result?.items || [];
        if (!items.length) return {message:"اعلان ذخیره‌شده‌ای ندارم. ابتدا دسترسی اعلان‌ها را در تنظیمات اندروید فعال کن یا منتظر اعلان تازه بمان."};
        const recent=items.slice(-8).reverse().map(item => [item.title,item.text].filter(Boolean).join("، ")).filter(Boolean);
        return {message:"اعلان‌های اخیر: " + recent.join("؛ ")};
      }), "اعلان‌های اخیر دریافت شد.");
      return true;
    }
    if (/^(?:الی )?(?:اعلان های ذخیره شده رو پاک کن|حافظه اعلان ها رو پاک کن)$/i.test(q)) {
      if (!plugin) { unavailable(); return true; }
      pendingAction = {label:"پاک‌کردن اعلان‌های ذخیره‌شده ELI",run:()=>plugin.clearRecentNotifications()};
      updatePendingConfirmation();
      say("اعلان‌های ذخیره‌شده فقط از حافظه محلی ELI پاک می‌شوند. تأیید می‌کنی؟");
      return true;
    }
    const contact=q.match(/^(?:الی )?مخاطب جدید بساز اسم (.+?) شماره ([+۰-۹٠-٩0-9 -]{7,})$/i);
    if(contact){if(!plugin){unavailable();return true;}const phone=digits(contact[2]).replace(/[ -]/g,"");run(plugin.createContact({name:contact[1].trim(),phone}),"فرم ساخت مخاطب باز شد؛ ذخیره نهایی را در صفحه مخاطبین تأیید کن.");return true;}
    const reminder=q.match(/^(?:الی )?یادآور (.+?) ساعت ([۰-۹0-9]{1,2}):([۰-۹0-9]{2}) بساز$/i);
    if(reminder){if(!plugin){unavailable();return true;}const hour=Number(digits(reminder[2])),minute=Number(digits(reminder[3]));if(hour>23||minute>59){say("زمان یادآور معتبر نیست.");return true;}run(plugin.createReminder({title:reminder[1].trim(),hour,minute}),"فرم تنظیم زنگ یا یادآور باز شد؛ ثبت نهایی را تأیید کن.");return true;}
    if(/^(?:الی )?(?:تنظیمات دسترس پذیری|دسترسی کامل گوشی) رو باز کن$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.openAccessibilitySettings(),"تنظیمات دسترس‌پذیری باز شد؛ سرویس ELI را فقط در صورت تمایل فعال کن.");return true;}
    const gestureCommand=q.match(/^(?:الی )?(?:صفحه رو |صفحه را |)(به بالا|به پایین|به چپ|به راست) بکش$/i);
    if(gestureCommand){if(!plugin){unavailable();return true;}const dir=gestureCommand[1];const action=dir==="به بالا"?"swipeUp":dir==="به پایین"?"swipeDown":dir==="به چپ"?"swipeLeft":"swipeRight";run(plugin.accessibilityCommand({action}),"فرمان حرکت لمسی ارسال شد.");return true;}
    if(/^(?:الی )?(?:اعلان ها رو نشون بده|پنل اعلان ها رو باز کن|نوار اعلان ها رو باز کن)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"notifications"}),"درخواست نمایش اعلان‌ها ارسال شد.");return true;}
    if(/^(?:الی )?(?:تنظیمات سریع رو باز کن|پنل تنظیمات سریع رو باز کن)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"quickSettings"}),"درخواست نمایش تنظیمات سریع ارسال شد.");return true;}
    if(/^(?:الی )?(?:قفل صفحه|گوشی رو قفل کن)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"lockScreen"}),"درخواست قفل صفحه ارسال شد.");return true;}
    if(/^(?:الی )?(?:اسکرین شات بگیر|از صفحه عکس بگیر)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"screenshot"}),"درخواست ثبت تصویر صفحه ارسال شد.");return true;}
    if(/^(?:الی )?(?:سایت نزدیک|نزدیک) (?:رو )?(?:باز کن|برو داخلش)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.openUrl({url:"https://msmtalane-stack.github.io/Nazdik/"}),"سایت نزدیک در مرورگر گوشی باز شد.");return true;}
    const urlMatch=q.match(/^(?:الی )?(?:این آدرس رو باز کن|وب سایت رو باز کن) (https?:\/\/\S+)$/i);
    if(urlMatch){if(!plugin){unavailable();return true;}run(plugin.openUrl({url:urlMatch[1]}),"نشانی وب در مرورگر گوشی باز شد.");return true;}
    const appOpen=q.match(/^(?:الی\s+)?(?:(?:برنامه|اپلیکیشن)\s+)?(.+?)(?:\s+(?:رو|را))?\s+(?:باز کن|اجرا کن|بازش کن)$/i)
      || q.match(/^(?:الی\s+)?(?:برو|وارد شو)\s+(?:به\s+|داخل\s+|تو\s+)?(.+)$/i);
    if(appOpen){if(!plugin){unavailable();return true;}const appName=appOpen[1].trim().replace(/^(?:برنامه|اپلیکیشن)\s+/,"");run(plugin.openApp({name:appName}).then(result=>({message:result?.opened?"برنامه "+(result.appName||appName)+" باز شد.":"بازشدن برنامه تأیید نشد."})), "درخواست بازکردن برنامه ارسال شد.");return true;}
    const fieldText=q.match(/^(?:الی )?(?:داخل فیلد|در قسمت|داخل کادر) (.+?) بنویس (.+)$/i);
    if(fieldText){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"setText",text:fieldText[1].trim(),value:fieldText[2].trim()}),"متن برای فیلد انتخاب‌شده ارسال شد.");return true;}
    const clickTarget=q.match(/^(?:الی )?(?:روی متن|روی دکمه|دکمه) (.+?) (?:بزن|کلیک کن)$/i);
    if(clickTarget){
      if(!plugin){unavailable();return true;}
      const target=clickTarget[1].trim();
      const risky=/(حذف|پاک|پرداخت|خرید|ارسال|تأیید|تایید|ثبت نهایی|لغو اشتراک|delete|pay|purchase|send|confirm)/i.test(target);
      const execute=()=>plugin.accessibilityCommand({action:"clickText",text:target});
      if(risky){pendingAction={requiresBiometric:risky,label:"لمس گزینه «"+target+"»",run:execute};updatePendingConfirmation();say("این گزینه ممکن است عملیات مهمی انجام دهد. برای ادامه تأیید کن یا لغو بگو.");}
      else run(execute(),"درخواست لمس گزینه ارسال شد.");
      return true;
    }
    if(/^(?:الی )?(?:به خانه گوشی برو|صفحه اصلی گوشی رو باز کن)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"home"}),"صفحه اصلی گوشی باز شد.");return true;}
    if(/^(?:الی )?(?:برنامه های باز رو نشون بده|برنامه های اخیر رو باز کن)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"recents"}),"نمای برنامه‌های اخیر باز شد.");return true;}
    if(/^(?:الی )?(?:صفحه رو پایین ببر|اسکرول پایین|برو پایین صفحه)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"scrollDown"}),"صفحه به پایین پیمایش شد.");return true;}
    if(/^(?:الی )?(?:صفحه رو بالا ببر|اسکرول بالا|برو بالای صفحه)$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"scrollUp"}),"صفحه به بالا پیمایش شد.");return true;}
    const tap=q.match(/^(?:الی )?(?:روی متن|دکمه) (.+?) (?:بزن|کلیک کن)$/i);
    if(tap){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"clickText",text:tap[1]}),"درخواست لمس متن به سرویس دسترس‌پذیری ارسال شد.");return true;}
    if(/^(?:الی )?برگرد به صفحه قبل$/i.test(q)){if(!plugin){unavailable();return true;}run(plugin.accessibilityCommand({action:"back"}),"فرمان بازگشت ارسال شد.");return true;}
    if (window.ELIDeviceBrain && window.ELIDeviceBrain.handle(q)) return true;
    return false;
  }
  function runLocalCommand(raw) {
    const q = normalizeEliCommand(raw);
    const weatherRequest = q.match(/^(?:گزارش |وضعیت )?(?:آب و هوا|هوا)(?:ی امروز)?(?: (?:در|شهر) (.+))?$/i);
    if (weatherRequest) {
      const city = String(weatherRequest[1] || "").trim();
      const reportWeather = async (latitude, longitude, placeLabel) => {
        try {
          const endpoint = "https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(latitude) +
            "&longitude=" + encodeURIComponent(longitude) +
            "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code" +
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto";
          const response = await fetch(endpoint);
          if (!response.ok) throw new Error("سرویس هواشناسی پاسخ معتبر نداد.");
          const data = await response.json();
          const current = data.current || {}, daily = data.daily || {};
          const weatherNames = {0:"آسمان صاف",1:"عمدتاً صاف",2:"کمی ابری",3:"ابری",45:"مه‌آلود",48:"مه یخ‌زده",51:"نم‌نم باران",53:"بارش نم‌نم",55:"بارش ریز شدید",61:"باران خفیف",63:"باران",65:"باران شدید",71:"برف خفیف",73:"بارش برف",75:"برف شدید",80:"رگبار خفیف",81:"رگبار",82:"رگبار شدید",95:"رعدوبرق",96:"رعدوبرق همراه تگرگ",99:"رعدوبرق شدید"};
          const description = weatherNames[Number(current.weather_code)] || "وضعیت متغیر";
          const temp = Math.round(Number(current.temperature_2m));
          const feels = Math.round(Number(current.apparent_temperature));
          const high = Math.round(Number(daily.temperature_2m_max?.[0]));
          const low = Math.round(Number(daily.temperature_2m_min?.[0]));
          const rain = Number(daily.precipitation_probability_max?.[0]);
          const wind = Math.round(Number(current.wind_speed_10m));
          const humidity = Math.round(Number(current.relative_humidity_2m));
          const message = "گزارش آب‌وهوا برای " + placeLabel + ": " + description +
            ". دمای فعلی " + temp + " درجه و دمای احساسی " + feels + " درجه است. " +
            "بیشینه امروز " + high + " و کمینه " + low + " درجه. رطوبت " + humidity +
            " درصد، سرعت باد " + wind + " کیلومتر بر ساعت" +
            (Number.isFinite(rain) ? " و احتمال بارش " + Math.round(rain) + " درصد" : "") + ".";
          setMessage(message); say(message, true, false);
        } catch (error) {
          say("گزارش آب‌وهوا دریافت نشد: " + (error?.message || "اتصال به سرویس هواشناسی برقرار نشد."), false);
        }
      };
      if (city) {
        (async () => {
          try {
            const response = await fetch("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(city) + "&count=1&language=fa&format=json");
            if (!response.ok) throw new Error("جست‌وجوی شهر ناموفق بود.");
            const result = await response.json(), place = result.results?.[0];
            if (!place) throw new Error("این شهر پیدا نشد؛ نام شهر را دقیق‌تر بگو.");
            await reportWeather(place.latitude, place.longitude, place.name);
          } catch (error) { say(error?.message || "نام شهر شناسایی نشد.", false); }
        })();
      } else if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          position => reportWeather(position.coords.latitude, position.coords.longitude, "موقعیت فعلی گوشی"),
          () => say("برای گزارش هوای محل فعلی، اجازه مکان را بده؛ یا نام شهر را بگو. مثال: گزارش آب‌وهوا در تهران.", false),
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
        );
      } else {
        say("مکان‌یابی در این مرورگر در دسترس نیست؛ نام شهر را بگو. مثال: گزارش آب‌وهوا در تهران.", false);
      }
      return true;
    }
    const taskMemory = window.ELITaskMemory;
    const missionAPI = window.ELIMissionOrchestrator;
    const environmentMap = window.ELIEnvironmentMap;
    // Natural-language planning is deliberately separate from executable missions.
    const naturalPlan = q.match(/^(?:الی )?(?:برنامه.?ریزی کن|طرح مأموریت|برای من برنامه بساز)\s*[:：-]\s*(.+)$/i);
    if (naturalPlan) {
      const planner = window.ELIMissionPlanner;
      if (!planner) { say("برنامه‌ریز مأموریت بارگیری نشده است؛ صفحه را تازه‌سازی کن.", false); return true; }
      try {
        const plan = planner.build(naturalPlan[1]);
        let saved = null;
        if (taskMemory) {
          saved = taskMemory.create(plan.objective, {requiresConfirmation:true});
          plan.steps.forEach(step => taskMemory.addStep(saved.id, step.title, {requiresConfirmation:true}));
        }
        say(planner.format(plan) + (saved ? " طرح در حافظه همین گوشی ذخیره شد. برای دیدن وضعیت بگو «مأموریت‌های من». این طرح هنوز هیچ اقدامی اجرا نمی‌کند." : " حافظه مأموریت در دسترس نیست؛ طرح فقط نمایش داده شد."), false);
      } catch(error) { say("ساخت طرح مأموریت ناموفق بود: " + String(error?.message || error), false); }
      return true;
    }
    // Voice/text mission commands. Each step gets its own one-shot gateway approval.
    const missionCreate = q.match(/^(?:الی )?(?:مأموریت بساز|مأموریت جدید)\s*[:：]?\s*(.+)$/i);
    if (missionCreate) {
      if (!missionAPI) { say("مدیریت مأموریت بارگیری نشده است؛ صفحه را یک‌بار تازه‌سازی کن.", false); return true; }
      try {
        const parts = missionCreate[1].split("|").map(part => part.trim()).filter(Boolean);
        const title = parts.shift();
        const capabilities = ["connectivity.bluetooth","connectivity.wifi","echo.acoustic","camera.live","location.gps"];
        const steps = parts.map((part,index) => {
          const match = capabilities.find(id => part.startsWith(id + "."));
          if (!match) throw new Error("قابلیت گام " + (index+1) + " معتبر نیست. شناسه‌های مجاز: camera.live، location.gps، echo.acoustic، connectivity.wifi، connectivity.bluetooth");
          const rest = part.slice(match.length+1);
          const split = rest.indexOf(":");
          if (split < 1) throw new Error("ساختار گام " + (index+1) + " درست نیست؛ بنویس capability.operation: شرح گام");
          return { capability:match, operation:rest.slice(0,split).trim(), title:rest.slice(split+1).trim(), args:{} };
        });
        if (!steps.length) throw new Error("حداقل یک گام لازم است. نمونه: مأموریت بساز: بررسی دوربین | camera.live.startAnalysis: شروع تحلیل زنده");
        const mission = missionAPI.create(title,steps);
        if(taskMemory){
          const ledgerTask=taskMemory.create(title,{requiresConfirmation:true});
          steps.forEach(step=>taskMemory.addStep(ledgerTask.id,step.title,{requiresConfirmation:true}));
          missionAPI.linkTaskMemory(mission.id,ledgerTask.id);
        }
        const prepared = missionAPI.prepareNext(mission.id);
        pendingAction = {
          label: "مأموریت «"+mission.title+"»؛ گام ۱ از "+steps.length+": "+steps[0].title,
          run: async () => {
            const result = await missionAPI.confirmStep(mission.id);
            say("گام اول اجرا شد، اما هنوز راستی‌آزمایی نشده است. نتیجه را بررسی کن و بگو «راستی‌آزمایی موفق: توضیح نتیجه» یا «راستی‌آزمایی ناموفق: علت». گام بعدی تا آن زمان قفل است.", false);
            return result;
          },
          cancel: () => missionAPI.cancel(mission.id)
        };
        updatePendingConfirmation();
        say("مأموریت ثبت شد و "+steps.length+" گام دارد. فقط گام اول آماده اجراست؛ "+prepared.summary+" . برای اجرا بگو «تأیید» و برای توقف «لغو».", false);
      } catch(error) { say("ساخت یا آماده‌سازی مأموریت کامل نشد؛ اگر مأموریت ثبت شده باشد در فهرست باقی می‌ماند: "+String(error?.message||error),false); }
      return true;
    }
    const missionVerify = q.match(/^(?:الی )?(?:راستی.?آزمایی|بررسی نتیجه مأموریت|نتیجه گام)\s*(موفق|ناموفق)\s*(?:[:：-]\s*|\s+)(.+)$/i);
    if (missionVerify) {
      if (!missionAPI) { say("مدیریت مأموریت در دسترس نیست.",false); return true; }
      try {
        const active = missionAPI.list().filter(item => item.status === "awaiting_verification").sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        if (!active) throw new Error("مأموریتی در انتظار راستی‌آزمایی پیدا نشد.");
        const passed = missionVerify[1] === "موفق";
        const updated = missionAPI.verifyStep(active.id,active.currentStep,passed,missionVerify[2]);
        if (!passed) say("راستی‌آزمایی ناموفق ثبت شد؛ مأموریت متوقف شد و هیچ گام بعدی اجرا نمی‌شود.",false);
        else if (updated.status === "completed") say("همه گام‌های مأموریت با شواهد ثبت‌شده راستی‌آزمایی شدند. مأموریت تکمیل شد.");
        else say("نتیجه این گام ثبت و تأیید شد. برای آماده‌سازی گام بعدی بگو «گام بعدی مأموریت». اجرای آن دوباره به تأیید جداگانه نیاز دارد.");
      } catch(error) { say("ثبت راستی‌آزمایی انجام نشد: "+String(error?.message||error),false); }
      return true;
    }
    if (/^(?:الی )?(?:گام بعدی مأموریت|گام بعدی|ادامه مأموریت)$/i.test(q)) {
      if (!missionAPI) { say("مدیریت مأموریت در دسترس نیست.",false); return true; }
      try {
        const active = missionAPI.list().filter(item => item.status === "ready").sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        if (!active) throw new Error("مأموریت آماده ادامه پیدا نشد؛ ابتدا گام قبلی را راستی‌آزمایی کن.");
        const prepared = missionAPI.prepareNext(active.id);
        if (prepared.complete) { say("این مأموریت قبلاً تکمیل شده است."); return true; }
        pendingAction = {
          label:"مأموریت «"+active.title+"»؛ گام "+(prepared.stepIndex+1)+" از "+active.steps.length+": "+active.steps[prepared.stepIndex].title,
          run: async () => {
            const result = await missionAPI.confirmStep(active.id);
            say("این گام اجرا شد اما هنوز راستی‌آزمایی نشده است. پس از بررسی، نتیجه را با فرمان «راستی‌آزمایی موفق: توضیح نتیجه» یا «راستی‌آزمایی ناموفق: علت» ثبت کن.",false);
            return result;
          },
          cancel: () => missionAPI.cancel(active.id)
        };
        updatePendingConfirmation();
        say("گام بعدی آماده است: "+prepared.summary+" . برای اجرای همین گام بگو «تأیید»؛ برای لغو مأموریت بگو «لغو».",false);
      } catch(error) { say("آماده‌سازی گام بعدی ناموفق بود: "+String(error?.message||error),false); }
      return true;
    }
    if (/^(?:الی )?(?:راهنمای مأموریت|چطور مأموریت بسازم|راهنمای اجرای چندمرحله‌ای)$/i.test(q)) {
      say("برای ساخت مأموریت می‌توانی بگویی «مأموریت بساز: عنوان | camera.live.startAnalysis: شروع تحلیل زنده | camera.live.stopAnalysis: توقف تحلیل زنده». شناسه قابلیت و عملیات باید دقیق باشد؛ این قالب فنی را می‌توانی در پیام هم وارد کنی. هر گام جداگانه تأیید می‌خواهد. پس از اجرا بگو «راستی‌آزمایی موفق توضیح نتیجه» یا «راستی‌آزمایی ناموفق علت». سپس بگو «گام بعدی». برای دیدن فهرست بگو «مأموریت‌های من». طرح‌های عادی با فرمان «برنامه‌ریزی کن: موضوع» فقط ذخیره و نمایش داده می‌شوند و هیچ دستگاهی را فعال نمی‌کنند.",false);
      return true;
    }
    if (/^(?:الی )?(?:فهرست مأموریت‌ها|وضعیت مأموریت‌ها|مأموریت‌های من|مأموریت‌هام|مأموریت هام|گزارش مأموریت‌ها)(?: رو)?(?: بگو)?$/i.test(q)) {
      if (!missionAPI) { say("مدیریت مأموریت در دسترس نیست.",false); return true; }
      const items=missionAPI.list();
      if (!items.length) say("هنوز مأموریتی ثبت نشده است.");
      else say("مأموریت‌ها: "+items.slice(-5).map(item => item.title+"؛ وضعیت: "+item.status+"؛ گام "+Math.min(item.currentStep+1,item.steps.length)+" از "+item.steps.length).join(" | "));
      return true;
    }
    const cameraSafetyCommand=/^(?:الی )?(?:خطرهای دوربین را بررسی کن|صحنه دوربین را برای خطر بررسی کن|محیط دوربین را از نظر ایمنی بررسی کن)$/i.test(q);
    if(cameraSafetyCommand){
      if(!stream){$("cameraWorkspace")?.scrollIntoView({behavior:"smooth",block:"center"});say("برای بررسی ایمنی، ابتدا دوربین را با دکمه روشن کن و مجوزش را بده؛ سپس همین فرمان را تکرار کن.",false);}
      else analyzeFrame(true,"safety");
      return true;
    }
    if(window.ELIGuardian&&/^(?:الی )?(?:گزارش آخر را پیگیری کن|گزارش آخر در حال بررسی است)$/i.test(q)){
      try{const report=window.ELIGuardian.updateLatestStatus("in_review");renderGuardianReport(report);say("وضعیت آخرین گزارش به «در حال بررسی» تغییر کرد.");}catch(error){say(error.message,false);}return true;
    }
    if(window.ELIGuardian&&/^(?:الی )?(?:گزارش آخر حل شد|گزارش آخر برطرف شد)$/i.test(q)){
      try{const report=window.ELIGuardian.updateLatestStatus("resolved");renderGuardianReport(report);say("آخرین گزارش به‌عنوان حل‌شده علامت خورد؛ متن و سابقه گزارش حفظ شد.");}catch(error){say(error.message,false);}return true;
    }
    if(window.ELIGuardian&&/^(?:الی )?(?:گزارش آخر را باز کن|گزارش آخر هنوز باز است)$/i.test(q)){
      try{const report=window.ELIGuardian.updateLatestStatus("open");renderGuardianReport(report);say("آخرین گزارش دوباره باز شد.");}catch(error){say(error.message,false);}return true;
    }
    if(environmentMap&&/^(?:الی )?(?:ثبت یافته‌های دوربین در نقشه|ذخیره مشاهدات دوربین در نقشه)$/i.test(q)){
      if(!pendingCameraMapObservations.length){say("پیش‌نویس تازه‌ای از تحلیل دوربین وجود ندارد؛ ابتدا بررسی ایمنی صحنه را اجرا کن.",false);return true;}
      const draft=pendingCameraMapObservations.map(item=>({...item}));
      pendingAction={label:"ثبت "+draft.length+" مشاهده تصویری در نقشه محیط (بدون مختصات جغرافیایی)",run:()=>{
        draft.forEach(item=>environmentMap.add(item.label,{direction:item.direction,kind:item.kind,confidence:item.confidence,source:"camera_review"}));
        pendingCameraMapObservations=[];renderEnvironmentMap();say(draft.length+" مشاهده تصویری با برچسب «پیش‌نویس دوربین» در مرکز نقشه نسبی ثبت شد؛ جهت جغرافیایی حدس زده نشده است.");
      },cancel:()=>{}};
      updatePendingConfirmation();say("این موارد فقط پیش‌نویس تحلیل تصویرند، نه تشخیص قطعی. برای ذخیره در مرکز نقشه بگو «تأیید»؛ برای لغو بگو «لغو».");return true;
    }
    const guardianMatch=q.match(/^(?:الی )?(?:بررسی تهدید|ثبت تهدید|خطر را بررسی کن)\s*[:：-]?\s*(.+)$/i);
    if(window.ELIGuardian&&guardianMatch){
      try{const report=window.ELIGuardian.analyze(guardianMatch[1]);renderGuardianReport(report);say(report.severity==="urgent"?"احتمال خطر فوری گزارش شده است. ابتدا به محل امن برو و با خدمات اضطراری محل تماس بگیر. من هیچ اقدام تهاجمی یا تماس خودکاری انجام نمی‌دهم.":"گزارش دریافت شد و راهنمای ایمنی نمایش داده شد. این گزارش هنوز راستی‌آزمایی نشده است.");}
      catch(error){say("بررسی گزارش ناموفق بود: "+error.message,false);}
      return true;
    }
    if(window.ELIGuardian&&/^(?:الی )?(?:گزارش تهدیدها|گزارش نگهبان|وضعیت نگهبان امنیتی)$/i.test(q)){
      const report=window.ELIGuardian.summary();say("گزارش‌های ثبت‌شده: "+report.count+"؛ باز: "+report.open+"؛ در حال بررسی: "+report.inReview+"؛ حل‌شده: "+report.resolved+"؛ موارد با احتمال فوریت: "+report.urgent+"؛ امنیت دیجیتال یا محیطی: "+report.elevated+". این‌ها گزارش کاربرند، نه تشخیص قطعی.");return true;
    }
    const envAdd=q.match(/^(?:الی )?(?:نقطه محیطی|ثبت نقطه محیط|نقطه نقشه)\s*[:：-]?\s*(.+)$/i);
    if(environmentMap&&envAdd){
      const label=envAdd[1].trim();
      const directionMatch=label.match(/^(شمال شرق|شمال غرب|جنوب شرق|جنوب غرب|شمال|جنوب|شرق|غرب)\s+(.+)$/);
      const directions={"شمال":"north","جنوب":"south","شرق":"east","غرب":"west","شمال شرق":"northeast","شمال غرب":"northwest","جنوب شرق":"southeast","جنوب غرب":"southwest"};
      const direction=directionMatch?directions[directionMatch[1]]:"center";
      const pointLabel=directionMatch?directionMatch[2]:label;
      try{const point=environmentMap.add(pointLabel,{direction,kind:/پله|سیم|شیشه|گودال|خطر/.test(pointLabel)?"hazard":/مانع|میز|صندلی|دیوار/.test(pointLabel)?"obstacle":/در|ورودی/.test(pointLabel)?"entrance":"landmark",confidence:"low"});say("نقطه «"+point.label+"» در "+(directionMatch?directionMatch[1]:"مرکز")+" نقشه محیط ثبت شد. این یادداشت هنوز اندازه‌گیری خودکار نیست.");renderEnvironmentMap();}catch(error){say("ثبت نقطه ناموفق بود: "+error.message,false);}
      return true;
    }
    if(environmentMap&&/^(?:الی )?(?:گزارش نقشه محیط|نقشه محیط من|نقاط محیط)$/i.test(q)){
      const report=environmentMap.summary();say("در نقشه محیط "+report.count+" نقطه ثبت شده؛ "+report.obstacles+" مانع یا خطر و "+report.entrances+" ورودی یا خروجی. برای دیدن نقشه بگو «الی نقشه محیط را باز کن».");return true;
    }
    if(environmentMap&&/^(?:الی )?(?:پاک کن|پاک کردن) نقشه محیط$/i.test(q)){
      pendingAction={label:"پاک‌کردن همه نقاط نقشه محیط",run:()=>{environmentMap.clear(true);renderEnvironmentMap();say("نقاط نقشه محیط پاک شدند.");}};
      updatePendingConfirmation();say("آیا همه نقاط نقشه محیط پاک شوند؟ بگو تأیید یا لغو.",false);return true;
    }
    const blockerMatch=q.match(/^(?:الی )?(?:مانع مأموریت|مانع ماموریت|ثبت مانع)\s*[:：-]?\s*(.+)$/i);
    if(taskMemory&&blockerMatch){
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت بازی برای ثبت مانع وجود ندارد.");
      else { try { const task=tasks[tasks.length-1],updated=taskMemory.update(task.id,{status:"blocked",blockers:[...task.blockers,blockerMatch[1]]}); say("مانع مأموریت «"+updated.title+"» ذخیره شد؛ ابتدا راه رفع مانع را بررسی می‌کنیم."); } catch(error){say("ثبت مانع ناموفق بود: "+error.message,false);} }
      return true;
    }
    if(taskMemory&&/^(?:الی )?(?:رفع مانع مأموریت|رفع مانع ماموریت|مانع برطرف شد)$/i.test(q)){
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت بازی وجود ندارد.");
      else { const task=taskMemory.update(tasks[tasks.length-1].id,{status:"in_progress",blockers:[]}); say("موانع ثبت‌شده برای «"+task.title+"» پاک شد؛ اگر مانعی باقی مانده، دوباره اعلام کن."); }
      return true;
    }
    if(taskMemory&&/^(?:الی )?(?:مأموریت را متوقف کن|ماموریت را متوقف کن|فعلاً مأموریت را نگه دار)$/i.test(q)){
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت بازی برای توقف وجود ندارد.");
      else { const task=taskMemory.update(tasks[tasks.length-1].id,{status:"paused"}); say("مأموریت «"+task.title+"» متوقف موقت شد؛ اطلاعاتش حفظ شد."); }
      return true;
    }
    if (taskMemory && /^(?:الی )?(?:گام جدید|افزودن گام)\s*[:：-]?\s*(.+)$/i.test(q)) {
      const match=q.match(/^(?:الی )?(?:گام جدید|افزودن گام)\s*[:：-]?\s*(.+)$/i);
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("ابتدا یک مأموریت ثبت کن.");
      else { try { const task=taskMemory.addStep(tasks[tasks.length-1].id,match[1]); say("گام به مأموریت «"+task.title+"» اضافه شد: "+match[1]+". این گام هنوز اجرا نشده است."); } catch(error){say("افزودن گام ناموفق بود: "+error.message,false);} }
      return true;
    }
    const stepResultMatch=q.match(/^(?:الی )?(?:نتیجه گام|نتیجه مرحله)\s*(\d+)\s*[:：-]\s*(.+)$/i);
    if(taskMemory&&stepResultMatch){
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت بازی برای ثبت نتیجه وجود ندارد.");
      else { try { const task=tasks[tasks.length-1],updated=taskMemory.recordStepResult(task.id,Number(stepResultMatch[1])-1,stepResultMatch[2]); say("نتیجه گزارش‌شده برای گام "+stepResultMatch[1]+" در مأموریت «"+updated.title+"» ذخیره شد؛ هنوز تکمیل نشده است."); } catch(error){say("ثبت نتیجه ناموفق بود: "+error.message,false);} }
      return true;
    }
    const completedStepMatch=q.match(/^(?:الی )?(?:گام )?(\d+) (?:انجام شد|تکمیل شد)$/i);
    if(taskMemory&&completedStepMatch){
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت بازی برای ثبت پیشرفت وجود ندارد.");
      else { try { const task=tasks[tasks.length-1],updated=taskMemory.completeStep(task.id,Number(completedStepMatch[1])-1); say("تکمیل گام "+completedStepMatch[1]+" در مأموریت «"+updated.title+"» ثبت شد."); } catch(error){say("ثبت پیشرفت ناموفق بود: "+error.message,false);} }
      return true;
    }
    if (taskMemory && /^(?:الی )?(?:گزارش مأموریت ها|گزارش ماموریت ها|مأموریت های من|ماموریت های من)$/i.test(q)) {
      const tasks = taskMemory.list();
      if (!tasks.length) say("هنوز مأموریتی ثبت نشده است. برای ثبت بگو «الی مأموریت جدید: عنوان کار».");
      else {
        const labels = {planned:"برنامه‌ریزی‌شده",in_progress:"در حال انجام",blocked:"متوقف به‌دلیل مانع",paused:"مکث‌شده",completed:"تکمیل‌شده",cancelled:"لغوشده"};
        say("مأموریت‌های ذخیره‌شده: " + tasks.slice(-8).map((t,n)=>(n+1)+") "+t.title+"؛ "+(labels[t.status]||t.status)+"؛ "+t.currentStep+" از "+t.steps.length+" گام").join(" | "));
      }
      return true;
    }
    const createTaskMatch = q.match(/^(?:الی )?(?:مأموریت جدید|ماموریت جدید|ثبت مأموریت|ثبت ماموریت)\s*[:：-]?\s*(.+)$/i);
    if (taskMemory && createTaskMatch) {
      try { const task=taskMemory.create(createTaskMatch[1]); say("مأموریت «"+task.title+"» در حافظه همین گوشی ثبت شد. هنوز هیچ کاری اجرا نشده؛ برای افزودن گام‌ها و پیگیری، جزئیات را بگو."); }
      catch(error){ say("ثبت مأموریت ناموفق بود: "+error.message,false); }
      return true;
    }
    if (taskMemory && /^(?:الی )?(?:ادامه مأموریت|ادامه ماموریت|وضعیت مأموریت بعدی|وضعیت ماموریت بعدی)$/i.test(q)) {
      const tasks=taskMemory.list().filter(t=>!["completed","cancelled"].includes(t.status));
      if(!tasks.length) say("مأموریت باز و ناتمامی وجود ندارد.");
      else {
        const task=tasks[tasks.length-1],resume=taskMemory.resume(task.id),next=task.steps.find(x=>x.status!=="completed");
        say("مأموریت «"+task.title+"» بازیابی شد. "+(next?"گام بعدی ثبت‌شده: "+next.title+". ":"هنوز گامی تعریف نشده است. ")+(task.blockers.length?"موانع: "+task.blockers.join("، ")+". ":"")+resume.message+" برای اجرای هر اقدام حساس باید جداگانه تأیید بدهی.");
      }
      return true;
    }
    if (/^(?:الی )?(?:عیب یابی شبکه|شبکه رو عیب یابی کن|اینترنت رو بررسی کن|سلامت شبکه رو بررسی کن|وضعیت اینترنت رو کامل بررسی کن)$/i.test(q)) {
      runNetworkGuardian(true);
      return true;
    }
    if (/^(?:الی )?(?:درخواست های آفلاین رو ادامه بده|درخواست های ذخیره شده رو ادامه بده|کارهای آفلاین رو پیگیری کن)$/i.test(q)) {
      if (!navigator.onLine || !state.offlineQueue.length) {
        say(state.offlineQueue.length ? "هنوز اینترنت برقرار نیست؛ درخواست‌ها محفوظ می‌مانند." : "درخواست معوقی برای پیگیری وجود ندارد.");
        return true;
      }
      const pending = state.offlineQueue.slice();
      state.offlineQueue = [];
      save();
      say(pending.length + " درخواست ذخیره‌شده را به‌ترتیب پیگیری می‌کنم.");
      (async () => {
        for (const item of pending) {
          if (!navigator.onLine) {
            state.offlineQueue.push(...pending.slice(pending.indexOf(item)));
            state.offlineQueue = state.offlineQueue.slice(-30);
            save();
            say("اتصال دوباره قطع شد؛ درخواست‌های باقی‌مانده محفوظ ماندند.", false);
            break;
          }
          await ask(item.question, "main");
          if (sending) break;
        }
      })();
      return true;
    }
    if (/^(?:الی )?(?:گزارش آفلاین|چه چیزهایی آفلاین کار می کنه|حالت آفلاین رو توضیح بده)$/i.test(q)) {
      const queued = Array.isArray(state.offlineQueue) ? state.offlineQueue.length : 0;
      say("حالت آفلاین فعال است. فرمان‌های محلی و حافظه ذخیره‌شده قابل استفاده‌اند؛ پاسخ هوش ابری و اطلاعات زنده تا برگشت اینترنت در دسترس نیستند. " + (queued ? queued + " درخواست برای پیگیری بعد از اتصال ذخیره شده است." : "درخواستی در صف پیگیری نیست."));
      return true;
    }
    if (/^(?:الی )?(?:وضعیت ماژول ها|وضعیت ماژول ها رو بگو|چه ماژول هایی فعاله|گزارش قابلیت ها)$/i.test(q)) {
      const entries = window.ELICapabilities?.all?.() || [];
      if (!entries.length) { say("فهرست ماژول‌ها هنوز بارگذاری نشده است."); return true; }
      const labels = { "location.gps":"موقعیت‌یاب", "camera.live":"دوربین زنده", "echo.acoustic":"پژواک صوتی" };
      const report = entries.map(item => (labels[item.id] || item.id) + ": " +
        ({ready:"آماده",running:"در حال اجرا",paused:"متوقف",permission_required:"نیازمند مجوز",unavailable:"در دسترس نیست",error:"دارای خطا"}[item.state] || item.state)
      ).join("؛ ");
      say("گزارش ماژول‌ها: " + report);
      return true;
    }
    if (/^(?:الی )?(?:وضعیت پژواک|وضعیت ماژول پژواک رو بگو|پژواک آماده است)$/i.test(q)) {
      const echo = window.ELICapabilities?.get?.("echo.acoustic");
      if (!echo) { say("ماژول پژواک در این نسخه در دسترس نیست.", false); return true; }
      window.ELICapabilities.invoke("echo.acoustic", "getStatus")
        .then(status => say("وضعیت پژواک: دوربین " + (status.cameraActive ? "روشن" : "خاموش") +
          "؛ ورودی صوتی " + (status.microphoneActive ? "فعال" : "غیرفعال") +
          "؛ اسکن ذخیره‌شده " + Number(status.savedScans || 0) + " مورد."))
        .catch(error => say("وضعیت پژواک خوانده نشد: " + String(error?.message || error), false));
      return true;
    }
    if (/^(?:الی )?(?:شبکه(?:های| ها) وای.?فای (?:اطراف|نزدیک)(?: رو)? پیدا کن|وای.?فای رو اسکن کن|شبکه(?:های| ها) اطراف رو جست.?وجو کن|شبکه(?:های| ها) وای.?فای رو نشون بده)$/i.test(q)) {
      $("connectivityWorkspace")?.classList.remove("hidden");
      showPanel(false);
      scanWifiNetworks();
      say("جست‌وجوی شبکه‌های وای‌فای را شروع کردم.");
      return true;
    }
    if (/^(?:الی )?(?:دستگاه(?:های| ها) بلوتوث (?:اطراف|نزدیک)(?: رو)? پیدا کن|دستگاه(?:های| ها) اطراف رو اسکن کن|بلوتوث رو اسکن کن|دستگاه(?:های| ها) جدید بلوتوث رو پیدا کن)$/i.test(q)) {
      $("connectivityWorkspace")?.classList.remove("hidden");
      showPanel(false);
      scanBluetoothDevices();
      say("جست‌وجوی دستگاه‌های اطراف بلوتوث را شروع کردم.");
      return true;
    }
    if (/^(?:الی )?(?:دستگاه(?:های| ها) بلوتوث جفت(?:شده| شده)(?: رو)? (?:نشون بده|نمایش بده)|فهرست دستگاه(?:های| ها) جفت(?:شده| شده) بلوتوث(?: رو)?(?: بگو| نشون بده)?)$/i.test(q)) {
      $("connectivityWorkspace")?.classList.remove("hidden");
      showPanel(false);
      loadPairedBluetooth();
      say("در حال خواندن فهرست دستگاه‌های بلوتوثی جفت‌شده هستم.");
      return true;
    }
    if (/^(?:الی )?(?:وضعیت وای.?فای و بلوتوث|وضعیت اتصالات رو بگو|اتصالات گوشی چه وضعیه)$/i.test(q)) {
      const registry = window.ELICapabilities;
      const wifi = registry?.get?.("connectivity.wifi");
      const bluetooth = registry?.get?.("connectivity.bluetooth");
      if (!wifi && !bluetooth) { say("خواندن وضعیت مستقیم Wi-Fi و Bluetooth در این نسخه پشتیبانی نمی‌شود؛ می‌توانم صفحه تنظیمات اتصالات را باز کنم.", false); return true; }
      Promise.allSettled([
        wifi ? registry.invoke("connectivity.wifi", "getStatus") : Promise.reject(new Error("در دسترس نیست")),
        bluetooth ? registry.invoke("connectivity.bluetooth", "getStatus") : Promise.reject(new Error("در دسترس نیست"))
      ]).then(results => {
        const describe = (result, label, key) => result.status === "fulfilled"
          ? (result.value.readable === false ? label + ": وضعیت قابل خواندن نیست" : label + (result.value.enabled ? " روشن" : " خاموش"))
          : label + ": در دسترس نیست";
        say("وضعیت اتصالات؛ " + describe(results[0], "وای‌فای", "wifi") + "؛ " + describe(results[1], "بلوتوث", "bluetooth") + ".");
      });
      return true;
    }
    if (/^(?:الی )?(?:دوربین زنده رو روشن کن|دوربین رو روشن کن و تحلیل زنده رو شروع کن|دید زنده رو فعال کن)$/i.test(q)) {
      queueGatewayAction({
        capability: "camera.live", method: "start",
        args: { analysis: true }, summary: "روشن‌کردن دوربین و شروع تحلیل زنده"
      }, () => say("دوربین و تحلیل زنده فعال شدند."));
      return true;
    }
    if (/^(?:الی )?(?:تحلیل زنده رو متوقف کن|تحلیل دوربین رو خاموش کن)$/i.test(q)) {
      if (!window.ELICapabilities?.get?.("camera.live")) { say("ماژول دوربین در دسترس نیست.", false); return true; }
      window.ELICapabilities.invoke("camera.live", "stopAnalysis")
        .then(() => say("تحلیل زنده متوقف شد؛ دوربین برای استفاده بعدی باز می‌ماند."))
        .catch(error => say("توقف تحلیل ناموفق بود: " + String(error?.message || error), false));
      return true;
    }
    if (/^(?:الی )?(?:دوربین رو کامل خاموش کن|دوربین رو ببند)$/i.test(q)) {
      if (!window.ELICapabilities?.get?.("camera.live")) { say("ماژول دوربین در دسترس نیست.", false); return true; }
      window.ELICapabilities.invoke("camera.live", "stop")
        .then(() => say("دوربین خاموش شد."))
        .catch(error => say("خاموش‌کردن دوربین ناموفق بود: " + String(error?.message || error), false));
      return true;
    }
    if (/^(?:الی )?(?:وضعیت GPS رو بگو|دقت GPS رو بگو|جهت و سرعت حرکت من رو بگو|کیفیت مکان یابی رو بگو)$/i.test(q)) {
      announceGpsDiagnostics();
      return true;
    }
    if (/^(?:الی )?(?:موقعیت فعلی من رو بگیر|الان کجام|موقعیتم رو بررسی کن)$/i.test(q)) {
      queueGatewayAction({
        capability: "location.gps", method: "getCurrentPosition",
        args: { maximumAge: 0, timeout: 20000 },
        summary: "دریافت موقعیت فعلی GPS"
      }, position => say("موقعیت دریافت شد. دقت تقریبی GPS: " + Math.round(position.accuracy) + " متر. مختصات فقط روی همین دستگاه در دسترس است."));
      return true;
    }
    if (/^(?:الی )?(?:تصویرت رو بیار|تصویرتو بیار|آواتارت رو نشون بده|چهره ات رو نشون بده|خودت رو نشون بده|تصویر الی رو باز کن)$/i.test(q)) { openAvatar(); say("تصویرم را باز کردم."); return true; }
    if (/^(?:الی )?(?:تصویرت رو ببند|تصویرتو ببند|آواتار رو ببند|چهره ات رو ببند|تصویر الی رو مخفی کن)$/i.test(q)) { closeAvatar(); say("تصویرم بسته شد؛ گفت‌وگو و صدای من فعال می‌ماند."); return true; }
    if (/^(?:الی )?(?:تصویرت رو بیار پس زمینه|تصویرتو شناور کن|آواتارت رو شناور کن|تصویرت رو گوشه صفحه بیار)$/i.test(q)) { setAvatarFloating(true); return true; }
    if (/^(?:الی )?(?:تصویرت رو بزرگ کن|تصویرتو تمام صفحه کن|آواتار رو بزرگ کن)$/i.test(q)) { setAvatarFloating(false); return true; }
    const themeMatch = q.match(/^(?:الی )?(?:رنگ داخل اپ|رنگ اپ|رنگ برنامه|تم برنامه)(?: رو)? (?:به )?(آبی|بنفش|سبز|صورتی|کهربایی|طلایی) (?:تغییر بده|کن|بذار)$/i);
    if (themeMatch) { const themes={"آبی":"blue","بنفش":"purple","سبز":"emerald","صورتی":"rose","کهربایی":"amber","طلایی":"amber"}; setEliTheme(themes[themeMatch[1]]); return true; }
    if (/^(?:الی )?(?:آخرین موقعیت ذخیره ?شده رو بگو|موقعیت ذخیره ?شده رو بگو|لوکیشن ذخیره ?شده رو بگو)$/i.test(q)) {
      speakLastSavedLocation();
      return true;
    }
    if (/^(?:الی )?(?:آخرین موقعیت ذخیره ?شده رو باز کن|موقعیت ذخیره ?شده رو روی نقشه نشون بده)$/i.test(q)) {
      const item = state.savedLocations[0];
      if (!item) { say("هنوز هیچ موقعیتی ذخیره نکرده‌ای."); return true; }
      openMapWorkspace().then(ready => {
        if (!ready || !window.L) return;
        eliMap.setView([item.latitude, item.longitude], 16);
        if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
        eliMapUserMarker = window.L.marker([item.latitude, item.longitude]).addTo(eliMap).bindPopup(item.label).openPopup();
      });
      return true;
    }
    const saveAndRouteMatch = q.match(/^(?:الی )?(?:موقعیتم|لوکیشنم|موقعیت فعلی) رو ذخیره کن و مسیر (?:به|تا) (.+?) رو (?:پیدا کن|نشون بده)$/i);
    if (saveAndRouteMatch) {
      const destination = saveAndRouteMatch[1].trim();
      runEliWorkflow("ذخیره موقعیت و پیدا کردن مسیر", [
        { label: "دریافت موقعیت فعلی", run: async () => {
          const position = await getEliGpsPosition({ maximumAge: 0, timeout: 25000 });
          return position;
        }},
        { label: "ذخیره موقعیت روی گوشی", run: async () => {
          if (!eliGpsLastPosition) throw new Error("موقعیت دریافت نشده است.");
          saveEliLocation(eliGpsLastPosition, "موقعیت فعلی");
          eliMapPosition = { lat: eliGpsLastPosition.latitude, lon: eliGpsLastPosition.longitude };
        }},
        { label: "بازکردن نقشه و محاسبه مسیر", run: async () => {
          const ready = await openMapWorkspace();
          if (!ready) throw new Error("نقشه باز نشد؛ اتصال اینترنت را بررسی کن.");
          if (!window.L) throw new Error("کتابخانه نقشه در دسترس نیست.");
          if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
          eliMapUserMarker = window.L.marker([eliMapPosition.lat, eliMapPosition.lon]).addTo(eliMap).bindPopup("موقعیت ذخیره‌شده");
          eliMap.setView([eliMapPosition.lat, eliMapPosition.lon], 14);
          const routed = await routeToDestination(destination);
          if (!routed) throw new Error("محاسبه مسیر انجام نشد؛ مقصد یا اتصال نقشه را بررسی کن.");
        }}
      ]);
      return true;
    }
    if (/^(?:الی )?(?:موقعیتم|لوکیشنم|موقعیت فعلی) رو ذخیره کن و نقشه رو باز کن$/i.test(q)) {
      runEliWorkflow("ذخیره موقعیت و نمایش روی نقشه", [
        { label: "دریافت موقعیت فعلی", run: async () => getEliGpsPosition({ maximumAge: 0, timeout: 25000 }) },
        { label: "ذخیره محلی", run: async () => {
          if (!eliGpsLastPosition) throw new Error("موقعیت دریافت نشده است.");
          saveEliLocation(eliGpsLastPosition, "موقعیت فعلی");
          eliMapPosition = { lat: eliGpsLastPosition.latitude, lon: eliGpsLastPosition.longitude };
        }},
        { label: "نمایش موقعیت روی نقشه", run: async () => {
          const ready = await openMapWorkspace();
          if (!ready || !window.L) throw new Error("نقشه در دسترس نیست.");
          if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
          eliMapUserMarker = window.L.marker([eliMapPosition.lat, eliMapPosition.lon]).addTo(eliMap).bindPopup("موقعیت ذخیره‌شده").openPopup();
          eliMap.setView([eliMapPosition.lat, eliMapPosition.lon], 16);
        }}
      ]);
      return true;
    }
    const mentionsLocation = /لوکیشن|موقعیت/i.test(q);
    const locationShareRequest = mentionsLocation && /بفرست|ارسال کن/i.test(q);
    const locationSaveRequest = mentionsLocation && /سیو کن|ذخیره کن/i.test(q);
    if (locationShareRequest || locationSaveRequest) {
      const alsoSave = locationSaveRequest;
      say("موقعیت دقیق را دریافت می‌کنم؛ اگر مجوز لازم باشد گوشی از تو اجازه می‌خواهد.");
      getEliGpsPosition({ maximumAge: 0, timeout: 25000 }).then(position => {
        const item = alsoSave
          ? saveEliLocation(position, "موقعیت ذخیره‌شده")
          : { mapUrl: "https://maps.google.com/?q=" + encodeURIComponent(position.latitude + "," + position.longitude) };
        if (alsoSave) say("موقعیت روی همین گوشی ذخیره شد. دقت تقریبی " + Math.round(position.accuracy) + " متر.");
        if (locationShareRequest) {
          const shareText = "موقعیت من: " + item.mapUrl + "\nمختصات: " +
            position.latitude.toFixed(6) + ", " + position.longitude.toFixed(6) +
            "\nدقت تقریبی GPS: " + Math.round(position.accuracy) + " متر";
          pendingAction = {
            requiresBiometric: false,
            label: "بازکردن پنجره اشتراک‌گذاری موقعیت؛ انتخاب مخاطب و ارسال نهایی با خودت",
            run: async () => {
              const plugin = nativeDevicePlugin();
              if (!plugin || typeof plugin.shareText !== "function") {
                throw new Error("اشتراک‌گذاری مستقیم در نسخه اندروید به‌روز ELI در دسترس نیست.");
              }
              await plugin.shareText({ title: "اشتراک‌گذاری موقعیت ELI", text: shareText });
              say("پنجره اشتراک‌گذاری باز شد. مخاطب و برنامه را خودت انتخاب کن و ارسال نهایی را همان‌جا انجام بده.");
            }
          };
          updatePendingConfirmation();
          say("موقعیت آماده اشتراک‌گذاری است. برای بازکردن پنجره ارسال، بگو «تأیید»؛ بعد مخاطب را خودت انتخاب کن. بدون تأیید چیزی ارسال نمی‌شود.");
        } else {
          say("موقعیت فعلی با موفقیت در حافظه محلی ELI ذخیره شد.");
        }
      }).catch(error => say(error.message, false));
      return true;
    }
    if (/^(?:الی )?(?:موقعیت فعلی رو بگو|مکان من کجاست|الان کجا هستم)$/i.test(q)) {
      say("درخواست موقعیت فعلی را می‌گیرم؛ اگر اولین بار باشد، اجازه مکان‌یابی گوشی پرسیده می‌شود.");
      getEliGpsPosition().then(position => {
        say("موقعیت فعلی دریافت شد. عرض جغرافیایی "+position.latitude.toFixed(6)+" و طول جغرافیایی "+position.longitude.toFixed(6)+" است؛ دقت تقریبی "+Math.round(position.accuracy)+" متر. این مختصات فقط روی همین دستگاه در این مرحله استفاده می‌شود.");
      }).catch(error => say(error.message, false));
      return true;
    }
    if (/^(?:الی )?(?:ردیابی موقعیت رو شروع کن|مکان‌یابی پیوسته رو روشن کن)$/i.test(q)) {
      try { startEliGpsTracking(); say("ردیابی موقعیت فعال شد. تا وقتی فرمان توقف ندهی، موقعیت در همین دستگاه به‌روزرسانی می‌شود."); }
      catch (error) { say(error.message, false); }
      return true;
    }
    if (/^(?:الی )?(?:ردیابی موقعیت رو متوقف کن|مکان‌یابی پیوسته رو خاموش کن|دیگه موقعیتم رو دنبال نکن)$/i.test(q)) {
      stopEliGpsTracking(); say("ردیابی پیوسته موقعیت متوقف شد.");
      return true;
    }
    if (/^(?:الی )?(?:مسیر (?:را|رو) دوباره محاسبه کن|مسیریابی مجدد کن|مسیر جدید پیدا کن)$/i.test(q)) {
      if (!eliGpsActiveRoute) { say("هنوز مسیر فعالی نداریم؛ اول مقصد را مشخص کن."); return true; }
      const active = eliGpsActiveRoute;
      routeToDestination(active.destination, { showMap: true, preference: active.preference });
      return true;
    }
    const routeChoiceMatch = q.match(/^(?:الی )?(کوتاه ترین|سریع ترین|بهترین) مسیر (?:به |تا )(.+?)(?: رو)?(?: بگو| چیه| چیست| پیدا کن| حساب کن)?$/i);
    if (routeChoiceMatch) {
      const preference = routeChoiceMatch[1].includes("کوتاه") ? "shortest" : "fastest";
      routeToDestination(routeChoiceMatch[2].trim(), { showMap:false, preference });
      return true;
    }
    const spokenRouteMatch = q.match(/^(?:الی )?(?:مسیر|راه) (?:به |تا )(.+?)(?: رو)? (?:بگو|چیه|چی هست|پیشنهاد بده)$/i);
    if (spokenRouteMatch) {
      routeToDestination(spokenRouteMatch[1].trim(), { showMap:false, preference:"fastest" });
      return true;
    }
    const routeMatch = q.match(/^(?:الی )?(?:(?:سه|چند|چندتا|۳|3) مسیر|مسیرها|مسیر) (?:به |تا )(.+?) (?:نشون بده|نمایش بده|پیدا کن|رو نقشه بذار|روی نقشه قرار بده|روی نقشه بکش)$/i);
    if (routeMatch) { routeToDestination(routeMatch[1]); return true; }
    if (/^(?:الی )?(?:(?:سه|چند|چندتا) مسیر نشون بده|مسیرها رو نشون بده)$/i.test(q)) { openMapWorkspace(); say("مقصد را در کادر نقشه بنویس یا بگو؛ بعد مسیرهای موجود را روی نقشه می‌کشم."); return true; }
    if (/^(?:الی )?(?:نقشه رو باز کن|نقشه داخلی رو باز کن|موقعیت من رو روی نقشه نشون بده)$/i.test(q)) { openMapWorkspace(); if (eliMapPosition) { window.L?.marker([eliMapPosition.lat,eliMapPosition.lon]).addTo(eliMap); } else locateOnMap(true); return true; }
    if (/^(?:الی )?(?:نقشه رو ببند|بستن نقشه|از نقشه خارج شو)$/i.test(q)) { closeMapWorkspace(); say("نقشه بسته شد."); return true; }
    if (/^(?:الی )?(?:حالت ماسک رو فعال کن|حالت ماسک|نمای ماسک رو باز کن)$/i.test(q)) { setMaskMode(true); return true; }
    if (/^(?:الی )?(?:حالت ماسک رو ببند|خروج از حالت ماسک|حالت عادی رو فعال کن)$/i.test(q)) { setMaskMode(false); return true; }
    if (runNativeDeviceCommand(q)) return true;
    // Natural-language navigation across all ELI workspaces (not limited to ECHO).
    const navigation = [
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:تنظیمات|تنظیمات الی)$/i, id: "settingsButton", label: "تنظیمات" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:نقشه محیط|حافظه محیط)(?: را)?(?: باز کن)?$/i, id: "openEnvironmentMap", label: "نقشه محیط" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:نگهبان امنیتی|بخش حفاظت|مرکز ایمنی)(?: را)?(?: باز کن)?$/i, id: "openGuardianPanel", label: "نگهبان امنیتی" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:اتصالات|بخش اتصالات|اتصالات گوشی)$/i, id: "openConnectivityWorkspace", label: "اتصالات گوشی" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:پژواک|بخش پژواک|ابزار پژواک)$/i, id: "openEchoWorkspace", label: "پژواک" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:اسکنر|اسکنر سخت افزاری|بخش اسکنر)$/i, id: "openScannerWorkspace", label: "اسکنر" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:مدیریت از راه دور|مدیریت دستگاه|دستگاه های متصل)$/i, id: "openRemoteManager", label: "مدیریت دستگاه‌ها" },
      { pattern: /^(?:الی )?(?:باز کن |برو به )?(?:آواتار|چهره الی|نمایش الی)$/i, id: "openAvatar", label: "آواتار الی" }
    ];
    if (/^(?:الی )?(?:راهنما|چه کارهایی بلدی|فرمان ها|فرمان های صوتی)$/i.test(q)) {
      say("فرمان‌های فارسی از متن و گفتار با یک شیوه یکسان پردازش می‌شوند؛ حروف عربی و فارسی، نیم‌فاصله و ارقام فارسی/عربی همسان‌سازی می‌شوند. فرمان‌های مستقیم: نقشه محیط، ثبت نقطه محیطی، گزارش نقشه محیط، بررسی تهدید: شرح وضعیت، گزارش تهدیدها، بازکردن نگهبان امنیتی، مأموریت بساز، راستی‌آزمایی موفق یا ناموفق، گام بعدی مأموریت، تنظیمات، اتصالات، وای‌فای، بلوتوث، پژواک، اسکنر، مدیریت دستگاه‌ها، آواتار، نقشه، موقعیت فعلی، ذخیره یا خواندن موقعیت، کوتاه‌ترین یا سریع‌ترین مسیر با تأیید ارسال مختصات به سرویس نقشه، نمایش مسیر خودرو روی نقشه، وضعیت و دقت GPS، جهت و سرعت حرکت، هشدار انحراف از مسیر و محاسبه دوباره مسیر با تأیید، اشتراک‌گذاری موقعیت با تأیید، شروع یا توقف ردیابی، روشن یا خاموش‌کردن دوربین، تحلیل زنده و بازگشت. برای کارهای دیگر درخواستت را عادی بگو تا هسته بررسی کند.");
      return true;
    }
    if (/^(?:الی )?(?:وای ?فای|وایرلس)(?: رو)? (?:باز کن|وصل کن|روشن کن|خاموش کن|فعال کن|غیرفعال کن|شبکه ها رو نشون بده)$/i.test(q) || /^(?:الی )?به وای ?فای وصل شو$/i.test(q)) {
      queueGatewayAction({ capability:"connectivity.wifi", method:"openSettings", args:{}, summary:"بازکردن پنل رسمی تنظیمات وای‌فای گوشی" }, () => {
        $("connectivityWorkspace")?.classList.remove("hidden"); showPanel(false); refreshConnectivityStatus();
        say("پنل رسمی وای‌فای باز شد؛ تغییر نهایی روشن یا خاموش‌کردن را در کنترل اندروید انجام بده.");
      });
      return true;
    }
    if (/^(?:الی )?بلوتوث(?: رو)? (?:باز کن|روشن کن|خاموش کن|فعال کن|غیرفعال کن|وصل کن|دستگاه ها رو نشون بده)$/i.test(q) || /^(?:الی )?به بلوتوث وصل شو$/i.test(q)) {
      queueGatewayAction({ capability:"connectivity.bluetooth", method:"openSettings", args:{}, summary:"بازکردن پنل رسمی تنظیمات بلوتوث گوشی" }, () => {
        $("connectivityWorkspace")?.classList.remove("hidden"); showPanel(false); refreshConnectivityStatus();
        say("پنل رسمی بلوتوث باز شد؛ روشن یا خاموش‌کردن و انتخاب دستگاه را در کنترل اندروید انجام بده.");
      });
      return true;
    }
    if (/^(?:الی )?(?:وضعیت اتصال|اتصال هسته|هسته وصله|سلامت اتصال)$/i.test(q)) {
      say("وضعیت اتصال را بررسی می‌کنم.", false);
      checkConnection(true);
      return true;
    }
    if (/^(?:الی )?(?:شروع گفتگوی جدید|گفتگوی جدید|چت جدید)$/i.test(q)) {
      const field = $("commandInput");
      if (field) { field.value = ""; field.focus(); }
      say("گفتگوی تازه را شروع کن؛ پیام قبلی حذف نمی‌شود.");
      return true;
    }
    if (/^(?:الی )?(?:صفحه اصلی|خانه|برگرد صفحه اصلی)$/i.test(q)) {
      $("eliEnvironmentMapWorkspace")?.classList.add("hidden");
      if ($("echoWorkspace") && !$("echoWorkspace").classList.contains("hidden")) $("echoWorkspaceBack")?.click();
      if ($("scannerWorkspace") && !$("scannerWorkspace").classList.contains("hidden")) $("scannerWorkspaceBack")?.click();
      if ($("remoteInputsWorkspace") && !$("remoteInputsWorkspace").classList.contains("hidden")) $("remoteWorkspaceBack")?.click();
      $("connectivityWorkspace")?.classList.add("hidden");
      $("eliAvatarPanel")?.classList.add("hidden");
      showPanel(false);
      say("به صفحه اصلی برگشتم.");
      return true;
    }
    if (/^(?:الی )?(?:موقعیت من کجاست|موقعیتم رو پیدا کن|موقعیت من رو پیدا کن|جی پی اس رو روشن کن|لوکیشن رو باز کن|موقعیت مکانی رو باز کن)$/i.test(q)) {
      getCurrentLocation();
      return true;
    }
    if (/^(?:الی )?(?:گوگل رو باز کن|جستجوی گوگل|گوگل سرچ)$/i.test(q)) {
      window.open("https://www.google.com/", "_blank", "noopener");
      say("صفحه گوگل را باز کردم.");
      return true;
    }
    if (/^(?:الی )?(?:مربی تمرین رو روشن کن|حالت مربی تمرین رو فعال کن|الگوی رزمی طرف رو تحلیل کن|الگوی حرکتی حریف رو تحلیل کن|تحلیل دفاعی تمرین رو شروع کن)$/i.test(q)) {
      startSparringCoach();
      return true;
    }
    if (/^(?:الی )?(?:مربی تمرین رو خاموش کن|پایان مربی تمرین|تمرین رو متوقف کن)$/i.test(q)) {
      state.cameraAnalysisEnabled = false; save();
      if ($("analysisToggle")) $("analysisToggle").checked = false;
      stopVisionLoop();
      say("مربی تمرین متوقف شد.");
      return true;
    }
    if (/^(?:الی )?(?:تحلیل نکن|دیگه تحلیل نکن|فعلا تحلیل نکن|فعلاً تحلیل نکن|فقط وقتی گفتم تحلیل کن|فقط با فرمان من تحلیل کن|تحلیل خودکار رو خاموش کن)$/i.test(q)) {
      state.cameraAnalysisEnabled = false; save();
      if ($("analysisToggle")) $("analysisToggle").checked = false;
      stopVisionLoop(); stopAvatarVision();
      say("چشم. تحلیل خودکار متوقف شد؛ فقط با فرمان «تحلیل کن» بررسی می‌کنم.");
      return true;
    }
    if (/^(?:الی )?(?:دوربین|محیط دوربین|دوربین رو باز کن)$/i.test(q)) {
      say("برای امنیت مرورگر، شروع دوربین باید با لمس دکمه «روشن‌کردن دوربین» انجام شود. بخش دوربین را باز کردم.");
      $("cameraWorkspace")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    }
    const nav = navigation.find(item => item.pattern.test(q));
    if (nav) {
      const control = $(nav.id);
      if (!control) { say("بخش «" + nav.label + "» در این نسخه در دسترس نیست.", false); return true; }
      control.click();
      say("بخش «" + nav.label + "» باز شد.");
      return true;
    }
    if (/^(?:الی )?(?:بازگشت|برگرد|برگرد به تنظیمات|خروج از ابزار)$/i.test(q)) {
      const back = $("eliEnvironmentMapWorkspace") && !$("eliEnvironmentMapWorkspace").classList.contains("hidden") ? $("environmentMapBack")
        : $("connectivityWorkspace") && !$("connectivityWorkspace").classList.contains("hidden") ? $("connectivityBack")
        : $("echoWorkspaceBack") && !$("echoWorkspace")?.classList.contains("hidden") ? $("echoWorkspaceBack")
        : $("scannerWorkspaceBack") && !$("scannerWorkspace")?.classList.contains("hidden") ? $("scannerWorkspaceBack")
        : $("closeAvatar") && !$("eliAvatarPanel")?.classList.contains("hidden") ? $("closeAvatar")
        : $("closeSettings");
      if (back) { back.click(); say("به صفحه قبلی برگشتم."); }
      else say("در حال حاضر صفحه فرعی برای بازگشت وجود ندارد.", false);
      return true;
    }
    if (/^(?:الی )?(?:یه |یک )?(?:عکس|تصویر)(?:ی)? (?:از گوگل )?(?:پیدا کن|بیار)$/i.test(q)) { say("چه موضوعی را در تصاویر گوگل جستجو کنم؟"); return true; }
    const imageSearch = q.match(/^(?:الی )?(?:عکس|تصویر) (.+?) (?:رو |را )?(?:از گوگل )?(?:پیدا کن|جستجو کن|نشون بده|بیار)$/i)
      || q.match(/^(?:الی )?از گوگل (?:عکس|تصویر) (.+?) پیدا کن$/i);
    if (imageSearch) {
      const term = imageSearch[1].trim();
      if (!term) { say("موضوع عکس را بگو."); return true; }
      const url = "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(term);
      say("نتایج تصویری گوگل را باز می‌کنم.", false);
      window.location.assign(url);
      return true;
    }
    const webSearch = q.match(/^(?:الی )?(?:در گوگل |گوگل )?(?:جستجو کن|سرچ کن) (.+)$/i);
    if (webSearch) {
      const term = webSearch[1].trim();
      if (!term) { say("موضوع جستجو را بگو."); return true; }
      say("جستجوی گوگل را باز می‌کنم.", false);
      window.location.assign("https://www.google.com/search?q=" + encodeURIComponent(term));
      return true;
    }
    const callMatch = q.match(/^(?:الی )?(?:به )?([+\d][+\d\s().-]{5,}) زنگ بزن$/i)
      || q.match(/^(?:الی )?زنگ بزن به ([+\d][+\d\s().-]{5,})$/i)
      || q.match(/^(?:الی )?با ([+\d][+\d\s().-]{5,}) تماس بگیر$/i);
    if (callMatch) {
      const number = callMatch[1].replace(/[\s().-]/g, "");
      if (!/^\+?\d{7,15}$/.test(number)) { say("شماره تلفن معتبر نیست؛ شماره را با کد کشور بفرست."); return true; }
      pendingAction = { requiresBiometric: true, label: "بازکردن شماره‌گیر برای " + number, run: () => {
        say("شماره‌گیر گوشی را باز می‌کنم. برای شروع تماس، دکمه تماس را خودت بزن.", false);
        window.location.href = "tel:" + number;
      }};
      updatePendingConfirmation();
      say("شماره " + number + " را در شماره‌گیر باز کنم؟ بگو «تأیید» یا «لغو»، یا دکمه‌های روی صفحه را لمس کن.");
      return true;
    }
    const namedCall = q.match(/^(?:الی )?(?:به )?(.{2,40}) زنگ بزن$/i);
    if (namedCall && !/[+\d]/.test(namedCall[1])) {
      const devicePlugin = nativeDevicePlugin();
      if (!devicePlugin) { say("برای انتخاب مخاطب، نسخه اندروید ELI لازم است.", false); return true; }
      devicePlugin.pickContact().then(contact => {
        if (!contact?.number) { say("مخاطبی انتخاب نشد."); return; }
        pendingAction = { requiresBiometric: true, label: "تماس با " + (contact.name || namedCall[1]), run: () => devicePlugin.dialNumber({number:contact.number}) };
        updatePendingConfirmation();
        say("مخاطب انتخاب‌شده: " + (contact.name || namedCall[1]) + ". برای بازکردن شماره‌گیر تأیید کن؛ تماس را خودت آغاز می‌کنی.");
      }).catch(error => say("انتخاب مخاطب ناموفق بود: " + (error?.message || "خطای اندروید"), false));
      return true;
    }
    const launchMatch = q.match(/^(?:(?:الی|علی) )?(?:(?:برنامه |اپلیکیشن )?(.{2,50}?) رو باز کن|برو (?:به |داخل )?(.{2,50}?))$/i);
    if (launchMatch) {
      if (!state.appLaunchEnabled) { say("اجازه بازکردن برنامه‌ها در تنظیمات خاموش است.", false); return true; }
      const requestedAppName = String(launchMatch[1] || launchMatch[2] || "").trim();
      // Persian speech providers sometimes append the word «گوگل» after an app name.
      // Treat that suffix as recognition noise only for an exact supported WhatsApp alias.
      const appName = /^(?:(?:گوگل )?(?:واتساپ|واتس اپ|whatsapp)(?: گوگل)?)$/i.test(requestedAppName)
        ? requestedAppName.replace(/^گوگل\s+/i, "").replace(/\s+گوگل$/i, "") : requestedAppName;
      if (/^(?:پایین|بالا|عقب|جلو|خانه|صفحه اصلی|تنظیمات|داخل صفحه|بیرون)$/i.test(appName)) return false;
      const plugin = nativeDevicePlugin();
      const webTargets = {
        "تلگرام": "https://t.me/", "telegram": "https://t.me/",
        "واتساپ": "https://wa.me/", "واتس اپ": "https://wa.me/", "whatsapp": "https://wa.me/",
        "واتساپ بیزینس": "intent://send/#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=https%3A%2F%2Fwww.whatsapp.com%2Fbusiness;end",
        "اینستاگرام": "https://www.instagram.com/", "اینستا": "https://www.instagram.com/", "instagram": "https://www.instagram.com/",
        "یوتیوب": "https://www.youtube.com/", "youtube": "https://www.youtube.com/",
        "گوگل مپس": "https://maps.google.com/", "نقشه": "https://maps.google.com/",
        "کروم": "https://www.google.com/chrome/", "مرورگر": "https://www.google.com/",
        "جیمیل": "https://mail.google.com/", "gmail": "https://mail.google.com/",
        "فیسبوک": "https://www.facebook.com/", "facebook": "https://www.facebook.com/",
        "تیک تاک": "https://www.tiktok.com/", "تیک‌تاک": "https://www.tiktok.com/"
      };
      if (plugin && typeof plugin.openApp === "function") {
        status("درخواست بازکردن برنامه " + appName + " به اندروید سپرده شد");
        Promise.resolve(plugin.openApp({ name: appName }))
          .then(result => {
            status("درخواست بازکردن " + appName + " به اندروید تحویل شد");
            say(result?.message || "درخواست بازکردن " + appName + " به اندروید تحویل شد.");
            monitorPermissionPrompt(plugin, appName);
          })
          .catch(error => {
            const target = webTargets[appName.toLowerCase()];
            if (!target) { status("بازکردن " + appName + " ناموفق بود"); say("برنامه «" + appName + "» باز نشد: " + (error?.message || "برنامه نصب نیست یا اندروید اجازه اجرا نداد."), false); return; }
            status("بازکردن پیوند " + appName);
            window.location.href = target;
          });
        return true;
      }
      const webTarget = webTargets[appName.toLowerCase()];
      if (webTarget) {
        status("بازکردن " + appName + " از مسیر پیوند امن");
        window.location.href = webTarget;
        return true;
      }
      say("این نسخهٔ وب فقط می‌تواند برنامه‌های شناخته‌شده را از پیوند رسمی باز کند. برای اجرای مستقیم برنامه‌های نصب‌شده با نام دلخواه، نسخهٔ اندروید ELI لازم است.", false);
      return true;
    }
    if (/^(الی )?(صفحه رو )?(خالی کن|صفحه خالی|صفحه رو سیاه کن|نمایش رو خاموش کن)$/.test(q)) { setBlankMode(true); return true; }
    if (/^(الی )?(برگرد|برگردون|صفحه رو برگردون|نمایش رو برگردون|از حالت خالی بیا بیرون)$/.test(q)) { setBlankMode(false); return true; }
    if (/^(الی )?(دکمه ها|همه دکمه ها|دکمه های صفحه) رو (حذف کن|مخفی کن|پنهان کن)$/.test(q)) { hideAllButtons(); return true; }
    if (/^(الی )?(دکمه ها|همه دکمه ها|دکمه های صفحه) رو (برگردون|نمایش بده|ظاهر کن|اضافه کن)$/.test(q)) { state.hiddenButtons=[]; save(); applyHiddenButtons(); say("همه دکمه‌ها برگشتند."); return true; }
    const named = q.match(/^(?:الی )?دکمه (ارسال|میکروفون|صدا|تنظیمات|دوربین|خاموش کردن دوربین|تعویض دوربین|عکس|ثبت تصویر) رو (?:حذف کن|مخفی کن|پنهان کن)$/);
    if (named) return hideNamedButton(named[1]);
    if (/^(الی )?(دکمه|دکمه ها) (ارسال|میکروفون|صدا|تنظیمات|دوربین|عکس) رو (برگردون|اضافه کن|نمایش بده)$/.test(q)) {
      const name=q.split(" ")[1]; const id=buttonNames[name];
      if(id){state.hiddenButtons=state.hiddenButtons.filter(x=>x!==id);save();applyHiddenButtons();say("دکمه «"+name+"» برگشت.");return true;}
    }
    if (/^(الی )?(دوربین رو )?(باز کن|دوربین رو روشن کن|دوربین رو باز کن)$/.test(q)) {
      if (stream) say("دوربین همین حالا روشنه.");
      else queueGatewayAction({
        capability: "camera.live", method: "start",
        args: {}, summary: "روشن‌کردن دوربین"
      }, () => say("دوربین روشن شد."));
      return true;
    }
    if (/^(?:الی )?(?:فهرست دوربین ها|فهرست دوربین‌ها|دوربین های در دسترس|دوربین‌های در دسترس|دوربین ها رو پیدا کن|دوربین‌ها را پیدا کن)$/.test(q)) {
      refreshCameraDevices(true); return true;
    }
    const cameraChoice = q.match(/^(?:الی )?دوربین (?:شماره )?([0-9۰-۹]+|اول|یک|دوم|دو|سوم|سه) (?:رو|را) وصل کن$/);
    if (cameraChoice) { const ordinal = { "اول":"1", "یک":"1", "دوم":"2", "دو":"2", "سوم":"3", "سه":"3" }; requestCameraDevice(ordinal[cameraChoice[1]] || cameraChoice[1]); return true; }
    if (/^(?:الی )?(?:عکس بگیر|یه عکس بگیر|یک عکس بگیر|تصویر بگیر|از این عکس بگیر|همین الان عکس بگیر|ثبت عکس کن)$/.test(q)) {
      if (!stream) { say("برای عکس گرفتن اول دوربین را با دکمه روشن‌کردن دوربین فعال کن."); return true; }
      takePhoto(); return true;
    }
    if (/^(الی )?(دوربین رو ببند|دوربین رو خاموش کن|تصویر رو قطع کن)$/.test(q)) { stopCamera(); say("دوربین خاموش شد."); return true; }
    if (/^(?:الی )?(?:حرکت رو تحلیل کن|حرکت افراد رو بررسی کن|پنج ثانیه بعد چه حرکتی می کنه|حرکت پنج ثانیه بعد رو تخمین بزن)$/i.test(q)) {
      if (!stream) { say("اول دوربین را روشن کن."); return true; }
      say("برای بررسی حرکت، چند فریم طی حدود چهار ثانیه می‌گیرم و بعد تخمین احتمالی پنج ثانیه بعد را می‌دهم.");
      analyzeFrame(true, "motion");
      return true;
    }
    // Voice-only target discovery and selection for mask/headset use.
    if (/^(?:الی )?(?:تارگت|هدف|سوژه) (?:رو |را )?(?:پیدا کن|تشخیص بده|شناسایی کن)$/i.test(q)
      || /^(?:الی )?(?:تارگت رو پیدا کن|سوژه ها رو پیدا کن|چه چیزهایی می بینی|چه چیزایی می بینی)$/i.test(q)) { findTargetByVision(); return true; }
    const namedTarget=q.match(/^(?:الی )?(?:این )?(?:تارگت|هدف|سوژه)?\s*(.+?)\s+(?:رو |را )?(?:دنبال کن|ردیابی کن|تعقیب کن)$/i);
    if(namedTarget && namedTarget[1] && !/^(تارگت|هدف|سوژه)$/i.test(namedTarget[1].trim())) { findTargetByVision(namedTarget[1].trim()); return true; }
    if (/^(?:الی )?(?:تارگت|هدف|سوژه) (?:رو |را )?(?:دنبال کن|ردیابی کن|تعقیب کن)$/i.test(q)
      || /^(?:الی )?(?:دنبالش کن|ردیابی رو شروع کن|ردیابی هدف رو شروع کن)$/i.test(q)) {
      if (!stream) { say("برای دنبال‌کردن تارگت، ابتدا دوربین را روشن کن."); return true; }
      if (trackingTemplate && trackingBox) startTracking(); else findTargetByVision();
      return true;
    }
    const chooseTarget=q.match(/^(?:الی )?(?:تارگت|هدف|سوژه)?\s*(اولی|اول|دومی|دوم|سومی|سوم|چهارمی|چهار|پنجمی|پنج|ششمی|شش|۱|۲|۳|۴|۵|۶|1|2|3|4|5|6|.+?)\s+(?:رو |را )?(?:انتخاب کن|دنبال کن)$/i);
    if(chooseTarget && selectPendingVisionTarget(chooseTarget[1])) return true;
    if (/^(?:الی )?(?:تارگت|هدف|سوژه) (?:رو |را )?(?:انتخاب کن|مشخص کن)$/i.test(q)
      || /^(?:الی )?(?:انتخاب تارگت|انتخاب هدف|سوژه جدید)$/i.test(q)) { findTargetByVision(); return true; }
    if (/^(?:الی )?(?:ردیابی|دنبال کردن تارگت|تعقیب سوژه) (?:رو )?(?:متوقف کن|خاموش کن)$/i.test(q)
      || /^(?:الی )?(?:دیگه دنبالش نکن|تارگت رو رها کن)$/i.test(q)) {
      stopTracking();
      say("ردیابی تارگت متوقف شد.");
      return true;
    }
    if (/^(?:الی )?(?:لب خوانی کن|لبخونی کن|حرفش رو از روی لب بخون|گفتار رو از روی لب حدس بزن)$/i.test(q)) {
      if (!stream) { say("اول دوربین را روشن کن."); return true; }
      pendingAction = { label: "لب‌خوانی آزمایشی فقط با رضایت و آگاهی فرد مقابل", run: () => analyzeFrame(true, "lips") };
      updatePendingConfirmation();
      say("این قابلیت فقط برای فردی است که از لب‌خوانی آگاه است و رضایت داده. اگر رضایت دارد، تأیید کن؛ نتیجه قطعی نیست.");
      return true;
    }
    if (/^(?:الی )?(?:مسیر امن رو بررسی کن|موانع و خطرهای مسیر رو بگو|مسیر قابل دسترس رو پیدا کن|راه امن از اینجا کدومه)$/i.test(q)) {
      if (!stream) { say("اول دوربین را روشن کن."); return true; }
      say("چند فریم می‌گیرم تا موانع و مسیرهای عمومی و امنِ قابل مشاهده را بررسی کنم.");
      analyzeFrame(true, "safety");
      return true;
    }
    if (/^(?:الی )?(?:تحلیل کن|همین تصویر رو تحلیل کن|الان بررسی کن|این صحنه رو بررسی کن)$/i.test(q)) {
      if (!stream) { say("اول دوربین را روشن کن؛ بعد فقط همان لحظه‌ای که فرمان دادی تصویر را تحلیل می‌کنم."); return true; }
      say("فقط فریم فعلی را بررسی می‌کنم.");
      analyzeFrame(true);
      return true;
    }
    const zoomSet=q.match(/^(?:الی )?(?:زوم رو روی |بزرگنمایی رو روی )?(\d+(?:\.\d+)?)\s*(?:برابر|ایکس|x)$/i);
    if (zoomSet) { setCameraDigitalZoom(Number(zoomSet[1])); return true; }
    if (/^(?:الی )?(?:زوم کن|بزرگتر کن|نزدیکتر کن)$/i.test(q)) { setCameraDigitalZoom(cameraDigitalZoom*1.5); return true; }
    if (/^(?:الی )?(?:زوم رو کم کن|دورتر کن|کوچکتر کن)$/i.test(q)) { setCameraDigitalZoom(cameraDigitalZoom/1.5); return true; }
    if (/^(?:الی )?(?:زوم رو صفر کن|زوم رو بردار|حالت عادی زوم)$/i.test(q)) { setCameraDigitalZoom(1); return true; }

    if (/^(الی )?(تحلیل زنده رو شروع کن|تحلیل دوربین رو شروع کن|دوباره محیط رو بررسی کن|محیط رو بررسی کن|اطراف رو بررسی کن)$/.test(q)) {
      state.cameraAnalysisEnabled = true; save();
      if (!stream) { say("اول دوربین رو روشن می‌کنم."); startCamera().then(()=>{ if(stream && state.cameraAnalysisEnabled){$("analysisToggle").checked=true;startVisionLoop();} }); }
      else { $("analysisToggle").checked=true; startVisionLoop(); }
      return true;
    }
    if (/^(الی )?(تحلیل زنده رو متوقف کن|تحلیل دوربین رو متوقف کن|دیگه نگاه نکن|دیگه از دوربین استفاده نکن|نگاه کردن رو متوقف کن|تحلیل نکن|دیگه تحلیل نکن|فقط وقتی گفتم تحلیل کن)$/.test(q)) {
      state.cameraAnalysisEnabled = false; save();
      $("analysisToggle").checked=false; stopVisionLoop(); stopAvatarVision();
      say("تحلیل دوربین متوقف شد و تا فرمان شروع دوباره، خودکار فعال نمی‌شود."); return true;
    }
    if (/^(الی )?تنظیمات رو باز کن$/.test(q)) { $("apiUrl").value=state.apiUrl; showPanel(true); say("تنظیمات باز شد."); return true; }
    if (/^(الی )?گفتگو رو پاک کن$/.test(q)) { say("برای پاک‌کردن گفتگو باید از دکمه پاک‌کردن در تنظیمات تأیید کنی."); return true; }
    return false;
  }

  async function authenticateOwnerForAction(action) {
    if (!action?.requiresBiometric && !state.ownerBiometricRequired) return true;
    const plugin = window.Capacitor?.Plugins?.EliBiometric;
    if (!plugin?.authenticate) {
      say("تأیید هویت امن فقط در نسخه اندرویدِ دارای قابلیت زیستی فعال است؛ عملیات اجرا نشد.", false);
      return false;
    }
    try {
      const result = await plugin.authenticate({ reason: action.label || "تأیید عملیات حساس" });
      if (!result?.authenticated) {
        say(result?.available === false
          ? "قفل امن یا اثر انگشت روی گوشی تنظیم نیست؛ عملیات حساس اجرا نشد."
          : "احراز هویت لغو شد؛ عملیات اجرا نشد.", false);
        return false;
      }
      return true;
    } catch (error) {
      say("احراز هویت امن ناموفق بود؛ عملیات اجرا نشد: " + String(error?.message || error).slice(0, 160), false);
      return false;
    }
  }

  function updatePendingConfirmation() {
    const panel = $("pendingConfirmation");
    const title = $("pendingConfirmationTitle");
    if (!panel) return;
    panel.hidden = !pendingAction;
    if (title && pendingAction) title.textContent = "نیاز به تأیید: " + pendingAction.label;
  }
  function recordEliLearningOutcome(goal, tool, success, reason = "", evidence = "", source = "runtime") {
    try {
      const learning = window.ELILearningEngine;
      if (!learning || typeof learning.recordAttempt !== "function") return false;
      learning.recordAttempt({
        goal: String(goal || "unspecified task").slice(0, 120),
        tool: String(tool || "unknown-tool").slice(0, 120),
        success: success === true,
        reason: String(reason || "").slice(0, 240),
        evidence: String(evidence || "").slice(0, 240),
        source,
        context: {
          platform: window.Capacitor?.getPlatform?.() === "android" ? "android" : "web",
          network: navigator.onLine === false ? "offline" : "online",
          appState: document.visibilityState === "hidden" ? "background" : "foreground"
        }
      });
      return true;
    } catch (_) { return false; }
  }
  // The daily review runs when ELI is opened; Android background scheduling is a separate, later phase.
  try { window.ELILearningEngine?.dailyReview?.(); } catch (_) {}

  function queueGatewayAction(request, onSuccess) {
    const gateway = window.ELIExecution;
    if (!gateway) {
      say("درگاه اجرای امن بارگیری نشده است؛ عملیات اجرا نشد.", false);
      return false;
    }
    try {
      if (pendingAction?.gatewayToken) gateway.cancel(pendingAction.gatewayToken);
      const prepared = gateway.prepare(request);
      pendingAction = {
        label: request.summary,
        gatewayToken: prepared.token,
        run: async () => {
          try {
            const result = await gateway.confirm(prepared.token);
            recordEliLearningOutcome(request.summary, String(request.capability || "unknown") + "." + String(request.method || "execute"), true, "", "درگاه اجرای امن نتیجه موفق برگرداند.", "execution-gateway");
            if (typeof onSuccess === "function") onSuccess(result.result);
            return result;
          } catch (error) {
            recordEliLearningOutcome(request.summary, String(request.capability || "unknown") + "." + String(request.method || "execute"), false, error?.message || "execution failed", "", "execution-gateway");
            throw error;
          }
        }
      };
      updatePendingConfirmation();
      say("برای «" + request.summary + "» تأیید لازم است. اگر موافقی بگو «تأیید»؛ برای توقف بگو «لغو».", false);
      return true;
    } catch (error) {
      say("آماده‌سازی عملیات ناموفق بود: " + String(error?.message || error), false);
      return false;
    }
  }
  function handleEchoVoiceCommand(input) {
    const raw=normalizeEliCommand(input);
    if(/لایه|لایه ها|همه لایه|نمای جداسازی|حالت انفجاری|حفره|فضای داخلی|فضای خالی|جسم نارنجی|جسم داخلی/.test(raw)){
      say("لایه‌ها، پوسته سنگ و حفره‌های شماتیک از نمایش حذف شده‌اند. مدل واقعی جسم هنوز آماده نیست و تا دریافت داده معتبر چیزی به‌عنوان یافته اسکن نمایش داده نمی‌شود.",false);
      return true;
    }
    return false;
  }

  function isQuotaOrRateLimitError(error) {
    const code = String(error?.code || "").trim().toUpperCase();
    const statusCode = Number(error?.status || 0);
    const upstreamStatus = Number(error?.upstreamStatus || 0);
    return statusCode === 429 || upstreamStatus === 429
      || ["GEMINI_429", "TTS_UPSTREAM_429", "GEMINI_UPSTREAM_429", "RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED", "RATE_LIMIT_EXCEEDED"].includes(code);
  }

  let aiQuotaRetryTimer = null;
  const AI_QUOTA_RETRY_MS = 15 * 60 * 1000;
  function scheduleAiQuotaRetry(delayMs = AI_QUOTA_RETRY_MS) {
    if (aiQuotaRetryTimer) clearTimeout(aiQuotaRetryTimer);
    const delay = Math.max(1000, Number(delayMs) || AI_QUOTA_RETRY_MS);
    aiQuotaRetryTimer = setTimeout(async () => {
      aiQuotaRetryTimer = null;
      const pending = (state.offlineQueue || []).find(item => item && item.status === "waiting_for_quota" && (Number(item.httpStatus) === 429 || ["GEMINI_429", "TTS_UPSTREAM_429"].includes(String(item.errorCode || "").toUpperCase())));
      if (!pending) return;
      if (!navigator.onLine || document.visibilityState === "hidden") return;
      status("در حال بررسی دوباره سهمیه پاسخ الی...");
      try {
        const reply = await postChat(String(pending.question || ""), getConversationContext());
        if (!reply.trim()) throw new Error("پاسخ خالی دریافت شد.");
        state.offlineQueue = state.offlineQueue.filter(item => item.id !== pending.id);
        state.aiQuotaBlocked = false;
        state.aiQuotaNextProbeAt = 0;
        save();
        const recoveredText = "پاسخ درخواست ذخیره‌شده:\n" + reply;
        if (pending.destination === "avatar") addAvatarMessage("assistant", recoveredText);
        else addMessage("assistant", recoveredText);
        setMessage(recoveredText);
        status("سهمیه برگشت · پاسخ درخواست ذخیره‌شده دریافت شد");
        if (pending.destination === "avatar" && $("avatarChatStatus")) $("avatarChatStatus").textContent = "پاسخ درخواست قبلی آماده شد.";
        if ((state.offlineQueue || []).some(item => item && item.status === "waiting_for_quota")) {
          state.aiQuotaBlocked = true;
          state.aiQuotaNextProbeAt = Date.now() + 1000;
          save();
          scheduleAiQuotaRetry(1000);
        }
      } catch (error) {
        const detail = String(error?.message || error || "");
        if (/quota|rate.?limit|resource.?exhausted|429|billing/i.test(detail)) {
          state.aiQuotaBlocked = true;
          state.aiQuotaNextProbeAt = Date.now() + AI_QUOTA_RETRY_MS;
          save();
          status("سهمیه هنوز محدود است · درخواست محفوظ ماند");
          scheduleAiQuotaRetry(AI_QUOTA_RETRY_MS);
        } else {
          // A failed probe is not proof that the quota is still exhausted or recovered.
          // Keep the item in the quota queue and retry later; do not strand it in the
          // generic offline queue where the quota circuit breaker could stay latched.
          pending.lastError = detail.slice(0, 180);
          state.aiQuotaBlocked = true;
          state.aiQuotaNextProbeAt = Date.now() + 60 * 1000;
          save();
          status("بررسی سهمیه به‌دلیل اختلال موقت اتصال کامل نشد؛ دوباره تلاش می‌کنم");
          scheduleAiQuotaRetry(60 * 1000);
        }
      }
    }, delay);
  }

  function isExplicitResponseRequest(value) {
    const q = normalizeEliCommand(value);
    const greeting = /^(?:سلام(?: الی)?|درود|صبح بخیر|عصر بخیر|شب بخیر|خوبی|خوب هستی|چه خبر)$/i.test(q);
    return greeting || /[؟?]$/.test(q) || /^(?:الی )?(?:با من (?:حرف بزن|صحبت کن)|بیا صحبت کنیم|گفتگو کنیم|جواب بده|پاسخ بده|توضیح بده|شرح بده|گزارش بده|گزارش رو بگو|نظرت چیه|چی فکر می کنی|چرا|چطور|چه طور|چگونه|چیست|کی|کجا|چه کسی|آیا|چقدر|نظرت رو بگو|چند)(?:\s|$)/i.test(q);
  }

  async function ask(input, destination = "main") {
    const question = String(input || "").trim();
    const normalizedQuestion = normalizeEliCommand(question);
    if (!question || sending) return;
    currentRequestWantsResponse = destination === "avatar" || nativeConversationActive || (listeningWanted && state.voiceConversationEnabled === true) || isExplicitResponseRequest(question);
    if (/^(?:الی )?(?:صدامو داری|صدای منو داری|صدای من رو داری|صدامو می\\s*شنوی|صدای منو می\\s*شنوی|صدای من رو می\\s*شنوی|منو می\\s*شنوی|من رو می\\s*شنوی)$/i.test(normalizedQuestion)) {
      say("بله، صدات به متن تبدیل شد و فرمانت رو دریافت کردم.", false);
      status("ورودی صوتی دریافت شد");
      return;
    }
    syncChatMessage("user", question, destination === "avatar" ? "avatar" : "chat");
    if (/^(الی )?(ساکت شو|دیگه با ویس حرف نزن|پاسخ صوتی رو خاموش کن|صداتو (?:قطع کن|ببند|خاموش کن)|قطع صدا|بس کن|خاموش شو)$/i.test(normalizedQuestion)) {
      setVoiceEnabled(false);
      setMessage("باشه. از این به بعد فقط متنی جواب می‌دهم تا وقتی خودت بگویی «با صدا جواب بده».");
      return;
    }
    if (/^(الی )?(با صدا جواب بده|صداتو (?:روشن کن|باز کن)|دوباره با ویس حرف بزن|پاسخ صوتی رو فعال کن|حالت صوتی رو روشن کن|صدا رو وصل کن)$/i.test(normalizedQuestion)) {
      setVoiceEnabled(true);
      say("حالت پاسخ صوتی فعال شد.");
      return;
    }
    if (pendingAction) {
      if (!nativeVoiceTurn) {
        say("برای امنیت، تأیید این عملیات فقط با فرمان صوتی پس از صدا زدن «الی» پذیرفته می‌شود؛ لمس دکمه یا متن کافی نیست.", false);
        return;
      }
      const decision = normalizedQuestion;
      const permissionAction = /اجازه|مجوز|دسترسی|وارد شدن|ورود به/.test(normalizeEliCommand(pendingAction.label || ""));
      if (/^(صبر کن|فعلا صبر کن|فعلاً صبر کن|دست نگه دار|فعلا دست نزن|فعلاً دست نزن)$/i.test(decision)) {
        say("باشه، هیچ کاری نمی‌کنم و منتظر فرمان بعدی تو می‌مانم.");
        return;
      }
      if ((permissionAction && /^(وارد شو|اجازه بده|اجازه بده وارد بشه|مجاز کن|قبول کن)$/i.test(decision))
        || /^(تأیید|تایید|آره|اره|بله|اجرا کن|انجام بده)$/i.test(decision)) {
        const action = pendingAction;
        if (!(await authenticateOwnerForAction(action))) return;
        pendingAction = null;
        updatePendingConfirmation();
        status("در حال اجرای درخواست: " + action.label);
        try {
          const result = action.run();
          if (result && typeof result.then === "function") await result;
          status("درخواست اجرا شد: " + action.label);
        } catch (error) {
          const detail = String(error?.message || error || "خطای نامشخص").slice(0, 220);
          status("اجرای درخواست ناموفق بود");
          say("اجرای «" + action.label + "» ناموفق بود: " + detail, false);
        }
        return;
      }
      if ((permissionAction && /^(وارد نشو|اجازه نده|رد کن|ممنوع کن)$/i.test(decision))
        || /^(لغو|نه|خیر|بیخیال|بی خیال|انصراف)$/i.test(decision)) {
        if (pendingAction.gatewayToken) window.ELIExecution?.cancel?.(pendingAction.gatewayToken);
        if (typeof pendingAction.cancel === "function") { try { pendingAction.cancel(); } catch (_) {} }
        pendingAction = null; updatePendingConfirmation(); say("درخواست لغو شد."); return;
      }
      say("برای «" + pendingAction.label + "» پس از صدا زدن «الی»، بگو «تأیید» یا «لغو».");
      return;
    }
    const learningCommand = normalizedQuestion.match(/^(?:الی\s+)?یاد\s+بگیر\s*:\s*(.+?)\s*(?:=>|به\s+جای)\s*(.+)$/i);
    if (learningCommand && window.ELILearning) {
      try {
        const saved = window.ELILearning.add(learningCommand[1], learningCommand[2]);
        say(saved.updated ? "اصلاح قبلی‌ات به‌روزرسانی شد و در حافظه محلی ذخیره شد." : "این اصلاح را در حافظه محلی ذخیره کردم.", false);
        status("اصلاح مالک در حافظه محلی ثبت شد");
      } catch (error) { say("ذخیره اصلاح ناموفق بود: " + String(error?.message || error), false); }
      return;
    }
    if (/^(?:الی\s+)?چی\s+یاد\s+گرفتی\??$/i.test(normalizedQuestion) && window.ELILearning) {
      const learned = window.ELILearning.list();
      say(learned.length ? "تا الان " + learned.length + " اصلاح صریح از تو ذخیره شده است. آخرین مورد: " + learned[0].input + " ← " + learned[0].correction : "هنوز اصلاح شخصی‌ای ذخیره نشده است. برای آموزش بگو: «الی یاد بگیر: عبارت قبلی => عبارت درست».", false);
      status("گزارش حافظه یادگیری");
      return;
    }
    if (handleMemoryCommand(normalizedQuestion)) return;
    // Voice transcription may prepend a hearing-check phrase or confuse ELI with "Ali".
    // Strip that harmless prefix before routing device commands locally.
    const localCommand = normalizedQuestion
      .replace(/^(?:(?:الی|علی) )?(?:صدامو می\\s*شنوی|صدای منو می\\s*شنوی|صدای من رو می\\s*شنوی|منو می\\s*شنوی|من رو می\\s*شنوی)[، ]+/i, "")
      .replace(/^(?:الی|علی) /i, "");
    if (destination === "main" && runLocalCommand(localCommand)) return;
    if (destination === "main" && handleEchoVoiceCommand(normalizedQuestion)) return;
    // Open a circuit breaker after Gemini quota/rate-limit errors. Local commands above
    // still work; ordinary chat stays on-device instead of generating repeated 429s.
    if (destination === "main" && state.aiQuotaBlocked) {
      // Preserve every new user message even while the cloud-model circuit breaker is open.
      // Deduplicate only the same pending question; never silently drop a new utterance.
      addMessage("user", question);
      const offlineText = window.ELINetworkGuardian
        ? window.ELINetworkGuardian.offlineReply(question, state)
        : "سرویس مدل موقتاً محدود است؛ درخواستت روی گوشی نگه داشته شد.";
      const alreadyQueued = (state.offlineQueue || []).some(item => item && item.status === "waiting_for_quota" && item.question === question);
      if (!alreadyQueued) {
        state.offlineQueue.push({ id: "quota-local-" + Date.now(), question, destination, createdAt: Date.now(), status: "waiting_for_quota", httpStatus: 429, errorCode: "GEMINI_429" });
        state.offlineQueue = state.offlineQueue.slice(-30);
        save();
      }
      addMessage("assistant", offlineText);
      setMessage(offlineText);
      if (currentRequestWantsResponse && state.voiceEnabled) say(offlineText, true, false);
      status("محدودیت موقت سرویس مدل · پیام ذخیره شد؛ بررسی مجدد زمان‌بندی شده");
      return;
    }
    const workshopIntent = destination === "main" ? handleLiveWorkshopIntent(question) : null;
    if (workshopIntent?.stopped) {
      say("کارگاه زنده متوقف شد. هر زمان خواستی دوباره شروع می‌کنیم.");
      return;
    }
    if (workshopIntent?.started) {
      question += "\n\nکاربر کارگاه زنده عیب‌یابی و آموزش تعمیر/ساخت را شروع کرده است.";
      if (stream) {
        visionTask = "repair";
        state.cameraAnalysisEnabled = true;
        save();
        if ($("analysisToggle")) $("analysisToggle").checked = true;
        startVisionLoop();
      }
    } else if (workshopIntent?.next) {
      question += "\n\nکاربر مرحله بعد کارگاه را درخواست کرده است.";
    }
    if (workshopIntent?.profile) {
      question += "\n\nوضعیت کارگاه زنده: " + JSON.stringify(workshopIntent.profile) +
        ". نقش تو مربی عملیِ عیب‌یابی و ساخت هستی. از تصویر/صوت واقعی موجود فقط چیزهای قابل مشاهده را توصیف کن؛ اگر دوربین/تصویر در این درخواست در دسترس نیست، ادعا نکن چیزی را می‌بینی و از کاربر عکس واضح، برچسب، مدل یا اندازه‌گیری بخواه. اول قطعه/دستگاه و کاربرد احتمالی را شناسایی کن و میزان اطمینان را بگو؛ سپس علائم، علت‌های محتمل را از قطعی جدا کن، از ساده‌ترین بررسی کم‌خطر شروع کن، ابزار و قطعات لازم، مراحل شماره‌دار، تست پس از تعمیر و پیشگیری را شرح بده. هر مرحله را کوتاه کن و قبل از قدم بعدی نتیجه را بپرس. برق شهر، باتری لیتیومی متورم/آسیب‌دیده، خازن ولتاژ بالا، گاز/سوخت، ترمز/فرمان خودرو، تجهیزات پزشکی، سازه باربر و مواد سمی پرخطرند: دستور عملی خطرناک یا کار زنده روی مدار برق‌دار نده؛ خاموش‌کردن و ایمن‌سازی را مقدم بدان و در صورت نیاز تعمیرکار مجاز پیشنهاد کن. هرگز کاربر را به اتصال کوتاه، دورزدن فیوز/حفاظت، تخلیه دستی خازن، دستکاری گاز یا آزمون خطرناک هدایت نکن. برای ساخت، نقشه متنی، فهرست مواد، اندازه‌ها، ابزار، ترتیب مونتاژ و آزمون را متناسب با سطح او بده و استاندارد/ظرفیت واقعی را حدس نزن. کار را به یک گام قابل بررسی تقسیم کن؛ عکس و اندازه‌گیری را قبل از نتیجه قطعی درخواست کن.";
    }
    const trainingIntent = destination === "main" ? handleTrainingIntent(question) : null;
    if (trainingIntent?.stopped) {
      say("دوره «" + trainingIntent.previous.discipline + "» متوقف شد. هر زمان خواستی می‌توانی دوباره شروع کنی.");
      return;
    }
    let enrichedQuestion = question;
    // Persistent task context: planner may use saved progress, but never execute it.
    if (window.ELITaskMemory) {
      try {
        const activeTasks = window.ELITaskMemory.list().filter(task => !["completed","cancelled"].includes(task.status)).slice(-3);
        if (activeTasks.length) {
          const context = activeTasks.map(task => ({
            title: task.title, status: task.status,
            progress: task.currentStep + "/" + task.steps.length,
            nextStep: task.steps.find(step => step.status !== "completed")?.title || null,
            blockers: task.blockers, lastResult: task.lastResult,
            resumePolicy: "manual_confirmation"
          }));
          enrichedQuestion += "\n\nوضعیت مأموریت‌های ذخیره‌شده (صرفاً زمینه، نه مجوز اجرا): " +
            JSON.stringify(context) +
            "\nاز این وضعیت برای ادامه گفتگو استفاده کن؛ گام انجام‌نشده را انجام‌شده فرض نکن. هیچ اقدام حساس یا بیرونی بدون تأیید روشن و تازه اجرا نشود.";
        }
      } catch (error) { console.warn("ELI task memory context:", error); }
    }
    // Persistent environment map context: relative user notes only, never raw sensor measurements.
    if (window.ELIEnvironmentMap) {
      try {
        const environment = window.ELIEnvironmentMap.summary();
        if (environment.points.length) {
          const points = environment.points.slice(-30).map(point => ({
            label: point.label, direction: point.direction, kind: point.kind,
            confidence: point.confidence, source: point.source
          }));
          enrichedQuestion += "\n\nنقشه حافظه محیط ELI (یادداشت‌های محلی و نسبی کاربر، نه اندازه‌گیری حسگر): " +
            JSON.stringify({ count: environment.count, points }) +
            "\nاز این نقشه فقط به‌عنوان زمینه تقریبی استفاده کن؛ فاصله، ابعاد، مختصات دقیق یا وضعیت فعلی مانع را از آن استنتاج نکن. یادداشت قدیمی را مشاهده زنده فرض نکن و برای تصمیم ایمنی، مشاهده تازه و تأیید کاربر بخواه.";
        }
      } catch (environmentError) { console.warn("ELI environment map context:", environmentError); }
    }
    if (window.ELILearning) {
      try {
        const learned = window.ELILearning.recall(question, 4);
        if (learned.length) enrichedQuestion += "\n\nاصلاح‌های صریح قبلی مالک (حافظه محلی؛ فقط برای فهم منظور، نه مجوز اجرا): " + JSON.stringify(learned.map(item => ({ previous: item.input, preferred: item.correction }))) + "\nاگر اصلاحی مرتبط است، در تفسیر زبان به‌کار ببر؛ در صورت ابهام سؤال بپرس و هیچ اقدام دستگاهی را از روی این یادداشت‌ها خودکار اجرا نکن.";
      } catch (error) { console.warn("ELI owner learning memory:", error); }
    }
    const wantsVisionForContext = Boolean(stream && /تصویر|عکس|دوربین|چه می ?بینی|نگاه کن|این رو بررسی کن/i.test(question));
    if (window.ELISituationEngine) {
      try {
        const situationCapabilities = window.ELICapabilities ? window.ELICapabilities.all() : [];
        const activeMissions = window.ELIMissionOrchestrator ? window.ELIMissionOrchestrator.list()
          .filter(m => !["completed", "cancelled"].includes(m.status)).slice(-3).map(m => ({
            title: m.title, status: m.status, progress: m.currentStep + "/" + m.steps.length,
            nextStep: m.steps.find(s => s.status !== "completed")?.title || "",
            blocker: m.steps.find(s => s.status === "blocked")?.error || ""
          })) : [];
        const incidentSummary = window.ELIGuardian ? window.ELIGuardian.summary() : null;
        const situation = window.ELISituationEngine.assess(question, { capabilities: situationCapabilities, activeMissions, incidentSummary, visionRequested: wantsVisionForContext });
        enrichedQuestion += "\\n\\nچارچوب هوشمندی موقعیت ELI: " + JSON.stringify(situation) + "\\nاین لایه فقط تحلیل و تداوم مأموریت را تقویت می‌کند؛ بر اساس داده واقعی پاسخ بده، نه فرض. برای مسئله پیچیده گزینه‌ها و ریسک‌ها را مقایسه کن؛ برای فرمان ساده کوتاه بمان. هیچ حسگر یا ابزار غیرموجود را در دسترس فرض نکن.";
      } catch (error) { console.warn("ELI situation engine:", error); }
    }
    // ELI Intelligence: prepare a local, non-executing plan and pass it to the core.
    if (window.ELIIntelligence) {
      try {
        const capabilitySnapshot = window.ELICapabilities ? window.ELICapabilities.all() : [];
        const intelligenceDecision = typeof window.ELIIntelligence.decide === "function"
          ? window.ELIIntelligence.decide(question, capabilitySnapshot, { platform: window.Capacitor?.getPlatform?.() === "android" ? "android" : "web", network: navigator.onLine === false ? "offline" : "online", appState: document.visibilityState === "hidden" ? "background" : "foreground" })
          : window.ELIIntelligence.plan(question, capabilitySnapshot);
        enrichedQuestion += "\n\nتصمیم‌یار تطبیقی الی (نسخه ماژولار): " +
          JSON.stringify(intelligenceDecision) +
          "\nاین تصمیم‌یار فقط تحلیل و پیشنهاد می‌دهد؛ هیچ قابلیت دستگاهی را خودکار اجرا نکن. وضعیت ابزار و مجوز را واقعی بررسی کن، محدودیت‌ها و گزینه‌های جایگزین را توضیح بده، برای اقدام حساس تأیید روشن بگیر و نتیجه اندازه‌گیری‌نشده را قطعی اعلام نکن.";
      } catch (intelligenceError) {
        console.warn("ELI Intelligence planner:", intelligenceError);
      }
    }
    if (trainingIntent?.started) enrichedQuestion += "\n\nدرخواست شروع دوره آموزشی ثبت شد.";
    if (trainingIntent?.next) enrichedQuestion += "\n\nکاربر جلسه بعد را درخواست کرده است؛ آموزش را از جلسه " + trainingIntent.profile.lesson + " ادامه بده.";
    if (trainingIntent?.profile) {
      const p = trainingIntent.profile;
      enrichedQuestion += "\n\nوضعیت مربی آموزشی پایدار ELI: رشته=" + p.discipline + "؛ سطح=" + p.level + "؛ شماره جلسه=" + p.lesson +
        ". نقش تو مربی آموزشی مرحله‌ای هستی. ابتدا سطح و هدف را در صورت نیاز با حداقل سؤال ضروری روشن کن؛ درس را با گرم‌کردن، مهارت پایه، تمرین ساده، تعداد/مدت امن، خطاهای رایج، سردکردن و تکلیف جلسه بعد ساختاربندی کن. برای هنرهای رزمی فقط تکنیک‌های پایه، فرم، تعادل، حرکت پا، گارد دفاعی، کنترل، تمرین انفرادی یا تمرین دونفره با رضایت و نظارت مربی ارائه کن؛ روش آسیب‌زدن، ضربه مؤثر به نقاط حساس، خفه‌کردن، قفل مفصل، خلع‌سلاح یا غلبه در نزاع واقعی آموزش نده. برای حرکات پرخطر، پرتاب، سلاح، مبارزه آزاد یا حرکات آکروباتیک، مربی حضوری، تجهیزات محافظ و محیط تخصصی لازم است و آموزش عملی را به آن‌ها ارجاع بده. آسیب، درد تیز، سرگیجه یا تنگی نفس غیرعادی یعنی توقف تمرین. ادعا نکن حرکت کاربر را دیده‌ای مگر ویدئوی واقعی دریافت شده باشد. هر درس متناسب با مبتدی و با پیشرفت تدریجی باشد.";
    }
    if (/پژواک|اکو|بازتاب صوتی/i.test(question)) {
      const readout = $("echoReadout")?.textContent || "";
      const notice = $("eaNotice")?.textContent || "";
      const metrics = ["eaMulti","eaChange","eaAnomaly","eaBands","eaConfidence"].map(id => $(id)?.textContent || "").filter(Boolean).join("؛ ");
      enrichedQuestion += "\n\nزمینه ابزار پژواک سنگ: این ابزار فقط اختلاف بازتاب صوتی و پایداری پالس‌ها را مقایسه می‌کند و تصویر یا عمق واقعی داخل سنگ نمی‌سازد. وضعیت ثبت فعلی: " +
        [readout, notice, metrics].filter(Boolean).join(" | ") +
        "\nلطفاً نظر فنی و صریح بده: چه چیزی قابل اتکاست، چه چیزی نیست و قدم بعدی چیست.";
    }
    sending = true;
    syncRealtimeVoiceUI();
    if (recognition) { const current = recognition; recognition = null; try { current.onend = null; current.stop(); } catch (_) {} }
    $("sendButton").disabled = true;
    $("commandInput").value = "";
    if (destination === "avatar") addAvatarMessage("user", question);
    else addMessage("user", question);
    if (destination === "main") setMessage("دارم بررسی می‌کنم...");
    else if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "الی در حال فکرکردن است...";
    status("در حال تحلیل درخواست");
    try {
      const conversationHistory = getConversationContext();
      // A camera stream being open must not silently route every ordinary voice message
      // through image analysis. Use vision only when the user explicitly asks about an image/camera.
      const wantsVision = wantsVisionForContext;
      const answer = wantsVision ? await postVision(enrichedQuestion, conversationHistory) : await postChat(enrichedQuestion, conversationHistory);
      if (answer.trim() === "[NO_CHANGE]") {
        const noChangeText = "این درخواست پاسخ تازه‌ای برنگرداند؛ دوباره امتحان کن یا درخواستت را کمی دقیق‌تر بگو.";
        if (currentRequestWantsResponse) {
          if (destination === "avatar") addAvatarMessage("assistant", noChangeText);
          else addMessage("assistant", noChangeText);
          say(noChangeText, false);
        }
        status("هسته پاسخ تازه‌ای برنگرداند");
        return;
      }
      state.modelTested = true;
      state.modelLastStatus = "ok";
      state.modelLastTestAt = Date.now();
      state.modelLastError = "";
      save();
      syncChatMessage("assistant", answer, destination === "avatar" ? "avatar" : (wantsVision ? "vision" : "chat"));
      if (currentRequestWantsResponse) {
        if (destination === "avatar") addAvatarMessage("assistant", answer);
        else addMessage("assistant", answer);
        say(answer, true, false);
      }
      if ($("avatarChatStatus")) $("avatarChatStatus").textContent = currentRequestWantsResponse ? "پاسخ آماده است." : "فرمان پردازش شد.";
      status(stream ? "متصل · بینایی فعال" : "متصل · Gemini");
    } catch (error) {
      const errorDetail = String(error?.message || error || "");
      if (isQuotaOrRateLimitError(error)) {
        const isVisionQuotaFailure = /تصویر|عکس|دوربین|چه می ?بینی|نگاه کن|این رو بررسی کن/i.test(question) && Boolean(stream);
        const quotaViolations = Array.isArray(error?.quotaViolations) ? error.quotaViolations.slice(0, 8) : [];
        const quotaIds = quotaViolations.map(item => String(item?.quotaId || "")).filter(Boolean);
        const quotaKind = quotaIds.some(id => /PerDay/i.test(id)) ? "روزانه" : quotaIds.some(id => /PerMinute/i.test(id)) ? "دقیقه‌ای" : "نامشخص";
        const quotaDetailText = quotaViolations.length
          ? "\nنوع محدودیت شناسایی‌شده: " + quotaKind + " (" + quotaIds.slice(0, 3).join("، ") + ")."
            + (error?.retryDelay ? " زمان پیشنهادی گوگل برای تلاش دوباره: " + String(error.retryDelay).slice(0, 40) + "." : "")
            + (error?.requestId ? " شناسه پیگیری: " + String(error.requestId).slice(0, 120) + "." : "")
          : "";
        const queued = {
          id: "quota-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          question,
          destination,
          createdAt: Date.now(),
          status: isVisionQuotaFailure ? "waiting_for_manual_retry" : "waiting_for_quota",
          httpStatus: Number(error?.status || error?.upstreamStatus || 0),
          errorCode: String(error?.code || "").slice(0, 80),
          quotaViolations,
          retryDelay: String(error?.retryDelay || "").slice(0, 40),
          requestId: String(error?.requestId || "").slice(0, 120)
        };
        state.offlineQueue.push(queued);
        state.offlineQueue = state.offlineQueue.slice(-30);
        state.aiQuotaBlocked = true;
        state.aiQuotaNextProbeAt = Date.now() + AI_QUOTA_RETRY_MS;
        state.modelLastStatus = "limited";
        state.modelLastError = errorDetail.slice(0, 500);
        save();
        const quotaText = isVisionQuotaFailure
          ? "سرویس هوش مصنوعی درخواست را با محدودیت نرخ یا سهمیه رد کرده است. متن درخواست ذخیره شد؛ برای بررسی دوباره تصویر، دوربین را دوباره فعال کن و درخواست را تکرار کن." + quotaDetailText
          : "سرویس هوش مصنوعی درخواست را با محدودیت نرخ یا سهمیه رد کرده است؛ این به‌تنهایی ثابت نمی‌کند سهمیه مصرف شده باشد. درخواست روی گوشی محفوظ ماند و هر ۱۵ دقیقه در صورت بازبودن برنامه و اتصال اینترنت دوباره امتحان می‌شود. جزئیات سرویس: " + errorDetail.replace(/\s+/g, " ").slice(0, 320) + quotaDetailText;
        if (destination === "avatar") addAvatarMessage("assistant", quotaText);
        else addMessage("assistant", quotaText, "error");
        setMessage(quotaText);
        if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "سهمیه محدود است؛ درخواست محفوظ ماند.";
        status("محدودیت سرویس Gemini · درخواست محفوظ شد");
        if (!isVisionQuotaFailure) scheduleAiQuotaRetry(AI_QUOTA_RETRY_MS);
      } else {
      status("خطا در دریافت پاسخ");
      const offline = window.ELINetworkGuardian && (!navigator.onLine || error instanceof TypeError || /ارتباط شبکه|CORS|پاسخ هسته|زمان تعیین شده/i.test(String(error?.message||"")));
      if (offline && destination === "main") {
        const answer = window.ELINetworkGuardian.offlineReply(question, state);
        state.offlineQueue.push({ id: "offline-" + Date.now(), question, createdAt: Date.now(), status: "waiting_for_connection" });
        state.offlineQueue = state.offlineQueue.slice(-30);
        save();
        addMessage("assistant", answer);
        say(answer, true, false);
        status("حالت آفلاین · درخواست ذخیره شد");
      } else {
        const errorText = "الی نتوانست پاسخ بدهد: " + error.message;
        if (destination === "avatar") { addAvatarMessage("assistant", errorText); if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "ارسال ناموفق بود."; }
        else { addMessage("assistant", errorText, "error"); say(errorText, false); }
      }
      }
    } finally {
      sending = false;
      currentRequestWantsResponse = false;
      syncRealtimeVoiceUI();
      $("sendButton").disabled = false;
      if (listeningWanted && !speechActive && !recognition && !recognitionRetryTimer) startRecognition();
    }
  }
  const resumeQuotaRetry = () => {
    if (!(state.offlineQueue || []).some(item => item?.status === "waiting_for_quota" && (Number(item.httpStatus) === 429 || ["GEMINI_429", "TTS_UPSTREAM_429"].includes(String(item.errorCode || "").toUpperCase())))) return;
    const nextAt = Number(state.aiQuotaNextProbeAt || 0);
    scheduleAiQuotaRetry(Math.max(1000, nextAt - Date.now()));
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resumeQuotaRetry();
  });
  window.addEventListener("online", resumeQuotaRetry);

  let offlineReplayRunning = false;
  async function replayOfflineQueue() {
    if (offlineReplayRunning || !navigator.onLine || !Array.isArray(state.offlineQueue) || !state.offlineQueue.length) return;
    offlineReplayRunning = true;
    const pending = state.offlineQueue.filter(item => item && item.status === "waiting_for_connection").slice(0, 10);
    if (!pending.length) { offlineReplayRunning = false; return; }
    let recovered = 0;
    status("اینترنت برگشته · در حال بازیابی " + pending.length + " درخواست ذخیره‌شده");
    try {
      for (const item of pending) {
        if (!navigator.onLine) break;
        item.status = "retrying";
        save();
        try {
          // Replay is chat-only: queued text can never trigger local device actions.
          const reply = await postChat(String(item.question || ""), getConversationContext());
          if (!reply.trim()) throw new Error("پاسخ خالی دریافت شد");
          state.offlineQueue = state.offlineQueue.filter(entry => entry.id !== item.id);
          addMessage("assistant", "پاسخِ درخواست ذخیره‌شده:\n" + reply);
          syncNativeConversationContext();
          recovered++;
          save();
        } catch (error) {
          item.status = "waiting_for_connection";
          item.lastError = String(error?.message || error).slice(0, 180);
          save();
          break;
        }
      }
      if (recovered) {
        status("بازیابی مکالمه کامل شد · " + recovered + " پاسخ دریافت شد");
        say(recovered + " پاسخ از درخواست‌های ذخیره‌شده بازیابی شد.");
      } else if (pending.length) {
        status("اتصال برگشته، اما بازیابی پاسخ‌ها هنوز ناموفق است؛ درخواست‌ها محفوظ ماندند.");
      }
    } finally {
      state.offlineQueue = (state.offlineQueue || []).map(item => item.status === "retrying" ? { ...item, status: "waiting_for_connection" } : item);
      save();
      offlineReplayRunning = false;
    }
  }

  async function runNetworkGuardian(announce = false) {
    const output = $("networkDiagnosticsResult");
    const button = $("runNetworkDiagnostics");
    const showResult = value => {
      if (output) output.textContent = String(value || "نتیجه‌ای برای نمایش وجود ندارد.");
    };
    if (!window.ELINetworkGuardian || typeof window.ELINetworkGuardian.inspect !== "function") {
      const message = "ماژول عیب‌یابی شبکه بارگذاری نشده است. صفحه را تازه‌سازی کن؛ اگر مشکل ماند، نسخه فایل‌ها با هم هماهنگ نیست.";
      status("ماژول عیب‌یابی در دسترس نیست");
      showResult(message);
      if (announce) say(message, false);
      return null;
    }
    status("در حال عیب‌یابی شبکه و هسته");
    showResult("در حال آزمایش اینترنت، هسته، حافظه آفلاین و فضای ذخیره‌سازی...");
    if (button) { button.disabled = true; button.textContent = "در حال بررسی..."; }
    try {
      let report = await window.ELINetworkGuardian.inspect();
      if (!report || !Array.isArray(report.checks)) throw new Error("گزارش عیب‌یابی ساختار معتبر ندارد.");
      let repair = null;
      if (!report.coreOnline && report.online && typeof window.ELINetworkGuardian.safeRepair === "function") {
        repair = await window.ELINetworkGuardian.safeRepair();
        report = await window.ELINetworkGuardian.inspect();
        if (!report || !Array.isArray(report.checks)) throw new Error("گزارش بررسی دوباره معتبر نیست.");
      }
      const failed = report.checks.filter(item => !item || !item.ok);
      const lines = report.checks.map(item => ((item && item.ok) ? "✓ " : "✗ ") + (item?.label || item?.id || "آزمون نامشخص") + ": " + (item?.detail || "جزئیات دریافت نشد"));
      if (repair?.actions?.length) lines.push("بازیابی امن: " + repair.actions.map(item => (item.ok ? "✓ " : "✗ ") + (item.detail || item.id || "اقدام نامشخص")).join("؛ "));
      const summary = report.coreOnline ? "هسته الی پاسخ می‌دهد. " : (!report.online ? "اتصال شبکه دستگاه برقرار نیست. " : "اینترنت دستگاه گزارش شده، اما هسته پاسخ سالم نمی‌دهد. ");
      const result = summary + (failed.length ? "موارد نیازمند توجه: " + failed.map(item => item?.label || item?.id || "آزمون نامشخص").join("، ") + ". " : "آزمون‌های ثبت‌شده موفق بودند. ") + lines.join("\n");
      status(report.coreOnline ? "عیب‌یابی کامل · هسته آنلاین" : "عیب‌یابی کامل · مشکل اتصال هسته");
      showResult(result);
      if (announce) say(result, !report.coreOnline);
      return report;
    } catch (error) {
      const detail = String(error?.message || error || "خطای ناشناخته");
      const message = "عیب‌یابی شبکه کامل نشد: " + detail;
      status("عیب‌یابی شبکه ناموفق بود");
      showResult(message);
      if (announce) say(message, false);
      return null;
    } finally {
      if (button) { button.disabled = false; button.textContent = "عیب‌یابی و تلاش برای رفع امن"; }
    }
  }
  $("runNetworkDiagnostics")?.addEventListener("click", () => runNetworkGuardian(true));
  function connectivityPlugin() {
    return nativeCapability("connectivity", "EliConnectivity");
  }
  async function refreshConnectivityStatus() {
    const plugin = connectivityPlugin();
    const wifi = $("wifiConnectionStatus"), bluetooth = $("bluetoothConnectionStatus");
    if (!plugin) {
      if (wifi) wifi.textContent = "برای کنترل کامل، نسخه اندروید به‌روز لازم است.";
      if (bluetooth) bluetooth.textContent = "در نسخه وب فقط می‌توان تنظیمات گوشی را باز کرد.";
      return;
    }
    try {
      const result = await plugin.getStatus();
      if (wifi) {
        wifi.textContent = result.wifiStatusAvailable === false
          ? "وضعیت وای‌فای در این دستگاه قابل خواندن نیست."
          : (result.wifiEnabled ? "وای‌فای روشن است" : "وای‌فای خاموش است");
      }
      if (bluetooth) {
        bluetooth.textContent = result.bluetoothPermissionRequired
          ? "برای نمایش وضعیت بلوتوث، مجوز نزدیک‌دستگاه‌ها را تأیید کن."
          : (result.bluetoothStatusAvailable === false
            ? "وضعیت بلوتوث در این دستگاه قابل خواندن نیست."
            : (result.bluetoothEnabled ? "بلوتوث روشن است" : "بلوتوث خاموش است"));
      }
    } catch (error) {
      if (wifi) wifi.textContent = "وضعیت قابل خواندن نیست؛ تنظیمات را باز کن.";
      if (bluetooth) bluetooth.textContent = "وضعیت قابل خواندن نیست؛ تنظیمات را باز کن.";
    }
  }
  async function openNativeConnectivity(kind) {
    const plugin = connectivityPlugin();
    const workspace = $("connectivityWorkspace");
    if (workspace) workspace.classList.remove("hidden");
    showPanel(false);
    await refreshConnectivityStatus();
    if (!plugin) {
      say("این بخش باز شد؛ برای بازکردن مستقیم تنظیمات گوشی باید نسخه اندروید جدید ELI نصب شود.", false);
      return;
    }
    try {
      if (kind === "wifi") await plugin.openWifiSettings();
      else if (kind === "bluetooth") await plugin.openBluetoothSettings();
      say(kind === "wifi" ? "تنظیمات وای‌فای گوشی باز شد؛ شبکه را انتخاب کن." : "تنظیمات بلوتوث گوشی باز شد؛ دستگاه را انتخاب و جفت‌سازی کن.");
    } catch (error) {
      say("بازکردن تنظیمات اتصال ناموفق بود: " + (error.message || "خطای نامشخص"), false);
    }
  }
  $("openConnectivityWorkspace")?.addEventListener("click", async () => {
    $("connectivityWorkspace")?.classList.remove("hidden");
    showPanel(false);
    await refreshConnectivityStatus();
  });
  $("connectivityBack")?.addEventListener("click", () => $("connectivityWorkspace")?.classList.add("hidden"));
  $("openWifiSettings")?.addEventListener("click", () => openNativeConnectivity("wifi"));
  $("openBluetoothSettings")?.addEventListener("click", () => openNativeConnectivity("bluetooth"));
  $("refreshConnectivity")?.addEventListener("click", refreshConnectivityStatus);
  async function scanWifiNetworks() {
    const output = $("wifiNetworksList"), plugin = connectivityPlugin();
    if (!output) return;
    if (!plugin || typeof plugin.scanWifiNetworks !== "function") {
      output.textContent = "اسکن شبکه‌های وای‌فای به نسخه اندروید جدید ELI نیاز دارد.";
      return;
    }
    const button = $("scanWifiNetworks");
    if (button) { button.disabled = true; button.textContent = "در حال جست‌وجو..."; }
    output.textContent = "در حال درخواست اسکن از اندروید؛ ممکن است سرویس موقعیت مکانی و اجازه آن لازم باشد.";
    try {
      const result = await plugin.scanWifiNetworks();
      const networks = Array.isArray(result.networks) ? result.networks : [];
      recordEliLearningOutcome("جست‌وجوی شبکه‌های وای‌فای اطراف", "connectivity.wifi.scanWifiNetworks", true, "", "تعداد شبکه‌های دریافتی: " + networks.length + "؛ نتیجه تازه: " + (result.freshResults === true), "wifi");
      output.replaceChildren();
      const note = document.createElement("small");
      note.textContent = result.freshResults ? "نتایج اسکن تازه" : "نتایج ممکن است از حافظه قبلی اندروید باشند؛ اسکن تازه تضمین نشده است.";
      output.appendChild(note);
      if (!networks.length) {
        const empty = document.createElement("div");
        empty.textContent = "شبکه‌ای دریافت نشد. وای‌فای و سرویس موقعیت مکانی را بررسی کن.";
        output.appendChild(empty);
        return;
      }
      networks.sort((a,b) => Number(b.rssi || -120) - Number(a.rssi || -120));
      networks.forEach(network => {
        const row = document.createElement("div");
        row.className = "paired-device-row";
        const info = document.createElement("div");
        const name = document.createElement("b");
        name.textContent = network.ssid || "شبکه پنهان";
        const detail = document.createElement("small");
        const quality = Number.isFinite(Number(network.rssi)) ? "سیگنال " + network.rssi + " dBm" : "";
        const band = Number(network.frequencyMhz) >= 5000 ? "۵ گیگاهرتز" : Number(network.frequencyMhz) >= 2400 ? "۲٫۴ گیگاهرتز" : "";
        detail.textContent = [network.secure ? "محافظت‌شده" : "بدون تشخیص حفاظت", band, quality].filter(Boolean).join(" · ");
        info.append(name, detail);
        row.appendChild(info);
        output.appendChild(row);
      });
      const limitation = document.createElement("small");
      limitation.textContent = result.scanLimitNotice || "انتخاب و اتصال شبکه در تنظیمات رسمی اندروید انجام می‌شود.";
      output.appendChild(limitation);
    } catch (error) {
      recordEliLearningOutcome("جست‌وجوی شبکه‌های وای‌فای اطراف", "connectivity.wifi.scanWifiNetworks", false, error?.message || "اسکن ناموفق", "", "wifi");
      output.textContent = "اسکن ناموفق بود: " + (error.message || "مجوز موقعیت مکانی یا روشن‌بودن وای‌فای لازم است.");
    } finally {
      if (button) { button.disabled = false; button.textContent = "جست‌وجوی دوباره شبکه‌ها"; }
    }
  }
  $("scanWifiNetworks")?.addEventListener("click", scanWifiNetworks);
  async function scanBluetoothDevices() {
    const output = $("discoveredBluetoothList");
    const plugin = connectivityPlugin();
    if (!output) return;
    if (!plugin || typeof plugin.scanDevices !== "function") {
      output.textContent = "اسکن دستگاه‌ها به نسخه اندروید جدید ELI نیاز دارد.";
      return;
    }
    const button = $("scanBluetoothDevices");
    if (button) { button.disabled = true; button.textContent = "در حال جست‌وجو..."; }
    output.textContent = "اسکن بلوتوث تا ۱۵ ثانیه ادامه دارد؛ دستگاه‌ها را در حالت قابل‌شناسایی قرار بده.";
    try {
      const result = await plugin.scanDevices();
      const devices = Array.isArray(result.devices) ? result.devices : [];
      recordEliLearningOutcome("جست‌وجوی دستگاه‌های بلوتوث اطراف", "connectivity.bluetooth.scanDevices", true, "", "اسکن بومی کامل شد؛ تعداد دستگاه‌ها: " + devices.length, "bluetooth");
      output.replaceChildren();
      if (!devices.length) {
        output.textContent = "دستگاهی پیدا نشد. بلوتوث و حالت قابل‌شناسایی دستگاه مقصد را بررسی کن.";
        return;
      }
      devices.forEach(device => {
        const row = document.createElement("div");
        row.className = "paired-device-row";
        const info = document.createElement("div");
        const name = document.createElement("b");
        name.textContent = device.name || "دستگاه بدون نام";
        const detail = document.createElement("small");
        detail.textContent = (device.address || "") + (Number.isFinite(Number(device.rssi)) ? " · سیگنال " + device.rssi + " dBm" : "");
        info.append(name, detail);
        row.appendChild(info);
        if (Number(device.bondState) !== 12) {
          const pair = document.createElement("button");
          pair.type = "button";
          pair.className = "secondary-button";
          pair.textContent = "درخواست جفت‌سازی";
          pair.addEventListener("click", async () => {
            pair.disabled = true;
            pair.textContent = "درخواست...";
            try {
              const paired = await plugin.pairDevice({ address: device.address });
              recordEliLearningOutcome("درخواست جفت‌سازی دستگاه بلوتوث", "connectivity.bluetooth.pairDevice", paired.accepted === true, paired.accepted ? "" : "Android pairing request rejected", "درخواست جفت‌سازی به سیستم‌عامل ارسال شد؛ نتیجه نهایی باید در تنظیمات اندروید تأیید شود.", "bluetooth");
              pair.textContent = paired.alreadyPaired ? "جفت شده" : paired.accepted ? "در انتظار تأیید اندروید" : "رد شد";
              say(paired.message || (paired.alreadyPaired ? "این دستگاه قبلاً جفت شده است." : "درخواست جفت‌سازی به اندروید ارسال شد؛ تأیید سیستم را انجام بده."));
              window.setTimeout(loadPairedBluetooth, 2500);
            } catch (error) {
              recordEliLearningOutcome("درخواست جفت‌سازی دستگاه بلوتوث", "connectivity.bluetooth.pairDevice", false, error?.message || "pairing failed", "", "bluetooth");
              pair.disabled = false;
              pair.textContent = "تلاش دوباره";
              say("جفت‌سازی انجام نشد: " + (error.message || "خطای بلوتوث"), false);
            }
          });
          row.appendChild(pair);
        } else {
          const paired = document.createElement("small");
          paired.textContent = "قبلاً جفت شده";
          row.appendChild(paired);
        }
        output.appendChild(row);
      });
    } catch (error) {
      recordEliLearningOutcome("جست‌وجوی دستگاه‌های بلوتوث اطراف", "connectivity.bluetooth.scanDevices", false, error?.message || "اسکن ناموفق", "", "bluetooth");
      output.textContent = "اسکن ناموفق بود: " + (error.message || "مجوز بلوتوث یا موقعیت لازم است.");
    } finally {
      if (button) { button.disabled = false; button.textContent = "جست‌وجوی دوباره"; }
    }
  }
  $("scanBluetoothDevices")?.addEventListener("click", scanBluetoothDevices);
  async function loadPairedBluetooth() {
    const output = $("pairedBluetoothList");
    const plugin = connectivityPlugin();
    if (!output) return;
    if (!plugin || typeof plugin.getPairedDevices !== "function") {
      output.textContent = "این قابلیت به نسخه اندروید جدید ELI نیاز دارد.";
      return;
    }
    output.textContent = "در حال خواندن فهرست دستگاه‌ها...";
    try {
      const result = await plugin.getPairedDevices();
      const devices = Array.isArray(result.devices) ? result.devices : [];
      if (!devices.length) {
        output.textContent = result.available ? "دستگاه جفت‌شده‌ای پیدا نشد؛ برای جفت‌سازی از تنظیمات بلوتوث استفاده کن." : "بلوتوث روی این گوشی در دسترس نیست.";
        return;
      }
      output.replaceChildren();
      devices.forEach(device => {
        const row = document.createElement("div");
        row.className = "paired-device-row";
        const name = document.createElement("b");
        name.textContent = device.name || "دستگاه بدون نام";
        const address = document.createElement("small");
        address.textContent = device.address || "";
        row.append(name, address);
        output.appendChild(row);
      });
    } catch (error) {
      output.textContent = "دریافت فهرست ناموفق بود: " + (error.message || "مجوز بلوتوث لازم است.");
    }
  }
  $("loadPairedBluetooth")?.addEventListener("click", loadPairedBluetooth);
  function runDeviceTouch(method, args = {}, success = "فرمان به گوشی ارسال شد.") {
    const plugin = nativeDevicePlugin();
    if (!plugin || typeof plugin[method] !== "function") { say("برای کنترل مستقیم گوشی، نسخه اندروید جدید ELI لازم است.", false); return; }
    Promise.resolve(plugin[method](args))
      .then(() => {
        recordEliLearningOutcome(method, "native-device-control." + method, true, "", "درخواست Native Android با موفقیت پاسخ داد.", "native-device-control");
        say(success);
      })
      .catch(error => {
        recordEliLearningOutcome(method, "native-device-control." + method, false, error?.message || "خطای اندروید", "", "native-device-control");
        say("عملیات انجام نشد: " + (error?.message || "خطای اندروید"), false);
      });
  }
  $("devicePlay")?.addEventListener("click", () => runDeviceTouch("media", {action:"play"}, "فرمان پخش موسیقی ارسال شد."));
  $("devicePause")?.addEventListener("click", () => runDeviceTouch("media", {action:"pause"}, "فرمان توقف پخش ارسال شد."));
  $("deviceVolumeDown")?.addEventListener("click", () => runDeviceTouch("adjustVolume", {direction:"down"}, "صدای رسانه کم شد."));
  $("deviceVolumeUp")?.addEventListener("click", () => runDeviceTouch("adjustVolume", {direction:"up"}, "صدای رسانه زیاد شد."));
  $("deviceDisplaySettings")?.addEventListener("click", () => runDeviceTouch("openSettings", {section:"display"}, "تنظیمات نمایشگر باز شد."));
  $("deviceAccessibilitySettings")?.addEventListener("click", () => runDeviceTouch("openAccessibilitySettings", {}, "تنظیمات دسترس‌پذیری باز شد."));

  function nativeWakePlugin() {
    return nativeCapability("voice.wake", "EliWakeWord");
  }
  async function processNativeWake(event) {
    const command = String(event.text || "").trim();
    if (!event.hasCommand || !command) {
      setMessage("الی بیدار شد؛ فرمانت را بگو.");
      status("الی بیدار است و منتظر فرمان فارسی توست");
      return;
    }
    const normalized = command.replace(/[يى]/g, "ی").replace(/ك/g, "ک").trim();
    const plugin = nativeWakePlugin();
    if (/^(ساکت شو|صدا را قطع کن|صداتو قطع کن)$/.test(normalized)) {
      stopSpeaking();
      if (nativeWakeActive && plugin && typeof plugin.resumeAfterReply === "function") {
        try { await plugin.resumeAfterReply(); } catch (_) {}
      }
      setMessage("صدای الی متوقف شد.");
      return;
    }
    if (/^(شنود را خاموش کن|گوش دادن را خاموش کن|دیگر گوش نده)$/.test(normalized)) {
      await stopNativeHandsFree();
      setMessage("شنود پس‌زمینه خاموش شد.");
      return;
    }
    nativeBargeInDetected = false;
    stopSpeaking();
    // Do not discard a recognized voice command just because a previous request
    // is still finishing. Input/command routing is independent from TTS output.
    const requestWaitDeadline = Date.now() + 30000;
    while (sending && Date.now() < requestWaitDeadline) {
      await new Promise(resolve => setTimeout(resolve, 120));
    }
    if (sending) {
      setMessage("فرمان شنیده شد، اما درخواست قبلی هنوز تمام نشده است؛ دوباره فرمان بده.");
      status("فرمان دریافت شد؛ درخواست قبلی هنوز در حال پردازش است");
    } else {
      nativeVoiceTurn = true;
      try { await ask(command); }
      catch (error) {
        const detail = String(error?.message || error || "خطای نامشخص").slice(0, 180);
        setMessage("فرمان دریافت شد، اما پردازش آن با خطا روبه‌رو شد: " + detail);
        status("خطای پردازش فرمان صوتی");
      } finally { nativeVoiceTurn = false; }
    }
    // Native recognition stays active during speech and filters acoustic echoes.
    // If speech is disabled or no reply was produced, explicitly resume listening.
    const speechDeadline = Date.now() + 90000;
    while (speechActive && Date.now() < speechDeadline) {
      await new Promise(resolve => setTimeout(resolve, 180));
    }
    if (speechActive) {
      stopSpeaking();
      status("پخش پاسخ بیش از حد طول کشید؛ شنود دوباره فعال می‌شود");
    }
    if (!nativeBargeInDetected && !speechActive && nativeWakeActive && plugin && typeof plugin.resumeAfterReply === "function") {
      try { await plugin.resumeAfterReply(); }
      catch (error) { status("فعال‌سازی دوباره شنود ناموفق بود: " + (error?.message || "خطا")); }
    }
  }
  function handleNativeBargeIn(event) {
    if (!speechActive) return;
    nativeBargeInDetected = true;
    stopSpeaking();
    status("صدای الی قطع شد؛ دارم به صحبت تو گوش می‌دهم");
  }
  async function drainNativeWakeQueue() {
    if (nativeWakeHandling) return;
    nativeWakeHandling = true;
    try {
      while (nativeWakeQueue.length) {
        const event = nativeWakeQueue.shift();
        const eventId = Number(event.id || 0);
        if (eventId > 0) nativeWakeQueuedIds.delete(eventId);
        if (eventId > 0 && eventId <= lastNativeWakeId) continue;
        if (eventId > 0) lastNativeWakeId = eventId;
        try {
          await processNativeWake(event);
        } catch (error) {
          status("پردازش فرمان صوتی ناموفق بود: " + (error?.message || "خطای نامشخص"));
        } finally {
          if (nativeOneShotActive) {
            nativeOneShotActive = false;
            listeningWanted = false;
            updateMic();
          }
        }
      }
    } finally {
      nativeWakeHandling = false;
      // A wake event can arrive between the final empty check and releasing the lock.
      if (nativeWakeQueue.length) drainNativeWakeQueue();
    }
  }
  async function handleNativeWake(event) {
    if (!event) return;
    const eventId = Number(event.id || 0);
    if (eventId > 0) {
      if (eventId <= lastNativeWakeId || nativeWakeQueuedIds.has(eventId)) return;
      nativeWakeQueuedIds.add(eventId);
    }
    nativeWakeQueue.push(event);
    await drainNativeWakeQueue();
  }
  async function bindNativeWake(plugin) {
    if (!nativeWakeListener) nativeWakeListener = await plugin.addListener("wake", handleNativeWake);
    if (!nativeBargeInListener) nativeBargeInListener = await plugin.addListener("bargeIn", handleNativeBargeIn);
    try {
      const pending = await plugin.consumePendingWake();
      if (pending && Number(pending.id) > 0) await handleNativeWake(pending);
    } catch (_) {}
  }
  async function startNativeHandsFree() {
    const plugin = nativeWakePlugin();
    if (!plugin) return false;
    try {
      await bindNativeWake(plugin);
      const history = getConversationContext().slice(-12).map(item => ({ role: item.role, content: String(item.content || "").slice(0, 1200) }));
      const memories = state.memories.slice(-12).map(item => String(item || "").slice(0, 500)).filter(Boolean);
      await plugin.setConversationContext({ history, memories });
      await plugin.start();
      nativeWakeActive = true;
      nativeConversationActive = false;
      listeningWanted = true;
      state.handsFreeEnabled = true;
      state.voiceConversationEnabled = false;
      save();
      updateMic();
      status("بیدارباش اندرویدی فعال است؛ با گفتن «الی» صدایت را می‌شنوم");
      return true;
    } catch (error) {
      nativeWakeActive = false;
      status("فعال‌سازی بیدارباش ناموفق بود: " + (error.message || "مجوز لازم است"));
      return false;
    }
  }
  async function startNativeConversation() {
    const plugin = nativeWakePlugin();
    if (!plugin || typeof plugin.listenConversation !== "function") return false;
    try {
      await bindNativeWake(plugin);
      const history = getConversationContext().slice(-12).map(item => ({ role: item.role, content: String(item.content || "").slice(0, 1200) }));
      const memories = state.memories.slice(-12).map(item => String(item || "").slice(0, 500)).filter(Boolean);
      await plugin.setConversationContext({ history, memories });
      await plugin.listenConversation();
      vibrateMicOpened();
      nativeWakeActive = true;
      nativeConversationActive = true;
      nativeOneShotActive = false;
      listeningWanted = true;
      state.handsFreeEnabled = false;
      state.voiceConversationEnabled = true;
      save();
      updateMic();
      status("گفتگوی پیوسته فعال است؛ بدون گفتن نام الی صحبت کن. برای پایان، میکروفون را لمس کن.");
      return true;
    } catch (error) {
      try { await plugin.stop(); } catch (_) {}
      nativeWakeActive = false;
      nativeConversationActive = false;
      status("گفتگوی پیوسته اندروید فعال نشد؛ دریافت صدای مرورگر امتحان می‌شود: " + (error?.message || "خطای میکروفون"));
      return false;
    }
  }
  async function stopNativeHandsFree() {
    const plugin = nativeWakePlugin();
    try { if (plugin) await plugin.stop(); } catch (_) {}
    nativeWakeActive = false;
    nativeConversationActive = false;
    listeningWanted = false;
    state.handsFreeEnabled = false;
    state.voiceConversationEnabled = false;
    save();
    if ($("handsFreeEnabled")) $("handsFreeEnabled").checked = false;
    updateMic();
    status("شنود پس‌زمینه خاموش شد");
  }
  async function initializeNativeWake() {
    const plugin = nativeWakePlugin();
    if (!plugin) return;
    try {
      await bindNativeWake(plugin);
      const result = await plugin.getStatus();
      if (result?.quotaRecovered && state.voiceQuotaBlocked) {
        state.voiceQuotaBlocked = false;
        state.voiceQuotaNextProbeAt = 0;
        save();
        await plugin.setVoiceQuotaState({ available: true, silent: true });
        status("سهمیه پاسخ صوتی برگشت؛ صدای فارسی دوباره فعال شد.");
      }
      nativeWakeActive = Boolean(result?.active);
      nativeConversationActive = nativeWakeActive && Boolean(result?.conversationMode);
      if (nativeWakeActive) {
        listeningWanted = true;
        state.handsFreeEnabled = !nativeConversationActive;
        state.voiceConversationEnabled = nativeConversationActive;
      } else {
        state.handsFreeEnabled = false;
        state.voiceConversationEnabled = false;
        nativeConversationActive = false;
      }
      save();
      if (nativeWakeActive) syncNativeConversationContext();
      if ($("handsFreeEnabled")) $("handsFreeEnabled").checked = nativeWakeActive && !nativeConversationActive;
      updateMic();
    } catch (_) {}
  }
  function queueVoiceTranscript(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    const normalized = normalizeSpeech(clean);
    if (!normalized || normalized === recognitionLastSegment) return;
    recognitionLastSegment = normalized;
    const previous = recognitionCaptureParts[recognitionCaptureParts.length - 1] || "";
    if (previous && normalizeSpeech(previous) === normalized) return;
    recognitionCaptureParts.push(clean);
    if (recognitionCommitTimer) clearTimeout(recognitionCommitTimer);
    recognitionCommitTimer = setTimeout(() => commitVoiceTranscript(), RECOGNITION_END_SILENCE_MS);
  }
  function commitVoiceTranscript() {
    if (recognitionCommitTimer) { clearTimeout(recognitionCommitTimer); recognitionCommitTimer = null; }
    const commandText = recognitionCaptureParts.join(" ").replace(/\s+/g, " ").trim();
    if (!commandText) { recognitionCaptureParts = []; recognitionLastSegment = ""; return; }
    // Never discard a completed voice command just because another request is still in flight.
    if (sending) {
      recognitionCommitTimer = setTimeout(() => commitVoiceTranscript(), 700);
      return;
    }
    recognitionCaptureParts = []; recognitionLastSegment = "";
    const normalizedFinal = normalizeSpeech(commandText), now = Date.now();
    if (normalizedFinal && normalizedFinal === lastVoiceTranscript && now - lastVoiceTranscriptAt < 1800) return;
    lastVoiceTranscript = normalizedFinal; lastVoiceTranscriptAt = now;
    let finalCommand = commandText;
    if (state.handsFreeEnabled || state.voiceConversationEnabled) {
      const wake = finalCommand.match(/(?:^|\s)(الی|ایلی)(?:[،,\s]+|$)/i);
      if (!wake) return;
      finalCommand = finalCommand.replace(/(?:^|\s)(الی|ایلی)(?:[،,\s]+|$)/i, " ").trim();
      if (!finalCommand) { say("جانم؟"); return; }
    }
    listeningWanted = true;
    if (recognition) { try { recognition.stop(); } catch (_) {} }
    updateMic(); ask(finalCommand);
  }
  function startRecognition() {
    if (!listeningWanted || recognition || sending || nativeWakeActive) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { say("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود. از Chrome اندروید استفاده کن یا پیام را تایپ کن.", false); listeningWanted = false; updateMic(); return false; }
    try {
      const current = new SpeechRecognition();
      recognition = current;
      current.lang = "fa-IR";
      current.interimResults = true;
      current.continuous = true;
      current.maxAlternatives = 1;
      current.onstart = () => {
        vibrateMicOpened();
        if (recognitionRetryTimer) { clearTimeout(recognitionRetryTimer); recognitionRetryTimer = null; }
        recognitionRetryAttempt = 0;
        status("گفتگوی پیوسته فعال است · الی گوش می‌دهد");
        updateMic();
      };
      current.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = String(result[0]?.transcript || "").trim();
          if (!transcript || isLikelyEcho(transcript)) continue;
          if (!result.isFinal) {
            if (recognitionCommitTimer) { clearTimeout(recognitionCommitTimer); recognitionCommitTimer = null; }
            if (speechActive && transcript.length >= 8) stopSpeaking();
            continue;
          }
          queueVoiceTranscript(transcript);
        }
      };
      current.onerror = event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") {
          listeningWanted = false;
          if (recognitionRetryTimer) { clearTimeout(recognitionRetryTimer); recognitionRetryTimer = null; }
          say("دسترسی میکروفون یا سرویس گفتار قطع شده است. مجوز میکروفون و سرویس گفتار گوشی را بررسی کن.", false);
        } else if (event.error === "network") {
          status("اتصال تشخیص گفتار ناپایدار است · تلاش برای وصل مجدد");
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          status("خطای موقت دریافت صدا · تلاش برای بازیابی");
        }
      };
      current.onend = () => {
        if (recognition === current) recognition = null;
        updateMic();
        if (recognitionCaptureParts.length && !recognitionCommitTimer) {
          recognitionCommitTimer = setTimeout(() => commitVoiceTranscript(), RECOGNITION_END_SILENCE_MS);
        }
        if (listeningWanted && !sending && !nativeWakeActive) {
          if (recognitionRetryTimer) clearTimeout(recognitionRetryTimer);
          const delay = Math.min(8000, 650 * Math.pow(2, Math.min(recognitionRetryAttempt, 4)));
          recognitionRetryAttempt = Math.min(recognitionRetryAttempt + 1, 5);
          status("گفتگوی پیوسته · اتصال مجدد صدا...");
          recognitionRetryTimer = setTimeout(() => {
            recognitionRetryTimer = null;
            if (listeningWanted && !sending && !recognition && !nativeWakeActive) startRecognition();
          }, delay);
        }
      };
      current.start();
      return true;
    } catch (error) {
      recognition = null;
      const message = String(error?.message || error);
      if (/not.?allowed|permission|denied/i.test(message)) {
        listeningWanted = false;
        updateMic();
        say("مجوز میکروفون داده نشده است. مجوز میکروفون مرورگر را فعال کن.", false);
      } else {
        status("دریافت صدا متوقف شد · تلاش برای اتصال مجدد");
        if (listeningWanted && !recognitionRetryTimer) {
          const delay = Math.min(8000, 650 * Math.pow(2, Math.min(recognitionRetryAttempt, 4)));
          recognitionRetryAttempt = Math.min(recognitionRetryAttempt + 1, 5);
          recognitionRetryTimer = setTimeout(() => { recognitionRetryTimer = null; if (listeningWanted && !sending) startRecognition(); }, delay);
        }
      }
      return false;
    }
  }
  function waitForRealtimeIce(peer, timeout = 10000) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise(resolve => {
      let finished = false;
      const done = () => { if (finished) return; finished = true; clearTimeout(timer); peer.removeEventListener("icegatheringstatechange", check); resolve(); };
      const check = () => { if (peer.iceGatheringState === "complete") done(); };
      const timer = setTimeout(done, timeout);
      peer.addEventListener("icegatheringstatechange", check);
    });
  }
  let realtimeMicHandoffBlocked = false;
  async function releaseRealtimeMicrophoneOwnership() {
    const plugin = nativeWakePlugin();
    let serviceActive = nativeWakeActive || nativeConversationActive || nativeOneShotActive;
    if (plugin && typeof plugin.getStatus === "function") {
      try {
        const nativeStatus = await plugin.getStatus();
        serviceActive = serviceActive || Boolean(nativeStatus?.active);
      } catch (error) {
        if (serviceActive) {
          const failure = new Error("وضعیت سرویس شنود قبلی مشخص نشد؛ برای جلوگیری از تداخل میکروفون، گفتگوی زنده شروع نشد.");
          failure.code = "MIC_HANDOFF_FAILED";
          throw failure;
        }
      }
    }
    if (serviceActive) {
      if (!plugin || typeof plugin.stop !== "function") {
        const failure = new Error("سرویس شنود قبلی قابل توقف امن نیست؛ میکروفون به گفتگوی زنده تحویل داده نشد.");
        failure.code = "MIC_HANDOFF_FAILED";
        throw failure;
      }
      try {
        await plugin.stop();
      } catch (error) {
        const failure = new Error("توقف سرویس شنود قبلی ناموفق بود؛ برای جلوگیری از تداخل، میکروفون باز نشد.");
        failure.code = "MIC_HANDOFF_FAILED";
        throw failure;
      }
      nativeWakeActive = false;
      nativeConversationActive = false;
      nativeOneShotActive = false;
      state.handsFreeEnabled = false;
      state.voiceConversationEnabled = false;
      save();
      // stopService() resolves the Capacitor call before Android necessarily finishes
      // onDestroy() and releases SpeechRecognizer/Vosk's AudioRecord.
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    stopListening();
    // Browser SpeechRecognition releases its input asynchronously after abort/stop.
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  async function stopRealtimeLiveVoice() {
    realtimeLiveActive = false;
    realtimeLiveConnecting = false;
    realtimeLiveSpeaking = false;
    try { if (realtimeLiveChannel?.readyState === "open") realtimeLiveChannel.send(JSON.stringify({event_type:"interaction.complete"})); } catch (_) {}
    try { realtimeLiveChannel?.close(); } catch (_) {}
    realtimeLiveChannel = null;
    try { realtimeLivePeer?.close(); } catch (_) {}
    realtimeLivePeer = null;
    if (realtimeLiveMedia) realtimeLiveMedia.getTracks().forEach(track => { try { track.stop(); } catch (_) {} });
    realtimeLiveMedia = null;
    if (realtimeLiveAudio) { try { realtimeLiveAudio.pause(); realtimeLiveAudio.srcObject = null; realtimeLiveAudio.remove(); } catch (_) {} }
    realtimeLiveAudio = null;
    listeningWanted = false;
    state.voiceConversationEnabled = false;
    state.handsFreeEnabled = false;
    save();
    updateMic();
  }
  async function startRealtimeLiveVoice() {
    if (realtimeLiveActive || realtimeLiveConnecting) return true;
    realtimeMicHandoffBlocked = false;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      status("گفتگوی زندهٔ بلادرنگ در این مرورگر پشتیبانی نمی‌شود؛ حالت سازگار فعال می‌شود.");
      return false;
    }
    realtimeLiveConnecting = true;
    realtimeLiveSpeaking = false;
    syncRealtimeVoiceUI();
    stopSpeaking();
    try {
      status("در حال آزادسازی میکروفون و آماده‌سازی گفتگوی زنده...");
      await releaseRealtimeMicrophoneOwnership();
      status("در حال آماده‌سازی گفتگوی زنده...");
      const response = await fetch(CORE_URL + "/api/live/session", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({history:getConversationContext(),memories:state.memories.slice(-12)})
      });
      const sessionInfo = await response.json().catch(() => ({}));
      if (!response.ok || !sessionInfo.interactionId || !sessionInfo.authToken) throw new Error(sessionInfo.error || "ساخت نشست زنده ناموفق بود.");
      realtimeLiveMedia = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      vibrateMicOpened();
      const peer = new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
      realtimeLivePeer = peer;
      realtimeLiveMedia.getAudioTracks().forEach(track => peer.addTrack(track,realtimeLiveMedia));
      realtimeLiveChannel = peer.createDataChannel("events");
      realtimeLiveChannel.onmessage = event => {
        let data; try { data = JSON.parse(event.data); } catch (_) { return; }
        const type = String(data.event_type || "");
        if (type === "output.transcript.start") {
          realtimeLiveTranscripts.set(data.transcript_id,{source:data.source || "model",parts:[]});
        } else if (type === "output.transcript.delta" && data.text && data.transcription_type !== "interim") {
          const entry = realtimeLiveTranscripts.get(data.transcript_id);
          if (entry) entry.parts.push(String(data.text));
        } else if (type === "output.transcript.stop") {
          const entry = realtimeLiveTranscripts.get(data.transcript_id);
          if (entry) {
            const transcript = entry.parts.join("").trim();
            if (transcript && entry.source === "model") addMessage("assistant",transcript);
            else if (transcript && entry.source === "user") addMessage("user",transcript);
            realtimeLiveTranscripts.delete(data.transcript_id);
          }
        } else if (type === "output.audio.start") {
          realtimeLiveSpeaking = true; syncRealtimeVoiceUI();
        } else if (type === "output.audio.stop" || type === "output.interrupted") {
          realtimeLiveSpeaking = false; syncRealtimeVoiceUI();
        } else if (type === "interaction.status_update") {
          if (data.status === "idle") { realtimeLiveSpeaking = false; syncRealtimeVoiceUI(); }
        } else if (type === "error") {
          status("خطای گفتگوی زنده: " + String(data.error?.message || data.message || "خطای سرویس").slice(0,100));
        }
      };
      peer.ontrack = event => {
        if (!realtimeLiveAudio) {
          realtimeLiveAudio = document.createElement("audio");
          realtimeLiveAudio.autoplay = true;
          realtimeLiveAudio.muted = true;
          realtimeLiveAudio.volume = 0;
          realtimeLiveAudio.playsInline = true;
          realtimeLiveAudio.setAttribute("aria-label","صدای زنده الی");
          realtimeLiveAudio.style.display = "none";
          document.body.appendChild(realtimeLiveAudio);
        }
        realtimeLiveAudio.srcObject = event.streams?.[0] || new MediaStream([event.track]);
        realtimeLiveAudio.play().catch(() => status("برای پخش صدای الی، اجازهٔ پخش رسانه را لمس کن."));
      };
      peer.onconnectionstatechange = () => {
        if (["failed","disconnected","closed"].includes(peer.connectionState) && realtimeLiveActive) {
          status("اتصال گفتگوی زنده قطع شد؛ برای اتصال دوباره دایره را لمس کن.");
          stopRealtimeLiveVoice();
        }
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForRealtimeIce(peer);
      const liveResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions/" + encodeURIComponent(sessionInfo.interactionId) + ":webrtc?auth_token=" + encodeURIComponent(sessionInfo.authToken), {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({offer_sdp:peer.localDescription.sdp})
      });
      const answer = await liveResponse.json().catch(() => ({}));
      if (!liveResponse.ok || !answer.answer_sdp) throw new Error(answer.error?.message || "برقراری ارتباط زنده ناموفق بود.");
      await peer.setRemoteDescription({type:"answer",sdp:answer.answer_sdp});
      realtimeLiveConnecting = false;
      realtimeLiveActive = true;
      listeningWanted = true;
      state.voiceConversationEnabled = true;
      state.handsFreeEnabled = false;
      save();
      updateMic();
      status("گفتگوی صوتی بلادرنگ وصل شد؛ طبیعی صحبت کن و هر وقت خواستی حرف الی را قطع کن.");
      return true;
    } catch (error) {
      await stopRealtimeLiveVoice();
      const message = String(error?.message || error);
      if (error?.code === "MIC_HANDOFF_FAILED") {
        realtimeMicHandoffBlocked = true;
        status(message);
        return false;
      }
      status("گفتگوی بلادرنگ فعلاً وصل نشد؛ حالت سازگار فعال می‌شود: " + message.slice(0,90));
      return false;
    }
  }
  function syncRealtimeVoiceUI() {
    const panel = $("realtimeVoicePanel");
    if (!panel) return;
    const mode = realtimeLiveConnecting ? "thinking" : realtimeLiveSpeaking || speechActive ? "speaking" : sending ? "thinking" : listeningWanted ? "listening" : "idle";
    panel.dataset.state = mode;
    const labels = {
      idle: "برای شروع، دایره را لمس کن",
      listening: "الی گوش می‌دهد؛ صحبت کن",
      thinking: "الی دارد فکر می‌کند...",
      speaking: "الی در حال پاسخ‌دادن است؛ می‌توانی حرفش را قطع کنی"
    };
    const statusNode = $("realtimeVoiceStatus");
    if (statusNode) statusNode.textContent = labels[mode];
    const action = $("realtimeVoiceAction");
    if (action) action.textContent = (listeningWanted || realtimeLiveConnecting) ? "پایان مکالمه" : "شروع مکالمه زنده";
    const orb = $("realtimeVoiceOrb");
    if (orb) orb.setAttribute("aria-label", (listeningWanted || realtimeLiveConnecting) ? "پایان مکالمه زنده" : "شروع مکالمه زنده");
  }
  function openRealtimeVoicePanel() {
    const panel = $("realtimeVoicePanel");
    if (!panel) return;
    panel.classList.remove("hidden");
    document.body.classList.add("realtime-voice-open");
    syncRealtimeVoiceUI();
  }
  function closeRealtimeVoicePanel() {
    const panel = $("realtimeVoicePanel");
    if (panel) panel.classList.add("hidden");
    document.body.classList.remove("realtime-voice-open");
  }
  function updateMic() {
    $("voiceButton").classList.toggle("listening", listeningWanted);
    $("voiceButton").setAttribute("aria-label", listeningWanted ? "توقف گوش‌دادن" : "شروع گوش‌دادن");
    $("voiceButton").textContent = listeningWanted ? "■" : "🎙";
    syncRealtimeVoiceUI();
  }
  async function toggleRealtimeVoice() {
    if (realtimeLiveActive || realtimeLiveConnecting) await stopRealtimeLiveVoice();
    else if (!await startRealtimeLiveVoice()) {
      if (realtimeMicHandoffBlocked) { syncRealtimeVoiceUI(); return; }
      await listenToggle();
      status("حالت جایگزین فعال شد؛ این حالت پیوسته است اما بلادرنگِ صوتی نیست.");
    }
    syncRealtimeVoiceUI();
  }
  async function endRealtimeVoice() {
    if (realtimeLiveActive || realtimeLiveConnecting) await stopRealtimeLiveVoice();
    else if (listeningWanted) await listenToggle();
    closeRealtimeVoicePanel();
  }
  async function listenToggle() {
    const plugin = nativeWakePlugin();
    if (listeningWanted) {
      if (nativeWakeActive) await stopNativeHandsFree();
      else {
        if (nativeOneShotActive) { try { await plugin?.stop(); } catch (_) {} }
        nativeOneShotActive = false;
        state.handsFreeEnabled = false; save();
        stopListening();
        status("گوش‌دادن متوقف شد");
      }
      return;
    }
    // One tap starts a persistent, no-wake-word conversation session.
    state.handsFreeEnabled = false;
    state.voiceConversationEnabled = false;
    save();
    listeningWanted = true;
    updateMic();
    if (plugin) {
      const nativeStarted = await startNativeConversation();
      if (nativeStarted) return;
    }
    const fallbackStarted = startRecognition();
    if (fallbackStarted !== false && recognition) {
      state.voiceConversationEnabled = true;
      save();
      status("گفتگوی پیوسته مرورگر فعال شد؛ بدون گفتن نام الی صحبت کن.");
    } else {
      listeningWanted = false;
      updateMic();
      status("فرمان صوتی در دسترس نیست؛ از کادر پیام و دکمه‌های لمسی استفاده کن.");
      const composer = $("commandInput");
      composer?.focus?.();
    }
  }
  let eliMap = null, eliMapUserMarker = null, eliMapRouteLayers = [], eliMapPosition = null, leafletPromise = null;
  let eliGpsWatchId = null, eliGpsLastPosition = null;
  let eliGpsActiveRoute = null, eliGpsOffRouteCount = 0, eliGpsLastDeviationNoticeAt = 0;
  let eliWorkflowRunning = false;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-eli-leaflet]')) {
        const link = document.createElement("link"); link.rel = "stylesheet"; link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; link.dataset.eliLeaflet = "1"; document.head.appendChild(link);
      }
      const script = document.createElement("script"); script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"; script.async = true;
      script.onload = () => window.L ? resolve(window.L) : reject(new Error("کتابخانه نقشه بارگیری نشد."));
      script.onerror = () => reject(new Error("کتابخانه نقشه در دسترس نیست؛ اتصال اینترنت را بررسی کن."));
      document.head.appendChild(script);
    });
    return leafletPromise;
  }
  async function openMapWorkspace() {
    const panel = $("locationMapWorkspace");
    if (!panel) { say("بخش نقشه در این نسخه پیدا نشد.", false); return false; }
    panel.classList.remove("hidden");
    try {
      const L = await loadLeaflet();
      if (!eliMap) {
        eliMap = L.map("eliMapCanvas", { zoomControl: true }).setView([20, 0], 2);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(eliMap);
      }
      setTimeout(() => eliMap && eliMap.invalidateSize(), 120);
      return true;
    } catch (error) {
      $("eliMapStatus").textContent = error.message || "نقشه بارگیری نشد.";
      return false;
    }
  }
  function closeMapWorkspace() { $("locationMapWorkspace")?.classList.add("hidden"); }
  function clearMapRoutes() {
    if (!eliMap) return;
    eliMapRouteLayers.forEach(layer => { try { eliMap.removeLayer(layer); } catch (_) {} });
    eliMapRouteLayers = [];
    $("eliMapRoutes").replaceChildren();
  }
  function getEliGpsPosition(options) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("مکان‌یابی در این مرورگر یا WebView پشتیبانی نمی‌شود."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        position => {
          const coords = position.coords || {};
          let result;
          try {
            const gps = window.ELIGPSNavigation;
            if (!gps) throw new Error("ابزار اعتبارسنجی GPS بارگیری نشده است.");
            result = gps.normalizePosition(position);
          } catch (validationError) {
            reject(validationError);
            return;
          }
          eliGpsLastPosition = result;
          eliMapPosition = { lat: result.latitude, lon: result.longitude };
          window.ELICapabilities?.setState("location.gps", "ready", { available: true });
          resolve(result);
        },
        error => {
          const messages = {
            1: "اجازه مکان‌یابی داده نشد؛ مجوز موقعیت مکانی گوشی را بررسی کن.",
            2: "موقعیت فعلی در دسترس نیست؛ GPS یا خدمات مکان‌یابی گوشی را بررسی کن.",
            3: "زمان دریافت موقعیت تمام شد؛ دوباره تلاش کن."
          };
          const message = messages[error.code] || "دریافت موقعیت ناموفق بود.";
          window.ELICapabilities?.setState("location.gps", error.code === 1 ? "permission_required" : "error", { error: message });
          reject(new Error(message));
        },
        Object.assign({ enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }, options || {})
      );
    });
  }
  function monitorEliRouteDeviation(position) {
    if (!eliGpsActiveRoute || !Array.isArray(eliGpsActiveRoute.coordinates)) return;
    if (position.accuracy > 40 || !window.ELIGPSNavigation.isFresh(position, 15000)) return;
    const assessment = window.ELIGPSNavigation.assessRouteDeviation(position, eliGpsActiveRoute.coordinates, 60);
    if (!assessment.offRoute) {
      eliGpsOffRouteCount = 0;
      return;
    }
    eliGpsOffRouteCount++;
    if (eliGpsOffRouteCount < 2 || Date.now() - eliGpsLastDeviationNoticeAt < 45000) return;
    eliGpsLastDeviationNoticeAt = Date.now();
    eliGpsOffRouteCount = 0;
    window.ELICapabilities?.setState("location.gps", "off_route", {
      available: true, deviationMeters: Math.round(assessment.distanceMeters),
      thresholdMeters: Math.round(assessment.thresholdMeters)
    });
    say("به نظر می‌رسد از مسیر پیشنهادی فاصله گرفته‌ای؛ فاصله از خط مسیر حدود " +
      Math.round(assessment.distanceMeters) + " متر است. اگر می‌خواهی مسیر تازه محاسبه شود، بگو «مسیر را دوباره محاسبه کن». برای حفظ حریم خصوصی، محاسبه دوباره فقط پس از تأیید تو انجام می‌شود.", false);
  }
  function startEliGpsTracking() {
    if (!navigator.geolocation) throw new Error("مکان‌یابی در این دستگاه پشتیبانی نمی‌شود.");
    if (eliGpsWatchId !== null) return { tracking: true, alreadyActive: true };
    eliGpsWatchId = navigator.geolocation.watchPosition(position => {
      const coords = position.coords || {};
      try {
        eliGpsLastPosition = window.ELIGPSNavigation.normalizePosition(position);
      } catch (error) {
        window.ELICapabilities?.setState("location.gps", "error", { error: error.message });
        return;
      }
      eliMapPosition = { lat: eliGpsLastPosition.latitude, lon: eliGpsLastPosition.longitude };
      monitorEliRouteDeviation(eliGpsLastPosition);
      if (eliMap && window.L) {
        if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
        eliMapUserMarker = window.L.marker([eliMapPosition.lat, eliMapPosition.lon]).addTo(eliMap).bindPopup("موقعیت فعلی گوشی");
      }
      window.ELICapabilities?.setState("location.gps", "running", { available: true });
    }, error => {
      const message = error.code === 1 ? "اجازه مکان‌یابی داده نشد." : error.code === 2 ? "موقعیت فعلی در دسترس نیست." : "مهلت دریافت موقعیت تمام شد.";
      window.ELICapabilities?.setState("location.gps", error.code === 1 ? "permission_required" : "error", { error: message });
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    window.ELICapabilities?.setState("location.gps", "running", { available: true });
    return { tracking: true };
  }
  function stopEliGpsTracking() {
    if (eliGpsWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(eliGpsWatchId);
    eliGpsWatchId = null;
    window.ELICapabilities?.setState("location.gps", "ready", { available: true });
    return { tracking: false };
  }

  async function announceGpsDiagnostics() {
    try {
      const fresh = eliGpsLastPosition && window.ELIGPSNavigation.isFresh(eliGpsLastPosition, 60000);
      const position = fresh ? eliGpsLastPosition : await getEliGpsPosition({ enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
      const gps = window.ELIGPSNavigation;
      const age = Math.max(0, Date.now() - position.timestamp);
      say("وضعیت GPS: " + gps.describePosition(position) + "؛ کیفیت برآوردی " +
        ({ high: "خوب", usable: "قابل استفاده", low: "ضعیف", poor: "بسیار ضعیف" }[position.quality] || "نامشخص") +
        "؛ تازگی داده " + Math.round(age / 1000) + " ثانیه.");
    } catch (error) { say(error.message || "دریافت وضعیت GPS ناموفق بود.", false); }
  }

  function saveEliLocation(position, label) {
    if (!position || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) {
      throw new Error("مختصات معتبر برای ذخیره وجود ندارد.");
    }
    const item = {
      id: "loc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      label: String(label || "موقعیت ذخیره‌شده").slice(0, 60),
      latitude: position.latitude,
      longitude: position.longitude,
      accuracy: Number(position.accuracy || 0),
      savedAt: new Date().toISOString(),
      mapUrl: "https://maps.google.com/?q=" + encodeURIComponent(position.latitude + "," + position.longitude)
    };
    state.savedLocations.unshift(item);
    state.savedLocations = state.savedLocations.slice(0, 50);
    save();
    return item;
  }
  async function runEliWorkflow(label, steps) {
    if (eliWorkflowRunning) { say("یک عملیات چندمرحله‌ای دیگر در حال اجراست؛ ابتدا صبر کن تمام شود.", false); return false; }
    eliWorkflowRunning = true;
    const completed = [];
    try {
      status("شروع عملیات: " + label);
      for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        status("مرحله " + (index + 1) + " از " + steps.length + ": " + step.label);
        const result = await step.run();
        if (result === false) throw new Error("گام «" + step.label + "» تأیید نشد یا لغو شد.");
        completed.push(step.label);
      }
      status("عملیات کامل شد: " + label);
      say("همه " + completed.length + " مرحله با موفقیت انجام شد: " + completed.join("، ") + " 🌟");
      return true;
    } catch (error) {
      status("عملیات متوقف شد: " + label);
      say("عملیات در مرحله " + (completed.length + 1) + " متوقف شد. " +
        completed.length + " مرحله قبلی انجام شد؛ علت: " +
        String(error?.message || error || "خطای نامشخص").slice(0, 180), false);
      return false;
    } finally {
      eliWorkflowRunning = false;
    }
  }
  function speakLastSavedLocation() {
    const item = state.savedLocations[0];
    if (!item) { say("هنوز هیچ موقعیتی ذخیره نکرده‌ای."); return; }
    const date = new Date(item.savedAt);
    say("آخرین موقعیت ذخیره‌شده: " + item.label + ". عرض " + item.latitude.toFixed(6) +
      " و طول " + item.longitude.toFixed(6) + ". دقت ثبت حدود " + Math.round(item.accuracy) +
      " متر. برای دیدن آن روی نقشه بگو آخرین موقعیت ذخیره‌شده را باز کن.");
  }
  async function captureAndSaveLocation(label) {
    const position = await getEliGpsPosition({ maximumAge: 0, timeout: 25000 });
    const item = saveEliLocation(position, label);
    return { position, item };
  }
  async function locateOnMap(announce = true) {
    const ready = await openMapWorkspace();
    if (!ready) return;
    $("eliMapStatus").textContent = "در حال دریافت و اعتبارسنجی موقعیت GPS...";
    try {
      const position = await getEliGpsPosition({ enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
      const latitude = position.latitude, longitude = position.longitude;
      if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
      eliMapUserMarker = window.L.marker([latitude, longitude]).addTo(eliMap).bindPopup("موقعیت فعلی گوشی").openPopup();
      eliMap.setView([latitude, longitude], position.accuracy <= 30 ? 16 : 14);
      $("eliMapStatus").textContent = "موقعیت پیدا شد · " + window.ELIGPSNavigation.describePosition(position);
      if (announce) say("موقعیتت روی نقشه داخلی ELI نمایش داده شد. " + window.ELIGPSNavigation.describePosition(position));
    } catch (error) {
      $("eliMapStatus").textContent = error.message || "خطا در دریافت موقعیت.";
      if (announce) say(error.message || "خطا در دریافت موقعیت گوشی.", false);
    }
  }
  async function routeToDestination(destination, options = {}) {
    const showMap = options.showMap !== false;
    const preference = options.preference || "fastest";
    const place = String(destination || "").trim();
    if (!place) { say("مقصد را بگو یا در کادر مقصد بنویس."); $("eliMapDestination")?.focus(); return false; }
    if (!options.approved) {
      if (pendingAction) { say("ابتدا درخواست در انتظار تأیید یا لغو را تعیین تکلیف کن.", false); return false; }
      if (showMap) {
        const ready = await openMapWorkspace();
        if (!ready) return false;
      }
      try {
        const fix = await getEliGpsPosition({ enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
        if (fix.accuracy > 250) throw new Error("دقت GPS فعلاً حدود " + Math.round(fix.accuracy) + " متر است؛ برای جلوگیری از مسیر اشتباه، کمی بعد در فضای باز دوباره امتحان کن.");
        if (showMap && window.L) {
          if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
          eliMapUserMarker = window.L.marker([fix.latitude, fix.longitude]).addTo(eliMap).bindPopup("موقعیت فعلی گوشی");
          eliMap.setView([fix.latitude, fix.longitude], 14);
        }
      } catch (error) { say(error.message || "دریافت GPS برای مسیر ناموفق بود.", false); return false; }
      let resolveApproval;
      const approvalResult = new Promise(resolve => { resolveApproval = resolve; });
      pendingAction = {
        label: "ارسال مختصات مبدأ و مقصد «" + place + "» به سرویس‌های نقشه برای محاسبه مسیر",
        run: async () => {
          const result = await routeToDestination(place, Object.assign({}, options, { approved: true }));
          resolveApproval(result);
          return result;
        },
        cancel: () => resolveApproval(false)
      };
      updatePendingConfirmation();
      say("برای محاسبه مسیر، مختصات GPS مبدأ و نام مقصد به سرویس‌های نقشه Nominatim و OSRM ارسال می‌شود. هنوز چیزی ارسال نشده؛ اگر موافقی بگو «تأیید» و برای لغو بگو «لغو».");
      return approvalResult;
    }
    if (eliGpsLastPosition && !window.ELIGPSNavigation.isFresh(eliGpsLastPosition, 60000)) {
      try { await getEliGpsPosition({ enableHighAccuracy: true, timeout: 25000, maximumAge: 0 }); }
      catch (error) { say(error.message || "تازه‌سازی GPS ناموفق بود.", false); return false; }
    }
    if (!eliGpsLastPosition) {
      try { await getEliGpsPosition({ enableHighAccuracy: true, timeout: 25000, maximumAge: 0 }); }
      catch (error) { say(error.message || "دریافت GPS ناموفق بود.", false); return false; }
    }
    if (eliGpsLastPosition.accuracy > 250) {
      say("دقت GPS برای مسیریابی کافی نیست؛ مسیر ارسال نشد. در فضای باز دوباره تلاش کن.", false);
      return false;
    }
    if (!eliMapPosition) {
      if (showMap && $("eliMapStatus")) $("eliMapStatus").textContent = "ابتدا موقعیت فعلی را دریافت می‌کنم.";
      const gotPosition = await getEliGpsPosition({enableHighAccuracy:true,timeout:20000,maximumAge:10000})
        .then(position => {
          eliMapPosition = {lat:position.latitude,lon:position.longitude};
          if (showMap && window.L) {
            if (eliMapUserMarker) eliMap.removeLayer(eliMapUserMarker);
            eliMapUserMarker = window.L.marker([eliMapPosition.lat,eliMapPosition.lon]).addTo(eliMap).bindPopup("موقعیت فعلی گوشی");
            eliMap.setView([eliMapPosition.lat,eliMapPosition.lon], 14);
          }
          return true;
        }).catch(() => false);
      if (!gotPosition) { say("برای محاسبه مسیر، اجازه مکان‌یابی را فعال کن و دوباره تلاش کن.", false); return false; }
    }
    if (showMap) {
      $("eliMapStatus").textContent = "در حال پیدا کردن مقصد و محاسبه مسیرها...";
      $("eliMapDestination").value = place;
      clearMapRoutes();
    }
    try {
      const geo = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(place), { headers:{ "Accept":"application/json" } });
      if (!geo.ok) throw new Error("جستجوی مقصد در دسترس نیست.");
      const results = await geo.json();
      if (!results.length) throw new Error("مقصد پیدا نشد؛ نام یا شهر مقصد را دقیق‌تر بگو.");
      const dest = results[0], toLat = Number(dest.lat), toLon = Number(dest.lon);
      if (!Number.isFinite(toLat) || !Number.isFinite(toLon) || Math.abs(toLat) > 90 || Math.abs(toLon) > 180) {
        throw new Error("مختصات مقصد از سرویس نقشه معتبر نیست.");
      }
      const directTarget = { latitude: toLat, longitude: toLon };
      const directDistance = window.ELIGPSNavigation.distanceMeters(eliGpsLastPosition, directTarget);
      const directBearing = window.ELIGPSNavigation.bearingDegrees(eliGpsLastPosition, directTarget);
      const routeResp = await fetch("https://router.project-osrm.org/route/v1/driving/" + eliMapPosition.lon + "," + eliMapPosition.lat + ";" + toLon + "," + toLat + "?alternatives=3&overview=full&geometries=geojson&steps=true");
      if (!routeResp.ok) throw new Error("سرویس محاسبه مسیر پاسخ نداد.");
      const routeData = await routeResp.json();
      if (routeData.code !== "Ok" || !routeData.routes?.length) throw new Error("مسیر قابل محاسبه‌ای پیدا نشد.");
      const routes = routeData.routes.slice(0, 3);
      const shortest = routes.reduce((best, item) => item.distance < best.distance ? item : best, routes[0]);
      const fastest = routes.reduce((best, item) => item.duration < best.duration ? item : best, routes[0]);
      const selected = preference === "shortest" ? shortest : fastest;
      const other = preference === "shortest" ? fastest : shortest;
      eliGpsActiveRoute = {
        destination: place, preference,
        coordinates: selected.geometry && Array.isArray(selected.geometry.coordinates) ? selected.geometry.coordinates : []
      };
      eliGpsOffRouteCount = 0;
      eliGpsLastDeviationNoticeAt = 0;
      const km = (selected.distance / 1000).toFixed(1);
      const mins = Math.max(1, Math.round(selected.duration / 60));
      const otherKm = (other.distance / 1000).toFixed(1);
      const otherMins = Math.max(1, Math.round(other.duration / 60));
      const preferenceLabel = preference === "shortest" ? "کوتاه‌ترین" : "سریع‌ترین";
      const maneuverFa = step => {
        const type = step?.maneuver?.type || "";
        const mod = step?.maneuver?.modifier || "";
        const road = step?.name ? " به مسیر " + step.name : "";
        const words = {depart:"حرکت را شروع کن",arrive:"به مقصد می‌رسی",turn:mod.includes("left")?"به چپ بپیچ":mod.includes("right")?"به راست بپیچ":"تغییر جهت بده","new name":"وارد مسیر جدید شو",merge:"ادغام شو",fork:mod.includes("left")?"از شاخه چپ برو":"از شاخه راست برو","on ramp":"وارد رمپ شو","off ramp":"از خروجی خارج شو",continue:"مستقیم ادامه بده",roundabout:"وارد میدان شو و خروجی مشخص‌شده را بگیر",rotary:"وارد میدان شو و خروجی مشخص‌شده را بگیر","end of road":"در انتهای مسیر بپیچ"};
        const distance = Number(step?.distance || 0);
        const distanceText = distance >= 1000 ? " پس از " + (distance / 1000).toFixed(1) + " کیلومتر" : distance >= 30 ? " پس از حدود " + Math.round(distance) + " متر" : "";
        const exitText = step?.maneuver?.exit ? " و خروجی شماره " + step.maneuver.exit : "";
        return (words[type] || (mod.includes("left") ? "به چپ برو" : mod.includes("right") ? "به راست برو" : "ادامه بده")) + distanceText + exitText + road;
      };
      const instructions = (selected.legs || []).flatMap(leg => leg.steps || [])
        .filter(step => step?.maneuver?.type !== "depart" && step?.maneuver?.type !== "arrive")
        .slice(0, 5).map(maneuverFa);
      const spoken = "برای " + (dest.display_name || place) + "، " + preferenceLabel +
        " مسیر پیشنهادی حدود " + km + " کیلومتر و " + mins + " دقیقه است. " +
        (preference === "shortest" ? "سریع‌ترین گزینه حدود " + otherKm + " کیلومتر و " + otherMins + " دقیقه زمان دارد." : "کوتاه‌ترین گزینه حدود " + otherKm + " کیلومتر و " + otherMins + " دقیقه است.") +
        " فاصله مستقیم تقریبی " + (directDistance >= 1000 ? (directDistance / 1000).toFixed(1) + " کیلومتر" : Math.round(directDistance) + " متر") +
        " در جهت " + window.ELIGPSNavigation.compassDirection(directBearing) + "." +
        (eliGpsLastPosition.accuracy > 50 ? " هشدار: دقت GPS حدود " + Math.round(eliGpsLastPosition.accuracy) + " متر است." : "") +
        (instructions.length ? " راهنمای مسیر: " + instructions.join("؛ ") : "") +
        " این مسیر برای خودرو محاسبه شده؛ برآورد بر اساس داده سرویس مسیریابی است و ترافیک زنده را تضمین نمی‌کند." +
        " برای هشدار انحراف از مسیر، ردیابی موقعیت را در زمان بازبودن ELI روشن کن.";
      say(spoken);
      if (showMap) {
        const colors = ["#32c8ff","#f6b94a","#8c79ff"];
        const bounds = [];
        routes.forEach((item,index) => {
          const isSelected = item === selected;
          const layer = window.L.geoJSON(item.geometry, { style:{ color:colors[index], weight:isSelected?7:4, opacity:isSelected?1:0.62, dashArray:isSelected ? "" : "8 8" } }).addTo(eliMap);
          eliMapRouteLayers.push(layer); bounds.push(layer.getBounds());
          const card = document.createElement("button"); card.type="button"; card.className="eli-map-route-option";
          card.textContent = (isSelected ? "پیشنهاد " + preferenceLabel + " · " : "گزینه " + (index+1) + " · ") + (item.distance/1000).toFixed(1) + " کیلومتر · حدود " + Math.max(1,Math.round(item.duration/60)) + " دقیقه";
          card.addEventListener("click", () => eliMap.fitBounds(layer.getBounds(), {padding:[24,24]}));
          $("eliMapRoutes").appendChild(card);
        });
        if (eliMapUserMarker) bounds.push(eliMapUserMarker.getLatLng());
        if (bounds.length) {
          const all = window.L.latLngBounds([]);
          bounds.forEach(b => { if (b && b.isValid) all.extend(b); else if (b && b.lat !== undefined) all.extend(b); });
          if (all.isValid()) eliMap.fitBounds(all, {padding:[28,28]});
        }
        $("eliMapStatus").textContent = spoken;
      }
      return true;
    } catch (error) {
      $("eliMapStatus").textContent = error.message || "محاسبه مسیر ناموفق بود.";
      say(error.message || "محاسبه مسیر انجام نشد.", false);
      return false;
    }
  }
  function getCurrentLocation() { locateOnMap(true); }
  function stopListening() {
    const wasVoiceConversation = state.voiceConversationEnabled === true;
    if (nativeWakeActive) {
      const plugin = nativeWakePlugin();
      try { plugin?.stop(); } catch (_) {}
      nativeWakeActive = false;
      state.handsFreeEnabled = false;
      save();
    }
    listeningWanted = false;
    state.voiceConversationEnabled = false;
    if (wasVoiceConversation) save();
    recognitionRetryAttempt = 0;
    if (recognitionRetryTimer) { clearTimeout(recognitionRetryTimer); recognitionRetryTimer = null; }
    const old = recognition; recognition = null;
    if (old) { try { old.onend = null; old.stop(); } catch (_) {} }
    updateMic();
  }

  function shutdownELI() {
    pendingAction = null;
    updatePendingConfirmation();
    state.handsFreeEnabled = false;
    state.cameraAnalysisEnabled = false;
    save();
    stopListening();
    if (realtimeLiveActive || realtimeLiveConnecting) stopRealtimeLiveVoice();
    avatarListeningWanted = false;
    if (avatarRecognitionRetryTimer) { clearTimeout(avatarRecognitionRetryTimer); avatarRecognitionRetryTimer = null; }
    if (avatarRecognition) { try { avatarRecognition.stop(); } catch (_) {} avatarRecognition = null; }
    stopSpeaking();
    stopCamera();
    stopTracking();
    stopVoiceRecording(false);
    if (typeof stopEchoCamera === "function") stopEchoCamera();
    if (typeof stopEchoCamera === "function" && echoCameraStream) stopEchoCamera();
    setMessage("ELI خاموش شد. برای فعال‌سازی دوباره، برنامه را باز کن و میکروفون را فعال کن.");
    status("ELI خاموش است");
  }

  function cameraCanvasFrame(width = 320, height = 180) {
    const video = $("cameraVideo");
    if (!stream || !video?.videoWidth) return null;
    if (!trackingFrameCanvas) trackingFrameCanvas = document.createElement("canvas");
    trackingFrameCanvas.width = width; trackingFrameCanvas.height = height;
    const ctx = trackingFrameCanvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) gray[p] = (rgba[i] * 0.299 + rgba[i+1] * 0.587 + rgba[i+2] * 0.114) | 0;
    return { gray, width, height };
  }
  function trackingOverlay() { return $("visionTrackOverlay"); }
  function drawTrackingBox() {
    const canvas = trackingOverlay(), video = $("cameraVideo");
    if (!canvas || !video) return;
    const rect = video.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    if (!trackingBox) return;
    const sx = w / 320, sy = h / 180;
    ctx.strokeStyle = trackingActive ? "#38e5a1" : "#ffd166";
    ctx.lineWidth = Math.max(2, 2 * dpr);
    ctx.setLineDash(trackingActive ? [] : [7*dpr,4*dpr]);
    ctx.strokeRect(trackingBox.x*sx, trackingBox.y*sy, trackingBox.w*sx, trackingBox.h*sy);
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = (12*dpr)+"px sans-serif";
    ctx.fillText(trackingActive ? "ELI TRACK" : "TARGET", trackingBox.x*sx, Math.max(14*dpr, trackingBox.y*sy-5*dpr));
  }
  async function findTargetByVision(requested = "") {
    if (!stream) { say("برای پیدا کردن تارگت، ابتدا دوربین را روشن کن."); return; }
    if (analyzing || sending) { say("یک درخواست دیگر در حال اجراست؛ چند لحظه صبر کن."); return; }
    try {
      say(requested ? "سوژه «" + requested + "» را در تصویر پیدا می‌کنم." : "صحنه را می‌بینم و تارگت‌های قابل ردیابی را پیدا می‌کنم.");
      const image = await imageFromCamera(960, 0.72);
      const instruction = "در تصویر دوربین سوژه‌های فیزیکی قابل ردیابی را پیدا کن. " +
        (requested ? "سوژه مطابق این توصیف را پیدا کن: «" + requested + "». " : "تا ۶ سوژه متمایز را فهرست کن. ") +
        "برای هر سوژه کادر tight در مختصات نرمال‌شده تصویر بده؛ x,y گوشه بالا-چپ و w,h اندازه، همه بین صفر و یک. " +
        "فقط JSON معتبر بدون markdown با ساختار {\"targets\":[{\"label\":\"توصیف کوتاه فارسی\",\"x\":0.1,\"y\":0.1,\"w\":0.2,\"h\":0.2,\"confidence\":0.9}]}. " +
        "اگر سوژه نیست یا مختصات قابل اعتماد نیست targets آرایه خالی باشد. مختصات حدس زده نشود؛ هویت افراد استنباط نشود.";
      const answer = await postVision(instruction, getConversationContext(), [image]);
      const match = answer.match(/\{[\s\S]*\}/);
      if (!match) { say("مختصات تارگت از پاسخ بینایی قابل استخراج نبود؛ دوباره تلاش کن.", false); return; }
      const parsed = JSON.parse(match[0]);
      const targets = Array.isArray(parsed.targets) ? parsed.targets.filter(t =>
        Number.isFinite(Number(t.x)) && Number.isFinite(Number(t.y)) &&
        Number.isFinite(Number(t.w)) && Number.isFinite(Number(t.h)) &&
        Number(t.w)>0 && Number(t.h)>0 && Number(t.x)>=0 && Number(t.y)>=0 &&
        Number(t.x)+Number(t.w)<=1.01 && Number(t.y)+Number(t.h)<=1.01 &&
        Number(t.confidence ?? 0)>=0.45
      ).slice(0,6) : [];
      if (!targets.length) { pendingVisionTargets=[]; say(requested ? "این سوژه را با اطمینان کافی پیدا نکردم." : "تارگت قابل ردیابی با اطمینان کافی پیدا نکردم."); return; }
      pendingVisionTargets=targets;
      if (targets.length===1) {
        const t=targets[0];
        if (selectTrackingRegion({x:Number(t.x)*320,y:Number(t.y)*180},{x:(Number(t.x)+Number(t.w))*320,y:(Number(t.y)+Number(t.h))*180})) {
          pendingVisionTargets=[]; startTracking();
          say("تارگت «"+(t.label||requested||"سوژه")+"» پیدا شد؛ ردیابی شروع شد.");
        } else say("ساخت کادر ردیابی ناموفق بود.",false);
        return;
      }
      say("چند تارگت پیدا کردم: "+targets.map((t,i)=>(i+1)+"، "+(t.label||"سوژه")).join("؛ ")+". بگو کدام را دنبال کنم؛ مثلاً اولی یا نام سوژه.");
    } catch(error) { say("پیدا کردن تارگت ناموفق بود: "+String(error.message||error),false); }
  }
  function selectPendingVisionTarget(query) {
    if (!pendingVisionTargets.length) return false;
    const q=String(query||"").trim().toLowerCase();
    const indexes={"اولی":0,"اول":0,"یک":0,"۱":0,"1":0,"دومی":1,"دوم":1,"دو":1,"۲":1,"2":1,"سومی":2,"سوم":2,"سه":2,"۳":2,"3":2,"چهارمی":3,"چهار":3,"۴":3,"4":3,"پنجمی":4,"پنج":4,"۵":4,"5":4,"ششمی":5,"شش":5,"۶":5,"6":5};
    let index=Object.prototype.hasOwnProperty.call(indexes,q)?indexes[q]:pendingVisionTargets.findIndex(t=>String(t.label||"").toLowerCase().includes(q)||q.includes(String(t.label||"").toLowerCase()));
    if(index<0||index>=pendingVisionTargets.length)return false;
    const t=pendingVisionTargets[index];
    if(!selectTrackingRegion({x:Number(t.x)*320,y:Number(t.y)*180},{x:(Number(t.x)+Number(t.w))*320,y:(Number(t.y)+Number(t.h))*180})){say("انتخاب تارگت ناموفق بود.",false);return true;}
    pendingVisionTargets=[];startTracking();say("تارگت «"+(t.label||"انتخاب‌شده")+"» انتخاب شد و ردیابی شروع شد.");return true;
  }
  function enableTargetSelection() {
    if (!stream) { say("ابتدا دوربین را روشن کن."); return; }
    const canvas = trackingOverlay();
    if (!canvas) { say("لایه انتخاب سوژه در این نسخه موجود نیست.", false); return; }
    trackingMode = true; trackingActive = false; trackingBox = null; trackingTemplate = null;
    canvas.style.pointerEvents = "auto";
    canvas.style.cursor = "crosshair";
    say("روی تصویر، دور سوژه موردنظر یک کادر بکش؛ سپس بگو «دنبالش کن».");
  }
  function selectTrackingRegion(start, end) {
    const x = Math.max(0, Math.min(start.x, end.x)), y = Math.max(0, Math.min(start.y, end.y));
    const w = Math.min(320-x, Math.max(10, Math.abs(end.x-start.x)));
    const h = Math.min(180-y, Math.max(10, Math.abs(end.y-start.y)));
    trackingBox = {x,y,w,h};
    const frame = cameraCanvasFrame();
    if (!frame) return false;
    const patch = [];
    for (let py=Math.floor(y); py<Math.floor(y+h); py+=2) for(let px=Math.floor(x); px<Math.floor(x+w); px+=2) patch.push(frame.gray[py*320+px]);
    trackingTemplate = { values: patch, step:2, w:Math.max(1,Math.floor(w/2)), h:Math.max(1,Math.floor(h/2)) };
    trackingMode = false;
    trackingMissCount = 0;
    const canvas = trackingOverlay(); if(canvas){canvas.style.pointerEvents="none";canvas.style.cursor="default";}
    drawTrackingBox();
    return true;
  }
  function trackTargetFrame() {
    if (!trackingActive || !trackingTemplate || !trackingBox) return;
    const frame = cameraCanvasFrame();
    if (!frame) {
      trackingMissCount++;
      if (trackingMissCount >= TRACKING_MAX_CONSECUTIVE_MISSES) {
        stopTracking();
        say("ردیابی به‌دلیل قطع یا نامعتبرشدن تصویر متوقف شد؛ دوربین و سوژه را دوباره بررسی و انتخاب کن.", false);
      }
      return;
    }
    const t=trackingTemplate, box=trackingBox;
    const radiusX=Math.max(18,Math.round(box.w*.7)), radiusY=Math.max(18,Math.round(box.h*.7));
    const cx=box.x+box.w/2, cy=box.y+box.h/2;
    let best=Infinity, bestX=box.x, bestY=box.y;
    const stepX=Math.max(2,Math.floor(box.w/10)), stepY=Math.max(2,Math.floor(box.h/10));
    for(let y=Math.max(0,Math.floor(cy-radiusY)); y<=Math.min(180-box.h,Math.floor(cy+radiusY)); y+=4){
      for(let x=Math.max(0,Math.floor(cx-radiusX)); x<=Math.min(320-box.w,Math.floor(cx+radiusX)); x+=4){
        let diff=0,n=0,idx=0;
        for(let py=0;py<box.h;py+=2) for(let px=0;px<box.w;px+=2){
          const ref=t.values[idx++], cur=frame.gray[(y+py)*320+x+px];
          diff+=Math.abs(ref-cur); n++;
          if(diff/(n||1)>best) break;
        }
        const score=diff/Math.max(1,n);
        if(score<best){best=score;bestX=x;bestY=y;}
      }
    }
    if(best<62){trackingMissCount=0;trackingBox={x:bestX,y:bestY,w:box.w,h:box.h};drawTrackingBox();}
    else {
      trackingMissCount++;
      status("سوژه از دست رفت؛ تلاش امن "+trackingMissCount+" از "+TRACKING_MAX_CONSECUTIVE_MISSES);
      if(trackingMissCount>=TRACKING_MAX_CONSECUTIVE_MISSES){
        stopTracking();
        say("سوژه برای چند فریم پیاپی پیدا نشد؛ برای جلوگیری از دنبال‌کردن اشتباه، ردیابی متوقف شد. دوباره سوژه را انتخاب کن.",false);
      }
    }
  }
  function startTracking() {
    if (!trackingTemplate || !trackingBox) { enableTargetSelection(); return; }
    trackingActive = true; trackingMode = false; trackingMissCount = 0;
    if(trackingTimer) clearInterval(trackingTimer);
    trackingTimer=setInterval(trackTargetFrame,300);
    drawTrackingBox();
    say("ردیابی تصویری شروع شد. برای توقف بگو «ردیابی رو متوقف کن».");
  }
  function stopTracking() {
    trackingActive=false; trackingMode=false; trackingMissCount=0;
    if(trackingTimer) clearInterval(trackingTimer);
    trackingTimer=null; trackingTemplate=null; trackingBox=null;
    const canvas=trackingOverlay();
    if(canvas){canvas.style.pointerEvents="none";canvas.style.cursor="default";const ctx=canvas.getContext("2d");ctx?.clearRect(0,0,canvas.width,canvas.height);}
  }
  function enhanceCanvas(source, night = false) {
    const canvas=document.createElement("canvas");
    canvas.width=source.width; canvas.height=source.height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(source,0,0);
    const image=ctx.getImageData(0,0,canvas.width,canvas.height), data=image.data;
    const contrast=night?1.32:1.18, brightness=night?1.32:1.04;
    const factor=(259*(contrast*255+255))/(255*(259-contrast*255));
    for(let i=0;i<data.length;i+=4){
      for(let c=0;c<3;c++) data[i+c]=Math.max(0,Math.min(255,factor*(data[i+c]*brightness-128)+128));
    }
    ctx.putImageData(image,0,0);
    return canvas;
  }
  function downloadCanvas(canvas, filename) {
    canvas.toBlob(blob=>{
      if(!blob){say("ساخت فایل تصویر ناموفق بود.",false);return;}
      const url=URL.createObjectURL(blob), a=document.createElement("a");
      a.href=url; a.download=filename; a.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
    },"image/jpeg",.92);
  }
  async function startVoiceRecording() {
    if(mediaRecorder && mediaRecorder.state==="recording"){say("ضبط صدا از قبل فعال است.");return;}
    if(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==="undefined"){say("ضبط صدا در این مرورگر پشتیبانی نمی‌شود.",false);return;}
    try{
      recordingStream=await navigator.mediaDevices.getUserMedia({audio:true});
      recordedChunks=[];
      const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(type=>MediaRecorder.isTypeSupported?.(type));
      mediaRecorder=new MediaRecorder(recordingStream,mime?{mimeType:mime}:undefined);
      mediaRecorder.ondataavailable=e=>{if(e.data?.size)recordedChunks.push(e.data);};
      mediaRecorder.onstop=()=>{
        const blob=new Blob(recordedChunks,{type:mediaRecorder?.mimeType||"audio/webm"});
        const url=URL.createObjectURL(blob),a=document.createElement("a");
        a.href=url;a.download="eli-voice-"+new Date().toISOString().replace(/[:.]/g,"-")+".webm";a.click();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
        if(recordingStream)recordingStream.getTracks().forEach(t=>t.stop());
        recordingStream=null;mediaRecorder=null;recordedChunks=[];
        say("ضبط صدا ذخیره شد.");
      };
      mediaRecorder.start(250);
      say("ضبط صدا شروع شد. برای پایان، دکمه توقف ضبط را بزن.");
      const stop=$("voiceRecordStop"); if(stop)stop.hidden=false;
    }catch(error){if(recordingStream)recordingStream.getTracks().forEach(t=>t.stop());recordingStream=null;say("ضبط صدا شروع نشد: "+error.message,false);}
  }
  function stopVoiceRecording(saveFile=true) {
    if(mediaRecorder && mediaRecorder.state==="recording"){
      if(saveFile) mediaRecorder.stop();
      else {try{mediaRecorder.onstop=null;mediaRecorder.stop();}catch(_){} if(recordingStream)recordingStream.getTracks().forEach(t=>t.stop());recordingStream=null;mediaRecorder=null;recordedChunks=[];}
    }
    const stop=$("voiceRecordStop");if(stop)stop.hidden=true;
  }
  async function refreshCameraDevices(announce = true) {
    if (!navigator.mediaDevices?.enumerateDevices) {
      if (announce) say("فهرست دوربین‌های این دستگاه در این مرورگر در دسترس نیست.", false);
      return [];
    }
    try {
      availableCameraDevices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput");
      const select = $("cameraDeviceSelect");
      if (select) {
        const previous = selectedCameraDeviceId || select.value;
        select.innerHTML = "";
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "دوربین پیش‌فرض گوشی";
        select.appendChild(placeholder);
        availableCameraDevices.forEach((device, index) => {
          const option = document.createElement("option");
          option.value = device.deviceId;
          option.textContent = device.label || ("دوربین " + (index + 1));
          select.appendChild(option);
        });
        select.value = availableCameraDevices.some(device => device.deviceId === previous) ? previous : "";
      }
      if (announce) say(availableCameraDevices.length
        ? "تعداد " + availableCameraDevices.length + " دوربین در دسترس این دستگاه پیدا شد. برای اتصال، شماره دوربین را بگو یا از فهرست لمسی انتخاب کن."
        : "هیچ دوربین قابل دسترسی پیدا نشد.", availableCameraDevices.length > 0);
      return availableCameraDevices;
    } catch (error) {
      if (announce) say("خواندن فهرست دوربین‌ها ناموفق بود: " + error.message, false);
      return [];
    }
  }
  function requestCameraDevice(index) {
    const number = Number(String(index).replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))));
    const device = availableCameraDevices[number - 1];
    if (!device) {
      say("این شماره دوربین در فهرست فعلی وجود ندارد. اول بگو «الی فهرست دوربین‌ها را پیدا کن».", false);
      return;
    }
    pendingAction = {
      label: "اتصال به " + (device.label || ("دوربین " + number)),
      run: async () => {
        selectedCameraDeviceId = device.deviceId;
        await startCamera();
      }
    };
    updatePendingConfirmation();
    say("برای اتصال الی به " + (device.label || ("دوربین " + number)) + " تأیید می‌کنی؟ بگو تأیید یا لغو، یا دکمه را لمس کن.");
  }
  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { say("مرورگر این دستگاه از دوربین پشتیبانی نمی‌کند."); return; }
    try {
      state.cameraAnalysisEnabled = false;
      save();
      stopCamera();
      const videoConstraints = selectedCameraDeviceId ? { deviceId: { exact: selectedCameraDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } : { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } };
      stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      $("cameraVideo").srcObject = stream;
      await $("cameraVideo").play().catch(() => {});
      const activeCameraId = stream.getVideoTracks?.()[0]?.getSettings?.().deviceId;
      if (activeCameraId) selectedCameraDeviceId = activeCameraId;
      $("cameraVideo").style.opacity = "1";
      $("cameraVideo").style.filter = nightVisionEnabled ? "brightness(1.7) contrast(1.25) saturate(1.1)" : "";
      $("cameraPlaceholder").style.opacity = ".0";
      drawTrackingBox();
      await refreshCameraDevices(false);
      window.ELICapabilities?.setState("camera.live", "ready", { available: true, selectedDevice: selectedCameraDeviceId || "default" });
      say("دوربین فعال شد؛ تحلیل خودکار خاموش است. هر وقت گفتی «تحلیل کن»، تصویر را بررسی می‌کنم.");
    } catch (error) { window.ELICapabilities?.setState("camera.live", "error", { error: error.message }); say("دسترسی دوربین داده نشد: " + error.message, false); }
  }
  function stopCamera() {
    state.cameraAnalysisEnabled = false; save();
    stopVisionLoop();
    stopTracking();
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    window.ELICapabilities?.setState("camera.live", "paused", { available: true });
    if ($("cameraVideo")) $("cameraVideo").srcObject = null;
    if ($("cameraVideo")) { $("cameraVideo").style.opacity = "0"; $("cameraVideo").style.filter = ""; }
    if ($("cameraPlaceholder")) $("cameraPlaceholder").style.opacity = "1";
    if ($("analysisToggle")) $("analysisToggle").checked = false;
  }
  function setCameraDigitalZoom(value) {
    const next=Math.max(1,Math.min(4,Number(value)||1));
    cameraDigitalZoom=next;
    const video=$("cameraVideo");
    if(video) video.style.transform=next>1 ? "scale("+next+")" : "";
    say("بزرگ‌نمایی دیجیتال روی "+next.toFixed(1)+" برابر تنظیم شد. این زوم نرم‌افزاری است و جزئیات واقعی تازه‌ای به تصویر اضافه نمی‌کند.");
  }
  async function takePhoto() {
    if (!stream) { say("ابتدا دوربین را روشن کن."); return; }
    try {
      const video=$("cameraVideo");
      const canvas=document.createElement("canvas");
      const sourceWidth=video.videoWidth||1280, sourceHeight=video.videoHeight||720;
      canvas.width=sourceWidth; canvas.height=sourceHeight;
      const ctx=canvas.getContext("2d",{alpha:false});
      if(nightVisionEnabled) ctx.filter="brightness(1.7) contrast(1.25) saturate(1.1)";
      const cropWidth=sourceWidth/cameraDigitalZoom, cropHeight=sourceHeight/cameraDigitalZoom;
      ctx.drawImage(video,(sourceWidth-cropWidth)/2,(sourceHeight-cropHeight)/2,cropWidth,cropHeight,0,0,canvas.width,canvas.height);
      ctx.filter="none";
      lastPhotoCanvas=canvas;
      downloadCanvas(canvas,"eli-photo-"+new Date().toISOString().replace(/[:.]/g,"-")+".jpg");
      say("عکس با وضوح اصلی دوربین ثبت شد.");
    } catch (error) { say("ثبت تصویر ناموفق بود: " + error.message, false); }
  }
  async function analyzeFrame(manual = false, task = "general") {
    if ((!manual && !state.cameraAnalysisEnabled) || !stream || analyzing || sending) return;
    const epoch = visionEpoch;
    analyzing = true;
    $("analysisStatus").textContent = task === "motion" ? "ثبت توالی حرکت..." : "در حال تحلیل...";
    try {
      const taskPrompts = {
        general: "فریم فعلی دوربین را بررسی کن. محیط، اشیای قابل مشاهده و خطرهای آشکار را کوتاه و دقیق گزارش بده. چیزی خارج از تصویر را قطعی اعلام نکن.",
        motion: "این تصاویر به ترتیب زمانی و با فاصله تقریبی ۰٫۸ ثانیه ثبت شده‌اند. تغییر مکان اشیا و حرکت قابل مشاهده را مقایسه کن. سپس فقط یک تخمین احتمالی از حرکت ۵ ثانیه آینده بده؛ جهت یا برخورد را قطعی نگو. اگر داده کافی نیست صریحاً بگو. افراد را شناسایی یا ویژگی حساس آنان را حدس نزن.",
        lips: "وظیفه: تحلیل لب‌خوانی آزمایشی از همین توالی فریم‌های زمانی است، نه حدس از یک عکس ثابت. فقط در صورت آگاهی و رضایت فرد مقابل ادامه بده. ابتدا بررسی کن دهان در تمام فریم‌ها واضح، رو به دوربین، بدون پوشیدگی و دارای وضوح کافی هست یا نه. حرکت لب‌ها را بین فریم‌ها مقایسه کن؛ شکل لب و زمان‌بندی را مبنا قرار بده و از زمینه فقط به‌عنوان قرینه فرعی استفاده کن. زبان گفتار را فقط اگر شواهد دیداری اجازه می‌دهد مشخص کن؛ برای فارسی، واژه‌های محتمل را جداگانه همراه درجه اطمینان بالا/متوسط/پایین بنویس. اگر چند واژه از نظر شکل لب قابل تفکیک نیستند، گزینه‌ها را با علامت نامطمئن بیاور و متن کامل نساز. اگر فریم‌ها کافی نیستند، صریحاً بگو «قابل تشخیص نیست». هیچ کلمه‌ای را برای کامل‌کردن جمله اختراع نکن. این روش صدا را بازیابی نمی‌کند و دقت گفتار را تضمین نمی‌کند. هویت یا ویژگی شخصی فرد را استنباط نکن.",
        safety: "صحنه را فقط برای ایمنی مسیر بررسی کن: موانع آشکار، سطح لغزنده یا ناپایدار، لبه‌ها، پله‌ها، نرده‌ها، مسیرهای عمومی و دسترسی‌های مجاز. مسیر امن‌تر و قابل دسترس را پیشنهاد بده. برای بالا رفتن از نمای ساختمان، ورود غیرمجاز، عبور از نرده یا صعود خطرناک راهنمایی نده. بخش خارج از دید را قابل ارزیابی اعلام نکن. پاسخ را فقط در قالب JSON معتبر و بدون markdown بده: {\"summary\":\"خلاصه فارسی کوتاه\",\"observations\":[{\"label\":\"شرح کوتاه چیزی که واقعاً در تصویر دیده می‌شود\",\"kind\":\"obstacle|hazard|entrance|exit|landmark\",\"confidence\":\"low|medium|high\"}]}. حداکثر ۶ مشاهده؛ فقط موارد واضح و قابل مشاهده را ثبت کن؛ اگر موردی نیست آرایه خالی بده. هیچ جهت جغرافیایی حدس نزن. افراد، هویت یا نیت آنان را ثبت نکن. این داده‌ها فقط پیش‌نویس‌اند و بدون تأیید کاربر ذخیره نمی‌شوند.",
        repair: "تو مربی تشخیص و تعمیر کارگاهی هستی. از فریم‌ها فقط قطعه‌ها و نشانه‌های قابل مشاهده مثل سوختگی ظاهری، شکستگی، خوردگی، جداشدگی یا برچسب را توصیف کن؛ از روی ظاهر به‌تنهایی خرابی الکتریکی داخلی را قطعی اعلام نکن. اگر تصویر واضح نیست یا چند قطعه شبیه‌اند، درخواست نمای نزدیک، عکس پشت قطعه، شماره مدل و اندازه‌گیری مناسب کن. پاسخ را با بخش‌های «آنچه می‌بینم»، «احتمال و میزان اطمینان»، «چه اطلاعاتی کم است»، «بررسی کم‌خطر بعدی» تنظیم کن. قبل از هر تعمیر، منبع تغذیه را فقط در صورتی که ایمن و قابل دسترس است قطع کن؛ مدار برق‌دار را لمس نکن. برای برق شهر، باتری لیتیومی متورم، خازن ولتاژ بالا، سوخت/گاز، ترمز یا فرمان خودرو، تجهیزات پزشکی و سازه‌های باربر دستور عملی خطرناک نده و تعمیرکار مجاز را توصیه کن. هیچ‌گاه حفاظت یا فیوز را دور نزن، اتصال کوتاه عمدی ایجاد نکن و قطعه را بدون اندازه‌گیری محکوم نکن. فقط یک گام بررسی کم‌خطر پیشنهاد بده و نتیجه را بپرس.",
        sparring: "این فقط مربی تمرین رزمیِ کنترل‌شده و ایمن است، نه راهنمای درگیری واقعی. از توالی زمانی، الگوی کلی حرکت و فاصله فرد مقابل را فقط در حد شواهد تصویری توصیف کن؛ درباره هویت، نیت، سلاح پنهان یا آینده با قطعیت ادعا نکن. فقط توصیه‌های دفاعی و کم‌خطر بده: حفظ فاصله، نگه‌داشتن دست‌ها در وضعیت محافظتی بدون حمله، جابه‌جایی به فضای باز، توقف تمرین، استفاده از محافظ و درخواست مربی انسانی. هیچ روش ضربه‌زدن، آسیب‌زدن، خلع‌سلاح، زمین‌زدن یا غلبه بر فرد آموزش نده. اگر نشانه خطر واقعی، سلاح، خشونت خارج از تمرین یا از دست‌رفتن کنترل دیده می‌شود، تمرین را متوقف کن و توصیه کن فاصله بگیرد، فرار کند و از خدمات اضطراری/مربی مسئول کمک بگیرد. فقط همان بخشی را تحلیل کن که در فریم‌ها دیده می‌شود و میزان اطمینان را بیان کن."
      };
      const multi = task === "motion" || task === "lips" || task === "safety" || task === "sparring" || task === "repair";
      // Lip-reading uses the sharpest, densest sequence supported by the current Worker (6 frames).
      const images = multi
        ? task === "lips"
          ? await captureVisionSequence(6, 220, 960, 0.76)
          : await captureVisionSequence(6, task === "sparring" ? 500 : 800)
        : null;
      const prompt = taskPrompts[task] + " مشاهده قبلی: " + (lastObservation || "ندارد") + ". پاسخ کوتاه، فارسی و همراه با میزان اطمینان باشد.";
      const answer = await postVision(prompt, getConversationContext(), images);
      if (epoch !== visionEpoch || (!manual && !state.cameraAnalysisEnabled)) return;
      let displayAnswer = answer;
      if (task === "safety" && answer.trim() !== "[NO_CHANGE]") {
        try {
          const cleaned = answer.trim().replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"");
          const parsed = JSON.parse(cleaned);
          const allowedKinds = new Set(["obstacle","hazard","entrance","exit","landmark"]);
          pendingCameraMapObservations = Array.isArray(parsed.observations) ? parsed.observations.slice(0,6).map(item => ({
            label:String(item?.label||"").trim().slice(0,140),
            kind:allowedKinds.has(item?.kind)?item.kind:"landmark",
            confidence:["low","medium","high"].includes(item?.confidence)?item.confidence:"low",
            direction:"center"
          })).filter(item=>item.label) : [];
          displayAnswer = String(parsed.summary||"بررسی تصویری تمام شد؛ موارد قابل ثبت را می‌توانی جداگانه تأیید کنی.");
          if(pendingCameraMapObservations.length) displayAnswer += " پیش‌نویس "+pendingCameraMapObservations.length+" مشاهده برای نقشه آماده است؛ برای ذخیره بگو «ثبت یافته‌های دوربین در نقشه».";
        } catch(_) {
          pendingCameraMapObservations = [];
          displayAnswer = "تحلیل ایمنی دریافت شد، اما قالب داده ساختاریافته معتبر نبود؛ هیچ نقطه‌ای در نقشه ذخیره نشد. نتیجه خام: "+answer.slice(0,600);
        }
      }
      if (displayAnswer.trim() !== "[NO_CHANGE]") {
        lastObservation = displayAnswer.slice(0, 700);
        addMessage("assistant", displayAnswer);
        say(displayAnswer, true, false);
      }
      $("analysisStatus").textContent = manual ? "تحلیل یک‌باره تمام شد" : "تحلیل زنده فعال";
      if (manual && answer.trim() === "[NO_CHANGE]") say("در تصاویر ثبت‌شده مورد تازه و قابل اتکایی پیدا نکردم.");
    } catch (error) {
      if (epoch !== visionEpoch) return;
      $("analysisStatus").textContent = "خطا در تحلیل";
      status("خطا در بینایی");
      say("تحلیل دوربین ناموفق بود: " + String(error.message || error), false);
    } finally { analyzing = false; }
  }
  function startVisionLoop() {
    const requestedTask = visionTask;
    stopVisionLoop();
    visionTask = requestedTask;
    if (!state.cameraAnalysisEnabled) { $("analysisToggle").checked = false; return; }
    if (!stream) { $("analysisToggle").checked = false; state.cameraAnalysisEnabled = false; save(); say("برای تحلیل زنده ابتدا دوربین را روشن کن."); return; }
    $("analysisToggle").checked = true;
    $("analysisStatus").textContent = visionTask === "sparring" ? "مربی تمرین فعال · تحلیل دفاعی" : "در انتظار اولین فریم";
    analyzeFrame(false, visionTask);
    const interval = Math.max(6000, Number($("analysisInterval").value) || 8000);
    visionTimer = setInterval(() => analyzeFrame(false, visionTask), interval);
  }
  async function startSparringCoach() {
    if (!stream) {
      $("cameraWorkspace")?.scrollIntoView({ behavior: "smooth", block: "center" });
      say("برای مربی تمرین، ابتدا با لمس دکمه روشن‌کردن دوربین، دوربین را فعال کن؛ بعد بگو الگوی حرکتی را تحلیل کن.");
      return false;
    }
    visionTask = "sparring";
    state.cameraAnalysisEnabled = true;
    save();
    if ($("analysisToggle")) $("analysisToggle").checked = true;
    $("analysisStatus").textContent = "مربی تمرین فعال · تحلیل دفاعی";
    startVisionLoop();
    say("مربی تمرین فعال شد. فقط نکات دفاعی و ایمنی می‌گویم؛ این تحلیل جای مربی حضوری یا ارزیابی خطر واقعی را نمی‌گیرد.");
    return true;
  }
  function stopVisionLoop() {
    visionEpoch++;
    visionTask = "general";
    if (visionTimer) clearInterval(visionTimer);
    visionTimer = null;
    if ($("analysisToggle")) $("analysisToggle").checked = false;
    if ($("analysisStatus")) $("analysisStatus").textContent = "تحلیل خاموش · فقط با فرمان دستی";
  }

  $("sendButton").addEventListener("click", () => ask($("commandInput").value));
  $("commandInput").addEventListener("keydown", event => { if (event.key === "Enter") ask($("commandInput").value); });
  $("voiceButton").addEventListener("click", async () => {
    const panel = $("realtimeVoicePanel");
    const isOpen = panel && !panel.classList.contains("hidden");
    if (isOpen) {
      await endRealtimeVoice();
      return;
    }
    openRealtimeVoicePanel();
    if (!realtimeLiveActive && !realtimeLiveConnecting) await toggleRealtimeVoice();
    syncRealtimeVoiceUI();
  });
  $("realtimeVoiceOrb")?.addEventListener("click", toggleRealtimeVoice);
  $("realtimeVoiceAction")?.addEventListener("click", toggleRealtimeVoice);
  $("realtimeVoiceClose")?.addEventListener("click", endRealtimeVoice);
  const persianVoiceModelButton = $("installPersianVoiceModel");
  if (persianVoiceModelButton) {
    persianVoiceModelButton.addEventListener("click", async () => {
      const plugin = nativeWakePlugin();
      const modelStatus = $("persianVoiceModelStatus");
      if (!plugin || typeof plugin.installPersianModel !== "function") {
        if (modelStatus) modelStatus.textContent = "نصب موتور آفلاین فقط در نسخه اندروید ELI ممکن است.";
        return;
      }
      persianVoiceModelButton.disabled = true;
      if (modelStatus) modelStatus.textContent = "در حال دریافت مدل فارسی؛ لطفاً اتصال اینترنت را حفظ کن...";
      try {
        if (typeof plugin.addListener === "function") {
          await plugin.addListener("persianModelProgress", event => {
            if (modelStatus && Number.isFinite(Number(event?.percent))) {
              modelStatus.textContent = "دریافت مدل فارسی: " + Math.max(0, Math.min(100, Number(event.percent))) + "٪";
            }
          });
        }
        const result = await plugin.installPersianModel();
        if (modelStatus) modelStatus.textContent = result?.message || "نصب مدل فارسی انجام شد.";
      } catch (error) {
        if (modelStatus) modelStatus.textContent = "نصب مدل انجام نشد: " + (error?.message || "خطای دریافت");
      } finally {
        persianVoiceModelButton.disabled = false;
      }
    });
  }
  const handsFreeControl = $("handsFreeEnabled");
  if (handsFreeControl) {
    handsFreeControl.checked = Boolean(state.handsFreeEnabled);
    handsFreeControl.addEventListener("change", async () => {
      if (handsFreeControl.checked) {
        state.handsFreeEnabled = true; save();
        listeningWanted = true;
        const started = await startNativeHandsFree();
        if (!started) {
          if (nativeWakePlugin()) {
            state.handsFreeEnabled = false; listeningWanted = false;
            handsFreeControl.checked = false; save(); updateMic();
            say("فعال‌سازی شنود پس‌زمینه ناموفق بود؛ مجوز میکروفون و اعلان را بررسی کن.", false);
          } else {
            startRecognition();
            status("شنود فعال است؛ در نسخه وب فقط هنگام بازبودن صفحه کار می‌کند.");
          }
        }
      } else {
        await stopNativeHandsFree();
      }
    });
  }
  $("locationButton").addEventListener("click", () => getCurrentLocation());
  $("mapWorkspaceBack")?.addEventListener("click", closeMapWorkspace);
  $("mapLocateButton")?.addEventListener("click", () => locateOnMap(true));
  $("mapRouteButton")?.addEventListener("click", () => routeToDestination($("eliMapDestination")?.value || ""));
  $("eliMapDestination")?.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); $("mapRouteButton")?.click(); } });
  $("openEliMap")?.addEventListener("click", () => { showPanel(false); openMapWorkspace(); });
  $("avatarMaskButton")?.addEventListener("click", () => setMaskMode(true));
  $("avatarFloatButton")?.addEventListener("click", () => setAvatarFloating(true));
  $("avatarExpandButton")?.addEventListener("click", () => setAvatarFloating(false));
  $("stopSpeaking").addEventListener("click", stopSpeaking);
  $("settingsButton").addEventListener("click", () => { $("apiUrl").value = state.apiUrl; showPanel(true); });
  document.querySelectorAll("[data-eli-theme]").forEach(button => button.addEventListener("click", () => setEliTheme(button.dataset.eliTheme)));
  setEliTheme(state.theme || "blue", false);
  $("openAvatar")?.addEventListener("click", openAvatar);
  $("avatarChatSend")?.addEventListener("click", () => { const field = $("avatarChatInput"); const value = field?.value || ""; if (field) field.value = ""; ask(value, "avatar"); });
  $("avatarVoiceButton")?.addEventListener("click", startAvatarVoice);
  $("avatarChatInput")?.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); $("avatarChatSend")?.click(); } });
  $("avatarChatClear")?.addEventListener("click", () => { state.avatarMessages = []; save(); renderAvatarConversation(); if ($("avatarChatStatus")) $("avatarChatStatus").textContent = "گفتگوی هولوگرام پاک شد."; });
  $("closeAvatar")?.addEventListener("click", () => { if (avatarRecognition) { const current = avatarRecognition; avatarRecognition = null; try { current.onend = null; current.stop(); } catch (_) {} } closeAvatar(); });
  renderAvatarConversation();
  $("avatarVisionButton")?.addEventListener("click", startAvatarVision);
  $("avatarMuteButton")?.addEventListener("click", stopSpeaking);
  // Natural eye tracking: the pupils follow touch/mouse movement within the hologram.
  const avatarScene = $("eliAvatarScene");
  avatarScene?.addEventListener("pointermove", event => {
    const rect = avatarScene.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - .5) * 2));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - .5) * 2));
    avatarScene.style.setProperty("--gaze-x", (x * 5).toFixed(1) + "px");
    avatarScene.style.setProperty("--gaze-y", (y * 3).toFixed(1) + "px");
    avatarScene.style.setProperty("--head-turn", (x * 4).toFixed(1) + "deg");
  });
  avatarScene?.addEventListener("pointerleave", () => {
    avatarScene.style.setProperty("--gaze-x", "0px");
    avatarScene.style.setProperty("--gaze-y", "0px");
    avatarScene.style.setProperty("--head-turn", "0deg");
  });
  function openToolWorkspace(id) {
    const shell=document.querySelector(".app-shell");
    const workspaces=["cameraWorkspace","echoWorkspace","scannerWorkspace"];
    if(!shell||!workspaces.every(key=>$(key)))return;
    workspaces.forEach(key=>$(key).classList.toggle("hidden",key!==id));
    shell.classList.add("workspace-open");
    showPanel(false);
    window.scrollTo(0,0);
  }
  function returnToToolSettings() {
    stopEchoCamera();
    document.querySelector(".app-shell")?.classList.remove("workspace-open");
    ["echoWorkspace","scannerWorkspace"].forEach(key=>$(key)?.classList.add("hidden"));
    $("cameraWorkspace")?.classList.remove("hidden");
    $("apiUrl").value=state.apiUrl;
    showPanel(true);
  }
  
  $("openScannerWorkspace")?.addEventListener("click",()=>openToolWorkspace("scannerWorkspace"));
  $("openEchoWorkspace")?.addEventListener("click",()=>openToolWorkspace("echoWorkspace"));
  $("echoWorkspaceBack")?.addEventListener("click",returnToToolSettings);
  $("scannerWorkspaceBack")?.addEventListener("click",returnToToolSettings);

  // ELI Remote Vision: invite management UI. A generated link is an invitation only;
  // browser screen capture requires an explicit user gesture and native browser consent.
  if (!Array.isArray(state.remoteInvites)) state.remoteInvites = [];
  let remotePreviewStream = null;
  function renderRemoteInvites() {
    const list = $("remoteInviteList"), count = $("remoteCount");
    if (!list) return;
    if (count) count.textContent = state.remoteInvites.length + " دعوت";
    if (!state.remoteInvites.length) {
      list.innerHTML = '<div class="remote-empty">هنوز لینکی ساخته نشده است.</div>';
      return;
    }
    list.innerHTML = state.remoteInvites.map((item, index) => {
      const safeName = String(item.name || ("دستگاه " + (index + 1))).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
      return '<article class="remote-invite-item"><div><b>' + safeName + '</b><small>شناسه ' + String(index + 1).padStart(3,"0") + ' · لینک دعوت</small></div><div class="remote-invite-actions"><button type="button" data-copy-remote="' + item.token + '">کپی لینک</button><button type="button" data-delete-remote="' + item.token + '">حذف</button></div></article>';
    }).join("");
  }
  $("openRemoteManager")?.addEventListener("click", () => {
    $("remoteManager")?.classList.toggle("hidden");
    renderRemoteInvites();
  });
  $("createRemoteInvite")?.addEventListener("click", async () => {
    const name = $("remoteDeviceName")?.value.trim() || ("دستگاه " + (state.remoteInvites.length + 1));
    const token = (window.crypto?.randomUUID?.() || ("eli-" + Date.now().toString(36) + Math.random().toString(36).slice(2,10))).replace(/[^a-zA-Z0-9-]/g,"");
    const inviteUrl = new URL("./remote.html", location.href);
    inviteUrl.searchParams.set("invite", token);
    state.remoteInvites.push({name, token, createdAt: new Date().toISOString()});
    save();
    renderRemoteInvites();
    $("remoteDeviceName").value = "";
    try {
      await navigator.clipboard.writeText(inviteUrl.href);
      $("remoteViewerStatus").textContent = "لینک ساخته و کپی شد؛ برای ارسال آماده است.";
    } catch (_) {
      $("remoteViewerStatus").textContent = "لینک ساخته شد؛ از فهرست روی «کپی لینک» بزن.";
    }
  });
  $("remoteInviteList")?.addEventListener("click", async event => {
    const copyButton = event.target.closest("[data-copy-remote]");
    const deleteButton = event.target.closest("[data-delete-remote]");
    if (copyButton) {
      const item = state.remoteInvites.find(x => x.token === copyButton.dataset.copyRemote);
      if (!item) return;
      const link = new URL("./remote.html", location.href);
      link.searchParams.set("invite", item.token);
      try { await navigator.clipboard.writeText(link.href); $("remoteViewerStatus").textContent = "لینک کپی شد."; }
      catch (_) { window.prompt("لینک دعوت را کپی کن:", link.href); }
    }
    if (deleteButton) {
      state.remoteInvites = state.remoteInvites.filter(x => x.token !== deleteButton.dataset.deleteRemote);
      save(); renderRemoteInvites();
    }
  });
  $("startRemotePreview")?.addEventListener("click", async () => {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("این مرورگر اشتراک‌گذاری صفحه را پشتیبانی نمی‌کند.");
      remotePreviewStream = await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      $("remoteLocalPreview").srcObject = remotePreviewStream;
      $("stopRemotePreview").disabled = false;
      $("remoteViewerStatus").textContent = "پیش‌نمایش محلی فعال است؛ تصویر هنوز به دستگاه دیگری ارسال نمی‌شود.";
      remotePreviewStream.getVideoTracks()[0]?.addEventListener("ended", () => $("stopRemotePreview")?.click());
    } catch (error) {
      $("remoteViewerStatus").textContent = "اشتراک‌گذاری آغاز نشد: " + error.message;
    }
  });
  $("stopRemotePreview")?.addEventListener("click", () => {
    if (remotePreviewStream) remotePreviewStream.getTracks().forEach(track => track.stop());
    remotePreviewStream = null;
    const video = $("remoteLocalPreview");
    if (video) video.srcObject = null;
    $("stopRemotePreview").disabled = true;
    $("remoteViewerStatus").textContent = "پیش‌نمایش متوقف شد.";
  });
  $("remoteManager")?.addEventListener("remote-preview-request", async () => {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("این مرورگر اشتراک‌گذاری صفحه را پشتیبانی نمی‌کند.");
      remotePreviewStream = await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      $("remoteLocalPreview").srcObject = remotePreviewStream;
      $("stopRemotePreview").disabled = false;
      $("remoteViewerStatus").textContent = "پیش‌نمایش محلی فعال است؛ هنوز به دستگاه دیگری ارسال نمی‌شود.";
      remotePreviewStream.getVideoTracks()[0]?.addEventListener("ended", () => $("stopRemotePreview")?.click());
    } catch (error) {
      $("remoteViewerStatus").textContent = "اشتراک‌گذاری آغاز نشد: " + error.message;
    }
  });
  renderRemoteInvites();

  // Full-screen remote inputs workspace. Streams are attached only after an
  // explicitly authorized WebRTC session emits them.
  const remoteInputs = { screen: null, camera: null };
  function remoteInputStatus(message) {
    const node = $("remoteWorkspaceStatus");
    if (node) node.textContent = message;
  }
  function attachRemoteInput(kind, mediaStream) {
    if (!["screen","camera"].includes(kind) || !mediaStream) return;
    remoteInputs[kind] = mediaStream;
    const video = $(kind === "screen" ? "remoteIncomingScreen" : "remoteIncomingCamera");
    const empty = $(kind === "screen" ? "remoteScreenEmpty" : "remoteCameraEmpty");
    if (video) { video.srcObject = mediaStream; video.classList.remove("hidden"); video.play().catch(()=>{}); }
    if (empty) empty.classList.add("hidden");
    remoteInputStatus(kind === "screen" ? "ورودی صفحه‌نمایش دریافت شد." : "ورودی دوربین دریافت شد.");
  }
  window.eliRemoteAttachStream = attachRemoteInput;
  window.addEventListener("eli-remote-stream", event => {
    const detail = event.detail || {};
    attachRemoteInput(detail.kind, detail.stream);
  });
  window.addEventListener("eli-remote-state", event => {
    remoteInputStatus(String(event.detail?.message || "وضعیت اتصال تغییر کرد."));
  });
  $("openRemoteWorkspace")?.addEventListener("click", () => {
    $("remoteInputsWorkspace")?.classList.remove("hidden");
    $("settingsPanel")?.classList.add("hidden");
    remoteInputStatus("در انتظار اتصال مجاز و دریافت ورودی‌ها...");
  });
  $("remoteWorkspaceBack")?.addEventListener("click", () => {
    $("remoteInputsWorkspace")?.classList.add("hidden");
    showPanel(true);
  });
  $("remoteWorkspaceDisconnect")?.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("eli-remote-disconnect"));
    Object.values(remoteInputs).forEach(stream => stream?.getTracks?.().forEach(track => track.stop()));
    remoteInputs.screen = remoteInputs.camera = null;
    ["remoteIncomingScreen","remoteIncomingCamera"].forEach(id => {
      const video = $(id); if (video) { video.pause(); video.srcObject = null; video.classList.add("hidden"); }
    });
    ["remoteScreenEmpty","remoteCameraEmpty"].forEach(id => $(id)?.classList.remove("hidden"));
    remoteInputStatus("اتصال قطع شد.");
  });

  $("closeSettings").addEventListener("click", () => showPanel(false));
  $("checkConnection").addEventListener("click", () => checkConnection(true));
  $("saveSettings").addEventListener("click", () => {
    const value = $("apiUrl").value.trim().replace(/\/+$/, "");
    if (!/^https:\/\//i.test(value)) { say("نشانی هسته باید با https شروع شود.", false); return; }
    state.apiUrl = value; save(); showPanel(false); checkConnection(true);
  });
  const ownerVoiceAllActions = $("ownerVoiceAllActions");
  const ownerVoiceStatus = $("ownerVoiceStatus");
  const ownerVoiceSampleCount = $("ownerVoiceSampleCount");
  function renderOwnerVoiceStatus(message) {
    const count = Array.isArray(state.ownerVoiceProfile?.samples) ? state.ownerVoiceProfile.samples.length : 0;
    if (ownerVoiceSampleCount) ownerVoiceSampleCount.textContent = count + " از ۳ نمونه";
    if (ownerVoiceStatus && message) ownerVoiceStatus.textContent = message;
  }
  if (!state.ownerVoiceProfile || !Array.isArray(state.ownerVoiceProfile.samples)) state.ownerVoiceProfile = null;
  renderOwnerVoiceStatus(state.ownerVoiceProfile
    ? "پروفایل صدای مالک روی همین گوشی ذخیره شده است. برای بررسی، آزمایش تشخیص صدا را بزن."
    : "برای ثبت صدای مالک، سه نمونهٔ جداگانه در محیط نسبتاً آرام ضبط کن. نمونه‌ها فقط روی همین گوشی ذخیره می‌شوند.");
  if (ownerVoiceAllActions) {
    ownerVoiceAllActions.checked = Boolean(state.ownerBiometricRequired);
    ownerVoiceAllActions.addEventListener("change", event => {
      state.ownerBiometricRequired = Boolean(event.target.checked);
      save();
      renderOwnerVoiceStatus(state.ownerBiometricRequired
        ? "تأیید پشتیبان اندروید فعال شد؛ پیش از فرمان‌های حساس قفل امن گوشی درخواست می‌شود."
        : "تأیید پشتیبان اندروید خاموش شد. تشخیص صدای آزمایشی فقط برای بررسی مالکیت صداست.");
    });
  }
  $("openOwnerVoiceSettings")?.addEventListener("click", () => {
    $("ownerVoiceSettings")?.scrollIntoView({behavior:"smooth",block:"start"});
  });
  $("ownerVoiceBack")?.addEventListener("click", () => showPanel(false));

  async function captureOwnerVoiceVector() {
    const plugin = nativeWakePlugin();
    if (plugin && typeof plugin.captureOwnerVoiceAudio === "function") {
      const result = await plugin.captureOwnerVoiceAudio({ durationMs: 4200 });
      if (!result?.pcmBase64 || !Number(result.sampleRate)) throw new Error("ضبط بومی اندروید داده صوتی معتبر برنگرداند.");
      const binary = atob(result.pcmBase64);
      const samples = new Float32Array(Math.floor(binary.length / 2));
      for (let i = 0; i < samples.length; i++) {
        const value = (binary.charCodeAt(i * 2) & 255) | ((binary.charCodeAt(i * 2 + 1) & 255) << 8);
        samples[i] = value >= 32768 ? (value - 65536) / 32768 : value / 32768;
      }
      const sampleRate = Number(result.sampleRate), fftSize = 2048, hop = 1024;
      const totals = new Array(24).fill(0), real = new Float64Array(fftSize), imag = new Float64Array(fftSize);
      let frames = 0;
      for (let offset = 0; offset + fftSize <= samples.length; offset += hop) {
        let energy = 0;
        for (let i = 0; i < fftSize; i++) {
          const value = samples[offset + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (fftSize - 1)));
          real[i] = value; imag[i] = 0; energy += value * value;
        }
        if (energy < 0.0008) continue;
        for (let i = 1, j = 0; i < fftSize; i++) {
          let bit = fftSize >> 1;
          for (; j & bit; bit >>= 1) j ^= bit;
          j ^= bit;
          if (i < j) {
            let t = real[i]; real[i] = real[j]; real[j] = t;
            t = imag[i]; imag[i] = imag[j]; imag[j] = t;
          }
        }
        for (let size = 2; size <= fftSize; size <<= 1) {
          const angle = -2 * Math.PI / size, wr0 = Math.cos(angle), wi0 = Math.sin(angle);
          for (let base = 0; base < fftSize; base += size) {
            let wr = 1, wi = 0;
            for (let j = 0; j < size / 2; j++) {
              const even = base + j, odd = even + size / 2;
              const tr = wr * real[odd] - wi * imag[odd], ti = wr * imag[odd] + wi * real[odd];
              real[odd] = real[even] - tr; imag[odd] = imag[even] - ti;
              real[even] += tr; imag[even] += ti;
              const nextWr = wr * wr0 - wi * wi0; wi = wr * wi0 + wi * wr0; wr = nextWr;
            }
          }
        }
        const frame = new Array(24).fill(0);
        let frameEnergy = 0;
        for (let band = 0; band < 24; band++) {
          const lowHz = 80 * Math.pow(4000 / 80, band / 24);
          const highHz = 80 * Math.pow(4000 / 80, (band + 1) / 24);
          const low = Math.max(1, Math.floor(lowHz * fftSize / sampleRate));
          const high = Math.min(fftSize / 2, Math.max(low + 1, Math.ceil(highHz * fftSize / sampleRate)));
          let sum = 0, count = 0;
          for (let bin = low; bin < high; bin++) { sum += Math.hypot(real[bin], imag[bin]); count++; }
          frame[band] = count ? sum / count : 0; frameEnergy += frame[band];
        }
        if (frameEnergy > 0) { for (let i = 0; i < 24; i++) totals[i] += frame[i] / frameEnergy; frames++; }
      }
      if (frames < 8) throw new Error("صدای گفتار کافی دریافت نشد؛ چهار ثانیه واضح و نزدیک صحبت کن.");
      const vector = totals.map(value => value / frames);
      const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
      return vector.map(value => Number((value / norm).toFixed(7)));
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) throw new Error("ضبط صدا در این نسخه یا مرورگر پشتیبانی نمی‌شود.");
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    let context;
    try {
      context = new AudioContext();
      await context.resume();
      const source = context.createMediaStreamSource(stream), analyser = context.createAnalyser();
      analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.15; source.connect(analyser);
      const bins = new Float32Array(analyser.frequencyBinCount), totals = new Array(24).fill(0);
      let frames = 0; const started = Date.now();
      while (Date.now() - started < 4200) {
        analyser.getFloatFrequencyData(bins);
        let frameEnergy = 0; const frame = [];
        for (let band = 0; band < 24; band++) {
          const lowHz = 80 * Math.pow(4000 / 80, band / 24), highHz = 80 * Math.pow(4000 / 80, (band + 1) / 24);
          const low = Math.max(1, Math.floor(lowHz * analyser.fftSize / context.sampleRate));
          const high = Math.min(bins.length, Math.max(low + 1, Math.ceil(highHz * analyser.fftSize / context.sampleRate)));
          let sum = 0, count = 0;
          for (let i = low; i < high; i++) { sum += Number.isFinite(bins[i]) ? Math.pow(10, bins[i] / 20) : 0; count++; }
          const value = count ? sum / count : 0; frame.push(value); frameEnergy += value;
        }
        if (frameEnergy > 0.002) { for (let i = 0; i < 24; i++) totals[i] += frame[i] / frameEnergy; frames++; }
        await new Promise(resolve => setTimeout(resolve, 90));
      }
      if (frames < 8) throw new Error("صدای گفتار کافی دریافت نشد؛ نزدیک‌تر و واضح‌تر صحبت کن.");
      const vector = totals.map(value => value / frames);
      const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
      return vector.map(value => Number((value / norm).toFixed(7)));
    } finally {
      stream.getTracks().forEach(track => track.stop());
      if (context && context.state !== "closed") await context.close().catch(() => {});
    }
  }
  function ownerVoiceSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 24 || b.length !== 24) return 0;
    return a.reduce((sum, value, index) => sum + value * b[index], 0);
  }
  $("ownerVoiceEnroll")?.addEventListener("click", async () => {
    const button = $("ownerVoiceEnroll");
    if (button) button.disabled = true;
    try {
      const current = Array.isArray(state.ownerVoiceProfile?.samples) ? state.ownerVoiceProfile.samples.slice(0, 2) : [];
      renderOwnerVoiceStatus("در حال ضبط نمونه؛ حدود چهار ثانیه با صدای طبیعی صحبت کن...");
      const vector = await captureOwnerVoiceVector();
      current.push(vector);
      if (current.length >= 3) {
        const average = new Array(24).fill(0);
        current.forEach(sample => sample.forEach((value, index) => average[index] += value / current.length));
        const norm = Math.sqrt(average.reduce((sum, value) => sum + value * value, 0)) || 1;
        state.ownerVoiceProfile = {version:1, samples:current, template:average.map(value => Number((value / norm).toFixed(7))), createdAt:Date.now()};
        save();
        renderOwnerVoiceStatus("سه نمونه ثبت شد و پروفایل صدا روی همین گوشی ذخیره شد. حالا آزمایش تشخیص صدا را انجام بده.");
      } else {
        state.ownerVoiceProfile = {version:1, samples:current, template:null, createdAt:Date.now()};
        save();
        renderOwnerVoiceStatus("نمونه " + current.length + " از ۳ ثبت شد؛ دوباره دکمه ثبت نمونه صدای مالک را بزن.");
      }
    } catch (error) {
      renderOwnerVoiceStatus("ثبت نمونه انجام نشد: " + String(error?.message || error).slice(0,180));
    } finally { if (button) button.disabled = false; }
  });
  $("ownerVoiceVerify")?.addEventListener("click", async () => {
    if (!state.ownerVoiceProfile?.template || state.ownerVoiceProfile.samples?.length < 3) {
      renderOwnerVoiceStatus("ابتدا سه نمونه صدای مالک را ثبت کن؛ هنوز پروفایل کامل نیست.");
      return;
    }
    const button = $("ownerVoiceVerify");
    if (button) button.disabled = true;
    try {
      renderOwnerVoiceStatus("برای آزمایش، چهار ثانیه با صدای معمولی صحبت کن...");
      const vector = await captureOwnerVoiceVector();
      const score = ownerVoiceSimilarity(vector, state.ownerVoiceProfile.template);
      const matched = score >= 0.88;
      renderOwnerVoiceStatus((matched ? "شباهت صوتی با نمونه‌های مالک دیده شد" : "صدا با نمونه‌های ثبت‌شده مطابقت کافی ندارد") + " · امتیاز شباهت: " + Math.round(score * 100) + "% · " + (matched ? "نتیجه آزمایشی مثبت" : "نتیجه منفی") + ". این بررسی امنیت قطعی نیست.");
    } catch (error) {
      renderOwnerVoiceStatus("آزمایش صدا انجام نشد: " + String(error?.message || error).slice(0,180));
    } finally { if (button) button.disabled = false; }
  });
  $("ownerVoiceDelete")?.addEventListener("click", () => {
    if (!confirm("نمونه‌ها و پروفایل صدای مالک از حافظه همین گوشی حذف شوند؟")) return;
    state.ownerVoiceProfile = null;
    save();
    renderOwnerVoiceStatus("نمونه‌های صدای مالک حذف شدند. برای استفاده دوباره، سه نمونه جدید ثبت کن.");
  });

  $("voiceEnabled").checked = state.voiceEnabled;
  $("voiceEnabled").addEventListener("change", event => setVoiceEnabled(event.target.checked));
  for (const [id, key] of [["conciseReplies","conciseReplies"],["proactiveStart","proactiveStart"],["appLaunchEnabled","appLaunchEnabled"]]) {
    const control = $(id);
    if (control) {
      control.checked = state[key] !== false;
      if (key === "appLaunchEnabled") {
        const wakePlugin = nativeWakePlugin();
        if (wakePlugin && typeof wakePlugin.setAppLaunchEnabled === "function") {
          Promise.resolve(wakePlugin.setAppLaunchEnabled({ enabled: state.appLaunchEnabled !== false })).catch(() => {});
        }
      }
      control.addEventListener("change", event => {
        state[key] = event.target.checked; save();
        if (key === "appLaunchEnabled") {
          const wakePlugin = nativeWakePlugin();
          if (wakePlugin && typeof wakePlugin.setAppLaunchEnabled === "function") {
            Promise.resolve(wakePlugin.setAppLaunchEnabled({ enabled: event.target.checked })).catch(() => {});
          }
        }
      });
    }
  }
  $("testVoice")?.addEventListener("click", testVoice);
  $("cameraStart").addEventListener("click", startCamera);
  $("cameraStop").addEventListener("click", stopCamera);
  $("cameraSwitch").addEventListener("click", () => { selectedCameraDeviceId = ""; facing = facing === "environment" ? "user" : "environment"; startCamera(); });
  $("cameraDevicesRefresh")?.addEventListener("click", () => refreshCameraDevices(true));
  $("cameraDeviceSelect")?.addEventListener("change", event => {
    const id = event.target.value;
    if (!id) { selectedCameraDeviceId = ""; return; }
    const device = availableCameraDevices.find(item => item.deviceId === id);
    if (!device) return;
    pendingAction = { label: "اتصال به " + (device.label || "دوربین انتخاب‌شده"), run: async () => { selectedCameraDeviceId = id; await startCamera(); } };
    updatePendingConfirmation();
    say("برای اتصال به دوربین انتخاب‌شده تأیید کن یا لغو بگو.");
  });
  $("takePhoto").addEventListener("click", takePhoto);
  $("voiceRecordStart")?.addEventListener("click", startVoiceRecording);
  $("voiceRecordStop")?.addEventListener("click", () => stopVoiceRecording(true));
  $("targetSelectButton")?.addEventListener("click", enableTargetSelection);
  $("trackingStopButton")?.addEventListener("click", () => { stopTracking(); say("ردیابی متوقف شد."); });
  const trackingCanvas=trackingOverlay();
  if(trackingCanvas){
    trackingCanvas.addEventListener("pointerdown",event=>{if(!trackingMode)return;const r=trackingCanvas.getBoundingClientRect();trackingCanvas._start={x:(event.clientX-r.left)/r.width*320,y:(event.clientY-r.top)/r.height*180};trackingCanvas.setPointerCapture?.(event.pointerId);});
    trackingCanvas.addEventListener("pointerup",event=>{if(!trackingMode||!trackingCanvas._start)return;const r=trackingCanvas.getBoundingClientRect();const end={x:(event.clientX-r.left)/r.width*320,y:(event.clientY-r.top)/r.height*180};if(selectTrackingRegion(trackingCanvas._start,end))say("سوژه انتخاب شد. برای شروع بگو «دنبالش کن».");trackingCanvas._start=null;});
    window.addEventListener("resize",drawTrackingBox);
  }
  $("analysisToggle").checked = state.cameraAnalysisEnabled;
  $("analysisToggle").addEventListener("change", event => { state.cameraAnalysisEnabled = Boolean(event.target.checked); save(); if (state.cameraAnalysisEnabled) startVisionLoop(); else stopVisionLoop(); });
  $("analysisInterval").addEventListener("change", () => { if (state.cameraAnalysisEnabled && $("analysisToggle").checked) startVisionLoop(); });
  $("backupExport").addEventListener("click", async () => {
    const button = $("backupExport");
    if (button) button.disabled = true;
    try {
      const captures = await readEchoWaveforms();
      const payload = {
        format: "ELI-BACKUP-v2",
        exportedAt: new Date().toISOString(),
        note: "ELI settings, conversations, memories, ECHO scan summaries and raw waveforms.",
        state,
        echoCaptures: captures.map(item => ({
          id: item.id, savedAt: item.savedAt, metadata: item.metadata,
          waveforms: (item.waveforms || []).map(samples => Array.from(samples))
        }))
      };
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = "eli-backup-" + new Date().toISOString().slice(0,10) + ".json";
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      say("پشتیبان کامل ELI آماده شد؛ شامل " + captures.length + " ثبت موج خام پژواک.", false);
    } catch (error) {
      say("ساخت پشتیبان ناموفق بود: " + error.message, false);
    } finally { if (button) button.disabled = false; }
  });
  $("backupImport").addEventListener("change", async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      const data = payload && payload.format === "ELI-BACKUP-v2" ? payload.state : payload;
      if (!data || !Array.isArray(data.messages) || !Array.isArray(data.memories)) throw new Error("ساختار پشتیبان معتبر نیست");
      const importedCaptures = payload && payload.format === "ELI-BACKUP-v2"
        ? await importEchoWaveforms(payload.echoCaptures || []) : 0;
      state = { ...defaults, ...data, apiUrl: CORE_URL };
      if (!Array.isArray(state.echoScans)) state.echoScans = [];
      if (!Array.isArray(state.avatarMessages)) state.avatarMessages = [];
      save(); renderConversation(); renderAvatarConversation(); syncNativeConversationContext();
      say("پشتیبان بازیابی شد." + (payload.format === "ELI-BACKUP-v2" ? " تعداد " + importedCaptures + " ثبت موج خام پژواک هم بازیابی شد." : " این پشتیبان قدیمی بود و موج‌های خام جداگانه‌ای نداشت."));
    } catch (error) { say("بازیابی ناموفق بود: " + error.message, false); }
    event.target.value = "";
  });
  $("clearChat").addEventListener("click", () => {
    if (confirm("گفتگو پاک شود؟ این کار قابل بازگشت نیست مگر پشتیبان داشته باشی.")) {
      state.messages = []; save(); renderConversation(); syncNativeConversationContext(); say("گفتگو پاک شد.");
    }
  });
  $("approvePendingAction")?.addEventListener("click", () => ask("تأیید"));
  $("cancelPendingAction")?.addEventListener("click", () => ask("لغو"));
  updatePendingConfirmation();
  initializeNativeWake();
  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.warn("ELI service worker:", error)));
  window.addEventListener("online", () => {
    status("اینترنت برگشت؛ در حال بررسی هسته...");
    setTimeout(async () => {
      const healthy = await checkConnection(false);
      if (healthy && state.offlineQueue?.length) await replayOfflineQueue();
    }, 700);
  });
  window.addEventListener("offline", () => status("بدون اینترنت"));
  // A lightweight foreground heartbeat catches dropped core connectivity.
  setInterval(() => {
    if (!document.hidden && navigator.onLine) checkConnection(false);
  }, 45000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stopVisionLoop(); } else if (state.cameraAnalysisEnabled && $("analysisToggle").checked && stream) startVisionLoop(); });

  // ECHO EYE: experimental room-acoustic comparison, not subsurface imaging.
  let echoContext=null, echoStream=null, echoReference=null, echoCameraStream=null, echoVisionBusy=false, echoCaptureBusy=false;
  async function startEchoCamera(){
    if(!navigator.mediaDevices?.getUserMedia){$("echoVisionStatus").textContent="این مرورگر از دوربین پشتیبانی نمی‌کند.";return;}
    try{
      stopEchoCamera();
      echoCameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
      const video=$("echoVisionVideo");video.srcObject=echoCameraStream;
      await video.play().catch(()=>{});
      $("echoVisionPlaceholder").hidden=true;
      $("echoVisionStatus").textContent="دوربین پژواک فعال است؛ تصویر فقط با لمس «تحلیل تصویر با الی» ارسال می‌شود.";
      window.ELICapabilities?.setState("echo.acoustic", "ready", { available: true });
    }catch(error){window.ELICapabilities?.setState("echo.acoustic", "error", { error: error.message });$("echoVisionStatus").textContent="فعال‌سازی دوربین ناموفق بود: "+error.message;}
  }
  function stopEchoCamera(){
    if(echoCameraStream)echoCameraStream.getTracks().forEach(track=>track.stop());
    echoCameraStream=null;
    window.ELICapabilities?.setState("echo.acoustic", "paused", { available: true });
    const video=$("echoVisionVideo");if(video)video.srcObject=null;
    if($("echoVisionPlaceholder"))$("echoVisionPlaceholder").hidden=false;
  }
  async function analyzeEchoImage(){
    if(echoVisionBusy)return;
    const video=$("echoVisionVideo");
    if(!echoCameraStream||!video?.videoWidth){$("echoVisionStatus").textContent="ابتدا دوربین پژواک را روشن کن.";return;}
    echoVisionBusy=true;$("echoAnalyzeImage").disabled=true;
    window.ELIRock3D?.resetObjectModel?.();
    window.ELIRock3D?.setObjectModel({label:"در انتظار تحلیل تصویر",shape:"unknown",packageOpen:false,cigaretteCount:null,cigarettesVisible:false,stoneVisible:false,stoneShape:"unknown",objectBox:null,stoneBox:null,notes:""});
    $("echoVisionStatus").textContent="الی در حال بررسی تصویر است...";
    try{
      const scale=Math.min(1,800/video.videoWidth),canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
      canvas.getContext("2d",{alpha:false}).drawImage(video,0,0,canvas.width,canvas.height);
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("ساخت تصویر ناموفق بود.")),"image/jpeg",.65));
      const bytes=new Uint8Array(await blob.arrayBuffer());let binary="";
      for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
      const image={mimeType:blob.type||"image/jpeg",data:btoa(binary)};
      const data=await coreRequest("/api/vision",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({message:"این تصویر برای مدل هندسی تقریبی ECHO EYE است. فقط از پیکسل‌های تصویر استفاده کن. JSON معتبر بدون Markdown برگردان: object_label، shape از rectangular/cylindrical/irregular/unknown، package_open boolean، cigarettes_visible_count عدد صحیح یا null، cigarettes_count_confidence عدد 0..1، underlying_stone_visible boolean، stone_visibility_confidence عدد 0..1، stone_shape از irregular/round/flat/unknown، object_bbox و stone_bbox. هر bbox یک شیء با x,y,width,height نرمال‌شده بین 0 و 1 نسبت به کل تصویر و با مبدأ گوشه بالا-چپ است؛ فقط اگر مرز جسم/سنگ واقعاً قابل تشخیص است بده، وگرنه null. جسم را از سنگ جدا کن؛ اگر هم‌پوشانی یا پوشیدگی اجازه مرزبندی نمی‌دهد bbox را null بده. سیگارهای بسته را نشمار. هیچ ویژگی پنهان، عمق، کوزه یا حفره را حدس نزن. visual_notes رشته فارسی کوتاه.",image,history:[],memories:[],conciseReplies:false})},45000);
      const answer=String(data.reply||"پاسخی دریافت نشد.");
      let visualModel=null;
      try{const jsonMatch=answer.match(/\{[\s\S]*\}/);if(jsonMatch)visualModel=JSON.parse(jsonMatch[0]);}catch(_){}
      if(visualModel&&window.ELIRock3D?.setObjectModel){
        const shape=String(visualModel.shape||"unknown").toLowerCase();
        const countConfidence=Number(visualModel.cigarettes_count_confidence);
        const rawCount=Number.isInteger(visualModel.cigarettes_visible_count)&&visualModel.cigarettes_visible_count>=0?visualModel.cigarettes_visible_count:null;
        const count=rawCount!==null&&Number.isFinite(countConfidence)&&countConfidence>=0.60?rawCount:null;
        const open=visualModel.package_open===true;
        const validBox=box=>{if(!box||typeof box!=="object")return null;const keys=["x","y","width","height"];if(!keys.every(k=>Number.isFinite(Number(box[k]))))return null;const x=Number(box.x),y=Number(box.y),w=Number(box.width),h=Number(box.height);if(x<0||y<0||w<=0||h<=0||x+w>1.001||y+h>1.001)return null;return{x,y,width:w,height:h};};
        window.ELIRock3D.setObjectModel({
          label:String(visualModel.object_label||"جسم دیده‌شده"),
          shape:["rectangular","cylindrical","irregular"].includes(shape)?shape:"unknown",
          packageOpen:open,cigaretteCount:open?count:null,cigarettesVisible:open&&count!==null,
          objectBox:validBox(visualModel.object_bbox),
          stoneBox:validBox(visualModel.stone_bbox),
          stoneVisible:visualModel.underlying_stone_visible===true&&Number(visualModel.stone_visibility_confidence)>=0.60,
          stoneShape:String(visualModel.stone_shape||"unknown"),notes:String(visualModel.visual_notes||"")
        });
        const countText=open&&count!==null?" · "+count+" سیگارِ قابل مشاهده (اطمینان "+Math.round(countConfidence*100)+"٪)":open?" · تعداد سیگار با اطمینان کافی قابل شمارش نیست":" · بسته بسته است؛ تعداد داخل قابل مشاهده نیست";
        $("echoVisionResult").textContent=String(visualModel.object_label||"جسم")+" · شکل: "+shape+countText+" · "+String(visualModel.visual_notes||"");
      }else{$("echoVisionResult").textContent="تحلیل تصویری دریافت شد، اما مدل ساختاری معتبر نبود. پاسخ خام: "+answer;}
      $("echoVisionStatus").textContent="تحلیل دیداری پایان یافت؛ فقط ویژگی‌های قابل مشاهده وارد مدل شدند.";
    }catch(error){$("echoVisionStatus").textContent="تحلیل تصویر انجام نشد: "+error.message;}
    finally{echoVisionBusy=false;$("echoAnalyzeImage").disabled=false;}
  }
  $("echoCameraStart")?.addEventListener("click",startEchoCamera);
  $("echoCameraStop")?.addEventListener("click",stopEchoCamera);
  $("echoAnalyzeImage")?.addEventListener("click",analyzeEchoImage);
  let motionPermissionReady=false, motionPermissionAttempted=false, motionSamples=[], motionListener=null;
  async function prepareMotionSensor(){
    if(motionPermissionReady)return true;
    if(motionPermissionAttempted)return false;
    motionPermissionAttempted=true;
    try{
      if(typeof DeviceMotionEvent!=="undefined"&&typeof DeviceMotionEvent.requestPermission==="function"){
        const permission=await DeviceMotionEvent.requestPermission();
        if(permission!=="granted")return false;
      }
      motionPermissionReady=typeof DeviceMotionEvent!=="undefined";
      return motionPermissionReady;
    }catch(_){return false;}
    finally{
      // A denied/failed permission request must not permanently lock out a later user-initiated retry.
      if(!motionPermissionReady)motionPermissionAttempted=false;
    }
  }
  function waitForStablePhone(){
    return new Promise(resolve=>{
      const started=Date.now(),timeoutMs=1400;
      const report={available:motionPermissionReady,samples:0,accelerationSource:null,maxLinearAcceleration:null,maxRotationRate:null,stableDurationMs:0,complete:false,reason:""};
      waitForStablePhone.lastReport=report;
      if(!motionPermissionReady){report.reason="مجوز یا حسگر حرکت در دسترس نیست";resolve(null);return;}
      let stableSince=0,finished=false;
      const finish=stable=>{
        if(finished)return;finished=true;
        report.complete=true;
        report.stableDurationMs=stableSince?Math.max(0,Date.now()-stableSince):0;
        if(stable===true)report.reason="گوشی در بازه بررسی ثابت بود";
        else if(stable===false)report.reason=report.samples?"حرکت گوشی در بازه بررسی تشخیص داده شد":"داده شتاب‌سنج دریافت نشد";
        else report.reason="داده کافی از حسگر حرکت دریافت نشد";
        if(motionListener)window.removeEventListener("devicemotion",motionListener);
        motionListener=null;resolve(stable);
      };
      motionListener=event=>{
        report.samples++;
        const acc=event.acceleration,grav=event.accelerationIncludingGravity;
        let magnitude=null,source=null;
        if(acc&&[acc.x,acc.y,acc.z].every(v=>Number.isFinite(v))){magnitude=Math.hypot(acc.x,acc.y,acc.z);source="linear";}
        else if(grav&&[grav.x,grav.y,grav.z].every(v=>Number.isFinite(v))){magnitude=Math.abs(Math.hypot(grav.x,grav.y,grav.z)-9.81);source="gravity-adjusted";}
        if(magnitude!==null){report.accelerationSource=source;report.maxLinearAcceleration=Math.max(report.maxLinearAcceleration??0,magnitude);}
        const rot=event.rotationRate||{},rates=[rot.alpha,rot.beta,rot.gamma].filter(v=>Number.isFinite(v)).map(Math.abs);
        const rotation=rates.length?Math.max(...rates):null;
        if(rotation!==null)report.maxRotationRate=Math.max(report.maxRotationRate??0,rotation);
        if(magnitude===null){stableSince=0;return;}
        const still=magnitude<0.22&&(rotation===null||rotation<3.5);
        if(still){if(!stableSince)stableSince=Date.now();if(Date.now()-stableSince>=300)finish(true);}
        else stableSince=0;
        if(Date.now()-started>timeoutMs)finish(false);
      };
      window.addEventListener("devicemotion",motionListener,{passive:true});
      setTimeout(()=>finish(report.samples===0||report.maxLinearAcceleration===null?null:false),timeoutMs+100);
    });
  }
  function echoOrientationQuaternion(orientation){
    if(!orientation||!["alpha","beta","gamma"].every(key=>orientation[key]!==null&&orientation[key]!==undefined&&orientation[key]!==""&&Number.isFinite(Number(orientation[key]))))return null;
    const rad=Math.PI/180;
    const x=Number(orientation.beta)*rad/2;
    const y=Number(orientation.alpha)*rad/2;
    const z=-Number(orientation.gamma)*rad/2;
    const c1=Math.cos(x),c2=Math.cos(y),c3=Math.cos(z);
    const s1=Math.sin(x),s2=Math.sin(y),s3=Math.sin(z);
    // DeviceOrientation Euler order Y-X'-Z'' (YXZ); preserve screen rotation.
    let q={
      x:s1*c2*c3+c1*s2*s3,
      y:c1*s2*c3-s1*c2*s3,
      z:c1*c2*s3-s1*s2*c3,
      w:c1*c2*c3+s1*s2*s3
    };
    const screen=-Number(orientation.screenAngle||0)*rad/2;
    const screenQ={x:0,y:0,z:Math.sin(screen),w:Math.cos(screen)};
    q={
      x:screenQ.w*q.x+screenQ.z*q.y,
      y:screenQ.w*q.y-screenQ.z*q.x,
      z:screenQ.w*q.z+screenQ.z*q.w,
      w:screenQ.w*q.w-screenQ.z*q.z
    };
    const length=Math.hypot(q.x,q.y,q.z,q.w);
    return length>0?{x:q.x/length,y:q.y/length,z:q.z/length,w:q.w/length}:null;
  }
  function echoOrientationDifferenceDegrees(a,b){
    const qa=a?.quaternion||echoOrientationQuaternion(a);
    const qb=b?.quaternion||echoOrientationQuaternion(b);
    if(!qa||!qb)return null;
    const dot=Math.min(1,Math.abs(qa.x*qb.x+qa.y*qb.y+qa.z*qb.z+qa.w*qb.w));
    return 2*Math.acos(dot)*180/Math.PI;
  }
  async function captureEchoOrientation(){
    if(typeof DeviceOrientationEvent==="undefined")return null;
    return new Promise(resolve=>{
      let settled=false;
      const finish=value=>{
        if(settled)return;settled=true;
        window.removeEventListener("deviceorientation",listener);
        resolve(value);
      };
      const listener=event=>{
        const finite=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value))?Number(value):null;
        const alpha=finite(event.alpha),beta=finite(event.beta),gamma=finite(event.gamma);
        if(alpha===null&&beta===null&&gamma===null)return;
        const orientation={alpha,beta,gamma,absolute:event.absolute===true,screenAngle:Number(screen.orientation?.angle)||0,capturedAt:new Date().toISOString()};
        orientation.quaternion=echoOrientationQuaternion(orientation);
        finish(orientation);
      };
      window.addEventListener("deviceorientation",listener,{once:false,passive:true});
      // Mobile browsers may deliver the first orientation sample after a short delay.
      // A missing sample remains null; manual direction order is never promoted to a measured bearing.
      setTimeout(()=>finish(null),1200);
    });
  }
  // ECHO external microphone module: Android exposes a compatible 3.5 mm TRRS headset mic as an audio input.
  let echoInputDeviceId = state.echoInputDeviceId || "";
  async function refreshEchoAudioInputs(requestPermission=false){
    const select=$("echoMicSelect"),statusEl=$("echoMicStatus");
    if(!navigator.mediaDevices?.enumerateDevices){if(statusEl)statusEl.textContent="فهرست ورودی‌های صوتی در این مرورگر پشتیبانی نمی‌شود.";return;}
    let temporary=null;
    try{
      if(requestPermission){
        temporary=await navigator.mediaDevices.getUserMedia({audio:true});
      }
      const devices=await navigator.mediaDevices.enumerateDevices();
      const inputs=devices.filter(device=>device.kind==="audioinput");
      if(select){
        const previous=echoInputDeviceId;
        select.innerHTML="";
        const automatic=document.createElement("option");automatic.value="";automatic.textContent="ورودی پیش‌فرض گوشی";select.appendChild(automatic);
        inputs.forEach((device,index)=>{
          const option=document.createElement("option");option.value=device.deviceId;
          option.textContent=device.label||("میکروفون ورودی "+(index+1));
          select.appendChild(option);
        });
        if(previous&&inputs.some(device=>device.deviceId===previous))select.value=previous;
        else {echoInputDeviceId="";select.value="";}
      }
      if(statusEl)statusEl.textContent=inputs.length
        ? inputs.length+" ورودی صوتی در مرورگر دیده شد. از فهرست، ورودی موردنظر را انتخاب کن؛ نام ورودی فعال هنگام ثبت نمایش داده می‌شود."
        : "هنوز ورودی صوتی شناسایی نشد؛ هندزفری را کامل وصل کن، مجوز میکروفون را بده و دوباره شناسایی کن.";
      return inputs;
    }catch(error){
      if(statusEl)statusEl.textContent="شناسایی میکروفون ناموفق بود: "+error.message;
      return [];
    }finally{if(temporary)temporary.getTracks().forEach(track=>track.stop());}
  }
  let echoMicTestFrame=0,echoMicTestActive=false,echoMicTestAnalyser=null,echoMicTestSource=null,echoMicTestToken=0,echoMicTestTimer=0,echoMicTestPeakRms=0,echoMicTestSamples=0,echoMicTestLabel="";
  function stopEchoMicTest(){
    echoMicTestToken++;
    echoMicTestActive=false;
    if(echoMicTestFrame)cancelAnimationFrame(echoMicTestFrame);
    if(echoMicTestTimer)clearTimeout(echoMicTestTimer);
    echoMicTestFrame=0;echoMicTestTimer=0;
    try{echoMicTestSource?.disconnect();echoMicTestAnalyser?.disconnect();}catch(_){}
    echoMicTestSource=null;echoMicTestAnalyser=null;
    if(echoStream){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}
    const button=$("echoMicTest"),meter=$("echoMicMeter"),fill=$("echoMicMeterFill");
    if(button)button.textContent="آزمایش میکروفون";
    if(meter)meter.hidden=true;
    if(fill)fill.style.width="0%";
  }
  async function startEchoMicTest(){
    const statusEl=$("echoMicStatus"),token=++echoMicTestToken;
    try{
      if($("echoBaseline")?.disabled||$("echoTarget")?.disabled)throw new Error("هنگام ثبت اسکن، آزمایش جداگانه میکروفون اجرا نمی‌شود.");
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("مرورگر اجازه دسترسی به ورودی میکروفون را نمی‌دهد.");
      if(!echoContext)echoContext=new (window.AudioContext||window.webkitAudioContext)({latencyHint:"interactive"});
      await echoContext.resume();
      if(echoStream){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}
      const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1};
      if(echoInputDeviceId)audio.deviceId={exact:echoInputDeviceId};
      const acquired=await navigator.mediaDevices.getUserMedia({audio});
      if(token!==echoMicTestToken){acquired.getTracks().forEach(track=>track.stop());return;}
      echoStream=acquired;
      const track=echoStream.getAudioTracks()[0];
      if(!track)throw new Error("هیچ ورودی میکروفونی فعال نشد.");
      track.addEventListener("ended",()=>{
        if(token!==echoMicTestToken)return;
        stopEchoMicTest();
        if(statusEl)statusEl.textContent="اتصال میکروفون قطع شد یا مجوز آن لغو شد؛ ورودی را دوباره بررسی کن.";
      },{once:true});
      const settings=track.getSettings?.()||{};
      echoMicTestLabel=track.label||"میکروفون انتخاب‌شده";echoMicTestPeakRms=0;echoMicTestSamples=0;
      if(statusEl)statusEl.textContent="آزمایش ۶ ثانیه‌ای فعال: "+echoMicTestLabel+(settings.sampleRate?" · "+settings.sampleRate+" Hz":"")+". در این مدت صحبت کن.";

      echoMicTestSource=echoContext.createMediaStreamSource(echoStream);
      echoMicTestAnalyser=echoContext.createAnalyser();
      echoMicTestAnalyser.fftSize=1024;
      echoMicTestSource.connect(echoMicTestAnalyser);
      const data=new Uint8Array(echoMicTestAnalyser.fftSize);
      const meter=$("echoMicMeter"),fill=$("echoMicMeterFill"),button=$("echoMicTest");
      if(meter)meter.hidden=false;
      if(button)button.textContent="پایان آزمایش";
      echoMicTestActive=true;
      const draw=()=>{
        if(!echoMicTestActive||!echoMicTestAnalyser)return;
        echoMicTestAnalyser.getByteTimeDomainData(data);
        let sum=0;for(let i=0;i<data.length;i++){const v=(data[i]-128)/128;sum+=v*v;}
        const rms=Math.sqrt(sum/data.length);echoMicTestPeakRms=Math.max(echoMicTestPeakRms,rms);echoMicTestSamples++;
        if(fill)fill.style.width=Math.min(100,Math.max(1,rms*350))+"%";
        echoMicTestFrame=requestAnimationFrame(draw);
      };
      draw();
      echoMicTestTimer=setTimeout(()=>{
        const peak=echoMicTestPeakRms,samples=echoMicTestSamples,label=echoMicTestLabel;
        stopEchoMicTest();
        if(statusEl)statusEl.textContent=samples>0&&peak>=.003
          ?"آزمایش تمام شد: از «"+label+"» سیگنال صوتی دریافت شد. قله RMS: "+peak.toFixed(4)+". این فقط دریافت صدا را تأیید می‌کند، نه کیفیت قطعی اسکن."
          :"آزمایش تمام شد، اما سیگنال واضحی دریافت نشد. صحبت‌کردن، اتصال فیش و انتخاب ورودی را بررسی کن.";
      },6000);
    }catch(error){
      stopEchoMicTest();
      if(statusEl)statusEl.textContent="آزمایش میکروفون انجام نشد: "+error.message;
    }
  }
  function toggleEchoMicTest(){if(echoMicTestActive)stopEchoMicTest();else startEchoMicTest();}
  function selectEchoMicrophone(deviceId){
    stopEchoMicTest();
    echoInputDeviceId=deviceId||"";
    state.echoInputDeviceId=echoInputDeviceId;save();
    if(echoStream){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}
    const selected=$("echoMicSelect")?.selectedOptions?.[0]?.textContent||"ورودی پیش‌فرض گوشی";
    const statusEl=$("echoMicStatus");
    if(statusEl)statusEl.textContent="ورودی انتخاب‌شده: "+selected+"؛ در ثبت بعدی استفاده می‌شود.";
  }
  if(navigator.mediaDevices?.addEventListener){
    navigator.mediaDevices.addEventListener("devicechange",()=>{stopEchoMicTest();if(echoStream){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}refreshEchoAudioInputs(false);});
  }
  async function captureEchoLevel(onPulseProgress){
    if(!navigator.mediaDevices?.getUserMedia) throw new Error("دسترسی میکروفون پشتیبانی نمی‌شود.");
    if(!echoContext) echoContext=new (window.AudioContext||window.webkitAudioContext)({latencyHint:"interactive"});
    await echoContext.resume();
    if(echoStream&&(!echoStream.active||!echoStream.getAudioTracks().some(track=>track.readyState==="live"&&!track.muted))){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}
    if(!echoStream){
      const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1};
      if(echoInputDeviceId)audio.deviceId={exact:echoInputDeviceId};
      try{echoStream=await navigator.mediaDevices.getUserMedia({audio});}
      catch(error){
        const selected=!!echoInputDeviceId;
        if(selected&&(error.name==="OverconstrainedError"||error.name==="NotFoundError"||error.name==="DevicesNotFoundError")){
          throw new Error("میکروفون انتخاب‌شده در دسترس نیست. هندزفری را بررسی کن و «شناسایی ورودی‌ها» را دوباره بزن؛ ورودی دیگری خودکار جایگزین نمی‌شود.");
        }
        if(error.name==="NotAllowedError"||error.name==="PermissionDeniedError")throw new Error("مجوز میکروفون برای ELI رد شده است؛ از تنظیمات سایت/مرورگر اجازه Microphone را فعال کن.");
        if(error.name==="NotReadableError"||error.name==="TrackStartError")throw new Error("میکروفون در برنامه دیگری مشغول است؛ برنامه‌های تماس یا ضبط صدا را ببند و دوباره تلاش کن.");
        throw error;
      }
      await refreshEchoAudioInputs(false);
    }
    const activeMic=echoStream.getAudioTracks()[0];
    if(!activeMic)throw new Error("ورودی میکروفون فعال پیدا نشد.");
    const activeMicSettings=activeMic.getSettings?.()||{};
    const micStatus=$("echoMicStatus");
    if(micStatus)micStatus.textContent="ورودی فعال در این ثبت: "+(activeMic.label||"میکروفون انتخاب‌شده")+
      (activeMicSettings.sampleRate?" · "+activeMicSettings.sampleRate+" Hz":"")+
      (activeMicSettings.channelCount?" · "+activeMicSettings.channelCount+" کانال":"")+".";

    if(!echoContext.createScriptProcessor) throw new Error("ضبط هم‌زمان شکل موج در این مرورگر پشتیبانی نمی‌شود؛ اندازه‌گیری سطح ساده به‌جای آن انجام نمی‌شود.");
    const source=echoContext.createMediaStreamSource(echoStream),processor=echoContext.createScriptProcessor(4096,1,1),mute=echoContext.createGain();
    mute.gain.value=0;
    let recording=false,chunks=[];
    processor.onaudioprocess=event=>{
      if(!recording)return;
      const blockTime=Number.isFinite(event.playbackTime)?event.playbackTime:echoContext.currentTime-event.inputBuffer.duration;
      chunks.push({samples:new Float32Array(event.inputBuffer.getChannelData(0)),playbackTime:blockTime,
        timingSource:Number.isFinite(event.playbackTime)?"playbackTime":"estimated"});
    };
    source.connect(processor);processor.connect(mute);mute.connect(echoContext.destination);
    const sr=echoContext.sampleRate,duration=.12,refLength=Math.floor(sr*duration),reference=new Float32Array(refLength);
    let phase=0;
    for(let i=0;i<refLength;i++){
      const t=i/sr,freq=700*Math.pow(5200/700,t/duration);
      phase+=2*Math.PI*freq/sr;
      const edge=Math.min(1,i/(sr*.008),(refLength-1-i)/(sr*.012));
      reference[i]=Math.sin(phase)*Math.max(0,edge)*.55;
    }
    const refBuffer=echoContext.createBuffer(1,refLength,sr);refBuffer.getChannelData(0).set(reference);
    const decimation=4,ref=[];
    for(let i=0;i<reference.length;i+=decimation)ref.push(reference[i]);
    const refEnergy=ref.reduce((sum,v)=>sum+v*v,0);
    function correlate(samples,expectedStartSample){
      const signal=[];for(let i=0;i<samples.length;i+=decimation)signal.push(samples[i]);
      const expectedIndex=Math.max(0,Math.round(Number(expectedStartSample||0)/decimation));
      const minLag=Math.max(0,expectedIndex-Math.floor(sr*.12/decimation));
      const maxLag=Math.min(signal.length-ref.length,expectedIndex+Math.floor(sr*.12/decimation));
      if(maxLag<=minLag||!refEnergy)return {direct:0,delayed:0,delayMs:null,resolved:false,directIndex:null};
      const scores=new Float32Array(maxLag+1);let directIndex=minLag,direct=0;
      for(let lag=minLag;lag<=maxLag;lag++){
        let dot=0,energy=0;
        for(let j=0;j<ref.length;j++){const v=signal[lag+j];dot+=v*ref[j];energy+=v*v;}
        const score=Math.abs(dot)/Math.sqrt(Math.max(1e-14,energy*refEnergy));
        scores[lag]=score;if(score>direct){direct=score;directIndex=lag;}
      }
      const guard=Math.max(3,Math.ceil(.001*sr/decimation));
      const stop=Math.min(maxLag,directIndex+Math.ceil(.04*sr/decimation));
      let delayed=0,delayedIndex=-1;
      for(let lag=directIndex+guard;lag<=stop;lag++){if(scores[lag]>delayed){delayed=scores[lag];delayedIndex=lag;}}
      const resolved=direct>=.12&&delayedIndex>=0&&delayed>=.12&&delayed>=direct*.16;
      return {direct,delayed:resolved?delayed:0,delayMs:resolved?(delayedIndex-directIndex)*decimation/sr*1000:null,directOffsetErrorMs:(directIndex-expectedIndex)*decimation/sr*1000,resolved};
    }
    const values=[],rawLevels=[],noiseLevels=[],peakLevels=[],traces=[],motionFlags=[],echoMetrics=[],pulseDiagnostics=[],rawWaveforms=[];let clippedSamples=0,totalSamples=0;
    try{
      const pulseCount=Math.max(3,Math.min(10,Number(state.echoPulseCount)||5));
      const maxPulseAttempts=3; // initial capture plus at most two retries
      const pulseAttempts=Array(pulseCount).fill(0);
      let n=0;
      while(n<pulseCount){
        pulseAttempts[n]++;
        const attempt=pulseAttempts[n];
        $("echoStatus").textContent="کالیبراسیون شکل موج · پالس "+(n+1)+" از "+pulseCount+" · تلاش "+attempt+" از "+maxPulseAttempts;
        const stable=await waitForStablePhone();const motionReport={...(waitForStablePhone.lastReport||{}),stable};motionFlags.push(stable);
        $("echoStatus").textContent="ثبت موج خام و پاسخ همبسته · پالس "+(n+1)+" از "+pulseCount;
        chunks=[];recording=true;
        const pulseStartedAt=performance.now();
        if(echoContext.state!=="running")await echoContext.resume();
        // Pre-roll at least two ScriptProcessor blocks so the noise window is not
        // contaminated by a block that began before the recording flag was set.
        await new Promise(resolve=>setTimeout(resolve,180));
        const player=echoContext.createBufferSource(),gain=echoContext.createGain();
        player.buffer=refBuffer;gain.gain.value=.35;player.connect(gain);gain.connect(echoContext.destination);
        let playbackCompleted=false,playbackTimer=0;
        const pulseStartAudioTime=echoContext.currentTime+.04;
        try{
          player.start(pulseStartAudioTime);
          await new Promise((resolve,reject)=>{
            playbackTimer=setTimeout(()=>reject(new Error("پخش پالس بلندگو در زمان مورد انتظار کامل نشد؛ این پالس قابل اعتماد نیست.")),1200);
            player.onended=()=>{playbackCompleted=true;clearTimeout(playbackTimer);playbackTimer=0;resolve();};
          });
          // Keep the microphone recording briefly after playback to capture the room response.
          await new Promise(resolve=>setTimeout(resolve,280));
        }finally{
          if(playbackTimer)clearTimeout(playbackTimer);
          recording=false;
          try{player.stop();}catch(_){}
          try{player.disconnect();gain.disconnect();}catch(_){}
        }
        const captureDurationMs=performance.now()-pulseStartedAt;
        const chunkCount=chunks.length;
        const trackState=activeMic.readyState;
        if(trackState!=="live"||activeMic.muted||!echoStream?.active)throw new Error("ورودی میکروفون هنگام ثبت پالس "+(n+1)+" قطع یا بی‌صدا شد؛ اتصال هندزفری و مجوز میکروفون را بررسی کن.");
        const length=chunks.reduce((sum,c)=>sum+c.samples.length,0),raw=new Float32Array(length);
        let offset=0;for(const chunk of chunks){raw.set(chunk.samples,offset);offset+=chunk.samples.length;}
        if(raw.length<refLength+Math.floor(sr*.01))throw new Error("نمونه موج میکروفون ناقص بود؛ پالس را دوباره ثبت کن.");
        const captureStartAudioTime=chunks[0]?.playbackTime;
        const captureStartOffsetSamples=Number.isFinite(captureStartAudioTime)?Math.round((pulseStartAudioTime-captureStartAudioTime)*sr):NaN;
        if(!Number.isFinite(captureStartOffsetSamples)||captureStartOffsetSamples<Math.floor(sr*.10)||captureStartOffsetSamples>Math.floor(sr*.45))
          throw new Error("زمان شروع موج میکروفون با زمان‌بندی پالس هم‌تراز نشد؛ این ثبت برای جلوگیری از محاسبه نویز و تأخیر اشتباه رد شد. دوباره تلاش کن.");
        rawWaveforms.push(new Float32Array(raw));
        const metric=correlate(raw,captureStartOffsetSamples);echoMetrics.push(metric);values.push(metric.resolved?metric.delayed:null);
        // Baseline noise is measured before the scheduled pulse; active RMS is measured around it.
        const noiseStart=Math.max(0,captureStartOffsetSamples-Math.floor(sr*.12));
        const noiseEnd=Math.max(noiseStart, captureStartOffsetSamples-Math.floor(sr*.025));
        const activeStart=Math.max(0,captureStartOffsetSamples-Math.floor(sr*.01));
        const activeEnd=Math.min(raw.length,captureStartOffsetSamples+Math.floor(sr*.26));
        let activeEnergy=0,noiseEnergy=0,peak=0;
        for(let i=0;i<raw.length;i++){
          const v=raw[i],sq=v*v;
          if(Math.abs(v)>peak)peak=Math.abs(v);
          if(i>=noiseStart&&i<noiseEnd)noiseEnergy+=sq;
          if(i>=activeStart&&i<activeEnd)activeEnergy+=sq;
        }
        const noiseSamples=noiseEnd-noiseStart,activeSamples=activeEnd-activeStart;
        const noiseRms=noiseSamples>0?Math.sqrt(noiseEnergy/noiseSamples):0;
        const activeRms=activeSamples>0?Math.sqrt(activeEnergy/activeSamples):0;
        const signalRms=Math.sqrt(Math.max(0,activeRms*activeRms-noiseRms*noiseRms));
        const snrDb=20*Math.log10(Math.max(activeRms,1e-8)/Math.max(noiseRms,1e-8));
        let pulseClippedSamples=0,pulseTotalSamples=0;
        for(let i=0;i<raw.length;i++){pulseTotalSamples++;if(Math.abs(raw[i])>=.985)pulseClippedSamples++;}
        clippedSamples+=pulseClippedSamples;totalSamples+=pulseTotalSamples;
        rawLevels.push(signalRms);noiseLevels.push(noiseRms);peakLevels.push(peak);
        const trace=[],windowSize=Math.max(1,Math.floor(raw.length/32));
        for(let k=0;k<32;k++){
          const lo=k*windowSize,hi=Math.min(raw.length,(k+1)*windowSize);let sum=0;
          for(let j=lo;j<hi;j++){const v=raw[j];sum+=v*v;}
          trace.push(hi>lo?Math.sqrt(sum/(hi-lo)):0);
        }
        const pulseClipRate=pulseTotalSamples?pulseClippedSamples/pulseTotalSamples:0;
        const quality=pulseClipRate>=.01?"اشباع میکروفون":signalRms<=1e-5?"سیگنال نزدیک کف نویز":snrDb<6?"تفکیک ضعیف از نویز":stable===false?"گوشی هنگام پالس حرکت داشت":stable===null?"حسگر حرکت در دسترس نبود":"دریافت قابل‌قبول؛ فقط کیفیت ضبط";
        const diagnostic={pulse:n+1,attempt,signalRms,noiseRms,activeRms,peak,snrDb,clipRate:pulseClipRate,motionStable:stable,motionReport,quality,sampleCount:raw.length,chunkCount,captureDurationMs,playbackCompleted,captureStartOffsetMs:captureStartOffsetSamples/sr*1000,noiseWindowMs:[noiseStart/sr*1000,noiseEnd/sr*1000],activeWindowMs:[activeStart/sr*1000,activeEnd/sr*1000],timingSource:chunks[0]?.timingSource||"unknown",directCorrelation:metric.direct,secondaryCorrelation:metric.delayed,secondaryCandidate:metric.resolved,secondaryDelayMs:metric.delayMs};
        const gate=window.ELIEEchoCalibration?.evaluatePulses([diagnostic]);
        const accepted=gate?.pulses?.[0]?.accepted===true;
        if(!accepted&&attempt<maxPulseAttempts){
          // Discard this failed attempt from the measurement arrays, then retry this same pulse slot.
          values.pop();rawLevels.pop();noiseLevels.pop();peakLevels.pop();motionFlags.pop();echoMetrics.pop();rawWaveforms.pop();
          clippedSamples-=pulseClippedSamples;totalSamples-=pulseTotalSamples;
          const reason=gate?.pulses?.[0]?.reasons?.join("، ")||"ارزیابی کیفیت در دسترس نیست";
          $("echoStatus").textContent="پالس "+(n+1)+" از "+pulseCount+" پذیرفته نشد؛ تلاش مجدد "+(attempt+1)+" از "+maxPulseAttempts+" · "+reason;
          await new Promise(resolve=>setTimeout(resolve,250));
          continue;
        }
        diagnostic.qualityStatus=gate?.pulses?.[0]?.status||(accepted?"قابل استفاده":"ارزیابی کیفیت در دسترس نیست");
        diagnostic.qualityReasons=gate?.pulses?.[0]?.reasons||[];
        pulseDiagnostics.push(diagnostic);
        traces.push(trace);
        if(typeof onPulseProgress==="function"){
          onPulseProgress({completed:n+1,total:pulseCount,attempt,totalAttempts:maxPulseAttempts,trace,traces:traces.slice(),diagnostic:pulseDiagnostics[pulseDiagnostics.length-1]});
        }
        n++;
        await new Promise(resolve=>setTimeout(resolve,180));
      }
    }finally{recording=false;try{source.disconnect();processor.disconnect();mute.disconnect();}catch(_){}}
    const settings=echoStream.getAudioTracks?.()[0]?.getSettings?.()||{};
    return {values,rawLevels,noiseLevels,peakLevels,traces,motionFlags,echoMetrics,pulseDiagnostics,rawWaveforms,clipRate:totalSamples?clippedSamples/totalSamples:0,sampleRate:sr,audioSettings:settings};
  }
  function drawEchoProfile(traces){
    const canvas=$("echoProfile"); if(!canvas) return;
    const ctx=canvas.getContext("2d"); if(!ctx) return;
    const w=canvas.width||640, h=canvas.height||180;
    const left=34,right=52,top=12,bottom=24,plotW=w-left-right,plotH=h-top-bottom;
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle="#081827";ctx.fillRect(0,0,w,h);
    ctx.strokeStyle="#3b566e";ctx.lineWidth=1;
    for(let k=0;k<=4;k++){const y=top+k*plotH/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();}
    ctx.fillStyle="#d6e8f7";ctx.font="12px Tahoma";ctx.textAlign="left";
    ctx.fillText("شدت نسبی",4,12);ctx.fillText("زمان",w-right+5,h-6);
    const all=[];traces.forEach(t=>t.forEach(v=>all.push(v)));
    const max=Math.max(.00001,...all);
    const palette=["#5ce1e6","#63aaff","#b99aff","#ffc36b","#63d9a0"];
    traces.forEach((trace,index)=>{
      if(!trace||!trace.length)return;
      ctx.beginPath();ctx.strokeStyle=palette[index%palette.length];ctx.lineWidth=2.6;
      trace.forEach((v,i)=>{
        const x=left+i*plotW/Math.max(1,trace.length-1);
        const y=top+plotH-(v/max)*plotH*.9;
        if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      });
      ctx.stroke();
      ctx.fillStyle=palette[index%palette.length];ctx.textAlign="left";
      ctx.fillText("P"+(index+1),w-right+5,18+index*13);
    });
    if(!traces.length){ctx.fillStyle="#eaf3ff";ctx.textAlign="center";ctx.fillText("پس از ثبت پالس، نمودار نمایش داده می‌شود",w/2,h/2);}
  }

  // Advanced comparative analysis: acoustic measurements only; no subsurface imaging.
  let echoAdvancedReference=null;
  const multiAngleCount=5;
  // Every run has its own session ID. Older sessions remain available in history and exports.
  const latestEchoScan=(Array.isArray(state.echoScans)?state.echoScans:[]).slice(-1)[0];
  let activeEchoSessionId=state.activeEchoSessionId||latestEchoScan?.sessionId||("echo-session-"+Date.now().toString(36));
  state.activeEchoSessionId=activeEchoSessionId;
  // Legacy scans without a session ID are treated as one historical session, never discarded.
  if(latestEchoScan&&!latestEchoScan.sessionId){
    activeEchoSessionId="echo-legacy-session";
    state.activeEchoSessionId=activeEchoSessionId;
    state.echoScans.forEach(scan=>{if(!scan.sessionId)scan.sessionId=activeEchoSessionId;});
    save();
  }
  // Restore only the current session, leaving archived measurements untouched.
  const currentEchoScans=()=>((Array.isArray(state.echoScans)?state.echoScans:[]).filter(scan=>scan&&scan.sessionId===activeEchoSessionId));
  const multiAngleResults=Array(multiAngleCount).fill(null);
  const multiAngleDelayedResults=Array(multiAngleCount).fill(null);
  currentEchoScans().forEach(scan=>{
    const angle=Number(scan&&scan.angle),index=angle-1;
    if(!Number.isInteger(index)||index<0||index>=multiAngleCount)return;
    const rawValue=scan&&scan.rawSignalMean,delayedValue=scan&&scan.angleMean;
    const raw=rawValue===null||rawValue===undefined||rawValue===""?NaN:Number(rawValue);
    const delayed=delayedValue===null||delayedValue===undefined||delayedValue===""?NaN:Number(delayedValue);
    if(scan.directionAccepted===true&&Number.isFinite(raw)&&raw>=0)multiAngleResults[index]=raw;
    if(scan.directionAccepted===true&&Number.isFinite(delayed)&&delayed>=0)multiAngleDelayedResults[index]=delayed;
  });
  let multiAngleIndex=multiAngleResults.findIndex(value=>value===null);
  if(multiAngleIndex<0)multiAngleIndex=multiAngleCount;
  const hasMeasuredValue=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value));
  function updateMultiAngleUI(message){
    const statusNode=$("multiAngleStatus"),resultsNode=$("multiAngleResults");
    if(statusNode) statusNode.textContent=message||("جهت "+(multiAngleIndex+1)+" از "+multiAngleCount+" · سنگ را ثابت نگه دار و با تعداد پالس انتخاب‌شده ثبت کن.");
    if(resultsNode){
      const rawText=multiAngleResults.map((x,i)=>hasMeasuredValue(x)?"جهت "+(i+1)+" RMS: "+Number(x).toFixed(6):null).filter(Boolean);
      const delayedText=multiAngleDelayedResults.map((x,i)=>hasMeasuredValue(x)?"جهت "+(i+1)+" همبستگی تأخیری: "+Number(x).toFixed(5):null).filter(Boolean);
      const qualityText=multiAngleResults.map((x,i)=>{
        const scan=currentEchoScans().slice().reverse().find(item=>Number(item.angle)===i+1);
        if(!scan||!Array.isArray(scan.pulseDiagnostics))return null;
        const gate=window.ELIEEchoCalibration?.evaluatePulses(scan.pulseDiagnostics);
        const accepted=gate?gate.acceptedCount:0;
        const status=gate?(gate.usable?(gate.rejectedCount?"معتبر با پالس نیازمند بررسی":"معتبر"):"نیازمند ثبت دوباره"):"گزارش کیفیت در دسترس نیست";
        const orient=scan.orientation;
        const orientText=orient&&Number.isFinite(orient.alpha)?" · زاویه نسبی α/β/γ: "+[orient.alpha,orient.beta,orient.gamma].map(v=>v===null?"—":Number(v).toFixed(0)+"°").join("/")+(orient.absolute?" (absolute)":" (relative)"):" · حسگر جهت گزارش نشد";
        return "جهت "+(i+1)+" کیفیت: "+accepted+"/"+(gate?.pulses?.length||5)+" پالس معتبر · "+status+orientText;
      }).filter(Boolean);
      resultsNode.textContent=rawText.length||delayedText.length||qualityText.length
        ? (rawText.length?"شدت سیگنال دریافتی · "+rawText.join(" | "):"شدت خام برای این جهت‌ها ذخیره نشده است.")
          +(delayedText.length?" || "+delayedText.join(" | "):"")
          +(qualityText.length?" || "+qualityText.join(" | "):"")
        : "هنوز اسکن چندجهته‌ای ثبت نشده است.";
      const directionReport=window.ELIEEchoCalibration?.summarizeDirections(currentEchoScans().filter(scan=>scan.directionAccepted!==false));
      if(directionReport){
        resultsNode.textContent+="\n\nبررسی وضعیت نسبی گوشی (تخمینی):\n"+directionReport.lines.join("\n")
          +(directionReport.duplicates.length?"\nهشدار: جهت‌های "+directionReport.duplicates.join("، ")+" از نظر وضعیت گوشی به جهت مرجع نزدیک‌اند؛ چرخش فیزیکی را دوباره بررسی کن.":"")+"\n"+directionReport.note;
      }
    }
  }
  function renderEchoQualitySummary(sessionId=activeEchoSessionId){
    const host=$("echoQualitySummary");if(!host)return;
    const scans=(Array.isArray(state.echoScans)?state.echoScans:[]).filter(scan=>scan&&scan.sessionId===sessionId);
    if(!scans.length){host.textContent="هنوز جهتی در این آزمایش ثبت نشده است.";return;}
    const byAngle=new Map();
    scans.forEach(scan=>{if(scan.directionAccepted===false)return;const angle=Number(scan.angle);if(Number.isInteger(angle)&&angle>=1&&angle<=5)byAngle.set(angle,scan);});
    let validDirections=0,redoDirections=0,warningPulses=0;
    const lines=[];
    for(let angle=1;angle<=5;angle++){
      const scan=byAngle.get(angle);
      if(!scan){lines.push("جهت "+angle+" از ۵: ثبت نشده؛ هنوز اندازه‌گیری نشده است.");continue;}
      const quality=window.ELIEEchoCalibration?.evaluatePulses(scan.pulseDiagnostics)||scan.pulseQuality;
      if(!quality){lines.push("جهت "+angle+" از ۵: داده کیفیت موجود نیست؛ گزارش قطعی ممکن نیست.");redoDirections++;continue;}
      if(quality.usable)validDirections++;
      if(!quality.usable)redoDirections++;
      warningPulses+=quality.pulses.filter(p=>p.warnings?.length).length;
      const orientation=scan.orientation||{};
      const validOrientation=["alpha","beta","gamma"].every(key=>orientation[key]!==null&&orientation[key]!==undefined&&orientation[key]!==""&&Number.isFinite(Number(orientation[key])));
      const orientationText=!validOrientation
        ?" · جهت‌سنج: داده کامل موجود نیست"
        :(orientation.absolute===true
          ?" · جهت‌سنج: سه محور ثبت شد؛ مرجع مطلق گزارش شده"
          :" · جهت‌سنج: سه محور نسبی ثبت شد؛ شمال/سمت واقعی تأیید نشده");
      const rejected=quality.pulses.filter(p=>!p.accepted);
      const warnings=quality.pulses.filter(p=>p.accepted&&p.warnings?.length);
      const reasons=[...new Set(rejected.flatMap(p=>p.reasons||[]))];
      const cautions=[...new Set(warnings.flatMap(p=>p.warnings||[]))];
      let action=!quality.usable?"نیازمند ثبت دوباره":rejected.length?"قابل استفاده؛ تکرار برای بهبود پیشنهاد می‌شود":warnings.length?"قابل استفاده با هشدار":"قابل قبول";
      lines.push("جهت "+angle+" از ۵: "+quality.acceptedCount+"/"+quality.pulses.length+" پالس معتبر · "+action+
        (reasons.length?" · علت‌ها: "+reasons.join("، "):"")+
        (cautions.length?" · هشدارها: "+cautions.join("، "):"")+
        orientationText+
        (scan.rawDataSaved?" · موج خام ذخیره است":" · هشدار: موج خام ذخیره نشده"));
    }
    const done=byAngle.size;
    const orientationScans=[...byAngle.values()].filter(scan=>echoOrientationQuaternion(scan.orientation));
    const absoluteCount=orientationScans.filter(scan=>scan.orientation.absolute===true).length;
    const angularPairs=[];
    for(let i=0;i<orientationScans.length;i++)for(let j=i+1;j<orientationScans.length;j++){
      const difference=echoOrientationDifferenceDegrees(orientationScans[i].orientation,orientationScans[j].orientation);
      if(difference!==null)angularPairs.push(difference);
    }
    const minSeparation=angularPairs.length?Math.min(...angularPairs):null;
    const orientationSummary="کالیبراسیون جهت‌سنج: "+orientationScans.length+" از "+done+" ثبت، وضعیت سه‌محوره قابل مقایسه دارند؛ "+absoluteCount+" ثبت مرجع مطلق را گزارش کرده‌اند."+
      (minSeparation===null?"":" · کمترین اختلاف وضعیت گوشی بین جهت‌های ثبت‌شده: "+minSeparation.toFixed(1)+"°")+
      ". اختلاف زاویه فقط چرخش گوشی را می‌سنجد؛ جهت انتشار/بازتاب صوت یا مختصات جسم را تعیین نمی‌کند.";
    const headline="خلاصه این آزمایش: "+validDirections+" جهت از ۵ جهت، حداقل سه پالس معتبر دارند؛ "+done+" جهت ثبت شده و "+(5-done)+" جهت هنوز ثبت نشده است.";
    const next=redoDirections?"گام پیشنهادی: ابتدا جهت‌هایی را که کمتر از سه پالس معتبر دارند دوباره ثبت کن.":"گام پیشنهادی: جهت‌های ثبت‌نشده را کامل کن؛ اگر پالس هشدار‌دار داری، برای دقت بیشتر تکرار همان جهت مفید است.";
    host.textContent=headline+"\n"+orientationSummary+"\n"+lines.join("\n")+"\n"+next+"\nاین گزارش فقط کیفیت ضبط و وضعیت حسگر جهت‌سنج را ارزیابی می‌کند؛ از آن مکان‌یابی، عمق یا وجود جسم داخل سنگ نتیجه نمی‌شود.";
  }
  function renderEchoHistory(){
    const host=$("echoHistoryList");
    if(!host)return;
    const scans=Array.isArray(state.echoScans)?state.echoScans:[];
    const groups=new Map();
    scans.forEach(scan=>{
      const key=scan.sessionId||"echo-legacy-session";
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(scan);
    });
    const sessions=[...groups.entries()].map(([id,items])=>({id,items,latest:items[items.length-1]}))
      .sort((a,b)=>String(b.latest?.timestamp||"").localeCompare(String(a.latest?.timestamp||"")));
    host.textContent="";
    if(!sessions.length){host.textContent="هنوز پوشه یا ثبت ذخیره‌شده‌ای وجود ندارد.";return;}
    sessions.forEach(session=>{
      const row=document.createElement("div");row.className="echo-history-row";
      const title=document.createElement("b");
      const date=session.latest?.timestamp?new Date(session.latest.timestamp).toLocaleString():"زمان نامشخص";
      const archived=session.items.some(item=>item.archivedAt);
      const folderName=session.items.map(item=>item.folderName).filter(Boolean).slice(-1)[0]||"آزمایش بدون نام";
      title.textContent=(archived?"بایگانی‌شده":"آزمایش جاری")+" · "+folderName+" · "+date;
      const detail=document.createElement("small");
      const angles=[...new Set(session.items.map(item=>Number(item.angle)).filter(n=>Number.isInteger(n)&&n>=1&&n<=5))].sort((x,y)=>x-y);
      const pulses=session.items.reduce((sum,item)=>sum+(Array.isArray(item.pulseDiagnostics)?item.pulseDiagnostics.length:0),0);
      const raw=session.items.filter(item=>item.rawDataSaved).length;
      detail.textContent=session.items.length+" ثبت · "+angles.length+" جهت · "+pulses+" پالس · "+raw+" فایل موج خام";
      const rename=document.createElement("input");rename.type="text";rename.maxLength=40;rename.value=folderName;rename.placeholder="نام پوشه";
      rename.setAttribute("aria-label","نام پوشه آزمایش");
      const actions=document.createElement("div");actions.className="echo-folder-actions";
      const saveName=document.createElement("button");saveName.type="button";saveName.className="secondary-button";saveName.textContent="تغییر نام";
      saveName.dataset.echoAction="rename";saveName.dataset.sessionId=session.id;
      const remove=document.createElement("button");remove.type="button";remove.className="secondary-button";remove.textContent="حذف پوشه";
      remove.dataset.echoAction="delete";remove.dataset.sessionId=session.id;
      actions.append(saveName,remove);row.append(title,detail,rename,actions);host.append(row);
    });
  }
  $("echoHistoryList")?.addEventListener("click",async event=>{
    const button=event.target.closest("button[data-echo-action]");
    if(!button)return;
    const sessionId=button.dataset.sessionId,action=button.dataset.echoAction;
    const rows=[...$("echoHistoryList").querySelectorAll(".echo-history-row")];
    const row=rows.find(item=>item.querySelector('[data-session-id="'+sessionId+'"]'));
    const scans=(state.echoScans||[]).filter(scan=>(scan.sessionId||"echo-legacy-session")===sessionId);
    if(!scans.length)return;
    if(action==="rename"){
      const name=String(row?.querySelector("input")?.value||"").trim().slice(0,40);
      if(!name){$("echoStatus").textContent="برای پوشه یک نام کوتاه وارد کن.";return;}
      const previousNames=scans.map(scan=>scan.folderName);
      scans.forEach(scan=>scan.folderName=name);
      if(!save()){scans.forEach((scan,index)=>scan.folderName=previousNames[index]);$("echoStatus").textContent="تغییر نام ذخیره نشد؛ فضای حافظه محلی کافی نیست.";return;}
      if(sessionId===activeEchoSessionId&&$("echoFolderName"))$("echoFolderName").value=name;
      renderEchoHistory();$("echoStatus").textContent="نام پوشه تغییر کرد؛ فایل‌های خام و گزارش‌ها حفظ شدند.";return;
    }
    if(action==="delete"){
      if(!confirm("این پوشه و تمام ثبت‌ها و فایل‌های موج خام داخل آن حذف شوند؟ این کار قابل بازگشت نیست."))return;
      const ids=scans.map(scan=>scan.rawDataId).filter(Boolean);
      const previousScans=state.echoScans,previousReference=state.echoCalibrationReference,previousSession=activeEchoSessionId;
      state.echoScans=(state.echoScans||[]).filter(scan=>(scan.sessionId||"echo-legacy-session")!==sessionId);
      if(state.echoCalibrationReference&&ids.includes(state.echoCalibrationReference.rawDataId))state.echoCalibrationReference=null;
      if(sessionId===activeEchoSessionId){
        activeEchoSessionId="echo-session-"+Date.now().toString(36);
        state.activeEchoSessionId=activeEchoSessionId;
        multiAngleIndex=0;multiAngleResults.fill(null);multiAngleDelayedResults.fill(null);
      }
      if(!save()){
        state.echoScans=previousScans;state.echoCalibrationReference=previousReference;activeEchoSessionId=previousSession;state.activeEchoSessionId=previousSession;
        $("echoStatus").textContent="حذف انجام نشد؛ تغییرات در حافظه محلی ذخیره نشدند و فایل‌های خام دست‌نخورده باقی ماندند.";return;
      }
      let rawDeleteError=null;
      try{await deleteEchoWaveforms(ids);}catch(error){rawDeleteError=error;}
      renderEchoHistory();renderEchoQualitySummary();renderEchoCalibration();
      updateMultiAngleUI("پوشه حذف شد؛ می‌توانی آزمایش تازه‌ای شروع کنی.");
      $("echoStatus").textContent=rawDeleteError
        ?"اطلاعات پوشه از تاریخچه حذف شد، اما حذف برخی فایل‌های موج خام ناموفق بود: "+rawDeleteError.message+"؛ خروجی پشتیبان را بررسی کن."
        :"پوشه و ثبت‌های وابسته حذف شدند؛ فایل‌های موج خام آن نیز پاک شدند.";
    }
  });
  const pulseCountControl=$("echoPulseCount");
  if(pulseCountControl){
    const savedCount=Math.max(3,Math.min(10,Number(state.echoPulseCount)||5));
    pulseCountControl.value=String(savedCount);state.echoPulseCount=savedCount;
    pulseCountControl.addEventListener("change",()=>{
      const previous=Math.max(3,Math.min(10,Number(state.echoPulseCount)||5));
      state.echoPulseCount=Math.max(3,Math.min(10,Number(pulseCountControl.value)||5));
      if(!save()){state.echoPulseCount=previous;pulseCountControl.value=String(previous);$("echoStatus").textContent="تنظیم تعداد پالس ذخیره نشد؛ مقدار قبلی حفظ شد.";return;}
      $("echoStatus").textContent="تعداد پالس برای ثبت‌های بعدی روی "+state.echoPulseCount+" تنظیم شد.";
    });
  }
  const folderInput=$("echoFolderName");
  if(folderInput){
    const current=currentEchoScans().slice(-1)[0];
    folderInput.value=current?.folderName||"آزمایش جدید";
  }
  async function renderEchoCalibration(){
    const host=$("echoCalibrationReport");if(!host)return;
    const reference=state.echoCalibrationReference;
    const scans=Array.isArray(state.echoScans)?state.echoScans:[];
    const latest=scans.filter(scan=>scan&&!scan.archivedAt).slice(-1)[0];
    if(!reference){host.textContent="هنوز ثبت مرجع انتخاب نشده است. ابتدا یک ثبت با تعداد پالس انتخاب‌شده و گوشی ثابت بگیر و سپس آن را به‌عنوان مرجع ذخیره کن.";return;}
    const refSummary=window.ELIEEchoCalibration?.summarize(reference);
    if(!refSummary){host.textContent="ثبت مرجع اطلاعات کافی ندارد؛ حداقل سه پالس معتبر لازم است. یک ثبت تازه بگیر و مرجع را دوباره تعیین کن.";return;}
    const refLine="مرجع: جهت "+refSummary.angle+" · میانگین RMS "+refSummary.meanRms.toFixed(6)+" · SNR "+refSummary.meanSnr.toFixed(1)+" dB";
    if(!latest||latest.timestamp===reference.timestamp){host.textContent=refLine+"\nبرای مقایسه، یک ثبت دیگر از همان جهت و با همان تنظیمات بگیر.";return;}
    const result=window.ELIEEchoCalibration?.compare(reference,latest);
    if(!result||!result.valid){host.textContent=refLine+"\nآخرین ثبت: "+(result?.reason||"قابل مقایسه نیست.");return;}
    let report=refLine+"\nتکرارپذیری شاخص‌های ضبط: "+result.score+"٪ · تغییر میانگین RMS: "+result.rmsDrift.toFixed(1)+"٪ · تغییر SNR: "+result.snrDrift.toFixed(1)+" dB"+(result.delayDrift===null?"":" · تغییر تأخیر کاندیدا: "+result.delayDrift.toFixed(2)+" ms");
    if(reference.rawDataId&&latest.rawDataId&&reference.rawDataId!==latest.rawDataId){
      host.textContent=report+"\nدر حال مقایسه شکل موج خام پالس‌های ثبت‌شده...";
      try{
        const captures=await readEchoWaveforms();
        const refCapture=captures.find(item=>item.id===reference.rawDataId),curCapture=captures.find(item=>item.id===latest.rawDataId);
        if(refCapture&&curCapture){
          refCapture.pulseQuality=reference.pulseQuality||refCapture.metadata?.pulseQuality;
          curCapture.pulseQuality=latest.pulseQuality||curCapture.metadata?.pulseQuality;
          refCapture.pulseDiagnostics=reference.pulseDiagnostics;
          curCapture.pulseDiagnostics=latest.pulseDiagnostics;
          refCapture.sampleRate=reference.sampleRate;curCapture.sampleRate=latest.sampleRate;
          refCapture.angle=reference.angle;curCapture.angle=latest.angle;
          refCapture.audioSettings=reference.audioSettings;curCapture.audioSettings=latest.audioSettings;
          const wave=window.ELIEEchoCalibration.compareWaveforms(refCapture,curCapture);
          report+="\n"+(wave.valid?"شباهت الگوی شکل موج خام: "+wave.score+"٪ ("+wave.pulses.length+" جفت پالس)":"مقایسه موج خام انجام نشد: "+wave.reason);
          if(wave.valid)report+="\n"+wave.note;
        }else report+="\nموج خام یکی از دو ثبت در حافظه پیدا نشد؛ فقط شاخص‌های خلاصه مقایسه شدند.";
      }catch(error){report+="\nخواندن موج خام ناموفق بود؛ فقط شاخص‌های خلاصه مقایسه شدند.";}
    }else report+="\nشناسه موج خام برای یکی از ثبت‌ها موجود نیست؛ مقایسه شکل موج خام ممکن نیست.";
    host.textContent=report+"\n"+result.note;
  }
  $("echoSetReference")?.addEventListener("click",()=>{
    const latest=(state.echoScans||[]).filter(scan=>scan&&!scan.archivedAt).slice(-1)[0];
    if(!latest){$("echoCalibrationReport").textContent="ابتدا یک ثبت با تعداد پالس انتخاب‌شده انجام بده.";return;}
    if(!window.ELIEEchoCalibration?.summarize(latest)){$("echoCalibrationReport").textContent="این ثبت حداقل سه پالس معتبر برای مرجع ندارد.";return;}
    const previousReference=state.echoCalibrationReference;
    state.echoCalibrationReference={timestamp:latest.timestamp,rawDataId:latest.rawDataId,angle:latest.angle,sampleRate:latest.sampleRate,audioSettings:latest.audioSettings,pulseDiagnostics:latest.pulseDiagnostics,pulseQuality:latest.pulseQuality,echoMetrics:latest.echoMetrics};
    if(!save()){state.echoCalibrationReference=previousReference;$("echoCalibrationReport").textContent="مرجع ذخیره نشد؛ حافظه محلی کافی نیست. خروجی پشتیبان بگیر و دوباره تلاش کن.";return;}
    renderEchoCalibration();
    $("echoStatus").textContent="ثبت اخیر به‌عنوان مرجع کالیبراسیون ذخیره شد.";
  });
  $("echoClearReference")?.addEventListener("click",()=>{
    if(!confirm("مرجع کالیبراسیون حذف شود؟ تاریخچه اسکن‌ها و موج‌های خام دست‌نخورده می‌مانند."))return;
    const previousReference=state.echoCalibrationReference;
    state.echoCalibrationReference=null;
    if(!save()){state.echoCalibrationReference=previousReference;$("echoStatus").textContent="پاک‌کردن مرجع ذخیره نشد؛ حافظه محلی کافی نیست.";return;}
    renderEchoCalibration();
    $("echoStatus").textContent="مرجع کالیبراسیون پاک شد؛ تاریخچه آزمایش‌ها حفظ شده است.";
  });
  function resetMultiAngleScan(){
    // A new experiment must not inherit any previous scan's signal or direction data.
    const previousSession=activeEchoSessionId,previousActiveSession=state.activeEchoSessionId;
    const previousIndex=multiAngleIndex,previousResults=multiAngleResults.slice(),previousDelayed=multiAngleDelayedResults.slice();
    const previousEchoReference=echoReference,previousAdvancedReference=echoAdvancedReference;
    const previousArchived=currentEchoScans().map(scan=>scan.archivedAt);
    multiAngleIndex=0;
    multiAngleResults.fill(null);
    multiAngleDelayedResults.fill(null);
    echoReference=null;
    echoAdvancedReference=null;
    // Archive the previous session instead of deleting its metadata or raw waveform references.
    const archivedAt=new Date().toISOString();
    state.echoScans.forEach(scan=>{if(scan&&scan.sessionId===activeEchoSessionId)scan.archivedAt=archivedAt;});
    activeEchoSessionId="echo-session-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7);
    state.activeEchoSessionId=activeEchoSessionId;
    if(!save()){
      activeEchoSessionId=previousSession;state.activeEchoSessionId=previousActiveSession;
      multiAngleIndex=previousIndex;multiAngleResults.splice(0,multiAngleResults.length,...previousResults);
      multiAngleDelayedResults.splice(0,multiAngleDelayedResults.length,...previousDelayed);
      echoReference=previousEchoReference;echoAdvancedReference=previousAdvancedReference;
      currentEchoScans().forEach((scan,index)=>scan.archivedAt=previousArchived[index]);
      $("echoStatus").textContent="آزمایش تازه شروع نشد؛ تغییرات بایگانی در حافظه محلی ذخیره نشدند. داده‌های قبلی دست‌نخورده باقی ماندند.";
      return;
    }
    if($("echoFolderName"))$("echoFolderName").value="آزمایش جدید";
    renderEchoHistory();
    renderEchoQualitySummary();
    renderEchoCalibration();
    rockLastValues=Array(12).fill(0);
    rockLastStability=0;
    const profile=$("echoProfile");
    if(profile){const ctx=profile.getContext("2d");if(ctx)ctx.clearRect(0,0,profile.width,profile.height);}
    const map=$("eaMap"),mapCtx=map&&map.getContext("2d");
    if(mapCtx)mapCtx.clearRect(0,0,map.width,map.height);
    ["eaMulti","eaChange","eaAnomaly","eaBands","eaConfidence"].forEach(id=>{const node=$(id);if(node)node.textContent="در انتظار ثبت جدید";});
    const notice=$("eaNotice");if(notice)notice.textContent="آزمایش قبلی بایگانی شد و حذف نشده است. نتایج فقط پس از ثبت پالس‌های آزمایش جدید نمایش داده می‌شوند.";
    const diagnostics=$("eaDiagnostics");if(diagnostics)diagnostics.textContent="پس از ثبت جهت اول، جزئیات هر پالس اینجا نمایش داده می‌شود.";
    const meter=$("echoMeterFill");if(meter)meter.style.width="0%";
    const bins=$("rockTimeBins");if(bins)bins.innerHTML="";
    drawRockSection(rockLastValues,rockLastStability);
    updateMultiAngleUI("جهت ۱ از ۵ · گوشی را روبه‌روی سنگ ثابت کن و ثبت با تعداد پالس انتخاب‌شده را آغاز کن.");
    $("echoReadout").textContent="آزمایش تازه آماده است؛ هیچ داده‌ای از اسکن قبلی استفاده نمی‌شود.";
    $("echoStatus").textContent="آماده ثبت جهت اول.";
  }
  function finishPartialMultiAngleScan(){
    const valid=multiAngleResults.filter(hasMeasuredValue);
    const count=valid.length;
    multiAngleIndex=multiAngleCount;
    const statusText=count
      ? "اسکن با "+count+" جهت ثبت‌شده پایان یافت. بخش‌های فاقد اندازه‌گیری در مدل سه‌بعدی نامشخص می‌مانند؛ هیچ داده‌ای برای آن‌ها حدس زده نمی‌شود."
      : "اسکن بدون داده جهت‌دار پایان یافت؛ مدل فقط هندسه نمایشی سنگ‌ها را نشان می‌دهد.";
    $("echoStatus").textContent=statusText;
    updateMultiAngleUI(statusText);
    renderEchoQualitySummary();
    drawRockSection(rockLastValues,rockLastStability);
  }
  function skipMultiAngleDirection(){
    if(multiAngleIndex>=multiAngleCount)return;
    multiAngleIndex++;
    if(multiAngleIndex>=multiAngleCount){finishPartialMultiAngleScan();return;}
    updateMultiAngleUI("جهت "+(multiAngleIndex+1)+" از "+multiAngleCount+" · جهت قبلی رد شد؛ فقط در صورت دسترسی ثبت بگیر یا اسکن را با داده‌های فعلی پایان بده.");
    $("echoStatus").textContent="جهت فعلی رد شد؛ داده‌ای برای آن ثبت نمی‌شود.";
    renderEchoQualitySummary();
  }
  $("echoMicRefresh")?.addEventListener("click",()=>refreshEchoAudioInputs(true));
  $("echoMicTest")?.addEventListener("click",toggleEchoMicTest);
  $("echoMicSelect")?.addEventListener("change",event=>selectEchoMicrophone(event.target.value));
  $("multiAngleReset")?.addEventListener("click",resetMultiAngleScan);
  $("echoExportRaw")?.addEventListener("click",exportEchoRawJson);
  $("echoExportCsv")?.addEventListener("click",exportEchoDiagnosticsCsv);
  $("multiAngleSkip")?.addEventListener("click",skipMultiAngleDirection);
  $("multiAngleFinish")?.addEventListener("click",finishPartialMultiAngleScan);
  renderEchoCalibration();

  function analyzeAdvancedEcho(reference,current){
    const a=reference.traces||[], b=current.traces||[];
    const n=Math.min(a.length,b.length);
    const all=[...a,...b].flat().filter(v=>Number.isFinite(v)&&v>=0);
    const peak=Math.max(0,...all);
    const floor=Math.max(peak*0.01,1e-6);
    const rms=trace=>{
      const values=(trace||[]).filter(v=>Number.isFinite(v));
      if(!values.length)return 0;
      return Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
    };
    const pulseDeltas=[], baseLevels=[], targetLevels=[];
    for(let i=0;i<n;i++){
      const av=a[i]||[],bv=b[i]||[],m=Math.min(av.length,bv.length);
      const ar=rms(av.slice(0,m)),br=rms(bv.slice(0,m));
      baseLevels.push(ar);targetLevels.push(br);
      const denom=Math.max(ar,br,floor);
      pulseDeltas.push(denom>0?(br-ar)/denom*100:0);
    }
    const signedMean=pulseDeltas.length?pulseDeltas.reduce((s,v)=>s+v,0)/pulseDeltas.length:0;
    const absMean=pulseDeltas.length?pulseDeltas.reduce((s,v)=>s+Math.abs(v),0)/pulseDeltas.length:0;
    const cv=values=>{
      if(values.length<2)return 1;
      const mean=values.reduce((s,v)=>s+v,0)/values.length;
      if(mean<=floor)return 1;
      const variance=values.reduce((s,v)=>s+(v-mean)**2,0)/values.length;
      return Math.sqrt(variance)/mean;
    };
    const stability=Math.max(0,Math.min(100,Math.round(100*(1-Math.min(1,(cv(baseLevels)+cv(targetLevels))/2)))));
    const bins=12,map=[];
    for(let k=0;k<bins;k++){
      let d=0,c=0;
      for(let i=0;i<n;i++){
        const av=a[i]||[],bv=b[i]||[],m=Math.min(av.length,bv.length);
        const lo=Math.floor(k*m/bins),hi=Math.max(lo+1,Math.floor((k+1)*m/bins));
        for(let j=lo;j<Math.min(hi,m);j++){d+=Math.abs(bv[j]-av[j]);c++;}
      }
      map.push(c?d/c:0);
    }
    drawRockSection(map,stability);
    const max=Math.max(0,...map),canvas=$("eaMap"),ctx=canvas&&canvas.getContext("2d");
    if(ctx){
      ctx.clearRect(0,0,canvas.width,canvas.height);
      map.forEach((v,i)=>{
        const ratio=max>floor?v/max:0,h=ratio*70;
        ctx.fillStyle="hsl("+(190-ratio*150)+",75%,55%)";
        ctx.fillRect(i*25+2,100-h,20,h);
      });
    }
    const sorted=map.map((v,i)=>({v,i})).sort((x,y)=>y.v-x.v);
    const anomaly=max>floor&&sorted[0]&&sorted[0].v>floor?("بازه "+(sorted[0].i+1)+" از ۱۲"):"تغییر مشخصی دیده نشد";
    const bandNames=["ابتدای پالس","میانه پالس","انتهای پالس"],bands=[];
    for(let k=0;k<3;k++){
      const lo=Math.floor(k/3*map.length),hi=Math.floor((k+1)/3*map.length);
      const vals=map.slice(lo,hi),v=vals.reduce((s,x)=>s+x,0)/Math.max(1,vals.length);
      bands.push(bandNames[k]+": "+(max>floor?(v/max*100).toFixed(0):"0")+"٪");
    }
    $("eaMulti").textContent=n+" پالس · اختلاف متقارن میانگین "+absMean.toFixed(1)+"٪";
    $("eaChange").textContent=(signedMean>0?"+":"")+signedMean.toFixed(1)+"٪ تغییر متقارن";
    $("eaAnomaly").textContent=anomaly;
    $("eaBands").textContent=bands.join(" | ");
    $("eaConfidence").textContent=stability+"٪ پایداری ثبت‌ها";
    $("eaNotice").textContent="این مقایسه فقط اختلاف دو ثبت مرجع و فعلی را در پنجره‌های زمانی نشان می‌دهد؛ پایداری از پراکندگی پالس‌های معتبر ثبت‌شده محاسبه می‌شود، نه تکرارپذیری بین روزها و نه احتمال وجود حفره. صدای مستقیم بلندگو و بازتاب محیط از هم جدا نشده‌اند.";
    return {signedMean,absMean,stability,pulseDeltas};
  }


  // Native WebGL 3D rock renderer. Signal bins remain temporal evidence.
  let rockAngle=0,rockPitch=-0.18,rockZoom=1,rockLastValues=Array(12).fill(0),rockLastStability=0,rockPointer=null,rockPointers=new Map(),rockPinch=null;
  function drawRockSection(values,stability){
    rockLastValues=Array.isArray(values)?values.slice(0,12):Array(12).fill(0);
    rockLastStability=Number(stability)||0;
    // Never paint raw microphone loudness as an interior anomaly. A direction is
    // eligible for a surface marker only when several delayed-template candidates
    // survived basic recording-quality checks. This is still not subsurface imaging.
    const eligibleDelayed=multiAngleDelayedResults.map((value,index)=>{
      if(!hasMeasuredValue(value)||Number(value)<=0)return null;
      const scan=currentEchoScans().slice().reverse().find(item=>item.directionAccepted===true&&Number(item.angle)===index+1);
      if(!scan)return null;
      const pulses=Array.isArray(scan.pulseDiagnostics)?scan.pulseDiagnostics:[];
      const diagnostics=Array.isArray(scan.echoMetrics)?scan.echoMetrics:[];
      const quality=window.ELIEEchoCalibration?.evaluatePulses(pulses);
      const accepted=quality?.acceptedIndices||[];
      const acceptedPulses=accepted.map(index=>pulses[index]).filter(Boolean);
      const resolved=accepted.filter(index=>diagnostics[index]?.resolved===true).length;
      const avgSnr=acceptedPulses.length?acceptedPulses.reduce((sum,item)=>sum+(Number(item.snrDb)||0),0)/acceptedPulses.length:0;
      const stable=acceptedPulses.filter(item=>item.motionStable===true).length;
      // Pulse count is user-selectable. Only directions with at least three
      // accepted, stable, delayed-correlation candidates remain eligible; this
      // is still a temporal indicator, not a spatially localized rock finding.
      return accepted.length>=3&&resolved>=3&&avgSnr>=6&&stable>=3?Number(value):null;
    });
    const measuredAngles=eligibleDelayed.filter(value=>value!==null);
    const angleMean=measuredAngles.length?measuredAngles.reduce((sum,v)=>sum+v,0)/measuredAngles.length:0;
    const angleDisplay=eligibleDelayed.map(value=>value!==null&&angleMean>0
      ?Math.max(0,Math.min(100,50+((value-angleMean)/angleMean)*50)):null);
    window.ELIRock3D?.render(rockLastValues,rockLastStability,rockAngle,rockPitch,rockZoom,angleDisplay);
    const spatialReport=window.ELIEchoSpatial?.collect(currentEchoScans());
    const spatialPoints=spatialReport?.points||[];
    window.ELIRock3D?.setSpatialEvidence(spatialPoints);
    const uncertaintyValues=spatialPoints.map(point=>Number(point.uncertaintyMeters)).filter(value=>Number.isFinite(value)&&value>0);
    const uncertaintyText=uncertaintyValues.length
      ?" · عدم‌قطعیت مختصات: "+Math.min(...uncertaintyValues).toFixed(3)+" تا "+Math.max(...uncertaintyValues).toFixed(3)+" متر"
      :" · عدم‌قطعیت مکانی قابل محاسبه نیست";
    const bins=$("rockTimeBins");
    if(bins) bins.innerHTML=rockLastValues.map((v,i)=>'<span title="بازه '+(i+1)+' · '+Number(v).toFixed(1)+'٪" style="height:'+Math.max(3,Math.min(100,Number(v)||0))+'%"></span>').join("");
    const label=$("rockAnomalyLabel");
    if(label)label.textContent=(spatialReport?.status||"مختصات فضایی معتبر در دسترس نیست؛ مدل داخلی فقط شماتیک است.")+uncertaintyText+" شاخص‌های فعلی گوشی به‌تنهایی مکان سه‌بعدی بازتاب را تعیین نمی‌کنند.";
  }
  function changeRockZoom(delta){rockZoom=Math.max(.55,Math.min(2.4,rockZoom+delta));drawRockSection(rockLastValues,rockLastStability);}
  function resetRockView(){rockAngle=0;rockPitch=-.18;rockZoom=1;drawRockSection(rockLastValues,rockLastStability);}
  function initRockControls(){
    const canvas=$("eaRockSection");if(!canvas||canvas.dataset.controlsReady)return;
    canvas.dataset.controlsReady="1";canvas.style.touchAction="none";
    canvas.addEventListener("pointerdown",e=>{
      canvas.setPointerCapture(e.pointerId);
      rockPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(rockPointers.size===2){
        const points=[...rockPointers.values()];
        rockPinch={distance:Math.max(1,Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)),zoom:rockZoom};
        rockPointer=null;
      }else if(rockPointers.size===1){rockPointer={x:e.clientX,y:e.clientY,id:e.pointerId};}
    });
    canvas.addEventListener("pointermove",e=>{
      if(!rockPointers.has(e.pointerId))return;
      rockPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(rockPointers.size>=2&&rockPinch){
        const points=[...rockPointers.values()];
        const distance=Math.max(1,Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y));
        rockZoom=Math.max(.55,Math.min(2.4,rockPinch.zoom*distance/rockPinch.distance));
        drawRockSection(rockLastValues,rockLastStability);return;
      }
      if(!rockPointer||rockPointer.id!==e.pointerId)return;
      rockAngle+=(e.clientX-rockPointer.x)*.027;
      rockPitch=Math.max(-1.55,Math.min(1.55,rockPitch+(e.clientY-rockPointer.y)*.027));
      rockPointer={x:e.clientX,y:e.clientY,id:e.pointerId};drawRockSection(rockLastValues,rockLastStability);
    });
    const finish=e=>{
      if(e&&e.pointerId!==undefined)rockPointers.delete(e.pointerId);
      rockPinch=null;rockPointer=null;
      if(rockPointers.size===1){const [id,p]=[...rockPointers.entries()][0];rockPointer={x:p.x,y:p.y,id};}
    };
    canvas.addEventListener("pointerup",finish);canvas.addEventListener("pointercancel",finish);canvas.addEventListener("lostpointercapture",finish);
    canvas.addEventListener("wheel",e=>{e.preventDefault();changeRockZoom(e.deltaY < 0 ? 0.07 : -0.07);},{passive:false});
    $("rockZoomIn")?.addEventListener("click",()=>changeRockZoom(.12));
    $("rockZoomOut")?.addEventListener("click",()=>changeRockZoom(-.12));
    $("rockReset")?.addEventListener("click",resetRockView);
    drawRockSection(rockLastValues,rockLastStability);
  }

  function analyzeSingleEcho(capture){
    // Fail closed: if the calibration module is unavailable or returns malformed
    // indices, do not silently treat all captured pulses as valid.
    const evaluatedQuality=window.ELIEEchoCalibration?.evaluatePulses(capture.pulseDiagnostics);
    const sourceQuality=evaluatedQuality&&typeof evaluatedQuality==="object"?evaluatedQuality:null;
    const validIndices=Array.isArray(sourceQuality?.acceptedIndices)
      ?[...new Set(sourceQuality.acceptedIndices.filter(index=>Number.isInteger(index)&&index>=0&&index<(capture.pulseDiagnostics||[]).length))].sort((a,b)=>a-b)
      :[];
    const pulseQuality={
      ...(sourceQuality||{}),
      pulses:Array.isArray(sourceQuality?.pulses)?sourceQuality.pulses:[],
      acceptedIndices:validIndices,
      acceptedCount:validIndices.length,
      rejectedCount:Math.max(0,(capture.pulseDiagnostics||[]).length-validIndices.length),
      usable:sourceQuality?.usable===true&&validIndices.length>=3,
      summary:sourceQuality?.summary||(sourceQuality
        ?"خروجی ارزیابی کیفیت ناقص است؛ برای جلوگیری از نتیجه گمراه‌کننده، این ثبت قابل تحلیل نیست."
        :"ماژول کالیبراسیون کیفیت در دسترس نیست؛ هیچ پالسی معتبر فرض نشد.")
    };
    capture.pulseQuality=pulseQuality;
    const keep=validIndices;
    const qualityUsable=pulseQuality.usable;
    const pick=list=>keep.map(i=>list&&list[i]).filter(v=>v!==undefined&&v!==null&&Number.isFinite(Number(v))).map(Number);
    const traces=keep.map(i=>(capture.traces||[])[i]).filter(Boolean);
    const pulseLevels=pick(capture.values);
    const rawPulseLevels=pick(capture.rawLevels);
    const mean=qualityUsable&&pulseLevels.length>=3?pulseLevels.reduce((s,v)=>s+v,0)/pulseLevels.length:null;
    const rawMean=qualityUsable&&rawPulseLevels.length>=3?rawPulseLevels.reduce((s,v)=>s+v,0)/rawPulseLevels.length:null;
    const variance=rawMean!==null?rawPulseLevels.reduce((s,v)=>s+(v-rawMean)**2,0)/Math.max(1,rawPulseLevels.length):0;
    const rawCv=rawMean!==null&&rawMean>1e-5?Math.sqrt(variance)/rawMean:null;
    const stability=rawCv===null?null:Math.max(0,Math.min(100,Math.round(100*(1-Math.min(1,rawCv)))));
    const bins=12,map=[];
    for(let k=0;k<bins;k++){
      let total=0,count=0;
      traces.forEach(trace=>{
        const lo=Math.floor(k*trace.length/bins),hi=Math.max(lo+1,Math.floor((k+1)*trace.length/bins));
        for(let j=lo;j<Math.min(hi,trace.length);j++){total+=Math.abs(trace[j]||0);count++;}
      });
      map.push(count?total/count:0);
    }
    // Bars are relative time windows only. They are never mapped to positions inside the rock.
    const peak=Math.max(1e-8,...map), normalized=map.map(v=>Math.max(0,Math.min(100,v/peak*100)));
    drawRockSection(normalized,stability);
    const canvas=$("eaMap"),ctx=canvas&&canvas.getContext("2d");
    if(ctx){
      ctx.clearRect(0,0,canvas.width,canvas.height);
      map.forEach((v,i)=>{
        const level=peak>1e-8?Math.max(0,Math.min(100,v/peak*100)):0;
        const h=level*.7;
        ctx.fillStyle="#4aa9c5";
        ctx.fillRect(i*25+2,100-h,20,h);
      });
    }
    const bandNames=["ابتدای بازه زمانی","میانه بازه زمانی","انتهای بازه زمانی"],bands=[];
    for(let k=0;k<3;k++){
      const vals=normalized.slice(k*4,(k+1)*4);
      bands.push(bandNames[k]+": "+(vals.reduce((s,v)=>s+v,0)/Math.max(1,vals.length)).toFixed(0)+"٪ نسبی");
    }
    const clipRate=Number(capture.clipRate)||0;
    $("eaMulti").textContent=traces.length+" از "+(capture.pulseDiagnostics||[]).length+" پالس · میانگین قله ثانویه همبستگی "+(mean===null?"نامشخص":mean.toFixed(5));
    $("eaChange").textContent=rawCv===null
      ?"ثبات سطح خام نامشخص · سیگنال نزدیک کف نویز است"
      : "پراکندگی سطح خام "+(capture.pulseDiagnostics||[]).length+" پالس "+(rawCv*100).toFixed(1)+"٪";
    $("eaAnomaly").textContent="مکان ناهنجاری قابل تعیین نیست؛ این نمودار فقط زمان را نشان می‌دهد.";
    $("eaBands").textContent=bands.join(" | ");
    $("eaConfidence").textContent=stability===null?"ثبات قابل محاسبه نیست · سیگنال ضعیف یا نزدیک کف نویز":"ثبات نسبی سطح خام "+(capture.pulseDiagnostics||[]).length+" پالس "+stability+"٪";
    const sampleRate=Number(capture.sampleRate)||0;
    const audioSettings=capture.audioSettings||{};
    const metrics=keep.map(i=>(capture.echoMetrics||[])[i]).filter(Boolean);
    const resolved=metrics.filter(item=>item&&item.resolved);
    const avgDirect=metrics.length?metrics.reduce((sum,item)=>sum+(Number(item.direct)||0),0)/metrics.length:0;
    const avgDelay=resolved.length?resolved.reduce((sum,item)=>sum+Number(item.delayMs||0),0)/resolved.length:null;
    const noiseLevels=pick(capture.noiseLevels);
    const peakLevels=pick(capture.peakLevels);
    const pulseDiagnostics=Array.isArray(capture.pulseDiagnostics)?capture.pulseDiagnostics:[];
    const noiseMean=noiseLevels.length?noiseLevels.reduce((sum,v)=>sum+v,0)/noiseLevels.length:0;
    const peakMean=peakLevels.length?peakLevels.reduce((sum,v)=>sum+v,0)/peakLevels.length:0;
    $("eaNotice").textContent="نرخ نمونه‌برداری: "+(sampleRate?sampleRate+" Hz":"نامشخص")+" · برش کلی میکروفون: "+(clipRate*100).toFixed(2)+"٪ · RMS سیگنال پس از کسر کف نویز: "+(rawMean===null?"نامشخص":rawMean.toFixed(6))+" · RMS کف نویز: "+noiseMean.toFixed(6)+" · میانگین قله: "+peakMean.toFixed(5)+" · همبستگی مسیر مستقیم: "+avgDirect.toFixed(3)+" · قله ثانویه همبستگیِ کاندیدا: "+resolved.length+" از "+metrics.length+" پالس"+(avgDelay===null?"":" · تأخیر نسبی "+avgDelay.toFixed(2)+" ms")+". این‌ها شاخص کیفیت ضبط‌اند؛ بازتاب واقعی یا عمق سنگ را اثبات نمی‌کنند.";
    const trackSettings=audioSettings&&Object.keys(audioSettings).length?Object.entries(audioSettings).filter(([key])=>["sampleRate","channelCount","echoCancellation","noiseSuppression","autoGainControl"].includes(key)).map(([key,value])=>key+"="+value).join(" · "):"تنظیمات سخت‌افزاری میکروفون گزارش نشد";
    const pulseLines=pulseDiagnostics.map((item,index)=>{
      const q=pulseQuality.pulses[index]||{};
      return "پالس "+item.pulse+": "+(q.status||item.quality)+" | سیگنال "+Number(item.signalRms).toFixed(5)+" | نویز "+Number(item.noiseRms).toFixed(5)+" | SNR "+Number(item.snrDb).toFixed(1)+" dB | قله "+Number(item.peak).toFixed(3)+" | اشباع "+(Number(item.clipRate)*100).toFixed(2)+"٪ | هم‌ترازی "+Number(item.captureStartOffsetMs).toFixed(1)+"ms ("+item.timingSource+")"+(q.reasons?.length?" | علت رد: "+q.reasons.join("، "):"")+(q.warnings?.length?" | هشدار: "+q.warnings.join("، "):"");
    }).join("\n");
    const diag=$("eaDiagnostics");if(diag)diag.textContent="تنظیمات ورودی: "+trackSettings+"\n"+pulseQuality.summary+"\nتفسیر: SNR فقط نسبت سطح پنجره فعال به کف نویز است؛ معیار تشخیص جسم نیست. پالس‌های ردشده در میانگین این جهت وارد نمی‌شوند.\n"+(pulseLines||"جزئیات پالس در دسترس نیست.");
    return {mean,rawMean,stability,rawCv,normalized,clipRate,audioSettings,pulseQuality,usable:qualityUsable};
  }
  function findDuplicateEchoDirection(orientation){
    const current=echoOrientationQuaternion(orientation);
    if(!current)return null;
    const prior=currentEchoScans().filter(scan=>scan&&scan.directionAccepted!==false&&echoOrientationDifferenceDegrees(orientation,scan.orientation)!==null);
    for(const scan of prior){
      const difference=echoOrientationDifferenceDegrees(orientation,scan.orientation);
      if(difference!==null&&difference<12)return Number(scan.angle)||null;
    }
    return null;
  }
  async function echoStage(){
    if(echoCaptureBusy)return;
    echoCaptureBusy=true;
    if(echoMicTestActive)stopEchoMicTest();
    if(multiAngleIndex>=multiAngleCount){$("echoStatus").textContent="اسکن پایان یافته است؛ برای ثبت تازه، اسکن چندجهته را از نو شروع کن.";return;}
    const echoHistoryBytes=new Blob([JSON.stringify(state.echoScans||[])]).size;
    if((state.echoScans||[]).length>=300||echoHistoryBytes>=2000000){$("echoStatus").textContent="ظرفیت ایمن تاریخچه به سقف ۳۰۰ ثبت یا ۲ مگابایت اطلاعات رسیده است. ابتدا خروجی JSON/CSV بگیر و پوشه‌های غیرضروری را با تأیید خودت حذف کن؛ هیچ ثبت قدیمی خودکار پاک نمی‌شود.";return;}
    const a=$("echoBaseline"),b=$("echoTarget");if(a)a.disabled=true;if(b)b.disabled=true;
    try{
      $("echoStatus").textContent="میکروفون و بلندگو در حال آماده‌سازی...";
      const motionReady=await prepareMotionSensor();
      if(motionReady)$("echoStatus").textContent="حسگر حرکت آماده است؛ گوشی را ثابت نگه دار.";
      const orientation=await captureEchoOrientation();
      const selectedPulseCount=Math.max(3,Math.min(10,Number(state.echoPulseCount)||5));
      $("echoReadout").textContent="ثبت چندپالسی آغاز شد: "+selectedPulseCount+" پالس در همین نوبت و بدون کلیک مجدد.";
      drawEchoProfile([]);
      const capture=await captureEchoLevel(progress=>{
        $("echoStatus").textContent="ثبت خودکار پالس "+progress.completed+" از "+progress.total+(progress.attempt>1?" · تلاش "+progress.attempt+" از "+progress.totalAttempts:" ")+" · گوشی را ثابت نگه دار؛ برای پالس بعدی کلیک نکن.";
        $("echoReadout").textContent="در حال ثبت "+progress.completed+" از "+progress.total+" پالس"+(progress.attempt>1?" · تلاش "+progress.attempt+" از "+progress.totalAttempts:" ")+" در همین جهت؛ "+(progress.diagnostic?.quality||"در حال ارزیابی کیفیت")+".";
        drawEchoProfile(progress.traces);
        const meter=$("echoMeterFill");if(meter)meter.style.width=Math.round(progress.completed/progress.total*100)+"%";
      });
      capture.pulseQuality=window.ELIEEchoCalibration?.evaluatePulses(capture.pulseDiagnostics)||null;
      if(!Array.isArray(state.echoScans))state.echoScans=[];
      const scanTimestamp=new Date().toISOString();
      const rawDataId="echo-"+Date.now()+"-"+Math.random().toString(36).slice(2,8);
      let rawDataSaved=false;
      try {
        await saveEchoWaveforms(rawDataId,capture.rawWaveforms,{timestamp:scanTimestamp,angle:multiAngleIndex+1,sampleRate:capture.sampleRate,pulseCount:capture.rawWaveforms.length,audioSettings:capture.audioSettings,orientation,pulseQuality:capture.pulseQuality});
        rawDataSaved=true;
      } catch(storageError) { console.warn("ELI raw waveform storage:",storageError); }
      const pulseGateUsable=capture.pulseQuality?.usable===true&&Number(capture.pulseQuality?.acceptedCount)>=3;
      const duplicateOf=pulseGateUsable?findDuplicateEchoDirection(orientation):null;
      const scanRecord={timestamp:scanTimestamp,sessionId:activeEchoSessionId,folderName:String($("echoFolderName")?.value||"آزمایش بدون نام").trim().slice(0,40)||"آزمایش بدون نام",pulseCount:capture.rawWaveforms.length,angle:multiAngleIndex+1,orientation,rawDataId,rawDataSaved,values:capture.values,rawLevels:capture.rawLevels,noiseLevels:capture.noiseLevels,peakLevels:capture.peakLevels,traces:capture.traces,motionFlags:capture.motionFlags,echoMetrics:capture.echoMetrics,pulseDiagnostics:capture.pulseDiagnostics,pulseQuality:capture.pulseQuality,clipRate:capture.clipRate,sampleRate:capture.sampleRate,audioSettings:capture.audioSettings,directionAccepted:!duplicateOf&&pulseGateUsable,directionDuplicateOf:duplicateOf};
      state.echoScans.push(scanRecord);
      const scanHistorySaved=save();
      drawEchoProfile(capture.traces);
      if(duplicateOf){
        $("echoReadout").textContent="ثبت خام ذخیره شد، اما جهت گوشی به جهت "+duplicateOf+" نزدیک است؛ این ثبت جهت مستقل محسوب نمی‌شود.";
        $("echoStatus").textContent="جهت تکراری تشخیص داده شد. گوشی را واقعاً به سمت دیگری بچرخان و همین جهت "+(multiAngleIndex+1)+" را دوباره ثبت کن. داده خام این تلاش در تاریخچه باقی ماند.";
        renderEchoHistory();
        renderEchoQualitySummary();
        updateMultiAngleUI("جهت "+(multiAngleIndex+1)+" از "+multiAngleCount+" هنوز تکمیل نشده است؛ ثبت قبلی به علت شباهت وضعیت گوشی پذیرفته نشد.");
        return;
      }
      if(!pulseGateUsable){
        multiAngleResults[multiAngleIndex]=null;
        multiAngleDelayedResults[multiAngleIndex]=null;
        $("echoReadout").textContent="این ثبت برای تحلیل پذیرفته نشد: "+(capture.pulseQuality?.summary||"ارزیابی کیفیت پالس در دسترس نیست.")+" شکل موج خام برای بررسی در تاریخچه نگه داشته شد؛ جهت "+(multiAngleIndex+1)+" هنوز تکمیل نشده است.";
        $("echoStatus").textContent="کیفیت ضبط کافی نبود؛ میکروفون، صدای محیط و اتصال هندزفری را بررسی کن و همین جهت را دوباره ثبت کن.";
        renderEchoHistory();
        renderEchoQualitySummary();
        updateMultiAngleUI("جهت "+(multiAngleIndex+1)+" از "+multiAngleCount+" تکمیل نشده است؛ حداقل ۳ پالس معتبر لازم است. جهت گوشی را تغییر نده و دوباره ثبت کن.");
        return;
      }
      const result=analyzeSingleEcho(capture);
      const stableCount=capture.motionFlags.filter(value=>value===true).length;
      const movingCount=capture.motionFlags.filter(value=>value===false).length;
      const unavailableCount=capture.motionFlags.filter(value=>value===null||value===undefined).length;
      $("echoMeterFill").style.width=(result.stability===null?0:result.stability)+"%";
      const resolvedCount=(capture.echoMetrics||[]).filter(item=>item&&item.resolved).length;
      $("echoReadout").textContent="ثبت کامل شد: "+(result.pulseQuality?.acceptedCount||0)+" پالس معتبر از "+capture.pulseDiagnostics.length+" · شدت خام RMS میانگین "+(result.rawMean===null?"محاسبه نشد":result.rawMean.toFixed(6))+" · حرکت: "+movingCount+" پالس · ثبات تأییدشده: "+stableCount+" · حسگر ناموجود/نامشخص: "+unavailableCount+" · "+resolvedCount+" قله ثانویه همبستگیِ کاندیدا. "+(rawDataSaved?"شکل موج خام هر "+capture.rawWaveforms.length+" پالس در حافظه جداگانه ذخیره شد؛":"هشدار: ذخیره شکل موج خام انجام نشد؛")+(scanHistorySaved?"":" هشدار: تاریخچه در حافظه محلی ذخیره نشد؛ فوراً خروجی پشتیبان بگیر.")+" همبستگی تأخیری اثبات بازتاب واقعی نیست؛ هیچ عمق یا جسم داخلی از این اعداد نتیجه نمی‌شود.";
      multiAngleResults[multiAngleIndex]=result.usable?result.rawMean:null;
      multiAngleDelayedResults[multiAngleIndex]=result.usable?result.mean:null;
      const savedScan=state.echoScans[state.echoScans.length-1];
      if(savedScan&&savedScan.angle===multiAngleIndex+1){
        savedScan.sessionId=activeEchoSessionId;
        savedScan.rawSignalMean=result.rawMean;
        savedScan.angleMean=result.mean;
        savedScan.stability=result.stability;
        savedScan.rawCv=result.rawCv;
        savedScan.pulseDiagnostics=capture.pulseDiagnostics;
        savedScan.pulseQuality=result.pulseQuality;
        savedScan.clipRate=capture.clipRate;
        savedScan.sampleRate=capture.sampleRate;
        savedScan.audioSettings=capture.audioSettings;
      }
      save();
      renderEchoHistory();
      renderEchoQualitySummary();
      renderEchoCalibration();
      drawRockSection(result.normalized,result.stability);
      if(multiAngleIndex<multiAngleCount-1){
        multiAngleIndex++;
        $("echoStatus").textContent="جهت ثبت شد؛ گوشی را به جهت بعدی دور سنگ بچرخان.";
        updateMultiAngleUI("جهت "+(multiAngleIndex+1)+" از "+multiAngleCount+" · سنگ را دست‌نخورده نگه دار؛ گوشی را به سمت بعدی دور سنگ ببر؛ فاصله، ارتفاع و جهت بلندگو/میکروفون را تا حد ممکن ثابت نگه دار.");
      }else{
        const valid=multiAngleResults.filter(hasMeasuredValue);
        const avg=valid.reduce((x,y)=>x+y,0)/Math.max(1,valid.length);
        const min=valid.length?Math.min(...valid):0,max=valid.length?Math.max(...valid):0;
        const complete=valid.length===multiAngleCount;
        const message=complete
          ? "پنج جهت کامل شد. میانگین شدت خام RMS "+avg.toFixed(6)+"؛ دامنه جهت‌ها "+min.toFixed(6)+" تا "+max.toFixed(6)+". همبستگی تأخیری جداگانه نمایش داده می‌شود؛ این داده تصویر داخل سنگ نیست."
          : "ثبت جهت‌ها پایان یافت: "+valid.length+" از ۵ جهت. نواحی بدون اندازه‌گیری در مدل نامشخص می‌مانند؛ داده‌ای برای آن‌ها حدس زده نمی‌شود.";
        $("echoStatus").textContent=message;
        updateMultiAngleUI(message);
      }
    }catch(error){
      $("echoStatus").textContent="آزمایش انجام نشد: "+error.message+" برای تلاش بعدی، اتصال میکروفون و بافر صوتی تازه‌سازی شد؛ نیازی به خروج از برنامه نیست.";
      if(echoStream){echoStream.getTracks().forEach(track=>track.stop());echoStream=null;}
      if(echoContext){try{await echoContext.close();}catch(_){}echoContext=null;}
    }
    finally{if(a)a.disabled=false;if(b)b.disabled=false;echoCaptureBusy=false;}
  }
  $("echoBaseline")?.addEventListener("click",echoStage);
  $("echoTarget")?.addEventListener("click",()=>{ $("echoStatus").textContent="این مرحله حذف شده است؛ برای هر جهت فقط یک ثبت با تعداد پالس انتخاب‌شده لازم است.";});
  window.addEventListener("pagehide",()=>{stopEliGpsTracking();stopEchoCamera();if(echoStream)echoStream.getTracks().forEach(t=>t.stop());if(echoContext)echoContext.close().catch(()=>{});});

  if(state.echoScans.length){
    const latest=currentEchoScans().slice(-1)[0];
    if(latest&&Array.isArray(latest.traces))drawEchoProfile(latest.traces);
  }
  renderEchoHistory();
  // One-time cleanup also removes raw waveform records left behind by older builds.
  // Do not automatically delete orphaned raw captures at startup: a missing history entry
  // can be caused by local-storage quota failure, so preserve raw data until user action.
  renderEchoQualitySummary();
  updateMultiAngleUI(multiAngleIndex>=multiAngleCount
    ?"پنج جهت ثبت‌شده از حافظه بازیابی شد؛ برای آزمایش تازه، اسکن را بازنشانی کن."
    :multiAngleResults.some(hasMeasuredValue)
      ?"نتایج قبلی بازیابی شد؛ ادامه از جهت "+(multiAngleIndex+1)+" از ۵."
      :undefined);
  // GPS adapter: coordinates stay local unless a separate user-approved feature uses them.
  if (window.ELICapabilities) {
    window.ELICapabilities.register("location.gps", {
      getStatus: () => ({
        supported: Boolean(navigator.geolocation),
        tracking: eliGpsWatchId !== null,
        hasRecentFix: Boolean(eliGpsLastPosition),
        accuracy: eliGpsLastPosition ? eliGpsLastPosition.accuracy : null,
        quality: eliGpsLastPosition ? eliGpsLastPosition.quality : null,
        ageMs: eliGpsLastPosition ? Math.max(0, Date.now() - eliGpsLastPosition.timestamp) : null,
        heading: eliGpsLastPosition ? eliGpsLastPosition.heading : null,
        speed: eliGpsLastPosition ? eliGpsLastPosition.speed : null
      }),
      getCurrentPosition: options => getEliGpsPosition(options),
      startTracking: () => startEliGpsTracking(),
      stopTracking: () => stopEliGpsTracking()
    }, { transport: "device-location", state: navigator.geolocation ? "ready" : "unavailable", available: Boolean(navigator.geolocation) });
  }

  // Native connectivity adapters: expose only the Android bridge that is actually installed.
  if (window.ELICapabilities) {
    const nativeConnectivity = connectivityPlugin();
    const available = Boolean(nativeConnectivity);
    window.ELICapabilities.register("connectivity.wifi", {
      getStatus: async () => {
        if (!nativeConnectivity) throw new Error("کنترل بومی وای‌فای در این نسخه اندروید نصب نیست.");
        const status = await nativeConnectivity.getStatus();
        return { enabled: Boolean(status.wifiEnabled), readable: status.wifiStatusAvailable !== false };
      },
      openSettings: async () => {
        if (!nativeConnectivity) throw new Error("تنظیمات وای‌فای فقط در نسخه اندروید پشتیبانی‌شده در دسترس است.");
        return nativeConnectivity.openWifiSettings();
      }
    }, { transport: "android-native", state: available ? "ready" : "unavailable", available });
    window.ELICapabilities.register("connectivity.bluetooth", {
      getStatus: async () => {
        if (!nativeConnectivity) throw new Error("کنترل بومی بلوتوث در این نسخه اندروید نصب نیست.");
        const status = await nativeConnectivity.getStatus();
        return { enabled: Boolean(status.bluetoothEnabled), readable: status.bluetoothStatusAvailable !== false };
      },
      getPairedDevices: async () => {
        if (!nativeConnectivity || typeof nativeConnectivity.getPairedDevices !== "function") {
          throw new Error("فهرست دستگاه‌های جفت‌شده در این نسخه اندروید پشتیبانی نمی‌شود.");
        }
        return nativeConnectivity.getPairedDevices();
      },
      scanDevices: async () => {
        if (!nativeConnectivity || typeof nativeConnectivity.scanDevices !== "function") throw new Error("اسکن بلوتوث در نسخه فعلی نصب نیست.");
        return nativeConnectivity.scanDevices();
      },
      pairDevice: async args => {
        if (!nativeConnectivity || typeof nativeConnectivity.pairDevice !== "function") throw new Error("جفت‌سازی بلوتوث در نسخه فعلی نصب نیست.");
        return nativeConnectivity.pairDevice(args);
      },
      openSettings: async () => {
        if (!nativeConnectivity) throw new Error("تنظیمات بلوتوث فقط در نسخه اندروید پشتیبانی‌شده در دسترس است.");
        return nativeConnectivity.openBluetoothSettings();
      }
    }, { transport: "android-native", state: available ? "ready" : "unavailable", available });
  }

  // Register existing camera and ECHO functions behind the shared capability API.
  // Existing UI/voice flows remain the source of permission prompts and user consent.
  if (window.ELICapabilities) {
    const capabilityRegistry = window.ELICapabilities;
    capabilityRegistry.register("camera.live", {
      getStatus: () => ({
        active: Boolean(stream),
        analysisEnabled: Boolean(state.cameraAnalysisEnabled),
        facing: facing
      }),
      start: async options => {
        if (!stream) await startCamera();
        if (!stream) throw new Error("دوربین فعال نشد یا مجوز آن داده نشد.");
        if (options && options.analysis === true) {
          state.cameraAnalysisEnabled = true;
          save();
          if ($("analysisToggle")) $("analysisToggle").checked = true;
          startVisionLoop();
        }
        return { active: true, analysisEnabled: Boolean(state.cameraAnalysisEnabled) };
      },
      stop: () => {
        stopCamera();
        return { active: false, analysisEnabled: false };
      },
      startAnalysis: () => {
        if (!stream) throw new Error("ابتدا دوربین را روشن کن.");
        state.cameraAnalysisEnabled = true;
        save();
        if ($("analysisToggle")) $("analysisToggle").checked = true;
        startVisionLoop();
        return { analysisEnabled: true };
      },
      stopAnalysis: () => {
        state.cameraAnalysisEnabled = false;
        save();
        stopVisionLoop();
        stopAvatarVision();
        return { analysisEnabled: false };
      },
      capture: () => {
        if (!stream) throw new Error("ابتدا دوربین را روشن کن.");
        return takePhoto();
      }
    }, { transport: "device-camera", state: stream ? "ready" : "paused" });

    capabilityRegistry.register("echo.acoustic", {
      getStatus: () => ({
        cameraActive: Boolean(echoCameraStream),
        microphoneActive: Boolean(echoStream),
        savedScans: Array.isArray(state.echoScans) ? state.echoScans.length : 0,
        angle: multiAngleIndex + 1,
        angleCount: multiAngleCount
      }),
      startCamera: async () => {
        await startEchoCamera();
        if (!echoCameraStream) throw new Error("دوربین بخش پژواک فعال نشد.");
        return { cameraActive: true };
      },
      stopCamera: () => {
        stopEchoCamera();
        return { cameraActive: false };
      },
      runStage: async () => {
        if (multiAngleIndex >= multiAngleCount) throw new Error("اسکن چندجهته کامل شده است؛ ابتدا آن را بازنشانی کن.");
        await echoStage();
        return { angle: multiAngleIndex, angleCount: multiAngleCount };
      },
      getSavedScans: () => (state.echoScans || []).slice()
    }, { transport: "device-audio", state: "ready" });
  }

  // Module center reflects registry state changes; refresh remains available for manual checks.
  function renderEliModuleCenter() {
    const host = $("eliModuleStatusList");
    if (!host) return;
    const registry = window.ELICapabilities;
    const labels = {
      "camera.live":"دوربین و تحلیل زنده",
      "location.gps":"موقعیت‌یاب GPS",
      "echo.acoustic":"پژواک صوتی",
      "connectivity.wifi":"وای‌فای",
      "connectivity.bluetooth":"بلوتوث",
      "hardware.center":"مرکز سخت‌افزار"
    };
    const states = {
      ready:"آماده · هنوز اجرا نشده",
      running:"در حال اجرا",
      paused:"متوقف",
      permission_required:"نیازمند مجوز",
      unavailable:"در دسترس نیست",
      error:"خطا"
    };
    const entries = registry?.all?.() || [];
    if (!entries.length) {
      host.innerHTML = '<div class="eli-module-status-row"><span>ماژولی ثبت نشده است</span><small>بررسی نصب</small></div>';
      return;
    }
    host.replaceChildren(...entries.map(entry => {
      const row = document.createElement("div");
      row.className = "eli-module-status-row";
      row.dataset.state = entry.state;
      const name = document.createElement("span");
      name.textContent = labels[entry.id] || entry.id;
      const statusText = document.createElement("small");
      statusText.textContent = states[entry.state] || entry.state || "نامشخص";
      if (entry.error) statusText.title = entry.error;
      row.append(name, statusText);
      return row;
    }));
  }
  $("eliModuleRefresh")?.addEventListener("click", renderEliModuleCenter);
  function renderEliEvolution() {
    const host = $("eliEvolutionStatus"), proposalsHost = $("eliEvolutionProposals"), api = window.ELIEvolution;
    if (!api) return;
    const data = api.status(), review = data.lastDailyReview, update = data.lastUpdateCheck;
    if (host) {
      const parts = [review ? "آخرین ارزیابی: " + review.date + " · قابلیت‌های آماده: " + review.readyCount + "/" + review.capabilityCount + " · شکاف‌ها: " + review.gaps.length : "ارزیابی روزانه هنوز انجام نشده است."];
      if (update) parts.push("آخرین بررسی نسخه: " + update.date + " · نسخه نصب‌شده ۱٫۰٫۰ · آخرین نسخه " + update.version + (update.updateAvailable ? " · نسخه جدید موجود است" : " · بررسی شد"));
      host.textContent = parts.join("\n");
    }
    if (!proposalsHost) return;
    proposalsHost.replaceChildren();
    const pending = data.proposals.filter(item => item.status === "awaiting_owner");
    if (!pending.length) { proposalsHost.textContent = "پیشنهاد معوقی برای تأیید مالک وجود ندارد."; return; }
    pending.forEach(item => {
      const row = document.createElement("div"); row.className = "eli-module-status-row";
      const label = document.createElement("span"); label.textContent = item.title + " — " + item.description;
      const actions = document.createElement("div"); actions.className = "settings-actions";
      const approve = document.createElement("button"); approve.type = "button"; approve.className = "secondary-button"; approve.textContent = "تأیید برای توسعه";
      approve.addEventListener("click", () => { api.decide(item.id, true); renderEliEvolution(); });
      const reject = document.createElement("button"); reject.type = "button"; reject.className = "secondary-button"; reject.textContent = "رد پیشنهاد";
      reject.addEventListener("click", () => { api.decide(item.id, false); renderEliEvolution(); });
      actions.append(approve, reject); row.append(label, actions); proposalsHost.append(row);
    });
  }
  function runEliEvolutionReview(force) {
    const api = window.ELIEvolution, host = $("eliEvolutionStatus"); if (!api) return;
    try {
      const result = api.dailyReview(!!force);
      if (!result.skipped) result.review.gaps.forEach(gap => api.propose({ title: "بهبود قابلیت " + gap.capability, description: gap.reason + "؛ ابتدا علت بررسی و سپس تغییر پیشنهادی برای تأیید مالک ارائه شود.", source: "daily-capability-review" }));
      renderEliEvolution();
    } catch (error) { if (host) host.textContent = "ارزیابی انجام نشد: " + (error.message || error); }
  }
  async function runEliEvolutionUpdate(force) {
    const api = window.ELIEvolution, host = $("eliEvolutionStatus"); if (!api) return;
    if (host) host.textContent = "در حال بررسی نسخه منتشرشده…";
    try { await api.checkUpdates("https://raw.githubusercontent.com/msmtalane-stack/spider_eli/main/eli-update-manifest.json", !!force, "1.0.0"); renderEliEvolution(); }
    catch (error) { if (host) host.textContent = "بررسی نسخه انجام نشد: " + (error.message || error) + " · قابلیت‌های فعلی بدون تغییر می‌مانند."; }
  }
  $("eliEvolutionReview")?.addEventListener("click", () => runEliEvolutionReview(true));
  $("eliEvolutionUpdate")?.addEventListener("click", () => runEliEvolutionUpdate(true));
  runEliEvolutionReview(false); runEliEvolutionUpdate(false); renderEliEvolution();
  if (window.ELICapabilities?.subscribe) {
    window.ELICapabilities.subscribe(renderEliModuleCenter);
    renderEliModuleCenter();
  }

  function renderEliLearningCenter() {
    const summary = $("eliLearningSummary"), host = $("eliLearningPatterns");
    const learning = window.ELILearningEngine;
    if (!summary || !host) return;
    if (!learning) { summary.textContent = "موتور یادگیری در این نسخه بارگیری نشده است."; return; }
    try {
      const status = learning.status();
      const patterns = learning.analyze();
      const attempts = patterns.reduce((n, item) => n + item.total, 0);
      const successes = patterns.reduce((n, item) => n + item.successes, 0);
      const rate = attempts ? Math.round(successes / attempts * 100) : null;
      summary.textContent = "ثبت تجربه‌ها: " + status.records + " · الگوها: " + status.proposals +
        " پیشنهاد · نرخ موفقیت نمونه‌های ثبت‌شده: " + (rate === null ? "هنوز داده‌ای ثبت نشده" : rate + "%") +
        " · تغییر خودکار کد و مجوزها: غیرفعال.";
      host.replaceChildren();
      if (!patterns.length) {
        const empty = document.createElement("div");
        empty.className = "eli-module-status-row";
        empty.textContent = "هنوز نتیجه اجرای واقعی برای یادگیری ثبت نشده است.";
        host.appendChild(empty);
      } else {
        patterns.slice(0, 8).forEach(item => {
          const row = document.createElement("div");
          row.className = "eli-module-status-row";
          const label = document.createElement("span");
          label.textContent = item.goal + " · " + item.tool;
          const value = document.createElement("small");
          value.textContent = item.successRate + "% موفق · " + item.total + " اجرا" +
            (item.commonFailure ? " · خطای پرتکرار: " + item.commonFailure : "");
          row.append(label, value);
          host.appendChild(row);
        });
      }
      if (status.lastDailyReview) {
        const daily = document.createElement("small");
        daily.textContent = "آخرین مرور: " + status.lastDailyReview.day +
          " · تلاش‌های امروز: " + status.lastDailyReview.attempts +
          " · پیشنهادهای در انتظار: " + status.lastDailyReview.pendingProposals;
        host.appendChild(daily);
      }
      if (status.pendingItems?.length) {
        const heading = document.createElement("b"); heading.textContent = "پیشنهادهای بهبود بر اساس خطاهای واقعی"; host.appendChild(heading);
        status.pendingItems.forEach(item => {
          const row = document.createElement("div"); row.className = "eli-module-status-row";
          const label = document.createElement("span"); label.textContent = item.title;
          const value = document.createElement("small"); value.textContent = item.reason + " · برای بررسی؛ هنوز اعمال نشده";
          row.append(label, value); host.appendChild(row);
        });
      }
    } catch (error) {
      summary.textContent = "خواندن گزارش یادگیری ناموفق بود: " + (error?.message || "خطای نامشخص");
    }
  }
  $("eliLearningRefresh")?.addEventListener("click", () => {
    try { window.ELILearningEngine?.dailyReview?.(); } catch (_) {}
    renderEliLearningCenter();
  });
  renderEliLearningCenter();

  function renderGuardianReport(report){
    const output=$("guardianIncidentResult");if(!output||!report)return;
    output.replaceChildren();
    const title=document.createElement("b");
    title.textContent=(report.severity==="urgent"?"گزارش با احتمال فوریت":report.severity==="elevated"?"گزارش نیازمند بررسی":"گزارش ثبت شد")+" · تشخیص تأییدنشده";
    const note=document.createElement("p");note.textContent="منبع: گزارش کاربر · اطمینان: پایین · وضعیت: "+({open:"باز",in_review:"در حال بررسی",resolved:"حل‌شده"}[report.status]||"باز")+" · این خروجی هشدار کمکی است، نه تشخیص قطعی.";
    const description=document.createElement("p");description.textContent=report.description;
    const list=document.createElement("ol");
    report.steps.forEach(step=>{const item=document.createElement("li");item.textContent=step;list.append(item);});
    output.append(title,note,description,list);
  }
  function analyzeGuardianInput(){
    try{
      const input=$("guardianIncidentInput"),report=window.ELIGuardian?.analyze(input?.value||"");
      if(!report){say("ماژول نگهبان امنیتی بارگیری نشده است.",false);return;}
      renderGuardianReport(report);
      if(input)input.value="";
      say(report.severity==="urgent"?"گزارش احتمال خطر فوری ثبت شد. اولویت با دورشدن از خطر و تماس با خدمات اضطراری است.":"گزارش ثبت شد؛ راهنمای ایمنی در بخش نگهبان نمایش داده شد.");
    }catch(error){say("ثبت گزارش ناموفق بود: "+error.message,false);}
  }
  function openGuardianPanel(){
    showPanel(true);
    setTimeout(()=>{$("guardianIncidentPanel")?.scrollIntoView({behavior:"smooth",block:"center"});$("guardianIncidentInput")?.focus();},80);
  }
  $("analyzeCameraSafety")?.addEventListener("click",()=>{if(!stream){say("ابتدا دوربین را با اجازه خودت روشن کن.",false);$("cameraWorkspace")?.scrollIntoView({behavior:"smooth",block:"center"});return;}analyzeFrame(true,"safety");});
  $("analyzeGuardianIncident")?.addEventListener("click",analyzeGuardianInput);
  $("guardianIncidentInput")?.addEventListener("keydown",event=>{if((event.ctrlKey||event.metaKey)&&event.key==="Enter")analyzeGuardianInput();});
  $("openGuardianPanel")?.addEventListener("click",openGuardianPanel);
  function renderEnvironmentMap(){
    const api=window.ELIEnvironmentMap;if(!api)return;
    const points=api.list(),grid=$("environmentMapGrid"),list=$("environmentMapList"),stats=$("environmentMapStats");
    if(stats){const obstacles=points.filter(p=>p.kind==="obstacle"||p.kind==="hazard").length;stats.textContent=points.length+" نقطه ثبت‌شده · "+obstacles+" مانع/خطر · فقط نقشه نسبی";}
    if(grid){
      grid.querySelectorAll(".env-point").forEach(node=>node.remove());
      const positions={north:[50,18],south:[50,82],east:[82,50],west:[18,50],center:[50,50],northeast:[80,20],northwest:[20,20],southeast:[80,80],southwest:[20,80]};
      points.forEach(point=>{const pos=positions[point.direction]||positions.center,node=document.createElement("span");node.className="env-point env-"+point.kind;node.style.left=pos[0]+"%";node.style.top=pos[1]+"%";node.textContent=point.kind==="obstacle"||point.kind==="hazard"?"!":point.kind==="entrance"?"↪":point.kind==="exit"?"↗":"•";node.title=point.label+" · "+point.direction;grid.append(node);});
    }
    if(list){list.replaceChildren();if(!points.length){const empty=document.createElement("div");empty.className="remote-empty";empty.textContent="هنوز نقطه‌ای ثبت نشده است.";list.append(empty);}else points.slice().reverse().forEach(point=>{const row=document.createElement("div");row.className="env-point-row";const info=document.createElement("div"),title=document.createElement("b"),meta=document.createElement("small"),remove=document.createElement("button");title.textContent=point.label;meta.textContent=({north:"شمال",south:"جنوب",east:"شرق",west:"غرب",center:"مرکز",northeast:"شمال‌شرق",northwest:"شمال‌غرب",southeast:"جنوب‌شرق",southwest:"جنوب‌غرب"}[point.direction]||"مرکز")+" · "+({landmark:"نقطه مهم",obstacle:"مانع",entrance:"ورودی",exit:"خروجی",hazard:"خطر",route:"مسیر عبور",unknown:"نامشخص"}[point.kind]||"نامشخص")+" · اطمینان پایین";remove.type="button";remove.textContent="حذف";remove.addEventListener("click",()=>{if(confirm("این نقطه از نقشه حذف شود؟")){api.remove(point.id);renderEnvironmentMap();}});info.append(title,meta);row.append(info,remove);list.append(row);});}
  }
  function openEnvironmentMap(){showPanel(false);$("eliEnvironmentMapWorkspace")?.classList.remove("hidden");renderEnvironmentMap();}
  $("openEnvironmentMap")?.addEventListener("click",openEnvironmentMap);
  $("environmentMapBack")?.addEventListener("click",()=>$("eliEnvironmentMapWorkspace")?.classList.add("hidden"));
  $("environmentMapAdd")?.addEventListener("click",()=>{const label=$("environmentMapLabel")?.value||"";try{window.ELIEnvironmentMap.add(label,{direction:$("environmentMapDirection")?.value,kind:$("environmentMapKind")?.value,confidence:"low"});$("environmentMapLabel").value="";renderEnvironmentMap();}catch(error){say("ثبت نقطه ناموفق بود: "+error.message,false);}});
  $("environmentMapLabel")?.addEventListener("keydown",event=>{if(event.key==="Enter")$("environmentMapAdd")?.click();});
  $("environmentMapClear")?.addEventListener("click",()=>{if(confirm("همه نقاط نقشه محیط پاک شوند؟ این کار قابل بازگشت نیست.")){window.ELIEnvironmentMap.clear(true);renderEnvironmentMap();}});
  initRockControls();
  applyHiddenButtons();
  renderConversation();
  if (state.proactiveStart && state.messages.length === 0) {
    setTimeout(() => {
      if (!sending && !state.messages.length && !document.hidden) {
        const opener = "سلام، من الی‌ام. امروز دوست داری روی چی کار کنیم؟";
        setMessage(opener);
      }
    }, 2500);
  }
  checkConnection(false);
  // Resume the quota probe after a page reload; do not spam Gemini on every utterance.
  if (state.aiQuotaBlocked && (state.offlineQueue || []).some(item => item && item.status === "waiting_for_quota")) {
    const remaining = Math.max(1000, Number(state.aiQuotaNextProbeAt || 0) - Date.now());
    scheduleAiQuotaRetry(remaining);
  }
  // Restore the native Android wake-word foreground service; browser speech recognition
  // cannot keep listening reliably when the app is backgrounded or the screen is locked.
  if (state.handsFreeEnabled || state.voiceConversationEnabled) {
    listeningWanted = true;
    updateMic();
    setTimeout(() => {
      if (state.handsFreeEnabled || state.voiceConversationEnabled) initializeNativeWake();
    }, 900);
  }
})();
