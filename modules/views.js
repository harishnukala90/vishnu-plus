import { days, breakPeriod, periodTimes, student, subjects, getTotals, periodStatuses } from "../data/sample-data.js";
import { percentage, subjectMetrics, classesNeeded, safeClassesToMiss, futurePercentage } from "./calculations.js";
import { formatDateKey, formatTime12, formatTimeRange, getCurrentWeekDateKeys, getIndiaDateKey, getIndiaTimeParts, weekdayForDateKey } from "./date-time.js";
import { subjectColor } from "./subject-colors.js";

const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const rounded = (value) => `${Math.round(value)}%`;
const oneDecimal = (value) => `${(Number(value) || 0).toFixed(1)}%`;
const subjectById = (id) => subjects.find((subject) => subject.id === id);
const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_CODES = ["SUN", ...WEEKDAYS];

function modelWeekdays(model) {
  if (Array.isArray(model?.weekdays) && model.weekdays.length) {
    return model.weekdays.map((day) => String(day).trim().toUpperCase()).filter(Boolean);
  }
  if (model?.timetable && typeof model.timetable === "object") {
    const derived = Object.keys(model.timetable).filter((day) => Array.isArray(model.timetable[day]));
    if (derived.length) return derived;
  }
  return [];
}

function portalSubjectColor(model, code, name = "") {
  return subjectColor(name || code, model?.subjectColors || null);
}

function dayCode(value, date) {
  const key = String(value || "").trim().toUpperCase();
  const aliases = { MONDAY: "MON", TUESDAY: "TUE", WEDNESDAY: "WED", THURSDAY: "THU", FRIDAY: "FRI", SATURDAY: "SAT" };
  if (WEEKDAYS.includes(key)) return key;
  if (aliases[key]) return aliases[key];
  if (date) {
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) return WEEKDAYS[(parsed.getUTCDay() + 6) % 7] || "";
  }
  return "";
}

function dateLabel(value, options = { month: "short", day: "numeric" }, locale = undefined) {
  return formatDateKey(value, options, locale);
}

function titleCaseName(value) {
  const name = String(value || "").trim() || "Student";
  return name.toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, separator, letter) => `${separator}${letter.toUpperCase()}`);
}

function nextTimetableDay(model, today = getIndiaDateKey()) {
  const start = new Date(`${today}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return null;
  for (let offset = 1; offset <= 7; offset += 1) {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + offset);
    const dateKey = date.toISOString().slice(0, 10);
    const fullDayCodes = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const dayCodeValue = fullDayCodes[date.getUTCDay()] || "";
    const periods = model.timetable?.[dayCodeValue] || [];
    if (!periods.length || holidayForDate(model, dateKey).active) continue;
    return {
      label: `${weekdayForDateKey(dateKey, "en-US")}, ${dateLabel(dateKey, { month: "short", day: "numeric" }, "en-US")}`,
      date: dateKey,
      dayCode: dayCodeValue,
      periods
    };
  }
  return null;
}

function semesterLabel(semester, includeDateRange = false) {
  if (!semester) return "";
  const isRecord = typeof semester === "object" && !Array.isArray(semester);
  const number = isRecord ? semester.number : semester;
  if (!["string", "number"].includes(typeof number) || String(number).trim() === "") return "";
  const rawLabel = String(number).trim();
  const label = /^semester(?:\s|$)/i.test(rawLabel) ? rawLabel : `Semester ${rawLabel}`;
  if (!includeDateRange || !isRecord || !semester.from || !semester.to) return label;
  const formatRangeDate = (value) => {
    return formatDateKey(value, { day: "numeric", month: "short", year: "numeric" });
  };
  return `${label} · ${formatRangeDate(semester.from)} – ${formatRangeDate(semester.to)}`;
}

function localDateKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function facultyFor(code, model) {
  if (!model) return "";
  const periods = [...(model.today || []), ...(model.week?.cells || []), ...Object.values(model.timetable || {}).flat()];
  return periods.find((period) => period.code === code && period.faculty)?.faculty || "";
}

function viewSubjects(model) {
  if (!model) return subjects.map((subject) => ({ ...subject, color: subjectColor(subject.code) }));
  return model.subjects.map((subject) => ({
    id: subject.code,
    code: subject.code,
    name: subject.name || subject.code,
    faculty: facultyFor(subject.code, model),
    attended: subject.attended,
    conducted: subject.held,
    color: portalSubjectColor(model, subject.code, subject.name),
    short: (subject.name || subject.code).split(/\s+/).map((part) => part[0]).join("").slice(0, 3).toUpperCase(),
    portal: subject
  }));
}

function getModelSubject(id, model) {
  return model ? viewSubjects(model).find((subject) => subject.id === id) : subjectById(id);
}

function weekStart(dateValue) {
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return "";
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return localDateKey(date);
}

function portalWeeks(model, history) {
  const cells = new Map();
  const semesterKey = typeof model?.semester === "object"
    ? `${model.semester.number || ""}|${model.semester.from || ""}|${model.semester.to || ""}`
    : String(model?.semester || "");
  const scopedHistory = history?.[semesterKey] && typeof history[semesterKey] === "object"
    ? history[semesterKey]
    : (semesterKey ? history : history);
  Object.entries(scopedHistory || {}).forEach(([key, cell]) => {
    if (cell && cell.date && Number.isFinite(Number(cell.period))) cells.set(key, cell);
  });
  (model?.week?.cells || []).forEach((cell) => {
    if (cell && cell.date && Number.isFinite(Number(cell.period))) {
      cells.set(cell.key || `${cell.date}|${cell.period}`, cell);
    }
  });
  const groups = new Map();
  cells.forEach((cell) => {
    const start = weekStart(cell.date);
    if (!start) return;
    if (!groups.has(start)) groups.set(start, []);
    groups.get(start).push(cell);
  });
  return Array.from(groups, ([start, items]) => ({
    start,
    cells: items.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period)
  })).sort((a, b) => a.start.localeCompare(b.start));
}

export function getPortalPeriodWeekCount(model, history) {
  return portalWeeks(model, history).length;
}

function timeToMinutes(time) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(String(time || ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function isCurrentPeriod(date, start, end) {
  if (!date || date !== getIndiaDateKey() || !start || !end) return false;
  const now = getIndiaTimeParts();
  const minutes = now.hour * 60 + now.minute;
  return minutes >= timeToMinutes(start) && minutes < timeToMinutes(end);
}

function currentProgress(start, end) {
  const startMinutes = timeToMinutes(start);
  const endMinutes = timeToMinutes(end);
  const now = getIndiaTimeParts();
  const currentMinutes = now.hour * 60 + now.minute;
  if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes) || endMinutes <= startMinutes) return 0;
  return Math.max(0, Math.min(1, (currentMinutes - startMinutes) / (endMinutes - startMinutes)));
}

function holidayForDate(model, date) {
  const todayCode = dayCode("", date);
  const day = (model.week?.days || []).find((item) => item.date === date
    || (!item.date && model.capturedDate
      && weekStart(model.capturedDate) === weekStart(date)
      && dayCode(item.day) === todayCode));
  const reason = typeof day?.holidayReason === "string" ? day.holidayReason.trim() : "";
  const isToday = date === getIndiaDateKey();
  const todayCaptureMatches = isToday && (!model.holidayToday?.date || model.holidayToday.date === date);
  const capturedToday = todayCaptureMatches
    && (model.holidayToday?.holiday === true || model.holiday?.active);
  const todayReason = todayCaptureMatches
    ? model.holidayToday?.reason || model.holiday?.reason || ""
    : "";
  const listed = (model.holidays || []).find((holiday) => holiday.date === date);
  const isSunday = new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0;
  return {
    active: Boolean(reason || capturedToday || listed || isSunday),
    reason: reason || todayReason || listed?.name || (isSunday ? "Sunday" : "")
  };
}

function renderDashboardHolidayBanner(model) {
  const banner = document.querySelector("#dashboard-holiday-banner");
  if (!banner) return;
  const holiday = model ? holidayForDate(model, getIndiaDateKey()) : { active: false, reason: "" };
  banner.hidden = !holiday.active;
  banner.innerHTML = holiday.active
    ? `<strong>Today is a holiday, no classes are held</strong>${holiday.reason ? `<span>${escapeHTML(holiday.reason)}</span>` : ""}`
    : "";
}

function renderNextHoliday(model) {
  const card = document.querySelector("#next-holiday-card");
  if (!card) return;
  const today = getIndiaDateKey();
  const upcoming = (model?.holidays || [])
    .filter((holiday) => holiday.date && holiday.date >= today)
    .sort((left, right) => left.date.localeCompare(right.date))[0];
  if (!upcoming) {
    card.hidden = true;
    card.innerHTML = "";
    return;
  }
  const daysUntil = Math.round((Date.parse(`${upcoming.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const dayLabel = daysUntil === 0 ? "today" : `in ${daysUntil} day${daysUntil === 1 ? "" : "s"}`;
  const dateText = dateLabel(upcoming.date, { weekday: "short", month: "short", day: "numeric" }, "en-US");
  card.hidden = false;
  card.innerHTML = `<p class="next-holiday-line"><span>Next holiday:</span><strong>${escapeHTML(upcoming.name)}</strong><span>· ${escapeHTML(dateText)} · ${dayLabel}</span><button class="text-button" data-view="holidays">All holidays <span>→</span></button></p>`;
}

function renderPortalOverview(target, timetable, model) {
  const total = model.overall;
  const missed = Math.max(0, total.held - total.attended);
  const overall = Number(total.percent) || 0;
  const portalSubjects = viewSubjects(model);
  const belowTarget = portalSubjects.filter((subject) => subject.portal.percent < target);
  const semester = semesterLabel(model.semester) || model.scopeLabel || "ATTENDANCE SUMMARY";
  const todayDate = getIndiaDateKey();
  const todayLabel = dateLabel(todayDate, { weekday: "long", month: "long", day: "numeric" });
  const profileName = titleCaseName(model.student?.name);
  const profileMeta = [model.student?.roll, model.student?.className].filter(Boolean).join(" · ") || "College student";

  document.querySelector("#student-name").textContent = profileName;
  document.querySelector("#student-meta").textContent = profileMeta;
  document.querySelector("#welcome-name").textContent = profileName;
  const initials = profileName.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  document.querySelector("#student-initials").textContent = initials;
  document.querySelector("#student-avatar").textContent = initials;
  document.querySelector("#dashboard-eyebrow").textContent = [todayLabel, semester].filter(Boolean).join(" · ").toUpperCase();
  document.querySelector("#today-date").textContent = todayLabel ? todayLabel.toUpperCase() : "TODAY";
  document.querySelector("#attendance-source-caption").textContent = model.college?.name
    ? `Current scope · ${model.college.name}`
    : "Current attendance scope";
  renderDashboardHolidayBanner(model);

  const metrics = [
    { label: "Overall attendance", value: oneDecimal(overall), icon: "◉", tone: "purple", note: `${total.attended} of ${total.held} classes attended` },
    { label: "Classes held", value: total.held, icon: "▦", tone: "mint", note: "Current attendance scope" },
    { label: "Classes attended", value: total.attended, icon: "✓", tone: "blue", note: "Recorded as present" },
    { label: "Classes missed", value: missed, icon: "↗", tone: "orange", note: "Recorded as absent" }
  ];
  document.querySelector("#overview-stats").innerHTML = metrics.map((item) => `
    <article class="card stat-card">
      <div class="stat-top"><span class="stat-icon ${item.tone}">${item.icon}</span></div>
      <div class="stat-value">${escapeHTML(item.value)}</div><div class="stat-label">${item.label}</div><div class="stat-note">${item.note}</div>
    </article>`).join("");
  document.querySelector("#overall-percent").textContent = oneDecimal(overall);
  document.querySelector("#present-classes").textContent = total.attended;
  document.querySelector("#absent-classes").textContent = missed;
  document.querySelector("#attendance-status").textContent = belowTarget.length
    ? `${belowTarget.length} subject${belowTarget.length === 1 ? "" : "s"} need${belowTarget.length === 1 ? "s" : ""} attention`
    : "You're on track in every subject";
  document.querySelector(".status-icon").classList.toggle("status-warning", belowTarget.length > 0);
  const firstBelow = belowTarget[0]?.portal;
  const needed = firstBelow && Number(target) === Number(model.target)
    ? firstBelow.needed
    : firstBelow ? classesNeeded(firstBelow.attended, firstBelow.held, target) : 0;
  document.querySelector("#attendance-insight").textContent = firstBelow
    ? `Attend ${needed} consecutive ${firstBelow.name} classes to reach ${target}%.`
    : `You are above your ${target}% target. Keep your routine steady.`;
  document.querySelector("#day-summary").innerHTML = `
    <div><strong>${total.held}</strong><span>Classes held</span></div>
    <div><strong>${total.attended}</strong><span>Classes attended</span></div>
    <div><strong>${missed}</strong><span>Classes missed</span></div>`;
  document.querySelector("#minimum-target").textContent = `${target}%`;
  document.querySelector("#subject-target-chip").textContent = `${target}%`;
  renderSubjectCards(document.querySelector("#dashboard-subjects"), target, true, model);
  renderNextHoliday(model);
  renderTodaySchedule(timetable, model);
}

export function renderOverview(target, timetable, model = null) {
  if (model) {
    renderPortalOverview(target, timetable, model);
    return;
  }
  document.querySelector("#student-name").textContent = student.name;
  document.querySelector("#student-meta").textContent = student.programme;
  document.querySelector("#welcome-name").textContent = student.name.split(" ")[0];
  document.querySelector("#student-initials").textContent = student.initials;
  document.querySelector("#student-avatar").textContent = student.initials;
  const today = getIndiaDateKey();
  const todayLabel = dateLabel(today, { weekday: "long", month: "long", day: "numeric" });
  document.querySelector("#dashboard-eyebrow").textContent = `${todayLabel} · SEMESTER 4`.toUpperCase();
  document.querySelector("#today-date").textContent = todayLabel.toUpperCase();
  document.querySelector("#attendance-source-caption").textContent = "Updated from sample records";
  renderDashboardHolidayBanner(null);
  const totals = getTotals();
  const overall = percentage(totals.attended, totals.conducted);
  const missed = totals.conducted - totals.attended;
  const metrics = [
    { label: "Overall attendance", value: oneDecimal(overall), icon: "◉", tone: "purple", note: `${totals.attended} of ${totals.conducted} classes attended` },
    { label: "Working days", value: student.workingDays, icon: "▦", tone: "mint", note: "This semester so far" },
    { label: "Days present", value: student.presentDays, icon: "✓", tone: "blue", note: `${Math.round(student.presentDays / student.workingDays * 100)}% of working days` },
    { label: "Days absent", value: student.absentDays, icon: "↗", tone: "orange", note: `${missed} classes missed overall` }
  ];
  document.querySelector("#overview-stats").innerHTML = metrics.map((item) => `
    <article class="card stat-card">
      <div class="stat-top"><span class="stat-icon ${item.tone}">${item.icon}</span><span class="stat-trend">${item.label === "Overall attendance" ? "Semester average" : item.label === "Days absent" ? "Across subjects" : "This semester"}</span></div>
      <div class="stat-value">${item.value}</div><div class="stat-label">${item.label}</div><div class="stat-note">${item.note}</div>
    </article>`).join("");
  document.querySelector("#overall-percent").textContent = oneDecimal(overall);
  document.querySelector("#present-classes").textContent = totals.attended;
  document.querySelector("#absent-classes").textContent = missed;
  const targetPercent = Number(target);
  const belowTarget = subjects.filter((subject) => percentage(subject.attended, subject.conducted) < targetPercent);
  document.querySelector("#attendance-status").textContent = belowTarget.length
    ? `${belowTarget.length} subject${belowTarget.length === 1 ? "" : "s"} need${belowTarget.length === 1 ? "s" : ""} attention`
    : "You're on track in every subject";
  document.querySelector(".status-icon").classList.toggle("status-warning", belowTarget.length > 0);
  document.querySelector("#attendance-insight").textContent = belowTarget.length
    ? `Attend ${classesNeeded(belowTarget[0].attended, belowTarget[0].conducted, targetPercent)} consecutive ${belowTarget[0].name} classes to reach ${targetPercent}%.`
    : `You are above your ${targetPercent}% target. Keep your routine steady.`;
  document.querySelector("#day-summary").innerHTML = `
    <div><strong>${totals.conducted}</strong><span>Classes conducted</span></div>
    <div><strong>${totals.attended}</strong><span>Classes attended</span></div>
    <div><strong>${missed}</strong><span>Classes missed</span></div>`;
  const targetText = `${targetPercent}%`;
  document.querySelector("#minimum-target").textContent = targetText;
  document.querySelector("#subject-target-chip").textContent = targetText;
  renderSubjectCards(document.querySelector("#dashboard-subjects"), targetPercent, true);
  renderNextHoliday(null);
  renderTodaySchedule(timetable);
}

export function renderSubjectCards(container, target, compact = false, model = null) {
  container.innerHTML = viewSubjects(model).map((subject) => {
    const calculated = subjectMetrics(subject, Number(target));
    const item = model
      ? {
        ...calculated,
        attendance: subject.portal.percent,
        needed: Number(target) === Number(model.target) ? subject.portal.needed : calculated.needed,
        safeToMiss: Number(target) === Number(model.target) ? subject.portal.canMiss : calculated.safeToMiss,
        isLow: subject.portal.percent < Number(target)
      }
      : calculated;
    const tone = item.isLow ? "warning" : "good";
    return `<article class="card subject-card ${compact ? "subject-card-compact" : ""}">
      <div class="subject-card-top"><span class="subject-initials" style="--subject-color:${subject.color}">${escapeHTML(subject.short)}</span><span class="subject-code">${escapeHTML(subject.code)}</span></div>
      <h3>${escapeHTML(subject.name)}</h3><p class="subject-faculty">${escapeHTML(subject.faculty || "Faculty not listed")}</p>
      <div class="subject-percent-row"><strong>${oneDecimal(item.attendance)}</strong><span class="attendance-pill ${tone}">${item.isLow ? "Below target" : "On track"}</span></div>
      <div class="progress-track"><span style="width:${Math.min(100, item.attendance)}%;--progress-color:${subject.color}"></span><i style="left:${Math.min(100, Number(target))}%"></i></div>
      <div class="subject-meta"><span>${subject.attended}/${subject.conducted} classes</span><span>${item.missed} missed</span></div>
      <div class="subject-card-footer"><span class="subject-plans"><span><strong>${item.needed ?? "—"}</strong> to reach ${target}%</span><span><strong>${item.safeToMiss ?? "—"}</strong> safe to miss</span></span><button class="subject-calc-link" data-subject="${escapeHTML(subject.id)}" data-view="calculator" aria-label="Calculate ${escapeHTML(subject.name)} attendance">Calculate →</button></div>
    </article>`;
  }).join("");
}

export function renderTodaySchedule(timetable, model = null) {
  const todayDate = getIndiaDateKey();
  document.querySelector("#today-date").textContent = dateLabel(todayDate, {
    weekday: "long", month: "long", day: "numeric"
  }).toUpperCase();
  if (model) {
    const cells = model.week?.cells || [];
    const weekday = new Date(`${todayDate}T00:00:00.000Z`).getUTCDay();
    const holiday = holidayForDate(model, todayDate);
    const isSunday = weekday === 0;
    const holidayReason = holiday.reason;
    const holidayBadge = holiday.active
      ? `<span class="holiday-badge">${isSunday ? "Holiday · Sunday" : "Holiday"}</span>`
      : "";
    const reason = holidayReason
      ? `<span class="holiday-reason">${escapeHTML(holidayReason)}</span>`
      : "";
    const periods = model.capturedDate === todayDate && !holiday.active && !isSunday
      ? (model.today || [])
      : [];
    if (!periods.length) {
      const nextDay = nextTimetableDay(model, todayDate);
      const preview = nextDay
        ? `<div class="next-working-day-heading"><strong>${escapeHTML(nextDay.label)}</strong><span>Next working day</span></div>
          ${nextDay.periods.slice(0, 4).map((period, index) => {
            const color = portalSubjectColor(model, period.code, period.name);
            const slotTime = period.start || period.end
              ? period
              : portalSlotTime(nextDay.dayCode, period, model);
            const time = formatTimeRange(slotTime.start, slotTime.end) || `Period ${period.period || index + 1}`;
            const details = [period.code, period.faculty].filter(Boolean).join(" · ");
            return `<div class="today-row">
              <span class="timeline-dot" style="--subject-color:${color}"></span><span class="today-time">${escapeHTML(time)}</span>
              <div class="today-subject"><strong>${escapeHTML(period.name || period.code)}</strong><span>${escapeHTML(details)}</span></div>
              <span class="status-mini scheduled">Scheduled</span>
            </div>`;
          }).join("")}`
        : "";
      const emptyMessage = holiday.active
        ? `${holidayBadge}${holidayReason && !(isSunday && holidayReason === "Sunday") ? reason : ""}`
        : "<strong>No classes today</strong>";
      document.querySelector("#today-schedule").innerHTML =
        `<div class="no-classes-message">${emptyMessage}</div>${preview}`;
      return;
    }
    document.querySelector("#today-schedule").innerHTML = periods.map((period) => {
      const currentCell = cells.find((cell) => cell.date === todayDate && cell.period === period.period);
      const color = portalSubjectColor(model, period.code, period.name);
      const currentDay = DAY_CODES[new Date(`${todayDate}T00:00:00.000Z`).getUTCDay()];
      const slotTime = period.start || period.end ? period : portalSlotTime(currentDay, period, model);
      const range = formatTimeRange(slotTime.start, slotTime.end);
      const note = currentCell?.notes || "";
      return `<div class="today-row" title="${escapeHTML(note)}">
        <span class="timeline-dot" style="--subject-color:${color}"></span><span class="today-time">${escapeHTML(range || `P${period.period}`)}</span>
        <div class="today-subject"><strong>${escapeHTML(period.name || period.code)}</strong><span>${escapeHTML(period.code || "")}${period.faculty ? ` · ${escapeHTML(period.faculty)}` : ""}${period.room ? ` · ${escapeHTML(period.room)}` : ""}</span></div>
        <span class="status-mini ${statusClass(period.status)}">${statusLabel(period.status)}</span>
      </div>`;
    }).join("");
    return;
  }
  const monday = timetable[0];
  document.querySelector("#today-schedule").innerHTML = monday.periods.slice(0, 4).map((period, index) => {
    const subject = subjectById(period.subjectId);
    const status = periodStatuses[0][index];
    return `<div class="today-row"><span class="timeline-dot" style="--subject-color:${subjectColor(subject.code)}"></span><span class="today-time">${escapeHTML(formatTime12(period.start) || period.time.split(" – ")[0])}</span><div class="today-subject"><strong>${escapeHTML(subject.name)}</strong><span>${escapeHTML(subject.code)} · ${escapeHTML(subject.faculty)}</span></div><span class="status-mini ${statusClass(status)}">${statusLabel(status)}</span></div>`;
  }).join("");
}

function statusClass(status) {
  if (status === "present") return "present";
  if (status === "absent") return "absent";
  if (status === "not_marked" || status === "not-marked") return "unmarked";
  return "scheduled";
}

function statusLabel(status) {
  if (status === "present") return "Present";
  if (status === "absent") return "Absent";
  if (status === "not_marked" || status === "not-marked") return "Not marked";
  return "Scheduled";
}

function isSundayDate(date) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.getUTCDay() === 0;
}

function dateForWeekdayInWeek(weekStartDate, code) {
  const offset = WEEKDAYS.indexOf(code);
  if (!weekStartDate || offset < 0) return "";
  const current = new Date(`${weekStartDate}T00:00:00.000Z`);
  if (Number.isNaN(current.getTime())) return "";
  current.setUTCDate(current.getUTCDate() + offset);
  return localDateKey(current);
}

function buildPortalPeriodDays(model, week) {
  const byKey = new Map();
  const addEntry = (entry) => {
    if (!entry) return;
    const rawDate = typeof entry.date === "string" ? (entry.date.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "") : "";
    const code = dayCode(entry.day || entry.code, rawDate);
    if (code === "SUN" || isSundayDate(rawDate)) return;
    const date = rawDate || dateForWeekdayInWeek(week.start, code);
    if (isSundayDate(date)) return;
    const normalizedCode = code || dayCode("", date);
    if (!normalizedCode || normalizedCode === "SUN") return;
    const key = date || `day:${normalizedCode}`;
    const existing = byKey.get(key);
    const holidayReason = typeof entry.holidayReason === "string" ? entry.holidayReason.trim() : "";
    if (!existing) {
      byKey.set(key, {
        dayCode: normalizedCode,
        short: normalizedCode,
        date,
        holidayReason
      });
    } else {
      if (!existing.date && date) existing.date = date;
      if (!existing.holidayReason && holidayReason) existing.holidayReason = holidayReason;
    }
  };

  const modelDays = Array.isArray(model?.week?.days) ? model.week.days : [];
  const matchingModelDays = modelDays.filter((item) => {
    const rawDate = typeof item?.date === "string" ? (item.date.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "") : "";
    if (!rawDate) return true;
    return !week.start || weekStart(rawDate) === week.start;
  });
  matchingModelDays.forEach(addEntry);
  (week.cells || []).forEach((cell) => addEntry({ date: cell.date, day: cell.day }));

  if (!matchingModelDays.length && week.start) {
    WEEKDAYS.forEach((code) => addEntry({ day: code }));
  }

  return [...byKey.values()]
    .sort((left, right) => {
      if (left.date && right.date) return left.date.localeCompare(right.date);
      if (left.date) return -1;
      if (right.date) return 1;
      const leftIndex = WEEKDAYS.indexOf(left.dayCode);
      const rightIndex = WEEKDAYS.indexOf(right.dayCode);
      return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex);
    })
    .map((item, index) => {
      const holiday = item.date ? holidayForDate(model, item.date) : { active: false, reason: "" };
      const reason = holiday.reason || item.holidayReason || "";
      const hasData = (week.cells || []).some((cell) => item.date
        ? cell.date === item.date
        : dayCode(cell.day, cell.date) === item.dayCode);
      return {
        ...item,
        index,
        hasData,
        isHoliday: Boolean(holiday.active || item.holidayReason),
        holidayReason: reason
      };
    });
}

export function getPortalPeriodDays(model, history = {}, requestedWeekIndex = -1) {
  const weeks = portalWeeks(model, history);
  if (!weeks.length && model?.capturedDate) {
    weeks.push({ start: weekStart(model.capturedDate), cells: [] });
  }
  if (!weeks.length) return [];
  const weekIndex = Math.max(0, Math.min(requestedWeekIndex < 0 ? weeks.length - 1 : requestedWeekIndex, weeks.length - 1));
  return buildPortalPeriodDays(model, weeks[weekIndex]);
}

export function getDefaultPortalPeriodDayIndex(periodDays) {
  if (!Array.isArray(periodDays) || !periodDays.length) return 0;
  const today = getIndiaDateKey();
  const todayIndex = periodDays.findIndex((item) => item.date === today && item.hasData);
  if (todayIndex >= 0) return todayIndex;
  for (let index = periodDays.length - 1; index >= 0; index -= 1) {
    if (periodDays[index].hasData) return index;
  }
  const todayFallback = periodDays.findIndex((item) => item.date === today);
  return todayFallback >= 0 ? todayFallback : periodDays.length - 1;
}

function renderPortalPeriodDay(dayIndex, model, history, requestedWeekIndex) {
  const weeks = portalWeeks(model, history);
  if (!weeks.length && model.capturedDate) {
    weeks.push({ start: weekStart(model.capturedDate), cells: [] });
  }
  const weekIndex = Math.max(0, Math.min(requestedWeekIndex < 0 ? weeks.length - 1 : requestedWeekIndex, weeks.length - 1));
  const week = weeks[weekIndex] || { start: "", cells: [] };
  const days = buildPortalPeriodDays(model, week);
  const activeDayIndex = !days.length
    ? 0
    : (dayIndex == null || dayIndex < 0)
      ? getDefaultPortalPeriodDayIndex(days)
      : Math.max(0, Math.min(Number(dayIndex) || 0, days.length - 1));
  const selectedDay = days[activeDayIndex] || null;
  const selectedDate = selectedDay?.date || "";
  const selectedCells = selectedDay
    ? week.cells
      .filter((cell) => selectedDate
        ? cell.date === selectedDate
        : dayCode(cell.day, cell.date) === selectedDay.dayCode)
      .sort((a, b) => a.period - b.period)
    : [];
  const counts = selectedCells.reduce((result, cell) => {
    if (cell.status === "present") result.present += 1;
    else if (cell.status === "absent") result.absent += 1;
    else if (cell.status === "not_marked") result.notMarked += 1;
    else result.scheduled += 1;
    return result;
  }, { present: 0, absent: 0, notMarked: 0, scheduled: 0 });
  const date = selectedDate ? new Date(`${selectedDate}T00:00:00.000Z`) : null;
  const firstDate = days.find((item) => item.date)?.date || "";
  const lastDate = [...days].reverse().find((item) => item.date)?.date || "";
  const end = week.start ? new Date(`${week.start}T00:00:00.000Z`) : null;
  if (end) end.setUTCDate(end.getUTCDate() + 5);
  const weekRangeStart = week.start || firstDate;
  const weekRangeEnd = end ? localDateKey(end) : lastDate;
  const weekLabel = weekRangeStart && weekRangeEnd
    ? `Week of ${dateLabel(weekRangeStart)} – ${dateLabel(weekRangeEnd)}`
    : "Attendance history";

  document.querySelector("#period-week-label").textContent = weekLabel;
  document.querySelector("#period-week-controls").hidden = false;
  document.querySelector("#period-week-prev").disabled = weekIndex <= 0;
  document.querySelector("#period-week-next").disabled = weekIndex >= weeks.length - 1;
  document.querySelector("#period-day-prev").disabled = activeDayIndex <= 0;
  document.querySelector("#period-day-next").disabled = activeDayIndex >= days.length - 1;
  document.querySelector("#period-day-tabs").innerHTML = days.map((item) => `
    <button class="day-tab ${item.index === activeDayIndex ? "active" : ""} ${item.isHoliday ? "holiday-day" : ""}" data-period-day="${item.index}" data-date="${escapeHTML(item.date || "")}" aria-pressed="${item.index === activeDayIndex}"${item.isHoliday ? ` title="${escapeHTML(item.holidayReason || "Holiday")}"` : ""}>
      <span>${item.short}</span><strong>${item.date ? new Date(`${item.date}T00:00:00.000Z`).getUTCDate() : "—"}</strong>
    </button>`).join("");
  const dayName = date && !Number.isNaN(date.getTime())
    ? `${weekdayForDateKey(selectedDate)}, ${dateLabel(selectedDate)}`
    : selectedDay?.dayCode || "Day";
  const semesterText = [semesterLabel(model.semester, true), model.student?.className || ""].filter(Boolean).join(" · ");
  document.querySelector("#period-summary").innerHTML = `
    <div class="period-summary-date"><strong>${dayName}</strong><span>${escapeHTML(semesterText || "Portal attendance history")}</span></div>
    <div class="period-summary-counts"><span class="summary-status present"><b>${counts.present}</b> present</span><span class="summary-status absent"><b>${counts.absent}</b> absent</span><span class="summary-status unmarked"><b>${counts.notMarked}</b> not marked</span><span class="summary-status"><b>${counts.scheduled}</b> scheduled</span></div>`;
  const breaks = breakPlan(model, selectedCells.map((cell) => Number(cell.period)));
  const emptyMarkup = selectedDay?.isHoliday
    ? `<p class="holiday-day-note"><span class="holiday-badge">Holiday</span>${escapeHTML(selectedDay.holidayReason || "No classes held")}</p>`
    : '<p class="capture-empty">No periods were recorded for this day.</p>';
  document.querySelector("#period-list").innerHTML = selectedCells.length
    ? selectedCells.map((cell) => {
      const note = cell.notes || "";
      const day = dayCode(cell.day, cell.date);
      const timing = portalSlotTime(day, { period: cell.period }, model);
      const start = cell.start || timing.start;
      const endTime = cell.end || timing.end;
      const current = isCurrentPeriod(cell.date, start, endTime);
      const time = formatTimeRange(start, endTime);
      const range = time || `Period ${cell.period}`;
      const color = portalSubjectColor(model, cell.code, cell.name);
      const row = `<div class="period-row ${current ? "current-period" : ""}" title="${escapeHTML(note)}">
        <div class="period-time" aria-label="${escapeHTML(range)}">${timetableTimeMarkup(start, endTime, range)}<small>Period ${cell.period}</small></div>
        <span class="period-color" style="--subject-color:${color}"></span>
        <div class="period-subject"><strong>${escapeHTML(cell.name || cell.code || "Class")}</strong><span>${escapeHTML(cell.code || "")}${cell.faculty ? ` · ${escapeHTML(cell.faculty)}` : ""}${cell.room ? ` · ${escapeHTML(cell.room)}` : ""}</span></div>
        ${current ? '<span class="current-label"><i></i> Current</span>' : "<span></span>"}
        <span class="status-pill ${statusClass(cell.status)}">${statusLabel(cell.status)}</span>
      </div>`;
      const breakInfo = breaks.get(Number(cell.period));
      const breakTimeRange = breakInfo ? formatTimeRange(breakInfo.start, breakInfo.end) : "";
      const breakRow = breakInfo
        ? `<div class="break-row"><div class="break-time" aria-label="${escapeHTML(breakTimeRange)}">${timetableTimeMarkup(breakInfo.start, breakInfo.end, breakTimeRange)}</div><b>${breakInfo.label}</b><span>${breakInfo.minutes} min</span></div>`
        : "";
      return row + breakRow;
    }).join("")
    : emptyMarkup;
  return weekIndex;
}

export function renderPeriodDay(dayIndex, timetable, model = null, history = {}, weekIndex = -1) {
  if (model) return renderPortalPeriodDay(dayIndex, model, history, weekIndex);
  const safeDayIndex = Math.max(0, Math.min(Number(dayIndex) < 0 ? 0 : (Number(dayIndex) || 0), days.length - 1));
  document.querySelector("#period-week-controls").hidden = true;
  document.querySelector("#period-day-prev").disabled = safeDayIndex <= 0;
  document.querySelector("#period-day-next").disabled = safeDayIndex >= days.length - 1;
  document.querySelector("#period-week-label").textContent = "Week of May 12 – 17, 2025";
  const selectedDay = days[safeDayIndex];
  const day = timetable[safeDayIndex];
  const statuses = periodStatuses[safeDayIndex];
  const counts = statuses.reduce((acc, status) => {
    acc[status] += 1;
    return acc;
  }, { present: 0, absent: 0, "not-marked": 0 });
  document.querySelector("#period-day-tabs").innerHTML = days.map((item, index) => `
    <button class="day-tab ${index === safeDayIndex ? "active" : ""}" data-period-day="${index}" aria-pressed="${index === safeDayIndex}">
      <span>${item.short}</span><strong>${item.date}</strong>
    </button>`).join("");
  document.querySelector("#period-summary").innerHTML = `
    <div class="period-summary-date"><strong>${selectedDay.name}, May ${selectedDay.date}</strong><span>Semester 4 · Section A</span></div>
    <div class="period-summary-counts"><span class="summary-status present"><b>${counts.present}</b> present</span><span class="summary-status absent"><b>${counts.absent}</b> absent</span><span class="summary-status unmarked"><b>${counts["not-marked"]}</b> not marked</span></div>`;
  document.querySelector("#period-list").innerHTML = day.periods.map((period, index) => {
    const status = statuses[index];
    const subject = subjectById(period.subjectId);
    const current = safeDayIndex === 0 && index === 2;
    const periodRange = formatTimeRange(period.start, period.end) || period.time;
    const row = `<div class="period-row ${current ? "current-period" : ""}">
      <div class="period-time" aria-label="${escapeHTML(periodRange)}">${timetableTimeMarkup(period.start, period.end, periodRange)}<small>Period ${index + 1}</small></div>
      <span class="period-color" style="--subject-color:${subjectColor(subject.code)}"></span>
      <div class="period-subject"><strong>${escapeHTML(subject.name)}</strong><span>${escapeHTML(subject.code)} · ${escapeHTML(subject.faculty)}</span></div>
      ${current ? '<span class="current-label"><i></i> Current</span>' : ""}
      <span class="status-pill ${statusClass(status)}">${statusLabel(status)}</span>
    </div>`;
    const breakTimeRange = formatTimeRange("11:00", "11:20");
    const breakRow = index === 2 ? `<div class="break-row"><div class="break-time" aria-label="${escapeHTML(breakTimeRange)}">${timetableTimeMarkup("11:00", "11:20", breakTimeRange)}</div><b>☕ ${breakPeriod.label}</b><span>20 min</span></div>` : "";
    return row + breakRow;
  }).join("");
  return -1;
}

function addMinutes(time, amount) {
  const [hours, minutes] = String(time || "").split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return "";
  const total = hours * 60 + minutes + amount;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function portalSlotTime(day, slot, model) {
  const period = Number(slot.period);
  const cell = model.week?.cells?.find((item) => dayCode(item.day, item.date) === day && Number(item.period) === period);
  if (cell?.start && cell?.end) return { start: cell.start, end: cell.end, cell };
  if (slot.start && slot.end) return { start: slot.start, end: slot.end, cell };
  const timing = model.timing || {};
  const duration = Number(timing.minutes) || 50;
  const start = timing.start || "";
  const periodCount = Number(timing.periods) || 0;
  const shortBreaks = (timing.shortBreaks || []).filter((item) => Number(item.afterPeriod) && Number(item.durationMinutes));
  const lunchAfter = Number(timing.lunchAfter) || 0;
  const lunchMinutes = Number(timing.lunchMinutes) || 0;
  const breaks = [...shortBreaks];
  if (lunchAfter && !breaks.some((item) => Number(item.afterPeriod) === lunchAfter)) {
    breaks.push({ afterPeriod: lunchAfter, durationMinutes: lunchMinutes });
  }
  if (!start) return { start: "", end: "", cell: cell || null };
  const offset = (period - 1) * duration
    + breaks.reduce((total, item) => total + (Number(item.afterPeriod) < period ? Number(item.durationMinutes) : 0), 0);
  const slotStart = addMinutes(start, offset);
  return {
    start: cell?.start || slot.start || slotStart,
    end: cell?.end || slot.end || addMinutes(slotStart, duration),
    cell: cell || null
  };
}

function getPeriods(model) {
  const periods = Array.from(new Set(Object.values(model.timetable || {}).flat().map((slot) => Number(slot.period))))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const periodCount = Number(model.timing?.periods) || periods.length;
  if (!periods.length && periodCount) periods.push(...Array.from({ length: periodCount }, (_, index) => index + 1));
  return periods;
}

function slotFor(model, day, period) {
  return (model.timetable?.[day] || []).find((slot) => Number(slot.period) === Number(period));
}

function breakPlan(model, periods) {
  const breaks = new Map();
  const weekdays = modelWeekdays(model);
  for (let index = 0; index < periods.length - 1; index += 1) {
    const period = periods[index];
    const nextPeriod = periods[index + 1];
    if (Number(nextPeriod) !== Number(period) + 1) continue;
    let gap = null;
    for (const day of (weekdays.length ? weekdays : Object.keys(model.timetable || {}))) {
      const currentTime = portalSlotTime(day, slotFor(model, day, period) || { period }, model);
      const nextTime = portalSlotTime(day, slotFor(model, day, nextPeriod) || { period: nextPeriod }, model);
      const endMinutes = timeToMinutes(currentTime.end);
      const nextStartMinutes = timeToMinutes(nextTime.start);
      if (Number.isFinite(endMinutes) && Number.isFinite(nextStartMinutes) && nextStartMinutes > endMinutes) {
        gap = { start: currentTime.end, end: nextTime.start, minutes: nextStartMinutes - endMinutes };
        break;
      }
    }
    if (gap) {
      breaks.set(period, {
        ...gap,
        label: gap.minutes >= 45 ? "Lunch break" : "Break"
      });
    }
  }
  return breaks;
}

function timetableWeekLabel(dateKeys) {
  const first = dateKeys[0];
  const last = dateKeys[dateKeys.length - 1];
  const firstYear = first.slice(0, 4);
  const lastYear = last.slice(0, 4);
  const firstLabel = dateLabel(first, { month: "short", day: "numeric" });
  const lastLabel = dateLabel(last, {
    month: "short",
    day: "numeric",
    ...(firstYear !== lastYear ? { year: "numeric" } : {})
  });
  return `${firstLabel} – ${lastLabel}, ${lastYear}`;
}

function timetableTimeMarkup(start, end, fallback) {
  if (!start || !end) return `<span class="time-part">${escapeHTML(fallback || "")}</span>`;
  const startLabel = formatTime12(start);
  const endLabel = formatTime12(end);
  return `<span class="time-part time-start">${escapeHTML(startLabel)}</span><span class="time-part time-end">${escapeHTML(endLabel)}</span>`;
}

function holidayLabel(model, date) {
  return holidayForDate(model, date);
}

function subjectLegend(model) {
  const items = new Map();
  (model.subjects || []).forEach((item) => items.set(item.code, item.name || item.code));
  Object.values(model.timetable || {}).flat().forEach((item) => items.set(item.code, item.name || item.code));
  return [...items].map(([code, name]) => `<span class="subject-legend-item"><i style="--subject-color:${portalSubjectColor(model, code, name)}"></i><b>${escapeHTML(code)}</b><span>${escapeHTML(name)}</span></span>`).join("");
}

function renderPortalTimetable(model, mode, dayIndex, weekOffset = 0) {
  const content = document.querySelector("#timetable-content");
  const today = getIndiaDateKey();
  const weekdays = modelWeekdays(model);
  if (!weekdays.length) {
    content.innerHTML = '<p class="capture-empty">Waiting for portal timetable data.</p>';
    return;
  }
  const dates = getCurrentWeekDateKeys(weekOffset, new Date(), weekdays.length);
  const periods = getPeriods(model);
  const breaks = breakPlan(model, periods);
  const dateByDay = Object.fromEntries(weekdays.map((day, index) => [day, dates[index]]));
  const liveDay = weekdays[dates.indexOf(today)];
  const livePeriod = liveDay && periods.find((period) => {
    const time = portalSlotTime(liveDay, slotFor(model, liveDay, period) || { period }, model);
    return isCurrentPeriod(today, time.start, time.end);
  });
  const liveTime = livePeriod
    ? portalSlotTime(liveDay, slotFor(model, liveDay, livePeriod) || { period: livePeriod }, model)
    : null;
  const liveProgress = liveTime ? currentProgress(liveTime.start, liveTime.end) : 0;
  document.querySelector("#timetable-week-label").textContent = timetableWeekLabel(dates);
  const semesterText = semesterLabel(model.semester, true);
  document.querySelector("#timetable-scope").textContent = [semesterText, model.student?.className || ""].filter(Boolean).join(" · ") || "Portal timetable";
  const controls = document.querySelector("#timetable-day-controls");
  controls.hidden = mode !== "day";
  const weekControls = document.querySelector("#timetable-week-controls");
  if (weekControls) {
    weekControls.hidden = false;
    document.querySelector("#timetable-week-prev").disabled = weekOffset <= -52;
    document.querySelector("#timetable-week-next").disabled = weekOffset >= 52;
  }
  const day = weekdays[dayIndex] || weekdays[0];
  const selectedDate = dateByDay[day];
  const selectedHoliday = holidayLabel(model, selectedDate);
  const dayLabel = `${weekdayForDateKey(selectedDate)}, ${dateLabel(selectedDate)}`;

  if (mode === "day") {
    const schedule = periods.map((period) => {
      const slot = slotFor(model, day, period);
      const time = portalSlotTime(day, slot || { period }, model);
      const cell = time.cell;
      const current = isCurrentPeriod(selectedDate, time.start, time.end);
      const note = cell?.notes || "";
      const slotCode = slot?.code || "";
      const currentPosition = current ? currentProgress(time.start, time.end) * 100 : 0;
      const rowRange = formatTimeRange(time.start, time.end) || `Period ${period}`;
      const row = `<div class="day-schedule-row ${current ? "current-period now-row" : ""}" title="${escapeHTML([slot?.faculty, note].filter(Boolean).join(" · "))}">
        <div class="period-time" aria-label="${escapeHTML(rowRange)}">${timetableTimeMarkup(time.start, time.end, rowRange)}<small>Period ${period}</small></div>
        <span class="period-color" style="--subject-color:${portalSubjectColor(model, slotCode, slot?.name)}"></span>
        <div class="period-subject"><strong>${escapeHTML(slot?.name || slotCode || "No class scheduled")}</strong><span>${escapeHTML(slotCode)}</span></div>
        ${current ? '<span class="current-label"><i></i> Now</span>' : ""}
        ${current ? `<i class="now-line" style="top:${currentPosition}%"></i>` : ""}
      </div>`;
      const breakInfo = breaks.get(period);
      const breakRange = breakInfo ? formatTimeRange(breakInfo.start, breakInfo.end) : "";
      const breakRow = breakInfo
        ? `<div class="break-row"><div class="break-time" aria-label="${escapeHTML(breakRange)}">${timetableTimeMarkup(breakInfo.start, breakInfo.end, breakRange)}</div><b>${breakInfo.label}</b><span>${breakInfo.minutes} min</span></div>`
        : "";
      return row + breakRow;
    }).join("");
    content.innerHTML = `<div class="single-day-heading"><strong>${escapeHTML(dayLabel)}</strong><span>${escapeHTML([semesterText, model.student?.className || ""].filter(Boolean).join(" · "))}</span></div>
      ${selectedHoliday.active ? `<p class="holiday-day-note"><span class="holiday-badge">Holiday</span>${escapeHTML(selectedHoliday.reason)}</p>` : ""}
      <div class="day-schedule">${schedule || '<p class="capture-empty">No timetable slots were captured.</p>'}</div>`;
    return;
  }

  const gridItems = [];
  gridItems.push(`<div class="timetable-time-head" style="grid-column:1;grid-row:1">TIME</div>`);
  weekdays.forEach((dayCodeValue, index) => {
    const date = dates[index];
    const holiday = holidayLabel(model, date);
    const classes = ["timetable-day-header"];
    if (date === today) classes.push("current-day");
    if (holiday.active) classes.push("holiday-column");
    gridItems.push(`<div role="columnheader" class="${classes.join(" ")}" style="grid-column:${index + 2};grid-row:1" title="${escapeHTML(holiday.reason)}"><strong>${dayCodeValue}</strong><span>${Number(date.slice(-2))}</span>${holiday.active ? `<small>Holiday${holiday.reason ? ` · ${escapeHTML(holiday.reason)}` : ""}</small>` : ""}</div>`);
  });

  const periodRows = new Map();
  const breakRows = new Map();
  const gridRowHeights = ["48px"];
  let gridRow = 2;
  periods.forEach((period) => {
    periodRows.set(period, gridRow);
    gridRowHeights.push("minmax(76px, auto)");
    gridRow += 1;
    if (breaks.has(period)) {
      breakRows.set(period, gridRow);
      gridRowHeights.push("36px");
      gridRow += 1;
    }
  });

  periods.forEach((period) => {
    const row = periodRows.get(period);
    const time = (modelWeekdays(model)).map((dayCodeValue) => portalSlotTime(dayCodeValue, slotFor(model, dayCodeValue, period) || { period }, model))
      .find((slotTime) => slotTime.start || slotTime.end);
    const timeRange = formatTimeRange(time?.start, time?.end) || `Period ${period}`;
    const rowCurrent = (modelWeekdays(model)).some((dayCodeValue) => isCurrentPeriod(
      dateByDay[dayCodeValue],
      portalSlotTime(dayCodeValue, slotFor(model, dayCodeValue, period) || { period }, model).start,
      portalSlotTime(dayCodeValue, slotFor(model, dayCodeValue, period) || { period }, model).end
    ));
    const progress = rowCurrent && time ? currentProgress(time.start, time.end) : 0;
    gridItems.push(`<div role="rowheader" class="timetable-time ${rowCurrent ? "now-row" : ""}" style="grid-column:1;grid-row:${row}" aria-label="${escapeHTML(timeRange)}" title="Period ${period}">${timetableTimeMarkup(time?.start, time?.end, timeRange)}${rowCurrent ? `<i class="now-line" style="top:${progress * 100}%"></i>` : ""}</div>`);
  });

  (modelWeekdays(model)).forEach((dayCodeValue, dayIndexValue) => {
    const date = dates[dayIndexValue];
    const holiday = holidayLabel(model, date);
    const occupied = new Set();
    for (const period of periods) {
      if (occupied.has(period)) continue;
      const slot = slotFor(model, dayCodeValue, period);
      const row = periodRows.get(period);
      const rowClass = holiday.active ? "holiday-column" : "";
      if (!slot) {
        const currentRow = period === livePeriod;
        gridItems.push(`<div role="gridcell" class="timetable-cell empty ${rowClass} ${currentRow ? "current-period" : ""}" style="grid-column:${dayIndexValue + 2};grid-row:${row}" title="${escapeHTML(holiday.reason)}">—${currentRow ? `<i class="now-line" style="top:${liveProgress * 100}%"></i>` : ""}</div>`);
        continue;
      }
      let span = 1;
      let nextIndex = periods.indexOf(period) + 1;
      while (nextIndex < periods.length) {
        const nextPeriod = periods[nextIndex];
        const consecutive = Number(nextPeriod) === Number(periods[nextIndex - 1]) + 1;
        const crossesBreak = breaks.has(periods[nextIndex - 1]);
        const nextSlot = slotFor(model, dayCodeValue, nextPeriod);
        const sameSubject = nextSlot
          && nextSlot.code === slot.code
          && nextSlot.name === slot.name
          && nextSlot.faculty === slot.faculty;
        if (!consecutive || crossesBreak || !sameSubject) break;
        occupied.add(nextPeriod);
        span += 1;
        nextIndex += 1;
      }
      const currentPeriod = livePeriod !== undefined
        && periods.indexOf(livePeriod) >= periods.indexOf(period)
        && periods.indexOf(livePeriod) < periods.indexOf(period) + span;
      const nowPosition = currentPeriod
        ? ((periods.indexOf(livePeriod) - periods.indexOf(period)) + liveProgress) / span * 100
        : null;
      const cell = model.week?.cells?.find((item) => dayCode(item.day, item.date) === dayCodeValue && Number(item.period) === Number(period));
      const title = [slot.faculty, cell?.notes, holiday.reason].filter(Boolean).join(" · ");
      const classNames = ["timetable-cell"];
      if (rowClass) classNames.push(rowClass);
      if (/\bLAB\b|OSL$/i.test(slot.code || "")) classNames.push("lab-cell");
      if (currentPeriod) classNames.push("current-period");
      gridItems.push(`<div role="gridcell" class="${classNames.join(" ")}" style="--subject-color:${portalSubjectColor(model, slot.code, slot.name)};grid-column:${dayIndexValue + 2};grid-row:${row} / span ${span}" title="${escapeHTML(title)}">
        <strong>${escapeHTML(slot.name || slot.code)}</strong><span>${escapeHTML(slot.code || "")}</span>${nowPosition !== null ? `<i class="now-line" style="top:${nowPosition}%"></i>` : ""}
      </div>`);
    }
  });

  breaks.forEach((breakInfo, afterPeriod) => {
    const row = breakRows.get(afterPeriod);
    gridItems.push(`<div class="timetable-break" role="row" style="grid-column:1 / -1;grid-row:${row}"><strong>${breakInfo.label} · ${escapeHTML(formatTimeRange(breakInfo.start, breakInfo.end))} (${breakInfo.minutes} min)</strong></div>`);
  });

  content.innerHTML = `<div class="timetable-grid" role="grid" aria-label="Weekly timetable" style="grid-template-rows:${gridRowHeights.join(" ")}">${gridItems.join("")}</div>
    <div class="timetable-legend"><span><i class="current-dot"></i> Current period · India time</span><span>${escapeHTML(timetableWeekLabel(dates))}</span></div>
    <div class="subject-color-legend" aria-label="Subject color legend">${subjectLegend(model)}</div>`;
}

function renderSampleTimetable(timetable, mode, dayIndex, weekOffset) {
  const dates = getCurrentWeekDateKeys(weekOffset);
  const content = document.querySelector("#timetable-content");
  const weekLabel = timetableWeekLabel(dates);
  document.querySelector("#timetable-week-label").textContent = weekLabel;
  document.querySelector("#timetable-scope").textContent = "Sample timetable";
  document.querySelector("#timetable-day-controls").hidden = mode !== "day";
  const weekControls = document.querySelector("#timetable-week-controls");
  if (weekControls) weekControls.hidden = false;
  if (mode === "day") {
    const selectedDay = timetable[dayIndex];
    const date = dates[dayIndex];
    const rows = selectedDay.periods.map((period, index) => {
      const periodRange = formatTimeRange(period.start, period.end) || period.time;
      const breakRange = formatTimeRange("11:00", "11:20");
      return `<div class="day-schedule-row">
      <div class="period-time" aria-label="${escapeHTML(periodRange)}">${timetableTimeMarkup(period.start, period.end, periodRange)}<small>Period ${index + 1}</small></div>
      <span class="period-color" style="--subject-color:${subjectColor(period.code)}"></span>
      <div class="period-subject" title="${escapeHTML(period.faculty)}"><strong>${escapeHTML(period.subject)}</strong><span>${escapeHTML(period.code)}</span></div>
    </div>${index === 2 ? `<div class="break-row"><div class="break-time" aria-label="${escapeHTML(breakRange)}">${timetableTimeMarkup("11:00", "11:20", breakRange)}</div><b>Break</b><span>20 min</span></div>` : ""}`;
    }).join("");
    content.innerHTML = `<div class="single-day-heading"><strong>${weekdayForDateKey(date)}, ${dateLabel(date)}</strong></div><div class="day-schedule">${rows}</div>`;
    return;
  }
  const grid = [];
  const gridRowHeights = ["48px"];
  grid.push(`<div class="timetable-time-head" style="grid-column:1;grid-row:1">TIME</div>`);
  dates.forEach((date, index) => grid.push(`<div class="timetable-day-header" style="grid-column:${index + 2};grid-row:1"><strong>${WEEKDAYS[index]}</strong><span>${Number(date.slice(-2))}</span></div>`));
  let row = 2;
  periodTimes.forEach((time, periodIndex) => {
    const currentTime = timetable[0].periods[periodIndex];
    const timeRange = formatTimeRange(currentTime.start, currentTime.end);
    grid.push(`<div class="timetable-time" aria-label="${escapeHTML(timeRange)}" style="grid-column:1;grid-row:${row}">${timetableTimeMarkup(currentTime.start, currentTime.end, timeRange)}</div>`);
    timetable.forEach((day, index) => {
      const period = day.periods[periodIndex];
      grid.push(`<div class="timetable-cell" style="--subject-color:${subjectColor(period.code)};grid-column:${index + 2};grid-row:${row}" title="${escapeHTML(period.faculty)}"><strong>${escapeHTML(period.subject)}</strong><span>${escapeHTML(period.code)}</span></div>`);
    });
    gridRowHeights.push("minmax(76px, auto)");
    row += 1;
    if (periodIndex === 2) {
      gridRowHeights.push("36px");
      grid.push(`<div class="timetable-break" style="grid-column:1 / -1;grid-row:${row}"><strong>Break · ${escapeHTML(formatTimeRange("11:00", "11:20"))} (20 min)</strong></div>`);
      row += 1;
    }
  });
  content.innerHTML = `<div class="timetable-grid" role="grid" style="grid-template-rows:${gridRowHeights.join(" ")}">${grid.join("")}</div><div class="subject-color-legend">${subjects.map((subject) => `<span class="subject-legend-item"><i style="--subject-color:${subjectColor(subject.code)}"></i><b>${escapeHTML(subject.code)}</b></span>`).join("")}</div>`;
}

export function renderTimetable(timetable, mode, dayIndex, model = null, weekOffset = 0) {
  if (model) {
    renderPortalTimetable(model, mode, dayIndex, weekOffset);
    return;
  }
  renderSampleTimetable(timetable, mode, dayIndex, weekOffset);
}

function holidayListItem(holiday, today) {
  const date = new Date(`${holiday.date}T00:00:00.000Z`);
  const dayDifference = Math.round((date.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const weekday = weekdayForDateKey(holiday.date, "en-US");
  const typeNames = {
    FESTIVAL: "Festival",
    NATIONAL: "National",
    COLLEGE: "College",
    PUBLIC: "Public"
  };
  const type = String(holiday.type || "").toUpperCase();
  const tags = [
    typeNames[type] ? `<span class="holiday-tag holiday-type">${typeNames[type]}</span>` : "",
    holiday.category === "CLASS_SUSPENDED" ? '<span class="holiday-tag class-suspended">Class suspended</span>' : "",
    weekday === "Sunday" ? '<span class="holiday-tag sunday-holiday">On a Sunday</span>' : ""
  ].filter(Boolean).join("");
  return `<li class="holiday-list-item">
    <time class="holiday-date-chip" datetime="${escapeHTML(holiday.date)}"><strong>${date.getUTCDate()}</strong><span>${escapeHTML(weekday.slice(0, 3))}</span></time>
    <div class="holiday-list-details"><strong class="holiday-name" title="${escapeHTML(holiday.name)}">${escapeHTML(holiday.name)}</strong><div class="holiday-tags">${tags}</div></div>
  </li>`;
}

function holidayMonthLabel(date) {
  return dateLabel(date, { month: "long", year: "numeric" });
}

function holidayNotesMarkup(notes) {
  if (!notes || typeof notes !== "object") return "";
  return Object.entries(notes)
    .filter(([, note]) => typeof note === "string" && note.trim())
    .map(([year, note]) => `<p class="holiday-note"><strong>${escapeHTML(year)} holiday note:</strong> ${escapeHTML(note.trim())}</p>`)
    .join("");
}

function holidaysByMonth(holidays, today) {
  if (!holidays.length) return '<p class="capture-empty">No holidays match this filter.</p>';
  const groups = new Map();
  holidays.forEach((holiday) => {
    const month = holidayMonthLabel(holiday.date);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month).push(holiday);
  });
  return [...groups].map(([month, items]) => `<section class="holiday-month-group"><h3>${escapeHTML(month)}</h3><ul class="holiday-list">${items.map((holiday) => holidayListItem(holiday, today)).join("")}</ul></section>`).join("");
}

export function renderHolidays(model = null, selectedFilter = "upcoming") {
  const content = document.querySelector("#holidays-content");
  if (!content) return;
  const today = getIndiaDateKey();
  const allHolidays = (model?.holidays || []).filter((item) => item.date && item.name)
    .sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
  const semesterStart = typeof model?.semester?.from === "string" ? model.semester.from : "";
  const semesterEnd = typeof model?.semester?.to === "string" ? model.semester.to : "";
  const semesterHolidays = semesterStart && semesterEnd
    ? allHolidays.filter((item) => item.date >= semesterStart && item.date <= semesterEnd)
    : [];
  const semesterCount = document.querySelector("#holidays-semester-count");
  if (semesterCount) {
    semesterCount.textContent = `${semesterHolidays.length} holiday${semesterHolidays.length === 1 ? "" : "s"} this semester`;
  }
  if (!model?.holidayDataAvailable) {
    content.innerHTML = '<div class="card holidays-empty"><span class="holiday-card-icon" aria-hidden="true">✦</span><h2>Open the portal&#39;s Holidays page once to load holidays</h2><p>Vishnu+ reads holiday data already loaded by the signed-in portal and keeps it on this device.</p><p>Open the portal&#39;s Holidays page once with Vishnu+ off so it can capture the list.</p></div>';
    return;
  }
  if (!allHolidays.length) {
    content.innerHTML = `<div class="card holidays-empty"><h2>No holidays are listed by the portal</h2><p>The captured holiday list is empty.</p></div>${holidayNotesMarkup(model.holidayNotes)}`;
    return;
  }

  const upcoming = allHolidays.filter((item) => item.date >= today);
  const past = allHolidays.filter((item) => item.date < today);
  const filters = {
    upcoming: upcoming,
    semester: semesterHolidays,
    past,
    all: allHolidays
  };
  const filter = Object.prototype.hasOwnProperty.call(filters, selectedFilter) ? selectedFilter : "upcoming";
  const labels = [
    ["upcoming", "Upcoming"],
    ["semester", "This semester"],
    ["past", "Past"],
    ["all", "All"]
  ];
  const next = upcoming[0];
  const daysUntil = next
    ? Math.round((Date.parse(`${next.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
    : null;
  const nextLabel = next
    ? daysUntil === 0 ? "Today" : `In ${daysUntil} day${daysUntil === 1 ? "" : "s"}`
    : "";
  const hero = next
    ? `<article class="card holiday-up-next"><span class="holiday-card-icon" aria-hidden="true">✦</span><div><p class="eyebrow">UP NEXT</p><h2 title="${escapeHTML(next.name)}">${escapeHTML(next.name)}</h2><span>${escapeHTML(dateLabel(next.date, { weekday: "short", month: "short", day: "numeric" }, "en-US"))} · ${nextLabel}</span></div></article>`
    : "";
  content.innerHTML = `${hero}
    <div class="holiday-filters" role="group" aria-label="Filter holidays">${labels.map(([value, label]) => `<button class="holiday-filter-chip ${filter === value ? "active" : ""}" type="button" data-holiday-filter="${value}" aria-pressed="${filter === value}">${label}${value === "semester" ? ` <span>${semesterHolidays.length}</span>` : ""}</button>`).join("")}</div>
    <section class="card holidays-list-card"><div class="card-heading"><div><p class="eyebrow">${filter === "semester" ? "THIS SEMESTER" : filter.toUpperCase()}</p><h2>${filter === "upcoming" ? "Upcoming holidays" : filter === "semester" ? "This semester" : filter === "past" ? "Past holidays" : "All holidays"}</h2></div></div>
      <div class="holiday-month-groups">${holidaysByMonth(filters[filter], today)}</div>
      ${holidayNotesMarkup(model.holidayNotes)}
    </section>`;
}

export function renderAnalytics(target, model = null) {
  if (model) {
    const portalSubjects = viewSubjects(model);
    const total = model.overall;
    const low = portalSubjects.filter((subject) => subject.portal.percent < target);
    const neededCount = low.reduce((sum, subject) => {
      const needed = Number(target) === Number(model.target)
        ? subject.portal.needed
        : classesNeeded(subject.attended, subject.conducted, target);
      return sum + (Number.isFinite(needed) ? needed : 0);
    }, 0);
    const stats = [
      ["Overall attendance", oneDecimal(Number(total.percent) || 0), `${total.attended} of ${total.held} classes`],
      ["At target", portalSubjects.length - low.length, `of ${portalSubjects.length} subjects`],
      ["Classes needed", neededCount, `to reach ${target}%`]
    ];
    document.querySelector("#analytics-stats").innerHTML = stats.map(([label, value, note]) => `<article class="card stat-card analytics-stat"><div class="stat-top"><span class="stat-icon purple">◈</span></div><div class="stat-value">${escapeHTML(value)}</div><div class="stat-label">${label}</div><div class="stat-note">${note}</div></article>`).join("");
    const highest = portalSubjects.reduce((best, current) => current.portal.percent > best.portal.percent ? current : best, portalSubjects[0]);
    const lowest = portalSubjects.reduce((best, current) => current.portal.percent < best.portal.percent ? current : best, portalSubjects[0]);
    document.querySelector("#analytics-insights").innerHTML = portalSubjects.length ? `
      <div><span class="insight-bullet green">↗</span><p><strong>${escapeHTML(highest.name)}</strong><small>Strongest subject at ${rounded(highest.portal.percent)}.</small></p></div>
      <div><span class="insight-bullet orange">!</span><p><strong>${escapeHTML(lowest.name)}</strong><small>${low.includes(lowest) ? "Needs attention" : "Lowest percentage"} at ${rounded(lowest.portal.percent)}.</small></p></div>
      <div><span class="insight-bullet purple">◎</span><p><strong>${low.length ? `${low.length} subject${low.length === 1 ? "" : "s"} below target` : "All clear"}</strong><small>${low.length ? `Your target is ${target}%.` : `Every subject is at or above ${target}%.`}</small></p></div>` : '<p class="capture-empty">No subject attendance was returned.</p>';
    document.querySelector("#analytics-subject-status").innerHTML = portalSubjects.map((subject) => {
      const item = subjectMetrics(subject, target);
      const attendance = subject.portal.percent;
      const needed = Number(target) === Number(model.target) ? subject.portal.needed : item.needed;
      const safe = Number(target) === Number(model.target) ? subject.portal.canMiss : item.safeToMiss;
      return `<div class="status-subject-row"><span class="subject-initials" style="--subject-color:${subject.color}">${escapeHTML(subject.short)}</span><div class="status-subject-info"><strong>${escapeHTML(subject.name)}</strong><span>${subject.attended} of ${subject.conducted} classes</span></div><div class="status-bar"><span style="width:${Math.min(100, attendance)}%;--progress-color:${subject.color}"></span><i style="left:${Math.min(100, target)}%"></i></div><strong class="status-percentage">${rounded(attendance)}</strong><span class="attendance-pill ${attendance < target ? "warning" : "good"}">${attendance < target ? `${needed} needed` : `${safe} safe to miss`}</span></div>`;
    }).join("") || '<p class="capture-empty">No subject attendance was returned.</p>';
    const trend = model.trend || [];
    document.querySelector("#analytics-trend").innerHTML = trend.length
      ? trend.map((point) => `<span class="trend-point"><strong>${rounded(Number(point.percent) || 0)}</strong><small>${escapeHTML(dateLabel(point.date))}</small></span>`).join("")
      : '<p class="capture-empty">No attendance trend was returned.</p>';
    document.querySelector("#analytics-scope").textContent = [semesterLabel(model.semester, true), model.scopeLabel].filter(Boolean).join(" · ") || "Portal attendance";
    return;
  }
  const totals = getTotals();
  document.querySelector("#analytics-scope").textContent = "Semester 4 · 2024–25";
  document.querySelector("#analytics-trend").innerHTML = '<p class="capture-empty">Sample records do not include a trend history.</p>';
  const overall = percentage(totals.attended, totals.conducted);
  const low = subjects.filter((subject) => percentage(subject.attended, subject.conducted) < target);
  const stats = [
    ["Semester average", oneDecimal(overall), "Across all six subjects"],
    ["Above target", subjects.length - low.length, `of ${subjects.length} subjects`],
    ["Classes to catch up", low.reduce((sum, subject) => sum + (classesNeeded(subject.attended, subject.conducted, target) || 0), 0), "To reach your target"]
  ];
  document.querySelector("#analytics-stats").innerHTML = stats.map(([label, value, note]) => `<article class="card stat-card analytics-stat"><div class="stat-top"><span class="stat-icon purple">◈</span><span class="stat-trend">Semester 4</span></div><div class="stat-value">${value}</div><div class="stat-label">${label}</div><div class="stat-note">${note}</div></article>`).join("");
  const highest = subjects.reduce((best, current) => percentage(current.attended, current.conducted) > percentage(best.attended, best.conducted) ? current : best);
  const lowest = subjects.reduce((best, current) => percentage(current.attended, current.conducted) < percentage(best.attended, best.conducted) ? current : best);
  document.querySelector("#analytics-insights").innerHTML = `
    <div><span class="insight-bullet green">↗</span><p><strong>${escapeHTML(highest.name)}</strong><small>Your strongest subject at ${rounded(percentage(highest.attended, highest.conducted))}.</small></p></div>
    <div><span class="insight-bullet orange">!</span><p><strong>${escapeHTML(lowest.name)}</strong><small>Needs attention at ${rounded(percentage(lowest.attended, lowest.conducted))}.</small></p></div>
    <div><span class="insight-bullet purple">◎</span><p><strong>${low.length ? `${low.length} subject${low.length === 1 ? "" : "s"} below target` : "All clear"}</strong><small>${low.length ? `Your target is ${target}%. Focus on consistent attendance.` : `Every subject is at or above ${target}%.`}</small></p></div>`;
  document.querySelector("#analytics-subject-status").innerHTML = subjects.map((subject) => {
    const item = subjectMetrics(subject, target);
    return `<div class="status-subject-row"><span class="subject-initials" style="--subject-color:${subject.color}">${escapeHTML(subject.short)}</span><div class="status-subject-info"><strong>${escapeHTML(subject.name)}</strong><span>${subject.attended} of ${subject.conducted} classes</span></div><div class="status-bar"><span style="width:${Math.min(100, item.attendance)}%;--progress-color:${subject.color}"></span><i style="left:${Math.min(100, target)}%"></i></div><strong class="status-percentage">${rounded(item.attendance)}</strong><span class="attendance-pill ${item.isLow ? "warning" : "good"}">${item.isLow ? `${item.needed} needed` : "On track"}</span></div>`;
  }).join("");
}

export function populateCalculator(model = null) {
  const select = document.querySelector("#calc-subject");
  const options = viewSubjects(model);
  const previous = select.value;
  select.innerHTML = options.map((subject) => `<option value="${escapeHTML(subject.id)}">${escapeHTML(subject.name)} · ${escapeHTML(subject.code)}</option>`).join("");
  if (options.some((subject) => subject.id === previous)) select.value = previous;
}

export function calculateScenario(subjectId, count, action, model = null) {
  const subject = getModelSubject(subjectId, model);
  if (!subject) return null;
  const before = percentage(subject.attended, subject.conducted);
  const nextAttended = subject.attended + (action === "attend" ? count : 0);
  const nextConducted = subject.conducted + count;
  const after = futurePercentage(subject.attended, subject.conducted, count, action);
  return { subject, count, action, before, after, attended: nextAttended, conducted: nextConducted };
}

export function calculateQuick(subjectId, target, type, model = null) {
  const subject = getModelSubject(subjectId, model);
  if (!subject) return null;
  if (model && Number(target) === Number(model.target)) {
    return type === "needed" ? subject.portal.needed : subject.portal.canMiss;
  }
  return type === "needed"
    ? classesNeeded(subject.attended, subject.conducted, Number(target))
    : safeClassesToMiss(subject.attended, subject.conducted, Number(target));
}
