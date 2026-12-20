(() => {
  "use strict";

  const previous = globalThis.__campuslyPortalContentInstalled;
  if (previous && typeof previous.isContextValid === "function" && previous.isContextValid()) return;
  if (previous && typeof previous.teardown === "function") previous.teardown();

  const MESSAGE_SOURCE = "campusly-portal-capture";
  const STORAGE_PREFIX = "capturedPortal:";
  const DASHBOARD_PATH = "/api/college/student/me/dashboard";
  const DASHBOARD_QUERY = "?skip=library,midMarks,midTimetable,results";
  const SESSION_CHECK_PATH = "/api/auth/session-check";
  const PORTAL_SNAPSHOT_GETS = [
    "/api/college/student/me/identity",
    "/api/college/student/me/timetable",
    "/api/college/info",
    "/api/college/holidays",
    "/api/college/holidays/today",
    "/api/college/holiday-notes",
    "/api/college/sem-breaks",
    "/api/college/summer-holidays"
  ];
  const OVERLAY_STORAGE_KEY = "portalOverlayEnabled";
  const PERIOD_HISTORY_KEY = "periodHistory";
  const MAX_CAPTURE_BYTES = 1_000_000;
  const STORAGE_FAILURE = {};
  let overlayHost = null;
  let overlayFrame = null;
  let toggleHost = null;
  let overlayToggle = null;
  let htmlOverflowBeforeOverlay = null;
  let bodyOverflowBeforeOverlay = null;
  let authenticated = false;
  let blockedUntilStudentRouteExit = false;
  let wasOnStudentRoute = false;
  let routeGeneration = 0;
  let sessionCheckPending = false;
  let sessionCheckPromise = null;
  let dashboardRefreshPromise = null;
  let runtimeId = null;
  let routeObserver = null;
  let routeInterval = null;
  let midnightRefreshTimeout = null;
  let lastDashboardRefreshAt = Date.now();
  let pageBridgeId = null;
  let disposed = false;
  const observers = new Set();
  const pendingWaiters = new Set();

  const isContextValid = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };

  function teardown() {
    if (disposed) return;
    disposed = true;
    routeGeneration += 1;
    if (routeInterval !== null && typeof window.clearInterval === "function") {
      window.clearInterval(routeInterval);
      routeInterval = null;
    }
    if (midnightRefreshTimeout !== null && typeof window.clearTimeout === "function") {
      window.clearTimeout(midnightRefreshTimeout);
      midnightRefreshTimeout = null;
    }
    if (routeObserver) {
      routeObserver.disconnect();
      routeObserver = null;
    }
    observers.forEach((observer) => observer.disconnect());
    observers.clear();
    pendingWaiters.forEach((finish) => finish());
    pendingWaiters.clear();
    window.removeEventListener?.("popstate", updateRoute);
    window.removeEventListener?.("focus", verifySessionOnFocus);
    window.removeEventListener?.("message", handlePortalMessage);
    window.removeEventListener?.("unhandledrejection", handleUnhandledRejection);
    if (typeof document !== "undefined") document.removeEventListener?.("visibilitychange", handleVisibilityChange);
    if (pageBridgeId) {
      try {
        window.postMessage({
          source: MESSAGE_SOURCE,
          version: 1,
          command: "stop-observer",
          bridgeId: pageBridgeId
        }, location.origin);
      } catch {
        console.debug("Portal observer cleanup message could not be sent.");
      }
    }
    removeExtensionUI();
  }

  function teardownIfInvalid() {
    if (isContextValid()) return false;
    teardown();
    console.debug("Portal extension context is no longer available; stopped portal integration.");
    return true;
  }

  function isContextInvalidation(error) {
    return Boolean(error && /Extension context invalidated/i.test(error.message || String(error)));
  }

  async function safeChromeCall(operation, fallback) {
    if (disposed || teardownIfInvalid()) return fallback;
    try {
      const result = await operation();
      if (teardownIfInvalid()) return fallback;
      return result;
    } catch (error) {
      if (isContextInvalidation(error)) {
        teardown();
        console.debug("Portal extension context is no longer available; stopped portal integration.");
      } else {
        teardownIfInvalid();
      }
      return fallback;
    }
  }

  function isStudentPage() {
    return location.origin === "https://www.vishnupeople.in"
      && location.pathname.startsWith("/student");
  }

  async function storeCapture(path, data, source) {
    if (disposed) return null;
    const safety = globalThis.CampuslyCaptureSafety;
    if (!isStudentPage() || !safety || !safety.isAllowedPath(path)) {
      throw new Error("This response is outside the configured college API scope.");
    }
    const sanitizedData = safety.sanitizeJson(data);
    const serialized = JSON.stringify(sanitizedData);
    if (new TextEncoder().encode(serialized).byteLength > MAX_CAPTURE_BYTES) {
      throw new RangeError("The response exceeds the local capture size limit.");
    }
    const record = {
      path,
      source: source === "refresh" ? "refresh" : "observed",
      capturedAt: new Date().toISOString(),
      data: sanitizedData
    };
    const stored = await safeChromeCall(
      () => chrome.storage.local.set({ [`${STORAGE_PREFIX}${path}`]: record }),
      STORAGE_FAILURE
    );
    if (disposed) return null;
    if (stored === STORAGE_FAILURE) throw new Error("PORTAL_STORAGE_WRITE_FAILED");
    await updatePeriodHistory();
    return disposed ? null : record;
  }

  async function updatePeriodHistory() {
    if (disposed) return;
    const adapter = globalThis.PortalAdapter;
    if (!adapter || typeof adapter.buildModel !== "function" || typeof adapter.mergeHistory !== "function") return;
    try {
      const saved = await safeChromeCall(() => chrome.storage.local.get(null), null);
      if (!saved || disposed) return;
      const captures = Object.entries(saved)
        .filter(([key, value]) => key.startsWith(STORAGE_PREFIX)
          && value
          && typeof value.path === "string"
          && value.data !== undefined)
        .map(([, value]) => value);
      const target = [75, 80, 85].includes(Number(saved.attendancePreferences && saved.attendancePreferences.target))
        ? Number(saved.attendancePreferences.target)
        : 75;
      const model = adapter.buildModel(captures, { target });
      if (!model || disposed) return;
      const history = saved[PERIOD_HISTORY_KEY]
        && typeof saved[PERIOD_HISTORY_KEY] === "object"
        && !Array.isArray(saved[PERIOD_HISTORY_KEY])
        ? saved[PERIOD_HISTORY_KEY]
        : {};
      await safeChromeCall(() => chrome.storage.local.set({
        [PERIOD_HISTORY_KEY]: adapter.mergeHistory(history, model)
      }), STORAGE_FAILURE);
    } catch (error) {
      if (!disposed && isContextValid()) console.warn("Could not save period attendance history.");
      else {
        teardown();
        console.debug("Portal extension context is no longer available; stopped portal integration.");
      }
    }
  }

  function removeNode(node) {
    if (!node) return;
    if (typeof node.remove === "function") node.remove();
    else if (document.documentElement?.removeChild) document.documentElement.removeChild(node);
  }

  function restoreDocumentOverflow() {
    if (htmlOverflowBeforeOverlay !== null && document.documentElement) {
      document.documentElement.style.overflow = htmlOverflowBeforeOverlay;
      htmlOverflowBeforeOverlay = null;
    }
    if (bodyOverflowBeforeOverlay !== null && document.body) {
      document.body.style.overflow = bodyOverflowBeforeOverlay;
      bodyOverflowBeforeOverlay = null;
    }
  }

  function removeOverlay() {
    restoreDocumentOverflow();
    removeNode(overlayHost);
    overlayHost = null;
    overlayFrame = null;
  }

  function removeToggleHost() {
    removeNode(toggleHost);
    toggleHost = null;
    overlayToggle = null;
  }

  function removeExtensionUI() {
    removeOverlay();
    removeToggleHost();
  }

  async function ensureToggleHost() {
    if (disposed || toggleHost || !document.documentElement) return;
    const stylesheetUrl = await safeChromeCall(() => chrome.runtime.getURL("popup.css"), null);
    if (disposed || !stylesheetUrl) return;

    toggleHost = document.createElement("div");
    toggleHost.id = "campusly-portal-toggle-host";
    toggleHost.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;width:max-content;height:42px;pointer-events:none;";
    const shadow = toggleHost.attachShadow({ mode: "open" });
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = stylesheetUrl;

    overlayToggle = document.createElement("button");
    overlayToggle.className = "portal-toggle";
    overlayToggle.type = "button";
    const logoUrl = await safeChromeCall(() => chrome.runtime.getURL(
      document.documentElement?.dataset?.theme === "dark"
        ? "assets/icons/logo-dark.svg"
        : "assets/icons/logo-light.svg"
    ), null);
    overlayToggle.className = "portal-toggle portal-view-toggle";
    overlayToggle.setAttribute("data-theme", typeof matchMedia === "function"
      && matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
    const logo = document.createElement("img");
    logo.className = "portal-view-logo";
    logo.alt = "";
    logo.width = 20;
    logo.height = 20;
    if (logoUrl) logo.src = logoUrl;
    logo.addEventListener("error", () => {
      const badge = document.createElement("span");
      badge.className = "portal-view-logo-fallback";
      badge.textContent = "V+";
      badge.setAttribute("aria-label", "Vishnu+");
      logo.replaceWith(badge);
    }, { once: true });
    const label = document.createElement("span");
    label.textContent = "Vishnu+ view";
    overlayToggle.textContent = "Vishnu+ view";
    overlayToggle.replaceChildren(logo, label);
    overlayToggle.setAttribute("aria-expanded", "false");
    overlayToggle.addEventListener("click", () => {
      void togglePortalView().catch(() => {
        if (!teardownIfInvalid()) console.warn("Could not switch the portal view.");
      });
    });

    shadow.append(stylesheet, overlayToggle);
    document.documentElement.append(toggleHost);
  }

  async function createOverlay() {
    if (disposed || overlayHost || !document.documentElement) return;
    const stylesheetUrl = await safeChromeCall(() => chrome.runtime.getURL("popup.css"), null);
    const frameUrl = await safeChromeCall(() => chrome.runtime.getURL("popup.html?embedded=portal"), null);
    if (disposed || !stylesheetUrl || !frameUrl) return;

    overlayHost = document.createElement("div");
    overlayHost.id = "campusly-portal-overlay";
    overlayHost.style.cssText = "position:fixed;inset:0;z-index:2147483646;pointer-events:auto;";
    const shadow = overlayHost.attachShadow({ mode: "open" });

    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = stylesheetUrl;

    overlayFrame = document.createElement("iframe");
    overlayFrame.className = "portal-frame";
    overlayFrame.title = "Vishnu+ attendance dashboard";
    overlayFrame.src = frameUrl;

    shadow.append(stylesheet, overlayFrame);
    document.documentElement.append(overlayHost);
  }

  async function setOverlayOpen(open) {
    if (disposed) return;
    if (!isStudentPage() || !authenticated) {
      removeExtensionUI();
      return;
    }
    if (!overlayToggle) await ensureToggleHost();
    if (disposed) return;

    if (!open) {
      removeOverlay();
      if (overlayToggle) {
        const logoUrl = await safeChromeCall(() => chrome.runtime.getURL(
          document.documentElement?.dataset?.theme === "dark"
          ? "assets/icons/logo-dark.svg"
          : "assets/icons/logo-light.svg"
        ), null);
        overlayToggle.className = "portal-toggle portal-view-toggle";
        overlayToggle.setAttribute("data-theme", typeof matchMedia === "function"
          && matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light");
        const logo = document.createElement("img");
        logo.className = "portal-view-logo";
        logo.alt = "";
        logo.width = 20;
        logo.height = 20;
        if (logoUrl) logo.src = logoUrl;
        logo.addEventListener("error", () => {
          const badge = document.createElement("span");
          badge.className = "portal-view-logo-fallback";
          badge.textContent = "V+";
          badge.setAttribute("aria-label", "Vishnu+");
          logo.replaceWith(badge);
        }, { once: true });
        const label = document.createElement("span");
        label.textContent = "Vishnu+ view";
        overlayToggle.textContent = "Vishnu+ view";
        overlayToggle.replaceChildren(logo, label);
        overlayToggle.setAttribute("aria-expanded", "false");
      }
      return;
    }

    await createOverlay();
    if (disposed || !overlayHost) return;
    if (document.documentElement && htmlOverflowBeforeOverlay === null) {
      htmlOverflowBeforeOverlay = document.documentElement.style.overflow;
    }
    if (document.body && bodyOverflowBeforeOverlay === null) {
      bodyOverflowBeforeOverlay = document.body.style.overflow;
    }
    if (document.documentElement) document.documentElement.style.overflow = "hidden";
    if (document.body) document.body.style.overflow = "hidden";
    if (overlayToggle) {
      overlayToggle.className = "portal-toggle";
      overlayToggle.textContent = "Original site";
      overlayToggle.setAttribute("aria-expanded", "true");
    }
  }

  async function togglePortalView() {
    if (disposed || teardownIfInvalid()) return;
    const open = !overlayHost;
    await setOverlayOpen(open);
    if (!disposed) {
      await safeChromeCall(() => chrome.storage.local.set({ [OVERLAY_STORAGE_KEY]: open }), STORAGE_FAILURE);
    }
  }

  async function loadOverlayPreference() {
    const saved = await safeChromeCall(() => chrome.storage.local.get(OVERLAY_STORAGE_KEY), null);
    if (!saved || disposed) return true;
    return saved[OVERLAY_STORAGE_KEY] !== false;
  }

  async function checkSession() {
    if (disposed || !isStudentPage()) return false;
    if (sessionCheckPromise) return sessionCheckPromise;
    sessionCheckPending = true;
    sessionCheckPromise = (async () => {
      try {
        const response = await fetch(`${location.origin}${SESSION_CHECK_PATH}`, {
          method: "GET",
          credentials: "include"
        });
        const redirectedToLogin = response.redirected
          && response.url
          && new URL(response.url).origin === location.origin
          && new URL(response.url).pathname.startsWith("/login");
        return response.ok && !redirectedToLogin;
      } catch {
        return false;
      } finally {
        sessionCheckPending = false;
        sessionCheckPromise = null;
      }
    })();
    return sessionCheckPromise;
  }

  function expireCurrentSession() {
    authenticated = false;
    blockedUntilStudentRouteExit = true;
    removeExtensionUI();
  }

  function waitForDocumentElement() {
    if (document.documentElement) return Promise.resolve(true);
    if (disposed) return Promise.resolve(false);
    return new Promise((resolve) => {
      let completed = false;
      let observer;
      const finish = () => {
        if (completed) return;
        completed = true;
        if (observer) {
          observer.disconnect();
          observers.delete(observer);
        }
        pendingWaiters.delete(finish);
        resolve(Boolean(document.documentElement) && !disposed);
      };
      observer = new MutationObserver(finish);
      observers.add(observer);
      pendingWaiters.add(finish);
      observer.observe(document, { childList: true });
    });
  }

  function canContinueRoute(generation) {
    if (!isContextValid()) {
      teardown();
      console.debug("Portal extension context is no longer available; stopped portal integration.");
      return false;
    }
    return !disposed && generation === routeGeneration && isStudentPage();
  }

  async function enterStudentRoute(generation) {
    if (!await waitForDocumentElement() || !canContinueRoute(generation)) return;
    const sessionValid = await checkSession();
    if (!canContinueRoute(generation)) return;
    if (!sessionValid) {
      expireCurrentSession();
      return;
    }

    authenticated = true;
    await ensureToggleHost();
    if (!canContinueRoute(generation)) return;
    const refreshResult = await refreshDashboard();
    if (!canContinueRoute(generation)) return;
    if (refreshResult.unauthorized) return;

    const shouldOpen = await loadOverlayPreference();
    if (canContinueRoute(generation) && authenticated) await setOverlayOpen(shouldOpen);
  }

  function updateRoute() {
    if (disposed) return;
    if (!isContextValid()) {
      teardown();
      console.debug("Portal extension context is no longer available; stopped portal integration.");
      return;
    }
    if (!isStudentPage()) {
      if (wasOnStudentRoute) {
        routeGeneration += 1;
        authenticated = false;
        blockedUntilStudentRouteExit = false;
        removeExtensionUI();
      }
      wasOnStudentRoute = false;
      return;
    }
    if (!wasOnStudentRoute) {
      wasOnStudentRoute = true;
      if (!blockedUntilStudentRouteExit) {
        routeGeneration += 1;
        void enterStudentRoute(routeGeneration).catch((error) => {
          if (!disposed && isContextValid()) console.warn("Could not initialize the portal overlay.", error);
          else {
            teardown();
            console.debug("Portal extension context is no longer available; stopped portal integration.");
          }
        });
      }
    }
  }

  function startRouteMonitoring() {
    if (disposed || typeof MutationObserver === "undefined") return;
    window.addEventListener("popstate", updateRoute);
    routeObserver = new MutationObserver(updateRoute);
    routeObserver.observe(document, { childList: true, subtree: true });
    routeInterval = window.setInterval(() => {
      updateRoute();
      if (document.visibilityState === "visible"
        && Date.now() - lastDashboardRefreshAt >= 15 * 60 * 1000) {
        refreshVisiblePortalData();
      }
    }, 500);
    updateRoute();
  }

  function verifySessionOnFocus() {
    if (disposed || !authenticated || !isStudentPage() || sessionCheckPending) return;
    if (!isContextValid()) {
      teardown();
      console.debug("Portal extension context is no longer available; stopped portal integration.");
      return;
    }
    void checkSession().then((valid) => {
      if (!disposed && !valid && isStudentPage()) expireCurrentSession();
    }).catch((error) => {
      if (!disposed && isContextValid()) console.warn("Could not verify the portal session.");
      else {
        teardown();
        console.debug("Portal extension context is no longer available; stopped portal integration.");
      }
    });
  }

  async function refreshPortalSnapshot() {
    if (disposed || !authenticated || !isStudentPage()) return;
    for (const path of PORTAL_SNAPSHOT_GETS) {
      if (disposed || !isContextValid()) return;
      try {
        const response = await fetch(`${location.origin}${path}`, {
          method: "GET",
          credentials: "include"
        });
        if (response.status === 401) {
          expireCurrentSession();
          return;
        }
        if (!response.ok) continue;
        const data = await readBoundedJson(response);
        await storeCapture(path, data, "refresh");
      } catch {
        if (disposed || !isContextValid()) return;
      }
    }
  }

  function refreshVisiblePortalData() {
    if (disposed || !authenticated || !isStudentPage()) return;
    const now = Date.now();
    if (now - lastDashboardRefreshAt < 15 * 60 * 1000 && lastDashboardRefreshAt > 0) return;
    lastDashboardRefreshAt = now;
    void checkSession().then((valid) => {
      if (disposed || !isStudentPage()) return;
      if (!valid) {
        expireCurrentSession();
        return;
      }
      void refreshDashboard();
      void refreshPortalSnapshot();
    }).catch(() => {
      if (!disposed && isContextValid()) console.warn("Could not refresh portal data after returning to the tab.");
    });
  }

  function handleVisibilityChange() {
    if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
    refreshVisiblePortalData();
  }

  function millisecondsUntilIndiaMidnight() {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const nextUtcMidnight = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + 1);
    const nextIndiaMidnight = nextUtcMidnight - (5 * 60 + 30) * 60 * 1000;
    return Math.max(1000, nextIndiaMidnight - Date.now() + 1000);
  }

  function scheduleMidnightRefresh() {
    if (disposed || typeof window.setTimeout !== "function") return;
    if (midnightRefreshTimeout !== null && typeof window.clearTimeout === "function") {
      window.clearTimeout(midnightRefreshTimeout);
    }
    midnightRefreshTimeout = window.setTimeout(() => {
      midnightRefreshTimeout = null;
      refreshVisiblePortalData();
      scheduleMidnightRefresh();
    }, millisecondsUntilIndiaMidnight());
  }

  function handleUnhandledRejection(event) {
    const reason = event.reason;
    const message = reason && typeof reason.message === "string" ? reason.message : String(reason || "");
    if (!/Extension context invalidated/i.test(message)) return;
    event.preventDefault();
    teardown();
    console.debug("Portal extension context is no longer available; stopped portal integration.");
  }

  function handlePortalMessage(event) {
    if (disposed) return;
    if (!isContextValid()) {
      teardown();
      console.debug("Portal extension context is no longer available; stopped portal integration.");
      return;
    }
    const message = event.data;
    if (event.source === window
      && event.origin === location.origin
      && message
      && message.source === MESSAGE_SOURCE
      && message.version === 1
      && message.command === "observer-ready"
      && typeof message.bridgeId === "string") {
      pageBridgeId = message.bridgeId;
      return;
    }
    if (event.source !== window
      || event.origin !== location.origin
      || !message
      || message.source !== MESSAGE_SOURCE
      || message.version !== 1
      || !globalThis.CampuslyCaptureSafety?.isAllowedPath(message.path)) return;
    void storeCapture(message.path, message.data, "observed").catch((error) => {
      if (disposed) return;
      if (error.message !== "PORTAL_STORAGE_WRITE_FAILED") console.warn("Could not store an observed portal response.");
      void safeChromeCall(() => chrome.runtime.sendMessage({ type: "PORTAL_CAPTURE_STORAGE_ERROR" }), undefined);
    });
  }

  async function readBoundedJson(response) {
    const contentType = response.headers.get("content-type") || "";
    if (!/application\/(?:[\w.-]+\+)?json/i.test(contentType)) {
      throw new TypeError("The portal returned a non-JSON response.");
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_CAPTURE_BYTES) {
      throw new RangeError("The portal response exceeds the local capture size limit.");
    }
    if (!response.body || typeof response.body.getReader !== "function") {
      const text = await response.text();
      if (new TextEncoder().encode(text).byteLength > MAX_CAPTURE_BYTES) {
        throw new RangeError("The portal response exceeds the local capture size limit.");
      }
      return JSON.parse(text);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_CAPTURE_BYTES) {
        await reader.cancel();
        throw new RangeError("The portal response exceeds the local capture size limit.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function refreshDashboard() {
    if (disposed) return { ok: false, message: "The extension was reloaded. Try refreshing again." };
    if (dashboardRefreshPromise) return dashboardRefreshPromise;
    dashboardRefreshPromise = performDashboardRefresh();
    try {
      return await dashboardRefreshPromise;
    } catch {
      return {
        ok: false,
        message: "Could not refresh from the portal. Check that you are signed in, then try again."
      };
    } finally {
      dashboardRefreshPromise = null;
    }
  }

  async function performDashboardRefresh() {
    if (!isStudentPage()) {
      return { ok: false, message: "Open the portal's student page before refreshing." };
    }
    lastDashboardRefreshAt = Date.now();
    try {
      const response = await fetch(`${location.origin}${DASHBOARD_PATH}${DASHBOARD_QUERY}`, {
        method: "GET",
        credentials: "include"
      });
      const redirectedToLogin = response.redirected
        && new URL(response.url).origin === location.origin
        && new URL(response.url).pathname.startsWith("/login");
      if (response.status === 401 || redirectedToLogin) {
        expireCurrentSession();
        return { ok: false, unauthorized: true, message: "The portal session has expired. Sign in again to continue." };
      }
      if (!response.ok) {
        return { ok: false, message: `The portal returned HTTP ${response.status}. No data was stored.` };
      }
      const data = await readBoundedJson(response);
      const record = await storeCapture(DASHBOARD_PATH, data, "refresh");
      if (!record || disposed) return { ok: false, message: "The extension was reloaded. Try refreshing again." };
      return { ok: true, message: `Saved ${record.path} locally.` };
    } catch (error) {
      if (!disposed && !isContextValid()) {
        teardown();
        console.debug("Portal extension context is no longer available; stopped portal integration.");
        return { ok: false, message: "The extension was reloaded. Try refreshing again." };
      }
      const message = error instanceof RangeError
        ? error.message
        : error.message === "PORTAL_STORAGE_WRITE_FAILED"
          ? "Chrome local storage could not save the dashboard response."
          : "Could not read the dashboard response. Check that you are signed in, then try again.";
      return { ok: false, message };
    }
  }

  function runtimeMessageListener(message, sender, sendResponse) {
    if (disposed || !isContextValid()) {
      teardown();
      console.debug("Portal extension context is no longer available; stopped portal integration.");
      return false;
    }
    if (sender.id !== runtimeId || !message) return false;
    if (message.type === "PORTAL_SHOW_OVERLAY") {
      if (!authenticated || !isStudentPage()) {
        sendResponse({ ok: false, message: "Sign in to the student portal to open Vishnu+ view." });
        return false;
      }
      void setOverlayOpen(true).then(async () => {
        const saved = await safeChromeCall(
          () => chrome.storage.local.set({ [OVERLAY_STORAGE_KEY]: true }),
          STORAGE_FAILURE
        );
        if (saved === STORAGE_FAILURE) {
          sendResponse({ ok: false, message: "Could not save the Vishnu+ view preference." });
          return;
        }
        sendResponse({ ok: true });
      }).catch(() => {
        if (!disposed && isContextValid()) {
          sendResponse({ ok: false, message: "Could not open Vishnu+ view." });
        }
      });
      return true;
    }
    if (message.type !== "PORTAL_REFRESH_DASHBOARD") return false;
    const respond = (result) => {
      if (disposed || !isContextValid()) {
        teardown();
        console.debug("Portal extension context is no longer available; stopped portal integration.");
        return;
      }
      try {
        sendResponse(result);
      } catch {
        if (!isContextValid()) {
          teardown();
          console.debug("Portal extension context is no longer available; stopped portal integration.");
        }
      }
    };
    void refreshDashboard().then(respond, () => {
      respond({ ok: false, message: "Could not refresh from the portal." });
    });
    return true;
  }

  async function initialize() {
    runtimeId = await safeChromeCall(() => chrome.runtime.id, null);
    if (disposed || !runtimeId) return;
    globalThis.__campuslyPortalContentInstalled = { isContextValid, teardown };
    window.addEventListener("message", handlePortalMessage);
    window.addEventListener("focus", verifySessionOnFocus);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", handleVisibilityChange);
    try {
      window.postMessage({
        source: MESSAGE_SOURCE,
        version: 1,
        command: "request-observer-id"
      }, location.origin);
    } catch {
      console.debug("Portal observer handshake could not be sent.");
    }
    await safeChromeCall(() => chrome.runtime.onMessage.addListener(runtimeMessageListener), undefined);
    if (!disposed) {
      scheduleMidnightRefresh();
      startRouteMonitoring();
    }
  }

  void initialize().catch(() => {
    if (teardownIfInvalid()) return;
    console.warn("Could not initialize portal integration.");
  });
})();
