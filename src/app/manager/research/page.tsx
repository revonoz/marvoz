import { Suspense } from "react";
import { ResearchModule } from "@/components/admin/ResearchModule";

export default function ManagerResearchPage() {
  return (
    <Suspense fallback={<p>Loading AI research tables…</p>}>
      <ResearchModule />
    </Suspense>
  );
}
