import crypto from "node:crypto";
import { db, digest, transaction } from "./db";
import type { ManagerCodeRecord } from "./types";

const MANAGER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MANAGER_CODE_REGEX = /^MGR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

/** Generate a single-use or multi-use manager access code formatted as MGR-XXXX-XXXX-XXXX. */
export function generateFormattedManagerCode(): string {
  const part = () =>
    Array.from(
      crypto.randomBytes(4),
      (n) => MANAGER_CODE_ALPHABET[n % MANAGER_CODE_ALPHABET.length],
    ).join("");
  return `MGR-${part()}-${part()}-${part()}`;
}

/** Mask the middle block of a manager code so Admin sees a recognizable prefix/suffix without storing plaintext. */
export function maskManagerCode(code: string): string {
  const parts = code.split("-");
  if (parts.length !== 4) return "MGR-••••-••••";
  return `${parts[0]}-${parts[1]}-••••-${parts[3]}`;
}

/** Normalize user-typed manager codes (accepts optional missing dashes) or return "" if malformed. */
export function normalizeManagerCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  let normalized = cleaned;
  if (/^MGR[A-Z2-9]{12}$/.test(cleaned)) {
    normalized = `MGR-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}-${cleaned.slice(11, 15)}`;
  }
  return MANAGER_CODE_REGEX.test(normalized) ? normalized : "";
}

/** Issue a new hashed manager access code and return its one-time plaintext code alongside stored metadata. */
export function createManagerCode(input: {
  label: string;
  maxUses?: number | null;
  expiresInDays?: number | null;
}): { manager: ManagerCodeRecord; code: string } {
  return transaction((sql) => {
    const now = Date.now();
    let code = generateFormattedManagerCode();
    for (let attempt = 0; attempt < 16; attempt++) {
      const exists = sql
        .prepare("SELECT 1 FROM manager_codes WHERE code_hash=?")
        .get(digest(code));
      if (!exists) break;
      code = generateFormattedManagerCode();
    }

    const record: ManagerCodeRecord = {
      id: crypto.randomUUID(),
      codePreview: maskManagerCode(code),
      label: (input.label.trim() || "Manager").slice(0, 80),
      createdAt: new Date(now).toISOString(),
      expiresAt:
        input.expiresInDays && input.expiresInDays > 0
          ? new Date(now + input.expiresInDays * 86400000).toISOString()
          : null,
      maxUses:
        input.maxUses && input.maxUses > 0 ? Math.floor(input.maxUses) : null,
      usesCount: 0,
      lastUsedAt: null,
      revoked: false,
    };

    sql
      .prepare("INSERT INTO manager_codes(id, code_hash, body) VALUES (?,?,?)")
      .run(record.id, digest(code), JSON.stringify(record));

    return { manager: record, code };
  });
}

/** List all manager access records newest-first without exposing code hashes. */
export function listManagerCodes(): ManagerCodeRecord[] {
  return db()
    .prepare("SELECT body FROM manager_codes ORDER BY rowid DESC")
    .all()
    .map((r) => JSON.parse(String(r.body)) as ManagerCodeRecord);
}

/** Fetch a single manager access record by ID. */
export function getManagerCodeById(id: string): ManagerCodeRecord | null {
  const row = db().prepare("SELECT body FROM manager_codes WHERE id=?").get(id);
  return row ? (JSON.parse(String(row.body)) as ManagerCodeRecord) : null;
}

/** Revoke or restore a manager code; revocation terminates any live sessions immediately. */
export function setManagerCodeRevoked(
  id: string,
  revoked: boolean,
): ManagerCodeRecord | null {
  return transaction((sql) => {
    const row = sql
      .prepare("SELECT body FROM manager_codes WHERE id=?")
      .get(id);
    if (!row) return null;
    const current = JSON.parse(String(row.body)) as ManagerCodeRecord;
    const next: ManagerCodeRecord = { ...current, revoked };
    sql
      .prepare("UPDATE manager_codes SET body=? WHERE id=?")
      .run(JSON.stringify(next), id);
    if (revoked) {
      sql.prepare("DELETE FROM sessions WHERE owner=?").run("manager:" + id);
    }
    return next;
  });
}

/** Validate and consume one manager sign-in using SHA-256 code lookup. */
export function redeemManagerCode(
  rawCode: string,
):
  | { valid: true; manager: ManagerCodeRecord }
  | { valid: false; reason: string } {
  const normalized = normalizeManagerCode(rawCode);
  if (!normalized) {
    return {
      valid: false,
      reason: "Invalid, expired, revoked, or exhausted manager access code.",
    };
  }
  return transaction((sql) => {
    const row = sql
      .prepare("SELECT body FROM manager_codes WHERE code_hash=?")
      .get(digest(normalized));
    if (!row) {
      return {
        valid: false,
        reason: "Invalid, expired, revoked, or exhausted manager access code.",
      };
    }
    const mgr = JSON.parse(String(row.body)) as ManagerCodeRecord;
    if (
      mgr.revoked ||
      (mgr.expiresAt && Date.parse(mgr.expiresAt) <= Date.now()) ||
      (mgr.maxUses !== null && mgr.usesCount >= mgr.maxUses)
    ) {
      return {
        valid: false,
        reason: "Invalid, expired, revoked, or exhausted manager access code.",
      };
    }
    const updated: ManagerCodeRecord = {
      ...mgr,
      usesCount: mgr.usesCount + 1,
      lastUsedAt: new Date().toISOString(),
    };
    sql
      .prepare("UPDATE manager_codes SET body=? WHERE id=?")
      .run(JSON.stringify(updated), mgr.id);
    return { valid: true, manager: updated };
  });
}
