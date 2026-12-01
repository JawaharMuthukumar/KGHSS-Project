import { useEffect, useRef, useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import Drawer from "../../components/portal/Drawer";
import ConfirmDialog from "../../components/portal/ConfirmDialog";
import FormField, { inputClass } from "../../components/portal/FormField";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { useToast } from "../../components/ui/Toast";
import { api, ApiError, resolveMediaUrl } from "../../lib/apiClient";
import { formatDate } from "../../utils/formatDate";

const TABS = [
  { key: "alumni", label: "Alumni", page: "/alumni", roles: ["President", "Vice President", "Secretary", "Joint Secretary", "Treasurer", "Executive Member", "Member"] },
  { key: "pta", label: "PTA", page: "/pta", roles: ["President", "Vice President", "Secretary", "Joint Secretary", "Treasurer", "Executive Member", "Member"] },
  {
    key: "smc",
    label: "SMC",
    page: "/smc",
    roles: ["Chairperson", "Vice Chairperson", "Member Convener (Head Master)", "Teacher Representative", "Local Body Representative", "Parent Member", "Student Representative", "Member"],
  },
];
const emptyForm = { name: "", role: "", details: "", since: "" };

/**
 * HM: the Alumni Association, PTA and SMC pages of the public website — each committee's About / Meetings text and its
 * office bearers (photo, name, role, serving since, a short line). The first member is shown as the committee's head.
 */
export default function Committees() {
  const [tab, setTab] = useState("smc");
  const current = TABS.find((t) => t.key === tab);
  return (
    <div>
      <PortalPageHeader title="Committees" description="SMC, PTA and Alumni Association pages of the school website — their members and details." />
      <div className="flex gap-1 mb-5 border-b border-navy/8">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${tab === t.key ? "border-gold text-navy" : "border-transparent text-navy/45 hover:text-navy"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <CommitteeEditor key={tab} tab={current} />
    </div>
  );
}

function CommitteeEditor({ tab }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApiResource(`/committees/${tab.key}`);
  const [editing, setEditing] = useState(null); // member or {} for new
  const [removing, setRemoving] = useState(null);
  const [info, setInfo] = useState(null);
  const [savingInfo, setSavingInfo] = useState(false);

  useEffect(() => {
    if (data) setInfo({ about: data.about, meetings: data.meetings });
  }, [data]);

  if (error) return <Banner tone="error">{error.message}</Banner>;
  if (loading || !data || !info) return <ContentSkeleton rows={5} />;
  const members = data.members;

  const move = async (index, delta) => {
    const ids = members.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    try {
      await api.put(`/committees/${tab.key}/order`, { ids });
      reload();
    } catch (err) {
      toast.error?.(err instanceof ApiError ? err.message : "Could not reorder.");
    }
  };
  const remove = async () => {
    try {
      await api.delete(`/committees/${tab.key}/members/${removing.id}`);
      setRemoving(null);
      reload();
    } catch (err) {
      toast.error?.(err instanceof ApiError ? err.message : "Could not remove.");
    }
  };
  const saveInfo = async () => {
    setSavingInfo(true);
    try {
      await api.put(`/committees/${tab.key}/info`, info);
      toast.success("Saved — the website page is updated");
      reload();
    } catch (err) {
      toast.error?.(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSavingInfo(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-5 gap-5">
      <Card className="p-5 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <h2 className="font-heading font-bold text-navy text-sm mr-auto">{data.name} · members</h2>
          <a href={tab.page} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-semibold text-navy/60 hover:text-navy px-2 py-1.5">
            <Icon name="ExternalLink" size={13} /> View page
          </a>
          <button type="button" onClick={() => setEditing({})} className="flex items-center gap-1.5 text-xs font-semibold bg-gold text-navy-dark px-3.5 py-2 rounded-full hover:bg-gold-light">
            <Icon name="Plus" size={14} /> Add member
          </button>
        </div>
        <p className="text-xs text-navy/50 mb-4">The first member is shown as the committee's head (larger, at the top). Use the arrows to change the order.</p>
        {members.length === 0 && <p className="text-sm text-navy/50 py-6 text-center">No members yet. The website shows "Committee details will be updated soon."</p>}
        <ul className="flex flex-col">
          {members.map((m, i) => (
            <li key={m.id} className={`flex items-center gap-3 py-2.5 border-b border-navy/6 last:border-0 ${i === 0 ? "bg-gold/5 -mx-2 px-2 rounded-lg" : ""}`}>
              {m.photo_url ? (
                <img src={resolveMediaUrl(m.photo_url)} alt="" className="w-11 h-11 rounded-full object-cover border border-navy/10 shrink-0" />
              ) : (
                <span className="w-11 h-11 rounded-full bg-navy/8 text-navy flex items-center justify-center shrink-0">
                  <Icon name="UserRound" size={18} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-navy truncate">
                  {m.name} {i === 0 && <span className="text-[10px] font-bold uppercase text-gold-dark ml-1">Head</span>}
                </p>
                <p className="text-xs text-navy/55 truncate">
                  {[m.role, m.details, m.since && `Since ${formatDate(m.since)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${m.name} up`} className="p-1.5 rounded-lg text-navy/50 hover:bg-navy/6 disabled:opacity-25">
                  <Icon name="ChevronUp" size={15} />
                </button>
                <button type="button" disabled={i === members.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${m.name} down`} className="p-1.5 rounded-lg text-navy/50 hover:bg-navy/6 disabled:opacity-25">
                  <Icon name="ChevronDown" size={15} />
                </button>
                <button type="button" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`} className="p-1.5 rounded-lg text-navy hover:bg-navy/6">
                  <Icon name="Pencil" size={15} />
                </button>
                <button type="button" onClick={() => setRemoving(m)} aria-label={`Remove ${m.name}`} className="p-1.5 rounded-lg text-red-600 hover:bg-red-50">
                  <Icon name="Trash2" size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="p-5 lg:col-span-2">
        <h2 className="font-heading font-bold text-navy text-sm mb-4">Page text</h2>
        <div className="flex flex-col gap-4">
          <FormField label="About" htmlFor="c-about" hint="What the committee does. Shown at the top of the page.">
            <textarea id="c-about" rows={7} maxLength={3000} value={info.about} onChange={(e) => setInfo((x) => ({ ...x, about: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Meetings" htmlFor="c-meet" hint="When and how often it meets.">
            <textarea id="c-meet" rows={4} maxLength={2000} value={info.meetings} onChange={(e) => setInfo((x) => ({ ...x, meetings: e.target.value }))} className={inputClass} />
          </FormField>
          <button type="button" disabled={savingInfo} onClick={saveInfo} className="bg-gold text-navy-dark font-semibold text-sm py-2.5 rounded-full hover:bg-gold-light disabled:opacity-60">
            {savingInfo ? "Saving…" : "Save page text"}
          </button>
        </div>
      </Card>

      <Drawer open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? `Edit ${editing.name}` : `Add a ${tab.label} member`}>
        {editing && (
          <MemberForm
            key={editing.id || "new"}
            committee={tab.key}
            roles={tab.roles}
            member={editing}
            onSaved={() => {
              setEditing(null);
              reload();
            }}
          />
        )}
      </Drawer>
      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove this member?"
        message={removing ? `${removing.name} (${removing.role}) will no longer be shown on the website.` : ""}
        confirmLabel="Remove"
        danger
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

function MemberForm({ committee, roles, member, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({ ...emptyForm, ...member, details: member.details || "", since: member.since || "" }));
  const [photo, setPhoto] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef(null);
  const preview = photo ? URL.createObjectURL(photo) : !removePhoto && member.photo_url ? resolveMediaUrl(member.photo_url) : null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const body = new FormData();
    body.append("name", form.name.trim());
    body.append("role", form.role.trim());
    body.append("details", form.details.trim());
    body.append("since", form.since || "");
    if (photo) body.append("photo", photo);
    if (member.id) body.append("remove_photo", removePhoto ? "true" : "false");
    try {
      if (member.id) await api.putForm(`/committees/${committee}/members/${member.id}`, body);
      else await api.postForm(`/committees/${committee}/members`, body);
      toast.success(member.id ? "Member updated" : "Member added");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        {preview ? (
          <img src={preview} alt="" className="w-20 h-20 rounded-full object-cover border border-navy/10" />
        ) : (
          <span className="w-20 h-20 rounded-full bg-navy/8 text-navy flex items-center justify-center">
            <Icon name="UserRound" size={28} />
          </span>
        )}
        <div className="flex flex-col gap-1.5">
          <button type="button" onClick={() => picker.current?.click()} className="flex items-center gap-1.5 text-xs font-semibold border border-navy/15 text-navy px-3 py-1.5 rounded-full hover:border-gold">
            <Icon name="ImagePlus" size={14} /> {preview ? "Change photo" : "Add photo"}
          </button>
          {preview && (
            <button
              type="button"
              onClick={() => {
                setPhoto(null);
                setRemovePhoto(true);
              }}
              className="text-xs font-semibold text-red-600 text-left px-1"
            >
              Remove photo
            </button>
          )}
          <input
            ref={picker}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setPhoto(f);
                setRemovePhoto(false);
              }
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <FormField label="Name" htmlFor="m-name" required>
        <input id="m-name" required minLength={2} maxLength={120} value={form.name} onChange={set("name")} className={inputClass} />
      </FormField>
      <FormField label="Role" htmlFor="m-role" required hint="Pick one or type your own.">
        <input id="m-role" required minLength={2} maxLength={80} list="m-roles" value={form.role} onChange={set("role")} className={inputClass} />
        <datalist id="m-roles">
          {roles.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </FormField>
      <FormField label="About them (one line)" htmlFor="m-details" hint="e.g. Parent of R. Arun, 8A · Batch of 1998, Engineer · Ward Councillor">
        <input id="m-details" maxLength={200} value={form.details} onChange={set("details")} className={inputClass} />
      </FormField>
      <FormField label="Serving since" htmlFor="m-since">
        <input id="m-since" type="date" value={form.since} onChange={set("since")} className={inputClass} />
      </FormField>
      {error && <Banner tone="error">{error}</Banner>}
      <button type="submit" disabled={saving} className="bg-gold text-navy-dark font-semibold text-sm py-3 rounded-full hover:bg-gold-light disabled:opacity-60">
        {saving ? "Saving…" : member.id ? "Save changes" : "Add member"}
      </button>
    </form>
  );
}
