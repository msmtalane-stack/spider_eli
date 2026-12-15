(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const CORE_URL = "https://eli-core.msmtalane.workers.dev";
  const STORE = "eli-v1";
  const defaults = { apiUrl: CORE_URL, memories: [], messages: [], voiceEnabled: true, hiddenButtons: [], blankScreen: false };
  let state = { ...defaults, ...load() };
  if (!state.apiUrl) state.apiUrl = CORE_URL;
  if (!Array.isArray(state.messages)) state.messages = [];
  if (!Array.isArray(state.memories)) state.memories = [];
  if (typeof state.voiceEnabled !== "boolean") state.voiceEnabled = true;
  if (!Array.isArray(state.hiddenButtons)) state.hiddenButtons = [];

  let stream = null;
  let facing = "environment";
  let visionTimer = null;
  let analyzing = false;
  let lastObservation = "";
  let recognition = null;
  let listeningWanted = false;
  let speechActive = false;
  let speechToken = 0;
  let sending = false;
  let blankMode = false;
  const buttonNames = {
    "ارسال": "sendButton", "میکروفون": "voiceButton", "صدا": "stopSpeaking",
    "تنظیمات": "settingsButton", "دوربین": "cameraStart", "خاموش کردن دوربین": "cameraStop",
    "تعویض دوربین": "cameraSwitch", "عکس": "takePhoto", "ثبت تصویر": "takePhoto"
  };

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
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch (_) { setMessage("حافظه گوشی پر شده است؛ از گفتگو پشتیبان بگیر."); }
  }
  function status(value) { $("connectionStatus").textContent = value; }
  function setMessage(value) { $("assistantMessage").textContent = value; }
  function showPanel(show) { $("settingsPanel").classList.toggle("hidden", !show); }
  function stopSpeaking() {
    speechToken++;
    speechActive = false;
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (_) {}
    if (listeningWanted) startRecognition();
  }
  function say(value, speak = true, display = true) {
    const text = String(value || "");
    if (display) setMessage(text);
    if (!speak || !state.voiceEnabled || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    const token = ++speechToken;
    speechActive = true;
    try {
      speechSynthesis.cancel();
      if (recognition) { try { recognition.stop(); } catch (_) {} }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fa-IR";
      utterance.rate = 0.96;
      utterance.pitch = 1;
      const voices = speechSynthesis.getVoices();
      const faVoice = voices.find(voice => /^fa(-|_)/i.test(voice.lang));
      if (faVoice) utterance.voice = faVoice;
      utterance.onend = utterance.onerror = () => {
        if (token !== speechToken) return;
        speechActive = false;
        if (listeningWanted) startRecognition();
      };
      speechSynthesis.speak(utterance);
    } catch (error) {
      speechActive = false;
      console.warn("ELI speech output:", error);
    }
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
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
  function coreUrl(path) { return state.apiUrl.replace(/\/+$/, "") + path; }
  async function checkConnection(announce = false) {
    if (!navigator.onLine) {
      status("بدون اینترنت");
      if (announce) say("اینترنت گوشی در دسترس نیست.", false);
      return false;
    }
    status("در حال بررسی هسته...");
    let timer;
    try {
      const url = coreUrl("/health") + "?_=" + Date.now();
      const request = fetch(url, {
        method: "GET",
        cache: "no-store",
        mode: "cors",
        headers: { "Accept": "application/json" }
      });
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("زمان پاسخ هسته بیشتر از ۸ ثانیه شد.")), 8000);
      });
      const response = await Promise.race([request, timeout]);
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (!data || data.ok !== true) throw new Error(data?.error || "پاسخ سلامت هسته معتبر نیست.");
      status(data.configured ? "هسته آماده · Gemini" : "هسته آنلاین · کلید تنظیم نیست");
      if (announce) say(data.configured ? "هسته الی آنلاین است." : "هسته آنلاین است، اما کلید Gemini تنظیم نشده است.");
      return Boolean(data.configured);
    } catch (error) {
      const reason = error?.message || "خطای ناشناخته";
      status(reason.includes("۸ ثانیه") ? "پاسخ هسته دیر شد" : "خطا در اتصال هسته");
      if (announce) say("بررسی هسته ناموفق بود: " + reason, false);
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function addMessage(role, content) {
    state.messages.push({ role, content: String(content), time: Date.now() });
    state.messages = state.messages.slice(-100);
    save(); renderConversation();
  }
  function imageFromCamera() {
    return new Promise((resolve, reject) => {
      if (!stream || !$("cameraVideo").videoWidth) return reject(new Error("دوربین آماده نیست."));
      const video = $("cameraVideo");
      const maxWidth = 640;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(async blob => {
        if (!blob) return reject(new Error("ساخت تصویر دوربین ناموفق بود."));
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          resolve({ mimeType: blob.type || "image/jpeg", data: btoa(binary) });
        } catch (error) { reject(error); }
      }, "image/jpeg", 0.58);
    });
  }
  async function postVision(message) {
    const image = await imageFromCamera();
    const response = await fetch(coreUrl("/api/vision"), {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ message, image, history: state.messages.slice(-10), memories: state.memories.slice(-20) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return String(data.reply || "پاسخی دریافت نشد.");
  }
  async function postChat(message) {
    const response = await fetch(coreUrl("/api/chat"), {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ message, history: state.messages.slice(-16), memories: state.memories.slice(-20) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return String(data.reply || "پاسخی دریافت نشد.");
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
  function runLocalCommand(raw) {
    const q = String(raw || "").trim().replace(/[؟?!.،]/g, " ").replace(/\s+/g, " ");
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
    if (/^(الی )?(دوربین رو )?(باز کن|دوربین رو روشن کن|دوربین رو باز کن)$/.test(q)) { if (!stream) startCamera(); else say("دوربین همین حالا روشنه."); return true; }
    if (/^(الی )?(دوربین رو ببند|دوربین رو خاموش کن|تصویر رو قطع کن)$/.test(q)) { stopCamera(); say("دوربین خاموش شد."); return true; }
    if (/^(الی )?(تحلیل زنده رو شروع کن|محیط رو بررسی کن|اطراف رو بررسی کن)$/.test(q)) { if (!stream) { say("اول دوربین رو روشن می‌کنم."); startCamera().then(()=>{ if(stream){$("analysisToggle").checked=true;startVisionLoop();} }); } else { $("analysisToggle").checked=true; startVisionLoop(); } return true; }
    if (/^(الی )?(تحلیل زنده رو متوقف کن|دیگه نگاه نکن)$/.test(q)) { $("analysisToggle").checked=false; stopVisionLoop(); say("تحلیل تصویر متوقف شد."); return true; }
    if (/^(الی )?تنظیمات رو باز کن$/.test(q)) { $("apiUrl").value=state.apiUrl; showPanel(true); say("تنظیمات باز شد."); return true; }
    if (/^(الی )?گفتگو رو پاک کن$/.test(q)) { say("برای پاک‌کردن گفتگو باید از دکمه پاک‌کردن در تنظیمات تأیید کنی."); return true; }
    return false;
  }

  async function ask(input) {
    const question = String(input || "").trim();
    if (!question || sending) return;
    if (/^(ساکت شو|قطع صدا|بس کن|خاموش شو)$/i.test(question)) {
      stopSpeaking(); stopListening(); setMessage("باشه. ساکت می‌مانم."); return;
    }
    if (runLocalCommand(question)) return;
    sending = true;
    if (recognition) { const current = recognition; recognition = null; try { current.onend = null; current.stop(); } catch (_) {} }
    $("sendButton").disabled = true;
    $("commandInput").value = "";
    addMessage("user", question);
    setMessage("دارم بررسی می‌کنم...");
    status("در حال تحلیل درخواست");
    try {
      const answer = stream ? await postVision(question) : await postChat(question);
      if (answer.trim() === "[NO_CHANGE]") return;
      addMessage("assistant", answer);
      say(answer, true, false);
      status(stream ? "متصل · بینایی فعال" : "متصل · Gemini");
    } catch (error) {
      status("خطا در تحلیل");
      say("الی نتوانست تحلیل کند: " + error.message, false);
    } finally {
      sending = false;
      $("sendButton").disabled = false;
      if (listeningWanted && !speechActive) startRecognition();
    }
  }
  function startRecognition() {
    if (!listeningWanted || speechActive || recognition || sending) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { say("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود. از Chrome اندروید استفاده کن یا پیام را تایپ کن.", false); listeningWanted = false; updateMic(); return; }
    try {
      const current = new SpeechRecognition();
      recognition = current;
      current.lang = "fa-IR";
      current.interimResults = false;
      current.continuous = true;
      current.maxAlternatives = 1;
      current.onstart = () => { status("الی گوش می‌دهد..."); updateMic(); };
      current.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            const transcript = event.results[i][0]?.transcript || "";
            if (transcript.trim()) { current.stop(); ask(transcript); break; }
          }
        }
      };
      current.onerror = event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          listeningWanted = false;
          say("اجازه میکروفون داده نشده است. مجوز میکروفون مرورگر را فعال کن.", false);
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          say("خطای تشخیص صدا: " + event.error, false);
        }
      };
      current.onend = () => {
        if (recognition === current) recognition = null;
        updateMic();
        if (listeningWanted && !speechActive && !sending) setTimeout(startRecognition, 500);
      };
      current.start();
    } catch (error) { recognition = null; listeningWanted = false; updateMic(); say("شروع میکروفون ناموفق بود: " + error.message, false); }
  }
  function updateMic() {
    $("voiceButton").classList.toggle("listening", listeningWanted);
    $("voiceButton").setAttribute("aria-label", listeningWanted ? "توقف گوش‌دادن" : "شروع گوش‌دادن");
    $("voiceButton").textContent = listeningWanted ? "■" : "🎙";
  }
  function listenToggle() {
    if (listeningWanted) { stopListening(); status("گفتار متوقف شد"); }
    else { listeningWanted = true; startRecognition(); updateMic(); }
  }
  function stopListening() {
    listeningWanted = false;
    const old = recognition; recognition = null;
    if (old) { try { old.onend = null; old.stop(); } catch (_) {} }
    updateMic();
  }
  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { say("مرورگر این دستگاه از دوربین پشتیبانی نمی‌کند."); return; }
    try {
      const resumeAnalysis = Boolean($("analysisToggle").checked);
      stopCamera();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      $("cameraVideo").srcObject = stream;
      await $("cameraVideo").play().catch(() => {});
      $("cameraVideo").style.opacity = "1";
      $("cameraPlaceholder").style.opacity = ".0";
      say("دوربین فعال شد. حالا می‌توانی از من بخواهی محیط را بررسی کنم.");
      if (resumeAnalysis) { $("analysisToggle").checked = true; startVisionLoop(); }
    } catch (error) { say("دسترسی دوربین داده نشد: " + error.message, false); }
  }
  function stopCamera() {
    stopVisionLoop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    if ($("cameraVideo")) $("cameraVideo").srcObject = null;
    if ($("cameraVideo")) $("cameraVideo").style.opacity = "0";
    if ($("cameraPlaceholder")) $("cameraPlaceholder").style.opacity = "1";
    if ($("analysisToggle")) $("analysisToggle").checked = false;
  }
  async function takePhoto() {
    if (!stream) { say("ابتدا دوربین را روشن کن."); return; }
    try {
      const image = await imageFromCamera();
      const link = document.createElement("a");
      link.href = `data:${image.mimeType};base64,${image.data}`;
      link.download = "eli-photo.jpg"; link.click();
      say("تصویر ذخیره شد.");
    } catch (error) { say("ثبت تصویر ناموفق بود: " + error.message, false); }
  }
  async function analyzeFrame() {
    if (!stream || analyzing || sending) return;
    analyzing = true;
    $("analysisStatus").textContent = "در حال تحلیل...";
    try {
      const prompt = "این فریم تازه از دوربین زنده است. محیط و اشیای قابل مشاهده را بررسی کن. مشاهده قبلی من: " + (lastObservation || "ندارد") + ". فقط اگر نکته تازه، تغییر مهم یا هشدار قابل مشاهده‌ای وجود دارد، کوتاه و طبیعی به فارسی گزارش بده. اگر تغییر معناداری نیست دقیقاً [NO_CHANGE] بنویس. چیزهای ریز و مهمی را که ممکن است کاربر متوجهشان نشده باشد هم گوشزد کن؛ فقط موارد واقعاً قابل مشاهده را بگو. محدوده کور دوربین، فاصله دقیق، امنیت مسیر یا چیزی خارج از تصویر را قطعی اعلام نکن.";
      const answer = await postVision(prompt);
      if (answer.trim() !== "[NO_CHANGE]") {
        lastObservation = answer.slice(0, 700);
        addMessage("assistant", answer);
        say(answer, true, false);
      }
      $("analysisStatus").textContent = "تحلیل زنده فعال";
    } catch (error) {
      $("analysisStatus").textContent = "خطا در تحلیل";
      status("خطا در بینایی");
      if (/401|403|کلید|GEMINI/.test(error.message)) say("تحلیل تصویر با خطا روبه‌رو شد: " + error.message, false);
    } finally { analyzing = false; }
  }
  function startVisionLoop() {
    stopVisionLoop();
    if (!stream) { $("analysisToggle").checked = false; say("برای تحلیل زنده ابتدا دوربین را روشن کن."); return; }
    $("analysisStatus").textContent = "در انتظار اولین فریم";
    analyzeFrame();
    const interval = Math.max(6000, Number($("analysisInterval").value) || 8000);
    visionTimer = setInterval(analyzeFrame, interval);
  }
  function stopVisionLoop() {
    if (visionTimer) clearInterval(visionTimer);
    visionTimer = null;
    if ($("analysisStatus")) $("analysisStatus").textContent = "تحلیل خاموش";
  }

  $("sendButton").addEventListener("click", () => ask($("commandInput").value));
  $("commandInput").addEventListener("keydown", event => { if (event.key === "Enter") ask($("commandInput").value); });
  $("voiceButton").addEventListener("click", listenToggle);
  $("stopSpeaking").addEventListener("click", stopSpeaking);
  $("settingsButton").addEventListener("click", () => { $("apiUrl").value = state.apiUrl; showPanel(true); });
  $("closeSettings").addEventListener("click", () => showPanel(false));
  $("checkConnection").addEventListener("click", () => checkConnection(true));
  $("saveSettings").addEventListener("click", () => {
    const value = $("apiUrl").value.trim().replace(/\/+$/, "");
    if (!/^https:\/\//i.test(value)) { say("نشانی هسته باید با https شروع شود.", false); return; }
    state.apiUrl = value; save(); showPanel(false); checkConnection(true);
  });
  $("voiceEnabled").checked = state.voiceEnabled;
  $("voiceEnabled").addEventListener("change", event => { state.voiceEnabled = event.target.checked; save(); if (!state.voiceEnabled) stopSpeaking(); });
  $("cameraStart").addEventListener("click", startCamera);
  $("cameraStop").addEventListener("click", stopCamera);
  $("cameraSwitch").addEventListener("click", () => { facing = facing === "environment" ? "user" : "environment"; startCamera(); });
  $("takePhoto").addEventListener("click", takePhoto);
  $("analysisToggle").addEventListener("change", event => { if (event.target.checked) startVisionLoop(); else stopVisionLoop(); });
  $("analysisInterval").addEventListener("change", () => { if ($("analysisToggle").checked) startVisionLoop(); });
  $("backupExport").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = "eli-backup.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("backupImport").addEventListener("change", async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.messages) || !Array.isArray(data.memories)) throw new Error("ساختار پشتیبان معتبر نیست");
      state = { ...defaults, ...data, apiUrl: data.apiUrl || CORE_URL };
      save(); renderConversation(); say("پشتیبان بازیابی شد.");
    } catch (error) { say("بازیابی ناموفق بود: " + error.message, false); }
    event.target.value = "";
  });
  $("clearChat").addEventListener("click", () => {
    if (confirm("گفتگو پاک شود؟ این کار قابل بازگشت نیست مگر پشتیبان داشته باشی.")) {
      state.messages = []; save(); renderConversation(); say("گفتگو پاک شد.");
    }
  });
  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.warn("ELI service worker:", error)));
  window.addEventListener("online", () => checkConnection(false));
  window.addEventListener("offline", () => status("بدون اینترنت"));
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stopVisionLoop(); } else if ($("analysisToggle").checked && stream) startVisionLoop(); });

  // ECHO EYE: experimental room-acoustic comparison, not subsurface imaging.
  let echoContext=null, echoStream=null, echoReference=null;
  let motionPermissionReady=false, motionSamples=[], motionListener=null;
  async function prepareMotionSensor(){
    if(motionPermissionReady)return true;
    try{
      if(typeof DeviceMotionEvent!=="undefined"&&typeof DeviceMotionEvent.requestPermission==="function"){
        const permission=await DeviceMotionEvent.requestPermission();
        if(permission!=="granted")return false;
      }
      motionPermissionReady=typeof DeviceMotionEvent!=="undefined";
      return motionPermissionReady;
    }catch(_){return false;}
  }
  function waitForStablePhone(){
    return new Promise(resolve=>{
      if(!motionPermissionReady){resolve(false);return;}
      let stableSince=0,finished=false;
      const started=Date.now(),timeoutMs=6500;
      const finish=stable=>{
        if(finished)return;finished=true;
        if(motionListener)window.removeEventListener("devicemotion",motionListener);
        motionListener=null;resolve(stable);
      };
      motionListener=event=>{
        const acc=event.acceleration;
        const grav=event.accelerationIncludingGravity;
        const rot=event.rotationRate||{};
        const magnitude=acc&&[acc.x,acc.y,acc.z].every(Number.isFinite)
          ?Math.hypot(acc.x,acc.y,acc.z)
          :grav&&[grav.x,grav.y,grav.z].every(Number.isFinite)
            ?Math.abs(Math.hypot(grav.x,grav.y,grav.z)-9.81):0;
        const rotation=Math.max(Math.abs(rot.alpha||0),Math.abs(rot.beta||0),Math.abs(rot.gamma||0));
        const still=magnitude<0.22&&rotation<3.5;
        if(still){if(!stableSince)stableSince=Date.now();if(Date.now()-stableSince>=450)finish(true);}
        else stableSince=0;
        if(Date.now()-started>timeoutMs)finish(false);
      };
      window.addEventListener("devicemotion",motionListener,{passive:true});
      setTimeout(()=>finish(false),timeoutMs+100);
    });
  }
  async function captureEchoLevel(){
    if(!navigator.mediaDevices?.getUserMedia) throw new Error("دسترسی میکروفون پشتیبانی نمی‌شود.");
    if(!echoContext) echoContext=new (window.AudioContext||window.webkitAudioContext)();
    await echoContext.resume();
    if(!echoStream) echoStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    const source=echoContext.createMediaStreamSource(echoStream), analyser=echoContext.createAnalyser();
    analyser.fftSize=2048; analyser.smoothingTimeConstant=0; source.connect(analyser);
    const buffer=new Float32Array(analyser.fftSize), values=[], traces=[],motionFlags=[];
    for(let n=0;n<5;n++){
      $("echoStatus").textContent="گوشی را ثابت نگه دار · آماده‌سازی پالس "+(n+1)+" از ۵";
      const stable=await waitForStablePhone();
      motionFlags.push(stable);
      $("echoStatus").textContent=(stable?"گوشی پایدار شد":"حسگر حرکت در دسترس نبود یا گوشی ثابت نشد")+" · ثبت پالس "+(n+1)+" از ۵";
      const osc=echoContext.createOscillator(), gain=echoContext.createGain();
      osc.type="sine"; osc.frequency.setValueAtTime(900,echoContext.currentTime);
      osc.frequency.exponentialRampToValueAtTime(4200,echoContext.currentTime+.16);
      gain.gain.setValueAtTime(.0001,echoContext.currentTime);
      gain.gain.linearRampToValueAtTime(.10,echoContext.currentTime+.015);
      gain.gain.setValueAtTime(.0001,echoContext.currentTime+.16);
      osc.connect(gain); gain.connect(echoContext.destination); osc.start(); osc.stop(echoContext.currentTime+.17);
      const trace=[];
      for(let frame=0;frame<20;frame++){
        analyser.getFloatTimeDomainData(buffer);
        let sum=0;
        for(let i=0;i<buffer.length;i++) sum+=buffer[i]*buffer[i];
        trace.push(Math.sqrt(sum/buffer.length));
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      traces.push(trace);
      values.push(trace.reduce((sum,v)=>sum+v,0)/trace.length);
      await new Promise(resolve=>setTimeout(resolve,180));
    }
    source.disconnect(); return {values,traces,motionFlags};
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
    $("eaNotice").textContent="درصد اختلاف اکنون متقارن و محدود به بازه صفر تا ۱۰۰ است؛ پایداری از پراکندگی پنج پالس در هر ثبت محاسبه می‌شود، نه احتمال وجود حفره. بازتاب اتاق، فاصله، زاویه و کنترل خودکار گوشی همچنان روی نتیجه اثر دارند.";
    return {signedMean,absMean,stability,pulseDeltas};
  }


  // Responsive isometric rock visualization. Signal bins remain temporal evidence,
  // not spatial coordinates; the cutaway strata are explicitly illustrative.
  let rockAngle=0,rockZoom=1,rockLastValues=Array(12).fill(0),rockLastStability=0,rockPointer=null;
  function drawRockSection(values,stability){
    const canvas=$("eaRockSection"); if(!canvas)return;
    const ctx=canvas.getContext("2d"); if(!ctx)return;
    rockLastValues=values.slice(); rockLastStability=stability;
    const w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);
    const bg=ctx.createLinearGradient(0,0,w,h);
    bg.addColorStop(0,"#0a2031");bg.addColorStop(1,"#06111e");
    ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    const max=Math.max(0,...values),mean=values.reduce((s,v)=>s+v,0)/Math.max(1,values.length);
    const ratios=values.map(v=>max>0?v/max:0);
    const repeated=values.filter(v=>v>mean*1.35).length>=2;
    const scale=Math.min(1,(w-90)/570,(h-100)/245)*rockZoom;
    ctx.save();
    ctx.translate(w/2,165);
    const c=Math.cos(rockAngle),s=Math.sin(rockAngle);
    ctx.transform(c,s*.22,-s*.22,c,0,0);
    ctx.scale(scale,scale);
    ctx.translate(-365,-143);
    const poly=(pts,fill,stroke="#8ac8dc",line=2)=>{
      ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);pts.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));
      ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke();
    };
    ctx.save();ctx.strokeStyle="#39c5d7";ctx.globalAlpha=.5;ctx.lineWidth=2;
    [34,54,74].forEach(r=>{ctx.beginPath();ctx.ellipse(70,126,r,56,0,Math.PI*.72,Math.PI*1.28);ctx.stroke();});
    ctx.restore();
    const A=[165,55],B=[365,0],C=[565,55],D=[365,116],E=[165,225],F=[365,286],G=[565,225];
    poly([A,B,C,D],"#438da7","#a8e3f2",3);
    poly([A,D,F,E],"#315e70","#8bc6d8",3);
    poly([D,C,G,F],"#1b465e","#75b5cb",3);
    const bands=["#497d7b","#9b8048","#765b61","#456b82"];
    for(let i=0;i<4;i++){
      const y1=116+i*42,y2=y1+42;
      poly([[165,y1],[365,y1],[365,y2],[165,y2]],bands[i],"#a4c5c6",1);
      poly([[365,y1],[565,y1-61],[565,y2-61],[365,y2]],["#356d78","#876d43","#674d56","#36586d"][i],"#8ab1bd",1);
    }
    ctx.save();ctx.globalAlpha=.88;
    poly([[245,137],[365,103],[485,137],[365,172]],"#8ac4c9","#d4f5ef",2);
    poly([[245,137],[365,172],[365,238],[245,203]],"#547e83","#b6d5cb",2);
    poly([[365,172],[485,137],[485,203],[365,238]],"#315f70","#a6c8ce",2);
    ctx.globalAlpha=.45;
    for(let j=0;j<3;j++){
      const yy=151+j*22;
      ctx.beginPath();ctx.moveTo(255,yy);ctx.lineTo(365,yy+31);ctx.lineTo(475,yy-1);
      ctx.strokeStyle="#e5d39a";ctx.lineWidth=3;ctx.stroke();
    }
    ctx.restore();
    if(repeated){
      ctx.save();ctx.strokeStyle="#ffd36f";ctx.lineWidth=4;ctx.setLineDash([8,6]);
      ctx.beginPath();ctx.ellipse(365,143,145,82,0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
      ctx.fillStyle="#ffe5a7";ctx.font="bold 14px Tahoma";ctx.textAlign="center";
      ctx.fillText("تغییر پاسخ صوتی",365,253);ctx.restore();
    }
    ctx.restore();
    const sx=24,sy=h-43,sw=w-48,gap=3,cell=(sw-gap*11)/12;
    ratios.forEach((v,i)=>{
      ctx.fillStyle="hsl("+(190-v*145)+",75%,"+(40+v*17)+"%)";
      ctx.fillRect(sx+i*(cell+gap),sy,cell,13);
    });
    ctx.fillStyle="#d9eaf4";ctx.font="11px Tahoma";ctx.textAlign="center";
    ctx.fillText("۱۲ بازه زمانی پاسخ صوتی · پایداری ثبت "+stability+"٪",w/2,h-12);
    ctx.fillStyle="#f1f7fc";ctx.font="bold 14px Tahoma";ctx.textAlign="right";
    ctx.fillText("مدل سه‌بعدی تعاملی سنگ",w-14,19);
    ctx.fillStyle="#9fc4d8";ctx.font="10px Tahoma";ctx.textAlign="left";
    ctx.fillText(repeated?"تغییر صوتی در چند بازه":"در انتظار اختلاف تکرارشونده",14,19);
    ctx.fillStyle="#b8d5e5";ctx.font="10px Tahoma";ctx.textAlign="center";
    ctx.fillText("بکش = چرخش · دو انگشت/چرخ ماوس = بزرگ‌نمایی",w/2,39);
  }
  function changeRockZoom(delta){rockZoom=Math.max(.72,Math.min(1.55,rockZoom+delta));drawRockSection(rockLastValues,rockLastStability);}
  function resetRockView(){rockAngle=0;rockZoom=1;drawRockSection(rockLastValues,rockLastStability);}
  function initRockControls(){
    const canvas=$("eaRockSection");if(!canvas||canvas.dataset.controlsReady)return;
    canvas.dataset.controlsReady="1";
    canvas.style.touchAction="none";
    canvas.addEventListener("pointerdown",e=>{rockPointer={x:e.clientX,y:e.clientY,id:e.pointerId};canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener("pointermove",e=>{
      if(!rockPointer||rockPointer.id!==e.pointerId)return;
      rockAngle+=(e.clientX-rockPointer.x)*.012;
      rockZoom=Math.max(.72,Math.min(1.55,rockZoom-(e.clientY-rockPointer.y)*.0015));
      rockPointer={x:e.clientX,y:e.clientY,id:e.pointerId};
      drawRockSection(rockLastValues,rockLastStability);
    });
    const finish=()=>{rockPointer=null;};
    canvas.addEventListener("pointerup",finish);canvas.addEventListener("pointercancel",finish);
    canvas.addEventListener("wheel",e=>{e.preventDefault();changeRockZoom(e.deltaY < 0 ? 0.06 : -0.06);},{passive:false});
    $("rockZoomIn")?.addEventListener("click",()=>changeRockZoom(.12));
    $("rockZoomOut")?.addEventListener("click",()=>changeRockZoom(-.12));
    $("rockReset")?.addEventListener("click",resetRockView);
  }

  async function echoStage(stage){
    const a=$("echoBaseline"),b=$("echoTarget"); a.disabled=b.disabled=true;
    try{
      if(stage==="target"&&echoReference===null) throw new Error("ابتدا مرجع را ثبت کن.");
      $("echoStatus").textContent="میکروفون و بلندگو در حال آماده‌سازی...";
      const motionReady=await prepareMotionSensor();
      if(motionReady) $("echoStatus").textContent="حسگر حرکت آماده است؛ گوشی را ثابت نگه دار.";
      const capture=await captureEchoLevel(), level=capture.values;
      drawEchoProfile(capture.traces);
      if(stage==="baseline"){
        echoReference=level.slice(); echoAdvancedReference=capture;
        $("echoReadout").textContent="پنج پالس ثبت شد. «"+capture.motionFlags.filter(Boolean).length+" از ۵» پالس هنگام پایداری گوشی ثبت شد. نمودار شدت صدای دریافتی را نشان می‌دهد.";
        $("echoMeterFill").style.width="0%";
        $("echoStatus").textContent="مرجع ثبت شد؛ حالا جسم را پشت سنگ بگذار.";
      }else{
        const result=echoAdvancedReference?analyzeAdvancedEcho(echoAdvancedReference,capture):{signedMean:0,absMean:0,stability:0};
        const delta=result.signedMean;
        $("echoMeterFill").style.width=Math.min(100,result.absMean)+"%";
        $("echoReadout").textContent="اختلاف متقارن میانگین: "+result.absMean.toFixed(1)+"٪ · جهت تغییر: "+(delta>0?"افزایش":delta<0?"کاهش":"بدون تغییر مشخص")+" · پالس‌های پایدار: "+capture.motionFlags.filter(Boolean).length+" از ۵ · نمودار تصویر داخل سنگ نیست.";
        $("echoStatus").textContent="مقایسه ثبت شد.";
      }
    }catch(error){$("echoStatus").textContent="آزمایش انجام نشد: "+error.message;}
    finally{a.disabled=b.disabled=false;}
  }
  $("echoBaseline").addEventListener("click",()=>echoStage("baseline"));
  $("echoTarget").addEventListener("click",()=>echoStage("target"));
  window.addEventListener("pagehide",()=>{if(echoStream)echoStream.getTracks().forEach(t=>t.stop());if(echoContext)echoContext.close().catch(()=>{});});

  initRockControls();
  applyHiddenButtons();
  renderConversation();
  checkConnection(false);
})();
