import { useEffect, useMemo, useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import DownloadButton from "../../components/ui/DownloadButton";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import { inputClass } from "../../components/portal/FormField";
import { useApiResource } from "../../hooks/useApiResource";
import { api } from "../../lib/apiClient";

export default function SubjectTeacherAssignment() {
  const { data: classes, loading: loadingClasses } = useApiResource("/classes");
  const { data: teachers } = useApiResource("/teachers");
  // Non-exam subjects/periods (PET, Physical Education, Library, …) can have a teacher per class too.
  const { data: schoolSubjects } = useApiResource("/subjects");
  const [classCode, setClassCode] = useState("");
  const [subjects, setSubjects] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [savedSubject, setSavedSubject] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!classCode) return;
    setError("");
    Promise.all([api.get(`/classes/${classCode}/subjects`), api.get(`/classes/${classCode}/subject-teachers`)])
      .then(([subjectRes, assignRes]) => {
        setSubjects(subjectRes.subjects);
        setAssignments(assignRes);
      })
      .catch((err) => setError(err.message));
  }, [classCode]);

  const selectedClass = (classes || []).find((c) => c.code === classCode);
  const teacherFor = (subject) => assignments?.find((a) => a.subject === subject)?.teacher_id || "";

  const sortedTeachers = useMemo(
    () => [...(teachers || [])].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [teachers]
  );

  // Any teacher can take any subject; their main subject is only shown as a hint.
  // Other periods also keep any older assignment whose subject is no longer in the list.
  const otherSubjects = useMemo(() => {
    const exam = new Set((subjects || []).map((s) => s.toLowerCase()));
    const names = [...(schoolSubjects?.other_subjects || []).map((o) => o.name), ...(assignments || []).map((a) => a.subject)];
    return [...new Set(names)].filter((s) => !exam.has(s.toLowerCase()));
  }, [subjects, schoolSubjects, assignments]);

  const renderRow = (subject) => (
    <tr key={subject} className="border-b border-navy/6 last:border-0">
      <td className="tc-primary px-4 py-3 font-medium text-navy">{subject}</td>
      <td className="tc-full px-4 py-3">
        <select
          value={teacherFor(subject)}
          onChange={(e) => handleAssign(subject, e.target.value)}
          aria-label={`Teacher for ${subject}`}
          className={inputClass + " md:max-w-xs"}
        >
          <option value="">— Unassigned —</option>
          {sortedTeachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.full_name}
              {t.subject ? ` · ${t.subject}` : ""}
            </option>
          ))}
        </select>
      </td>
      <td className="tc-aside px-4 py-3 text-emerald-600">{savedSubject === subject && <Icon name="Check" size={16} />}</td>
    </tr>
  );

  const handleAssign = async (subject, teacherId) => {
    setSavedSubject(null);
    setError("");
    // Show the new choice immediately; the save runs in the background and is rolled back on failure.
    const previous = assignments;
    const others = (assignments || []).filter((a) => a.subject !== subject);
    setAssignments(teacherId ? [...others, { subject, teacher_id: Number(teacherId) }] : others);
    try {
      if (!teacherId) {
        await api.delete(`/classes/${classCode}/subject-teachers/${encodeURIComponent(subject)}`);
      } else {
        await api.put(`/classes/${classCode}/subject-teachers`, { teacher_id: Number(teacherId), subject });
      }
      setSavedSubject(subject);
      setTimeout(() => setSavedSubject((s) => (s === subject ? null : s)), 1500);
    } catch (err) {
      setAssignments(previous);
      setError(err.message);
    }
  };

  return (
    <div>
      <PortalPageHeader
        title="Subject Teachers"
        description="Assign a teacher for each subject and period in a class. Any teacher can take any subject — e.g. a Maths teacher can also take Tamil in another class."
        actions={<DownloadButton path="/exports/subject-teachers.xlsx" filename="subject_teachers.xlsx" label="Download all (Excel)" />}
      />

      <Card className="p-5 mb-5">
        <label className="block text-xs font-semibold text-navy/70 mb-1.5" htmlFor="class-select">
          Choose a class
        </label>
        <select
          id="class-select"
          value={classCode}
          onChange={(e) => setClassCode(e.target.value)}
          className={inputClass + " md:max-w-xs"}
          disabled={loadingClasses}
        >
          <option value="">Select a class…</option>
          {(classes || []).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
            </option>
          ))}
        </select>
      </Card>

      {error && <Banner tone="error" className="mb-4">{error}</Banner>}

      {selectedClass && (
        <Card className="p-5 mb-5 flex items-center gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-navy/8 text-navy shrink-0">
            <Icon name="UserCog" size={18} />
          </span>
          <div>
            <p className="text-xs text-navy/50">Class Teacher</p>
            <p className="text-sm font-semibold text-navy">
              {selectedClass.class_teacher_name || "Not assigned yet"}
            </p>
          </div>
        </Card>
      )}

      {classCode && subjects && (
        <Card className="p-0 overflow-hidden">
          <table className="table-cards w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Teacher</th>
                <th className="px-4 py-3 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {subjects.map(renderRow)}
              {otherSubjects.length > 0 && (
                <tr className="border-b border-navy/8">
                  <td colSpan={3} className="px-4 pt-5 pb-2 text-xs font-semibold uppercase tracking-wide text-navy/45">
                    Other subjects &amp; periods
                  </td>
                </tr>
              )}
              {otherSubjects.map(renderRow)}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
