/* ELI Capability Registry
 * Shared capability contract for the mobile app and future mask adapters.
 * This registry does not grant Android permissions or perform device actions itself.
 */
(function (root) {
  "use strict";
  if (root.ELICapabilities) return;

  const VALID_STATES = new Set([
    "unavailable", "permission_required", "ready", "running", "paused", "error"
  ]);
  const entries = new Map();
  const listeners = new Set();

  function emit(entry) {
    const snapshot = Object.freeze({
      id: entry.id,
      state: entry.state,
      transport: entry.transport,
      available: entry.available,
      updatedAt: entry.updatedAt,
      error: entry.error || null
    });
    listeners.forEach(function (listener) {
      try { listener(snapshot); } catch (_) {}
    });
  }

  function register(id, adapter, options) {
    if (typeof id !== "string" || !id.trim()) throw new TypeError("شناسه قابلیت معتبر نیست.");
    if (!adapter || (typeof adapter !== "object" && typeof adapter !== "function")) {
      throw new TypeError("واسط قابلیت معتبر نیست.");
    }
    const config = options || {};
    const previous = entries.get(id);
    if (previous && previous.adapter === adapter) return adapter;

    const entry = {
      id: id,
      adapter: adapter,
      transport: String(config.transport || "unknown"),
      available: config.available !== false,
      state: VALID_STATES.has(config.state) ? config.state : (config.available === false ? "unavailable" : "ready"),
      updatedAt: Date.now(),
      error: null
    };
    entries.set(id, entry);
    emit(entry);
    return adapter;
  }

  function unregister(id, adapter) {
    const entry = entries.get(id);
    if (!entry || (adapter && entry.adapter !== adapter)) return false;
    entries.delete(id);
    emit({ id: id, state: "unavailable", transport: entry.transport, available: false, updatedAt: Date.now(), error: null });
    return true;
  }

  function get(id) {
    const entry = entries.get(id);
    return entry && entry.available ? entry.adapter : null;
  }

  function setState(id, state, details) {
    const entry = entries.get(id);
    if (!entry) return false;
    if (!VALID_STATES.has(state)) throw new TypeError("وضعیت قابلیت ناشناخته است.");
    entry.state = state;
    entry.updatedAt = Date.now();
    entry.error = details && details.error ? String(details.error) : null;
    if (state === "unavailable") entry.available = false;
    else if (details && details.available === true) entry.available = true;
    emit(entry);
    return true;
  }

  async function invoke(id, method, args) {
    const entry = entries.get(id);
    if (!entry || !entry.available) throw new Error("این قابلیت در حال حاضر در دسترس نیست: " + id);
    if (typeof method !== "string" || typeof entry.adapter[method] !== "function") {
      throw new Error("عملیات در این واسط پشتیبانی نمی‌شود: " + method);
    }
    const starts = new Set(["start", "startAnalysis", "startTracking", "startCamera"]);
    const stops = new Set(["stop", "stopAnalysis", "stopTracking", "stopCamera"]);
    const transient = method === "runStage";
    try {
      if (starts.has(method) || transient) setState(id, "running");
      const result = await entry.adapter[method](args || {});
      if (stops.has(method) || transient) setState(id, "ready");
      return result;
    } catch (error) {
      setState(id, "error", { error: error && error.message ? error.message : "خطای نامشخص" });
      throw error;
    }
  }

  function status(id) {
    const entry = entries.get(id);
    if (!entry) return Object.freeze({ id: id, state: "unavailable", transport: null, available: false, updatedAt: 0, error: null });
    return Object.freeze({
      id: entry.id, state: entry.state, transport: entry.transport,
      available: entry.available, updatedAt: entry.updatedAt, error: entry.error
    });
  }

  function all() {
    return Array.from(entries.keys()).map(status);
  }

  function subscribe(listener) {
    if (typeof listener !== "function") throw new TypeError("شنونده باید تابع باشد.");
    listeners.add(listener);
    return function () { listeners.delete(listener); };
  }

  root.ELICapabilities = Object.freeze({
    register: register,
    unregister: unregister,
    get: get,
    invoke: invoke,
    setState: setState,
    status: status,
    all: all,
    subscribe: subscribe
  });
})(window);
