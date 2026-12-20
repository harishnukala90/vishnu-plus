import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../main-world.js", import.meta.url), "utf8");
const portalOrigin = "https://www.vishnupeople.in";

function createCaptureContext() {
  const messages = [];
  const requests = [];
  class FakeXHR {
    constructor() {
      this.listeners = [];
      this.status = 200;
      this.responseType = "";
      this.responseText = JSON.stringify({ student: { name: "Student", password: "secret" } });
    }

    open(method, url, async = true) {
      this.openArgs = [method, url, async];
    }

    send(body) {
      this.sendArgs = [body];
      this.listeners.forEach((listener) => listener.call(this));
    }

    addEventListener(name, listener) {
      if (name === "load") this.listeners.push(listener);
    }

    getResponseHeader(name) {
      return name.toLowerCase() === "content-type" ? "application/json" : null;
    }
  }
  const fakeWindow = {
    fetch(...args) {
      requests.push(args);
      return Promise.resolve(new Response(
        JSON.stringify({ student: { name: "Student", password: "secret" } }),
        { headers: { "content-type": "application/json" } }
      ));
    },
    XMLHttpRequest: FakeXHR,
    postMessage(message) {
      messages.push(message);
    }
  };
  const originalFetch = fakeWindow.fetch;
  const originalOpen = FakeXHR.prototype.open;
  const originalSend = FakeXHR.prototype.send;
  const context = {
    window: fakeWindow,
    location: { origin: portalOrigin, href: `${portalOrigin}/student` },
    URL,
    TextEncoder,
    TextDecoder,
    JSON,
    WeakMap,
    Reflect,
    Promise,
    Response
  };
  runInNewContext(script, context);
  const observer = runInNewContext("globalThis.__campuslyPortalObserverInstalled", context);
  return { fakeWindow, messages, requests, context, observer, originalFetch, originalOpen, originalSend };
}

async function waitForMessages() {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

test("fetch observer captures only same-origin GET college JSON and leaves response data usable", async () => {
  const { fakeWindow, messages, requests } = createCaptureContext();
  const response = await fakeWindow.fetch("/api/college/student/me/identity", { method: "GET" });
  assert.deepEqual(requests[0], ["/api/college/student/me/identity", { method: "GET" }]);
  assert.deepEqual(await response.json(), { student: { name: "Student", password: "secret" } });
  await waitForMessages();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].path, "/api/college/student/me/identity");
  assert.deepEqual(JSON.parse(JSON.stringify(messages[0].data)), { student: { name: "Student" } });
});

test("fetch observer ignores non-GET, external, and password URLs", async () => {
  const { fakeWindow, messages } = createCaptureContext();
  await fakeWindow.fetch("/api/college/student/me/identity", { method: "POST" });
  await fakeWindow.fetch("https://other.example/api/college/student/me/identity");
  await fakeWindow.fetch("/api/college/student/password-reset");
  await waitForMessages();
  assert.equal(messages.length, 0);
});

test("fetch observer includes all holiday data GET endpoints", async () => {
  const { fakeWindow, messages } = createCaptureContext();
  const paths = [
    "/api/college/holidays",
    "/api/college/holidays/today",
    "/api/college/holiday-notes",
    "/api/college/sem-breaks",
    "/api/college/summer-holidays"
  ];
  for (const path of paths) await fakeWindow.fetch(path);
  await waitForMessages();
  assert.deepEqual(messages.map((message) => message.path), paths);
});

test("XHR observer adds observation without changing the original request arguments", () => {
  const { fakeWindow, messages } = createCaptureContext();
  const xhr = new fakeWindow.XMLHttpRequest();
  xhr.open("GET", "/api/college/info", true);
  xhr.send(null);
  assert.deepEqual(xhr.openArgs, ["GET", "/api/college/info", true]);
  assert.deepEqual(xhr.sendArgs, [null]);
  assert.equal(xhr.responseText, JSON.stringify({ student: { name: "Student", password: "secret" } }));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].path, "/api/college/info");
  assert.deepEqual(JSON.parse(JSON.stringify(messages[0].data)), { student: { name: "Student" } });
});

test("page observer can be stopped cleanly during extension context teardown", async () => {
  const { fakeWindow, messages, observer, context, originalFetch, originalOpen, originalSend } = createCaptureContext();

  observer.stop();
  await fakeWindow.fetch("/api/college/student/me/identity", { method: "GET" });
  const xhr = new fakeWindow.XMLHttpRequest();
  xhr.open("GET", "/api/college/info", true);
  xhr.send(null);
  await waitForMessages();

  assert.equal(messages.length, 0);
  assert.equal(fakeWindow.fetch, originalFetch);
  assert.equal(fakeWindow.XMLHttpRequest.prototype.open, originalOpen);
  assert.equal(fakeWindow.XMLHttpRequest.prototype.send, originalSend);
  assert.equal(runInNewContext("globalThis.__campuslyPortalObserverInstalled", context), undefined);
});
