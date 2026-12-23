import { useEffect, useState } from "react";
import Card from "../ui/Card";
import Banner from "../portal/Banner";
import { inputClass } from "../portal/FormField";
import { api, ApiError } from "../../lib/apiClient";

const COMPONENT_SHORT = { sa: "SA", fa: "FA", theory: "Th", practical: "Pr", internal: "In", total: "Mark" };
const PHONE = "(max-width: 767px)";
const isPhone = () => typeof window !== "undefined" && window.matchMedia?.(PHONE).matches;
// Subjects + components for one exam; falls back to the older one-pattern-for-all-exams response.
const termSubjects = (scheme, term) => scheme?.term_subjects?.[term] || scheme?.subjects || [];
const digitsOnly = (raw, max) => raw === "" || (/^\d+$/.test(raw) && (max == null || Number(raw) <= max));

// Grid for entering one class's marks for one exam. Columns come from the class's
// mark scheme (SA/FA, Theory/Practical/Internal, …) so each grade gets its own pattern.
export default function MarksEntryPanel({ classCode, academicYear }) {
  const [scheme, setScheme] = useState(null);
  const [term, setTerm] = useState("");
  const [students, setStudents] = useState(null);
  const [marks, setMarks] = useState({}); // { [studentId]: { [subject]: { absent, components: { [key]: value } } } }
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  // Which subject's boxes to show: phones start with one subject (a full sheet is 18+ tiny boxes), computers with all.
  const [focus, setFocus] = useState(() => (isPhone() ? null : "all"));
  // The split can differ per exam (10th: mid terms are out of 100, other exams have Science Theory + Practical).
  const subjects = termSubjects(scheme, term);
  // Exam attendance for the report card: the exam period's working days (typed once) and each student's present days.
  const [workingDays, setWorkingDays] = useState("");
  const [present, setPresent] = useState({}); // { [studentId]: "days" }
  const wd = Number(workingDays) || 0;

  useEffect(() => {
    if (!term) return;
    setWorkingDays("");
    setPresent({});
    api
      .get(`/classes/${classCode}/exams/${encodeURIComponent(term)}/attendance`)
      .then((res) => {
        setWorkingDays(res.working_days ? String(res.working_days) : "");
        setPresent(Object.fromEntries(Object.entries(res.present_days || {}).map(([id, d]) => [id, d == null ? "" : String(d)])));
      })
      .catch(() => {}); // older backend: start blank
  }, [classCode, term]);

  const presentOver = (value) => value !== "" && value != null && wd > 0 && Number(value) > wd;

  useEffect(() => {
    setScheme(null);
    setStudents(null);
    setError("");
    Promise.all([api.get(`/classes/${classCode}/mark-scheme`), api.get("/students", { query: { class_code: classCode } })])
      .then(([schemeRes, studentRes]) => {
        setScheme(schemeRes);
        setStudents(studentRes);
        setTerm((t) => (schemeRes.terms.includes(t) ? t : schemeRes.terms[0]));
      })
      .catch((err) => setError(err.message));
  }, [classCode]);

  useEffect(() => {
    if (!scheme || !term) return;
    setSuccess("");
    api
      .get(`/classes/${classCode}/mark-report`, { query: { term } })
      .then((reportRes) => {
        const componentsBySubject = Object.fromEntries(termSubjects(scheme, term).map((s) => [s.subject, s.components]));
        const prefill = {};
        reportRes.students.forEach((row) => {
          prefill[row.student_id] = {};
          row.marks.forEach((m) => {
            const parts = componentsBySubject[m.subject] || [];
            let components = m.components || {};
            // Marks saved before component entry existed only have a total; keep it when there's a single component.
            if (!Object.keys(components).length && parts.length === 1 && !m.absent) components = { [parts[0].key]: m.score };
            prefill[row.student_id][m.subject] = { absent: m.absent, components };
          });
        });
        setMarks(prefill);
      })
      .catch((err) => setError(err.message));
  }, [classCode, scheme, term]);

  const activeFocus = focus || subjects[0]?.subject || "all";
  const shown = activeFocus === "all" ? subjects : subjects.filter((s) => s.subject === activeFocus);
  const allMode = activeFocus === "all";
  // One subject on a phone: drop the Grand/% columns so the mark boxes get the full width.
  const [phone] = useState(isPhone);
  const showGrand = allMode || !phone;
  const grandMax = subjects.reduce((sum, s) => sum + s.components.reduce((t, c) => t + c.max, 0), 0);

  const cellOf = (studentId, subject) => marks[studentId]?.[subject] || { absent: false, components: {} };

  const updateCell = (studentId, subject, patch) => {
    setMarks((prev) => {
      const current = prev[studentId]?.[subject] || { absent: false, components: {} };
      const next = { ...current, ...patch, components: { ...current.components, ...patch.components } };
      return { ...prev, [studentId]: { ...prev[studentId], [subject]: next } };
    });
  };

  const isOverMax = (value, max) => value !== "" && value != null && (Number(value) < 0 || Number(value) > max);

  const handleSave = async () => {
    setError("");
    setSuccess("");
    const anyPresent = Object.values(present).some((v) => v !== "" && v != null);
    if (anyPresent && !wd) {
      setError("Enter the working days for this exam before the present days.");
      return;
    }
    for (const s of students) {
      if (presentOver(present[s.id])) {
        setError(`${s.full_name}: present days can't be more than the ${wd} working days.`);
        return;
      }
      for (const { subject, components } of subjects) {
        const cell = cellOf(s.id, subject);
        if (cell.absent) continue;
        const bad = components.find((c) => isOverMax(cell.components[c.key], c.max));
        if (bad) {
          setError(`${s.full_name}: ${subject} ${bad.label} must be between 0 and ${bad.max}.`);
          return;
        }
      }
    }
    setSaving(true);
    try {
      const payload = {
        academic_year: academicYear,
        students: Object.fromEntries(
          students.map((s) => [
            String(s.id),
            Object.fromEntries(
              subjects.map(({ subject, components }) => {
                const cell = cellOf(s.id, subject);
                return [
                  subject,
                  {
                    absent: Boolean(cell.absent),
                    components: Object.fromEntries(components.map((c) => [c.key, Number(cell.components[c.key]) || 0])),
                  },
                ];
              })
            ),
          ])
        ),
        ...(wd
          ? {
              working_days: wd,
              present_days: Object.fromEntries(
                students.map((s) => [String(s.id), present[s.id] === "" || present[s.id] == null ? null : Number(present[s.id])])
              ),
            }
          : {}),
      };
      const res = await api.put(`/classes/${classCode}/marks/${encodeURIComponent(term)}`, payload);
      setSuccess(`Saved ${res.saved_marks} mark entries${wd ? " and attendance" : ""} for ${term}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {scheme && (
        <Card className="p-4 mb-5 flex flex-wrap items-center gap-4">
          <select value={term} onChange={(e) => setTerm(e.target.value)} className={inputClass + " max-w-[12rem]"}>
            {scheme.terms.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {/* The exam's working days sit right beside the exam picker: typed once, then the Present column fills per student. */}
          <label className="flex items-center gap-2 text-sm font-medium text-navy">
            Working days
            <input
              type="text"
              inputMode="numeric"
              maxLength={3}
              placeholder="0"
              aria-label={`Working days for ${term}`}
              value={workingDays}
              onChange={(e) => digitsOnly(e.target.value, 366) && setWorkingDays(e.target.value === "" ? "" : String(Number(e.target.value)))}
              className="w-16 px-2 py-2.5 rounded-xl border border-navy/15 bg-white text-center text-sm font-semibold text-navy placeholder:text-navy/30 focus:border-gold focus:ring-2 focus:ring-gold/15 outline-none"
            />
          </label>
          <p className="text-xs text-navy/50">
            Std {scheme.grade} pattern:{" "}
            {[...new Set(subjects.map((s) => s.components.map((c) => `${c.label} ${c.max}`).join(" + ")))].join(" · ")}
          </p>
        </Card>
      )}

      {error && <Banner tone="error" className="mb-4">{error}</Banner>}
      {success && <Banner tone="success" className="mb-4">{success}</Banner>}

      {scheme && students && (
        <div className="flex gap-2 mb-3 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Subject">
          {[{ subject: "all" }, ...subjects].map(({ subject }) => (
            <button
              key={subject}
              type="button"
              role="tab"
              aria-selected={activeFocus === subject}
              onClick={() => setFocus(subject)}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold border transition-colors ${
                activeFocus === subject ? "bg-navy text-white border-navy" : "bg-white text-navy/70 border-navy/15 hover:border-gold"
              }`}
            >
              {subject === "all" ? "All subjects" : subject}
            </button>
          ))}
        </div>
      )}

      {scheme && students && (
        <Card className="p-0 overflow-hidden">
          {/* All subjects: fixed columns with a minimum width, so a small screen scrolls sideways instead of squeezing.
              One subject: wide, comfortable boxes. The name column stays pinned either way. */}
          <div className="overflow-x-auto">
          <table
            className="w-full text-sm table-fixed"
            style={allMode ? { minWidth: `${9 + 4 + shown.reduce((n, s) => n + (s.components.length + 2) * 2.75, 0) + 7.5}rem` } : undefined}
          >
            <colgroup>
              <col className={allMode ? "w-36" : "w-[28%] sm:w-56"} />
              <col className={allMode ? "w-16" : "w-14 sm:w-20"} />
              {shown.flatMap(({ subject, components }) => [
                ...components.map((c) => <col key={`${subject}-c-${c.key}`} />),
                <col key={`${subject}-total`} className={allMode ? "" : "w-11 sm:w-16"} />,
                <col key={`${subject}-ab`} className={allMode ? "" : "w-12 sm:w-16"} />,
              ])}
              {showGrand && <col className="w-16" />}
              {showGrand && <col className="w-14" />}
            </colgroup>
            <thead>
              <tr className="text-[11px] font-semibold uppercase tracking-wide text-navy/50 border-b border-navy/8">
                <th rowSpan={2} className="px-3 py-2 text-left sticky left-0 z-10 bg-white">S.No · Student</th>
                <th rowSpan={2} className="px-1 py-2 text-center leading-tight border-l border-navy/8 bg-gold/[0.06]">
                  Present
                  <span className="block text-[10px] text-navy/40">{wd ? `/${wd}` : "days"}</span>
                </th>
                {shown.map(({ subject, components }) => (
                  <th key={subject} colSpan={components.length + 2} className="px-1 pt-2.5 pb-1 text-center leading-tight border-l border-navy/8">
                    {subject}
                  </th>
                ))}
                {showGrand && <th rowSpan={2} className="px-1 py-2 text-center leading-tight border-l-2 border-navy/15 bg-navy/[0.03]">
                  Grand
                  <span className="block text-[10px] text-navy/40">/{grandMax}</span>
                </th>}
                {showGrand && <th rowSpan={2} className="px-1 py-2 text-center bg-navy/[0.03]">%</th>}
              </tr>
              <tr className="text-[10px] font-semibold text-navy/40 border-b border-navy/8">
                {shown.map(({ subject, components }) => [
                  ...components.map((c, i) => (
                    <th key={`${subject}-c-${c.key}`} className={`px-0.5 pb-1.5 text-center leading-tight ${i === 0 ? "border-l border-navy/8" : ""}`}>
                      {COMPONENT_SHORT[c.key] || c.label}
                      <span className="block font-normal">/{c.max}</span>
                    </th>
                  )),
                  <th key={`${subject}-total`} className="px-0.5 pb-1.5 text-center align-top">Tot</th>,
                  <th key={`${subject}-ab`} className="px-0.5 pb-1.5 text-center align-top">AB</th>,
                ])}
              </tr>
            </thead>
              <tbody>
                {students.map((s, i) => {
                  const grandTotal = subjects.reduce((sum, { subject, components }) => {
                    const cell = cellOf(s.id, subject);
                    return cell.absent ? sum : sum + components.reduce((t, c) => t + (Number(cell.components[c.key]) || 0), 0);
                  }, 0);
                  return (
                  <tr key={s.id} className="border-b border-navy/6 last:border-0">
                    {/* S.No sits in the sticky name cell, so it stays in view while scrolling across the subjects */}
                    <td className="px-3 py-2 font-medium text-navy truncate sticky left-0 z-10 bg-white max-w-[10rem]" title={s.full_name}>
                      <span className="inline-block min-w-[1.6rem] text-navy/45 font-normal tabular-nums">{i + 1}.</span>
                      {s.full_name}
                    </td>
                    <td className="px-1 py-2 border-l border-navy/8 bg-gold/[0.06]">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={3}
                        aria-label={`${s.full_name} present days`}
                        title={wd ? `Present days (0–${wd})` : "Enter the working days first"}
                        disabled={!wd}
                        value={present[s.id] ?? ""}
                        onKeyDown={(e) => {
                          if (["-", "+", "e", "E", "."].includes(e.key)) e.preventDefault();
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          // Never above the working days — the keystroke is simply ignored, like the mark boxes.
                          if (!digitsOnly(raw, wd)) return;
                          setPresent((prev) => ({ ...prev, [s.id]: raw === "" ? "" : String(Number(raw)) }));
                        }}
                        className={`w-full min-w-0 px-0 rounded-md border text-center bg-white disabled:bg-navy/5 ${allMode ? "py-1.5 text-sm" : "py-3 text-base font-semibold"} ${
                          presentOver(present[s.id]) ? "border-red-500 bg-red-50" : "border-navy/15"
                        }`}
                      />
                    </td>
                    {shown.map(({ subject, components }) => {
                      const cell = cellOf(s.id, subject);
                      const total = components.reduce((sum, c) => sum + (Number(cell.components[c.key]) || 0), 0);
                      return [
                        ...components.map((c, i) => {
                          const value = cell.components[c.key] ?? "";
                          // "c-" keeps a component keyed "total" (one-box subjects) apart from the Tot column's key.
                          return (
                            <td key={`${subject}-c-${c.key}`} className={`px-0.5 py-2 ${i === 0 ? "border-l border-navy/8" : ""}`}>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={String(c.max).length}
                                aria-label={`${s.full_name} ${subject} ${c.label}`}
                                disabled={cell.absent}
                                value={cell.absent ? "" : value}
                                onKeyDown={(e) => {
                                  if (["-", "+", "e", "E", "."].includes(e.key)) e.preventDefault();
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  // Whole numbers only, never above this component's max — the keystroke is simply ignored.
                                  if (raw !== "" && (!/^\d+$/.test(raw) || Number(raw) > c.max)) return;
                                  updateCell(s.id, subject, { components: { [c.key]: raw === "" ? "" : String(Number(raw)) } });
                                }}
                                className={`w-full min-w-0 px-0 rounded-md border text-center bg-white disabled:bg-navy/5 ${allMode ? "py-1.5 text-sm" : "py-3 text-base font-semibold"} ${
                                  isOverMax(value, c.max) ? "border-red-500 bg-red-50" : "border-navy/15"
                                }`}
                              />
                            </td>
                          );
                        }),
                        <td key={`${subject}-total`} className={`px-0.5 py-2 text-center font-semibold ${cell.absent ? "text-red-600" : "text-navy"}`}>
                          {cell.absent ? "AB" : total}
                        </td>,
                        <td key={`${subject}-ab`} className={`py-2 text-center ${allMode ? "px-0.5" : "px-1"}`}>
                          <button
                            type="button"
                            aria-pressed={cell.absent}
                            title={cell.absent ? "Marked absent — click to undo" : "Mark absent"}
                            onClick={() => updateCell(s.id, subject, { absent: !cell.absent })}
                            className={`w-full rounded-md font-bold border transition-colors ${allMode ? "max-w-[2.5rem] py-1.5 text-[11px]" : "py-3 text-xs"} ${
                              cell.absent
                                ? "bg-red-600 border-red-600 text-white hover:bg-red-700"
                                : "border-navy/15 text-navy/40 hover:border-red-400 hover:text-red-600"
                            }`}
                          >
                            AB
                          </button>
                        </td>,
                      ];
                    })}
                    {showGrand && <td className="px-1 py-2 text-center font-bold text-navy border-l-2 border-navy/15 bg-navy/[0.03]">{grandTotal}</td>}
                    {showGrand && (
                      <td className="px-1 py-2 text-center text-xs font-semibold text-navy bg-navy/[0.03]">
                        {grandMax ? `${Math.round((grandTotal * 1000) / grandMax) / 10}%` : "—"}
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
          </table>
          </div>
        </Card>
      )}

      {scheme && students && (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="mt-5 bg-gold text-navy-dark font-semibold text-sm px-6 py-3 rounded-full hover:bg-gold-light transition-colors disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save All Marks"}
        </button>
      )}
    </div>
  );
}
