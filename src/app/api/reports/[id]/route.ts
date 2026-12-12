import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/auth";
import { canSessionAccessReport, getReport, stripReportForClient } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getClientSession(request);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const report = await getReport(id);
  if (!report || !canSessionAccessReport(report, session)) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }
  return NextResponse.json({
    report: session.isAdmin ? report : stripReportForClient(report),
    isAdmin: session.isAdmin,
  });
}
