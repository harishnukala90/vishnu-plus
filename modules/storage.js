const KEYS = {
  preferences: "attendancePreferences",
  timetable: "attendanceTimetable",
  periodHistory: "periodHistory"
};
export const CAPTURE_STORAGE_PREFIX = "capturedPortal:";

export const defaultPreferences = {
  theme: "light",
  target: 75,
  reduceEffects: false,
  demoMode: false,
  subjectColors: {}
};

function hasChromeStorage() {
  return typeof chrome !== "undefined" && Boolean(chrome.storage && chrome.storage.local);
}

async function readKey(key) {
  if (hasChromeStorage()) {
    const value = await chrome.storage.local.get(key);
    return value[key];
  }
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : undefined;
  } catch (error) {
    console.error(`Unable to read ${key} from local storage`, error);
    return undefined;
  }
}

async function writeKey(key, value) {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  localStorage.setItem(key, JSON.stringify(value));
}

export async function loadPreferences() {
  const saved = await readKey(KEYS.preferences);
  if (!saved || typeof saved !== "object") return { ...defaultPreferences };
  return {
    theme: saved.theme === "dark" ? "dark" : "light",
    target: [75, 80, 85].includes(Number(saved.target)) ? Number(saved.target) : defaultPreferences.target,
    reduceEffects: saved.reduceEffects === true,
    demoMode: saved.demoMode === true,
    subjectColors: saved.subjectColors && typeof saved.subjectColors === "object" ? saved.subjectColors : {}
  };
}

export async function savePreferences(preferences) {
  const value = {
    theme: preferences.theme === "dark" ? "dark" : "light",
    target: [75, 80, 85].includes(Number(preferences.target)) ? Number(preferences.target) : defaultPreferences.target,
    reduceEffects: preferences.reduceEffects === true,
    demoMode: preferences.demoMode === true,
    subjectColors: preferences.subjectColors && typeof preferences.subjectColors === "object"
      ? preferences.subjectColors
      : {}
  };
  await writeKey(KEYS.preferences, value);
  return value;
}

export async function loadTimetable(fallback) {
  const saved = await readKey(KEYS.timetable);
  if (!Array.isArray(saved) || saved.length !== fallback.length) return fallback;
  return saved;
}

export async function saveTimetable(timetable) {
  if (!Array.isArray(timetable)) throw new TypeError("Timetable must be an array.");
  await writeKey(KEYS.timetable, timetable);
}

export async function loadPeriodHistory() {
  const saved = await readKey(KEYS.periodHistory);
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

export async function savePeriodHistory(history) {
  if (!history || typeof history !== "object" || Array.isArray(history)) {
    throw new TypeError("Period history must be an object.");
  }
  await writeKey(KEYS.periodHistory, history);
}

export async function loadCapturedResponses() {
  if (!hasChromeStorage()) return [];
  const stored = await chrome.storage.local.get(null);
  return Object.entries(stored)
    .filter(([key, record]) => key.startsWith(CAPTURE_STORAGE_PREFIX)
      && record
      && typeof record.path === "string"
      && record.path.startsWith("/api/college/")
      && record.data !== undefined
      && typeof record.capturedAt === "string")
    .map(([, record]) => record)
    .sort((left, right) => right.capturedAt.localeCompare(left.capturedAt));
}

export async function clearCapturedResponses() {
  if (!hasChromeStorage()) throw new Error("Captured portal data is available only in the Chrome extension.");
  const stored = await chrome.storage.local.get(null);
  const keys = Object.keys(stored).filter((key) => key.startsWith(CAPTURE_STORAGE_PREFIX));
  if (keys.length) await chrome.storage.local.remove(keys);
}
