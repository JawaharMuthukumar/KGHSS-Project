import { useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import Banner from "../../components/portal/Banner";
import EmptyState from "../../components/portal/EmptyState";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { dayLabel } from "../../constants/homework";
import HomeworkFiles from "../../components/homework/HomeworkFiles";
import { translateMessage, useT } from "../../i18n";

/** Student: today's homework first, then the previous two weeks' homework day by day (latest day first). */
export default function MyHomework() {
  const { t } = useT();
  const { data, loading, error } = useApiResource("/homework/mine", { live: "homework" });
  const [subject, setSubject] = useState("all");

  if (loading) return <ContentSkeleton rows={5} />;
  const header = <PortalPageHeader title={t("My Homework")} description={t("Homework your subject teachers have given your class.")} />;
  if (error) return <div>{header}<Banner tone="error">{translateMessage(error.message)}</Banner></div>;

  const items = data.items || [];
  const subjects = [...new Set(items.map((h) => h.subject))].sort();
  const shown = items.filter((h) => subject === "all" || h.subject === subject);
  // Today = only homework given today; Previous = everything older, one group per day, latest day first
  const todays = shown.filter((h) => h.given_on === data.today);
  const byDay = {};
  shown
    .filter((h) => h.given_on !== data.today)
    .forEach((h) => {
      (byDay[h.given_on] = byDay[h.given_on] || []).push(h);
    });
  const previousDays = Object.keys(byDay).sort((a, b) => b.localeCompare(a));

  if (!items.length) {
    return (
      <div>
        {header}
        <EmptyState
          icon="ClipboardList"
          title={t("No homework")}
          description={t("No homework in the last two weeks. New homework from your teachers will appear here.")}
        />
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="flex flex-wrap gap-2 mb-4">
        {["all", ...subjects].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSubject(s)}
            className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
              subject === s ? "bg-navy text-white border-navy" : "bg-white text-navy border-navy/15 hover:border-gold"
            }`}
          >
            {s === "all" ? t("All subjects") : t(s)}
          </button>
        ))}
      </div>

      <Section title={`${t("Today")} · ${dayLabel(data.today)}`} items={todays} today={data.today} empty={t("No homework given today yet.")} />

      <h2 className="font-heading font-bold text-navy text-base mt-6 mb-3">{t("Previous homework")}</h2>
      {previousDays.length === 0 && <Card className="p-5 text-sm text-navy/50">{t("No previous homework in the last two weeks.")}</Card>}
      {previousDays.map((day) => (
        <Section key={day} title={dayLabel(day)} items={byDay[day]} today={data.today} />
      ))}
    </div>
  );
}

function Section({ title, items, today, empty }) {
  const { t } = useT();
  return (
    <Card className="p-5 mb-4">
      <h2 className="font-heading font-bold text-navy text-sm mb-3">
        {title} <span className="text-navy/40 font-normal">({items.length})</span>
      </h2>
      {items.length === 0 && <p className="text-sm text-navy/50">{empty}</p>}
      <div className="flex flex-col">
        {items.map((h) => (
          <div key={h.id} className="py-3 border-b border-navy/6 last:border-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm font-semibold text-navy">{t(h.subject)}</span>
              <span className="text-xs text-navy/50">{h.teacher_name}</span>
              {h.given_on === today && <Badge tone="success">{t("New")}</Badge>}
              <span className="ml-auto">
                {h.due_on === today ? (
                  <Badge tone="danger">{t("Submit today")}</Badge>
                ) : (
                  <Badge tone={h.due_on > today ? "gold" : "navy"}>{t("Submit by {date}", { date: dayLabel(h.due_on) })}</Badge>
                )}
              </span>
            </div>
            <p className="text-sm text-navy/75 mt-1 whitespace-pre-line">{h.details}</p>
            <HomeworkFiles files={h.files} />
            <p className="text-xs text-navy/40 mt-1">{t("Given {date}", { date: dayLabel(h.given_on) })}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
