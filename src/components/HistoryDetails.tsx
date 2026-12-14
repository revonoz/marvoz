import { Clock, Users } from "lucide-react";
import type { FullReport } from "@/lib/types";
import { getGradeBadgeClass } from "./ScoreRing";

export function HistoryDetails({ report }: { report: FullReport }) {
  const { scoring } = report;
  const { socialFootprint: soc, digitalAge: age } = report.analyzers;
  return (
    <>
      {" "}
      {/* 4. Social Footprint & 5. Digital Age */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section
          id="section-socialFootprint"
          className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-[#143D32]" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">4. Social Footprint</h2>
                <p className="text-xs text-slate-500">Handle consistency: {soc.handleConsistency}</p>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.socialFootprint.grade)}`}
            >
              {scoring.categories.socialFootprint.weight
                ? scoring.categories.socialFootprint.score + "/100"
                : "Unscored"}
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
                  <div className="text-[11px] text-slate-500">
                    {p.url && /^https?:\/\//i.test(p.url) && (
                      <a
                        className="block break-all underline"
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {p.url}
                      </a>
                    )}
                    {p.note}
                  </div>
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
                      : p.status === "discovered"
                        ? "Discovered"
                        : p.status === "unreachable"
                          ? "Error"
                          : p.status === "unknown" || p.platform === "LinkedIn"
                            ? "Unknown"
                            : "Not observed"}
                </span>
              </div>
            ))}
          </div>
          {(soc.linkedInSnippet?.followers ||
            soc.githubOrg ||
            soc.founderLedSignal?.detected ||
            (soc.reviewDirectories && soc.reviewDirectories.length > 0)) && (
            <div className="mt-4 space-y-2.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3.5 text-xs">
              <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#6E9B87]">
                Ecosystem &amp; Dark-Social Authority
              </div>
              <div className="flex flex-wrap gap-2">
                {soc.linkedInSnippet?.followers && (
                  <span className="rounded-md border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#181C1B]">
                    LinkedIn: {soc.linkedInSnippet.followers}
                  </span>
                )}
                {soc.founderLedSignal?.detected && (
                  <span className="rounded-md border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#181C1B]">
                    Leader Voice{soc.founderLedSignal.leaderName ? `: ${soc.founderLedSignal.leaderName}` : ""}
                  </span>
                )}
                {soc.githubOrg && (
                  <span className="rounded-md border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#181C1B]">
                    GitHub Org: {soc.githubOrg.publicRepos} public repos
                    {soc.githubOrg.blogDomainVerified ? " · Domain Verified" : ""}
                  </span>
                )}
              </div>
              {soc.reviewDirectories && soc.reviewDirectories.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {soc.reviewDirectories.map((dir) => (
                    <a
                      key={dir.platform}
                      href={dir.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#143D32]/25 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#143D32] hover:border-[#6E9B87]"
                    >
                      {dir.platform}
                      {dir.ratingOrDetail ? ` · ${dir.ratingOrDetail}` : ""}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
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
            <span
              className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.digitalAge.grade)}`}
            >
              {scoring.categories.digitalAge.weight ? scoring.categories.digitalAge.score + "/100" : "Unscored"}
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
                {age.earliestArchiveDate ? `${age.earliestArchiveDate} (${age.archiveAgeYears}y)` : "None found"}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </>
  );
}
