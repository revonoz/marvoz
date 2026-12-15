import { metered } from "./sales/meter";
import { fetch } from "undici";
import { SearchError } from "./webSearch";
import { z } from "zod";

// SerpApi authenticates in the URL. Keep it out of Next's fetch cache and
// request logs, and never pass through provider errors or account details.
async function request(key: string, query?: string) {
  const url = new URL(query ? "https://serpapi.com/search.json" : "https://serpapi.com/account.json");
  url.searchParams.set("api_key", key);
  if (query) {
    url.searchParams.set("engine", "google");
    url.searchParams.set("q", query);
  }
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) }).catch(() => {
    throw new SearchError("SerpApi could not be reached. Try again later.");
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401 || response.status === 403)
    throw new SearchError("SerpApi rejected the key. Check your account.");
  if (response.status === 429) throw new SearchError("Check SerpApi credits and rate limits.");
  if (!response.ok || !data || typeof data !== "object" || "error" in data)
    throw new SearchError("SerpApi could not complete the request.");
  return data;
}
export async function testSerpApi(key: string) {
  const data = await request(key);
  if (!("account_id" in data) || !data.account_id) throw new SearchError("SerpApi did not confirm the account.");
}
const organic = z.object({
  link: z.string(),
  title: z.string(),
  snippet: z.string().optional(),
  date: z.string().optional(),
});
export async function googleProfiles(
  key: string,
  query: string,
): Promise<{ url: string; title: string; description: string; date?: string; checked?: string }[]> {
  return metered("serpapi", query, async () => {
    const data = await request(key, query);
    if (!("organic_results" in data) || !Array.isArray(data.organic_results)) return [];
    return data.organic_results.slice(0, 10).flatMap((row) => {
      const parsed = organic.safeParse(row);
      if (!parsed.success) return [];
      const { link, title, snippet } = parsed.data;
      return [
        {
          url: link,
          title,
          description: snippet || "",
          date: parsed.data.date,
          checked: new Date().toISOString(),
        },
      ];
    });
  });
}
