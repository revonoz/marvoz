import { createHash } from "node:crypto";
import { z } from "zod";
import { saveSetting, setting } from "../db";
import { AiUnavailable, generate } from "../gemini";
import { listManagerCodes } from "../managers";
import {
  campaignDisplayName,
  clientIdSchema,
  type Target,
} from "../sales/campaign";
import {
  createDynamicClient,
  createOnboardingLink,
  loadCampaignPortfolio,
} from "../sales/onboardingStore";
import { growthLabId } from "./lab";
import { modeSchema, type Context, type Item, type Mode } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  readCampaign,
  remove,
  service,
  updateCampaign,
} from "./store";

const ASSUMPTIONS_SETTING_KEY = "gtm:founder:assumptions";

export const BUSINESS_MODELS = [
  "b2b_saas",
  "services_agency",
  "manufacturing_industrial",
  "enterprise_tech",
  "distribution_wholesale",
  "healthcare_medtech",
  "fintech_bfsi",
  "other",
] as const;

export type BusinessModel = (typeof BUSINESS_MODELS)[number];

export const SALES_CAPACITIES = [
  "none",
  "founder_led",
  "small_team",
  "established_team",
] as const;

export type SalesCapacity = (typeof SALES_CAPACITIES)[number];

export const SALES_READINESS_LEVELS = [
  "early",
  "developing",
  "ready",
] as const;

export type SalesReadiness = (typeof SALES_READINESS_LEVELS)[number];

export const INCENTIVE_TYPES = [
  "none",
  "per_qualified_meeting",
  "per_intro",
  "revenue_share_pct",
  "milestone_bonus",
] as const;

export type IncentiveType = (typeof INCENTIVE_TYPES)[number];

export const BILLING_CADENCES = ["monthly", "quarterly"] as const;
export type BillingCadence = (typeof BILLING_CADENCES)[number];

export interface PricingAssumptions {
  managerMonthlyCapacityHours: number;
  managedHoursPerClient: number;
  assistedHoursPerClient: number;
  managerMonthlySalaryInr: number;
  agencyFixedOverheadInr: number;
  aiToolCostPerClientInr: number;
  floorGrossMarginPct: number;
  targetGrossMarginPct: number;
  usdToInrRate: number;
}

export const DEFAULT_ASSUMPTIONS: PricingAssumptions = {
  managerMonthlyCapacityHours: 140,
  managedHoursPerClient: 32,
  assistedHoursPerClient: 16,
  managerMonthlySalaryInr: 80_000,
  agencyFixedOverheadInr: 40_000,
  aiToolCostPerClientInr: 4_500,
  floorGrossMarginPct: 35,
  targetGrossMarginPct: 50,
  usdToInrRate: 84,
};

export interface BusinessInputs {
  businessModel: BusinessModel;
  avgDealValueInr: number;
  grossMarginPct: number;
  revenueGoalInr: number;
  salesCycleDays: number;
  targetMarket: string;
  monthlyBudgetInr: number;
  salesCapacity: SalesCapacity;
  salesReadiness: SalesReadiness;
  notes: string;
}

export interface ChannelPlanEntry {
  channel: string;
  role: "primary" | "secondary";
  cadence: string;
  monthlyVolume: string;
  owner: "marvoz" | "client" | "shared";
}

export interface IncentiveTerms {
  enabled: boolean;
  type: IncentiveType;
  amountInr: number;
  ratePct: number;
  trigger: string;
  capInr: number | null;
}

export interface CommercialTerms {
  setupFeeInr: number;
  monthlyInr: number;
  billingCadence: BillingCadence;
  durationMonths: number;
  incentive: IncentiveTerms;
}

export interface CostInputs {
  deliveryHoursPerMonth: number;
  hourlyCostInr: number;
  setupHours: number;
  aiEnrichmentCostInr: number;
  toolsCostInr: number;
  outreachCostInr: number;
  contentCostInr: number;
  otherCostInr: number;
  assignedManagerId: string;
  floorMarginPct: number;
  targetMarginPct: number;
}

export interface ManagerCapacityRow {
  id: string;
  label: string;
  activeClientCount: number;
  committedHours: number;
  capacityHours: number;
  utilizationPct: number;
}

export interface AgencyCapacitySnapshot {
  activeManagers: ManagerCapacityRow[];
  totalActiveManagers: number;
  activePayingClients: number;
  unassignedActiveClients: number;
  unassignedHours: number;
  totalCapacityHours: number;
  totalCommittedHours: number;
  poolUtilizationPct: number;
  observedBasis: string;
}

export interface SimulationFlag {
  severity: "blocker" | "warning";
  code: string;
  message: string;
}

export interface AdjustmentSuggestion {
  code: string;
  label: string;
  detail: string;
  patch: {
    mode?: Mode;
    monthlyInr?: number;
    setupFeeInr?: number;
    deliveryHoursPerMonth?: number;
    durationMonths?: number;
  };
}

export interface ProfitabilitySimulation {
  viable: boolean;
  monthlyLaborCostInr: number;
  monthlyDirectCostInr: number;
  setupLaborCostInr: number;
  amortizedSetupCostInr: number;
  amortizedSetupRevenueInr: number;
  monthlyGrossProfitInr: number;
  monthlyGrossMarginPct: number;
  termTotalRevenueInr: number;
  termTotalCostInr: number;
  termGrossProfitInr: number;
  termGrossMarginPct: number;
  effectiveHourlyYieldInr: number;
  minMonthlyForFloorInr: number;
  targetMonthlyInr: number;
  recommendedSetupMinInr: number;
  maxHoursAtCurrentPrice: number;
  capacityScopeLabel: string;
  currentCommittedHours: number;
  projectedCommittedHours: number;
  capacityHours: number;
  currentUtilizationPct: number;
  projectedUtilizationPct: number;
  capacityOverloaded: boolean;
  capacityWarning: boolean;
  exceedsStatedBudget: boolean;
  requiredDealsToBreakEven: number | null;
  flags: SimulationFlag[];
  suggestions: AdjustmentSuggestion[];
}

export interface PricingAuditOption {
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  evidenceCount: number;
  excerpt: string;
}

export interface PricingProspectContext {
  targetId: string;
  company: string;
  source: string;
  angle: string;
  buyer: string;
  project: string;
  review: Target["review"];
  acquisitionStatus: "qualified" | "review" | "excluded" | "unqualified";
  acquisitionScore: number | null;
  acquisitionService: string;
  acquisitionReasons: string[];
  qualifiedAt: string;
  audits: PricingAuditOption[];
  latestApprovedAuditId: string | null;
  latestAuditId: string | null;
}

export interface PricingFreshness {
  stale: boolean;
  reason: string;
}

export interface AcceptanceRecord {
  version: number;
  acceptedAt: string;
  acceptedBy: string;
  acceptedByClient: string;
  acceptanceNote: string;
  convertedClientId: string;
  convertedClientName: string;
  retainerId: string;
  onboardingLinkId: string;
  monthlyInr: number;
  setupFeeInr: number;
  mode: Mode;
}

export interface PricingProposalSummary {
  id: string;
  targetId: string;
  company: string;
  title: string;
  status: "draft" | "approved" | "accepted";
  due: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  mode: Mode;
  monthlyInr: number;
  setupFeeInr: number;
  durationMonths: number;
  billingCadence: BillingCadence;
  auditId: string;
  auditStatus: string;
  text: string;
  business: BusinessInputs;
  channels: ChannelPlanEntry[];
  commercial: CommercialTerms;
  scope: string[];
  deliverables: string[];
  exclusions: string[];
  marvozResponsibilities: string[];
  clientResponsibilities: string[];
  costs: CostInputs;
  simulation: ProfitabilitySimulation;
  freshness: PricingFreshness;
  approvedAt: string;
  approvedBy: string;
  approvedVersion: number | null;
  overrideUnviableReason: string;
  invalidatedAt: string;
  invalidationReason: string;
  acceptedAt: string;
  acceptedBy: string;
  acceptedByClient: string;
  acceptanceNote: string;
  acceptedVersion: number | null;
  convertedClientId: string;
  convertedClientName: string;
  retainerId: string;
  onboardingLinkId: string;
  onboardingPath: string;
  supersedesId: string;
  aiPolishedAt: string;
  aiModel: string;
  acceptanceHistory: AcceptanceRecord[];
}

export interface PricingSummaryResult {
  labId: string;
  assumptions: PricingAssumptions;
  capacity: AgencyCapacitySnapshot;
  prospects: PricingProspectContext[];
  existingClients: Array<{ id: string; name: string; mode: Mode }>;
  proposals: PricingProposalSummary[];
}

export interface PricingRecommendationResult {
  targetId: string;
  company: string;
  auditId: string;
  auditStatus: string;
  mode: Mode;
  channels: ChannelPlanEntry[];
  commercial: CommercialTerms;
  scope: string[];
  deliverables: string[];
  exclusions: string[];
  marvozResponsibilities: string[];
  clientResponsibilities: string[];
  costs: CostInputs;
  simulation: ProfitabilitySimulation;
  rationale: string[];
  missingData: string[];
  proposalText: string;
}

// ============================================================================
// Validation Schemas (Strict Zod v4)
// ============================================================================

const shortText = z.string().trim().max(240);
const mediumText = z.string().trim().max(2400);
const longText = z.string().trim().max(30_000);
const intMoney = z.number().int().min(0).max(500_000_000);
const isoDate = z.iso.date();

const businessInputsSchema = z.strictObject({
  businessModel: z.enum(BUSINESS_MODELS),
  avgDealValueInr: intMoney,
  grossMarginPct: z.number().finite().min(1).max(100),
  revenueGoalInr: intMoney,
  salesCycleDays: z.number().int().min(7).max(730),
  targetMarket: shortText.min(2),
  monthlyBudgetInr: intMoney,
  salesCapacity: z.enum(SALES_CAPACITIES),
  salesReadiness: z.enum(SALES_READINESS_LEVELS),
  notes: mediumText.optional().default(""),
});

const channelPlanEntrySchema = z.strictObject({
  channel: shortText.min(2),
  role: z.enum(["primary", "secondary"]),
  cadence: shortText.min(1),
  monthlyVolume: shortText.min(1),
  owner: z.enum(["marvoz", "client", "shared"]),
});

const incentiveSchema = z.strictObject({
  enabled: z.boolean(),
  type: z.enum(INCENTIVE_TYPES),
  amountInr: intMoney,
  ratePct: z.number().finite().min(0).max(50),
  trigger: shortText,
  capInr: intMoney.nullable(),
});

const commercialTermsSchema = z.strictObject({
  setupFeeInr: intMoney,
  monthlyInr: intMoney,
  billingCadence: z.enum(BILLING_CADENCES),
  durationMonths: z.number().int().min(1).max(36),
  incentive: incentiveSchema,
});

const costInputsSchema = z.strictObject({
  deliveryHoursPerMonth: z.number().finite().min(1).max(1000),
  hourlyCostInr: z.number().int().min(100).max(500_000),
  setupHours: z.number().finite().min(0).max(1000),
  aiEnrichmentCostInr: intMoney,
  toolsCostInr: intMoney,
  outreachCostInr: intMoney,
  contentCostInr: intMoney,
  otherCostInr: intMoney,
  assignedManagerId: z.string().trim().max(128).optional().default(""),
  floorMarginPct: z.number().finite().min(5).max(90),
  targetMarginPct: z.number().finite().min(10).max(95),
});

const stringListSchema = z.array(shortText.min(1)).max(30);

const summarySchema = z.strictObject({}).optional().default({});

const saveSettingsSchema = z.strictObject({
  managerMonthlyCapacityHours: z.number().finite().min(20).max(400).optional(),
  managedHoursPerClient: z.number().finite().min(4).max(200).optional(),
  assistedHoursPerClient: z.number().finite().min(2).max(150).optional(),
  managerMonthlySalaryInr: intMoney.optional(),
  agencyFixedOverheadInr: intMoney.optional(),
  aiToolCostPerClientInr: intMoney.optional(),
  floorGrossMarginPct: z.number().finite().min(5).max(90).optional(),
  targetGrossMarginPct: z.number().finite().min(10).max(95).optional(),
  usdToInrRate: z.number().finite().min(1).max(500).optional(),
});

const recommendSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  auditId: z.string().trim().max(128).optional().default(""),
  business: businessInputsSchema,
  assignedManagerId: z.string().trim().max(128).optional().default(""),
});

const simulateSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  auditId: z.string().trim().max(128).optional().default(""),
  mode: modeSchema,
  commercial: commercialTermsSchema,
  costs: costInputsSchema,
  business: businessInputsSchema.optional(),
});

const saveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  targetId: z.string().trim().min(1).max(128),
  auditId: z.string().trim().max(128).optional().default(""),
  title: shortText.min(2).optional(),
  due: z.union([z.literal(""), isoDate]).optional(),
  business: businessInputsSchema,
  mode: modeSchema,
  channels: z.array(channelPlanEntrySchema).min(1).max(12),
  commercial: commercialTermsSchema,
  scope: stringListSchema.min(1),
  deliverables: stringListSchema.min(1),
  exclusions: stringListSchema.min(1),
  marvozResponsibilities: stringListSchema.min(1),
  clientResponsibilities: stringListSchema.min(1),
  costs: costInputsSchema,
  text: longText.optional(),
  regenerateText: z.boolean().optional().default(false),
});

const polishSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  tone: z.enum(["executive", "consultative", "concise"]).optional().default("executive"),
  focus: shortText.optional().default(""),
});

const approveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  overrideUnviable: z.boolean().optional().default(false),
  overrideReason: shortText.optional().default(""),
});

const invalidateSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  reason: shortText.optional().default("Approval revoked by admin for revision"),
});

const acceptSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  expectedVersion: z.number().int().min(1).max(1000),
  acceptedByClient: shortText.optional().default(""),
  acceptanceNote: mediumText.optional().default(""),
  startDate: isoDate.optional(),
  assignedManagerIds: z.array(z.string().trim().min(1).max(128)).max(50).optional().default([]),
  existingClientId: z.union([z.literal(""), clientIdSchema]).optional().default(""),
  createOnboarding: z.boolean().optional().default(true),
  createRetainer: z.boolean().optional().default(true),
});

const reviseSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  reason: shortText.optional().default(""),
});

const deleteSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

// ============================================================================
// Pure Utilities & Safe Accessors
// ============================================================================

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(`${path}${issue?.message ?? "Invalid input."}`, 400);
  }
  return parsed.data;
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asStrArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter(Boolean);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function roundToThousand(n: number): number {
  if (n <= 0) return 0;
  return Math.ceil(n / 1000) * 1000;
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function todayIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return todayIsoDate();
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

function addMonthsIso(iso: string, months: number): string {
  const [yStr, mStr, dStr] = iso.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return addDaysIso(todayIsoDate(), months * 30);
  }
  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return new Date(Date.UTC(targetYear, normalizedMonth, clampedDay))
    .toISOString()
    .slice(0, 10);
}

function safeHttpsWebsite(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.origin;
  } catch {
    // ignore invalid URLs
  }
  return "";
}

function businessModelLabel(model: BusinessModel): string {
  const labels: Record<BusinessModel, string> = {
    b2b_saas: "B2B SaaS / Software",
    services_agency: "B2B Services / Consulting",
    manufacturing_industrial: "Manufacturing & Industrial",
    enterprise_tech: "Enterprise Tech / Systems",
    distribution_wholesale: "Distribution & Wholesale",
    healthcare_medtech: "Healthcare & MedTech",
    fintech_bfsi: "FinTech & BFSI",
    other: "B2B Commercial",
  };
  return labels[model];
}

function requireLabAdmin(ctx: Context): string {
  if (ctx.role !== "admin") {
    throw new Problem("Pricing is restricted to administrators.", 403);
  }
  const labId = growthLabId();
  if (ctx.campaign.id !== labId) {
    throw new Problem(
      "Pricing is available only in Marvoz Growth Lab.",
      403,
    );
  }
  return labId;
}

// ============================================================================
// Shared Admin-Only Assumptions & Live Agency Capacity
// ============================================================================

function loadAssumptions(): PricingAssumptions {
  const stored = setting<Record<string, unknown>>(ASSUMPTIONS_SETTING_KEY);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return { ...DEFAULT_ASSUMPTIONS };
  }
  const numOpt = (key: keyof PricingAssumptions, min: number, max: number) => {
    const raw = stored[key];
    return typeof raw === "number" &&
      Number.isFinite(raw) &&
      raw >= min &&
      raw <= max
      ? raw
      : DEFAULT_ASSUMPTIONS[key];
  };
  const floor = numOpt("floorGrossMarginPct", 5, 90);
  const target = Math.max(floor, numOpt("targetGrossMarginPct", 10, 95));
  return {
    managerMonthlyCapacityHours: numOpt("managerMonthlyCapacityHours", 20, 400),
    managedHoursPerClient: numOpt("managedHoursPerClient", 4, 200),
    assistedHoursPerClient: numOpt("assistedHoursPerClient", 2, 150),
    managerMonthlySalaryInr: numOpt("managerMonthlySalaryInr", 0, 50_000_000),
    agencyFixedOverheadInr: numOpt("agencyFixedOverheadInr", 0, 500_000_000),
    aiToolCostPerClientInr: numOpt("aiToolCostPerClientInr", 0, 5_000_000),
    floorGrossMarginPct: floor,
    targetGrossMarginPct: target,
    usdToInrRate: numOpt("usdToInrRate", 1, 500),
  };
}

function defaultHourlyCostInr(assumptions: PricingAssumptions): number {
  const baseSalaryHourly =
    assumptions.managerMonthlyCapacityHours > 0
      ? assumptions.managerMonthlySalaryInr /
        assumptions.managerMonthlyCapacityHours
      : 600;
  // Loaded hourly cost includes salary + delivery overhead buffer, minimum ₹500/hr
  return Math.max(500, Math.round((baseSalaryHourly * 1.35) / 50) * 50);
}

function loadAgencyCapacity(
  labId: string,
  assumptions: PricingAssumptions,
): {
  capacity: AgencyCapacitySnapshot;
  existingClients: Array<{ id: string; name: string; mode: Mode }>;
} {
  const managerRecords = listManagerCodes().filter((m) => !m.revoked);
  const managerMap = new Map<string, ManagerCapacityRow>();
  for (const m of managerRecords) {
    managerMap.set(m.id, {
      id: m.id,
      label: m.label,
      activeClientCount: 0,
      committedHours: 0,
      capacityHours: assumptions.managerMonthlyCapacityHours,
      utilizationPct: 0,
    });
  }

  const portfolio = loadCampaignPortfolio();
  const nonLabClients = (portfolio.clients ?? []).filter((c) => c.id !== labId);
  const existingClients: Array<{ id: string; name: string; mode: Mode }> = [];

  let activePayingClients = 0;
  let unassignedActiveClients = 0;
  let unassignedHours = 0;

  for (const client of nonLabClients) {
    const svc = service(client.id);
    existingClients.push({
      id: client.id,
      name: client.name,
      mode: svc.mode,
    });

    const retainers = items(client.id, "retainer").filter(
      (r) => r.status === "active" || r.status === "renewal_due",
    );
    if (retainers.length === 0) continue;

    activePayingClients += 1;
    const retainerHours = retainers.reduce(
      (sum, r) => sum + Math.max(0, asNum(r.data.includedHours, 0)),
      0,
    );
    const clientHours =
      retainerHours > 0
        ? retainerHours
        : svc.mode === "assisted"
          ? assumptions.assistedHoursPerClient
          : assumptions.managedHoursPerClient;

    const assignedActiveManagers = svc.managerIds.filter((id) =>
      managerMap.has(id),
    );
    if (assignedActiveManagers.length === 0) {
      unassignedActiveClients += 1;
      unassignedHours += clientHours;
    } else {
      const share = clientHours / assignedActiveManagers.length;
      for (const mgrId of assignedActiveManagers) {
        const row = managerMap.get(mgrId);
        if (!row) continue;
        row.activeClientCount += 1;
        row.committedHours = round1(row.committedHours + share);
      }
    }
  }

  const activeManagers = Array.from(managerMap.values()).map((row) => ({
    ...row,
    utilizationPct:
      row.capacityHours > 0
        ? round1((row.committedHours / row.capacityHours) * 100)
        : 0,
  }));

  const totalCapacityHours = activeManagers.reduce(
    (sum, m) => sum + m.capacityHours,
    0,
  );
  const totalCommittedHours = round1(
    activeManagers.reduce((sum, m) => sum + m.committedHours, 0) +
      unassignedHours,
  );
  const poolUtilizationPct =
    totalCapacityHours > 0
      ? round1((totalCommittedHours / totalCapacityHours) * 100)
      : totalCommittedHours > 0
        ? 100
        : 0;

  return {
    capacity: {
      activeManagers,
      totalActiveManagers: activeManagers.length,
      activePayingClients,
      unassignedActiveClients,
      unassignedHours: round1(unassignedHours),
      totalCapacityHours,
      totalCommittedHours,
      poolUtilizationPct,
      observedBasis: `Observed ${activeManagers.length} active manager(s) and ${activePayingClients} active retainer client(s) outside Growth Lab; hours use retainer includedHours where recorded or configured defaults (${assumptions.managedHoursPerClient}h managed / ${assumptions.assistedHoursPerClient}h assisted).`,
    },
    existingClients,
  };
}

// ============================================================================
// Prospect & Audit Context Resolution
// ============================================================================

function buildProspectContexts(
  ctx: Context,
  labItems: Item[],
): PricingProspectContext[] {
  const acquisitionByTarget = new Map<string, Item>();
  const auditsByTarget = new Map<string, Item[]>();

  for (const item of labItems) {
    if (item.kind === "acquisition" && item.targetId) {
      if (!acquisitionByTarget.has(item.targetId)) {
        acquisitionByTarget.set(item.targetId, item);
      }
    } else if (item.kind === "growth_audit" && item.targetId) {
      const list = auditsByTarget.get(item.targetId) ?? [];
      list.push(item);
      auditsByTarget.set(item.targetId, list);
    }
  }

  const contexts: PricingProspectContext[] = ctx.campaign.targets.map((t) => {
    const acq = acquisitionByTarget.get(t.id);
    const acqStatusRaw = acq ? acq.status.toLowerCase() : "";
    const acquisitionStatus: PricingProspectContext["acquisitionStatus"] =
      t.review === "Excluded" || acqStatusRaw === "excluded"
        ? "excluded"
        : acqStatusRaw === "qualified"
          ? "qualified"
          : acqStatusRaw === "review"
            ? "review"
            : "unqualified";

    const rawAudits = auditsByTarget.get(t.id) ?? [];
    const audits: PricingAuditOption[] = rawAudits.map((a) => {
      const text = asStr(a.data.text).trim();
      const evidence = asStrArray(a.data.evidence);
      return {
        id: a.id,
        title: a.title,
        status: a.status || "draft",
        updatedAt: a.updatedAt,
        evidenceCount: evidence.length,
        excerpt: text.slice(0, 320),
      };
    });
    const latestApproved = audits.find((a) => a.status === "approved") ?? null;

    return {
      targetId: t.id,
      company: t.company,
      source: t.source,
      angle: t.angle,
      buyer: t.buyer,
      project: t.project,
      review: t.review,
      acquisitionStatus,
      acquisitionScore:
        acq && typeof acq.data.score === "number" ? acq.data.score : null,
      acquisitionService: acq ? asStr(acq.data.service) : "",
      acquisitionReasons: acq ? asStrArray(acq.data.reasons) : [],
      qualifiedAt: acq ? asStr(acq.data.qualifiedAt) : "",
      audits,
      latestApprovedAuditId: latestApproved?.id ?? null,
      latestAuditId: audits[0]?.id ?? null,
    };
  });

  // Sort qualified prospects first, then review, then unqualified, then excluded
  const order: Record<PricingProspectContext["acquisitionStatus"], number> = {
    qualified: 0,
    review: 1,
    unqualified: 2,
    excluded: 3,
  };
  return contexts.sort((a, b) => {
    const diff = order[a.acquisitionStatus] - order[b.acquisitionStatus];
    if (diff !== 0) return diff;
    return (b.acquisitionScore ?? -1) - (a.acquisitionScore ?? -1);
  });
}

function requireEligibleTarget(
  ctx: Context,
  labItems: Item[],
  targetId: string,
): {
  target: Target;
  acquisition: Item | null;
} {
  const target = ctx.campaign.targets.find((t) => t.id === targetId);
  if (!target) {
    throw new Problem("Selected prospect target was not found in Growth Lab.", 404);
  }
  const acq =
    labItems.find(
      (i) => i.kind === "acquisition" && i.targetId === target.id,
    ) ?? null;
  if (
    target.review === "Excluded" ||
    acq?.status.toLowerCase() === "excluded"
  ) {
    throw new Problem(
      "Excluded prospects cannot be priced. Re-qualify the prospect in Acquisition first.",
      400,
    );
  }
  return { target, acquisition: acq };
}

function resolveLinkedAudit(
  labItems: Item[],
  targetId: string,
  auditId: string,
  autoFallback = false,
): Item | null {
  const targetAudits = labItems.filter(
    (i) => i.kind === "growth_audit" && i.targetId === targetId,
  );
  if (auditId) {
    const found = targetAudits.find((a) => a.id === auditId);
    if (!found) {
      throw new Problem(
        "Selected Growth Audit does not belong to this prospect.",
        400,
      );
    }
    return found;
  }
  if (!autoFallback) return null;
  return (
    targetAudits.find((a) => a.status === "approved") ??
    targetAudits[0] ??
    null
  );
}

// ============================================================================
// Profitability & Manager Capacity Simulator (Server Authoritative)
// ============================================================================

export function computeProfitabilitySimulation(params: {
  mode: Mode;
  commercial: CommercialTerms;
  costs: CostInputs;
  capacity: AgencyCapacitySnapshot;
  business?: BusinessInputs;
  hasApprovedAudit?: boolean;
}): ProfitabilitySimulation {
  const { mode, commercial, costs, capacity, business, hasApprovedAudit } =
    params;
  const duration = Math.max(1, commercial.durationMonths);
  const monthlyLaborCostInr = Math.round(
    costs.deliveryHoursPerMonth * costs.hourlyCostInr,
  );
  const nonLaborMonthlyCostInr =
    costs.aiEnrichmentCostInr +
    costs.toolsCostInr +
    costs.outreachCostInr +
    costs.contentCostInr +
    costs.otherCostInr;
  const monthlyDirectCostInr = monthlyLaborCostInr + nonLaborMonthlyCostInr;
  const setupLaborCostInr = Math.round(costs.setupHours * costs.hourlyCostInr);
  const amortizedSetupCostInr = Math.round(setupLaborCostInr / duration);
  const amortizedSetupRevenueInr = Math.round(commercial.setupFeeInr / duration);

  const monthlyGrossProfitInr = commercial.monthlyInr - monthlyDirectCostInr;
  const monthlyGrossMarginPct =
    commercial.monthlyInr > 0
      ? round1((monthlyGrossProfitInr / commercial.monthlyInr) * 100)
      : -100;

  const termTotalRevenueInr =
    commercial.setupFeeInr + commercial.monthlyInr * duration;
  const termTotalCostInr =
    setupLaborCostInr + monthlyDirectCostInr * duration;
  const termGrossProfitInr = termTotalRevenueInr - termTotalCostInr;
  const termGrossMarginPct =
    termTotalRevenueInr > 0
      ? round1((termGrossProfitInr / termTotalRevenueInr) * 100)
      : -100;

  const effectiveHourlyYieldInr =
    costs.deliveryHoursPerMonth > 0
      ? Math.round(
          (commercial.monthlyInr - nonLaborMonthlyCostInr) /
            costs.deliveryHoursPerMonth,
        )
      : 0;

  const floorDivisor = Math.max(0.05, 1 - costs.floorMarginPct / 100);
  const targetDivisor = Math.max(0.05, 1 - costs.targetMarginPct / 100);
  const minMonthlyForFloorInr = roundToThousand(
    monthlyDirectCostInr / floorDivisor,
  );
  const targetMonthlyInr = roundToThousand(
    monthlyDirectCostInr / targetDivisor,
  );
  const recommendedSetupMinInr =
    setupLaborCostInr > 0
      ? roundToThousand(setupLaborCostInr / floorDivisor)
      : 0;

  const maxLaborBudgetAtFloor =
    commercial.monthlyInr * (1 - costs.floorMarginPct / 100) -
    nonLaborMonthlyCostInr;
  const maxHoursAtCurrentPrice =
    costs.hourlyCostInr > 0 && maxLaborBudgetAtFloor > 0
      ? Math.floor(maxLaborBudgetAtFloor / costs.hourlyCostInr)
      : 0;

  // Capacity calculation (specific assigned manager OR agency pool)
  const assignedMgr = costs.assignedManagerId
    ? capacity.activeManagers.find((m) => m.id === costs.assignedManagerId)
    : undefined;

  const capacityScopeLabel = assignedMgr
    ? `Manager: ${assignedMgr.label}`
    : capacity.totalActiveManagers > 0
      ? `Agency pool (${capacity.totalActiveManagers} active managers)`
      : "No active managers configured";

  const currentCommittedHours = assignedMgr
    ? assignedMgr.committedHours
    : capacity.totalCommittedHours;
  const capacityHours = assignedMgr
    ? assignedMgr.capacityHours
    : capacity.totalCapacityHours;
  const projectedCommittedHours = round1(
    currentCommittedHours + costs.deliveryHoursPerMonth,
  );
  const currentUtilizationPct =
    capacityHours > 0
      ? round1((currentCommittedHours / capacityHours) * 100)
      : currentCommittedHours > 0
        ? 100
        : 0;
  const projectedUtilizationPct =
    capacityHours > 0
      ? round1((projectedCommittedHours / capacityHours) * 100)
      : 100;

  const capacityOverloaded =
    capacityHours > 0 && projectedUtilizationPct > 100;
  const capacityWarning =
    capacityHours === 0 ||
    (!capacityOverloaded && projectedUtilizationPct > 85);

  const exceedsStatedBudget = Boolean(
    business &&
      business.monthlyBudgetInr > 0 &&
      commercial.monthlyInr > business.monthlyBudgetInr,
  );

  let requiredDealsToBreakEven: number | null = null;
  if (business && business.avgDealValueInr > 0 && business.grossMarginPct > 0) {
    const grossContributionPerDeal =
      business.avgDealValueInr * (business.grossMarginPct / 100);
    if (grossContributionPerDeal > 0) {
      requiredDealsToBreakEven = Math.max(
        1,
        Math.ceil(termTotalRevenueInr / grossContributionPerDeal),
      );
    }
  }

  const flags: SimulationFlag[] = [];
  const suggestions: AdjustmentSuggestion[] = [];

  if (monthlyGrossProfitInr <= 0 || termGrossProfitInr <= 0) {
    flags.push({
      severity: "blocker",
      code: "negative_margin",
      message: `Unviable: negative gross profit (${formatInr(monthlyGrossProfitInr)}/mo, ${monthlyGrossMarginPct}% monthly margin).`,
    });
  } else if (
    monthlyGrossMarginPct < costs.floorMarginPct ||
    termGrossMarginPct < costs.floorMarginPct
  ) {
    flags.push({
      severity: "blocker",
      code: "below_floor_margin",
      message: `Unviable: margin (${monthlyGrossMarginPct}% monthly / ${termGrossMarginPct}% term) is below the ${costs.floorMarginPct}% floor margin.`,
    });
  }

  if (capacityOverloaded) {
    flags.push({
      severity: "blocker",
      code: "capacity_overloaded",
      message: `Capacity blocker: ${capacityScopeLabel} would reach ${projectedUtilizationPct}% utilization (${projectedCommittedHours}h / ${capacityHours}h).`,
    });
  } else if (capacityHours === 0) {
    flags.push({
      severity: "warning",
      code: "no_active_managers",
      message:
        "No active manager codes found in Platform Team; add or assign a manager before kickoff.",
    });
  } else if (capacityWarning) {
    flags.push({
      severity: "warning",
      code: "capacity_tight",
      message: `Tight delivery capacity: ${capacityScopeLabel} reaches ${projectedUtilizationPct}% utilization.`,
    });
  }

  if (setupLaborCostInr > 0 && commercial.setupFeeInr < setupLaborCostInr) {
    flags.push({
      severity: "warning",
      code: "setup_underpriced",
      message: `Setup fee (${formatInr(commercial.setupFeeInr)}) does not cover estimated setup labor (${formatInr(setupLaborCostInr)}).`,
    });
  }

  if (exceedsStatedBudget && business) {
    flags.push({
      severity: "warning",
      code: "budget_mismatch",
      message: `Monthly retainer (${formatInr(commercial.monthlyInr)}) exceeds prospect's stated monthly budget (${formatInr(business.monthlyBudgetInr)}).`,
    });
  }

  if (business && commercial.durationMonths * 30 < business.salesCycleDays * 1.5) {
    flags.push({
      severity: "warning",
      code: "short_term_vs_cycle",
      message: `${commercial.durationMonths}-month term is short relative to a ${business.salesCycleDays}-day sales cycle; consider at least ${Math.min(12, Math.max(3, Math.ceil((business.salesCycleDays * 1.5) / 30)))} months.`,
    });
  }

  if (hasApprovedAudit === false) {
    flags.push({
      severity: "warning",
      code: "missing_approved_audit",
      message:
        "No approved Growth Audit linked. Proposal will abstain from unverified audit claims until an approved audit is attached.",
    });
  }

  // Actionable quantified suggestions
  if (monthlyGrossMarginPct < costs.floorMarginPct && minMonthlyForFloorInr > commercial.monthlyInr) {
    suggestions.push({
      code: "raise_to_floor",
      label: `Raise retainer to ${formatInr(minMonthlyForFloorInr)}/mo`,
      detail: `Meets ${costs.floorMarginPct}% floor margin at current ${costs.deliveryHoursPerMonth}h/mo scope.`,
      patch: { monthlyInr: minMonthlyForFloorInr },
    });
  }

  if (monthlyGrossMarginPct < costs.targetMarginPct && targetMonthlyInr > commercial.monthlyInr) {
    suggestions.push({
      code: "raise_to_target",
      label: `Price to target margin (${formatInr(targetMonthlyInr)}/mo)`,
      detail: `Hits ${costs.targetMarginPct}% target gross margin with headroom for delivery variance.`,
      patch: { monthlyInr: targetMonthlyInr },
    });
  }

  if (
    mode === "managed" &&
    (monthlyGrossMarginPct < costs.floorMarginPct ||
      capacityOverloaded ||
      exceedsStatedBudget)
  ) {
    const assistedHours = Math.max(8, Math.round(costs.deliveryHoursPerMonth * 0.55));
    suggestions.push({
      code: "switch_assisted",
      label: `Switch to Assisted GTM (${assistedHours}h/mo)`,
      detail:
        "Moves execution tasks to client team while Marvoz runs strategy, signals, and playbooks—cutting delivery hours ~45%.",
      patch: { mode: "assisted", deliveryHoursPerMonth: assistedHours },
    });
  }

  if (
    monthlyGrossMarginPct < costs.floorMarginPct &&
    maxHoursAtCurrentPrice >= 8 &&
    maxHoursAtCurrentPrice < costs.deliveryHoursPerMonth
  ) {
    suggestions.push({
      code: "trim_hours",
      label: `Trim scope to ${maxHoursAtCurrentPrice}h/mo`,
      detail: `Keeps monthly price at ${formatInr(commercial.monthlyInr)} while meeting the ${costs.floorMarginPct}% floor margin.`,
      patch: { deliveryHoursPerMonth: maxHoursAtCurrentPrice },
    });
  }

  if (recommendedSetupMinInr > commercial.setupFeeInr) {
    suggestions.push({
      code: "raise_setup",
      label: `Raise setup fee to ${formatInr(recommendedSetupMinInr)}`,
      detail: `Covers ${costs.setupHours}h onboarding/setup at ${costs.floorMarginPct}% margin.`,
      patch: { setupFeeInr: recommendedSetupMinInr },
    });
  }

  if (business && commercial.durationMonths * 30 < business.salesCycleDays * 1.5) {
    const suggestedMonths = Math.min(
      12,
      Math.max(3, Math.ceil((business.salesCycleDays * 1.5) / 30)),
    );
    suggestions.push({
      code: "extend_duration",
      label: `Extend term to ${suggestedMonths} months`,
      detail: `Aligns commitment window with ${business.salesCycleDays}-day sales cycle.`,
      patch: { durationMonths: suggestedMonths },
    });
  }

  const viable =
    monthlyGrossProfitInr > 0 &&
    termGrossProfitInr > 0 &&
    monthlyGrossMarginPct >= costs.floorMarginPct &&
    termGrossMarginPct >= costs.floorMarginPct &&
    !capacityOverloaded;

  return {
    viable,
    monthlyLaborCostInr,
    monthlyDirectCostInr,
    setupLaborCostInr,
    amortizedSetupCostInr,
    amortizedSetupRevenueInr,
    monthlyGrossProfitInr,
    monthlyGrossMarginPct,
    termTotalRevenueInr,
    termTotalCostInr,
    termGrossProfitInr,
    termGrossMarginPct,
    effectiveHourlyYieldInr,
    minMonthlyForFloorInr,
    targetMonthlyInr,
    recommendedSetupMinInr,
    maxHoursAtCurrentPrice,
    capacityScopeLabel,
    currentCommittedHours,
    projectedCommittedHours,
    capacityHours,
    currentUtilizationPct,
    projectedUtilizationPct,
    capacityOverloaded,
    capacityWarning,
    exceedsStatedBudget,
    requiredDealsToBreakEven,
    flags,
    suggestions,
  };
}

// ============================================================================
// Deterministic Commercial Recommendation & Client-Safe Proposal Builder
// ============================================================================

function recommendEngagement(params: {
  target: Target;
  acquisition: Item | null;
  auditItem: Item | null;
  business: BusinessInputs;
  assumptions: PricingAssumptions;
  capacity: AgencyCapacitySnapshot;
  assignedManagerId: string;
}): PricingRecommendationResult {
  const {
    target,
    acquisition,
    auditItem,
    business,
    assumptions,
    capacity,
    assignedManagerId,
  } = params;

  const rationale: string[] = [];
  const missingData: string[] = [];

  if (!acquisition) {
    missingData.push(
      "No Acquisition qualification record exists yet for this prospect.",
    );
  } else if (acquisition.status !== "qualified") {
    missingData.push(
      `Prospect Acquisition status is '${acquisition.status}' rather than 'qualified'.`,
    );
  }

  const hasApprovedAudit = Boolean(auditItem && auditItem.status === "approved");
  if (!auditItem) {
    missingData.push(
      "No Growth Audit linked. Proposal will omit audit-specific findings until an approved audit is attached.",
    );
  } else if (!hasApprovedAudit) {
    missingData.push(
      `Linked Growth Audit '${auditItem.title}' is still '${auditItem.status}' (not approved); unapproved draft audit text is excluded from client-facing proposal.`,
    );
  }

  if (business.monthlyBudgetInr === 0) {
    missingData.push(
      "Prospect monthly budget is undisclosed (₹0); pricing is anchored on delivery scope and target margin.",
    );
  }

  // 1) Decide Managed vs Assisted GTM
  let managedScore = 0;
  let assistedScore = 0;

  if (
    business.salesCapacity === "none" ||
    business.salesCapacity === "founder_led"
  ) {
    managedScore += 3;
    rationale.push(
      `Sales capacity is '${business.salesCapacity.replace("_", " ")}', favoring Managed GTM so Marvoz owns end-to-end execution.`,
    );
  } else {
    assistedScore += 3;
    rationale.push(
      `Prospect has an internal '${business.salesCapacity.replace("_", " ")}' capable of executing guided outreach under Assisted GTM.`,
    );
  }

  if (business.salesReadiness === "early") {
    managedScore += 2;
    rationale.push(
      "Early sales readiness requires hands-on playbook setup, messaging governance, and campaign execution.",
    );
  } else if (business.salesReadiness === "ready") {
    assistedScore += 2;
    rationale.push(
      "Ready internal sales process supports Assisted GTM co-execution.",
    );
  }

  if (business.monthlyBudgetInr > 0 && business.monthlyBudgetInr < 120_000) {
    assistedScore += 2;
    rationale.push(
      `Stated monthly budget (${formatInr(business.monthlyBudgetInr)}) aligns better with Assisted GTM scope.`,
    );
  } else if (business.monthlyBudgetInr >= 180_000) {
    managedScore += 2;
  }

  const acqService = asStr(acquisition?.data.service).toLowerCase();
  if (acqService.includes("managed")) {
    managedScore += 1;
    rationale.push("Aligns with Acquisition recommended service (Managed GTM).");
  } else if (acqService.includes("assisted")) {
    assistedScore += 1;
    rationale.push("Aligns with Acquisition recommended service (Assisted GTM).");
  }

  if (
    capacity.poolUtilizationPct > 85 &&
    (business.salesCapacity === "small_team" ||
      business.salesCapacity === "established_team")
  ) {
    assistedScore += 2;
    rationale.push(
      `Agency delivery pool is at ${capacity.poolUtilizationPct}% utilization; Assisted GTM preserves manager bandwidth.`,
    );
  }

  const mode: Mode = managedScore >= assistedScore ? "managed" : "assisted";

  // 2) Channel plan tailored to business model, deal value, and mode
  const isHighTicket = business.avgDealValueInr >= 500_000;
  const execOwner: ChannelPlanEntry["owner"] =
    mode === "managed" ? "marvoz" : "client";
  const sharedOwner: ChannelPlanEntry["owner"] =
    mode === "managed" ? "marvoz" : "shared";

  const channels: ChannelPlanEntry[] = [
    {
      channel: "Account-Based Outbound Email",
      role: "primary",
      cadence: "3-touch personalized sequence per verified account",
      monthlyVolume: isHighTicket
        ? "40–60 researched accounts / month"
        : "80–120 researched accounts / month",
      owner: execOwner,
    },
    {
      channel: "LinkedIn Decision-Maker Outreach",
      role: "primary",
      cadence: "Executive connection + context-led follow-up",
      monthlyVolume: isHighTicket
        ? "30–50 buyer conversations / month"
        : "50–80 buyer conversations / month",
      owner: sharedOwner,
    },
    {
      channel:
        business.businessModel === "manufacturing_industrial" ||
        business.businessModel === "enterprise_tech"
          ? "Tender, RFQ & Buying-Signal Monitoring"
          : "Buyer Intent & Trigger Signal Monitoring",
      role: "primary",
      cadence: "Weekly verified signal briefings & account prioritization",
      monthlyVolume: "15–30 qualified trigger alerts / month",
      owner: "marvoz",
    },
  ];

  if (
    business.businessModel === "distribution_wholesale" ||
    business.businessModel === "manufacturing_industrial" ||
    business.businessModel === "services_agency"
  ) {
    channels.push({
      channel: "Direct Follow-Up (WhatsApp / Phone Warm Touches)",
      role: "secondary",
      cadence: "Opt-in warm follow-up on engaged buyers & meeting reminders",
      monthlyVolume: "20–40 warm follow-ups / month",
      owner: execOwner,
    });
  } else {
    channels.push({
      channel: "Proof Assets & Buyer Enablement Briefs",
      role: "secondary",
      cadence: "Bi-weekly tailored account briefs & case proof packaging",
      monthlyVolume: "2–4 buyer enablement assets / month",
      owner: "marvoz",
    });
  }

  // 3) Duration calibrated to sales cycle
  const durationMonths =
    business.salesCycleDays >= 150
      ? 6
      : business.salesCycleDays >= 75
        ? 6
        : 3;

  // 4) Cost baseline from shared admin assumptions
  const hourlyCostInr = defaultHourlyCostInr(assumptions);
  const deliveryHoursPerMonth =
    mode === "managed"
      ? assumptions.managedHoursPerClient + (isHighTicket ? 6 : 0)
      : assumptions.assistedHoursPerClient + (isHighTicket ? 4 : 0);
  const setupHours =
    mode === "managed"
      ? business.salesReadiness === "early"
        ? 24
        : 18
      : business.salesReadiness === "early"
        ? 16
        : 12;

  const aiEnrichmentCostInr = Math.round(
    assumptions.aiToolCostPerClientInr * (isHighTicket ? 1.25 : 1),
  );
  const toolsCostInr = mode === "managed" ? 6_000 : 3_500;
  const outreachCostInr = mode === "managed" ? 5_000 : 2_000;
  const contentCostInr = mode === "managed" ? 8_000 : 4_000;
  const otherCostInr = 0;

  const costs: CostInputs = {
    deliveryHoursPerMonth,
    hourlyCostInr,
    setupHours,
    aiEnrichmentCostInr,
    toolsCostInr,
    outreachCostInr,
    contentCostInr,
    otherCostInr,
    assignedManagerId,
    floorMarginPct: assumptions.floorGrossMarginPct,
    targetMarginPct: assumptions.targetGrossMarginPct,
  };

  // 5) Commercial pricing derived from target margin & sanity-checked
  const monthlyDirectCost =
    deliveryHoursPerMonth * hourlyCostInr +
    aiEnrichmentCostInr +
    toolsCostInr +
    outreachCostInr +
    contentCostInr +
    otherCostInr;
  const setupDirectCost = setupHours * hourlyCostInr;
  const targetDivisor = Math.max(0.1, 1 - assumptions.targetGrossMarginPct / 100);
  const floorDivisor = Math.max(0.1, 1 - assumptions.floorGrossMarginPct / 100);

  let recommendedMonthly = roundToThousand(monthlyDirectCost / targetDivisor);
  if (mode === "managed") {
    recommendedMonthly = Math.max(120_000, recommendedMonthly);
  } else {
    recommendedMonthly = Math.max(65_000, recommendedMonthly);
  }

  // If prospect stated a budget that still clears floor margin, respect budget proximity
  const minFloorMonthly = roundToThousand(monthlyDirectCost / floorDivisor);
  if (
    business.monthlyBudgetInr > 0 &&
    business.monthlyBudgetInr >= minFloorMonthly &&
    business.monthlyBudgetInr < recommendedMonthly
  ) {
    recommendedMonthly = roundToThousand(business.monthlyBudgetInr);
    rationale.push(
      `Retainer calibrated to stated budget (${formatInr(recommendedMonthly)}/mo) while clearing the ${assumptions.floorGrossMarginPct}% floor margin.`,
    );
  }

  const setupFeeInr = Math.max(
    mode === "managed" ? 45_000 : 30_000,
    roundToThousand(setupDirectCost / targetDivisor),
  );

  // Optional performance incentive for high-ACV or budget-constrained deals
  const suggestIncentive =
    isHighTicket ||
    (business.monthlyBudgetInr > 0 &&
      business.monthlyBudgetInr < recommendedMonthly);
  const incentive: IncentiveTerms = suggestIncentive
    ? {
        enabled: true,
        type: isHighTicket ? "per_qualified_meeting" : "milestone_bonus",
        amountInr: isHighTicket
          ? Math.min(25_000, Math.max(5_000, roundToThousand(business.avgDealValueInr * 0.01)))
          : 25_000,
        ratePct: 0,
        trigger: isHighTicket
          ? "Per buyer-confirmed qualified discovery meeting with ICP decision-maker"
          : "Upon achieving agreed quarterly qualified pipeline milestone",
        capInr: Math.round(recommendedMonthly * 1.5),
      }
    : {
        enabled: false,
        type: "none",
        amountInr: 0,
        ratePct: 0,
        trigger: "",
        capInr: null,
      };

  const commercial: CommercialTerms = {
    setupFeeInr,
    monthlyInr: recommendedMonthly,
    billingCadence: "monthly",
    durationMonths,
    incentive,
  };

  // 6) Scope, deliverables, exclusions, responsibilities
  const scope =
    mode === "managed"
      ? [
          `ICP calibration, messaging architecture, and GTM Business DNA for ${business.targetMarket}`,
          "End-to-end target account research, buyer contact verification, and trigger signal monitoring",
          "Multi-channel outreach execution with mandatory client approval gates before launch",
          "Reply triage, buyer qualification, meeting coordination, and pipeline attribution tracking",
          "Weekly operational review and monthly executive performance reporting",
        ]
      : [
          `ICP calibration, messaging playbooks, and GTM Business DNA for ${business.targetMarket}`,
          "Weekly curated target lists, verified buying signals, and personalized outreach drafts",
          "Guided co-execution workflow with client-owned outreach & follow-up tasks in Client Portal",
          "Deal desk review, objection handling briefs, and attribution analytics",
          "Bi-weekly coaching cadence and monthly GTM performance reporting",
        ];

  const deliverables =
    mode === "managed"
      ? [
          "Week 1–2: Approved GTM Playbook, ICP Target List, and Messaging Templates",
          "Weekly: Buying-Signal Digest, Active Pipeline Summary, and Approval Queue",
          "Ongoing: Managed outreach execution, reply handling, and qualified meeting handoffs",
          "Monthly: Client-Safe Revenue & Attribution Report with next-month optimization plan",
        ]
      : [
          "Week 1–2: Approved GTM Playbook, Sequence Templates, and Client Execution Checklist",
          "Weekly: Researched Target Batch, Signal Briefs, and Ready-to-Send Copy Drafts",
          "Bi-weekly: Sales Team Review & Conversion Calibration Session",
          "Monthly: Client-Safe Pipeline & Funnel Performance Report",
        ];

  const exclusions = [
    "Paid advertising media spend (Google/LinkedIn/Meta ad budgets)",
    "Third-party client CRM, telephony, or software subscription licenses",
    "Legal contract drafting, pricing negotiation, or binding commercial sign-off on client's behalf",
    "Guaranteed closed-won revenue or unsolicited spam outreach without approval gates",
  ];

  const marvozResponsibilities =
    mode === "managed"
      ? [
          "Own target research, buying-signal discovery, copy drafting, and multi-channel execution",
          "Enforce audience, copy, and commercial approval gates prior to external outreach",
          "Maintain weekly reporting cadence, attribution tracking, and conversion optimization",
        ]
      : [
          "Deliver verified account intelligence, trigger signals, playbooks, and ready-to-use copy",
          "Configure assisted workflows, approval gates, and client task queues",
          "Run bi-weekly reviews to optimize messaging, reply rates, and funnel conversion",
        ];

  const clientResponsibilities =
    mode === "managed"
      ? [
          "Review and approve ICP audiences, messaging templates, and proof claims within 48 business hours",
          "Provide authorized sender domain/inbox access, brand assets, and subject-matter inputs",
          "Attend qualified buyer meetings promptly and share post-meeting feedback & deal outcomes",
        ]
      : [
          "Assign an internal sales owner to execute client-assigned outreach and follow-up tasks weekly",
          "Approve ICP targets and messaging drafts within 48 business hours",
          "Log meeting outcomes and pipeline stage updates so attribution and playbooks stay accurate",
        ];

  const simulation = computeProfitabilitySimulation({
    mode,
    commercial,
    costs,
    capacity,
    business,
    hasApprovedAudit,
  });

  const proposalText = buildSafeProposalMarkdown({
    company: target.company,
    business,
    mode,
    channels,
    commercial,
    scope,
    deliverables,
    exclusions,
    marvozResponsibilities,
    clientResponsibilities,
    approvedAuditText:
      hasApprovedAudit && auditItem ? asStr(auditItem.data.text) : "",
    approvedAuditTitle:
      hasApprovedAudit && auditItem ? auditItem.title : "",
  });

  return {
    targetId: target.id,
    company: target.company,
    auditId: auditItem?.id ?? "",
    auditStatus: auditItem?.status ?? "none",
    mode,
    channels,
    commercial,
    scope,
    deliverables,
    exclusions,
    marvozResponsibilities,
    clientResponsibilities,
    costs,
    simulation,
    rationale,
    missingData,
    proposalText,
  };
}

/**
 * Generates strictly client-safe commercial proposal markdown.
 * NEVER includes internal agency costs, hourly rates, internal margins,
 * floor margins, capacity utilization, or unapproved draft audit content.
 */
function buildSafeProposalMarkdown(params: {
  company: string;
  business: BusinessInputs;
  mode: Mode;
  channels: ChannelPlanEntry[];
  commercial: CommercialTerms;
  scope: string[];
  deliverables: string[];
  exclusions: string[];
  marvozResponsibilities: string[];
  clientResponsibilities: string[];
  approvedAuditText: string;
  approvedAuditTitle: string;
}): string {
  const {
    company,
    business,
    mode,
    channels,
    commercial,
    scope,
    deliverables,
    exclusions,
    marvozResponsibilities,
    clientResponsibilities,
    approvedAuditText,
    approvedAuditTitle,
  } = params;

  const modeLabel = mode === "managed" ? "Managed GTM" : "Assisted GTM";
  const termTotal =
    commercial.setupFeeInr + commercial.monthlyInr * commercial.durationMonths;
  const billingLabel =
    commercial.billingCadence === "quarterly"
      ? `Quarterly (${formatInr(commercial.monthlyInr * 3)} / quarter)`
      : `Monthly (${formatInr(commercial.monthlyInr)} / month)`;

  const incentiveLine = (() => {
    const inc = commercial.incentive;
    if (!inc.enabled || inc.type === "none") {
      return "None (fixed setup + retainer structure)";
    }
    const base =
      inc.type === "revenue_share_pct"
        ? `${inc.ratePct}% performance share`
        : `${formatInr(inc.amountInr)} (${inc.type.replace(/_/g, " ")})`;
    const cap = inc.capInr ? ` · Capped at ${formatInr(inc.capInr)}` : "";
    const trigger = inc.trigger ? ` — ${inc.trigger}` : "";
    return `${base}${cap}${trigger}`;
  })();

  const lines: string[] = [
    `# Commercial Proposal — ${company}`,
    "",
    `**Prepared by:** Marvoz  `,
    `**Engagement Model:** ${modeLabel}  `,
    `**Target Market:** ${business.targetMarket}  `,
    `**Industry Model:** ${businessModelLabel(business.businessModel)}  `,
    `**Proposed Term:** ${commercial.durationMonths} months`,
    "",
    "## 1. Executive Context",
    `This proposal outlines a ${commercial.durationMonths}-month **${modeLabel}** engagement for **${company}** focused on ${business.targetMarket}. The program is designed around a ${business.salesCycleDays}-day typical sales cycle${business.revenueGoalInr > 0 ? ` and a stated 12-month growth objective of ${formatInr(business.revenueGoalInr)}` : ""}.`,
    "",
  ];

  if (approvedAuditText.trim()) {
    const cleanAuditExcerpt = approvedAuditText
      .trim()
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .slice(0, 6)
      .join("\n");
    lines.push(
      `### Approved Growth Audit Context (${approvedAuditTitle})`,
      cleanAuditExcerpt,
      "",
    );
  }

  lines.push(
    "## 2. Recommended Channel Plan",
    "| Channel | Priority | Cadence | Target Volume | Owner |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const ch of channels) {
    const ownerLabel =
      ch.owner === "marvoz"
        ? "Marvoz"
        : ch.owner === "client"
          ? company
          : "Shared";
    lines.push(
      `| ${ch.channel.replace(/\|/g, "/")} | ${ch.role === "primary" ? "Primary" : "Secondary"} | ${ch.cadence.replace(/\|/g, "/")} | ${ch.monthlyVolume.replace(/\|/g, "/")} | ${ownerLabel} |`,
    );
  }

  lines.push("", "## 3. Scope of Engagement");
  for (const s of scope) lines.push(`- ${s}`);

  lines.push("", "## 4. Deliverables");
  for (const d of deliverables) lines.push(`- ${d}`);

  lines.push(
    "",
    "## 5. Commercial Investment",
    `- **One-Time Setup & Onboarding Fee:** ${formatInr(commercial.setupFeeInr)}`,
    `- **Monthly Retainer:** ${formatInr(commercial.monthlyInr)} / month`,
    `- **Billing Cadence:** ${billingLabel}`,
    `- **Commitment Duration:** ${commercial.durationMonths} months`,
    `- **Estimated Term Retainer + Setup Total:** ${formatInr(termTotal)} (excluding applicable taxes & optional performance incentives)`,
    `- **Performance Incentive:** ${incentiveLine}`,
    "",
    "## 6. Responsibilities",
    "### Marvoz Responsibilities",
  );
  for (const r of marvozResponsibilities) lines.push(`- ${r}`);

  lines.push("", `### ${company} Responsibilities`);
  for (const r of clientResponsibilities) lines.push(`- ${r}`);

  lines.push("", "## 7. Explicit Exclusions");
  for (const e of exclusions) lines.push(`- ${e}`);

  lines.push(
    "",
    "## 8. Kickoff & Governance",
    "1. Written proposal acceptance & scope confirmation.",
    "2. Client onboarding intake, GTM Business DNA calibration, and approval-gate setup.",
    "3. Retainer kickoff and launch of approved channels (no automated billing or external outreach without explicit client sign-off).",
  );

  return lines.join("\n").trim();
}

// ============================================================================
// Hashing, Freshness & Item Normalization
// ============================================================================

function computeCommercialHash(input: {
  targetId: string;
  auditId: string;
  mode: Mode;
  business: BusinessInputs;
  channels: ChannelPlanEntry[];
  commercial: CommercialTerms;
  scope: string[];
  deliverables: string[];
  exclusions: string[];
  marvozResponsibilities: string[];
  clientResponsibilities: string[];
  text: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        targetId: input.targetId,
        auditId: input.auditId,
        mode: input.mode,
        business: input.business,
        channels: input.channels,
        commercial: input.commercial,
        scope: input.scope,
        deliverables: input.deliverables,
        exclusions: input.exclusions,
        marvozResponsibilities: input.marvozResponsibilities,
        clientResponsibilities: input.clientResponsibilities,
        text: input.text.trim(),
      }),
    )
    .digest("hex");
}

function defaultBusinessInputs(target?: Target): BusinessInputs {
  return {
    businessModel: "b2b_saas",
    avgDealValueInr: 500_000,
    grossMarginPct: 70,
    revenueGoalInr: 10_000_000,
    salesCycleDays: 60,
    targetMarket: target?.angle || "B2B Mid-Market & Enterprise",
    monthlyBudgetInr: 0,
    salesCapacity: "founder_led",
    salesReadiness: "developing",
    notes: "",
  };
}

function hydrateProposal(
  item: Item,
  ctx: Context,
  labItems: Item[],
  capacity: AgencyCapacitySnapshot,
  assumptions: PricingAssumptions,
): PricingProposalSummary {
  const d = item.data;
  const target = ctx.campaign.targets.find((t) => t.id === item.targetId);
  const mode: Mode = d.mode === "assisted" ? "assisted" : "managed";

  const businessParsed = businessInputsSchema.safeParse(d.business);
  const business: BusinessInputs = businessParsed.success
    ? businessParsed.data
    : defaultBusinessInputs(target);

  const channelsParsed = z
    .array(channelPlanEntrySchema)
    .safeParse(d.channels);
  const channels: ChannelPlanEntry[] = channelsParsed.success
    ? channelsParsed.data
    : [];

  const commercialParsed = commercialTermsSchema.safeParse(d.commercial);
  const monthlyFallback = Math.max(0, Math.round(asNum(d.monthlyInr, 0)));
  const commercial: CommercialTerms = commercialParsed.success
    ? commercialParsed.data
    : {
        setupFeeInr: Math.max(0, Math.round(asNum(d.setupFeeInr, 0))),
        monthlyInr: monthlyFallback,
        billingCadence: "monthly",
        durationMonths: Math.max(1, Math.round(asNum(d.durationMonths, 6))),
        incentive: {
          enabled: false,
          type: "none",
          amountInr: 0,
          ratePct: 0,
          trigger: "",
          capInr: null,
        },
      };

  const costsParsed = costInputsSchema.safeParse(d.costs);
  const costs: CostInputs = costsParsed.success
    ? costsParsed.data
    : {
        deliveryHoursPerMonth:
          mode === "managed"
            ? assumptions.managedHoursPerClient
            : assumptions.assistedHoursPerClient,
        hourlyCostInr: defaultHourlyCostInr(assumptions),
        setupHours: mode === "managed" ? 18 : 12,
        aiEnrichmentCostInr: assumptions.aiToolCostPerClientInr,
        toolsCostInr: mode === "managed" ? 6_000 : 3_500,
        outreachCostInr: mode === "managed" ? 5_000 : 2_000,
        contentCostInr: mode === "managed" ? 8_000 : 4_000,
        otherCostInr: 0,
        assignedManagerId: "",
        floorMarginPct: assumptions.floorGrossMarginPct,
        targetMarginPct: assumptions.targetGrossMarginPct,
      };

  const scope = asStrArray(d.scope);
  const deliverables = asStrArray(d.deliverables);
  const exclusions = asStrArray(d.exclusions);
  const marvozResponsibilities = asStrArray(d.marvozResponsibilities);
  const clientResponsibilities = asStrArray(d.clientResponsibilities);
  const auditId = asStr(d.auditId);
  const linkedAudit = auditId
    ? labItems.find(
        (i) =>
          i.kind === "growth_audit" &&
          i.id === auditId &&
          i.targetId === item.targetId,
      ) ?? null
    : null;
  const text = asStr(d.text);
  const status: PricingProposalSummary["status"] =
    item.status === "accepted"
      ? "accepted"
      : item.status === "approved"
        ? "approved"
        : "draft";

  const simulation = computeProfitabilitySimulation({
    mode,
    commercial,
    costs,
    capacity,
    business,
    hasApprovedAudit: Boolean(linkedAudit && linkedAudit.status === "approved"),
  });

  const currentHash = computeCommercialHash({
    targetId: item.targetId,
    auditId,
    mode,
    business,
    channels,
    commercial,
    scope,
    deliverables,
    exclusions,
    marvozResponsibilities,
    clientResponsibilities,
    text,
  });

  const freshness = evaluateFreshness({
    status,
    target,
    labItems,
    targetId: item.targetId,
    auditId,
    linkedAudit,
    currentHash,
    approvedHash: asStr(d.approvedHash),
    approvedAuditUpdatedAt: asStr(d.approvedAuditUpdatedAt),
    approvedAuditStatus: asStr(d.approvedAuditStatus),
    simulation,
    overrideUnviableReason: asStr(d.overrideUnviableReason),
  });

  const historyRaw = Array.isArray(d.acceptanceHistory)
    ? d.acceptanceHistory
    : [];
  const acceptanceHistory: AcceptanceRecord[] = historyRaw
    .filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
    )
    .map((entry) => ({
      version: Math.max(1, Math.round(asNum(entry.version, 1))),
      acceptedAt: asStr(entry.acceptedAt),
      acceptedBy: asStr(entry.acceptedBy),
      acceptedByClient: asStr(entry.acceptedByClient),
      acceptanceNote: asStr(entry.acceptanceNote),
      convertedClientId: asStr(entry.convertedClientId),
      convertedClientName: asStr(entry.convertedClientName),
      retainerId: asStr(entry.retainerId),
      onboardingLinkId: asStr(entry.onboardingLinkId),
      monthlyInr: Math.max(0, Math.round(asNum(entry.monthlyInr, 0))),
      setupFeeInr: Math.max(0, Math.round(asNum(entry.setupFeeInr, 0))),
      mode: entry.mode === "assisted" ? "assisted" : "managed",
    }));

  return {
    id: item.id,
    targetId: item.targetId,
    company: target?.company || asStr(d.company, item.title),
    title: item.title,
    status,
    due: item.due,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    version: Math.max(1, Math.round(asNum(d.version, 1))),
    mode,
    monthlyInr: commercial.monthlyInr,
    setupFeeInr: commercial.setupFeeInr,
    durationMonths: commercial.durationMonths,
    billingCadence: commercial.billingCadence,
    auditId,
    auditStatus: linkedAudit?.status ?? (auditId ? "missing" : "none"),
    text,
    business,
    channels,
    commercial,
    scope,
    deliverables,
    exclusions,
    marvozResponsibilities,
    clientResponsibilities,
    costs,
    simulation,
    freshness,
    approvedAt: asStr(d.approvedAt),
    approvedBy: asStr(d.approvedBy),
    approvedVersion:
      typeof d.approvedVersion === "number" ? d.approvedVersion : null,
    overrideUnviableReason: asStr(d.overrideUnviableReason),
    invalidatedAt: asStr(d.invalidatedAt),
    invalidationReason: asStr(d.invalidationReason),
    acceptedAt: asStr(d.acceptedAt),
    acceptedBy: asStr(d.acceptedBy),
    acceptedByClient: asStr(d.acceptedByClient),
    acceptanceNote: asStr(d.acceptanceNote),
    acceptedVersion:
      typeof d.acceptedVersion === "number" ? d.acceptedVersion : null,
    convertedClientId: asStr(d.convertedClientId),
    convertedClientName: asStr(d.convertedClientName),
    retainerId: asStr(d.retainerId),
    onboardingLinkId: asStr(d.onboardingLinkId),
    onboardingPath: asStr(d.onboardingPath),
    supersedesId: asStr(d.supersedesId),
    aiPolishedAt: asStr(d.aiPolishedAt),
    aiModel: asStr(d.aiModel),
    acceptanceHistory,
  };
}

function evaluateFreshness(params: {
  status: "draft" | "approved" | "accepted";
  target: Target | undefined;
  labItems: Item[];
  targetId: string;
  auditId: string;
  linkedAudit: Item | null;
  currentHash: string;
  approvedHash: string;
  approvedAuditUpdatedAt: string;
  approvedAuditStatus: string;
  simulation: ProfitabilitySimulation;
  overrideUnviableReason: string;
}): PricingFreshness {
  if (params.status !== "approved") {
    return { stale: false, reason: "" };
  }
  if (!params.target) {
    return {
      stale: true,
      reason: "Linked prospect target was removed from Growth Lab.",
    };
  }
  const acq = params.labItems.find(
    (i) => i.kind === "acquisition" && i.targetId === params.targetId,
  );
  if (
    params.target.review === "Excluded" ||
    acq?.status.toLowerCase() === "excluded"
  ) {
    return {
      stale: true,
      reason: "Linked prospect was marked excluded in Acquisition.",
    };
  }
  if (!params.approvedHash || params.currentHash !== params.approvedHash) {
    return {
      stale: true,
      reason: "Commercial terms or proposal text changed after approval.",
    };
  }
  if (params.auditId) {
    if (!params.linkedAudit) {
      return {
        stale: true,
        reason: "Linked Growth Audit was deleted after approval.",
      };
    }
    if (
      params.approvedAuditUpdatedAt &&
      params.linkedAudit.updatedAt !== params.approvedAuditUpdatedAt
    ) {
      return {
        stale: true,
        reason: "Linked Growth Audit was updated after approval.",
      };
    }
    if (
      params.approvedAuditStatus &&
      params.linkedAudit.status !== params.approvedAuditStatus
    ) {
      return {
        stale: true,
        reason: "Linked Growth Audit approval status changed after approval.",
      };
    }
  }
  if (!params.simulation.viable && !params.overrideUnviableReason.trim()) {
    return {
      stale: true,
      reason:
        "Engagement became unviable under current agency capacity or floor margin assumptions.",
    };
  }
  return { stale: false, reason: "" };
}

// ============================================================================
// Main Action Dispatcher
// ============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const labId = requireLabAdmin(ctx);
  const labItems = filterItemsForRole(items(labId), ctx.role);
  const assumptions = loadAssumptions();

  switch (action) {
    case "summary": {
      parseOrThrow(summarySchema, payload ?? {});
      const { capacity, existingClients } = loadAgencyCapacity(
        labId,
        assumptions,
      );
      const prospects = buildProspectContexts(ctx, labItems);
      const pricingItems = labItems.filter((i) => i.kind === "pricing");
      const proposals = pricingItems.map((item) =>
        hydrateProposal(item, ctx, labItems, capacity, assumptions),
      );
      const result: PricingSummaryResult = {
        labId,
        assumptions,
        capacity,
        prospects,
        existingClients,
        proposals,
      };
      return result;
    }

    case "save_settings": {
      const input = parseOrThrow(saveSettingsSchema, payload);
      const existingRaw =
        setting<Record<string, unknown>>(ASSUMPTIONS_SETTING_KEY) ?? {};
      const next: PricingAssumptions = {
        ...assumptions,
        ...input,
      };
      if (next.targetGrossMarginPct < next.floorGrossMarginPct) {
        throw new Problem(
          "Target gross margin cannot be lower than floor gross margin.",
          400,
        );
      }
      saveSetting(ASSUMPTIONS_SETTING_KEY, {
        ...existingRaw,
        ...next,
        updatedAt: new Date().toISOString(),
        updatedBy: ctx.actor,
      });
      audit(labId, ctx.actor, "pricing:settings_updated");
      return { assumptions: next };
    }

    case "recommend": {
      const input = parseOrThrow(recommendSchema, payload);
      const { target, acquisition } = requireEligibleTarget(
        ctx,
        labItems,
        input.targetId,
      );
      const auditItem = resolveLinkedAudit(
        labItems,
        target.id,
        input.auditId,
        true,
      );
      const { capacity } = loadAgencyCapacity(labId, assumptions);
      if (
        input.assignedManagerId &&
        !capacity.activeManagers.some((m) => m.id === input.assignedManagerId)
      ) {
        throw new Problem("Assigned manager is not active.", 400);
      }
      return recommendEngagement({
        target,
        acquisition,
        auditItem,
        business: input.business,
        assumptions,
        capacity,
        assignedManagerId: input.assignedManagerId,
      });
    }

    case "simulate": {
      const input = parseOrThrow(simulateSchema, payload);
      if (input.costs.targetMarginPct < input.costs.floorMarginPct) {
        throw new Problem(
          "Target margin cannot be lower than floor margin.",
          400,
        );
      }
      const { capacity } = loadAgencyCapacity(labId, assumptions);
      if (
        input.costs.assignedManagerId &&
        !capacity.activeManagers.some(
          (m) => m.id === input.costs.assignedManagerId,
        )
      ) {
        throw new Problem("Assigned manager is not active.", 400);
      }
      let hasApprovedAudit: boolean | undefined;
      if (input.targetId) {
        const auditItem = resolveLinkedAudit(
          labItems,
          input.targetId,
          input.auditId,
          false,
        );
        hasApprovedAudit = Boolean(
          auditItem && auditItem.status === "approved",
        );
      }
      return computeProfitabilitySimulation({
        mode: input.mode,
        commercial: input.commercial,
        costs: input.costs,
        capacity,
        business: input.business,
        hasApprovedAudit,
      });
    }

    case "save": {
      const input = parseOrThrow(saveSchema, payload);
      if (input.costs.targetMarginPct < input.costs.floorMarginPct) {
        throw new Problem(
          "Target margin cannot be lower than floor margin.",
          400,
        );
      }
      const { target } = requireEligibleTarget(ctx, labItems, input.targetId);
      const auditItem = resolveLinkedAudit(
        labItems,
        target.id,
        input.auditId,
        false,
      );
      const { capacity } = loadAgencyCapacity(labId, assumptions);
      if (
        input.costs.assignedManagerId &&
        !capacity.activeManagers.some(
          (m) => m.id === input.costs.assignedManagerId,
        )
      ) {
        throw new Problem("Assigned manager is not active.", 400);
      }

      const existing = input.id
        ? labItems.find((i) => i.kind === "pricing" && i.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Pricing proposal not found.", 404);
      }
      if (existing && existing.status === "accepted") {
        throw new Problem(
          "Accepted proposals are immutable. Create a new revision instead.",
          409,
        );
      }

      const hasApprovedAudit = Boolean(
        auditItem && auditItem.status === "approved",
      );
      const simulation = computeProfitabilitySimulation({
        mode: input.mode,
        commercial: input.commercial,
        costs: input.costs,
        capacity,
        business: input.business,
        hasApprovedAudit,
      });

      const generatedText = buildSafeProposalMarkdown({
        company: target.company,
        business: input.business,
        mode: input.mode,
        channels: input.channels,
        commercial: input.commercial,
        scope: input.scope,
        deliverables: input.deliverables,
        exclusions: input.exclusions,
        marvozResponsibilities: input.marvozResponsibilities,
        clientResponsibilities: input.clientResponsibilities,
        approvedAuditText:
          hasApprovedAudit && auditItem ? asStr(auditItem.data.text) : "",
        approvedAuditTitle:
          hasApprovedAudit && auditItem ? auditItem.title : "",
      });
      const text =
        input.regenerateText || !input.text?.trim()
          ? generatedText
          : input.text.trim();

      const contentHash = computeCommercialHash({
        targetId: target.id,
        auditId: auditItem?.id ?? "",
        mode: input.mode,
        business: input.business,
        channels: input.channels,
        commercial: input.commercial,
        scope: input.scope,
        deliverables: input.deliverables,
        exclusions: input.exclusions,
        marvozResponsibilities: input.marvozResponsibilities,
        clientResponsibilities: input.clientResponsibilities,
        text,
      });

      const now = new Date().toISOString();
      const prevVersion = existing
        ? Math.max(1, Math.round(asNum(existing.data.version, 1)))
        : 1;
      const wasApproved = existing?.status === "approved";
      const prevApprovedHash = existing ? asStr(existing.data.approvedHash) : "";
      const prevCostsHash = existing
        ? createHash("sha256")
            .update(JSON.stringify(existing.data.costs ?? {}))
            .digest("hex")
        : "";
      const nextCostsHash = createHash("sha256")
        .update(JSON.stringify(input.costs))
        .digest("hex");

      const invalidated =
        wasApproved &&
        (contentHash !== prevApprovedHash || nextCostsHash !== prevCostsHash);

      const nextStatus = invalidated
        ? "draft"
        : wasApproved
          ? "approved"
          : "draft";
      const nextVersion = invalidated ? prevVersion + 1 : prevVersion;

      const title =
        input.title?.trim() ||
        `${target.company} — ${input.mode === "managed" ? "Managed" : "Assisted"} GTM Proposal (v${nextVersion})`;
      const due =
        input.due !== undefined
          ? input.due
          : existing?.due || addDaysIso(todayIsoDate(), 30);

      const prevData = existing?.data ?? {};
      const saved = put(
        labId,
        {
          kind: "pricing",
          title,
          targetId: target.id,
          status: nextStatus,
          due,
          data: {
            ...prevData,
            adminOnly: true,
            company: target.company,
            monthlyInr: input.commercial.monthlyInr,
            setupFeeInr: input.commercial.setupFeeInr,
            durationMonths: input.commercial.durationMonths,
            billingCadence: input.commercial.billingCadence,
            mode: input.mode,
            text,
            version: nextVersion,
            contentHash,
            auditId: auditItem?.id ?? "",
            auditUpdatedAt: auditItem?.updatedAt ?? "",
            auditStatus: auditItem?.status ?? "none",
            business: input.business,
            channels: input.channels,
            commercial: input.commercial,
            scope: input.scope,
            deliverables: input.deliverables,
            exclusions: input.exclusions,
            marvozResponsibilities: input.marvozResponsibilities,
            clientResponsibilities: input.clientResponsibilities,
            costs: input.costs,
            simulation,
            updatedBy: ctx.actor,
            ...(invalidated
              ? {
                  approvedAt: "",
                  approvedBy: "",
                  approvedVersion: null,
                  approvedHash: "",
                  approvedAuditUpdatedAt: "",
                  approvedAuditStatus: "",
                  overrideUnviableReason: "",
                  invalidatedAt: now,
                  invalidationReason:
                    "Commercial terms, costs, or proposal text modified after approval; re-approval required.",
                }
              : {}),
          },
        },
        existing?.id,
      );

      audit(
        labId,
        ctx.actor,
        invalidated ? "pricing:saved_invalidated" : "pricing:saved",
      );
      return {
        item: saved,
        proposal: hydrateProposal(
          saved,
          ctx,
          labItems.map((i) => (i.id === saved.id ? saved : i)),
          capacity,
          assumptions,
        ),
        invalidated,
      };
    }

    case "polish_proposal": {
      const input = parseOrThrow(polishSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);
      if (existing.status === "accepted") {
        throw new Problem(
          "Accepted proposals are immutable. Create a new revision first.",
          409,
        );
      }

      const { capacity } = loadAgencyCapacity(labId, assumptions);
      const hydrated = hydrateProposal(
        existing,
        ctx,
        labItems,
        capacity,
        assumptions,
      );
      const linkedAudit = hydrated.auditId
        ? labItems.find(
            (i) =>
              i.kind === "growth_audit" &&
              i.id === hydrated.auditId &&
              i.targetId === hydrated.targetId,
          ) ?? null
        : null;
      const safeApprovedAuditExcerpt =
        linkedAudit && linkedAudit.status === "approved"
          ? asStr(linkedAudit.data.text).trim().slice(0, 1600)
          : "";

      // Strictly client-safe prompt: ZERO internal agency costs, hourly rates,
      // margins, floor margin, or manager capacity data.
      const prompt = [
        "You are an enterprise B2B commercial proposal editor for Marvoz.",
        `Rewrite and sharpen the client-facing commercial proposal below in a ${input.tone} tone.`,
        "Strict rules:",
        "- Keep EVERY commercial figure (setup fee, monthly retainer, billing cadence, duration, incentive) exact and unchanged.",
        "- Keep Managed GTM / Assisted GTM model, responsibilities, and explicit exclusions faithful.",
        "- Do NOT invent case studies, metrics, revenue guarantees, or unverified audit findings.",
        "- Do NOT mention internal agency costs, staffing rates, or margins.",
        "- Return clean Markdown only.",
        input.focus ? `Editorial focus: ${input.focus}` : "",
        "",
        `Prospect: ${hydrated.company}`,
        `Target Market: ${hydrated.business.targetMarket}`,
        `Industry Model: ${businessModelLabel(hydrated.business.businessModel)}`,
        `Engagement Mode: ${hydrated.mode === "managed" ? "Managed GTM" : "Assisted GTM"}`,
        safeApprovedAuditExcerpt
          ? `\nApproved Growth Audit Context:\n${safeApprovedAuditExcerpt}`
          : "\nNo approved Growth Audit attached — abstain from referencing audit findings.",
        "",
        "Current Commercial Proposal Draft:",
        hydrated.text,
      ]
        .filter(Boolean)
        .join("\n");

      let generated: { response: { text?: string }; model: string };
      try {
        generated = await generate(prompt, {
          config: { temperature: 0.35, maxOutputTokens: 2048 },
        });
      } catch (err) {
        if (err instanceof AiUnavailable) {
          throw new Problem(err.message, 503);
        }
        throw new Problem("Could not generate proposal draft with Gemini.", 502);
      }

      const polishedText = (generated.response.text || "").trim();
      if (polishedText.length < 40) {
        throw new Problem(
          "Gemini returned an empty proposal draft. Existing text was preserved.",
          502,
        );
      }

      const now = new Date().toISOString();
      const wasApproved = existing.status === "approved";
      const nextVersion = wasApproved
        ? hydrated.version + 1
        : hydrated.version;
      const nextHash = computeCommercialHash({
        targetId: hydrated.targetId,
        auditId: hydrated.auditId,
        mode: hydrated.mode,
        business: hydrated.business,
        channels: hydrated.channels,
        commercial: hydrated.commercial,
        scope: hydrated.scope,
        deliverables: hydrated.deliverables,
        exclusions: hydrated.exclusions,
        marvozResponsibilities: hydrated.marvozResponsibilities,
        clientResponsibilities: hydrated.clientResponsibilities,
        text: polishedText,
      });

      const saved = put(
        labId,
        {
          kind: "pricing",
          title: existing.title,
          targetId: existing.targetId,
          status: "draft",
          due: existing.due,
          data: {
            ...existing.data,
            adminOnly: true,
            text: polishedText,
            version: nextVersion,
            contentHash: nextHash,
            aiPolishedAt: now,
            aiModel: generated.model,
            updatedBy: ctx.actor,
            ...(wasApproved
              ? {
                  approvedAt: "",
                  approvedBy: "",
                  approvedVersion: null,
                  approvedHash: "",
                  approvedAuditUpdatedAt: "",
                  approvedAuditStatus: "",
                  overrideUnviableReason: "",
                  invalidatedAt: now,
                  invalidationReason:
                    "Proposal text polished with Gemini; admin re-approval required.",
                }
              : {}),
          },
        },
        existing.id,
      );

      audit(labId, ctx.actor, "pricing:polished_gemini");
      return {
        model: generated.model,
        proposal: hydrateProposal(
          saved,
          ctx,
          labItems.map((i) => (i.id === saved.id ? saved : i)),
          capacity,
          assumptions,
        ),
      };
    }

    case "approve": {
      const input = parseOrThrow(approveSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);
      if (existing.status === "accepted") {
        throw new Problem("Accepted proposals cannot be re-approved.", 409);
      }

      requireEligibleTarget(ctx, labItems, existing.targetId);
      const { capacity } = loadAgencyCapacity(labId, assumptions);
      const hydrated = hydrateProposal(
        existing,
        ctx,
        labItems,
        capacity,
        assumptions,
      );

      if (hydrated.text.trim().length < 40) {
        throw new Problem(
          "Proposal text must be at least 40 characters before approval.",
          400,
        );
      }

      const linkedAudit = hydrated.auditId
        ? labItems.find(
            (i) =>
              i.kind === "growth_audit" &&
              i.id === hydrated.auditId &&
              i.targetId === hydrated.targetId,
          ) ?? null
        : null;
      if (hydrated.auditId && !linkedAudit) {
        throw new Problem(
          "Linked Growth Audit no longer exists. Detach or link a valid audit before approval.",
          400,
        );
      }

      if (!hydrated.simulation.viable) {
        if (!input.overrideUnviable || input.overrideReason.trim().length < 8) {
          const blockers = hydrated.simulation.flags
            .filter((f) => f.severity === "blocker")
            .map((f) => f.message)
            .join(" ");
          throw new Problem(
            `Cannot approve unviable engagement. ${blockers} Adjust price/scope or provide an explicit admin override reason (8+ characters).`,
            400,
          );
        }
      }

      const contentHash = computeCommercialHash({
        targetId: hydrated.targetId,
        auditId: hydrated.auditId,
        mode: hydrated.mode,
        business: hydrated.business,
        channels: hydrated.channels,
        commercial: hydrated.commercial,
        scope: hydrated.scope,
        deliverables: hydrated.deliverables,
        exclusions: hydrated.exclusions,
        marvozResponsibilities: hydrated.marvozResponsibilities,
        clientResponsibilities: hydrated.clientResponsibilities,
        text: hydrated.text,
      });

      const now = new Date().toISOString();
      const saved = put(
        labId,
        {
          kind: "pricing",
          title: existing.title,
          targetId: existing.targetId,
          status: "approved",
          due: existing.due,
          data: {
            ...existing.data,
            adminOnly: true,
            monthlyInr: hydrated.commercial.monthlyInr,
            mode: hydrated.mode,
            text: hydrated.text,
            contentHash,
            simulation: hydrated.simulation,
            approvedAt: now,
            approvedBy: ctx.actor,
            approvedVersion: hydrated.version,
            approvedHash: contentHash,
            approvedAuditUpdatedAt: linkedAudit?.updatedAt ?? "",
            approvedAuditStatus: linkedAudit?.status ?? "",
            overrideUnviableReason: !hydrated.simulation.viable
              ? input.overrideReason.trim()
              : "",
            invalidatedAt: "",
            invalidationReason: "",
          },
        },
        existing.id,
      );

      audit(labId, ctx.actor, "pricing:approved");
      return {
        proposal: hydrateProposal(
          saved,
          ctx,
          labItems.map((i) => (i.id === saved.id ? saved : i)),
          capacity,
          assumptions,
        ),
      };
    }

    case "invalidate": {
      const input = parseOrThrow(invalidateSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);
      if (existing.status !== "approved") {
        throw new Problem("Only approved proposals can be invalidated.", 400);
      }
      const { capacity } = loadAgencyCapacity(labId, assumptions);
      const prevVersion = Math.max(
        1,
        Math.round(asNum(existing.data.version, 1)),
      );
      const now = new Date().toISOString();
      const saved = put(
        labId,
        {
          kind: "pricing",
          title: existing.title,
          targetId: existing.targetId,
          status: "draft",
          due: existing.due,
          data: {
            ...existing.data,
            adminOnly: true,
            version: prevVersion + 1,
            approvedAt: "",
            approvedBy: "",
            approvedVersion: null,
            approvedHash: "",
            approvedAuditUpdatedAt: "",
            approvedAuditStatus: "",
            overrideUnviableReason: "",
            invalidatedAt: now,
            invalidationReason:
              input.reason || "Approval revoked by admin for revision.",
          },
        },
        existing.id,
      );
      audit(labId, ctx.actor, "pricing:invalidated");
      return {
        proposal: hydrateProposal(
          saved,
          ctx,
          labItems.map((i) => (i.id === saved.id ? saved : i)),
          capacity,
          assumptions,
        ),
      };
    }

    case "accept": {
      const input = parseOrThrow(acceptSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);
      if (existing.status === "accepted") {
        throw new Problem(
          "This proposal version is already accepted. Create a new revision for updated commercial terms.",
          409,
        );
      }
      if (existing.status !== "approved") {
        throw new Problem(
          "Proposal must be explicitly approved by admin before recording acceptance.",
          400,
        );
      }

      const { capacity } = loadAgencyCapacity(labId, assumptions);
      const hydrated = hydrateProposal(
        existing,
        ctx,
        labItems,
        capacity,
        assumptions,
      );

      if (hydrated.version !== input.expectedVersion) {
        throw new Problem(
          `Version mismatch: expected v${input.expectedVersion}, current approved version is v${hydrated.version}. Refresh and review before accepting.`,
          409,
        );
      }

      if (hydrated.freshness.stale) {
        const now = new Date().toISOString();
        put(
          labId,
          {
            kind: "pricing",
            title: existing.title,
            targetId: existing.targetId,
            status: "draft",
            due: existing.due,
            data: {
              ...existing.data,
              adminOnly: true,
              version: hydrated.version + 1,
              approvedAt: "",
              approvedBy: "",
              approvedVersion: null,
              approvedHash: "",
              invalidatedAt: now,
              invalidationReason: hydrated.freshness.reason,
            },
          },
          existing.id,
        );
        audit(labId, ctx.actor, "pricing:stale_invalidated_on_accept");
        throw new Problem(
          `Approval is stale (${hydrated.freshness.reason}). Proposal moved back to draft for re-approval.`,
          409,
        );
      }

      const { target } = requireEligibleTarget(ctx, labItems, existing.targetId);

      // Validate assigned managers against active manager codes
      const activeMgrSet = new Set(capacity.activeManagers.map((m) => m.id));
      const requestedManagers =
        input.assignedManagerIds.length > 0
          ? input.assignedManagerIds
          : hydrated.costs.assignedManagerId
            ? [hydrated.costs.assignedManagerId]
            : [];
      const validManagerIds = Array.from(
        new Set(requestedManagers.filter((id) => activeMgrSet.has(id))),
      );
      if (requestedManagers.length > 0 && validManagerIds.length === 0) {
        throw new Problem(
          "None of the selected managers are active. Check Platform Team manager codes.",
          400,
        );
      }

      const now = new Date().toISOString();
      const startDate = input.startDate || now.slice(0, 10);
      const renewalDate = addMonthsIso(
        startDate,
        hydrated.commercial.durationMonths,
      );

      // Step 1 (non-nested): Resolve or create paid client workspace
      const candidateClientId =
        input.existingClientId || hydrated.convertedClientId || "";
      let convertedClientId = "";
      let convertedClientName = target.company;
      let createdNewClient = false;

      if (candidateClientId) {
        if (candidateClientId === labId) {
          throw new Problem(
            "Cannot convert a paid client into Marvoz Growth Lab itself.",
            400,
          );
        }
        const existingClient = readCampaign(candidateClientId);
        if (!existingClient) {
          throw new Problem("Selected target client workspace not found.", 404);
        }
        convertedClientId = existingClient.id;
        convertedClientName = campaignDisplayName(existingClient);
      } else {
        const created = createDynamicClient(
          target.company,
          safeHttpsWebsite(target.source),
          validManagerIds[0],
        );
        convertedClientId = created.id;
        convertedClientName = campaignDisplayName(created);
        createdNewClient = true;
      }

      // Configure service mode and manager assignments on the client workspace
      saveSetting("gtm:service:" + convertedClientId, {
        mode: hydrated.mode,
        managerIds: validManagerIds,
      });

      // Populate non-sensitive brief fields on newly created paid client workspace
      if (createdNewClient) {
        updateCampaign(convertedClientId, (current) => ({
          ...current,
          market: hydrated.business.targetMarket.slice(0, 2400),
          scope: hydrated.scope.join("; ").slice(0, 2400),
          exclusions: hydrated.exclusions.join("; ").slice(0, 2400),
          owner: (
            input.acceptedByClient ||
            target.buyer ||
            current.owner
          ).slice(0, 2400),
          terms: `${hydrated.mode === "managed" ? "Managed" : "Assisted"} GTM — ${hydrated.commercial.durationMonths}m (${hydrated.commercial.billingCadence}), approved Lab proposal v${hydrated.version}`.slice(
            0,
            2400,
          ),
        }));
      }

      // Step 2 (non-nested): Create onboarding link + kickoff task (no charging)
      let onboardingLinkId = "";
      let onboardingPath = "";
      if (input.createOnboarding) {
        const link = createOnboardingLink({ clientId: convertedClientId });
        onboardingLinkId = link.id;
        onboardingPath = `/onboard/${link.token}`;

        put(convertedClientId, {
          kind: "task",
          title: `Onboarding kickoff — ${convertedClientName} (${hydrated.mode === "managed" ? "Managed" : "Assisted"} GTM v${hydrated.version})`,
          status: "open",
          due: addDaysIso(startDate, 5),
          targetId: "",
          data: {
            owner: "staff",
            note: `Accepted proposal v${hydrated.version} (${hydrated.commercial.durationMonths} months). Complete client intake, Business DNA setup, and approval gates before outreach launch.`,
            outcome: "",
            sourcePricingId: existing.id,
          },
        });
      }

      // Step 3 (non-nested): Create active retainer (NO charging / NO auto-invoice)
      let retainerId = "";
      let retainerItem: Item | null = null;
      if (input.createRetainer) {
        const clientRetainers = items(convertedClientId, "retainer");

        // Cancel superseded retainer from a prior version of this proposal to avoid double-counting MRR
        const supersedesRetainerId = asStr(existing.data.supersedesRetainerId);
        if (supersedesRetainerId) {
          const priorRetainer = clientRetainers.find(
            (r) =>
              r.id === supersedesRetainerId &&
              (r.status === "active" || r.status === "renewal_due"),
          );
          if (priorRetainer) {
            put(
              convertedClientId,
              {
                kind: "retainer",
                title: priorRetainer.title,
                status: "cancelled",
                due: priorRetainer.due,
                targetId: "",
                data: {
                  ...priorRetainer.data,
                  notes: `${asStr(priorRetainer.data.notes)} Superseded by proposal v${hydrated.version} on ${startDate}.`.trim(),
                  supersededByPricingId: existing.id,
                  updatedBy: ctx.actor,
                },
              },
              priorRetainer.id,
            );
          }
        }

        // Idempotency guard for same pricingItemId + version
        const duplicateRetainer = clientRetainers.find(
          (r) =>
            asStr(r.data.pricingItemId) === existing.id &&
            asNum(r.data.pricingVersion, 0) === hydrated.version,
        );
        if (duplicateRetainer) {
          retainerId = duplicateRetainer.id;
          retainerItem = duplicateRetainer;
        } else {
          const cadenceAmount =
            hydrated.commercial.billingCadence === "quarterly"
              ? hydrated.commercial.monthlyInr * 3
              : hydrated.commercial.monthlyInr;
          const billingDayRaw = Number(startDate.slice(8, 10));
          const billingDay =
            Number.isInteger(billingDayRaw) &&
            billingDayRaw >= 1 &&
            billingDayRaw <= 28
              ? billingDayRaw
              : 1;

          retainerItem = put(convertedClientId, {
            kind: "retainer",
            title: `${convertedClientName} — ${hydrated.mode === "managed" ? "Managed" : "Assisted"} GTM Retainer (v${hydrated.version})`,
            status: "active",
            due: renewalDate,
            targetId: "",
            data: {
              serviceMode: hydrated.mode,
              cadence: hydrated.commercial.billingCadence,
              amount: cadenceAmount,
              monthlyInr: hydrated.commercial.monthlyInr,
              setupFeeInr: hydrated.commercial.setupFeeInr,
              incentive: hydrated.commercial.incentive,
              currency: "INR",
              startDate,
              renewalDate,
              billingDay,
              autoDraftInvoice: false,
              includedHours: hydrated.costs.deliveryHoursPerMonth,
              scopeSummary: hydrated.scope.join("; ").slice(0, 1200),
              notes: `Accepted from Growth Lab pricing proposal v${hydrated.version}. No automatic payment charged.`,
              pricingItemId: existing.id,
              pricingVersion: hydrated.version,
              acceptedAt: now,
              sourceLabTargetId: target.id,
              selfServiceAllowed: false,
              adminAuthorized: true,
              updatedBy: ctx.actor,
            },
          });
          retainerId = retainerItem.id;
        }
      }

      // Step 4 (non-nested): Persist immutable accepted snapshot on Lab pricing item
      const acceptanceRecord: AcceptanceRecord = {
        version: hydrated.version,
        acceptedAt: now,
        acceptedBy: ctx.actor,
        acceptedByClient: input.acceptedByClient || target.buyer || "",
        acceptanceNote: input.acceptanceNote,
        convertedClientId,
        convertedClientName,
        retainerId,
        onboardingLinkId,
        monthlyInr: hydrated.commercial.monthlyInr,
        setupFeeInr: hydrated.commercial.setupFeeInr,
        mode: hydrated.mode,
      };
      const nextHistory = [...hydrated.acceptanceHistory, acceptanceRecord];

      const saved = put(
        labId,
        {
          kind: "pricing",
          title: existing.title,
          targetId: existing.targetId,
          status: "accepted",
          due: existing.due,
          data: {
            ...existing.data,
            adminOnly: true,
            monthlyInr: hydrated.commercial.monthlyInr,
            mode: hydrated.mode,
            text: hydrated.text,
            acceptedAt: now,
            acceptedBy: ctx.actor,
            acceptedByClient: acceptanceRecord.acceptedByClient,
            acceptanceNote: input.acceptanceNote,
            acceptedVersion: hydrated.version,
            acceptedHash: asStr(existing.data.approvedHash),
            convertedClientId,
            convertedClientName,
            retainerId,
            onboardingLinkId,
            onboardingPath,
            charged: false,
            acceptanceHistory: nextHistory,
          },
        },
        existing.id,
      );

      audit(labId, ctx.actor, "pricing:accepted");
      audit(convertedClientId, ctx.actor, "pricing:converted_from_lab");

      const updatedCapacity = loadAgencyCapacity(labId, assumptions).capacity;
      return {
        proposal: hydrateProposal(
          saved,
          ctx,
          labItems.map((i) => (i.id === saved.id ? saved : i)),
          updatedCapacity,
          assumptions,
        ),
        convertedClientId,
        convertedClientName,
        createdNewClient,
        retainerId,
        onboardingLinkId,
        onboardingPath,
        charged: false,
      };
    }

    case "revise": {
      const input = parseOrThrow(reviseSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);

      const { capacity } = loadAgencyCapacity(labId, assumptions);
      const hydrated = hydrateProposal(
        existing,
        ctx,
        labItems,
        capacity,
        assumptions,
      );
      const nextVersion = hydrated.version + 1;
      const baseTitle = existing.title.replace(/\s*\(v\d+\)\s*$/i, "").trim();
      const nextTitle = `${baseTitle} (v${nextVersion})`;

      const created = put(labId, {
        kind: "pricing",
        title: nextTitle,
        targetId: existing.targetId,
        status: "draft",
        due: addDaysIso(todayIsoDate(), 30),
        data: {
          ...existing.data,
          adminOnly: true,
          version: nextVersion,
          supersedesId: existing.id,
          supersedesRetainerId: hydrated.retainerId || "",
          convertedClientId: hydrated.convertedClientId || "",
          convertedClientName: hydrated.convertedClientName || "",
          revisionReason: input.reason,
          approvedAt: "",
          approvedBy: "",
          approvedVersion: null,
          approvedHash: "",
          approvedAuditUpdatedAt: "",
          approvedAuditStatus: "",
          overrideUnviableReason: "",
          invalidatedAt: "",
          invalidationReason: "",
          acceptedAt: "",
          acceptedBy: "",
          acceptedByClient: "",
          acceptanceNote: "",
          acceptedVersion: null,
          acceptedHash: "",
          retainerId: "",
          onboardingLinkId: "",
          onboardingPath: "",
          updatedBy: ctx.actor,
        },
      });

      audit(labId, ctx.actor, "pricing:revised");
      return {
        proposal: hydrateProposal(
          created,
          ctx,
          [created, ...labItems],
          capacity,
          assumptions,
        ),
      };
    }

    case "delete": {
      const input = parseOrThrow(deleteSchema, payload);
      const existing = labItems.find(
        (i) => i.kind === "pricing" && i.id === input.id,
      );
      if (!existing) throw new Problem("Pricing proposal not found.", 404);
      if (existing.status === "accepted") {
        throw new Problem(
          "Accepted pricing proposals cannot be deleted to preserve the commercial audit trail.",
          409,
        );
      }
      if (existing.status === "approved") {
        throw new Problem(
          "Invalidate an approved proposal before deleting it.",
          409,
        );
      }
      remove(labId, "pricing", existing.id);
      audit(labId, ctx.actor, "pricing:deleted");
      return { deleted: existing.id };
    }

    default:
      throw new Problem(`Unknown pricing action: ${action}`, 400);
  }
}
