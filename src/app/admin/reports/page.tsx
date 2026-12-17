import { Suspense } from "react";
import { ReportsModule } from "@/components/admin/ReportsModule";

export default function AdminReportsPage() {
  return (
    <Suspense fallback={<p>Loading reports…</p>}>
      <ReportsModule />
    </Suspense>
  );
}
