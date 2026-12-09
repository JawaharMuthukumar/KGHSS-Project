import PortalPageHeader from "../../components/portal/PortalPageHeader";
import MyLeavePanel from "../../components/leave/MyLeavePanel";
import { STUDENT_LEAVE_TYPES } from "../../components/leave/leaveConstants";
import { useT } from "../../i18n";

export default function MyLeave() {
  const { t } = useT();
  return (
    <div>
      <PortalPageHeader title={t("Leave Request")} description={t("Apply for leave or OD. Your class teacher approves it.")} />
      <MyLeavePanel types={STUDENT_LEAVE_TYPES} approverLabel="your class teacher" />
    </div>
  );
}
