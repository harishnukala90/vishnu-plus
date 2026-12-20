import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCapturedResponses, loadCapturedResponses, loadPreferences, savePreferences
} from "../modules/storage.js";

test("captured response storage lists only portal records and clears only those records", async () => {
  const data = {
    attendancePreferences: { theme: "dark", target: 80 },
    "capturedPortal:/api/college/info": {
      path: "/api/college/info",
      source: "observed",
      capturedAt: "2026-12-19T10:00:00.000Z",
      data: { college: "Example" }
    },
    "capturedPortal:/api/college/student/me/identity": {
      path: "/api/college/student/me/identity",
      source: "refresh",
      capturedAt: "2026-12-19T10:01:00.000Z",
      data: { student: { name: "Student" } }
    },
    "capturedPortal:/api/auth/session-check": {
      path: "/api/auth/session-check",
      capturedAt: "2026-12-19T10:02:00.000Z",
      data: { loggedIn: true }
    }
  };
  const originalChrome = globalThis.chrome;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: {
        local: {
          async get() { return { ...data }; },
          async remove(keys) { keys.forEach((key) => delete data[key]); }
        }
      }
    }
  });

  try {
    const records = await loadCapturedResponses();
    assert.deepEqual(records.map((record) => record.path), [
      "/api/college/student/me/identity",
      "/api/college/info"
    ]);
    await clearCapturedResponses();
    assert.deepEqual(Object.keys(data), ["attendancePreferences"]);
  } finally {
    if (originalChrome === undefined) delete globalThis.chrome;
    else Object.defineProperty(globalThis, "chrome", { configurable: true, value: originalChrome });
  }
});

test("reduce-effects preference is restored and persisted with appearance settings", async () => {
  const data = { attendancePreferences: { theme: "dark", target: 85, reduceEffects: true } };
  const originalChrome = globalThis.chrome;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: {
        local: {
          async get(key) { return { [key]: data[key] }; },
          async set(values) { Object.assign(data, values); }
        }
      }
    }
  });
  try {
    assert.deepEqual(await loadPreferences(), { theme: "dark", target: 85, reduceEffects: true, demoMode: false, subjectColors: {} });
    await savePreferences({ theme: "light", target: 80, reduceEffects: true, demoMode: false, subjectColors: {} });
    assert.deepEqual(data.attendancePreferences, { theme: "light", target: 80, reduceEffects: true, demoMode: false, subjectColors: {} });
  } finally {
    if (originalChrome === undefined) delete globalThis.chrome;
    else Object.defineProperty(globalThis, "chrome", { configurable: true, value: originalChrome });
  }
});
