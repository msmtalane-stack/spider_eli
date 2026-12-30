/* ELI Learning Engine v1
 * Local, evidence-based learning ledger. It learns execution patterns, not private message contents.
 * It never changes application code, permissions, or executes a proposed action.
 */
(function(root){
  "use strict";
  if(root.ELILearningEngine) return;
  const KEY="eli-learning-ledger-v1",MAX_RECORDS=500,MAX_PROPOSALS=100,MAX_LABEL=120,MIN_SAMPLES=3;
  const now=()=>new Date().toISOString();
  const clean=(v,n=MAX_LABEL)=>String(v==null?"":v).replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const day=()=>new Date().toISOString().slice(0,10);
  function empty(){return {schemaVersion:1,records:[],proposals:[],lastDailyReview:null};}
  function contextOf(x){
    x=x&&typeof x==="object"?x:{};
    const pick=(v,a)=>a.includes(v)?v:"unknown";
    return {platform:pick(x.platform,["android","web"]),network:pick(x.network,["online","offline"]),appState:pick(x.appState,["foreground","background"])};
  }
  function read(){
    try{
      const data=JSON.parse(root.localStorage.getItem(KEY)||"null");
      if(!data||data.schemaVersion!==1||!Array.isArray(data.records)||!Array.isArray(data.proposals)) return empty();
      data.records=data.records.filter(x=>x&&typeof x.at==="string"&&typeof x.goal==="string"&&typeof x.tool==="string"&&typeof x.success==="boolean").slice(-MAX_RECORDS);
      data.proposals=data.proposals.filter(x=>x&&typeof x.id==="string"&&typeof x.title==="string").slice(-MAX_PROPOSALS);
      return data;
    }catch(_){return empty();}
  }
  function write(data){root.localStorage.setItem(KEY,JSON.stringify(data));return true;}
  function snapshot(value){return JSON.parse(JSON.stringify(value));}
  function recordAttempt(input){
    const x=input||{},goal=clean(x.goal),tool=clean(x.tool);
    if(!goal||!tool) throw new Error("هدف و ابزار اجرا باید مشخص باشند.");
    if(typeof x.success!=="boolean") throw new Error("نتیجه باید موفق یا ناموفقِ تأییدشده باشد.");
    const db=read(),item={id:"learn-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),at:now(),day:day(),goal,tool,success:x.success,reason:clean(x.reason,240),evidence:clean(x.evidence,240),source:clean(x.source||"runtime",40),context:contextOf(x.context)};
    db.records.push(item);db.records=db.records.slice(-MAX_RECORDS);write(db);return snapshot(item);
  }
  function analyze(){
    const db=read(),groups=new Map();
    for(const r of db.records){const key=r.goal+"::"+r.tool;const g=groups.get(key)||{goal:r.goal,tool:r.tool,total:0,successes:0,failures:0,lastAt:r.at,reasons:{}};g.total++;if(r.success)g.successes++;else{g.failures++;if(r.reason)g.reasons[r.reason]=(g.reasons[r.reason]||0)+1;}if(r.at>g.lastAt)g.lastAt=r.at;groups.set(key,g);}
    return Array.from(groups.values()).map(g=>({...g,successRate:g.total?Math.round(g.successes/g.total*100):0,commonFailure:Object.entries(g.reasons).sort((a,b)=>b[1]-a[1])[0]?.[0]||null})).sort((a,b)=>a.successRate-b.successRate||b.total-a.total);
  }
  function recommend(goal,candidates,context){
    const ctx=contextOf(context),db=read(),available=(Array.isArray(candidates)?candidates:[]).map(x=>typeof x==="string"?{id:x,available:true}:x||{}).filter(x=>x.available!==false&&clean(x.id||x.tool));
    const ranking=available.map(x=>{
      const id=clean(x.id||x.tool,120),rows=db.records.filter(r=>r.tool===id||r.tool.startsWith(id+"."));
      const same=rows.filter(r=>Object.keys(ctx).every(k=>ctx[k]==="unknown"||r.context&&r.context[k]===ctx[k]));
      const sample=same.length>=MIN_SAMPLES?same:rows,total=sample.length,successes=sample.filter(r=>r.success).length;
      return {id,total,successes,successRate:total?Math.round(successes/total*100):null,adjustedRate:total?Math.round((successes+2)/(total+4)*100):null,contextMatched:same.length>=MIN_SAMPLES};
    }).filter(x=>x.total>=MIN_SAMPLES).sort((a,b)=>b.adjustedRate-a.adjustedRate||b.total-a.total);
    return {selected:ranking[0]||null,ranking,context:ctx,minimumSamples:MIN_SAMPLES,policy:"advisory_only"};
  }
  function propose(input){
    const x=input||{},title=clean(x.title),reason=clean(x.reason,300);
    if(!title||!reason) throw new Error("عنوان و دلیل پیشنهاد الزامی است.");
    const db=read(),p={id:"proposal-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),title,reason,createdAt:now(),status:"pending",approvedAt:null,appliedAt:null,tests:[]};
    db.proposals.push(p);db.proposals=db.proposals.slice(-MAX_PROPOSALS);write(db);return snapshot(p);
  }
  function approveProposal(id){
    const db=read(),p=db.proposals.find(x=>x.id===id);if(!p)throw new Error("پیشنهاد پیدا نشد.");
    if(p.status!=="pending")throw new Error("فقط پیشنهاد در انتظار قابل تأیید است.");
    p.status="approved";p.approvedAt=now();write(db);return snapshot(p);
  }
  function recordProposalTest(id,result){
    const db=read(),p=db.proposals.find(x=>x.id===id);if(!p)throw new Error("پیشنهاد پیدا نشد.");
    const x=result||{};if(typeof x.passed!=="boolean")throw new Error("نتیجه تست باید مشخص باشد.");
    p.tests.push({at:now(),passed:x.passed,summary:clean(x.summary,240)});
    if(p.tests.length>20)p.tests=p.tests.slice(-20);
    if(x.passed&&p.status==="approved")p.status="tested";
    if(!x.passed&&p.status!=="rejected")p.status="needs_revision";
    write(db);return snapshot(p);
  }
  function dailyReview(){
    const db=read(),stats=analyze(),failed=stats.filter(x=>x.failures>0),weak=stats.filter(x=>x.total>=3&&x.successRate<80);
    let newProposals=0;
    for(const item of weak){
      const patternKey=item.goal+"::"+item.tool;
      if(db.proposals.some(p=>p.patternKey===patternKey&&["pending","approved","tested"].includes(p.status)))continue;
      db.proposals.push({id:"proposal-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),title:"بهبود مسیر: "+item.goal.slice(0,70),reason:"نرخ موفقیت "+item.successRate+"٪ در "+item.total+" اجرا؛ خطای پرتکرار: "+(item.commonFailure||"نامشخص")+". بررسی مسیر جایگزین لازم است.",patternKey,source:"automatic-learning-review",createdAt:now(),status:"pending",approvedAt:null,appliedAt:null,tests:[]});
      newProposals++;
    }
    db.proposals=db.proposals.slice(-MAX_PROPOSALS);
    const review={day:day(),generatedAt:now(),attempts:db.records.filter(x=>x.day===day()).length,totalRecorded:db.records.length,patterns:stats.length,repeatFailures:failed.map(x=>({goal:x.goal,tool:x.tool,count:x.failures,commonFailure:x.commonFailure})),lowReliability:weak.map(x=>({goal:x.goal,tool:x.tool,successRate:x.successRate,samples:x.total})),newProposals,pendingProposals:db.proposals.filter(x=>x.status==="pending").length,automaticCodeChanges:0,automaticActions:0};
    db.lastDailyReview=review;write(db);return snapshot(review);
  }
  function status(){const db=read();return {version:"2.0.0",storage:"local-device",records:db.records.length,proposals:db.proposals.length,pendingProposals:db.proposals.filter(x=>x.status==="pending").length,pendingItems:db.proposals.filter(x=>x.status==="pending").slice(-8).map(p=>({id:p.id,title:p.title,reason:p.reason})),lastDailyReview:snapshot(db.lastDailyReview),learningMode:"context-aware-evidence",automaticCodeChanges:false,automaticPermissionChanges:false};}
  function clear(){root.localStorage.removeItem(KEY);return status();}
  root.ELILearningEngine=Object.freeze({version:"2.0.0",recordAttempt,analyze,recommend,propose,approveProposal,recordProposalTest,dailyReview,status,clear});
})(window);
