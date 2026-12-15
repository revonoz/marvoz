import { db } from "../db";
import { getReport } from "../storage";
import type { FullReport, LeadSubmission } from "../types";
import { initialAccount, type Dataset, type Account } from "./model";
import { baseFacts } from "./research";
import { assess } from "./insights";
import { plan, policy, usage } from "./meter";

function read(r: FullReport, account: string, body: string | undefined, seller = plan()) {
  const data: Dataset = body
    ? JSON.parse(body)
    : {
        facts: baseFacts(r),
        checked: r.createdAt,
        extended: false,
        failures: ["Private research has not completed."],
      };
  const stored = JSON.parse(account);
  const current: Account = { ...initialAccount, ...stored };
  if (body && !stored.stage) current.stage = "Research completed";
  return { data, assessment: assess(r, data, seller, current) };
}
export function dashboard() {
  const seller = plan();
  const rows = db()
    .prepare(
      `SELECT p.domain,p.account,r.body,r.id,r.created,x.state,x.body research,
 (SELECT count(*) FROM leads l JOIN reports t ON json_extract(l.body,'$.reportId')=t.id WHERE t.domain=p.domain) enquiries
 FROM prospects p JOIN reports r ON p.latest=r.id LEFT JOIN private_research x ON r.id=x.report ORDER BY p.updated DESC`,
    )
    .all();
  const accounts = rows.map((row) => {
    const r = JSON.parse(String(row.body)) as FullReport;
    const base = {
      id: String(row.id),
      domain: String(row.domain),
      created: String(row.created),
      gtm: r.scoring.overallScore,
      state: String(row.state || "Not run"),
      enquiries: Number(row.enquiries),
    };
    try {
      const { assessment: a } = read(
        r,
        String(row.account),
        row.research ? String(row.research) : undefined,
        seller,
      );
      return {
        ...base,
        company: a.company,
        size: a.size,
        industry: a.industry,
        location: a.location,
        confidence: a.confidence,
        opportunity: a.opportunity,
        priority: a.priority,
        services: a.services.map((s) => s.name),
        signals: a.signals.length,
        stage: a.account.stage,
        followUp: a.account.followUp,
      };
    } catch {
      return {
        ...base,
        company: r.target.companyName,
        size: "",
        industry: "Legacy report",
        location: "",
        confidence: 0,
        opportunity: null,
        priority: "Unqualified",
        services: [],
        signals: 0,
        stage: initialAccount.stage,
        followUp: "",
      };
    }
  });
  return { accounts, plan: seller, policy: policy(), usage: usage() };
}
export async function detail(id: string) {
  const report = await getReport(id);
  if (!report) return null;
  const domain = report.target.rootDomain.toLowerCase();
  const row = db()
    .prepare(
      "SELECT p.account,x.body,x.state FROM prospects p LEFT JOIN private_research x ON x.report=? WHERE p.domain=?",
    )
    .get(id, domain);
  if (!row) return null;
  const leads = db()
    .prepare(
      "SELECT l.body FROM leads l JOIN reports r ON json_extract(l.body,'$.reportId')=r.id WHERE r.domain=? ORDER BY l.created DESC",
    )
    .all(domain)
    .map((x) => JSON.parse(String(x.body)) as LeadSubmission);
  const history = db()
    .prepare(
      "SELECT id,created,json_extract(body,'$.scoring.overallScore') score,json_extract(body,'$.analyzers.websiteInfo.title') title,json_extract(body,'$.analyzers.websiteInfo.funnel.ctaIntentTier') intent,json_extract(body,'$.analyzers.socialFootprint.linkedInSnippet.followers') followers FROM reports WHERE domain=? ORDER BY created DESC LIMIT 10",
    )
    .all(domain)
    .map((x) => ({
      id: String(x.id),
      created: String(x.created),
      score: Number(x.score),
      title: String(x.title || ""),
      intent: String(x.intent || ""),
      followers: String(x.followers || ""),
    }));
  return {
    history,
    ...read(report, String(row.account), row.body ? String(row.body) : undefined),
    state: String(row.state || "Not run"),
    report,
    leads,
    usage: usage(id),
  };
}
export type Dashboard = ReturnType<typeof dashboard>;
export type Detail = NonNullable<Awaited<ReturnType<typeof detail>>>;
