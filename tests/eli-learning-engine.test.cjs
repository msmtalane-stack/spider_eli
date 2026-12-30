const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
function makeEngine(){
 const store=new Map();
 const window={localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
 vm.runInNewContext(fs.readFileSync("eli-learning-engine.js","utf8"),{window,Date,Math,JSON});
 return window.ELILearningEngine;
}
test("learning engine records only explicit outcomes and derives evidence-based reliability",()=>{
 const e=makeEngine();
 e.recordAttempt({goal:"open app",tool:"openApp",success:true,evidence:"Android returned opened"});
 e.recordAttempt({goal:"open app",tool:"openApp",success:false,reason:"app not found"});
 const row=e.analyze()[0];
 assert.equal(row.total,2);assert.equal(row.successRate,50);assert.equal(row.commonFailure,"app not found");
});
test("learning engine proposals require approval and a passing test before tested status",()=>{
 const e=makeEngine(),p=e.propose({title:"Improve app matching",reason:"Repeated app-not-found failures"});
 assert.equal(p.status,"pending");
 assert.throws(()=>e.recordProposalTest("missing-proposal",{passed:true}),/پیشنهاد پیدا نشد/);
 const approved=e.approveProposal(p.id);assert.equal(approved.status,"approved");
 assert.equal(e.recordProposalTest(p.id,{passed:true,summary:"unit tests passed"}).status,"tested");
});
test("daily review reports repeat failures and never changes code or permissions",()=>{
 const e=makeEngine();
 for(let i=0;i<3;i++)e.recordAttempt({goal:"navigate",tool:"gps",success:false,reason:"location permission missing"});
 const r=e.dailyReview();
 assert.equal(r.lowReliability[0].successRate,0);
 assert.equal(r.automaticCodeChanges,0);assert.equal(r.automaticActions,0);
 assert.equal(e.status().automaticPermissionChanges,false);
});
test("learning engine is included in web and Android asset lists",()=>{
 const html=fs.readFileSync("index.html","utf8"),prep=fs.readFileSync("scripts/prepare-android.js","utf8");
 assert.match(html,/eli-learning-engine\.js/);assert.match(prep,/'eli-learning-engine\.js'/);
});

test("real execution gateway and native device results are connected to learning ledger UI",()=>{
 const app=fs.readFileSync("app.js","utf8"),html=fs.readFileSync("index.html","utf8");
 assert.match(app,/recordEliLearningOutcome\(request\.summary/);
 assert.match(app,/recordEliLearningOutcome\(method, "native-device-control\."/);
 assert.match(app,/function renderEliLearningCenter\(\)/);
 assert.match(html,/id="eliLearningCenter"/);
 assert.match(html,/id="eliLearningRefresh"/);
});

test("adaptive learning ranks available tools using repeated outcomes in matching conditions",()=>{
 const e=makeEngine(),ctx={platform:"android",network:"offline",appState:"background"};
 for(let i=0;i<3;i++)e.recordAttempt({goal:"Bluetooth",tool:"connectivity.bluetooth.openSettings",success:true,context:ctx});
 for(let i=0;i<3;i++)e.recordAttempt({goal:"Bluetooth",tool:"connectivity.wifi.openSettings",success:false,context:ctx});
 const result=e.recommend("Bluetooth",[{id:"connectivity.bluetooth",available:true},{id:"connectivity.wifi",available:true}],ctx);
 assert.equal(result.selected.id,"connectivity.bluetooth");
 assert.equal(result.selected.contextMatched,true);
 assert.equal(e.recommend("Bluetooth",[{id:"connectivity.bluetooth",available:false}],ctx).selected,null);
});
test("daily review proposes a human-approved improvement after repeated failures",()=>{
 const e=makeEngine();
 for(let i=0;i<3;i++)e.recordAttempt({goal:"navigate",tool:"location.gps",success:false,reason:"permission missing"});
 assert.equal(e.dailyReview().newProposals,1);
 assert.equal(e.dailyReview().newProposals,0);
 assert.equal(e.status().pendingItems.length,1);
 assert.match(e.status().pendingItems[0].title,/بهبود مسیر/);
});
test("learning context stores only allowlisted environment fields",()=>{
 const e=makeEngine();
 const r=e.recordAttempt({goal:"test",tool:"testTool",success:true,context:{platform:"android",network:"online",appState:"foreground",location:"private",message:"private"}});
 assert.deepEqual(JSON.parse(JSON.stringify(r.context)),{platform:"android",network:"online",appState:"foreground"});
});
