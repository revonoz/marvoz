import { CheckCircle2, Globe, Lock, XCircle } from "lucide-react";
import type { FullReport } from "@/lib/types";
import { getGradeBadgeClass } from "./ScoreRing";
import { CopySnippetButton } from "./ReportControls";

export function WebsiteDetails({
  report,
  isAdmin,
  shared,
}: {
  report: FullReport;
  isAdmin: boolean;
  shared: boolean;
}) {
  const { scoring } = report;
  const info = report.analyzers.websiteInfo;
  return (
    <>
      {" "}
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
              <p className="text-xs text-slate-500">
                {scoring.categories.websiteInfo.summary}
                {info.contentSource === "firecrawl" && " · Homepage extracted by Firecrawl"}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.websiteInfo.grade)}`}
          >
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
              <div className="mt-1 text-xs text-slate-600">{scoring.adminPlaybook.suggestedSubheadline}</div>
            </div>
          ) : shared ? null : (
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
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900">Inbound Conversion &amp; Speed-to-Lead</h3>
              {info.funnel.frictionLevel && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    info.funnel.frictionLevel === "Low"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : info.funnel.frictionLevel === "Moderate"
                        ? "border-amber-200 bg-amber-50 text-amber-700"
                        : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  {info.funnel.frictionLevel} Friction
                </span>
              )}
            </div>
            <ul className="mt-2.5 space-y-1.5 text-slate-600">
              <li>
                CTA Tier:{" "}
                <strong>
                  {info.funnel.ctaIntentTier ||
                    (info.funnel.hasDemoCta || info.funnel.hasTrialCta || info.funnel.hasContactCta
                      ? "Detected"
                      : "Missing")}
                </strong>
              </li>
              <li>Public Pricing: {info.funnel.hasPublicPricing ? "✅ Visible" : "Quote / Gated"}</li>
              <li>
                Instant Routing:{" "}
                {[...info.funnel.bookingTools, ...(info.funnel.interactiveDemoTools || [])].join(", ") ||
                  "None detected"}
              </li>
              <li>Live Chat: {info.funnel.chatTools.join(", ") || "None detected"}</li>
              <li>
                Forms:{" "}
                {info.funnel.embeddedFormTools?.length
                  ? `${info.funnel.embeddedFormTools.join(", ")}${info.funnel.maxFormFields ? ` (${info.funnel.maxFormFields} fields)` : ""}`
                  : `${info.funnel.formCount} (max ${info.funnel.maxFormFields} fields)`}
              </li>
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
    </>
  );
}
