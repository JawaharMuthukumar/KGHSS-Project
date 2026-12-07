import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { isChunkLoadError, reloadOnce } from "../../utils/chunkReload";

/* global __BUILD_ID__ */
const CHECK_EVERY_MS = 5 * 60 * 1000;
const LONG_AWAY_MS = 30 * 60 * 1000;

async function newerBuildDeployed() {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    const { build } = await res.json();
    return Boolean(build) && build !== __BUILD_ID__;
  } catch {
    return false; // offline etc.
  }
}

/**
 * Keeps an open app (phones leave it open for days) on the latest deploy without losing unsaved work:
 * - a page/PDF-viewer file of the old version is gone after a deploy → reload straight away;
 * - a newer version is found (every 5 min / when the app comes back to the front) → reload on the next page
 *   change, or at once if the app was away for 30+ minutes.
 */
export default function AppUpdater() {
  const location = useLocation();
  const updateReady = useRef(false);
  const firstRender = useRef(true);

  useEffect(() => {
    if (import.meta.env.DEV) return undefined;
    const onPreloadError = (event) => {
      event.preventDefault();
      reloadOnce();
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    // A lazy page whose file is gone after a deploy fails as an unhandled import error (Vercel serves index.html)
    const onRejection = (event) => {
      if (isChunkLoadError(event.reason)) reloadOnce();
    };
    window.addEventListener("unhandledrejection", onRejection);

    const check = async () => {
      if (!updateReady.current && (await newerBuildDeployed())) updateReady.current = true;
    };
    let hiddenAt = 0;
    const onVisibility = async () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      await check();
      if (updateReady.current && hiddenAt && Date.now() - hiddenAt >= LONG_AWAY_MS) reloadOnce();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setInterval(check, CHECK_EVERY_MS);
    check();
    return () => {
      window.removeEventListener("vite:preloadError", onPreloadError);
      window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(timer);
    };
  }, []);

  // Moving to another page is a safe moment: nothing typed on the old page is lost.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (updateReady.current) reloadOnce();
  }, [location.pathname]);

  return null;
}
