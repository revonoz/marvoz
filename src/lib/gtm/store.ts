import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, saveSetting, setting, transaction } from "../db";
import {
  campaignSchema,
  clientIds,
  clientIdSchema,
  type Campaign,
  type ClientId,
} from "../sales/campaign";
import { registerClientId } from "../sales/onboardingStore";
import { seedCampaign } from "../sales/pilotSeeds";
import {
  DEFAULT_SERVICE,
  serviceSchema,
  type Draft,
  type Item,
  type Service,
} from "./model";

export class Problem extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "Problem";
    this.status = status;
  }
}

const MAX_ITEM_DATA_BYTES = 5 * 1024 * 1024;

const kindSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._-]*$/i);

const titleSchema = z.string().trim().min(1).max(500);
const statusSchema = z.string().trim().max(64);
const targetIdSchema = z.string().trim().max(128);
const itemIdSchema = z.string().trim().min(1).max(128);
const dueSchema = z.union([
  z.literal(""),
  z.iso.date(),
  z.iso.datetime({ offset: true }),
]);

export const ADMIN_ONLY_KINDS: Readonly<Record<string, true>> = {
  invoice: true,
  retainer: true,
  expense: true,
  payment: true,
  billing: true,
  cost: true,
  spend: true,
  budget: true,
  payout: true,
  usage: true,
  credential: true,
  secret: true,
  token: true,
  audit: true,
};

function isFoundingId(id: string): id is ClientId {
  return (clientIds as readonly string[]).includes(id);
}

function assertClientId(clientId: string): string {
  const parsed = clientIdSchema.safeParse(clientId);
  if (!parsed.success) throw new Problem("Invalid client ID.", 400);
  return parsed.data;
}

function readCampaignEntry(
  clientId: string,
): { revision: number; value: Campaign } | undefined {
  const stored = setting<{ revision: number; value: Campaign }>(
    "campaign:" + clientId,
  );
  if (stored) return stored;
  if (isFoundingId(clientId)) {
    return { revision: 0, value: seedCampaign(clientId) };
  }
  return undefined;
}

export function readCampaign(clientId: string): Campaign | null {
  const parsed = clientIdSchema.safeParse(clientId);
  if (!parsed.success) return null;
  return readCampaignEntry(parsed.data)?.value ?? null;
}

function parseItemRow(row: Record<string, unknown>): Item {
  let data: Record<string, unknown> = {};
  if (typeof row.data === "string" && row.data) {
    try {
      const parsed = JSON.parse(row.data);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = {};
    }
  }
  return {
    id: String(row.id),
    kind: String(row.kind),
    clientId: String(row.client_id),
    targetId: String(row.target_id ?? ""),
    title: String(row.title),
    status: String(row.status ?? ""),
    due: String(row.due ?? ""),
    data,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function normalizeDraft(draft: Draft) {
  if (!draft || typeof draft !== "object" || Array.isArray(draft)) {
    throw new Problem("Invalid item draft.", 400);
  }
  const kindParsed = kindSchema.safeParse(draft.kind);
  if (!kindParsed.success) throw new Problem("Invalid item kind.", 400);

  const titleParsed = titleSchema.safeParse(draft.title);
  if (!titleParsed.success) {
    throw new Problem("Item title is required (up to 500 characters).", 400);
  }

  const targetParsed = targetIdSchema.safeParse(draft.targetId ?? "");
  if (!targetParsed.success) throw new Problem("Invalid target ID.", 400);

  const statusParsed = statusSchema.safeParse(draft.status ?? "");
  if (!statusParsed.success) throw new Problem("Invalid item status.", 400);

  const dueRaw = typeof draft.due === "string" ? draft.due.trim() : "";
  const dueParsed = dueSchema.safeParse(dueRaw);
  if (!dueParsed.success) {
    throw new Problem("Due must be an ISO date, ISO datetime, or empty.", 400);
  }

  const rawData = draft.data ?? {};
  if (
    typeof rawData !== "object" ||
    rawData === null ||
    Array.isArray(rawData)
  ) {
    throw new Problem("Item data must be a plain object.", 400);
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(rawData);
  } catch {
    throw new Problem("Item data must be JSON-serializable.", 400);
  }
  if (
    typeof serialized !== "string" ||
    Buffer.byteLength(serialized, "utf8") > MAX_ITEM_DATA_BYTES
  ) {
    throw new Problem("Item data exceeds maximum allowed size.", 400);
  }

  return {
    kind: kindParsed.data,
    title: titleParsed.data,
    targetId: targetParsed.data,
    status: statusParsed.data,
    due: dueParsed.data,
    serialized,
  };
}

export function items(clientId: string, kind?: string): Item[] {
  const cleanClientId = assertClientId(clientId);
  const sql = db();
  if (kind !== undefined) {
    const cleanKind = kindSchema.safeParse(kind);
    if (!cleanKind.success) throw new Problem("Invalid item kind.", 400);
    const rows = sql
      .prepare(
        "SELECT id, client_id, kind, target_id, title, status, due, data, created_at, updated_at FROM gtm_items WHERE client_id=? AND kind=? ORDER BY updated_at DESC, created_at DESC, id DESC",
      )
      .all(cleanClientId, cleanKind.data) as Record<string, unknown>[];
    return rows.map(parseItemRow);
  }
  const rows = sql
    .prepare(
      "SELECT id, client_id, kind, target_id, title, status, due, data, created_at, updated_at FROM gtm_items WHERE client_id=? ORDER BY updated_at DESC, created_at DESC, id DESC",
    )
    .all(cleanClientId) as Record<string, unknown>[];
  return rows.map(parseItemRow);
}

export function put(clientId: string, draft: Draft, id?: string): Item {
  const cleanClientId = assertClientId(clientId);
  const clean = normalizeDraft(draft);
  let cleanId: string | undefined;
  if (id !== undefined) {
    const parsedId = itemIdSchema.safeParse(id);
    if (!parsedId.success) throw new Problem("Invalid item ID.", 400);
    cleanId = parsedId.data;
  }

  return transaction((sql) => {
    const entry = readCampaignEntry(cleanClientId);
    if (!entry) throw new Problem("Client not found.", 404);

    if (clean.targetId) {
      if (cleanId && clean.targetId === cleanId) {
        throw new Problem("Item cannot target itself.", 400);
      }
      const inCampaign = entry.value.targets.some(
        (t) => t.id === clean.targetId,
      );
      const inItems =
        inCampaign ||
        Boolean(
          sql
            .prepare(
              "SELECT 1 FROM gtm_items WHERE client_id=? AND id=? LIMIT 1",
            )
            .get(cleanClientId, clean.targetId),
        );
      if (!inItems) {
        throw new Problem("Target does not belong to this client.", 400);
      }
    }

    const now = new Date().toISOString();

    if (cleanId !== undefined) {
      const existing = sql
        .prepare(
          "SELECT id, kind, created_at FROM gtm_items WHERE client_id=? AND id=?",
        )
        .get(cleanClientId, cleanId) as Record<string, unknown> | undefined;
      if (!existing) throw new Problem("Item not found.", 404);
      if (String(existing.kind) !== clean.kind) {
        throw new Problem("Item kind cannot be changed.", 400);
      }
      const createdAt = String(existing.created_at);
      sql
        .prepare(
          "UPDATE gtm_items SET target_id=?, title=?, status=?, due=?, data=?, updated_at=? WHERE client_id=? AND id=?",
        )
        .run(
          clean.targetId,
          clean.title,
          clean.status,
          clean.due,
          clean.serialized,
          now,
          cleanClientId,
          cleanId,
        );
      return {
        id: cleanId,
        kind: clean.kind,
        clientId: cleanClientId,
        targetId: clean.targetId,
        title: clean.title,
        status: clean.status,
        due: clean.due,
        data: JSON.parse(clean.serialized) as Record<string, unknown>,
        createdAt,
        updatedAt: now,
      };
    }

    const newId = randomUUID();
    sql
      .prepare(
        "INSERT INTO gtm_items(id, client_id, kind, target_id, title, status, due, data, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        newId,
        cleanClientId,
        clean.kind,
        clean.targetId,
        clean.title,
        clean.status,
        clean.due,
        clean.serialized,
        now,
        now,
      );
    return {
      id: newId,
      kind: clean.kind,
      clientId: cleanClientId,
      targetId: clean.targetId,
      title: clean.title,
      status: clean.status,
      due: clean.due,
      data: JSON.parse(clean.serialized) as Record<string, unknown>,
      createdAt: now,
      updatedAt: now,
    };
  });
}

export function remove(clientId: string, kind: string, id: string): void {
  const cleanClientId = assertClientId(clientId);
  const parsedKind = kindSchema.safeParse(kind);
  if (!parsedKind.success) throw new Problem("Invalid item kind.", 400);
  const parsedId = itemIdSchema.safeParse(id);
  if (!parsedId.success) throw new Problem("Invalid item ID.", 400);

  const res = db()
    .prepare("DELETE FROM gtm_items WHERE client_id=? AND kind=? AND id=?")
    .run(cleanClientId, parsedKind.data, parsedId.data);
  if (Number(res.changes) === 0) {
    throw new Problem("Item not found.", 404);
  }
}

export function service(clientId: string): Service {
  const parsedClient = clientIdSchema.safeParse(clientId);
  if (!parsedClient.success) {
    return { mode: DEFAULT_SERVICE.mode, managerIds: [] };
  }
  const raw = setting<unknown>("gtm:service:" + parsedClient.data);
  const parsed = serviceSchema.safeParse(raw);
  if (!parsed.success) {
    return { mode: DEFAULT_SERVICE.mode, managerIds: [] };
  }
  return {
    mode: parsed.data.mode,
    managerIds: Array.from(new Set(parsed.data.managerIds)),
  };
}

export function updateCampaign(
  clientId: string,
  change: (current: Campaign) => Campaign,
): Campaign {
  const cleanClientId = assertClientId(clientId);
  return transaction(() => {
    const entry = readCampaignEntry(cleanClientId);
    if (!entry) throw new Problem("Client not found.", 404);
    const next = change(structuredClone(entry.value));
    if (!next || typeof next !== "object" || next.id !== cleanClientId) {
      throw new Problem("Campaign ID cannot be changed.", 400);
    }
    const parsed = campaignSchema.safeParse(next);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Problem(
        issue?.code === "custom"
          ? issue.message
          : "Invalid campaign update fields.",
        400,
      );
    }
    saveSetting("campaign:" + cleanClientId, {
      revision: entry.revision + 1,
      value: parsed.data,
    });
    registerClientId(cleanClientId);
    return parsed.data;
  });
}

export function audit(clientId: string, actor: string, action: string): void {
  const cleanClient = String(clientId || "").trim().slice(0, 64);
  const cleanActor = String(actor || "unknown").trim().slice(0, 160);
  const cleanAction = String(action || "unknown").trim().slice(0, 200);
  db()
    .prepare(
      "INSERT INTO gtm_audit(client_id, actor, action, at) VALUES(?,?,?,?)",
    )
    .run(cleanClient, cleanActor, cleanAction, new Date().toISOString());
}

export function isAdminOnlyItem(item: Pick<Item, "kind" | "data">): boolean {
  if (
    Object.prototype.hasOwnProperty.call(
      ADMIN_ONLY_KINDS,
      item.kind.toLowerCase(),
    )
  ) {
    return true;
  }
  if (item.data.adminOnly === true) return true;
  if (item.data.visibility === "admin") return true;
  return false;
}

export function filterItemsForRole(
  list: Item[],
  role: "admin" | "manager",
): Item[] {
  if (role === "admin") return list;
  return list.filter((item) => !isAdminOnlyItem(item));
}

export function sanitizeCampaignForRole(
  campaign: Campaign,
  role: "admin" | "manager",
): Campaign {
  if (role === "admin") return campaign;
  return {
    ...campaign,
    fee: null,
    terms: "",
    cap: null,
    advance: 0,
    expenses: 0,
    targets: campaign.targets.map((target) => ({
      ...target,
      feeStatus: "Unearned" as const,
      paymentNote: "",
    })),
  };
}
