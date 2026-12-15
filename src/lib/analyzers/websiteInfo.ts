import { publicFetch } from "../publicWeb";
import * as cheerio from "cheerio";
import type { BrokenLinkSample, KeyPageProbe, ResolvedTarget, WebsiteInfoResult } from "../types";

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface FetchedPage {
  source?: "firecrawl";
  markdown?: string;
  originalHtml?: string;
  originAvailable?: boolean;
  ok: boolean;
  status: number | null;
  finalUrl: string;
  html: string;
  headers: Headers;
  error?: string;
}

export async function fetchPageHtml(url: string, timeoutMs = 10000): Promise<FetchedPage> {
  try {
    const res = await publicFetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const html = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url || url,
      html,
      headers: res.headers,
    };
  } catch (err) {
    // Fallback to HTTP if HTTPS fails with network/TLS error
    if (url.startsWith("https://")) {
      try {
        const httpUrl = url.replace(/^https:\/\//, "http://");
        const res = await publicFetch(httpUrl, {
          method: "GET",
          redirect: "follow",
          headers: { "User-Agent": BROWSER_USER_AGENT },
          signal: AbortSignal.timeout(Math.min(timeoutMs, 6000)),
        });
        const html = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          finalUrl: res.url || httpUrl,
          html,
          headers: res.headers,
        };
      } catch {
        // Return original error below
      }
    }
    return {
      ok: false,
      status: null,
      finalUrl: url,
      html: "",
      headers: new Headers(),
      error: err instanceof Error ? err.message : "Failed to fetch website HTML",
    };
  }
}

async function probePath(baseUrl: string, path: string): Promise<KeyPageProbe> {
  const targetUrl = new URL(path, baseUrl).toString();
  try {
    const res = await publicFetch(targetUrl, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": BROWSER_USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    // Some servers return 405 on HEAD
    if (res.status === 405) {
      const getRes = await publicFetch(targetUrl, {
        method: "GET",
        redirect: "follow",
        headers: { "User-Agent": BROWSER_USER_AGENT },
        signal: AbortSignal.timeout(4000),
      });
      return {
        path,
        url: targetUrl,
        exists: getRes.ok && new URL(getRes.url).pathname !== "/",
        status: getRes.status,
      };
    }
    return {
      path,
      url: targetUrl,
      exists: res.ok && new URL(res.url).pathname !== "/",
      status: res.status,
    };
  } catch {
    return { path, url: targetUrl, exists: false, status: null };
  }
}

export function extractBrandNameFromHtml(html: string, fallbackName: string, rootDomain: string): string {
  if (!html) return fallbackName;
  const $ = cheerio.load(html);
  const stem = rootDomain
    .split(".")[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const clean = (raw: unknown) =>
    typeof raw === "string"
      ? raw
          .replace(/\s+/g, " ")
          .replace(
            /\s*(?:©|®|™|\b(?:all rights reserved|inc\.?|llc|ltd\.?|pvt\.?\s*ltd\.?|gmbh|corp\.?))\s*$/gi,
            "",
          )
          .trim()
      : "";
  const plausible = (candidate: string) => {
    if (candidate.length < 2 || candidate.length > 48) return false;
    if (
      /^(home|welcome|index|official site|official website|untitled|page not found|just a moment)$/i.test(
        candidate,
      )
    )
      return false;
    if (candidate.split(/\s+/).length > 5) return false;
    return true;
  };

  // 1. JSON-LD Organization / WebSite name
  let jsonLdBrand = "";
  $('script[type="application/ld+json"]').each((_, el) => {
    if (jsonLdBrand) return;
    try {
      const parsed = JSON.parse($(el).text().trim());
      const visit = (node: unknown) => {
        if (!node || typeof node !== "object" || jsonLdBrand) return;
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        const rec = node as Record<string, unknown>;
        const types = [rec["@type"]].flat().map((t) => String(t || ""));
        if (
          types.some((t) => /^(Organization|Corporation|LocalBusiness|SoftwareApplication|WebSite)$/i.test(t)) &&
          typeof rec.name === "string"
        ) {
          const name = clean(rec.name);
          if (plausible(name)) jsonLdBrand = name;
        }
        if (Array.isArray(rec["@graph"])) rec["@graph"].forEach(visit);
      };
      visit(parsed);
    } catch {
      // ignore malformed JSON-LD
    }
  });
  if (jsonLdBrand) return jsonLdBrand;

  // 2. OpenGraph site_name or application-name
  for (const raw of [
    $('meta[property="og:site_name"]').attr("content"),
    $('meta[name="application-name"]').attr("content"),
    $('meta[name="apple-mobile-web-app-title"]').attr("content"),
  ]) {
    const candidate = clean(raw);
    if (plausible(candidate)) return candidate;
  }

  // 3. Title tag segment matching domain stem
  const titleText = $("title").first().text().replace(/\s+/g, " ").trim();
  if (titleText) {
    const segments = titleText
      .split(/\s+(?:[|—–·•]|-\s|\s-)\s+|\s*[|—–]\s*/)
      .map((s) => clean(s))
      .filter(plausible);
    const matching = segments.find(
      (s) =>
        stem.length >= 2 &&
        s
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .includes(stem),
    );
    if (matching) return matching;
  }

  // 4. Footer copyright brand
  const footerText = $("footer").text().replace(/\s+/g, " ");
  const copyMatch = footerText.match(
    /(?:©|copyright)\s*(?:20\d{2}\s*[-–]?\s*)?(?:20\d{2}\s+)?([A-Z][A-Za-z0-9&.\- ]{1,40}?)(?:\.|,|\||all rights|\s{2,}|$)/i,
  );
  if (copyMatch) {
    const candidate = clean(copyMatch[1]);
    if (
      plausible(candidate) &&
      stem.length >= 2 &&
      candidate
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .includes(stem)
    ) {
      return candidate;
    }
  }

  return fallbackName;
}

export function hasHomepageEvidence(page: FetchedPage, parsed?: cheerio.CheerioAPI) {
  if (!page.ok || page.status === null || page.status >= 400 || !page.html.trim()) return false;
  const type = page.headers.get("content-type");
  if (type && !/html/i.test(type)) return false;
  if (
    /<(title|h1)\b[^>]*>\s*(just a moment|attention required|access denied|captcha|verify (?:that )?you are human|403 forbidden|404(?: not found)?\b|page not found|checking your browser)/i.test(
      page.html,
    )
  )
    return false;
  // An empty client-rendered shell cannot establish that buyer-facing content is absent.
  const $ = parsed || cheerio.load(page.html);
  const body = $("body").clone();
  body.find("script,style,noscript,svg").remove();
  const sample = body.text().replace(/\s+/g, " ").trim();
  return (
    sample.length >= 12 &&
    !/^(?:please )?(?:enable javascript|verify (?:that )?you are (?:a )?human|checking (?:your )?browser|access denied|please verify your identity)\b/i.test(
      sample,
    )
  );
}

export async function analyzeWebsiteInfo(
  target: ResolvedTarget,
  prefetched?: FetchedPage,
  probe: typeof probePath = probePath,
  loadPage: (url: string) => Promise<FetchedPage> = (url) => fetchPageHtml(url, 4000),
): Promise<WebsiteInfoResult> {
  const page = prefetched || (await fetchPageHtml(target.url));
  const empty: WebsiteInfoResult = {
    reachable: false,
    statusCode: page.status,
    finalUrl: page.finalUrl,
    error: page.error,
    title: "",
    metaDescription: "",
    canonical: "",
    ogTitle: "",
    ogDescription: "",
    ogImage: "",
    h1: [],
    h2: [],
    h3Count: 0,
    heroText: "",
    bodyTextSample: "",
    aboutPageText: "",
    wordCount: 0,
    totalImages: 0,
    imagesWithAlt: 0,
    altCoveragePct: 0,
    keyPages: [],
    internalLinkSample: [],
    funnel: {
      primaryCtas: [],
      hasDemoCta: false,
      hasTrialCta: false,
      hasContactCta: false,
      hasPublicPricing: false,
      bookingTools: [],
      chatTools: [],
      formCount: 0,
      maxFormFields: 0,
      embeddedFormTools: [],
      interactiveDemoTools: [],
      ctaIntentTier: "Missing",
      frictionLevel: "High",
    },
    trust: {
      hasCaseStudies: false,
      hasCustomerLogos: false,
      reviewBadges: [],
      complianceMarkers: [],
      hasTrustCenter: false,
      hasTestimonials: false,
    },
    growth: {
      careersPageExists: false,
      atsTools: [],
    },
  };

  const $ = cheerio.load(page.html);
  if (!hasHomepageEvidence(page, $)) {
    return {
      ...empty,
      error:
        "Insufficient homepage evidence" +
        (page.status ? " (HTTP " + page.status + ")" : "") +
        ". Check the URL or retry later.",
    };
  }

  const rawHtmlLower = page.html.toLowerCase();
  const brandName = extractBrandNameFromHtml(page.html, target.companyName, target.rootDomain);

  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  const metaDescription = ($('meta[name="description"]').attr("content") || "").trim();
  const canonical = ($('link[rel="canonical"]').attr("href") || "").trim();
  const ogTitle = ($('meta[property="og:title"]').attr("content") || "").trim();
  const ogDescription = ($('meta[property="og:description"]').attr("content") || "").trim();
  const ogImage = ($('meta[property="og:image"]').attr("content") || "").trim();

  const h1 = $("h1")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean)
    .slice(0, 5);
  const h2 = $("h2")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean)
    .slice(0, 12);
  const h3Count = $("h3").length;

  // Extract visible body text
  const $bodyClone = $("body").clone();
  $bodyClone.find("script, style, noscript, svg").remove();
  const bodyText = $bodyClone.text().replace(/\s+/g, " ").trim();
  const words = bodyText ? bodyText.split(" ") : [];
  const wordCount = words.length;
  const bodyTextSample = (page.markdown || bodyText).slice(0, 2500);

  // Extract hero / above-the-fold text from the cleaned clone (no inline <style>/<script> CSS leaks)
  const heroCandidate =
    $bodyClone.find("main section").first().text().replace(/\s+/g, " ").trim() ||
    $bodyClone.find("header").next().text().replace(/\s+/g, " ").trim() ||
    `${h1.join(" ")} ${h2.slice(0, 2).join(" ")}`.trim();
  const heroText = (heroCandidate || bodyTextSample).slice(0, 700);

  // Image alt coverage
  const images = $("img");
  const totalImages = images.length;
  let imagesWithAlt = 0;
  images.each((_, el) => {
    const alt = $(el).attr("alt");
    if (alt !== undefined && alt.trim().length > 0) imagesWithAlt += 1;
  });
  const altCoveragePct = totalImages > 0 ? Math.round((imagesWithAlt / totalImages) * 100) : 100;

  // Navigation-aware key B2B pages: inspect real same-origin links first, then probe missing canonical paths
  const NAV_SYNONYMS: Array<{ canonical: string; regex: RegExp }> = [
    { canonical: "/pricing", regex: /^\/(pricing|plans|packages)\/?$/i },
    { canonical: "/about", regex: /^\/(about(?:-us)?|company|who-we-are|our-story)\/?$/i },
    { canonical: "/solutions", regex: /^\/(solutions|industries|use-cases|capabilities)\/?$/i },
    { canonical: "/services", regex: /^\/(services|what-we-do|offerings|expertise)\/?$/i },
    { canonical: "/products", regex: /^\/(products?|platform|hardware|modules)\/?$/i },
    { canonical: "/security", regex: /^\/(security|trust|trust-center|compliance|privacy-and-security)\/?$/i },
    {
      canonical: "/contact",
      regex: /^\/(contact(?:-us)?|get-in-touch|book-a-demo|demo|request-quote|rfq|inquire)\/?$/i,
    },
    {
      canonical: "/case-studies",
      regex: /^\/(case-studies|work|our-work|portfolio|projects|success-stories)\/?$/i,
    },
    { canonical: "/customers", regex: /^\/(customers|clients|testimonials|partners)\/?$/i },
    { canonical: "/careers", regex: /^\/(careers|jobs|join-us|we-are-hiring)\/?$/i },
  ];

  const navMatchedUrls = new Map<string, string>();
  const linkedPages = new Map<string, string>();
  let pageOrigin = "";
  try {
    pageOrigin = new URL(page.finalUrl).origin;
  } catch {
    pageOrigin = target.url;
  }
  $("a[href]").each((_, el) => {
    try {
      const rawHref = ($(el).attr("href") || "").trim();
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:"))
        return;
      const link = new URL(rawHref, page.finalUrl);
      if (link.origin !== pageOrigin) return;
      for (const spec of NAV_SYNONYMS) {
        if (!navMatchedUrls.has(spec.canonical) && spec.regex.test(link.pathname)) {
          const full = link.origin + link.pathname;
          navMatchedUrls.set(spec.canonical, full);
          linkedPages.set(spec.canonical, full);
        }
      }
    } catch {
      /* Ignore malformed links. */
    }
  });

  const keyPaths = NAV_SYNONYMS.map((s) => s.canonical);
  const keyPages = await Promise.all(
    keyPaths.map(async (p): Promise<KeyPageProbe> => {
      const navUrl = navMatchedUrls.get(p);
      if (navUrl) {
        return { path: p, url: navUrl, exists: true, status: 200 };
      }
      return probe(page.finalUrl, p);
    }),
  );

  // Fetch descriptive text from first available company/offering page to understand industry & niche
  let aboutPageText = "";
  const descriptiveCandidates = ["/about", "/solutions", "/services", "/products"];
  for (const path of descriptiveCandidates) {
    const match = keyPages.find((p) => p.path === path && p.exists);
    const url = linkedPages.get(path) ?? match?.url;
    if (!url) continue;
    const subPage = await loadPage(url);
    if (subPage.ok && subPage.html) {
      const $sub = cheerio.load(subPage.html);
      $sub("script, style, noscript, svg, nav, footer").remove();
      const txt = subPage.markdown || $sub("body").text().replace(/\s+/g, " ").trim();
      if (txt.length >= 80) {
        aboutPageText = txt.slice(0, 1500);
        break;
      }
    }
  }

  // Broken internal link sample (up to 8)
  const internalUrls = new Set<string>();
  let origin = "";
  try {
    origin = new URL(page.finalUrl).origin;
  } catch {
    origin = target.url;
  }
  $("a[href]").each((_, el) => {
    if (internalUrls.size >= 8) return;
    const href = ($(el).attr("href") || "").trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
    try {
      const resolved = new URL(href, page.finalUrl);
      if (resolved.origin === origin && resolved.pathname !== "/") {
        internalUrls.add(resolved.toString());
      }
    } catch {
      // ignore invalid href
    }
  });

  const internalLinkSample: BrokenLinkSample[] = await Promise.all(
    Array.from(internalUrls).map(async (linkUrl) => {
      try {
        const res = await publicFetch(linkUrl, {
          method: "HEAD",
          redirect: "follow",
          headers: { "User-Agent": BROWSER_USER_AGENT },
          signal: AbortSignal.timeout(3500),
        });
        const ok = res.status < 400 || res.status === 405;
        return { url: linkUrl, status: res.status, ok };
      } catch {
        return { url: linkUrl, status: null, ok: false };
      }
    }),
  );

  // Funnel & Lead-Capture detection
  const ctaTexts: string[] = [];
  $("a, button").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t.length >= 2 && t.length <= 42) {
      if (
        /(demo|trial|get started|book|schedule|contact|talk to sales|pricing|sign up|start free|request|quote|rfq|estimate|consultation|get in touch|reach out|try free|start building|enquire|inquire)/i.test(
          t,
        )
      ) {
        ctaTexts.push(t);
      }
    }
  });
  const primaryCtas = Array.from(new Set(ctaTexts)).slice(0, 10);
  const allCtaJoined = ctaTexts.join(" ").toLowerCase();

  const hasDemoCta = /(book a demo|request a demo|get a demo|watch demo|live demo|demo|talk to sales)/i.test(
    allCtaJoined,
  );
  const hasTrialCta = /(free trial|start free|try free|start building|sign up free|get started)/i.test(
    allCtaJoined,
  );
  const hasContactCta =
    /(contact|talk to sales|get in touch|reach out|quote|rfq|estimate|consultation|enquire|inquire)/i.test(
      allCtaJoined,
    ) || keyPages.some((p) => p.path === "/contact" && p.exists);
  const hasPublicPricing =
    keyPages.some((p) => p.path === "/pricing" && p.exists) ||
    /\$\d+(\.\d{2})?\s*(\/|per)\s*(mo|month|user|seat|year)/i.test(bodyText);

  const bookingTools: string[] = [];
  if (rawHtmlLower.includes("calendly.com")) bookingTools.push("Calendly");
  if (rawHtmlLower.includes("chilipiper.com")) bookingTools.push("Chili Piper");
  if (rawHtmlLower.includes("meetings.hubspot.com") || rawHtmlLower.includes("hs-meetings")) {
    bookingTools.push("HubSpot Meetings");
  }
  if (rawHtmlLower.includes("savvycal.com")) bookingTools.push("SavvyCal");
  if (rawHtmlLower.includes("cal.com/")) bookingTools.push("Cal.com");

  const chatTools: string[] = [];
  if (rawHtmlLower.includes("intercom") || rawHtmlLower.includes("widget.intercom.io")) chatTools.push("Intercom");
  if (rawHtmlLower.includes("js.driftt.com") || rawHtmlLower.includes("drift.com")) chatTools.push("Drift");
  if (rawHtmlLower.includes("zendesk") || rawHtmlLower.includes("zdassets.com")) chatTools.push("Zendesk");
  if (rawHtmlLower.includes("crisp.chat")) chatTools.push("Crisp");
  if (rawHtmlLower.includes("hs-scripts.com") || rawHtmlLower.includes("hubspot-messages")) {
    chatTools.push("HubSpot Chat");
  }
  if (rawHtmlLower.includes("qualified.com")) chatTools.push("Qualified");

  if (rawHtmlLower.includes("oncehub.com") || rawHtmlLower.includes("scheduleonce")) bookingTools.push("OnceHub");
  if (rawHtmlLower.includes("acuityscheduling.com")) bookingTools.push("Acuity Scheduling");
  if (rawHtmlLower.includes("tidycal.com")) bookingTools.push("TidyCal");
  if (rawHtmlLower.includes("default.com")) bookingTools.push("Default");

  if (rawHtmlLower.includes("tidio.co")) chatTools.push("Tidio");
  if (rawHtmlLower.includes("livechatinc.com")) chatTools.push("LiveChat");
  if (rawHtmlLower.includes("freshchat") || rawHtmlLower.includes("wchat.freshchat.com"))
    chatTools.push("Freshchat");
  if (rawHtmlLower.includes("tawk.to")) chatTools.push("Tawk.to");

  // JS-embedded lead-capture form builders (often render without static <form> tags)
  const embeddedFormTools: string[] = [];
  if (
    rawHtmlLower.includes("hbspt.forms.create") ||
    rawHtmlLower.includes("js.hsforms.net") ||
    rawHtmlLower.includes("hs-form")
  )
    embeddedFormTools.push("HubSpot Forms");
  if (rawHtmlLower.includes("mktoforms2") || rawHtmlLower.includes("mktoform"))
    embeddedFormTools.push("Marketo Forms");
  if (rawHtmlLower.includes("go.pardot.com") || rawHtmlLower.includes("pardotform"))
    embeddedFormTools.push("Pardot Forms");
  if (rawHtmlLower.includes("typeform.com")) embeddedFormTools.push("Typeform");
  if (rawHtmlLower.includes("tally.so")) embeddedFormTools.push("Tally");
  if (rawHtmlLower.includes("fillout.com")) embeddedFormTools.push("Fillout");
  if (rawHtmlLower.includes("jotform.com")) embeddedFormTools.push("Jotform");
  if (rawHtmlLower.includes("paperform.co")) embeddedFormTools.push("Paperform");
  if (rawHtmlLower.includes("feathery.io")) embeddedFormTools.push("Feathery");

  // Self-serve interactive product tour / sandbox tools
  const interactiveDemoTools: string[] = [];
  if (rawHtmlLower.includes("navattic.com")) interactiveDemoTools.push("Navattic");
  if (rawHtmlLower.includes("storylane.io")) interactiveDemoTools.push("Storylane");
  if (rawHtmlLower.includes("arcade.software")) interactiveDemoTools.push("Arcade");
  if (rawHtmlLower.includes("supademo.com")) interactiveDemoTools.push("Supademo");
  if (rawHtmlLower.includes("walnut.io") || rawHtmlLower.includes("onwalnut.com"))
    interactiveDemoTools.push("Walnut");
  if (rawHtmlLower.includes("consensus.app") || rawHtmlLower.includes("goconsensus.com"))
    interactiveDemoTools.push("Consensus");
  if (rawHtmlLower.includes("tourial.com")) interactiveDemoTools.push("Tourial");

  const forms = $("form");
  const salesForms = forms.filter(
    (_, el) =>
      !/search|subscribe|newsletter|career|apply|login|sign.in|job.application/i.test(
        [$(el).attr("action"), $(el).attr("id"), $(el).attr("role"), $(el).find("button").text()].join(" "),
      ),
  );
  const formCount = salesForms.length + (salesForms.length === 0 && embeddedFormTools.length > 0 ? 1 : 0);
  let maxFormFields = 0;
  salesForms.each((_, form) => {
    const count = $(form).find(
      'input:not([type="hidden"],[type="submit"],[type="button"],[type="reset"],[disabled]), select:not([disabled]), textarea:not([disabled])',
    ).length;
    if (count > maxFormFields) maxFormFields = count;
  });

  const ctaIntentTier: NonNullable<WebsiteInfoResult["funnel"]["ctaIntentTier"]> =
    hasDemoCta || hasTrialCta || interactiveDemoTools.length > 0
      ? "High-Intent"
      : hasContactCta
        ? "Consultative"
        : primaryCtas.length > 0
          ? "Passive"
          : "Missing";

  const frictionLevel: NonNullable<WebsiteInfoResult["funnel"]["frictionLevel"]> =
    (bookingTools.length > 0 || hasTrialCta || interactiveDemoTools.length > 0) && maxFormFields <= 5
      ? "Low"
      : maxFormFields > 6 || (!hasDemoCta && !hasTrialCta && !hasContactCta)
        ? "High"
        : "Moderate";

  // Trust & Social Proof detection
  const bodyLower = bodyText.toLowerCase();
  const hasCaseStudies =
    keyPages.some((p) => (p.path === "/case-studies" || p.path === "/customers") && p.exists) ||
    /(case stud|customer stor)/i.test(bodyLower);
  const hasCustomerLogos =
    /(trusted by|powering|used by|teams at|companies like|leading brands|customers)/i.test(bodyLower) ||
    $('[class*="logo" i] img, [id*="logo" i] img').length >= 3;

  const reviewBadges: string[] = [];
  if (/g2\.com|g2crowd|rated on g2|g2 leader/i.test(rawHtmlLower)) reviewBadges.push("G2");
  if (/capterra\.com|capterra/i.test(rawHtmlLower)) reviewBadges.push("Capterra");
  if (/trustpilot\.com|trustpilot/i.test(rawHtmlLower)) reviewBadges.push("Trustpilot");
  if (/trustradius\.com|trustradius/i.test(rawHtmlLower)) reviewBadges.push("TrustRadius");
  if (/gartner/i.test(bodyLower)) reviewBadges.push("Gartner");
  if (/clutch\.co|reviewed on clutch/i.test(rawHtmlLower)) reviewBadges.push("Clutch");
  if (/forrester/i.test(bodyLower)) reviewBadges.push("Forrester");

  const complianceMarkers: string[] = [];
  const combinedCertText = `${bodyLower}\n${aboutPageText.toLowerCase()}`;
  if (/soc\s*2/i.test(combinedCertText)) complianceMarkers.push("SOC 2");
  if (/iso\s*27001/i.test(combinedCertText)) complianceMarkers.push("ISO 27001");
  if (/iso\s*9001/i.test(combinedCertText)) complianceMarkers.push("ISO 9001");
  if (/iso\s*13485/i.test(combinedCertText)) complianceMarkers.push("ISO 13485");
  if (/iso\s*14001/i.test(combinedCertText)) complianceMarkers.push("ISO 14001");
  if (/iso\s*45001/i.test(combinedCertText)) complianceMarkers.push("ISO 45001");
  if (/\bce\s*(certified|mark|marking|compliant)\b/i.test(combinedCertText))
    complianceMarkers.push("CE Certified");
  if (/\bfcc\s*(certified|compliant|approved|part\s*15)\b/i.test(combinedCertText))
    complianceMarkers.push("FCC Certified");
  if (/\bul\s*(listed|certified|recognized)\b/i.test(combinedCertText)) complianceMarkers.push("UL Listed");
  if (/\brohs\b/i.test(combinedCertText)) complianceMarkers.push("RoHS");
  if (/\biec\s*\d{4,5}\b/i.test(combinedCertText)) complianceMarkers.push("IEC Standard");
  if (/\bitar\b/i.test(combinedCertText)) complianceMarkers.push("ITAR");
  if (/\bcmmi\b/i.test(combinedCertText)) complianceMarkers.push("CMMI");
  if (/\bas\s*9100\b/i.test(combinedCertText)) complianceMarkers.push("AS9100");
  if (/\biatf\s*16949\b/i.test(combinedCertText)) complianceMarkers.push("IATF 16949");
  if (/\bgdpr\b/i.test(combinedCertText)) complianceMarkers.push("GDPR");
  if (/\bhipaa\b/i.test(combinedCertText)) complianceMarkers.push("HIPAA");
  if (/\bccpa\b/i.test(combinedCertText)) complianceMarkers.push("CCPA");
  if (/\bpci[\s-]?dss\b/i.test(combinedCertText)) complianceMarkers.push("PCI DSS");

  const hasTrustCenter =
    keyPages.some((p) => p.path === "/security" && p.exists) ||
    /(trust center|security\.|vanta\.com|drata\.com|safe\.|trust\.)/i.test(rawHtmlLower);

  const hasTestimonials =
    /(testimonial|what our customers say|“|"[^"]{25,}"\s*[-–—])/i.test(bodyText) || $("blockquote").length > 0;

  // Hiring & Growth velocity signals
  const careersPageExists = keyPages.some((p) => p.path === "/careers" && p.exists);
  const atsTools: string[] = [];
  if (rawHtmlLower.includes("greenhouse.io")) atsTools.push("Greenhouse");
  if (rawHtmlLower.includes("lever.co")) atsTools.push("Lever");
  if (rawHtmlLower.includes("ashbyhq.com")) atsTools.push("Ashby");
  if (rawHtmlLower.includes("workable.com")) atsTools.push("Workable");
  if (rawHtmlLower.includes("bamboohr.com")) atsTools.push("BambooHR");
  if (rawHtmlLower.includes("smartrecruiters.com")) atsTools.push("SmartRecruiters");
  if (rawHtmlLower.includes("myworkdayjobs.com")) atsTools.push("Workday");
  if (rawHtmlLower.includes("rippling-ats") || rawHtmlLower.includes("ats.rippling.com"))
    atsTools.push("Rippling ATS");
  if (rawHtmlLower.includes("teamtailor.com")) atsTools.push("Teamtailor");
  if (rawHtmlLower.includes("recruitee.com")) atsTools.push("Recruitee");

  let hiringFocus: NonNullable<WebsiteInfoResult["growth"]["hiringFocus"]> = "Unverified";
  if (careersPageExists || atsTools.length > 0) {
    const gtmRoleMatch =
      /\b(account executive|sdr|bdr|sales development|enterprise sales|revenue operations|revops|demand gen|growth marketing|customer success)\b/i.test(
        bodyLower,
      );
    const engRoleMatch =
      /\b(software engineer|firmware engineer|hardware engineer|machine learning|product manager|devops|backend|frontend)\b/i.test(
        bodyLower,
      );
    hiringFocus =
      gtmRoleMatch && engRoleMatch
        ? "Balanced"
        : gtmRoleMatch
          ? "GTM & Sales"
          : engRoleMatch
            ? "Engineering & Product"
            : "Unverified";
  }

  return {
    reachable: true,
    contentSource: page.source ?? "direct",
    brandName,
    statusCode: page.status,
    finalUrl: page.finalUrl,
    error: page.error,
    title,
    metaDescription,
    canonical,
    ogTitle,
    ogDescription,
    ogImage,
    h1,
    h2,
    h3Count,
    heroText,
    bodyTextSample,
    aboutPageText,
    wordCount,
    totalImages,
    imagesWithAlt,
    altCoveragePct,
    keyPages,
    internalLinkSample,
    funnel: {
      primaryCtas,
      hasDemoCta,
      hasTrialCta,
      hasContactCta,
      hasPublicPricing,
      bookingTools,
      chatTools,
      formCount,
      maxFormFields,
      embeddedFormTools,
      interactiveDemoTools,
      ctaIntentTier,
      frictionLevel,
    },
    trust: {
      hasCaseStudies,
      hasCustomerLogos,
      reviewBadges,
      complianceMarkers,
      hasTrustCenter,
      hasTestimonials,
    },
    growth: {
      careersPageExists,
      atsTools,
      hiringFocus,
    },
  };
}
