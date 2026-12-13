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
