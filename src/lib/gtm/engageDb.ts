import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, transaction } from "../db";

export const SUPPRESSION_KINDS = ["email", "domain", "phone", "target"] as const;
export type SuppressionKind = (typeof SUPPRESSION_KINDS)[number];

export const SUPPRESSION_SCOPES = ["global", "client"] as const;
export type SuppressionScope = (typeof SUPPRESSION_SCOPES)[number];

export const SUPPRESSION_REASONS = [
  "unsubscribe",
  "bounce",
  "complaint",
  "withdrawn",
  "excluded",
  "do_not_contact",
  "manual",
] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export type SuppressionRecord = {
  id: string;
  scope: SuppressionScope;
  clientId: string;
  kind: SuppressionKind;
  value: string;
  reason: SuppressionReason;
  sourceClientId: string;
  note: string;
  createdBy: string;
  createdAt: string;
};

export type DispatchStatus =
  | "claimed"
  | "sent"
  | "failed"
  | "uncertain"
  | "bounced";

export type DispatchRecord = {
  dedupeKey: string;
  clientId: string;
  mailboxId: string;
  messageId: string;
  sequenceId: string;
  enrollmentId: string;
  targetId: string;
  channel: string;
  recipient: string;
  status: DispatchStatus;
  providerMessageId: string;
  threadId: string;
  errorCode: string;
  createdAt: string;
  sentAt: string;
};

export type MailboxUsageStats = {
  sentTodayUtc: number;
  sentLast24h: number;
  sentLastHour: number;
  lastSentAt: string;
  totalSent: number;
  totalBounced: number;
  totalFailed: number;
  totalUncertain: number;
};

let initializedDb: DatabaseSync | null = null;

export function ensureEngageSchema(): DatabaseSync {
  const sql = db();
  if (initializedDb === sql) return sql;
  sql.exec(`
    CREATE TABLE IF NOT EXISTS gtm_engage_suppressions(
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      client_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      value TEXT NOT NULL,
      reason TEXT NOT NULL,
      source_client_id TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(scope, client_id, kind, value)
    );
    CREATE INDEX IF NOT EXISTS gtm_engage_supp_lookup
      ON gtm_engage_suppressions(kind, value);
    CREATE INDEX IF NOT EXISTS gtm_engage_supp_client
      ON gtm_engage_suppressions(client_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS gtm_engage_dispatches(
      dedupe_key TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      mailbox_id TEXT NOT NULL,
      message_id TEXT NOT NULL DEFAULT '',
      sequence_id TEXT NOT NULL DEFAULT '',
      enrollment_id TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL,
      recipient TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_message_id TEXT NOT NULL DEFAULT '',
      thread_id TEXT NOT NULL DEFAULT '',
      error_code TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      sent_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS gtm_engage_dispatch_mailbox
      ON gtm_engage_dispatches(mailbox_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS gtm_engage_dispatch_client
      ON gtm_engage_dispatches(client_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS gtm_engage_dispatch_provider_msg
      ON gtm_engage_dispatches(provider_message_id);
    CREATE INDEX IF NOT EXISTS gtm_engage_dispatch_thread
      ON gtm_engage_dispatches(thread_id);

    CREATE TABLE IF NOT EXISTS gtm_engage_inbox_dedupe(
      provider_key TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      message_item_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  initializedDb = sql;
  return sql;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function extractEmailDomain(email: string): string {
  const norm = normalizeEmail(email);
  const at = norm.lastIndexOf("@");
  if (at <= 0 || at === norm.length - 1) return "";
  return norm.slice(at + 1);
}

export function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 16) return "";
  return "+" + digits;
}

export function normalizeSuppressionValue(
  kind: SuppressionKind,
  raw: string,
): string {
  const trimmed = raw.trim();
  if (kind === "email") return normalizeEmail(trimmed);
  if (kind === "domain") {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "")
      .replace(/^@/, "");
  }
  if (kind === "phone") return normalizePhone(trimmed);
  return trimmed;
}

function mapSuppressionRow(row: Record<string, unknown>): SuppressionRecord {
  return {
    id: String(row.id),
    scope: String(row.scope) as SuppressionScope,
    clientId: String(row.client_id || ""),
    kind: String(row.kind) as SuppressionKind,
    value: String(row.value),
    reason: String(row.reason) as SuppressionReason,
    sourceClientId: String(row.source_client_id || ""),
    note: String(row.note || ""),
    createdBy: String(row.created_by || ""),
    createdAt: String(row.created_at || ""),
  };
}

export function upsertSuppression(input: {
  scope: SuppressionScope;
  clientId: string;
  kind: SuppressionKind;
  value: string;
  reason: SuppressionReason;
  note?: string;
  createdBy: string;
}): SuppressionRecord {
  const sql = ensureEngageSchema();
  const normalized = normalizeSuppressionValue(input.kind, input.value);
  if (!normalized) {
    throw new Error(`Invalid ${input.kind} suppression value.`);
  }
  const storedClientId = input.scope === "global" ? "" : input.clientId;
  const now = new Date().toISOString();
  const id = randomUUID();
  const note = (input.note || "").trim().slice(0, 500);

  return transaction(() => {
    const existing = sql
      .prepare(
        "SELECT * FROM gtm_engage_suppressions WHERE scope=? AND client_id=? AND kind=? AND value=?",
      )
      .get(input.scope, storedClientId, input.kind, normalized) as
      | Record<string, unknown>
      | undefined;

    if (existing) {
      sql
        .prepare(
          "UPDATE gtm_engage_suppressions SET reason=?, note=?, created_by=?, created_at=? WHERE id=?",
        )
        .run(input.reason, note || String(existing.note || ""), input.createdBy, now, String(existing.id));
      const updated = sql
        .prepare("SELECT * FROM gtm_engage_suppressions WHERE id=?")
        .get(String(existing.id)) as Record<string, unknown>;
      return mapSuppressionRow(updated);
    }

    sql
      .prepare(
        `INSERT INTO gtm_engage_suppressions(id, scope, client_id, kind, value, reason, source_client_id, note, created_by, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        input.scope,
        storedClientId,
        input.kind,
        normalized,
        input.reason,
        input.clientId,
        note,
        input.createdBy,
        now,
      );
    return {
      id,
      scope: input.scope,
      clientId: storedClientId,
      kind: input.kind,
      value: normalized,
      reason: input.reason,
      sourceClientId: input.clientId,
      note,
      createdBy: input.createdBy,
      createdAt: now,
    };
  });
}

export function deleteSuppressionById(
  id: string,
): SuppressionRecord | null {
  const sql = ensureEngageSchema();
  const row = sql
    .prepare("SELECT * FROM gtm_engage_suppressions WHERE id=?")
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  sql.prepare("DELETE FROM gtm_engage_suppressions WHERE id=?").run(id);
  return mapSuppressionRow(row);
}

export function getSuppressionById(id: string): SuppressionRecord | null {
  const sql = ensureEngageSchema();
  const row = sql
    .prepare("SELECT * FROM gtm_engage_suppressions WHERE id=?")
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapSuppressionRow(row) : null;
}

export function listSuppressionsForClient(
  clientId: string,
): SuppressionRecord[] {
  const sql = ensureEngageSchema();
  const rows = sql
    .prepare(
      `SELECT * FROM gtm_engage_suppressions
       WHERE scope='global' OR client_id=?
       ORDER BY created_at DESC LIMIT 500`,
    )
    .all(clientId) as Record<string, unknown>[];
  return rows.map(mapSuppressionRow);
}

/**
 * Checks client-scoped AND cross-campaign global suppressions for email, domain, phone, and targetId.
 */
export function findMatchingSuppression(
  clientId: string,
  check: {
    email?: string;
    phone?: string;
    domain?: string;
    targetId?: string;
  },
): SuppressionRecord | null {
  const sql = ensureEngageSchema();
  const checks: Array<[SuppressionKind, string]> = [];

  if (check.email) {
    const normEmail = normalizeEmail(check.email);
    if (normEmail) {
      checks.push(["email", normEmail]);
      const dom = extractEmailDomain(normEmail);
      if (dom) checks.push(["domain", dom]);
    }
  }
  if (check.domain) {
    const dom = normalizeSuppressionValue("domain", check.domain);
    if (dom) checks.push(["domain", dom]);
  }
  if (check.phone) {
    const normPhone = normalizePhone(check.phone);
    if (normPhone) checks.push(["phone", normPhone]);
  }
  if (check.targetId) {
    const tid = check.targetId.trim();
    if (tid) checks.push(["target", tid]);
  }

  for (const [kind, value] of checks) {
    const row = sql
      .prepare(
        `SELECT * FROM gtm_engage_suppressions
         WHERE (scope='global' OR client_id=?) AND kind=? AND value=?
         LIMIT 1`,
      )
      .get(clientId, kind, value) as Record<string, unknown> | undefined;
    if (row) return mapSuppressionRow(row);

    // Check parent domains (e.g. sub.example.com blocked by example.com)
    if (kind === "domain" && value.includes(".")) {
      const parts = value.split(".");
      for (let i = 1; i < parts.length - 1; i++) {
        const parent = parts.slice(i).join(".");
        const parentRow = sql
          .prepare(
            `SELECT * FROM gtm_engage_suppressions
             WHERE (scope='global' OR client_id=?) AND kind='domain' AND value=?
             LIMIT 1`,
          )
          .get(clientId, parent) as Record<string, unknown> | undefined;
        if (parentRow) return mapSuppressionRow(parentRow);
      }
    }
  }
  return null;
}

/**
 * Stops all active sequence enrollments matching an email, domain, phone, or targetId.
 * When scope === 'global', enforces cross-campaign suppression across ALL clients.
 */
export function stopActiveEnrollmentsForSuppression(params: {
  scope: SuppressionScope;
  clientId: string;
  kind: SuppressionKind;
  value: string;
  reason: SuppressionReason;
}): number {
  const sql = ensureEngageSchema();
  const normalized = normalizeSuppressionValue(params.kind, params.value);
  if (!normalized) return 0;

  const now = new Date().toISOString();
  const rows = (
    params.scope === "global"
      ? sql
          .prepare(
            "SELECT id, client_id, target_id, data FROM gtm_items WHERE kind='enrollment' AND status='active'",
          )
          .all()
      : sql
          .prepare(
            "SELECT id, client_id, target_id, data FROM gtm_items WHERE kind='enrollment' AND status='active' AND client_id=?",
          )
          .all(params.clientId)
  ) as Array<Record<string, unknown>>;

  let stopped = 0;
  for (const row of rows) {
    let data: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(String(row.data || "{}"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      continue;
    }

    const rowEmail =
      typeof data.email === "string" ? normalizeEmail(data.email) : "";
    const rowDomain = rowEmail ? extractEmailDomain(rowEmail) : "";
    const rowPhone =
      typeof data.phone === "string" ? normalizePhone(data.phone) : "";
    const rowTargetId = String(row.target_id || "");

    const matched =
      (params.kind === "email" && rowEmail === normalized) ||
      (params.kind === "domain" &&
        rowDomain !== "" &&
        (rowDomain === normalized || rowDomain.endsWith("." + normalized))) ||
      (params.kind === "phone" && rowPhone !== "" && rowPhone === normalized) ||
      (params.kind === "target" &&
        rowTargetId !== "" &&
        rowTargetId === normalized &&
        (params.scope === "global" ||
          String(row.client_id) === params.clientId));

    if (!matched) continue;

    data.stopReason = `suppressed:${params.reason}`;
    data.stoppedAt = now;
    sql
      .prepare(
        "UPDATE gtm_items SET status='stopped_suppression', data=?, updated_at=? WHERE id=? AND client_id=?",
      )
      .run(JSON.stringify(data), now, String(row.id), String(row.client_id));
    stopped += 1;
  }
  return stopped;
}

export type ClaimDispatchResult =
  | { ok: true; dedupeKey: string }
  | {
      ok: false;
      code:
        | "duplicate"
        | "daily_limit"
        | "hourly_limit"
        | "spacing_limit";
      message: string;
    };

/**
 * Atomically enforces dedupe guard + per-mailbox hourly/daily/spacing limits in a single SQLite transaction.
 * Call this OUTSIDE of store.put() transactions (never nest transactions).
 */
export function claimDispatchSlot(input: {
  dedupeKey: string;
  clientId: string;
  mailboxId: string;
  messageId?: string;
  sequenceId?: string;
  enrollmentId?: string;
  targetId?: string;
  channel: string;
  recipient: string;
  dailyLimit: number;
  hourlyLimit: number;
  minGapSeconds: number;
  nowMs?: number;
}): ClaimDispatchResult {
  const sql = ensureEngageSchema();
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dayStartIso = nowIso.slice(0, 10) + "T00:00:00.000Z";
  const hourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

  return transaction(() => {
    const existing = sql
      .prepare("SELECT status FROM gtm_engage_dispatches WHERE dedupe_key=?")
      .get(input.dedupeKey) as Record<string, unknown> | undefined;

    if (existing) {
      const st = String(existing.status);
      if (st !== "failed") {
        return {
          ok: false,
          code: "duplicate",
          message:
            "Dedupe guard blocked duplicate send (status: " + st + ").",
        } as const;
      }
    }

    const dailyCountRow = sql
      .prepare(
        `SELECT count(*) AS n FROM gtm_engage_dispatches
         WHERE mailbox_id=? AND status IN ('claimed','sent','uncertain','bounced')
         AND created_at >= ?`,
      )
      .get(input.mailboxId, dayStartIso) as Record<string, unknown>;
    const dailyCount = Number(dailyCountRow?.n || 0);
    if (dailyCount >= input.dailyLimit) {
      return {
        ok: false,
        code: "daily_limit",
        message: `Mailbox daily send limit reached (${dailyCount}/${input.dailyLimit}).`,
      } as const;
    }

    const hourlyCountRow = sql
      .prepare(
        `SELECT count(*) AS n FROM gtm_engage_dispatches
         WHERE mailbox_id=? AND status IN ('claimed','sent','uncertain','bounced')
         AND created_at >= ?`,
      )
      .get(input.mailboxId, hourAgoIso) as Record<string, unknown>;
    const hourlyCount = Number(hourlyCountRow?.n || 0);
    if (hourlyCount >= input.hourlyLimit) {
      return {
        ok: false,
        code: "hourly_limit",
        message: `Mailbox hourly send limit reached (${hourlyCount}/${input.hourlyLimit}).`,
      } as const;
    }

    if (input.minGapSeconds > 0) {
      const latestRow = sql
        .prepare(
          `SELECT created_at FROM gtm_engage_dispatches
           WHERE mailbox_id=? AND status IN ('claimed','sent','uncertain','bounced')
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(input.mailboxId) as Record<string, unknown> | undefined;
      if (latestRow?.created_at) {
        const elapsedSec = (nowMs - Date.parse(String(latestRow.created_at))) / 1000;
        if (Number.isFinite(elapsedSec) && elapsedSec < input.minGapSeconds) {
          const waitSec = Math.ceil(input.minGapSeconds - elapsedSec);
          return {
            ok: false,
            code: "spacing_limit",
            message: `Mailbox send spacing enforced; wait ${waitSec}s before next send.`,
          } as const;
        }
      }
    }

    if (existing) {
      sql
        .prepare(
          `UPDATE gtm_engage_dispatches
           SET status='claimed', message_id=?, error_code='', created_at=?
           WHERE dedupe_key=?`,
        )
        .run(input.messageId || "", nowIso, input.dedupeKey);
    } else {
      sql
        .prepare(
          `INSERT INTO gtm_engage_dispatches(
            dedupe_key, client_id, mailbox_id, message_id, sequence_id, enrollment_id,
            target_id, channel, recipient, status, provider_message_id, thread_id, error_code, created_at, sent_at
          ) VALUES(?,?,?,?,?,?,?,?,?,'claimed','','','',?, '')`,
        )
        .run(
          input.dedupeKey,
          input.clientId,
          input.mailboxId,
          input.messageId || "",
          input.sequenceId || "",
          input.enrollmentId || "",
          input.targetId || "",
          input.channel,
          input.recipient,
          nowIso,
        );
    }

    return { ok: true, dedupeKey: input.dedupeKey } as const;
  });
}

export function finalizeDispatchSlot(input: {
  dedupeKey: string;
  status: Exclude<DispatchStatus, "claimed">;
  providerMessageId?: string;
  threadId?: string;
  errorCode?: string;
  sentAt?: string;
}): void {
  const sql = ensureEngageSchema();
  sql
    .prepare(
      `UPDATE gtm_engage_dispatches
       SET status=?, provider_message_id=CASE WHEN ?<>'' THEN ? ELSE provider_message_id END,
           thread_id=CASE WHEN ?<>'' THEN ? ELSE thread_id END,
           error_code=?,
           sent_at=CASE WHEN ?<>'' THEN ? ELSE sent_at END
       WHERE dedupe_key=?`,
    )
    .run(
      input.status,
      input.providerMessageId || "",
      input.providerMessageId || "",
      input.threadId || "",
      input.threadId || "",
      (input.errorCode || "").slice(0, 120),
      input.sentAt || "",
      input.sentAt || "",
      input.dedupeKey,
    );
}

export function markDispatchBouncedByProviderOrMessage(
  clientId: string,
  ref: { messageId?: string; providerMessageId?: string; recipient?: string },
): void {
  const sql = ensureEngageSchema();
  if (ref.messageId) {
    sql
      .prepare(
        "UPDATE gtm_engage_dispatches SET status='bounced' WHERE client_id=? AND message_id=?",
      )
      .run(clientId, ref.messageId);
    return;
  }
  if (ref.providerMessageId) {
    sql
      .prepare(
        "UPDATE gtm_engage_dispatches SET status='bounced' WHERE client_id=? AND provider_message_id=?",
      )
      .run(clientId, ref.providerMessageId);
    return;
  }
  if (ref.recipient) {
    const row = sql
      .prepare(
        `SELECT dedupe_key FROM gtm_engage_dispatches
         WHERE client_id=? AND recipient=? AND status='sent'
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(clientId, normalizeEmail(ref.recipient)) as
      | Record<string, unknown>
      | undefined;
    if (row?.dedupe_key) {
      sql
        .prepare("UPDATE gtm_engage_dispatches SET status='bounced' WHERE dedupe_key=?")
        .run(String(row.dedupe_key));
    }
  }
}

export function getMailboxUsageStats(
  mailboxId: string,
  nowMs = Date.now(),
): MailboxUsageStats {
  const sql = ensureEngageSchema();
  const nowIso = new Date(nowMs).toISOString();
  const dayStartIso = nowIso.slice(0, 10) + "T00:00:00.000Z";
  const ago24hIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const ago1hIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

  const row = sql
    .prepare(
      `SELECT
        sum(CASE WHEN status IN ('claimed','sent','uncertain','bounced') AND created_at >= ? THEN 1 ELSE 0 END) AS today_n,
        sum(CASE WHEN status IN ('claimed','sent','uncertain','bounced') AND created_at >= ? THEN 1 ELSE 0 END) AS h24_n,
        sum(CASE WHEN status IN ('claimed','sent','uncertain','bounced') AND created_at >= ? THEN 1 ELSE 0 END) AS h1_n,
        max(CASE WHEN status IN ('claimed','sent','uncertain','bounced') THEN created_at ELSE '' END) AS last_at,
        sum(CASE WHEN status IN ('sent','bounced') THEN 1 ELSE 0 END) AS total_sent,
        sum(CASE WHEN status='bounced' THEN 1 ELSE 0 END) AS total_bounced,
        sum(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS total_failed,
        sum(CASE WHEN status='uncertain' THEN 1 ELSE 0 END) AS total_uncertain
       FROM gtm_engage_dispatches
       WHERE mailbox_id=?`,
    )
    .get(dayStartIso, ago24hIso, ago1hIso, mailboxId) as
    | Record<string, unknown>
    | undefined;

  return {
    sentTodayUtc: Number(row?.today_n || 0),
    sentLast24h: Number(row?.h24_n || 0),
    sentLastHour: Number(row?.h1_n || 0),
    lastSentAt: String(row?.last_at || ""),
    totalSent: Number(row?.total_sent || 0),
    totalBounced: Number(row?.total_bounced || 0),
    totalFailed: Number(row?.total_failed || 0),
    totalUncertain: Number(row?.total_uncertain || 0),
  };
}

export function findDispatchByReference(
  clientId: string,
  ref: { providerMessageId?: string; threadId?: string },
): DispatchRecord | null {
  const sql = ensureEngageSchema();
  let row: Record<string, unknown> | undefined;
  if (ref.providerMessageId) {
    row = sql
      .prepare(
        "SELECT * FROM gtm_engage_dispatches WHERE client_id=? AND provider_message_id=? ORDER BY created_at DESC LIMIT 1",
      )
      .get(clientId, ref.providerMessageId) as Record<string, unknown> | undefined;
  }
  if (!row && ref.threadId) {
    row = sql
      .prepare(
        "SELECT * FROM gtm_engage_dispatches WHERE client_id=? AND thread_id=? ORDER BY created_at DESC LIMIT 1",
      )
      .get(clientId, ref.threadId) as Record<string, unknown> | undefined;
  }
  if (!row) return null;
  return {
    dedupeKey: String(row.dedupe_key),
    clientId: String(row.client_id),
    mailboxId: String(row.mailbox_id),
    messageId: String(row.message_id || ""),
    sequenceId: String(row.sequence_id || ""),
    enrollmentId: String(row.enrollment_id || ""),
    targetId: String(row.target_id || ""),
    channel: String(row.channel),
    recipient: String(row.recipient),
    status: String(row.status) as DispatchStatus,
    providerMessageId: String(row.provider_message_id || ""),
    threadId: String(row.thread_id || ""),
    errorCode: String(row.error_code || ""),
    createdAt: String(row.created_at),
    sentAt: String(row.sent_at || ""),
  };
}

export function claimInboundDedupe(
  clientId: string,
  provider: string,
  providerMessageId: string,
  messageItemId: string,
): boolean {
  if (!providerMessageId.trim()) return true;
  const sql = ensureEngageSchema();
  const key = `${clientId}:${provider}:${providerMessageId.trim()}`;
  const res = sql
    .prepare(
      "INSERT OR IGNORE INTO gtm_engage_inbox_dedupe(provider_key, client_id, message_item_id, created_at) VALUES(?,?,?,?)",
    )
    .run(key, clientId, messageItemId, new Date().toISOString());
  return Number(res.changes) > 0;
}

export function isInboundAlreadyIngested(
  clientId: string,
  provider: string,
  providerMessageId: string,
): boolean {
  if (!providerMessageId.trim()) return false;
  const sql = ensureEngageSchema();
  const key = `${clientId}:${provider}:${providerMessageId.trim()}`;
  const row = sql
    .prepare("SELECT 1 FROM gtm_engage_inbox_dedupe WHERE provider_key=?")
    .get(key);
  return Boolean(row);
}
