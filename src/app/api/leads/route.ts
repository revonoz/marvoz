import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  getClientSession,
  isStaffAuthenticated,
} from "@/lib/auth";
import { listLeads, saveLead } from "@/lib/leads";
import { canSessionAccessReport, getReport } from "@/lib/storage";

const field = z.string().trim().min(1).max(180);
const schema = z
  .object({
    reportId: field,
    email: z.string().trim().email().max(254).toLowerCase(),
    name: field,
    visitorCompany: field,
    role: field,
    challenge: z.string().trim().min(1).max(1400),
    preferredTime: z.string().trim().max(180).default(""),
    preference: z.enum(["Email", "Phone"]),
    phone: z.string().trim().max(40).default(""),
    consent: z.literal(true),
    requestType: z.enum(["Strategy session", "Growth roadmap"]),
  })
  .refine(
    (v) =>
      v.preference !== "Phone" || /\d{5,}/.test(v.phone.replace(/\D/g, "")),
  );

export async function GET(request: Request) {
  const staff = await isStaffAuthenticated(request);
  if (!staff) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 401 },
    );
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
    if (!checkRateLimit("lead:" + session.sessionId, 6, 60000).allowed)
      return NextResponse.json(
        { error: "Please wait a minute before trying again." },
        { status: 429 },
      );
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json(
        { error: "Check your contact details and consent." },
        { status: 400 },
      );
    const { reportId } = parsed.data;
    const report = await getReport(reportId);
    if (!report || !canSessionAccessReport(report, session)) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }

    const lead = await saveLead({
      ...parsed.data,
      domain: report.target.domain,
      companyName: report.target.companyName,
    });

    // Optional instant Slack/webhook alert (non-blocking, never fails lead capture)
    const webhookUrl = process.env.LEAD_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      const industry = report.scoring.companyProfile?.industry || "B2B";
      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `New ${lead.requestType} request from ${lead.name} (${lead.email}) regarding ${report.target.companyName} (${report.target.domain}) — ${report.scoring.overallScore}/100 (${report.scoring.grade}) [${industry}]`,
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

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to save meeting request." },
      { status: 500 },
    );
  }
}
