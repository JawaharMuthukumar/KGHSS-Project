import { useRef, useState } from "react";
import Icon from "../ui/Icon";
import HomeworkFiles from "../homework/HomeworkFiles";
import { api, ApiError } from "../../lib/apiClient";
import { compressImage } from "../../lib/compressImage";
import { kb } from "../homework/HomeworkFiles";

export const NOTICE_MAX_FILES = 3;

/**
 * Attach images / PDFs (e.g. an exam timetable) to a portal notice: each file is uploaded at once (phone photos over
 * 2 MB are shrunk first) and `onChange` gets the list; the notice is then sent with their ids. Files go after 5 days.
 */
export default function NoticeAttach({ files, onChange, onError }) {
  const input = useRef(null);
  const [uploading, setUploading] = useState(false);

  const attach = async (picked) => {
    setUploading(true);
    onError?.("");
    const problems = [];
    let list = files;
    for (const original of picked) {
      if (list.length >= NOTICE_MAX_FILES) {
        problems.push(`At most ${NOTICE_MAX_FILES} files per notice`);
        break;
      }
      try {
        const file = await compressImage(original);
        if (file.size > 2 * 1024 * 1024) {
          problems.push(`${original.name}: must be 2 MB or smaller`);
          continue;
        }
        const form = new FormData();
        form.append("file", file);
        const saved = await api.postForm("/notices/files", form);
        list = [...list, saved];
        onChange(list);
      } catch (err) {
        problems.push(err instanceof ApiError ? err.message : `${original.name}: could not upload`);
      }
    }
    if (problems.length) onError?.(problems.join(" · "));
    setUploading(false);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={uploading || files.length >= NOTICE_MAX_FILES}
          onClick={() => input.current?.click()}
          className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3.5 py-2 rounded-full hover:border-gold disabled:opacity-60"
        >
          <Icon name={uploading ? "Loader2" : "Upload"} size={14} className={uploading ? "animate-spin" : ""} />
          {uploading ? "Uploading…" : "Attach image / PDF"}
        </button>
        <span className="text-xs text-navy/45">Up to {NOTICE_MAX_FILES} files, 2 MB each · files are removed after 5 days (the notice text stays)</span>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          attach([...e.target.files]);
          e.target.value = "";
        }}
      />
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 mt-2">
          {files.map((f) => (
            <li key={f.id} className="inline-flex items-center gap-1 text-xs bg-navy/5 text-navy rounded-full pl-2.5 pr-1 py-1">
              <Icon name={f.mime === "application/pdf" ? "FileText" : "Images"} size={12} />
              <span className="truncate max-w-[12rem]">{f.name}</span>
              {f.size != null && <span className="text-navy/45">{kb(f.size)}</span>}
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((y) => y.id !== f.id))} className="p-0.5 rounded-full hover:bg-navy/10">
                <Icon name="X" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A notice's attachments as tap-to-view chips (inside the portal on phones). */
export function NoticeFiles({ files }) {
  return <HomeworkFiles files={files} basePath="/notices/files" removedText="removed after 5 days" />;
}
