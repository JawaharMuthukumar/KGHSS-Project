import { useState } from "react";
import { Link } from "react-router-dom";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import ConfirmDialog from "../../components/portal/ConfirmDialog";
import { inputClass } from "../../components/portal/FormField";
import { TableSkeleton } from "../../components/ui/Skeleton";
import { useToast } from "../../components/ui/Toast";
import { useApiResource } from "../../hooks/useApiResource";
import { api, ApiError } from "../../lib/apiClient";
import { BLOCK_STATUS } from "../../constants/studentBlocks";

const TABS = [
  { key: "pending", label: "To decide", status: "pending" },
  { key: "kept", label: "Blocked", status: "kept" },
  { key: "log", label: "History", status: undefined },
];

// Server times are UTC; show them as Indian time so "who did it, when" reads right.
const istTime = (iso) =>
  iso ? new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

const DECISIONS = {
  keep: { title: "Keep blocked?", message: "The student stays locked out and leaves the class lists. Marks and records are kept.", label: "Keep blocked", danger: false },
  unblock: { title: "Unblock?", message: "The student can log in again and comes back to the class lists.", label: "Unblock", danger: false },
  delete: { title: "Delete this student?", message: "The student, their login, marks, attendance and requests are removed for good. This cannot be undone.", label: "Delete", danger: true },
};

/**
 * HM page for students whose login a class teacher blocked (TC, long absent, …): keep blocked, unblock or delete.
 * Only the HM can delete a student; the History tab shows every block, unblock and delete with who and when.
 */
export default function BlockedStudents() {
  const [tab, setTab] = useState("pending");
  const status = TABS.find((t) => t.key === tab).status;
  const { data: blocks, loading, error, reload } = useApiResource("/student-blocks", { query: { status }, deps: [status], live: "blocks" });
  const [action, setAction] = useState(null); // { block, decision }
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const open = (block, decision) => {
    setAction({ block, decision });
    setNote("");
    setConfirmText("");
  };

  const decide = async () => {
    const { block, decision } = action;
    setBusy(true);
    try {
      await api.post(`/student-blocks/${block.id}/decision`, { decision, note: note.trim() || null });
      toast.success(`${block.student_name}: ${DECISIONS[decision].label.toLowerCase()} done`);
      setAction(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  };

  const d = action && DECISIONS[action.decision];

  return (
    <div>
      <PortalPageHeader
        title="Blocked Students"
        description="Class teachers block a student's login (TC, long absent, …). You decide: keep blocked, unblock or delete."
      />

      <div className="flex gap-1 border-b border-navy/10 mb-5 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors ${
              tab === t.key ? "border-gold text-navy" : "border-transparent text-navy/45 hover:text-navy"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <Banner tone="error" className="mb-4">Could not load. {error.message}</Banner>}

      <Card className="p-0 overflow-hidden">
        <table className="table-cards w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
              <th className="px-4 py-3 w-14">S.No</th>
              <th className="px-4 py-3">Student</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Blocked by</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={6} className="p-0"><TableSkeleton rows={4} columns={6} /></td></tr>}
            {!loading && !(blocks || []).length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-navy/40">
                  {tab === "pending" ? "No blocks waiting for you." : tab === "kept" ? "No blocked students." : "Nothing yet."}
                </td>
              </tr>
            )}
            {(blocks || []).map((b, i) => {
              const st = BLOCK_STATUS[b.status] || { label: b.status, tone: "" };
              return (
                <tr key={b.id} className="border-b border-navy/6 last:border-0 align-top">
                  <td className="tc-hide px-4 py-3 text-navy/50 tabular-nums">{i + 1}</td>
                  <td className="tc-primary px-4 py-3">
                    <span className="md:hidden text-navy/45">{i + 1}. </span>
                    {b.student_id ? (
                      <Link to={`/admin/students/${b.student_id}`} className="font-medium text-navy hover:underline">{b.student_name}</Link>
                    ) : (
                      <span className="font-medium text-navy">{b.student_name}</span>
                    )}
                    <p className="text-xs text-navy/50">{b.class_code} · Reg. No {b.registration_no}</p>
                  </td>
                  <td data-label="Reason" className="px-4 py-3 text-navy/70">
                    {b.reason_label}
                    {b.note && <p className="text-xs text-navy/50">{b.note}</p>}
                  </td>
                  <td data-label="Blocked by" className="px-4 py-3 text-navy/70">
                    {b.requested_by_name}
                    <p className="text-xs text-navy/50">{istTime(b.created_at)}</p>
                  </td>
                  <td data-label="Status" className="px-4 py-3">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${st.tone}`}>{st.label}</span>
                    {b.decided_at && b.status !== "pending" && (
                      <p className="text-xs text-navy/50 mt-1">
                        {b.decided_by_name} · {istTime(b.decided_at)}
                        {b.decision_note ? ` · ${b.decision_note}` : ""}
                      </p>
                    )}
                  </td>
                  <td className="tc-aside px-4 py-3">
                    {(b.status === "pending" || b.status === "kept") && (
                      <div className="flex flex-wrap justify-end gap-2">
                        {b.status === "pending" && (
                          <button type="button" onClick={() => open(b, "keep")} className="text-xs font-semibold bg-gold text-navy-dark rounded-full px-3 py-1.5 hover:bg-gold-light">
                            Keep blocked
                          </button>
                        )}
                        <button type="button" onClick={() => open(b, "unblock")} className="text-xs font-semibold text-navy border border-navy/15 rounded-full px-3 py-1.5 hover:border-gold">
                          Unblock
                        </button>
                        <button type="button" onClick={() => open(b, "delete")} className="flex items-center gap-1 text-xs font-semibold text-red-600 border border-red-200 rounded-full px-3 py-1.5 hover:bg-red-50">
                          <Icon name="Trash2" size={12} />
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <ConfirmDialog
        open={Boolean(action)}
        danger={d?.danger}
        title={d ? `${d.title} — ${action.block.student_name}` : ""}
        message={d?.message}
        confirmLabel={d?.label}
        cancelLabel="Cancel"
        busy={busy}
        confirmDisabled={action?.decision === "delete" && confirmText.trim().toUpperCase() !== "DELETE"}
        onConfirm={decide}
        onCancel={() => setAction(null)}
      >
        <textarea
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Note (optional)"
          className={inputClass}
        />
        {action?.decision === "delete" && (
          <input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder='Type DELETE to confirm'
            className={`${inputClass} mt-3`}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
