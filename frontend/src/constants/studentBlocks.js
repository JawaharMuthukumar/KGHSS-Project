/** Why a class teacher blocks a student's login (keys match the backend `student_blocks.reason`). */
export const BLOCK_REASONS = [
  { value: "tc", label: "TC taken" },
  { value: "long_absent", label: "Long absent" },
  { value: "other", label: "Other reason" },
];

export const BLOCK_STATUS = {
  pending: { label: "Blocked · waiting for HM", tone: "bg-amber-100 text-amber-800" },
  kept: { label: "Blocked by HM", tone: "bg-red-100 text-red-700" },
  unblocked: { label: "Unblocked by HM", tone: "bg-emerald-100 text-emerald-700" },
  cancelled: { label: "Cancelled by teacher", tone: "bg-navy/8 text-navy/70" },
  deleted: { label: "Deleted", tone: "bg-red-100 text-red-700" },
};
