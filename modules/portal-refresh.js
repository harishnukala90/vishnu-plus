export const PORTAL_STUDENT_URL_PATTERN = "https://www.vishnupeople.in/student*";

export async function refreshPortalTab(chromeApi) {
  const tabs = await chromeApi.tabs.query({ url: PORTAL_STUDENT_URL_PATTERN });
  const tab = tabs.find((candidate) => candidate.active) || tabs[0];
  if (!tab || !Number.isInteger(tab.id)) return null;

  const message = { type: "PORTAL_REFRESH_DASHBOARD" };
  try {
    const response = await chromeApi.tabs.sendMessage(tab.id, message);
    return { tab, response };
  } catch {
    await chromeApi.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["modules/capture-safety.js", "modules/portal-adapter.js", "content.js"]
    });
    const response = await chromeApi.tabs.sendMessage(tab.id, message);
    return { tab, response };
  }
}
