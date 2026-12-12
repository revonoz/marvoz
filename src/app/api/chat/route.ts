import { NextResponse } from "next/server";
import { answerReportQuestion } from "@/lib/ai";
import { getClientSession } from "@/lib/auth";
import { canSessionAccessReport, getReport } from "@/lib/storage";
import type { ChatMessage } from "@/lib/types";

export async function POST(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      reportId?: string;
      question?: string;
      history?: ChatMessage[];
    };

    if (!body.reportId || !body.question?.trim()) {
      return NextResponse.json({ error: "reportId and question are required." }, { status: 400 });
    }

    const report = await getReport(body.reportId);
    if (!report || !canSessionAccessReport(report, session)) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }

    const answer = await answerReportQuestion(
      report,
      body.question.trim(),
      Array.isArray(body.history) ? body.history : []
    );
    return NextResponse.json({ answer });
  } catch {
    return NextResponse.json({ error: "Failed to answer question." }, { status: 500 });
  }
}
