import { Suspense } from "react";
import { ProspectWorkspace } from "@/components/ProspectWorkspace";

export default function AdminProspectsPage() {
  return (
    <Suspense fallback={<p>Loading prospects…</p>}>
      <ProspectWorkspace />
    </Suspense>
  );
}
