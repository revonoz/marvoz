import { guidance } from "./sales/model";
import { plan, policy } from "./sales/meter";
import { classifyCompanyAndIcp } from "./ai";
import { randomBytes } from "node:crypto";
import { db, digest, transaction } from "./db";
import type { ClientSession } from "./auth";
import type { FullReport, ReportSummary } from "./types";
import { findInvite } from "./invites";

/** Strips numeric scores and internal lock teasers from client-facing summaries. */
export function sanitizeClientExecutiveSummary(text = "") {
  return text
    .replace(
      /\d+ prioritized remediation opportunities were identified and locked pending a strategy review call\./,
      "",
    )
    .replace(
      /\band scored \d+\s*\/\s*100(?:\s*\([A-F][+-]?\))?/gi,
      "and was reviewed",
    )
    .replace(/\b\d+\s*\/\s*100(?:\s*\([A-F][+-]?\))?/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function stripReportForClient(report: FullReport): FullReport {
  const {
    id,
    createdAt,
    features,
    previousScore,
    scoreDelta,
    previousCategories,
    visual,
    discoveryNote,
  } = report;
  const {
    websiteInfo: w,
    security: s,
    digitalFootprint: d,
    digitalAge: a,
    socialFootprint: soc,
  } = report.analyzers;
  const { domain, rootDomain, url, companyName, resolvedFromName } =
    report.target;
  const {
    mode,
    isB2B,
    b2bConfidence,
    b2bReason,
    overallScore,
    grade,
    companyProfile,
    icpProfile,
    pipelineLeak,
    categories,
    positioningAudit,
    executiveSummary,
    gtmReadiness,
  } = report.scoring;
  const safe = (lines: string[] = []) =>
    (lines || []).filter(
      (t) => !/founder|executive visibility|leader voice/i.test(t),
    );
  const cleanCats = Object.fromEntries(
    Object.entries(categories).map(([key, c]) => [
      key,
      {
        key: c.key,
        grade: c.grade,
        label: c.label,
        score: c.score,
        weight: c.weight,
        summary: c.summary,
        strengths: [] as string[],
        issues: [] as string[],
      },
    ]),
  ) as typeof categories;
  const guidanceData =
    w?.funnel && w.trust && s?.emailDeliverability
      ? guidance(report, plan())
      : undefined;
  const mail = s.emailDeliverability;
  const dimension = ({
    score,
    grade,
    verdict,
    summary,
  }: NonNullable<typeof gtmReadiness>["inboundCapture"]) => ({
    score,
    grade,
    verdict,
    summary,
    signals: [],
  });
  const check = (values?: string[]) => (values?.length ? ["Observed"] : []);
  return {
    id,
    createdAt,
    features,
    previousScore,
    scoreDelta,
    previousCategories,
    visual,
    discoveryNote,
    guidance: guidanceData,
    target: {
      domain,
      rootDomain,
      url,
      companyName,
      resolvedFromName,
      input: domain,
    },
    competitors: report.competitors.map(
      ({
        domain,
        companyName,
        grade,
        overallScore,
        categoryScores,
        capabilities,
        socialUnverified,
        emailUnverified,
        ageUnverified,
        error,
      }) => ({
        input: domain,
        domain,
        companyName,
        grade,
        overallScore,
        categoryScores,
        capabilities,
        socialUnverified,
        emailUnverified,
        ageUnverified,
        error,
        highlights: [],
      }),
    ),
    scoring: {
      mode,
      isB2B,
      b2bConfidence,
      b2bReason,
      overallScore,
      grade,
      companyProfile,
      icpProfile,
      pipelineLeak: {
        defaultDealSizeUsd: pipelineLeak?.defaultDealSizeUsd || 5000,
        defaultMonthlyVisitors: 2000,
        estimatedConversionDragPct: 0,
        outboundDeliverabilityRisk:
          pipelineLeak?.outboundDeliverabilityRisk || "Unknown",
        drivers: [],
      },
      categories: cleanCats,
      positioningAudit: {
        fiveSecondVerdict: positioningAudit?.fiveSecondVerdict,
        whatTheySell: positioningAudit?.whatTheySell,
        inferredIcp: positioningAudit?.inferredIcp,
        differentiationNote: "",
        jargonFlags: [],
      },
      executiveSummary: sanitizeClientExecutiveSummary(executiveSummary),
      gtmReadiness: gtmReadiness && {
        primaryMotion: gtmReadiness.primaryMotion,
        inboundCapture: dimension(gtmReadiness.inboundCapture),
        outboundAbm: dimension(gtmReadiness.outboundAbm),
        socialAuthority: dimension(gtmReadiness.socialAuthority),
        aiSearchGeo: dimension(gtmReadiness.aiSearchGeo),
      },
      criticalGaps: guidanceData?.barriers.map((b) => b.finding) ?? [],
      topStrengths: safe(report.scoring.topStrengths),
      lockedFixCount: 0,
      lockedFixTeasers: [],
      modelUsed: mode === "gemini" ? "Gemini" : "Evidence engine",
    },
    analyzers: {
      websiteInfo: {
        reachable: w.reachable,
        statusCode: w.statusCode,
        finalUrl: w.finalUrl,
        title: w.title,
        metaDescription: w.metaDescription,
        canonical: "",
        ogTitle: "",
        ogDescription: "",
        ogImage: "",
        h1: [],
        h2: [],
        h3Count: 0,
        wordCount: 0,
        totalImages: 0,
        imagesWithAlt: 0,
        altCoveragePct: 0,
        bodyTextSample: "",
        aboutPageText: "",
        internalLinkSample: [],
        keyPages: [],
        heroText: "",
        funnel: {
          primaryCtas: [],
          hasDemoCta: w.funnel?.hasDemoCta,
          hasTrialCta: w.funnel?.hasTrialCta,
          hasContactCta: w.funnel?.hasContactCta,
          hasPublicPricing: w.funnel?.hasPublicPricing,
          formCount: w.funnel?.formCount,
          maxFormFields: w.funnel?.maxFormFields,
          bookingTools: check(w.funnel?.bookingTools),
          interactiveDemoTools: check(w.funnel?.interactiveDemoTools),
          chatTools: [],
          ctaIntentTier: w.funnel?.ctaIntentTier,
        },
        trust: {
          hasCaseStudies: w.trust?.hasCaseStudies,
          hasCustomerLogos: w.trust?.hasCustomerLogos,
          hasTestimonials: w.trust?.hasTestimonials,
          hasTrustCenter: w.trust?.hasTrustCenter,
          reviewBadges: [],
          complianceMarkers: [],
        },
        growth: { careersPageExists: false, atsTools: [] },
      },
      security: {
        isHttps: s.isHttps,
        redirectsToHttps: s.redirectsToHttps,
        tls: {
          valid: s.tls?.valid,
          issuer: "",
          validTo: "",
          daysRemaining: null,
          protocol: "",
        },
        headers: [],
        emailDeliverability: {
          dnsUnknown: mail?.dnsUnknown,
          hasSpf: mail?.hasSpf,
          hasDmarc: mail?.hasDmarc,
          dmarcPolicy: mail?.dmarcPolicy,
          mxProvider: "",
          spfRecord: "",
          dmarcRecord: "",
          mxRecords: [],
          dkimSelectorsFound: [],
        },
      },
      digitalFootprint: {
        hasRobotsTxt: d.hasRobotsTxt,
        hasSitemapXml: d.hasSitemapXml,
        hasLlmsTxt: d.hasLlmsTxt,
        aiCrawlers: (d.aiCrawlers || []).map(({ bot, allowed }) => ({
          bot,
          allowed,
          rule: "",
        })),
        jsonLdTypes: [],
        contentVelocity: d.contentVelocity,
        subdomains: [],
        martech: {
          analytics: [],
          crmAndMap: [],
          adPixels: [],
          hostingCdn: [],
          cmsAndFramework: [],
        },
      },
      socialFootprint: {
        profiles: (soc.profiles || []).map(
          ({ platform, url, handle, status, external, note }) => ({
            platform,
            url,
            handle,
            status,
            external,
            note,
            statusCode: null,
          }),
        ),
        detectedCount: soc.detectedCount,
        hasLinkedIn: soc.hasLinkedIn,
        linkedCount: soc.linkedCount,
        linkedInOnSite: soc.linkedInOnSite,
        handleConsistency: soc.handleConsistency,
        notes: [],
        reviewDirectories: soc.reviewDirectories?.map(({ platform, url }) => ({
          platform,
          url,
          title: platform,
        })),
      },
      digitalAge: a,
    },
  };
}
export function canSessionAccessReport(
  report: FullReport,
  session: Pick<ClientSession, "isAdmin" | "isManager" | "sessionId">,
) {
  return (
    session.isAdmin ||
    Boolean(session.isManager) ||
    (!!session.sessionId && report.ownerSessionId === session.sessionId)
  );
}
function decode(row?: { body?: unknown }): FullReport | null {
  if (!row?.body) return null;
  // Exclude retired search samples and their re-scan flag from older saved reports.
  const { visibility, previousVisibility, ...r } = JSON.parse(
    String(row.body),
  ) as FullReport & {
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
      emailUnverified,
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
      emailUnverified,
      ageUnverified,
      socialUnverified,
      capabilities,
      error,
    }),
  );
  // Earlier reports may contain multiple viewports. Keep the historical record intact on disk.
  if (r.visual) {
    r.visual.views = r.visual.views
      .filter((view) => view.device === "desktop")
      .slice(0, 1);
    r.visual.vision = r.visual.vision
      ?.filter((item) => item.device === "desktop")
      .slice(0, 3);
    if (!r.visual.views.length)
      r.visual = {
        views: [],
        note: "Desktop capture unavailable. Re-scan to try again.",
      };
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
    for (const key of [
      "targetIndustries",
      "decisionMakers",
      "buyingTriggers",
      "painPointsSolved",
    ] as const) {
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
export async function saveReport(
  report: FullReport,
  images: { desktop?: Buffer } = {},
) {
  return transaction((sql) => {
    const domain = report.target.rootDomain.toLowerCase(),
      owner = report.ownerSessionId;
    const prev = owner && previous(domain, owner, report.id);
    const saved: FullReport = prev
      ? {
          ...report,
          previousCategories: Object.fromEntries(
            Object.entries(prev.scoring.categories).map(([key, c]) => [
              key,
              c.score,
            ]),
          ),
          previousReportId: prev.id,
          previousScore: prev.scoring.overallScore,
          scoreDelta: report.scoring.overallScore - prev.scoring.overallScore,
        }
      : report;
    sql
      .prepare("INSERT INTO reports VALUES(?,?,?,?,?)")
      .run(
        saved.id,
        owner || null,
        domain,
        saved.createdAt,
        JSON.stringify(saved),
      );
    sql
      .prepare(
        "INSERT INTO prospects(domain,latest,updated) VALUES(?,?,?) ON CONFLICT(domain) DO UPDATE SET latest=excluded.latest,updated=excluded.updated WHERE prospects.updated<=excluded.updated",
      )
      .run(domain, saved.id, saved.createdAt);
    if (policy().auto)
      sql
        .prepare(
          "INSERT INTO private_research(report,domain,state,updated) VALUES(?,?,'queued',?)",
        )
        .run(saved.id, domain, Date.now());
    if (images.desktop)
      sql
        .prepare("INSERT INTO captures VALUES(?, 'desktop', ?)")
        .run(saved.id, images.desktop);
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
  const filter = admin
    ? code
      ? "WHERE upper(json_extract(body,'$.inviteCode'))=upper(?)"
      : ""
    : "WHERE owner=?";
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
export async function listReports(
  limit = 15,
  owner?: string | null,
  offset = 0,
) {
  return owner ? summaries(limit, owner, false, undefined, offset) : [];
}
export async function listAllReportsForAdmin(limit = -1, code?: string) {
  return summaries(limit, null, true, code);
}
export async function deleteReport(id: string) {
  return transaction((sql) => {
    if (!sql.prepare("DELETE FROM reports WHERE id=?").run(id).changes)
      return false;
    sql.prepare("DELETE FROM jobs WHERE id=?").run(id);
    sql.prepare("UPDATE usage_log SET report=NULL WHERE report=?").run(id);
    const p = sql
      .prepare("SELECT domain FROM prospects WHERE latest=?")
      .get(id);
    if (p) {
      const prev = sql
        .prepare(
          "SELECT id,created FROM reports WHERE domain=? ORDER BY created DESC LIMIT 1",
        )
        .get(p.domain);
      if (prev)
        sql
          .prepare("UPDATE prospects SET latest=?,updated=? WHERE domain=?")
          .run(prev.id, prev.created, p.domain);
      else sql.prepare("DELETE FROM prospects WHERE domain=?").run(p.domain);
    }
    return true;
  });
}
export async function clearAllReports() {
  return transaction((sql) => {
    sql.exec(
      "DELETE FROM prospects;DELETE FROM source_cache;UPDATE usage_log SET report=NULL WHERE report IN (SELECT id FROM reports);",
    );
    sql.exec("DELETE FROM jobs WHERE state IN ('complete','failed')");
    return Number(sql.prepare("DELETE FROM reports").run().changes);
  });
}
export function createShare(id: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = Date.now() + 7 * 86400000;
  db()
    .prepare("INSERT OR REPLACE INTO shares VALUES(?,?,?)")
    .run(digest(token), id, expires);
  return { token, expires };
}
export function revokeShare(id: string) {
  db().prepare("DELETE FROM shares WHERE report=?").run(id);
}
export function sharedReport(token: string) {
  const report = decode(
    db()
      .prepare(
        "SELECT r.body FROM reports r JOIN shares s ON r.id=s.report WHERE s.hash=? AND s.expires>?",
      )
      .get(digest(token), Date.now()),
  );
  if (report?.inviteCode?.startsWith("INV-")) {
    const inv = findInvite(report.inviteCode);
    if (
      !inv ||
      inv.revoked ||
      (inv.expiresAt && Date.parse(inv.expiresAt) <= Date.now())
    )
      return null;
  }
  if (!report) return null;
  const { visual, ...shared } = stripReportForClient(report);
  return shared;
}
