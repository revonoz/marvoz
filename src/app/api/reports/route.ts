import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/auth";
import { listReports } from "@/lib/storage";

export async function GET(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const offset = Math.max(0, Number.parseInt(new URL(request.url).searchParams.get("offset") || "0", 10) || 0);
  const reports = await listReports(16, session.sessionId, Math.min(offset, 1000000));
  return NextResponse.json({ reports: reports.slice(0, 15), hasMore: reports.length > 15 });
}
