import { Suspense } from "react";
import { CampaignWorkspace } from "@/components/CampaignWorkspace";

export default function ManagerCampaignsPage() {
  return (
    <Suspense fallback={<p>Loading campaigns…</p>}>
      <CampaignWorkspace />
    </Suspense>
  );
}
