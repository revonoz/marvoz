import { notFound } from "next/navigation";
import { sharedReport } from "@/lib/storage";
import { ReportView } from "@/components/ReportView";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function Shared({ params }: { params: Promise<{ token: string }> }) {
  const report = sharedReport((await params).token);
  if (!report) notFound();
  return <ReportView report={report} shared />;
}
