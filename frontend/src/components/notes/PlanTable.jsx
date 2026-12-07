import { useState } from "react";
import Card from "../ui/Card";
import Icon from "../ui/Icon";
import Badge from "../ui/Badge";
import Banner from "../portal/Banner";
import { ApiError } from "../../lib/apiClient";
import { downloadPdf, printPdf, viewPdf } from "../../lib/pdf";
import { formatDate } from "../../utils/formatDate";
import { PLAN_STATUS } from "../../constants/notes";


const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Notes of Lessons list with checkboxes: open one plan, or open / download any selection (e.g. three weeks,
 * or the whole year) merged into one PDF for printing or the government report. `actions(plan)` adds row buttons;
 * `bulkActions(selectedPlans, clearSelection)` adds buttons for the ticked rows (HM: approve / return them all).
 */
export default function PlanTable({ plans, showTeacher = false, actions, bulkActions, emptyText = "No notes yet." }) {
  const [picked, setPicked] = useState(() => new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const shownIds = plans.map((p) => p.id);
  const selected = shownIds.filter((id) => picked.has(id));
  const allPicked = shownIds.length > 0 && selected.length === shownIds.length;

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(shownIds));

  const run = async (fn) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      console.error(err);
      // The reason in brackets tells a screenshot what went wrong (network, viewer, …)
      setError(err instanceof ApiError ? err.message : `Could not open the PDF. Please refresh the page and try again.${err?.message ? ` (${err.message})` : ""}`);
    } finally {
      setBusy(false);
    }
  };
  const merged = { ids: selected.join(",") };

  return (
    <Card className="p-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-navy/8">
        <label className="flex items-center gap-2 text-sm text-navy/70 cursor-pointer">
          <input type="checkbox" checked={allPicked} onChange={toggleAll} className="w-4 h-4 accent-[var(--color-gold-dark)]" />
          Select all ({plans.length})
        </label>
        {bulkActions && selected.length > 0 && bulkActions(plans.filter((p) => picked.has(p.id)), () => setPicked(new Set()))}
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!selected.length || busy}
            onClick={() => run(() => viewPdf("/lesson-plans/merged", merged, "Notes of Lessons.pdf"))}
            className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold disabled:opacity-50"
          >
            <Icon name="Eye" size={14} />
            View {selected.length || ""} as one PDF
          </button>
          <button
            type="button"
            disabled={!selected.length || busy}
            onClick={() => run(() => printPdf("/lesson-plans/merged", merged))}
            className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-2 rounded-full hover:bg-gold-light disabled:opacity-50"
          >
            <Icon name="Printer" size={14} />
            Print {selected.length || ""}
          </button>
          <button
            type="button"
            disabled={!selected.length || busy}
            onClick={() => run(() => downloadPdf("/lesson-plans/merged", merged, "Notes of Lessons.pdf"))}
            className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold disabled:opacity-50"
          >
            <Icon name="Download" size={14} />
            Download
          </button>
        </div>
      </div>
      {error && <Banner tone="error" className="m-3">{error}</Banner>}

      <div className="overflow-x-auto">
      <table className="table-cards w-full text-sm">
        <thead>
          <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
            <th className="pl-4 pr-1 py-3 w-8"></th>
            <th className="px-3 py-3">Week</th>
            <th className="px-3 py-3">{showTeacher ? "Class · Subject / Teacher" : "Class · Subject"}</th>
            <th className="px-3 py-3">Topic</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {!plans.length && (
            <tr>
              <td colSpan={6} className="px-4 py-8 text-center text-navy/40">{emptyText}</td>
            </tr>
          )}
          {plans.map((p) => (
            <tr key={p.id} className="border-b border-navy/6 last:border-0">
              <td className="tc-aside pl-4 pr-1 py-3">
                <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.week_label} ${p.class_code} ${p.subject}`} className="w-4 h-4 accent-[var(--color-gold-dark)]" />
              </td>
              <td className="tc-primary px-3 py-3">
                <div className="text-left">
                  <p className="font-medium text-navy min-[1340px]:whitespace-nowrap">{p.week_label}</p>
                  <p className="text-xs text-navy/45">Uploaded {formatDate(p.uploaded_at)}</p>
                </div>
              </td>
              <td data-label="Class · Subject" className="px-3 py-3 text-navy/80">
                <div>
                  <span className="block min-[1340px]:whitespace-nowrap">
                    {p.class_code} · {p.subject}
                  </span>
                  {/* HM view: the teacher under the class (saves a column so Approve / Return fit) */}
                  {showTeacher && <span className="block text-xs text-navy/50">{p.teacher_name}</span>}
                </div>
              </td>
              <td data-label="Topic" className="px-3 py-3 text-navy/70 max-w-[18rem]">
                <div className="min-w-0">
                  <p className="line-clamp-2">{p.topic}</p>
                  <p className="text-[11px] text-navy/40 line-clamp-1 break-all">
                    {p.file_name} · {kb(p.file_size)}
                  </p>
                </div>
              </td>
              <td data-label="Status" className="px-3 py-3">
                <div>
                <Badge tone={PLAN_STATUS[p.status]?.tone}>{PLAN_STATUS[p.status]?.label || p.status}</Badge>
                {p.decided_at && (
                  <p className="text-[11px] text-navy/45 mt-1">
                    {p.status === "approved" ? "Approved" : "Returned"} {formatDate(p.decided_at)}
                    {p.decided_by_name ? ` · ${p.decided_by_name}` : ""}
                  </p>
                )}
                {p.status === "returned" && p.note && <p className="text-[11px] text-red-600 italic mt-0.5">“{p.note}”</p>}
                </div>
              </td>
              <td className="tc-full px-3 py-3">
                {/* One line on computers: View and Print are icon buttons so Approve / Return still fit beside them */}
                <div className="flex flex-wrap md:flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
                  <button
                    type="button"
                    disabled={busy}
                    title="View PDF"
                    aria-label={`View ${p.class_code} ${p.subject} PDF`}
                    onClick={() => run(() => viewPdf(`/lesson-plans/${p.id}/file`, undefined, `${p.class_code} ${p.subject} ${p.week_label}.pdf`))}
                    className="flex items-center justify-center gap-1 text-xs font-semibold text-navy hover:bg-navy/6 border border-navy/12 w-8 h-8 rounded-lg"
                  >
                    <Icon name="Eye" size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    title="Print PDF"
                    aria-label={`Print ${p.class_code} ${p.subject} PDF`}
                    onClick={() => run(() => printPdf(`/lesson-plans/${p.id}/file`))}
                    className="flex items-center justify-center gap-1 text-xs font-semibold text-navy hover:bg-navy/6 border border-navy/12 w-8 h-8 rounded-lg"
                  >
                    <Icon name="Printer" size={15} />
                  </button>
                  {actions?.(p)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Card>
  );
}
