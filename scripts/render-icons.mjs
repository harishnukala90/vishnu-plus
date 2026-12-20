import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const root = path.resolve(".");
const source = path.join(root, "assets", "icons", "logo-light.svg");
const outputDir = path.join(root, "assets", "icons");
fs.mkdirSync(outputDir, { recursive: true });
const svg = fs.readFileSync(source);

for (const size of [16, 32, 48, 128]) {
  const renderer = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    background: "rgba(0,0,0,0)"
  });
  fs.writeFileSync(path.join(outputDir, `icon-${size}.png`), renderer.render().asPng());
}
