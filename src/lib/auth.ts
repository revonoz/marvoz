import crypto from "crypto";
import { cookies } from "next/headers";

export const AUTH_COOKIE_NAME = "gtm_client_access";
export const ADMIN_COOKIE_NAME = "gtm_admin_session";

export interface ClientSession {
  authenticated: boolean;
  sessionId: string | null;
  inviteCode: string | null;
  isAdmin: boolean;
}

export function getExpectedAccessCode(): string {
  return (process.env.CLIENT_ACCESS_CODE || "B2B-VIP-2026").trim();
}

export function isUsingDefaultAccessCode(): boolean {
  return !process.env.CLIENT_ACCESS_CODE || process.env.CLIENT_ACCESS_CODE.trim() === "B2B-VIP-2026";
}

export function getExpectedAdminCode(): string {
  return (process.env.ADMIN_ACCESS_CODE || "DEV-9482").trim();
}

export function isUsingDefaultAdminCode(): boolean {
  return !process.env.ADMIN_ACCESS_CODE || process.env.ADMIN_ACCESS_CODE.trim() === "DEV-9482";
}

function getHmacKey(): string {
  return crypto
    .createHash("sha256")
    .update(`${getExpectedAdminCode()}::${getExpectedAccessCode()}::acme-gtm-hmac-v2`)
    .digest("hex");
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac("sha256", getHmacKey()).update(payloadB64).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAccessCode(code: string): boolean {
  return safeEqual(getExpectedAccessCode(), (code || "").trim());
}

export function verifyAdminCode(code: string): boolean {
  const clean = (code || "").trim().toUpperCase();
  if (!/^DEV-[A-Z0-9]{4,}$/.test(clean)) return false;
  return safeEqual(getExpectedAdminCode().toUpperCase(), clean);
}

export function createAdminSessionToken(): string {
  return crypto
    .createHash("sha256")
    .update(`${getExpectedAdminCode()}::acme-gtm-admin-v1`)
    .digest("hex");
}

export function verifyAdminSessionToken(token: string | undefined): boolean {
  if (!token) return false;
  return safeEqual(createAdminSessionToken(), token);
}

export function createClientSessionToken(inviteCode: string): string {
  const payload = JSON.stringify({
    sid: crypto.randomUUID(),
    code: inviteCode,
    iat: Date.now(),
  });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function parseClientSessionToken(
  token: string | undefined
): { sessionId: string; inviteCode: string } | null {
  if (!token || !token.includes(".")) return null;
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return null;
  if (!safeEqual(signPayload(payloadB64), sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      sid?: string;
      code?: string;
    };
    if (!parsed.sid || !parsed.code) return null;
    return { sessionId: parsed.sid, inviteCode: parsed.code };
  } catch {
    return null;
  }
}

async function readCookieValue(name: string, request?: Request): Promise<string | undefined> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(name)?.value;
  } catch {
    if (!request) return undefined;
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    return match?.[1];
  }
}

export async function isAdminAuthenticated(request?: Request): Promise<boolean> {
  const headerCode = request?.headers.get("x-admin-access-code");
  if (headerCode && verifyAdminCode(headerCode)) return true;
  const token = await readCookieValue(ADMIN_COOKIE_NAME, request);
  return verifyAdminSessionToken(token);
}

export async function getClientSession(request?: Request): Promise<ClientSession> {
  const isAdmin = await isAdminAuthenticated(request);

  // Header shortcut for CLI/API automation
  const headerCode = request?.headers.get("x-client-access-code");
  if (headerCode && verifyAccessCode(headerCode)) {
    const deterministicSid = crypto
      .createHash("sha256")
      .update(`hdr::${headerCode}`)
      .digest("hex")
      .slice(0, 24);
    return {
      authenticated: true,
      sessionId: `hdr-${deterministicSid}`,
      inviteCode: "API_HEADER",
      isAdmin,
    };
  }

  const token = await readCookieValue(AUTH_COOKIE_NAME, request);
  const parsed = parseClientSessionToken(token);
  if (parsed) {
    return {
      authenticated: true,
      sessionId: parsed.sessionId,
      inviteCode: parsed.inviteCode,
      isAdmin,
    };
  }

  if (isAdmin) {
    return {
      authenticated: true,
      sessionId: "admin-session",
      inviteCode: "ADMIN",
      isAdmin: true,
    };
  }

  return {
    authenticated: false,
    sessionId: null,
    inviteCode: null,
    isAdmin: false,
  };
}

export async function isRequestAuthenticated(request?: Request): Promise<boolean> {
  const session = await getClientSession(request);
  return session.authenticated;
}

// In-memory sliding window rate limiter (10 scans / 15 min per IP)
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 10;
const scanTimestamps = new Map<string, number[]>();

export function checkRateLimit(clientKey: string): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const prev = scanTimestamps.get(clientKey) || [];
  const recent = prev.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= RATE_LIMIT_MAX) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    scanTimestamps.set(clientKey, recent);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  recent.push(now);
  scanTimestamps.set(clientKey, recent);
  return { allowed: true, remaining: RATE_LIMIT_MAX - recent.length, retryAfterSec: 0 };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "local";
}
