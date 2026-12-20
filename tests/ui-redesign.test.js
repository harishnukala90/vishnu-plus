import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
const html = await readFile(new URL("../popup.html", import.meta.url), "utf8");
const css = await readFile(new URL("../popup.css", import.meta.url), "utf8");

test("toolbar opens the portal instead of showing the popup", () => {
  assert.equal(manifest.action.default_popup, undefined);
  assert.equal(manifest.action.default_title, "Vishnu+");
});

test("capture export and reduced-effects control live in collapsed advanced settings", () => {
  assert.doesNotMatch(html, /Debug: captured data|Sample data|Restore sample|Workspace|open-dashboard/);
  assert.match(html, /<details class="advanced-settings card">[\s\S]*?id="export-captured"[\s\S]*?<\/details>/);
  assert.match(html, /id="settings-reduce-effects"/);
  assert.match(html, /Open the portal and sign in/);
  assert.match(css, /html\.reduce-effects \.sidebar, html\.reduce-effects \.topbar, html\.reduce-effects \.card \{ backdrop-filter: none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test("dashboard keeps the attendance donut, heading scale, and footer clear of the overlay toggle", () => {
  assert.match(css, /background: conic-gradient\(var\(--green\) 0 var\(--attendance-ratio/);
  assert.match(css, /\.ring-wrap \.attendance-ring::after \{[^}]*inset: 14px;[^}]*background: var\(--page\)/);
  assert.match(css, /\.ring-center span \{ color: var\(--muted\) !important/);
  assert.match(css, /#welcome-name \{ font: inherit !important/);
  assert.match(css, /padding: 26px clamp\(16px, 2\.2vw, 34px\) calc\(42px \+ 24px\)/);
  assert.match(css, /\.chart-caption \{ display: flex; flex-wrap: wrap/);
});
