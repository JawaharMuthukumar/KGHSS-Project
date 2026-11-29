import { useEffect, useRef, useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import { inputClass } from "../../components/portal/FormField";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { useToast } from "../../components/ui/Toast";
import { api, ApiError } from "../../lib/apiClient";
import { downloadPdf, printPdf } from "../../lib/pdf";
import { downloadFile } from "../../lib/download";
import { PUBLIC_EXAMS } from "../../constants/academic";

const FORMS = [
  { grade: 10, label: "10th · SSLC (Form-I)" },
  { grade: 12, label: "12th · HSC +2 (Form-II)" },
];
const SUBJECTS_10 = ["Tamil", "English", "Maths", "Science", "Social Science"];
const COLS_12 = [
  ["Tamil", "Tamil"], ["English", "English"], ["Maths", "Maths"], ["Physics", "Physics"], ["Chemistry", "Chemistry"], ["Biology", "Biology"],
  ["Botany", "Botany"], ["Zoology", "Zoology"], ["Computer Science", "Comp. Sci."], ["Computer Applications", "Comp. App."],
  ["Employability Skills", "Emp. Skill"], ["History", "History"], ["Economics", "Economics"], ["Commerce", "Commerce"],
  ["Accountancy", "Accountancy"], ["All other", "All other Sub."],
];
const TEACHER_FIELDS = ["appeared", "passed", "failed", "pass", "centum", "only", "avg", "low", "high"];

const show = (v) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n) && String(v).trim() !== "" ? String(Math.round(n * 10) / 10) : String(v);
};

/**
 * HM: the CEO result-analysis forms — Form-I (10th, 10A + 10B together) and Form-II (12th, every section together)
 * for each exam. Numbers come from the marks; the HM can correct a cell (the calculated value is kept) and types
 * last year's public-exam figures once. Print / Download give the school's paper form as a PDF.
 */
export default function CeoForms() {
  const toast = useToast();
  const [grade, setGrade] = useState(10);
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, loading, error: loadError, reload } = useApiResource(`/ceo-forms/${grade}`, {
    query: { term: term || "1st Mid Term" },
    deps: [grade, term],
  });

  // Open on the latest exam that has marks
  useEffect(() => {
    if (!term && data?.terms_with_marks?.length) setTerm(data.terms_with_marks.at(-1));
  }, [data, term]);

  const switchGrade = (g) => {
    setGrade(g);
    setTerm("");
    setEditing(false);
  };
  const switchTerm = (t) => {
    setTerm(t);
    setEditing(false);
  };

  if (loadError) return <Banner tone="error">{loadError.message}</Banner>;

  const header = (
    <PortalPageHeader
      title="CEO Form Submit"
      description="Result analysis forms for the Chief Educational Office — 10th (all sections together) and 12th (all sections together), for every exam. Print or download the form as a PDF."
    />
  );
  const tabs = (
    <div className="flex gap-1 mb-4 border-b border-navy/8">
      {FORMS.map((f) => (
        <button
          key={f.grade}
          type="button"
          onClick={() => switchGrade(f.grade)}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${grade === f.grade ? "border-gold text-navy" : "border-transparent text-navy/45 hover:text-navy"}`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
  if (loading || !data || (!term && data.terms_with_marks?.length)) {
    return (
      <div>
        {header}
        {tabs}
        <ContentSkeleton rows={6} />
      </div>
    );
  }

  const currentTerm = term || data.term;
  const value = (k) => (editing && k in draft ? draft[k] : data.values[k]);
  const isEdited = (k) => (editing ? k in draft && show(draft[k]) !== show(data.calculated[k]) : data.edited.includes(k));
  const pdfQuery = { term: currentTerm };
  const fileName = `${grade === 10 ? "SSLC Form-I" : "HSC Form-II"} ${currentTerm}.pdf`;

  const startEdit = () => {
    setDraft(Object.fromEntries(data.edited.map((k) => [k, data.values[k]])));
    setEditing(true);
  };
  const saveEdits = async (values) => {
    setSaving(true);
    setError("");
    try {
      await api.put(`/ceo-forms/${grade}/edits`, { values }, { query: { term: currentTerm } });
      toast.success(Object.keys(values).length ? "Corrections saved" : "Back to the calculated values");
      setEditing(false);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not open the PDF.");
    } finally {
      setBusy(false);
    }
  };

  // One cell of the form: the value, or an input while correcting
  // Called as C({...}), not as a <C /> component, so the inputs keep focus while typing
  const C = ({ k, key, bold = false, shade = false, className = "" }) => (
    <td
      key={key ?? k}
      className={`border border-black px-0.5 py-1 text-center ${bold ? "font-bold" : ""} ${shade ? "bg-gray-300" : ""} ${isEdited(k) ? "!bg-amber-100" : ""} ${className}`}
      title={isEdited(k) ? `Corrected by HM · calculated from marks: ${show(data.calculated[k]) || "blank"}` : undefined}
    >
      {editing && !k.endsWith("prev") && !["prev_pass", "prev_avg"].includes(k) ? (
        <input
          value={show(value(k))}
          onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
          className="w-full min-w-[2.2rem] text-center bg-white border border-gold/60 rounded px-0.5 py-0.5 text-[11px]"
          aria-label={k}
        />
      ) : (
        show(value(k))
      )}
    </td>
  );
  const H = ({ children, colSpan, rowSpan, className = "" }) => (
    <th colSpan={colSpan} rowSpan={rowSpan} className={`border border-black px-1 py-1 font-semibold text-center leading-tight ${className}`}>
      {children}
    </th>
  );
  const L = data.labels;
  const gender = ["Male", "Female", "Total"];

  return (
    <div>
      {header}
      {tabs}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {data.terms.map((t) => {
          const has = data.terms_with_marks.includes(t);
          return (
            <button
              key={t}
              type="button"
              onClick={() => switchTerm(t)}
              title={has ? undefined : "No marks entered for this exam yet"}
              className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
                currentTerm === t ? "bg-navy text-white border-navy" : has ? "bg-white text-navy border-navy/15 hover:border-gold" : "bg-white text-navy/35 border-navy/10"
              }`}
            >
              {t}
            </button>
          );
        })}
      </div>

      {error && <Banner tone="error" className="mb-3">{error}</Banner>}
      {currentTerm === PUBLIC_EXAMS[grade] && <PublicExamUpload grade={grade} term={currentTerm} onSaved={reload} />}
      {!data.has_marks && (
        <Banner tone="info" className="mb-3">
          No marks entered for {currentTerm} in {data.classes.join(", ")} yet — the form is empty.
        </Banner>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <p className="text-sm text-navy/60 mr-auto">
          Classes together: <strong className="text-navy">{data.classes.join(", ")}</strong>
          {data.edited.length > 0 && !editing && (
            <span className="ml-2 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
              {data.edited.length} cell{data.edited.length === 1 ? "" : "s"} corrected by HM
            </span>
          )}
        </p>
        {!editing ? (
          <>
            <button type="button" onClick={startEdit} className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold">
              <Icon name="Pencil" size={14} /> Edit numbers
            </button>
            <button type="button" disabled={busy} onClick={() => run(() => printPdf(`/ceo-forms/${grade}/pdf`, pdfQuery))} className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-2 rounded-full hover:bg-gold-light disabled:opacity-60">
              <Icon name="Printer" size={14} /> Print
            </button>
            <button type="button" disabled={busy} onClick={() => run(() => downloadPdf(`/ceo-forms/${grade}/pdf`, pdfQuery, fileName))} className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold disabled:opacity-60">
              <Icon name="Download" size={14} /> Download PDF
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={saving} onClick={() => saveEdits(draft)} className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-2 rounded-full hover:bg-gold-light disabled:opacity-60">
              <Icon name="Save" size={14} /> {saving ? "Saving…" : "Save corrections"}
            </button>
            {data.edited.length > 0 && (
              <button type="button" disabled={saving} onClick={() => saveEdits({})} className="flex items-center gap-1.5 text-xs font-semibold text-red-600 border border-red-200 px-3.5 py-2 rounded-full hover:bg-red-50">
                <Icon name="RefreshCw" size={14} /> Reset all to calculated
              </button>
            )}
            <button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold text-navy/60 px-3 py-2 rounded-full hover:bg-navy/6">
              Cancel
            </button>
          </>
        )}
      </div>

      {editing && (
        <Banner tone="warning" className="mb-3">
          <strong className="font-semibold">These numbers are calculated from the marks the teachers entered, so they are already correct for those marks.</strong>{" "}
          Change a number only if a teacher entered a mark wrongly and the form must go before it is fixed — the best fix is to correct the mark itself in
          Enter Marks. Your change is saved only on this form; the calculated number is kept and shown when you point at a changed cell (yellow), and
          “Reset all to calculated” brings every number back.
          <span className="block mt-1">
            இந்த எண்கள் ஆசிரியர்கள் பதிவு செய்த மதிப்பெண்களிலிருந்து தானாகக் கணக்கிடப்பட்டவை — அவை சரியானவை. மதிப்பெண் பதிவில் தவறு இருந்தால் மட்டும்
            மாற்றவும்.
          </span>
        </Banner>
      )}

      {/* The form, as on paper (the PDF has the same layout) */}
      <Card className="p-3 overflow-x-auto mb-5">
        <div className="min-w-[1000px] bg-white text-black text-[11px]">
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="border border-black px-2 py-1.5 font-bold text-center w-1/5">{L.district}</td>
                <td className="border border-black px-2 py-1.5 text-center">{L.title}</td>
                <td className="border border-black px-2 py-1.5 font-bold text-center w-[12%]">{L.form}</td>
              </tr>
            </tbody>
          </table>
          <table className="w-full border-collapse mb-1.5">
            <tbody>
              <tr>
                <td className="border border-black px-2 py-1.5 font-bold w-[13%]">Name of the School</td>
                <td className="border border-black px-2 py-1.5 font-bold text-center">{data.school}</td>
                <td className="border border-black px-2 py-1.5 w-[9%]">Udise No :</td>
                <td className="border border-black px-2 py-1.5 font-bold text-center w-[30%]">{data.udise}</td>
              </tr>
            </tbody>
          </table>

          <table className="w-full border-collapse mb-1.5">
            <thead>
              <tr>
                <H colSpan={3}>{L.roll}</H>
                <H colSpan={3}>Absent</H>
                <H colSpan={3}>No.of Students Appeared</H>
                <H colSpan={3}>No.of Students Passed</H>
                <H colSpan={3}>Pass %</H>
                <H colSpan={3}>No.of Students Failed</H>
                <H rowSpan={2} className="text-[9px] w-[6.5%]">{L.prev_pass}</H>
                <H rowSpan={2} className="text-[9px] w-[6.5%]">{L.cur_pass}</H>
                <H colSpan={2}>School Average Mark (All Subjects)</H>
              </tr>
              <tr>
                {Array.from({ length: 6 }).flatMap((_, i) => gender.map((g) => <H key={`${i}${g}`} className="text-[10px] font-normal">{g}</H>))}
                <H className="text-[9px]">{L.prev_avg}</H>
                <H className="text-[9px]">{L.cur_avg}</H>
              </tr>
            </thead>
            <tbody>
              <tr>
                {["roll", "absent", "appeared", "passed", "pass", "failed"].flatMap((k) =>
                  ["M", "F", "T"].map((g) => C({ key: `${k}${g}`, k: `${k}.${g}`, bold: g === "T", shade: g === "T" }))
                )}
                {C({ k: "prev_pass" })}
                {C({ k: "cur_pass" })}
                {C({ k: "prev_avg" })}
                {C({ k: "cur_avg" })}
              </tr>
            </tbody>
          </table>

          {grade === 10 ? (
            <table className="w-full border-collapse mb-1.5">
              <thead>
                <tr>
                  <H colSpan={3}>Medium wise Failed Students</H>
                  <H colSpan={5}>No.of Students Failed</H>
                  <H rowSpan={2}>No. of Centum</H>
                  <H colSpan={5}>SUBJECT WISE FAILED STUDENTS</H>
                  <H rowSpan={2}>School First Mark</H>
                </tr>
                <tr>
                  {["Tamil Medium", "English Medium", "Total", "Single Subject", "Two Subject", "Three Subject", "Four Subject", "All Subject", ...SUBJECTS_10].map((h) => (
                    <H key={h} className="font-normal text-[10px]">{h}</H>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {C({ k: "medfail.TM" })}
                  {C({ k: "medfail.EM" })}
                  {["medfail.T", "nfail.1", "nfail.2", "nfail.3", "nfail.4", "nfail.all"].map((k) => C({ key: k, k: k, shade: true }))}
                  {C({ k: "centum" })}
                  {SUBJECTS_10.map((s) => C({ key: s, k: `subfail.${s}` }))}
                  {C({ k: "first", bold: true })}
                </tr>
              </tbody>
            </table>
          ) : (
            <>
              <table className="w-full border-collapse mb-1.5">
                <thead>
                  <tr>
                    <H colSpan={3}>Medium wise Failed Students</H>
                    <H colSpan={6}>No.of Students Failed</H>
                    <H colSpan={3}>School First Mark</H>
                  </tr>
                  <tr>
                    {["Tamil Medium", "English Medium", "Total", "Single Subject", "Two Subject", "Three Subject", "Four Subject", "Five Subject", "All Subject", "Science Stream", "Arts Stream", "Vocational Stream"].map((h) => (
                      <H key={h} className="font-normal text-[10px]">{h}</H>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {C({ k: "medfail.TM" })}
                    {C({ k: "medfail.EM" })}
                    {C({ k: "medfail.T", shade: true })}
                    {["nfail.1", "nfail.2", "nfail.3", "nfail.4", "nfail.5", "nfail.all"].map((k) => C({ key: k, k: k }))}
                    {C({ k: "first.science" })}
                    {C({ k: "first.arts" })}
                    {C({ k: "first.vocational" })}
                  </tr>
                </tbody>
              </table>
              <table className="w-full border-collapse mb-1.5">
                <thead>
                  <tr>
                    <H colSpan={COLS_12.length}>SUBJECT WISE FAILED STUDENTS</H>
                  </tr>
                  <tr>
                    {COLS_12.map(([, label]) => (
                      <H key={label} className="font-normal text-[10px]">{label}</H>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {COLS_12.map(([key]) => C({ key: key, k: `subfail.${key}` }))}
                  </tr>
                </tbody>
              </table>
            </>
          )}

          <p className="text-center font-bold my-1">TEACHERS PERFORMANCE</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <H rowSpan={2}>S. No</H>
                <H rowSpan={2}>Name of the Teacher</H>
                <H rowSpan={2}>Subject</H>
                <H colSpan={3}>No.of Students</H>
                <H rowSpan={2}>Pass %</H>
                <H rowSpan={2}>No.of Centum</H>
                <H rowSpan={2}>Fail only this subject</H>
                <H rowSpan={2}>Average Mark</H>
                <H rowSpan={2}>Lowest Mark</H>
                <H rowSpan={2}>Highest Mark</H>
                <H rowSpan={2} className="text-[9px]">{L.t_prev}</H>
                <H rowSpan={2} className="text-[9px]">{L.t_cur}</H>
              </tr>
              <tr>
                <H>Appeared</H>
                <H>Passed</H>
                <H>Failed</H>
              </tr>
            </thead>
            <tbody>
              {data.teacher_rows.map((rid, i) => (
                <tr key={rid}>
                  <td className="border border-black px-1 py-1 text-center">{i + 1}</td>
                  {C({ k: `t.${rid}.name`, className: "!text-left" })}
                  {C({ k: `t.${rid}.subject_label`, className: "!text-left" })}
                  {TEACHER_FIELDS.map((f) => C({ key: f, k: `t.${rid}.${f}` }))}
                  {C({ k: `t.${rid}.prev` })}
                  {C({ k: `t.${rid}.cur` })}
                </tr>
              ))}
              {data.teacher_rows.length === 0 && (
                <tr>
                  <td colSpan={14} className="border border-black px-2 py-4 text-center text-black/50">No subject teachers with marks for this exam.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <PublicExamHistory data={data} grade={grade} term={currentTerm} onSaved={reload} />
    </div>
  );
}

/**
 * The board exam's marks: download an Excel sheet of every student (all sections), fill it from the result and upload it.
 * The upload is checked first (counts + any problem rows); nothing is saved until "Save marks".
 */
function PublicExamUpload({ grade, term, onSaved }) {
  const toast = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (f, confirm) => {
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", f);
      form.append("confirm", confirm ? "true" : "false");
      const res = await api.postForm(`/ceo-forms/${grade}/public-exam/upload`, form);
      if (res.confirmed) {
        toast.success(`${term}: marks saved for ${res.students} students`);
        setFile(null);
        setCheck(null);
        onSaved();
      } else {
        setCheck(res);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not read the file.");
    } finally {
      setBusy(false);
    }
  };
  const pick = (f) => {
    if (!f) return;
    setFile(f);
    setCheck(null);
    send(f, false);
  };
  const template = async () => {
    try {
      await downloadFile(`/ceo-forms/${grade}/public-exam/template`, { filename: `${term} ${grade}th marks.xlsx` });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not download the template.");
    }
  };

  return (
    <Card className="p-5 mb-4">
      <h2 className="font-heading font-bold text-navy text-sm">{term} marks (Excel)</h2>
      <p className="text-xs text-navy/55 mt-0.5 mb-3">
        1. Download the Excel sheet (every {grade}th student, all sections) · 2. Fill each student's marks from the result (AB for absent) · 3. Upload it
        here. Teachers can also enter these marks in Enter Marks like any exam.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={template} className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold">
          <Icon name="Download" size={14} /> Download Excel template
        </button>
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-2 rounded-full hover:bg-gold-light disabled:opacity-60">
          <Icon name="Upload" size={14} /> {busy && !check ? "Checking…" : "Upload filled Excel"}
        </button>
        {file && <span className="text-xs text-navy/55">{file.name}</span>}
        <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {error && <Banner tone="error" className="mt-3">{error}</Banner>}
      {check && (
        <div className="mt-3 rounded-xl border border-navy/10 p-3 text-sm">
          <p className="text-navy">
            <strong>{check.students}</strong> students · <strong>{check.marks}</strong> subject marks
            {check.absent ? ` · ${check.absent} absent` : ""}
            {Object.keys(check.classes).length > 0 && (
              <span className="text-navy/55"> ({Object.entries(check.classes).map(([c, n]) => `${c} ${n}`).join(", ")})</span>
            )}
          </p>
          {check.problem_count > 0 ? (
            <Banner tone="error" className="mt-2">
              <strong className="font-semibold">Fix these in the Excel file and upload it again — nothing was saved:</strong>
              <ul className="list-disc ml-5 mt-1">
                {check.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              {check.problem_count > check.problems.length && <p className="mt-1">…and {check.problem_count - check.problems.length} more.</p>}
            </Banner>
          ) : check.marks === 0 ? (
            <p className="text-navy/55 mt-1">The file has no marks filled in.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="text-xs text-emerald-700">Everything checks out. Saving replaces any {term} marks already entered for these students.</span>
              <button type="button" disabled={busy} onClick={() => send(file, true)} className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 rounded-full disabled:opacity-60">
                <Icon name="Save" size={14} /> {busy ? "Saving…" : "Save marks"}
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Last year's public-exam figures: not in the portal, so the HM types them once a year (they print on every exam's form). */
function PublicExamHistory({ data, grade, term, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const h = data.history;
  const current = form ?? {
    prev_pass: h.prev_pass ?? "",
    prev_avg: h.prev_avg ?? "",
    teacher_prev: Object.fromEntries(data.teacher_rows.map((rid) => [rid, h.teacher_prev?.[rid] ?? ""])),
  };
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

  const save = async () => {
    setSaving(true);
    try {
      await api.put(
        `/ceo-forms/${grade}/history`,
        {
          prev_pass: num(current.prev_pass),
          prev_avg: num(current.prev_avg),
          teacher_prev: Object.fromEntries(Object.entries(current.teacher_prev).map(([k, v]) => [k, num(v)])),
        },
        { query: { term } }
      );
      toast.success("Public exam details saved");
      setForm(null);
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };
  const set = (patch) => setForm({ ...current, ...patch });
  const L = data.labels;
  const numberInput = (val, onChange, label) => (
    <input type="number" step="0.1" min="0" value={val} onChange={(e) => onChange(e.target.value)} aria-label={label} className={`${inputClass} !py-1.5 max-w-[8rem]`} />
  );

  return (
    <Card className="p-5">
      <h2 className="font-heading font-bold text-navy text-sm">Last year's public exam ({grade === 10 ? "SSLC" : "HSC +2"})</h2>
      <p className="text-xs text-navy/50 mb-4">
        Not in the portal — type them once for this academic year; they print on every exam's form. A teacher left blank uses the school's pass %.
      </p>
      <div className="grid sm:grid-cols-2 gap-4 mb-4 max-w-xl">
        <label className="text-sm text-navy/70">
          <span className="block text-xs font-semibold mb-1">{L.prev_pass}</span>
          {numberInput(current.prev_pass, (v) => set({ prev_pass: v }), L.prev_pass)}
        </label>
        <label className="text-sm text-navy/70">
          <span className="block text-xs font-semibold mb-1">School Average Mark · {L.prev_avg}</span>
          {numberInput(current.prev_avg, (v) => set({ prev_avg: v }), "School average mark")}
        </label>
      </div>
      {data.teacher_rows.length > 0 && (
        <div className="overflow-x-auto mb-4">
          <table className="text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45">
                <th className="pr-6 py-2">Teacher</th>
                <th className="pr-6 py-2">Subject</th>
                <th className="py-2">{L.t_prev}</th>
              </tr>
            </thead>
            <tbody>
              {data.teacher_rows.map((rid) => (
                <tr key={rid} className="border-t border-navy/6">
                  <td className="pr-6 py-1.5 text-navy">{data.calculated[`t.${rid}.name`]}</td>
                  <td className="pr-6 py-1.5 text-navy/70">{data.calculated[`t.${rid}.subject_label`]}</td>
                  <td className="py-1.5">
                    {numberInput(current.teacher_prev[rid] ?? "", (v) => set({ teacher_prev: { ...current.teacher_prev, [rid]: v } }), `${rid} last year pass %`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button type="button" disabled={saving || !form} onClick={save} className="bg-gold text-navy-dark font-semibold text-sm px-5 py-2.5 rounded-full hover:bg-gold-light disabled:opacity-50">
        {saving ? "Saving…" : "Save public exam details"}
      </button>
    </Card>
  );
}
