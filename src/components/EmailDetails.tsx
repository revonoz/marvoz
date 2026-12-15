import { CheckCircle2, Shield, XCircle } from "lucide-react";
import type { FullReport } from "@/lib/types";
import { getGradeBadgeClass } from "./ScoreRing";

export function EmailDetails({ report }: { report: FullReport }) {
  const { scoring } = report;
  const sec = report.analyzers.security;
  const mail = sec.emailDeliverability,
    unknown = (k: string) => mail.dnsUnknown?.includes(k);
  return (
    <>
      {" "}
      {/* 2. Security & Email Deliverability */}
      <section
        id="section-security"
        className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-blue-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                2. Security Headers, TLS &amp; Email Deliverability
              </h2>
              <p className="text-xs text-slate-500">{scoring.categories.security.summary}</p>
            </div>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-sm font-bold ${getGradeBadgeClass(scoring.categories.security.grade)}`}
          >
            {scoring.categories.security.weight
              ? scoring.categories.security.score + "/100 · " + scoring.categories.security.grade
              : "Incomplete checks"}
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
                <div className="mt-0.5 text-slate-600">{unknown("MX") ? "Unknown" : mail.mxProvider}</div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">SPF Record &amp; RFC 7208 Budget</span>
                  <span
                    className={
                      !sec.emailDeliverability.hasSpf || sec.emailDeliverability.spfStrictness === "invalid"
                        ? "font-semibold text-red-600"
                        : sec.emailDeliverability.spfStrictness === "permissive" ||
                            sec.emailDeliverability.spfStrictness === "neutral"
                          ? "font-semibold text-amber-700"
                          : "font-semibold text-emerald-700"
                    }
                  >
                    {unknown("SPF")
                      ? "Unknown"
                      : !mail.hasSpf
                        ? "No record observed"
                        : (mail.spfStrictness === "invalid" ? "Review configuration" : "Record present") +
                          (mail.spfEstimate != null
                            ? " · " +
                              mail.spfEstimate +
                              " estimated lookups" +
                              (mail.spfIncomplete ? " (partial)" : "")
                            : "")}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">DMARC Policy &amp; Reporting</span>
                  <span
                    className={`font-semibold uppercase ${
                      sec.emailDeliverability.dmarcPolicy === "reject" ||
                      sec.emailDeliverability.dmarcPolicy === "quarantine"
                        ? "text-emerald-700"
                        : "text-amber-700"
                    }`}
                  >
                    {unknown("DMARC") ? "Unknown" : mail.dmarcPolicy}
                    {sec.emailDeliverability.dmarcHasReporting ? " · RUA" : ""}
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">DKIM / Advanced Mail Trust</span>
                  <div className="flex gap-1.5 text-[10px] font-semibold">
                    {sec.emailDeliverability.hasMtaSts && (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                        MTA-STS
                      </span>
                    )}
                    {sec.emailDeliverability.hasBimi && (
                      <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-blue-700">
                        BIMI
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-0.5 text-slate-600">
                  {unknown("DKIM")
                    ? "Unknown"
                    : mail.dkimSelectorsFound.join(", ") || "None of the 19 common B2B ESP selectors matched"}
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
    </>
  );
}
