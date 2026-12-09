// Certificate request flow: pending (class teacher verifies) -> approved (verified, with the HM to approve) -> ready
// (HM approved and printed it; collect from the HM's office). Either can reject. Students never download certificates.
export const CERT_STATUS = {
  pending: { label: "With class teacher (to verify)", tone: "navy" },
  approved: { label: "Verified — with Head Master", tone: "gold" },
  ready: { label: "Ready to collect", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
};

export const certStatus = (status) => CERT_STATUS[status] || { label: status, tone: "navy" };

const same = (text) => text;

/** "bonafide" -> "Bonafide" (or its translation when `t` is given). */
export const certTypeLabel = (type, t = same) => (type ? t(type.charAt(0).toUpperCase() + type.slice(1)) : "");

/** The message a student sees under each request (`t` translates it on the student side). */
export function studentCertMessage(r, t = same) {
  if (r.status === "pending") return t("Waiting for your class teacher to verify it.");
  if (r.status === "approved") return t("Verified by your class teacher — with the Head Master for approval.");
  if (r.status === "ready") return t("Approved and printed by the Head Master — collect it from the Head Master's office.");
  if (r.status === "rejected") return r.decided_by_role === "admin" ? t("Rejected by the Head Master.") : t("Rejected by your class teacher.");
  return "";
}
