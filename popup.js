import { defaultTimetable, days, subjects } from "./data/sample-data.js";
import { percentage, classesNeeded } from "./modules/calculations.js";
import {
  loadPreferences, savePreferences, loadTimetable, saveTimetable,
  loadCapturedResponses, clearCapturedResponses, loadPeriodHistory, CAPTURE_STORAGE_PREFIX
} from "./modules/storage.js";
import {
  renderOverview, renderSubjectCards, renderPeriodDay, renderTimetable, renderAnalytics,
  renderHolidays, populateCalculator, calculateScenario, calculateQuick,
  getPortalPeriodDays, getDefaultPortalPeriodDayIndex
} from "./modules/views.js";
import { drawOverviewChart, drawSubjectsChart } from "./modules/charts.js";
import { refreshPortalTab } from "./modules/portal-refresh.js";
import { syncThemeLogos } from "./modules/theme-logo.js";
import { subjectColorPalette } from "./modules/subject-colors.js";

const state = {
  preferences: null,
  timetable: defaultTimetable,
  periodDay: -1,
  periodWeekIndex: -1,
  periodHistory: {},
  timetableDay: 0,
  timetableMode: "week",
  timetableWeekOffset: 0,
  holidayFilter: "upcoming",
  capturedResponses: [],
  model: null,
  currentView: "dashboard",
  modelError: false
};
const embeddedPortalView = new URLSearchParams(location.search).get("embedded") === "portal";
if (embeddedPortalView) document.body.classList.add("embedded-portal");
const pageTitles = {
  dashboard: "Dashboard",
  periods: "Period attendance",
  timetable: "Timetable",
  subjects: "Subjects",
  analytics: "Attendance analytics",
  holidays: "Holidays",
  calculator: "Attendance calculator",
  settings: "Settings"
};

function getSubject(id) {
  if (!state.model) return subjects.find((subject) => subject.id === id);
  const subject = state.model.subjects.find((item) => item.code === id);
  return subject ? { ...subject, id: subject.code, conducted: subject.held } : undefined;
}

function rebuildModel() {
  state.modelError = false;
  try {
    state.model = globalThis.PortalAdapter?.buildModel(state.capturedResponses, {
      target: state.preferences.target,
      subjectColors: state.preferences.subjectColors || {}
    }) || null;
  } catch (error) {
    state.model = null;
    state.modelError = true;
    console.error("Could not map captured portal attendance data.", error);
  }
}

function showView(name) {
  if (!pageTitles[name]) return;
  state.currentView = name;
  const isDemo = state.preferences?.demoMode === true;
  const isEmpty = !state.model && !isDemo && name !== "settings" && name !== "holidays";
  document.querySelector("#portal-empty-state").hidden = !isEmpty;
  document.querySelectorAll(".view-section").forEach((section) => section.classList.toggle("active", !isEmpty && section.id === `view-${name}`));
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
    const active = button.dataset.view === name;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.querySelector("#page-title").textContent = pageTitles[name];
  const sourceKeys = {
    dashboard: "dashboard", periods: "dashboard", timetable: "timetable",
    subjects: "dashboard", analytics: "dashboard", calculator: "dashboard",
    holidays: "holidays"
  };
  const sourceUpdated = state.model?.updatedAt?.[sourceKeys[name] || ""];
  const sourceNode = document.querySelector("#source-updated");
  if (sourceNode) {
    if (state.preferences?.demoMode) {
      sourceNode.textContent = "Demo";
    } else if (sourceUpdated) {
      const date = new Date(sourceUpdated);
      const time = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit"
      }).format(date);
      sourceNode.textContent = time ? `Updated ${time}` : "";
    } else {
      sourceNode.textContent = state.model ? "Waiting for portal update" : "";
    }
  }
  if (!isEmpty && name === "dashboard") {
    renderOverview(state.preferences.target, state.timetable, state.model);
    try { drawOverviewChart(state.model); } catch (error) { showChartError("overview-chart", error); }
  }
  if (!isEmpty && name === "analytics") {
    renderAnalytics(state.preferences.target, state.model);
    try { drawSubjectsChart(state.preferences.target, state.model); } catch (error) { showChartError("subjects-chart", error); }
  }
  if (!isEmpty && name === "subjects") renderSubjectCards(document.querySelector("#all-subjects"), state.preferences.target, false, state.model);
  if (!isEmpty && name === "periods") {
    state.periodWeekIndex = renderPeriodDay(state.periodDay, state.timetable, state.model, state.periodHistory, state.periodWeekIndex);
  }
  if (!isEmpty && name === "timetable") renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
  if (name === "holidays") renderHolidays(state.model, state.holidayFilter);
  if (!isEmpty && name === "calculator") populateCalculator(state.model);
  animateView(name, isEmpty);
}

async function syncCapturedData() {
  try {
    [state.capturedResponses, state.periodHistory] = await Promise.all([
      loadCapturedResponses(),
      loadPeriodHistory()
    ]);
    updateExportButton();
  } catch (error) {
    console.error("Could not verify locally captured portal data.", error);
    state.capturedResponses = [];
    setCaptureStatus("Could not read locally captured portal data.");
    updateExportButton();
  }
  rebuildModel();
  showView(state.currentView);
}

function showChartError(canvasId, error) {
  console.error("Could not render attendance chart.", error);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const message = document.createElement("p");
  message.className = "chart-error";
  message.textContent = "This chart could not be loaded. Other attendance details are still available.";
  canvas.replaceWith(message);
}

function renderSubjectColorOverrides() {
  const container = document.querySelector("#subject-color-overrides");
  if (!container) return;
  const subjectsForControls = state.model?.subjects || [];
  const palette = subjectColorPalette();
  container.innerHTML = subjectsForControls.length
    ? subjectsForControls.map((subject) => {
      const key = String(subject.name || subject.code).trim();
      const normalizedKey = key.toLowerCase();
      const override = state.preferences.subjectColors?.[key]
        || state.preferences.subjectColors?.[normalizedKey]
        || "";
      return `<label class="subject-color-control"><span>${escapeHTML(key)}</span><select data-subject-color-key="${escapeHTML(normalizedKey)}" class="form-control">
        <option value="">Automatic</option>
        ${palette.map((color) => `<option value="${color}" ${override.toUpperCase() === color ? "selected" : ""}>${color}</option>`).join("")}
      </select></label>`;
    }).join("")
    : '<span class="capture-empty">Waiting for portal subjects.</span>';
}

function applyPreferences() {
  document.documentElement.dataset.theme = state.preferences.theme;
  document.documentElement.classList.toggle("reduce-effects", state.preferences.reduceEffects);
  document.body.dataset.demoMode = state.preferences.demoMode ? "true" : "false";
  syncThemeLogos();
  document.querySelector(".theme-toggle").textContent = state.preferences.theme === "dark" ? "☀" : "☾";
  document.querySelector(".theme-toggle").setAttribute("aria-label", state.preferences.theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
  document.querySelectorAll("[data-theme-option]").forEach((button) => {
    const active = button.dataset.themeOption === state.preferences.theme;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active);
  });
  document.querySelector("#settings-target").value = String(state.preferences.target);
  document.querySelector("#settings-reduce-effects").checked = state.preferences.reduceEffects;
  document.querySelector("#settings-demo-mode").checked = state.preferences.demoMode === true;
  renderSubjectColorOverrides();
  document.querySelector("#bunk-target").value = String(state.preferences.target);
  document.querySelector("#target-select").value = String(state.preferences.target);
}

function changePeriodDay(delta) {
  const periodDays = state.model
    ? getPortalPeriodDays(state.model, state.periodHistory, state.periodWeekIndex)
    : days;
  const count = periodDays.length;
  if (!count) return;
  const current = state.periodDay < 0
    ? (state.model ? getDefaultPortalPeriodDayIndex(periodDays) : 0)
    : Math.max(0, Math.min(state.periodDay, count - 1));
  state.periodDay = Math.max(0, Math.min(current + delta, count - 1));
  state.periodWeekIndex = renderPeriodDay(state.periodDay, state.timetable, state.model, state.periodHistory, state.periodWeekIndex);
}

function changeTimetableDay(delta) {
  state.timetableDay = (state.timetableDay + delta + days.length) % days.length;
  document.querySelector("#timetable-day-select").value = String(state.timetableDay);
  renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
}

function renderCalculatorResult() {
  const subjectId = document.querySelector("#calc-subject").value;
  const count = Number(document.querySelector("#calc-count").value);
  const action = document.querySelector("#calc-action").value;
  const result = document.querySelector("#scenario-result");
  if (!Number.isInteger(count) || count < 0 || count > 500) {
    result.innerHTML = '<strong class="result-error">Enter a whole number from 0 to 500.</strong>';
    return;
  }
  const outcome = calculateScenario(subjectId, count, action, state.model);
  if (!outcome) {
    result.innerHTML = '<strong class="result-error">Choose a valid subject.</strong>';
    return;
  }
  const change = outcome.after - outcome.before;
  const direction = change > 0.05 ? "up" : change < -0.05 ? "down" : "unchanged";
  result.innerHTML = `<span class="result-kicker">PROJECTED ATTENDANCE</span>
    <div class="result-main"><strong>${outcome.after.toFixed(1)}%</strong><span class="result-change ${direction}">${change > 0 ? "+" : ""}${change.toFixed(1)} pts</span></div>
    <p>${count === 0 ? "No future classes added." : `${action === "attend" ? "Attending" : "Missing"} ${count} class${count === 1 ? "" : "es"} in ${escapeHTML(outcome.subject.name)} takes you from ${outcome.before.toFixed(1)}% to ${outcome.after.toFixed(1)}%.`}</p>
    <span class="result-footnote">${outcome.attended} attended · ${outcome.conducted} total classes</span>`;
}

function renderQuickResult(type) {
  const targetId = type === "needed" ? "target-select" : "bunk-target";
  const target = Number(document.getElementById(targetId).value);
  const subject = getSubject(document.querySelector("#calc-subject").value);
  const output = document.getElementById(type === "needed" ? "needed-result" : "bunk-result");
  if (!subject) {
    output.textContent = "Choose a subject first.";
    return;
  }
  const value = calculateQuick(subject.id || subject.code, target, type, state.model);
  if (value === null) {
    output.textContent = "This target cannot be calculated.";
    return;
  }
  if (type === "needed") {
    output.innerHTML = value === 0
      ? `<strong>${escapeHTML(subject.name)}</strong> is already at or above ${target}%.`
      : `Attend <strong>${value} consecutive class${value === 1 ? "" : "es"}</strong> to reach ${target}%.`;
    return;
  }
  const current = percentage(subject.attended, subject.conducted);
  output.innerHTML = current < target
    ? `<strong>0 classes safe to miss.</strong> Attend ${classesNeeded(subject.attended, subject.conducted, target)} consecutive classes to reach ${target}%.`
    : `<strong>${value} class${value === 1 ? "" : "es"} safe to miss</strong> while staying at or above ${target}%.`;
}

function animateView(name, isEmpty) {
  const activeSection = isEmpty
    ? document.querySelector("#portal-empty-state")
    : document.querySelector(`#view-${name}`);
  if (!activeSection) return;
  activeSection.classList.remove("view-enter");
  window.requestAnimationFrame(() => {
    if (!activeSection.isConnected) return;
    activeSection.classList.add("view-enter");
    if (state.preferences.reduceEffects || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = activeSection.querySelectorAll(".stat-value, .subject-percent-row > strong, .summary-metrics strong, .status-percentage, .result-main strong");
    const counters = [...nodes].map((node) => {
      const match = node.textContent.trim().match(/^(-?\d+(?:\.\d+)?)(.*)$/);
      if (!match) return null;
      const target = Number(match[1]);
      if (!Number.isFinite(target)) return null;
      const suffix = match[2];
      const decimals = (match[1].split(".")[1] || "").length;
      node.textContent = `0${suffix}`;
      return { node, target, suffix, decimals };
    }).filter(Boolean);
    if (!counters.length) return;
    const start = performance.now();
    const duration = 420;
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      counters.forEach(({ node, target, suffix, decimals }) => {
        node.textContent = `${(target * eased).toFixed(decimals)}${suffix}`;
      });
      if (progress < 1 && activeSection.isConnected) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function saveNewPreferences() {
  const feedback = document.querySelector("#settings-feedback");
  try {
    const subjectColors = {};
    document.querySelectorAll("[data-subject-color-key]").forEach((select) => {
      if (select.value) subjectColors[select.dataset.subjectColorKey] = select.value;
    });
    state.preferences = await savePreferences({
      theme: document.querySelector("[data-theme-option].active")?.dataset.themeOption || state.preferences.theme,
      target: Number(document.querySelector("#settings-target").value),
      reduceEffects: document.querySelector("#settings-reduce-effects").checked,
      demoMode: document.querySelector("#settings-demo-mode").checked,
      subjectColors
    });
    applyPreferences();
    rebuildModel();
    showView(state.currentView);
    feedback.textContent = "Preferences saved on this device.";
  } catch (error) {
    console.error("Could not save dashboard preferences.", error);
    feedback.textContent = "Could not save preferences. Check Chrome storage permissions and try again.";
  }
}

async function setTheme(theme) {
  state.preferences.theme = theme;
  applyPreferences();
  showView(state.currentView);
  try {
    state.preferences = await savePreferences(state.preferences);
    document.querySelector("#settings-feedback").textContent = "Theme preference saved.";
  } catch (error) {
    console.error("Could not save theme preference.", error);
    document.querySelector("#settings-feedback").textContent = "Theme changed for this session, but could not be saved.";
  }
}

function bindEvents() {
  document.addEventListener("click", (event) => {
    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      const subjectId = viewButton.dataset.subject;
      if (subjectId && getSubject(subjectId)) document.querySelector("#calc-subject").value = subjectId;
      showView(viewButton.dataset.view);
      return;
    }
    const holidayFilterButton = event.target.closest("[data-holiday-filter]");
    if (holidayFilterButton) {
      state.holidayFilter = holidayFilterButton.dataset.holidayFilter;
      renderHolidays(state.model, state.holidayFilter);
      return;
    }
    const periodTab = event.target.closest("[data-period-day]");
    if (periodTab) {
      state.periodDay = Number(periodTab.dataset.periodDay);
      state.periodWeekIndex = renderPeriodDay(state.periodDay, state.timetable, state.model, state.periodHistory, state.periodWeekIndex);
      return;
    }
    if (event.target.closest("#period-week-prev")) {
      state.periodWeekIndex = Math.max(0, state.periodWeekIndex - 1);
      state.periodDay = -1;
      state.periodWeekIndex = renderPeriodDay(state.periodDay, state.timetable, state.model, state.periodHistory, state.periodWeekIndex);
      return;
    }
    if (event.target.closest("#period-week-next")) {
      state.periodWeekIndex += 1;
      state.periodDay = -1;
      state.periodWeekIndex = renderPeriodDay(state.periodDay, state.timetable, state.model, state.periodHistory, state.periodWeekIndex);
      return;
    }
    const modeButton = event.target.closest("[data-timetable-mode]");
    if (modeButton) {
      state.timetableMode = modeButton.dataset.timetableMode;
      document.querySelectorAll("[data-timetable-mode]").forEach((button) => button.classList.toggle("active", button === modeButton));
      renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
      return;
    }
    const themeButton = event.target.closest("[data-theme-option]");
    if (themeButton) {
      setTheme(themeButton.dataset.themeOption);
      return;
    }
  });

  document.querySelector(".theme-toggle").addEventListener("click", () => {
    setTheme(state.preferences.theme === "dark" ? "light" : "dark");
  });
  document.querySelector("#refresh-portal").addEventListener("click", refreshPortal);
  document.querySelector("#export-captured").addEventListener("click", exportCapturedResponses);
  document.querySelector("#clear-captured").addEventListener("click", () => {
    document.querySelector("#clear-confirmation").hidden = false;
  });
  document.querySelector("#cancel-clear").addEventListener("click", () => {
    document.querySelector("#clear-confirmation").hidden = true;
  });
  document.querySelector("#confirm-clear").addEventListener("click", deleteCapturedResponses);
  document.querySelector("#period-day-prev").addEventListener("click", () => changePeriodDay(-1));
  document.querySelector("#period-day-next").addEventListener("click", () => changePeriodDay(1));
  document.querySelector("#timetable-day-prev").addEventListener("click", () => changeTimetableDay(-1));
  document.querySelector("#timetable-day-next").addEventListener("click", () => changeTimetableDay(1));
  document.querySelector("#timetable-week-prev").addEventListener("click", () => {
    state.timetableWeekOffset -= 1;
    renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
  });
  document.querySelector("#timetable-week-next").addEventListener("click", () => {
    state.timetableWeekOffset += 1;
    renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
  });
  document.querySelector("#timetable-day-select").addEventListener("change", (event) => {
    state.timetableDay = Number(event.target.value);
    renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") showView(state.currentView);
  });
  const clockRefresh = window.setInterval(() => {
    if (document.visibilityState === "visible" && state.currentView === "timetable") {
      renderTimetable(state.timetable, state.timetableMode, state.timetableDay, state.model, state.timetableWeekOffset);
    }
  }, 60_000);
  window.addEventListener("pagehide", () => window.clearInterval(clockRefresh), { once: true });
  document.querySelectorAll("[data-timetable-mode]").forEach((button) => button.setAttribute("aria-pressed", button.classList.contains("active")));
  document.querySelector("#calculate-scenario").addEventListener("click", renderCalculatorResult);
  document.querySelector("#calculate-needed").addEventListener("click", () => renderQuickResult("needed"));
  document.querySelector("#calculate-bunks").addEventListener("click", () => renderQuickResult("bunks"));
  document.querySelector("#calc-subject").addEventListener("change", () => {
    document.querySelector("#scenario-result").innerHTML = "";
    document.querySelector("#needed-result").textContent = "Choose a target and calculate.";
    document.querySelector("#bunk-result").textContent = "Choose a target and calculate.";
  });
  document.querySelector("#save-settings").addEventListener("click", saveNewPreferences);
  document.querySelector("#settings-reduce-effects").addEventListener("change", async (event) => {
    state.preferences.reduceEffects = event.target.checked;
    applyPreferences();
    try {
      state.preferences = await savePreferences(state.preferences);
      document.querySelector("#settings-feedback").textContent = "Effects preference saved on this device.";
      showView(state.currentView);
    } catch (error) {
      console.error("Could not save effects preference.", error);
      document.querySelector("#settings-feedback").textContent = "Could not save the effects preference.";
    }
  });
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local"
        && Object.keys(changes).some((key) => key.startsWith(CAPTURE_STORAGE_PREFIX) || key === "periodHistory")) {
        void syncCapturedData();
      }
    });
  }
  if (typeof chrome !== "undefined" && chrome.runtime) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message && message.type === "PORTAL_CAPTURE_STORAGE_ERROR") {
        setCaptureStatus("Could not save a portal response in Chrome local storage.");
      }
    });
  }
}

function setCaptureStatus(message) {
  const status = document.querySelector("#capture-export-status");
  status.textContent = message;
}

function setPortalRefreshStatus(message, tone = "") {
  const status = document.querySelector("#portal-refresh-status");
  status.textContent = message;
  status.dataset.kind = tone;
}

function updateExportButton() {
  const button = document.querySelector("#export-captured");
  const clearButton = document.querySelector("#clear-captured");
  if (button) button.disabled = state.capturedResponses.length === 0;
  if (clearButton) clearButton.disabled = state.capturedResponses.length === 0;
}

async function refreshPortal() {
  const button = document.querySelector("#refresh-portal");
  if (typeof chrome === "undefined" || !chrome.tabs || !chrome.runtime || !chrome.scripting) {
    setPortalRefreshStatus("Refresh is available in the installed extension.", "error");
    return;
  }
  button.disabled = true;
  setPortalRefreshStatus("Checking portal…");
  try {
    const portal = await refreshPortalTab(chrome);
    if (!portal) {
      setPortalRefreshStatus("Open vishnupeople.in/student and sign in.", "error");
      return;
    }
    const result = portal.response;
    if (!result || !result.ok) {
      setPortalRefreshStatus(result && result.message ? result.message : "The portal did not return attendance data.", "error");
      return;
    }
    await syncCapturedData();
    setPortalRefreshStatus("Attendance refreshed.", "success");
  } catch (error) {
    const message = error && /receiving end does not exist|could not establish connection/i.test(error.message || "")
      ? "Open vishnupeople.in/student and sign in, then try refreshing again."
      : "Could not connect to the portal student page. Open vishnupeople.in/student and sign in, then retry.";
    setPortalRefreshStatus(message, "error");
  } finally {
    button.disabled = false;
  }
}

async function exportCapturedResponses() {
  try {
    state.capturedResponses = await loadCapturedResponses();
    updateExportButton();
    if (state.capturedResponses.length === 0) {
      setCaptureStatus("No captured portal data is available to export.");
      return;
    }
    const payload = state.capturedResponses.map(({ path, capturedAt, source, data }) => ({ path, capturedAt, source, data }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `vishnu-plus-captured-data-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCaptureStatus("Export created locally. Keep the downloaded file private.");
  } catch (error) {
    console.error("Could not export captured portal data.", error);
    setCaptureStatus("Could not export captured portal data from Chrome local storage.");
  }
}

async function deleteCapturedResponses() {
  try {
    await clearCapturedResponses();
    state.capturedResponses = [];
    document.querySelector("#clear-confirmation").hidden = true;
    await syncCapturedData();
    setCaptureStatus("Captured responses were removed from this browser.");
  } catch (error) {
    console.error("Could not clear captured portal data.", error);
    setCaptureStatus("Could not remove captured data from Chrome local storage.");
  }
}

async function initialize() {
  try {
    [state.preferences, state.timetable, state.periodHistory] = await Promise.all([
      loadPreferences(),
      loadTimetable(defaultTimetable),
      loadPeriodHistory()
    ]);
    await saveTimetable(state.timetable);
  } catch (error) {
    console.error("Could not load saved dashboard data.", error);
    state.preferences = state.preferences || { theme: "light", target: 75, demoMode: false, subjectColors: {} };
    state.timetable = defaultTimetable;
    const notice = document.createElement("div");
    notice.className = "storage-notice";
    notice.textContent = "Chrome could not load saved preferences. Default settings are active.";
    document.querySelector(".page-content").prepend(notice);
  }
  try {
    state.capturedResponses = await loadCapturedResponses();
  } catch (error) {
    console.error("Could not verify locally captured portal data.", error);
    setCaptureStatus("Could not read locally captured portal data.");
  }
  rebuildModel();
  applyPreferences();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if (!state.preferences.theme) syncThemeLogos();
  });
  document.querySelector("#timetable-day-select").innerHTML = days.map((day, index) => `<option value="${index}">${day.name}</option>`).join("");
  if (state.model) populateCalculator(state.model);
  bindEvents();
  updateExportButton();
  const requestedView = location.hash.slice(1) || "dashboard";
  showView(pageTitles[requestedView] ? requestedView : "dashboard");
  document.body.classList.remove("data-loading");
}

initialize().catch((error) => {
  console.error("Dashboard initialization failed.", error);
  const pageContent = document.querySelector(".page-content");
  pageContent.replaceChildren();
  const errorCard = document.createElement("article");
  errorCard.className = "card error-card";
  const title = document.createElement("strong");
  title.textContent = "Dashboard could not start.";
  const message = document.createElement("p");
  message.textContent = escapeHTML(error.message || "An unexpected error occurred.");
  const retry = document.createElement("button");
  retry.className = "button button-outline";
  retry.type = "button";
  retry.textContent = "Try again";
  retry.addEventListener("click", () => location.reload());
  errorCard.append(title, message, retry);
  pageContent.append(errorCard);
  document.body.classList.remove("data-loading");
});
