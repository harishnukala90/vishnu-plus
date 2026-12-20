import test from "node:test";
import assert from "node:assert/strict";
import { refreshPortalTab, PORTAL_STUDENT_URL_PATTERN } from "../modules/portal-refresh.js";

test("refresh searches student tabs, injects once after a missing receiver, and retries", async () => {
  const queries = [];
  const messages = [];
  const injections = [];
  const activeTab = { id: 8, active: true };
  const chromeApi = {
    tabs: {
      async query(query) {
        queries.push(query);
        return [{ id: 7, active: false }, activeTab];
      },
      async sendMessage(tabId, message) {
        messages.push({ tabId, message });
        if (messages.length === 1) throw new Error("Receiving end does not exist");
        return { ok: true, message: "Dashboard saved." };
      }
    },
    scripting: {
      async executeScript(details) { injections.push(details); }
    }
  };

  const result = await refreshPortalTab(chromeApi);

  assert.deepEqual(queries, [{ url: PORTAL_STUDENT_URL_PATTERN }]);
  assert.equal(result.tab, activeTab);
  assert.deepEqual(result.response, { ok: true, message: "Dashboard saved." });
  assert.deepEqual(messages.map(({ tabId }) => tabId), [8, 8]);
  assert.deepEqual(injections, [{
    target: { tabId: 8 },
    files: ["modules/capture-safety.js", "modules/portal-adapter.js", "content.js"]
  }]);
});

test("refresh returns null when no student portal tab is open", async () => {
  let sendCount = 0;
  const chromeApi = {
    tabs: {
      async query(query) {
        assert.deepEqual(query, { url: PORTAL_STUDENT_URL_PATTERN });
        return [];
      },
      async sendMessage() { sendCount += 1; }
    },
    scripting: { async executeScript() { throw new Error("Should not inject."); } }
  };

  assert.equal(await refreshPortalTab(chromeApi), null);
  assert.equal(sendCount, 0);
});

test("refresh does not retry more than once after injecting", async () => {
  let sendCount = 0;
  let injectionCount = 0;
  const chromeApi = {
    tabs: {
      async query() { return [{ id: 9, active: true }]; },
      async sendMessage() {
        sendCount += 1;
        throw new Error("No response");
      }
    },
    scripting: {
      async executeScript() { injectionCount += 1; }
    }
  };

  await assert.rejects(refreshPortalTab(chromeApi), /No response/);
  assert.equal(sendCount, 2);
  assert.equal(injectionCount, 1);
});
