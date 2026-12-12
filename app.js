(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const CORE_URL = "https://eli-core.msmtalane.workers.dev";
  const STORE = "eli-v1";
  const defaults = { apiUrl: CORE_URL, memories: [], messages: [], voiceEnabled: true };
  let state = { ...defaults, ...load() };
  if (!state.apiUrl) state.apiUrl = CORE_URL;
  if (!Array.isArray(state.messages)) state.messages = [];
  if (!Array.isArray(state.memories)) state.memories = [];
  if (typeof state.voiceEnabled !== "boolean") state.voiceEnabled = true;
  $("voiceEnabled").checked = state.voiceEnabled;
  $("voiceEnabled").addEventListener("change", event => { state.voiceEnabled = event.target.checked; save(); if (!state.voiceEnabled) stopSpeaking(); });
  let stream = null, facing = "environment", sending = false, recognition = null, listening = false;

  function load() {
    try {
      const current = localStorage.getItem(STORE);
      if (current) return JSON.parse(current);
      // Keep old keys intact; only copy their data into the current store.
      for (const key of ["spider-eli-v3", "spider-eli-v2", "spider-eli-v1"]) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const old = JSON.parse(raw);
        const migrated = {
          ...old,
          apiUrl: old.apiUrl || CORE_URL,
          memories: Array.isArray(old.memories) ? old.memories : [],
          messages: Array.isArray(old.messages) ? old.messages : [],
          legacySettings: old.settings || {}
        };
        localStorage.setItem(STORE, JSON.stringify(migrated));
        return migrated;
      }
    } catch (e) { console.warn("ELI storage read:", e); }
    return {};
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch (e) { say("فضای ذخیره‌سازی گوشی پر شده است. از گفتگو پشتیبان بگیر.", false); }
  }
  function status(value) { $("connectionStatus").textContent = value; }
  function showPanel(show) { $("settingsPanel").classList.toggle("hidden", !show); }
  function setMessage(value) { $("assistantMessage").textContent = value; }
  function stopSpeaking() {
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (_) {}
  }
  function say(value, speak = true) {
    setMessage(value);
    if (!speak || !state.voiceEnabled || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    try {
      stopSpeaking();
      const utterance = new SpeechSynthesisUtterance(String(value));
      utterance.lang = "fa-IR";
      utterance.rate = 0.96;
      utterance.pitch = 1;
      const voices = speechSynthesis.getVoices();
      const faVoice = voices.find(v => /^fa(-|_)/i.test(v.lang));
      if (faVoice) utterance.voice = faVoice;
      speechSynthesis.speak(utterance);
    } catch (e) { console.warn("ELI speech output:", e); }
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function renderConversation() {
    const root = $("conversationHistory");
    if (!root) return;
    root.innerHTML = state.messages.slice(-40).map(m =>
      `<div class="bubble ${m.role === "user" ? "user" : "eli"}"><small>${m.role === "user" ? "تو" : "الی"}</small><div>${escapeHtml(m.content)}</div></div>`
    ).join("");
    root.scrollTop = root.scrollHeight;
  }
  function coreUrl(path) { return state.apiUrl.replace(/\/+$/, "") + path; }

  async function checkConnection(announce = false) {
    if (!navigator.onLine) { status("بدون اینترنت"); if (announce) say("اینترنت گوشی در دسترس نیست.", false); return false; }
    status("در حال بررسی هسته...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(coreUrl("/health"), { method: "GET", cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
      status(data.configured ? "هسته آماده · Gemini" : "هسته آنلاین · کلید تنظیم نیست");
      if (announce) say(data.configured ? "اتصال به هسته برقرار است." : "هسته آنلاین است، اما کلید Gemini در سرور تنظیم نشده است.");
      return Boolean(data.configured);
    } catch (error) {
      status("هسته در دسترس نیست");
      if (announce) say(error.name === "AbortError" ? "زمان پاسخ هسته تمام شد." : "اتصال به هسته برقرار نشد: " + error.message, false);
      return false;
    } finally { clearTimeout(timeout); }
  }

  async function ask(input) {
    const q = String(input || "").trim();
    if (!q || sending) return;
    if (/^(ساکت شو|قطع صدا|بس کن|خاموش شو)$/i.test(q)) {
      stopSpeaking(); stopListening(); setMessage("باشه. ساکت می‌مانم."); return;
    }
    sending = true;
    const sendButton = $("sendButton");
    if (sendButton) sendButton.disabled = true;
    $("commandInput").value = "";
    state.messages.push({ role: "user", content: q, time: Date.now() });
    save(); renderConversation();
    setMessage("در حال دریافت پاسخ از الی...");
    status("در حال ارسال پیام");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);
    try {
      const response = await fetch(coreUrl("/api/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: q, history: state.messages.slice(-20), memories: state.memories.slice(-30) }),
        cache: "no-store", signal: controller.signal
      });
      let data;
      try { data = await response.json(); }
      catch (_) { throw new Error(`پاسخ سرور قابل خواندن نیست (HTTP ${response.status}).`); }
      if (!response.ok) throw new Error((data.error || "خطای سرور") + " [" + (data.code || response.status) + "]");
      const answer = String(data.reply || "پاسخی دریافت نشد.");
      state.messages.push({ role: "assistant", content: answer, time: Date.now() });
      save(); renderConversation(); say(answer);
      status("متصل · " + (data.model || "Gemini"));
    } catch (error) {
      status("خطا در ارتباط چت");
      const detail = error.name === "AbortError" ? "پاسخ‌گویی بیش از حد طول کشید؛ دوباره تلاش کن." : error instanceof TypeError ? "ارتباط شبکه یا CORS برقرار نشد." : error.message;
      say("الی نتوانست پاسخ بگیرد: " + detail, false);
    } finally {
      clearTimeout(timeout); sending = false;
      if (sendButton) sendButton.disabled = false;
    }
  }

  function stopListening() {
    if (recognition) { try { recognition.stop(); } catch (_) {} }
    recognition = null; listening = false;
    const button = $("voiceButton");
    if (button) { button.classList.remove("listening"); button.setAttribute("aria-label", "شروع گفتار"); }
  }
  function listen() {
    if (listening) { stopListening(); status("گفتار متوقف شد"); return; }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      say("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود. از Chrome اندروید استفاده کن یا پیام را تایپ کن.", false);
      return;
    }
    try {
      recognition = new SpeechRecognition();
      recognition.lang = "fa-IR";
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        listening = true; status("در حال گوش‌دادن...");
        $("voiceButton").classList.add("listening");
        $("voiceButton").setAttribute("aria-label", "توقف گفتار");
        setMessage("دارم گوش می‌دهم...");
      };
      recognition.onresult = event => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        if (transcript.trim()) ask(transcript);
      };
      recognition.onerror = event => {
        const messages = {
          "not-allowed": "اجازهٔ میکروفون داده نشده است. مجوز میکروفون مرورگر را فعال کن.",
          "service-not-allowed": "سرویس تشخیص گفتار در این مرورگر فعال نیست.",
          "no-speech": "صدایی تشخیص داده نشد. دوباره تلاش کن.",
          "network": "اینترنت برای تشخیص گفتار مرورگر لازم است و در دسترس نیست."
        };
        say(messages[event.error] || ("خطای میکروفون: " + event.error), false);
      };
      recognition.onend = () => {
        listening = false; recognition = null;
        $("voiceButton").classList.remove("listening");
        $("voiceButton").setAttribute("aria-label", "شروع گفتار");
        if (navigator.onLine) checkConnection(false);
      };
      recognition.start();
    } catch (error) { stopListening(); say("شروع میکروفون ناموفق بود: " + error.message, false); }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { say("مرورگر این دستگاه از دوربین پشتیبانی نمی‌کند."); return; }
    try {
      stopCamera();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
      $("cameraVideo").srcObject = stream;
      $("cameraVideo").style.opacity = "1";
      $("cameraPlaceholder").style.opacity = ".15";
      say("دوربین فعال شد.");
    } catch (error) { say("دسترسی دوربین داده نشد: " + error.message, false); }
  }
  function stopCamera() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null; $("cameraVideo").srcObject = null;
    $("cameraVideo").style.opacity = "0"; $("cameraPlaceholder").style.opacity = "1";
  }
  async function takePhoto() {
    if (!stream) { say("ابتدا دوربین را روشن کن."); return; }
    const video = $("cameraVideo"), canvas = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/jpeg", .9); link.download = "eli-photo.jpg"; link.click();
    say("عکس ذخیره شد.");
  }

  $("sendButton").addEventListener("click", () => ask($("commandInput").value));
  $("commandInput").addEventListener("keydown", event => { if (event.key === "Enter") ask($("commandInput").value); });
  $("voiceButton").addEventListener("click", listen);
  $("settingsButton").addEventListener("click", () => { $("apiUrl").value = state.apiUrl; showPanel(true); });
  $("checkConnection").addEventListener("click", () => checkConnection(true));
  $("closeSettings").addEventListener("click", () => showPanel(false));
  $("saveSettings").addEventListener("click", () => {
    const value = $("apiUrl").value.trim().replace(/\/+$/, "");
    if (!/^https:\/\//i.test(value)) { say("نشانی هسته باید با https شروع شود.", false); return; }
    state.apiUrl = value; save(); showPanel(false); checkConnection(true);
  });
  $("cameraStart").addEventListener("click", startCamera);
  $("cameraStop").addEventListener("click", stopCamera);
  $("cameraSwitch").addEventListener("click", () => { facing = facing === "environment" ? "user" : "environment"; startCamera(); });
  $("takePhoto").addEventListener("click", takePhoto);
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

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(error => console.warn("ELI service worker:", error)));
  }
  window.addEventListener("online", () => checkConnection(false));
  window.addEventListener("offline", () => status("بدون اینترنت"));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) checkConnection(false); });
  renderConversation();
  checkConnection(false);
})();
