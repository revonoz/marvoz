import crypto from "node:crypto";
import { cookies } from "next/headers";
import { db, digest, transaction } from "./db";
import { findInvite } from "./invites";

export const AUTH_COOKIE_NAME = "gtm_client_access";
export const ADMIN_COOKIE_NAME = "gtm_admin_session";
export interface ClientSession {
  authenticated: boolean;
  sessionId: string | null; // durable workspace, independent of the short-lived cookie
  inviteCode: string | null;
  isAdmin: boolean;
}
function matches(expected: string, actual: string) {
  if (!expected || !actual) return false;
  return crypto.timingSafeEqual(Buffer.from(digest(expected)), Buffer.from(digest(actual)));
}
function adminCode() {
  return process.env.ADMIN_ACCESS_CODE?.trim() || "";
}
function legacyCode() {
  return process.env.CLIENT_ACCESS_CODE?.trim() || "";
}
export function verifyAccessCode(code: string) {
  const expected = legacyCode();
  return (
    (expected.length >= 12 || process.env.NODE_ENV === "development") &&
    expected !== "B2B-VIP-2026" &&
    matches(expected, code.trim())
  );
}
export function verifyAdminCode(code: string) {
  const expected = adminCode();
  return expected.length >= 16 && matches(expected, code.trim());
}
function version(admin: boolean, invite: string) {
  return digest(
    (admin ? adminCode() : invite === "LEGACY_CLIENT_CODE" ? legacyCode() : invite) +
      "|" +
      (process.env.MARVOZ_SECRET || ""),
  );
}
function issue(admin: boolean, invite: string, owner: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const sql = db();
  sql.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  sql
    .prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?)")
    .run(digest(token), owner, invite, Number(admin), Date.now() + 604800000, version(admin, invite));
  return token;
}
export function createAdminSessionToken() {
  return issue(true, "ADMIN", "admin-session");
}
export function createClientSessionToken(invite: string) {
  const inv = findInvite(invite);
  if (invite !== "LEGACY_CLIENT_CODE" && !inv) throw Error("Unknown invite");
  return issue(false, invite, inv ? "invite:" + inv.id : "legacy:" + digest(legacyCode()));
}
function readSession(token: string | undefined, admin: boolean) {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const row = db()
    .prepare("SELECT owner,invite,version FROM sessions WHERE hash=? AND admin=? AND expires>?")
    .get(digest(token), Number(admin), Date.now());
  if (!row || row.version !== version(admin, String(row.invite))) return null;
  const inviteCode = String(row.invite);
  if (!admin && inviteCode !== "LEGACY_CLIENT_CODE") {
    const inv = findInvite(inviteCode);
    if (!inv || inv.revoked || (inv.expiresAt && Date.parse(inv.expiresAt) <= Date.now())) return null;
  }
  return { sessionId: String(row.owner), inviteCode };
}
export function parseClientSessionToken(token?: string) {
  return readSession(token, false);
}
export function verifyAdminSessionToken(token?: string) {
  return !!readSession(token, true);
}

async function readCookieValue(name: string, request?: Request) {
  if (request)
    return request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1);
  return (await cookies()).get(name)?.value;
}
export async function endSession(name: string, request: Request) {
  const token = await readCookieValue(name, request);
  if (token) db().prepare("DELETE FROM sessions WHERE hash=?").run(digest(token));
}
export async function isAdminAuthenticated(request?: Request) {
  return (
    verifyAdminCode(request?.headers.get("x-admin-access-code") || "") ||
    verifyAdminSessionToken(await readCookieValue(ADMIN_COOKIE_NAME, request))
  );
}
export async function getClientSession(request?: Request): Promise<ClientSession> {
  const isAdmin = await isAdminAuthenticated(request);
  const parsed = parseClientSessionToken(await readCookieValue(AUTH_COOKIE_NAME, request));
  if (parsed) return { authenticated: true, ...parsed, isAdmin };
  if (isAdmin) return { authenticated: true, sessionId: "admin-session", inviteCode: "ADMIN", isAdmin };
  if (verifyAccessCode(request?.headers.get("x-client-access-code") || ""))
    return {
      authenticated: true,
      sessionId: "legacy:" + digest(legacyCode()),
      inviteCode: "LEGACY_CLIENT_CODE",
      isAdmin,
    };
  return { authenticated: false, sessionId: null, inviteCode: null, isAdmin: false };
}
export function checkRateLimit(key: string, limit = 10, windowMs = 900000) {
  return transaction((sql) => {
    const now = Date.now(),
      bucket = digest(key);
    sql.prepare("DELETE FROM limits WHERE at<?").run(now - 86400000);
    const row = sql
      .prepare("SELECT COUNT(*) AS count,MIN(at) AS first FROM limits WHERE bucket=? AND at>?")
      .get(bucket, now - windowMs)!;
    const allowed = Number(row.count) < limit;
    if (allowed) sql.prepare("INSERT INTO limits VALUES(?,?)").run(bucket, now);
    return {
      allowed,
      remaining: Math.max(0, limit - Number(row.count) - 1),
      retryAfterSec: allowed ? 0 : Math.ceil((Number(row.first) + windowMs - now) / 1000),
    };
  });
}
export function getClientIp(request: Request) {
  return process.env.TRUST_PROXY === "true"
    ? request.headers.get("x-real-ip") ||
        request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
        "local"
    : "local";
}
