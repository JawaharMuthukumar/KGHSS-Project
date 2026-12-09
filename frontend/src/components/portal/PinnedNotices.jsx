import { useState } from "react";
import Icon from "../ui/Icon";
import NoticeAuthor from "./NoticeAuthor";
import { NoticeFiles } from "../notices/NoticeAttach";
import { useApiResource } from "../../hooks/useApiResource";
import { api } from "../../lib/apiClient";
import { formatDay } from "../../utils/formatDate";
import { useT } from "../../i18n";

/**
 * Dashboard alerts for new notices (HM → teachers, HM / teachers → students). Each stays on the dashboard until the
 * user closes it; closing is remembered on the server, so it stays closed on every device. The notice itself is
 * still in the Notices page.
 */
export default function PinnedNotices() {
  const { t } = useT();
  const { data, reload } = useApiResource("/portal/notices/pinned", { live: "notices" });
  const [closing, setClosing] = useState(() => new Set());
  const shown = (data || []).filter((n) => !closing.has(n.id));
  if (!shown.length) return null;

  const close = async (id) => {
    setClosing((s) => new Set(s).add(id));
    try {
      await api.post(`/portal/notices/${id}/dismiss`);
    } finally {
      reload();
    }
  };

  return (
    <div className="flex flex-col gap-3 mb-5" aria-label={t("New notices")}>
      {shown.map((n) => (
        <div key={n.id} role="alert" className="relative rounded-2xl border border-amber-300 bg-amber-50 pl-4 pr-12 py-3.5 shadow-sm">
          <div className="flex items-center gap-2 mb-1">
            <Icon name="Bell" size={16} className="text-amber-700 shrink-0" />
            <p className="font-semibold text-navy text-sm">{n.title}</p>
          </div>
          <p className="text-sm text-navy/75 whitespace-pre-line">{n.body}</p>
          <NoticeFiles files={n.files} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
            <NoticeAuthor notice={n} />
            <span className="text-xs text-navy/45">{formatDay(n.created_at)}</span>
          </div>
          <button
            type="button"
            onClick={() => close(n.id)}
            aria-label={`${t("Close")}: ${n.title}`}
            title={t("Close")}
            className="absolute top-2.5 right-2.5 flex items-center justify-center w-8 h-8 rounded-full text-navy/60 hover:bg-amber-100 hover:text-navy"
          >
            <Icon name="X" size={17} />
          </button>
        </div>
      ))}
    </div>
  );
}
