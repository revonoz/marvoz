import { saveSetting, setting, transaction } from "./db";
import { geminiKey } from "./vault";
import type { AiModelConfig, GeminiModelOption } from "./types";

export const safeModel = (id: string) => /^gemini-[a-z0-9.-]{1,55}$/.test(id);

export const DEFAULT_PRO_MODEL = "gemini-3.1-pro-preview";
export const DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash-lite";

export const CURATED_GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: "gemini-3.1-pro-preview",
    displayName: "Gemini 3.1 Pro (Preview)",
    description: "Top reasoning for niche B2B classification & ICP accuracy",
  },
  {
    id: "gemini-3.5-pro",
    displayName: "Gemini 3.5 Pro",
    description: "Flagship 3.x Pro tier (if enabled on your AI Studio key)",
  },
  {
    id: "gemini-3.5-flash",
    displayName: "Gemini 3.5 Flash",
    description: "Balanced speed and reasoning quality",
  },
  {
    id: "gemini-3.5-flash-lite",
    displayName: "Gemini 3.5 Flash-Lite",
    description: "Fastest & lowest-cost fallback model",
  },
];

function getDefaultConfig(): AiModelConfig {
  return {
    activeModel: safeModel(process.env.GEMINI_MODEL || "") ? process.env.GEMINI_MODEL! : DEFAULT_PRO_MODEL,
    fallbackModel: DEFAULT_FALLBACK_MODEL,
    creditBudgetUsd: 10,
    estimatedSpentUsd: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalAiCalls: 0,
    lastStatus: geminiKey() ? "ok" : "unconfigured",
  };
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const m = model.toLowerCase();
  // Standard estimates per million tokens. Custom model prices are conservative placeholders.
  // https://ai.google.dev/gemini-api/docs/pricing
  const [inPerM, outPerM] =
    m === "gemini-3.5-flash-lite"
      ? [0.3, 2.5]
      : m === "gemini-3.1-pro-preview"
        ? [2, 12]
        : m === "gemini-3.1-flash-lite"
          ? [0.25, 1.5]
          : [5, 30];
  const cost = (Math.max(0, inputTokens) / 1_000_000) * inPerM + (Math.max(0, outputTokens) / 1_000_000) * outPerM;
  return Number(cost.toFixed(6));
}

function readConfig(): AiModelConfig {
  const defaults = getDefaultConfig();
  const raw = setting<AiModelConfig>("config");
  if (!raw) return defaults;
  // Only include documented settings in the admin response.
  const config = { ...defaults };
  for (const k of [
    "creditBudgetUsd",
    "estimatedSpentUsd",
    "totalAiCalls",
    "totalInputTokens",
    "totalOutputTokens",
  ] as const)
    config[k] = Number.isFinite(raw[k]) && raw[k] >= 0 ? raw[k] : k === "creditBudgetUsd" ? 0 : defaults[k];
  config.activeModel = raw.activeModel;
  config.fallbackModel = raw.fallbackModel;
  config.lastStatus = raw.lastStatus;
  config.lastUpdatedAt = raw.lastUpdatedAt;
  config.lastError = raw.lastError;
  if (!safeModel(config.activeModel)) config.activeModel = defaults.activeModel;
  if (!safeModel(config.fallbackModel)) config.fallbackModel = defaults.fallbackModel;
  if (defaults.lastStatus === "unconfigured") config.lastStatus = "unconfigured";
  return config;
}
export async function getAiConfig() {
  return readConfig();
}
export async function updateAiConfig(patch: {
  activeModel?: string;
  fallbackModel?: string;
  creditBudgetUsd?: number;
  resetUsage?: boolean;
}) {
  return transaction(() => {
    const c = readConfig();
    if (patch.activeModel && safeModel(patch.activeModel)) c.activeModel = patch.activeModel;
    if (patch.fallbackModel && safeModel(patch.fallbackModel)) c.fallbackModel = patch.fallbackModel;
    if (
      typeof patch.creditBudgetUsd === "number" &&
      Number.isFinite(patch.creditBudgetUsd) &&
      patch.creditBudgetUsd >= 0
    )
      c.creditBudgetUsd = Number(patch.creditBudgetUsd.toFixed(2));
    if (patch.resetUsage) c.estimatedSpentUsd = c.totalInputTokens = c.totalOutputTokens = c.totalAiCalls = 0;
    c.lastStatus = geminiKey() ? "ok" : "unconfigured";
    delete c.lastError;
    c.lastUpdatedAt = new Date().toISOString();
    saveSetting("config", c);
    return c;
  });
}
export function reserve(id: string, cost: number) {
  return transaction((sql) => {
    sql.prepare("DELETE FROM reservations WHERE expires<=?").run(Date.now());
    const held = Number(sql.prepare("SELECT SUM(cost) AS total FROM reservations").get()?.total || 0);
    const c = readConfig();
    if (c.creditBudgetUsd - c.estimatedSpentUsd - held < cost) return false;
    sql.prepare("INSERT INTO reservations VALUES(?,?,?)").run(id, cost, Date.now() + 120000);
    return true;
  });
}
export async function recordAiUsage(entry: {
  model: string;
  inputTokens: number;
  outputTokens: number;
  status: "ok" | "depleted" | "error";
  error?: string;
  reservation?: string;
  searchQueries?: number;
}) {
  return transaction((sql) => {
    if (entry.reservation) sql.prepare("DELETE FROM reservations WHERE id=?").run(entry.reservation);
    const c = readConfig();
    c.totalInputTokens += entry.inputTokens;
    c.totalOutputTokens += entry.outputTokens;
    if (entry.status === "ok") {
      c.estimatedSpentUsd = Number(
        (
          c.estimatedSpentUsd +
          estimateCostUsd(entry.model, entry.inputTokens, entry.outputTokens) +
          (entry.searchQueries || 0) * 0.014
        ).toFixed(6),
      );
      c.totalAiCalls++;
    }
    c.lastStatus = entry.status;
    c.lastError =
      entry.status === "ok"
        ? undefined
        : entry.status === "depleted"
          ? "Provider quota reached."
          : "Model request failed. Check the key and model.";
    c.lastUpdatedAt = new Date().toISOString();
    saveSetting("config", c);
    return c;
  });
}

export function computeCreditsLeftUsd(config: AiModelConfig): number {
  return Number(Math.max(0, config.creditBudgetUsd - config.estimatedSpentUsd).toFixed(4));
}

export async function listAvailableGeminiModels(): Promise<GeminiModelOption[]> {
  const apiKey = geminiKey();
  if (!apiKey) return CURATED_GEMINI_MODELS;

  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return CURATED_GEMINI_MODELS;

    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const live: GeminiModelOption[] = (data.models || [])
      .filter(
        (m) =>
          m.name?.startsWith("models/gemini-") &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent"),
      )
      .map((m) => ({
        id: (m.name || "").replace(/^models\//, ""),
        displayName: m.displayName || (m.name || "").replace(/^models\//, ""),
        description: (m.description || "").slice(0, 120),
      }))
      .filter((m) => !m.id.includes("embedding") && !m.id.includes("imagen") && !m.id.includes("veo"));

    // Sort gemini-3*-pro* models first, then gemini-3*, then pro, then rest
    live.sort((a, b) => {
      const rank = (id: string) => {
        if (id.startsWith("gemini-3") && id.includes("pro")) return 0;
        if (id.startsWith("gemini-3")) return 1;
        if (id.includes("pro")) return 2;
        return 3;
      };
      const diff = rank(a.id) - rank(b.id);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    const seen = new Set(live.map((m) => m.id));
    const merged = [...live, ...CURATED_GEMINI_MODELS.filter((c) => !seen.has(c.id))];
    return merged.length > 0 ? merged : CURATED_GEMINI_MODELS;
  } catch {
    return CURATED_GEMINI_MODELS;
  }
}
