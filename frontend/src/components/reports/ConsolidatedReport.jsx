import { useRef } from "react";
import Card from "../ui/Card";
import Icon from "../ui/Icon";
import Banner from "../portal/Banner";
import { useApiResource } from "../../hooks/useApiResource";
import { ContentSkeleton } from "../ui/Skeleton";
import { printElement } from "../../lib/printElement";

const th = "px-4 py-3 text-xs font-semibold text-navy/55";
const td = "px-4 py-2.5 text-navy/75";
const pctText = (v) => (v == null ? "—" : `${v}%`);

/**
 * School Result Summary (HM): one exam, every class that wrote it, on one page — for staff meetings and the office file.
 * Same pass rule as Analytics and the CEO forms: the pass mark in every subject (absent = not passed).
 */
export default function ConsolidatedReport({ term }) {
  const sheet = useRef(null);
  const { data, loading, error } = useApiResource("/reports/consolidated", {
    query: { term },
    enabled: Boolean(term),
    deps: [term],
  });

  if (error) return <Banner tone="error">{error.message}</Banner>;
  if (loading) return <ContentSkeleton rows={4} />;
  if (!data || !data.enrollment_total || data.enrollment_total.appeared === 0) {
    return <Card className="p-8 text-center text-navy/50">No marks entered for the {term} exam in any class yet.</Card>;
  }

  const total = data.enrollment_total;
  const maxBin = Math.max(...data.marks_distribution.map((b) => b.count), 1);

  return (
    <div>
      <div className="flex justify-end mb-3">
        <button
          type="button"
          onClick={() => printElement(sheet.current, { orientation: "portrait", title: `School Result Summary - ${term} ${data.academic_year}` })}
          className="flex items-center gap-1.5 text-sm font-semibold bg-gold text-navy-dark px-4 py-2 rounded-full hover:bg-gold-light"
        >
          <Icon name="Printer" size={15} />
          Print
        </button>
      </div>

      <div ref={sheet} className="flex flex-col gap-6 bg-mist">
        {/* What this page is */}
        <Card className="p-5">
          <h2 className="font-heading font-bold text-navy text-lg">
            School Result Summary · {term} exam · {data.academic_year}
          </h2>
          <p className="text-sm text-navy/60 mt-1">
            The whole school's result for this exam on one page — every class that wrote it ({data.classes.join(", ")}).
          </p>
          <p className="text-xs text-navy/50 mt-2">
            <strong className="text-navy/70">Pass</strong> = pass mark in <strong className="text-navy/70">every</strong> subject (absent in a subject = not passed) —
            the same rule as Analytics and the CEO forms. Change the exam in the box at the top of the page.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <Stat label="Students in these classes" value={total.roll} />
            <Stat label="Wrote the exam" value={total.appeared} />
            <Stat label="Passed all subjects" value={total.passed} />
            <Stat label="School pass %" value={pctText(total.pass_percent)} strong />
          </div>
        </Card>

        <Section title="1. Result by medium — boys and girls" note="How many students passed in Tamil medium and English medium classes, boys and girls separately.">
          <Card className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b border-navy/8">
                  <th className={th}>Medium</th>
                  <th className={th}>Boys / Girls</th>
                  <th className={`${th} text-center`}>Students in class</th>
                  <th className={`${th} text-center`}>Wrote the exam</th>
                  <th className={`${th} text-center`}>Passed all subjects</th>
                  <th className={`${th} text-center`}>Pass %</th>
                </tr>
              </thead>
              <tbody>
                {data.enrollment_summary.map((row) => (
                  <tr key={`${row.medium}-${row.gender}`} className="border-b border-navy/6">
                    <td className={`${td} font-medium text-navy`}>{row.medium} medium</td>
                    <td className={td}>{row.gender}</td>
                    <td className={`${td} text-center`}>{row.roll}</td>
                    <td className={`${td} text-center`}>{row.appeared}</td>
                    <td className={`${td} text-center`}>{row.passed}</td>
                    <td className={`${td} text-center font-semibold text-navy`}>{pctText(row.pass_percent)}</td>
                  </tr>
                ))}
                <tr className="bg-navy/[0.04] font-semibold text-navy">
                  <td className="px-4 py-2.5" colSpan={2}>Whole school</td>
                  <td className="px-4 py-2.5 text-center">{total.roll}</td>
                  <td className="px-4 py-2.5 text-center">{total.appeared}</td>
                  <td className="px-4 py-2.5 text-center">{total.passed}</td>
                  <td className="px-4 py-2.5 text-center">{pctText(total.pass_percent)}</td>
                </tr>
              </tbody>
            </table>
          </Card>
        </Section>

        <Section title="2. School toppers (all classes)" note="The three highest overall marks in the school in this exam. Like class ranks, only students who passed every subject are ranked.">
          {data.top_rank_holders.length === 0 ? (
            <Card className="p-5 text-sm text-navy/50">No student has passed every subject in this exam yet.</Card>
          ) : (
            <div className="grid sm:grid-cols-3 gap-4">
              {data.top_rank_holders.map((r, i) => (
                <Card key={r.student_id} className="p-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-gold text-navy-dark text-xs font-bold shrink-0">{i + 1}</span>
                    <p className="text-sm font-semibold text-navy truncate">{r.name}</p>
                  </div>
                  <p className="text-xs text-navy/50 mb-2">
                    Class {r.class_code} · {r.registration_no}
                  </p>
                  <p className="text-xl font-heading font-bold text-navy mb-2">{r.percentage}%</p>
                  <div className="flex flex-wrap gap-1.5">
                    {r.marks.map((m) => (
                      <span key={m.subject} className="text-[11px] bg-navy/6 text-navy/70 rounded-full px-2 py-0.5">
                        {m.subject}: {m.score}/{m.max}
                      </span>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Section>

        <Section title="3. Subject-wise marks" note="For each subject, across all classes that have it: how many wrote it, the highest and lowest mark, the average mark and the pass % (of those who wrote).">
          <Card className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b border-navy/8">
                  <th className={th}>Subject</th>
                  <th className={`${th} text-center`}>Students wrote</th>
                  <th className={`${th} text-center`}>Highest mark</th>
                  <th className={`${th} text-center`}>Lowest mark</th>
                  <th className={`${th} text-center`}>Average mark</th>
                  <th className={`${th} text-center`}>Pass %</th>
                </tr>
              </thead>
              <tbody>
                {data.subject_stats.map((s) => (
                  <tr key={s.subject} className="border-b border-navy/6 last:border-0">
                    <td className={`${td} font-medium text-navy`}>{s.subject}</td>
                    <td className={`${td} text-center`}>{s.students}</td>
                    <td className={`${td} text-center`}>
                      {s.max}
                      <span className="text-navy/40"> / {s.out_of}</span>
                    </td>
                    <td className={`${td} text-center`}>{s.min}</td>
                    <td className={`${td} text-center`}>{s.average}</td>
                    <td className={`${td} text-center font-semibold text-navy`}>{pctText(s.pass_percent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </Section>

        <div className="grid lg:grid-cols-2 gap-6">
          <Section title="4. Students by overall %" note="How many students scored 0–10%, 10–20% … 90–100% overall (total of all subjects).">
            <Card className="p-5">
              <div className="flex items-end gap-1.5">
                {data.marks_distribution.map((bin) => (
                  <div key={bin.range} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-[10px] font-semibold text-navy">{bin.count}</span>
                    {/* fixed-height track so the bar's % height has something to measure against */}
                    <div className="w-full h-32 flex items-end">
                      <div
                        className="w-full bg-gold rounded-t-md"
                        style={{ height: `${(bin.count / maxBin) * 100}%`, minHeight: bin.count ? "3px" : 0 }}
                      />
                    </div>
                    <span className="text-[9px] text-navy/50 whitespace-nowrap">{bin.range}%</span>
                  </div>
                ))}
              </div>
            </Card>
          </Section>

          <Section title="5. Subjects not passed" note="How many students passed every subject (0), or did not pass 1, 2, or 3 or more subjects (failed or absent).">
            <Card className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-navy/8">
                    <th className={th}>Subjects not passed</th>
                    <th className={`${th} text-center`}>Boys</th>
                    <th className={`${th} text-center`}>Girls</th>
                    <th className={`${th} text-center`}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.subjects_failed_histogram.map((row) => (
                    <tr key={row.failed_count} className="border-b border-navy/6 last:border-0">
                      <td className={`${td} font-medium text-navy`}>
                        {row.failed_count === 0 ? "0 — passed all" : row.failed_count === "3+" ? "3 or more" : row.failed_count}
                      </td>
                      <td className={`${td} text-center`}>{row.boys}</td>
                      <td className={`${td} text-center`}>{row.girls}</td>
                      <td className={`${td} text-center font-semibold text-navy`}>{row.boys + row.girls}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </Section>
        </div>

        {data.section_comparison.length > 0 && (
          <Section title="6. Sections of the same standard" note="Pass % and average mark % of each section (6A vs 6B …). 👑 = the section with the better pass %.">
            <div className="flex flex-col gap-3">
              {data.section_comparison.map((row) => (
                <Card key={row.grade} className="p-4">
                  <p className="text-xs font-semibold text-navy/55 mb-2">{row.grade}th standard</p>
                  <div className="flex flex-wrap gap-3">
                    {row.sections.map((sec) => (
                      <div
                        key={sec.class_code}
                        className={`px-3 py-2 rounded-xl ${sec.class_code === row.higher ? "bg-emerald-50 text-emerald-800" : "bg-navy/5 text-navy/75"}`}
                      >
                        <p className="flex items-center gap-1.5 font-semibold text-sm">
                          {sec.class_code}
                          {sec.class_code === row.higher && <Icon name="Crown" size={13} />}
                        </p>
                        <p className="text-xs mt-0.5">
                          Pass <strong>{pctText(sec.pass_percent)}</strong> · Average {pctText(sec.average_percent)}
                        </p>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, strong = false }) {
  return (
    <div className={`rounded-2xl px-4 py-3 ${strong ? "bg-gold/15" : "bg-navy/[0.04]"}`}>
      <p className="text-xs text-navy/55">{label}</p>
      <p className="text-2xl font-heading font-bold text-navy">{value}</p>
    </div>
  );
}

function Section({ title, note, children }) {
  return (
    <div className="[break-inside:avoid]">
      <h3 className="font-heading font-bold text-navy text-base">{title}</h3>
      <p className="text-xs text-navy/55 mt-0.5 mb-3">{note}</p>
      {children}
    </div>
  );
}
