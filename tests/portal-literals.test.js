import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(".");
const scanRoots = [
  "modules",
  "popup.js",
  "popup.html",
  "popup.css",
  "content.js",
  "background.js",
  "main-world.js",
  "README.md",
  "manifest.json",
  "package.json"
].map((item) => path.join(root, item));

const forbiddenPatterns = [
  /\bcollegeId\s*["']?\s*:/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/
];

const localLiteralsPath = path.join(root, "tests", "private-literals.local.json");
const privatePatterns = fs.existsSync(localLiteralsPath)
  ? (JSON.parse(fs.readFileSync(localLiteralsPath, "utf8")).patterns || []).map((entry) =>
      typeof entry === "string"
        ? new RegExp(entry, "i")
        : new RegExp(entry.source, entry.flags || "")
    )
  : [];

const allPatterns = [...forbiddenPatterns, ...privatePatterns];

function filesUnder(target) {
  if (!fs.existsSync(target)) return [];
  if (!fs.statSync(target).isDirectory()) return [target];
  return fs.readdirSync(target).flatMap((name) => filesUnder(path.join(target, name)));
}

for (const target of scanRoots) {
  for (const file of filesUnder(target)) {
    if (/[/\\]tests[/\\]|[/\\]data[/\\]sample-data\.js$/.test(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    const hit = allPatterns.find((pattern) => pattern.test(text));
    assert.equal(hit, undefined, `${path.relative(root, file)} contains a forbidden literal or token shape`);
  }
}
