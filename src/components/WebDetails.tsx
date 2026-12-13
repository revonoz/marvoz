import { ExternalLink, Globe } from "lucide-react";
import type { FullReport } from "@/lib/types";

export function WebDetails({ report }: { report: FullReport }) {
  const { webResearch } = report.analyzers;
  return (
    <>
      {" "}
      {/* Online Web, News & LinkedIn Intelligence (Google Search Grounding) */}
      {webResearch?.available && (
        <section className="apple-card print-break-inside-avoid rounded-[22px] p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD9CF] pb-4">
            <div>
              <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E9B87]">
                {webResearch.searchProvider === "firecrawl"
                  ? "Firecrawl Search"
                  : webResearch.searchProvider === "exa"
                    ? "Exa Search"
                    : "Google Search"}
              </div>
              <h2 className="mt-1 text-lg font-bold text-[#181C1B]">
                Online Web, News &amp; LinkedIn Intelligence
              </h2>
              <p className="mt-0.5 text-xs text-[#555E5B]">
                Review the linked sources for company information and recent coverage.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-3 py-1 font-mono text-[11px] font-semibold text-[#143D32]">
              <Globe className="h-3.5 w-3.5 text-[#6E9B87]" />
              {webResearch.sources.length} research source{webResearch.sources.length === 1 ? "" : "s"}
            </span>
          </div>

          {webResearch.companyOverview && (
            <p className="mt-4 text-sm leading-relaxed text-[#181C1B]">{webResearch.companyOverview}</p>
          )}

          {(webResearch.foundedYear ||
            webResearch.headquarters ||
            webResearch.fundingOrScale ||
            webResearch.leadership?.length) && (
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
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E9B87]">
                    Scale / Funding
                  </div>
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
                <p className="mt-2 text-xs text-[#555E5B]">
                  No recent press or news items found in public search.
                </p>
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
    </>
  );
}
