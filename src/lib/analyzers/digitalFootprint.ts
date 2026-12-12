import dns from "dns/promises";
import * as cheerio from "cheerio";
import type {
  AiCrawlerStatus,
  ContentVelocity,
  DigitalFootprintResult,
  ResolvedTarget,
  SubdomainProbe,
} from "../types";
import { BROWSER_USER_AGENT } from "./websiteInfo";

const AI_BOTS = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"];
const SUBDOMAINS = ["docs", "blog", "status", "app", "trust"];

function evaluateRobotsForBot(robotsText: string, bot: string): AiCrawlerStatus {
  if (!robotsText) {
    return { bot, allowed: true, rule: "No robots.txt (allowed by default)" };
  }

  const lines = robotsText.split(/\r?\n/).map((l) => l.trim());
  let currentAgents: string[] = [];
  let botRule: string | null = null;
  let starRule: string | null = null;

  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;
    const [rawKey, ...rest] = line.split(":");
    const key = rawKey.trim().toLowerCase();
    const val = rest.join(":").trim();

    if (key === "user-agent") {
      if (currentAgents.length && (botRule === null || starRule === null)) {
        // keep collecting rules for subsequent agent blocks
      }
      currentAgents = [val.toLowerCase()];
    } else if (key === "disallow" || key === "allow") {
      const rule = `${key}: ${val}`;
      if (currentAgents.includes(bot.toLowerCase())) {
        if (val === "/" || val === "") botRule = rule;
      } else if (currentAgents.includes("*")) {
        if (val === "/" && key === "disallow") starRule = rule;
      }
    }
  }

  if (botRule) {
    const blocked = botRule.toLowerCase().startsWith("disallow: /") && botRule.trim() !== "disallow:";
    return { bot, allowed: !blocked, rule: botRule };
  }
  if (starRule) {
    return { bot, allowed: false, rule: `Wildcard (${starRule})` };
  }
  return { bot, allowed: true, rule: "Allowed" };
}

async function fetchTextSafe(url: string, timeoutMs = 4500): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": BROWSER_USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, text: "" };
    const text = await res.text();
    return { ok: true, text: text.slice(0, 50000) };
  } catch {
    return { ok: false, text: "" };
  }
}

export function parseContentVelocity(
  sitemapXml: string,
  rssXml: string,
  nowMs = Date.now()
): ContentVelocity {
  const maxFutureMs = nowMs + 86_400_000;
  const ninetyDaysMs = 90 * 86_400_000;
  const timestamps: number[] = [];

  const collectMatches = (text: string, regex: RegExp) => {
    if (!text) return;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      const parsed = Date.parse(m[1].trim());
      if (!Number.isNaN(parsed) && parsed > 0 && parsed <= maxFutureMs) {
        timestamps.push(parsed);
      }
    }
  };

  collectMatches(sitemapXml, /<lastmod>\s*([^<]+?)\s*<\/lastmod>/gi);
  collectMatches(rssXml, /<pubDate>\s*([^<]+?)\s*<\/pubDate>/gi);
  collectMatches(rssXml, /<updated>\s*([^<]+?)\s*<\/updated>/gi);

  const hasRssFeed =
    Boolean(rssXml) && (/<rss[\s>]/i.test(rssXml) || /<feed[\s>]/i.test(rssXml) || /<channel[\s>]/i.test(rssXml));

  if (timestamps.length === 0) {
    return {
      latestUpdateDate: null,
      daysSinceLastUpdate: null,
      updatesLast90Days: 0,
      totalDatedUrls: 0,
      hasRssFeed,
      status: "Unknown",
    };
  }

  const latestMs = Math.max(...timestamps);
  const daysSinceLastUpdate = Math.max(0, Math.floor((nowMs - latestMs) / 86_400_000));
  const updatesLast90Days = timestamps.filter((ts) => nowMs - ts <= ninetyDaysMs).length;

  let status: ContentVelocity["status"] = "Dormant (180d+)";
  if (daysSinceLastUpdate <= 30) status = "Active (<30d)";
  else if (daysSinceLastUpdate <= 90) status = "Moderate (30-90d)";
  else if (daysSinceLastUpdate <= 180) status = "Stale (90-180d)";

  return {
    latestUpdateDate: new Date(latestMs).toISOString().slice(0, 10),
    daysSinceLastUpdate,
    updatesLast90Days,
    totalDatedUrls: timestamps.length,
    hasRssFeed,
    status,
  };
}

async function queryCrtShSubdomains(rootDomain: string): Promise<string[]> {
  try {
    const res = await fetch(`https://crt.sh/?q=%25.${encodeURIComponent(rootDomain)}&output=json`, {
      method: "GET",
      headers: { "User-Agent": BROWSER_USER_AGENT },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ name_value?: string }>;
    if (!Array.isArray(data)) return [];
    const suffix = `.${rootDomain.toLowerCase()}`;
    const wwwHost = `www.${rootDomain.toLowerCase()}`;
    const unique = new Set<string>();
    for (const entry of data) {
      if (!entry?.name_value) continue;
      for (const raw of entry.name_value.split(/\r?\n/)) {
        const host = raw.trim().toLowerCase().replace(/^\*\./, "");
        if (host && host.endsWith(suffix) && host !== rootDomain.toLowerCase() && host !== wwwHost) {
          unique.add(host);
        }
      }
    }
    return Array.from(unique).sort().slice(0, 15);
  } catch {
    return [];
  }
}

export async function analyzeDigitalFootprint(
  target: ResolvedTarget,
  html = "",
  headers?: Headers
): Promise<DigitalFootprintResult> {
  const [robotsRes, sitemapRes, llmsRes, feedRes, ctSubdomains, subdomainRes] = await Promise.all([
    fetchTextSafe(`${target.url}/robots.txt`),
    fetchTextSafe(`${target.url}/sitemap.xml`),
    fetchTextSafe(`${target.url}/llms.txt`),
    fetchTextSafe(`${target.url}/feed`, 3500).then((r) => (r.ok ? r : fetchTextSafe(`${target.url}/rss.xml`, 3500))),
    queryCrtShSubdomains(target.rootDomain),
    Promise.all(
      SUBDOMAINS.map(async (sub): Promise<SubdomainProbe> => {
        const host = `${sub}.${target.rootDomain}`;
        try {
          await dns.lookup(host);
          return { subdomain: sub, host, resolves: true };
        } catch {
          return { subdomain: sub, host, resolves: false };
        }
      })
    ),
  ]);

  const contentVelocity = parseContentVelocity(sitemapRes.text, feedRes.ok ? feedRes.text : "");

  const aiCrawlers = AI_BOTS.map((bot) => evaluateRobotsForBot(robotsRes.text, bot));

  // Parse JSON-LD structured data
  const jsonLdTypes = new Set<string>();
  if (html) {
    const $ = cheerio.load(html);
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const raw = $(el).text().trim();
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const collect = (node: unknown) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            node.forEach(collect);
            return;
          }
          const rec = node as Record<string, unknown>;
          if (typeof rec["@type"] === "string") jsonLdTypes.add(rec["@type"]);
          if (Array.isArray(rec["@type"])) {
            rec["@type"].forEach((t) => typeof t === "string" && jsonLdTypes.add(t));
          }
          if (Array.isArray(rec["@graph"])) rec["@graph"].forEach(collect);
        };
        collect(parsed);
      } catch {
        // ignore malformed JSON-LD
      }
    });
  }

  // MarTech & Paid GTM Fingerprinting
  const lowerHtml = html.toLowerCase();
  const serverHeader = (headers?.get("server") || "").toLowerCase();
  const poweredBy = (headers?.get("x-powered-by") || "").toLowerCase();
  const cfRay = headers?.get("cf-ray");
  const xVercel = headers?.get("x-vercel-id");
  const xAmzCf = headers?.get("x-amz-cf-id");

  const crmAndMap: string[] = [];
  if (lowerHtml.includes("hs-scripts.com") || lowerHtml.includes("js.hsforms.net") || lowerHtml.includes("hubspot")) {
    crmAndMap.push("HubSpot");
  }
  if (lowerHtml.includes("munchkin.marketo") || lowerHtml.includes("marketo")) crmAndMap.push("Marketo");
  if (lowerHtml.includes("pardot.com") || lowerHtml.includes("pi.pardot")) crmAndMap.push("Pardot");
  if (lowerHtml.includes("salesforce") || lowerHtml.includes("force.com")) crmAndMap.push("Salesforce");

  const analytics: string[] = [];
  if (lowerHtml.includes("googletagmanager.com/gtm.js")) analytics.push("Google Tag Manager");
  if (lowerHtml.includes("googletagmanager.com/gtag/js") || lowerHtml.includes("google-analytics.com")) {
    analytics.push("GA4 / Google Analytics");
  }
  if (lowerHtml.includes("posthog")) analytics.push("PostHog");
  if (lowerHtml.includes("cdn.segment.com") || lowerHtml.includes("analytics.js")) analytics.push("Segment");
  if (lowerHtml.includes("mixpanel")) analytics.push("Mixpanel");
  if (lowerHtml.includes("amplitude")) analytics.push("Amplitude");
  if (lowerHtml.includes("plausible.io")) analytics.push("Plausible");
  if (lowerHtml.includes("clarity.ms")) analytics.push("Microsoft Clarity");
  if (lowerHtml.includes("hotjar")) analytics.push("Hotjar");

  const adPixels: string[] = [];
  if (lowerHtml.includes("snap.licdn.com") || lowerHtml.includes("linkedin insight") || lowerHtml.includes("_linkedin_partner_id")) {
    adPixels.push("LinkedIn Insight Tag");
  }
  if (lowerHtml.includes("googleadservices.com") || lowerHtml.includes("aw-")) adPixels.push("Google Ads");
  if (lowerHtml.includes("connect.facebook.net") || lowerHtml.includes("fbq(")) adPixels.push("Meta Pixel");
  if (lowerHtml.includes("static.ads-twitter.com") || lowerHtml.includes("twq(")) adPixels.push("X / Twitter Pixel");

  const hostingCdn: string[] = [];
  if (cfRay || serverHeader.includes("cloudflare")) hostingCdn.push("Cloudflare");
  if (xVercel || serverHeader.includes("vercel")) hostingCdn.push("Vercel");
  if (xAmzCf || serverHeader.includes("cloudfront")) hostingCdn.push("AWS CloudFront");
  if (serverHeader.includes("netlify")) hostingCdn.push("Netlify");
  if (headers?.get("x-served-by")?.toLowerCase().includes("fastly") || serverHeader.includes("fastly")) {
    hostingCdn.push("Fastly");
  }

  const cmsAndFramework: string[] = [];
  if (lowerHtml.includes("__next") || poweredBy.includes("next.js")) cmsAndFramework.push("Next.js");
  if (lowerHtml.includes("webflow") || lowerHtml.includes("website-files.com")) cmsAndFramework.push("Webflow");
  if (lowerHtml.includes("wp-content") || lowerHtml.includes("wp-includes")) cmsAndFramework.push("WordPress");
  if (lowerHtml.includes("framerusercontent.com") || lowerHtml.includes("framer")) cmsAndFramework.push("Framer");
  if (lowerHtml.includes("gatsby")) cmsAndFramework.push("Gatsby");
  if (lowerHtml.includes("shopify")) cmsAndFramework.push("Shopify");

  const hasLlmsTxt =
    llmsRes.ok && llmsRes.text.trim().length > 20 && !llmsRes.text.trim().toLowerCase().startsWith("<!doctype html");

  return {
    hasRobotsTxt: robotsRes.ok && robotsRes.text.length > 0 && !robotsRes.text.trim().toLowerCase().startsWith("<!doctype html"),
    hasSitemapXml: sitemapRes.ok && (sitemapRes.text.includes("<urlset") || sitemapRes.text.includes("<sitemapindex")),
    hasLlmsTxt,
    aiCrawlers,
    jsonLdTypes: Array.from(jsonLdTypes),
    martech: {
      crmAndMap,
      analytics,
      adPixels,
      hostingCdn,
      cmsAndFramework,
    },
    subdomains: subdomainRes,
    ctSubdomains,
    contentVelocity,
  };
}
