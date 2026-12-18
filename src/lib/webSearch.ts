import { metered } from "./sales/meter";
import { providerKey } from "./vault";

export const searchProviders = ["serpapi", "exa", "firecrawl"] as const;
export type SearchProvider = (typeof searchProviders)[number];
export const enrichmentProviders = [
  "serpapi",
  "exa",
  "firecrawl",
  "hunter",
  "apollo",
] as const;
export type EnrichmentProvider = (typeof enrichmentProviders)[number];
export class SearchError extends Error {}
type Hit = { url: string; title: string; description: string };

export async function providerRequest(
  provider: Exclude<SearchProvider, "serpapi">,
  key: string,
  payload: object,
) {
  const fire = provider === "firecrawl";
  const headers = new Headers({ "Content-Type": "application/json" });
  headers.set(
    fire ? "Authorization" : "x-api-key",
    fire ? "Bearer " + key : key,
  );
  return metered(provider, JSON.stringify(payload), async () => {
    const res = await fetch(
      fire
        ? "https://api.firecrawl.dev/v2/scrape"
        : "https://api.exa.ai/search",
      {
        method: "POST",
        headers,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(fire ? 15000 : 8000),
        body: JSON.stringify(payload),
      },
    ).catch(() => {
      throw new SearchError(
        "Provider timed out or could not connect. Retry shortly.",
      );
    });
    if (!res.ok)
      throw new SearchError(
        [401, 403].includes(res.status)
          ? "Key rejected. Check the key and API permissions."
          : [402, 429].includes(res.status)
            ? "Check provider credits and rate limits."
            : "Provider service unavailable. Try again later.",
      );
    const data = await res.json();
    if (!data || data.success === false)
      throw new SearchError("Provider returned no data.");
    return data;
  });
}
export async function requestSearch(
  key: string,
  query: string,
  limit = 8,
  includeDomains?: string[],
) {
  const data = await providerRequest("exa", key, {
    query,
    includeDomains,
    numResults: limit,
    contents: { highlights: true },
  });
  const rows = data?.results;
  if (!Array.isArray(rows))
    throw new SearchError("Unexpected Exa response. Try again later.");
  const hits: Hit[] = [];
  const seen = new Set<string>();
  for (const item of rows) {
    if (typeof item?.url !== "string") continue;
    try {
      const url = new URL(item.url);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        seen.has(url.href)
      )
        continue;
      seen.add(url.href);
      const desc = Array.isArray(item.highlights)
        ? item.highlights
            .filter((v: unknown) => typeof v === "string")
            .join(" ")
        : "";
      hits.push({
        url: url.href,
        title:
          typeof item.title === "string"
            ? item.title.slice(0, 250)
            : url.hostname,
        description: typeof desc === "string" ? desc.slice(0, 600) : "",
      });
      if (hits.length >= limit) break;
    } catch {
      continue;
    }
  }
  return hits;
}

export async function webSearch(query: string, includeDomains?: string[]) {
  const key = providerKey("exa");
  if (!key) return;
  const hits = await requestSearch(key, query, 8, includeDomains).catch(
    () => [],
  );
  if (hits.length) return { provider: "exa" as const, hits, query };
}
