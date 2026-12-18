import { z } from "zod";
import { checkRateLimit, getStaffRole } from "@/lib/auth";
import {
  computeCreditsLeftUsd,
  getAiConfig,
  listAvailableGeminiModels,
  safeModel,
  updateAiConfig,
} from "@/lib/aiConfig";
import { testApolloKey, testHunterKey } from "@/lib/emailWaterfall";
import { testSerpApi } from "@/lib/serpApi";
import { scrapePage } from "@/lib/siteCrawl";
import {
  enrichmentProviders,
  requestSearch,
  SearchError,
} from "@/lib/webSearch";
import {
  providerKey,
  geminiKey,
  keyStatus,
  storeKey,
  validKey,
} from "@/lib/vault";
import { generate, AiUnavailable } from "@/lib/gemini";

const searchAction = z
  .object({
    action: z.enum(["save", "test"]),
    apiKey: z.string().trim().refine(validKey).optional(),
  })
  .strict();
const model = z.string().trim().refine(safeModel);
const form = z
  .object({
    activeModel: model.optional(),
    fallbackModel: model.optional(),
    creditBudgetUsd: z.number().min(0).max(1000000).optional(),
    resetUsage: z.boolean().optional(),
    testConnection: z.boolean().optional(),
    apiKey: z.string().trim().refine(validKey).optional(),
    saveKey: z.boolean().optional(),
  })
  .strict();
const json = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function handle(request: Request) {
  const role = await getStaffRole(request);
  if (!role) return json({ error: "Admin access required." }, 401);
  if (role !== "admin")
    return json({ error: "Administrator access required." }, 403);
  try {
    const params = new URL(request.url).searchParams;
    if (params.has("provider")) {
      const parsed = z
        .enum(enrichmentProviders)
        .safeParse(params.get("provider"));
      if (!parsed.success)
        return json({ error: "Unknown enrichment provider." }, 400);
      const provider = parsed.data;
      if (request.method === "DELETE") storeKey(null, provider);
      if (request.method === "POST") {
        const form = searchAction.safeParse(
          await request.json().catch(() => null),
        );
        if (!form.success)
          return json({ error: "Check the API key format." }, 400);
        const { action, apiKey } = form.data;
        const key = apiKey || (action === "test" ? providerKey(provider) : "");
        if (!key) return json({ error: "Enter a key first." }, 400);
        if (!checkRateLimit("key-test-" + provider, 12, 60000).allowed)
          return json({ error: "Too many tests. Retry in a minute." }, 429);
        if (provider === "firecrawl")
          await scrapePage(key, "https://example.com/");
        else if (provider === "serpapi") await testSerpApi(key);
        else if (provider === "hunter") await testHunterKey(key);
        else if (provider === "apollo") await testApolloKey(key);
        else await requestSearch(key, "example.com", 1);
        if (action === "save") storeKey(key, provider);
      }
      return json({ ok: true, status: keyStatus(provider) });
    }
    let tested: string | undefined;
    if (request.method === "DELETE") {
      storeKey(null);
      await updateAiConfig({});
    } else if (request.method === "POST") {
      const result = form.safeParse(await request.json().catch(() => null));
      if (!result.success)
        return json(
          {
            error:
              "Check the model ID, budget and key. Retired keys are blocked.",
          },
          400,
        );
      const input = result.data;
      if (input.testConnection || input.saveKey) {
        if (input.saveKey && !input.apiKey)
          return json({ error: "Enter a new key first." }, 400);
        if (!checkRateLimit("key-test", 12, 60000).allowed)
          return json({ error: "Too many tests. Try again in a minute." }, 429);
        const { response, model } = await generate("Reply only with OK", {
          model: input.activeModel || (await getAiConfig()).activeModel,
          key: input.apiKey,
          config: { maxOutputTokens: 768 },
          timeout: 15000,
        });
        if (!response.text?.trim())
          return json(
            { error: "No response text. Try a different model." },
            422,
          );
        tested = model;
        if (input.saveKey) {
          storeKey(input.apiKey!);
          await updateAiConfig({ activeModel: model });
        }
      } else await updateAiConfig(input);
    }
    const config = await getAiConfig();
    return json({
      ok: true,
      model: tested,
      config,
      creditsLeftUsd: computeCreditsLeftUsd(config),
      apiKeyConfigured: !!geminiKey(),
      keyStatus: keyStatus(),
      searchKeys: {
        serpapi: keyStatus("serpapi"),
        firecrawl: keyStatus("firecrawl"),
        exa: keyStatus("exa"),
      },
      emailKeys: {
        hunter: keyStatus("hunter"),
        apollo: keyStatus("apollo"),
      },
      availableModels:
        request.method === "GET"
          ? await listAvailableGeminiModels()
          : undefined,
    });
  } catch (e) {
    return json(
      {
        ok: false,
        error:
          e instanceof SearchError || e instanceof AiUnavailable
            ? e.message
            : "Could not update AI settings. Check MARVOZ_SECRET and storage.",
      },
      400,
    );
  }
}
export { handle as GET, handle as POST, handle as DELETE };
