import crypto from "crypto";
import { buildDeterministicScoring, scoreWithAI } from "@/lib/ai";
import { analyzeDigitalAge } from "@/lib/analyzers/digitalAge";
import { analyzeDigitalFootprint } from "@/lib/analyzers/digitalFootprint";
import { resolveTarget } from "@/lib/analyzers/resolve";
import { analyzeSecurity } from "@/lib/analyzers/security";
import { analyzeSocialFootprint } from "@/lib/analyzers/socialFootprint";
import { analyzeWebsiteInfo, fetchPageHtml } from "@/lib/analyzers/websiteInfo";
import { analyzeWebResearch, mergeDiscoveredSocialProfiles } from "@/lib/analyzers/webResearch";
import { checkRateLimit, getClientIp, getClientSession } from "@/lib/auth";
import { saveReport } from "@/lib/storage";
import type {
  AnalysisRequest,
  CategoryKey,
  CompetitorSummary,
  FullReport,
  ProgressEvent,
} from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;

async function runLightweightCompetitor(rawInput: string): Promise<CompetitorSummary> {
  try {
    const target = await resolveTarget(rawInput);
    const page = await fetchPageHtml(target.url, 8000);
    const [infoRes, secRes, fpRes, socRes, ageRes] = await Promise.allSettled([
      analyzeWebsiteInfo(target, page),
      analyzeSecurity(target, page.headers, page.finalUrl),
      analyzeDigitalFootprint(target, page.html, page.headers),
      analyzeSocialFootprint(page.html),
      analyzeDigitalAge(target),
    ]);

    const websiteInfo =
      infoRes.status === "fulfilled"
        ? infoRes.value
        : await analyzeWebsiteInfo(target, page);
    const security =
      secRes.status === "fulfilled"
        ? secRes.value
        : {
            isHttps: target.url.startsWith("https"),
            redirectsToHttps: false,
            tls: { valid: false, issuer: "", validTo: "", daysRemaining: null, protocol: "" },
            headers: [],
            emailDeliverability: {
              mxRecords: [],
              mxProvider: "Unknown",
              hasSpf: false,
              spfRecord: "",
              hasDmarc: false,
              dmarcRecord: "",
              dmarcPolicy: "missing" as const,
              dkimSelectorsFound: [],
            },
          };
    const digitalFootprint =
      fpRes.status === "fulfilled"
        ? fpRes.value
        : {
            hasRobotsTxt: false,
            hasSitemapXml: false,
            hasLlmsTxt: false,
            aiCrawlers: [],
            jsonLdTypes: [],
            martech: { crmAndMap: [], analytics: [], adPixels: [], hostingCdn: [], cmsAndFramework: [] },
            subdomains: [],
          };
    const socialFootprint =
      socRes.status === "fulfilled"
        ? socRes.value
        : {
            profiles: [],
            detectedCount: 0,
            hasLinkedIn: false,
            handleConsistency: "insufficient_data" as const,
            notes: [],
          };
    const digitalAge =
      ageRes.status === "fulfilled"
        ? ageRes.value
        : {
            rdapAvailable: false,
            registeredAt: null,
            updatedAt: null,
            expiresAt: null,
            registrar: null,
            domainAgeYears: null,
            waybackAvailable: false,
            earliestArchiveDate: null,
            archiveAgeYears: null,
            maturityTier: "Unknown" as const,
            notes: [],
          };

    const scoring = buildDeterministicScoring(target, {
      websiteInfo,
      security,
      digitalFootprint,
      socialFootprint,
      digitalAge,
    });

    const categoryScores = Object.fromEntries(
      (Object.keys(scoring.categories) as CategoryKey[]).map((k) => [k, scoring.categories[k].score])
    ) as Record<CategoryKey, number>;

    return {
      input: rawInput,
      domain: target.domain,
      companyName: target.companyName,
      overallScore: scoring.overallScore,
      grade: scoring.grade,
      categoryScores,
      highlights: scoring.topStrengths.slice(0, 3),
    };
  } catch (err) {
    return {
      input: rawInput,
      domain: rawInput,
      companyName: rawInput,
      overallScore: 0,
      grade: "F",
      categoryScores: {
        websiteInfo: 0,
        security: 0,
        digitalFootprint: 0,
        socialFootprint: 0,
        digitalAge: 0,
      },
      highlights: [],
      error: err instanceof Error ? err.message : "Failed to benchmark competitor.",
    };
  }
}

export async function POST(request: Request) {
  const session = await getClientSession(request);
  if (!session.authenticated || !session.sessionId) {
    return new Response(JSON.stringify({ error: "Unauthorized. Enter your invite code first." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rl = checkRateLimit(getClientIp(request));
  if (!rl.allowed) {
    return new Response(
      JSON.stringify({
        error: `Rate limit reached. Please wait ${rl.retryAfterSec}s before running another scan.`,
      }),
      { status: 429, headers: { "Content-Type": "application/json" } }
    );
  }

  let body: AnalysisRequest;
  try {
    body = (await request.json()) as AnalysisRequest;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON payload." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const query = (body.query || "").trim();
  const competitorInputs = (body.competitors || [])
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 2);

  if (!query) {
    return new Response(JSON.stringify({ error: "Please enter a B2B company name or website URL." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ProgressEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // stream closed
        }
      };

      try {
        // 1. Resolve & strict B2B pre-check
        send({ step: "resolving", status: "running", message: `Resolving "${query}"...` });
        const target = await resolveTarget(query);
        send({
          step: "resolving",
          status: "done",
          message: `Resolved to ${target.domain}${target.resolvedFromName ? ` (${target.companyName})` : ""}`,
        });

        send({ step: "b2b_check", status: "done", message: `Passed strict B2B domain & SSRF gate (${target.rootDomain})` });

        // Fetch homepage once to share across analyzers
        const prefetchedPage = await fetchPageHtml(target.url, 10000);

        // Emit running states for all 6 analyzers (including online AI web search)
        send({ step: "analyzing_info", status: "running", message: "Inspecting website info, positioning & B2B funnel..." });
        send({ step: "analyzing_security", status: "running", message: "Checking TLS, security headers & email deliverability..." });
        send({ step: "analyzing_footprint", status: "running", message: "Scanning MarTech stack, SEO & AI-Search (llms.txt)..." });
        send({ step: "analyzing_social", status: "running", message: "Discovering & verifying official B2B social profiles..." });
        send({ step: "analyzing_age", status: "running", message: "Querying RDAP & Wayback Machine for digital age..." });
        send({ step: "analyzing_web_research", status: "running", message: "Searching web for news, LinkedIn posts, profiles & mentions..." });

        const [infoRes, secRes, fpRes, socRes, ageRes, webResearchRes] = await Promise.all([
          analyzeWebsiteInfo(target, prefetchedPage).then((res) => {
            send({
              step: "analyzing_info",
              status: res.reachable ? "done" : "warn",
              message: res.reachable
                ? `Website info complete (${res.funnel.primaryCtas.length} CTAs, ${res.keyPages.filter((p) => p.exists).length} key pages)`
                : "Website HTML unreachable or WAF-blocked",
            });
            return res;
          }),
          analyzeSecurity(target, prefetchedPage.headers, prefetchedPage.finalUrl).then((res) => {
            send({
              step: "analyzing_security",
              status: "done",
              message: `Security complete (${res.headers.filter((h) => h.present).length}/${res.headers.length} headers, DMARC: ${res.emailDeliverability.dmarcPolicy})`,
            });
            return res;
          }),
          analyzeDigitalFootprint(target, prefetchedPage.html, prefetchedPage.headers).then((res) => {
            send({
              step: "analyzing_footprint",
              status: "done",
              message: `Footprint complete (${res.martech.analytics.length + res.martech.crmAndMap.length + res.martech.adPixels.length} MarTech tools)`,
            });
            return res;
          }),
          analyzeSocialFootprint(prefetchedPage.html).then((res) => {
            send({
              step: "analyzing_social",
              status: "done",
              message: `Social complete (${res.detectedCount} linked, LinkedIn: ${res.hasLinkedIn ? "Yes" : "No"})`,
            });
            return res;
          }),
          analyzeDigitalAge(target).then((res) => {
            send({
              step: "analyzing_age",
              status: res.rdapAvailable || res.waybackAvailable ? "done" : "warn",
              message: `Digital age complete (${res.maturityTier})`,
            });
            return res;
          }),
          analyzeWebResearch(target).then((res) => {
            send({
              step: "analyzing_web_research",
              status: res.available ? "done" : "warn",
              message: res.available
                ? `Web search complete (${res.sources.length} source(s), ${res.recentNews.length} news item(s))`
                : res.reason || "Online web search degraded gracefully",
            });
            return res;
          }),
        ]);

        // Enrich social footprint with any official profiles discovered via web search
        const enrichedSocial = mergeDiscoveredSocialProfiles(socRes, webResearchRes);

        // Optional Competitors
        let competitors: CompetitorSummary[] = [];
        if (competitorInputs.length > 0) {
          send({
            step: "analyzing_competitors",
            status: "running",
            message: `Benchmarking ${competitorInputs.length} competitor(s)...`,
          });
          competitors = await Promise.all(competitorInputs.map((c) => runLightweightCompetitor(c)));
          send({
            step: "analyzing_competitors",
            status: "done",
            message: `Competitor benchmark complete (${competitors.filter((c) => !c.error).length}/${competitors.length} succeeded)`,
          });
        }

        // AI Synthesis & Scoring
        send({ step: "ai_scoring", status: "running", message: "Synthesizing AI scores & 30/60/90-day roadmap..." });
        const { scoring } = await scoreWithAI(target, {
          websiteInfo: infoRes,
          security: secRes,
          digitalFootprint: fpRes,
          socialFootprint: enrichedSocial,
          digitalAge: ageRes,
          webResearch: webResearchRes,
        });
        send({
          step: "ai_scoring",
          status: "done",
          message: `Scoring complete — ${scoring.overallScore}/100 (${scoring.grade}) via ${scoring.mode === "gemini" ? "Gemini AI" : "Deterministic Evidence Engine"}`,
        });

        const report: FullReport = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          ownerSessionId: session.sessionId!,
          inviteCode: session.inviteCode || "UNKNOWN",
          target,
          analyzers: {
            websiteInfo: infoRes,
            security: secRes,
            digitalFootprint: fpRes,
            socialFootprint: enrichedSocial,
            digitalAge: ageRes,
            webResearch: webResearchRes,
          },
          scoring,
          competitors,
        };

        const saved = await saveReport(report);
        send({
          step: "complete",
          status: "done",
          message: "Executive report ready!",
          reportId: saved.id,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Analysis failed unexpectedly.";
        send({
          step: "error",
          status: "error",
          message,
          error: message,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
