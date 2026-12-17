ELI CORE deployment note
========================
The Cloudflare Worker named `eli-core` was updated directly in the connected Cloudflare account on 2026-12-13.

New endpoint:
  POST /api/vision
  JSON body: { message, image: { mimeType: "image/jpeg", data: "BASE64_WITHOUT_DATA_URL_PREFIX" }, history, memories }

Existing endpoint retained:
  POST /api/chat

Health endpoint now reports `vision: true`.
The existing GEMINI_API_KEY secret was preserved using Cloudflare's keep_bindings upload option. GEMINI_MODEL remains gemini-3.5-flash-lite.

Do not put the Gemini key in this repository or frontend files.
