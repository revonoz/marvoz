import { GoogleGenAI } from "@google/genai";
import { getAiConfig, recordAiUsage } from "../aiConfig";
import type {
  ResolvedTarget,
  SocialFootprintResult,
  SocialProfile,
  WebResearchNewsItem,
  WebResearchResult,
  WebResearchSource,
} from "../types";

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractHandleFromUrl(platform: SocialProfile["platform"], urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (platform === "LinkedIn") {
      return (parts[1] || parts[0] || "").toLowerCase();
    }
    if (platform === "YouTube") {
      const first = parts[0] || "";
      return (first.startsWith("@") ? first.slice(1) : parts[1] || first).toLowerCase();
    }
    return (parts[0] || "").toLowerCase();
  } catch {
    return "";
  }
}

const VALID_PLATFORMS = new Set<SocialProfile["platform"]>([
  "LinkedIn",
  "X / Twitter",
  "YouTube",
  "GitHub",
  "Instagram",
  "Facebook",
]);

function normalizePlatform(raw: string): SocialProfile["platform"] | null {
  const lower = raw.toLowerCase().trim();
  if (lower.includes("linkedin")) return "LinkedIn";
  if (lower.includes("twitter") || lower === "x" || lower.includes("x /")) return "X / Twitter";
  if (lower.includes("youtube")) return "YouTube";
  if (lower.includes("github")) return "GitHub";
  if (lower.includes("instagram")) return "Instagram";
  if (lower.includes("facebook")) return "Facebook";
  return VALID_PLATFORMS.has(raw as SocialProfile["platform"]) ? (raw as SocialProfile["platform"]) : null;
}

export function mergeDiscoveredSocialProfiles(
  social: SocialFootprintResult,
  webResearch?: WebResearchResult
): SocialFootprintResult {
  if (!webResearch) return social;

  const discovered = new Map<SocialProfile["platform"], string>();
  for (const item of webResearch.discoveredSocialUrls || []) {
    if (item?.url && /^https?:\/\//i.test(item.url) && !discovered.has(item.platform)) {
      discovered.set(item.platform, item.url.replace(/\/$/, ""));
    }
  }
  if (
    webResearch.linkedin?.profileUrl &&
    /^https?:\/\//i.test(webResearch.linkedin.profileUrl) &&
    !discovered.has("LinkedIn")
  ) {
    discovered.set("LinkedIn", webResearch.linkedin.profileUrl.replace(/\/$/, ""));
  }

  if (discovered.size === 0) return social;

  let addedLinkedInFromWeb = false;
  const profiles: SocialProfile[] = social.profiles.map((p) => {
    if (p.status !== "missing") return p;
    const foundUrl = discovered.get(p.platform);
    if (!foundUrl) return p;
    if (p.platform === "LinkedIn") addedLinkedInFromWeb = true;
    return {
      platform: p.platform,
      url: foundUrl,
      handle: extractHandleFromUrl(p.platform, foundUrl),
      status: "verified",
      statusCode: 200,
      note: "Discovered via AI Web Search (not linked on homepage)",
    };
  });

  const activeProfiles = profiles.filter((p) => p.status !== "missing");
  const detectedCount = activeProfiles.length;
  const hasLinkedIn = activeProfiles.some((p) => p.platform === "LinkedIn");

  const normalizedHandles = activeProfiles
    .map((p) => p.handle.replace(/[^a-z0-9]/g, ""))
    .filter((h) => h.length >= 2);
  let handleConsistency: SocialFootprintResult["handleConsistency"] = "insufficient_data";
  if (normalizedHandles.length >= 2) {
    const unique = new Set(normalizedHandles);
    handleConsistency = unique.size === 1 ? "consistent" : "mixed";
  }

  const notes = [...social.notes];
  if (addedLinkedInFromWeb) {
    notes.push("Official LinkedIn profile discovered via AI Web Search (missing from homepage links).");
  }

  return {
    profiles,
    detectedCount,
    hasLinkedIn,
    handleConsistency,
    notes,
  };
}

function emptyResult(reason: string): WebResearchResult {
  return {
    available: false,
    reason,
    companyOverview: "",
    linkedin: {
      activitySummary: "",
      recentPostsOrThemes: [],
    },
    discoveredSocialUrls: [],
    recentNews: [],
    thirdPartyMentions: [],
    searchQueriesUsed: [],
    sources: [],
  };
}

export async function analyzeWebResearch(target: ResolvedTarget): Promise<WebResearchResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return emptyResult("GEMINI_API_KEY not configured.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const aiConfig = await getAiConfig();
  let usedModel = aiConfig.activeModel;

  const prompt = `Research the B2B company "${target.companyName}" (website: ${target.domain}) using Google Search.
Find real, verifiable online information:
1. Official company overview, founded year, headquarters, leadership/founders, funding or team scale.
2. Official LinkedIn company page URL, follower estimate (if shown), activity summary, and recent LinkedIn posts/content themes.
3. Other official social media profile URLs (X / Twitter, YouTube, GitHub, Instagram, Facebook).
4. Up to 5 recent news items, product launches, partnerships, or press mentions (with date, source, summary, URL if available).
5. Up to 6 third-party mentions or directory/review profiles (Crunchbase, G2, Clutch, Glassdoor, Wikipedia, press).

CRITICAL: Return ONLY a raw JSON object matching this exact structure (no markdown commentary, no fixes/recommendations):
{
  "companyOverview": "2-3 factual sentences about what they do",
  "foundedYear": "YYYY or empty string",
  "headquarters": "City, Country or empty string",
  "leadership": ["Name - Role"],
  "fundingOrScale": "e.g. Bootstrapped / Series A / ~50 employees or empty string",
  "linkedin": {
    "profileUrl": "https://www.linkedin.com/company/... or empty string",
    "followerEstimate": "e.g. ~1,200 followers or empty string",
    "activitySummary": "Short summary of LinkedIn presence & activity",
    "recentPostsOrThemes": ["Theme or recent post summary"]
  },
  "discoveredSocialUrls": [
    { "platform": "LinkedIn|X / Twitter|YouTube|GitHub|Instagram|Facebook", "url": "https://..." }
  ],
  "recentNews": [
    { "title": "Headline", "date": "YYYY-MM or year", "source": "Publication", "summary": "1 sentence", "url": "https://..." }
  ],
  "thirdPartyMentions": ["Source: concise factual note"]
}`;

  try {
    let response;
    try {
      response = await withTimeout(
        ai.models.generateContent({
          model: usedModel,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            maxOutputTokens: 2048,
          },
        }),
        25_000,
        usedModel
      );
    } catch (primaryErr) {
      if (aiConfig.fallbackModel && aiConfig.fallbackModel !== usedModel) {
        console.warn(
          `Web research primary model ${usedModel} failed (${primaryErr instanceof Error ? primaryErr.message : String(primaryErr)}), retrying with ${aiConfig.fallbackModel}`
        );
        usedModel = aiConfig.fallbackModel;
        response = await withTimeout(
          ai.models.generateContent({
            model: usedModel,
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
              maxOutputTokens: 2048,
            },
          }),
          20_000,
          usedModel
        );
      } else {
        throw primaryErr;
      }
    }

    const usageMeta = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } })
      .usageMetadata;
    await recordAiUsage({
      model: usedModel,
      inputTokens: usageMeta?.promptTokenCount || Math.round(prompt.length / 4),
      outputTokens: usageMeta?.candidatesTokenCount || Math.round((response.text || "").length / 4),
      status: "ok",
    }).catch(() => {});

    // Extract verified grounding metadata sources & queries
    const groundingMeta = response.candidates?.[0]?.groundingMetadata;
    const rawChunks = groundingMeta?.groundingChunks || [];
    const seenUrls = new Set<string>();
    const sources: WebResearchSource[] = [];
    for (const chunk of rawChunks) {
      const uri = chunk.web?.uri?.trim();
      if (!uri || !/^https?:\/\//i.test(uri) || seenUrls.has(uri)) continue;
      seenUrls.add(uri);
      sources.push({
        title: chunk.web?.title?.trim() || new URL(uri).hostname,
        url: uri,
      });
      if (sources.length >= 12) break;
    }
    const searchQueriesUsed = Array.isArray(groundingMeta?.webSearchQueries)
      ? groundingMeta.webSearchQueries.filter((q): q is string => typeof q === "string" && q.trim().length > 0).slice(0, 6)
      : [];

    const parsed = extractJsonObject(response.text || "") || {};
    const rawLi = (parsed.linkedin && typeof parsed.linkedin === "object"
      ? parsed.linkedin
      : {}) as Record<string, unknown>;

    const discoveredSocialUrls: Array<{ platform: SocialProfile["platform"]; url: string }> = [];
    if (Array.isArray(parsed.discoveredSocialUrls)) {
      for (const item of parsed.discoveredSocialUrls) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const platform = typeof rec.platform === "string" ? normalizePlatform(rec.platform) : null;
        const url = typeof rec.url === "string" ? rec.url.trim() : "";
        if (platform && /^https?:\/\//i.test(url)) {
          discoveredSocialUrls.push({ platform, url });
        }
      }
    }

    const recentNews: WebResearchNewsItem[] = [];
    if (Array.isArray(parsed.recentNews)) {
      for (const item of parsed.recentNews.slice(0, 5)) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const title = typeof rec.title === "string" ? rec.title.trim() : "";
        const summary = typeof rec.summary === "string" ? rec.summary.trim() : "";
        if (!title) continue;
        recentNews.push({
          title,
          date: typeof rec.date === "string" && rec.date.trim() ? rec.date.trim() : undefined,
          source: typeof rec.source === "string" && rec.source.trim() ? rec.source.trim() : undefined,
          summary,
          url: typeof rec.url === "string" && /^https?:\/\//i.test(rec.url.trim()) ? rec.url.trim() : undefined,
        });
      }
    }

    const leadership = Array.isArray(parsed.leadership)
      ? parsed.leadership.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 6)
      : undefined;

    const thirdPartyMentions = Array.isArray(parsed.thirdPartyMentions)
      ? parsed.thirdPartyMentions.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 6)
      : [];

    const recentPostsOrThemes = Array.isArray(rawLi.recentPostsOrThemes)
      ? rawLi.recentPostsOrThemes.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 5)
      : [];

    const liUrl =
      typeof rawLi.profileUrl === "string" && /^https?:\/\//i.test(rawLi.profileUrl.trim())
        ? rawLi.profileUrl.trim()
        : undefined;

    return {
      available: true,
      modelUsed: usedModel,
      companyOverview: typeof parsed.companyOverview === "string" ? parsed.companyOverview.trim() : "",
      foundedYear: typeof parsed.foundedYear === "string" && parsed.foundedYear.trim() ? parsed.foundedYear.trim() : undefined,
      headquarters: typeof parsed.headquarters === "string" && parsed.headquarters.trim() ? parsed.headquarters.trim() : undefined,
      leadership: leadership?.length ? leadership : undefined,
      fundingOrScale: typeof parsed.fundingOrScale === "string" && parsed.fundingOrScale.trim() ? parsed.fundingOrScale.trim() : undefined,
      linkedin: {
        profileUrl: liUrl,
        followerEstimate:
          typeof rawLi.followerEstimate === "string" && rawLi.followerEstimate.trim()
            ? rawLi.followerEstimate.trim()
            : undefined,
        activitySummary: typeof rawLi.activitySummary === "string" ? rawLi.activitySummary.trim() : "",
        recentPostsOrThemes,
      },
      discoveredSocialUrls,
      recentNews,
      thirdPartyMentions,
      searchQueriesUsed,
      sources,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("Web research fallback:", msg);
    return emptyResult(`Online web search unavailable: ${msg.slice(0, 140)}`);
  }
}
