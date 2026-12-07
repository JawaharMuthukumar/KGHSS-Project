import { useMemo, useState } from "react";
import Icon from "../ui/Icon";
import ConfirmDialog from "../portal/ConfirmDialog";
import { api, ApiError } from "../../lib/apiClient";
import { useApiResource } from "../../hooks/useApiResource";
import { useToast } from "../ui/Toast";
import { formatDate } from "../../utils/formatDate";

/**
 * Class teacher publishes an exam's results to the class's students (My Results, report card, My Progress) — to the
 * whole class or only to chosen students; publishing again changes who can see it. Until then only staff see the marks.
 */
export default function ResultPublish({ classCode, term }) {
  const path = `/classes/${classCode}/exams/${encodeURIComponent(term)}/publish`;
  const { data, setData } = useApiResource(path, { deps: [path], enabled: Boolean(classCode && term) });
  const [confirm, setConfirm] = useState(null); // "publish" | "unpublish"
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("all"); // "all" | "some"
  const [picked, setPicked] = useState(new Set());
  const [search, setSearch] = useState("");
  const { data: students } = useApiResource("/students", { query: { class_code: classCode }, deps: [classCode], enabled: confirm === "publish" });
  const toast = useToast();

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (students || []).filter((s) => !q || s.full_name.toLowerCase().includes(q) || s.registration_no.toLowerCase().includes(q));
  }, [students, search]);

  if (!data) return null;
  const someOnly = data.published_at && Array.isArray(data.student_ids);

  const openPublish = () => {
    setMode(someOnly ? "some" : "all");
    setPicked(new Set(someOnly ? data.student_ids : []));
    setSearch("");
    setConfirm("publish");
  };

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const act = async () => {
    setBusy(true);
    try {
      const res =
        confirm === "publish" ? await api.post(path, { student_ids: mode === "all" ? null : [...picked] }) : await api.delete(path);
      setData(res);
      toast.success(
        confirm === "unpublish"
          ? `${term} results are hidden from students.`
          : mode === "all"
            ? `${term} results are now visible to every student.`
            : `${term} results are now visible to ${picked.size} student${picked.size === 1 ? "" : "s"}.`
      );
      setConfirm(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const allShownPicked = shown.length > 0 && shown.every((s) => picked.has(s.id));

  return (
    <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
      {data.published_at ? (
        <>
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full text-emerald-700 bg-emerald-50">
            <Icon name="Check" size={12} />
            {someOnly
              ? `Published to ${data.student_ids.length} student${data.student_ids.length === 1 ? "" : "s"}`
              : "Published to all students"}{" "}
            · {formatDate(data.published_at)}
          </span>
          <button type="button" onClick={openPublish} className="text-xs font-semibold text-navy hover:text-gold-dark px-2.5 py-1.5 rounded-full">
            Change
          </button>
          <button
            type="button"
            onClick={() => setConfirm("unpublish")}
            className="text-xs font-semibold text-navy/55 hover:text-red-600 px-2.5 py-1.5 rounded-full"
          >
            Unpublish
          </button>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full text-navy/60 bg-navy/[0.05]">
            <Icon name="EyeOff" size={12} /> Students can't see {term} yet
          </span>
          <button
            type="button"
            disabled={!data.has_marks}
            title={data.has_marks ? undefined : `No marks entered for ${term} yet`}
            onClick={openPublish}
            className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-1.5 rounded-full hover:bg-gold-light disabled:opacity-50"
          >
            <Icon name="Send" size={13} /> Publish to students
          </button>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === "publish" ? `Publish ${term} results` : `Unpublish ${term} results?`}
        message={
          confirm === "publish"
            ? "The chosen students (and their parents) will see the marks, report card and progress in the portal, and get a notification."
            : `Students of ${classCode} will no longer see the ${term} results until you publish again.`
        }
        confirmLabel={confirm === "publish" ? (mode === "all" ? "Publish to all" : `Publish to ${picked.size}`) : "Yes, unpublish"}
        cancelLabel="Cancel"
        confirmDisabled={confirm === "publish" && mode === "some" && picked.size === 0}
        danger={confirm === "unpublish"}
        busy={busy}
        onConfirm={act}
        onCancel={() => setConfirm(null)}
      >
        {confirm === "publish" && (
          <div className="flex flex-col gap-2">
            {[
              { value: "all", label: `All students of ${classCode}` },
              { value: "some", label: "Only selected students" },
            ].map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm text-navy cursor-pointer">
                <input type="radio" name="publish_mode" checked={mode === o.value} onChange={() => setMode(o.value)} className="accent-gold" />
                {o.label}
              </label>
            ))}
            {mode === "some" && (
              <div className="mt-1 border border-navy/10 rounded-xl">
                <div className="flex items-center gap-2 p-2 border-b border-navy/8">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or register no"
                    className="flex-1 min-w-0 text-sm px-2 py-1.5 rounded-lg border border-navy/12 bg-white text-navy"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        shown.forEach((s) => (allShownPicked ? next.delete(s.id) : next.add(s.id)));
                        return next;
                      })
                    }
                    className="text-xs font-semibold text-gold-dark whitespace-nowrap"
                  >
                    {allShownPicked ? "Clear" : "Select all"}
                  </button>
                </div>
                <div className="max-h-60 overflow-y-auto p-1">
                  {!students && <p className="text-xs text-navy/50 p-2">Loading students…</p>}
                  {shown.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-navy hover:bg-navy/[0.04] cursor-pointer">
                      <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} className="accent-gold" />
                      <span className="truncate">{s.full_name}</span>
                      <span className="ml-auto text-xs text-navy/45">{s.registration_no}</span>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-navy/55 px-3 py-2 border-t border-navy/8">{picked.size} selected</p>
              </div>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
