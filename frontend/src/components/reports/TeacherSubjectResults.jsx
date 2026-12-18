import { useState } from "react";
import Card from "../ui/Card";
import { HBars } from "../charts/Charts";
import { inputClass } from "../portal/FormField";

const PASS_AVG = [
  { key: "pass", label: "Pass %", color: "var(--viz-series-1)" },
  { key: "avg", label: "Average", color: "var(--viz-series-2)", unit: "" },
];

/**
 * A teacher's subject results (data from build_teacher_overview): each class weakest first with the students who failed,
 * then exam to exam as pass % or average mark %. HM's teacher page (`you` false) and the teacher's own page (`you` true).
 */
export default function TeacherSubjectResults({ data, term, setTerm, you = false }) {
  const withMarks = data.slots.filter((s) => s.written != null);
  const weakestFirst = [...withMarks].sort((a, b) => (a.pass_percent ?? 101) - (b.pass_percent ?? 101));
  const subject = you ? "your subject" : "this teacher's subject";

  return (
    <>
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-3 mb-1">
          <h3 className="font-heading font-bold text-navy text-sm">{you ? "Results in your subjects" : "Results in their subjects"}</h3>
          <select value={term} onChange={(e) => setTerm(e.target.value)} className={`${inputClass} !w-auto ml-auto print:hidden`} aria-label="Exam">
            <option value="">Latest exam of each class</option>
            {data.terms.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <p className="text-xs text-navy/50 mb-4">Weakest class first — the class that needs the most attention is on top. Pass = 35% of the subject.</p>
        {weakestFirst.length ? (
          <HBars
            series={PASS_AVG}
            labelWidth="7.5rem"
            rows={weakestFirst.map((s) => ({
              label: `${s.class_code} · ${s.subject}`,
              sublabel: s.exam,
              values: { pass: s.pass_percent, avg: s.average_percent },
              extra: [{ label: "Failed", value: `${s.failed} of ${s.written}` }, ...(s.absent ? [{ label: "Absent", value: s.absent }] : [])],
            }))}
          />
        ) : (
          <p className="text-sm text-navy/45">No marks entered yet in {subject}.</p>
        )}
      </Card>

      {weakestFirst.length > 0 && (
        <div className="grid md:grid-cols-2 gap-4">
          {weakestFirst.map((s, i) => (
            <Card key={`${s.class_code}-${s.subject}`} className={`p-4 ${i === 0 && s.failed ? "border-red-200" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-heading font-bold text-navy">
                  {s.class_code} · {s.subject}
                </p>
                {i === 0 && s.failed > 0 && <span className="text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Needs most attention</span>}
                <span className="ml-auto text-xs text-navy/45">{s.exam}</span>
              </div>
              <p className="text-sm text-navy/70 mt-1">
                {s.passed} of {s.written} passed · <strong className="text-navy">{s.pass_percent ?? "—"}%</strong> · average {s.average_percent ?? "—"}%
                {s.absent ? ` · ${s.absent} absent` : ""}
              </p>
              {s.failing.length > 0 ? (
                <>
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-600 mt-3 mb-1.5">Give extra attention ({s.failing.length})</p>
                  <div className="flex flex-wrap gap-1.5">
                    {s.failing.map((f, k) => (
                      <span key={k} className="text-xs bg-red-50 text-red-700 rounded-full px-2.5 py-1">
                        {f.name} · {f.absent ? "AB" : `${f.score}/${f.max}`}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-emerald-700 mt-3">Everyone passed.</p>
              )}
            </Card>
          ))}
        </div>
      )}

      <ExamToExam slots={data.slots} subject={subject} />
    </>
  );
}

const MEASURES = {
  pass: { label: "Pass %", key: "pass_percent", note: "how many students passed" },
  avg: { label: "Average mark %", key: "average_percent", note: "the class's average mark" },
};

/** Each class + subject across the year's exams, as pass % or average mark %, with the change from the exam before. */
function ExamToExam({ slots, subject }) {
  const [measure, setMeasure] = useState("pass");
  const exams = [...new Set(slots.flatMap((s) => s.trend.map((x) => x.term)))];
  if (!exams.length) return null;
  const m = MEASURES[measure];

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-heading font-bold text-navy text-sm">Exam to exam</h3>
        <div role="radiogroup" aria-label="Show" className="inline-flex rounded-full p-0.5 bg-navy/[0.06] border border-navy/10 print:hidden">
          {Object.entries(MEASURES).map(([key, opt]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={measure === key}
              onClick={() => setMeasure(key)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${measure === key ? "bg-gold text-navy-dark" : "text-navy/60 hover:text-navy"}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-navy/50 mt-1 mb-3">
        {m.label}: {m.note} in {subject}, exam by exam. ↑ / ↓ = change from the exam before.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
              <th className="px-3 py-2">Class · Subject</th>
              {exams.map((x) => (
                <th key={x} className="px-3 py-2 text-center whitespace-nowrap">{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => {
              const by = Object.fromEntries(s.trend.map((x) => [x.term, x[m.key]]));
              let prev = null;
              return (
                <tr key={`${s.class_code}-${s.subject}`} className="border-b border-navy/6 last:border-0">
                  <td className="px-3 py-2 font-medium text-navy whitespace-nowrap">
                    {s.class_code} · {s.subject}
                  </td>
                  {exams.map((x) => {
                    const v = by[x];
                    const diff = v != null && prev != null ? v - prev : null;
                    if (v != null) prev = v;
                    return (
                      <td key={x} className="px-3 py-2 text-center tabular-nums whitespace-nowrap">
                        {v == null ? (
                          <span className="text-navy/25">—</span>
                        ) : (
                          <>
                            <span className="font-semibold text-navy">{v}%</span>
                            {diff != null && diff !== 0 && (
                              <span className={`ml-1 text-[11px] font-semibold ${diff > 0 ? "text-emerald-700" : "text-red-600"}`}>
                                {diff > 0 ? "↑" : "↓"}
                                {Math.abs(Math.round(diff * 10) / 10)}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
