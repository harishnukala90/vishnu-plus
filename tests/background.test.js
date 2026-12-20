import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../background.js", import.meta.url), "utf8");

test("install and update inject portal scripts into open student tabs", async () => {
  const installedListeners = [];
  const clickedListeners = [];
  const queries = [];
  const injections = [];
  const chromeApi = {
    runtime: {
      onInstalled: { addListener(listener) { installedListeners.push(listener); } },
      onMessage: { addListener() {} }
    },
    action: {
      onClicked: { addListener(listener) { clickedListeners.push(listener); } }
    },
    storage: {
      local: {
        async get() {
          return {
            attendancePreferences: { theme: "light", target: 75 },
            attendanceTimetable: []
          };
        },
        async set() {}
      }
    },
    tabs: {
      async query(query) {
        queries.push(query);
        return [{ id: 21 }, { id: 22 }];
      }
    },
    scripting: {
      async executeScript(details) { injections.push(details); }
    }
  };
  runInNewContext(script, { chrome: chromeApi, Promise, console });

  installedListeners[0]();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(queries.length, 1);
  assert.equal(queries[0].url, "https://www.vishnupeople.in/student*");
  assert.equal(injections.length, 4);
  for (const tabId of [21, 22]) {
    const tabInjections = injections.filter(({ target }) => target.tabId === tabId);
    assert.deepEqual(JSON.parse(JSON.stringify(tabInjections.map(({ files }) => files))), [
      ["main-world.js"],
      ["modules/capture-safety.js", "modules/portal-adapter.js", "content.js"]
    ]);
    assert.equal(tabInjections[0].world, "MAIN");
    assert.equal(tabInjections[1].world, undefined);
  }
  assert.equal(clickedListeners.length, 1);
});

test("toolbar click focuses the student tab and requests Vishnu+ view", async () => {
  const clickedListeners = [];
  const storageWrites = [];
  const tabUpdates = [];
  const windowUpdates = [];
  const messages = [];
  const chromeApi = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener() {} }
    },
    action: {
      onClicked: { addListener(listener) { clickedListeners.push(listener); } }
    },
    storage: { local: { async set(values) { storageWrites.push(values); } } },
    tabs: {
      async query() { return [{ id: 21, windowId: 5 }]; },
      async update(...args) { tabUpdates.push(args); },
      async sendMessage(...args) { messages.push(args); }
    },
    windows: { async update(...args) { windowUpdates.push(args); } },
    scripting: { async executeScript() {} }
  };
  runInNewContext(script, { chrome: chromeApi, Promise, console });

  clickedListeners[0]();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(JSON.parse(JSON.stringify(storageWrites)), [{ portalOverlayEnabled: true }]);
  assert.deepEqual(JSON.parse(JSON.stringify(tabUpdates)), [[21, { active: true }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(windowUpdates)), [[5, { focused: true }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [[21, { type: "PORTAL_SHOW_OVERLAY" }]]);
});

test("toolbar click opens the student route when no portal tab is open", async () => {
  const clickedListeners = [];
  const createdTabs = [];
  const chromeApi = {
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener() {} }
    },
    action: {
      onClicked: { addListener(listener) { clickedListeners.push(listener); } }
    },
    storage: { local: { async set() {} } },
    tabs: {
      async query() { return []; },
      async create(details) { createdTabs.push(details); }
    },
    scripting: { async executeScript() {} }
  };
  runInNewContext(script, { chrome: chromeApi, Promise, console });

  clickedListeners[0]();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(JSON.parse(JSON.stringify(createdTabs)), [
    { url: "https://www.vishnupeople.in/student", active: true }
  ]);
});
