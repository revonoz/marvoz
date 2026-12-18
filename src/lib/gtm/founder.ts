import { z } from "zod";
import { db, saveSetting, setting } from "@/lib/db";
import { listManagerCodes } from "@/lib/managers";
import {
  campaignDisplayName,
  campaignFinancials,
  clientIdSchema,
  qualified,
  type Campaign,
} from "@/lib/sales/campaign";
import { loadCampaignPortfolio } from "@/lib/sales/onboardingStore";
import { ensureGrowthLab } from "./lab";
import type { Context, Item, Mode } from "./model";
import { extractFeedback } from "./portal";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  readCampaign,
  service,
} from "./store";

// ============================================================================
// Shared Settings Keys & Defaults (Assumptions key shared with Pricing)
// ============================================================================

export const FOUNDER_GOALS_SETTING_KEY = "gtm:founder:goals";
export const FOUNDER_ASSUMPTIONS_SETTING_KEY = "gtm:founder:assumptions";

export interface FounderMonthlyGoals {
  qualifiedProspects: number;
  audits: number;
  heldMeetings: number;
  proposals: number;
  newPayingClients: number;
  avgRetainerInr: number;
  newMonthlyRecurringInr: number;
}

export const DEFAULT_FOUNDER_GOALS: FounderMonthlyGoals = {
  qualifiedProspects: 100,
  audits: 30,
  heldMeetings: 10,
  proposals: 5,
  newPayingClients: 2,
  avgRetainerInr: 50000,
  newMonthlyRecurringInr: 100000,
};

export interface FounderAssumptions {
  managerMonthlyCapacityHours: number;
  managedHoursPerClient: number;
  assistedHoursPerClient: number;
  managerMonthlySalaryInr: number;
  agencyFixedOverheadInr: number;
  aiToolCostPerClientInr: number;
  managedRetainerDefaultInr: number;
  assistedRetainerDefaultInr: number;
  floorGrossMarginPct: number;
  targetGrossMarginPct: number;
  usdToInrRate: number;
  avgClientLifetimeMonths: number;
  approvalSlaDays: number;
  replySlaDays: number;
}

export const DEFAULT_FOUNDER_ASSUMPTIONS: FounderAssumptions = {
  managerMonthlyCapacityHours: 140,
  managedHoursPerClient: 32,
  assistedHoursPerClient: 16,
  managerMonthlySalaryInr: 80000,
  agencyFixedOverheadInr: 40000,
  aiToolCostPerClientInr: 4500,
  managedRetainerDefaultInr: 60000,
  assistedRetainerDefaultInr: 35000,
  floorGrossMarginPct: 35,
  targetGrossMarginPct: 50,
  usdToInrRate: 84,
  avgClientLifetimeMonths: 9,
  approvalSlaDays: 3,
  replySlaDays: 2,
};

// ============================================================================
// Exported Result Types (for UI & Consumers)
// ============================================================================

export interface GoalVsActualRow {
  key: keyof FounderMonthlyGoals;
  label: string;
  unit: "count" | "inr";
  goal: number;
  actual: number | null;
  attainmentPct: number | null;
  gap: number | null;
  status: "on_track" | "behind" | "at_risk" | "no_data";
  evidence: string;
  actionSection: string;
}

export interface MonthlyLabTrendPoint {
  month: string;
  qualifiedProspects: number;
  audits: number;
  heldMeetings: number;
  proposals: number;
  newPayingClients: number;
  newMonthlyRecurringInr: number;
}

export interface LabSnapshot {
  targetsTotal: number;
  qualifiedAllTime: number;
  auditsTotal: number;
  auditsApproved: number;
  meetingsHeldAllTime: number;
  pricingDraftCount: number;
  pricingApprovedCount: number;
  pricingAcceptedCount: number;
  pendingConversionsCount: number;
  labDirectExpensesInr: number;
  labLaborCostInr: number;
  labMeteredUsageInr: number;
  launchFounderSpentInr: number;
  totalLabAcquisitionCostInr: number;
}

export interface RenewalRow {
  clientId: string;
  clientName: string;
  retainerId: string;
  title: string;
  status: string;
  cadence: string;
  mrrInr: number;
  renewalDate: string;
  daysRemaining: number | null;
}

export interface OverdueInvoiceRow {
  clientId: string;
  clientName: string;
  invoiceId: string;
  invoiceNumber: string;
  title: string;
  dueDate: string;
  daysOverdue: number;
  balanceInr: number;
  status: string;
}

export interface ConcentrationRow {
  clientId: string;
  clientName: string;
  mrrInr: number;
  sharePct: number;
}

export interface ClientProfitRow {
  clientId: string;
  clientName: string;
  mode: Mode;
  assignedManagers: string[];
  mrrInr: number;
  accrualRevenueInr: number;
  cashCollectedInr: number;
  overdueInr: number;
  directExpensesInr: number;
  laborCostInr: number;
  meteredUsageInr: number;
  totalTrackedCostInr: number;
  loggedHours: number;
  accrualProfitInr: number;
  cashProfitInr: number;
  grossMarginPct: number | null;
  effectiveHourlyRateInr: number | null;
  revenueSource: "invoices" | "legacy_campaign" | "none";
}

export interface ManagerProfitRow {
  managerId: string;
  label: string;
  unassignedPool: boolean;
  clientCount: number;
  managedClientShare: number;
  assistedClientShare: number;
  attributedMrrInr: number;
  attributedAccrualRevenueInr: number;
  attributedCashCollectedInr: number;
  attributedDeliveryCostInr: number;
  assumedSalaryCostInr: number;
  netContributionInr: number;
  netMarginPct: number | null;
  estimatedHoursRequired: number;
  loggedHours30d: number;
  capacityHours: number | null;
  utilizationPct: number | null;
}

export interface HealthRecommendation {
  id: string;
  type: "risk" | "upsell";
  severity: "high" | "medium" | "low";
  title: string;
  reason: string;
  suggestedAction: string;
  estimatedMrrImpactInr: number | null;
  recommendedTaskTitle: string;
  recommendedTaskNote: string;
  recommendedOwner: "staff" | "client";
  targetSection: string;
}

export interface ClientHealthRow {
  clientId: string;
  clientName: string;
  mode: Mode;
  mrrInr: number;
  assignedManagers: string[];
  score: number;
  band: "healthy" | "watch" | "at_risk";
  subscores: {
    sla: number;
    activity: number;
    satisfaction: number;
    renewalBilling: number;
    delivery: number;
  };
  signals: {
    overdueTasks: number;
    pendingApprovalsOverSla: number;
    unansweredRepliesOverSla: number;
    openTasks: number;
    openClientTasks: number;
    activity30dCount: number;
    approvalsApproved: number;
    approvalsRejected: number;
    clientFeedbackCount: number;
    latestCheckinScore: number | null;
    latestCheckinNote: string;
    latestCheckinAt: string;
    daysToRenewal: number | null;
    overdueInr: number;
    daysSinceLastReport: number | null;
    loggedHours30d: number;
    includedHours: number;
  };
  evidence: string[];
  risks: HealthRecommendation[];
  upsells: HealthRecommendation[];
}

export interface ManagerCapacityRow {
  managerId: string;
  label: string;
  unassignedPool: boolean;
  assignedClientIds: string[];
  assignedClientCount: number;
  managedClientShare: number;
  assistedClientShare: number;
  estimatedMonthlyHours: number;
  loggedHours30d: number;
  capacityHours: number | null;
  utilizationPct: number | null;
  status: "overloaded" | "stretched" | "balanced" | "available" | "unassigned";
  openTasksCount: number;
  pendingApprovalsCount: number;
}

export interface StaffingSimulationInput {
  deltaManagedClients: number;
  deltaAssistedClients: number;
  deltaManagers: number;
  managedRetainerInr?: number;
  assistedRetainerInr?: number;
  managerSalaryInr?: number;
  fixedOverheadDeltaInr?: number;
  aiToolCostPerClientInr?: number;
}

export interface StaffingSimulationResult {
  inputs: {
    deltaManagedClients: number;
    deltaAssistedClients: number;
    deltaManagers: number;
    managedRetainerInr: number;
    assistedRetainerInr: number;
    managerSalaryInr: number;
    fixedOverheadDeltaInr: number;
    aiToolCostPerClientInr: number;
  };
  baseline: {
    managedClients: number;
    assistedClients: number;
    activeManagers: number;
    mrrInr: number;
    requiredHours: number;
    capacityHours: number;
    utilizationPct: number | null;
  };
  projected: {
    managedClients: number;
    assistedClients: number;
    totalClients: number;
    activeManagers: number;
    mrrInr: number;
    arrInr: number;
    incrementalMrrInr: number;
    requiredHours: number;
    capacityHours: number;
    utilizationPct: number | null;
    recommendedAdditionalHires: number;
    payrollCostInr: number;
    aiToolCostInr: number;
    fixedOverheadInr: number;
    totalOperatingCostInr: number;
    operatingProfitInr: number;
    operatingMarginPct: number | null;
    marginStatus: "above_target" | "above_floor" | "below_floor" | "no_revenue";
    breakEvenNewClientsAtAvgRetainer: number | null;
  };
}

export interface FounderSummaryResult {
  month: string;
  asOf: string;
  labId: string;
  labName: string;
  goals: {
    effective: FounderMonthlyGoals;
    defaults: FounderMonthlyGoals;
    isMonthOverride: boolean;
    metrics: GoalVsActualRow[];
    trend: MonthlyLabTrendPoint[];
  };
  labSnapshot: LabSnapshot;
  finance: {
    clientCount: number;
    payingClientCount: number;
    mrrInr: number;
    arrInr: number;
    managedMrrInr: number;
    assistedMrrInr: number;
    managedClientsCount: number;
    assistedClientsCount: number;
    activeRetainersCount: number;
    pausedRetainersCount: number;
    avgRetainerInr: number | null;
    newPipeline: {
      openPricingCount: number;
      openPricingMonthlyInr: number;
      openPricingAnnualizedInr: number;
      openDealsCount: number;
      openDealsValueInr: number;
      weightedDealsValueInr: number;
      overlapExcludedCount: number;
      combinedAnnualizedPipelineInr: number;
    };
    renewals: {
      overdueCount: number;
      overdueMrrInr: number;
      due30dCount: number;
      due30dMrrInr: number;
      due60dCount: number;
      due60dMrrInr: number;
      due90dCount: number;
      due90dMrrInr: number;
      items: RenewalRow[];
    };
    aging: {
      totalOutstandingInr: number;
      totalOverdueInr: number;
      overdueInvoiceCount: number;
      buckets: {
        currentInr: number;
        d1_30Inr: number;
        d31_60Inr: number;
        d61_90Inr: number;
        d90PlusInr: number;
      };
      overdueInvoices: OverdueInvoiceRow[];
    };
    concentration: {
      top1ClientName: string;
      top1SharePct: number | null;
      top3SharePct: number | null;
      hhi: number | null;
      riskLevel: "low" | "moderate" | "high" | "critical" | "no_data";
      clients: ConcentrationRow[];
    };
    unitEconomics: {
      cacInr: number | null;
      cacBasis: string;
      arpaInr: number | null;
      measuredGrossMarginPct: number | null;
      effectiveGrossMarginPct: number;
      grossMarginSource: "measured" | "assumed";
      lifetimeMonths: number;
      lifetimeSource: "measured" | "assumed";
      ltvInr: number | null;
      ltvBasis: string;
      ltvToCacRatio: number | null;
      cacPaybackMonths: number | null;
    };
    profitability: {
      accrualRevenueInr: number;
      cashCollectedInr: number;
      clientDirectExpensesInr: number;
      clientLaborCostInr: number;
      clientMeteredUsageInr: number;
      clientDeliveryCostInr: number;
      labAcquisitionCostInr: number;
      trackedGrossProfitInr: number;
      trackedGrossMarginPct: number | null;
      cashGrossProfitInr: number;
      estimatedMonthlyPayrollInr: number;
      estimatedMonthlyToolCostInr: number;
      fixedOverheadInr: number;
      estimatedRunRateProfitInr: number;
      estimatedRunRateMarginPct: number | null;
      byClient: ClientProfitRow[];
      byManager: ManagerProfitRow[];
    };
  };
  health: {
    summary: {
      healthyCount: number;
      watchCount: number;
      atRiskCount: number;
      avgScore: number | null;
      totalRiskFlags: number;
      totalUpsellOpportunities: number;
    };
    clients: ClientHealthRow[];
  };
  capacity: {
    activeManagersCount: number;
    unassignedClientsCount: number;
    totalCapacityHours: number;
    totalRequiredHours: number;
    teamUtilizationPct: number | null;
    headroomManagedClients: number;
    headroomAssistedClients: number;
    hiringTrigger: string | null;
    managers: ManagerCapacityRow[];
  };
  assumptions: FounderAssumptions;
  defaultSimulation: StaffingSimulationResult;
}

// ============================================================================
// Strict Zod Schemas
// ============================================================================

const monthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must use YYYY-MM format.");

const intCount = z.number().int().min(0).max(100_000);
const intInr = z.number().int().min(0).max(1_000_000_000);

const founderGoalsSchema = z.strictObject({
  qualifiedProspects: intCount,
  audits: intCount,
  heldMeetings: intCount,
  proposals: intCount,
  newPayingClients: intCount,
  avgRetainerInr: intInr,
  newMonthlyRecurringInr: intInr,
});

const founderAssumptionsSchema = z
  .strictObject({
    managerMonthlyCapacityHours: z.number().int().min(40).max(240),
    managedHoursPerClient: z.number().finite().min(2).max(160),
    assistedHoursPerClient: z.number().finite().min(2).max(160),
    managerMonthlySalaryInr: intInr,
    agencyFixedOverheadInr: intInr,
    aiToolCostPerClientInr: intInr,
    managedRetainerDefaultInr: intInr,
    assistedRetainerDefaultInr: intInr,
    floorGrossMarginPct: z.number().finite().min(0).max(95),
    targetGrossMarginPct: z.number().finite().min(0).max(95),
    usdToInrRate: z.number().finite().min(1).max(500),
    avgClientLifetimeMonths: z.number().finite().min(1).max(120),
    approvalSlaDays: z.number().int().min(1).max(30),
    replySlaDays: z.number().int().min(1).max(14),
  })
  .refine((v) => v.floorGrossMarginPct <= v.targetGrossMarginPct, {
    message: "Floor gross margin cannot exceed target gross margin.",
  });

const summaryActionSchema = z.strictObject({
  month: monthSchema.optional(),
});

const saveGoalsActionSchema = z.strictObject({
  scope: z.enum(["default", "month"]).default("default"),
  month: monthSchema.optional(),
  goals: founderGoalsSchema,
});

const resetGoalsActionSchema = z.strictObject({
  scope: z.enum(["default", "month"]).default("default"),
  month: monthSchema.optional(),
});

const simulatePlanActionSchema = z.strictObject({
  deltaManagedClients: z.number().int().min(0).max(100).default(0),
  deltaAssistedClients: z.number().int().min(0).max(100).default(0),
  deltaManagers: z.number().int().min(-20).max(50).default(0),
  managedRetainerInr: intInr.optional(),
  assistedRetainerInr: intInr.optional(),
  managerSalaryInr: intInr.optional(),
  fixedOverheadDeltaInr: z
    .number()
    .int()
    .min(-100_000_000)
    .max(500_000_000)
    .default(0),
  aiToolCostPerClientInr: intInr.optional(),
});

const handoffTaskActionSchema = z.strictObject({
  targetClientId: clientIdSchema,
  title: z.string().trim().min(2).max(240),
  note: z.string().trim().max(2000).default(""),
  owner: z.enum(["staff", "client"]).default("staff"),
  due: z.union([z.literal(""), z.iso.date()]).default(""),
  recommendationType: z
    .enum(["risk", "upsell", "capacity", "general"])
    .default("risk"),
});

const logCheckinActionSchema = z.strictObject({
  targetClientId: clientIdSchema,
  score: z.number().int().min(1).max(5),
  note: z.string().trim().min(2).max(1200),
  date: z.iso.date().optional(),
});

// ============================================================================
// Pure Utility Helpers
// ============================================================================

function requireAdminAndLab(ctx: Context): string {
  if (ctx.role !== "admin") {
    throw new Problem(
      "Administrator access is required for Founder financials and growth controls.",
      403,
    );
  }
  const labId = ensureGrowthLab();
  if (ctx.campaign.id !== labId) {
    throw new Problem(
      "Founder dashboard is only available in the Marvoz Growth Lab workspace.",
      400,
    );
  }
  return labId;
}

function parseStrict<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new Problem(
      parsed.error.issues[0]?.message || "Invalid Founder action payload.",
      400,
    );
  }
  return parsed.data;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function currentMonthUtc(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function todayIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const base = Date.parse(`${isoDate}T00:00:00.000Z`);
  if (!Number.isFinite(base)) return isoDate;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number | null {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00.000Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function shiftMonth(month: string, deltaMonths: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return d.toISOString().slice(0, 7);
}

function monthOf(iso: string): string {
  const s = iso.trim();
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : "";
}

function inrAmount(amount: number, currency: string, usdToInrRate: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return currency.toUpperCase() === "USD"
    ? Math.round(amount * usdToInrRate)
    : Math.round(amount);
}

function normalizeRetainerMrrInr(item: Item, usdToInrRate: number): number {
  const cadence = str(item.data.cadence, "monthly").toLowerCase();
  const amount = inrAmount(
    num(item.data.amount, 0),
    str(item.data.currency, "INR"),
    usdToInrRate,
  );
  if (cadence === "monthly") return amount;
  if (cadence === "quarterly") return Math.round(amount / 3);
  if (cadence === "annual") return Math.round(amount / 12);
  return 0; // milestone retainers are one-off, not MRR
}

const NON_HUMAN_INTENTS: Readonly<Record<string, true>> = {
  ooo: true,
  bounce: true,
  auto_reply: true,
};

const ACTIVITY_ITEM_KINDS: Readonly<Record<string, true>> = {
  message: true,
  meeting: true,
  deal: true,
  activity: true,
  report: true,
  opportunity: true,
  signal: true,
  relationship_event: true,
};

function isClientFacingApproval(item: Item): boolean {
  if (item.kind !== "approval") return false;
  if (item.data.internal === true) return false;
  if (item.data.adminOnly === true) return false;
  return true;
}

// ============================================================================
// Settings Loaders / Savers (Admin-Only Durable State)
// ============================================================================

type StoredGoalsBlob = {
  defaultGoals?: unknown;
  overrides?: Record<string, unknown>;
};

function readStoredGoals(): {
  defaultGoals: FounderMonthlyGoals;
  overrides: Record<string, FounderMonthlyGoals>;
} {
  const raw = setting<StoredGoalsBlob>(FOUNDER_GOALS_SETTING_KEY);
  const parsedDefault = founderGoalsSchema.safeParse(raw?.defaultGoals);
  const defaultGoals = parsedDefault.success
    ? parsedDefault.data
    : { ...DEFAULT_FOUNDER_GOALS };

  const overrides: Record<string, FounderMonthlyGoals> = {};
  if (raw?.overrides && typeof raw.overrides === "object") {
    for (const [k, v] of Object.entries(raw.overrides)) {
      if (!monthSchema.safeParse(k).success) continue;
      const p = founderGoalsSchema.safeParse(v);
      if (p.success) overrides[k] = p.data;
    }
  }
  return { defaultGoals, overrides };
}

export function readFounderAssumptions(): FounderAssumptions {
  const raw = setting<unknown>(FOUNDER_ASSUMPTIONS_SETTING_KEY);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_FOUNDER_ASSUMPTIONS };
  }
  const merged = {
    ...DEFAULT_FOUNDER_ASSUMPTIONS,
    ...(raw as Record<string, unknown>),
  };
  const parsed = founderAssumptionsSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...DEFAULT_FOUNDER_ASSUMPTIONS };
}

// ============================================================================
// Usage Metering Aggregation (Single SQLite Query across Portfolio + Lab)
// ============================================================================

function queryMeteredUsageByClient(
  usdToInrRate: number,
): Map<string, { calls: number; costUsd: number; costInr: number }> {
  const rows = db()
    .prepare(
      `SELECT report, COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS calls
       FROM usage_log
       WHERE report LIKE 'gtm:%'
       GROUP BY report`,
    )
    .all() as unknown as Array<{
    report: string;
    cost: number;
    calls: number;
  }>;

  const map = new Map<
    string,
    { calls: number; costUsd: number; costInr: number }
  >();
  for (const row of rows) {
    const report = String(row.report || "");
    const parts = report.split(":");
    if (parts.length < 3 || parts[0] !== "gtm") continue;
    const clientId = parts[1];
    if (!clientId) continue;
    const prev = map.get(clientId) ?? { calls: 0, costUsd: 0, costInr: 0 };
    const costUsd = Number(row.cost) || 0;
    const calls = Number(row.calls) || 0;
    prev.calls += calls;
    prev.costUsd += costUsd;
    prev.costInr = Math.round(prev.costUsd * usdToInrRate);
    map.set(clientId, prev);
  }
  return map;
}

// ============================================================================
// Lab Monthly Funnel Counter (Distinct Targets, Real Data, Zero Double Count)
// ============================================================================

interface NonLabClientBundle {
  clientId: string;
  clientName: string;
  campaign: Campaign;
  mode: Mode;
  assignedManagerIds: string[];
  allItems: Item[];
}

interface LabMonthActuals {
  qualifiedProspects: number;
  audits: number;
  auditsApproved: number;
  heldMeetings: number;
  heldMeetingsTotal: number;
  proposals: number;
  newPayingClients: number;
  newRetainerClients: number;
  newMonthlyRecurringInr: number;
  avgRetainerInr: number | null;
}

function computeLabMonthMetrics(
  month: string,
  labItems: Item[],
  nonLabClients: NonLabClientBundle[],
  usdToInrRate: number,
): LabMonthActuals {
  const qualifiedTargets = new Set<string>();
  const auditTargets = new Set<string>();
  const approvedAuditTargets = new Set<string>();
  const heldMeetingTargets = new Set<string>();
  let heldMeetingsTotal = 0;
  const approvedProposalTargets = new Set<string>();

  for (const item of labItems) {
    const key = item.targetId || item.id;
    if (item.kind === "acquisition" && item.status === "qualified") {
      const m = monthOf(
        str(item.data.qualifiedAt) || item.updatedAt || item.createdAt,
      );
      if (m === month) qualifiedTargets.add(key);
    } else if (item.kind === "growth_audit" && item.status !== "archived") {
      const m = monthOf(
        str(item.data.approvedAt) || item.createdAt || item.updatedAt,
      );
      if (m === month) {
        auditTargets.add(key);
        if (item.status === "approved") approvedAuditTargets.add(key);
      }
    } else if (item.kind === "meeting" && item.status === "held") {
      const m = monthOf(
        str(item.data.startAt) || item.due || item.updatedAt || item.createdAt,
      );
      if (m === month) {
        heldMeetingTargets.add(key);
        heldMeetingsTotal += 1;
      }
    } else if (
      (item.kind === "pricing" || item.kind === "proposal") &&
      (item.status === "approved" || item.status === "accepted")
    ) {
      const m = monthOf(
        str(item.data.acceptedAt) ||
          str(item.data.approvedAt) ||
          item.updatedAt ||
          item.createdAt,
      );
      if (m === month) approvedProposalTargets.add(key);
    }
  }

  // Real non-Lab paying clients + actual new MRR in `month` (zero double counting)
  const newPayingClientIds = new Set<string>();
  const newRetainerClientIds = new Set<string>();
  let newMonthlyRecurringInr = 0;

  for (const bundle of nonLabClients) {
    const retainers = bundle.allItems.filter((i) => i.kind === "retainer");
    const activeRecurringRetainers = retainers.filter(
      (r) =>
        (r.status === "active" || r.status === "renewal_due") &&
        normalizeRetainerMrrInr(r, usdToInrRate) > 0,
    );

    if (activeRecurringRetainers.length > 0) {
      // Earliest recurring retainer start month determines if client is "new" in `month`
      let earliestMonth = "";
      let monthNewMrr = 0;
      for (const r of activeRecurringRetainers) {
        const startM = monthOf(str(r.data.startDate) || r.createdAt);
        if (startM && (!earliestMonth || startM < earliestMonth)) {
          earliestMonth = startM;
        }
        if (startM === month) {
          monthNewMrr += normalizeRetainerMrrInr(r, usdToInrRate);
        }
      }
      if (earliestMonth === month) {
        newPayingClientIds.add(bundle.clientId);
      }
      if (monthNewMrr > 0) {
        newRetainerClientIds.add(bundle.clientId);
        newMonthlyRecurringInr += monthNewMrr;
      }
    } else {
      // Fallback ONLY when client has no active recurring retainer: first completed payment
      const completedPayments = bundle.allItems.filter(
        (i) => i.kind === "payment" && i.status === "completed",
      );
      if (completedPayments.length > 0) {
        let earliestPayMonth = "";
        for (const p of completedPayments) {
          const payM = monthOf(str(p.data.receivedAt) || p.createdAt);
          if (payM && (!earliestPayMonth || payM < earliestPayMonth)) {
            earliestPayMonth = payM;
          }
        }
        if (earliestPayMonth === month) {
          newPayingClientIds.add(bundle.clientId);
        }
      } else {
        // Legacy campaign paid target fallback ONLY when client has neither retainers nor payments
        let earliestPaidIntroMonth = "";
        for (const t of bundle.campaign.targets) {
          if (t.feeStatus === "Paid" && t.introduced) {
            const introM = monthOf(t.introduced);
            if (introM && (!earliestPaidIntroMonth || introM < earliestPaidIntroMonth)) {
              earliestPaidIntroMonth = introM;
            }
          }
        }
        if (earliestPaidIntroMonth === month) {
          newPayingClientIds.add(bundle.clientId);
        }
      }
    }
  }

  const avgRetainerInr =
    newRetainerClientIds.size > 0
      ? Math.round(newMonthlyRecurringInr / newRetainerClientIds.size)
      : null;

  return {
    qualifiedProspects: qualifiedTargets.size,
    audits: auditTargets.size,
    auditsApproved: approvedAuditTargets.size,
    heldMeetings: heldMeetingTargets.size,
    heldMeetingsTotal,
    proposals: approvedProposalTargets.size,
    newPayingClients: newPayingClientIds.size,
    newRetainerClients: newRetainerClientIds.size,
    newMonthlyRecurringInr,
    avgRetainerInr,
  };
}

function buildGoalRows(
  goals: FounderMonthlyGoals,
  actuals: LabMonthActuals,
  month: string,
): GoalVsActualRow[] {
  const makeRow = (
    key: keyof FounderMonthlyGoals,
    label: string,
    unit: "count" | "inr",
    goal: number,
    actual: number | null,
    evidence: string,
    actionSection: string,
  ): GoalVsActualRow => {
    if (actual === null) {
      return {
        key,
        label,
        unit,
        goal,
        actual: null,
        attainmentPct: null,
        gap: null,
        status: "no_data",
        evidence,
        actionSection,
      };
    }
    const attainmentPct = goal > 0 ? round1((actual / goal) * 100) : actual > 0 ? 100 : 0;
    const gap = actual - goal;
    const status: GoalVsActualRow["status"] =
      goal === 0
        ? "on_track"
        : attainmentPct >= 80
          ? "on_track"
          : attainmentPct >= 45
            ? "behind"
            : "at_risk";
    return {
      key,
      label,
      unit,
      goal,
      actual,
      attainmentPct,
      gap,
      status,
      evidence,
      actionSection,
    };
  };

  return [
    makeRow(
      "qualifiedProspects",
      "Qualified prospects",
      "count",
      goals.qualifiedProspects,
      actuals.qualifiedProspects,
      `${actuals.qualifiedProspects} distinct Growth Lab targets marked qualified in ${month}.`,
      "acquisition",
    ),
    makeRow(
      "audits",
      "Growth audits",
      "count",
      goals.audits,
      actuals.audits,
      `${actuals.audits} distinct Lab target audits in ${month} (${actuals.auditsApproved} approved).`,
      "audits",
    ),
    makeRow(
      "heldMeetings",
      "Held meetings",
      "count",
      goals.heldMeetings,
      actuals.heldMeetings,
      `${actuals.heldMeetings} distinct Lab prospects with held meetings in ${month} (${actuals.heldMeetingsTotal} total held).`,
      "sales",
    ),
    makeRow(
      "proposals",
      "Approved proposals",
      "count",
      goals.proposals,
      actuals.proposals,
      `${actuals.proposals} distinct Lab targets with approved/accepted pricing or proposals in ${month}.`,
      "pricing",
    ),
    makeRow(
      "newPayingClients",
      "New paying clients",
      "count",
      goals.newPayingClients,
      actuals.newPayingClients,
      `${actuals.newPayingClients} non-Lab clients started paying in ${month} (${actuals.newRetainerClients} with active retainers).`,
      "revenue",
    ),
    makeRow(
      "avgRetainerInr",
      "Average retainer (INR)",
      "inr",
      goals.avgRetainerInr,
      actuals.avgRetainerInr,
      actuals.avgRetainerInr !== null
        ? `Measured across ${actuals.newRetainerClients} non-Lab client(s) with recurring retainers started in ${month}.`
        : `No new non-Lab recurring retainers started in ${month} yet.`,
      "pricing",
    ),
    makeRow(
      "newMonthlyRecurringInr",
      "New monthly recurring (INR)",
      "inr",
      goals.newMonthlyRecurringInr,
      actuals.newMonthlyRecurringInr,
      `Actual monthly-normalized recurring retainers started on non-Lab clients in ${month} (excludes Lab & one-off payments).`,
      "revenue",
    ),
  ];
}

// ============================================================================
// Staffing & Cost What-If Simulator (Pure & Deterministic)
// ============================================================================

function runStaffingSimulation(
  baseline: {
    managedClients: number;
    assistedClients: number;
    activeManagers: number;
    mrrInr: number;
  },
  assumptions: FounderAssumptions,
  input: StaffingSimulationInput,
): StaffingSimulationResult {
  const managedRetainerInr =
    input.managedRetainerInr ?? assumptions.managedRetainerDefaultInr;
  const assistedRetainerInr =
    input.assistedRetainerInr ?? assumptions.assistedRetainerDefaultInr;
  const managerSalaryInr =
    input.managerSalaryInr ?? assumptions.managerMonthlySalaryInr;
  const fixedOverheadDeltaInr = input.fixedOverheadDeltaInr ?? 0;
  const aiToolCostPerClientInr =
    input.aiToolCostPerClientInr ?? assumptions.aiToolCostPerClientInr;

  const baseReqHours = round1(
    baseline.managedClients * assumptions.managedHoursPerClient +
      baseline.assistedClients * assumptions.assistedHoursPerClient,
  );
  const baseCapHours =
    baseline.activeManagers * assumptions.managerMonthlyCapacityHours;
  const baseUtilPct =
    baseCapHours > 0 ? round1((baseReqHours / baseCapHours) * 100) : null;

  const projManaged = baseline.managedClients + input.deltaManagedClients;
  const projAssisted = baseline.assistedClients + input.deltaAssistedClients;
  const projTotalClients = projManaged + projAssisted;
  const projManagers = Math.max(0, baseline.activeManagers + input.deltaManagers);

  const incrementalMrrInr =
    input.deltaManagedClients * managedRetainerInr +
    input.deltaAssistedClients * assistedRetainerInr;
  const projMrrInr = baseline.mrrInr + incrementalMrrInr;
  const projArrInr = projMrrInr * 12;

  const projReqHours = round1(
    projManaged * assumptions.managedHoursPerClient +
      projAssisted * assumptions.assistedHoursPerClient,
  );
  const projCapHours = projManagers * assumptions.managerMonthlyCapacityHours;
  const projUtilPct =
    projCapHours > 0 ? round1((projReqHours / projCapHours) * 100) : null;

  const safeHoursPerManager = Math.max(
    1,
    Math.floor(assumptions.managerMonthlyCapacityHours * 0.85),
  );
  const requiredManagersAt85 =
    projReqHours > 0 ? Math.ceil(projReqHours / safeHoursPerManager) : 0;
  const recommendedAdditionalHires = Math.max(
    0,
    requiredManagersAt85 - projManagers,
  );

  const payrollCostInr = projManagers * managerSalaryInr;
  const aiToolCostInr = projTotalClients * aiToolCostPerClientInr;
  const fixedOverheadInr = Math.max(
    0,
    assumptions.agencyFixedOverheadInr + fixedOverheadDeltaInr,
  );
  const totalOperatingCostInr = payrollCostInr + aiToolCostInr + fixedOverheadInr;
  const operatingProfitInr = projMrrInr - totalOperatingCostInr;
  const operatingMarginPct =
    projMrrInr > 0 ? round1((operatingProfitInr / projMrrInr) * 100) : null;

  let marginStatus: StaffingSimulationResult["projected"]["marginStatus"] =
    "no_revenue";
  if (operatingMarginPct !== null) {
    if (operatingMarginPct >= assumptions.targetGrossMarginPct) {
      marginStatus = "above_target";
    } else if (operatingMarginPct >= assumptions.floorGrossMarginPct) {
      marginStatus = "above_floor";
    } else {
      marginStatus = "below_floor";
    }
  }

  const avgRetainerRef =
    managedRetainerInr > 0 || assistedRetainerInr > 0
      ? Math.round((managedRetainerInr + assistedRetainerInr) / 2)
      : DEFAULT_FOUNDER_GOALS.avgRetainerInr;
  const netContributionPerAvgClient = Math.max(
    0,
    avgRetainerRef - aiToolCostPerClientInr,
  );
  const breakEvenNewClientsAtAvgRetainer =
    operatingProfitInr >= 0
      ? 0
      : netContributionPerAvgClient > 0
        ? Math.ceil(Math.abs(operatingProfitInr) / netContributionPerAvgClient)
        : null;

  return {
    inputs: {
      deltaManagedClients: input.deltaManagedClients,
      deltaAssistedClients: input.deltaAssistedClients,
      deltaManagers: input.deltaManagers,
      managedRetainerInr,
      assistedRetainerInr,
      managerSalaryInr,
      fixedOverheadDeltaInr,
      aiToolCostPerClientInr,
    },
    baseline: {
      managedClients: baseline.managedClients,
      assistedClients: baseline.assistedClients,
      activeManagers: baseline.activeManagers,
      mrrInr: baseline.mrrInr,
      requiredHours: baseReqHours,
      capacityHours: baseCapHours,
      utilizationPct: baseUtilPct,
    },
    projected: {
      managedClients: projManaged,
      assistedClients: projAssisted,
      totalClients: projTotalClients,
      activeManagers: projManagers,
      mrrInr: projMrrInr,
      arrInr: projArrInr,
      incrementalMrrInr,
      requiredHours: projReqHours,
      capacityHours: projCapHours,
      utilizationPct: projUtilPct,
      recommendedAdditionalHires,
      payrollCostInr,
      aiToolCostInr,
      fixedOverheadInr,
      totalOperatingCostInr,
      operatingProfitInr,
      operatingMarginPct,
      marginStatus,
      breakEvenNewClientsAtAvgRetainer,
    },
  };
}

// ============================================================================
// Core Portfolio + Lab Aggregator
// ============================================================================

function computeFounderSummary(
  ctx: Context,
  labId: string,
  requestedMonth?: string,
): FounderSummaryResult {
  const now = new Date();
  const today = todayIsoDate(now);
  const thirtyDaysAgo = addDaysIso(today, -30);
  const month = requestedMonth || currentMonthUtc(now);
  const assumptions = readFounderAssumptions();
  const storedGoals = readStoredGoals();
  const isMonthOverride = Object.prototype.hasOwnProperty.call(
    storedGoals.overrides,
    month,
  );
  const effectiveGoals = isMonthOverride
    ? storedGoals.overrides[month]
    : storedGoals.defaultGoals;

  const portfolioData = loadCampaignPortfolio();
  const usageByClient = queryMeteredUsageByClient(assumptions.usdToInrRate);
  const allManagers = listManagerCodes();
  const activeManagers = allManagers.filter(
    (m) =>
      !m.revoked &&
      !(m.expiresAt && Date.parse(m.expiresAt) <= now.getTime()),
  );
  const activeManagerMap = new Map(activeManagers.map((m) => [m.id, m]));

  // Separate Growth Lab strictly from real client portfolio
  const labCampaign =
    (portfolioData.portfolio[labId] as Campaign | undefined) ?? ctx.campaign;
  const labName = campaignDisplayName(labCampaign);
  const labItems = filterItemsForRole(items(labId), ctx.role);

  const nonLabClients: NonLabClientBundle[] = [];
  for (const meta of portfolioData.clients ?? []) {
    if (meta.id === labId) continue;
    const camp = portfolioData.portfolio[meta.id] as Campaign | undefined;
    if (!camp || !("targets" in camp)) continue;
    const svc = service(meta.id);
    const assignedValid = svc.managerIds.filter((id) =>
      activeManagerMap.has(id),
    );
    nonLabClients.push({
      clientId: meta.id,
      clientName: campaignDisplayName(camp),
      campaign: camp,
      mode: svc.mode,
      assignedManagerIds: assignedValid,
      allItems: filterItemsForRole(items(meta.id), ctx.role),
    });
  }

  // --------------------------------------------------------------------------
  // 1. Growth Lab Monthly Goals vs Measured Actuals + 6-Month Trend
  // --------------------------------------------------------------------------
  const currentMonthActuals = computeLabMonthMetrics(
    month,
    labItems,
    nonLabClients,
    assumptions.usdToInrRate,
  );
  const goalRows = buildGoalRows(effectiveGoals, currentMonthActuals, month);

  const trend: MonthlyLabTrendPoint[] = [];
  for (let offset = -5; offset <= 0; offset++) {
    const m = shiftMonth(month, offset);
    const stats =
      m === month
        ? currentMonthActuals
        : computeLabMonthMetrics(m, labItems, nonLabClients, assumptions.usdToInrRate);
    trend.push({
      month: m,
      qualifiedProspects: stats.qualifiedProspects,
      audits: stats.audits,
      heldMeetings: stats.heldMeetings,
      proposals: stats.proposals,
      newPayingClients: stats.newPayingClients,
      newMonthlyRecurringInr: stats.newMonthlyRecurringInr,
    });
  }

  // Lab snapshot & Lab acquisition costs (separated from client delivery costs)
  let labDirectExpensesInr = 0;
  let labLaborCostInr = 0;
  for (const exp of labItems) {
    if (exp.kind !== "expense") continue;
    const amt = Math.round(num(exp.data.amount, 0));
    if (str(exp.data.category, "other") === "time") labLaborCostInr += amt;
    else labDirectExpensesInr += amt;
  }
  const labMeteredUsageInr = usageByClient.get(labId)?.costInr ?? 0;
  const launchFounderSpentInr = Math.max(
    0,
    Math.round(num(portfolioData.portfolio.launch?.founderSpent, 0)),
  );
  const totalLabAcquisitionCostInr =
    labDirectExpensesInr +
    labLaborCostInr +
    labMeteredUsageInr +
    launchFounderSpentInr;

  const labAudits = labItems.filter(
    (i) => i.kind === "growth_audit" && i.status !== "archived",
  );
  const labMeetingsHeld = labItems.filter(
    (i) => i.kind === "meeting" && i.status === "held",
  );
  const labPricingItems = labItems.filter((i) => i.kind === "pricing");
  const labDeals = labItems.filter((i) => i.kind === "deal");

  const nonLabClientIdSet = new Set(nonLabClients.map((c) => c.clientId));
  let pricingDraftCount = 0;
  let pricingApprovedCount = 0;
  let pricingAcceptedCount = 0;
  let pendingConversionsCount = 0;

  // Dedupe open Lab pricing per targetId (latest updated wins) for new pipeline
  const openPricingByTarget = new Map<string, Item>();
  for (const p of labPricingItems) {
    if (p.status === "draft") pricingDraftCount += 1;
    else if (p.status === "approved") pricingApprovedCount += 1;
    else if (p.status === "accepted") {
      pricingAcceptedCount += 1;
      const convertedId = str(p.data.convertedClientId).trim();
      const retainerId = str(p.data.retainerId).trim();
      if (!convertedId || !nonLabClientIdSet.has(convertedId) || !retainerId) {
        pendingConversionsCount += 1;
      }
    }
    if (p.status === "draft" || p.status === "approved") {
      const key = p.targetId || p.id;
      const prev = openPricingByTarget.get(key);
      if (!prev || p.updatedAt > prev.updatedAt) {
        openPricingByTarget.set(key, p);
      }
    }
  }

  let openPricingMonthlyInr = 0;
  for (const p of openPricingByTarget.values()) {
    openPricingMonthlyInr += Math.max(0, Math.round(num(p.data.monthlyInr, 0)));
  }
  const openPricingAnnualizedInr = openPricingMonthlyInr * 12;

  const STAGE_WEIGHTS: Record<string, number> = {
    qualified: 0.2,
    meeting: 0.35,
    rfq: 0.55,
    proposal: 0.7,
  };
  let openDealsCount = 0;
  let openDealsValueInr = 0;
  let weightedDealsValueInr = 0;
  let overlapExcludedCount = 0;
  let nonOverlappingDealsValueInr = 0;
  for (const d of labDeals) {
    const st = d.status.toLowerCase();
    if (st === "won" || st === "lost") continue;
    openDealsCount += 1;
    const val = Math.max(0, Math.round(num(d.data.value, 0)));
    openDealsValueInr += val;
    weightedDealsValueInr += Math.round(val * (STAGE_WEIGHTS[st] ?? 0.25));
    if (d.targetId && openPricingByTarget.has(d.targetId)) {
      overlapExcludedCount += 1;
    } else {
      nonOverlappingDealsValueInr += val;
    }
  }

  const labSnapshot: LabSnapshot = {
    targetsTotal: labCampaign.targets.filter((t) => t.review !== "Excluded").length,
    qualifiedAllTime: new Set([
      ...labItems
        .filter((i) => i.kind === "acquisition" && i.status === "qualified")
        .map((i) => i.targetId || i.id),
      ...labCampaign.targets.filter(qualified).map((t) => t.id),
    ]).size,
    auditsTotal: labAudits.length,
    auditsApproved: labAudits.filter((i) => i.status === "approved").length,
    meetingsHeldAllTime: labMeetingsHeld.length,
    pricingDraftCount,
    pricingApprovedCount,
    pricingAcceptedCount,
    pendingConversionsCount,
    labDirectExpensesInr,
    labLaborCostInr,
    labMeteredUsageInr,
    launchFounderSpentInr,
    totalLabAcquisitionCostInr,
  };

  // --------------------------------------------------------------------------
  // 2. Portfolio Finance, Renewals, Aging, Concentration, Profitability & Health
  // --------------------------------------------------------------------------
  let mrrInr = 0;
  let managedMrrInr = 0;
  let assistedMrrInr = 0;
  let managedClientsCount = 0;
  let assistedClientsCount = 0;
  let activeRetainersCount = 0;
  let pausedRetainersCount = 0;
  let payingClientCount = 0;

  let accrualRevenueInr = 0;
  let cashCollectedInr = 0;
  let clientDirectExpensesInr = 0;
  let clientLaborCostInr = 0;
  let clientMeteredUsageInr = 0;

  const renewalItems: RenewalRow[] = [];
  let renewalsOverdueCount = 0;
  let renewalsOverdueMrrInr = 0;
  let renewalsDue30dCount = 0;
  let renewalsDue30dMrrInr = 0;
  let renewalsDue60dCount = 0;
  let renewalsDue60dMrrInr = 0;
  let renewalsDue90dCount = 0;
  let renewalsDue90dMrrInr = 0;

  let totalOutstandingInr = 0;
  let totalOverdueInr = 0;
  const agingBuckets = {
    currentInr: 0,
    d1_30Inr: 0,
    d31_60Inr: 0,
    d61_90Inr: 0,
    d90PlusInr: 0,
  };
  const overdueInvoices: OverdueInvoiceRow[] = [];

  const cancelledTenuresMonths: number[] = [];
  const clientProfitRows: ClientProfitRow[] = [];
  const clientHealthRows: ClientHealthRow[] = [];
  const clientMrrForConcentration: Array<{
    clientId: string;
    clientName: string;
    mrrInr: number;
  }> = [];

  // Manager accumulators (zero double counting via fractional attribution 1/k)
  type MgrAccum = {
    managerId: string;
    label: string;
    unassignedPool: boolean;
    assignedClientIds: string[];
    managedShare: number;
    assistedShare: number;
    mrrInr: number;
    accrualRevenueInr: number;
    cashCollectedInr: number;
    deliveryCostInr: number;
    loggedHours30d: number;
    openTasksCount: number;
    pendingApprovalsCount: number;
  };
  const mgrAccum = new Map<string, MgrAccum>();
  for (const m of activeManagers) {
    mgrAccum.set(m.id, {
      managerId: m.id,
      label: m.label,
      unassignedPool: false,
      assignedClientIds: [],
      managedShare: 0,
      assistedShare: 0,
      mrrInr: 0,
      accrualRevenueInr: 0,
      cashCollectedInr: 0,
      deliveryCostInr: 0,
      loggedHours30d: 0,
      openTasksCount: 0,
      pendingApprovalsCount: 0,
    });
  }
  const unassignedAccum: MgrAccum = {
    managerId: "__unassigned__",
    label: "Unassigned / Shared Pool",
    unassignedPool: true,
    assignedClientIds: [],
    managedShare: 0,
    assistedShare: 0,
    mrrInr: 0,
    accrualRevenueInr: 0,
    cashCollectedInr: 0,
    deliveryCostInr: 0,
    loggedHours30d: 0,
    openTasksCount: 0,
    pendingApprovalsCount: 0,
  };

  for (const bundle of nonLabClients) {
    const { clientId, clientName, campaign, mode, assignedManagerIds, allItems } =
      bundle;
    if (mode === "managed") managedClientsCount += 1;
    else assistedClientsCount += 1;

    const assignedManagerLabels = assignedManagerIds.map(
      (id) => activeManagerMap.get(id)?.label || id,
    );

    // Retainers & Renewals
    const retainers = allItems.filter((i) => i.kind === "retainer");
    let clientMrr = 0;
    let clientIncludedHours = 0;
    let soonestRenewalDays: number | null = null;
    let hasPausedOrCancelledRetainer = false;
    let hasActiveOrRenewalDueRetainer = false;

    for (const r of retainers) {
      if (r.status === "paused") {
        pausedRetainersCount += 1;
        hasPausedOrCancelledRetainer = true;
      } else if (r.status === "cancelled") {
        hasPausedOrCancelledRetainer = true;
        const start = str(r.data.startDate) || r.createdAt.slice(0, 10);
        const end = r.updatedAt.slice(0, 10);
        const days = diffDaysIso(start, end);
        if (days !== null && days >= 15) {
          cancelledTenuresMonths.push(Math.max(1, round1(days / 30)));
        }
      }

      if (r.status === "active" || r.status === "renewal_due") {
        hasActiveOrRenewalDueRetainer = true;
        activeRetainersCount += 1;
        const rMrr = normalizeRetainerMrrInr(r, assumptions.usdToInrRate);
        clientMrr += rMrr;
        clientIncludedHours += Math.max(0, num(r.data.includedHours, 0));

        const renewalDate = str(r.data.renewalDate, r.due).slice(0, 10);
        const daysRem = renewalDate ? diffDaysIso(today, renewalDate) : null;
        if (
          daysRem !== null &&
          (soonestRenewalDays === null || daysRem < soonestRenewalDays)
        ) {
          soonestRenewalDays = daysRem;
        }
        if (rMrr > 0 || renewalDate) {
          renewalItems.push({
            clientId,
            clientName,
            retainerId: r.id,
            title: r.title,
            status: r.status,
            cadence: str(r.data.cadence, "monthly"),
            mrrInr: rMrr,
            renewalDate,
            daysRemaining: daysRem,
          });
          if (r.status === "renewal_due" || (daysRem !== null && daysRem < 0)) {
            renewalsOverdueCount += 1;
            renewalsOverdueMrrInr += rMrr;
          } else if (daysRem !== null && daysRem <= 30) {
            renewalsDue30dCount += 1;
            renewalsDue30dMrrInr += rMrr;
          } else if (daysRem !== null && daysRem <= 60) {
            renewalsDue60dCount += 1;
            renewalsDue60dMrrInr += rMrr;
          } else if (daysRem !== null && daysRem <= 90) {
            renewalsDue90dCount += 1;
            renewalsDue90dMrrInr += rMrr;
          }
        }
      }
    }

    mrrInr += clientMrr;
    if (mode === "managed") managedMrrInr += clientMrr;
    else assistedMrrInr += clientMrr;
    if (clientMrr > 0) {
      clientMrrForConcentration.push({ clientId, clientName, mrrInr: clientMrr });
    }

    // Invoices & Aging (no double counting with retainers or legacy campaign fees)
    const invoices = allItems.filter((i) => i.kind === "invoice");
    let clientInvoicedInr = 0;
    let clientOverdueInr = 0;
    let maxInvoiceDaysOverdue = 0;
    let hasNonDraftInvoice = false;

    for (const inv of invoices) {
      if (inv.status === "void" || inv.status === "draft") continue;
      hasNonDraftInvoice = true;
      const currency = str(inv.data.currency, "INR");
      const totalAmt = inrAmount(
        num(inv.data.amount, 0),
        currency,
        assumptions.usdToInrRate,
      );
      const paidAmt = inrAmount(
        num(inv.data.paidAmount, 0),
        currency,
        assumptions.usdToInrRate,
      );
      const balance = Math.max(0, totalAmt - paidAmt);
      clientInvoicedInr += totalAmt;

      if (balance > 0) {
        totalOutstandingInr += balance;
        const dueDate = str(inv.data.dueDate, inv.due).slice(0, 10);
        const daysOverdue =
          dueDate && dueDate < today ? (diffDaysIso(dueDate, today) ?? 0) : 0;

        if (daysOverdue > 0 || inv.status === "overdue") {
          const effectiveDays = Math.max(1, daysOverdue);
          clientOverdueInr += balance;
          totalOverdueInr += balance;
          if (effectiveDays > maxInvoiceDaysOverdue) {
            maxInvoiceDaysOverdue = effectiveDays;
          }
          if (effectiveDays <= 30) agingBuckets.d1_30Inr += balance;
          else if (effectiveDays <= 60) agingBuckets.d31_60Inr += balance;
          else if (effectiveDays <= 90) agingBuckets.d61_90Inr += balance;
          else agingBuckets.d90PlusInr += balance;

          overdueInvoices.push({
            clientId,
            clientName,
            invoiceId: inv.id,
            invoiceNumber: str(inv.data.invoiceNumber, inv.id.slice(0, 8)),
            title: inv.title,
            dueDate: dueDate || "Unspecified",
            daysOverdue: effectiveDays,
            balanceInr: balance,
            status: inv.status,
          });
        } else {
          agingBuckets.currentInr += balance;
        }
      }
    }

    // Payments (completed cash collected)
    const completedPayments = allItems.filter(
      (i) => i.kind === "payment" && i.status === "completed",
    );
    let clientPaymentsInr = 0;
    for (const pay of completedPayments) {
      clientPaymentsInr += inrAmount(
        num(pay.data.amount, 0),
        str(pay.data.currency, "INR"),
        assumptions.usdToInrRate,
      );
    }

    const campFin = campaignFinancials(campaign);
    let clientAccrualRev = clientInvoicedInr;
    let revenueSource: ClientProfitRow["revenueSource"] = "invoices";
    if (!hasNonDraftInvoice) {
      const legacyInvoiced = (campFin.invoicedInr ?? 0) + campaign.advance;
      if (legacyInvoiced > 0) {
        clientAccrualRev = legacyInvoiced;
        revenueSource = "legacy_campaign";
      } else {
        revenueSource = "none";
      }
    }
    const clientCashRev =
      completedPayments.length > 0
        ? clientPaymentsInr
        : (campFin.paidInr ?? 0) + campaign.advance;

    if (clientMrr > 0 || clientCashRev > 0) {
      payingClientCount += 1;
    }

    // Client Delivery Costs (Expenses + Time + Metered Usage)
    let cDirectExp = 0;
    let cLaborCost = 0;
    let cLoggedHours = 0;
    let cLoggedHours30d = 0;
    for (const exp of allItems) {
      if (exp.kind !== "expense") continue;
      const amt = Math.round(num(exp.data.amount, 0));
      const expDate = str(exp.data.date, exp.due || exp.createdAt).slice(0, 10);
      if (str(exp.data.category, "other") === "time") {
        cLaborCost += amt;
        const hrs = Math.max(0, num(exp.data.hours, 0));
        cLoggedHours += hrs;
        if (expDate >= thirtyDaysAgo) cLoggedHours30d += hrs;
      } else {
        cDirectExp += amt;
      }
    }
    const cUsageInr = usageByClient.get(clientId)?.costInr ?? 0;
    const cTotalCost = cDirectExp + cLaborCost + cUsageInr;

    accrualRevenueInr += clientAccrualRev;
    cashCollectedInr += clientCashRev;
    clientDirectExpensesInr += cDirectExp;
    clientLaborCostInr += cLaborCost;
    clientMeteredUsageInr += cUsageInr;

    const cAccrualProfit = clientAccrualRev - cTotalCost;
    const cCashProfit = clientCashRev - cTotalCost;
    const cGrossMargin =
      clientAccrualRev > 0
        ? round1((cAccrualProfit / clientAccrualRev) * 100)
        : null;
    const cEffHourly =
      cLoggedHours > 0 ? Math.round(clientAccrualRev / cLoggedHours) : null;

    clientProfitRows.push({
      clientId,
      clientName,
      mode,
      assignedManagers: assignedManagerLabels,
      mrrInr: clientMrr,
      accrualRevenueInr: clientAccrualRev,
      cashCollectedInr: clientCashRev,
      overdueInr: clientOverdueInr,
      directExpensesInr: cDirectExp,
      laborCostInr: cLaborCost,
      meteredUsageInr: cUsageInr,
      totalTrackedCostInr: cTotalCost,
      loggedHours: round2(cLoggedHours),
      accrualProfitInr: cAccrualProfit,
      cashProfitInr: cCashProfit,
      grossMarginPct: cGrossMargin,
      effectiveHourlyRateInr: cEffHourly,
      revenueSource,
    });

    // ------------------------------------------------------------------------
    // Client Health Scoring (SLA, Activity, Satisfaction, Renewal, Delivery)
    // ------------------------------------------------------------------------
    const openTasks = allItems.filter(
      (i) => i.kind === "task" && i.status === "open",
    );
    const overdueTasks = openTasks.filter(
      (t) => Boolean(t.due) && t.due.slice(0, 10) < today,
    );
    const openClientTasks = openTasks.filter(
      (t) => str(t.data.owner, "staff") === "client",
    );
    const stalledClientTasks = openClientTasks.filter((t) => {
      if (t.due && t.due.slice(0, 10) < today) return true;
      const age = diffDaysIso(t.createdAt, today);
      return age !== null && age > 14;
    });

    const clientApprovals = allItems.filter(isClientFacingApproval);
    const pendingApprovals = clientApprovals.filter(
      (a) => a.status === "pending",
    );
    const pendingApprovalsOverSla = pendingApprovals.filter((a) => {
      if (a.due && a.due.slice(0, 10) < today) return true;
      const age = diffDaysIso(a.createdAt, today);
      return age !== null && age > assumptions.approvalSlaDays;
    });
    const approvalsApproved = clientApprovals.filter(
      (a) => a.status === "approved",
    ).length;
    const approvalsRejected = clientApprovals.filter(
      (a) => a.status === "rejected",
    ).length;

    // Unanswered inbound replies > replySlaDays
    const messages = allItems.filter((i) => i.kind === "message");
    const messagesByTarget = new Map<string, Item[]>();
    for (const m of messages) {
      if (!m.targetId) continue;
      const arr = messagesByTarget.get(m.targetId) ?? [];
      arr.push(m);
      messagesByTarget.set(m.targetId, arr);
    }
    let unansweredRepliesOverSla = 0;
    for (const m of messages) {
      if (
        m.status !== "received" ||
        NON_HUMAN_INTENTS[str(m.data.intent).toLowerCase()] === true
      ) {
        continue;
      }
      const siblings = m.targetId ? (messagesByTarget.get(m.targetId) ?? []) : [];
      const responded = siblings.some(
        (other) =>
          (other.status === "sent" || other.status === "draft") &&
          other.createdAt > m.createdAt,
      );
      if (responded) continue;
      const age = diffDaysIso(m.createdAt, today);
      if (age !== null && age > assumptions.replySlaDays) {
        unansweredRepliesOverSla += 1;
      }
    }

    // Recent 30-day activity
    let activity30dCount = 0;
    for (const it of allItems) {
      if (
        (ACTIVITY_ITEM_KINDS[it.kind] === true ||
          (it.kind === "task" && it.status === "done")) &&
        it.updatedAt.slice(0, 10) >= thirtyDaysAgo
      ) {
        activity30dCount += 1;
      }
    }

    // Client portal feedback & explicit founder check-ins
    let clientFeedbackCount = 0;
    for (const it of allItems) {
      if (
        it.kind === "approval" ||
        it.kind === "task" ||
        it.kind === "report"
      ) {
        const fb = extractFeedback(it.data).filter((e) => e.role === "client");
        clientFeedbackCount += fb.length;
      }
    }
    const checkins = allItems
      .filter((i) => i.kind === "founder_checkin")
      .sort((a, b) =>
        str(b.data.date, b.createdAt).localeCompare(
          str(a.data.date, a.createdAt),
        ),
      );
    const latestCheckin = checkins[0] ?? null;
    const latestCheckinScore = latestCheckin
      ? clamp(Math.round(num(latestCheckin.data.score, 0)), 1, 5)
      : null;
    const latestCheckinNote = latestCheckin ? str(latestCheckin.data.note) : "";
    const latestCheckinAt = latestCheckin
      ? str(latestCheckin.data.date, latestCheckin.createdAt.slice(0, 10))
      : "";

    // Published reports & approved knowledge / DNA
    const publishedReports = allItems
      .filter((i) => i.kind === "report" && i.status === "published")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const daysSinceLastReport =
      publishedReports.length > 0
        ? diffDaysIso(publishedReports[0].updatedAt, today)
        : null;
    const approvedContextCount = allItems.filter(
      (i) =>
        (i.kind === "knowledge" ||
          i.kind === "passport" ||
          i.kind === "business_dna") &&
        i.status === "approved",
    ).length;
    const publishedCaseStudies = allItems.filter(
      (i) => i.kind === "case_study" && i.status === "published",
    ).length;
    const wonDeals = allItems.filter(
      (i) => i.kind === "deal" && i.status === "won",
    );
    const openPipelineInr = allItems
      .filter(
        (i) => i.kind === "deal" && i.status !== "won" && i.status !== "lost",
      )
      .reduce((acc, d) => acc + Math.max(0, Math.round(num(d.data.value, 0))), 0);

    // 5 Sub-scores (0-20 each -> 0-100 total)
    const evidence: string[] = [];

    const slaPenalty =
      Math.min(12, overdueTasks.length * 5) +
      Math.min(8, pendingApprovalsOverSla.length * 4) +
      Math.min(10, unansweredRepliesOverSla * 5);
    const slaScore = clamp(20 - slaPenalty, 0, 20);
    if (overdueTasks.length > 0) {
      evidence.push(`${overdueTasks.length} overdue open task(s).`);
    }
    if (pendingApprovalsOverSla.length > 0) {
      evidence.push(
        `${pendingApprovalsOverSla.length} client approval(s) exceeding ${assumptions.approvalSlaDays}d SLA.`,
      );
    }
    if (unansweredRepliesOverSla > 0) {
      evidence.push(
        `${unansweredRepliesOverSla} unanswered inbound reply(s) past ${assumptions.replySlaDays}d SLA.`,
      );
    }

    const gatesComplete =
      campaign.audienceApproved &&
      campaign.termsApproved &&
      campaign.copyApproved;
    let activityScore = 4;
    if (activity30dCount >= 15) activityScore = 20;
    else if (activity30dCount >= 6) activityScore = 16;
    else if (activity30dCount >= 1) activityScore = 12;
    else activityScore = gatesComplete ? 4 : 8;
    if (activity30dCount === 0) {
      evidence.push("No GTM messages, meetings, deals, or reports in last 30 days.");
    } else {
      evidence.push(`${activity30dCount} GTM activity event(s) in last 30 days.`);
    }

    let satisfactionScore = 14;
    const totalApprovalDecisions = approvalsApproved + approvalsRejected;
    const rejectionRate =
      totalApprovalDecisions > 0
        ? approvalsRejected / totalApprovalDecisions
        : 0;
    if (latestCheckinScore !== null) {
      satisfactionScore = clamp(
        latestCheckinScore * 4 - (rejectionRate > 0.3 ? 4 : 0),
        0,
        20,
      );
      evidence.push(
        `Latest check-in rated ${latestCheckinScore}/5 (${latestCheckinAt}).`,
      );
    } else if (totalApprovalDecisions > 0) {
      satisfactionScore = clamp(
        Math.round(20 * (approvalsApproved / totalApprovalDecisions)),
        approvalsRejected === 1 && approvalsApproved === 0 ? 6 : 2,
        20,
      );
      evidence.push(
        `Approval acceptance: ${approvalsApproved}/${totalApprovalDecisions} approved.`,
      );
    } else if (clientFeedbackCount > 0) {
      satisfactionScore = 16;
      evidence.push(`${clientFeedbackCount} client portal feedback entry(s).`);
    } else {
      evidence.push("No client check-ins or approval decisions yet (neutral baseline).");
    }

    let renewalBillingScore = 20;
    if (clientOverdueInr > 0) {
      renewalBillingScore -= maxInvoiceDaysOverdue > 30 ? 10 : 6;
      evidence.push(
        `₹${clientOverdueInr.toLocaleString("en-IN")} overdue across invoices (max ${maxInvoiceDaysOverdue}d).`,
      );
    }
    if (hasPausedOrCancelledRetainer && !hasActiveOrRenewalDueRetainer) {
      renewalBillingScore -= 10;
      evidence.push("Retainer is paused or cancelled.");
    }
    if (soonestRenewalDays !== null && soonestRenewalDays <= 30) {
      const noRecentReport =
        daysSinceLastReport === null || daysSinceLastReport > 30;
      renewalBillingScore -= noRecentReport ? 8 : 4;
      evidence.push(
        soonestRenewalDays < 0
          ? `Retainer renewal overdue by ${Math.abs(soonestRenewalDays)}d.`
          : `Retainer renewal due in ${soonestRenewalDays}d.`,
      );
    }
    renewalBillingScore = clamp(renewalBillingScore, 0, 20);

    let deliveryScore = 20;
    if (approvedContextCount === 0) {
      deliveryScore -= 4;
      evidence.push("No approved Knowledge/DNA context.");
    }
    if (daysSinceLastReport === null || daysSinceLastReport > 35) {
      deliveryScore -= 5;
      evidence.push(
        daysSinceLastReport === null
          ? "No published client report yet."
          : `Last published report was ${daysSinceLastReport}d ago.`,
      );
    }
    if (!gatesComplete) {
      deliveryScore -= 4;
      evidence.push("Campaign sign-off gates incomplete.");
    }
    if (mode === "assisted" && stalledClientTasks.length >= 2) {
      deliveryScore -= 5;
      evidence.push(`${stalledClientTasks.length} assisted client task(s) stalled.`);
    }
    if (
      clientIncludedHours > 0 &&
      cLoggedHours30d > clientIncludedHours * 1.2
    ) {
      deliveryScore -= 2;
      evidence.push(
        `Logged ${round1(cLoggedHours30d)}h in 30d vs ${clientIncludedHours}h included retainer scope.`,
      );
    }
    deliveryScore = clamp(deliveryScore, 0, 20);

    const totalHealthScore =
      slaScore +
      activityScore +
      satisfactionScore +
      renewalBillingScore +
      deliveryScore;
    const band: ClientHealthRow["band"] =
      totalHealthScore >= 75
        ? "healthy"
        : totalHealthScore >= 50
          ? "watch"
          : "at_risk";

    // Actionable Risk & Upsell Recommendations (operational, zero sensitive leak)
    const risks: HealthRecommendation[] = [];
    const upsells: HealthRecommendation[] = [];

    if (clientOverdueInr > 0) {
      risks.push({
        id: `${clientId}:risk:overdue_invoice`,
        type: "risk",
        severity: maxInvoiceDaysOverdue > 30 ? "high" : "medium",
        title: "Resolve overdue billing balance",
        reason: `₹${clientOverdueInr.toLocaleString("en-IN")} overdue (oldest ${maxInvoiceDaysOverdue}d).`,
        suggestedAction: "Follow up on pending invoice payment and confirm settlement timeline.",
        estimatedMrrImpactInr: clientMrr > 0 ? -clientMrr : null,
        recommendedTaskTitle: `Confirm pending invoice settlement with ${clientName}`,
        recommendedTaskNote:
          "Review open billing schedule with client finance contact and confirm expected payment date.",
        recommendedOwner: "staff",
        targetSection: "revenue",
      });
    }
    if (soonestRenewalDays !== null && soonestRenewalDays <= 30) {
      risks.push({
        id: `${clientId}:risk:renewal_window`,
        type: "risk",
        severity: soonestRenewalDays <= 14 ? "high" : "medium",
        title: "Run renewal alignment review",
        reason:
          soonestRenewalDays < 0
            ? `Renewal date passed ${Math.abs(soonestRenewalDays)}d ago.`
            : `Renewal due in ${soonestRenewalDays}d.`,
        suggestedAction: "Publish updated ROI report and hold renewal call before renewal date.",
        estimatedMrrImpactInr: clientMrr > 0 ? -clientMrr : null,
        recommendedTaskTitle: `Prepare renewal QBR & ROI report for ${clientName}`,
        recommendedTaskNote:
          "Compile recent pipeline/activity outcomes, publish client report, and confirm next-term renewal.",
        recommendedOwner: "staff",
        targetSection: "revenue",
      });
    }
    if (
      overdueTasks.length > 0 ||
      pendingApprovalsOverSla.length > 0 ||
      unansweredRepliesOverSla > 0
    ) {
      risks.push({
        id: `${clientId}:risk:sla_breach`,
        type: "risk",
        severity:
          unansweredRepliesOverSla > 0 || overdueTasks.length >= 2
            ? "high"
            : "medium",
        title: "Clear delivery SLA backlog",
        reason: `${overdueTasks.length} overdue tasks, ${pendingApprovalsOverSla.length} aged approvals, ${unansweredRepliesOverSla} unanswered replies.`,
        suggestedAction: "Assign immediate owner to clear overdue tasks and reply threads.",
        estimatedMrrImpactInr: null,
        recommendedTaskTitle: `Clear overdue SLA queue for ${clientName}`,
        recommendedTaskNote:
          "Respond to unanswered prospect replies, resolve overdue tasks, and nudge pending client approvals.",
        recommendedOwner: "staff",
        targetSection: "command",
      });
    }
    if (activity30dCount === 0) {
      risks.push({
        id: `${clientId}:risk:stalled_activity`,
        type: "risk",
        severity: "medium",
        title: "Reactivate stalled GTM campaign",
        reason: "Zero GTM activity recorded across the last 30 days.",
        suggestedAction: "Audit targeting, clear campaign sign-off gates, and resume weekly cadence.",
        estimatedMrrImpactInr: clientMrr > 0 ? -clientMrr : null,
        recommendedTaskTitle: `Reactivation check-in and weekly cadence reset for ${clientName}`,
        recommendedTaskNote:
          "Confirm ICP readiness gates and schedule next batch of outreach and prospect follow-ups.",
        recommendedOwner: "staff",
        targetSection: "delivery",
      });
    }
    if (approvalsRejected >= 2 || (latestCheckinScore !== null && latestCheckinScore <= 2)) {
      risks.push({
        id: `${clientId}:risk:satisfaction_friction`,
        type: "risk",
        severity: "high",
        title: "Address client alignment friction",
        reason:
          latestCheckinScore !== null && latestCheckinScore <= 2
            ? `Recent check-in rated ${latestCheckinScore}/5.`
            : `${approvalsRejected} approval rejections recorded.`,
        suggestedAction: "Run copy & ICP calibration call with client stakeholder.",
        estimatedMrrImpactInr: clientMrr > 0 ? -clientMrr : null,
        recommendedTaskTitle: `Run messaging & ICP recalibration session with ${clientName}`,
        recommendedTaskNote:
          "Review recent approval feedback with the client stakeholder and update approved messaging context.",
        recommendedOwner: "staff",
        targetSection: "delivery",
      });
    }

    // Upsell recommendations
    if (
      mode === "assisted" &&
      (stalledClientTasks.length >= 2 ||
        activity30dCount >= 6 ||
        openPipelineInr > 0)
    ) {
      const deltaMrr = Math.max(
        0,
        assumptions.managedRetainerDefaultInr -
          (clientMrr > 0 ? clientMrr : assumptions.assistedRetainerDefaultInr),
      );
      upsells.push({
        id: `${clientId}:upsell:assisted_to_managed`,
        type: "upsell",
        severity: stalledClientTasks.length >= 2 ? "high" : "medium",
        title: "Upgrade Assisted GTM → Managed GTM",
        reason:
          stalledClientTasks.length >= 2
            ? `${stalledClientTasks.length} client-owned tasks stalled — full managed execution removes bottleneck.`
            : "Active Assisted engagement with growing pipeline ready for hands-free Managed GTM.",
        suggestedAction: "Propose Managed GTM tier with full Marvoz execution and SLA coverage.",
        estimatedMrrImpactInr: deltaMrr > 0 ? deltaMrr : null,
        recommendedTaskTitle: `Prepare Managed GTM upgrade proposal for ${clientName}`,
        recommendedTaskNote:
          "Outline hours saved and SLA execution benefits of moving from Assisted GTM to Managed GTM.",
        recommendedOwner: "staff",
        targetSection: "pricing",
      });
    }
    if (
      clientIncludedHours > 0 &&
      cLoggedHours30d > clientIncludedHours * 1.2
    ) {
      const estExpansion = Math.max(10_000, Math.round(clientMrr * 0.25));
      upsells.push({
        id: `${clientId}:upsell:scope_expansion`,
        type: "upsell",
        severity: "high",
        title: "Align retainer tier with delivered scope",
        reason: `Logged ${round1(cLoggedHours30d)}h in last 30d vs ${clientIncludedHours}h included.`,
        suggestedAction: "Review delivered workload and propose expanded monthly retainer scope.",
        estimatedMrrImpactInr: estExpansion,
        recommendedTaskTitle: `Review scope utilization and expansion options with ${clientName}`,
        recommendedTaskNote:
          "Share delivery volume summary and agree on expanded monthly scope or channel allocation.",
        recommendedOwner: "staff",
        targetSection: "revenue",
      });
    }
    if (
      totalHealthScore >= 75 &&
      (wonDeals.length > 0 || openPipelineInr >= 500_000) &&
      clientMrr > 0 &&
      clientMrr < assumptions.managedRetainerDefaultInr
    ) {
      upsells.push({
        id: `${clientId}:upsell:segment_expansion`,
        type: "upsell",
        severity: "medium",
        title: "Propose second ICP segment or channel add-on",
        reason: `Healthy engagement (score ${totalHealthScore}) with measurable pipeline traction.`,
        suggestedAction: "Pitch additional geography/segment expansion during next monthly review.",
        estimatedMrrImpactInr: Math.max(
          15_000,
          assumptions.managedRetainerDefaultInr - clientMrr,
        ),
        recommendedTaskTitle: `Pitch GTM expansion segment during monthly review for ${clientName}`,
        recommendedTaskNote:
          "Prepare 1-page expansion proposal for a second target segment or geography based on recent wins.",
        recommendedOwner: "staff",
        targetSection: "sales",
      });
    }
    if (
      totalHealthScore >= 75 &&
      publishedCaseStudies === 0 &&
      (wonDeals.length > 0 || publishedReports.length > 0)
    ) {
      upsells.push({
        id: `${clientId}:upsell:proof_case_study`,
        type: "upsell",
        severity: "low",
        title: "Capture consented proof / case study",
        reason: "Healthy client with published outcomes and no published case study yet.",
        suggestedAction: "Request client consent in Proof section to accelerate Growth Lab conversions.",
        estimatedMrrImpactInr: null,
        recommendedTaskTitle: `Request case study & testimonial consent from ${clientName}`,
        recommendedTaskNote:
          "Draft outcome summary from published reports and ask client stakeholder for publication consent.",
        recommendedOwner: "staff",
        targetSection: "proof",
      });
    }

    clientHealthRows.push({
      clientId,
      clientName,
      mode,
      mrrInr: clientMrr,
      assignedManagers: assignedManagerLabels,
      score: totalHealthScore,
      band,
      subscores: {
        sla: slaScore,
        activity: activityScore,
        satisfaction: satisfactionScore,
        renewalBilling: renewalBillingScore,
        delivery: deliveryScore,
      },
      signals: {
        overdueTasks: overdueTasks.length,
        pendingApprovalsOverSla: pendingApprovalsOverSla.length,
        unansweredRepliesOverSla,
        openTasks: openTasks.length,
        openClientTasks: openClientTasks.length,
        activity30dCount,
        approvalsApproved,
        approvalsRejected,
        clientFeedbackCount,
        latestCheckinScore,
        latestCheckinNote,
        latestCheckinAt,
        daysToRenewal: soonestRenewalDays,
        overdueInr: clientOverdueInr,
        daysSinceLastReport,
        loggedHours30d: round1(cLoggedHours30d),
        includedHours: clientIncludedHours,
      },
      evidence,
      risks,
      upsells,
    });

    // Manager attribution (split 1/k evenly across assigned managers -> zero double counting)
    if (assignedManagerIds.length > 0) {
      const share = 1 / assignedManagerIds.length;
      for (const mId of assignedManagerIds) {
        const acc = mgrAccum.get(mId);
        if (!acc) continue;
        acc.assignedClientIds.push(clientId);
        if (mode === "managed") acc.managedShare += share;
        else acc.assistedShare += share;
        acc.mrrInr += clientMrr * share;
        acc.accrualRevenueInr += clientAccrualRev * share;
        acc.cashCollectedInr += clientCashRev * share;
        acc.deliveryCostInr += cTotalCost * share;
        acc.loggedHours30d += cLoggedHours30d * share;
        acc.openTasksCount += openTasks.length;
        acc.pendingApprovalsCount += pendingApprovals.length;
      }
    } else {
      unassignedAccum.assignedClientIds.push(clientId);
      if (mode === "managed") unassignedAccum.managedShare += 1;
      else unassignedAccum.assistedShare += 1;
      unassignedAccum.mrrInr += clientMrr;
      unassignedAccum.accrualRevenueInr += clientAccrualRev;
      unassignedAccum.cashCollectedInr += clientCashRev;
      unassignedAccum.deliveryCostInr += cTotalCost;
      unassignedAccum.loggedHours30d += cLoggedHours30d;
      unassignedAccum.openTasksCount += openTasks.length;
      unassignedAccum.pendingApprovalsCount += pendingApprovals.length;
    }
  }

  // Sort lists deterministically
  renewalItems.sort((a, b) => {
    if (a.daysRemaining === null && b.daysRemaining === null) return 0;
    if (a.daysRemaining === null) return 1;
    if (b.daysRemaining === null) return -1;
    return a.daysRemaining - b.daysRemaining;
  });
  overdueInvoices.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || b.balanceInr - a.balanceInr,
  );
  clientProfitRows.sort(
    (a, b) => b.mrrInr - a.mrrInr || b.accrualRevenueInr - a.accrualRevenueInr,
  );
  clientHealthRows.sort((a, b) => a.score - b.score || b.mrrInr - a.mrrInr);

  // Concentration Risk
  clientMrrForConcentration.sort((a, b) => b.mrrInr - a.mrrInr);
  const concentrationClients: ConcentrationRow[] =
    mrrInr > 0
      ? clientMrrForConcentration.map((c) => ({
          clientId: c.clientId,
          clientName: c.clientName,
          mrrInr: c.mrrInr,
          sharePct: round1((c.mrrInr / mrrInr) * 100),
        }))
      : [];
  const top1 = concentrationClients[0] ?? null;
  const top1SharePct = top1 ? top1.sharePct : null;
  const top3SharePct =
    concentrationClients.length > 0
      ? round1(
          concentrationClients
            .slice(0, 3)
            .reduce((sum, c) => sum + c.sharePct, 0),
        )
      : null;
  const hhi =
    concentrationClients.length > 0
      ? Math.round(
          concentrationClients.reduce(
            (sum, c) => sum + c.sharePct * c.sharePct,
            0,
          ),
        )
      : null;
  let concentrationRisk: FounderSummaryResult["finance"]["concentration"]["riskLevel"] =
    "no_data";
  if (top1SharePct !== null) {
    if (top1SharePct >= 40) concentrationRisk = "critical";
    else if (top1SharePct >= 25) concentrationRisk = "high";
    else if (top1SharePct >= 15) concentrationRisk = "moderate";
    else concentrationRisk = "low";
  }

  // Profitability & Unit Economics (CAC, LTV, Payback)
  const clientDeliveryCostInr =
    clientDirectExpensesInr + clientLaborCostInr + clientMeteredUsageInr;
  const trackedGrossProfitInr = accrualRevenueInr - clientDeliveryCostInr;
  const trackedGrossMarginPct =
    accrualRevenueInr > 0
      ? round1((trackedGrossProfitInr / accrualRevenueInr) * 100)
      : null;
  const cashGrossProfitInr = cashCollectedInr - clientDeliveryCostInr;

  const estimatedMonthlyPayrollInr =
    activeManagers.length * assumptions.managerMonthlySalaryInr;
  const estimatedMonthlyToolCostInr =
    nonLabClients.length * assumptions.aiToolCostPerClientInr;
  const estimatedRunRateProfitInr =
    mrrInr -
    estimatedMonthlyPayrollInr -
    estimatedMonthlyToolCostInr -
    assumptions.agencyFixedOverheadInr;
  const estimatedRunRateMarginPct =
    mrrInr > 0 ? round1((estimatedRunRateProfitInr / mrrInr) * 100) : null;

  const avgRetainerInr =
    clientMrrForConcentration.length > 0
      ? Math.round(mrrInr / clientMrrForConcentration.length)
      : null;
  const arpaInr =
    payingClientCount > 0 && mrrInr > 0
      ? Math.round(mrrInr / payingClientCount)
      : null;

  const cacInr =
    totalLabAcquisitionCostInr > 0 && payingClientCount > 0
      ? Math.round(totalLabAcquisitionCostInr / payingClientCount)
      : null;
  const cacBasis =
    cacInr !== null
      ? `Growth Lab acquisition cost (₹${totalLabAcquisitionCostInr.toLocaleString("en-IN")}) ÷ ${payingClientCount} paying client(s).`
      : totalLabAcquisitionCostInr === 0
        ? "No Growth Lab expenses, metered usage, or launch spend recorded yet."
        : "No paying non-Lab clients recorded yet.";

  const effectiveGrossMarginPct =
    trackedGrossMarginPct !== null && trackedGrossMarginPct > 0
      ? trackedGrossMarginPct
      : assumptions.targetGrossMarginPct;
  const grossMarginSource: "measured" | "assumed" =
    trackedGrossMarginPct !== null && trackedGrossMarginPct > 0
      ? "measured"
      : "assumed";

  const hasMeasuredLifetime = cancelledTenuresMonths.length >= 2;
  const lifetimeMonths = hasMeasuredLifetime
    ? round1(
        cancelledTenuresMonths.reduce((s, v) => s + v, 0) /
          cancelledTenuresMonths.length,
      )
    : assumptions.avgClientLifetimeMonths;
  const lifetimeSource: "measured" | "assumed" = hasMeasuredLifetime
    ? "measured"
    : "assumed";

  const ltvInr =
    arpaInr !== null
      ? Math.round(
          arpaInr * (effectiveGrossMarginPct / 100) * lifetimeMonths,
        )
      : null;
  const ltvBasis =
    ltvInr !== null
      ? `ARPA ₹${arpaInr!.toLocaleString("en-IN")}/mo × ${effectiveGrossMarginPct}% margin (${grossMarginSource}) × ${lifetimeMonths} mo (${lifetimeSource}).`
      : "Requires at least one active recurring client retainer to compute ARPA and LTV.";

  const ltvToCacRatio =
    ltvInr !== null && cacInr !== null && cacInr > 0
      ? round2(ltvInr / cacInr)
      : null;
  const monthlyGrossProfitPerClient =
    arpaInr !== null ? arpaInr * (effectiveGrossMarginPct / 100) : 0;
  const cacPaybackMonths =
    cacInr !== null && monthlyGrossProfitPerClient > 0
      ? round1(cacInr / monthlyGrossProfitPerClient)
      : null;

  // Manager Profitability + Capacity rows
  const allManagerAccums = [
    ...Array.from(mgrAccum.values()),
    ...(unassignedAccum.assignedClientIds.length > 0 ? [unassignedAccum] : []),
  ];
  const byManager: ManagerProfitRow[] = [];
  const capacityManagers: ManagerCapacityRow[] = [];

  for (const acc of allManagerAccums) {
    const estHours = round1(
      acc.managedShare * assumptions.managedHoursPerClient +
        acc.assistedShare * assumptions.assistedHoursPerClient,
    );
    const capHours = acc.unassignedPool
      ? null
      : assumptions.managerMonthlyCapacityHours;
    const utilPct =
      capHours && capHours > 0 ? round1((estHours / capHours) * 100) : null;
    const salaryCost = acc.unassignedPool
      ? 0
      : assumptions.managerMonthlySalaryInr;
    const revBase = acc.accrualRevenueInr > 0 ? acc.accrualRevenueInr : acc.mrrInr;
    const netContribution = Math.round(
      revBase - acc.deliveryCostInr - salaryCost,
    );
    const netMarginPct =
      revBase > 0 ? round1((netContribution / revBase) * 100) : null;

    byManager.push({
      managerId: acc.managerId,
      label: acc.label,
      unassignedPool: acc.unassignedPool,
      clientCount: acc.assignedClientIds.length,
      managedClientShare: round2(acc.managedShare),
      assistedClientShare: round2(acc.assistedShare),
      attributedMrrInr: Math.round(acc.mrrInr),
      attributedAccrualRevenueInr: Math.round(acc.accrualRevenueInr),
      attributedCashCollectedInr: Math.round(acc.cashCollectedInr),
      attributedDeliveryCostInr: Math.round(acc.deliveryCostInr),
      assumedSalaryCostInr: salaryCost,
      netContributionInr: netContribution,
      netMarginPct,
      estimatedHoursRequired: estHours,
      loggedHours30d: round1(acc.loggedHours30d),
      capacityHours: capHours,
      utilizationPct: utilPct,
    });

    let capStatus: ManagerCapacityRow["status"] = "unassigned";
    if (!acc.unassignedPool && utilPct !== null) {
      if (utilPct > 100) capStatus = "overloaded";
      else if (utilPct >= 85) capStatus = "stretched";
      else if (utilPct >= 50) capStatus = "balanced";
      else capStatus = "available";
    }

    capacityManagers.push({
      managerId: acc.managerId,
      label: acc.label,
      unassignedPool: acc.unassignedPool,
      assignedClientIds: acc.assignedClientIds,
      assignedClientCount: acc.assignedClientIds.length,
      managedClientShare: round2(acc.managedShare),
      assistedClientShare: round2(acc.assistedShare),
      estimatedMonthlyHours: estHours,
      loggedHours30d: round1(acc.loggedHours30d),
      capacityHours: capHours,
      utilizationPct: utilPct,
      status: capStatus,
      openTasksCount: acc.openTasksCount,
      pendingApprovalsCount: acc.pendingApprovalsCount,
    });
  }

  const totalCapacityHours =
    activeManagers.length * assumptions.managerMonthlyCapacityHours;
  const totalRequiredHours = round1(
    managedClientsCount * assumptions.managedHoursPerClient +
      assistedClientsCount * assumptions.assistedHoursPerClient,
  );
  const teamUtilizationPct =
    totalCapacityHours > 0
      ? round1((totalRequiredHours / totalCapacityHours) * 100)
      : null;
  const remainingSafeHours = Math.max(
    0,
    totalCapacityHours * 0.85 - totalRequiredHours,
  );
  const headroomManagedClients =
    assumptions.managedHoursPerClient > 0
      ? Math.floor(remainingSafeHours / assumptions.managedHoursPerClient)
      : 0;
  const headroomAssistedClients =
    assumptions.assistedHoursPerClient > 0
      ? Math.floor(remainingSafeHours / assumptions.assistedHoursPerClient)
      : 0;

  let hiringTrigger: string | null = null;
  if (activeManagers.length === 0 && nonLabClients.length > 0) {
    hiringTrigger =
      "No active managers configured — assign or onboard a delivery manager in Platform Management.";
  } else if (teamUtilizationPct !== null && teamUtilizationPct > 100) {
    hiringTrigger = `Team over capacity (${teamUtilizationPct}%). Hire immediately or rebalance accounts.`;
  } else if (teamUtilizationPct !== null && teamUtilizationPct >= 85) {
    hiringTrigger = `Team approaching capacity (${teamUtilizationPct}%). Start recruiting before closing next Managed client.`;
  } else if (unassignedAccum.assignedClientIds.length > 0 && activeManagers.length > 0) {
    hiringTrigger = `${unassignedAccum.assignedClientIds.length} client(s) have no dedicated manager assigned in Delivery.`;
  }

  const healthyCount = clientHealthRows.filter((c) => c.band === "healthy").length;
  const watchCount = clientHealthRows.filter((c) => c.band === "watch").length;
  const atRiskCount = clientHealthRows.filter((c) => c.band === "at_risk").length;
  const avgScore =
    clientHealthRows.length > 0
      ? Math.round(
          clientHealthRows.reduce((sum, c) => sum + c.score, 0) /
            clientHealthRows.length,
        )
      : null;
  const totalRiskFlags = clientHealthRows.reduce(
    (sum, c) => sum + c.risks.length,
    0,
  );
  const totalUpsellOpportunities = clientHealthRows.reduce(
    (sum, c) => sum + c.upsells.length,
    0,
  );

  const defaultSimulation = runStaffingSimulation(
    {
      managedClients: managedClientsCount,
      assistedClients: assistedClientsCount,
      activeManagers: activeManagers.length,
      mrrInr,
    },
    assumptions,
    {
      deltaManagedClients: 0,
      deltaAssistedClients: 0,
      deltaManagers: 0,
      fixedOverheadDeltaInr: 0,
    },
  );

  return {
    month,
    asOf: today,
    labId,
    labName,
    goals: {
      effective: effectiveGoals,
      defaults: storedGoals.defaultGoals,
      isMonthOverride,
      metrics: goalRows,
      trend,
    },
    labSnapshot,
    finance: {
      clientCount: nonLabClients.length,
      payingClientCount,
      mrrInr,
      arrInr: mrrInr * 12,
      managedMrrInr,
      assistedMrrInr,
      managedClientsCount,
      assistedClientsCount,
      activeRetainersCount,
      pausedRetainersCount,
      avgRetainerInr,
      newPipeline: {
        openPricingCount: openPricingByTarget.size,
        openPricingMonthlyInr,
        openPricingAnnualizedInr,
        openDealsCount,
        openDealsValueInr,
        weightedDealsValueInr,
        overlapExcludedCount,
        combinedAnnualizedPipelineInr:
          openPricingAnnualizedInr + nonOverlappingDealsValueInr,
      },
      renewals: {
        overdueCount: renewalsOverdueCount,
        overdueMrrInr: renewalsOverdueMrrInr,
        due30dCount: renewalsDue30dCount,
        due30dMrrInr: renewalsDue30dMrrInr,
        due60dCount: renewalsDue60dCount,
        due60dMrrInr: renewalsDue60dMrrInr,
        due90dCount: renewalsDue90dCount,
        due90dMrrInr: renewalsDue90dMrrInr,
        items: renewalItems,
      },
      aging: {
        totalOutstandingInr,
        totalOverdueInr,
        overdueInvoiceCount: overdueInvoices.length,
        buckets: agingBuckets,
        overdueInvoices,
      },
      concentration: {
        top1ClientName: top1?.clientName || "",
        top1SharePct,
        top3SharePct,
        hhi,
        riskLevel: concentrationRisk,
        clients: concentrationClients,
      },
      unitEconomics: {
        cacInr,
        cacBasis,
        arpaInr,
        measuredGrossMarginPct: trackedGrossMarginPct,
        effectiveGrossMarginPct,
        grossMarginSource,
        lifetimeMonths,
        lifetimeSource,
        ltvInr,
        ltvBasis,
        ltvToCacRatio,
        cacPaybackMonths,
      },
      profitability: {
        accrualRevenueInr,
        cashCollectedInr,
        clientDirectExpensesInr,
        clientLaborCostInr,
        clientMeteredUsageInr,
        clientDeliveryCostInr,
        labAcquisitionCostInr: totalLabAcquisitionCostInr,
        trackedGrossProfitInr,
        trackedGrossMarginPct,
        cashGrossProfitInr,
        estimatedMonthlyPayrollInr,
        estimatedMonthlyToolCostInr,
        fixedOverheadInr: assumptions.agencyFixedOverheadInr,
        estimatedRunRateProfitInr,
        estimatedRunRateMarginPct,
        byClient: clientProfitRows,
        byManager,
      },
    },
    health: {
      summary: {
        healthyCount,
        watchCount,
        atRiskCount,
        avgScore,
        totalRiskFlags,
        totalUpsellOpportunities,
      },
      clients: clientHealthRows,
    },
    capacity: {
      activeManagersCount: activeManagers.length,
      unassignedClientsCount: unassignedAccum.assignedClientIds.length,
      totalCapacityHours,
      totalRequiredHours,
      teamUtilizationPct,
      headroomManagedClients,
      headroomAssistedClients,
      hiringTrigger,
      managers: capacityManagers,
    },
    assumptions,
    defaultSimulation,
  };
}

// ============================================================================
// Main Section Action Executor (Admin-Only, Growth Lab Workspace)
// ============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const labId = requireAdminAndLab(ctx);

  switch (action) {
    case "summary": {
      const input = parseStrict(summaryActionSchema, payload ?? {});
      return computeFounderSummary(ctx, labId, input.month);
    }

    case "save_goals": {
      const input = parseStrict(saveGoalsActionSchema, payload);
      const current = readStoredGoals();
      const targetMonth = input.month || currentMonthUtc();
      if (input.scope === "month") {
        current.overrides[targetMonth] = input.goals;
      } else {
        current.defaultGoals = input.goals;
      }
      saveSetting(FOUNDER_GOALS_SETTING_KEY, current);
      audit(labId, ctx.actor, `founder.save_goals:${input.scope}`);
      return computeFounderSummary(ctx, labId, targetMonth);
    }

    case "reset_goals": {
      const input = parseStrict(resetGoalsActionSchema, payload ?? {});
      const current = readStoredGoals();
      const targetMonth = input.month || currentMonthUtc();
      if (input.scope === "month") {
        delete current.overrides[targetMonth];
      } else {
        current.defaultGoals = { ...DEFAULT_FOUNDER_GOALS };
      }
      saveSetting(FOUNDER_GOALS_SETTING_KEY, current);
      audit(labId, ctx.actor, `founder.reset_goals:${input.scope}`);
      return computeFounderSummary(ctx, labId, targetMonth);
    }

    case "save_assumptions": {
      const input = parseStrict(founderAssumptionsSchema, payload);
      saveSetting(FOUNDER_ASSUMPTIONS_SETTING_KEY, input);
      audit(labId, ctx.actor, "founder.save_assumptions");
      return computeFounderSummary(ctx, labId);
    }

    case "reset_assumptions": {
      parseStrict(z.strictObject({}), payload ?? {});
      saveSetting(FOUNDER_ASSUMPTIONS_SETTING_KEY, {
        ...DEFAULT_FOUNDER_ASSUMPTIONS,
      });
      audit(labId, ctx.actor, "founder.reset_assumptions");
      return computeFounderSummary(ctx, labId);
    }

    case "simulate_plan": {
      const input = parseStrict(simulatePlanActionSchema, payload ?? {});
      const summary = computeFounderSummary(ctx, labId);
      return runStaffingSimulation(
        {
          managedClients: summary.finance.managedClientsCount,
          assistedClients: summary.finance.assistedClientsCount,
          activeManagers: summary.capacity.activeManagersCount,
          mrrInr: summary.finance.mrrInr,
        },
        summary.assumptions,
        input,
      );
    }

    case "handoff_task": {
      const input = parseStrict(handoffTaskActionSchema, payload);
      const targetCampaign = readCampaign(input.targetClientId);
      if (!targetCampaign) {
        throw new Problem("Target client workspace not found.", 404);
      }
      const targetSvc = service(input.targetClientId);
      if (input.owner === "client" && targetSvc.mode !== "assisted") {
        throw new Problem(
          "Client-owned tasks can only be handed off to Assisted GTM workspaces.",
          400,
        );
      }
      const task = put(input.targetClientId, {
        kind: "task",
        title: input.title,
        status: "open",
        due: input.due,
        data: {
          owner: input.owner,
          note: input.note,
          source: "founder_health",
          recommendationType: input.recommendationType,
          createdBy: ctx.actor,
        },
      });
      audit(
        input.targetClientId,
        ctx.actor,
        `founder.handoff_task:${input.recommendationType}`,
      );
      return {
        task,
        targetClientId: input.targetClientId,
        clientName: campaignDisplayName(targetCampaign),
      };
    }

    case "log_checkin": {
      const input = parseStrict(logCheckinActionSchema, payload);
      if (input.targetClientId === labId) {
        throw new Problem(
          "Client health check-ins apply to portfolio clients, not Growth Lab.",
          400,
        );
      }
      const targetCampaign = readCampaign(input.targetClientId);
      if (!targetCampaign) {
        throw new Problem("Target client workspace not found.", 404);
      }
      const checkinDate = input.date || todayIsoDate();
      const item = put(input.targetClientId, {
        kind: "founder_checkin",
        title: `Executive health check-in (${input.score}/5)`,
        status: "logged",
        due: checkinDate,
        data: {
          adminOnly: true,
          score: input.score,
          note: input.note,
          date: checkinDate,
          recordedBy: ctx.actor,
        },
      });
      audit(input.targetClientId, ctx.actor, "founder.log_checkin");
      return {
        item,
        summary: computeFounderSummary(ctx, labId),
      };
    }

    default:
      throw new Problem(`Unknown Founder action "${action}".`, 400);
  }
}
