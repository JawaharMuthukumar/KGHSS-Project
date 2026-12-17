import { useState } from "react";
import { Link } from "react-router-dom";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import ConfirmDialog from "../../components/portal/ConfirmDialog";
import { useApiResource } from "../../hooks/useApiResource";
import { api, ApiError } from "../../lib/apiClient";
import { formatDate } from "../../utils/formatDate";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useToast } from "../../components/ui/Toast";

/** HM: private Complaint Box chats with students — reply, and delete a whole chat or single messages (misuse). */
export default function Complaints() {
  const toast = useToast();
  const { data: threads, loading, error, reload } = useApiResource("/complaints");
  const [activeId, setActiveId] = useState(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState(null); // { kind: "chat" } | { kind: "message", message }
  const [deleting, setDeleting] = useState(false);

  const active = (threads || []).find((t) => t.id === activeId) || threads?.[0];
  const who = (t) => `${t.student_name} (${t.class_code})`;

  const handleSend = async (e) => {
    e.preventDefault();
    if (!message.trim() || !active) return;
    setSending(true);
    try {
      await api.post("/complaints/messages", { body: message.trim() }, { query: { student_id: active.student_id } });
      setMessage("");
      reload();
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      if (confirm.kind === "chat") {
        await api.delete(`/complaints/${active.id}`);
        toast.success(`Chat with ${who(active)} deleted`);
        setActiveId(null);
      } else {
        await api.delete(`/complaints/messages/${confirm.message.id}`);
        toast.success("Message deleted");
      }
      setConfirm(null);
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PortalPageHeader title="Complaints" description="Private Complaint Box chats with students. Only the Head Master sees these." />

      {error && <Banner tone="error" className="mb-4">{error.message}</Banner>}
      {loading && <ContentSkeleton rows={4} />}
      {!loading && (threads || []).length === 0 && <Card className="p-8 text-center text-navy/50">No complaint chats yet.</Card>}

      {(threads || []).length > 0 && (
        <div className="grid lg:grid-cols-3 gap-5 lg:h-[32rem]">
          <Card className="p-0 overflow-y-auto max-h-72 lg:max-h-none lg:col-span-1">
            {threads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveId(t.id)}
                className={`w-full text-left px-4 py-3.5 border-b border-navy/6 last:border-0 transition-colors ${
                  active?.id === t.id ? "bg-gold/10" : "hover:bg-navy/[0.05]"
                }`}
              >
                <p className="text-sm font-semibold text-navy truncate">{t.student_name}</p>
                <p className="text-[11px] font-medium text-teal mt-0.5">
                  Class {t.class_code} · Reg. No {t.registration_no}
                </p>
                <p className="text-xs text-navy/45 truncate mt-0.5">{t.messages[t.messages.length - 1]?.body || "No messages"}</p>
              </button>
            ))}
          </Card>

          <Card className="p-0 flex flex-col lg:col-span-2 overflow-hidden h-[32rem] lg:h-auto">
            {active && (
              <>
                <div className="px-4 py-3 border-b border-navy/8 shrink-0 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    {/* Opens the student's full page (details, reset password, block) */}
                    <Link to={`/admin/students/${active.student_id}`} className="text-sm font-semibold text-navy hover:text-gold-dark hover:underline">
                      {active.student_name}
                    </Link>
                    <p className="text-[11px] font-medium text-teal">
                      Class {active.class_code} · Reg. No {active.registration_no}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirm({ kind: "chat" })}
                    className="flex items-center gap-1.5 text-xs font-semibold text-red-600 border border-red-200 rounded-full px-3 py-1.5 hover:bg-red-50 shrink-0"
                  >
                    <Icon name="Trash2" size={14} />
                    Delete chat
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2">
                  {active.messages.map((m) => {
                    const mine = m.sender_role === "admin";
                    return (
                      <div key={m.id} className={`group flex items-center gap-1.5 ${mine ? "justify-end" : "justify-start"}`}>
                        {mine && <DeleteMessage onClick={() => setConfirm({ kind: "message", message: m })} />}
                        <div className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${mine ? "bg-gold text-navy-dark" : "bg-navy/8 text-navy"}`}>
                          <p className="whitespace-pre-line break-words">{m.body}</p>
                          <p className="text-[10px] opacity-60 mt-1">{formatDate(m.created_at)}</p>
                        </div>
                        {!mine && <DeleteMessage onClick={() => setConfirm({ kind: "message", message: m })} />}
                      </div>
                    );
                  })}
                </div>
                <form onSubmit={handleSend} className="p-3 border-t border-navy/8 flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Type a reply…"
                    className="flex-1 px-3.5 py-2.5 rounded-full border border-navy/15 text-sm outline-none focus:border-gold"
                  />
                  <button
                    type="submit"
                    disabled={sending || !message.trim()}
                    className="flex items-center justify-center w-10 h-10 rounded-full bg-gold text-navy-dark disabled:opacity-50 shrink-0"
                    aria-label="Send"
                  >
                    <Icon name="Send" size={16} />
                  </button>
                </form>
              </>
            )}
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        danger
        busy={deleting}
        title={confirm?.kind === "chat" ? `Delete the whole chat with ${active ? who(active) : ""}?` : "Delete this message?"}
        message={
          confirm?.kind === "chat" ? (
            <p>All messages in this chat will be removed for you and the student. This cannot be undone.</p>
          ) : (
            <>
              <p className="italic">“{confirm?.message?.body}”</p>
              <p>The message is removed for you and the student. This cannot be undone.</p>
            </>
          )
        }
        confirmLabel="Yes, delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

/** Small bin beside a message: always visible on phones, on hover on computers. */
function DeleteMessage({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Delete message"
      title="Delete message"
      className="shrink-0 p-1.5 rounded-full text-navy/35 hover:text-red-600 hover:bg-red-50 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 transition-opacity"
    >
      <Icon name="Trash2" size={14} />
    </button>
  );
}
