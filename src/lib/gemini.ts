import { reserveCall } from "./sales/meter";
import { GoogleGenAI, type GenerateContentConfig } from "@google/genai";
import { randomUUID } from "node:crypto";
import { estimateCostUsd, getAiConfig, recordAiUsage, reserve, safeModel } from "./aiConfig";
import { geminiKey, validKey } from "./vault";

export class AiUnavailable extends Error {}
export async function generate(
  prompt: string,
  options: {
    config?: GenerateContentConfig;
    key?: string;
    model?: string;
    timeout?: number;
    search?: boolean;
    images?: Buffer[];
  } = {},
) {
  const key = options.key ?? geminiKey();
  if (!validKey(key)) throw new AiUnavailable("Set a valid Gemini key in the admin dashboard.");
  const config = await getAiConfig();
  const models = options.model ? [options.model] : [...new Set([config.activeModel, config.fallbackModel])];
  const ai = new GoogleGenAI({ apiKey: key });
  for (const model of models) {
    if (!safeModel(model)) throw new AiUnavailable("Invalid model ID.");
    const reservation = randomUUID();
    const maxOutputTokens = options.config?.maxOutputTokens || 2048;
    const cost =
      estimateCostUsd(
        model,
        Buffer.byteLength(prompt) + 2048 + (options.images?.length || 0) * 4096,
        maxOutputTokens,
      ) + (options.search ? 0.014 * 6 : 0);
    let finish;
    try {
      finish = reserveCall(
        "gemini",
        cost,
        Buffer.byteLength(prompt) + maxOutputTokens + (options.images?.length || 0) * 4096,
      );
    } catch {
      throw new AiUnavailable("Research allowance reached.");
    }
    if (!reserve(reservation, cost)) {
      finish?.("limited", 0, 0);
      if (model !== models.at(-1)) continue;
      throw new AiUnavailable("Insufficient local AI budget. Increase the budget or reset usage.");
    }
    const timeout = options.timeout || 20000;
    try {
      const response = await ai.models.generateContent({
        model,
        contents: options.images?.length
          ? [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  ...options.images.map((buffer) => ({
                    inlineData: { mimeType: "image/jpeg", data: buffer.toString("base64") },
                  })),
                ],
              },
            ]
          : prompt,
        config: {
          maxOutputTokens,
          ...options.config,
          ...(options.search ? { tools: [{ googleSearch: {} }] } : {}),
          abortSignal: AbortSignal.timeout(timeout),
          httpOptions: { timeout, retryOptions: { attempts: 1 } },
        },
      });
      const meta = response.usageMetadata;
      const input = meta?.promptTokenCount ?? Math.ceil(prompt.length / 4);
      const output = meta?.totalTokenCount
        ? Math.max(0, meta.totalTokenCount - input)
        : (meta?.candidatesTokenCount ?? Math.ceil((response.text || "").length / 4));
      await recordAiUsage({
        reservation,
        model,
        inputTokens: input,
        outputTokens: output,
        status: "ok",
        searchQueries: options.search
          ? Math.max(1, response.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length || 0)
          : 0,
      });
      finish?.(
        "ok",
        estimateCostUsd(model, input, output) +
          (options.search
            ? Math.max(1, response.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length || 0) * 0.014
            : 0),
        input + output,
      );
      return { response, model };
    } catch (e) {
      finish?.("failed", 0, 0);
      const msg = String(e);
      const depleted = /402|429|RESOURCE_EXHAUSTED/i.test(msg);
      await recordAiUsage({
        reservation,
        model,
        inputTokens: 0,
        outputTokens: 0,
        status: depleted ? "depleted" : "error",
      });
      if (depleted) throw new AiUnavailable("Gemini quota or rate limit reached.");
      if (/401|403|API_KEY_INVALID|key not valid/i.test(msg))
        throw new AiUnavailable("Gemini rejected the key. Check API access.");
    }
  }
  throw new AiUnavailable("Gemini did not respond. Check the model and try again.");
}
