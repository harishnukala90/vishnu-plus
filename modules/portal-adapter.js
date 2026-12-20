/*
 * Vishnu+ portal adapter (Phase 2)
 * Turns captured, read-only responses from vishnupeople.in into one clean model
 * the UI can render. Pure functions: no network, no chrome APIs.
 *
 * Input: an object keyed by API path, e.g.
 *   { "/api/college/student/me/dashboard": {...}, "/api/college/student/me/timetable": {...} }
 * (Strip query strings from keys before passing, or use normalizeCaptures().)
 */
(function (root) {
  const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const STATUS = { PRESENT: "present", ABSENT: "absent", NOT_POSTED: "not_marked" };
  const INDIA_TIME_ZONE = "Asia/Kolkata";

  function normalizeCaptures(input) {
    // Accepts the exported array [{path, data}] or a {path: {data}} / {path: data} map.
    const out = {};
    const put = (p, d) => { out[String(p).split("?")[0]] = d; };
    if (Array.isArray(input)) input.forEach(r => r && r.path && put(r.path, r.data));
    else if (input && typeof input === "object")
      Object.entries(input).forEach(([p, v]) => put(p, v && v.data !== undefined ? v.data : v));
    return out;
  }

  function captureUpdatedAt(input, path) {
    if (!Array.isArray(input)) return "";
    const record = input
      .filter(r => r && r.path && String(r.path).split("?")[0] === path)
      .sort((a, b) => String(b.capturedAt || "").localeCompare(String(a.capturedAt || "")))[0];
    return record?.capturedAt || "";
  }

  // ---- attendance math --------------------------------------------------
  const pct = (a, h) => (h ? Math.round((a / h) * 10000) / 100 : 0);
  // Consecutive classes to attend to reach target%
  function classesNeeded(attended, held, target = 75) {
    const t = target / 100;
    if (t >= 1) return attended === held ? 0 : null;
    const n = Math.ceil((t * held - attended) / (1 - t));
    return Math.max(0, n);
  }
  // Classes you can miss and still stay at/above target%
  function safeToMiss(attended, held, target = 75) {
    const t = target / 100;
    if (t <= 0) return Infinity;
    return Math.max(0, Math.floor(attended / t - held));
  }

  function normalizeTodayHoliday(response) {
    const value = response?.holiday;
    const details = value && typeof value === "object" ? value : {};
    const reason = [
      response?.reason,
      response?.holidayReason,
      typeof value === "string" ? value : "",
      details.reason,
      details.name,
      details.title,
      details.description,
    ].find(item => typeof item === "string" && item.trim());
    return {
      active: Boolean(value),
      reason: reason ? reason.trim() : "",
      date: typeof response?.date === "string" ? response.date : "",
    };
  }

  function timestampDateKey(value) {
    if (!value || typeof value !== "object") return "";
    const seconds = Number(value._seconds ?? value.seconds);
    const nanoseconds = Number(value._nanoseconds ?? value.nanoseconds ?? 0);
    if (!Number.isFinite(seconds) || !Number.isFinite(nanoseconds)) return "";
    const date = new Date(seconds * 1000 + nanoseconds / 1e6);
    if (Number.isNaN(date.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: INDIA_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function holidayDate(entry) {
    const values = [
      entry?.date,
      entry?.holidayDate,
      entry?.fromDate,
      entry?.startDate,
      entry?.start,
      entry?.dateFrom,
    ];
    for (const value of values) {
      if (typeof value === "string" && value.trim()) {
        const match = value.match(/\d{4}-\d{2}-\d{2}/);
        if (match) return match[0];
      } else if (value && typeof value === "object") {
        const dateKey = timestampDateKey(value);
        if (dateKey) return dateKey;
      }
    }
    return "";
  }

  function holidayName(entry) {
    const name = [
      entry?.name,
      entry?.holidayName,
      entry?.title,
      entry?.occasion,
      entry?.reason,
      entry?.description,
      entry?.label,
    ].find(item => typeof item === "string" && item.trim());
    return name ? name.trim() : "";
  }

  function collectHolidayEntries(value, output = [], depth = 0) {
    if (depth > 6 || value == null) return output;
    if (Array.isArray(value)) {
      value.forEach(item => collectHolidayEntries(item, output, depth + 1));
      return output;
    }
    if (typeof value !== "object") return output;
    const date = holidayDate(value);
    const name = holidayName(value);
    if (date && name) {
      output.push({
        id: value.id == null ? `${date}:${name}` : String(value.id),
        date,
        name,
        type: typeof value.type === "string" ? value.type : (typeof value.holidayKind === "string" ? value.holidayKind : ""),
        category: typeof value.category === "string" ? value.category : "",
        academicYear: typeof value.academicYear === "string" ? value.academicYear : "",
        outingAllowed: value.hostelersOutingAllowed === true
      });
      return output;
    }
    ["notices", "summerHolidays", "semBreaks", "holidays", "upcomingHolidays", "events", "items", "data", "results"]
      .forEach(key => collectHolidayEntries(value[key], output, depth + 1));
    return output;
  }

  function deduplicateHolidays(entries) {
    const holidays = new Map();
    entries.forEach(holiday => {
      const key = `${holiday.date}\u0000${holiday.name.trim().toLocaleLowerCase("en-US")}`;
      const current = holidays.get(key);
      const rank = item => item.type && item.type.toUpperCase() !== "COLLEGE" ? 2 : item.type ? 1 : 0;
      if (!current || rank(holiday) > rank(current)) holidays.set(key, holiday);
    });
    return [...holidays.values()].sort((left, right) =>
      left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
  }

  // ---- subject name map (attendance uses short codes only) -------------
  function normalizedName(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function buildSubjectMap(dash, tt) {
    const byCode = {}; // code -> { code, name }
    const add = (code, name) => {
      if (!code) return;
      if (!byCode[code]) byCode[code] = { code, name: name || code };
      else if (name && byCode[code].name === code) byCode[code].name = name;
    };
    (dash?.periods || []).forEach(p => add(p.code, p.subjectName));
    Object.values(dash?.weeklyAttendance?.cells || {}).forEach(c => add(c.code, c.subjectName));
    (dash?.attendance?.subjects || []).forEach(s => add(s.code));
    // Match timetable subjects to attendance subjects by normalized portal name,
    // not by a hardcoded code alias table.
    const nameToCode = {};
    Object.values(byCode).forEach(s => { nameToCode[normalizedName(s.name)] = s.code; });
    (tt?.subjects || []).forEach(s => {
      const key = normalizedName(s.name);
      if (key && s.shortCode) {
        const attendanceMatch = Object.values(byCode).find(item =>
          normalizedName(item.name) === key);
        if (attendanceMatch) nameToCode[key] = attendanceMatch.code;
        else { add(s.shortCode, s.name); nameToCode[key] = s.shortCode; }
      }
    });
    return { byCode, nameToCode };
  }

  function isoDateKey(value) {
    if (typeof value === "string") {
      const match = value.match(/\d{4}-\d{2}-\d{2}/);
      return match ? match[0] : "";
    }
    return timestampDateKey(value);
  }

  function normalizeWeekDayCode(value, date) {
    const raw = String(value || "").trim().toUpperCase();
    const aliases = {
      SUNDAY: "SUN", MONDAY: "MON", TUESDAY: "TUE", WEDNESDAY: "WED",
      THURSDAY: "THU", FRIDAY: "FRI", SATURDAY: "SAT"
    };
    if (["SUN", ...DAYS].includes(raw)) return raw;
    if (aliases[raw]) return aliases[raw];
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const parsed = new Date(`${date}T00:00:00.000Z`);
      if (!Number.isNaN(parsed.getTime())) return ["SUN", ...DAYS][parsed.getUTCDay()] || "";
    }
    return "";
  }

  function isSundayDate(date) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.getUTCDay() === 0;
  }

  function buildWeekDays(dash, cells) {
    const byKey = new Map();
    const addEntry = (entry) => {
      if (entry == null) return;
      const isObj = typeof entry === "object";
      const date = isObj ? isoDateKey(entry.date) : "";
      const day = normalizeWeekDayCode(isObj ? (entry.day || entry.code || entry.label) : entry, date);
      if (day === "SUN" || isSundayDate(date)) return;
      if (!date && !day) return;
      const key = date || `day:${day}`;
      const base = isObj ? { ...entry } : {};
      const next = { ...base, ...(date ? { date } : {}), ...(day ? { day } : {}) };
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, next);
      } else {
        const merged = { ...existing, ...next };
        if (!merged.holidayReason && existing.holidayReason) merged.holidayReason = existing.holidayReason;
        if (!merged.day && existing.day) merged.day = existing.day;
        if (!merged.date && existing.date) merged.date = existing.date;
        byKey.set(key, merged);
      }
    };
    (dash?.weeklyAttendance?.days || []).forEach(addEntry);
    (cells || []).forEach((cell) => {
      addEntry({ date: cell.date, day: cell.day });
    });
    return [...byKey.values()].sort((a, b) => {
      if (a.date && b.date) return a.date.localeCompare(b.date);
      if (a.date) return -1;
      if (b.date) return 1;
      const ia = DAYS.indexOf(a.day);
      const ib = DAYS.indexOf(b.day);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }

  // ---- main ------------------------------------------------------------
  function buildModel(rawCaptures, opts = {}) {
    const target = opts.target ?? 75;
    const subjectColors = opts.subjectColors && typeof opts.subjectColors === "object" ? opts.subjectColors : {};
    const c = normalizeCaptures(rawCaptures);
    const dash = c["/api/college/student/me/dashboard"];
    const identity = c["/api/college/student/me/identity"];
    const tt = c["/api/college/student/me/timetable"];
    const info = c["/api/college/info"];
    const todayHoliday = c["/api/college/holidays/today"];
    if (!dash) return null; // caller falls back to sample data
    const holidayResponses = Object.entries(c)
      .filter(([path]) => /\/(?:holidays(?:\/|$)|sem-breaks(?:\/|$)|summer-holidays(?:\/|$)|academic-calendar(?:\/|$))/.test(path)
        && !/\/holidays\/today$/.test(path));

    const { byCode, nameToCode } = buildSubjectMap(dash, tt);
    const att = dash.attendance || {};

    const subjects = (att.subjects || []).map(s => ({
      code: s.code,
      name: byCode[s.code]?.name || s.code,
      held: s.held,
      attended: s.attended,
      percent: s.percent ?? pct(s.attended, s.held),
      needed: classesNeeded(s.attended, s.held, target),
      canMiss: safeToMiss(s.attended, s.held, target),
      status: (s.percent ?? 0) >= target ? "safe" : (s.percent ?? 0) >= 65 ? "warning" : "danger",
    })).sort((a, b) => a.percent - b.percent);

    const total = att.total || { held: 0, attended: 0, percent: 0 };

    // Period-wise grid for the current week
    const cells = Object.values(dash.weeklyAttendance?.cells || {}).map(x => ({
      key: `${x.date}|${x.periodNumber}`,
      date: x.date, day: x.day, period: x.periodNumber,
      start: x.startTime, end: x.endTime,
      code: x.code, name: x.subjectName, faculty: x.faculty,
      room: x.room || "", notes: x.classNotes || "",
      substitute: !!x.isSubstitute, labBatch: x.labBatch || "",
      status: STATUS[x.status] || "scheduled",
    })).sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);

    // Today's classes
    const today = (dash.periods || []).map(p => ({
      period: p.periodNumber, start: p.startTime, end: p.endTime,
      code: p.code, name: p.subjectName, faculty: p.faculty, room: p.room || "",
      status: cells.find(x => x.date === dash.date && x.period === p.periodNumber)?.status || "scheduled",
    }));

    // Weekly timetable from /timetable (falls back to empty)
    const weekDays = buildWeekDays(dash, cells);
    const timetable = {};
    const weekdays = [];
    (tt?.slots || []).forEach(s => {
      const day = normalizeWeekDayCode(s.day);
      if (day && day !== "SUN" && !weekdays.includes(day)) weekdays.push(day);
    });
    weekDays.forEach(d => {
      if (d.day && d.day !== "SUN" && !weekdays.includes(d.day)) weekdays.push(d.day);
    });
    if (!weekdays.length) DAYS.forEach(d => weekdays.push(d));
    weekdays.sort((a, b) => {
      const ia = DAYS.indexOf(a);
      const ib = DAYS.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    weekdays.forEach(d => (timetable[d] = []));
    (tt?.slots || []).forEach(s => {
      if (!timetable[s.day]) timetable[s.day] = [];
      timetable[s.day].push({
        period: s.periodNumber,
        name: s.subjectName,
        code: nameToCode[(s.subjectName || "").trim().toLowerCase()] || s.subjectName,
        faculty: s.facultyName || "",
        start: s.startTime || s.start || "",
        end: s.endTime || s.end || "",
      });
    });
    Object.values(timetable).forEach(list => list.sort((a, b) => a.period - b.period));

    const semesterResponse = att.currentSemester;
    const semesterNumber = typeof semesterResponse === "object"
      ? semesterResponse.number
      : semesterResponse;
    const semesterRecord = (tt?.timing?.semesters || []).find(item =>
      String(item.semester) === String(semesterNumber));
    const semesterFrom = typeof semesterResponse === "object" && semesterResponse.from
      ? semesterResponse.from
      : timestampDateKey(semesterRecord?.startDate || semesterRecord?.classWorkStart);
    const semesterTo = typeof semesterResponse === "object" && semesterResponse.to
      ? semesterResponse.to
      : timestampDateKey(semesterRecord?.endDate || semesterRecord?.classWorkEnd);
    const semester = typeof semesterNumber === "number" || typeof semesterNumber === "string"
      ? {
          number: semesterNumber,
          from: semesterFrom,
          to: semesterTo
        }
      : null;

    const identityName = identity?.student?.name || identity?.name;
    const identityRoll = identity?.student?.rollNumber || identity?.rollNumber;
    const updatedAt = {
      dashboard: captureUpdatedAt(rawCaptures, "/api/college/student/me/dashboard"),
      timetable: captureUpdatedAt(rawCaptures, "/api/college/student/me/timetable"),
      identity: captureUpdatedAt(rawCaptures, "/api/college/student/me/identity"),
      college: captureUpdatedAt(rawCaptures, "/api/college/info"),
      holidays: captureUpdatedAt(rawCaptures, "/api/college/holidays"),
      todayHoliday: captureUpdatedAt(rawCaptures, "/api/college/holidays/today")
    };

    return {
      source: "portal",
      subjectColors,
      updatedAt,
      capturedDate: dash.date,
      student: {
        name: identityName || dash.student?.name,
        roll: identityRoll || dash.student?.rollNumber,
        className: dash.className || identity?.className || identity?.section || ""
      },
      college: info ? { name: info.name, city: info.city } : null,
      semester,
      weekdays,
      scopeLabel: att.scopeLabel || "",
      target,
      overall: {
        held: total.held, attended: total.attended,
        percent: total.percent ?? pct(total.attended, total.held),
        needed: classesNeeded(total.attended, total.held, target),
        canMiss: safeToMiss(total.attended, total.held, target),
      },
      subjects,
      trend: (att.trend || []).map(t => ({ date: t.date, percent: t.pct })),
      week: { label: dash.weeklyAttendance?.weekLabel || "", days: weekDays, periods: dash.weeklyAttendance?.periods || [], cells },
      today,
      holiday: normalizeTodayHoliday(todayHoliday),
      holidayToday: todayHoliday || null,
      holidayNotes: c["/api/college/holiday-notes"]?.notes || {},
      holidays: deduplicateHolidays(holidayResponses.flatMap(([, response]) => collectHolidayEntries(response))),
      holidayDataAvailable: holidayResponses.length > 0,
      timetable,
      timing: tt?.timing ? {
        start: tt.timing.collegeStartTime, end: tt.timing.collegeEndTime,
        periods: tt.timing.numberOfPeriods, minutes: tt.timing.periodDurationMinutes,
        lunchAfter: tt.timing.lunchBreak?.afterPeriod, lunchMinutes: tt.timing.lunchBreak?.durationMinutes,
        shortBreaks: (tt.timing.shortBreaks || []).map(item => ({
          afterPeriod: item.afterPeriod,
          durationMinutes: item.durationMinutes,
        })),
      } : null,
    };
  }

  // Merge this week's cells into a running history so period-wise data
  // survives past the current week (store the result in chrome.storage.local).
  function mergeHistory(history = {}, model) {
    const semesterKey = typeof model?.semester === "object"
      ? `${model.semester.number || ""}|${model.semester.from || ""}|${model.semester.to || ""}`
      : String(model?.semester || "");
    const current = history?.[semesterKey] && typeof history[semesterKey] === "object"
      ? history[semesterKey]
      : {};
    const next = { ...history, [semesterKey]: { ...current } };
    (model?.week?.cells || []).forEach(c => {
      next[semesterKey][c.key] = c;
      next[c.key] = c;
    });
    return next;
  }

  const api = { normalizeCaptures, buildModel, mergeHistory, classesNeeded, safeToMiss };
  root.PortalAdapter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
