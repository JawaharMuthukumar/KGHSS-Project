import Card from "../ui/Card";
import Icon from "../ui/Icon";
import { HBars, LineChart } from "../charts/Charts";
import { useT } from "../../i18n";
import { overallMessageTa, subjectTipTa, topperMessageTa } from "../../i18n/progressTa";

const meVsClass = (meLabel, t) => [
  { key: "me", label: meLabel, color: "var(--viz-series-1)" },
  { key: "cls", label: t("Class average %"), color: "var(--viz-series-2)" },
];
const beforeAfter = (t) => [
  { key: "before", label: t("Previous exam"), color: "var(--viz-series-2)" },
  { key: "after", label: t("Latest exam"), color: "var(--viz-series-1)" },
];

function Change({ value, size = "text-xs" }) {
  if (value == null) return null;
  const up = value > 0;
  const flat = value === 0;
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${size} ${flat ? "text-navy/50" : up ? "text-emerald-700" : "text-red-600"}`}>
      {!flat && <Icon name={up ? "TrendingUp" : "TrendingDown"} size={14} />}
      {up ? "+" : ""}
      {value}%
    </span>
  );
}

function Panel({ title, subtitle, children }) {
  return (
    <Card className="p-5">
      <h3 className="font-heading font-bold text-navy text-sm">{title}</h3>
      {subtitle && <p className="text-xs text-navy/50 mt-0.5">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

const num = (v) => (v == null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 1 }));

/**
 * Motivation: the student's total and subject marks beside the class's best in the latest exam (marks only — the
 * toppers are never named), with the subjects where closing the gap helps most.
 */
function TopperGap({ t: top }) {
  const { t, lang } = useT();
  const pct = top.top_total ? Math.min(100, Math.round((top.my_total * 100) / top.top_total)) : 0;
  return (
    <Card className="p-5 mb-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-heading font-bold text-navy text-sm flex items-center gap-1.5">
          <Icon name="Trophy" size={16} className="text-gold-dark" /> {top.is_first ? t("You have the class first mark!") : t("Reach the class first mark")}
        </h3>
        <span className="text-xs text-navy/50">{t(top.term)} · {t("total marks")}</span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-2xl bg-navy/[0.04] px-3 py-3">
          <p className="text-xs text-navy/50">{t("Your total")}</p>
          <p className="text-2xl font-heading font-bold text-navy tabular-nums">{num(top.my_total)}</p>
        </div>
        <div className="rounded-2xl bg-gold/10 px-3 py-3">
          <p className="text-xs text-navy/50">{t("Class first mark")}</p>
          <p className="text-2xl font-heading font-bold text-gold-dark tabular-nums">{num(top.top_total)}</p>
        </div>
        <div className={`rounded-2xl px-3 py-3 ${top.is_first ? "bg-emerald-50" : "bg-red-50"}`}>
          <p className="text-xs text-navy/50">{top.is_first ? t("You are") : t("Marks to reach it")}</p>
          <p className={`text-2xl font-heading font-bold tabular-nums ${top.is_first ? "text-emerald-700" : "text-red-600"}`}>{top.is_first ? t("1st") : num(top.gap)}</p>
        </div>
      </div>
      <div className="mt-3 h-2.5 rounded-full bg-navy/8 overflow-hidden" title={t("{pct}% of the class first mark", { pct })}>
        <div className="h-full rounded-full bg-[var(--viz-series-1)]" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-navy/50 mt-1">{t("You have {pct}% of the class first mark (out of {max}).", { pct, max: num(top.max_total) })}</p>

      <div className="mt-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-navy/45 mb-2">{t("Subject wise — your mark vs the top mark in your class")}</p>
        <div className="flex flex-col gap-2.5">
          {top.subjects.map((s) => {
            const focus = top.focus.includes(s.subject);
            const mine = s.score == null ? 0 : Math.round((s.score * 100) / s.max);
            const best = Math.round((s.top * 100) / s.max);
            return (
              <div key={s.subject} className={`rounded-xl px-3 py-2 ${focus ? "bg-red-50/60 border border-red-100" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold text-navy min-w-[6.5rem]">{t(s.subject)}</span>
                  <span className="tabular-nums text-navy">
                    {s.score == null ? t("Absent") : num(s.score)} <span className="text-navy/45">/ {t("top")} {num(s.top)}</span>
                  </span>
                  <span className="ml-auto text-xs font-semibold">
                    {s.is_top ? (
                      <span className="text-emerald-700">{t("Top mark ★")}</span>
                    ) : (
                      <span className={focus ? "text-red-600" : "text-navy/60"}>
                        {t("{n} behind", { n: num(s.gap) })}
                        {focus ? ` · ${t("focus")}` : ""}
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative mt-1.5 h-2 rounded-full bg-navy/8">
                  <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--viz-series-1)]" style={{ width: `${mine}%` }} />
                  <div className="absolute -top-0.5 h-3 w-0.5 bg-gold-dark" style={{ left: `calc(${best}% - 1px)` }} title={t("Top mark {n}", { n: num(s.top) })} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-navy/45 mt-2">{t("The gold line is the top mark in your class for that subject.")}</p>
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-2xl bg-gold/10 px-4 py-3 text-sm text-navy">
        <Icon name="Lightbulb" size={18} className="text-gold-dark shrink-0 mt-0.5" />
        {lang === "ta" ? topperMessageTa(top) : top.message}
      </p>
    </Card>
  );
}

/**
 * One student's progress (data from /reports/my-progress or /reports/student/{id}): overall result with change,
 * class rank and target, exam-to-exam line, subject improvement, mid-term / main-exam comparisons and tips.
 * Students may read it in Tamil (the server's English messages are rebuilt in i18n/progressTa.js); staff always see English.
 */
export default function StudentProgressView({ data, meLabel = "My %" }) {
  const { t, lang } = useT();
  const ME_VS_CLASS = meVsClass(meLabel, t);
  const o = data.overall;
  const mids = data.exams.filter((e) => e.group === "mid" && e.percent != null);
  const mains = data.exams.filter((e) => e.group === "main" && e.percent != null);
  const compareRows = (list) => list.map((e) => ({ label: t(e.term), values: { me: e.percent, cls: e.class_average } }));
  const tips = [...data.subjects].sort((a, b) => a.latest - b.latest); // weakest first

  return (
    <>
      {o && (
        <Card className="p-5 mb-5">
          <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
            <div>
              <p className="text-xs text-navy/50">{t(o.latest_term)}</p>
              <p className="flex items-baseline gap-3">
                <span className="text-4xl font-heading font-bold text-navy">{o.latest}%</span>
                <Change value={o.change} size="text-sm" />
              </p>
              <p className="text-xs text-navy/50 mt-1">
                {o.previous_term ? t("{pct}% in {exam}", { pct: o.previous, exam: t(o.previous_term) }) : t("First exam this year")}
                {o.class_average != null && ` · ${t("class average {pct}%", { pct: o.class_average })}`}
                {o.rank && ` · ${t("rank {rank} of {total}", { rank: o.rank, total: o.ranked_of })}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {o.strongest && (
                <span className="rounded-full bg-emerald-50 text-emerald-700 px-3 py-1.5 font-semibold">
                  {t("Strongest")}: {t(o.strongest.subject)} {o.strongest.percent}%
                </span>
              )}
              {o.weakest && (
                <span className="rounded-full bg-red-50 text-red-700 px-3 py-1.5 font-semibold">
                  {t("Needs work")}: {t(o.weakest.subject)} {o.weakest.percent}%
                </span>
              )}
              <span className="rounded-full bg-gold/15 text-gold-dark px-3 py-1.5 font-semibold inline-flex items-center gap-1">
                <Icon name="Target" size={13} /> {t("Next exam target")}: {o.target}%
              </span>
            </div>
          </div>
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-navy/[0.04] px-4 py-3 text-sm text-navy">
            <Icon name="Lightbulb" size={18} className="text-gold-dark shrink-0 mt-0.5" />
            {lang === "ta" ? overallMessageTa(o) : o.message}
          </p>
        </Card>
      )}

      {o?.topper && <TopperGap t={o.topper} />}

      <div className="grid lg:grid-cols-2 gap-5 mb-5">
        <Panel title={t("Exam to exam")} subtitle={t("Your overall % and the class average across this year's exams")}>
          <LineChart series={ME_VS_CLASS} points={data.exams.map((e) => ({ label: t(e.term), values: { me: e.percent, cls: e.class_average } }))} />
        </Panel>
        <Panel title={t("Subject improvement")} subtitle={t("Each subject: the exam before vs your latest exam")}>
          <HBars
            series={beforeAfter(t)}
            labelWidth="7rem"
            rows={data.subjects.map((x) => ({
              label: t(x.subject),
              sublabel: x.change != null ? `${x.change > 0 ? "+" : ""}${x.change}%` : t("one exam so far"),
              values: { before: x.previous, after: x.latest },
              extra: [
                ...(x.previous_term ? [{ label: t("Previous"), value: t(x.previous_term) }] : []),
                { label: t("Latest"), value: t(x.latest_term) },
              ],
            }))}
          />
        </Panel>
      </div>

      {(mids.length > 0 || mains.length > 0) && (
        <div className="grid lg:grid-cols-2 gap-5 mb-5">
          {mids.length > 0 && (
            <Panel title={t("Mid-term exams compared")} subtitle={mids.map((e) => t(e.term)).join(" · ")}>
              <HBars series={ME_VS_CLASS} labelWidth="7rem" rows={compareRows(mids)} />
            </Panel>
          )}
          {mains.length > 0 && (
            <Panel title={t("Main exams compared")} subtitle={mains.map((e) => t(e.term)).join(" · ")}>
              <HBars series={ME_VS_CLASS} labelWidth="7rem" rows={compareRows(mains)} />
            </Panel>
          )}
        </div>
      )}

      <Panel title={t("Tips for the next exam")} subtitle={t("Weakest subject first — put a little extra time where it counts most")}>
        <div className="grid md:grid-cols-2 gap-3">
          {tips.map((x) => (
            <div key={x.subject} className={`rounded-2xl border px-4 py-3 ${x.passed === false || (x.passed == null && x.latest < 35) ? "border-red-200 bg-red-50/50" : "border-navy/10"}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-navy">{t(x.subject)}</span>
                <span className="text-sm font-semibold text-navy tabular-nums">{x.latest}%</span>
                <Change value={x.change} />
                <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-gold-dark">
                  <Icon name="Target" size={13} /> {t("Target")} {x.target}%
                </span>
              </div>
              <p className="text-xs text-navy/65 mt-1.5 leading-relaxed">{lang === "ta" ? subjectTipTa(x) : x.tip}</p>
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}
