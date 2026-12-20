const INDIA_TIME_ZONE = "Asia/Kolkata";

export function formatTime12(value) {
  const text = String(value ?? "").trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(text);
  if (!match) return text;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return text;
  const suffix = hours < 12 ? "AM" : "PM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

export function formatTimeRange(start, end) {
  const values = [start, end].filter(Boolean).map(formatTime12);
  return values.join(" – ");
}

export function getIndiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: INDIA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getIndiaTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: INDIA_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { hour: Number(values.hour), minute: Number(values.minute) };
}

export function getCurrentWeekDateKeys(weekOffset = 0, now = new Date(), count = 6) {
  const [year, month, day] = getIndiaDateKey(now).split("-").map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = monday.getUTCDay();
  monday.setUTCDate(monday.getUTCDate() + (dayOfWeek === 0 ? 1 : 1 - dayOfWeek) + Number(weekOffset || 0) * 7);
  return Array.from({ length: Math.max(1, Number(count) || 6) }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

export function formatDateKey(value, options = { month: "short", day: "numeric" }, locale = undefined) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(locale, { ...options, timeZone: "UTC" });
}

export function weekdayForDateKey(value, locale = undefined) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" });
}
