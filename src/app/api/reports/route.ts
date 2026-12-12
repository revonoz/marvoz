import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/auth";
import { listReports } from "@/lib/storage";

export async function GET(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Strictly isolated: returns ONLY reports created in this caller's private session
  const reports = await listReports(15, session.sessionId);
  return NextResponse.json({ reports });
}
