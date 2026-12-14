import { Sparkles } from "lucide-react";
import type { FullReport } from "@/lib/types";
import { getGradeBadgeClass } from "./ScoreRing";

export function FootprintDetails({ report }: { report: FullReport }) {
  const { scoring, target } = report;
  const fp = report.analyzers.digitalFootprint;
  return (
    <>
      {" "}
      {/* 3. Digital Footprint & MarTech */}
      <section
        id="section-digitalFootprint"
        className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[#143D32]" />
            <div>
              <h2 className="text-lg font-bold text-[#181C1B]">3. Digital Footprint &amp; MarTech</h2>
              <p className="text-xs text-slate-500">{scoring.categories.digitalFootprint.summary}</p>
            </div>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.digitalFootprint.grade)}`}
          >
            {scoring.categories.digitalFootprint.score}/100 · {scoring.categories.digitalFootprint.grade}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
          <div className="rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold text-slate-900">Indexing &amp; crawler access</h3>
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
            <h3 className="font-semibold text-slate-900">MarTech, ABM &amp; Paid GTM Stack</h3>
            <dl className="mt-2 space-y-2 text-slate-600">
              <div>
                <dt className="font-medium text-slate-700">CRM / Automation</dt>
                <dd>{fp.martech.crmAndMap.join(", ") || "None detected"}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">ABM &amp; Visitor Deanonymization</dt>
                <dd>{fp.martech.abmAndIntent?.join(", ") || "None detected"}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Ad &amp; Retargeting Pixels</dt>
                <dd>{fp.martech.adPixels.join(", ") || "None detected"}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-700">Analytics &amp; Consent</dt>
                <dd>
                  {[...fp.martech.analytics, ...(fp.martech.consentAndCompliance || [])].join(", ") ||
                    "None detected"}
                </dd>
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
                  <span className="font-mono">
                    {s.subdomain}.{target.rootDomain}
                  </span>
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
                    <strong className="text-[#181C1B]">{fp.contentVelocity.latestUpdateDate ?? "Unknown"}</strong>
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
    </>
  );
}
