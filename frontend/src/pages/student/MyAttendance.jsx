import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Banner from "../../components/portal/Banner";
import AttendanceByMonth from "../../components/reports/AttendanceByMonth";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { translateMessage, useT } from "../../i18n";

/** Student / parent: attendance month by month — working days, present and absent (the same view the HM sees). */
export default function MyAttendance() {
  const { t } = useT();
  const { data, loading, error } = useApiResource("/reports/my-attendance");

  return (
    <div>
      <PortalPageHeader title={t("My Attendance")} description={t("Working days, days present and days absent in each month of this school year.")} />
      {error && <Banner tone="error">{translateMessage(error.message)}</Banner>}
      {loading && <ContentSkeleton rows={5} />}
      {data && <AttendanceByMonth att={data} />}
    </div>
  );
}
