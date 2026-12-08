import { useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Badge from "../../components/ui/Badge";
import Banner from "../../components/portal/Banner";
import FormField, { inputClass } from "../../components/portal/FormField";
import { useApiResource } from "../../hooks/useApiResource";
import { api, ApiError } from "../../lib/apiClient";
import { formatDate } from "../../utils/formatDate";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import NoticeAuthor from "../../components/portal/NoticeAuthor";
import NoticeAttach, { NoticeFiles } from "../../components/notices/NoticeAttach";

const audiences = [
  { value: "website", label: "Public Website" },
  { value: "all", label: "All (Teachers & Students)" },
  { value: "students", label: "All Students" },
  { value: "teachers", label: "All Teachers" },
  { value: "classes", label: "Selected classes (students)" },
  { value: "some_teachers", label: "Selected teachers" },
];

const TABS = [
  { key: "website", label: "Website", audiences: ["website"] },
  { key: "teachers", label: "Teachers", audiences: ["teachers", "all", "teacher"] },
  { key: "students", label: "Students", audiences: ["students", "all", "class"] },
];
const tabFor = (audience) => (audience === "website" ? "website" : ["teachers", "some_teachers"].includes(audience) ? "teachers" : "students");

export default function AdminNotices() {
  const { data: notices, loading, error, reload } = useApiResource("/portal/notices");
  const { data: classes } = useApiResource("/classes");
  const { data: teachersList } = useApiResource("/teachers");
  const teachers = (teachersList || []).filter((t) => t.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name));
  const [pickedTeachers, setPickedTeachers] = useState([]);
  const toggleTeacher = (id) => setPickedTeachers((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const [tab, setTab] = useState("website");
  const [form, setForm] = useState({ title: "", body: "", audience: "website" });
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [picked, setPicked] = useState([]); // class codes for "Selected classes"
  const [files, setFiles] = useState([]); // attachments (portal notices only, never the public website)
  const fileIds = form.audience === "website" ? undefined : files.map((f) => f.id);
  const toggleClass = (code) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.audience === "classes" && !picked.length) return setSubmitError("Tick at least one class.");
    if (form.audience === "some_teachers" && !pickedTeachers.length) return setSubmitError("Tick at least one teacher.");
    setSubmitError("");
    setSubmitting(true);
    try {
      if (form.audience === "some_teachers") {
        // Only the ticked teachers see it (on their dashboard until they close it, plus a notification)
        await api.post("/notices", { title: form.title, body: form.body, teacher_ids: pickedTeachers, file_ids: fileIds });
        setTab("teachers");
        setPickedTeachers([]);
      } else if (form.audience === "classes") {
        // One class notice per ticked class: only those classes' students get it
        await api.post("/notices", { title: form.title, body: form.body, targets: picked.map((code) => ({ class_code: code })), file_ids: fileIds });
        setTab("students");
        setPicked([]);
      } else {
        await api.post("/notices", { ...form, file_ids: fileIds });
        setTab(tabFor(form.audience));
      }
      setForm({ title: "", body: "", audience: "website" });
      setFiles([]);
      reload();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Unpublish this notice?")) return;
    await api.delete(`/notices/${id}`);
    reload();
  };

  const shown = (notices || []).filter((n) => TABS.find((t) => t.key === tab).audiences.includes(n.audience));
  // Students tab: school-wide student notices first, then each class's notices in class order.
  const groups =
    tab === "students"
      ? [
          { key: "school", title: "All Students", items: shown.filter((n) => !n.class_code) },
          ...(classes || []).map((c) => ({ key: c.code, title: c.code, items: shown.filter((n) => n.class_code === c.code) })),
        ].filter((g) => g.items.length > 0)
      : [{ key: tab, title: null, items: shown }];

  const renderNotice = (n) => (
    <div key={n.id} className="flex items-start gap-3 pb-3 border-b border-navy/6 last:border-0">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <p className="text-sm font-semibold text-navy">{n.title}</p>
          {n.audience === "all" && <Badge tone="navy">Teachers &amp; Students</Badge>}
          {n.audience === "teacher" && <Badge tone="gold">To: {n.recipient_name}</Badge>}
        </div>
        <p className="text-sm text-navy/60 whitespace-pre-line">{n.body}</p>
        <NoticeFiles files={n.files} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
          {n.audience === "class" && <NoticeAuthor notice={n} />}
          <p className="text-xs text-navy/40">{formatDate(n.created_at)}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => handleDelete(n.id)}
        className="text-red-500/70 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 shrink-0"
        aria-label="Unpublish"
      >
        <Icon name="Trash2" size={15} />
      </button>
    </div>
  );

  return (
    <div>
      <PortalPageHeader title="Notices" description="Publish and manage school notices." />

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="p-5 lg:col-span-1">
          <h2 className="font-heading font-bold text-navy text-sm mb-4">Post a Notice</h2>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <FormField label="Title" htmlFor="n-title" required>
              <input
                id="n-title"
                required
                minLength={2}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className={inputClass}
              />
            </FormField>
            <FormField label="Audience" htmlFor="n-audience" required>
              <select
                id="n-audience"
                value={form.audience}
                onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}
                className={inputClass}
              >
                {audiences.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </FormField>
            {form.audience === "classes" && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-navy/70">Classes</span>
                  <button
                    type="button"
                    onClick={() => setPicked(picked.length === (classes || []).length ? [] : (classes || []).map((c) => c.code))}
                    className="text-xs font-semibold text-navy/60 hover:text-navy"
                  >
                    {picked.length === (classes || []).length && picked.length ? "Clear" : "Select all"}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Send to classes">
                  {(classes || []).map((c) => {
                    const on = picked.includes(c.code);
                    return (
                      <button
                        key={c.code}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleClass(c.code)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${on ? "bg-navy text-white border-navy" : "bg-white text-navy border-navy/15 hover:border-gold"}`}
                      >
                        {c.code}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {form.audience === "some_teachers" && (
              <div>
                <span className="block text-xs font-semibold text-navy/70 mb-1.5">Teachers · only they will see this notice</span>
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto" role="group" aria-label="Send to teachers">
                  {teachers.map((t) => {
                    const on = pickedTeachers.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleTeacher(t.id)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${on ? "bg-navy text-white border-navy" : "bg-white text-navy border-navy/15 hover:border-gold"}`}
                      >
                        {t.full_name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <FormField label="Message" htmlFor="n-body" required>
              <textarea
                id="n-body"
                required
                rows={4}
                value={form.body}
                onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                className={inputClass}
              />
            </FormField>
            {form.audience === "website" ? (
              <p className="text-xs text-navy/45">Files can be attached to portal notices only (not the public website).</p>
            ) : (
              <NoticeAttach files={files} onChange={setFiles} onError={setSubmitError} />
            )}
            {submitError && <Banner tone="error">{submitError}</Banner>}
            <button
              type="submit"
              disabled={submitting}
              className="bg-gold text-navy-dark font-semibold text-sm py-2.5 rounded-full hover:bg-gold-light transition-colors disabled:opacity-60"
            >
              {submitting
                ? "Posting…"
                : form.audience === "classes" && picked.length > 1
                  ? `Post to ${picked.length} classes`
                  : form.audience === "some_teachers" && pickedTeachers.length > 1
                    ? `Send to ${pickedTeachers.length} teachers`
                    : "Post Notice"}
            </button>
          </form>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <h2 className="font-heading font-bold text-navy text-sm mb-3">Posted Notices</h2>
          <div className="flex items-center gap-1 mb-4 border-b border-navy/8" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
                  tab === t.key ? "border-gold text-navy" : "border-transparent text-navy/45 hover:text-navy"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {error && <Banner tone="error">{error.message}</Banner>}
          {loading && <ContentSkeleton rows={4} />}
          {!loading && shown.length === 0 && <p className="text-sm text-navy/50">No notices here yet.</p>}
          {!loading && (
            <div className="flex flex-col gap-5">
              {groups.map((g) => (
                <div key={g.key}>
                  {g.title && (
                    <p className="text-xs font-semibold uppercase tracking-wide text-navy/45 mb-2">
                      {g.title} <span className="text-navy/30">· {g.items.length}</span>
                    </p>
                  )}
                  <div className="flex flex-col gap-3">{g.items.map(renderNotice)}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
