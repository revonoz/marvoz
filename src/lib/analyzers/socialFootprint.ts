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
    regex: /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(company|school|in)\/[^/?#]+/i,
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

const IGNORED_HANDLES = new Set(["share", "sharer", "intent", "home", "login", "signup", "features", "pricing", "about"]);

async function verifySocialUrl(profile: { platform: PlatformName; url: string; handle: string }): Promise<SocialProfile> {
  try {
    const res = await fetch(profile.url, {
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

    if (res.status >= 200 && res.status < 400) {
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
      note: `Returned HTTP ${res.status}`,
    };
  } catch {
    return {
      ...profile,
      status: "bot_protected",
      statusCode: null,
      note: "Linked on homepage (verification timed out)",
    };
  }
}

export async function analyzeSocialFootprint(html: string): Promise<SocialFootprintResult> {
  const found = new Map<PlatformName, { platform: PlatformName; url: string; handle: string }>();

  if (html) {
    const $ = cheerio.load(html);
    $("a[href]").each((_, el) => {
      const href = ($(el).attr("href") || "").trim();
      if (!href.startsWith("http")) return;

      for (const matcher of PLATFORM_MATCHERS) {
        if (found.has(matcher.platform)) continue;
        if (matcher.regex.test(href)) {
          try {
            const parsed = new URL(href);
            const handle = matcher.handleExtract(parsed).toLowerCase();
            if (!handle || IGNORED_HANDLES.has(handle)) continue;
            found.set(matcher.platform, {
              platform: matcher.platform,
              url: `${parsed.origin}${parsed.pathname}`.replace(/\/$/, ""),
              handle,
            });
          } catch {
            // ignore
          }
        }
      }
    });
  }

  const verifiedProfiles = await Promise.all(Array.from(found.values()).map(verifySocialUrl));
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
      note: platform === "LinkedIn" ? "Critical B2B gap: no LinkedIn link detected" : "Not linked on homepage",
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
  if (!hasLinkedIn) {
    notes.push("No official LinkedIn company page link found on the homepage — high priority for B2B trust.");
  }
  if (detectedCount === 0) {
    notes.push("No social media links discovered on the homepage.");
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
