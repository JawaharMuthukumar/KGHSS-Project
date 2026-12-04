import { useEffect, useState } from "react";
import ConfirmDialog from "../portal/ConfirmDialog";
import { inputClass } from "../portal/FormField";
import { BLOCK_REASONS } from "../../constants/studentBlocks";
import { api, ApiError } from "../../lib/apiClient";
import { useToast } from "../ui/Toast";

/** Class teacher blocks a student's login with a reason; the HM then keeps the block, unblocks or deletes. */
export default function BlockStudentDialog({ student, onClose, onDone }) {
  const [reason, setReason] = useState("tc");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setReason("tc");
    setNote("");
  }, [student]);

  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/students/${student.id}/block`, { reason, note: note.trim() || null });
      toast.success(`${student.full_name} is blocked. The HM will decide.`);
      onDone?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not block this student.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={Boolean(student)}
      danger
      title={`Block ${student?.full_name || ""}?`}
      message={
        <>
          <p>The student cannot log in from now. The HM decides whether to keep the block, unblock, or delete the student.</p>
          <p>You can cancel the block until the HM decides.</p>
        </>
      }
      confirmLabel="Block student"
      cancelLabel="Cancel"
      busy={busy}
      confirmDisabled={reason === "other" && !note.trim()}
      onConfirm={submit}
      onCancel={onClose}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-navy/50 mb-1">Reason</legend>
        {BLOCK_REASONS.map((r) => (
          <label key={r.value} className="flex items-center gap-2 text-sm text-navy cursor-pointer">
            <input type="radio" name="block_reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-gold" />
            {r.label}
          </label>
        ))}
      </fieldset>
      <textarea
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={reason === "other" ? "Write the reason (required)" : "Note for the HM (optional)"}
        className={`${inputClass} mt-3`}
      />
    </ConfirmDialog>
  );
}
