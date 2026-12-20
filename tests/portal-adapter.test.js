import assert from "node:assert/strict";
import fs from "node:fs";
import "../modules/portal-adapter.js";

const A = globalThis.PortalAdapter;
const file = process.argv[2];
assert.equal(A.classesNeeded(12, 40, 75), 72);
assert.equal(A.safeToMiss(42, 50, 75), 6);
assert.equal(A.classesNeeded(3, 3, 75), 0);
assert.equal(A.buildModel([], { target: 75 }), null);

const captures = [
  {
    path: "/api/college/student/me/dashboard?skip=library",
    data: {
      date: "2025-05-12",
      student: { name: "Example Student", rollNumber: "DEMO-0001" },
      className: "Demo Class",
      attendance: {
        currentSemester: 4,
        total: { held: 10, attended: 8, percent: 80 },
        subjects: [{ code: "IDS", held: 10, attended: 7, percent: 70 }],
        trend: [{ date: "2025-05-12", pct: 80 }]
      },
      periods: [{ periodNumber: 1, code: "IDS", subjectName: "Intro to Data", startTime: "09:00", endTime: "09:50" }],
      weeklyAttendance: {
        weekLabel: "May 12–17, 2025",
        days: [{ date: "2025-05-12", day: "MON", holidayReason: "Campus closure" }],
        cells: {
          monday: {
            date: "2025-05-12", day: "MON", periodNumber: 1,
            code: "IDS", subjectName: "Intro to Data", startTime: "09:00", endTime: "09:50",
            classNotes: "Room changed", status: "NOT_POSTED"
          }
        }
      }
    }
  },
  {
    path: "/api/college/student/me/timetable",
    data: {
      subjects: [{ name: "Intro to Data", shortCode: "ITDS" }],
      timing: {
        collegeStartTime: "09:00",
        periodDurationMinutes: 50,
        numberOfPeriods: 8,
        shortBreaks: [{ afterPeriod: 2, durationMinutes: 20 }],
        lunchBreak: { afterPeriod: 4, durationMinutes: 60 }
      },
      slots: [{ day: "MON", periodNumber: 1, subjectName: "Intro to Data", facultyName: "Demo Faculty" }]
    }
  },
  {
    path: "/api/college/holidays/today",
    data: { date: "2025-05-12", holiday: true, reason: "Campus closure" }
  },
  {
    path: "/api/college/holidays/upcoming",
    data: { date: "2025-05-12", notices: [{ date: "2025-12-25", name: "Winter break" }] }
  },
  {
    path: "/api/college/summer-holidays",
    data: { summerHolidays: [{ startDate: "2026-04-01", holidayName: "Summer vacation" }] }
  }
];
const model = A.buildModel(captures, { target: 75 });
assert.equal(model.student.name, "Example Student");
assert.equal(model.overall.percent, 80);
assert.equal(model.subjects[0].needed, 2);
assert.equal(model.week.cells[0].status, "not_marked");
assert.equal(model.week.cells[0].notes, "Room changed");
assert.equal(model.timetable.MON[0].code, "IDS");
assert.equal(model.timing.shortBreaks[0].durationMinutes, 20);
assert.equal(model.week.days[0].holidayReason, "Campus closure");
assert.equal(model.trend[0].percent, 80);
assert.deepEqual(model.holiday, { active: true, reason: "Campus closure", date: "2025-05-12" });
assert.deepEqual(model.holidayToday, { date: "2025-05-12", holiday: true, reason: "Campus closure" });
assert.equal(model.holidayDataAvailable, true);
assert.deepEqual(model.holidays.map(({ date, name }) => ({ date, name })), [
  { date: "2025-12-25", name: "Winter break" },
  { date: "2026-04-01", name: "Summer vacation" }
]);

const modifiedCaptures = [
  {
    path: "/api/college/student/me/dashboard",
    data: {
      date: "2028-01-12",
      student: { name: "Renamed Student", rollNumber: "NEW-ROLL" },
      className: "NEW-CLASS",
      attendance: {
        currentSemester: { number: 7, from: "2028-01-10", to: "2028-05-20" },
        total: { held: 12, attended: 9, percent: 75 },
        subjects: [{ code: "IDS", held: 12, attended: 9, percent: 75 }],
        trend: [{ date: "2028-01-12", pct: 75 }]
      },
      periods: [
        { periodNumber: 1, code: "IDS", subjectName: "Renamed Data Subject", startTime: "08:00", endTime: "08:50" },
        { periodNumber: 9, code: "IDS", subjectName: "Renamed Data Subject", startTime: "17:20", endTime: "18:10" }
      ],
      weeklyAttendance: { weekLabel: "Jan 12–17, 2028", days: [], cells: {} }
    }
  },
  {
    path: "/api/college/student/me/timetable",
    data: {
      subjects: [{ name: "Renamed Data Subject", shortCode: "RDS" }],
      timing: {
        collegeStartTime: "08:00",
        periodDurationMinutes: 50,
        numberOfPeriods: 9,
        shortBreaks: [{ afterPeriod: 2, durationMinutes: 15 }],
        lunchBreak: { afterPeriod: 5, durationMinutes: 45 }
      },
      slots: [
        { day: "MON", periodNumber: 1, subjectName: "Renamed Data Subject", facultyName: "Prof. New", startTime: "08:00", endTime: "08:50" },
        { day: "TUE", periodNumber: 9, subjectName: "Renamed Data Subject", facultyName: "Prof. New", startTime: "17:20", endTime: "18:10" }
      ]
    }
  }
];
const modifiedModel = A.buildModel(modifiedCaptures, { target: 75 });
assert.equal(modifiedModel.semester.number, 7);
assert.equal(modifiedModel.timing.lunchMinutes, 45);
assert.equal(modifiedModel.timing.lunchAfter, 5);
assert.equal(modifiedModel.timing.periods, 9);
assert.equal(modifiedModel.timetable.TUE[0].name, "Renamed Data Subject");
assert.equal(modifiedModel.today[1].period, 9);

const holidayTimestamp = (value) => ({
  _seconds: Date.parse(value) / 1000,
  _nanoseconds: 0
});
const holidayModel = A.buildModel([
  ...captures,
  {
    path: "/api/college/holidays",
    data: {
      holidays: [
        {
          id: "christmas-college",
          name: "Christmas",
          date: holidayTimestamp("2026-12-24T18:30:00.000Z"),
          type: "COLLEGE",
          category: "REGULAR",
          academicYear: "2026-27",
          hostelersOutingAllowed: false
        },
        {
          id: "christmas-festival",
          name: "Christmas",
          date: holidayTimestamp("2026-12-24T18:30:00.000Z"),
          type: "FESTIVAL",
          category: "REGULAR",
          academicYear: "2026-27",
          hostelersOutingAllowed: true
        },
        {
          id: "municipal-election",
          name: "Municipal Elections — Polling day notice",
          date: holidayTimestamp("2026-12-31T18:30:00.000Z"),
          type: "COLLEGE",
          category: "CLASS_SUSPENDED",
          academicYear: "2026-27",
          hostelersOutingAllowed: false
        },
        {
          id: "first-holiday",
          name: "First listed holiday",
          date: holidayTimestamp("2026-01-13T18:30:00.000Z"),
          type: "NATIONAL",
          category: "REGULAR",
          academicYear: "2025-26",
          hostelersOutingAllowed: false
        }
      ]
    }
  },
  { path: "/api/college/holiday-notes", data: { notes: { "2027": "Government order note." } } },
  {
    path: "/api/college/sem-breaks",
    data: { semBreaks: [{
      id: "semester-recess",
      name: "Semester recess",
      date: holidayTimestamp("2027-01-14T18:30:00.000Z"),
      type: "COLLEGE",
      category: "CLASS_SUSPENDED",
      academicYear: "2026-27",
      hostelersOutingAllowed: false
    }] }
  }
]);
assert.equal(holidayModel.holidays.filter((item) => item.date === "2026-12-25" && item.name === "Christmas").length, 1);
const christmas = holidayModel.holidays.find((item) => item.date === "2026-12-25" && item.name === "Christmas");
assert.equal(christmas.id, "christmas-festival");
assert.equal(christmas.type, "FESTIVAL");
assert.equal(christmas.outingAllowed, true);
const elections = holidayModel.holidays.find((item) => item.id === "municipal-election");
assert.equal(elections.date, "2027-01-01");
assert.equal(elections.category, "CLASS_SUSPENDED");
assert.equal(elections.name, "Municipal Elections — Polling day notice");
assert.equal(holidayModel.holidays.find((item) => item.id === "semester-recess")?.date, "2027-01-15");
assert.deepEqual(holidayModel.holidayNotes, { "2027": "Government order note." });
assert.deepEqual(holidayModel.holidays.map((item) => item.date), [...holidayModel.holidays.map((item) => item.date)].sort());

const oldCell = { key: "2025-05-05|1", date: "2025-05-05", period: 1 };
const merged = A.mergeHistory({ [oldCell.key]: oldCell }, model);
assert.equal(merged[oldCell.key], oldCell);
assert.equal(merged["2025-05-12|1"].status, "not_marked");

const shuffledWeekModel = A.buildModel([
  {
    path: "/api/college/student/me/dashboard",
    data: {
      date: "2026-12-19",
      student: { name: "Example Student", rollNumber: "DEMO-0001" },
      attendance: { currentSemester: 4, total: { held: 10, attended: 8, percent: 80 }, subjects: [] },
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
          { date: "2026-12-16", day: "WED", holidayReason: "Festival" }
        ],
        cells: {
          fri: { date: "2026-12-18", day: "FRI", periodNumber: 1, code: "IDS", subjectName: "Intro to Data", startTime: "09:00", endTime: "09:50", status: "PRESENT" }
        }
      }
    }
  }
]);
assert.deepEqual(
  shuffledWeekModel.week.days.map(({ day, date }) => `${day} ${date.slice(-2)}`),
  ["MON 14", "TUE 15", "WED 16", "THU 17", "FRI 18", "SAT 19"]
);
assert.equal(shuffledWeekModel.week.days[2].holidayReason, "Festival");
assert.deepEqual(shuffledWeekModel.weekdays, ["MON", "TUE", "WED", "THU", "FRI", "SAT"]);
if (file && fs.existsSync(file)) {
  const m = A.buildModel(JSON.parse(fs.readFileSync(file, "utf8")));
  assert.ok(m && m.subjects.length > 0);
  const christmasEntries = m.holidays.filter(item => item.date === "2026-12-25" && item.name === "Christmas");
  assert.equal(christmasEntries.length, 1);
  assert.equal(christmasEntries[0].type, "FESTIVAL");
  assert.ok(m.holidays.some(item => item.category === "CLASS_SUSPENDED"));
  assert.ok(m.holidayToday?.holiday === true);
  assert.ok(m.holidayNotes["2027"]);
  console.log(JSON.stringify({
    overall: m.overall,
    subjectCount: m.subjects.length,
    cells: m.week.cells.length,
    holidays: m.holidays.length,
    christmas: christmasEntries[0],
    classSuspendedCount: m.holidays.filter(item => item.category === "CLASS_SUSPENDED").length,
    holidayNoteYears: Object.keys(m.holidayNotes),
    todayHoliday: m.holidayToday
  }, null, 1));
}
console.log("adapter tests passed");
