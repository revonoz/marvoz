import { WebDetails } from "./WebDetails";
import { HistoryDetails } from "./HistoryDetails";
import { FootprintDetails } from "./FootprintDetails";
import { EmailDetails } from "./EmailDetails";
import { WebsiteDetails } from "./WebsiteDetails";
import { CopySnippetButton, ReportControls } from "./ReportControls";
import { EvidencePanel } from "./Intelligence";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Megaphone,
  Radio,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  Wallet,
  AlertTriangle,
  Bot,
  MousePointerClick,
} from "lucide-react";
import { MarvozDivider, MarvozMark } from "@/components/MarvozLogo";
import { MeetingGate } from "@/components/MeetingGate";
import { PipelineLeakCalculator } from "@/components/PipelineLeakCalculator";
import {
  DeltaBadge,
  getGradeBadgeClass,
  ScoreRing,
} from "@/components/ScoreRing";
import { BRAND } from "@/lib/brand";
import type {
  CategoryKey,
  CompetitorCapabilities,
  FullReport,
  RoadmapItem,
} from "@/lib/types";

function getReadinessBadge(score: number) {
  if (score >= 72) {
    return {
      label: "Strong Readiness",
      cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (score >= 48) {
    return {
      label: "Developing Readiness",
      cls: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "High Growth Opportunity",
    cls: "border-rose-200 bg-rose-50 text-rose-800",
  };
}

function getAreaBadge(verdict: string) {
  if (verdict === "Strong") {
    return {
      label: "Strong",
      cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (verdict === "Developing") {
    return {
      label: "Developing",
      cls: "border-amber-200 bg-amber-50 text-amber-700",
    };
  }
  if (verdict === "Unknown") {
    return {
      label: "Needs review",
      cls: "border-slate-200 bg-slate-100 text-slate-600",
    };
  }
  return {
    label: "Gap",
    cls: "border-rose-200 bg-rose-50 text-rose-700",
  };
}

function GrowthBarriersSection({
  companyName,
  guide,
  isAdmin,
}: {
  companyName: string;
  guide: NonNullable<FullReport["guidance"]>;
  isAdmin: boolean;
}) {
  const barriers = isAdmin ? guide.barriers : guide.barriers.slice(0, 3);
  return (
    <section className="sales">
      <div>
        <div className="kicker">
          {isAdmin
            ? `Priorities for ${companyName}`
            : `Top priorities for ${companyName}`}
        </div>
        <h2>Your biggest growth barriers</h2>
        <p>{guide.coverage}</p>
      </div>
      {barriers.length ? (
        barriers.map((b, i) => (
          <article key={b.topic}>
            <div className="kicker">
              0{i + 1} · {b.topic}
            </div>
            <h3 className="mt-1">{b.finding}</h3>
            <div className="fields mt-3">
              <div>
                <strong>
                  {isAdmin ? "Why it matters" : "Why buyers drop off"}
                </strong>
                <p>{b.impact}</p>
              </div>
              <div>
                <strong>How Marvoz can help</strong>
                <p>
                  {guide.services.find((s) => s.topic === b.topic)
                    ?.description || b.help}
                </p>
              </div>
            </div>
          </article>
        ))
      ) : (
        <p>
          No clear priority gaps emerged from the available evidence. Review the
          buyer journey with your own conversion data.
        </p>
      )}
    </section>
  );
}

function AdminRoadmapCard({ item }: { item: RoadmapItem }) {
  const impactStyle =
    item.impact === "High"
      ? "bg-red-50 text-red-700 border-red-200"
      : item.impact === "Medium"
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-slate-100 text-slate-600 border-slate-200";
  return (
    <div className="print-break-inside-avoid rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            {item.title}
          </div>
          <div className="text-xs text-slate-500">{item.category}</div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <span className={`rounded-full border px-2 py-0.5 ${impactStyle}`}>
            {item.impact} Impact
          </span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600">
            {item.effort} Effort
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        {item.explanation}
      </p>
      {item.snippet && (
        <div className="mt-3 overflow-hidden rounded-lg border border-[#DCD9CF] bg-[#181C1B]">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-[#F5F4F0]/70">
            <span>{item.snippetLabel || "Recommended Snippet"}</span>
            <CopySnippetButton text={item.snippet} />
          </div>
          <pre className="overflow-x-auto p-3 text-xs leading-relaxed text-[#6E9B87]">
            {item.snippet}
          </pre>
        </div>
      )}
    </div>
  );
}

export function ReportView({
  report,
  isAdmin = false,
  preview = false,
  shared = false,
  dashboardHref = "/admin",
  dashboardLabel = "Admin",
}: {
  report: FullReport;
  isAdmin?: boolean;
  preview?: boolean;
  shared?: boolean;
  dashboardHref?: string;
  dashboardLabel?: string;
}) {
  const { target, scoring, analyzers, competitors } = report;
  const { websiteInfo: info } = analyzers;
  const showEvidence = isAdmin && !shared;
  const showBenchmark = competitors.length > 0 || !!report.discoveryNote;
  const readiness = getReadinessBadge(scoring.overallScore);

  // Defensive fallbacks for any older saved report JSON
  const companyProfile = scoring.companyProfile || {
    industry: "B2B Services & Solutions",
    niche: "Commercial B2B",
    whatTheyDo: info.metaDescription || info.title || target.companyName,
    businessModel: "B2B Commercial",
    salesMotion: "Consultative Sales",
    coreOfferings: [],
  };
  const icpProfile = scoring.icpProfile || {
    targetIndustries: ["Mid-Market B2B"],
    companySize: "SMB to Mid-Market",
    decisionMakers: ["Operations Lead", "Founder / CEO"],
    buyingTriggers: ["Scaling operations"],
    painPointsSolved: ["Efficiency & visibility gaps"],
    dealMotion: "Discovery → Proposal",
  };
  const guide = report.guidance;

  const buyingCommittee = scoring.buyingCommittee || {
    champion: {
      score: scoring.categories.websiteInfo.score,
      verdict: "Partial" as const,
      signal: "Re-run scan for updated champion readiness.",
    },
    cfo: {
      score: scoring.categories.websiteInfo.score,
      verdict: "Partial" as const,
      signal: "Re-run scan for updated CFO proof readiness.",
    },
    itSecurity: {
      score: scoring.categories.security.score,
      verdict: "Partial" as const,
      signal: "Re-run scan for updated IT/Security posture.",
    },
    hiringSignal: {
      active: false,
      atsDetected: [],
      careersPageExists: false,
      note: "Re-run scan to detect hiring velocity signals.",
    },
  };

  const pipelineLeak = scoring.pipelineLeak || {
    estimatedConversionDragPct: 0,
    outboundDeliverabilityRisk: "Moderate" as const,
    defaultDealSizeUsd: 25000,
    defaultMonthlyVisitors: 2500,
    drivers: [
      "Positioning, proof, and outbound trust gaps identified during the diagnostic.",
    ],
  };

  const categoryOrder: CategoryKey[] = [
    "websiteInfo",
    "security",
    "digitalFootprint",
    "socialFootprint",
    "digitalAge",
  ];

  const gtmReadiness = scoring.gtmReadiness;
  const clientCapabilities: CompetitorCapabilities = {
    selfServeBooking:
      info.funnel.bookingTools.length > 0 ||
      info.funnel.hasTrialCta ||
      (info.funnel.interactiveDemoTools?.length || 0) > 0,
    publicPricing: info.funnel.hasPublicPricing,
    buyerProof:
      info.trust.hasCaseStudies ||
      info.trust.hasCustomerLogos ||
      info.trust.hasTestimonials,
    enforcedDmarc:
      !!scoring.categories.security.weight &&
      (analyzers.security.emailDeliverability.dmarcPolicy === "reject" ||
        analyzers.security.emailDeliverability.dmarcPolicy === "quarantine"),
    abmOrAdPixels:
      guide?.tracking ||
      analyzers.digitalFootprint.martech.adPixels.length > 0 ||
      (analyzers.digitalFootprint.martech.abmAndIntent?.length || 0) > 0,
    activeContent:
      analyzers.digitalFootprint.contentVelocity?.status === "Active (<30d)",
    aiCrawlerReady:
      analyzers.digitalFootprint.hasLlmsTxt ||
      (analyzers.digitalFootprint.aiCrawlers.length > 0 &&
        analyzers.digitalFootprint.aiCrawlers.every((c) => c.allowed)),
  };
  const differences = (
    [
      ["selfServeBooking", "instant booking or trials"],
      ["publicPricing", "public pricing"],
      ["buyerProof", "customer proof"],
      ["activeContent", "recent content"],
    ] as const
  ).flatMap(([key, title]) => {
    const other = competitors.find((c) => !c.error && c.capabilities?.[key]);
    return other && !clientCapabilities[key] && info.reachable
      ? [
          other.companyName +
            " shows " +
            title +
            " that we could not verify on your site.",
        ]
      : [];
  });
  const hasCapabilityMatrix = competitors.some(
    (c) => !c.error && c.capabilities,
  );

  return (
    <div className="min-h-screen bg-[#F5F4F0] pb-16 text-[#181C1B]">
      <ReportControls
        key={report.id}
        name={target.companyName}
        id={report.id}
        preview={preview}
        admin={isAdmin}
        dashboardHref={dashboardHref}
        dashboardLabel={dashboardLabel}
        shared={shared}
        input={{
          rescanOf: report.id,
          query: target.domain,
          competitors: shared
            ? []
            : competitors.map((c) => c.domain).filter(Boolean),
          discover: report.features?.discover ?? false,
          visual: false,
          vision: false,
        }}
      />
      <main className="mx-auto max-w-6xl space-y-7 px-6 pt-8">
        {isAdmin && (
          <div className="no-print flex flex-wrap gap-2">
            <a
              className="gtm-btn primary"
              href={
                dashboardHref +
                "/prospects?report=" +
                encodeURIComponent(report.id)
              }
            >
              Private intelligence
            </a>
            <a className="gtm-btn" href={"?client=1"}>
              Client report & PDF
            </a>
          </div>
        )}
        {/* White-Label Print Cover Header */}
        <div className="print-only pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <MarvozMark className="h-8 w-8" />
              <div className="text-lg font-bold text-[#181C1B]">
                {BRAND.COMPANY_NAME}
              </div>
            </div>
            <div className="text-right text-xs text-[#555E5B]">
              <div>Prepared by {BRAND.PREPARED_BY}</div>
              <div>{new Date(report.createdAt).toLocaleString()}</div>
            </div>
          </div>
          <MarvozDivider className="mt-4" />
        </div>

        {/* Hero Executive Summary */}
        <section className="apple-card print-break-inside-avoid rounded-[24px] p-6 sm:p-8">
          {isAdmin ? (
            <>
              <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#6E9B87]/40 bg-[#6E9B87]/10 px-2.5 py-0.5 text-xs font-semibold text-[#143D32]">
                      <Briefcase className="h-3.5 w-3.5" />
                      {companyProfile.industry}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        scoring.mode === "gemini"
                          ? "border-[#143D32]/25 bg-[#143D32]/5 text-[#143D32]"
                          : "border-[#DCD9CF] bg-[#F5F4F0] text-[#555E5B]"
                      }`}
                    >
                      <Sparkles className="h-3 w-3 text-[#6E9B87]" />
                      {scoring.mode === "gemini"
                        ? "Gemini Industry AI"
                        : "Industry-Adaptive Engine"}
                    </span>
                    <DeltaBadge delta={report.scoreDelta} />
                  </div>

                  <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#181C1B]">
                    {target.companyName}
                  </h1>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#555E5B]">
                    <a
                      href={target.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#143D32] hover:underline"
                    >
                      {target.domain}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <span>•</span>
                    <span>
                      Scanned {new Date(report.createdAt).toLocaleString()}
                    </span>
                    <span>•</span>
                    <span>
                      {scoring.isB2B ? "B2B fit" : "Uncertain B2B fit"} ·{" "}
                      {scoring.b2bConfidence}% signal score
                    </span>
                  </div>

                  <p className="mt-4 text-sm leading-relaxed text-slate-700">
                    {scoring.executiveSummary}
                  </p>
                </div>

                <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-100 bg-slate-50 px-8 py-6">
                  <ScoreRing
                    score={scoring.overallScore}
                    grade={scoring.grade}
                    size={136}
                  />
                  <div className="mt-2 text-xs font-semibold text-slate-600">
                    GTM readiness score
                  </div>
                  {guide && (
                    <p className="mt-2 max-w-52 text-center text-xs text-slate-500">
                      {guide.coverage}
                    </p>
                  )}
                  {report.previousScore !== undefined && (
                    <div className="mt-1 text-[11px] text-slate-500">
                      Previous: {report.previousScore}/100
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {categoryOrder.map((key) => {
                  const cat = scoring.categories[key];
                  return (
                    <a
                      key={key}
                      href={`#section-${key}`}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 transition hover:border-blue-300 hover:bg-white"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500">
                          {Number(cat.weight.toFixed(1))}% wt
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getGradeBadgeClass(cat.grade)}`}
                        >
                          {cat.weight ? cat.grade : "N/A"}
                        </span>
                      </div>
                      <div className="mt-1.5 text-2xl font-bold text-slate-900">
                        {cat.weight ? cat.score : "—"}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] font-medium leading-tight text-slate-600">
                        {cat.label}
                      </div>
                    </a>
                  );
                })}
              </div>

              {/* Strengths & Critical Gaps (Diagnostic Only) */}
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" /> Diagnostic Strengths
                  </h2>
                  <ul className="mt-2.5 space-y-1.5 text-xs text-emerald-950">
                    {scoring.topStrengths.map((s, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-red-800">
                    <AlertTriangle className="h-4 w-4" /> Gaps identified
                  </h2>
                  <ul className="mt-2.5 space-y-1.5 text-xs text-red-950">
                    {scoring.criticalGaps.map((g, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
                        <span>{g}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-[#6E9B87]/40 bg-[#6E9B87]/10 px-2.5 py-0.5 text-xs font-semibold text-[#143D32]">
                  <Briefcase className="h-3.5 w-3.5" />
                  {companyProfile.industry}
                </span>
                <span
                  className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${readiness.cls}`}
                >
                  {readiness.label}
                </span>
              </div>

              <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#181C1B]">
                {target.companyName}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#555E5B]">
                <a
                  href={target.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#143D32] hover:underline"
                >
                  {target.domain}
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span>•</span>
                <span>
                  Prepared {new Date(report.createdAt).toLocaleDateString()}
                </span>
              </div>

              <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-[#343A38]">
                {scoring.executiveSummary}
              </p>
            </div>
          )}
        </section>

        {isAdmin && (showEvidence || showBenchmark) && (
          <nav
            className="no-print flex flex-wrap gap-2"
            aria-label="Audit sections"
          >
            {showBenchmark && (
              <a className="gtm-btn" href="#benchmark">
                Competitor benchmark
              </a>
            )}
            {showEvidence && (
              <a href="#evidence" className="gtm-btn">
                Evidence
              </a>
            )}
          </nav>
        )}

        {!isAdmin && guide && (
          <GrowthBarriersSection
            companyName={target.companyName}
            guide={guide}
            isAdmin={false}
          />
        )}

        {/* 4-Area Buyer Health Check (Client) / 4-Pillar GTM Matrix (Admin) */}
        {gtmReadiness &&
          (isAdmin ? (
            <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    GTM readiness
                  </h2>
                  <p className="text-xs text-slate-500">
                    How buyers find you, evaluate your offer and start a
                    conversation.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-3 py-1 text-xs font-semibold text-[#143D32]">
                  <Radio className="h-3.5 w-3.5 text-[#6E9B87]" />
                  {gtmReadiness.primaryMotion}
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    title: "Inbound Capture",
                    icon: MousePointerClick,
                    dim: gtmReadiness.inboundCapture,
                  },
                  {
                    title: "Outbound infrastructure",
                    icon: Megaphone,
                    dim: gtmReadiness.outboundAbm,
                  },
                  {
                    title: "Social & Authority",
                    icon: UserCheck,
                    dim: gtmReadiness.socialAuthority,
                  },
                  {
                    title: "Digital discoverability",
                    icon: Bot,
                    dim: gtmReadiness.aiSearchGeo,
                  },
                ].map(({ title, icon: Icon, dim }) => {
                  const badgeStyle =
                    dim.verdict === "Unknown"
                      ? "bg-slate-100 text-slate-600"
                      : dim.verdict === "Strong"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : dim.verdict === "Developing"
                          ? "border-amber-200 bg-amber-50 text-amber-700"
                          : "border-red-200 bg-red-50 text-red-700";
                  const barStyle =
                    dim.score >= 72
                      ? "bg-emerald-500"
                      : dim.score >= 48
                        ? "bg-amber-500"
                        : "bg-red-500";
                  return (
                    <div
                      key={title}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <Icon className="h-4 w-4 text-[#143D32]" />
                            {title}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                          >
                            {dim.verdict}
                          </span>
                        </div>
                        {dim.verdict !== "Unknown" && (
                          <>
                            <div className="mt-3 flex items-baseline justify-between">
                              <span className="text-2xl font-bold text-slate-900">
                                {dim.score}
                              </span>
                              <span className="text-[11px] font-semibold text-slate-500">
                                {dim.grade}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={`h-full rounded-full ${barStyle}`}
                                style={{ width: `${dim.score}%` }}
                              />
                            </div>
                          </>
                        )}
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-600">
                          {dim.summary}
                        </p>
                      </div>
                      {dim.signals.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1 border-t border-slate-200/80 pt-2.5">
                          {dim.signals.map((sig, idx) => (
                            <span
                              key={idx}
                              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                            >
                              {sig}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-lg font-bold text-slate-900">
                  How buyers experience {target.companyName}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  A plain-English look at how easily prospects find you, trust
                  your offer, and book a conversation.
                </p>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    title: "Getting Found",
                    icon: Bot,
                    dim: gtmReadiness.aiSearchGeo,
                  },
                  {
                    title: "Converting Visitors",
                    icon: MousePointerClick,
                    dim: gtmReadiness.inboundCapture,
                  },
                  {
                    title: "Buyer Trust",
                    icon: UserCheck,
                    dim: gtmReadiness.socialAuthority,
                  },
                  {
                    title: "Outbound Readiness",
                    icon: Megaphone,
                    dim: gtmReadiness.outboundAbm,
                  },
                ].map(({ title, icon: Icon, dim }) => {
                  const badge = getAreaBadge(dim.verdict);
                  return (
                    <div
                      key={title}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <Icon className="h-4 w-4 text-[#143D32]" />
                          {title}
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-slate-600">
                        {dim.summary}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

        {/* Company & Industry Intelligence + Auto-Generated ICP (Admin Only) */}
        {isAdmin && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <Building2 className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Company &amp; Industry Intelligence
                  </h2>
                  <p className="text-xs text-slate-500">
                    Auto-discovered from homepage &amp; company pages
                  </p>
                </div>
              </div>
              <dl className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <dt className="text-[11px] font-medium text-slate-500">
                      Industry
                    </dt>
                    <dd className="mt-0.5 font-bold text-slate-900">
                      {companyProfile.industry}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <dt className="text-[11px] font-medium text-slate-500">
                      Niche / Focus
                    </dt>
                    <dd className="mt-0.5 font-bold text-slate-900">
                      {companyProfile.niche}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">What They Do</dt>
                  <dd className="mt-1 leading-relaxed text-slate-600">
                    {companyProfile.whatTheyDo}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Business Model
                    </dt>
                    <dd className="mt-0.5 text-slate-600">
                      {companyProfile.businessModel}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Sales Motion
                    </dt>
                    <dd className="mt-0.5 text-slate-600">
                      {companyProfile.salesMotion}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">
                    Detected Offerings / Capabilities
                  </dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {(companyProfile.coreOfferings || []).map((o, i) => (
                      <span
                        key={i}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {o}
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="print-break-inside-avoid rounded-2xl border border-blue-200 bg-gradient-to-br from-white to-blue-50/40 p-6 shadow-sm">
              <div className="flex items-center gap-2.5 border-b border-blue-100 pb-3.5">
                <Target className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Auto-Generated Ideal Customer Profile (ICP)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Built automatically from {companyProfile.industry} signals
                  </p>
                </div>
              </div>
              <dl className="mt-4 space-y-3 text-xs">
                <div>
                  <dt className="font-semibold text-slate-700">
                    Target Buyer Industries
                  </dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {(icpProfile.targetIndustries || []).map((ind, i) => (
                      <span
                        key={i}
                        className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-blue-800"
                      >
                        {ind}
                      </span>
                    ))}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Ideal Company Size
                    </dt>
                    <dd className="mt-0.5 text-slate-600">
                      {icpProfile.companySize}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Typical Deal Motion
                    </dt>
                    <dd className="mt-0.5 text-slate-600">
                      {icpProfile.dealMotion}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">
                    Primary Decision Makers
                  </dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {(icpProfile.decisionMakers || []).map((dm, i) => (
                      <span
                        key={i}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                      >
                        {dm}
                      </span>
                    ))}
                  </dd>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Buying Triggers
                    </dt>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                      {(icpProfile.buyingTriggers || [])
                        .slice(0, 3)
                        .map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                    </ul>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-700">
                      Pain Points Solved
                    </dt>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                      {(icpProfile.painPointsSolved || [])
                        .slice(0, 3)
                        .map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                    </ul>
                  </div>
                </div>
              </dl>
            </section>
          </div>
        )}

        {isAdmin && guide && (
          <GrowthBarriersSection
            companyName={target.companyName}
            guide={guide}
            isAdmin
          />
        )}
        {isAdmin && (
          <>
            <WebDetails report={report} />
            {/* Buying-Committee & Enterprise Procurement Readiness */}
            <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Buying-Committee &amp; Procurement Readiness
                  </h2>
                  <p className="text-xs text-slate-500">
                    How easily a deal survives internal review across Champion,
                    Finance, and IT / Security.
                  </p>
                </div>
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                    buyingCommittee.hiringSignal.active
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  {buyingCommittee.hiringSignal.active
                    ? "Active Hiring Signal"
                    : "No Hiring Signal Detected"}
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                {[
                  {
                    label: "Champion (Value & Clarity)",
                    icon: UserCheck,
                    data: buyingCommittee.champion,
                  },
                  {
                    label: "CFO / Finance (ROI & Proof)",
                    icon: Wallet,
                    data: buyingCommittee.cfo,
                  },
                  {
                    label: "IT / Security (Trust & Risk)",
                    icon: ShieldCheck,
                    data: buyingCommittee.itSecurity,
                  },
                ].map(({ label, icon: Icon, data }) => {
                  const barColor =
                    data.score >= 75
                      ? "bg-emerald-500"
                      : data.score >= 50
                        ? "bg-amber-500"
                        : "bg-red-500";
                  const badgeColor =
                    data.verdict === "Ready"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : data.verdict === "Partial"
                        ? "border-amber-200 bg-amber-50 text-amber-700"
                        : "border-red-200 bg-red-50 text-red-700";
                  return (
                    <div
                      key={label}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4 text-slate-700" />
                          <span className="text-xs font-bold text-slate-900">
                            {label}
                          </span>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeColor}`}
                        >
                          {data.verdict}
                        </span>
                      </div>
                      <div className="mt-3 flex items-baseline justify-between">
                        <span className="text-2xl font-bold text-slate-900">
                          {data.score}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          / 100
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${data.score}%` }}
                        />
                      </div>
                      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-600">
                        {data.signal}
                      </p>
                    </div>
                  );
                })}
              </div>

              <p className="mt-4 text-xs text-slate-600">
                <strong>Growth &amp; Hiring Velocity:</strong>{" "}
                {buyingCommittee.hiringSignal.note}
              </p>
            </section>
          </>
        )}
        {/* Competitor Snapshot (Client) / Head-to-Head Competitor Benchmark (Admin) */}
        {showBenchmark &&
          (isAdmin ? (
            <section
              id="benchmark"
              className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h2 className="text-lg font-bold text-slate-900">
                Head-to-Head Competitor Benchmark
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                All companies are scored using the same criteria. A dash means
                we could not confirm a capability.
              </p>
              {!!differences.length && (
                <div className="my-4 rounded-xl bg-[#F5F4F0] p-4 text-sm">
                  {differences.slice(0, 3).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  <p className="mt-2 font-medium">
                    Marvoz can compare these buyer journeys and help test which
                    differences matter to your customers.
                  </p>
                </div>
              )}
              {report.discoveryNote && (
                <p className="mt-2 text-xs text-slate-600">
                  {report.discoveryNote}
                </p>
              )}
              {competitors.length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Company</th>
                        <th className="px-4 py-3">Overall</th>
                        <th className="px-4 py-3">Info &amp; Fit</th>
                        <th className="px-4 py-3">Security</th>
                        <th className="px-4 py-3">Footprint</th>
                        <th className="px-4 py-3">Social</th>
                        <th className="px-4 py-3">Age</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr className="bg-blue-50/40 font-semibold">
                        <td className="px-4 py-3 text-slate-900">
                          {target.companyName}{" "}
                          <span className="ml-1 text-[10px] text-blue-600">
                            (Client)
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {scoring.overallScore} ({scoring.grade})
                        </td>
                        <td className="px-4 py-3">
                          {scoring.categories.websiteInfo.score}
                        </td>
                        <td className="px-4 py-3">
                          {scoring.categories.security.weight
                            ? scoring.categories.security.score
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          {scoring.categories.digitalFootprint.score}
                        </td>
                        <td className="px-4 py-3">
                          {scoring.categories.socialFootprint.weight
                            ? scoring.categories.socialFootprint.score
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          {scoring.categories.digitalAge.weight
                            ? scoring.categories.digitalAge.score
                            : "—"}
                        </td>
                      </tr>
                      {competitors.map((comp) => (
                        <tr key={comp.domain}>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {comp.companyName}
                            <div className="text-[11px] font-normal text-slate-500">
                              {comp.domain}
                            </div>
                            {comp.discoverySource && (
                              <a
                                className="text-[11px] text-[#143D32] underline"
                                href={comp.discoverySource}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Discovery source
                              </a>
                            )}
                          </td>
                          {comp.error ? (
                            <td colSpan={6} className="px-4 py-3 text-red-600">
                              {comp.error}
                            </td>
                          ) : (
                            <>
                              <td className="px-4 py-3 font-semibold">
                                {comp.overallScore} ({comp.grade})
                              </td>
                              <td className="px-4 py-3">
                                {comp.categoryScores.websiteInfo}
                              </td>
                              <td className="px-4 py-3">
                                {comp.emailUnverified
                                  ? "—"
                                  : comp.categoryScores.security}
                              </td>
                              <td className="px-4 py-3">
                                {comp.categoryScores.digitalFootprint}
                              </td>
                              <td className="px-4 py-3">
                                {comp.socialUnverified
                                  ? "—"
                                  : comp.categoryScores.socialFootprint}
                              </td>
                              <td className="px-4 py-3">
                                {comp.ageUnverified
                                  ? "—"
                                  : comp.categoryScores.digitalAge}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {hasCapabilityMatrix && (
                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                        GTM Capability Gap-to-Win Matrix
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2">Company</th>
                            <th className="px-3 py-2">
                              Instant Booking / Tour
                            </th>
                            <th className="px-3 py-2">Public Pricing</th>
                            <th className="px-3 py-2">Buyer Proof</th>
                            <th className="px-3 py-2">Enforced DMARC</th>
                            <th className="px-3 py-2">ABM / Ad Pixels</th>
                            <th className="px-3 py-2">
                              Fresh Content (&lt;30d)
                            </th>
                            <th className="px-3 py-2">AI Search Ready</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {[
                            {
                              name: target.companyName,
                              isClient: true,
                              caps: clientCapabilities,
                            },
                            ...competitors
                              .filter((c) => !c.error && c.capabilities)
                              .map((c) => ({
                                name: c.companyName,
                                isClient: false,
                                caps: c.capabilities!,
                              })),
                          ].map((row) => (
                            <tr
                              key={row.name}
                              className={
                                row.isClient
                                  ? "bg-blue-50/40 font-semibold"
                                  : ""
                              }
                            >
                              <td className="px-3 py-2.5 text-slate-900">
                                {row.name}
                                {row.isClient && (
                                  <span className="ml-1 text-[10px] text-blue-600">
                                    (Client)
                                  </span>
                                )}
                              </td>
                              {[
                                row.caps.selfServeBooking,
                                row.caps.publicPricing,
                                row.caps.buyerProof,
                                row.caps.enforcedDmarc,
                                row.caps.abmOrAdPixels,
                                row.caps.activeContent,
                                row.caps.aiCrawlerReady,
                              ].map((enabled, idx) => (
                                <td key={idx} className="px-3 py-2.5">
                                  <span
                                    className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                      enabled
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-slate-200 bg-slate-50 text-slate-400"
                                    }`}
                                  >
                                    {enabled ? "Observed" : "—"}
                                  </span>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          ) : (
            <section
              id="benchmark"
              className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7"
            >
              <h2 className="text-lg font-bold text-slate-900">
                Competitor Snapshot
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                How your buyer experience compares against the competitors we
                reviewed.
              </p>
              {!!differences.length && (
                <div className="my-4 rounded-xl bg-[#F5F4F0] p-4 text-sm text-[#181C1B]">
                  {differences.slice(0, 3).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  <p className="mt-2 font-medium text-[#143D32]">
                    Marvoz can compare these buyer journeys and help test which
                    differences matter to your customers.
                  </p>
                </div>
              )}
              {report.discoveryNote && (
                <p className="mt-2 text-xs text-slate-600">
                  {report.discoveryNote}
                </p>
              )}
              {competitors.length > 0 &&
                (hasCapabilityMatrix ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3">Company</th>
                          <th className="px-4 py-3">Easy Call Booking</th>
                          <th className="px-4 py-3">
                            Clear Offer &amp; Pricing
                          </th>
                          <th className="px-4 py-3">Customer Proof</th>
                          <th className="px-4 py-3">Fresh Updates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr className="bg-[#143D32]/5 font-semibold">
                          <td className="px-4 py-3 text-slate-900">
                            {target.companyName}{" "}
                            <span className="ml-1 text-[10px] text-[#143D32]">
                              (You)
                            </span>
                          </td>
                          {[
                            clientCapabilities.selfServeBooking,
                            clientCapabilities.publicPricing,
                            clientCapabilities.buyerProof,
                            clientCapabilities.activeContent,
                          ].map((enabled, idx) => (
                            <td key={idx} className="px-4 py-3">
                              <span
                                className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  enabled
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : "border-slate-200 bg-slate-50 text-slate-400"
                                }`}
                              >
                                {enabled ? "Yes" : "—"}
                              </span>
                            </td>
                          ))}
                        </tr>
                        {competitors.map((comp) => (
                          <tr key={comp.domain}>
                            <td className="px-4 py-3 font-medium text-slate-800">
                              <div>{comp.companyName}</div>
                              <div className="text-[11px] font-normal text-slate-500">
                                {comp.domain}
                              </div>
                            </td>
                            {comp.error ? (
                              <td
                                colSpan={4}
                                className="px-4 py-3 text-slate-500"
                              >
                                {comp.error}
                              </td>
                            ) : comp.capabilities ? (
                              [
                                comp.capabilities.selfServeBooking,
                                comp.capabilities.publicPricing,
                                comp.capabilities.buyerProof,
                                comp.capabilities.activeContent,
                              ].map((enabled, idx) => (
                                <td key={idx} className="px-4 py-3">
                                  <span
                                    className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                      enabled
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-slate-200 bg-slate-50 text-slate-400"
                                    }`}
                                  >
                                    {enabled ? "Yes" : "—"}
                                  </span>
                                </td>
                              ))
                            ) : (
                              <td
                                colSpan={4}
                                className="px-4 py-3 text-slate-400"
                              >
                                Limited public signals
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {competitors.map((comp) => (
                      <div
                        key={comp.domain}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-xs"
                      >
                        <div className="font-semibold text-slate-900">
                          {comp.companyName}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {comp.domain}
                        </div>
                        {comp.error && (
                          <div className="mt-1.5 text-slate-500">
                            {comp.error}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
            </section>
          ))}

        {isAdmin && (
          <>
            <WebsiteDetails report={report} isAdmin={isAdmin} shared={shared} />
            <EmailDetails report={report} />
            <FootprintDetails report={report} />
            <HistoryDetails report={report} />
            {showEvidence && <EvidencePanel report={report} />}
            <PipelineLeakCalculator
              companyName={target.companyName}
              model={pipelineLeak}
              hideCta
            />
          </>
        )}

        {!!guide?.services.length && (
          <section className="sales">
            <h2>How Marvoz can help {target.companyName}</h2>
            <div className="fields">
              {guide.services.map((s, i) => (
                <div className="sheet" key={i}>
                  <div className="kicker">{s.topic}</div>
                  <h3>{s.name}</h3>
                  <p>{s.description}</p>
                  {!shared && (
                    <a
                      className="mt-3 inline-block no-print"
                      href="#meeting-gate"
                    >
                      {s.cta || "Discuss this service"} →
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
        {isAdmin ? (
          <section className="print-break-before space-y-6 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <KeyRound className="h-3 w-3" /> Admin Only — Unredacted Fixes
                </span>
                <h2 className="mt-2 text-xl font-bold text-slate-900">
                  30 / 60 / 90-Day Remediation Playbook
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Visible only to Admin sessions. Non-admin clients see the
                  animated meeting gate and never receive these fixes.
                </p>
              </div>
              {report.inviteCode && (
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-semibold text-slate-700">
                  Invite: {report.inviteCode}
                </span>
              )}
            </div>

            {scoring.adminPlaybook ? (
              <>
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Week 1 — Quick Wins
                  </h3>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {scoring.adminPlaybook.week1QuickWins.map((item, i) => (
                      <AdminRoadmapCard key={i} item={item} />
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700">
                    Day 30 — Conversion &amp; Visibility Fixes
                  </h3>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {scoring.adminPlaybook.day30Fixes.map((item, i) => (
                      <AdminRoadmapCard key={i} item={item} />
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Day 90 — Strategic Enterprise Moves
                  </h3>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {scoring.adminPlaybook.day90Strategic.map((item, i) => (
                      <AdminRoadmapCard key={i} item={item} />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                This report was generated before the Admin Playbook update.
                Click <strong>Re-Scan</strong> above to populate full unredacted
                fixes and snippets.
              </div>
            )}
          </section>
        ) : shared ? null : (
          <MeetingGate
            reportId={report.id}
            companyName={target.companyName}
            preview={preview}
            booking={guide?.booking}
          />
        )}

        <footer className="border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
          <div>{BRAND.REPORT_FOOTER}</div>
          <div className="mt-1">
            {BRAND.COMPANY_NAME} · {BRAND.DOMAIN}
          </div>
        </footer>
      </main>
    </div>
  );
}
