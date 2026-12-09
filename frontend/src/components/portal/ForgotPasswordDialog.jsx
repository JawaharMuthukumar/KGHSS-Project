import { useState } from "react";
import Icon from "../ui/Icon";
import Banner from "./Banner";
import FormField, { inputClass } from "./FormField";
import OtpInput from "./OtpInput";
import { PasswordInput } from "./ChangePasswordDialog";
import { api, ApiError } from "../../lib/apiClient";
import Turnstile, { useTurnstile } from "../utility/Turnstile";

/**
 * HM / teacher login page "Forgot password?": the code goes to the email saved on the account,
 * then code + new password sets it — no current password needed.
 */
export default function ForgotPasswordDialog({ open, onClose, role, initialLogin = "", idLabel }) {
  const [step, setStep] = useState("ask"); // ask -> code -> done
  const [login, setLogin] = useState(initialLogin);
  const [sentTo, setSentTo] = useState("");
  const [form, setForm] = useState({ code: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const turnstile = useTurnstile(); // guards sending the email (first code and "send a new code")

  if (!open) return null;

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const close = () => {
    setStep("ask");
    setForm({ code: "", next: "", confirm: "" });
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

  const sendCode = () => {
    if (!turnstile.ready) return setError("Please wait for the security check to finish.");
    return run(async () => {
      try {
        const res = await api.post("/auth/forgot-password", { login: login.trim(), role, turnstile_token: turnstile.token || undefined });
        setSentTo(res.sent_to);
        setStep("code");
      } finally {
        turnstile.reset(); // each token works once
      }
    });
  };

  const submit = (e) => {
    e.preventDefault();
    if (step === "ask") return sendCode();
    if (form.next.length < 8) return setError("The new password must be at least 8 characters.");
    if (form.next !== form.confirm) return setError("The new passwords don't match.");
    return run(async () => {
      await api.post("/auth/reset-password", { login: login.trim(), role, code: form.code, new_password: form.next });
      setStep("done");
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="fp-title">
      <button type="button" aria-label="Close" onClick={busy ? undefined : close} className="absolute inset-0 bg-navy-dark/60" />
      <form onSubmit={submit} className="relative w-full max-w-md max-h-[90svh] overflow-y-auto rounded-2xl bg-white shadow-xl p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-full bg-gold/15 text-gold-dark shrink-0">
            <Icon name="Mail" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="fp-title" className="font-heading font-bold text-navy text-base">Forgot Password</h2>
            <p className="text-sm text-navy/60 mt-0.5">
              {step === "ask" && "We'll email a code to the address saved on your account."}
              {step === "code" && <>Code sent to <strong className="text-navy">{sentTo}</strong>. Check your inbox (and Spam).</>}
              {step === "done" && "Your password is changed."}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="text-navy/45 hover:text-navy">
            <Icon name="X" size={20} />
          </button>
        </div>

        {step === "ask" && (
          <FormField label={idLabel} htmlFor="fp-login" required>
            <input
              id="fp-login"
              type="text"
              required
              autoComplete="username"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              className={inputClass}
            />
          </FormField>
        )}
        {step === "ask" && <Turnstile turnstile={turnstile} action="forgot-password" />}

        {step === "code" && (
          <>
            <FormField label="Code from email" htmlFor="fp-code" required>
              <OtpInput id="fp-code" value={form.code} onChange={set("code")} />
            </FormField>
            <FormField label="New password" htmlFor="fp-new" required hint="At least 8 characters.">
              <PasswordInput id="fp-new" value={form.next} onChange={set("next")} autoComplete="new-password" />
            </FormField>
            <FormField label="Confirm new password" htmlFor="fp-confirm" required>
              <PasswordInput id="fp-confirm" value={form.confirm} onChange={set("confirm")} autoComplete="new-password" />
            </FormField>
            <Turnstile turnstile={turnstile} action="forgot-password" />
            <button type="button" onClick={sendCode} disabled={busy || !turnstile.ready} className="self-start text-sm font-semibold text-gold-dark hover:underline disabled:opacity-50">
              Didn't get it? Send a new code
            </button>
          </>
        )}

        {step === "done" && <Banner tone="success">Sign in with your new password.</Banner>}
        {error && <Banner tone="error">{error}</Banner>}

        <div className="flex gap-3 mt-1">
          {step === "done" ? (
            <button type="button" onClick={close} className="flex-1 py-2.5 rounded-full bg-gold text-navy-dark text-sm font-semibold hover:bg-gold-light transition-colors">
              Back to Sign In
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="flex-1 py-2.5 rounded-full border border-navy/15 text-sm font-semibold text-navy hover:bg-navy/5 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || (step === "ask" && !turnstile.ready)}
                className="flex-1 py-2.5 rounded-full bg-gold text-navy-dark text-sm font-semibold hover:bg-gold-light transition-colors disabled:opacity-50"
              >
                {busy ? "Please wait…" : step === "ask" ? "Send Code" : "Set Password"}
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
