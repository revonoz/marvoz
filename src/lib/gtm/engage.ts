import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { generate } from "../gemini";
import {
  campaignDisplayName,
  matchesExclusion,
  qualified,
  type Campaign,
  type Target,
} from "../sales/campaign";
import {
  claimDispatchSlot,
  claimInboundDedupe,
  deleteSuppressionById,
  extractEmailDomain,
  findDispatchByReference,
  findMatchingSuppression,
  finalizeDispatchSlot,
  getMailboxUsageStats,
  getSuppressionById,
  isInboundAlreadyIngested,
  listSuppressionsForClient,
  markDispatchBouncedByProviderOrMessage,
  normalizeEmail,
  normalizePhone,
  stopActiveEnrollmentsForSuppression,
  SUPPRESSION_KINDS,
  SUPPRESSION_REASONS,
  SUPPRESSION_SCOPES,
  upsertSuppression,
  type MailboxUsageStats,
  type SuppressionKind,
  type SuppressionReason,
  type SuppressionScope,
} from "./engageDb";
import {
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  ProviderCallError,
  sendGmailMessage,
  sendMicrosoft365Message,
  sendWhatsAppMessage,
  syncGmailInbound,
  syncMicrosoft365Inbound,
  verifyUnsubscribeToken,
  type InboundProviderMessage,
} from "./engageProviders";
import {
  ENGAGE_PROVIDERS,
  getCredentialStatus,
  redactSecrets,
  resolveProviderCredentials,
  saveClientProviderCredentials,
  validateCredentials,
  type EngageProvider,
} from "./engageVault";
import { knowledgeFor } from "./knowledge";
import type { Context, Item } from "./model";
import {
  Problem,
  audit,
  items,
  put,
  readCampaign,
  remove,
  updateCampaign,
} from "./store";

// =============================================================================
// Shared Engage Vocabulary & Constants
// =============================================================================

export const ENGAGE_CHANNELS = ["email", "whatsapp", "linkedin", "phone"] as const;
export type EngageChannel = (typeof ENGAGE_CHANNELS)[number];

export const MESSAGE_TYPES = ["outreach", "introduction"] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const INBOUND_INTENTS = [
  "positive",
  "meeting",
  "referral",
  "question",
  "objection",
  "not_now",
  "unsubscribe",
  "bounce",
  "ooo",
  "neutral",
] as const;
export type InboundIntent = (typeof INBOUND_INTENTS)[number];

const POSITIVE_INTENT_MAP: Record<string, true> = {
  positive: true,
  meeting: true,
  referral: true,
  question: true,
};

const DEFAULT_APPROVAL_TTL_DAYS = 14;
const MAX_APPROVAL_TTL_DAYS = 30;
const MIN_HEALTH_SAMPLE = 10;
const SYNC_COOLDOWN_MS = 55_000;
const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

// =============================================================================
// Validation & Placeholder / Hash / Schedule Helpers
// =============================================================================

const scheduleSchema = z
  .strictObject({
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "Invalid IANA timezone."),
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    blackoutDates: z.array(z.iso.date()).max(60).optional().default([]),
  })
  .refine((s) => s.endHour > s.startHour, {
    message: "Schedule end hour must be later than start hour.",
  });

export type EngageSchedule = z.infer<typeof scheduleSchema>;

const DEFAULT_SCHEDULE: EngageSchedule = {
  timezone: "UTC",
  days: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  blackoutDates: [],
};

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function findPlaceholders(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const patterns = [
    /\[[^\]\r\n]{1,80}\]/g,
    /\{\{[^}\r\n]{1,80}\}\}/g,
    /<(?!(?:https?:\/\/|mailto:))[A-Za-z_][A-Za-z0-9_\s-]{1,48}>/g,
    /\b(?:TBD|TODO|FIXME|INSERT_[A-Z0-9_]+|PLACEHOLDER)\b/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      found.add(m[0]);
    }
  }
  return Array.from(found);
}

function assertNoPlaceholders(fields: Array<{ label: string; value: string }>): void {
  const issues: string[] = [];
  for (const f of fields) {
    const found = findPlaceholders(f.value);
    if (found.length > 0) {
      issues.push(`${f.label}: ${found.slice(0, 4).join(", ")}`);
    }
  }
  if (issues.length > 0) {
    throw new Problem(
      "Unresolved placeholder copy detected and rejected (" +
        issues.join("; ") +
        "). Replace all placeholders with verified details before approving or sending.",
      400,
    );
  }
}

export function computeCopyHash(input: {
  channel: string;
  messageType: string;
  subject: string;
  body: string;
  templateName?: string;
  templateLanguage?: string;
}): string {
  const normalized = JSON.stringify([
    input.channel.trim().toLowerCase(),
    input.messageType.trim().toLowerCase(),
    input.subject.trim(),
    input.body.trim(),
    (input.templateName || "").trim(),
    (input.templateLanguage || "").trim(),
  ]);
  return createHash("sha256").update(normalized).digest("hex");
}

type SequenceStep = {
  stepIndex: number;
  delayDays: number;
  channel: EngageChannel;
  subject: string;
  body: string;
  templateName?: string;
  templateLanguage?: string;
  taskOwner?: "staff" | "client";
};

function computeSequenceHash(
  messageType: MessageType,
  steps: SequenceStep[],
): string {
  const normalized = JSON.stringify({
    messageType,
    steps: steps.map((s) => ({
      stepIndex: s.stepIndex,
      delayDays: s.delayDays,
      channel: s.channel,
      subject: s.subject.trim(),
      body: s.body.trim(),
      templateName: (s.templateName || "").trim(),
      templateLanguage: (s.templateLanguage || "").trim(),
      taskOwner: s.taskOwner || "staff",
    })),
  });
  return createHash("sha256").update(normalized).digest("hex");
}

function parseScheduleFromData(raw: unknown): EngageSchedule {
  const parsed = scheduleSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_SCHEDULE;
}

function getLocalClock(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const hourNum = Number(map.hour || "0") % 24;
  const dayIndex = WEEKDAY_INDEX[map.weekday || "Mon"] ?? 1;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  return { dayIndex, hourNum, dateStr };
}

export function isWithinSchedule(
  schedule: EngageSchedule,
  now = new Date(),
): boolean {
  const { dayIndex, hourNum, dateStr } = getLocalClock(now, schedule.timezone);
  if (schedule.blackoutDates?.includes(dateStr)) return false;
  if (!schedule.days.includes(dayIndex)) return false;
  return hourNum >= schedule.startHour && hourNum < schedule.endHour;
}

function nextScheduledIso(
  base: Date,
  delayDays: number,
  schedule: EngageSchedule,
): string {
  const startMs = base.getTime() + Math.max(0, delayDays) * 24 * 60 * 60 * 1000;
  // Probe hour-by-hour up to 14 days ahead to find the earliest valid window.
  for (let h = 0; h < 24 * 14; h++) {
    const candidate = new Date(startMs + h * 60 * 60 * 1000);
    if (isWithinSchedule(schedule, candidate)) {
      return candidate.toISOString();
    }
  }
  return new Date(startMs).toISOString();
}

function effectiveDailyLimit(mailboxData: Record<string, unknown>, nowMs: number): number {
  const configured = Math.max(1, Math.min(200, Number(mailboxData.dailyLimit || 25)));
  if (mailboxData.warmupEnabled !== true) return configured;
  const startStr =
    typeof mailboxData.warmupStartDate === "string" && mailboxData.warmupStartDate
      ? mailboxData.warmupStartDate
      : "";
  if (!startStr) return configured;
  const startMs = Date.parse(startStr);
  if (!Number.isFinite(startMs)) return configured;
  const daysElapsed = Math.max(0, Math.floor((nowMs - startMs) / (24 * 60 * 60 * 1000)));
  const step = Math.max(1, Math.min(25, Number(mailboxData.warmupStepPerDay || 5)));
  const ramped = step * (daysElapsed + 1);
  return Math.min(configured, Math.max(step, ramped));
}

function isLiveSendKillSwitchEnabled(): boolean {
  const raw = (process.env.MARVOZ_ENGAGE_DISABLE_LIVE_SEND || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function requireAdmin(ctx: Context, actionLabel: string): void {
  if (ctx.role !== "admin") {
    throw new Problem(
      `Admin authorization is required to ${actionLabel}.`,
      403,
    );
  }
}

// =============================================================================
// Target, Contact, Approval & Compliance Gates (Fail Closed)
// =============================================================================

function findTarget(campaign: Campaign, targetId: string): Target | undefined {
  return campaign.targets.find((t) => t.id === targetId);
}

function findContactForTarget(
  clientItems: Item[],
  targetId: string,
  contactId?: string,
): Item | undefined {
  const contacts = clientItems.filter((i) => i.kind === "contact");
  if (contactId) {
    return contacts.find((c) => c.id === contactId);
  }
  if (!targetId) return undefined;
  return contacts.find((c) => c.targetId === targetId);
}

function assertContactNotBlocked(contact?: Item | null): void {
  if (!contact) return;
  const st = contact.status.trim().toLowerCase();
  if (
    st === "excluded" ||
    st === "withdrawn" ||
    st === "unsubscribed" ||
    st === "bounced" ||
    st === "do_not_contact" ||
    contact.data.optedOut === true ||
    contact.data.excluded === true ||
    contact.data.withdrawn === true
  ) {
    throw new Problem(
      `Contact ${contact.title} is marked ${st || "opted out"} and cannot be engaged.`,
      409,
    );
  }
}

function assertTargetEligible(
  campaign: Campaign,
  target: Target | undefined,
  messageType: MessageType,
  stage: "draft" | "enroll" | "send",
  contact?: Item | null,
): void {
  assertContactNotBlocked(contact);

  if (!target) {
    if (messageType === "introduction") {
      throw new Problem(
        "Agreed introductions must reference a qualified campaign target.",
        400,
      );
    }
    return;
  }

  if (target.review === "Excluded") {
    throw new Problem(
      `Target ${target.company} is excluded and cannot be engaged.`,
      409,
    );
  }
  if (target.permission === "Declined" || target.permission === "Withdrawn") {
    throw new Problem(
      `Target ${target.company} has buyer permission '${target.permission}' and cannot be engaged.`,
      409,
    );
  }
  if (matchesExclusion(campaign.exclusions, target.company, target.source)) {
    throw new Problem(
      `Target ${target.company} matches campaign exclusion rules.`,
      409,
    );
  }

  if (messageType === "introduction") {
    if (!qualified(target)) {
      throw new Problem(
        `Target ${target.company} is not qualified for an agreed introduction. Confirm active project, buyer permission 'Agreed', and evidence for both first.`,
        409,
      );
    }
  } else if (stage === "send") {
    if (target.review !== "Approved" && target.review !== "Contacted") {
      throw new Problem(
        `Target ${target.company} must be Approved before outreach can be sent (current review: ${target.review}).`,
        409,
      );
    }
  }
}

function isEngageExecutionApproval(approval: Item): boolean {
  if (approval.kind !== "approval") return false;
  if (approval.data.scope !== "engage") return false;
  if (approval.data.audience !== "engage") return false;
  if (approval.data.internal === true) return false;
  const hasMessageId =
    typeof approval.data.messageId === "string" &&
    approval.data.messageId.trim().length > 0;
  const hasSequenceId =
    typeof approval.data.sequenceId === "string" &&
    approval.data.sequenceId.trim().length > 0;
  return hasMessageId !== hasSequenceId;
}

function assertApprovalValid(
  clientItems: Item[],
  approvalId: string,
  expectedCopyHash: string,
  expectedRef: { messageId?: string; sequenceId?: string },
  nowMs = Date.now(),
): Item {
  if (!approvalId) {
    throw new Problem(
      "Explicit engage execution approval is required before sending. Request approval and have it approved first.",
      409,
    );
  }
  const approval = clientItems.find(
    (i) => i.kind === "approval" && i.id === approvalId,
  );
  if (!approval) {
    throw new Problem("Linked engage approval record was not found.", 409);
  }
  if (!isEngageExecutionApproval(approval)) {
    throw new Problem(
      "Linked approval is not a valid engage execution approval and cannot authorize sending.",
      403,
    );
  }
  if (
    expectedRef.messageId &&
    approval.data.messageId !== expectedRef.messageId
  ) {
    throw new Problem(
      "Linked approval does not belong to this message.",
      409,
    );
  }
  if (
    expectedRef.sequenceId &&
    approval.data.sequenceId !== expectedRef.sequenceId
  ) {
    throw new Problem(
      "Linked approval does not belong to this sequence.",
      409,
    );
  }
  if (approval.status !== "approved") {
    throw new Problem(
      `Linked approval is '${approval.status}', not 'approved'.`,
      409,
    );
  }
  const approvedHash =
    typeof approval.data.copyHash === "string" ? approval.data.copyHash : "";
  if (!approvedHash || approvedHash !== expectedCopyHash) {
    throw new Problem(
      "Approval is stale because copy was modified after approval. Request a fresh approval before sending.",
      409,
    );
  }
  const expiresAt =
    typeof approval.data.expiresAt === "string" ? approval.data.expiresAt : "";
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      throw new Problem(
        "Approval has expired (stale). Request a fresh approval before sending.",
        409,
      );
    }
  } else {
    const updatedMs = Date.parse(approval.updatedAt);
    if (
      Number.isFinite(updatedMs) &&
      nowMs - updatedMs > MAX_APPROVAL_TTL_DAYS * 24 * 60 * 60 * 1000
    ) {
      throw new Problem(
        "Approval is older than 30 days (stale). Request a fresh approval before sending.",
        409,
      );
    }
  }
  return approval;
}

function assertNotSuppressed(
  clientId: string,
  check: { email?: string; phone?: string; domain?: string; targetId?: string },
): void {
  const hit = findMatchingSuppression(clientId, check);
  if (hit) {
    const scopeLabel = hit.scope === "global" ? "cross-campaign global" : "client";
    throw new Problem(
      `Blocked by ${scopeLabel} suppression (${hit.kind}: ${hit.value}, reason: ${hit.reason}).`,
      409,
    );
  }
}

function assertWhatsAppOptIn(
  clientItems: Item[],
  phone: string,
  templateName: string,
  nowMs = Date.now(),
): { mode: "template" | "text"; consentItem: Item } {
  const norm = normalizePhone(phone);
  if (!norm) {
    throw new Problem("A valid E.164 WhatsApp phone number is required.", 400);
  }
  const consents = clientItems.filter(
    (i) =>
      i.kind === "whatsapp_consent" &&
      typeof i.data.phone === "string" &&
      normalizePhone(i.data.phone) === norm,
  );
  const latest = consents[0];
  if (!latest || latest.data.optInStatus !== "opted_in") {
    throw new Problem(
      `WhatsApp sending requires explicit recorded opt-in for ${norm}.`,
      409,
    );
  }

  // Check if recipient sent an inbound WhatsApp message within 24 hours (Meta customer-service window).
  const lastInboundStr =
    typeof latest.data.lastInboundAt === "string" ? latest.data.lastInboundAt : "";
  const lastInboundMs = lastInboundStr ? Date.parse(lastInboundStr) : 0;
  const in24hWindow =
    Number.isFinite(lastInboundMs) &&
    lastInboundMs > 0 &&
    nowMs - lastInboundMs <= WHATSAPP_REPLY_WINDOW_MS;

  if (templateName.trim()) {
    return { mode: "template", consentItem: latest };
  }
  if (in24hWindow) {
    return { mode: "text", consentItem: latest };
  }
  throw new Problem(
    "WhatsApp free-form text is only allowed within 24h of an inbound message; provide an approved template name for business-initiated WhatsApp outreach.",
    409,
  );
}

// =============================================================================
// A/B Experiment Variant Assignment & Reply Linkage
// =============================================================================

type ExperimentVariant = {
  id: string;
  label: string;
  guidance: string;
};

function parseExperimentVariants(item: Item): ExperimentVariant[] {
  const raw = item.data.variants;
  if (!Array.isArray(raw)) return [];
  const out: ExperimentVariant[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    if (!id) continue;
    out.push({
      id,
      label: typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : id,
      guidance: typeof obj.guidance === "string" ? obj.guidance.trim() : "",
    });
  }
  return out;
}

function assignExperimentVariant(params: {
  clientId: string;
  clientItems: Item[];
  experimentId?: string;
  explicitVariant?: string;
  unitKey: string;
}): {
  experimentId: string;
  variant: string;
  variantLabel: string;
  guidance: string;
} {
  const experiments = params.clientItems.filter((i) => i.kind === "experiment");
  let experiment: Item | undefined;
  if (params.experimentId) {
    experiment = experiments.find((e) => e.id === params.experimentId);
    if (!experiment) {
      throw new Problem("Selected A/B experiment was not found.", 404);
    }
  } else {
    experiment = experiments.find((e) => e.status === "active");
  }
  if (!experiment) {
    return { experimentId: "", variant: "", variantLabel: "", guidance: "" };
  }

  const variants = parseExperimentVariants(experiment);
  if (variants.length === 0) {
    return { experimentId: "", variant: "", variantLabel: "", guidance: "" };
  }

  if (params.explicitVariant) {
    const matched = variants.find((v) => v.id === params.explicitVariant);
    if (!matched) {
      throw new Problem(
        `Variant '${params.explicitVariant}' does not belong to experiment '${experiment.title}'.`,
        400,
      );
    }
    return {
      experimentId: experiment.id,
      variant: matched.id,
      variantLabel: matched.label,
      guidance: matched.guidance,
    };
  }

  if (
    experiment.status === "completed" &&
    typeof experiment.data.winner === "string"
  ) {
    const winner = variants.find((v) => v.id === experiment!.data.winner);
    if (winner) {
      return {
        experimentId: experiment.id,
        variant: winner.id,
        variantLabel: winner.label,
        guidance: winner.guidance,
      };
    }
  }

  // Unit consistency: reuse prior variant assigned to this target/recipient for the same experiment.
  const unitNorm = params.unitKey.trim().toLowerCase();
  const messages = params.clientItems.filter(
    (i) =>
      i.kind === "message" &&
      i.data.experimentId === experiment!.id &&
      (i.status === "sent" || i.status === "draft"),
  );
  for (const m of messages) {
    const mKey =
      (m.targetId ||
        (typeof m.data.email === "string" ? m.data.email : "") ||
        (typeof m.data.phone === "string" ? m.data.phone : ""))
        .trim()
        .toLowerCase();
    if (mKey && mKey === unitNorm && typeof m.data.variant === "string") {
      const existing = variants.find((v) => v.id === m.data.variant);
      if (existing) {
        return {
          experimentId: experiment.id,
          variant: existing.id,
          variantLabel: existing.label,
          guidance: existing.guidance,
        };
      }
    }
  }

  // Balanced deterministic assignment across variants based on current counts + unit hash.
  const counts = new Map<string, number>();
  for (const v of variants) counts.set(v.id, 0);
  for (const m of messages) {
    const vId = typeof m.data.variant === "string" ? m.data.variant : "";
    if (counts.has(vId)) counts.set(vId, (counts.get(vId) || 0) + 1);
  }
  const minCount = Math.min(...counts.values());
  const candidates = variants.filter((v) => (counts.get(v.id) || 0) === minCount);
  const digestHex = createHash("sha256")
    .update(`${params.clientId}:${experiment.id}:${unitNorm || randomUUID()}`)
    .digest("hex");
  const idx = parseInt(digestHex.slice(0, 8), 16) % candidates.length;
  const chosen = candidates[idx];

  return {
    experimentId: experiment.id,
    variant: chosen.id,
    variantLabel: chosen.label,
    guidance: chosen.guidance,
  };
}

function linkInboundToOutbound(
  clientId: string,
  clientItems: Item[],
  inbound: {
    inReplyTo?: string;
    references?: string;
    threadId?: string;
    outboundMessageId?: string;
    fromEmail?: string;
    fromPhone?: string;
    targetId?: string;
  },
): Item | undefined {
  const sentMessages = clientItems.filter(
    (i) => i.kind === "message" && i.status === "sent",
  );
  if (sentMessages.length === 0) return undefined;

  if (inbound.outboundMessageId) {
    const exact = sentMessages.find((m) => m.id === inbound.outboundMessageId);
    if (exact) return exact;
  }

  // Check SQLite dispatch ledger by threadId or providerMessageId first.
  const refTokens = [
    inbound.inReplyTo || "",
    ...(inbound.references || "").split(/\s+/),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of refTokens) {
    const matchedByInternetId = sentMessages.find(
      (m) =>
        m.data.internetMessageId === token || m.data.providerMessageId === token,
    );
    if (matchedByInternetId) return matchedByInternetId;
  }

  if (inbound.threadId) {
    const byThread = sentMessages.find((m) => m.data.threadId === inbound.threadId);
    if (byThread) return byThread;
    const dispatch = findDispatchByReference(clientId, {
      threadId: inbound.threadId,
    });
    if (dispatch?.messageId) {
      const byDispatch = sentMessages.find((m) => m.id === dispatch.messageId);
      if (byDispatch) return byDispatch;
    }
  }

  if (inbound.fromEmail) {
    const norm = normalizeEmail(inbound.fromEmail);
    const byEmail = sentMessages.find(
      (m) => typeof m.data.email === "string" && normalizeEmail(m.data.email) === norm,
    );
    if (byEmail) return byEmail;
  }

  if (inbound.fromPhone) {
    const norm = normalizePhone(inbound.fromPhone);
    const byPhone = sentMessages.find(
      (m) => typeof m.data.phone === "string" && normalizePhone(m.data.phone) === norm,
    );
    if (byPhone) return byPhone;
  }

  if (inbound.targetId) {
    return sentMessages.find((m) => m.targetId === inbound.targetId);
  }

  return undefined;
}

// =============================================================================
// Unified Inbox Intent Classifier & Follow-up Suggestion Engine
// =============================================================================

export function classifyInboundReply(input: {
  subject: string;
  body: string;
  fromEmail?: string;
  isAutoSubmitted?: boolean;
  isDsnBounce?: boolean;
}): {
  intent: InboundIntent;
  confidence: number;
  reasons: string[];
  isHardBounce: boolean;
  suggestedAction:
    | "create_meeting"
    | "create_deal"
    | "create_task"
    | "draft_reply"
    | "suppress"
    | "archive";
} {
  const combined = `${input.subject}\n${input.body}`.toLowerCase();
  const reasons: string[] = [];

  // 1. Bounce / DSN detection
  const hardBounceRe =
    /(550\s|5\.1\.1|user unknown|no such user|address not found|mailbox unavailable|recipient rejected|does not exist|permanent failure|undeliverable|delivery status notification \(failure\)|mail delivery subsystem)/i;
  const softBounceRe =
    /(450\s|451\s|452\s|4\.2\.2|mailbox full|temporarily deferred|try again later|quota exceeded)/i;
  if (
    input.isDsnBounce ||
    /mailer-daemon|postmaster@/i.test(input.fromEmail || "") ||
    hardBounceRe.test(combined) ||
    softBounceRe.test(combined)
  ) {
    const isHardBounce = !softBounceRe.test(combined) || hardBounceRe.test(combined);
    reasons.push(isHardBounce ? "Hard delivery bounce / DSN detected" : "Soft delivery bounce detected");
    return {
      intent: "bounce",
      confidence: 0.96,
      reasons,
      isHardBounce,
      suggestedAction: isHardBounce ? "suppress" : "archive",
    };
  }

  // 2. Unsubscribe / Opt-out detection
  if (
    /\b(unsubscribe|opt[\s-]?out|remove me|take me off|do not contact|don't contact|stop emailing|stop messaging|cease and desist|gdpr|erase my data)\b/i.test(
      combined,
    ) ||
    /^\s*(stop|unsubscribe|cancel|quit)\s*$/i.test(input.body.trim())
  ) {
    reasons.push("Explicit opt-out / unsubscribe request detected");
    return {
      intent: "unsubscribe",
      confidence: 0.95,
      reasons,
      isHardBounce: false,
      suggestedAction: "suppress",
    };
  }

  // 3. Out-of-office / Auto-responder
  if (
    input.isAutoSubmitted ||
    /\b(out of office|out of the office|automatic reply|auto-reply|on vacation|on leave|away from my desk|returning on|limited access to email)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Automated out-of-office / auto-reply signal");
    return {
      intent: "ooo",
      confidence: 0.92,
      reasons,
      isHardBounce: false,
      suggestedAction: "archive",
    };
  }

  // 4. Meeting request / Scheduling intent
  if (
    /\b(book a call|schedule a call|set up a call|calendar|calendly|next week works|tuesday|wednesday|thursday|monday|friday|let'?s talk|let'?s meet|hop on a call|zoom|teams invite|15 min|30 min|available on|send an invite)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Scheduling or call-booking phrasing matched");
    return {
      intent: "meeting",
      confidence: 0.88,
      reasons,
      isHardBounce: false,
      suggestedAction: "create_meeting",
    };
  }

  // 5. Referral / Redirect to right owner
  if (
    /\b(cc'?ing|looping in|reach out to|talk to|speak with|better person|right person|handles this|owns this|forward(ed|ing) this to|contact my colleague)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Internal referral or handoff to another stakeholder");
    return {
      intent: "referral",
      confidence: 0.85,
      reasons,
      isHardBounce: false,
      suggestedAction: "create_task",
    };
  }

  // 6. Strong positive / active project interest
  if (
    /\b(interested|sounds relevant|active project|looking for|send over|share more|case stud|pricing|proposal|rfq|quote|we are evaluating|we need help|happy to discuss|good timing)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Positive buying or project-fit signal detected");
    return {
      intent: "positive",
      confidence: 0.84,
      reasons,
      isHardBounce: false,
      suggestedAction: "create_deal",
    };
  }

  // 7. Timing / Not now
  if (
    /\b(not right now|next quarter|q[1-4]|later this year|check back|circle back|revisit in|budget freeze|no current need|not a priority right now)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Deferred timing / nurture signal");
    return {
      intent: "not_now",
      confidence: 0.82,
      reasons,
      isHardBounce: false,
      suggestedAction: "create_task",
    };
  }

  // 8. Objection / Decline
  if (
    /\b(not interested|no thanks|no thank you|already have a vendor|handle (it |this )?in-house|don't need|no budget|pass for now|not a fit|decline)\b/i.test(
      combined,
    )
  ) {
    reasons.push("Objection or polite decline detected");
    return {
      intent: "objection",
      confidence: 0.84,
      reasons,
      isHardBounce: false,
      suggestedAction: "draft_reply",
    };
  }

  // 9. Question / Clarification
  if (/\?/.test(input.body) || /\b(how do you|what is|do you support|can you share|where are you|minimum|lead time|capabilities)\b/i.test(combined)) {
    reasons.push("Technical or commercial clarification question");
    return {
      intent: "question",
      confidence: 0.78,
      reasons,
      isHardBounce: false,
      suggestedAction: "draft_reply",
    };
  }

  reasons.push("General reply requiring staff review");
  return {
    intent: "neutral",
    confidence: 0.65,
    reasons,
    isHardBounce: false,
    suggestedAction: "draft_reply",
  };
}

function extractKnowledgeSnippet(clientId: string, query: string): string {
  try {
    const raw = knowledgeFor(clientId, query).trim();
    if (!raw) return "";
    // Keep concise verified factual snippet without introducing placeholder brackets.
    return raw
      .replace(/\[[^\]]{1,40}\]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 420);
  } catch {
    return "";
  }
}

function buildDeterministicFollowup(params: {
  campaign: Campaign;
  target?: Target;
  senderName: string;
  intent: InboundIntent;
  inboundBody: string;
  knowledgeSnippet: string;
}): { subject: string; body: string } {
  const clientName = campaignDisplayName(params.campaign);
  const greetingName = params.senderName
    ? params.senderName.split(/\s+/)[0]
    : params.target?.buyer
      ? params.target.buyer.split(/[,\n·—-]/)[0]?.trim()
      : "there";
  const safeGreeting = greetingName && !findPlaceholders(greetingName).length ? greetingName : "there";
  const company = params.target?.company || "your team";
  const offer = params.campaign.offer.trim() || "technical engineering support";
  const proofLine = params.campaign.proof.trim();
  const subjectBase = params.target
    ? `Re: ${clientName} / ${params.target.company}`
    : `Re: ${clientName}`;

  if (params.intent === "unsubscribe" || params.intent === "bounce") {
    return {
      subject: subjectBase,
      body: "Do not reply externally. Recipient has been suppressed from further outreach.",
    };
  }
  if (params.intent === "ooo") {
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, thanks for the update. I will follow back up once you are back in the office regarding ${offer} for ${company}.`,
    };
  }
  if (params.intent === "meeting") {
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, glad to connect. I am coordinating with the technical lead at ${clientName} and can send a calendar invite with two time options for a short 20-minute scoping discussion focused on ${company}. Let me know your preferred window and timezone.`,
    };
  }
  if (params.intent === "positive") {
    const detail = params.knowledgeSnippet
      ? `Relevant background: ${params.knowledgeSnippet.slice(0, 220)}.`
      : proofLine
        ? `For quick context, ${proofLine}`
        : "";
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, thanks for confirming interest. ${detail} If you can share a brief overview of the active project scope at ${company} and confirm you would like an introduction to the ${clientName} engineering team, I will coordinate a focused technical call.`.replace(
        /\s{2,}/g,
        " ",
      ),
    };
  }
  if (params.intent === "referral") {
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, thank you for pointing me in the right direction. I will follow up with the colleague you mentioned with a concise note on how ${clientName} supports ${offer}.`,
    };
  }
  if (params.intent === "question") {
    const answerLine = params.knowledgeSnippet
      ? `Based on ${clientName}'s verified capabilities: ${params.knowledgeSnippet.slice(0, 260)}.`
      : `At ${clientName}, our scope covers ${offer}${proofLine ? ` (${proofLine})` : ""}.`;
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, thanks for the question. ${answerLine} Happy to clarify any technical specifics or arrange a short call with the engineering lead if this maps to an active requirement at ${company}.`,
    };
  }
  if (params.intent === "not_now") {
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, understood and appreciate the transparency. I will keep a note to check back in next quarter in case ${offer} becomes active for ${company}.`,
    };
  }
  if (params.intent === "objection") {
    return {
      subject: subjectBase,
      body: `Hi ${safeGreeting}, thank you for the direct reply. Completely respect how ${company} handles this today — I will close the loop here unless an overflow or specialized requirement comes up later.`,
    };
  }
  return {
    subject: subjectBase,
    body: `Hi ${safeGreeting}, thanks for getting back to me. Would it be helpful if I shared a concise technical summary of ${clientName}'s work in ${offer} tailored to ${company}?`,
  };
}

// =============================================================================
// Draft Generation (Deterministic + Approved Knowledge + Optional Admin AI)
// =============================================================================

function resolveTemplateCopy(params: {
  campaign: Campaign;
  target: Target;
  contact?: Item;
  messageType: MessageType;
  variantGuidance?: string;
  knowledgeSnippet?: string;
}): { subject: string; body: string } {
  const clientName = campaignDisplayName(params.campaign);
  const contactName = params.contact?.title?.trim() || "";
  const buyerRaw = contactName || params.target.buyer.split(/[,\n·—-]/)[0]?.trim() || "";
  const greeting = buyerRaw ? `Hi ${buyerRaw},` : `Hello ${params.target.company} team,`;

  if (params.messageType === "introduction") {
    // Strict agreed introduction copy — requires qualified(target) & real owner/buyer/project.
    const ownerName = params.campaign.owner.split(/[,\n·—-]/)[0]?.trim() || `${clientName} technical lead`;
    const buyerName = params.target.buyer.split(/[,\n·—-]/)[0]?.trim() || contactName;
    const projectSummary = params.target.project.trim();
    if (!buyerName || !projectSummary) {
      throw new Problem(
        "Cannot draft an agreed introduction without both confirmed buyer name and confirmed project summary.",
        400,
      );
    }
    return {
      subject: `Introduction: ${params.target.company} <> ${clientName}`,
      body: `Hi ${buyerName} and ${ownerName},\n\nConnecting you both as agreed. ${buyerName} (${params.target.company}) confirmed an active project: ${projectSummary}.\n\n${ownerName} leads technical discussions at ${clientName} (${params.campaign.offer || "engineering delivery"}). Please share two times that work for a focused technical call.\n\nBest regards,\nMarvoz`,
    };
  }

  // Outreach copy: resolve pilot template placeholders cleanly using concrete target angle & company!
  const angleTopic =
    params.target.angle
      .split(/[.?!]/)[0]
      ?.trim()
      .replace(/^[^A-Za-z0-9]+/, "") || `${params.target.company}'s products`;
  const angleQuestion =
    params.target.angle
      .split(/(?<=[.?!])\s+/)
      .slice(1)
      .join(" ")
      .trim();

  let body = "";
  const rawTemplate = params.campaign.template.trim();
  if (rawTemplate) {
    const replaced = rawTemplate
      .replace(/\[(?:device|component|tracker or sensor|product|system|part)\]/gi, `${params.target.company}'s ${angleTopic.toLowerCase()}`)
      .replace(/\[(?:company|account)\]/gi, params.target.company)
      .replace(/\[(?:buyer|name|first name|contact)\]/gi, buyerRaw || `${params.target.company} team`)
      .replace(/\[(?:client|sender company)\]/gi, clientName)
      .replace(/\[(?:offer|service)\]/gi, params.campaign.offer || "engineering support");

    if (findPlaceholders(replaced).length === 0) {
      body = `${greeting}\n\n${replaced}`;
    }
  }

  if (!body) {
    const proofClause = params.campaign.proof.trim()
      ? ` Relevant experience: ${params.campaign.proof.trim()}`
      : "";
    const questionClause = angleQuestion || `Is there an active engineering revision where ${params.campaign.offer || "specialized support"} could help?`;
    body = `${greeting}\n\nI was reviewing ${params.target.company}'s work in ${angleTopic.toLowerCase()}. ${questionClause}\n\nI work with ${clientName} on ${params.campaign.offer || "engineering delivery"}.${proofClause}\n\nWould a brief exchange on whether this fits an active project be useful?`;
  }

  if (params.variantGuidance) {
    const cleanGuidance = params.variantGuidance.replace(/\[[^\]]+\]/g, "").trim();
    if (cleanGuidance && !body.includes(cleanGuidance) && cleanGuidance.length <= 180) {
      body += `\n\n${cleanGuidance}`;
    }
  }

  if (params.knowledgeSnippet && body.length < 700) {
    const cleanKnowledge = params.knowledgeSnippet.split(/(?<=[.?!])\s+/)[0]?.trim() || "";
    if (cleanKnowledge && cleanKnowledge.length > 20 && !body.includes(cleanKnowledge)) {
      body += `\n\nBackground: ${cleanKnowledge}`;
    }
  }

  const subject = `${params.target.company} — ${params.campaign.offer || clientName}`;
  return { subject: subject.slice(0, 140), body: body.trim() };
}

async function generateAiDraft(params: {
  campaign: Campaign;
  target: Target;
  contact?: Item;
  channel: EngageChannel;
  messageType: MessageType;
  variantGuidance?: string;
  knowledgeContext: string;
}): Promise<{ subject: string; body: string }> {
  const clientName = campaignDisplayName(params.campaign);
  const prompt = [
    `Draft a concise, factual B2B ${params.messageType} message for channel "${params.channel}".`,
    `STRICT RULES:`,
    `- NEVER include placeholders like [device], [name], [company], {{var}}, <placeholder>, TBD, or TODO.`,
    `- Use ONLY verified facts below. Never invent metrics, claims, or meeting times.`,
    `- Keep under 130 words. Output JSON ONLY: {"subject":"...","body":"..."}`,
    `Client: ${clientName}`,
    `Offer: ${params.campaign.offer}`,
    `Proof: ${params.campaign.proof}`,
    `Target company: ${params.target.company}`,
    `Target angle: ${params.target.angle}`,
    `Buyer: ${params.contact?.title || params.target.buyer || "Engineering team"}`,
    params.messageType === "introduction"
      ? `Confirmed project: ${params.target.project}\nClient technical owner: ${params.campaign.owner}`
      : "",
    params.variantGuidance ? `A/B Variant Guidance: ${params.variantGuidance}` : "",
    params.knowledgeContext
      ? `Approved Knowledge Context:\n${params.knowledgeContext.slice(0, 1600)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { response } = await generate(prompt, {
    config: {
      responseMimeType: "application/json",
      maxOutputTokens: 512,
      temperature: 0.35,
    },
  });
  const text = (response.text || "").trim();

  let parsed: { subject?: unknown; body?: unknown };
  try {
    parsed = JSON.parse(text) as { subject?: unknown; body?: unknown };
  } catch {
    throw new Problem("AI draft response was not valid JSON.", 502);
  }
  const subject = typeof parsed.subject === "string" ? parsed.subject.trim() : "";
  const body = typeof parsed.body === "string" ? parsed.body.trim() : "";
  if (!body || (params.channel === "email" && !subject)) {
    throw new Problem("AI draft returned empty subject or body.", 502);
  }
  assertNoPlaceholders([
    { label: "subject", value: subject },
    { label: "body", value: body },
  ]);
  return { subject, body };
}

// =============================================================================
// Mailbox Health Evaluation & Auto-Pause Guard
// =============================================================================

export type MailboxHealthReport = {
  mailboxId: string;
  title: string;
  provider: EngageProvider;
  address: string;
  status: string;
  deliveryMode: "dry_run" | "live";
  liveSendingAuthorized: boolean;
  inboundSyncEnabled: boolean;
  authorizedByAdmin: boolean;
  credentialConfigured: boolean;
  credentialSource: string;
  usage: MailboxUsageStats;
  effectiveDailyLimit: number;
  dailyLimit: number;
  hourlyLimit: number;
  minGapSeconds: number;
  remainingToday: number;
  remainingThisHour: number;
  bounceRatePct: number;
  replyRatePct: number;
  unsubscribeCount: number;
  healthStatus:
    | "healthy"
    | "warning"
    | "paused_health"
    | "paused"
    | "dry_run"
    | "unconfigured";
  pausedReason: string;
  withinScheduleNow: boolean;
  lastSyncAt: string;
  lastSyncError: string;
};

function computeMailboxHealth(
  clientId: string,
  mailbox: Item,
  clientItems: Item[],
  nowMs = Date.now(),
): MailboxHealthReport {
  const provider = (
    ENGAGE_PROVIDERS.includes(mailbox.data.provider as EngageProvider)
      ? mailbox.data.provider
      : "gmail"
  ) as EngageProvider;
  const credStatus = getCredentialStatus(clientId, provider, mailbox.id);
  const usage = getMailboxUsageStats(mailbox.id, nowMs);
  const dailyLimit = Math.max(1, Math.min(200, Number(mailbox.data.dailyLimit || 25)));
  const effDaily = effectiveDailyLimit(mailbox.data, nowMs);
  const hourlyLimit = Math.max(1, Math.min(50, Number(mailbox.data.hourlyLimit || 8)));
  const minGapSeconds = Math.max(0, Math.min(3600, Number(mailbox.data.minGapSeconds || 120)));

  const mailboxSentIds = new Set(
    clientItems
      .filter(
        (i) =>
          i.kind === "message" &&
          i.status === "sent" &&
          i.data.mailboxId === mailbox.id,
      )
      .map((i) => i.id),
  );
  const replies = clientItems.filter(
    (i) =>
      i.kind === "message" &&
      i.status === "received" &&
      i.data.intent !== "bounce" &&
      i.data.intent !== "ooo" &&
      (i.data.mailboxId === mailbox.id ||
        (typeof i.data.outboundMessageId === "string" &&
          mailboxSentIds.has(i.data.outboundMessageId))),
  );
  const unsubscribes = replies.filter((r) => r.data.intent === "unsubscribe").length;

  const sentTotal = Math.max(usage.totalSent, mailboxSentIds.size);
  const bounceRatePct =
    sentTotal > 0 ? Number(((usage.totalBounced / sentTotal) * 100).toFixed(2)) : 0;
  const replyRatePct =
    sentTotal > 0 ? Number(((replies.length / sentTotal) * 100).toFixed(2)) : 0;

  const maxBounceRatePct = Number(mailbox.data.maxBounceRatePct ?? 5);
  const deliveryMode = mailbox.data.deliveryMode === "live" ? "live" : "dry_run";
  const liveSendingAuthorized = mailbox.data.liveSendingAuthorized === true;
  const inboundSyncEnabled = mailbox.data.inboundSyncEnabled === true;
  const authorizedByAdmin = mailbox.data.authorizedByAdmin === true;
  const pausedReason =
    typeof mailbox.data.pausedReason === "string" ? mailbox.data.pausedReason : "";
  const schedule = parseScheduleFromData(mailbox.data.schedule);

  let healthStatus: MailboxHealthReport["healthStatus"] = "healthy";
  if (!credStatus.configured) {
    healthStatus = "unconfigured";
  } else if (mailbox.status === "paused") {
    healthStatus = /bounce|complaint|health/i.test(pausedReason)
      ? "paused_health"
      : "paused";
  } else if (sentTotal >= MIN_HEALTH_SAMPLE && bounceRatePct >= maxBounceRatePct) {
    healthStatus = "paused_health";
  } else if (deliveryMode !== "live" || !liveSendingAuthorized || !authorizedByAdmin) {
    healthStatus = "dry_run";
  } else if (
    (sentTotal >= 5 && bounceRatePct >= maxBounceRatePct * 0.6) ||
    usage.totalFailed >= 3
  ) {
    healthStatus = "warning";
  }

  return {
    mailboxId: mailbox.id,
    title: mailbox.title,
    provider,
    address:
      typeof mailbox.data.email === "string" && mailbox.data.email
        ? mailbox.data.email
        : typeof mailbox.data.phoneNumber === "string"
          ? mailbox.data.phoneNumber
          : "",
    status: mailbox.status,
    deliveryMode,
    liveSendingAuthorized,
    inboundSyncEnabled,
    authorizedByAdmin,
    credentialConfigured: credStatus.configured,
    credentialSource: credStatus.source,
    usage,
    effectiveDailyLimit: effDaily,
    dailyLimit,
    hourlyLimit,
    minGapSeconds,
    remainingToday: Math.max(0, effDaily - usage.sentTodayUtc),
    remainingThisHour: Math.max(0, hourlyLimit - usage.sentLastHour),
    bounceRatePct,
    replyRatePct,
    unsubscribeCount: unsubscribes,
    healthStatus,
    pausedReason,
    withinScheduleNow: isWithinSchedule(schedule, new Date(nowMs)),
    lastSyncAt:
      typeof mailbox.data.lastSyncAt === "string" ? mailbox.data.lastSyncAt : "",
    lastSyncError:
      typeof mailbox.data.lastSyncError === "string" ? mailbox.data.lastSyncError : "",
  };
}

function enforceMailboxHealthGuard(
  clientId: string,
  mailbox: Item,
  clientItems: Item[],
  actor: string,
): MailboxHealthReport {
  const report = computeMailboxHealth(clientId, mailbox, clientItems);
  const maxBounceRatePct = Number(mailbox.data.maxBounceRatePct ?? 5);
  if (
    mailbox.status === "active" &&
    report.usage.totalSent >= MIN_HEALTH_SAMPLE &&
    report.bounceRatePct >= maxBounceRatePct
  ) {
    put(
      clientId,
      {
        kind: "mailbox",
        title: mailbox.title,
        targetId: mailbox.targetId,
        status: "paused",
        due: mailbox.due,
        data: {
          ...mailbox.data,
          pausedReason: `Auto-paused: bounce rate ${report.bounceRatePct}% exceeded ${maxBounceRatePct}% threshold.`,
          pausedAt: new Date().toISOString(),
        },
      },
      mailbox.id,
    );
    audit(clientId, actor, `engage:mailbox_auto_paused:${mailbox.id}`);
    return {
      ...report,
      status: "paused",
      healthStatus: "paused_health",
      pausedReason: `Auto-paused: bounce rate ${report.bounceRatePct}% exceeded ${maxBounceRatePct}% threshold.`,
    };
  }
  return report;
}

// =============================================================================
// Core Authorized Send Execution (Shared by send_message & tick)
// =============================================================================

async function executeAuthorizedSend(params: {
  ctx: Context;
  clientItems: Item[];
  mailbox: Item;
  channel: "email" | "whatsapp";
  messageType: MessageType;
  targetId: string;
  contactId?: string;
  recipientEmail: string;
  recipientPhone: string;
  subject: string;
  body: string;
  templateName: string;
  templateLanguage: string;
  approvalId: string;
  expectedCopyHash: string;
  dedupeKey: string;
  messageId?: string;
  sequenceId?: string;
  enrollmentId?: string;
  inReplyTo?: string;
  references?: string;
  threadId?: string;
  enforceSchedule: boolean;
}): Promise<{
  providerMessageId: string;
  threadId: string;
  internetMessageId: string;
  sentAt: string;
}> {
  const { ctx, mailbox } = params;
  const clientId = ctx.campaign.id;

  // 1. Global kill switch
  if (isLiveSendKillSwitchEnabled()) {
    throw new Problem(
      "Live sending is disabled by environment kill switch (MARVOZ_ENGAGE_DISABLE_LIVE_SEND).",
      503,
    );
  }

  // 2. Mailbox admin authorization & live-mode check (fail closed)
  const provider = mailbox.data.provider as EngageProvider;
  if (params.channel === "email" && provider !== "gmail" && provider !== "microsoft365") {
    throw new Problem("Selected mailbox is not an email provider (Gmail or Microsoft 365).", 400);
  }
  if (params.channel === "whatsapp" && provider !== "whatsapp") {
    throw new Problem("Selected mailbox is not a WhatsApp Business account.", 400);
  }
  if (mailbox.status !== "active") {
    throw new Problem(
      `Mailbox '${mailbox.title}' is paused (${String(mailbox.data.pausedReason || "inactive")}).`,
      409,
    );
  }
  if (
    mailbox.data.authorizedByAdmin !== true ||
    mailbox.data.liveSendingAuthorized !== true ||
    mailbox.data.deliveryMode !== "live"
  ) {
    throw new Problem(
      `Mailbox '${mailbox.title}' is in dry-run mode or lacks explicit admin live-sending authorization. No external message was sent.`,
      403,
    );
  }

  // 3. Health guard (auto-pauses on bounce spikes)
  const health = enforceMailboxHealthGuard(clientId, mailbox, params.clientItems, ctx.actor);
  if (health.status !== "active" || health.healthStatus === "paused_health") {
    throw new Problem(
      `Mailbox '${mailbox.title}' is paused for delivery health (${health.pausedReason || "bounce threshold"}).`,
      409,
    );
  }

  // 4. Campaign-level approval gates
  if (!ctx.campaign.audienceApproved || !ctx.campaign.copyApproved) {
    throw new Problem(
      "Campaign audience and copy must both be approved before sending external messages.",
      409,
    );
  }

  // 5. Re-check target/contact eligibility & outreach vs introduction distinction at send time
  const target = params.targetId ? findTarget(ctx.campaign, params.targetId) : undefined;
  if (params.targetId && !target) {
    throw new Problem("Referenced campaign target no longer exists.", 404);
  }
  const contact = findContactForTarget(params.clientItems, params.targetId, params.contactId);
  assertTargetEligible(ctx.campaign, target, params.messageType, "send", contact);

  // 6. Re-check unresolved placeholders & non-empty copy at send time
  if (!params.body.trim() || (params.channel === "email" && !params.subject.trim())) {
    throw new Problem("Subject and body are required before sending.", 400);
  }
  assertNoPlaceholders([
    { label: "subject", value: params.subject },
    { label: "body", value: params.body },
  ]);

  // 7. Re-check fresh approval bound to current copy hash
  const currentHash = computeCopyHash({
    channel: params.channel,
    messageType: params.messageType,
    subject: params.subject,
    body: params.body,
    templateName: params.templateName,
    templateLanguage: params.templateLanguage,
  });
  if (currentHash !== params.expectedCopyHash) {
    throw new Problem("Message copy hash mismatch; request fresh approval.", 409);
  }
  assertApprovalValid(params.clientItems, params.approvalId, currentHash, {
    messageId: params.messageId,
  });

  // 8. Re-check cross-campaign & client suppressions
  const recipientNorm =
    params.channel === "email"
      ? normalizeEmail(params.recipientEmail)
      : normalizePhone(params.recipientPhone);
  if (!recipientNorm) {
    throw new Problem(
      params.channel === "email"
        ? "A valid recipient email address is required."
        : "A valid E.164 WhatsApp phone number is required.",
      400,
    );
  }
  assertNotSuppressed(clientId, {
    email: params.channel === "email" ? recipientNorm : undefined,
    phone: params.channel === "whatsapp" ? recipientNorm : undefined,
    targetId: params.targetId || undefined,
  });

  // 9. WhatsApp opt-in + template / 24h window gate
  let waMode: "template" | "text" = "template";
  if (params.channel === "whatsapp") {
    const check = assertWhatsAppOptIn(
      params.clientItems,
      recipientNorm,
      params.templateName,
    );
    waMode = check.mode;
  }

  // 10. Schedule window enforcement
  const schedule = parseScheduleFromData(mailbox.data.schedule);
  if (params.enforceSchedule && !isWithinSchedule(schedule, new Date())) {
    throw new Problem(
      `Mailbox '${mailbox.title}' is outside its configured sending schedule (${schedule.timezone} ${schedule.startHour}:00-${schedule.endHour}:00).`,
      409,
    );
  }

  // 11. Credentials resolved from per-client vault or hex-suffixed env (fail closed!)
  const resolvedCreds = resolveProviderCredentials(clientId, provider, mailbox.id);
  if (!resolvedCreds) {
    throw new Problem(
      `No valid ${provider} credentials are configured for this client/mailbox. Configure encrypted vault credentials or hex-suffixed environment variables first.`,
      412,
    );
  }

  // 12. Atomic dedupe + per-mailbox rate/spacing limit claim in SQLite
  const claim = claimDispatchSlot({
    dedupeKey: params.dedupeKey,
    clientId,
    mailboxId: mailbox.id,
    messageId: params.messageId,
    sequenceId: params.sequenceId,
    enrollmentId: params.enrollmentId,
    targetId: params.targetId,
    channel: params.channel,
    recipient: recipientNorm,
    dailyLimit: health.effectiveDailyLimit,
    hourlyLimit: health.hourlyLimit,
    minGapSeconds: health.minGapSeconds,
  });
  if (!claim.ok) {
    throw new Problem(claim.message, claim.code === "duplicate" ? 409 : 429);
  }

  // 13. Real provider dispatch with fail-closed error handling & secret redaction
  const unsubToken =
    params.channel === "email"
      ? createUnsubscribeToken({
          clientId,
          email: recipientNorm,
          messageId: params.messageId || "",
          scope: "global",
        })
      : null;
  const unsubscribeUrl = buildUnsubscribeUrl(unsubToken);

  try {
    let result;
    if (provider === "gmail") {
      const creds = validateCredentials("gmail", resolvedCreds.credentials);
      const fromEmail =
        creds.senderEmail ||
        (typeof mailbox.data.email === "string" ? mailbox.data.email : "");
      if (!fromEmail) {
        throw new ProviderCallError("Mailbox sender email is missing.", {
          code: "missing_sender_email",
          uncertain: false,
          httpStatus: 400,
        });
      }
      result = await sendGmailMessage(creds, {
        fromEmail,
        fromName:
          typeof mailbox.data.fromName === "string" ? mailbox.data.fromName : "",
        toEmail: recipientNorm,
        subject: params.subject,
        body: params.body,
        marvozMessageId: params.messageId || params.dedupeKey,
        inReplyTo: params.inReplyTo,
        references: params.references,
        threadId: params.threadId,
        unsubscribeUrl,
      });
    } else if (provider === "microsoft365") {
      const creds = validateCredentials("microsoft365", resolvedCreds.credentials);
      const fromEmail =
        creds.senderEmail ||
        (typeof mailbox.data.email === "string" ? mailbox.data.email : "");
      result = await sendMicrosoft365Message(creds, {
        fromEmail,
        fromName:
          typeof mailbox.data.fromName === "string" ? mailbox.data.fromName : "",
        toEmail: recipientNorm,
        subject: params.subject,
        body: params.body,
        marvozMessageId: params.messageId || params.dedupeKey,
        inReplyTo: params.inReplyTo,
        references: params.references,
        threadId: params.threadId,
        unsubscribeUrl,
      });
    } else {
      const creds = validateCredentials("whatsapp", resolvedCreds.credentials);
      result = await sendWhatsAppMessage(creds, {
        toPhone: recipientNorm,
        mode: waMode,
        body: params.body,
        templateName: params.templateName,
        templateLanguage: params.templateLanguage || "en_US",
      });
    }

    const sentAt = new Date().toISOString();
    finalizeDispatchSlot({
      dedupeKey: params.dedupeKey,
      status: "sent",
      providerMessageId: result.providerMessageId,
      threadId: result.threadId,
      sentAt,
    });

    // Preserve strict distinction between outreach and agreed introduction on campaign target.
    if (target) {
      if (params.messageType === "outreach" && target.review === "Approved") {
        updateCampaign(clientId, (cur) => ({
          ...cur,
          targets: cur.targets.map((t) =>
            t.id === target.id && t.review === "Approved"
              ? { ...t, review: "Contacted" }
              : t,
          ),
        }));
      } else if (
        params.messageType === "introduction" &&
        !target.introduced &&
        qualified(target)
      ) {
        updateCampaign(clientId, (cur) => ({
          ...cur,
          targets: cur.targets.map((t) =>
            t.id === target.id && !t.introduced && qualified(t)
              ? { ...t, introduced: sentAt.slice(0, 10) }
              : t,
          ),
        }));
      }
    }

    return {
      providerMessageId: result.providerMessageId,
      threadId: result.threadId,
      internetMessageId: result.internetMessageId,
      sentAt,
    };
  } catch (err) {
    const providerErr =
      err instanceof ProviderCallError
        ? err
        : new ProviderCallError(
            err instanceof Error ? err.message : "Provider send failed.",
            { code: "provider_error", uncertain: true, httpStatus: 502 },
          );
    finalizeDispatchSlot({
      dedupeKey: params.dedupeKey,
      status: providerErr.uncertain ? "uncertain" : "failed",
      errorCode: providerErr.code,
    });
    throw new Problem(redactSecrets(providerErr.message), providerErr.httpStatus);
  }
}

// =============================================================================
// Inbound Ingestion, Stop-on-Reply, Suppression & Follow-up Suggestions
// =============================================================================

function stopEnrollmentsForReply(
  clientId: string,
  clientItems: Item[],
  match: { targetId?: string; email?: string; phone?: string },
  reason: string,
): number {
  const active = clientItems.filter(
    (i) => i.kind === "enrollment" && i.status === "active",
  );
  const normEmail = match.email ? normalizeEmail(match.email) : "";
  const normDomain = normEmail ? extractEmailDomain(normEmail) : "";
  const normPhone = match.phone ? normalizePhone(match.phone) : "";
  const sequences = new Map(
    clientItems
      .filter((i) => i.kind === "sequence")
      .map((s) => [s.id, s]),
  );

  let stopped = 0;
  const now = new Date().toISOString();
  for (const enr of active) {
    const seq =
      typeof enr.data.sequenceId === "string"
        ? sequences.get(enr.data.sequenceId)
        : undefined;
    const stopOnReply = seq ? seq.data.stopOnReply !== false : true;
    const stopOnDomainReply = seq ? seq.data.stopOnDomainReply === true : false;
    if (!stopOnReply) continue;

    const eEmail =
      typeof enr.data.email === "string" ? normalizeEmail(enr.data.email) : "";
    const eDomain = eEmail ? extractEmailDomain(eEmail) : "";
    const ePhone =
      typeof enr.data.phone === "string" ? normalizePhone(enr.data.phone) : "";

    const directMatch =
      (normEmail && eEmail === normEmail) ||
      (normPhone && ePhone === normPhone) ||
      (match.targetId && enr.targetId === match.targetId);
    const domainMatch =
      stopOnDomainReply && normDomain !== "" && eDomain === normDomain;

    if (!directMatch && !domainMatch) continue;

    put(
      clientId,
      {
        kind: "enrollment",
        title: enr.title,
        targetId: enr.targetId,
        status: "stopped_reply",
        due: "",
        data: {
          ...enr.data,
          stopReason: reason,
          stoppedAt: now,
        },
      },
      enr.id,
    );
    stopped += 1;
  }
  return stopped;
}

function recordInboundAndSideEffects(params: {
  campaign: Campaign;
  actor: string;
  channel: EngageChannel;
  provider?: string;
  providerMessageId?: string;
  internetMessageId?: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  outboundMessageId?: string;
  mailboxId?: string;
  fromEmail?: string;
  fromName?: string;
  fromPhone?: string;
  subject: string;
  body: string;
  receivedAt?: string;
  targetId?: string;
  isAutoSubmitted?: boolean;
  isDsnBounce?: boolean;
  bounceRecipient?: string;
}): {
  message: Item;
  duplicate: boolean;
  stoppedEnrollments: number;
  suppressed: boolean;
} {
  const clientId = params.campaign.id;
  if (
    params.provider &&
    params.providerMessageId &&
    isInboundAlreadyIngested(clientId, params.provider, params.providerMessageId)
  ) {
    const existing = items(clientId, "message").find(
      (m) => m.data.providerMessageId === params.providerMessageId,
    );
    if (existing) {
      return {
        message: existing,
        duplicate: true,
        stoppedEnrollments: 0,
        suppressed: false,
      };
    }
  }

  const clientItems = items(clientId);
  const normEmail = params.fromEmail ? normalizeEmail(params.fromEmail) : "";
  const normPhone = params.fromPhone ? normalizePhone(params.fromPhone) : "";
  const effectiveEmail =
    params.isDsnBounce && params.bounceRecipient
      ? normalizeEmail(params.bounceRecipient)
      : normEmail;

  const outbound = linkInboundToOutbound(clientId, clientItems, {
    inReplyTo: params.inReplyTo,
    references: params.references,
    threadId: params.threadId,
    outboundMessageId: params.outboundMessageId,
    fromEmail: effectiveEmail,
    fromPhone: normPhone,
    targetId: params.targetId,
  });

  const resolvedTargetId = params.targetId || outbound?.targetId || "";
  const target = resolvedTargetId
    ? findTarget(params.campaign, resolvedTargetId)
    : undefined;

  const classification = classifyInboundReply({
    subject: params.subject,
    body: params.body,
    fromEmail: normEmail,
    isAutoSubmitted: params.isAutoSubmitted,
    isDsnBounce: params.isDsnBounce,
  });

  const knowledgeSnippet = extractKnowledgeSnippet(
    clientId,
    `${target?.company || ""} ${params.subject} ${params.body.slice(0, 240)}`,
  );
  const followup = buildDeterministicFollowup({
    campaign: params.campaign,
    target,
    senderName: params.fromName || "",
    intent: classification.intent,
    inboundBody: params.body,
    knowledgeSnippet,
  });

  const experimentId =
    typeof outbound?.data.experimentId === "string"
      ? outbound.data.experimentId
      : "";
  const variant =
    typeof outbound?.data.variant === "string" ? outbound.data.variant : "";
  const variantLabel =
    typeof outbound?.data.variantLabel === "string"
      ? outbound.data.variantLabel
      : "";

  const displaySender =
    params.fromName ||
    effectiveEmail ||
    normPhone ||
    target?.company ||
    "Inbound contact";

  const saved = put(clientId, {
    kind: "message",
    title: `${params.subject || `Reply from ${displaySender}`}`.slice(0, 220),
    targetId: resolvedTargetId,
    status: "received",
    due: "",
    data: {
      channel: params.channel,
      subject: params.subject,
      body: params.body.slice(0, 8000),
      email: effectiveEmail,
      fromEmail: normEmail,
      fromName: params.fromName || "",
      phone: normPhone,
      intent: classification.intent,
      intentConfidence: classification.confidence,
      intentReasons: classification.reasons,
      isHardBounce: classification.isHardBounce,
      suggestedAction: classification.suggestedAction,
      suggestedFollowup: followup,
      triageStatus:
        classification.intent === "ooo" || classification.intent === "bounce"
          ? "auto_handled"
          : "open",
      outboundMessageId: outbound?.id || params.outboundMessageId || "",
      mailboxId:
        params.mailboxId ||
        (typeof outbound?.data.mailboxId === "string"
          ? outbound.data.mailboxId
          : ""),
      provider: params.provider || "",
      providerMessageId: params.providerMessageId || "",
      internetMessageId: params.internetMessageId || "",
      threadId:
        params.threadId ||
        (typeof outbound?.data.threadId === "string"
          ? outbound.data.threadId
          : ""),
      inReplyTo: params.inReplyTo || "",
      experimentId,
      variant,
      variantLabel,
      receivedAt: params.receivedAt || new Date().toISOString(),
    },
  });

  if (params.provider && params.providerMessageId) {
    claimInboundDedupe(
      clientId,
      params.provider,
      params.providerMessageId,
      saved.id,
    );
  }

  // Update WhatsApp 24h inbound reply window when WhatsApp message arrives.
  if (params.channel === "whatsapp" && normPhone) {
    const existingConsent = clientItems.find(
      (i) =>
        i.kind === "whatsapp_consent" &&
        typeof i.data.phone === "string" &&
        normalizePhone(i.data.phone) === normPhone,
    );
    if (existingConsent) {
      put(
        clientId,
        {
          kind: "whatsapp_consent",
          title: existingConsent.title,
          targetId: existingConsent.targetId || resolvedTargetId,
          status:
            classification.intent === "unsubscribe" ? "opted_out" : existingConsent.status,
          due: "",
          data: {
            ...existingConsent.data,
            lastInboundAt: params.receivedAt || new Date().toISOString(),
            ...(classification.intent === "unsubscribe"
              ? {
                  optInStatus: "opted_out",
                  optedOutAt: new Date().toISOString(),
                }
              : {}),
          },
        },
        existingConsent.id,
      );
    }
  }

  let stoppedEnrollments = 0;
  let suppressed = false;

  if (classification.intent === "unsubscribe") {
    const kind: SuppressionKind =
      params.channel === "whatsapp" && normPhone ? "phone" : "email";
    const val = kind === "phone" ? normPhone : effectiveEmail;
    if (val) {
      upsertSuppression({
        scope: "global",
        clientId,
        kind,
        value: val,
        reason: "unsubscribe",
        note: `Auto-suppressed from inbound ${params.channel} unsubscribe reply (${saved.id}).`,
        createdBy: params.actor,
      });
      stoppedEnrollments += stopActiveEnrollmentsForSuppression({
        scope: "global",
        clientId,
        kind,
        value: val,
        reason: "unsubscribe",
      });
      suppressed = true;
    }
  } else if (classification.intent === "bounce") {
    markDispatchBouncedByProviderOrMessage(clientId, {
      messageId: outbound?.id,
      recipient: effectiveEmail,
    });
    if (classification.isHardBounce && effectiveEmail) {
      upsertSuppression({
        scope: "global",
        clientId,
        kind: "email",
        value: effectiveEmail,
        reason: "bounce",
        note: `Auto-suppressed from hard bounce DSN (${saved.id}).`,
        createdBy: params.actor,
      });
      stoppedEnrollments += stopActiveEnrollmentsForSuppression({
        scope: "global",
        clientId,
        kind: "email",
        value: effectiveEmail,
        reason: "bounce",
      });
      suppressed = true;
    }
    const mbId =
      params.mailboxId ||
      (typeof outbound?.data.mailboxId === "string" ? outbound.data.mailboxId : "");
    if (mbId) {
      const mb = clientItems.find((i) => i.kind === "mailbox" && i.id === mbId);
      if (mb) enforceMailboxHealthGuard(clientId, mb, items(clientId), params.actor);
    }
  } else if (classification.intent !== "ooo") {
    stoppedEnrollments += stopEnrollmentsForReply(
      clientId,
      clientItems,
      {
        targetId: resolvedTargetId,
        email: effectiveEmail,
        phone: normPhone,
      },
      `replied:${classification.intent}`,
    );
  }

  return { message: saved, duplicate: false, stoppedEnrollments, suppressed };
}

async function syncMailboxInbound(
  ctx: Context,
  mailbox: Item,
  options: { force?: boolean; maxResults?: number } = {},
): Promise<{
  mailboxId: string;
  fetched: number;
  ingested: number;
  skippedDuplicate: number;
}> {
  const clientId = ctx.campaign.id;
  const provider = mailbox.data.provider as EngageProvider;
  if (provider !== "gmail" && provider !== "microsoft365") {
    throw new Problem(
      "Inbound polling sync is supported for Gmail and Microsoft 365 mailboxes (WhatsApp uses signed webhooks).",
      400,
    );
  }
  if (mailbox.data.authorizedByAdmin !== true) {
    throw new Problem(
      `Mailbox '${mailbox.title}' is not admin-authorized for sync.`,
      403,
    );
  }
  const lastSyncStr =
    typeof mailbox.data.lastSyncAt === "string" ? mailbox.data.lastSyncAt : "";
  if (
    !options.force &&
    lastSyncStr &&
    Date.now() - Date.parse(lastSyncStr) < SYNC_COOLDOWN_MS
  ) {
    return { mailboxId: mailbox.id, fetched: 0, ingested: 0, skippedDuplicate: 0 };
  }

  const resolved = resolveProviderCredentials(clientId, provider, mailbox.id);
  if (!resolved) {
    throw new Problem(
      `No valid ${provider} credentials configured for mailbox '${mailbox.title}'.`,
      412,
    );
  }

  let inboundList: InboundProviderMessage[];
  try {
    inboundList =
      provider === "gmail"
        ? await syncGmailInbound(
            validateCredentials("gmail", resolved.credentials),
            { sinceIso: lastSyncStr || undefined, maxResults: options.maxResults },
          )
        : await syncMicrosoft365Inbound(
            validateCredentials("microsoft365", resolved.credentials),
            { sinceIso: lastSyncStr || undefined, maxResults: options.maxResults },
          );
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : "Inbound sync failed.",
    );
    put(
      clientId,
      {
        kind: "mailbox",
        title: mailbox.title,
        targetId: mailbox.targetId,
        status: mailbox.status,
        due: mailbox.due,
        data: {
          ...mailbox.data,
          lastSyncError: safeMsg,
          lastSyncAttemptAt: new Date().toISOString(),
        },
      },
      mailbox.id,
    );
    throw new Problem(safeMsg, err instanceof ProviderCallError ? err.httpStatus : 502);
  }

  const mailboxAddress =
    typeof mailbox.data.email === "string"
      ? normalizeEmail(mailbox.data.email)
      : "";
  let ingested = 0;
  let skippedDuplicate = 0;

  for (const msg of inboundList) {
    // Ignore self-sent copies echoed into inbox
    if (mailboxAddress && msg.fromEmail === mailboxAddress && !msg.isDsnBounce) {
      continue;
    }
    const res = recordInboundAndSideEffects({
      campaign: ctx.campaign,
      actor: ctx.actor,
      channel: "email",
      provider: msg.provider,
      providerMessageId: msg.providerMessageId,
      internetMessageId: msg.internetMessageId,
      threadId: msg.threadId,
      inReplyTo: msg.inReplyTo,
      references: msg.references,
      mailboxId: mailbox.id,
      fromEmail: msg.fromEmail,
      fromName: msg.fromName,
      subject: msg.subject,
      body: msg.body,
      receivedAt: msg.receivedAt,
      isAutoSubmitted: msg.isAutoSubmitted,
      isDsnBounce: msg.isDsnBounce,
      bounceRecipient: msg.bounceRecipient,
    });
    if (res.duplicate) skippedDuplicate += 1;
    else ingested += 1;
  }

  put(
    clientId,
    {
      kind: "mailbox",
      title: mailbox.title,
      targetId: mailbox.targetId,
      status: mailbox.status,
      due: mailbox.due,
      data: {
        ...mailbox.data,
        lastSyncAt: new Date().toISOString(),
        lastSyncError: "",
      },
    },
    mailbox.id,
  );

  return {
    mailboxId: mailbox.id,
    fetched: inboundList.length,
    ingested,
    skippedDuplicate,
  };
}

// =============================================================================
// Strict Zod Action Schemas
// =============================================================================

const draftSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  contactId: z.string().trim().max(128).optional(),
  channel: z.enum(ENGAGE_CHANNELS).optional().default("email"),
  messageType: z.enum(MESSAGE_TYPES).optional().default("outreach"),
  experimentId: z.string().trim().max(128).optional(),
  variant: z.string().trim().max(64).optional(),
  subject: z.string().trim().max(240).optional(),
  body: z.string().trim().max(8000).optional(),
  email: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional(),
  phone: z.string().trim().max(32).optional(),
  templateName: z.string().trim().max(128).optional(),
  templateLanguage: z.string().trim().max(16).optional(),
  useAi: z.boolean().optional().default(false),
});

const updateDraftSchema = z.strictObject({
  messageId: z.string().trim().min(1).max(128),
  channel: z.enum(ENGAGE_CHANNELS).optional(),
  messageType: z.enum(MESSAGE_TYPES).optional(),
  subject: z.string().trim().max(240).optional(),
  body: z.string().trim().min(1).max(8000).optional(),
  email: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional(),
  phone: z.string().trim().max(32).optional(),
  recipientName: z.string().trim().max(160).optional(),
  templateName: z.string().trim().max(128).optional(),
  templateLanguage: z.string().trim().max(16).optional(),
});

const requestApprovalSchema = z
  .strictObject({
    messageId: z.string().trim().min(1).max(128).optional(),
    sequenceId: z.string().trim().min(1).max(128).optional(),
    note: z.string().trim().max(1000).optional().default(""),
    expiresInDays: z.number().int().min(1).max(MAX_APPROVAL_TTL_DAYS).optional(),
  })
  .refine((v) => Boolean(v.messageId) !== Boolean(v.sequenceId), {
    message: "Provide either messageId or sequenceId.",
  });

const decideApprovalSchema = z.strictObject({
  approvalId: z.string().trim().min(1).max(128),
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1000).optional().default(""),
});

const sendMessageSchema = z.strictObject({
  messageId: z.string().trim().min(1).max(128),
  mailboxId: z.string().trim().min(1).max(128),
  enforceSchedule: z.boolean().optional().default(true),
});

const saveMailboxSchema = z.strictObject({
  mailboxId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(160),
  provider: z.enum(ENGAGE_PROVIDERS),
  email: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional().default(""),
  fromName: z.string().trim().max(120).optional().default(""),
  phoneNumber: z.string().trim().max(32).optional().default(""),
  dailyLimit: z.number().int().min(1).max(200).optional().default(25),
  hourlyLimit: z.number().int().min(1).max(50).optional().default(8),
  minGapSeconds: z.number().int().min(15).max(3600).optional().default(120),
  warmupEnabled: z.boolean().optional().default(true),
  warmupStartDate: z.union([z.literal(""), z.iso.date()]).optional(),
  warmupStepPerDay: z.number().int().min(1).max(25).optional().default(5),
  schedule: scheduleSchema.optional().default(DEFAULT_SCHEDULE),
  deliveryMode: z.enum(["dry_run", "live"]).optional().default("dry_run"),
  liveSendingAuthorized: z.boolean().optional().default(false),
  inboundSyncEnabled: z.boolean().optional().default(false),
  maxBounceRatePct: z.number().min(1).max(25).optional().default(5),
});

const mailboxToggleSchema = z.strictObject({
  mailboxId: z.string().trim().min(1).max(128),
  reason: z.string().trim().max(400).optional().default(""),
});

const setCredentialsSchema = z.strictObject({
  provider: z.enum(ENGAGE_PROVIDERS),
  mailboxId: z.string().trim().max(64).optional(),
  clear: z.boolean().optional().default(false),
  credentials: z.record(z.string(), z.unknown()).optional(),
});

const sequenceStepSchema = z.strictObject({
  delayDays: z.number().int().min(0).max(90),
  channel: z.enum(ENGAGE_CHANNELS),
  subject: z.string().trim().max(240).optional().default(""),
  body: z.string().trim().min(1).max(6000),
  templateName: z.string().trim().max(128).optional().default(""),
  templateLanguage: z.string().trim().max(16).optional().default("en_US"),
  taskOwner: z.enum(["staff", "client"]).optional().default("staff"),
});

const saveSequenceSchema = z.strictObject({
  sequenceId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(180),
  mailboxId: z.string().trim().max(128).optional().default(""),
  messageType: z.enum(MESSAGE_TYPES).optional().default("outreach"),
  experimentId: z.string().trim().max(128).optional().default(""),
  stopOnReply: z.boolean().optional().default(true),
  stopOnDomainReply: z.boolean().optional().default(false),
  schedule: scheduleSchema.optional().default(DEFAULT_SCHEDULE),
  steps: z.array(sequenceStepSchema).min(1).max(10),
});

const sequenceIdSchema = z.strictObject({
  sequenceId: z.string().trim().min(1).max(128),
});

const enrollSequenceSchema = z.strictObject({
  sequenceId: z.string().trim().min(1).max(128),
  targetId: z.string().trim().min(1).max(128),
  contactId: z.string().trim().max(128).optional(),
  email: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional(),
  phone: z.string().trim().max(32).optional(),
  linkedin: z.string().trim().max(300).optional(),
  recipientName: z.string().trim().max(160).optional(),
  variant: z.string().trim().max(64).optional(),
});

const stopEnrollmentSchema = z.strictObject({
  enrollmentId: z.string().trim().min(1).max(128),
  reason: z.string().trim().max(400).optional().default("Stopped manually by staff"),
});

const whatsappOptInSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  contactId: z.string().trim().max(128).optional().default(""),
  phone: z.string().trim().min(7).max(32),
  recipientName: z.string().trim().max(160).optional().default(""),
  optInStatus: z.enum(["opted_in", "opted_out"]),
  optInSource: z.string().trim().min(2).max(160),
  optInEvidence: z.string().trim().min(2).max(800),
});

const createManualTaskSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  contactId: z.string().trim().max(128).optional().default(""),
  channel: z.enum(["linkedin", "phone"]),
  owner: z.enum(["staff", "client"]).optional().default("staff"),
  messageType: z.enum(MESSAGE_TYPES).optional().default("outreach"),
  title: z.string().trim().min(1).max(200),
  script: z.string().trim().min(1).max(4000),
  note: z.string().trim().max(1000).optional().default(""),
  due: z.union([z.literal(""), z.iso.date(), z.iso.datetime({ offset: true })]).optional().default(""),
  phone: z.string().trim().max(32).optional().default(""),
  linkedin: z.string().trim().max(300).optional().default(""),
  recipientName: z.string().trim().max(160).optional().default(""),
  experimentId: z.string().trim().max(128).optional().default(""),
  variant: z.string().trim().max(64).optional().default(""),
});

const completeManualTaskSchema = z.strictObject({
  taskId: z.string().trim().min(1).max(128),
  outcomeType: z.enum([
    "connected",
    "voicemail",
    "replied_positive",
    "replied_objection",
    "meeting_booked",
    "no_answer",
    "wrong_number",
    "opted_out",
  ]),
  outcome: z.string().trim().min(1).max(2000),
});

const syncInboxSchema = z.strictObject({
  mailboxId: z.string().trim().max(128).optional(),
  force: z.boolean().optional().default(true),
  maxResults: z.number().int().min(1).max(50).optional().default(25),
});

const ingestReplySchema = z.strictObject({
  channel: z.enum(ENGAGE_CHANNELS),
  targetId: z.string().trim().max(128).optional().default(""),
  outboundMessageId: z.string().trim().max(128).optional().default(""),
  mailboxId: z.string().trim().max(128).optional().default(""),
  fromEmail: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional().default(""),
  fromName: z.string().trim().max(160).optional().default(""),
  fromPhone: z.string().trim().max(32).optional().default(""),
  subject: z.string().trim().max(240).optional().default(""),
  body: z.string().trim().min(1).max(8000),
  threadId: z.string().trim().max(240).optional().default(""),
  inReplyTo: z.string().trim().max(240).optional().default(""),
});

const classifyMessageSchema = z.strictObject({
  messageId: z.string().trim().min(1).max(128),
  intentOverride: z.enum(INBOUND_INTENTS).optional(),
  useAi: z.boolean().optional().default(false),
});

const suggestFollowupSchema = z.strictObject({
  messageId: z.string().trim().min(1).max(128),
  useAi: z.boolean().optional().default(false),
});

const routeInboxActionSchema = z.strictObject({
  messageId: z.string().trim().min(1).max(128),
  route: z.enum([
    "draft_reply",
    "create_meeting",
    "create_deal",
    "create_task",
    "suppress",
    "archive",
  ]),
  note: z.string().trim().max(1000).optional().default(""),
  due: z.union([z.literal(""), z.iso.date(), z.iso.datetime({ offset: true })]).optional().default(""),
  dealValue: z.number().int().min(0).max(1_000_000_000).optional().default(0),
  taskOwner: z.enum(["staff", "client"]).optional().default("staff"),
});

const addSuppressionSchema = z.strictObject({
  scope: z.enum(SUPPRESSION_SCOPES).optional().default("global"),
  kind: z.enum(SUPPRESSION_KINDS),
  value: z.string().trim().min(1).max(320),
  reason: z.enum(SUPPRESSION_REASONS),
  note: z.string().trim().max(500).optional().default(""),
});

const removeSuppressionSchema = z.strictObject({
  suppressionId: z.string().trim().min(1).max(128),
  overrideCompliance: z.boolean().optional().default(false),
});

const recordBounceSchema = z.strictObject({
  email: z.string().trim().max(320).pipe(z.email()),
  bounceType: z.enum(["hard", "soft"]).optional().default("hard"),
  messageId: z.string().trim().max(128).optional().default(""),
  mailboxId: z.string().trim().max(128).optional().default(""),
  reason: z.string().trim().max(400).optional().default("SMTP delivery bounce"),
});

const recordUnsubscribeSchema = z.strictObject({
  email: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional().default(""),
  phone: z.string().trim().max(32).optional().default(""),
  scope: z.enum(SUPPRESSION_SCOPES).optional().default("global"),
  note: z.string().trim().max(400).optional().default("Unsubscribe recorded by staff"),
});

const saveExperimentSchema = z.strictObject({
  experimentId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(180),
  status: z.enum(["active", "paused", "completed"]).optional().default("active"),
  metric: z.string().trim().min(1).max(80).optional().default("positive_reply_rate"),
  minSample: z.number().int().min(5).max(5000).optional().default(25),
  winner: z.string().trim().max(64).optional(),
  variants: z
    .array(
      z.strictObject({
        id: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .regex(/^[A-Za-z0-9_-]+$/),
        label: z.string().trim().min(1).max(100),
        guidance: z.string().trim().max(600).optional().default(""),
      }),
    )
    .min(2)
    .max(6),
});

function parseInput<T extends z.ZodTypeAny>(schema: T, payload: unknown): z.infer<T> {
  const res = schema.safeParse(payload ?? {});
  if (!res.success) {
    throw new Problem(
      res.error.issues[0]?.message || "Invalid engage request payload.",
      400,
    );
  }
  return res.data;
}

// =============================================================================
// Status & Analytics Snapshot
// =============================================================================

function buildEngageStatus(clientId: string) {
  const clientItems = items(clientId);
  const mailboxes = clientItems.filter((i) => i.kind === "mailbox");
  const healthReports = mailboxes.map((mb) =>
    computeMailboxHealth(clientId, mb, clientItems),
  );
  const credentials = ENGAGE_PROVIDERS.map((p) => getCredentialStatus(clientId, p));
  const suppressions = listSuppressionsForClient(clientId);

  const experiments = clientItems.filter((i) => i.kind === "experiment");
  const messages = clientItems.filter((i) => i.kind === "message");
  const experimentStats = experiments.map((exp) => {
    const variants = parseExperimentVariants(exp);
    const breakdown = variants.map((v) => {
      const sent = messages.filter(
        (m) =>
          m.status === "sent" &&
          m.data.experimentId === exp.id &&
          m.data.variant === v.id,
      );
      const replies = messages.filter(
        (m) =>
          m.status === "received" &&
          m.data.experimentId === exp.id &&
          m.data.variant === v.id &&
          m.data.intent !== "bounce" &&
          m.data.intent !== "ooo",
      );
      const positive = replies.filter((r) =>
        Boolean(POSITIVE_INTENT_MAP[String(r.data.intent || "")]),
      );
      return {
        id: v.id,
        label: v.label,
        sent: sent.length,
        replies: replies.length,
        positive: positive.length,
        replyRatePct:
          sent.length > 0 ? Number(((replies.length / sent.length) * 100).toFixed(1)) : 0,
        positiveRatePct:
          sent.length > 0 ? Number(((positive.length / sent.length) * 100).toFixed(1)) : 0,
      };
    });
    return {
      id: exp.id,
      title: exp.title,
      status: exp.status,
      winner: typeof exp.data.winner === "string" ? exp.data.winner : "",
      variants: breakdown,
    };
  });

  return {
    killSwitchActive: isLiveSendKillSwitchEnabled(),
    credentials,
    mailboxes: healthReports,
    suppressions,
    experiments: experimentStats,
  };
}

// =============================================================================
// Main Section Entry Point: execute(ctx, action, payload)
// =============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "status": {
      return buildEngageStatus(clientId);
    }

    case "draft": {
      const input = parseInput(draftSchema, payload);
      const clientItems = items(clientId);
      const target = findTarget(ctx.campaign, input.targetId);
      if (!target) {
        throw new Problem("Target not found in this client campaign.", 404);
      }
      const contact = findContactForTarget(clientItems, target.id, input.contactId);
      assertTargetEligible(ctx.campaign, target, input.messageType, "draft", contact);

      const recipientEmail =
        input.email ||
        (typeof contact?.data.email === "string" ? contact.data.email : "");
      const recipientPhone =
        input.phone ||
        (typeof contact?.data.phone === "string" ? contact.data.phone : "");
      const recipientLinkedin =
        typeof contact?.data.linkedin === "string" ? contact.data.linkedin : "";

      assertNotSuppressed(clientId, {
        email: recipientEmail || undefined,
        phone: recipientPhone || undefined,
        targetId: target.id,
      });

      const assignment = assignExperimentVariant({
        clientId,
        clientItems,
        experimentId: input.experimentId,
        explicitVariant: input.variant,
        unitKey: target.id || recipientEmail || recipientPhone,
      });

      const knowledgeContext = extractKnowledgeSnippet(
        clientId,
        `${target.company} ${target.angle} ${ctx.campaign.offer}`,
      );

      let subject = input.subject || "";
      let body = input.body || "";
      let generatedBy: "manual" | "ai" | "template" = "manual";

      if (!body) {
        if (input.useAi) {
          requireAdmin(ctx, "run AI-assisted drafting");
          const aiOut = await generateAiDraft({
            campaign: ctx.campaign,
            target,
            contact,
            channel: input.channel,
            messageType: input.messageType,
            variantGuidance: assignment.guidance,
            knowledgeContext,
          });
          subject = subject || aiOut.subject;
          body = aiOut.body;
          generatedBy = "ai";
        } else {
          const det = resolveTemplateCopy({
            campaign: ctx.campaign,
            target,
            contact,
            messageType: input.messageType,
            variantGuidance: assignment.guidance,
            knowledgeSnippet: knowledgeContext,
          });
          subject = subject || det.subject;
          body = det.body;
          generatedBy = "template";
        }
      }

      assertNoPlaceholders([
        { label: "subject", value: subject },
        { label: "body", value: body },
      ]);

      const copyHash = computeCopyHash({
        channel: input.channel,
        messageType: input.messageType,
        subject,
        body,
        templateName: input.templateName,
        templateLanguage: input.templateLanguage,
      });

      const saved = put(clientId, {
        kind: "message",
        title: `${input.messageType === "introduction" ? "Introduction" : "Outreach"} · ${target.company}${contact?.title ? ` (${contact.title})` : ""}`,
        targetId: target.id,
        status: "draft",
        due: "",
        data: {
          channel: input.channel,
          messageType: input.messageType,
          subject,
          body,
          copyHash,
          email: recipientEmail ? normalizeEmail(recipientEmail) : "",
          phone: recipientPhone ? normalizePhone(recipientPhone) || recipientPhone : "",
          linkedin: recipientLinkedin,
          contactId: contact?.id || "",
          recipientName: contact?.title || target.buyer || "",
          templateName: input.templateName || "",
          templateLanguage: input.templateLanguage || "en_US",
          intent: "",
          deliveryStatus: "draft",
          experimentId: assignment.experimentId,
          variant: assignment.variant,
          variantLabel: assignment.variantLabel,
          approvalId: "",
          approvalStatus: "unrequested",
          knowledgeUsed: Boolean(knowledgeContext),
          generatedBy,
          createdBy: ctx.actor,
        },
      });
      audit(clientId, ctx.actor, `engage:draft:${input.messageType}:${saved.id}`);
      return saved;
    }

    case "update_draft": {
      const input = parseInput(updateDraftSchema, payload);
      const existing = items(clientId, "message").find((m) => m.id === input.messageId);
      if (!existing) throw new Problem("Draft message not found.", 404);
      if (existing.status !== "draft") {
        throw new Problem("Only draft messages can be edited.", 409);
      }

      const channel = (input.channel || existing.data.channel || "email") as EngageChannel;
      const messageType = (
        input.messageType ||
        existing.data.messageType ||
        "outreach"
      ) as MessageType;
      const subject =
        input.subject !== undefined
          ? input.subject
          : String(existing.data.subject || "");
      const body =
        input.body !== undefined ? input.body : String(existing.data.body || "");
      const templateName =
        input.templateName !== undefined
          ? input.templateName
          : String(existing.data.templateName || "");
      const templateLanguage =
        input.templateLanguage !== undefined
          ? input.templateLanguage
          : String(existing.data.templateLanguage || "en_US");

      const newHash = computeCopyHash({
        channel,
        messageType,
        subject,
        body,
        templateName,
        templateLanguage,
      });
      const copyChanged = newHash !== String(existing.data.copyHash || "");
      const placeholders = [
        ...findPlaceholders(subject),
        ...findPlaceholders(body),
      ];

      const updated = put(
        clientId,
        {
          kind: "message",
          title: existing.title,
          targetId: existing.targetId,
          status: "draft",
          due: existing.due,
          data: {
            ...existing.data,
            channel,
            messageType,
            subject,
            body,
            copyHash: newHash,
            placeholders,
            email:
              input.email !== undefined
                ? input.email
                  ? normalizeEmail(input.email)
                  : ""
                : existing.data.email,
            phone:
              input.phone !== undefined
                ? normalizePhone(input.phone) || input.phone
                : existing.data.phone,
            recipientName:
              input.recipientName !== undefined
                ? input.recipientName
                : existing.data.recipientName,
            templateName,
            templateLanguage,
            approvalStatus: copyChanged
              ? existing.data.approvalId
                ? "stale"
                : "unrequested"
              : existing.data.approvalStatus,
            editedBy: ctx.actor,
            editedAt: new Date().toISOString(),
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `engage:update_draft:${updated.id}`);
      return updated;
    }

    case "request_approval": {
      const input = parseInput(requestApprovalSchema, payload);
      const clientItems = items(clientId);
      const ttlDays = input.expiresInDays ?? DEFAULT_APPROVAL_TTL_DAYS;
      const expiresAt = new Date(
        Date.now() + ttlDays * 24 * 60 * 60 * 1000,
      ).toISOString();

      if (input.messageId) {
        const msg = clientItems.find(
          (i) => i.kind === "message" && i.id === input.messageId,
        );
        if (!msg || msg.status !== "draft") {
          throw new Problem("Draft message not found.", 404);
        }
        const channel = String(msg.data.channel || "email");
        const messageType = (
          msg.data.messageType === "introduction" ? "introduction" : "outreach"
        ) as MessageType;
        const subject = String(msg.data.subject || "");
        const body = String(msg.data.body || "");
        const templateName = String(msg.data.templateName || "");
        const templateLanguage = String(msg.data.templateLanguage || "en_US");

        if (!body.trim() || (channel === "email" && !subject.trim())) {
          throw new Problem("Complete subject and body before requesting approval.", 400);
        }
        assertNoPlaceholders([
          { label: "subject", value: subject },
          { label: "body", value: body },
        ]);

        const target = msg.targetId ? findTarget(ctx.campaign, msg.targetId) : undefined;
        const contact = findContactForTarget(
          clientItems,
          msg.targetId,
          typeof msg.data.contactId === "string" ? msg.data.contactId : undefined,
        );
        assertTargetEligible(ctx.campaign, target, messageType, "draft", contact);

        const copyHash = computeCopyHash({
          channel,
          messageType,
          subject,
          body,
          templateName,
          templateLanguage,
        });

        const approval = put(clientId, {
          kind: "approval",
          title: `Approve ${messageType === "introduction" ? "agreed introduction" : "outreach"} · ${msg.title}`,
          targetId: msg.targetId,
          status: "pending",
          due: expiresAt.slice(0, 10),
          data: {
            scope: "engage",
            audience: "engage",
            note:
              input.note ||
              `${channel.toUpperCase()} ${messageType}: "${subject || msg.title}" — ${body.slice(0, 260)}`,
            subject,
            preview: body.slice(0, 500),
            channel,
            messageType,
            messageId: msg.id,
            copyHash,
            expiresAt,
            requestedBy: ctx.actor,
          },
        });

        put(
          clientId,
          {
            kind: "message",
            title: msg.title,
            targetId: msg.targetId,
            status: "draft",
            due: msg.due,
            data: {
              ...msg.data,
              copyHash,
              approvalId: approval.id,
              approvalStatus: "pending",
            },
          },
          msg.id,
        );
        audit(clientId, ctx.actor, `engage:request_approval:message:${msg.id}`);
        return approval;
      }

      // Sequence approval
      const seq = clientItems.find(
        (i) => i.kind === "sequence" && i.id === input.sequenceId,
      );
      if (!seq) throw new Problem("Sequence not found.", 404);
      const steps = Array.isArray(seq.data.steps)
        ? (seq.data.steps as SequenceStep[])
        : [];
      if (steps.length === 0) {
        throw new Problem("Sequence must contain at least one step.", 400);
      }
      for (const s of steps) {
        assertNoPlaceholders([
          { label: `step ${s.stepIndex + 1} subject`, value: s.subject || "" },
          { label: `step ${s.stepIndex + 1} body`, value: s.body || "" },
        ]);
      }
      const messageType = (
        seq.data.messageType === "introduction" ? "introduction" : "outreach"
      ) as MessageType;
      const copyHash = computeSequenceHash(messageType, steps);

      const approval = put(clientId, {
        kind: "approval",
        title: `Approve sequence · ${seq.title}`,
        targetId: "",
        status: "pending",
        due: expiresAt.slice(0, 10),
        data: {
          scope: "engage",
          audience: "engage",
          note:
            input.note ||
            `${steps.length}-step ${messageType} sequence "${seq.title}".`,
          sequenceId: seq.id,
          messageType,
          stepCount: steps.length,
          copyHash,
          expiresAt,
          requestedBy: ctx.actor,
        },
      });

      put(
        clientId,
        {
          kind: "sequence",
          title: seq.title,
          targetId: "",
          status: "pending_approval",
          due: "",
          data: {
            ...seq.data,
            copyHash,
            approvalId: approval.id,
            adminAuthorized: false,
          },
        },
        seq.id,
      );
      audit(clientId, ctx.actor, `engage:request_approval:sequence:${seq.id}`);
      return approval;
    }

    case "decide_approval": {
      const input = parseInput(decideApprovalSchema, payload);
      const clientItems = items(clientId);
      const approval = clientItems.find(
        (i) => i.kind === "approval" && i.id === input.approvalId,
      );
      if (!approval) throw new Problem("Approval item not found.", 404);
      if (!isEngageExecutionApproval(approval)) {
        throw new Problem(
          "This approval does not belong to engagement execution and cannot be decided in Engage.",
          403,
        );
      }
      if (approval.status !== "pending") {
        throw new Problem(
          `Approval is already '${approval.status}'. Request a fresh approval if copy changed.`,
          409,
        );
      }

      const linkedMsgId =
        typeof approval.data.messageId === "string" ? approval.data.messageId : "";
      const linkedSeqId =
        typeof approval.data.sequenceId === "string" ? approval.data.sequenceId : "";

      if (input.decision === "approved") {
        const expStr =
          typeof approval.data.expiresAt === "string" ? approval.data.expiresAt : "";
        if (expStr && Date.parse(expStr) <= Date.now()) {
          throw new Problem(
            "Cannot approve: approval request has already expired. Request a fresh approval.",
            409,
          );
        }
        const expectedHash =
          typeof approval.data.copyHash === "string" ? approval.data.copyHash : "";
        if (linkedMsgId) {
          const msg = clientItems.find(
            (i) => i.kind === "message" && i.id === linkedMsgId,
          );
          if (!msg) throw new Problem("Linked message no longer exists.", 404);
          const msgType = (
            msg.data.messageType === "introduction" ? "introduction" : "outreach"
          ) as MessageType;
          const target = msg.targetId ? findTarget(ctx.campaign, msg.targetId) : undefined;
          const contact = findContactForTarget(
            clientItems,
            msg.targetId,
            typeof msg.data.contactId === "string" ? msg.data.contactId : undefined,
          );
          assertTargetEligible(ctx.campaign, target, msgType, "draft", contact);
          const currentHash = computeCopyHash({
            channel: String(msg.data.channel || "email"),
            messageType: msgType,
            subject: String(msg.data.subject || ""),
            body: String(msg.data.body || ""),
            templateName: String(msg.data.templateName || ""),
            templateLanguage: String(msg.data.templateLanguage || "en_US"),
          });
          if (!expectedHash || currentHash !== expectedHash) {
            throw new Problem(
              "Cannot approve: draft copy changed after approval was requested.",
              409,
            );
          }
          assertNoPlaceholders([
            { label: "subject", value: String(msg.data.subject || "") },
            { label: "body", value: String(msg.data.body || "") },
          ]);
        } else if (linkedSeqId) {
          const seq = clientItems.find(
            (i) => i.kind === "sequence" && i.id === linkedSeqId,
          );
          if (!seq) throw new Problem("Linked sequence no longer exists.", 404);
          const steps = Array.isArray(seq.data.steps)
            ? (seq.data.steps as SequenceStep[])
            : [];
          const currentHash = computeSequenceHash(
            seq.data.messageType === "introduction" ? "introduction" : "outreach",
            steps,
          );
          if (!expectedHash || currentHash !== expectedHash) {
            throw new Problem(
              "Cannot approve: sequence steps changed after approval was requested.",
              409,
            );
          }
        }
      }

      const updatedApproval = put(
        clientId,
        {
          kind: "approval",
          title: approval.title,
          targetId: approval.targetId,
          status: input.decision,
          due: approval.due,
          data: {
            ...approval.data,
            reason: input.reason || "",
            decidedBy: ctx.actor,
            decidedAt: new Date().toISOString(),
          },
        },
        approval.id,
      );

      if (linkedMsgId) {
        const msg = clientItems.find(
          (i) => i.kind === "message" && i.id === linkedMsgId,
        );
        if (msg && msg.status === "draft") {
          put(
            clientId,
            {
              kind: "message",
              title: msg.title,
              targetId: msg.targetId,
              status: "draft",
              due: msg.due,
              data: {
                ...msg.data,
                approvalStatus: input.decision,
              },
            },
            msg.id,
          );
        }
      }

      audit(clientId, ctx.actor, `engage:approval_${input.decision}:${approval.id}`);
      return updatedApproval;
    }

    case "send_message": {
      const input = parseInput(sendMessageSchema, payload);
      const clientItems = items(clientId);
      const msg = clientItems.find(
        (i) => i.kind === "message" && i.id === input.messageId,
      );
      if (!msg) throw new Problem("Message not found.", 404);
      if (msg.status !== "draft") {
        throw new Problem(
          `Message is already '${msg.status}' and cannot be sent again.`,
          409,
        );
      }

      const channel = String(msg.data.channel || "email");
      if (channel !== "email" && channel !== "whatsapp") {
        throw new Problem(
          `Channel '${channel}' is executed via manual tasks, not automated sending.`,
          400,
        );
      }

      const mailbox = clientItems.find(
        (i) => i.kind === "mailbox" && i.id === input.mailboxId,
      );
      if (!mailbox) throw new Problem("Mailbox not found.", 404);

      const messageType = (
        msg.data.messageType === "introduction" ? "introduction" : "outreach"
      ) as MessageType;
      const subject = String(msg.data.subject || "");
      const body = String(msg.data.body || "");
      const templateName = String(msg.data.templateName || "");
      const templateLanguage = String(msg.data.templateLanguage || "en_US");
      const copyHash = computeCopyHash({
        channel,
        messageType,
        subject,
        body,
        templateName,
        templateLanguage,
      });

      const sendResult = await executeAuthorizedSend({
        ctx,
        clientItems,
        mailbox,
        channel,
        messageType,
        targetId: msg.targetId,
        contactId:
          typeof msg.data.contactId === "string" ? msg.data.contactId : undefined,
        recipientEmail: String(msg.data.email || ""),
        recipientPhone: String(msg.data.phone || ""),
        subject,
        body,
        templateName,
        templateLanguage,
        approvalId: String(msg.data.approvalId || ""),
        expectedCopyHash: copyHash,
        dedupeKey: `msg:${clientId}:${msg.id}`,
        messageId: msg.id,
        inReplyTo:
          typeof msg.data.inReplyTo === "string" ? msg.data.inReplyTo : undefined,
        threadId:
          typeof msg.data.threadId === "string" ? msg.data.threadId : undefined,
        enforceSchedule: input.enforceSchedule,
      });

      const updated = put(
        clientId,
        {
          kind: "message",
          title: msg.title,
          targetId: msg.targetId,
          status: "sent",
          due: "",
          data: {
            ...msg.data,
            copyHash,
            deliveryStatus: "sent",
            mailboxId: mailbox.id,
            provider: mailbox.data.provider,
            providerMessageId: sendResult.providerMessageId,
            threadId: sendResult.threadId,
            internetMessageId: sendResult.internetMessageId,
            sentAt: sendResult.sentAt,
            sentBy: ctx.actor,
            lastError: "",
          },
        },
        msg.id,
      );

      audit(clientId, ctx.actor, `engage:send:${channel}:${msg.id}`);
      return updated;
    }

    case "save_mailbox": {
      requireAdmin(ctx, "configure mailboxes or sending authorization");
      const input = parseInput(saveMailboxSchema, payload);

      if (
        (input.provider === "gmail" || input.provider === "microsoft365") &&
        !input.email
      ) {
        throw new Problem("Sender email address is required for Gmail / Microsoft 365 mailboxes.", 400);
      }
      if (input.provider === "whatsapp" && !normalizePhone(input.phoneNumber)) {
        throw new Problem("Valid E.164 business phone number is required for WhatsApp.", 400);
      }

      const existing = input.mailboxId
        ? items(clientId, "mailbox").find((m) => m.id === input.mailboxId)
        : undefined;
      if (input.mailboxId && !existing) {
        throw new Problem("Mailbox not found.", 404);
      }

      // Fail closed: live sending cannot be authorized unless valid credentials are already configured.
      if (input.liveSendingAuthorized || input.deliveryMode === "live") {
        const cred = getCredentialStatus(clientId, input.provider, input.mailboxId);
        if (!cred.configured) {
          throw new Problem(
            `Configure valid ${input.provider} credentials before authorizing live sending.`,
            412,
          );
        }
      }

      const now = new Date().toISOString();
      const saved = put(
        clientId,
        {
          kind: "mailbox",
          title: input.title,
          targetId: "",
          status: existing?.status === "paused" ? "paused" : "active",
          due: "",
          data: {
            provider: input.provider,
            email: input.email ? normalizeEmail(input.email) : "",
            fromName: input.fromName,
            phoneNumber: input.phoneNumber ? normalizePhone(input.phoneNumber) : "",
            dailyLimit: input.dailyLimit,
            hourlyLimit: input.hourlyLimit,
            minGapSeconds: input.minGapSeconds,
            warmupEnabled: input.warmupEnabled,
            warmupStartDate:
              input.warmupStartDate ||
              (typeof existing?.data.warmupStartDate === "string"
                ? existing.data.warmupStartDate
                : now.slice(0, 10)),
            warmupStepPerDay: input.warmupStepPerDay,
            schedule: input.schedule,
            deliveryMode: input.liveSendingAuthorized ? input.deliveryMode : "dry_run",
            liveSendingAuthorized: input.liveSendingAuthorized,
            inboundSyncEnabled: input.inboundSyncEnabled,
            maxBounceRatePct: input.maxBounceRatePct,
            authorizedByAdmin: true,
            authorizedBy: ctx.actor,
            authorizedAt: now,
            lastSyncAt:
              typeof existing?.data.lastSyncAt === "string"
                ? existing.data.lastSyncAt
                : "",
            lastSyncError:
              typeof existing?.data.lastSyncError === "string"
                ? existing.data.lastSyncError
                : "",
            pausedReason:
              typeof existing?.data.pausedReason === "string"
                ? existing.data.pausedReason
                : "",
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `engage:save_mailbox:${input.provider}:${saved.id}`);
      return saved;
    }

    case "pause_mailbox": {
      const input = parseInput(mailboxToggleSchema, payload);
      const mb = items(clientId, "mailbox").find((m) => m.id === input.mailboxId);
      if (!mb) throw new Problem("Mailbox not found.", 404);
      const updated = put(
        clientId,
        {
          kind: "mailbox",
          title: mb.title,
          targetId: "",
          status: "paused",
          due: "",
          data: {
            ...mb.data,
            pausedReason: input.reason || `Paused by ${ctx.actor}`,
            pausedAt: new Date().toISOString(),
          },
        },
        mb.id,
      );
      audit(clientId, ctx.actor, `engage:pause_mailbox:${mb.id}`);
      return updated;
    }

    case "resume_mailbox": {
      requireAdmin(ctx, "resume a paused mailbox");
      const input = parseInput(mailboxToggleSchema, payload);
      const mb = items(clientId, "mailbox").find((m) => m.id === input.mailboxId);
      if (!mb) throw new Problem("Mailbox not found.", 404);
      const updated = put(
        clientId,
        {
          kind: "mailbox",
          title: mb.title,
          targetId: "",
          status: "active",
          due: "",
          data: {
            ...mb.data,
            pausedReason: "",
            resumedBy: ctx.actor,
            resumedAt: new Date().toISOString(),
          },
        },
        mb.id,
      );
      audit(clientId, ctx.actor, `engage:resume_mailbox:${mb.id}`);
      return updated;
    }

    case "set_credentials": {
      requireAdmin(ctx, "store or clear provider credentials");
      const input = parseInput(setCredentialsSchema, payload);
      try {
        if (input.clear) {
          saveClientProviderCredentials(
            clientId,
            input.provider,
            null,
            input.mailboxId || undefined,
          );
          audit(clientId, ctx.actor, `engage:clear_credentials:${input.provider}`);
        } else {
          if (!input.credentials) {
            throw new Problem("Provide credentials object or set clear=true.", 400);
          }
          saveClientProviderCredentials(
            clientId,
            input.provider,
            input.credentials,
            input.mailboxId || undefined,
          );
          audit(clientId, ctx.actor, `engage:set_credentials:${input.provider}`);
        }
      } catch (err) {
        throw new Problem(
          redactSecrets(
            err instanceof Error ? err.message : "Failed to save credentials.",
          ),
          400,
        );
      }
      return getCredentialStatus(clientId, input.provider, input.mailboxId || undefined);
    }

    case "record_whatsapp_optin": {
      const input = parseInput(whatsappOptInSchema, payload);
      const normPhone = normalizePhone(input.phone);
      if (!normPhone) {
        throw new Problem("Provide a valid E.164 phone number (e.g. +14155550199).", 400);
      }

      const existing = items(clientId, "whatsapp_consent").find(
        (c) =>
          typeof c.data.phone === "string" &&
          normalizePhone(c.data.phone) === normPhone,
      );
      const now = new Date().toISOString();
      const saved = put(
        clientId,
        {
          kind: "whatsapp_consent",
          title: `WhatsApp ${input.optInStatus === "opted_in" ? "Opt-In" : "Opt-Out"} · ${input.recipientName || normPhone}`,
          targetId: input.targetId || existing?.targetId || "",
          status: input.optInStatus,
          due: "",
          data: {
            phone: normPhone,
            contactId: input.contactId || String(existing?.data.contactId || ""),
            recipientName:
              input.recipientName || String(existing?.data.recipientName || ""),
            optInStatus: input.optInStatus,
            optInSource: input.optInSource,
            optInEvidence: input.optInEvidence,
            optInAt:
              input.optInStatus === "opted_in"
                ? now
                : String(existing?.data.optInAt || ""),
            optedOutAt: input.optInStatus === "opted_out" ? now : "",
            lastInboundAt: String(existing?.data.lastInboundAt || ""),
            recordedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      if (input.optInStatus === "opted_out") {
        upsertSuppression({
          scope: "global",
          clientId,
          kind: "phone",
          value: normPhone,
          reason: "unsubscribe",
          note: `WhatsApp opt-out (${input.optInSource}): ${input.optInEvidence}`,
          createdBy: ctx.actor,
        });
        stopActiveEnrollmentsForSuppression({
          scope: "global",
          clientId,
          kind: "phone",
          value: normPhone,
          reason: "unsubscribe",
        });
      }

      audit(clientId, ctx.actor, `engage:whatsapp_${input.optInStatus}:${saved.id}`);
      return saved;
    }

    case "create_manual_task": {
      const input = parseInput(createManualTaskSchema, payload);
      if (input.owner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Managed mode does not allow assigning manual outreach tasks to clients. Switch to Assisted mode or assign to staff.",
          403,
        );
      }
      const clientItems = items(clientId);
      const target = findTarget(ctx.campaign, input.targetId);
      if (!target) throw new Problem("Target not found.", 404);
      const contact = findContactForTarget(clientItems, target.id, input.contactId);
      assertTargetEligible(ctx.campaign, target, input.messageType, "draft", contact);

      const phone = input.phone || String(contact?.data.phone || "");
      const email = String(contact?.data.email || "");
      assertNotSuppressed(clientId, {
        email: email || undefined,
        phone: phone || undefined,
        targetId: target.id,
      });
      assertNoPlaceholders([
        { label: "title", value: input.title },
        { label: "script", value: input.script },
      ]);

      const assignment = assignExperimentVariant({
        clientId,
        clientItems,
        experimentId: input.experimentId || undefined,
        explicitVariant: input.variant || undefined,
        unitKey: target.id || phone || email,
      });

      const task = put(clientId, {
        kind: "task",
        title: input.title,
        targetId: target.id,
        status: "open",
        due: input.due,
        data: {
          owner: input.owner,
          channel: input.channel,
          messageType: input.messageType,
          script: input.script,
          note:
            input.note ||
            `${input.channel.toUpperCase()} manual ${input.messageType} for ${target.company}.`,
          contactId: contact?.id || input.contactId,
          recipientName: input.recipientName || contact?.title || target.buyer || "",
          phone: phone ? normalizePhone(phone) || phone : "",
          linkedin: input.linkedin || String(contact?.data.linkedin || ""),
          experimentId: assignment.experimentId,
          variant: assignment.variant,
          variantLabel: assignment.variantLabel,
          createdBy: ctx.actor,
        },
      });
      audit(clientId, ctx.actor, `engage:manual_task:${input.channel}:${task.id}`);
      return task;
    }

    case "complete_manual_task": {
      const input = parseInput(completeManualTaskSchema, payload);
      const clientItems = items(clientId);
      const task = clientItems.find(
        (i) => i.kind === "task" && i.id === input.taskId,
      );
      if (!task) throw new Problem("Manual task not found.", 404);

      const channel = (
        task.data.channel === "phone" || task.data.channel === "linkedin"
          ? task.data.channel
          : "phone"
      ) as "linkedin" | "phone";

      const completed = put(
        clientId,
        {
          kind: "task",
          title: task.title,
          targetId: task.targetId,
          status: "done",
          due: task.due,
          data: {
            ...task.data,
            outcome: input.outcome,
            outcomeType: input.outcomeType,
            completedBy: ctx.actor,
            completedAt: new Date().toISOString(),
          },
        },
        task.id,
      );

      // Log outbound execution touch for analytics linkage
      const sentTouch = put(clientId, {
        kind: "message",
        title: `${channel === "linkedin" ? "LinkedIn" : "Phone"} · ${task.title}`,
        targetId: task.targetId,
        status: "sent",
        due: "",
        data: {
          channel,
          messageType:
            task.data.messageType === "introduction" ? "introduction" : "outreach",
          subject: task.title,
          body: String(task.data.script || task.data.note || ""),
          email: "",
          phone: String(task.data.phone || ""),
          linkedin: String(task.data.linkedin || ""),
          recipientName: String(task.data.recipientName || ""),
          intent: "",
          deliveryStatus: "sent",
          experimentId: String(task.data.experimentId || ""),
          variant: String(task.data.variant || ""),
          variantLabel: String(task.data.variantLabel || ""),
          sourceTaskId: task.id,
          sentAt: new Date().toISOString(),
          sentBy: ctx.actor,
        },
      });

      if (input.outcomeType === "opted_out") {
        const phone = String(task.data.phone || "");
        if (phone && normalizePhone(phone)) {
          upsertSuppression({
            scope: "global",
            clientId,
            kind: "phone",
            value: phone,
            reason: "unsubscribe",
            note: `Opted out during ${channel} task (${task.id}): ${input.outcome}`,
            createdBy: ctx.actor,
          });
          stopActiveEnrollmentsForSuppression({
            scope: "global",
            clientId,
            kind: "phone",
            value: phone,
            reason: "unsubscribe",
          });
        } else if (task.targetId) {
          upsertSuppression({
            scope: "client",
            clientId,
            kind: "target",
            value: task.targetId,
            reason: "unsubscribe",
            note: `Opted out during ${channel} task (${task.id}): ${input.outcome}`,
            createdBy: ctx.actor,
          });
          stopActiveEnrollmentsForSuppression({
            scope: "client",
            clientId,
            kind: "target",
            value: task.targetId,
            reason: "unsubscribe",
          });
        }
      } else if (
        input.outcomeType === "replied_positive" ||
        input.outcomeType === "replied_objection" ||
        input.outcomeType === "meeting_booked"
      ) {
        recordInboundAndSideEffects({
          campaign: ctx.campaign,
          actor: ctx.actor,
          channel,
          outboundMessageId: sentTouch.id,
          targetId: task.targetId,
          fromPhone: String(task.data.phone || ""),
          fromName: String(task.data.recipientName || ""),
          subject: `${channel === "linkedin" ? "LinkedIn" : "Phone"} outcome · ${task.title}`,
          body: input.outcome,
        });
      }

      // Advance sequence enrollment if this task was spawned by a sequence step
      const enrollmentId =
        typeof task.data.enrollmentId === "string" ? task.data.enrollmentId : "";
      if (enrollmentId && input.outcomeType !== "opted_out") {
        const enr = items(clientId, "enrollment").find((e) => e.id === enrollmentId);
        const seq =
          enr && typeof enr.data.sequenceId === "string"
            ? items(clientId, "sequence").find((s) => s.id === enr.data.sequenceId)
            : undefined;
        if (enr && enr.status === "active" && seq) {
          const steps = Array.isArray(seq.data.steps)
            ? (seq.data.steps as SequenceStep[])
            : [];
          const nextIdx = Number(enr.data.nextStepIndex || 0) + 1;
          const schedule = parseScheduleFromData(seq.data.schedule);
          if (nextIdx >= steps.length) {
            put(
              clientId,
              {
                kind: "enrollment",
                title: enr.title,
                targetId: enr.targetId,
                status: "completed",
                due: "",
                data: {
                  ...enr.data,
                  nextStepIndex: nextIdx,
                  awaitingTaskId: "",
                  completedAt: new Date().toISOString(),
                },
              },
              enr.id,
            );
          } else {
            put(
              clientId,
              {
                kind: "enrollment",
                title: enr.title,
                targetId: enr.targetId,
                status: "active",
                due: nextScheduledIso(new Date(), steps[nextIdx].delayDays, schedule),
                data: {
                  ...enr.data,
                  nextStepIndex: nextIdx,
                  awaitingTaskId: "",
                },
              },
              enr.id,
            );
          }
        }
      }

      audit(clientId, ctx.actor, `engage:complete_task:${input.outcomeType}:${task.id}`);
      return completed;
    }

    case "save_sequence": {
      const input = parseInput(saveSequenceSchema, payload);
      const clientItems = items(clientId);

      const normalizedSteps: SequenceStep[] = input.steps.map((s, idx) => {
        if (s.channel === "email" && !s.subject.trim()) {
          throw new Problem(`Step ${idx + 1} (email) requires a subject.`, 400);
        }
        if (s.taskOwner === "client" && ctx.service.mode !== "assisted") {
          throw new Problem(
            `Step ${idx + 1}: client-owned manual tasks require Assisted mode.`,
            403,
          );
        }
        assertNoPlaceholders([
          { label: `step ${idx + 1} subject`, value: s.subject },
          { label: `step ${idx + 1} body`, value: s.body },
        ]);
        return { ...s, stepIndex: idx };
      });

      const needsMailbox = normalizedSteps.some(
        (s) => s.channel === "email" || s.channel === "whatsapp",
      );
      if (needsMailbox && input.mailboxId) {
        const mb = clientItems.find(
          (i) => i.kind === "mailbox" && i.id === input.mailboxId,
        );
        if (!mb) throw new Problem("Selected sequence mailbox not found.", 404);
      }

      const existing = input.sequenceId
        ? clientItems.find((i) => i.kind === "sequence" && i.id === input.sequenceId)
        : undefined;
      if (input.sequenceId && !existing) {
        throw new Problem("Sequence not found.", 404);
      }

      const copyHash = computeSequenceHash(input.messageType, normalizedSteps);
      const changed = !existing || String(existing.data.copyHash || "") !== copyHash;

      // Any step change invalidates prior approval and admin authorization (fail closed).
      const saved = put(
        clientId,
        {
          kind: "sequence",
          title: input.title,
          targetId: "",
          status: changed ? "draft" : existing.status,
          due: "",
          data: {
            mailboxId: input.mailboxId,
            messageType: input.messageType,
            experimentId: input.experimentId,
            stopOnReply: input.stopOnReply,
            stopOnDomainReply: input.stopOnDomainReply,
            schedule: input.schedule,
            steps: normalizedSteps,
            copyHash,
            approvalId: changed ? "" : String(existing.data.approvalId || ""),
            adminAuthorized: changed ? false : existing.data.adminAuthorized === true,
            authorizedBy: changed ? "" : String(existing.data.authorizedBy || ""),
            authorizedAt: changed ? "" : String(existing.data.authorizedAt || ""),
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, `engage:save_sequence:${saved.id}`);
      return saved;
    }

    case "authorize_sequence": {
      requireAdmin(ctx, "authorize automated sequence execution");
      const input = parseInput(sequenceIdSchema, payload);
      const clientItems = items(clientId);
      const seq = clientItems.find(
        (i) => i.kind === "sequence" && i.id === input.sequenceId,
      );
      if (!seq) throw new Problem("Sequence not found.", 404);

      if (!ctx.campaign.audienceApproved || !ctx.campaign.copyApproved) {
        throw new Problem(
          "Campaign audience and copy must be approved before authorizing a sequence.",
          409,
        );
      }

      const steps = Array.isArray(seq.data.steps)
        ? (seq.data.steps as SequenceStep[])
        : [];
      if (steps.length === 0) throw new Problem("Sequence has no steps.", 400);
      for (const s of steps) {
        assertNoPlaceholders([
          { label: `step ${s.stepIndex + 1} subject`, value: s.subject || "" },
          { label: `step ${s.stepIndex + 1} body`, value: s.body || "" },
        ]);
      }

      const messageType = (
        seq.data.messageType === "introduction" ? "introduction" : "outreach"
      ) as MessageType;
      const currentHash = computeSequenceHash(messageType, steps);
      assertApprovalValid(
        clientItems,
        String(seq.data.approvalId || ""),
        currentHash,
        { sequenceId: seq.id },
      );

      const hasAutomatedStep = steps.some(
        (s) => s.channel === "email" || s.channel === "whatsapp",
      );
      if (hasAutomatedStep) {
        const mbId = String(seq.data.mailboxId || "");
        const mb = clientItems.find((i) => i.kind === "mailbox" && i.id === mbId);
        if (!mb) {
          throw new Problem(
            "Select an active, admin-authorized mailbox before activating a sequence with automated sends.",
            409,
          );
        }
        if (
          mb.status !== "active" ||
          mb.data.authorizedByAdmin !== true ||
          mb.data.liveSendingAuthorized !== true ||
          mb.data.deliveryMode !== "live"
        ) {
          throw new Problem(
            `Mailbox '${mb.title}' must be active and admin-authorized for live sending before activating this sequence.`,
            409,
          );
        }
      }

      const activated = put(
        clientId,
        {
          kind: "sequence",
          title: seq.title,
          targetId: "",
          status: "active",
          due: "",
          data: {
            ...seq.data,
            copyHash: currentHash,
            adminAuthorized: true,
            authorizedBy: ctx.actor,
            authorizedAt: new Date().toISOString(),
          },
        },
        seq.id,
      );
      audit(clientId, ctx.actor, `engage:authorize_sequence:${seq.id}`);
      return activated;
    }

    case "pause_sequence": {
      const input = parseInput(sequenceIdSchema, payload);
      const seq = items(clientId, "sequence").find((s) => s.id === input.sequenceId);
      if (!seq) throw new Problem("Sequence not found.", 404);
      const paused = put(
        clientId,
        {
          kind: "sequence",
          title: seq.title,
          targetId: "",
          status: "paused",
          due: "",
          data: {
            ...seq.data,
            pausedBy: ctx.actor,
            pausedAt: new Date().toISOString(),
          },
        },
        seq.id,
      );
      audit(clientId, ctx.actor, `engage:pause_sequence:${seq.id}`);
      return paused;
    }

    case "enroll_sequence": {
      const input = parseInput(enrollSequenceSchema, payload);
      const clientItems = items(clientId);
      const seq = clientItems.find(
        (i) => i.kind === "sequence" && i.id === input.sequenceId,
      );
      if (!seq) throw new Problem("Sequence not found.", 404);
      const target = findTarget(ctx.campaign, input.targetId);
      if (!target) throw new Problem("Target not found.", 404);
      const contact = findContactForTarget(clientItems, target.id, input.contactId);

      const messageType = (
        seq.data.messageType === "introduction" ? "introduction" : "outreach"
      ) as MessageType;
      assertTargetEligible(ctx.campaign, target, messageType, "enroll", contact);

      const email = input.email
        ? normalizeEmail(input.email)
        : typeof contact?.data.email === "string" && contact.data.email
          ? normalizeEmail(contact.data.email)
          : "";
      const phone = input.phone
        ? normalizePhone(input.phone)
        : typeof contact?.data.phone === "string" && contact.data.phone
          ? normalizePhone(contact.data.phone)
          : "";
      const linkedin =
        input.linkedin ||
        (typeof contact?.data.linkedin === "string" ? contact.data.linkedin : "");

      assertNotSuppressed(clientId, {
        email: email || undefined,
        phone: phone || undefined,
        targetId: target.id,
      });

      const steps = Array.isArray(seq.data.steps)
        ? (seq.data.steps as SequenceStep[])
        : [];
      if (steps.some((s) => s.channel === "email") && !email) {
        throw new Problem("Sequence contains an email step; provide a recipient email.", 400);
      }
      if (steps.some((s) => s.channel === "whatsapp") && !phone) {
        throw new Problem("Sequence contains a WhatsApp step; provide a recipient phone.", 400);
      }

      // Dedupe active enrollment for the same sequence + target/recipient
      const duplicate = clientItems.find(
        (i) =>
          i.kind === "enrollment" &&
          i.status === "active" &&
          i.data.sequenceId === seq.id &&
          i.targetId === target.id &&
          ((email && String(i.data.email || "") === email) ||
            (phone && String(i.data.phone || "") === phone) ||
            (!email && !phone)),
      );
      if (duplicate) {
        throw new Problem(
          `${target.company} is already actively enrolled in '${seq.title}'.`,
          409,
        );
      }

      const assignment = assignExperimentVariant({
        clientId,
        clientItems,
        experimentId:
          typeof seq.data.experimentId === "string" && seq.data.experimentId
            ? seq.data.experimentId
            : undefined,
        explicitVariant: input.variant,
        unitKey: target.id || email || phone,
      });

      const schedule = parseScheduleFromData(seq.data.schedule);
      const firstDelay = steps[0]?.delayDays ?? 0;
      const firstDue = nextScheduledIso(new Date(), firstDelay, schedule);

      const enrolled = put(clientId, {
        kind: "enrollment",
        title: `${target.company} → ${seq.title}`,
        targetId: target.id,
        status: "active",
        due: firstDue,
        data: {
          sequenceId: seq.id,
          sequenceTitle: seq.title,
          contactId: contact?.id || input.contactId || "",
          recipientName: input.recipientName || contact?.title || target.buyer || "",
          email,
          phone,
          linkedin,
          nextStepIndex: 0,
          totalSteps: steps.length,
          awaitingTaskId: "",
          experimentId: assignment.experimentId,
          variant: assignment.variant,
          variantLabel: assignment.variantLabel,
          enrolledBy: ctx.actor,
          enrolledAt: new Date().toISOString(),
        },
      });
      audit(clientId, ctx.actor, `engage:enroll:${seq.id}:${target.id}`);
      return enrolled;
    }

    case "stop_enrollment": {
      const input = parseInput(stopEnrollmentSchema, payload);
      const enr = items(clientId, "enrollment").find((e) => e.id === input.enrollmentId);
      if (!enr) throw new Problem("Enrollment not found.", 404);
      const updated = put(
        clientId,
        {
          kind: "enrollment",
          title: enr.title,
          targetId: enr.targetId,
          status: "stopped_manual",
          due: "",
          data: {
            ...enr.data,
            stopReason: input.reason,
            stoppedBy: ctx.actor,
            stoppedAt: new Date().toISOString(),
          },
        },
        enr.id,
      );
      audit(clientId, ctx.actor, `engage:stop_enrollment:${enr.id}`);
      return updated;
    }

    case "sync_inbox": {
      const input = parseInput(syncInboxSchema, payload);
      const mailboxes = items(clientId, "mailbox").filter((m) =>
        input.mailboxId
          ? m.id === input.mailboxId
          : m.status === "active" &&
            m.data.authorizedByAdmin === true &&
            m.data.inboundSyncEnabled === true &&
            (m.data.provider === "gmail" || m.data.provider === "microsoft365"),
      );
      if (mailboxes.length === 0) {
        throw new Problem(
          "No admin-authorized Gmail or Microsoft 365 mailbox with inbound sync enabled was found.",
          404,
        );
      }
      const results = [];
      for (const mb of mailboxes) {
        const res = await syncMailboxInbound(ctx, mb, {
          force: input.force,
          maxResults: input.maxResults,
        });
        results.push(res);
      }
      audit(clientId, ctx.actor, `engage:sync_inbox:${results.length}`);
      return { synced: results };
    }

    case "ingest_reply": {
      const input = parseInput(ingestReplySchema, payload);
      const res = recordInboundAndSideEffects({
        campaign: ctx.campaign,
        actor: ctx.actor,
        channel: input.channel,
        targetId: input.targetId || undefined,
        outboundMessageId: input.outboundMessageId || undefined,
        mailboxId: input.mailboxId || undefined,
        fromEmail: input.fromEmail || undefined,
        fromName: input.fromName || undefined,
        fromPhone: input.fromPhone || undefined,
        subject: input.subject,
        body: input.body,
        threadId: input.threadId || undefined,
        inReplyTo: input.inReplyTo || undefined,
      });
      audit(clientId, ctx.actor, `engage:ingest_reply:${res.message.id}`);
      return res;
    }

    case "classify_message": {
      const input = parseInput(classifyMessageSchema, payload);
      const clientItems = items(clientId);
      const msg = clientItems.find(
        (i) => i.kind === "message" && i.id === input.messageId,
      );
      if (!msg || msg.status !== "received") {
        throw new Problem("Inbound message not found.", 404);
      }

      let intent: InboundIntent;
      let confidence = 1;
      let reasons: string[] = [];
      let suggestedAction:
        | "create_meeting"
        | "create_deal"
        | "create_task"
        | "draft_reply"
        | "suppress"
        | "archive" = "draft_reply";

      if (input.intentOverride) {
        intent = input.intentOverride;
        reasons = [`Manually classified by ${ctx.actor}`];
        suggestedAction =
          intent === "meeting"
            ? "create_meeting"
            : intent === "positive"
              ? "create_deal"
              : intent === "unsubscribe" || intent === "bounce"
                ? "suppress"
                : intent === "referral" || intent === "not_now"
                  ? "create_task"
                  : intent === "ooo"
                    ? "archive"
                    : "draft_reply";
      } else if (input.useAi) {
        requireAdmin(ctx, "run AI inbox classification");
        const { response } = await generate(
          `Classify this B2B inbound reply into one intent from ${JSON.stringify(INBOUND_INTENTS)}.\nOutput JSON ONLY: {"intent":"...","confidence":0.0,"reason":"..."}\nSubject: ${String(msg.data.subject || "")}\nBody: ${String(msg.data.body || "").slice(0, 1800)}`,
          { config: { responseMimeType: "application/json", maxOutputTokens: 200, temperature: 0.1 } },
        );
        const aiText = (response.text || "").trim();
        const parsed = JSON.parse(aiText) as {
          intent?: string;
          confidence?: number;
          reason?: string;
        };
        if (!INBOUND_INTENTS.includes(parsed.intent as InboundIntent)) {
          throw new Problem("AI classifier returned an unsupported intent.", 502);
        }
        intent = parsed.intent as InboundIntent;
        confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.85)));
        reasons = [String(parsed.reason || "AI classification")];
        suggestedAction =
          intent === "meeting"
            ? "create_meeting"
            : intent === "positive"
              ? "create_deal"
              : intent === "unsubscribe" || intent === "bounce"
                ? "suppress"
                : intent === "referral" || intent === "not_now"
                  ? "create_task"
                  : intent === "ooo"
                    ? "archive"
                    : "draft_reply";
      } else {
        const cls = classifyInboundReply({
          subject: String(msg.data.subject || ""),
          body: String(msg.data.body || ""),
          fromEmail: String(msg.data.fromEmail || msg.data.email || ""),
        });
        intent = cls.intent;
        confidence = cls.confidence;
        reasons = cls.reasons;
        suggestedAction = cls.suggestedAction;
      }

      const target = msg.targetId ? findTarget(ctx.campaign, msg.targetId) : undefined;
      const knowledgeSnippet = extractKnowledgeSnippet(
        clientId,
        `${target?.company || ""} ${String(msg.data.subject || "")} ${String(msg.data.body || "").slice(0, 200)}`,
      );
      const followup = buildDeterministicFollowup({
        campaign: ctx.campaign,
        target,
        senderName: String(msg.data.fromName || ""),
        intent,
        inboundBody: String(msg.data.body || ""),
        knowledgeSnippet,
      });

      const updated = put(
        clientId,
        {
          kind: "message",
          title: msg.title,
          targetId: msg.targetId,
          status: "received",
          due: "",
          data: {
            ...msg.data,
            intent,
            intentConfidence: confidence,
            intentReasons: reasons,
            suggestedAction,
            suggestedFollowup: followup,
          },
        },
        msg.id,
      );

      // Apply compliance side effects if classified as unsubscribe or bounce
      const email = String(msg.data.email || "");
      const phone = String(msg.data.phone || "");
      if (intent === "unsubscribe" || intent === "bounce") {
        const kind: SuppressionKind = email ? "email" : phone ? "phone" : "target";
        const val = email || phone || msg.targetId;
        if (val) {
          upsertSuppression({
            scope: kind === "target" ? "client" : "global",
            clientId,
            kind,
            value: val,
            reason: intent,
            note: `Classified as ${intent} on message ${msg.id}.`,
            createdBy: ctx.actor,
          });
          stopActiveEnrollmentsForSuppression({
            scope: kind === "target" ? "client" : "global",
            clientId,
            kind,
            value: val,
            reason: intent,
          });
        }
      }

      audit(clientId, ctx.actor, `engage:classify:${intent}:${msg.id}`);
      return updated;
    }

    case "suggest_followup": {
      const input = parseInput(suggestFollowupSchema, payload);
      const msg = items(clientId, "message").find((m) => m.id === input.messageId);
      if (!msg || msg.status !== "received") {
        throw new Problem("Inbound message not found.", 404);
      }
      const target = msg.targetId ? findTarget(ctx.campaign, msg.targetId) : undefined;
      const intent = (
        INBOUND_INTENTS.includes(msg.data.intent as InboundIntent)
          ? msg.data.intent
          : "neutral"
      ) as InboundIntent;
      const knowledgeSnippet = extractKnowledgeSnippet(
        clientId,
        `${target?.company || ""} ${String(msg.data.subject || "")} ${String(msg.data.body || "").slice(0, 240)}`,
      );

      let followup: { subject: string; body: string };
      if (input.useAi) {
        requireAdmin(ctx, "generate AI follow-up suggestions");
        const { response } = await generate(
          [
            `Draft a concise, factual B2B reply to this inbound message.`,
            `NEVER use placeholders like [name], [device], {{var}}, TBD.`,
            `Output JSON ONLY: {"subject":"...","body":"..."}`,
            `Client: ${campaignDisplayName(ctx.campaign)} (${ctx.campaign.offer})`,
            `Intent: ${intent}`,
            `Inbound subject: ${String(msg.data.subject || "")}`,
            `Inbound body: ${String(msg.data.body || "").slice(0, 1500)}`,
            knowledgeSnippet ? `Approved knowledge: ${knowledgeSnippet}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          { config: { responseMimeType: "application/json", maxOutputTokens: 450, temperature: 0.3 } },
        );
        const aiText = (response.text || "").trim();
        const parsed = JSON.parse(aiText) as { subject?: unknown; body?: unknown };
        followup = {
          subject: String(parsed.subject || `Re: ${String(msg.data.subject || "")}`).trim(),
          body: String(parsed.body || "").trim(),
        };
        assertNoPlaceholders([
          { label: "subject", value: followup.subject },
          { label: "body", value: followup.body },
        ]);
      } else {
        followup = buildDeterministicFollowup({
          campaign: ctx.campaign,
          target,
          senderName: String(msg.data.fromName || ""),
          intent,
          inboundBody: String(msg.data.body || ""),
          knowledgeSnippet,
        });
      }

      const updated = put(
        clientId,
        {
          kind: "message",
          title: msg.title,
          targetId: msg.targetId,
          status: "received",
          due: "",
          data: {
            ...msg.data,
            suggestedFollowup: followup,
          },
        },
        msg.id,
      );
      audit(clientId, ctx.actor, `engage:suggest_followup:${msg.id}`);
      return updated;
    }

    case "route_inbox_action": {
      const input = parseInput(routeInboxActionSchema, payload);
      const clientItems = items(clientId);
      const msg = clientItems.find(
        (i) => i.kind === "message" && i.id === input.messageId,
      );
      if (!msg || msg.status !== "received") {
        throw new Problem("Inbound message not found.", 404);
      }

      const target = msg.targetId ? findTarget(ctx.campaign, msg.targetId) : undefined;
      const targetName = target?.company || String(msg.data.fromName || msg.data.email || "Prospect");
      let created: Item | null = null;

      if (input.route === "draft_reply") {
        const channel = (
          ENGAGE_CHANNELS.includes(msg.data.channel as EngageChannel)
            ? msg.data.channel
            : "email"
        ) as EngageChannel;
        const suggested = msg.data.suggestedFollowup as
          | { subject?: string; body?: string }
          | undefined;
        const subject =
          suggested?.subject || `Re: ${String(msg.data.subject || targetName)}`;
        const body =
          suggested?.body ||
          input.note ||
          `Hi ${String(msg.data.fromName || "there").split(/\s+/)[0]}, thank you for replying. Happy to share more detail or coordinate a short call at your convenience.`;
        assertNoPlaceholders([
          { label: "subject", value: subject },
          { label: "body", value: body },
        ]);
        const copyHash = computeCopyHash({
          channel,
          messageType: "outreach",
          subject,
          body,
        });
        created = put(clientId, {
          kind: "message",
          title: `Reply · ${targetName}`,
          targetId: msg.targetId,
          status: "draft",
          due: "",
          data: {
            channel,
            messageType: "outreach",
            subject,
            body,
            copyHash,
            email: String(msg.data.email || ""),
            phone: String(msg.data.phone || ""),
            recipientName: String(msg.data.fromName || ""),
            threadId: String(msg.data.threadId || ""),
            inReplyTo: String(msg.data.internetMessageId || ""),
            replyToMessageId: msg.id,
            experimentId: String(msg.data.experimentId || ""),
            variant: String(msg.data.variant || ""),
            variantLabel: String(msg.data.variantLabel || ""),
            intent: "",
            deliveryStatus: "draft",
            approvalId: "",
            approvalStatus: "unrequested",
            createdBy: ctx.actor,
          },
        });
      } else if (input.route === "create_meeting") {
        created = put(clientId, {
          kind: "meeting",
          title: `Discovery call · ${targetName}`,
          targetId: msg.targetId,
          status: "scheduled",
          due: input.due,
          data: {
            sourceMessageId: msg.id,
            channel: String(msg.data.channel || "email"),
            email: String(msg.data.email || ""),
            contactName: String(msg.data.fromName || ""),
            note: input.note || `Routed from inbound ${String(msg.data.intent || "reply")}.`,
            createdBy: ctx.actor,
          },
        });
      } else if (input.route === "create_deal") {
        created = put(clientId, {
          kind: "deal",
          title: `${targetName} · ${ctx.campaign.offer || "Opportunity"}`.slice(0, 180),
          targetId: msg.targetId,
          status: "qualified",
          due: input.due,
          data: {
            value: input.dealValue,
            source: `engage:${String(msg.data.channel || "email")}`,
            attribution: "sourced",
            sourceMessageId: msg.id,
            experimentId: String(msg.data.experimentId || ""),
            variant: String(msg.data.variant || ""),
            note: input.note || `Qualified from inbound ${String(msg.data.intent || "reply")}.`,
            createdBy: ctx.actor,
          },
        });
      } else if (input.route === "create_task") {
        if (input.taskOwner === "client" && ctx.service.mode !== "assisted") {
          throw new Problem(
            "Client-owned tasks require Assisted mode; assign to staff instead.",
            403,
          );
        }
        created = put(clientId, {
          kind: "task",
          title: `Follow up · ${targetName}`,
          targetId: msg.targetId,
          status: "open",
          due: input.due,
          data: {
            owner: input.taskOwner,
            channel: String(msg.data.channel || "email"),
            sourceMessageId: msg.id,
            note:
              input.note ||
              `Follow up on inbound ${String(msg.data.intent || "reply")} from ${targetName}.`,
            createdBy: ctx.actor,
          },
        });
      } else if (input.route === "suppress") {
        const email = String(msg.data.email || "");
        const phone = String(msg.data.phone || "");
        const kind: SuppressionKind = email ? "email" : phone ? "phone" : "target";
        const value = email || phone || msg.targetId;
        if (!value) {
          throw new Problem("Message has no email, phone, or target to suppress.", 400);
        }
        upsertSuppression({
          scope: kind === "target" ? "client" : "global",
          clientId,
          kind,
          value,
          reason:
            msg.data.intent === "bounce"
              ? "bounce"
              : msg.data.intent === "unsubscribe"
                ? "unsubscribe"
                : "do_not_contact",
          note: input.note || `Suppressed from unified inbox message ${msg.id}.`,
          createdBy: ctx.actor,
        });
        stopActiveEnrollmentsForSuppression({
          scope: kind === "target" ? "client" : "global",
          clientId,
          kind,
          value,
          reason: "unsubscribe",
        });
      }

      put(
        clientId,
        {
          kind: "message",
          title: msg.title,
          targetId: msg.targetId,
          status: "received",
          due: "",
          data: {
            ...msg.data,
            triageStatus: "resolved",
            routedTo: {
              route: input.route,
              itemId: created?.id || "",
              itemKind: created?.kind || "",
              at: new Date().toISOString(),
              by: ctx.actor,
            },
          },
        },
        msg.id,
      );

      audit(clientId, ctx.actor, `engage:route:${input.route}:${msg.id}`);
      return { routed: input.route, created };
    }

    case "add_suppression": {
      const input = parseInput(addSuppressionSchema, payload);
      const record = upsertSuppression({
        scope: input.scope,
        clientId,
        kind: input.kind,
        value: input.value,
        reason: input.reason,
        note: input.note,
        createdBy: ctx.actor,
      });
      const stoppedEnrollments = stopActiveEnrollmentsForSuppression({
        scope: input.scope,
        clientId,
        kind: input.kind,
        value: record.value,
        reason: input.reason,
      });
      audit(
        clientId,
        ctx.actor,
        `engage:add_suppression:${input.scope}:${input.kind}:${input.reason}`,
      );
      return { suppression: record, stoppedEnrollments };
    }

    case "remove_suppression": {
      const input = parseInput(removeSuppressionSchema, payload);
      const existing = getSuppressionById(input.suppressionId);
      if (!existing) throw new Problem("Suppression record not found.", 404);
      if (existing.scope === "global") {
        requireAdmin(ctx, "remove a cross-campaign global suppression");
      } else if (existing.clientId !== clientId) {
        throw new Problem("Suppression does not belong to this client.", 403);
      }
      if (
        (existing.reason === "unsubscribe" || existing.reason === "complaint") &&
        !(ctx.role === "admin" && input.overrideCompliance)
      ) {
        throw new Problem(
          "Compliance suppressions (unsubscribe / complaint) can only be removed by an admin with explicit compliance override.",
          403,
        );
      }
      deleteSuppressionById(existing.id);
      audit(clientId, ctx.actor, `engage:remove_suppression:${existing.kind}`);
      return { removed: existing.id };
    }

    case "record_bounce": {
      const input = parseInput(recordBounceSchema, payload);
      const normEmail = normalizeEmail(input.email);
      markDispatchBouncedByProviderOrMessage(clientId, {
        messageId: input.messageId || undefined,
        recipient: normEmail,
      });

      let suppressed = false;
      let stoppedEnrollments = 0;
      if (input.bounceType === "hard") {
        upsertSuppression({
          scope: "global",
          clientId,
          kind: "email",
          value: normEmail,
          reason: "bounce",
          note: input.reason,
          createdBy: ctx.actor,
        });
        stoppedEnrollments = stopActiveEnrollmentsForSuppression({
          scope: "global",
          clientId,
          kind: "email",
          value: normEmail,
          reason: "bounce",
        });
        suppressed = true;
      }

      if (input.mailboxId) {
        const mb = items(clientId, "mailbox").find((m) => m.id === input.mailboxId);
        if (mb) enforceMailboxHealthGuard(clientId, mb, items(clientId), ctx.actor);
      }

      audit(clientId, ctx.actor, `engage:record_bounce:${input.bounceType}`);
      return { email: normEmail, bounceType: input.bounceType, suppressed, stoppedEnrollments };
    }

    case "record_unsubscribe": {
      const input = parseInput(recordUnsubscribeSchema, payload);
      if (!input.email && !input.phone) {
        throw new Problem("Provide an email or phone number to unsubscribe.", 400);
      }
      const results = [];
      let stoppedEnrollments = 0;
      if (input.email) {
        const rec = upsertSuppression({
          scope: input.scope,
          clientId,
          kind: "email",
          value: input.email,
          reason: "unsubscribe",
          note: input.note,
          createdBy: ctx.actor,
        });
        stoppedEnrollments += stopActiveEnrollmentsForSuppression({
          scope: input.scope,
          clientId,
          kind: "email",
          value: rec.value,
          reason: "unsubscribe",
        });
        results.push(rec);
      }
      if (input.phone) {
        const rec = upsertSuppression({
          scope: input.scope,
          clientId,
          kind: "phone",
          value: input.phone,
          reason: "unsubscribe",
          note: input.note,
          createdBy: ctx.actor,
        });
        stoppedEnrollments += stopActiveEnrollmentsForSuppression({
          scope: input.scope,
          clientId,
          kind: "phone",
          value: rec.value,
          reason: "unsubscribe",
        });
        results.push(rec);
      }
      audit(clientId, ctx.actor, `engage:record_unsubscribe:${input.scope}`);
      return { suppressions: results, stoppedEnrollments };
    }

    case "save_experiment": {
      const input = parseInput(saveExperimentSchema, payload);
      const ids = new Set(input.variants.map((v) => v.id));
      if (ids.size !== input.variants.length) {
        throw new Problem("Experiment variant IDs must be unique.", 400);
      }
      if (input.winner && !ids.has(input.winner)) {
        throw new Problem("Winner must match one of the variant IDs.", 400);
      }
      const existing = input.experimentId
        ? items(clientId, "experiment").find((e) => e.id === input.experimentId)
        : undefined;
      if (input.experimentId && !existing) {
        throw new Problem("Experiment not found.", 404);
      }
      const saved = put(
        clientId,
        {
          kind: "experiment",
          title: input.title,
          targetId: "",
          status: input.status,
          due: "",
          data: {
            metric: input.metric,
            minSample: input.minSample,
            variants: input.variants,
            ...(input.winner ? { winner: input.winner } : {}),
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, `engage:save_experiment:${saved.id}`);
      return saved;
    }

    case "delete_draft": {
      const input = parseInput(
        z.strictObject({ messageId: z.string().trim().min(1).max(128) }),
        payload,
      );
      const msg = items(clientId, "message").find((m) => m.id === input.messageId);
      if (!msg) throw new Problem("Draft message not found.", 404);
      if (msg.status !== "draft") {
        throw new Problem("Sent or received messages cannot be deleted.", 409);
      }
      remove(clientId, "message", msg.id);
      audit(clientId, ctx.actor, `engage:delete_draft:${msg.id}`);
      return { deleted: msg.id };
    }

    default:
      throw new Problem(`Unknown engage action '${action}'.`, 400);
  }
}

// =============================================================================
// Scheduled Worker Entry Point: tick(ctx)
// Called once/minute per client with ctx.actor='system', ctx.role='manager'.
// Zero cost by default; runs ONLY explicitly admin-authorized syncs & sequences.
// =============================================================================

export async function tick(ctx: Context): Promise<void> {
  const clientId = ctx.campaign.id;
  const now = new Date();
  const nowMs = now.getTime();
  const clientItems = items(clientId);

  // 1. Admin-authorized inbound sync for Gmail & Microsoft 365 mailboxes
  const syncMailboxes = clientItems.filter(
    (i) =>
      i.kind === "mailbox" &&
      i.status === "active" &&
      i.data.authorizedByAdmin === true &&
      i.data.inboundSyncEnabled === true &&
      (i.data.provider === "gmail" || i.data.provider === "microsoft365"),
  );
  for (const mb of syncMailboxes) {
    const provider = mb.data.provider as EngageProvider;
    if (!resolveProviderCredentials(clientId, provider, mb.id)) continue;
    try {
      await syncMailboxInbound(ctx, mb, { force: false, maxResults: 20 });
    } catch {
      // Sanitized error already recorded on mailbox; fail closed and continue safely.
    }
  }

  // 2. Admin-authorized approved sequence execution
  const activeSequences = clientItems.filter(
    (i) =>
      i.kind === "sequence" &&
      i.status === "active" &&
      i.data.adminAuthorized === true,
  );
  if (activeSequences.length === 0) return;

  // Refresh items after inbound sync so stop-on-reply & suppressions are up to date!
  const freshItems = items(clientId);
  const mailboxMap = new Map(
    freshItems.filter((i) => i.kind === "mailbox").map((m) => [m.id, m]),
  );
  const enrollments = freshItems.filter(
    (i) => i.kind === "enrollment" && i.status === "active",
  );
  const receivedMessages = freshItems.filter(
    (i) =>
      i.kind === "message" &&
      i.status === "received" &&
      i.data.intent !== "ooo" &&
      i.data.intent !== "bounce",
  );

  for (const seq of activeSequences) {
    // Re-check campaign approvals at tick time
    if (!ctx.campaign.audienceApproved || !ctx.campaign.copyApproved) continue;

    const steps = Array.isArray(seq.data.steps)
      ? (seq.data.steps as SequenceStep[])
      : [];
    if (steps.length === 0) continue;

    const messageType = (
      seq.data.messageType === "introduction" ? "introduction" : "outreach"
    ) as MessageType;
    const currentHash = computeSequenceHash(messageType, steps);

    // Reject stale or expired sequence approval even at tick time!
    try {
      assertApprovalValid(
        freshItems,
        String(seq.data.approvalId || ""),
        currentHash,
        { sequenceId: seq.id },
        nowMs,
      );
    } catch {
      put(
        clientId,
        {
          kind: "sequence",
          title: seq.title,
          targetId: "",
          status: "paused",
          due: "",
          data: {
            ...seq.data,
            adminAuthorized: false,
            pausedReason: "Auto-paused: sequence approval became stale or expired.",
            pausedAt: now.toISOString(),
          },
        },
        seq.id,
      );
      audit(clientId, ctx.actor, `engage:sequence_stale_paused:${seq.id}`);
      continue;
    }

    const schedule = parseScheduleFromData(seq.data.schedule);
    if (!isWithinSchedule(schedule, now)) continue;

    const seqEnrollments = enrollments.filter(
      (e) =>
        e.data.sequenceId === seq.id &&
        !e.data.awaitingTaskId &&
        (!e.due || Date.parse(e.due) <= nowMs),
    );

    for (const enr of seqEnrollments) {
      const stepIdx = Number(enr.data.nextStepIndex || 0);
      const step = steps[stepIdx];
      if (!step) {
        put(
          clientId,
          {
            kind: "enrollment",
            title: enr.title,
            targetId: enr.targetId,
            status: "completed",
            due: "",
            data: { ...enr.data, completedAt: now.toISOString() },
          },
          enr.id,
        );
        continue;
      }

      const email = String(enr.data.email || "");
      const phone = String(enr.data.phone || "");
      const target = enr.targetId ? findTarget(ctx.campaign, enr.targetId) : undefined;
      const contact = findContactForTarget(
        freshItems,
        enr.targetId,
        typeof enr.data.contactId === "string" ? enr.data.contactId : undefined,
      );

      // Re-check excluded/withdrawn target & contact at tick send time!
      try {
        assertTargetEligible(ctx.campaign, target, messageType, "send", contact);
      } catch (err) {
        put(
          clientId,
          {
            kind: "enrollment",
            title: enr.title,
            targetId: enr.targetId,
            status: "stopped_excluded",
            due: "",
            data: {
              ...enr.data,
              stopReason: err instanceof Error ? err.message : "Target no longer eligible.",
              stoppedAt: now.toISOString(),
            },
          },
          enr.id,
        );
        continue;
      }

      // Re-check cross-campaign & client suppressions at tick send time!
      const supp = findMatchingSuppression(clientId, {
        email: email || undefined,
        phone: phone || undefined,
        targetId: enr.targetId || undefined,
      });
      if (supp) {
        put(
          clientId,
          {
            kind: "enrollment",
            title: enr.title,
            targetId: enr.targetId,
            status: "stopped_suppression",
            due: "",
            data: {
              ...enr.data,
              stopReason: `Suppressed (${supp.scope} ${supp.reason})`,
              stoppedAt: now.toISOString(),
            },
          },
          enr.id,
        );
        continue;
      }

      // Re-check stop-on-reply
      if (seq.data.stopOnReply !== false) {
        const enrolledAtMs = Date.parse(String(enr.data.enrolledAt || enr.createdAt));
        const replied = receivedMessages.some((m) => {
          const rMs = Date.parse(String(m.data.receivedAt || m.createdAt));
          if (Number.isFinite(enrolledAtMs) && Number.isFinite(rMs) && rMs < enrolledAtMs) {
            return false;
          }
          return (
            (enr.targetId && m.targetId === enr.targetId) ||
            (email && String(m.data.email || "").toLowerCase() === email.toLowerCase()) ||
            (phone && String(m.data.phone || "") === phone)
          );
        });
        if (replied) {
          put(
            clientId,
            {
              kind: "enrollment",
              title: enr.title,
              targetId: enr.targetId,
              status: "stopped_reply",
              due: "",
              data: {
                ...enr.data,
                stopReason: "Stop-on-reply triggered.",
                stoppedAt: now.toISOString(),
              },
            },
            enr.id,
          );
          continue;
        }
      }

      // Step execution: Manual LinkedIn / Phone step -> create deduped manual task
      if (step.channel === "linkedin" || step.channel === "phone") {
        const existingTask = freshItems.find(
          (i) =>
            i.kind === "task" &&
            i.data.enrollmentId === enr.id &&
            Number(i.data.stepIndex) === stepIdx,
        );
        if (existingTask) continue;

        const owner =
          step.taskOwner === "client" && ctx.service.mode === "assisted"
            ? "client"
            : "staff";
        const task = put(clientId, {
          kind: "task",
          title: `${step.channel === "linkedin" ? "LinkedIn" : "Phone"} step ${stepIdx + 1} · ${target?.company || enr.title}`,
          targetId: enr.targetId,
          status: "open",
          due: now.toISOString().slice(0, 10),
          data: {
            owner,
            channel: step.channel,
            messageType,
            script: step.body,
            note: `Sequence "${seq.title}" step ${stepIdx + 1}.`,
            sequenceId: seq.id,
            enrollmentId: enr.id,
            stepIndex: stepIdx,
            contactId: String(enr.data.contactId || ""),
            recipientName: String(enr.data.recipientName || ""),
            phone,
            linkedin: String(enr.data.linkedin || ""),
            experimentId: String(enr.data.experimentId || ""),
            variant: String(enr.data.variant || ""),
            variantLabel: String(enr.data.variantLabel || ""),
          },
        });
        put(
          clientId,
          {
            kind: "enrollment",
            title: enr.title,
            targetId: enr.targetId,
            status: "active",
            due: enr.due,
            data: {
              ...enr.data,
              awaitingTaskId: task.id,
            },
          },
          enr.id,
        );
        audit(clientId, ctx.actor, `engage:tick_task:${seq.id}:${stepIdx}`);
        continue;
      }

      // Automated Email or WhatsApp step -> fail closed if mailbox/approval/limits/creds fail
      const mailbox = mailboxMap.get(String(seq.data.mailboxId || ""));
      if (!mailbox) continue;

      try {
        const dedupeKey = `seq:${clientId}:${seq.id}:${enr.id}:step:${stepIdx}`;
        const stepCopyHash = computeCopyHash({
          channel: step.channel,
          messageType,
          subject: step.subject || "",
          body: step.body,
          templateName: step.templateName || "",
          templateLanguage: step.templateLanguage || "en_US",
        });

        // For sequence steps, validate against sequence approval hash directly.
        if (findPlaceholders(step.subject || "").length > 0 || findPlaceholders(step.body).length > 0) {
          continue;
        }

        // Reuse executeAuthorizedSend with sequence approval check pre-verified above;
        // pass sequence approvalId & sequence hash via dedicated sequence dispatch path.
        if (isLiveSendKillSwitchEnabled()) continue;
        if (
          mailbox.status !== "active" ||
          mailbox.data.authorizedByAdmin !== true ||
          mailbox.data.liveSendingAuthorized !== true ||
          mailbox.data.deliveryMode !== "live"
        ) {
          continue;
        }
        const health = enforceMailboxHealthGuard(clientId, mailbox, freshItems, ctx.actor);
        if (health.status !== "active" || health.healthStatus === "paused_health") {
          continue;
        }
        const provider = mailbox.data.provider as EngageProvider;
        if (
          (step.channel === "email" && provider !== "gmail" && provider !== "microsoft365") ||
          (step.channel === "whatsapp" && provider !== "whatsapp")
        ) {
          continue;
        }
        const mbSchedule = parseScheduleFromData(mailbox.data.schedule);
        if (!isWithinSchedule(mbSchedule, now)) continue;

        const recipientNorm =
          step.channel === "email" ? normalizeEmail(email) : normalizePhone(phone);
        if (!recipientNorm) continue;

        let waMode: "template" | "text" = "template";
        if (step.channel === "whatsapp") {
          try {
            waMode = assertWhatsAppOptIn(
              freshItems,
              recipientNorm,
              step.templateName || "",
              nowMs,
            ).mode;
          } catch {
            continue;
          }
        }

        const resolvedCreds = resolveProviderCredentials(clientId, provider, mailbox.id);
        if (!resolvedCreds) continue;

        const claim = claimDispatchSlot({
          dedupeKey,
          clientId,
          mailboxId: mailbox.id,
          sequenceId: seq.id,
          enrollmentId: enr.id,
          targetId: enr.targetId,
          channel: step.channel,
          recipient: recipientNorm,
          dailyLimit: health.effectiveDailyLimit,
          hourlyLimit: health.hourlyLimit,
          minGapSeconds: health.minGapSeconds,
          nowMs,
        });
        if (!claim.ok) continue;

        const unsubToken =
          step.channel === "email"
            ? createUnsubscribeToken({
                clientId,
                email: recipientNorm,
                scope: "global",
              })
            : null;
        const unsubscribeUrl = buildUnsubscribeUrl(unsubToken);

        let sendRes;
        try {
          if (provider === "gmail") {
            const creds = validateCredentials("gmail", resolvedCreds.credentials);
            sendRes = await sendGmailMessage(creds, {
              fromEmail: creds.senderEmail || String(mailbox.data.email || ""),
              fromName: String(mailbox.data.fromName || ""),
              toEmail: recipientNorm,
              subject: step.subject,
              body: step.body,
              marvozMessageId: dedupeKey,
              unsubscribeUrl,
            });
          } else if (provider === "microsoft365") {
            const creds = validateCredentials("microsoft365", resolvedCreds.credentials);
            sendRes = await sendMicrosoft365Message(creds, {
              fromEmail: creds.senderEmail || String(mailbox.data.email || ""),
              fromName: String(mailbox.data.fromName || ""),
              toEmail: recipientNorm,
              subject: step.subject,
              body: step.body,
              marvozMessageId: dedupeKey,
              unsubscribeUrl,
            });
          } else {
            const creds = validateCredentials("whatsapp", resolvedCreds.credentials);
            sendRes = await sendWhatsAppMessage(creds, {
              toPhone: recipientNorm,
              mode: waMode,
              body: step.body,
              templateName: step.templateName || "",
              templateLanguage: step.templateLanguage || "en_US",
            });
          }
        } catch (err) {
          const pErr = err instanceof ProviderCallError ? err : null;
          finalizeDispatchSlot({
            dedupeKey,
            status: pErr ? (pErr.uncertain ? "uncertain" : "failed") : "uncertain",
            errorCode: pErr?.code || "tick_send_error",
          });
          continue;
        }

        const sentAt = new Date().toISOString();
        finalizeDispatchSlot({
          dedupeKey,
          status: "sent",
          providerMessageId: sendRes.providerMessageId,
          threadId: sendRes.threadId,
          sentAt,
        });

        put(clientId, {
          kind: "message",
          title: `${seq.title} · Step ${stepIdx + 1} · ${target?.company || recipientNorm}`,
          targetId: enr.targetId,
          status: "sent",
          due: "",
          data: {
            channel: step.channel,
            messageType,
            subject: step.subject,
            body: step.body,
            copyHash: stepCopyHash,
            email: step.channel === "email" ? recipientNorm : "",
            phone: step.channel === "whatsapp" ? recipientNorm : "",
            recipientName: String(enr.data.recipientName || ""),
            intent: "",
            deliveryStatus: "sent",
            mailboxId: mailbox.id,
            provider,
            providerMessageId: sendRes.providerMessageId,
            threadId: sendRes.threadId,
            internetMessageId: sendRes.internetMessageId,
            sequenceId: seq.id,
            enrollmentId: enr.id,
            stepIndex: stepIdx,
            experimentId: String(enr.data.experimentId || ""),
            variant: String(enr.data.variant || ""),
            variantLabel: String(enr.data.variantLabel || ""),
            sentAt,
            sentBy: ctx.actor,
          },
        });

        if (target) {
          if (messageType === "outreach" && target.review === "Approved") {
            updateCampaign(clientId, (cur) => ({
              ...cur,
              targets: cur.targets.map((t) =>
                t.id === target.id && t.review === "Approved"
                  ? { ...t, review: "Contacted" }
                  : t,
              ),
            }));
          } else if (
            messageType === "introduction" &&
            !target.introduced &&
            qualified(target)
          ) {
            updateCampaign(clientId, (cur) => ({
              ...cur,
              targets: cur.targets.map((t) =>
                t.id === target.id && !t.introduced && qualified(t)
                  ? { ...t, introduced: sentAt.slice(0, 10) }
                  : t,
              ),
            }));
          }
        }

        const nextIdx = stepIdx + 1;
        if (nextIdx >= steps.length) {
          put(
            clientId,
            {
              kind: "enrollment",
              title: enr.title,
              targetId: enr.targetId,
              status: "completed",
              due: "",
              data: {
                ...enr.data,
                nextStepIndex: nextIdx,
                lastSentAt: sentAt,
                completedAt: sentAt,
              },
            },
            enr.id,
          );
        } else {
          put(
            clientId,
            {
              kind: "enrollment",
              title: enr.title,
              targetId: enr.targetId,
              status: "active",
              due: nextScheduledIso(new Date(), steps[nextIdx].delayDays, schedule),
              data: {
                ...enr.data,
                nextStepIndex: nextIdx,
                lastSentAt: sentAt,
              },
            },
            enr.id,
          );
        }

        audit(clientId, ctx.actor, `engage:tick_send:${seq.id}:${stepIdx}`);
      } catch {
        // Fail closed per enrollment without interrupting remaining enrollments.
      }
    }
  }
}

// =============================================================================
// Route Helpers for Unsubscribe & WhatsApp Business Webhooks
// =============================================================================

export function applySignedUnsubscribe(token: string):
  | { ok: true; clientId: string; scope: SuppressionScope; stoppedEnrollments: number }
  | { ok: false; error: string } {
  const verified = verifyUnsubscribeToken(token);
  if (!verified) {
    return { ok: false, error: "Invalid or expired unsubscribe link." };
  }
  const campaign = readCampaign(verified.c);
  if (!campaign) {
    return { ok: false, error: "Campaign not found." };
  }
  const rec = upsertSuppression({
    scope: verified.s,
    clientId: verified.c,
    kind: "email",
    value: verified.e,
    reason: "unsubscribe",
    note: `One-click signed unsubscribe${verified.m ? ` (message ${verified.m})` : ""}.`,
    createdBy: "recipient-unsubscribe",
  });
  const stoppedEnrollments = stopActiveEnrollmentsForSuppression({
    scope: verified.s,
    clientId: verified.c,
    kind: "email",
    value: rec.value,
    reason: "unsubscribe",
  });
  audit(verified.c, "recipient", `engage:one_click_unsubscribe:${verified.s}`);
  return {
    ok: true,
    clientId: verified.c,
    scope: verified.s,
    stoppedEnrollments,
  };
}

export function processWhatsAppWebhookPayload(
  clientId: string,
  body: unknown,
): { ingested: number; statusesUpdated: number; optOuts: number } {
  const campaign = readCampaign(clientId);
  if (!campaign) {
    throw new Problem("Client campaign not found.", 404);
  }
  if (!body || typeof body !== "object") {
    return { ingested: 0, statusesUpdated: 0, optOuts: 0 };
  }
  const root = body as { entry?: Array<{ changes?: Array<{ value?: Record<string, unknown> }> }> };
  let ingested = 0;
  let statusesUpdated = 0;
  let optOuts = 0;

  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const val = change.value;
      if (!val || typeof val !== "object") continue;

      const contactsMap = new Map<string, string>();
      const rawContacts = Array.isArray(val.contacts)
        ? (val.contacts as Array<{ wa_id?: string; profile?: { name?: string } }>)
        : [];
      for (const c of rawContacts) {
        if (c?.wa_id) contactsMap.set(c.wa_id, c.profile?.name || "");
      }

      const rawMessages = Array.isArray(val.messages)
        ? (val.messages as Array<Record<string, unknown>>)
        : [];
      for (const m of rawMessages) {
        const providerMsgId = String(m.id || "");
        const fromDigits = String(m.from || "");
        const normPhone = normalizePhone(fromDigits);
        if (!normPhone) continue;
        const textObj = m.text as { body?: string } | undefined;
        const buttonObj = m.button as { text?: string } | undefined;
        const msgBody = String(textObj?.body || buttonObj?.text || "").trim();
        if (!msgBody) continue;

        const ts = Number(m.timestamp || 0);
        const receivedAt =
          ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString();

        const res = recordInboundAndSideEffects({
          campaign,
          actor: "whatsapp-webhook",
          channel: "whatsapp",
          provider: "whatsapp",
          providerMessageId: providerMsgId,
          threadId: `wa:${normPhone}`,
          fromPhone: normPhone,
          fromName: contactsMap.get(fromDigits) || "",
          subject: "WhatsApp reply",
          body: msgBody,
          receivedAt,
        });
        if (!res.duplicate) {
          ingested += 1;
          if (res.suppressed) optOuts += 1;
        }
      }

      const rawStatuses = Array.isArray(val.statuses)
        ? (val.statuses as Array<Record<string, unknown>>)
        : [];
      for (const st of rawStatuses) {
        const providerMsgId = String(st.id || "");
        const statusStr = String(st.status || "").toLowerCase();
        if (!providerMsgId || !statusStr) continue;

        if (statusStr === "failed") {
          markDispatchBouncedByProviderOrMessage(clientId, {
            providerMessageId: providerMsgId,
          });
        }

        const matched = items(clientId, "message").find(
          (msg) => msg.data.providerMessageId === providerMsgId,
        );
        if (matched) {
          put(
            clientId,
            {
              kind: "message",
              title: matched.title,
              targetId: matched.targetId,
              status: matched.status,
              due: matched.due,
              data: {
                ...matched.data,
                deliveryStatus: statusStr === "failed" ? "failed" : statusStr,
                whatsappStatusAt: new Date().toISOString(),
              },
            },
            matched.id,
          );
          statusesUpdated += 1;
        }
      }
    }
  }

  if (ingested > 0 || statusesUpdated > 0) {
    audit(clientId, "whatsapp-webhook", `engage:wa_webhook:${ingested}:${statusesUpdated}`);
  }
  return { ingested, statusesUpdated, optOuts };
}
