/* ELI Evolution Engine v1.0
 * Daily capability review and update discovery.
 * It never downloads/executes code, grants permissions, or changes device settings.
 * Every proposed capability improvement requires explicit owner approval.
 */
(function(root){
  "use strict";
  if(root.ELIEvolution)return;
  const STORE="eli-evolution-v1",DAY=86400000;
  const clean=(v,n=240)=>String(v==null?"":v).replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const stamp=()=>new Date().toISOString();
  const dayKey=(date)=>new Date(date||Date.now()).toISOString().slice(0,10);
  function read(){
    try{
      const value=JSON.parse(root.localStorage.getItem(STORE)||"null");
      if(value&&value.version===1&&Array.isArray(value.proposals))return value;
    }catch(_){}
    return {version:1,lastDailyReview:null,lastUpdateCheck:null,lastKnownRelease:null,proposals:[],history:[]};
  }
  function write(db){try{root.localStorage.setItem(STORE,JSON.stringify(db));return true;}catch(error){throw new Error("ذخیره‌سازی تکامل الی در دسترس نیست: "+(error&&error.message||"storage unavailable"));}}
  function compareVersions(a,b){
    const parse=value=>String(value||"0.0.0").split(".").map(part=>Number(part)||0);
    const left=parse(a),right=parse(b);
    for(let i=0;i<3;i++){if((left[i]||0)>(right[i]||0))return 1;if((left[i]||0)<(right[i]||0))return -1;}
    return 0;
  }
  function capabilitySnapshot(){
    const registry=root.ELICapabilities;
    if(!registry||typeof registry.all!=="function")return [];
    return registry.all().map(item=>({
      id:clean(item.id,100),state:clean(item.state,40),available:item.available===true,
      transport:clean(item.transport,40),updatedAt:Number(item.updatedAt)||0,error:clean(item.error,300)
    }));
  }
  function buildReview(){
    const capabilities=capabilitySnapshot(),gaps=[];
    capabilities.forEach(item=>{
      if(!item.available||item.state==="unavailable"||item.state==="permission_required"){
        gaps.push({capability:item.id,kind:"availability",reason:item.state==="permission_required"?"مجوز کاربر لازم است":"قابلیت روی این دستگاه آماده نیست"});
      }else if(item.state==="error"){
        gaps.push({capability:item.id,kind:"reliability",reason:item.error||"آخرین وضعیت قابلیت خطا است"});
      }
    });
    return {date:dayKey(),checkedAt:stamp(),capabilityCount:capabilities.length,readyCount:capabilities.filter(x=>x.available&&["ready","running","paused"].includes(x.state)).length,gaps,capabilities};
  }
  function dailyReview(force){
    const db=read(),today=dayKey();
    if(!force&&db.lastDailyReview&&db.lastDailyReview.date===today)return {review:db.lastDailyReview,skipped:true};
    const review=buildReview();db.lastDailyReview=review;
    db.history.push({at:review.checkedAt,type:"daily_review",summary:review.gaps.length+" شکاف قابلیت شناسایی شد."});
    db.history=db.history.slice(-100);write(db);
    return {review,skipped:false};
  }
  function propose(proposal){
    const title=clean(proposal&&proposal.title,120),description=clean(proposal&&proposal.description,600);
    if(!title||!description)throw new Error("عنوان و توضیح پیشنهاد لازم است.");
    const db=read();
    const duplicate=db.proposals.find(item=>item.title===title&&item.description===description);
    if(duplicate)return duplicate;
    const id="evo-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7);
    const item={id,title,description,source:clean(proposal.source||"daily-review",80),status:"awaiting_owner",createdAt:stamp(),decisionAt:null};
    db.proposals.push(item);db.proposals=db.proposals.slice(-100);write(db);return item;
  }
  function decide(id,approved){
    if(typeof approved!=="boolean")throw new Error("تصمیم مالک باید روشن باشد.");
    const db=read(),item=db.proposals.find(x=>x.id===id);
    if(!item)throw new Error("پیشنهاد به‌روزرسانی پیدا نشد.");
    if(item.status!=="awaiting_owner")throw new Error("این پیشنهاد قبلاً بررسی شده است.");
    item.status=approved?"approved_for_development":"rejected";
    item.decisionAt=stamp();
    db.history.push({at:item.decisionAt,type:"owner_decision",proposalId:id,approved});
    write(db);return item;
  }
  async function checkUpdates(manifestUrl,force,currentVersion){
    const db=read(),today=dayKey();
    if(!force&&db.lastUpdateCheck&&db.lastUpdateCheck.date===today)return {skipped:true,check:db.lastUpdateCheck};
    const url=clean(manifestUrl,500);
    if(!/^https:\/\//i.test(url))throw new Error("نشانی بررسی نسخه باید HTTPS باشد.");
    if(typeof root.fetch!=="function")throw new Error("بررسی نسخه در این محیط پشتیبانی نمی‌شود.");
    const response=await root.fetch(url,{method:"GET",cache:"no-store",headers:{Accept:"application/json"}});
    if(!response.ok)throw new Error("بررسی نسخه ناموفق بود: HTTP "+response.status);
    const manifest=await response.json();
    if(!manifest||typeof manifest.version!=="string"||!/^\d+\.\d+\.\d+$/.test(manifest.version))throw new Error("فهرست نسخه معتبر نیست.");
    const installed=clean(currentVersion||"0.0.0",40);
    const relation=compareVersions(manifest.version,installed);
    const check={date:today,checkedAt:stamp(),version:manifest.version,installedVersion:installed,releaseUrl:clean(manifest.releaseUrl,500),notes:clean(manifest.notes,800),updateAvailable:relation>0,releaseBehind:relation<0};
    db.lastUpdateCheck=check;db.lastKnownRelease=manifest.version;
    db.history.push({at:check.checkedAt,type:"update_check",version:check.version,updateAvailable:check.updateAvailable});
    db.history=db.history.slice(-100);write(db);
    return {skipped:false,check};
  }
  function status(){
    const db=read();
    return {lastDailyReview:db.lastDailyReview,lastUpdateCheck:db.lastUpdateCheck,proposals:db.proposals.slice().reverse(),history:db.history.slice(-20).reverse()};
  }
  root.ELIEvolution=Object.freeze({version:"1.1.0",dailyReview,buildReview,propose,decide,checkUpdates,status,compareVersions});
})(window);
