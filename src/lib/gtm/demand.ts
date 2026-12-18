import { z } from "zod";
import { campaignDisplayName, type Campaign, type Target } from "@/lib/sales/campaign";
import type { Context, Draft, Item } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
} from "./store";

// ---------------------------------------------------------------------------
// Public Types & Constants (Safe for `import type` in Client Components)
// ---------------------------------------------------------------------------

export const DEMAND_PATTERNS = [
  "product_lifecycle",
  "award_subcontracting",
  "hiring_outsourcing",
  "displacement",
  "champion_moves",
  "regulatory_deadlines",
  "future_buyer_calendar",
  "cross_industry_mapping",
] as const;

export type DemandPattern = (typeof DEMAND_PATTERNS)[number];

export const DEMAND_PATTERN_LABELS: Record<DemandPattern, string> = {
  product_lifecycle: "Product Lifecycle",
  award_subcontracting: "Award & Subcontracting",
  hiring_outsourcing: "Hiring & Outsourcing",
  displacement: "Incumbent Displacement",
  champion_moves: "Champion Moves",
  regulatory_deadlines: "Regulatory Deadlines",
  future_buyer_calendar: "Future Buyer Calendar",
  cross_industry_mapping: "Cross-Industry Mapping",
};

export const DISCONFIRMATION_CATEGORIES = [
  "no_budget",
  "wrong_timing",
  "incumbent_locked",
  "not_outsourcing",
  "champion_left",
  "scope_mismatch",
  "excluded",
  "other",
] as const;

export type DisconfirmationCategory = (typeof DISCONFIRMATION_CATEGORIES)[number];

export const OPPORTUNITY_DNA_STATUSES = [
  "open",
  "validated",
  "rejected",
  "stale",
] as const;

export type OpportunityDnaStatus = (typeof OPPORTUNITY_DNA_STATUSES)[number];

export type ObservedFact = {
  id: string;
  sourceKind: string;
  sourceFamily:
    | "signal"
    | "crm"
    | "relationship"
    | "radar"
    | "engage"
    | "demand_event"
    | "target_confirmation";
  sourceId: string;
  sourceLabel: string;
  category: DemandPattern;
  summary: string;
  observedAt: string;
  url?: string;
  weight: number;
  decayedWeight: number;
  ageDays: number;
  isFutureWindow?: boolean;
};

export type DemandHypothesis = {
  id: string;
  category: DemandPattern;
  statement: string;
  basis: string;
  confidence: "low" | "medium" | "high";
  status: "unverified" | "validated" | "disconfirmed";
};

export type DnaAlignment = {
  aligned: boolean;
  dnaItemId: string;
  dnaStatus: "approved" | "unapproved_fallback" | "missing";
  matchedIndustries: string[];
  matchedRoles: string[];
  matchedTriggers: string[];
  matchedChannels: string[];
  matchedMetrics: string[];
  crossIndustryBridge: string;
  rationale: string;
};

export type DemandContact = {
  id?: string;
  name: string;
  role: string;
  email?: string;
  committeeRole: string;
  seniority: string;
  source: string;
  verified: boolean;
};

export type BuyerRoleCoverage = {
  role: string;
  committeeRole: string;
  coverage: "covered" | "missing";
  contactName?: string;
  source: string;
};

export type TimingProfile = {
  urgency: "immediate" | "near_term" | "upcoming" | "watch";
  windowStart: string;
  windowEnd: string;
  triggerDate: string;
  deadlineDate: string;
  rationale: string;
  freshnessScore: number;
  decayStatus: "fresh" | "aging" | "stale";
};

export type OutsourcingProfile = {
  likelihood: "observed" | "inferred" | "unknown";
  indicators: string[];
  makeVsBuyNote: string;
  capacityGapEvidence: string[];
};

export type BudgetEvidence = {
  status: "confirmed" | "indicated" | "unverified";
  signals: string[];
  estimatedValueInr: number | null;
  sourceNote: string;
};

export type PilotOffer = {
  title: string;
  scope: string;
  duration: string;
  proofPoint: string;
  cta: string;
  deliveryMode: "managed" | "assisted";
};

export type RecommendedAction = {
  action: string;
  channel: string;
  owner: "staff" | "client";
  priority: "P0" | "P1" | "P2";
  rationale: string;
  targetSection: "engage" | "sales" | "rooms" | "discover" | "relationships";
};

export type CorroborationBreakdown = {
  factor: string;
  points: number;
  detail: string;
};

export type CorroborationSummary = {
  score: number;
  rawScore: number;
  decayedScore: number;
  sourceCount: number;
  distinctSources: string[];
  crmSignalCount: number;
  relationshipSignalCount: number;
  liveSignalCount: number;
  radarSignalCount: number;
  breakdown: CorroborationBreakdown[];
  confidence: "insufficient" | "low" | "moderate" | "high";
};

export type DecayProfile = {
  halfLifeDays: number;
  newestEvidenceAt: string;
  oldestEvidenceAt: string;
  averageAgeDays: number;
  decayFactor: number;
  staleThresholdDays: number;
  isStale: boolean;
  note: string;
};

export type DisconfirmationEntry = {
  id: string;
  reason: string;
  category: DisconfirmationCategory;
  source: string;
  recordedBy: string;
  recordedAt: string;
  penalty: number;
  automatic: boolean;
};

export type CrossIndustryMappingEntry = {
  mapId?: string;
  sourceIndustry: string;
  targetIndustry: string;
  sharedNeed: string;
  transferableProof: string;
  confidence: "low" | "medium" | "high";
};

export type FutureCalendarEntry = {
  id: string;
  targetId: string;
  company: string;
  eventType:
    | "regulatory_deadline"
    | "procurement_cycle"
    | "renewal_window"
    | "product_milestone"
    | "exhibition"
    | "award_window"
    | "champion_checkin"
    | "deal_milestone";
  pattern: DemandPattern;
  title: string;
  expectedDate: string;
  prepLeadDays: number;
  prepStartDate: string;
  daysUntil: number;
  prepStatus: "overdue" | "prep_now" | "upcoming" | "future";
  source: string;
  recommendedPrep: string;
};

export type ValidationState = {
  status: "pending" | "validated" | "rejected";
  decidedBy: string;
  decidedAt: string;
  note: string;
  taskId: string;
  dealId: string;
  activityId: string;
  proposalId: string;
  roomReady: boolean;
};

export type OpportunityDnaData = {
  text: string;
  hypothesis: string;
  evidence: string[];
  next: string;
  company: string;
  patterns: DemandPattern[];
  observedFacts: ObservedFact[];
  hypotheses: DemandHypothesis[];
  dnaAlignment: DnaAlignment;
  contacts: DemandContact[];
  buyerRoles: BuyerRoleCoverage[];
  timing: TimingProfile;
  outsourcing: OutsourcingProfile;
  budgetEvidence: BudgetEvidence;
  pilotOffer: PilotOffer;
  recommendedAction: RecommendedAction;
  corroboration: CorroborationSummary;
  decay: DecayProfile;
  disconfirmations: DisconfirmationEntry[];
  crossIndustryMapping: CrossIndustryMappingEntry | null;
  calendarEntry: FutureCalendarEntry | null;
  validation: ValidationState;
  engineMeta: {
    synthesizedAt: string;
    lastRefreshedAt: string;
    refreshCount: number;
    refreshSource: "manual" | "workflow" | "agent" | "event";
    zeroSpend: true;
  };
};

// ---------------------------------------------------------------------------
// Zod Schemas
// ---------------------------------------------------------------------------

const optionalIsoDate = z.union([z.literal(""), z.iso.date()]).optional().default("");

const optionalUrl = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .max(500)
      .pipe(z.url({ protocol: /^https?$/ })),
  ])
  .optional()
  .default("");

const summarySchema = z.strictObject({}).optional().default({});

const refreshSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  maxTargets: z.number().int().min(1).max(50).optional().default(25),
  refreshSource: z
    .enum(["manual", "workflow", "agent", "event"])
    .optional()
    .default("manual"),
});

const logEventSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  title: z.string().trim().min(3).max(200),
  pattern: z.enum(DEMAND_PATTERNS),
  observedAt: optionalIsoDate,
  deadlineDate: optionalIsoDate,
  prepLeadDays: z.number().int().min(0).max(365).optional().default(30),
  source: z.string().trim().min(2).max(160),
  url: optionalUrl,
  evidence: z.string().trim().min(5).max(1600),
  budgetSignal: z.string().trim().max(400).optional().default(""),
  outsourcingSignal: z.string().trim().max(400).optional().default(""),
  contactName: z.string().trim().max(120).optional().default(""),
  contactRole: z.string().trim().max(120).optional().default(""),
  crossIndustryFrom: z.string().trim().max(120).optional().default(""),
  crossIndustryTo: z.string().trim().max(120).optional().default(""),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const addDisconfirmationSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  category: z.enum(DISCONFIRMATION_CATEGORIES),
  reason: z.string().trim().min(3).max(800),
  source: z.string().trim().max(160).optional().default("staff_review"),
});

const validateSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  note: z.string().trim().max(1000).optional().default(""),
  createTask: z.boolean().optional().default(true),
  taskTitle: z.string().trim().max(200).optional().default(""),
  taskOwner: z.enum(["staff", "client"]).optional().default("staff"),
  taskDue: optionalIsoDate,
  promoteToSales: z.boolean().optional().default(false),
  dealTitle: z.string().trim().max(200).optional().default(""),
  dealValue: z.number().finite().min(0).max(1_000_000_000).optional().default(0),
  dealDue: optionalIsoDate,
  prepareRoomHandoff: z.boolean().optional().default(false),
});

const rejectSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  category: z.enum(DISCONFIRMATION_CATEGORIES),
  reason: z.string().trim().min(3).max(1000),
  createFollowUpTask: z.boolean().optional().default(false),
  revisitDate: optionalIsoDate,
});

const saveCrossIndustrySchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(3).max(180),
  sourceIndustry: z.string().trim().min(2).max(120),
  targetIndustry: z.string().trim().min(2).max(120),
  sharedNeed: z.string().trim().min(4).max(400),
  triggerKeywords: z.array(z.string().trim().min(1).max(80)).min(1).max(15),
  targetRoles: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
  transferableProof: z.string().trim().max(600).optional().default(""),
  pilotOfferTemplate: z.string().trim().max(600).optional().default(""),
  active: z.boolean().optional().default(true),
});

const setupRefreshWorkflowSchema = z.strictObject({
  intervalMinutes: z.number().int().min(60).max(43200).optional().default(1440),
  activate: z.boolean().optional().default(true),
  maxTargetsPerRun: z.number().int().min(1).max(20).optional().default(10),
});

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

function parseOrThrow<T>(schema: z.ZodType<T>, payload: unknown): T {
  const res = schema.safeParse(payload ?? {});
  if (!res.success) {
    const issue = res.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `Invalid input: ${path}${issue?.message ?? "check required fields"}.`,
      400,
    );
  }
  return res.data;
}

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function isoDateUtc(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const base = Date.parse(isoDate);
  if (!Number.isFinite(base)) return "";
  return isoDateUtc(base + deltaDays * 86400000);
}

function daysBetweenMs(fromIso: string, toMs: number): number {
  const parsed = Date.parse(fromIso);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor((toMs - parsed) / 86400000));
}

function daysUntilDate(isoDate: string, nowMs: number): number {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return 0;
  return Math.ceil((parsed - nowMs) / 86400000);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pattern Classification Regexes (Deterministic, Multi-Industry)
// ---------------------------------------------------------------------------

const PATTERN_RULES: Array<{ pattern: DemandPattern; re: RegExp }> = [
  {
    pattern: "regulatory_deadlines",
    re: /\b(regulat(?:ory|ion)|compliance|mandate|statutory|iso\s?\d+|bis\b|fda\b|ce\s+mark|rohs|reach|cbam|esg|soc\s?2|dpdp|gdpr|hipaa|rbi\b|sebi\b|certification|audit\s+deadline|cutoff|inspection)\b/i,
  },
  {
    pattern: "award_subcontracting",
    re: /\b(award(?:ed)?|subcontract(?:or|ing)?|prime\s+contract|epc\b|tender|rfq\b|rfp\b|turnkey|tier[- ]?[123]|consortium|project\s+notice|work\s+order|empanel(?:ment|led)|contract\s+win)\b/i,
  },
  {
    pattern: "product_lifecycle",
    re: /\b(product\s+launch|npi\b|new\s+product|prototyp(?:e|ing)|pilot\s+batch|mass\s+production|tooling|bom\b|redesign|eol\b|end[- ]of[- ]life|obsolescence|v2\b|next[- ]gen|sku\s+expansion|platform\s+migration|commissioning|plant\s+ramp)\b/i,
  },
  {
    pattern: "hiring_outsourcing",
    re: /\b(hiring|job\s+opening|recruit(?:ing|ment)|outsourc(?:e|ing)|contract\s+manufactur|managed\s+service|staff\s+augmentation|capacity\s+gap|bandwidth|external\s+partner|vendor\s+search|backlog|headcount)\b/i,
  },
  {
    pattern: "displacement",
    re: /\b(displac(?:e|ement)|incumbent|switch(?:ing)?\s+(?:vendor|supplier|provider)|competitor|sunset|price\s+hike|outage|quality\s+issue|delivery\s+delay|late\s+delivery|re-?bid|renewal\s+window|churn|migrating\s+away)\b/i,
  },
  {
    pattern: "champion_moves",
    re: /\b(champion|joined\s+as|new\s+(?:vp|director|head|cto|coo|cfo|ceo|gm|plant\s+head)|promoted|alumni|warm\s+intro|referral|former\s+(?:buyer|client|colleague)|moved\s+to|leadership\s+change|executive\s+sponsor)\b/i,
  },
  {
    pattern: "future_buyer_calendar",
    re: /\b(fiscal\s+year|q[1-4]\s+budget|budget\s+cycle|annual\s+contract|renewal\s+date|exhibition|trade\s+show|expo\b|conference|commissioning\s+date|go[- ]live|next\s+quarter|fy\d{2,4})\b/i,
  },
];

const OUTSOURCING_OBSERVED_RE =
  /\b(outsourc(?:e|ing)|subcontract(?:or|ing)?|rfq\b|rfp\b|tender|vendor\s+search|contract\s+manufactur|external\s+partner|managed\s+service|empanel|supplier\s+qualification)\b/i;

const OUTSOURCING_INFERRED_RE =
  /\b(hiring|capacity\s+gap|backlog|scale|expansion|new\s+plant|product\s+launch|npi\b|commissioning|compliance\s+deadline)\b/i;

const BUDGET_INDICATED_RE =
  /\b(fund(?:ed|ing)|series\s+[a-d]|capex|budget|grant|invest(?:ment|ing)|award(?:ed)?|tender|rfq\b|expansion|new\s+facility|order\s+book)\b/i;

const NEGATIVE_REPLY_RE =
  /\b(unsubscribe|opt[- ]?out|spam|stop|not\s+interested|not_now|objection|declined|negative|do\s+not\s+contact)\b/i;

const POSITIVE_REPLY_RE =
  /\b(positive|interest(?:ed)?|meeting|referral|question|book(?:ed)?|demo|rfq|proposal|qualified|pricing|intro|agreed)\b/i;

const DISCONFIRM_REL_RE =
  /\b(left\s+company|departed|resigned|frozen|hiring\s+freeze|budget\s+cut|cancelled|went\s+cold|blocked|declined)\b/i;

function classifyPatternsFromText(
  text: string,
  fallback: DemandPattern = "hiring_outsourcing",
): DemandPattern[] {
  const hits: DemandPattern[] = [];
  for (const rule of PATTERN_RULES) {
    if (rule.re.test(text)) hits.push(rule.pattern);
  }
  return hits.length > 0 ? hits : [fallback];
}

function mapSignalCategoryToPattern(category: string, text: string): DemandPattern {
  const cat = category.toLowerCase();
  if (cat === "rfp_tender") return "award_subcontracting";
  if (cat === "product") return "product_lifecycle";
  if (cat === "hiring") return "hiring_outsourcing";
  if (cat === "leadership" || cat === "dormant_recovery") return "champion_moves";
  const inferred = classifyPatternsFromText(text, "hiring_outsourcing");
  return inferred[0];
}

function mapRadarTypeToPattern(type: string, text: string): DemandPattern {
  if (type === "rfq_tender" || type === "project_notice") return "award_subcontracting";
  if (type === "competitor_intel" || type === "reverse_gtm") return "displacement";
  if (type === "exhibition") return "future_buyer_calendar";
  if (type === "customer_lookalike" || type === "channel_distributor") {
    const inferred = classifyPatternsFromText(text, "cross_industry_mapping");
    return inferred[0];
  }
  return classifyPatternsFromText(text, "award_subcontracting")[0];
}

// ---------------------------------------------------------------------------
// Business DNA & Proof Extraction (Strictly Approved & Non-Admin-Only)
// ---------------------------------------------------------------------------

type ApprovedDnaContext = {
  dnaItemId: string;
  dnaStatus: "approved" | "unapproved_fallback" | "missing";
  dnaTitle: string;
  text: string;
  industries: string[];
  channels: string[];
  roles: string[];
  triggers: string[];
  stages: string[];
  metrics: string[];
  proofPoints: string[];
};

function extractApprovedDnaContext(
  campaign: Campaign,
  visibleItems: Item[],
): ApprovedDnaContext {
  const approvedDnas = visibleItems.filter(
    (it) => it.kind === "business_dna" && it.status === "approved",
  );
  const approvedPassports = visibleItems.filter(
    (it) => it.kind === "passport" && it.status === "approved",
  );
  const publishedCaseStudies = visibleItems.filter(
    (it) =>
      it.kind === "case_study" &&
      it.status === "published" &&
      it.data.consent === true,
  );
  const approvedKnowledge = visibleItems.filter(
    (it) =>
      it.kind === "knowledge" &&
      it.status === "approved" &&
      str(it.data.confidentiality) !== "internal",
  );

  const proofPoints: string[] = [];
  for (const cs of publishedCaseStudies) {
    const txt = str(cs.data.text);
    proofPoints.push(
      txt ? `${cs.title}: ${txt.slice(0, 180)}` : cs.title,
    );
  }
  for (const k of approvedKnowledge.slice(0, 3)) {
    const sum = str(k.data.summary) || str(k.data.text).slice(0, 160);
    if (sum) proofPoints.push(`${k.title}: ${sum}`);
  }
  if (campaign.proof.trim()) {
    proofPoints.push(campaign.proof.trim().slice(0, 220));
  }

  if (approvedDnas.length > 0) {
    const primary = approvedDnas[0];
    const d = asRec(primary.data);
    const industries = uniq([
      ...strList(d.industries),
      ...approvedPassports.flatMap((p) => strList(p.data.industries)),
    ]);
    const channels = uniq(strList(d.channels));
    const campaignRoles = campaign.roles
      .split(/[,;/\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 12);
    const roles = uniq([...strList(d.roles), ...campaignRoles]);
    const triggers = uniq(strList(d.triggers));
    const stages = uniq(strList(d.stages));
    const metrics = uniq(strList(d.metrics));
    return {
      dnaItemId: primary.id,
      dnaStatus: "approved",
      dnaTitle: primary.title,
      text: str(d.text),
      industries,
      channels,
      roles,
      triggers,
      stages,
      metrics,
      proofPoints: uniq(proofPoints),
    };
  }

  // Fallback to approved passport + campaign strategy fields (explicitly flagged as fallback)
  const passportIndustries = approvedPassports.flatMap((p) =>
    strList(p.data.industries),
  );
  const fallbackRoles = campaign.roles
    .split(/[,;/\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 12);
  const fallbackIndustries = uniq([
    ...passportIndustries,
    ...campaign.market
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3)
      .slice(0, 5),
  ]);

  const hasFallback =
    approvedPassports.length > 0 ||
    Boolean(campaign.offer.trim() || campaign.market.trim() || campaign.roles.trim());

  return {
    dnaItemId: approvedPassports[0]?.id ?? "",
    dnaStatus: hasFallback ? "unapproved_fallback" : "missing",
    dnaTitle: approvedPassports[0]?.title ?? "",
    text: [campaign.offer, campaign.market].filter(Boolean).join(" — "),
    industries: fallbackIndustries,
    channels: ["email", "linkedin"],
    roles: fallbackRoles,
    triggers: [],
    stages: [],
    metrics: [],
    proofPoints: uniq(proofPoints),
  };
}

// ---------------------------------------------------------------------------
// Exponential Time Decay & Corroboration Scoring
// ---------------------------------------------------------------------------

const DEFAULT_HALF_LIFE_DAYS = 30;
const STALE_THRESHOLD_DAYS = 45;

function computeDecayedWeight(
  weight: number,
  observedAt: string,
  nowMs: number,
  isFutureWindow = false,
): { ageDays: number; decayedWeight: number } {
  if (isFutureWindow) {
    return { ageDays: 0, decayedWeight: Number(weight.toFixed(2)) };
  }
  const ageDays = daysBetweenMs(observedAt, nowMs);
  const factor = Math.pow(0.5, ageDays / DEFAULT_HALF_LIFE_DAYS);
  const decayed = Math.max(0.5, weight * factor);
  return { ageDays, decayedWeight: Number(decayed.toFixed(2)) };
}

function makeDisconfirmationPenalty(category: DisconfirmationCategory): number {
  switch (category) {
    case "excluded":
      return 35;
    case "no_budget":
    case "incumbent_locked":
    case "not_outsourcing":
      return 25;
    case "champion_left":
    case "scope_mismatch":
    case "wrong_timing":
      return 20;
    default:
      return 15;
  }
}

// ---------------------------------------------------------------------------
// Core Opportunity DNA Synthesis for a Target (Zero Spend, Deterministic)
// ---------------------------------------------------------------------------

function buildTargetOpportunityDna(params: {
  ctx: Context;
  target: Target;
  visibleItems: Item[];
  dnaCtx: ApprovedDnaContext;
  crossMaps: Item[];
  existingDna?: Item;
  refreshSource: "manual" | "workflow" | "agent" | "event";
  nowMs: number;
}): {
  title: string;
  status: OpportunityDnaStatus;
  due: string;
  data: OpportunityDnaData;
} {
  const {
    ctx,
    target,
    visibleItems,
    dnaCtx,
    crossMaps,
    existingDna,
    refreshSource,
    nowMs,
  } = params;
  const today = isoDateUtc(nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const companyLower = target.company.toLowerCase();

  // Filter target-relevant items across all client sources
  const targetSignals = visibleItems.filter(
    (it) => it.kind === "signal" && it.targetId === target.id,
  );
  const targetContacts = visibleItems.filter(
    (it) => it.kind === "contact" && it.targetId === target.id,
  );
  const targetDeals = visibleItems.filter(
    (it) => it.kind === "deal" && it.targetId === target.id,
  );
  const targetMeetings = visibleItems.filter(
    (it) => it.kind === "meeting" && it.targetId === target.id,
  );
  const targetActivities = visibleItems.filter(
    (it) => it.kind === "activity" && it.targetId === target.id,
  );
  const targetMessages = visibleItems.filter(
    (it) => it.kind === "message" && it.targetId === target.id,
  );
  const targetEvents = visibleItems.filter(
    (it) => it.kind === "demand_event" && it.targetId === target.id,
  );
  const targetRelationships = visibleItems.filter(
    (it) =>
      it.kind === "relationship_event" &&
      (it.targetId === target.id ||
        (!it.targetId &&
          `${it.title} ${str(it.data.text)} ${str(it.data.company)} ${str(it.data.toCompany)}`
            .toLowerCase()
            .includes(companyLower))),
  );
  const targetRadar = visibleItems.filter(
    (it) =>
      it.kind === "opportunity" &&
      (it.targetId === target.id ||
        str(it.data.promotedTargetId) === target.id ||
        (str(it.data.organization).toLowerCase() !== "" &&
          str(it.data.organization).toLowerCase().includes(companyLower))),
  );
  const targetDormant = visibleItems.filter(
    (it) =>
      it.kind === "dormant" &&
      (it.targetId === target.id ||
        it.title.toLowerCase().includes(companyLower)),
  );
  const targetDealIds = new Set(targetDeals.map((d) => d.id));
  const targetCrmSyncs = visibleItems.filter((it) => {
    if (it.kind !== "crm_sync") return false;
    const results = Array.isArray(it.data.results)
      ? (it.data.results as Array<Record<string, unknown>>)
      : [];
    const preview = Array.isArray(it.data.payloadPreview)
      ? (it.data.payloadPreview as Array<Record<string, unknown>>)
      : [];
    return [...results, ...preview].some(
      (r) =>
        targetDealIds.has(str(r.dealId)) ||
        str(r.targetCompany).toLowerCase() === companyLower,
    );
  });

  // 1. Collect Observed Facts (Strictly Concrete Events/Signals)
  const observedFacts: ObservedFact[] = [];
  const autoDisconfirmations: DisconfirmationEntry[] = [];
  const calendarCandidates: FutureCalendarEntry[] = [];
  const budgetSignals: string[] = [];
  let confirmedBudget = false;
  let indicatedBudget = false;
  let estimatedValueInr: number | null = null;

  const outsourcingObserved: string[] = [];
  const outsourcingInferred: string[] = [];

  const pushFact = (fact: Omit<ObservedFact, "ageDays" | "decayedWeight">) => {
    const { ageDays, decayedWeight } = computeDecayedWeight(
      fact.weight,
      fact.observedAt,
      nowMs,
      fact.isFutureWindow,
    );
    observedFacts.push({ ...fact, ageDays, decayedWeight });
  };

  // 1a. Target confirmed project / permission signals
  if (target.projectConfirmed && target.project.trim()) {
    confirmedBudget = true;
    budgetSignals.push(`Confirmed active project: ${target.project.trim()}`);
    const pats = classifyPatternsFromText(
      `${target.project} ${target.projectEvidence} ${target.angle}`,
      "award_subcontracting",
    );
    pushFact({
      id: `target-project:${target.id}`,
      sourceKind: "target",
      sourceFamily: "target_confirmation",
      sourceId: target.id,
      sourceLabel: "Campaign Target Confirmation",
      category: pats[0],
      summary: `Confirmed project "${target.project.trim()}" (${target.projectEvidence.trim().slice(0, 140)})`,
      observedAt: nowIso,
      url: target.source || undefined,
      weight: 22,
    });
  }

  if (target.followUp && target.followUp >= today) {
    const daysUntil = daysUntilDate(target.followUp, nowMs);
    calendarCandidates.push({
      id: `cal:followup:${target.id}`,
      targetId: target.id,
      company: target.company,
      eventType: "procurement_cycle",
      pattern: "future_buyer_calendar",
      title: `Scheduled follow-up window with ${target.company}`,
      expectedDate: target.followUp,
      prepLeadDays: 7,
      prepStartDate: addDaysIso(target.followUp, -7) || target.followUp,
      daysUntil,
      prepStatus:
        daysUntil < 0
          ? "overdue"
          : daysUntil <= 7
            ? "prep_now"
            : daysUntil <= 30
              ? "upcoming"
              : "future",
      source: "target_followup",
      recommendedPrep: target.next || "Prepare updated proof & pilot brief before follow-up date.",
    });
  }

  if (target.review === "Excluded") {
    autoDisconfirmations.push({
      id: `auto:excluded:${target.id}`,
      reason: "Target is marked Excluded in campaign.",
      category: "excluded",
      source: "campaign_target",
      recordedBy: "system",
      recordedAt: nowIso,
      penalty: 35,
      automatic: true,
    });
  }
  if (target.permission === "Declined" || target.permission === "Withdrawn") {
    autoDisconfirmations.push({
      id: `auto:permission:${target.id}`,
      reason: `Buyer introduction permission is ${target.permission}${target.permissionEvidence ? `: ${target.permissionEvidence.slice(0, 160)}` : ""}.`,
      category: "wrong_timing",
      source: "campaign_target",
      recordedBy: "system",
      recordedAt: nowIso,
      penalty: 35,
      automatic: true,
    });
  }

  // 1b. Live Signals from Discover
  for (const sig of targetSignals) {
    const ev = str(sig.data.evidence);
    const cat = str(sig.data.category, "market");
    const sev = str(sig.data.severity, "medium");
    const obsAt = str(sig.data.observedAt) || sig.createdAt;
    const textBlob = `${sig.title} ${ev}`;
    const pattern = mapSignalCategoryToPattern(cat, textBlob);
    const baseWeight = sev === "high" ? 16 : sev === "low" ? 8 : 12;

    if (cat === "funding") {
      indicatedBudget = true;
      budgetSignals.push(`Funding signal: ${sig.title}`);
    } else if (BUDGET_INDICATED_RE.test(textBlob)) {
      indicatedBudget = true;
      budgetSignals.push(`Signal budget cue: ${sig.title}`);
    }
    if (OUTSOURCING_OBSERVED_RE.test(textBlob)) {
      outsourcingObserved.push(`Signal (${cat}): ${sig.title}`);
    } else if (OUTSOURCING_INFERRED_RE.test(textBlob)) {
      outsourcingInferred.push(`Capacity/growth signal (${cat}): ${sig.title}`);
    }

    pushFact({
      id: `sig:${sig.id}`,
      sourceKind: "signal",
      sourceFamily: "signal",
      sourceId: sig.id,
      sourceLabel: `Discover Signal (${cat})`,
      category: pattern,
      summary: ev ? `${sig.title} — ${ev.slice(0, 160)}` : sig.title,
      observedAt: obsAt,
      url: str(sig.data.url) || undefined,
      weight: baseWeight,
    });
  }

  // 1c. Radar Opportunities (RFQs, tenders, competitor intel, exhibitions, lookalikes)
  for (const opp of targetRadar) {
    const oppType = str(opp.data.type, "project_notice");
    const oppSummary = str(opp.data.summary);
    const deadline = str(opp.data.deadline) || opp.due;
    const estVal = typeof opp.data.estimatedValueInr === "number" ? opp.data.estimatedValueInr : null;
    const bidDec = asRec(opp.data.bidDecision);
    const catMeta = asRec(opp.data.categoryMeta);
    const textBlob = `${opp.title} ${oppSummary} ${JSON.stringify(catMeta)}`;
    const pattern = mapRadarTypeToPattern(oppType, textBlob);

    if (estVal !== null && estVal > 0) {
      confirmedBudget = true;
      estimatedValueInr = Math.max(estimatedValueInr ?? 0, estVal);
      budgetSignals.push(`Radar opportunity value: INR ${estVal.toLocaleString("en-IN")} (${opp.title})`);
    } else if (oppType === "rfq_tender" || oppType === "project_notice") {
      indicatedBudget = true;
      budgetSignals.push(`Active ${oppType.replace("_", " ")}: ${opp.title}`);
    }

    if (oppType === "rfq_tender" || oppType === "project_notice") {
      outsourcingObserved.push(`External tender/project notice: ${opp.title}`);
    }

    if (str(bidDec.decision) === "no_bid" || opp.status === "no_bid") {
      autoDisconfirmations.push({
        id: `auto:nobid:${opp.id}`,
        reason: `Radar marked No-Bid on "${opp.title}"${str(bidDec.rationale) ? `: ${str(bidDec.rationale).slice(0, 140)}` : ""}.`,
        category: "scope_mismatch",
        source: "radar",
        recordedBy: str(bidDec.decidedBy, "system"),
        recordedAt: str(bidDec.decidedAt) || opp.updatedAt,
        penalty: 25,
        automatic: true,
      });
    } else {
      const isFuture = Boolean(deadline && deadline >= today);
      pushFact({
        id: `radar:${opp.id}`,
        sourceKind: "opportunity",
        sourceFamily: "radar",
        sourceId: opp.id,
        sourceLabel: `Radar (${oppType.replace("_", " ")})`,
        category: pattern,
        summary: oppSummary ? `${opp.title} — ${oppSummary.slice(0, 160)}` : opp.title,
        observedAt: str(opp.data.discoveredAt) || opp.createdAt,
        url: str(opp.data.url) || undefined,
        weight: oppType === "rfq_tender" ? 18 : 14,
        isFutureWindow: isFuture,
      });

      if (deadline) {
        const dUntil = daysUntilDate(deadline, nowMs);
        if (dUntil < 0 && !targetDeals.some((d) => d.status !== "lost")) {
          autoDisconfirmations.push({
            id: `auto:expired-radar:${opp.id}`,
            reason: `Radar opportunity deadline (${deadline}) passed without an active deal.`,
            category: "wrong_timing",
            source: "radar",
            recordedBy: "system",
            recordedAt: nowIso,
            penalty: 15,
            automatic: true,
          });
        } else {
          const lead = oppType === "exhibition" ? 21 : 14;
          calendarCandidates.push({
            id: `cal:radar:${opp.id}`,
            targetId: target.id,
            company: target.company,
            eventType: oppType === "exhibition" ? "exhibition" : "award_window",
            pattern: oppType === "exhibition" ? "future_buyer_calendar" : "award_subcontracting",
            title: opp.title,
            expectedDate: deadline.slice(0, 10),
            prepLeadDays: lead,
            prepStartDate: addDaysIso(deadline.slice(0, 10), -lead) || deadline.slice(0, 10),
            daysUntil: dUntil,
            prepStatus:
              dUntil < 0
                ? "overdue"
                : dUntil <= lead
                  ? "prep_now"
                  : dUntil <= lead + 30
                    ? "upcoming"
                    : "future",
            source: "radar",
            recommendedPrep:
              oppType === "exhibition"
                ? "Pre-book booth meetings and share pilot brief ahead of event."
                : "Confirm eligibility, prime contractor contacts, and subcontract scope.",
          });
        }
      }
    }
  }

  // 1d. Relationship Events (Champion moves, referrals, warm intros)
  for (const rel of targetRelationships) {
    const relText = str(rel.data.text) || rel.title;
    const relSource = str(rel.data.source, "relationship");
    const relObsAt = str(rel.data.observedAt) || rel.createdAt;
    const combined = `${rel.title} ${relText}`;

    if (DISCONFIRM_REL_RE.test(combined)) {
      autoDisconfirmations.push({
        id: `auto:rel-disconfirm:${rel.id}`,
        reason: `Relationship update flagged risk: ${rel.title} (${relText.slice(0, 140)})`,
        category: /left|departed|resigned/i.test(combined)
          ? "champion_left"
          : "wrong_timing",
        source: `relationship:${relSource}`,
        recordedBy: "system",
        recordedAt: relObsAt,
        penalty: 20,
        automatic: true,
      });
    } else {
      const pats = classifyPatternsFromText(combined, "champion_moves");
      pushFact({
        id: `rel:${rel.id}`,
        sourceKind: "relationship_event",
        sourceFamily: "relationship",
        sourceId: rel.id,
        sourceLabel: `Relationship (${relSource})`,
        category: pats.includes("champion_moves") ? "champion_moves" : pats[0],
        summary: relText !== rel.title ? `${rel.title} — ${relText.slice(0, 160)}` : rel.title,
        observedAt: relObsAt,
        weight: 16,
      });
    }

    if (rel.due) {
      const dUntil = daysUntilDate(rel.due.slice(0, 10), nowMs);
      calendarCandidates.push({
        id: `cal:rel:${rel.id}`,
        targetId: target.id,
        company: target.company,
        eventType: "champion_checkin",
        pattern: "champion_moves",
        title: rel.title,
        expectedDate: rel.due.slice(0, 10),
        prepLeadDays: 7,
        prepStartDate: addDaysIso(rel.due.slice(0, 10), -7) || rel.due.slice(0, 10),
        daysUntil: dUntil,
        prepStatus:
          dUntil < 0
            ? "overdue"
            : dUntil <= 7
              ? "prep_now"
              : dUntil <= 30
                ? "upcoming"
                : "future",
        source: "relationships",
        recommendedPrep: "Re-engage champion with low-friction pilot offer and shared proof.",
      });
    }
  }

  // Dormant recovery leads also indicate champion / past buyer warmth
  for (const dorm of targetDormant) {
    const note = str(dorm.data.note) || str(dorm.data.reason) || dorm.title;
    pushFact({
      id: `dormant:${dorm.id}`,
      sourceKind: "dormant",
      sourceFamily: "relationship",
      sourceId: dorm.id,
      sourceLabel: "Dormant Buyer History",
      category: "champion_moves",
      summary: `Past buyer thread: ${dorm.title}${note !== dorm.title ? ` (${note.slice(0, 120)})` : ""}`,
      observedAt: dorm.updatedAt,
      weight: 9,
    });
  }

  // 1e. CRM & Sales Signals (Deals, Activities, Meetings, CRM Syncs)
  for (const deal of targetDeals) {
    const val = num(deal.data.value, 0);
    const crmProv = str(deal.data.lastCrmProvider);
    const lossReason = str(deal.data.lossReason);
    if (deal.status === "lost") {
      autoDisconfirmations.push({
        id: `auto:lost-deal:${deal.id}`,
        reason: `Prior deal "${deal.title}" closed lost${lossReason ? `: ${lossReason.slice(0, 160)}` : ""}.`,
        category: /budget|price|cost/i.test(lossReason)
          ? "no_budget"
          : /incumbent|competitor/i.test(lossReason)
            ? "incumbent_locked"
            : /timing|later|delay/i.test(lossReason)
              ? "wrong_timing"
              : "other",
        source: crmProv ? `crm:${crmProv}` : "sales:deal",
        recordedBy: "system",
        recordedAt: deal.updatedAt,
        penalty: 25,
        automatic: true,
      });
    } else {
      if (val > 0) {
        confirmedBudget = true;
        estimatedValueInr = Math.max(estimatedValueInr ?? 0, val);
        budgetSignals.push(
          `Active deal "${deal.title}" (${deal.status}): INR ${val.toLocaleString("en-IN")}`,
        );
      }
      pushFact({
        id: `deal:${deal.id}`,
        sourceKind: "deal",
        sourceFamily: "crm",
        sourceId: deal.id,
        sourceLabel: crmProv ? `CRM Deal (${crmProv})` : `Sales Deal (${deal.status})`,
        category: classifyPatternsFromText(
          `${deal.title} ${str(deal.data.notes)} ${str(deal.data.nextStep)}`,
          "award_subcontracting",
        )[0],
        summary: `Deal "${deal.title}" in stage ${deal.status}${val > 0 ? ` (INR ${val.toLocaleString("en-IN")})` : ""}${crmProv ? ` · synced via ${crmProv}` : ""}`,
        observedAt: deal.updatedAt,
        weight: deal.status === "proposal" || deal.status === "rfq" ? 18 : 14,
      });

      if (deal.due) {
        const dUntil = daysUntilDate(deal.due.slice(0, 10), nowMs);
        calendarCandidates.push({
          id: `cal:deal:${deal.id}`,
          targetId: target.id,
          company: target.company,
          eventType: "deal_milestone",
          pattern: "future_buyer_calendar",
          title: `Deal target date: ${deal.title}`,
          expectedDate: deal.due.slice(0, 10),
          prepLeadDays: 10,
          prepStartDate: addDaysIso(deal.due.slice(0, 10), -10) || deal.due.slice(0, 10),
          daysUntil: dUntil,
          prepStatus:
            dUntil < 0
              ? "overdue"
              : dUntil <= 10
                ? "prep_now"
                : dUntil <= 30
                  ? "upcoming"
                  : "future",
          source: crmProv ? `crm:${crmProv}` : "sales",
          recommendedPrep: str(deal.data.nextStep) || "Align buyer roles and finalize pilot scope.",
        });
      }
    }
  }

  for (const act of targetActivities.slice(0, 8)) {
    const actType = str(act.data.type, "note");
    const summary = str(act.data.summary);
    const outcome = str(act.data.outcome);
    const blob = `${act.title} ${summary} ${outcome}`;
    if (OUTSOURCING_OBSERVED_RE.test(blob)) {
      outsourcingObserved.push(`CRM activity (${actType}): ${act.title}`);
    }
    if (BUDGET_INDICATED_RE.test(blob)) {
      indicatedBudget = true;
      budgetSignals.push(`CRM activity budget cue: ${act.title}`);
    }
    pushFact({
      id: `act:${act.id}`,
      sourceKind: "activity",
      sourceFamily: "crm",
      sourceId: act.id,
      sourceLabel: `CRM Activity (${actType})`,
      category: classifyPatternsFromText(blob, "hiring_outsourcing")[0],
      summary: `${act.title}${summary ? ` — ${summary.slice(0, 140)}` : ""}`,
      observedAt: str(act.data.occurredAt) || act.createdAt,
      weight: actType === "rfq" || actType === "demo" || actType === "meeting" ? 13 : 9,
    });
  }

  for (const mtg of targetMeetings.filter((m) => m.status !== "cancelled")) {
    pushFact({
      id: `mtg:${mtg.id}`,
      sourceKind: "meeting",
      sourceFamily: "crm",
      sourceId: mtg.id,
      sourceLabel: `Sales Meeting (${mtg.status})`,
      category: "future_buyer_calendar",
      summary: `Meeting "${mtg.title}" (${mtg.status}${mtg.due ? ` · ${mtg.due.slice(0, 10)}` : ""})`,
      observedAt: mtg.updatedAt,
      weight: mtg.status === "held" ? 15 : 12,
      isFutureWindow: mtg.status === "scheduled" && Boolean(mtg.due && mtg.due.slice(0, 10) >= today),
    });
  }

  for (const sync of targetCrmSyncs.slice(0, 2)) {
    const prov = str(sync.data.provider, "crm");
    pushFact({
      id: `crmsync:${sync.id}`,
      sourceKind: "crm_sync",
      sourceFamily: "crm",
      sourceId: sync.id,
      sourceLabel: `CRM Sync (${prov})`,
      category: "future_buyer_calendar",
      summary: `Synced with ${prov.toUpperCase()} (${sync.status})`,
      observedAt: str(sync.data.syncedAt) || sync.updatedAt,
      weight: 6,
    });
  }

  // 1f. Engage Inbound Replies (Positive corroboration vs Negative disconfirmation)
  for (const msg of targetMessages) {
    if (msg.status !== "received") continue;
    const intent = str(msg.data.intent, "reply");
    if (NEGATIVE_REPLY_RE.test(intent)) {
      autoDisconfirmations.push({
        id: `auto:reply-neg:${msg.id}`,
        reason: `Inbound reply indicated negative/opt-out intent (${intent}).`,
        category: "wrong_timing",
        source: "engage:inbox",
        recordedBy: "system",
        recordedAt: msg.createdAt,
        penalty: 20,
        automatic: true,
      });
    } else if (POSITIVE_REPLY_RE.test(intent)) {
      pushFact({
        id: `msg:${msg.id}`,
        sourceKind: "message",
        sourceFamily: "engage",
        sourceId: msg.id,
        sourceLabel: `Inbound Reply (${intent})`,
        category: classifyPatternsFromText(`${msg.title} ${str(msg.data.body)}`, "hiring_outsourcing")[0],
        summary: `Positive buyer reply (${intent}): ${msg.title}`,
        observedAt: msg.createdAt,
        weight: 16,
      });
    }
  }

  // 1g. Explicit Staff-Logged Demand Events
  for (const ev of targetEvents) {
    const patRaw = str(ev.data.pattern);
    const pat: DemandPattern = (DEMAND_PATTERNS as readonly string[]).includes(patRaw)
      ? (patRaw as DemandPattern)
      : "hiring_outsourcing";
    const obsAt = str(ev.data.observedAt) || ev.createdAt;
    const deadlineDate = str(ev.data.deadlineDate) || ev.due;
    const prepLeadDays = Math.max(0, Math.min(365, num(ev.data.prepLeadDays, 30)));
    const evidenceText = str(ev.data.evidence);
    const budgetCue = str(ev.data.budgetSignal);
    const outsourcingCue = str(ev.data.outsourcingSignal);
    const isFuture = Boolean(deadlineDate && deadlineDate >= today);

    if (budgetCue) {
      indicatedBudget = true;
      if (/\b(approved|confirmed|allocated|inr|usd|\$|₹|cr|lakh|million)\b/i.test(budgetCue)) {
        confirmedBudget = true;
      }
      budgetSignals.push(`Event budget signal: ${budgetCue}`);
    }
    if (outsourcingCue) {
      outsourcingObserved.push(`Event outsourcing cue: ${outsourcingCue}`);
    }

    pushFact({
      id: `event:${ev.id}`,
      sourceKind: "demand_event",
      sourceFamily: "demand_event",
      sourceId: ev.id,
      sourceLabel: `Demand Event (${str(ev.data.source, "logged")})`,
      category: pat,
      summary: `${ev.title} — ${evidenceText.slice(0, 180)}`,
      observedAt: obsAt,
      url: str(ev.data.url) || undefined,
      weight: 17,
      isFutureWindow: isFuture,
    });

    if (deadlineDate) {
      const dUntil = daysUntilDate(deadlineDate.slice(0, 10), nowMs);
      if (dUntil < 0 && pat === "regulatory_deadlines" && targetDeals.length === 0) {
        autoDisconfirmations.push({
          id: `auto:expired-event:${ev.id}`,
          reason: `Logged deadline "${ev.title}" (${deadlineDate.slice(0, 10)}) has passed without an active deal.`,
          category: "wrong_timing",
          source: "demand_event",
          recordedBy: "system",
          recordedAt: nowIso,
          penalty: 15,
          automatic: true,
        });
      }
      calendarCandidates.push({
        id: `cal:event:${ev.id}`,
        targetId: target.id,
        company: target.company,
        eventType:
          pat === "regulatory_deadlines"
            ? "regulatory_deadline"
            : pat === "product_lifecycle"
              ? "product_milestone"
              : pat === "award_subcontracting"
                ? "award_window"
                : pat === "displacement"
                  ? "renewal_window"
                  : pat === "champion_moves"
                    ? "champion_checkin"
                    : "procurement_cycle",
        pattern: pat,
        title: ev.title,
        expectedDate: deadlineDate.slice(0, 10),
        prepLeadDays,
        prepStartDate: addDaysIso(deadlineDate.slice(0, 10), -prepLeadDays) || deadlineDate.slice(0, 10),
        daysUntil: dUntil,
        prepStatus:
          dUntil < 0
            ? "overdue"
            : dUntil <= prepLeadDays
              ? "prep_now"
              : dUntil <= prepLeadDays + 30
                ? "upcoming"
                : "future",
        source: str(ev.data.source, "demand_event"),
        recommendedPrep: `Begin pre-positioning ${prepLeadDays}d before ${deadlineDate.slice(0, 10)} (${DEMAND_PATTERN_LABELS[pat]}).`,
      });
    }
  }

  // 2. Merge Preserved Manual Disconfirmations with Auto Disconfirmations
  const existingData = existingDna ? asRec(existingDna.data) : {};
  const existingDisconfirmations: DisconfirmationEntry[] = Array.isArray(
    existingData.disconfirmations,
  )
    ? (existingData.disconfirmations as DisconfirmationEntry[]).filter(
        (entry) => entry && typeof entry === "object" && !entry.automatic,
      )
    : [];

  const disconfirmMap = new Map<string, DisconfirmationEntry>();
  for (const d of autoDisconfirmations) disconfirmMap.set(d.id, d);
  for (const d of existingDisconfirmations) disconfirmMap.set(d.id, d);
  const disconfirmations = [...disconfirmMap.values()];

  // 3. Contacts & Buyer Role Mapping
  const contactMap = new Map<string, DemandContact>();
  const addContact = (c: DemandContact) => {
    const key = (c.email || `${c.name}|${c.role}`).toLowerCase();
    if (!key || !c.name.trim()) return;
    if (!contactMap.has(key)) contactMap.set(key, c);
  };

  for (const c of targetContacts) {
    addContact({
      id: c.id,
      name: c.title,
      role: str(c.data.role, "Stakeholder"),
      email: str(c.data.email) || undefined,
      committeeRole: str(c.data.committeeRole, "influencer"),
      seniority: str(c.data.seniority, "unknown"),
      source: `discover:${str(c.data.source, "contact")}`,
      verified: c.status === "verified" || str(c.data.verification) === "verified",
    });
  }
  if (target.buyer.trim()) {
    addContact({
      name: target.buyer.trim(),
      role: "Primary Buyer",
      committeeRole: "economic_buyer",
      seniority: "unknown",
      source: "campaign_target",
      verified: target.projectConfirmed || target.permission === "Agreed",
    });
  }
  for (const ev of targetEvents) {
    const cname = str(ev.data.contactName);
    if (cname) {
      addContact({
        name: cname,
        role: str(ev.data.contactRole, "Decision Contact"),
        committeeRole: "champion",
        seniority: "unknown",
        source: "demand_event",
        verified: false,
      });
    }
  }
  for (const rel of targetRelationships) {
    const cname = str(rel.data.contact) || str(rel.data.person);
    if (cname) {
      addContact({
        name: cname,
        role: str(rel.data.role, "Warm Champion"),
        committeeRole: "champion",
        seniority: "unknown",
        source: "relationship_event",
        verified: true,
      });
    }
  }
  for (const mtg of targetMeetings) {
    const attendees = Array.isArray(mtg.data.attendees)
      ? (mtg.data.attendees as Array<Record<string, unknown>>)
      : [];
    for (const att of attendees) {
      const email = str(att.email);
      const name = str(att.name) || email;
      if (name) {
        addContact({
          name,
          role: "Meeting Attendee",
          email: email || undefined,
          committeeRole: "technical_evaluator",
          seniority: "unknown",
          source: "sales:meeting",
          verified: Boolean(email),
        });
      }
    }
  }
  const contacts = [...contactMap.values()].slice(0, 12);

  const desiredRoles =
    dnaCtx.roles.length > 0
      ? dnaCtx.roles
      : ["Economic Buyer", "Technical Evaluator", "Operations / Procurement"];
  const buyerRoles: BuyerRoleCoverage[] = desiredRoles.slice(0, 6).map((roleLabel) => {
    const roleTokens = tokenize(roleLabel);
    const matched = contacts.find((c) => {
      const cText = `${c.role} ${c.committeeRole} ${c.name}`.toLowerCase();
      return roleTokens.some((tok) => cText.includes(tok));
    });
    return {
      role: roleLabel,
      committeeRole: matched?.committeeRole ?? "unassigned",
      coverage: matched ? "covered" : "missing",
      contactName: matched?.name,
      source: matched ? matched.source : dnaCtx.dnaStatus === "approved" ? "business_dna" : "campaign_roles",
    };
  });

  // 4. Business DNA Alignment & Cross-Industry Mapping
  const targetCorpus = [
    target.company,
    target.angle,
    target.project,
    ...observedFacts.map((f) => f.summary),
    ...targetEvents.map((e) => `${str(e.data.crossIndustryFrom)} ${str(e.data.crossIndustryTo)}`),
  ]
    .join(" ")
    .toLowerCase();

  const matchList = (candidates: string[]) =>
    candidates.filter((item) => {
      const toks = tokenize(item);
      return toks.length > 0 && toks.some((tok) => targetCorpus.includes(tok));
    });

  const matchedIndustries = matchList(dnaCtx.industries);
  const matchedRoles = buyerRoles
    .filter((r) => r.coverage === "covered")
    .map((r) => r.role);
  const matchedTriggers = matchList(dnaCtx.triggers);
  const matchedChannels = dnaCtx.channels.slice(0, 4);
  const matchedMetrics = dnaCtx.metrics.slice(0, 4);

  let crossIndustryMapping: CrossIndustryMappingEntry | null = null;
  let matchedCrossPilotTemplate = "";
  // Check explicit saved cross_industry_map rules first
  for (const mapItem of crossMaps) {
    if (mapItem.status === "paused" || mapItem.data.active === false) continue;
    const targetInd = str(mapItem.data.targetIndustry);
    const sourceInd = str(mapItem.data.sourceIndustry);
    const keywords = strList(mapItem.data.triggerKeywords);
    const hitsIndustry =
      targetInd && tokenize(targetInd).some((t) => targetCorpus.includes(t));
    const hitsKeyword = keywords.some((kw) =>
      targetCorpus.includes(kw.toLowerCase()),
    );
    if (hitsIndustry || hitsKeyword) {
      matchedCrossPilotTemplate = str(mapItem.data.pilotOfferTemplate);
      crossIndustryMapping = {
        mapId: mapItem.id,
        sourceIndustry: sourceInd,
        targetIndustry: targetInd,
        sharedNeed: str(mapItem.data.sharedNeed),
        transferableProof:
          str(mapItem.data.transferableProof) ||
          dnaCtx.proofPoints[0] ||
          "Approved client capability proof",
        confidence: hitsIndustry && hitsKeyword ? "high" : "medium",
      };
      break;
    }
  }
  // Check logged cross-industry demand event
  if (!crossIndustryMapping) {
    const crossEv = targetEvents.find(
      (e) => str(e.data.crossIndustryFrom) && str(e.data.crossIndustryTo),
    );
    if (crossEv) {
      crossIndustryMapping = {
        sourceIndustry: str(crossEv.data.crossIndustryFrom),
        targetIndustry: str(crossEv.data.crossIndustryTo),
        sharedNeed: str(crossEv.data.evidence).slice(0, 200),
        transferableProof: dnaCtx.proofPoints[0] || campaignDisplayName(ctx.campaign),
        confidence: "medium",
      };
    }
  }
  // Infer cross-industry bridge if approved Business DNA has industries that don't directly match target but triggers/angle do
  if (
    !crossIndustryMapping &&
    dnaCtx.industries.length > 0 &&
    matchedIndustries.length === 0 &&
    (matchedTriggers.length > 0 || observedFacts.length > 0)
  ) {
    crossIndustryMapping = {
      sourceIndustry: dnaCtx.industries[0],
      targetIndustry: target.angle.slice(0, 80) || "Adjacent Industry Segment",
      sharedNeed:
        matchedTriggers[0] ||
        observedFacts[0]?.summary.slice(0, 140) ||
        "Shared operational demand trigger",
      transferableProof:
        dnaCtx.proofPoints[0] ||
        `Proven execution in ${dnaCtx.industries[0]}`,
      confidence: "low",
    };
  }

  const dnaAligned =
    dnaCtx.dnaStatus === "approved" &&
    (matchedIndustries.length > 0 ||
      matchedTriggers.length > 0 ||
      matchedRoles.length > 0 ||
      crossIndustryMapping !== null);

  const dnaAlignment: DnaAlignment = {
    aligned: dnaAligned,
    dnaItemId: dnaCtx.dnaItemId,
    dnaStatus: dnaCtx.dnaStatus,
    matchedIndustries,
    matchedRoles,
    matchedTriggers,
    matchedChannels,
    matchedMetrics,
    crossIndustryBridge: crossIndustryMapping
      ? `${crossIndustryMapping.sourceIndustry} -> ${crossIndustryMapping.targetIndustry}: ${crossIndustryMapping.sharedNeed}`
      : "",
    rationale:
      dnaCtx.dnaStatus === "approved"
        ? dnaAligned
          ? `Aligned with approved Business DNA "${dnaCtx.dnaTitle}" (${[
              matchedIndustries.length ? `${matchedIndustries.length} industry match` : "",
              matchedTriggers.length ? `${matchedTriggers.length} trigger match` : "",
              matchedRoles.length ? `${matchedRoles.length} role covered` : "",
              crossIndustryMapping ? "cross-industry bridge" : "",
            ]
              .filter(Boolean)
              .join(", ")}).`
          : `Approved Business DNA "${dnaCtx.dnaTitle}" is active, but no direct industry/trigger overlap matched yet.`
        : dnaCtx.dnaStatus === "unapproved_fallback"
          ? "No approved Business DNA item yet — using campaign strategy & approved passport as fallback."
          : "No approved Business DNA or strategy context available yet.",
  };

  // 5. Patterns Summary
  const patternSet = new Set<DemandPattern>();
  for (const f of observedFacts) patternSet.add(f.category);
  if (crossIndustryMapping) patternSet.add("cross_industry_mapping");
  if (calendarCandidates.length > 0) patternSet.add("future_buyer_calendar");
  const patterns = [...patternSet];

  // 6. Decay Profile
  const datedFacts = observedFacts
    .map((f) => ({ ts: Date.parse(f.observedAt), iso: f.observedAt, age: f.ageDays, future: Boolean(f.isFutureWindow) }))
    .filter((d) => Number.isFinite(d.ts))
    .sort((a, b) => b.ts - a.ts);

  const newestEvidenceAt = datedFacts[0]?.iso ?? "";
  const oldestEvidenceAt = datedFacts[datedFacts.length - 1]?.iso ?? "";
  const averageAgeDays =
    datedFacts.length > 0
      ? Math.round(
          datedFacts.reduce((acc, d) => acc + d.age, 0) / datedFacts.length,
        )
      : 0;
  const rawWeightSum = observedFacts.reduce((acc, f) => acc + f.weight, 0);
  const decayedWeightSum = observedFacts.reduce((acc, f) => acc + f.decayedWeight, 0);
  const decayFactor =
    rawWeightSum > 0 ? Number((decayedWeightSum / rawWeightSum).toFixed(2)) : 0;

  const hasActiveFutureWindow = calendarCandidates.some((c) => c.daysUntil >= 0);
  const newestAge = datedFacts[0]?.age ?? 999;
  const isStale =
    observedFacts.length > 0 &&
    newestAge > STALE_THRESHOLD_DAYS &&
    !hasActiveFutureWindow;

  const decayStatus: TimingProfile["decayStatus"] =
    observedFacts.length === 0
      ? "stale"
      : newestAge <= 14 || hasActiveFutureWindow
        ? "fresh"
        : newestAge <= STALE_THRESHOLD_DAYS
          ? "aging"
          : "stale";

  const decay: DecayProfile = {
    halfLifeDays: DEFAULT_HALF_LIFE_DAYS,
    newestEvidenceAt,
    oldestEvidenceAt,
    averageAgeDays,
    decayFactor,
    staleThresholdDays: STALE_THRESHOLD_DAYS,
    isStale,
    note:
      observedFacts.length === 0
        ? "No observed evidence recorded yet."
        : isStale
          ? `Newest evidence is ${newestAge}d old (>${STALE_THRESHOLD_DAYS}d threshold) with no active future deadline.`
          : hasActiveFutureWindow
            ? `Active future buyer window keeps opportunity fresh (decay factor ${decayFactor}).`
            : `Evidence freshness factor ${decayFactor} (half-life ${DEFAULT_HALF_LIFE_DAYS}d; newest ${newestAge}d ago).`,
  };

  // 7. Timing & Nearest Calendar Entry
  calendarCandidates.sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
  const upcomingCal =
    calendarCandidates.find((c) => c.daysUntil >= -7) ?? calendarCandidates[0] ?? null;

  let urgency: TimingProfile["urgency"] = "watch";
  if (
    target.projectConfirmed ||
    (upcomingCal && upcomingCal.daysUntil >= 0 && upcomingCal.daysUntil <= upcomingCal.prepLeadDays) ||
    observedFacts.some((f) => f.ageDays <= 7 && (f.sourceFamily === "engage" || f.sourceFamily === "relationship" || f.category === "award_subcontracting"))
  ) {
    urgency = "immediate";
  } else if (
    (upcomingCal && upcomingCal.daysUntil > 0 && upcomingCal.daysUntil <= 45) ||
    observedFacts.some((f) => f.ageDays <= 14)
  ) {
    urgency = "near_term";
  } else if (upcomingCal && upcomingCal.daysUntil > 45) {
    urgency = "upcoming";
  }

  const timing: TimingProfile = {
    urgency,
    windowStart: upcomingCal?.prepStartDate || today,
    windowEnd: upcomingCal?.expectedDate || addDaysIso(today, 30),
    triggerDate: newestEvidenceAt ? newestEvidenceAt.slice(0, 10) : "",
    deadlineDate: upcomingCal?.expectedDate || "",
    rationale: upcomingCal
      ? `${upcomingCal.title} expected ${upcomingCal.expectedDate} (${upcomingCal.daysUntil >= 0 ? `in ${upcomingCal.daysUntil}d` : `${Math.abs(upcomingCal.daysUntil)}d overdue`}; prep starts ${upcomingCal.prepStartDate}).`
      : observedFacts.length > 0
        ? `Triggered by ${observedFacts.length} observed signal(s); newest ${newestAge}d ago.`
        : "No observed timing trigger yet; log a deadline, signal, or relationship event.",
    freshnessScore: Math.round(decayFactor * 100),
    decayStatus,
  };

  // 8. Outsourcing Profile
  const outsourcing: OutsourcingProfile =
    outsourcingObserved.length > 0
      ? {
          likelihood: "observed",
          indicators: uniq(outsourcingObserved).slice(0, 5),
          makeVsBuyNote:
            "Observed external procurement, subcontracting, or outsourcing cues present in live evidence.",
          capacityGapEvidence: uniq([...outsourcingObserved, ...outsourcingInferred]).slice(0, 5),
        }
      : outsourcingInferred.length > 0
        ? {
            likelihood: "inferred",
            indicators: uniq(outsourcingInferred).slice(0, 5),
            makeVsBuyNote:
              "[HYPOTHESIS] Hiring/expansion/lifecycle signals suggest possible internal capacity gap; validate make-vs-buy posture.",
            capacityGapEvidence: uniq(outsourcingInferred).slice(0, 5),
          }
        : {
            likelihood: "unknown",
            indicators: [],
            makeVsBuyNote:
              "Abstaining: no observed or inferred outsourcing signal recorded yet.",
            capacityGapEvidence: [],
          };

  // 9. Budget Evidence (Honest Abstention When Missing)
  const budgetEvidence: BudgetEvidence = confirmedBudget
    ? {
        status: "confirmed",
        signals: uniq(budgetSignals).slice(0, 5),
        estimatedValueInr,
        sourceNote: "Backed by confirmed project, active deal value, or tender estimate.",
      }
    : indicatedBudget
      ? {
          status: "indicated",
          signals: uniq(budgetSignals).slice(0, 5),
          estimatedValueInr,
          sourceNote: "Indirect funding/expansion/procurement cue observed; exact budget unconfirmed.",
        }
      : {
          status: "unverified",
          signals: [],
          estimatedValueInr: null,
          sourceNote: "Abstaining: no confirmed budget or funding evidence observed yet.",
        };

  // 10. Transparent Corroboration Scoring
  const breakdown: CorroborationBreakdown[] = [];
  const distinctFamilies = uniq(observedFacts.map((f) => f.sourceFamily));

  // Cap per-family decayed weight at 24 so a single noisy feed cannot dominate
  const weightByFamily = new Map<string, number>();
  for (const f of observedFacts) {
    const prev = weightByFamily.get(f.sourceFamily) ?? 0;
    weightByFamily.set(f.sourceFamily, Math.min(24, prev + f.decayedWeight));
  }
  const signalPoints = Math.min(
    52,
    Math.round([...weightByFamily.values()].reduce((acc, v) => acc + v, 0)),
  );
  if (signalPoints > 0) {
    breakdown.push({
      factor: "Decayed Observed Evidence",
      points: signalPoints,
      detail: `${observedFacts.length} observed fact(s) across ${distinctFamilies.length} source family(ies), capped at 24/family.`,
    });
  }

  const diversityPoints =
    distinctFamilies.length > 1
      ? Math.min(24, (distinctFamilies.length - 1) * 8)
      : 0;
  if (diversityPoints > 0) {
    breakdown.push({
      factor: "Multi-Source Corroboration",
      points: diversityPoints,
      detail: `Independent corroboration across: ${distinctFamilies.join(", ")}.`,
    });
  }

  const dnaPoints = dnaAligned ? 10 : dnaCtx.dnaStatus === "unapproved_fallback" && observedFacts.length > 0 ? 4 : 0;
  if (dnaPoints > 0) {
    breakdown.push({
      factor: "Business DNA Fit",
      points: dnaPoints,
      detail: dnaAligned
        ? "Matched approved Business DNA industries/triggers/roles."
        : "Matched fallback campaign strategy context.",
    });
  }

  const rolePoints =
    contacts.some((c) => c.verified) ? 8 : contacts.length > 0 ? 4 : 0;
  if (rolePoints > 0) {
    breakdown.push({
      factor: "Buyer Role & Contact Coverage",
      points: rolePoints,
      detail: `${contacts.length} contact(s) mapped (${contacts.filter((c) => c.verified).length} verified).`,
    });
  }

  const budgetPoints =
    budgetEvidence.status === "confirmed"
      ? 12
      : budgetEvidence.status === "indicated"
        ? 6
        : 0;
  if (budgetPoints > 0) {
    breakdown.push({
      factor: "Budget Evidence",
      points: budgetPoints,
      detail: budgetEvidence.sourceNote,
    });
  }

  const rawPositivePoints =
    Math.min(52, Math.round(rawWeightSum)) +
    diversityPoints +
    dnaPoints +
    rolePoints +
    budgetPoints;
  const decayedPositivePoints =
    signalPoints + diversityPoints + dnaPoints + rolePoints + budgetPoints;

  let totalPenalty = 0;
  for (const dis of disconfirmations) {
    totalPenalty += dis.penalty;
    breakdown.push({
      factor: `Disconfirmation (${dis.category})`,
      points: -dis.penalty,
      detail: dis.reason,
    });
  }

  const finalScore = Math.max(0, Math.min(100, decayedPositivePoints - totalPenalty));
  const hasCriticalDisconfirmation = disconfirmations.some((d) => d.penalty >= 25);

  const confidence: CorroborationSummary["confidence"] =
    observedFacts.length === 0
      ? "insufficient"
      : finalScore >= 70 && distinctFamilies.length >= 2 && !hasCriticalDisconfirmation
        ? "high"
        : finalScore >= 40 && !hasCriticalDisconfirmation
          ? "moderate"
          : "low";

  const crmSignalCount = observedFacts.filter((f) => f.sourceFamily === "crm").length;
  const relationshipSignalCount = observedFacts.filter(
    (f) => f.sourceFamily === "relationship",
  ).length;
  const liveSignalCount = observedFacts.filter(
    (f) => f.sourceFamily === "signal" || f.sourceFamily === "demand_event",
  ).length;
  const radarSignalCount = observedFacts.filter(
    (f) => f.sourceFamily === "radar",
  ).length;

  const corroboration: CorroborationSummary = {
    score: finalScore,
    rawScore: Math.max(0, Math.min(100, rawPositivePoints - totalPenalty)),
    decayedScore: finalScore,
    sourceCount: distinctFamilies.length,
    distinctSources: distinctFamilies,
    crmSignalCount,
    relationshipSignalCount,
    liveSignalCount,
    radarSignalCount,
    breakdown,
    confidence,
  };

  // 11. Hypotheses (Strictly Distinguished From Observed Facts)
  const hypotheses: DemandHypothesis[] = [];
  const hypStatus = (cat: DemandPattern): DemandHypothesis["status"] => {
    if (existingData.validation && asRec(existingData.validation).status === "validated") {
      return "validated";
    }
    if (hasCriticalDisconfirmation) return "disconfirmed";
    if (cat === "displacement" && disconfirmations.some((d) => d.category === "incumbent_locked")) {
      return "disconfirmed";
    }
    return "unverified";
  };

  const pushHyp = (
    category: DemandPattern,
    statement: string,
    basis: string,
    conf: "low" | "medium" | "high",
  ) => {
    hypotheses.push({
      id: `hyp:${category}:${target.id}`,
      category,
      statement,
      basis,
      confidence: conf,
      status: hypStatus(category),
    });
  };

  if (patterns.includes("award_subcontracting")) {
    pushHyp(
      "award_subcontracting",
      `${target.company} may require qualified tier-2/subcontracting partners to deliver on recent tender or project scope.`,
      "Derived from observed tender/award/project evidence combined with client offer.",
      corroboration.sourceCount >= 2 ? "high" : "medium",
    );
  }
  if (patterns.includes("product_lifecycle")) {
    pushHyp(
      "product_lifecycle",
      `Product lifecycle milestone at ${target.company} likely creates a short vendor qualification window before production lock-in.`,
      "Derived from observed NPI/product/commissioning signals.",
      "medium",
    );
  }
  if (patterns.includes("hiring_outsourcing")) {
    pushHyp(
      "hiring_outsourcing",
      `${target.company} hiring or capacity signals suggest an execution bottleneck where a bounded external pilot could accelerate delivery.`,
      "Derived from observed hiring/outsourcing cues; make-vs-buy decision requires validation.",
      outsourcing.likelihood === "observed" ? "high" : "low",
    );
  }
  if (patterns.includes("displacement")) {
    pushHyp(
      "displacement",
      `Incumbent friction or renewal timing at ${target.company} may open a low-risk parallel pilot to displace the current vendor.`,
      "Derived from competitor/displacement/loss intelligence.",
      "medium",
    );
  }
  if (patterns.includes("champion_moves")) {
    pushHyp(
      "champion_moves",
      `Warm relationship or leadership move linked to ${target.company} provides an executive entry point during the transition window.`,
      "Derived from relationship_event / leadership / dormant buyer history.",
      relationshipSignalCount > 0 ? "high" : "medium",
    );
  }
  if (patterns.includes("regulatory_deadlines")) {
    pushHyp(
      "regulatory_deadlines",
      `Upcoming regulatory/compliance cutoff creates a fixed non-discretionary buying deadline for ${target.company}.`,
      "Derived from logged compliance deadline and required audit lead time.",
      upcomingCal ? "high" : "medium",
    );
  }
  if (crossIndustryMapping) {
    pushHyp(
      "cross_industry_mapping",
      `[Cross-Industry Hypothesis] Proven capability from ${crossIndustryMapping.sourceIndustry} can transfer to ${target.company} (${crossIndustryMapping.targetIndustry}) for "${crossIndustryMapping.sharedNeed}".`,
      `Transferable proof: ${crossIndustryMapping.transferableProof}`,
      crossIndustryMapping.confidence,
    );
  }
  if (hypotheses.length === 0) {
    pushHyp(
      "future_buyer_calendar",
      `Insufficient observed signals for ${target.company} yet; verify buying trigger, decision role, and timing before proposing a pilot.`,
      "Abstaining from speculative demand claim until observed facts arrive.",
      "low",
    );
  }

  // 12. Pilot Offer (Buyer-Safe, Grounded in Approved DNA / Campaign Offer)
  const dominantPattern: DemandPattern = patterns[0] ?? "hiring_outsourcing";
  const baseOffer =
    ctx.campaign.offer.trim() ||
    dnaCtx.text.slice(0, 180) ||
    `${campaignDisplayName(ctx.campaign)} scoped delivery pilot`;
  const proofPoint =
    dnaCtx.proofPoints[0] ||
    "Reference proof pending publication in Proof / Knowledge.";
  const pilotTitleByPattern: Record<DemandPattern, string> = {
    product_lifecycle: `NPI / Transition Pilot for ${target.company}`,
    award_subcontracting: `Subcontract Qualification Pilot for ${target.company}`,
    hiring_outsourcing: `Capacity-Bridge Pilot for ${target.company}`,
    displacement: `Low-Risk Parallel Evaluation Pilot for ${target.company}`,
    champion_moves: `First-90-Day Executive Quick-Win Pilot for ${target.company}`,
    regulatory_deadlines: `Compliance Readiness Sprint for ${target.company}`,
    future_buyer_calendar: `Pre-Cycle Scoping Pilot for ${target.company}`,
    cross_industry_mapping: `Cross-Industry Proof Transfer Pilot for ${target.company}`,
  };

  const pilotOffer: PilotOffer = {
    title: pilotTitleByPattern[dominantPattern],
    scope: matchedCrossPilotTemplate
      ? `${matchedCrossPilotTemplate.slice(0, 220)} (${baseOffer.slice(0, 120)})`
      : `Bounded initial pilot built around ${baseOffer.slice(0, 180)}.`,
    duration:
      dominantPattern === "regulatory_deadlines"
        ? "2–4 weeks ahead of compliance cutoff"
        : "3–4 weeks bounded validation sprint",
    proofPoint: proofPoint.slice(0, 220),
    cta:
      ctx.service.mode === "assisted"
        ? "Review scoped pilot brief with client team and schedule 20-minute buyer alignment call."
        : "Propose a 20-minute scoping review to validate technical fit and pilot milestones.",
    deliveryMode: ctx.service.mode,
  };

  // 13. Recommended Action
  const missingRole = buyerRoles.find((r) => r.coverage === "missing");
  let recommendedAction: RecommendedAction;
  if (disconfirmations.some((d) => d.penalty >= 25)) {
    recommendedAction = {
      action: `Review disconfirming signals (${disconfirmations[0].category}) and reject or defer ${target.company}.`,
      channel: "internal",
      owner: "staff",
      priority: "P2",
      rationale: disconfirmations[0].reason,
      targetSection: "sales",
    };
  } else if (observedFacts.length === 0) {
    recommendedAction = {
      action: `Capture at least one verified signal, CRM activity, or relationship event for ${target.company}.`,
      channel: "research",
      owner: "staff",
      priority: "P2",
      rationale: "No observed evidence recorded yet; avoid cold claims without corroboration.",
      targetSection: "discover",
    };
  } else if (missingRole && contacts.length === 0) {
    recommendedAction = {
      action: `Identify "${missingRole.role}" at ${target.company} before outreach.`,
      channel: "research",
      owner: "staff",
      priority: "P1",
      rationale: `Observed demand exists (score ${corroboration.score}/100), but no buyer contact is mapped yet.`,
      targetSection: "discover",
    };
  } else if (relationshipSignalCount > 0) {
    recommendedAction = {
      action: `Leverage warm relationship signal to validate "${hypotheses[0].statement.slice(0, 100)}" and propose pilot.`,
      channel: "warm_intro",
      owner: "staff",
      priority: corroboration.score >= 60 ? "P0" : "P1",
      rationale: `${relationshipSignalCount} relationship signal(s) corroborated with ${observedFacts.length} observed fact(s).`,
      targetSection: "relationships",
    };
  } else if (corroboration.score >= 65) {
    recommendedAction = {
      action: `Validate Opportunity DNA, promote ${target.company} to Sales pipeline, and prepare buyer-safe pilot brief for Deal Room.`,
      channel: dnaCtx.channels[0] || "email",
      owner: "staff",
      priority: "P0",
      rationale: `High corroboration (${corroboration.score}/100 across ${corroboration.sourceCount} source families).`,
      targetSection: "sales",
    };
  } else {
    recommendedAction = {
      action: `Validate working hypothesis with ${contacts[0]?.name || target.company} using low-friction pilot offer.`,
      channel: dnaCtx.channels[0] || "email",
      owner: "staff",
      priority: "P1",
      rationale: `Moderate/early signal (${corroboration.score}/100); needs human validation before heavy commitment.`,
      targetSection: "engage",
    };
  }

  // 14. Preserve Validation State & Compute Status
  const prevValidationRaw = asRec(existingData.validation);
  const prevValStatus = str(prevValidationRaw.status);
  const validation: ValidationState = {
    status:
      prevValStatus === "validated" || prevValStatus === "rejected"
        ? prevValStatus
        : "pending",
    decidedBy: str(prevValidationRaw.decidedBy),
    decidedAt: str(prevValidationRaw.decidedAt),
    note: str(prevValidationRaw.note),
    taskId: str(prevValidationRaw.taskId),
    dealId: str(prevValidationRaw.dealId),
    activityId: str(prevValidationRaw.activityId),
    proposalId: str(prevValidationRaw.proposalId),
    roomReady: Boolean(prevValidationRaw.roomReady),
  };

  let status: OpportunityDnaStatus = "open";
  if (validation.status === "validated") status = "validated";
  else if (validation.status === "rejected") status = "rejected";
  else if (isStale) status = "stale";

  // Canonical growth-plan fields: text, hypothesis, evidence[], next
  const evidenceStrings = observedFacts.slice(0, 10).map((f) => {
    const dt = f.observedAt ? f.observedAt.slice(0, 10) : "undated";
    return `[${f.sourceLabel} · ${dt}] ${f.summary}`;
  });
  const primaryHypothesis = hypotheses[0]?.statement ?? "";
  const summaryText =
    observedFacts.length > 0
      ? `${target.company} — Corroboration ${corroboration.score}/100 (${corroboration.confidence}) across ${corroboration.sourceCount} source(s) [${patterns.map((p) => DEMAND_PATTERN_LABELS[p]).join(", ")}]. Timing: ${timing.urgency} (${timing.decayStatus}). Budget: ${budgetEvidence.status}. Outsourcing: ${outsourcing.likelihood}.`
      : `${target.company} — No observed demand signals yet (score ${corroboration.score}/100). Log verified signals, CRM activity, or relationship events to corroborate.`;

  const prevMeta = asRec(existingData.engineMeta);
  const data: OpportunityDnaData = {
    text: summaryText,
    hypothesis: primaryHypothesis,
    evidence: evidenceStrings,
    next: recommendedAction.action,
    company: target.company,
    patterns,
    observedFacts,
    hypotheses,
    dnaAlignment,
    contacts,
    buyerRoles,
    timing,
    outsourcing,
    budgetEvidence,
    pilotOffer,
    recommendedAction,
    corroboration,
    decay,
    disconfirmations,
    crossIndustryMapping,
    calendarEntry: upcomingCal,
    validation,
    engineMeta: {
      synthesizedAt: str(prevMeta.synthesizedAt) || nowIso,
      lastRefreshedAt: nowIso,
      refreshCount: num(prevMeta.refreshCount, 0) + 1,
      refreshSource,
      zeroSpend: true,
    },
  };

  return {
    title: `Opportunity DNA: ${target.company}`,
    status,
    due: upcomingCal?.expectedDate || "",
    data,
  };
}

// ---------------------------------------------------------------------------
// Unlinked Market / Calendar Event Opportunity DNA
// ---------------------------------------------------------------------------

function upsertMarketEventOpportunityDna(params: {
  ctx: Context;
  evItem: Item;
  dnaCtx: ApprovedDnaContext;
  nowMs: number;
}): Item {
  const { ctx, evItem, dnaCtx, nowMs } = params;
  const nowIso = new Date(nowMs).toISOString();
  const today = isoDateUtc(nowMs);
  const d = asRec(evItem.data);
  const patRaw = str(d.pattern);
  const pattern: DemandPattern = (DEMAND_PATTERNS as readonly string[]).includes(patRaw)
    ? (patRaw as DemandPattern)
    : "future_buyer_calendar";
  const deadlineDate = str(d.deadlineDate) || evItem.due;
  const prepLeadDays = Math.max(0, Math.min(365, num(d.prepLeadDays, 30)));
  const obsAt = str(d.observedAt) || evItem.createdAt;
  const evidenceText = str(d.evidence);
  const isFuture = Boolean(deadlineDate && deadlineDate >= today);
  const { ageDays, decayedWeight } = computeDecayedWeight(18, obsAt, nowMs, isFuture);

  const fact: ObservedFact = {
    id: `event:${evItem.id}`,
    sourceKind: "demand_event",
    sourceFamily: "demand_event",
    sourceId: evItem.id,
    sourceLabel: `Demand Event (${str(d.source, "logged")})`,
    category: pattern,
    summary: `${evItem.title} — ${evidenceText.slice(0, 180)}`,
    observedAt: obsAt,
    url: str(d.url) || undefined,
    weight: 18,
    decayedWeight,
    ageDays,
    isFutureWindow: isFuture,
  };

  const dUntil = deadlineDate ? daysUntilDate(deadlineDate.slice(0, 10), nowMs) : 0;
  const calEntry: FutureCalendarEntry | null = deadlineDate
    ? {
        id: `cal:event:${evItem.id}`,
        targetId: "",
        company: str(d.crossIndustryTo) || "Market Cohort",
        eventType:
          pattern === "regulatory_deadlines"
            ? "regulatory_deadline"
            : pattern === "product_lifecycle"
              ? "product_milestone"
              : "procurement_cycle",
        pattern,
        title: evItem.title,
        expectedDate: deadlineDate.slice(0, 10),
        prepLeadDays,
        prepStartDate: addDaysIso(deadlineDate.slice(0, 10), -prepLeadDays) || deadlineDate.slice(0, 10),
        daysUntil: dUntil,
        prepStatus:
          dUntil < 0
            ? "overdue"
            : dUntil <= prepLeadDays
              ? "prep_now"
              : dUntil <= prepLeadDays + 30
                ? "upcoming"
                : "future",
        source: str(d.source, "demand_event"),
        recommendedPrep: `Map affected target accounts and prepare outreach ${prepLeadDays}d ahead of ${deadlineDate.slice(0, 10)}.`,
      }
    : null;

  const crossMap: CrossIndustryMappingEntry | null =
    str(d.crossIndustryFrom) && str(d.crossIndustryTo)
      ? {
          sourceIndustry: str(d.crossIndustryFrom),
          targetIndustry: str(d.crossIndustryTo),
          sharedNeed: evidenceText.slice(0, 180),
          transferableProof: dnaCtx.proofPoints[0] || campaignDisplayName(ctx.campaign),
          confidence: "medium",
        }
      : null;

  const score = Math.min(100, Math.round(decayedWeight + (dnaCtx.dnaStatus === "approved" ? 10 : 4)));
  const hypothesisStatement = `Market-level ${DEMAND_PATTERN_LABELS[pattern]} event "${evItem.title}" may trigger buying demand across matching accounts; map specific targets to corroborate.`;

  const data: OpportunityDnaData = {
    text: `Market Window: ${evItem.title} (${DEMAND_PATTERN_LABELS[pattern]}). Observed evidence logged; link target accounts to corroborate.`,
    hypothesis: hypothesisStatement,
    evidence: [`[${fact.sourceLabel} · ${obsAt.slice(0, 10)}] ${fact.summary}`],
    next: "Link affected target accounts in Discover or log target-specific corroborating signals.",
    company: str(d.crossIndustryTo) || "Market / Calendar Opportunity",
    patterns: uniq([pattern, ...(calEntry ? ["future_buyer_calendar"] : []), ...(crossMap ? ["cross_industry_mapping"] : [])]) as DemandPattern[],
    observedFacts: [fact],
    hypotheses: [
      {
        id: `hyp:market:${evItem.id}`,
        category: pattern,
        statement: hypothesisStatement,
        basis: "Market-level observed demand event awaiting account-level corroboration.",
        confidence: "low",
        status: "unverified",
      },
    ],
    dnaAlignment: {
      aligned: dnaCtx.dnaStatus === "approved",
      dnaItemId: dnaCtx.dnaItemId,
      dnaStatus: dnaCtx.dnaStatus,
      matchedIndustries: [],
      matchedRoles: [],
      matchedTriggers: [],
      matchedChannels: dnaCtx.channels.slice(0, 3),
      matchedMetrics: dnaCtx.metrics.slice(0, 3),
      crossIndustryBridge: crossMap
        ? `${crossMap.sourceIndustry} -> ${crossMap.targetIndustry}: ${crossMap.sharedNeed}`
        : "",
      rationale:
        dnaCtx.dnaStatus === "approved"
          ? `Linked against approved Business DNA "${dnaCtx.dnaTitle}".`
          : "Using campaign strategy fallback until Business DNA is approved.",
    },
    contacts: str(d.contactName)
      ? [
          {
            name: str(d.contactName),
            role: str(d.contactRole, "Stakeholder"),
            committeeRole: "champion",
            seniority: "unknown",
            source: "demand_event",
            verified: false,
          },
        ]
      : [],
    buyerRoles: (dnaCtx.roles.length ? dnaCtx.roles : ["Economic Buyer"]).slice(0, 4).map((r) => ({
      role: r,
      committeeRole: "unassigned",
      coverage: "missing",
      source: dnaCtx.dnaStatus === "approved" ? "business_dna" : "campaign_roles",
    })),
    timing: {
      urgency: calEntry && calEntry.daysUntil <= prepLeadDays ? "immediate" : "upcoming",
      windowStart: calEntry?.prepStartDate || today,
      windowEnd: calEntry?.expectedDate || addDaysIso(today, 45),
      triggerDate: obsAt.slice(0, 10),
      deadlineDate: calEntry?.expectedDate || "",
      rationale: calEntry
        ? `Expected ${calEntry.expectedDate} (prep lead ${prepLeadDays}d).`
        : "Logged market event.",
      freshnessScore: 100,
      decayStatus: "fresh",
    },
    outsourcing: str(d.outsourcingSignal)
      ? {
          likelihood: "observed",
          indicators: [str(d.outsourcingSignal)],
          makeVsBuyNote: "Outsourcing indicator recorded on event.",
          capacityGapEvidence: [str(d.outsourcingSignal)],
        }
      : {
          likelihood: "unknown",
          indicators: [],
          makeVsBuyNote: "Abstaining: validate outsourcing posture per target account.",
          capacityGapEvidence: [],
        },
    budgetEvidence: str(d.budgetSignal)
      ? {
          status: "indicated",
          signals: [str(d.budgetSignal)],
          estimatedValueInr: null,
          sourceNote: "Market event budget cue recorded.",
        }
      : {
          status: "unverified",
          signals: [],
          estimatedValueInr: null,
          sourceNote: "Abstaining: no account-level budget confirmed yet.",
        },
    pilotOffer: {
      title: `Readiness Pilot: ${evItem.title.slice(0, 80)}`,
      scope: ctx.campaign.offer.trim().slice(0, 180) || "Bounded diagnostic & readiness pilot.",
      duration: "2–4 weeks",
      proofPoint: dnaCtx.proofPoints[0] || "Pending published proof point.",
      cta: "Identify priority accounts affected by this window and validate pilot fit.",
      deliveryMode: ctx.service.mode,
    },
    recommendedAction: {
      action: "Map affected target accounts and validate account-level signals.",
      channel: dnaCtx.channels[0] || "email",
      owner: "staff",
      priority: calEntry && calEntry.prepStatus === "prep_now" ? "P0" : "P1",
      rationale: "Market-level demand event logged.",
      targetSection: "discover",
    },
    corroboration: {
      score,
      rawScore: score,
      decayedScore: score,
      sourceCount: 1,
      distinctSources: ["demand_event"],
      crmSignalCount: 0,
      relationshipSignalCount: 0,
      liveSignalCount: 1,
      radarSignalCount: 0,
      breakdown: [
        {
          factor: "Logged Market Event",
          points: Math.round(decayedWeight),
          detail: evItem.title,
        },
      ],
      confidence: "low",
    },
    decay: {
      halfLifeDays: DEFAULT_HALF_LIFE_DAYS,
      newestEvidenceAt: obsAt,
      oldestEvidenceAt: obsAt,
      averageAgeDays: ageDays,
      decayFactor: 1,
      staleThresholdDays: STALE_THRESHOLD_DAYS,
      isStale: false,
      note: isFuture
        ? `Active future window (${deadlineDate.slice(0, 10)}).`
        : `Logged ${ageDays}d ago.`,
    },
    disconfirmations: [],
    crossIndustryMapping: crossMap,
    calendarEntry: calEntry,
    validation: {
      status: "pending",
      decidedBy: "",
      decidedAt: "",
      note: "",
      taskId: "",
      dealId: "",
      activityId: "",
      proposalId: "",
      roomReady: false,
    },
    engineMeta: {
      synthesizedAt: nowIso,
      lastRefreshedAt: nowIso,
      refreshCount: 1,
      refreshSource: "event",
      zeroSpend: true,
    },
  };

  return put(ctx.campaign.id, {
    kind: "opportunity_dna",
    targetId: "",
    title: `Opportunity DNA: ${evItem.title}`,
    status: "open",
    due: calEntry?.expectedDate || "",
    data,
  });
}

// ---------------------------------------------------------------------------
// Future Buyer Calendar Builder (Across All Client Sources)
// ---------------------------------------------------------------------------

function buildFutureBuyerCalendar(
  ctx: Context,
  visibleItems: Item[],
  nowMs: number,
): FutureCalendarEntry[] {
  const entries = new Map<string, FutureCalendarEntry>();

  // Pull calendar entries already synthesized on opportunity_dna items
  for (const dna of visibleItems.filter((i) => i.kind === "opportunity_dna")) {
    const cal = dna.data.calendarEntry as FutureCalendarEntry | null | undefined;
    if (cal && typeof cal === "object" && typeof cal.expectedDate === "string" && cal.expectedDate) {
      const dUntil = daysUntilDate(cal.expectedDate, nowMs);
      const lead = num(cal.prepLeadDays, 14);
      entries.set(cal.id, {
        ...cal,
        daysUntil: dUntil,
        prepStatus:
          dUntil < 0
            ? "overdue"
            : dUntil <= lead
              ? "prep_now"
              : dUntil <= lead + 30
                ? "upcoming"
                : "future",
      });
    }
  }

  // Also include raw demand_event / radar / target followUps / deals with future dates
  const targetById = new Map(ctx.campaign.targets.map((t) => [t.id, t]));
  for (const ev of visibleItems.filter((i) => i.kind === "demand_event")) {
    const dt = (str(ev.data.deadlineDate) || ev.due).slice(0, 10);
    if (!dt) continue;
    const id = `cal:event:${ev.id}`;
    if (entries.has(id)) continue;
    const dUntil = daysUntilDate(dt, nowMs);
    const lead = num(ev.data.prepLeadDays, 30);
    const patRaw = str(ev.data.pattern);
    const pattern: DemandPattern = (DEMAND_PATTERNS as readonly string[]).includes(patRaw)
      ? (patRaw as DemandPattern)
      : "future_buyer_calendar";
    entries.set(id, {
      id,
      targetId: ev.targetId,
      company: targetById.get(ev.targetId)?.company || "Market Cohort",
      eventType:
        pattern === "regulatory_deadlines"
          ? "regulatory_deadline"
          : pattern === "product_lifecycle"
            ? "product_milestone"
            : "procurement_cycle",
      pattern,
      title: ev.title,
      expectedDate: dt,
      prepLeadDays: lead,
      prepStartDate: addDaysIso(dt, -lead) || dt,
      daysUntil: dUntil,
      prepStatus:
        dUntil < 0
          ? "overdue"
          : dUntil <= lead
            ? "prep_now"
            : dUntil <= lead + 30
              ? "upcoming"
              : "future",
      source: str(ev.data.source, "demand_event"),
      recommendedPrep: `Prep ${lead}d ahead of ${dt}.`,
    });
  }

  return [...entries.values()].sort((a, b) =>
    a.expectedDate.localeCompare(b.expectedDate),
  );
}

// ---------------------------------------------------------------------------
// Refresh Engine (Zero-Spend, Safe for Command Workflows & Agents)
// ---------------------------------------------------------------------------

function refreshDemandForClient(
  ctx: Context,
  options: {
    targetId?: string;
    maxTargets: number;
    refreshSource: "manual" | "workflow" | "agent" | "event";
  },
) {
  const clientId = ctx.campaign.id;
  const nowMs = Date.now();
  const visibleItems = filterItemsForRole(items(clientId), ctx.role);
  const dnaCtx = extractApprovedDnaContext(ctx.campaign, visibleItems);
  const crossMaps = visibleItems.filter((it) => it.kind === "cross_industry_map");
  const existingByTarget = new Map<string, Item>();
  for (const it of visibleItems) {
    if (it.kind === "opportunity_dna" && it.targetId && !existingByTarget.has(it.targetId)) {
      existingByTarget.set(it.targetId, it);
    }
  }

  let selectedTargets: Target[];
  if (options.targetId) {
    const match = ctx.campaign.targets.find((t) => t.id === options.targetId);
    if (!match) {
      throw new Problem(
        `Unknown target "${options.targetId}" for this client.`,
        400,
      );
    }
    selectedTargets = [match];
  } else {
    // Prioritize non-excluded targets plus any excluded target that already has an Opportunity DNA so its disconfirmation stays current
    const eligible = ctx.campaign.targets.filter(
      (t) => t.review !== "Excluded" || existingByTarget.has(t.id),
    );
    selectedTargets = eligible.slice(0, options.maxTargets);
  }

  let created = 0;
  let updated = 0;
  const touched: Item[] = [];

  for (const target of selectedTargets) {
    const existing = existingByTarget.get(target.id);
    const built = buildTargetOpportunityDna({
      ctx,
      target,
      visibleItems,
      dnaCtx,
      crossMaps,
      existingDna: existing,
      refreshSource: options.refreshSource,
      nowMs,
    });
    const saved = put(
      clientId,
      {
        kind: "opportunity_dna",
        targetId: target.id,
        title: built.title,
        status: built.status,
        due: built.due,
        data: built.data,
      },
      existing?.id,
    );
    if (existing) updated++;
    else created++;
    touched.push(saved);
  }

  audit(clientId, ctx.actor, `demand:refresh:${options.refreshSource}`);
  return {
    refreshed: touched.length,
    created,
    updated,
    refreshSource: options.refreshSource,
    dnaStatus: dnaCtx.dnaStatus,
    zeroSpend: true,
    items: touched,
  };
}

function recalculateManualDisconfirmation(
  item: Item,
  newEntry: DisconfirmationEntry,
): OpportunityDnaData {
  const d = asRec(item.data) as Partial<OpportunityDnaData>;
  const existing = Array.isArray(d.disconfirmations) ? [...d.disconfirmations] : [];
  existing.push(newEntry);

  const prevCorr = asRec(d.corroboration);
  const prevBreakdown = Array.isArray(prevCorr.breakdown)
    ? [...(prevCorr.breakdown as CorroborationBreakdown[])]
    : [];
  prevBreakdown.push({
    factor: `Disconfirmation (${newEntry.category})`,
    points: -newEntry.penalty,
    detail: newEntry.reason,
  });

  const nextScore = Math.max(0, Math.min(100, num(prevCorr.score, 0) - newEntry.penalty));
  const nextRaw = Math.max(0, Math.min(100, num(prevCorr.rawScore, nextScore) - newEntry.penalty));
  const hasCritical = existing.some((e) => e.penalty >= 25);
  const sourceCount = num(prevCorr.sourceCount, 0);
  const nextConfidence: CorroborationSummary["confidence"] =
    sourceCount === 0
      ? "insufficient"
      : nextScore >= 70 && sourceCount >= 2 && !hasCritical
        ? "high"
        : nextScore >= 40 && !hasCritical
          ? "moderate"
          : "low";

  const updatedHypotheses = Array.isArray(d.hypotheses)
    ? d.hypotheses.map((h) => ({
        ...h,
        status: hasCritical ? ("disconfirmed" as const) : h.status,
      }))
    : [];

  return {
    ...(d as OpportunityDnaData),
    disconfirmations: existing,
    hypotheses: updatedHypotheses,
    corroboration: {
      ...(prevCorr as CorroborationSummary),
      score: nextScore,
      rawScore: nextRaw,
      decayedScore: nextScore,
      breakdown: prevBreakdown,
      confidence: nextConfidence,
    },
    text: `${str(d.company, item.title)} — Corroboration ${nextScore}/100 (${nextConfidence}) after disconfirmation (${newEntry.category}: ${newEntry.reason.slice(0, 100)}).`,
  };
}

function findScopedItem(clientId: string, kind: string, id: string, role: "admin" | "manager"): Item {
  const visible = filterItemsForRole(items(clientId, kind), role);
  const found = visible.find((it) => it.id === id);
  if (!found) {
    throw new Problem(`Could not find ${kind} "${id}" for this client.`, 404);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Section Handler: execute(ctx, action, payload)
// ---------------------------------------------------------------------------

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "summary": {
      parseOrThrow(summarySchema, payload);
      const nowMs = Date.now();
      const visible = filterItemsForRole(items(clientId), ctx.role);
      const dnaCtx = extractApprovedDnaContext(ctx.campaign, visible);
      const opDnas = visible.filter((i) => i.kind === "opportunity_dna");
      const futureCalendar = buildFutureBuyerCalendar(ctx, visible, nowMs);

      const refreshWf = visible.find((w) => {
        if (w.kind !== "workflow") return false;
        const steps = Array.isArray(w.data.steps)
          ? (w.data.steps as Array<Record<string, unknown>>)
          : [];
        return (
          w.data.demandAutoRefresh === true ||
          steps.some((s) => str(s.kind) === "dispatch" && str(s.op) === "demand:refresh")
        );
      });

      return {
        counts: {
          totalOpportunities: opDnas.length,
          openCount: opDnas.filter((i) => i.status === "open").length,
          validatedCount: opDnas.filter((i) => i.status === "validated").length,
          rejectedCount: opDnas.filter((i) => i.status === "rejected").length,
          staleCount: opDnas.filter((i) => i.status === "stale").length,
          highConfidenceCount: opDnas.filter(
            (i) => str(asRec(i.data.corroboration).confidence) === "high",
          ).length,
          crmFedCount: opDnas.filter(
            (i) => num(asRec(i.data.corroboration).crmSignalCount, 0) > 0,
          ).length,
          relationshipFedCount: opDnas.filter(
            (i) => num(asRec(i.data.corroboration).relationshipSignalCount, 0) > 0,
          ).length,
        },
        dna: {
          status: dnaCtx.dnaStatus,
          title: dnaCtx.dnaTitle,
          industries: dnaCtx.industries,
          roles: dnaCtx.roles,
          triggers: dnaCtx.triggers,
          channels: dnaCtx.channels,
        },
        feedCounts: {
          signals: visible.filter((i) => i.kind === "signal").length,
          radarOpportunities: visible.filter((i) => i.kind === "opportunity").length,
          deals: visible.filter((i) => i.kind === "deal").length,
          meetings: visible.filter((i) => i.kind === "meeting").length,
          activities: visible.filter((i) => i.kind === "activity").length,
          crmSyncs: visible.filter((i) => i.kind === "crm_sync").length,
          relationships: visible.filter((i) => i.kind === "relationship_event").length,
          messages: visible.filter((i) => i.kind === "message").length,
          contacts: visible.filter((i) => i.kind === "contact").length,
          demandEvents: visible.filter((i) => i.kind === "demand_event").length,
          crossIndustryMaps: visible.filter((i) => i.kind === "cross_industry_map").length,
        },
        futureCalendar,
        refreshWorkflow: refreshWf
          ? {
              id: refreshWf.id,
              title: refreshWf.title,
              status: refreshWf.status,
              intervalMinutes: num(asRec(refreshWf.data.trigger).intervalMinutes, 0),
              lastRunAt: str(refreshWf.data.lastRunAt),
              nextRunAt: str(refreshWf.data.nextRunAt),
              runCount: num(refreshWf.data.runCount, 0),
            }
          : null,
      };
    }

    case "synthesize":
    case "refresh": {
      const input = parseOrThrow(refreshSchema, payload);
      return refreshDemandForClient(ctx, {
        targetId: input.targetId || undefined,
        maxTargets: input.maxTargets,
        refreshSource: input.refreshSource,
      });
    }

    case "log_event": {
      const input = parseOrThrow(logEventSchema, payload);
      if (input.targetId) {
        const exists = ctx.campaign.targets.some((t) => t.id === input.targetId);
        if (!exists) {
          throw new Problem(
            `Unknown target "${input.targetId}" for this client.`,
            400,
          );
        }
      }
      const today = isoDateUtc();
      const observedDate = input.observedAt || today;
      const evItem = put(clientId, {
        kind: "demand_event",
        targetId: input.targetId,
        title: input.title,
        status: "observed",
        due: input.deadlineDate,
        data: {
          pattern: input.pattern,
          observedAt: `${observedDate}T00:00:00.000Z`,
          deadlineDate: input.deadlineDate,
          prepLeadDays: input.prepLeadDays,
          source: input.source,
          url: input.url,
          evidence: input.evidence,
          isObserved: true,
          budgetSignal: input.budgetSignal,
          outsourcingSignal: input.outsourcingSignal,
          contactName: input.contactName,
          contactRole: input.contactRole,
          crossIndustryFrom: input.crossIndustryFrom,
          crossIndustryTo: input.crossIndustryTo,
          loggedBy: ctx.actor,
        },
      });

      let opportunityDna: Item | null = null;
      if (input.targetId) {
        const refreshed = refreshDemandForClient(ctx, {
          targetId: input.targetId,
          maxTargets: 1,
          refreshSource: "event",
        });
        opportunityDna = refreshed.items[0] ?? null;
      } else {
        const visible = filterItemsForRole(items(clientId), ctx.role);
        const dnaCtx = extractApprovedDnaContext(ctx.campaign, visible);
        opportunityDna = upsertMarketEventOpportunityDna({
          ctx,
          evItem,
          dnaCtx,
          nowMs: Date.now(),
        });
      }

      audit(clientId, ctx.actor, `demand:log_event:${input.pattern}`);
      return { event: evItem, opportunityDna };
    }

    case "delete_event": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      const ev = findScopedItem(clientId, "demand_event", id, ctx.role);
      remove(clientId, "demand_event", id);
      if (ev.targetId && ctx.campaign.targets.some((t) => t.id === ev.targetId)) {
        refreshDemandForClient(ctx, {
          targetId: ev.targetId,
          maxTargets: 1,
          refreshSource: "event",
        });
      } else if (!ev.targetId) {
        const orphan = filterItemsForRole(items(clientId, "opportunity_dna"), ctx.role).find(
          (dna) =>
            !dna.targetId &&
            Array.isArray(dna.data.observedFacts) &&
            (dna.data.observedFacts as Array<Record<string, unknown>>).every(
              (f) => str(f.sourceId) === id,
            ),
        );
        if (orphan) remove(clientId, "opportunity_dna", orphan.id);
      }
      audit(clientId, ctx.actor, "demand:delete_event");
      return { ok: true };
    }

    case "add_disconfirmation": {
      const input = parseOrThrow(addDisconfirmationSchema, payload);
      const dnaItem = findScopedItem(clientId, "opportunity_dna", input.id, ctx.role);
      const nowIso = new Date().toISOString();
      const entry: DisconfirmationEntry = {
        id: `manual:${Date.now().toString(36)}`,
        reason: input.reason,
        category: input.category,
        source: input.source || "staff_review",
        recordedBy: ctx.actor,
        recordedAt: nowIso,
        penalty: makeDisconfirmationPenalty(input.category),
        automatic: false,
      };
      const updatedData = recalculateManualDisconfirmation(dnaItem, entry);
      const saved = put(
        clientId,
        {
          kind: "opportunity_dna",
          targetId: dnaItem.targetId,
          title: dnaItem.title,
          status: dnaItem.status,
          due: dnaItem.due,
          data: updatedData,
        },
        dnaItem.id,
      );
      audit(clientId, ctx.actor, `demand:disconfirm:${input.category}`);
      return { opportunityDna: saved };
    }

    case "validate": {
      const input = parseOrThrow(validateSchema, payload);
      const dnaItem = findScopedItem(clientId, "opportunity_dna", input.id, ctx.role);

      if (input.createTask && input.taskOwner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only allowed in Assisted service mode. Assign to staff or switch mode in Delivery.",
          403,
        );
      }

      if (input.promoteToSales && !dnaItem.targetId) {
        throw new Problem(
          "Link this opportunity to a campaign target before promoting it to a Sales deal.",
          400,
        );
      }

      const d = asRec(dnaItem.data) as Partial<OpportunityDnaData>;
      const prevVal = asRec(d.validation);
      const nowIso = new Date().toISOString();
      const today = isoDateUtc();
      const company = str(d.company, dnaItem.title);
      const pilot = asRec(d.pilotOffer);
      const budget = asRec(d.budgetEvidence);
      const recAction = asRec(d.recommendedAction);

      let taskId = str(prevVal.taskId);
      let createdTask: Item | null = null;
      if (input.createTask) {
        const taskTitle =
          input.taskTitle ||
          `Execute validated demand play: ${company}`;
        const taskDraft: Draft = {
          kind: "task",
          targetId: dnaItem.targetId,
          title: taskTitle.slice(0, 200),
          status: "open",
          due: input.taskDue || addDaysIso(today, 3),
          data: {
            owner: input.taskOwner,
            note:
              input.note ||
              str(recAction.action) ||
              str(d.next) ||
              "Follow up on validated Opportunity DNA.",
            source: "demand_validation",
            opportunityDnaId: dnaItem.id,
            createdBy: ctx.actor,
          },
        };
        createdTask = put(clientId, taskDraft);
        taskId = createdTask.id;
      }

      let dealId = str(prevVal.dealId);
      let activityId = str(prevVal.activityId);
      let createdDeal: Item | null = null;
      let createdActivity: Item | null = null;

      if (input.promoteToSales && dnaItem.targetId) {
        const existingDeal = dealId
          ? filterItemsForRole(items(clientId, "deal"), ctx.role).find((x) => x.id === dealId)
          : undefined;
        const dealValue =
          input.dealValue > 0
            ? input.dealValue
            : num(budget.estimatedValueInr, 0);
        const dealTitle =
          input.dealTitle ||
          str(pilot.title) ||
          `${company} — Demand-Qualified Opportunity`;

        const dealDraft: Draft = {
          kind: "deal",
          targetId: dnaItem.targetId,
          title: dealTitle.slice(0, 200),
          status: existingDeal ? existingDeal.status : "qualified",
          due: input.dealDue || dnaItem.due || addDaysIso(today, 30),
          data: {
            ...(existingDeal ? existingDeal.data : {}),
            value: dealValue,
            source: "demand_engine",
            attribution: "sourced",
            probability: existingDeal ? num(existingDeal.data.probability, 20) : 20,
            nextStep: str(recAction.action) || str(d.next),
            owner: ctx.actor,
            notes: [
              `Validated from Opportunity DNA (${dnaItem.id}).`,
              input.note ? `Validation note: ${input.note}` : "",
              `Observed evidence count: ${Array.isArray(d.observedFacts) ? d.observedFacts.length : 0}.`,
            ]
              .filter(Boolean)
              .join(" "),
            opportunityDnaId: dnaItem.id,
            updatedBy: ctx.actor,
          },
        };
        createdDeal = put(clientId, dealDraft, existingDeal?.id);
        dealId = createdDeal.id;

        createdActivity = put(clientId, {
          kind: "activity",
          targetId: dnaItem.targetId,
          title: `Opportunity DNA validated: ${company}`,
          status: "logged",
          due: today,
          data: {
            type: "note",
            summary: `${str(d.text)} ${input.note ? `Note: ${input.note}` : ""}`.trim(),
            outcome: `Promoted to Sales deal (${dealId}).`,
            dealId,
            opportunityDnaId: dnaItem.id,
            actor: ctx.actor,
            occurredAt: nowIso,
          },
        });
        activityId = createdActivity.id;
      }

      let proposalId = str(prevVal.proposalId);
      let createdProposal: Item | null = null;
      let roomReady = Boolean(prevVal.roomReady);

      if (input.prepareRoomHandoff) {
        // Strictly buyer-safe draft: NO internal disconfirmations, NO raw internal hypotheses, NO admin costs.
        // Status stays "draft" until staff approves in Sales before sharing in Deal Rooms.
        const safePilotText = [
          `Pilot Proposal: ${str(pilot.title, `${company} Pilot`)}`,
          "",
          `Scope: ${str(pilot.scope, ctx.campaign.offer || "Scoped initial engagement.")}`,
          `Duration: ${str(pilot.duration, "3–4 weeks")}`,
          `Relevant Proof: ${str(pilot.proofPoint, "Available upon review.")}`,
          `Proposed Next Step: ${str(pilot.cta, "20-minute scoping review.")}`,
        ].join("\n");

        const existingProp = proposalId
          ? filterItemsForRole(items(clientId, "proposal"), ctx.role).find((x) => x.id === proposalId)
          : undefined;

        createdProposal = put(
          clientId,
          {
            kind: "proposal",
            targetId: dnaItem.targetId,
            title: str(pilot.title, `${company} Pilot Brief`).slice(0, 200),
            status: existingProp ? existingProp.status : "draft",
            due: input.dealDue || dnaItem.due || "",
            data: {
              ...(existingProp ? existingProp.data : {}),
              type: "proposal",
              text: safePilotText,
              summary: str(pilot.scope),
              amountInr: input.dealValue > 0 ? input.dealValue : num(budget.estimatedValueInr, 0),
              dealId: dealId || undefined,
              source: "demand_engine",
              opportunityDnaId: dnaItem.id,
              roomCandidate: true,
              createdBy: ctx.actor,
            },
          },
          existingProp?.id,
        );
        proposalId = createdProposal.id;
        roomReady = true;
      }

      const updatedHypotheses = Array.isArray(d.hypotheses)
        ? d.hypotheses.map((h) => ({ ...h, status: "validated" as const }))
        : [];

      const updated = put(
        clientId,
        {
          kind: "opportunity_dna",
          targetId: dnaItem.targetId,
          title: dnaItem.title,
          status: "validated",
          due: dnaItem.due,
          data: {
            ...dnaItem.data,
            hypotheses: updatedHypotheses,
            validation: {
              status: "validated",
              decidedBy: ctx.actor,
              decidedAt: nowIso,
              note: input.note,
              taskId,
              dealId,
              activityId,
              proposalId,
              roomReady,
            },
          },
        },
        dnaItem.id,
      );

      audit(clientId, ctx.actor, "demand:validate");
      return {
        opportunityDna: updated,
        task: createdTask,
        deal: createdDeal,
        activity: createdActivity,
        proposal: createdProposal,
      };
    }

    case "reject": {
      const input = parseOrThrow(rejectSchema, payload);
      const dnaItem = findScopedItem(clientId, "opportunity_dna", input.id, ctx.role);
      const nowIso = new Date().toISOString();
      const today = isoDateUtc();

      const disEntry: DisconfirmationEntry = {
        id: `reject:${Date.now().toString(36)}`,
        reason: input.reason,
        category: input.category,
        source: "manual_rejection",
        recordedBy: ctx.actor,
        recordedAt: nowIso,
        penalty: makeDisconfirmationPenalty(input.category),
        automatic: false,
      };
      const recalculated = recalculateManualDisconfirmation(dnaItem, disEntry);

      let revisitTask: Item | null = null;
      if (input.createFollowUpTask) {
        revisitTask = put(clientId, {
          kind: "task",
          targetId: dnaItem.targetId,
          title: `Revisit rejected opportunity: ${recalculated.company || dnaItem.title}`.slice(0, 200),
          status: "open",
          due: input.revisitDate || addDaysIso(today, 30),
          data: {
            owner: "staff",
            note: `Rejected (${input.category}): ${input.reason}`,
            source: "demand_rejection",
            opportunityDnaId: dnaItem.id,
            createdBy: ctx.actor,
          },
        });
      }

      let activity: Item | null = null;
      if (dnaItem.targetId) {
        activity = put(clientId, {
          kind: "activity",
          targetId: dnaItem.targetId,
          title: `Opportunity DNA rejected (${input.category})`,
          status: "logged",
          due: today,
          data: {
            type: "note",
            summary: input.reason,
            outcome: "Disqualified in Demand Engine",
            opportunityDnaId: dnaItem.id,
            actor: ctx.actor,
            occurredAt: nowIso,
          },
        });
      }

      const prevVal = asRec(recalculated.validation);
      const updated = put(
        clientId,
        {
          kind: "opportunity_dna",
          targetId: dnaItem.targetId,
          title: dnaItem.title,
          status: "rejected",
          due: dnaItem.due,
          data: {
            ...recalculated,
            hypotheses: (recalculated.hypotheses ?? []).map((h) => ({
              ...h,
              status: "disconfirmed" as const,
            })),
            validation: {
              ...prevVal,
              status: "rejected",
              decidedBy: ctx.actor,
              decidedAt: nowIso,
              note: input.reason,
              taskId: revisitTask?.id || str(prevVal.taskId),
              activityId: activity?.id || str(prevVal.activityId),
              roomReady: false,
            },
          },
        },
        dnaItem.id,
      );

      audit(clientId, ctx.actor, `demand:reject:${input.category}`);
      return { opportunityDna: updated, task: revisitTask, activity };
    }

    case "save_cross_industry": {
      const input = parseOrThrow(saveCrossIndustrySchema, payload);
      const existing = input.id
        ? findScopedItem(clientId, "cross_industry_map", input.id, ctx.role)
        : undefined;
      const saved = put(
        clientId,
        {
          kind: "cross_industry_map",
          targetId: "",
          title: input.title,
          status: input.active ? "active" : "paused",
          due: "",
          data: {
            sourceIndustry: input.sourceIndustry,
            targetIndustry: input.targetIndustry,
            sharedNeed: input.sharedNeed,
            triggerKeywords: uniq(input.triggerKeywords),
            targetRoles: uniq(input.targetRoles),
            transferableProof: input.transferableProof,
            pilotOfferTemplate: input.pilotOfferTemplate,
            active: input.active,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "demand:save_cross_industry");
      return { crossIndustryMap: saved };
    }

    case "delete_cross_industry": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      findScopedItem(clientId, "cross_industry_map", id, ctx.role);
      remove(clientId, "cross_industry_map", id);
      audit(clientId, ctx.actor, "demand:delete_cross_industry");
      return { ok: true };
    }

    case "setup_refresh_workflow": {
      const input = parseOrThrow(setupRefreshWorkflowSchema, payload);
      const visibleWfs = filterItemsForRole(items(clientId, "workflow"), ctx.role);
      const existing = visibleWfs.find((w) => {
        const steps = Array.isArray(w.data.steps)
          ? (w.data.steps as Array<Record<string, unknown>>)
          : [];
        return (
          w.data.demandAutoRefresh === true ||
          steps.some((s) => str(s.kind) === "dispatch" && str(s.op) === "demand:refresh")
        );
      });

      const nextRunAt = input.activate
        ? new Date(Date.now() + input.intervalMinutes * 60000).toISOString()
        : "";

      const saved = put(
        clientId,
        {
          kind: "workflow",
          title: existing?.title || "Zero-Spend Opportunity DNA Auto-Refresh",
          status: input.activate ? "active" : "paused",
          targetId: "",
          due: "",
          data: {
            description:
              "Opt-in zero-spend workflow that refreshes Opportunity DNA from live signals, CRM deals/activities, relationship events, and approved Business DNA without external API spend.",
            demandAutoRefresh: true,
            trigger: {
              type: "schedule",
              intervalMinutes: input.intervalMinutes,
              signalKeyword: "",
              intentMatch: "",
            },
            gates: [],
            steps: [
              {
                id: "demand-refresh-step",
                kind: "dispatch",
                op: "demand:refresh",
                queryTemplate: "",
                taskTitle: "",
                taskOwner: "staff",
                note: "Recompute Opportunity DNA corroboration, time decay, disconfirmations, and future buyer calendar with zero spend.",
                requireApproval: false,
              },
            ],
            maxTargetsPerRun: input.maxTargetsPerRun,
            cooldownMinutes: Math.max(60, Math.min(input.intervalMinutes, 1440)),
            ownerRole: ctx.role,
            createdBy: existing ? str(existing.data.createdBy, ctx.actor) : ctx.actor,
            updatedBy: ctx.actor,
            adminAuthorized: false,
            adminAuthorizedBy: "",
            lastRunAt: existing ? str(existing.data.lastRunAt) : "",
            nextRunAt,
            runCount: existing ? num(existing.data.runCount, 0) : 0,
            targetCooldowns: existing ? asRec(existing.data.targetCooldowns) : {},
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, "demand:setup_refresh_workflow");
      return { workflow: saved };
    }

    default:
      throw new Problem(`Unknown demand action "${action}".`, 400);
  }
}
