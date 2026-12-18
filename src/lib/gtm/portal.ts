import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { db, digest, transaction } from "../db";
import { getManagerCodeById, listManagerCodes } from "../managers";
import { campaignDisplayName, type Campaign } from "../sales/campaign";
import { isGrowthLab } from "./lab";
import type { Item, Mode, Service } from "./model";
import {
  Problem,
  audit,
  items,
  put,
  readCampaign,
  service,
  updateCampaign,
} from "./store";

export const PORTAL_COOKIE_NAME = "marvoz_portal_session";
export const PORTAL_PATH = "/portal";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const INVITE_REGEX = /^PRT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const SESSION_TOKEN_REGEX = /^[a-zA-Z0-9_-]{43}$/;
const MAX_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_INVITE_DAYS = 365;
const LAST_SEEN_THROTTLE_MS = 60 * 1000;
const MAX_FEEDBACK_ENTRIES = 50;

let initializedDb: DatabaseSync | null = null;

export function ensurePortalSchema(): DatabaseSync {
  const sql = db();
  if (initializedDb === sql) return sql;
  sql.exec(`
    CREATE TABLE IF NOT EXISTS gtm_portal_invites(
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      code_hash TEXT UNIQUE NOT NULL,
      code_preview TEXT NOT NULL,
      label TEXT NOT NULL,
      contact_email TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      max_uses INTEGER,
      uses_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      revoked_at TEXT,
      revoked_by TEXT
    );
    CREATE INDEX IF NOT EXISTS gtm_portal_invites_client
      ON gtm_portal_invites(client_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS gtm_portal_sessions(
      token_hash TEXT PRIMARY KEY,
      invite_id TEXT NOT NULL REFERENCES gtm_portal_invites(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gtm_portal_sessions_invite
      ON gtm_portal_sessions(invite_id);
    CREATE INDEX IF NOT EXISTS gtm_portal_sessions_client
      ON gtm_portal_sessions(client_id);

    CREATE TABLE IF NOT EXISTS gtm_delivery_audit(
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gtm_delivery_audit_client
      ON gtm_delivery_audit(client_id, created_at DESC);
  `);
  initializedDb = sql;
  return sql;
}

export interface FeedbackEntry {
  at: string;
  by: string;
  role: "client" | "staff";
  text: string;
}

export interface PortalInviteSummary {
  id: string;
  clientId: string;
  codePreview: string;
  label: string;
  contactEmail: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number | null;
  usesCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  status: "active" | "expired" | "revoked" | "exhausted";
  activeSessionsCount: number;
}

export interface DeliveryAuditRecord {
  id: string;
  clientId: string;
  actor: string;
  actorType: "admin" | "manager" | "client" | "system";
  action: string;
  summary: string;
  createdAt: string;
}

export interface PortalSessionContext {
  clientId: string;
  inviteId: string;
  label: string;
  expiresAt: string;
  service: Service;
  mode: Mode;
}

export interface PortalApprovalView {
  id: string;
  title: string;
  status: "pending" | "approved" | "rejected";
  category: string;
  due: string;
  targetCompany: string;
  note: string;
  copy: string;
  reason: string;
  decidedAt: string;
  stale: boolean;
  staleReason: string;
  feedback: FeedbackEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PortalTaskView {
  id: string;
  title: string;
  status: "open" | "done";
  due: string;
  targetCompany: string;
  note: string;
  copy: string;
  outcome: string;
  feedback: FeedbackEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PortalReportView {
  id: string;
  title: string;
  text: string;
  publishedAt: string;
  updatedAt: string;
  feedback: FeedbackEntry[];
}

export interface PortalApprovedWorkView {
  id: string;
  title: string;
  category: string;
  targetCompany: string;
  approvedAt: string;
  summary: string;
}

export interface ClientPortalProjection {
  client: {
    name: string;
    mode: Mode;
    modeLabel: string;
    team: string[];
  };
  session: {
    label: string;
    expiresAt: string;
  };
  capabilities: {
    canDecideApprovals: true;
    canSubmitFeedback: true;
    canWorkTasks: boolean;
    canShareOutcomes: boolean;
  };
  summary: {
    pendingApprovals: number;
    approvedItems: number;
    publishedReports: number;
    openClientTasks: number;
    approvedTargets: number;
  };
  approvals: PortalApprovalView[];
  reports: PortalReportView[];
  tasks: PortalTaskView[];
  approvedWork: PortalApprovedWorkView[];
}

function asString(value: unknown, maxLen = 4000): string {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

export function extractFeedback(data: Record<string, unknown>): FeedbackEntry[] {
  const raw = data.feedback;
  if (!Array.isArray(raw)) return [];
  const entries: FeedbackEntry[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const at = asString(obj.at, 64);
    const by = asString(obj.by, 120);
    const role = obj.role === "client" || obj.role === "staff" ? obj.role : null;
    const text = asString(obj.text, 1600);
    if (at && by && role && text) {
      entries.push({ at, by, role, text });
    }
  }
  return entries.slice(-MAX_FEEDBACK_ENTRIES);
}

export function appendFeedback(
  data: Record<string, unknown>,
  entry: FeedbackEntry,
): FeedbackEntry[] {
  const existing = extractFeedback(data);
  return [...existing, entry].slice(-MAX_FEEDBACK_ENTRIES);
}

export function recordDeliveryAudit(input: {
  clientId: string;
  actor: string;
  actorType: "admin" | "manager" | "client" | "system";
  action: string;
  summary: string;
}): void {
  const sql = ensurePortalSchema();
  const cleanClient = input.clientId.trim().slice(0, 64);
  const cleanActor = input.actor.trim().slice(0, 160) || "unknown";
  const cleanAction = input.action.trim().slice(0, 120) || "unknown";
  const cleanSummary = input.summary.trim().slice(0, 400);
  const now = new Date().toISOString();

  sql
    .prepare(
      "INSERT INTO gtm_delivery_audit(id, client_id, actor, actor_type, action, summary, created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      crypto.randomUUID(),
      cleanClient,
      cleanActor,
      input.actorType,
      cleanAction,
      cleanSummary,
      now,
    );

  audit(cleanClient, cleanActor, `delivery:${cleanAction}`);
}

export function listDeliveryAudit(
  clientId: string,
  limit = 60,
): DeliveryAuditRecord[] {
  const sql = ensurePortalSchema();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = sql
    .prepare(
      "SELECT id, client_id, actor, actor_type, action, summary, created_at FROM gtm_delivery_audit WHERE client_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?",
    )
    .all(clientId, safeLimit) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: String(row.id),
    clientId: String(row.client_id),
    actor: String(row.actor),
    actorType:
      row.actor_type === "admin" ||
      row.actor_type === "manager" ||
      row.actor_type === "client" ||
      row.actor_type === "system"
        ? row.actor_type
        : "system",
    action: String(row.action),
    summary: String(row.summary),
    createdAt: String(row.created_at),
  }));
}

function generateInviteCode(): string {
  const block = () =>
    Array.from(
      crypto.randomBytes(4),
      (byte) => INVITE_ALPHABET[byte % INVITE_ALPHABET.length],
    ).join("");
  return `PRT-${block()}-${block()}-${block()}-${block()}`;
}

export function maskInviteCode(code: string): string {
  const parts = code.split("-");
  if (parts.length !== 5) return "PRT-••••-••••-••••-••••";
  return `${parts[0]}-${parts[1]}-••••-••••-${parts[4]}`;
}

export function normalizeInviteCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^PRT[A-Z2-9]{16}$/.test(cleaned)) {
    const formatted = `PRT-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}-${cleaned.slice(11, 15)}-${cleaned.slice(15, 19)}`;
    return INVITE_REGEX.test(formatted) ? formatted : "";
  }
  return "";
}

function computeInviteStatus(row: {
  revokedAt: string | null;
  expiresAt: string;
  maxUses: number | null;
  usesCount: number;
}): PortalInviteSummary["status"] {
  if (row.revokedAt) return "revoked";
  const expMs = Date.parse(row.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return "expired";
  if (row.maxUses !== null && row.usesCount >= row.maxUses) return "exhausted";
  return "active";
}

function mapInviteRow(
  row: Record<string, unknown>,
  activeSessionsCount: number,
): PortalInviteSummary {
  const revokedAt = row.revoked_at ? String(row.revoked_at) : null;
  const expiresAt = String(row.expires_at);
  const maxUses =
    row.max_uses === null || row.max_uses === undefined
      ? null
      : Number(row.max_uses);
  const usesCount = Number(row.uses_count || 0);
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    codePreview: String(row.code_preview),
    label: String(row.label),
    contactEmail: String(row.contact_email || ""),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    expiresAt,
    maxUses,
    usesCount,
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    revokedAt,
    revokedBy: row.revoked_by ? String(row.revoked_by) : null,
    status: computeInviteStatus({ revokedAt, expiresAt, maxUses, usesCount }),
    activeSessionsCount,
  };
}

export function createPortalInvite(input: {
  clientId: string;
  label: string;
  contactEmail?: string;
  expiresInDays?: number;
  expiresAt?: string;
  maxUses?: number | null;
  createdBy: string;
  actorType: "admin" | "manager";
}): { invite: PortalInviteSummary; code: string } {
  if (isGrowthLab(input.clientId)) {
    throw new Problem(
      "Client portal invitations are disabled for Marvoz Growth Lab (private internal agency workspace).",
      403,
    );
  }
  ensurePortalSchema();
  const campaign = readCampaign(input.clientId);
  if (!campaign) throw new Problem("Client not found.", 404);

  const nowMs = Date.now();
  let expiresAtIso: string;
  if (input.expiresAt) {
    const parsedMs = Date.parse(input.expiresAt);
    if (!Number.isFinite(parsedMs) || parsedMs <= nowMs) {
      throw new Problem("Invitation expiry must be in the future.", 400);
    }
    if (parsedMs > nowMs + MAX_INVITE_DAYS * 86400_000) {
      throw new Problem(
        `Invitation expiry cannot exceed ${MAX_INVITE_DAYS} days.`,
        400,
      );
    }
    expiresAtIso = new Date(parsedMs).toISOString();
  } else {
    const days = input.expiresInDays ?? 14;
    if (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS) {
      throw new Problem(
        `Expiry days must be between 1 and ${MAX_INVITE_DAYS}.`,
        400,
      );
    }
    expiresAtIso = new Date(nowMs + days * 86400_000).toISOString();
  }

  const maxUses =
    input.maxUses === undefined || input.maxUses === null
      ? null
      : Math.floor(input.maxUses);
  if (maxUses !== null && (maxUses < 1 || maxUses > 100)) {
    throw new Problem("Max uses must be between 1 and 100.", 400);
  }

  const cleanLabel = input.label.trim().slice(0, 80);
  if (!cleanLabel) throw new Problem("Invite label is required.", 400);
  const cleanEmail = (input.contactEmail || "").trim().slice(0, 200);

  const result = transaction((sql) => {
    let code = generateInviteCode();
    for (let attempt = 0; attempt < 16; attempt++) {
      const exists = sql
        .prepare("SELECT 1 FROM gtm_portal_invites WHERE code_hash=?")
        .get(digest(code));
      if (!exists) break;
      code = generateInviteCode();
    }

    const id = crypto.randomUUID();
    const createdAt = new Date(nowMs).toISOString();
    const preview = maskInviteCode(code);

    sql
      .prepare(
        `INSERT INTO gtm_portal_invites(
          id, client_id, code_hash, code_preview, label, contact_email,
          created_by, created_at, expires_at, max_uses, uses_count,
          last_used_at, revoked_at, revoked_by
        ) VALUES(?,?,?,?,?,?,?,?,?,?,0,NULL,NULL,NULL)`,
      )
      .run(
        id,
        input.clientId,
        digest(code),
        preview,
        cleanLabel,
        cleanEmail,
        input.createdBy,
        createdAt,
        expiresAtIso,
        maxUses,
      );

    const invite: PortalInviteSummary = {
      id,
      clientId: input.clientId,
      codePreview: preview,
      label: cleanLabel,
      contactEmail: cleanEmail,
      createdBy: input.createdBy,
      createdAt,
      expiresAt: expiresAtIso,
      maxUses,
      usesCount: 0,
      lastUsedAt: null,
      revokedAt: null,
      revokedBy: null,
      status: "active",
      activeSessionsCount: 0,
    };

    return { invite, code };
  });

  recordDeliveryAudit({
    clientId: input.clientId,
    actor: input.createdBy,
    actorType: input.actorType,
    action: "invite.create",
    summary: `Issued portal invite "${result.invite.label}" (${result.invite.codePreview}), expires ${result.invite.expiresAt.slice(0, 10)}.`,
  });

  return result;
}

export function listPortalInvites(clientId: string): PortalInviteSummary[] {
  if (isGrowthLab(clientId)) return [];
  const sql = ensurePortalSchema();
  const nowMs = Date.now();
  const rows = sql
    .prepare(
      `SELECT i.*,
        (SELECT COUNT(*) FROM gtm_portal_sessions s WHERE s.invite_id = i.id AND s.expires_at > ?) AS active_sessions
       FROM gtm_portal_invites i
       WHERE i.client_id = ?
       ORDER BY i.created_at DESC, i.rowid DESC`,
    )
    .all(nowMs, clientId) as Record<string, unknown>[];

  return rows.map((row) =>
    mapInviteRow(row, Number(row.active_sessions || 0)),
  );
}

export function revokePortalInvite(input: {
  clientId: string;
  inviteId: string;
  actor: string;
  actorType: "admin" | "manager";
}): PortalInviteSummary {
  ensurePortalSchema();
  const revoked = transaction((sql) => {
    const row = sql
      .prepare(
        "SELECT * FROM gtm_portal_invites WHERE id=? AND client_id=?",
      )
      .get(input.inviteId, input.clientId) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new Problem("Portal invitation not found.", 404);

    const now = new Date().toISOString();
    sql
      .prepare(
        "UPDATE gtm_portal_invites SET revoked_at=?, revoked_by=? WHERE id=? AND client_id=?",
      )
      .run(now, input.actor, input.inviteId, input.clientId);
    sql
      .prepare("DELETE FROM gtm_portal_sessions WHERE invite_id=?")
      .run(input.inviteId);

    const updated = sql
      .prepare("SELECT * FROM gtm_portal_invites WHERE id=?")
      .get(input.inviteId) as Record<string, unknown>;
    return mapInviteRow(updated, 0);
  });

  recordDeliveryAudit({
    clientId: input.clientId,
    actor: input.actor,
    actorType: input.actorType,
    action: "invite.revoke",
    summary: `Revoked portal invite "${revoked.label}" (${revoked.codePreview}) and terminated active sessions.`,
  });

  return revoked;
}

export function redeemPortalInvite(rawCode: string):
  | {
      ok: true;
      token: string;
      expiresAtMs: number;
      session: PortalSessionContext;
    }
  | { ok: false; error: string } {
  ensurePortalSchema();
  const genericError =
    "Invalid, expired, revoked, or exhausted portal invite code.";
  const normalized = normalizeInviteCode(rawCode);
  if (!normalized) return { ok: false, error: genericError };

  const codeHash = digest(normalized);

  const outcome = transaction((sql) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    sql.prepare("DELETE FROM gtm_portal_sessions WHERE expires_at<=?").run(nowMs);

    const row = sql
      .prepare("SELECT * FROM gtm_portal_invites WHERE code_hash=?")
      .get(codeHash) as Record<string, unknown> | undefined;
    if (!row) return null;

    const clientId = String(row.client_id);
    if (isGrowthLab(clientId)) return null;
    const inviteId = String(row.id);
    const label = String(row.label);
    const revokedAt = row.revoked_at ? String(row.revoked_at) : null;
    const expiresAtMs = Date.parse(String(row.expires_at));
    const maxUses =
      row.max_uses === null || row.max_uses === undefined
        ? null
        : Number(row.max_uses);
    const usesCount = Number(row.uses_count || 0);

    if (
      revokedAt ||
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs <= nowMs ||
      (maxUses !== null && usesCount >= maxUses)
    ) {
      return null;
    }

    const campaign = readCampaign(clientId);
    if (!campaign) return null;

    sql
      .prepare(
        "UPDATE gtm_portal_invites SET uses_count = uses_count + 1, last_used_at = ? WHERE id=?",
      )
      .run(nowIso, inviteId);

    const token = crypto.randomBytes(32).toString("base64url");
    const sessionExpiresMs = Math.min(nowMs + MAX_SESSION_TTL_MS, expiresAtMs);

    sql
      .prepare(
        `INSERT INTO gtm_portal_sessions(
          token_hash, invite_id, client_id, label, created_at, expires_at, last_seen_at
        ) VALUES(?,?,?,?,?,?,?)`,
      )
      .run(
        digest(token),
        inviteId,
        clientId,
        label,
        nowIso,
        sessionExpiresMs,
        nowIso,
      );

    return {
      token,
      clientId,
      inviteId,
      label,
      expiresAtMs: sessionExpiresMs,
    };
  });

  if (!outcome) return { ok: false, error: genericError };

  const liveService = service(outcome.clientId);

  recordDeliveryAudit({
    clientId: outcome.clientId,
    actor: `client:${outcome.label}`,
    actorType: "client",
    action: "portal.signin",
    summary: `Client session opened via invite "${outcome.label}" (${liveService.mode} mode).`,
  });

  return {
    ok: true,
    token: outcome.token,
    expiresAtMs: outcome.expiresAtMs,
    session: {
      clientId: outcome.clientId,
      inviteId: outcome.inviteId,
      label: outcome.label,
      expiresAt: new Date(outcome.expiresAtMs).toISOString(),
      service: liveService,
      mode: liveService.mode,
    },
  };
}

async function readPortalCookie(request?: Request): Promise<string | undefined> {
  if (request) {
    const rawCookie = request.headers.get("cookie") || "";
    for (const rawPart of rawCookie.split(";")) {
      const part = rawPart.trim();
      if (part.startsWith(PORTAL_COOKIE_NAME + "=")) {
        return part.slice(PORTAL_COOKIE_NAME.length + 1).trim();
      }
    }
    return undefined;
  }
  return (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
}

export async function resolvePortalSession(
  request?: Request,
): Promise<PortalSessionContext | null> {
  const token = await readPortalCookie(request);
  if (!token || !SESSION_TOKEN_REGEX.test(token)) return null;

  const sql = ensurePortalSchema();
  const tokenHash = digest(token);
  const nowMs = Date.now();

  const row = sql
    .prepare(
      `SELECT
         s.client_id AS session_client_id,
         s.invite_id,
         s.label,
         s.expires_at AS session_expires_at,
         s.last_seen_at,
         i.client_id AS invite_client_id,
         i.expires_at AS invite_expires_at,
         i.revoked_at AS invite_revoked_at
       FROM gtm_portal_sessions s
       JOIN gtm_portal_invites i ON i.id = s.invite_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;

  const sessionClientId = String(row.session_client_id);
  const inviteClientId = String(row.invite_client_id);
  const sessionExpiresMs = Number(row.session_expires_at || 0);
  const inviteExpiresMs = Date.parse(String(row.invite_expires_at || ""));
  const revokedAt = row.invite_revoked_at ? String(row.invite_revoked_at) : null;

  if (
    sessionClientId !== inviteClientId ||
    isGrowthLab(sessionClientId) ||
    isGrowthLab(inviteClientId) ||
    revokedAt !== null ||
    !Number.isFinite(inviteExpiresMs) ||
    inviteExpiresMs <= nowMs ||
    sessionExpiresMs <= nowMs ||
    !readCampaign(sessionClientId)
  ) {
    sql
      .prepare("DELETE FROM gtm_portal_sessions WHERE token_hash=?")
      .run(tokenHash);
    return null;
  }

  const lastSeenMs = Date.parse(String(row.last_seen_at || ""));
  if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > LAST_SEEN_THROTTLE_MS) {
    sql
      .prepare("UPDATE gtm_portal_sessions SET last_seen_at=? WHERE token_hash=?")
      .run(new Date(nowMs).toISOString(), tokenHash);
  }

  const liveService = service(sessionClientId);
  return {
    clientId: sessionClientId,
    inviteId: String(row.invite_id),
    label: String(row.label),
    expiresAt: new Date(Math.min(sessionExpiresMs, inviteExpiresMs)).toISOString(),
    service: liveService,
    mode: liveService.mode,
  };
}

export async function endPortalSession(request: Request): Promise<void> {
  const token = await readPortalCookie(request);
  if (!token || !SESSION_TOKEN_REGEX.test(token)) return;
  const sql = ensurePortalSchema();
  const tokenHash = digest(token);
  const existing = sql
    .prepare(
      "SELECT client_id, label FROM gtm_portal_sessions WHERE token_hash=?",
    )
    .get(tokenHash) as Record<string, unknown> | undefined;
  sql
    .prepare("DELETE FROM gtm_portal_sessions WHERE token_hash=?")
    .run(tokenHash);
  if (existing) {
    recordDeliveryAudit({
      clientId: String(existing.client_id),
      actor: `client:${String(existing.label)}`,
      actorType: "client",
      action: "portal.signout",
      summary: `Client session signed out ("${String(existing.label)}").`,
    });
  }
}

export function resolveAssignedTeamLabels(clientId: string): string[] {
  const svc = service(clientId);
  if (svc.managerIds.length === 0) {
    return isGrowthLab(clientId) ? ["Marvoz Admins"] : ["Marvoz Delivery Team"];
  }
  const labels: string[] = [];
  for (const managerId of svc.managerIds) {
    const mgr = getManagerCodeById(managerId);
    if (mgr && !mgr.revoked) {
      labels.push(mgr.label);
    }
  }
  return labels.length > 0 ? labels : ["Marvoz Delivery Team"];
}

export function resolveAssignedManagerSummaries(clientId: string): Array<{
  id: string;
  label: string;
  revoked: boolean;
}> {
  const svc = service(clientId);
  const result: Array<{ id: string; label: string; revoked: boolean }> = [];
  for (const managerId of svc.managerIds) {
    const mgr = getManagerCodeById(managerId);
    if (mgr) {
      result.push({ id: mgr.id, label: mgr.label, revoked: mgr.revoked });
    }
  }
  return result;
}

export function listSafeManagersForAdmin(): Array<{
  id: string;
  label: string;
  codePreview: string;
  revoked: boolean;
  expiresAt: string | null;
}> {
  return listManagerCodes().map((m) => ({
    id: m.id,
    label: m.label,
    codePreview: m.codePreview,
    revoked: m.revoked,
    expiresAt: m.expiresAt,
  }));
}

function targetNameMap(campaign: Campaign): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of campaign.targets) {
    map.set(t.id, t.company);
  }
  return map;
}

/**
 * Explicit client-facing allowlist for shared `approval` items.
 * Fail-closed: rejects internal, command, workflow, admin-only, and staff-only approvals,
 * and requires an explicit client-facing marker (`clientVisible === true` or `audience === "client"`).
 */
export function isClientFacingApproval(item: Item): boolean {
  if (item.kind !== "approval") return false;
  const data = item.data;
  if (
    data.internal === true ||
    data.adminOnly === true ||
    data.visibility === "admin" ||
    data.audience === "staff"
  ) {
    return false;
  }
  const source = typeof data.source === "string" ? data.source : "";
  if (
    source === "command" ||
    source === "command_plan" ||
    source === "workflow"
  ) {
    return false;
  }
  if (
    typeof data.workflowId === "string" &&
    data.workflowId.trim().length > 0
  ) {
    return false;
  }
  if (data.operation !== undefined) {
    return false;
  }
  return data.clientVisible === true || data.audience === "client";
}

function hashSnapshot(value: Record<string, unknown>): string {
  return digest(JSON.stringify(value));
}

function targetSnapshotPayload(
  campaign: Campaign,
  targetId: string,
): Record<string, unknown> | null {
  if (!targetId) return null;
  const target = campaign.targets.find((t) => t.id === targetId);
  if (!target) return null;
  return {
    id: target.id,
    company: target.company.trim(),
    angle: target.angle.trim(),
    project: target.project.trim(),
    message: target.message.trim(),
  };
}

export interface ApprovalSnapshotMeta {
  snapshotHash: string;
  snapshotTargetHash: string;
  snapshotCapturedAt: string;
  version?: number;
  totalAmount?: number;
  currency?: string;
}

export function computeApprovalSnapshot(input: {
  campaign: Campaign;
  allItems: Item[];
  category: string;
  targetId: string;
  assetKind: string;
  assetId: string;
  copy: string;
}): ApprovalSnapshotMeta {
  const { campaign, allItems, category, targetId, assetKind, assetId, copy } =
    input;
  const now = new Date().toISOString();
  const targetPayload = targetSnapshotPayload(campaign, targetId);
  const snapshotTargetHash = targetPayload ? hashSnapshot(targetPayload) : "";

  let snapshotHash = "";
  let version: number | undefined;
  let totalAmount: number | undefined;
  let currency: string | undefined;

  if (assetKind === "proposal" && assetId) {
    const proposal = allItems.find(
      (i) => i.kind === "proposal" && i.id === assetId,
    );
    if (proposal) {
      if (typeof proposal.data.version === "number") {
        version = proposal.data.version;
      }
      if (typeof proposal.data.totalAmount === "number") {
        totalAmount = proposal.data.totalAmount;
      }
      if (typeof proposal.data.currency === "string" && proposal.data.currency) {
        currency = proposal.data.currency;
      }
      snapshotHash = hashSnapshot({
        kind: "proposal",
        id: proposal.id,
        title: proposal.title.trim(),
        markdown: asString(proposal.data.markdown, 20000),
        text: asString(proposal.data.text, 20000),
        version: version ?? null,
        totalAmount: totalAmount ?? null,
        currency: currency ?? "",
      });
    }
  } else if (assetKind === "message" && assetId) {
    const message = allItems.find(
      (i) => i.kind === "message" && i.id === assetId,
    );
    if (message) {
      snapshotHash = hashSnapshot({
        kind: "message",
        id: message.id,
        title: message.title.trim(),
        body: asString(message.data.body, 20000),
        text: asString(message.data.text, 20000),
        channel: asString(message.data.channel, 64),
        email: asString(message.data.email, 320),
        targetId: message.targetId,
      });
    }
  } else if (assetKind === "campaign_template" || category === "campaign_copy") {
    snapshotHash = hashSnapshot({
      kind: "campaign_template",
      template: campaign.template.trim(),
      copy: copy.trim(),
    });
  } else if (assetKind === "target_copy") {
    const target = campaign.targets.find((t) => t.id === targetId);
    snapshotHash = hashSnapshot({
      kind: "target_copy",
      id: target?.id ?? "",
      company: target?.company.trim() ?? "",
      angle: target?.angle.trim() ?? "",
      message: target?.message.trim() ?? "",
      copy: copy.trim(),
    });
  } else if (category === "audience") {
    snapshotHash = hashSnapshot({
      kind: "audience",
      offer: campaign.offer.trim(),
      market: campaign.market.trim(),
      roles: campaign.roles.trim(),
      exclusions: campaign.exclusions.trim(),
    });
  } else if (category === "terms") {
    snapshotHash = hashSnapshot({
      kind: "terms",
      scope: campaign.scope.trim(),
      terms: campaign.terms.trim(),
    });
  } else if (category === "target" && targetPayload) {
    snapshotHash = hashSnapshot({ kind: "target", ...targetPayload });
  } else if (copy.trim()) {
    snapshotHash = hashSnapshot({ kind: "copy", copy: copy.trim() });
  }

  return {
    snapshotHash,
    snapshotTargetHash,
    snapshotCapturedAt: now,
    ...(version !== undefined ? { version } : {}),
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    ...(currency !== undefined ? { currency } : {}),
  };
}

export function evaluateApprovalFreshness(
  campaign: Campaign,
  allItems: Item[],
  approval: Item,
): { stale: false } | { stale: true; reason: string } {
  const category = asString(approval.data.category, 40) || "general";
  const assetKind = asString(approval.data.assetKind, 40);
  const assetId = asString(approval.data.assetId, 128);
  const copy = asString(approval.data.copy, 4000);
  const expectedHash = asString(approval.data.snapshotHash, 128);
  const expectedTargetHash = asString(approval.data.snapshotTargetHash, 128);

  if (assetKind === "proposal" && assetId) {
    const proposal = allItems.find(
      (i) => i.kind === "proposal" && i.id === assetId,
    );
    if (!proposal) {
      return { stale: true, reason: "The linked proposal no longer exists." };
    }
    if (proposal.data.approvalStatus === "requires_reapproval") {
      return {
        stale: true,
        reason:
          "The linked proposal was edited after this approval was requested and requires re-approval.",
      };
    }
    if (
      typeof proposal.data.approvalId === "string" &&
      proposal.data.approvalId.trim() !== "" &&
      proposal.data.approvalId !== approval.id
    ) {
      return {
        stale: true,
        reason:
          "A newer approval request has superseded this request for the proposal.",
      };
    }
    if (
      typeof approval.data.version === "number" &&
      typeof proposal.data.version === "number" &&
      proposal.data.version !== approval.data.version
    ) {
      return {
        stale: true,
        reason: `Proposal version changed from v${approval.data.version} to v${proposal.data.version} since this approval was requested.`,
      };
    }
    if (
      typeof approval.data.totalAmount === "number" &&
      typeof proposal.data.totalAmount === "number" &&
      proposal.data.totalAmount !== approval.data.totalAmount
    ) {
      return {
        stale: true,
        reason:
          "Proposal pricing or totals changed since this approval was requested.",
      };
    }
    if (
      typeof approval.data.currency === "string" &&
      approval.data.currency &&
      typeof proposal.data.currency === "string" &&
      proposal.data.currency !== approval.data.currency
    ) {
      return {
        stale: true,
        reason: "Proposal currency changed since this approval was requested.",
      };
    }
    if (expectedHash) {
      const currentHash = hashSnapshot({
        kind: "proposal",
        id: proposal.id,
        title: proposal.title.trim(),
        markdown: asString(proposal.data.markdown, 20000),
        text: asString(proposal.data.text, 20000),
        version:
          typeof proposal.data.version === "number"
            ? proposal.data.version
            : null,
        totalAmount:
          typeof proposal.data.totalAmount === "number"
            ? proposal.data.totalAmount
            : null,
        currency: asString(proposal.data.currency, 16),
      });
      if (currentHash !== expectedHash) {
        return {
          stale: true,
          reason:
            "Proposal content changed after this approval was requested.",
        };
      }
    } else if (copy) {
      const currentCopy = (
        asString(proposal.data.markdown, 20000) ||
        asString(proposal.data.text, 20000)
      ).slice(0, 4000);
      if (currentCopy !== copy) {
        return {
          stale: true,
          reason:
            "Proposal content no longer matches the snapshot requested for approval.",
        };
      }
    }
  } else if (assetKind === "message" && assetId) {
    const message = allItems.find(
      (i) => i.kind === "message" && i.id === assetId,
    );
    if (!message) {
      return {
        stale: true,
        reason: "The linked message draft no longer exists.",
      };
    }
    if (message.status !== "draft") {
      return {
        stale: true,
        reason: "The linked message is no longer in draft status.",
      };
    }
    if (expectedHash) {
      const currentHash = hashSnapshot({
        kind: "message",
        id: message.id,
        title: message.title.trim(),
        body: asString(message.data.body, 20000),
        text: asString(message.data.text, 20000),
        channel: asString(message.data.channel, 64),
        email: asString(message.data.email, 320),
        targetId: message.targetId,
      });
      if (currentHash !== expectedHash) {
        return {
          stale: true,
          reason:
            "Message draft content changed after this approval was requested.",
        };
      }
    } else if (copy) {
      const currentBody = (
        asString(message.data.body, 4000) || asString(message.data.text, 4000)
      ).trim();
      if (currentBody !== copy) {
        return {
          stale: true,
          reason:
            "Message draft copy no longer matches the requested approval snapshot.",
        };
      }
    }
  } else if (assetKind === "campaign_template" || category === "campaign_copy") {
    if (expectedHash) {
      const currentHash = hashSnapshot({
        kind: "campaign_template",
        template: campaign.template.trim(),
        copy,
      });
      if (currentHash !== expectedHash) {
        return {
          stale: true,
          reason:
            "Campaign template copy was edited after this approval was requested.",
        };
      }
    } else if (copy && campaign.template.trim()) {
      if (campaign.template.trim().slice(0, 4000) !== copy) {
        return {
          stale: true,
          reason:
            "Campaign template copy no longer matches the requested approval snapshot.",
        };
      }
    }
  } else if (assetKind === "target_copy") {
    const target = campaign.targets.find((t) => t.id === approval.targetId);
    if (!target) {
      return { stale: true, reason: "The linked target no longer exists." };
    }
    if (target.review === "Excluded") {
      return {
        stale: true,
        reason: "The linked target was excluded after this approval was requested.",
      };
    }
    if (expectedHash) {
      const currentHash = hashSnapshot({
        kind: "target_copy",
        id: target.id,
        company: target.company.trim(),
        angle: target.angle.trim(),
        message: target.message.trim(),
        copy,
      });
      if (currentHash !== expectedHash) {
        return {
          stale: true,
          reason:
            "Target copy or account details changed after this approval was requested.",
        };
      }
    } else if (copy && target.message.trim()) {
      if (target.message.trim().slice(0, 4000) !== copy) {
        return {
          stale: true,
          reason:
            "Target copy no longer matches the requested approval snapshot.",
        };
      }
    }
  } else if (category === "audience" && expectedHash) {
    const currentHash = hashSnapshot({
      kind: "audience",
      offer: campaign.offer.trim(),
      market: campaign.market.trim(),
      roles: campaign.roles.trim(),
      exclusions: campaign.exclusions.trim(),
    });
    if (currentHash !== expectedHash) {
      return {
        stale: true,
        reason:
          "Campaign audience criteria changed after this approval was requested.",
      };
    }
  } else if (category === "terms" && expectedHash) {
    const currentHash = hashSnapshot({
      kind: "terms",
      scope: campaign.scope.trim(),
      terms: campaign.terms.trim(),
    });
    if (currentHash !== expectedHash) {
      return {
        stale: true,
        reason:
          "Campaign scope or terms changed after this approval was requested.",
      };
    }
  } else if (category === "target") {
    const target = campaign.targets.find((t) => t.id === approval.targetId);
    if (!target) {
      return { stale: true, reason: "The linked target no longer exists." };
    }
    if (target.review === "Excluded") {
      return {
        stale: true,
        reason: "The linked target was excluded after this approval was requested.",
      };
    }
    if (expectedHash) {
      const payload = targetSnapshotPayload(campaign, approval.targetId);
      const currentHash = payload ? hashSnapshot({ kind: "target", ...payload }) : "";
      if (currentHash !== expectedHash) {
        return {
          stale: true,
          reason:
            "Target account details or copy changed after this approval was requested.",
        };
      }
    }
  } else if (expectedHash && copy) {
    const currentHash = hashSnapshot({ kind: "copy", copy });
    if (currentHash !== expectedHash) {
      return {
        stale: true,
        reason: "Approval copy changed after this request was created.",
      };
    }
  }

  // Independent check for any approval tied to a campaign target snapshot
  if (expectedTargetHash) {
    const target = campaign.targets.find((t) => t.id === approval.targetId);
    if (!target) {
      return { stale: true, reason: "The linked target no longer exists." };
    }
    if (target.review === "Excluded") {
      return {
        stale: true,
        reason: "The linked target was excluded after this approval was requested.",
      };
    }
    const payload = targetSnapshotPayload(campaign, approval.targetId);
    const currentTargetHash = payload ? hashSnapshot(payload) : "";
    if (currentTargetHash !== expectedTargetHash) {
      return {
        stale: true,
        reason:
          "Linked target details or copy changed after this approval was requested.",
      };
    }
  }

  return { stale: false };
}

export function buildClientPortalProjection(
  session: PortalSessionContext,
): ClientPortalProjection {
  if (isGrowthLab(session.clientId)) {
    throw new Problem(
      "Client portal is unavailable for Marvoz Growth Lab (private internal agency workspace).",
      403,
    );
  }
  const campaign = readCampaign(session.clientId);
  if (!campaign) throw new Problem("Client engagement not found.", 404);

  const liveService = service(session.clientId);
  const mode = liveService.mode;
  const allItems = items(session.clientId);
  const targetNames = targetNameMap(campaign);

  const approvals: PortalApprovalView[] = [];
  const reports: PortalReportView[] = [];
  const tasks: PortalTaskView[] = [];
  const approvedWork: PortalApprovedWorkView[] = [];

  for (const item of allItems) {
    if (isClientFacingApproval(item)) {
      const status =
        item.status === "approved" || item.status === "rejected"
          ? item.status
          : "pending";
      const targetCompany = item.targetId
        ? targetNames.get(item.targetId) || ""
        : "";
      const freshness =
        status === "pending"
          ? evaluateApprovalFreshness(campaign, allItems, item)
          : ({ stale: false } as const);
      const view: PortalApprovalView = {
        id: item.id,
        title: item.title,
        status,
        category: asString(item.data.category, 40) || "general",
        due: item.due,
        targetCompany,
        note: asString(item.data.note, 2400),
        copy: asString(item.data.copy, 4000),
        reason: asString(item.data.reason, 1600),
        decidedAt: asString(item.data.decidedAt, 64),
        stale: freshness.stale,
        staleReason: freshness.stale ? freshness.reason : "",
        feedback: extractFeedback(item.data),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      };
      approvals.push(view);

      if (status === "approved") {
        approvedWork.push({
          id: item.id,
          title: item.title,
          category: view.category,
          targetCompany,
          approvedAt: view.decidedAt || item.updatedAt,
          summary: view.reason || view.note,
        });
      }
      continue;
    }

    if (item.kind === "report" && item.status === "published") {
      const text = asString(item.data.text, 20000);
      if (text) {
        reports.push({
          id: item.id,
          title: item.title,
          text,
          publishedAt: asString(item.data.publishedAt, 64) || item.updatedAt,
          updatedAt: item.updatedAt,
          feedback: extractFeedback(item.data),
        });
      }
      continue;
    }

    if (
      mode === "assisted" &&
      item.kind === "task" &&
      item.data.owner === "client"
    ) {
      const status = item.status === "done" ? "done" : "open";
      const targetCompany = item.targetId
        ? targetNames.get(item.targetId) || ""
        : "";
      tasks.push({
        id: item.id,
        title: item.title,
        status,
        due: item.due,
        targetCompany,
        note: asString(item.data.note, 2400),
        copy: asString(item.data.copy, 4000),
        outcome: asString(item.data.outcome, 2400),
        feedback: extractFeedback(item.data),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      });
    }
  }

  const approvedTargets = campaign.targets.filter(
    (t) => t.review === "Approved" || t.review === "Contacted",
  ).length;

  return {
    client: {
      name: campaignDisplayName(campaign),
      mode,
      modeLabel: mode === "assisted" ? "Assisted GTM" : "Managed GTM",
      team: resolveAssignedTeamLabels(session.clientId),
    },
    session: {
      label: session.label,
      expiresAt: session.expiresAt,
    },
    capabilities: {
      canDecideApprovals: true,
      canSubmitFeedback: true,
      canWorkTasks: mode === "assisted",
      canShareOutcomes: mode === "assisted",
    },
    summary: {
      pendingApprovals: approvals.filter((a) => a.status === "pending").length,
      approvedItems: approvedWork.length,
      publishedReports: reports.length,
      openClientTasks:
        mode === "assisted"
          ? tasks.filter((t) => t.status === "open").length
          : 0,
      approvedTargets,
    },
    approvals,
    reports,
    tasks,
    approvedWork,
  };
}

function ensureStaffFollowUpTask(input: {
  clientId: string;
  targetId: string;
  title: string;
  note: string;
  sourceKey: string;
  sourceId: string;
  actor: string;
}): Item {
  const existingTasks = items(input.clientId, "task");
  const openMatch = existingTasks.find(
    (t) =>
      t.status === "open" &&
      t.data.owner === "staff" &&
      t.data[input.sourceKey] === input.sourceId,
  );
  const now = new Date().toISOString();

  if (openMatch) {
    const prevNote = asString(openMatch.data.note, 2000);
    const mergedNote = prevNote
      ? `${prevNote}\n\nUpdate (${now.slice(0, 10)}): ${input.note}`.slice(
          0,
          2400,
        )
      : input.note.slice(0, 2400);
    return put(
      input.clientId,
      {
        kind: "task",
        title: openMatch.title,
        status: "open",
        targetId: openMatch.targetId || input.targetId,
        due: openMatch.due,
        data: {
          ...openMatch.data,
          owner: "staff",
          note: mergedNote,
          needsStaffReview: true,
          lastTriggeredBy: input.actor,
          lastTriggeredAt: now,
        },
      },
      openMatch.id,
    );
  }

  return put(input.clientId, {
    kind: "task",
    title: input.title.slice(0, 240),
    status: "open",
    targetId: input.targetId,
    due: "",
    data: {
      owner: "staff",
      note: input.note.slice(0, 2400),
      outcome: "",
      needsStaffReview: true,
      [input.sourceKey]: input.sourceId,
      createdBy: input.actor,
      feedback: [],
    },
  });
}

export function applyApprovalWorkflowEffects(input: {
  clientId: string;
  approval: Item;
  decision: "approved" | "rejected";
  reason: string;
  actor: string;
}): void {
  const { clientId, approval, decision, reason, actor } = input;
  const now = new Date().toISOString();
  const category = asString(approval.data.category, 40) || "general";
  const assetKind = asString(approval.data.assetKind, 40);
  const assetId = asString(approval.data.assetId, 128);
  const copy = asString(approval.data.copy, 2400);

  // Defense-in-depth: never apply an approval decision to changed/stale underlying content
  if (decision === "approved") {
    const campaign = readCampaign(clientId);
    if (campaign) {
      const freshness = evaluateApprovalFreshness(
        campaign,
        items(clientId),
        approval,
      );
      if (freshness.stale) {
        throw new Problem(
          `Cannot approve outdated request: ${freshness.reason}`,
          409,
        );
      }
    }
  }

  // 1. Update linked proposal or message draft (NEVER auto-send messages!)
  if (assetKind === "proposal" && assetId) {
    const proposal = items(clientId, "proposal").find((p) => p.id === assetId);
    if (proposal) {
      put(
        clientId,
        {
          kind: "proposal",
          title: proposal.title,
          status: decision === "approved" ? "approved" : "draft",
          targetId: proposal.targetId,
          due: proposal.due,
          data: {
            ...proposal.data,
            approvalId: approval.id,
            approvalStatus: decision,
            approvedAt: decision === "approved" ? now : "",
            approvedBy: decision === "approved" ? actor : "",
            approvalReason: reason,
            clientFeedback: reason,
          },
        },
        proposal.id,
      );
    }
  } else if (assetKind === "message" && assetId) {
    const message = items(clientId, "message").find((m) => m.id === assetId);
    if (message) {
      put(
        clientId,
        {
          kind: "message",
          title: message.title,
          status: message.status, // preserve draft/sent/received; NEVER auto-send
          targetId: message.targetId,
          due: message.due,
          data: {
            ...message.data,
            approvalId: approval.id,
            approvalStatus: decision,
            clientApproved: decision === "approved",
            approvedAt: decision === "approved" ? now : "",
            revisionRequested: decision === "rejected",
            clientFeedback: reason,
          },
        },
        message.id,
      );
    }
  }

  // 2. Sync campaign flags / target workflow state cleanly inside updateCampaign transaction
  const needsCampaignSync =
    category === "campaign_copy" ||
    assetKind === "campaign_template" ||
    category === "audience" ||
    category === "terms" ||
    Boolean(approval.targetId);

  if (needsCampaignSync) {
    updateCampaign(clientId, (current) => {
      const next = { ...current, targets: current.targets.map((t) => ({ ...t })) };
      if (category === "campaign_copy" || assetKind === "campaign_template") {
        next.copyApproved = decision === "approved";
      }
      if (category === "audience") {
        next.audienceApproved = decision === "approved";
      }
      if (category === "terms") {
        next.termsApproved = decision === "approved";
      }
      if (approval.targetId) {
        const target = next.targets.find((t) => t.id === approval.targetId);
        if (target) {
          if (decision === "approved") {
            if (category === "target" && target.review === "Research") {
              target.review = "Approved";
            }
            if (assetKind === "target_copy" && copy && !target.message.trim()) {
              target.message = copy;
            }
            target.next = (
              reason
                ? `Client approved (${approval.title}): ${reason}`
                : `Client approved: ${approval.title}`
            ).slice(0, 2400);
          } else {
            if (
              category === "target" &&
              target.review === "Approved" &&
              !target.introduced
            ) {
              target.review = "Research";
            }
            target.next = (
              `Client requested revision (${approval.title}): ${reason}`
            ).slice(0, 2400);
          }
        }
      }
      return next;
    });
  }

  // 3. On rejection, automatically open a staff follow-up task in the team queue
  if (decision === "rejected") {
    ensureStaffFollowUpTask({
      clientId,
      targetId: approval.targetId,
      title: `Revise after client rejection: ${approval.title}`,
      note: `Client feedback on "${approval.title}": ${reason}`,
      sourceKey: "sourceApprovalId",
      sourceId: approval.id,
      actor,
    });
  }
}

const decideApprovalSchema = z.strictObject({
  action: z.literal("decide_approval"),
  approvalId: z.string().trim().min(1).max(128),
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1200).optional().default(""),
});

const feedbackSchema = z.strictObject({
  action: z.literal("feedback"),
  itemKind: z.enum(["approval", "report", "task"]),
  itemId: z.string().trim().min(1).max(128),
  text: z.string().trim().min(2).max(1200),
});

const updateTaskSchema = z.strictObject({
  action: z.literal("update_task"),
  taskId: z.string().trim().min(1).max(128),
  status: z.enum(["open", "done"]).optional(),
  outcome: z.string().trim().max(2400).optional(),
  feedback: z.string().trim().max(1200).optional(),
});

const shareOutcomeSchema = z.strictObject({
  action: z.literal("share_outcome"),
  title: z.string().trim().min(2).max(160),
  outcome: z.string().trim().min(2).max(2400),
  reportId: z.string().trim().max(128).optional().default(""),
});

const portalActionSchema = z.discriminatedUnion("action", [
  decideApprovalSchema,
  feedbackSchema,
  updateTaskSchema,
  shareOutcomeSchema,
]);

export function executePortalAction(
  session: PortalSessionContext,
  rawPayload: unknown,
): { action: string; itemId: string } {
  if (isGrowthLab(session.clientId)) {
    throw new Problem(
      "Client portal actions are disabled for Marvoz Growth Lab (private internal agency workspace).",
      403,
    );
  }
  // Always re-read live service mode before enforcing any capability!
  const liveService = service(session.clientId);
  const liveMode = liveService.mode;
  const actor = `client:${session.label}`;

  const parsed = portalActionSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new Problem(
      parsed.error.issues[0]?.message || "Invalid portal request payload.",
      400,
    );
  }

  const input = parsed.data;
  const now = new Date().toISOString();

  if (input.action === "decide_approval") {
    const allClientItems = items(session.clientId);
    const approval = allClientItems.find(
      (a) => a.id === input.approvalId && isClientFacingApproval(a),
    );
    if (!approval) {
      throw new Problem("Approval request not found.", 404);
    }
    if (approval.status !== "pending") {
      throw new Problem("This approval request has already been decided.", 409);
    }
    if (input.decision === "rejected" && input.reason.length < 2) {
      throw new Problem(
        "Please provide feedback explaining the requested revision.",
        400,
      );
    }

    if (input.decision === "approved") {
      const campaign = readCampaign(session.clientId);
      if (!campaign) {
        throw new Problem("Client engagement not found.", 404);
      }
      const freshness = evaluateApprovalFreshness(
        campaign,
        allClientItems,
        approval,
      );
      if (freshness.stale) {
        recordDeliveryAudit({
          clientId: session.clientId,
          actor,
          actorType: "client",
          action: "approval.stale_blocked",
          summary: `Blocked approval of stale request "${approval.title}": ${freshness.reason}`,
        });
        throw new Problem(
          `Cannot approve outdated request: ${freshness.reason} Ask your Marvoz team for an updated approval request.`,
          409,
        );
      }
    }

    const nextFeedback = input.reason
      ? appendFeedback(approval.data, {
          at: now,
          by: session.label,
          role: "client",
          text: `${input.decision === "approved" ? "Approved" : "Rejected"}: ${input.reason}`,
        })
      : extractFeedback(approval.data);

    const updated = put(
      session.clientId,
      {
        kind: "approval",
        title: approval.title,
        status: input.decision,
        targetId: approval.targetId,
        due: approval.due,
        data: {
          ...approval.data,
          reason: input.reason,
          decidedAt: now,
          decidedBy: actor,
          feedback: nextFeedback,
        },
      },
      approval.id,
    );

    applyApprovalWorkflowEffects({
      clientId: session.clientId,
      approval: updated,
      decision: input.decision,
      reason: input.reason,
      actor,
    });

    recordDeliveryAudit({
      clientId: session.clientId,
      actor,
      actorType: "client",
      action: `approval.${input.decision}`,
      summary: `Client ${input.decision} "${approval.title}"${input.reason ? ` (${input.reason.slice(0, 120)})` : ""}.`,
    });

    return { action: input.action, itemId: updated.id };
  }

  if (input.action === "feedback") {
    if (input.itemKind === "task") {
      if (liveMode !== "assisted") {
        throw new Problem(
          "Task feedback requires Assisted GTM mode. This account is currently in Managed GTM mode.",
          403,
        );
      }
      const task = items(session.clientId, "task").find(
        (t) => t.id === input.itemId,
      );
      if (!task) throw new Problem("Task not found.", 404);
      if (task.data.owner !== "client") {
        throw new Problem(
          "Clients can only comment on tasks explicitly assigned to them.",
          403,
        );
      }
      const nextFeedback = appendFeedback(task.data, {
        at: now,
        by: session.label,
        role: "client",
        text: input.text,
      });
      put(
        session.clientId,
        {
          kind: "task",
          title: task.title,
          status: task.status,
          targetId: task.targetId,
          due: task.due,
          data: {
            ...task.data,
            needsStaffReview: true,
            clientUpdatedAt: now,
            clientUpdatedBy: session.label,
            feedback: nextFeedback,
          },
        },
        task.id,
      );
      ensureStaffFollowUpTask({
        clientId: session.clientId,
        targetId: task.targetId,
        title: `Review client task update: ${task.title}`,
        note: `Client comment on "${task.title}": ${input.text}`,
        sourceKey: "sourceClientTaskId",
        sourceId: task.id,
        actor,
      });
      recordDeliveryAudit({
        clientId: session.clientId,
        actor,
        actorType: "client",
        action: "task.feedback",
        summary: `Client left feedback on assigned task "${task.title}".`,
      });
      return { action: input.action, itemId: task.id };
    }

    if (input.itemKind === "approval") {
      const approval = items(session.clientId, "approval").find(
        (a) => a.id === input.itemId && isClientFacingApproval(a),
      );
      if (!approval) throw new Problem("Approval request not found.", 404);
      const nextFeedback = appendFeedback(approval.data, {
        at: now,
        by: session.label,
        role: "client",
        text: input.text,
      });
      put(
        session.clientId,
        {
          kind: "approval",
          title: approval.title,
          status: approval.status,
          targetId: approval.targetId,
          due: approval.due,
          data: {
            ...approval.data,
            feedback: nextFeedback,
          },
        },
        approval.id,
      );
      ensureStaffFollowUpTask({
        clientId: session.clientId,
        targetId: approval.targetId,
        title: `Review client feedback: ${approval.title}`,
        note: `Client feedback on approval "${approval.title}": ${input.text}`,
        sourceKey: "sourceApprovalId",
        sourceId: approval.id,
        actor,
      });
      recordDeliveryAudit({
        clientId: session.clientId,
        actor,
        actorType: "client",
        action: "approval.feedback",
        summary: `Client commented on approval "${approval.title}".`,
      });
      return { action: input.action, itemId: approval.id };
    }

    // itemKind === "report"
    const report = items(session.clientId, "report").find(
      (r) => r.id === input.itemId && r.status === "published",
    );
    if (!report) throw new Problem("Published report not found.", 404);
    const nextFeedback = appendFeedback(report.data, {
      at: now,
      by: session.label,
      role: "client",
      text: input.text,
    });
    put(
      session.clientId,
      {
        kind: "report",
        title: report.title,
        status: report.status,
        targetId: report.targetId,
        due: report.due,
        data: {
          ...report.data,
          feedback: nextFeedback,
        },
      },
      report.id,
    );
    ensureStaffFollowUpTask({
      clientId: session.clientId,
      targetId: report.targetId,
      title: `Review client report feedback: ${report.title}`,
      note: `Client feedback on published report "${report.title}": ${input.text}`,
      sourceKey: "sourceReportId",
      sourceId: report.id,
      actor,
    });
    recordDeliveryAudit({
      clientId: session.clientId,
      actor,
      actorType: "client",
      action: "report.feedback",
      summary: `Client left feedback on published report "${report.title}".`,
    });
    return { action: input.action, itemId: report.id };
  }

  if (input.action === "update_task") {
    if (liveMode !== "assisted") {
      throw new Problem(
        "This engagement is in Managed GTM mode. Task updates are only available in Assisted GTM mode.",
        403,
      );
    }
    if (
      input.status === undefined &&
      input.outcome === undefined &&
      input.feedback === undefined
    ) {
      throw new Problem(
        "Provide a task status, outcome update, or feedback note.",
        400,
      );
    }

    const task = items(session.clientId, "task").find(
      (t) => t.id === input.taskId,
    );
    if (!task) throw new Problem("Task not found.", 404);
    if (task.data.owner !== "client") {
      throw new Problem(
        "Clients can only update tasks explicitly assigned to them.",
        403,
      );
    }

    const nextStatus = input.status ?? (task.status === "done" ? "done" : "open");
    const nextOutcome =
      input.outcome !== undefined
        ? input.outcome
        : asString(task.data.outcome, 2400);
    const nextFeedback =
      input.feedback && input.feedback.length > 0
        ? appendFeedback(task.data, {
            at: now,
            by: session.label,
            role: "client",
            text: input.feedback,
          })
        : extractFeedback(task.data);

    const updated = put(
      session.clientId,
      {
        kind: "task",
        title: task.title,
        status: nextStatus,
        targetId: task.targetId,
        due: task.due,
        data: {
          ...task.data,
          owner: "client",
          outcome: nextOutcome,
          needsStaffReview: true,
          clientUpdatedAt: now,
          clientUpdatedBy: session.label,
          feedback: nextFeedback,
        },
      },
      task.id,
    );

    // Reflect client task completion / outcome into staff workflow
    const summaryParts: string[] = [];
    if (input.status) summaryParts.push(`Status: ${nextStatus}`);
    if (input.outcome) summaryParts.push(`Outcome: ${input.outcome}`);
    if (input.feedback) summaryParts.push(`Feedback: ${input.feedback}`);
    ensureStaffFollowUpTask({
      clientId: session.clientId,
      targetId: task.targetId,
      title: `Review client task outcome: ${task.title}`,
      note: `Client updated assigned task "${task.title}". ${summaryParts.join(" · ")}`,
      sourceKey: "sourceClientTaskId",
      sourceId: task.id,
      actor,
    });

    if (task.targetId && (nextOutcome || nextStatus === "done")) {
      updateCampaign(session.clientId, (current) => {
        const next = { ...current, targets: current.targets.map((t) => ({ ...t })) };
        const target = next.targets.find((t) => t.id === task.targetId);
        if (target) {
          target.next = (
            nextOutcome
              ? `Client outcome (${task.title}): ${nextOutcome}`
              : `Client completed task: ${task.title}`
          ).slice(0, 2400);
        }
        return next;
      });
    }

    recordDeliveryAudit({
      clientId: session.clientId,
      actor,
      actorType: "client",
      action: "task.client_update",
      summary: `Client updated task "${task.title}" (${nextStatus}${nextOutcome ? ", outcome recorded" : ""}).`,
    });

    return { action: input.action, itemId: updated.id };
  }

  // input.action === "share_outcome"
  if (liveMode !== "assisted") {
    throw new Problem(
      "This engagement is in Managed GTM mode. Outcome submissions are only available in Assisted GTM mode.",
      403,
    );
  }

  let linkedReport: Item | undefined;
  if (input.reportId) {
    linkedReport = items(session.clientId, "report").find(
      (r) => r.id === input.reportId && r.status === "published",
    );
    if (!linkedReport) {
      throw new Problem("Referenced published report not found.", 404);
    }
  }

  const created = put(session.clientId, {
    kind: "task",
    title: `Client outcome: ${input.title}`.slice(0, 240),
    status: "open",
    targetId: linkedReport?.targetId || "",
    due: "",
    data: {
      owner: "staff",
      note: input.outcome,
      outcome: input.outcome,
      source: "client_outcome",
      needsStaffReview: true,
      submittedBy: session.label,
      submittedAt: now,
      reportId: linkedReport?.id || "",
      feedback: [
        {
          at: now,
          by: session.label,
          role: "client",
          text: input.outcome,
        },
      ],
    },
  });

  if (linkedReport) {
    const nextFeedback = appendFeedback(linkedReport.data, {
      at: now,
      by: session.label,
      role: "client",
      text: `Outcome update (${input.title}): ${input.outcome}`,
    });
    put(
      session.clientId,
      {
        kind: "report",
        title: linkedReport.title,
        status: linkedReport.status,
        targetId: linkedReport.targetId,
        due: linkedReport.due,
        data: {
          ...linkedReport.data,
          feedback: nextFeedback,
        },
      },
      linkedReport.id,
    );
  }

  recordDeliveryAudit({
    clientId: session.clientId,
    actor,
    actorType: "client",
    action: "outcome.shared",
    summary: `Client shared outcome update "${input.title}".`,
  });

  return { action: input.action, itemId: created.id };
}
