import test from "node:test";
import assert from "node:assert/strict";
import "../modules/capture-safety.js";

const safety = globalThis.CampuslyCaptureSafety;

test("capture path scope includes only college API paths without credential terms", () => {
  assert.equal(safety.isAllowedPath("/api/college/student/me/identity"), true);
  assert.equal(safety.isAllowedPath("/api/auth/session-check"), false);
  assert.equal(safety.isAllowedPath("/api/college/student/password-reset"), false);
  assert.equal(safety.isAllowedPath("/api/college/student/passphrase-reset"), false);
  assert.equal(safety.isAllowedPath("https://www.vishnupeople.in/api/college/info"), false);
});

test("captured JSON omits credential fields and redacts token-shaped strings", () => {
  const cleaned = safety.sanitizeJson({
    student: { name: "Student", password: "secret", passphrase: "private", accessToken: "private-token" },
    authorization: "Bearer private",
    note: "Authorization: Bearer abcdef",
    jwt: "eyJabcdefghijk.abcdefghijk.abcdefghijk",
    opaque: "a".repeat(60)
  });
  assert.deepEqual(cleaned, {
    student: { name: "Student" },
    note: "[REDACTED_CREDENTIAL]",
    jwt: "[REDACTED_TOKEN]",
    opaque: "[REDACTED_TOKEN]"
  });
});

test("oversized capture payloads are rejected before storage", () => {
  assert.throws(() => safety.sanitizeJson({ value: "x ".repeat(safety.MAX_CAPTURE_BYTES / 2) }), RangeError);
});
