import { privateAnswer } from "@/lib/sales/answers";
import { withReport } from "@/lib/sales/meter";
import { z } from "zod";
import { answerReportQuestion } from "@/lib/analyst";
import { checkRateLimit, getClientSession } from "@/lib/auth";
import {
  canSessionAccessReport,
  getReport,
  stripReportForClient,
} from "@/lib/storage";

const schema = z.object({
  reportId: z.string().min(1).max(100),
  question: z.string().trim().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["assistant", "user"]),
        content: z.string().max(1800),
      }),
    )
    .max(6)
    .default([]),
});
export async function POST(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated)
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Check the question length and try again." },
      { status: 400 },
    );
  const { reportId, question, history } = parsed.data;
  const report = await getReport(reportId);
  if (!report || !canSessionAccessReport(report, session))
    return Response.json({ error: "Report unavailable." }, { status: 404 });
  if (!checkRateLimit("chat:" + session.sessionId, 30, 60000).allowed)
    return Response.json(
      { error: "Please wait a minute before asking again." },
      { status: 429 },
    );
  const isStaff = session.isAdmin || Boolean(session.isManager);
  if (isStaff) {
    const local = await privateAnswer(reportId, question);
    if (local)
      return Response.json(
        { answer: local, mode: "evidence" },
        { headers: { "Cache-Control": "private, no-store" } },
      );
  }
  return Response.json(
    await withReport(reportId, () =>
      answerReportQuestion(
        isStaff ? report : stripReportForClient(report),
        question,
        isStaff ? [] : history,
        isStaff,
      ),
    ),
  );
}
