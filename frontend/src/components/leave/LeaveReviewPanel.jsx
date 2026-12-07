import { useState } from "react";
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
  { id: "pending", label: "Pending" },
  { id: "all", label: "All" },
];

const btn = "flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap disabled:opacity-60";

/**
 * Leave requests to act on: View, Approve or Reject. `verifier` (class teacher, their class's student leave) can also
 * Send to HM with a remark for the few that need the HM; while it is with the HM the teacher waits for the reply.
 */
export default function LeaveReviewPanel({ showClass = false, verifier = false, emptyText = "No leave requests." }) {
  const { data: requests, loading, error, reload } = useApiResource("/leave-requests", { query: { scope: "review" }, live: "leave" });
  const [filter, setFilter] = useState("pending");
  const [busyId, setBusyId] = useState(null);
  const [mode, setMode] = useState(null); // { id, kind: "reject" | "verify" }
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState(null);
  const [actionError, setActionError] = useState("");

  const run = async (id, fn) => {
    setBusyId(id);
    setActionError("");
    try {
      await fn();
      setMode(null);
      setNote("");
      setViewing(null);
      reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not update this request. Please try again.");
    } finally {
      setBusyId(null);
    }
  };
  const decide = (id, approve, text) => run(id, () => api.patch(`/leave-requests/${id}`, { approve, note: text || undefined }));
  const verify = (id, text) => run(id, () => api.post(`/leave-requests/${id}/forward`, { remark: text || "" }));

  // A class teacher's "pending" leaves out the ones sent to the HM until the HM replies
  const waiting = (r) => r.status === "pending" && !(verifier && r.forward_state === "with_hm");
  const rows = (requests || []).filter((r) => filter === "all" || waiting(r));
  const pendingCount = (requests || []).filter(waiting).length;

  const statusBadge = (r) => {
    if (r.status === "pending" && r.forward_state === "with_hm") return <Badge tone="gold">Sent to HM</Badge>;
    if (r.status === "pending" && r.forward_state === "hm_replied") return <Badge tone="gold">HM replied</Badge>;
    if (r.status === "pending") return <Badge tone="navy">Pending</Badge>;
    return <Badge tone={LEAVE_STATUS_TONE[r.status] || "navy"}>{r.status}</Badge>;
  };

  const actions = (r, inDrawer = false) => {
    if (!waiting(r)) return null;
    const busy = busyId === r.id;
    if (mode?.id === r.id) {
      const isVerify = mode.kind === "verify";
      return (
        <div className="flex flex-col items-end gap-2 min-w-[15rem] w-full">
          <textarea
            autoFocus
            rows={2}
            maxLength={1000}
            placeholder={isVerify ? "Remark for the HM — e.g. already took 8 days leave" : "Reason (optional, shown to the applicant)"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={inputClass + " text-xs py-1.5"}
          />
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode(null)} className={`${btn} text-navy/60 hover:bg-navy/6`}>
              Back
            </button>
            {isVerify ? (
              <button type="button" disabled={busy} onClick={() => verify(r.id, note.trim())} className={`${btn} text-navy-dark bg-gold hover:bg-gold-light`}>
                <Icon name="Send" size={13} /> Send to HM
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => decide(r.id, false, note.trim())} className={`${btn} text-white bg-red-600 hover:bg-red-700`}>
                Confirm reject
              </button>
            )}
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
        {verifier && r.forward_state !== "hm_replied" && (
          <button type="button" disabled={busy} onClick={() => { setMode({ id: r.id, kind: "verify" }); setNote(""); }} className={`${btn} text-gold-dark hover:bg-gold/10`}>
            <Icon name="Send" size={14} /> Send to HM
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => { setMode({ id: r.id, kind: "reject" }); setNote(""); }} className={`${btn} text-red-600 hover:bg-red-50`}>
          <Icon name="X" size={14} /> Reject
        </button>
      </div>
    );
  };

  return (
    <div>
      {verifier && (
        <p className="text-xs text-navy/55 mb-3">
          You approve or reject your class's leave letters. Only when the HM needs to see one, use <strong>Send to HM</strong> with a remark — you decide
          after the HM replies.
        </p>
      )}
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
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3 text-center">Days</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="p-0">
                    <TableSkeleton rows={5} columns={6} />
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-navy/40">{emptyText}</td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-navy/6 last:border-0 align-top">
                  <td className="tc-primary px-4 py-3">
                    <div>
                      <p className="font-medium text-navy whitespace-nowrap">{r.applicant_name}</p>
                      <p className="text-xs text-navy/45 whitespace-nowrap">
                        {r.applicant_username}
                        {showClass && r.class_code && ` · ${r.class_code}`}
                      </p>
                    </div>
                  </td>
                  <td data-label="Type" className="px-4 py-3 text-navy/70 whitespace-nowrap">{LEAVE_TYPE_LABELS[r.leave_type] || r.leave_type}</td>
                  <td data-label="Dates" className="px-4 py-3 text-navy/70 whitespace-nowrap">
                    {formatDate(r.from_date)}
                    {r.to_date !== r.from_date && <> – {formatDate(r.to_date)}</>}
                  </td>
                  <td data-label="Days" className="px-4 py-3 text-center text-navy/70">{r.days}</td>
                  <td data-label="Reason" className="px-4 py-3 text-navy/60 min-w-[12rem]">
                    <div>
                      <p className="line-clamp-2">{r.reason}</p>
                      {r.teacher_remark && <p className="text-xs text-navy/55 mt-1">Your remark to HM: {r.teacher_remark}</p>}
                      {r.hm_remark && <p className="text-xs text-gold-dark mt-0.5">HM replied: {r.hm_remark}</p>}
                      {r.decision_note && <p className="text-xs italic text-navy/50 mt-0.5">Decision note: {r.decision_note}</p>}
                    </div>
                  </td>
                  <td className="tc-aside px-4 py-3">{statusBadge(r)}</td>
                  <td className="tc-full pt-1 px-4 py-3">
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
