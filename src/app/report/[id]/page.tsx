import Link from "next/link";
import { redirect } from "next/navigation";
import { ReportView } from "@/components/ReportView";
import { getClientSession } from "@/lib/auth";
import {
  canSessionAccessReport,
  getReport,
  stripReportForClient,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function ReportPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
  params: Promise<{ id: string }>;
}) {
  const session = await getClientSession();
  if (!session.authenticated) {
    redirect("/");
  }

  const { id } = await params;
  const report = await getReport(id);
  if (!report || !canSessionAccessReport(report, session)) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-6 text-center">
        <h1 className="text-2xl font-bold text-[#181C1B]">Report Not Found</h1>
        <p className="mt-2 text-sm text-[#555E5B]">
          This report does not exist or belongs to another private client
          session.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-xl bg-[#143D32] px-5 py-2.5 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26]"
        >
          Back to Portal
        </Link>
      </main>
    );
  }

  const isStaff = session.isAdmin || Boolean(session.isManager);
  const preview = isStaff && (await searchParams).client === "1";
  const admin = isStaff && !preview;
  const dashboardHref = session.isAdmin ? "/admin" : "/manager";
  const dashboardLabel = session.isAdmin ? "Admin" : "Manager";
  return (
    <ReportView
      report={admin ? report : stripReportForClient(report)}
      isAdmin={admin}
      preview={preview}
      dashboardHref={dashboardHref}
      dashboardLabel={dashboardLabel}
    />
  );
}
