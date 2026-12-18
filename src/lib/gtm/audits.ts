import { z } from "zod";
import { db, setting } from "@/lib/db";
import { AiUnavailable, generate } from "@/lib/gemini";
import { extractRootDomain } from "@/lib/analyzers/resolve";
import {
  sourceDomain,
  type Launch,
  type Target,
} from "@/lib/sales/campaign";
import { plan as salesPlan } from "@/lib/sales/meter";
import { barriers, type Dataset, type Fact } from "@/lib/sales/model";
import type {
  CompetitorSummary,
  FullReport,
  WebsiteInfoResult,
} from "@/lib/types";
import { growthLabId } from "./lab";
import type { Context, Item, Mode } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
} from "./store";

// ============================================================================
// Types
// ============================================================================

export type AuditDimensionKey =
  | "segmentsGeographies"
  | "proofTrust"
  | "buyerObjections"
  | "conversionFunnel"
  | "nurtureRecovery"
  | "partnerships";

export type DimensionStatus = "evidenced" | "partial" | "abstained";

export type EvidenceCategory =
  | "segments_geographies"
  | "proof_trust"
  | "objections"
  | "conversion_funnel"
  | "nurture_recovery"
  | "partnerships"
  | "commercial_context";

export type SuppliedEvidence = {
  id: string;
  category: EvidenceCategory;
  title: string;
  detail: string;
  source: string;
  url: string;
  observedAt: string;
};

export type AuditSource = {
  id: string;
  type:
    | "digital_audit"
    | "competitor_benchmark"
    | "sales_research"
    | "lab_research_table"
    | "lab_opportunity"
    | "lab_target"
    | "supplied_evidence";
  label: string;
  url?: string;
  observedAt?: string;
};

export type FindingPoint = {
  title: string;
  detail: string;
  severity: "high" | "medium" | "low";
  sources: string[];
};

export type OpportunityPoint = {
  title: string;
  detail: string;
  sources: string[];
};

export type DimensionAnalysis = {
  key: AuditDimensionKey;
  label: string;
  status: DimensionStatus;
  summary: string;
  gaps: FindingPoint[];
  opportunities: OpportunityPoint[];
  sources: string[];
};

export type AuditFindings = Record<AuditDimensionKey, DimensionAnalysis>;

export type CompetitorBenchmarkSnapshot = {
  competitorCount: number;
  targetScore: number | null;
  targetGrade: string;
  avgCompetitorScore: number | null;
  capabilityGaps: string[];
  competitors: Array<{
    companyName: string;
    domain: string;
    overallScore: number;
    grade: string;
    highlights: string[];
    advantages: string[];
  }>;
};

export type RoadmapPhase = "days_1_30" | "days_31_60" | "days_61_90";

export type RoadmapAction = {
  id: string;
  phase: RoadmapPhase;
  title: string;
  category: string;
  owner: "marvoz" | "client" | "joint";
  rationale: string;
  expectedOutcome: string;
  sources: string[];
};

export type ServiceRecommendation = {
  mode: Mode;
  headline: string;
  rationale: string;
  scopeModules: string[];
  bookingUrl: string;
  bookingCtaLabel: string;
};

export type ScenarioCurrency = "INR" | "USD";

export type ScenarioAssumptions = {
  currency: ScenarioCurrency;
  monthlyTrafficOrReach: number;
  currentLeadRatePct: number;
  leadToQualifiedPct: number;
  qualifiedToWonPct: number;
  avgDealValue: number;
  recoveryLiftPct: number;
  nurtureRecoveryDealsPerQuarter: number;
  outboundMeetingsPerMonth: number;
  assumptionsNote: string;
};

export type ScenarioCase = {
  key: "conservative" | "base" | "upside";
  label: string;
  multiplier: number;
  baselineMonthlyQualified: number;
  incrementalMonthlyQualified: number;
  funnelIncrementalMonthlyPipeline: number;
  outboundIncrementalMonthlyPipeline: number;
  nurtureQuarterlyRevenue: number;
  incrementalQuarterlyRevenue: number;
  incrementalAnnualRevenue: number;
};

export type SensitivityCell = {
  liftPct: number;
  dealValue: number;
  incrementalAnnualRevenue: number;
};

export type ScenarioOutput = {
  isVerifiedLoss: false;
  disclaimer: string;
  cases: ScenarioCase[];
  sensitivityMatrix: {
    liftStepsPct: number[];
    dealValueSteps: number[];
    rows: Array<{ liftPct: number; cells: SensitivityCell[] }>;
  };
};

export type PricingHandoff = {
  auditId: string;
  targetId: string;
  recommendedMode: Mode;
  scopeSummary: string;
  scenarioSummary: string;
  notes: string;
  handedOffAt: string;
  handedOffBy: string;
};

export type GrowthAuditData = {
  text: string;
  evidence: string[];
  company: string;
  domain: string;
  matchedReportId: string;
  matchedReportDate: string;
  matchedReportScore: number | null;
  matchedReportGrade: string;
  hasSalesResearch: boolean;
  researchFactCount: number;
  labResearchRowCount: number;
  competitorCount: number;
  connectedOpportunityIds: string[];
  suppliedEvidence: SuppliedEvidence[];
  sources: AuditSource[];
  findings: AuditFindings;
  competitorBenchmark: CompetitorBenchmarkSnapshot;
  roadmap: RoadmapAction[];
  recommendation: ServiceRecommendation;
  financialScenario: {
    assumptions: ScenarioAssumptions;
    results: ScenarioOutput;
    disclaimer: string;
  };
  internalNotes: string;
  approvedAt: string;
  approvedBy: string;
  pricingHandoff: PricingHandoff | null;
  updatedBy: string;
  aiPolishedAt: string;
};

export type MatchedReportSummary = {
  id: string;
  createdAt: string;
  domain: string;
  companyName: string;
  overallScore: number;
  grade: string;
  competitorCount: number;
  hasSalesResearch: boolean;
};

export type LabOpportunityOption = {
  id: string;
  kind: "opportunity" | "opportunity_dna";
  targetId: string;
  title: string;
  status: string;
  type: string;
  region: string;
  sector: string;
  summary: string;
  sourceUrl: string;
  suggestedForTarget: boolean;
};

export type AuditTargetSummary = {
  id: string;
  company: string;
  source: string;
  domain: string;
  review: Target["review"];
  buyer: string;
  angle: string;
  project: string;
  acquisition: {
    status: string;
    score: number | null;
    service: string;
    reasons: string[];
  } | null;
  matchedReports: MatchedReportSummary[];
  labResearchRowCount: number;
  auditCount: number;
  latestAuditId: string;
  latestAuditStatus: string;
};

export type AuditsSummaryResult = {
  labId: string;
  role: "admin" | "manager";
  bookingDefault: string;
  targets: AuditTargetSummary[];
  opportunities: LabOpportunityOption[];
  audits: Item[];
};

// ============================================================================
// Constants & Zod Schemas
// ============================================================================

export const SCENARIO_DISCLAIMER =
  "Illustrative planning estimate based on editable assumptions — NOT verified financial losses, audited funnel metrics, or guaranteed revenue. Confirm baseline traffic, conversion rates, and deal values directly with the prospect.";

const EVIDENCE_CATEGORIES = [
  "segments_geographies",
  "proof_trust",
  "objections",
  "conversion_funnel",
  "nurture_recovery",
  "partnerships",
  "commercial_context",
] as const;

const ROADMAP_PHASES = ["days_1_30", "days_31_60", "days_61_90"] as const;

const httpsUrlOrEmpty = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .max(500)
    .pipe(z.url({ protocol: /^https$/ })),
]);

const suppliedEvidenceSchema = z.strictObject({
  id: z.string().trim().min(1).max(80).optional(),
  category: z.enum(EVIDENCE_CATEGORIES),
  title: z.string().trim().min(1).max(160),
  detail: z.string().trim().min(1).max(1200),
  source: z.string().trim().min(1).max(200),
  url: httpsUrlOrEmpty.default(""),
  observedAt: z.string().trim().max(40).default(""),
});

const scenarioAssumptionsSchema = z.strictObject({
  currency: z.enum(["INR", "USD"]).default("INR"),
  monthlyTrafficOrReach: z.number().finite().min(0).max(10_000_000),
  currentLeadRatePct: z.number().finite().min(0).max(100),
  leadToQualifiedPct: z.number().finite().min(0).max(100),
  qualifiedToWonPct: z.number().finite().min(0).max(100),
  avgDealValue: z.number().finite().min(0).max(1_000_000_000),
  recoveryLiftPct: z.number().finite().min(0).max(300),
  nurtureRecoveryDealsPerQuarter: z.number().finite().min(0).max(500),
  outboundMeetingsPerMonth: z.number().finite().min(0).max(500),
  assumptionsNote: z.string().trim().max(600).default(""),
});

const roadmapActionSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  phase: z.enum(ROADMAP_PHASES),
  title: z.string().trim().min(1).max(180),
  category: z.string().trim().min(1).max(80),
  owner: z.enum(["marvoz", "client", "joint"]),
  rationale: z.string().trim().min(1).max(600),
  expectedOutcome: z.string().trim().min(1).max(400),
  sources: z.array(z.string().trim().min(1).max(240)).max(12),
});

const serviceRecommendationSchema = z.strictObject({
  mode: z.enum(["managed", "assisted"]),
  headline: z.string().trim().min(1).max(200),
  rationale: z.string().trim().min(1).max(1000),
  scopeModules: z.array(z.string().trim().min(1).max(160)).max(12),
  bookingUrl: httpsUrlOrEmpty.default(""),
  bookingCtaLabel: z.string().trim().min(1).max(120).default("Book a 20-minute walkthrough"),
});

const summaryPayloadSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional(),
});

const generatePayloadSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  targetId: z.string().trim().min(1).max(128),
  reportId: z.string().trim().max(128).optional(),
  opportunityIds: z.array(z.string().trim().min(1).max(128)).max(30).default([]),
  suppliedEvidence: z.array(suppliedEvidenceSchema).max(40).default([]),
  currency: z.enum(["INR", "USD"]).default("INR"),
  bookingUrl: httpsUrlOrEmpty.optional(),
  bookingCtaLabel: z.string().trim().max(120).optional(),
  internalNotes: z.string().trim().max(4000).optional(),
});

const savePayloadSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(240).optional(),
  text: z.string().trim().min(1).max(60_000).optional(),
  evidence: z.array(z.string().trim().min(1).max(400)).max(80).optional(),
  suppliedEvidence: z.array(suppliedEvidenceSchema).max(40).optional(),
  opportunityIds: z.array(z.string().trim().min(1).max(128)).max(30).optional(),
  roadmap: z.array(roadmapActionSchema).max(24).optional(),
  recommendation: serviceRecommendationSchema.optional(),
  assumptions: scenarioAssumptionsSchema.optional(),
  internalNotes: z.string().trim().max(4000).optional(),
  regenerateText: z.boolean().optional(),
  reanalyze: z.boolean().optional(),
});

const approvePayloadSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  bookingUrl: httpsUrlOrEmpty.optional(),
  bookingCtaLabel: z.string().trim().min(1).max(120).optional(),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const handoffPricingSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  recommendedMode: z.enum(["managed", "assisted"]).optional(),
  scopeSummary: z.string().trim().max(1200).optional(),
  notes: z.string().trim().max(1500).optional(),
});

const polishAiSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  focus: z.string().trim().max(400).optional(),
});

// ============================================================================
// Helpers
// ============================================================================

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(`${path}${issue?.message || "Invalid input."}`, 400);
  }
  return parsed.data;
}

function assertGrowthLab(ctx: Context): string {
  const labId = growthLabId();
  if (ctx.campaign.id !== labId) {
    throw new Problem(
      "Growth audits are available only inside Marvoz Growth Lab.",
      403,
    );
  }
  return labId;
}

function targetRootDomain(target: Pick<Target, "source">): string {
  const host = sourceDomain(target.source);
  return host ? extractRootDomain(host).toLowerCase() : "";
}

function safeHttps(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const parsed = httpsUrlOrEmpty.safeParse(trimmed);
  return parsed.success ? parsed.data : "";
}

function defaultBookingUrl(): string {
  const fromPlan = safeHttps(salesPlan().booking);
  if (fromPlan) return fromPlan;
  const launch = setting<Partial<Launch>>("campaign:launch");
  return safeHttps(launch?.booking);
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : fallback;
}

function strArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim());
}

function dedupeStrings(values: string[], max = 60): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

function formatMoney(amount: number, currency: ScenarioCurrency): string {
  const rounded = Math.round(amount);
  if (currency === "USD") {
    return `$${rounded.toLocaleString("en-US")}`;
  }
  return `₹${rounded.toLocaleString("en-IN")}`;
}

function formatDate(iso: string): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

// ============================================================================
// Scoped Evidence Readers (Zero Cross-Client Leakage)
// ============================================================================

function listMatchedReportsForDomain(rootDomain: string): MatchedReportSummary[] {
  if (!rootDomain) return [];
  const rows = db()
    .prepare(
      `SELECT r.id, r.created AS createdAt,
        json_extract(r.body, '$.target.domain') AS domain,
        json_extract(r.body, '$.target.companyName') AS companyName,
        json_extract(r.body, '$.scoring.overallScore') AS overallScore,
        json_extract(r.body, '$.scoring.grade') AS grade,
        json_array_length(r.body, '$.competitors') AS competitorCount,
        EXISTS(
          SELECT 1 FROM private_research pr
          WHERE (pr.report = r.id OR lower(pr.domain) = lower(r.domain))
            AND pr.state = 'ready' AND pr.body IS NOT NULL
        ) AS hasSalesResearch
       FROM reports r
       WHERE lower(r.domain) = ?
       ORDER BY r.created DESC
       LIMIT 10`,
    )
    .all(rootDomain.toLowerCase()) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: String(row.id),
    createdAt: String(row.createdAt ?? ""),
    domain: String(row.domain ?? rootDomain),
    companyName: String(row.companyName ?? ""),
    overallScore: Number(row.overallScore ?? 0),
    grade: String(row.grade ?? ""),
    competitorCount: Number(row.competitorCount ?? 0),
    hasSalesResearch: Boolean(row.hasSalesResearch),
  }));
}

function loadMatchedReport(
  rootDomain: string,
  requestedReportId?: string,
): FullReport | null {
  if (!rootDomain) return null;
  const sql = db();
  if (requestedReportId) {
    const row = sql
      .prepare("SELECT domain, body FROM reports WHERE id = ? LIMIT 1")
      .get(requestedReportId) as { domain?: string; body?: string } | undefined;
    if (!row?.body) {
      throw new Problem("Selected digital audit report was not found.", 404);
    }
    const reportDomain = String(row.domain || "").toLowerCase();
    if (reportDomain !== rootDomain.toLowerCase()) {
      throw new Problem(
        "Selected digital audit report does not match this target's domain.",
        400,
      );
    }
    return JSON.parse(String(row.body)) as FullReport;
  }

  const latest = sql
    .prepare(
      "SELECT body FROM reports WHERE lower(domain) = ? ORDER BY created DESC LIMIT 1",
    )
    .get(rootDomain.toLowerCase()) as { body?: string } | undefined;
  if (!latest?.body) return null;
  try {
    return JSON.parse(String(latest.body)) as FullReport;
  } catch {
    return null;
  }
}

function loadSalesResearch(
  rootDomain: string,
  reportId?: string,
): { dataset: Dataset; sourceReportId: string } | null {
  if (!rootDomain) return null;
  const sql = db();
  let row: { report?: string; body?: string } | undefined;
  if (reportId) {
    row = sql
      .prepare(
        "SELECT report, body FROM private_research WHERE report = ? AND state = 'ready' AND body IS NOT NULL LIMIT 1",
      )
      .get(reportId) as { report?: string; body?: string } | undefined;
  }
  if (!row?.body) {
    row = sql
      .prepare(
        "SELECT report, body FROM private_research WHERE lower(domain) = ? AND state = 'ready' AND body IS NOT NULL ORDER BY updated DESC LIMIT 1",
      )
      .get(rootDomain.toLowerCase()) as
      | { report?: string; body?: string }
      | undefined;
  }
  if (!row?.body) return null;
  try {
    const parsed = JSON.parse(String(row.body)) as Dataset;
    if (!Array.isArray(parsed.facts)) return null;
    return { dataset: parsed, sourceReportId: String(row.report ?? "") };
  } catch {
    return null;
  }
}

type LabResearchNote = {
  tableName: string;
  columnLabel: string;
  value: string;
  sources: string[];
  updatedAt: string;
};

function loadLabResearchRows(
  labClientId: string,
  rootDomain: string,
): LabResearchNote[] {
  if (!rootDomain) return [];
  const rows = db()
    .prepare(
      `SELECT r.cells, r.updated_at, t.name AS table_name, t.body AS table_body
       FROM research_rows r
       JOIN research_tables t ON t.id = r.table_id
       WHERE t.client_id = ? AND lower(r.domain) = ?
       ORDER BY r.updated_at DESC
       LIMIT 6`,
    )
    .all(labClientId, rootDomain.toLowerCase()) as Array<{
    cells: string;
    updated_at: number;
    table_name: string;
    table_body: string;
  }>;

  const notes: LabResearchNote[] = [];
  for (const row of rows) {
    let colLabels = new Map<string, string>();
    try {
      const tb = JSON.parse(row.table_body) as {
        columns?: Array<{ id?: string; key?: string; label?: string }>;
      };
      for (const c of tb.columns ?? []) {
        if (c.id && c.label) colLabels.set(c.id, c.label);
        if (c.key && c.label) colLabels.set(c.key, c.label);
      }
    } catch {
      colLabels = new Map();
    }
    try {
      const cells = JSON.parse(row.cells) as Record<
        string,
        { value?: unknown; state?: string; sources?: Array<{ url?: string }> }
      >;
      for (const [colId, cell] of Object.entries(cells)) {
        if (!cell || cell.state === "error") continue;
        const val =
          typeof cell.value === "string"
            ? cell.value.trim()
            : typeof cell.value === "number" || typeof cell.value === "boolean"
              ? String(cell.value)
              : "";
        if (!val) continue;
        const urls = Array.isArray(cell.sources)
          ? cell.sources
              .map((s) => safeHttps(s?.url))
              .filter((u): u is string => Boolean(u))
          : [];
        notes.push({
          tableName: row.table_name,
          columnLabel: colLabels.get(colId) || colId,
          value: val.slice(0, 500),
          sources: urls,
          updatedAt: row.updated_at
            ? new Date(row.updated_at).toISOString().slice(0, 10)
            : "",
        });
      }
    } catch {
      continue;
    }
  }
  return notes.slice(0, 24);
}

function countLabResearchRows(labClientId: string, rootDomain: string): number {
  if (!rootDomain) return 0;
  const row = db()
    .prepare(
      `SELECT count(*) AS n
       FROM research_rows r
       JOIN research_tables t ON t.id = r.table_id
       WHERE t.client_id = ? AND lower(r.domain) = ?`,
    )
    .get(labClientId, rootDomain.toLowerCase()) as { n?: number } | undefined;
  return Number(row?.n ?? 0);
}

function mapLabOpportunity(
  item: Item,
  target?: Target,
  targetDomain?: string,
): LabOpportunityOption {
  const d = item.data;
  const title = item.title;
  const type =
    item.kind === "opportunity_dna"
      ? "opportunity_dna"
      : str(d.type, "opportunity");
  const region = str(d.region, str(d.geography));
  const sector = str(d.sector, str(d.industry));
  const summary =
    str(d.summary) ||
    str(d.hypothesis) ||
    str(d.text).slice(0, 280) ||
    str(d.next);
  const sourceUrl = safeHttps(d.sourceUrl || d.url);

  let suggestedForTarget = false;
  if (target) {
    if (item.targetId && item.targetId === target.id) {
      suggestedForTarget = true;
    } else {
      const hay = `${title} ${summary} ${str(d.company)} ${str(d.domain)} ${sourceUrl}`.toLowerCase();
      if (targetDomain && hay.includes(targetDomain.toLowerCase())) {
        suggestedForTarget = true;
      } else if (
        target.company.trim().length >= 4 &&
        hay.includes(target.company.trim().toLowerCase())
      ) {
        suggestedForTarget = true;
      }
    }
  }

  return {
    id: item.id,
    kind: item.kind === "opportunity_dna" ? "opportunity_dna" : "opportunity",
    targetId: item.targetId,
    title,
    status: item.status || "new",
    type,
    region,
    sector,
    summary,
    sourceUrl,
    suggestedForTarget,
  };
}

// ============================================================================
// Interactive Financial & Sensitivity Scenario Engine (Assumptions Only)
// ============================================================================

export function defaultAssumptionsForTarget(
  report: FullReport | null,
  currency: ScenarioCurrency,
): ScenarioAssumptions {
  const defaultDealUsd = report?.scoring?.pipelineLeak?.defaultDealSizeUsd || 5000;
  const avgDealValue =
    currency === "USD"
      ? Math.max(1000, Math.round(defaultDealUsd))
      : Math.max(100_000, Math.round(defaultDealUsd * 84));
  const monthlyTraffic =
    report?.scoring?.pipelineLeak?.defaultMonthlyVisitors || 2000;
  const dragPct = report?.scoring?.pipelineLeak?.estimatedConversionDragPct ?? 0;
  const recoveryLiftPct = dragPct > 0 ? Math.min(60, Math.max(15, Math.round(dragPct))) : 25;

  return {
    currency,
    monthlyTrafficOrReach: monthlyTraffic,
    currentLeadRatePct: 1.2,
    leadToQualifiedPct: 30,
    qualifiedToWonPct: 20,
    avgDealValue,
    recoveryLiftPct,
    nurtureRecoveryDealsPerQuarter: 1,
    outboundMeetingsPerMonth: 4,
    assumptionsNote:
      "Editable baseline assumptions for scenario modeling only. Replace with prospect-confirmed traffic, funnel conversion, and ACV figures during discovery.",
  };
}

export function computeFinancialScenario(
  a: ScenarioAssumptions,
): ScenarioOutput {
  const baseMonthlyLeads = (a.monthlyTrafficOrReach * a.currentLeadRatePct) / 100;
  const baseMonthlyQualified = (baseMonthlyLeads * a.leadToQualifiedPct) / 100;
  const winRate = a.qualifiedToWonPct / 100;

  const caseSpecs: Array<{
    key: ScenarioCase["key"];
    label: string;
    multiplier: number;
  }> = [
    { key: "conservative", label: "Conservative (0.5×)", multiplier: 0.5 },
    { key: "base", label: "Base Assumptions (1.0×)", multiplier: 1.0 },
    { key: "upside", label: "Upside (1.5×)", multiplier: 1.5 },
  ];

  const cases: ScenarioCase[] = caseSpecs.map(({ key, label, multiplier }) => {
    const effectiveLiftPct = a.recoveryLiftPct * multiplier;
    const incrementalMonthlyQualifiedFromFunnel =
      baseMonthlyQualified * (effectiveLiftPct / 100);
    const funnelIncrementalMonthlyPipeline =
      incrementalMonthlyQualifiedFromFunnel * a.avgDealValue;

    const outboundIncrementalMonthlyQualified =
      a.outboundMeetingsPerMonth * multiplier;
    const outboundIncrementalMonthlyPipeline =
      outboundIncrementalMonthlyQualified * a.avgDealValue;

    const nurtureQuarterlyRevenue =
      a.nurtureRecoveryDealsPerQuarter * multiplier * a.avgDealValue;

    const totalIncrementalMonthlyQualified =
      incrementalMonthlyQualifiedFromFunnel + outboundIncrementalMonthlyQualified;
    const incrementalQuarterlyRevenue =
      (funnelIncrementalMonthlyPipeline + outboundIncrementalMonthlyPipeline) *
        winRate *
        3 +
      nurtureQuarterlyRevenue;
    const incrementalAnnualRevenue = incrementalQuarterlyRevenue * 4;

    return {
      key,
      label,
      multiplier,
      baselineMonthlyQualified: Number(baseMonthlyQualified.toFixed(2)),
      incrementalMonthlyQualified: Number(
        totalIncrementalMonthlyQualified.toFixed(2),
      ),
      funnelIncrementalMonthlyPipeline: Math.round(
        funnelIncrementalMonthlyPipeline,
      ),
      outboundIncrementalMonthlyPipeline: Math.round(
        outboundIncrementalMonthlyPipeline,
      ),
      nurtureQuarterlyRevenue: Math.round(nurtureQuarterlyRevenue),
      incrementalQuarterlyRevenue: Math.round(incrementalQuarterlyRevenue),
      incrementalAnnualRevenue: Math.round(incrementalAnnualRevenue),
    };
  });

  const liftStepsPct = [
    Math.max(5, Math.round(a.recoveryLiftPct * 0.5)),
    Math.max(10, Math.round(a.recoveryLiftPct)),
    Math.max(15, Math.round(a.recoveryLiftPct * 1.5)),
  ];
  const dealValueSteps = [
    Math.max(0, Math.round(a.avgDealValue * 0.75)),
    Math.max(0, Math.round(a.avgDealValue)),
    Math.max(0, Math.round(a.avgDealValue * 1.25)),
  ];

  const rows = liftStepsPct.map((liftPct) => ({
    liftPct,
    cells: dealValueSteps.map((dealValue) => {
      const funnelMonthlyQual = baseMonthlyQualified * (liftPct / 100);
      const totalMonthlyPipe =
        (funnelMonthlyQual + a.outboundMeetingsPerMonth) * dealValue;
      const annualRev =
        (totalMonthlyPipe * winRate * 3 +
          a.nurtureRecoveryDealsPerQuarter * dealValue) *
        4;
      return {
        liftPct,
        dealValue,
        incrementalAnnualRevenue: Math.round(annualRev),
      };
    }),
  }));

  return {
    isVerifiedLoss: false,
    disclaimer: SCENARIO_DISCLAIMER,
    cases,
    sensitivityMatrix: {
      liftStepsPct,
      dealValueSteps,
      rows,
    },
  };
}

// ============================================================================
// Competitor Benchmark & Leakage Analysis Engine (Deterministic, No External Keys)
// ============================================================================

function buildCompetitorBenchmark(
  report: FullReport | null,
): CompetitorBenchmarkSnapshot {
  if (!report || !report.competitors?.length) {
    return {
      competitorCount: 0,
      targetScore: report?.scoring?.overallScore ?? null,
      targetGrade: report?.scoring?.grade ?? "",
      avgCompetitorScore: null,
      capabilityGaps: [],
      competitors: [],
    };
  }

  const valid = report.competitors.filter((c) => !c.error && c.overallScore > 0);
  const w: WebsiteInfoResult | undefined = report.analyzers?.websiteInfo;
  const sec = report.analyzers?.security;
  const fp = report.analyzers?.digitalFootprint;

  const targetCaps = {
    selfServeBooking: Boolean(
      w?.funnel?.bookingTools?.length || w?.funnel?.interactiveDemoTools?.length,
    ),
    publicPricing: Boolean(w?.funnel?.hasPublicPricing),
    buyerProof: Boolean(w?.trust?.hasCaseStudies || w?.trust?.hasTestimonials),
    enforcedDmarc:
      sec?.emailDeliverability?.dmarcPolicy === "quarantine" ||
      sec?.emailDeliverability?.dmarcPolicy === "reject",
    abmOrAdPixels: Boolean(
      fp?.martech?.adPixels?.length || fp?.martech?.abmAndIntent?.length,
    ),
    activeContent:
      fp?.contentVelocity?.status === "Active (<30d)" ||
      fp?.contentVelocity?.status === "Moderate (30-90d)",
    aiCrawlerReady: Boolean(
      fp?.hasLlmsTxt ||
        (fp?.aiReadiness &&
          fp.aiReadiness.totalBotsChecked > 0 &&
          fp.aiReadiness.allowedBotsCount / fp.aiReadiness.totalBotsChecked >=
            0.7),
    ),
  };

  const capabilityLabels: Array<{
    key: keyof typeof targetCaps;
    label: string;
  }> = [
    { key: "selfServeBooking", label: "self-serve booking or interactive demo" },
    { key: "buyerProof", label: "visible case studies or buyer testimonials" },
    { key: "publicPricing", label: "public pricing transparency" },
    { key: "enforcedDmarc", label: "enforced DMARC email authentication" },
    { key: "abmOrAdPixels", label: "paid/ABM tracking pixels" },
    { key: "activeContent", label: "active recent content publishing" },
    { key: "aiCrawlerReady", label: "AI search / crawler readiness" },
  ];

  const capabilityGaps: string[] = [];
  for (const cap of capabilityLabels) {
    if (targetCaps[cap.key]) continue;
    const compWithCap = valid.filter((c) => c.capabilities?.[cap.key]);
    if (compWithCap.length > 0) {
      const names = compWithCap
        .slice(0, 3)
        .map((c) => c.companyName || c.domain)
        .join(", ");
      capabilityGaps.push(
        `${compWithCap.length} of ${valid.length} benchmarked competitors (${names}) show ${cap.label}, which was not observed on ${report.target.domain}.`,
      );
    }
  }

  const avgCompetitorScore = valid.length
    ? Math.round(
        valid.reduce((sum, c) => sum + c.overallScore, 0) / valid.length,
      )
    : null;

  const competitors = valid.slice(0, 6).map((c: CompetitorSummary) => {
    const advantages: string[] = [];
    for (const cap of capabilityLabels) {
      if (c.capabilities?.[cap.key] && !targetCaps[cap.key]) {
        advantages.push(cap.label);
      }
    }
    return {
      companyName: c.companyName || c.domain,
      domain: c.domain,
      overallScore: c.overallScore,
      grade: c.grade,
      highlights: (c.highlights || []).slice(0, 3),
      advantages,
    };
  });

  return {
    competitorCount: valid.length,
    targetScore: report.scoring.overallScore,
    targetGrade: report.scoring.grade,
    avgCompetitorScore,
    capabilityGaps,
    competitors,
  };
}

function buildGrowthAnalysis(params: {
  target: Target;
  rootDomain: string;
  report: FullReport | null;
  salesResearch: { dataset: Dataset; sourceReportId: string } | null;
  labResearchNotes: LabResearchNote[];
  opportunities: LabOpportunityOption[];
  suppliedEvidence: SuppliedEvidence[];
  acquisitionItem: Item | null;
  signalItems: Item[];
}): {
  sources: AuditSource[];
  evidenceStrings: string[];
  findings: AuditFindings;
  competitorBenchmark: CompetitorBenchmarkSnapshot;
  roadmap: RoadmapAction[];
  recommendation: ServiceRecommendation;
} {
  const {
    target,
    rootDomain,
    report,
    salesResearch,
    labResearchNotes,
    opportunities,
    suppliedEvidence,
    acquisitionItem,
    signalItems,
  } = params;

  const sources: AuditSource[] = [];
  const evidenceStrings: string[] = [];

  const addSource = (src: AuditSource) => {
    if (!sources.some((s) => s.id === src.id)) sources.push(src);
  };

  const reportTag = report
    ? `Digital Audit (${report.target.domain}, ${formatDate(report.createdAt)})`
    : "";
  const researchTag = salesResearch
    ? `Sales Research (${rootDomain}, ${formatDate(salesResearch.dataset.checked)})`
    : "";

  if (report) {
    addSource({
      id: `report:${report.id}`,
      type: "digital_audit",
      label: `${reportTag} — Overall ${report.scoring.overallScore}/100 (${report.scoring.grade})`,
      url: safeHttps(report.target.url),
      observedAt: report.createdAt,
    });
    evidenceStrings.push(
      `${reportTag}: Overall score ${report.scoring.overallScore}/100 (${report.scoring.grade}), positioning verdict "${report.scoring.positioningAudit?.fiveSecondVerdict || "Unverified"}".`,
    );
  }

  const competitorBenchmark = buildCompetitorBenchmark(report);
  if (competitorBenchmark.competitorCount > 0 && report) {
    addSource({
      id: `competitors:${report.id}`,
      type: "competitor_benchmark",
      label: `Competitor Benchmark (${competitorBenchmark.competitorCount} peers in Digital Audit)`,
      observedAt: report.createdAt,
    });
    for (const gap of competitorBenchmark.capabilityGaps.slice(0, 4)) {
      evidenceStrings.push(`Competitor benchmark: ${gap}`);
    }
  }

  const facts: Fact[] = salesResearch?.dataset.facts ?? [];
  if (salesResearch) {
    addSource({
      id: `research:${salesResearch.sourceReportId || rootDomain}`,
      type: "sales_research",
      label: `${researchTag} — ${facts.length} observed/discovered facts`,
      observedAt: salesResearch.dataset.checked,
    });
  }

  for (const note of labResearchNotes) {
    addSource({
      id: `lab_row:${note.tableName}:${note.columnLabel}`,
      type: "lab_research_table",
      label: `Lab Research Table "${note.tableName}" · ${note.columnLabel}`,
      url: note.sources[0] || undefined,
      observedAt: note.updatedAt,
    });
    evidenceStrings.push(
      `Lab Research (${note.tableName} · ${note.columnLabel}): ${note.value.slice(0, 220)}`,
    );
  }

  for (const opp of opportunities) {
    addSource({
      id: `opp:${opp.id}`,
      type: "lab_opportunity",
      label: `Lab Opportunity (${opp.type}): ${opp.title}`,
      url: opp.sourceUrl || undefined,
    });
    evidenceStrings.push(
      `Connected opportunity [${opp.type}${opp.region ? `, ${opp.region}` : ""}]: ${opp.title}${opp.summary ? ` — ${opp.summary.slice(0, 180)}` : ""}`,
    );
  }

  if (target.angle || target.project || target.projectEvidence) {
    addSource({
      id: `target:${target.id}`,
      type: "lab_target",
      label: `Growth Lab Target Record (${target.company})`,
      url: safeHttps(target.source),
    });
    if (target.angle) {
      evidenceStrings.push(`Target thesis (${target.company}): ${target.angle.slice(0, 220)}`);
    }
    if (target.projectEvidence) {
      evidenceStrings.push(
        `Observed project evidence (${target.company}): ${target.projectEvidence.slice(0, 220)}`,
      );
    }
  }

  if (acquisitionItem) {
    const reasons = strArr(acquisitionItem.data.reasons);
    const svc = str(acquisitionItem.data.service);
    if (reasons.length || svc) {
      evidenceStrings.push(
        `Lab acquisition qualification (${acquisitionItem.status}${svc ? `, ${svc}` : ""}): ${reasons.slice(0, 3).join("; ")}`,
      );
    }
  }

  for (const sig of signalItems.slice(0, 5)) {
    const note = str(sig.data.summary, str(sig.data.detail, sig.title));
    if (note) {
      evidenceStrings.push(`Lab buying signal: ${note.slice(0, 220)}`);
    }
  }

  for (const ev of suppliedEvidence) {
    addSource({
      id: `supplied:${ev.id}`,
      type: "supplied_evidence",
      label: `Supplied Evidence (${ev.source}): ${ev.title}`,
      url: ev.url || undefined,
      observedAt: ev.observedAt || undefined,
    });
    evidenceStrings.push(
      `Supplied evidence [${ev.source}]: ${ev.title} — ${ev.detail.slice(0, 220)}${ev.url ? ` (${ev.url})` : ""}`,
    );
  }

  // Helper to filter facts & supplied evidence by dimension
  const factsByGroups = (groups: readonly Fact["group"][]) =>
    facts.filter((f) => groups.includes(f.group));
  const suppliedByCat = (cats: readonly EvidenceCategory[]) =>
    suppliedEvidence.filter((e) => cats.includes(e.category));

  const w = report?.analyzers?.websiteInfo;
  const sec = report?.analyzers?.security;
  const fp = report?.analyzers?.digitalFootprint;
  const soc = report?.analyzers?.socialFootprint;
  const web = report?.analyzers?.webResearch;
  const scoring = report?.scoring;
  const reportBarriers = report ? barriers(report) : [];

  // --------------------------------------------------------------------------
  // 1. Missing Segments & Geographies
  // --------------------------------------------------------------------------
  const segGaps: FindingPoint[] = [];
  const segOpps: OpportunityPoint[] = [];
  const segSources: string[] = [];

  const icpIndustries = scoring?.icpProfile?.targetIndustries ?? [];
  const expansionFacts = factsByGroups(["Expansion", "Market", "Company"]).filter(
    (f) =>
      /export|international|region|market|country|countries|segment|global|office|expansion|vertical/i.test(
        `${f.title} ${f.detail}`,
      ),
  );
  const segSupplied = suppliedByCat(["segments_geographies", "commercial_context"]);
  const segOpportunities = opportunities.filter(
    (o) =>
      Boolean(o.region || o.sector) ||
      o.kind === "opportunity_dna" ||
      ["rfq_tender", "project_notice", "customer_lookalike", "reverse_gtm"].includes(
        o.type,
      ),
  );

  if (report) {
    segSources.push(reportTag);
    if (scoring?.positioningAudit?.fiveSecondVerdict && scoring.positioningAudit.fiveSecondVerdict !== "Clear") {
      segGaps.push({
        title: "Target segment and buyer positioning unclear on landing pages",
        detail: `Positioning audit verdict is "${scoring.positioningAudit.fiveSecondVerdict}". Inferred ICP: ${scoring.positioningAudit.inferredIcp || "not explicitly stated"}. Buyers in adjacent verticals or export markets cannot quickly verify fit.`,
        severity: "high",
        sources: [reportTag],
      });
    }
    if (icpIndustries.length > 0) {
      segOpps.push({
        title: `Formalize segment-specific landing & outbound tracks (${icpIndustries.slice(0, 4).join(", ")})`,
        detail: `Observed industry focus (${scoring?.companyProfile?.industry || "B2B"}) maps to target segments: ${icpIndustries.join(", ")}. Dedicated industry/geography messaging avoids generic positioning.`,
        sources: [reportTag],
      });
    }
    if (web?.headquarters) {
      segSources.push("Digital Audit Web Research");
      if (!expansionFacts.length && !segOpportunities.some((o) => o.region)) {
        segGaps.push({
          title: "Regional footprint concentrated without explicit cross-border buyer pages",
          detail: `Headquarters observed as ${web.headquarters}, with no explicit international buyer or regional delivery pages captured in the public crawl.`,
          severity: "medium",
          sources: [reportTag],
        });
      }
    }
  }

  for (const f of expansionFacts.slice(0, 4)) {
    const src = `${f.source}: ${f.title}${f.url ? ` (${f.url})` : ""}`;
    segSources.push(src);
    segOpps.push({
      title: `Leverage observed market signal: ${f.title}`,
      detail: f.detail.slice(0, 320),
      sources: [src],
    });
    evidenceStrings.push(`${researchTag} [${f.group}]: ${f.title} — ${f.detail.slice(0, 180)}`);
  }

  for (const opp of segOpportunities.slice(0, 5)) {
    const src = `Lab Opportunity: ${opp.title}${opp.sourceUrl ? ` (${opp.sourceUrl})` : ""}`;
    segSources.push(src);
    segOpps.push({
      title: `${opp.title}${opp.region ? ` (${opp.region})` : ""}`,
      detail:
        opp.summary ||
        `Connected ${opp.type} opportunity${opp.sector ? ` in ${opp.sector}` : ""}.`,
      sources: [src],
    });
  }

  for (const ev of segSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    segSources.push(src);
    segGaps.push({
      title: ev.title,
      detail: ev.detail,
      severity: "medium",
      sources: [src],
    });
  }

  const segStatus: DimensionStatus =
    segGaps.length + segOpps.length >= 2
      ? "evidenced"
      : segGaps.length + segOpps.length === 1
        ? "partial"
        : "abstained";

  // --------------------------------------------------------------------------
  // 2. Proof & Trust Gaps
  // --------------------------------------------------------------------------
  const proofGaps: FindingPoint[] = [];
  const proofOpps: OpportunityPoint[] = [];
  const proofSources: string[] = [];

  const reviewFacts = factsByGroups(["Customer reviews", "Documents"]).slice(0, 4);
  const certFacts = facts.filter((f) => /certif|iso|soc|compliance|customer reference/i.test(f.title));
  const proofSupplied = suppliedByCat(["proof_trust"]);

  if (report && w) {
    proofSources.push(reportTag);
    if (!w.trust.hasCaseStudies && !w.trust.hasTestimonials) {
      proofGaps.push({
        title: "No customer case studies or testimonials found on sampled pages",
        detail:
          "Shortlisting buyers evaluating B2B vendors need documented outcomes (before/after metrics, industry fit, delivery proof) before requesting a commercial quote.",
        severity: "high",
        sources: [reportTag],
      });
    } else if (!w.trust.hasCaseStudies) {
      proofGaps.push({
        title: "Testimonials present, but structured case studies are missing",
        detail:
          "Enterprise and procurement committees require structured outcome case studies rather than short quotes alone.",
        severity: "medium",
        sources: [reportTag],
      });
    }
    if (!w.trust.hasCustomerLogos) {
      proofGaps.push({
        title: "No customer logo strip or industry reference markers detected",
        detail: "Missing immediate social proof increases first-visit bounce among unfamiliar buyers.",
        severity: "medium",
        sources: [reportTag],
      });
    }
    if (!w.trust.hasTrustCenter && !(w.trust.complianceMarkers?.length)) {
      proofGaps.push({
        title: "Security, quality, or compliance proof not surfaced on main buyer journey",
        detail:
          "No trust center or explicit compliance/certification markers were detected in the crawl; procurement and IT reviewers often stall when standards are hidden.",
        severity: "medium",
        sources: [reportTag],
      });
    } else if (w.trust.complianceMarkers?.length) {
      proofOpps.push({
        title: `Amplify verified compliance markers (${w.trust.complianceMarkers.slice(0, 4).join(", ")})`,
        detail: "Promote existing certifications directly beside primary CTAs and proposal decks.",
        sources: [reportTag],
      });
    }
    if (soc && !(soc.reviewDirectories?.length)) {
      proofGaps.push({
        title: "No third-party B2B review directory presence detected",
        detail: "Independent review directories (e.g., G2, Clutch, industry directories) were not detected for third-party validation.",
        severity: "low",
        sources: [reportTag],
      });
    }
  }

  for (const gap of competitorBenchmark.capabilityGaps.filter((g) => /case studies|proof/i.test(g))) {
    proofSources.push("Competitor Benchmark");
    proofGaps.push({
      title: "Competitors lead on visible buyer proof",
      detail: gap,
      severity: "high",
      sources: ["Competitor Benchmark"],
    });
  }

  for (const f of [...reviewFacts, ...certFacts].slice(0, 4)) {
    const src = `${f.source}: ${f.title}${f.url ? ` (${f.url})` : ""}`;
    proofSources.push(src);
    proofOpps.push({
      title: `Surface discovered proof: ${f.title}`,
      detail: f.detail.slice(0, 260),
      sources: [src],
    });
    evidenceStrings.push(`${researchTag} [${f.group}]: ${f.title} — ${f.detail.slice(0, 180)}`);
  }

  for (const ev of proofSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    proofSources.push(src);
    proofGaps.push({
      title: ev.title,
      detail: ev.detail,
      severity: "medium",
      sources: [src],
    });
  }

  const proofStatus: DimensionStatus =
    proofGaps.length + proofOpps.length >= 2
      ? "evidenced"
      : proofGaps.length + proofOpps.length === 1
        ? "partial"
        : "abstained";

  // --------------------------------------------------------------------------
  // 3. Buyer Objections & Committee Blockers
  // --------------------------------------------------------------------------
  const objGaps: FindingPoint[] = [];
  const objOpps: OpportunityPoint[] = [];
  const objSources: string[] = [];

  const objSupplied = suppliedByCat(["objections"]);

  if (report) {
    objSources.push(reportTag);
    const bc = scoring?.buyingCommittee;
    if (bc) {
      if (bc.champion.verdict !== "Ready") {
        objGaps.push({
          title: `Champion objection risk (${bc.champion.verdict})`,
          detail: `${bc.champion.signal}. Internal champions lack sharp problem-to-outcome framing to pitch internally.`,
          severity: bc.champion.verdict === "Blocked" ? "high" : "medium",
          sources: [reportTag],
        });
      }
      if (bc.cfo.verdict !== "Ready") {
        objGaps.push({
          title: `Commercial / CFO objection risk (${bc.cfo.verdict})`,
          detail: `${bc.cfo.signal}. Without clear pricing structure or ROI framing, budget holders delay approval.`,
          severity: bc.cfo.verdict === "Blocked" ? "high" : "medium",
          sources: [reportTag],
        });
      }
      if (bc.itSecurity.verdict !== "Ready") {
        objGaps.push({
          title: `IT / Security vetting risk (${bc.itSecurity.verdict})`,
          detail: `${bc.itSecurity.signal}. Security or deliverability weaknesses can block vendor onboarding.`,
          severity: bc.itSecurity.verdict === "Blocked" ? "high" : "medium",
          sources: [reportTag],
        });
      }
    }
    if (scoring?.positioningAudit?.jargonFlags?.length) {
      objGaps.push({
        title: "Messaging jargon slows technical & executive comprehension",
        detail: `Observed jargon/ambiguity flags: ${scoring.positioningAudit.jargonFlags.slice(0, 5).join(", ")}.`,
        severity: "medium",
        sources: [reportTag],
      });
    }
    if (w && !w.funnel.hasPublicPricing) {
      objOpps.push({
        title: "Publish transparent engagement tiers or scoping guide",
        detail: "No public pricing or scoping guide observed; adding transparent starting ranges reduces unqualified enquiries and budget friction.",
        sources: [reportTag],
      });
    }
    if (sec && (!sec.isHttps || !sec.tls.valid)) {
      objGaps.push({
        title: "Website TLS/HTTPS warning creates immediate trust objection",
        detail: `HTTPS: ${sec.isHttps ? "yes" : "no"}, TLS valid: ${sec.tls.valid ? "yes" : "no"}.`,
        severity: "high",
        sources: [reportTag],
      });
    }
  }

  for (const ev of objSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    objSources.push(src);
    objGaps.push({
      title: ev.title,
      detail: ev.detail,
      severity: "high",
      sources: [src],
    });
  }

  const objStatus: DimensionStatus =
    objGaps.length + objOpps.length >= 2
      ? "evidenced"
      : objGaps.length + objOpps.length === 1
        ? "partial"
        : "abstained";

  // --------------------------------------------------------------------------
  // 4. Conversion & Funnel Gaps
  // --------------------------------------------------------------------------
  const funGaps: FindingPoint[] = [];
  const funOpps: OpportunityPoint[] = [];
  const funSources: string[] = [];

  const funSupplied = suppliedByCat(["conversion_funnel"]);

  if (report && w) {
    funSources.push(reportTag);
    const f = w.funnel;
    if (!f.hasDemoCta && !f.hasTrialCta && !f.bookingTools.length) {
      funGaps.push({
        title: "No high-intent demo, trial, or self-serve booking path",
        detail: `CTA intent tier: ${f.ctaIntentTier || "Passive/Missing"}. Qualified buyers must rely on generic contact flows instead of booking a direct discovery slot.`,
        severity: "high",
        sources: [reportTag],
      });
    }
    if (f.maxFormFields > 6 && !f.bookingTools.length) {
      funGaps.push({
        title: `High-friction enquiry form (${f.maxFormFields} visible fields)`,
        detail: `Friction level: ${f.frictionLevel || "High"}. Long first-touch forms without calendar routing drop mobile and executive enquiries.`,
        severity: "high",
        sources: [reportTag],
      });
    }
    if (f.formCount === 0 && !f.bookingTools.length && !f.chatTools.length) {
      funGaps.push({
        title: "No direct lead capture form, booking widget, or chat detected",
        detail: "Visitors have no immediate structured route to submit requirements on sampled pages.",
        severity: "high",
        sources: [reportTag],
      });
    }
    const brokenLinks = (w.internalLinkSample || []).filter((l) => !l.ok);
    if (brokenLinks.length > 0) {
      funGaps.push({
        title: `${brokenLinks.length} broken internal link(s) sampled in buyer navigation`,
        detail: `Broken sampled URLs include: ${brokenLinks.slice(0, 3).map((l) => `${l.url} (${l.status ?? "err"})`).join(", ")}.`,
        severity: "medium",
        sources: [reportTag],
      });
    }
    for (const b of reportBarriers.filter((b) => b.topic === "Inbound" || b.topic === "Discoverability")) {
      funOpps.push({
        title: `${b.topic}: ${b.finding}`,
        detail: `${b.impact} ${b.help}`,
        sources: [reportTag],
      });
    }
    if (fp && (!fp.hasSitemapXml || !fp.jsonLdTypes?.length)) {
      funGaps.push({
        title: "Incomplete search & AI-discovery metadata",
        detail: `Sitemap: ${fp.hasSitemapXml ? "present" : "missing"}, JSON-LD types: ${fp.jsonLdTypes?.length || 0}, llms.txt: ${fp.hasLlmsTxt ? "present" : "missing"}.`,
        severity: "medium",
        sources: [reportTag],
      });
    }
  }

  for (const gap of competitorBenchmark.capabilityGaps.filter((g) => /booking|pricing|AI search/i.test(g))) {
    funSources.push("Competitor Benchmark");
    funGaps.push({
      title: "Competitors offer lower-friction buyer conversion",
      detail: gap,
      severity: "high",
      sources: ["Competitor Benchmark"],
    });
  }

  for (const ev of funSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    funSources.push(src);
    funGaps.push({
      title: ev.title,
      detail: ev.detail,
      severity: "high",
      sources: [src],
    });
  }

  const funStatus: DimensionStatus =
    funGaps.length + funOpps.length >= 2
      ? "evidenced"
      : funGaps.length + funOpps.length === 1
        ? "partial"
        : "abstained";

  // --------------------------------------------------------------------------
  // 5. Nurture, Deliverability & Recovery Gaps
  // --------------------------------------------------------------------------
  const nurGaps: FindingPoint[] = [];
  const nurOpps: OpportunityPoint[] = [];
  const nurSources: string[] = [];

  const nurSupplied = suppliedByCat(["nurture_recovery"]);

  if (report) {
    nurSources.push(reportTag);
    const mail = sec?.emailDeliverability;
    if (
      mail &&
      !mail.dnsUnknown?.length &&
      (!mail.hasDmarc ||
        mail.dmarcPolicy === "none" ||
        !mail.hasSpf ||
        ["permissive", "invalid", "neutral"].includes(mail.spfStrictness || ""))
    ) {
      nurGaps.push({
        title: "Email authentication (SPF/DMARC) weakens outbound & nurture deliverability",
        detail: `SPF: ${mail.hasSpf ? mail.spfStrictness || "present" : "missing"}, DMARC policy: ${mail.dmarcPolicy || "missing"}. Unenforced sender authentication risks landing follow-ups and dormant-lead reactivation emails in spam.`,
        severity: "high",
        sources: [reportTag],
      });
    }
    if (fp && !fp.martech?.crmAndMap?.length) {
      nurGaps.push({
        title: "No marketing automation or CRM capture tags observed on site",
        detail:
          "Without observable CRM/MAP tracking, warm visitors and non-converting enquiries are difficult to route into structured nurture and recovery sequences.",
        severity: "medium",
        sources: [reportTag],
      });
    }
    if (
      fp?.contentVelocity &&
      (fp.contentVelocity.status === "Stale (90-180d)" ||
        fp.contentVelocity.status === "Dormant (180d+)")
    ) {
      nurGaps.push({
        title: `Content & thought-leadership cadence is ${fp.contentVelocity.status}`,
        detail: `Latest dated update: ${fp.contentVelocity.latestUpdateDate || "unknown"} (${fp.contentVelocity.updatesLast90Days} updates in last 90 days). Buyers in long B2B cycles lose momentum without fresh technical/market content.`,
        severity: "medium",
        sources: [reportTag],
      });
    }
    if (soc && soc.hasLinkedIn && soc.linkedInOnSite === false) {
      nurOpps.push({
        title: "Connect LinkedIn authority with website nurture journeys",
        detail: "Verified LinkedIn presence was not linked from sampled website pages; connecting both improves retargeting and executive follow-through.",
        sources: [reportTag],
      });
    }
    if (fp && !fp.martech?.adPixels?.length && !fp.martech?.abmAndIntent?.length) {
      nurOpps.push({
        title: "Add clean visitor-intent & retargeting capture for returning buyers",
        detail: "No ad pixels or ABM intent scripts observed; adding lightweight consent-compliant tracking enables follow-up with high-intent returning accounts.",
        sources: [reportTag],
      });
    }
  }

  for (const gap of competitorBenchmark.capabilityGaps.filter((g) => /DMARC|content|ABM/i.test(g))) {
    nurSources.push("Competitor Benchmark");
    nurGaps.push({
      title: "Competitors lead on nurture/deliverability infrastructure",
      detail: gap,
      severity: "medium",
      sources: ["Competitor Benchmark"],
    });
  }

  for (const ev of nurSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    nurSources.push(src);
    nurGaps.push({
      title: ev.title,
      detail: ev.detail,
      severity: "medium",
      sources: [src],
    });
  }

  const nurStatus: DimensionStatus =
    nurGaps.length + nurOpps.length >= 2
      ? "evidenced"
      : nurGaps.length + nurOpps.length === 1
        ? "partial"
        : "abstained";

  // --------------------------------------------------------------------------
  // 6. Partnerships & Ecosystem Channels
  // --------------------------------------------------------------------------
  const partGaps: FindingPoint[] = [];
  const partOpps: OpportunityPoint[] = [];
  const partSources: string[] = [];

  const partnerFacts = factsByGroups(["Partners", "Market"]).filter(
    (f) =>
      f.group === "Partners" ||
      /partner|distributor|reseller|ecosystem|integrat|channel|alliance|exhibition|association/i.test(
        `${f.title} ${f.detail}`,
      ),
  );
  const partnerOpportunities = opportunities.filter((o) =>
    ["channel_distributor", "exhibition", "rfq_tender", "project_notice"].includes(
      o.type,
    ),
  );
  const partSupplied = suppliedByCat(["partnerships"]);

  for (const f of partnerFacts.slice(0, 5)) {
    const src = `${f.source}: ${f.title}${f.url ? ` (${f.url})` : ""}`;
    partSources.push(src);
    partOpps.push({
      title: `Ecosystem / partner lead: ${f.title}`,
      detail: f.detail.slice(0, 300),
      sources: [src],
    });
    evidenceStrings.push(`${researchTag} [${f.group}]: ${f.title} — ${f.detail.slice(0, 180)}`);
  }

  for (const opp of partnerOpportunities.slice(0, 5)) {
    const src = `Lab Opportunity (${opp.type}): ${opp.title}${opp.sourceUrl ? ` (${opp.sourceUrl})` : ""}`;
    partSources.push(src);
    partOpps.push({
      title: `${opp.title}${opp.region ? ` · ${opp.region}` : ""}`,
      detail:
        opp.summary ||
        `Connected ${opp.type} channel/procurement opportunity for joint GTM activation.`,
      sources: [src],
    });
  }

  if (web?.thirdPartyMentions?.length) {
    partSources.push(reportTag);
    partOpps.push({
      title: "Convert third-party ecosystem mentions into co-marketing or referral loops",
      detail: `Observed third-party mentions: ${web.thirdPartyMentions.slice(0, 3).join("; ")}.`,
      sources: [reportTag],
    });
  }

  for (const ev of partSupplied) {
    const src = `Supplied (${ev.source})${ev.url ? ` · ${ev.url}` : ""}`;
    partSources.push(src);
    partOpps.push({
      title: ev.title,
      detail: ev.detail,
      sources: [src],
    });
  }

  if (report && !partnerFacts.length && !partnerOpportunities.length && !partSupplied.length) {
    const hasPartnerPage = (w?.keyPages || []).some(
      (kp) => kp.exists && /partner|channel|reseller|distributor|integrat/i.test(kp.path),
    );
    if (!hasPartnerPage) {
      partSources.push(reportTag);
      partGaps.push({
        title: "No dedicated partner, distributor, or channel program page observed",
        detail:
          "Public crawl did not find a partner or distributor entry point. Confirm during discovery whether channel/referral partners are a viable low-CAC motion.",
        severity: "low",
        sources: [reportTag],
      });
    }
  }

  const partStatus: DimensionStatus =
    partGaps.length + partOpps.length >= 2
      ? "evidenced"
      : partGaps.length + partOpps.length === 1
        ? "partial"
        : "abstained";

  const abstainNote =
    "No verified data observed yet for this dimension. Attach a matching Digital Audit report, connect Lab opportunities, or add supplied evidence from discovery.";

  const findings: AuditFindings = {
    segmentsGeographies: {
      key: "segmentsGeographies",
      label: "Missing Segments & Geographies",
      status: segStatus,
      summary:
        segStatus === "abstained"
          ? abstainNote
          : `${segGaps.length} positioning/coverage gap(s) and ${segOpps.length} target segment or geography opportunity signal(s) identified from connected sources.`,
      gaps: segGaps,
      opportunities: segOpps,
      sources: dedupeStrings(segSources, 12),
    },
    proofTrust: {
      key: "proofTrust",
      label: "Proof & Trust Gaps",
      status: proofStatus,
      summary:
        proofStatus === "abstained"
          ? abstainNote
          : `${proofGaps.length} buyer-proof gap(s) and ${proofOpps.length} proof leverage point(s) observed across website, reviews, and peer benchmarks.`,
      gaps: proofGaps,
      opportunities: proofOpps,
      sources: dedupeStrings(proofSources, 12),
    },
    buyerObjections: {
      key: "buyerObjections",
      label: "Buyer Objections & Committee Blockers",
      status: objStatus,
      summary:
        objStatus === "abstained"
          ? abstainNote
          : `${objGaps.length} likely buying-committee objection(s) and ${objOpps.length} friction-reduction lever(s) surfaced from public signals and supplied notes.`,
      gaps: objGaps,
      opportunities: objOpps,
      sources: dedupeStrings(objSources, 12),
    },
    conversionFunnel: {
      key: "conversionFunnel",
      label: "Conversion & Funnel Gaps",
      status: funStatus,
      summary:
        funStatus === "abstained"
          ? abstainNote
          : `${funGaps.length} conversion/funnel leakage point(s) and ${funOpps.length} quick-win optimization(s) identified.`,
      gaps: funGaps,
      opportunities: funOpps,
      sources: dedupeStrings(funSources, 12),
    },
    nurtureRecovery: {
      key: "nurtureRecovery",
      label: "Nurture, Deliverability & Recovery",
      status: nurStatus,
      summary:
        nurStatus === "abstained"
          ? abstainNote
          : `${nurGaps.length} deliverability/nurture gap(s) and ${nurOpps.length} recovery lever(s) observed.`,
      gaps: nurGaps,
      opportunities: nurOpps,
      sources: dedupeStrings(nurSources, 12),
    },
    partnerships: {
      key: "partnerships",
      label: "Partnerships & Ecosystem Channels",
      status: partStatus,
      summary:
        partStatus === "abstained"
          ? abstainNote
          : `${partOpps.length} partnership/channel signal(s) and ${partGaps.length} channel coverage gap(s) documented with sources.`,
      gaps: partGaps,
      opportunities: partOpps,
      sources: dedupeStrings(partSources, 12),
    },
  };

  // --------------------------------------------------------------------------
  // Personalized 90-Day Action Plan
  // --------------------------------------------------------------------------
  const roadmap: RoadmapAction[] = [];
  let actionIdx = 1;
  const pushAction = (
    phase: RoadmapPhase,
    title: string,
    category: string,
    owner: RoadmapAction["owner"],
    rationale: string,
    expectedOutcome: string,
    srcs: string[],
  ) => {
    roadmap.push({
      id: `act-${actionIdx++}`,
      phase,
      title: title.slice(0, 180),
      category,
      owner,
      rationale: rationale.slice(0, 600),
      expectedOutcome: expectedOutcome.slice(0, 400),
      sources: dedupeStrings(srcs, 5),
    });
  };

  // Days 1-30: Foundation & quick fixes
  if (funGaps.length > 0) {
    pushAction(
      "days_1_30",
      `Simplify ${target.company}'s primary conversion path & add direct booking`,
      "Conversion & Funnel",
      "joint",
      funGaps[0].detail,
      "Lower first-touch form friction and capture high-intent buyers directly into calendar discovery.",
      funGaps[0].sources,
    );
  }
  if (nurGaps.some((g) => /DMARC|SPF/i.test(g.title))) {
    const mailGap = nurGaps.find((g) => /DMARC|SPF/i.test(g.title))!;
    pushAction(
      "days_1_30",
      `Harden SPF/DMARC sending authentication on ${rootDomain || target.company}`,
      "Deliverability",
      "client",
      mailGap.detail,
      "Protect inbox placement before scaling outbound campaigns and dormant-lead recovery.",
      mailGap.sources,
    );
  }
  if (objGaps.length > 0) {
    pushAction(
      "days_1_30",
      `Clarify ICP positioning & pre-empt top buyer objections for ${target.company}`,
      "Positioning & Objections",
      "marvoz",
      objGaps[0].detail,
      "Give internal champions clear ROI, scope, and qualification talking points.",
      objGaps[0].sources,
    );
  }

  // Days 31-60: Proof, Outbound & Nurture Activation
  if (proofGaps.length > 0) {
    pushAction(
      "days_31_60",
      `Publish 2–3 outcome-backed case studies & buyer proof assets`,
      "Proof & Trust",
      "joint",
      proofGaps[0].detail,
      "Shorten evaluation cycles and answer procurement/CFO proof requests upfront.",
      proofGaps[0].sources,
    );
  }
  pushAction(
    "days_31_60",
    `Launch targeted outbound & dormant-lead reactivation sequence for ${target.company}`,
    "Nurture & Recovery",
    "marvoz",
    nurGaps[0]?.detail ||
      "Build structured multi-touch follow-up for warm enquiries and verified ICP accounts.",
    "Convert stalled interest into qualified discovery meetings with clear permission tracking.",
    nurSources.length ? nurSources.slice(0, 2) : [`Growth Lab Target (${target.company})`],
  );

  // Days 61-90: Segment Expansion & Partnerships
  if (segOpps.length > 0) {
    pushAction(
      "days_61_90",
      `Activate priority segment/geography campaign: ${segOpps[0].title}`,
      "Segments & Geographies",
      "marvoz",
      segOpps[0].detail,
      "Validate pipeline demand in underserved verticals/regions with dedicated proof and account lists.",
      segOpps[0].sources,
    );
  } else {
    pushAction(
      "days_61_90",
      `Test 1–2 adjacent ICP verticals/geographies for ${target.company}`,
      "Segments & Geographies",
      "joint",
      "Run a controlled 90-day outbound pilot into a validated adjacent vertical once core funnel and proof are live.",
      "Establish repeatable expansion criteria before committing full-year territory spend.",
      segSources.length ? segSources.slice(0, 2) : [`Growth Lab Target (${target.company})`],
    );
  }
  if (partOpps.length > 0) {
    pushAction(
      "days_61_90",
      `Execute ecosystem & partner outreach: ${partOpps[0].title}`,
      "Partnerships",
      "joint",
      partOpps[0].detail,
      "Open lower-CAC referral, distributor, or procurement channels alongside direct outbound.",
      partOpps[0].sources,
    );
  }

  // Ensure at least one Day 1-30 action if no report gaps were present
  if (!roadmap.some((r) => r.phase === "days_1_30")) {
    pushAction(
      "days_1_30",
      `Run baseline GTM & funnel discovery calibration with ${target.company}`,
      "Discovery & Baseline",
      "joint",
      "Confirm actual traffic, enquiry volume, ICP priorities, and customer proof inventory before launch.",
      "Replace illustrative assumptions with verified baseline metrics and locked 90-day KPIs.",
      [`Growth Lab Target (${target.company})`],
    );
  }

  // --------------------------------------------------------------------------
  // Marvoz Service Recommendation (Managed GTM vs Assisted GTM ONLY)
  // --------------------------------------------------------------------------
  const hasInternalGtmSignals = Boolean(
    fp?.martech?.crmAndMap?.length &&
      (w?.growth?.hiringFocus === "GTM & Sales" ||
        w?.growth?.hiringFocus === "Balanced" ||
        w?.growth?.atsTools?.length),
  );
  const highGapCount = Object.values(findings).reduce(
    (sum, dim) => sum + dim.gaps.filter((g) => g.severity === "high").length,
    0,
  );
  const acquisitionServiceHint = str(acquisitionItem?.data?.service).toLowerCase();

  let recommendedMode: Mode = "managed";
  if (acquisitionServiceHint.includes("assisted")) {
    recommendedMode = "assisted";
  } else if (acquisitionServiceHint.includes("managed")) {
    recommendedMode = "managed";
  } else if (hasInternalGtmSignals && highGapCount <= 2) {
    recommendedMode = "assisted";
  }

  const scopeModules: string[] = [];
  if (funGaps.length > 0) scopeModules.push("Conversion & Booking Funnel Redesign");
  if (proofGaps.length > 0) scopeModules.push("Buyer-Safe Proof & Case Study Packaging");
  if (nurGaps.length > 0) scopeModules.push("Deliverability Hardening & Dormant Lead Recovery");
  if (segOpps.length > 0 || segGaps.length > 0) scopeModules.push("ICP Segment & Geography Outbound Activation");
  if (partOpps.length > 0) scopeModules.push("Channel, Tender & Ecosystem Partner Outreach");
  if (scopeModules.length === 0) {
    scopeModules.push(
      "ICP Account Discovery & Signal Tracking",
      "Outbound Sequence Design & Meeting Generation",
      "Pipeline Reporting & 90-Day Conversion Optimization",
    );
  }

  const recommendation: ServiceRecommendation = {
    mode: recommendedMode,
    headline:
      recommendedMode === "managed"
        ? `Recommended: Marvoz Managed GTM for ${target.company}`
        : `Recommended: Marvoz Assisted GTM for ${target.company}`,
    rationale:
      recommendedMode === "managed"
        ? `Observed ${highGapCount} high-priority GTM gap(s) with limited observable CRM/marketing automation signals. Managed GTM lets Marvoz execute targeting, proof packaging, outbound, and meeting generation end-to-end while your leadership focuses on technical sales.`
        : `Observed existing CRM/marketing infrastructure and active GTM signals. Assisted GTM pairs Marvoz's research, conversion playbooks, and pipeline co-piloting directly with ${target.company}'s internal commercial team.`,
    scopeModules: scopeModules.slice(0, 5),
    bookingUrl: defaultBookingUrl(),
    bookingCtaLabel: "Book a 20-minute Growth Audit Walkthrough",
  };

  return {
    sources,
    evidenceStrings: dedupeStrings(evidenceStrings, 50),
    findings,
    competitorBenchmark,
    roadmap,
    recommendation,
  };
}

// ============================================================================
// Client-Safe Personalized Artifact Renderer (Zero Internal/Other-Client Data)
// ============================================================================

export function renderSafeClientReport(params: {
  company: string;
  domain: string;
  matchedReportDate: string;
  matchedReportScore: number | null;
  matchedReportGrade: string;
  findings: AuditFindings;
  competitorBenchmark: CompetitorBenchmarkSnapshot;
  roadmap: RoadmapAction[];
  recommendation: ServiceRecommendation;
  assumptions: ScenarioAssumptions;
  scenario: ScenarioOutput;
  sources: AuditSource[];
}): string {
  const {
    company,
    domain,
    matchedReportDate,
    matchedReportScore,
    matchedReportGrade,
    findings,
    competitorBenchmark,
    roadmap,
    recommendation,
    assumptions,
    scenario,
    sources,
  } = params;

  const lines: string[] = [];
  lines.push(`# Growth & Pipeline Leakage Audit — ${company}`);
  if (domain) lines.push(`Website: https://${domain}`);
  lines.push(`Prepared by: Marvoz · Date: ${new Date().toISOString().slice(0, 10)}`);
  lines.push("");

  lines.push("## 1. Executive Summary & Evidence Coverage");
  if (matchedReportScore !== null) {
    lines.push(
      `- Digital Audit Baseline (${formatDate(matchedReportDate)}): ${matchedReportScore}/100 (Grade ${matchedReportGrade || "N/A"}).`,
    );
  } else {
    lines.push(
      "- Digital Audit Baseline: Not yet attached — findings below rely solely on verified research, connected opportunities, and supplied discovery notes.",
    );
  }
  const evidencedCount = Object.values(findings).filter(
    (d) => d.status !== "abstained",
  ).length;
  lines.push(
    `- Coverage: ${evidencedCount} of 6 growth dimensions contain observed evidence (${sources.length} cited source(s)). Areas without observed data are explicitly marked as unverified.`,
  );
  lines.push("");

  lines.push("## 2. Growth & Leakage Findings");
  const orderedDims: AuditDimensionKey[] = [
    "segmentsGeographies",
    "proofTrust",
    "buyerObjections",
    "conversionFunnel",
    "nurtureRecovery",
    "partnerships",
  ];
  for (const key of orderedDims) {
    const dim = findings[key];
    lines.push(`### ${dim.label} [${dim.status.toUpperCase()}]`);
    lines.push(dim.summary);
    for (const gap of dim.gaps) {
      const srcNote = gap.sources.length ? ` (Source: ${gap.sources.join("; ")})` : "";
      lines.push(`- Gap [${gap.severity.toUpperCase()}]: ${gap.title} — ${gap.detail}${srcNote}`);
    }
    for (const opp of dim.opportunities) {
      const srcNote = opp.sources.length ? ` (Source: ${opp.sources.join("; ")})` : "";
      lines.push(`- Opportunity: ${opp.title} — ${opp.detail}${srcNote}`);
    }
    lines.push("");
  }

  if (competitorBenchmark.competitorCount > 0) {
    lines.push("## 3. Competitor Benchmark Comparison");
    lines.push(
      `Benchmarked against ${competitorBenchmark.competitorCount} peer(s) (peer average score: ${competitorBenchmark.avgCompetitorScore ?? "N/A"}/100 vs. ${company}: ${competitorBenchmark.targetScore ?? "N/A"}/100).`,
    );
    for (const gap of competitorBenchmark.capabilityGaps) {
      lines.push(`- ${gap}`);
    }
    lines.push("");
  }

  lines.push("## 4. Illustrative Financial & Sensitivity Scenarios (Editable Assumptions)");
  lines.push(`> IMPORTANT: ${scenario.disclaimer}`);
  lines.push(
    `Assumptions (${assumptions.currency}): ${assumptions.monthlyTrafficOrReach.toLocaleString("en-US")} monthly visitors/reach · ${assumptions.currentLeadRatePct}% enquiry rate · ${assumptions.leadToQualifiedPct}% qualification · ${assumptions.qualifiedToWonPct}% close rate · ${formatMoney(assumptions.avgDealValue, assumptions.currency)} avg deal value · ${assumptions.recoveryLiftPct}% assumed conversion lift · ${assumptions.outboundMeetingsPerMonth} outbound qualified meetings/month · ${assumptions.nurtureRecoveryDealsPerQuarter} nurture/dormant deals recovered/quarter.`,
  );
  for (const c of scenario.cases) {
    lines.push(
      `- ${c.label}: +${c.incrementalMonthlyQualified} qualified leads/mo · ${formatMoney(c.incrementalQuarterlyRevenue, assumptions.currency)} illustrative quarterly revenue upside · ${formatMoney(c.incrementalAnnualRevenue, assumptions.currency)} illustrative annual upside.`,
    );
  }
  if (assumptions.assumptionsNote) {
    lines.push(`Note: ${assumptions.assumptionsNote}`);
  }
  lines.push("");

  lines.push("## 5. Personalized 90-Day Action Plan");
  const phaseTitles: Record<RoadmapPhase, string> = {
    days_1_30: "Days 1–30: Foundation & Quick Fixes",
    days_31_60: "Days 31–60: Proof, Outbound & Nurture Activation",
    days_61_90: "Days 61–90: Segment Expansion & Partnerships",
  };
  for (const phase of ROADMAP_PHASES) {
    const phaseItems = roadmap.filter((r) => r.phase === phase);
    if (!phaseItems.length) continue;
    lines.push(`### ${phaseTitles[phase]}`);
    for (const act of phaseItems) {
      const ownerLabel =
        act.owner === "marvoz"
          ? "Marvoz"
          : act.owner === "client"
            ? company
            : `Marvoz + ${company}`;
      lines.push(
        `- ${act.title} [${act.category} · Owner: ${ownerLabel}] — ${act.rationale} Expected outcome: ${act.expectedOutcome}`,
      );
    }
    lines.push("");
  }

  lines.push("## 6. Recommended Engagement Model");
  lines.push(`**${recommendation.headline}** (${recommendation.mode === "managed" ? "Managed GTM" : "Assisted GTM"})`);
  lines.push(recommendation.rationale);
  if (recommendation.scopeModules.length > 0) {
    lines.push(`Suggested Scope: ${recommendation.scopeModules.join(" · ")}`);
  }
  lines.push("");

  lines.push("## 7. Next Step");
  if (recommendation.bookingUrl) {
    lines.push(
      `${recommendation.bookingCtaLabel}: ${recommendation.bookingUrl}`,
    );
  } else {
    lines.push(
      `${recommendation.bookingCtaLabel} — reply directly in this room to confirm a time with the Marvoz team.`,
    );
  }

  if (sources.length > 0) {
    lines.push("");
    lines.push("## Evidence Sources Referenced");
    for (const s of sources.slice(0, 20)) {
      lines.push(`- ${s.label}${s.url ? ` — ${s.url}` : ""}`);
    }
  }

  return lines.join("\n").trim();
}

function assertSafeClientText(text: string): void {
  const trimmed = text.trim();
  if (trimmed.length < 80) {
    throw new Problem(
      "Client-facing report text must be at least 80 characters before approval.",
      400,
    );
  }
  const unsafePatterns: Array<{ re: RegExp; reason: string }> = [
    {
      re: /\b(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{12,})\b/i,
      reason: "Potential API key or bearer token detected in client-facing text.",
    },
    {
      re: /\[INTERNAL\]|\bDO NOT SHARE\b|\bINTERNAL ONLY\b/i,
      reason: "Internal-only marker detected in client-facing report text.",
    },
  ];
  for (const check of unsafePatterns) {
    if (check.re.test(trimmed)) {
      throw new Problem(check.reason, 400);
    }
  }
}

function readExistingAudit(clientId: string, id: string): Item {
  const existing = items(clientId, "growth_audit").find((i) => i.id === id);
  if (!existing) {
    throw new Problem("Growth audit not found.", 404);
  }
  return existing;
}

// ============================================================================
// Main Section Executor
// ============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const labId = assertGrowthLab(ctx);

  switch (action) {
    case "summary": {
      const input = parseOrThrow(summaryPayloadSchema, payload ?? {});
      const visibleItems = filterItemsForRole(items(labId), ctx.role);
      const auditsList = visibleItems.filter((i) => i.kind === "growth_audit");
      const acquisitionByTarget = new Map<string, Item>();
      for (const it of visibleItems) {
        if (it.kind === "acquisition" && it.targetId && !acquisitionByTarget.has(it.targetId)) {
          acquisitionByTarget.set(it.targetId, it);
        }
      }

      const targets: AuditTargetSummary[] = ctx.campaign.targets.map((t) => {
        const domain = targetRootDomain(t);
        const matchedReports = listMatchedReportsForDomain(domain);
        const targetAudits = auditsList.filter((a) => a.targetId === t.id);
        const acq = acquisitionByTarget.get(t.id);
        return {
          id: t.id,
          company: t.company,
          source: t.source,
          domain,
          review: t.review,
          buyer: t.buyer,
          angle: t.angle,
          project: t.project,
          acquisition: acq
            ? {
                status: acq.status,
                score:
                  typeof acq.data.score === "number" &&
                  Number.isFinite(acq.data.score)
                    ? acq.data.score
                    : null,
                service: str(acq.data.service),
                reasons: strArr(acq.data.reasons),
              }
            : null,
          matchedReports,
          labResearchRowCount: countLabResearchRows(labId, domain),
          auditCount: targetAudits.length,
          latestAuditId: targetAudits[0]?.id ?? "",
          latestAuditStatus: targetAudits[0]?.status ?? "",
        };
      });

      const selectedTarget = input.targetId
        ? ctx.campaign.targets.find((t) => t.id === input.targetId)
        : undefined;
      const selectedDomain = selectedTarget
        ? targetRootDomain(selectedTarget)
        : "";

      const opportunities: LabOpportunityOption[] = visibleItems
        .filter(
          (i) =>
            (i.kind === "opportunity" || i.kind === "opportunity_dna") &&
            i.status !== "archived",
        )
        .map((i) => mapLabOpportunity(i, selectedTarget, selectedDomain));

      const result: AuditsSummaryResult = {
        labId,
        role: ctx.role,
        bookingDefault: defaultBookingUrl(),
        targets,
        opportunities,
        audits: auditsList,
      };
      return result;
    }

    case "generate": {
      const input = parseOrThrow(generatePayloadSchema, payload ?? {});
      const target = ctx.campaign.targets.find((t) => t.id === input.targetId);
      if (!target) {
        throw new Problem("Target does not exist in Marvoz Growth Lab.", 404);
      }

      const existing = input.id ? readExistingAudit(labId, input.id) : null;
      if (existing && existing.targetId !== target.id) {
        throw new Problem("Audit target cannot be changed.", 400);
      }

      const rootDomain = targetRootDomain(target);
      const report = loadMatchedReport(rootDomain, input.reportId || undefined);
      const salesResearch = loadSalesResearch(rootDomain, report?.id);
      const labResearchNotes = loadLabResearchRows(labId, rootDomain);

      const visibleItems = filterItemsForRole(items(labId), ctx.role);
      const acquisitionItem =
        visibleItems.find(
          (i) => i.kind === "acquisition" && i.targetId === target.id,
        ) ?? null;
      const signalItems = visibleItems.filter(
        (i) => i.kind === "signal" && i.targetId === target.id,
      );

      const allowedOpps = new Map<string, LabOpportunityOption>();
      for (const it of visibleItems) {
        if (
          (it.kind === "opportunity" || it.kind === "opportunity_dna") &&
          it.status !== "archived"
        ) {
          allowedOpps.set(it.id, mapLabOpportunity(it, target, rootDomain));
        }
      }

      const selectedOpportunities: LabOpportunityOption[] = [];
      for (const oppId of input.opportunityIds) {
        const opp = allowedOpps.get(oppId);
        if (!opp) {
          throw new Problem(
            `Opportunity "${oppId}" is not available in Marvoz Growth Lab.`,
            400,
          );
        }
        selectedOpportunities.push(opp);
      }

      const cleanSupplied: SuppliedEvidence[] = input.suppliedEvidence.map(
        (ev, idx) => ({
          id: ev.id || `ev-${Date.now()}-${idx + 1}`,
          category: ev.category,
          title: ev.title,
          detail: ev.detail,
          source: ev.source,
          url: ev.url || "",
          observedAt: ev.observedAt || new Date().toISOString().slice(0, 10),
        }),
      );

      const analysis = buildGrowthAnalysis({
        target,
        rootDomain,
        report,
        salesResearch,
        labResearchNotes,
        opportunities: selectedOpportunities,
        suppliedEvidence: cleanSupplied,
        acquisitionItem,
        signalItems,
      });

      const bookingUrl =
        input.bookingUrl !== undefined
          ? input.bookingUrl
          : analysis.recommendation.bookingUrl;
      const bookingCtaLabel =
        input.bookingCtaLabel?.trim() ||
        analysis.recommendation.bookingCtaLabel;
      const recommendation: ServiceRecommendation = {
        ...analysis.recommendation,
        bookingUrl,
        bookingCtaLabel,
      };

      const assumptions = defaultAssumptionsForTarget(report, input.currency);
      const scenario = computeFinancialScenario(assumptions);

      const text = renderSafeClientReport({
        company: target.company,
        domain: rootDomain,
        matchedReportDate: report?.createdAt ?? "",
        matchedReportScore: report?.scoring?.overallScore ?? null,
        matchedReportGrade: report?.scoring?.grade ?? "",
        findings: analysis.findings,
        competitorBenchmark: analysis.competitorBenchmark,
        roadmap: analysis.roadmap,
        recommendation,
        assumptions,
        scenario,
        sources: analysis.sources,
      });

      const auditData: GrowthAuditData = {
        text,
        evidence: analysis.evidenceStrings,
        company: target.company,
        domain: rootDomain,
        matchedReportId: report?.id ?? "",
        matchedReportDate: report?.createdAt ?? "",
        matchedReportScore: report?.scoring?.overallScore ?? null,
        matchedReportGrade: report?.scoring?.grade ?? "",
        hasSalesResearch: Boolean(salesResearch),
        researchFactCount: salesResearch?.dataset.facts.length ?? 0,
        labResearchRowCount: labResearchNotes.length,
        competitorCount: analysis.competitorBenchmark.competitorCount,
        connectedOpportunityIds: selectedOpportunities.map((o) => o.id),
        suppliedEvidence: cleanSupplied,
        sources: analysis.sources,
        findings: analysis.findings,
        competitorBenchmark: analysis.competitorBenchmark,
        roadmap: analysis.roadmap,
        recommendation,
        financialScenario: {
          assumptions,
          results: scenario,
          disclaimer: SCENARIO_DISCLAIMER,
        },
        internalNotes: input.internalNotes ?? str(existing?.data?.internalNotes),
        approvedAt: "",
        approvedBy: "",
        pricingHandoff:
          (existing?.data?.pricingHandoff as PricingHandoff | null) ?? null,
        updatedBy: ctx.actor,
        aiPolishedAt: "",
      };

      const saved = put(
        labId,
        {
          kind: "growth_audit",
          targetId: target.id,
          title: `Growth Audit — ${target.company}`,
          status: "draft",
          due: "",
          data: auditData as unknown as Record<string, unknown>,
        },
        existing?.id,
      );

      audit(labId, ctx.actor, `audits:generated:${target.id}`);
      return { item: saved };
    }

    case "save": {
      const input = parseOrThrow(savePayloadSchema, payload ?? {});
      const existing = readExistingAudit(labId, input.id);
      const prev = existing.data as unknown as GrowthAuditData;
      const target = ctx.campaign.targets.find((t) => t.id === existing.targetId);
      if (!target) {
        throw new Problem("Target linked to this audit was not found.", 404);
      }

      const rootDomain = targetRootDomain(target);
      let findings = prev.findings;
      let competitorBenchmark = prev.competitorBenchmark;
      let sources = prev.sources ?? [];
      let evidence = input.evidence ?? prev.evidence ?? [];
      let roadmap = input.roadmap ?? prev.roadmap ?? [];
      let recommendation = input.recommendation ?? prev.recommendation;
      let suppliedEvidence: SuppliedEvidence[] = input.suppliedEvidence
        ? input.suppliedEvidence.map((ev, idx) => ({
            id: ev.id || `ev-${Date.now()}-${idx + 1}`,
            category: ev.category,
            title: ev.title,
            detail: ev.detail,
            source: ev.source,
            url: ev.url || "",
            observedAt: ev.observedAt || new Date().toISOString().slice(0, 10),
          }))
        : prev.suppliedEvidence ?? [];
      let connectedOpportunityIds =
        input.opportunityIds ?? prev.connectedOpportunityIds ?? [];

      if (input.reanalyze || input.suppliedEvidence !== undefined || input.opportunityIds !== undefined) {
        const visibleItems = filterItemsForRole(items(labId), ctx.role);
        const allowedOpps = new Map<string, LabOpportunityOption>();
        for (const it of visibleItems) {
          if (
            (it.kind === "opportunity" || it.kind === "opportunity_dna") &&
            it.status !== "archived"
          ) {
            allowedOpps.set(it.id, mapLabOpportunity(it, target, rootDomain));
          }
        }
        const selectedOpps: LabOpportunityOption[] = [];
        for (const oppId of connectedOpportunityIds) {
          const opp = allowedOpps.get(oppId);
          if (!opp) {
            throw new Problem(
              `Opportunity "${oppId}" is not available in Marvoz Growth Lab.`,
              400,
            );
          }
          selectedOpps.push(opp);
        }
        const report = loadMatchedReport(
          rootDomain,
          prev.matchedReportId || undefined,
        );
        const salesResearch = loadSalesResearch(rootDomain, report?.id);
        const labResearchNotes = loadLabResearchRows(labId, rootDomain);
        const acquisitionItem =
          visibleItems.find(
            (i) => i.kind === "acquisition" && i.targetId === target.id,
          ) ?? null;
        const signalItems = visibleItems.filter(
          (i) => i.kind === "signal" && i.targetId === target.id,
        );

        const rebuilt = buildGrowthAnalysis({
          target,
          rootDomain,
          report,
          salesResearch,
          labResearchNotes,
          opportunities: selectedOpps,
          suppliedEvidence,
          acquisitionItem,
          signalItems,
        });
        findings = rebuilt.findings;
        competitorBenchmark = rebuilt.competitorBenchmark;
        sources = rebuilt.sources;
        if (!input.evidence) evidence = rebuilt.evidenceStrings;
        if (!input.roadmap && input.reanalyze) roadmap = rebuilt.roadmap;
      }

      const assumptions =
        input.assumptions ??
        prev.financialScenario?.assumptions ??
        defaultAssumptionsForTarget(null, "INR");
      const scenarioResults = computeFinancialScenario(assumptions);

      const nextText = input.regenerateText
        ? renderSafeClientReport({
            company: target.company,
            domain: rootDomain,
            matchedReportDate: prev.matchedReportDate ?? "",
            matchedReportScore: prev.matchedReportScore ?? null,
            matchedReportGrade: prev.matchedReportGrade ?? "",
            findings,
            competitorBenchmark,
            roadmap,
            recommendation,
            assumptions,
            scenario: scenarioResults,
            sources,
          })
        : (input.text ?? prev.text ?? "");

      const nextData: GrowthAuditData = {
        ...prev,
        text: nextText,
        evidence,
        connectedOpportunityIds,
        suppliedEvidence,
        sources,
        findings,
        competitorBenchmark,
        roadmap,
        recommendation,
        financialScenario: {
          assumptions,
          results: scenarioResults,
          disclaimer: SCENARIO_DISCLAIMER,
        },
        internalNotes:
          input.internalNotes !== undefined
            ? input.internalNotes
            : prev.internalNotes ?? "",
        // Any substantive edit resets approval gate so staff explicitly reviews before Room sharing
        approvedAt: "",
        approvedBy: "",
        updatedBy: ctx.actor,
      };

      const saved = put(
        labId,
        {
          kind: "growth_audit",
          targetId: existing.targetId,
          title: input.title ?? existing.title,
          status: "draft",
          due: existing.due,
          data: nextData as unknown as Record<string, unknown>,
        },
        existing.id,
      );
      return { item: saved };
    }

    case "approve": {
      const input = parseOrThrow(approvePayloadSchema, payload ?? {});
      const existing = readExistingAudit(labId, input.id);
      const prev = existing.data as unknown as GrowthAuditData;

      const nextRecommendation: ServiceRecommendation = {
        ...prev.recommendation,
        bookingUrl:
          input.bookingUrl !== undefined
            ? input.bookingUrl
            : prev.recommendation?.bookingUrl ?? "",
        bookingCtaLabel:
          input.bookingCtaLabel ??
          prev.recommendation?.bookingCtaLabel ??
          "Book a 20-minute Growth Audit Walkthrough",
      };

      let nextText = (prev.text || "").trim();
      if (
        nextRecommendation.bookingUrl &&
        !nextText.includes(nextRecommendation.bookingUrl)
      ) {
        nextText = `${nextText}\n\n${nextRecommendation.bookingCtaLabel}: ${nextRecommendation.bookingUrl}`;
      }

      assertSafeClientText(nextText);

      const now = new Date().toISOString();
      const nextData: GrowthAuditData = {
        ...prev,
        text: nextText,
        recommendation: nextRecommendation,
        approvedAt: now,
        approvedBy: ctx.actor,
        updatedBy: ctx.actor,
      };

      const saved = put(
        labId,
        {
          kind: "growth_audit",
          targetId: existing.targetId,
          title: existing.title,
          status: "approved",
          due: existing.due,
          data: nextData as unknown as Record<string, unknown>,
        },
        existing.id,
      );

      audit(labId, ctx.actor, `audits:approved:${existing.id}`);
      return { item: saved };
    }

    case "reopen": {
      const input = parseOrThrow(idOnlySchema, payload ?? {});
      const existing = readExistingAudit(labId, input.id);
      const prev = existing.data as unknown as GrowthAuditData;

      const saved = put(
        labId,
        {
          kind: "growth_audit",
          targetId: existing.targetId,
          title: existing.title,
          status: "draft",
          due: existing.due,
          data: {
            ...prev,
            approvedAt: "",
            approvedBy: "",
            updatedBy: ctx.actor,
          } as unknown as Record<string, unknown>,
        },
        existing.id,
      );
      return { item: saved };
    }

    case "handoff_pricing": {
      const input = parseOrThrow(handoffPricingSchema, payload ?? {});
      const existing = readExistingAudit(labId, input.id);
      const prev = existing.data as unknown as GrowthAuditData;
      const target = ctx.campaign.targets.find((t) => t.id === existing.targetId);
      if (!target) {
        throw new Problem("Target linked to this audit was not found.", 404);
      }

      const mode: Mode =
        input.recommendedMode ?? prev.recommendation?.mode ?? "managed";
      const scopeSummary =
        input.scopeSummary?.trim() ||
        (prev.recommendation?.scopeModules?.length
          ? prev.recommendation.scopeModules.join(" · ")
          : `${mode === "managed" ? "Managed GTM" : "Assisted GTM"} 90-day scope`);

      const baseCase = prev.financialScenario?.results?.cases?.find(
        (c) => c.key === "base",
      );
      const currency = prev.financialScenario?.assumptions?.currency ?? "INR";
      const scenarioSummary = baseCase
        ? `Illustrative base assumption (${currency}, unverified): +${baseCase.incrementalMonthlyQualified} qualified leads/mo, ${formatMoney(baseCase.incrementalQuarterlyRevenue, currency)}/qtr upside`
        : "Scenario assumptions pending discovery confirmation";

      const now = new Date().toISOString();
      const handoff: PricingHandoff = {
        auditId: existing.id,
        targetId: existing.targetId,
        recommendedMode: mode,
        scopeSummary,
        scenarioSummary,
        notes: input.notes?.trim() ?? "",
        handedOffAt: now,
        handedOffBy: ctx.actor,
      };

      const savedAudit = put(
        labId,
        {
          kind: "growth_audit",
          targetId: existing.targetId,
          title: existing.title,
          status: existing.status,
          due: existing.due,
          data: {
            ...prev,
            pricingHandoff: handoff,
            updatedBy: ctx.actor,
          } as unknown as Record<string, unknown>,
        },
        existing.id,
      );

      // Persist an explicit staff handoff task in Growth Lab (no collision with admin-only pricing item schema)
      const existingTask = items(labId, "task").find(
        (t) =>
          t.targetId === existing.targetId &&
          t.data.category === "pricing_handoff" &&
          t.status === "open",
      );
      const taskNote = [
        `Growth Audit handoff for ${target.company} (${mode === "managed" ? "Managed GTM" : "Assisted GTM"}).`,
        `Scope: ${scopeSummary}.`,
        scenarioSummary,
        handoff.notes ? `Handoff note: ${handoff.notes}` : "",
      ]
        .filter(Boolean)
        .join(" ");

      const task = put(
        labId,
        {
          kind: "task",
          targetId: existing.targetId,
          title: `Prepare pricing proposal — ${target.company}`,
          status: "open",
          due: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
          data: {
            owner: "staff",
            category: "pricing_handoff",
            auditId: existing.id,
            recommendedMode: mode,
            note: taskNote,
            outcome: "",
          },
        },
        existingTask?.id,
      );

      audit(labId, ctx.actor, `audits:handoff_pricing:${existing.id}`);
      return {
        item: savedAudit,
        task,
        canOpenPricing: ctx.role === "admin",
      };
    }

    case "polish_ai": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Only administrators can run optional AI drafting.",
          403,
        );
      }
      const input = parseOrThrow(polishAiSchema, payload ?? {});
      const existing = readExistingAudit(labId, input.id);
      const prev = existing.data as unknown as GrowthAuditData;
      if (!prev.text?.trim()) {
        throw new Problem("Generate or write a draft before running AI polish.", 400);
      }

      // Only pass strictly buyer-safe target evidence and draft text — never internalNotes or agency costs
      const prompt = [
        "You are polishing a client-facing B2B Growth & Leakage Audit prepared by Marvoz (Managed GTM / Assisted GTM).",
        "Rules:",
        "- Keep every factual claim strictly grounded in the provided draft and cited sources. Never invent stats, case studies, or verified financial losses.",
        "- Explicitly preserve the disclaimer that financial scenarios are illustrative estimates based on editable assumptions, NOT verified losses.",
        "- Keep the tone concise, executive, objective, and personalized to the target company.",
        "- Preserve the booking CTA URL if present.",
        input.focus ? `- Editor instruction: ${input.focus}` : "",
        "",
        "DRAFT TO POLISH:",
        prev.text,
      ]
        .filter(Boolean)
        .join("\n");

      try {
        const { response, model } = await generate(prompt, {
          config: { maxOutputTokens: 2800, temperature: 0.3 },
          timeout: 25_000,
        });
        const polished = (response.text || "").trim();
        if (!polished || polished.length < 80) {
          throw new Problem("AI returned an empty draft. Existing text kept.", 502);
        }
        assertSafeClientText(polished);

        const now = new Date().toISOString();
        const saved = put(
          labId,
          {
            kind: "growth_audit",
            targetId: existing.targetId,
            title: existing.title,
            status: "draft",
            due: existing.due,
            data: {
              ...prev,
              text: polished,
              approvedAt: "",
              approvedBy: "",
              aiPolishedAt: now,
              updatedBy: ctx.actor,
            } as unknown as Record<string, unknown>,
          },
          existing.id,
        );
        return { item: saved, model };
      } catch (err) {
        if (err instanceof Problem) throw err;
        if (err instanceof AiUnavailable) {
          throw new Problem(err.message, 503);
        }
        throw new Problem("Optional AI polish unavailable; deterministic report remains ready.", 503);
      }
    }

    case "delete": {
      const input = parseOrThrow(idOnlySchema, payload ?? {});
      remove(labId, "growth_audit", input.id);
      return { deleted: input.id };
    }

    default:
      throw new Problem(`Unknown audits action: ${action}`, 400);
  }
}
