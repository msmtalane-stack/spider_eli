/* Spider-Eli V2: camera-first interface. Camera and backup are user-initiated. */
const $ = id => document.getElementById(id);
const STORE = "spider-eli-v1";
const BACKUP_VERSION = 1;
let state;
try {
  state = JSON.parse(localStorage.getItem(STORE) || '{"tasks":[],"reminders":[],"fired":[]}');
  if (!state || !Array.isArray(state.tasks) || !Array.isArray(state.reminders)) throw new Error("bad state");
} catch {
  state = {tasks:[], reminders:[], fired:[]};
}
let cameraStream = null;
let clockTimer = null;

function save(){ localStorage.setItem(STORE, JSON.stringify(state)); }
function toast(message){
  const node=$("toast"); node.textContent=message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>node.classList.remove("show"),2500);
}
function showPanel(id){ $(id).classList.remove("hidden"); }
function hidePanel(id){ $(id).classList.add("hidden"); }
function stopCamera(){
  if(cameraStream){ cameraStream.getTracks().forEach(track=>track.stop()); cameraStream=null; }
  $("cameraVideo").srcObject=null;
  $("cameraStage").classList.remove("camera-on");
  hidePanel("hud"); hidePanel("snapshotPreview");
  $("cameraMessage").textContent="دوربین خاموش است";
  $("startCamera").classList.remove("hidden");
}
async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia){
    toast("این مرورگر دسترسی دوربین را پشتیبانی نمی‌کند یا سایت HTTPS نیست."); return;
  }
  try{
    cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    $("cameraVideo").srcObject=cameraStream;
    $("cameraStage").classList.add("camera-on");
    showPanel("hud"); $("startCamera").classList.add("hidden");
    toast("دوربین فعال شد");
  }catch(error){
    const message=error.name==="NotAllowedError"?"اجازه دوربین داده نشد.":"دوربین در دسترس نیست.";
    toast(message);
  }
}
$("startCamera").addEventListener("click",startCamera);
$("closeCamera").addEventListener("click",()=>{stopCamera();toast("دوربین خاموش شد");});
$("menuToggle").addEventListener("click",()=>showPanel("controlPanel"));
$("hidePanel").addEventListener("click",()=>hidePanel("controlPanel"));
$("clockButton").addEventListener("click",()=>{
  $("clockOverlay").classList.toggle("hidden");
  if(!$("clockOverlay").classList.contains("hidden")) updateClock();
});
function updateClock(){
  $("clockOverlay").textContent=new Intl.DateTimeFormat("fa-IR",{hour:"2-digit",minute:"2-digit"}).format(new Date());
}
clockTimer=setInterval(()=>{if(!$("clockOverlay").classList.contains("hidden"))updateClock();},1000);

function openWork(title,content){
  $("workTitle").textContent=title;
  $("workContent").innerHTML=content;
  showPanel("workPanel"); hidePanel("controlPanel");
}
$("closeWorkPanel").addEventListener("click",()=>hidePanel("workPanel"));
function escapeHTML(value){
  return String(value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function renderTasks(){
  const rows=state.tasks.length?state.tasks.map(task=>`
    <div class="work-item" data-id="${escapeHTML(task.id)}">
      <span>${task.done?"✓ ":""}${escapeHTML(task.title)} ${task.time?`<small>${escapeHTML(task.time)}</small>`:""}</span>
      <button class="toggle-task" aria-label="تغییر وضعیت">◯</button>
      <button class="delete-task" aria-label="حذف">×</button>
    </div>`).join(""):'<p class="panel-note">هنوز کاری ثبت نشده.</p>';
  openWork("کارها",`<div class="work-list">${rows}</div>`);
  $("quickTaskForm").classList.remove("hidden"); $("quickReminderForm").classList.add("hidden");
  $("workContent").querySelectorAll(".work-item").forEach(row=>{
    const task=state.tasks.find(t=>t.id===row.dataset.id);
    row.querySelector(".toggle-task").onclick=()=>{task.done=!task.done;save();renderTasks();};
    row.querySelector(".delete-task").onclick=()=>{state.tasks=state.tasks.filter(t=>t.id!==task.id);save();renderTasks();};
  });
}
function dateText(value){
  try{return new Date(value).toLocaleString("fa-IR",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});}
  catch{return value;}
}
function renderReminders(){
  const rows=state.reminders.slice().sort((a,b)=>new Date(a.at)-new Date(b.at));
  const html=rows.length?rows.map(r=>`
    <div class="work-item" data-id="${escapeHTML(r.id)}">
      <span>${escapeHTML(r.title)}<br><small>${escapeHTML(dateText(r.at))}</small></span>
      <button class="delete-reminder" aria-label="حذف">×</button>
    </div>`).join(""):'<p class="panel-note">هنوز یادآوری‌ای نداری.</p>';
  openWork("یادآورها",`<div class="work-list">${html}</div>`);
  $("quickTaskForm").classList.add("hidden"); $("quickReminderForm").classList.remove("hidden");
  $("workContent").querySelectorAll(".work-item").forEach(row=>{
    row.querySelector(".delete-reminder").onclick=()=>{state.reminders=state.reminders.filter(r=>r.id!==row.dataset.id);save();renderReminders();};
  });
}
$("tasksButton").addEventListener("click",renderTasks);
$("remindersButton").addEventListener("click",renderReminders);
$("quickTaskForm").addEventListener("submit",event=>{
  event.preventDefault(); const title=$("quickTaskInput").value.trim(); if(!title)return;
  state.tasks.push({id:crypto.randomUUID?.()||String(Date.now()),title,time:"",done:false,created:Date.now()});
  save(); $("quickTaskInput").value=""; renderTasks(); toast("کار ذخیره شد");
});
$("quickReminderForm").addEventListener("submit",event=>{
  event.preventDefault(); const title=$("quickReminderInput").value.trim(),at=$("quickReminderAt").value;
  if(!title||!at){toast("عنوان و زمان را وارد کن");return;}
  if(new Date(at).getTime()<=Date.now()){toast("زمان باید در آینده باشد");return;}
  state.reminders.push({id:crypto.randomUUID?.()||String(Date.now()),title,at,fired:false});
  save(); $("quickReminderInput").value=""; $("quickReminderAt").value=""; renderReminders(); toast("یادآوری ثبت شد");
  if("Notification" in window && Notification.permission==="default") Notification.requestPermission();
});

$("captureButton").addEventListener("click",()=>{
  if(!cameraStream){toast("اول دوربین را فعال کن");return;}
  const video=$("cameraVideo"),canvas=$("captureCanvas");
  if(!video.videoWidth){toast("تصویر دوربین هنوز آماده نیست");return;}
  canvas.width=video.videoWidth; canvas.height=video.videoHeight;
  canvas.getContext("2d").drawImage(video,0,0);
  $("snapshotImage").src=canvas.toDataURL("image/jpeg",.88);
  showPanel("snapshotPreview"); hidePanel("controlPanel");
});
$("retakePhoto").addEventListener("click",()=>hidePanel("snapshotPreview"));
$("closePreview").addEventListener("click",()=>hidePanel("snapshotPreview"));

function exportBackup(){
  const payload={product:"Spider-Eli",backupVersion:BACKUP_VERSION,createdAt:new Date().toISOString(),state};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=`spider-eli-backup-${new Date().toISOString().slice(0,10)}.json`;
  a.click();URL.revokeObjectURL(url);
  toast("فایل پشتیبان روی دستگاه ذخیره شد");
}
$("backupButton").addEventListener("click",()=>{
  const confirmed=confirm("پشتیبان شامل کارها و یادآوری‌هاست. فایل را در جای امن نگه دار. ادامه می‌دهی؟");
  if(confirmed)exportBackup();
});
$("restoreButton").addEventListener("click",()=>$("restoreFile").click());
$("restoreFile").addEventListener("change",async event=>{
  const file=event.target.files?.[0]; if(!file)return;
  try{
    const backup=JSON.parse(await file.text());
    if(backup.product!=="Spider-Eli"||!backup.state||!Array.isArray(backup.state.tasks)||!Array.isArray(backup.state.reminders))throw new Error("invalid");
    if(!confirm("بازیابی، اطلاعات فعلی این مرورگر را جایگزین می‌کند. ادامه می‌دهی؟"))return;
    state={tasks:backup.state.tasks,reminders:backup.state.reminders,fired:Array.isArray(backup.state.fired)?backup.state.fired:[]};
    save();toast("اطلاعات بازیابی شد");
  }catch{toast("فایل پشتیبان معتبر نیست");}
  finally{event.target.value="";}
});
$("privacyButton").addEventListener("click",()=>{
  openWork("حریم خصوصی",`
    <div class="work-list">
      <div class="work-item"><span>دوربین</span><small>${cameraStream?"فعال":"خاموش"}</small></div>
      <div class="work-item"><span>میکروفون</span><small>در این نسخه استفاده نمی‌شود</small></div>
      <div class="work-item"><span>ذخیره‌سازی</span><small>حافظه همین مرورگر</small></div>
      <div class="work-item"><span>قفل مالک و تشخیص صدا</span><small>هنوز پیاده‌سازی نشده</small></div>
    </div>
    <p class="panel-note">این نسخه هنوز قفل امنیتی واقعی، تشخیص صدای مالک، پشتیبان ابری یا اتصال هوش مصنوعی ندارد. فایل پشتیبان فعلی رمزگذاری نشده است؛ آن را فقط در محل امن نگه دار.</p>`);
  $("quickTaskForm").classList.add("hidden"); $("quickReminderForm").classList.add("hidden");
});

function checkReminders(){
  const now=Date.now(); let changed=false;
  state.reminders.forEach(r=>{
    if(!r.fired && new Date(r.at).getTime()<=now){
      r.fired=true;changed=true;toast("یادآوری: "+r.title);
      if("Notification" in window && Notification.permission==="granted"){
        new Notification("Spider-Eli",{body:r.title,tag:r.id});
      }
      if("vibrate" in navigator)navigator.vibrate([180,80,180]);
    }
  });
  if(changed)save();
}
function updateConnection(){}
window.addEventListener("pagehide",stopCamera);
document.addEventListener("visibilitychange",()=>{if(document.hidden)stopCamera();});
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
checkReminders();setInterval(checkReminders,15000);
