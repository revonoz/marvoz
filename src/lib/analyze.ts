import { interpretDesktop } from "./vision";
import { buildDeterministicScoring, classifyCompanyAndIcp } from "./ai";
import { scoreWithAI } from "./synthesis";
import { resolveTarget } from "./analyzers/resolve";
import { analyzeDigitalAge } from "./analyzers/digitalAge";
import { analyzeDigitalFootprint } from "./analyzers/digitalFootprint";
import { analyzeSecurity } from "./analyzers/security";
import { analyzeSocialFootprint } from "./analyzers/socialFootprint";
import { siteCrawl } from "./siteCrawl";
import {
  analyzeWebsiteInfo,
  extractBrandNameFromHtml,
  type FetchedPage,
  hasHomepageEvidence,
} from "./analyzers/websiteInfo";
import { resolveSocial } from "./analyzers/socialDiscovery";
import { analyzeWebResearch } from "./analyzers/webResearch";
import { collectEvidence } from "./evidence";
import { discoverCompetitors } from "./market";
import { visualAudit } from "./visual";
import type {
  AnalysisRequest,
  CategoryKey,
  CompetitorSummary,
  FullReport,
  ProgressEvent,
  ResolvedTarget,
} from "./types";

type Send = (event: ProgressEvent) => void;
async function inspect(
  target: ResolvedTarget,
  page: FetchedPage,
  loadPage: (url: string) => Promise<FetchedPage>,
  send: Send = () => {},
) {
  async function step<T>(key: ProgressEvent["step"], message: string, run: () => Promise<T>) {
    send({ step: key, status: "running", message });
    const data = await run();
    send({ step: key, status: "done", message: message + " complete" });
    return data;
  }
  const [websiteInfo, security, digitalFootprint, socialFootprint, digitalAge] = await Promise.all([
    step("analyzing_info", "Homepage and conversion paths", () =>
      analyzeWebsiteInfo(target, page, undefined, loadPage),
    ),
    step("analyzing_security", "Transport and email", () =>
      analyzeSecurity(target, page.originAvailable === false ? undefined : page.headers, page.finalUrl),
    ),
    step("analyzing_footprint", "Search and marketing signals", () =>
      analyzeDigitalFootprint(target, page.originalHtml || page.html, page.headers),
    ),
    step("analyzing_social", "Social profile links", () =>
      analyzeSocialFootprint(page.html, page.finalUrl, undefined, loadPage),
    ),
    step("analyzing_age", "Domain history", () => analyzeDigitalAge(target)),
  ]);
  if (!websiteInfo.reachable) throw Error(websiteInfo.error || "Homepage inaccessible.");
  return { websiteInfo, security, digitalFootprint, socialFootprint, digitalAge };
}
async function competitor(input: string, source?: string): Promise<CompetitorSummary> {
  try {
    const target = await resolveTarget(input);
    const crawl = siteCrawl(target.url);
    const page = await crawl.homepage(8000);
    if (!hasHomepageEvidence(page)) throw Error("Unavailable");
    if (!target.resolvedFromName) {
      target.companyName = extractBrandNameFromHtml(page.html, target.companyName, target.rootDomain);
    }
    const facts = await inspect(target, page, crawl.page);
    facts.socialFootprint = await resolveSocial(target, facts.websiteInfo, facts.socialFootprint);
    const score = buildDeterministicScoring(target, facts);
    return {
      input,
      domain: target.domain,
      companyName: target.companyName,
      overallScore: score.overallScore,
      grade: score.grade,
      categoryScores: Object.fromEntries(Object.entries(score.categories).map(([k, v]) => [k, v.score])) as Record<
        CategoryKey,
        number
      >,
      highlights: score.topStrengths.slice(0, 3),
      socialUnverified: !score.categories.socialFootprint.weight,
      emailUnverified: !score.categories.security.weight,
      ageUnverified: !score.categories.digitalAge.weight,
      capabilities: {
        selfServeBooking:
          facts.websiteInfo.funnel.bookingTools.length > 0 ||
          facts.websiteInfo.funnel.hasTrialCta ||
          (facts.websiteInfo.funnel.interactiveDemoTools?.length || 0) > 0,
        publicPricing: facts.websiteInfo.funnel.hasPublicPricing,
        buyerProof:
          facts.websiteInfo.trust.hasCaseStudies ||
          facts.websiteInfo.trust.hasCustomerLogos ||
          facts.websiteInfo.trust.hasTestimonials,
        enforcedDmarc:
          !!score.categories.security.weight &&
          (facts.security.emailDeliverability.dmarcPolicy === "reject" ||
            facts.security.emailDeliverability.dmarcPolicy === "quarantine"),
        abmOrAdPixels:
          facts.digitalFootprint.martech.adPixels.length > 0 ||
          (facts.digitalFootprint.martech.abmAndIntent?.length || 0) > 0,
        activeContent: facts.digitalFootprint.contentVelocity?.status === "Active (<30d)",
        aiCrawlerReady:
          facts.digitalFootprint.hasLlmsTxt ||
          (facts.digitalFootprint.aiCrawlers.length > 0 &&
            facts.digitalFootprint.aiCrawlers.every((c) => c.allowed)),
      },
      discoverySource: source,
    };
  } catch {
    return {
      input,
      domain: input,
      companyName: input,
      overallScore: 0,
      grade: "F",
      categoryScores: {} as Record<CategoryKey, number>,
      highlights: [],
      error: "Insufficient public evidence. Check this domain or retry.",
    };
  }
}
export async function analyze(input: AnalysisRequest, owner: string, invite: string, id: string, send: Send) {
  const stage = (step: ProgressEvent["step"], status: ProgressEvent["status"], message: string) =>
    send({ step, status, message });
  stage("resolving", "running", "Checking company domain");
  const target = await resolveTarget(input.query);
  stage("resolving", "done", target.domain);
  const crawl = siteCrawl(target.url);
  const page = await crawl.homepage();
  if (!hasHomepageEvidence(page))
    throw Error(
      "Insufficient homepage evidence" +
        (page.status ? " (HTTP " + page.status + ")" : "") +
        ". Check the domain or retry later.",
    );
  if (!target.resolvedFromName) {
    target.companyName = extractBrandNameFromHtml(page.html, target.companyName, target.rootDomain);
  }
  stage("b2b_check", "done", "Public homepage found. B2B fit is evaluated from content.");
  const manual = [...new Set((input.competitors || []).map((t) => t.trim()).filter(Boolean))].slice(0, 2);
  const compare = manual.length > 0 || input.discover;
  if (compare) stage("analyzing_competitors", "running", "Comparing competitors using the same scoring rules");
  const manualResults = Promise.all(manual.map((v) => competitor(v)));
  stage("analyzing_web_research", "running", "Looking for sourced company research");
  const research = analyzeWebResearch(target).then((result) => {
    stage(
      "analyzing_web_research",
      result.available ? "done" : "warn",
      result.available ? result.sources.length + " sources" : result.reason || "No sourced research",
    );
    return result;
  });
  if (input.visual) stage("visual", "running", "Checking the first desktop screen");
  const visual = input.visual
    ? visualAudit(page).then(async (result) => {
        if (result.images.desktop && input.vision) {
          await interpretDesktop(result.visual, result.images.desktop);
        }
        if (!result.images.desktop) stage("visual", "warn", "Desktop capture unavailable");
        else if (input.vision && !result.visual.vision?.length)
          stage("visual", "warn", "AI review unavailable. Desktop checks complete.");
        else
          stage(
            "visual",
            "done",
            result.visual.vision?.length ? "Desktop AI analysis complete" : "Desktop checks complete",
          );
        return result;
      })
    : undefined;
  const facts = await inspect(target, page, crawl.page, send);
  const profile = classifyCompanyAndIcp(target, facts.websiteInfo).companyProfile;
  const automatic =
    input.discover && manual.length < 2 ? discoverCompetitors(target, profile) : Promise.resolve([]);
  const scoringPromise = research.then(async (webResearch) => {
    stage("ai_scoring", "running", "Reviewing evidence and buyer fit");
    const analyzers = {
      ...facts,
      webResearch,
      socialFootprint: await resolveSocial(target, facts.websiteInfo, facts.socialFootprint, webResearch),
    };
    const { scoring } = await scoreWithAI(target, analyzers);
    stage("ai_scoring", "done", scoring.overallScore + "/100 · " + scoring.mode);
    return { analyzers, scoring };
  });
  const [entered, suggestions] = await Promise.all([manualResults, automatic]);
  const extra = await Promise.all(
    suggestions
      .filter((s) => !entered.some((c) => c.domain === s.domain))
      .slice(0, 2 - manual.length)
      .map((v) => competitor(v.domain, v.source)),
  );
  const competitors = [...entered, ...extra].filter(
    (v, i, all) => v.domain !== target.domain && all.findIndex((c) => c.domain === v.domain) === i,
  );
  const discoveryNote =
    input.discover && manual.length < 2 && !extra.length
      ? "No additional sourced competitors found. Try adding a domain manually or checking Gemini settings."
      : undefined;
  if (compare)
    stage(
      "analyzing_competitors",
      competitors.some((c) => !c.error) ? "done" : "warn",
      competitors.filter((c) => !c.error).length + " companies benchmarked",
    );
  const [{ scoring, analyzers }, screens] = await Promise.all([scoringPromise, visual]);
  const report: FullReport = {
    id,
    createdAt: new Date().toISOString(),
    ownerSessionId: owner,
    inviteCode: invite,
    target,
    scoring,
    analyzers,
    competitors,
    visual: screens?.visual,
    features: {
      discover: input.discover,
      visual: input.visual,
      vision: input.vision,
    },
    discoveryNote,
  };
  report.evidence = collectEvidence(report);
  return { report, images: screens?.images };
}
