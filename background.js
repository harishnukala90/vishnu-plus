const initialPreferences = {
  theme: "light",
  target: 75
};

const portalStudentUrl = "https://www.vishnupeople.in/student*";
const portalStudentHome = "https://www.vishnupeople.in/student";

async function injectPortalTab(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["main-world.js"],
    world: "MAIN"
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["modules/capture-safety.js", "modules/portal-adapter.js", "content.js"]
  });
}

async function injectIntoOpenPortalTabs() {
  const tabs = await chrome.tabs.query({ url: portalStudentUrl });
  await Promise.all(tabs.filter((tab) => Number.isInteger(tab.id)).map(async (tab) => {
    try {
      await injectPortalTab(tab.id);
    } catch (error) {
      console.error("Could not initialize the extension on an open portal tab.", error);
    }
  }));
}

async function showPortalView(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "PORTAL_SHOW_OVERLAY" });
  } catch {
    await injectPortalTab(tabId);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await chrome.tabs.sendMessage(tabId, { type: "PORTAL_SHOW_OVERLAY" });
  }
}

async function openPortalView() {
  await chrome.storage.local.set({ portalOverlayEnabled: true });
  const tabs = await chrome.tabs.query({ url: portalStudentUrl });
  const tab = tabs.find((candidate) => Number.isInteger(candidate.id));
  if (!tab) {
    await chrome.tabs.create({ url: portalStudentHome, active: true });
    return;
  }
  await chrome.tabs.update(tab.id, { active: true });
  if (Number.isInteger(tab.windowId)) {
    try {
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch (error) {
      console.warn("Could not focus the portal window.", error);
    }
  }
  try {
    await showPortalView(tab.id);
  } catch (error) {
    console.error("Could not open Vishnu+ view on the portal tab.", error);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["attendancePreferences", "attendanceTimetable"]).then((saved) => {
    const defaults = {};
    if (!saved.attendancePreferences) defaults.attendancePreferences = initialPreferences;
    if (!saved.attendanceTimetable) defaults.attendanceTimetable = [];
    if (Object.keys(defaults).length) return chrome.storage.local.set(defaults);
    return undefined;
  }).catch((error) => {
    console.error("Could not initialize attendance preferences.", error);
  });
  void injectIntoOpenPortalTabs().catch((error) => {
    console.error("Could not find open college student tabs.", error);
  });
});

chrome.action.onClicked.addListener(() => {
  void openPortalView().catch((error) => {
    console.error("Could not open the college portal.", error);
  });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "PORTAL_CAPTURE_STORAGE_ERROR") {
    console.error("Could not store an observed portal response in Chrome local storage.");
  }
});
