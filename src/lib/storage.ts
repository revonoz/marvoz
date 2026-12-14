import { classifyCompanyAndIcp } from "./ai";
import { randomBytes } from "node:crypto";
import { db, digest, transaction } from "./db";
import type { ClientSession } from "./auth";
import type { FullReport, ReportSummary } from "./types";
import { findInvite } from "./invites";

export function stripReportForClient(report: FullReport): FullReport {
  const { adminPlaybook, ...scoring } = report.scoring;
  const { ownerSessionId, inviteCode, evidence, ...visible } = report;
  return {
    ...visible,
    target: { ...visible.target, input: report.target.domain },
    scoring: {
      ...scoring,
      modelUsed: scoring.mode === "gemini" ? "Gemini" : "Evidence engine",
    },
    analyzers: {
      ...report.analyzers,
      security: {
        ...report.analyzers.security,
        headers: report.analyzers.security.headers?.map((h) => ({ ...h, recommended: "" })) || [],
      },
    },
  };
}
export function canSessionAccessReport(report: FullReport, session: Pick<ClientSession, "isAdmin" | "sessionId">) {
  return session.isAdmin || (!!session.sessionId && report.ownerSessionId === session.sessionId);
}
function decode(row?: { body?: unknown }): FullReport | null {
  if (!row?.body) return null;
  // Exclude retired search samples and their re-scan flag from older saved reports.
  const { visibility, previousVisibility, ...r } = JSON.parse(String(row.body)) as FullReport & {
    visibility?: unknown;
    previousVisibility?: unknown;
  };
  if (r.features) {
    const { discover, visual, vision } = r.features;
    r.features = { discover, visual, vision };
  }
  // Return only benchmark fields, including for reports saved before the shorter format.
  r.competitors = r.competitors.map(
    ({
      input,
      domain,
      companyName,
      overallScore,
      grade,
      categoryScores,
      highlights,
      discoverySource,
      ageUnverified,
      socialUnverified,
      capabilities,
      error,
    }) => ({
      input,
      domain,
      companyName,
      overallScore,
      grade,
      categoryScores,
      highlights,
      discoverySource,
      ageUnverified,
      socialUnverified,
      capabilities,
      error,
    }),
  );
  // Earlier reports may contain multiple viewports. Keep the historical record intact on disk.
  if (r.visual) {
    r.visual.views = r.visual.views.filter((view) => view.device === "desktop").slice(0, 1);
    r.visual.vision = r.visual.vision?.filter((item) => item.device === "desktop").slice(0, 3);
    if (!r.visual.views.length)
      r.visual = { views: [], note: "Desktop capture unavailable. Re-scan to try again." };
  }
  // Pre-validation versions accepted partial profiles. Repair only the in-memory read.
  if (!r.scoring.companyProfile || !r.scoring.icpProfile) {
    const fallback = classifyCompanyAndIcp(r.target, r.analyzers.websiteInfo);
    r.scoring.companyProfile ??= fallback.companyProfile;
    r.scoring.icpProfile ??= fallback.icpProfile;
  }
  const p = r.scoring.companyProfile,
    i = r.scoring.icpProfile;
  if (p && !Array.isArray(p.coreOfferings)) p.coreOfferings = [];
  if (i)
    for (const key of ["targetIndustries", "decisionMakers", "buyingTriggers", "painPointsSolved"] as const) {
      if (!Array.isArray(i[key])) i[key] = [];
    }
  return r;
}
function previous(domain: string, owner: string, exclude: string) {
  return decode(
    db()
      .prepare(
        "SELECT body FROM reports WHERE owner=? AND domain=? AND id<>? ORDER BY created DESC,rowid DESC LIMIT 1",
      )
      .get(owner, domain.toLowerCase(), exclude),
  );
}
export async function getReport(id: string) {
  return decode(db().prepare("SELECT body FROM reports WHERE id=?").get(id));
}
export async function saveReport(report: FullReport, images: { desktop?: Buffer } = {}) {
  return transaction((sql) => {
    const domain = report.target.rootDomain.toLowerCase(),
      owner = report.ownerSessionId;
    const prev = owner && previous(domain, owner, report.id);
    const saved: FullReport = prev
      ? {
          ...report,
          previousCategories: Object.fromEntries(
            Object.entries(prev.scoring.categories).map(([key, c]) => [key, c.score]),
          ),
          previousReportId: prev.id,
          previousScore: prev.scoring.overallScore,
          scoreDelta: report.scoring.overallScore - prev.scoring.overallScore,
        }
      : report;
    sql
      .prepare("INSERT INTO reports VALUES(?,?,?,?,?)")
      .run(saved.id, owner || null, domain, saved.createdAt, JSON.stringify(saved));
    if (images.desktop) sql.prepare("INSERT INTO captures VALUES(?, 'desktop', ?)").run(saved.id, images.desktop);
    return saved;
  });
}
function summaries(
  limit: number,
  owner: string | null,
  admin: boolean,
  code?: string,
  offset = 0,
): ReportSummary[] {
  const filter = admin ? (code ? "WHERE upper(json_extract(body,'$.inviteCode'))=upper(?)" : "") : "WHERE owner=?";
  const params = admin ? (code ? [code] : []) : [owner];
  const rows = db()
    .prepare(
      `SELECT id,created AS createdAt,
    json_extract(body,'$.target.domain') AS domain, json_extract(body,'$.target.companyName') AS companyName,
    json_extract(body,'$.scoring.overallScore') AS overallScore, json_extract(body,'$.scoring.grade') AS grade,
    json_extract(body,'$.scoring.mode') AS mode,json_extract(body,'$.scoreDelta') AS scoreDelta,
    json_array_length(body,'$.competitors') AS competitorCount,json_extract(body,'$.scoring.companyProfile.industry') AS industry
    ${admin ? ", json_extract(body,'$.inviteCode') AS inviteCode" : ""}
    FROM reports ${filter} ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset);
  return rows as unknown as ReportSummary[];
}
export async function listReports(limit = 15, owner?: string | null, offset = 0) {
  return owner ? summaries(limit, owner, false, undefined, offset) : [];
}
export async function listAllReportsForAdmin(limit = -1, code?: string) {
  return summaries(limit, null, true, code);
}
export async function deleteReport(id: string) {
  return transaction((sql) => {
    if (!sql.prepare("DELETE FROM reports WHERE id=?").run(id).changes) return false;
    sql.prepare("DELETE FROM jobs WHERE id=?").run(id);
    return true;
  });
}
export async function clearAllReports() {
  return transaction((sql) => {
    sql.exec("DELETE FROM jobs WHERE state IN ('complete','failed')");
    return Number(sql.prepare("DELETE FROM reports").run().changes);
  });
}
export function createShare(id: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = Date.now() + 7 * 86400000;
  db().prepare("INSERT OR REPLACE INTO shares VALUES(?,?,?)").run(digest(token), id, expires);
  return { token, expires };
}
export function revokeShare(id: string) {
  db().prepare("DELETE FROM shares WHERE report=?").run(id);
}
export function sharedReport(token: string) {
  const report = decode(
    db()
      .prepare("SELECT r.body FROM reports r JOIN shares s ON r.id=s.report WHERE s.hash=? AND s.expires>?")
      .get(digest(token), Date.now()),
  );
  if (report?.inviteCode?.startsWith("INV-")) {
    const inv = findInvite(report.inviteCode);
    if (!inv || inv.revoked || (inv.expiresAt && Date.parse(inv.expiresAt) <= Date.now())) return null;
  }
  if (!report) return null;
  const { visual, ...shared } = stripReportForClient(report);
  return shared;
}
