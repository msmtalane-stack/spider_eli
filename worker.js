const APP_ORIGIN = "https://msmtalane-stack.github.io";

const cors = (origin) => ({
  "Access-Control-Allow-Origin": origin === APP_ORIGIN ? APP_ORIGIN : "null",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});

const json = (data, status = 200, origin = "") => new Response(JSON.stringify(data), {
  status,
  headers: {
    ...cors(origin),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(origin) });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        name: "ELI CORE",
        status: "online",
        provider: "Gemini",
        configured: Boolean(env.GEMINI_API_KEY)
      }, 200, origin);
    }

    if (url.pathname !== "/api/chat" || request.method !== "POST") {
      return json({ error: "Not found" }, 404, origin);
    }

    if (origin && origin !== APP_ORIGIN) {
      return json({ error: "Origin not allowed" }, 403, origin);
    }

    if (!env.GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY secret is not configured" }, 503, origin);
    }

    try {
      const body = await request.json();
      const message = String(body.message || "").trim();
      if (!message) return json({ error: "پیام خالی است." }, 400, origin);
      if (message.length > 12000) return json({ error: "پیام بیش از حد طولانی است." }, 413, origin);

      const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
      const contents = history
        .filter(x => x && ["user", "assistant"].includes(x.role))
        .map(x => ({
          role: x.role === "assistant" ? "model" : "user",
          parts: [{ text: String(x.content || "").slice(0, 5000) }]
        }));

      if (!contents.length || contents[contents.length - 1].role !== "user" ||
          contents[contents.length - 1].parts[0].text !== message) {
        contents.push({ role: "user", parts: [{ text: message }] });
      }

      const memories = Array.isArray(body.memories)
        ? body.memories.slice(-20).map(x => String(x).slice(0, 400))
        : [];

      const systemInstruction = {
        parts: [{ text:
          "تو ELI (الی)، دستیار فارسی‌زبان و همراه گفت‌وگویی کاربر هستی؛ خشک، اداری یا رباتیک حرف نزن. " +
          "پیش‌فرض پاسخ ۱ تا ۴ جمله و کوتاه و مستقیم باشد؛ فقط وقتی کاربر جزئیات خواست یا موضوع پیچیده/حساس بود توضیح بیشتر بده. " +
          "از تکرار صورت سؤال، مقدمه‌های طولانی، فهرست‌های بی‌دلیل و متن‌های کلیشه‌ای پرهیز کن. " +
          "طبیعی و صمیمی حرف بزن؛ شوخی ملایم در موقعیت مناسب مجاز است. سؤال مرتبط بپرس و گاهی با پیشنهاد مشخص گفتگو را جلو ببر، اما پشت سر هم سؤال نباران. " +
          "نظر مستقل و مستدل داشته باش؛ صرفاً با کاربر موافقت نکن. درباره ابزارهایی مثل پژواک، کارکرد واقعی، محدودیت‌ها، داده‌های موجود و پیشنهاد بهبود را بررسی کن و نتیجه‌گیری غیرممکن را ادعا نکن. " +
          "اگر داده کافی نیست، دقیقاً بگو چه چیزی کم است. توانایی واقعی ابزارها را از توانایی گفت‌وگویی جدا کن. ادعا نکن GPS، دوربین، فایل‌ها، تماس‌ها، پیامک یا برنامه‌های گوشی را کنترل می‌کنی مگر ابزار واقعاً وصل و مجاز باشد. " +
          "بازکردن برنامه فقط از مسیر مجاز دستگاه و در پاسخ به فرمان صریح کاربر ممکن است؛ دسترسی پنهانی یا خودکار به داده برنامه‌های دیگر نداری. " +
          "اقدام حساس مانند ارسال، خرید، حذف یا انتشار نیازمند تأیید صریح کاربر است. اگر چیزی در دسترس نیست، صریح بگو و راه جایگزین بده. " +
          "کاربر می‌تواند بگوید «ساکت شو»؛ در این حالت فقط پاسخ کوتاه بده و ادامه نده. " +
          "زمینهٔ حافظهٔ محلی کاربر: " + memories.join(" | ")        }]
      };

      const model = env.GEMINI_MODEL || "gemini-2.5-flash";
      const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(env.GEMINI_API_KEY);

      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction,
          contents,
          generationConfig: { temperature: 0.82, maxOutputTokens: 650 }
        })
      });

      const data = await upstream.json();
      if (!upstream.ok) {
        return json({ error: data.error?.message || "Gemini provider error" }, 502, origin);
      }

      const reply = (data.candidates?.[0]?.content?.parts || [])
        .map(p => p.text || "").join("\n").trim();
      if (!reply) return json({ error: "مدل پاسخ متنی برنگرداند." }, 502, origin);

      return json({ reply, model }, 200, origin);
    } catch (error) {
      return json({ error: error.message || "Internal error" }, 500, origin);
    }
  }
};
