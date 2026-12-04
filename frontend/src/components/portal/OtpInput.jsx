import { inputClass } from "./FormField";

/** 6-digit code box for codes mailed by the portal (digits only, phone number pad). */
export default function OtpInput({ id, value, onChange }) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      required
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      placeholder="6-digit code"
      className={`${inputClass} tracking-[0.4em] font-semibold`}
    />
  );
}
