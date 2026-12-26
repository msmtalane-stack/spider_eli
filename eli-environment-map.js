/* ELI Environment Memory Map v1
 * Local relative map notes. It does not claim metric positioning or automatic scene understanding.
 */
(function(root){
  "use strict";
  if(root.ELIEnvironmentMap) return;
  const KEY="eli-environment-map-v1", MAX=80;
  const directions=new Set(["north","south","east","west","center","northeast","northwest","southeast","southwest"]);
  const kinds=new Set(["landmark","obstacle","entrance","exit","hazard","route","unknown"]);
  const clean=(v,n=180)=>String(v==null?"":v).trim().slice(0,n);
  const stamp=()=>new Date().toISOString();
  function read(){
    try{
      const data=JSON.parse(root.localStorage.getItem(KEY)||"null");
      if(!data||data.schemaVersion!==1||!Array.isArray(data.points)) return {schemaVersion:1,points:[]};
      return {schemaVersion:1,points:data.points.filter(p=>p&&typeof p.id==="string"&&typeof p.label==="string"&&directions.has(p.direction)&&kinds.has(p.kind)).slice(-MAX)};
    }catch(_){return {schemaVersion:1,points:[]};}
  }
  function write(data){root.localStorage.setItem(KEY,JSON.stringify(data));return true;}
  function list(){return read().points.map(p=>({...p}));}
  function add(label,options){
    const text=clean(label); if(!text) throw new Error("توضیح نقطه خالی است.");
    const o=options||{},direction=directions.has(o.direction)?o.direction:"center",kind=kinds.has(o.kind)?o.kind:"unknown";
    const data=read(),now=stamp();
    const point={id:"env-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,6),label:text,direction,kind,confidence:o.confidence==="high"||o.confidence==="medium"?o.confidence:"low",source:o.source==="camera_review"?"camera_review":"user_note",createdAt:now,updatedAt:now};
    data.points.push(point);data.points=data.points.slice(-MAX);write(data);return {...point};
  }
  function update(id,patch){
    const data=read(),p=data.points.find(x=>x.id===id);if(!p)throw new Error("نقطه پیدا نشد.");
    const v=patch||{};
    if(v.label!==undefined){const label=clean(v.label);if(!label)throw new Error("توضیح نقطه خالی است.");p.label=label;}
    if(v.direction!==undefined){if(!directions.has(v.direction))throw new Error("جهت معتبر نیست.");p.direction=v.direction;}
    if(v.kind!==undefined){if(!kinds.has(v.kind))throw new Error("نوع نقطه معتبر نیست.");p.kind=v.kind;}
    if(v.confidence!==undefined)p.confidence=v.confidence==="high"||v.confidence==="medium"?v.confidence:"low";
    p.updatedAt=stamp();write(data);return {...p};
  }
  function remove(id){const data=read(),before=data.points.length;data.points=data.points.filter(p=>p.id!==id);write(data);return before!==data.points.length;}
  function clear(confirmed){if(confirmed!==true)throw new Error("پاک‌سازی نقشه نیازمند تأیید صریح است.");write({schemaVersion:1,points:[]});return true;}
  function summary(){const points=list();return {count:points.length,obstacles:points.filter(p=>p.kind==="obstacle"||p.kind==="hazard").length,entrances:points.filter(p=>p.kind==="entrance"||p.kind==="exit").length,points};}
  root.ELIEnvironmentMap=Object.freeze({version:"1.0.0",list,add,update,remove,clear,summary});
})(window);
