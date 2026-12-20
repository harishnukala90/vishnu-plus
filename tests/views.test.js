import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  renderOverview,
  renderSubjectCards,
  renderTodaySchedule,
  renderPeriodDay,
  renderTimetable,
  renderAnalytics,
  renderHolidays,
  populateCalculator,
  getPortalPeriodDays,
  getDefaultPortalPeriodDayIndex
} from "../modules/views.js";
import { getCurrentWeekDateKeys, getIndiaDateKey } from "../modules/date-time.js";

class FakeElement {
  constructor() {
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.classList = { toggle() {} };
    this.attributes = {};
    this.setAttribute = (name, value) => { this.attributes[name] = value; };
    this.textContent = "";
    this.innerHTML = "";
  }
}

test("object semester dates render as labels without object coercion in any view", (t) => {
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };
  const cell = {
    key: "2026-12-14|1",
    date: "2026-12-14",
    day: "MON",
    period: 1,
    start: "09:00",
    end: "09:50",
    code: "IDS",
    name: "Intro to Data",
    faculty: "Demo Faculty",
    notes: "",
    status: "present"
  };
  const model = {
    overall: { held: 10, attended: 8, percent: 80 },
    subjects: [{ code: "IDS", name: "Intro to Data", held: 10, attended: 8, percent: 80, needed: 0, canMiss: 0 }],
    student: { name: "Alex Example", roll: "DEMO-0001", className: "Demo Class" },
    semester: { number: 4, from: "2026-12-14", to: "2027-05-08" },
    scopeLabel: "2026–27",
    capturedDate: "2026-12-14",
    target: 75,
    college: null,
    trend: [{ date: "2026-12-14", percent: 80 }],
    week: { label: "Week of 14 Dec 2026", cells: [cell] },
    today: [{ period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Intro to Data", faculty: "Demo Faculty", status: "present" }],
    timetable: {
      MON: [{ period: 1, code: "IDS", name: "Intro to Data", faculty: "Demo Faculty" }],
      TUE: [], WED: [], THU: [], FRI: [], SAT: []
    },
    timing: { start: "09:00", periods: 1, minutes: 50 }
  };

  renderOverview(75, [], model);
  const subjectCards = new FakeElement();
  elements.set("#test-subject-cards", subjectCards);
  renderSubjectCards(subjectCards, 75, false, model);
  renderPeriodDay(0, [], model, {}, -1);
  renderTimetable([], "week", 0, model);
  renderTimetable([], "day", 0, model);
  renderAnalytics(75, model);
  populateCalculator(model);

  const renderedText = [...elements.values()]
    .flatMap((element) => [element.textContent, element.innerHTML])
    .join("\n");
  assert.doesNotMatch(renderedText, /\[object Object\]/);
  assert.equal(elements.get("#welcome-name").textContent, "Alex Example");
  assert.match(elements.get("#dashboard-eyebrow").textContent, /SEMESTER 4/);
  assert.match(elements.get("#period-summary").innerHTML, /Semester 4 · 14 Dec 2026 – 8 May 2027/);
  assert.match(elements.get("#timetable-scope").textContent, /Semester 4 · 14 Dec 2026 – 8 May 2027/);
  assert.match(elements.get("#analytics-scope").textContent, /Semester 4 · 14 Dec 2026 – 8 May 2027/);
});

test("empty holiday schedule explains the closure and previews the next class day", (t) => {
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const schedule = new FakeElement();
  globalThis.document = {
    querySelector(selector) {
      return selector === "#today-schedule" ? schedule : new FakeElement();
    }
  };

  renderTodaySchedule([], {
    capturedDate: "2026-12-20",
    today: [],
    holiday: { active: true, reason: "Campus maintenance" },
    timetable: {
      MON: [{ period: 1, code: "IDS", name: "Intro to Data", faculty: "Demo Faculty" }],
      TUE: [], WED: [], THU: [], FRI: [], SAT: []
    }
  });

  assert.match(schedule.innerHTML, /Holiday(?: · Sunday)?/);
  assert.match(schedule.innerHTML, /Campus maintenance/);
  assert.match(schedule.innerHTML, /Monday, Dec 21/);
  assert.match(schedule.innerHTML, /Intro to Data/);
  assert.match(schedule.innerHTML, /Scheduled/);
});

test("Sunday uses the device India date, holiday badge, and 12-hour next-day periods", (t) => {
  const NativeDate = globalThis.Date;
  const previousDocument = globalThis.document;
  const frozenNow = "2026-12-19T20:00:00.000Z";
  class FixedDate extends NativeDate {
    constructor(...args) {
      super(...(args.length ? args : [frozenNow]));
    }

    static now() {
      return NativeDate.parse(frozenNow);
    }
  }
  globalThis.Date = FixedDate;
  t.after(() => { globalThis.Date = NativeDate; });
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };
  const today = getIndiaDateKey();
  renderTodaySchedule([], {
    capturedDate: "2026-12-19",
    today: [{ period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Old captured class" }],
    timetable: {
      MON: [{ period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Intro to Data", faculty: "Demo Faculty" }],
      TUE: [], WED: [], THU: [], FRI: [], SAT: []
    }
  });

  assert.equal(today, "2026-12-20");
  const schedule = elements.get("#today-schedule");
  assert.match(schedule.innerHTML, /Holiday · Sunday/);
  assert.match(schedule.innerHTML, /Monday, Dec 21/);
  assert.match(schedule.innerHTML, /9:00 AM – 9:50 AM/);
  assert.doesNotMatch(schedule.innerHTML, /Old captured class/);
});

test("Sunday holiday data shows the dashboard banner, holiday schedule, preview, and next holiday", (t) => {
  const NativeDate = globalThis.Date;
  const previousDocument = globalThis.document;
  const frozenNow = "2026-12-19T20:00:00.000Z";
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [frozenNow])); }
    static now() { return NativeDate.parse(frozenNow); }
  }
  globalThis.Date = FixedDate;
  t.after(() => { globalThis.Date = NativeDate; });
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };
  const model = {
    overall: { held: 20, attended: 17, percent: 85 },
    subjects: [],
    student: { name: "Example Student", roll: "DEMO-0001", className: "Demo Class" },
    semester: { number: 4, from: "2026-12-14", to: "2027-05-08" },
    scopeLabel: "2026-27",
    capturedDate: "2026-12-20",
    target: 75,
    college: null,
    holiday: { active: true, reason: "Sunday", date: "2026-12-20" },
    holidayToday: { date: "2026-12-20", holiday: true, reason: "Sunday" },
    holidays: [{ id: "christmas", date: "2026-12-25", name: "Christmas", type: "FESTIVAL" }],
    week: { days: [], cells: [] },
    today: [{ period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Captured Sunday class" }],
    timetable: {
      MON: [{ period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures" }],
      TUE: [], WED: [], THU: [], FRI: [], SAT: []
    },
    timing: { start: "09:00", periods: 1, minutes: 50 }
  };

  renderOverview(75, [], model);

  assert.equal(elements.get("#dashboard-holiday-banner").hidden, false);
  assert.match(elements.get("#dashboard-holiday-banner").innerHTML, /Today is a holiday, no classes are held/);
  assert.match(elements.get("#dashboard-holiday-banner").innerHTML, /Sunday/);
  assert.match(elements.get("#today-schedule").innerHTML, /Holiday · Sunday/);
  assert.match(elements.get("#today-schedule").innerHTML, /Monday, Dec 21/);
  assert.doesNotMatch(elements.get("#today-schedule").innerHTML, /Captured Sunday class/);
  assert.match(elements.get("#next-holiday-card").innerHTML, /Next holiday:.*Christmas.*Fri, Dec 25.*in 5 days/);
});

test("weekly timetable keeps time labels inside their column beside merged lab rows", (t) => {
  const NativeDate = globalThis.Date;
  const frozenNow = "2026-12-19T20:00:00.000Z";
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [frozenNow])); }
    static now() { return NativeDate.parse(frozenNow); }
  }
  globalThis.Date = FixedDate;
  t.after(() => { globalThis.Date = NativeDate; });
  const elements = new Map();
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };
  const dates = getCurrentWeekDateKeys();
  const periods = Array.from({ length: 8 }, (_, index) => {
    const period = index + 1;
    return {
      period,
      code: period === 5 || period === 6 ? "OS LAB" : "IDS",
      name: period === 5 || period === 6 ? "Operating Systems Lab" : "Data Structures",
      faculty: "Demo Faculty"
    };
  });
  const model = {
    semester: 4,
    student: { className: "Demo Class" },
    subjects: [{ code: "IDS", name: "Data Structures" }, { code: "OS LAB", name: "Operating Systems Lab" }],
    timetable: Object.fromEntries(["MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => [day, periods])),
    week: { days: [{ date: dates[0], day: "MON", holidayReason: "Founders Day" }], cells: [] },
    holidays: [{ date: "2026-12-25", name: "Christmas", type: "FESTIVAL" }],
    timing: {
      start: "09:00", periods: 8, minutes: 50,
      shortBreaks: [{ afterPeriod: 2, durationMinutes: 20 }],
      lunchAfter: 4, lunchMinutes: 60
    }
  };

  renderTimetable([], "week", 0, model);
  const html = elements.get("#timetable-content").innerHTML;

  assert.match(html, /Break · 10:40 AM – 11:00 AM \(20 min\)/);
  assert.match(html, /Lunch break · 12:40 PM – 1:40 PM \(60 min\)/);
  assert.match(html, /grid-row:8 \/ span 2/);
  assert.match(html, /Holiday · Founders Day/);
  assert.match(html, /Holiday · Christmas/);
  assert.match(html, /Demo Faculty/);
  const cells = [...html.matchAll(/<div role="gridcell" class="timetable-cell[^"]*"[^>]*>([\s\S]*?)<\/div>/g)];
  assert.ok(cells.length > 0);
  assert.ok(cells.every(([, visible]) => !/\b(?:AM|PM)\b|Demo Faculty/.test(visible)));

  const timeRows = [...html.matchAll(/<div role="rowheader" class="timetable-time[^"]*" style="grid-column:1;grid-row:(\d+)" aria-label="([^"]*)" title="Period \d+">([\s\S]*?)<\/div>/g)];
  assert.equal(timeRows.length, 8);
  assert.equal(new Set(timeRows.map(([, row]) => row)).size, 8);
  assert.ok(timeRows.every(([, , accessibleLabel, markup]) => {
    const parts = [...markup.matchAll(/<span class="time-part time-(?:start|end)">([^<]+)<\/span>/g)];
    return accessibleLabel.includes(" – ")
      && parts.length === 2
      && parts.every(([, label]) => label.length <= 8);
  }));
  const css = readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const gridRule = [...css.matchAll(/\.timetable-grid\s*\{([^}]+)\}/g)]
    .map(([, rule]) => rule)
    .find((rule) => rule.includes("grid-template-columns"));
  const timeRules = [...css.matchAll(/\.timetable-time\s*\{([^}]+)\}/g)];
  const timeRule = timeRules[timeRules.length - 1]?.[1];
  const timePartRule = css.match(/\.timetable-time > \.time-part\s*\{([^}]+)\}/)?.[1];
  assert.match(gridRule, /minmax\(100px,/);
  assert.match(timeRule, /overflow:\s*hidden/);
  assert.match(timePartRule, /max-width:\s*100%/);
  assert.match(timePartRule, /white-space:\s*nowrap/);
});

test("holiday view prompts before capture and filters upcoming from past holidays", (t) => {
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const content = new FakeElement();
  globalThis.document = { querySelector: () => content };
  renderHolidays(null);
  assert.match(content.innerHTML, /Open the portal&#39;s Holidays page once to load holidays/);
  assert.match(content.innerHTML, /Open the portal&#39;s Holidays page once with Vishnu\+ off so it can capture the list/);
  renderHolidays({ holidayDataAvailable: true, holidays: [], holidayNotes: { "2027": "Government order note." } });
  assert.match(content.innerHTML, /The captured holiday list is empty/);
  assert.match(content.innerHTML, /Government order note/);
  assert.doesNotMatch(content.innerHTML, /Open the portal&#39;s Holidays page once to load holidays/);

  const today = getIndiaDateKey();
  const shiftDate = (offset) => {
    const date = new Date(`${today}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  renderHolidays({
    holidayDataAvailable: true,
    holidays: [
      { date: shiftDate(-1), name: "Past holiday", type: "NATIONAL" },
      { date: shiftDate(1), name: "Coming holiday", type: "FESTIVAL" }
    ],
    semester: { from: today, to: shiftDate(3) },
    holidayNotes: { "2027": "Government order note." }
  });
  assert.match(content.innerHTML, /Coming holiday/);
  assert.match(content.innerHTML, /Festival/);
  assert.match(content.innerHTML, /holiday-filter-chip active[^>]*data-holiday-filter="upcoming"/);
  assert.match(content.innerHTML, /Government order note/);
  assert.doesNotMatch(content.innerHTML, /Past holiday/);
  renderHolidays({
    holidayDataAvailable: true,
    holidays: [
      { date: shiftDate(-1), name: "Past holiday", type: "NATIONAL" },
      { date: shiftDate(1), name: "Coming holiday", type: "FESTIVAL" }
    ],
    semester: { from: today, to: shiftDate(3) }
  }, "past");
  assert.match(content.innerHTML, /Past holiday/);
  assert.doesNotMatch(content.innerHTML, new RegExp(`datetime="${shiftDate(1)}"`));
});

test("holiday view highlights Christmas five days ahead and groups tagged holidays", (t) => {
  const NativeDate = globalThis.Date;
  const previousDocument = globalThis.document;
  const frozenNow = "2026-12-19T20:00:00.000Z";
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [frozenNow])); }
    static now() { return NativeDate.parse(frozenNow); }
  }
  globalThis.Date = FixedDate;
  t.after(() => { globalThis.Date = NativeDate; });
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };

  renderHolidays({
    holidayDataAvailable: true,
    semester: { from: "2026-12-14", to: "2027-05-08" },
    holidayNotes: { "2027": "Government-order note for 2027." },
    holidays: [
      { date: "2026-12-25", name: "Christmas", type: "FESTIVAL", category: "REGULAR" },
      { date: "2026-12-13", name: "Past holiday", type: "NATIONAL", category: "REGULAR" },
      { date: "2027-01-01", name: "Municipal Elections — Polling day notice", type: "COLLEGE", category: "CLASS_SUSPENDED" },
      { date: "2027-01-03", name: "Sunday observance", type: "PUBLIC", category: "REGULAR" }
    ]
  });

  const content = elements.get("#holidays-content");
  assert.match(content.innerHTML, /UP NEXT/);
  assert.match(content.innerHTML, /Christmas/);
  assert.match(content.innerHTML, /In 5 days/);
  assert.match(content.innerHTML, /Fri, Dec 25/);
  assert.match(content.innerHTML, /CLASS SUSPENDED|Class suspended/);
  assert.match(content.innerHTML, /On a Sunday/);
  assert.match(content.innerHTML, /Municipal Elections — Polling day notice/);
  assert.match(content.innerHTML, /December 2026/);
  assert.equal(elements.get("#holidays-semester-count").textContent, "3 holidays this semester");

  renderHolidays({
    holidayDataAvailable: true,
    semester: { from: "2026-12-14", to: "2027-05-08" },
    holidays: [
      { date: "2026-12-25", name: "Christmas", type: "FESTIVAL" },
      { date: "2026-12-13", name: "Past holiday", type: "NATIONAL" },
      { date: "2027-01-01", name: "Municipal Elections — Polling day notice", type: "COLLEGE", category: "CLASS_SUSPENDED" },
      { date: "2027-01-03", name: "Sunday observance", type: "PUBLIC" }
    ]
  }, "semester");
  assert.doesNotMatch(content.innerHTML, /Past holiday/);
  assert.match(content.innerHTML, /Christmas/);
  assert.doesNotMatch(content.innerHTML, /holiday-filter-chip active[^>]*data-holiday-filter="upcoming"/);
});

test("period attendance sorts shuffled days Mon 14 to Sat 19, skips Sunday, greys holidays, defaults smartly, and stacks times", (t) => {
  const NativeDate = globalThis.Date;
  const previousDocument = globalThis.document;
  const frozenNow = "2026-12-19T20:00:00.000Z"; // Sun Dec 20, 2026 01:30 AM IST
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [frozenNow])); }
    static now() { return NativeDate.parse(frozenNow); }
  }
  globalThis.Date = FixedDate;
  t.after(() => { globalThis.Date = NativeDate; });
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };

  const model = {
    semester: { number: 4, from: "2026-12-14", to: "2027-05-08" },
    student: { className: "Demo Class" },
    subjects: [{ code: "IDS", name: "Data Structures" }],
    weekdays: ["FRI", "MON", "SAT", "THU", "TUE", "WED"],
    holidays: [{ date: "2026-12-16", name: "Midweek Festival", type: "FESTIVAL" }],
    timing: {
      start: "09:00", periods: 4, minutes: 50,
      shortBreaks: [{ afterPeriod: 2, durationMinutes: 20 }],
      lunchAfter: 3, lunchMinutes: 60
    },
    week: {
      label: "Dec 14–19, 2026",
      days: [
        { date: "2026-12-18", day: "FRI" },
        { date: "2026-12-14", day: "MON" },
        { date: "2026-12-19", day: "SAT" },
        { date: "2026-12-20", day: "SUN" },
        { date: "2026-12-17", day: "THU" },
        { date: "2026-12-15", day: "TUE" },
        { date: "2026-12-16", day: "WED" }
      ],
      cells: [
        { key: "2026-12-14|1", date: "2026-12-14", day: "MON", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" },
        { key: "2026-12-18|1", date: "2026-12-18", day: "FRI", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" },
        { key: "2026-12-18|2", date: "2026-12-18", day: "FRI", period: 2, start: "09:50", end: "10:40", code: "IDS", name: "Data Structures", status: "absent" },
        { key: "2026-12-18|3", date: "2026-12-18", day: "FRI", period: 3, start: "11:00", end: "11:50", code: "IDS", name: "Data Structures", status: "present" },
        { key: "2026-12-18|4", date: "2026-12-18", day: "FRI", period: 4, start: "12:50", end: "13:40", code: "IDS", name: "Data Structures", status: "present" }
      ]
    },
    timetable: {}
  };

  // Default on Sunday with no Sat data -> picks latest date with data (FRI 18, index 4)
  renderPeriodDay(-1, [], model, {}, -1);
  const tabsHtml = elements.get("#period-day-tabs").innerHTML;
  const chipLabels = [...tabsHtml.matchAll(/<span>([A-Z]{3})<\/span><strong>(\d+)<\/strong>/g)]
    .map(([, day, date]) => `${day} ${date}`);
  assert.deepEqual(chipLabels, ["MON 14", "TUE 15", "WED 16", "THU 17", "FRI 18", "SAT 19"]);
  assert.doesNotMatch(tabsHtml, /SUN/);
  assert.match(tabsHtml, /class="day-tab\s+holiday-day" data-period-day="2" data-date="2026-12-16"[^>]*title="Midweek Festival"/);
  assert.match(tabsHtml, /class="day-tab active\s*" data-period-day="4"/);
  assert.equal(elements.get("#period-day-prev").disabled, false);
  assert.equal(elements.get("#period-day-next").disabled, false);

  // Stacked two-line start/end times in period rows and break/lunch rows
  const periodListHtml = elements.get("#period-list").innerHTML;
  assert.match(periodListHtml, /<div class="period-time" aria-label="9:00 AM – 9:50 AM"><span class="time-part time-start">9:00 AM<\/span><span class="time-part time-end">9:50 AM<\/span><small>Period 1<\/small><\/div>/);
  assert.match(periodListHtml, /<div class="break-row"><div class="break-time" aria-label="10:40 AM – 11:00 AM"><span class="time-part time-start">10:40 AM<\/span><span class="time-part time-end">11:00 AM<\/span><\/div><b>Break<\/b><span>20 min<\/span><\/div>/);
  assert.match(periodListHtml, /<div class="break-row"><div class="break-time" aria-label="11:50 AM – 12:50 PM"><span class="time-part time-start">11:50 AM<\/span><span class="time-part time-end">12:50 PM<\/span><\/div><b>Lunch break<\/b><span>60 min<\/span><\/div>/);

  // Selecting boundary days disables the respective arrow
  renderPeriodDay(0, [], model, {}, -1);
  assert.equal(elements.get("#period-day-prev").disabled, true);
  assert.equal(elements.get("#period-day-next").disabled, false);

  renderPeriodDay(5, [], model, {}, -1);
  assert.equal(elements.get("#period-day-prev").disabled, false);
  assert.equal(elements.get("#period-day-next").disabled, true);

  // Selecting holiday Wed 16 shows holiday message
  renderPeriodDay(2, [], model, {}, -1);
  assert.match(elements.get("#period-list").innerHTML, /Midweek Festival/);

  // Today has data -> defaults to today even when a later date also has data
  const friNow = "2026-12-18T05:00:00.000Z";
  class FridayDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [friNow])); }
    static now() { return NativeDate.parse(friNow); }
  }
  globalThis.Date = FridayDate;
  const withSat = {
    ...model,
    week: {
      ...model.week,
      cells: [
        ...model.week.cells,
        { key: "2026-12-19|1", date: "2026-12-19", day: "SAT", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" }
      ]
    }
  };
  const sortedDays = getPortalPeriodDays(withSat, {}, -1);
  assert.equal(getDefaultPortalPeriodDayIndex(sortedDays), 4);
  assert.equal(sortedDays[4].date, "2026-12-18");
});

test("period attendance keeps MON 14 to SAT 19 order across adapter, arrows, and week switches", async (t) => {
  await import("../modules/portal-adapter.js");
  const previousDocument = globalThis.document;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const elements = new Map();
  globalThis.document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new FakeElement());
      return elements.get(selector);
    }
  };

  const model = globalThis.PortalAdapter.buildModel([
    {
      path: "/api/college/student/me/dashboard",
      data: {
        date: "2026-12-18",
        student: { name: "Example Student", rollNumber: "DEMO-0001" },
        attendance: { currentSemester: 4, total: { held: 6, attended: 6, percent: 100 }, subjects: [] },
        periods: [],
        weeklyAttendance: {
          weekLabel: "Dec 14–19, 2026",
          days: [
            { date: "2026-12-18", day: "FRI" },
            { date: "2026-12-14", day: "MON" },
            { date: "2026-12-19", day: "SAT" },
            { date: "2026-12-20", day: "SUN" },
            { date: "2026-12-17", day: "THU" },
            { date: "2026-12-15", day: "TUE" },
            { date: "2026-12-16", day: "WED" }
          ],
          cells: {
            fri: { date: "2026-12-18", day: "FRI", periodNumber: 1, code: "IDS", subjectName: "Data Structures", startTime: "09:00", endTime: "09:50", status: "PRESENT" },
            mon: { date: "2026-12-14", day: "MON", periodNumber: 1, code: "IDS", subjectName: "Data Structures", startTime: "09:00", endTime: "09:50", status: "PRESENT" }
          }
        }
      }
    }
  ]);

  const history = {
    "2026-12-11|1": { key: "2026-12-11|1", date: "2026-12-11", day: "FRI", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" },
    "2026-12-07|1": { key: "2026-12-07|1", date: "2026-12-07", day: "MON", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" },
    "2026-12-13|1": { key: "2026-12-13|1", date: "2026-12-13", day: "SUN", period: 1, start: "09:00", end: "09:50", code: "IDS", name: "Data Structures", status: "present" }
  };

  const chipLabels = () => [...elements.get("#period-day-tabs").innerHTML.matchAll(/<span>([A-Z]{3})<\/span><strong>(\d+)<\/strong>/g)]
    .map(([, day, date]) => `${day} ${date}`);

  // Current week: shuffled API days render MON 14 .. SAT 19, no Sunday
  const currentWeekIndex = renderPeriodDay(0, [], model, history, -1);
  assert.equal(currentWeekIndex, 1);
  assert.deepEqual(chipLabels(), ["MON 14", "TUE 15", "WED 16", "THU 17", "FRI 18", "SAT 19"]);
  assert.match(elements.get("#period-summary").innerHTML, /Monday, (?:14 Dec|Dec 14)/);

  // Arrow right moves to later day, arrow left moves back to earlier day
  const currentDays = getPortalPeriodDays(model, history, currentWeekIndex);
  assert.deepEqual(currentDays.map((item) => `${item.short} ${Number(item.date.slice(-2))}`), ["MON 14", "TUE 15", "WED 16", "THU 17", "FRI 18", "SAT 19"]);
  renderPeriodDay(1, [], model, history, currentWeekIndex);
  assert.match(elements.get("#period-summary").innerHTML, /Tuesday, (?:15 Dec|Dec 15)/);
  renderPeriodDay(0, [], model, history, currentWeekIndex);
  assert.match(elements.get("#period-summary").innerHTML, /Monday, (?:14 Dec|Dec 14)/);

  // Switching to previous week keeps the exact same weekday order, skipping Sunday
  renderPeriodDay(0, [], model, history, 0);
  assert.deepEqual(chipLabels(), ["MON 7", "TUE 8", "WED 9", "THU 10", "FRI 11", "SAT 12"]);
  assert.doesNotMatch(elements.get("#period-day-tabs").innerHTML, /SUN/);
  assert.match(elements.get("#period-summary").innerHTML, /Monday, (?:7 Dec|Dec 7)/);
});
