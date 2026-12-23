import { useMemo, useState } from "react";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Banner from "../../components/portal/Banner";
import Drawer from "../../components/portal/Drawer";
import EmptyState from "../../components/portal/EmptyState";
import StudentProfilePanel from "../../components/portal/StudentProfilePanel";
import { inputClass } from "../../components/portal/FormField";
import { useApiResource } from "../../hooks/useApiResource";
import { useMyTeacherProfile } from "../../hooks/useMyTeacherProfile";
import { TableSkeleton } from "../../components/ui/Skeleton";
import { useToast } from "../../components/ui/Toast";
import DownloadButton from "../../components/ui/DownloadButton";
import { api, ApiError } from "../../lib/apiClient";
import BlockStudentDialog from "../../components/students/BlockStudentDialog";
import { BLOCK_STATUS } from "../../constants/studentBlocks";

export default function MyStudents() {
  const { classCode, loading: loadingProfile } = useMyTeacherProfile();
  const [search, setSearch] = useState("");
  const [activeStudent, setActiveStudent] = useState(null);
  const toast = useToast();
  const { data: students, loading, error, reload } = useApiResource("/students", {
    query: { class_code: classCode },
    enabled: Boolean(classCode),
    deps: [classCode],
    live: "blocks",
  });

  const filtered = useMemo(() => {
    const list = students || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => s.full_name.toLowerCase().includes(q) || s.registration_no.toLowerCase().includes(q));
  }, [students, search]);

  const [blocking, setBlocking] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const blockOf = (id) => (students || []).find((s) => s.id === id)?.block;

  // Teachers can't delete students: they block the login and the HM decides (keep blocked / unblock / delete).
  const cancelBlock = async (student, block) => {
    setCancelling(true);
    try {
      await api.post(`/student-blocks/${block.id}/cancel`);
      await reload();
      toast.success(`${student.full_name} can log in again`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not cancel the block.");
    } finally {
      setCancelling(false);
    }
  };

  const blockFooter = (profile) => {
    const block = blockOf(profile.id);
    if (!block) {
      return (
        <button
          type="button"
          onClick={() => setBlocking(profile)}
          className="w-full flex items-center justify-center gap-1.5 border border-red-200 text-red-600 font-semibold text-sm py-3 rounded-full hover:bg-red-50 transition-colors"
        >
          <Icon name="Lock" size={15} />
          Block Student (TC / long absent)
        </button>
      );
    }
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
        <p className="font-semibold text-amber-900">{BLOCK_STATUS[block.status]?.label}</p>
        <p className="text-amber-900/80 mt-1">
          {block.reason_label}
          {block.note ? ` · ${block.note}` : ""} · by {block.requested_by_name}
        </p>
        {block.status === "pending" && (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => cancelBlock(profile, block)}
            className="mt-3 w-full border border-navy/15 bg-white text-navy font-semibold text-sm py-2.5 rounded-full hover:border-gold disabled:opacity-60"
          >
            {cancelling ? "Please wait…" : "Cancel block (let the student log in)"}
          </button>
        )}
      </div>
    );
  };

  return (
    <div>
      <PortalPageHeader
        title="My Class Students"
        description={classCode ? `Class ${classCode}` : undefined}
        actions={
          classCode && <DownloadButton path="/exports/students.xlsx" query={{ class_code: classCode }} filename={`students_${classCode}.xlsx`} />
        }
      />

      {!loadingProfile && !classCode && (
        <EmptyState
          icon="GraduationCap"
          title="You are not a Class Teacher"
          description="Student lists are scoped to your assigned class. Ask an admin to assign you as a Class Teacher first."
        />
      )}

      {classCode && (
        <>
          {error && <Banner tone="error" className="mb-4">Could not load students. {error.message}</Banner>}

          <Card className="p-4 mb-5">
            <div className="relative max-w-xs">
              <Icon name="Search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-navy/35" />
              <input
                type="text"
                placeholder="Search by name or register number…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </Card>

          <Card className="p-0 overflow-hidden">
            <table className="table-cards w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/45 border-b border-navy/8">
                  <th className="px-4 py-3 w-14">S.No</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Register No</th>
                  <th className="px-4 py-3">Gender</th>
                  <th className="px-4 py-3">Father Name</th>
                  <th className="px-4 py-3">Parent Phone</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={7} className="p-0"><TableSkeleton rows={6} columns={6} /></td></tr>}
                {!loading && filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-navy/40">No students found.</td>
                  </tr>
                )}
                {filtered.map((s, i) => (
                  <tr
                    key={s.id}
                    onClick={() => setActiveStudent(s.id)}
                    className="border-b border-navy/6 last:border-0 hover:bg-navy/[0.05] cursor-pointer"
                  >
                    {/* S.No: hidden in the phone card view, where the number sits before the name instead */}
                    <td className="tc-hide px-4 py-3 text-navy/50 tabular-nums">{i + 1}</td>
                    <td className="tc-primary px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex items-center justify-center w-8 h-8 rounded-full bg-navy/8 text-navy text-xs font-bold shrink-0">
                          {s.full_name.slice(0, 1)}
                        </span>
                        <span className="font-medium text-navy">
                          <span className="md:hidden text-navy/45 font-normal">{i + 1}. </span>
                          {s.full_name}
                        </span>
                        {s.block && (
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${BLOCK_STATUS[s.block.status]?.tone || ""}`}>
                            {BLOCK_STATUS[s.block.status]?.label || "Blocked"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Register No" className="px-4 py-3 text-navy/70">{s.registration_no}</td>
                    <td data-label="Gender" className="px-4 py-3 text-navy/70">{s.gender || "—"}</td>
                    <td data-label="Father Name" className="px-4 py-3 text-navy/70">{s.father_name || "—"}</td>
                    <td data-label="Parent Phone" className="px-4 py-3 text-navy/70">{s.parent_phone || "—"}</td>
                    <td className="tc-aside px-4 py-3 text-right">
                      <Icon name="ChevronRight" size={16} className="text-navy/30" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Drawer open={Boolean(activeStudent)} onClose={() => setActiveStudent(null)} title="Student Profile">
        {activeStudent && <StudentProfilePanel studentId={activeStudent} editable onSaved={reload} footer={blockFooter} />}
      </Drawer>
      <BlockStudentDialog
        student={blocking}
        onClose={() => setBlocking(null)}
        onDone={async () => {
          setBlocking(null);
          await reload();
        }}
      />
    </div>
  );
}
