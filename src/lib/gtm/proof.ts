import { z } from "zod";
import { db, digest } from "../db";
import { generate } from "../gemini";
import {
  campaignDisplayName,
  qualified,
  type Campaign,
} from "../sales/campaign";
import { loadCampaignPortfolio } from "../sales/onboardingStore";
import { canAccess } from "./access";
import { isGrowthLab } from "./lab";
import type { Context, Item, Mode } from "./model";
import {
  evaluateApprovalFreshness,
  extractFeedback,
  isClientFacingApproval,
  recordDeliveryAudit,
} from "./portal";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  readCampaign,
  remove,
  sanitizeCampaignForRole,
} from "./store";

// ============================================================================
// Constants & Types
// ============================================================================

export const MIN_BENCHMARK_COHORT = 3;

export const PROOF_ASSET_TYPES = [
  "case_study",
  "one_pager",
  "linkedin_post",
  "founder_post",
  "slide_deck",
  "testimonial_draft",
  "referral_draft",
] as const;

export type ProofAssetType = (typeof PROOF_ASSET_TYPES)[number];

export const PROOF_ASSET_LABELS: Record<ProofAssetType, string> = {
  case_study: "Case study",
  one_pager: "Executive one-pager",
  linkedin_post: "LinkedIn post",
  founder_post: "Founder story",
  slide_deck: "Slide deck",
  testimonial_draft: "Testimonial draft",
  referral_draft: "Referral ask draft",
};

export const REFERRAL_RELATIONSHIPS = [
  "client_champion",
  "agency_partner",
  "advisor",
  "ecosystem_partner",
  "past_buyer",
] as const;

export type ReferralRelationship = (typeof REFERRAL_RELATIONSHIPS)[number];

export const REFERRAL_STATUSES = [
  "identified",
  "invited",
  "active",
  "intro_made",
  "converted",
  "paused",
] as const;

export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const EXTERNAL_CONSENT_EVIDENCE_TYPES = [
  "signed_email",
  "signed_pdf",
  "contract_clause",
  "recorded_call",
  "written_message",
] as const;

export type ExternalConsentEvidenceType =
  (typeof EXTERNAL_CONSENT_EVIDENCE_TYPES)[number];

export type ProofEvidenceItem = {
  id: string;
  sourceKind:
    | "audit"
    | "growth_audit"
    | "baseline"
    | "campaign"
    | "experiment"
    | "meeting"
    | "deal"
    | "proposal"
    | "feedback"
    | "report";
  sourceId: string;
  date: string;
  label: string;
  detail: string;
  verified: boolean;
};

export type ProofMetricRow = {
  label: string;
  baseline: string;
  actual: string;
  delta: string;
  source: string;
  isEstimate?: boolean;
};

export type ProofSlide = {
  slideNumber: number;
  title: string;
  headline: string;
  bullets: string[];
  metricCallout: string;
  evidenceIds: string[];
  speakerNotes: string;
};

export type ConsentScope = {
  allowName: boolean;
  allowMetrics: boolean;
  allowQuote: boolean;
  allowExternalPublish: boolean;
  channels: string[];
};

export type ConsentHistoryEntry = {
  event:
    | "staff_approved"
    | "consent_requested"
    | "portal_granted"
    | "portal_rejected"
    | "external_attested"
    | "published"
    | "revoked"
    | "invalidated_by_revision";
  at: string;
  by: string;
  version: number;
  contentHash: string;
  detail: string;
};

export type ConsentProvenance =
  | {
      method: "portal_client";
      approvalId: string;
      portalActor: string;
      decidedAt: string;
      clientReason: string;
      auditVerified: true;
      scope: ConsentScope;
    }
  | {
      method: "admin_attested_external";
      adminAttested: true;
      attestedBy: string;
      attestedAt: string;
      consenterName: string;
      consenterTitle: string;
      consenterEmail: string;
      evidenceType: ExternalConsentEvidenceType;
      evidenceRef: string;
      consentDate: string;
      scope: ConsentScope;
      note: string;
    };

export type LiveConsentEvaluation = {
  valid: boolean;
  status:
    | "none"
    | "pending_client"
    | "granted"
    | "rejected"
    | "revoked"
    | "invalidated_by_revision"
    | "staff_bypass_blocked";
  method: "" | "portal_client" | "admin_attested_external";
  reason: string;
  approvalId: string;
  grantedAt: string;
  grantedBy: string;
  versionHashMatches: boolean;
  auditVerified: boolean;
  scope: ConsentScope;
  provenance: ConsentProvenance | null;
};

export type TimelineEvent = {
  id: string;
  date: string;
  category:
    | "audit"
    | "baseline"
    | "campaign"
    | "experiment"
    | "meeting"
    | "deal"
    | "proposal"
    | "feedback"
    | "consent";
  title: string;
  detail: string;
  sourceKind: string;
  sourceId: string;
  verified: boolean;
};

export type EngagementActuals = {
  targetsTotal: number;
  targetsActive: number;
  targetsApproved: number;
  targetsQualified: number;
  targetsIntroduced: number;
  messagesSent: number;
  repliesReceived: number;
  replyRatePct: number | null;
  experimentsTotal: number;
  experimentsCompleted: number;
  meetingsScheduled: number;
  meetingsHeld: number;
  proposalsApproved: number;
  dealsTotal: number;
  dealsOpen: number;
  dealsWon: number;
  dealsLost: number;
  winRatePct: number | null;
  openPipelineInr: number;
  wonValueInr: number;
  sourcedDealsWon: number;
  influencedDealsWon: number;
  avgCycleDays: number | null;
  publishedReports: number;
  clientFeedbackCount: number;
  clientApprovalsApproved: number;
  latestAuditScore: number | null;
  latestAuditGrade: string;
  latestAuditDate: string;
  approvedGrowthAudits: number;
};

export type BaselineRecord = {
  id: string | null;
  capturedAt: string;
  capturedBy: string;
  sourceSummary: string;
  auditScore: number | null;
  auditGrade: string;
  auditDate: string;
  monthlyQualifiedLeads: number | null;
  monthlyMeetings: number | null;
  replyRatePct: number | null;
  winRatePct: number | null;
  avgSalesCycleDays: number | null;
  activePipelineInr: number | null;
  notes: string;
  evidenceRefs: ProofEvidenceItem[];
};

export type MilestoneSuggestion = {
  id: string;
  milestoneKey: string;
  title: string;
  reason: string;
  suggestedAssetType: ProofAssetType;
  recommendedAnonymized: boolean;
  evidenceIds: string[];
  triggeredAt: string;
  status: "suggested" | "drafted" | "task_created" | "dismissed";
  linkedAssetId: string;
  linkedTaskId: string;
};

export type ProofAssetView = {
  id: string;
  clientId: string;
  title: string;
  status: "draft" | "approved" | "published";
  assetType: ProofAssetType;
  version: number;
  contentHash: string;
  text: string;
  quote: string;
  url: string;
  anonymizeClient: boolean;
  audienceLabel: string;
  slides: ProofSlide[];
  metrics: ProofMetricRow[];
  evidence: ProofEvidenceItem[];
  generationMode: "deterministic" | "ai_assisted";
  generationModel: string;
  staffApprovedAt: string;
  staffApprovedBy: string;
  staffApprovedHash: string;
  staffReviewNote: string;
  staffApprovalCurrent: boolean;
  consentApprovalId: string;
  consentRequestedAt: string;
  consentRequestedBy: string;
  consentRevokedAt: string;
  consentRevokedBy: string;
  consentRevokedReason: string;
  publishedAt: string;
  publishedBy: string;
  liveConsent: LiveConsentEvaluation;
  consentHistory: ConsentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
};

export type PortfolioCard = {
  id: string;
  clientId: string;
  clientLabel: string;
  anonymizeClient: boolean;
  assetType: ProofAssetType;
  title: string;
  summary: string;
  quote: string;
  url: string;
  metrics: ProofMetricRow[];
  publishedAt: string;
  consentMethod: "portal_client" | "admin_attested_external";
  version: number;
};

export type BenchmarkMetricAggregate = {
  key: string;
  label: string;
  unit: string;
  sampleSize: number;
  suppressed: boolean;
  median: number | null;
  mean: number | null;
  note: string;
};

export type IndustryBenchmarkBucket = {
  industry: string;
  cohortCount: number;
  metrics: BenchmarkMetricAggregate[];
};

export type AnonymizedBenchmarksView = {
  minCohortThreshold: number;
  authorizedEngagementCount: number;
  eligibleCohortCount: number;
  suppressed: boolean;
  suppressionReason: string;
  scopeNote: string;
  metrics: BenchmarkMetricAggregate[];
  industryCohorts: IndustryBenchmarkBucket[];
};

export type ReferralPartnerView = {
  id: string;
  partnerName: string;
  company: string;
  role: string;
  email: string;
  relationshipType: ReferralRelationship;
  status: ReferralStatus;
  warmIntrosMade: number;
  qualifiedIntros: number;
  convertedDeals: number;
  commissionOrTermNote: string;
  linkedDraftId: string;
  nextStep: string;
  due: string;
  notes: string;
  updatedAt: string;
};

export type ProofSummaryPayload = {
  clientId: string;
  clientName: string;
  role: "admin" | "manager";
  serviceMode: Mode;
  isGrowthLab: boolean;
  baseline: BaselineRecord;
  suggestedBaseline: Omit<BaselineRecord, "id" | "capturedBy">;
  actuals: EngagementActuals;
  deltas: ProofMetricRow[];
  timeline: TimelineEvent[];
  evidencePool: ProofEvidenceItem[];
  milestones: MilestoneSuggestion[];
  assets: ProofAssetView[];
  portfolio: PortfolioCard[];
  benchmarks: AnonymizedBenchmarksView;
  referralPartners: ReferralPartnerView[];
  referralStats: {
    totalPartners: number;
    activePartners: number;
    warmIntrosMade: number;
    convertedDeals: number;
  };
  linkedTasks: Array<{
    id: string;
    title: string;
    status: string;
    owner: string;
    due: string;
    note: string;
    proofAssetId: string;
    milestoneKey: string;
  }>;
  linkedApprovals: Array<{
    id: string;
    title: string;
    status: string;
    due: string;
    decidedBy: string;
    decidedAt: string;
    reason: string;
    proofAssetId: string;
    proofContentHash: string;
  }>;
};

// ============================================================================
// Strict Zod Schemas
// ============================================================================

const isoDate = z.union([z.literal(""), z.iso.date()]);
const optionalEmail = z.union([
  z.literal(""),
  z.string().trim().max(200).pipe(z.email()),
]);
const optionalHttpsUrl = z.union([
  z.literal(""),
  z.string().trim().max(500).pipe(z.url({ protocol: /^https$/ })),
]);

const consentScopeSchema = z.strictObject({
  allowName: z.boolean().default(true),
  allowMetrics: z.boolean().default(true),
  allowQuote: z.boolean().default(false),
  allowExternalPublish: z.boolean().default(true),
  channels: z
    .array(z.string().trim().min(1).max(60))
    .max(12)
    .default(["website", "sales_deck", "linkedin", "buyer_room"]),
});

const proofSlideSchema = z.strictObject({
  slideNumber: z.number().int().min(1).max(30),
  title: z.string().trim().min(1).max(160),
  headline: z.string().trim().min(1).max(260),
  bullets: z.array(z.string().trim().min(1).max(400)).max(10),
  metricCallout: z.string().trim().max(180).default(""),
  evidenceIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  speakerNotes: z.string().trim().max(1200).default(""),
});

const proofMetricRowSchema = z.strictObject({
  label: z.string().trim().min(1).max(120),
  baseline: z.string().trim().max(120),
  actual: z.string().trim().max(120),
  delta: z.string().trim().max(120),
  source: z.string().trim().max(180),
  isEstimate: z.boolean().optional(),
});

const summarySchema = z.strictObject({});

const captureBaselineSchema = z.strictObject({
  capturedAt: z.iso.date(),
  sourceSummary: z.string().trim().min(3).max(400),
  auditScore: z.number().min(0).max(100).nullable().optional().default(null),
  auditGrade: z.string().trim().max(16).optional().default(""),
  auditDate: isoDate.optional().default(""),
  monthlyQualifiedLeads: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .nullable()
    .optional()
    .default(null),
  monthlyMeetings: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .nullable()
    .optional()
    .default(null),
  replyRatePct: z.number().min(0).max(100).nullable().optional().default(null),
  winRatePct: z.number().min(0).max(100).nullable().optional().default(null),
  avgSalesCycleDays: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .nullable()
    .optional()
    .default(null),
  activePipelineInr: z
    .number()
    .int()
    .min(0)
    .max(10_000_000_000)
    .nullable()
    .optional()
    .default(null),
  notes: z.string().trim().max(2400).optional().default(""),
});

const generateAssetSchema = z.strictObject({
  assetType: z.enum(PROOF_ASSET_TYPES),
  title: z.string().trim().max(240).optional().default(""),
  anonymizeClient: z.boolean().optional(),
  audienceLabel: z.string().trim().max(160).optional().default(""),
  customAngle: z.string().trim().max(600).optional().default(""),
  evidenceIds: z.array(z.string().trim().min(1).max(64)).max(40).optional(),
  milestoneKey: z.string().trim().max(80).optional().default(""),
  useAiPolish: z.boolean().optional().default(false),
});

const updateAssetSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  title: z.string().trim().min(2).max(240),
  text: z.string().trim().min(10).max(30_000),
  quote: z.string().trim().max(1600).optional().default(""),
  url: optionalHttpsUrl.optional().default(""),
  anonymizeClient: z.boolean().optional(),
  audienceLabel: z.string().trim().max(160).optional(),
  slides: z.array(proofSlideSchema).max(25).optional(),
  metrics: z.array(proofMetricRowSchema).max(20).optional(),
});

const approveAssetSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  reviewNote: z.string().trim().max(1200).optional().default(""),
});

const requestConsentSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  note: z.string().trim().min(5).max(2000),
  due: isoDate.optional().default(""),
  scope: consentScopeSchema.optional(),
  createTrackingTask: z.boolean().optional().default(true),
});

const recordExternalConsentSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  adminAttested: z.literal(true),
  consenterName: z.string().trim().min(2).max(120),
  consenterTitle: z.string().trim().min(2).max(120),
  consenterEmail: optionalEmail.optional().default(""),
  evidenceType: z.enum(EXTERNAL_CONSENT_EVIDENCE_TYPES),
  evidenceRef: z.string().trim().min(5).max(600),
  consentDate: z.iso.date(),
  scope: consentScopeSchema,
  note: z.string().trim().max(1200).optional().default(""),
});

const publishAssetSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  url: optionalHttpsUrl.optional(),
});

const revokeConsentSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  reason: z.string().trim().min(3).max(1000),
});

const exportAssetSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  format: z
    .enum(["markdown", "slides_json", "slides_html", "social_copy", "plain_text"])
    .default("markdown"),
});

const exportPortfolioSchema = z.strictObject({
  format: z.enum(["markdown", "json"]).default("markdown"),
});

const exportBenchmarksSchema = z.strictObject({
  format: z.enum(["markdown", "json"]).default("markdown"),
});

const deleteAssetSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const milestoneActionSchema = z.strictObject({
  milestoneKey: z.string().trim().min(2).max(80),
  mode: z.enum(["create_task", "dismiss", "restore"]),
  due: isoDate.optional().default(""),
});

const saveReferralPartnerSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  partnerName: z.string().trim().min(2).max(120),
  company: z.string().trim().min(1).max(160),
  role: z.string().trim().max(120).optional().default(""),
  email: optionalEmail.optional().default(""),
  relationshipType: z.enum(REFERRAL_RELATIONSHIPS),
  status: z.enum(REFERRAL_STATUSES).default("identified"),
  warmIntrosMade: z.number().int().min(0).max(500).default(0),
  qualifiedIntros: z.number().int().min(0).max(500).default(0),
  convertedDeals: z.number().int().min(0).max(500).default(0),
  commissionOrTermNote: z.string().trim().max(400).optional().default(""),
  linkedDraftId: z.string().trim().max(128).optional().default(""),
  nextStep: z.string().trim().max(400).optional().default(""),
  due: isoDate.optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  createTask: z.boolean().optional().default(false),
});

const deleteReferralPartnerSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

// ============================================================================
// Pure Utilities & Safe Coercions
// ============================================================================

function parseStrict<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `${path}${issue?.message || "Invalid proof request payload."}`,
      400,
    );
  }
  return parsed.data;
}

function str(v: unknown, maxLen = 2000): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function pctOrNull(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return round1((part / whole) * 100);
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function isoDateOnly(iso: string): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function extractDomainFromUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function defaultConsentScope(assetType: ProofAssetType): ConsentScope {
  return {
    allowName: assetType !== "linkedin_post" && assetType !== "founder_post",
    allowMetrics: true,
    allowQuote: assetType === "testimonial_draft" || assetType === "case_study",
    allowExternalPublish: true,
    channels:
      assetType === "linkedin_post" || assetType === "founder_post"
        ? ["linkedin", "founder_channels"]
        : assetType === "referral_draft"
          ? ["direct_outreach"]
          : ["website", "sales_deck", "buyer_room", "linkedin"],
  };
}

function readConsentScope(raw: unknown, assetType: ProofAssetType): ConsentScope {
  const fallback = defaultConsentScope(assetType);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const parsed = consentScopeSchema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

function readAssetType(raw: unknown): ProofAssetType {
  if (
    typeof raw === "string" &&
    (PROOF_ASSET_TYPES as readonly string[]).includes(raw)
  ) {
    return raw as ProofAssetType;
  }
  return "case_study";
}

function readSlides(raw: unknown): ProofSlide[] {
  if (!Array.isArray(raw)) return [];
  const out: ProofSlide[] = [];
  for (const row of raw) {
    const parsed = proofSlideSchema.safeParse(row);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function readMetrics(raw: unknown): ProofMetricRow[] {
  if (!Array.isArray(raw)) return [];
  const out: ProofMetricRow[] = [];
  for (const row of raw) {
    const parsed = proofMetricRowSchema.safeParse(row);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function readEvidence(raw: unknown): ProofEvidenceItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ProofEvidenceItem[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const o = row as Record<string, unknown>;
    const id = str(o.id, 64);
    const label = str(o.label, 240);
    if (!id || !label) continue;
    const sk = str(o.sourceKind, 32);
    const sourceKind = (
      [
        "audit",
        "growth_audit",
        "baseline",
        "campaign",
        "experiment",
        "meeting",
        "deal",
        "proposal",
        "feedback",
        "report",
      ] as const
    ).includes(sk as ProofEvidenceItem["sourceKind"])
      ? (sk as ProofEvidenceItem["sourceKind"])
      : "campaign";
    out.push({
      id,
      sourceKind,
      sourceId: str(o.sourceId, 128),
      date: str(o.date, 32),
      label,
      detail: str(o.detail, 600),
      verified: o.verified !== false,
    });
  }
  return out;
}

function readConsentHistory(raw: unknown): ConsentHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ConsentHistoryEntry[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const o = row as Record<string, unknown>;
    const event = str(o.event, 48);
    const at = str(o.at, 64);
    const by = str(o.by, 120);
    if (!event || !at) continue;
    out.push({
      event: event as ConsentHistoryEntry["event"],
      at,
      by: by || "unknown",
      version: typeof o.version === "number" ? o.version : 1,
      contentHash: str(o.contentHash, 128),
      detail: str(o.detail, 400),
    });
  }
  return out.slice(-50);
}

/**
 * Deterministic SHA-256 content version hash for a proof asset.
 * Any change to title, assetType, text, quote, anonymization, slides, url, or metrics
 * produces a new hash and immediately invalidates prior approvals/consents.
 */
export function computeAssetContentHash(input: {
  title: string;
  assetType: ProofAssetType;
  text: string;
  quote: string;
  url: string;
  anonymizeClient: boolean;
  slides: ProofSlide[];
  metrics: ProofMetricRow[];
}): string {
  return digest(
    JSON.stringify({
      title: input.title.trim(),
      assetType: input.assetType,
      text: input.text.trim(),
      quote: input.quote.trim(),
      url: input.url.trim(),
      anonymizeClient: Boolean(input.anonymizeClient),
      slides: input.slides,
      metrics: input.metrics,
    }),
  );
}

function assetContentHashFromItem(item: Item): string {
  const assetType = readAssetType(item.data.assetType);
  return computeAssetContentHash({
    title: item.title,
    assetType,
    text: str(item.data.text, 30_000),
    quote: str(item.data.quote, 1600),
    url: str(item.data.url, 500),
    anonymizeClient: bool(item.data.anonymizeClient, false),
    slides: readSlides(item.data.slides),
    metrics: readMetrics(item.data.metrics),
  });
}

function buildConsentApprovalCopy(asset: {
  title: string;
  assetType: ProofAssetType;
  version: number;
  contentHash: string;
  anonymizeClient: boolean;
  text: string;
  quote: string;
  scope: ConsentScope;
}): string {
  const scopeLines = [
    `Asset type: ${PROOF_ASSET_LABELS[asset.assetType]} (v${asset.version})`,
    `Version hash: ${asset.contentHash.slice(0, 16)}`,
    `Client naming: ${asset.anonymizeClient || !asset.scope.allowName ? "Anonymized (no company name)" : "Named client attribution"}`,
    `Metrics sharing: ${asset.scope.allowMetrics ? "Permitted" : "Excluded"}`,
    `Quote attribution: ${asset.scope.allowQuote ? "Permitted" : "Excluded"}`,
    `Channels: ${asset.scope.channels.join(", ") || "Approved channels only"}`,
  ];
  const quoteBlock = asset.quote ? `\n\nProposed Quote:\n"${asset.quote}"` : "";
  const header = `${scopeLines.join(" | ")}\n\n---\n\n`;
  const remaining = Math.max(200, 4000 - header.length - quoteBlock.length);
  return `${header}${asset.text.slice(0, remaining)}${quoteBlock}`.slice(0, 4000);
}

// ============================================================================
// Website Audit Safe Reader (Non-Sensitive Public Score Only)
// ============================================================================

type SafeWebsiteAudit = {
  id: string;
  createdAt: string;
  domain: string;
  overallScore: number;
  grade: string;
  industry: string;
};

function findSafeWebsiteAuditsForCampaign(
  campaign: Campaign,
): SafeWebsiteAudit[] {
  const domain = extractDomainFromUrl(campaign.website);
  if (!domain) return [];
  try {
    const rows = db()
      .prepare(
        "SELECT id, created, domain, body FROM reports WHERE lower(domain) = ? ORDER BY created DESC LIMIT 10",
      )
      .all(domain) as Record<string, unknown>[];
    const out: SafeWebsiteAudit[] = [];
    for (const row of rows) {
      let body: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(String(row.body || "{}"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        continue;
      }
      const scoring =
        body.scoring && typeof body.scoring === "object"
          ? (body.scoring as Record<string, unknown>)
          : null;
      const overallScore = scoring ? num(scoring.overallScore) : null;
      if (overallScore === null) continue;
      const grade = scoring ? str(scoring.grade, 16) : "";
      const profile =
        scoring?.companyProfile && typeof scoring.companyProfile === "object"
          ? (scoring.companyProfile as Record<string, unknown>)
          : null;
      out.push({
        id: str(row.id, 128),
        createdAt: str(row.created, 64),
        domain: str(row.domain, 160),
        overallScore: Math.round(overallScore),
        grade,
        industry: profile ? str(profile.industry, 120) : "",
      });
    }
    return out;
  } catch {
    return [];
  }
}

// ============================================================================
// Live Consent Verification Engine (Anti-Bypass + Exact Version Binding)
// ============================================================================

function verifyClientPortalAuditRow(
  clientId: string,
  portalActor: string,
  requestedAt: string,
): boolean {
  if (!portalActor.startsWith("client:")) return false;
  try {
    const row = db()
      .prepare(
        `SELECT 1 FROM gtm_delivery_audit
         WHERE client_id = ?
           AND actor_type = 'client'
           AND actor = ?
           AND action = 'approval.approved'
           AND created_at >= ?
         LIMIT 1`,
      )
      .get(clientId, portalActor, requestedAt || "") as
      | Record<string, unknown>
      | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
}

export function evaluateLiveConsent(
  clientId: string,
  asset: Item,
  allClientItems: Item[],
  campaign?: Campaign | null,
): LiveConsentEvaluation {
  const assetType = readAssetType(asset.data.assetType);
  const liveContentHash = assetContentHashFromItem(asset);
  const storedContentHash = str(asset.data.contentHash, 128);
  const effectiveHash = storedContentHash || liveContentHash;
  const scope = readConsentScope(asset.data.consentScope, assetType);
  const consentApprovalId = str(asset.data.consentApprovalId, 128);
  const revokedAt = str(asset.data.consentRevokedAt, 64);

  const emptyResult = (
    status: LiveConsentEvaluation["status"],
    reason: string,
    method: LiveConsentEvaluation["method"] = "",
  ): LiveConsentEvaluation => ({
    valid: false,
    status,
    method,
    reason,
    approvalId: consentApprovalId,
    grantedAt: "",
    grantedBy: "",
    versionHashMatches: false,
    auditVerified: false,
    scope,
    provenance: null,
  });

  // 1. Revocation always wins immediately (fail-closed)
  if (revokedAt || asset.data.consentStatus === "revoked") {
    return emptyResult(
      "revoked",
      str(asset.data.consentRevokedReason, 400) ||
        "Client consent was revoked. Request fresh client approval before publishing or exporting.",
    );
  }

  // 2. Revision invalidation check: recomputed hash must match stored hash
  if (storedContentHash && storedContentHash !== liveContentHash) {
    return emptyResult(
      "invalidated_by_revision",
      "Asset content changed since its last saved version hash; fresh staff review and client consent are required.",
    );
  }

  if (asset.data.consentStatus === "invalidated_by_revision") {
    return emptyResult(
      "invalidated_by_revision",
      str(asset.data.consentInvalidatedReason, 400) ||
        "Asset was edited after consent was requested or granted; fresh client consent is required.",
    );
  }

  // 3. Explicit admin-attested externally documented consent
  const method = str(asset.data.consentMethod, 40);
  const rawProv =
    asset.data.consentProvenance &&
    typeof asset.data.consentProvenance === "object" &&
    !Array.isArray(asset.data.consentProvenance)
      ? (asset.data.consentProvenance as Record<string, unknown>)
      : null;

  if (method === "admin_attested_external" && rawProv) {
    const versionHash = str(asset.data.consentVersionHash, 128);
    if (!versionHash || versionHash !== liveContentHash) {
      return emptyResult(
        "invalidated_by_revision",
        "Asset content changed after externally attested consent was recorded; fresh consent is required.",
        "admin_attested_external",
      );
    }
    const adminAttested = rawProv.adminAttested === true;
    const consenterName = str(rawProv.consenterName, 120);
    const evidenceRef = str(rawProv.evidenceRef, 600);
    const attestedBy = str(rawProv.attestedBy, 120);
    const attestedAt = str(rawProv.attestedAt, 64);
    if (!adminAttested || !consenterName || !evidenceRef || !attestedBy) {
      return emptyResult(
        "none",
        "External consent provenance is incomplete.",
        "admin_attested_external",
      );
    }
    const extScope = readConsentScope(rawProv.scope ?? scope, assetType);
    const provenance: ConsentProvenance = {
      method: "admin_attested_external",
      adminAttested: true,
      attestedBy,
      attestedAt,
      consenterName,
      consenterTitle: str(rawProv.consenterTitle, 120),
      consenterEmail: str(rawProv.consenterEmail, 200),
      evidenceType: (
        EXTERNAL_CONSENT_EVIDENCE_TYPES as readonly string[]
      ).includes(str(rawProv.evidenceType, 40))
        ? (str(rawProv.evidenceType, 40) as ExternalConsentEvidenceType)
        : "signed_email",
      evidenceRef,
      consentDate: str(rawProv.consentDate, 32),
      scope: extScope,
      note: str(rawProv.note, 1200),
    };
    return {
      valid: true,
      status: "granted",
      method: "admin_attested_external",
      reason: `Externally documented consent by ${consenterName} attested by ${attestedBy}.`,
      approvalId: "",
      grantedAt: attestedAt || provenance.consentDate,
      grantedBy: `${consenterName} (attested by ${attestedBy})`,
      versionHashMatches: true,
      auditVerified: true,
      scope: extScope,
      provenance,
    };
  }

  // 4. Portal-backed client approval verification
  if (consentApprovalId) {
    const approval = allClientItems.find(
      (i) => i.kind === "approval" && i.id === consentApprovalId,
    );
    if (!approval || !isClientFacingApproval(approval)) {
      return emptyResult(
        "none",
        "Linked client portal approval request could not be found.",
        "portal_client",
      );
    }
    if (str(approval.data.proofAssetId, 128) !== asset.id) {
      return emptyResult(
        "none",
        "Linked approval does not belong to this proof asset.",
        "portal_client",
      );
    }
    if (str(approval.data.consentRevokedAt, 64)) {
      return emptyResult(
        "revoked",
        "Client consent approval was revoked.",
        "portal_client",
      );
    }
    const approvedHash = str(approval.data.proofContentHash, 128);
    if (!approvedHash || approvedHash !== liveContentHash || approvedHash !== effectiveHash) {
      return emptyResult(
        "invalidated_by_revision",
        "Asset content changed after the portal consent request was issued. Issue a fresh consent request for the current version.",
        "portal_client",
      );
    }

    const approvalScope = readConsentScope(
      approval.data.consentScope ?? scope,
      assetType,
    );

    if (approval.status === "pending") {
      return {
        ...emptyResult(
          "pending_client",
          "Awaiting actual client decision in the client portal.",
          "portal_client",
        ),
        scope: approvalScope,
      };
    }

    if (approval.status === "rejected") {
      const clientReason = str(approval.data.reason, 600);
      return {
        ...emptyResult(
          "rejected",
          clientReason
            ? `Client rejected consent: ${clientReason}`
            : "Client rejected the consent request in the portal.",
          "portal_client",
        ),
        scope: approvalScope,
      };
    }

    if (approval.status === "approved") {
      const decidedBy = str(approval.data.decidedBy, 160);
      const decidedAt = str(approval.data.decidedAt, 64);
      const requestedAt =
        str(approval.data.requestedAt, 64) || approval.createdAt;

      // CRITICAL: Block internal staff bypass via delivery.resolve_approval!
      if (!decidedBy.startsWith("client:") || !decidedAt) {
        return {
          ...emptyResult(
            "staff_bypass_blocked",
            `Approval was decided by internal staff (${decidedBy || "staff"}), not by the client in the portal. Client consent requires an actual client portal decision or explicit admin-attested external documentation.`,
            "portal_client",
          ),
          scope: approvalScope,
        };
      }

      // Verify tamper-resistant portal audit log entry with actor_type = 'client'
      const auditVerified = verifyClientPortalAuditRow(
        clientId,
        decidedBy,
        requestedAt,
      );
      if (!auditVerified) {
        return {
          ...emptyResult(
            "staff_bypass_blocked",
            "Client portal audit provenance could not be verified for this approval. Consent must come from an authenticated client portal session or admin-attested external record.",
            "portal_client",
          ),
          scope: approvalScope,
        };
      }

      // Verify approval snapshot freshness if campaign is available
      const resolvedCampaign = campaign ?? readCampaign(clientId);
      if (resolvedCampaign) {
        const freshness = evaluateApprovalFreshness(
          resolvedCampaign,
          allClientItems,
          approval,
        );
        if (freshness.stale) {
          return {
            ...emptyResult(
              "invalidated_by_revision",
              `Portal consent snapshot is stale: ${freshness.reason}`,
              "portal_client",
            ),
            scope: approvalScope,
          };
        }
      }

      const clientReason = str(approval.data.reason, 1200);
      const provenance: ConsentProvenance = {
        method: "portal_client",
        approvalId: approval.id,
        portalActor: decidedBy,
        decidedAt,
        clientReason,
        auditVerified: true,
        scope: approvalScope,
      };
      return {
        valid: true,
        status: "granted",
        method: "portal_client",
        reason: `Approved by ${decidedBy} via client portal on ${isoDateOnly(decidedAt)}.`,
        approvalId: approval.id,
        grantedAt: decidedAt,
        grantedBy: decidedBy,
        versionHashMatches: true,
        auditVerified: true,
        scope: approvalScope,
        provenance,
      };
    }
  }

  return emptyResult(
    "none",
    "No client consent recorded yet. Complete staff review, then send a client portal consent request (or record admin-attested external consent).",
  );
}

/**
 * Pure server helper exported for cross-module live verification (e.g., Rooms).
 * Fail-closed: returns true ONLY when published AND validly consented for the exact current version.
 */
export function isCaseStudyLiveConsented(
  clientId: string,
  item: Item,
  allClientItems?: Item[],
): boolean {
  if (item.kind !== "case_study") return false;
  if (item.status !== "published") return false;
  if (item.data.consent !== true) return false;
  if (str(item.data.consentRevokedAt, 64)) return false;
  const list = allClientItems ?? items(clientId);
  const evaluation = evaluateLiveConsent(clientId, item, list);
  return evaluation.valid && evaluation.scope.allowExternalPublish;
}

function assertConsentScopeAllowsAsset(
  asset: {
    anonymizeClient: boolean;
    quote: string;
    assetType: ProofAssetType;
  },
  scope: ConsentScope,
): void {
  if (!scope.allowExternalPublish) {
    throw new Problem(
      "Client consent scope does not authorize external publishing or export for this asset.",
      403,
    );
  }
  if (!asset.anonymizeClient && !scope.allowName) {
    throw new Problem(
      "Client consent scope restricts company naming. Enable anonymization and obtain consent for the anonymized version before publishing.",
      403,
    );
  }
  if ((asset.quote.trim().length > 0 || asset.assetType === "testimonial_draft") && !scope.allowQuote) {
    throw new Problem(
      "Client consent scope does not authorize quote/testimonial attribution. Update consent scope or remove the quote.",
      403,
    );
  }
}

// ============================================================================
// Evidence, Timeline & Actuals Aggregator (Role-Filtered, Zero Fabrication)
// ============================================================================

function computeEngagementEvidence(
  campaign: Campaign,
  role: "admin" | "manager",
): {
  actuals: EngagementActuals;
  baseline: BaselineRecord;
  suggestedBaseline: Omit<BaselineRecord, "id" | "capturedBy">;
  deltas: ProofMetricRow[];
  timeline: TimelineEvent[];
  evidencePool: ProofEvidenceItem[];
  safeItems: Item[];
} {
  const clientId = campaign.id;
  // Always role-filter before reading any auxiliary items
  const safeItems = filterItemsForRole(items(clientId), role);
  const websiteAudits = findSafeWebsiteAuditsForCampaign(campaign);

  const growthAudits = safeItems.filter((i) => i.kind === "growth_audit");
  const approvedGrowthAudits = growthAudits.filter(
    (i) => i.status === "approved",
  );
  const experiments = safeItems.filter((i) => i.kind === "experiment");
  const messages = safeItems.filter((i) => i.kind === "message");
  const meetings = safeItems.filter((i) => i.kind === "meeting");
  const deals = safeItems.filter((i) => i.kind === "deal");
  const proposals = safeItems.filter((i) => i.kind === "proposal");
  const reports = safeItems.filter(
    (i) => i.kind === "report" && i.status === "published",
  );
  const clientApprovals = safeItems.filter((i) => isClientFacingApproval(i));
  const tasks = safeItems.filter((i) => i.kind === "task");
  const baselineItem = safeItems.find((i) => i.kind === "proof_baseline");

  const activeTargets = campaign.targets.filter((t) => t.review !== "Excluded");
  const approvedTargets = activeTargets.filter(
    (t) => t.review === "Approved" || t.review === "Contacted",
  );
  const qualifiedTargets = activeTargets.filter(qualified);
  const introducedTargets = activeTargets.filter((t) => Boolean(t.introduced));

  const messagesSent = messages.filter((m) => m.status === "sent").length;
  const repliesReceived = messages.filter((m) => m.status === "received").length;
  const replyRatePct = pctOrNull(repliesReceived, messagesSent);

  const experimentsCompleted = experiments.filter(
    (e) => e.status === "completed",
  ).length;

  const meetingsScheduled = meetings.filter(
    (m) => m.status !== "cancelled",
  ).length;
  const meetingsHeld = meetings.filter((m) => m.status === "held");

  const proposalsApproved = proposals.filter(
    (p) => p.status === "approved" || p.status === "accepted",
  );

  const dealsWon = deals.filter((d) => d.status === "won");
  const dealsLost = deals.filter((d) => d.status === "lost");
  const dealsOpen = deals.filter(
    (d) => d.status !== "won" && d.status !== "lost",
  );
  const winRatePct = pctOrNull(
    dealsWon.length,
    dealsWon.length + dealsLost.length,
  );

  let openPipelineInr = 0;
  let wonValueInr = 0;
  let sourcedDealsWon = 0;
  let influencedDealsWon = 0;
  const cycleDaysList: number[] = [];

  for (const deal of deals) {
    const val = Math.max(0, Math.round(num(deal.data.value) ?? 0));
    if (deal.status === "won") {
      wonValueInr += val;
      const attr = str(deal.data.attribution, 32).toLowerCase();
      if (attr === "sourced") sourcedDealsWon += 1;
      else if (attr === "influenced") influencedDealsWon += 1;
      const startMs = Date.parse(deal.createdAt);
      const endMs = Date.parse(str(deal.data.wonAt, 64) || deal.updatedAt);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        cycleDaysList.push(
          Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000))),
        );
      }
    } else if (deal.status !== "lost") {
      openPipelineInr += val;
    }
  }

  const avgCycleDays =
    cycleDaysList.length > 0
      ? Math.round(
          cycleDaysList.reduce((sum, d) => sum + d, 0) / cycleDaysList.length,
        )
      : null;

  // Collect verified client feedback entries (published reports, client approvals, done tasks)
  const clientFeedbackEvents: Array<{
    id: string;
    date: string;
    sourceKind: "feedback" | "report";
    sourceId: string;
    label: string;
    detail: string;
  }> = [];

  for (const rep of reports) {
    const fb = extractFeedback(rep.data).filter((e) => e.role === "client");
    for (let idx = 0; idx < fb.length; idx++) {
      const entry = fb[idx];
      clientFeedbackEvents.push({
        id: `fb-rep-${rep.id.slice(0, 8)}-${idx + 1}`,
        date: isoDateOnly(entry.at),
        sourceKind: "feedback",
        sourceId: rep.id,
        label: `Client feedback on report "${rep.title}"`,
        detail: `${entry.by}: "${entry.text.slice(0, 280)}"`,
      });
    }
  }

  for (const appr of clientApprovals) {
    const decidedBy = str(appr.data.decidedBy, 120);
    const reason = str(appr.data.reason, 400);
    if (appr.status === "approved" && decidedBy.startsWith("client:") && reason) {
      clientFeedbackEvents.push({
        id: `fb-app-${appr.id.slice(0, 8)}`,
        date: isoDateOnly(str(appr.data.decidedAt, 64) || appr.updatedAt),
        sourceKind: "feedback",
        sourceId: appr.id,
        label: `Client sign-off note on "${appr.title}"`,
        detail: `${decidedBy.replace(/^client:/, "")}: "${reason.slice(0, 280)}"`,
      });
    }
    const fb = extractFeedback(appr.data).filter((e) => e.role === "client");
    for (let idx = 0; idx < fb.length; idx++) {
      const entry = fb[idx];
      clientFeedbackEvents.push({
        id: `fb-app-c-${appr.id.slice(0, 8)}-${idx + 1}`,
        date: isoDateOnly(entry.at),
        sourceKind: "feedback",
        sourceId: appr.id,
        label: `Client comment on "${appr.title}"`,
        detail: `${entry.by}: "${entry.text.slice(0, 280)}"`,
      });
    }
  }

  for (const task of tasks) {
    if (task.status === "done" && task.data.owner === "client") {
      const outcome = str(task.data.outcome, 400);
      if (outcome) {
        clientFeedbackEvents.push({
          id: `fb-task-${task.id.slice(0, 8)}`,
          date: isoDateOnly(str(task.data.clientUpdatedAt, 64) || task.updatedAt),
          sourceKind: "feedback",
          sourceId: task.id,
          label: `Client outcome on "${task.title}"`,
          detail: outcome.slice(0, 280),
        });
      }
    }
  }

  const latestAudit = websiteAudits[0] ?? null;
  const earliestAudit =
    websiteAudits.length > 0 ? websiteAudits[websiteAudits.length - 1] : null;

  const actuals: EngagementActuals = {
    targetsTotal: campaign.targets.length,
    targetsActive: activeTargets.length,
    targetsApproved: approvedTargets.length,
    targetsQualified: qualifiedTargets.length,
    targetsIntroduced: introducedTargets.length,
    messagesSent,
    repliesReceived,
    replyRatePct,
    experimentsTotal: experiments.length,
    experimentsCompleted,
    meetingsScheduled,
    meetingsHeld: meetingsHeld.length,
    proposalsApproved: proposalsApproved.length,
    dealsTotal: deals.length,
    dealsOpen: dealsOpen.length,
    dealsWon: dealsWon.length,
    dealsLost: dealsLost.length,
    winRatePct,
    openPipelineInr,
    wonValueInr,
    sourcedDealsWon,
    influencedDealsWon,
    avgCycleDays,
    publishedReports: reports.length,
    clientFeedbackCount: clientFeedbackEvents.length,
    clientApprovalsApproved: clientApprovals.filter(
      (a) => a.status === "approved",
    ).length,
    latestAuditScore: latestAudit ? latestAudit.overallScore : null,
    latestAuditGrade: latestAudit ? latestAudit.grade : "",
    latestAuditDate: latestAudit ? isoDateOnly(latestAudit.createdAt) : "",
    approvedGrowthAudits: approvedGrowthAudits.length,
  };

  // Build hard evidence pool & chronological timeline
  const evidencePool: ProofEvidenceItem[] = [];
  const timeline: TimelineEvent[] = [];
  let evSeq = 1;
  const pushEvidence = (
    e: Omit<ProofEvidenceItem, "id">,
    timelineCategory?: TimelineEvent["category"],
  ): string => {
    const id = `EV-${evSeq++}`;
    evidencePool.push({ id, ...e });
    if (timelineCategory && e.date) {
      timeline.push({
        id: `tl-${id}`,
        date: e.date,
        category: timelineCategory,
        title: e.label,
        detail: e.detail,
        sourceKind: e.sourceKind,
        sourceId: e.sourceId,
        verified: e.verified,
      });
    }
    return id;
  };

  // 1. Website audits
  for (const wa of websiteAudits.slice(0, 4)) {
    pushEvidence(
      {
        sourceKind: "audit",
        sourceId: wa.id,
        date: isoDateOnly(wa.createdAt),
        label: `GTM website audit (${wa.domain}): ${wa.overallScore}/100${wa.grade ? ` (${wa.grade})` : ""}`,
        detail: `Recorded audit score ${wa.overallScore}/100 on ${isoDateOnly(wa.createdAt)}.`,
        verified: true,
      },
      "audit",
    );
  }

  // 2. Approved growth audits only (never expose draft audits in client-facing evidence)
  for (const ga of approvedGrowthAudits.slice(0, 6)) {
    const gaEvidence = Array.isArray(ga.data.evidence)
      ? ga.data.evidence
          .filter((x): x is string => typeof x === "string")
          .slice(0, 3)
          .join("; ")
      : "";
    pushEvidence(
      {
        sourceKind: "growth_audit",
        sourceId: ga.id,
        date: isoDateOnly(ga.updatedAt),
        label: `Approved growth audit: ${ga.title}`,
        detail: gaEvidence || str(ga.data.text, 240) || "Approved growth audit completed.",
        verified: true,
      },
      "audit",
    );
  }

  // 3. Baseline snapshot if captured
  const baseline: BaselineRecord = baselineItem
    ? {
        id: baselineItem.id,
        capturedAt:
          str(baselineItem.data.capturedAt, 32) ||
          isoDateOnly(baselineItem.createdAt),
        capturedBy: str(baselineItem.data.capturedBy, 120),
        sourceSummary: str(baselineItem.data.sourceSummary, 400),
        auditScore: num(baselineItem.data.auditScore),
        auditGrade: str(baselineItem.data.auditGrade, 16),
        auditDate: str(baselineItem.data.auditDate, 32),
        monthlyQualifiedLeads: num(baselineItem.data.monthlyQualifiedLeads),
        monthlyMeetings: num(baselineItem.data.monthlyMeetings),
        replyRatePct: num(baselineItem.data.replyRatePct),
        winRatePct: num(baselineItem.data.winRatePct),
        avgSalesCycleDays: num(baselineItem.data.avgSalesCycleDays),
        activePipelineInr: num(baselineItem.data.activePipelineInr),
        notes: str(baselineItem.data.notes, 2400),
        evidenceRefs: readEvidence(baselineItem.data.evidenceRefs),
      }
    : {
        id: null,
        capturedAt: "",
        capturedBy: "",
        sourceSummary: "",
        auditScore: null,
        auditGrade: "",
        auditDate: "",
        monthlyQualifiedLeads: null,
        monthlyMeetings: null,
        replyRatePct: null,
        winRatePct: null,
        avgSalesCycleDays: null,
        activePipelineInr: null,
        notes: "",
        evidenceRefs: [],
      };

  const suggestedBaseline: Omit<BaselineRecord, "id" | "capturedBy"> = {
    capturedAt:
      (earliestAudit ? isoDateOnly(earliestAudit.createdAt) : "") ||
      (campaign.intake?.submittedAt
        ? isoDateOnly(campaign.intake.submittedAt)
        : "") ||
      todayIso(),
    sourceSummary: earliestAudit
      ? `Initial website audit (${earliestAudit.domain}: ${earliestAudit.overallScore}/100) and engagement intake`
      : campaign.intake?.submittedAt
        ? "Client onboarding intake record"
        : "Engagement kickoff baseline (record starting metrics manually; leave unknowns blank)",
    auditScore: earliestAudit ? earliestAudit.overallScore : null,
    auditGrade: earliestAudit ? earliestAudit.grade : "",
    auditDate: earliestAudit ? isoDateOnly(earliestAudit.createdAt) : "",
    monthlyQualifiedLeads: null,
    monthlyMeetings: null,
    replyRatePct: null,
    winRatePct: null,
    avgSalesCycleDays: null,
    activePipelineInr: null,
    notes: "",
    evidenceRefs: [],
  };

  if (baseline.id) {
    const parts: string[] = [];
    if (baseline.auditScore !== null)
      parts.push(`Audit ${baseline.auditScore}/100`);
    if (baseline.monthlyQualifiedLeads !== null)
      parts.push(`${baseline.monthlyQualifiedLeads} qualified/mo`);
    if (baseline.monthlyMeetings !== null)
      parts.push(`${baseline.monthlyMeetings} meetings/mo`);
    if (baseline.replyRatePct !== null)
      parts.push(`${baseline.replyRatePct}% reply rate`);
    if (baseline.winRatePct !== null)
      parts.push(`${baseline.winRatePct}% win rate`);
    pushEvidence(
      {
        sourceKind: "baseline",
        sourceId: baseline.id,
        date: baseline.capturedAt,
        label: `Baseline snapshot captured (${baseline.capturedAt})`,
        detail:
          parts.length > 0
            ? `${parts.join(", ")} — ${baseline.sourceSummary}`
            : baseline.sourceSummary || "Baseline captured with unrecorded metrics abstained.",
        verified: true,
      },
      "baseline",
    );
  }

  // 4. Campaign traction & introductions
  if (activeTargets.length > 0) {
    const latestIntroDate =
      introducedTargets
        .map((t) => t.introduced)
        .filter(Boolean)
        .sort()
        .at(-1) || todayIso();
    pushEvidence(
      {
        sourceKind: "campaign",
        sourceId: campaign.id,
        date: latestIntroDate,
        label: `Campaign account traction: ${qualifiedTargets.length} qualified, ${introducedTargets.length} introduced (of ${activeTargets.length} active targets)`,
        detail: `${approvedTargets.length} approved targets, ${qualifiedTargets.length} verified qualified buyers with permission, ${introducedTargets.length} completed introductions.`,
        verified: true,
      },
      "campaign",
    );
  }

  for (const target of introducedTargets.slice(0, 8)) {
    timeline.push({
      id: `tl-intro-${target.id}`,
      date: target.introduced,
      category: "campaign",
      title: `Buyer introduction completed (${target.company})`,
      detail: `Confirmed active project & buyer permission for ${target.company}.`,
      sourceKind: "campaign_target",
      sourceId: target.id,
      verified: true,
    });
  }

  // 5. Outreach & experiments
  if (messagesSent > 0) {
    const latestMsg = messages[0];
    pushEvidence(
      {
        sourceKind: "campaign",
        sourceId: latestMsg?.id || campaign.id,
        date: isoDateOnly(latestMsg?.updatedAt || todayIso()),
        label: `Outreach activity: ${messagesSent} messages sent, ${repliesReceived} replies (${replyRatePct !== null ? `${replyRatePct}%` : "N/A"})`,
        detail: `Measured from persisted outreach messages in this engagement.`,
        verified: true,
      },
      "campaign",
    );
  }

  for (const exp of experiments.slice(0, 6)) {
    const winner = str(exp.data.winner, 64);
    const metric = str(exp.data.metric, 64) || "reply rate";
    pushEvidence(
      {
        sourceKind: "experiment",
        sourceId: exp.id,
        date: isoDateOnly(exp.updatedAt),
        label: `Experiment "${exp.title}" (${exp.status})`,
        detail: winner
          ? `Completed on metric "${metric}" with winning variant "${winner}".`
          : `Tracking metric "${metric}" (${exp.status}).`,
        verified: true,
      },
      "experiment",
    );
  }

  // 6. Meetings held
  for (const mtg of meetingsHeld.slice(0, 8)) {
    pushEvidence(
      {
        sourceKind: "meeting",
        sourceId: mtg.id,
        date: isoDateOnly(str(mtg.data.startAt, 64) || mtg.due || mtg.updatedAt),
        label: `Buyer meeting held: ${mtg.title}`,
        detail:
          str(mtg.data.agenda, 200) || "Completed qualified buyer meeting.",
        verified: true,
      },
      "meeting",
    );
  }

  // 7. Proposals approved
  for (const prop of proposalsApproved.slice(0, 6)) {
    pushEvidence(
      {
        sourceKind: "proposal",
        sourceId: prop.id,
        date: isoDateOnly(str(prop.data.approvedAt, 64) || prop.updatedAt),
        label: `Proposal ${prop.status}: ${prop.title}`,
        detail: `Commercial proposal reached ${prop.status} status.`,
        verified: true,
      },
      "proposal",
    );
  }

  // 8. Deals won & pipeline
  for (const deal of dealsWon.slice(0, 8)) {
    const val = Math.max(0, Math.round(num(deal.data.value) ?? 0));
    const attr = str(deal.data.attribution, 32) || "attributed";
    pushEvidence(
      {
        sourceKind: "deal",
        sourceId: deal.id,
        date: isoDateOnly(str(deal.data.wonAt, 64) || deal.updatedAt),
        label: `Deal won (${attr}): ${deal.title}${val > 0 ? ` — ${formatInr(val)}` : ""}`,
        detail:
          str(deal.data.winNote, 240) ||
          `Closed-won ${attr} deal recorded in pipeline.`,
        verified: true,
      },
      "deal",
    );
  }

  if (dealsOpen.length > 0 && openPipelineInr > 0) {
    pushEvidence({
      sourceKind: "deal",
      sourceId: dealsOpen[0].id,
      date: isoDateOnly(dealsOpen[0].updatedAt),
      label: `Active qualified pipeline: ${dealsOpen.length} open deal${dealsOpen.length === 1 ? "" : "s"} (${formatInr(openPipelineInr)})`,
      detail: `Sum of currently open non-closed deals in this engagement.`,
      verified: true,
    });
  }

  // 9. Published reports & client feedback
  for (const rep of reports.slice(0, 4)) {
    pushEvidence(
      {
        sourceKind: "report",
        sourceId: rep.id,
        date: isoDateOnly(str(rep.data.publishedAt, 64) || rep.updatedAt),
        label: `Published client report: ${rep.title}`,
        detail: `Client-visible progress report published.`,
        verified: true,
      },
      "feedback",
    );
  }

  for (const fb of clientFeedbackEvents.slice(0, 8)) {
    pushEvidence(
      {
        sourceKind: fb.sourceKind,
        sourceId: fb.sourceId,
        date: fb.date,
        label: fb.label,
        detail: fb.detail,
        verified: true,
      },
      "feedback",
    );
  }

  // Sort timeline chronologically (oldest -> newest)
  timeline.sort((a, b) => a.date.localeCompare(b.date));

  // Build explicit Baseline-vs-Actual delta rows (NEVER fabricate baseline!)
  const deltas: ProofMetricRow[] = [];

  if (baseline.auditScore !== null || actuals.latestAuditScore !== null) {
    const bVal = baseline.auditScore;
    const aVal = actuals.latestAuditScore;
    deltas.push({
      label: "GTM audit score",
      baseline: bVal !== null ? `${bVal}/100${baseline.auditGrade ? ` (${baseline.auditGrade})` : ""}` : "Not recorded",
      actual: aVal !== null ? `${aVal}/100${actuals.latestAuditGrade ? ` (${actuals.latestAuditGrade})` : ""}` : "Not recorded",
      delta:
        bVal !== null && aVal !== null
          ? `${aVal - bVal >= 0 ? "+" : ""}${aVal - bVal} pts`
          : "— (requires baseline & actual)",
      source: "Website audit / baseline",
    });
  }

  deltas.push({
    label: "Qualified accounts / introductions",
    baseline:
      baseline.monthlyQualifiedLeads !== null
        ? `${baseline.monthlyQualifiedLeads}/mo`
        : "Not recorded",
    actual: `${actuals.targetsQualified} qualified / ${actuals.targetsIntroduced} introduced`,
    delta:
      baseline.monthlyQualifiedLeads !== null
        ? `${actuals.targetsQualified - baseline.monthlyQualifiedLeads >= 0 ? "+" : ""}${actuals.targetsQualified - baseline.monthlyQualifiedLeads} vs baseline/mo`
        : "— (baseline not recorded)",
    source: "Campaign targets",
  });

  deltas.push({
    label: "Outreach reply rate",
    baseline:
      baseline.replyRatePct !== null
        ? `${baseline.replyRatePct}%`
        : "Not recorded",
    actual:
      actuals.replyRatePct !== null
        ? `${actuals.replyRatePct}% (${actuals.repliesReceived}/${actuals.messagesSent})`
        : "Not available yet (0 sent)",
    delta:
      baseline.replyRatePct !== null && actuals.replyRatePct !== null
        ? `${round1(actuals.replyRatePct - baseline.replyRatePct) >= 0 ? "+" : ""}${round1(actuals.replyRatePct - baseline.replyRatePct)} pp`
        : "— (requires baseline & sent messages)",
    source: "Engage outreach messages",
  });

  deltas.push({
    label: "Buyer meetings held",
    baseline:
      baseline.monthlyMeetings !== null
        ? `${baseline.monthlyMeetings}/mo`
        : "Not recorded",
    actual: `${actuals.meetingsHeld} held (${actuals.meetingsScheduled} scheduled)`,
    delta:
      baseline.monthlyMeetings !== null
        ? `${actuals.meetingsHeld - baseline.monthlyMeetings >= 0 ? "+" : ""}${actuals.meetingsHeld - baseline.monthlyMeetings} vs baseline/mo`
        : "— (baseline not recorded)",
    source: "Sales meetings",
  });

  deltas.push({
    label: "Deals won & buyer pipeline",
    baseline:
      baseline.activePipelineInr !== null
        ? formatInr(baseline.activePipelineInr)
        : "Not recorded",
    actual:
      actuals.dealsWon > 0 || actuals.openPipelineInr > 0
        ? `${actuals.dealsWon} won (${formatInr(actuals.wonValueInr)}) · ${formatInr(actuals.openPipelineInr)} open`
        : "0 deals recorded",
    delta:
      baseline.activePipelineInr !== null
        ? `${actuals.openPipelineInr + actuals.wonValueInr - baseline.activePipelineInr >= 0 ? "+" : ""}${formatInr(actuals.openPipelineInr + actuals.wonValueInr - baseline.activePipelineInr)}`
        : "— (baseline not recorded)",
    source: "Sales deals",
  });

  if (baseline.winRatePct !== null || actuals.winRatePct !== null) {
    deltas.push({
      label: "Closed deal win rate",
      baseline:
        baseline.winRatePct !== null ? `${baseline.winRatePct}%` : "Not recorded",
      actual:
        actuals.winRatePct !== null
          ? `${actuals.winRatePct}% (${actuals.dealsWon}/${actuals.dealsWon + actuals.dealsLost})`
          : "Not available yet (0 closed)",
      delta:
        baseline.winRatePct !== null && actuals.winRatePct !== null
          ? `${round1(actuals.winRatePct - baseline.winRatePct) >= 0 ? "+" : ""}${round1(actuals.winRatePct - baseline.winRatePct)} pp`
          : "— (requires baseline & closed deals)",
      source: "Sales deals",
    });
  }

  if (baseline.avgSalesCycleDays !== null || actuals.avgCycleDays !== null) {
    deltas.push({
      label: "Average deal cycle time",
      baseline:
        baseline.avgSalesCycleDays !== null
          ? `${baseline.avgSalesCycleDays} days`
          : "Not recorded",
      actual:
        actuals.avgCycleDays !== null
          ? `${actuals.avgCycleDays} days`
          : "Not available yet",
      delta:
        baseline.avgSalesCycleDays !== null && actuals.avgCycleDays !== null
          ? `${actuals.avgCycleDays - baseline.avgSalesCycleDays} days`
          : "— (requires baseline & won deal)",
      source: "Sales deal timestamps",
    });
  }

  return {
    actuals,
    baseline,
    suggestedBaseline,
    deltas,
    timeline,
    evidencePool,
    safeItems,
  };
}

// ============================================================================
// Milestone-Triggered Suggestions Engine
// ============================================================================

function computeMilestoneSuggestions(
  actuals: EngagementActuals,
  baseline: BaselineRecord,
  evidencePool: ProofEvidenceItem[],
  safeItems: Item[],
): MilestoneSuggestion[] {
  const dismissedKeys = new Set<string>();
  const stateItem = safeItems.find((i) => i.kind === "proof_milestone_state");
  if (stateItem && Array.isArray(stateItem.data.dismissedKeys)) {
    for (const k of stateItem.data.dismissedKeys) {
      if (typeof k === "string") dismissedKeys.add(k);
    }
  }

  const assets = safeItems.filter((i) => i.kind === "case_study");
  const tasks = safeItems.filter((i) => i.kind === "task");

  const candidates: Array<{
    milestoneKey: string;
    triggered: boolean;
    title: string;
    reason: string;
    suggestedAssetType: ProofAssetType;
    recommendedAnonymized: boolean;
    sourceKinds: ProofEvidenceItem["sourceKind"][];
  }> = [
    {
      milestoneKey: "first_deal_won",
      triggered: actuals.dealsWon >= 1,
      title: "Won deal milestone: draft evidence-linked case study",
      reason: `${actuals.dealsWon} closed-won deal${actuals.dealsWon === 1 ? "" : "s"} (${formatInr(actuals.wonValueInr)}) recorded. Capture a full evidence-linked case study and request client consent while results are fresh.`,
      suggestedAssetType: "case_study",
      recommendedAnonymized: false,
      sourceKinds: ["deal", "meeting", "campaign", "baseline"],
    },
    {
      milestoneKey: "positive_client_feedback",
      triggered:
        actuals.clientFeedbackCount >= 1 || actuals.clientApprovalsApproved >= 2,
      title: "Client validation milestone: draft testimonial & referral ask",
      reason: `${actuals.clientFeedbackCount} client feedback note${actuals.clientFeedbackCount === 1 ? "" : "s"} and ${actuals.clientApprovalsApproved} approved deliverables recorded. Draft a grounded testimonial for client sign-off.`,
      suggestedAssetType: "testimonial_draft",
      recommendedAnonymized: false,
      sourceKinds: ["feedback", "report", "deal", "campaign"],
    },
    {
      milestoneKey: "won_referral_window",
      triggered: actuals.dealsWon >= 1 || actuals.targetsIntroduced >= 2,
      title: "Referral window open: draft warm referral ask",
      reason: `Verified outcomes (${actuals.targetsIntroduced} buyer introductions, ${actuals.dealsWon} won deals) create a timely moment for a client referral ask.`,
      suggestedAssetType: "referral_draft",
      recommendedAnonymized: false,
      sourceKinds: ["deal", "campaign", "feedback"],
    },
    {
      milestoneKey: "experiment_winner",
      triggered: actuals.experimentsCompleted >= 1,
      title: "Experiment winner milestone: draft LinkedIn / founder insight",
      reason: `${actuals.experimentsCompleted} completed outreach experiment${actuals.experimentsCompleted === 1 ? "" : "s"} with measured learnings. Turn verified experiment results into an anonymized LinkedIn post.`,
      suggestedAssetType: "linkedin_post",
      recommendedAnonymized: true,
      sourceKinds: ["experiment", "campaign"],
    },
    {
      milestoneKey: "meetings_traction",
      triggered: actuals.meetingsHeld >= 2,
      title: "Meetings traction milestone: build slide-ready proof deck",
      reason: `${actuals.meetingsHeld} buyer meetings held. Package verified timeline metrics into a slide-ready presentation.`,
      suggestedAssetType: "slide_deck",
      recommendedAnonymized: false,
      sourceKinds: ["meeting", "campaign", "baseline", "audit"],
    },
    {
      milestoneKey: "proposal_approved",
      triggered: actuals.proposalsApproved >= 1,
      title: "Approved proposal milestone: draft executive one-pager",
      reason: `${actuals.proposalsApproved} approved commercial proposal${actuals.proposalsApproved === 1 ? "" : "s"} recorded. Summarize engagement progress into an executive one-pager.`,
      suggestedAssetType: "one_pager",
      recommendedAnonymized: false,
      sourceKinds: ["proposal", "meeting", "campaign"],
    },
    {
      milestoneKey: "first_qualified_wave",
      triggered:
        actuals.targetsQualified >= 3 || actuals.targetsIntroduced >= 1,
      title: "Early traction milestone: draft anonymized founder story",
      reason: `${actuals.targetsQualified} qualified accounts and ${actuals.targetsIntroduced} introductions recorded. Draft an anonymized founder build-in-public story.`,
      suggestedAssetType: "founder_post",
      recommendedAnonymized: true,
      sourceKinds: ["campaign", "audit", "growth_audit"],
    },
    {
      milestoneKey: "audit_baseline_ready",
      triggered:
        (actuals.latestAuditScore !== null ||
          actuals.approvedGrowthAudits >= 1) &&
        !baseline.id,
      title: "Audit available: lock starting baseline snapshot",
      reason:
        "An audit is on file but no proof baseline snapshot has been captured yet. Lock the baseline so future deltas are verifiable.",
      suggestedAssetType: "one_pager",
      recommendedAnonymized: true,
      sourceKinds: ["audit", "growth_audit"],
    },
  ];

  const out: MilestoneSuggestion[] = [];
  for (const c of candidates) {
    if (!c.triggered) continue;
    const matchingEvidence = evidencePool.filter((e) =>
      c.sourceKinds.includes(e.sourceKind),
    );
    const linkedAsset = assets.find(
      (a) =>
        str(a.data.triggeredByMilestoneId, 80) === c.milestoneKey ||
        readAssetType(a.data.assetType) === c.suggestedAssetType,
    );
    const linkedTask = tasks.find(
      (t) => str(t.data.proofMilestoneKey, 80) === c.milestoneKey,
    );
    let status: MilestoneSuggestion["status"] = "suggested";
    if (dismissedKeys.has(c.milestoneKey)) {
      status = "dismissed";
    } else if (linkedAsset) {
      status = "drafted";
    } else if (linkedTask) {
      status = "task_created";
    }

    out.push({
      id: `ms-${c.milestoneKey}`,
      milestoneKey: c.milestoneKey,
      title: c.title,
      reason: c.reason,
      suggestedAssetType: c.suggestedAssetType,
      recommendedAnonymized: c.recommendedAnonymized,
      evidenceIds: matchingEvidence.slice(0, 6).map((e) => e.id),
      triggeredAt: matchingEvidence[0]?.date || todayIso(),
      status,
      linkedAssetId: linkedAsset?.id || "",
      linkedTaskId: linkedTask?.id || "",
    });
  }

  return out;
}

// ============================================================================
// Deterministic Evidence-Linked Asset Generator (Zero Ungrounded Claims)
// ============================================================================

function deriveSafeAudienceLabel(campaign: Campaign, customLabel?: string): string {
  if (customLabel?.trim()) return customLabel.trim();
  const industry = campaign.intake?.answers?.company?.industry?.trim();
  if (industry) return `${industry} B2B client`;
  const market = campaign.market.trim().slice(0, 80);
  if (market) return `B2B client (${market})`;
  return "B2B GTM client";
}

function generateGroundedAssetContent(input: {
  campaign: Campaign;
  assetType: ProofAssetType;
  anonymizeClient: boolean;
  audienceLabel: string;
  customTitle: string;
  customAngle: string;
  baseline: BaselineRecord;
  actuals: EngagementActuals;
  deltas: ProofMetricRow[];
  selectedEvidence: ProofEvidenceItem[];
}): {
  title: string;
  text: string;
  quote: string;
  slides: ProofSlide[];
  metrics: ProofMetricRow[];
} {
  const {
    campaign,
    assetType,
    anonymizeClient,
    audienceLabel,
    customTitle,
    customAngle,
    baseline,
    actuals,
    deltas,
    selectedEvidence,
  } = input;

  const subject = anonymizeClient
    ? audienceLabel
    : campaignDisplayName(campaign);
  const marketSnippet = campaign.market.trim() || "target B2B segments";
  const offerSnippet = campaign.offer.trim() || "core commercial offering";

  const evidenceLines =
    selectedEvidence.length > 0
      ? selectedEvidence.map(
          (e) => `- [${e.id}] (${e.date || "dated record"}) ${e.label}: ${e.detail}`,
        )
      : [
          "- [UNVERIFIED] No persisted engagement evidence items are recorded yet. Add audit, campaign, meeting, deal, or feedback records before publishing external claims.",
        ];

  const metricLines = deltas.map(
    (m) =>
      `| ${m.label} | ${m.baseline} | ${m.actual} | ${m.delta} | ${m.source} |`,
  );

  const metricsTable =
    deltas.length > 0
      ? [
          "| Metric | Baseline | Actual | Delta | Source |",
          "| --- | --- | --- | --- | --- |",
          ...metricLines,
        ].join("\n")
      : "_No measurable metrics recorded yet._";

  const angleBlock = customAngle
    ? `\n**Focus angle:** ${customAngle}\n`
    : "";

  const headlineFacts: string[] = [];
  if (actuals.targetsQualified > 0) {
    headlineFacts.push(`${actuals.targetsQualified} qualified buyer accounts`);
  }
  if (actuals.targetsIntroduced > 0) {
    headlineFacts.push(`${actuals.targetsIntroduced} confirmed introductions`);
  }
  if (actuals.meetingsHeld > 0) {
    headlineFacts.push(`${actuals.meetingsHeld} buyer meetings held`);
  }
  if (actuals.dealsWon > 0) {
    headlineFacts.push(
      `${actuals.dealsWon} closed-won deal${actuals.dealsWon === 1 ? "" : "s"}${actuals.wonValueInr > 0 ? ` (${formatInr(actuals.wonValueInr)})` : ""}`,
    );
  }
  if (actuals.replyRatePct !== null) {
    headlineFacts.push(
      `${actuals.replyRatePct}% outreach reply rate (${actuals.repliesReceived}/${actuals.messagesSent})`,
    );
  }

  const factSummary =
    headlineFacts.length > 0
      ? headlineFacts.join(", ")
      : "Initial GTM setup in progress (no closed commercial outcomes recorded yet)";

  if (assetType === "case_study") {
    const title =
      customTitle || `${subject}: Evidence-Linked GTM Case Study`;
    const text = [
      `# ${title}`,
      angleBlock,
      `## Executive Summary`,
      `Marvoz partnered with ${subject} to build a measurable outbound and commercial GTM motion focused on ${marketSnippet} around ${offerSnippet}.`,
      `**Verified outcomes to date:** ${factSummary}.`,
      ``,
      `## Starting Baseline`,
      baseline.id
        ? `Baseline captured on ${baseline.capturedAt} (${baseline.sourceSummary}).${baseline.notes ? ` Notes: ${baseline.notes}` : ""}`
        : `No formal baseline snapshot has been locked yet. Unrecorded baseline values are explicitly abstained below.`,
      ``,
      `## Measurable Before vs. Actual Results`,
      metricsTable,
      ``,
      `## Verified Evidence & Timeline Provenance`,
      ...evidenceLines,
      ``,
      `> Disclosure: All figures above reflect persisted engagement records as of ${todayIso()}. Unrecorded baselines or zero-denominator rates are explicitly marked rather than estimated.`,
    ].join("\n");

    return { title, text, quote: "", slides: [], metrics: deltas };
  }

  if (assetType === "one_pager") {
    const title = customTitle || `${subject}: Executive Proof One-Pager`;
    const text = [
      `# ${title}`,
      angleBlock,
      `**Client profile:** ${subject} · **Target market:** ${marketSnippet}`,
      `**Key verified outcomes:** ${factSummary}.`,
      ``,
      `### Snapshot Metrics`,
      metricsTable,
      ``,
      `### Supporting Evidence`,
      ...evidenceLines.slice(0, 6),
    ].join("\n");
    return { title, text, quote: "", slides: [], metrics: deltas };
  }

  if (assetType === "linkedin_post") {
    const title =
      customTitle || `LinkedIn Post: ${subject} GTM Results`;
    const evTag = selectedEvidence
      .slice(0, 3)
      .map((e) => `[${e.id}]`)
      .join(" ");
    const text = [
      `What changes when a B2B team shifts from ad-hoc outreach to a verified, permission-first GTM system?`,
      angleBlock.trim(),
      `Working with ${subject} targeting ${marketSnippet}, here is what the actual engagement data shows so far:`,
      ``,
      ...(headlineFacts.length > 0
        ? headlineFacts.map((f) => `• ${f}`)
        : ["• Engagement baseline and target qualification underway (metrics pending verified activity)."]),
      ``,
      baseline.id
        ? `Measured against a baseline captured on ${baseline.capturedAt}.`
        : `Baseline snapshot pending — only verified actual counts are cited here.`,
      ``,
      `No vanity estimates — every figure ties directly to tracked meetings, outreach logs, and pipeline records ${evTag}.`,
      ``,
      `#B2B #GTM #PipelineExecution`,
    ]
      .filter((line) => line !== undefined)
      .join("\n");
    return { title, text, quote: "", slides: [], metrics: deltas };
  }

  if (assetType === "founder_post") {
    const title =
      customTitle || `Founder Note: Lessons from ${subject}`;
    const text = [
      `Field note from our GTM desk (${todayIso()}):`,
      angleBlock.trim(),
      `With ${subject} in ${marketSnippet}, we focused on verifiable buyer conversations rather than volume blasts.`,
      ``,
      `What the numbers actually show:`,
      ...(headlineFacts.length > 0
        ? headlineFacts.map((f) => `→ ${f}`)
        : ["→ Early qualification and audit work completed; awaiting closed conversion data."]),
      ``,
      `Evidence trail:`,
      ...evidenceLines.slice(0, 4),
      ``,
      `Takeaway: Documenting baseline + actual milestones keeps both agency and client honest about what actually drives pipeline.`,
    ].join("\n");
    return { title, text, quote: "", slides: [], metrics: deltas };
  }

  if (assetType === "slide_deck") {
    const title =
      customTitle || `${subject}: Slide-Ready Proof Presentation`;
    const slides: ProofSlide[] = [
      {
        slideNumber: 1,
        title: "Engagement Overview",
        headline: `${subject} — Verified GTM Proof Deck`,
        bullets: [
          `Target market: ${marketSnippet}`,
          `Core offer: ${offerSnippet}`,
          `Proof date: ${todayIso()} (${anonymizeClient ? "Anonymized client" : "Named client — requires consent"})`,
        ],
        metricCallout: factSummary.slice(0, 140),
        evidenceIds: selectedEvidence.slice(0, 2).map((e) => e.id),
        speakerNotes:
          "Set context on client segment, engagement scope, and evidence-backed reporting standard.",
      },
      {
        slideNumber: 2,
        title: "Starting Baseline",
        headline: baseline.id
          ? `Baseline captured ${baseline.capturedAt}`
          : "Baseline status (unrecorded items abstained)",
        bullets: [
          baseline.sourceSummary ||
            "No locked baseline snapshot yet; metrics reflect verified actuals.",
          `Audit baseline: ${baseline.auditScore !== null ? `${baseline.auditScore}/100` : "Not recorded"}`,
          `Starting meetings/mo: ${baseline.monthlyMeetings !== null ? `${baseline.monthlyMeetings}/mo` : "Not recorded"}`,
          `Starting reply rate: ${baseline.replyRatePct !== null ? `${baseline.replyRatePct}%` : "Not recorded"}`,
        ],
        metricCallout:
          baseline.auditScore !== null
            ? `Baseline audit: ${baseline.auditScore}/100`
            : "Baseline abstained where unrecorded",
        evidenceIds: selectedEvidence
          .filter((e) => e.sourceKind === "baseline" || e.sourceKind === "audit")
          .slice(0, 3)
          .map((e) => e.id),
        speakerNotes:
          "Highlight where verified baseline measurements exist and explicitly distinguish any unrecorded baseline items.",
      },
      {
        slideNumber: 3,
        title: "Verified Funnel & Execution",
        headline: `Measurable funnel outcomes to date`,
        bullets: [
          `Targets qualified: ${actuals.targetsQualified} · Introductions: ${actuals.targetsIntroduced}`,
          `Outreach reply rate: ${actuals.replyRatePct !== null ? `${actuals.replyRatePct}% (${actuals.repliesReceived}/${actuals.messagesSent})` : "Not available yet"}`,
          `Buyer meetings held: ${actuals.meetingsHeld} (${actuals.meetingsScheduled} scheduled)`,
          `Experiments completed: ${actuals.experimentsCompleted} of ${actuals.experimentsTotal}`,
        ],
        metricCallout: `${actuals.meetingsHeld} meetings held`,
        evidenceIds: selectedEvidence
          .filter(
            (e) =>
              e.sourceKind === "campaign" ||
              e.sourceKind === "experiment" ||
              e.sourceKind === "meeting",
          )
          .slice(0, 4)
          .map((e) => e.id),
        speakerNotes:
          "Walk through verified execution metrics tied directly to CRM/engagement records.",
      },
      {
        slideNumber: 4,
        title: "Commercial Outcomes & Pipeline",
        headline:
          actuals.dealsWon > 0
            ? `${actuals.dealsWon} deal${actuals.dealsWon === 1 ? "" : "s"} won (${formatInr(actuals.wonValueInr)})`
            : `Active pipeline & proposal progress`,
        bullets: [
          `Proposals approved: ${actuals.proposalsApproved}`,
          `Open qualified pipeline: ${actuals.dealsOpen} deals (${formatInr(actuals.openPipelineInr)})`,
          `Closed-won deals: ${actuals.dealsWon} (${formatInr(actuals.wonValueInr)})`,
          `Win rate: ${actuals.winRatePct !== null ? `${actuals.winRatePct}%` : "Not available yet"}`,
        ],
        metricCallout:
          actuals.wonValueInr > 0
            ? formatInr(actuals.wonValueInr)
            : formatInr(actuals.openPipelineInr),
        evidenceIds: selectedEvidence
          .filter(
            (e) => e.sourceKind === "deal" || e.sourceKind === "proposal",
          )
          .slice(0, 4)
          .map((e) => e.id),
        speakerNotes:
          "Focus exclusively on buyer-side commercial pipeline and won outcomes.",
      },
      {
        slideNumber: 5,
        title: "Evidence Trail & Governance",
        headline: "Every metric linked to audited engagement records",
        bullets:
          selectedEvidence.length > 0
            ? selectedEvidence
                .slice(0, 5)
                .map((e) => `[${e.id}] ${e.date}: ${e.label}`)
            : ["No verified evidence records linked yet."],
        metricCallout: `${selectedEvidence.length} verified sources`,
        evidenceIds: selectedEvidence.slice(0, 5).map((e) => e.id),
        speakerNotes:
          "Confirm client consent provenance before sharing this deck externally.",
      },
    ];

    const text = slides
      .map(
        (s) =>
          `## Slide ${s.slideNumber}: ${s.title}\n**${s.headline}**\n${s.metricCallout ? `_Callout: ${s.metricCallout}_\n` : ""}${s.bullets.map((b) => `- ${b}`).join("\n")}\n${s.evidenceIds.length ? `_Evidence: ${s.evidenceIds.join(", ")}_` : ""}`,
      )
      .join("\n\n");

    return { title, text, quote: "", slides, metrics: deltas };
  }

  if (assetType === "testimonial_draft") {
    const title = customTitle || `${subject}: Client Testimonial Draft`;
    const feedbackEvidence = selectedEvidence.find(
      (e) => e.sourceKind === "feedback",
    );
    const quote = feedbackEvidence
      ? `Working with Marvoz helped us achieve ${factSummary}, backed by transparent tracking across every buyer conversation.`
      : `Working with Marvoz gave our team a structured, measurable GTM motion in ${marketSnippet} (${factSummary}).`;
    const text = [
      `# ${title}`,
      angleBlock,
      `> "${quote}"`,
      ``,
      `— _[Client Signatory Name, Title — confirm during client portal approval]_`,
      ``,
      `### Grounding Context (For Client Review)`,
      `This draft testimonial is grounded strictly in verified engagement records:`,
      ...evidenceLines.slice(0, 5),
      ``,
      `_Note: Edit wording directly or via client portal feedback before granting quote attribution consent._`,
    ].join("\n");
    return { title, text, quote, slides: [], metrics: deltas };
  }

  // referral_draft
  const title = customTitle || `${subject}: Warm Referral Ask Draft`;
  const text = [
    `# ${title}`,
    angleBlock,
    `Hi [Client Contact Name],`,
    ``,
    `Thank you for the partnership so far on our GTM work for ${subject}. Looking at our shared tracker (${factSummary}), we're pleased with the momentum we've built together.`,
    ``,
    `If you know 1–2 founders or commercial leaders in your network who want a structured, verifiable outbound and pipeline motion like ours, would you be open to making a brief email or LinkedIn introduction?`,
    ``,
    `No pressure at all — if anyone comes to mind, I can share a short two-line blurb so forwarding takes 30 seconds.`,
    ``,
    `### Verified Milestones Referenced`,
    ...evidenceLines.slice(0, 4),
  ].join("\n");
  return { title, text, quote: "", slides: [], metrics: deltas };
}

async function optionalAdminAiPolish(
  ctx: Context,
  requested: boolean,
  draftText: string,
  assetType: ProofAssetType,
  evidence: ProofEvidenceItem[],
): Promise<{ text: string; mode: "deterministic" | "ai_assisted"; model: string }> {
  if (!requested) {
    return { text: draftText, mode: "deterministic", model: "" };
  }
  if (ctx.role !== "admin") {
    throw new Problem(
      "AI-assisted proof polishing requires admin authorization.",
      403,
    );
  }
  const safeEvidenceJson = JSON.stringify(
    evidence.slice(0, 12).map((e) => ({
      id: e.id,
      date: e.date,
      label: e.label,
      detail: e.detail,
    })),
  );
  const prompt = [
    `You are editing a B2B GTM ${PROOF_ASSET_LABELS[assetType]} draft for Marvoz.`,
    `Strict rules:`,
    `1. ONLY use facts and numbers already present in the Draft and Verified Evidence below.`,
    `2. NEVER invent metrics, percentages, baselines, quotes, or client claims.`,
    `3. Preserve all [EV-N] evidence citation markers.`,
    `4. Never mention agency fees, margins, costs, or internal notes.`,
    `5. Keep it concise, operational, and clear.`,
    ``,
    `Verified Evidence:`,
    safeEvidenceJson,
    ``,
    `Draft:`,
    draftText,
  ].join("\n");

  try {
    const { response, model } = await generate(prompt, {
      config: { temperature: 0.2, maxOutputTokens: 2048 },
      timeout: 20_000,
    });
    const polished = response?.text?.trim();
    if (polished && polished.length >= 40) {
      return {
        text: polished.slice(0, 30_000),
        mode: "ai_assisted",
        model: model || "gemini",
      };
    }
  } catch {
    // Graceful fallback to deterministic grounded draft when AI is unconfigured/unavailable
  }
  return { text: draftText, mode: "deterministic", model: "" };
}

// ============================================================================
// Scoped Portfolio & Anonymized Benchmarks (Strict Manager Scoping + Cohort >= 3)
// ============================================================================

function getAuthorizedCampaigns(ctx: Context): Campaign[] {
  const portfolioData = loadCampaignPortfolio();
  const seen = new Set<string>();
  const out: Campaign[] = [];

  for (const meta of portfolioData.clients ?? []) {
    if (ctx.role !== "admin" && !canAccess(meta.id, ctx.actor)) continue;
    const raw = portfolioData.portfolio[meta.id];
    if (!raw || !("targets" in raw)) continue;
    seen.add(meta.id);
    out.push(sanitizeCampaignForRole(raw, ctx.role));
  }

  if (!seen.has(ctx.campaign.id)) {
    out.push(sanitizeCampaignForRole(ctx.campaign, ctx.role));
  }

  return out;
}

function buildScopedPortfolio(ctx: Context): PortfolioCard[] {
  const authorized = getAuthorizedCampaigns(ctx);
  const cards: PortfolioCard[] = [];

  for (const camp of authorized) {
    const campItems = filterItemsForRole(items(camp.id), ctx.role);
    const caseStudies = campItems.filter((i) => i.kind === "case_study");
    for (const item of caseStudies) {
      if (item.status !== "published") continue;
      if (item.data.consent !== true) continue;
      const liveConsent = evaluateLiveConsent(camp.id, item, campItems, camp);
      if (!liveConsent.valid || !liveConsent.scope.allowExternalPublish) {
        continue;
      }
      const anonymizeClient =
        bool(item.data.anonymizeClient, false) || !liveConsent.scope.allowName;
      const assetType = readAssetType(item.data.assetType);
      const clientLabel = anonymizeClient
        ? str(item.data.audienceLabel, 160) || deriveSafeAudienceLabel(camp)
        : campaignDisplayName(camp);
      const fullText = str(item.data.text, 30_000);
      const summary = fullText
        .split(/\r?\n/)
        .map((l) => l.replace(/^#+\s*/, "").trim())
        .filter((l) => l.length > 0 && !l.startsWith("|"))
        .slice(0, 3)
        .join(" ")
        .slice(0, 360);

      cards.push({
        id: item.id,
        clientId: camp.id,
        clientLabel,
        anonymizeClient,
        assetType,
        title: item.title,
        summary,
        quote: liveConsent.scope.allowQuote ? str(item.data.quote, 1600) : "",
        url: str(item.data.url, 500),
        metrics: liveConsent.scope.allowMetrics ? readMetrics(item.data.metrics) : [],
        publishedAt: str(item.data.publishedAt, 64) || item.updatedAt,
        consentMethod:
          liveConsent.method === "admin_attested_external"
            ? "admin_attested_external"
            : "portal_client",
        version: typeof item.data.version === "number" ? item.data.version : 1,
      });
    }
  }

  cards.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return cards;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round1(sorted[mid]);
  return round1((sorted[mid - 1] + sorted[mid]) / 2);
}

function normalizeIndustryBucket(camp: Campaign): string {
  const raw =
    camp.intake?.answers?.company?.industry?.trim() ||
    camp.market.trim() ||
    "";
  if (!raw) return "General B2B";
  const lower = raw.toLowerCase();
  if (/\b(embedded|hardware|pcb|iot|electronics|manufacturing|engineering|robotics|automation)\b/.test(lower)) {
    return "Engineering & Industrial";
  }
  if (/\b(saas|software|cloud|ai|data|fintech|tech|it services|dev)\b/.test(lower)) {
    return "Software & Technology";
  }
  if (/\b(health|medtech|pharma|bio|clinical)\b/.test(lower)) {
    return "Healthcare & Life Sciences";
  }
  if (/\b(agency|consulting|advisory|professional|legal|finance)\b/.test(lower)) {
    return "Professional Services";
  }
  return "General B2B";
}

function aggregateBenchmarkRows(
  rows: Array<{
    qualifiedTargets: number;
    introducedTargets: number;
    replyRatePct: number | null;
    meetingsHeld: number;
    dealsWon: number;
    winRatePct: number | null;
    avgCycleDays: number | null;
    experimentsCompleted: number;
  }>,
): BenchmarkMetricAggregate[] {
  const specs: Array<{
    key: string;
    label: string;
    unit: string;
    extract: (r: (typeof rows)[number]) => number | null;
  }> = [
    {
      key: "qualifiedTargets",
      label: "Qualified accounts per engagement",
      unit: "accounts",
      extract: (r) => r.qualifiedTargets,
    },
    {
      key: "introducedTargets",
      label: "Confirmed introductions per engagement",
      unit: "intros",
      extract: (r) => r.introducedTargets,
    },
    {
      key: "replyRatePct",
      label: "Outreach reply rate",
      unit: "%",
      extract: (r) => r.replyRatePct,
    },
    {
      key: "meetingsHeld",
      label: "Buyer meetings held per engagement",
      unit: "meetings",
      extract: (r) => r.meetingsHeld,
    },
    {
      key: "dealsWon",
      label: "Deals won per engagement",
      unit: "deals",
      extract: (r) => r.dealsWon,
    },
    {
      key: "winRatePct",
      label: "Closed deal win rate",
      unit: "%",
      extract: (r) => r.winRatePct,
    },
    {
      key: "avgCycleDays",
      label: "Average deal cycle time",
      unit: "days",
      extract: (r) => r.avgCycleDays,
    },
    {
      key: "experimentsCompleted",
      label: "Completed outreach experiments",
      unit: "experiments",
      extract: (r) => r.experimentsCompleted,
    },
  ];

  return specs.map((spec) => {
    const vals = rows
      .map(spec.extract)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length < MIN_BENCHMARK_COHORT) {
      return {
        key: spec.key,
        label: spec.label,
        unit: spec.unit,
        sampleSize: vals.length,
        suppressed: true,
        median: null,
        mean: null,
        note: `Suppressed (n=${vals.length} < threshold ${MIN_BENCHMARK_COHORT})`,
      };
    }
    return {
      key: spec.key,
      label: spec.label,
      unit: spec.unit,
      sampleSize: vals.length,
      suppressed: false,
      median: median(vals),
      mean: round1(vals.reduce((s, v) => s + v, 0) / vals.length),
      note: `Aggregated across ${vals.length} anonymized engagements`,
    };
  });
}

function buildAnonymizedBenchmarks(ctx: Context): AnonymizedBenchmarksView {
  const authorized = getAuthorizedCampaigns(ctx);
  type SampleRow = {
    industry: string;
    qualifiedTargets: number;
    introducedTargets: number;
    replyRatePct: number | null;
    meetingsHeld: number;
    dealsWon: number;
    winRatePct: number | null;
    avgCycleDays: number | null;
    experimentsCompleted: number;
  };
  const samples: SampleRow[] = [];

  for (const camp of authorized) {
    const campItems = filterItemsForRole(items(camp.id), ctx.role);
    const activeTargets = camp.targets.filter((t) => t.review !== "Excluded");
    const qualifiedTargets = activeTargets.filter(qualified).length;
    const introducedTargets = activeTargets.filter((t) =>
      Boolean(t.introduced),
    ).length;
    const messages = campItems.filter((i) => i.kind === "message");
    const messagesSent = messages.filter((m) => m.status === "sent").length;
    const repliesReceived = messages.filter(
      (m) => m.status === "received",
    ).length;
    const meetingsHeld = campItems.filter(
      (i) => i.kind === "meeting" && i.status === "held",
    ).length;
    const deals = campItems.filter((i) => i.kind === "deal");
    const dealsWon = deals.filter((d) => d.status === "won");
    const dealsLost = deals.filter((d) => d.status === "lost");
    const experimentsCompleted = campItems.filter(
      (i) => i.kind === "experiment" && i.status === "completed",
    ).length;

    const hasActivity =
      activeTargets.length > 0 ||
      messagesSent > 0 ||
      meetingsHeld > 0 ||
      deals.length > 0 ||
      experimentsCompleted > 0;
    if (!hasActivity) continue;

    const cycleDays: number[] = [];
    for (const d of dealsWon) {
      const startMs = Date.parse(d.createdAt);
      const endMs = Date.parse(str(d.data.wonAt, 64) || d.updatedAt);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        cycleDays.push(
          Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000))),
        );
      }
    }

    samples.push({
      industry: normalizeIndustryBucket(camp),
      qualifiedTargets,
      introducedTargets,
      replyRatePct: pctOrNull(repliesReceived, messagesSent),
      meetingsHeld,
      dealsWon: dealsWon.length,
      winRatePct: pctOrNull(
        dealsWon.length,
        dealsWon.length + dealsLost.length,
      ),
      avgCycleDays:
        cycleDays.length > 0
          ? Math.round(
              cycleDays.reduce((s, v) => s + v, 0) / cycleDays.length,
            )
          : null,
      experimentsCompleted,
    });
  }

  const scopeNote =
    ctx.role === "admin"
      ? "Aggregated anonymously across all eligible engagements (no client identifiers, no financial costs)."
      : "Aggregated anonymously strictly across your assigned engagements (no global browsing, no client identifiers).";

  if (samples.length < MIN_BENCHMARK_COHORT) {
    return {
      minCohortThreshold: MIN_BENCHMARK_COHORT,
      authorizedEngagementCount: authorized.length,
      eligibleCohortCount: samples.length,
      suppressed: true,
      suppressionReason: `At least ${MIN_BENCHMARK_COHORT} eligible engagements with measurable activity are required before showing anonymized benchmarks (currently ${samples.length}).`,
      scopeNote,
      metrics: [],
      industryCohorts: [],
    };
  }

  const overallMetrics = aggregateBenchmarkRows(samples);

  const byIndustry = new Map<string, SampleRow[]>();
  for (const s of samples) {
    const arr = byIndustry.get(s.industry) ?? [];
    arr.push(s);
    byIndustry.set(s.industry, arr);
  }

  const industryCohorts: IndustryBenchmarkBucket[] = [];
  for (const [industry, rows] of byIndustry.entries()) {
    if (rows.length < MIN_BENCHMARK_COHORT) continue;
    industryCohorts.push({
      industry,
      cohortCount: rows.length,
      metrics: aggregateBenchmarkRows(rows),
    });
  }
  industryCohorts.sort((a, b) => b.cohortCount - a.cohortCount);

  return {
    minCohortThreshold: MIN_BENCHMARK_COHORT,
    authorizedEngagementCount: authorized.length,
    eligibleCohortCount: samples.length,
    suppressed: false,
    suppressionReason: "",
    scopeNote,
    metrics: overallMetrics,
    industryCohorts,
  };
}

// ============================================================================
// Asset & Partner View Mapping
// ============================================================================

function mapAssetView(
  clientId: string,
  item: Item,
  allClientItems: Item[],
  campaign: Campaign,
): ProofAssetView {
  const assetType = readAssetType(item.data.assetType);
  const contentHash = assetContentHashFromItem(item);
  const staffApprovedHash = str(item.data.staffApprovedHash, 128);
  const liveConsent = evaluateLiveConsent(clientId, item, allClientItems, campaign);
  const status =
    item.status === "published" || item.status === "approved"
      ? item.status
      : "draft";

  return {
    id: item.id,
    clientId,
    title: item.title,
    status,
    assetType,
    version: typeof item.data.version === "number" ? item.data.version : 1,
    contentHash,
    text: str(item.data.text, 30_000),
    quote: str(item.data.quote, 1600),
    url: str(item.data.url, 500),
    anonymizeClient: bool(item.data.anonymizeClient, false),
    audienceLabel:
      str(item.data.audienceLabel, 160) || deriveSafeAudienceLabel(campaign),
    slides: readSlides(item.data.slides),
    metrics: readMetrics(item.data.metrics),
    evidence: readEvidence(item.data.evidence),
    generationMode:
      item.data.generationMode === "ai_assisted"
        ? "ai_assisted"
        : "deterministic",
    generationModel: str(item.data.generationModel, 80),
    staffApprovedAt: str(item.data.staffApprovedAt, 64),
    staffApprovedBy: str(item.data.staffApprovedBy, 120),
    staffApprovedHash,
    staffReviewNote: str(item.data.staffReviewNote, 1200),
    staffApprovalCurrent:
      Boolean(staffApprovedHash) && staffApprovedHash === contentHash,
    consentApprovalId: str(item.data.consentApprovalId, 128),
    consentRequestedAt: str(item.data.consentRequestedAt, 64),
    consentRequestedBy: str(item.data.consentRequestedBy, 120),
    consentRevokedAt: str(item.data.consentRevokedAt, 64),
    consentRevokedBy: str(item.data.consentRevokedBy, 120),
    consentRevokedReason: str(item.data.consentRevokedReason, 1000),
    publishedAt: str(item.data.publishedAt, 64),
    publishedBy: str(item.data.publishedBy, 120),
    liveConsent,
    consentHistory: readConsentHistory(item.data.consentHistory),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function mapReferralPartner(item: Item): ReferralPartnerView {
  const relRaw = str(item.data.relationshipType, 40);
  const relationshipType = (
    REFERRAL_RELATIONSHIPS as readonly string[]
  ).includes(relRaw)
    ? (relRaw as ReferralRelationship)
    : "client_champion";
  const statusRaw = str(item.status, 40);
  const status = (REFERRAL_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as ReferralStatus)
    : "identified";
  return {
    id: item.id,
    partnerName: str(item.data.partnerName, 120) || item.title,
    company: str(item.data.company, 160),
    role: str(item.data.role, 120),
    email: str(item.data.email, 200),
    relationshipType,
    status,
    warmIntrosMade: Math.max(0, Math.round(num(item.data.warmIntrosMade) ?? 0)),
    qualifiedIntros: Math.max(
      0,
      Math.round(num(item.data.qualifiedIntros) ?? 0),
    ),
    convertedDeals: Math.max(0, Math.round(num(item.data.convertedDeals) ?? 0)),
    commissionOrTermNote: str(item.data.commissionOrTermNote, 400),
    linkedDraftId: str(item.data.linkedDraftId, 128),
    nextStep: str(item.data.nextStep, 400),
    due: item.due,
    notes: str(item.data.notes, 2000),
    updatedAt: item.updatedAt,
  };
}

function buildSummaryPayload(ctx: Context): ProofSummaryPayload {
  const clientId = ctx.campaign.id;
  const {
    actuals,
    baseline,
    suggestedBaseline,
    deltas,
    timeline,
    evidencePool,
    safeItems,
  } = computeEngagementEvidence(ctx.campaign, ctx.role);

  const milestones = computeMilestoneSuggestions(
    actuals,
    baseline,
    evidencePool,
    safeItems,
  );

  const assets = safeItems
    .filter((i) => i.kind === "case_study")
    .map((i) => mapAssetView(clientId, i, safeItems, ctx.campaign));

  const referralPartners = safeItems
    .filter((i) => i.kind === "referral_partner")
    .map(mapReferralPartner);

  const referralStats = {
    totalPartners: referralPartners.length,
    activePartners: referralPartners.filter(
      (p) =>
        p.status === "active" ||
        p.status === "intro_made" ||
        p.status === "converted",
    ).length,
    warmIntrosMade: referralPartners.reduce((s, p) => s + p.warmIntrosMade, 0),
    convertedDeals: referralPartners.reduce((s, p) => s + p.convertedDeals, 0),
  };

  const linkedTasks = safeItems
    .filter(
      (i) =>
        i.kind === "task" &&
        (Boolean(str(i.data.proofAssetId, 128)) ||
          Boolean(str(i.data.proofMilestoneKey, 80)) ||
          Boolean(str(i.data.referralPartnerId, 128))),
    )
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      owner: str(t.data.owner, 24) || "staff",
      due: t.due,
      note: str(t.data.note, 600),
      proofAssetId: str(t.data.proofAssetId, 128),
      milestoneKey: str(t.data.proofMilestoneKey, 80),
    }));

  const linkedApprovals = safeItems
    .filter(
      (i) =>
        isClientFacingApproval(i) &&
        (str(i.data.category, 40) === "proof_consent" ||
          Boolean(str(i.data.proofAssetId, 128))),
    )
    .map((a) => ({
      id: a.id,
      title: a.title,
      status: a.status,
      due: a.due,
      decidedBy: str(a.data.decidedBy, 120),
      decidedAt: str(a.data.decidedAt, 64),
      reason: str(a.data.reason, 400),
      proofAssetId: str(a.data.proofAssetId, 128),
      proofContentHash: str(a.data.proofContentHash, 128),
    }));

  return {
    clientId,
    clientName: campaignDisplayName(ctx.campaign),
    role: ctx.role,
    serviceMode: ctx.service.mode,
    isGrowthLab: isGrowthLab(ctx.campaign.id),
    baseline,
    suggestedBaseline,
    actuals,
    deltas,
    timeline,
    evidencePool,
    milestones,
    assets,
    portfolio: buildScopedPortfolio(ctx),
    benchmarks: buildAnonymizedBenchmarks(ctx),
    referralPartners,
    referralStats,
    linkedTasks,
    linkedApprovals,
  };
}

// ============================================================================
// Export Renderers (Only Invoked After Live Consent Enforcement)
// ============================================================================

function renderSlidesHtml(asset: ProofAssetView, clientLabel: string): string {
  const slides =
    asset.slides.length > 0
      ? asset.slides
      : [
          {
            slideNumber: 1,
            title: asset.title,
            headline: clientLabel,
            bullets: asset.text
              .split(/\r?\n/)
              .filter((l) => l.trim().length > 0)
              .slice(0, 6),
            metricCallout: "",
            evidenceIds: asset.evidence.map((e) => e.id),
            speakerNotes: "",
          },
        ];

  const slideHtml = slides
    .map(
      (s) => `<section class="slide">
  <div class="meta">Slide ${s.slideNumber} · ${escapeHtml(clientLabel)}</div>
  <h1>${escapeHtml(s.title)}</h1>
  <h2>${escapeHtml(s.headline)}</h2>
  ${s.metricCallout ? `<div class="callout">${escapeHtml(s.metricCallout)}</div>` : ""}
  <ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
  ${s.evidenceIds.length ? `<div class="evidence">Evidence: ${escapeHtml(s.evidenceIds.join(", "))}</div>` : ""}
</section>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(asset.title)}</title>
<style>
  body { font-family: Inter, system-ui, sans-serif; margin: 0; background: #f5f4f0; color: #181c1b; }
  .slide { background: #fff; margin: 24px auto; max-width: 960px; padding: 48px; border: 1px solid #dcd9cf; border-radius: 16px; page-break-after: always; }
  .meta { font-size: 12px; color: #555e5b; text-transform: uppercase; letter-spacing: .06em; }
  h1 { margin: 10px 0 6px; font-size: 28px; color: #143d32; }
  h2 { margin: 0 0 18px; font-size: 18px; font-weight: 500; color: #181c1b; }
  .callout { display: inline-block; background: #eceae3; border: 1px solid #dcd9cf; padding: 8px 14px; border-radius: 999px; font-weight: 600; color: #143d32; margin-bottom: 16px; }
  ul { line-height: 1.7; padding-left: 20px; }
  .evidence { margin-top: 24px; font-size: 12px; color: #555e5b; border-top: 1px solid #dcd9cf; padding-top: 10px; }
</style>
</head>
<body>
${slideHtml}
</body>
</html>`;
}

// ============================================================================
// Main Section Action Dispatcher
// ============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;
  const now = new Date().toISOString();

  switch (action) {
    case "summary": {
      parseStrict(summarySchema, payload);
      return buildSummaryPayload(ctx);
    }

    case "capture_baseline": {
      const input = parseStrict(captureBaselineSchema, payload);
      if (input.capturedAt > todayIso()) {
        throw new Problem("Baseline capture date cannot be in the future.", 400);
      }
      const existing = items(clientId, "proof_baseline")[0];
      const { evidencePool } = computeEngagementEvidence(ctx.campaign, ctx.role);
      const auditEvidence = evidencePool.filter(
        (e) => e.sourceKind === "audit" || e.sourceKind === "growth_audit",
      );

      const saved = put(
        clientId,
        {
          kind: "proof_baseline",
          title: `Proof baseline (${input.capturedAt})`,
          status: "recorded",
          targetId: "",
          due: "",
          data: {
            capturedAt: input.capturedAt,
            capturedBy: ctx.actor,
            sourceSummary: input.sourceSummary,
            auditScore: input.auditScore,
            auditGrade: input.auditGrade,
            auditDate: input.auditDate,
            monthlyQualifiedLeads: input.monthlyQualifiedLeads,
            monthlyMeetings: input.monthlyMeetings,
            replyRatePct: input.replyRatePct,
            winRatePct: input.winRatePct,
            avgSalesCycleDays: input.avgSalesCycleDays,
            activePipelineInr: input.activePipelineInr,
            notes: input.notes,
            evidenceRefs: auditEvidence.slice(0, 6),
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `proof:capture_baseline:${saved.id}`);
      return { baselineId: saved.id, summary: buildSummaryPayload(ctx) };
    }

    case "generate_asset": {
      const input = parseStrict(generateAssetSchema, payload);
      const { actuals, baseline, deltas, evidencePool } =
        computeEngagementEvidence(ctx.campaign, ctx.role);

      const selectedEvidence =
        input.evidenceIds && input.evidenceIds.length > 0
          ? evidencePool.filter((e) => input.evidenceIds!.includes(e.id))
          : evidencePool.slice(0, 10);

      const anonymizeClient =
        input.anonymizeClient ??
        (input.assetType === "linkedin_post" ||
          input.assetType === "founder_post");
      const audienceLabel = deriveSafeAudienceLabel(
        ctx.campaign,
        input.audienceLabel,
      );

      const grounded = generateGroundedAssetContent({
        campaign: ctx.campaign,
        assetType: input.assetType,
        anonymizeClient,
        audienceLabel,
        customTitle: input.title,
        customAngle: input.customAngle,
        baseline,
        actuals,
        deltas,
        selectedEvidence,
      });

      const polished = await optionalAdminAiPolish(
        ctx,
        input.useAiPolish,
        grounded.text,
        input.assetType,
        selectedEvidence,
      );

      const scope = defaultConsentScope(input.assetType);
      if (anonymizeClient) scope.allowName = false;

      const contentHash = computeAssetContentHash({
        title: grounded.title,
        assetType: input.assetType,
        text: polished.text,
        quote: grounded.quote,
        url: "",
        anonymizeClient,
        slides: grounded.slides,
        metrics: grounded.metrics,
      });

      const saved = put(clientId, {
        kind: "case_study",
        title: grounded.title,
        status: "draft",
        targetId: "",
        due: "",
        data: {
          assetType: input.assetType,
          version: 1,
          contentHash,
          text: polished.text,
          clientSafeText: polished.text,
          quote: grounded.quote,
          url: "",
          anonymizeClient,
          audienceLabel,
          slides: grounded.slides,
          metrics: grounded.metrics,
          evidence: selectedEvidence,
          generationMode: polished.mode,
          generationModel: polished.model,
          staffApprovedAt: "",
          staffApprovedBy: "",
          staffApprovedHash: "",
          staffReviewNote: "",
          consent: false,
          consentStatus: "none",
          consentMethod: "",
          consentApprovalId: "",
          consentRequestedAt: "",
          consentRequestedBy: "",
          consentRequestedHash: "",
          consentVersion: null,
          consentVersionHash: "",
          consentGrantedAt: "",
          consentGrantedBy: "",
          consentScope: scope,
          consentProvenance: null,
          consentRevokedAt: "",
          consentRevokedBy: "",
          consentRevokedReason: "",
          consentInvalidatedAt: "",
          consentInvalidatedReason: "",
          consentHistory: [],
          publishedAt: "",
          publishedBy: "",
          triggeredByMilestoneId: input.milestoneKey,
          createdBy: ctx.actor,
        },
      });

      audit(
        clientId,
        ctx.actor,
        `proof:generate_asset:${input.assetType}:${saved.id}`,
      );
      return { assetId: saved.id, summary: buildSummaryPayload(ctx) };
    }

    case "update_asset": {
      const input = parseStrict(updateAssetSchema, payload);
      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const assetType = readAssetType(existing.data.assetType);
      const prevHash = assetContentHashFromItem(existing);
      const nextAnonymize =
        input.anonymizeClient !== undefined
          ? input.anonymizeClient
          : bool(existing.data.anonymizeClient, false);
      const nextAudienceLabel =
        input.audienceLabel !== undefined
          ? input.audienceLabel
          : str(existing.data.audienceLabel, 160);
      const nextSlides =
        input.slides !== undefined ? input.slides : readSlides(existing.data.slides);
      const nextMetrics =
        input.metrics !== undefined
          ? input.metrics
          : readMetrics(existing.data.metrics);

      const nextHash = computeAssetContentHash({
        title: input.title,
        assetType,
        text: input.text,
        quote: input.quote,
        url: input.url,
        anonymizeClient: nextAnonymize,
        slides: nextSlides,
        metrics: nextMetrics,
      });

      const changed = nextHash !== prevHash;
      const prevVersion =
        typeof existing.data.version === "number" ? existing.data.version : 1;
      const nextVersion = changed ? prevVersion + 1 : prevVersion;

      const hadConsentOrPending =
        existing.data.consent === true ||
        existing.data.consentStatus === "granted" ||
        existing.data.consentStatus === "pending_client" ||
        Boolean(str(existing.data.consentApprovalId, 128)) ||
        Boolean(str(existing.data.consentVersionHash, 128));

      const history = readConsentHistory(existing.data.consentHistory);
      if (changed && hadConsentOrPending) {
        history.push({
          event: "invalidated_by_revision",
          at: now,
          by: ctx.actor,
          version: nextVersion,
          contentHash: nextHash,
          detail: `Asset revised from v${prevVersion} to v${nextVersion}; prior approval/consent invalidated.`,
        });
      }

      // If revised, supersede any linked portal approval so Rooms & Delivery fail-closed immediately
      const linkedApprovalId = str(existing.data.consentApprovalId, 128);
      if (changed && linkedApprovalId) {
        const linkedApproval = items(clientId, "approval").find(
          (a) => a.id === linkedApprovalId && isClientFacingApproval(a),
        );
        if (linkedApproval && linkedApproval.status !== "rejected") {
          put(
            clientId,
            {
              kind: "approval",
              title: linkedApproval.title,
              status: "rejected",
              targetId: linkedApproval.targetId,
              due: linkedApproval.due,
              data: {
                ...linkedApproval.data,
                supersededByRevision: true,
                supersededAt: now,
                reason: `Superseded by asset revision v${nextVersion}; fresh client consent required.`,
              },
            },
            linkedApproval.id,
          );
        }
      }

      const saved = put(
        clientId,
        {
          kind: "case_study",
          title: input.title,
          status: changed ? "draft" : existing.status,
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            version: nextVersion,
            contentHash: nextHash,
            text: input.text,
            clientSafeText: input.text,
            quote: input.quote,
            url: input.url,
            anonymizeClient: nextAnonymize,
            audienceLabel: nextAudienceLabel,
            slides: nextSlides,
            metrics: nextMetrics,
            ...(changed
              ? {
                  staffApprovedAt: "",
                  staffApprovedBy: "",
                  staffApprovedHash: "",
                  consent: false,
                  consentStatus: hadConsentOrPending
                    ? "invalidated_by_revision"
                    : "none",
                  consentMethod: "",
                  consentApprovalId: "",
                  consentVersion: null,
                  consentVersionHash: "",
                  consentGrantedAt: "",
                  consentGrantedBy: "",
                  consentProvenance: null,
                  consentInvalidatedAt: hadConsentOrPending ? now : "",
                  consentInvalidatedReason: hadConsentOrPending
                    ? `Revised to v${nextVersion}; requires fresh staff approval and client consent.`
                    : "",
                  publishedAt: "",
                  publishedBy: "",
                }
              : {}),
            consentHistory: history.slice(-50),
            updatedBy: ctx.actor,
          },
        },
        existing.id,
      );

      audit(
        clientId,
        ctx.actor,
        `proof:update_asset:${saved.id}:v${nextVersion}${changed ? ":revised" : ""}`,
      );
      return {
        assetId: saved.id,
        revised: changed,
        version: nextVersion,
        summary: buildSummaryPayload(ctx),
      };
    }

    case "approve_asset": {
      const input = parseStrict(approveAssetSchema, payload);
      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const contentHash = assetContentHashFromItem(existing);
      const version =
        typeof existing.data.version === "number" ? existing.data.version : 1;
      const history = readConsentHistory(existing.data.consentHistory);
      history.push({
        event: "staff_approved",
        at: now,
        by: ctx.actor,
        version,
        contentHash,
        detail:
          input.reviewNote ||
          "Human staff review passed. Ready for client consent request.",
      });

      const saved = put(
        clientId,
        {
          kind: "case_study",
          title: existing.title,
          status: existing.status === "published" ? "published" : "approved",
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            contentHash,
            staffApprovedAt: now,
            staffApprovedBy: ctx.actor,
            staffApprovedHash: contentHash,
            staffReviewNote: input.reviewNote,
            consentHistory: history.slice(-50),
          },
        },
        existing.id,
      );

      audit(clientId, ctx.actor, `proof:approve_asset:${saved.id}`);
      return { assetId: saved.id, summary: buildSummaryPayload(ctx) };
    }

    case "request_consent": {
      const input = parseStrict(requestConsentSchema, payload);
      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const contentHash = assetContentHashFromItem(existing);
      const staffApprovedHash = str(existing.data.staffApprovedHash, 128);
      if (
        existing.status === "draft" ||
        !staffApprovedHash ||
        staffApprovedHash !== contentHash
      ) {
        throw new Problem(
          "Complete internal staff review on the current asset version before requesting client consent.",
          409,
        );
      }

      const assetType = readAssetType(existing.data.assetType);
      const version =
        typeof existing.data.version === "number" ? existing.data.version : 1;
      const anonymizeClient = bool(existing.data.anonymizeClient, false);
      const text = str(existing.data.text, 30_000);
      const quote = str(existing.data.quote, 1600);
      const scope =
        input.scope ?? readConsentScope(existing.data.consentScope, assetType);

      // Supersede any older pending portal consent request for this asset
      const prevApprovalId = str(existing.data.consentApprovalId, 128);
      if (prevApprovalId) {
        const prevApproval = items(clientId, "approval").find(
          (a) => a.id === prevApprovalId && isClientFacingApproval(a),
        );
        if (prevApproval && prevApproval.status === "pending") {
          put(
            clientId,
            {
              kind: "approval",
              title: prevApproval.title,
              status: "rejected",
              targetId: prevApproval.targetId,
              due: prevApproval.due,
              data: {
                ...prevApproval.data,
                supersededAt: now,
                reason: "Superseded by a newer client consent request.",
              },
            },
            prevApproval.id,
          );
        }
      }

      const approvalCopy = buildConsentApprovalCopy({
        title: existing.title,
        assetType,
        version,
        contentHash,
        anonymizeClient,
        text,
        quote,
        scope,
      });

      // Match portal.ts hashSnapshot({ kind: "copy", copy }) exact algorithm
      const snapshotHash = digest(
        JSON.stringify({ kind: "copy", copy: approvalCopy.trim() }),
      );

      const approvalItem = put(clientId, {
        kind: "approval",
        title: `Client consent (${PROOF_ASSET_LABELS[assetType]} v${version}): ${existing.title}`.slice(
          0,
          240,
        ),
        status: "pending",
        targetId: "",
        due: input.due,
        data: {
          audience: "client",
          clientVisible: true,
          internal: false,
          category: "proof_consent",
          note: input.note,
          reason: "",
          copy: approvalCopy,
          assetKind: "",
          assetId: "",
          proofAssetId: existing.id,
          proofAssetType: assetType,
          proofVersion: version,
          proofContentHash: contentHash,
          consentScope: scope,
          snapshotHash,
          snapshotTargetHash: "",
          snapshotCapturedAt: now,
          requestedBy: ctx.actor,
          requestedAt: now,
          feedback: [],
        },
      });

      let trackingTaskId = "";
      if (input.createTrackingTask) {
        const task = put(clientId, {
          kind: "task",
          title: `Follow up on client consent: ${existing.title}`.slice(0, 240),
          status: "open",
          targetId: "",
          due: input.due,
          data: {
            owner: "staff",
            note: `Portal consent request (${approvalItem.id}) sent for ${PROOF_ASSET_LABELS[assetType]} v${version}. Publish only after actual client approval via portal.`,
            outcome: "",
            proofAssetId: existing.id,
            proofApprovalId: approvalItem.id,
            createdBy: ctx.actor,
            feedback: [],
          },
        });
        trackingTaskId = task.id;
      }

      const history = readConsentHistory(existing.data.consentHistory);
      history.push({
        event: "consent_requested",
        at: now,
        by: ctx.actor,
        version,
        contentHash,
        detail: `Sent client portal consent request (${approvalItem.id}).`,
      });

      put(
        clientId,
        {
          kind: "case_study",
          title: existing.title,
          status: "approved",
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            contentHash,
            consent: false,
            consentStatus: "pending_client",
            consentMethod: "portal_client",
            consentApprovalId: approvalItem.id,
            consentRequestedAt: now,
            consentRequestedBy: ctx.actor,
            consentRequestedHash: contentHash,
            consentVersion: null,
            consentVersionHash: "",
            consentScope: scope,
            consentRevokedAt: "",
            consentRevokedBy: "",
            consentRevokedReason: "",
            consentInvalidatedAt: "",
            consentInvalidatedReason: "",
            consentHistory: history.slice(-50),
          },
        },
        existing.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "proof.consent_requested",
        summary: `Requested client portal consent for "${existing.title}" (v${version}, approval ${approvalItem.id}).`,
      });

      return {
        assetId: existing.id,
        approvalId: approvalItem.id,
        taskId: trackingTaskId,
        summary: buildSummaryPayload(ctx),
      };
    }

    case "record_external_consent": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Only an admin can attest externally documented client consent. Managers should request client consent via the client portal.",
          403,
        );
      }
      const input = parseStrict(recordExternalConsentSchema, payload);
      if (input.consentDate > todayIso()) {
        throw new Problem("Consent date cannot be in the future.", 400);
      }

      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const contentHash = assetContentHashFromItem(existing);
      const staffApprovedHash = str(existing.data.staffApprovedHash, 128);
      if (
        existing.status === "draft" ||
        !staffApprovedHash ||
        staffApprovedHash !== contentHash
      ) {
        throw new Problem(
          "Complete internal staff review on the current asset version before recording external consent.",
          409,
        );
      }

      const assetType = readAssetType(existing.data.assetType);
      const version =
        typeof existing.data.version === "number" ? existing.data.version : 1;

      const provenance: ConsentProvenance = {
        method: "admin_attested_external",
        adminAttested: true,
        attestedBy: ctx.actor,
        attestedAt: now,
        consenterName: input.consenterName,
        consenterTitle: input.consenterTitle,
        consenterEmail: input.consenterEmail,
        evidenceType: input.evidenceType,
        evidenceRef: input.evidenceRef,
        consentDate: input.consentDate,
        scope: input.scope,
        note: input.note,
      };

      const history = readConsentHistory(existing.data.consentHistory);
      history.push({
        event: "external_attested",
        at: now,
        by: ctx.actor,
        version,
        contentHash,
        detail: `Admin attested ${input.evidenceType} consent from ${input.consenterName} (${input.consenterTitle}) ref: ${input.evidenceRef.slice(0, 120)}.`,
      });

      put(
        clientId,
        {
          kind: "case_study",
          title: existing.title,
          status: existing.status === "published" ? "published" : "approved",
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            contentHash,
            consent: true,
            consentStatus: "granted",
            consentMethod: "admin_attested_external",
            consentApprovalId: "",
            consentVersion: version,
            consentVersionHash: contentHash,
            consentGrantedAt: now,
            consentGrantedBy: `${input.consenterName} (attested by ${ctx.actor})`,
            consentScope: input.scope,
            consentProvenance: provenance,
            consentRevokedAt: "",
            consentRevokedBy: "",
            consentRevokedReason: "",
            consentInvalidatedAt: "",
            consentInvalidatedReason: "",
            consentHistory: history.slice(-50),
          },
        },
        existing.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: "admin",
        action: "proof.external_consent_attested",
        summary: `Admin attested external consent (${input.evidenceType}) from ${input.consenterName} for "${existing.title}" (${PROOF_ASSET_LABELS[assetType]} v${version}).`,
      });

      return { assetId: existing.id, summary: buildSummaryPayload(ctx) };
    }

    case "publish_asset": {
      const input = parseStrict(publishAssetSchema, payload);
      const allClientItems = filterItemsForRole(items(clientId), ctx.role);
      const existing = allClientItems.find(
        (i) => i.kind === "case_study" && i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const contentHash = assetContentHashFromItem(existing);
      const staffApprovedHash = str(existing.data.staffApprovedHash, 128);
      if (
        existing.status === "draft" ||
        !staffApprovedHash ||
        staffApprovedHash !== contentHash
      ) {
        throw new Problem(
          "Draft assets cannot be published. Complete staff human review and obtain client consent first.",
          403,
        );
      }

      const liveConsent = evaluateLiveConsent(
        clientId,
        existing,
        allClientItems,
        ctx.campaign,
      );
      if (!liveConsent.valid || !liveConsent.provenance) {
        throw new Problem(
          `Cannot publish without valid client consent for the exact current version: ${liveConsent.reason}`,
          403,
        );
      }

      const assetType = readAssetType(existing.data.assetType);
      const anonymizeClient = bool(existing.data.anonymizeClient, false);
      const quote = str(existing.data.quote, 1600);
      assertConsentScopeAllowsAsset(
        { anonymizeClient, quote, assetType },
        liveConsent.scope,
      );

      const nextUrl =
        input.url !== undefined ? input.url : str(existing.data.url, 500);
      // Note: changing URL changes contentHash, so disallow adding a different URL at publish time
      if (nextUrl !== str(existing.data.url, 500)) {
        throw new Problem(
          "Updating the public URL modifies the asset version. Save the URL edit first and obtain client consent for the revised version.",
          409,
        );
      }

      const version =
        typeof existing.data.version === "number" ? existing.data.version : 1;
      const history = readConsentHistory(existing.data.consentHistory);
      if (
        liveConsent.method === "portal_client" &&
        !history.some(
          (h) =>
            h.event === "portal_granted" &&
            h.contentHash === contentHash &&
            h.at === liveConsent.grantedAt,
        )
      ) {
        history.push({
          event: "portal_granted",
          at: liveConsent.grantedAt || now,
          by: liveConsent.grantedBy,
          version,
          contentHash,
          detail: liveConsent.reason,
        });
      }
      history.push({
        event: "published",
        at: now,
        by: ctx.actor,
        version,
        contentHash,
        detail: `Published with verified ${liveConsent.method} consent.`,
      });

      const saved = put(
        clientId,
        {
          kind: "case_study",
          title: existing.title,
          status: "published",
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            contentHash,
            consent: true,
            consentStatus: "granted",
            consentMethod: liveConsent.method,
            consentApprovalId: liveConsent.approvalId,
            consentVersion: version,
            consentVersionHash: contentHash,
            consentGrantedAt: liveConsent.grantedAt,
            consentGrantedBy: liveConsent.grantedBy,
            consentScope: liveConsent.scope,
            consentProvenance: liveConsent.provenance,
            publishedAt: now,
            publishedBy: ctx.actor,
            consentHistory: history.slice(-50),
          },
        },
        existing.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "proof.published",
        summary: `Published "${saved.title}" (v${version}) with verified ${liveConsent.method} consent.`,
      });

      return { assetId: saved.id, summary: buildSummaryPayload(ctx) };
    }

    case "revoke_consent": {
      const input = parseStrict(revokeConsentSchema, payload);
      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      const contentHash = assetContentHashFromItem(existing);
      const version =
        typeof existing.data.version === "number" ? existing.data.version : 1;
      const linkedApprovalId = str(existing.data.consentApprovalId, 128);

      // Immediately flip linked portal approval to rejected + consentRevokedAt so Rooms & Delivery fail-closed
      if (linkedApprovalId) {
        const linkedApproval = items(clientId, "approval").find(
          (a) => a.id === linkedApprovalId && isClientFacingApproval(a),
        );
        if (linkedApproval) {
          put(
            clientId,
            {
              kind: "approval",
              title: linkedApproval.title,
              status: "rejected",
              targetId: linkedApproval.targetId,
              due: linkedApproval.due,
              data: {
                ...linkedApproval.data,
                consentRevokedAt: now,
                consentRevokedBy: ctx.actor,
                reason: `Consent revoked: ${input.reason}`,
              },
            },
            linkedApproval.id,
          );
        }
      }

      const history = readConsentHistory(existing.data.consentHistory);
      history.push({
        event: "revoked",
        at: now,
        by: ctx.actor,
        version,
        contentHash,
        detail: input.reason,
      });

      put(
        clientId,
        {
          kind: "case_study",
          title: existing.title,
          status: "draft",
          targetId: existing.targetId,
          due: existing.due,
          data: {
            ...existing.data,
            consent: false,
            consentStatus: "revoked",
            consentVersionHash: "",
            consentRevokedAt: now,
            consentRevokedBy: ctx.actor,
            consentRevokedReason: input.reason,
            publishedAt: "",
            publishedBy: "",
            consentHistory: history.slice(-50),
          },
        },
        existing.id,
      );

      // Create follow-up staff task to remove any externally shared copies / verify room takedown
      const task = put(clientId, {
        kind: "task",
        title: `Consent revoked — verify external takedown: ${existing.title}`.slice(
          0,
          240,
        ),
        status: "open",
        targetId: "",
        due: todayIso(),
        data: {
          owner: "staff",
          note: `Consent was revoked by ${ctx.actor} on ${todayIso()} (Reason: ${input.reason}). Asset unpublished automatically and buyer rooms fail-closed; confirm any external LinkedIn/PDF copies are removed.`,
          outcome: "",
          proofAssetId: existing.id,
          createdBy: ctx.actor,
          feedback: [],
        },
      });

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "proof.consent_revoked",
        summary: `Revoked consent & unpublished "${existing.title}": ${input.reason.slice(0, 180)}`,
      });

      return {
        assetId: existing.id,
        takedownTaskId: task.id,
        summary: buildSummaryPayload(ctx),
      };
    }

    case "export_asset": {
      const input = parseStrict(exportAssetSchema, payload);
      const allClientItems = filterItemsForRole(items(clientId), ctx.role);
      const existing = allClientItems.find(
        (i) => i.kind === "case_study" && i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }

      if (existing.status !== "published") {
        throw new Problem(
          "Only published assets with verified client consent can be exported. Drafts cannot be exported externally.",
          403,
        );
      }

      const view = mapAssetView(clientId, existing, allClientItems, ctx.campaign);
      if (!view.liveConsent.valid || !view.liveConsent.provenance) {
        throw new Problem(
          `Export blocked — client consent is not valid for the current asset version: ${view.liveConsent.reason}`,
          403,
        );
      }

      assertConsentScopeAllowsAsset(
        {
          anonymizeClient: view.anonymizeClient,
          quote: view.quote,
          assetType: view.assetType,
        },
        view.liveConsent.scope,
      );

      const clientLabel = view.anonymizeClient
        ? view.audienceLabel
        : campaignDisplayName(ctx.campaign);
      const slug = view.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 50) || "proof-asset";

      let filename = `${slug}.md`;
      let mimeType = "text/markdown; charset=utf-8";
      let content = view.text;

      if (input.format === "slides_json") {
        filename = `${slug}-slides.json`;
        mimeType = "application/json; charset=utf-8";
        content = JSON.stringify(
          {
            title: view.title,
            clientLabel,
            version: view.version,
            contentHash: view.contentHash,
            slides: view.slides,
            metrics: view.metrics,
            evidence: view.evidence,
            consentProvenance: {
              method: view.liveConsent.method,
              grantedAt: view.liveConsent.grantedAt,
              grantedBy: view.liveConsent.grantedBy,
            },
          },
          null,
          2,
        );
      } else if (input.format === "slides_html") {
        filename = `${slug}-deck.html`;
        mimeType = "text/html; charset=utf-8";
        content = renderSlidesHtml(view, clientLabel);
      } else if (input.format === "social_copy" || input.format === "plain_text") {
        filename = `${slug}.txt`;
        mimeType = "text/plain; charset=utf-8";
        content = view.text
          .replace(/^#+\s*/gm, "")
          .replace(/\*\*(.*?)\*\*/g, "$1")
          .replace(/_(.*?)_/g, "$1");
      } else {
        content = [
          view.text,
          "",
          "---",
          `Consent provenance: ${view.liveConsent.method} · Granted ${isoDateOnly(view.liveConsent.grantedAt)} by ${view.liveConsent.grantedBy} · Version v${view.version} (${view.contentHash.slice(0, 12)})`,
        ].join("\n");
      }

      audit(
        clientId,
        ctx.actor,
        `proof:export_asset:${existing.id}:${input.format}`,
      );
      return {
        export: {
          filename,
          mimeType,
          format: input.format,
          content,
          version: view.version,
          contentHash: view.contentHash,
          consentMethod: view.liveConsent.method,
          consentGrantedAt: view.liveConsent.grantedAt,
        },
      };
    }

    case "export_portfolio": {
      const input = parseStrict(exportPortfolioSchema, payload);
      const cards = buildScopedPortfolio(ctx);
      if (cards.length === 0) {
        throw new Problem(
          "No published, validly consented proof assets are available to export in your authorized portfolio.",
          400,
        );
      }
      if (input.format === "json") {
        return {
          export: {
            filename: `marvoz-proof-portfolio-${todayIso()}.json`,
            mimeType: "application/json; charset=utf-8",
            content: JSON.stringify(
              { generatedAt: now, count: cards.length, items: cards },
              null,
              2,
            ),
          },
        };
      }
      const md = [
        `# Marvoz Consented Proof Portfolio (${todayIso()})`,
        `Includes ${cards.length} published, client-consented asset${cards.length === 1 ? "" : "s"}.`,
        "",
        ...cards.flatMap((c) => [
          `## ${c.title}`,
          `**Client:** ${c.clientLabel} · **Type:** ${PROOF_ASSET_LABELS[c.assetType]} · **Published:** ${isoDateOnly(c.publishedAt)}`,
          c.summary,
          ...(c.quote ? [`> "${c.quote}"`] : []),
          ...(c.url ? [`Public link: ${c.url}`] : []),
          "",
        ]),
      ].join("\n");
      audit(clientId, ctx.actor, `proof:export_portfolio:${cards.length}`);
      return {
        export: {
          filename: `marvoz-proof-portfolio-${todayIso()}.md`,
          mimeType: "text/markdown; charset=utf-8",
          content: md,
        },
      };
    }

    case "export_benchmarks": {
      const input = parseStrict(exportBenchmarksSchema, payload);
      const benchmarks = buildAnonymizedBenchmarks(ctx);
      if (benchmarks.suppressed) {
        throw new Problem(benchmarks.suppressionReason, 400);
      }
      if (input.format === "json") {
        return {
          export: {
            filename: `marvoz-anonymized-benchmarks-${todayIso()}.json`,
            mimeType: "application/json; charset=utf-8",
            content: JSON.stringify(
              { generatedAt: now, ...benchmarks },
              null,
              2,
            ),
          },
        };
      }
      const md = [
        `# Marvoz Anonymized GTM Benchmarks (${todayIso()})`,
        benchmarks.scopeNote,
        `Cohort size: ${benchmarks.eligibleCohortCount} engagements (minimum threshold: ${benchmarks.minCohortThreshold}).`,
        "",
        "| Metric | Sample Size | Median | Mean | Status |",
        "| --- | --- | --- | --- | --- |",
        ...benchmarks.metrics.map(
          (m) =>
            `| ${m.label} | ${m.sampleSize} | ${m.suppressed ? "Suppressed" : `${m.median} ${m.unit}`} | ${m.suppressed ? "Suppressed" : `${m.mean} ${m.unit}`} | ${m.note} |`,
        ),
      ].join("\n");
      audit(clientId, ctx.actor, `proof:export_benchmarks:${benchmarks.eligibleCohortCount}`);
      return {
        export: {
          filename: `marvoz-anonymized-benchmarks-${todayIso()}.md`,
          mimeType: "text/markdown; charset=utf-8",
          content: md,
        },
      };
    }

    case "delete_asset": {
      const input = parseStrict(deleteAssetSchema, payload);
      const existing = items(clientId, "case_study").find(
        (i) => i.id === input.id,
      );
      if (!existing) {
        throw new Problem("Proof asset not found for this engagement.", 404);
      }
      if (existing.status === "published") {
        throw new Problem(
          "Published assets cannot be deleted directly. Revoke consent first so audit provenance and live takedown checks are recorded.",
          409,
        );
      }
      remove(clientId, "case_study", existing.id);
      audit(clientId, ctx.actor, `proof:delete_asset:${existing.id}`);
      return { deleted: existing.id, summary: buildSummaryPayload(ctx) };
    }

    case "milestone_action": {
      const input = parseStrict(milestoneActionSchema, payload);
      const { actuals, baseline, evidencePool, safeItems } =
        computeEngagementEvidence(ctx.campaign, ctx.role);
      const milestones = computeMilestoneSuggestions(
        actuals,
        baseline,
        evidencePool,
        safeItems,
      );
      const targetMilestone = milestones.find(
        (m) => m.milestoneKey === input.milestoneKey,
      );

      if (input.mode === "create_task") {
        if (!targetMilestone) {
          throw new Problem("Milestone suggestion is not currently active.", 404);
        }
        const task = put(clientId, {
          kind: "task",
          title: `Proof milestone: ${targetMilestone.title}`.slice(0, 240),
          status: "open",
          targetId: "",
          due: input.due,
          data: {
            owner: "staff",
            note: `${targetMilestone.reason} Recommended asset: ${PROOF_ASSET_LABELS[targetMilestone.suggestedAssetType]}.`,
            outcome: "",
            proofMilestoneKey: targetMilestone.milestoneKey,
            createdBy: ctx.actor,
            feedback: [],
          },
        });
        audit(
          clientId,
          ctx.actor,
          `proof:milestone_task:${targetMilestone.milestoneKey}:${task.id}`,
        );
        return { taskId: task.id, summary: buildSummaryPayload(ctx) };
      }

      const stateItem = items(clientId, "proof_milestone_state")[0];
      const currentDismissed = new Set<string>(
        Array.isArray(stateItem?.data.dismissedKeys)
          ? (stateItem!.data.dismissedKeys as unknown[]).filter(
              (k): k is string => typeof k === "string",
            )
          : [],
      );
      if (input.mode === "dismiss") currentDismissed.add(input.milestoneKey);
      else currentDismissed.delete(input.milestoneKey);

      put(
        clientId,
        {
          kind: "proof_milestone_state",
          title: "Proof milestone preferences",
          status: "active",
          targetId: "",
          due: "",
          data: {
            dismissedKeys: Array.from(currentDismissed),
            updatedBy: ctx.actor,
          },
        },
        stateItem?.id,
      );

      audit(
        clientId,
        ctx.actor,
        `proof:milestone_${input.mode}:${input.milestoneKey}`,
      );
      return { summary: buildSummaryPayload(ctx) };
    }

    case "save_referral_partner": {
      const input = parseStrict(saveReferralPartnerSchema, payload);
      if (input.qualifiedIntros > input.warmIntrosMade) {
        throw new Problem(
          "Qualified intros cannot exceed total warm intros made.",
          400,
        );
      }
      if (input.convertedDeals > input.warmIntrosMade) {
        throw new Problem(
          "Converted deals cannot exceed total warm intros made.",
          400,
        );
      }
      if (input.linkedDraftId) {
        const draftExists = items(clientId, "case_study").some(
          (i) => i.id === input.linkedDraftId,
        );
        if (!draftExists) {
          throw new Problem(
            "Linked referral draft does not belong to this engagement.",
            400,
          );
        }
      }
      const existing = input.id
        ? items(clientId, "referral_partner").find((p) => p.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Referral partner not found for this engagement.", 404);
      }

      const saved = put(
        clientId,
        {
          kind: "referral_partner",
          title: `${input.partnerName} (${input.company})`.slice(0, 240),
          status: input.status,
          targetId: "",
          due: input.due,
          data: {
            partnerName: input.partnerName,
            company: input.company,
            role: input.role,
            email: input.email,
            relationshipType: input.relationshipType,
            warmIntrosMade: input.warmIntrosMade,
            qualifiedIntros: input.qualifiedIntros,
            convertedDeals: input.convertedDeals,
            commissionOrTermNote: input.commissionOrTermNote,
            linkedDraftId: input.linkedDraftId,
            nextStep: input.nextStep,
            notes: input.notes,
            createdBy: existing ? str(existing.data.createdBy, 120) : ctx.actor,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      let taskId = "";
      if (input.createTask && input.nextStep) {
        const task = put(clientId, {
          kind: "task",
          title: `Referral partner follow-up: ${input.partnerName}`.slice(0, 240),
          status: "open",
          targetId: "",
          due: input.due,
          data: {
            owner: "staff",
            note: `${input.partnerName} (${input.company}): ${input.nextStep}`,
            outcome: "",
            referralPartnerId: saved.id,
            createdBy: ctx.actor,
            feedback: [],
          },
        });
        taskId = task.id;
      }

      audit(
        clientId,
        ctx.actor,
        `proof:save_referral_partner:${saved.id}:${input.status}`,
      );
      return { partnerId: saved.id, taskId, summary: buildSummaryPayload(ctx) };
    }

    case "delete_referral_partner": {
      const input = parseStrict(deleteReferralPartnerSchema, payload);
      const existing = items(clientId, "referral_partner").find(
        (p) => p.id === input.id,
      );
      if (!existing) {
        throw new Problem("Referral partner not found for this engagement.", 404);
      }
      remove(clientId, "referral_partner", existing.id);
      audit(clientId, ctx.actor, `proof:delete_referral_partner:${existing.id}`);
      return { deleted: existing.id, summary: buildSummaryPayload(ctx) };
    }

    default:
      throw new Problem(`Unknown proof action '${action}'.`, 400);
  }
}
