import test from "node:test";
import assert from "node:assert/strict";
import { classesNeeded, futurePercentage, percentage, safeClassesToMiss } from "../modules/calculations.js";

test("classes needed rounds up to the first whole class that reaches the target", () => {
  const needed = classesNeeded(31, 45, 75);
  assert.equal(needed, 11);
  assert.ok((31 + needed) / (45 + needed) >= 0.75);
  assert.ok((31 + needed - 1) / (45 + needed - 1) < 0.75);
});

test("students already at or above the target need no recovery classes", () => {
  assert.equal(classesNeeded(36, 48, 75), 0);
  assert.equal(classesNeeded(42, 50, 85), 4);
});

test("safe-to-miss calculation preserves the threshold and blocks below-target bunks", () => {
  const safe = safeClassesToMiss(42, 50, 75);
  assert.equal(safe, 6);
  assert.ok((42 / (50 + safe)) >= 0.75);
  assert.ok((42 / (50 + safe + 1)) < 0.75);
  assert.equal(safeClassesToMiss(31, 45, 75), 0);
});

test("future attendance accounts for both attended and missed classes", () => {
  assert.equal(percentage(42, 50), 84);
  assert.equal(futurePercentage(31, 45, 5, "attend"), 72);
  assert.equal(futurePercentage(31, 45, 5, "miss"), 62);
});

test("invalid inputs do not produce success-shaped calculations", () => {
  assert.equal(classesNeeded(10, 10, 100), null);
  assert.equal(safeClassesToMiss(12, 10, 75), null);
  assert.equal(futurePercentage(10, 10, -1, "attend"), null);
  assert.equal(futurePercentage(10, 10, 1, "unknown"), null);
});
