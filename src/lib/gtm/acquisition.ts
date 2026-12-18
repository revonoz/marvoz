import { z } from "zod";
import { extractRootDomain, validateB2BDomain } from "../analyzers/resolve";
import { db } from "../db";
import {
  campaignDisplayName,
  matchesExclusion,
  newTarget,
  sourceDomain,
  type Campaign,
  type Target,
} from "../sales/campaign";
import { policy, usage } from "../sales/meter";
import { barriers } from "../sales/model";
import { loadCampaignPortfolio } from "../sales/onboardingStore";
import { googleProfiles } from "../serpApi";
import type { FullReport, LeadSubmission } from "../types";
import { providerKey } from "../vault";
import { requestSearch, SearchError } from "../webSearch";
import { growthLabId } from "./lab";
import type { Context, Item, Mode } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
  updateCampaign,
} from "./store";

// ---------------------------------------------------------------------------
// Public Types & Constants (safe for `import type` in client components)
// ---------------------------------------------------------------------------

export const ACQUISITION_STATUSES = [
  "review",
  "qualified",
  "excluded",
] as const;
export type AcquisitionStatus = (typeof ACQUISITION_STATUSES)[number];

export const ACQUISITION_SOURCES = [
  "audit_report",
  "enquiry",
  "signal",
  "candidate",
  "lab_target",
  "live_discovery",
  "manual",
] as const;
export type AcquisitionSource = (typeof ACQUISITION_SOURCES)[number];

export const ACQUISITION_PROGRAMS = [
  "market_entry",
  "acquisition",
  "dormant_recovery",
  "readiness",
] as const;
export type AcquisitionProgram = (typeof ACQUISITION_PROGRAMS)[number];

export const CONFIRMATION_STATUSES = [
  "unknown",
  "estimated",
  "confirmed",
] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const URGENCY_TIMELINES = [
  "",
  "immediate_30d",
  "quarter_90d",
  "later",
  "none",
] as const;
export type UrgencyTimeline = (typeof URGENCY_TIMELINES)[number];

export const RUBRIC_WEIGHTS = {
  need: 25,
  growth: 20,
  affordability: 20,
  urgency: 15,
  access: 10,
  recurring: 10,
} as const;

export type RubricDimensionKey = keyof typeof RUBRIC_WEIGHTS;

export type EvidenceBasis = "confirmed" | "estimated" | "insufficient";

export type RubricEvidence = {
  source: string;
  detail: string;
  url?: string;
  basis: "confirmed" | "estimated" | "observed";
};

export type RubricDimension = {
  key: RubricDimensionKey;
  label: string;
  weight: number;
  score: number;
  basis: EvidenceBasis;
  explanation: string;
  evidence: RubricEvidence[];
};

export type AffordabilityAssessment = {
  status: ConfirmationStatus;
  confirmedBudgetInr: number | null;
  confirmedNote: string;
  estimatedBand: "high" | "medium" | "low" | "unknown";
  estimatedSignals: string[];
};

export type UrgencyAssessment = {
  status: ConfirmationStatus;
  confirmedTimeline: UrgencyTimeline;
  confirmedNote: string;
  estimatedSignals: string[];
};

export type AcquisitionBuyer = {
  name: string;
  role: string;
  email: string;
  phone: string;
  linkedin: string;
  basis: EvidenceBasis;
};

export type AuditHandoffRecord = {
  handedOffAt: string;
  handedOffBy: string;
  targetId: string;
  note: string;
  taskId: string;
  safeEvidence: string[];
};

export type FollowUpLogEntry = {
  at: string;
  actor: string;
  outcome: string;
  nextStep: string;
  nextFollowUpDate: string;
};

export type AcquisitionSourceSnapshot = {
  reportId: string;
  reportCreatedAt: string;
  auditOverallScore: number | null;
  auditGrade: string;
  auditBarriers: string[];
  auditSummary: string;
  enquiryCount: number;
  latestEnquiryAt: string;
  enquiryRequestType: string;
  enquiryChallenge: string;
  enquiryPreferredTime: string;
  signalCount: number;
  recentSignalCount: number;
  signalHighlights: string[];
  candidateId: string;
  candidateEvidence: string;
  companySize: string;
  fundingOrScale: string;
  hiringActive: boolean;
  hiringFocus: string;
  crmStack: string[];
  adPixels: string[];
  domainAgeYears: number | null;
  maturityTier: string;
  isB2B: boolean | null;
  defaultDealSizeUsd: number | null;
  hasCaseStudies: boolean | null;
  hasBookingOrDemo: boolean | null;
  fiveSecondVerdict: string;
  deliverabilityRisk: string;
  founderLedDetected: boolean;
  publicLeadership: string[];
  dormantSignals: boolean;
  expansionSignals: boolean;
};

export type AcquisitionItemData = {
  // Core contract fields from growth-plan
  score: number;
  service: string;
  reasons: string[];
  qualifiedAt?: string;

  // Identity & sourcing
  company: string;
  website: string;
  domain: string;
  industry: string;
  geography: string;
  sources: AcquisitionSource[];
  sourceNote: string;
  citations: Array<{ url: string; title: string; snippet: string }>;

  // Structured 25/20/20/15/10/10 rubric (not a revenue/close forecast)
  rubricVersion: number;
  rubricNote: string;
  confirmedPoints: number;
  estimatedPoints: number;
  dimensions: RubricDimension[];

  // Explicitly separated estimated vs confirmed affordability & urgency
  affordability: AffordabilityAssessment;
  urgency: UrgencyAssessment;

  // Service & program recommendation
  recommendedMode: Mode;
  recommendedProgram: AcquisitionProgram;
  modeOverride: "auto" | Mode;
  programOverride: "auto" | AcquisitionProgram;
  recommendationRationale: string;

  // Staff discovery inputs & qualification workflow
  needSummary: string;
  growthNotes: string;
  buyer: AcquisitionBuyer;
  decisionRationale: string;
  decidedBy: string;
  decidedAt: string;
  nextStep: string;
  followUpDate: string;
  followUpLog: FollowUpLogEntry[];
  excludedMatch: boolean;
  exclusionReason: string;

  // Handoffs & snapshot
  auditHandoff: AuditHandoffRecord | null;
  snapshot: AcquisitionSourceSnapshot;
  lastEvaluatedAt: string;
};

export type AcquisitionSummary = {
  labId: string;
  role: "admin" | "manager";
  rubricNote: string;
  icpDefaults: {
    market: string;
    offer: string;
    roles: string;
    exclusions: string;
  };
  availableSources: {
    auditReports: number;
    enquiries: number;
    labSignals: number;
    labCandidates: number;
    labTargets: number;
    existingClientDomainsGuarded: number;
  };
  liveDiscovery:
    | {
        allowed: true;
        providers: {
          exa: { configured: boolean; remainingMonth: number };
          serpapi: { configured: boolean; remainingMonth: number };
        };
      }
    | {
        allowed: false;
        providers: null;
      };
  funnelStats: {
    total: number;
    review: number;
    qualified: number;
    excluded: number;
    promoted: number;
    handedOffToAudits: number;
    confirmedAffordability: number;
    confirmedUrgency: number;
    followUpsDue: number;
  };
};

export const PROGRAM_LABELS: Record<AcquisitionProgram, string> = {
  market_entry: "Market Entry Program",
  acquisition: "Acquisition Program",
  dormant_recovery: "Dormant Recovery Program",
  readiness: "GTM Readiness Program",
};

export const MODE_LABELS: Record<Mode, string> = {
  managed: "Managed GTM",
  assisted: "Assisted GTM",
};

export const RUBRIC_DISCLAIMER =
  "Qualification rubric (25 Need / 20 Commercial Growth / 20 Affordability / 15 Urgency / 10 Decision-Maker Access / 10 Recurring Fit) reflects current evidence only — not a close or revenue forecast.";

const MAX_TARGETS_PER_CAMPAIGN = 200;

// ---------------------------------------------------------------------------
// Strict Zod Action Schemas
// ---------------------------------------------------------------------------

const isoDateOrEmpty = z.union([z.literal(""), z.iso.date()]);
const httpsUrlOrEmpty = z.union([
  z.literal(""),
  z.string().trim().max(300).pipe(z.url({ protocol: /^https$/ })),
]);

const summarySchema = z.strictObject({}).optional().default({});

const ingestSchema = z.strictObject({
  sources: z
    .array(
      z.enum([
        "audit_report",
        "enquiry",
        "signal",
        "candidate",
        "lab_target",
      ]),
    )
    .min(1)
    .max(5)
    .optional()
    .default(["audit_report", "enquiry", "signal", "candidate", "lab_target"]),
  industryFilter: z.string().trim().max(120).optional().default(""),
  geographyFilter: z.string().trim().max(120).optional().default(""),
  limit: z.number().int().min(1).max(100).optional().default(50),
});

const discoverLiveSchema = z.strictObject({
  authorizeLiveSearch: z.literal(true),
  query: z.string().trim().max(240).optional().default(""),
  industry: z.string().trim().max(120).optional().default(""),
  geography: z.string().trim().max(120).optional().default(""),
  provider: z.enum(["auto", "exa", "serpapi"]).optional().default("auto"),
  limit: z.number().int().min(1).max(15).optional().default(8),
});

const addManualSchema = z.strictObject({
  company: z.string().trim().min(1).max(160),
  website: z.string().trim().min(3).max(500),
  industry: z.string().trim().max(120).optional().default(""),
  geography: z.string().trim().max(120).optional().default(""),
  companySize: z.string().trim().max(100).optional().default(""),
  needSummary: z.string().trim().max(1200).optional().default(""),
  growthNotes: z.string().trim().max(1200).optional().default(""),
  sourceNote: z.string().trim().max(240).optional().default("Manual entry"),
  buyerName: z.string().trim().max(120).optional().default(""),
  buyerRole: z.string().trim().max(120).optional().default(""),
  buyerEmail: z.string().trim().max(200).optional().default(""),
  buyerPhone: z.string().trim().max(50).optional().default(""),
  buyerLinkedin: httpsUrlOrEmpty.optional().default(""),
  affordabilityStatus: z
    .enum(CONFIRMATION_STATUSES)
    .optional()
    .default("unknown"),
  confirmedBudgetInr: z
    .number()
    .int()
    .min(0)
    .max(50_000_000)
    .nullable()
    .optional()
    .default(null),
  affordabilityNote: z.string().trim().max(600).optional().default(""),
  urgencyStatus: z.enum(CONFIRMATION_STATUSES).optional().default("unknown"),
  confirmedTimeline: z.enum(URGENCY_TIMELINES).optional().default(""),
  urgencyNote: z.string().trim().max(600).optional().default(""),
  nextStep: z.string().trim().max(600).optional().default(""),
  followUpDate: isoDateOrEmpty.optional().default(""),
  promoteToCampaign: z.boolean().optional().default(false),
});

const qualifySchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  status: z.enum(ACQUISITION_STATUSES),
  decisionRationale: z.string().trim().max(1200).optional().default(""),
  nextStep: z.string().trim().max(600).optional().default(""),
  followUpDate: isoDateOrEmpty.optional().default(""),
  createFollowUpTask: z.boolean().optional().default(false),
  industry: z.string().trim().max(120).optional(),
  geography: z.string().trim().max(120).optional(),
  needSummary: z.string().trim().max(1200).optional(),
  growthNotes: z.string().trim().max(1200).optional(),
  buyerName: z.string().trim().max(120).optional(),
  buyerRole: z.string().trim().max(120).optional(),
  buyerEmail: z.string().trim().max(200).optional(),
  buyerPhone: z.string().trim().max(50).optional(),
  buyerLinkedin: httpsUrlOrEmpty.optional(),
  affordabilityStatus: z.enum(CONFIRMATION_STATUSES).optional(),
  confirmedBudgetInr: z
    .number()
    .int()
    .min(0)
    .max(50_000_000)
    .nullable()
    .optional(),
  affordabilityNote: z.string().trim().max(600).optional(),
  urgencyStatus: z.enum(CONFIRMATION_STATUSES).optional(),
  confirmedTimeline: z.enum(URGENCY_TIMELINES).optional(),
  urgencyNote: z.string().trim().max(600).optional(),
  modeOverride: z.enum(["auto", "managed", "assisted"]).optional(),
  programOverride: z
    .enum([
      "auto",
      "market_entry",
      "acquisition",
      "dormant_recovery",
      "readiness",
    ])
    .optional(),
});

const promoteSchema = z.strictObject({
  ids: z.array(z.string().trim().min(1).max(128)).min(1).max(50),
});

const recomputeSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
});

const handoffAuditSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  note: z.string().trim().max(1000).optional().default(""),
  createTask: z.boolean().optional().default(true),
});

const completeFollowUpSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  outcome: z.string().trim().min(1).max(1200),
  nextStep: z.string().trim().max(600).optional().default(""),
  nextFollowUpDate: isoDateOrEmpty.optional().default(""),
  taskId: z.string().trim().max(128).optional().default(""),
});

const removeSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

// ---------------------------------------------------------------------------
// Utility & Guard Helpers
// ---------------------------------------------------------------------------

function parseInput<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `${path}${issue?.message || "Invalid request payload."}`,
      400,
    );
  }
  return parsed.data;
}

function cleanText(value: unknown, maxLen = 400): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}


function assertNoSecrets(...values: Array<string | undefined | null>) {
  const pattern =
    /\b(sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{20,})\b/i;
  for (const v of values) {
    if (v && pattern.test(v)) {
      throw new Problem(
        "Credential-like secret strings are not allowed in acquisition fields.",
        400,
      );
    }
  }
}

function assertGrowthLab(ctx: Context): string {
  const labId = growthLabId();
  if (ctx.campaign.id !== labId) {
    throw new Problem(
      "Acquisition is only available inside Marvoz Growth Lab.",
      403,
    );
  }
  return labId;
}


function normalizeWebsiteUrl(
  raw: string,
): { url: string; domain: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;
  try {
    const parsed = new URL(candidate);
    if (!["https:", "http:"].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || !host.includes(".")) return null;
    const domain = extractRootDomain(host);
    if (!domain || !domain.includes(".")) return null;
    return {
      url: `https://${host}${parsed.pathname === "/" ? "" : parsed.pathname}`.slice(
        0,
        500,
      ),
      domain,
    };
  } catch {
    return null;
  }
}

function companyNameFromDomain(domain: string): string {
  const base = domain.split(".")[0] || domain;
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function daysSince(iso: string): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
}

function matchesFilterText(filter: string, haystack: string): boolean {
  const terms = filter
    .toLowerCase()
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (terms.length === 0) return true;
  const target = haystack.toLowerCase();
  return terms.some((t) => target.includes(t));
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Collect public website root domains of existing active Marvoz clients
 * (excluding Growth Lab itself) so agency acquisition never pulls or pitches
 * active clients or mixes their workspace data.
 */
function loadActiveClientDomains(labId: string): Set<string> {
  const domains = new Set<string>();
  const data = loadCampaignPortfolio();
  for (const meta of data.clients ?? []) {
    if (meta.id === labId) continue;
    const d1 = sourceDomain(meta.website || "");
    if (d1) domains.add(d1);
    const entry = data.portfolio[meta.id];
    if (entry && "website" in entry && typeof entry.website === "string") {
      const d2 = sourceDomain(entry.website);
      if (d2) domains.add(d2);
    }
  }
  return domains;
}

function emptySnapshot(): AcquisitionSourceSnapshot {
  return {
    reportId: "",
    reportCreatedAt: "",
    auditOverallScore: null,
    auditGrade: "",
    auditBarriers: [],
    auditSummary: "",
    enquiryCount: 0,
    latestEnquiryAt: "",
    enquiryRequestType: "",
    enquiryChallenge: "",
    enquiryPreferredTime: "",
    signalCount: 0,
    recentSignalCount: 0,
    signalHighlights: [],
    candidateId: "",
    candidateEvidence: "",
    companySize: "",
    fundingOrScale: "",
    hiringActive: false,
    hiringFocus: "",
    crmStack: [],
    adPixels: [],
    domainAgeYears: null,
    maturityTier: "",
    isB2B: null,
    defaultDealSizeUsd: null,
    hasCaseStudies: null,
    hasBookingOrDemo: null,
    fiveSecondVerdict: "",
    deliverabilityRisk: "",
    founderLedDetected: false,
    publicLeadership: [],
    dormantSignals: false,
    expansionSignals: false,
  };
}


// ---------------------------------------------------------------------------
// Existing Source Readers (strictly public/agency-authorized & Lab-scoped)
// ---------------------------------------------------------------------------

type AuditReportRecord = {
  reportId: string;
  domain: string;
  url: string;
  company: string;
  createdAt: string;
  industry: string;
  geography: string;
  companySize: string;
  fundingOrScale: string;
  overallScore: number;
  grade: string;
  isB2B: boolean;
  barriers: string[];
  summary: string;
  hiringActive: boolean;
  hiringFocus: string;
  crmStack: string[];
  adPixels: string[];
  domainAgeYears: number | null;
  maturityTier: string;
  defaultDealSizeUsd: number | null;
  hasCaseStudies: boolean;
  hasBookingOrDemo: boolean;
  fiveSecondVerdict: string;
  deliverabilityRisk: string;
  founderLedDetected: boolean;
  publicLeadership: string[];
  expansionSignals: boolean;
  citations: Array<{ url: string; title: string; snippet: string }>;
};

function loadProspectAuditReports(
  activeClientDomains: Set<string>,
  limit = 120,
): AuditReportRecord[] {
  const rows = db()
    .prepare(
      `SELECT p.domain, r.id, r.created, r.body
       FROM prospects p
       JOIN reports r ON p.latest = r.id
       ORDER BY p.updated DESC
       LIMIT ?`,
    )
    .all(limit) as Array<Record<string, unknown>>;

  const out: AuditReportRecord[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    try {
      const report = JSON.parse(String(row.body)) as FullReport;
      if (!report?.target?.rootDomain || !report.analyzers?.websiteInfo) {
        continue;
      }
      const norm = normalizeWebsiteUrl(
        report.target.url || report.target.rootDomain,
      );
      if (!norm) continue;
      if (seen.has(norm.domain)) continue;
      if (activeClientDomains.has(norm.domain)) continue;
      if (!validateB2BDomain(norm.domain).allowed) continue;
      seen.add(norm.domain);

      const w = report.analyzers.websiteInfo;
      const d = report.analyzers.digitalFootprint;
      const soc = report.analyzers.socialFootprint;
      const age = report.analyzers.digitalAge;
      const web = report.analyzers.webResearch;
      const s = report.scoring;

      // Public/domain barriers only (never adminPlaybook or private owner metadata)
      const gapList = barriers(report).map((b) => `${b.topic}: ${b.finding}`);
      const criticalGaps = Array.isArray(s?.criticalGaps)
        ? s.criticalGaps.slice(0, 4).map((g) => cleanText(g, 180))
        : [];
      const combinedBarriers = Array.from(
        new Set([...gapList, ...criticalGaps]),
      ).slice(0, 8);

      const leadership: string[] = [];
      if (soc?.founderLedSignal?.leaderName) {
        leadership.push(cleanText(soc.founderLedSignal.leaderName, 100));
      }
      if (Array.isArray(web?.leadership)) {
        for (const l of web.leadership.slice(0, 4)) {
          const clean = cleanText(l, 100);
          if (clean && !leadership.includes(clean)) leadership.push(clean);
        }
      }

      const newsText = (web?.recentNews ?? [])
        .map((n) => `${n.title} ${n.summary}`)
        .join(" ");
      const expansionSignals =
        /\b(expan|new market|international|export|global|launch|series [a-d]|funding|partner|europe|north america|middle east|apac)\b/i.test(
          `${newsText} ${web?.fundingOrScale || ""} ${s?.icpProfile?.dealMotion || ""}`,
        );

      const citations: Array<{ url: string; title: string; snippet: string }> = [
        {
          url: norm.url,
          title: `${report.target.companyName} — Marvoz GTM Audit (${s?.grade || "N/A"}, ${s?.overallScore ?? 0}/100)`,
          snippet: cleanText(
            combinedBarriers[0] || s?.executiveSummary || w.metaDescription,
            240,
          ),
        },
      ];
      for (const src of (web?.sources ?? []).slice(0, 3)) {
        if (src?.url && /^https?:\/\//i.test(src.url)) {
          citations.push({
            url: src.url,
            title: cleanText(src.title || norm.domain, 140),
            snippet: cleanText(src.description || "", 200),
          });
        }
      }

      out.push({
        reportId: String(row.id || report.id),
        domain: norm.domain,
        url: norm.url,
        company:
          cleanText(report.target.companyName, 140) ||
          companyNameFromDomain(norm.domain),
        createdAt: String(row.created || report.createdAt || ""),
        industry: cleanText(s?.companyProfile?.industry || "", 100),
        geography: cleanText(web?.headquarters || "", 100),
        companySize: cleanText(s?.icpProfile?.companySize || "", 80),
        fundingOrScale: cleanText(web?.fundingOrScale || "", 160),
        overallScore:
          typeof s?.overallScore === "number" && Number.isFinite(s.overallScore)
            ? s.overallScore
            : 0,
        grade: cleanText(s?.grade || "", 8),
        isB2B: typeof s?.isB2B === "boolean" ? s.isB2B : true,
        barriers: combinedBarriers,
        summary: cleanText(
          s?.companyProfile?.whatTheyDo ||
            s?.positioningAudit?.whatTheySell ||
            w.metaDescription,
          280,
        ),
        hiringActive: Boolean(
          w?.growth?.careersPageExists || (w?.growth?.atsTools?.length ?? 0) > 0,
        ),
        hiringFocus: cleanText(w?.growth?.hiringFocus || "", 60),
        crmStack: Array.isArray(d?.martech?.crmAndMap)
          ? d.martech.crmAndMap.map((v) => cleanText(v, 100)).filter(Boolean).slice(0, 6)
          : [],
        adPixels: Array.isArray(d?.martech?.adPixels)
          ? d.martech.adPixels.map((v) => cleanText(v, 100)).filter(Boolean).slice(0, 6)
          : [],
        domainAgeYears:
          typeof age?.domainAgeYears === "number" ? age.domainAgeYears : null,
        maturityTier: cleanText(age?.maturityTier || "", 40),
        defaultDealSizeUsd:
          typeof s?.pipelineLeak?.defaultDealSizeUsd === "number"
            ? s.pipelineLeak.defaultDealSizeUsd
            : null,
        hasCaseStudies: Boolean(
          w?.trust?.hasCaseStudies || w?.trust?.hasTestimonials,
        ),
        hasBookingOrDemo: Boolean(
          w?.funnel?.hasDemoCta ||
            w?.funnel?.hasTrialCta ||
            (w?.funnel?.bookingTools?.length ?? 0) > 0,
        ),
        fiveSecondVerdict: cleanText(
          s?.positioningAudit?.fiveSecondVerdict || "",
          40,
        ),
        deliverabilityRisk: cleanText(
          s?.pipelineLeak?.outboundDeliverabilityRisk || "",
          30,
        ),
        founderLedDetected: Boolean(soc?.founderLedSignal?.detected),
        publicLeadership: leadership,
        expansionSignals,
        citations,
      });
    } catch {
      continue;
    }
  }
  return out;
}

type ConsentedEnquiryRecord = {
  id: string;
  reportId: string;
  domain: string;
  url: string;
  company: string;
  name: string;
  role: string;
  email: string;
  phone: string;
  challenge: string;
  requestType: string;
  preferredTime: string;
  createdAt: string;
};

function loadConsentedEnquiries(
  activeClientDomains: Set<string>,
  limit = 120,
): ConsentedEnquiryRecord[] {
  const rows = db()
    .prepare(
      `SELECT l.id, l.created, l.body, r.domain AS report_domain
       FROM leads l
       LEFT JOIN reports r ON json_extract(l.body, '$.reportId') = r.id
       ORDER BY l.created DESC, l.rowid DESC
       LIMIT ?`,
    )
    .all(limit) as Array<Record<string, unknown>>;

  const out: ConsentedEnquiryRecord[] = [];
  for (const row of rows) {
    try {
      const lead = JSON.parse(String(row.body)) as LeadSubmission;
      // Only use explicitly consented enquiries
      if (lead.consent === false) continue;
      const rawDomain =
        cleanText(lead.domain, 200) ||
        cleanText(row.report_domain, 200) ||
        (lead.email?.includes("@") ? lead.email.split("@")[1] : "");
      const norm = normalizeWebsiteUrl(rawDomain);
      if (!norm) continue;
      if (activeClientDomains.has(norm.domain)) continue;
      if (!validateB2BDomain(norm.domain).allowed) continue;

      out.push({
        id: String(row.id || lead.id || ""),
        reportId: cleanText(lead.reportId, 100),
        domain: norm.domain,
        url: norm.url,
        company:
          cleanText(lead.visitorCompany || lead.companyName, 140) ||
          companyNameFromDomain(norm.domain),
        name: cleanText(lead.name, 120),
        role: cleanText(lead.role, 120),
        email: cleanText(lead.email, 200).toLowerCase(),
        phone: cleanText(lead.phone, 50),
        challenge: cleanText(lead.challenge, 1000),
        requestType: cleanText(lead.requestType || "Enquiry", 80),
        preferredTime: cleanText(lead.preferredTime, 120),
        createdAt: String(row.created || lead.createdAt || ""),
      });
    } catch {
      continue;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 25 / 20 / 20 / 15 / 10 / 10 Marvoz Fit Evaluation Engine
// ---------------------------------------------------------------------------

interface EvaluationInput {
  company: string;
  domain: string;
  website: string;
  industry: string;
  geography: string;
  needSummary: string;
  growthNotes: string;
  buyer: AcquisitionBuyer;
  affordability: AffordabilityAssessment;
  urgency: UrgencyAssessment;
  snapshot: AcquisitionSourceSnapshot;
  modeOverride: "auto" | Mode;
  programOverride: "auto" | AcquisitionProgram;
  excludedMatch: boolean;
  hasLabContact: boolean;
}

interface EvaluationResult {
  score: number;
  confirmedPoints: number;
  estimatedPoints: number;
  dimensions: RubricDimension[];
  affordability: AffordabilityAssessment;
  urgency: UrgencyAssessment;
  recommendedMode: Mode;
  recommendedProgram: AcquisitionProgram;
  service: string;
  recommendationRationale: string;
  reasons: string[];
}

function evaluateMarvozFit(input: EvaluationInput): EvaluationResult {
  const snap = input.snapshot;
  const combinedNeedText = [
    input.needSummary,
    snap.enquiryChallenge,
    snap.auditBarriers.join(" "),
    snap.signalHighlights.join(" "),
    snap.candidateEvidence,
  ]
    .filter(Boolean)
    .join(" ");

  const combinedGrowthText = [
    input.growthNotes,
    snap.fundingOrScale,
    snap.signalHighlights.join(" "),
    snap.candidateEvidence,
    snap.auditSummary,
  ]
    .filter(Boolean)
    .join(" ");

  // -------------------------------------------------------------------------
  // 1. NEED (weight: 25)
  // -------------------------------------------------------------------------
  let needScore = 0;
  const needEvidence: RubricEvidence[] = [];
  let needConfirmed = false;

  if (snap.enquiryChallenge) {
    needScore += 13;
    needConfirmed = true;
    needEvidence.push({
      source: "Consented enquiry",
      detail: `Stated challenge (${snap.enquiryRequestType || "Enquiry"}): "${snap.enquiryChallenge.slice(0, 180)}"`,
      basis: "confirmed",
    });
  }
  if (input.needSummary.trim()) {
    needScore += needConfirmed ? 5 : 11;
    needConfirmed = true;
    needEvidence.push({
      source: "Staff discovery note",
      detail: input.needSummary.slice(0, 180),
      basis: "confirmed",
    });
  }
  if (snap.auditBarriers.length > 0) {
    const gapPts = Math.min(12, snap.auditBarriers.length * 3);
    needScore += gapPts;
    needEvidence.push({
      source: "Public GTM audit",
      detail: `${snap.auditBarriers.length} observed GTM gap(s): ${snap.auditBarriers.slice(0, 2).join("; ")}`,
      url: input.website,
      basis: "observed",
    });
  }
  if (snap.auditOverallScore !== null && snap.auditOverallScore < 72) {
    const lowPts = snap.auditOverallScore < 55 ? 5 : 3;
    needScore += lowPts;
    needEvidence.push({
      source: "Public GTM audit",
      detail: `Public GTM readiness score ${snap.auditOverallScore}/100 (${snap.auditGrade || "audited"}) indicates clear room for commercial GTM improvement.`,
      url: input.website,
      basis: "observed",
    });
  }
  if (snap.signalCount > 0 && /pain|gap|dormant|stale|deliverab|pipeline|outbound|lead/i.test(snap.signalHighlights.join(" "))) {
    needScore += 4;
    needEvidence.push({
      source: "Growth Lab signal",
      detail: snap.signalHighlights[0] || "Active GTM need signal recorded in Growth Lab.",
      basis: "observed",
    });
  }

  needScore = clamp(needScore, 0, RUBRIC_WEIGHTS.need);
  const needBasis: EvidenceBasis =
    needEvidence.length === 0
      ? "insufficient"
      : needConfirmed
        ? "confirmed"
        : "estimated";
  const needExplanation =
    needEvidence.length === 0
      ? "Abstained — no verified GTM audit gaps, enquiry challenge, or discovery notes yet."
      : needConfirmed
        ? `Confirmed need supported by ${needEvidence.length} evidence point(s) (audit/enquiry/discovery).`
        : `Observed public GTM gaps (${snap.auditBarriers.length}) suggest need; confirm buyer pain directly.`;

  // -------------------------------------------------------------------------
  // 2. COMMERCIAL GROWTH (weight: 20)
  // -------------------------------------------------------------------------
  let growthScore = 0;
  const growthEvidence: RubricEvidence[] = [];
  let growthConfirmed = false;

  if (input.growthNotes.trim()) {
    growthScore += 8;
    growthConfirmed = true;
    growthEvidence.push({
      source: "Staff discovery note",
      detail: input.growthNotes.slice(0, 180),
      basis: "confirmed",
    });
  }
  if (snap.hiringActive) {
    const pts = snap.hiringFocus === "GTM & Sales" ? 7 : 5;
    growthScore += pts;
    growthEvidence.push({
      source: "Public hiring signal",
      detail:
        snap.hiringFocus && snap.hiringFocus !== "Unverified"
          ? `Active careers/ATS hiring detected (focus: ${snap.hiringFocus}).`
          : "Active careers page / ATS hiring detected on company site.",
      url: input.website,
      basis: "observed",
    });
  }
  if (
    snap.expansionSignals ||
    /\b(funding|series|raised|expansion|export|new market|launch|hiring|growth)\b/i.test(
      combinedGrowthText,
    )
  ) {
    growthScore += 6;
    growthEvidence.push({
      source: snap.fundingOrScale ? "Public web evidence" : "Growth Lab signal",
      detail:
        snap.fundingOrScale ||
        snap.signalHighlights[0] ||
        "Observed commercial expansion, product launch, or market growth indicator.",
      basis: "observed",
    });
  }
  if (
    snap.isB2B === true &&
    (input.industry || snap.companySize || snap.maturityTier)
  ) {
    growthScore += 4;
    growthEvidence.push({
      source: "Company profile",
      detail: [
        input.industry && `Industry: ${input.industry}`,
        snap.companySize && `Size: ${snap.companySize}`,
        snap.maturityTier && `Maturity: ${snap.maturityTier}`,
      ]
        .filter(Boolean)
        .join(" · "),
      basis: "observed",
    });
  } else if (snap.candidateEvidence) {
    growthScore += 3;
    growthEvidence.push({
      source: "Lab candidate",
      detail: snap.candidateEvidence.slice(0, 160),
      basis: "observed",
    });
  }

  growthScore = clamp(growthScore, 0, RUBRIC_WEIGHTS.growth);
  const growthBasis: EvidenceBasis =
    growthEvidence.length === 0
      ? "insufficient"
      : growthConfirmed
        ? "confirmed"
        : "estimated";
  const growthExplanation =
    growthEvidence.length === 0
      ? "Abstained — no observed hiring, expansion, or commercial growth signals yet."
      : growthConfirmed
        ? "Commercial growth momentum supported by staff notes and observed indicators."
        : "Estimated commercial growth from public hiring/expansion/profile signals.";

  // -------------------------------------------------------------------------
  // 3. AFFORDABILITY (weight: 20) — STRICTLY SEPARATE ESTIMATED VS CONFIRMED
  // -------------------------------------------------------------------------
  const estimatedAffordabilitySignals: string[] = [];
  let proxyWeight = 0;

  if (snap.fundingOrScale) {
    estimatedAffordabilitySignals.push(
      `Public scale/funding: ${snap.fundingOrScale.slice(0, 100)}`,
    );
    proxyWeight += 4;
  }
  if (snap.crmStack.length > 0) {
    estimatedAffordabilitySignals.push(
      `Paid CRM/MAP stack detected: ${snap.crmStack.slice(0, 3).join(", ")}`,
    );
    proxyWeight += 3;
  }
  if (snap.adPixels.length > 0) {
    estimatedAffordabilitySignals.push(
      `Active ad/acquisition pixels: ${snap.adPixels.slice(0, 3).join(", ")}`,
    );
    proxyWeight += 2;
  }
  if (snap.defaultDealSizeUsd !== null && snap.defaultDealSizeUsd >= 5000) {
    estimatedAffordabilitySignals.push(
      `Estimated B2B deal value proxy ~$${snap.defaultDealSizeUsd.toLocaleString("en-US")}`,
    );
    proxyWeight += 3;
  }
  if (snap.hiringActive) {
    estimatedAffordabilitySignals.push("Active team hiring on public careers/ATS");
    proxyWeight += 2;
  }
  if (snap.domainAgeYears !== null && snap.domainAgeYears >= 3) {
    estimatedAffordabilitySignals.push(
      `Established domain (${Math.round(snap.domainAgeYears)}y+)`,
    );
    proxyWeight += 2;
  }
  if (
    snap.companySize &&
    /\b(50|100|200|500|1000|mid-market|enterprise)\b/i.test(snap.companySize)
  ) {
    estimatedAffordabilitySignals.push(`Reported size band: ${snap.companySize}`);
    proxyWeight += 3;
  }

  const estimatedBand: AffordabilityAssessment["estimatedBand"] =
    proxyWeight >= 8
      ? "high"
      : proxyWeight >= 4
        ? "medium"
        : proxyWeight > 0
          ? "low"
          : "unknown";

  const nextAffordability: AffordabilityAssessment = {
    status:
      input.affordability.status === "confirmed"
        ? "confirmed"
        : estimatedAffordabilitySignals.length > 0
          ? "estimated"
          : "unknown",
    confirmedBudgetInr: input.affordability.confirmedBudgetInr,
    confirmedNote: input.affordability.confirmedNote,
    estimatedBand,
    estimatedSignals: estimatedAffordabilitySignals,
  };

  let affordScore = 0;
  let affordBasis: EvidenceBasis = "insufficient";
  let affordExplanation =
    "Affordability unconfirmed — no budget recorded and no public scale proxies.";
  const affordEvidence: RubricEvidence[] = [];

  if (nextAffordability.status === "confirmed") {
    affordBasis = "confirmed";
    const budget = nextAffordability.confirmedBudgetInr;
    if (budget !== null) {
      if (budget >= 150_000) affordScore = 20;
      else if (budget >= 80_000) affordScore = 16;
      else if (budget >= 40_000) affordScore = 12;
      else if (budget > 0) affordScore = 7;
      else affordScore = 2;
      affordEvidence.push({
        source: "Confirmed budget",
        detail: `Confirmed monthly capacity: INR ${budget.toLocaleString("en-IN")}${nextAffordability.confirmedNote ? ` — ${nextAffordability.confirmedNote}` : ""}`,
        basis: "confirmed",
      });
      affordExplanation = `Confirmed affordability (INR ${budget.toLocaleString("en-IN")}/mo recorded).`;
    } else {
      const lowBudgetCue = /\b(no budget|tight|cannot afford|too expensive|low budget)\b/i.test(
        nextAffordability.confirmedNote,
      );
      affordScore = lowBudgetCue ? 4 : 15;
      affordEvidence.push({
        source: "Confirmed discovery note",
        detail: nextAffordability.confirmedNote || "Budget capacity confirmed by staff.",
        basis: "confirmed",
      });
      affordExplanation = lowBudgetCue
        ? "Confirmed budget constraint recorded — review Assisted GTM or readiness entry scope."
        : "Confirmed affordability recorded via buyer discovery.";
    }
    for (const sig of estimatedAffordabilitySignals.slice(0, 2)) {
      affordEvidence.push({
        source: "Supporting public proxy",
        detail: sig,
        basis: "estimated",
      });
    }
  } else if (estimatedAffordabilitySignals.length > 0) {
    // STRICT CAP: Estimated affordability can NEVER exceed 13/20 until confirmed
    affordBasis = "estimated";
    affordScore = clamp(Math.min(13, 3 + proxyWeight), 0, 13);
    for (const sig of estimatedAffordabilitySignals.slice(0, 4)) {
      affordEvidence.push({
        source: "Public proxy (estimated)",
        detail: sig,
        basis: "estimated",
      });
    }
    affordExplanation = `Estimated only (${estimatedBand} proxy, capped at 13/20) — actual retainer budget is unconfirmed.`;
  }

  // -------------------------------------------------------------------------
  // 4. URGENCY (weight: 15) — STRICTLY SEPARATE ESTIMATED VS CONFIRMED
  // -------------------------------------------------------------------------
  const estimatedUrgencySignals: string[] = [];
  let urgencyProxy = 0;

  if (snap.recentSignalCount > 0) {
    estimatedUrgencySignals.push(
      `${snap.recentSignalCount} dated Growth Lab signal(s) in last 90 days`,
    );
    urgencyProxy += Math.min(5, snap.recentSignalCount * 2 + 1);
  }
  if (snap.hiringActive && snap.hiringFocus === "GTM & Sales") {
    estimatedUrgencySignals.push("Active GTM & Sales hiring observed");
    urgencyProxy += 3;
  }
  if (snap.reportCreatedAt && daysSince(snap.reportCreatedAt) <= 30) {
    estimatedUrgencySignals.push(
      `Recent GTM audit run (${daysSince(snap.reportCreatedAt)}d ago)`,
    );
    urgencyProxy += 2;
  }
  if (snap.dormantSignals) {
    estimatedUrgencySignals.push("Stalled / dormant pipeline recovery trigger");
    urgencyProxy += 2;
  }

  const nextUrgency: UrgencyAssessment = {
    status:
      input.urgency.status === "confirmed"
        ? "confirmed"
        : estimatedUrgencySignals.length > 0
          ? "estimated"
          : "unknown",
    confirmedTimeline: input.urgency.confirmedTimeline,
    confirmedNote: input.urgency.confirmedNote,
    estimatedSignals: estimatedUrgencySignals,
  };

  let urgencyScore = 0;
  let urgencyBasis: EvidenceBasis = "insufficient";
  let urgencyExplanation =
    "Urgency unconfirmed — no buyer timeline recorded and no recent timing trigger.";
  const urgencyEvidence: RubricEvidence[] = [];

  if (nextUrgency.status === "confirmed") {
    urgencyBasis = "confirmed";
    switch (nextUrgency.confirmedTimeline) {
      case "immediate_30d":
        urgencyScore = 15;
        break;
      case "quarter_90d":
        urgencyScore = 11;
        break;
      case "later":
        urgencyScore = 6;
        break;
      case "none":
        urgencyScore = 1;
        break;
      default:
        urgencyScore = 10;
        break;
    }
    urgencyEvidence.push({
      source: snap.enquiryCount > 0 && !input.urgency.confirmedNote.startsWith("[Staff]")
        ? "Confirmed enquiry / timeline"
        : "Confirmed buyer timeline",
      detail:
        nextUrgency.confirmedNote ||
        `Confirmed buying window: ${nextUrgency.confirmedTimeline || "active"}`,
      basis: "confirmed",
    });
    urgencyExplanation = `Confirmed urgency (${nextUrgency.confirmedTimeline ? nextUrgency.confirmedTimeline.replace("_", " ") : "active buyer request"}).`;
    for (const sig of estimatedUrgencySignals.slice(0, 2)) {
      urgencyEvidence.push({
        source: "Supporting timing signal",
        detail: sig,
        basis: "estimated",
      });
    }
  } else if (estimatedUrgencySignals.length > 0) {
    // STRICT CAP: Estimated urgency can NEVER exceed 9/15 until confirmed
    urgencyBasis = "estimated";
    urgencyScore = clamp(Math.min(9, 2 + urgencyProxy), 0, 9);
    for (const sig of estimatedUrgencySignals.slice(0, 4)) {
      urgencyEvidence.push({
        source: "Timing signal (estimated)",
        detail: sig,
        basis: "estimated",
      });
    }
    urgencyExplanation =
      "Estimated only (capped at 9/15) — inferred from recent signals; buying timeline is unconfirmed.";
  }

  // -------------------------------------------------------------------------
  // 5. DECISION-MAKER ACCESS (weight: 10)
  // -------------------------------------------------------------------------
  let accessScore = 0;
  let accessBasis: EvidenceBasis = "insufficient";
  const accessEvidence: RubricEvidence[] = [];

  const dmTitlePattern =
    /\b(founder|co-founder|ceo|chief|managing director|md|president|vp|vice president|head of|director|cro|cmo|partner|owner)\b/i;
  const isSeniorBuyer = dmTitlePattern.test(input.buyer.role || "");

  if (input.buyer.name && (input.buyer.email || input.buyer.phone)) {
    accessScore = isSeniorBuyer ? 10 : 8;
    accessBasis = "confirmed";
    accessEvidence.push({
      source: snap.enquiryCount > 0 ? "Direct enquiry contact" : "Recorded buyer contact",
      detail: `${input.buyer.name}${input.buyer.role ? ` (${input.buyer.role})` : ""} — direct ${input.buyer.email ? "email" : "phone"} available`,
      basis: "confirmed",
    });
  } else if (input.buyer.name || input.hasLabContact) {
    accessScore = isSeniorBuyer ? 7 : 5;
    accessBasis = input.buyer.linkedin ? "estimated" : "estimated";
    accessEvidence.push({
      source: input.buyer.linkedin ? "Named buyer profile" : "Named contact",
      detail: input.buyer.name
        ? `${input.buyer.name}${input.buyer.role ? ` (${input.buyer.role})` : ""} identified (direct contact details pending).`
        : "Lab contact record linked to this account.",
      url: input.buyer.linkedin || undefined,
      basis: "observed",
    });
  } else if (snap.publicLeadership.length > 0 || snap.founderLedDetected) {
    accessScore = 4;
    accessBasis = "estimated";
    accessEvidence.push({
      source: "Public leadership evidence",
      detail:
        snap.publicLeadership.length > 0
          ? `Public leaders observed: ${snap.publicLeadership.slice(0, 3).join(", ")}`
          : "Founder-led leadership signal detected on public web.",
      url: input.website,
      basis: "observed",
    });
  }

  accessScore = clamp(accessScore, 0, RUBRIC_WEIGHTS.access);
  const accessExplanation =
    accessEvidence.length === 0
      ? "Abstained — no decision-maker or reachable executive contact identified yet."
      : accessBasis === "confirmed"
        ? "Direct access to named commercial contact / decision-maker."
        : "Public leadership identified; direct outreach path still to be verified.";

  // -------------------------------------------------------------------------
  // 6. RECURRING FIT (weight: 10)
  // -------------------------------------------------------------------------
  let recurringScore = 0;
  const recurringEvidence: RubricEvidence[] = [];

  if (snap.isB2B === false) {
    recurringScore = 1;
    recurringEvidence.push({
      source: "Public GTM audit",
      detail: "Audit flagged non-B2B characteristics — low fit for recurring B2B GTM retainer.",
      basis: "observed",
    });
  } else {
    if (snap.isB2B === true || input.industry) {
      recurringScore += 3;
      recurringEvidence.push({
        source: "B2B model",
        detail: `B2B commercial profile${input.industry ? ` (${input.industry})` : ""} aligns with ongoing GTM execution.`,
        basis: "observed",
      });
    }
    if (snap.auditBarriers.length >= 2 || (snap.enquiryChallenge && snap.auditBarriers.length >= 1)) {
      recurringScore += 4;
      recurringEvidence.push({
        source: "Multi-stage GTM scope",
        detail:
          "Multiple GTM workstreams (positioning, conversion, outbound, or proof) warrant multi-month Managed/Assisted GTM.",
        basis: "observed",
      });
    } else if (input.needSummary || snap.enquiryChallenge) {
      recurringScore += 3;
      recurringEvidence.push({
        source: "Stated GTM scope",
        detail: "Ongoing pipeline / demand generation need suitable for retainer cadence.",
        basis: "confirmed",
      });
    }
    if (
      snap.expansionSignals ||
      snap.dormantSignals ||
      (snap.defaultDealSizeUsd !== null && snap.defaultDealSizeUsd >= 2500)
    ) {
      recurringScore += 3;
      recurringEvidence.push({
        source: "Recurring motion",
        detail: snap.expansionSignals
          ? "Market expansion / multi-region pipeline supports sustained GTM program."
          : snap.dormantSignals
            ? "Dormant recovery + ongoing outbound supports continuous retainer value."
            : "High-consideration B2B deal economics support recurring GTM investment.",
        basis: "estimated",
      });
    }
  }

  recurringScore = clamp(recurringScore, 0, RUBRIC_WEIGHTS.recurring);
  const recurringBasis: EvidenceBasis =
    recurringEvidence.length === 0
      ? "insufficient"
      : recurringEvidence.some((e) => e.basis === "confirmed")
        ? "confirmed"
        : "estimated";
  const recurringExplanation =
    recurringEvidence.length === 0
      ? "Abstained — insufficient evidence on B2B model and recurring GTM scope."
      : recurringScore >= 7
        ? "Strong multi-month retainer fit across ongoing GTM execution."
        : "Moderate recurring fit — validate ongoing vs project-only scope.";

  // -------------------------------------------------------------------------
  // Aggregate Dimensions
  // -------------------------------------------------------------------------
  const dimensions: RubricDimension[] = [
    {
      key: "need",
      label: "Need",
      weight: RUBRIC_WEIGHTS.need,
      score: needScore,
      basis: needBasis,
      explanation: needExplanation,
      evidence: needEvidence,
    },
    {
      key: "growth",
      label: "Commercial Growth",
      weight: RUBRIC_WEIGHTS.growth,
      score: growthScore,
      basis: growthBasis,
      explanation: growthExplanation,
      evidence: growthEvidence,
    },
    {
      key: "affordability",
      label: "Affordability",
      weight: RUBRIC_WEIGHTS.affordability,
      score: affordScore,
      basis: affordBasis,
      explanation: affordExplanation,
      evidence: affordEvidence,
    },
    {
      key: "urgency",
      label: "Urgency",
      weight: RUBRIC_WEIGHTS.urgency,
      score: urgencyScore,
      basis: urgencyBasis,
      explanation: urgencyExplanation,
      evidence: urgencyEvidence,
    },
    {
      key: "access",
      label: "Decision-Maker Access",
      weight: RUBRIC_WEIGHTS.access,
      score: accessScore,
      basis: accessBasis,
      explanation: accessExplanation,
      evidence: accessEvidence,
    },
    {
      key: "recurring",
      label: "Recurring Fit",
      weight: RUBRIC_WEIGHTS.recurring,
      score: recurringScore,
      basis: recurringBasis,
      explanation: recurringExplanation,
      evidence: recurringEvidence,
    },
  ];

  const totalScore = input.excludedMatch
    ? 0
    : dimensions.reduce((sum, dim) => sum + dim.score, 0);
  const confirmedPoints = input.excludedMatch
    ? 0
    : dimensions
        .filter((d) => d.basis === "confirmed")
        .reduce((sum, d) => sum + d.score, 0);
  const estimatedPoints = input.excludedMatch
    ? 0
    : dimensions
        .filter((d) => d.basis === "estimated")
        .reduce((sum, d) => sum + d.score, 0);

  // -------------------------------------------------------------------------
  // Service Mode (Managed vs Assisted) & Program Recommendation
  // -------------------------------------------------------------------------
  const hasInternalGtmCapacity =
    snap.hiringFocus === "GTM & Sales" ||
    snap.crmStack.length >= 2 ||
    (snap.crmStack.length >= 1 && snap.adPixels.length >= 2) ||
    /\b(existing sales team|internal marketing|sdr team|in-house|co-execute|enable our team|assist our team)\b/i.test(
      `${input.needSummary} ${snap.enquiryChallenge} ${input.growthNotes}`,
    );

  const inferredMode: Mode = hasInternalGtmCapacity ? "assisted" : "managed";
  const recommendedMode: Mode =
    input.modeOverride === "auto" ? inferredMode : input.modeOverride;

  const dormantCue =
    snap.dormantSignals ||
    /\b(dormant|lapsed|old leads|dead leads|re-engage|reactivat|unworked|past enquiries|stalled pipeline)\b/i.test(
      combinedNeedText,
    );
  const marketEntryCue =
    snap.expansionSignals ||
    /\b(market entry|new market|new region|international|export|us market|europe|middle east|apac|expand into|launch in)\b/i.test(
      `${combinedNeedText} ${combinedGrowthText}`,
    );
  const foundationalGapCount = [
    snap.fiveSecondVerdict && snap.fiveSecondVerdict !== "Clear",
    snap.hasBookingOrDemo === false,
    snap.hasCaseStudies === false,
    snap.deliverabilityRisk === "High",
    snap.auditOverallScore !== null && snap.auditOverallScore < 55,
  ].filter(Boolean).length;

  let inferredProgram: AcquisitionProgram = "acquisition";
  if (dormantCue) {
    inferredProgram = "dormant_recovery";
  } else if (marketEntryCue) {
    inferredProgram = "market_entry";
  } else if (foundationalGapCount >= 3) {
    inferredProgram = "readiness";
  } else {
    inferredProgram = "acquisition";
  }

  const recommendedProgram: AcquisitionProgram =
    input.programOverride === "auto" ? inferredProgram : input.programOverride;

  const serviceLabel = `${MODE_LABELS[recommendedMode]} · ${PROGRAM_LABELS[recommendedProgram]}`;

  const modeWhy =
    recommendedMode === "assisted"
      ? hasInternalGtmCapacity
        ? "Existing internal GTM stack/team signals fit Assisted GTM co-execution."
        : "Staff selected Assisted GTM delivery."
      : "Lean or missing internal GTM execution capacity fits end-to-end Managed GTM.";

  const programWhy =
    recommendedProgram === "dormant_recovery"
      ? "Dormant or stalled enquiry/pipeline cues point to Dormant Recovery Program first."
      : recommendedProgram === "market_entry"
        ? "Geographic, export, or new-segment expansion signals fit Market Entry Program."
        : recommendedProgram === "readiness"
          ? "Multiple foundational positioning, conversion, trust, or deliverability gaps warrant GTM Readiness Program before scaling outreach."
          : "Primary opportunity is repeatable B2B buyer acquisition and pipeline growth.";

  const recommendationRationale = `${modeWhy} ${programWhy}`;

  const reasons: string[] = [];
  if (input.excludedMatch) {
    reasons.push("Matches Growth Lab exclusion list — excluded from outreach.");
  } else {
    for (const dim of dimensions) {
      if (dim.score > 0 || dim.key === "affordability" || dim.key === "urgency") {
        const tag =
          dim.basis === "confirmed"
            ? "confirmed"
            : dim.basis === "estimated"
              ? "estimated"
              : "unconfirmed";
        reasons.push(
          `${dim.label} (${dim.score}/${dim.weight}, ${tag}): ${dim.explanation}`,
        );
      }
    }
    reasons.push(`Recommended: ${serviceLabel}. ${recommendationRationale}`);
  }

  return {
    score: totalScore,
    confirmedPoints,
    estimatedPoints,
    dimensions,
    affordability: nextAffordability,
    urgency: nextUrgency,
    recommendedMode,
    recommendedProgram,
    service: serviceLabel,
    recommendationRationale,
    reasons: reasons.slice(0, 8),
  };
}

// ---------------------------------------------------------------------------
// Deduped Promotion Helpers (NEVER nested inside put()!)
// ---------------------------------------------------------------------------

function formatTargetBuyer(buyer: AcquisitionBuyer): string {
  const parts = [buyer.name, buyer.role && `(${buyer.role})`, buyer.email]
    .filter(Boolean)
    .join(" ");
  return cleanText(parts, 400);
}

function buildTargetAngle(data: AcquisitionItemData): string {
  const topReasons = data.reasons.slice(0, 2).join(" | ");
  return cleanText(
    `${data.service} · Fit ${data.score}/100 (rubric, not forecast). ${topReasons}`,
    2200,
  );
}

/**
 * Promote or link one or more acquisition items into Lab `campaign.targets`
 * with strict root-domain deduplication. Calls `updateCampaign` once; callers
 * MUST call `put()` afterwards outside the campaign transaction.
 */
function promoteAcquisitionsToLabTargets(
  labId: string,
  entries: Array<{
    item: Item;
    data: AcquisitionItemData;
    desiredStatus?: AcquisitionStatus;
  }>,
  activeClientDomains: Set<string>,
): {
  campaign: Campaign;
  resolvedTargetIdByItemId: Map<string, string>;
  createdTargetIds: Set<string>;
  linkedExistingIds: Set<string>;
  skipped: Array<{ id: string; company: string; reason: string }>;
} {
  const resolvedTargetIdByItemId = new Map<string, string>();
  const createdTargetIds = new Set<string>();
  const linkedExistingIds = new Set<string>();
  const skipped: Array<{ id: string; company: string; reason: string }> = [];

  const updatedCampaign = updateCampaign(labId, (current) => {
    const targetByDomain = new Map<string, Target>();
    const targetById = new Map<string, Target>();
    for (const t of current.targets) {
      targetById.set(t.id, t);
      const dom = sourceDomain(t.source);
      if (dom && !targetByDomain.has(dom)) targetByDomain.set(dom, t);
    }

    const nextTargets = [...current.targets];

    for (const entry of entries) {
      const { item, data } = entry;
      const effectiveStatus = (entry.desiredStatus ||
        item.status ||
        "review") as AcquisitionStatus;

      if (effectiveStatus === "excluded") {
        // If already linked to a target, mark target excluded without creating a new one
        if (item.targetId && targetById.has(item.targetId)) {
          const idx = nextTargets.findIndex((t) => t.id === item.targetId);
          if (idx >= 0) {
            nextTargets[idx] = { ...nextTargets[idx], review: "Excluded" };
          }
          resolvedTargetIdByItemId.set(item.id, item.targetId);
        } else {
          skipped.push({
            id: item.id,
            company: data.company || item.title,
            reason: "Excluded accounts cannot be promoted to Lab campaign targets.",
          });
        }
        continue;
      }

      const norm = normalizeWebsiteUrl(data.website || data.domain);
      if (!norm) {
        skipped.push({
          id: item.id,
          company: data.company || item.title,
          reason: "Invalid or missing HTTPS website URL.",
        });
        continue;
      }
      const b2b = validateB2BDomain(norm.domain);
      if (!b2b.allowed) {
        skipped.push({
          id: item.id,
          company: data.company || item.title,
          reason: b2b.reason || "Domain is not a valid B2B company website.",
        });
        continue;
      }
      if (activeClientDomains.has(norm.domain)) {
        skipped.push({
          id: item.id,
          company: data.company || item.title,
          reason: "Domain belongs to an existing Marvoz client workspace.",
        });
        continue;
      }
      if (matchesExclusion(current.exclusions, data.company || item.title, norm.url)) {
        skipped.push({
          id: item.id,
          company: data.company || item.title,
          reason: "Blocked by Growth Lab exclusion list.",
        });
        continue;
      }

      const existing =
        (item.targetId ? targetById.get(item.targetId) : undefined) ||
        targetByDomain.get(norm.domain);

      if (existing) {
        const idx = nextTargets.findIndex((t) => t.id === existing.id);
        if (idx >= 0) {
          const cur = nextTargets[idx];
          const nextReview =
            effectiveStatus === "qualified" && cur.review === "Research"
              ? "Approved"
              : cur.review;
          const buyerStr = formatTargetBuyer(data.buyer);
          nextTargets[idx] = {
            ...cur,
            review: nextReview,
            buyer: buyerStr || cur.buyer,
            next: data.nextStep || cur.next,
            followUp: data.followUpDate || cur.followUp,
            angle: cur.angle || buildTargetAngle(data),
          };
        }
        resolvedTargetIdByItemId.set(item.id, existing.id);
        linkedExistingIds.add(item.id);
        continue;
      }

      if (nextTargets.length >= MAX_TARGETS_PER_CAMPAIGN) {
        skipped.push({
          id: item.id,
          company: data.company || item.title,
          reason: `Growth Lab reached the ${MAX_TARGETS_PER_CAMPAIGN}-target campaign limit.`,
        });
        continue;
      }

      let n = nextTargets.length + 1;
      let targetId = `${labId}-acq-${n}`;
      while (targetById.has(targetId)) {
        n++;
        targetId = `${labId}-acq-${n}`;
      }

      const target = newTarget(
        targetId,
        cleanText(data.company || item.title, 160),
        norm.url,
        buildTargetAngle(data),
      );
      target.review = effectiveStatus === "qualified" ? "Approved" : "Research";
      target.buyer = formatTargetBuyer(data.buyer);
      target.next = data.nextStep || "Review qualification & prepare growth audit";
      target.followUp = data.followUpDate || "";

      nextTargets.push(target);
      targetById.set(targetId, target);
      targetByDomain.set(norm.domain, target);
      resolvedTargetIdByItemId.set(item.id, targetId);
      createdTargetIds.add(item.id);
    }

    return { ...current, targets: nextTargets };
  });

  return {
    campaign: updatedCampaign,
    resolvedTargetIdByItemId,
    createdTargetIds,
    linkedExistingIds,
    skipped,
  };
}

// ---------------------------------------------------------------------------
// Unified Upsert + Re-Evaluation Builder
// ---------------------------------------------------------------------------

type DomainAggregate = {
  domain: string;
  website: string;
  company: string;
  industry: string;
  geography: string;
  sources: Set<AcquisitionSource>;
  sourceNote: string;
  citations: Array<{ url: string; title: string; snippet: string }>;
  targetId: string;
  buyer: Partial<AcquisitionBuyer>;
  snapshot: AcquisitionSourceSnapshot;
  enquiryConfirmedUrgency: {
    active: boolean;
    timeline: UrgencyTimeline;
    note: string;
  };
};

function mergeCitations(
  a: Array<{ url: string; title: string; snippet: string }>,
  b: Array<{ url: string; title: string; snippet: string }>,
) {
  const map = new Map<string, { url: string; title: string; snippet: string }>();
  for (const c of [...a, ...b]) {
    if (!c?.url) continue;
    if (!map.has(c.url)) {
      map.set(c.url, {
        url: cleanText(c.url, 500),
        title: cleanText(c.title, 160),
        snippet: cleanText(c.snippet, 260),
      });
    }
  }
  return Array.from(map.values()).slice(0, 10);
}

function buildAcquisitionData(params: {
  campaign: Campaign;
  existing?: Item;
  company: string;
  website: string;
  domain: string;
  industry?: string;
  geography?: string;
  sources: AcquisitionSource[];
  sourceNote?: string;
  citations?: Array<{ url: string; title: string; snippet: string }>;
  needSummary?: string;
  growthNotes?: string;
  buyer?: Partial<AcquisitionBuyer>;
  affordability?: Partial<AffordabilityAssessment>;
  urgency?: Partial<UrgencyAssessment>;
  snapshot?: Partial<AcquisitionSourceSnapshot>;
  modeOverride?: "auto" | Mode;
  programOverride?: "auto" | AcquisitionProgram;
  decisionRationale?: string;
  decidedBy?: string;
  decidedAt?: string;
  nextStep?: string;
  followUpDate?: string;
  qualifiedAt?: string | null;
  hasLabContact?: boolean;
}): AcquisitionItemData {
  const prev = (params.existing?.data || {}) as Partial<AcquisitionItemData>;
  const prevSnap = prev.snapshot ?? emptySnapshot();
  const nextSnap: AcquisitionSourceSnapshot = {
    ...emptySnapshot(),
    ...prevSnap,
    ...(params.snapshot ?? {}),
    auditBarriers:
      params.snapshot?.auditBarriers?.length
        ? params.snapshot.auditBarriers
        : prevSnap.auditBarriers ?? [],
    signalHighlights:
      params.snapshot?.signalHighlights?.length
        ? params.snapshot.signalHighlights
        : prevSnap.signalHighlights ?? [],
    crmStack:
      params.snapshot?.crmStack?.length
        ? params.snapshot.crmStack
        : prevSnap.crmStack ?? [],
    adPixels:
      params.snapshot?.adPixels?.length
        ? params.snapshot.adPixels
        : prevSnap.adPixels ?? [],
    publicLeadership:
      params.snapshot?.publicLeadership?.length
        ? params.snapshot.publicLeadership
        : prevSnap.publicLeadership ?? [],
  };

  const prevBuyer: AcquisitionBuyer = prev.buyer ?? {
    name: "",
    role: "",
    email: "",
    phone: "",
    linkedin: "",
    basis: "insufficient",
  };
  const nextBuyer: AcquisitionBuyer = {
    name: params.buyer?.name !== undefined ? params.buyer.name : prevBuyer.name,
    role: params.buyer?.role !== undefined ? params.buyer.role : prevBuyer.role,
    email:
      params.buyer?.email !== undefined ? params.buyer.email : prevBuyer.email,
    phone:
      params.buyer?.phone !== undefined ? params.buyer.phone : prevBuyer.phone,
    linkedin:
      params.buyer?.linkedin !== undefined
        ? params.buyer.linkedin
        : prevBuyer.linkedin,
    basis: "insufficient",
  };
  nextBuyer.basis =
    nextBuyer.name && (nextBuyer.email || nextBuyer.phone)
      ? "confirmed"
      : nextBuyer.name || nextSnap.publicLeadership.length > 0
        ? "estimated"
        : "insufficient";

  const prevAff: AffordabilityAssessment = prev.affordability ?? {
    status: "unknown",
    confirmedBudgetInr: null,
    confirmedNote: "",
    estimatedBand: "unknown",
    estimatedSignals: [],
  };
  const nextAffInput: AffordabilityAssessment = {
    status:
      params.affordability?.status !== undefined
        ? params.affordability.status
        : prevAff.status,
    confirmedBudgetInr:
      params.affordability?.confirmedBudgetInr !== undefined
        ? params.affordability.confirmedBudgetInr
        : prevAff.confirmedBudgetInr,
    confirmedNote:
      params.affordability?.confirmedNote !== undefined
        ? params.affordability.confirmedNote
        : prevAff.confirmedNote,
    estimatedBand: prevAff.estimatedBand,
    estimatedSignals: prevAff.estimatedSignals,
  };

  const prevUrg: UrgencyAssessment = prev.urgency ?? {
    status: "unknown",
    confirmedTimeline: "",
    confirmedNote: "",
    estimatedSignals: [],
  };
  const nextUrgInput: UrgencyAssessment = {
    status:
      params.urgency?.status !== undefined
        ? params.urgency.status
        : prevUrg.status,
    confirmedTimeline:
      params.urgency?.confirmedTimeline !== undefined
        ? params.urgency.confirmedTimeline
        : prevUrg.confirmedTimeline,
    confirmedNote:
      params.urgency?.confirmedNote !== undefined
        ? params.urgency.confirmedNote
        : prevUrg.confirmedNote,
    estimatedSignals: prevUrg.estimatedSignals,
  };

  const mergedSources = Array.from(
    new Set([...(prev.sources ?? []), ...params.sources]),
  );

  const company = cleanText(params.company || prev.company, 160);
  const website = cleanText(params.website || prev.website, 500);
  const domain = params.domain || prev.domain || "";
  const industry = cleanText(
    params.industry !== undefined ? params.industry : prev.industry,
    120,
  );
  const geography = cleanText(
    params.geography !== undefined ? params.geography : prev.geography,
    120,
  );
  const needSummary = cleanText(
    params.needSummary !== undefined ? params.needSummary : prev.needSummary,
    1200,
  );
  const growthNotes = cleanText(
    params.growthNotes !== undefined ? params.growthNotes : prev.growthNotes,
    1200,
  );

  const modeOverride = params.modeOverride ?? prev.modeOverride ?? "auto";
  const programOverride =
    params.programOverride ?? prev.programOverride ?? "auto";

  const excludedMatch = matchesExclusion(
    params.campaign.exclusions,
    company,
    website,
  );

  const evaluation = evaluateMarvozFit({
    company,
    domain,
    website,
    industry,
    geography,
    needSummary,
    growthNotes,
    buyer: nextBuyer,
    affordability: nextAffInput,
    urgency: nextUrgInput,
    snapshot: nextSnap,
    modeOverride,
    programOverride,
    excludedMatch,
    hasLabContact: Boolean(params.hasLabContact),
  });

  const resolvedQualifiedAt =
    params.qualifiedAt === null
      ? undefined
      : (params.qualifiedAt ?? prev.qualifiedAt);

  const result: AcquisitionItemData = {
    score: evaluation.score,
    service: evaluation.service,
    reasons: evaluation.reasons,
    ...(resolvedQualifiedAt ? { qualifiedAt: resolvedQualifiedAt } : {}),

    company,
    website,
    domain,
    industry,
    geography,
    sources: mergedSources,
    sourceNote: cleanText(
      params.sourceNote !== undefined ? params.sourceNote : prev.sourceNote,
      240,
    ),
    citations: mergeCitations(prev.citations ?? [], params.citations ?? []),

    rubricVersion: 1,
    rubricNote: RUBRIC_DISCLAIMER,
    confirmedPoints: evaluation.confirmedPoints,
    estimatedPoints: evaluation.estimatedPoints,
    dimensions: evaluation.dimensions,

    affordability: evaluation.affordability,
    urgency: evaluation.urgency,

    recommendedMode: evaluation.recommendedMode,
    recommendedProgram: evaluation.recommendedProgram,
    modeOverride,
    programOverride,
    recommendationRationale: evaluation.recommendationRationale,

    needSummary,
    growthNotes,
    buyer: nextBuyer,
    decisionRationale: cleanText(
      params.decisionRationale !== undefined
        ? params.decisionRationale
        : prev.decisionRationale,
      1200,
    ),
    decidedBy: cleanText(
      params.decidedBy !== undefined ? params.decidedBy : prev.decidedBy,
      120,
    ),
    decidedAt: cleanText(
      params.decidedAt !== undefined ? params.decidedAt : prev.decidedAt,
      64,
    ),
    nextStep: cleanText(
      params.nextStep !== undefined ? params.nextStep : prev.nextStep,
      600,
    ),
    followUpDate:
      params.followUpDate !== undefined
        ? params.followUpDate
        : prev.followUpDate ?? "",
    followUpLog: Array.isArray(prev.followUpLog) ? prev.followUpLog : [],
    excludedMatch,
    exclusionReason: excludedMatch ? "Matches Growth Lab exclusion list." : "",

    auditHandoff: prev.auditHandoff ?? null,
    snapshot: nextSnap,
    lastEvaluatedAt: new Date().toISOString(),
  };

  return result;
}

function getProviderRemaining(provider: "exa" | "serpapi"): {
  configured: boolean;
  remainingMonth: number;
} {
  const key = providerKey(provider);
  const configured = Boolean(key);
  if (!configured) return { configured: false, remainingMonth: 0 };
  const p = policy();
  const monthlyUsed = usage()
    .filter(
      (u) =>
        u.provider === provider &&
        u.status !== "cached" &&
        u.status !== "limited",
    )
    .reduce((acc, u) => acc + Number(u.calls || 0), 0);
  const limit = Number(p[provider]?.month ?? 0);
  return {
    configured: true,
    remainingMonth: Math.max(0, limit - monthlyUsed),
  };
}

// ---------------------------------------------------------------------------
// Action Handlers
// ---------------------------------------------------------------------------

function handleSummary(ctx: Context): AcquisitionSummary {
  const labId = assertGrowthLab(ctx);
  const activeClientDomains = loadActiveClientDomains(labId);
  const visibleItems = filterItemsForRole(items(labId), ctx.role);

  const acqItems = visibleItems.filter((i) => i.kind === "acquisition");
  const labSignals = visibleItems.filter((i) => i.kind === "signal");
  const labCandidates = visibleItems.filter(
    (i) => i.kind === "candidate" && i.status !== "rejected",
  );
  const reports = loadProspectAuditReports(activeClientDomains, 150);
  const enquiries = loadConsentedEnquiries(activeClientDomains, 150);

  const today = new Date().toISOString().slice(0, 10);
  let review = 0;
  let qualified = 0;
  let excluded = 0;
  let promoted = 0;
  let handedOffToAudits = 0;
  let confirmedAffordability = 0;
  let confirmedUrgency = 0;
  let followUpsDue = 0;

  for (const item of acqItems) {
    const d = (item.data || {}) as Partial<AcquisitionItemData>;
    if (item.status === "qualified") qualified++;
    else if (item.status === "excluded") excluded++;
    else review++;
    if (item.targetId) promoted++;
    if (d.auditHandoff?.handedOffAt) handedOffToAudits++;
    if (d.affordability?.status === "confirmed") confirmedAffordability++;
    if (d.urgency?.status === "confirmed") confirmedUrgency++;
    const due = item.due || d.followUpDate || "";
    if (due && due.slice(0, 10) <= today && item.status !== "excluded") {
      followUpsDue++;
    }
  }

  return {
    labId,
    role: ctx.role,
    rubricNote: RUBRIC_DISCLAIMER,
    icpDefaults: {
      market: ctx.campaign.market,
      offer: ctx.campaign.offer,
      roles: ctx.campaign.roles,
      exclusions: ctx.campaign.exclusions,
    },
    availableSources: {
      auditReports: reports.length,
      enquiries: enquiries.length,
      labSignals: labSignals.length,
      labCandidates: labCandidates.length,
      labTargets: ctx.campaign.targets.length,
      existingClientDomainsGuarded: activeClientDomains.size,
    },
    liveDiscovery:
      ctx.role === "admin"
        ? {
            allowed: true,
            providers: {
              exa: getProviderRemaining("exa"),
              serpapi: getProviderRemaining("serpapi"),
            },
          }
        : {
            allowed: false,
            providers: null,
          },
    funnelStats: {
      total: acqItems.length,
      review,
      qualified,
      excluded,
      promoted,
      handedOffToAudits,
      confirmedAffordability,
      confirmedUrgency,
      followUpsDue,
    },
  };
}

function handleIngest(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(ingestSchema, payload);
  assertNoSecrets(input.industryFilter, input.geographyFilter);

  const activeClientDomains = loadActiveClientDomains(labId);
  const visibleItems = filterItemsForRole(items(labId), ctx.role);

  const existingByDomain = new Map<string, Item>();
  for (const it of visibleItems) {
    if (it.kind !== "acquisition") continue;
    const dom = asString(it.data.domain).toLowerCase();
    if (dom) existingByDomain.set(dom, it);
  }

  const labTargetsByDomain = new Map<string, Target>();
  const labTargetsById = new Map<string, Target>();
  for (const t of ctx.campaign.targets) {
    labTargetsById.set(t.id, t);
    const dom = sourceDomain(t.source);
    if (dom && !labTargetsByDomain.has(dom)) labTargetsByDomain.set(dom, t);
  }

  const labContactsByTargetId = new Set<string>();
  for (const it of visibleItems) {
    if (it.kind === "contact" && it.targetId) {
      labContactsByTargetId.add(it.targetId);
    }
  }

  const aggregates = new Map<string, DomainAggregate>();
  let skippedExistingClients = 0;
  const sourceBreakdown: Record<string, number> = {
    audit_report: 0,
    enquiry: 0,
    signal: 0,
    candidate: 0,
    lab_target: 0,
  };

  function getOrCreate(
    domain: string,
    website: string,
    company: string,
  ): DomainAggregate {
    let agg = aggregates.get(domain);
    if (!agg) {
      const target = labTargetsByDomain.get(domain);
      agg = {
        domain,
        website,
        company: cleanText(company, 160) || companyNameFromDomain(domain),
        industry: "",
        geography: "",
        sources: new Set(),
        sourceNote: "",
        citations: [],
        targetId: target?.id || "",
        buyer: {},
        snapshot: emptySnapshot(),
        enquiryConfirmedUrgency: { active: false, timeline: "", note: "" },
      };
      aggregates.set(domain, agg);
    } else {
      if (!agg.company && company) agg.company = cleanText(company, 160);
      if (!agg.website && website) agg.website = website;
    }
    return agg;
  }

  const want = new Set(input.sources);

  // 1. Agency prospect audit reports (strictly public/domain-analyzed, excluding active clients)
  if (want.has("audit_report")) {
    const reports = loadProspectAuditReports(activeClientDomains, 150);
    for (const r of reports) {
      const agg = getOrCreate(r.domain, r.url, r.company);
      agg.sources.add("audit_report");
      sourceBreakdown.audit_report++;
      if (r.industry && !agg.industry) agg.industry = r.industry;
      if (r.geography && !agg.geography) agg.geography = r.geography;
      agg.citations.push(...r.citations);
      agg.snapshot = {
        ...agg.snapshot,
        reportId: r.reportId,
        reportCreatedAt: r.createdAt,
        auditOverallScore: r.overallScore,
        auditGrade: r.grade,
        auditBarriers: r.barriers,
        auditSummary: r.summary,
        companySize: r.companySize || agg.snapshot.companySize,
        fundingOrScale: r.fundingOrScale || agg.snapshot.fundingOrScale,
        hiringActive: agg.snapshot.hiringActive || r.hiringActive,
        hiringFocus: r.hiringFocus || agg.snapshot.hiringFocus,
        crmStack: r.crmStack,
        adPixels: r.adPixels,
        domainAgeYears: r.domainAgeYears,
        maturityTier: r.maturityTier,
        isB2B: r.isB2B,
        defaultDealSizeUsd: r.defaultDealSizeUsd,
        hasCaseStudies: r.hasCaseStudies,
        hasBookingOrDemo: r.hasBookingOrDemo,
        fiveSecondVerdict: r.fiveSecondVerdict,
        deliverabilityRisk: r.deliverabilityRisk,
        founderLedDetected: r.founderLedDetected,
        publicLeadership: r.publicLeadership,
        expansionSignals: agg.snapshot.expansionSignals || r.expansionSignals,
      };
    }
  }

  // 2. Consented prospect enquiries (leads table, excluding active clients)
  if (want.has("enquiry")) {
    const enquiries = loadConsentedEnquiries(activeClientDomains, 150);
    for (const eq of enquiries) {
      const agg = getOrCreate(eq.domain, eq.url, eq.company);
      agg.sources.add("enquiry");
      sourceBreakdown.enquiry++;
      agg.snapshot.enquiryCount++;
      if (!agg.snapshot.latestEnquiryAt || eq.createdAt > agg.snapshot.latestEnquiryAt) {
        agg.snapshot.latestEnquiryAt = eq.createdAt;
        agg.snapshot.enquiryRequestType = eq.requestType;
        agg.snapshot.enquiryChallenge = eq.challenge;
        agg.snapshot.enquiryPreferredTime = eq.preferredTime;
        if (eq.name) agg.buyer.name = eq.name;
        if (eq.role) agg.buyer.role = eq.role;
        if (eq.email) agg.buyer.email = eq.email;
        if (eq.phone) agg.buyer.phone = eq.phone;
        const ageDays = daysSince(eq.createdAt);
        agg.enquiryConfirmedUrgency = {
          active: true,
          timeline:
            ageDays <= 14
              ? "immediate_30d"
              : ageDays <= 45
                ? "quarter_90d"
                : "later",
          note: `Consented ${eq.requestType} enquiry submitted on ${eq.createdAt.slice(0, 10)}${eq.preferredTime ? ` (preferred: ${eq.preferredTime})` : ""}.`,
        };
      }
      agg.citations.push({
        url: eq.url,
        title: `Consented enquiry: ${eq.requestType} (${eq.createdAt.slice(0, 10)})`,
        snippet: eq.challenge.slice(0, 200),
      });
    }
  }

  // 3. Growth Lab signals (strictly Lab-scoped & role-filtered)
  if (want.has("signal")) {
    const labSignals = visibleItems.filter((i) => i.kind === "signal");
    for (const sig of labSignals) {
      const linkedTarget = sig.targetId
        ? labTargetsById.get(sig.targetId)
        : undefined;
      const rawUrl = linkedTarget?.source || asString(sig.data.url);
      const norm = normalizeWebsiteUrl(rawUrl);
      if (!norm) continue;
      if (activeClientDomains.has(norm.domain)) {
        skippedExistingClients++;
        continue;
      }
      if (!validateB2BDomain(norm.domain).allowed) continue;

      const agg = getOrCreate(
        norm.domain,
        linkedTarget?.source || norm.url,
        linkedTarget?.company || companyNameFromDomain(norm.domain),
      );
      agg.sources.add("signal");
      sourceBreakdown.signal++;
      agg.snapshot.signalCount++;
      const obs = asString(sig.data.observedAt) || sig.createdAt;
      if (daysSince(obs) <= 90) agg.snapshot.recentSignalCount++;
      const cat = asString(sig.data.category);
      if (cat === "dormant_recovery" || cat === "staleness") {
        agg.snapshot.dormantSignals = true;
      }
      if (cat === "expansion" || cat === "funding" || cat === "product") {
        agg.snapshot.expansionSignals = true;
      }
      if (cat === "hiring") agg.snapshot.hiringActive = true;
      const highlight = cleanText(
        `${cat ? `[${cat}] ` : ""}${sig.title}${asString(sig.data.evidence) ? `: ${asString(sig.data.evidence)}` : ""}`,
        200,
      );
      if (
        highlight &&
        agg.snapshot.signalHighlights.length < 6 &&
        !agg.snapshot.signalHighlights.includes(highlight)
      ) {
        agg.snapshot.signalHighlights.push(highlight);
      }
      if (asString(sig.data.url)) {
        agg.citations.push({
          url: asString(sig.data.url),
          title: cleanText(sig.title, 140),
          snippet: cleanText(asString(sig.data.evidence), 200),
        });
      }
    }
  }

  // 4. Growth Lab candidates (strictly Lab-scoped & role-filtered)
  if (want.has("candidate")) {
    const labCandidates = visibleItems.filter(
      (i) => i.kind === "candidate" && i.status !== "rejected",
    );
    for (const cand of labCandidates) {
      const norm = normalizeWebsiteUrl(
        asString(cand.data.url) || asString(cand.data.domain),
      );
      if (!norm) continue;
      if (activeClientDomains.has(norm.domain)) {
        skippedExistingClients++;
        continue;
      }
      if (!validateB2BDomain(norm.domain).allowed) continue;

      const agg = getOrCreate(norm.domain, norm.url, cand.title);
      agg.sources.add("candidate");
      sourceBreakdown.candidate++;
      if (!agg.industry && asString(cand.data.industry)) {
        agg.industry = cleanText(cand.data.industry, 120);
      }
      if (!agg.geography && asString(cand.data.geography)) {
        agg.geography = cleanText(cand.data.geography, 120);
      }
      agg.snapshot.candidateId = cand.id;
      agg.snapshot.candidateEvidence = cleanText(
        asString(cand.data.evidence),
        400,
      );
      if (cand.targetId && !agg.targetId) agg.targetId = cand.targetId;
      const cits = Array.isArray(cand.data.citations)
        ? (cand.data.citations as Array<{
            url?: string;
            title?: string;
            snippet?: string;
          }>)
        : [];
      for (const c of cits.slice(0, 3)) {
        if (c?.url) {
          agg.citations.push({
            url: cleanText(c.url, 500),
            title: cleanText(c.title || cand.title, 140),
            snippet: cleanText(c.snippet || "", 200),
          });
        }
      }
    }
  }

  // 5. Growth Lab existing campaign targets
  if (want.has("lab_target")) {
    for (const t of ctx.campaign.targets) {
      const norm = normalizeWebsiteUrl(t.source);
      if (!norm) continue;
      if (activeClientDomains.has(norm.domain)) {
        skippedExistingClients++;
        continue;
      }
      const agg = getOrCreate(norm.domain, norm.url, t.company);
      agg.sources.add("lab_target");
      sourceBreakdown.lab_target++;
      agg.targetId = t.id;
      if (t.angle && !agg.snapshot.candidateEvidence) {
        agg.snapshot.candidateEvidence = cleanText(t.angle, 400);
      }
      if (t.buyer && !agg.buyer.name) {
        const emailMatch = t.buyer.match(
          /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
        );
        agg.buyer.name = cleanText(
          t.buyer.replace(emailMatch?.[0] || "", "").replace(/[<>()]/g, ""),
          120,
        );
        if (emailMatch?.[0]) agg.buyer.email = emailMatch[0].toLowerCase();
      }
    }
  }

  let added = 0;
  let updated = 0;
  let skippedFiltered = 0;

  const list = Array.from(aggregates.values());
  for (const agg of list) {
    if (added + updated >= input.limit) break;

    const corpus = `${agg.company} ${agg.domain} ${agg.industry} ${agg.geography} ${agg.snapshot.auditSummary} ${agg.snapshot.candidateEvidence}`;
    if (
      input.industryFilter &&
      !matchesFilterText(input.industryFilter, `${agg.industry} ${corpus}`)
    ) {
      skippedFiltered++;
      continue;
    }
    if (
      input.geographyFilter &&
      !matchesFilterText(input.geographyFilter, `${agg.geography} ${corpus}`)
    ) {
      skippedFiltered++;
      continue;
    }

    const existing = existingByDomain.get(agg.domain);
    const prevData = (existing?.data || {}) as Partial<AcquisitionItemData>;

    // Only auto-apply enquiry urgency if staff hasn't explicitly set a confirmed urgency note
    const urgencyPatch: Partial<UrgencyAssessment> | undefined =
      agg.enquiryConfirmedUrgency.active &&
      prevData.urgency?.status !== "confirmed"
        ? {
            status: "confirmed",
            confirmedTimeline: agg.enquiryConfirmedUrgency.timeline,
            confirmedNote: agg.enquiryConfirmedUrgency.note,
          }
        : undefined;

    const targetId = existing?.targetId || agg.targetId || "";
    const data = buildAcquisitionData({
      campaign: ctx.campaign,
      existing,
      company: agg.company,
      website: agg.website,
      domain: agg.domain,
      industry: agg.industry || undefined,
      geography: agg.geography || undefined,
      sources: Array.from(agg.sources),
      citations: agg.citations,
      buyer:
        agg.buyer.name || agg.buyer.email
          ? {
              name: prevData.buyer?.name || agg.buyer.name || "",
              role: prevData.buyer?.role || agg.buyer.role || "",
              email: prevData.buyer?.email || agg.buyer.email || "",
              phone: prevData.buyer?.phone || agg.buyer.phone || "",
            }
          : undefined,
      urgency: urgencyPatch,
      snapshot: agg.snapshot,
      hasLabContact: Boolean(targetId && labContactsByTargetId.has(targetId)),
    });

    const nextStatus: AcquisitionStatus = existing
      ? ((existing.status as AcquisitionStatus) || "review")
      : data.excludedMatch
        ? "excluded"
        : "review";

    const saved = put(
      labId,
      {
        kind: "acquisition",
        title: data.company,
        targetId,
        status: nextStatus,
        due: existing?.due || data.followUpDate || "",
        data,
      },
      existing?.id,
    );

    existingByDomain.set(agg.domain, saved);
    if (existing) updated++;
    else added++;
  }

  audit(labId, ctx.actor, `acquisition:ingest:${added}added:${updated}updated`);

  return {
    added,
    updated,
    skippedExistingClients,
    skippedFiltered,
    totalProcessed: added + updated,
    sourceBreakdown,
  };
}

async function handleDiscoverLive(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  if (ctx.role !== "admin") {
    throw new Problem(
      "Administrator authorization is required to run live external discovery search.",
      403,
    );
  }
  const input = parseInput(discoverLiveSchema, payload);
  assertNoSecrets(input.query, input.industry, input.geography);

  const exaInfo = getProviderRemaining("exa");
  const serpInfo = getProviderRemaining("serpapi");

  const useExa =
    (input.provider === "exa" || input.provider === "auto") &&
    exaInfo.configured &&
    exaInfo.remainingMonth > 0;
  const useSerp =
    (input.provider === "serpapi" ||
      (input.provider === "auto" && !useExa)) &&
    serpInfo.configured &&
    serpInfo.remainingMonth > 0;

  if (!useExa && !useSerp) {
    throw new Problem(
      "No live discovery provider (Exa or SerpApi) is configured with remaining monthly allowance. Configure keys or limits in Platform Management, or use Zero-Cost Existing Source Sync.",
      400,
    );
  }

  const queryParts = [
    input.query,
    input.industry,
    input.geography,
    !input.query && !input.industry ? ctx.campaign.market.slice(0, 100) : "",
    "B2B company",
  ].filter(Boolean);
  const searchQuery = cleanText(queryParts.join(" "), 260);
  if (!searchQuery) {
    throw new Problem(
      "Provide a search query, industry, or target market to run live discovery.",
      400,
    );
  }

  const providersUsed: string[] = [];
  const rawHits: Array<{
    url: string;
    title: string;
    description: string;
    provider: string;
  }> = [];

  if (useExa) {
    providersUsed.push("exa");
    try {
      const hits = await requestSearch(
        providerKey("exa"),
        `${searchQuery} official website`,
        input.limit,
      );
      for (const h of hits) {
        rawHits.push({ ...h, provider: "exa" });
      }
    } catch (err) {
      if (err instanceof SearchError) {
        throw new Problem(err.message, 502);
      }
      throw new Problem("Exa search request failed.", 502);
    }
  }

  if (useSerp) {
    providersUsed.push("serpapi");
    try {
      const hits = await googleProfiles(providerKey("serpapi"), searchQuery);
      for (const h of hits.slice(0, input.limit)) {
        rawHits.push({ ...h, provider: "serpapi" });
      }
    } catch (err) {
      if (err instanceof SearchError) {
        throw new Problem(err.message, 502);
      }
      throw new Problem("SerpApi search request failed.", 502);
    }
  }

  const activeClientDomains = loadActiveClientDomains(labId);
  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const existingByDomain = new Map<string, Item>();
  for (const it of visibleItems) {
    if (it.kind !== "acquisition") continue;
    const dom = asString(it.data.domain).toLowerCase();
    if (dom) existingByDomain.set(dom, it);
  }
  const labTargetByDomain = new Map<string, Target>();
  for (const t of ctx.campaign.targets) {
    const dom = sourceDomain(t.source);
    if (dom && !labTargetByDomain.has(dom)) labTargetByDomain.set(dom, t);
  }

  let added = 0;
  let updated = 0;
  let skippedExistingClients = 0;
  let skippedInvalid = 0;
  let skippedExcluded = 0;
  const seenDomains = new Set<string>();

  for (const hit of rawHits) {
    const norm = normalizeWebsiteUrl(hit.url);
    if (!norm || seenDomains.has(norm.domain)) {
      skippedInvalid++;
      continue;
    }
    seenDomains.add(norm.domain);

    if (!validateB2BDomain(norm.domain).allowed) {
      skippedInvalid++;
      continue;
    }
    if (activeClientDomains.has(norm.domain)) {
      skippedExistingClients++;
      continue;
    }

    const company =
      cleanText(hit.title.split(/[|\-–—:]/)[0], 120) ||
      companyNameFromDomain(norm.domain);

    if (matchesExclusion(ctx.campaign.exclusions, company, norm.url)) {
      skippedExcluded++;
      continue;
    }

    const existing = existingByDomain.get(norm.domain);
    const linkedTarget = labTargetByDomain.get(norm.domain);
    const data = buildAcquisitionData({
      campaign: ctx.campaign,
      existing,
      company: existing ? existing.title : company,
      website: norm.url,
      domain: norm.domain,
      industry: input.industry || undefined,
      geography: input.geography || undefined,
      sources: ["live_discovery"],
      sourceNote: `Admin-authorized live search (${hit.provider}): "${searchQuery}"`,
      citations: [
        {
          url: hit.url,
          title: cleanText(hit.title || company, 140),
          snippet: cleanText(hit.description, 220),
        },
      ],
      snapshot: {
        candidateEvidence: cleanText(
          hit.description || `Discovered via ${hit.provider} query "${searchQuery}"`,
          400,
        ),
      },
    });

    const saved = put(
      labId,
      {
        kind: "acquisition",
        title: data.company,
        targetId: existing?.targetId || linkedTarget?.id || "",
        status: existing ? existing.status : "review",
        due: existing?.due || data.followUpDate || "",
        data,
      },
      existing?.id,
    );

    existingByDomain.set(norm.domain, saved);
    if (existing) updated++;
    else added++;
  }

  audit(
    labId,
    ctx.actor,
    `acquisition:discover_live:${providersUsed.join("+")}:${added}added:${updated}updated`,
  );

  return {
    added,
    updated,
    skippedExistingClients,
    skippedInvalid,
    skippedExcluded,
    providersUsed,
    queryUsed: searchQuery,
  };
}

function handleAddManual(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(addManualSchema, payload);
  assertNoSecrets(
    input.company,
    input.website,
    input.needSummary,
    input.growthNotes,
    input.affordabilityNote,
    input.urgencyNote,
    input.nextStep,
    input.sourceNote,
  );

  if (
    input.affordabilityStatus === "confirmed" &&
    input.confirmedBudgetInr === null &&
    !input.affordabilityNote.trim()
  ) {
    throw new Problem(
      "Confirmed affordability requires either a monthly budget figure (INR) or a confirmation evidence note.",
      400,
    );
  }
  if (
    input.urgencyStatus === "confirmed" &&
    !input.confirmedTimeline &&
    !input.urgencyNote.trim()
  ) {
    throw new Problem(
      "Confirmed urgency requires either a confirmed buying timeline or an evidence note.",
      400,
    );
  }

  const norm = normalizeWebsiteUrl(input.website);
  if (!norm) {
    throw new Problem("Enter a valid company website domain or HTTPS URL.", 400);
  }
  const b2b = validateB2BDomain(norm.domain);
  if (!b2b.allowed) {
    throw new Problem(
      b2b.reason || "Website must be a valid B2B company domain.",
      400,
    );
  }

  const activeClientDomains = loadActiveClientDomains(labId);
  if (activeClientDomains.has(norm.domain)) {
    throw new Problem(
      "This domain already belongs to an active Marvoz client workspace and cannot be added to net-new agency acquisition.",
      409,
    );
  }

  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const existing = visibleItems.find(
    (i) =>
      i.kind === "acquisition" &&
      asString(i.data.domain).toLowerCase() === norm.domain,
  );

  const data = buildAcquisitionData({
    campaign: ctx.campaign,
    existing,
    company: input.company,
    website: norm.url,
    domain: norm.domain,
    industry: input.industry,
    geography: input.geography,
    sources: ["manual"],
    sourceNote: input.sourceNote,
    citations: [
      {
        url: norm.url,
        title: `${input.company} (Manual entry)`,
        snippet: cleanText(
          input.needSummary || input.sourceNote || "Entered manually in Growth Lab.",
          200,
        ),
      },
    ],
    needSummary: input.needSummary,
    growthNotes: input.growthNotes,
    buyer: {
      name: input.buyerName,
      role: input.buyerRole,
      email: input.buyerEmail.toLowerCase(),
      phone: input.buyerPhone,
      linkedin: input.buyerLinkedin,
    },
    affordability: {
      status: input.affordabilityStatus,
      confirmedBudgetInr: input.confirmedBudgetInr,
      confirmedNote: input.affordabilityNote,
    },
    urgency: {
      status: input.urgencyStatus,
      confirmedTimeline: input.confirmedTimeline,
      confirmedNote: input.urgencyNote,
    },
    snapshot: {
      companySize: input.companySize || undefined,
    },
    nextStep: input.nextStep,
    followUpDate: input.followUpDate,
  });

  const initialStatus: AcquisitionStatus = existing
    ? ((existing.status as AcquisitionStatus) || "review")
    : data.excludedMatch
      ? "excluded"
      : "review";

  let saved = put(
    labId,
    {
      kind: "acquisition",
      title: data.company,
      targetId: existing?.targetId || "",
      status: initialStatus,
      due: input.followUpDate || existing?.due || "",
      data,
    },
    existing?.id,
  );

  let promotedTargetId = saved.targetId;
  if (input.promoteToCampaign && initialStatus !== "excluded") {
    const promo = promoteAcquisitionsToLabTargets(
      labId,
      [{ item: saved, data }],
      activeClientDomains,
    );
    const tid = promo.resolvedTargetIdByItemId.get(saved.id);
    if (tid && tid !== saved.targetId) {
      promotedTargetId = tid;
      saved = put(
        labId,
        {
          kind: "acquisition",
          title: saved.title,
          targetId: tid,
          status: saved.status,
          due: saved.due,
          data,
        },
        saved.id,
      );
    }
  }

  audit(
    labId,
    ctx.actor,
    `acquisition:add_manual:${existing ? "merged" : "created"}:${norm.domain}`,
  );

  return {
    item: saved,
    merged: Boolean(existing),
    promotedTargetId,
  };
}

function handleQualify(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(qualifySchema, payload);
  assertNoSecrets(
    input.decisionRationale,
    input.nextStep,
    input.needSummary,
    input.growthNotes,
    input.affordabilityNote,
    input.urgencyNote,
  );

  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const existing = visibleItems.find(
    (i) => i.kind === "acquisition" && i.id === input.id,
  );
  if (!existing) {
    throw new Problem("Acquisition record not found in Growth Lab.", 404);
  }
  const prev = (existing.data || {}) as Partial<AcquisitionItemData>;

  const nextAffStatus =
    input.affordabilityStatus ?? prev.affordability?.status ?? "unknown";
  const nextBudget =
    input.confirmedBudgetInr !== undefined
      ? input.confirmedBudgetInr
      : (prev.affordability?.confirmedBudgetInr ?? null);
  const nextAffNote =
    input.affordabilityNote !== undefined
      ? input.affordabilityNote
      : (prev.affordability?.confirmedNote ?? "");

  if (
    nextAffStatus === "confirmed" &&
    nextBudget === null &&
    !nextAffNote.trim()
  ) {
    throw new Problem(
      "Confirmed affordability requires either a confirmed monthly budget (INR) or confirmation evidence note.",
      400,
    );
  }

  const nextUrgStatus =
    input.urgencyStatus ?? prev.urgency?.status ?? "unknown";
  const nextTimeline =
    input.confirmedTimeline !== undefined
      ? input.confirmedTimeline
      : (prev.urgency?.confirmedTimeline ?? "");
  const nextUrgNote =
    input.urgencyNote !== undefined
      ? input.urgencyNote
      : (prev.urgency?.confirmedNote ?? "");

  if (nextUrgStatus === "confirmed" && !nextTimeline && !nextUrgNote.trim()) {
    throw new Problem(
      "Confirmed urgency requires either a confirmed buying timeline or confirmation evidence note.",
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const qualifiedAt =
    input.status === "qualified" ? prev.qualifiedAt || nowIso : null;

  const hasLabContact = Boolean(
    existing.targetId &&
      visibleItems.some(
        (i) => i.kind === "contact" && i.targetId === existing.targetId,
      ),
  );

  const data = buildAcquisitionData({
    campaign: ctx.campaign,
    existing,
    company: prev.company || existing.title,
    website: prev.website || "",
    domain: prev.domain || "",
    industry: input.industry,
    geography: input.geography,
    sources: prev.sources ?? ["manual"],
    needSummary: input.needSummary,
    growthNotes: input.growthNotes,
    buyer: {
      name: input.buyerName,
      role: input.buyerRole,
      email: input.buyerEmail !== undefined ? input.buyerEmail.toLowerCase() : undefined,
      phone: input.buyerPhone,
      linkedin: input.buyerLinkedin,
    },
    affordability: {
      status: nextAffStatus,
      confirmedBudgetInr: nextBudget,
      confirmedNote: nextAffNote,
    },
    urgency: {
      status: nextUrgStatus,
      confirmedTimeline: nextTimeline,
      confirmedNote: nextUrgNote,
    },
    modeOverride: input.modeOverride,
    programOverride: input.programOverride,
    decisionRationale: input.decisionRationale,
    decidedBy: ctx.actor,
    decidedAt: nowIso,
    nextStep: input.nextStep,
    followUpDate: input.followUpDate,
    qualifiedAt,
    hasLabContact,
  });

  // Always run campaign promotion/sync OUTSIDE store.put()!
  const activeClientDomains = loadActiveClientDomains(labId);
  let targetId = existing.targetId;
  let promotionNote = "";

  if (input.status === "qualified" || existing.targetId) {
    const promo = promoteAcquisitionsToLabTargets(
      labId,
      [{ item: existing, data, desiredStatus: input.status }],
      activeClientDomains,
    );
    const resolved = promo.resolvedTargetIdByItemId.get(existing.id);
    if (resolved) {
      targetId = resolved;
    } else if (input.status === "qualified" && promo.skipped[0]) {
      throw new Problem(
        `Cannot qualify target: ${promo.skipped[0].reason}`,
        400,
      );
    }
    if (promo.createdTargetIds.has(existing.id)) {
      promotionNote = "Promoted to Growth Lab campaign targets.";
    } else if (promo.linkedExistingIds.has(existing.id) && !existing.targetId) {
      promotionNote = "Linked to existing Growth Lab campaign target.";
    }
  }

  const saved = put(
    labId,
    {
      kind: "acquisition",
      title: data.company,
      targetId,
      status: input.status,
      due: input.followUpDate,
      data,
    },
    existing.id,
  );

  let taskId = "";
  if (input.createFollowUpTask && input.nextStep.trim()) {
    const task = put(labId, {
      kind: "task",
      targetId,
      title: cleanText(`Follow-up (${data.company}): ${input.nextStep}`, 240),
      status: "open",
      due: input.followUpDate,
      data: {
        owner: "staff",
        note: input.nextStep,
        outcome: "",
        source: "acquisition",
        acquisitionItemId: saved.id,
      },
    });
    taskId = task.id;
  }

  audit(labId, ctx.actor, `acquisition:qualify:${input.status}:${saved.id}`);

  return {
    item: saved,
    targetId,
    taskId,
    promotionNote,
  };
}

function handlePromote(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(promoteSchema, payload);
  const activeClientDomains = loadActiveClientDomains(labId);

  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const itemMap = new Map(
    visibleItems
      .filter((i) => i.kind === "acquisition")
      .map((i) => [i.id, i]),
  );

  const selected: Array<{ item: Item; data: AcquisitionItemData }> = [];
  for (const id of input.ids) {
    const it = itemMap.get(id);
    if (!it) throw new Problem(`Acquisition record not found (${id}).`, 404);
    selected.push({
      item: it,
      data: it.data as AcquisitionItemData,
    });
  }

  const promo = promoteAcquisitionsToLabTargets(
    labId,
    selected,
    activeClientDomains,
  );

  const promoted: Array<{ id: string; targetId: string; company: string }> = [];
  const linkedExisting: Array<{ id: string; targetId: string; company: string }> =
    [];

  for (const { item, data } of selected) {
    const tid = promo.resolvedTargetIdByItemId.get(item.id);
    if (!tid) continue;
    if (tid !== item.targetId) {
      put(
        labId,
        {
          kind: "acquisition",
          title: item.title,
          targetId: tid,
          status: item.status,
          due: item.due,
          data,
        },
        item.id,
      );
    }
    if (promo.createdTargetIds.has(item.id)) {
      promoted.push({ id: item.id, targetId: tid, company: item.title });
    } else if (promo.linkedExistingIds.has(item.id)) {
      linkedExisting.push({ id: item.id, targetId: tid, company: item.title });
    }
  }

  audit(
    labId,
    ctx.actor,
    `acquisition:promote:${promoted.length}new:${linkedExisting.length}linked`,
  );

  return {
    promoted,
    linkedExisting,
    skipped: promo.skipped,
  };
}

function handleRecompute(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(recomputeSchema, payload);

  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const labContactsByTargetId = new Set(
    visibleItems
      .filter((i) => i.kind === "contact" && i.targetId)
      .map((i) => i.targetId),
  );

  const acqList = visibleItems.filter((i) => {
    if (i.kind !== "acquisition") return false;
    return input.id ? i.id === input.id : true;
  });

  if (input.id && acqList.length === 0) {
    throw new Problem("Acquisition record not found in Growth Lab.", 404);
  }

  let updatedCount = 0;
  for (const item of acqList) {
    const prev = (item.data || {}) as Partial<AcquisitionItemData>;
    const data = buildAcquisitionData({
      campaign: ctx.campaign,
      existing: item,
      company: prev.company || item.title,
      website: prev.website || "",
      domain: prev.domain || "",
      sources: prev.sources ?? ["manual"],
      hasLabContact: Boolean(
        item.targetId && labContactsByTargetId.has(item.targetId),
      ),
    });
    put(
      labId,
      {
        kind: "acquisition",
        title: data.company,
        targetId: item.targetId,
        status: item.status,
        due: item.due,
        data,
      },
      item.id,
    );
    updatedCount++;
  }

  audit(labId, ctx.actor, `acquisition:recompute:${updatedCount}`);
  return { updatedCount };
}

function handleHandoffAudit(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(handoffAuditSchema, payload);
  assertNoSecrets(input.note);

  const activeClientDomains = loadActiveClientDomains(labId);
  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const existing = visibleItems.find(
    (i) => i.kind === "acquisition" && i.id === input.id,
  );
  if (!existing) {
    throw new Problem("Acquisition record not found in Growth Lab.", 404);
  }
  if (existing.status === "excluded") {
    throw new Problem(
      "Excluded prospects cannot be handed off to Audits. Change status to Review or Qualified first.",
      400,
    );
  }

  const prev = existing.data as AcquisitionItemData;
  const handoffNext =
    input.note || prev.nextStep || "Prepare client-safe growth audit in Audits";

  const promo = promoteAcquisitionsToLabTargets(
    labId,
    [
      {
        item: existing,
        data: { ...prev, nextStep: handoffNext },
      },
    ],
    activeClientDomains,
  );
  const targetId = promo.resolvedTargetIdByItemId.get(existing.id);
  if (!targetId) {
    throw new Problem(
      promo.skipped[0]?.reason ||
        "Could not promote prospect to Growth Lab targets for audit handoff.",
      400,
    );
  }

  // Only pass public/domain-verified & safe prospect evidence to Audits (never internal pricing/private intel)
  const safeEvidence: string[] = [
    ...prev.snapshot.auditBarriers.slice(0, 4),
    ...prev.snapshot.signalHighlights.slice(0, 2),
    prev.snapshot.enquiryChallenge
      ? `Prospect-stated challenge: ${prev.snapshot.enquiryChallenge.slice(0, 220)}`
      : "",
    `Recommended offer: ${prev.service}`,
  ].filter(Boolean);

  let taskId = prev.auditHandoff?.taskId || "";
  if (input.createTask) {
    const existingOpenTask = visibleItems.find(
      (i) =>
        i.kind === "task" &&
        i.status === "open" &&
        i.targetId === targetId &&
        asString(i.data.source) === "acquisition_audit_handoff",
    );
    if (existingOpenTask) {
      taskId = existingOpenTask.id;
    } else {
      const createdTask = put(labId, {
        kind: "task",
        targetId,
        title: cleanText(
          `Prepare growth audit for ${prev.company || existing.title}`,
          240,
        ),
        status: "open",
        due: existing.due || prev.followUpDate || "",
        data: {
          owner: "staff",
          note: handoffNext,
          outcome: "",
          source: "acquisition_audit_handoff",
          acquisitionItemId: existing.id,
        },
      });
      taskId = createdTask.id;
    }
  }

  const handoff: AuditHandoffRecord = {
    handedOffAt: new Date().toISOString(),
    handedOffBy: ctx.actor,
    targetId,
    note: input.note,
    taskId,
    safeEvidence,
  };

  const nextData: AcquisitionItemData = {
    ...prev,
    nextStep: handoffNext,
    auditHandoff: handoff,
  };

  const saved = put(
    labId,
    {
      kind: "acquisition",
      title: existing.title,
      targetId,
      status: existing.status,
      due: existing.due,
      data: nextData,
    },
    existing.id,
  );

  audit(labId, ctx.actor, `acquisition:handoff_audit:${targetId}`);

  return {
    item: saved,
    targetId,
    createdTarget: promo.createdTargetIds.has(existing.id),
    taskId,
    goSection: "audits" as const,
  };
}

function handleCompleteFollowUp(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  const input = parseInput(completeFollowUpSchema, payload);
  assertNoSecrets(input.outcome, input.nextStep);

  const visibleItems = filterItemsForRole(items(labId), ctx.role);
  const existing = visibleItems.find(
    (i) => i.kind === "acquisition" && i.id === input.id,
  );
  if (!existing) {
    throw new Problem("Acquisition record not found in Growth Lab.", 404);
  }
  const prev = existing.data as AcquisitionItemData;

  const entry: FollowUpLogEntry = {
    at: new Date().toISOString(),
    actor: ctx.actor,
    outcome: input.outcome,
    nextStep: input.nextStep,
    nextFollowUpDate: input.nextFollowUpDate,
  };

  const nextLog = [entry, ...(prev.followUpLog ?? [])].slice(0, 30);
  const nextData: AcquisitionItemData = {
    ...prev,
    nextStep: input.nextStep || prev.nextStep,
    followUpDate: input.nextFollowUpDate,
    followUpLog: nextLog,
  };

  // Sync Lab target next/followUp first (outside store.put)
  if (existing.targetId) {
    updateCampaign(labId, (current) => {
      const idx = current.targets.findIndex((t) => t.id === existing.targetId);
      if (idx < 0) return current;
      const targets = [...current.targets];
      targets[idx] = {
        ...targets[idx],
        next: nextData.nextStep || targets[idx].next,
        followUp: input.nextFollowUpDate,
      };
      return { ...current, targets };
    });
  }

  const saved = put(
    labId,
    {
      kind: "acquisition",
      title: existing.title,
      targetId: existing.targetId,
      status: existing.status,
      due: input.nextFollowUpDate,
      data: nextData,
    },
    existing.id,
  );

  // If a Lab follow-up task was specified, mark it done with outcome
  if (input.taskId) {
    const task = visibleItems.find(
      (i) => i.kind === "task" && i.id === input.taskId,
    );
    if (task) {
      put(
        labId,
        {
          kind: "task",
          targetId: task.targetId,
          title: task.title,
          status: "done",
          due: task.due,
          data: {
            ...task.data,
            owner: "staff",
            outcome: input.outcome,
          },
        },
        task.id,
      );
    }
  }

  audit(labId, ctx.actor, `acquisition:complete_followup:${saved.id}`);
  return { item: saved, logged: entry };
}

function handleRemove(ctx: Context, payload: unknown) {
  const labId = assertGrowthLab(ctx);
  if (ctx.role !== "admin") {
    throw new Problem(
      "Administrator access required to delete acquisition records.",
      403,
    );
  }
  const input = parseInput(removeSchema, payload);
  remove(labId, "acquisition", input.id);
  audit(labId, ctx.actor, `acquisition:remove:${input.id}`);
  return { removed: input.id };
}

// ---------------------------------------------------------------------------
// Public Section Entrypoint
// ---------------------------------------------------------------------------

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  // Always verify Growth Lab scope before dispatching any action
  assertGrowthLab(ctx);

  switch (action) {
    case "summary":
      parseInput(summarySchema, payload);
      return handleSummary(ctx);
    case "ingest":
      return handleIngest(ctx, payload);
    case "discover_live":
      return handleDiscoverLive(ctx, payload);
    case "add_manual":
      return handleAddManual(ctx, payload);
    case "qualify":
      return handleQualify(ctx, payload);
    case "promote":
      return handlePromote(ctx, payload);
    case "recompute":
      return handleRecompute(ctx, payload);
    case "handoff_audit":
      return handleHandoffAudit(ctx, payload);
    case "complete_followup":
      return handleCompleteFollowUp(ctx, payload);
    case "remove":
      return handleRemove(ctx, payload);
    default:
      throw new Problem(
        `Unknown acquisition action "${cleanText(action, 60)}" for ${campaignDisplayName(ctx.campaign)}.`,
        400,
      );
  }
}
