import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from "node:crypto";
import { digest, saveSetting, setting } from "./db";

// This credential appeared in an old template. Refuse to use it even if left in a deployment.
const retired = "6333a225ef28f41560161144b011674ff30e5cb9fbc0ed228efb12e8925c8b95";
export function validKey(value: string) {
  return /^[A-Za-z0-9._-]{20,256}$/.test(value) && digest(value) !== retired;
}
const envNames = {
  serpapi: "SERPAPI_API_KEY",
  gemini: "GEMINI_API_KEY",
  firecrawl: "FIRECRAWL_API_KEY",
  exa: "EXA_API_KEY",
} as const;
type Provider = keyof typeof envNames;
function encryptionKey(provider: Provider) {
  const secret = process.env.MARVOZ_SECRET || "";
  if (secret.length < 32) throw Error("Configure MARVOZ_SECRET with at least 32 random characters.");
  return Buffer.from(hkdfSync("sha256", secret, "marvoz-" + provider + "-v1", "dashboard-key", 32));
}
type Secret = { iv: string; tag: string; body: string } | "disabled";
export function storeKey(value: string | null, provider: Provider = "gemini") {
  if (!value) return saveSetting(provider, "disabled");
  if (!validKey(value)) throw Error("Use a new API key. This key is invalid or retired.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(provider), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  saveSetting(provider, {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    body: body.toString("base64"),
  });
}
export const geminiKey = () => providerKey("gemini");
export function providerKey(provider: Provider) {
  const stored = setting<Secret>(provider);
  if (stored === "disabled") return "";
  const env = process.env[envNames[provider]]?.trim() || "";
  if (!stored) return validKey(env) ? env : "";
  try {
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey(provider), Buffer.from(stored.iv, "base64"));
    cipher.setAuthTag(Buffer.from(stored.tag, "base64"));
    const key = Buffer.concat([cipher.update(Buffer.from(stored.body, "base64")), cipher.final()]).toString(
      "utf8",
    );
    return validKey(key) ? key : "";
  } catch {
    return "";
  }
}
export function keyStatus(provider: Provider = "gemini") {
  const settingValue = setting<Secret>(provider);
  if (settingValue === "disabled") return "disabled";
  if (settingValue) return providerKey(provider) ? "encrypted" : "unreadable";
  return providerKey(provider) ? "environment" : process.env[envNames[provider]] ? "invalid" : "missing";
}
