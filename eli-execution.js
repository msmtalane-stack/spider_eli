/* ELI Safe Execution Gateway v1
 * Prepares and validates a single device action. Nothing runs until confirm(token).
 * Confirmation is one-shot, short-lived, and rechecks capability availability.
 */
(function(root){
  "use strict";
  if(root.ELIExecution) return;
  const pending=new Map(),TTL=60000;
  const METHODS={
    "camera.live":["start","stop","startAnalysis","stopAnalysis","capture"],
    "location.gps":["getCurrentPosition","startTracking","stopTracking"],
    "echo.acoustic":["startCamera","stopCamera","runStage"],
    "connectivity.wifi":["getStatus","openSettings"],
    "connectivity.bluetooth":["getStatus","getPairedDevices","openSettings"],
    "hardware.center":[]
  };
  const clean=(value,max=240)=>String(value==null?"":value).trim().slice(0,max);
  function prepare(request){
    const r=request||{},capability=clean(r.capability,80),method=clean(r.method,80);
    const summary=clean(r.summary,240),registry=root.ELICapabilities;
    if(!registry) throw new Error("مرکز قابلیت‌های ELI بارگیری نشده است.");
    if(!capability||!method||!summary) throw new Error("هدف، عملیات و شرح اقدام باید مشخص باشند.");
    if(!Object.prototype.hasOwnProperty.call(METHODS,capability)||!METHODS[capability].includes(method))
      throw new Error("این عملیات در فهرست مجاز درگاه اجرا ثبت نشده است.");
    const status=registry.status(capability);
    if(!status.available||status.state==="error"||status.state==="unavailable")
      throw new Error("قابلیت موردنیاز آماده نیست: "+capability);
    const token="eli-confirm-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,9);
    const record={token,capability,method,args:r.args&&typeof r.args==="object"?r.args:{},summary,expiresAt:Date.now()+TTL};
    pending.set(token,record);
    return Object.freeze({token,summary,capability,method,expiresInMs:TTL,requiresExplicitConfirmation:true,willExecute:false,
      message:"برای اجرای همین اقدام، تأیید صریح کاربر لازم است. توکن پس از یک دقیقه منقضی می‌شود."});
  }
  async function confirm(token){
    const key=clean(token,120),record=pending.get(key);
    if(!record) throw new Error("درخواست تأیید پیدا نشد یا قبلاً مصرف شده است.");
    pending.delete(key);
    if(Date.now()>record.expiresAt) throw new Error("مهلت تأیید تمام شده است؛ اقدام را دوباره آماده کن.");
    const registry=root.ELICapabilities,status=registry&&registry.status(record.capability);
    if(!status||!status.available||status.state==="error"||status.state==="unavailable")
      throw new Error("وضعیت قابلیت تغییر کرده است؛ برای ایمنی اجرا لغو شد.");
    const result=await registry.invoke(record.capability,record.method,record.args);
    return Object.freeze({success:true,capability:record.capability,method:record.method,summary:record.summary,
      completedAt:new Date().toISOString(),result});
  }
  function cancel(token){return pending.delete(clean(token,120));}
  function cancelAll(){const count=pending.size;pending.clear();return count;}
  root.ELIExecution=Object.freeze({version:"1.0.0",prepare,confirm,cancel,cancelAll,pendingCount:()=>pending.size});
})(window);
