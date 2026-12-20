import { subjects, getTotals } from "../data/sample-data.js";
import { percentage } from "./calculations.js";
import { subjectColor } from "./subject-colors.js";

const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

export function drawOverviewChart(model = null) {
  const chart = document.querySelector("#overview-chart");
  if (!chart) return;
  const totals = model
    ? { attended: model.overall.attended, conducted: model.overall.held }
    : getTotals();
  const rawPercent = model
    ? Number(model.overall.percent)
    : totals.conducted ? totals.attended / totals.conducted * 100 : 0;
  const percent = Number.isFinite(rawPercent) ? Math.min(100, Math.max(0, rawPercent)) : 0;
  const missed = Math.max(0, totals.conducted - totals.attended);
  chart.style.setProperty("--attendance-ratio", `${percent}%`);
  chart.setAttribute("aria-label", `Attendance: ${percent.toFixed(1)}% present, ${missed} classes absent`);
}

export function drawSubjectsChart(target, model = null) {
  const chart = document.querySelector("#subjects-chart");
  if (!chart) return;
  const chartSubjects = model ? model.subjects : subjects;
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", "Subject attendance percentages compared with the selected target");
  chart.innerHTML = chartSubjects.map((subject) => {
    const value = model
      ? Number(subject.percent) || 0
      : Number(percentage(subject.attended, subject.conducted).toFixed(1));
    const color = subjectColor(subject.name || subject.code, model?.subjectColors || null);
    return `<div class="subject-chart-row" aria-label="${escapeHTML(subject.name || subject.code)}: ${value.toFixed(1)}%, target ${target}%">
      <span class="subject-chart-name">${escapeHTML(subject.code)}</span>
      <span class="subject-chart-track" style="--bar-color:${color}">
        <span class="subject-chart-bar" style="--bar-value:${Math.min(100, Math.max(0, value))}%"></span>
        <i class="subject-chart-target" style="left:${Math.min(100, Math.max(0, Number(target) || 0))}%"></i>
      </span>
      <strong class="subject-chart-value">${value.toFixed(1)}%</strong>
    </div>`;
  }).join("");
}
