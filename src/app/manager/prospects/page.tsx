import { Suspense } from "react";
import { ProspectWorkspace } from "@/components/ProspectWorkspace";

export default function ManagerProspectsPage() {
  return (
    <Suspense fallback={<p>Loading prospects…</p>}>
      <ProspectWorkspace />
    </Suspense>
  );
}
