# ELI CORE — Cloudflare Worker (Gemini)

- Worker: `eli-core`
- URL: `https://eli-core.msmtalane.workers.dev`
- Health check: `https://eli-core.msmtalane.workers.dev/health`
- Chat endpoint: `POST https://eli-core.msmtalane.workers.dev/api/chat`

## Cloudflare configuration

The deployed Worker already has a Secret binding named `GEMINI_API_KEY`. The secret value must remain in Cloudflare and must never be copied into GitHub or the app. Active text model variable: `GEMINI_MODEL=gemini-3.5-flash-lite`. Active speech model fallback: `GEMINI_TTS_MODEL=gemini-3.8-flash-lite-tts`.

The Worker source in this folder is aligned with the currently deployed `eli-core` Gemini Worker. Do not replace the deployed Worker unless you intentionally need to redeploy it. If redeploying, preserve the existing `GEMINI_API_KEY` Secret binding.

## API behavior

- `GET /health` reports online status and whether the Secret binding exists.
- `POST /api/chat` sends Persian conversation history to Gemini `generateContent`.
- CORS allows the GitHub Pages origin `https://msmtalane-stack.github.io`.
- The API key is read only from `env.GEMINI_API_KEY` on the server.


## ELI audit fixes — 2026-12-26

- Browser GET health checks retry once on transient network/server failures; POST requests are not automatically replayed to avoid duplicate actions.
- Foreground connection heartbeat runs every 45 seconds while the app is visible and the device is online.
- Persian browser TTS no longer falls back to an arbitrary English system voice when no Persian voice is installed.
- Worker upstream attempts are bounded to two 20-second attempts to avoid long hidden retry chains.
- Health response labels key presence as `readiness: key-presence-only`; it does not claim that Gemini itself was probed.
- Service worker caches versioned assets and only falls back to the app shell for navigation requests.
- PWA uses a bundled SVG icon. Android 11 background wake-word behavior still requires device testing and may depend on the installed speech service/network.
