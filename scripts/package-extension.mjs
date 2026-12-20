import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(".");
const dist = path.join(root, "dist");
const zip = path.join(dist, "vishnu-plus-1.0.0.zip");
fs.mkdirSync(dist, { recursive: true });
fs.rmSync(zip, { force: true });

const files = [
  "manifest.json",
  "popup.html",
  "popup.css",
  "popup.js",
  "background.js",
  "content.js",
  "main-world.js",
  "README.md"
];
const dirs = ["assets", "data", "dashboard", "modules"];

if (process.platform === "win32") {
  const list = [...files, ...dirs].map((item) => `'${item}'`).join(",");
  const script = `$items=@(${list}); Compress-Archive -Path $items -DestinationPath '${zip}' -CompressionLevel Optimal -Force`;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { cwd: root, stdio: "inherit" });
} else {
  execFileSync("zip", ["-r", zip, ...files, ...dirs], { cwd: root, stdio: "inherit" });
}
