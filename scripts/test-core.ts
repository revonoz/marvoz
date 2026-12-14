import { testFeatures } from "./test-features";
import type { AnalyzerBundle } from "../src/lib/ai";
import assert from "node:assert/strict";

import { buildDeterministicScoring } from "../src/lib/ai";
import { computeCreditsLeftUsd, estimateCostUsd, recordAiUsage, updateAiConfig } from "../src/lib/aiConfig";
import {
  extractChildSitemapUrls,
  extractRobotsSitemaps,
  parseContentVelocity,
} from "../src/lib/analyzers/digitalFootprint";
import { parseDmarcDetails, parseSpfPosture } from "../src/lib/analyzers/security";
import { extractAuthorityFromHits, extractLinkedInSerpSnippet } from "../src/lib/analyzers/socialDiscovery";
import { extractBrandNameFromHtml } from "../src/lib/analyzers/websiteInfo";
import {
  extractRootDomain,
  isPrivateOrReservedIp,
  resolveTarget,
  validateB2BDomain,
} from "../src/lib/analyzers/resolve";
import { fingerprintDnsStack } from "../src/lib/analyzers/security";
import { extractJsonObject, mergeDiscoveredSocialProfiles } from "../src/lib/analyzers/webResearch";
import {
  createClientSessionToken,
  parseClientSessionToken,
  verifyAccessCode,
  verifyAdminCode,
} from "../src/lib/auth";
import { createInviteCode, redeemInviteCode, setInviteRevoked } from "../src/lib/invites";
import {
  canSessionAccessReport,
  deleteReport,
  getReport,
  listAllReportsForAdmin,
  listReports,
  saveReport,
  stripReportForClient,
} from "../src/lib/storage";
import type { FullReport } from "../src/lib/types";

export async function main() {
  // 1. Root domain extraction
  assert.equal(extractRootDomain("www.app.stripe.com"), "stripe.com");
  assert.equal(extractRootDomain("sub.example.co.uk"), "example.co.uk");

  // 2. SSRF private/loopback IP rejection
  assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIp("10.0.0.5"), true);
  assert.equal(isPrivateOrReservedIp("192.168.1.1"), true);
  assert.equal(isPrivateOrReservedIp("172.16.0.1"), true);
  assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
  assert.equal(isPrivateOrReservedIp("::1"), true);
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);

  // 3. Strict B2B domain filter
  assert.equal(validateB2BDomain("gmail.com").allowed, false);
  assert.equal(validateB2BDomain("facebook.com").allowed, false);
  assert.equal(validateB2BDomain("medium.com").allowed, false);
  assert.equal(validateB2BDomain("localhost").allowed, false);
  assert.equal(validateB2BDomain("127.0.0.1").allowed, false);
  assert.equal(validateB2BDomain("stripe.com").allowed, true);
  assert.equal(validateB2BDomain("linear.app").allowed, true);

  // resolveTarget throws on blocked inputs
  await assert.rejects(() => resolveTarget("gmail.com"));
  await assert.rejects(() => resolveTarget("http://127.0.0.1:8080"));

  // 4. Auth verification (client, DEV-XXXX admin, signed per-client session token)
  assert.equal(verifyAccessCode(process.env.CLIENT_ACCESS_CODE!), true);
  assert.equal(verifyAccessCode("wrong-code"), false);
  assert.equal(verifyAdminCode(process.env.ADMIN_ACCESS_CODE!), true);
  assert.equal(verifyAdminCode("B2B-VIP-2026"), false);
  assert.equal(verifyAdminCode("DEV-0000"), false);

  const invA = await createInviteCode({});
  const tokA = createClientSessionToken(invA.code);
  const tokB = createClientSessionToken((await createInviteCode({})).code);
  const parsedA = parseClientSessionToken(tokA);
  const parsedB = parseClientSessionToken(tokB);
  assert.ok(
    parsedA && parsedB && parsedA.sessionId !== parsedB.sessionId,
    "Each login must get a unique sessionId",
  );
  assert.equal(parseClientSessionToken(`${tokA}tampered`), null, "Tampered cookie token must be rejected");

  // 4b. Invite code lifecycle (create -> redeem -> exhaust -> revoke)
  const invite = await createInviteCode({ label: "Test Client", maxUses: 1, expiresInDays: 7 });
  assert.match(invite.code, /^INV-[A-Z2-9]{4}$/);
  const r1 = await redeemInviteCode(invite.code);
  assert.equal(r1.valid, true);
  const r2 = await redeemInviteCode(invite.code);
  assert.equal(r2.valid, false, "Exhausted invite code must be rejected");
  const revoked = await setInviteRevoked(invite.id, true);
  assert.equal(revoked?.revoked, true);
  const r3 = await redeemInviteCode(invite.code);
  assert.equal(r3.valid, false, "Revoked invite code must be rejected");
  const multi = await createInviteCode({ label: "Normalized Client", maxUses: 3, expiresInDays: 7 });
  assert.equal((await redeemInviteCode("INV-" + multi.code)).valid, true);
  assert.equal((await redeemInviteCode(multi.code.slice(4).toLowerCase())).valid, true);
  assert.equal((await redeemInviteCode("INV-")).valid, false);

  // 5. Deterministic scoring
  const sampleTarget = {
    input: "example.com",
    domain: "example.com",
    rootDomain: "example.com",
    url: "https://example.com",
    companyName: "Example Corp",
    resolvedFromName: false,
  };
  const fixture: AnalyzerBundle = {
    websiteInfo: {
      reachable: true,
      statusCode: 200,
      finalUrl: "https://example.com",
      title: "Example Corp — B2B Revenue Intelligence",
      metaDescription: "Actionable B2B pipeline intelligence for modern revenue teams.",
      canonical: "https://example.com",
      ogTitle: "Example Corp",
      ogDescription: "Pipeline intelligence",
      ogImage: "https://example.com/og.png",
      h1: ["Close enterprise deals faster"],
      h2: ["Trusted by B2B leaders"],
      h3Count: 4,
      heroText: "Close enterprise deals faster with real-time pipeline intelligence.",
      bodyTextSample: "Trusted by enterprise teams.",
      aboutPageText: "We build cloud SaaS software and analytics APIs for modern operations teams.",
      wordCount: 400,
      totalImages: 5,
      imagesWithAlt: 5,
      altCoveragePct: 100,
      keyPages: [{ path: "/pricing", url: "https://example.com/pricing", exists: true, status: 200 }],
      internalLinkSample: [],
      funnel: {
        primaryCtas: ["Book a Demo"],
        hasDemoCta: true,
        hasTrialCta: false,
        hasContactCta: true,
        hasPublicPricing: true,
        bookingTools: ["Calendly"],
        chatTools: [],
        formCount: 1,
        maxFormFields: 4,
      },
      trust: {
        hasCaseStudies: true,
        hasCustomerLogos: true,
        reviewBadges: ["G2"],
        complianceMarkers: ["SOC 2"],
        hasTrustCenter: true,
        hasTestimonials: true,
      },
      growth: {
        careersPageExists: true,
        atsTools: ["Greenhouse"],
      },
    },
    security: {
      isHttps: true,
      redirectsToHttps: true,
      tls: {
        valid: true,
        issuer: "Let's Encrypt",
        validTo: "2027-06-01",
        daysRemaining: 170,
        protocol: "TLSv1.3",
      },
      headers: [
        {
          name: "Strict-Transport-Security (HSTS)",
          present: true,
          value: "max-age=31536000",
          recommended: "",
          severity: "high",
        },
        { name: "Content-Security-Policy (CSP)", present: false, value: "", recommended: "", severity: "high" },
      ],
      emailDeliverability: {
        mxRecords: ["aspmx.l.google.com"],
        mxProvider: "Google Workspace",
        hasSpf: true,
        spfRecord: "v=spf1 include:_spf.google.com ~all",
        hasDmarc: true,
        dmarcRecord: "v=DMARC1; p=quarantine",
        dmarcPolicy: "quarantine",
        dkimSelectorsFound: ["google"],
      },
    },
    digitalFootprint: {
      hasRobotsTxt: true,
      hasSitemapXml: true,
      hasLlmsTxt: false,
      aiCrawlers: [{ bot: "GPTBot", allowed: true, rule: "Allowed" }],
      jsonLdTypes: ["Organization"],
      martech: {
        crmAndMap: ["HubSpot"],
        analytics: ["GA4 / Google Analytics"],
        adPixels: ["LinkedIn Insight Tag"],
        hostingCdn: ["Vercel"],
        cmsAndFramework: ["Next.js"],
      },
      subdomains: [{ subdomain: "docs", host: "docs.example.com", resolves: true }],
    },
    socialFootprint: {
      profiles: [],
      detectedCount: 3,
      hasLinkedIn: true,
      handleConsistency: "consistent",
      notes: [],
    },
    digitalAge: {
      rdapAvailable: true,
      registeredAt: "2018-01-10",
      updatedAt: null,
      expiresAt: null,
      registrar: "Cloudflare",
      domainAgeYears: 8.9,
      waybackAvailable: true,
      earliestArchiveDate: "2018-06-01",
      archiveAgeYears: 8.5,
      maturityTier: "Established (5–10y)",
      notes: [],
    },
  };
  const scoring = buildDeterministicScoring(sampleTarget, fixture);

  assert.ok(
    scoring.overallScore >= 70 && scoring.overallScore <= 100,
    `Unexpected score: ${scoring.overallScore}`,
  );
  const totalWeight = Object.values(scoring.categories).reduce((s, c) => s + c.weight, 0);
  assert.equal(totalWeight, 100, `Weights must sum to 100, got ${totalWeight}`);

  // 5a. Web research JSON extraction & social profile enrichment check
  const parsedJson = extractJsonObject('```json\n{ "ok": true, "count": 2 }\n```');
  assert.deepEqual(parsedJson, { ok: true, count: 2 }, "Expected fenced JSON extraction");
  const enrichedSoc = mergeDiscoveredSocialProfiles(
    {
      profiles: [
        { platform: "LinkedIn", url: "", handle: "", status: "missing", statusCode: null, note: "" },
        { platform: "X / Twitter", url: "", handle: "", status: "missing", statusCode: null, note: "" },
        { platform: "YouTube", url: "", handle: "", status: "missing", statusCode: null, note: "" },
        { platform: "GitHub", url: "", handle: "", status: "missing", statusCode: null, note: "" },
        { platform: "Instagram", url: "", handle: "", status: "missing", statusCode: null, note: "" },
        { platform: "Facebook", url: "", handle: "", status: "missing", statusCode: null, note: "" },
      ],
      detectedCount: 0,
      hasLinkedIn: false,
      handleConsistency: "insufficient_data",
      notes: [],
    },
    {
      available: true,
      companyOverview: "Test",
      linkedin: {
        profileUrl: "https://www.linkedin.com/company/acmecorp",
        activitySummary: "Active",
        recentPostsOrThemes: [],
      },
      discoveredSocialUrls: [{ platform: "X / Twitter", url: "https://x.com/acmecorp" }],
      recentNews: [],
      thirdPartyMentions: [],
      searchQueriesUsed: [],
      sources: [],
    },
  );
  assert.equal(enrichedSoc.hasLinkedIn, true, "Expected discovered LinkedIn to enrich social footprint");
  assert.equal(enrichedSoc.detectedCount, 2, "Expected 2 discovered social profiles");
  assert.equal(
    enrichedSoc.handleConsistency,
    "consistent",
    "Expected consistent handles across discovered profiles",
  );

  // 5a2. DNS hidden stack fingerprinting & content velocity checks
  const dnsStack = fingerprintDnsStack(
    ["aspmx.l.google.com"],
    [
      "v=spf1 include:_spf.google.com include:sendgrid.net include:hubspotemail.net ~all",
      "stripe-verification=abc123",
    ],
  );
  assert.ok(dnsStack.includes("Google Workspace"), "Expected Google Workspace in DNS stack");
  assert.ok(dnsStack.includes("SendGrid"), "Expected SendGrid in DNS stack");
  assert.ok(dnsStack.includes("HubSpot"), "Expected HubSpot in DNS stack");
  assert.ok(dnsStack.includes("Stripe"), "Expected Stripe in DNS stack");

  const fixedNow = Date.parse("2026-12-12T00:00:00Z");
  const activeVel = parseContentVelocity(
    "<urlset><url><lastmod>2026-12-05</lastmod></url><url><lastmod>2026-11-20</lastmod></url></urlset>",
    "<rss><channel><item><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>",
    fixedNow,
  );
  assert.equal(activeVel.status, "Active (<30d)", "Expected Active (<30d) content velocity");
  assert.equal(activeVel.hasRssFeed, true, "Expected RSS feed detected");
  assert.equal(activeVel.updatesLast90Days, 3, "Expected 3 updates within 90 days");

  const dormantVel = parseContentVelocity(
    "<urlset><url><lastmod>2026-04-01</lastmod></url></urlset>",
    "",
    fixedNow,
  );
  assert.equal(dormantVel.status, "Dormant (180d+)", "Expected Dormant (180d+) content velocity");
  assert.ok(scoring.companyProfile.industry.length > 0, "Expected companyProfile.industry");
  assert.ok(scoring.icpProfile.decisionMakers.length > 0, "Expected icpProfile.decisionMakers");
  assert.ok(scoring.lockedFixCount >= 1 && scoring.lockedFixTeasers.length >= 1, "Expected locked fix teasers");
  assert.equal("roadmap" in scoring, false, "Exposed roadmap must not exist on scoring");
  assert.equal("suggestedHeadline" in scoring.positioningAudit, false, "Hero rewrite must not be exposed");
  assert.ok(
    scoring.adminPlaybook && scoring.adminPlaybook.week1QuickWins.length >= 1,
    "Expected adminPlaybook for Admins",
  );
  assert.ok(scoring.adminPlaybook!.suggestedHeadline.length > 0, "Expected admin hero rewrite");
  assert.ok(
    scoring.buyingCommittee.champion.score >= 0 &&
      scoring.buyingCommittee.champion.score <= 100 &&
      scoring.buyingCommittee.cfo.score >= 0 &&
      scoring.buyingCommittee.cfo.score <= 100 &&
      scoring.buyingCommittee.itSecurity.score >= 0 &&
      scoring.buyingCommittee.itSecurity.score <= 100,
    "Expected valid buying committee scores",
  );
  assert.equal(scoring.buyingCommittee.hiringSignal.active, true, "Expected active hiring signal");
  assert.ok(
    scoring.pipelineLeak.estimatedConversionDragPct >= 0 && scoring.pipelineLeak.estimatedConversionDragPct <= 45,
    "Expected valid pipeline conversion drag",
  );

  // 5b. Non-SaaS industry classification check (Manufacturing)
  const mfgScoring = buildDeterministicScoring(
    { ...sampleTarget, domain: "apex-cnc.com", rootDomain: "apex-cnc.com", companyName: "Apex CNC" },
    {
      websiteInfo: {
        reachable: true,
        statusCode: 200,
        finalUrl: "https://apex-cnc.com",
        title: "Apex CNC — Precision Machining & Industrial Manufacturing",
        metaDescription:
          "ISO 9001 certified OEM CNC machining, tooling, and industrial fabrication for aerospace buyers.",
        canonical: "https://apex-cnc.com",
        ogTitle: "Apex CNC",
        ogDescription: "Precision manufacturing",
        ogImage: "",
        h1: ["Precision OEM Machining Built to Tolerance"],
        h2: ["CNC Milling", "Industrial Fabrication", "Quality Assurance"],
        h3Count: 2,
        heroText: "ISO 9001 manufacturing partner for OEMs and industrial distributors.",
        bodyTextSample: "Request a quote for precision CNC machining.",
        aboutPageText: "We serve aerospace and automotive OEMs with ISO 9001 certified manufacturing and tooling.",
        wordCount: 300,
        totalImages: 2,
        imagesWithAlt: 2,
        altCoveragePct: 100,
        keyPages: [{ path: "/contact", url: "https://apex-cnc.com/contact", exists: true, status: 200 }],
        internalLinkSample: [],
        funnel: {
          primaryCtas: ["Request a Quote", "Contact Engineering"],
          hasDemoCta: false,
          hasTrialCta: false,
          hasContactCta: true,
          hasPublicPricing: false,
          bookingTools: [],
          chatTools: [],
          formCount: 1,
          maxFormFields: 5,
        },
        trust: {
          hasCaseStudies: true,
          hasCustomerLogos: true,
          reviewBadges: [],
          complianceMarkers: ["ISO 9001"],
          hasTrustCenter: false,
          hasTestimonials: true,
        },
        growth: {
          careersPageExists: false,
          atsTools: [],
        },
      },
      security: {
        isHttps: true,
        redirectsToHttps: true,
        tls: {
          valid: true,
          issuer: "Let's Encrypt",
          validTo: "2027-06-01",
          daysRemaining: 170,
          protocol: "TLSv1.3",
        },
        headers: [],
        emailDeliverability: {
          mxRecords: [],
          mxProvider: "None",
          hasSpf: false,
          spfRecord: "",
          hasDmarc: false,
          dmarcRecord: "",
          dmarcPolicy: "missing",
          dkimSelectorsFound: [],
        },
      },
      digitalFootprint: {
        hasRobotsTxt: true,
        hasSitemapXml: true,
        hasLlmsTxt: false,
        aiCrawlers: [],
        jsonLdTypes: [],
        martech: { crmAndMap: [], analytics: [], adPixels: [], hostingCdn: [], cmsAndFramework: [] },
        subdomains: [],
      },
      socialFootprint: {
        profiles: [],
        detectedCount: 1,
        hasLinkedIn: true,
        handleConsistency: "insufficient_data",
        notes: [],
      },
      digitalAge: {
        rdapAvailable: false,
        registeredAt: null,
        updatedAt: null,
        expiresAt: null,
        registrar: null,
        domainAgeYears: null,
        waybackAvailable: false,
        earliestArchiveDate: null,
        archiveAgeYears: null,
        maturityTier: "Unknown",
        notes: [],
      },
    },
  );
  assert.equal(mfgScoring.companyProfile.industry, "Manufacturing & Industrial");
  assert.ok(mfgScoring.icpProfile.decisionMakers.includes("Procurement Director"));

  // 5c. Regression test: capuf.in (Embedded Systems & Hardware Engineering, NOT B2B SaaS)
  const capufScoring = buildDeterministicScoring(
    { ...sampleTarget, domain: "capuf.in", rootDomain: "capuf.in", companyName: "Capuf" },
    {
      websiteInfo: {
        reachable: true,
        statusCode: 200,
        finalUrl: "https://capuf.in",
        title:
          "Embedded Systems Design House-Hardware, Firmware for STM32, ESP32, NRF52/53, Apollo 3, Embedded Linux",
        metaDescription:
          "We are Bangalore, India based Embedded Systems Design House. We are helping companies build embedded products faster and with ease.",
        canonical: "https://capuf.in",
        ogTitle: "Embedded Systems Design House",
        ogDescription: "Hardware and firmware development",
        ogImage: "",
        h1: [],
        h2: ["MCU/MPU Platforms", "Recent Embedded Designs"],
        h3Count: 3,
        heroText: "Embedded Design Services Hardware Development Embedded Software PCB Testing Jigs & Automation",
        bodyTextSample:
          "Embedded Design Services Hardware Development Embedded Software PCB Testing Jigs & Automation",
        aboutPageText:
          "CAPUF HMI Display Quectel EC200U 4G Modem GPS Board Isolated USB to UART Converter ESP32 Programmer",
        wordCount: 366,
        totalImages: 4,
        imagesWithAlt: 3,
        altCoveragePct: 75,
        keyPages: [{ path: "/products", url: "https://capuf.in/products", exists: true, status: 200 }],
        internalLinkSample: [],
        funnel: {
          primaryCtas: ["Contact Us"],
          hasDemoCta: false,
          hasTrialCta: false,
          hasContactCta: true,
          hasPublicPricing: false,
          bookingTools: [],
          chatTools: [],
          formCount: 1,
          maxFormFields: 4,
        },
        trust: {
          hasCaseStudies: false,
          hasCustomerLogos: false,
          reviewBadges: [],
          complianceMarkers: [],
          hasTrustCenter: false,
          hasTestimonials: false,
        },
        growth: { careersPageExists: false, atsTools: [] },
      },
      security: {
        isHttps: true,
        redirectsToHttps: true,
        tls: {
          valid: true,
          issuer: "Let's Encrypt",
          validTo: "2027-06-01",
          daysRemaining: 170,
          protocol: "TLSv1.3",
        },
        headers: [],
        emailDeliverability: {
          mxRecords: [],
          mxProvider: "None",
          hasSpf: false,
          spfRecord: "",
          hasDmarc: false,
          dmarcRecord: "",
          dmarcPolicy: "missing",
          dkimSelectorsFound: [],
        },
      },
      digitalFootprint: {
        hasRobotsTxt: true,
        hasSitemapXml: true,
        hasLlmsTxt: false,
        aiCrawlers: [],
        jsonLdTypes: [],
        martech: { crmAndMap: [], analytics: [], adPixels: [], hostingCdn: [], cmsAndFramework: ["WordPress"] },
        subdomains: [],
      },
      socialFootprint: {
        profiles: [],
        detectedCount: 1,
        hasLinkedIn: true,
        handleConsistency: "insufficient_data",
        notes: [],
      },
      digitalAge: {
        rdapAvailable: false,
        registeredAt: null,
        updatedAt: null,
        expiresAt: null,
        registrar: null,
        domainAgeYears: null,
        waybackAvailable: false,
        earliestArchiveDate: null,
        archiveAgeYears: null,
        maturityTier: "Unknown",
        notes: [],
      },
    },
  );
  assert.equal(capufScoring.companyProfile.industry, "Embedded Systems & Hardware Engineering");
  assert.ok(capufScoring.icpProfile.decisionMakers.includes("VP of Hardware Engineering"));

  // 5d. Phases 1–5 deterministic GTM enhancements
  assert.ok(
    scoring.gtmReadiness &&
      scoring.gtmReadiness.inboundCapture.score >= 0 &&
      scoring.gtmReadiness.outboundAbm.score >= 0 &&
      scoring.gtmReadiness.socialAuthority.score >= 0 &&
      scoring.gtmReadiness.aiSearchGeo.score >= 0,
    "Expected 4-pillar gtmReadiness matrix on scoring",
  );
  assert.equal(
    extractBrandNameFromHtml(
      '<script type="application/ld+json">{"@type":"Organization","name":"CAPUF Embedded Pvt. Ltd."}</script><title>Home</title>',
      "Capuf",
      "capuf.in",
    ),
    "CAPUF Embedded",
  );
  assert.equal(
    extractBrandNameFromHtml(
      '<meta property="og:site_name" content="Empoise Design Studios" /><title>Welcome</title>',
      "Empoise",
      "empoise.com",
    ),
    "Empoise Design Studios",
  );
  assert.deepEqual(
    extractRobotsSitemaps(
      "User-agent: *\nAllow: /\nSitemap: https://capuf.in/wp-sitemap.xml\nSitemap: https://evil.com/sitemap.xml",
      "capuf.in",
    ),
    ["https://capuf.in/wp-sitemap.xml"],
  );
  assert.deepEqual(
    extractChildSitemapUrls(
      "<sitemapindex><sitemap><loc>https://capuf.in/author-sitemap.xml</loc></sitemap><sitemap><loc>https://capuf.in/post-sitemap.xml</loc></sitemap></sitemapindex>",
      "capuf.in",
    ),
    ["https://capuf.in/post-sitemap.xml", "https://capuf.in/author-sitemap.xml"],
  );
  const spfValid = parseSpfPosture("v=spf1 include:_spf.google.com include:sendgrid.net -all");
  assert.equal(spfValid.lookupCount, 2);
  assert.equal(spfValid.strictness, "strict");
  const spfOverflow = parseSpfPosture(
    "v=spf1 include:a.com include:b.com include:c.com include:d.com include:e.com include:f.com include:g.com include:h.com include:i.com include:j.com include:k.com ~all",
  );
  assert.equal(spfOverflow.lookupCount, 11);
  assert.equal(spfOverflow.strictness, "invalid");
  const dmarcParsed = parseDmarcDetails("v=DMARC1; p=reject; sp=quarantine; pct=100; rua=mailto:dmarc@example.com");
  assert.equal(dmarcParsed.policy, "reject");
  assert.equal(dmarcParsed.hasReporting, true);
  assert.equal(dmarcParsed.pct, 100);
  assert.equal(dmarcParsed.subdomainPolicy, "quarantine");

  const liSnippet = extractLinkedInSerpSnippet(
    [
      {
        url: "https://www.linkedin.com/company/example-corp",
        title: "Example Corp | LinkedIn",
        description: "Example Corp | 14,250 followers on LinkedIn. Enterprise B2B revenue intelligence.",
      },
    ],
    "https://www.linkedin.com/company/example-corp",
  );
  assert.equal(liSnippet?.followers, "14,250 followers");

  const authHits = extractAuthorityFromHits(
    [
      {
        url: "https://www.g2.com/products/example-corp/reviews",
        title: "Example Corp Reviews 2026: Details, Pricing, & Features | G2",
        description: "Example Corp has 4.8 out of 5 stars across 120 verified B2B reviews.",
      },
      {
        url: "https://www.linkedin.com/in/jane-doe-123",
        title: "Jane Doe - Co-Founder & CEO - Example Corp | LinkedIn",
        description: "Co-Founder and CEO at Example Corp (example.com).",
      },
    ],
    sampleTarget,
  );
  assert.equal(authHits.reviewDirectories.length, 1);
  assert.equal(authHits.reviewDirectories[0].platform, "G2");
  assert.equal(authHits.founderLedSignal?.detected, true);

  // 6. Storage score-delta + STRICT per-session privacy isolation
  const testId1 = "test-delta-1";
  const testId2 = "test-delta-2";
  const testIdOther = "test-other-session";
  const baseReport: FullReport = {
    id: testId1,
    createdAt: new Date().toISOString(),
    ownerSessionId: "session-A",
    inviteCode: "INV-TEST-1111",
    target: { ...sampleTarget, domain: "unit-test-delta.invalid", rootDomain: "unit-test-delta.invalid" },
    analyzers: {
      websiteInfo: {} as FullReport["analyzers"]["websiteInfo"],
      security: {} as FullReport["analyzers"]["security"],
      digitalFootprint: {} as FullReport["analyzers"]["digitalFootprint"],
      socialFootprint: {} as FullReport["analyzers"]["socialFootprint"],
      digitalAge: {} as FullReport["analyzers"]["digitalAge"],
    },
    scoring: { ...scoring, overallScore: 70 },
    competitors: [],
  };
  await saveReport(baseReport);
  const second = await saveReport({ ...baseReport, id: testId2, scoring: { ...scoring, overallScore: 82 } });
  assert.equal(second.previousScore, 70);
  assert.equal(second.scoreDelta, 12);

  // Another session scanning the exact same domain MUST NOT see session-A's scoreDelta or reports
  const other = await saveReport({
    ...baseReport,
    id: testIdOther,
    ownerSessionId: "session-B",
    inviteCode: "INV-TEST-2222",
    scoring: { ...scoring, overallScore: 65 },
  });
  assert.equal(other.previousScore, undefined, "Cross-session scoreDelta must NOT leak");
  assert.equal(other.scoreDelta, undefined, "Cross-session scoreDelta must NOT leak");

  const listA = await listReports(20, "session-A");
  const listB = await listReports(20, "session-B");
  assert.ok(
    listA.every((r) => r.id !== testIdOther),
    "session-A must never see session-B reports",
  );
  assert.ok(
    listB.every((r) => r.id === testIdOther),
    "session-B must only see its own reports",
  );

  const loaded = await getReport(testId2);
  assert.equal(loaded?.scoreDelta, 12);
  assert.equal(canSessionAccessReport(loaded!, { isAdmin: false, sessionId: "session-A" }), true);
  assert.equal(canSessionAccessReport(loaded!, { isAdmin: false, sessionId: "session-B" }), false);
  assert.equal(canSessionAccessReport(loaded!, { isAdmin: true, sessionId: "admin-session" }), true);

  // Admin unredacted vs. Client stripped check
  const stripped = stripReportForClient(loaded!);
  assert.equal(stripped.scoring.adminPlaybook, undefined, "Client response must NEVER include adminPlaybook");
  assert.ok(loaded!.scoring.adminPlaybook, "Admin report MUST retain adminPlaybook");

  // Admin invite-code history filter check
  const byCode1 = await listAllReportsForAdmin(50, "INV-TEST-1111");
  const byCode2 = await listAllReportsForAdmin(50, "INV-TEST-2222");
  assert.ok(byCode1.length >= 1 && byCode1.every((r) => r.inviteCode === "INV-TEST-1111"));
  assert.ok(byCode2.length === 1 && byCode2[0].id === testIdOther);

  // Single report deletion check (also cleans up synthetic test records without touching real reports)
  assert.equal(await deleteReport(testId1), true);
  assert.equal(await deleteReport(testId2), true);
  assert.equal(await deleteReport(testIdOther), true);
  assert.equal(await deleteReport("does-not-exist-id"), false);
  assert.equal(await getReport(testId2), null, "Deleted report should no longer exist");

  // Config is stored in an isolated test database.
  const proCost = estimateCostUsd("gemini-3.1-pro-preview", 10_000, 2_000);
  const liteCost = estimateCostUsd("gemini-3.5-flash-lite", 10_000, 2_000);
  assert.ok(proCost > liteCost, "Pro model should cost more than flash-lite");
  await updateAiConfig({ activeModel: "gemini-3.1-pro-preview", creditBudgetUsd: 10, resetUsage: true });
  const afterOk = await recordAiUsage({
    model: "gemini-3.1-pro-preview",
    inputTokens: 10_000,
    outputTokens: 2_000,
    status: "ok",
  });
  assert.equal(afterOk.totalAiCalls, 1);
  assert.ok(computeCreditsLeftUsd(afterOk) < 10, "Credits left should decrement after AI call");
  const afterDepleted = await recordAiUsage({
    model: "gemini-3.1-pro-preview",
    inputTokens: 0,
    outputTokens: 0,
    status: "depleted",
    error: "402 RESOURCE_EXHAUSTED",
  });
  assert.equal(afterDepleted.lastStatus, "depleted");
  await testFeatures(sampleTarget, fixture);
  console.log("✅ All core self-checks passed!");
  console.log(`   Sample deterministic score: ${scoring.overallScore}/100 (${scoring.grade})`);
  console.log(`   Storage delta verified: 70 -> 82 (+${second.scoreDelta} pts)`);
}
