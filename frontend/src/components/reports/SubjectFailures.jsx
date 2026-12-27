import { Link } from "react-router-dom";
import Icon from "../ui/Icon";
import Banner from "../portal/Banner";
import { ContentSkeleton } from "../ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";

/**
 * The students who failed one subject in a class, grouped by how they did in their other subjects: those who failed
 * only this one come first (a question for the subject teacher), those failing 3 or more last (a wider problem).
 */
export default function SubjectFailures({ term, classCode, subject, studentHref }) {
  const { data, loading, error } = useApiResource("/reports/subject-failures", {
    query: { term, class_code: classCode, subject },
    deps: [term, classCode, subject],
  });
  if (error) return <Banner tone="error">{error.message}</Banner>;
  if (loading || !data) return <div className="p-3"><ContentSkeleton rows={2} /></div>;

  const noOthers = (s) => s.others.length === 0;
  const groups = [
    { title: `Failed only ${subject}`, note: "Passed every other subject. Needs this teacher's attention.", list: data.students.filter((s) => s.only_this), main: true },
    { title: "2 subjects not passed", note: `${subject} and one more.`, list: data.students.filter((s) => s.not_passed === 2) },
    { title: "3 or more subjects not passed", note: "Struggling in many subjects. For the class teacher and parents too.", list: data.students.filter((s) => s.not_passed >= 3) },
    { title: "Other marks not entered", note: "No other subject has a mark for this exam yet.", list: data.students.filter(noOthers) },
  ].filter((g) => g.list.length > 0);

  return (
    <div className="px-3 pt-2 pb-4 flex flex-col gap-4">
      <p className="text-xs font-semibold text-navy/60">
        {classCode} · {subject} · {term} exam · {data.students.length} failed
      </p>
      {groups.map((g) => (
        <section key={g.title} className={`rounded-2xl p-3 ${g.main ? "bg-gold/10" : "bg-navy/[0.03]"}`}>
          <h4 className="text-sm font-semibold text-navy">
            {g.title} ({g.list.length})
          </h4>
          <p className="text-xs text-navy/55 mb-2">{g.note}</p>
          <ul className="grid lg:grid-cols-2 gap-2">
            {g.list.map((s) => (
              <li key={s.student_id}>
                <StudentCard student={s} subject={subject} href={studentHref(s.student_id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function StudentCard({ student: s, subject, href }) {
  const change = s.previous ? s.percent - s.previous.percent : 0;
  return (
    <Link to={href} className="group/card block h-full rounded-xl border border-navy/8 bg-white p-3 hover:border-gold">
      <span className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold text-navy group-hover/card:underline underline-offset-2 min-w-0 break-words">{s.name}</span>
        <Icon name="ChevronRight" size={15} className="text-navy/30 shrink-0 mt-0.5" />
      </span>
      <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-navy/60 mt-1">
        <span>
          {subject} <strong className="text-sm text-red-600">{s.score}</strong>/{s.max}
        </span>
        {s.others_average != null && (
          <span>
            Other subjects <strong className="text-sm text-navy">{s.others_average}%</strong>
          </span>
        )}
        <span>
          {s.previous ? (
            <>
              {s.previous.term}: {s.previous.score}/{s.previous.max}
              {change !== 0 && <strong className={change > 0 ? "text-emerald-700" : "text-red-600"}> {change > 0 ? "↑ improved" : "↓ dropped"}</strong>}
            </>
          ) : (
            "No earlier exam mark"
          )}
        </span>
      </span>
      {s.others.length > 0 && (
        <span className="flex flex-wrap gap-1.5 mt-2">
          {s.others.map((m) => (
            <span key={m.subject} className={`text-[11px] rounded-full px-2 py-0.5 ${m.passed ? "bg-navy/6 text-navy/70" : "bg-red-50 text-red-700"}`}>
              {m.subject}: {m.absent ? "Absent" : `${m.score}/${m.max}`}
            </span>
          ))}
        </span>
      )}
    </Link>
  );
}
