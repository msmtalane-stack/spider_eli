/* Spider-Eli local prototype */
"use strict";

const $ = id => document.getElementById(id);
const STORE_KEY = "spider-eli-v3";
const defaults = { memories: [], settings: { clock: false } };
let state = loadState();
let stream = null;
let recognition = null;
let clockTimer = null;
let facingMode = "environment";
let toastTimer = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (saved && Array.isArray(saved.memories)) return {
      memories: saved.memories.filter(x => x && typeof x.text === "string"),
      settings: { clock: !!(saved.settings && saved.settings.clock) }
    };
  } catch (e) { console.warn("Memory load failed", e); }
  return structuredClone(defaults);
}
function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { toast("فضای ذخیره‌سازی دستگاه کافی نیست."); }
}
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function say(message, speak = true) {
  $("assistantMessage").textContent = message;
  $("hud").hidden = false;
  if (speak && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "fa-IR";
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }
}
function openPanel() { $("controlPanel").hidden = false; }
function closePanel() { $("controlPanel").hidden = true; }
function showClock() {
  const el = $("clockOverlay");
  const update = () => el.textContent = new Date().toLocaleTimeString("fa-IR", {hour:"2-digit", minute:"2-digit", second:"2-digit"});
  update();
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(update, 1000);
  $("hud").hidden = false;
  state.settings.clock = true;
  saveState();
}
function hideClock() {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = null;
  $("clockOverlay").textContent = "";
  state.settings.clock = false;
  saveState();
}
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return toast("برای دوربین باید سایت با HTTPS و مرورگر سازگار باز شود.");
  try {
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    $("cameraVideo").srcObject = stream;
    await $("cameraVideo").play();
    $("cameraStage").classList.add("active");
    $("cameraPlaceholder").hidden = true;
    toast("دوربین فعال شد.");
  } catch (e) {
    console.error(e);
    toast(e.name === "NotAllowedError" ? "اجازه دوربین داده نشد." : "فعال‌سازی دوربین ناموفق بود.");
  }
}
function stopCamera() {
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  $("cameraVideo").srcObject = null;
  $("cameraStage").classList.remove("active");
  $("cameraPlaceholder").hidden = false;
}
async function switchCamera() {
  facingMode = facingMode === "environment" ? "user" : "environment";
  if (stream) await startCamera();
}
function takePhoto() {
  const video = $("cameraVideo");
  if (!stream || !video.videoWidth) return toast("اول دوربین را روشن کن.");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/jpeg", .9);
  a.download = "spider-eli-photo.jpg";
  a.click();
  toast("عکس برای ذخیره آماده شد.");
}
function renderMemories() {
  const list = $("memoryList");
  list.replaceChildren();
  state.memories.forEach(item => {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = item.text;
    const del = document.createElement("button");
    del.type = "button"; del.textContent = "حذف";
    del.addEventListener("click", () => {
      state.memories = state.memories.filter(x => x.id !== item.id);
      saveState(); renderMemories();
    });
    li.append(span, del); list.append(li);
  });
}
function addMemory(event) {
  event.preventDefault();
  const input = $("memoryInput");
  const text = input.value.trim();
  if (!text) return;
  state.memories.unshift({ id: makeId(), text, createdAt: new Date().toISOString() });
  state.memories = state.memories.slice(0, 200);
  input.value = "";
  saveState(); renderMemories();
  say("این مورد در حافظه محلی ذخیره شد.");
}
function makeId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

function handleCommand(raw) {
  const command = raw.trim().toLowerCase();
  if (!command) return;
  if (command.includes("ساعت")) {
    showClock();
    say("ساعت را نمایش دادم.");
  } else if (command.includes("دوربین") && (command.includes("روشن") || command.includes("فعال"))) {
    startCamera(); say("در حال روشن کردن دوربین هستم.", false);
  } else if (command.includes("دوربین") && (command.includes("خاموش") || command.includes("ببند"))) {
    stopCamera(); say("دوربین خاموش شد.");
  } else if (command.includes("صفحه") && (command.includes("خالی") || command.includes("پاک"))) {
    clearScreen();
  } else if (command.includes("تنظیم")) {
    openPanel(); say("تنظیمات باز شد.");
  } else if (command.includes("پشتیبان") || command.includes("بکاپ")) {
    exportBackup(); say("در حال آماده‌سازی نسخه پشتیبان هستم.", false);
  } else if (command.startsWith("یادآوری کن") || command.startsWith("به خاطر بسپار") || command.startsWith("ذخیره کن")) {
    const memory = raw.replace(/^(یادآوری کن|به خاطر بسپار|ذخیره کن)\s*/i, "").trim();
    if (memory) {
      state.memories.unshift({id: makeId(), text: memory, createdAt: new Date().toISOString()});
      saveState(); renderMemories(); say("در حافظه محلی ذخیره کردم.");
    } else say("متن موردنظر را هم بگو.");
  } else {
    say("این فرمان در نسخه فعلی تعریف نشده. می‌توانی ساعت، دوربین، تنظیمات، حافظه یا پشتیبان را درخواست کنی.");
  }
}
function clearScreen() {
  closePanel();
  $("hud").hidden = true;
  $("assistantMessage").textContent = "";
  toast("صفحه پاک شد.");
}
function exportBackup() {
  const payload = { app: "Spider-Eli", version: 3, exportedAt: new Date().toISOString(), data: state };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "spider-eli-backup.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function importBackup() { $("backupFile").click(); }
async function readBackup(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incoming = parsed.data || parsed;
    if (!incoming || !Array.isArray(incoming.memories)) throw new Error("Invalid backup");
    if (!confirm("حافظه فعلی با نسخه پشتیبان جایگزین شود؟")) return;
    state = { memories: incoming.memories.filter(x => x && typeof x.text === "string"), settings: { clock: false } };
    saveState(); renderMemories(); say("نسخه پشتیبان بازیابی شد.");
  } catch (e) { toast("فایل پشتیبان معتبر نیست."); }
  finally { event.target.value = ""; }
}
function startListening() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return toast("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود. از فرمان متنی استفاده کن.");
  if (recognition) recognition.stop();
  recognition = new SpeechRecognition();
  recognition.lang = "fa-IR";
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.onstart = () => { $("listeningStatus").hidden = false; $("hud").hidden = false; };
  recognition.onend = () => { $("listeningStatus").hidden = true; };
  recognition.onerror = event => toast("خطای میکروفون/گفتار: " + event.error);
  recognition.onresult = event => {
    const text = event.results[0][0].transcript;
    $("commandInput").value = text;
    handleCommand(text);
  };
  try { recognition.start(); }
  catch (e) { toast("شروع شنیدن ممکن نشد."); }
}
function stopListening() {
  if (recognition) recognition.stop();
  $("listeningStatus").hidden = true;
}
function setup() {
  $("wakeButton").addEventListener("click", () => {
    $("hud").hidden = false;
    say("بیدارم. فرمانت را بگو یا تنظیمات را باز کن.");
  });
  $("settingsButton").addEventListener("click", openPanel);
  $("closePanel").addEventListener("click", closePanel);
  $("startCamera").addEventListener("click", startCamera);
  $("stopCamera").addEventListener("click", stopCamera);
  $("switchCamera").addEventListener("click", switchCamera);
  $("takePhoto").addEventListener("click", takePhoto);
  $("startListening").addEventListener("click", startListening);
  $("stopListening").addEventListener("click", stopListening);
  $("toggleClock").addEventListener("click", () => state.settings.clock ? hideClock() : showClock());
  $("clearScreen").addEventListener("click", clearScreen);
  $("commandForm").addEventListener("submit", e => {
    e.preventDefault(); handleCommand($("commandInput").value); $("commandInput").value = "";
  });
  $("memoryForm").addEventListener("submit", addMemory);
  $("exportBackup").addEventListener("click", exportBackup);
  $("importBackup").addEventListener("click", importBackup);
  $("backupFile").addEventListener("change", readBackup);
  renderMemories();
  if (state.settings.clock) showClock();
  $("connectionStatus").textContent = navigator.onLine ? "اتصال اینترنت" : "حالت آفلاین";
  window.addEventListener("online", () => $("connectionStatus").textContent = "اتصال اینترنت");
  window.addEventListener("offline", () => $("connectionStatus").textContent = "حالت آفلاین");
  window.addEventListener("pagehide", () => { stopCamera(); stopListening(); });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(err => console.warn("SW", err));
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
else setup();
