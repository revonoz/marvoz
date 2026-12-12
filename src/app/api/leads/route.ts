import { NextResponse } from "next/server";
import { getClientSession, isAdminAuthenticated } from "@/lib/auth";
import { listLeads, saveLead } from "@/lib/leads";
import { canSessionAccessReport, getReport } from "@/lib/storage";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function GET(request: Request) {
  const admin = await isAdminAuthenticated(request);
  if (!admin) {
    return NextResponse.json({ error: "Admin access required." }, { status: 401 });
  }
  const leads = await listLeads(50);
  return NextResponse.json({ leads });
}

export async function POST(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await request.json()) as {
      reportId?: string;
      email?: string;
      name?: string;
    };

    const reportId = (body.reportId || "").trim();
    const email = (body.email || "").trim().toLowerCase();
    const name = (body.name || "").trim();

    if (!reportId) {
      return NextResponse.json({ error: "reportId is required." }, { status: 400 });
    }
    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json({ error: "Please enter a valid work email address." }, { status: 400 });
    }

    const report = await getReport(reportId);
    if (!report || !canSessionAccessReport(report, session)) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }

    const lead = await saveLead({
      reportId,
      domain: report.target.domain,
      companyName: report.target.companyName,
      email,
      name: name || "Client",
    });

    // Optional instant Slack/webhook alert (non-blocking, never fails lead capture)
    const webhookUrl = process.env.LEAD_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      const industry = report.scoring.companyProfile?.industry || "B2B";
      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `New B2B Audit Meeting Request: ${lead.name} (${lead.email}) unlocked fixes for ${report.target.companyName} (${report.target.domain}) — ${report.scoring.overallScore}/100 (${report.scoring.grade}) [${industry}]`,
          companyName: report.target.companyName,
          domain: report.target.domain,
          industry,
          overallScore: report.scoring.overallScore,
          grade: report.scoring.grade,
          name: lead.name,
          email: lead.email,
          reportId,
        }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }

    return NextResponse.json({ ok: true, lead }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to save meeting request." }, { status: 500 });
  }
}
