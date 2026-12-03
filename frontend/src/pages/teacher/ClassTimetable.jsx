import PortalPageHeader from "../../components/portal/PortalPageHeader";
import EmptyState from "../../components/portal/EmptyState";
import ClassTimetableEditor from "../../components/timetable/ClassTimetableEditor";
import { useMyTeacherProfile } from "../../hooks/useMyTeacherProfile";

export default function ClassTimetable() {
  const { classCode, loading: loadingProfile } = useMyTeacherProfile();

  if (!loadingProfile && !classCode) {
    return (
      <div>
        <PortalPageHeader title="Class Timetable" />
        <EmptyState
          icon="CalendarRange"
          title="You are not a Class Teacher"
          description="The class timetable is shown to the Class Teacher. See My Timetable for your own periods."
        />
      </div>
    );
  }

  return (
    <div>
      <PortalPageHeader title="Class Timetable" description={classCode ? `Class ${classCode}` : undefined} />
      {classCode && <ClassTimetableEditor key={classCode} classCode={classCode} readOnly />}
    </div>
  );
}
