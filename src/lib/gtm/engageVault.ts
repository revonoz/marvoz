import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { saveSetting, setting } from "../db";

export const ENGAGE_PROVIDERS = ["gmail", "microsoft365", "whatsapp"] as const;
export type EngageProvider = (typeof ENGAGE_PROVIDERS)[number];

export const gmailCredentialSchema = z.strictObject({
  clientId: z.string().trim().min(6).max(512),
  clientSecret: z.string().trim().min(6).max(512),
  refreshToken: z.string().trim().min(10).max(2048),
  senderEmail: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional(),
});

export const microsoft365CredentialSchema = z.strictObject({
  tenantId: z
    .string()
    .trim()
    .min(2)
    .max(128)
    .regex(/^[A-Za-z0-9._-]+$/, "Invalid Microsoft 365 tenant identifier."),
  clientId: z.string().trim().min(6).max(512),
  clientSecret: z.string().trim().min(6).max(512),
  refreshToken: z.string().trim().min(10).max(4096),
  senderEmail: z.union([z.literal(""), z.string().trim().max(320).pipe(z.email())]).optional(),
});

export const whatsappCredentialSchema = z.strictObject({
  accessToken: z.string().trim().min(16).max(2048),
  phoneNumberId: z
    .string()
    .trim()
    .regex(/^[0-9]{5,32}$/, "Invalid WhatsApp phone number ID."),
  businessAccountId: z
    .union([
      z.literal(""),
      z.string().trim().regex(/^[0-9]{5,32}$/, "Invalid WhatsApp business account ID."),
    ])
    .optional(),
  webhookVerifyToken: z.string().trim().max(256).optional(),
  appSecret: z.string().trim().max(256).optional(),
});

export type GmailCredentials = z.infer<typeof gmailCredentialSchema>;
export type Microsoft365Credentials = z.infer<typeof microsoft365CredentialSchema>;
export type WhatsAppCredentials = z.infer<typeof whatsappCredentialSchema>;

export type EngageCredentials =
  | GmailCredentials
  | Microsoft365Credentials
  | WhatsAppCredentials;

type EncryptedBlob = {
  v: 1;
  iv: string;
  tag: string;
  body: string;
  updatedAt: string;
};

type VaultSlot = EncryptedBlob | "disabled";

const SAFE_SLOT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CONTROL_CHAR_RE = /[\r\n\t\x00-\x1F\x7F]/;

/**
 * Collision-free per-client suffix using UTF-8 uppercase hex encoding.
 * Example: "capuf" -> "6361707566", "a-b" -> "612D62", "ab" -> "6162".
 */
export function clientHexSuffix(clientId: string): string {
  const clean = clientId.trim();
  if (!clean) throw new Error("Client ID is required.");
  return Buffer.from(clean, "utf8").toString("hex").toUpperCase();
}

export function envPrefixForClient(
  clientId: string,
  provider: EngageProvider,
): string {
  const hex = clientHexSuffix(clientId);
  const tag =
    provider === "microsoft365"
      ? "M365"
      : provider === "whatsapp"
        ? "WHATSAPP"
        : "GMAIL";
  return `MARVOZ_ENGAGE_${hex}_${tag}`;
}

export function requiredEnvVarsForProvider(
  clientId: string,
  provider: EngageProvider,
): string[] {
  const prefix = envPrefixForClient(clientId, provider);
  if (provider === "gmail") {
    return [
      `${prefix}_CLIENT_ID`,
      `${prefix}_CLIENT_SECRET`,
      `${prefix}_REFRESH_TOKEN`,
    ];
  }
  if (provider === "microsoft365") {
    return [
      `${prefix}_TENANT_ID`,
      `${prefix}_CLIENT_ID`,
      `${prefix}_CLIENT_SECRET`,
      `${prefix}_REFRESH_TOKEN`,
    ];
  }
  return [`${prefix}_ACCESS_TOKEN`, `${prefix}_PHONE_NUMBER_ID`];
}

function normalizeSlot(mailboxId?: string): string {
  if (!mailboxId) return "";
  const trimmed = mailboxId.trim();
  if (!trimmed) return "";
  if (!SAFE_SLOT_RE.test(trimmed)) {
    throw new Error("Invalid mailbox credential slot identifier.");
  }
  return trimmed;
}

function vaultSettingKey(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): string {
  const hex = clientHexSuffix(clientId);
  const slot = normalizeSlot(mailboxId);
  return slot
    ? `gtm:engage:vault:${hex}:${provider}:${slot}`
    : `gtm:engage:vault:${hex}:${provider}`;
}

function deriveKey(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): Buffer {
  const secret = process.env.MARVOZ_SECRET || "";
  if (secret.length < 32) {
    throw new Error(
      "Configure MARVOZ_SECRET with at least 32 random characters before storing or reading encrypted engagement credentials.",
    );
  }
  const hex = clientHexSuffix(clientId);
  const slot = normalizeSlot(mailboxId);
  const salt = `marvoz-gtm-engage-${hex}-${provider}${slot ? `-${slot}` : ""}-v1`;
  return Buffer.from(
    hkdfSync("sha256", secret, salt, "engage-credential-vault", 32),
  );
}

function assertNoControlChars(record: Record<string, unknown>): void {
  for (const value of Object.values(record)) {
    if (typeof value === "string" && CONTROL_CHAR_RE.test(value)) {
      throw new Error("Credential values must not contain control characters.");
    }
  }
}

export function validateCredentials(
  provider: "gmail",
  raw: unknown,
): GmailCredentials;
export function validateCredentials(
  provider: "microsoft365",
  raw: unknown,
): Microsoft365Credentials;
export function validateCredentials(
  provider: "whatsapp",
  raw: unknown,
): WhatsAppCredentials;
export function validateCredentials(
  provider: EngageProvider,
  raw: unknown,
): EngageCredentials;
export function validateCredentials(
  provider: EngageProvider,
  raw: unknown,
): EngageCredentials {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Credential payload must be an object.");
  }
  assertNoControlChars(raw as Record<string, unknown>);
  const schema =
    provider === "gmail"
      ? gmailCredentialSchema
      : provider === "microsoft365"
        ? microsoft365CredentialSchema
        : whatsappCredentialSchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ||
        "Invalid credentials for " + provider + ".",
    );
  }
  return parsed.data;
}

export function saveClientProviderCredentials(
  clientId: string,
  provider: EngageProvider,
  credentials: unknown | null,
  mailboxId?: string,
): void {
  const key = vaultSettingKey(clientId, provider, mailboxId);
  if (credentials === null) {
    saveSetting(key, "disabled" satisfies VaultSlot);
    return;
  }
  const clean = validateCredentials(provider, credentials);
  const encKey = deriveKey(clientId, provider, mailboxId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encKey, iv);
  const plaintext = JSON.stringify(clean);
  const body = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const blob: EncryptedBlob = {
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    body: body.toString("base64"),
    updatedAt: new Date().toISOString(),
  };
  saveSetting(key, blob);
}

function decryptVaultSlot(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): { state: "ok"; creds: EngageCredentials } | { state: "missing" | "disabled" | "unreadable" } {
  const key = vaultSettingKey(clientId, provider, mailboxId);
  const stored = setting<VaultSlot>(key);
  if (!stored) return { state: "missing" };
  if (stored === "disabled") return { state: "disabled" };
  if (
    typeof stored !== "object" ||
    stored.v !== 1 ||
    typeof stored.iv !== "string" ||
    typeof stored.tag !== "string" ||
    typeof stored.body !== "string"
  ) {
    return { state: "unreadable" };
  }
  try {
    const encKey = deriveKey(clientId, provider, mailboxId);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encKey,
      Buffer.from(stored.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
    const json = Buffer.concat([
      decipher.update(Buffer.from(stored.body, "base64")),
      decipher.final(),
    ]).toString("utf8");
    const parsed = validateCredentials(provider, JSON.parse(json));
    return { state: "ok", creds: parsed };
  } catch {
    return { state: "unreadable" };
  }
}

function readEnvCredentials(
  clientId: string,
  provider: EngageProvider,
): EngageCredentials | null {
  const prefix = envPrefixForClient(clientId, provider);
  const get = (suffix: string) => process.env[`${prefix}_${suffix}`]?.trim() || "";
  if (provider === "gmail") {
    const clientIdVal = get("CLIENT_ID");
    const clientSecret = get("CLIENT_SECRET");
    const refreshToken = get("REFRESH_TOKEN");
    if (!clientIdVal || !clientSecret || !refreshToken) return null;
    try {
      return validateCredentials("gmail", {
        clientId: clientIdVal,
        clientSecret,
        refreshToken,
        senderEmail: get("SENDER_EMAIL") || undefined,
      });
    } catch {
      return null;
    }
  }
  if (provider === "microsoft365") {
    const tenantId = get("TENANT_ID");
    const clientIdVal = get("CLIENT_ID");
    const clientSecret = get("CLIENT_SECRET");
    const refreshToken = get("REFRESH_TOKEN");
    if (!tenantId || !clientIdVal || !clientSecret || !refreshToken) return null;
    try {
      return validateCredentials("microsoft365", {
        tenantId,
        clientId: clientIdVal,
        clientSecret,
        refreshToken,
        senderEmail: get("SENDER_EMAIL") || undefined,
      });
    } catch {
      return null;
    }
  }
  const accessToken = get("ACCESS_TOKEN");
  const phoneNumberId = get("PHONE_NUMBER_ID");
  if (!accessToken || !phoneNumberId) return null;
  try {
    return validateCredentials("whatsapp", {
      accessToken,
      phoneNumberId,
      businessAccountId: get("BUSINESS_ACCOUNT_ID") || undefined,
      webhookVerifyToken: get("WEBHOOK_VERIFY_TOKEN") || undefined,
      appSecret: get("APP_SECRET") || undefined,
    });
  } catch {
    return null;
  }
}

export function resolveProviderCredentials(
  clientId: string,
  provider: "gmail",
  mailboxId?: string,
): { source: "mailbox_vault" | "client_vault" | "env"; credentials: GmailCredentials } | null;
export function resolveProviderCredentials(
  clientId: string,
  provider: "microsoft365",
  mailboxId?: string,
): { source: "mailbox_vault" | "client_vault" | "env"; credentials: Microsoft365Credentials } | null;
export function resolveProviderCredentials(
  clientId: string,
  provider: "whatsapp",
  mailboxId?: string,
): { source: "mailbox_vault" | "client_vault" | "env"; credentials: WhatsAppCredentials } | null;
export function resolveProviderCredentials(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): { source: "mailbox_vault" | "client_vault" | "env"; credentials: EngageCredentials } | null;
export function resolveProviderCredentials(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): { source: "mailbox_vault" | "client_vault" | "env"; credentials: EngageCredentials } | null {
  if (mailboxId) {
    const slot = decryptVaultSlot(clientId, provider, mailboxId);
    if (slot.state === "disabled") return null;
    if (slot.state === "unreadable") return null;
    if (slot.state === "ok") {
      return { source: "mailbox_vault", credentials: slot.creds };
    }
  }
  const clientSlot = decryptVaultSlot(clientId, provider);
  if (clientSlot.state === "disabled") return null;
  if (clientSlot.state === "unreadable") return null;
  if (clientSlot.state === "ok") {
    return { source: "client_vault", credentials: clientSlot.creds };
  }
  const envCreds = readEnvCredentials(clientId, provider);
  if (envCreds) {
    return { source: "env", credentials: envCreds };
  }
  return null;
}

export type CredentialStatusSummary = {
  provider: EngageProvider;
  configured: boolean;
  source:
    | "mailbox_vault"
    | "client_vault"
    | "env"
    | "disabled"
    | "unreadable"
    | "missing";
  envPrefix: string;
  requiredEnvVars: string[];
  configuredFields: string[];
};

export function getCredentialStatus(
  clientId: string,
  provider: EngageProvider,
  mailboxId?: string,
): CredentialStatusSummary {
  const envPrefix = envPrefixForClient(clientId, provider);
  const requiredEnvVars = requiredEnvVarsForProvider(clientId, provider);

  if (mailboxId) {
    const slot = decryptVaultSlot(clientId, provider, mailboxId);
    if (slot.state === "ok") {
      return {
        provider,
        configured: true,
        source: "mailbox_vault",
        envPrefix,
        requiredEnvVars,
        configuredFields: Object.keys(slot.creds).filter((k) =>
          Boolean((slot.creds as Record<string, unknown>)[k]),
        ),
      };
    }
    if (slot.state === "disabled" || slot.state === "unreadable") {
      return {
        provider,
        configured: false,
        source: slot.state,
        envPrefix,
        requiredEnvVars,
        configuredFields: [],
      };
    }
  }

  const clientSlot = decryptVaultSlot(clientId, provider);
  if (clientSlot.state === "ok") {
    return {
      provider,
      configured: true,
      source: "client_vault",
      envPrefix,
      requiredEnvVars,
      configuredFields: Object.keys(clientSlot.creds).filter((k) =>
        Boolean((clientSlot.creds as Record<string, unknown>)[k]),
      ),
    };
  }
  if (clientSlot.state === "disabled" || clientSlot.state === "unreadable") {
    return {
      provider,
      configured: false,
      source: clientSlot.state,
      envPrefix,
      requiredEnvVars,
      configuredFields: [],
    };
  }

  const envCreds = readEnvCredentials(clientId, provider);
  if (envCreds) {
    return {
      provider,
      configured: true,
      source: "env",
      envPrefix,
      requiredEnvVars,
      configuredFields: Object.keys(envCreds).filter((k) =>
        Boolean((envCreds as Record<string, unknown>)[k]),
      ),
    };
  }

  return {
    provider,
    configured: false,
    source: "missing",
    envPrefix,
    requiredEnvVars,
    configuredFields: [],
  };
}

/**
 * Strips tokens, secrets, authorization headers, and raw credential patterns
 * from error messages so secrets can never leak into logs, items, or HTTP responses.
 */
export function redactSecrets(input: string): string {
  return String(input || "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(access_token|refresh_token|client_secret|app_secret|authorization|x-api-key|password|secret)\b\s*[:=]\s*["']?[^\s"',;}&]+["']?/gi,
      "$1=[REDACTED]",
    )
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]")
    .replace(/\bEAA[A-Za-z0-9]{20,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\bya29\.[A-Za-z0-9._-]{16,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\b1\/\/[A-Za-z0-9._-]{16,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}
