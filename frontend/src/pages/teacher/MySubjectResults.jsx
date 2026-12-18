import { useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Banner from "../../components/portal/Banner";
import StatCard from "../../components/portal/StatCard";
import TeacherSubjectResults from "../../components/reports/TeacherSubjectResults";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";

/**
 * Teacher: how the classes did in the subjects they teach (every class, not only their own class) — pass %, average
 * mark, the students to help, and exam to exam. The same results the HM sees on the teacher's page; view only.
 */
export default function MySubjectResults() {
  const [term, setTerm] = useState("");
  const { data, loading, error } = useApiResource("/reports/my-subject-results", { query: term ? { term } : undefined, deps: [term] });

  const header = (
    <PortalPageHeader
      title="My Subject Results"
      description="How each class did in the subjects you teach — find the classes and students who need help, and see if results improve exam by exam."
    />
  );
  if (error) return <div>{header}<Banner tone="error">{error.message}</Banner></div>;
  if (loading && !data) return <div>{header}<ContentSkeleton rows={6} /></div>;
  if (!data) return null;

  const withMarks = data.slots.filter((s) => s.written != null);
  const written = withMarks.reduce((n, s) => n + s.written, 0);
  const passed = withMarks.reduce((n, s) => n + s.passed, 0);
  const notPassed = withMarks.reduce((n, s) => n + (s.failed || 0) + (s.absent || 0), 0);
  const average = written ? Math.round(withMarks.reduce((n, s) => n + (s.average_percent || 0) * s.written, 0) / written * 10) / 10 : null;

  return (
    <div>
      {header}
      {data.slots.length === 0 ? (
        <Banner tone="info">You are not set as a subject teacher for any class yet. Ask the HM to assign your subjects.</Banner>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Classes · subjects" value={data.slots.length} icon="School" tone="navy" />
            <StatCard label="Pass % (your subjects)" value={written ? `${Math.round((passed * 1000) / written) / 10}%` : null} icon="TrendingUp" tone="teal" />
            <StatCard label="Average mark %" value={average != null ? `${average}%` : null} icon="BarChart3" tone="gold" />
            <StatCard label="Students failed / absent" value={withMarks.length ? notPassed : null} icon="CircleAlert" tone={notPassed ? "danger" : "success"} />
          </div>
          <TeacherSubjectResults data={data} term={term} setTerm={setTerm} you />
        </div>
      )}
    </div>
  );
}
