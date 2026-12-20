export const student = {
  name: "Example Student",
  initials: "ES",
  programme: "B.Tech · Computer Science",
  semester: "Semester 4",
  section: "Section A",
  workingDays: 55,
  presentDays: 43,
  absentDays: 12
};

export const subjects = [
  { id: "math", name: "Discrete Mathematics", code: "CS401", faculty: "Demo Faculty", attended: 42, conducted: 50, color: "#7769ed", short: "DM" },
  { id: "data", name: "Data Structures", code: "CS402", faculty: "Demo Faculty", attended: 36, conducted: 48, color: "#36b99a", short: "DS" },
  { id: "physics", name: "Applied Physics", code: "PH401", faculty: "Demo Faculty", attended: 31, conducted: 45, color: "#f0a64a", short: "AP" },
  { id: "programming", name: "Object Oriented Programming", code: "CS403", faculty: "Demo Faculty", attended: 44, conducted: 50, color: "#558add", short: "OOP" },
  { id: "networks", name: "Computer Networks", code: "CS404", faculty: "Demo Faculty", attended: 38, conducted: 46, color: "#df7797", short: "CN" },
  { id: "communication", name: "Technical Communication", code: "HU401", faculty: "Demo Faculty", attended: 28, conducted: 40, color: "#8c9aaa", short: "TC" }
];

export const days = [
  { name: "Monday", short: "Mon", date: "12" },
  { name: "Tuesday", short: "Tue", date: "13" },
  { name: "Wednesday", short: "Wed", date: "14" },
  { name: "Thursday", short: "Thu", date: "15" },
  { name: "Friday", short: "Fri", date: "16" },
  { name: "Saturday", short: "Sat", date: "17" }
];

export const periodTimes = [
  { start: "08:30", end: "09:20", label: "8:30 – 9:20" },
  { start: "09:20", end: "10:10", label: "9:20 – 10:10" },
  { start: "10:10", end: "11:00", label: "10:10 – 11:00" },
  { start: "11:20", end: "12:10", label: "11:20 – 12:10" },
  { start: "12:10", end: "13:00", label: "12:10 – 1:00" },
  { start: "13:00", end: "13:50", label: "1:00 – 1:50" }
];

const subjectAt = (id) => subjects.find((subject) => subject.id === id);

const timetableIds = [
  ["math", "data", "physics", "programming", "networks", "communication"],
  ["data", "programming", "math", "networks", "physics", "communication"],
  ["physics", "math", "programming", "data", "communication", "networks"],
  ["programming", "networks", "data", "math", "physics", "communication"],
  ["networks", "physics", "communication", "programming", "data", "math"],
  ["math", "data", "programming", "physics", "networks", "communication"]
];

export const defaultTimetable = days.map((day, dayIndex) => ({
  day: day.name,
  periods: timetableIds[dayIndex].map((subjectId, periodIndex) => {
    const subject = subjectAt(subjectId);
    return {
      subjectId,
      subject: subject.name,
      code: subject.code,
      faculty: subject.faculty,
      time: periodTimes[periodIndex].label,
      start: periodTimes[periodIndex].start,
      end: periodTimes[periodIndex].end
    };
  })
}));

export const periodStatuses = [
  ["present", "absent", "present", "present", "present", "not-marked"],
  ["present", "present", "not-marked", "present", "absent", "present"],
  ["absent", "present", "present", "not-marked", "present", "present"],
  ["present", "not-marked", "present", "present", "present", "absent"],
  ["present", "present", "absent", "present", "not-marked", "present"],
  ["present", "not-marked", "present", "not-marked", "present", "not-marked"]
];

export const breakPeriod = { time: "11:00 – 11:20", label: "BREAK", type: "break" };

export function getTotals() {
  return subjects.reduce((totals, subject) => {
    totals.attended += subject.attended;
    totals.conducted += subject.conducted;
    return totals;
  }, { attended: 0, conducted: 0 });
}
