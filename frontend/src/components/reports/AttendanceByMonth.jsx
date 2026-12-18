import Card from "../ui/Card";
import { useT } from "../../i18n";

const TA_MONTHS = ["ஜன", "பிப்", "மார்", "ஏப்", "மே", "ஜூன்", "ஜூலை", "ஆக", "செப்", "அக்", "நவ", "டிச"];

/**
 * Attendance month by month: working days, present (blue) and absent (orange) as one bar, plus the year's totals.
 * HM / class teacher student page and the student's own page (English / Tamil). Data from analytics.student_attendance.
 */
export default function AttendanceByMonth({ att, title = "Attendance by month" }) {
  const { t, lang } = useT();
  const monthLabel = (ym) => {
    const d = new Date(`${ym}-01T00:00:00`);
    return lang === "ta" ? `${TA_MONTHS[d.getMonth()]} ${d.getFullYear()}` : d.toLocaleString("en-IN", { month: "short", year: "numeric" });
  };

  return (
    <Card className="p-5">
      <h3 className="font-heading font-bold text-navy text-sm">{t(title)}</h3>
      {att.working ? (
        <div className="flex flex-wrap gap-2 mt-3 mb-4 text-xs font-semibold">
          <span className="rounded-full bg-navy/[0.06] text-navy px-3 py-1.5">{t("Working days")}: {att.working}</span>
          <span
            className="rounded-full text-[var(--viz-series-1)] px-3 py-1.5"
            style={{ background: "color-mix(in srgb, var(--viz-series-1) 12%, transparent)" }}
          >
            {t("Present")}: {att.present}
          </span>
          <span className="rounded-full bg-orange-50 text-orange-700 px-3 py-1.5">{t("Absent")}: {att.absent}</span>
          {att.percent != null && <span className="rounded-full bg-gold/15 text-gold-dark px-3 py-1.5">{att.percent}%</span>}
        </div>
      ) : (
        <p className="text-xs text-navy/50 mt-0.5 mb-2">{t("No monthly attendance recorded yet")}</p>
      )}

      {att.months.length > 0 && (
        <div className="flex flex-col gap-3">
          {att.months.map((m) => {
            const entered = m.present != null && m.working > 0;
            const presentPct = entered ? (m.present * 100) / m.working : 0;
            return (
              <div key={m.month} className="grid grid-cols-[4.5rem_1fr] sm:grid-cols-[5.5rem_1fr] gap-x-3 items-center">
                <p className="text-sm font-semibold text-navy leading-tight">{monthLabel(m.month)}</p>
                <div>
                  {/* One bar = the month's working days: blue part present, orange part absent */}
                  <div className="flex h-3 rounded-full overflow-hidden bg-navy/8" title={entered ? `${m.present}/${m.working}` : ""}>
                    {entered && <div className="bg-[var(--viz-series-1)]" style={{ width: `${presentPct}%` }} />}
                    {entered && m.absent > 0 && <div className="bg-orange-500" style={{ width: `${100 - presentPct}%` }} />}
                  </div>
                  <p className="text-[11px] mt-1 text-navy/60">
                    {entered ? (
                      <>
                        {t("Working")} {m.working} · <span className="text-[var(--viz-series-1)] font-semibold">{t("Present")} {m.present}</span> ·{" "}
                        <span className={m.absent > 0 ? "text-orange-700 font-semibold" : ""}>{t("Absent")} {m.absent}</span>
                      </>
                    ) : (
                      t("Not entered yet")
                    )}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
