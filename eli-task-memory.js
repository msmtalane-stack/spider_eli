/* ELI Task Memory v1.1
 * Persistent, local-only task ledger. It records plans and user-reported progress; it never executes tasks.
 */
(function(root){
  "use strict";
  if(root.ELITaskMemory) return;
  const KEY="eli-task-memory-v1",MAX_TASKS=100,MAX_STEPS=40,MAX_TEXT=500;
  const statuses=new Set(["planned","in_progress","blocked","paused","completed","cancelled"]);
  const clean=(v,n=MAX_TEXT)=>String(v==null?"":v).trim().slice(0,n),stamp=()=>new Date().toISOString();
  function valid(t){return !!t&&typeof t.id==="string"&&typeof t.title==="string"&&statuses.has(t.status)&&Array.isArray(t.steps)&&t.steps.length<=MAX_STEPS;}
  function read(){
    try{const raw=JSON.parse(root.localStorage.getItem(KEY)||"null");if(!raw||raw.schemaVersion!==1||!Array.isArray(raw.tasks))return {schemaVersion:1,tasks:[]};
      const tasks=raw.tasks.filter(valid).slice(-MAX_TASKS);tasks.forEach(task=>task.steps.forEach(step=>{if(!step||typeof step!=="object")return;if(typeof step.result!=="string")step.result="";if(!["pending","completed"].includes(step.status))step.status="pending";}));
      return {schemaVersion:1,tasks};
    }catch(_){return {schemaVersion:1,tasks:[]};}
  }
  function write(db){root.localStorage.setItem(KEY,JSON.stringify(db));return true;}
  function snapshot(t){return JSON.parse(JSON.stringify(t));}
  function list(){return read().tasks.map(snapshot);}
  function get(id){const t=read().tasks.find(x=>x.id===id);return t?snapshot(t):null;}
  function create(title,options){const value=clean(title);if(!value)throw new Error("عنوان مأموریت خالی است.");const db=read(),now=stamp(),o=options||{};
    const task={id:"eli-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),title:value,createdAt:now,updatedAt:now,steps:[],currentStep:0,status:"planned",blockers:[],requiresConfirmation:o.requiresConfirmation!==false,lastResult:"",resumePolicy:"manual_confirmation",history:[{at:now,event:"created",detail:"مأموریت ثبت شد؛ هیچ اقدامی اجرا نشده است."}]};
    db.tasks.push(task);db.tasks=db.tasks.slice(-MAX_TASKS);write(db);return snapshot(task);
  }
  function update(id,patch){const db=read(),task=db.tasks.find(x=>x.id===id);if(!task)throw new Error("مأموریت پیدا نشد.");const p=patch||{};
    if(p.title!==undefined){const title=clean(p.title);if(!title)throw new Error("عنوان مأموریت خالی است.");task.title=title;}
    if(p.status!==undefined){if(!statuses.has(p.status))throw new Error("وضعیت مأموریت معتبر نیست.");task.status=p.status;}
    if(p.currentStep!==undefined)task.currentStep=Math.max(0,Math.min(task.steps.length,Number(p.currentStep)||0));
    if(p.blockers!==undefined)task.blockers=Array.isArray(p.blockers)?p.blockers.map(x=>clean(x,240)).filter(Boolean).slice(0,12):[];
    if(p.lastResult!==undefined)task.lastResult=clean(p.lastResult,1000);task.updatedAt=stamp();write(db);return snapshot(task);
  }
  function addStep(id,label,options){const db=read(),task=db.tasks.find(x=>x.id===id);if(!task)throw new Error("مأموریت پیدا نشد.");const title=clean(label,240);if(!title)throw new Error("شرح گام خالی است.");if(task.steps.length>=MAX_STEPS)throw new Error("حداکثر ۴۰ گام برای هر مأموریت مجاز است.");
    const o=options||{},now=stamp();task.steps.push({id:"step-"+(task.steps.length+1),title,status:"pending",requiresConfirmation:o.requiresConfirmation!==false,result:"",completedAt:null});
    task.updatedAt=now;task.history.push({at:now,event:"step_added",detail:"گام جدید ثبت شد؛ اجرا نشده است."});if(task.status==="planned")task.status="in_progress";write(db);return snapshot(task);
  }
  function recordStepResult(id,index,result){const db=read(),task=db.tasks.find(x=>x.id===id);if(!task)throw new Error("مأموریت پیدا نشد.");const i=Number(index);if(!Number.isInteger(i)||i<0||i>=task.steps.length)throw new Error("شماره گام معتبر نیست.");
    const step=task.steps[i];if(step.status==="completed")throw new Error("این گام قبلاً تکمیل شده است.");const value=clean(result,1000);if(!value)throw new Error("نتیجه واقعی گام را توضیح بده.");
    step.result=value;task.lastResult=value;task.updatedAt=stamp();task.history.push({at:task.updatedAt,event:"step_result_recorded",detail:"نتیجه گزارش‌شده توسط کاربر ذخیره شد؛ هنوز گام تکمیل نشده است."});write(db);return snapshot(task);
  }
  function completeStep(id,index,result){const db=read(),task=db.tasks.find(x=>x.id===id);if(!task)throw new Error("مأموریت پیدا نشد.");const i=Number(index);if(!Number.isInteger(i)||i<0||i>=task.steps.length)throw new Error("شماره گام معتبر نیست.");
    const step=task.steps[i];if(step.status==="completed")throw new Error("این گام قبلاً تکمیل شده و دوباره قابل ثبت نیست.");const firstPending=task.steps.findIndex(item=>item.status!=="completed");
    if(i!==firstPending)throw new Error("گام‌ها باید به ترتیب تکمیل شوند؛ ابتدا گام "+(firstPending+1)+" را ثبت کن.");
    const evidence=clean(result||step.result,1000);if(!evidence)throw new Error("قبل از تکمیل، نتیجه واقعی را ثبت کن: «الی نتیجه گام "+(i+1)+": توضیح نتیجه».");
    step.result=evidence;step.status="completed";step.completedAt=stamp();task.currentStep=task.steps.findIndex(item=>item.status!=="completed");if(task.currentStep<0)task.currentStep=task.steps.length;
    task.lastResult=evidence;task.status=task.currentStep>=task.steps.length?"completed":"in_progress";task.updatedAt=stamp();task.history.push({at:task.updatedAt,event:"step_completed",detail:"گام پس از ثبت نتیجه گزارش‌شده توسط کاربر تکمیل شد؛ اجرای مستقل تأیید نشده است."});
    write(db);return snapshot(task);
  }
  function resume(id){const task=get(id);if(!task)throw new Error("مأموریت پیدا نشد.");return {task,canAutoExecute:false,requiresUserConfirmation:true,message:"فقط وضعیت و گام بعدی بازیابی شد؛ هیچ اقدامی خودکار اجرا نمی‌شود."};}
  root.ELITaskMemory=Object.freeze({version:"1.1.0",list,get,create,update,addStep,recordStepResult,completeStep,resume});
})(window);
