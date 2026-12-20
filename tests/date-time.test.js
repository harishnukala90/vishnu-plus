import test from "node:test";
import assert from "node:assert/strict";
import { formatTime12, formatTimeRange, getCurrentWeekDateKeys, getIndiaDateKey } from "../modules/date-time.js";

test("24-hour times render as 12-hour times without changing malformed input", () => {
  assert.equal(formatTime12("09:00"), "9:00 AM");
  assert.equal(formatTime12("12:40"), "12:40 PM");
  assert.equal(formatTime12("13:40"), "1:40 PM");
  assert.equal(formatTime12("13:40:00"), "1:40 PM");
  assert.equal(formatTime12("00:05"), "12:05 AM");
  assert.equal(formatTimeRange("12:40", "13:40"), "12:40 PM – 1:40 PM");
  assert.equal(formatTime12("not-a-time"), "not-a-time");
});

test("current-week dates use Asia/Kolkata and Sunday starts the upcoming week", () => {
  const sundayMorningIndia = new Date("2026-12-19T20:00:00.000Z");
  assert.equal(getIndiaDateKey(sundayMorningIndia), "2026-12-20");
  assert.deepEqual(getCurrentWeekDateKeys(0, sundayMorningIndia), [
    "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"
  ]);
  assert.deepEqual(getCurrentWeekDateKeys(-1, sundayMorningIndia), [
    "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"
  ]);
});
