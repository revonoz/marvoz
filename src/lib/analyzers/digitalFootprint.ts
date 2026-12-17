import { publicFetch } from "../publicWeb";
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

const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "PerplexityBot",
  "Google-Extended",
];
const SUBDOMAINS = ["docs", "blog", "status", "app", "trust"];

export function extractRobotsSitemaps(
  robotsText: string,
  rootDomain: string,
): string[] {
  if (!robotsText || /^\s*</.test(robotsText)) return [];
  const urls: string[] = [];
  for (const raw of robotsText.split(/\r?\n/)) {
    const match = raw
      .split("#")[0]
      .trim()
      .match(/^sitemap\s*:\s*(https?:\/\/\S+)$/i);
    if (!match) continue;
    try {
      const parsed = new URL(match[1]);
      if (
        (parsed.hostname === rootDomain ||
          parsed.hostname.endsWith(`.${rootDomain}`)) &&
        !urls.includes(parsed.href)
      ) {
        urls.push(parsed.href);
      }
    } catch {
      // ignore invalid sitemap URL
    }
  }
  return urls.slice(0, 3);
}

export function extractChildSitemapUrls(
  sitemapIndexXml: string,
  rootDomain: string,
): string[] {
  if (!sitemapIndexXml || !/<sitemapindex[\s>]/i.test(sitemapIndexXml))
    return [];
  const urls: string[] = [];
  const locRegex = /<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = locRegex.exec(sitemapIndexXml)) !== null) {
    try {
      const parsed = new URL(m[1].trim());
      if (
        (parsed.hostname === rootDomain ||
          parsed.hostname.endsWith(`.${rootDomain}`)) &&
        !urls.includes(parsed.href)
      ) {
        urls.push(parsed.href);
      }
    } catch {
      // ignore invalid URL
    }
  }
  // Prefer post/blog/page sitemaps first as they hold the freshest GTM content dates
  return urls
    .sort((a, b) => {
      const score = (u: string) =>
        /(post|blog|news|article|case|resource|page)/i.test(u) ? 0 : 1;
      return score(a) - score(b);
    })
    .slice(0, 2);
}

export function evaluateRobotsForBot(
  robotsText: string,
  bot: string,
): AiCrawlerStatus {
  // Evaluate only the homepage. Consecutive user-agent lines belong to the same group.
  const groups: { agents: string[]; rules: string[] }[] = [];
  for (const raw of robotsText.split(/\r?\n/)) {
    const [name, ...rest] = raw.split("#")[0].trim().split(":");
    const key = name.trim().toLowerCase(),
      value = rest.join(":").trim();
    const last = groups.at(-1);
    if (key === "user-agent") {
      if (!last || last.rules.length)
        groups.push({ agents: [value.toLowerCase()], rules: [] });
      else last.agents.push(value.toLowerCase());
    } else if (last && (key === "allow" || key === "disallow"))
      last.rules.push(key + ":" + value);
  }
  const exact = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
  const rules = (
    exact.length ? exact : groups.filter((g) => g.agents.includes("*"))
  ).flatMap((g) => g.rules);
  const applies = (name: string) =>
    rules.some((r) => [name + ":/", name + ":/*", name + ":/$"].includes(r));
  const blocked = applies("disallow") && !applies("allow");
  return {
    bot,
    allowed: !blocked,
    rule: blocked ? "Homepage disallowed" : "No matching homepage restriction",
  };
}

async function fetchTextSafe(
  url: string,
  timeoutMs = 4500,
): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await publicFetch(url, {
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
  nowMs = Date.now(),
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
    Boolean(rssXml) &&
    (/<rss[\s>]/i.test(rssXml) ||
      /<feed[\s>]/i.test(rssXml) ||
      /<channel[\s>]/i.test(rssXml));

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
  const daysSinceLastUpdate = Math.max(
    0,
    Math.floor((nowMs - latestMs) / 86_400_000),
  );
  const updatesLast90Days = timestamps.filter(
    (ts) => nowMs - ts <= ninetyDaysMs,
  ).length;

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
    const res = await fetch(
      `https://crt.sh/?q=%25.${encodeURIComponent(rootDomain)}&output=json`,
      {
        method: "GET",
        headers: { "User-Agent": BROWSER_USER_AGENT },
        signal: AbortSignal.timeout(4500),
      },
    );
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
        if (
          host &&
          host.endsWith(suffix) &&
          host !== rootDomain.toLowerCase() &&
          host !== wwwHost
        ) {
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
  headers?: Headers,
): Promise<DigitalFootprintResult> {
  const [robotsRes, sitemapRes, llmsRes, feedRes, ctSubdomains, subdomainRes] =
    await Promise.all([
      fetchTextSafe(`${target.url}/robots.txt`),
      fetchTextSafe(`${target.url}/sitemap.xml`),
      fetchTextSafe(`${target.url}/llms.txt`),
      fetchTextSafe(`${target.url}/feed`, 3500).then((r) =>
        r.ok ? r : fetchTextSafe(`${target.url}/rss.xml`, 3500),
      ),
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
        }),
      ),
    ]);

  let combinedSitemapXml = sitemapRes.ok ? sitemapRes.text : "";
  const robotsSitemaps = robotsRes.ok
    ? extractRobotsSitemaps(robotsRes.text, target.rootDomain)
    : [];
  if (!combinedSitemapXml && robotsSitemaps.length > 0) {
    const fallbackSitemap = await fetchTextSafe(robotsSitemaps[0], 3500);
    if (fallbackSitemap.ok) combinedSitemapXml = fallbackSitemap.text;
  }

  // Follow <sitemapindex> child sitemaps (Yoast, Webflow, HubSpot, Next.js) so contentVelocity sees real <lastmod> dates
  if (combinedSitemapXml && /<sitemapindex[\s>]/i.test(combinedSitemapXml)) {
    const childUrls = extractChildSitemapUrls(
      combinedSitemapXml,
      target.rootDomain,
    );
    if (childUrls.length > 0) {
      const childDocs = await Promise.all(
        childUrls.map((u) => fetchTextSafe(u, 3500)),
      );
      const childTexts = childDocs.filter((d) => d.ok).map((d) => d.text);
      if (childTexts.length > 0) {
        combinedSitemapXml = [combinedSitemapXml, ...childTexts].join("\n");
      }
    }
  }

  const contentVelocity = parseContentVelocity(
    combinedSitemapXml,
    feedRes.ok ? feedRes.text : "",
  );

  const aiCrawlers =
    !robotsRes.ok || /^\s*</.test(robotsRes.text)
      ? []
      : AI_BOTS.map((bot) => evaluateRobotsForBot(robotsRes.text, bot));

  // Parse JSON-LD structured data & entity graph completeness
  const jsonLdTypes = new Set<string>();
  let hasSameAsGraph = false;
  let ssrVisibleWords = 0;
  if (html) {
    const $ = cheerio.load(html);
    const $body = $("body").clone();
    $body.find("script, style, noscript, svg").remove();
    const visibleText = $body.text().replace(/\s+/g, " ").trim();
    ssrVisibleWords = visibleText ? visibleText.split(" ").length : 0;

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
            rec["@type"].forEach(
              (t) => typeof t === "string" && jsonLdTypes.add(t),
            );
          }
          if (
            (typeof rec.sameAs === "string" && rec.sameAs.startsWith("http")) ||
            (Array.isArray(rec.sameAs) && rec.sameAs.length > 0)
          ) {
            hasSameAsGraph = true;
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
  const martech = detectMartechFromHtml(html, headers);

  const hasLlmsTxt =
    llmsRes.ok &&
    llmsRes.text.trim().length > 20 &&
    !llmsRes.text.trim().startsWith("<");

  const hasSitemapXml =
    Boolean(combinedSitemapXml) &&
    (combinedSitemapXml.includes("<urlset") ||
      combinedSitemapXml.includes("<sitemapindex"));
  const allowedBotsCount = aiCrawlers.filter((c) => c.allowed).length;

  return {
    hasRobotsTxt:
      robotsRes.ok &&
      robotsRes.text.length > 0 &&
      !robotsRes.text.trim().startsWith("<"),
    hasSitemapXml,
    hasLlmsTxt,
    aiCrawlers,
    jsonLdTypes: Array.from(jsonLdTypes),
    martech,
    aiReadiness: {
      ssrReadable: ssrVisibleWords >= 60,
      hasEntityGraph:
        hasSameAsGraph &&
        Array.from(jsonLdTypes).some((t) =>
          /^(Organization|Corporation|SoftwareApplication|Product|Service)$/i.test(
            t,
          ),
        ),
      allowedBotsCount,
      totalBotsChecked: aiCrawlers.length,
    },
    subdomains: subdomainRes,
    ctSubdomains,
    contentVelocity,
  };
}

export function detectMartechFromHtml(
  html: string,
  headers?: Headers,
): DigitalFootprintResult["martech"] {
  const lowerHtml = html.toLowerCase();
  const serverHeader = (headers?.get("server") || "").toLowerCase();
  const poweredBy = (headers?.get("x-powered-by") || "").toLowerCase();
  const cfRay = headers?.get("cf-ray");
  const xVercel = headers?.get("x-vercel-id");
  const xAmzCf = headers?.get("x-amz-cf-id");

  const crmAndMap: string[] = [];
  if (
    lowerHtml.includes("hs-scripts.com") ||
    lowerHtml.includes("js.hsforms.net")
  ) {
    crmAndMap.push("HubSpot");
  }
  if (lowerHtml.includes("munchkin.marketo") || lowerHtml.includes("marketo"))
    crmAndMap.push("Marketo");
  if (lowerHtml.includes("pardot.com") || lowerHtml.includes("pi.pardot"))
    crmAndMap.push("Pardot");
  if (/https?:\/\/[\w.-]*\.(?:salesforce|force)\.com\//.test(lowerHtml))
    crmAndMap.push("Salesforce");

  const analytics: string[] = [];
  if (lowerHtml.includes("googletagmanager.com/gtm.js"))
    analytics.push("Google Tag Manager");
  if (
    lowerHtml.includes("googletagmanager.com/gtag/js") ||
    lowerHtml.includes("google-analytics.com")
  ) {
    analytics.push("GA4 / Google Analytics");
  }
  if (lowerHtml.includes("posthog")) analytics.push("PostHog");
  if (
    lowerHtml.includes("cdn.segment.com") ||
    lowerHtml.includes("analytics.js")
  )
    analytics.push("Segment");
  if (lowerHtml.includes("mixpanel")) analytics.push("Mixpanel");
  if (lowerHtml.includes("amplitude")) analytics.push("Amplitude");
  if (lowerHtml.includes("plausible.io")) analytics.push("Plausible");
  if (lowerHtml.includes("clarity.ms")) analytics.push("Microsoft Clarity");
  if (lowerHtml.includes("hotjar")) analytics.push("Hotjar");

  const adPixels: string[] = [];
  if (
    lowerHtml.includes("snap.licdn.com") ||
    lowerHtml.includes("linkedin insight") ||
    lowerHtml.includes("_linkedin_partner_id")
  ) {
    adPixels.push("LinkedIn Insight Tag");
  }
  if (
    lowerHtml.includes("googleadservices.com") ||
    /\baw-\d{5,}/i.test(lowerHtml)
  )
    adPixels.push("Google Ads");
  if (lowerHtml.includes("connect.facebook.net") || lowerHtml.includes("fbq("))
    adPixels.push("Meta Pixel");
  if (
    lowerHtml.includes("static.ads-twitter.com") ||
    lowerHtml.includes("twq(")
  )
    adPixels.push("X / Twitter Pixel");
  if (lowerHtml.includes("alb.reddit.com") || lowerHtml.includes("rdt("))
    adPixels.push("Reddit Pixel");
  if (lowerHtml.includes("bing.com/bat.js") || lowerHtml.includes("uetq"))
    adPixels.push("Microsoft / Bing Ads");
  if (
    lowerHtml.includes("analytics.tiktok.com") ||
    lowerHtml.includes("ttq.load")
  )
    adPixels.push("TikTok Pixel");

  if (
    lowerHtml.includes("customer.io") ||
    lowerHtml.includes("track.customer.io")
  )
    crmAndMap.push("Customer.io");
  if (
    lowerHtml.includes("activehosted.com") ||
    lowerHtml.includes("trackcmp.net")
  )
    crmAndMap.push("ActiveCampaign");
  if (lowerHtml.includes("klaviyo.com")) crmAndMap.push("Klaviyo");
  if (lowerHtml.includes("pipedrive")) crmAndMap.push("Pipedrive");
  if (
    lowerHtml.includes("zohocdn.com/salesiq") ||
    lowerHtml.includes("crm.zoho.")
  )
    crmAndMap.push("Zoho CRM");

  // Dark-Funnel ABM, Visitor Deanonymization & Outbound Intent Pixels
  const abmAndIntent: string[] = [];
  if (lowerHtml.includes("6sc.co") || lowerHtml.includes("6sense.com"))
    abmAndIntent.push("6sense");
  if (
    lowerHtml.includes("demandbase.com") ||
    lowerHtml.includes("tag.demandbase.com")
  )
    abmAndIntent.push("Demandbase");
  if (
    lowerHtml.includes("rb2b.com") ||
    lowerHtml.includes("ddwl4m2hdecbv.cloudfront.net")
  )
    abmAndIntent.push("RB2B");
  if (
    lowerHtml.includes("clearbit.com") ||
    lowerHtml.includes("reveal.clearbit.com") ||
    lowerHtml.includes("clearbitjs")
  )
    abmAndIntent.push("Clearbit Reveal");
  if (
    lowerHtml.includes("warmly.ai") ||
    lowerHtml.includes("opps-widget.getwarmly.com")
  )
    abmAndIntent.push("Warmly");
  if (lowerHtml.includes("factors.ai") || lowerHtml.includes("app.factors.ai"))
    abmAndIntent.push("Factors.ai");
  if (
    lowerHtml.includes("leadfeeder.com") ||
    lowerHtml.includes("lftracker") ||
    lowerHtml.includes("dealfront.com")
  )
    abmAndIntent.push("Dealfront / Leadfeeder");
  if (
    lowerHtml.includes("getkoala.com") ||
    lowerHtml.includes("cdn.getkoala.com")
  )
    abmAndIntent.push("Koala");
  if (lowerHtml.includes("apollo.io") || lowerHtml.includes("assets.apollo.io"))
    abmAndIntent.push("Apollo Tracker");
  if (
    lowerHtml.includes("commonroom.io") ||
    lowerHtml.includes("signals.commonroom.io")
  )
    abmAndIntent.push("Common Room");
  if (lowerHtml.includes("vector.co") || lowerHtml.includes("cdn.vector.co"))
    abmAndIntent.push("Vector");
  if (
    lowerHtml.includes("zoominfo.com") ||
    lowerHtml.includes("ws.zoominfo.com")
  )
    abmAndIntent.push("ZoomInfo WebSights");
  if (lowerHtml.includes("albacross.com")) abmAndIntent.push("Albacross");
  if (
    lowerHtml.includes("snitcher.com") ||
    lowerHtml.includes("radar.snitcher.com")
  )
    abmAndIntent.push("Snitcher");

  // Privacy & Enterprise Consent Management
  const consentAndCompliance: string[] = [];
  if (
    lowerHtml.includes("onetrust.com") ||
    lowerHtml.includes("cookielaw.org") ||
    lowerHtml.includes("optanon")
  )
    consentAndCompliance.push("OneTrust");
  if (lowerHtml.includes("cookiebot.com"))
    consentAndCompliance.push("Cookiebot");
  if (lowerHtml.includes("osano.com")) consentAndCompliance.push("Osano");
  if (
    lowerHtml.includes("usercentrics.eu") ||
    lowerHtml.includes("usercentrics.com")
  )
    consentAndCompliance.push("Usercentrics");
  if (lowerHtml.includes("cookieyes.com"))
    consentAndCompliance.push("CookieYes");
  if (lowerHtml.includes("trustarc.com")) consentAndCompliance.push("TrustArc");
  if (lowerHtml.includes("termly.io")) consentAndCompliance.push("Termly");

  const hostingCdn: string[] = [];
  if (cfRay || serverHeader.includes("cloudflare"))
    hostingCdn.push("Cloudflare");
  if (xVercel || serverHeader.includes("vercel")) hostingCdn.push("Vercel");
  if (xAmzCf || serverHeader.includes("cloudfront"))
    hostingCdn.push("AWS CloudFront");
  if (serverHeader.includes("netlify")) hostingCdn.push("Netlify");
  if (
    headers?.get("x-served-by")?.toLowerCase().includes("fastly") ||
    serverHeader.includes("fastly")
  ) {
    hostingCdn.push("Fastly");
  }

  const cmsAndFramework: string[] = [];
  if (lowerHtml.includes("__next") || poweredBy.includes("next.js"))
    cmsAndFramework.push("Next.js");
  if (lowerHtml.includes("webflow") || lowerHtml.includes("website-files.com"))
    cmsAndFramework.push("Webflow");
  if (lowerHtml.includes("wp-content") || lowerHtml.includes("wp-includes"))
    cmsAndFramework.push("WordPress");
  if (
    lowerHtml.includes("framerusercontent.com") ||
    lowerHtml.includes("framer")
  )
    cmsAndFramework.push("Framer");
  if (lowerHtml.includes("gatsby")) cmsAndFramework.push("Gatsby");
  if (lowerHtml.includes("shopify")) cmsAndFramework.push("Shopify");

  return {
    crmAndMap,
    analytics,
    adPixels,
    hostingCdn,
    cmsAndFramework,
    abmAndIntent,
    consentAndCompliance,
  };
}
