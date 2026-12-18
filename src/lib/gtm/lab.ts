import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { BRAND } from "../brand";
import { db, saveSetting, setting, transaction } from "../db";
import {
  campaignSchema,
  clientIds,
  clientIdSchema,
  type Campaign,
} from "../sales/campaign";

export const DEFAULT_GROWTH_LAB_ID = "marvoz-growth-lab";

const GROWTH_LAB_SETTING_KEY = "gtm:growth_lab";
const CLIENTS_KEY = "campaign:__clients";

interface StoredGrowthLabRecord {
  clientId?: unknown;
  createdAt?: unknown;
}

function tableExists(sql: DatabaseSync, tableName: string): boolean {
  const row = sql
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
    )
    .get(tableName);
  return Boolean(row);
}

function readSettingRow<T>(sql: DatabaseSync, name: string): T | undefined {
  const row = sql
    .prepare("SELECT value FROM settings WHERE name=?")
    .get(name) as Record<string, unknown> | undefined;
  if (!row || typeof row.value !== "string") return undefined;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return undefined;
  }
}

function readStoredGrowthLabId(sql?: DatabaseSync): string | null {
  const stored = sql
    ? readSettingRow<StoredGrowthLabRecord>(sql, GROWTH_LAB_SETTING_KEY)
    : setting<StoredGrowthLabRecord>(GROWTH_LAB_SETTING_KEY);
  if (!stored || typeof stored !== "object") return null;
  const parsed = clientIdSchema.safeParse(stored.clientId);
  return parsed.success ? parsed.data : null;
}

function readRegisteredExtraIds(sql: DatabaseSync): string[] {
  const stored = readSettingRow<{ ids?: unknown }>(sql, CLIENTS_KEY);
  if (!Array.isArray(stored?.ids)) return [];
  return stored.ids.filter(
    (id): id is string =>
      typeof id === "string" && clientIdSchema.safeParse(id).success,
  );
}

function isClientRegistered(sql: DatabaseSync, id: string): boolean {
  if ((clientIds as readonly string[]).includes(id)) return true;
  return readRegisteredExtraIds(sql).includes(id);
}

function registerClientIdTx(sql: DatabaseSync, id: string): void {
  const extras = readRegisteredExtraIds(sql);
  const combined = Array.from(new Set<string>([...clientIds, ...extras]));
  if (!combined.includes(id)) {
    sql
      .prepare("INSERT OR REPLACE INTO settings VALUES(?,?)")
      .run(CLIENTS_KEY, JSON.stringify({ ids: [...combined, id] }));
  }
}

function isIdOccupied(sql: DatabaseSync, candidate: string): boolean {
  if ((clientIds as readonly string[]).includes(candidate)) return true;
  if (readRegisteredExtraIds(sql).includes(candidate)) return true;
  if (readSettingRow(sql, "campaign:" + candidate) !== undefined) return true;
  if (readSettingRow(sql, "gtm:service:" + candidate) !== undefined) {
    return true;
  }

  const fixedTables = [
    "gtm_items",
    "onboarding_links",
    "research_tables",
    "gtm_audit",
  ] as const;
  for (const table of fixedTables) {
    const row = sql
      .prepare(`SELECT 1 FROM ${table} WHERE client_id=? LIMIT 1`)
      .get(candidate);
    if (row) return true;
  }

  const optionalTables = [
    "gtm_portal_invites",
    "gtm_portal_sessions",
    "gtm_delivery_audit",
  ] as const;
  for (const table of optionalTables) {
    if (!tableExists(sql, table)) continue;
    const row = sql
      .prepare(`SELECT 1 FROM ${table} WHERE client_id=? LIMIT 1`)
      .get(candidate);
    if (row) return true;
  }

  return false;
}

function findAvailableGrowthLabId(sql: DatabaseSync): string {
  if (!isIdOccupied(sql, DEFAULT_GROWTH_LAB_ID)) {
    return DEFAULT_GROWTH_LAB_ID;
  }
  const namedFallback = `${DEFAULT_GROWTH_LAB_ID}-agency`;
  if (
    clientIdSchema.safeParse(namedFallback).success &&
    !isIdOccupied(sql, namedFallback)
  ) {
    return namedFallback;
  }
  for (let i = 2; i < 1000; i++) {
    const candidate = `${DEFAULT_GROWTH_LAB_ID}-${i}`;
    if (
      clientIdSchema.safeParse(candidate).success &&
      !isIdOccupied(sql, candidate)
    ) {
      return candidate;
    }
  }
  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = `${DEFAULT_GROWTH_LAB_ID}-${crypto.randomBytes(4).toString("hex")}`;
    if (
      clientIdSchema.safeParse(candidate).success &&
      !isIdOccupied(sql, candidate)
    ) {
      return candidate;
    }
  }
  throw new Error("Could not allocate a unique Growth Lab identifier.");
}

function buildGrowthLabCampaign(id: string): Campaign {
  const candidate: Campaign = {
    id,
    name: "Marvoz Growth Lab",
    website: `https://${BRAND.DOMAIN}`,
    offer:
      "Evidence-backed B2B growth audit transitioning into a 90-day Managed GTM or Assisted GTM engagement.",
    market:
      "India primary (configurable for international expansion across US, Europe, Middle East, and APAC) across cross-sector B2B businesses.",
    roles:
      "Founders, CEOs, Managing Directors, Business Directors, and Sales Heads / VP Sales",
    proof:
      "Verified public-evidence GTM audits, buyer-permission workflows, and structured 90-day Managed GTM or Assisted GTM execution.",
    exclusions: "",
    owner: `${BRAND.COMPANY_NAME} Leadership (${BRAND.SUPPORT_EMAIL})`,
    scope:
      "Initial GTM & pipeline growth audit leading into a 90-day Managed GTM or Assisted GTM engagement.",
    fee: null,
    terms: "",
    cap: null,
    advance: 0,
    expenses: 0,
    audienceApproved: false,
    termsApproved: false,
    copyApproved: false,
    template:
      "We reviewed public GTM signals at [company] and prepared a focused growth audit covering pipeline gaps. Marvoz pairs the audit with a 90-day Managed GTM or Assisted GTM sprint. Would reviewing the brief audit be useful?",
    targets: [],
    intake: null,
  };
  return campaignSchema.parse(candidate);
}

/**
 * Returns the durable reserved identifier for the private Marvoz Growth Lab engagement.
 * Defaults to 'marvoz-growth-lab', or a collision-safe persisted ID if an existing client
 * already occupied 'marvoz-growth-lab' prior to Growth Lab initialization.
 */
export function growthLabId(): string {
  const sql = db();
  const stored = readStoredGrowthLabId(sql);
  if (stored) return stored;
  return findAvailableGrowthLabId(sql);
}

/**
 * Checks whether a clientId refers to the private Marvoz Growth Lab agency workspace.
 * Never misclassifies a pre-existing colliding client as Growth Lab.
 */
export function isGrowthLab(clientId: string): boolean {
  if (typeof clientId !== "string") return false;
  const clean = clientId.trim();
  if (!clean) return false;
  const sql = db();
  const stored = readStoredGrowthLabId(sql);
  if (stored !== null) return clean === stored;
  return clean === findAvailableGrowthLabId(sql);
}

/**
 * Idempotently provisions and returns the durable private Marvoz Growth Lab engagement.
 * Preserves all founding and existing client data; never overwrites an existing client
 * or existing Growth Lab edits / manager assignments.
 */
export function ensureGrowthLab(): string {
  const sql = db();
  const existingId = readStoredGrowthLabId(sql);
  const existingService = existingId
    ? readSettingRow<{ mode?: unknown; managerIds?: unknown }>(
        sql,
        "gtm:service:" + existingId,
      )
    : undefined;
  if (
    existingId &&
    readSettingRow(sql, "campaign:" + existingId) !== undefined &&
    existingService !== undefined &&
    existingService.mode === "managed" &&
    Array.isArray(existingService.managerIds) &&
    isClientRegistered(sql, existingId)
  ) {
    return existingId;
  }

  return transaction((tx) => {
    const storedId = readStoredGrowthLabId(tx);
    const id = storedId ?? findAvailableGrowthLabId(tx);
    const now = new Date().toISOString();

    if (readSettingRow(tx, "campaign:" + id) === undefined) {
      saveSetting("campaign:" + id, {
        revision: 0,
        value: buildGrowthLabCampaign(id),
      });
    }

    const storedService = readSettingRow<{
      mode?: unknown;
      managerIds?: unknown;
    }>(tx, "gtm:service:" + id);
    if (
      storedService === undefined ||
      storedService.mode !== "managed" ||
      !Array.isArray(storedService.managerIds)
    ) {
      // Growth Lab always stays in internal managed mode; empty managerIds denies managers until assigned.
      const preservedManagerIds = Array.isArray(storedService?.managerIds)
        ? Array.from(
            new Set(
              storedService.managerIds
                .filter(
                  (m): m is string => typeof m === "string" && m.trim().length > 0,
                )
                .map((m) => m.trim()),
            ),
          )
        : [];
      saveSetting("gtm:service:" + id, {
        mode: "managed",
        managerIds: preservedManagerIds,
      });
    }


    if (!storedId) {
      saveSetting(GROWTH_LAB_SETTING_KEY, {
        clientId: id,
        createdAt: now,
      });
    }

    registerClientIdTx(tx, id);
    return id;
  });
}
