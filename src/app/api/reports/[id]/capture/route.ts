import { db } from "@/lib/db";
import { canSessionAccessReport, getReport } from "@/lib/storage";
import { getClientSession } from "@/lib/auth";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (new URL(req.url).searchParams.get("device") !== "desktop") return new Response(null, { status: 404 });
  const session = await getClientSession(req);
  const { id } = await params;
  const report = session.authenticated && (await getReport(id));
  if (!report || !canSessionAccessReport(report, session)) return new Response(null, { status: 404 });
  const row = db().prepare("SELECT bytes FROM captures WHERE report=? AND device='desktop'").get(id);
  return row?.bytes instanceof Uint8Array
    ? new Response(new Uint8Array(row.bytes), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" },
      })
    : new Response(null, { status: 404 });
}
