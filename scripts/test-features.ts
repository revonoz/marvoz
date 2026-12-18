import assert from "node:assert/strict";
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from "undici";
import {
  resolveSocial,
  socialMatches,
} from "../src/lib/analyzers/socialDiscovery";
import { randomUUID } from "node:crypto";
import { buildDeterministicScoring, type AnalyzerBundle } from "../src/lib/ai";
import { mergeAnalysis } from "../src/lib/synthesis";
import { getAiConfig, updateAiConfig } from "../src/lib/aiConfig";
import { generate } from "../src/lib/gemini";
import { siteCrawl } from "../src/lib/siteCrawl";
import { webSearch } from "../src/lib/webSearch";
import { keyStatus, geminiKey, providerKey } from "../src/lib/vault";
import { listLeads } from "../src/lib/leads";
import { createInviteCode, setInviteRevoked } from "../src/lib/invites";
import { collectEvidence } from "../src/lib/evidence";
import {
  createClientSessionToken,
  parseClientSessionToken,
} from "../src/lib/auth";
import { answerReportQuestion } from "../src/lib/analyst";
import { discoverCompetitors } from "../src/lib/market";
import { interpretDesktop } from "../src/lib/vision";
import { evaluateRobotsForBot } from "../src/lib/analyzers/digitalFootprint";
import { visualAudit } from "../src/lib/visual";
import { db, closeDb } from "../src/lib/db";
import {
  getReport,
  saveReport,
  listReports,
  createShare,
  revokeShare,
  sharedReport,
  stripReportForClient,
} from "../src/lib/storage";
import { analyzeWebsiteInfo } from "../src/lib/analyzers/websiteInfo";
import {
  analyzeWebResearch,
  mergeDiscoveredSocialProfiles,
} from "../src/lib/analyzers/webResearch";
import {
  resolveInstagram,
  instagramHandle,
} from "../src/lib/analyzers/instagram";
import { resolveLinkedIn, confirmsDomain } from "../src/lib/analyzers/linkedin";
import { analyzeSocialFootprint } from "../src/lib/analyzers/socialFootprint";
import { POST, GET, DELETE } from "../src/app/api/admin/ai-config/route";
import type { FullReport, ResolvedTarget } from "../src/lib/types";

export async function testFeatures(
  target: ResolvedTarget,
  fixture: AnalyzerBundle,
) {
  assert.equal((await listLeads())[0].name, "Imported");
  closeDb();
  assert.equal((await listLeads()).length, 1);
  assert.equal(
    evaluateRobotsForBot(
      "User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /",
      "GPTBot",
    ).allowed,
    false,
  );
  const sample = (html: string, status = 200) =>
    analyzeWebsiteInfo(
      target,
      {
        ok: status === 200,
        html,
        status,
        headers: new Headers(),
        finalUrl: target.url,
      },
      async (url, path) => ({ url, path, status: 404, exists: false }),
    );
  for (const status of [403, 404, 429]) {
    const websiteInfo = await sample(
      "<h1>Please verify your identity</h1>",
      status,
    );
    assert.equal(websiteInfo.reachable, false);
    assert.equal(
      buildDeterministicScoring(target, { ...fixture, websiteInfo })
        .b2bConfidence,
      0,
    );
  }
  for (const html of [
    "<h1>Access denied</h1>",
    "<title>Company Portal</title><script>renderUI()</script>",
    "<div>Verify you are human</div>",
  ]) {
    assert.equal((await sample(html)).reachable, false);
  }
  for (const text of [
    "Request a Quote",
    "Get in touch",
    "Request an RFQ",
    "Book consultation",
  ]) {
    const websiteInfo = await sample(
      "<h1>Industrial manufacturing for OEM companies</h1><button>" +
        text +
        "</button>",
    );
    assert.ok(websiteInfo.funnel.hasContactCta, text);
    assert.ok(
      !buildDeterministicScoring(target, {
        ...fixture,
        websiteInfo,
      }).categories.websiteInfo.issues.some((t) => t.includes("CTA")),
    );
  }
  const social = await analyzeSocialFootprint("");
  const profileUrl = "https://in.linkedin.com/company/distinct-slug";
  const org = (sameAs: string, url = profileUrl) =>
    '<script type="application/ld+json">' +
    JSON.stringify({ "@graph": [{ "@type": "Organization", url, sameAs }] }) +
    "</script>";
  const response = (url: string, html: string) => ({
    url,
    ok: true,
    status: 200,
    headers: new Headers(),
    buffer: Buffer.from(html),
    text: async () => html,
  });
  const noSearch = async () => {
    throw Error("Search unavailable");
  };
  const studio = {
    ...target,
    rootDomain: "empoise.com",
    domain: "empoise.com",
    companyName: "Empoise",
  };
  const info = { title: "Empoise Design Studios", ogTitle: "" };
  const profileResponse = (url: string, name: string) =>
    response(
      url,
      '<meta property="og:title" content="' +
        name +
        " (@" +
        instagramHandle(url) +
        ') • Instagram photos and videos">',
    );
  const instagram = await resolveInstagram(
    studio,
    info,
    social,
    undefined,
    async (url) =>
      profileResponse(
        url,
        url.includes("empoise.studios/") ? info.title : "pois e em",
      ),
    noSearch,
  );
  const ig = instagram.profiles.find((p) => p.platform === "Instagram");
  assert.equal(ig?.url, "https://www.instagram.com/empoise.studios/");
  assert.equal(ig?.status, "discovered");
  assert.equal(instagram.linkedCount, 0);
  assert.equal(instagram.detectedCount, 1);
  assert.equal(instagramHandle("https://www.instagram.com/p/abc/"), undefined);
  assert.equal(
    instagramHandle("https://instagram.com.evil.org/empoise/"),
    undefined,
  );
  const ambiguous = await resolveInstagram(
    studio,
    info,
    social,
    undefined,
    async (url) => profileResponse(url, info.title),
    noSearch,
  );
  assert.equal(ambiguous.detectedCount, 0);
  const blocked = await resolveInstagram(
    studio,
    info,
    social,
    undefined,
    noSearch,
    noSearch,
  );
  assert.equal(
    blocked.profiles.find((p) => p.platform === "Instagram")?.status,
    "unknown",
  );
  const viaSearch = await resolveInstagram(
    studio,
    info,
    social,
    undefined,
    async (url) =>
      profileResponse(
        url,
        url.includes("empoise.design/") ? info.title : "Unrelated",
      ),
    async (query, domains) => {
      assert.deepEqual(domains, ["instagram.com"]);
      return {
        query,
        provider: "exa",
        hits: [
          {
            title: "Empoise",
            url: "https://instagram.com/empoise.design/",
            description: "",
          },
        ],
      };
    },
  );
  assert.equal(
    viaSearch.profiles.find((p) => p.platform === "Instagram")?.handle,
    "empoise.design",
  );
  const direct = await resolveLinkedIn(
    target,
    social,
    undefined,
    async (url) => response(url, org("https://www.example.com/", url)),
    noSearch,
  );
  assert.equal(direct.profiles[0].external, true);
  assert.equal(direct.linkedCount, 0);
  assert.equal(
    buildDeterministicScoring(target, { ...fixture, socialFootprint: direct })
      .categories.socialFootprint.score,
    45,
  );
  assert.equal(
    confirmsDomain(
      org("https://example.com.evil.org"),
      profileUrl,
      target.rootDomain,
    ),
    false,
  );
  assert.equal(
    confirmsDomain(
      org("https://example.com", "https://linkedin.com/company/another"),
      profileUrl,
      target.rootDomain,
    ),
    false,
  );
  assert.equal(
    confirmsDomain(
      org("https://example.com"),
      "https://linkedin.com.evil.org/company/distinct-slug",
      target.rootDomain,
    ),
    false,
  );
  const fallback = await resolveLinkedIn(
    target,
    social,
    undefined,
    async (url) => response(url, org("https://example.com")),
    async () => [profileUrl],
  );
  assert.equal(fallback.profiles[0].status, "verified");
  const unknown = await resolveLinkedIn(
    target,
    social,
    undefined,
    async () => {
      throw Error("Timeout");
    },
    noSearch,
  );
  assert.equal(unknown.profiles[0].status, "unknown");
  const partialScore = buildDeterministicScoring(target, {
    ...fixture,
    socialFootprint: unknown,
    digitalAge: {
      ...fixture.digitalAge,
      archiveAgeYears: null,
      domainAgeYears: null,
    },
  });
  assert.equal(partialScore.categories.socialFootprint.weight, 0);
  assert.match(partialScore.categories.socialFootprint.summary, /unknown/i);
  assert.ok(
    Math.abs(
      Object.values(partialScore.categories).reduce(
        (sum, c) => sum + c.weight,
        0,
      ) - 100,
    ) < 0.001,
  );
  const fromFooter = await analyzeSocialFootprint(
    '<a href="/about-us">About</a>',
    target.url,
    async (url) =>
      response(
        url,
        '<footer><a href="' + profileUrl + '">LinkedIn</a></footer>',
      ),
  );
  assert.equal(fromFooter.hasLinkedIn, true);
  assert.match(fromFooter.profiles[0].sourceUrl!, /about-us/);
  const fromJsonLd = await analyzeSocialFootprint(
    '<script type="application/ld+json">{"@type":"Organization","sameAs":["https://www.linkedin.com/company/distinct-slug","https://github.com/examplecorp"]}</script>',
    target.url,
    async (url) => response(url, ""),
  );
  assert.equal(fromJsonLd.hasLinkedIn, true);
  assert.equal(
    fromJsonLd.profiles.find((p) => p.platform === "GitHub")?.handle,
    "examplecorp",
  );

  // Navigation-aware key page & embedded form / interactive demo fingerprinting
  const navAndFunnel = await analyzeWebsiteInfo(
    target,
    {
      ok: true,
      status: 200,
      headers: new Headers(),
      finalUrl: target.url,
      html: '<h1>Enterprise B2B Automation Platform</h1><nav><a href="/our-work">Work</a><a href="/trust-center">Trust</a></nav><script src="https://js.hsforms.net/forms/v2.js"></script><iframe src="https://capture.navattic.com/demo123"></iframe>',
    },
    async (url, path) => ({ url, path, status: 404, exists: false }),
  );
  assert.equal(
    navAndFunnel.keyPages.find((p) => p.path === "/case-studies")?.exists,
    true,
  );
  assert.equal(
    navAndFunnel.keyPages.find((p) => p.path === "/security")?.exists,
    true,
  );
  assert.ok(navAndFunnel.funnel.embeddedFormTools?.includes("HubSpot Forms"));
  assert.ok(navAndFunnel.funnel.interactiveDemoTools?.includes("Navattic"));
  assert.equal(navAndFunnel.funnel.ctaIntentTier, "High-Intent");
  assert.equal(navAndFunnel.funnel.frictionLevel, "Low");
  const enriched = mergeDiscoveredSocialProfiles(social, {
    available: true,
    companyOverview: "Example",
    linkedin: {
      profileUrl: "https://www.linkedin.com/company/example",
      activitySummary: "",
      recentPostsOrThemes: [],
    },
    sources: [],
    searchQueriesUsed: [],
    thirdPartyMentions: [],
    recentNews: [],
    discoveredSocialUrls: [],
  });
  assert.equal(enriched.profiles[0].status, "discovered");
  assert.equal(enriched.profiles[0].statusCode, null);
  const analyzers = { ...fixture, socialFootprint: enriched };
  const scoring = buildDeterministicScoring(target, analyzers);
  assert.equal(
    scoring.overallScore,
    buildDeterministicScoring(target, { ...fixture, socialFootprint: social })
      .overallScore,
  );
  const partial = mergeAnalysis(
    target,
    fixture,
    {
      executiveSummary: "Summary",
      companyProfile: { industry: "Only industry" },
      icpProfile: { targetIndustries: ["Software"] },
    },
    "mock",
  );
  assert.ok(
    partial.companyProfile.coreOfferings.length &&
      partial.icpProfile.decisionMakers.length,
  );
  assert.equal(
    mergeAnalysis(
      target,
      fixture,
      { executiveSummary: "Summary", topStrengths: 42 },
      "mock",
    ).mode,
    "deterministic",
  );
  const changed = mergeAnalysis(
    target,
    fixture,
    {
      executiveSummary: "Summary",
      companyProfile: { ...scoring.companyProfile, industry: "Manufacturing" },
      icpProfile: { ...scoring.icpProfile, decisionMakers: ["Buyer"] },
    },
    "mock",
  );
  assert.match(changed.adminPlaybook!.suggestedHeadline, /Manufacturing/);
  assert.equal(changed.pipelineLeak.defaultDealSizeUsd, 45000);
  assert.equal(
    changed.overallScore,
    buildDeterministicScoring(target, fixture).overallScore,
  );
  const invite = await createInviteCode({ maxUses: 5 });
  const token = createClientSessionToken(invite.code);
  const session = parseClientSessionToken(token)!;
  assert.equal(
    parseClientSessionToken(createClientSessionToken(invite.code))!.sessionId,
    session.sessionId,
  );
  const report: FullReport = {
    id: "fixture",
    createdAt: "2025-07-01T00:00:00Z",
    target,
    analyzers,
    scoring,
    ownerSessionId: session.sessionId,
    inviteCode: invite.code,
    competitors: [],
  };
  report.evidence = collectEvidence(report);
  assert.ok(report.evidence.some((e) => e.status === "Discovered"));
  for (const sample of [
    analyzers,
    fixture,
    {
      ...fixture,
      websiteInfo: {
        ...fixture.websiteInfo,
        internalLinkSample: [
          { ok: false, url: "https://example.com/missing", status: 404 },
        ],
      },
    },
  ]) {
    const benchmark = buildDeterministicScoring(target, sample);
    const evidence = collectEvidence({
      ...report,
      analyzers: sample,
      scoring: benchmark,
    });
    for (const category of Object.values(benchmark.categories)) {
      if (!category.weight) continue;
      const points = evidence
        .filter((e) => e.category === category.key)
        .reduce(
          (sum, e) =>
            sum +
            Number(e.impact.match(/^([+-]\d+) category points$/)?.[1] || 0),
          0,
        );
      assert.equal(
        Math.min(100, Math.max(0, points)),
        category.score,
        category.key + " evidence does not match score",
      );
    }
  }
  await saveReport(report);
  assert.equal(
    db()
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'",
      )
      .get(),
    undefined,
  );
  const rescanned = await saveReport({
    ...report,
    id: "scan-2",
    createdAt: "2025-07-02T00:00:00Z",
    analyzers: {
      ...analyzers,
      digitalFootprint: { ...fixture.digitalFootprint, hasLlmsTxt: true },
    },
  });
  assert.equal(rescanned.previousReportId, report.id);
  await (await import("./test-sales")).testSales(report);
  for (let i = 0; i < 102; i++)
    await saveReport({
      ...report,
      id: "unrelated-" + i,
      ownerSessionId: "other",
      inviteCode: "other",
    });
  assert.equal((await listReports(150, "other")).length, 102);
  assert.ok(await getReport(report.id));
  const link = createShare(report.id);
  const publicData = sharedReport(link.token)!;
  assert.equal(publicData.scoring.adminPlaybook, undefined);
  assert.equal(publicData.inviteCode, undefined);
  assert.equal("evidence" in publicData, false);
  assert.equal("evidence" in stripReportForClient(report), false);
  assert.equal(publicData.ownerSessionId, undefined);
  revokeShare(report.id);
  assert.equal(sharedReport(link.token), null);
  const expiring = createShare(report.id);
  db().exec("UPDATE shares SET expires=0");
  assert.equal(sharedReport(expiring.token), null);
  await setInviteRevoked(invite.id, true);
  assert.equal(parseClientSessionToken(token), null);
  const scoreAnswer = await answerReportQuestion(
    stripReportForClient(report),
    "Why this score?",
    [],
  );
  assert.match(
    scoreAnswer.answer,
    /Strong Readiness|Developing Readiness|High Growth Opportunity/,
  );
  assert.doesNotMatch(scoreAnswer.answer, /\/100|\[E\d+\]/);
  const adminScoreAnswer = await answerReportQuestion(
    report,
    "Why this score?",
    [],
    true,
  );
  assert.ok(adminScoreAnswer.answer.includes(scoring.overallScore + "/100"));
  assert.match(adminScoreAnswer.answer, /\[E\d+\]/);
  assert.equal(
    (await answerReportQuestion(report, "What changed?", [])).mode,
    "evidence",
  );
  const api = (data?: object) =>
    new Request("http://localhost/api/admin/ai-config", {
      method: data ? "POST" : "GET",
      headers: { "x-admin-access-code": process.env.ADMIN_ACCESS_CODE! },
      body: data ? JSON.stringify(data) : undefined,
    });
  assert.equal((await GET(new Request("http://localhost/"))).status, 401);
  const key = randomUUID();
  const original = globalThis.fetch;
  let calls = 0;
  let lastRequest = "";
  try {
    globalThis.fetch = async (_url, opts) => {
      calls++;
      const req = String(opts?.body || "");
      lastRequest = req;
      const text = req.includes("inlineData")
        ? '[{"observation":"Test headline visible","impact":"Clear hierarchy"}]'
        : req.includes("direct B2B alternative")
          ? '["rival.com","example.com","unrelated.com","ival.com"]'
          : "OK";
      return Response.json({
        candidates: [
          {
            content: { role: "model", parts: [{ text }] },
            groundingMetadata: {
              groundingChunks: [
                { web: { title: "rival.com", uri: "https://rival.com" } },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10 },
      });
    };
    await updateAiConfig({ creditBudgetUsd: 1, resetUsage: true });
    assert.equal(
      (await POST(api({ testConnection: true, apiKey: key }))).status,
      200,
    );
    assert.equal(geminiKey(), "");
    const saved = await POST(api({ saveKey: true, apiKey: key }));
    assert.equal(saved.status, 200);
    assert.ok(!(await saved.text()).includes(key));
    assert.equal(keyStatus(), "encrypted");
    assert.equal(geminiKey(), key);
    assert.ok(
      !JSON.stringify(db().prepare("SELECT * FROM settings").all()).includes(
        key,
      ),
    );
    const answer = await answerReportQuestion(
      stripReportForClient(report),
      "Explain our strengths.",
      [],
    );
    assert.equal(answer.mode, "gemini");
    assert.doesNotMatch(lastRequest, /\[E\d+\]/);
    const visionResult: import("../src/lib/types").VisualAudit = {
      views: [
        {
          device: "desktop",
          width: 1440,
          height: 900,
          findings: [],
          heading: "Test",
        },
      ],
    };
    await interpretDesktop(visionResult, Buffer.from("test"));
    assert.equal(visionResult.vision?.[0].device, "desktop");
    assert.equal(lastRequest.match(/inlineData/g)?.length, 1);
    assert.doesNotMatch(lastRequest, /mobile/i);
    assert.deepEqual(
      (await discoverCompetitors(target, scoring.companyProfile)).map(
        (c) => c.domain,
      ),
      ["rival.com"],
    );
    assert.ok((await getAiConfig()).estimatedSpentUsd > 0);
    const validFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json(
        { error: { code: 403, message: "Denied" } },
        { status: 403 },
      );
    assert.equal(
      (await POST(api({ saveKey: true, apiKey: randomUUID() }))).status,
      400,
    );
    assert.equal(geminiKey(), key);
    globalThis.fetch = validFetch;
    await updateAiConfig({ creditBudgetUsd: 0 });
    const before = calls;
    await assert.rejects(generate("test"), /budget/);
    assert.equal(calls, before);
    assert.equal(
      (await DELETE(new Request(api(), { method: "DELETE" }))).status,
      200,
    );
    assert.equal(geminiKey(), "");
    assert.equal(keyStatus(), "disabled");
    const searchRequest = (provider: string, action: string, apiKey?: string) =>
      new Request("http://localhost/api/admin/ai-config?provider=" + provider, {
        method: action === "remove" ? "DELETE" : "POST",
        headers: api().headers,
        body:
          action === "remove" ? undefined : JSON.stringify({ action, apiKey }),
      });
    const keys = { firecrawl: "fc-" + randomUUID(), exa: randomUUID() };
    const requests: string[] = [];
    let failure = "";
    globalThis.fetch = async (input, init) => {
      const provider =
        String(input) === "https://api.firecrawl.dev/v2/scrape"
          ? "firecrawl"
          : "exa";
      requests.push(provider);
      const headers = new Headers(init?.headers);
      if (provider === "exa") {
        assert.equal(String(input), "https://api.exa.ai/search");
        assert.equal(headers.get("x-api-key"), keys.exa);
        if (failure === "exa") return Response.json({ results: [] });
        return Response.json({
          results: [
            {
              title: "Company",
              url: "https://example.com",
              highlights: ["Company"],
            },
          ],
        });
      }
      if (failure === "deny") return Response.json({}, { status: 401 });
      assert.equal(headers.get("authorization"), "Bearer " + keys.firecrawl);
      const params = JSON.parse(String(init?.body));
      assert.deepEqual(params.formats, ["rawHtml", "markdown"]);
      if (failure === "network") throw Error("Disconnected");
      return Response.json({
        success: true,
        data: {
          metadata: {
            statusCode: 200,
            sourceURL:
              failure === "redirect" ? "https://wrong.example/" : params.url,
          },
          rawHtml: failure === "empty" ? "" : "<h1>Rendered page title</h1>",
          markdown: "Extracted content for enterprise buyers",
        },
      });
    };
    assert.equal(
      (await DELETE(searchRequest("unknown", "remove"))).status,
      400,
    );
    assert.equal(
      (
        await POST(
          new Request("http://localhost/api/admin/ai-config?provider=exa", {
            method: "POST",
          }),
        )
      ).status,
      401,
    );
    for (const provider of ["firecrawl", "exa"] as const) {
      assert.equal(
        (await POST(searchRequest(provider, "test", keys[provider]))).status,
        200,
      );
      assert.equal(providerKey(provider), "");
      const saved = await POST(searchRequest(provider, "save", keys[provider]));
      assert.equal(saved.status, 200);
      assert.ok(!(await saved.text()).includes(keys[provider]));
      assert.equal(providerKey(provider), keys[provider]);
      assert.ok(
        !JSON.stringify(db().prepare("SELECT * FROM settings").all()).includes(
          keys[provider],
        ),
      );
      assert.equal((await POST(searchRequest(provider, "test"))).status, 200);
    }
    const previousDispatcher = getGlobalDispatcher();
    const mock = new MockAgent();
    mock.disableNetConnect();
    setGlobalDispatcher(mock);
    try {
      const serp = mock.get("https://serpapi.com");
      const secret = randomUUID();
      serp
        .intercept({ path: "/account.json?api_key=" + secret })
        .reply(200, { account_id: "test", api_key: secret })
        .times(3);
      assert.equal(
        (await POST(searchRequest("serpapi", "test", secret))).status,
        200,
      );
      assert.equal(providerKey("serpapi"), "");
      const savedSerp = await POST(searchRequest("serpapi", "save", secret));
      assert.equal(savedSerp.status, 200);
      assert.ok(!(await savedSerp.text()).includes(secret));
      assert.ok(
        !JSON.stringify(db().prepare("SELECT * FROM settings").all()).includes(
          secret,
        ),
      );
      assert.equal((await POST(searchRequest("serpapi", "test"))).status, 200);
      assert.deepEqual((await (await GET(api())).json()).searchKeys, {
        serpapi: "encrypted",
        firecrawl: "encrypted",
        exa: "encrypted",
      });
      const rejected = randomUUID();
      serp
        .intercept({ path: "/account.json?api_key=" + rejected })
        .reply(401, { error: rejected });
      const failed = await POST(searchRequest("serpapi", "save", rejected));
      assert.equal(failed.status, 400);
      assert.ok(!(await failed.text()).includes(rejected));
      assert.equal(providerKey("serpapi"), secret);
      const links = [
        "https://www.linkedin.com/company/distinct-slug/",
        "https://www.instagram.com/example.design/",
        "https://www.facebook.com/example",
        "https://x.com/example",
        "https://www.youtube.com/@example",
        "https://github.com/example",
      ];
      const queries = new Set<string>();
      serp
        .intercept({ path: /^\/search\.json\?/ })
        .reply(200, (opts) => {
          const params = new URL(opts.path, "https://serpapi.com").searchParams;
          if (
            params.get("api_key") === secret &&
            params.get("engine") === "google"
          )
            queries.add(params.get("q")!);
          return {
            organic_results: links.map((link) => ({
              link,
              title: "Example Corp",
              snippet: "example.com",
            })),
          };
        })
        .times(6);
      requests.length = 0;
      const found = await resolveSocial(
        target,
        { ...fixture.websiteInfo, title: "Example Corp" },
        social,
        undefined,
        async (url) =>
          url.includes("linkedin.com")
            ? response(url, org("https://example.com", url))
            : profileResponse(
                url,
                url.includes("example.design/") ? "Example Corp" : "Other",
              ),
      );
      assert.equal(queries.size, 6);
      assert.equal(found.detectedCount, 6);
      assert.equal(found.linkedCount, 0);
      assert.equal(
        found.profiles.filter((p) => p.status === "verified").length,
        1,
      );
      assert.ok(found.profiles.every((p) => p.note.includes("SerpApi")));
      assert.deepEqual(requests, []);
      assert.deepEqual(
        socialMatches(
          "GitHub",
          target,
          [
            "https://github.com/example/repo",
            "https://github.com.evil.org/example",
            "https://github.com/unrelated",
          ].map((url) => ({ title: "Example Corp", url, description: "" })),
        ),
        [],
      );
      const missingFb = {
        ...social,
        profiles: social.profiles.map((p) =>
          p.platform === "Facebook"
            ? p
            : {
                ...p,
                status: "verified" as const,
                url: links[
                  [
                    "LinkedIn",
                    "Instagram",
                    "Facebook",
                    "X / Twitter",
                    "YouTube",
                    "GitHub",
                  ].indexOf(p.platform)
                ],
              },
        ),
      };
      serp
        .intercept({ path: /^\/search\.json\?/ })
        .reply(429, { error: "Quota" });
      await resolveSocial(
        target,
        fixture.websiteInfo,
        missingFb,
        undefined,
        async () => {
          throw Error("No unmocked GitHub fetch");
        },
      );
      assert.deepEqual(requests, ["exa"]);
      mock.assertNoPendingInterceptors();
      assert.equal(
        (await DELETE(searchRequest("serpapi", "remove"))).status,
        200,
      );
      assert.equal(keyStatus("serpapi"), "disabled");
    } finally {
      setGlobalDispatcher(previousDispatcher);
      await mock.close();
    }

    requests.length = 0;
    assert.equal((await webSearch("company"))?.provider, "exa");
    assert.deepEqual(requests, ["exa"]);
    const direct = async (url: string) => ({
      ok: true,
      status: 200,
      finalUrl: url,
      headers: new Headers({ server: "origin" }),
      html: "<h1>Original company website</h1>",
    });
    const crawler = siteCrawl(target.url, direct);
    const home = await crawler.homepage();
    assert.equal(home.source, "firecrawl");
    assert.equal(home.headers.get("server"), "origin");
    assert.match(home.originalHtml!, /Original/);
    const extracted = await analyzeWebsiteInfo(
      target,
      home,
      async (url, path) => ({
        url,
        path,
        status: 404,
        exists: false,
      }),
    );
    assert.match(extracted.bodyTextSample, /Extracted content/);
    const aboutContent = await analyzeWebsiteInfo(
      target,
      { ...home, html: home.html + '<a href="/about-us/">About</a>' },
      async (url, path) => ({ url, path, status: 404, exists: false }),
      async (url) => {
        assert.equal(new URL(url).pathname, "/about-us/");
        return { ...home, markdown: "Company profile ".repeat(8) };
      },
    );
    assert.match(aboutContent.aboutPageText, /Company profile/);
    const about = new URL("/about", target.url).href;
    await Promise.all([crawler.page(about), crawler.page(about)]);
    assert.deepEqual(requests, ["exa", "firecrawl", "firecrawl"]);
    for (const path of ["/contact", "/careers", "/products"])
      await crawler.page(new URL(path, target.url).href);
    assert.equal(requests.filter((p) => p === "firecrawl").length, 4);
    failure = "deny";
    assert.equal(
      (await POST(searchRequest("firecrawl", "save", randomUUID()))).status,
      400,
    );
    assert.equal(providerKey("firecrawl"), keys.firecrawl);
    for (failure of ["deny", "network", "empty", "redirect"]) {
      requests.length = 0;
      assert.match(
        (await siteCrawl(target.url, direct).homepage()).html,
        /Original/,
      );
      const research = await analyzeWebResearch(target);
      assert.equal(research.searchProvider, "exa");
      assert.deepEqual(requests, ["firecrawl", "exa"]);
    }
    failure = "exa";
    requests.length = 0;
    assert.equal(await webSearch("company"), undefined);
    assert.deepEqual(requests, ["exa"]);
    failure = "";
    assert.equal(
      (await DELETE(searchRequest("firecrawl", "remove"))).status,
      200,
    );
    assert.equal((await webSearch("company"))?.provider, "exa");
    assert.equal((await DELETE(searchRequest("exa", "remove"))).status, 200);
    assert.equal(await webSearch("company"), undefined);
  } finally {
    globalThis.fetch = original;
  }
  if (process.env.MARVOZ_TEST_VISUAL === "1") {
    const capture = await visualAudit({
      ok: true,
      status: 200,
      headers: new Headers(),
      html: '<meta name="viewport" content="width=device-width"><h1>Test title</h1><button>Request quote</button>',
      finalUrl: "https://fixture.invalid/",
    });
    assert.deepEqual(
      capture.visual.views.map((v) => v.device),
      ["desktop"],
    );
    assert.deepEqual(Object.keys(capture.images), ["desktop"]);
    assert.equal(capture.visual.views[0].width, 1440);
    assert.ok(
      capture.visual.views[0].findings.some((f) => f.includes("Request quote")),
    );
    assert.ok(capture.images.desktop && capture.images.desktop.length > 1000);
  }
  console.log(
    "Passed migration, session, admin evidence, desktop analysis, sharing, Gemini lifecycle, budget and competitor discovery tests.",
  );
  return report;
}
