/* Spider-Eli V2 - camera-first phone prototype */
"use strict";
const $ = id => document.getElementById(id);
const STORE = "spider-eli-v2";
const DEFAULT_STATE = {tasks: [], reminders: []};
let state = loadState();
let cameraStream = null;
let clockTimer = null;
let toastTimer = null;
let facingMode = "environment";

function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE) || "null");
    if (parsed && Array.isArray(parsed.tasks) && Array.isArray(parsed.reminders)) return parsed;
  } catch (error) { console.warn("Could not read saved data", error); }
  return structuredCloneSafe(DEFAULT_STATE);
}
function structuredCloneSafe(value) { return JSON.parse(JSON.stringify(value)); }
function saveState() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch (error) { showToast("ذخیره‌سازی انجام نشد؛ فضای مرورگر را بررسی کن."); }
}
function showToast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function renderTasks() {
  const list = $("taskList");
  list.replaceChildren();
  state.tasks.forEach(task => {
    const li = document.createElement("li");
    if (task.done) li.classList.add("done");
    const text = document.createElement("span");
    text.textContent = task.text;
    const done = document.createElement("button");
    done.type = "button"; done.textContent = task.done ? "بازگردانی" : "انجام شد";
    done.addEventListener("click", () => { task.done = !task.done; saveState(); renderTasks(); });
    const del = document.createElement("button");
    del.type = "button"; del.textContent = "حذف";
    del.addEventListener("click", () => { state.tasks = state.tasks.filter(x => x.id !== task.id); saveState(); renderTasks(); });
    li.append(text, done, del); list.append(li);
  });
}
function renderReminders() {
  const list = $("reminderList");
  list.replaceChildren();
  state.reminders.forEach(reminder => {
    const li = document.createElement("li");
    const text = document.createElement("span");
    const date = new Date(reminder.time);
    text.textContent = `${reminder.text} — ${Number.isNaN(date.getTime()) ? reminder.time : date.toLocaleString("fa-IR")}`;
    const del = document.createElement("button");
    del.type = "button"; del.textContent = "حذف";
    del.addEventListener("click", () => { state.reminders = state.reminders.filter(x => x.id !== reminder.id); saveState(); renderReminders(); });
    li.append(text, del); list.append(li);
  });
}
function addTask(event) {
  event.preventDefault();
  const input = $("taskInput");
  const text = input.value.trim();
  if (!text) return;
  state.tasks.push({id: makeId(), text, done: false});
  input.value = ""; saveState(); renderTasks(); showToast("کار ذخیره شد.");
}
function addReminder(event) {
  event.preventDefault();
  const text = $("reminderText").value.trim();
  const time = $("reminderTime").value;
  if (!text || !time) return;
  const when = new Date(time);
  if (Number.isNaN(when.getTime())) return showToast("زمان یادآور معتبر نیست.");
  state.reminders.push({id: makeId(), text, time: when.toISOString(), notified: false});
  $("reminderText").value = ""; $("reminderTime").value = "";
  saveState(); renderReminders(); showToast("یادآور ثبت شد.");
}
function makeId() { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("این مرورگر به دوربین دسترسی نمی‌دهد. سایت را با Chrome و آدرس HTTPS باز کن.");
    return;
  }
  $("startCamera").disabled = true;
  $("cameraHint").textContent = "در حال درخواست اجازه دوربین...";
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {facingMode: {ideal: facingMode}, width: {ideal: 1280}, height: {ideal: 720}}
    });
    const video = $("cameraVideo");
    video.srcObject = cameraStream;
    await video.play();
    $("cameraStage").classList.add("active");
    $("cameraPlaceholder").hidden = true;
    $("cameraState").textContent = "روشن";
    $("privacyCamera").textContent = "روشن";
    $("stopCamera").disabled = false;
    $("takePhoto").disabled = false;
    $("switchCamera").disabled = false;
    $("cameraHint").textContent = "دوربین فعال است. تصویر فقط در همین صفحه نمایش داده می‌شود.";
    showToast("دوربین فعال شد.");
  } catch (error) {
    console.error("Camera error:", error);
    let message = "دسترسی به دوربین انجام نشد.";
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") message = "اجازه دوربین رد شده؛ مجوز دوربین Chrome را فعال کن.";
    else if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") message = "دوربینی در دستگاه پیدا نشد.";
    else if (error.name === "NotReadableError") message = "دوربین در برنامه دیگری در حال استفاده است.";
    else if (error.name === "OverconstrainedError") message = "تنظیم دوربین پشتیبانی نشد؛ دوباره تلاش کن.";
    $("cameraHint").textContent = message;
    showToast(message);
  } finally {
    $("startCamera").disabled = false;
  }
}
function stopCamera() {
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
  cameraStream = null;
  $("cameraVideo").srcObject = null;
  $("cameraStage").classList.remove("active");
  $("cameraPlaceholder").hidden = false;
  $("cameraState").textContent = "خاموش";
  $("privacyCamera").textContent = "خاموش";
  $("stopCamera").disabled = true;
  $("takePhoto").disabled = true;
  $("switchCamera").disabled = true;
  $("cameraHint").textContent = "دوربین خاموش است. برای شروع دوباره دکمه فعال‌کردن دوربین را بزن.";
}
async function switchCamera() {
  facingMode = facingMode === "environment" ? "user" : "environment";
  const wasActive = Boolean(cameraStream);
  if (wasActive) { stopCamera(); await startCamera(); }
}
function takePhoto() {
  const video = $("cameraVideo");
  if (!cameraStream || !video.videoWidth) return showToast("اول دوربین را فعال کن.");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  $("photoPreview").src = canvas.toDataURL("image/jpeg", .88);
  $("photoResult").hidden = false;
  showToast("تصویر ثبت شد؛ فقط در همین صفحه است.");
}
function toggleClock() {
  const overlay = $("clockOverlay");
  if (clockTimer) {
    clearInterval(clockTimer); clockTimer = null; overlay.hidden = true;
    $("toggleClock").textContent = "نمایش ساعت";
    return;
  }
  const update = () => overlay.textContent = new Date().toLocaleTimeString("fa-IR", {hour:"2-digit", minute:"2-digit", second:"2-digit"});
  update(); clockTimer = setInterval(update, 1000); overlay.hidden = false;
  $("toggleClock").textContent = "پنهان‌کردن ساعت";
}
function exportBackup() {
  const blob = new Blob([JSON.stringify({version: 2, exportedAt: new Date().toISOString(), data: state}, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "spider-eli-backup.json"; a.click();
  URL.revokeObjectURL(url);
  showToast("فایل پشتیبان ساخته شد؛ آن را خصوصی نگه دار.");
}
function importBackup() { $("backupFile").click(); }
async function readBackup(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const imported = data.data || data;
    if (!Array.isArray(imported.tasks) || !Array.isArray(imported.reminders)) throw new Error("invalid");
    if (!confirm("اطلاعات فعلی با نسخه پشتیبان جایگزین شود؟")) return;
    state = {tasks: imported.tasks, reminders: imported.reminders};
    saveState(); renderTasks(); renderReminders(); showToast("پشتیبان بازیابی شد.");
  } catch (error) { showToast("فایل پشتیبان معتبر نیست."); }
  finally { event.target.value = ""; }
}
function checkReminders() {
  const now = Date.now();
  let changed = false;
  state.reminders.forEach(item => {
    const time = new Date(item.time).getTime();
    if (!item.notified && Number.isFinite(time) && time <= now) {
      item.notified = true; changed = true;
      showToast(`یادآور: ${item.text}`);
      if ("Notification" in window && Notification.permission === "granted") new Notification("یادآور Spider-Eli", {body:item.text});
    }
  });
  if (changed) saveState();
}
async function setupNotifications() {
  if (!("Notification" in window) || Notification.permission !== "default") return;
  // Request only after an explicit reminder is added, not on page load.
}
function setup() {
  $("taskForm").addEventListener("submit", addTask);
  $("reminderForm").addEventListener("submit", addReminder);
  $("startCamera").addEventListener("click", startCamera);
  $("stopCamera").addEventListener("click", stopCamera);
  $("takePhoto").addEventListener("click", takePhoto);
  $("switchCamera").addEventListener("click", switchCamera);
  $("toggleClock").addEventListener("click", toggleClock);
  $("deletePhoto").addEventListener("click", () => { $("photoPreview").removeAttribute("src"); $("photoResult").hidden = true; });
  $("exportBackup").addEventListener("click", exportBackup);
  $("importBackup").addEventListener("click", importBackup);
  $("backupFile").addEventListener("change", readBackup);
  renderTasks(); renderReminders();
  $("connectionStatus").textContent = navigator.onLine ? "آماده" : "آفلاین";
  window.addEventListener("online", () => $("connectionStatus").textContent = "آماده");
  window.addEventListener("offline", () => $("connectionStatus").textContent = "آفلاین");
  window.addEventListener("pagehide", stopCamera);
  setInterval(checkReminders, 15000);
  setupServiceWorker();
}
async function setupServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register("./sw.js", {updateViaCache:"none"});
    registration.update().catch(() => {});
  } catch (error) { console.warn("Service worker registration failed", error); }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
else setup();
