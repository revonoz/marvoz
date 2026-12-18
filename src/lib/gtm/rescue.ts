import { randomUUID } from "node:crypto";
import { z } from "zod";
import { generate } from "@/lib/gemini";
import { campaignDisplayName, type Target } from "@/lib/sales/campaign";
import type { Context, Item } from "./model";
import {
  DIMENSION_LABELS,
  HEALTH_DIMENSION_KEYS,
  type AccountabilityParty,
  type CompetitorThreat,
  type DimensionStatus,
  type HealthBand,
  type HealthDimensionKey,
  type PlanOwner,
  type PlanStatus,
  type Severity,
  type SignalCategory,
  type StepStatus,
} from "./rescueShared";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
} from "./store";

// =============================================================================
// Domain Types
// =============================================================================

export interface EvidenceRef {
  source: string;
  detail: string;
}

export interface DimensionAssessment {
  key: HealthDimensionKey;
  label: string;
  status: DimensionStatus;
  score: number | null;
  evidence: EvidenceRef[];
  gap: string;
  recoveryAction: string;
  operatorStatus?: DimensionStatus;
  operatorNote?: string;
  updatedAt?: string;
}

export interface WarningSignal {
  id: string;
  category: SignalCategory;
  severity: Severity;
  title: string;
  detail: string;
  source: string;
  observedAt: string;
  manual?: boolean;
}

export interface MutualPlanStep {
  id: string;
  title: string;
  stage: string;
  owner: PlanOwner;
  ownerLabel: string;
  due: string;
  done: boolean;
  status: StepStatus;
  shared: boolean;
  blocker: string;
  taskId: string;
  completedAt: string;
  updatedByBuyerAt: string;
  buyerNote: string;
}

export interface NamedBlocker {
  id: string;
  title: string;
  party: AccountabilityParty;
  namedOwner: string;
  severity: Severity;
  status: "open" | "resolved";
  due: string;
  resolution: string;
  stepId: string;
  taskId: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string;
}

export interface SlaOverdueItem {
  kind: "step" | "task" | "blocker" | "deal";
  id: string;
  title: string;
  party: PlanOwner;
  due: string;
  daysOverdue: number;
  severity: "warning" | "breach";
}

export interface LinkedRoomSummary {
  id: string;
  title: string;
  status: string;
  publishedAt: string;
  lastBuyerProgressAt: string;
  buyerChecklistProgress: {
    completed: number;
    total: number;
    lastUpdatedAt: string;
  };
  buyerQuestionsCount: number;
  unansweredBuyerQuestions: number;
  recentBuyerQuestions: Array<{
    id: string;
    by: string;
    text: string;
    createdAt: string;
  }>;
}

export interface DealRescueReport {
  dealId: string;
  title: string;
  targetId: string;
  company: string;
  stage: string;
  isClosed: boolean;
  value: number;
  attribution: string;
  owner: string;
  due: string;
  nextStep: string;
  nextStepUpdatedAt: string;
  updatedAt: string;
  healthItemId: string;
  healthScore: number;
  scoreIsEstimate: true;
  band: HealthBand;
  coveragePct: number;
  dimensions: DimensionAssessment[];
  competitor: {
    name: string;
    threat: CompetitorThreat;
    advantage: string;
  };
  recoveryNotes: string;
  signals: WarningSignal[];
  signalCounts: {
    activity: number;
    objection: number;
    postponement: number;
    total: number;
  };
  recoverySummary: {
    headline: string;
    topRisks: string[];
    recommendedNextSteps: string[];
    aiBrief: string;
    aiModel: string;
    aiGeneratedAt: string;
  };
  mutualPlan: {
    id: string;
    title: string;
    status: PlanStatus;
    due: string;
    summary: string;
    dnaItemId: string;
    stagesSource: "approved_dna" | "default";
    lastBuyerProgressAt: string;
    updatedAt: string;
    completedSteps: number;
    totalSteps: number;
    sharedSteps: number;
    buyerCompletedSteps: number;
    buyerTotalSteps: number;
    steps: Array<
      MutualPlanStep & {
        overdue: boolean;
        daysOverdue: number;
        linkedTaskStatus: string;
        linkedTaskOwner: string;
        linkedTaskOutcome: string;
      }
    >;
  } | null;
  rooms: LinkedRoomSummary[];
  blockers: Array<
    NamedBlocker & {
      overdue: boolean;
      daysOverdue: number;
    }
  >;
  linkedTasks: Array<{
    id: string;
    title: string;
    status: string;
    owner: "staff" | "client";
    due: string;
    overdue: boolean;
    daysOverdue: number;
    note: string;
    outcome: string;
    dealId: string;
    stepId: string;
    blockerId: string;
    updatedAt: string;
  }>;
  sla: {
    totalOverdue: number;
    marvozOverdue: number;
    clientOverdue: number;
    buyerOverdue: number;
    criticalBreaches: number;
    dealDueOverdueDays: number;
    items: SlaOverdueItem[];
  };
  outcomes: {
    dealNextStep: string;
    dealNextStepUpdatedAt: string;
    completedSteps: number;
    totalSteps: number;
    buyerUpdates: Array<{
      stepId: string;
      title: string;
      done: boolean;
      updatedByBuyerAt: string;
      buyerNote: string;
    }>;
    taskOutcomes: Array<{
      taskId: string;
      title: string;
      owner: "staff" | "client";
      status: string;
      outcome: string;
      updatedAt: string;
    }>;
    resolvedBlockers: Array<{
      id: string;
      title: string;
      party: AccountabilityParty;
      namedOwner: string;
      resolution: string;
      updatedAt: string;
    }>;
  };
}

export interface RescueSummaryPayload {
  serviceMode: "managed" | "assisted";
  approvedDna: {
    available: boolean;
    itemId: string;
    title: string;
    stages: string[];
    updatedAt: string;
  };
  portfolio: {
    totalDeals: number;
    activeDeals: number;
    criticalCount: number;
    atRiskCount: number;
    watchCount: number;
    healthyCount: number;
    plansCount: number;
    sharedInRoomsCount: number;
    overdueSlaTotal: number;
    marvozOverdue: number;
    clientOverdue: number;
    buyerOverdue: number;
    openBlockersCount: number;
    openTasksCount: number;
    outcomesRecordedCount: number;
  };
  deals: DealRescueReport[];
}

// =============================================================================
// Strict Zod Schemas
// =============================================================================

const isoDateSchema = z.union([z.literal(""), z.iso.date()]);
const idSchema = z.string().trim().min(1).max(128);
const dimensionStatusSchema = z.enum(["verified", "partial", "gap", "unknown"]);
const planOwnerSchema = z.enum(["marvoz", "client", "buyer", "joint"]);
const planStatusSchema = z.enum(["draft", "active", "at_risk", "completed"]);
const stepStatusSchema = z.enum(["pending", "in_progress", "blocked", "done"]);
const partySchema = z.enum(["marvoz", "client", "buyer"]);
const severitySchema = z.enum(["low", "medium", "high"]);
const signalCategorySchema = z.enum(["activity", "objection", "postponement"]);
const competitorThreatSchema = z.enum(["none", "low", "medium", "high", "unknown"]);

const dimOverrideSchema = z.strictObject({
  status: dimensionStatusSchema,
  note: z.string().trim().max(1000).default(""),
});

const summarySchema = z
  .strictObject({
    dealId: idSchema.optional(),
  })
  .optional()
  .default({});

const assessDealSchema = z.strictObject({
  dealId: idSchema,
  dimensions: z
    .strictObject({
      requirement: dimOverrideSchema.optional(),
      authority: dimOverrideSchema.optional(),
      purchasing_process: dimOverrideSchema.optional(),
      budget: dimOverrideSchema.optional(),
      timeline: dimOverrideSchema.optional(),
      competitor: dimOverrideSchema.optional(),
      proof_gaps: dimOverrideSchema.optional(),
      technical_fit: dimOverrideSchema.optional(),
      buyer_commitment: dimOverrideSchema.optional(),
    })
    .optional(),
  competitor: z
    .strictObject({
      name: z.string().trim().max(200).default(""),
      threat: competitorThreatSchema.default("unknown"),
      advantage: z.string().trim().max(1000).default(""),
    })
    .optional(),
  warningNote: z
    .strictObject({
      category: signalCategorySchema,
      severity: severitySchema.default("medium"),
      title: z.string().trim().min(2).max(200),
      detail: z.string().trim().max(1000).default(""),
    })
    .optional(),
  clearWarningId: idSchema.optional(),
  recoveryNotes: z.string().trim().max(4000).optional(),
});

const recoverySynthesizeSchema = z.strictObject({
  dealId: idSchema,
  useAi: z.boolean().default(false),
  focus: z.string().trim().max(400).optional().default(""),
});

const updateDealNextStepSchema = z.strictObject({
  dealId: idSchema,
  nextStep: z.string().trim().min(2).max(500),
  due: isoDateSchema.optional(),
  logActivity: z.boolean().default(true),
  outcomeNote: z.string().trim().max(1000).optional().default(""),
});

const stepInputSchema = z.strictObject({
  id: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(2).max(240),
  stage: z.string().trim().max(120).default("Execution"),
  owner: planOwnerSchema.default("marvoz"),
  ownerLabel: z.string().trim().max(120).default(""),
  due: isoDateSchema.default(""),
  done: z.boolean().default(false),
  status: stepStatusSchema.optional(),
  shared: z.boolean().default(true),
  blocker: z.string().trim().max(500).default(""),
  taskId: z.string().trim().max(128).default(""),
});

const planGenerateSchema = z.strictObject({
  dealId: idSchema,
  title: z.string().trim().max(240).optional(),
  summary: z.string().trim().max(1500).optional(),
  targetCloseDate: isoDateSchema.optional(),
  includeGapSteps: z.boolean().default(true),
  overwrite: z.boolean().default(false),
});

const planSaveSchema = z.strictObject({
  id: idSchema.optional(),
  dealId: idSchema,
  title: z.string().trim().min(2).max(240),
  status: planStatusSchema.default("active"),
  due: isoDateSchema.default(""),
  summary: z.string().trim().max(1500).default(""),
  steps: z.array(stepInputSchema).min(1).max(60),
});

const planStepUpdateSchema = z
  .strictObject({
    planId: idSchema,
    stepId: z.string().trim().min(1).max(80),
    done: z.boolean().optional(),
    status: stepStatusSchema.optional(),
    title: z.string().trim().min(2).max(240).optional(),
    stage: z.string().trim().max(120).optional(),
    owner: planOwnerSchema.optional(),
    ownerLabel: z.string().trim().max(120).optional(),
    due: isoDateSchema.optional(),
    shared: z.boolean().optional(),
    blocker: z.string().trim().max(500).optional(),
    syncDealNextStep: z.boolean().optional().default(false),
  })
  .refine(
    (v) =>
      v.done !== undefined ||
      v.status !== undefined ||
      v.title !== undefined ||
      v.stage !== undefined ||
      v.owner !== undefined ||
      v.ownerLabel !== undefined ||
      v.due !== undefined ||
      v.shared !== undefined ||
      v.blocker !== undefined,
    { message: "Provide at least one step field to update." },
  );

const planDeleteSchema = z.strictObject({
  planId: idSchema,
});

const blockerSaveSchema = z.strictObject({
  dealId: idSchema,
  id: idSchema.optional(),
  title: z.string().trim().min(2).max(240),
  party: partySchema,
  namedOwner: z.string().trim().min(1).max(120),
  severity: severitySchema.default("high"),
  status: z.enum(["open", "resolved"]).default("open"),
  due: isoDateSchema.default(""),
  resolution: z.string().trim().max(1000).default(""),
  stepId: z.string().trim().max(80).default(""),
  taskId: z.string().trim().max(128).default(""),
});

const blockerDeleteSchema = z.strictObject({
  dealId: idSchema,
  blockerId: idSchema,
});

const taskCreateSchema = z.strictObject({
  dealId: idSchema,
  title: z.string().trim().min(2).max(240),
  owner: z.enum(["staff", "client"]),
  due: isoDateSchema.default(""),
  note: z.string().trim().min(1).max(2400),
  mutualPlanId: z.string().trim().max(128).default(""),
  stepId: z.string().trim().max(80).default(""),
  blockerId: z.string().trim().max(128).default(""),
});

const taskUpdateSchema = z
  .strictObject({
    taskId: idSchema,
    status: z.enum(["open", "done"]).optional(),
    owner: z.enum(["staff", "client"]).optional(),
    due: isoDateSchema.optional(),
    note: z.string().trim().max(2400).optional(),
    outcome: z.string().trim().max(2400).optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.owner !== undefined ||
      v.due !== undefined ||
      v.note !== undefined ||
      v.outcome !== undefined,
    { message: "Provide at least one task field to update." },
  );

// =============================================================================
// Safe Parsing & Date Helpers
// =============================================================================

function parseStrict<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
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

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function strList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter(Boolean);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number, baseDate?: string): string {
  const baseMs =
    baseDate && /^\d{4}-\d{2}-\d{2}$/.test(baseDate)
      ? Date.parse(`${baseDate}T00:00:00Z`)
      : Date.now();
  const safeMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeMs + days * 86_400_000).toISOString().slice(0, 10);
}

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = Date.parse(
    earlierIso.length === 10 ? `${earlierIso}T00:00:00Z` : earlierIso,
  );
  const b = Date.parse(
    laterIso.length === 10 ? `${laterIso}T00:00:00Z` : laterIso,
  );
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

function overdueDays(due: string, today: string): number {
  const clean = due.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const diff = daysBetweenIso(clean, today);
  return diff > 0 ? diff : 0;
}

function normalizeOwner(raw: unknown): PlanOwner {
  const v = str(raw).toLowerCase().trim();
  if (v === "marvoz" || v === "staff") return "marvoz";
  if (v === "client") return "client";
  if (v === "buyer") return "buyer";
  if (v === "joint" || v === "both") return "joint";
  return "marvoz";
}

function normalizePlanStatus(raw: unknown): PlanStatus {
  const v = str(raw).toLowerCase().trim();
  if (v === "draft" || v === "active" || v === "at_risk" || v === "completed") {
    return v;
  }
  return "active";
}

function normalizeStepStatus(raw: unknown, done: boolean): StepStatus {
  if (done) return "done";
  const v = str(raw).toLowerCase().trim();
  if (v === "pending" || v === "in_progress" || v === "blocked") return v;
  return "pending";
}

function normalizeParty(raw: unknown): AccountabilityParty {
  const v = str(raw).toLowerCase().trim();
  if (v === "client") return "client";
  if (v === "buyer") return "buyer";
  return "marvoz";
}

function normalizeSeverity(raw: unknown): Severity {
  const v = str(raw).toLowerCase().trim();
  if (v === "low" || v === "medium" || v === "high") return v;
  return "medium";
}

function normalizeThreat(raw: unknown): CompetitorThreat {
  const v = str(raw).toLowerCase().trim();
  if (
    v === "none" ||
    v === "low" ||
    v === "medium" ||
    v === "high" ||
    v === "unknown"
  ) {
    return v;
  }
  return "unknown";
}

function parsePlanSteps(raw: unknown): MutualPlanStep[] {
  if (!Array.isArray(raw)) return [];
  const out: MutualPlanStep[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = rec(raw[i]);
    const title = str(entry.title).trim();
    if (!title) continue;
    const done = Boolean(entry.done || entry.status === "done");
    const status = normalizeStepStatus(entry.status, done);
    out.push({
      id: str(entry.id).trim() || `step-${i + 1}`,
      title,
      stage: str(entry.stage).trim() || "Execution",
      owner: normalizeOwner(entry.owner),
      ownerLabel: str(entry.ownerLabel).trim(),
      due: str(entry.due).trim().slice(0, 10),
      done,
      status,
      shared: entry.shared !== false,
      blocker: str(entry.blocker).trim(),
      taskId: str(entry.taskId).trim(),
      completedAt: str(entry.completedAt).trim(),
      updatedByBuyerAt: str(entry.updatedByBuyerAt).trim(),
      buyerNote: str(entry.buyerNote).trim(),
    });
  }
  return out;
}

function parseBlockers(raw: unknown): NamedBlocker[] {
  if (!Array.isArray(raw)) return [];
  const out: NamedBlocker[] = [];
  for (const entryRaw of raw) {
    const e = rec(entryRaw);
    const title = str(e.title).trim();
    if (!title) continue;
    out.push({
      id: str(e.id).trim() || `blk-${randomUUID().slice(0, 8)}`,
      title,
      party: normalizeParty(e.party),
      namedOwner: str(e.namedOwner).trim() || "Unassigned",
      severity: normalizeSeverity(e.severity),
      status: e.status === "resolved" ? "resolved" : "open",
      due: str(e.due).trim().slice(0, 10),
      resolution: str(e.resolution).trim(),
      stepId: str(e.stepId).trim(),
      taskId: str(e.taskId).trim(),
      createdAt: str(e.createdAt).trim(),
      updatedAt: str(e.updatedAt).trim(),
      resolvedAt: str(e.resolvedAt).trim(),
    });
  }
  return out;
}

function parseManualWarnings(raw: unknown): WarningSignal[] {
  if (!Array.isArray(raw)) return [];
  const out: WarningSignal[] = [];
  for (const entryRaw of raw) {
    const e = rec(entryRaw);
    const title = str(e.title).trim();
    const cat = str(e.category).trim();
    if (
      !title ||
      (cat !== "activity" && cat !== "objection" && cat !== "postponement")
    ) {
      continue;
    }
    out.push({
      id: str(e.id).trim() || `sig-${randomUUID().slice(0, 8)}`,
      category: cat,
      severity: normalizeSeverity(e.severity),
      title,
      detail: str(e.detail).trim(),
      source: str(e.source).trim() || "Operator note",
      observedAt: str(e.observedAt).trim(),
      manual: true,
    });
  }
  return out;
}

// =============================================================================
// Approved DNA Stages Loader (safe, role-filtered)
// =============================================================================

function getApprovedDna(visibleItems: Item[]): {
  available: boolean;
  itemId: string;
  title: string;
  stages: string[];
  updatedAt: string;
} {
  const dnaItems = visibleItems.filter(
    (it) => it.kind === "business_dna" && it.status === "approved",
  );
  const chosen = dnaItems.find((it) => strList(it.data.stages).length > 0) ?? dnaItems[0];
  if (!chosen) {
    return {
      available: false,
      itemId: "",
      title: "",
      stages: [],
      updatedAt: "",
    };
  }
  const stages = Array.from(new Set(strList(chosen.data.stages))).slice(0, 12);
  return {
    available: stages.length > 0,
    itemId: chosen.id,
    title: chosen.title,
    stages,
    updatedAt: chosen.updatedAt,
  };
}

const DEFAULT_CLOSING_STAGES = [
  "Discovery & Requirement Lock",
  "Technical & Proof Validation",
  "Commercial & Budget Alignment",
  "Procurement & Legal Approval",
  "Kickoff & Mutual Sign-off",
];

// =============================================================================
// Deal Health, Warning Signals & Reasoned Recovery Engine
// =============================================================================

const AUTHORITY_ROLE_RE =
  /\b(vp|vice president|director|head|chief|ceo|cto|cfo|coo|cio|founder|owner|partner|gm|general manager|procurement|purchasing|category lead|plant head|md|managing director)\b/i;
const PROCUREMENT_RE =
  /\b(procurement|purchase order|\bpo\b|vendor registration|msa|legal|redline|infosec|security review|compliance|finance sign|committee|tender|rfp|rfq|sow)\b/i;
const BUDGET_RE =
  /\b(budget|pricing|quote|quotation|commercial|retainer|capex|opex|inr|usd|eur|cost|roi|approval limit)\b/i;
const COMPETITOR_RE =
  /\b(competitor|incumbent|alternative|rival|other vendor|competing|compared to|status quo|in-house|currently using)\b/i;
const OBJECTION_RE =
  /\b(objection|expensive|too high|price|concern|risk|blocker|hesitant|skeptical|not convinced|pushback|rejected|issue|missing certification|no proof)\b/i;
const POSTPONEMENT_RE =
  /\b(postpone|defer|delay|next quarter|next month|hold|on hold|pause|paused|reschedule|revisit|freeze|frozen|after audit|not now|later)\b/i;

function evaluateDeal(params: {
  ctx: Context;
  deal: Item;
  target: Target | undefined;
  visibleItems: Item[];
  today: string;
}): DealRescueReport {
  const { ctx, deal, target, visibleItems, today } = params;
  const dealData = rec(deal.data);
  const company = target?.company || deal.title;
  const isClosed = deal.status === "won" || deal.status === "lost";

  const healthItem = visibleItems.find(
    (it) => it.kind === "deal_health" && str(it.data.dealId) === deal.id,
  );
  const healthData = rec(healthItem?.data);
  const operatorDims = rec(healthData.dimensions);

  const planItem = visibleItems.find(
    (it) => it.kind === "mutual_plan" && str(it.data.dealId) === deal.id,
  );
  const planData = rec(planItem?.data);
  const planSteps = planItem ? parsePlanSteps(planData.steps) : [];

  const targetId = deal.targetId;
  const targetItems = (kind: string) =>
    visibleItems.filter((it) => it.kind === kind && it.targetId === targetId);

  const contacts = targetItems("contact");
  const meetings = targetItems("meeting").filter(
    (m) => !str(m.data.dealId) || str(m.data.dealId) === deal.id,
  );
  const activities = targetItems("activity").filter(
    (a) => !str(a.data.dealId) || str(a.data.dealId) === deal.id,
  );
  const transcripts = targetItems("transcript").filter(
    (t) => !str(t.data.dealId) || str(t.data.dealId) === deal.id,
  );
  const messages = targetItems("message");
  const proposals = targetItems("proposal").filter(
    (p) => !str(p.data.dealId) || str(p.data.dealId) === deal.id,
  );
  const approvals = targetItems("approval");
  const opportunities = [
    ...targetItems("opportunity"),
    ...targetItems("opportunity_dna"),
  ];
  const relationshipEvents = targetItems("relationship_event");
  const approvedKnowledge = visibleItems.filter(
    (it) =>
      (it.kind === "knowledge" || it.kind === "passport") &&
      it.status === "approved",
  );
  const publishedCaseStudies = visibleItems.filter(
    (it) =>
      it.kind === "case_study" &&
      (it.status === "approved" || it.status === "published") &&
      it.data.consent === true,
  );
  const visiblePricing = targetItems("pricing");

  // Linked Rooms (read-only, already role-filtered via filterItemsForRole)
  const roomItems = visibleItems.filter((it) => {
    if (it.kind !== "buyer_room") return false;
    const mpId = str(it.data.mutualPlanId);
    const rDealId = str(it.data.dealId);
    if (planItem && mpId && mpId === planItem.id) return true;
    if (rDealId && rDealId === deal.id) return true;
    return Boolean(!mpId && !rDealId && it.targetId === targetId);
  });

  const rooms: LinkedRoomSummary[] = roomItems.map((r) => {
    const rd = rec(r.data);
    const prog = rec(rd.buyerChecklistProgress);
    const rawQuestions = Array.isArray(rd.questions) ? rd.questions : [];
    const buyerQuestions: Array<{
      id: string;
      by: string;
      text: string;
      createdAt: string;
    }> = [];
    const repliedIds = new Set<string>();
    for (const qRaw of rawQuestions) {
      const q = rec(qRaw);
      const replyTo = str(q.replyToId);
      if (str(q.role) === "staff" && replyTo) repliedIds.add(replyTo);
    }
    let unanswered = 0;
    for (const qRaw of rawQuestions) {
      const q = rec(qRaw);
      if (str(q.role) === "buyer") {
        const qId = str(q.id);
        if (qId && !repliedIds.has(qId)) unanswered++;
        buyerQuestions.push({
          id: qId,
          by: str(q.by, "Buyer"),
          text: str(q.text),
          createdAt: str(q.createdAt),
        });
      }
    }
    return {
      id: r.id,
      title: r.title,
      status: r.status || "draft",
      publishedAt: str(rd.publishedAt),
      lastBuyerProgressAt: str(rd.lastBuyerProgressAt),
      buyerChecklistProgress: {
        completed: num(prog.completed, 0),
        total: num(prog.total, 0),
        lastUpdatedAt: str(prog.lastUpdatedAt),
      },
      buyerQuestionsCount: buyerQuestions.length,
      unansweredBuyerQuestions: unanswered,
      recentBuyerQuestions: buyerQuestions.slice(-3).reverse(),
    };
  });

  // Blockers & Linked Tasks
  const rawBlockers = parseBlockers(healthData.blockers);
  const stepTaskIds = new Set(planSteps.map((s) => s.taskId).filter(Boolean));
  const blockerTaskIds = new Set(rawBlockers.map((b) => b.taskId).filter(Boolean));
  const allTargetTasks = visibleItems.filter((it) => it.kind === "task");
  const linkedTaskItems = allTargetTasks.filter((t) => {
    const td = rec(t.data);
    if (str(td.dealId) === deal.id) return true;
    if (planItem && str(td.mutualPlanId) === planItem.id) return true;
    if (stepTaskIds.has(t.id) || blockerTaskIds.has(t.id)) return true;
    return false;
  });

  const taskById = new Map<string, Item>();
  for (const t of linkedTaskItems) taskById.set(t.id, t);

  const combinedTextCorpus = [
    str(dealData.notes),
    str(dealData.nextStep),
    ...activities.map((a) => `${a.title} ${str(a.data.summary)} ${str(a.data.outcome)}`),
    ...transcripts.map(
      (t) =>
        `${str(t.data.briefing)} ${strList(t.data.requirements).join(" ")} ${strList(t.data.objectionsAndRisks).join(" ")}`,
    ),
    ...messages
      .filter((m) => m.status === "received")
      .map((m) => `${str(m.data.subject)} ${str(m.data.body)}`),
    ...relationshipEvents.map((re) => `${re.title} ${str(re.data.text)}`),
  ]
    .filter(Boolean)
    .join("\n");

  // ---------------------------------------------------------------------------
  // Evaluate all 9 health dimensions with hard evidence + operator overrides
  // ---------------------------------------------------------------------------
  const dimensions: DimensionAssessment[] = [];

  const applyOperatorOverride = (
    key: HealthDimensionKey,
    auto: {
      status: DimensionStatus;
      evidence: EvidenceRef[];
      gap: string;
      recoveryAction: string;
    },
  ): DimensionAssessment => {
    const ov = rec(operatorDims[key]);
    const ovStatusRaw = str(ov.status);
    const ovStatus: DimensionStatus | undefined =
      ovStatusRaw === "verified" ||
      ovStatusRaw === "partial" ||
      ovStatusRaw === "gap" ||
      ovStatusRaw === "unknown"
        ? ovStatusRaw
        : undefined;
    const ovNote = str(ov.note).trim();
    const ovAt = str(ov.updatedAt).trim();

    const evidence = [...auto.evidence];
    if (ovNote) {
      evidence.push({ source: "Operator assessment", detail: ovNote });
    }
    const status = ovStatus ?? auto.status;
    const score =
      status === "verified"
        ? 100
        : status === "partial"
          ? 60
          : status === "gap"
            ? 20
            : null;
    return {
      key,
      label: DIMENSION_LABELS[key],
      status,
      score,
      evidence,
      gap: status === "verified" ? "" : auto.gap,
      recoveryAction:
        status === "verified" ? "Maintain alignment as deal advances." : auto.recoveryAction,
      operatorStatus: ovStatus,
      operatorNote: ovNote || undefined,
      updatedAt: ovAt || undefined,
    };
  };

  // 1. Requirement
  {
    const ev: EvidenceRef[] = [];
    if (target?.projectConfirmed && target.project) {
      ev.push({
        source: `Target (${company})`,
        detail: `Confirmed project: ${target.project}`,
      });
    } else if (target?.project) {
      ev.push({
        source: `Target (${company})`,
        detail: `Unconfirmed project hypothesis: ${target.project}`,
      });
    }
    if (target?.projectEvidence) {
      ev.push({ source: "Target evidence", detail: target.projectEvidence });
    }
    const tReqs = transcripts.flatMap((t) => strList(t.data.requirements));
    if (tReqs.length > 0) {
      ev.push({
        source: `Transcripts (${transcripts.length})`,
        detail: tReqs.slice(0, 2).join("; "),
      });
    }
    for (const opp of opportunities.slice(0, 2)) {
      const text = str(opp.data.requirements) || str(opp.data.hypothesis) || opp.title;
      ev.push({ source: `Opportunity (${opp.kind})`, detail: text.slice(0, 160) });
    }
    const status: DimensionStatus =
      target?.projectConfirmed || tReqs.length >= 2
        ? "verified"
        : ev.length > 0
          ? "partial"
          : "unknown";
    dimensions.push(
      applyOperatorOverride("requirement", {
        status,
        evidence: ev,
        gap:
          status === "unknown"
            ? "No confirmed buyer requirements or active project evidence recorded."
            : "Project requirements are still unconfirmed or high-level.",
        recoveryAction: `Run a focused requirement-lock step with ${company} and confirm written acceptance criteria.`,
      }),
    );
  }

  // 2. Authority
  {
    const ev: EvidenceRef[] = [];
    const decisionContacts = contacts.filter((c) =>
      AUTHORITY_ROLE_RE.test(`${c.title} ${str(c.data.role)}`),
    );
    if (target?.buyer) {
      ev.push({ source: `Target (${company})`, detail: `Recorded buyer: ${target.buyer}` });
    }
    if (contacts.length > 0) {
      ev.push({
        source: `Contacts (${contacts.length})`,
        detail: contacts
          .slice(0, 3)
          .map((c) => `${c.title}${str(c.data.role) ? ` (${str(c.data.role)})` : ""}`)
          .join(", "),
      });
    }
    const totalStakeholders = contacts.length + (target?.buyer && contacts.length === 0 ? 1 : 0);
    const status: DimensionStatus =
      decisionContacts.length >= 1 && totalStakeholders >= 2
        ? "verified"
        : totalStakeholders >= 1
          ? "partial"
          : "gap";
    dimensions.push(
      applyOperatorOverride("authority", {
        status,
        evidence: ev,
        gap:
          totalStakeholders === 0
            ? "No named economic buyer or buying-committee contacts mapped."
            : totalStakeholders === 1
              ? "Single-threaded deal: only one contact recorded; no economic approver verified."
              : "Contacts mapped, but economic decision authority is not clearly verified.",
        recoveryAction: `Multi-thread into economic approver and technical sponsor at ${company} before commercial sign-off.`,
      }),
    );
  }

  // 3. Purchasing Process
  {
    const ev: EvidenceRef[] = [];
    const procSteps = planSteps.filter((s) =>
      PROCUREMENT_RE.test(`${s.stage} ${s.title}`),
    );
    if (procSteps.length > 0) {
      ev.push({
        source: "Mutual Action Plan",
        detail: `${procSteps.length} procurement/legal milestone(s) tracked (${procSteps.filter((s) => s.done).length} done).`,
      });
    }
    if (proposals.length > 0) {
      ev.push({
        source: `Proposals (${proposals.length})`,
        detail: proposals
          .slice(0, 2)
          .map((p) => `${p.title} [${p.status}]`)
          .join(", "),
      });
    }
    if (approvals.length > 0) {
      ev.push({
        source: `Approvals (${approvals.length})`,
        detail: `${approvals.filter((a) => a.status === "approved").length} approved, ${approvals.filter((a) => a.status === "pending").length} pending.`,
      });
    }
    if (PROCUREMENT_RE.test(combinedTextCorpus)) {
      ev.push({
        source: "Deal notes / activities",
        detail: "Procurement, legal, or vendor onboarding steps referenced in history.",
      });
    }
    const rejectedApproval =
      proposals.some((p) => p.status === "rejected") ||
      approvals.some((a) => a.status === "rejected");
    const status: DimensionStatus = rejectedApproval
      ? "gap"
      : procSteps.some((s) => s.done) || proposals.some((p) => p.status === "approved")
        ? "verified"
        : ev.length > 0
          ? "partial"
          : "unknown";
    dimensions.push(
      applyOperatorOverride("purchasing_process", {
        status,
        evidence: ev,
        gap: rejectedApproval
          ? "Proposal or approval was rejected and purchasing path needs realignment."
          : "Procurement, legal review, and PO sign-off sequence is not mapped.",
        recoveryAction:
          "Document legal, security, and vendor registration steps with dates in the Mutual Action Plan.",
      }),
    );
  }

  // 4. Budget
  {
    const ev: EvidenceRef[] = [];
    const dealValue = num(dealData.value, 0);
    if (dealValue > 0) {
      ev.push({
        source: "Deal record",
        detail: `Recorded deal value: INR ${dealValue.toLocaleString("en-IN")}`,
      });
    }
    const quotedProposal = proposals.find((p) => num(p.data.totalAmount, 0) > 0);
    if (quotedProposal) {
      ev.push({
        source: `Proposal (${quotedProposal.status})`,
        detail: `Quoted ${str(quotedProposal.data.currency, "INR")} ${num(quotedProposal.data.totalAmount, 0).toLocaleString("en-IN")}`,
      });
    }
    if (visiblePricing.length > 0) {
      ev.push({
        source: "Commercial pricing",
        detail: `${visiblePricing.length} pricing record(s) linked (${visiblePricing[0].status}).`,
      });
    }
    if (BUDGET_RE.test(combinedTextCorpus)) {
      ev.push({
        source: "Activities / transcripts",
        detail: "Commercial budget or pricing discussed in recorded interactions.",
      });
    }
    const status: DimensionStatus =
      dealValue > 0 && (Boolean(quotedProposal) || visiblePricing.some((p) => p.status === "approved" || p.status === "accepted"))
        ? "verified"
        : dealValue > 0 || ev.length > 0
          ? "partial"
          : "unknown";
    dimensions.push(
      applyOperatorOverride("budget", {
        status,
        evidence: ev,
        gap:
          dealValue <= 0
            ? "Deal value is zero/unset and buyer budget envelope is unconfirmed."
            : "Commercial value is estimated, but buyer budget approval is not yet verified.",
        recoveryAction:
          "Confirm budget owner, commercial range, and ROI justification before advancing to final proposal.",
      }),
    );
  }

  // 5. Timeline
  {
    const ev: EvidenceRef[] = [];
    const dealOverdue = !isClosed ? overdueDays(deal.due, today) : 0;
    const overdueSteps = planSteps.filter((s) => !s.done && overdueDays(s.due, today) > 0);
    if (deal.due) {
      ev.push({
        source: "Deal record",
        detail: `Target close date: ${deal.due}${dealOverdue > 0 ? ` (${dealOverdue}d overdue)` : ""}`,
      });
    }
    if (planSteps.length > 0) {
      const dated = planSteps.filter((s) => Boolean(s.due)).length;
      ev.push({
        source: "Mutual Action Plan",
        detail: `${dated}/${planSteps.length} milestones dated; ${overdueSteps.length} overdue.`,
      });
    }
    const status: DimensionStatus =
      dealOverdue > 0 || overdueSteps.length >= 2
        ? "gap"
        : deal.due && planSteps.some((s) => Boolean(s.due)) && overdueSteps.length === 0
          ? "verified"
          : deal.due || planSteps.length > 0
            ? "partial"
            : "unknown";
    dimensions.push(
      applyOperatorOverride("timeline", {
        status,
        evidence: ev,
        gap:
          dealOverdue > 0
            ? `Target close date (${deal.due}) has slipped by ${dealOverdue} day(s).`
            : !deal.due
              ? "No target close date set on the deal."
              : "Milestones lack firm target dates or have overdue deliverables.",
        recoveryAction:
          "Re-anchor target close date against a buyer compelling event and reset overdue milestone dates.",
      }),
    );
  }

  // 6. Competitor
  const compData = rec(healthData.competitor);
  const competitorName = str(compData.name).trim();
  const competitorThreat = normalizeThreat(compData.threat);
  const competitorAdvantage = str(compData.advantage).trim();
  {
    const ev: EvidenceRef[] = [];
    if (competitorName) {
      ev.push({
        source: "Operator assessment",
        detail: `Named competitor: ${competitorName} (threat: ${competitorThreat})${competitorAdvantage ? ` — Differentiation: ${competitorAdvantage}` : ""}`,
      });
    }
    if (COMPETITOR_RE.test(combinedTextCorpus)) {
      ev.push({
        source: "Activities / transcripts",
        detail: "Competing vendor, incumbent, or status-quo alternative mentioned in deal history.",
      });
    }
    const status: DimensionStatus =
      competitorThreat === "high" && !competitorAdvantage
        ? "gap"
        : competitorName && (competitorThreat === "none" || competitorThreat === "low" || Boolean(competitorAdvantage))
          ? "verified"
          : ev.length > 0
            ? "partial"
            : "unknown";
    dimensions.push(
      applyOperatorOverride("competitor", {
        status,
        evidence: ev,
        gap:
          status === "unknown"
            ? "Competitive alternatives / status quo not yet captured (abstaining until verified)."
            : "Competitor threat identified without documented differentiation counter-play.",
        recoveryAction:
          "Identify incumbent or competing shortlisted vendors and attach targeted proof/differentiation.",
      }),
    );
  }

  // 7. Proof Gaps
  {
    const ev: EvidenceRef[] = [];
    if (publishedCaseStudies.length > 0) {
      ev.push({
        source: `Consented Case Studies (${publishedCaseStudies.length})`,
        detail: publishedCaseStudies
          .slice(0, 2)
          .map((c) => c.title)
          .join(", "),
      });
    }
    if (approvedKnowledge.length > 0) {
      ev.push({
        source: `Approved Knowledge (${approvedKnowledge.length})`,
        detail: approvedKnowledge
          .slice(0, 2)
          .map((k) => k.title)
          .join(", "),
      });
    }
    if (ctx.campaign.proof.trim()) {
      ev.push({
        source: "Client campaign proof",
        detail: ctx.campaign.proof.trim().slice(0, 160),
      });
    }
    const hasProofRoom = rooms.some((r) => r.status === "published");
    if (hasProofRoom) {
      ev.push({
        source: "Buyer Room",
        detail: "Published Buyer Room active for controlled proof sharing.",
      });
    }
    const status: DimensionStatus =
      publishedCaseStudies.length > 0 && (approvedKnowledge.length > 0 || hasProofRoom)
        ? "verified"
        : ev.length > 0
          ? "partial"
          : "gap";
    dimensions.push(
      applyOperatorOverride("proof_gaps", {
        status,
        evidence: ev,
        gap:
          publishedCaseStudies.length === 0
            ? "No consented published case study available to share for buyer risk reduction."
            : "Proof exists but has not yet been packaged into a Buyer Room for this deal.",
        recoveryAction:
          "Publish a consented case study in Proof or share relevant approved proof via Buyer Rooms.",
      }),
    );
  }

  // 8. Technical Fit
  {
    const ev: EvidenceRef[] = [];
    const techDocs = approvedKnowledge.filter(
      (k) =>
        str(k.data.category) === "technical_doc" ||
        str(k.data.category) === "product_spec" ||
        str(k.data.category) === "compliance",
    );
    if (techDocs.length > 0) {
      ev.push({
        source: `Technical / Spec Docs (${techDocs.length})`,
        detail: techDocs
          .slice(0, 2)
          .map((k) => k.title)
          .join(", "),
      });
    }
    if (ctx.campaign.offer.trim()) {
      ev.push({
        source: "Client offer",
        detail: ctx.campaign.offer.trim().slice(0, 140),
      });
    }
    if (target?.angle) {
      ev.push({
        source: `Target fit angle (${company})`,
        detail: target.angle.slice(0, 140),
      });
    }
    const heldMeetings = meetings.filter((m) => m.status === "held");
    if (heldMeetings.length > 0 && (deal.status === "rfq" || deal.status === "proposal")) {
      ev.push({
        source: `Meetings (${heldMeetings.length} held)`,
        detail: `Deal progressed to ${deal.status} after technical/discovery review.`,
      });
    }
    const status: DimensionStatus =
      techDocs.length > 0 && (heldMeetings.length > 0 || target?.projectConfirmed)
        ? "verified"
        : ev.length > 0
          ? "partial"
          : "unknown";
    dimensions.push(
      applyOperatorOverride("technical_fit", {
        status,
        evidence: ev,
        gap:
          techDocs.length === 0
            ? "No approved technical specification or compliance documentation linked."
            : "Technical fit has not been validated in a held technical review.",
        recoveryAction:
          "Schedule a technical validation checkpoint and confirm delivery scope against client exclusions.",
      }),
    );
  }

  // 9. Buyer Commitment
  {
    const ev: EvidenceRef[] = [];
    const buyerSteps = planSteps.filter(
      (s) => s.owner === "buyer" || s.owner === "joint",
    );
    const buyerDoneSteps = buyerSteps.filter((s) => s.done);
    const buyerUpdatedSteps = planSteps.filter((s) => Boolean(s.updatedByBuyerAt));
    const heldMeetings = meetings.filter((m) => m.status === "held");
    const positiveReplies = messages.filter(
      (m) =>
        m.status === "received" &&
        ["positive", "meeting", "question"].includes(str(m.data.intent)),
    );
    if (buyerSteps.length > 0) {
      ev.push({
        source: "Mutual Action Plan",
        detail: `Buyer/joint milestones: ${buyerDoneSteps.length}/${buyerSteps.length} completed${buyerUpdatedSteps.length > 0 ? ` (${buyerUpdatedSteps.length} updated directly in Room)` : ""}.`,
      });
    }
    if (heldMeetings.length > 0) {
      ev.push({
        source: "Meetings",
        detail: `${heldMeetings.length} meeting(s) held with ${company}.`,
      });
    }
    if (positiveReplies.length > 0) {
      ev.push({
        source: "Inbound engagement",
        detail: `${positiveReplies.length} positive/active buyer reply(s) recorded.`,
      });
    }
    const activeRooms = rooms.filter((r) => r.status === "published");
    if (activeRooms.some((r) => r.lastBuyerProgressAt || r.buyerQuestionsCount > 0)) {
      ev.push({
        source: "Buyer Room",
        detail: "Active buyer engagement recorded in shared Buyer Room.",
      });
    }
    const buyerOverdueCount = buyerSteps.filter(
      (s) => !s.done && overdueDays(s.due, today) > 0,
    ).length;
    const status: DimensionStatus =
      buyerOverdueCount > 0 && buyerDoneSteps.length === 0
        ? "gap"
        : (buyerDoneSteps.length > 0 && heldMeetings.length > 0) ||
            buyerUpdatedSteps.length > 0
          ? "verified"
          : ev.length > 0
            ? "partial"
            : "gap";
    dimensions.push(
      applyOperatorOverride("buyer_commitment", {
        status,
        evidence: ev,
        gap:
          buyerOverdueCount > 0
            ? `${buyerOverdueCount} buyer/joint milestone(s) overdue with no completion recorded.`
            : buyerSteps.length === 0
              ? "No shared buyer-owned milestones agreed yet."
              : "Limited reciprocal buyer action recorded so far.",
        recoveryAction:
          "Agree on one concrete buyer-owned milestone with a date and share the Mutual Action Plan in Buyer Rooms.",
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Warning Signals: Activity, Objection, Postponement
  // ---------------------------------------------------------------------------
  const signals: WarningSignal[] = [];

  // Manual operator-logged warnings from deal_health
  const manualWarnings = parseManualWarnings(healthData.manualWarnings);
  signals.push(...manualWarnings);

  // Activity signals
  const activityDates = [
    ...activities.map((a) => str(a.data.occurredAt) || a.updatedAt),
    ...meetings.filter((m) => m.status !== "cancelled").map((m) => m.updatedAt),
    ...messages.map((m) => m.updatedAt),
    ...transcripts.map((t) => t.updatedAt),
    ...relationshipEvents.map((r) => r.updatedAt),
    planItem ? str(planData.lastBuyerProgressAt) : "",
    deal.updatedAt,
  ].filter(Boolean);
  activityDates.sort((a, b) => b.localeCompare(a));
  const lastActivityAt = activityDates[0] || deal.updatedAt;
  const silentDays = daysBetweenIso(lastActivityAt.slice(0, 10), today);

  if (!isClosed && silentDays >= 7) {
    signals.push({
      id: `auto-silent-${deal.id}`,
      category: "activity",
      severity: silentDays >= 14 ? "high" : "medium",
      title: `No recorded activity for ${silentDays} days`,
      detail: `Last recorded touchpoint was ${lastActivityAt.slice(0, 10)}. Active deals without weekly cadence risk silent loss.`,
      source: "Activity history",
      observedAt: lastActivityAt,
    });
  }

  if (!isClosed && !str(dealData.nextStep).trim()) {
    signals.push({
      id: `auto-nextstep-${deal.id}`,
      category: "activity",
      severity: "medium",
      title: "Missing concrete deal next step",
      detail: "The deal record has no next step defined. Set an explicit recovery next step with owner and date.",
      source: "Deal record",
      observedAt: deal.updatedAt,
    });
  }

  const stageHistory = Array.isArray(dealData.stageHistory)
    ? dealData.stageHistory
    : [];
  const lastStageEntry = rec(stageHistory[stageHistory.length - 1]);
  const stageSince = str(lastStageEntry.at) || deal.createdAt;
  const stageDwellDays = daysBetweenIso(stageSince.slice(0, 10), today);
  if (!isClosed && stageDwellDays >= 21) {
    signals.push({
      id: `auto-dwell-${deal.id}`,
      category: "activity",
      severity: stageDwellDays >= 35 ? "high" : "medium",
      title: `Stagnant in "${deal.status}" stage for ${stageDwellDays} days`,
      detail: `Deal entered ${deal.status} on ${stageSince.slice(0, 10)} with no stage progression.`,
      source: "Deal stage history",
      observedAt: stageSince,
    });
  }

  const unansweredRoomQs = rooms.reduce(
    (sum, r) => sum + r.unansweredBuyerQuestions,
    0,
  );
  if (unansweredRoomQs > 0) {
    signals.push({
      id: `auto-roomq-${deal.id}`,
      category: "activity",
      severity: "high",
      title: `${unansweredRoomQs} unanswered buyer question(s) in Buyer Room`,
      detail: "Respond promptly in Buyer Rooms to protect momentum and buyer trust.",
      source: "Buyer Room",
      observedAt: today,
    });
  }

  // Objection signals
  for (const msg of messages) {
    if (msg.status !== "received") continue;
    const intent = str(msg.data.intent);
    if (intent === "objection" || intent === "unsubscribe") {
      signals.push({
        id: `auto-msg-obj-${msg.id}`,
        category: "objection",
        severity: "high",
        title:
          intent === "unsubscribe"
            ? "Prospect opt-out / unsubscribe received"
            : `Inbound buyer objection: ${str(msg.data.subject, msg.title).slice(0, 80)}`,
        detail:
          strList(msg.data.intentReasons).join("; ") ||
          str(msg.data.body).slice(0, 180) ||
          "Inbound message classified as objection.",
        source: "Engage inbox",
        observedAt: msg.updatedAt,
      });
    } else if (intent === "not_now" || intent === "ooo") {
      signals.push({
        id: `auto-msg-post-${msg.id}`,
        category: "postponement",
        severity: intent === "not_now" ? "high" : "low",
        title:
          intent === "not_now"
            ? "Buyer signalled deferral (not now)"
            : "Buyer out-of-office / delayed availability",
        detail: str(msg.data.body).slice(0, 180) || "Inbound timing deferral detected.",
        source: "Engage inbox",
        observedAt: msg.updatedAt,
      });
    }
  }

  for (const tr of transcripts) {
    const objs = strList(tr.data.objectionsAndRisks);
    if (objs.length > 0) {
      signals.push({
        id: `auto-tr-obj-${tr.id}`,
        category: "objection",
        severity: objs.length >= 2 ? "high" : "medium",
        title: `Transcript flagged ${objs.length} objection/risk item(s)`,
        detail: objs.slice(0, 2).join(" | ").slice(0, 220),
        source: `Transcript: ${tr.title}`,
        observedAt: tr.updatedAt,
      });
    }
  }

  for (const prop of proposals) {
    if (prop.status === "rejected") {
      signals.push({
        id: `auto-prop-rej-${prop.id}`,
        category: "objection",
        severity: "high",
        title: `Proposal rejected: ${prop.title}`,
        detail: str(prop.data.rejectionReason, "Revision requested before sign-off."),
        source: "Proposal approval",
        observedAt: prop.updatedAt,
      });
    }
  }

  for (const act of activities.slice(0, 8)) {
    const text = `${act.title} ${str(act.data.summary)} ${str(act.data.outcome)}`;
    if (OBJECTION_RE.test(text)) {
      signals.push({
        id: `auto-act-obj-${act.id}`,
        category: "objection",
        severity: "medium",
        title: `Objection noted in activity: ${act.title.slice(0, 80)}`,
        detail: str(act.data.summary).slice(0, 180),
        source: `Activity (${str(act.data.type, "note")})`,
        observedAt: str(act.data.occurredAt) || act.updatedAt,
      });
    }
    if (POSTPONEMENT_RE.test(text)) {
      signals.push({
        id: `auto-act-post-${act.id}`,
        category: "postponement",
        severity: "medium",
        title: `Postponement cue in activity: ${act.title.slice(0, 80)}`,
        detail: str(act.data.summary).slice(0, 180),
        source: `Activity (${str(act.data.type, "note")})`,
        observedAt: str(act.data.occurredAt) || act.updatedAt,
      });
    }
  }

  // Postponement signals: cancelled meetings, slipped close dates, overdue close date
  const cancelledMeetings = meetings.filter((m) => m.status === "cancelled");
  if (cancelledMeetings.length > 0) {
    signals.push({
      id: `auto-mtg-cancel-${deal.id}`,
      category: "postponement",
      severity: cancelledMeetings.length >= 2 ? "high" : "medium",
      title: `${cancelledMeetings.length} cancelled meeting(s) on this deal`,
      detail: `Latest cancelled: ${cancelledMeetings[0].title}. Re-confirm buyer priority before rebooking.`,
      source: "Meetings",
      observedAt: cancelledMeetings[0].updatedAt,
    });
  }

  const dealDueOverdueDays = !isClosed ? overdueDays(deal.due, today) : 0;
  if (dealDueOverdueDays > 0) {
    signals.push({
      id: `auto-due-slip-${deal.id}`,
      category: "postponement",
      severity: dealDueOverdueDays >= 7 ? "high" : "medium",
      title: `Close date overdue by ${dealDueOverdueDays} day(s)`,
      detail: `Target close date ${deal.due} has passed. Re-validate compelling event and update deal timeline.`,
      source: "Deal record",
      observedAt: deal.due,
    });
  }

  const dueHistory = Array.isArray(healthData.dueHistory)
    ? healthData.dueHistory
    : [];
  if (dueHistory.length >= 2) {
    signals.push({
      id: `auto-due-multi-${deal.id}`,
      category: "postponement",
      severity: "high",
      title: `Close date pushed ${dueHistory.length} time(s)`,
      detail: "Repeated timeline slips signal weak urgency or an unaddressed internal blocker.",
      source: "Deal timeline history",
      observedAt: today,
    });
  }

  // Open high-severity blockers also count as objection/risk signals
  for (const blk of rawBlockers) {
    if (blk.status === "open" && blk.severity === "high") {
      signals.push({
        id: `auto-blk-${blk.id}`,
        category: "objection",
        severity: "high",
        title: `Open blocker (${blk.party}): ${blk.title}`,
        detail: `Named owner: ${blk.namedOwner}${blk.due ? ` · Due ${blk.due}` : ""}`,
        source: "Named blocker",
        observedAt: blk.updatedAt || blk.createdAt,
      });
    }
  }

  // Deduplicate signals by id and sort by severity
  const severityRank: Record<Severity, number> = { high: 3, medium: 2, low: 1 };
  signals.sort((a, b) => severityRank[b.severity] - severityRank[a.severity]);

  const signalCounts = {
    activity: signals.filter((s) => s.category === "activity").length,
    objection: signals.filter((s) => s.category === "objection").length,
    postponement: signals.filter((s) => s.category === "postponement").length,
    total: signals.length,
  };

  // ---------------------------------------------------------------------------
  // SLA Overdue Tracking across Marvoz, Client, Buyer
  // ---------------------------------------------------------------------------
  const slaItems: SlaOverdueItem[] = [];

  const enrichedSteps = planSteps.map((s) => {
    const days = !s.done ? overdueDays(s.due, today) : 0;
    if (days > 0) {
      slaItems.push({
        kind: "step",
        id: s.id,
        title: s.title,
        party: s.owner,
        due: s.due,
        daysOverdue: days,
        severity: days >= 4 ? "breach" : "warning",
      });
    }
    const linked = s.taskId ? taskById.get(s.taskId) : undefined;
    return {
      ...s,
      overdue: days > 0,
      daysOverdue: days,
      linkedTaskStatus: linked ? linked.status : "",
      linkedTaskOwner: linked ? str(linked.data.owner) : "",
      linkedTaskOutcome: linked ? str(linked.data.outcome) : "",
    };
  });

  const enrichedBlockers = rawBlockers.map((b) => {
    const days = b.status === "open" ? overdueDays(b.due, today) : 0;
    if (days > 0) {
      slaItems.push({
        kind: "blocker",
        id: b.id,
        title: b.title,
        party: b.party,
        due: b.due,
        daysOverdue: days,
        severity: days >= 4 ? "breach" : "warning",
      });
    }
    return { ...b, overdue: days > 0, daysOverdue: days };
  });

  const enrichedTasks = linkedTaskItems.map((t) => {
    const td = rec(t.data);
    const owner: "staff" | "client" = td.owner === "client" ? "client" : "staff";
    const days = t.status !== "done" ? overdueDays(t.due, today) : 0;
    if (days > 0) {
      slaItems.push({
        kind: "task",
        id: t.id,
        title: t.title,
        party: owner === "client" ? "client" : "marvoz",
        due: t.due,
        daysOverdue: days,
        severity: days >= 4 ? "breach" : "warning",
      });
    }
    return {
      id: t.id,
      title: t.title,
      status: t.status || "open",
      owner,
      due: t.due,
      overdue: days > 0,
      daysOverdue: days,
      note: str(td.note),
      outcome: str(td.outcome),
      dealId: str(td.dealId),
      stepId: str(td.stepId),
      blockerId: str(td.blockerId),
      updatedAt: t.updatedAt,
    };
  });

  if (dealDueOverdueDays > 0) {
    slaItems.push({
      kind: "deal",
      id: deal.id,
      title: `Deal close target (${deal.title})`,
      party: "joint",
      due: deal.due,
      daysOverdue: dealDueOverdueDays,
      severity: dealDueOverdueDays >= 4 ? "breach" : "warning",
    });
  }

  slaItems.sort((a, b) => b.daysOverdue - a.daysOverdue);

  const marvozOverdue = slaItems.filter((i) => i.party === "marvoz").length;
  const clientOverdue = slaItems.filter((i) => i.party === "client").length;
  const buyerOverdue = slaItems.filter(
    (i) => i.party === "buyer" || i.party === "joint",
  ).length;
  const criticalBreaches = slaItems.filter((i) => i.severity === "breach").length;

  // ---------------------------------------------------------------------------
  // Composite Evidence-Based Health Score (Transparent Estimate)
  // ---------------------------------------------------------------------------
  const evidencedDims = dimensions.filter((d) => d.status !== "unknown");
  const coveragePct = Math.round((evidencedDims.length / dimensions.length) * 100);
  const dimScoreAvg =
    dimensions.reduce((sum, d) => {
      const val =
        d.status === "verified"
          ? 100
          : d.status === "partial"
            ? 62
            : d.status === "unknown"
              ? 42
              : 18;
      return sum + val;
    }, 0) / dimensions.length;

  const highSignals = signals.filter((s) => s.severity === "high").length;
  const medSignals = signals.filter((s) => s.severity === "medium").length;
  const signalPenalty = Math.min(45, highSignals * 11 + medSignals * 5);
  const slaPenalty = Math.min(20, criticalBreaches * 5 + Math.max(0, slaItems.length - criticalBreaches) * 2);

  const rawScore = isClosed
    ? deal.status === "won"
      ? 100
      : 0
    : Math.max(0, Math.min(100, Math.round(dimScoreAvg - signalPenalty - slaPenalty)));

  const band: HealthBand = isClosed
    ? "closed"
    : rawScore < 45 || highSignals >= 3 || criticalBreaches >= 3
      ? "critical"
      : rawScore < 65 || highSignals >= 1 || slaItems.length >= 2
        ? "at_risk"
        : rawScore < 80 || medSignals >= 2
          ? "watch"
          : "healthy";

  // ---------------------------------------------------------------------------
  // Reasoned Recovery Synthesis
  // ---------------------------------------------------------------------------
  const gapDims = dimensions.filter(
    (d) => d.status === "gap" || d.status === "unknown",
  );
  const topRisks: string[] = [
    ...signals.slice(0, 3).map((s) => `[${s.category}] ${s.title}`),
    ...gapDims
      .slice(0, 3)
      .map((d) => `${d.label}: ${d.gap || "No verified evidence yet."}`),
  ].slice(0, 5);

  const recommendedNextSteps: string[] = [];
  if (unansweredRoomQs > 0) {
    recommendedNextSteps.push(
      `Answer ${unansweredRoomQs} open buyer question(s) in Buyer Rooms today.`,
    );
  }
  if (slaItems.length > 0) {
    const first = slaItems[0];
    recommendedNextSteps.push(
      `Clear overdue SLA (${first.daysOverdue}d late, ${first.party}): ${first.title}.`,
    );
  }
  for (const d of gapDims.slice(0, 3)) {
    recommendedNextSteps.push(`${d.label}: ${d.recoveryAction}`);
  }
  if (!planItem && !isClosed) {
    recommendedNextSteps.push(
      "Generate an adaptive Mutual Action Plan from approved Business DNA stages and share milestones in Buyer Rooms.",
    );
  }
  if (recommendedNextSteps.length === 0) {
    recommendedNextSteps.push(
      `Maintain milestone cadence with ${company} and confirm final sign-off checklist.`,
    );
  }

  const headline = isClosed
    ? deal.status === "won"
      ? `Closed Won — capture final outcomes and transition to delivery.`
      : `Closed Lost — review risk gaps and loss learnings.`
    : band === "critical"
      ? `Critical recovery needed (${rawScore}/100 est., ${highSignals} high warning(s), ${slaItems.length} overdue SLA).`
      : band === "at_risk"
        ? `At risk (${rawScore}/100 est.) — address ${gapDims.length} qualification gap(s) and warning signals.`
        : band === "watch"
          ? `Watch closely (${rawScore}/100 est.) — tighten timeline and verify remaining ${gapDims.length} dimension(s).`
          : `Healthy trajectory (${rawScore}/100 est., ${coveragePct}% evidence coverage) — keep buyer milestones moving.`;

  // Outcomes rollup
  const buyerUpdates = enrichedSteps
    .filter((s) => Boolean(s.updatedByBuyerAt || s.buyerNote))
    .map((s) => ({
      stepId: s.id,
      title: s.title,
      done: s.done,
      updatedByBuyerAt: s.updatedByBuyerAt,
      buyerNote: s.buyerNote,
    }));

  const taskOutcomes = enrichedTasks
    .filter((t) => Boolean(t.outcome.trim()) || t.status === "done")
    .map((t) => ({
      taskId: t.id,
      title: t.title,
      owner: t.owner,
      status: t.status,
      outcome: t.outcome,
      updatedAt: t.updatedAt,
    }));

  const resolvedBlockers = enrichedBlockers
    .filter((b) => b.status === "resolved")
    .map((b) => ({
      id: b.id,
      title: b.title,
      party: b.party,
      namedOwner: b.namedOwner,
      resolution: b.resolution,
      updatedAt: b.resolvedAt || b.updatedAt,
    }));

  const buyerStepsAll = enrichedSteps.filter(
    (s) => s.owner === "buyer" || s.owner === "joint",
  );

  return {
    dealId: deal.id,
    title: deal.title,
    targetId: deal.targetId,
    company,
    stage: deal.status || "qualified",
    isClosed,
    value: num(dealData.value, 0),
    attribution: str(dealData.attribution, "sourced"),
    owner: str(dealData.owner),
    due: deal.due,
    nextStep: str(dealData.nextStep),
    nextStepUpdatedAt: str(dealData.nextStepUpdatedAt),
    updatedAt: deal.updatedAt,
    healthItemId: healthItem?.id || "",
    healthScore: rawScore,
    scoreIsEstimate: true,
    band,
    coveragePct,
    dimensions,
    competitor: {
      name: competitorName,
      threat: competitorThreat,
      advantage: competitorAdvantage,
    },
    recoveryNotes: str(healthData.recoveryNotes),
    signals,
    signalCounts,
    recoverySummary: {
      headline,
      topRisks,
      recommendedNextSteps: recommendedNextSteps.slice(0, 5),
      aiBrief: str(healthData.aiBrief),
      aiModel: str(healthData.aiModel),
      aiGeneratedAt: str(healthData.aiGeneratedAt),
    },
    mutualPlan: planItem
      ? {
          id: planItem.id,
          title: planItem.title,
          status: normalizePlanStatus(planItem.status),
          due: planItem.due,
          summary: str(planData.summary),
          dnaItemId: str(planData.dnaItemId),
          stagesSource:
            planData.stagesSource === "approved_dna" ? "approved_dna" : "default",
          lastBuyerProgressAt: str(planData.lastBuyerProgressAt),
          updatedAt: planItem.updatedAt,
          completedSteps: enrichedSteps.filter((s) => s.done).length,
          totalSteps: enrichedSteps.length,
          sharedSteps: enrichedSteps.filter((s) => s.shared).length,
          buyerCompletedSteps: buyerStepsAll.filter((s) => s.done).length,
          buyerTotalSteps: buyerStepsAll.length,
          steps: enrichedSteps,
        }
      : null,
    rooms,
    blockers: enrichedBlockers,
    linkedTasks: enrichedTasks,
    sla: {
      totalOverdue: slaItems.length,
      marvozOverdue,
      clientOverdue,
      buyerOverdue,
      criticalBreaches,
      dealDueOverdueDays,
      items: slaItems,
    },
    outcomes: {
      dealNextStep: str(dealData.nextStep),
      dealNextStepUpdatedAt: str(dealData.nextStepUpdatedAt),
      completedSteps: enrichedSteps.filter((s) => s.done).length,
      totalSteps: enrichedSteps.length,
      buyerUpdates,
      taskOutcomes,
      resolvedBlockers,
    },
  };
}

function buildSummary(ctx: Context, dealIdFilter?: string): RescueSummaryPayload {
  const clientId = ctx.campaign.id;
  const visible = filterItemsForRole(items(clientId), ctx.role);
  const today = todayIso();
  const approvedDna = getApprovedDna(visible);

  const targetById = new Map<string, Target>();
  for (const t of ctx.campaign.targets) targetById.set(t.id, t);

  const deals = visible.filter((it) => it.kind === "deal");
  const filteredDeals = dealIdFilter
    ? deals.filter((d) => d.id === dealIdFilter)
    : deals;

  if (dealIdFilter && filteredDeals.length === 0) {
    throw new Problem("Deal not found for this client.", 404);
  }

  const reports = filteredDeals.map((deal) =>
    evaluateDeal({
      ctx,
      deal,
      target: targetById.get(deal.targetId),
      visibleItems: visible,
      today,
    }),
  );

  // Sort active high-risk deals first, closed deals last
  const bandRank: Record<HealthBand, number> = {
    critical: 0,
    at_risk: 1,
    watch: 2,
    healthy: 3,
    closed: 4,
  };
  reports.sort((a, b) => {
    const diff = bandRank[a.band] - bandRank[b.band];
    if (diff !== 0) return diff;
    return a.healthScore - b.healthScore;
  });

  const activeReports = reports.filter((r) => !r.isClosed);

  return {
    serviceMode: ctx.service.mode,
    approvedDna,
    portfolio: {
      totalDeals: reports.length,
      activeDeals: activeReports.length,
      criticalCount: activeReports.filter((r) => r.band === "critical").length,
      atRiskCount: activeReports.filter((r) => r.band === "at_risk").length,
      watchCount: activeReports.filter((r) => r.band === "watch").length,
      healthyCount: activeReports.filter((r) => r.band === "healthy").length,
      plansCount: reports.filter((r) => r.mutualPlan !== null).length,
      sharedInRoomsCount: reports.filter((r) =>
        r.rooms.some((rm) => rm.status === "published"),
      ).length,
      overdueSlaTotal: activeReports.reduce((s, r) => s + r.sla.totalOverdue, 0),
      marvozOverdue: activeReports.reduce((s, r) => s + r.sla.marvozOverdue, 0),
      clientOverdue: activeReports.reduce((s, r) => s + r.sla.clientOverdue, 0),
      buyerOverdue: activeReports.reduce((s, r) => s + r.sla.buyerOverdue, 0),
      openBlockersCount: reports.reduce(
        (s, r) => s + r.blockers.filter((b) => b.status === "open").length,
        0,
      ),
      openTasksCount: reports.reduce(
        (s, r) => s + r.linkedTasks.filter((t) => t.status !== "done").length,
        0,
      ),
      outcomesRecordedCount: reports.reduce(
        (s, r) =>
          s +
          r.outcomes.taskOutcomes.length +
          r.outcomes.buyerUpdates.length +
          r.outcomes.resolvedBlockers.length,
        0,
      ),
    },
    deals: reports,
  };
}

// =============================================================================
// Internal Helper Queries & Upserts
// =============================================================================

function requireClientDeal(clientId: string, dealId: string): Item {
  const deal = items(clientId, "deal").find((d) => d.id === dealId);
  if (!deal) {
    throw new Problem("Deal not found for this client.", 404);
  }
  return deal;
}

function requireClientPlan(clientId: string, planId: string): Item {
  const plan = items(clientId, "mutual_plan").find((p) => p.id === planId);
  if (!plan) {
    throw new Problem("Mutual action plan not found for this client.", 404);
  }
  return plan;
}

function getOrCreateHealthRecord(
  clientId: string,
  deal: Item,
): { existing?: Item; baseData: Record<string, unknown> } {
  const existing = items(clientId, "deal_health").find(
    (h) => str(h.data.dealId) === deal.id,
  );
  return {
    existing,
    baseData: existing ? { ...rec(existing.data) } : { dealId: deal.id },
  };
}

function stageDefaultOwner(stageLabel: string, index: number, total: number, assisted: boolean): PlanOwner {
  const lower = stageLabel.toLowerCase();
  if (/(procure|legal|contract|sign|approval|po|buyer|commit)/.test(lower)) {
    return "buyer";
  }
  if (/(kickoff|workshop|joint|review|align|mutual)/.test(lower)) {
    return "joint";
  }
  if (assisted && /(demo|technical|scope|delivery|solution|spec)/.test(lower)) {
    return "client";
  }
  if (index === total - 1) return "joint";
  return index % 2 === 1 ? "joint" : "marvoz";
}

function buildAdaptiveSteps(params: {
  stages: string[];
  report: DealRescueReport;
  targetCloseDate: string;
  assisted: boolean;
  includeGapSteps: boolean;
}): MutualPlanStep[] {
  const { stages, report, targetCloseDate, assisted, includeGapSteps } = params;
  const today = todayIso();
  const horizonDays =
    targetCloseDate && daysBetweenIso(today, targetCloseDate) >= 5
      ? Math.min(180, daysBetweenIso(today, targetCloseDate))
      : 28;

  const steps: MutualPlanStep[] = [];
  const total = stages.length;

  for (let i = 0; i < total; i++) {
    const stageName = stages[i];
    const offset = Math.max(
      2,
      Math.round(((i + 1) / Math.max(1, total)) * horizonDays),
    );
    const owner = stageDefaultOwner(stageName, i, total, assisted);
    const ownerLabel =
      owner === "buyer"
        ? report.company
        : owner === "client"
          ? "Client team"
          : owner === "joint"
            ? `Marvoz + ${report.company}`
            : "Marvoz GTM";

    steps.push({
      id: `step-${randomUUID().slice(0, 8)}`,
      title: `${stageName} — confirm milestone for ${report.company}`,
      stage: stageName,
      owner,
      ownerLabel,
      due: addDaysIso(offset, today),
      done: false,
      status: "pending",
      shared: true,
      blocker: "",
      taskId: "",
      completedAt: "",
      updatedByBuyerAt: "",
      buyerNote: "",
    });
  }

  if (includeGapSteps) {
    const gapChecks: Array<{
      key: HealthDimensionKey;
      title: string;
      stage: string;
      owner: PlanOwner;
      shared: boolean;
      days: number;
    }> = [
      {
        key: "authority",
        title: `Confirm economic buyer & approval committee at ${report.company}`,
        stage: stages[0] || "Alignment",
        owner: "joint",
        shared: true,
        days: 4,
      },
      {
        key: "proof_gaps",
        title: `Share verified case study / proof pack tailored for ${report.company}`,
        stage: stages[Math.min(1, stages.length - 1)] || "Validation",
        owner: "marvoz",
        shared: true,
        days: 5,
      },
      {
        key: "purchasing_process",
        title: `Confirm procurement, legal review, and PO sign-off dates`,
        stage: stages[Math.max(0, stages.length - 2)] || "Procurement",
        owner: "buyer",
        shared: true,
        days: Math.max(7, Math.round(horizonDays * 0.7)),
      },
      {
        key: "technical_fit",
        title: `Complete technical fit & delivery feasibility sign-off`,
        stage: stages[Math.min(1, stages.length - 1)] || "Technical Fit",
        owner: assisted ? "client" : "marvoz",
        shared: false,
        days: 6,
      },
    ];

    for (const check of gapChecks) {
      const dim = report.dimensions.find((d) => d.key === check.key);
      if (dim && (dim.status === "gap" || dim.status === "unknown")) {
        steps.push({
          id: `step-${randomUUID().slice(0, 8)}`,
          title: check.title,
          stage: check.stage,
          owner: check.owner,
          ownerLabel:
            check.owner === "buyer"
              ? report.company
              : check.owner === "client"
                ? "Client team"
                : check.owner === "joint"
                  ? `Marvoz + ${report.company}`
                  : "Marvoz GTM",
          due: addDaysIso(check.days, today),
          done: false,
          status: "pending",
          shared: check.shared,
          blocker: "",
          taskId: "",
          completedAt: "",
          updatedByBuyerAt: "",
          buyerNote: "",
        });
      }
    }
  }

  return steps;
}

// =============================================================================
// Section Action Dispatcher
// =============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "summary": {
      const input = parseStrict(summarySchema, payload ?? {});
      return buildSummary(ctx, input.dealId);
    }

    case "assess_deal": {
      const input = parseStrict(assessDealSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const now = new Date().toISOString();
      const { existing, baseData } = getOrCreateHealthRecord(clientId, deal);

      const nextDimensions = { ...rec(baseData.dimensions) };
      if (input.dimensions) {
        for (const key of HEALTH_DIMENSION_KEYS) {
          const patch = input.dimensions[key];
          if (patch) {
            nextDimensions[key] = {
              status: patch.status,
              note: patch.note,
              updatedAt: now,
              updatedBy: ctx.actor,
            };
          }
        }
      }

      let nextManualWarnings = parseManualWarnings(baseData.manualWarnings);
      if (input.clearWarningId) {
        nextManualWarnings = nextManualWarnings.filter(
          (w) => w.id !== input.clearWarningId,
        );
      }
      if (input.warningNote) {
        nextManualWarnings.unshift({
          id: `sig-${randomUUID().slice(0, 8)}`,
          category: input.warningNote.category,
          severity: input.warningNote.severity,
          title: input.warningNote.title,
          detail: input.warningNote.detail,
          source: `Operator (${ctx.actor})`,
          observedAt: now,
          manual: true,
        });
        nextManualWarnings = nextManualWarnings.slice(0, 25);
      }

      const nextData: Record<string, unknown> = {
        ...baseData,
        dealId: deal.id,
        dimensions: nextDimensions,
        manualWarnings: nextManualWarnings,
        updatedBy: ctx.actor,
      };
      if (input.competitor) {
        nextData.competitor = input.competitor;
      }
      if (input.recoveryNotes !== undefined) {
        nextData.recoveryNotes = input.recoveryNotes;
      }

      const saved = put(
        clientId,
        {
          kind: "deal_health",
          targetId: deal.targetId,
          title: `Deal Health: ${deal.title}`,
          status: "active",
          due: deal.due,
          data: nextData,
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `rescue.assess_deal:${deal.id}`);
      const fullSummary = buildSummary(ctx);
      return {
        item: saved,
        deal: fullSummary.deals.find((d) => d.dealId === deal.id) ?? null,
        summary: fullSummary,
      };
    }

    case "recovery_synthesize": {
      const input = parseStrict(recoverySynthesizeSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const summary = buildSummary(ctx, deal.id);
      const report = summary.deals[0];

      if (!input.useAi) {
        return {
          dealId: deal.id,
          usedAi: false,
          model: "",
          recoverySummary: report.recoverySummary,
        };
      }

      if (ctx.role !== "admin") {
        throw new Problem(
          "AI recovery synthesis requires admin authorization.",
          403,
        );
      }

      const clientName = campaignDisplayName(ctx.campaign);
      const prompt = [
        `You are a senior B2B deal recovery strategist advising ${clientName} (${ctx.service.mode} GTM).`,
        `Produce a concise, actionable, evidence-grounded deal recovery plan in plain Markdown (max 250 words).`,
        `Rules: cite only the facts below; never invent financials, stakeholders, or promises; clearly flag missing evidence.`,
        `Deal: ${report.title} | Account: ${report.company} | Stage: ${report.stage} | Target close: ${report.due || "unset"}`,
        `Estimated health: ${report.healthScore}/100 (${report.band}, ${report.coveragePct}% evidence coverage)`,
        `Current next step: ${report.nextStep || "none"}`,
        input.focus ? `Operator focus: ${input.focus}` : "",
        `Dimensions:`,
        ...report.dimensions.map(
          (d) =>
            `- ${d.label}: ${d.status}${d.gap ? ` (Gap: ${d.gap})` : ""}${d.operatorNote ? ` [Note: ${d.operatorNote}]` : ""}`,
        ),
        `Warning signals (${report.signalCounts.total}):`,
        ...report.signals
          .slice(0, 8)
          .map((s) => `- [${s.category}/${s.severity}] ${s.title}: ${s.detail}`),
        `Overdue SLA count: ${report.sla.totalOverdue} (Marvoz ${report.sla.marvozOverdue}, Client ${report.sla.clientOverdue}, Buyer ${report.sla.buyerOverdue})`,
        `Open blockers: ${report.blockers.filter((b) => b.status === "open").map((b) => `${b.title} (${b.party}: ${b.namedOwner})`).join("; ") || "none"}`,
      ]
        .filter(Boolean)
        .join("\n");

      const { response, model } = await generate(prompt, {
        config: { temperature: 0.2, maxOutputTokens: 600 },
        timeout: 20_000,
      });
      const aiBrief = (response.text || "").trim();
      if (!aiBrief) {
        throw new Problem("AI model returned an empty recovery brief.", 502);
      }

      const now = new Date().toISOString();
      const { existing, baseData } = getOrCreateHealthRecord(clientId, deal);
      put(
        clientId,
        {
          kind: "deal_health",
          targetId: deal.targetId,
          title: `Deal Health: ${deal.title}`,
          status: "active",
          due: deal.due,
          data: {
            ...baseData,
            dealId: deal.id,
            aiBrief,
            aiModel: model,
            aiGeneratedAt: now,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `rescue.recovery_ai:${deal.id}`);
      const refreshed = buildSummary(ctx);
      const updatedReport = refreshed.deals.find((d) => d.dealId === deal.id);
      return {
        dealId: deal.id,
        usedAi: true,
        model,
        recoverySummary: updatedReport?.recoverySummary ?? report.recoverySummary,
        summary: refreshed,
      };
    }

    case "update_deal_next_step": {
      const input = parseStrict(updateDealNextStepSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const now = new Date().toISOString();
      const existingData = rec(deal.data);
      const nextDue = input.due !== undefined ? input.due : deal.due;

      // Track close-date slips in deal_health for postponement warning detection
      if (
        deal.due &&
        nextDue &&
        daysBetweenIso(deal.due, nextDue) > 0
      ) {
        const { existing: healthExisting, baseData } = getOrCreateHealthRecord(
          clientId,
          deal,
        );
        const prevHistory = Array.isArray(baseData.dueHistory)
          ? baseData.dueHistory
          : [];
        put(
          clientId,
          {
            kind: "deal_health",
            targetId: deal.targetId,
            title: `Deal Health: ${deal.title}`,
            status: "active",
            due: nextDue,
            data: {
              ...baseData,
              dealId: deal.id,
              dueHistory: [
                ...prevHistory,
                { from: deal.due, to: nextDue, at: now, actor: ctx.actor },
              ].slice(-12),
              updatedBy: ctx.actor,
            },
          },
          healthExisting?.id,
        );
      }

      // Update actual deal item via supported item action, preserving all CRM fields
      const updatedDeal = put(
        clientId,
        {
          kind: "deal",
          targetId: deal.targetId,
          title: deal.title,
          status: deal.status,
          due: nextDue,
          data: {
            ...existingData,
            nextStep: input.nextStep,
            nextStepUpdatedAt: now,
            nextStepUpdatedBy: ctx.actor,
            updatedBy: ctx.actor,
          },
        },
        deal.id,
      );

      let activity: Item | null = null;
      if (input.logActivity) {
        activity = put(clientId, {
          kind: "activity",
          targetId: deal.targetId,
          title: `Recovery next step: ${input.nextStep.slice(0, 120)}`,
          status: "logged",
          due: todayIso(),
          data: {
            type: "followup",
            dealId: deal.id,
            summary: `Updated deal next step to: ${input.nextStep}${nextDue ? ` (target date: ${nextDue})` : ""}`,
            outcome: input.outcomeNote,
            actor: ctx.actor,
            occurredAt: now,
            source: "rescue",
          },
        });
      }

      audit(clientId, ctx.actor, `rescue.deal_next_step:${deal.id}`);
      return { deal: updatedDeal, activity, summary: buildSummary(ctx) };
    }

    case "plan_generate": {
      const input = parseStrict(planGenerateSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const visible = filterItemsForRole(items(clientId), ctx.role);
      const approvedDna = getApprovedDna(visible);
      const summary = buildSummary(ctx, deal.id);
      const report = summary.deals[0];

      const stages = approvedDna.available
        ? approvedDna.stages
        : DEFAULT_CLOSING_STAGES;
      const stagesSource: "approved_dna" | "default" = approvedDna.available
        ? "approved_dna"
        : "default";

      const targetCloseDate =
        input.targetCloseDate || deal.due || addDaysIso(28);
      const generatedSteps = buildAdaptiveSteps({
        stages,
        report,
        targetCloseDate,
        assisted: ctx.service.mode === "assisted",
        includeGapSteps: input.includeGapSteps,
      });

      const existingPlan = visible.find(
        (it) => it.kind === "mutual_plan" && str(it.data.dealId) === deal.id,
      );

      let finalSteps = generatedSteps;
      let existingData: Record<string, unknown> = {};
      if (existingPlan && !input.overwrite) {
        existingData = rec(existingPlan.data);
        const currentSteps = parsePlanSteps(existingData.steps);
        const existingTitles = new Set(
          currentSteps.map((s) => s.title.toLowerCase()),
        );
        const existingStages = new Set(
          currentSteps.map((s) => s.stage.toLowerCase()),
        );
        const additions = generatedSteps.filter(
          (g) =>
            !existingTitles.has(g.title.toLowerCase()) &&
            !existingStages.has(g.stage.toLowerCase()),
        );
        finalSteps = [...currentSteps, ...additions].slice(0, 60);
      } else if (existingPlan) {
        existingData = rec(existingPlan.data);
      }

      const planTitle =
        input.title?.trim() ||
        existingPlan?.title ||
        `Mutual Action Plan — ${report.company}`;
      const planSummary =
        input.summary?.trim() ||
        str(existingData.summary) ||
        `Shared closing roadmap for ${deal.title} aligning Marvoz, ${campaignDisplayName(ctx.campaign)}, and ${report.company}.`;

      const plan = put(
        clientId,
        {
          kind: "mutual_plan",
          targetId: deal.targetId,
          title: planTitle,
          status:
            existingPlan && !input.overwrite
              ? normalizePlanStatus(existingPlan.status)
              : "active",
          due: targetCloseDate,
          data: {
            ...existingData,
            dealId: deal.id,
            dealTitle: deal.title,
            dnaItemId: approvedDna.itemId,
            stagesSource,
            summary: planSummary,
            steps: finalSteps,
            updatedBy: ctx.actor,
          },
        },
        existingPlan?.id,
      );

      audit(clientId, ctx.actor, `rescue.plan_generate:${deal.id}`);
      return {
        plan,
        stagesSource,
        dnaItemId: approvedDna.itemId,
        summary: buildSummary(ctx),
      };
    }

    case "plan_save": {
      const input = parseStrict(planSaveSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const existingPlan = input.id
        ? requireClientPlan(clientId, input.id)
        : items(clientId, "mutual_plan").find(
            (p) => str(p.data.dealId) === deal.id,
          );

      if (
        existingPlan &&
        str(existingPlan.data.dealId) &&
        str(existingPlan.data.dealId) !== deal.id
      ) {
        throw new Problem(
          "Mutual action plan belongs to a different deal.",
          400,
        );
      }

      const existingData = rec(existingPlan?.data);
      const prevSteps = parsePlanSteps(existingData.steps);
      const prevById = new Map<string, MutualPlanStep>();
      for (const s of prevSteps) prevById.set(s.id, s);

      const clientTaskIds = new Set(
        items(clientId, "task").map((t) => t.id),
      );
      const now = new Date().toISOString();

      const steps: MutualPlanStep[] = input.steps.map((s) => {
        if (s.taskId && !clientTaskIds.has(s.taskId)) {
          throw new Problem("Linked task does not belong to this client.", 400);
        }
        const id = s.id || `step-${randomUUID().slice(0, 8)}`;
        const prev = prevById.get(id);
        const done = Boolean(s.done || s.status === "done");
        const status = normalizeStepStatus(s.status, done);
        return {
          id,
          title: s.title,
          stage: s.stage || "Execution",
          owner: s.owner,
          ownerLabel: s.ownerLabel,
          due: s.due,
          done,
          status,
          shared: s.shared,
          blocker: s.blocker,
          taskId: s.taskId,
          completedAt: done
            ? prev?.completedAt || now
            : "",
          updatedByBuyerAt: prev?.updatedByBuyerAt || "",
          buyerNote: prev?.buyerNote || "",
        };
      });

      const allDone = steps.length > 0 && steps.every((s) => s.done);
      const nextStatus: PlanStatus =
        allDone && input.status !== "draft" ? "completed" : input.status;

      const saved = put(
        clientId,
        {
          kind: "mutual_plan",
          targetId: deal.targetId,
          title: input.title,
          status: nextStatus,
          due: input.due,
          data: {
            ...existingData,
            dealId: deal.id,
            dealTitle: deal.title,
            summary: input.summary,
            steps,
            updatedBy: ctx.actor,
          },
        },
        existingPlan?.id,
      );

      audit(clientId, ctx.actor, `rescue.plan_save:${saved.id}`);
      return { plan: saved, summary: buildSummary(ctx) };
    }

    case "plan_step_update": {
      const input = parseStrict(planStepUpdateSchema, payload);
      const plan = requireClientPlan(clientId, input.planId);
      const existingData = rec(plan.data);
      const steps = parsePlanSteps(existingData.steps);
      const idx = steps.findIndex((s) => s.id === input.stepId);
      if (idx === -1) {
        throw new Problem("Milestone step not found in mutual action plan.", 404);
      }

      const now = new Date().toISOString();
      const current = steps[idx];
      const nextDone =
        input.done !== undefined
          ? input.done
          : input.status !== undefined
            ? input.status === "done"
            : current.done;
      const nextStatus: StepStatus = nextDone
        ? "done"
        : input.status !== undefined && input.status !== "done"
          ? input.status
          : current.status === "done"
            ? "pending"
            : current.status;

      const updatedStep: MutualPlanStep = {
        ...current,
        title: input.title !== undefined ? input.title : current.title,
        stage: input.stage !== undefined ? input.stage : current.stage,
        owner: input.owner !== undefined ? input.owner : current.owner,
        ownerLabel:
          input.ownerLabel !== undefined ? input.ownerLabel : current.ownerLabel,
        due: input.due !== undefined ? input.due : current.due,
        done: nextDone,
        status: nextStatus,
        shared: input.shared !== undefined ? input.shared : current.shared,
        blocker: input.blocker !== undefined ? input.blocker : current.blocker,
        completedAt: nextDone ? current.completedAt || now : "",
      };

      const nextSteps = [...steps];
      nextSteps[idx] = updatedStep;

      const allDone = nextSteps.length > 0 && nextSteps.every((s) => s.done);
      const anyBlocked = nextSteps.some((s) => s.status === "blocked" && !s.done);
      let nextPlanStatus = normalizePlanStatus(plan.status);
      if (allDone) nextPlanStatus = "completed";
      else if (anyBlocked) nextPlanStatus = "at_risk";
      else if (nextPlanStatus === "completed") nextPlanStatus = "active";

      const savedPlan = put(
        clientId,
        {
          kind: "mutual_plan",
          targetId: plan.targetId,
          title: plan.title,
          status: nextPlanStatus,
          due: plan.due,
          data: {
            ...existingData,
            steps: nextSteps,
            updatedBy: ctx.actor,
          },
        },
        plan.id,
      );

      let updatedDeal: Item | null = null;
      if (input.syncDealNextStep && str(existingData.dealId)) {
        const deal = items(clientId, "deal").find(
          (d) => d.id === str(existingData.dealId),
        );
        if (deal) {
          const nextOpen = nextSteps.find((s) => !s.done);
          const nextStepText = nextOpen
            ? `[${nextOpen.owner}] ${nextOpen.title}${nextOpen.due ? ` (due ${nextOpen.due})` : ""}`
            : `All mutual plan milestones completed for ${deal.title}`;
          updatedDeal = put(
            clientId,
            {
              kind: "deal",
              targetId: deal.targetId,
              title: deal.title,
              status: deal.status,
              due: deal.due,
              data: {
                ...rec(deal.data),
                nextStep: nextStepText.slice(0, 500),
                nextStepUpdatedAt: now,
                nextStepUpdatedBy: ctx.actor,
                updatedBy: ctx.actor,
              },
            },
            deal.id,
          );
        }
      }

      audit(clientId, ctx.actor, `rescue.plan_step_update:${plan.id}`);
      return {
        plan: savedPlan,
        step: updatedStep,
        deal: updatedDeal,
        summary: buildSummary(ctx),
      };
    }

    case "plan_delete": {
      const input = parseStrict(planDeleteSchema, payload);
      requireClientPlan(clientId, input.planId);
      remove(clientId, "mutual_plan", input.planId);
      audit(clientId, ctx.actor, `rescue.plan_delete:${input.planId}`);
      return { deleted: input.planId, summary: buildSummary(ctx) };
    }

    case "blocker_save": {
      const input = parseStrict(blockerSaveSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      if (input.taskId) {
        const foundTask = items(clientId, "task").find(
          (t) => t.id === input.taskId,
        );
        if (!foundTask) {
          throw new Problem("Linked task not found for this client.", 404);
        }
      }
      if (input.stepId) {
        const plan = items(clientId, "mutual_plan").find(
          (p) => str(p.data.dealId) === deal.id,
        );
        const steps = plan ? parsePlanSteps(plan.data.steps) : [];
        if (!steps.some((s) => s.id === input.stepId)) {
          throw new Problem(
            "Linked milestone step not found on this deal's mutual plan.",
            400,
          );
        }
      }

      const now = new Date().toISOString();
      const { existing, baseData } = getOrCreateHealthRecord(clientId, deal);
      const currentBlockers = parseBlockers(baseData.blockers);

      let savedBlocker: NamedBlocker;
      let nextBlockers: NamedBlocker[];

      if (input.id) {
        const idx = currentBlockers.findIndex((b) => b.id === input.id);
        if (idx === -1) {
          throw new Problem("Blocker not found for this deal.", 404);
        }
        const prev = currentBlockers[idx];
        savedBlocker = {
          ...prev,
          title: input.title,
          party: input.party,
          namedOwner: input.namedOwner,
          severity: input.severity,
          status: input.status,
          due: input.due,
          resolution: input.resolution,
          stepId: input.stepId,
          taskId: input.taskId,
          updatedAt: now,
          resolvedAt:
            input.status === "resolved" ? prev.resolvedAt || now : "",
        };
        nextBlockers = [...currentBlockers];
        nextBlockers[idx] = savedBlocker;
      } else {
        savedBlocker = {
          id: `blk-${randomUUID().slice(0, 8)}`,
          title: input.title,
          party: input.party,
          namedOwner: input.namedOwner,
          severity: input.severity,
          status: input.status,
          due: input.due,
          resolution: input.resolution,
          stepId: input.stepId,
          taskId: input.taskId,
          createdAt: now,
          updatedAt: now,
          resolvedAt: input.status === "resolved" ? now : "",
        };
        nextBlockers = [savedBlocker, ...currentBlockers].slice(0, 40);
      }

      const dealHealth = put(
        clientId,
        {
          kind: "deal_health",
          targetId: deal.targetId,
          title: `Deal Health: ${deal.title}`,
          status: "active",
          due: deal.due,
          data: {
            ...baseData,
            dealId: deal.id,
            blockers: nextBlockers,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `rescue.blocker_save:${deal.id}`);
      return {
        blocker: savedBlocker,
        dealHealth,
        summary: buildSummary(ctx),
      };
    }

    case "blocker_delete": {
      const input = parseStrict(blockerDeleteSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);
      const { existing, baseData } = getOrCreateHealthRecord(clientId, deal);
      if (!existing) {
        throw new Problem("Blocker not found for this deal.", 404);
      }
      const currentBlockers = parseBlockers(baseData.blockers);
      const nextBlockers = currentBlockers.filter(
        (b) => b.id !== input.blockerId,
      );
      if (nextBlockers.length === currentBlockers.length) {
        throw new Problem("Blocker not found for this deal.", 404);
      }

      put(
        clientId,
        {
          kind: "deal_health",
          targetId: deal.targetId,
          title: existing.title,
          status: existing.status,
          due: existing.due,
          data: {
            ...baseData,
            blockers: nextBlockers,
            updatedBy: ctx.actor,
          },
        },
        existing.id,
      );

      audit(clientId, ctx.actor, `rescue.blocker_delete:${input.blockerId}`);
      return { deleted: input.blockerId, summary: buildSummary(ctx) };
    }

    case "task_create": {
      const input = parseStrict(taskCreateSchema, payload);
      const deal = requireClientDeal(clientId, input.dealId);

      // Strict Assisted GTM enforcement for client-owned tasks
      if (input.owner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only permitted in Assisted GTM mode. Assign to Marvoz staff or switch service mode in Delivery.",
          403,
        );
      }

      let linkedPlan: Item | undefined;
      if (input.mutualPlanId) {
        linkedPlan = requireClientPlan(clientId, input.mutualPlanId);
        if (str(linkedPlan.data.dealId) !== deal.id) {
          throw new Problem(
            "Mutual action plan does not match the selected deal.",
            400,
          );
        }
      }

      const task = put(clientId, {
        kind: "task",
        targetId: deal.targetId,
        title: input.title,
        status: "open",
        due: input.due,
        data: {
          owner: input.owner,
          note: input.note,
          outcome: "",
          dealId: deal.id,
          mutualPlanId: linkedPlan?.id || "",
          stepId: input.stepId,
          blockerId: input.blockerId,
          category: "rescue",
          createdBy: ctx.actor,
          needsStaffReview: false,
          feedback: [],
        },
      });

      // Link task back onto mutual plan step if requested
      if (linkedPlan && input.stepId) {
        const planData = rec(linkedPlan.data);
        const steps = parsePlanSteps(planData.steps);
        const idx = steps.findIndex((s) => s.id === input.stepId);
        if (idx !== -1) {
          steps[idx] = { ...steps[idx], taskId: task.id };
          put(
            clientId,
            {
              kind: "mutual_plan",
              targetId: linkedPlan.targetId,
              title: linkedPlan.title,
              status: linkedPlan.status,
              due: linkedPlan.due,
              data: {
                ...planData,
                steps,
                updatedBy: ctx.actor,
              },
            },
            linkedPlan.id,
          );
        }
      }

      // Link task back onto named blocker if requested
      if (input.blockerId) {
        const { existing, baseData } = getOrCreateHealthRecord(clientId, deal);
        if (existing) {
          const blockers = parseBlockers(baseData.blockers);
          const bIdx = blockers.findIndex((b) => b.id === input.blockerId);
          if (bIdx !== -1) {
            blockers[bIdx] = {
              ...blockers[bIdx],
              taskId: task.id,
              updatedAt: new Date().toISOString(),
            };
            put(
              clientId,
              {
                kind: "deal_health",
                targetId: existing.targetId,
                title: existing.title,
                status: existing.status,
                due: existing.due,
                data: {
                  ...baseData,
                  blockers,
                  updatedBy: ctx.actor,
                },
              },
              existing.id,
            );
          }
        }
      }

      audit(clientId, ctx.actor, `rescue.task_create:${input.owner}:${deal.id}`);
      return { task, summary: buildSummary(ctx) };
    }

    case "task_update": {
      const input = parseStrict(taskUpdateSchema, payload);
      const existing = items(clientId, "task").find(
        (t) => t.id === input.taskId,
      );
      if (!existing) {
        throw new Problem("Task not found for this client.", 404);
      }

      if (input.owner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only permitted in Assisted GTM mode. Assign to Marvoz staff or switch service mode in Delivery.",
          403,
        );
      }

      const now = new Date().toISOString();
      const existingData = rec(existing.data);
      const nextStatus = input.status ?? existing.status;
      const nextOwner =
        input.owner ??
        (existingData.owner === "client" ? "client" : "staff");

      const updated = put(
        clientId,
        {
          kind: "task",
          targetId: existing.targetId,
          title: existing.title,
          status: nextStatus,
          due: input.due !== undefined ? input.due : existing.due,
          data: {
            ...existingData,
            owner: nextOwner,
            note: input.note !== undefined ? input.note : str(existingData.note),
            outcome:
              input.outcome !== undefined
                ? input.outcome
                : str(existingData.outcome),
            needsStaffReview:
              nextStatus === "done"
                ? false
                : Boolean(existingData.needsStaffReview),
            resolvedBy:
              nextStatus === "done" ? ctx.actor : str(existingData.resolvedBy),
            resolvedAt:
              nextStatus === "done" ? now : str(existingData.resolvedAt),
          },
        },
        existing.id,
      );

      audit(clientId, ctx.actor, `rescue.task_update:${updated.id}:${nextStatus}`);
      return { task: updated, summary: buildSummary(ctx) };
    }

    default:
      throw new Problem(`Unknown rescue action "${action}".`, 400);
  }
}
