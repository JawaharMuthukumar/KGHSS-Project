import { useState } from "react";
import Icon from "../ui/Icon";
import Banner from "./Banner";
import FormField, { inputClass } from "./FormField";
import OtpInput from "./OtpInput";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../ui/Toast";
import { api, ApiError } from "../../lib/apiClient";

/**
 * HM / teacher email for "Forgot password?" codes. The address is saved only after the code mailed
 * to it is entered, so a typo can't lock anyone out. `required` (no email yet): it can't be closed.
 */
export default function EmailDialog({ open, onClose, required = false }) {
  const { user, updateUser, logout } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState("email"); // email -> code
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const close = () => {
    if (required) return;
    setStep("email");
    setEmail("");
    setCode("");
    setError("");
    onClose();
  };

  const run = async (fn) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      await api.post("/auth/email/send-code", { email: email.trim() });
      setCode("");
      setStep("code");
    });

  const submit = (e) => {
    e.preventDefault();
    if (step === "email") return sendCode();
    return run(async () => {
      const res = await api.post("/auth/email/verify", { email: email.trim(), code });
      if (res?.user) updateUser({ ...user, ...res.user });
      toast.success("Email saved. Use “Forgot password?” on the login page if you ever forget your password.");
      setStep("email");
      setEmail("");
      setCode("");
      onClose?.();
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="em-title">
      <button type="button" aria-label="Close" onClick={busy ? undefined : close} className="absolute inset-0 bg-navy-dark/50 cursor-default" />
      <form onSubmit={submit} className="relative w-full max-w-md max-h-[90svh] overflow-y-auto rounded-2xl bg-white shadow-xl p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-full bg-gold/15 text-gold-dark shrink-0">
            <Icon name="Mail" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="em-title" className="font-heading font-bold text-navy text-base">{required ? "Add Your Email" : "My Email"}</h2>
            <p className="text-sm text-navy/60 mt-0.5">
              {step === "email" &&
                (required
                  ? "Please add your email. If you forget your password, a reset code is sent here."
                  : user?.email
                    ? <>Now: <strong className="text-navy">{user.email}</strong></>
                    : "Password reset codes are sent to this email.")}
              {step === "code" && <>Code sent to <strong className="text-navy">{email.trim()}</strong>. Check your inbox (and Spam).</>}
            </p>
          </div>
          {!required && (
            <button type="button" onClick={close} aria-label="Close" className="text-navy/45 hover:text-navy">
              <Icon name="X" size={20} />
            </button>
          )}
        </div>

        {step === "email" ? (
          <FormField label={user?.email && !required ? "New email" : "Email"} htmlFor="em-email" required>
            <input
              id="em-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              className={inputClass}
            />
          </FormField>
        ) : (
          <>
            <FormField label="Code from email" htmlFor="em-code" required>
              <OtpInput id="em-code" value={code} onChange={setCode} />
            </FormField>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <button type="button" onClick={sendCode} disabled={busy} className="text-sm font-semibold text-gold-dark hover:underline disabled:opacity-50">
                Send a new code
              </button>
              <button type="button" onClick={() => { setStep("email"); setError(""); }} disabled={busy} className="text-sm font-semibold text-navy/60 hover:underline disabled:opacity-50">
                Change email
              </button>
            </div>
          </>
        )}

        {error && <Banner tone="error">{error}</Banner>}

        <div className="flex gap-3 mt-1">
          <button
            type="button"
            onClick={required ? logout : close}
            disabled={busy}
            className="flex-1 py-2.5 rounded-full border border-navy/15 text-sm font-semibold text-navy hover:bg-navy/5 disabled:opacity-50"
          >
            {required ? "Sign out" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="flex-1 py-2.5 rounded-full bg-gold text-navy-dark text-sm font-semibold hover:bg-gold-light transition-colors disabled:opacity-50"
          >
            {busy ? "Please wait…" : step === "email" ? "Send Code" : "Save Email"}
          </button>
        </div>
      </form>
    </div>
  );
}
