import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import "../modules/capture-safety.js";

const script = await readFile(new URL("../content.js", import.meta.url), "utf8");
const portalOrigin = "https://www.vishnupeople.in";

async function createContentContext(pathname = "/student/attendance") {
  const stored = [];
  const requests = [];
  const pageMessageListener = {};
  let extensionMessageListener;
  const fakeWindow = {
    addEventListener(name, listener) {
      pageMessageListener[name] = listener;
    }
  };
  const fakeChrome = {
    runtime: {
      id: "campusly-test",
      onMessage: {
        addListener(listener) {
          extensionMessageListener = listener;
        }
      }
    },
    storage: {
      local: {
        async set(values) {
          stored.push(values);
        }
      }
    }
  };
  const fetch = async (...args) => {
    requests.push(args);
    return new Response(
      JSON.stringify({ student: { name: "Student", password: "private" }, accessToken: "private" }),
      { headers: { "content-type": "application/json" } }
    );
  };
  runInNewContext(script, {
    window: fakeWindow,
    chrome: fakeChrome,
    location: { origin: portalOrigin, pathname },
    CampuslyCaptureSafety: globalThis.CampuslyCaptureSafety,
    fetch,
    Response,
    TextEncoder,
    TextDecoder,
    JSON,
    Uint8Array,
    Date,
    Promise,
    URL
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { fakeWindow, stored, requests, pageMessageListener: pageMessageListener.message, extensionMessageListener };
}

function createOverlayContext(responses, storageOptions = {}) {
  const stored = [];
  const requests = [];
  const elements = [];
  const windowListeners = {};
  const observers = [];
  const clearedIntervals = [];
  const clearedTimeouts = [];
  const documentListeners = {};
  let extensionMessageListener;
  function createElement(tagName) {
    const dataset = {};
    const classList = {
      add(...names) { names.forEach((name) => { if (!this.contains(name)) this.names.push(name); }); },
      remove(...names) { this.names = this.names.filter((name) => !names.includes(name)); },
      contains(name) { return this.names.includes(name); },
      names: []
    };
    const attributes = {};
    const element = {
      tagName,
      style: { overflow: "auto" },
      children: [],
      listeners: {},
      attributes,
      get dataset() { return dataset; },
      classList,
      append(...children) {
        children.forEach((child) => { child.parentNode = this; });
        this.children.push(...children);
      },
      replaceChildren(...children) {
        this.children.forEach((child) => { child.parentNode = null; });
        this.children = [];
        this.append(...children);
      },
      remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
      },
      replaceWith(...children) {
        if (!this.parentNode) return;
        const index = this.parentNode.children.indexOf(this);
        if (index >= 0) this.parentNode.children.splice(index, 1, ...children);
      },
      addEventListener(name, listener) { this.listeners[name] = listener; },
      setAttribute(name, value) {
        this.attributes[name] = value;
        if (name.startsWith("data-")) {
          const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
          dataset[key] = String(value);
        }
        if (name === "class") this.className = String(value);
      },
      attachShadow() {
        this.shadowRoot = createElement("shadow-root");
        return this.shadowRoot;
      }
    };
    elements.push(element);
    return element;
  }
  const document = {
    documentElement: createElement("html"),
    body: createElement("body"),
    createElement,
    visibilityState: "hidden",
    addEventListener(name, listener) { documentListeners[name] = listener; },
    removeEventListener(name, listener) {
      if (documentListeners[name] === listener) delete documentListeners[name];
    }
  };
  document.documentElement.style.overflow = "scroll";
  document.portalContent = createElement("portal-content");
  document.elementFromPoint = () => document.documentElement.children
    .find((element) => element.id === "campusly-portal-overlay")
    || document.portalContent;
  const fakeWindow = {
    addEventListener(name, listener) { windowListeners[name] = listener; },
    removeEventListener(name, listener) {
      if (windowListeners[name] === listener) delete windowListeners[name];
    },
    postMessage(message) { this.postedMessages.push(message); },
    postedMessages: [],
    setInterval(callback) { this.intervalCallback = callback; return 1; },
    clearInterval(id) { clearedIntervals.push(id); },
    setTimeout(callback, delay) { this.timeoutCallback = callback; this.timeoutDelay = delay; return 2; },
    clearTimeout(id) { clearedTimeouts.push(id); }
  };
  const fakeChrome = {
    runtime: {
      id: "campusly-test",
      getURL(path) { return `chrome-extension://campusly-test/${path}`; },
      onMessage: { addListener(listener) { extensionMessageListener = listener; } }
    },
    storage: {
      local: {
        async get(key) {
          if (key === "portalOverlayEnabled" && storageOptions.preferenceError) {
            throw new Error(storageOptions.preferenceError);
          }
          return { [key]: true };
        },
        async set(values) { stored.push(values); }
      }
    }
  };
  const fetch = async (...args) => {
    requests.push(args);
    return responses.shift();
  };
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  }
  runInNewContext(script, {
    window: fakeWindow,
    document,
    chrome: fakeChrome,
    location: { origin: portalOrigin, pathname: "/student/attendance" },
    CampuslyCaptureSafety: globalThis.CampuslyCaptureSafety,
    MutationObserver: FakeMutationObserver,
    fetch,
    Response,
    TextEncoder,
    TextDecoder,
    JSON,
    Uint8Array,
    Date,
    Promise,
    URL,
    console
  });
  return {
    document, elements, fakeWindow, requests, stored, windowListeners,
    observers, clearedIntervals, clearedTimeouts, documentListeners, fakeChrome,
    get extensionMessageListener() { return extensionMessageListener; }
  };
}

test("content script stores only sanitized same-origin college API observations", async () => {
  const context = await createContentContext();
  context.pageMessageListener({
    source: context.fakeWindow,
    origin: portalOrigin,
    data: {
      source: "campusly-portal-capture",
      version: 1,
      path: "/api/college/student/me/identity",
      data: { student: { name: "Student", password: "private" }, accessToken: "private" }
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(context.stored.length, 1);
  const [key, record] = Object.entries(context.stored[0])[0];
  assert.equal(key, "capturedPortal:/api/college/student/me/identity");
  assert.deepEqual(JSON.parse(JSON.stringify(record.data)), { student: { name: "Student" } });
});

test("holiday and academic-calendar page captures are stored while the overlay is off", async () => {
  const cases = [
    ["/student/holidays", "/api/college/holidays"],
    ["/student/holidays", "/api/college/holidays/today"],
    ["/student/holidays", "/api/college/holiday-notes"],
    ["/student/holidays", "/api/college/sem-breaks"],
    ["/student/holidays", "/api/college/summer-holidays"],
    ["/student/holidays", "/api/college/holidays/upcoming"],
    ["/student/academic-calendar", "/api/college/summer-holidays"]
  ];
  for (const [page, path] of cases) {
    const context = await createContentContext(page);
    context.pageMessageListener({
      source: context.fakeWindow,
      origin: portalOrigin,
      data: { source: "campusly-portal-capture", version: 1, path, data: { notices: [] } }
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(context.stored.length, 1);
    assert.ok(Object.keys(context.stored[0]).includes(`capturedPortal:${path}`));
  }
});

test("refresh makes only the specified credentialed GET and stores its sanitized response", async () => {
  const context = await createContentContext();
  let result;
  const completed = new Promise((resolve) => { result = resolve; });
  const keepAlive = context.extensionMessageListener(
    { type: "PORTAL_REFRESH_DASHBOARD" },
    { id: "campusly-test" },
    result
  );
  assert.equal(keepAlive, true);
  const response = await completed;
  assert.equal(context.requests[0][0], `${portalOrigin}/api/college/student/me/dashboard?skip=library,midMarks,midTimetable,results`);
  assert.equal(context.requests[0][1].method, "GET");
  assert.equal(context.requests[0][1].credentials, "include");
  assert.equal(response.ok, true);
  assert.equal(context.stored.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(Object.values(context.stored[0])[0].data)), { student: { name: "Student" } });
});

test("refresh refuses to fetch outside a student page", async () => {
  const context = await createContentContext("/login");
  let result;
  const completed = new Promise((resolve) => { result = resolve; });
  context.extensionMessageListener({ type: "PORTAL_REFRESH_DASHBOARD" }, { id: "campusly-test" }, result);
  const response = await completed;
  assert.equal(response.ok, false);
  assert.equal(context.requests.length, 0);
  assert.equal(context.stored.length, 0);
});

test("authenticated student route checks the session, refreshes the dashboard, and mounts the overlay", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(context.requests.map(([url, options]) => [url, options.method, options.credentials]), [
    [`${portalOrigin}/api/auth/session-check`, "GET", "include"],
    [`${portalOrigin}/api/college/student/me/dashboard?skip=library,midMarks,midTimetable,results`, "GET", "include"]
  ]);
  const host = context.document.documentElement.children[0];
  const overlayHost = context.document.documentElement.children.find((element) => element.id === "campusly-portal-overlay");
  const toggleHost = context.document.documentElement.children.find((element) => element.id === "campusly-portal-toggle-host");
  assert.ok(overlayHost);
  assert.ok(toggleHost);
  assert.notEqual(overlayHost, toggleHost);
  assert.equal(context.document.body.style.overflow, "hidden");
  assert.equal(context.document.documentElement.style.overflow, "hidden");
  assert.ok(context.fakeWindow.timeoutDelay > 0);
  const iframe = overlayHost.shadowRoot.children.find((element) => element.tagName === "iframe");
  assert.equal(iframe.src, "chrome-extension://campusly-test/popup.html?embedded=portal");
  const toggle = toggleHost.shadowRoot.children.find((element) => element.tagName === "button");
  toggle.listeners.click();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(context.document.documentElement.children.includes(overlayHost), false);
  assert.equal(context.document.documentElement.children.includes(toggleHost), true);
  assert.equal(toggle.textContent, "Vishnu+ view");
  assert.equal(context.document.body.style.overflow, "auto");
  assert.equal(context.document.documentElement.style.overflow, "scroll");
  const topElement = context.document.elementFromPoint(400, 300);
  assert.equal(topElement, context.document.portalContent);
  let ancestor = topElement;
  while (ancestor) {
    assert.notEqual(ancestor, overlayHost);
    assert.notEqual(ancestor, toggleHost);
    ancestor = ancestor.parentNode;
  }
  assert.equal(context.stored.some((value) => value.portalOverlayEnabled === false), true);
});

test("returning to a visible portal tab respects the 15-minute dashboard refresh backoff", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "initial" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }),
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "refreshed" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  context.document.visibilityState = "visible";
  context.documentListeners.visibilitychange();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(context.requests.length, 2);
  assert.ok(context.stored.some((record) => Object.values(record).some((item) => item.source === "refresh")));
});

test("toolbar request opens Vishnu+ view and persists the enabled preference", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const completed = new Promise((resolve) => {
    context.extensionMessageListener(
      { type: "PORTAL_SHOW_OVERLAY" },
      { id: "campusly-test" },
      resolve
    );
  });
  const response = await completed;
  assert.equal(response.ok, true);
  assert.ok(context.document.documentElement.children.find((element) => element.id === "campusly-portal-overlay"));
  assert.ok(context.stored.some((value) => value.portalOverlayEnabled === true));
});

test("failed session check does not fetch dashboard data or mount the overlay", async () => {
  const context = createOverlayContext([new Response("Unauthorized", { status: 401 })]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(context.requests.length, 1);
  assert.equal(context.document.documentElement.children.length, 0);
  assert.equal(context.document.body.style.overflow, "auto");
});

test("dashboard 401 hides the overlay and restores the portal page", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response("Unauthorized", { status: 401 })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(context.document.documentElement.children.length, 0);
  assert.equal(context.document.documentElement.style.overflow, "scroll");
  assert.equal(context.document.body.style.overflow, "auto");
});

test("overlay preference read failure falls back to the default without rejecting", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ], { preferenceError: "storage temporarily unavailable" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(context.document.documentElement.children.some((element) => element.id === "campusly-portal-overlay"));
  assert.equal(context.document.body.style.overflow, "hidden");
});

test("an invalidated preference read quietly tears down the extension UI", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ], { preferenceError: "Extension context invalidated" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(context.document.documentElement.children.length, 0);
  assert.equal(context.document.documentElement.style.overflow, "scroll");
  assert.equal(context.document.body.style.overflow, "auto");
  assert.deepEqual(context.clearedIntervals, [1]);
});

test("unhandled rejection handler suppresses only extension context invalidation", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const listener = context.windowListeners.unhandledrejection;
  let genericWasPrevented = false;
  listener({ reason: new Error("Unrelated failure"), preventDefault() { genericWasPrevented = true; } });
  assert.equal(genericWasPrevented, false);
  assert.ok(context.document.documentElement.children.some((element) => element.id === "campusly-portal-overlay"));

  let invalidationWasPrevented = false;
  listener({
    reason: new Error("Extension context invalidated"),
    preventDefault() { invalidationWasPrevented = true; }
  });
  assert.equal(invalidationWasPrevented, true);
  assert.equal(context.document.documentElement.children.length, 0);
  assert.equal(context.document.documentElement.style.overflow, "scroll");
  assert.equal(context.document.body.style.overflow, "auto");
});

test("invalidated extension context tears down listeners, observers, timers, and overlay quietly", async () => {
  const context = createOverlayContext([
    new Response("{}", { status: 200 }),
    new Response(JSON.stringify({ attendance: "sample test payload" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })
  ]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const host = context.document.documentElement.children.find((element) => element.id === "campusly-portal-overlay");
  assert.ok(host);
  context.pageBridgeMessage = context.windowListeners.message;
  context.pageBridgeMessage({
    source: context.fakeWindow,
    origin: portalOrigin,
    data: { source: "campusly-portal-capture", version: 1, command: "observer-ready", bridgeId: "test-bridge" }
  });

  context.fakeChrome.runtime.id = null;
  context.fakeWindow.intervalCallback();

  assert.equal(context.document.documentElement.children.includes(host), false);
  assert.equal(context.document.body.style.overflow, "auto");
  assert.deepEqual(context.clearedIntervals, [1]);
  assert.equal(Object.keys(context.windowListeners).length, 0);
  assert.ok(context.observers.every((observer) => observer.disconnected));
  assert.ok(context.fakeWindow.postedMessages.some((message) => message.command === "stop-observer"
    && message.bridgeId === "test-bridge"));
});
