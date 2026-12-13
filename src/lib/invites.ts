import crypto from "node:crypto";
import { db, transaction } from "./db";
import type { InviteCode } from "./types";

export function generateFormattedInviteCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () => Array.from(crypto.randomBytes(4), (n) => alphabet[n % alphabet.length]).join("");
  return `INV-${part()}`;
}
export function findInvite(code: string): InviteCode | undefined {
  const row = db().prepare("SELECT body FROM invites WHERE code=?").get(code);
  return row && JSON.parse(String(row.body));
}
function save(inv: InviteCode) {
  db()
    .prepare("INSERT INTO invites VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body")
    .run(inv.id, inv.code, JSON.stringify(inv));
  return inv;
}
export async function createInviteCode(input: {
  label?: string;
  maxUses?: number | null;
  expiresInDays?: number | null;
}) {
  return transaction(() => {
    const now = Date.now();
    let code = generateFormattedInviteCode();
    for (let attempt = 0; attempt < 16 && findInvite(code); attempt++) {
      code = generateFormattedInviteCode();
    }
    return save({
      id: crypto.randomUUID(),
      code,
      label: (input.label?.trim() || "Private Client").slice(0, 80),
      createdAt: new Date(now).toISOString(),
      expiresAt:
        input.expiresInDays && input.expiresInDays > 0
          ? new Date(now + input.expiresInDays * 86400000).toISOString()
          : null,
      maxUses: input.maxUses && input.maxUses > 0 ? Math.floor(input.maxUses) : null,
      usesCount: 0,
      revoked: false,
    });
  });
}
export async function listInviteCodes(): Promise<InviteCode[]> {
  return db()
    .prepare("SELECT body FROM invites ORDER BY rowid DESC")
    .all()
    .map((r) => JSON.parse(String(r.body)));
}
export async function setInviteRevoked(id: string, revoked: boolean) {
  return transaction((sql) => {
    const row = sql.prepare("SELECT body FROM invites WHERE id=?").get(id);
    if (!row) return null;
    const inv: InviteCode = JSON.parse(String(row.body));
    if (revoked) {
      sql.prepare("DELETE FROM sessions WHERE invite=?").run(inv.code);
      sql.prepare("DELETE FROM shares WHERE report IN (SELECT id FROM reports WHERE owner=?)").run("invite:" + id);
    }
    return save({ ...inv, revoked });
  });
}
export async function redeemInviteCode(
  rawCode: string,
): Promise<{ valid: boolean; invite?: InviteCode; reason?: string }> {
  return transaction(() => {
    const normalized = rawCode.trim().toUpperCase().replace(/^(?:INV-\s*)+/, "INV-");
    if (!normalized || normalized === "INV-") {
      return { valid: false, reason: "Invalid, expired or exhausted invitation." };
    }
    const inv =
      findInvite(normalized) ||
      (/^[A-Z2-9]{4}(?:-[A-Z2-9]{4})?$/.test(normalized) ? findInvite("INV-" + normalized) : undefined);
    if (
      !inv ||
      inv.revoked ||
      (inv.expiresAt && Date.parse(inv.expiresAt) <= Date.now()) ||
      (inv.maxUses !== null && inv.usesCount >= inv.maxUses)
    )
      return { valid: false, reason: "Invalid, expired or exhausted invitation." };
    return { valid: true, invite: save({ ...inv, usesCount: inv.usesCount + 1 }) };
  });
}
