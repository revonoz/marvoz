import fs from "fs/promises";
import path from "path";
import type { AiModelConfig, GeminiModelOption } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const AI_CONFIG_FILE = path.join(DATA_DIR, "ai-config.json");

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

let writeLock: Promise<void> = Promise.resolve();

function getDefaultConfig(): AiModelConfig {
  return {
    activeModel: process.env.GEMINI_MODEL?.trim() || DEFAULT_PRO_MODEL,
    fallbackModel: DEFAULT_FALLBACK_MODEL,
    creditBudgetUsd: 10,
    estimatedSpentUsd: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalAiCalls: 0,
    lastStatus: process.env.GEMINI_API_KEY?.trim() ? "ok" : "unconfigured",
  };
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const m = model.toLowerCase();
  let inPerM = 0.3;
  let outPerM = 2.5;
  if (m.includes("pro")) {
    inPerM = 1.25;
    outPerM = 10.0;
  } else if (m.includes("flash-lite") || m.includes("lite")) {
    inPerM = 0.1;
    outPerM = 0.4;
  }
  const cost = (Math.max(0, inputTokens) / 1_000_000) * inPerM + (Math.max(0, outputTokens) / 1_000_000) * outPerM;
  return Number(cost.toFixed(6));
}

async function ensureConfigFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(AI_CONFIG_FILE);
  } catch {
    await fs.writeFile(AI_CONFIG_FILE, JSON.stringify(getDefaultConfig(), null, 2), "utf8");
  }
}

async function readConfigRaw(): Promise<AiModelConfig> {
  await ensureConfigFile();
  try {
    const raw = await fs.readFile(AI_CONFIG_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<AiModelConfig>;
    const def = getDefaultConfig();
    const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const rawStatus = parsed.lastStatus || def.lastStatus;
    const normalizedStatus = rawStatus === "unconfigured" && hasKey ? "ok" : rawStatus;

    return {
      activeModel: parsed.activeModel?.trim() || def.activeModel,
      fallbackModel: parsed.fallbackModel?.trim() || def.fallbackModel,
      creditBudgetUsd:
        typeof parsed.creditBudgetUsd === "number" && Number.isFinite(parsed.creditBudgetUsd) && parsed.creditBudgetUsd >= 0
          ? parsed.creditBudgetUsd
          : def.creditBudgetUsd,
      estimatedSpentUsd:
        typeof parsed.estimatedSpentUsd === "number" && Number.isFinite(parsed.estimatedSpentUsd) && parsed.estimatedSpentUsd >= 0
          ? parsed.estimatedSpentUsd
          : 0,
      totalInputTokens: typeof parsed.totalInputTokens === "number" ? parsed.totalInputTokens : 0,
      totalOutputTokens: typeof parsed.totalOutputTokens === "number" ? parsed.totalOutputTokens : 0,
      totalAiCalls: typeof parsed.totalAiCalls === "number" ? parsed.totalAiCalls : 0,
      lastStatus: normalizedStatus,
      lastError: normalizedStatus === "ok" ? undefined : parsed.lastError,
      lastUpdatedAt: parsed.lastUpdatedAt,
    };
  } catch {
    return getDefaultConfig();
  }
}

async function writeConfigRaw(cfg: AiModelConfig): Promise<void> {
  await ensureConfigFile();
  const tmpPath = `${AI_CONFIG_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(cfg, null, 2), "utf8");
  await fs.rename(tmpPath, AI_CONFIG_FILE);
}

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  let result!: T;
  let caught: unknown;
  let hasError = false;
  const next = writeLock.then(async () => {
    try {
      result = await fn();
    } catch (err) {
      hasError = true;
      caught = err;
    }
  });
  writeLock = next.catch(() => {});
  return next.then(() => {
    if (hasError) throw caught;
    return result;
  });
}

export async function getAiConfig(): Promise<AiModelConfig> {
  return readConfigRaw();
}

export async function updateAiConfig(patch: {
  activeModel?: string;
  fallbackModel?: string;
  creditBudgetUsd?: number;
  resetUsage?: boolean;
}): Promise<AiModelConfig> {
  return withLock(async () => {
    const current = await readConfigRaw();
    const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const modelChanged = patch.activeModel !== undefined || patch.fallbackModel !== undefined;
    const clearErrorState = Boolean(patch.resetUsage || modelChanged);

    const updated: AiModelConfig = {
      ...current,
      activeModel: patch.activeModel !== undefined ? patch.activeModel.trim() || current.activeModel : current.activeModel,
      fallbackModel:
        patch.fallbackModel !== undefined ? patch.fallbackModel.trim() || current.fallbackModel : current.fallbackModel,
      creditBudgetUsd:
        typeof patch.creditBudgetUsd === "number" && Number.isFinite(patch.creditBudgetUsd) && patch.creditBudgetUsd >= 0
          ? Number(patch.creditBudgetUsd.toFixed(2))
          : current.creditBudgetUsd,
      estimatedSpentUsd: patch.resetUsage ? 0 : current.estimatedSpentUsd,
      totalInputTokens: patch.resetUsage ? 0 : current.totalInputTokens,
      totalOutputTokens: patch.resetUsage ? 0 : current.totalOutputTokens,
      totalAiCalls: patch.resetUsage ? 0 : current.totalAiCalls,
      lastStatus: clearErrorState ? (hasKey ? "ok" : "unconfigured") : current.lastStatus,
      lastError: clearErrorState ? undefined : current.lastError,
      lastUpdatedAt: new Date().toISOString(),
    };
    await writeConfigRaw(updated);
    return updated;
  });
}

export async function recordAiUsage(entry: {
  model: string;
  inputTokens: number;
  outputTokens: number;
  status: "ok" | "depleted" | "error";
  error?: string;
}): Promise<AiModelConfig> {
  return withLock(async () => {
    const current = await readConfigRaw();
    const cost = entry.status === "ok" ? estimateCostUsd(entry.model, entry.inputTokens, entry.outputTokens) : 0;
    const updated: AiModelConfig = {
      ...current,
      estimatedSpentUsd: Number((current.estimatedSpentUsd + cost).toFixed(6)),
      totalInputTokens: current.totalInputTokens + Math.max(0, entry.inputTokens),
      totalOutputTokens: current.totalOutputTokens + Math.max(0, entry.outputTokens),
      totalAiCalls: current.totalAiCalls + (entry.status === "ok" ? 1 : 0),
      lastStatus: entry.status,
      lastError: entry.error ? entry.error.slice(0, 220) : undefined,
      lastUpdatedAt: new Date().toISOString(),
    };
    await writeConfigRaw(updated);
    return updated;
  });
}

export function computeCreditsLeftUsd(config: AiModelConfig): number {
  return Number(Math.max(0, config.creditBudgetUsd - config.estimatedSpentUsd).toFixed(4));
}

export async function listAvailableGeminiModels(): Promise<GeminiModelOption[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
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
          m.supportedGenerationMethods.includes("generateContent")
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
