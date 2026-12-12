import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import {
  computeCreditsLeftUsd,
  getAiConfig,
  listAvailableGeminiModels,
  recordAiUsage,
  updateAiConfig,
} from "@/lib/aiConfig";
import { isAdminAuthenticated } from "@/lib/auth";

export async function GET(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 401 });
  }
  const [config, availableModels] = await Promise.all([getAiConfig(), listAvailableGeminiModels()]);
  return NextResponse.json({
    config,
    creditsLeftUsd: computeCreditsLeftUsd(config),
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    availableModels,
  });
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated(request))) {
    return NextResponse.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    const body = (await request.json()) as {
      activeModel?: string;
      fallbackModel?: string;
      creditBudgetUsd?: number;
      resetUsage?: boolean;
      testConnection?: boolean;
    };

    if (body.testConnection) {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return NextResponse.json({ ok: false, error: "GEMINI_API_KEY is not set in .env.local." }, { status: 400 });
      }
      const current = await getAiConfig();
      const modelToTest = body.activeModel?.trim() || current.activeModel;
      try {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: modelToTest,
          contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }],
        });
        const usageMeta = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } })
          .usageMetadata;
        const updated = await recordAiUsage({
          model: modelToTest,
          inputTokens: usageMeta?.promptTokenCount || 4,
          outputTokens: usageMeta?.candidatesTokenCount || 1,
          status: "ok",
        });
        return NextResponse.json({
          ok: true,
          model: modelToTest,
          config: updated,
          creditsLeftUsd: computeCreditsLeftUsd(updated),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const isDepleted =
          errMsg.includes("402") ||
          errMsg.toUpperCase().includes("RESOURCE_EXHAUSTED") ||
          errMsg.toLowerCase().includes("credits are depleted");
        const updated = await recordAiUsage({
          model: modelToTest,
          inputTokens: 0,
          outputTokens: 0,
          status: isDepleted ? "depleted" : "error",
          error: errMsg,
        });
        return NextResponse.json({
          ok: false,
          error: errMsg.slice(0, 220),
          config: updated,
          creditsLeftUsd: computeCreditsLeftUsd(updated),
        });
      }
    }

    const config = await updateAiConfig({
      activeModel: typeof body.activeModel === "string" ? body.activeModel : undefined,
      fallbackModel: typeof body.fallbackModel === "string" ? body.fallbackModel : undefined,
      creditBudgetUsd:
        typeof body.creditBudgetUsd === "number" && Number.isFinite(body.creditBudgetUsd)
          ? body.creditBudgetUsd
          : undefined,
      resetUsage: Boolean(body.resetUsage),
    });

    return NextResponse.json({
      config,
      creditsLeftUsd: computeCreditsLeftUsd(config),
    });
  } catch {
    return NextResponse.json({ error: "Failed to save AI configuration." }, { status: 500 });
  }
}
