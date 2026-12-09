import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import ta from "./ta";

/**
 * English / Tamil for the student side (student login page + student portal). Teachers and the HM always see English.
 *
 * The English text itself is the key: t("Homework") → "வீட்டுப்பாடம்" in Tamil, and any text missing from ta.js
 * simply stays in English. "{name}" placeholders are filled from `vars`: t("Submit by {date}", { date }).
 * Only the screen's own words are translated — what teachers / the HM type (homework, notices, messages) and names
 * are shown exactly as written.
 *
 * The choice is saved on the device (localStorage `ghss_lang`); default English. It applies only while a page that
 * opted in with useStudentLanguage() is open, so shared components stay English in the teacher / HM portals.
 */
const KEY = "ghss_lang";
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "ta", label: "தமிழ்" },
];

function readSaved() {
  try {
    return localStorage.getItem(KEY) === "ta" ? "ta" : "en";
  } catch {
    return "en";
  }
}

let saved = readSaved();
let scopes = 0; // mounted student pages
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The language in use right now: the saved choice on student pages, English everywhere else. */
export const activeLanguage = () => (scopes > 0 ? saved : "en");

export function setLanguage(code) {
  saved = code === "ta" ? "ta" : "en";
  try {
    localStorage.setItem(KEY, saved);
  } catch {
    // Storage blocked (private mode): the choice lasts for this visit only.
  }
  emit();
}

function fill(text, vars) {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)) : text;
}

/** Translate outside React (toasts, helpers). */
export function translate(text, vars, lang = activeLanguage()) {
  if (text == null) return text;
  return fill(lang === "ta" ? ta[text] ?? text : text, vars);
}

/** Student login page + student portal call this once: the saved language applies while they are open. */
export function useStudentLanguage(enabled = true) {
  useLayoutEffect(() => {
    if (!enabled) return undefined;
    scopes += 1;
    document.documentElement.lang = saved;
    emit();
    return () => {
      scopes -= 1;
      document.documentElement.lang = scopes > 0 ? saved : "en";
      emit();
    };
  }, [enabled]);
}

/** { t, lang, setLanguage } — re-renders when the language changes. */
export function useT() {
  const lang = useSyncExternalStore(subscribe, activeLanguage, () => "en");
  const t = useCallback((text, vars) => translate(text, vars, lang), [lang]);
  return { t, lang, setLanguage };
}

// Messages the server sends (login, password…) — fixed sentences are in ta.js; these carry a number.
const SERVER_PATTERNS = [
  [/^Invalid username or password\. (\d+) tr(?:y|ies) left before the account is locked for (\d+) minutes\.$/,
    (m) => translate("Invalid username or password. {n} tries left before the account is locked for {mins} minutes.", { n: m[1], mins: m[2] })],
  [/^Too many wrong passwords\. This account is locked — try again in (\d+) minutes?\.$/,
    (m) => translate("Too many wrong passwords. This account is locked — try again in {n} minutes.", { n: m[1] })],
];

/** A server / error message in the active language (unknown ones stay as they are). */
export function translateMessage(message) {
  if (!message || activeLanguage() !== "ta") return message;
  if (ta[message]) return ta[message];
  for (const [re, build] of SERVER_PATTERNS) {
    const m = message.match(re);
    if (m) return build(m);
  }
  return message;
}
