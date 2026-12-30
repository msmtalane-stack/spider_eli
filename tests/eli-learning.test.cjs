const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
function load(){
 const store=new Map(),window={localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))}};
 vm.runInNewContext(fs.readFileSync("eli-learning.js","utf8"),{window,Date,Math,Object,Array,String,Number,Boolean,Error,Set,Map,JSON});
 return window.ELILearning;
}
test("owner corrections are stored locally and recalled by relevance",()=>{
 const api=load();
 api.add("وقتی می‌گویم صفحه را هیدن کن","صفحه را مخفی کن، نه اینکه برنامه را ببند");
 const matches=api.recall("الی صفحه را هیدن کن");
 assert.equal(matches.length,1);
 assert.match(matches[0].correction,/مخفی کن/);
 assert.equal(api.status().storage,"local-device");
 assert.equal(api.status().modelTraining,false);
});
test("same source correction is updated rather than duplicated",()=>{
 const api=load();
 const first=api.add("عبارت اول","اصلاح اول");
 const second=api.add("عبارت اول","اصلاح دوم");
 assert.equal(first.id,second.id);
 assert.equal(second.updated,true);
 assert.equal(api.list().length,1);
 assert.equal(api.list()[0].correction,"اصلاح دوم");
});
test("owner can remove or clear learned corrections",()=>{
 const api=load();
 const a=api.add("فرمان الف","نتیجه الف");
 api.add("فرمان ب","نتیجه ب");
 assert.equal(api.remove(a.id),true);
 assert.equal(api.clear(),1);
 assert.equal(api.status().count,0);
});
