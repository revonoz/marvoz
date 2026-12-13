import { getClientSession } from "@/lib/auth";
import { canSessionAccessReport, createShare, getReport, revokeShare } from "@/lib/storage";

async function changeShare(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getClientSession(request);
  const { id } = await params;
  const report = session.authenticated && (await getReport(id));
  if (!report || !canSessionAccessReport(report, session))
    return Response.json({ error: "Report unavailable." }, { status: 404 });
  if (request.method === "DELETE") {
    revokeShare(id);
    return Response.json({ ok: true });
  }
  return Response.json(createShare(id), { headers: { "Cache-Control": "no-store" } });
}
export { changeShare as POST, changeShare as DELETE };
