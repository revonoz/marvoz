import { classifyCompanyAndIcp, scoringSignals, businessFit } from "./ai";
import type { FullReport, CategoryKey, Confidence, Evidence } from "./types";

export function collectEvidence(report: FullReport): Evidence[] {
  const {
    websiteInfo: w,
    security: s,
    digitalFootprint: f,
    socialFootprint: soc,
    digitalAge: age,
    webResearch: web,
  } = report.analyzers;
  const base = classifyCompanyAndIcp(report.target, w);
  const { hasHighIntentCta, highFormFriction, linkedIn, verifiedExternal, linkedCount, consistency, brokenLinks } =
    scoringSignals(w, soc, base.isSaas);
  const fit = businessFit(w, base.companyProfile.industry);
  const list: Evidence[] = [];
  const add = (
    category: CategoryKey,
    title: string,
    status: Confidence,
    details: string,
    source = w.finalUrl,
    impact = "Context only",
  ) => {
    list.push({
      id: "E" + (list.length + 1),
      category,
      title,
      status,
      details,
      source,
      impact,
      observed: category === "socialFootprint" ? (soc.checkedAt ?? report.createdAt) : report.createdAt,
    });
  };
  const observations = (
    category: CategoryKey,
    label: string,
    observed: string,
    points: number,
    source = w.finalUrl,
  ) => {
    add(
      category,
      label,
      observed ? "Verified" : "Unknown",
      observed || "No matching evidence in the sampled pages.",
      source,
      observed ? "+" + points + " category points" : "No credit",
    );
  };
  observations("websiteInfo", "Homepage", w.reachable ? "HTTP " + w.statusCode : "", 18);
  observations("websiteInfo", "Search title", w.title.length >= 10 ? w.title : "", 10);
  observations("websiteInfo", "Search description", w.metaDescription.length >= 40 ? w.metaDescription : "", 10);
  observations("websiteInfo", "Primary headline", w.h1.length === 1 ? w.h1[0] : "", 8);
  observations(
    "websiteInfo",
    "Canonical and social title",
    w.canonical && w.ogTitle ? w.canonical + " · " + w.ogTitle : "",
    8,
  );
  const cta = w.funnel;
  add(
    "websiteInfo",
    "Conversion path",
    cta.primaryCtas.length || cta.hasContactCta ? "Verified" : "Unknown",
    cta.primaryCtas.join(" · ") ||
      (cta.hasContactCta ? "Contact page responded" : "No matching button in sampled HTML."),
    w.finalUrl,
    hasHighIntentCta ? "+16 category points" : "No CTA credit",
  );
  const pathway = base.isSaas ? cta.hasPublicPricing : w.aboutPageText.length >= 120 || cta.hasContactCta;
  add(
    "websiteInfo",
    base.isSaas ? "Public pricing" : "Company information or contact path",
    pathway ? "Inferred" : "Unknown",
    base.isSaas
      ? pathway
        ? "Matching pricing markers found."
        : "Pricing unconfirmed."
      : w.aboutPageText.slice(0, 180) ||
          (cta.hasContactCta ? "Contact option detected." : "No qualifying text or contact path."),
    w.finalUrl,
    pathway ? "+7 category points" : "No credit",
  );
  observations(
    "websiteInfo",
    "Meeting and interactive tour software",
    [...cta.bookingTools, ...(cta.interactiveDemoTools || [])].join(", "),
    6,
  );
  if (highFormFriction)
    add(
      "websiteInfo",
      "Inbound form friction",
      "Verified",
      cta.maxFormFields + " form fields detected without instant scheduling.",
      w.finalUrl,
      "-4 category points",
    );
  add(
    "websiteInfo",
    "Buyer proof",
    w.trust.hasCaseStudies || w.trust.hasCustomerLogos || w.trust.hasTestimonials ? "Inferred" : "Unknown",
    [
      w.trust.hasCaseStudies && "Case study signal",
      w.trust.hasCustomerLogos && "Customer logo signal",
      w.trust.hasTestimonials && "Quote signal",
    ]
      .filter(Boolean)
      .join(", ") || "No proof markers found.",
    w.finalUrl,
    w.trust.hasCaseStudies || w.trust.hasCustomerLogos || w.trust.hasTestimonials
      ? "+9 category points"
      : "No credit",
  );
  const trust = [...w.trust.complianceMarkers, ...(w.trust.hasTrustCenter ? ["Trust center"] : [])];
  add(
    "websiteInfo",
    "Trust and compliance language",
    trust.length ? "Inferred" : "Unknown",
    trust.join(", ") || "No matching markers.",
    w.finalUrl,
    trust.length ? "+8 category points" : "No credit",
  );
  if (brokenLinks)
    add(
      "websiteInfo",
      "Internal link errors",
      "Verified",
      brokenLinks + " sampled links returned errors.",
      w.finalUrl,
      "-" + Math.min(10, brokenLinks * 3) + " category points",
    );
  add(
    "websiteInfo",
    "B2B confidence",
    fit.signals ? "Inferred" : "Unknown",
    (fit.matched.join(" · ") || "No matching signals.") +
      (fit.consumer ? " · Consumer shopping language detected." : ""),
    w.finalUrl,
    "18 per signal, minus 25 for shopping language, capped at 95. Separate from the audit score.",
  );
  add(
    "websiteInfo",
    "Industry and buyer profile",
    w.reachable ? "Inferred" : "Unknown",
    report.scoring.companyProfile.industry + " · " + report.scoring.b2bReason + " " + w.heroText.slice(0, 180),
  );
  observations("security", "HTTPS", s.isHttps ? "Homepage served over HTTPS." : "", 20);
  observations(
    "security",
    "HTTP redirect",
    s.redirectsToHttps ? "HTTP redirects to HTTPS." : "",
    8,
    report.target.url.replace(/^https:/, "http:"),
  );
  const present = s.headers.filter((h) => h.present).length;
  add(
    "security",
    "Response header coverage",
    s.headers.length ? "Verified" : "Unknown",
    present + " of " + s.headers.length + " sampled headers present.",
    w.finalUrl,
    "+" + Math.round((28 * present) / Math.max(1, s.headers.length)) + " category points",
  );
  for (const h of s.headers)
    add(
      "security",
      h.name,
      h.present ? "Verified" : "Unknown",
      h.value || "Absent from sampled response.",
      w.finalUrl,
      "Part of the 28-point header check",
    );
  const mail = s.emailDeliverability;
  if (mail.spfEstimate !== undefined && mail.hasSpf)
    add(
      "security",
      "SPF evaluation",
      "Inferred",
      mail.spfEstimate +
        " estimated DNS lookups, including nested records" +
        (mail.spfIncomplete ? " (partial)." : "."),
      "DNS · " + report.target.rootDomain,
      "Validation signal only",
    );
  const spfPts = !mail.hasSpf
    ? 0
    : mail.spfStrictness === "invalid" || (mail.spfLookupCount ?? 0) > 10
      ? 2
      : mail.spfStrictness === "permissive" || mail.spfStrictness === "neutral"
        ? 3
        : 7;
  for (const [key, txt, n] of [
    ["MX", mail.mxRecords.join(", "), 8],
    ["SPF", mail.spfRecord, spfPts || 7],
    ["DMARC", mail.dmarcRecord, ["quarantine", "reject"].includes(mail.dmarcPolicy) ? 10 : 5],
    ["DKIM", mail.dkimSelectorsFound.join(", "), 5],
  ] as const)
    if (mail.dnsUnknown?.includes(key))
      add(
        "security",
        key,
        "Unknown",
        "DNS lookup unavailable.",
        "DNS · " + report.target.rootDomain,
        "Excluded from score",
      );
    else observations("security", key, txt, n, "DNS · " + report.target.rootDomain);
  add(
    "security",
    "TLS certificate",
    s.tls.valid ? "Verified" : "Unknown",
    s.tls.valid ? s.tls.issuer + " · " + s.tls.validTo : "Could not validate the certificate.",
    report.target.url,
    s.tls.valid ? "+14 category points" : "No credit",
  );
  for (const [path, ok] of [
    ["robots.txt", f.hasRobotsTxt],
    ["sitemap.xml", f.hasSitemapXml],
    ["llms.txt", f.hasLlmsTxt],
  ] as const)
    observations(
      "digitalFootprint",
      path,
      ok ? "Matching public file detected." : "",
      12,
      report.target.url + "/" + path,
    );
  const rules = f.aiCrawlers;
  add(
    "digitalFootprint",
    "AI crawler rules",
    rules.length ? "Inferred" : "Unknown",
    rules.map((c) => c.bot + " · " + c.rule).join(", ") || "No readable rules.",
    report.target.url + "/robots.txt",
    rules.length ? "+" + (rules.some((c) => !c.allowed) ? 3 : 10) + " category points" : "No credit",
  );
  const subs = f.subdomains.filter((sub) => sub.resolves);
  observations(
    "digitalFootprint",
    "Active subdomains",
    subs.map((sub) => sub.host).join(", "),
    Math.min(8, subs.length * 4),
    "DNS · " + report.target.rootDomain,
  );
  const fresh = f.contentVelocity;
  add(
    "digitalFootprint",
    "Recent publication activity",
    fresh?.latestUpdateDate ? "Inferred" : "Unknown",
    fresh?.latestUpdateDate || "No dated entry found.",
    report.target.url + "/sitemap.xml",
    fresh?.status === "Active (<30d)" ? "+4 category points" : "No credit",
  );
  observations("digitalFootprint", "Structured data", f.jsonLdTypes.join(", "), 14);
  for (const [label, tools, n] of [
    ["Analytics", f.martech.analytics, 14],
    ["CRM", f.martech.crmAndMap, 10],
    ["Ad & ABM pixels", [...f.martech.adPixels, ...(f.martech.abmAndIntent || [])], 8],
  ] as const)
    add(
      "digitalFootprint",
      label,
      tools.length ? "Inferred" : "Unknown",
      tools.join(", ") || "No matching HTML markers.",
      w.finalUrl,
      tools.length ? "+" + n + " category points" : "No credit",
    );
  const li = soc.profiles.find((p) => p.platform === "LinkedIn");
  add(
    "socialFootprint",
    "LinkedIn company profile",
    linkedIn || verifiedExternal ? "Verified" : "Unknown",
    linkedIn ? "Linked on the company website." : li?.note || "Profile unconfirmed.",
    li?.sourceUrl || li?.url || w.finalUrl,
    linkedIn || verifiedExternal ? "+45 category points" : "Excluded from scoring",
  );
  observations(
    "socialFootprint",
    "Linked profiles",
    linkedCount ? linkedCount + " distinct platforms found." : "",
    Math.min(40, linkedCount * 10),
  );
  add(
    "socialFootprint",
    "Handle consistency",
    consistency === "insufficient_data" ? "Unknown" : "Inferred",
    consistency === "insufficient_data" ? "Too few comparable handles." : consistency,
    w.finalUrl,
    consistency === "consistent"
      ? "+15 category points"
      : consistency === "mixed"
        ? "+5 category points"
        : "No credit",
  );
  if (!verifiedExternal && !linkedIn && linkedCount) {
    const raw =
      Math.min(40, linkedCount * 10) + (consistency === "consistent" ? 15 : consistency === "mixed" ? 5 : 0);
    add(
      "socialFootprint",
      "Partial coverage",
      "Inferred",
      "Only 55 points could be evaluated. The category score is scaled to 100 and its weight reduced.",
      w.finalUrl,
      "+" + (report.scoring.categories.socialFootprint.score - raw) + " category points",
    );
  }
  for (const p of soc.profiles)
    add(
      "socialFootprint",
      p.platform,
      p.status === "verified"
        ? "Verified"
        : p.status === "discovered"
          ? "Discovered"
          : p.status === "missing" || p.status === "unknown"
            ? "Unknown"
            : "Inferred",
      p.note + (p.statusCode ? " · HTTP " + p.statusCode : ""),
      p.url || w.finalUrl,
      p.external || p.status === "discovered" || p.status === "missing" || p.status === "unknown"
        ? "No on-site link credit"
        : "Counts toward on-site links",
    );
  add(
    "digitalAge",
    "Domain history",
    age.registeredAt ? "Verified" : age.earliestArchiveDate ? "Discovered" : "Unknown",
    age.registeredAt || age.earliestArchiveDate || "Registration and archive dates unavailable.",
    age.registeredAt
      ? "https://rdap.org/domain/" + report.target.rootDomain
      : "https://web.archive.org/web/*/" + report.target.domain,
    report.scoring.categories.digitalAge.weight
      ? "+" + report.scoring.categories.digitalAge.score + " category points"
      : "Excluded from score",
  );
  for (const source of web?.sources || [])
    add("websiteInfo", source.title, "Discovered", "Source returned by Gemini web research.", source.url);
  for (const text of [...report.scoring.topStrengths, ...report.scoring.criticalGaps]) {
    const category = Object.values(report.scoring.categories).find((c) =>
      [...c.strengths, ...c.issues].includes(text),
    );
    add(
      category?.key || "websiteInfo",
      text,
      "Inferred",
      category?.summary ||
        "AI synthesis of the website and research evidence. Review the observations before acting.",
      w.finalUrl,
      "Summary only",
    );
  }
  return list;
}
