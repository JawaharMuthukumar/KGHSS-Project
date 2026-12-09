import { useState } from "react";
import Icon from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { ApiError } from "../../lib/apiClient";
import { viewFile } from "../../lib/pdf";
import { formatDate } from "../../utils/formatDate";
import { translateMessage, useT } from "../../i18n";

export const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * A homework's attached images / PDFs as chips: tap to view (inside the portal, never downloaded). Files are kept
 * until the day after the submit date (at least 2 days); after that the chip says it was removed (the text stays).
 */
export default function HomeworkFiles({ files, basePath = "/homework/files", removedText = "removed after the submit date" }) {
  const { t } = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  if (!files?.length) return null;

  const open = async (f) => {
    setBusy(f.id);
    try {
      await viewFile(`${basePath}/${f.id}`, { name: f.name, mime: f.mime });
    } catch (err) {
      toast.error?.(err instanceof ApiError ? translateMessage(err.message) : t("Could not open the file."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {files.map((f) =>
        f.removed ? (
          <span key={f.id} title={t("Removed on {date}", { date: formatDate(f.removed_at) })} className="inline-flex items-center gap-1 text-[11px] text-navy/40 border border-dashed border-navy/15 rounded-full px-2.5 py-1">
            <Icon name="ClipboardX" size={12} /> {f.name} · {t(removedText)}
          </span>
        ) : (
          <button
            key={f.id}
            type="button"
            disabled={busy === f.id}
            onClick={() => open(f)}
            title={t("View · kept until {date}", { date: formatDate(f.expires_at) })}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-navy border border-navy/15 rounded-full px-2.5 py-1 hover:border-gold hover:bg-gold/10 disabled:opacity-60 max-w-full"
          >
            <Icon name={f.mime === "application/pdf" ? "FileText" : "Images"} size={12} className="shrink-0" />
            <span className="truncate max-w-[14rem]">{f.name}</span>
            <span className="font-normal text-navy/45 shrink-0">{kb(f.size)}</span>
          </button>
        )
      )}
    </div>
  );
}
