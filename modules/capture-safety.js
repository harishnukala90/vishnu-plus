(() => {
  "use strict";

  const MAX_CAPTURE_BYTES = 1_000_000;
  const sensitiveKey = /password|passphrase|passwd|\bpwd\b|token|secret|authorization|cookie|credential|api.?key|csrf|xsrf/i;
  const sensitiveUrl = /password|passphrase|passwd|pwd|token|secret|authorization|cookie|credential/i;
  const authorizationPair = /\bauthorization\s*[:=]\s*(?:bearer\s+)?[^\s,;"']+/gi;
  const bearerValue = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
  const jwtValue = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
  const opaqueToken = /^[A-Za-z0-9._~+/-]{48,}={0,2}$/;
  const credentialPair = /\b(?:password|passphrase|passwd|pwd|access[_-]?token|refresh[_-]?token|api[_-]?key)\s*[:=]\s*[^&,\s"']+/gi;

  function isAllowedPath(path) {
    return typeof path === "string"
      && path.length <= 512
      && path.startsWith("/api/college/")
      && !sensitiveUrl.test(path);
  }

  function sanitizeString(value) {
    if (opaqueToken.test(value)) return "[REDACTED_TOKEN]";
    return value
      .replace(authorizationPair, "[REDACTED_CREDENTIAL]")
      .replace(bearerValue, "Bearer [REDACTED]")
      .replace(jwtValue, "[REDACTED_TOKEN]")
      .replace(credentialPair, "[REDACTED_CREDENTIAL]");
  }

  function sanitizeValue(value, depth = 0) {
    if (depth > 40) return "[MAX_DEPTH]";
    if (typeof value === "string") return sanitizeString(value);
    if (value === null || typeof value === "boolean" || typeof value === "number") return value;
    if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, depth + 1));
    if (typeof value !== "object") return undefined;

    const result = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      if (sensitiveKey.test(key) || key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const safeValue = sanitizeValue(nestedValue, depth + 1);
      if (safeValue !== undefined) result[key] = safeValue;
    }
    return result;
  }

  function sanitizeJson(value) {
    const sanitized = sanitizeValue(value);
    if (sanitized === undefined) throw new TypeError("Unsupported captured JSON value.");
    const serialized = JSON.stringify(sanitized);
    if (new TextEncoder().encode(serialized).byteLength > MAX_CAPTURE_BYTES) {
      throw new RangeError("Captured response exceeds the local size limit.");
    }
    return sanitized;
  }

  globalThis.CampuslyCaptureSafety = Object.freeze({
    MAX_CAPTURE_BYTES,
    isAllowedPath,
    sanitizeJson
  });
})();
