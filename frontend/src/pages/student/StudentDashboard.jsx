import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PortalPageHeader from "../../components/portal/PortalPageHeader";
import StatCard from "../../components/portal/StatCard";
import Card from "../../components/ui/Card";
import Icon from "../../components/ui/Icon";
import Badge from "../../components/ui/Badge";
import { useApiResource } from "../../hooks/useApiResource";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/apiClient";
import { formatDay } from "../../utils/formatDate";
import { DashboardSkeleton } from "../../components/ui/Skeleton";
import NoticeAuthor from "../../components/portal/NoticeAuthor";
import { useAlerts } from "../../context/AlertsContext";
import { certStatus, certTypeLabel } from "../../constants/certificates";
import PinnedNotices from "../../components/portal/PinnedNotices";
import { NoticeFiles } from "../../components/notices/NoticeAttach";
import { useT } from "../../i18n";

const NOTICE_DAYS = 7;
const HOMEWORK_SHOWN = 5;

/** Today's homework (given today), like the Today part of My Homework; older homework is there under Previous. */
function HomeworkCard() {
  const { t } = useT();
  const { data } = useApiResource("/homework/mine", { live: "homework" });
  if (!data) return null;
  const pending = (data.items || []).filter((h) => h.given_on === data.today);
  return (
    <Card className="p-5 mb-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-heading font-bold text-navy">
          {t("Today's homework")} <span className="text-navy/40 font-normal text-sm">({pending.length})</span>
        </h2>
        <Link to="/student/homework" className="text-xs font-semibold text-gold-dark hover:text-gold">
          {t("View all")}
        </Link>
      </div>
      {pending.length === 0 && <p className="text-sm text-navy/50">{t("No homework given today yet. Previous homework is in View all.")}</p>}
      <div className="flex flex-col">
        {pending.slice(0, HOMEWORK_SHOWN).map((h) => (
          <Link key={h.id} to="/student/homework" className="py-2.5 border-b border-navy/6 last:border-0 hover:bg-navy/[0.03] -mx-2 px-2 rounded-lg">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-semibold text-navy">{t(h.subject)}</span>
              {h.given_on === data.today && <Badge tone="success">{t("New")}</Badge>}
              <span className="ml-auto">
                {h.due_on === data.today ? (
                  <Badge tone="danger">{t("Submit today")}</Badge>
                ) : (
                  <Badge tone="gold">{t("Submit by {date}", { date: formatDay(h.due_on) })}</Badge>
                )}
              </span>
            </div>
            <p className="text-sm text-navy/70 mt-0.5 line-clamp-2 whitespace-pre-line">{h.details}</p>
            <p className="text-xs text-navy/40 mt-0.5">{t("Given {date}", { date: formatDay(h.given_on) })}</p>
          </Link>
        ))}
      </div>
      {pending.length > HOMEWORK_SHOWN && (
        <Link to="/student/homework" className="block text-xs font-semibold text-gold-dark mt-2">
          {t("+ {n} more", { n: pending.length - HOMEWORK_SHOWN })}
        </Link>
      )}
    </Card>
  );
}
// Server times are UTC without a zone mark
const utc = (iso) => (/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

export default function StudentDashboard() {
  const { t } = useT();
  const { user } = useAuth();
  const { data, loading, error } = useApiResource("/dashboards/student", { live: ["certificates", "notices"] });
  const { data: attendance } = useApiResource("/reports/my-attendance");
  const [average, setAverage] = useState(null);
  const { unreadByTeacher } = useAlerts();
  // Only the last 7 days on the dashboard, so an old "submit tomorrow" notice doesn't look new (all are in View all)
  const weekAgo = Date.now() - NOTICE_DAYS * 24 * 60 * 60 * 1000;
  const recentNotices = (data?.notices || []).filter((n) => !n.created_at || new Date(utc(n.created_at)).getTime() >= weekAgo);

  useEffect(() => {
    if (!data?.student_id) return;
    api
      .get(`/students/${data.student_id}/results`)
      .then((res) => setAverage(res.average_percent))
      .catch(() => setAverage(null));
  }, [data?.student_id]);

  return (
    <div>
      <PortalPageHeader
        title={t("Welcome, {name}", { name: user?.full_name || t("Student") })}
        description={data ? `${data.registration_no} · ${t("Class")} ${data.class_code}` : undefined}
      />

      <PinnedNotices />
      {error && <p className="text-sm text-red-600 mb-4">{t("Could not load the dashboard.")} {error.message}</p>}
      {loading && <DashboardSkeleton />}

      {!loading && <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label={t("My Average")} value={average != null ? `${average}%` : "—"} icon="TrendingUp" tone="gold" to="/student/results" />
        {/* Days present / working days this year; the card opens My Attendance (month by month, absent days in orange) */}
        <StatCard
          label={attendance?.working ? t("Attendance · {n} days absent", { n: attendance.absent }) : t("My Attendance")}
          value={attendance?.working ? `${attendance.present}/${attendance.working}` : "—"}
          icon="ClipboardCheck"
          tone={attendance?.percent != null && attendance.percent < 75 ? "danger" : "success"}
          to="/student/attendance"
        />
        <StatCard
          label={t("Certificate Requests")}
          value={loading ? undefined : (data?.certificate_requests || []).length}
          icon="FileCheck2"
          tone="navy"
          to="/student/certificates"
        />
        <StatCard label={t("Class")} value={data?.class_code} icon="School" tone="teal" to="/student/timetable" />
      </div>

      <HomeworkCard />

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-heading font-bold text-navy">{t("Notice Board")}</h2>
            <Link to="/student/notices" className="text-xs font-semibold text-gold-dark hover:text-gold">
              {t("View all")}
            </Link>
          </div>
          <div className="flex flex-col gap-3">
            {!loading && recentNotices.length === 0 && (
              <p className="text-sm text-navy/50">
                {(data?.notices || []).length ? t("No new notices this week. Older notices are in View all.") : t("No notices yet.")}
              </p>
            )}
            {recentNotices.map((notice) => (
              <div key={notice.id} className="pb-3 border-b border-navy/6 last:border-0 last:pb-0">
                <p className="text-sm font-semibold text-navy">{notice.title}</p>
                <p className="text-xs text-navy/55 mt-0.5 line-clamp-2">{notice.body}</p>
                <NoticeFiles files={notice.files} />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
                  <NoticeAuthor notice={notice} />
                  <p className="text-xs text-navy/40">{formatDay(notice.created_at)}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="font-heading font-bold text-navy mb-4">{t("My Teachers")}</h2>
          <div className="flex flex-col gap-2.5">
            {!loading && (data?.subject_teachers || []).length === 0 && (
              <p className="text-sm text-navy/50">{t("Not assigned yet.")}</p>
            )}
            {(data?.subject_teachers || []).map((entry) => {
              const unread = unreadByTeacher[entry.teacher_id] || 0;
              return (
                <div
                  key={entry.teacher_id}
                  className={`flex items-center gap-3 rounded-xl ${entry.is_class_teacher ? "bg-gold/10 border border-gold/30 p-2.5 mb-1" : "px-0.5"}`}
                >
                  <span
                    className={`relative flex items-center justify-center w-9 h-9 rounded-lg text-xs font-bold shrink-0 ${
                      entry.is_class_teacher ? "bg-gold text-navy-dark" : "bg-navy/8 text-navy"
                    }`}
                  >
                    {(entry.teacher_name || "?").slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-navy truncate">{entry.teacher_name}</p>
                    <p className="text-xs text-navy/55 truncate">
                      {[entry.is_class_teacher ? t("Class Teacher") : null, ...entry.subjects.map((s) => t(s))].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {unread > 0 && (
                    <Link
                      to="/student/notices"
                      title={t(unread === 1 ? "{n} new notice from {name}" : "{n} new notices from {name}", { n: unread, name: entry.teacher_name })}
                      className="min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                    >
                      {unread}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card className="p-5 mt-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-heading font-bold text-navy">{t("Certificate Requests")}</h2>
          <Link to="/student/certificates" className="text-xs font-semibold text-gold-dark hover:text-gold">
            {t("Request a certificate")}
          </Link>
        </div>
        <div className="flex flex-col gap-2">
          {!loading && (data?.certificate_requests || []).length === 0 && (
            <p className="text-sm text-navy/50">{t("No certificate requests yet.")}</p>
          )}
          {(data?.certificate_requests || []).map((req) => (
            <div key={req.id} className="flex items-center justify-between gap-3 py-2 border-b border-navy/6 last:border-0">
              <div className="flex items-center gap-2 min-w-0">
                <Icon name="FileCheck2" size={16} className="text-navy/40 shrink-0" />
                <p className="text-sm font-medium text-navy capitalize truncate">{certTypeLabel(req.certificate_type, t)}</p>
              </div>
              <Badge tone={certStatus(req.status).tone}>{t(certStatus(req.status).label)}</Badge>
            </div>
          ))}
        </div>
      </Card>
      </>}
    </div>
  );
}
