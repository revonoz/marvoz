import { z } from "zod";
import { generate } from "@/lib/gemini";
import { campaignDisplayName, type Campaign, type Target } from "@/lib/sales/campaign";
import { knowledgeFor } from "./knowledge";
import type { Context, Draft, Item } from "./model";
import { audit, items, Problem, put, remove } from "./store";

export const DEAL_STAGES = [
  "qualified",
  "meeting",
  "rfq",
  "proposal",
  "won",
  "lost",
] as const;
export type DealStage = (typeof DEAL_STAGES)[number];

export const DEAL_ATTRIBUTIONS = ["sourced", "influenced"] as const;
export type DealAttribution = (typeof DEAL_ATTRIBUTIONS)[number];

export const MEETING_STATUSES = ["scheduled", "held", "cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const CALENDAR_PROVIDERS = ["ics", "google", "microsoft"] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];

export const DOCUMENT_TYPES = ["proposal", "sow", "quotation"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const CRM_PROVIDERS = ["hubspot", "zoho", "salesforce"] as const;
export type CrmProvider = (typeof CRM_PROVIDERS)[number];

export const ACTIVITY_TYPES = [
  "call",
  "email",
  "meeting",
  "whatsapp",
  "linkedin",
  "note",
  "rfq",
  "demo",
  "followup",
] as const;

const STAGE_DEFAULT_PROBABILITY: Record<DealStage, number> = {
  qualified: 20,
  meeting: 35,
  rfq: 55,
  proposal: 70,
  won: 100,
  lost: 0,
};

const HUBSPOT_STAGE_MAP: Record<DealStage, string> = {
  qualified: "qualifiedtobuy",
  meeting: "presentationscheduled",
  rfq: "decisionmakerboughtin",
  proposal: "contractsent",
  won: "closedwon",
  lost: "closedlost",
};

const ZOHO_SALESFORCE_STAGE_MAP: Record<DealStage, string> = {
  qualified: "Qualification",
  meeting: "Needs Analysis",
  rfq: "Value Proposition",
  proposal: "Proposal/Price Quote",
  won: "Closed Won",
  lost: "Closed Lost",
};

const ALLOWED_ZOHO_ORIGINS: Record<string, true> = {
  "https://www.zohoapis.com": true,
  "https://www.zohoapis.in": true,
  "https://www.zohoapis.eu": true,
  "https://www.zohoapis.com.au": true,
  "https://www.zohoapis.jp": true,
  "https://www.zohoapis.ca": true,
  "https://www.zohoapis.sa": true,
};

const isoDate = z.union([z.literal(""), z.iso.date()]);
const emailSchema = z.string().trim().max(320).pipe(z.email());
const moneySchema = z.number().finite().min(0).max(1_000_000_000);

const lineItemSchema = z.strictObject({
  description: z.string().trim().min(1).max(240),
  unit: z.string().trim().min(1).max(40).default("lump sum"),
  quantity: z.number().finite().positive().max(1_000_000),
  unitPrice: moneySchema,
});

type LineItem = z.infer<typeof lineItemSchema>;

const dealSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(80).optional(),
  targetId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  status: z.enum(DEAL_STAGES).default("qualified"),
  value: moneySchema,
  source: z.string().trim().min(1).max(120).default("outbound"),
  attribution: z.enum(DEAL_ATTRIBUTIONS).default("sourced"),
  lossReason: z.string().trim().max(500).optional(),
  winNote: z.string().trim().max(1000).optional(),
  nextStep: z.string().trim().max(500).optional(),
  due: isoDate.default(""),
  probability: z.number().int().min(0).max(100).optional(),
  owner: z.string().trim().max(120).optional(),
  contactId: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(4000).optional(),
});

const dealStageSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  status: z.enum(DEAL_STAGES),
  lossReason: z.string().trim().max(500).optional(),
  winNote: z.string().trim().max(1000).optional(),
  value: moneySchema.optional(),
  due: isoDate.optional(),
  nextStep: z.string().trim().max(500).optional(),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
});

const activityLogSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(80),
  dealId: z.string().trim().max(80).optional(),
  meetingId: z.string().trim().max(80).optional(),
  type: z.enum(ACTIVITY_TYPES).default("note"),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(4000),
  outcome: z.string().trim().max(1000).optional(),
  occurredAt: z.string().trim().max(40).optional(),
  contactEmail: z.union([z.literal(""), emailSchema]).optional(),
  followupTitle: z.string().trim().max(200).optional(),
  followupDue: isoDate.optional(),
  followupOwner: z.enum(["staff", "client"]).default("staff"),
});

const followupCreateSchema = z.strictObject({
  targetId: z.string().trim().max(80).default(""),
  dealId: z.string().trim().max(80).optional(),
  meetingId: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(200),
  owner: z.enum(["staff", "client"]).default("staff"),
  due: isoDate.default(""),
  note: z.string().trim().max(2000).default(""),
  category: z.enum(["followup", "action_item"]).default("followup"),
});

const followupCompleteSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  status: z.enum(["open", "done"]),
  outcome: z.string().trim().max(2000).optional(),
});

const attendeeSchema = z.strictObject({
  name: z.string().trim().max(120).optional(),
  email: emailSchema,
});

const meetingScheduleSchema = z.strictObject({
  id: z.string().trim().min(1).max(80).optional(),
  targetId: z.string().trim().min(1).max(80),
  dealId: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(200),
  startAt: z.string().trim().min(10).max(40),
  durationMinutes: z.number().int().min(10).max(480).default(30),
  timezone: z.string().trim().min(1).max(80).default("Asia/Kolkata"),
  location: z.string().trim().max(300).default(""),
  attendees: z.array(attendeeSchema).max(25).default([]),
  agenda: z.string().trim().max(4000).default(""),
  provider: z.enum(CALENDAR_PROVIDERS).default("ics"),
  status: z.enum(MEETING_STATUSES).default("scheduled"),
  syncCalendar: z.boolean().default(false),
  advanceDeal: z.boolean().default(false),
});

const meetingUpdateSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  status: z.enum(MEETING_STATUSES).optional(),
  startAt: z.string().trim().min(10).max(40).optional(),
  durationMinutes: z.number().int().min(10).max(480).optional(),
  location: z.string().trim().max(300).optional(),
  outcomeNote: z.string().trim().max(2000).optional(),
});

const prepareSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(80),
  dealId: z.string().trim().max(80).optional(),
  meetingId: z.string().trim().max(80).optional(),
  objective: z.string().trim().max(400).optional(),
  useAi: z.boolean().default(false),
});

const transcriptAnalyzeSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(80),
  meetingId: z.string().trim().max(80).optional(),
  dealId: z.string().trim().max(80).optional(),
  title: z.string().trim().max(200).optional(),
  consentRecorded: z.boolean(),
  consentBasis: z.string().trim().min(3).max(400),
  consentConfirmedAt: z.string().trim().max(40).optional(),
  transcript: z.string().trim().min(20).max(120_000),
  createActionTasks: z.boolean().default(true),
  assignClientTasks: z.boolean().default(false),
  createFollowupDraft: z.boolean().default(true),
  useAi: z.boolean().default(false),
});

const proposalGenerateSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(80),
  dealId: z.string().trim().max(80).optional(),
  documentType: z.enum(DOCUMENT_TYPES).default("proposal"),
  title: z.string().trim().max(200).optional(),
  validUntil: isoDate.optional(),
  currency: z.enum(["INR", "USD", "EUR"]).default("INR"),
  lineItems: z.array(lineItemSchema).max(40).optional(),
  taxRatePercent: z.number().finite().min(0).max(50).default(18),
  timeline: z.string().trim().max(500).optional(),
  customScope: z.string().trim().max(4000).optional(),
  assumptions: z.string().trim().max(2000).optional(),
  useAi: z.boolean().default(false),
});

const proposalSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  documentType: z.enum(DOCUMENT_TYPES).optional(),
  currency: z.enum(["INR", "USD", "EUR"]).optional(),
  validUntil: isoDate.optional(),
  taxRatePercent: z.number().finite().min(0).max(50).optional(),
  lineItems: z.array(lineItemSchema).max(40).optional(),
  markdown: z.string().trim().min(20).max(120_000),
});

const proposalRequestApprovalSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  audience: z.enum(["client", "staff"]).default("client"),
  note: z.string().trim().max(1500).optional(),
});

const proposalDecideSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1500).optional(),
});

const proposalExportSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  format: z.enum(["markdown", "html", "json"]).default("markdown"),
});

const crmSyncSchema = z.strictObject({
  provider: z.enum(CRM_PROVIDERS),
  direction: z.enum(["dry_run", "push"]).default("dry_run"),
  dealIds: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
  authorized: z.boolean().default(false),
});

export function clientEnvSuffix(clientId: string): string {
  return Buffer.from(clientId, "utf8").toString("hex").toUpperCase();
}

function liveIntegrationsEnabled(): boolean {
  const raw = process.env.MARVOZ_LIVE_INTEGRATIONS?.trim().toLowerCase();
  return raw === "1" || raw === "true";
}

function clientEnv(prefix: string, clientId: string): { key: string; value: string } {
  const key = `${prefix}_${clientEnvSuffix(clientId)}`;
  return { key, value: process.env[key]?.trim() || "" };
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const path = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new Problem(`${path}${first?.message || "Invalid request payload."}`, 400);
  }
  return parsed.data;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function addDaysIsoDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function parseStartDate(raw: string): Date {
  const trimmed = raw.trim();
  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}:00Z`
      : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(trimmed)
        ? `${trimmed.replace(" ", "T")}:00Z`
        : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Problem("Provide a valid ISO date/time for meeting start.", 400);
  }
  return parsed;
}

function findTarget(ctx: Context, targetId: string): Target {
  const target = ctx.campaign.targets.find((t) => t.id === targetId);
  if (target) return target;

  const clientItem = items(ctx.campaign.id).find((it) => it.id === targetId);
  if (clientItem) {
    const d = rec(clientItem.data);
    return {
      id: clientItem.id,
      company: clientItem.title,
      source: str(d.url, ctx.campaign.website || "https://marvoz.local"),
      angle: str(d.evidence) || str(d.requirements) || str(d.note),
      review: "Research",
      buyer: str(d.buyer) || str(d.contactName),
      next: str(d.nextStep),
      followUp: clientItem.due.slice(0, 10),
      message: "",
      project: str(d.requirements) || str(d.project) || clientItem.title,
      projectConfirmed: false,
      projectEvidence: str(d.evidence),
      permission: "Pending",
      permissionEvidence: "",
      introduced: "",
      feeStatus: "Unearned",
      paymentNote: "",
    };
  }

  throw new Problem("Target does not belong to this client.", 404);
}

function requireItem(clientId: string, kind: string, id: string): Item {
  const found = items(clientId, kind).find((it) => it.id === id);
  if (!found) {
    throw new Problem(`${kind} record not found for this client.`, 404);
  }
  return found;
}

function verifyOptionalItem(clientId: string, kind: string, id?: string): Item | undefined {
  if (!id) return undefined;
  return requireItem(clientId, kind, id);
}

function validateZohoOrigin(raw: string): string {
  const origin = (raw || "https://www.zohoapis.in").replace(/\/+$/, "");
  if (!ALLOWED_ZOHO_ORIGINS[origin]) {
    throw new Problem("Configured Zoho CRM API domain is not an allowed Zoho origin.", 400);
  }
  return origin;
}

function validateSalesforceInstance(raw: string): string {
  if (!raw) {
    throw new Problem("Salesforce per-client instance URL is not configured.", 400);
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Problem("Configured Salesforce instance URL is invalid.", 400);
  }
  const host = u.hostname.toLowerCase();
  const validHost =
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.salesforce\.com$/.test(host) ||
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.my\.salesforce\.com$/.test(host);
  if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/" || u.search || !validHost) {
    throw new Problem("Configured Salesforce instance must be a valid HTTPS *.salesforce.com origin.", 400);
  }
  return u.origin;
}

function integrationStatus(clientId: string) {
  const live = liveIntegrationsEnabled();
  const gToken = clientEnv("MARVOZ_CALENDAR_GOOGLE_TOKEN", clientId);
  const gCal = clientEnv("MARVOZ_CALENDAR_GOOGLE_CALENDAR_ID", clientId);
  const mToken = clientEnv("MARVOZ_CALENDAR_MICROSOFT_TOKEN", clientId);
  const mUser = clientEnv("MARVOZ_CALENDAR_MICROSOFT_USER", clientId);
  const hsToken = clientEnv("MARVOZ_CRM_HUBSPOT_TOKEN", clientId);
  const zohoToken = clientEnv("MARVOZ_CRM_ZOHO_TOKEN", clientId);
  const zohoDomain = clientEnv("MARVOZ_CRM_ZOHO_DOMAIN", clientId);
  const sfToken = clientEnv("MARVOZ_CRM_SALESFORCE_TOKEN", clientId);
  const sfInstance = clientEnv("MARVOZ_CRM_SALESFORCE_INSTANCE", clientId);

  const modeFor = (configured: boolean) =>
    !configured ? "unconfigured" : live ? "live" : "staged_dev";

  const sfConfigured = Boolean(sfToken.value && sfInstance.value);

  return {
    clientId,
    envSuffix: clientEnvSuffix(clientId),
    liveEnabled: live,
    calendar: {
      ics: { configured: true, mode: "local" as const, envKey: null },
      google: {
        configured: Boolean(gToken.value),
        mode: modeFor(Boolean(gToken.value)),
        envKey: gToken.key,
        calendarIdEnvKey: gCal.key,
      },
      microsoft: {
        configured: Boolean(mToken.value),
        mode: modeFor(Boolean(mToken.value)),
        envKey: mToken.key,
        userEnvKey: mUser.key,
      },
    },
    crm: {
      hubspot: {
        configured: Boolean(hsToken.value),
        mode: modeFor(Boolean(hsToken.value)),
        envKey: hsToken.key,
      },
      zoho: {
        configured: Boolean(zohoToken.value),
        mode: modeFor(Boolean(zohoToken.value)),
        envKey: zohoToken.key,
        domainEnvKey: zohoDomain.key,
      },
      salesforce: {
        configured: sfConfigured,
        mode: modeFor(sfConfigured),
        envKey: sfToken.key,
        instanceEnvKey: sfInstance.key,
      },
    },
  };
}

function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function sanitizeIcsParam(input: string): string {
  return input.replace(/[\r\n";:]/g, " ").trim();
}

function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + chBytes > limit && current) {
      parts.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

function formatIcsUtc(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export function buildIcs(params: {
  uid: string;
  title: string;
  start: Date;
  end: Date;
  location: string;
  description: string;
  organizerName: string;
  attendees: Array<{ name?: string; email: string }>;
  status: MeetingStatus;
  sequence?: number;
}): string {
  const method = params.status === "cancelled" ? "CANCEL" : "REQUEST";
  const icsStatus = params.status === "cancelled" ? "CANCELLED" : "CONFIRMED";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Marvoz//GTM Sales Operating System//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${sanitizeIcsParam(params.uid)}`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(params.start)}`,
    `DTEND:${formatIcsUtc(params.end)}`,
    `SUMMARY:${escapeIcsText(params.title)}`,
    `DESCRIPTION:${escapeIcsText(params.description)}`,
    `STATUS:${icsStatus}`,
    `SEQUENCE:${params.sequence ?? 0}`,
  ];
  if (params.location.trim()) {
    lines.push(`LOCATION:${escapeIcsText(params.location.trim())}`);
  }
  if (params.organizerName.trim()) {
    lines.push(
      `ORGANIZER;CN="${sanitizeIcsParam(params.organizerName)}":mailto:scheduling@marvoz.local`,
    );
  }
  for (const attendee of params.attendees) {
    const email = sanitizeIcsParam(attendee.email);
    const cn = attendee.name ? `;CN="${sanitizeIcsParam(attendee.name)}"` : "";
    lines.push(`ATTENDEE;RSVP=TRUE${cn}:mailto:${email}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

interface CalendarPayloads {
  google: {
    summary: string;
    description: string;
    location?: string;
    start: { dateTime: string; timeZone: string };
    end: { dateTime: string; timeZone: string };
    attendees: Array<{ email: string; displayName?: string }>;
  };
  microsoft: {
    subject: string;
    body: { contentType: string; content: string };
    start: { dateTime: string; timeZone: string };
    end: { dateTime: string; timeZone: string };
    location?: { displayName: string };
    attendees: Array<{
      emailAddress: { address: string; name: string };
      type: string;
    }>;
  };
}

function buildCalendarPayloads(params: {
  title: string;
  start: Date;
  end: Date;
  timezone: string;
  location: string;
  description: string;
  attendees: Array<{ name?: string; email: string }>;
}): CalendarPayloads {
  return {
    google: {
      summary: params.title,
      description: params.description,
      location: params.location || undefined,
      start: { dateTime: params.start.toISOString(), timeZone: params.timezone },
      end: { dateTime: params.end.toISOString(), timeZone: params.timezone },
      attendees: params.attendees.map((a) => ({
        email: a.email,
        displayName: a.name || undefined,
      })),
    },
    microsoft: {
      subject: params.title,
      body: { contentType: "Text", content: params.description },
      start: { dateTime: params.start.toISOString().replace(/Z$/, ""), timeZone: "UTC" },
      end: { dateTime: params.end.toISOString().replace(/Z$/, ""), timeZone: "UTC" },
      location: params.location ? { displayName: params.location } : undefined,
      attendees: params.attendees.map((a) => ({
        emailAddress: { address: a.email, name: a.name || a.email },
        type: "required",
      })),
    },
  };
}

async function syncCalendarProvider(
  clientId: string,
  provider: "google" | "microsoft",
  payloads: CalendarPayloads,
  syncRequested: boolean,
): Promise<{
  provider: "google" | "microsoft";
  configured: boolean;
  liveEnabled: boolean;
  status: "synced" | "staged_dev" | "ics_fallback";
  externalEventId: string;
  externalLink: string;
  note: string;
  syncedAt: string | null;
}> {
  const live = liveIntegrationsEnabled();
  if (provider === "google") {
    const token = clientEnv("MARVOZ_CALENDAR_GOOGLE_TOKEN", clientId);
    const calId = clientEnv("MARVOZ_CALENDAR_GOOGLE_CALENDAR_ID", clientId);
    if (!token.value) {
      return {
        provider,
        configured: false,
        liveEnabled: live,
        status: "ics_fallback",
        externalEventId: "",
        externalLink: "",
        note: `Per-client Google Calendar token (${token.key}) not set. ICS generated locally.`,
        syncedAt: null,
      };
    }
    if (!syncRequested || !live) {
      return {
        provider,
        configured: true,
        liveEnabled: live,
        status: "staged_dev",
        externalEventId: "",
        externalLink: "",
        note: live
          ? "Google Calendar payload staged; enable push to sync externally."
          : "Google Calendar configured; live external calls disabled in development. ICS generated locally.",
        syncedAt: null,
      };
    }
    const calendarId = encodeURIComponent(calId.value || "primary");
    try {
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token.value}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payloads.google),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!res.ok) {
        throw new Problem(`Google Calendar rejected the event (HTTP ${res.status}).`, 502);
      }
      const data = (await res.json()) as { id?: string; htmlLink?: string };
      return {
        provider,
        configured: true,
        liveEnabled: true,
        status: "synced",
        externalEventId: str(data.id),
        externalLink: str(data.htmlLink),
        note: "Synced to client Google Calendar.",
        syncedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof Problem) throw err;
      throw new Problem("Google Calendar request failed. Check network and per-client calendar configuration.", 502);
    }
  }

  const token = clientEnv("MARVOZ_CALENDAR_MICROSOFT_TOKEN", clientId);
  const user = clientEnv("MARVOZ_CALENDAR_MICROSOFT_USER", clientId);
  if (!token.value) {
    return {
      provider,
      configured: false,
      liveEnabled: live,
      status: "ics_fallback",
      externalEventId: "",
      externalLink: "",
      note: `Per-client Microsoft Graph token (${token.key}) not set. ICS generated locally.`,
      syncedAt: null,
    };
  }
  if (!syncRequested || !live) {
    return {
      provider,
      configured: true,
      liveEnabled: live,
      status: "staged_dev",
      externalEventId: "",
      externalLink: "",
      note: live
        ? "Microsoft Calendar payload staged; enable push to sync externally."
        : "Microsoft Calendar configured; live external calls disabled in development. ICS generated locally.",
      syncedAt: null,
    };
  }
  const graphPath =
    !user.value || user.value === "me"
      ? "me/events"
      : `users/${encodeURIComponent(user.value)}/events`;
  try {
    const res = await fetch(`https://graph.microsoft.com/v1.0/${graphPath}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token.value}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payloads.microsoft),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Problem(`Microsoft Graph Calendar rejected the event (HTTP ${res.status}).`, 502);
    }
    const data = (await res.json()) as { id?: string; webLink?: string };
    return {
      provider,
      configured: true,
      liveEnabled: true,
      status: "synced",
      externalEventId: str(data.id),
      externalLink: str(data.webLink),
      note: "Synced to client Microsoft Calendar.",
      syncedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof Problem) throw err;
    throw new Problem("Microsoft Calendar request failed. Check network and per-client calendar configuration.", 502);
  }
}

function formatMoney(amount: number, currency: "INR" | "USD" | "EUR" = "INR"): string {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "document"
  );
}

function getApprovedKnowledge(clientId: string, query: string): string {
  try {
    return knowledgeFor(clientId, query).trim();
  } catch {
    return "";
  }
}

function analyzeTranscriptDeterministic(params: {
  clientName: string;
  campaign: Campaign;
  target: Target;
  deal?: Item;
  meeting?: Item;
  transcript: string;
  approvedKnowledge: string;
  contacts: Item[];
}) {
  const rawLines = params.transcript
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const speakerCounts = new Map<string, number>();
  const cleanedTurns: Array<{ speaker: string; text: string }> = [];
  for (const line of rawLines) {
    const stripped = line.replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*/, "");
    const match = stripped.match(/^([A-Z][A-Za-z0-9 ._-]{1,36}):\s+(.+)$/);
    if (match) {
      const speaker = match[1].trim();
      speakerCounts.set(speaker, (speakerCounts.get(speaker) ?? 0) + 1);
      cleanedTurns.push({ speaker, text: match[2].trim() });
    } else {
      cleanedTurns.push({ speaker: "", text: stripped });
    }
  }

  const participants = [...speakerCounts.keys()].slice(0, 16);
  const sentences = cleanedTurns
    .map((t) => t.text)
    .join("\n")
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 12);

  const requirementCue =
    /\b(need|needs|require|requires|requirement|must|looking for|spec|specification|tolerance|volume|quantity|units|delivery|timeline|deadline|budget|pricing|quote|quotation|rfq|sow|scope|compliance|iso|audit|certification|integration|sla|capacity|lead time|material|cad|drawing|support|pilot|poc)\b/i;
  const riskCue =
    /\b(concern|risk|blocker|challenge|issue|problem|expensive|costly|competitor|incumbent|delay|approval|procurement|legal|nda|security|not sure|hesitant|constraint|limit)\b/i;
  const buyingCue =
    /\b(approved|budget|next step|proposal|sow|quote|quotation|pilot|poc|timeline|decision|introduce|stakeholder|procurement|proceed|move forward|shortlist|rfq|kickoff)\b/i;
  const actionCue =
    /\b(will send|i'll|we'll|we will|i will|please share|please send|action item|follow up|follow-up|schedule|prepare|draft|share the|send over|review the|confirm with|set up|circulate)\b/i;

  const dedupe = (list: string[], max: number) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of list) {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
        if (out.length >= max) break;
      }
    }
    return out;
  };

  const requirements = dedupe(
    sentences.filter((s) => requirementCue.test(s)),
    10,
  );
  const objectionsAndRisks = dedupe(
    sentences.filter((s) => riskCue.test(s)),
    8,
  );
  const buyingSignals = dedupe(
    sentences.filter((s) => buyingCue.test(s)),
    8,
  );

  const clientOwnerCue = /\b(client|we will review|our team will|send us your|i will share our|share our|approve|provide drawings|provide specs|internal review|our engineering|buyer)\b/i;
  const actionItems: Array<{
    title: string;
    ownerHint: "staff" | "client";
    due: string;
    evidence: string;
  }> = [];

  for (const turn of cleanedTurns) {
    if (!actionCue.test(turn.text)) continue;
    const shortTitle = turn.text.replace(/\s+/g, " ").slice(0, 140);
    const speakerLower = turn.speaker.toLowerCase();
    const buyerNameLower = params.target.buyer.toLowerCase();
    const isBuyerSpeaker =
      Boolean(buyerNameLower && speakerLower && buyerNameLower.includes(speakerLower)) ||
      /\b(buyer|prospect|customer|client)\b/i.test(speakerLower);
    const ownerHint: "staff" | "client" =
      isBuyerSpeaker || clientOwnerCue.test(turn.text) ? "client" : "staff";
    const dueDays = /\b(today|eod)\b/i.test(turn.text)
      ? 1
      : /\b(tomorrow)\b/i.test(turn.text)
        ? 1
        : /\b(next week)\b/i.test(turn.text)
          ? 7
          : 3;
    actionItems.push({
      title: turn.speaker ? `${turn.speaker}: ${shortTitle}` : shortTitle,
      ownerHint,
      due: addDaysIsoDate(dueDays),
      evidence: turn.text.slice(0, 280),
    });
    if (actionItems.length >= 8) break;
  }

  if (actionItems.length === 0) {
    actionItems.push({
      title: `Send meeting recap and commercial next steps to ${params.target.company}`,
      ownerHint: "staff",
      due: addDaysIsoDate(2),
      evidence: "Generated standard post-meeting follow-up because no explicit commitment cue was detected in transcript.",
    });
  }

  const wordCount = params.transcript.split(/\s+/).filter(Boolean).length;
  const dealStage = params.deal ? params.deal.status : "unlinked";
  const briefingLines = [
    `Meeting with ${params.target.company}${params.target.buyer ? ` (${params.target.buyer})` : ""} for ${params.clientName}.`,
    participants.length
      ? `Detected participants: ${participants.join(", ")}.`
      : `Transcript length: ${wordCount} words across ${rawLines.length} lines.`,
    `Captured ${requirements.length} requirement point(s), ${buyingSignals.length} buying signal(s), ${objectionsAndRisks.length} risk/objection point(s), and ${actionItems.length} action item(s).`,
    params.deal ? `Linked deal: "${params.deal.title}" (stage: ${dealStage}, value: ${formatMoney(num(params.deal.data.value), "INR")}).` : "",
  ].filter(Boolean);

  const primaryContact = params.contacts.find((c) => str(c.data.email));
  const recipientEmail = primaryContact ? str(primaryContact.data.email) : "";
  const recipientName = params.target.buyer || primaryContact?.title || `${params.target.company} team`;
  const knowledgeLine = params.approvedKnowledge
    ? params.approvedKnowledge.split(/\r?\n/).find((l) => l.trim().length > 20)?.trim() || ""
    : "";

  const followupSubject = `Follow-up & next steps — ${params.clientName} × ${params.target.company}`;
  const followupBody = [
    `Hi ${recipientName},`,
    "",
    `Thank you for taking the time to meet with us regarding ${params.target.project || params.campaign.offer || "our potential collaboration"}.`,
    "",
    "Key points and requirements we captured:",
    ...(requirements.length
      ? requirements.slice(0, 5).map((r) => `- ${r}`)
      : [`- Aligning ${params.clientName}'s capabilities (${params.campaign.offer || "core offer"}) with ${params.target.company}'s priorities.`]),
    "",
    "Agreed next steps:",
    ...actionItems.slice(0, 5).map((a) => `- ${a.title} (Target date: ${a.due})`),
    ...(knowledgeLine
      ? ["", "Relevant capability reference:", knowledgeLine]
      : []),
    "",
    "Please let us know if we missed any detail or if you would like us to adjust the scope before we share the formal proposal/quotation.",
    "",
    `Best regards,`,
    params.campaign.owner || `${params.clientName} Team`,
  ].join("\n");

  return {
    wordCount,
    participants,
    briefing: briefingLines.join(" "),
    requirements,
    objectionsAndRisks,
    buyingSignals,
    actionItems,
    followupDraft: {
      subject: followupSubject,
      to: recipientEmail,
      body: followupBody,
    },
  };
}

function buildBriefingDeterministic(params: {
  ctx: Context;
  target: Target;
  deal?: Item;
  meeting?: Item;
  objective?: string;
  approvedKnowledge: string;
}) {
  const clientId = params.ctx.campaign.id;
  const clientName = campaignDisplayName(params.ctx.campaign);
  const allItems = items(clientId);
  const forTarget = (kind: string) =>
    allItems.filter((it) => it.kind === kind && it.targetId === params.target.id);

  const contacts = forTarget("contact");
  const signals = forTarget("signal");
  const scores = forTarget("score");
  const opportunities = forTarget("opportunity");
  const deals = forTarget("deal");
  const meetings = forTarget("meeting");
  const transcripts = forTarget("transcript");
  const tasks = forTarget("task");
  const proposals = forTarget("proposal");

  const activeDeal = params.deal ?? deals[0];
  const latestScore = scores[0];
  const scoreVal = latestScore ? num(latestScore.data.score, -1) : -1;
  const scoreReasons = Array.isArray(latestScore?.data.reasons)
    ? latestScore.data.reasons.map((r) => String(r)).filter(Boolean)
    : [];

  const buyingCommittee = [
    ...(params.target.buyer
      ? [
          {
            name: params.target.buyer,
            role: "Primary recorded buyer",
            email: "",
            linkedin: "",
          },
        ]
      : []),
    ...contacts.map((c) => ({
      name: c.title,
      role: str(c.data.role),
      email: str(c.data.email),
      linkedin: str(c.data.linkedin),
    })),
  ];

  const evidenceAndSignals = [
    ...(params.target.projectEvidence
      ? [`Project evidence: ${params.target.projectEvidence}`]
      : []),
    ...(params.target.permissionEvidence
      ? [`Permission evidence (${params.target.permission}): ${params.target.permissionEvidence}`]
      : []),
    ...signals.slice(0, 6).map((s) => {
      const ev = str(s.data.evidence);
      const url = str(s.data.url);
      return `${s.title}${ev ? ` — ${ev}` : ""}${url ? ` (${url})` : ""}`;
    }),
    ...opportunities.slice(0, 4).map((o) => {
      const reqs = str(o.data.requirements);
      const country = str(o.data.country);
      return `Opportunity [${str(o.data.type) || "active"}]: ${o.title}${country ? ` (${country})` : ""}${reqs ? ` — ${reqs}` : ""}`;
    }),
  ];

  const discoveryQuestions: string[] = [];
  if (!params.target.projectConfirmed) {
    discoveryQuestions.push(
      `Confirm active project scope and urgency at ${params.target.company} (current hypothesis: ${params.target.project || params.target.angle || "initial fit"}).`,
    );
  }
  if (!activeDeal || num(activeDeal.data.value) <= 0) {
    discoveryQuestions.push(
      "Clarify commercial budget envelope, target pricing structure, and decision timeline.",
    );
  }
  if (buyingCommittee.length < 2) {
    discoveryQuestions.push(
      "Map technical evaluator, commercial approver, and procurement/legal stakeholders.",
    );
  }
  if (params.ctx.campaign.offer) {
    discoveryQuestions.push(
      `Validate fit against ${clientName}'s core offer: ${params.ctx.campaign.offer.slice(0, 180)}`,
    );
  }
  discoveryQuestions.push(
    "Confirm acceptance criteria, compliance/certification prerequisites, and ideal kickoff date.",
  );

  const stage = (activeDeal?.status as DealStage | undefined) ?? "qualified";
  const recommendedAgenda =
    stage === "proposal"
      ? [
          "00–05m: Recap confirmed requirements and success metrics",
          "05–15m: Walk through proposed scope, deliverables, and timeline",
          "15–25m: Review commercial schedule, terms, and open assumptions",
          "25–30m: Confirm approval stakeholders and target sign-off date",
        ]
      : stage === "rfq"
        ? [
            "00–05m: Context alignment and active RFQ/specification review",
            "05–15m: Deep-dive on technical requirements, tolerances, and volume",
            "15–25m: Share relevant client proof points and delivery capability",
            "25–30m: Agree quotation timeline and technical Q&A owner",
          ]
        : [
            "00–05m: Introductions and meeting objective alignment",
            "05–15m: Explore buyer's active project, bottlenecks, and timeline",
            "15–25m: Share relevant capabilities and verified client proof points",
            "25–30m: Confirm mutual fit, stakeholders, and concrete next step",
          ];

  const priorTranscriptReqs = transcripts
    .flatMap((t) =>
      Array.isArray(t.data.requirements) ? t.data.requirements.map(String) : [],
    )
    .slice(0, 6);

  const openTasks = tasks.filter((t) => t.status !== "done");
  const portalOutcomes = tasks
    .filter((t) => str(t.data.owner) === "client" && str(t.data.outcome))
    .map((t) => `${t.title}: ${str(t.data.outcome)}`);

  const executiveSummary = [
    `Target: ${params.target.company} (${params.target.source})`,
    `Client: ${clientName} (${params.ctx.service.mode} service mode)`,
    params.objective ? `Objective: ${params.objective}` : "",
    activeDeal
      ? `Active Deal: ${activeDeal.title} — Stage: ${activeDeal.status}, Value: ${formatMoney(num(activeDeal.data.value), "INR")} (${str(activeDeal.data.attribution, "sourced")})`
      : "No active deal linked yet — qualify and create deal if active project confirmed.",
    scoreVal >= 0
      ? `ICP Fit Score: ${scoreVal}/100${scoreReasons.length ? ` (${scoreReasons.slice(0, 3).join("; ")})` : ""}`
      : "",
    params.meeting
      ? `Upcoming/Linked Meeting: ${params.meeting.title} (${params.meeting.due || "unscheduled"})`
      : `Total Meetings Recorded: ${meetings.length}`,
  ]
    .filter(Boolean)
    .join("\n");

  const knowledgeSnippet = params.approvedKnowledge
    ? params.approvedKnowledge.slice(0, 2400)
    : "No approved knowledge entries matched yet. Approve client knowledge/passport items in Knowledge to enrich briefings.";

  const objectionHandling = [
    params.ctx.campaign.proof
      ? `Verified Proof: ${params.ctx.campaign.proof}`
      : "Prepare verified case studies or delivery metrics in Knowledge before commercial discussions.",
    params.ctx.campaign.terms
      ? `Commercial Terms Reference: ${params.ctx.campaign.terms}`
      : "",
    params.ctx.campaign.exclusions
      ? `Guardrails / Exclusions: ${params.ctx.campaign.exclusions}`
      : "",
  ].filter(Boolean);

  const nextBestActions = [
    ...openTasks.slice(0, 4).map((t) => `[${str(t.data.owner, "staff")}] ${t.title}${t.due ? ` (due ${t.due})` : ""}`),
    ...(proposals.length
      ? [`Review existing ${str(proposals[0].data.documentType, "proposal")} "${proposals[0].title}" (${proposals[0].status}).`]
      : ["Capture requirements during call and generate a grounded Proposal/SOW/Quotation."]),
  ];

  const markdown = [
    `# Sales Briefing: ${params.target.company}`,
    "",
    "## Executive Summary",
    executiveSummary,
    "",
    "## Client Positioning & Approved Knowledge",
    params.ctx.campaign.offer ? `**Offer:** ${params.ctx.campaign.offer}` : "",
    params.ctx.campaign.market ? `**Target Market:** ${params.ctx.campaign.market}` : "",
    "",
    knowledgeSnippet,
    "",
    "## Buying Committee",
    ...(buyingCommittee.length
      ? buyingCommittee.map(
          (c) =>
            `- **${c.name}**${c.role ? ` — ${c.role}` : ""}${c.email ? ` (${c.email})` : ""}`,
        )
      : ["- No named contacts recorded yet."]),
    "",
    "## Signals, Opportunities & Evidence",
    ...(evidenceAndSignals.length
      ? evidenceAndSignals.map((e) => `- ${e}`)
      : ["- No external signals or opportunities recorded for this target yet."]),
    ...(priorTranscriptReqs.length
      ? ["", "## Previously Captured Requirements", ...priorTranscriptReqs.map((r) => `- ${r}`)]
      : []),
    ...(portalOutcomes.length
      ? ["", "## Client Portal Outcomes", ...portalOutcomes.map((o) => `- ${o}`)]
      : []),
    "",
    "## Discovery Questions",
    ...discoveryQuestions.map((q, i) => `${i + 1}. ${q}`),
    "",
    "## Recommended Agenda",
    ...recommendedAgenda.map((a) => `- ${a}`),
    "",
    "## Proof & Objection Handling",
    ...objectionHandling.map((o) => `- ${o}`),
    "",
    "## Next Best Actions",
    ...nextBestActions.map((n) => `- ${n}`),
  ]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n");

  return {
    sections: {
      executiveSummary,
      buyingCommittee,
      evidenceAndSignals,
      priorTranscriptReqs,
      portalOutcomes,
      discoveryQuestions,
      recommendedAgenda,
      objectionHandling,
      nextBestActions,
      knowledgeApplied: Boolean(params.approvedKnowledge),
      knowledgeChars: params.approvedKnowledge.length,
    },
    markdown,
  };
}

function computeTotals(lineItems: LineItem[], taxRatePercent: number) {
  const subtotal = Math.round(
    lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0),
  );
  const taxAmount = Math.round((subtotal * taxRatePercent) / 100);
  const totalAmount = subtotal + taxAmount;
  return { subtotal, taxAmount, totalAmount };
}

function buildCommercialDocument(params: {
  ctx: Context;
  target: Target;
  deal?: Item;
  documentType: DocumentType;
  title: string;
  currency: "INR" | "USD" | "EUR";
  validUntil: string;
  lineItems: LineItem[];
  taxRatePercent: number;
  timeline: string;
  customScope: string;
  assumptions: string;
  approvedKnowledge: string;
  transcriptRequirements: string[];
  opportunityRequirements: string[];
  contacts: Item[];
}) {
  const clientName = campaignDisplayName(params.ctx.campaign);
  const docLabel =
    params.documentType === "sow"
      ? "Statement of Work (SOW)"
      : params.documentType === "quotation"
        ? "Commercial Quotation"
        : "Commercial & Technical Proposal";
  const totals = computeTotals(params.lineItems, params.taxRatePercent);
  const today = new Date().toISOString().slice(0, 10);
  const quoteRef = `${params.ctx.campaign.id.toUpperCase()}-${params.documentType.toUpperCase()}-${today.replace(/-/g, "")}`;
  const buyerLine =
    params.target.buyer ||
    params.contacts[0]?.title ||
    `${params.target.company} Evaluation Team`;

  const reqBullets = [
    ...(params.target.project ? [`Confirmed initiative: ${params.target.project}`] : []),
    ...params.transcriptRequirements.slice(0, 6),
    ...params.opportunityRequirements.slice(0, 4),
  ];

  const tableRows = params.lineItems.map(
    (li, idx) =>
      `| ${idx + 1} | ${li.description.replace(/\|/g, "/")} | ${li.quantity} | ${li.unit} | ${formatMoney(li.unitPrice, params.currency)} | ${formatMoney(Math.round(li.quantity * li.unitPrice), params.currency)} |`,
  );

  const commercialTable = [
    "| # | Deliverable / Item | Qty | Unit | Unit Rate | Amount |",
    "|---:|---|---:|---|---:|---:|",
    ...tableRows,
    `| | **Subtotal** | | | | **${formatMoney(totals.subtotal, params.currency)}** |`,
    `| | **Tax / GST (${params.taxRatePercent}%)** | | | | **${formatMoney(totals.taxAmount, params.currency)}** |`,
    `| | **Grand Total (${params.currency})** | | | | **${formatMoney(totals.totalAmount, params.currency)}** |`,
  ].join("\n");

  const knowledgeBlock = params.approvedKnowledge
    ? params.approvedKnowledge.slice(0, 2800)
    : "No approved knowledge items were found in the client knowledge base; scope below reflects campaign record fields only.";

  const headerLines = [
    `# ${params.title}`,
    "",
    `**Document Type:** ${docLabel}  `,
    `**Reference:** ${quoteRef}  `,
    `**Prepared By:** ${clientName}${params.ctx.campaign.website ? ` (${params.ctx.campaign.website})` : ""}  `,
    `**Prepared For:** ${params.target.company} — Attn: ${buyerLine}  `,
    `**Date:** ${today}  `,
    `**Valid Until:** ${params.validUntil || addDaysIsoDate(30)}`,
  ];

  let bodySections: string[];

  if (params.documentType === "quotation") {
    bodySections = [
      "## 1. Commercial Schedule",
      commercialTable,
      "",
      "## 2. Scope & Delivery Summary",
      params.customScope || params.ctx.campaign.scope || params.ctx.campaign.offer || "As detailed in commercial schedule above.",
      ...(reqBullets.length
        ? ["", "### Referenced Buyer Requirements", ...reqBullets.map((r) => `- ${r}`)]
        : []),
      "",
      "## 3. Delivery Timeline & Commercial Terms",
      `**Delivery Timeline:** ${params.timeline || "To be finalized upon PO / written confirmation."}`,
      `**Payment & Commercial Terms:** ${params.ctx.campaign.terms || "50% mobilization advance upon PO; balance against milestone acceptance."}`,
      ...(params.assumptions ? ["", `**Assumptions & Exclusions:** ${params.assumptions}`] : []),
      "",
      "## 4. Client Capabilities & Approved Credentials",
      knowledgeBlock,
      "",
      "## 5. Acceptance",
      `To proceed, please confirm acceptance in writing or issue a formal Purchase Order referencing **${quoteRef}** prior to **${params.validUntil || addDaysIsoDate(30)}**.`,
    ];
  } else if (params.documentType === "sow") {
    bodySections = [
      "## 1. Engagement Overview & Parties",
      `This Statement of Work ("SOW") defines the scope, deliverables, milestones, responsibilities, and commercial terms between **${clientName}** ("Provider") and **${params.target.company}** ("Client") for ${params.target.project || params.deal?.title || "the proposed engagement"}.`,
      "",
      "## 2. Objectives & Confirmed Requirements",
      ...(reqBullets.length
        ? reqBullets.map((r) => `- ${r}`)
        : [`- Deliver ${params.ctx.campaign.offer || "agreed engineering / service scope"} aligned with ${params.target.company}'s operational targets.`]),
      "",
      "## 3. Scope of Work & Deliverables",
      params.customScope || params.ctx.campaign.scope || params.ctx.campaign.offer || "Detailed deliverables as listed in the Commercial Schedule.",
      "",
      "### Grounded Client Capabilities & Delivery Standards",
      knowledgeBlock,
      "",
      "## 4. Schedule & Milestones",
      params.timeline || "Kickoff within 5 business days of SOW execution; milestone sign-offs tracked jointly.",
      "",
      "## 5. Commercial Schedule & Payment Terms",
      commercialTable,
      "",
      params.ctx.campaign.terms || "Invoices payable within 15 days of milestone acceptance unless otherwise agreed in writing.",
      "",
      "## 6. Assumptions, Responsibilities & Change Control",
      params.assumptions ||
        "Any material change to technical specifications, scope, or schedule requires a written Change Order signed by both parties.",
      "",
      "## 7. Authorization & Sign-Off",
      `| For ${clientName} | For ${params.target.company} |`,
      "|---|---|",
      `| Name: ${params.ctx.campaign.owner || "Authorized Signatory"} | Name: ${buyerLine} |`,
      "| Signature / Date: _______________________ | Signature / Date: _______________________ |",
    ];
  } else {
    bodySections = [
      "## 1. Executive Summary",
      `${clientName} is pleased to submit this proposal to **${params.target.company}** addressing ${params.target.project || params.target.angle || "your active initiative"}.`,
      params.ctx.campaign.offer ? `\n${params.ctx.campaign.offer}` : "",
      "",
      "## 2. Understanding of Requirements",
      ...(reqBullets.length
        ? reqBullets.map((r) => `- ${r}`)
        : [`- Support ${params.target.company} with ${params.ctx.campaign.offer || "tailored execution"} aligned to target business outcomes.`]),
      "",
      "## 3. Proposed Approach & Verified Client Capabilities",
      params.customScope || params.ctx.campaign.scope || "Structured discovery, execution, quality assurance, and handover.",
      "",
      "### Approved Client Knowledge & Proof",
      knowledgeBlock,
      ...(params.ctx.campaign.proof ? ["", `**Proof Points:** ${params.ctx.campaign.proof}`] : []),
      "",
      "## 4. Commercial Investment",
      commercialTable,
      "",
      "## 5. Implementation Timeline & Governance",
      params.timeline || "Phase 1: Kickoff & Technical Alignment -> Phase 2: Execution & Review -> Phase 3: Acceptance & Handover.",
      "",
      "## 6. Terms & Assumptions",
      params.ctx.campaign.terms || "Standard commercial terms apply; validity subject to formal agreement.",
      ...(params.assumptions ? ["", params.assumptions] : []),
      "",
      "## 7. Next Steps",
      `Upon human review and sign-off, ${clientName} will schedule the technical kickoff with ${buyerLine}.`,
    ];
  }

  return {
    quoteRef,
    totals,
    markdown: [...headerLines, "", ...bodySections].join("\n"),
  };
}

function renderProposalHtml(params: {
  title: string;
  clientName: string;
  company: string;
  documentType: string;
  markdown: string;
  approvedBy: string;
  approvedAt: string;
  version: number;
}): string {
  const escapedBody = escapeHtml(params.markdown)
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br/>\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(params.title)}</title>
<style>
  :root { --bg:#F5F4F0; --surface:#FFFFFF; --text:#181C1B; --muted:#555E5B; --border:#DCD9CF; --accent:#143D32; }
  body { margin:0; padding:32px; background:var(--bg); color:var(--text); font-family:Inter,system-ui,-apple-system,sans-serif; line-height:1.6; }
  .doc { max-width:860px; margin:0 auto; background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:40px; }
  .meta { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid var(--accent); padding-bottom:14px; margin-bottom:24px; font-size:13px; color:var(--muted); }
  .badge { background:var(--accent); color:#fff; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; text-transform:uppercase; }
  h1 { color:var(--accent); font-size:26px; margin:0 0 12px; }
  h2 { color:var(--text); font-size:18px; margin:24px 0 8px; border-bottom:1px solid var(--border); padding-bottom:4px; }
  h3 { color:var(--muted); font-size:15px; margin:16px 0 6px; }
  .content { font-size:14px; white-space:normal; }
  .stamp { margin-top:32px; padding-top:16px; border-top:1px solid var(--border); font-size:12px; color:var(--muted); }
  @media print { body { background:#fff; padding:0; } .doc { border:none; padding:16px; } }
</style>
</head>
<body>
  <article class="doc">
    <div class="meta">
      <div><strong>${escapeHtml(params.clientName)}</strong> &rarr; ${escapeHtml(params.company)}</div>
      <span class="badge">${escapeHtml(params.documentType)} &middot; v${params.version}</span>
    </div>
    <div class="content">${escapedBody}</div>
    <footer class="stamp">
      Human Approval Verified &middot; Approved by ${escapeHtml(params.approvedBy || "Authorized Reviewer")} on ${escapeHtml(params.approvedAt || new Date().toISOString())}
    </footer>
  </article>
</body>
</html>`;
}

interface CrmRecord {
  dealId: string;
  tenantId: string;
  targetCompany: string;
  stage: DealStage;
  mappedStage: string;
  payload: Record<string, unknown>;
}

function buildCrmRecord(
  provider: CrmProvider,
  clientId: string,
  deal: Item,
  target: Target | undefined,
  pipelineOverride: string,
): CrmRecord {
  const stage = (DEAL_STAGES.includes(deal.status as DealStage)
    ? deal.status
    : "qualified") as DealStage;
  const value = num(deal.data.value, 0);
  const source = str(deal.data.source, "outbound");
  const attribution = str(deal.data.attribution, "sourced");
  const lossReason = str(deal.data.lossReason);
  const closeDate = deal.due || addDaysIsoDate(30);
  const companyLabel = target?.company || deal.targetId || "Unlinked";

  if (provider === "hubspot") {
    return {
      dealId: deal.id,
      tenantId: clientId,
      targetCompany: companyLabel,
      stage,
      mappedStage: HUBSPOT_STAGE_MAP[stage],
      payload: {
        properties: {
          dealname: deal.title,
          amount: String(value),
          dealstage: HUBSPOT_STAGE_MAP[stage],
          pipeline: pipelineOverride || "default",
          closedate: closeDate,
          description: `Marvoz GTM [${clientId}] | Company: ${companyLabel} | Attribution: ${attribution} | Source: ${source}`,
          ...(lossReason ? { closed_lost_reason: lossReason } : {}),
        },
      },
    };
  }

  if (provider === "zoho") {
    return {
      dealId: deal.id,
      tenantId: clientId,
      targetCompany: companyLabel,
      stage,
      mappedStage: ZOHO_SALESFORCE_STAGE_MAP[stage],
      payload: {
        Deal_Name: deal.title,
        Amount: value,
        Stage: ZOHO_SALESFORCE_STAGE_MAP[stage],
        Closing_Date: closeDate,
        Lead_Source: source,
        Description: `Marvoz GTM [${clientId}] | Company: ${companyLabel} | Attribution: ${attribution}${lossReason ? ` | Loss reason: ${lossReason}` : ""}`,
      },
    };
  }

  return {
    dealId: deal.id,
    tenantId: clientId,
    targetCompany: companyLabel,
    stage,
    mappedStage: ZOHO_SALESFORCE_STAGE_MAP[stage],
    payload: {
      Name: deal.title,
      Amount: value,
      StageName: ZOHO_SALESFORCE_STAGE_MAP[stage],
      CloseDate: closeDate,
      LeadSource: source,
      Description: `Marvoz GTM [${clientId}] | Company: ${companyLabel} | Attribution: ${attribution}${lossReason ? ` | Loss reason: ${lossReason}` : ""}`,
    },
  };
}

async function pushCrmRecordLive(
  provider: CrmProvider,
  clientId: string,
  record: CrmRecord,
  existingExternalId: string,
): Promise<{ externalId: string; status: "created" | "updated" }> {
  if (provider === "hubspot") {
    const token = clientEnv("MARVOZ_CRM_HUBSPOT_TOKEN", clientId);
    const url = existingExternalId
      ? `https://api.hubapi.com/crm/v3/objects/deals/${encodeURIComponent(existingExternalId)}`
      : "https://api.hubapi.com/crm/v3/objects/deals";
    const res = await fetch(url, {
      method: existingExternalId ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${token.value}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(record.payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Problem(`HubSpot sync failed (HTTP ${res.status}).`, 502);
    }
    const json = (await res.json()) as { id?: string };
    return {
      externalId: str(json.id, existingExternalId),
      status: existingExternalId ? "updated" : "created",
    };
  }

  if (provider === "zoho") {
    const token = clientEnv("MARVOZ_CRM_ZOHO_TOKEN", clientId);
    const origin = validateZohoOrigin(clientEnv("MARVOZ_CRM_ZOHO_DOMAIN", clientId).value);
    const payload = existingExternalId
      ? { data: [{ id: existingExternalId, ...record.payload }] }
      : { data: [record.payload] };
    const res = await fetch(`${origin}/crm/v6/Deals`, {
      method: existingExternalId ? "PUT" : "POST",
      headers: {
        Authorization: `Zoho-oauthtoken ${token.value}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Problem(`Zoho CRM sync failed (HTTP ${res.status}).`, 502);
    }
    const json = (await res.json()) as {
      data?: Array<{ details?: { id?: string } }>;
    };
    const id = str(json.data?.[0]?.details?.id, existingExternalId);
    return {
      externalId: id,
      status: existingExternalId ? "updated" : "created",
    };
  }

  const token = clientEnv("MARVOZ_CRM_SALESFORCE_TOKEN", clientId);
  const instance = validateSalesforceInstance(
    clientEnv("MARVOZ_CRM_SALESFORCE_INSTANCE", clientId).value,
  );
  const url = existingExternalId
    ? `${instance}/services/data/v60.0/sobjects/Opportunity/${encodeURIComponent(existingExternalId)}`
    : `${instance}/services/data/v60.0/sobjects/Opportunity`;
  const res = await fetch(url, {
    method: existingExternalId ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token.value}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(record.payload),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Problem(`Salesforce sync failed (HTTP ${res.status}).`, 502);
  }
  if (existingExternalId) {
    return { externalId: existingExternalId, status: "updated" };
  }
  const json = (await res.json()) as { id?: string };
  return { externalId: str(json.id), status: "created" };
}

async function optionalAiEnhance(
  ctx: Context,
  requested: boolean,
  prompt: string,
): Promise<string | null> {
  if (!requested) return null;
  if (ctx.role !== "admin") {
    throw new Problem("AI-enhanced generation requires admin authorization.", 403);
  }
  if (!liveIntegrationsEnabled()) {
    return null;
  }
  try {
    const { response } = await generate(prompt, {
      config: { temperature: 0.2, maxOutputTokens: 2048 },
      timeout: 20_000,
    });
    const text = response?.text?.trim() || "";
    return text || null;
  } catch {
    return null;
  }
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "status": {
      return {
        ...integrationStatus(clientId),
        serviceMode: ctx.service.mode,
      };
    }

    case "deal_save": {
      const input = parseOrThrow(dealSaveSchema, payload);
      findTarget(ctx, input.targetId);
      if (input.contactId) {
        verifyOptionalItem(clientId, "contact", input.contactId);
      }
      if (input.status === "lost" && !input.lossReason?.trim()) {
        throw new Problem("Record a loss reason when marking a deal as lost.", 400);
      }

      const existing = input.id ? requireItem(clientId, "deal", input.id) : undefined;
      const now = new Date().toISOString();
      const prevHistory = Array.isArray(existing?.data.stageHistory)
        ? existing.data.stageHistory
        : [];
      const stageChanged = !existing || existing.status !== input.status;
      const stageHistory = stageChanged
        ? [
            ...prevHistory,
            {
              stage: input.status,
              at: now,
              actor: ctx.actor,
              note:
                input.status === "lost"
                  ? input.lossReason || ""
                  : input.status === "won"
                    ? input.winNote || "Deal marked won"
                    : input.nextStep || "",
            },
          ]
        : prevHistory;

      const existingData = rec(existing?.data);
      const data: Record<string, unknown> = {
        ...existingData,
        value: input.value,
        source: input.source,
        attribution: input.attribution,
        probability: input.probability ?? STAGE_DEFAULT_PROBABILITY[input.status],
        nextStep: input.nextStep ?? str(existingData.nextStep),
        owner: input.owner ?? str(existingData.owner, ctx.actor),
        contactId: input.contactId ?? str(existingData.contactId),
        notes: input.notes ?? str(existingData.notes),
        stageHistory,
        updatedBy: ctx.actor,
      };

      if (input.status === "lost") {
        data.lossReason = input.lossReason?.trim() || "";
        data.lostAt = str(existingData.lostAt) || now;
        delete data.wonAt;
      } else {
        delete data.lossReason;
        delete data.lostAt;
      }

      if (input.status === "won") {
        data.wonAt = str(existingData.wonAt) || now;
        data.winNote = input.winNote ?? str(existingData.winNote);
        data.closedValueInr = input.value;
      } else {
        delete data.wonAt;
      }

      const draft: Draft = {
        kind: "deal",
        targetId: input.targetId,
        title: input.title,
        status: input.status,
        due: input.due,
        data,
      };

      const saved = put(clientId, draft, existing?.id);
      audit(clientId, ctx.actor, existing ? "sales.deal.update" : "sales.deal.create");
      return {
        deal: saved,
        revenueImpact: {
          status: saved.status,
          value: input.value,
          attribution: input.attribution,
        },
      };
    }

    case "deal_stage": {
      const input = parseOrThrow(dealStageSchema, payload);
      const existing = requireItem(clientId, "deal", input.id);
      if (input.status === "lost" && !input.lossReason?.trim()) {
        throw new Problem("Record a loss reason when marking a deal as lost.", 400);
      }

      const now = new Date().toISOString();
      const existingData = rec(existing.data);
      const prevHistory = Array.isArray(existingData.stageHistory)
        ? existingData.stageHistory
        : [];
      const value = input.value ?? num(existingData.value, 0);
      const data: Record<string, unknown> = {
        ...existingData,
        value,
        probability: STAGE_DEFAULT_PROBABILITY[input.status],
        nextStep: input.nextStep ?? str(existingData.nextStep),
        stageHistory: [
          ...prevHistory,
          {
            stage: input.status,
            at: now,
            actor: ctx.actor,
            note:
              input.status === "lost"
                ? input.lossReason?.trim() || ""
                : input.winNote?.trim() || "",
          },
        ],
        updatedBy: ctx.actor,
      };

      if (input.status === "lost") {
        data.lossReason = input.lossReason?.trim() || "";
        data.lostAt = now;
        delete data.wonAt;
      } else {
        delete data.lossReason;
        delete data.lostAt;
      }

      if (input.status === "won") {
        data.wonAt = now;
        if (input.winNote) data.winNote = input.winNote.trim();
        data.closedValueInr = value;
      } else {
        delete data.wonAt;
      }

      const saved = put(
        clientId,
        {
          kind: "deal",
          targetId: existing.targetId,
          title: existing.title,
          status: input.status,
          due: input.due ?? existing.due,
          data,
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `sales.deal.stage:${input.status}`);
      return { deal: saved };
    }

    case "deal_delete": {
      const input = parseOrThrow(idOnlySchema, payload);
      requireItem(clientId, "deal", input.id);
      remove(clientId, "deal", input.id);
      audit(clientId, ctx.actor, "sales.deal.delete");
      return { deleted: input.id };
    }

    case "activity_log": {
      const input = parseOrThrow(activityLogSchema, payload);
      findTarget(ctx, input.targetId);
      verifyOptionalItem(clientId, "deal", input.dealId);
      verifyOptionalItem(clientId, "meeting", input.meetingId);

      const occurredDate =
        input.occurredAt && /^\d{4}-\d{2}-\d{2}/.test(input.occurredAt)
          ? input.occurredAt.slice(0, 10)
          : new Date().toISOString().slice(0, 10);

      const activity = put(clientId, {
        kind: "activity",
        targetId: input.targetId,
        title: input.title,
        status: "logged",
        due: occurredDate,
        data: {
          type: input.type,
          summary: input.summary,
          outcome: input.outcome || "",
          dealId: input.dealId || "",
          meetingId: input.meetingId || "",
          contactEmail: input.contactEmail || "",
          actor: ctx.actor,
          occurredAt: input.occurredAt || new Date().toISOString(),
        },
      });

      let followupTask: Item | null = null;
      if (input.followupTitle?.trim()) {
        if (input.followupOwner === "client" && ctx.service.mode !== "assisted") {
          throw new Problem(
            "Client-assigned follow-up tasks require assisted service mode. Assign to staff or switch mode in Delivery.",
            403,
          );
        }
        followupTask = put(clientId, {
          kind: "task",
          targetId: input.targetId,
          title: input.followupTitle.trim(),
          status: "open",
          due: input.followupDue || addDaysIsoDate(3),
          data: {
            owner: input.followupOwner,
            note: `Follow-up from ${input.type}: ${input.title}`,
            dealId: input.dealId || "",
            meetingId: input.meetingId || "",
            activityId: activity.id,
            category: "followup",
            createdBy: ctx.actor,
          },
        });
      }

      audit(clientId, ctx.actor, "sales.activity.log");
      return { activity, followupTask };
    }

    case "followup_create": {
      const input = parseOrThrow(followupCreateSchema, payload);
      if (input.targetId) findTarget(ctx, input.targetId);
      verifyOptionalItem(clientId, "deal", input.dealId);
      verifyOptionalItem(clientId, "meeting", input.meetingId);

      if (input.owner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only allowed in assisted service mode. In managed mode, assign follow-ups to staff.",
          403,
        );
      }

      const task = put(clientId, {
        kind: "task",
        targetId: input.targetId,
        title: input.title,
        status: "open",
        due: input.due,
        data: {
          owner: input.owner,
          note: input.note,
          dealId: input.dealId || "",
          meetingId: input.meetingId || "",
          category: input.category,
          createdBy: ctx.actor,
        },
      });
      audit(clientId, ctx.actor, `sales.followup.create:${input.owner}`);
      return { task };
    }

    case "followup_complete": {
      const input = parseOrThrow(followupCompleteSchema, payload);
      const existing = requireItem(clientId, "task", input.id);
      const existingData = rec(existing.data);
      const saved = put(
        clientId,
        {
          kind: "task",
          targetId: existing.targetId,
          title: existing.title,
          status: input.status,
          due: existing.due,
          data: {
            ...existingData,
            owner: str(existingData.owner, "staff"),
            note: str(existingData.note),
            outcome: input.outcome !== undefined ? input.outcome : str(existingData.outcome),
            updatedBy: ctx.actor,
            completedAt: input.status === "done" ? new Date().toISOString() : "",
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `sales.followup.${input.status}`);
      return { task: saved };
    }

    case "followup_delete": {
      const input = parseOrThrow(idOnlySchema, payload);
      requireItem(clientId, "task", input.id);
      remove(clientId, "task", input.id);
      audit(clientId, ctx.actor, "sales.followup.delete");
      return { deleted: input.id };
    }

    case "meeting_schedule": {
      const input = parseOrThrow(meetingScheduleSchema, payload);
      const target = findTarget(ctx, input.targetId);
      const linkedDeal = verifyOptionalItem(clientId, "deal", input.dealId);
      const existing = input.id ? requireItem(clientId, "meeting", input.id) : undefined;

      const start = parseStartDate(input.startAt);
      const end = new Date(start.getTime() + input.durationMinutes * 60_000);
      const clientName = campaignDisplayName(ctx.campaign);
      const uid =
        str(existing?.data.icsUid) ||
        `marvoz-${clientId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@marvoz.local`;
      const sequence = existing ? num(existing.data.icsSequence, 0) + 1 : 0;
      const description = [
        `Client: ${clientName}`,
        `Target: ${target.company}`,
        linkedDeal ? `Deal: ${linkedDeal.title}` : "",
        input.agenda ? `\nAgenda:\n${input.agenda}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const ics = buildIcs({
        uid,
        title: input.title,
        start,
        end,
        location: input.location,
        description,
        organizerName: ctx.campaign.owner || clientName,
        attendees: input.attendees,
        status: input.status,
        sequence,
      });

      const payloads = buildCalendarPayloads({
        title: input.title,
        start,
        end,
        timezone: input.timezone,
        location: input.location,
        description,
        attendees: input.attendees,
      });

      const calendarSync =
        input.provider === "ics"
          ? {
              provider: "ics" as const,
              configured: true,
              liveEnabled: liveIntegrationsEnabled(),
              status: "local_ics" as const,
              externalEventId: "",
              externalLink: "",
              note: "RFC 5545 ICS calendar invite ready for download.",
              syncedAt: null,
            }
          : await syncCalendarProvider(clientId, input.provider, payloads, input.syncCalendar);

      const saved = put(
        clientId,
        {
          kind: "meeting",
          targetId: input.targetId,
          title: input.title,
          status: input.status,
          due: start.toISOString(),
          data: {
            ...rec(existing?.data),
            dealId: input.dealId || "",
            startAt: start.toISOString(),
            endAt: end.toISOString(),
            durationMinutes: input.durationMinutes,
            timezone: input.timezone,
            location: input.location,
            attendees: input.attendees,
            agenda: input.agenda,
            provider: input.provider,
            calendarSync,
            icsUid: uid,
            icsSequence: sequence,
            ics,
            organizer: ctx.campaign.owner || clientName,
            createdBy: existing ? str(existing.data.createdBy, ctx.actor) : ctx.actor,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );

      let updatedDeal: Item | null = null;
      if (input.advanceDeal && linkedDeal && linkedDeal.status === "qualified" && input.status === "scheduled") {
        const dealData = rec(linkedDeal.data);
        const prevHistory = Array.isArray(dealData.stageHistory) ? dealData.stageHistory : [];
        updatedDeal = put(
          clientId,
          {
            kind: "deal",
            targetId: linkedDeal.targetId,
            title: linkedDeal.title,
            status: "meeting",
            due: linkedDeal.due,
            data: {
              ...dealData,
              probability: STAGE_DEFAULT_PROBABILITY.meeting,
              stageHistory: [
                ...prevHistory,
                {
                  stage: "meeting",
                  at: new Date().toISOString(),
                  actor: ctx.actor,
                  note: `Meeting scheduled: ${input.title}`,
                },
              ],
            },
          },
          linkedDeal.id,
        );
      }

      audit(clientId, ctx.actor, existing ? "sales.meeting.update" : "sales.meeting.schedule");
      return { meeting: saved, ics, calendarSync, updatedDeal };
    }

    case "meeting_update": {
      const input = parseOrThrow(meetingUpdateSchema, payload);
      const existing = requireItem(clientId, "meeting", input.id);
      const existingData = rec(existing.data);
      const status = input.status ?? (existing.status as MeetingStatus);
      const start = input.startAt
        ? parseStartDate(input.startAt)
        : parseStartDate(str(existingData.startAt, existing.due || new Date().toISOString()));
      const durationMinutes = input.durationMinutes ?? num(existingData.durationMinutes, 30);
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      const location = input.location !== undefined ? input.location : str(existingData.location);
      const attendees = Array.isArray(existingData.attendees)
        ? (existingData.attendees as Array<{ name?: string; email: string }>)
        : [];
      const sequence = num(existingData.icsSequence, 0) + 1;
      const uid = str(existingData.icsUid, `marvoz-${clientId}-${existing.id}@marvoz.local`);
      const ics = buildIcs({
        uid,
        title: existing.title,
        start,
        end,
        location,
        description: str(existingData.agenda),
        organizerName: str(existingData.organizer, campaignDisplayName(ctx.campaign)),
        attendees,
        status,
        sequence,
      });

      const saved = put(
        clientId,
        {
          kind: "meeting",
          targetId: existing.targetId,
          title: existing.title,
          status,
          due: start.toISOString(),
          data: {
            ...existingData,
            startAt: start.toISOString(),
            endAt: end.toISOString(),
            durationMinutes,
            location,
            outcomeNote: input.outcomeNote ?? str(existingData.outcomeNote),
            icsSequence: sequence,
            ics,
            updatedBy: ctx.actor,
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `sales.meeting.status:${status}`);
      return { meeting: saved, ics };
    }

    case "meeting_ics": {
      const input = parseOrThrow(idOnlySchema, payload);
      const meeting = requireItem(clientId, "meeting", input.id);
      const data = rec(meeting.data);
      let ics = str(data.ics);
      if (!ics) {
        const start = parseStartDate(str(data.startAt, meeting.due || new Date().toISOString()));
        const duration = num(data.durationMinutes, 30);
        ics = buildIcs({
          uid: str(data.icsUid, `marvoz-${clientId}-${meeting.id}@marvoz.local`),
          title: meeting.title,
          start,
          end: new Date(start.getTime() + duration * 60_000),
          location: str(data.location),
          description: str(data.agenda),
          organizerName: str(data.organizer, campaignDisplayName(ctx.campaign)),
          attendees: Array.isArray(data.attendees)
            ? (data.attendees as Array<{ name?: string; email: string }>)
            : [],
          status: (MEETING_STATUSES.includes(meeting.status as MeetingStatus)
            ? meeting.status
            : "scheduled") as MeetingStatus,
          sequence: num(data.icsSequence, 0),
        });
      }
      return {
        filename: `${slugify(meeting.title)}.ics`,
        contentType: "text/calendar; charset=utf-8",
        ics,
      };
    }

    case "meeting_delete": {
      const input = parseOrThrow(idOnlySchema, payload);
      requireItem(clientId, "meeting", input.id);
      remove(clientId, "meeting", input.id);
      audit(clientId, ctx.actor, "sales.meeting.delete");
      return { deleted: input.id };
    }

    case "prepare": {
      const input = parseOrThrow(prepareSchema, payload);
      const target = findTarget(ctx, input.targetId);
      const deal = verifyOptionalItem(clientId, "deal", input.dealId);
      const meeting = verifyOptionalItem(clientId, "meeting", input.meetingId);
      const query = [
        target.company,
        target.project,
        target.angle,
        deal?.title || "",
        input.objective || "",
      ]
        .filter(Boolean)
        .join(" ");
      const approvedKnowledge = getApprovedKnowledge(clientId, query);

      const deterministic = buildBriefingDeterministic({
        ctx,
        target,
        deal,
        meeting,
        objective: input.objective,
        approvedKnowledge,
      });

      let markdown = deterministic.markdown;
      let aiEnhanced = false;
      if (input.useAi) {
        const aiText = await optionalAiEnhance(
          ctx,
          true,
          `Refine this B2B sales briefing using ONLY the provided facts and approved client knowledge. Do not invent metrics, claims, or names.\n\n${deterministic.markdown}`,
        );
        if (aiText) {
          markdown = aiText;
          aiEnhanced = true;
        }
      }

      const brief = put(clientId, {
        kind: "brief",
        targetId: target.id,
        title: `Briefing: ${target.company}`,
        status: "ready",
        due: meeting?.due ? meeting.due.slice(0, 10) : "",
        data: {
          dealId: deal?.id || "",
          meetingId: meeting?.id || "",
          objective: input.objective || "",
          sections: deterministic.sections,
          markdown,
          knowledgeApplied: deterministic.sections.knowledgeApplied,
          aiEnhanced,
          generatedBy: ctx.actor,
          generatedAt: new Date().toISOString(),
        },
      });
      audit(clientId, ctx.actor, "sales.prepare");
      return {
        brief,
        markdown,
        summary: deterministic.sections.executiveSummary,
        knowledgeApplied: deterministic.sections.knowledgeApplied,
      };
    }

    case "transcript_analyze": {
      const input = parseOrThrow(transcriptAnalyzeSchema, payload);
      if (!input.consentRecorded) {
        throw new Problem(
          "Explicit attendee consent is required before storing or analyzing a meeting transcript.",
          400,
        );
      }

      const target = findTarget(ctx, input.targetId);
      const meeting = verifyOptionalItem(clientId, "meeting", input.meetingId);
      const deal = verifyOptionalItem(clientId, "deal", input.dealId);
      const clientName = campaignDisplayName(ctx.campaign);
      const contacts = items(clientId, "contact").filter((c) => c.targetId === target.id);
      const approvedKnowledge = getApprovedKnowledge(
        clientId,
        `${target.company} ${target.project} ${input.transcript.slice(0, 600)}`,
      );

      const analysis = analyzeTranscriptDeterministic({
        clientName,
        campaign: ctx.campaign,
        target,
        deal,
        meeting,
        transcript: input.transcript,
        approvedKnowledge,
        contacts,
      });

      let briefing = analysis.briefing;
      let aiEnhanced = false;
      if (input.useAi) {
        const aiSummary = await optionalAiEnhance(
          ctx,
          true,
          `Summarize this consented sales meeting for ${clientName} with ${target.company} in 4 concise bullet points grounded strictly in the transcript and approved client knowledge.\n\nApproved Knowledge:\n${approvedKnowledge.slice(0, 1500)}\n\nTranscript:\n${input.transcript.slice(0, 8000)}`,
        );
        if (aiSummary) {
          briefing = aiSummary;
          aiEnhanced = true;
        }
      }

      const now = new Date().toISOString();
      const transcriptItem = put(clientId, {
        kind: "transcript",
        targetId: target.id,
        title: input.title?.trim() || `Transcript Analysis: ${meeting?.title || target.company}`,
        status: "analyzed",
        due: now.slice(0, 10),
        data: {
          meetingId: meeting?.id || "",
          dealId: deal?.id || "",
          consentRecorded: true,
          consentBasis: input.consentBasis,
          consentConfirmedAt: input.consentConfirmedAt || now,
          consentActor: ctx.actor,
          wordCount: analysis.wordCount,
          participants: analysis.participants,
          briefing,
          requirements: analysis.requirements,
          objectionsAndRisks: analysis.objectionsAndRisks,
          buyingSignals: analysis.buyingSignals,
          actionItems: analysis.actionItems,
          followupDraft: analysis.followupDraft,
          transcriptExcerpt: input.transcript.slice(0, 2000),
          knowledgeApplied: Boolean(approvedKnowledge),
          aiEnhanced,
          analyzedBy: ctx.actor,
        },
      });

      if (meeting) {
        put(
          clientId,
          {
            kind: "meeting",
            targetId: meeting.targetId,
            title: meeting.title,
            status: meeting.status === "scheduled" ? "held" : meeting.status,
            due: meeting.due,
            data: {
              ...rec(meeting.data),
              transcriptId: transcriptItem.id,
              consentRecorded: true,
              outcomeNote: str(meeting.data.outcomeNote) || briefing.slice(0, 600),
            },
          },
          meeting.id,
        );
      }

      const tasksCreated: Item[] = [];
      if (input.createActionTasks) {
        for (const item of analysis.actionItems.slice(0, 6)) {
          const owner: "staff" | "client" =
            input.assignClientTasks &&
            ctx.service.mode === "assisted" &&
            item.ownerHint === "client"
              ? "client"
              : "staff";
          const task = put(clientId, {
            kind: "task",
            targetId: target.id,
            title: item.title.slice(0, 190),
            status: "open",
            due: item.due,
            data: {
              owner,
              note: item.evidence,
              dealId: deal?.id || "",
              meetingId: meeting?.id || "",
              transcriptId: transcriptItem.id,
              category: "action_item",
              createdBy: ctx.actor,
            },
          });
          tasksCreated.push(task);
        }
      }

      let followupDraftMessage: Item | null = null;
      if (input.createFollowupDraft) {
        followupDraftMessage = put(clientId, {
          kind: "message",
          targetId: target.id,
          title: analysis.followupDraft.subject,
          status: "draft",
          due: addDaysIsoDate(1),
          data: {
            channel: "email",
            email: analysis.followupDraft.to,
            body: analysis.followupDraft.body,
            intent: "meeting_followup",
            dealId: deal?.id || "",
            meetingId: meeting?.id || "",
            transcriptId: transcriptItem.id,
            requiresApproval: true,
            createdBy: ctx.actor,
          },
        });
      }

      audit(clientId, ctx.actor, "sales.transcript.analyze");
      return {
        transcript: transcriptItem,
        tasksCreated,
        followupDraft: followupDraftMessage,
      };
    }

    case "proposal_generate": {
      const input = parseOrThrow(proposalGenerateSchema, payload);
      const target = findTarget(ctx, input.targetId);
      const deal = verifyOptionalItem(clientId, "deal", input.dealId);
      const clientName = campaignDisplayName(ctx.campaign);
      const contacts = items(clientId, "contact").filter((c) => c.targetId === target.id);
      const transcripts = items(clientId, "transcript").filter((t) => t.targetId === target.id);
      const opportunities = items(clientId, "opportunity").filter((o) => o.targetId === target.id);

      const transcriptRequirements = transcripts.flatMap((t) =>
        Array.isArray(t.data.requirements) ? t.data.requirements.map(String) : [],
      );
      const opportunityRequirements = opportunities
        .map((o) => str(o.data.requirements))
        .filter(Boolean);

      const query = [
        input.documentType,
        target.company,
        target.project,
        deal?.title || "",
        input.customScope || "",
        ...transcriptRequirements.slice(0, 3),
      ]
        .filter(Boolean)
        .join(" ");
      const approvedKnowledge = getApprovedKnowledge(clientId, query);

      const dealValue = deal ? num(deal.data.value, 0) : 0;
      const defaultPrice = dealValue || ctx.campaign.fee || 0;
      const lineItems: LineItem[] =
        input.lineItems && input.lineItems.length > 0
          ? input.lineItems
          : [
              {
                description:
                  input.customScope?.split("\n")[0]?.slice(0, 180) ||
                  target.project ||
                  deal?.title ||
                  ctx.campaign.offer?.slice(0, 180) ||
                  `${clientName} scope for ${target.company}`,
                unit: "engagement",
                quantity: 1,
                unitPrice: defaultPrice,
              },
            ];

      const docLabel =
        input.documentType === "sow"
          ? "SOW"
          : input.documentType === "quotation"
            ? "Quotation"
            : "Proposal";
      const title =
        input.title?.trim() || `${docLabel} — ${target.company} (${clientName})`;
      const validUntil = input.validUntil || addDaysIsoDate(30);

      const built = buildCommercialDocument({
        ctx,
        target,
        deal,
        documentType: input.documentType,
        title,
        currency: input.currency,
        validUntil,
        lineItems,
        taxRatePercent: input.taxRatePercent,
        timeline: input.timeline || "",
        customScope: input.customScope || "",
        assumptions: input.assumptions || "",
        approvedKnowledge,
        transcriptRequirements,
        opportunityRequirements,
        contacts,
      });

      let markdown = built.markdown;
      let aiEnhanced = false;
      if (input.useAi) {
        const aiDoc = await optionalAiEnhance(
          ctx,
          true,
          `Polish this ${docLabel} for clarity while preserving EVERY exact commercial number, table, party name, and approved client fact verbatim. Do not invent terms or claims.\n\n${built.markdown}`,
        );
        if (aiDoc) {
          markdown = aiDoc;
          aiEnhanced = true;
        }
      }

      const proposal = put(clientId, {
        kind: "proposal",
        targetId: target.id,
        title,
        status: "draft",
        due: validUntil,
        data: {
          documentType: input.documentType,
          quoteRef: built.quoteRef,
          dealId: deal?.id || "",
          version: 1,
          currency: input.currency,
          lineItems,
          subtotal: built.totals.subtotal,
          taxRatePercent: input.taxRatePercent,
          taxAmount: built.totals.taxAmount,
          totalAmount: built.totals.totalAmount,
          markdown,
          knowledgeApplied: Boolean(approvedKnowledge),
          knowledgeChars: approvedKnowledge.length,
          aiEnhanced,
          approvalStatus: "not_requested",
          approvalId: "",
          createdBy: ctx.actor,
        },
      });

      audit(clientId, ctx.actor, `sales.proposal.generate:${input.documentType}`);
      return { proposal };
    }

    case "proposal_save": {
      const input = parseOrThrow(proposalSaveSchema, payload);
      const existing = requireItem(clientId, "proposal", input.id);
      const existingData = rec(existing.data);
      const lineItems =
        input.lineItems ??
        (Array.isArray(existingData.lineItems) ? (existingData.lineItems as LineItem[]) : []);
      const taxRatePercent = input.taxRatePercent ?? num(existingData.taxRatePercent, 18);
      const totals = computeTotals(lineItems, taxRatePercent);
      const nextVersion = num(existingData.version, 1) + 1;

      const saved = put(
        clientId,
        {
          kind: "proposal",
          targetId: existing.targetId,
          title: input.title,
          status: "draft",
          due: input.validUntil ?? existing.due,
          data: {
            ...existingData,
            documentType: input.documentType ?? str(existingData.documentType, "proposal"),
            currency: input.currency ?? str(existingData.currency, "INR"),
            lineItems,
            subtotal: totals.subtotal,
            taxRatePercent,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            markdown: input.markdown,
            version: nextVersion,
            approvalStatus: "requires_reapproval",
            updatedBy: ctx.actor,
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, "sales.proposal.edit");
      return { proposal: saved };
    }

    case "proposal_request_approval": {
      const input = parseOrThrow(proposalRequestApprovalSchema, payload);
      const proposal = requireItem(clientId, "proposal", input.id);
      const data = rec(proposal.data);
      const docType = str(data.documentType, "proposal").toUpperCase();
      const currency = (str(data.currency, "INR") as "INR" | "USD" | "EUR");
      const total = num(data.totalAmount, 0);
      const version = num(data.version, 1);

      const approvalNote =
        input.note?.trim() ||
        `Human approval requested for ${docType} "${proposal.title}" (v${version}, total ${formatMoney(total, currency)}).`;

      const approval = put(clientId, {
        kind: "approval",
        targetId: proposal.targetId,
        title: `Approve ${docType}: ${proposal.title}`,
        status: "pending",
        due: proposal.due,
        data: {
          note: approvalNote,
          copy: str(data.markdown).slice(0, 4000),
          category: str(data.documentType, "proposal"),
          assetKind: "proposal",
          assetId: proposal.id,
          proposalId: proposal.id,
          dealId: str(data.dealId),
          documentType: str(data.documentType, "proposal"),
          version,
          totalAmount: total,
          currency,
          audience: input.audience,
          internal: input.audience === "staff",
          requestedBy: ctx.actor,
          requestedAt: new Date().toISOString(),
        },
      });

      const updatedProposal = put(
        clientId,
        {
          kind: "proposal",
          targetId: proposal.targetId,
          title: proposal.title,
          status: "draft",
          due: proposal.due,
          data: {
            ...data,
            approvalId: approval.id,
            approvalStatus: "pending",
            approvalAudience: input.audience,
            approvalRequestedBy: ctx.actor,
            approvalRequestedAt: new Date().toISOString(),
          },
        },
        proposal.id,
      );

      audit(clientId, ctx.actor, `sales.proposal.request_approval:${input.audience}`);
      return { proposal: updatedProposal, approval };
    }

    case "proposal_decide": {
      const input = parseOrThrow(proposalDecideSchema, payload);
      const proposal = requireItem(clientId, "proposal", input.id);
      const data = rec(proposal.data);
      if (input.decision === "rejected" && !input.reason?.trim()) {
        throw new Problem("Provide a rejection reason so the proposal can be revised.", 400);
      }

      const approvalId = str(data.approvalId);
      const linkedApproval = approvalId
        ? items(clientId, "approval").find((a) => a.id === approvalId)
        : undefined;

      if (
        linkedApproval?.status === "rejected" &&
        input.decision === "approved" &&
        ctx.role !== "admin"
      ) {
        throw new Problem(
          "Only an admin can override a rejected client/portal approval.",
          403,
        );
      }

      const now = new Date().toISOString();
      if (linkedApproval) {
        put(
          clientId,
          {
            kind: "approval",
            targetId: linkedApproval.targetId,
            title: linkedApproval.title,
            status: input.decision,
            due: linkedApproval.due,
            data: {
              ...rec(linkedApproval.data),
              note: str(linkedApproval.data.note),
              reason: input.reason?.trim() || str(linkedApproval.data.reason),
              decidedBy: ctx.actor,
              decidedAt: now,
            },
          },
          linkedApproval.id,
        );
      }

      const saved = put(
        clientId,
        {
          kind: "proposal",
          targetId: proposal.targetId,
          title: proposal.title,
          status: input.decision === "approved" ? "approved" : "draft",
          due: proposal.due,
          data: {
            ...data,
            approvalStatus: input.decision,
            approvedBy: input.decision === "approved" ? ctx.actor : "",
            approvedAt: input.decision === "approved" ? now : "",
            approvalReason: input.reason?.trim() || "",
          },
        },
        proposal.id,
      );

      audit(clientId, ctx.actor, `sales.proposal.${input.decision}`);
      return { proposal: saved };
    }

    case "proposal_export": {
      const input = parseOrThrow(proposalExportSchema, payload);
      let proposal = requireItem(clientId, "proposal", input.id);
      const data = rec(proposal.data);
      const approvalId = str(data.approvalId);
      const linkedApproval = approvalId
        ? items(clientId, "approval").find((a) => a.id === approvalId)
        : undefined;

      const approvedViaPortal = linkedApproval?.status === "approved";
      if (proposal.status !== "approved" && !approvedViaPortal) {
        throw new Problem(
          "Human approval is required before exporting a proposal, SOW, or quotation.",
          409,
        );
      }

      const now = new Date().toISOString();
      const approvedBy =
        str(data.approvedBy) ||
        str(linkedApproval?.data.decidedBy) ||
        (approvedViaPortal ? "Client Portal Approval" : ctx.actor);
      const approvedAt =
        str(data.approvedAt) ||
        str(linkedApproval?.data.decidedAt) ||
        linkedApproval?.updatedAt ||
        now;

      proposal = put(
        clientId,
        {
          kind: "proposal",
          targetId: proposal.targetId,
          title: proposal.title,
          status: "approved",
          due: proposal.due,
          data: {
            ...data,
            approvalStatus: "approved",
            approvedBy,
            approvedAt,
            lastExportedAt: now,
            lastExportFormat: input.format,
            lastExportedBy: ctx.actor,
          },
        },
        proposal.id,
      );

      const target = ctx.campaign.targets.find((t) => t.id === proposal.targetId);
      const clientName = campaignDisplayName(ctx.campaign);
      const docType = str(data.documentType, "proposal");
      const version = num(data.version, 1);
      const markdown = str(data.markdown);
      const baseName = `${slugify(proposal.title)}-v${version}`;

      audit(clientId, ctx.actor, `sales.proposal.export:${input.format}`);

      if (input.format === "html") {
        return {
          filename: `${baseName}.html`,
          contentType: "text/html; charset=utf-8",
          content: renderProposalHtml({
            title: proposal.title,
            clientName,
            company: target?.company || "Client",
            documentType: docType,
            markdown,
            approvedBy,
            approvedAt,
            version,
          }),
          proposal,
        };
      }

      if (input.format === "json") {
        return {
          filename: `${baseName}.json`,
          contentType: "application/json; charset=utf-8",
          content: JSON.stringify(
            {
              id: proposal.id,
              clientId,
              clientName,
              targetId: proposal.targetId,
              targetCompany: target?.company || "",
              documentType: docType,
              quoteRef: str(data.quoteRef),
              title: proposal.title,
              version,
              status: proposal.status,
              validUntil: proposal.due,
              currency: str(data.currency, "INR"),
              lineItems: data.lineItems ?? [],
              subtotal: num(data.subtotal, 0),
              taxRatePercent: num(data.taxRatePercent, 0),
              taxAmount: num(data.taxAmount, 0),
              totalAmount: num(data.totalAmount, 0),
              approval: { approvedBy, approvedAt, approvalId },
              markdown,
            },
            null,
            2,
          ),
          proposal,
        };
      }

      const stampedMarkdown = `${markdown}\n\n---\n_Approved v${version} · Verified by ${approvedBy} on ${approvedAt}_\n`;
      return {
        filename: `${baseName}.md`,
        contentType: "text/markdown; charset=utf-8",
        content: stampedMarkdown,
        proposal,
      };
    }

    case "proposal_delete": {
      const input = parseOrThrow(idOnlySchema, payload);
      requireItem(clientId, "proposal", input.id);
      remove(clientId, "proposal", input.id);
      audit(clientId, ctx.actor, "sales.proposal.delete");
      return { deleted: input.id };
    }

    case "crm_sync": {
      const input = parseOrThrow(crmSyncSchema, payload);
      if (input.direction === "push") {
        if (ctx.role !== "admin") {
          throw new Problem("CRM sync push requires admin authorization.", 403);
        }
        if (!input.authorized) {
          throw new Problem(
            "Explicit admin authorization confirmation is required before pushing deals to CRM.",
            400,
          );
        }
      }

      const clientDeals = items(clientId, "deal");
      let selectedDeals: Item[];
      if (input.dealIds && input.dealIds.length > 0) {
        const byId = new Map(clientDeals.map((d) => [d.id, d]));
        selectedDeals = input.dealIds.map((id) => {
          const found = byId.get(id);
          if (!found) {
            throw new Problem("One or more deal IDs do not belong to this client.", 404);
          }
          return found;
        });
      } else {
        selectedDeals = clientDeals;
      }

      const targetById = new Map(ctx.campaign.targets.map((t) => [t.id, t]));
      const pipelineOverride =
        input.provider === "hubspot"
          ? clientEnv("MARVOZ_CRM_HUBSPOT_PIPELINE", clientId).value
          : "";
      const records = selectedDeals.map((deal) =>
        buildCrmRecord(
          input.provider,
          clientId,
          deal,
          targetById.get(deal.targetId),
          pipelineOverride,
        ),
      );

      const status = integrationStatus(clientId);
      const providerInfo = status.crm[input.provider];
      const live = status.liveEnabled;

      let mode: "dry_run" | "live" | "staged_dev" | "unconfigured";
      let syncedCount = 0;
      const results: Array<{
        dealId: string;
        targetCompany: string;
        stage: string;
        mappedStage: string;
        syncStatus: string;
        externalId: string;
      }> = [];

      if (input.direction === "dry_run") {
        mode = "dry_run";
        for (const r of records) {
          results.push({
            dealId: r.dealId,
            targetCompany: r.targetCompany,
            stage: r.stage,
            mappedStage: r.mappedStage,
            syncStatus: "preview_ready",
            externalId: "",
          });
        }
      } else if (!providerInfo.configured) {
        mode = "unconfigured";
        for (const r of records) {
          results.push({
            dealId: r.dealId,
            targetCompany: r.targetCompany,
            stage: r.stage,
            mappedStage: r.mappedStage,
            syncStatus: "staged_missing_env",
            externalId: "",
          });
        }
      } else if (!live) {
        mode = "staged_dev";
        for (const r of records) {
          results.push({
            dealId: r.dealId,
            targetCompany: r.targetCompany,
            stage: r.stage,
            mappedStage: r.mappedStage,
            syncStatus: "staged_dev_no_external_call",
            externalId: "",
          });
        }
      } else {
        mode = "live";
        for (let i = 0; i < records.length; i++) {
          const r = records[i];
          const deal = selectedDeals[i];
          const dealData = rec(deal.data);
          const externalIds = rec(dealData.externalIds);
          const existingExt = str(externalIds[input.provider]);
          try {
            const pushed = await pushCrmRecordLive(
              input.provider,
              clientId,
              r,
              existingExt,
            );
            syncedCount++;
            put(
              clientId,
              {
                kind: "deal",
                targetId: deal.targetId,
                title: deal.title,
                status: deal.status,
                due: deal.due,
                data: {
                  ...dealData,
                  externalIds: {
                    ...externalIds,
                    [input.provider]: pushed.externalId,
                  },
                  lastCrmSyncAt: new Date().toISOString(),
                  lastCrmProvider: input.provider,
                },
              },
              deal.id,
            );
            results.push({
              dealId: r.dealId,
              targetCompany: r.targetCompany,
              stage: r.stage,
              mappedStage: r.mappedStage,
              syncStatus: pushed.status,
              externalId: pushed.externalId,
            });
          } catch (err) {
            if (err instanceof Problem) throw err;
            throw new Problem(`${input.provider} CRM sync failed safely without credential exposure.`, 502);
          }
        }
      }

      const now = new Date().toISOString();
      const syncLog = put(clientId, {
        kind: "crm_sync",
        targetId: "",
        title: `${input.provider.toUpperCase()} ${input.direction === "dry_run" ? "preview" : "sync"} (${records.length} deals)`,
        status: mode === "live" ? "synced" : "staged",
        due: now.slice(0, 10),
        data: {
          provider: input.provider,
          direction: input.direction,
          mode,
          tenantId: clientId,
          envSuffix: status.envSuffix,
          envKey: providerInfo.envKey,
          configured: providerInfo.configured,
          dealCount: records.length,
          syncedCount,
          actor: ctx.actor,
          syncedAt: now,
          results,
          payloadPreview: records.slice(0, 10).map((r) => ({
            dealId: r.dealId,
            targetCompany: r.targetCompany,
            mappedStage: r.mappedStage,
            payload: r.payload,
          })),
        },
      });

      audit(clientId, ctx.actor, `sales.crm.sync:${input.provider}:${mode}`);
      return {
        syncLog,
        provider: input.provider,
        tenantId: clientId,
        mode,
        envKey: providerInfo.envKey,
        configured: providerInfo.configured,
        dealCount: records.length,
        syncedCount,
        results,
      };
    }

    default:
      throw new Problem(`Unknown sales action: ${action}`, 400);
  }
}
