import { BuyerRoomView } from "@/components/gtm/BuyerRoomView";
import {
  buildBuyerRoomProjection,
  resolveRoomSession,
  type BuyerRoomProjection,
} from "@/lib/gtm/rooms";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Private Buyer Room — Marvoz",
  description:
    "Private, expiring, token-verified executive deal room prepared by Marvoz.",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function PrivateBuyerRoomPage() {
  const session = await resolveRoomSession();
  let initialRoom: BuyerRoomProjection | null = null;
  if (session) {
    try {
      initialRoom = buildBuyerRoomProjection(session);
    } catch {
      initialRoom = null;
    }
  }
  return <BuyerRoomView initialRoom={initialRoom} />;
}
