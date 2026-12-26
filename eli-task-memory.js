/* ELI Task Memory v1
 * Persistent, local-only task ledger. It records plans and progress; it never executes tasks.
 */
(function(root){
  "use strict";
  if(root.ELITaskMemory) return;
  const KEY="eli-task-memory-v1";
  const MAX_TASKS=100, MAX_STEPS=40, MAX_TEXT=500;
  const statuses=new Set(["planned","in_progress","blocked","paused","completed","cancelled"]);
  const clean=(v,n=MAX_TEXT)=>String(v==null?"":v).trim().slice(0,n);
  const stamp=()=>new Date().toISOString();
  function read(){
    try{
      const raw=JSON.parse(root.localStorage.getItem(KEY)||"null");
      if(!raw||raw.schemaVersion!==1||!Array.isArray(raw.tasks)) return {schemaVersion:1,tasks:[]};
      return {schemaVersion:1,tasks:raw.tasks.filter(valid).slice(-MAX_TASKS)};
    }catch(_){return {schemaVersion:1,tasks:[]};}
  }
  function valid(t){
    return !!t&&typeof t.id==="string"&&typeof t.title==="string"&&statuses.has(t.status)&&Array.isArray(t.steps)&&t.steps.length<=MAX_STEPS;
  }
  function write(db){root.localStorage.setItem(KEY,JSON.stringify(db));return true;}
  function snapshot(t){return JSON.parse(JSON.stringify(t));}
  function list(){return read().tasks.map(snapshot);}
  function get(id){const t=read().tasks.find(x=>x.id===id);return t?snapshot(t):null;}
  function create(title,options){
    const value=clean(title);if(!value)throw new Error("عنوان مأموریت خالی است.");
    const db=read(),now=stamp(),o=options||{};
    const task={id:"eli-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),title:value,createdAt:now,updatedAt:now,steps:[],currentStep:0,status:"planned",blockers:[],requiresConfirmation:o.requiresConfirmation!==false,lastResult:"",resumePolicy:"manual_confirmation",history:[{at:now,event:"created",detail:"مأموریت ثبت شد؛ هیچ اقدامی اجرا نشده است."}]};
    db.tasks.push(task);db.tasks=db.tasks.slice(-MAX_TASKS);write(db);return snapshot(task);
  }
  function update(id,patch){
    const db=read(),t=db.tasks.find(x=>x.id===id);if(!t)throw new Error("مأموریت پیدا نشد.");
    const p=patch||{};
    if(p.title!==undefined)t.title=clean(p.title);
    if(p.status!==undefined){if(!statuses.has(p.status))throw new Error("وضعیت مأموریت معتبر نیست.");t.status=p.status;}
    if(p.currentStep!==undefined)t.currentStep=Math.max(0,Math.min(t.steps.length,Number(p.currentStep)||0));
    if(p.blockers!==undefined)t.blockers=Array.isArray(p.blockers)?p.blockers.map(x=>clean(x,240)).filter(Boolean).slice(0,12):[];
    if(p.lastResult!==undefined)t.lastResult=clean(p.lastResult,1000);
    t.updatedAt=stamp();write(db);return snapshot(t);
  }
  function addStep(id,label,options){
    const db=read(),t=db.tasks.find(x=>x.id===id);if(!t)throw new Error("مأموریت پیدا نشد.");
    if(t.steps.length>=MAX_STEPS)throw new Error("حداکثر ۴۰ گام برای هر مأموریت مجاز است.");
    const o=options||{},now=stamp();
    t.steps.push({id:"step-"+(t.steps.length+1),title:clean(label,240),status:"pending",requiresConfirmation:o.requiresConfirmation!==false,completedAt:null});
    t.updatedAt=now;t.history.push({at:now,event:"step_added",detail:"گام جدید ثبت شد؛ اجرا نشده است."});
    write(db);return snapshot(t);
  }
  function completeStep(id,index,result){
    const db=read(),t=db.tasks.find(x=>x.id===id);if(!t)throw new Error("مأموریت پیدا نشد.");
    const i=Number(index);if(!Number.isInteger(i)||i<0||i>=t.steps.length)throw new Error("شماره گام معتبر نیست.");
    const step=t.steps[i];step.status="completed";step.completedAt=stamp();
    t.currentStep=Math.min(t.steps.length,t.steps.findIndex(x=>x.status!=="completed")<0?t.steps.length:t.steps.findIndex(x=>x.status!=="completed"));
    t.lastResult=clean(result,1000);t.status=t.currentStep>=t.steps.length?"completed":"in_progress";t.updatedAt=stamp();
    t.history.push({at:t.updatedAt,event:"step_completed",detail:"تکمیل گام توسط کاربر ثبت شد؛ اجرای مستقل تأیید نشده است."});
    write(db);return snapshot(t);
  }
  function resume(id){
    const t=get(id);if(!t)throw new Error("مأموریت پیدا نشد.");
    return {task:t,canAutoExecute:false,requiresUserConfirmation:true,message:"فقط وضعیت و گام بعدی بازیابی شد؛ هیچ اقدامی خودکار اجرا نمی‌شود."};
  }
  root.ELITaskMemory=Object.freeze({version:"1.0.0",list,get,create,update,addStep,completeStep,resume});
})(window);
