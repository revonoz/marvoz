"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Lock,
  Printer,
  RefreshCw,
  Share2,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { MarvozDivider, MarvozMark } from "@/components/MarvozLogo";
import { MeetingGate } from "@/components/MeetingGate";
import { PipelineLeakCalculator } from "@/components/PipelineLeakCalculator";
import { DeltaBadge, getGradeBadgeClass, ScoreRing } from "@/components/ScoreRing";
import { BRAND } from "@/lib/brand";
import type { CategoryKey, FullReport, RoadmapItem } from "@/lib/types";

function CopySnippetButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // ignore
        }
      }}
      className="no-print inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : label}
    </button>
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
          <div className="text-sm font-semibold text-slate-900">{item.title}</div>
          <div className="text-xs text-slate-500">{item.category}</div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <span className={`rounded-full border px-2 py-0.5 ${impactStyle}`}>{item.impact} Impact</span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600">
            {item.effort} Effort
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.explanation}</p>
      {item.snippet && (
        <div className="mt-3 overflow-hidden rounded-lg border border-[#DCD9CF] bg-[#181C1B]">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-[#F5F4F0]/70">
            <span>{item.snippetLabel || "Recommended Snippet"}</span>
            <CopySnippetButton text={item.snippet} />
          </div>
          <pre className="overflow-x-auto p-3 text-xs leading-relaxed text-[#6E9B87]">{item.snippet}</pre>
        </div>
      )}
    </div>
  );
}

export function ReportView({ report, isAdmin = false }: { report: FullReport; isAdmin?: boolean }) {
  const router = useRouter();
  const [shareCopied, setShareCopied] = useState(false);
  const [rescanning, setRescanning] = useState(false);

  const { target, scoring, analyzers, competitors } = report;
  const { websiteInfo: info, security: sec, digitalFootprint: fp, socialFootprint: soc, digitalAge: age, webResearch } = analyzers;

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
  const lockedFixCount = scoring.lockedFixCount ?? scoring.lockedFixTeasers?.length ?? 6;
  const lockedFixTeasers = scoring.lockedFixTeasers || [];

  const buyingCommittee = scoring.buyingCommittee || {
    champion: { score: scoring.categories.websiteInfo.score, verdict: "Partial" as const, signal: "Re-run scan for updated champion readiness." },
    cfo: { score: scoring.categories.websiteInfo.score, verdict: "Partial" as const, signal: "Re-run scan for updated CFO proof readiness." },
    itSecurity: { score: scoring.categories.security.score, verdict: "Partial" as const, signal: "Re-run scan for updated IT/Security posture." },
    hiringSignal: { active: false, atsDetected: [], careersPageExists: false, note: "Re-run scan to detect hiring velocity signals." },
  };

  const pipelineLeak = scoring.pipelineLeak || {
    estimatedConversionDragPct: Math.max(10, Math.round(10 + ((100 - scoring.overallScore) / 100) * 35)),
    outboundDeliverabilityRisk: "Moderate" as const,
    defaultDealSizeUsd: 25000,
    defaultMonthlyVisitors: 2500,
    drivers: ["Positioning, proof, and outbound trust gaps identified during the diagnostic."],
  };

  const categoryOrder: CategoryKey[] = [
    "websiteInfo",
    "security",
    "digitalFootprint",
    "socialFootprint",
    "digitalAge",
  ];

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  async function handleRescan() {
    setRescanning(true);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: target.domain,
          competitors: competitors.map((c) => c.domain).filter(Boolean),
        }),
      });
      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          try {
            const ev = JSON.parse(line);
            if (ev.step === "complete" && ev.reportId) {
              router.push(`/report/${ev.reportId}`);
              return;
            }
          } catch {
            // ignore
          }
        }
      }
    } finally {
      setRescanning(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F4F0] pb-16 text-[#181C1B]">
      {/* Top Action Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-[#DCD9CF] bg-[#F5F4F0]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-[#ECEAE3]/50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              New Audit
            </Link>
            <div className="hidden items-center gap-2.5 sm:flex">
              <MarvozMark className="h-6 w-6" />
              <div>
                <div className="text-xs font-bold text-[#181C1B]">{BRAND.COMPANY_NAME}</div>
                <div className="font-mono text-[10px] text-[#555E5B]">Prepared for {target.companyName}</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <>
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#6E9B87]/40 bg-[#143D32]/10 px-3 py-1.5 text-xs font-semibold text-[#143D32] hover:bg-[#143D32]/15"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Admin Unredacted View
                </Link>
              </>
            ) : (
              <a
                href="#meeting-gate"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#143D32] px-3.5 py-1.5 text-xs font-semibold text-[#F5F4F0] hover:bg-[#0F2E26]"
              >
                <Lock className="h-3.5 w-3.5" />
                Unlock {lockedFixCount} Fixes — Book Meeting
              </a>
            )}
            <button
              type="button"
              onClick={handleRescan}
              disabled={rescanning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? "animate-spin" : ""}`} />
              {rescanning ? "Re-scanning..." : "Re-Scan"}
            </button>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
            >
              {shareCopied ? <Check className="h-3.5 w-3.5 text-[#143D32]" /> : <Share2 className="h-3.5 w-3.5" />}
              {shareCopied ? "Link Copied" : "Share Link"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#181C1B] px-3 py-1.5 text-xs font-semibold text-[#F5F4F0] hover:bg-[#143D32]"
            >
              <Printer className="h-3.5 w-3.5" />
              Export PDF
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-7 px-6 pt-8">
        {/* White-Label Print Cover Header */}
        <div className="print-only pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <MarvozMark className="h-8 w-8" />
              <div>
                <div className="text-lg font-bold text-[#181C1B]">{BRAND.COMPANY_NAME}</div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#6E9B87]">{BRAND.TAGLINE}</div>
              </div>
            </div>
            <div className="text-right text-xs text-[#555E5B]">
              <div>Prepared by {BRAND.PREPARED_BY}</div>
              <div>{new Date(report.createdAt).toLocaleString()}</div>
            </div>
          </div>
          <MarvozDivider className="mt-4" />
        </div>

        {/* Hero Executive Scorecard */}
        <section className="print-break-inside-avoid rounded-2xl border border-[#DCD9CF] bg-white p-6 sm:p-8">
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
                  {scoring.mode === "gemini" ? "Gemini Industry AI" : "Industry-Adaptive Engine"}
                </span>
                <DeltaBadge delta={report.scoreDelta} />
              </div>

              <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#181C1B]">{target.companyName}</h1>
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
                <span>Scanned {new Date(report.createdAt).toLocaleString()}</span>
                <span>•</span>
                <span>B2B Confidence: {scoring.b2bConfidence}%</span>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-slate-700">{scoring.executiveSummary}</p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-100 bg-slate-50 px-8 py-6">
              <ScoreRing score={scoring.overallScore} grade={scoring.grade} size={136} />
              <div className="mt-2 text-xs font-semibold text-slate-600">Industry-Adjusted Score</div>
              {report.previousScore !== undefined && (
                <div className="mt-1 text-[11px] text-slate-500">Previous: {report.previousScore}/100</div>
              )}
            </div>
          </div>

          {/* 6 Category Quick Grid */}
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {categoryOrder.map((key) => {
              const cat = scoring.categories[key];
              return (
                <a
                  key={key}
                  href={`#section-${key}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 transition hover:border-blue-300 hover:bg-white"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500">{cat.weight}% wt</span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getGradeBadgeClass(cat.grade)}`}>
                      {cat.grade}
                    </span>
                  </div>
                  <div className="mt-1.5 text-2xl font-bold text-slate-900">{cat.score}</div>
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
                <AlertTriangle className="h-4 w-4" /> Gaps Identified (Fixes Locked)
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
        </section>

        {/* Company & Industry Intelligence + Auto-Generated ICP */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
              <Building2 className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Company &amp; Industry Intelligence</h2>
                <p className="text-xs text-slate-500">Auto-discovered from homepage &amp; company pages</p>
              </div>
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-[11px] font-medium text-slate-500">Industry</dt>
                  <dd className="mt-0.5 font-bold text-slate-900">{companyProfile.industry}</dd>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-[11px] font-medium text-slate-500">Niche / Focus</dt>
                  <dd className="mt-0.5 font-bold text-slate-900">{companyProfile.niche}</dd>
                </div>
              </div>
              <div>
                <dt className="font-semibold text-slate-700">What They Do</dt>
                <dd className="mt-1 leading-relaxed text-slate-600">{companyProfile.whatTheyDo}</dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="font-semibold text-slate-700">Business Model</dt>
                  <dd className="mt-0.5 text-slate-600">{companyProfile.businessModel}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">Sales Motion</dt>
                  <dd className="mt-0.5 text-slate-600">{companyProfile.salesMotion}</dd>
                </div>
              </div>
              <div>
                <dt className="font-semibold text-slate-700">Detected Offerings / Capabilities</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {companyProfile.coreOfferings.map((o, i) => (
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
                <h2 className="text-base font-bold text-slate-900">Auto-Generated Ideal Customer Profile (ICP)</h2>
                <p className="text-xs text-slate-500">Built automatically from {companyProfile.industry} signals</p>
              </div>
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div>
                <dt className="font-semibold text-slate-700">Target Buyer Industries</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {icpProfile.targetIndustries.map((ind, i) => (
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
                  <dt className="font-semibold text-slate-700">Ideal Company Size</dt>
                  <dd className="mt-0.5 text-slate-600">{icpProfile.companySize}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">Typical Deal Motion</dt>
                  <dd className="mt-0.5 text-slate-600">{icpProfile.dealMotion}</dd>
                </div>
              </div>
              <div>
                <dt className="font-semibold text-slate-700">Primary Decision Makers</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {icpProfile.decisionMakers.map((dm, i) => (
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
                  <dt className="font-semibold text-slate-700">Buying Triggers</dt>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                    {icpProfile.buyingTriggers.slice(0, 3).map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">Pain Points Solved</dt>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                    {icpProfile.painPointsSolved.slice(0, 3).map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </dl>
          </section>
        </div>

        {/* Online Web, News & LinkedIn Intelligence (Google Search Grounding) */}
        {webResearch?.available && (
          <section className="print-break-inside-avoid rounded-2xl border border-[#DCD9CF] bg-white p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD9CF] pb-4">
              <div>
                <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E9B87]">
                  AI Google Search Grounding
                </div>
                <h2 className="mt-1 text-lg font-bold text-[#181C1B]">
                  Online Web, News &amp; LinkedIn Intelligence
                </h2>
                <p className="mt-0.5 text-xs text-[#555E5B]">
                  Live external research gathered across search, press, LinkedIn, and third-party B2B directories.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-3 py-1 font-mono text-[11px] font-semibold text-[#143D32]">
                <Globe className="h-3.5 w-3.5 text-[#6E9B87]" />
                {webResearch.sources.length} verified source{webResearch.sources.length === 1 ? "" : "s"}
              </span>
            </div>

            {webResearch.companyOverview && (
              <p className="mt-4 text-sm leading-relaxed text-[#181C1B]">{webResearch.companyOverview}</p>
            )}

            {(webResearch.foundedYear || webResearch.headquarters || webResearch.fundingOrScale || webResearch.leadership?.length) && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {webResearch.foundedYear && (
                  <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E9B87]">Founded</div>
                    <div className="mt-1 text-xs font-semibold text-[#181C1B]">{webResearch.foundedYear}</div>
                  </div>
                )}
                {webResearch.headquarters && (
                  <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E9B87]">Headquarters</div>
                    <div className="mt-1 text-xs font-semibold text-[#181C1B]">{webResearch.headquarters}</div>
                  </div>
                )}
                {webResearch.fundingOrScale && (
                  <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E9B87]">Scale / Funding</div>
                    <div className="mt-1 text-xs font-semibold text-[#181C1B]">{webResearch.fundingOrScale}</div>
                  </div>
                )}
                {webResearch.leadership && webResearch.leadership.length > 0 && (
                  <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E9B87]">Leadership</div>
                    <div className="mt-1 text-xs font-semibold text-[#181C1B]">
                      {webResearch.leadership.slice(0, 2).join(", ")}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* LinkedIn Profile & Activity */}
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#181C1B]">LinkedIn Profile &amp; Activity</h3>
                  {webResearch.linkedin.profileUrl && (
                    <a
                      href={webResearch.linkedin.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#143D32] hover:text-[#6E9B87]"
                    >
                      Open Profile
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                {webResearch.linkedin.followerEstimate && (
                  <div className="mt-1 font-mono text-[11px] text-[#6E9B87]">
                    {webResearch.linkedin.followerEstimate}
                  </div>
                )}
                <p className="mt-2 text-xs leading-relaxed text-[#555E5B]">
                  {webResearch.linkedin.activitySummary || "No public LinkedIn activity summary retrieved."}
                </p>
                {webResearch.linkedin.recentPostsOrThemes.length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-xs text-[#181C1B]">
                    {webResearch.linkedin.recentPostsOrThemes.map((theme, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#5E8EB5]" />
                        <span>{theme}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Recent News & Press */}
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-4">
                <h3 className="text-sm font-semibold text-[#181C1B]">Recent News &amp; Press</h3>
                {webResearch.recentNews.length > 0 ? (
                  <ul className="mt-3 space-y-3">
                    {webResearch.recentNews.map((item, i) => (
                      <li key={i} className="border-b border-[#DCD9CF]/60 pb-2.5 last:border-b-0 last:pb-0">
                        <div className="flex items-start justify-between gap-2">
                          {item.url ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-semibold text-[#143D32] hover:underline"
                            >
                              {item.title}
                            </a>
                          ) : (
                            <span className="text-xs font-semibold text-[#181C1B]">{item.title}</span>
                          )}
                          {(item.date || item.source) && (
                            <span className="shrink-0 font-mono text-[10px] text-[#555E5B]">
                              {[item.source, item.date].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </div>
                        {item.summary && (
                          <p className="mt-1 text-xs leading-relaxed text-[#555E5B]">{item.summary}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[#555E5B]">No recent press or news items found in public search.</p>
                )}
              </div>
            </div>

            {webResearch.thirdPartyMentions.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E9B87]">
                  Third-Party Mentions &amp; Reviews
                </div>
                <div className="flex flex-wrap gap-2">
                  {webResearch.thirdPartyMentions.map((m, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/70 px-2.5 py-1 text-xs text-[#181C1B]"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {webResearch.sources.length > 0 && (
              <div className="mt-4 border-t border-[#DCD9CF] pt-3">
                <div className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#555E5B]">
                  Verified Web Sources
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {webResearch.sources.slice(0, 8).map((src, i) => (
                    <a
                      key={i}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#DCD9CF] bg-white px-2.5 py-0.5 text-[11px] text-[#143D32] hover:border-[#6E9B87]"
                    >
                      <span className="max-w-[180px] truncate">{src.title}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[#6E9B87]" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Buying-Committee & Enterprise Procurement Readiness */}
        <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Buying-Committee &amp; Procurement Readiness</h2>
              <p className="text-xs text-slate-500">
                How easily a deal survives internal review across Champion, Finance, and IT / Security.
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
              {buyingCommittee.hiringSignal.active ? "Active Hiring Signal" : "No Hiring Signal Detected"}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              { label: "Champion (Value & Clarity)", icon: UserCheck, data: buyingCommittee.champion },
              { label: "CFO / Finance (ROI & Proof)", icon: Wallet, data: buyingCommittee.cfo },
              { label: "IT / Security (Trust & Risk)", icon: ShieldCheck, data: buyingCommittee.itSecurity },
            ].map(({ label, icon: Icon, data }) => {
              const barColor =
                data.score >= 75 ? "bg-emerald-500" : data.score >= 50 ? "bg-amber-500" : "bg-red-500";
              const badgeColor =
                data.verdict === "Ready"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : data.verdict === "Partial"
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : "border-red-200 bg-red-50 text-red-700";
              return (
                <div key={label} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-slate-700" />
                      <span className="text-xs font-bold text-slate-900">{label}</span>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeColor}`}>
                      {data.verdict}
                    </span>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-slate-900">{data.score}</span>
                    <span className="text-[11px] text-slate-500">/ 100</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${data.score}%` }} />
                  </div>
                  <p className="mt-2.5 text-[11px] leading-relaxed text-slate-600">{data.signal}</p>
                </div>
              );
            })}
          </div>

          <p className="mt-4 text-xs text-slate-600">
            <strong>Growth &amp; Hiring Velocity:</strong> {buyingCommittee.hiringSignal.note}
          </p>
        </section>

        {/* Head-to-Head Competitor Comparison */}
        {competitors.length > 0 && (
          <section className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Head-to-Head Competitor Benchmark</h2>
            <p className="mt-1 text-xs text-slate-500">
              Competitors are scored in lightweight mode across core GTM &amp; technical signals.
            </p>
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
                      {target.companyName} <span className="ml-1 text-[10px] text-blue-600">(Client)</span>
                    </td>
                    <td className="px-4 py-3">
                      {scoring.overallScore} ({scoring.grade})
                    </td>
                    <td className="px-4 py-3">{scoring.categories.websiteInfo.score}</td>
                    <td className="px-4 py-3">{scoring.categories.security.score}</td>
                    <td className="px-4 py-3">{scoring.categories.digitalFootprint.score}</td>
                    <td className="px-4 py-3">{scoring.categories.socialFootprint.score}</td>
                    <td className="px-4 py-3">{scoring.categories.digitalAge.score}</td>
                  </tr>
                  {competitors.map((comp) => (
                    <tr key={comp.domain}>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {comp.companyName}
                        <div className="text-[11px] font-normal text-slate-500">{comp.domain}</div>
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
                          <td className="px-4 py-3">{comp.categoryScores.websiteInfo}</td>
                          <td className="px-4 py-3">{comp.categoryScores.security}</td>
                          <td className="px-4 py-3">{comp.categoryScores.digitalFootprint}</td>
                          <td className="px-4 py-3">{comp.categoryScores.socialFootprint}</td>
                          <td className="px-4 py-3">{comp.categoryScores.digitalAge}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 1. Company Fit, Positioning & Funnel */}
        <section
          id="section-websiteInfo"
          className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <Globe className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">1. Company Fit, Positioning &amp; GTM Funnel</h2>
                <p className="text-xs text-slate-500">{scoring.categories.websiteInfo.summary}</p>
              </div>
            </div>
            <span className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.websiteInfo.grade)}`}>
              {scoring.categories.websiteInfo.score}/100 · {scoring.categories.websiteInfo.grade}
            </span>
          </div>

          <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-900">
                5-Second Positioning Diagnosis
              </h3>
              <span className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                Verdict: {scoring.positioningAudit.fiveSecondVerdict}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
              <div>
                <span className="font-semibold text-slate-700">Primary Audience Fit:</span>{" "}
                <span className="text-slate-600">{scoring.positioningAudit.inferredIcp}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Buzzword Flags:</span>{" "}
                <span className="text-slate-600">
                  {scoring.positioningAudit.jargonFlags.length > 0
                    ? scoring.positioningAudit.jargonFlags.join(", ")
                    : "None detected"}
                </span>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-700">{scoring.positioningAudit.differentiationNote}</p>
            {isAdmin && scoring.adminPlaybook ? (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                    Admin: Suggested Hero Copy Rewrite
                  </span>
                  <CopySnippetButton
                    text={`${scoring.adminPlaybook.suggestedHeadline}\n${scoring.adminPlaybook.suggestedSubheadline}`}
                  />
                </div>
                <div className="mt-1.5 text-sm font-bold text-slate-900">
                  {scoring.adminPlaybook.suggestedHeadline}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {scoring.adminPlaybook.suggestedSubheadline}
                </div>
              </div>
            ) : (
              <a
                href="#meeting-gate"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                <Lock className="h-3.5 w-3.5" />
                Messaging &amp; hero rewrite recommendations locked — book call to unlock
              </a>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Search &amp; Metadata</h3>
              <dl className="mt-2.5 space-y-1.5 text-slate-600">
                <div>
                  <dt className="font-medium text-slate-700">Title</dt>
                  <dd className="line-clamp-2">{info.title || "Missing"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">H1 Count</dt>
                  <dd>{info.h1.length}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Canonical / OG Image</dt>
                  <dd>
                    {info.canonical ? "Yes" : "No"} / {info.ogImage ? "Yes" : "No"}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Conversion Funnel</h3>
              <ul className="mt-2.5 space-y-1.5 text-slate-600">
                <li>Demo / Consultation CTA: {info.funnel.hasDemoCta || info.funnel.hasContactCta ? "✅ Detected" : "⚠️ Missing"}</li>
                <li>Public Pricing: {info.funnel.hasPublicPricing ? "✅ Visible" : "Quote / Gated"}</li>
                <li>Scheduling Tools: {info.funnel.bookingTools.join(", ") || "None detected"}</li>
                <li>Live Chat: {info.funnel.chatTools.join(", ") || "None detected"}</li>
                <li>Forms: {info.funnel.formCount} (max {info.funnel.maxFormFields} fields)</li>
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">B2B Trust &amp; Proof</h3>
              <ul className="mt-2.5 space-y-1.5 text-slate-600">
                <li>Customer Logos: {info.trust.hasCustomerLogos ? "✅ Detected" : "⚠️ Missing"}</li>
                <li>Case Studies: {info.trust.hasCaseStudies ? "✅ Detected" : "⚠️ Missing"}</li>
                <li>Review Badges: {info.trust.reviewBadges.join(", ") || "None"}</li>
                <li>Compliance: {info.trust.complianceMarkers.join(", ") || "None detected"}</li>
                <li>Trust Center: {info.trust.hasTrustCenter ? "✅ Detected" : "—"}</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {info.keyPages.map((p) => (
              <span
                key={p.path}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  p.exists
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                {p.exists ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                {p.path}
              </span>
            ))}
          </div>
        </section>

        {/* 2. Security & Email Deliverability */}
        <section
          id="section-security"
          className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <Shield className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">2. Security Headers, TLS &amp; Email Deliverability</h2>
                <p className="text-xs text-slate-500">{scoring.categories.security.summary}</p>
              </div>
            </div>
            <span className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.security.grade)}`}>
              {scoring.categories.security.score}/100 · {scoring.categories.security.grade}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                HTTP Security Headers &amp; TLS
              </h3>
              <div className="mb-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  HTTPS: <strong>{sec.isHttps ? "Yes" : "No"}</strong>
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  Redirect: <strong>{sec.redirectsToHttps ? "Yes" : "No"}</strong>
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  TLS: <strong>{sec.tls.valid ? `Valid (${sec.tls.daysRemaining ?? "?"}d left)` : "Issue"}</strong>
                </span>
              </div>
              <div className="space-y-2">
                {sec.headers.map((h) => (
                  <div
                    key={h.name}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-800">{h.name}</span>
                    {h.present ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Present
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                        <XCircle className="h-3.5 w-3.5" /> Missing
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                Outbound Email Trust (DNS)
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="font-semibold text-slate-800">MX Provider</div>
                  <div className="mt-0.5 text-slate-600">{sec.emailDeliverability.mxProvider}</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">SPF Record</span>
                    <span className={sec.emailDeliverability.hasSpf ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>
                      {sec.emailDeliverability.hasSpf ? "Active" : "Missing"}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">DMARC Policy</span>
                    <span
                      className={`font-semibold uppercase ${
                        sec.emailDeliverability.dmarcPolicy === "reject" ||
                        sec.emailDeliverability.dmarcPolicy === "quarantine"
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {sec.emailDeliverability.dmarcPolicy}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="font-semibold text-slate-800">DKIM Selectors Detected</div>
                  <div className="mt-0.5 text-slate-600">
                    {sec.emailDeliverability.dkimSelectorsFound.join(", ") || "None of the standard selectors matched"}
                  </div>
                </div>
                {sec.dnsTechStack && sec.dnsTechStack.length > 0 && (
                  <div className="rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3">
                    <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#6E9B87]">
                      Hidden DNS Tech Stack (MX + TXT)
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {sec.dnsTechStack.map((tool) => (
                        <span
                          key={tool}
                          className="rounded-md border border-[#DCD9CF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#181C1B]"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Digital Footprint, MarTech & AI-Search */}
        <section
          id="section-digitalFootprint"
          className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">3. Digital Footprint, MarTech &amp; AI-Search (GEO)</h2>
                <p className="text-xs text-slate-500">{scoring.categories.digitalFootprint.summary}</p>
              </div>
            </div>
            <span className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.digitalFootprint.grade)}`}>
              {scoring.categories.digitalFootprint.score}/100 · {scoring.categories.digitalFootprint.grade}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">AI-Search (GEO / AEO)</h3>
              <ul className="mt-2 space-y-1.5 text-slate-600">
                <li>robots.txt: {fp.hasRobotsTxt ? "✅ Present" : "⚠️ Missing"}</li>
                <li>sitemap.xml: {fp.hasSitemapXml ? "✅ Present" : "⚠️ Missing"}</li>
                <li>/llms.txt: {fp.hasLlmsTxt ? "✅ Present" : "⚠️ Missing"}</li>
                <li>JSON-LD: {fp.jsonLdTypes.join(", ") || "None detected"}</li>
              </ul>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {fp.aiCrawlers.map((c) => (
                  <span
                    key={c.bot}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                      c.allowed
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-red-200 bg-red-50 text-red-700"
                    }`}
                  >
                    {c.bot}: {c.allowed ? "Allow" : "Block"}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">MarTech &amp; Paid GTM Stack</h3>
              <dl className="mt-2 space-y-2 text-slate-600">
                <div>
                  <dt className="font-medium text-slate-700">CRM / Automation</dt>
                  <dd>{fp.martech.crmAndMap.join(", ") || "None detected"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Analytics</dt>
                  <dd>{fp.martech.analytics.join(", ") || "None detected"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Ad Pixels</dt>
                  <dd>{fp.martech.adPixels.join(", ") || "None detected"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Hosting / CMS</dt>
                  <dd>
                    {[...fp.martech.hostingCdn, ...fp.martech.cmsAndFramework].join(", ") || "Not fingerprinted"}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-slate-900">Subdomain Footprint</h3>
              <ul className="mt-2 space-y-1.5 text-slate-600">
                {fp.subdomains.map((s) => (
                  <li key={s.subdomain} className="flex items-center justify-between">
                    <span className="font-mono">{s.subdomain}.{target.rootDomain}</span>
                    <span className={s.resolves ? "font-semibold text-emerald-700" : "text-slate-400"}>
                      {s.resolves ? "Active" : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {(fp.contentVelocity || (fp.ctSubdomains && fp.ctSubdomains.length > 0)) && (
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {fp.contentVelocity && (
                <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#6E9B87]">
                      Content Velocity (Sitemap &amp; RSS)
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        fp.contentVelocity.status === "Active (<30d)"
                          ? "border-[#143D32]/25 bg-[#143D32]/10 text-[#143D32]"
                          : fp.contentVelocity.status === "Moderate (30-90d)"
                            ? "border-[#5E8EB5]/30 bg-[#5E8EB5]/10 text-[#3B6A91]"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      {fp.contentVelocity.status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[#555E5B]">
                    <span>
                      Last updated:{" "}
                      <strong className="text-[#181C1B]">
                        {fp.contentVelocity.latestUpdateDate ?? "Unknown"}
                      </strong>
                    </span>
                    <span>
                      Updates (90d):{" "}
                      <strong className="text-[#181C1B]">{fp.contentVelocity.updatesLast90Days}</strong>
                    </span>
                    <span>
                      RSS Feed:{" "}
                      <strong className="text-[#181C1B]">
                        {fp.contentVelocity.hasRssFeed ? "Detected" : "None"}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {fp.ctSubdomains && fp.ctSubdomains.length > 0 && (
                <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4 text-xs">
                  <div className="mb-2 font-mono text-[10px] font-medium uppercase tracking-wider text-[#6E9B87]">
                    SSL Subdomain Surface (crt.sh · {fp.ctSubdomains.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {fp.ctSubdomains.map((host) => (
                      <span
                        key={host}
                        className="rounded-md border border-[#DCD9CF] bg-white px-2 py-0.5 font-mono text-[10px] text-[#181C1B]"
                      >
                        {host}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Social Footprint & 5. Digital Age */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section
            id="section-socialFootprint"
            className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">4. Social Footprint</h2>
                  <p className="text-xs text-slate-500">Handle consistency: {soc.handleConsistency}</p>
                </div>
              </div>
              <span className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.socialFootprint.grade)}`}>
                {scoring.categories.socialFootprint.score}/100
              </span>
            </div>
            <div className="mt-4 space-y-2">
              {soc.profiles.map((p) => (
                <div
                  key={p.platform}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{p.platform}</div>
                    <div className="text-[11px] text-slate-500">{p.url ? p.url : p.note}</div>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      p.status === "verified"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : p.status === "bot_protected"
                          ? "border-blue-200 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                    }`}
                  >
                    {p.status === "verified"
                      ? "Verified"
                      : p.status === "bot_protected"
                        ? "Linked"
                        : p.status === "unreachable"
                          ? "Error"
                          : "Missing"}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section
            id="section-digitalAge"
            className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-blue-600" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">5. Digital Age &amp; Maturity</h2>
                  <p className="text-xs text-slate-500">{age.maturityTier}</p>
                </div>
              </div>
              <span className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.digitalAge.grade)}`}>
                {scoring.categories.digitalAge.score}/100
              </span>
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <dt className="font-medium text-slate-600">Domain Age (RDAP)</dt>
                <dd className="font-bold text-slate-900">
                  {age.domainAgeYears !== null ? `${age.domainAgeYears} years` : "Unavailable"}
                </dd>
              </div>
              <div className="flex justify-between rounded-lg border border-slate-200 px-3.5 py-2.5">
                <dt className="font-medium text-slate-600">Registered Date</dt>
                <dd className="font-semibold text-slate-800">{age.registeredAt || "—"}</dd>
              </div>
              <div className="flex justify-between rounded-lg border border-slate-200 px-3.5 py-2.5">
                <dt className="font-medium text-slate-600">Expiration Date</dt>
                <dd className="font-semibold text-slate-800">{age.expiresAt || "—"}</dd>
              </div>
              <div className="flex justify-between rounded-lg border border-slate-200 px-3.5 py-2.5">
                <dt className="font-medium text-slate-600">Registrar</dt>
                <dd className="font-semibold text-slate-800">{age.registrar || "—"}</dd>
              </div>
              <div className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <dt className="font-medium text-slate-600">Earliest Wayback Snapshot</dt>
                <dd className="font-bold text-slate-900">
                  {age.earliestArchiveDate
                    ? `${age.earliestArchiveDate} (${age.archiveAgeYears}y)`
                    : "None found"}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Interactive Pipeline Leak Calculator */}
        <PipelineLeakCalculator companyName={target.companyName} model={pipelineLeak} />

        {/* Unredacted Playbook for Admin OR Animated Email-for-Meeting Gate for Clients */}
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
                  Visible only to Admin sessions. Non-admin clients see the animated meeting gate and never receive these fixes.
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
                This report was generated before the Admin Playbook update. Click <strong>Re-Scan</strong> above to populate full unredacted fixes and snippets.
              </div>
            )}
          </section>
        ) : (
          <MeetingGate
            reportId={report.id}
            companyName={target.companyName}
            industry={companyProfile.industry}
            lockedFixCount={lockedFixCount}
            teasers={lockedFixTeasers}
          />
        )}

        <footer className="border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
          <div>{BRAND.REPORT_FOOTER}</div>
          <div className="mt-1">
            {BRAND.COMPANY_NAME} · {BRAND.SUPPORT_EMAIL}
          </div>
        </footer>
      </main>
    </div>
  );
}
