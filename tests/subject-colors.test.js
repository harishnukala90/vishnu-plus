import test from "node:test";
import assert from "node:assert/strict";
import { subjectColor, subjectColorPalette } from "../modules/subject-colors.js";

test("subject colors are stable by normalized name and support overrides", () => {
  assert.equal(subjectColor("Operating Systems"), subjectColor(" operating systems "));
  assert.equal(subjectColor("IDS"), subjectColor("IDS"));
  assert.notEqual(subjectColor("IDS"), subjectColor("SMDS"));
  assert.equal(subjectColor("Operating Systems", { "operating systems": "#526A13" }), "#526A13");
  assert.equal(subjectColorPalette().length, 10);
});
