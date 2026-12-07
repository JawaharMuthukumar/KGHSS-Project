import Drawer from "../portal/Drawer";
import Badge from "../ui/Badge";
import Banner from "../portal/Banner";
import { ContentSkeleton } from "../ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { formatDate } from "../../utils/formatDate";
import { LEAVE_STATUS_TONE, LEAVE_TYPE_LABELS } from "./leaveConstants";

/**
 * The full leave letter, to read before verifying (class teacher) or approving (HM): who, class, dates, type, the
 * reason in full, the class teacher's note, and the same person's other leave this academic year.
 */
export default function LeaveViewDrawer({ requestId, onClose, actions }) {
  const { data, loading, error } = useApiResource(`/leave-requests/${requestId}`, { enabled: Boolean(requestId), deps: [requestId] });
  return (
    <Drawer open={Boolean(requestId)} onClose={onClose} title="Leave application">
      {error && <Banner tone="error">{error.message}</Banner>}
      {(loading || !data) && !error && <ContentSkeleton rows={5} />}
      {data && (
        <div className="flex flex-col gap-4 text-sm">
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2">
            <dt className="text-navy/50">Name</dt>
            <dd className="font-semibold text-navy">{data.applicant_name}</dd>
            {data.class_code && (
              <>
                <dt className="text-navy/50">Class</dt>
                <dd className="text-navy">
                  {data.class_code}
                  {data.registration_no ? ` · ${data.registration_no}` : ""}
                </dd>
              </>
            )}
            {data.class_teacher_name && (
              <>
                <dt className="text-navy/50">Class teacher</dt>
                <dd className="text-navy">{data.class_teacher_name}</dd>
              </>
            )}
            <dt className="text-navy/50">Leave type</dt>
            <dd className="text-navy">{LEAVE_TYPE_LABELS[data.leave_type] || data.leave_type}</dd>
            <dt className="text-navy/50">Dates</dt>
            <dd className="text-navy">
              {formatDate(data.from_date)}
              {data.to_date !== data.from_date && ` – ${formatDate(data.to_date)}`} · {data.days} day{data.days === 1 ? "" : "s"} (Mon–Fri)
            </dd>
            <dt className="text-navy/50">Applied on</dt>
            <dd className="text-navy">{formatDate(data.created_at)}</dd>
            <dt className="text-navy/50">Status</dt>
            <dd>
              <Badge tone={data.status === "pending" && data.forward_state ? "gold" : LEAVE_STATUS_TONE[data.status] || "navy"}>
                {data.status === "pending" ? (data.forward_state === "with_hm" ? "Sent to HM" : data.forward_state === "hm_replied" ? "HM replied" : "Pending") : data.status}
              </Badge>
            </dd>
          </dl>

          <div className="rounded-xl border border-navy/10 bg-navy/[0.02] p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-navy/45 mb-1">Reason</p>
            <p className="text-navy/85 whitespace-pre-line">{data.reason}</p>
          </div>
          {data.teacher_remark && (
            <div className="rounded-xl border border-teal/30 bg-teal/5 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal mb-1">Class teacher's note</p>
              <p className="text-navy/85 whitespace-pre-line">{data.teacher_remark}</p>
            </div>
          )}
          {data.decision_note && (
            <p className="text-xs text-navy/60 italic">Decision note: {data.decision_note}</p>
          )}

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-navy/45 mb-1.5">
              Other leave this year · {data.approved_days} approved day{data.approved_days === 1 ? "" : "s"}
            </p>
            {data.history.length === 0 ? (
              <p className="text-navy/50 text-xs">No other leave this academic year.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-navy/6 border border-navy/8 rounded-xl">
                {data.history.map((h) => (
                  <li key={h.id} className="px-3 py-2 flex items-center gap-2 text-xs">
                    <span className="text-navy whitespace-nowrap">
                      {formatDate(h.from_date)}
                      {h.to_date !== h.from_date && ` – ${formatDate(h.to_date)}`}
                    </span>
                    <span className="text-navy/50 truncate flex-1">{h.reason}</span>
                    <span className="text-navy/60">{h.days}d</span>
                    <Badge tone={LEAVE_STATUS_TONE[h.status] || "navy"}>{h.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {actions && <div className="flex flex-wrap gap-2 pt-2 border-t border-navy/8">{actions(data)}</div>}
        </div>
      )}
    </Drawer>
  );
}
