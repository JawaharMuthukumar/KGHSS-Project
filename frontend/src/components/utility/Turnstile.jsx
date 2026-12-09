import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";

/**
 * Cloudflare Turnstile bot check for the sign-in, forgot-password and contact forms.
 * The form sends `token` as `turnstile_token`; the backend confirms it with Cloudflare.
 * A token works once, so call `reset()` after every submit (success or error).
 * Without VITE_TURNSTILE_SITE_KEY the check is off and `ready` is always true.
 */
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let loader = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve(window.turnstile);
      script.onerror = () => {
        loader = null; // let the next attempt try again
        script.remove();
        reject(new Error("Turnstile script failed to load"));
      };
      document.head.appendChild(script);
    });
  }
  return loader;
}

export function useTurnstile() {
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const widgetId = useRef(null);

  const reset = useCallback(() => {
    setToken("");
    if (widgetId.current != null && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);
  // Script or widget failed: draw it again from scratch.
  const retry = useCallback(() => {
    setFailed(false);
    setToken("");
    setAttempt((n) => n + 1);
  }, []);

  return { enabled: Boolean(SITE_KEY), token, ready: !SITE_KEY || Boolean(token), reset, retry, failed, setFailed, setToken, widgetId, attempt };
}

/** The widget box. `theme`: "dark" on the navy login pages, "light" on white cards. */
export default function Turnstile({ turnstile, theme = "light", action, className = "" }) {
  const box = useRef(null);
  const { t } = useT();
  const { enabled, setToken, setFailed, widgetId, attempt, failed, retry } = turnstile;

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !box.current) return;
        widgetId.current = ts.render(box.current, {
          sitekey: SITE_KEY,
          theme,
          action,
          size: "flexible",
          callback: (token) => setToken(token),
          "expired-callback": () => setToken(""),
          "error-callback": () => {
            setToken("");
            setFailed(true);
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (widgetId.current != null && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [enabled, theme, action, attempt, setToken, setFailed, widgetId]);

  if (!enabled) return null;
  const dark = theme === "dark";
  return (
    <div className={className}>
      <div ref={box} className="min-h-[65px]" />
      {failed && (
        <p className={`text-xs mt-1.5 ${dark ? "text-red-300" : "text-red-600"}`}>
          {t("The security check could not load. Check your internet and")}{" "}
          <button type="button" onClick={retry} className="font-semibold underline">
            {t("try again")}
          </button>
        </p>
      )}
    </div>
  );
}
