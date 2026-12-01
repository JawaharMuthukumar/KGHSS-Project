/** "YYYY-MM-DD" of a Date in the browser's (school's) local time. */
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Shift a "YYYY-MM-DD" day by n days. */
export const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};

/** The next school day (Monday–Friday) after `day`: the default due date. */
export const nextSchoolDay = (day) => {
  let next = addDays(day, 1);
  while ([0, 6].includes(new Date(`${next}T00:00:00`).getDay())) next = addDays(next, 1);
  return next;
};

/** "Mon, 01/12/2026" — weekday plus the school's day/month/year date. */
export const dayLabel = (day) => {
  const d = new Date(`${day}T00:00:00`);
  return `${d.toLocaleDateString("en-IN", { weekday: "short" })}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

export const slotKey = (s) => `${s.class_code}|${s.subject}`;
