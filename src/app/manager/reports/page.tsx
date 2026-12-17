import { Suspense } from "react";
import { ReportsModule } from "@/components/admin/ReportsModule";

export default function ManagerReportsPage() {
  return (
    <Suspense fallback={<p>Loading reports…</p>}>
      <ReportsModule />
    </Suspense>
  );
}
