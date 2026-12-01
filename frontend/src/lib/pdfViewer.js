import { printPdfBlob, renderPages } from "./pdfPrint";

/**
 * Show a PDF inside the portal on a phone — no download. Phone browsers can't display a PDF in the page, so each
 * page is drawn with pdf.js (the same lazy chunk printing uses) into a full-screen layer with Print and Close.
 * The phone's Back button closes it too.
 */
export async function showPdfBlob(blob, title = "Document") {
  document.getElementById("pdf-viewer")?.remove();
  const root = document.createElement("div");
  root.id = "pdf-viewer";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", title);
  root.style.cssText = "position:fixed;inset:0;z-index:80;display:flex;flex-direction:column;background:#1f2933;";
  root.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));background:#06364a;color:#fff;">
      <span style="flex:1;min-width:0;font:600 14px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
      <button type="button" data-act="print" style="font:600 13px system-ui,sans-serif;background:#c9a45c;color:#06364a;border:0;border-radius:999px;padding:8px 14px;">Print</button>
      <button type="button" data-act="close" aria-label="Close" style="font:600 13px system-ui,sans-serif;background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:999px;padding:8px 14px;">Close</button>
    </div>
    <div data-pages style="flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px;display:flex;flex-direction:column;align-items:center;gap:10px;">
      <p data-status style="color:#cbd5e1;font:14px system-ui,sans-serif;margin:40px 0;">Opening…</p>
      <p style="color:#94a3b8;font:12px system-ui,sans-serif;margin:0 0 8px;">Tap a page to zoom in</p>
    </div>`;
  root.querySelector("span").textContent = title;
  document.body.appendChild(root);
  document.body.style.overflow = "hidden";

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.remove();
    document.body.style.overflow = "";
    window.removeEventListener("popstate", onBack);
  };
  const onBack = () => close();
  history.pushState({ pdfViewer: true }, "");
  window.addEventListener("popstate", onBack);
  root.querySelector('[data-act="close"]').onclick = () => (history.state?.pdfViewer ? history.back() : close());
  root.querySelector('[data-act="print"]').onclick = () => printPdfBlob(blob);

  const list = root.querySelector("[data-pages]");
  const status = root.querySelector("[data-status]");
  try {
    await renderPages(blob, {
      scale: 1.6,
      onPage: (src, n, total) => {
        if (closed) return;
        status.textContent = n < total ? `Page ${n} of ${total}…` : "";
        const img = document.createElement("img");
        img.src = src;
        img.alt = `Page ${n}`;
        img.style.cssText = "width:100%;max-width:900px;height:auto;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.4);flex-shrink:0;";
        // Tap a page to zoom it to twice the width (scroll sideways to read), tap again for the whole page
        img.onclick = () => {
          const zoomed = img.dataset.zoom === "1";
          img.dataset.zoom = zoomed ? "" : "1";
          img.style.width = zoomed ? "100%" : "200%";
          img.style.maxWidth = zoomed ? "900px" : "none";
          list.style.alignItems = list.querySelector('img[data-zoom="1"]') ? "flex-start" : "center";
        };
        list.insertBefore(img, status);
      },
    });
    status.remove();
  } catch {
    status.textContent = "This PDF could not be shown. Please try again.";
  }
}

/** Show an image (homework photo) full-screen inside the portal on a phone — no download. Tap to zoom. */
export function showImageBlob(blob, title = "Image") {
  document.getElementById("pdf-viewer")?.remove();
  const url = URL.createObjectURL(blob);
  const root = document.createElement("div");
  root.id = "pdf-viewer";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", title);
  root.style.cssText = "position:fixed;inset:0;z-index:80;display:flex;flex-direction:column;background:#1f2933;";
  root.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));background:#06364a;color:#fff;">
      <span style="flex:1;min-width:0;font:600 14px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
      <button type="button" data-act="close" aria-label="Close" style="font:600 13px system-ui,sans-serif;background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:999px;padding:8px 14px;">Close</button>
    </div>
    <div data-pages style="flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:10px;display:flex;flex-direction:column;align-items:center;">
      <img alt="" style="width:100%;max-width:900px;height:auto;background:#fff;flex-shrink:0;" />
    </div>`;
  root.querySelector("span").textContent = title;
  const img = root.querySelector("img");
  img.src = url;
  img.alt = title;
  img.onclick = () => {
    const zoomed = img.dataset.zoom === "1";
    img.dataset.zoom = zoomed ? "" : "1";
    img.style.width = zoomed ? "100%" : "200%";
    img.style.maxWidth = zoomed ? "900px" : "none";
    root.querySelector("[data-pages]").style.alignItems = zoomed ? "center" : "flex-start";
  };
  document.body.appendChild(root);
  document.body.style.overflow = "hidden";
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.remove();
    document.body.style.overflow = "";
    URL.revokeObjectURL(url);
    window.removeEventListener("popstate", close);
  };
  history.pushState({ pdfViewer: true }, "");
  window.addEventListener("popstate", close);
  root.querySelector('[data-act="close"]').onclick = () => (history.state?.pdfViewer ? history.back() : close());
}
