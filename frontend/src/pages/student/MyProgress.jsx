import PortalPageHeader from "../../components/portal/PortalPageHeader";
import Banner from "../../components/portal/Banner";
import EmptyState from "../../components/portal/EmptyState";
import StudentProgressView from "../../components/reports/StudentProgressView";
import { ContentSkeleton } from "../../components/ui/Skeleton";
import { useApiResource } from "../../hooks/useApiResource";
import { translateMessage, useT } from "../../i18n";

/** A student's own progress: every exam of the year, mid terms and main exams compared, per-subject change, tips. */
export default function MyProgress() {
  const { t } = useT();
  const { data, loading, error } = useApiResource("/reports/my-progress");

  if (error) return <Banner tone="error">{translateMessage(error.message)}</Banner>;
  if (loading || !data) return <ContentSkeleton rows={6} />;

  const header = <PortalPageHeader title={t("My Progress")} description={t("How your marks are moving from exam to exam, and what to focus on next.")} />;
  if (!data.exams.length) {
    return (
      <div>
        {header}
        <EmptyState
          icon="TrendingUp"
          title={t("No results published yet")}
          description={t("Once your class teacher publishes an exam's results, your progress, comparisons and tips will appear here.")}
        />
      </div>
    );
  }

  return (
    <div>
      {header}
      <StudentProgressView data={data} meLabel={t("My %")} />
    </div>
  );
}
