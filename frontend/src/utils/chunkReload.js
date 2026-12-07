const RELOAD_KEY = "kghss.reloadedAt";

/** Reload at most once a minute, so a broken deploy can never cause a reload loop. Returns false when skipped. */
export function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60 * 1000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // storage blocked: still reload
  }
  window.location.reload();
  return true;
}

/** The error a lazy file (page, PDF viewer, pdf.js) gives when it is gone after a deploy. Vercel answers a missing
 * file with the app's index.html, so the browser reports a MIME / module-script failure rather than a 404. */
export function isChunkLoadError(err) {
  const text = `${err?.name || ""} ${err?.message || err || ""}`;
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch dynamically|MIME type|ChunkLoadError|Unable to preload/i.test(text);
}

/** `import()` that reloads the app (to the new version) instead of failing when the file was replaced by a deploy. */
export function loadChunk(loader) {
  return loader().catch((err) => {
    if (isChunkLoadError(err) && reloadOnce()) return new Promise(() => {}); // the page is reloading
    throw err;
  });
}
