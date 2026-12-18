import { Suspense } from "react";
import { GtmWorkspace } from "@/components/gtm/GtmWorkspace";

export default function ManagerGtmPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-[#555E5B]">Loading GTM workspace…</p>}
    >
      <GtmWorkspace />
    </Suspense>
  );
}
