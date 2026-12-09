import { activeLanguage } from "../i18n";

const pad = (n) => String(n).padStart(2, "0");
// Student pages in Tamil: only the weekday word changes; the day/month/year numbers stay the same.
const TA_WEEKDAYS = ["ஞாயிறு", "திங்கள்", "செவ்வாய்", "புதன்", "வியாழன்", "வெள்ளி", "சனி"];

/** The school's date format everywhere: day/month/year, e.g. 01/12/2026. `options` gives a custom locale format instead. */
export function formatDate(isoDate, options) {
  if (!isoDate) return "";
  // A plain "YYYY-MM-DD" is a calendar day: read it as local time so it never shifts a day
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  if (options) return date.toLocaleDateString("en-IN", options);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/**
 * Weekday + day/month/year, e.g. "Fri, 04/12/2026" (what students see). A plain "YYYY-MM-DD" is a calendar day;
 * a server timestamp without a zone is UTC, so it is shown on its India day.
 */
export function formatDay(iso) {
  if (!iso) return "";
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const date = new Date(plain ? `${iso}T00:00:00` : /Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return iso;
  const weekday = activeLanguage() === "ta" ? TA_WEEKDAYS[date.getDay()] : date.toLocaleDateString("en-IN", { weekday: "short" });
  return `${weekday}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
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
