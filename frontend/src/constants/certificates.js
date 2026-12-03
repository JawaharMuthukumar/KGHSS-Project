// Certificate request flow: pending (class teacher verifies) -> approved (verified, with the HM to approve) -> ready
// (HM approved and printed it; collect from the HM's office). Either can reject. Students never download certificates.
export const CERT_STATUS = {
  pending: { label: "With class teacher (to verify)", tone: "navy" },
  approved: { label: "Verified — with Head Master", tone: "gold" },
  ready: { label: "Ready to collect", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
};

export const certStatus = (status) => CERT_STATUS[status] || { label: status, tone: "navy" };

/** The message a student sees under each request. */
export function studentCertMessage(r) {
  if (r.status === "pending") return "Waiting for your class teacher to verify it.";
  if (r.status === "approved") return "Verified by your class teacher — with the Head Master for approval.";
  if (r.status === "ready") return "Approved and printed by the Head Master — collect it from the Head Master's office.";
  if (r.status === "rejected") return `Rejected by ${r.decided_by_role === "admin" ? "the Head Master" : "your class teacher"}.`;
  return "";
}
