const pad = (n) => String(n).padStart(2, "0");

/** The school's date format everywhere: day/month/year, e.g. 01/12/2026. `options` gives a custom locale format instead. */
export function formatDate(isoDate, options) {
  if (!isoDate) return "";
  // A plain "YYYY-MM-DD" is a calendar day: read it as local time so it never shifts a day
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  if (options) return date.toLocaleDateString("en-IN", options);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatDateParts(isoDate) {
  if (!isoDate) return { day: "--", month: "---" };
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return { day: "--", month: "---" };
  return {
    day: date.toLocaleDateString("en-IN", { day: "2-digit" }),
    month: date.toLocaleDateString("en-IN", { month: "short" }),
  };
}
