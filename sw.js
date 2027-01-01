const CACHE = "eli-integrated-assistant-20270102-visual-learning-v6";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css?v=20261230-owner-voice-v3",
  "./eli-echo-geometry.js?v=20261227-parametric-v2",
  "./eli-echo-spatial.js?v=20261227-spatial-gate-v1",
  "./rock3d.js?v=20261229-rock-shell-v2",
  "./eli3d.js?v=20261230-fallback-fix-v4",
  "./eli-capabilities.js?v=20261226-module-state-v2",
  "./eli-device-brain.js?v=20270102-visual-learning-v6",
  "./eli-evolution.js?v=20261231-evolution-v1",
  "./eli-learning.js?v=20270102-correction-learning-v2",
  "./eli-situation-engine.js?v=20261231-situation-v1",
  "./eli-intelligence.js?v=20261231-adaptive-learning-v1",
  "./eli-network.js?v=20261230-quota-state-v2",
  "./eli-task-memory.js?v=20261226-task-memory-v2",
  "./eli-learning-engine.js?v=20261231-learning-v2",
  "./eli-environment-map.js?v=20261226-environment-map-v1",
  "./eli-guardian.js?v=20261227-guardian-lifecycle-v2",
  "./eli-execution.js?v=20261226-execution-v1",
  "./eli-mission-orchestrator.js?v=20261227-mission-memory-sync-v3",
  "./eli-mission-planner.js?v=20261230-intelligence-bridge-v2",
  "./eli-screen-agent.js?v=20270102-visual-learning-v6",
  "./eli-echo-calibration.js?v=20261227-echo-audit-v4",
  "./eli-command-normalizer.js?v=20261227-persian-commands-v2",
  "./eli-gps-navigation.js?v=20261227-gps-v1",
  "./app.js?v=20270102-visual-learning-v6",
  "./manifest.webmanifest",
  "./icon.svg",
  "./eli_hologram_talking.gif"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("eli-") && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (_) {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === "navigate") {
        const shell = await caches.match("./index.html");
        if (shell) return shell;
      }
      return new Response("این بخش در حالت آفلاین در حافظه موجود نیست.", {
        status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
  })());
});
