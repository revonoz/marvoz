import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { buildDeterministicScoring } from "../ai";
import {
  analyzeDigitalFootprint,
  detectMartechFromHtml,
} from "../analyzers/digitalFootprint";
import {
  extractRootDomain,
  resolveTarget,
  validateB2BDomain,
} from "../analyzers/resolve";
import { analyzeSocialFootprint } from "../analyzers/socialFootprint";
import {
  analyzeWebsiteInfo,
  fetchPageHtml,
  type FetchedPage,
} from "../analyzers/websiteInfo";
import { db, saveSetting, setting, transaction } from "../db";
import { DEFAULT_GROWTH_LAB_ID, growthLabId, isGrowthLab } from "../gtm/lab";
import type {
  DigitalAgeResult,
  DigitalFootprintResult,
  ResolvedTarget,
  SecurityResult,
} from "../types";
import {
  applyIntakeToCampaign,
  blankCampaign,
  campaignDisplayName,
  clientIds,
  clientIdSchema,
  initialLaunch,
  intakeFromCampaign,
  isCampaignLocked,
  type Campaign,
  type CampaignData,
  type ClientId,
  type ClientMeta,
  type Portfolio,
} from "./campaign";
import {
  buildOnboardingReminderMessage,
  emptyIntakeAnswers,
  intakeAnswersSchema,
  onboardingStepCompletion,
  onboardingSteps,
  pixelOptions,
  validateSubmittedIntake,
  type CalibrationSample,
  type IntakeAnswers,
} from "./onboarding";
import { seedCampaign } from "./pilotSeeds";

const clientsKey = "campaign:__clients";
const tokenPattern = /^[a-zA-Z0-9_-]{24,64}$/;

export type OnboardingLinkStatus = "draft" | "in_progress" | "submitted";

export type OnboardingEventType =
  | "created"
  | "opened"
  | "prefilled"
  | "draft_saved"
  | "submitted"
  | "revoked"
  | "restored";

export interface OnboardingActivityEvent {
  id: string;
  type: OnboardingEventType;
  at: string;
  detail: string;
  step?: number;
}

export interface OnboardingLinkSummary {
  id: string;
  token: string;
  clientId: string;
  clientName: string;
  status: OnboardingLinkStatus;
  currentStep: number;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  revoked: boolean;
  syncMode: "auto_applied" | "pending_review" | null;
  openedAt: string | null;
  openCount: number;
  completedStepsCount: number;
  missingSteps: Array<{
    index: number;
    id: string;
    title: string;
    required: boolean;
  }>;
  calibratedCount: number;
  totalSamples: number;
  dormantLeadsCount: number;
  events: OnboardingActivityEvent[];
  reminderPreview: string;
}

export interface OnboardingLinkRecord extends OnboardingLinkSummary {
  answers: IntakeAnswers;
}

interface StoredLinkBody {
  currentStep: number;
  answers: IntakeAnswers;
  syncMode?: "auto_applied" | "pending_review" | null;
  openedAt?: string | null;
  openCount?: number;
  events?: OnboardingActivityEvent[];
}

const OPEN_THROTTLE_MS = 5 * 60 * 1000;
const DRAFT_COALESCE_MS = 2 * 60 * 1000;
const MAX_ACTIVITY_EVENTS = 40;

function normalizeAnswers(raw: IntakeAnswers): IntakeAnswers {
  const parsed = intakeAnswersSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fallback = emptyIntakeAnswers();
  return {
    ...fallback,
    ...raw,
    outbound: {
      ...fallback.outbound,
      ...raw?.outbound,
      dormantLeads: Array.isArray(raw?.outbound?.dormantLeads)
        ? raw.outbound.dormantLeads
        : [],
    },
    calibration: Array.isArray(raw?.calibration) ? raw.calibration : [],
  };
}

function appendEvent(
  events: OnboardingActivityEvent[],
  entry: Omit<OnboardingActivityEvent, "id">,
): OnboardingActivityEvent[] {
  const next: OnboardingActivityEvent = {
    id: crypto.randomUUID(),
    ...entry,
  };
  return [...events, next].slice(-MAX_ACTIVITY_EVENTS);
}

function dispatchOnboardingWebhook(
  event: "onboarding.first_opened" | "onboarding.submitted",
  summary: OnboardingLinkSummary,
): void {
  const targetUrl = process.env.LEAD_WEBHOOK_URL?.trim();
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;
  // Privacy boundary: only emit funnel metadata & counts, never exclusions, contact emails, or token.
  const payload = {
    event,
    timestamp: new Date().toISOString(),
    clientId: summary.clientId,
    clientName: summary.clientName,
    linkId: summary.id,
    status: summary.status,
    syncMode: summary.syncMode,
    completedStepsCount: summary.completedStepsCount,
    calibratedCount: summary.calibratedCount,
    dormantLeadsCount: summary.dormantLeadsCount,
  };
  void fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

function isFoundingId(id: string): id is ClientId {
  return (clientIds as readonly string[]).includes(id);
}

function readRegisteredIds(): string[] {
  const stored = setting<{ ids?: unknown }>(clientsKey);
  const extras = Array.isArray(stored?.ids)
    ? stored.ids.filter(
        (id): id is string =>
          typeof id === "string" && clientIdSchema.safeParse(id).success,
      )
    : [];
  return Array.from(new Set<string>([...clientIds, ...extras]));
}

export function registerClientId(id: string) {
  const current = readRegisteredIds();
  if (!current.includes(id)) {
    saveSetting(clientsKey, { ids: [...current, id] });
  }
}

function readCampaignTx(
  id: string,
): { revision: number; value: Campaign } | undefined {
  if (!clientIdSchema.safeParse(id).success) return undefined;
  const stored = setting<{ revision: number; value: Campaign }>(
    "campaign:" + id,
  );
  if (stored) return stored;
  if (isFoundingId(id)) return { revision: 0, value: seedCampaign(id) };
  return undefined;
}

export function campaignExists(id: string): boolean {
  return Boolean(readCampaignTx(id));
}

export function loadCampaignPortfolio(): CampaignData {
  const launchStored = setting<{
    revision: number;
    value: Portfolio["launch"];
  }>("campaign:launch") ?? {
    revision: 0,
    value: initialLaunch,
  };
  const ids = readRegisteredIds();
  const portfolio: Record<string, Portfolio["launch"] | Campaign> = {
    launch: launchStored.value,
  };
  const revisions: Record<string, number> = {
    launch: launchStored.revision,
  };
  const clients: ClientMeta[] = [];

  for (const id of ids) {
    const entry = readCampaignTx(id);
    if (!entry) continue;
    portfolio[id] = entry.value;
    revisions[id] = entry.revision;
    clients.push({
      id,
      name: campaignDisplayName(entry.value),
      website: entry.value.website || "",
    });
  }

  return {
    portfolio: portfolio as Portfolio,
    revisions,
    clients,
  };
}

export function slugifyClientId(
  name: string,
  existingIds: Set<string>,
): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "client";
  const normalizedBase = base.length >= 2 ? base : base + "-co";
  if (
    clientIdSchema.safeParse(normalizedBase).success &&
    !existingIds.has(normalizedBase)
  ) {
    return normalizedBase;
  }
  for (let i = 2; i < 1000; i++) {
    const candidate = `${normalizedBase.slice(0, 42)}-${i}`;
    if (
      clientIdSchema.safeParse(candidate).success &&
      !existingIds.has(candidate)
    ) {
      return candidate;
    }
  }
  return `client-${crypto.randomBytes(4).toString("hex")}`;
}

function createDynamicClientTx(
  name: string,
  website = "",
  ownerManagerId?: string,
): Campaign {
  const cleanName = name.trim().slice(0, 120);
  if (!cleanName) throw Error("Client name is required.");
  const cleanWebsite = website.trim();
  if (cleanWebsite) {
    let parsed: URL;
    try {
      parsed = new URL(cleanWebsite);
    } catch {
      throw Error("Website must be a valid https:// URL.");
    }
    if (parsed.protocol !== "https:") {
      throw Error("Website must start with https://.");
    }
  }
  const existingIds = new Set<string>(readRegisteredIds());
  existingIds.add(DEFAULT_GROWTH_LAB_ID);
  existingIds.add(growthLabId());
  const rows = db()
    .prepare("SELECT name FROM settings WHERE name LIKE 'campaign:%'")
    .all();
  for (const row of rows) {
    const key = String(row.name).slice("campaign:".length);
    if (key && key !== "__clients") existingIds.add(key);
  }
  const id = slugifyClientId(cleanName, existingIds);
  const campaign = blankCampaign(id, cleanName, cleanWebsite);
  saveSetting("campaign:" + id, { revision: 0, value: campaign });
  registerClientId(id);
  const cleanManagerId = ownerManagerId?.trim();
  if (cleanManagerId) {
    saveSetting("gtm:service:" + id, {
      mode: "managed",
      managerIds: [cleanManagerId],
    });
  }
  return campaign;
}

export function createDynamicClient(
  name: string,
  website = "",
  ownerManagerId?: string,
): Campaign {
  return transaction(() =>
    createDynamicClientTx(name, website, ownerManagerId),
  );
}

export function resolveCampaignIntake(
  clientId: string,
  decision: "apply" | "dismiss",
): { revision: number; value: Campaign } {
  if (isGrowthLab(clientId)) {
    throw Error(
      "Marvoz Growth Lab is an internal agency workspace and does not use client onboarding intake.",
    );
  }
  return transaction(() => {
    if (!clientIdSchema.safeParse(clientId).success) {
      throw Error("Invalid client ID.");
    }
    const current = readCampaignTx(clientId);
    if (!current) throw Error("Client not found.");
    if (!current.value.intake)
      throw Error("No submitted onboarding brief to review.");
    const nextValue: Campaign =
      decision === "apply"
        ? {
            ...applyIntakeToCampaign(
              current.value,
              current.value.intake.answers,
            ),
            intake: { ...current.value.intake, status: "auto_applied" },
          }
        : {
            ...current.value,
            intake: { ...current.value.intake, status: "reviewed" },
          };
    const saved = { revision: current.revision + 1, value: nextValue };
    saveSetting("campaign:" + clientId, saved);
    registerClientId(clientId);
    return saved;
  });
}

function parseBody(raw: string): StoredLinkBody {
  const body = JSON.parse(raw) as StoredLinkBody;
  return {
    currentStep: typeof body.currentStep === "number" ? body.currentStep : 0,
    answers: normalizeAnswers(body.answers),
    syncMode: body.syncMode ?? null,
    openedAt: body.openedAt ?? null,
    openCount: typeof body.openCount === "number" ? body.openCount : 0,
    events: Array.isArray(body.events) ? body.events : [],
  };
}

function mapLinkRow(row: Record<string, unknown>): OnboardingLinkRecord {
  const body = parseBody(String(row.body));
  const status = String(row.status) as OnboardingLinkStatus;
  const clientName = String(row.client_name);
  const completion = onboardingStepCompletion(body.answers);
  const calibratedCount = body.answers.calibration.filter(
    (c) => c.verdict !== "unrated",
  ).length;
  const totalSamples = body.answers.calibration.length;
  const dormantLeadsCount = body.answers.outbound.dormantLeads.length;

  return {
    id: String(row.id),
    token: String(row.token),
    clientId: String(row.client_id),
    clientName,
    status,
    currentStep: body.currentStep,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    revoked: Boolean(row.revoked),
    syncMode: body.syncMode ?? null,
    openedAt: body.openedAt ?? null,
    openCount: body.openCount ?? 0,
    completedStepsCount: completion.completedCount,
    missingSteps: completion.missingSteps,
    calibratedCount,
    totalSamples,
    dormantLeadsCount,
    events: body.events ?? [],
    reminderPreview: buildOnboardingReminderMessage({
      clientName,
      status,
      missingSteps: completion.missingSteps,
      calibratedCount,
      totalSamples,
      completedStepsCount: completion.completedCount,
    }),
    answers: body.answers,
  };
}

function toSummary(record: OnboardingLinkRecord): OnboardingLinkSummary {
  return {
    id: record.id,
    token: record.token,
    clientId: record.clientId,
    clientName: record.clientName,
    status: record.status,
    currentStep: record.currentStep,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    submittedAt: record.submittedAt,
    revoked: record.revoked,
    syncMode: record.syncMode,
    openedAt: record.openedAt,
    openCount: record.openCount,
    completedStepsCount: record.completedStepsCount,
    missingSteps: record.missingSteps,
    calibratedCount: record.calibratedCount,
    totalSamples: record.totalSamples,
    dormantLeadsCount: record.dormantLeadsCount,
    events: record.events,
    reminderPreview: record.reminderPreview,
  };
}

export function createOnboardingLink(input: {
  clientId?: string;
  clientName?: string;
  website?: string;
  forceNew?: boolean;
  samples?: Array<{ company: string; website: string; angle?: string }>;
  ownerManagerId?: string;
}): OnboardingLinkRecord {
  const customSamples: CalibrationSample[] = (input.samples ?? [])
    .slice(0, 15)
    .map((s, idx) => ({
      id: `sample-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
      company: s.company.trim().slice(0, 160),
      website: s.website.trim().slice(0, 320),
      angle: (s.angle ?? "").trim().slice(0, 2400),
      verdict: "unrated",
      reason: "",
    }));

  if (input.clientId && isGrowthLab(input.clientId)) {
    throw Error(
      "Client onboarding links are disabled for Marvoz Growth Lab (private internal agency workspace).",
    );
  }

  return transaction((sql: DatabaseSync) => {
    let campaign: Campaign;
    if (input.clientId) {
      const existing = readCampaignTx(input.clientId);
      if (!existing) throw Error("Client campaign not found.");
      campaign = existing.value;
      if (!input.forceNew) {
        const activeRow = sql
          .prepare(
            "SELECT * FROM onboarding_links WHERE client_id=? AND revoked=0 AND status!='submitted' ORDER BY updated_at DESC LIMIT 1",
          )
          .get(campaign.id);
        if (activeRow) {
          const existingRecord = mapLinkRow(
            activeRow as Record<string, unknown>,
          );
          if (
            customSamples.length > 0 &&
            existingRecord.answers.calibration.every(
              (c) => c.verdict === "unrated",
            )
          ) {
            const now = new Date().toISOString();
            const rawBody = parseBody(
              String((activeRow as Record<string, unknown>).body),
            );
            const nextBody: StoredLinkBody = {
              ...rawBody,
              answers: {
                ...rawBody.answers,
                calibration: customSamples,
              },
            };
            sql
              .prepare(
                "UPDATE onboarding_links SET updated_at=?, body=? WHERE id=?",
              )
              .run(now, JSON.stringify(nextBody), existingRecord.id);
            const refreshed = sql
              .prepare("SELECT * FROM onboarding_links WHERE id=?")
              .get(existingRecord.id);
            return mapLinkRow(refreshed as Record<string, unknown>);
          }
          return existingRecord;
        }
      }
    } else {
      campaign = createDynamicClientTx(
        input.clientName || "",
        input.website || "",
        input.ownerManagerId,
      );
    }

    const id = crypto.randomUUID();
    const token = crypto.randomBytes(24).toString("base64url");
    const now = new Date().toISOString();
    const clientName = campaignDisplayName(campaign);
    const answers = intakeFromCampaign(campaign);
    if (customSamples.length > 0) {
      answers.calibration = customSamples;
    }
    const events = appendEvent([], {
      type: "created",
      at: now,
      detail:
        answers.calibration.length > 0
          ? `Created onboarding link with ${answers.calibration.length} sample account${answers.calibration.length === 1 ? "" : "s"}`
          : "Created onboarding link",
    });
    const body: StoredLinkBody = {
      currentStep: 0,
      answers,
      syncMode: null,
      openedAt: null,
      openCount: 0,
      events,
    };

    sql
      .prepare(
        "INSERT INTO onboarding_links(id, token, client_id, client_name, status, created_at, updated_at, submitted_at, revoked, body) VALUES (?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        id,
        token,
        campaign.id,
        clientName,
        "draft",
        now,
        now,
        null,
        0,
        JSON.stringify(body),
      );

    const inserted = sql
      .prepare("SELECT * FROM onboarding_links WHERE id=?")
      .get(id);
    return mapLinkRow(inserted as Record<string, unknown>);
  });
}

export function listOnboardingLinks(): OnboardingLinkSummary[] {
  const rows = db()
    .prepare("SELECT * FROM onboarding_links ORDER BY updated_at DESC")
    .all();
  return rows
    .filter(
      (row) => !isGrowthLab(String((row as Record<string, unknown>).client_id || "")),
    )
    .map((row) => toSummary(mapLinkRow(row as Record<string, unknown>)));
}

export function getActiveOnboardingByToken(
  token: string,
): OnboardingLinkRecord | null {
  if (!tokenPattern.test(token)) return null;
  const row = db()
    .prepare("SELECT * FROM onboarding_links WHERE token=? AND revoked=0")
    .get(token) as Record<string, unknown> | undefined;
  if (!row || isGrowthLab(String(row.client_id || ""))) return null;
  return mapLinkRow(row);
}

export function recordOnboardingOpen(
  token: string,
): OnboardingLinkRecord | null {
  if (!tokenPattern.test(token)) return null;
  let notifyFirstOpen: OnboardingLinkSummary | null = null;

  const record = transaction((sql: DatabaseSync) => {
    const row = sql
      .prepare("SELECT * FROM onboarding_links WHERE token=? AND revoked=0")
      .get(token) as Record<string, unknown> | undefined;
    if (!row || isGrowthLab(String(row.client_id || ""))) return null;

    const rawBody = parseBody(String(row.body));
    const events = rawBody.events ?? [];
    const lastOpen = [...events].reverse().find((e) => e.type === "opened");
    const nowMs = Date.now();
    const withinThrottle =
      lastOpen !== undefined &&
      Number.isFinite(Date.parse(lastOpen.at)) &&
      nowMs - Date.parse(lastOpen.at) < OPEN_THROTTLE_MS;

    if (withinThrottle) {
      return mapLinkRow(row as Record<string, unknown>);
    }

    const now = new Date(nowMs).toISOString();
    const isFirstOpen = !rawBody.openedAt;
    const nextOpenedAt = rawBody.openedAt ?? now;
    const nextOpenCount = (rawBody.openCount ?? 0) + 1;
    const nextEvents = appendEvent(events, {
      type: "opened",
      at: now,
      detail: isFirstOpen
        ? "Client opened onboarding link for the first time"
        : `Client opened onboarding link (visit #${nextOpenCount})`,
    });
    const nextBody: StoredLinkBody = {
      ...rawBody,
      openedAt: nextOpenedAt,
      openCount: nextOpenCount,
      events: nextEvents,
    };

    sql
      .prepare("UPDATE onboarding_links SET body=? WHERE id=?")
      .run(
        JSON.stringify(nextBody),
        String((row as Record<string, unknown>).id),
      );

    const updatedRow = sql
      .prepare("SELECT * FROM onboarding_links WHERE id=?")
      .get(String((row as Record<string, unknown>).id));
    const mapped = mapLinkRow(updatedRow as Record<string, unknown>);
    if (isFirstOpen) {
      notifyFirstOpen = toSummary(mapped);
    }
    return mapped;
  });

  if (notifyFirstOpen) {
    dispatchOnboardingWebhook("onboarding.first_opened", notifyFirstOpen);
  }
  return record;
}

export function recordOnboardingPrefill(
  token: string,
  scannedDomain: string,
): void {
  if (!tokenPattern.test(token)) return;
  transaction((sql: DatabaseSync) => {
    const row = sql
      .prepare("SELECT * FROM onboarding_links WHERE token=? AND revoked=0")
      .get(token) as Record<string, unknown> | undefined;
    if (!row || isGrowthLab(String(row.client_id || ""))) return;
    const rawBody = parseBody(String((row as Record<string, unknown>).body));
    const now = new Date().toISOString();
    const nextBody: StoredLinkBody = {
      ...rawBody,
      events: appendEvent(rawBody.events ?? [], {
        type: "prefilled",
        at: now,
        step: 0,
        detail: `Auto-filled company intelligence from ${scannedDomain}`,
      }),
    };
    sql
      .prepare("UPDATE onboarding_links SET updated_at=?, body=? WHERE id=?")
      .run(
        now,
        JSON.stringify(nextBody),
        String((row as Record<string, unknown>).id),
      );
  });
}

export function saveOnboardingDraft(
  token: string,
  currentStep: number,
  answers: IntakeAnswers,
): { updatedAt: string } | null {
  if (!tokenPattern.test(token)) return null;
  return transaction((sql: DatabaseSync) => {
    const row = sql
      .prepare("SELECT * FROM onboarding_links WHERE token=? AND revoked=0")
      .get(token) as Record<string, unknown> | undefined;
    if (!row || isGrowthLab(String(row.client_id || ""))) return null;
    const current = mapLinkRow(row as Record<string, unknown>);
    const rawBody = parseBody(String((row as Record<string, unknown>).body));
    const nextStatus: OnboardingLinkStatus =
      current.status === "submitted" ? "submitted" : "in_progress";
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const clampedStep = Math.max(0, Math.min(7, Math.floor(currentStep)));
    const stepTitle =
      onboardingSteps[clampedStep]?.title ?? `Step ${clampedStep + 1}`;
    const existingEvents = [...(rawBody.events ?? [])];
    const lastEvent = existingEvents[existingEvents.length - 1];
    const canCoalesce =
      lastEvent?.type === "draft_saved" &&
      lastEvent.step === clampedStep &&
      Number.isFinite(Date.parse(lastEvent.at)) &&
      nowMs - Date.parse(lastEvent.at) < DRAFT_COALESCE_MS;

    const nextEvents = canCoalesce
      ? [
          ...existingEvents.slice(0, -1),
          {
            ...lastEvent,
            at: now,
            detail: `Saved Step ${clampedStep + 1}: ${stepTitle}`,
          },
        ]
      : appendEvent(existingEvents, {
          type: "draft_saved",
          at: now,
          step: clampedStep,
          detail: `Saved Step ${clampedStep + 1}: ${stepTitle}`,
        });

    const nextName = answers.company.companyName.trim() || current.clientName;
    const nextBody: StoredLinkBody = {
      currentStep: clampedStep,
      answers: normalizeAnswers(answers),
      syncMode: current.syncMode,
      openedAt: rawBody.openedAt ?? null,
      openCount: rawBody.openCount ?? 0,
      events: nextEvents,
    };
    sql
      .prepare(
        "UPDATE onboarding_links SET client_name=?, status=?, updated_at=?, body=? WHERE id=?",
      )
      .run(nextName, nextStatus, now, JSON.stringify(nextBody), current.id);
    return { updatedAt: now };
  });
}

export function submitOnboardingAnswers(
  token: string,
  answers: IntakeAnswers,
):
  | {
      ok: true;
      syncMode: "auto_applied" | "pending_review";
      submittedAt: string;
    }
  | { ok: false; notFound?: boolean; step: number; error: string } {
  const normalizedAnswers = normalizeAnswers(answers);
  const validation = validateSubmittedIntake(normalizedAnswers);
  if (!validation.ok) return validation;
  if (!tokenPattern.test(token)) {
    return {
      ok: false,
      notFound: true,
      step: 0,
      error: "Onboarding link is unavailable.",
    };
  }

  let notifySubmitted: OnboardingLinkSummary | null = null;
  const result = transaction((sql: DatabaseSync) => {
    const row = sql
      .prepare("SELECT * FROM onboarding_links WHERE token=? AND revoked=0")
      .get(token) as Record<string, unknown> | undefined;
    if (!row || isGrowthLab(String(row.client_id || ""))) {
      return {
        ok: false,
        notFound: true,
        step: 0,
        error: "Onboarding link is unavailable.",
      } as const;
    }
    const link = mapLinkRow(row as Record<string, unknown>);
    const rawBody = parseBody(String((row as Record<string, unknown>).body));
    const now = new Date().toISOString();
    const existing = readCampaignTx(link.clientId) ?? {
      revision: 0,
      value: blankCampaign(
        link.clientId,
        link.clientName,
        normalizedAnswers.company.website,
      ),
    };
    const locked = isCampaignLocked(existing.value);
    const syncMode = locked ? "pending_review" : "auto_applied";
    const intakeRecord = {
      submittedAt: now,
      status: syncMode,
      answers: normalizedAnswers,
    } as const;
    const nextCampaign: Campaign = locked
      ? { ...existing.value, intake: intakeRecord }
      : {
          ...applyIntakeToCampaign(existing.value, normalizedAnswers),
          intake: intakeRecord,
        };

    saveSetting("campaign:" + link.clientId, {
      revision: existing.revision + 1,
      value: nextCampaign,
    });
    registerClientId(link.clientId);

    const nextName =
      normalizedAnswers.company.companyName.trim() || link.clientName;
    const nextEvents = appendEvent(rawBody.events ?? [], {
      type: "submitted",
      at: now,
      step: 7,
      detail:
        syncMode === "auto_applied"
          ? "Submitted onboarding brief (auto-applied to campaign)"
          : "Submitted onboarding brief (queued for admin review)",
    });
    const nextBody: StoredLinkBody = {
      currentStep: 7,
      answers: normalizedAnswers,
      syncMode,
      openedAt: rawBody.openedAt ?? now,
      openCount: rawBody.openCount ?? 1,
      events: nextEvents,
    };
    sql
      .prepare(
        "UPDATE onboarding_links SET client_name=?, status='submitted', submitted_at=?, updated_at=?, body=? WHERE id=?",
      )
      .run(nextName, now, now, JSON.stringify(nextBody), link.id);

    const updatedRow = sql
      .prepare("SELECT * FROM onboarding_links WHERE id=?")
      .get(link.id);
    notifySubmitted = toSummary(
      mapLinkRow(updatedRow as Record<string, unknown>),
    );

    return { ok: true, syncMode, submittedAt: now } as const;
  });

  if (result.ok && notifySubmitted) {
    dispatchOnboardingWebhook("onboarding.submitted", notifySubmitted);
  }
  return result;
}

export function setOnboardingLinkRevokedForStaff(
  id: string,
  revoked: boolean,
  checkAccess?: (clientId: string) => boolean,
):
  | { status: "ok"; link: OnboardingLinkSummary }
  | { status: "not_found" }
  | { status: "forbidden" } {
  return transaction((sql: DatabaseSync) => {
    const existingRow = sql
      .prepare("SELECT * FROM onboarding_links WHERE id=?")
      .get(id) as Record<string, unknown> | undefined;
    if (!existingRow) return { status: "not_found" as const };
    const linkClientId = String(existingRow.client_id || "");
    if (isGrowthLab(linkClientId) && !revoked) {
      return { status: "forbidden" as const };
    }
    if (checkAccess && !checkAccess(linkClientId)) {
      return { status: "forbidden" as const };
    }

    const now = new Date().toISOString();
    const rawBody = parseBody(String(existingRow.body));
    const nextBody: StoredLinkBody = {
      ...rawBody,
      events: appendEvent(rawBody.events ?? [], {
        type: revoked ? "revoked" : "restored",
        at: now,
        detail: revoked
          ? "Onboarding link revoked by admin"
          : "Onboarding link restored by admin",
      }),
    };
    sql
      .prepare(
        "UPDATE onboarding_links SET revoked=?, updated_at=?, body=? WHERE id=?",
      )
      .run(Number(revoked), now, JSON.stringify(nextBody), id);
    const row = sql
      .prepare("SELECT * FROM onboarding_links WHERE id=?")
      .get(id);
    if (!row) return { status: "not_found" as const };
    return {
      status: "ok" as const,
      link: toSummary(mapLinkRow(row as Record<string, unknown>)),
    };
  });
}

export function setOnboardingLinkRevoked(
  id: string,
  revoked: boolean,
): OnboardingLinkSummary | null {
  const result = setOnboardingLinkRevokedForStaff(id, revoked);
  return result.status === "ok" ? result.link : null;
}

function stubSecurity(url: string): SecurityResult {
  return {
    isHttps: url.startsWith("https://"),
    redirectsToHttps: url.startsWith("https://"),
    tls: {
      valid: true,
      issuer: "",
      validTo: "",
      daysRemaining: null,
      protocol: "",
    },
    headers: [],
    emailDeliverability: {
      mxRecords: [],
      mxProvider: "",
      hasSpf: false,
      spfRecord: "",
      hasDmarc: false,
      dmarcRecord: "",
      dmarcPolicy: "missing",
      dkimSelectorsFound: [],
    },
  };
}

function stubDigitalAge(): DigitalAgeResult {
  return {
    rdapAvailable: false,
    registeredAt: null,
    updatedAt: null,
    expiresAt: null,
    registrar: null,
    domainAgeYears: null,
    waybackAvailable: false,
    earliestArchiveDate: null,
    archiveAgeYears: null,
    maturityTier: "Unknown",
    notes: [],
  };
}

function mapDetectedPixels(
  martech: DigitalFootprintResult["martech"],
): string[] {
  const matched = new Set<string>();
  const all = [...martech.analytics, ...martech.adPixels, ...martech.crmAndMap];
  for (const tag of all) {
    if (tag.includes("GA4")) matched.add(pixelOptions[0]);
    if (tag.includes("LinkedIn Insight")) matched.add(pixelOptions[1]);
    if (tag.includes("Google Ads")) matched.add(pixelOptions[2]);
    if (tag.includes("Google Tag Manager")) matched.add(pixelOptions[3]);
    if (tag.includes("Meta Pixel")) matched.add(pixelOptions[4]);
    if (tag.includes("HubSpot") || tag.includes("Marketo"))
      matched.add(pixelOptions[5]);
  }
  return Array.from(matched);
}

export async function prefillOnboardingFromWebsite(
  rawWebsite: string,
  customLoad?: (url: string) => Promise<FetchedPage>,
): Promise<Partial<IntakeAnswers>> {
  const trimmed = rawWebsite.trim();
  const normalizedInput = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let target: ResolvedTarget;
  if (customLoad) {
    const parsed = new URL(normalizedInput);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const b2b = validateB2BDomain(host);
    if (!b2b.allowed) throw Error(b2b.reason || "Invalid B2B domain.");
    target = {
      input: trimmed,
      domain: host,
      rootDomain: extractRootDomain(host),
      url: `https://${host}`,
      companyName: host.split(".")[0].replace(/^\w/, (ch) => ch.toUpperCase()),
      resolvedFromName: false,
    };
  } else {
    target = await resolveTarget(normalizedInput);
  }

  const page = customLoad
    ? await customLoad(target.url)
    : await fetchPageHtml(target.url, 8000);
  if (!page.ok && !page.html) {
    throw Error(
      page.error ||
        `Could not fetch ${target.domain}. Check the URL and try again.`,
    );
  }

  const noopProbe = async (url: string, path: string) => ({
    url,
    path,
    status: 404,
    exists: false,
  });

  const websiteInfo = await analyzeWebsiteInfo(
    target,
    page,
    customLoad ? noopProbe : undefined,
    customLoad,
  );
  if (!websiteInfo.reachable) {
    throw Error("Website appears unreachable or blocked automated access.");
  }

  const footprint: DigitalFootprintResult = customLoad
    ? {
        hasRobotsTxt: false,
        hasSitemapXml: false,
        hasLlmsTxt: false,
        aiCrawlers: [],
        jsonLdTypes: [],
        martech: detectMartechFromHtml(page.html, page.headers),
        subdomains: [],
      }
    : await analyzeDigitalFootprint(target, page.html, page.headers);

  const socialFootprint = await analyzeSocialFootprint(
    page.html,
    target.url,
    customLoad
      ? async () => ({
          ok: false,
          status: 404,
          url: "",
          headers: new Headers(),
          buffer: Buffer.alloc(0),
          text: async () => "",
        })
      : undefined,
  );

  const scoring = buildDeterministicScoring(target, {
    websiteInfo,
    security: stubSecurity(target.url),
    digitalFootprint: footprint,
    socialFootprint,
    digitalAge: stubDigitalAge(),
  });

  const base = emptyIntakeAnswers();
  const detectedTech = Array.from(
    new Set([
      ...footprint.martech.crmAndMap,
      ...footprint.martech.analytics,
      ...footprint.martech.adPixels,
      ...footprint.martech.cmsAndFramework,
    ]),
  );
  const linkedInUrl =
    socialFootprint.profiles.find((p) => p.platform === "LinkedIn" && p.url)
      ?.url || "";

  const offerSummary =
    scoring.companyProfile.coreOfferings.filter(Boolean).join(", ") ||
    websiteInfo.h1[0] ||
    websiteInfo.metaDescription;

  return {
    company: {
      ...base.company,
      companyName: websiteInfo.brandName || target.companyName,
      website: target.url,
      industry: scoring.companyProfile.industry,
      primaryOffer: offerSummary,
      problemSolved:
        websiteInfo.metaDescription || websiteInfo.heroText.slice(0, 320),
      engagementModel: scoring.companyProfile.businessModel,
    },
    icp: {
      ...base.icp,
      targetIndustries: scoring.icpProfile.targetIndustries.join(", "),
      companySizeBands: scoring.icpProfile.companySize,
      decisionMakers: scoring.icpProfile.decisionMakers.join(", "),
    },
    signals: {
      ...base.signals,
      buyingTriggers: scoring.icpProfile.buyingTriggers.join(", "),
    },
    proof: {
      ...base.proof,
      certifications: websiteInfo.trust.complianceMarkers.join(", "),
      execLinkedInUrls: linkedInUrl,
    },
    ads: {
      ...base.ads,
      installedPixels: mapDetectedPixels(footprint.martech),
      landingPagesAndMagnets: websiteInfo.keyPages
        .filter((k) => k.exists)
        .map((k) => k.url)
        .slice(0, 5)
        .join("\n"),
    },
    handoff: {
      ...base.handoff,
      crmUsed: footprint.martech.crmAndMap[0] || base.handoff.crmUsed,
    },
    prefillMeta: {
      scannedDomain: target.rootDomain,
      scannedAt: new Date().toISOString(),
      detectedTech,
    },
  };
}
