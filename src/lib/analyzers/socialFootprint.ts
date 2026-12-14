import { publicFetch } from "../publicWeb";
import * as cheerio from "cheerio";
import type { SocialFootprintResult, SocialProfile } from "../types";
import { BROWSER_USER_AGENT } from "./websiteInfo";

type PlatformName = SocialProfile["platform"];

const PLATFORM_MATCHERS: Array<{
  platform: PlatformName;
  regex: RegExp;
  handleExtract: (url: URL) => string;
}> = [
  {
    platform: "LinkedIn",
    regex:
      /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(company|school)\/[\w%-]+(?:\/(?:about|posts|people|jobs)?)?\/?$/i,
    handleExtract: (u) => u.pathname.split("/").filter(Boolean)[1] || "",
  },
  {
    platform: "X / Twitter",
    regex: /^https?:\/\/(www\.)?(twitter\.com|x\.com)\/[a-zA-Z0-9_]{1,30}\/?$/i,
    handleExtract: (u) => u.pathname.split("/").filter(Boolean)[0] || "",
  },
  {
    platform: "YouTube",
    regex: /^https?:\/\/(www\.)?youtube\.com\/(@[a-zA-Z0-9_.-]+|channel\/[^/?#]+|c\/[^/?#]+|user\/[^/?#]+)/i,
    handleExtract: (u) => {
      const parts = u.pathname.split("/").filter(Boolean);
      return parts[0]?.startsWith("@") ? parts[0].slice(1) : parts[1] || parts[0] || "";
    },
  },
  {
    platform: "GitHub",
    regex: /^https?:\/\/(www\.)?github\.com\/[a-zA-Z0-9-]{1,39}\/?$/i,
    handleExtract: (u) => u.pathname.split("/").filter(Boolean)[0] || "",
  },
  {
    platform: "Instagram",
    regex: /^https?:\/\/(www\.)?instagram\.com\/[a-zA-Z0-9_.]{1,30}\/?$/i,
    handleExtract: (u) => u.pathname.split("/").filter(Boolean)[0] || "",
  },
  {
    platform: "Facebook",
    regex: /^https?:\/\/(www\.)?facebook\.com\/[a-zA-Z0-9.]{2,50}\/?$/i,
    handleExtract: (u) => u.pathname.split("/").filter(Boolean)[0] || "",
  },
];

const IGNORED_HANDLES = new Set([
  "share",
  "sharer",
  "intent",
  "home",
  "login",
  "signup",
  "features",
  "pricing",
  "about",
]);

async function verifySocialUrl(
  profile: {
    platform: PlatformName;
    url: string;
    handle: string;
  },
  request = publicFetch,
): Promise<SocialProfile> {
  try {
    const res = await request(profile.url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": BROWSER_USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });

    if (profile.platform === "LinkedIn" && (res.status === 999 || res.status === 403)) {
      return {
        ...profile,
        status: "bot_protected",
        statusCode: res.status,
        note: "Detected & linked (LinkedIn blocks automated bots with HTTP " + res.status + ")",
      };
    }

    if (res.status === 403 || res.status === 429 || res.status === 405) {
      return {
        ...profile,
        status: "bot_protected",
        statusCode: res.status,
        note: `Linked on site (bot-protected HTTP ${res.status})`,
      };
    }

    const destination = new URL(res.url);
    const matcher = PLATFORM_MATCHERS.find((m) => m.platform === profile.platform);
    if (
      res.ok &&
      matcher?.regex.test(destination.origin + destination.pathname) &&
      matcher.handleExtract(destination).toLowerCase() === profile.handle
    ) {
      return {
        ...profile,
        status: "verified",
        statusCode: res.status,
        note: "Live & reachable",
      };
    }

    return {
      ...profile,
      status: "unreachable",
      statusCode: res.status,
      note: res.ok
        ? "Redirected away from the linked profile. Reachability unconfirmed."
        : `Returned HTTP ${res.status}`,
    };
  } catch {
    return {
      ...profile,
      status: "bot_protected",
      statusCode: null,
      note: "Linked on site (verification timed out)",
    };
  }
}

export async function analyzeSocialFootprint(
  html: string,
  homepage?: string,
  request = publicFetch,
  loadPage?: (url: string) => Promise<import("./websiteInfo").FetchedPage>,
): Promise<SocialFootprintResult> {
  const found = new Map<
    PlatformName,
    { platform: PlatformName; url: string; handle: string; sourceUrl?: string }
  >();

  const pages = new Map<string, string>();
  function recordSocialHref(rawHref: string, sourceUrl: string | undefined, inChrome: boolean) {
    const href = (rawHref.startsWith("//") ? "https:" + rawHref : rawHref).split(/[?#]/)[0];
    if (!/^https?:\/\//i.test(href)) return;

    for (const matcher of PLATFORM_MATCHERS) {
      if (
        found.has(matcher.platform) ||
        (sourceUrl !== homepage && matcher.platform !== "LinkedIn" && matcher.platform !== "Instagram")
      )
        continue;
      if (matcher.platform === "Instagram" && sourceUrl !== homepage && !inChrome) continue;
      if (matcher.regex.test(href)) {
        try {
          const parsed = new URL(href);
          const handle = matcher.handleExtract(parsed).toLowerCase();
          if (!handle || IGNORED_HANDLES.has(handle)) continue;
          found.set(matcher.platform, {
            sourceUrl,
            platform: matcher.platform,
            url: `${parsed.origin}${parsed.pathname}`.replace(/\/$/, ""),
            handle,
          });
        } catch {
          // ignore
        }
      }
    }
  }

  function scan(body: string, sourceUrl?: string) {
    const $ = cheerio.load(body);
    // 1. Extract official Organization / WebSite JSON-LD sameAs social profiles
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const parsed = JSON.parse($(el).text().trim());
        const visit = (node: unknown) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            node.forEach(visit);
            return;
          }
          const rec = node as Record<string, unknown>;
          const sameAs = rec.sameAs;
          if (typeof sameAs === "string") {
            recordSocialHref(sameAs.trim(), sourceUrl, true);
          } else if (Array.isArray(sameAs)) {
            for (const entry of sameAs) {
              if (typeof entry === "string") recordSocialHref(entry.trim(), sourceUrl, true);
            }
          }
          if (Array.isArray(rec["@graph"])) rec["@graph"].forEach(visit);
        };
        visit(parsed);
      } catch {
        // ignore malformed JSON-LD
      }
    });

    // 2. Extract <a href> and social links
    $("a[href]").each((_, el) => {
      const raw = ($(el).attr("href") || "").trim();
      if (homepage && sourceUrl === homepage) {
        try {
          const page = new URL(raw, homepage);
          const kind = (page.pathname + " " + $(el).text())
            .match(/\b(about|contact|careers?|company)\b/i)?.[1]
            ?.toLowerCase();
          if (
            kind &&
            page.origin === new URL(homepage).origin &&
            page.pathname !== new URL(homepage).pathname &&
            !pages.has(kind)
          )
            pages.set(kind, page.origin + page.pathname);
        } catch {
          /* Invalid navigation URL */
        }
      }
      recordSocialHref(raw, sourceUrl, Boolean($(el).closest("footer,nav,header,[role='contentinfo']").length));
    });
  }

  if (html) scan(html, homepage);
  if (html && homepage && (!found.has("LinkedIn") || !found.has("Instagram"))) {
    const extra = await Promise.all(
      [...new Set(pages.values())].slice(0, 3).map(async (url) => {
        try {
          if (loadPage) {
            const r = await loadPage(url);
            if (r.ok && new URL(r.finalUrl).origin === new URL(homepage).origin)
              return { url: r.finalUrl, html: r.html };
            return;
          }
          const r = await request(url, {
            signal: AbortSignal.timeout(4000),
            headers: { "User-Agent": BROWSER_USER_AGENT },
          });
          if (r.ok && new URL(r.url).origin === new URL(homepage).origin)
            return { url: r.url, html: await r.text() };
        } catch {
          /* Incomplete coverage is not negative evidence. */
        }
      }),
    );
    for (const page of extra) if (page) scan(page.html, page.url);
  }
  const verifiedProfiles = await Promise.all(Array.from(found.values()).map((p) => verifySocialUrl(p, request)));
  const allPlatforms: PlatformName[] = ["LinkedIn", "X / Twitter", "YouTube", "GitHub", "Instagram", "Facebook"];

  const profiles: SocialProfile[] = allPlatforms.map((platform) => {
    const existing = verifiedProfiles.find((p) => p.platform === platform);
    if (existing) return existing;
    return {
      platform,
      url: "",
      handle: "",
      status: "missing",
      statusCode: null,
      note: platform === "LinkedIn" ? "Company profile unconfirmed" : "No link observed on sampled pages",
    };
  });

  const detectedCount = verifiedProfiles.length;
  const hasLinkedIn = verifiedProfiles.some((p) => p.platform === "LinkedIn");

  const normalizedHandles = verifiedProfiles
    .map((p) => p.handle.replace(/[^a-z0-9]/g, ""))
    .filter((h) => h.length >= 2);
  let handleConsistency: SocialFootprintResult["handleConsistency"] = "insufficient_data";
  if (normalizedHandles.length >= 2) {
    const unique = new Set(normalizedHandles);
    handleConsistency = unique.size === 1 ? "consistent" : "mixed";
  }

  const notes: string[] = [];
  if (detectedCount === 0) {
    notes.push("No social links observed on the sampled pages.");
  } else if (handleConsistency === "consistent") {
    notes.push("Brand handle is consistent across all linked social channels.");
  } else if (handleConsistency === "mixed") {
    notes.push("Social handles vary slightly across platforms; consider aligning for brand consistency.");
  }

  return {
    profiles,
    detectedCount,
    hasLinkedIn,
    handleConsistency,
    notes,
  };
}
