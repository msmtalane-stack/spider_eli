const $ = id => document.getElementById(id);
const STORE = "spider-eli-v1";
let state = JSON.parse(localStorage.getItem(STORE) || '{"tasks":[],"reminders":[],"fired":[]}');
const fa = n => new Intl.NumberFormat("fa-IR").format(n);
function save(){ localStorage.setItem(STORE, JSON.stringify(state)); render(); }
function toast(msg){ const t=$("toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2400); }
function dateText(value){try{return new Date(value).toLocaleString("fa-IR",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});}catch{return value;}}
function render(){
  const today=new Date().toDateString();
  const todays=state.tasks.filter(t=>!t.done);
  $("todayCount").textContent=fa(todays.length);
  $("doneCount").textContent=fa(state.tasks.filter(t=>t.done).length);
  $("reminderCount").textContent=fa(state.reminders.filter(r=>new Date(r.at).getTime()>=Date.now()).length);
  const taskList=$("taskList");
  taskList.innerHTML="";
  const tasks=state.tasks.slice().sort((a,b)=>(a.time||"").localeCompare(b.time||""));
  if(!tasks.length) taskList.innerHTML='<div class="empty">فعلاً کاری ثبت نشده.</div>';
  tasks.slice(0,6).forEach(t=>{
    const row=document.createElement("div");row.className="list-item";
    row.innerHTML=`<button class="check ${t.done?"done":""}" aria-label="تغییر وضعیت">${t.done?"✓":""}</button><div class="item-main"><div class="item-title ${t.done?"done":""}"></div><div class="item-meta">${t.time?("ساعت "+t.time):"بدون زمان"}</div></div><button class="delete" aria-label="حذف">×</button>`;
    row.querySelector(".item-title").textContent=t.title;
    row.querySelector(".check").onclick=()=>{t.done=!t.done;save();};
    row.querySelector(".delete").onclick=()=>{state.tasks=state.tasks.filter(x=>x.id!==t.id);save();toast("کار حذف شد");};
    taskList.append(row);
  });
  const rem=$("reminderList");rem.innerHTML="";
  const upcoming=state.reminders.slice().sort((a,b)=>new Date(a.at)-new Date(b.at));
  if(!upcoming.length) rem.innerHTML='<div class="empty">هنوز یادآوری‌ای نداری.</div>';
  upcoming.slice(0,5).forEach(r=>{
    const row=document.createElement("div");row.className="list-item";
    row.innerHTML='<div class="item-main"><div class="item-title"></div><div class="item-meta"></div></div><button class="delete" aria-label="حذف">×</button>';
    row.querySelector(".item-title").textContent=r.title;
    row.querySelector(".item-meta").textContent=dateText(r.at);
    row.querySelector(".delete").onclick=()=>{state.reminders=state.reminders.filter(x=>x.id!==r.id);save();};
    rem.append(row);
  });
}
function openDialog(id){$(id).showModal();}
$("quickTask").onclick=()=>openDialog("taskDialog");
$("quickReminder").onclick=()=>openDialog("reminderDialog");
$("taskForm").addEventListener("submit",e=>{
  if(e.submitter?.id!=="saveTask")return;
  e.preventDefault();
  const title=$("taskTitle").value.trim();if(!title)return;
  state.tasks.push({id:crypto.randomUUID(),title,time:$("taskTime").value,done:false,created:Date.now()});
  save();$("taskDialog").close();$("taskForm").reset();toast("کار ذخیره شد");
});
$("reminderForm").addEventListener("submit",e=>{
  if(e.submitter?.id!=="saveReminder")return;
  e.preventDefault();
  const title=$("reminderTitle").value.trim(),at=$("reminderAt").value;
  if(!title||!at)return;
  if(new Date(at).getTime()<Date.now()){toast("زمان یادآوری باید در آینده باشد");return;}
  state.reminders.push({id:crypto.randomUUID(),title,at,fired:false});
  save();$("reminderDialog").close();$("reminderForm").reset();toast("یادآوری ذخیره شد");
  if("Notification" in window && Notification.permission==="default") Notification.requestPermission();
});
function addChat(text,who){const b=document.createElement("div");b.className="bubble "+who;b.textContent=text;$("chatLog").append(b);$("chatLog").scrollTop=$("chatLog").scrollHeight;}
$("chatForm").onsubmit=e=>{
  e.preventDefault();const msg=$("chatInput").value.trim();if(!msg)return;
  addChat(msg,"user");$("chatInput").value="";
  const low=msg.toLowerCase();
  let reply="این نسخه هنوز موتور مکالمه هوشمند ندارد. فعلاً از دکمه‌های «افزودن کار» و «یادآوری جدید» استفاده کن؛ در نسخه بعدی اتصال هوش مصنوعی را اضافه می‌کنیم.";
  if(/سلام|درود/.test(msg))reply="سلام! آماده‌ام برنامه‌هات رو ثبت کنیم.";
  else if(/قرار|یادم|یادآوری/.test(msg))reply="برای اینکه زمان دقیق از دست نره، دکمه «یادآوری جدید» رو بزن و تاریخ و ساعت رو وارد کن.";
  else if(/کار|برنامه/.test(msg))reply="کار موردنظرت رو با «افزودن کار» ثبت کن. می‌تونی انجام‌شدنش رو هم علامت بزنی.";
  setTimeout(()=>addChat(reply,"eli"),250);
};
document.querySelectorAll(".nav-item").forEach(btn=>btn.onclick=()=>{
  document.querySelectorAll(".nav-item").forEach(x=>x.classList.remove("active"));btn.classList.add("active");
  const target=btn.dataset.scroll;if(target==="top")window.scrollTo({top:0,behavior:"smooth"});else $(target).scrollIntoView({behavior:"smooth",block:"center"});
});
$("showAllTasks").onclick=()=>toast("همه کارها در همین فهرست نمایش داده می‌شوند.");
$("showAllReminders").onclick=()=>toast("همه یادآوری‌ها در همین فهرست نمایش داده می‌شوند.");
function checkReminders(){
  const now=Date.now();let changed=false;
  state.reminders.forEach(r=>{
    const due=new Date(r.at).getTime();
    if(!r.fired && due<=now){
      r.fired=true;changed=true;
      const msg="یادآوری: "+r.title;
      toast(msg);
      if("Notification" in window && Notification.permission==="granted")new Notification("Spider-Eli",{body:msg,tag:r.id});
      addChat(msg,"eli");
      if("vibrate" in navigator)navigator.vibrate([180,80,180]);
    }
  });
  if(changed)localStorage.setItem(STORE,JSON.stringify(state));
}
function updateConnection(){const online=navigator.onLine;$("connectionText").textContent=online?"آنلاین":"آفلاین · حالت محلی";$("connectionText").style.color=online?"#91a1b9":"#ffcf7a";}
window.addEventListener("online",updateConnection);window.addEventListener("offline",updateConnection);
if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});
updateConnection();render();checkReminders();setInterval(checkReminders,15000);
