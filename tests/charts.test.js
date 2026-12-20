import test from "node:test";
import assert from "node:assert/strict";
import { drawOverviewChart } from "../modules/charts.js";

test("overview ring uses the portal's reported overall percentage", (t) => {
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const styles = {};
  const attributes = {};
  const chart = {
    style: { setProperty: (name, value) => { styles[name] = value; } },
    setAttribute: (name, value) => { attributes[name] = value; }
  };
  globalThis.document = { querySelector: (selector) => selector === "#overview-chart" ? chart : null };

  drawOverviewChart({ overall: { attended: 3, held: 10, percent: 30.6 } });

  assert.equal(styles["--attendance-ratio"], "30.6%");
  assert.equal(attributes["aria-label"], "Attendance: 30.6% present, 7 classes absent");
});
