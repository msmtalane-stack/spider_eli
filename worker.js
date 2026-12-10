const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: {...cors, "Content-Type":"application/json; charset=utf-8"}
});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null,{status:204,headers:cors});
    if (url.pathname === "/health" && request.method === "GET") return json({ok:true,name:"ELI CORE",status:"online"});
    if (url.pathname !== "/api/chat" || request.method !== "POST") return json({error:"Not found"},404);
    if (!env.OPENAI_API_KEY) return json({error:"OPENAI_API_KEY secret is not configured"},503);
    try {
      const body = await request.json();
      const message = String(body.message || "").trim();
      if (!message) return json({error:"پیام خالی است."},400);
      if (message.length > 12000) return json({error:"پیام بیش از حد طولانی است."},413);
      const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
      const safeHistory = history.filter(x => x && ["user","assistant"].includes(x.role))
        .map(x => ({role:x.role,content:String(x.content||"").slice(0,6000)}));
      const memories = Array.isArray(body.memories) ? body.memories.slice(-20).map(x=>String(x).slice(0,500)) : [];
      const messages = [
        {role:"system",content:"تو ELI هستی؛ یک دستیار فارسی‌زبان دقیق، چندمنظوره و صادق. درخواست را بفهم، اگر اطلاعات کافی داری مستقیم انجام بده، اگر ابزار یا مجوز لازم است شفاف بگو. هرگز ادعا نکن به GPS، فایل‌ها، دوربین، برنامه‌ها یا اینترنت دسترسی داری مگر ابزار واقعاً در اختیار تو باشد. اقدامات حساس مثل ارسال، خرید، حذف یا انتشار نیازمند تأیید صریح کاربر است. اگر آنلاین نیستی یا ابزار نداری، محدودیت را واضح بگو. حافظهٔ ارائه‌شده را فقط برای زمینه استفاده کن. حافظه: "+memories.join(" | ")}
      ];
      messages.push(...safeHistory);
      if (!safeHistory.length || safeHistory[safeHistory.length-1].role !== "user" || safeHistory[safeHistory.length-1].content !== message) messages.push({role:"user",content:message});
      const model = env.OPENAI_MODEL || "gpt-4o-mini";
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method:"POST",
        headers:{"Authorization":`Bearer ${env.OPENAI_API_KEY}`,"Content-Type":"application/json"},
        body:JSON.stringify({model,messages,temperature:0.6})
      });
      const data = await upstream.json();
      if (!upstream.ok) return json({error:data.error?.message || "Model provider error"},502);
      const reply = data.choices?.[0]?.message?.content;
      return json({reply: typeof reply === "string" ? reply : "پاسخ خالی از مدل دریافت شد."});
    } catch (e) {
      return json({error:e.message || "Internal error"},500);
    }
  }
};