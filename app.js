(() => {
"use strict";
const $ = id => document.getElementById(id);
const STORE = "eli-v1";
const defaults = {apiUrl:"https://eli-core.msmtalane.workers.dev", memories:[], messages:[]};
let state = {...defaults, ...load()};
if (!state.apiUrl) state.apiUrl = defaults.apiUrl;
let stream = null, facing = "environment", sending = false;
function load(){
  try {
    const current = localStorage.getItem(STORE);
    if (current) return JSON.parse(current);
    // Migrate old prototype data without deleting the original keys.
    for (const key of ["spider-eli-v3","spider-eli-v1"]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const old = JSON.parse(raw);
      const migrated = {
        apiUrl: "",
        memories: Array.isArray(old.memories) ? old.memories : [],
        messages: Array.isArray(old.messages) ? old.messages : [],
        legacySettings: old.settings || {}
      };
      localStorage.setItem(STORE, JSON.stringify(migrated));
      return migrated;
    }
    return {};
  } catch { return {}; }
}
function save(){localStorage.setItem(STORE,JSON.stringify(state))}
function say(text){$("assistantMessage").textContent=text; try{if("speechSynthesis" in window){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang="fa-IR";speechSynthesis.speak(u)}}catch{}}
function status(s){$("connectionStatus").textContent=s}
function showPanel(show){$("settingsPanel").classList.toggle("hidden",!show)}
function renderConversation(){
  const root=$("conversationHistory"); if(!root) return;
  root.innerHTML=state.messages.slice(-30).map(m=>`<div class="bubble ${m.role==='user'?'user':'eli'}"><small>${m.role==='user'?'تو':'الی'}</small><div>${escapeHtml(m.content)}</div></div>`).join("");
  root.scrollTop=root.scrollHeight;
}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function checkConnection(){
  status("در حال بررسی اتصال...");
  try{const r=await fetch(state.apiUrl.replace(/\/$/,"")+"/health",{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"پاسخ نامعتبر");status(d.configured?"هسته متصل · کلید آماده":"هسته متصل · کلید API تنظیم نشده");say(d.configured?"اتصال هسته برقرار است. آماده دریافت درخواست هستم.":"هسته آنلاین است، اما Secret با نام GEMINI_API_KEY هنوز در Cloudflare تنظیم نشده است.")}
  catch(e){status("اتصال ناموفق");say("ارتباط با هسته برقرار نشد: "+e.message)}
}
async function ask(text){
  const q=text.trim(); if(!q || sending)return;
  sending=true;
  const sendButton=$("sendButton");
  if(sendButton)sendButton.disabled=true;
  $("commandInput").value="";
  state.messages.push({role:"user",content:q}); save(); renderConversation();
  say("در حال اتصال به هستهٔ الی...");
  if(!state.apiUrl){say("نشانی هسته تنظیم نشده است.");sending=false;if(sendButton)sendButton.disabled=false;return}
  status("در حال ارسال پیام");
  try{
    const response=await fetch(state.apiUrl.replace(/\/$/,"")+"/api/chat",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({message:q,history:state.messages.slice(-20),memories:state.memories.slice(-30)}),cache:"no-store"
    });
    let data={};
    try{data=await response.json()}catch{throw new Error("پاسخ هسته قابل خواندن نیست (HTTP "+response.status+").")}
    if(!response.ok)throw new Error((data.error||"خطای سرور")+" ["+(data.code||response.status)+"]");
    const answer=String(data.reply||"پاسخی دریافت نشد.");
    state.messages.push({role:"assistant",content:answer});save();renderConversation();say(answer);status("متصل · "+(data.model||"Gemini"));
  }catch(e){
    status("خطا در ارتباط چت");
    const detail=e instanceof TypeError?"ارتباط شبکه یا CORS برقرار نشد. اینترنت و نشانی هسته را بررسی کن.":e.message;
    say("الی نتوانست پاسخ بگیرد: "+detail);
  }finally{sending=false;if(sendButton)sendButton.disabled=false;}
}
async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia){say("مرورگر این دستگاه از دوربین پشتیبانی نمی‌کند.");return}
  try{stopCamera();stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing},audio:false});$("cameraVideo").srcObject=stream;$("cameraVideo").style.opacity="1";$("cameraPlaceholder").style.opacity=".15";say("دوربین فعال شد.")}catch(e){say("دسترسی دوربین داده نشد: "+e.message)}
}
function stopCamera(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$("cameraVideo").srcObject=null;$("cameraVideo").style.opacity="0";$("cameraPlaceholder").style.opacity="1"}
async function takePhoto(){if(!stream){say("ابتدا دوربین را روشن کن.");return}const v=$("cameraVideo"),c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);const a=document.createElement("a");a.href=c.toDataURL("image/jpeg",.9);a.download="eli-photo.jpg";a.click();say("عکس ذخیره شد.")}
function listen(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){say("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود.");return}const r=new SR();r.lang="fa-IR";r.interimResults=false;r.onresult=e=>ask(e.results[0][0].transcript);r.onerror=()=>say("تشخیص صدا با خطا روبه‌رو شد.");r.start()}
$("sendButton").addEventListener("click",()=>ask($("commandInput").value));
$("commandInput").addEventListener("keydown",e=>{if(e.key==="Enter")ask($("commandInput").value)});
$("voiceButton").addEventListener("click",listen);
$("settingsButton").addEventListener("click",()=>{$("apiUrl").value=state.apiUrl;showPanel(true)});
$("checkConnection").addEventListener("click",checkConnection);
$("closeSettings").addEventListener("click",()=>showPanel(false));
$("saveSettings").addEventListener("click",()=>{state.apiUrl=$("apiUrl").value.trim().replace(/\/$/,"");save();showPanel(false);say("تنظیمات ذخیره شد.");checkConnection()});
$("cameraStart").addEventListener("click",startCamera);
$("cameraStop").addEventListener("click",stopCamera);
$("cameraSwitch").addEventListener("click",()=>{facing=facing==="environment"?"user":"environment";startCamera()});
$("takePhoto").addEventListener("click",takePhoto);
$("backupExport").addEventListener("click",()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="eli-backup.json";a.click();URL.revokeObjectURL(a.href)});
$("backupImport").addEventListener("change",async e=>{const f=e.target.files[0];if(!f)return;try{const d=JSON.parse(await f.text());if(!Array.isArray(d.memories)||!Array.isArray(d.messages))throw Error("ساختار پشتیبان معتبر نیست");state={...defaults,...d};save();say("پشتیبان بازیابی شد.")}catch(err){say("بازیابی ناموفق بود: "+err.message)}e.target.value=""});
$("clearChat").addEventListener("click",()=>{if(confirm("گفتگو پاک شود؟")){state.messages=[];save();say("گفتگو پاک شد.")}});
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
status(navigator.onLine?"آماده":"بدون اینترنت");
renderConversation();
window.addEventListener("online",()=>status("آنلاین"));window.addEventListener("offline",()=>status("آفلاین"));
})();