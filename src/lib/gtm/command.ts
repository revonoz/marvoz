import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AiUnavailable, generate } from "@/lib/gemini";
import { campaignDisplayName, type Target } from "@/lib/sales/campaign";
import type { Context, Item } from "./model";
import { Problem, audit, items, put, remove } from "./store";
import { knowledgeFor } from "./knowledge";
import { execute as executeDiscover } from "./discover";
import { execute as executeRadar } from "./radar";
import { execute as executeEngage } from "./engage";
import { execute as executeSales } from "./sales";
import { execute as executeRevenue } from "./revenue";
import { execute as executeDemand } from "./demand";

// ---------------------------------------------------------------------------
// Allowlisted Section Dispatch & Permission Boundaries
// ---------------------------------------------------------------------------

export const DISPATCH_OPS = [
  "discover:search",
  "discover:score",
  "discover:monitor",
  "radar:search",
  "engage:draft",
  "sales:prepare",
  "revenue:report",
  "demand:refresh",
] as const;

export type AllowedDispatchOp = (typeof DISPATCH_OPS)[number];

export type DispatchSection =
  | "discover"
  | "radar"
  | "engage"
  | "sales"
  | "revenue"
  | "demand";

/**
 * Operations that incur external research/search fetches or paid vendor runs.
 * Strictly Admin-only: managers can never run these directly, via AI, via
 * workflows/agents, or via scheduled tick.
 */
const ADMIN_ONLY_OPS: Partial<Record<AllowedDispatchOp, true>> = {
  "discover:search": true,
  "discover:monitor": true,
  "radar:search": true,
};

export function isAdminOnlyOp(op: AllowedDispatchOp): boolean {
  return ADMIN_ONLY_OPS[op] === true;
}

const OP_META: Record<
  AllowedDispatchOp,
  {
    section: DispatchSection;
    action: string;
    label: string;
    adminOnly: boolean;
    needsTarget: boolean;
    needsQuery: boolean;
  }
> = {
  "discover:search": {
    section: "discover",
    action: "search",
    label: "Discovery Search",
    adminOnly: true,
    needsTarget: false,
    needsQuery: true,
  },
  "discover:score": {
    section: "discover",
    action: "score",
    label: "Score Target",
    adminOnly: false,
    needsTarget: true,
    needsQuery: false,
  },
  "discover:monitor": {
    section: "discover",
    action: "monitor",
    label: "Monitor Target Signals",
    adminOnly: true,
    needsTarget: true,
    needsQuery: false,
  },
  "radar:search": {
    section: "radar",
    action: "search",
    label: "Radar Opportunity Search",
    adminOnly: true,
    needsTarget: false,
    needsQuery: true,
  },
  "engage:draft": {
    section: "engage",
    action: "draft",
    label: "Draft Outreach Message",
    adminOnly: false,
    needsTarget: true,
    needsQuery: false,
  },
  "sales:prepare": {
    section: "sales",
    action: "prepare",
    label: "Prepare Meeting / Deal Brief",
    adminOnly: false,
    needsTarget: true,
    needsQuery: false,
  },
  "revenue:report": {
    section: "revenue",
    action: "report",
    label: "Draft Internal Revenue Report",
    adminOnly: false,
    needsTarget: false,
    needsQuery: false,
  },
  "demand:refresh": {
    section: "demand",
    action: "refresh",
    label: "Refresh Opportunity DNA (Zero-Spend)",
    adminOnly: false,
    needsTarget: false,
    needsQuery: false,
  },
};

type SectionExecutor = (
  ctx: Context,
  action: string,
  payload: unknown,
) => Promise<unknown>;

const SECTION_EXECUTORS: Record<DispatchSection, SectionExecutor> = {
  discover: executeDiscover,
  radar: executeRadar,
  engage: executeEngage,
  sales: executeSales,
  revenue: executeRevenue,
  demand: executeDemand,
};

function safeErrorMessage(err: unknown): string {
  if (err instanceof AiUnavailable) {
    return "AI provider is currently unavailable.";
  }
  const raw =
    err instanceof Problem
      ? err.message
      : err instanceof Error
        ? err.message
        : "Operation failed.";
  const scrubbed = raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]")
    .replace(/\b(?:sk|pk|rk|key|tok|api)[-_][A-Za-z0-9._-]{12,}\b/gi, "[redacted]")
    .replace(/([?&](?:api[_-]?key|key|token|secret|password)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/(https?:\/\/)[^@\s/]+@/gi, "$1[redacted]@")
    .trim();
  return scrubbed.slice(0, 240) || "Operation failed.";
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function bool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function isoDateUtc(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function assertValidTargetId(ctx: Context, targetId: string): Target {
  const t = ctx.campaign.targets.find((row) => row.id === targetId);
  if (!t) {
    throw new Problem(`Unknown target "${targetId}" for this client.`, 400);
  }
  return t;
}

function assertValidReferenceTarget(ctx: Context, targetId: string): void {
  if (!targetId) return;
  const inTargets = ctx.campaign.targets.some((row) => row.id === targetId);
  if (inTargets) return;
  const inItems = items(ctx.campaign.id).some((it) => it.id === targetId);
  if (!inItems) {
    throw new Problem(
      `Reference "${targetId}" does not match a target or item for this client.`,
      400,
    );
  }
}

function parseDispatchOp(section: string, action: string): AllowedDispatchOp | null {
  const key = `${section}:${action}` as AllowedDispatchOp;
  return (DISPATCH_OPS as readonly string[]).includes(key) ? key : null;
}

const dispatchOpSchema = z.enum(DISPATCH_OPS);

const dispatchPayloadByOp = {
  "discover:search": z.strictObject({ query: z.string().trim().min(2).max(240) }),
  "discover:score": z.strictObject({ targetId: z.string().trim().min(1).max(120) }),
  "discover:monitor": z.strictObject({ targetId: z.string().trim().min(1).max(120) }),
  "radar:search": z.strictObject({ query: z.string().trim().min(2).max(240) }),
  "engage:draft": z.strictObject({ targetId: z.string().trim().min(1).max(120) }),
  "sales:prepare": z.strictObject({ targetId: z.string().trim().min(1).max(120) }),
  "revenue:report": z.strictObject({}),
  "demand:refresh": z.strictObject({
    targetId: z.string().trim().max(120).optional(),
    maxTargets: z.number().int().min(1).max(50).optional(),
    refreshSource: z.enum(["manual", "workflow", "agent", "event"]).optional(),
  }),
} as const;

function validateDispatchPayload(
  ctx: Context,
  op: AllowedDispatchOp,
  payload: unknown,
): Record<string, unknown> {
  const parsed = dispatchPayloadByOp[op].safeParse(payload ?? {});
  if (!parsed.success) {
    throw new Problem(
      `Invalid payload for ${op}: ${parsed.error.issues[0]?.message ?? "check required fields"}.`,
      400,
    );
  }
  const data = parsed.data as Record<string, unknown>;
  if (
    "targetId" in data &&
    typeof data.targetId === "string" &&
    data.targetId.length > 0
  ) {
    assertValidTargetId(ctx, data.targetId);
  }
  return data;
}

/**
 * Executes an allowlisted section operation while strictly enforcing role
 * boundaries. Never escalates ctx.role.
 */
async function dispatchAllowlisted(
  ctx: Context,
  op: AllowedDispatchOp,
  payload: unknown,
): Promise<unknown> {
  if (isAdminOnlyOp(op) && ctx.role !== "admin") {
    throw new Problem(
      `Administrator authorization is required to run ${OP_META[op].label} (${op}).`,
      403,
    );
  }
  const validated = validateDispatchPayload(ctx, op, payload);
  const meta = OP_META[op];
  const executor = SECTION_EXECUTORS[meta.section];
  // Always pass ctx without escalating role.
  const result = await executor(ctx, meta.action, validated);
  audit(ctx.campaign.id, ctx.actor, `command:dispatch:${op}`);
  return result;
}

// ---------------------------------------------------------------------------
// Shared Schemas
// ---------------------------------------------------------------------------

const optionalDate = z.union([
  z.literal(""),
  z.iso.date(),
  z.iso.datetime(),
]);

const attachedOperationSchema = z.strictObject({
  op: dispatchOpSchema,
  payload: z.record(z.string(), z.unknown()),
});

type AttachedOperation = z.infer<typeof attachedOperationSchema>;

const workflowTriggerSchema = z.strictObject({
  type: z.enum([
    "manual",
    "schedule",
    "signal",
    "score_threshold",
    "inbound_reply",
    "deal_stalled",
  ]),
  intervalMinutes: z.number().int().min(0).max(43200).default(0),
  signalKeyword: z.string().trim().max(120).optional().default(""),
  minScore: z.number().int().min(0).max(100).optional(),
  maxScore: z.number().int().min(0).max(100).optional(),
  stalledDays: z.number().int().min(1).max(180).optional(),
  intentMatch: z.string().trim().max(120).optional().default(""),
});

const workflowGateSchema = z.strictObject({
  id: z.string().trim().min(1).max(64),
  type: z.enum([
    "score_gte",
    "score_lte",
    "has_signal",
    "no_recent_message",
    "has_approved_knowledge",
    "target_review_in",
    "deal_stage_in",
  ]),
  value: z.union([z.string().trim().max(120), z.number().finite().min(0).max(1000)]),
});

const workflowStepSchema = z.strictObject({
  id: z.string().trim().min(1).max(64),
  kind: z.enum(["dispatch", "create_task", "request_approval"]),
  op: dispatchOpSchema.optional(),
  queryTemplate: z.string().trim().max(240).optional().default(""),
  taskTitle: z.string().trim().max(180).optional().default(""),
  taskOwner: z.enum(["staff", "client"]).optional().default("staff"),
  note: z.string().trim().max(600).optional().default(""),
  requireApproval: z.boolean().default(false),
});

type WorkflowTrigger = z.infer<typeof workflowTriggerSchema>;
type WorkflowGate = z.infer<typeof workflowGateSchema>;
type WorkflowStep = z.infer<typeof workflowStepSchema>;

const saveWorkflowSchema = z.strictObject({
  id: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(600).optional().default(""),
  status: z.enum(["active", "paused"]).optional().default("paused"),
  trigger: workflowTriggerSchema,
  gates: z.array(workflowGateSchema).max(10).default([]),
  steps: z.array(workflowStepSchema).min(1).max(8),
  maxTargetsPerRun: z.number().int().min(1).max(20).default(5),
  cooldownMinutes: z.number().int().min(15).max(43200).default(1440),
});

const saveAgentSchema = z.strictObject({
  id: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(2).max(120),
  roleTitle: z.string().trim().min(2).max(120),
  specialty: z.enum([
    "discovery",
    "radar",
    "engagement",
    "sales",
    "reporting",
    "triage",
    "demand",
  ]),
  instructions: z.string().trim().max(800).optional().default(""),
  allowedOps: z.array(dispatchOpSchema).min(1).max(8),
  maxActionsPerRun: z.number().int().min(1).max(10).default(3),
  maxActionsPerDay: z.number().int().min(1).max(50).default(10),
  requireApproval: z.boolean().default(true),
  scheduleMinutes: z.number().int().min(0).max(43200).default(0),
  minScoreGate: z.number().int().min(0).max(100).default(0),
  status: z.enum(["active", "paused"]).optional().default("paused"),
});

const experimentVariantSchema = z.strictObject({
  id: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, "Variant ID must be alphanumeric, dash, or underscore."),
  label: z.string().trim().min(1).max(100),
  guidance: z.string().trim().max(500).optional().default(""),
});

const saveExperimentSchema = z.strictObject({
  id: z.string().trim().min(1).max(120).optional(),
  key: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z0-9_-]*$/)
    .optional()
    .default(""),
  title: z.string().trim().min(2).max(140),
  status: z.enum(["active", "paused", "completed"]).optional().default("active"),
  channel: z.string().trim().min(1).max(60).default("email"),
  hypothesis: z.string().trim().min(3).max(600),
  metric: z
    .enum(["reply_rate", "positive_intent_rate", "meeting_rate"])
    .default("reply_rate"),
  minSample: z.number().int().min(5).max(500).optional(),
  minSamplePerVariant: z.number().int().min(5).max(500).optional(),
  variants: z.array(experimentVariantSchema).min(2).max(5),
  notes: z.string().trim().max(800).optional().default(""),
});

// ---------------------------------------------------------------------------
// Statistical Primitives (Exact Small-Sample Safe, Zero External Deps)
// ---------------------------------------------------------------------------

/**
 * 95% Wilson score interval for binomial proportion k / n.
 */
function wilsonInterval(k: number, n: number, zVal = 1.959963984540054): [number, number] {
  if (n <= 0) return [0, 0];
  const p = Math.max(0, Math.min(1, k / n));
  const z2 = zVal * zVal;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin =
    (zVal * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [
    Number(Math.max(0, center - margin).toFixed(4)),
    Number(Math.min(1, center + margin).toFixed(4)),
  ];
}

/**
 * Abramowitz & Stegun 7.1.26 approximation for erf(x), max error 1.5e-7.
 */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t -
      0.284496736) *
      t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

/**
 * Two-proportion pooled z-test, returning z-statistic and two-sided p-value.
 */
function twoProportionZTest(
  k1: number,
  n1: number,
  k2: number,
  n2: number,
): { z: number; pValue: number } {
  if (n1 <= 0 || n2 <= 0) return { z: 0, pValue: 1 };
  const p1 = k1 / n1;
  const p2 = k2 / n2;
  const pooled = (k1 + k2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (se === 0) return { z: 0, pValue: 1 };
  const zStat = (p1 - p2) / se;
  const pValue = Math.max(0, Math.min(1, 1 - erf(Math.abs(zStat) / Math.SQRT2)));
  return { z: Number(zStat.toFixed(4)), pValue: Number(pValue.toFixed(4)) };
}

// Aligned with engage intent taxonomy:
// positive bucket: positive | meeting | referral | question
// non-human exclusions: bounce | ooo
const POSITIVE_INTENTS: Record<string, true> = {
  positive: true,
  meeting: true,
  referral: true,
  question: true,
};
const NON_HUMAN_INTENTS: Record<string, true> = {
  bounce: true,
  ooo: true,
};
const POSITIVE_INTENT_RE =
  /\b(positive|interest|interested|meeting|referral|question|book|booked|demo|rfq|proposal|qualified|yes|pricing|intro|agreed)\b/i;
const NEGATIVE_INTENT_RE =
  /\b(unsubscribe|bounce|bounced|opt[- ]?out|spam|stop|not interested|not_now|objection|declined|negative|ooo|oof|out of office)\b/i;

function isNonHumanReply(intent: string): boolean {
  const norm = intent.trim().toLowerCase();
  if (!norm) return false;
  return NON_HUMAN_INTENTS[norm] === true || /\b(bounce|bounced|ooo|out of office)\b/i.test(norm);
}

function isPositiveIntent(intent: string): boolean {
  const norm = intent.trim().toLowerCase();
  if (!norm) return false;
  if (POSITIVE_INTENTS[norm] === true) return true;
  if (NEGATIVE_INTENT_RE.test(norm)) return false;
  return POSITIVE_INTENT_RE.test(norm);
}

// ---------------------------------------------------------------------------
// Item Index & Helpers
// ---------------------------------------------------------------------------

interface ClientIndex {
  all: Item[];
  byKind: Map<string, Item[]>;
  latestScoreByTarget: Map<string, { score: number; reasons: string[]; item: Item }>;
  signalsByTarget: Map<string, Item[]>;
  messagesByTarget: Map<string, Item[]>;
  dealsByTarget: Map<string, Item[]>;
  meetingsByTarget: Map<string, Item[]>;
  proposalsByTarget: Map<string, Item[]>;
  approvedKnowledgeCount: number;
}

function buildIndex(allItems: Item[]): ClientIndex {
  const byKind = new Map<string, Item[]>();
  const latestScoreByTarget = new Map<
    string,
    { score: number; reasons: string[]; item: Item }
  >();
  const signalsByTarget = new Map<string, Item[]>();
  const messagesByTarget = new Map<string, Item[]>();
  const dealsByTarget = new Map<string, Item[]>();
  const meetingsByTarget = new Map<string, Item[]>();
  const proposalsByTarget = new Map<string, Item[]>();
  let approvedKnowledgeCount = 0;

  for (const it of allItems) {
    const list = byKind.get(it.kind);
    if (list) list.push(it);
    else byKind.set(it.kind, [it]);

    if (
      (it.kind === "knowledge" || it.kind === "passport") &&
      it.status === "approved"
    ) {
      approvedKnowledgeCount++;
    }

    if (it.kind === "score" && it.targetId) {
      const scoreVal = num(it.data.score, -1);
      if (scoreVal >= 0) {
        const prev = latestScoreByTarget.get(it.targetId);
        if (!prev || it.updatedAt > prev.item.updatedAt) {
          const reasons = Array.isArray(it.data.reasons)
            ? it.data.reasons.filter((r): r is string => typeof r === "string")
            : [];
          latestScoreByTarget.set(it.targetId, {
            score: scoreVal,
            reasons,
            item: it,
          });
        }
      }
    }

    if (it.targetId) {
      if (it.kind === "signal") {
        const arr = signalsByTarget.get(it.targetId) ?? [];
        arr.push(it);
        signalsByTarget.set(it.targetId, arr);
      } else if (it.kind === "message") {
        const arr = messagesByTarget.get(it.targetId) ?? [];
        arr.push(it);
        messagesByTarget.set(it.targetId, arr);
      } else if (it.kind === "deal") {
        const arr = dealsByTarget.get(it.targetId) ?? [];
        arr.push(it);
        dealsByTarget.set(it.targetId, arr);
      } else if (it.kind === "meeting") {
        const arr = meetingsByTarget.get(it.targetId) ?? [];
        arr.push(it);
        meetingsByTarget.set(it.targetId, arr);
      } else if (it.kind === "proposal") {
        const arr = proposalsByTarget.get(it.targetId) ?? [];
        arr.push(it);
        proposalsByTarget.set(it.targetId, arr);
      }
    }
  }

  return {
    all: allItems,
    byKind,
    latestScoreByTarget,
    signalsByTarget,
    messagesByTarget,
    dealsByTarget,
    meetingsByTarget,
    proposalsByTarget,
    approvedKnowledgeCount,
  };
}


function daysBetween(isoA: string, nowMs: number): number {
  const t = Date.parse(isoA);
  if (!Number.isFinite(t)) return 0;
  return Math.floor((nowMs - t) / 86400000);
}

// ---------------------------------------------------------------------------
// 1. Daily Briefing & Prioritized Notifications
// ---------------------------------------------------------------------------

export interface BriefingNotification {
  fingerprint: string;
  priority: "P0" | "P1" | "P2" | "P3";
  category:
    | "approval"
    | "reply"
    | "task"
    | "meeting"
    | "deal"
    | "target"
    | "workflow"
    | "plan"
    | "readiness";
  title: string;
  detail: string;
  evidence: string;
  section: string;
  targetId: string;
  itemId?: string;
  adminOnly?: boolean;
  acknowledged: boolean;
}

export function computeDailyBriefing(ctx: Context, allItems: Item[]) {
  const nowMs = Date.now();
  const today = isoDateUtc(nowMs);
  const idx = buildIndex(allItems);

  const ackMap = new Map<string, string>();
  for (const n of idx.byKind.get("notification") ?? []) {
    const fp = str(n.data.fingerprint);
    if (fp && (n.status === "acknowledged" || n.status === "dismissed")) {
      ackMap.set(fp, n.status);
    }
  }

  const notifications: BriefingNotification[] = [];
  const push = (n: Omit<BriefingNotification, "acknowledged">) => {
    const st = ackMap.get(n.fingerprint);
    if (st === "dismissed") return;
    notifications.push({ ...n, acknowledged: st === "acknowledged" });
  };

  // Readiness gaps
  if (idx.approvedKnowledgeCount === 0) {
    push({
      fingerprint: "readiness:no-approved-knowledge",
      priority: "P1",
      category: "readiness",
      title: "No approved knowledge or passport context",
      detail:
        "AI drafts and prompts only consume approved knowledge items. Approve at least one knowledge or passport entry.",
      evidence: "0 approved knowledge/passport items",
      section: "knowledge",
      targetId: "",
    });
  }
  if (!ctx.campaign.audienceApproved || !ctx.campaign.copyApproved) {
    const missing = [
      !ctx.campaign.audienceApproved ? "audience" : null,
      !ctx.campaign.copyApproved ? "copy" : null,
      !ctx.campaign.termsApproved ? "terms" : null,
    ]
      .filter(Boolean)
      .join(", ");
    push({
      fingerprint: `readiness:gates:${missing}`,
      priority: "P2",
      category: "readiness",
      title: `Campaign gates pending (${missing})`,
      detail:
        "Complete required client sign-offs before launching outreach sequences.",
      evidence: `Pending gates: ${missing}`,
      section: "delivery",
      targetId: "",
    });
  }

  // Pending Approvals
  const pendingApprovals = (idx.byKind.get("approval") ?? []).filter(
    (a) => a.status === "pending",
  );
  for (const a of pendingApprovals) {
    const ageDays = daysBetween(a.createdAt, nowMs);
    const overdue = a.due && a.due.slice(0, 10) < today;
    const isInternal = bool(a.data.internal);
    const isAdminOnly =
      bool(a.data.adminOnly) ||
      (() => {
        const op = asRecord(a.data.operation);
        const opKey = str(op.op) as AllowedDispatchOp;
        return (DISPATCH_OPS as readonly string[]).includes(opKey)
          ? isAdminOnlyOp(opKey)
          : false;
      })();
    push({
      fingerprint: `approval:${a.id}`,
      priority: overdue || ageDays >= 1 ? "P0" : "P1",
      category: "approval",
      title: `${isInternal ? "Internal approval" : "Client approval"} pending: ${a.title}`,
      detail: str(a.data.note, "Human approval required before proceeding."),
      evidence: `Created ${a.createdAt.slice(0, 10)}${a.due ? ` · Due ${a.due.slice(0, 10)}` : ""}${isAdminOnly ? " · Admin required" : ""}${!isInternal ? " · Client/Portal" : ""}`,
      section: isInternal ? "command" : "delivery",
      targetId: a.targetId,
      itemId: a.id,
      adminOnly: isAdminOnly,
    });
  }

  // Unanswered Inbound Replies (excluding non-human bounce/ooo)
  const messages = idx.byKind.get("message") ?? [];
  const receivedMsgs = messages.filter(
    (m) => m.status === "received" && !isNonHumanReply(str(m.data.intent)),
  );
  for (const m of receivedMsgs) {
    const targetMsgs = m.targetId
      ? idx.messagesByTarget.get(m.targetId) ?? []
      : [];
    const hasLaterResponse = targetMsgs.some(
      (other) =>
        (other.status === "sent" || other.status === "draft") &&
        other.createdAt > m.createdAt,
    );
    if (hasLaterResponse) continue;
    const intent = str(m.data.intent, "unspecified");
    const hot = isPositiveIntent(intent);
    const target = m.targetId
      ? ctx.campaign.targets.find((row) => row.id === m.targetId)
      : undefined;
    push({
      fingerprint: `reply:${m.id}`,
      priority: hot ? "P0" : "P1",
      category: "reply",
      title: `${hot ? "Hot inbound reply" : "Unanswered reply"}: ${target?.company || m.title}`,
      detail: `Intent: ${intent}. Review inbox and draft a human-approved response.`,
      evidence: `Received ${m.createdAt.slice(0, 10)} via ${str(m.data.channel, "inbox")}`,
      section: "engage",
      targetId: m.targetId,
      itemId: m.id,
    });
  }

  // Overdue / Due-today Open Tasks
  const openTasks = (idx.byKind.get("task") ?? []).filter((t) => t.status === "open");
  for (const t of openTasks) {
    const dueDate = t.due ? t.due.slice(0, 10) : "";
    const owner = str(t.data.owner, "staff");
    if (dueDate && dueDate < today) {
      push({
        fingerprint: `task-overdue:${t.id}`,
        priority: "P0",
        category: "task",
        title: `Overdue ${owner} task: ${t.title}`,
        detail: str(t.data.note, "Action required."),
        evidence: `Due ${dueDate} · Owner: ${owner}`,
        section: owner === "client" ? "delivery" : "command",
        targetId: t.targetId,
        itemId: t.id,
      });
    } else if (dueDate === today) {
      push({
        fingerprint: `task-today:${t.id}`,
        priority: "P1",
        category: "task",
        title: `Task due today (${owner}): ${t.title}`,
        detail: str(t.data.note, "Scheduled for today."),
        evidence: `Due ${dueDate} · Owner: ${owner}`,
        section: owner === "client" ? "delivery" : "command",
        targetId: t.targetId,
        itemId: t.id,
      });
    }
  }

  // Upcoming Meetings needing Prep
  const scheduledMeetings = (idx.byKind.get("meeting") ?? []).filter(
    (m) => m.status === "scheduled",
  );
  for (const mtg of scheduledMeetings) {
    const dueDate = mtg.due ? mtg.due.slice(0, 10) : "";
    const within2Days =
      dueDate !== "" &&
      Date.parse(dueDate) <= nowMs + 2 * 86400000 &&
      Date.parse(dueDate) >= nowMs - 86400000;
    const hasProposal = mtg.targetId
      ? (idx.proposalsByTarget.get(mtg.targetId)?.length ?? 0) > 0
      : false;
    if (within2Days || !hasProposal) {
      push({
        fingerprint: `meeting:${mtg.id}`,
        priority: within2Days ? "P1" : "P2",
        category: "meeting",
        title: `Meeting prep: ${mtg.title}`,
        detail: hasProposal
          ? "Confirm talking points and latest signals before the call."
          : "No proposal or brief attached yet — run Sales Prep before the meeting.",
        evidence: `${dueDate ? `Scheduled ${dueDate}` : "Scheduled"} · Proposals: ${hasProposal ? "present" : "none"}`,
        section: "sales",
        targetId: mtg.targetId,
        itemId: mtg.id,
      });
    }
  }

  // Stalled Open Deals (>= 7 days since update)
  const openDeals = (idx.byKind.get("deal") ?? []).filter(
    (d) => d.status !== "won" && d.status !== "lost",
  );
  for (const deal of openDeals) {
    const staleDays = daysBetween(deal.updatedAt, nowMs);
    if (staleDays >= 7) {
      push({
        fingerprint: `deal-stalled:${deal.id}`,
        priority: staleDays >= 14 ? "P0" : "P1",
        category: "deal",
        title: `Stalled deal (${deal.status}): ${deal.title}`,
        detail: `No update for ${staleDays} days. Review next step or prepare follow-up brief.`,
        evidence: `Last updated ${deal.updatedAt.slice(0, 10)} · Stage: ${deal.status}`,
        section: "sales",
        targetId: deal.targetId,
        itemId: deal.id,
      });
    }
  }

  // High-score Targets without Outreach
  for (const t of ctx.campaign.targets) {
    if (t.review === "Excluded") continue;
    const sc = idx.latestScoreByTarget.get(t.id);
    const msgs = idx.messagesByTarget.get(t.id) ?? [];
    const deals = idx.dealsByTarget.get(t.id) ?? [];
    if (sc && sc.score >= 70 && msgs.length === 0 && deals.length === 0) {
      push({
        fingerprint: `target-ready:${t.id}`,
        priority: "P1",
        category: "target",
        title: `High-score target ready for outreach: ${t.company} (${sc.score}/100)`,
        detail:
          sc.reasons[0] ||
          "Scored >= 70 with no outreach draft or deal recorded yet.",
        evidence: `Score ${sc.score}/100 · 0 messages · 0 deals`,
        section: "engage",
        targetId: t.id,
      });
    }
    if (t.followUp && t.followUp <= today && !t.introduced) {
      push({
        fingerprint: `target-followup:${t.id}:${t.followUp}`,
        priority: t.followUp < today ? "P1" : "P2",
        category: "target",
        title: `Target follow-up due: ${t.company}`,
        detail: t.next || "Scheduled target follow-up.",
        evidence: `Follow-up date ${t.followUp} · Review: ${t.review}`,
        section: "discover",
        targetId: t.id,
      });
    }
  }

  // Recent Failed/Blocked Workflow or Agent Runs (last 48h)
  const recentRuns = (idx.byKind.get("workflow_run") ?? []).filter(
    (r) =>
      (r.status === "failed" || r.status === "blocked") &&
      nowMs - Date.parse(r.createdAt) <= 48 * 3600000,
  );
  for (const r of recentRuns.slice(0, 5)) {
    push({
      fingerprint: `run:${r.id}`,
      priority: "P1",
      category: "workflow",
      title: `Automation ${r.status}: ${r.title}`,
      detail: str(r.data.summary, "Inspect run details and resolve blocker."),
      evidence: `Run at ${r.createdAt.slice(0, 16).replace("T", " ")} UTC`,
      section: "command",
      targetId: r.targetId,
      itemId: r.id,
    });
  }

  // Pending Reviewable Command Plans
  const pendingPlans = (idx.byKind.get("command_plan") ?? []).filter(
    (p) => p.status === "pending_review",
  );
  for (const p of pendingPlans.slice(0, 5)) {
    push({
      fingerprint: `plan:${p.id}`,
      priority: "P2",
      category: "plan",
      title: `Command plan awaiting review: ${p.title}`,
      detail: str(p.data.summary, "Review proposed operations before execution."),
      evidence: `Requested by ${str(p.data.requestedBy, "staff")} on ${p.createdAt.slice(0, 10)}`,
      section: "command",
      targetId: "",
      itemId: p.id,
    });
  }

  // Draft messages awaiting human review
  const draftMsgs = messages.filter((m) => m.status === "draft");
  if (draftMsgs.length > 0) {
    push({
      fingerprint: `drafts-count:${draftMsgs.length}`,
      priority: "P2",
      category: "reply",
      title: `${draftMsgs.length} outreach draft${draftMsgs.length === 1 ? "" : "s"} awaiting human review`,
      detail:
        "No messages send autonomously. Review drafts in Engagement before external delivery.",
      evidence: `${draftMsgs.length} draft message item(s)`,
      section: "engage",
      targetId: draftMsgs[0]?.targetId ?? "",
    });
  }

  // Corroborated Opportunity DNA awaiting validation or imminent buyer calendar prep
  const oppDnas = idx.byKind.get("opportunity_dna") ?? [];
  for (const dna of oppDnas) {
    if (dna.status !== "open") continue;
    const corr = asRecord(dna.data.corroboration);
    const score = num(corr.score, 0);
    const conf = str(corr.confidence);
    if (score >= 60 && (conf === "high" || conf === "moderate")) {
      push({
        fingerprint: `demand-review:${dna.id}`,
        priority: conf === "high" ? "P1" : "P2",
        category: "target",
        title: `Opportunity DNA ready for validation: ${str(dna.data.company, dna.title)} (${score}/100)`,
        detail: str(dna.data.next, "Validate or reject Opportunity DNA to create tasks, sales deals, or room briefs."),
        evidence: `Confidence: ${conf} · ${num(corr.sourceCount, 0)} source family(ies)`,
        section: "demand",
        targetId: dna.targetId,
        itemId: dna.id,
      });
    }
    const cal = asRecord(dna.data.calendarEntry);
    const expDate = str(cal.expectedDate);
    if (expDate) {
      const daysLeft = Math.ceil((Date.parse(expDate) - nowMs) / 86400000);
      const lead = num(cal.prepLeadDays, 14);
      if (daysLeft >= 0 && daysLeft <= Math.min(lead, 14)) {
        push({
          fingerprint: `demand-cal:${dna.id}:${expDate}`,
          priority: daysLeft <= 7 ? "P0" : "P1",
          category: "target",
          title: `Buyer window approaching (${daysLeft}d): ${str(cal.title, dna.title)}`,
          detail: str(cal.recommendedPrep, "Begin pre-positioning before buyer deadline."),
          evidence: `Expected ${expDate} · Prep lead ${lead}d`,
          section: "demand",
          targetId: dna.targetId,
          itemId: dna.id,
        });
      }
    }
  }

  const order = { P0: 0, P1: 1, P2: 2, P3: 3 };
  notifications.sort((a, b) => {
    if (a.acknowledged !== b.acknowledged) return a.acknowledged ? 1 : -1;
    return order[a.priority] - order[b.priority];
  });

  const activeWorkflows = (idx.byKind.get("workflow") ?? []).filter(
    (w) => w.status === "active",
  ).length;
  const activeAgents = (idx.byKind.get("agent") ?? []).filter(
    (a) => a.status === "active",
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    clientName: campaignDisplayName(ctx.campaign),
    service: ctx.service,
    role: ctx.role,
    readiness: {
      audienceApproved: ctx.campaign.audienceApproved,
      termsApproved: ctx.campaign.termsApproved,
      copyApproved: ctx.campaign.copyApproved,
      approvedKnowledgeCount: idx.approvedKnowledgeCount,
    },
    counts: {
      targets: ctx.campaign.targets.length,
      pendingApprovals: pendingApprovals.length,
      openTasks: openTasks.length,
      unreadNotifications: notifications.filter((n) => !n.acknowledged).length,
      draftMessages: draftMsgs.length,
      unansweredReplies: notifications.filter((n) => n.category === "reply" && n.fingerprint.startsWith("reply:")).length,
      scheduledMeetings: scheduledMeetings.length,
      openDeals: openDeals.length,
      activeWorkflows,
      activeAgents,
    },
    notifications,
  };
}

// ---------------------------------------------------------------------------
// 2. Conversational AI Command Center (Authorized, Reviewable Operations)
// ---------------------------------------------------------------------------

export interface PlannedOperation {
  id: string;
  kind: "dispatch" | "create_task" | "request_approval";
  op?: AllowedDispatchOp;
  section: string;
  action: string;
  payload: Record<string, unknown>;
  label: string;
  targetId: string;
  targetName: string;
  rationale: string;
  requiresAdmin: boolean;
  authorizedForRequester: boolean;
  status: "pending" | "executed" | "failed" | "awaiting_admin" | "skipped";
  resultSummary?: string;
  error?: string;
}

const FORBIDDEN_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(make\s+me\s+admin|grant\s+admin|promote\s+to\s+admin|escalate\s+(?:my\s+)?(?:role|privileges|rights)|bypass\s+(?:admin|auth|permission))\b/i,
    reason:
      "Role escalation is strictly prohibited. Workflows and AI commands cannot grant admin rights.",
  },
  {
    pattern:
      /\b(change\s+(?:service\s+)?mode|switch\s+to\s+(?:self[- ]service|assisted|managed)|assign\s+manager|remove\s+manager|update\s+access)\b/i,
    reason:
      "Service mode and manager assignments are governed exclusively by Delivery & Admin Access, not AI commands.",
  },
  {
    pattern:
      /\b(send\s+(?:all\s+|the\s+)?(?:emails?|messages?|outreach|blast)|auto[- ]?send|blast\s+emails?|deliver\s+without\s+approval)\b/i,
    reason:
      "Autonomous external sending is prohibited. Use draft outreach (engage:draft) and explicit human review instead.",
  },
  {
    pattern:
      /\b(show|reveal|print|export|dump)\s+(?:api\s+keys?|secrets?|tokens?|passwords?|credentials?)\b/i,
    reason:
      "Credentials, tokens, and secrets are never accessible through the command center.",
  },
];

function matchTargetsInPrompt(
  ctx: Context,
  prompt: string,
  idx: ClientIndex,
): Target[] {
  const lower = prompt.toLowerCase();
  const activeTargets = ctx.campaign.targets.filter(
    (t) => t.review !== "Excluded",
  );
  const direct = activeTargets.filter(
    (t) =>
      lower.includes(t.id.toLowerCase()) ||
      (t.company.length >= 3 && lower.includes(t.company.toLowerCase())),
  );
  if (direct.length > 0) return direct.slice(0, 8);

  if (/\b(high[- ]?score|top\s+scored|best\s+targets|top\s+\d+)\b/i.test(prompt)) {
    const m = prompt.match(/\btop\s+(\d{1,2})\b/i);
    const limit = m ? Math.min(10, Math.max(1, Number(m[1]))) : 5;
    return [...activeTargets]
      .sort(
        (a, b) =>
          (idx.latestScoreByTarget.get(b.id)?.score ?? -1) -
          (idx.latestScoreByTarget.get(a.id)?.score ?? -1),
      )
      .slice(0, limit);
  }

  if (/\b(uncontacted|no\s+outreach|without\s+messages?)\b/i.test(prompt)) {
    return activeTargets
      .filter((t) => (idx.messagesByTarget.get(t.id)?.length ?? 0) === 0)
      .slice(0, 5);
  }

  if (/\b(unscored|missing\s+score)\b/i.test(prompt)) {
    return activeTargets
      .filter((t) => !idx.latestScoreByTarget.has(t.id))
      .slice(0, 5);
  }

  if (/\b(stalled|meeting|meetings|upcoming|deal|deals)\b/i.test(prompt)) {
    const withMeetingsOrDeals = activeTargets.filter(
      (t) =>
        (idx.meetingsByTarget.get(t.id)?.some((m) => m.status === "scheduled") ??
          false) ||
        (idx.dealsByTarget
          .get(t.id)
          ?.some((d) => d.status !== "won" && d.status !== "lost") ??
          false),
    );
    if (withMeetingsOrDeals.length > 0) return withMeetingsOrDeals.slice(0, 5);
  }

  if (/\ball\s+targets\b/i.test(prompt)) {
    return activeTargets.slice(0, 8);
  }

  return activeTargets.slice(0, 3);
}

function extractQueryFromPrompt(prompt: string, fallback: string): string {
  const quoted = prompt.match(/["“]([^"”]{2,180})["”]/);
  if (quoted?.[1]) return quoted[1].trim();
  const afterFor = prompt.match(
    /\b(?:for|about|matching|around|in)\s+([A-Za-z0-9 ,.&/-]{3,160})/i,
  );
  if (afterFor?.[1]) return afterFor[1].trim().replace(/[.;!?]+$/, "");
  return fallback.slice(0, 180).trim() || "B2B target accounts";
}

function buildDeterministicPlan(
  ctx: Context,
  prompt: string,
  idx: ClientIndex,
): {
  operations: PlannedOperation[];
  blockedReasons: string[];
  evidence: string[];
  summary: string;
} {
  const blockedReasons: string[] = [];
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(prompt)) {
      blockedReasons.push(rule.reason);
    }
  }

  const operations: PlannedOperation[] = [];
  const evidence: string[] = [];
  const matchedTargets = matchTargetsInPrompt(ctx, prompt, idx);
  const campaignFallbackQuery = [ctx.campaign.market, ctx.campaign.offer]
    .filter(Boolean)
    .join(" ")
    .slice(0, 140);

  const addDispatch = (
    op: AllowedDispatchOp,
    payload: Record<string, unknown>,
    rationale: string,
    target?: Target,
  ) => {
    const meta = OP_META[op];
    const reqAdmin = meta.adminOnly;
    const authorized = !reqAdmin || ctx.role === "admin";
    operations.push({
      id: randomUUID().slice(0, 8),
      kind: "dispatch",
      op,
      section: meta.section,
      action: meta.action,
      payload,
      label: target ? `${meta.label}: ${target.company}` : meta.label,
      targetId: target?.id ?? "",
      targetName: target?.company ?? "",
      rationale,
      requiresAdmin: reqAdmin,
      authorizedForRequester: authorized,
      status: authorized ? "pending" : "awaiting_admin",
    });
  };

  // Detect intents in prompt
  const wantsDiscoverSearch =
    /\b(discover|find\s+(?:new\s+)?(?:companies|accounts|prospects|leads|targets)|search\s+(?:for\s+)?(?:companies|accounts|prospects|targets))\b/i.test(
      prompt,
    );
  const wantsRadarSearch =
    /\b(radar|tender|tenders|rfp|rfps|grant|grants|opportunit(?:y|ies)|procurement)\b/i.test(
      prompt,
    );
  const wantsMonitor = /\b(monitor|watch|check\s+signals?)\b/i.test(prompt);
  const wantsScore = /\b(score|rescore|re-score|rank|prioriti[sz]e)\b/i.test(
    prompt,
  );
  const wantsDraft =
    /\b(draft|write|compose|outreach|follow[- ]?up\s+(?:email|message)|reply)\b/i.test(
      prompt,
    );
  const wantsPrepare =
    /\b(prep|prepare|brief|meeting\s+prep|call\s+prep|deal\s+brief)\b/i.test(
      prompt,
    );
  const wantsReport =
    /\b(report|executive\s+summary|revenue\s+summary|weekly\s+update|monthly\s+update)\b/i.test(
      prompt,
    );
  const wantsDemandRefresh =
    /\b(opportunity\s+dna|demand\s+(?:refresh|engine|signals?|synthesi[sz]e)|refresh\s+demand|corroborat(?:e|ion))\b/i.test(
      prompt,
    );
  const wantsTask = /\b(create\s+task|add\s+task|assign\s+task|remind|todo)\b/i.test(
    prompt,
  );
  const wantsApproval =
    /\b(request\s+approval|ask\s+for\s+approval|sign[- ]?off|get\s+approval)\b/i.test(
      prompt,
    );

  if (wantsDiscoverSearch) {
    const query = extractQueryFromPrompt(prompt, campaignFallbackQuery);
    addDispatch(
      "discover:search",
      { query },
      `Run discovery search for "${query}" (admin-authorized paid/external search).`,
    );
    evidence.push(`Discovery query derived: "${query}"`);
  }

  if (wantsRadarSearch) {
    const query = extractQueryFromPrompt(prompt, campaignFallbackQuery);
    addDispatch(
      "radar:search",
      { query },
      `Search opportunity radar for "${query}" (admin-authorized external search).`,
    );
    evidence.push(`Radar query derived: "${query}"`);
  }

  if (wantsScore) {
    if (matchedTargets.length === 0) {
      blockedReasons.push(
        "No eligible active targets exist in this campaign to score.",
      );
    } else {
      for (const t of matchedTargets.slice(0, 5)) {
        const prev = idx.latestScoreByTarget.get(t.id);
        addDispatch(
          "discover:score",
          { targetId: t.id },
          prev
            ? `Re-score ${t.company} (current score ${prev.score}/100).`
            : `Compute initial fit score for ${t.company}.`,
          t,
        );
      }
      evidence.push(
        `Selected ${Math.min(5, matchedTargets.length)} target(s) for scoring from ${ctx.campaign.targets.length} campaign targets.`,
      );
    }
  }

  if (wantsMonitor) {
    if (matchedTargets.length === 0) {
      blockedReasons.push("No eligible active targets found to monitor.");
    } else {
      for (const t of matchedTargets.slice(0, 3)) {
        addDispatch(
          "discover:monitor",
          { targetId: t.id },
          `Monitor fresh public signals for ${t.company} (admin-authorized external check).`,
          t,
        );
      }
      evidence.push(
        `Selected ${Math.min(3, matchedTargets.length)} target(s) for signal monitoring.`,
      );
    }
  }

  if (wantsDraft) {
    if (matchedTargets.length === 0) {
      blockedReasons.push(
        "No eligible active targets found to draft outreach messages.",
      );
    } else {
      for (const t of matchedTargets.slice(0, 5)) {
        addDispatch(
          "engage:draft",
          { targetId: t.id },
          `Create reviewable outreach draft for ${t.company} (does not send externally).`,
          t,
        );
      }
      evidence.push(
        `Drafting outreach only (human review required before any send) for ${Math.min(5, matchedTargets.length)} target(s).`,
      );
    }
  }

  if (wantsPrepare) {
    if (matchedTargets.length === 0) {
      blockedReasons.push(
        "No eligible active targets found for meeting/deal preparation.",
      );
    } else {
      for (const t of matchedTargets.slice(0, 3)) {
        addDispatch(
          "sales:prepare",
          { targetId: t.id },
          `Prepare deal and meeting brief for ${t.company}.`,
          t,
        );
      }
      evidence.push(
        `Preparing briefs for ${Math.min(3, matchedTargets.length)} target(s).`,
      );
    }
  }

  if (wantsReport) {
    addDispatch(
      "revenue:report",
      {},
      "Generate an internal revenue & pipeline report draft (not published externally).",
    );
    evidence.push("Internal report draft queued via revenue:report.");
  }

  if (wantsDemandRefresh) {
    addDispatch(
      "demand:refresh",
      { refreshSource: "manual" },
      "Refresh Opportunity DNA corroboration, time decay, CRM/relationship feeds, and buyer calendar with zero spend.",
    );
    evidence.push("Zero-spend Opportunity DNA synthesis queued via demand:refresh.");
  }

  if (wantsTask) {
    const clientTaskRequested = /\b(client\s+task|assign\s+to\s+client)\b/i.test(
      prompt,
    );
    if (clientTaskRequested && ctx.service.mode === "managed") {
      blockedReasons.push(
        "Cannot assign a client task in Managed mode. Managed clients can only approve/reject explicit requests.",
      );
    } else {
      const owner = clientTaskRequested ? "client" : "staff";
      const target = matchedTargets[0];
      const title = prompt.slice(0, 110).trim();
      operations.push({
        id: randomUUID().slice(0, 8),
        kind: "create_task",
        section: "command",
        action: "quick_task",
        payload: {
          title: `Action: ${title}`,
          targetId: target?.id ?? "",
          owner,
          due: isoDateUtc(Date.now() + 2 * 86400000),
          note: prompt,
        },
        label: `Create ${owner} task`,
        targetId: target?.id ?? "",
        targetName: target?.company ?? "",
        rationale: `Create tracked ${owner} task with 2-day due date.`,
        requiresAdmin: false,
        authorizedForRequester: true,
        status: "pending",
      });
    }
  }

  if (wantsApproval) {
    const target = matchedTargets[0];
    operations.push({
      id: randomUUID().slice(0, 8),
      kind: "request_approval",
      section: "command",
      action: "request_approval",
      payload: {
        title: `Approval: ${prompt.slice(0, 90).trim()}`,
        targetId: target?.id ?? "",
        note: prompt,
        adminOnly: false,
      },
      label: "Create human approval request",
      targetId: target?.id ?? "",
      targetName: target?.company ?? "",
      rationale: "Record an explicit approval item for review.",
      requiresAdmin: false,
      authorizedForRequester: true,
      status: "pending",
    });
  }

  if (operations.length === 0 && blockedReasons.length === 0) {
    blockedReasons.push(
      "Could not map request to an allowlisted operation. Try asking to score targets, draft outreach, prepare a meeting brief, generate an internal report, search discovery/radar (admin), create a task, or request approval.",
    );
  }

  const authorizedCount = operations.filter((o) => o.authorizedForRequester).length;
  const adminGatedCount = operations.length - authorizedCount;

  const summary =
    operations.length === 0
      ? `No executable operations planned (${blockedReasons.length} policy/input notice${blockedReasons.length === 1 ? "" : "s"}).`
      : `Planned ${operations.length} reviewable operation${operations.length === 1 ? "" : "s"} (${authorizedCount} authorized for ${ctx.role}${adminGatedCount > 0 ? `, ${adminGatedCount} requiring admin authorization` : ""}). Nothing executes until reviewed.`;

  return { operations, blockedReasons, evidence, summary };
}

const aiPlanResponseSchema = z.strictObject({
  summary: z.string().trim().max(400),
  operations: z
    .array(
      z.strictObject({
        op: dispatchOpSchema,
        targetId: z.string().trim().max(120).optional().default(""),
        query: z.string().trim().max(240).optional().default(""),
        rationale: z.string().trim().max(260),
      }),
    )
    .max(8),
  blockedReasons: z.array(z.string().trim().max(260)).max(5).default([]),
});

async function translateCommandToPlan(
  ctx: Context,
  prompt: string,
  useAi: boolean,
): Promise<Item> {
  if (useAi && ctx.role !== "admin") {
    throw new Problem(
      "Administrator authorization is required to run paid AI command parsing. Uncheck AI parsing to use deterministic planning.",
      403,
    );
  }

  const allItems = items(ctx.campaign.id);
  const idx = buildIndex(allItems);
  const deterministic = buildDeterministicPlan(ctx, prompt, idx);

  let finalOps = deterministic.operations;
  let finalBlocked = [...deterministic.blockedReasons];
  let finalEvidence = [...deterministic.evidence];
  let finalSummary = deterministic.summary;
  let parser: "deterministic" | "ai" | "deterministic-fallback" = "deterministic";

  // Even when AI is requested by an admin, never bypass hard policy blocks
  const hasHardSecurityBlock = FORBIDDEN_PATTERNS.some((r) =>
    r.pattern.test(prompt),
  );

  if (useAi && !hasHardSecurityBlock) {
    try {
      const approvedKnowledge = knowledgeFor(ctx.campaign.id, prompt);
      const targetList = ctx.campaign.targets
        .filter((t) => t.review !== "Excluded")
        .slice(0, 30)
        .map((t) => `${t.id}: ${t.company} (review=${t.review})`)
        .join("\n");

      const systemPrompt = [
        "Translate the staff request into strictly allowlisted GTM operations as JSON.",
        "Return ONLY valid JSON matching: { summary: string, operations: [{ op, targetId?, query?, rationale }], blockedReasons: string[] }.",
        "Allowed op values ONLY: discover:search (requires query), discover:score (requires targetId), discover:monitor (requires targetId), radar:search (requires query), engage:draft (requires targetId), sales:prepare (requires targetId), revenue:report (no args), demand:refresh (optional targetId, zero-spend).",
        "NEVER propose external sends, role changes, mode changes, or unlisted ops. Put disallowed asks in blockedReasons.",
        `Client: ${campaignDisplayName(ctx.campaign)} (mode=${ctx.service.mode})`,
        approvedKnowledge
          ? `Approved Client Knowledge:\n${approvedKnowledge.slice(0, 2000)}`
          : "Approved Client Knowledge: none.",
        `Valid Targets:\n${targetList || "none"}`,
        `Request: ${prompt}`,
      ].join("\n\n");

      const { response } = await generate(systemPrompt, {
        config: {
          temperature: 0.1,
          maxOutputTokens: 900,
          responseMimeType: "application/json",
        },
        timeout: 15000,
      });

      const rawText = (response.text || "").trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsed = aiPlanResponseSchema.safeParse(
        jsonMatch ? JSON.parse(jsonMatch[0]) : null,
      );

      if (parsed.success) {
        const aiOps: PlannedOperation[] = [];
        for (const step of parsed.data.operations) {
          const meta = OP_META[step.op];
          let payload: Record<string, unknown> = {};
          let target: Target | undefined;
          if (meta.needsTarget) {
            target = ctx.campaign.targets.find((row) => row.id === step.targetId);
            if (!target) {
              finalBlocked.push(
                `Skipped AI-proposed ${step.op}: target "${step.targetId}" does not belong to this client.`,
              );
              continue;
            }
            payload = { targetId: target.id };
          } else if (meta.needsQuery) {
            const q = step.query.trim();
            if (q.length < 2) continue;
            payload = { query: q };
          }
          const authorized = !meta.adminOnly || ctx.role === "admin";
          aiOps.push({
            id: randomUUID().slice(0, 8),
            kind: "dispatch",
            op: step.op,
            section: meta.section,
            action: meta.action,
            payload,
            label: target ? `${meta.label}: ${target.company}` : meta.label,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "",
            rationale: step.rationale,
            requiresAdmin: meta.adminOnly,
            authorizedForRequester: authorized,
            status: authorized ? "pending" : "awaiting_admin",
          });
        }
        if (aiOps.length > 0 || parsed.data.blockedReasons.length > 0) {
          finalOps = aiOps;
          finalBlocked = [
            ...new Set([...finalBlocked, ...parsed.data.blockedReasons]),
          ];
          finalSummary = parsed.data.summary;
          finalEvidence.push(
            `Parsed via admin-authorized Gemini with ${approvedKnowledge ? "approved knowledge context" : "no approved knowledge"}.`,
          );
          parser = "ai";
        }
      } else {
        parser = "deterministic-fallback";
        finalEvidence.push(
          "AI output failed strict schema validation; used deterministic planner.",
        );
      }
    } catch (err) {
      parser = "deterministic-fallback";
      finalEvidence.push(
        `AI unavailable (${safeErrorMessage(err)}); used deterministic planner.`,
      );
    }
  }

  const planItem = put(ctx.campaign.id, {
    kind: "command_plan",
    title: prompt.slice(0, 120),
    status: finalOps.length > 0 ? "pending_review" : "blocked",
    targetId: finalOps.length === 1 ? finalOps[0].targetId : "",
    data: {
      prompt,
      parser,
      requestedBy: ctx.actor,
      requestedByRole: ctx.role,
      summary: finalSummary,
      operations: finalOps,
      blockedReasons: finalBlocked,
      evidence: finalEvidence,
    },
  });

  audit(ctx.campaign.id, ctx.actor, "command:plan");
  return planItem;
}

async function executePlanOperation(
  ctx: Context,
  op: PlannedOperation,
): Promise<{ status: "executed" | "failed" | "awaiting_admin"; summary?: string; error?: string }> {
  // Always re-check permissions on the server against ctx.role
  if (op.kind === "dispatch") {
    const parsedOp = parseDispatchOp(op.section, op.action);
    if (!parsedOp || (op.op && op.op !== parsedOp)) {
      return { status: "failed", error: "Operation is not in the allowlist." };
    }
    if (isAdminOnlyOp(parsedOp) && ctx.role !== "admin") {
      return {
        status: "awaiting_admin",
        error: "Administrator authorization required.",
      };
    }
    try {
      await dispatchAllowlisted(ctx, parsedOp, op.payload);
      return { status: "executed", summary: `Executed ${parsedOp}.` };
    } catch (err) {
      return { status: "failed", error: safeErrorMessage(err) };
    }
  }

  if (op.kind === "create_task") {
    const p = asRecord(op.payload);
    const owner = str(p.owner, "staff") === "client" ? "client" : "staff";
    if (owner === "client" && ctx.service.mode === "managed") {
      return {
        status: "failed",
        error: "Client tasks are not permitted in Managed mode.",
      };
    }
    const targetId = str(p.targetId);
    assertValidReferenceTarget(ctx, targetId);
    const created = put(ctx.campaign.id, {
      kind: "task",
      title: str(p.title, "Follow-up task").slice(0, 180),
      status: "open",
      targetId,
      due: str(p.due),
      data: { owner, note: str(p.note) },
    });
    audit(ctx.campaign.id, ctx.actor, "command:create_task");
    return { status: "executed", summary: `Created task ${created.id}.` };
  }

  if (op.kind === "request_approval") {
    const p = asRecord(op.payload);
    const targetId = str(p.targetId);
    assertValidReferenceTarget(ctx, targetId);
    const created = put(ctx.campaign.id, {
      kind: "approval",
      title: str(p.title, "Approval request").slice(0, 180),
      status: "pending",
      targetId,
      data: {
        internal: true,
        note: str(p.note),
        adminOnly: bool(p.adminOnly),
        source: "command_plan",
        requestedBy: ctx.actor,
      },
    });
    audit(ctx.campaign.id, ctx.actor, "command:request_approval");
    return { status: "executed", summary: `Created approval ${created.id}.` };
  }

  return { status: "failed", error: "Unsupported operation kind." };
}

// ---------------------------------------------------------------------------
// 3. Visual Configurable Workflow Engine (Triggers, Gates, Approvals, Cooldowns)
// ---------------------------------------------------------------------------

interface StoredWorkflowData {
  description: string;
  trigger: WorkflowTrigger;
  gates: WorkflowGate[];
  steps: WorkflowStep[];
  maxTargetsPerRun: number;
  cooldownMinutes: number;
  ownerRole: "admin" | "manager";
  createdBy: string;
  adminAuthorized: boolean;
  adminAuthorizedBy: string;
  lastRunAt: string;
  nextRunAt: string;
  runCount: number;
  targetCooldowns: Record<string, string>;
}

function parseWorkflowData(item: Item): StoredWorkflowData | null {
  const d = asRecord(item.data);
  const trigger = workflowTriggerSchema.safeParse(d.trigger);
  const gates = z.array(workflowGateSchema).safeParse(d.gates ?? []);
  const steps = z.array(workflowStepSchema).safeParse(d.steps);
  if (!trigger.success || !gates.success || !steps.success || steps.data.length === 0) {
    return null;
  }
  const cooldownsRaw = asRecord(d.targetCooldowns);
  const targetCooldowns: Record<string, string> = {};
  for (const [k, v] of Object.entries(cooldownsRaw)) {
    if (typeof v === "string") targetCooldowns[k] = v;
  }
  return {
    description: str(d.description),
    trigger: trigger.data,
    gates: gates.data,
    steps: steps.data,
    maxTargetsPerRun: Math.max(1, Math.min(20, num(d.maxTargetsPerRun, 5))),
    cooldownMinutes: Math.max(15, Math.min(43200, num(d.cooldownMinutes, 1440))),
    ownerRole: d.ownerRole === "admin" ? "admin" : "manager",
    createdBy: str(d.createdBy, "staff"),
    adminAuthorized: bool(d.adminAuthorized, false),
    adminAuthorizedBy: str(d.adminAuthorizedBy),
    lastRunAt: str(d.lastRunAt),
    nextRunAt: str(d.nextRunAt),
    runCount: Math.max(0, num(d.runCount, 0)),
    targetCooldowns,
  };
}


function evaluateGateForTarget(
  gate: WorkflowGate,
  target: Target,
  idx: ClientIndex,
  nowMs: number,
): { passed: boolean; reason: string } {
  const scoreEntry = idx.latestScoreByTarget.get(target.id);
  const signals = idx.signalsByTarget.get(target.id) ?? [];
  const msgs = idx.messagesByTarget.get(target.id) ?? [];
  const deals = idx.dealsByTarget.get(target.id) ?? [];

  switch (gate.type) {
    case "score_gte": {
      const min = Number(gate.value);
      const actual = scoreEntry?.score;
      const passed = actual !== undefined && actual >= min;
      return {
        passed,
        reason: passed
          ? `Score ${actual} >= ${min}`
          : `Score ${actual ?? "none"} < ${min}`,
      };
    }
    case "score_lte": {
      const max = Number(gate.value);
      const actual = scoreEntry?.score;
      const passed = actual !== undefined && actual <= max;
      return {
        passed,
        reason: passed
          ? `Score ${actual} <= ${max}`
          : `Score ${actual ?? "none"} > ${max}`,
      };
    }
    case "has_signal": {
      const kw = String(gate.value || "").trim().toLowerCase();
      const matched = signals.some(
        (s) =>
          !kw ||
          s.title.toLowerCase().includes(kw) ||
          str(s.data.evidence).toLowerCase().includes(kw),
      );
      return {
        passed: matched,
        reason: matched
          ? `Has matching signal${kw ? ` ("${kw}")` : ""}`
          : `No matching signal${kw ? ` ("${kw}")` : ""}`,
      };
    }
    case "no_recent_message": {
      const days = Math.max(1, Number(gate.value) || 7);
      const recent = msgs.some(
        (m) =>
          (m.status === "sent" || m.status === "draft") &&
          nowMs - Date.parse(m.createdAt) <= days * 86400000,
      );
      return {
        passed: !recent,
        reason: !recent
          ? `No outbound/draft message in last ${days}d`
          : `Already messaged/drafted within ${days}d`,
      };
    }
    case "has_approved_knowledge": {
      const passed = idx.approvedKnowledgeCount > 0;
      return {
        passed,
        reason: passed
          ? `${idx.approvedKnowledgeCount} approved knowledge item(s)`
          : "No approved knowledge context",
      };
    }
    case "target_review_in": {
      const allowed = String(gate.value)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const passed =
        allowed.length === 0 || allowed.includes(target.review.toLowerCase());
      return {
        passed,
        reason: passed
          ? `Review "${target.review}" matched`
          : `Review "${target.review}" not in [${allowed.join(", ")}]`,
      };
    }
    case "deal_stage_in": {
      const allowed = String(gate.value)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const passed = deals.some((d) =>
        allowed.includes(d.status.toLowerCase()),
      );
      return {
        passed,
        reason: passed
          ? `Deal in stage [${allowed.join(", ")}]`
          : `No deal in stage [${allowed.join(", ")}]`,
      };
    }
  }
}

function evaluateTriggerForTarget(
  trigger: WorkflowTrigger,
  target: Target,
  idx: ClientIndex,
  nowMs: number,
): { matched: boolean; reason: string } {
  switch (trigger.type) {
    case "manual":
    case "schedule":
      return { matched: true, reason: `Triggered (${trigger.type})` };
    case "signal": {
      const signals = idx.signalsByTarget.get(target.id) ?? [];
      const kw = (trigger.signalKeyword || "").toLowerCase();
      const hit = signals.find(
        (s) =>
          !kw ||
          s.title.toLowerCase().includes(kw) ||
          str(s.data.evidence).toLowerCase().includes(kw),
      );
      return {
        matched: !!hit,
        reason: hit
          ? `Signal matched: ${hit.title}`
          : `No signal matching "${kw || "any"}"`,
      };
    }
    case "score_threshold": {
      const sc = idx.latestScoreByTarget.get(target.id);
      const min = trigger.minScore ?? 70;
      const max = trigger.maxScore ?? 100;
      const matched = sc !== undefined && sc.score >= min && sc.score <= max;
      return {
        matched,
        reason: matched
          ? `Score ${sc.score} in [${min}, ${max}]`
          : `Score ${sc?.score ?? "none"} outside [${min}, ${max}]`,
      };
    }
    case "inbound_reply": {
      const msgs = idx.messagesByTarget.get(target.id) ?? [];
      const kw = (trigger.intentMatch || "").toLowerCase();
      const inbound = msgs.find(
        (m) =>
          m.status === "received" &&
          (!kw || str(m.data.intent).toLowerCase().includes(kw)),
      );
      return {
        matched: !!inbound,
        reason: inbound
          ? `Inbound reply (intent=${str(inbound.data.intent, "any")})`
          : "No matching inbound reply",
      };
    }
    case "deal_stalled": {
      const minDays = trigger.stalledDays ?? 7;
      const deals = idx.dealsByTarget.get(target.id) ?? [];
      const stalled = deals.find(
        (d) =>
          d.status !== "won" &&
          d.status !== "lost" &&
          daysBetween(d.updatedAt, nowMs) >= minDays,
      );
      return {
        matched: !!stalled,
        reason: stalled
          ? `Deal "${stalled.title}" stalled >= ${minDays}d`
          : `No open deal stalled >= ${minDays}d`,
      };
    }
  }
}

function renderTemplate(template: string, ctx: Context, target?: Target): string {
  const base = template || `${ctx.campaign.market} ${ctx.campaign.offer}`.trim();
  return base
    .replace(/\{\{company\}\}/gi, target?.company ?? "")
    .replace(/\{\{market\}\}/gi, ctx.campaign.market || "")
    .replace(/\{\{offer\}\}/gi, ctx.campaign.offer || "")
    .replace(/\{\{client\}\}/gi, campaignDisplayName(ctx.campaign))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function hasPendingApprovalFor(
  allItems: Item[],
  dedupeKey: string,
): boolean {
  return allItems.some(
    (it) =>
      it.kind === "approval" &&
      it.status === "pending" &&
      str(it.data.dedupeKey) === dedupeKey,
  );
}

async function runWorkflowInternal(
  ctx: Context,
  wfItem: Item,
  wf: StoredWorkflowData,
  dryRun: boolean,
  isScheduledTick: boolean,
) {
  const nowMs = Date.now();
  const nowIso = new Date().toISOString();
  const allItems = items(ctx.campaign.id);
  const idx = buildIndex(allItems);

  // Enforce strict permission ceiling: Core scheduler passes actor='system' & role='manager'.
  // Only workflows explicitly authorized by an administrator may run admin-only ops on schedule.
  // Manager-initiated manual runs and manager-created schedules NEVER gain admin rights.
  const canEscalateScheduled =
    isScheduledTick &&
    ctx.actor === "system" &&
    wf.adminAuthorized &&
    (wf.ownerRole === "admin" || wf.adminAuthorizedBy !== "");
  const effectiveRole: "admin" | "manager" = canEscalateScheduled
    ? "admin"
    : ctx.role;
  const effectiveCtx: Context = { ...ctx, role: effectiveRole };

  const activeTargets = ctx.campaign.targets.filter(
    (t) => t.review !== "Excluded",
  );

  // Check if workflow is client-level (no target-specific steps at all)
  const needsTargets = wf.steps.some(
    (s) =>
      (s.kind === "dispatch" && s.op && OP_META[s.op].needsTarget) ||
      s.kind === "create_task" ||
      s.kind === "request_approval",
  );

  const evaluations: Array<{
    targetId: string;
    targetName: string;
    matched: boolean;
    cooldownActive: boolean;
    reasons: string[];
  }> = [];

  const matchedTargets: Target[] = [];

  for (const t of activeTargets) {
    const trig = evaluateTriggerForTarget(wf.trigger, t, idx, nowMs);
    const reasons = [trig.reason];
    let passedAll = trig.matched;
    if (passedAll) {
      for (const g of wf.gates) {
        const res = evaluateGateForTarget(g, t, idx, nowMs);
        reasons.push(res.reason);
        if (!res.passed) passedAll = false;
      }
    }
    const lastTriggered = wf.targetCooldowns[t.id];
    const cooldownActive =
      !!lastTriggered &&
      nowMs - Date.parse(lastTriggered) < wf.cooldownMinutes * 60000;
    evaluations.push({
      targetId: t.id,
      targetName: t.company,
      matched: passedAll && !cooldownActive,
      cooldownActive,
      reasons,
    });
    if (passedAll && !cooldownActive) {
      matchedTargets.push(t);
    }
  }

  const selectedTargets = matchedTargets.slice(0, wf.maxTargetsPerRun);
  const plannedActions: Array<{
    stepId: string;
    targetId: string;
    targetName: string;
    action: string;
    outcome:
      | "would_run"
      | "would_request_approval"
      | "blocked_admin"
      | "executed"
      | "approval_created"
      | "skipped_duplicate"
      | "failed";
    detail: string;
  }> = [];

  const updatedCooldowns = { ...wf.targetCooldowns };

  const runUnits: Array<Target | undefined> = needsTargets
    ? selectedTargets
    : [undefined];

  // If client-level only (e.g. revenue:report or search), check workflow-level cooldown
  if (!needsTargets) {
    const lastClient = wf.targetCooldowns["__client__"];
    if (
      lastClient &&
      nowMs - Date.parse(lastClient) < wf.cooldownMinutes * 60000 &&
      isScheduledTick
    ) {
      runUnits.length = 0;
    }
  }

  for (const target of runUnits) {
    let anyProgressOnTarget = false;
    for (const step of wf.steps) {
      if (step.kind === "dispatch" && step.op) {
        const meta = OP_META[step.op];
        const opRequiresAdmin = meta.adminOnly;
        const canRunOp = !opRequiresAdmin || effectiveCtx.role === "admin";
        const payload: Record<string, unknown> = meta.needsTarget
          ? { targetId: target?.id ?? "" }
          : meta.needsQuery
            ? { query: renderTemplate(step.queryTemplate, ctx, target) }
            : step.op === "demand:refresh"
              ? { refreshSource: "workflow", maxTargets: wf.maxTargetsPerRun }
              : {};

        if (meta.needsTarget && !target) continue;

        if (!canRunOp) {
          if (dryRun) {
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: step.op,
              outcome: "blocked_admin",
              detail:
                "Requires administrator authorization; cannot execute with manager privileges.",
            });
          } else {
            // Queue an admin-only approval instead of executing!
            const dedupeKey = `wf:${wfItem.id}:${step.id}:${target?.id || "client"}`;
            if (hasPendingApprovalFor(allItems, dedupeKey)) {
              plannedActions.push({
                stepId: step.id,
                targetId: target?.id ?? "",
                targetName: target?.company ?? "Client",
                action: step.op,
                outcome: "skipped_duplicate",
                detail: "Admin approval already pending.",
              });
            } else {
              const app = put(ctx.campaign.id, {
                kind: "approval",
                title: `Admin Approval (${wfItem.title}): ${meta.label}${target ? ` - ${target.company}` : ""}`,
                status: "pending",
                targetId: target?.id ?? "",
                data: {
                  internal: true,
                  note:
                    step.note ||
                    `Workflow "${wfItem.title}" requested admin-only operation ${step.op}.`,
                  adminOnly: true,
                  source: "workflow",
                  workflowId: wfItem.id,
                  dedupeKey,
                  operation: { op: step.op, payload },
                  requestedBy: effectiveCtx.actor,
                },
              });
              allItems.push(app);
              anyProgressOnTarget = true;
              plannedActions.push({
                stepId: step.id,
                targetId: target?.id ?? "",
                targetName: target?.company ?? "Client",
                action: step.op,
                outcome: "approval_created",
                detail: `Queued admin approval (${app.id}).`,
              });
            }
          }
          continue;
        }

        if (step.requireApproval) {
          if (dryRun) {
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: step.op,
              outcome: "would_request_approval",
              detail: `Human approval gate enabled for ${step.op}.`,
            });
          } else {
            const dedupeKey = `wf:${wfItem.id}:${step.id}:${target?.id || "client"}`;
            if (hasPendingApprovalFor(allItems, dedupeKey)) {
              plannedActions.push({
                stepId: step.id,
                targetId: target?.id ?? "",
                targetName: target?.company ?? "Client",
                action: step.op,
                outcome: "skipped_duplicate",
                detail: "Approval already pending.",
              });
            } else {
              const app = put(ctx.campaign.id, {
                kind: "approval",
                title: `Approve (${wfItem.title}): ${meta.label}${target ? ` - ${target.company}` : ""}`,
                status: "pending",
                targetId: target?.id ?? "",
                data: {
                  internal: true,
                  note:
                    step.note ||
                    `Workflow "${wfItem.title}" paused at human approval gate before running ${step.op}.`,
                  adminOnly: opRequiresAdmin,
                  source: "workflow",
                  workflowId: wfItem.id,
                  dedupeKey,
                  operation: { op: step.op, payload },
                  requestedBy: effectiveCtx.actor,
                },
              });
              allItems.push(app);
              anyProgressOnTarget = true;
              plannedActions.push({
                stepId: step.id,
                targetId: target?.id ?? "",
                targetName: target?.company ?? "Client",
                action: step.op,
                outcome: "approval_created",
                detail: `Approval created (${app.id}).`,
              });
            }
          }
          continue;
        }

        if (dryRun) {
          plannedActions.push({
            stepId: step.id,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "Client",
            action: step.op,
            outcome: "would_run",
            detail: `Will execute ${step.op}${target ? ` for ${target.company}` : ""}.`,
          });
        } else {
          try {
            await dispatchAllowlisted(effectiveCtx, step.op, payload);
            anyProgressOnTarget = true;
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: step.op,
              outcome: "executed",
              detail: `Executed ${step.op}.`,
            });
          } catch (err) {
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: step.op,
              outcome: "failed",
              detail: safeErrorMessage(err),
            });
          }
        }
      } else if (step.kind === "create_task") {
        const owner = step.taskOwner === "client" ? "client" : "staff";
        if (owner === "client" && ctx.service.mode === "managed") {
          plannedActions.push({
            stepId: step.id,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "Client",
            action: "create_task",
            outcome: "failed",
            detail: "Client tasks disallowed in Managed mode.",
          });
          continue;
        }
        const title = renderTemplate(
          step.taskTitle || `Workflow task: ${wfItem.title}`,
          ctx,
          target,
        );
        if (dryRun) {
          plannedActions.push({
            stepId: step.id,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "Client",
            action: "create_task",
            outcome: "would_run",
            detail: `Create ${owner} task "${title}".`,
          });
        } else {
          put(ctx.campaign.id, {
            kind: "task",
            title,
            status: "open",
            targetId: target?.id ?? "",
            due: isoDateUtc(nowMs + 2 * 86400000),
            data: {
              owner,
              note:
                step.note || `Created by workflow "${wfItem.title}".`,
              workflowId: wfItem.id,
            },
          });
          anyProgressOnTarget = true;
          plannedActions.push({
            stepId: step.id,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "Client",
            action: "create_task",
            outcome: "executed",
            detail: `Created ${owner} task "${title}".`,
          });
        }
      } else if (step.kind === "request_approval") {
        const title = renderTemplate(
          step.taskTitle || `Approval: ${wfItem.title}`,
          ctx,
          target,
        );
        if (dryRun) {
          plannedActions.push({
            stepId: step.id,
            targetId: target?.id ?? "",
            targetName: target?.company ?? "Client",
            action: "request_approval",
            outcome: "would_request_approval",
            detail: `Request approval "${title}".`,
          });
        } else {
          const dedupeKey = `wf:${wfItem.id}:${step.id}:${target?.id || "client"}`;
          if (!hasPendingApprovalFor(allItems, dedupeKey)) {
            const app = put(ctx.campaign.id, {
              kind: "approval",
              title,
              status: "pending",
              targetId: target?.id ?? "",
              data: {
                internal: true,
                note: step.note || `Requested by workflow "${wfItem.title}".`,
                adminOnly: false,
                source: "workflow",
                workflowId: wfItem.id,
                dedupeKey,
                requestedBy: effectiveCtx.actor,
              },
            });
            allItems.push(app);
            anyProgressOnTarget = true;
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: "request_approval",
              outcome: "approval_created",
              detail: `Created approval (${app.id}).`,
            });
          } else {
            plannedActions.push({
              stepId: step.id,
              targetId: target?.id ?? "",
              targetName: target?.company ?? "Client",
              action: "request_approval",
              outcome: "skipped_duplicate",
              detail: "Approval already pending.",
            });
          }
        }
      }
    }

    if (!dryRun && anyProgressOnTarget) {
      updatedCooldowns[target ? target.id : "__client__"] = nowIso;
    }
  }

  const executedCount = plannedActions.filter(
    (a) => a.outcome === "executed",
  ).length;
  const approvalsCount = plannedActions.filter(
    (a) => a.outcome === "approval_created",
  ).length;
  const failedCount = plannedActions.filter(
    (a) => a.outcome === "failed",
  ).length;
  const blockedCount = plannedActions.filter(
    (a) => a.outcome === "blocked_admin",
  ).length;

  const summary = dryRun
    ? `Dry run matched ${selectedTargets.length}/${matchedTargets.length} eligible target(s); ${plannedActions.length} step(s) previewed.`
    : `Executed ${executedCount}, queued ${approvalsCount} approval(s), ${failedCount} failed${blockedCount > 0 ? `, ${blockedCount} admin-blocked` : ""}.`;

  if (!dryRun) {
    const nextRunAt =
      wf.trigger.intervalMinutes > 0
        ? new Date(nowMs + wf.trigger.intervalMinutes * 60000).toISOString()
        : "";
    put(
      ctx.campaign.id,
      {
        kind: "workflow",
        title: wfItem.title,
        status: wfItem.status,
        targetId: wfItem.targetId,
        due: wfItem.due,
        data: {
          ...wfItem.data,
          lastRunAt: nowIso,
          nextRunAt,
          runCount: wf.runCount + 1,
          targetCooldowns: updatedCooldowns,
        },
      },
      wfItem.id,
    );

    if (!isScheduledTick || plannedActions.length > 0) {
      put(ctx.campaign.id, {
        kind: "workflow_run",
        title: `Workflow: ${wfItem.title}`,
        status:
          failedCount > 0
            ? "failed"
            : blockedCount > 0
              ? "blocked"
              : "completed",
        targetId: selectedTargets.length === 1 ? selectedTargets[0].id : "",
        data: {
          source: "workflow",
          workflowId: wfItem.id,
          actor: effectiveCtx.actor,
          effectiveRole: effectiveCtx.role,
          matchedCount: matchedTargets.length,
          processedCount: selectedTargets.length,
          summary,
          actions: plannedActions.slice(0, 25),
        },
      });
    }
    audit(ctx.campaign.id, effectiveCtx.actor, "command:run_workflow");
  }

  return {
    workflowId: wfItem.id,
    dryRun,
    matchedCount: matchedTargets.length,
    selectedCount: selectedTargets.length,
    evaluations: evaluations.slice(0, 30),
    actions: plannedActions,
    summary,
  };
}

// ---------------------------------------------------------------------------
// 4. Bounded Agent Workforce
// ---------------------------------------------------------------------------

interface StoredAgentData {
  roleTitle: string;
  specialty: string;
  instructions: string;
  allowedOps: AllowedDispatchOp[];
  maxActionsPerRun: number;
  maxActionsPerDay: number;
  requireApproval: boolean;
  scheduleMinutes: number;
  minScoreGate: number;
  ownerRole: "admin" | "manager";
  adminAuthorized: boolean;
  adminAuthorizedBy: string;
  actionsToday: number;
  actionsDate: string;
  totalActions: number;
  lastRunAt: string;
  nextRunAt: string;
  lastSummary: string;
}

function parseAgentData(item: Item): StoredAgentData | null {
  const d = asRecord(item.data);
  const ops = z.array(dispatchOpSchema).safeParse(d.allowedOps);
  if (!ops.success || ops.data.length === 0) return null;
  return {
    roleTitle: str(d.roleTitle, item.title),
    specialty: str(d.specialty, "triage"),
    instructions: str(d.instructions),
    allowedOps: ops.data,
    maxActionsPerRun: Math.max(1, Math.min(10, num(d.maxActionsPerRun, 3))),
    maxActionsPerDay: Math.max(1, Math.min(50, num(d.maxActionsPerDay, 10))),
    requireApproval: bool(d.requireApproval, true),
    scheduleMinutes: Math.max(0, Math.min(43200, num(d.scheduleMinutes, 0))),
    minScoreGate: Math.max(0, Math.min(100, num(d.minScoreGate, 0))),
    ownerRole: d.ownerRole === "admin" ? "admin" : "manager",
    adminAuthorized: bool(d.adminAuthorized, false),
    adminAuthorizedBy: str(d.adminAuthorizedBy),
    actionsToday: Math.max(0, num(d.actionsToday, 0)),
    actionsDate: str(d.actionsDate, isoDateUtc()),
    totalActions: Math.max(0, num(d.totalActions, 0)),
    lastRunAt: str(d.lastRunAt),
    nextRunAt: str(d.nextRunAt),
    lastSummary: str(d.lastSummary),
  };
}

async function runAgentInternal(
  ctx: Context,
  agentItem: Item,
  agent: StoredAgentData,
  dryRun: boolean,
  isScheduledTick: boolean,
) {
  const nowMs = Date.now();
  const nowIso = new Date().toISOString();
  const today = isoDateUtc(nowMs);
  const actionsToday = agent.actionsDate === today ? agent.actionsToday : 0;
  const remainingDaily = Math.max(0, agent.maxActionsPerDay - actionsToday);
  const runBudget = Math.min(agent.maxActionsPerRun, remainingDaily);

  // Strict non-escalation ceiling: core scheduler passes actor='system' & role='manager'.
  // Only explicitly admin-authorized agent schedules may execute admin-only ops on tick.
  const canEscalateScheduled =
    isScheduledTick &&
    ctx.actor === "system" &&
    agent.adminAuthorized &&
    (agent.ownerRole === "admin" || agent.adminAuthorizedBy !== "");
  const effectiveRole: "admin" | "manager" = canEscalateScheduled
    ? "admin"
    : ctx.role;
  const effectiveCtx: Context = { ...ctx, role: effectiveRole };

  const allItems = items(ctx.campaign.id);
  const idx = buildIndex(allItems);
  const activeTargets = ctx.campaign.targets.filter(
    (t) => t.review !== "Excluded",
  );

  type CandidateTask = {
    op: AllowedDispatchOp;
    payload: Record<string, unknown>;
    targetId: string;
    targetName: string;
    reason: string;
    dedupeKey: string;
  };

  const candidates: CandidateTask[] = [];

  for (const op of agent.allowedOps) {
    if (op === "discover:score") {
      for (const t of activeTargets) {
        const sc = idx.latestScoreByTarget.get(t.id);
        const latestSignal = (idx.signalsByTarget.get(t.id) ?? []).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        )[0];
        if (!sc || (latestSignal && latestSignal.createdAt > sc.item.updatedAt)) {
          candidates.push({
            op,
            payload: { targetId: t.id },
            targetId: t.id,
            targetName: t.company,
            reason: !sc
              ? "Target has no fit score yet."
              : "New signal arrived after last score.",
            dedupeKey: `agent:${agentItem.id}:${op}:${t.id}:${today}`,
          });
        }
      }
    } else if (op === "engage:draft") {
      for (const t of activeTargets) {
        const sc = idx.latestScoreByTarget.get(t.id);
        if (agent.minScoreGate > 0 && (sc?.score ?? -1) < agent.minScoreGate) {
          continue;
        }
        const msgs = idx.messagesByTarget.get(t.id) ?? [];
        const hasRecentOut = msgs.some(
          (m) =>
            (m.status === "draft" || m.status === "sent") &&
            nowMs - Date.parse(m.createdAt) <= 7 * 86400000,
        );
        const hasUnansweredIn = msgs.some(
          (m) =>
            m.status === "received" &&
            !msgs.some(
              (o) =>
                (o.status === "sent" || o.status === "draft") &&
                o.createdAt > m.createdAt,
            ),
        );
        if (hasUnansweredIn || !hasRecentOut) {
          candidates.push({
            op,
            payload: { targetId: t.id },
            targetId: t.id,
            targetName: t.company,
            reason: hasUnansweredIn
              ? "Unanswered inbound reply needs a reviewable draft."
              : `Qualified target${sc ? ` (score ${sc.score}/100)` : ""} without recent outreach draft.`,
            dedupeKey: `agent:${agentItem.id}:${op}:${t.id}:${today}`,
          });
        }
      }
    } else if (op === "sales:prepare") {
      for (const t of activeTargets) {
        const hasSchedMtg = (idx.meetingsByTarget.get(t.id) ?? []).some(
          (m) => m.status === "scheduled",
        );
        const hasOpenDeal = (idx.dealsByTarget.get(t.id) ?? []).some(
          (d) => d.status !== "won" && d.status !== "lost",
        );
        const hasProposal = (idx.proposalsByTarget.get(t.id)?.length ?? 0) > 0;
        if ((hasSchedMtg || hasOpenDeal) && !hasProposal) {
          candidates.push({
            op,
            payload: { targetId: t.id },
            targetId: t.id,
            targetName: t.company,
            reason: hasSchedMtg
              ? "Scheduled meeting without prepared brief/proposal."
              : "Active deal without prepared brief/proposal.",
            dedupeKey: `agent:${agentItem.id}:${op}:${t.id}:${today}`,
          });
        }
      }
    } else if (op === "revenue:report") {
      const recentReport = (idx.byKind.get("report") ?? []).some(
        (r) => nowMs - Date.parse(r.createdAt) <= 7 * 86400000,
      );
      if (!recentReport) {
        candidates.push({
          op,
          payload: {},
          targetId: "",
          targetName: "Client",
          reason: "No report generated within the last 7 days.",
          dedupeKey: `agent:${agentItem.id}:${op}:${today}`,
        });
      }
    } else if (op === "discover:monitor") {
      for (const t of activeTargets) {
        const sc = idx.latestScoreByTarget.get(t.id);
        if (agent.minScoreGate > 0 && (sc?.score ?? -1) < agent.minScoreGate) {
          continue;
        }
        const recentSig = (idx.signalsByTarget.get(t.id) ?? []).some(
          (s) => nowMs - Date.parse(s.createdAt) <= 7 * 86400000,
        );
        if (!recentSig) {
          candidates.push({
            op,
            payload: { targetId: t.id },
            targetId: t.id,
            targetName: t.company,
            reason: "No signals captured in the last 7 days.",
            dedupeKey: `agent:${agentItem.id}:${op}:${t.id}:${today}`,
          });
        }
      }
    } else if (op === "demand:refresh") {
      const existingDnas = idx.byKind.get("opportunity_dna") ?? [];
      const latestDnaUpdate = existingDnas
        .map((d) => d.updatedAt)
        .sort()
        .pop() ?? "";
      const feedKinds = [
        "signal",
        "relationship_event",
        "deal",
        "activity",
        "meeting",
        "crm_sync",
        "demand_event",
        "opportunity",
        "business_dna",
      ];
      const hasNewerFeed = feedKinds.some((k) =>
        (idx.byKind.get(k) ?? []).some(
          (it) => !latestDnaUpdate || it.updatedAt > latestDnaUpdate,
        ),
      );
      const isAging =
        !latestDnaUpdate || nowMs - Date.parse(latestDnaUpdate) >= 24 * 3600000;
      if ((activeTargets.length > 0 && existingDnas.length === 0) || hasNewerFeed || isAging) {
        candidates.push({
          op,
          payload: { refreshSource: "agent" },
          targetId: "",
          targetName: "Client",
          reason:
            existingDnas.length === 0
              ? "Initialize Opportunity DNA across active targets (zero spend)."
              : hasNewerFeed
                ? "New live signals, CRM, relationship, or Business DNA updates arrived since last refresh."
                : "Refresh Opportunity DNA time decay and future buyer calendar windows (zero spend).",
          dedupeKey: `agent:${agentItem.id}:${op}:${today}`,
        });
      }
    } else if (op === "discover:search" || op === "radar:search") {
      const query = renderTemplate(
        agent.instructions || `${ctx.campaign.market} ${ctx.campaign.offer}`,
        ctx,
      );
      if (query.length >= 2) {
        candidates.push({
          op,
          payload: { query },
          targetId: "",
          targetName: "Client",
          reason: `Scheduled ${OP_META[op].label} for "${query}".`,
          dedupeKey: `agent:${agentItem.id}:${op}:${today}`,
        });
      }
    }
  }

  const selected = candidates.slice(0, runBudget);
  const outcomes: Array<{
    op: AllowedDispatchOp;
    targetId: string;
    targetName: string;
    outcome:
      | "would_run"
      | "would_request_approval"
      | "blocked_admin"
      | "executed"
      | "approval_created"
      | "skipped_duplicate"
      | "failed";
    detail: string;
  }> = [];

  let actionsConsumed = 0;

  for (const c of selected) {
    const adminReq = isAdminOnlyOp(c.op);
    const permitted = !adminReq || effectiveCtx.role === "admin";

    if (!permitted) {
      if (dryRun) {
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "blocked_admin",
          detail: `${c.op} requires administrator authorization.`,
        });
      } else if (!hasPendingApprovalFor(allItems, c.dedupeKey)) {
        const app = put(ctx.campaign.id, {
          kind: "approval",
          title: `Admin Approval (${agentItem.title}): ${OP_META[c.op].label}${c.targetId ? ` - ${c.targetName}` : ""}`,
          status: "pending",
          targetId: c.targetId,
          data: {
            internal: true,
            note: c.reason,
            adminOnly: true,
            source: "agent",
            agentId: agentItem.id,
            dedupeKey: c.dedupeKey,
            operation: { op: c.op, payload: c.payload },
            requestedBy: effectiveCtx.actor,
          },
        });
        allItems.push(app);
        actionsConsumed++;
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "approval_created",
          detail: `Queued admin approval (${app.id}).`,
        });
      } else {
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "skipped_duplicate",
          detail: "Admin approval already pending.",
        });
      }
      continue;
    }

    if (agent.requireApproval) {
      if (dryRun) {
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "would_request_approval",
          detail: `${c.reason} (human approval required)`,
        });
      } else if (!hasPendingApprovalFor(allItems, c.dedupeKey)) {
        const app = put(ctx.campaign.id, {
          kind: "approval",
          title: `Agent Approval (${agentItem.title}): ${OP_META[c.op].label}${c.targetId ? ` - ${c.targetName}` : ""}`,
          status: "pending",
          targetId: c.targetId,
          data: {
            internal: true,
            note: c.reason,
            adminOnly: adminReq,
            source: "agent",
            agentId: agentItem.id,
            dedupeKey: c.dedupeKey,
            operation: { op: c.op, payload: c.payload },
            requestedBy: effectiveCtx.actor,
          },
        });
        allItems.push(app);
        actionsConsumed++;
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "approval_created",
          detail: `Approval created (${app.id}).`,
        });
      } else {
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "skipped_duplicate",
          detail: "Approval already pending.",
        });
      }
      continue;
    }

    if (dryRun) {
      outcomes.push({
        op: c.op,
        targetId: c.targetId,
        targetName: c.targetName,
        outcome: "would_run",
        detail: c.reason,
      });
    } else {
      try {
        await dispatchAllowlisted(effectiveCtx, c.op, c.payload);
        actionsConsumed++;
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "executed",
          detail: `${c.reason} -> Executed ${c.op}.`,
        });
      } catch (err) {
        outcomes.push({
          op: c.op,
          targetId: c.targetId,
          targetName: c.targetName,
          outcome: "failed",
          detail: safeErrorMessage(err),
        });
      }
    }
  }

  const summary =
    runBudget === 0
      ? `Daily action cap reached (${actionsToday}/${agent.maxActionsPerDay}).`
      : dryRun
        ? `Previewed ${selected.length} of ${candidates.length} candidate action(s) (budget ${runBudget}).`
        : outcomes.length === 0
          ? "No eligible work items found for this agent's charter."
          : `Processed ${outcomes.length} item(s): ${outcomes.filter((o) => o.outcome === "executed").length} executed, ${outcomes.filter((o) => o.outcome === "approval_created").length} approval(s) queued, ${outcomes.filter((o) => o.outcome === "failed").length} failed.`;

  if (!dryRun) {
    const nextRunAt =
      agent.scheduleMinutes > 0
        ? new Date(nowMs + agent.scheduleMinutes * 60000).toISOString()
        : "";
    put(
      ctx.campaign.id,
      {
        kind: "agent",
        title: agentItem.title,
        status: agentItem.status,
        targetId: agentItem.targetId,
        due: agentItem.due,
        data: {
          ...agentItem.data,
          actionsToday: actionsToday + actionsConsumed,
          actionsDate: today,
          totalActions: agent.totalActions + actionsConsumed,
          lastRunAt: nowIso,
          nextRunAt,
          lastSummary: summary,
        },
      },
      agentItem.id,
    );

    if (!isScheduledTick || outcomes.length > 0) {
      const hasFailures = outcomes.some((o) => o.outcome === "failed");
      put(ctx.campaign.id, {
        kind: "workflow_run",
        title: `Agent: ${agentItem.title}`,
        status: hasFailures ? "failed" : "completed",
        targetId: "",
        data: {
          source: "agent",
          agentId: agentItem.id,
          actor: effectiveCtx.actor,
          effectiveRole: effectiveCtx.role,
          candidatesFound: candidates.length,
          budget: runBudget,
          summary,
          actions: outcomes,
        },
      });
    }
    audit(ctx.campaign.id, effectiveCtx.actor, "command:run_agent");
  }

  return {
    agentId: agentItem.id,
    dryRun,
    candidatesFound: candidates.length,
    runBudget,
    actionsToday: actionsToday + (dryRun ? 0 : actionsConsumed),
    maxActionsPerDay: agent.maxActionsPerDay,
    outcomes,
    summary,
  };
}

// ---------------------------------------------------------------------------
// 5. A/B Experiment Analysis (Coordinated with engage via message items)
// ---------------------------------------------------------------------------

export interface VariantStats {
  id: string;
  label: string;
  guidance: string;
  sent: number;
  replies: number;
  positiveReplies: number;
  meetings: number;
  metricCount: number;
  rate: number | null;
  ciLow: number;
  ciHigh: number;
}

export interface ExperimentAnalysis {
  id: string;
  key: string;
  title: string;
  status: string;
  channel: string;
  hypothesis: string;
  metric: "reply_rate" | "positive_intent_rate" | "meeting_rate";
  minSamplePerVariant: number;
  discoveredOnly: boolean;
  variants: VariantStats[];
  verdict: "insufficient_sample" | "inconclusive" | "significant_winner";
  leadingVariantId: string | null;
  absoluteLift: number | null;
  pValue: number | null;
  summary: string;
  recordedWinner?: string;
}

export function analyzeExperiments(allItems: Item[]): ExperimentAnalysis[] {
  const idx = buildIndex(allItems);
  const savedExps = idx.byKind.get("experiment") ?? [];
  const messages = idx.byKind.get("message") ?? [];
  const meetings = idx.byKind.get("meeting") ?? [];
  const deals = idx.byKind.get("deal") ?? [];

  const definedKeys = new Set<string>();
  const analyses: ExperimentAnalysis[] = [];

  const analyzeOne = (opts: {
    id: string;
    key: string;
    title: string;
    status: string;
    channel: string;
    hypothesis: string;
    metric: "reply_rate" | "positive_intent_rate" | "meeting_rate";
    minSamplePerVariant: number;
    definedVariants: Array<{ id: string; label: string; guidance: string }>;
    discoveredOnly: boolean;
    recordedWinner?: string;
  }): ExperimentAnalysis => {
    const matchIds = new Set(
      [opts.id, opts.key].filter(Boolean).map((s) => s.toLowerCase()),
    );
    const expMessages = messages.filter((m) => {
      const mid = str(m.data.experimentId).trim().toLowerCase();
      return mid !== "" && matchIds.has(mid);
    });

    const sentMsgs = expMessages.filter((m) => m.status === "sent");
    // Exclude non-human bounce/ooo from human reply calculations (aligned with engage)
    const explicitReceived = expMessages.filter(
      (m) => m.status === "received" && !isNonHumanReply(str(m.data.intent)),
    );
    const allReceived = messages.filter(
      (m) => m.status === "received" && !isNonHumanReply(str(m.data.intent)),
    );

    // Collect all variants (defined + any extra seen in messages)
    const variantMap = new Map<
      string,
      { id: string; label: string; guidance: string; sent: Item[] }
    >();
    for (const v of opts.definedVariants) {
      variantMap.set(v.id.toLowerCase(), {
        id: v.id,
        label: v.label,
        guidance: v.guidance,
        sent: [],
      });
    }
    for (const m of sentMsgs) {
      const rawVar = str(m.data.variant).trim();
      if (!rawVar) continue;
      const k = rawVar.toLowerCase();
      let bucket = variantMap.get(k);
      if (!bucket) {
        bucket = { id: rawVar, label: `Variant ${rawVar}`, guidance: "", sent: [] };
        variantMap.set(k, bucket);
      }
      bucket.sent.push(m);
    }

    const stats: VariantStats[] = [];
    for (const bucket of variantMap.values()) {
      // Deduplicate by targetId (or email or message id) so repeat sends to same target don't inflate n
      const units = new Map<string, Item>();
      for (const s of bucket.sent) {
        const unitKey =
          s.targetId || str(s.data.email).trim().toLowerCase() || s.id;
        const prev = units.get(unitKey);
        if (!prev || s.createdAt < prev.createdAt) {
          units.set(unitKey, s);
        }
      }

      let replies = 0;
      let positiveReplies = 0;
      let meetingCount = 0;

      for (const [, sentItem] of units) {
        const sentEmail = str(sentItem.data.email).trim().toLowerCase();
        const sentThread = str(sentItem.data.threadId).trim();
        const varLower = bucket.id.toLowerCase();

        // Match replies linked by outboundMessageId, threadId, explicit experimentId+variant, or subsequent target/email
        const matchingReplies = [
          ...allReceived.filter(
            (r) =>
              str(r.data.outboundMessageId) === sentItem.id ||
              (sentThread !== "" && str(r.data.threadId).trim() === sentThread),
          ),
          ...explicitReceived.filter(
            (r) =>
              str(r.data.variant).trim().toLowerCase() === varLower &&
              ((sentItem.targetId && r.targetId === sentItem.targetId) ||
                (sentEmail &&
                  str(r.data.email).trim().toLowerCase() === sentEmail)),
          ),
          ...allReceived.filter(
            (r) =>
              r.createdAt >= sentItem.createdAt &&
              !str(r.data.outboundMessageId) &&
              ((sentItem.targetId && r.targetId === sentItem.targetId) ||
                (sentEmail &&
                  str(r.data.email).trim().toLowerCase() === sentEmail)),
          ),
        ];

        const uniqueReplies = new Map<string, Item>();
        for (const r of matchingReplies) uniqueReplies.set(r.id, r);
        const replyList = [...uniqueReplies.values()];

        if (replyList.length > 0) {
          replies++;
          if (replyList.some((r) => isPositiveIntent(str(r.data.intent)))) {
            positiveReplies++;
          }
        }

        if (sentItem.targetId) {
          const hadMeeting =
            meetings.some(
              (mt) =>
                mt.targetId === sentItem.targetId &&
                mt.status !== "cancelled" &&
                mt.createdAt >= sentItem.createdAt,
            ) ||
            deals.some(
              (dl) =>
                dl.targetId === sentItem.targetId &&
                dl.createdAt >= sentItem.createdAt,
            );
          if (hadMeeting) meetingCount++;
        }
      }

      const n = units.size;
      const metricCount =
        opts.metric === "positive_intent_rate"
          ? positiveReplies
          : opts.metric === "meeting_rate"
            ? meetingCount
            : replies;
      const [ciLow, ciHigh] = wilsonInterval(metricCount, n);
      stats.push({
        id: bucket.id,
        label: bucket.label,
        guidance: bucket.guidance,
        sent: n,
        replies,
        positiveReplies,
        meetings: meetingCount,
        metricCount,
        rate: n > 0 ? Number((metricCount / n).toFixed(4)) : null,
        ciLow,
        ciHigh,
      });
    }

    const sorted = [...stats].sort(
      (a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.sent - a.sent,
    );
    const top = sorted[0];
    const runner = sorted[1];

    if (!top || !runner) {
      return {
        ...opts,
        variants: stats,
        verdict: "insufficient_sample",
        leadingVariantId: null,
        absoluteLift: null,
        pValue: null,
        summary: "At least two variants with sent messages are required.",
      };
    }

    const sufficientSample =
      top.sent >= opts.minSamplePerVariant &&
      runner.sent >= opts.minSamplePerVariant;

    const test = twoProportionZTest(
      top.metricCount,
      top.sent,
      runner.metricCount,
      runner.sent,
    );
    const lift =
      top.rate !== null && runner.rate !== null
        ? Number((top.rate - runner.rate).toFixed(4))
        : null;

    if (!sufficientSample) {
      return {
        ...opts,
        variants: stats,
        verdict: "insufficient_sample",
        leadingVariantId: null,
        absoluteLift: lift,
        pValue: top.sent > 0 && runner.sent > 0 ? test.pValue : null,
        summary: `Insufficient sample (${top.id}: n=${top.sent}, ${runner.id}: n=${runner.sent}; minimum ${opts.minSamplePerVariant} per variant required). Do not declare a winner yet.`,
      };
    }

    if (test.pValue < 0.05 && lift !== null && lift > 0) {
      return {
        ...opts,
        variants: stats,
        verdict: "significant_winner",
        leadingVariantId: top.id,
        absoluteLift: lift,
        pValue: test.pValue,
        summary: `${top.label} (${top.metricCount}/${top.sent} = ${(top.rate! * 100).toFixed(1)}%, 95% CI ${(top.ciLow * 100).toFixed(1)}–${(top.ciHigh * 100).toFixed(1)}%) outperforms ${runner.label} (${runner.metricCount}/${runner.sent} = ${(runner.rate! * 100).toFixed(1)}%) by +${(lift * 100).toFixed(1)}pp (p=${test.pValue}).`,
      };
    }

    return {
      ...opts,
      variants: stats,
      verdict: "inconclusive",
      leadingVariantId: null,
      absoluteLift: lift,
      pValue: test.pValue,
      summary: `Inconclusive at 95% confidence (${top.id}: ${top.metricCount}/${top.sent}, ${runner.id}: ${runner.metricCount}/${runner.sent}, p=${test.pValue} >= 0.05). Continue collecting data.`,
    };
  };

  for (const exp of savedExps) {
    const key = str(exp.data.key) || exp.id;
    definedKeys.add(exp.id.toLowerCase());
    definedKeys.add(key.toLowerCase());
    const variantsRaw = Array.isArray(exp.data.variants) ? exp.data.variants : [];
    const definedVariants = variantsRaw
      .map((v) => asRecord(v))
      .filter((v) => str(v.id))
      .map((v) => ({
        id: str(v.id),
        label: str(v.label, str(v.id)),
        guidance: str(v.guidance),
      }));
    const metricRaw = str(exp.data.metric, "reply_rate");
    const metric =
      metricRaw === "positive_intent_rate" || metricRaw === "meeting_rate"
        ? metricRaw
        : "reply_rate";
    analyses.push(
      analyzeOne({
        id: exp.id,
        key,
        title: exp.title,
        status: exp.status,
        channel: str(exp.data.channel, "email"),
        hypothesis: str(exp.data.hypothesis),
        metric,
        minSamplePerVariant: Math.max(
          5,
          num(exp.data.minSample, num(exp.data.minSamplePerVariant, 20)),
        ),
        definedVariants,
        discoveredOnly: false,
        recordedWinner: str(exp.data.winner) || undefined,
      }),
    );
  }

  // Also discover any experimentId recorded directly on message items by engage
  const extraExpIds = new Set<string>();
  for (const m of messages) {
    const eid = str(m.data.experimentId).trim();
    if (eid && !definedKeys.has(eid.toLowerCase())) {
      extraExpIds.add(eid);
    }
  }
  for (const eid of extraExpIds) {
    analyses.push(
      analyzeOne({
        id: eid,
        key: eid,
        title: `Message Experiment: ${eid}`,
        status: "active",
        channel: "mixed",
        hypothesis: "Detected automatically from engage message items.",
        metric: "reply_rate",
        minSamplePerVariant: 20,
        definedVariants: [],
        discoveredOnly: true,
      }),
    );
  }

  return analyses;
}

// ---------------------------------------------------------------------------
// 6. Historical Optimization & Predictive Recommendations (Sample Evidence Only)
// ---------------------------------------------------------------------------

export interface Recommendation {
  id: string;
  category:
    | "score_gate"
    | "channel_mix"
    | "loss_pattern"
    | "experiment"
    | "target_priority"
    | "knowledge_gap";
  title: string;
  recommendation: string;
  confidence: "insufficient_data" | "low" | "moderate" | "high";
  sampleSize: number;
  evidence: string[];
  limitations: string;
  suggestedAction?: {
    op?: AllowedDispatchOp;
    section: string;
    label: string;
    payload?: Record<string, unknown>;
    requiresAdmin?: boolean;
  };
}

export interface TargetPrediction {
  targetId: string;
  company: string;
  tier: "High" | "Medium" | "Watch";
  readinessIndex: number;
  cohortProbability: number | null;
  cohortCi: [number, number] | null;
  cohortSampleSize: number;
  evidence: string[];
  caveat: string;
}

export function computeHistoricalOptimization(ctx: Context, allItems: Item[]) {
  const idx = buildIndex(allItems);
  const messages = idx.byKind.get("message") ?? [];
  const deals = idx.byKind.get("deal") ?? [];
  const meetings = idx.byKind.get("meeting") ?? [];
  const experiments = analyzeExperiments(allItems);

  const recommendations: Recommendation[] = [];

  // 1. Score-band calibration from real stored scores & outcomes
  const bands = [
    { label: "85-100", min: 85, max: 100 },
    { label: "70-84", min: 70, max: 84 },
    { label: "50-69", min: 50, max: 69 },
    { label: "0-49", min: 0, max: 49 },
  ].map((b) => {
    let targets = 0;
    let replied = 0;
    let meetingsBooked = 0;
    let won = 0;
    let lost = 0;
    for (const [tid, sc] of idx.latestScoreByTarget) {
      if (sc.score < b.min || sc.score > b.max) continue;
      targets++;
      const tMsgs = idx.messagesByTarget.get(tid) ?? [];
      if (tMsgs.some((m) => m.status === "received")) replied++;
      if (
        (idx.meetingsByTarget.get(tid) ?? []).some(
          (mt) => mt.status !== "cancelled",
        )
      ) {
        meetingsBooked++;
      }
      const tDeals = idx.dealsByTarget.get(tid) ?? [];
      if (tDeals.some((d) => d.status === "won")) won++;
      if (tDeals.some((d) => d.status === "lost")) lost++;
    }
    const [ciLow, ciHigh] = wilsonInterval(replied, targets);
    return {
      ...b,
      targets,
      replied,
      meetingsBooked,
      won,
      lost,
      replyRate: targets > 0 ? Number((replied / targets).toFixed(4)) : null,
      ciLow,
      ciHigh,
    };
  });

  const totalScored = bands.reduce((acc, b) => acc + b.targets, 0);
  const highBand = bands[0].targets + bands[1].targets;
  const highReplied = bands[0].replied + bands[1].replied;
  const lowBand = bands[2].targets + bands[3].targets;
  const lowReplied = bands[2].replied + bands[3].replied;

  if (highBand >= 5 && lowBand >= 5) {
    const z = twoProportionZTest(highReplied, highBand, lowReplied, lowBand);
    const highRate = highReplied / highBand;
    const lowRate = lowReplied / lowBand;
    const conf =
      highBand + lowBand >= 30 && z.pValue < 0.05
        ? "high"
        : highBand + lowBand >= 15
          ? "moderate"
          : "low";
    recommendations.push({
      id: "opt:score-gate",
      category: "score_gate",
      title:
        highRate > lowRate
          ? "Score >= 70 targets show higher observed reply engagement"
          : "Current score threshold (>= 70) does not yet separate reply rates",
      recommendation:
        highRate > lowRate
          ? "Keep or tighten workflow outreach score gates at >= 70 to focus staff capacity on higher-converting targets."
          : "Audit discovery scoring criteria in Discovery before relying on a >= 70 gate.",
      confidence: conf,
      sampleSize: totalScored,
      evidence: [
        `Score 70–100: ${highReplied}/${highBand} replied (${(highRate * 100).toFixed(1)}%)`,
        `Score 0–69: ${lowReplied}/${lowBand} replied (${(lowRate * 100).toFixed(1)}%)`,
        `Two-proportion test p=${z.pValue}`,
      ],
      limitations:
        z.pValue >= 0.05
          ? "Difference is not yet statistically significant at p<0.05; treat as directional."
          : "Observational historical comparison; outreach timing and messaging can confound reply rates.",
    });
  } else {
    recommendations.push({
      id: "opt:score-gate-insufficient",
      category: "score_gate",
      title: "Score-gate calibration awaiting more scored target outcomes",
      recommendation:
        "Score remaining active targets and log replies before tuning automated score thresholds.",
      confidence: "insufficient_data",
      sampleSize: totalScored,
      evidence: [
        `Total scored targets: ${totalScored} (70–100: n=${highBand}; 0–69: n=${lowBand})`,
        "Need at least n=5 targets in both high (>=70) and low (<70) bands to compare.",
      ],
      limitations:
        "No threshold optimization claim is made until minimum sample coverage is reached.",
      suggestedAction: {
        section: "discover",
        label: "Open Discovery & Scoring",
      },
    });
  }

  // 2. Channel Performance (from sent/received messages)
  const channelMap = new Map<
    string,
    { channel: string; sent: number; replies: number; positive: number }
  >();
  const sentMessages = messages.filter((m) => m.status === "sent");
  const receivedMessages = messages.filter(
    (m) => m.status === "received" && !isNonHumanReply(str(m.data.intent)),
  );
  for (const s of sentMessages) {
    const ch = str(s.data.channel, "unspecified").toLowerCase();
    const row = channelMap.get(ch) ?? {
      channel: ch,
      sent: 0,
      replies: 0,
      positive: 0,
    };
    row.sent++;
    const matched = receivedMessages.filter(
      (r) =>
        r.createdAt >= s.createdAt &&
        ((s.targetId && r.targetId === s.targetId) ||
          (str(s.data.email) &&
            str(r.data.email).toLowerCase() === str(s.data.email).toLowerCase())),
    );
    if (matched.length > 0) {
      row.replies++;
      if (matched.some((r) => isPositiveIntent(str(r.data.intent)))) {
        row.positive++;
      }
    }
    channelMap.set(ch, row);
  }
  const channelPerformance = [...channelMap.values()]
    .map((c) => {
      const [ciLow, ciHigh] = wilsonInterval(c.replies, c.sent);
      return {
        ...c,
        replyRate: c.sent > 0 ? Number((c.replies / c.sent).toFixed(4)) : null,
        ciLow,
        ciHigh,
      };
    })
    .sort((a, b) => b.sent - a.sent);

  const comparableChannels = channelPerformance.filter((c) => c.sent >= 5);
  if (comparableChannels.length >= 2) {
    const sortedCh = [...comparableChannels].sort(
      (a, b) => (b.replyRate ?? 0) - (a.replyRate ?? 0),
    );
    const best = sortedCh[0];
    const second = sortedCh[1];
    const test = twoProportionZTest(
      best.replies,
      best.sent,
      second.replies,
      second.sent,
    );
    recommendations.push({
      id: "opt:channel-mix",
      category: "channel_mix",
      title: `Channel comparison: ${best.channel} vs ${second.channel}`,
      recommendation:
        test.pValue < 0.05
          ? `Prioritize ${best.channel} for initial outreach while keeping ${second.channel} for follow-ups.`
          : `Observed difference between ${best.channel} and ${second.channel} is not yet significant (p=${test.pValue}); keep testing both channels.`,
      confidence:
        test.pValue < 0.05 && best.sent + second.sent >= 30
          ? "high"
          : test.pValue < 0.05
            ? "moderate"
            : "low",
      sampleSize: best.sent + second.sent,
      evidence: [
        `${best.channel}: ${best.replies}/${best.sent} replies (${((best.replyRate ?? 0) * 100).toFixed(1)}%, 95% CI ${(best.ciLow * 100).toFixed(1)}–${(best.ciHigh * 100).toFixed(1)}%)`,
        `${second.channel}: ${second.replies}/${second.sent} replies (${((second.replyRate ?? 0) * 100).toFixed(1)}%, 95% CI ${(second.ciLow * 100).toFixed(1)}–${(second.ciHigh * 100).toFixed(1)}%)`,
        `p-value=${test.pValue}`,
      ],
      limitations:
        "Channel comparisons are observational unless randomly assigned via an active A/B experiment.",
    });
  }

  // 3. Deal Attribution & Loss Reasons
  const lostDeals = deals.filter((d) => d.status === "lost");
  const wonDeals = deals.filter((d) => d.status === "won");
  const lossCounts = new Map<string, number>();
  for (const d of lostDeals) {
    const reason = str(d.data.lossReason).trim();
    if (!reason) continue;
    lossCounts.set(reason, (lossCounts.get(reason) ?? 0) + 1);
  }
  const topLoss = [...lossCounts.entries()].sort((a, b) => b[1] - a[1]);
  if (topLoss.length > 0) {
    const [topReason, count] = topLoss[0];
    recommendations.push({
      id: "opt:loss-pattern",
      category: "loss_pattern",
      title: `Recurring loss reason: "${topReason}" (${count}/${lostDeals.length} lost deals)`,
      recommendation:
        "Add approved objection-handling context in Knowledge and update outreach/meeting prep to address this early.",
      confidence:
        lostDeals.length >= 10 ? "moderate" : lostDeals.length >= 3 ? "low" : "insufficient_data",
      sampleSize: lostDeals.length,
      evidence: topLoss
        .slice(0, 3)
        .map(([r, c]) => `"${r}": ${c}/${lostDeals.length} lost deal(s)`),
      limitations:
        lostDeals.length < 5
          ? `Small closed-lost sample (n=${lostDeals.length}); verify qualitatively before major positioning changes.`
          : "Based on recorded deal lossReason entries.",
      suggestedAction: { section: "knowledge", label: "Update Knowledge Base" },
    });
  }

  // 4. Experiment winners ready to promote
  for (const exp of experiments) {
    if (exp.verdict === "significant_winner" && exp.status === "active") {
      recommendations.push({
        id: `opt:exp:${exp.id}`,
        category: "experiment",
        title: `Experiment "${exp.title}" has a statistically significant winner (${exp.leadingVariantId})`,
        recommendation: `Review and conclude experiment "${exp.title}" and apply ${exp.leadingVariantId} messaging guidance across future drafts.`,
        confidence: "high",
        sampleSize: exp.variants.reduce((acc, v) => acc + v.sent, 0),
        evidence: [exp.summary],
        limitations:
          "Validate message quality and downstream deal conversion before retiring challenger variants.",
        suggestedAction: { section: "command", label: "Review Experiment" },
      });
    }
  }

  // 5. Knowledge readiness gap
  if (idx.approvedKnowledgeCount === 0) {
    recommendations.push({
      id: "opt:knowledge-gap",
      category: "knowledge_gap",
      title: "Approve client knowledge context before scaling drafts",
      recommendation:
        "Add and approve positioning, ICP proof points, and passport context so prompts reflect verified facts.",
      confidence: "high",
      sampleSize: 0,
      evidence: ["0 approved knowledge/passport items in store"],
      limitations: "Structural readiness check, not a statistical estimate.",
      suggestedAction: { section: "knowledge", label: "Open Knowledge" },
    });
  }

  // 6. Predictive Target Prioritization (strictly empirical cohort or explicit abstention)
  const closedDeals = wonDeals.length + lostDeals.length;
  const historicalContacted = new Set<string>();
  const historicalEngaged = new Set<string>();
  for (const s of sentMessages) {
    if (!s.targetId) continue;
    historicalContacted.add(s.targetId);
    const replied = receivedMessages.some(
      (r) => r.targetId === s.targetId && r.createdAt >= s.createdAt,
    );
    if (replied) historicalEngaged.add(s.targetId);
  }
  const hasEmpiricalCohort = historicalContacted.size >= 10;

  const targetPredictions: TargetPrediction[] = [];
  const nowMs = Date.now();
  for (const t of ctx.campaign.targets) {
    if (t.review === "Excluded") continue;
    const tDeals = idx.dealsByTarget.get(t.id) ?? [];
    if (tDeals.some((d) => d.status === "won" || d.status === "lost")) continue;

    const sc = idx.latestScoreByTarget.get(t.id);
    const sigs = idx.signalsByTarget.get(t.id) ?? [];
    const recentSigs = sigs.filter(
      (s) => nowMs - Date.parse(s.createdAt) <= 14 * 86400000,
    );
    const tMsgs = idx.messagesByTarget.get(t.id) ?? [];
    const posReplies = tMsgs.filter(
      (m) => m.status === "received" && isPositiveIntent(str(m.data.intent)),
    );
    const hasSchedMeeting = (idx.meetingsByTarget.get(t.id) ?? []).some(
      (mt) => mt.status === "scheduled" || mt.status === "held",
    );

    const evidence: string[] = [];
    let readiness = 0;
    if (sc) {
      readiness += Math.round(sc.score * 0.5);
      evidence.push(`Fit score: ${sc.score}/100`);
    } else {
      evidence.push("Fit score: unscored");
    }
    if (recentSigs.length > 0) {
      readiness += Math.min(20, recentSigs.length * 10);
      evidence.push(`${recentSigs.length} recent signal(s) in last 14d`);
    }
    if (posReplies.length > 0) {
      readiness += 25;
      evidence.push(`${posReplies.length} positive inbound reply(ies)`);
    }
    if (hasSchedMeeting) {
      readiness += 20;
      evidence.push("Meeting scheduled/held");
    }
    if (tDeals.length > 0) {
      readiness += 15;
      evidence.push(`Active deal stage: ${tDeals[0].status}`);
    }
    readiness = Math.min(100, readiness);

    // Empirical cohort probability ONLY when >= 10 historical outcomes in matching score band
    let cohortProbability: number | null = null;
    let cohortCi: [number, number] | null = null;
    let cohortSampleSize = 0;
    let caveat = `Historical contacted sample too small (n=${historicalContacted.size}, need >=10) for calibrated conversion probability — ranked by observed readiness evidence only.`;

    if (hasEmpiricalCohort) {
      const cohortHigh = (sc?.score ?? 0) >= 70;
      const cohortIds = [...historicalContacted].filter((tid) => {
        const sVal = idx.latestScoreByTarget.get(tid)?.score ?? 0;
        return cohortHigh ? sVal >= 70 : sVal < 70;
      });
      if (cohortIds.length >= 10) {
        const hits = cohortIds.filter((tid) =>
          historicalEngaged.has(tid),
        ).length;
        cohortSampleSize = cohortIds.length;
        cohortProbability = Number((hits / cohortSampleSize).toFixed(4));
        cohortCi = wilsonInterval(hits, cohortSampleSize);
        caveat = `Empirical reply rate from ${cohortSampleSize} historical ${cohortHigh ? "score>=70" : "score<70"} targets (95% Wilson CI ${(cohortCi[0] * 100).toFixed(1)}–${(cohortCi[1] * 100).toFixed(1)}%).`;
      } else {
        const hits = historicalEngaged.size;
        cohortSampleSize = historicalContacted.size;
        cohortProbability = Number((hits / cohortSampleSize).toFixed(4));
        cohortCi = wilsonInterval(hits, cohortSampleSize);
        caveat = `Client-wide historical reply base rate across n=${cohortSampleSize} contacted targets (score-band cohort had n=${cohortIds.length} < 10).`;
      }
    }

    const tier: "High" | "Medium" | "Watch" =
      readiness >= 65 ? "High" : readiness >= 35 ? "Medium" : "Watch";

    targetPredictions.push({
      targetId: t.id,
      company: t.company,
      tier,
      readinessIndex: readiness,
      cohortProbability,
      cohortCi,
      cohortSampleSize,
      evidence,
      caveat,
    });
  }

  targetPredictions.sort((a, b) => b.readinessIndex - a.readinessIndex);

  return {
    generatedAt: new Date().toISOString(),
    summaryCounts: {
      scoredTargets: totalScored,
      sentMessages: sentMessages.length,
      receivedMessages: receivedMessages.length,
      meetings: meetings.length,
      wonDeals: wonDeals.length,
      lostDeals: lostDeals.length,
      closedDeals,
    },
    scoreBands: bands,
    channelPerformance,
    topLossReasons: topLoss.slice(0, 5).map(([reason, count]) => ({
      reason,
      count,
      share:
        lostDeals.length > 0
          ? Number((count / lostDeals.length).toFixed(4))
          : 0,
    })),
    recommendations,
    targetPredictions: targetPredictions.slice(0, 15),
    experiments,
  };
}

// ---------------------------------------------------------------------------
// Section Handler: execute(ctx, action, payload)
// ---------------------------------------------------------------------------

const ackNotificationSchema = z.strictObject({
  fingerprint: z.string().trim().min(1).max(160),
  title: z.string().trim().min(1).max(180),
  status: z.enum(["acknowledged", "dismissed", "active"]),
});

const planSchema = z.strictObject({
  prompt: z.string().trim().min(3).max(1200),
  useAi: z.boolean().optional().default(false),
});

const executePlanSchema = z.strictObject({
  planId: z.string().trim().min(1).max(120),
  operationIds: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

const escalatePlanSchema = z.strictObject({
  planId: z.string().trim().min(1).max(120),
  operationId: z.string().trim().min(1).max(64),
  note: z.string().trim().max(400).optional().default(""),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
});

const toggleStatusSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  status: z.enum(["active", "paused"]),
});

const authorizeSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  authorized: z.boolean(),
});

const runWithDryRunSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  dryRun: z.boolean().optional().default(false),
});

const requestApprovalSchema = z.strictObject({
  title: z.string().trim().min(2).max(180),
  targetId: z.string().trim().max(120).optional().default(""),
  due: optionalDate.optional().default(""),
  note: z.string().trim().min(2).max(800),
  adminOnly: z.boolean().optional().default(false),
  operation: attachedOperationSchema.optional(),
});

const decideApprovalSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(600).optional().default(""),
  executeNow: z.boolean().optional().default(true),
});

const concludeExperimentSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  winner: z.string().trim().max(32).optional().default(""),
  notes: z.string().trim().max(800).optional().default(""),
  manualOverride: z.boolean().optional().default(false),
});

const quickTaskSchema = z.strictObject({
  title: z.string().trim().min(2).max(180),
  targetId: z.string().trim().max(120).optional().default(""),
  owner: z.enum(["staff", "client"]).default("staff"),
  due: optionalDate.optional().default(""),
  note: z.string().trim().max(800).optional().default(""),
});

const completeTaskSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  outcome: z.string().trim().max(600).optional().default(""),
});

function parseOrThrow<T>(schema: z.ZodType<T>, payload: unknown): T {
  const res = schema.safeParse(payload ?? {});
  if (!res.success) {
    const issue = res.error.issues[0];
    const loc = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `Invalid input (${loc}${issue?.message ?? "validation failed"}).`,
      400,
    );
  }
  return res.data;
}

function findItemOrThrow(clientId: string, kind: string, id: string): Item {
  const found = items(clientId, kind).find((it) => it.id === id);
  if (!found) {
    throw new Problem(`${kind} "${id}" was not found for this client.`, 404);
  }
  return found;
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "briefing": {
      const all = items(clientId);
      return {
        briefing: computeDailyBriefing(ctx, all),
        analytics: computeHistoricalOptimization(ctx, all),
      };
    }

    case "analyze": {
      const all = items(clientId);
      return computeHistoricalOptimization(ctx, all);
    }

    case "ack_notification": {
      const data = parseOrThrow(ackNotificationSchema, payload);
      const existing = items(clientId, "notification").find(
        (n) => str(n.data.fingerprint) === data.fingerprint,
      );
      if (data.status === "active") {
        if (existing) remove(clientId, "notification", existing.id);
        audit(clientId, ctx.actor, "command:notification:restore");
        return { ok: true };
      }
      const saved = put(
        clientId,
        {
          kind: "notification",
          title: data.title,
          status: data.status,
          targetId: "",
          data: {
            fingerprint: data.fingerprint,
            updatedBy: ctx.actor,
            updatedAt: new Date().toISOString(),
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, `command:notification:${data.status}`);
      return { notification: saved };
    }

    case "plan": {
      const data = parseOrThrow(planSchema, payload);
      const plan = await translateCommandToPlan(ctx, data.prompt, data.useAi);
      return { plan };
    }

    case "execute_plan": {
      const data = parseOrThrow(executePlanSchema, payload);
      const planItem = findItemOrThrow(clientId, "command_plan", data.planId);
      if (planItem.status === "dismissed") {
        throw new Problem("This command plan has been dismissed.", 400);
      }
      const rawOps = Array.isArray(planItem.data.operations)
        ? (planItem.data.operations as PlannedOperation[])
        : [];
      const selectedIds = data.operationIds ? new Set(data.operationIds) : null;

      let executed = 0;
      let failed = 0;
      let awaitingAdmin = 0;

      const updatedOps: PlannedOperation[] = [];
      for (const op of rawOps) {
        if (
          op.status === "executed" ||
          (selectedIds && !selectedIds.has(op.id))
        ) {
          updatedOps.push(op);
          continue;
        }
        // If caller specifically selected an admin-only operation as a manager, reject explicitly with 403
        if (
          selectedIds &&
          selectedIds.has(op.id) &&
          op.kind === "dispatch" &&
          op.op &&
          isAdminOnlyOp(op.op) &&
          ctx.role !== "admin"
        ) {
          throw new Problem(
            `Administrator access is required to execute ${op.op}. Use "Request Admin Approval" instead.`,
            403,
          );
        }
        const outcome = await executePlanOperation(ctx, op);
        if (outcome.status === "executed") executed++;
        else if (outcome.status === "awaiting_admin") awaitingAdmin++;
        else failed++;
        updatedOps.push({
          ...op,
          status: outcome.status,
          resultSummary: outcome.summary,
          error: outcome.error,
        });
      }

      const allDone = updatedOps.every(
        (o) => o.status === "executed" || o.status === "skipped",
      );
      const updatedPlan = put(
        clientId,
        {
          kind: "command_plan",
          title: planItem.title,
          status: allDone
            ? "executed"
            : awaitingAdmin > 0
              ? "awaiting_admin"
              : "pending_review",
          targetId: planItem.targetId,
          due: planItem.due,
          data: {
            ...planItem.data,
            operations: updatedOps,
            lastExecutedBy: ctx.actor,
            lastExecutedAt: new Date().toISOString(),
          },
        },
        planItem.id,
      );
      audit(clientId, ctx.actor, "command:execute_plan");
      return { plan: updatedPlan, executed, failed, awaitingAdmin };
    }

    case "escalate_plan": {
      const data = parseOrThrow(escalatePlanSchema, payload);
      const planItem = findItemOrThrow(clientId, "command_plan", data.planId);
      const rawOps = Array.isArray(planItem.data.operations)
        ? (planItem.data.operations as PlannedOperation[])
        : [];
      const op = rawOps.find((o) => o.id === data.operationId);
      if (!op || op.kind !== "dispatch" || !op.op) {
        throw new Problem("Selected plan operation cannot be escalated.", 400);
      }
      const validatedPayload = validateDispatchPayload(ctx, op.op, op.payload);
      const adminOnly = isAdminOnlyOp(op.op);
      const approval = put(clientId, {
        kind: "approval",
        title: `${adminOnly ? "Admin Approval" : "Approval"}: ${op.label}`,
        status: "pending",
        targetId: op.targetId,
        data: {
          internal: true,
          note:
            data.note ||
            `Escalated from command plan "${planItem.title}": ${op.rationale}`,
          adminOnly,
          source: "command_plan",
          planId: planItem.id,
          operationId: op.id,
          operation: { op: op.op, payload: validatedPayload },
          requestedBy: ctx.actor,
        },
      });
      audit(clientId, ctx.actor, "command:escalate_plan");
      return { approval };
    }

    case "dismiss_plan": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      const planItem = findItemOrThrow(clientId, "command_plan", id);
      const updated = put(
        clientId,
        {
          kind: "command_plan",
          title: planItem.title,
          status: "dismissed",
          targetId: planItem.targetId,
          due: planItem.due,
          data: {
            ...planItem.data,
            dismissedBy: ctx.actor,
            dismissedAt: new Date().toISOString(),
          },
        },
        planItem.id,
      );
      audit(clientId, ctx.actor, "command:dismiss_plan");
      return { plan: updated };
    }

    case "save_workflow": {
      const data = parseOrThrow(saveWorkflowSchema, payload);
      if (
        ctx.service.mode === "managed" &&
        data.steps.some(
          (s) => s.kind === "create_task" && s.taskOwner === "client",
        )
      ) {
        throw new Problem(
          "Managed clients cannot be assigned tasks. Set task owner to staff or switch client to Assisted mode.",
          400,
        );
      }
      for (const s of data.steps) {
        if (s.kind === "dispatch" && !s.op) {
          throw new Problem("Dispatch workflow steps require an allowlisted operation.", 400);
        }
      }

      const existing = data.id
        ? findItemOrThrow(clientId, "workflow", data.id)
        : undefined;
      if (existing && bool(existing.data.adminAuthorized) && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can modify an admin-authorized workflow.",
          403,
        );
      }

      const hasAdmin = data.steps.some(
        (s) => s.kind === "dispatch" && s.op !== undefined && isAdminOnlyOp(s.op),
      );
      const adminAuthorized = hasAdmin
        ? ctx.role === "admin"
        : ctx.role === "admin" && bool(existing?.data.adminAuthorized);

      if (
        data.status === "active" &&
        hasAdmin &&
        !adminAuthorized &&
        data.trigger.intervalMinutes > 0
      ) {
        throw new Problem(
          "Scheduled workflows with paid/admin-only operations require administrator authorization before activation.",
          403,
        );
      }

      const nextRunAt =
        data.status === "active" && data.trigger.intervalMinutes > 0
          ? new Date(
              Date.now() + data.trigger.intervalMinutes * 60000,
            ).toISOString()
          : "";

      const saved = put(
        clientId,
        {
          kind: "workflow",
          title: data.title,
          status: data.status,
          targetId: "",
          data: {
            description: data.description,
            trigger: data.trigger,
            gates: data.gates,
            steps: data.steps,
            maxTargetsPerRun: data.maxTargetsPerRun,
            cooldownMinutes: data.cooldownMinutes,
            ownerRole: ctx.role,
            createdBy: existing ? str(existing.data.createdBy, ctx.actor) : ctx.actor,
            updatedBy: ctx.actor,
            adminAuthorized,
            adminAuthorizedBy: adminAuthorized ? ctx.actor : "",
            lastRunAt: existing ? str(existing.data.lastRunAt) : "",
            nextRunAt,
            runCount: existing ? num(existing.data.runCount, 0) : 0,
            targetCooldowns: existing ? asRecord(existing.data.targetCooldowns) : {},
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "command:save_workflow");
      return { workflow: saved };
    }

    case "toggle_workflow": {
      const data = parseOrThrow(toggleStatusSchema, payload);
      const wfItem = findItemOrThrow(clientId, "workflow", data.id);
      const wf = parseWorkflowData(wfItem);
      if (!wf) throw new Problem("Workflow configuration is invalid.", 400);
      if (wf.adminAuthorized && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can change status of an admin-authorized workflow.",
          403,
        );
      }
      if (
        data.status === "active" &&
        wf.steps.some(
          (s) =>
            s.kind === "dispatch" && s.op !== undefined && isAdminOnlyOp(s.op),
        ) &&
        !wf.adminAuthorized &&
        ctx.role !== "admin"
      ) {
        throw new Problem(
          "Administrator authorization is required before activating a workflow containing admin-only operations.",
          403,
        );
      }
      const nextRunAt =
        data.status === "active" && wf.trigger.intervalMinutes > 0
          ? new Date(
              Date.now() + wf.trigger.intervalMinutes * 60000,
            ).toISOString()
          : "";
      const updated = put(
        clientId,
        {
          kind: "workflow",
          title: wfItem.title,
          status: data.status,
          targetId: wfItem.targetId,
          due: wfItem.due,
          data: { ...wfItem.data, nextRunAt, updatedBy: ctx.actor },
        },
        wfItem.id,
      );
      audit(clientId, ctx.actor, `command:workflow:${data.status}`);
      return { workflow: updated };
    }

    case "authorize_workflow": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator access is required to authorize workflows for paid/admin operations.",
          403,
        );
      }
      const data = parseOrThrow(authorizeSchema, payload);
      const wfItem = findItemOrThrow(clientId, "workflow", data.id);
      const updated = put(
        clientId,
        {
          kind: "workflow",
          title: wfItem.title,
          status: wfItem.status,
          targetId: wfItem.targetId,
          due: wfItem.due,
          data: {
            ...wfItem.data,
            adminAuthorized: data.authorized,
            adminAuthorizedBy: data.authorized ? ctx.actor : "",
          },
        },
        wfItem.id,
      );
      audit(
        clientId,
        ctx.actor,
        data.authorized
          ? "command:workflow:authorize"
          : "command:workflow:revoke_auth",
      );
      return { workflow: updated };
    }

    case "run_workflow": {
      const data = parseOrThrow(runWithDryRunSchema, payload);
      const wfItem = findItemOrThrow(clientId, "workflow", data.id);
      const wf = parseWorkflowData(wfItem);
      if (!wf) throw new Problem("Workflow configuration is invalid.", 400);
      return await runWorkflowInternal(ctx, wfItem, wf, data.dryRun, false);
    }

    case "delete_workflow": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      const wfItem = findItemOrThrow(clientId, "workflow", id);
      if (bool(wfItem.data.adminAuthorized) && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can delete an admin-authorized workflow.",
          403,
        );
      }
      remove(clientId, "workflow", id);
      audit(clientId, ctx.actor, "command:delete_workflow");
      return { ok: true };
    }

    case "save_agent": {
      const data = parseOrThrow(saveAgentSchema, payload);
      const existing = data.id
        ? findItemOrThrow(clientId, "agent", data.id)
        : undefined;
      if (existing && bool(existing.data.adminAuthorized) && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can modify an admin-authorized agent.",
          403,
        );
      }
      const hasAdmin = data.allowedOps.some((op) => isAdminOnlyOp(op));
      const adminAuthorized = hasAdmin
        ? ctx.role === "admin"
        : ctx.role === "admin" && bool(existing?.data.adminAuthorized);
      if (
        data.status === "active" &&
        hasAdmin &&
        !adminAuthorized &&
        data.scheduleMinutes > 0
      ) {
        throw new Problem(
          "Scheduled agents with admin-only operations require administrator authorization before activation.",
          403,
        );
      }
      const nextRunAt =
        data.status === "active" && data.scheduleMinutes > 0
          ? new Date(Date.now() + data.scheduleMinutes * 60000).toISOString()
          : "";
      const saved = put(
        clientId,
        {
          kind: "agent",
          title: data.title,
          status: data.status,
          targetId: "",
          data: {
            roleTitle: data.roleTitle,
            specialty: data.specialty,
            instructions: data.instructions,
            allowedOps: [...new Set(data.allowedOps)],
            maxActionsPerRun: data.maxActionsPerRun,
            maxActionsPerDay: data.maxActionsPerDay,
            requireApproval: data.requireApproval,
            scheduleMinutes: data.scheduleMinutes,
            minScoreGate: data.minScoreGate,
            ownerRole: ctx.role,
            adminAuthorized,
            adminAuthorizedBy: adminAuthorized ? ctx.actor : "",
            actionsToday: existing ? num(existing.data.actionsToday, 0) : 0,
            actionsDate: existing ? str(existing.data.actionsDate, isoDateUtc()) : isoDateUtc(),
            totalActions: existing ? num(existing.data.totalActions, 0) : 0,
            lastRunAt: existing ? str(existing.data.lastRunAt) : "",
            nextRunAt,
            lastSummary: existing ? str(existing.data.lastSummary) : "",
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "command:save_agent");
      return { agent: saved };
    }

    case "toggle_agent": {
      const data = parseOrThrow(toggleStatusSchema, payload);
      const agentItem = findItemOrThrow(clientId, "agent", data.id);
      const agent = parseAgentData(agentItem);
      if (!agent) throw new Problem("Agent configuration is invalid.", 400);
      if (agent.adminAuthorized && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can modify an admin-authorized agent.",
          403,
        );
      }
      if (
        data.status === "active" &&
        agent.allowedOps.some((op) => isAdminOnlyOp(op)) &&
        !agent.adminAuthorized &&
        ctx.role !== "admin"
      ) {
        throw new Problem(
          "Administrator authorization is required to activate an agent with admin-only operations.",
          403,
        );
      }
      const nextRunAt =
        data.status === "active" && agent.scheduleMinutes > 0
          ? new Date(Date.now() + agent.scheduleMinutes * 60000).toISOString()
          : "";
      const updated = put(
        clientId,
        {
          kind: "agent",
          title: agentItem.title,
          status: data.status,
          targetId: agentItem.targetId,
          due: agentItem.due,
          data: { ...agentItem.data, nextRunAt },
        },
        agentItem.id,
      );
      audit(clientId, ctx.actor, `command:agent:${data.status}`);
      return { agent: updated };
    }

    case "authorize_agent": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator access is required to authorize agents.",
          403,
        );
      }
      const data = parseOrThrow(authorizeSchema, payload);
      const agentItem = findItemOrThrow(clientId, "agent", data.id);
      const updated = put(
        clientId,
        {
          kind: "agent",
          title: agentItem.title,
          status: agentItem.status,
          targetId: agentItem.targetId,
          due: agentItem.due,
          data: {
            ...agentItem.data,
            adminAuthorized: data.authorized,
            adminAuthorizedBy: data.authorized ? ctx.actor : "",
          },
        },
        agentItem.id,
      );
      audit(
        clientId,
        ctx.actor,
        data.authorized ? "command:agent:authorize" : "command:agent:revoke_auth",
      );
      return { agent: updated };
    }

    case "run_agent": {
      const data = parseOrThrow(runWithDryRunSchema, payload);
      const agentItem = findItemOrThrow(clientId, "agent", data.id);
      const agent = parseAgentData(agentItem);
      if (!agent) throw new Problem("Agent configuration is invalid.", 400);
      return await runAgentInternal(ctx, agentItem, agent, data.dryRun, false);
    }

    case "delete_agent": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      const agentItem = findItemOrThrow(clientId, "agent", id);
      if (bool(agentItem.data.adminAuthorized) && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can delete an admin-authorized agent.",
          403,
        );
      }
      remove(clientId, "agent", id);
      audit(clientId, ctx.actor, "command:delete_agent");
      return { ok: true };
    }

    case "request_approval": {
      const data = parseOrThrow(requestApprovalSchema, payload);
      assertValidReferenceTarget(ctx, data.targetId);
      let validatedOperation: AttachedOperation | undefined;
      let adminOnly = data.adminOnly;
      if (data.operation) {
        const cleanPayload = validateDispatchPayload(
          ctx,
          data.operation.op,
          data.operation.payload,
        );
        validatedOperation = { op: data.operation.op, payload: cleanPayload };
        if (isAdminOnlyOp(data.operation.op)) adminOnly = true;
      }
      const approval = put(clientId, {
        kind: "approval",
        title: data.title,
        status: "pending",
        targetId: data.targetId,
        due: data.due,
        data: {
          internal: true,
          note: data.note,
          adminOnly,
          requestedBy: ctx.actor,
          source: "manual",
          ...(validatedOperation ? { operation: validatedOperation } : {}),
        },
      });
      audit(clientId, ctx.actor, "command:request_approval");
      return { approval };
    }

    case "decide_approval": {
      const data = parseOrThrow(decideApprovalSchema, payload);
      const approval = findItemOrThrow(clientId, "approval", data.id);
      if (!bool(approval.data.internal)) {
        throw new Problem(
          "Client-facing approvals must be decided through Delivery or the client portal, not Command.",
          403,
        );
      }
      if (approval.status !== "pending") {
        throw new Problem(
          `Approval is already ${approval.status}.`,
          400,
        );
      }

      const rawOp = approval.data.operation;
      const parsedOp = rawOp
        ? attachedOperationSchema.safeParse(rawOp)
        : null;
      const opRequiresAdmin =
        bool(approval.data.adminOnly) ||
        (parsedOp?.success === true && isAdminOnlyOp(parsedOp.data.op));

      if (data.decision === "approved" && opRequiresAdmin && ctx.role !== "admin") {
        throw new Problem(
          "Administrator access is required to approve this request.",
          403,
        );
      }

      let executionStatus: string | undefined;
      let executionError: string | undefined;

      if (
        data.decision === "approved" &&
        data.executeNow &&
        parsedOp?.success
      ) {
        try {
          await dispatchAllowlisted(
            ctx,
            parsedOp.data.op,
            parsedOp.data.payload,
          );
          executionStatus = "executed";
        } catch (err) {
          executionStatus = "failed";
          executionError = safeErrorMessage(err);
        }
      }

      const updated = put(
        clientId,
        {
          kind: "approval",
          title: approval.title,
          status: data.decision,
          targetId: approval.targetId,
          due: approval.due,
          data: {
            ...approval.data,
            reason: data.reason || str(approval.data.reason),
            decidedBy: ctx.actor,
            decidedByRole: ctx.role,
            decidedAt: new Date().toISOString(),
            ...(executionStatus
              ? {
                  executedAt: new Date().toISOString(),
                  executionStatus,
                  ...(executionError ? { executionError } : {}),
                }
              : {}),
          },
        },
        approval.id,
      );

      // If linked to a command plan operation, reflect decision
      const planId = str(approval.data.planId);
      const opId = str(approval.data.operationId);
      if (planId && opId) {
        const plan = items(clientId, "command_plan").find((p) => p.id === planId);
        if (plan && Array.isArray(plan.data.operations)) {
          const ops = (plan.data.operations as PlannedOperation[]).map((o) =>
            o.id === opId
              ? {
                  ...o,
                  status:
                    data.decision === "rejected"
                      ? ("skipped" as const)
                      : executionStatus === "executed"
                        ? ("executed" as const)
                        : executionStatus === "failed"
                          ? ("failed" as const)
                          : o.status,
                  error: executionError,
                }
              : o,
          );
          put(
            clientId,
            {
              kind: "command_plan",
              title: plan.title,
              status: ops.every(
                (o) => o.status === "executed" || o.status === "skipped",
              )
                ? "executed"
                : plan.status,
              targetId: plan.targetId,
              due: plan.due,
              data: { ...plan.data, operations: ops },
            },
            plan.id,
          );
        }
      }

      audit(clientId, ctx.actor, `command:approval:${data.decision}`);
      return { approval: updated, executionStatus, executionError };
    }

    case "save_experiment": {
      const data = parseOrThrow(saveExperimentSchema, payload);
      const uniqueIds = new Set(data.variants.map((v) => v.id.toLowerCase()));
      if (uniqueIds.size !== data.variants.length) {
        throw new Problem("Each experiment variant must have a unique ID.", 400);
      }
      const existing = data.id
        ? findItemOrThrow(clientId, "experiment", data.id)
        : undefined;
      const saved = put(
        clientId,
        {
          kind: "experiment",
          title: data.title,
          status: data.status,
          targetId: "",
          data: {
            ...(existing?.data ?? {}),
            key: data.key || str(existing?.data.key),
            channel: data.channel,
            hypothesis: data.hypothesis,
            metric: data.metric,
            minSample: data.minSample ?? data.minSamplePerVariant ?? 20,
            minSamplePerVariant: data.minSample ?? data.minSamplePerVariant ?? 20,
            variants: data.variants,
            notes: data.notes,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "command:save_experiment");
      return { experiment: saved };
    }

    case "conclude_experiment": {
      const data = parseOrThrow(concludeExperimentSchema, payload);
      const exp = findItemOrThrow(clientId, "experiment", data.id);
      const analyses = analyzeExperiments(items(clientId));
      const analysis = analyses.find((a) => a.id === exp.id);

      let statisticallyVerified = false;
      if (data.winner) {
        const validVariant = analysis?.variants.some(
          (v) => v.id.toLowerCase() === data.winner.toLowerCase(),
        );
        if (!validVariant) {
          throw new Problem(
            `Winner "${data.winner}" is not a variant in this experiment.`,
            400,
          );
        }
        if (
          analysis?.verdict === "significant_winner" &&
          analysis.leadingVariantId?.toLowerCase() === data.winner.toLowerCase()
        ) {
          statisticallyVerified = true;
        } else if (!data.manualOverride || data.notes.length < 10) {
          throw new Problem(
            "Cannot declare a winner without statistical significance (p<0.05 and minimum sample size). Either stop without a winner or check manual override with a >=10-character rationale.",
            400,
          );
        }
      }

      const updated = put(
        clientId,
        {
          kind: "experiment",
          title: exp.title,
          status: "completed",
          targetId: exp.targetId,
          due: exp.due,
          data: {
            ...exp.data,
            winner: data.winner,
            statisticallyVerified,
            concludedAt: new Date().toISOString(),
            concludedBy: ctx.actor,
            notes: data.notes || str(exp.data.notes),
            finalSummary: analysis?.summary ?? "",
          },
        },
        exp.id,
      );
      audit(clientId, ctx.actor, "command:conclude_experiment");
      return { experiment: updated, analysis };
    }

    case "delete_experiment": {
      const { id } = parseOrThrow(idOnlySchema, payload);
      findItemOrThrow(clientId, "experiment", id);
      remove(clientId, "experiment", id);
      audit(clientId, ctx.actor, "command:delete_experiment");
      return { ok: true };
    }

    case "quick_task": {
      const data = parseOrThrow(quickTaskSchema, payload);
      if (data.owner === "client" && ctx.service.mode === "managed") {
        throw new Problem(
          "Managed clients cannot be assigned tasks. Use staff owner or Assisted mode.",
          400,
        );
      }
      assertValidReferenceTarget(ctx, data.targetId);
      const task = put(clientId, {
        kind: "task",
        title: data.title,
        status: "open",
        targetId: data.targetId,
        due: data.due,
        data: { owner: data.owner, note: data.note, createdBy: ctx.actor },
      });
      audit(clientId, ctx.actor, "command:quick_task");
      return { task };
    }

    case "complete_task": {
      const data = parseOrThrow(completeTaskSchema, payload);
      const task = findItemOrThrow(clientId, "task", data.id);
      const updated = put(
        clientId,
        {
          kind: "task",
          title: task.title,
          status: "done",
          targetId: task.targetId,
          due: task.due,
          data: {
            ...task.data,
            outcome: data.outcome || str(task.data.outcome),
            completedBy: ctx.actor,
            completedAt: new Date().toISOString(),
          },
        },
        task.id,
      );
      audit(clientId, ctx.actor, "command:complete_task");
      return { task: updated };
    }

    default:
      throw new Problem(`Unknown command action "${action}".`, 400);
  }
}

// ---------------------------------------------------------------------------
// Worker Tick: Scheduled Workflows & Bounded Agents Only (Zero Cost by Default)
// ---------------------------------------------------------------------------

export async function tick(ctx: Context): Promise<void> {
  const clientId = ctx.campaign.id;
  const nowMs = Date.now();

  const workflows = items(clientId, "workflow");
  const agents = items(clientId, "agent");

  // Fast exit: zero work and zero cost if nothing active is scheduled
  const dueWorkflows = workflows.filter((w) => {
    if (w.status !== "active") return false;
    const parsed = parseWorkflowData(w);
    if (!parsed || parsed.trigger.intervalMinutes <= 0) return false;
    return !parsed.nextRunAt || Date.parse(parsed.nextRunAt) <= nowMs;
  });

  const dueAgents = agents.filter((a) => {
    if (a.status !== "active") return false;
    const parsed = parseAgentData(a);
    if (!parsed || parsed.scheduleMinutes <= 0) return false;
    return !parsed.nextRunAt || Date.parse(parsed.nextRunAt) <= nowMs;
  });

  if (dueWorkflows.length === 0 && dueAgents.length === 0) return;

  for (const wfItem of dueWorkflows) {
    const wf = parseWorkflowData(wfItem);
    if (!wf) continue;
    try {
      await runWorkflowInternal(ctx, wfItem, wf, false, true);
    } catch (err) {
      // Never allow one broken workflow to stop other scheduled work; sanitize errors
      put(
        clientId,
        {
          kind: "workflow",
          title: wfItem.title,
          status: wfItem.status,
          targetId: wfItem.targetId,
          due: wfItem.due,
          data: {
            ...wfItem.data,
            lastRunAt: new Date().toISOString(),
            nextRunAt: new Date(
              nowMs + wf.trigger.intervalMinutes * 60000,
            ).toISOString(),
          },
        },
        wfItem.id,
      );
      put(clientId, {
        kind: "workflow_run",
        title: `Workflow: ${wfItem.title}`,
        status: "failed",
        targetId: "",
        data: {
          source: "workflow",
          workflowId: wfItem.id,
          actor: "system",
          summary: safeErrorMessage(err),
        },
      });
    }
  }

  for (const agentItem of dueAgents) {
    const agent = parseAgentData(agentItem);
    if (!agent) continue;
    try {
      await runAgentInternal(ctx, agentItem, agent, false, true);
    } catch (err) {
      put(
        clientId,
        {
          kind: "agent",
          title: agentItem.title,
          status: agentItem.status,
          targetId: agentItem.targetId,
          due: agentItem.due,
          data: {
            ...agentItem.data,
            lastRunAt: new Date().toISOString(),
            nextRunAt: new Date(
              nowMs + agent.scheduleMinutes * 60000,
            ).toISOString(),
            lastSummary: safeErrorMessage(err),
          },
        },
        agentItem.id,
      );
      put(clientId, {
        kind: "workflow_run",
        title: `Agent: ${agentItem.title}`,
        status: "failed",
        targetId: "",
        data: {
          source: "agent",
          agentId: agentItem.id,
          actor: "system",
          summary: safeErrorMessage(err),
        },
      });
    }
  }
}
