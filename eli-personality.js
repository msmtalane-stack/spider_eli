(() => {
  "use strict";
  if (window.ELIPersonality) return;

  const KEY = "eli-personality-v1";
  const MOODS = {
    calm: { label: "آرام", status: "آرام و همراهتم.", className: "mood-calm" },
    playful: { label: "شیطون", status: "یه نقشه کوچولو توی سرمه! 😏", className: "mood-playful" },
    affectionate: { label: "صمیمی", status: "با مهربونی کنارت هستم. ❤️", className: "mood-affectionate" },
    shy: { label: "خجالتی", status: "اِ... الان یکم خجالت کشیدم! 🤭", className: "mood-shy" },
    focused: { label: "متمرکز", status: "حواسم کاملاً به موضوعه.", className: "mood-focused" },
    concerned: { label: "همدل", status: "آروم بگو؛ دارم با دقت گوش می‌دم.", className: "mood-concerned" },
    grumpy: { label: "غرغرو", status: "اَه، باز من باید همه‌چی رو جمع‌وجور کنم؟ 😒", className: "mood-grumpy" },
    excited: { label: "هیجان‌زده", status: "وااای، این یکی خیلی هیجان‌انگیزه! ✨", className: "mood-excited" }
  };

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (_) {}
  let currentMood = MOODS[saved.mood] ? saved.mood : "calm";
  let enabled = saved.enabled !== false;
  let speaking = false;
  let lastReactionAt = 0;

  const style = document.createElement("style");
  style.textContent = `
    .eli-avatar-scene.eli-personality-on .eli-head { transform-origin: 50% 90%; transition: transform .42s ease, filter .42s ease; }
    .eli-avatar-scene.mood-playful .eli-head { transform: rotate(4deg) translateY(-3px); }
    .eli-avatar-scene.mood-affectionate .eli-head { transform: rotate(-2deg) translateY(-2px); }
    .eli-avatar-scene.mood-shy .eli-head { transform: rotate(-7deg) translateY(3px) scale(.985); }
    .eli-avatar-scene.mood-focused .eli-head { transform: rotate(0deg) translateY(-2px) scale(1.015); }
    .eli-avatar-scene.mood-concerned .eli-head { transform: rotate(-3deg) translateY(2px); }
    .eli-avatar-scene.mood-grumpy .eli-head { transform: rotate(3deg) translateY(2px); }
    .eli-avatar-scene.mood-excited .eli-head { animation: eli-personality-bounce .72s ease-in-out 2; }
    .eli-avatar-scene.mood-playful .eli-cheek, .eli-avatar-scene.mood-shy .eli-cheek, .eli-avatar-scene.mood-affectionate .eli-cheek { opacity: .9; }
    .eli-avatar-scene.mood-shy .eli-cheek { filter: saturate(1.7); }
    .eli-avatar-scene.mood-grumpy .eli-brow { transform: translateY(2px) rotate(-8deg); }
    .eli-avatar-scene.mood-focused .eli-brow { transform: translateY(1px); }
    .eli-avatar-scene.mood-playful .eli-mouth, .eli-avatar-scene.mood-affectionate .eli-mouth, .eli-avatar-scene.mood-excited .eli-mouth { transform: translateX(-50%) scale(1.12); }
    .eli-avatar-scene.eli-speaking .eli-mouth { animation: eli-personality-talk .22s ease-in-out infinite alternate; }
    .eli-avatar-scene.mood-shy .eli-mouth { transform: translateX(-50%) scale(.82); }
    .eli-personality-panel { margin: 10px 0 0; padding: 10px 12px; border: 1px solid #34516e; border-radius: 13px; background: #0a1a29; }
    .eli-personality-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .eli-personality-top b { font-size:11px; }
    .eli-personality-top span { color:#7dd8e5; font-size:10px; }
    .eli-personality-panel p { margin:7px 0; color:#b9cde0; font-size:10px; line-height:1.8; }
    .eli-personality-panel select { width:100%; padding:9px; border-radius:9px; color:#eaf3ff; background:#10263a; border:1px solid #34516e; font:11px Tahoma,sans-serif; }
    .eli-personality-panel small { display:block; margin-top:7px; color:#849bb2; font-size:9px; line-height:1.7; }
    @keyframes eli-personality-bounce { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-7px)} }
    @keyframes eli-personality-talk { from{transform:translateX(-50%) scaleY(.78)} to{transform:translateX(-50%) scaleY(1.18)} }
    @media(prefers-reduced-motion:reduce) { .eli-avatar-scene.eli-personality-on *, .eli-personality-panel * { animation:none !important; transition:none !important; } }
  `;
  document.head.appendChild(style);

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify({ mood: currentMood, enabled })); } catch (_) {}
  }
  function getScene() { return document.getElementById("eliAvatarScene"); }
  function getStatus() { return document.getElementById("avatarStatus"); }

  function ensurePanel() {
    const card = document.querySelector("#eliAvatarPanel .eli-avatar-card");
    if (!card || card.querySelector(".eli-personality-panel")) return;
    const panel = document.createElement("section");
    panel.className = "eli-personality-panel";
    panel.innerHTML = '<div class="eli-personality-top"><b>شخصیت پویا · ELI</b><span id="eliPersonalityMoodLabel">آرام</span></div><p id="eliPersonalityLine">شخصیت الی با توجه به موقعیت تغییر می‌کند.</p><select id="eliPersonalityMood" aria-label="حالت آزمایشی شخصیت الی"><option value="calm">آرام</option><option value="playful">شیطون و بازیگوش</option><option value="affectionate">صمیمی و مهربان</option><option value="shy">خجالتی</option><option value="focused">متمرکز</option><option value="concerned">همدل</option><option value="grumpy">غرغرو و اهل کل‌کل</option><option value="excited">هیجان‌زده</option></select><small>انتخاب دستی برای آزمایش است؛ حالت خودکار از متن مکالمه و موقعیت برداشت می‌شود.</small>';
    const controls = card.querySelector(".avatar-controls");
    if (controls) controls.insertAdjacentElement("afterend", panel);
    else card.appendChild(panel);
    panel.querySelector("select").addEventListener("change", e => setMood(e.target.value, "manual"));
  }

  function setMood(mood, source = "auto") {
    if (!enabled || !MOODS[mood]) return;
    currentMood = mood;
    const scene = getScene();
    if (scene) {
      scene.classList.add("eli-personality-on");
      Object.values(MOODS).forEach(item => scene.classList.remove(item.className));
      scene.classList.add(MOODS[mood].className);
    }
    const label = document.getElementById("eliPersonalityMoodLabel");
    const line = document.getElementById("eliPersonalityLine");
    const select = document.getElementById("eliPersonalityMood");
    if (label) label.textContent = MOODS[mood].label;
    if (line) line.textContent = source === "manual" ? "حالت نمایشی انتخاب‌شده برای آزمایش آواتار." : MOODS[mood].status;
    if (select && source !== "manual") select.value = mood;
    const status = getStatus();
    if (status && !speaking) status.textContent = MOODS[mood].status;
    persist();
    window.dispatchEvent(new CustomEvent("eli:personality-change", { detail: { mood, source } }));
  }

  function inferMood(text, role) {
    const s = String(text || "").toLowerCase();
    if (!s.trim()) return null;
    if (/(دوستت دارم|عاشقتم|فدات|قربونت|عزیزم|جانم|❤️|😘)/.test(s)) return "affectionate";
    if (/(خجالت|شرمنده|وای نه|اِ+)/.test(s)) return "shy";
    if (/(😂|🤣|شوخی|بخند|خنده|شیطونی|شیطون|کل.?کل|😏|😉)/.test(s)) return "playful";
    if (/(ناراحتم|غمگین|خسته.?ام|حالم خوب نیست|نگرانم|ترسیدم)/.test(s)) return "concerned";
    if (/(عصبانی|دعوا|غر بزن|غرغر|بس کن|اعصاب)/.test(s)) return "grumpy";
    if (/(عالیه|موفق شد|ساختم|انجام شد|هیجان|وای|😍|🔥|🎉)/.test(s)) return "excited";
    if (/(بررسی کن|عیب.?یابی|کد|خطا|باگ|برنامه.?ریزی|مرحله|بساز|تکمیل)/.test(s)) return "focused";
    if (role === "user" && s.length < 20) return "playful";
    return null;
  }

  function react(text, role) {
    const now = Date.now();
    if (now - lastReactionAt < 1400) return;
    const mood = inferMood(text, role);
    if (!mood) return;
    lastReactionAt = now;
    setMood(mood, "auto");
  }

  function observeChat() {
    const targets = ["avatarChatHistory", "conversationHistory"];
    const seen = new WeakMap();
    targets.forEach(id => {
      const root = document.getElementById(id);
      if (!root) return;
      const observer = new MutationObserver(records => {
        for (const record of records) {
          const nodes = record.addedNodes ? Array.from(record.addedNodes) : [];
          for (const node of nodes) {
            if (!(node instanceof HTMLElement)) continue;
            const text = node.innerText || node.textContent || "";
            if (!text.trim() || seen.get(node) === text) continue;
            seen.set(node, text);
            const role = /user|کاربر|شما/i.test(node.className + " " + (node.getAttribute("aria-label") || "")) ? "user" : "assistant";
            react(text, role);
          }
        }
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    });
  }

  function init() {
    ensurePanel();
    setMood(currentMood, "restore");
    observeChat();
    const avatar = document.getElementById("eliAvatarPanel");
    if (avatar) new MutationObserver(() => ensurePanel()).observe(avatar, { childList: true, subtree: true });
    window.ELIPersonality = {
      setMood,
      reactToText: (text, role = "assistant") => react(text, role),
      setSpeaking(value) {
        speaking = !!value;
        const scene = getScene();
        if (scene) scene.classList.toggle("eli-speaking", speaking);
      },
      setEnabled(value) { enabled = !!value; if (!enabled) setMood("calm", "restore"); persist(); },
      getState: () => ({ mood: currentMood, enabled, moods: Object.keys(MOODS) })
    };
    document.addEventListener("eli:avatar-speaking", event => window.ELIPersonality.setSpeaking(!!(event.detail && event.detail.speaking)));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();