import { NextResponse } from "next/server";
import { isStaffAuthenticated } from "@/lib/auth";
import { clearAllReports, deleteReport } from "@/lib/storage";

export async function DELETE(request: Request) {
  if (!(await isStaffAuthenticated(request))) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 401 },
    );
  }

  try {
    const url = new URL(request.url);
    let all = url.searchParams.get("all") === "true";
    let id = url.searchParams.get("id")?.trim() || "";

    if (!all && !id) {
      const body = (await request.json().catch(() => ({}))) as {
        all?: boolean;
        id?: string;
      };
      all = body.all === true;
      id = (body.id || "").trim();
    }

    if (all) {
      const deletedCount = await clearAllReports();
      return NextResponse.json({ ok: true, deletedCount });
    }

    if (id) {
      const deleted = await deleteReport(id);
      if (!deleted) {
        return NextResponse.json(
          { error: "Report not found." },
          { status: 404 },
        );
      }
      return NextResponse.json({ ok: true, deletedId: id });
    }

    return NextResponse.json(
      { error: "Specify ?id=<reportId> or ?all=true." },
      { status: 400 },
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to delete report(s)." },
      { status: 500 },
    );
  }
}
