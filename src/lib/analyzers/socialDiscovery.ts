import { publicFetch } from "../publicWeb";
import { googleProfiles } from "../serpApi";
import { providerKey } from "../vault";
import { webSearch } from "../webSearch";
import type {
  MarketAuthorityProfile,
  ResolvedTarget,
  SocialFootprintResult,
  SocialProfile,
  WebsiteInfoResult,
  WebResearchResult,
} from "../types";
import { extractRootDomain } from "./resolve";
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

const DIRECTORY_DOMAINS: Array<{ label: string; hostRegex: RegExp; pathRegex: RegExp }> = [
  { label: "G2", hostRegex: /^(?:www\.)?g2\.com$/i, pathRegex: /^\/products\/[\w-]+\/?/i },
  { label: "Clutch", hostRegex: /^(?:www\.)?clutch\.co$/i, pathRegex: /^\/profile\/[\w-]+\/?/i },
  { label: "Capterra", hostRegex: /^(?:www\.)?capterra\.com$/i, pathRegex: /^\/p\/\d+\/[\w-]+/i },
  { label: "Trustpilot", hostRegex: /^(?:www\.)?trustpilot\.com$/i, pathRegex: /^\/review\/[\w.-]+/i },
  { label: "TrustRadius", hostRegex: /^(?:www\.)?trustradius\.com$/i, pathRegex: /^\/products\/[\w-]+/i },
  { label: "Crunchbase", hostRegex: /^(?:www\.)?crunchbase\.com$/i, pathRegex: /^\/organization\/[\w-]+/i },
];

export function extractLinkedInSerpSnippet(
  hits: Hit[],
  matchedUrl?: string,
): { followers?: string; summary?: string } | undefined {
  const targetCanonical = matchedUrl ? profileUrl(matchedUrl) : undefined;
  const hit = targetCanonical && hits.find((h) => profileUrl(h.url) === targetCanonical);
  if (!hit) return undefined;
  const combined = `${hit.title} ${hit.description}`;
  const followerMatch = combined.match(/(\d[\d,.]*\s*[KkMm]?\+?\s*followers)/i);
  const summary = hit.description.trim().slice(0, 220) || undefined;
  if (!followerMatch && !summary) return undefined;
  return {
    followers: followerMatch ? followerMatch[1].trim() : undefined,
    summary,
  };
}

export function extractAuthorityFromHits(
  hits: Hit[],
  target: ResolvedTarget,
): {
  reviewDirectories: MarketAuthorityProfile[];
  founderLedSignal?: SocialFootprintResult["founderLedSignal"];
} {
  const brand = compact(target.companyName || target.rootDomain.split(".")[0]);
  const stem = compact(target.rootDomain.split(".")[0]);
  const reviewDirectories: MarketAuthorityProfile[] = [];
  const seenPlatforms = new Set<string>();
  let founderLedSignal: SocialFootprintResult["founderLedSignal"];

  for (const hit of hits) {
    try {
      const u = new URL(hit.url);
      const hay = compact(`${hit.title} ${hit.description} ${u.pathname}`);
      const matchesEntity =
        (brand.length >= 3 && hay.includes(brand)) ||
        (stem.length >= 3 && hay.includes(stem)) ||
        `${hit.title} ${hit.description}`.toLowerCase().includes(target.rootDomain.toLowerCase());
      if (!matchesEntity) continue;

      if (
        !founderLedSignal &&
        /^(?:[a-z]{2,3}\.)?linkedin\.com$/i.test(u.hostname) &&
        /^\/in\/[\w%-]+/i.test(u.pathname)
      ) {
        if (
          /\b(founder|co-founder|cofounder|ceo|chief executive|managing director|president)\b/i.test(
            `${hit.title} ${hit.description}`,
          )
        ) {
          const leaderName = hit.title.split(/\s+[-–|]\s+/)[0]?.trim();
          founderLedSignal = {
            detected: true,
            leaderName: leaderName && leaderName.length <= 60 ? leaderName : undefined,
            leaderUrl: `https://www.linkedin.com${u.pathname.replace(/\/$/, "")}`,
          };
        }
      }

      for (const dir of DIRECTORY_DOMAINS) {
        if (seenPlatforms.has(dir.label)) continue;
        if (
          dir.hostRegex.test(u.hostname) &&
          dir.pathRegex.test(u.pathname) &&
          (compact(u.pathname).includes(brand) ||
            u.pathname.split(/[\/_.-]/).includes(stem) ||
            compact(hit.title).startsWith(brand))
        ) {
          seenPlatforms.add(dir.label);
          const ratingMatch = `${hit.title} ${hit.description}`.match(
            /(\d\.\d\s*(?:\/\s*5|out of 5|stars?)|\b\d+\s*reviews?\b)/i,
          );
          reviewDirectories.push({
            platform: dir.label,
            url: `${u.origin}${u.pathname}`,
            title: hit.title.slice(0, 110),
            ratingOrDetail: ratingMatch ? ratingMatch[1].trim() : undefined,
          });
        }
      }
    } catch {
      // ignore malformed URLs
    }
  }
  return { reviewDirectories, founderLedSignal };
}

async function verifyGitHubOrg(
  handle: string,
  rootDomain: string,
  request: typeof publicFetch,
): Promise<SocialFootprintResult["githubOrg"] | undefined> {
  if (!handle || !/^[\w-]{1,39}$/.test(handle)) return undefined;
  try {
    const res = await request(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Marvoz-GTM-Diagnostic" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return undefined;
    const data = JSON.parse(await res.text()) as {
      public_repos?: number;
      followers?: number;
      blog?: string;
    };
    let blogDomainVerified = false;
    if (typeof data.blog === "string" && data.blog.trim()) {
      try {
        const blogUrl = new URL(
          /^https?:\/\//i.test(data.blog.trim()) ? data.blog.trim() : `https://${data.blog.trim()}`,
        );
        blogDomainVerified = extractRootDomain(blogUrl.hostname) === rootDomain;
      } catch {
        blogDomainVerified = false;
      }
    }
    return {
      publicRepos: typeof data.public_repos === "number" ? data.public_repos : 0,
      followers: typeof data.followers === "number" ? data.followers : undefined,
      blogDomainVerified,
    };
  } catch {
    return undefined;
  }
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
  let linkedInHits: Hit[] = [];
  const effectiveName =
    (info.brandName || target.companyName).replace(/["\r\n]/g, " ").trim() || target.rootDomain;
  const enrichedTarget: ResolvedTarget =
    effectiveName !== target.companyName ? { ...target, companyName: effectiveName } : target;

  if (key) {
    const missing = social.profiles.filter(
      (p) => !p.url || p.status === "unreachable" || p.status === "discovered",
    );
    await Promise.all(
      missing.map(async ({ platform }) => {
        const hits = await googleProfiles(key, '"' + effectiveName + '" ' + sites[platform]).catch(() => []);
        if (platform === "LinkedIn") linkedInHits = hits;
        const urls = socialMatches(platform, enrichedTarget, hits);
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
      const fallback = await webSearch(effectiveName + " official social profiles", domains).catch(
        () => undefined,
      );
      if (fallback)
        for (const { platform } of remaining) {
          results.set(platform, socialMatches(platform, enrichedTarget, fallback.hits));
          sources.set(platform, "Exa");
        }
    }
  }
  const linkedin = await resolveLinkedIn(enrichedTarget, social, web, request, undefined, results.get("LinkedIn"));
  const resolved = await resolveInstagram(
    enrichedTarget,
    info,
    linkedin,
    web,
    request,
    undefined,
    results.get("Instagram"),
  );

  // Extract review directory profiles & founder LinkedIn signals from webResearch sources (zero extra SerpApi queries!)
  const authoritySources: Hit[] = (web?.sources || []).map((s) => ({
    url: s.url,
    title: s.title,
    description: s.description || "",
  }));
  const { reviewDirectories, founderLedSignal } = extractAuthorityFromHits(authoritySources, enrichedTarget);

  // Preserve SerpApi LinkedIn snippet (followers / summary) even when LinkedIn HTTP 999 blocks HTML scraping
  const liProfile = resolved.profiles.find((p) => p.platform === "LinkedIn");
  const urls = results.get("LinkedIn");
  const candidate =
    urls?.length === 1 &&
    linkedInHits.some(
      (h) =>
        profileUrl(h.url) === urls[0] &&
        (compact(h.title).startsWith(compact(effectiveName)) || h.description.includes(target.rootDomain)),
    )
      ? urls[0]
      : undefined;
  const matched = liProfile?.url || candidate;
  const linkedInSnippet = extractLinkedInSerpSnippet(linkedInHits, matched);
  if (web?.linkedin && (!matched || profileUrl(web.linkedin.profileUrl || "") !== profileUrl(matched))) {
    web.linkedin.followerEstimate = undefined;
    web.linkedin.activitySummary = "";
    web.linkedin.recentPostsOrThemes = [];
  }
  if (linkedInSnippet?.followers && web && !web.linkedin.followerEstimate) {
    web.linkedin.followerEstimate = linkedInSnippet.followers;
  }

  let finalProfiles = resolved.profiles;
  if (key) {
    finalProfiles = resolved.profiles.map((p): SocialProfile => {
      const urls = results.get(p.platform);
      if (!urls?.length) return p;
      if (p.platform === "LinkedIn") {
        if (p.url && urls.includes(p.url)) {
          return { ...p, note: "Found by Google via SerpApi. " + p.note };
        }
        // When LinkedIn HTTP 999 blocked direct HTML verification, preserve single unambiguous SerpApi hit as discovered
        if (!p.url && candidate) {
          const url = urls[0];
          const followerNote = linkedInSnippet?.followers ? ` (${linkedInSnippet.followers})` : "";
          return {
            platform: "LinkedIn",
            url,
            handle: url.split("/").pop() || "",
            external: true,
            status: "discovered",
            statusCode: null,
            note: `Found by Google via SerpApi${followerNote}. Direct LinkedIn verification blocked or unlinked on site.`,
          };
        }
        return p;
      }
      if (p.platform === "Instagram") {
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
  }

  // Optional GitHub public org metadata & website backlink verification (only when a GitHub profile is already on-site)
  let githubOrg: SocialFootprintResult["githubOrg"];
  const ghProfile = finalProfiles.find((p) => p.platform === "GitHub" && p.url && !p.external);
  if (ghProfile?.handle) {
    githubOrg = await verifyGitHubOrg(ghProfile.handle, enrichedTarget.rootDomain, request);
  }

  return {
    ...resolved,
    profiles: finalProfiles,
    hasLinkedIn: finalProfiles.some((p) => p.platform === "LinkedIn" && Boolean(p.url)),
    detectedCount: finalProfiles.filter((p) => p.url).length,
    linkedCount: finalProfiles.filter((p) => p.url && !p.external && p.status !== "discovered").length,
    linkedInSnippet,
    githubOrg,
    founderLedSignal,
    reviewDirectories: reviewDirectories.length ? reviewDirectories : undefined,
  };
}
