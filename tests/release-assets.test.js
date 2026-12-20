import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { themeLogoPath, activeTheme } from "../modules/theme-logo.js";

test("theme logo helper selects the matching SVG", () => {
  assert.equal(themeLogoPath("light"), "assets/icons/logo-light.svg");
  assert.equal(themeLogoPath("dark"), "assets/icons/logo-dark.svg");
  assert.equal(activeTheme("light"), "light");
  assert.equal(activeTheme("dark"), "dark");
});

test("manifest and action icons point to existing PNG files", () => {
  const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
  for (const size of ["16", "32", "48", "128"]) {
    const manifestPath = manifest.icons[size];
    const actionPath = manifest.action.default_icon[size];
    assert.equal(manifestPath, `assets/icons/icon-${size}.png`);
    assert.equal(actionPath, manifestPath);
    assert.ok(fs.existsSync(path.resolve(manifestPath)));
  }
  assert.equal(manifest.action.default_title, "Vishnu+");
});

test("release files contain no old logo references", () => {
  const files = ["popup.html", "dashboard/index.html", "popup.css", "content.js", "manifest.json", "README.md"];
  const text = files.map((file) => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "").join("\n");
  assert.doesNotMatch(text, /brand-mark[^<]*>V\+|empty-state-mark[^<]*>V\+/);
  assert.doesNotMatch(text, /icon-[0-9]+\.ico|old-logo|assets\/e-logo/);
});

test("Original site toggle base styles remain the existing button style", () => {
  const css = fs.readFileSync("popup.css", "utf8");
  assert.match(css, /\.portal-toggle \{\s*position: relative;/);
  assert.match(css, /border-radius: 22px; color: #fff; background: #6254dc;/);
  assert.match(css, /\.portal-toggle:hover \{ transform: translateY\(-2px\); box-shadow: 0 11px 30px rgba\(37, 34, 86, \.3\); \}/);
});

test("popup and JavaScript templates contain no inline handlers or javascript URLs", () => {
  const roots = ["popup.html", "popup.js", "content.js", "main-world.js", "background.js", "modules"];
  const inlineHandler = /<[^>]+\son[a-z]+\s*=|["'`]on[a-z]+\s*=\s*["'`]|\\son[a-z]+\s*=\s*["']/i;
  const javascriptUrl = /javascript\s*:/i;
  function collect(target) {
    if (!fs.existsSync(target)) return [];
    if (!fs.statSync(target).isDirectory()) return [target];
    return fs.readdirSync(target).flatMap((name) => collect(path.join(target, name)));
  }
  for (const root of roots) {
    for (const file of collect(root)) {
      if (!/\.(?:html|js|mjs)$/.test(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(text, inlineHandler, `${file} contains an inline handler`);
      assert.doesNotMatch(text, javascriptUrl, `${file} contains a javascript URL`);
    }
  }
});

test("popup imports and defines every startup helper it calls", () => {
  const popup = fs.readFileSync("popup.js", "utf8");
  assert.match(popup, /import\s+\{\s*syncThemeLogos\s*\}\s+from\s+"\.\/modules\/theme-logo\.js"/);
  assert.match(popup, /syncThemeLogos\(/);
  const brand = fs.readFileSync("modules/theme-logo.js", "utf8");
  assert.match(brand, /export function syncThemeLogos/);
});

test("production DOM code never replaces dataset or DOM collection objects", () => {
  const roots = ["popup.js", "content.js", "modules"];
  function collect(target) {
    if (!fs.existsSync(target)) return [];
    if (!fs.statSync(target).isDirectory()) return [target];
    return fs.readdirSync(target).flatMap((name) => collect(path.join(target, name)));
  }
  for (const root of roots) {
    for (const file of collect(root)) {
      if (!/\.(?:js|mjs)$/.test(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(text, /\.(?:dataset|classList|style|children)\s*=/);
    }
  }
});

test("manifest and code asset paths resolve to existing files", () => {
  const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
  for (const value of Object.values(manifest.icons || {})) {
    assert.ok(fs.existsSync(path.resolve(value)), `missing manifest icon: ${value}`);
  }
  for (const value of Object.values(manifest.action?.default_icon || {})) {
    assert.ok(fs.existsSync(path.resolve(value)), `missing action icon: ${value}`);
  }
  const sourceFiles = ["popup.html", "popup.js", "content.js", "modules/theme-logo.js", "scripts/render-icons.mjs"];
  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/(?:getURL\(["']|src=["']|href=["'])([^"']+\.(?:svg|png|css|html)(?:\?[^"']*)?)["']/g)) {
      const assetPath = match[1].split("?")[0];
      assert.ok(fs.existsSync(path.resolve(assetPath)), `${file} references missing asset: ${assetPath}`);
    }
  }
});
