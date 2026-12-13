import { publicFetch } from "../publicWeb";
import { googleProfiles } from "../serpApi";
import { providerKey } from "../vault";
import { webSearch } from "../webSearch";
import type {
  ResolvedTarget,
  SocialFootprintResult,
  SocialProfile,
  WebsiteInfoResult,
  WebResearchResult,
} from "../types";
import { instagramHandle, resolveInstagram } from "./instagram";
import { profileUrl, resolveLinkedIn } from "./linkedin";

type Platform = SocialProfile["platform"];
type Hit = Awaited<ReturnType<typeof googleProfiles>>[number];
const sites: Record<Platform, string> = {
  LinkedIn: "site:linkedin.com/company",
  Instagram: "site:instagram.com",
  Facebook: "site:facebook.com",
  YouTube: "site:youtube.com",
  GitHub: "site:github.com",
  "X / Twitter": "(site:x.com OR site:twitter.com)",
};
const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
function candidate(platform: Platform, raw: string) {
  if (platform === "LinkedIn") return profileUrl(raw);
  if (platform === "Instagram") {
    const handle = instagramHandle(raw);
    return handle ? "https://www.instagram.com/" + handle + "/" : undefined;
  }
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return;
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/$/, "");
    if (
      /^\/(home|share|sharer|login|signup|intent|search|features|explore|marketplace|groups|pages|watch|settings|about|events|reels|orgs|topics|trending|privacy|help)$/i.test(
        path,
      )
    )
      return;
    const ok =
      platform === "Facebook"
        ? host === "facebook.com" && /^\/[\w.]{2,60}$/.test(path)
        : platform === "X / Twitter"
          ? ["x.com", "twitter.com"].includes(host) && /^\/\w{1,15}$/.test(path)
          : platform === "GitHub"
            ? host === "github.com" && /^\/[\w-]{1,39}$/.test(path)
            : host === "youtube.com" && /^\/(?:@|channel\/|user\/|c\/)[\w.-]+$/.test(path);
    if (ok) return "https://" + host + path;
  } catch {
    return;
  }
}

// A search listing is a lead only. It cannot establish ownership or add website points.
export function socialMatches(platform: Platform, target: ResolvedTarget, hits: Hit[]) {
  const brand = compact(target.rootDomain.split(".")[0]);
  const matches = new Set<string>();
  for (const hit of hits) {
    const url = candidate(platform, hit.url);
    if (!url) continue;
    if (platform !== "LinkedIn" && platform !== "Instagram") {
      const handle = compact(new URL(url).pathname.split("/").pop() || "");
      const title = hit.title
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      const domain = (hit.description + " " + hit.title)
        .toLowerCase()
        .split(/[^a-z0-9.-]+/)
        .some((word) => word.replace(/^www\./, "").replace(/\.$/, "") === target.rootDomain);
      if (!domain && !(brand.length >= 3 && title.includes(brand) && handle === brand)) continue;
    }
    matches.add(url);
  }
  return [...matches];
}

export async function resolveSocial(
  target: ResolvedTarget,
  info: WebsiteInfoResult,
  social: SocialFootprintResult,
  web?: WebResearchResult,
  request = publicFetch,
) {
  const key = providerKey("serpapi");
  const results = new Map<Platform, string[]>();
  const sources = new Map<Platform, string>();
  if (key) {
    const missing = social.profiles.filter(
      (p) => !p.url || p.status === "unreachable" || p.status === "discovered",
    );
    const name = target.companyName.replace(/["\r\n]/g, " ").trim() || target.rootDomain;
    await Promise.all(
      missing.map(async ({ platform }) => {
        const hits = await googleProfiles(key, '"' + name + '" ' + sites[platform]).catch(() => []);
        const urls = socialMatches(platform, target, hits);
        results.set(platform, urls);
        if (urls.length) sources.set(platform, "Google via SerpApi");
      }),
    );
    // LinkedIn and Instagram have their own verification and Exa retries.
    const remaining = missing.filter(
      (p) => p.platform !== "Instagram" && p.platform !== "LinkedIn" && !results.get(p.platform)?.length,
    );
    if (remaining.length) {
      const domains = remaining.flatMap((p) =>
        p.platform === "X / Twitter" ? ["x.com", "twitter.com"] : [sites[p.platform].slice(5)],
      );
      const fallback = await webSearch(name + " official social profiles", domains).catch(() => undefined);
      if (fallback)
        for (const { platform } of remaining) {
          results.set(platform, socialMatches(platform, target, fallback.hits));
          sources.set(platform, "Exa");
        }
    }
  }
  const linkedin = await resolveLinkedIn(target, social, web, request, undefined, results.get("LinkedIn"));
  const resolved = await resolveInstagram(
    target,
    info,
    linkedin,
    web,
    request,
    undefined,
    results.get("Instagram"),
  );
  if (!key) return resolved;
  const profiles = resolved.profiles.map((p): SocialProfile => {
    const urls = results.get(p.platform);
    if (!urls?.length) return p;
    if (p.platform === "LinkedIn" || p.platform === "Instagram") {
      return urls.includes(p.url) ? { ...p, note: "Found by Google via SerpApi. " + p.note } : p;
    }
    if (urls.length !== 1)
      return {
        ...p,
        url: "",
        handle: "",
        status: "unknown",
        statusCode: null,
        note: "Multiple possible company profiles.",
      };
    const url = urls[0];
    return {
      platform: p.platform,
      url,
      handle: new URL(url).pathname.split("/").pop()!.replace(/^@/, ""),
      external: true,
      status: "discovered",
      statusCode: null,
      note: "Found by " + sources.get(p.platform) + ". Company ownership is unconfirmed.",
    };
  });
  return {
    ...resolved,
    profiles,
    detectedCount: profiles.filter((p) => p.url).length,
    linkedCount: profiles.filter((p) => p.url && !p.external && p.status !== "discovered").length,
  };
}
