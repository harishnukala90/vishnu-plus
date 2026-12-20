export function percentage(attended, conducted) {
  if (!Number.isFinite(attended) || !Number.isFinite(conducted) || conducted <= 0 || attended < 0 || attended > conducted) {
    return 0;
  }
  return (attended / conducted) * 100;
}

export function classesNeeded(attended, conducted, targetPercent) {
  if (!validInputs(attended, conducted, targetPercent) || targetPercent >= 100) return null;
  if (percentage(attended, conducted) >= targetPercent) return 0;
  return Math.ceil((targetPercent * conducted - 100 * attended) / (100 - targetPercent));
}

export function safeClassesToMiss(attended, conducted, targetPercent) {
  if (!validInputs(attended, conducted, targetPercent) || targetPercent <= 0) return null;
  if (percentage(attended, conducted) < targetPercent) return 0;
  const maximum = (100 * attended - targetPercent * conducted) / targetPercent;
  return Math.max(0, Math.floor(maximum + Number.EPSILON * Math.max(1, Math.abs(maximum))));
}

export function futurePercentage(attended, conducted, count, action) {
  if (!validInputs(attended, conducted, 1)
    || !Number.isSafeInteger(count)
    || count < 0
    || !["attend", "miss"].includes(action)) return null;
  const nextAttended = attended + (action === "attend" ? count : 0);
  const nextConducted = conducted + count;
  return percentage(nextAttended, nextConducted);
}

export function subjectMetrics(subject, targetPercent) {
  const attendance = percentage(subject.attended, subject.conducted);
  return {
    ...subject,
    missed: subject.conducted - subject.attended,
    attendance,
    needed: classesNeeded(subject.attended, subject.conducted, targetPercent),
    safeToMiss: safeClassesToMiss(subject.attended, subject.conducted, targetPercent),
    isLow: attendance < targetPercent
  };
}

function validInputs(attended, conducted, targetPercent) {
  return Number.isSafeInteger(attended)
    && Number.isSafeInteger(conducted)
    && Number.isFinite(targetPercent)
    && conducted > 0
    && attended >= 0
    && attended <= conducted
    && targetPercent > 0
    && targetPercent < 100;
}
