# ELI CORE — Cloudflare Worker (Gemini)

- Worker: `eli-core`
- URL: `https://eli-core.msmtalane.workers.dev`
- Health check: `https://eli-core.msmtalane.workers.dev/health`
- Chat endpoint: `POST https://eli-core.msmtalane.workers.dev/api/chat`

## Cloudflare configuration

The deployed Worker already has a Secret binding named `GEMINI_API_KEY`. The secret value must remain in Cloudflare and must never be copied into GitHub or the app. Optional text variable: `GEMINI_MODEL=gemini-2.5-flash`.

The Worker source in this folder is aligned with the currently deployed `eli-core` Gemini Worker. Do not replace the deployed Worker unless you intentionally need to redeploy it. If redeploying, preserve the existing `GEMINI_API_KEY` Secret binding.

## API behavior

- `GET /health` reports online status and whether the Secret binding exists.
- `POST /api/chat` sends Persian conversation history to Gemini `generateContent`.
- CORS allows the GitHub Pages origin `https://msmtalane-stack.github.io`.
- The API key is read only from `env.GEMINI_API_KEY` on the server.
