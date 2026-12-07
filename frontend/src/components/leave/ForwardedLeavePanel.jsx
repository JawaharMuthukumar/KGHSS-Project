import { useState } from "react";
import { Link } from "react-router-dom";
import Card from "../ui/Card";
import Icon from "../ui/Icon";
import Badge from "../ui/Badge";
import Banner from "../portal/Banner";
import { inputClass } from "../portal/FormField";
import { useApiResource } from "../../hooks/useApiResource";
import { api, ApiError } from "../../lib/apiClient";
import { formatDate } from "../../utils/formatDate";
import { LEAVE_STATUS_TONE, LEAVE_TYPE_LABELS } from "./leaveConstants";
import { TableSkeleton } from "../ui/Skeleton";
import LeaveViewDrawer from "./LeaveViewDrawer";

const filters = [
  { id: "pending", label: "To approve" },
  { id: "all", label: "All" },
];
const btn = "flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap disabled:opacity-60";
const waiting = (r) => r.status === "pending";

/**
 * HM: student leave the class teachers have verified. View the letter (and the student's other leave), then Approve
 * or Reject; the student's name opens their full page. The student and the class teacher are told the decision.
 */
export default function ForwardedLeavePanel() {
  const { data: requests, loading, error, reload } = useApiResource("/leave-requests", { query: { scope: "forwarded" }, live: "leave" });
  const [filter, setFilter] = useState("pending");
  const [busyId, setBusyId] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState(null);
  const [actionError, setActionError] = useState("");

  const rows = (requests || []).filter((r) => filter === "all" || waiting(r));
  const pendingCount = (requests || []).filter(waiting).length;

  const decide = async (id, approve, text) => {
    setBusyId(id);
    setActionError("");
    try {
      await api.patch(`/leave-requests/${id}`, { approve, note: text || undefined });
      setRejecting(null);
      setNote("");
      setViewing(null);
      reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not update. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  const actions = (r, inDrawer = false) => {
    if (!waiting(r)) return null;
    const busy = busyId === r.id;
    if (rejecting === r.id) {
      return (
        <div className="flex flex-col items-end gap-2 min-w-[14rem] w-full">
          <textarea autoFocus rows={2} maxLength={1000} placeholder="Reason (optional, shown to the student)" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass + " text-xs py-1.5"} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setRejecting(null)} className={`${btn} text-navy/60 hover:bg-navy/6`}>
              Back
            </button>
            <button type="button" disabled={busy} onClick={() => decide(r.id, false, note.trim())} className={`${btn} text-white bg-red-600 hover:bg-red-700`}>
              Confirm reject
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className={`flex flex-wrap items-center gap-1.5 ${inDrawer ? "" : "justify-end"}`}>
        {!inDrawer && (
          <button type="button" onClick={() => setViewing(r.id)} className={`${btn} text-navy hover:bg-navy/6 border border-navy/12`}>
            <Icon name="Eye" size={14} /> View
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => decide(r.id, true)} className={`${btn} text-emerald-600 hover:bg-emerald-50`}>
          <Icon name="Check" size={14} /> Approve
        </button>
        <button type="button" disabled={busy} onClick={() => { setRejecting(r.id); setNote(""); }} className={`${btn} text-red-600 hover:bg-red-50`}>
          <Icon name="X" size={14} /> Reject
        </button>
      </div>
    );
  };

  return (
    <div>
      <p className="text-xs text-navy/55 mb-3">Student leave a class teacher sent to you with a remark. View the letter, then approve, reject or reply to the class teacher — the student and the class teacher are told.</p>
      <div className="flex gap-1 mb-4">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${filter === f.id ? "bg-navy text-white" : "text-navy/60 hover:bg-navy/6"}`}
          >
            {f.label}
            {f.id === "pending" && pendingCount > 0 && ` (${pendingCount})`}
          </button>
        ))}
      </div>

      {error && <Banner tone="error" className="mb-4">{error.message}</Banner>}
      {actionError && <Banner tone="error" className="mb-4">{actionError}</Banner>}

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table-cards w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Leave</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Sent by</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={6} className="p-0">
                    <TableSkeleton rows={4} columns={5} />
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-navy/40">
                    {filter === "pending" ? "No student leave waiting for approval." : "No student leave yet."}
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-navy/6 last:border-0 align-top">
                  <td className="tc-primary px-4 py-3">
                    <div>
                      <Link to={`/admin/students/${r.student_id}`} className="font-semibold text-navy hover:text-gold-dark underline decoration-navy/25 underline-offset-2 whitespace-nowrap">
                        {r.applicant_name}
                      </Link>
                      <p className="text-xs text-navy/45 whitespace-nowrap">{r.class_code}</p>
                    </div>
                  </td>
                  <td data-label="Leave" className="px-4 py-3 text-navy/70 whitespace-nowrap">
                    <div>
                      {formatDate(r.from_date)}
                      {r.to_date !== r.from_date && <> – {formatDate(r.to_date)}</>}
                      <p className="text-xs text-navy/45">
                        {r.days} day{r.days === 1 ? "" : "s"} · {LEAVE_TYPE_LABELS[r.leave_type] || r.leave_type}
                      </p>
                    </div>
                  </td>
                  <td data-label="Reason" className="px-4 py-3 text-navy/60 min-w-[10rem]">
                    <p className="line-clamp-2">{r.reason}</p>
                  </td>
                  <td data-label="Sent by" className="px-4 py-3 min-w-[10rem]">
                    <div>
                      <p className="text-navy/80 whitespace-nowrap">{r.class_teacher_name || "Class teacher"}</p>
                      {r.teacher_remark && <p className="text-xs text-navy/55 mt-0.5">“{r.teacher_remark}”</p>}
                    </div>
                  </td>
                  <td className="tc-aside px-4 py-3">
                    {waiting(r) ? <Badge tone="gold">To approve</Badge> : <Badge tone={LEAVE_STATUS_TONE[r.status] || "navy"}>{r.status}</Badge>}
                  </td>
                  <td className="tc-full px-4 py-3">
                    {actions(r) || (
                      <div className="flex justify-end">
                        <button type="button" onClick={() => setViewing(r.id)} className={`${btn} text-navy hover:bg-navy/6 border border-navy/12`}>
                          <Icon name="Eye" size={14} /> View
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <LeaveViewDrawer requestId={viewing} onClose={() => setViewing(null)} actions={(d) => actions((requests || []).find((r) => r.id === d.id) || d, true)} />
    </div>
  );
}
