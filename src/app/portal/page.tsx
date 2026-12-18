import { ClientPortalView } from "@/components/gtm/ClientPortalView";
import {
  buildClientPortalProjection,
  resolvePortalSession,
  type ClientPortalProjection,
} from "@/lib/gtm/portal";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Client Service Portal — Marvoz",
  description:
    "Staff-invited client engagement portal for Marvoz Managed GTM and Assisted GTM clients.",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function ClientPortalPage() {
  const session = await resolvePortalSession();
  let initialPortal: ClientPortalProjection | null = null;
  if (session) {
    try {
      initialPortal = buildClientPortalProjection(session);
    } catch {
      initialPortal = null;
    }
  }
  return <ClientPortalView initialPortal={initialPortal} />;
}
