import { LANGUAGES, useT } from "./index";

/** English | தமிழ் segmented switch. `tone="dark"` on the navy login page, "light" in the portal menu. */
export default function LanguageSwitch({ tone = "light", className = "" }) {
  const { lang, setLanguage } = useT();
  const dark = tone === "dark";
  return (
    <div
      role="radiogroup"
      aria-label="Language / மொழி"
      className={`inline-flex rounded-full p-0.5 ${dark ? "bg-white/10 border border-white/15" : "bg-navy/[0.06] border border-navy/10"} ${className}`}
    >
      {LANGUAGES.map((l) => {
        const on = lang === l.code;
        return (
          <button
            key={l.code}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setLanguage(l.code)}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              on ? "bg-gold text-navy-dark" : dark ? "text-white/70 hover:text-white" : "text-navy/60 hover:text-navy"
            }`}
          >
            {l.label}
          </button>
        );
      })}
    </div>
  );
}
