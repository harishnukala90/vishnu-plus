export function activeTheme(theme = null) {
  if (theme === "light" || theme === "dark") return theme;
  if (typeof document !== "undefined" && document.documentElement?.dataset?.theme) {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  }
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function themeLogoPath(theme = null) {
  return activeTheme(theme) === "dark"
    ? "assets/icons/logo-dark.svg"
    : "assets/icons/logo-light.svg";
}

export function themeLogoUrl(theme = null) {
  if (typeof chrome !== "undefined" && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(themeLogoPath(theme));
  }
  return themeLogoPath(theme);
}

export function syncThemeLogos(root = typeof document !== "undefined" ? document : null, theme = null) {
  if (!root?.querySelectorAll) return;
  const path = themeLogoPath(theme);
  root.querySelectorAll("[data-theme-logo]").forEach((image) => {
    if (!image?.setAttribute) return;
    if (image.getAttribute?.("src") !== path) image.setAttribute("src", path);
    if (!image.__vishnuLogoFallbackBound && typeof image.addEventListener === "function") {
      image.__vishnuLogoFallbackBound = true;
      image.addEventListener("error", () => {
        const badge = root.createElement ? root.createElement("span") : null;
        if (badge && image.parentNode) {
          badge.className = "vishnu-logo-fallback";
          badge.setAttribute("aria-label", "Vishnu+");
          badge.textContent = "V+";
          image.replaceWith(badge);
          return;
        }
        image.style && (image.style.display = "none");
      }, { once: true });
    }
  });
  const favicon = root.querySelector?.('link[rel="icon"][type="image/png"]');
  if (favicon) favicon.href = "assets/icons/icon-32.png";
}
