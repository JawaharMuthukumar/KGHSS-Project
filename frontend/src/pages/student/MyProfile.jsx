import { useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import FormField, { inputClass } from "../../components/portal/FormField";
import { useApiResource } from "../../hooks/useApiResource";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { formatDate } from "../../utils/formatDate";
import { api, ApiError } from "../../lib/apiClient";
import { useToast } from "../../components/ui/Toast";
import { useAlerts } from "../../context/AlertsContext";
import { BLOOD_GROUPS, normalizeBloodGroup } from "../../constants/academic";
import { capitalizeFirst, capitalizeWords } from "../../hooks/useAutoCapitalize";
import { translateMessage, useT } from "../../i18n";

// The only fields a student may change themselves (mirrors backend StudentSelfUpdate).
const EDITABLE = ["date_of_birth", "blood_group", "father_name", "mother_name", "address"];
const mediumLabels = { TM: "Tamil", EM: "English" };

export default function MyProfile() {
  const { t } = useT();
  const { data: profile, loading, error, setData } = useApiResource("/students/me/profile");
  const [editing, setEditing] = useState(false);
  const { profileMissing, refresh: refreshAlerts } = useAlerts();

  return (
    <div>
      <PortalPageHeader
        title={t("My Profile")}
        description={t("Your personal and academic details.")}
        actions={
          profile &&
          !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className={`flex items-center gap-1.5 bg-gold text-navy-dark font-semibold text-sm px-5 py-2.5 rounded-full hover:bg-gold-light transition-colors ${
                profileMissing.length ? "nav-attention" : ""
              }`}
            >
              <Icon name="Pencil" size={15} />
              {t("Edit Profile")}
            </button>
          )
        }
      />

      {error && <Banner tone="error" className="mb-4">{translateMessage(error.message)}</Banner>}
      {profile && !editing && profileMissing.length > 0 && (
        <Banner tone="info" className="mb-4 max-w-2xl">
          {t("Your profile is incomplete. Tap Edit Profile and fill in: {fields}.", { fields: profileMissing.map((f) => t(f)).join(", ") })}
        </Banner>
      )}
      {loading && <ContentSkeleton rows={3} />}

      {profile && !editing && (
        <Card className="p-6 max-w-2xl">
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
            <Field label={t("Full Name")} value={profile.full_name} />
            <Field label={t("Register No")} value={profile.registration_no} />
            <Field label={t("Class")} value={profile.class_code} />
            <Field label={t("Admission No")} value={profile.admission_no} />
            <Field label={t("Gender")} value={profile.gender && t(profile.gender)} />
            <Field label={t("Date of Birth")} value={profile.date_of_birth ? formatDate(profile.date_of_birth) : null} />
            <Field label={t("Blood Group")} value={profile.blood_group} />
            <Field label={t("Community")} value={profile.community} />
            <Field label={t("Medium")} value={t(mediumLabels[profile.medium] || profile.medium)} />
            <Field label={t("EMIS No")} value={profile.emis_no} />
            <Field label={t("Father's Name")} value={profile.father_name} />
            <Field label={t("Mother's Name")} value={profile.mother_name} />
            <Field label={t("Parent Phone")} value={profile.father_phone || profile.mother_phone || profile.guardian_phone} />
            <Field label={t("Address")} value={profile.address} full />
          </div>
        </Card>
      )}

      {profile && editing && (
        <EditForm
          profile={profile}
          onCancel={() => setEditing(false)}
          onSaved={(updated) => {
            setData(updated);
            setEditing(false);
            refreshAlerts(); // stops the "complete your profile" banner and blinking menu right away
          }}
        />
      )}
    </div>
  );
}

function EditForm({ profile, onCancel, onSaved }) {
  const { t } = useT();
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    date_of_birth: profile.date_of_birth || "",
    blood_group: normalizeBloodGroup(profile.blood_group),
    father_name: profile.father_name || "",
    mother_name: profile.mother_name || "",
    address: profile.address || "",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const bloodOptions = form.blood_group && !BLOOD_GROUPS.includes(form.blood_group) ? [form.blood_group, ...BLOOD_GROUPS] : BLOOD_GROUPS;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    // Send only what changed; an emptied date goes as null.
    const changes = {};
    EDITABLE.forEach((key) => {
      if (form[key] !== (profile[key] ?? "")) changes[key] = key === "date_of_birth" && !form[key] ? null : form[key];
    });
    if (!Object.keys(changes).length) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      const updated = await api.patch("/students/me/profile", changes);
      toast.success(t("Profile updated successfully"));
      onSaved(updated);
    } catch (err) {
      setError(err instanceof ApiError ? translateMessage(err.message) : t("Could not save your profile. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-6 max-w-2xl">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Banner tone="info">
          {t("You can update these details. For name, class, register / admission number or phone changes, contact your class teacher.")}
        </Banner>
        <div className="grid sm:grid-cols-2 gap-4">
          <FormField label={t("Date of Birth")} htmlFor="me_dob">
            <input
              id="me_dob"
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={form.date_of_birth}
              onChange={(e) => set("date_of_birth", e.target.value)}
              className={inputClass}
            />
          </FormField>
          <FormField label={t("Blood Group")} htmlFor="me_blood">
            <select id="me_blood" value={form.blood_group} onChange={(e) => set("blood_group", e.target.value)} className={inputClass}>
              <option value="">{t("Select…")}</option>
              {bloodOptions.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </FormField>
          <FormField label={t("Father's Name")} htmlFor="me_father">
            <input
              id="me_father"
              value={form.father_name}
              onChange={(e) => set("father_name", capitalizeWords(e.target.value))}
              className={inputClass}
            />
          </FormField>
          <FormField label={t("Mother's Name")} htmlFor="me_mother">
            <input
              id="me_mother"
              value={form.mother_name}
              onChange={(e) => set("mother_name", capitalizeWords(e.target.value))}
              className={inputClass}
            />
          </FormField>
        </div>
        <FormField label={t("Address")} htmlFor="me_address">
          <textarea
            id="me_address"
            rows={3}
            value={form.address}
            onChange={(e) => set("address", capitalizeFirst(e.target.value))}
            className={inputClass}
          />
        </FormField>

        {error && <Banner tone="error">{error}</Banner>}

        <div className="flex items-center gap-3 mt-1">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 sm:flex-none sm:px-8 bg-gold text-navy-dark font-semibold text-sm py-3 rounded-full hover:bg-gold-light transition-colors disabled:opacity-60"
          >
            {saving ? t("Saving…") : t("Save Changes")}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-3 rounded-full text-sm font-semibold text-navy/60 hover:text-navy hover:bg-navy/5 transition-colors"
          >
            {t("Cancel")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Field({ label, value, full }) {
  return (
    <div className={full ? "col-span-2" : ""}>
      <p className="text-xs text-navy/45 mb-0.5">{label}</p>
      <p className="text-navy font-medium">{value || "—"}</p>
    </div>
  );
}
