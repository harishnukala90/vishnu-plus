const PALETTE = [
  "#2563EB", "#00875A", "#C05621", "#7C3AED", "#C0265A",
  "#0E7490", "#8A4F00", "#475569", "#B42318", "#526A13"
];

function colorKey(code) {
  return String(code || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]/g, "");
}

export function subjectColor(code, overrides = null) {
  const key = colorKey(code);
  if (overrides && typeof overrides === "object") {
    const override = overrides[key] || overrides[String(code || "").trim()];
    if (typeof override === "string" && /^#[0-9a-f]{6}$/i.test(override)) return override;
  }
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return PALETTE[(hash >>> 0) % PALETTE.length];
}

export function subjectColorPalette() {
  return [...PALETTE];
}
