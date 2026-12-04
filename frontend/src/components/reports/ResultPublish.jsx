import { useState } from "react";
import Icon from "../ui/Icon";
import ConfirmDialog from "../portal/ConfirmDialog";
import { api, ApiError } from "../../lib/apiClient";
import { useApiResource } from "../../hooks/useApiResource";
import { useToast } from "../ui/Toast";
import { formatDate } from "../../utils/formatDate";

/**
 * Class teacher publishes an exam's results to the class's students (My Results, report card, My Progress).
 * Until then only staff see the marks; saving marks and every staff report work as before.
 */
export default function ResultPublish({ classCode, term }) {
  const path = `/classes/${classCode}/exams/${encodeURIComponent(term)}/publish`;
  const { data, setData } = useApiResource(path, { deps: [path], enabled: Boolean(classCode && term) });
  const [confirm, setConfirm] = useState(null); // "publish" | "unpublish"
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (!data) return null;

  const act = async () => {
    setBusy(true);
    try {
      const res = await (confirm === "publish" ? api.post(path) : api.delete(path));
      setData(res);
      toast.success(confirm === "publish" ? `${term} results are now visible to students.` : `${term} results are hidden from students.`);
      setConfirm(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
      {data.published_at ? (
        <>
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full text-emerald-700 bg-emerald-50">
            <Icon name="Check" size={12} /> Published to students · {formatDate(data.published_at)}
          </span>
          <button
            type="button"
            onClick={() => setConfirm("unpublish")}
            className="text-xs font-semibold text-navy/55 hover:text-red-600 px-2.5 py-1.5 rounded-full"
          >
            Unpublish
          </button>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full text-navy/60 bg-navy/[0.05]">
            <Icon name="EyeOff" size={12} /> Students can't see {term} yet
          </span>
          <button
            type="button"
            disabled={!data.has_marks}
            title={data.has_marks ? undefined : `No marks entered for ${term} yet`}
            onClick={() => setConfirm("publish")}
            className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-1.5 rounded-full hover:bg-gold-light disabled:opacity-50"
          >
            <Icon name="Send" size={13} /> Publish to students
          </button>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === "publish" ? `Publish ${term} results?` : `Unpublish ${term} results?`}
        message={
          confirm === "publish"
            ? `Students of ${classCode} (and their parents) will see the ${term} marks, report card and progress in the portal, and get a notification.`
            : `Students of ${classCode} will no longer see the ${term} results until you publish again.`
        }
        confirmLabel={confirm === "publish" ? "Yes, publish" : "Yes, unpublish"}
        danger={confirm === "unpublish"}
        busy={busy}
        onConfirm={act}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
