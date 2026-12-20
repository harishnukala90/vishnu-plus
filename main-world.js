(() => {
  "use strict";

  const previous = globalThis.__campuslyPortalObserverInstalled;
  if (previous && typeof previous.stop === "function") previous.stop();

  const MESSAGE_SOURCE = "campusly-portal-capture";
  const MAX_CAPTURE_BYTES = 1_000_000;
  const sensitiveKey = /password|passphrase|passwd|\bpwd\b|token|secret|authorization|cookie|credential|api.?key|csrf|xsrf/i;
  const sensitiveUrl = /password|passphrase|passwd|pwd|token|secret|authorization|cookie|credential/i;
  const authorizationPair = /\bauthorization\s*[:=]\s*(?:bearer\s+)?[^\s,;"']+/gi;
  const bearerValue = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
  const jwtValue = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
  const opaqueToken = /^[A-Za-z0-9._~+/-]{48,}={0,2}$/;
  const credentialPair = /\b(?:password|passphrase|passwd|pwd|access[_-]?token|refresh[_-]?token|api[_-]?key)\s*[:=]\s*[^&,\s"']+/gi;
  const xhrSubscriptions = new Set();
  const bridgeId = `${Date.now()}-${Math.random()}`;
  let stopped = false;

  function sanitize(value, depth) {
    if (depth > 40) return "[MAX_DEPTH]";
    if (typeof value === "string") {
      if (opaqueToken.test(value)) return "[REDACTED_TOKEN]";
      return value
        .replace(authorizationPair, "[REDACTED_CREDENTIAL]")
        .replace(bearerValue, "Bearer [REDACTED]")
        .replace(jwtValue, "[REDACTED_TOKEN]")
        .replace(credentialPair, "[REDACTED_CREDENTIAL]");
    }
    if (value === null || typeof value === "boolean" || typeof value === "number") return value;
    if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
    if (typeof value !== "object") return undefined;

    const result = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      if (sensitiveKey.test(key) || key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const safeValue = sanitize(nestedValue, depth + 1);
      if (safeValue !== undefined) result[key] = safeValue;
    }
    return result;
  }

  function eligible(rawUrl, method) {
    if (String(method || "GET").toUpperCase() !== "GET"
      || (typeof rawUrl !== "string" && !(rawUrl instanceof URL))) return null;
    const urlText = String(rawUrl);
    if (sensitiveUrl.test(urlText)) return null;
    try {
      const url = new URL(urlText, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/api/college/")) return null;
      if (sensitiveUrl.test(url.pathname) || url.pathname.length > 512) return null;
      return url.pathname;
    } catch {
      return null;
    }
  }

  function publish(path, payload) {
    if (stopped) return;
    try {
      const data = sanitize(payload, 0);
      if (data === undefined) return;
      const serialized = JSON.stringify(data);
      if (new TextEncoder().encode(serialized).byteLength > MAX_CAPTURE_BYTES) return;
      window.postMessage({ source: MESSAGE_SOURCE, version: 1, path, data }, location.origin);
    } catch {
      // Observation must never interfere with the portal.
    }
  }

  async function readJsonResponse(response) {
    const type = response.headers.get("content-type") || "";
    if (!/application\/(?:[\w.-]+\+)?json/i.test(type)) return null;
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_CAPTURE_BYTES) return null;
    const clone = response.clone();
    if (!clone.body || typeof clone.body.getReader !== "function") {
      const text = await clone.text();
      if (new TextEncoder().encode(text).byteLength > MAX_CAPTURE_BYTES) return null;
      return JSON.parse(text);
    }
    const reader = clone.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_CAPTURE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  const originalFetch = window.fetch;
  let wrappedFetch;
  if (typeof originalFetch === "function") {
    wrappedFetch = function (input, init) {
      const requestUrl = typeof input === "string" || input instanceof URL ? input : input && input.url;
      const requestMethod = (init && init.method) || (input && input.method) || "GET";
      const path = eligible(requestUrl, requestMethod);
      const promise = Reflect.apply(originalFetch, this, arguments);
      if (!path) return promise;
      return promise.then((response) => {
        if (!stopped && response.ok) {
          void readJsonResponse(response).then((data) => {
            if (data !== null) publish(path, data);
          }).catch(() => {});
        }
        return response;
      });
    };
    window.fetch = wrappedFetch;
  }

  const xhrMetadata = new WeakMap();
  const xhrPrototype = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  let originalOpen;
  let originalSend;
  let wrappedOpen;
  let wrappedSend;
  if (xhrPrototype) {
    originalOpen = xhrPrototype.open;
    originalSend = xhrPrototype.send;
    wrappedOpen = function (method, url) {
      const path = eligible(String(url), method);
      xhrMetadata.set(this, path);
      return Reflect.apply(originalOpen, this, arguments);
    };
    wrappedSend = function () {
      const path = xhrMetadata.get(this);
      if (path) {
        const xhr = this;
        const subscription = { xhr, listener: null };
        subscription.listener = function () {
          xhrSubscriptions.delete(subscription);
          if (stopped) return;
          if (this.status < 200 || this.status >= 300) return;
          const type = this.getResponseHeader("content-type") || "";
          if (!/application\/(?:[\w.-]+\+)?json/i.test(type)) return;
          try {
            let payload;
            if (this.responseType === "json") {
              payload = this.response;
            } else if (this.responseType === "" || this.responseType === "text") {
              if (this.responseText.length > MAX_CAPTURE_BYTES) return;
              payload = JSON.parse(this.responseText);
            } else {
              return;
            }
            publish(path, payload);
          } catch {
            return;
          }
        };
        xhrSubscriptions.add(subscription);
        this.addEventListener("load", subscription.listener, { once: true });
      }
      return Reflect.apply(originalSend, this, arguments);
    };
    xhrPrototype.open = wrappedOpen;
    xhrPrototype.send = wrappedSend;
  }

  function stopObserver() {
    if (stopped) return;
    stopped = true;
    if (wrappedFetch && window.fetch === wrappedFetch) window.fetch = originalFetch;
    if (xhrPrototype && xhrPrototype.open === wrappedOpen) xhrPrototype.open = originalOpen;
    if (xhrPrototype && xhrPrototype.send === wrappedSend) xhrPrototype.send = originalSend;
    xhrSubscriptions.forEach(({ xhr, listener }) => {
      xhr.removeEventListener?.("load", listener);
    });
    xhrSubscriptions.clear();
    window.removeEventListener?.("message", handleStopMessage);
    if (globalThis.__campuslyPortalObserverInstalled === bridge) {
      delete globalThis.__campuslyPortalObserverInstalled;
    }
  }

  function handleStopMessage(event) {
    const message = event.data;
    if (event.source === window
      && event.origin === location.origin
      && message
      && message.source === MESSAGE_SOURCE
      && message.version === 1) {
      if (message.command === "request-observer-id") {
        window.postMessage({
          source: MESSAGE_SOURCE,
          version: 1,
          command: "observer-ready",
          bridgeId
        }, location.origin);
      } else if (message.command === "stop-observer" && message.bridgeId === bridgeId) {
        stopObserver();
      }
    }
  }

  const bridge = { stop: stopObserver };
  globalThis.__campuslyPortalObserverInstalled = bridge;
  window.addEventListener?.("message", handleStopMessage);
})();
