const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function load(fakePlugin, confirm, extras = {}) {
  const window = {
    Capacitor: { Plugins: { EliDeviceControl: fakePlugin } },
    eliScreenAgentConfirm: confirm,
    ...extras
  };
  vm.runInNewContext(fs.readFileSync("eli-screen-agent.js", "utf8"), {
    window, Object, String, Array, Error, Promise, Date, RegExp, Math, setTimeout, clearTimeout
  });
  return window.ELIScreenAgent;
}

test("dynamic screen agent reads active app context without guessing unavailable data", async () => {
  const api = load({ getActiveScreen: async () => ({ packageName: "com.example.chat", text: "گفتگو | ارسال | پیوست" }) });
  const screen = await api.inspect();
  assert.equal(screen.packageName, "com.example.chat");
  assert.match(screen.text, /ارسال/);
  assert.throws(() => api.validatePlan({ objective: "x", steps: [{ action: "delete", target: "chat" }] }));
});

test("screen agent executes a safe unique-target step and verifies its result", async () => {
  let screen = "صفحه اصلی | تنظیمات";
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.example", text: screen }),
    accessibilityCommand: async args => { assert.equal(args.text, "تنظیمات"); screen = "تنظیمات | حساب"; return { success: true }; }
  });
  const result = await api.run({ objective: "open settings", steps: [{ action: "tap", target: "تنظیمات", title: "بازکردن تنظیمات", verifyContains: "حساب" }] });
  assert.equal(result.success, true);
  assert.equal(result.completedSteps, 1);
});

test("sensitive screen steps cannot run until the spoken approval bridge resolves", async () => {
  let screen = "پیام جدید | ارسال";
  let approved = false;
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.example.chat", text: screen }),
    accessibilityCommand: async () => { assert.equal(approved, true); screen = "ارسال شد"; return { success: true }; }
  }, async (label, action) => { assert.match(label, /ارسال/); approved = true; return action(); });
  const result = await api.run({ objective: "send message", steps: [{ action: "tap", target: "ارسال", title: "ارسال پیام" }] });
  assert.equal(result.completedSteps, 1);
});

test("screen agent halts if the active app changes during a mission", async () => {
  let reads = 0;
  const api = load({
    getActiveScreen: async () => ({ packageName: ++reads === 1 ? "com.example.a" : "com.example.b", text: "ادامه" }),
    accessibilityCommand: async () => ({ success: true })
  });
  await assert.rejects(api.run({ objective: "continue", steps: [{ action: "tap", target: "ادامه" }] }), /برنامه فعال تغییر کرد/);
});

test("screen agent permits an explicitly planned transition to another app", async () => {
  let reads = 0;
  const api = load({
    getActiveScreen: async () => ++reads === 1
      ? ({ packageName: "com.example.launcher", text: "صفحه اصلی" })
      : ({ packageName: "com.example.messenger", text: "گفتگو | ارسال" }),
    openApp: async () => ({ opened: true, packageName: "com.example.messenger" })
  });
  const result = await api.run({ objective: "open messenger", steps: [
    { action: "openApp", appName: "پیام‌رسان", title: "بازکردن پیام‌رسان", allowAppChange: true }
  ] });
  assert.equal(result.finalScreen.packageName, "com.example.messenger");
});

test("pending actions are voice-confirmed only after the ELI wake phrase", () => {
  const app = fs.readFileSync("app.js", "utf8");
  const html = fs.readFileSync("index.html", "utf8");
  const wake = fs.readFileSync("native/android/com/msm/eli/EliWakeWordService.java", "utf8");
  assert.match(app, /nativeVoiceTurn = true;[\s\S]*?await ask\(command\)/);
  assert.match(app, /if \(!nativeVoiceTurn\) \{[\s\S]*?تأیید این عملیات فقط با فرمان صوتی/);
  assert.match(app, /requiresBiometric: needsDeviceIdentity/);
  assert.doesNotMatch(html, /id="approvePendingAction"|id="cancelPendingAction"/);
  assert.match(wake, /Every accepted turn has passed the explicit ELI wake-word gate/);
});


test("generic executor can open any installed app through Android package discovery", async () => {
  let packageName = "com.example.launcher";
  const api = load({
    getActiveScreen: async () => ({ packageName, text: "صفحه اصلی" }),
    openApp: async ({name}) => { assert.equal(name, "تقویم"); packageName = "com.android.calendar"; return { opened: true, packageName }; }
  });
  const result = await api.run({ objective: "open calendar", steps: [
    { action: "openApp", appName: "تقویم", title: "بازکردن تقویم", allowAppChange: true }
  ]});
  assert.equal(result.finalScreen.packageName, "com.android.calendar");
});

test("generic executor can open Android settings and perform global system actions", async () => {
  let screen = "صفحه اصلی";
  const calls = [];
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.example", text: screen }),
    openSettings: async ({section}) => { calls.push(section); screen = "تنظیمات وای‌فای"; return { opened: true }; },
    accessibilityCommand: async ({action}) => { calls.push(action); return { success: true }; }
  });
  await api.run({ objective: "system controls", steps: [
    { action: "openSettings", section: "wifi", title: "بازکردن تنظیمات وای‌فای", allowAppChange: true },
    { action: "quickSettings", title: "نمایش تنظیمات سریع" }
  ]});
  assert.deepEqual(calls, ["wifi", "quickSettings"]);
});

test("executor rejects app switching permission on non-app-launch actions", () => {
  const api = load({ getActiveScreen: async () => ({ packageName: "x", text: "x" }) });
  assert.throws(() => api.validatePlan({ objective: "bad", steps: [
    { action: "tap", target: "x", allowAppChange: true }
  ]}), /تغییر برنامه فقط/);
});


test("device setting changes require the spoken approval bridge", async () => {
  let approved = false;
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.android.settings", text: "Wi-Fi روشن" }),
    accessibilityCommand: async () => ({ success: true })
  }, async (label, action) => { assert.match(label, /خاموش کردن وای‌فای/); approved = true; return action(); });
  const result = await api.run({ objective: "turn off wifi", steps: [
    { action: "tap", target: "Wi-Fi روشن", title: "خاموش کردن وای‌فای" }
  ]});
  assert.equal(approved, true);
  assert.equal(result.completedSteps, 1);
});


test("screen agent can launch an app even when the current screen exposes no text", async () => {
  let packageName = "com.example.launcher";
  const api = load({
    getActiveScreen: async () => ({ packageName, text: "" }),
    openApp: async ({name}) => { assert.equal(name, "تقویم"); packageName = "com.android.calendar"; return { opened: true, packageName }; }
  });
  const screen = await api.inspect();
  assert.equal(screen.text, "");
  const result = await api.run({ objective: "open calendar", steps: [
    { action: "openApp", appName: "تقویم", title: "بازکردن تقویم", allowAppChange: true }
  ]});
  assert.equal(result.finalScreen.packageName, "com.android.calendar");
});

test("screen agent still blocks text interaction when no visible target exists", async () => {
  const api = load({ getActiveScreen: async () => ({ packageName: "com.example", text: "" }) });
  await assert.rejects(api.run({ objective: "tap a hidden target", steps: [
    { action: "tap", target: "تنظیمات" }
  ]}), /هدف «تنظیمات» در صفحه فعلی دیده نمی‌شود/);
});


test("screen context sent to cloud redacts credentials and personal identifiers", () => {
  const app = fs.readFileSync("app.js", "utf8");
  const start = app.indexOf("function sanitizeScreenContextForCloud");
  const end = app.indexOf("async function postChat", start);
  assert.ok(start >= 0 && end > start, "screen privacy sanitizer must exist");
  const sandbox = {};
  vm.runInNewContext(app.slice(start, end) + "\nglobalThis.sanitize = sanitizeScreenContextForCloud;", sandbox);
  const result = sandbox.sanitize({ packageName: "com.example", text:
    "صفحه اصلی | رمز عبور 123456 | ایمیل test@example.com | تماس +989121234567 | کارت 1234567812345678 | جستجو"
  });
  assert.ok(result.text.includes("صفحه اصلی"));
  assert.ok(result.text.includes("جستجو"));
  assert.doesNotMatch(result.text, /123456|test@example\.com|989121234567/);
});


test("Persian natural-language app and device commands are routed to screen agent", () => {
  const app = fs.readFileSync("app.js", "utf8");
  const start = app.indexOf("function isScreenActionIntent");
  const end = app.indexOf("async function postChat", start);
  assert.ok(start >= 0 && end > start, "shared screen intent classifier must exist");
  const sandbox = {};
  vm.runInNewContext(app.slice(start, end) + "\nglobalThis.classify = isScreenActionIntent;", sandbox);
  for (const phrase of [
    "الی تلگرام رو باز کن",
    "برو تو تنظیمات وای‌فای",
    "گوگل رو بیار بالا",
    "این برنامه رو اجرا کن",
    "بهش پیام بده",
    "الی با سارا تو تلگرام چت کن",
    "به آخرین پیام جواب بده",
    "در تلگرام بهش پاسخ بده",
    "آهنگ بعدی",
    "گوشی رو قفل کن",
    "الی تنظیمات رو هیدن کن",
    "این گزینه رو مخفی کن",
    "الی تنظیمات رو برگردون",
    "از حالت مخفی درش بیار",
    "نمایشش بده"
  ]) assert.equal(sandbox.classify(phrase), true, phrase);
  for (const phrase of ["سلام الی", "امروز هوا چطوره", "یه داستان تعریف کن"])
    assert.equal(sandbox.classify(phrase), false, phrase);
});


test("delegated chat is limited to visible context and per-message spoken approval", () => {
  const worker = fs.readFileSync("worker.js", "utf8");
  assert.match(worker, /پیام‌های قابل مشاهده همان گفت‌وگو/);
  assert.match(worker, /در حافظه ذخیره نشود/);
  assert.match(worker, /ارسال پیام فقط پس از تأیید صوتی روشن همان پیام/);
  assert.match(worker, /هیچ پیام یا واقعیتی را جعل نکن/);
});

test("hiding or showing a UI setting requires spoken approval", async () => {
  let approved = false;
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.example.settings", text: "تنظیمات | نمایش" }),
    accessibilityCommand: async () => ({ success: true })
  }, async (label, action) => {
    assert.match(label, /هیدن/);
    approved = true;
    return action();
  });
  const result = await api.run({ objective: "hide a setting", steps: [
    { action: "tap", target: "نمایش", title: "هیدن کردن تنظیمات" }
  ]});
  assert.equal(approved, true);
  assert.equal(result.completedSteps, 1);
});

test("restore and unhide phrases are routed to screen agent", () => {
  const app = fs.readFileSync("app.js", "utf8");
  const start = app.indexOf("function isScreenActionIntent");
  const end = app.indexOf("async function postChat", start);
  const sandbox = {};
  vm.runInNewContext(app.slice(start, end) + "\nglobalThis.classify = isScreenActionIntent;", sandbox);
  for (const phrase of ["الی تنظیمات رو برگردون", "از حالت مخفی درش بیار", "نمایشش بده"])
    assert.equal(sandbox.classify(phrase), true, phrase);
});

test("restoring a hidden setting is treated as a sensitive reversible change", async () => {
  let approved = false;
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.example.settings", text: "تنظیمات | نمایش | موارد مخفی" }),
    accessibilityCommand: async () => ({ success: true })
  }, async (label, action) => {
    assert.match(label, /برگرداندن|برگردون|نمایش/);
    approved = true;
    return action();
  });
  const result = await api.run({ objective: "restore hidden setting", steps: [
    { action: "tap", target: "موارد مخفی", title: "برگرداندن تنظیمات", verifyContains: "نمایش" }
  ]});
  assert.equal(approved, true);
  assert.equal(result.completedSteps, 1);
});

test("screen agent supports native lock and screenshot actions with spoken approval", async () => {
  const calls = [];
  const api = load({
    getActiveScreen: async () => ({ packageName: calls.includes("lockScreen") ? "com.android.systemui" : "com.example.launcher", text: "صفحه اصلی" }),
    accessibilityCommand: async ({action}) => { calls.push(action); return {success:true}; }
  }, async (label, action) => { assert.match(label, /قفل|اسکرین/); return action(); });
  const result = await api.run({ objective: "secure and capture device", steps: [
    { action: "lockScreen", title: "قفل کردن گوشی" },
    { action: "screenshot", title: "گرفتن اسکرین‌شات" }
  ]});
  assert.deepEqual(calls, ["lockScreen", "screenshot"]);
  assert.equal(result.completedSteps, 2);
});


test("screen agent can safely set Android toggles and sliders by visible element identity", async () => {
  let checked=false, progress=50;
  const api=load({
    getActiveScreen:async()=>({packageName:"com.android.settings",text:"حالت پرواز | روشنایی",elements:[
      {path:"0.1",text:"حالت پرواز",description:"",clickable:true,checkable:true,checked,enabled:true},
      {path:"0.2",text:"روشنایی",description:"",clickable:true,enabled:true,rangeMin:0,rangeMax:255,rangeCurrent:progress*2.55}
    ]}),
    accessibilityCommand:async args=>{
      if(args.action==="setCheckedElement"){checked=args.checked;return {success:true};}
      if(args.action==="setProgressElement"){progress=args.progress;return {success:true};}
      return {success:false};
    }
  });
  const toggle=await api.setToggle("حالت پرواز",true);
  assert.equal(toggle.checked,true);
  await api.setProgress("روشنایی",30);
  assert.equal(progress,30);
});


test("screen mission verifies the actual slider value instead of trusting an Android success flag", async () => {
  let progress=50;
  const api=load({
    getActiveScreen:async()=>({packageName:"com.android.settings",text:"روشنایی",elements:[
      {path:"0.1",text:"روشنایی",clickable:true,enabled:true,rangeMin:0,rangeMax:100,rangeCurrent:progress}
    ]}),
    accessibilityCommand:async args=>{
      if(args.action==="setProgressElement")return {success:true}; // Simulate a platform call that claims success but changes nothing.
      return {success:false};
    }
  }, async (label, action) => action());
  await assert.rejects(api.run({objective:"set brightness",steps:[
    {action:"setProgress",target:"روشنایی",progress:25,title:"تنظیم روشنایی روی ۲۵ درصد"}
  ]}),/مقدار جدید «روشنایی» تأیید نشد/);
});


test("screen agent verifies visible text entry instead of trusting the Android success flag", async () => {
  let value="نام";
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.form",text:"فرم | نام "+value,elements:[
      {path:"0.1",text:value,description:"نام",className:"android.widget.EditText",editable:true,enabled:true}
    ]}),
    accessibilityCommand:async args=>{assert.equal(args.action,"setTextElement");value=args.value;return {success:true};}
  });
  const result=await api.run({objective:"enter name",steps:[
    {action:"type",target:"نام",value:"علی",title:"وارد کردن نام"}
  ]});
  assert.equal(result.verified,true);
  assert.equal(result.verifiedSteps,1);
});

test("screen agent marks masked password entry as unverified without exposing its value", async () => {
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.form",text:"رمز عبور",elements:[
      {path:"0.1",text:"••••••",description:"رمز عبور",className:"android.widget.EditText.Password",editable:true,enabled:true}
    ]}),
    accessibilityCommand:async()=>({success:true})
  }, async (_label, action) => action());
  const result=await api.run({objective:"enter password",steps:[
    {action:"type",target:"رمز عبور",value:"secret",title:"وارد کردن رمز"}
  ]});
  assert.equal(result.success,true);
  assert.equal(result.verified,false);
  assert.equal(result.unverifiedSteps,1);
  assert.equal(result.history[0].verification,"not_observable");
});

test("screen agent stops when visible typed text does not match the requested value", async () => {
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.form",text:"فرم | نام اشتباه",elements:[
      {path:"0.1",text:"اشتباه",description:"نام",className:"android.widget.EditText",editable:true,enabled:true}
    ]}),
    accessibilityCommand:async()=>({success:true})
  });
  await assert.rejects(api.run({objective:"enter name",steps:[
    {action:"type",target:"نام",value:"درست",title:"وارد کردن نام"}
  ]}),/با متن قابل مشاهده مطابقت ندارد/);
});

test("screen agent resolves editable fields exposed by accessibility descriptions even when aggregate screen text omits them", async () => {
  let value = "";
  const api = load({
    getActiveScreen: async () => ({ packageName: "com.openai.chatgpt", text: "گفتگوی جدید", elements: [
      { path: "0.4", text: "", description: "پیام خود را بنویسید", className: "android.widget.EditText", editable: true, enabled: true }
    ] }),
    accessibilityCommand: async args => { assert.equal(args.action, "setTextElement"); value = args.value; return { success: true }; }
  });
  const result = await api.run({ objective: "type into ChatGPT", steps: [
    { action: "type", target: "پیام خود را بنویسید", value: "سلام، لطفاً این متن را بررسی کن", title: "نوشتن پیام" }
  ]});
  assert.equal(value, "سلام، لطفاً این متن را بررسی کن");
  assert.equal(result.completedSteps, 1);
  assert.equal(result.history[0].verification, "not_observable");
});

test("screen agent still rejects a target absent from both visible text and accessibility nodes", async () => {
  const api = load({ getActiveScreen: async () => ({ packageName: "com.example", text: "صفحه اصلی", elements: [] }) });
  await assert.rejects(api.run({ objective: "type into missing field", steps: [
    { action: "type", target: "کادر پیام", value: "سلام", title: "نوشتن پیام" }
  ]}), /فیلد «کادر پیام» در صفحه فعلی دیده نمی‌شود/);
});

test("natural navigation guidance distinguishes scrolling lists from moving between feed posts", () => {
  const worker = fs.readFileSync("worker.js", "utf8");
  assert.match(worker, /«برو پایین»[\s\S]*?scrollDown یا scrollUp/);
  assert.match(worker, /«پست بعدی»[\s\S]*?swipeUp/);
  assert.match(worker, /«برو مخاطب\/پروفایل» با «برو پایین» یکی نیست/);
  assert.match(worker, /هرگز بی‌دلیل یک مخاطب را انتخاب نکن/);
});

test("native scrolling searches visible scrollable containers and falls back to a gesture", () => {
  const native = fs.readFileSync("native/android/com/msm/eli/EliAccessibilityService.java", "utf8");
  assert.match(native, /collectScrollableNodes\(root, candidates, 0\)/);
  assert.match(native, /ACTION_SCROLL_FORWARD/);
  assert.match(native, /return swipe\(down \? "up" : "down"\)/);
  assert.match(native, /node\.isVisibleToUser\(\) && node\.isScrollable\(\)/);
});

test("semantic screen search selects a unique editable search control and verifies visible result", async () => {
  let value="";
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.app",text:"صفحه اصلی",elements:[
      {path:"0.1",text:"",description:"جستجو",className:"android.widget.EditText",editable:true,enabled:true}
    ]}),
    accessibilityCommand:async args=>{assert.equal(args.action,"setTextElement");value=args.value;return {success:true};}
  });
  const result=await api.searchFor("مریم");
  assert.equal(value,"مریم");
  assert.equal(result.success,true);
  assert.equal(result.verified,false);
});

test("semantic search refuses ambiguous editable controls rather than typing into a guess", async () => {
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.app",text:"",elements:[
      {path:"0.1",description:"عبارت",className:"EditText",editable:true,enabled:true},
      {path:"0.2",description:"پیام",className:"EditText",editable:true,enabled:true}
    ]}),
    accessibilityCommand:async()=>({success:true})
  });
  await assert.rejects(api.searchFor("مریم"),/چند کادر قابل نوشتن/);
});

test("next and previous content navigation are bounded to the active app", async () => {
  let reads=0;
  const api=load({
    getActiveScreen:async()=>({packageName:"com.example.feed",text:++reads===1?"پست اول":"پست دوم"}),
    accessibilityCommand:async args=>{assert.equal(args.action,"scrollDown");return {success:true};}
  });
  const result=await api.nextItem("next");
  assert.equal(result.changed,true);
});

test("conversation matching selects a unique best result and asks when candidates are tied", async () => {
  const api=load({getActiveScreen:async()=>({packageName:"org.telegram.messenger",text:"چت‌ها",elements:[
    {path:"0.1",text:"سارا احمدی",clickable:true,enabled:true,left:0,top:100,right:300,bottom:180},
    {path:"0.2",text:"سارا محمدی",clickable:true,enabled:true,left:0,top:190,right:300,bottom:270}
  ]})});
  const unique=await api.findConversation("سارا احمدی");
  assert.equal(unique.needsClarification,false);
  assert.equal(unique.selected.label,"سارا احمدی");
  const ambiguous=await api.findConversation("سارا");
  assert.equal(ambiguous.needsClarification,true);
});

test("visual capture returns the explicit Android screenshot without silently uploading it", async () => {
  const api=load({captureActiveScreen:async()=>({mimeType:"image/jpeg",base64:"dGVzdA==",packageName:"com.example"})});
  const image=await api.captureVisual();
  assert.equal(image.mimeType,"image/jpeg");
  assert.equal(image.data,"dGVzdA==");
  assert.equal(image.packageName,"com.example");
});

test("visual fallback opens a unique conversation by validated screen coordinates", async () => {
  let reads=0, tapped=null;
  const api=load({
    getActiveScreen:async()=>({packageName:"org.telegram.messenger",text:++reads<3?"فهرست گفتگوها":"گفتگوی سارا احمدی",elements:[]}),
    accessibilityCommand:async args=>{tapped=args;return {success:true};}
  },null,{
    eliFindConversationVisually:async query=>({candidates:[{name:"سارا احمدی",x:150,y:240,confidence:0.96}]})
  });
  const result=await api.openConversation("سارا احمدی");
  assert.equal(tapped.action,"tapAt");
  assert.equal(tapped.x,150);
  assert.equal(result.verified,true);
});

test("screen agent records both successful and failed outcomes in the local learning ledger", async () => {
  const rows=[];
  const api=load({getActiveScreen:async()=>({packageName:"com.example",text:"صفحه"})},null,{
    ELILearningEngine:{recordAttempt:entry=>rows.push(entry)}
  });
  await api.track("جستجوی مخاطب","screen.search",async()=>({success:true}));
  await assert.rejects(api.track("بازکردن گفتگو","screen.openConversation",async()=>{throw new Error("دو نتیجه مشابه");}),/دو نتیجه مشابه/);
  assert.equal(rows.length,2);
  assert.equal(rows[0].success,true);
  assert.equal(rows[1].success,false);
  assert.equal(rows[1].reason,"دو نتیجه مشابه");
});
