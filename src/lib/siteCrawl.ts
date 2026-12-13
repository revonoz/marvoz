import { providerKey } from "./vault";
import { providerRequest, SearchError } from "./webSearch";
import { extractRootDomain } from "./analyzers/resolve";
import { fetchPageHtml, hasHomepageEvidence, type FetchedPage } from "./analyzers/websiteInfo";

export async function scrapePage(key: string, url: string): Promise<FetchedPage> {
  const result = await providerRequest("firecrawl", key, {
    url,
    formats: ["rawHtml", "markdown"],
    onlyMainContent: false,
    maxAge: 0,
    timeout: 12000,
  });
  const data = result?.data;
  const meta = data?.metadata;
  const status = meta?.statusCode;
  const finalUrl = meta?.url || meta?.sourceURL || url;
  const invalid = new SearchError("Firecrawl did not return usable page content.");
  if (
    !result?.success ||
    typeof data?.rawHtml !== "string" ||
    data.rawHtml.length > 2_000_000 ||
    typeof status !== "number" ||
    status < 200 ||
    status >= 300 ||
    !URL.canParse(finalUrl)
  )
    throw invalid;
  const dest = new URL(finalUrl);
  if (
    !["http:", "https:"].includes(dest.protocol) ||
    dest.username ||
    dest.password ||
    dest.port ||
    extractRootDomain(dest.hostname) !== extractRootDomain(new URL(url).hostname)
  )
    throw invalid;
  const page: FetchedPage = {
    ok: true,
    finalUrl: dest.href,
    status,
    html: data.rawHtml,
    headers: new Headers(),
    source: "firecrawl",
    markdown: typeof data.markdown === "string" ? data.markdown.trim().slice(0, 12000) : undefined,
  };
  if (!hasHomepageEvidence(page)) throw invalid;
  return page;
}

// One cache per company. The website and social analyzers share internal page reads.
export function siteCrawl(home: string, direct = fetchPageHtml) {
  const key = providerKey("firecrawl");
  const cache = new Map<string, Promise<FetchedPage>>();
  let remaining = 4; // Includes the homepage.
  async function read(url: string, homepage: boolean, timeout: number) {
    const raw = homepage ? direct(url, timeout) : undefined;
    let rendered: FetchedPage | undefined;
    if (key && remaining > 0) {
      remaining--;
      rendered = await scrapePage(key, url).catch(() => undefined);
    }
    if (!rendered) return raw ?? direct(url, timeout);
    if (!raw) return rendered;
    const original = await raw;
    const sameSite =
      extractRootDomain(new URL(original.finalUrl).hostname) ===
      extractRootDomain(new URL(rendered.finalUrl).hostname);
    if (original.ok && !sameSite) return original;
    return {
      ...rendered,
      headers: original.ok ? original.headers : new Headers(),
      originalHtml: original.ok ? original.html : undefined,
      originAvailable: original.ok,
    };
  }
  function load(url: string, homepage = false, timeout = 4000) {
    const u = new URL(url);
    if (
      extractRootDomain(u.hostname) !== extractRootDomain(new URL(home).hostname) ||
      u.username ||
      u.password ||
      u.port ||
      !["http:", "https:"].includes(u.protocol)
    )
      return direct(url, timeout);
    const normalized = u.origin + u.pathname;
    let result = cache.get(normalized);
    if (!result) {
      result = read(normalized, homepage, timeout);
      cache.set(normalized, result);
    }
    return result;
  }
  return { homepage: (timeout = 10000) => load(home, true, timeout), page: (url: string) => load(url) };
}
