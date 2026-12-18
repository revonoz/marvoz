import { canSessionAccessReport, getReport } from "@/lib/storage";
import { after } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientSession } from "@/lib/auth";
import { enqueue, executeJob, readJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;
const input = z.object({
  query: z.string().trim().min(1).max(300),
  competitors: z.array(z.string().trim().max(255)).max(2).optional(),
  rescanOf: z.string().max(100).optional(),
  vision: z.boolean().optional(),
  discover: z.boolean().optional(),
  visual: z.boolean().optional(),
});
export async function POST(request: Request) {
  const session = await getClientSession(request);
  if (!session.sessionId)
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  const value = input.safeParse(await request.json().catch(() => null));
  if (!value.success)
    return Response.json(
      { error: "Enter a company and up to two competitors." },
      { status: 400 },
    );
  const original = value.data.rescanOf
    ? await getReport(value.data.rescanOf)
    : null;
  if (
    value.data.rescanOf &&
    (!original ||
      !canSessionAccessReport(original, session) ||
      original.target.domain !== value.data.query)
  )
    return Response.json(
      { error: "Original audit unavailable." },
      { status: 404 },
    );
  const rate = checkRateLimit("scan:" + session.sessionId);
  if (!rate.allowed)
    return Response.json(
      {
        error:
          "Scan limit reached. Retry in " + rate.retryAfterSec + " seconds.",
      },
      { status: 429 },
    );
  const id = enqueue(
    session.sessionId,
    { ...value.data, visual: false, vision: false },
    original?.inviteCode || session.inviteCode!,
    original?.ownerSessionId,
  );
  if (request.headers.get("prefer") === "respond-async") {
    after(() => executeJob(id));
    return Response.json({ id }, { status: 202 });
  }
  // Preserve the original streaming API for integrations.
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        await executeJob(id, (event) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            /* reader left */
          }
        });
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      },
    }),
    {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store",
      },
    },
  );
}
export async function GET(request: Request) {
  const { sessionId } = await getClientSession(request);
  if (!sessionId)
    return Response.json({ error: "Session expired." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") || undefined;
  const job = readJob(sessionId, id);
  if (job?.stale) after(() => executeJob(job.id));
  return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
}
