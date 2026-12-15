import { useState } from "react";
import Icon from "../ui/Icon";
import ConfirmDialog from "./ConfirmDialog";
import Banner from "./Banner";
import { api, ApiError } from "../../lib/apiClient";

/**
 * HM: put a teacher's / student's password back to the school default (teacher 12345678, student = parent's mobile)
 * after a Yes / No check, then show the new password to pass on. The reset also lifts a wrong-password lock.
 */
export default function ResetPasswordButton({ path, name, defaultText }) {
  const [step, setStep] = useState(null); // null | "confirm" | "done"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const close = () => {
    setStep(null);
    setError("");
  };
  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      setResult(await api.post(path));
      setStep("done");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reset the password. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setStep("confirm")}
        className="flex items-center gap-1.5 text-sm font-semibold text-navy border border-navy/15 rounded-full px-4 py-2 hover:border-gold"
      >
        <Icon name="KeyRound" size={15} />
        Reset password
      </button>

      <ConfirmDialog
        open={step === "confirm"}
        title={`Reset ${name}'s password?`}
        message={
          <>
            <p>The password goes back to the school default: {defaultText}.</p>
            <p>If the account is locked after wrong passwords, it is unlocked too.</p>
          </>
        }
        confirmLabel="Yes, reset"
        busy={busy}
        onConfirm={reset}
        onCancel={close}
      >
        {error && <Banner tone="error">{error}</Banner>}
      </ConfirmDialog>

      <ConfirmDialog
        open={step === "done"}
        title="Password reset"
        message={<p>Tell {result?.full_name} the new password:</p>}
        confirmLabel="Done"
        cancelLabel="Close"
        onConfirm={close}
        onCancel={close}
      >
        {result && (
          <div className="rounded-xl bg-navy/[0.04] border border-navy/10 px-4 py-3 text-sm">
            <p className="text-navy/55">
              Sign-in ID: <span className="font-semibold text-navy">{result.username}</span>
            </p>
            <p className="text-navy/55 mt-1">
              New password: <span className="font-heading font-bold text-lg text-navy select-all">{result.password}</span>
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
