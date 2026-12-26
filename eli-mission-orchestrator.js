/* ELI Mission Orchestrator v1.0
 * Serial, approval-gated mission steps. No autonomous chaining.
 * A step is complete only after a separate verification record.
 */
(function(root){
  "use strict";
  if(root.ELIMissionOrchestrator) return;
  const KEY="eli-mission-orchestrator-v1",MAX_MISSIONS=50,MAX_STEPS=30;
  const clean=(v,n)=>String(v==null?"":v).trim().slice(0,n||500);
  const stamp=()=>new Date().toISOString();
  const clone=v=>JSON.parse(JSON.stringify(v));
  function read(){
    try{
      const db=JSON.parse(root.localStorage.getItem(KEY)||"null");
      if(!db||db.version!==1||!Array.isArray(db.missions))return {version:1,missions:[]};
      return {version:1,missions:db.missions.filter(m=>m&&typeof m.id==="string"&&Array.isArray(m.steps)).slice(-MAX_MISSIONS)};
    }catch(_){return {version:1,missions:[]};}
  }
  function write(db){root.localStorage.setItem(KEY,JSON.stringify(db));}
  function getFrom(db,id){return db.missions.find(m=>m.id===id);}
  function list(){return read().missions.map(clone);}
  function get(id){const m=getFrom(read(),id);return m?clone(m):null;}
  function create(title,steps){
    const name=clean(title,180);
    if(!name)throw new Error("عنوان مأموریت الزامی است.");
    if(!Array.isArray(steps)||!steps.length||steps.length>MAX_STEPS)throw new Error("فهرست گام‌ها باید بین ۱ تا ۳۰ مورد داشته باشد.");
    const normalized=steps.map((s,i)=>{
      if(!s||typeof s!=="object")throw new Error("تعریف گام "+(i+1)+" معتبر نیست.");
      const label=clean(s.title,220),capability=clean(s.capability,80),operation=clean(s.operation,80);
      if(!label||!capability||!operation)throw new Error("عنوان، قابلیت و عملیات گام "+(i+1)+" الزامی است.");
      return {id:"step-"+(i+1),title:label,capability,operation,args:s.args&&typeof s.args==="object"?s.args:{},status:"pending",attempts:0,preparedAt:null,executedAt:null,resultSummary:"",verification:null,error:""};
    });
    const db=read(),now=stamp();
    const mission={id:"mission-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),title:name,status:"ready",createdAt:now,updatedAt:now,currentStep:0,steps:normalized,pendingToken:null,history:[{at:now,event:"created",detail:"طرح ثبت شد؛ هیچ عملیاتی اجرا نشده است."}]};
    db.missions.push(mission);db.missions=db.missions.slice(-MAX_MISSIONS);write(db);return clone(mission);
  }
  function linkTaskMemory(id,taskId){
    const db=read(),m=getFrom(db,id),ledger=root.ELITaskMemory,task=ledger&&ledger.get(taskId);
    if(!m)throw new Error("مأموریت اجرایی پیدا نشد.");
    if(!task)throw new Error("رکورد متناظر در حافظه مأموریت پیدا نشد.");
    if(task.steps.length!==m.steps.length)throw new Error("تعداد گام‌های حافظه و اجرا یکسان نیست.");
    if(m.taskMemoryId&&m.taskMemoryId!==taskId)throw new Error("این مأموریت قبلاً به حافظه دیگری متصل شده است.");
    m.taskMemoryId=taskId;m.updatedAt=stamp();
    m.history.push({at:m.updatedAt,event:"task_memory_linked",detail:"وضعیت و شواهد گام‌ها با حافظه محلی مأموریت همگام می‌شود."});
    write(db);return clone(m);
  }
  function syncTaskMemory(m,index,passed,evidence){
    if(!m.taskMemoryId||!root.ELITaskMemory)return;
    try{
      const ledger=root.ELITaskMemory,task=ledger.get(m.taskMemoryId);
      if(!task)return;
      if(passed)ledger.completeStep(m.taskMemoryId,index,evidence);
      else ledger.update(m.taskMemoryId,{status:"blocked",blockers:[...(task.blockers||[]),clean(evidence,240)]});
    }catch(error){
      m.history.push({at:stamp(),event:"task_memory_sync_failed",detail:clean(error&&error.message||"همگام‌سازی حافظه ناموفق بود.",300)});
    }
  }
  function firstOpen(m){return m.steps.findIndex(s=>s.status!=="verified");}
  function prepareNext(id){
    const db=read(),m=getFrom(db,id);
    if(!m)throw new Error("مأموریت پیدا نشد.");
    if(m.status==="blocked"||m.status==="cancelled"||m.status==="completed")throw new Error("این مأموریت متوقف یا پایان یافته است.");
    if(m.pendingToken)throw new Error("یک گام در انتظار تأیید است؛ ابتدا همان را تأیید یا لغو کن.");
    const i=firstOpen(m);
    if(i<0){m.status="completed";m.updatedAt=stamp();write(db);return {mission:clone(m),complete:true};}
    if(i!==m.currentStep)throw new Error("ترتیب گام‌های مأموریت ناسازگار است؛ اجرای خودکار مجاز نیست.");
    const step=m.steps[i];
    if(step.status!=="pending")throw new Error("گام قبلی هنوز به‌طور مستقل تأیید و راستی‌آزمایی نشده است.");
    if(!root.ELIExecution||typeof root.ELIExecution.prepare!=="function")throw new Error("درگاه اجرای امن بارگیری نشده است.");
    const prepared=root.ELIExecution.prepare({capability:step.capability,method:step.operation,args:step.args,summary:"مأموریت: "+m.title+" | گام "+(i+1)+": "+step.title});
    if(!prepared||!prepared.token)throw new Error("درگاه اجرای امن توکن معتبر برنگرداند.");
    m.pendingToken=prepared.token;step.status="awaiting_approval";step.preparedAt=stamp();m.status="awaiting_approval";m.updatedAt=stamp();
    m.history.push({at:m.updatedAt,event:"step_prepared",detail:"گام "+(i+1)+" فقط برای تأیید آماده شد؛ هنوز اجرا نشده است."});
    write(db);return {mission:clone(m),stepIndex:i,confirmationRequired:true,willExecute:false,summary:prepared.summary||step.title};
  }
  async function confirmStep(id){
    const db=read(),m=getFrom(db,id);
    if(!m||!m.pendingToken)throw new Error("گامی برای تأیید وجود ندارد.");
    const i=m.currentStep,step=m.steps[i],token=m.pendingToken;
    if(!root.ELIExecution||typeof root.ELIExecution.confirm!=="function")throw new Error("درگاه اجرای امن در دسترس نیست.");
    m.pendingToken=null;step.status="executing";step.attempts++;m.status="executing";m.updatedAt=stamp();write(db);
    try{
      const result=await root.ELIExecution.confirm(token);
      const latest=read(),current=getFrom(latest,id),target=current&&current.steps[i];
      if(!current||!target)throw new Error("ثبت نتیجه مأموریت ممکن نشد.");
      target.status="awaiting_verification";target.executedAt=stamp();
      target.resultSummary=clean(typeof result==="string"?result:result&& (result.message||result.status||result.summary)||"عملیات بدون خطای اجرایی برگشت؛ صحت نتیجه هنوز بررسی نشده است.",700);
      current.status="awaiting_verification";current.updatedAt=stamp();
      current.history.push({at:current.updatedAt,event:"step_executed",detail:"گام اجرا شد؛ نتیجه هنوز راستی‌آزمایی نشده و گام بعدی قفل است."});
      write(latest);return {mission:clone(current),stepIndex:i,result,verified:false,nextStepLocked:true};
    }catch(error){
      const latest=read(),current=getFrom(latest,id),target=current&&current.steps[i];
      if(current&&target){target.status="failed";target.error=clean(error&&error.message||"خطای نامشخص",500);current.status="blocked";current.pendingToken=null;current.updatedAt=stamp();current.history.push({at:current.updatedAt,event:"step_failed",detail:"مأموریت متوقف شد؛ هیچ گام بعدی اجرا نمی‌شود."});write(latest);}
      throw error;
    }
  }
  function verifyStep(id,index,passed,evidence){
    const db=read(),m=getFrom(db,id),i=Number(index);
    if(!m||!Number.isInteger(i)||i<0||i>=m.steps.length)throw new Error("مأموریت یا شماره گام معتبر نیست.");
    const step=m.steps[i],proof=clean(evidence,700);
    if(step.status!=="awaiting_verification")throw new Error("این گام در وضعیت انتظار راستی‌آزمایی نیست.");
    if(typeof passed!=="boolean"||!proof)throw new Error("نتیجه راستی‌آزمایی و شواهد آن الزامی است.");
    step.verification={passed,evidence:proof,at:stamp()};
    step.status=passed?"verified":"failed";
    m.updatedAt=stamp();
    if(passed){
      m.currentStep=i+1;
      m.status=m.currentStep>=m.steps.length?"completed":"ready";
      m.history.push({at:m.updatedAt,event:"step_verified",detail:"گام "+(i+1)+" با شواهد ثبت‌شده "+(m.status==="completed"?"و مأموریت تکمیل شد.":"تأیید شد؛ گام بعدی هنوز نیازمند تأیید مستقل است.")});
    }else{
      m.status="blocked";
      m.history.push({at:m.updatedAt,event:"verification_failed",detail:"راستی‌آزمایی ناموفق بود؛ مأموریت متوقف شد و ادامه خودکار ممنوع است."});
    }
    syncTaskMemory(m,i,passed,proof);
    write(db);return clone(m);
  }
  function recoverPendingApprovals(){
    const db=read(),recovered=[];
    db.missions.forEach(m=>{
      if(!m.pendingToken)return;
      const token=m.pendingToken;
      const stillPending=!!(root.ELIExecution&&typeof root.ELIExecution.cancel==="function"&&root.ELIExecution.cancel(token));
      if(stillPending)return;
      const i=m.currentStep,step=m.steps[i];
      m.pendingToken=null;
      if(step&&step.status==="awaiting_approval"){
        step.status="pending";
        step.preparedAt=null;
        m.status="ready";
        m.updatedAt=stamp();
        m.history.push({at:m.updatedAt,event:"approval_recovered",detail:"درخواست تأیید قبلی پس از بارگذاری دوباره معتبر نبود؛ گام به حالت آماده برگشت و برای اجرا تأیید تازه لازم است."});
        recovered.push({missionId:m.id,stepIndex:i});
      }else{
        m.status="blocked";
        m.updatedAt=stamp();
        m.history.push({at:m.updatedAt,event:"approval_recovery_blocked",detail:"توکن تأیید نامعتبر بود و وضعیت گام با آن سازگار نبود؛ مأموریت برای بررسی دستی متوقف شد."});
      }
    });
    if(recovered.length||db.missions.some(m=>m.history.some(h=>h.event==="approval_recovery_blocked"&&h.at===m.updatedAt)))write(db);
    return recovered;
  }
  function cancel(id){
    const db=read(),m=getFrom(db,id);if(!m)return false;
    if(m.pendingToken&&root.ELIExecution&&typeof root.ELIExecution.cancel==="function")root.ELIExecution.cancel(m.pendingToken);
    m.pendingToken=null;if(m.status!=="completed")m.status="cancelled";m.updatedAt=stamp();
    if(m.taskMemoryId&&root.ELITaskMemory){try{root.ELITaskMemory.update(m.taskMemoryId,{status:"cancelled"});}catch(_){}}
    m.history.push({at:m.updatedAt,event:"cancelled",detail:"مأموریت به درخواست کاربر لغو شد."});write(db);return true;
  }
  root.ELIMissionOrchestrator=Object.freeze({version:"1.2.0",list,get,create,linkTaskMemory,prepareNext,confirmStep,verifyStep,recoverPendingApprovals,cancel});
  recoverPendingApprovals();
})(window);
