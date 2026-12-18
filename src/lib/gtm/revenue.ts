import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { db, saveSetting, setting } from "../db";
import {
  campaignDisplayName,
  campaignFinancials,
  qualified,
} from "../sales/campaign";
import type { Context, Draft, Item, Mode } from "./model";
import { audit, items, Problem, put, remove } from "./store";

export const REVENUE_ADMIN_KINDS = [
  "invoice",
  "retainer",
  "expense",
  "payment",
  "billing",
] as const;

export const REVENUE_SAFE_KINDS = ["report", "report_schedule"] as const;

export type AttributionBucket = {
  dealCount: number;
  openCount: number;
  wonCount: number;
  lostCount: number;
  openPipelineInr: number;
  weightedPipelineInr: number;
  wonValueInr: number;
  lostValueInr: number;
  winRatePct: number;
  avgDealSizeInr: number;
};

export type ChannelPerformance = {
  source: string;
  sourcedCount: number;
  influencedCount: number;
  unattributedCount: number;
  openPipelineInr: number;
  wonCount: number;
  wonValueInr: number;
  winRatePct: number;
};

export type StageBreakdown = {
  stage: string;
  count: number;
  valueInr: number;
  sourcedValueInr: number;
  influencedValueInr: number;
};

export type MonthlyTrendPoint = {
  month: string;
  sourcedWonInr: number;
  influencedWonInr: number;
  pipelineCreatedInr: number;
  dealsCreated: number;
  dealsWon: number;
  meetingsHeld: number;
};

export type RevenueAnalytics = {
  periodStart: string;
  periodEnd: string;
  serviceMode: Mode;
  funnel: {
    targets: number;
    qualifiedTargets: number;
    introducedTargets: number;
    contacts: number;
    messagesSent: number;
    repliesReceived: number;
    replyRatePct: number;
    dealsTotal: number;
    meetingsScheduled: number;
    meetingsHeld: number;
    proposalsTotal: number;
    proposalsApproved: number;
    dealsWon: number;
    dealsLost: number;
    targetToQualifiedPct: number;
    qualifiedToMeetingPct: number;
    meetingToProposalPct: number;
    proposalToWonPct: number;
    overallWinRatePct: number;
  };
  attribution: {
    sourced: AttributionBucket;
    influenced: AttributionBucket;
    unattributed: AttributionBucket;
    total: AttributionBucket;
    sourcedShareOfWonPct: number;
    influencedShareOfWonPct: number;
    sourcedShareOfPipelinePct: number;
    influencedShareOfPipelinePct: number;
  };
  channels: ChannelPerformance[];
  stages: StageBreakdown[];
  lossReasons: { reason: string; count: number; valueInr: number }[];
  monthlyTrend: MonthlyTrendPoint[];
  deliveryActivity: {
    tasksOpen: number;
    tasksDone: number;
    clientTasksOpen: number;
    approvalsPending: number;
    approvalsApproved: number;
    signalsCount: number;
    opportunitiesCount: number;
  };
};

export type UsageProviderRow = {
  provider: string;
  status: string;
  calls: number;
  costUsd: number;
  costInr: number;
  tokens: number;
};

export type UsageCostSummary = {
  usdToInrRate: number;
  totalCalls: number;
  totalTokens: number;
  totalCostUsd: number;
  totalCostInr: number;
  byProvider: UsageProviderRow[];
};

export type ProfitabilitySummary = {
  currency: "INR" | "USD";
  retainers: {
    activeCount: number;
    renewalDueCount: number;
    mrrInr: number;
    arrInr: number;
    upcomingRenewals30d: number;
  };
  billing: {
    draftInvoicesInr: number;
    totalInvoicedInr: number;
    totalCollectedInr: number;
    outstandingInr: number;
    overdueInr: number;
    overdueCount: number;
    campaignFeePerIntroInr: number | null;
    campaignEarnedInr: number | null;
    campaignInvoicedInr: number | null;
    campaignPaidInr: number | null;
    campaignAdvanceInr: number;
    campaignBudgetExpensesInr: number;
  };
  costs: {
    directExpensesInr: number;
    laborCostInr: number;
    meteredUsageUsd: number;
    meteredUsageInr: number;
    totalTrackedCostInr: number;
    loggedHours: number;
    billableHours: number;
    nonBillableHours: number;
    byCategory: { category: string; amountInr: number; count: number }[];
    byStaff: { staffName: string; hours: number; costInr: number }[];
  };
  profitability: {
    accrualRevenueInr: number;
    accrualProfitInr: number;
    grossMarginPct: number | null;
    cashProfitInr: number;
    cashMarginPct: number | null;
    effectiveHourlyRateInr: number | null;
  };
  funnelRoi: {
    clientInvestmentInr: number;
    wonRoiMultiple: number | null;
    wonRoiPct: number | null;
    sourcedRoiMultiple: number | null;
    pipelineRoiMultiple: number | null;
    costPerQualifiedInr: number | null;
    costPerMeetingInr: number | null;
    costPerWonDealInr: number | null;
  };
};

export type GatewayCredentialSource =
  | "vault"
  | "env_client"
  | "env_global"
  | "disabled"
  | "missing";

export type GatewayStatus = {
  provider: "none" | "stripe" | "razorpay";
  mode: "test" | "live";
  configured: boolean;
  stripe: { configured: boolean; source: GatewayCredentialSource };
  razorpay: {
    configured: boolean;
    keyIdSource: GatewayCredentialSource;
    keySecretSource: GatewayCredentialSource;
  };
  envSuffix: string;
  autoChargePolicy: "disabled_manual_link_only";
};

export type RevenueSummaryResult = {
  role: "admin" | "manager";
  serviceMode: Mode;
  analytics: RevenueAnalytics;
  profitability: ProfitabilitySummary | null;
  usageSummary: UsageCostSummary | null;
  gatewayStatus: GatewayStatus | null;
};

export type ReportExportPayload = {
  filename: string;
  mimeType: string;
  content: string;
};

type BillingConfig = {
  provider: "none" | "stripe" | "razorpay";
  mode: "test" | "live";
  currency: "INR" | "USD";
  taxRate: number;
  paymentTermsDays: number;
  usdToInrRate: number;
  billingEntity: string;
  gstin: string;
  bankDetails: string;
};

const DEFAULT_BILLING_CONFIG: BillingConfig = {
  provider: "none",
  mode: "test",
  currency: "INR",
  taxRate: 18,
  paymentTermsDays: 15,
  usdToInrRate: 84,
  billingEntity: "Marvoz Advisory",
  gstin: "",
  bankDetails: "",
};

const STAGE_WEIGHTS: Record<string, number> = {
  qualified: 0.2,
  meeting: 0.35,
  rfq: 0.55,
  proposal: 0.7,
  won: 1.0,
  lost: 0,
};

const DEAL_STAGES = [
  "qualified",
  "meeting",
  "rfq",
  "proposal",
  "won",
  "lost",
] as const;

const EXPENSE_CATEGORIES = [
  "time",
  "vendor",
  "media",
  "tool",
  "contractor",
  "other",
] as const;

const PAYMENT_METHODS = [
  "bank_transfer",
  "upi",
  "wire",
  "cheque",
  "stripe",
  "razorpay",
  "other",
] as const;

const RETAINER_CADENCES = [
  "monthly",
  "quarterly",
  "annual",
  "milestone",
] as const;

const RETAINER_STATUSES = [
  "active",
  "paused",
  "renewal_due",
  "cancelled",
] as const;

const isoDate = z.iso.date();
const optionalIsoDate = z.union([z.literal(""), z.iso.date()]);
const money = z.number().finite().min(0).max(1_000_000_000);
const intMoney = z.number().int().min(0).max(1_000_000_000);
const shortText = z.string().trim().max(240);
const mediumText = z.string().trim().max(2000);
const longText = z.string().trim().max(40_000);
const httpsUrl = z
  .string()
  .trim()
  .max(600)
  .pipe(z.url({ protocol: /^https$/ }));

const summarySchema = z.strictObject({
  startDate: optionalIsoDate.optional(),
  endDate: optionalIsoDate.optional(),
});

const reportGenerateSchema = z.strictObject({
  period: z.enum(["weekly", "monthly", "custom"]).optional(),
  startDate: optionalIsoDate.optional(),
  endDate: optionalIsoDate.optional(),
  title: shortText.optional(),
  executiveSummary: mediumText.optional(),
  highlights: z.array(z.string().trim().min(1).max(320)).max(20).optional(),
  nextSteps: z.array(z.string().trim().min(1).max(320)).max(20).optional(),
  publish: z.boolean().optional(),
});

const reportUpdateSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(240),
  text: longText.min(1),
  highlights: z.array(z.string().trim().min(1).max(320)).max(20).optional(),
  nextSteps: z.array(z.string().trim().min(1).max(320)).max(20).optional(),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
});

const exportReportSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  format: z.enum(["markdown", "csv", "json"]),
});

const exportLedgerSchema = z.strictObject({
  scope: z.enum([
    "invoices",
    "payments",
    "retainers",
    "expenses",
    "profitability",
  ]),
  format: z.enum(["csv", "json"]),
  startDate: optionalIsoDate.optional(),
  endDate: optionalIsoDate.optional(),
});

const scheduleSchema = z.strictObject({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  cadence: z.enum(["weekly", "monthly"]),
  dayOfWeek: z.number().int().min(0).max(6).default(1),
  dayOfMonth: z.number().int().min(1).max(28).default(1),
  hourUtc: z.number().int().min(0).max(23).default(9),
  autoPublish: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

const retainerSchema = z.strictObject({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(2).max(200),
  serviceMode: z.enum(["managed", "assisted"]).optional(),
  cadence: z.enum(RETAINER_CADENCES),
  amount: intMoney,
  currency: z.enum(["INR", "USD"]).default("INR"),
  startDate: isoDate,
  renewalDate: isoDate,
  billingDay: z.number().int().min(1).max(28).default(1),
  autoDraftInvoice: z.boolean().default(true),
  includedHours: z.number().finite().min(0).max(1000).default(0),
  status: z.enum(RETAINER_STATUSES).default("active"),
  scopeSummary: mediumText.default(""),
  notes: mediumText.default(""),
});

const renewRetainerSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  nextRenewalDate: optionalIsoDate.optional(),
  newAmount: intMoney.optional(),
  createDraftInvoice: z.boolean().default(true),
  note: shortText.optional(),
});

const lineItemSchema = z.strictObject({
  description: z.string().trim().min(1).max(240),
  quantity: z.number().finite().positive().max(10_000),
  unitPrice: money,
});

const invoiceSchema = z.strictObject({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(2).max(200),
  invoiceNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/_-]{3,40}$/)
    .optional(),
  retainerId: z.string().trim().max(100).optional().default(""),
  targetId: z.string().trim().max(100).optional().default(""),
  serviceMode: z.enum(["managed", "assisted"]).optional(),
  issueDate: isoDate.optional(),
  dueDate: isoDate.optional(),
  lineItems: z.array(lineItemSchema).min(1).max(30),
  taxRate: z.number().finite().min(0).max(50).optional(),
  currency: z.enum(["INR", "USD"]).default("INR"),
  notes: mediumText.default(""),
});

const invoiceFromRetainerSchema = z.strictObject({
  retainerId: z.string().trim().min(1).max(100),
  periodLabel: shortText.optional(),
  issueDate: isoDate.optional(),
  dueDate: isoDate.optional(),
});

const invoiceFromCampaignSchema = z.strictObject({
  issueDate: isoDate.optional(),
  dueDate: isoDate.optional(),
  notes: mediumText.optional(),
});

const transitionInvoiceSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  transition: z.enum(["issue", "void", "reopen"]),
  reason: shortText.optional(),
  dueDate: isoDate.optional(),
});

const recordPaymentSchema = z.strictObject({
  invoiceId: z.string().trim().min(1).max(100),
  amount: z.number().int().positive().max(1_000_000_000),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().min(1).max(160),
  receivedAt: isoDate.optional(),
  notes: mediumText.default(""),
});

const refundPaymentSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(2).max(300),
});

const expenseSchema = z.strictObject({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(2).max(200),
  category: z.enum(EXPENSE_CATEGORIES),
  date: isoDate,
  targetId: z.string().trim().max(100).optional().default(""),
  amount: intMoney.optional(),
  hours: z.number().finite().min(0).max(500).optional(),
  hourlyRate: money.optional(),
  staffName: shortText.optional().default(""),
  vendor: shortText.optional().default(""),
  billable: z.boolean().default(false),
  notes: mediumText.default(""),
});

const billingConfigSchema = z.strictObject({
  provider: z.enum(["none", "stripe", "razorpay"]),
  mode: z.enum(["test", "live"]).default("test"),
  currency: z.enum(["INR", "USD"]).default("INR"),
  taxRate: z.number().finite().min(0).max(50).default(18),
  paymentTermsDays: z.number().int().min(0).max(180).default(15),
  usdToInrRate: z.number().finite().min(1).max(500).default(84),
  billingEntity: z.string().trim().min(1).max(160).default("Marvoz Advisory"),
  gstin: z.string().trim().max(40).default(""),
  bankDetails: mediumText.default(""),
  stripeSecretKey: z.string().trim().max(512).nullable().optional(),
  razorpayKeyId: z.string().trim().max(512).nullable().optional(),
  razorpayKeySecret: z.string().trim().max(512).nullable().optional(),
  clearStripeKey: z.boolean().optional(),
  clearRazorpayKeys: z.boolean().optional(),
});

const createPaymentLinkSchema = z.strictObject({
  invoiceId: z.string().trim().min(1).max(100),
  confirmGatewayCall: z.literal(true),
  customerName: shortText.optional(),
  customerEmail: z
    .union([z.literal(""), z.string().trim().max(320).pipe(z.email())])
    .optional(),
  successUrl: z.union([z.literal(""), httpsUrl]).optional(),
  cancelUrl: z.union([z.literal(""), httpsUrl]).optional(),
});

const verifyPaymentLinkSchema = z.strictObject({
  paymentId: z.string().trim().min(1).max(100),
});

function requireAdmin(ctx: Context): void {
  if (ctx.role !== "admin") {
    throw new Problem(
      "Admin permission is required for financial, billing, cost, and payment actions.",
      403,
    );
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const path = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new Problem(
      `${path}${first?.message || "Invalid request payload."}`,
      400,
    );
  }
  return parsed.data;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return round1((part / whole) * 100);
}

function todayIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonthsIso(iso: string, months: number): string {
  const parts = iso.split("-").map(Number);
  const year = parts[0] ?? 2026;
  const monthIndex = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  const targetFirst = new Date(Date.UTC(year, monthIndex + months, 1));
  const lastDayOfTarget = new Date(
    Date.UTC(
      targetFirst.getUTCFullYear(),
      targetFirst.getUTCMonth() + 1,
      0,
    ),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTarget);
  return new Date(
    Date.UTC(
      targetFirst.getUTCFullYear(),
      targetFirst.getUTCMonth(),
      clampedDay,
    ),
  )
    .toISOString()
    .slice(0, 10);
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = "'" + text;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return lines.join("\r\n");
}

function inDateRange(
  isoValue: string,
  startDate?: string,
  endDate?: string,
): boolean {
  if (!startDate && !endDate) return true;
  if (!isoValue) return true;
  const day = isoValue.slice(0, 10);
  if (startDate && day < startDate) return false;
  if (endDate && day > endDate) return false;
  return true;
}

// ============================================================================
// Per-Client Encrypted Payment Gateway Vault + UTF-8 Hex Env Fallback
// ============================================================================

type EncryptedSlot = { iv: string; tag: string; body: string } | "disabled";
type GatewaySecretSlot = "stripe" | "razorpay_id" | "razorpay_secret";

function gatewayEncryptionKey(
  clientId: string,
  slot: GatewaySecretSlot,
): Buffer {
  const secret = process.env.MARVOZ_SECRET || "";
  if (secret.length < 32) {
    throw new Problem(
      "Configure MARVOZ_SECRET (at least 32 characters) before storing payment gateway credentials in the encrypted vault.",
      400,
    );
  }
  return Buffer.from(
    hkdfSync(
      "sha256",
      secret,
      `marvoz-gtm-pay-${clientId}-${slot}-v1`,
      "payment-gateway-key",
      32,
    ),
  );
}

function validSecretFormat(value: string): boolean {
  return /^[\x21-\x7E]{8,512}$/.test(value);
}

function storeGatewaySecret(
  clientId: string,
  slot: GatewaySecretSlot,
  value: string | null,
): void {
  const keyName = `gtm:pay_vault:${clientId}:${slot}`;
  if (value === null) {
    saveSetting(keyName, "disabled");
    return;
  }
  const trimmed = value.trim();
  if (!validSecretFormat(trimmed)) {
    throw new Problem(
      "Invalid gateway credential format (must be 8–512 printable non-space ASCII characters).",
      400,
    );
  }
  if (slot === "stripe" && !/^(sk|rk)_(test|live)_/.test(trimmed)) {
    throw new Problem(
      "Stripe secret key must start with sk_test_, sk_live_, rk_test_, or rk_live_.",
      400,
    );
  }
  if (slot === "razorpay_id" && !/^rzp_(test|live)_/.test(trimmed)) {
    throw new Problem(
      "Razorpay Key ID must start with rzp_test_ or rzp_live_.",
      400,
    );
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    gatewayEncryptionKey(clientId, slot),
    iv,
  );
  const body = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  saveSetting(keyName, {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    body: body.toString("base64"),
  });
}

function resolveGatewaySecret(
  clientId: string,
  slot: GatewaySecretSlot,
): { value: string; source: GatewayCredentialSource } {
  const stored = setting<EncryptedSlot>(`gtm:pay_vault:${clientId}:${slot}`);
  if (stored === "disabled") {
    return { value: "", source: "disabled" };
  }
  if (stored && typeof stored === "object") {
    try {
      const cipher = createDecipheriv(
        "aes-256-gcm",
        gatewayEncryptionKey(clientId, slot),
        Buffer.from(stored.iv, "base64"),
      );
      cipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      const plain = Buffer.concat([
        cipher.update(Buffer.from(stored.body, "base64")),
        cipher.final(),
      ]).toString("utf8");
      if (validSecretFormat(plain)) {
        return { value: plain, source: "vault" };
      }
    } catch {
      return { value: "", source: "missing" };
    }
  }
  const suffix = Buffer.from(clientId, "utf8").toString("hex").toUpperCase();
  const baseEnv =
    slot === "stripe"
      ? "STRIPE_SECRET_KEY"
      : slot === "razorpay_id"
        ? "RAZORPAY_KEY_ID"
        : "RAZORPAY_KEY_SECRET";
  const clientEnvVal = (process.env[`${baseEnv}_${suffix}`] || "").trim();
  if (validSecretFormat(clientEnvVal)) {
    return { value: clientEnvVal, source: "env_client" };
  }
  const globalEnvVal = (process.env[baseEnv] || "").trim();
  if (validSecretFormat(globalEnvVal)) {
    return { value: globalEnvVal, source: "env_global" };
  }
  return { value: "", source: "missing" };
}

function sanitizeGatewayError(raw: string, secrets: string[]): string {
  let clean = raw;
  for (const s of secrets) {
    if (s && s.length >= 4) {
      clean = clean.split(s).join("[redacted]");
    }
  }
  clean = clean
    .replace(/\b(sk|rk|pk)_(test|live)_[A-Za-z0-9_]+/g, "[redacted]")
    .replace(/\brzp_(test|live)_[A-Za-z0-9_]+/g, "[redacted]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._+/=-]+/gi, "$1 [redacted]");
  return clean.slice(0, 320);
}

function readBillingConfig(clientId: string): {
  item: Item | null;
  config: BillingConfig;
} {
  const existing = items(clientId, "billing")[0] ?? null;
  if (!existing) {
    return { item: null, config: { ...DEFAULT_BILLING_CONFIG } };
  }
  const d = existing.data;
  const providerRaw = str(d.provider, "none");
  const provider =
    providerRaw === "stripe" || providerRaw === "razorpay"
      ? providerRaw
      : "none";
  const mode = str(d.mode, "test") === "live" ? "live" : "test";
  const currency = str(d.currency, "INR") === "USD" ? "USD" : "INR";
  return {
    item: existing,
    config: {
      provider,
      mode,
      currency,
      taxRate: num(d.taxRate, DEFAULT_BILLING_CONFIG.taxRate),
      paymentTermsDays: Math.round(
        num(d.paymentTermsDays, DEFAULT_BILLING_CONFIG.paymentTermsDays),
      ),
      usdToInrRate: num(d.usdToInrRate, DEFAULT_BILLING_CONFIG.usdToInrRate),
      billingEntity: str(d.billingEntity, DEFAULT_BILLING_CONFIG.billingEntity),
      gstin: str(d.gstin, ""),
      bankDetails: str(d.bankDetails, ""),
    },
  };
}

function buildGatewayStatus(clientId: string): GatewayStatus {
  const { config } = readBillingConfig(clientId);
  const stripe = resolveGatewaySecret(clientId, "stripe");
  const rzpId = resolveGatewaySecret(clientId, "razorpay_id");
  const rzpSecret = resolveGatewaySecret(clientId, "razorpay_secret");
  const stripeConfigured = Boolean(stripe.value);
  const razorpayConfigured = Boolean(rzpId.value && rzpSecret.value);
  const configured =
    config.provider === "stripe"
      ? stripeConfigured
      : config.provider === "razorpay"
        ? razorpayConfigured
        : false;
  return {
    provider: config.provider,
    mode: config.mode,
    configured,
    stripe: { configured: stripeConfigured, source: stripe.source },
    razorpay: {
      configured: razorpayConfigured,
      keyIdSource: rzpId.source,
      keySecretSource: rzpSecret.source,
    },
    envSuffix: Buffer.from(clientId, "utf8").toString("hex").toUpperCase(),
    autoChargePolicy: "disabled_manual_link_only",
  };
}

// ============================================================================
// Usage Metering (Admin-Only, SQLite usage_log)
// ============================================================================

function queryMeteredUsage(
  clientId: string,
  usdToInrRate: number,
  startDate?: string,
  endDate?: string,
): UsageCostSummary {
  const prefix = `gtm:${clientId.replace(/[\\%_]/g, "\\$&")}:%`;
  const clauses = ["report LIKE ? ESCAPE '\\'"];
  const params: (string | number)[] = [prefix];
  if (startDate) {
    clauses.push("at >= ?");
    params.push(Date.parse(`${startDate}T00:00:00.000Z`));
  }
  if (endDate) {
    clauses.push("at <= ?");
    params.push(Date.parse(`${endDate}T23:59:59.999Z`));
  }
  const rows = db()
    .prepare(
      `SELECT provider, status, COUNT(*) AS calls, COALESCE(SUM(cost), 0) AS cost, COALESCE(SUM(tokens), 0) AS tokens
       FROM usage_log
       WHERE ${clauses.join(" AND ")}
       GROUP BY provider, status
       ORDER BY cost DESC, calls DESC`,
    )
    .all(...params) as unknown as {
    provider: string;
    status: string;
    calls: number;
    cost: number;
    tokens: number;
  }[];

  let totalCalls = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  const byProvider: UsageProviderRow[] = rows.map((r) => {
    const calls = Number(r.calls) || 0;
    const tokens = Number(r.tokens) || 0;
    const costUsd = Number(r.cost) || 0;
    totalCalls += calls;
    totalTokens += tokens;
    totalCostUsd += costUsd;
    return {
      provider: String(r.provider || "unknown"),
      status: String(r.status || "ok"),
      calls,
      costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
      costInr: Math.round(costUsd * usdToInrRate),
      tokens,
    };
  });

  return {
    usdToInrRate,
    totalCalls,
    totalTokens,
    totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
    totalCostInr: Math.round(totalCostUsd * usdToInrRate),
    byProvider,
  };
}

// ============================================================================
// Manager-Safe & Client-Safe Analytics Engine (NO Costs / Billing / Margins)
// ============================================================================

function emptyBucket(): AttributionBucket {
  return {
    dealCount: 0,
    openCount: 0,
    wonCount: 0,
    lostCount: 0,
    openPipelineInr: 0,
    weightedPipelineInr: 0,
    wonValueInr: 0,
    lostValueInr: 0,
    winRatePct: 0,
    avgDealSizeInr: 0,
  };
}

function finalizeBucket(b: AttributionBucket): AttributionBucket {
  const closed = b.wonCount + b.lostCount;
  const totalValue = b.openPipelineInr + b.wonValueInr + b.lostValueInr;
  return {
    ...b,
    weightedPipelineInr: Math.round(b.weightedPipelineInr),
    winRatePct: pct(b.wonCount, closed),
    avgDealSizeInr:
      b.wonCount > 0
        ? Math.round(b.wonValueInr / b.wonCount)
        : b.dealCount > 0
          ? Math.round(totalValue / b.dealCount)
          : 0,
  };
}

function computeAnalytics(
  ctx: Context,
  startDate?: string,
  endDate?: string,
): RevenueAnalytics {
  const clientId = ctx.campaign.id;
  const allItems = items(clientId);

  const inRange = (item: Item) =>
    inDateRange(item.createdAt, startDate, endDate);

  const deals = allItems.filter((i) => i.kind === "deal" && inRange(i));
  const meetings = allItems.filter((i) => i.kind === "meeting" && inRange(i));
  const proposals = allItems.filter((i) => i.kind === "proposal" && inRange(i));
  const messages = allItems.filter((i) => i.kind === "message" && inRange(i));
  const contacts = allItems.filter((i) => i.kind === "contact" && inRange(i));
  const tasks = allItems.filter((i) => i.kind === "task" && inRange(i));
  const approvals = allItems.filter((i) => i.kind === "approval" && inRange(i));
  const signals = allItems.filter((i) => i.kind === "signal" && inRange(i));
  const opportunities = allItems.filter(
    (i) => i.kind === "opportunity" && inRange(i),
  );

  const activeTargets = ctx.campaign.targets.filter(
    (t) => t.review !== "Excluded",
  );
  const qualifiedTargets = activeTargets.filter(qualified).length;
  const introducedTargets = activeTargets.filter((t) =>
    Boolean(t.introduced),
  ).length;

  const messagesSent = messages.filter((m) => m.status === "sent").length;
  const repliesReceived = messages.filter((m) => m.status === "received").length;
  const meetingsScheduled = meetings.filter(
    (m) => m.status !== "cancelled",
  ).length;
  const meetingsHeld = meetings.filter((m) => m.status === "held").length;
  const proposalsApproved = proposals.filter(
    (p) => p.status === "approved" || p.status === "accepted",
  ).length;

  const buckets = {
    sourced: emptyBucket(),
    influenced: emptyBucket(),
    unattributed: emptyBucket(),
    total: emptyBucket(),
  };

  const channelMap = new Map<
    string,
    {
      source: string;
      sourcedCount: number;
      influencedCount: number;
      unattributedCount: number;
      openPipelineInr: number;
      wonCount: number;
      lostCount: number;
      wonValueInr: number;
    }
  >();

  const stageMap = new Map<string, StageBreakdown>();
  for (const s of DEAL_STAGES) {
    stageMap.set(s, {
      stage: s,
      count: 0,
      valueInr: 0,
      sourcedValueInr: 0,
      influencedValueInr: 0,
    });
  }

  const lossMap = new Map<string, { count: number; valueInr: number }>();

  const addDealToBucket = (
    b: AttributionBucket,
    status: string,
    value: number,
  ) => {
    b.dealCount += 1;
    const weight = STAGE_WEIGHTS[status] ?? 0.25;
    if (status === "won") {
      b.wonCount += 1;
      b.wonValueInr += value;
    } else if (status === "lost") {
      b.lostCount += 1;
      b.lostValueInr += value;
    } else {
      b.openCount += 1;
      b.openPipelineInr += value;
      b.weightedPipelineInr += value * weight;
    }
  };

  for (const deal of deals) {
    const status = (deal.status || "qualified").toLowerCase();
    const value = Math.max(0, Math.round(num(deal.data.value, 0)));
    const attrRaw = str(deal.data.attribution, "").toLowerCase();
    const attrKey: "sourced" | "influenced" | "unattributed" =
      attrRaw === "sourced"
        ? "sourced"
        : attrRaw === "influenced"
          ? "influenced"
          : "unattributed";

    addDealToBucket(buckets[attrKey], status, value);
    addDealToBucket(buckets.total, status, value);

    const source = str(deal.data.source, "").trim() || "Direct / Unspecified";
    const ch = channelMap.get(source) ?? {
      source,
      sourcedCount: 0,
      influencedCount: 0,
      unattributedCount: 0,
      openPipelineInr: 0,
      wonCount: 0,
      lostCount: 0,
      wonValueInr: 0,
    };
    if (attrKey === "sourced") ch.sourcedCount += 1;
    else if (attrKey === "influenced") ch.influencedCount += 1;
    else ch.unattributedCount += 1;
    if (status === "won") {
      ch.wonCount += 1;
      ch.wonValueInr += value;
    } else if (status === "lost") {
      ch.lostCount += 1;
    } else {
      ch.openPipelineInr += value;
    }
    channelMap.set(source, ch);

    const stageRow = stageMap.get(status) ?? {
      stage: status,
      count: 0,
      valueInr: 0,
      sourcedValueInr: 0,
      influencedValueInr: 0,
    };
    stageRow.count += 1;
    stageRow.valueInr += value;
    if (attrKey === "sourced") stageRow.sourcedValueInr += value;
    if (attrKey === "influenced") stageRow.influencedValueInr += value;
    stageMap.set(status, stageRow);

    if (status === "lost") {
      const reason = str(deal.data.lossReason, "").trim() || "Unspecified";
      const lr = lossMap.get(reason) ?? { count: 0, valueInr: 0 };
      lr.count += 1;
      lr.valueInr += value;
      lossMap.set(reason, lr);
    }
  }

  const sourced = finalizeBucket(buckets.sourced);
  const influenced = finalizeBucket(buckets.influenced);
  const unattributed = finalizeBucket(buckets.unattributed);
  const total = finalizeBucket(buckets.total);

  const channels: ChannelPerformance[] = Array.from(channelMap.values())
    .map((c) => ({
      source: c.source,
      sourcedCount: c.sourcedCount,
      influencedCount: c.influencedCount,
      unattributedCount: c.unattributedCount,
      openPipelineInr: c.openPipelineInr,
      wonCount: c.wonCount,
      wonValueInr: c.wonValueInr,
      winRatePct: pct(c.wonCount, c.wonCount + c.lostCount),
    }))
    .sort(
      (a, b) =>
        b.wonValueInr - a.wonValueInr ||
        b.openPipelineInr - a.openPipelineInr ||
        a.source.localeCompare(b.source),
    );

  const lossReasons = Array.from(lossMap.entries())
    .map(([reason, v]) => ({ reason, count: v.count, valueInr: v.valueInr }))
    .sort((a, b) => b.valueInr - a.valueInr || b.count - a.count);

  // Last 6 months trend
  const trendMap = new Map<string, MonthlyTrendPoint>();
  const now = new Date();
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1),
    );
    const key = d.toISOString().slice(0, 7);
    trendMap.set(key, {
      month: key,
      sourcedWonInr: 0,
      influencedWonInr: 0,
      pipelineCreatedInr: 0,
      dealsCreated: 0,
      dealsWon: 0,
      meetingsHeld: 0,
    });
  }
  for (const deal of deals) {
    const createdMonth = deal.createdAt.slice(0, 7);
    const updatedMonth = (deal.updatedAt || deal.createdAt).slice(0, 7);
    const value = Math.max(0, Math.round(num(deal.data.value, 0)));
    const attrRaw = str(deal.data.attribution, "").toLowerCase();
    const createdBucket = trendMap.get(createdMonth);
    if (createdBucket) {
      createdBucket.dealsCreated += 1;
      createdBucket.pipelineCreatedInr += value;
    }
    if (deal.status === "won") {
      const wonBucket = trendMap.get(updatedMonth);
      if (wonBucket) {
        wonBucket.dealsWon += 1;
        if (attrRaw === "influenced") wonBucket.influencedWonInr += value;
        else if (attrRaw === "sourced") wonBucket.sourcedWonInr += value;
      }
    }
  }
  for (const meeting of meetings) {
    if (meeting.status === "held") {
      const mMonth = (meeting.due || meeting.updatedAt || meeting.createdAt).slice(
        0,
        7,
      );
      const bucket = trendMap.get(mMonth);
      if (bucket) bucket.meetingsHeld += 1;
    }
  }

  const qualifiedBase = Math.max(qualifiedTargets, total.dealCount);
  const meetingsBase = Math.max(
    meetingsScheduled,
    (stageMap.get("meeting")?.count ?? 0) +
      (stageMap.get("rfq")?.count ?? 0) +
      (stageMap.get("proposal")?.count ?? 0) +
      total.wonCount,
  );
  const proposalsBase = Math.max(
    proposals.length,
    (stageMap.get("proposal")?.count ?? 0) +
      (stageMap.get("rfq")?.count ?? 0) +
      total.wonCount,
  );

  return {
    periodStart: startDate || "",
    periodEnd: endDate || "",
    serviceMode: ctx.service.mode,
    funnel: {
      targets: activeTargets.length,
      qualifiedTargets,
      introducedTargets,
      contacts: contacts.length,
      messagesSent,
      repliesReceived,
      replyRatePct: pct(repliesReceived, messagesSent),
      dealsTotal: total.dealCount,
      meetingsScheduled,
      meetingsHeld,
      proposalsTotal: proposals.length,
      proposalsApproved,
      dealsWon: total.wonCount,
      dealsLost: total.lostCount,
      targetToQualifiedPct: pct(qualifiedBase, activeTargets.length),
      qualifiedToMeetingPct: pct(meetingsBase, qualifiedBase),
      meetingToProposalPct: pct(proposalsBase, meetingsBase),
      proposalToWonPct: pct(total.wonCount, proposalsBase),
      overallWinRatePct: total.winRatePct,
    },
    attribution: {
      sourced,
      influenced,
      unattributed,
      total,
      sourcedShareOfWonPct: pct(sourced.wonValueInr, total.wonValueInr),
      influencedShareOfWonPct: pct(influenced.wonValueInr, total.wonValueInr),
      sourcedShareOfPipelinePct: pct(
        sourced.openPipelineInr,
        total.openPipelineInr,
      ),
      influencedShareOfPipelinePct: pct(
        influenced.openPipelineInr,
        total.openPipelineInr,
      ),
    },
    channels,
    stages: Array.from(stageMap.values()),
    lossReasons,
    monthlyTrend: Array.from(trendMap.values()),
    deliveryActivity: {
      tasksOpen: tasks.filter((t) => t.status !== "done").length,
      tasksDone: tasks.filter((t) => t.status === "done").length,
      clientTasksOpen: tasks.filter(
        (t) => t.status !== "done" && str(t.data.owner) === "client",
      ).length,
      approvalsPending: approvals.filter((a) => a.status === "pending").length,
      approvalsApproved: approvals.filter((a) => a.status === "approved")
        .length,
      signalsCount: signals.length,
      opportunitiesCount: opportunities.length,
    },
  };
}

// ============================================================================
// Admin-Only Profitability & Funnel ROI Engine
// ============================================================================

function computeProfitability(
  ctx: Context,
  analytics: RevenueAnalytics,
  usageSummary: UsageCostSummary,
  startDate?: string,
  endDate?: string,
): ProfitabilitySummary {
  requireAdmin(ctx);
  const clientId = ctx.campaign.id;
  const { config } = readBillingConfig(clientId);
  const today = todayIsoDate();
  const in30Days = addDaysIso(today, 30);

  const retainers = items(clientId, "retainer");
  const invoices = items(clientId, "invoice").filter((inv) =>
    inDateRange(str(inv.data.issueDate, inv.createdAt), startDate, endDate),
  );
  const payments = items(clientId, "payment").filter((pay) =>
    inDateRange(str(pay.data.receivedAt, pay.createdAt), startDate, endDate),
  );
  const expenses = items(clientId, "expense").filter((exp) =>
    inDateRange(str(exp.data.date, exp.due || exp.createdAt), startDate, endDate),
  );

  let activeRetainers = 0;
  let renewalDueCount = 0;
  let mrrInr = 0;
  let upcomingRenewals30d = 0;

  for (const r of retainers) {
    const status = r.status;
    if (status === "active" || status === "renewal_due") {
      activeRetainers += 1;
      if (status === "renewal_due") renewalDueCount += 1;
      const rawAmt = num(r.data.amount, 0);
      const amtInr =
        str(r.data.currency, "INR") === "USD"
          ? Math.round(rawAmt * config.usdToInrRate)
          : rawAmt;
      const cadence = str(r.data.cadence, "monthly");
      if (cadence === "monthly") mrrInr += amtInr;
      else if (cadence === "quarterly") mrrInr += Math.round(amtInr / 3);
      else if (cadence === "annual") mrrInr += Math.round(amtInr / 12);

      const renewalDate = str(r.data.renewalDate, r.due);
      if (renewalDate && renewalDate <= in30Days) {
        upcomingRenewals30d += 1;
      }
    }
  }

  let draftInvoicesInr = 0;
  let totalInvoicedInr = 0;
  let outstandingInr = 0;
  let overdueInr = 0;
  let overdueCount = 0;

  for (const inv of invoices) {
    const rawAmt = num(inv.data.amount, 0);
    const mult =
      str(inv.data.currency, "INR") === "USD" ? config.usdToInrRate : 1;
    const amtInr = Math.round(rawAmt * mult);
    const paidInr = Math.round(num(inv.data.paidAmount, 0) * mult);
    const balance = Math.max(0, amtInr - paidInr);

    if (inv.status === "draft") {
      draftInvoicesInr += amtInr;
    } else if (inv.status !== "void") {
      totalInvoicedInr += amtInr;
      outstandingInr += balance;
      const isOverdue =
        inv.status === "overdue" ||
        (balance > 0 && Boolean(inv.due) && inv.due < today);
      if (isOverdue && balance > 0) {
        overdueInr += balance;
        overdueCount += 1;
      }
    }
  }

  let totalCollectedInr = 0;
  for (const pay of payments) {
    if (pay.status !== "completed") continue;
    const rawAmt = num(pay.data.amount, 0);
    const mult =
      str(pay.data.currency, "INR") === "USD" ? config.usdToInrRate : 1;
    totalCollectedInr += Math.round(rawAmt * mult);
  }

  let directExpensesInr = 0;
  let laborCostInr = 0;
  let loggedHours = 0;
  let billableHours = 0;
  let nonBillableHours = 0;
  const categoryMap = new Map<string, { amountInr: number; count: number }>();
  const staffMap = new Map<string, { hours: number; costInr: number }>();

  for (const exp of expenses) {
    const category = str(exp.data.category, "other");
    const amtInr = Math.round(num(exp.data.amount, 0));
    const catRow = categoryMap.get(category) ?? { amountInr: 0, count: 0 };
    catRow.amountInr += amtInr;
    catRow.count += 1;
    categoryMap.set(category, catRow);

    if (category === "time") {
      const hours = num(exp.data.hours, 0);
      loggedHours += hours;
      if (bool(exp.data.billable)) billableHours += hours;
      else nonBillableHours += hours;
      laborCostInr += amtInr;
      const staffName = str(exp.data.staffName, "").trim() || "Delivery Team";
      const sRow = staffMap.get(staffName) ?? { hours: 0, costInr: 0 };
      sRow.hours += hours;
      sRow.costInr += amtInr;
      staffMap.set(staffName, sRow);
    } else {
      directExpensesInr += amtInr;
    }
  }

  const campFin = campaignFinancials(ctx.campaign);
  const meteredUsageInr = usageSummary.totalCostInr;
  const totalTrackedCostInr =
    directExpensesInr + laborCostInr + meteredUsageInr;

  const accrualRevenueInr =
    totalInvoicedInr > 0
      ? totalInvoicedInr
      : (campFin.invoicedInr ?? 0) + ctx.campaign.advance;
  const accrualProfitInr = accrualRevenueInr - totalTrackedCostInr;
  const cashRevenueInr =
    totalCollectedInr > 0
      ? totalCollectedInr
      : (campFin.paidInr ?? 0) + ctx.campaign.advance;
  const cashProfitInr = cashRevenueInr - totalTrackedCostInr;

  const grossMarginPct =
    accrualRevenueInr > 0
      ? round1((accrualProfitInr / accrualRevenueInr) * 100)
      : null;
  const cashMarginPct =
    cashRevenueInr > 0
      ? round1((cashProfitInr / cashRevenueInr) * 100)
      : null;
  const effectiveHourlyRateInr =
    loggedHours > 0 ? Math.round(accrualRevenueInr / loggedHours) : null;

  const clientInvestmentInr =
    accrualRevenueInr > 0
      ? accrualRevenueInr
      : mrrInr + (campFin.earnedInr ?? 0) + ctx.campaign.expenses;

  const wonInr = analytics.attribution.total.wonValueInr;
  const sourcedWonInr = analytics.attribution.sourced.wonValueInr;
  const weightedPipelineInr = analytics.attribution.total.weightedPipelineInr;
  const qualifiedCount = Math.max(
    analytics.funnel.qualifiedTargets,
    analytics.funnel.dealsTotal,
  );

  return {
    currency: config.currency,
    retainers: {
      activeCount: activeRetainers,
      renewalDueCount,
      mrrInr,
      arrInr: mrrInr * 12,
      upcomingRenewals30d,
    },
    billing: {
      draftInvoicesInr,
      totalInvoicedInr,
      totalCollectedInr,
      outstandingInr,
      overdueInr,
      overdueCount,
      campaignFeePerIntroInr: ctx.campaign.fee,
      campaignEarnedInr: campFin.earnedInr,
      campaignInvoicedInr: campFin.invoicedInr,
      campaignPaidInr: campFin.paidInr,
      campaignAdvanceInr: ctx.campaign.advance,
      campaignBudgetExpensesInr: ctx.campaign.expenses,
    },
    costs: {
      directExpensesInr,
      laborCostInr,
      meteredUsageUsd: usageSummary.totalCostUsd,
      meteredUsageInr,
      totalTrackedCostInr,
      loggedHours: round2(loggedHours),
      billableHours: round2(billableHours),
      nonBillableHours: round2(nonBillableHours),
      byCategory: Array.from(categoryMap.entries())
        .map(([category, v]) => ({ category, ...v }))
        .sort((a, b) => b.amountInr - a.amountInr),
      byStaff: Array.from(staffMap.entries())
        .map(([staffName, v]) => ({
          staffName,
          hours: round2(v.hours),
          costInr: v.costInr,
        }))
        .sort((a, b) => b.costInr - a.costInr),
    },
    profitability: {
      accrualRevenueInr,
      accrualProfitInr,
      grossMarginPct,
      cashProfitInr,
      cashMarginPct,
      effectiveHourlyRateInr,
    },
    funnelRoi: {
      clientInvestmentInr,
      wonRoiMultiple:
        clientInvestmentInr > 0
          ? round2(wonInr / clientInvestmentInr)
          : null,
      wonRoiPct:
        clientInvestmentInr > 0
          ? round1(((wonInr - clientInvestmentInr) / clientInvestmentInr) * 100)
          : null,
      sourcedRoiMultiple:
        clientInvestmentInr > 0
          ? round2(sourcedWonInr / clientInvestmentInr)
          : null,
      pipelineRoiMultiple:
        clientInvestmentInr > 0
          ? round2((wonInr + weightedPipelineInr) / clientInvestmentInr)
          : null,
      costPerQualifiedInr:
        qualifiedCount > 0 && totalTrackedCostInr > 0
          ? Math.round(totalTrackedCostInr / qualifiedCount)
          : null,
      costPerMeetingInr:
        analytics.funnel.meetingsScheduled > 0 && totalTrackedCostInr > 0
          ? Math.round(
              totalTrackedCostInr / analytics.funnel.meetingsScheduled,
            )
          : null,
      costPerWonDealInr:
        analytics.funnel.dealsWon > 0 && totalTrackedCostInr > 0
          ? Math.round(totalTrackedCostInr / analytics.funnel.dealsWon)
          : null,
    },
  };
}

// ============================================================================
// Client-Safe Report Builder & Scheduling Helpers
// ============================================================================

function defaultReportWindow(
  period: "weekly" | "monthly" | "custom",
  now = new Date(),
): { startDate: string; endDate: string; label: string } {
  const endDate = todayIsoDate(now);
  if (period === "monthly") {
    const startDate = `${endDate.slice(0, 7)}-01`;
    return {
      startDate,
      endDate,
      label: `Monthly GTM Report (${endDate.slice(0, 7)})`,
    };
  }
  const startDate = addDaysIso(endDate, -6);
  return {
    startDate,
    endDate,
    label:
      period === "weekly"
        ? `Weekly GTM Report (${startDate} to ${endDate})`
        : `GTM Performance Report (${startDate} to ${endDate})`,
  };
}

function buildClientSafeReportMarkdown(
  clientName: string,
  title: string,
  analytics: RevenueAnalytics,
  options: {
    executiveSummary?: string;
    highlights?: string[];
    nextSteps?: string[];
  },
): string {
  const { funnel, attribution, channels, deliveryActivity } = analytics;
  const serviceLabel =
    analytics.serviceMode === "assisted"
      ? "Assisted GTM Service"
      : "Managed GTM Service";
  const periodLine =
    analytics.periodStart || analytics.periodEnd
      ? `${analytics.periodStart || "Inception"} to ${analytics.periodEnd || "Present"}`
      : "All-time";

  const lines: string[] = [
    `# ${title}`,
    "",
    `**Client:** ${clientName}  `,
    `**Service Mode:** ${serviceLabel}  `,
    `**Reporting Window:** ${periodLine}`,
    "",
    "## Executive Summary",
    options.executiveSummary?.trim() ||
      `During this period, ${clientName}'s ${serviceLabel.toLowerCase()} tracked ${funnel.targets} active targets, ${funnel.meetingsScheduled} scheduled meetings (${funnel.meetingsHeld} held), and ${attribution.total.dealCount} pipeline deals totaling ${formatInr(attribution.total.openPipelineInr)} in active pipeline and ${formatInr(attribution.total.wonValueInr)} in closed-won revenue.`,
    "",
    "## Sourced vs Influenced Attribution",
    "| Attribution | Deals | Open Pipeline | Weighted Pipeline | Won Deals | Won Value | Win Rate |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| Sourced | ${attribution.sourced.dealCount} | ${formatInr(attribution.sourced.openPipelineInr)} | ${formatInr(attribution.sourced.weightedPipelineInr)} | ${attribution.sourced.wonCount} | ${formatInr(attribution.sourced.wonValueInr)} | ${attribution.sourced.winRatePct}% |`,
    `| Influenced | ${attribution.influenced.dealCount} | ${formatInr(attribution.influenced.openPipelineInr)} | ${formatInr(attribution.influenced.weightedPipelineInr)} | ${attribution.influenced.wonCount} | ${formatInr(attribution.influenced.wonValueInr)} | ${attribution.influenced.winRatePct}% |`,
    ...(attribution.unattributed.dealCount > 0
      ? [
          `| Unattributed | ${attribution.unattributed.dealCount} | ${formatInr(attribution.unattributed.openPipelineInr)} | ${formatInr(attribution.unattributed.weightedPipelineInr)} | ${attribution.unattributed.wonCount} | ${formatInr(attribution.unattributed.wonValueInr)} | ${attribution.unattributed.winRatePct}% |`,
        ]
      : []),
    `| **Total** | **${attribution.total.dealCount}** | **${formatInr(attribution.total.openPipelineInr)}** | **${formatInr(attribution.total.weightedPipelineInr)}** | **${attribution.total.wonCount}** | **${formatInr(attribution.total.wonValueInr)}** | **${attribution.total.winRatePct}%** |`,
    "",
    `- **Sourced Share of Won Value:** ${attribution.sourcedShareOfWonPct}% | **Influenced Share:** ${attribution.influencedShareOfWonPct}%`,
    `- **Sourced Share of Open Pipeline:** ${attribution.sourcedShareOfPipelinePct}% | **Influenced Share:** ${attribution.influencedShareOfPipelinePct}%`,
    "",
    "## Funnel Performance",
    `- **Active Targets:** ${funnel.targets} (${funnel.qualifiedTargets} qualified, ${funnel.introducedTargets} introduced)`,
    `- **Contacts Identified:** ${funnel.contacts}`,
    `- **Outreach Messages Sent:** ${funnel.messagesSent} (${funnel.repliesReceived} replies, ${funnel.replyRatePct}% reply rate)`,
    `- **Meetings:** ${funnel.meetingsScheduled} scheduled / ${funnel.meetingsHeld} held`,
    `- **Proposals:** ${funnel.proposalsTotal} created / ${funnel.proposalsApproved} approved`,
    `- **Closed Outcomes:** ${funnel.dealsWon} won / ${funnel.dealsLost} lost (${funnel.overallWinRatePct}% win rate)`,
    `- **Stage Conversion:** Target→Qualified ${funnel.targetToQualifiedPct}% · Qualified→Meeting ${funnel.qualifiedToMeetingPct}% · Meeting→Proposal ${funnel.meetingToProposalPct}% · Proposal→Won ${funnel.proposalToWonPct}%`,
    "",
  ];

  if (channels.length > 0) {
    lines.push(
      "## Channel Breakdown",
      "| Source / Channel | Sourced | Influenced | Open Pipeline | Won Deals | Won Value |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const ch of channels.slice(0, 12)) {
      lines.push(
        `| ${ch.source.replace(/\|/g, "/")} | ${ch.sourcedCount} | ${ch.influencedCount} | ${formatInr(ch.openPipelineInr)} | ${ch.wonCount} | ${formatInr(ch.wonValueInr)} |`,
      );
    }
    lines.push("");
  }

  lines.push(
    "## Delivery Milestones",
    `- **Tasks:** ${deliveryActivity.tasksDone} completed, ${deliveryActivity.tasksOpen} open${analytics.serviceMode === "assisted" ? ` (${deliveryActivity.clientTasksOpen} assigned to client team)` : ""}`,
    `- **Approvals:** ${deliveryActivity.approvalsApproved} approved, ${deliveryActivity.approvalsPending} awaiting client review`,
    `- **Market Intelligence:** ${deliveryActivity.signalsCount} verified signals, ${deliveryActivity.opportunitiesCount} tracked opportunities`,
    "",
  );

  const highlights = options.highlights?.filter(Boolean) ?? [];
  if (highlights.length > 0) {
    lines.push("## Key Highlights");
    for (const h of highlights) lines.push(`- ${h}`);
    lines.push("");
  }

  const nextSteps = options.nextSteps?.filter(Boolean) ?? [];
  if (nextSteps.length > 0) {
    lines.push("## Next Steps");
    for (const n of nextSteps) lines.push(`- ${n}`);
    lines.push("");
  }

  return lines.join("\n").trim();
}

function createReportItem(
  ctx: Context,
  input: z.infer<typeof reportGenerateSchema>,
  now = new Date(),
): Item {
  const period = input.period ?? "weekly";
  const win = defaultReportWindow(period, now);
  const startDate = input.startDate || win.startDate;
  const endDate = input.endDate || win.endDate;
  if (startDate && endDate && startDate > endDate) {
    throw new Problem("Start date cannot be after end date.", 400);
  }
  const clientName = campaignDisplayName(ctx.campaign);
  const title = input.title?.trim() || `${clientName} — ${win.label}`;
  const analytics = computeAnalytics(ctx, startDate, endDate);
  const text = buildClientSafeReportMarkdown(clientName, title, analytics, {
    executiveSummary: input.executiveSummary,
    highlights: input.highlights,
    nextSteps: input.nextSteps,
  });
  const status = input.publish ? "published" : "draft";

  // Strictly client-safe report payload — zero agency cost, billing, or margin data.
  const draft: Draft = {
    kind: "report",
    title,
    status,
    due: endDate,
    targetId: "",
    data: {
      text,
      period,
      startDate,
      endDate,
      serviceMode: ctx.service.mode,
      executiveSummary: input.executiveSummary || "",
      highlights: input.highlights ?? [],
      nextSteps: input.nextSteps ?? [],
      metrics: analytics,
      generatedBy: ctx.actor,
      generatedAt: now.toISOString(),
      ...(status === "published"
        ? { publishedAt: now.toISOString(), publishedBy: ctx.actor }
        : {}),
    },
  };
  const saved = put(ctx.campaign.id, draft);
  audit(
    ctx.campaign.id,
    ctx.actor,
    status === "published"
      ? "revenue:report_published"
      : "revenue:report_drafted",
  );
  return saved;
}

function computeNextScheduleRun(
  cadence: "weekly" | "monthly",
  dayOfWeek: number,
  dayOfMonth: number,
  hourUtc: number,
  from = new Date(),
): string {
  if (cadence === "weekly") {
    const candidate = new Date(
      Date.UTC(
        from.getUTCFullYear(),
        from.getUTCMonth(),
        from.getUTCDate(),
        hourUtc,
        0,
        0,
        0,
      ),
    );
    let delta = (dayOfWeek - candidate.getUTCDay() + 7) % 7;
    if (delta === 0 && candidate.getTime() <= from.getTime()) {
      delta = 7;
    }
    candidate.setUTCDate(candidate.getUTCDate() + delta);
    return candidate.toISOString();
  }
  const candidate = new Date(
    Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth(),
      Math.min(dayOfMonth, 28),
      hourUtc,
      0,
      0,
      0,
    ),
  );
  if (candidate.getTime() <= from.getTime()) {
    const nextMonth = new Date(
      Date.UTC(
        from.getUTCFullYear(),
        from.getUTCMonth() + 1,
        Math.min(dayOfMonth, 28),
        hourUtc,
        0,
        0,
        0,
      ),
    );
    return nextMonth.toISOString();
  }
  return candidate.toISOString();
}

// ============================================================================
// Invoice & Payment Reconciliation Helpers (Admin-Only)
// ============================================================================

function nextInvoiceNumber(clientId: string, issueDate: string): string {
  const ym = issueDate.slice(0, 7).replace("-", "");
  const existing = items(clientId, "invoice");
  const prefix = `INV-${ym}-`;
  let maxSeq = 0;
  for (const inv of existing) {
    const numStr = str(inv.data.invoiceNumber, "");
    if (numStr.startsWith(prefix)) {
      const seq = Number.parseInt(numStr.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

function calculateInvoiceTotals(
  lineItems: { description: string; quantity: number; unitPrice: number }[],
  taxRate: number,
) {
  const normalized = lineItems.map((li) => ({
    description: li.description,
    quantity: li.quantity,
    unitPrice: Math.round(li.unitPrice),
    lineTotal: Math.round(li.quantity * li.unitPrice),
  }));
  const subtotal = normalized.reduce((acc, li) => acc + li.lineTotal, 0);
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const amount = subtotal + taxAmount;
  return { lineItems: normalized, subtotal, taxAmount, amount };
}

function reconcileInvoicePayments(
  clientId: string,
  invoiceId: string,
): Item {
  const inv = items(clientId, "invoice").find((i) => i.id === invoiceId);
  if (!inv) throw new Problem("Invoice not found.", 404);
  if (inv.status === "void") return inv;

  const allPayments = items(clientId, "payment").filter(
    (p) => str(p.data.invoiceId) === invoiceId && p.status === "completed",
  );
  const paidAmount = allPayments.reduce(
    (sum, p) => sum + Math.max(0, Math.round(num(p.data.amount, 0))),
    0,
  );
  const latestPaidAt = allPayments
    .map((p) => str(p.data.receivedAt, p.createdAt.slice(0, 10)))
    .sort()
    .at(-1) || "";

  const totalAmount = Math.max(0, Math.round(num(inv.data.amount, 0)));
  const today = todayIsoDate();
  let nextStatus = inv.status;
  if (inv.status !== "draft") {
    if (totalAmount > 0 && paidAmount >= totalAmount) {
      nextStatus = "paid";
    } else if (paidAmount > 0) {
      nextStatus = inv.due && inv.due < today ? "overdue" : "partially_paid";
    } else {
      nextStatus = inv.due && inv.due < today ? "overdue" : "issued";
    }
  }

  return put(
    clientId,
    {
      kind: "invoice",
      title: inv.title,
      targetId: inv.targetId,
      due: inv.due,
      status: nextStatus,
      data: {
        ...inv.data,
        paidAmount,
        balanceDue: Math.max(0, totalAmount - paidAmount),
        paidAt: nextStatus === "paid" ? latestPaidAt : "",
      },
    },
    inv.id,
  );
}

function buildRetainerInvoiceDraft(
  ctx: Context,
  retainer: Item,
  options: {
    periodLabel?: string;
    issueDate?: string;
    dueDate?: string;
    cycleKey?: string;
  } = {},
): Item {
  const clientId = ctx.campaign.id;
  const { config } = readBillingConfig(clientId);
  const issueDate = options.issueDate || todayIsoDate();
  const dueDate =
    options.dueDate || addDaysIso(issueDate, config.paymentTermsDays);
  const invoiceNumber = nextInvoiceNumber(clientId, issueDate);
  const serviceMode =
    str(retainer.data.serviceMode, ctx.service.mode) === "assisted"
      ? "assisted"
      : "managed";
  const currency =
    str(retainer.data.currency, config.currency) === "USD" ? "USD" : "INR";
  const cadence = str(retainer.data.cadence, "monthly");
  const fee = Math.round(num(retainer.data.amount, 0));
  const periodLabel =
    options.periodLabel?.trim() || `${issueDate.slice(0, 7)} (${cadence})`;

  const totals = calculateInvoiceTotals(
    [
      {
        description: `${retainer.title} — ${periodLabel}`,
        quantity: 1,
        unitPrice: fee,
      },
    ],
    config.taxRate,
  );

  return put(clientId, {
    kind: "invoice",
    title: `${invoiceNumber} — ${retainer.title}`,
    targetId: retainer.id,
    status: "draft",
    due: dueDate,
    data: {
      invoiceNumber,
      retainerId: retainer.id,
      cycleKey: options.cycleKey || issueDate.slice(0, 7),
      serviceMode,
      issueDate,
      dueDate,
      currency,
      taxRate: config.taxRate,
      lineItems: totals.lineItems,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      amount: totals.amount,
      paidAmount: 0,
      balanceDue: totals.amount,
      paidAt: "",
      billingEntity: config.billingEntity,
      gstin: config.gstin,
      bankDetails: config.bankDetails,
      notes: str(retainer.data.scopeSummary, ""),
    },
  });
}

// ============================================================================
// Optional Hosted Payment Gateway Calls (Stripe / Razorpay — Manual Link Only)
// ============================================================================

async function createStripeCheckoutLink(
  secretKey: string,
  params: {
    clientId: string;
    clientName: string;
    invoice: Item;
    remainingAmount: number;
    currency: "INR" | "USD";
    serviceMode: Mode;
    customerEmail?: string;
    successUrl: string;
    cancelUrl: string;
  },
): Promise<{ gatewayId: string; paymentLinkUrl: string; gatewayStatus: string }> {
  const invoiceNumber = str(params.invoice.data.invoiceNumber, params.invoice.id);
  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("payment_method_types[0]", "card");
  body.set(
    "line_items[0][price_data][currency]",
    params.currency.toLowerCase(),
  );
  body.set(
    "line_items[0][price_data][unit_amount]",
    String(Math.round(params.remainingAmount * 100)),
  );
  body.set(
    "line_items[0][price_data][product_data][name]",
    `${invoiceNumber} — ${params.clientName}`,
  );
  body.set(
    "line_items[0][price_data][product_data][description]",
    `${params.serviceMode === "assisted" ? "Assisted" : "Managed"} GTM Service Invoice`,
  );
  body.set("line_items[0][quantity]", "1");
  body.set("client_reference_id", params.invoice.id);
  body.set("metadata[clientId]", params.clientId);
  body.set("metadata[invoiceId]", params.invoice.id);
  body.set("metadata[invoiceNumber]", invoiceNumber);
  body.set("metadata[serviceMode]", params.serviceMode);
  body.set("success_url", params.successUrl);
  body.set("cancel_url", params.cancelUrl);
  if (params.customerEmail) {
    body.set("customer_email", params.customerEmail);
  }

  let response: Response;
  try {
    response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Problem(
      `Stripe connection error: ${sanitizeGatewayError(
        err instanceof Error ? err.message : "Network error",
        [secretKey],
      )}`,
      502,
    );
  }

  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const errObj = parsed.error as Record<string, unknown> | undefined;
    const msg =
      str(errObj?.message) || `Stripe returned HTTP ${response.status}.`;
    throw new Problem(
      `Stripe error: ${sanitizeGatewayError(msg, [secretKey])}`,
      502,
    );
  }

  const gatewayId = str(parsed.id);
  const paymentLinkUrl = str(parsed.url);
  if (!gatewayId || !paymentLinkUrl) {
    throw new Problem(
      "Stripe did not return a hosted checkout session URL.",
      502,
    );
  }
  return {
    gatewayId,
    paymentLinkUrl,
    gatewayStatus: str(parsed.payment_status, "unpaid"),
  };
}

async function verifyStripeCheckoutLink(
  secretKey: string,
  gatewayId: string,
): Promise<{ settled: boolean; failed: boolean; gatewayStatus: string }> {
  let response: Response;
  try {
    response = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(gatewayId)}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (err) {
    throw new Problem(
      `Stripe verification failed: ${sanitizeGatewayError(
        err instanceof Error ? err.message : "Network error",
        [secretKey],
      )}`,
      502,
    );
  }
  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // Ignore parse error
  }
  if (!response.ok) {
    const errObj = parsed.error as Record<string, unknown> | undefined;
    throw new Problem(
      `Stripe verification error: ${sanitizeGatewayError(
        str(errObj?.message, `HTTP ${response.status}`),
        [secretKey],
      )}`,
      502,
    );
  }
  const paymentStatus = str(parsed.payment_status, "unpaid");
  const sessionStatus = str(parsed.status, "open");
  return {
    settled: paymentStatus === "paid",
    failed: sessionStatus === "expired",
    gatewayStatus: `${sessionStatus}/${paymentStatus}`,
  };
}

async function createRazorpayPaymentLink(
  keyId: string,
  keySecret: string,
  params: {
    clientId: string;
    clientName: string;
    invoice: Item;
    remainingAmount: number;
    currency: "INR" | "USD";
    serviceMode: Mode;
    customerName?: string;
    customerEmail?: string;
    callbackUrl?: string;
  },
): Promise<{ gatewayId: string; paymentLinkUrl: string; gatewayStatus: string }> {
  const invoiceNumber = str(params.invoice.data.invoiceNumber, params.invoice.id);
  const auth = Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64");
  const payload: Record<string, unknown> = {
    amount: Math.round(params.remainingAmount * 100),
    currency: params.currency,
    accept_partial: false,
    reference_id: invoiceNumber.slice(0, 40),
    description: `${invoiceNumber} — ${params.clientName} (${params.serviceMode} GTM service)`.slice(
      0,
      2048,
    ),
    notify: { sms: false, email: false },
    reminder_enable: false,
    notes: {
      clientId: params.clientId,
      invoiceId: params.invoice.id,
      invoiceNumber,
      serviceMode: params.serviceMode,
    },
  };
  if (params.customerName || params.customerEmail) {
    payload.customer = {
      ...(params.customerName ? { name: params.customerName } : {}),
      ...(params.customerEmail ? { email: params.customerEmail } : {}),
    };
  }
  if (params.callbackUrl) {
    payload.callback_url = params.callbackUrl;
    payload.callback_method = "get";
  }

  let response: Response;
  try {
    response = await fetch("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Problem(
      `Razorpay connection error: ${sanitizeGatewayError(
        err instanceof Error ? err.message : "Network error",
        [keyId, keySecret],
      )}`,
      502,
    );
  }

  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // Ignore parse error
  }
  if (!response.ok) {
    const errObj = parsed.error as Record<string, unknown> | undefined;
    const msg =
      str(errObj?.description) || `Razorpay returned HTTP ${response.status}.`;
    throw new Problem(
      `Razorpay error: ${sanitizeGatewayError(msg, [keyId, keySecret])}`,
      502,
    );
  }

  const gatewayId = str(parsed.id);
  const paymentLinkUrl = str(parsed.short_url);
  if (!gatewayId || !paymentLinkUrl) {
    throw new Problem("Razorpay did not return a hosted payment link URL.", 502);
  }
  return {
    gatewayId,
    paymentLinkUrl,
    gatewayStatus: str(parsed.status, "created"),
  };
}

async function verifyRazorpayPaymentLink(
  keyId: string,
  keySecret: string,
  gatewayId: string,
): Promise<{ settled: boolean; failed: boolean; gatewayStatus: string }> {
  const auth = Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64");
  let response: Response;
  try {
    response = await fetch(
      `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(gatewayId)}`,
      {
        method: "GET",
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (err) {
    throw new Problem(
      `Razorpay verification failed: ${sanitizeGatewayError(
        err instanceof Error ? err.message : "Network error",
        [keyId, keySecret],
      )}`,
      502,
    );
  }
  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // Ignore parse error
  }
  if (!response.ok) {
    const errObj = parsed.error as Record<string, unknown> | undefined;
    throw new Problem(
      `Razorpay verification error: ${sanitizeGatewayError(
        str(errObj?.description, `HTTP ${response.status}`),
        [keyId, keySecret],
      )}`,
      502,
    );
  }
  const status = str(parsed.status, "created");
  return {
    settled: status === "paid",
    failed: status === "cancelled" || status === "expired",
    gatewayStatus: status,
  };
}

// ============================================================================
// Main Section Action Executor
// ============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;
  const clientName = campaignDisplayName(ctx.campaign);

  switch (action) {
    // ------------------------------------------------------------------------
    // Manager-Safe & Admin Actions: Analytics, Client-Safe Reports, Schedules
    // ------------------------------------------------------------------------
    case "summary": {
      const input = parseOrThrow(summarySchema, payload ?? {});
      if (input.startDate && input.endDate && input.startDate > input.endDate) {
        throw new Problem("Start date cannot be after end date.", 400);
      }
      const analytics = computeAnalytics(
        ctx,
        input.startDate || undefined,
        input.endDate || undefined,
      );
      if (ctx.role !== "admin") {
        const result: RevenueSummaryResult = {
          role: "manager",
          serviceMode: ctx.service.mode,
          analytics,
          profitability: null,
          usageSummary: null,
          gatewayStatus: null,
        };
        return result;
      }
      const { config } = readBillingConfig(clientId);
      const usageSummary = queryMeteredUsage(
        clientId,
        config.usdToInrRate,
        input.startDate || undefined,
        input.endDate || undefined,
      );
      const profitability = computeProfitability(
        ctx,
        analytics,
        usageSummary,
        input.startDate || undefined,
        input.endDate || undefined,
      );
      const gatewayStatus = buildGatewayStatus(clientId);
      const result: RevenueSummaryResult = {
        role: "admin",
        serviceMode: ctx.service.mode,
        analytics,
        profitability,
        usageSummary,
        gatewayStatus,
      };
      return result;
    }

    case "report": {
      const input = parseOrThrow(reportGenerateSchema, payload ?? {});
      return createReportItem(ctx, input);
    }

    case "update_report": {
      const input = parseOrThrow(reportUpdateSchema, payload);
      const existing = items(clientId, "report").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Report not found.", 404);
      const saved = put(
        clientId,
        {
          kind: "report",
          title: input.title,
          status: existing.status,
          due: existing.due,
          targetId: existing.targetId,
          data: {
            ...existing.data,
            text: input.text,
            ...(input.highlights !== undefined
              ? { highlights: input.highlights }
              : {}),
            ...(input.nextSteps !== undefined
              ? { nextSteps: input.nextSteps }
              : {}),
            editedBy: ctx.actor,
            editedAt: new Date().toISOString(),
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, "revenue:report_updated");
      return saved;
    }

    case "publish_report": {
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "report").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Report not found.", 404);
      if (!str(existing.data.text).trim()) {
        throw new Problem("Cannot publish an empty report.", 400);
      }
      const saved = put(
        clientId,
        {
          kind: "report",
          title: existing.title,
          status: "published",
          due: existing.due,
          targetId: existing.targetId,
          data: {
            ...existing.data,
            publishedAt: new Date().toISOString(),
            publishedBy: ctx.actor,
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, "revenue:report_published");
      return saved;
    }

    case "unpublish_report": {
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "report").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Report not found.", 404);
      const saved = put(
        clientId,
        {
          kind: "report",
          title: existing.title,
          status: "draft",
          due: existing.due,
          targetId: existing.targetId,
          data: {
            ...existing.data,
            unpublishedAt: new Date().toISOString(),
            unpublishedBy: ctx.actor,
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, "revenue:report_unpublished");
      return saved;
    }

    case "delete_report": {
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "report").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Report not found.", 404);
      remove(clientId, "report", existing.id);
      audit(clientId, ctx.actor, "revenue:report_deleted");
      return { deleted: existing.id };
    }

    case "export_report": {
      const input = parseOrThrow(exportReportSchema, payload);
      const report = items(clientId, "report").find((i) => i.id === input.id);
      if (!report) throw new Problem("Report not found.", 404);
      const slug = `${clientId}-report-${report.due || todayIsoDate()}`.replace(
        /[^a-zA-Z0-9_-]+/g,
        "-",
      );
      if (input.format === "markdown") {
        const res: ReportExportPayload = {
          filename: `${slug}.md`,
          mimeType: "text/markdown;charset=utf-8",
          content: str(report.data.text, ""),
        };
        return res;
      }
      const metrics = report.data.metrics as RevenueAnalytics | undefined;
      if (input.format === "json") {
        const res: ReportExportPayload = {
          filename: `${slug}.json`,
          mimeType: "application/json;charset=utf-8",
          content: JSON.stringify(
            {
              id: report.id,
              clientId,
              clientName,
              title: report.title,
              status: report.status,
              period: str(report.data.period, "weekly"),
              startDate: str(report.data.startDate),
              endDate: str(report.data.endDate),
              publishedAt: str(report.data.publishedAt),
              text: str(report.data.text),
              metrics: metrics ?? null,
            },
            null,
            2,
          ),
        };
        return res;
      }
      // CSV export (client-safe metrics only)
      const rows: unknown[][] = [];
      if (metrics) {
        rows.push([
          "Attribution",
          "Sourced",
          metrics.attribution.sourced.dealCount,
          metrics.attribution.sourced.openPipelineInr,
          metrics.attribution.sourced.wonCount,
          metrics.attribution.sourced.wonValueInr,
          `${metrics.attribution.sourced.winRatePct}%`,
        ]);
        rows.push([
          "Attribution",
          "Influenced",
          metrics.attribution.influenced.dealCount,
          metrics.attribution.influenced.openPipelineInr,
          metrics.attribution.influenced.wonCount,
          metrics.attribution.influenced.wonValueInr,
          `${metrics.attribution.influenced.winRatePct}%`,
        ]);
        rows.push([
          "Attribution",
          "Total",
          metrics.attribution.total.dealCount,
          metrics.attribution.total.openPipelineInr,
          metrics.attribution.total.wonCount,
          metrics.attribution.total.wonValueInr,
          `${metrics.attribution.total.winRatePct}%`,
        ]);
        for (const ch of metrics.channels) {
          rows.push([
            "Channel",
            ch.source,
            ch.sourcedCount + ch.influencedCount + ch.unattributedCount,
            ch.openPipelineInr,
            ch.wonCount,
            ch.wonValueInr,
            `${ch.winRatePct}%`,
          ]);
        }
      }
      const res: ReportExportPayload = {
        filename: `${slug}.csv`,
        mimeType: "text/csv;charset=utf-8",
        content: toCsv(
          [
            "Section",
            "Label",
            "Deals",
            "Open Pipeline (INR)",
            "Won Deals",
            "Won Value (INR)",
            "Win Rate",
          ],
          rows,
        ),
      };
      return res;
    }

    case "save_schedule": {
      const input = parseOrThrow(scheduleSchema, payload);
      if (input.autoPublish && ctx.role !== "admin") {
        throw new Problem(
          "Only admins can enable automatic publishing on scheduled reports; managers may schedule drafts for review.",
          403,
        );
      }
      const existing = input.id
        ? items(clientId, "report_schedule").find((i) => i.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Report schedule not found.", 404);
      }
      const nextRunAt = computeNextScheduleRun(
        input.cadence,
        input.dayOfWeek,
        input.dayOfMonth,
        input.hourUtc,
      );
      const title =
        input.title ||
        (input.cadence === "weekly"
          ? `Weekly Client Report Schedule`
          : `Monthly Client Report Schedule`);
      const saved = put(
        clientId,
        {
          kind: "report_schedule",
          title,
          status: input.enabled ? "active" : "paused",
          due: nextRunAt.slice(0, 10),
          targetId: "",
          data: {
            cadence: input.cadence,
            dayOfWeek: input.dayOfWeek,
            dayOfMonth: input.dayOfMonth,
            hourUtc: input.hourUtc,
            autoPublish: ctx.role === "admin" ? input.autoPublish : false,
            adminAuthorized: ctx.role === "admin",
            nextRunAt,
            lastRunAt: existing ? str(existing.data.lastRunAt) : "",
            lastReportId: existing ? str(existing.data.lastReportId) : "",
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "revenue:schedule_saved");
      return saved;
    }

    case "delete_schedule": {
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "report_schedule").find(
        (i) => i.id === input.id,
      );
      if (!existing) throw new Problem("Report schedule not found.", 404);
      remove(clientId, "report_schedule", existing.id);
      audit(clientId, ctx.actor, "revenue:schedule_deleted");
      return { deleted: existing.id };
    }

    // ------------------------------------------------------------------------
    // Admin-Only Actions: Retainers, Invoices, Payments, Expenses, Billing, GW
    // ------------------------------------------------------------------------
    case "save_retainer": {
      requireAdmin(ctx);
      const input = parseOrThrow(retainerSchema, payload);
      if (input.renewalDate < input.startDate) {
        throw new Problem("Renewal date cannot be before start date.", 400);
      }
      const existing = input.id
        ? items(clientId, "retainer").find((i) => i.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Retainer not found.", 404);
      }
      const saved = put(
        clientId,
        {
          kind: "retainer",
          title: input.title,
          status: input.status,
          due: input.renewalDate,
          targetId: "",
          data: {
            ...(existing?.data ?? {}),
            serviceMode: input.serviceMode ?? ctx.service.mode,
            cadence: input.cadence,
            amount: input.amount,
            currency: input.currency,
            startDate: input.startDate,
            renewalDate: input.renewalDate,
            billingDay: input.billingDay,
            autoDraftInvoice: input.autoDraftInvoice,
            includedHours: input.includedHours,
            scopeSummary: input.scopeSummary,
            notes: input.notes,
            selfServiceAllowed: false,
            adminAuthorized: true,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "revenue:retainer_saved");
      return saved;
    }

    case "renew_retainer": {
      requireAdmin(ctx);
      const input = parseOrThrow(renewRetainerSchema, payload);
      const existing = items(clientId, "retainer").find(
        (i) => i.id === input.id,
      );
      if (!existing) throw new Problem("Retainer not found.", 404);
      if (existing.status === "cancelled") {
        throw new Problem(
          "Cancelled retainers cannot be renewed; create a new retainer instead.",
          400,
        );
      }
      const cadence = str(existing.data.cadence, "monthly");
      const currentRenewal = str(existing.data.renewalDate, existing.due) || todayIsoDate();
      const nextRenewalDate =
        input.nextRenewalDate ||
        (cadence === "quarterly"
          ? addMonthsIso(currentRenewal, 3)
          : cadence === "annual"
            ? addMonthsIso(currentRenewal, 12)
            : addMonthsIso(currentRenewal, 1));
      if (nextRenewalDate <= currentRenewal) {
        throw new Problem(
          "Next renewal date must be after the current renewal date.",
          400,
        );
      }
      const amount =
        input.newAmount !== undefined
          ? input.newAmount
          : Math.round(num(existing.data.amount, 0));
      const history = Array.isArray(existing.data.renewalHistory)
        ? existing.data.renewalHistory
        : [];
      const updated = put(
        clientId,
        {
          kind: "retainer",
          title: existing.title,
          status: "active",
          due: nextRenewalDate,
          targetId: "",
          data: {
            ...existing.data,
            amount,
            renewalDate: nextRenewalDate,
            lastRenewedAt: new Date().toISOString(),
            renewalHistory: [
              ...history,
              {
                renewedAt: new Date().toISOString(),
                previousRenewalDate: currentRenewal,
                nextRenewalDate,
                amount,
                by: ctx.actor,
                note: input.note || "",
              },
            ].slice(-24),
          },
        },
        existing.id,
      );
      let draftInvoice: Item | null = null;
      if (input.createDraftInvoice) {
        draftInvoice = buildRetainerInvoiceDraft(ctx, updated, {
          periodLabel: `Renewal cycle ending ${nextRenewalDate}`,
          cycleKey: nextRenewalDate.slice(0, 7),
        });
      }
      audit(clientId, ctx.actor, "revenue:retainer_renewed");
      return { retainer: updated, draftInvoice };
    }

    case "delete_retainer": {
      requireAdmin(ctx);
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "retainer").find(
        (i) => i.id === input.id,
      );
      if (!existing) throw new Problem("Retainer not found.", 404);
      const linked = items(clientId, "invoice").some(
        (inv) =>
          str(inv.data.retainerId) === existing.id && inv.status !== "void",
      );
      if (linked) {
        throw new Problem(
          "Retainer has linked non-void invoices; mark it cancelled instead of deleting.",
          400,
        );
      }
      remove(clientId, "retainer", existing.id);
      audit(clientId, ctx.actor, "revenue:retainer_deleted");
      return { deleted: existing.id };
    }

    case "save_invoice": {
      requireAdmin(ctx);
      const input = parseOrThrow(invoiceSchema, payload);
      const { config } = readBillingConfig(clientId);
      const existing = input.id
        ? items(clientId, "invoice").find((i) => i.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Invoice not found.", 404);
      }
      if (
        existing &&
        (existing.status === "paid" || existing.status === "void")
      ) {
        throw new Problem(
          `Cannot modify a ${existing.status} invoice.`,
          400,
        );
      }
      if (input.retainerId) {
        const ret = items(clientId, "retainer").find(
          (r) => r.id === input.retainerId,
        );
        if (!ret) throw new Problem("Referenced retainer not found.", 404);
      }

      const issueDate =
        input.issueDate ||
        (existing ? str(existing.data.issueDate, todayIsoDate()) : todayIsoDate());
      const dueDate =
        input.dueDate ||
        (existing?.due || addDaysIso(issueDate, config.paymentTermsDays));
      if (dueDate < issueDate) {
        throw new Problem("Invoice due date cannot be before issue date.", 400);
      }
      const taxRate = input.taxRate ?? config.taxRate;
      const totals = calculateInvoiceTotals(input.lineItems, taxRate);
      const invoiceNumber =
        input.invoiceNumber ||
        (existing
          ? str(existing.data.invoiceNumber, nextInvoiceNumber(clientId, issueDate))
          : nextInvoiceNumber(clientId, issueDate));
      const paidAmount = existing ? Math.round(num(existing.data.paidAmount, 0)) : 0;
      if (totals.amount < paidAmount) {
        throw new Problem(
          "Invoice total cannot be reduced below the amount already paid.",
          400,
        );
      }

      const saved = put(
        clientId,
        {
          kind: "invoice",
          title: input.title,
          status: existing ? existing.status : "draft",
          due: dueDate,
          targetId: input.targetId || input.retainerId || "",
          data: {
            ...(existing?.data ?? {}),
            invoiceNumber,
            retainerId: input.retainerId || "",
            serviceMode: input.serviceMode ?? ctx.service.mode,
            issueDate,
            dueDate,
            currency: input.currency,
            taxRate,
            lineItems: totals.lineItems,
            subtotal: totals.subtotal,
            taxAmount: totals.taxAmount,
            amount: totals.amount,
            paidAmount,
            balanceDue: Math.max(0, totals.amount - paidAmount),
            billingEntity: config.billingEntity,
            gstin: config.gstin,
            bankDetails: config.bankDetails,
            notes: input.notes,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "revenue:invoice_saved");
      return saved;
    }

    case "invoice_from_retainer": {
      requireAdmin(ctx);
      const input = parseOrThrow(invoiceFromRetainerSchema, payload);
      const retainer = items(clientId, "retainer").find(
        (r) => r.id === input.retainerId,
      );
      if (!retainer) throw new Problem("Retainer not found.", 404);
      const inv = buildRetainerInvoiceDraft(ctx, retainer, {
        periodLabel: input.periodLabel,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
      });
      audit(clientId, ctx.actor, "revenue:invoice_from_retainer");
      return inv;
    }

    case "invoice_from_campaign": {
      requireAdmin(ctx);
      const input = parseOrThrow(invoiceFromCampaignSchema, payload ?? {});
      if (ctx.campaign.fee === null || ctx.campaign.fee <= 0) {
        throw new Problem(
          "Campaign per-introduction fee is not configured.",
          400,
        );
      }
      const earnedTargets = ctx.campaign.targets.filter(
        (t) => t.feeStatus === "Earned",
      );
      if (earnedTargets.length === 0) {
        throw new Problem(
          "No targets currently have an un-invoiced 'Earned' milestone fee.",
          400,
        );
      }
      const { config } = readBillingConfig(clientId);
      const issueDate = input.issueDate || todayIsoDate();
      const dueDate =
        input.dueDate || addDaysIso(issueDate, config.paymentTermsDays);
      const invoiceNumber = nextInvoiceNumber(clientId, issueDate);
      const lineItems = earnedTargets.map((t) => ({
        description: `Qualified introduction fee — ${t.company}${t.introduced ? ` (${t.introduced})` : ""}`,
        quantity: 1,
        unitPrice: ctx.campaign.fee ?? 0,
      }));
      const totals = calculateInvoiceTotals(lineItems, config.taxRate);
      const inv = put(clientId, {
        kind: "invoice",
        title: `${invoiceNumber} — ${clientName} Milestone Introductions (${earnedTargets.length})`,
        status: "draft",
        due: dueDate,
        targetId: earnedTargets.length === 1 ? earnedTargets[0].id : "",
        data: {
          invoiceNumber,
          retainerId: "",
          serviceMode: ctx.service.mode,
          issueDate,
          dueDate,
          currency: "INR",
          taxRate: config.taxRate,
          lineItems: totals.lineItems,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          amount: totals.amount,
          paidAmount: 0,
          balanceDue: totals.amount,
          paidAt: "",
          billingEntity: config.billingEntity,
          gstin: config.gstin,
          bankDetails: config.bankDetails,
          notes: input.notes || "Generated from earned campaign milestone introductions.",
        },
      });
      audit(clientId, ctx.actor, "revenue:invoice_from_campaign");
      return inv;
    }

    case "transition_invoice": {
      requireAdmin(ctx);
      const input = parseOrThrow(transitionInvoiceSchema, payload);
      const existing = items(clientId, "invoice").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Invoice not found.", 404);
      const paidAmount = Math.round(num(existing.data.paidAmount, 0));

      let nextStatus = existing.status;
      let nextDue = existing.due;
      const extraData: Record<string, unknown> = {};

      if (input.transition === "issue") {
        if (existing.status !== "draft") {
          throw new Problem("Only draft invoices can be issued.", 400);
        }
        nextStatus = "issued";
        extraData.issuedAt = new Date().toISOString();
        extraData.issuedBy = ctx.actor;
      } else if (input.transition === "void") {
        if (existing.status === "void") {
          throw new Problem("Invoice is already void.", 400);
        }
        if (paidAmount > 0) {
          throw new Problem(
            "Refund completed payments before voiding this invoice.",
            400,
          );
        }
        nextStatus = "void";
        extraData.voidedAt = new Date().toISOString();
        extraData.voidedBy = ctx.actor;
        extraData.voidReason = input.reason || "Voided by admin";
      } else if (input.transition === "reopen") {
        if (existing.status !== "overdue") {
          throw new Problem("Only overdue invoices can be reopened.", 400);
        }
        nextDue = input.dueDate || addDaysIso(todayIsoDate(), 7);
        nextStatus = paidAmount > 0 ? "partially_paid" : "issued";
        extraData.dueDate = nextDue;
      }

      const saved = put(
        clientId,
        {
          kind: "invoice",
          title: existing.title,
          status: nextStatus,
          due: nextDue,
          targetId: existing.targetId,
          data: {
            ...existing.data,
            ...extraData,
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `revenue:invoice_${input.transition}`);
      return saved;
    }

    case "delete_invoice": {
      requireAdmin(ctx);
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "invoice").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Invoice not found.", 404);
      if (existing.status !== "draft") {
        throw new Problem(
          "Only draft invoices can be deleted; void issued invoices instead.",
          400,
        );
      }
      const hasPayments = items(clientId, "payment").some(
        (p) => str(p.data.invoiceId) === existing.id,
      );
      if (hasPayments) {
        throw new Problem("Cannot delete an invoice with payment records.", 400);
      }
      remove(clientId, "invoice", existing.id);
      audit(clientId, ctx.actor, "revenue:invoice_deleted");
      return { deleted: existing.id };
    }

    case "record_payment": {
      requireAdmin(ctx);
      const input = parseOrThrow(recordPaymentSchema, payload);
      const invoice = items(clientId, "invoice").find(
        (i) => i.id === input.invoiceId,
      );
      if (!invoice) throw new Problem("Invoice not found.", 404);
      if (
        invoice.status !== "issued" &&
        invoice.status !== "partially_paid" &&
        invoice.status !== "overdue"
      ) {
        throw new Problem(
          `Payments can only be recorded against issued, partially paid, or overdue invoices (current status: ${invoice.status}).`,
          400,
        );
      }
      const totalAmt = Math.round(num(invoice.data.amount, 0));
      const paidSoFar = Math.round(num(invoice.data.paidAmount, 0));
      const remaining = Math.max(0, totalAmt - paidSoFar);
      if (input.amount > remaining) {
        throw new Problem(
          `Payment amount (${input.amount}) exceeds remaining balance (${remaining}).`,
          400,
        );
      }
      const receivedAt = input.receivedAt || todayIsoDate();
      const invoiceNumber = str(invoice.data.invoiceNumber, invoice.id);
      const payment = put(clientId, {
        kind: "payment",
        title: `Payment for ${invoiceNumber} (${input.method})`,
        status: "completed",
        due: receivedAt,
        targetId: invoice.id,
        data: {
          invoiceId: invoice.id,
          invoiceNumber,
          amount: input.amount,
          currency: str(invoice.data.currency, "INR"),
          method: input.method,
          reference: input.reference,
          receivedAt,
          notes: input.notes,
          recordedBy: ctx.actor,
        },
      });
      const updatedInvoice = reconcileInvoicePayments(clientId, invoice.id);
      audit(clientId, ctx.actor, "revenue:payment_recorded");
      return { payment, invoice: updatedInvoice };
    }

    case "refund_payment": {
      requireAdmin(ctx);
      const input = parseOrThrow(refundPaymentSchema, payload);
      const existing = items(clientId, "payment").find((p) => p.id === input.id);
      if (!existing) throw new Problem("Payment not found.", 404);
      if (existing.status !== "completed") {
        throw new Problem("Only completed payments can be marked refunded.", 400);
      }
      const refunded = put(
        clientId,
        {
          kind: "payment",
          title: existing.title,
          status: "refunded",
          due: existing.due,
          targetId: existing.targetId,
          data: {
            ...existing.data,
            refundReason: input.reason,
            refundedAt: new Date().toISOString(),
            refundedBy: ctx.actor,
          },
        },
        existing.id,
      );
      const invoiceId = str(existing.data.invoiceId);
      const updatedInvoice = invoiceId
        ? reconcileInvoicePayments(clientId, invoiceId)
        : null;
      audit(clientId, ctx.actor, "revenue:payment_refunded");
      return { payment: refunded, invoice: updatedInvoice };
    }

    case "save_expense": {
      requireAdmin(ctx);
      const input = parseOrThrow(expenseSchema, payload);
      const existing = input.id
        ? items(clientId, "expense").find((e) => e.id === input.id)
        : undefined;
      if (input.id && !existing) {
        throw new Problem("Expense or time entry not found.", 404);
      }

      let computedAmount = 0;
      let hours = 0;
      let hourlyRate = 0;
      if (input.category === "time") {
        if (!input.hours || input.hours <= 0) {
          throw new Problem("Time entries require hours greater than 0.", 400);
        }
        hours = round2(input.hours);
        hourlyRate = Math.round(input.hourlyRate ?? 0);
        computedAmount = Math.round(hours * hourlyRate);
      } else {
        if (input.amount === undefined) {
          throw new Problem("Expense entries require a non-negative amount.", 400);
        }
        computedAmount = input.amount;
      }

      const saved = put(
        clientId,
        {
          kind: "expense",
          title: input.title,
          status: "recorded",
          due: input.date,
          targetId: input.targetId || "",
          data: {
            category: input.category,
            date: input.date,
            amount: computedAmount,
            currency: "INR",
            hours,
            hourlyRate,
            staffName: input.staffName,
            vendor: input.vendor,
            billable: input.billable,
            notes: input.notes,
            recordedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(
        clientId,
        ctx.actor,
        input.category === "time"
          ? "revenue:time_logged"
          : "revenue:expense_saved",
      );
      return saved;
    }

    case "delete_expense": {
      requireAdmin(ctx);
      const input = parseOrThrow(idOnlySchema, payload);
      const existing = items(clientId, "expense").find((e) => e.id === input.id);
      if (!existing) throw new Problem("Expense entry not found.", 404);
      remove(clientId, "expense", existing.id);
      audit(clientId, ctx.actor, "revenue:expense_deleted");
      return { deleted: existing.id };
    }

    case "save_billing_config": {
      requireAdmin(ctx);
      const input = parseOrThrow(billingConfigSchema, payload);
      if (input.clearStripeKey) {
        storeGatewaySecret(clientId, "stripe", null);
      } else if (input.stripeSecretKey) {
        storeGatewaySecret(clientId, "stripe", input.stripeSecretKey);
      }
      if (input.clearRazorpayKeys) {
        storeGatewaySecret(clientId, "razorpay_id", null);
        storeGatewaySecret(clientId, "razorpay_secret", null);
      } else {
        if (input.razorpayKeyId) {
          storeGatewaySecret(clientId, "razorpay_id", input.razorpayKeyId);
        }
        if (input.razorpayKeySecret) {
          storeGatewaySecret(
            clientId,
            "razorpay_secret",
            input.razorpayKeySecret,
          );
        }
      }

      const { item: existing } = readBillingConfig(clientId);
      // NEVER store secrets or keys inside Item.data!
      const saved = put(
        clientId,
        {
          kind: "billing",
          title: `${clientName} Billing & Gateway Configuration`,
          status: input.provider === "none" ? "manual" : "gateway_configured",
          due: "",
          targetId: "",
          data: {
            provider: input.provider,
            mode: input.mode,
            currency: input.currency,
            taxRate: input.taxRate,
            paymentTermsDays: input.paymentTermsDays,
            usdToInrRate: input.usdToInrRate,
            billingEntity: input.billingEntity,
            gstin: input.gstin,
            bankDetails: input.bankDetails,
            autoChargeEnabled: false,
            updatedBy: ctx.actor,
            updatedAt: new Date().toISOString(),
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "revenue:billing_config_saved");
      return {
        billing: saved,
        gatewayStatus: buildGatewayStatus(clientId),
      };
    }

    case "create_payment_link": {
      requireAdmin(ctx);
      const input = parseOrThrow(createPaymentLinkSchema, payload);
      const invoice = items(clientId, "invoice").find(
        (i) => i.id === input.invoiceId,
      );
      if (!invoice) throw new Problem("Invoice not found.", 404);
      if (
        invoice.status !== "issued" &&
        invoice.status !== "partially_paid" &&
        invoice.status !== "overdue"
      ) {
        throw new Problem(
          "Payment links can only be generated for issued, partially paid, or overdue invoices.",
          400,
        );
      }
      const totalAmt = Math.round(num(invoice.data.amount, 0));
      const paidAmt = Math.round(num(invoice.data.paidAmount, 0));
      const remaining = Math.max(0, totalAmt - paidAmt);
      if (remaining <= 0) {
        throw new Problem("Invoice has no remaining balance to collect.", 400);
      }

      const { config } = readBillingConfig(clientId);
      if (config.provider === "none") {
        throw new Problem(
          "No payment gateway is enabled. Configure Stripe or Razorpay in Billing Settings first.",
          400,
        );
      }
      const currency =
        str(invoice.data.currency, config.currency) === "USD" ? "USD" : "INR";
      const serviceMode =
        str(invoice.data.serviceMode, ctx.service.mode) === "assisted"
          ? "assisted"
          : "managed";

      let linkResult: {
        gatewayId: string;
        paymentLinkUrl: string;
        gatewayStatus: string;
      };

      if (config.provider === "stripe") {
        const stripe = resolveGatewaySecret(clientId, "stripe");
        if (!stripe.value) {
          throw new Problem(
            "Stripe secret key is not configured for this client.",
            400,
          );
        }
        const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").trim();
        const fallbackBase =
          appOrigin && /^https:\/\//.test(appOrigin)
            ? appOrigin.replace(/\/+$/, "")
            : "";
        const successUrl = input.successUrl || (fallbackBase ? `${fallbackBase}/?payment=success` : "");
        const cancelUrl = input.cancelUrl || (fallbackBase ? `${fallbackBase}/?payment=cancelled` : "");
        if (!successUrl || !cancelUrl) {
          throw new Problem(
            "Stripe hosted checkout requires HTTPS successUrl and cancelUrl (or NEXT_PUBLIC_APP_URL set to an https:// origin).",
            400,
          );
        }
        linkResult = await createStripeCheckoutLink(stripe.value, {
          clientId,
          clientName,
          invoice,
          remainingAmount: remaining,
          currency,
          serviceMode,
          customerEmail: input.customerEmail || undefined,
          successUrl,
          cancelUrl,
        });
      } else {
        const keyId = resolveGatewaySecret(clientId, "razorpay_id");
        const keySecret = resolveGatewaySecret(clientId, "razorpay_secret");
        if (!keyId.value || !keySecret.value) {
          throw new Problem(
            "Razorpay Key ID and Key Secret must both be configured for this client.",
            400,
          );
        }
        linkResult = await createRazorpayPaymentLink(
          keyId.value,
          keySecret.value,
          {
            clientId,
            clientName,
            invoice,
            remainingAmount: remaining,
            currency,
            serviceMode,
            customerName: input.customerName || undefined,
            customerEmail: input.customerEmail || undefined,
            callbackUrl: input.successUrl || undefined,
          },
        );
      }

      const invoiceNumber = str(invoice.data.invoiceNumber, invoice.id);
      const payment = put(clientId, {
        kind: "payment",
        title: `Hosted Payment Link — ${invoiceNumber} (${config.provider})`,
        status: "pending",
        due: invoice.due,
        targetId: invoice.id,
        data: {
          invoiceId: invoice.id,
          invoiceNumber,
          amount: remaining,
          currency,
          method: config.provider,
          reference: linkResult.gatewayId,
          gatewayProvider: config.provider,
          gatewayId: linkResult.gatewayId,
          gatewayStatus: linkResult.gatewayStatus,
          paymentLinkUrl: linkResult.paymentLinkUrl,
          createdBy: ctx.actor,
          createdAt: new Date().toISOString(),
        },
      });

      const updatedInvoice = put(
        clientId,
        {
          kind: "invoice",
          title: invoice.title,
          status: invoice.status,
          due: invoice.due,
          targetId: invoice.targetId,
          data: {
            ...invoice.data,
            gatewayProvider: config.provider,
            gatewayReference: linkResult.gatewayId,
            paymentLinkUrl: linkResult.paymentLinkUrl,
          },
        },
        invoice.id,
      );

      audit(clientId, ctx.actor, "revenue:payment_link_created");
      return {
        payment,
        invoice: updatedInvoice,
        paymentLinkUrl: linkResult.paymentLinkUrl,
      };
    }

    case "verify_payment_link": {
      requireAdmin(ctx);
      const input = parseOrThrow(verifyPaymentLinkSchema, payload);
      const payment = items(clientId, "payment").find(
        (p) => p.id === input.paymentId,
      );
      if (!payment) throw new Problem("Payment record not found.", 404);
      const provider = str(payment.data.gatewayProvider);
      const gatewayId = str(payment.data.gatewayId);
      if (!provider || !gatewayId) {
        throw new Problem(
          "This payment record is not linked to a payment gateway.",
          400,
        );
      }

      let check: { settled: boolean; failed: boolean; gatewayStatus: string };
      if (provider === "stripe") {
        const stripe = resolveGatewaySecret(clientId, "stripe");
        if (!stripe.value) {
          throw new Problem("Stripe secret key is not configured.", 400);
        }
        check = await verifyStripeCheckoutLink(stripe.value, gatewayId);
      } else if (provider === "razorpay") {
        const keyId = resolveGatewaySecret(clientId, "razorpay_id");
        const keySecret = resolveGatewaySecret(clientId, "razorpay_secret");
        if (!keyId.value || !keySecret.value) {
          throw new Problem("Razorpay credentials are not configured.", 400);
        }
        check = await verifyRazorpayPaymentLink(
          keyId.value,
          keySecret.value,
          gatewayId,
        );
      } else {
        throw new Problem("Unsupported gateway provider on payment record.", 400);
      }

      const nextStatus = check.settled
        ? "completed"
        : check.failed
          ? "failed"
          : payment.status;
      const receivedAt = check.settled
        ? str(payment.data.receivedAt, todayIsoDate())
        : str(payment.data.receivedAt, "");

      const updatedPayment = put(
        clientId,
        {
          kind: "payment",
          title: payment.title,
          status: nextStatus,
          due: receivedAt || payment.due,
          targetId: payment.targetId,
          data: {
            ...payment.data,
            gatewayStatus: check.gatewayStatus,
            receivedAt,
            lastVerifiedAt: new Date().toISOString(),
            lastVerifiedBy: ctx.actor,
          },
        },
        payment.id,
      );

      const invoiceId = str(payment.data.invoiceId);
      const updatedInvoice =
        invoiceId && check.settled
          ? reconcileInvoicePayments(clientId, invoiceId)
          : null;

      audit(clientId, ctx.actor, "revenue:payment_link_verified");
      return {
        payment: updatedPayment,
        invoice: updatedInvoice,
        gatewayStatus: check.gatewayStatus,
        settled: check.settled,
      };
    }

    case "export_ledger": {
      requireAdmin(ctx);
      const input = parseOrThrow(exportLedgerSchema, payload);
      const slug = `${clientId}-${input.scope}-${todayIsoDate()}`.replace(
        /[^a-zA-Z0-9_-]+/g,
        "-",
      );

      if (input.scope === "profitability") {
        const { config } = readBillingConfig(clientId);
        const analytics = computeAnalytics(
          ctx,
          input.startDate || undefined,
          input.endDate || undefined,
        );
        const usageSummary = queryMeteredUsage(
          clientId,
          config.usdToInrRate,
          input.startDate || undefined,
          input.endDate || undefined,
        );
        const prof = computeProfitability(
          ctx,
          analytics,
          usageSummary,
          input.startDate || undefined,
          input.endDate || undefined,
        );
        if (input.format === "json") {
          return {
            filename: `${slug}.json`,
            mimeType: "application/json;charset=utf-8",
            content: JSON.stringify(
              { clientId, clientName, profitability: prof, usageSummary },
              null,
              2,
            ),
          } satisfies ReportExportPayload;
        }
        return {
          filename: `${slug}.csv`,
          mimeType: "text/csv;charset=utf-8",
          content: toCsv(
            ["Metric", "Value"],
            [
              ["Active Retainers", prof.retainers.activeCount],
              ["MRR (INR)", prof.retainers.mrrInr],
              ["ARR (INR)", prof.retainers.arrInr],
              ["Total Invoiced (INR)", prof.billing.totalInvoicedInr],
              ["Total Collected (INR)", prof.billing.totalCollectedInr],
              ["Outstanding (INR)", prof.billing.outstandingInr],
              ["Overdue (INR)", prof.billing.overdueInr],
              ["Direct Expenses (INR)", prof.costs.directExpensesInr],
              ["Labor Cost (INR)", prof.costs.laborCostInr],
              ["Logged Hours", prof.costs.loggedHours],
              ["Metered API/AI Usage (USD)", prof.costs.meteredUsageUsd],
              ["Metered API/AI Usage (INR)", prof.costs.meteredUsageInr],
              ["Total Tracked Cost (INR)", prof.costs.totalTrackedCostInr],
              ["Accrual Profit (INR)", prof.profitability.accrualProfitInr],
              ["Gross Margin (%)", prof.profitability.grossMarginPct ?? ""],
              ["Cash Profit (INR)", prof.profitability.cashProfitInr],
              ["Won ROI Multiple", prof.funnelRoi.wonRoiMultiple ?? ""],
              ["Pipeline ROI Multiple", prof.funnelRoi.pipelineRoiMultiple ?? ""],
            ],
          ),
        } satisfies ReportExportPayload;
      }

      const kindMap = {
        invoices: "invoice",
        payments: "payment",
        retainers: "retainer",
        expenses: "expense",
      } as const;
      const list = items(clientId, kindMap[input.scope]).filter((it) =>
        inDateRange(it.due || it.createdAt, input.startDate, input.endDate),
      );
      if (input.format === "json") {
        return {
          filename: `${slug}.json`,
          mimeType: "application/json;charset=utf-8",
          content: JSON.stringify(list, null, 2),
        } satisfies ReportExportPayload;
      }

      if (input.scope === "invoices") {
        return {
          filename: `${slug}.csv`,
          mimeType: "text/csv;charset=utf-8",
          content: toCsv(
            [
              "Invoice Number",
              "Title",
              "Status",
              "Service Mode",
              "Issue Date",
              "Due Date",
              "Currency",
              "Subtotal",
              "Tax",
              "Total Amount",
              "Paid Amount",
              "Balance Due",
            ],
            list.map((i) => [
              str(i.data.invoiceNumber, i.id),
              i.title,
              i.status,
              str(i.data.serviceMode, ctx.service.mode),
              str(i.data.issueDate),
              i.due,
              str(i.data.currency, "INR"),
              num(i.data.subtotal),
              num(i.data.taxAmount),
              num(i.data.amount),
              num(i.data.paidAmount),
              num(i.data.balanceDue),
            ]),
          ),
        } satisfies ReportExportPayload;
      }
      if (input.scope === "payments") {
        return {
          filename: `${slug}.csv`,
          mimeType: "text/csv;charset=utf-8",
          content: toCsv(
            [
              "Payment ID",
              "Invoice Number",
              "Status",
              "Date",
              "Currency",
              "Amount",
              "Method",
              "Reference",
              "Notes",
            ],
            list.map((p) => [
              p.id,
              str(p.data.invoiceNumber),
              p.status,
              str(p.data.receivedAt, p.due),
              str(p.data.currency, "INR"),
              num(p.data.amount),
              str(p.data.method),
              str(p.data.reference),
              str(p.data.notes),
            ]),
          ),
        } satisfies ReportExportPayload;
      }
      if (input.scope === "retainers") {
        return {
          filename: `${slug}.csv`,
          mimeType: "text/csv;charset=utf-8",
          content: toCsv(
            [
              "Retainer",
              "Status",
              "Service Mode",
              "Cadence",
              "Currency",
              "Amount",
              "Start Date",
              "Renewal Date",
              "Included Hours",
              "Auto Draft Invoice",
            ],
            list.map((r) => [
              r.title,
              r.status,
              str(r.data.serviceMode, ctx.service.mode),
              str(r.data.cadence),
              str(r.data.currency, "INR"),
              num(r.data.amount),
              str(r.data.startDate),
              str(r.data.renewalDate, r.due),
              num(r.data.includedHours),
              bool(r.data.autoDraftInvoice) ? "Yes" : "No",
            ]),
          ),
        } satisfies ReportExportPayload;
      }
      return {
        filename: `${slug}.csv`,
        mimeType: "text/csv;charset=utf-8",
        content: toCsv(
          [
            "Title",
            "Category",
            "Date",
            "Amount (INR)",
            "Hours",
            "Hourly Rate (INR)",
            "Staff / Vendor",
            "Billable",
            "Notes",
          ],
          list.map((e) => [
            e.title,
            str(e.data.category),
            str(e.data.date, e.due),
            num(e.data.amount),
            num(e.data.hours),
            num(e.data.hourlyRate),
            str(e.data.category) === "time"
              ? str(e.data.staffName)
              : str(e.data.vendor),
            bool(e.data.billable) ? "Yes" : "No",
            str(e.data.notes),
          ]),
        ),
      } satisfies ReportExportPayload;
    }

    default:
      throw new Problem(`Unknown revenue action: ${action}`, 400);
  }
}

// ============================================================================
// Scheduled Worker Tick (Zero Cost, Zero External Calls, Zero Auto-Charges)
// ============================================================================

export async function tick(ctx: Context): Promise<void> {
  const clientId = ctx.campaign.id;
  const now = new Date();
  const nowIso = now.toISOString();
  const today = todayIsoDate(now);

  // 1. Scheduled client-safe weekly/monthly reports
  const schedules = items(clientId, "report_schedule");
  for (const sched of schedules) {
    if (sched.status !== "active") continue;
    const nextRunAt = str(sched.data.nextRunAt);
    if (!nextRunAt || nextRunAt > nowIso) continue;

    const cadence =
      str(sched.data.cadence, "weekly") === "monthly" ? "monthly" : "weekly";
    const dayOfWeek = Math.round(num(sched.data.dayOfWeek, 1));
    const dayOfMonth = Math.round(num(sched.data.dayOfMonth, 1));
    const hourUtc = Math.round(num(sched.data.hourUtc, 9));
    const autoPublish =
      bool(sched.data.autoPublish, false) &&
      bool(sched.data.adminAuthorized, false);

    const report = createReportItem(
      { ...ctx, actor: "system" },
      { period: cadence, publish: autoPublish },
      now,
    );

    const updatedNext = computeNextScheduleRun(
      cadence,
      dayOfWeek,
      dayOfMonth,
      hourUtc,
      new Date(now.getTime() + 60_000),
    );
    put(
      clientId,
      {
        kind: "report_schedule",
        title: sched.title,
        status: sched.status,
        due: updatedNext.slice(0, 10),
        targetId: "",
        data: {
          ...sched.data,
          lastRunAt: nowIso,
          lastReportId: report.id,
          nextRunAt: updatedNext,
        },
      },
      sched.id,
    );
  }

  // 2. Mark past-due unpaid invoices as overdue
  const invoices = items(clientId, "invoice");
  for (const inv of invoices) {
    if (inv.status !== "issued" && inv.status !== "partially_paid") continue;
    if (!inv.due || inv.due >= today) continue;
    const balance = Math.max(
      0,
      Math.round(num(inv.data.amount, 0)) -
        Math.round(num(inv.data.paidAmount, 0)),
    );
    if (balance <= 0) continue;
    put(
      clientId,
      {
        kind: "invoice",
        title: inv.title,
        status: "overdue",
        due: inv.due,
        targetId: inv.targetId,
        data: {
          ...inv.data,
          balanceDue: balance,
          markedOverdueAt: nowIso,
        },
      },
      inv.id,
    );
    audit(clientId, "system", "revenue:invoice_overdue");
  }

  // 3. Flag retainers due for renewal & optionally create a DRAFT invoice (never auto-charge)
  const retainers = items(clientId, "retainer");
  const currentCycleKey = today.slice(0, 7);
  for (const ret of retainers) {
    if (ret.status !== "active") continue;
    const renewalDate = str(ret.data.renewalDate, ret.due);
    if (!renewalDate || renewalDate > today) continue;

    let nextData = { ...ret.data };
    if (
      bool(ret.data.autoDraftInvoice, false) &&
      bool(ret.data.adminAuthorized, false) &&
      str(ret.data.lastAutoDraftCycle) !== currentCycleKey
    ) {
      const alreadyDrafted = invoices.some(
        (inv) =>
          str(inv.data.retainerId) === ret.id &&
          str(inv.data.cycleKey) === currentCycleKey &&
          inv.status !== "void",
      );
      if (!alreadyDrafted) {
        buildRetainerInvoiceDraft({ ...ctx, actor: "system" }, ret, {
          cycleKey: currentCycleKey,
        });
        audit(clientId, "system", "revenue:retainer_draft_invoice");
      }
      nextData = { ...nextData, lastAutoDraftCycle: currentCycleKey };
    }

    put(
      clientId,
      {
        kind: "retainer",
        title: ret.title,
        status: "renewal_due",
        due: renewalDate,
        targetId: "",
        data: nextData,
      },
      ret.id,
    );
    audit(clientId, "system", "revenue:retainer_renewal_due");
  }
}
