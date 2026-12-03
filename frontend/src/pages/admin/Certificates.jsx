import CertificateRequestsPanel from "../../components/reports/CertificateRequestsPanel";

export default function AdminCertificates() {
  return (
    <CertificateRequestsPanel
      showClassTeacher
      canPrint
      description="Class teachers verify the requests; you approve them. View the application and preview the certificate, then Approve &amp; print — the student is told to collect it from your office."
    />
  );
}
