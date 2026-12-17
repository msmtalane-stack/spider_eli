(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const CORE_URL = "https://eli-core.msmtalane.workers.dev";
  const STORE = "eli-v1";
  const defaults = { apiUrl: CORE_URL, memories: [], messages: [], voiceEnabled: true, autoBackup: true, hiddenButtons: [], blankScreen: false };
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
  let micStarting = false;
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
  function setMessage(value) { const node = $("assistantMessage"); if (node) node.textContent = value; }
  function showPanel(show) { $("settingsPanel").classList.toggle("hidden", !show); }
  function stopSpeaking() {
    speechToken++;
    speechActive = false;
    $("holoImage")?.classList.remove("is-speaking");
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (_) {}
    if (listeningWanted) startRecognition();
  }
  function say(value, speak = true) {
    const text = String(value || "");
    setMessage(text);
    if (!speak || !state.voiceEnabled || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    const token = ++speechToken;
    speechActive = true;
    try {
      speechSynthesis.cancel();
      if (recognition) { try { recognition.stop(); } catch (_) {} }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fa-IR";
      utterance.rate = 0.94;
      utterance.pitch = 1;
      utterance.volume = 1;
      const voices = speechSynthesis.getVoices();
      const faVoice = voices.find(voice => /^fa(-|_)/i.test(voice.lang));
      if (faVoice) utterance.voice = faVoice;
      utterance.onstart = () => { if (token === speechToken) { speechActive = true; $("holoImage")?.classList.add("is-speaking"); } };
      utterance.onend = utterance.onerror = () => {
        if (token !== speechToken) return;
        speechActive = false;
        $("holoImage")?.classList.remove("is-speaking");
        if (listeningWanted) setTimeout(startRecognition, 250);
      };
      // Some Android browsers need the speech queue resumed after cancel().
      speechSynthesis.resume();
      setTimeout(() => { if (token === speechToken) speechSynthesis.speak(utterance); }, 120);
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
    $("welcomePanel").style.display = messages.length ? "none" : "flex";
    root.innerHTML = messages.length ? messages.map(message =>
      `<div class="bubble ${message.role === "user" ? "user" : "eli"}"><small>${message.role === "user" ? "تو" : "الی"}</small><div>${escapeHtml(message.content)}</div></div>`
    ).join("") : '<div class="empty-state">هنوز گفت‌وگویی شروع نشده است.</div>';
    root.scrollTop = root.scrollHeight;
  }
  function coreUrl(path) { return state.apiUrl.replace(/\/+$/, "") + path; }
  async function checkConnection(announce = false) {
    if (!navigator.onLine) { status("بدون اینترنت"); if (announce) say("اینترنت گوشی در دسترس نیست.", false); return false; }
    status("در حال بررسی هسته...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(coreUrl("/health"), { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
      status(data.configured ? "هسته آماده · Gemini Vision" : "هسته آنلاین · کلید تنظیم نیست");
      if (announce) say(data.vision ? "هسته الی و بینایی تصویر آماده‌اند." : "هسته آنلاین است، اما قابلیت بینایی هنوز فعال نیست.");
      return Boolean(data.configured && data.vision);
    } catch (error) {
      status("هسته در دسترس نیست");
      if (announce) say(error.name === "AbortError" ? "زمان پاسخ هسته تمام شد." : "اتصال به هسته برقرار نشد: " + error.message, false);
      return false;
    } finally { clearTimeout(timeout); }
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
      say(answer);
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
  async function startRecognition() {
    if (!listeningWanted || speechActive || recognition || sending || micStarting) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { say("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود. Chrome اندروید را به‌روز کن یا پیام را تایپ کن.", false); listeningWanted = false; updateMic(); return; }
    micStarting = true;
    try {
      // Ask for microphone permission explicitly on the first tap; stop the probe
      // stream immediately because SpeechRecognition opens its own microphone.
      if (navigator.mediaDevices?.getUserMedia) {
        const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
        probe.getTracks().forEach(track => track.stop());
      }
      if (!listeningWanted) return;
      const current = new SpeechRecognition();
      recognition = current;
      current.lang = "fa-IR";
      current.interimResults = true;
      current.continuous = true;
      current.maxAlternatives = 3;
      current.onstart = () => { status("الی گوش می‌دهد..."); updateMic(); };
      current.onresult = event => {
        let heard = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript || "";
          if (result.isFinal && transcript.trim()) heard += transcript.trim() + " ";
        }
        if (heard.trim()) {
          try { current.stop(); } catch (_) {}
          updateMic();
          ask(heard.trim());
        }
      };
      current.onerror = event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          listeningWanted = false;
          status("مجوز میکروفون بسته است");
          setMessage("مجوز میکروفون Chrome را برای این سایت فعال کن؛ سپس دوباره روی میکروفون بزن.");
          updateMic();
        } else if (event.error === "audio-capture") {
          status("میکروفون در دسترس نیست");
          setMessage("میکروفون توسط برنامه دیگری اشغال شده یا در دسترس نیست.");
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          status("خطای میکروفون");
          setMessage("خطای تشخیص صدا: " + event.error);
        }
      };
      current.onend = () => {
        if (recognition === current) recognition = null;
        updateMic();
        if (listeningWanted && !speechActive && !sending) setTimeout(startRecognition, 350);
      };
      current.start();
    } catch (error) {
      recognition = null;
      if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
        listeningWanted = false;
        status("مجوز میکروفون بسته است");
        setMessage("اجازهٔ میکروفون را در تنظیمات سایت Chrome فعال کن و دوباره امتحان کن.");
      } else {
        setMessage("میکروفون شروع نشد: " + (error?.message || error));
      }
      updateMic();
    } finally { micStarting = false; }
  }
  function updateMic() {
    $("voiceButton").classList.toggle("listening", listeningWanted);
    $("voiceButton").setAttribute("aria-label", listeningWanted ? "توقف گوش‌دادن" : "شروع گوش‌دادن");
    $("voiceButton").textContent = listeningWanted ? "■" : "🎙";
  }
  function listenToggle() {
    try { if ("speechSynthesis" in window) { speechSynthesis.getVoices(); speechSynthesis.resume(); } } catch (_) {}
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
      $("visionStage").classList.add("open");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      $("cameraVideo").srcObject = stream;
      await $("cameraVideo").play().catch(() => {});
      $("visionStage").classList.add("open");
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
    if ($("visionStage")) $("visionStage").classList.remove("open");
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
    if (!stream || !$("analysisToggle")?.checked) return;
    if (analyzing || sending) {
      visionTimer = setTimeout(analyzeFrame, 700);
      return;
    }
    analyzing = true;
    $("analysisStatus").textContent = "در حال تحلیل...";
    try {
      const prompt = "این فریم تازه از دوربین زنده است. محیط و اشیای قابل مشاهده را بررسی کن. مشاهده قبلی من: " + (lastObservation || "ندارد") + ". فقط اگر نکته تازه، تغییر مهم یا هشدار قابل مشاهده‌ای وجود دارد، کوتاه و طبیعی به فارسی گزارش بده. اگر تغییر معناداری نیست دقیقاً [NO_CHANGE] بنویس. چیزهای ریز و مهمی را که ممکن است کاربر متوجهشان نشده باشد هم گوشزد کن؛ فقط موارد واقعاً قابل مشاهده را بگو. محدوده کور دوربین، فاصله دقیق، امنیت مسیر یا چیزی خارج از تصویر را قطعی اعلام نکن.";
      const answer = await postVision(prompt);
      if (answer.trim() !== "[NO_CHANGE]") {
        lastObservation = answer.slice(0, 700);
        addMessage("assistant", answer);
        say(answer);
      }
      $("analysisStatus").textContent = "تحلیل زنده فعال";
    } catch (error) {
      $("analysisStatus").textContent = "خطا در تحلیل";
      status("خطا در بینایی");
      if (/401|403|کلید|GEMINI/.test(error.message)) say("تحلیل تصویر با خطا روبه‌رو شد: " + error.message, false);
    } finally {
      analyzing = false;
      // Wait 2.5 seconds after each completed analysis before capturing the next frame.
      // This prevents overlapping Gemini requests and reduces device/API load.
      if (stream && $("analysisToggle")?.checked) visionTimer = setTimeout(analyzeFrame, 2500);
    }
  }
  function startVisionLoop() {
    stopVisionLoop();
    if (!stream) { $("analysisToggle").checked = false; say("برای تحلیل زنده ابتدا دوربین را روشن کن."); return; }
    $("analysisStatus").textContent = "تحلیل فوری شروع شد";
    analyzeFrame();
  }
  function stopVisionLoop() {
    if (visionTimer) clearTimeout(visionTimer);
    visionTimer = null;
    if ($("analysisStatus")) $("analysisStatus").textContent = "تحلیل خاموش";
  }

  function updateBackupStatus() {
    const node = $("backupStatus"); if (!node) return;
    try {
      const backups = JSON.parse(localStorage.getItem("eli-weekly-backups") || "[]");
      node.textContent = backups.length ? `پشتیبان خودکار محلی: ${backups.length} نسخهٔ اخیر · آخرین ذخیره: ${new Date(backups[backups.length-1].time).toLocaleDateString("fa-IR")}` : "هنوز پشتیبان هفتگی ساخته نشده است.";
    } catch (_) { node.textContent = "وضعیت پشتیبان در دسترس نیست."; }
  }
  function runWeeklyBackup() {
    if (state.autoBackup === false) return;
    try {
      const key = "eli-weekly-backups";
      const backups = JSON.parse(localStorage.getItem(key) || "[]");
      const now = Date.now(), last = backups.length ? backups[backups.length-1].time : 0;
      if (!last || now-last >= 7*24*60*60*1000) {
        backups.push({time:now, data:{...state, autoBackup:true}});
        localStorage.setItem(key, JSON.stringify(backups.slice(-8)));
      }
      updateBackupStatus();
    } catch (error) { console.warn("ELI weekly backup:", error); if ($("backupStatus")) $("backupStatus").textContent="فضای ذخیره‌سازی برای پشتیبان کافی نیست."; }
  }
  $("sendButton").addEventListener("click", () => ask($("commandInput").value));
  $("commandInput").addEventListener("keydown", event => { if (event.key === "Enter") ask($("commandInput").value); });
  $("voiceButton").addEventListener("click", listenToggle);
  $("stopSpeaking").addEventListener("click", stopSpeaking);
  $("settingsButton").addEventListener("click", () => { $("apiUrl").value = state.apiUrl; showPanel(true); });
  $("hologramToggle").addEventListener("click", () => {
    const preview = $("holoPreview");
    const opening = preview.classList.contains("hidden");
    preview.classList.toggle("hidden", !opening);
    preview.setAttribute("aria-hidden", String(!opening));
    $("hologramToggle").setAttribute("aria-expanded", String(opening));
    $("hologramToggle").textContent = opening ? "بستن هولوگرام" : "نمایش هولوگرام الی";
  });
  $("closeSettings").addEventListener("click", () => showPanel(false));
  $("checkConnection").addEventListener("click", () => checkConnection(true));
  $("saveSettings").addEventListener("click", () => {
    const value = $("apiUrl").value.trim().replace(/\/+$/, "");
    if (!/^https:\/\//i.test(value)) { say("نشانی هسته باید با https شروع شود.", false); return; }
    state.apiUrl = value; save(); showPanel(false); checkConnection(true);
  });
  $("voiceEnabled").checked = state.voiceEnabled;
  $("autoBackup").checked = state.autoBackup !== false;
  $("voiceEnabled").addEventListener("change", event => { state.voiceEnabled = event.target.checked; save(); if (!state.voiceEnabled) stopSpeaking(); });
  $("autoBackup").addEventListener("change", event => { state.autoBackup = event.target.checked; save(); if (state.autoBackup) runWeeklyBackup(); updateBackupStatus(); });
  $("cameraStart").addEventListener("click", startCamera);
  $("cameraOpen").addEventListener("click", () => { $("visionStage").classList.add("open"); if (!stream) startCamera(); });
  $("cameraStop").addEventListener("click", stopCamera);
  $("cameraSwitch").addEventListener("click", () => { facing = facing === "environment" ? "user" : "environment"; startCamera(); });
  $("takePhoto").addEventListener("click", takePhoto);
  $("analysisToggle").addEventListener("change", event => { if (event.target.checked) startVisionLoop(); else stopVisionLoop(); });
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
  applyHiddenButtons();
  renderConversation();
  runWeeklyBackup();
  updateBackupStatus();
  checkConnection(false);
})();
