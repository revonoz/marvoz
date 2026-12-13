import { load } from "cheerio";
import { publicFetch } from "../publicWeb";
import { webSearch } from "../webSearch";

import type {
  ResolvedTarget,
  SocialFootprintResult,
  SocialProfile,
  WebResearchResult,
  WebsiteInfoResult,
} from "../types";

export function instagramHandle(url: string) {
  try {
    const u = new URL(url);
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !/^(?:www\.)?instagram\.com$/i.test(u.hostname)
    )
      return;
    const handle = u.pathname.match(/^\/([a-z0-9._]{1,30})\/?$/i)?.[1].toLowerCase();
    if (handle && !/^(p|stories|reels?|explore|accounts|direct|tv|about|share|developer|legal)$/.test(handle))
      return handle;
  } catch {
    return;
  }
}
const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const profileUrl = (handle: string) => "https://www.instagram.com/" + handle + "/";

export async function resolveInstagram(
  target: ResolvedTarget,
  info: Pick<WebsiteInfoResult, "title" | "ogTitle">,
  social: SocialFootprintResult,
  web?: WebResearchResult,
  request = publicFetch,
  search = webSearch,
  primary: string[] = [],
): Promise<SocialFootprintResult> {
  const existing = social.profiles.find((p) => p.platform === "Instagram");
  if (
    !existing ||
    (existing.url &&
      existing.status !== "discovered" &&
      existing.status !== "unreachable" &&
      instagramHandle(existing.url))
  )
    return social;
  const stem = target.rootDomain.split(".")[0].toLowerCase();
  const names = [info.title, info.ogTitle, target.companyName]
    .filter(Boolean)
    .flatMap((v) => v.split(/\s+[–—-]\s+|[|:]/))
    .map((v) => v.trim())
    .filter((v) => v.length >= 3 && compact(v).includes(compact(stem)));
  const label = names.find((n) => n.split(/\s+/).length > 1) || target.companyName;
  const words = label.toLowerCase().match(/[a-z0-9]+/g) || [];
  const brand = stem.replace(/-/g, "");
  const suffix = words.at(-1);
  const hints = [
    existing.url,
    ...(web?.sources || []).map((s) => s.url),
    ...(web?.discoveredSocialUrls || []).filter((p) => p.platform === "Instagram").map((p) => p.url),
  ];
  const seen = new Set<string>();
  async function check(urls: string[]) {
    const handles = [...new Set(urls.map(instagramHandle).filter((h): h is string => !!h && !seen.has(h)))].slice(
      0,
      3,
    );
    const matches = await Promise.all(
      handles.map(async (handle) => {
        seen.add(handle);
        try {
          const r = await request(profileUrl(handle), { signal: AbortSignal.timeout(4500) });
          if (!r.ok || instagramHandle(r.url) !== handle) return;
          const $ = load(await r.text());
          const canonical =
            $('link[rel="canonical"]').attr("href") || $('meta[property="og:url"]').attr("content");
          if (canonical && instagramHandle(canonical) !== handle) return;
          const title = $('meta[property="og:title"]').attr("content") || $("head title").first().text();
          const match = title.match(/^(.+?)\s*\(@([a-z0-9._]+)\)/i);
          if (!match || match[2].toLowerCase() !== handle || !names.some((n) => compact(n) === compact(match[1])))
            return;
          if (!compact(handle).includes(brand)) return;
          return {
            platform: "Instagram",
            handle,
            url: profileUrl(handle),
            status: "discovered",
            external: true,
            statusCode: r.status,
            note: "Public profile name matches " + match[1].trim() + ". Company ownership is unconfirmed.",
          } satisfies SocialProfile;
        } catch {
          return;
        }
      }),
    );
    return matches.filter((p): p is NonNullable<typeof p> => !!p);
  }
  // A handle alone is never evidence. Read the actual profile before displaying it.
  const guesses = [brand];
  if (suffix && suffix !== brand && words.length <= 5) guesses.push(brand + "." + suffix, words.join(""));
  let matches = await check(primary);
  if (!matches.length) matches = await check([...hints, ...guesses.map(profileUrl)]);
  if (!matches.length) {
    const result = await search(label + " Instagram", ["instagram.com"]).catch(() => undefined);
    if (result) matches = await check(result.hits.map((h) => h.url));
  }
  const profile: SocialProfile =
    matches.length === 1
      ? matches[0]
      : {
          platform: "Instagram",
          handle: "",
          url: "",
          status: "unknown",
          statusCode: null,
          note: "Could not confirm a unique company profile.",
        };
  if (web) {
    web.discoveredSocialUrls = web.discoveredSocialUrls.filter((p) => p.platform !== "Instagram");
    if (profile.url) web.discoveredSocialUrls.push({ platform: "Instagram", url: profile.url });
  }
  const profiles = social.profiles.map((p) => (p.platform === "Instagram" ? profile : p));
  const linked = profiles.filter((p) => p.url && !p.external && p.status !== "discovered");
  const handles = linked.map((p) => compact(p.handle)).filter(Boolean);
  return {
    ...social,
    profiles,
    detectedCount: profiles.filter((p) => p.url).length,
    linkedCount: linked.length,
    handleConsistency:
      handles.length < 2 ? "insufficient_data" : new Set(handles).size === 1 ? "consistent" : "mixed",
  };
}
