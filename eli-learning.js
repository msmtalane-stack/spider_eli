/* ELI Owner Learning v1
 * Local retrieval of explicit owner corrections. This does not train model weights,
 * rewrite command rules, or execute actions. Retrieved notes are advisory context only.
 */
(function(root){
  "use strict";
  if(root.ELILearning)return;
  const KEY="eli-owner-learning-v1",MAX=200,LIMIT=5;
  const clean=(v,n=500)=>String(v==null?"":v).normalize("NFC").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
  const stamp=()=>new Date().toISOString();
  function read(){
    try{const db=JSON.parse(root.localStorage.getItem(KEY)||"null");if(db&&db.version===1&&Array.isArray(db.items))return {version:1,items:db.items.filter(x=>x&&typeof x.id==="string"&&typeof x.input==="string"&&typeof x.correction==="string").slice(-MAX)};}catch(_){}
    return {version:1,items:[]};
  }
  function write(db){root.localStorage.setItem(KEY,JSON.stringify(db));}
  function tokens(value){return new Set(clean(value,1000).toLocaleLowerCase("fa").replace(/[^\p{L}\p{N}]+/gu," ").split(/\s+/).filter(x=>x.length>2));}
  function add(input,correction){
    const source=clean(input),preferred=clean(correction);
    if(source.length<2||preferred.length<2)throw new Error("عبارت قبلی و اصلاح موردنظر را کامل بنویس.");
    const db=read(),key=source.toLocaleLowerCase("fa");
    const existing=db.items.find(x=>x.input.toLocaleLowerCase("fa")===key);
    if(existing){existing.correction=preferred;existing.updatedAt=stamp();write(db);return {...existing,updated:true};}
    const item={id:"learn-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7),input:source,correction:preferred,createdAt:stamp(),updatedAt:stamp()};
    db.items.push(item);db.items=db.items.slice(-MAX);write(db);return {...item,updated:false};
  }
  function list(){return read().items.slice().reverse();}
  function recall(query,limit){
    const q=tokens(query);if(!q.size)return [];
    return read().items.map(item=>{
      const words=tokens(item.input+" "+item.correction);let score=0;
      q.forEach(word=>{if(words.has(word))score++;});
      return {item,score:score/Math.max(1,q.size)};
    }).filter(x=>x.score>=0.2).sort((a,b)=>b.score-a.score).slice(0,Math.max(1,Math.min(LIMIT,Number(limit)||LIMIT))).map(x=>({...x.item,relevance:Number(x.score.toFixed(2))}));
  }
  function remove(id){const db=read(),before=db.items.length;db.items=db.items.filter(x=>x.id!==id);if(before===db.items.length)return false;write(db);return true;}
  function clear(){const db=read(),count=db.items.length;db.items=[];write(db);return count;}
  const LAST_KEY="eli-owner-learning-last-command-v1";
  function setLastCommand(input){const value=clean(input,300);if(value.length>1)root.localStorage.setItem(LAST_KEY,JSON.stringify({input:value,at:Date.now()}));return true;}
  function learnCorrection(corrected){
    const value=clean(corrected,300);let previous=null;
    try{previous=JSON.parse(root.localStorage.getItem(LAST_KEY)||"null");}catch(_){}
    if(!previous||!previous.input||Date.now()-Number(previous.at||0)>15*60*1000)throw new Error("فرمان قبلی برای یادگیری اصلاح پیدا نشد.");
    return add(previous.input,value);
  }
  function resolve(input){
    const value=clean(input,300).toLocaleLowerCase("fa").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\\u200c\\u200f]/g," ").replace(/\\s+/g," ").trim();
    const item=read().items.slice().reverse().find(x=>x.input.toLocaleLowerCase("fa").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\\u200c\\u200f]/g," ").replace(/\\s+/g," ").trim()===value);
    return item?{matched:true,command:item.correction,id:item.id}: {matched:false,command:value};
  }
    function status(){return {count:read().items.length,storage:"local-device",modelTraining:false};}
  root.ELILearning=Object.freeze({add,list,recall,remove,clear,status,setLastCommand,learnCorrection,resolve});
})(typeof window!=="undefined"?window:globalThis);
