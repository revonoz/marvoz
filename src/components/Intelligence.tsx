import type { FullReport, Confidence } from "@/lib/types";
import { collectEvidence } from "@/lib/evidence";
import { Monitor, Sparkles } from "lucide-react";

const colors: Record<Confidence, string> = {
  Verified: "#14644B",
  Discovered: "#215995",
  Inferred: "#854D0E",
  Unknown: "#555E5B",
};
export function EvidencePanel({ report: r }: { report: FullReport }) {
  const evidence = r.evidence || collectEvidence(r);
  return (
    <section id="evidence" className="audit-panel">
      <h2>Evidence behind the score</h2>
      <p>
        {r.scoring.b2bReason} B2B confidence is a rules-based signal, separate from the audit score. Each category
        is capped at 100 points before weighting.
      </p>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(colors) as Confidence[]).map((status) => (
          <div key={status} className="rounded-xl bg-[#F5F4F0] p-3">
            <strong style={{ color: colors[status] }}>
              {evidence.filter((e) => e.status === status).length} {status}
            </strong>
            <div className="mt-1 text-[11px]">
              {
                {
                  Verified: "Observed directly",
                  Discovered: "Found externally",
                  Inferred: "Interpreted from signals",
                  Unknown: "Evidence unavailable",
                }[status]
              }
            </div>
          </div>
        ))}
      </div>
      {Object.values(r.scoring.categories).map((c) => (
        <details className="border-t border-[#E7E5DE] py-3" key={c.key}>
          <summary className="cursor-pointer font-semibold">
            {c.label} · {c.weight ? c.score + "/100 · " + Number(c.weight.toFixed(1)) + "% weight" : "Excluded"}
          </summary>
          {evidence
            .filter((e) => e.category === c.key)
            .map((e) => (
              <details id={e.id} key={e.id} className="my-2 ml-3 rounded-xl bg-[#F5F4F0] p-3">
                <summary className="cursor-pointer">
                  <strong style={{ color: colors[e.status] }}>
                    {e.id} · {e.status}
                  </strong>{" "}
                  — {e.title}
                </summary>
                <div className="mt-2 break-words">{e.details}</div>
                <div className="mt-2 break-all text-[11px] text-[#555E5B]">
                  {e.observed.slice(0, 10)} · {e.impact} ·{" "}
                  {/^(https?):\/\//i.test(e.source) ? (
                    <a className="underline" href={e.source} target="_blank" rel="noreferrer">
                      {e.source}
                    </a>
                  ) : (
                    e.source
                  )}
                </div>
              </details>
            ))}
        </details>
      ))}
    </section>
  );
}
export function VisualPanel({ report }: { report: FullReport }) {
  const audit = report.visual;
  if (!audit) return null;
  const desktop = audit.views.find((view) => view.device === "desktop");
  const analysis = audit.vision?.filter((item) => item.device === "desktop").slice(0, 3);
  const image = "/api/reports/" + report.id + "/capture?device=desktop";
  return (
    <section className="audit-panel print-break-inside-avoid" id="visual">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>First-screen conversion audit</h2>
        <span className="inline-flex items-center gap-1.5 text-xs text-[#555E5B]">
          <Monitor size={15} aria-hidden /> Desktop{desktop && " · " + desktop.width + " × " + desktop.height}
        </span>
      </div>
      {desktop ? (
        <div className="mt-4 grid items-start gap-4 sm:grid-cols-[minmax(160px,24%)_1fr]">
          <a
            className="block max-w-60 overflow-hidden rounded-lg border border-[#DCD9CF] hover:border-[#6E9B87]"
            href={image}
            target="_blank"
            rel="noreferrer"
            title="Open full desktop screenshot"
          >
            <img
              src={image}
              width={desktop.width}
              height={desktop.height}
              loading="lazy"
              className="block w-full"
              alt={"Open full desktop screenshot of " + report.target.companyName}
            />
          </a>
          <div>
            {analysis?.length ? (
              <>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#143D32]">
                  <Sparkles size={15} aria-hidden /> Gemini analysis
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {analysis.map((item, i) => (
                    <li key={i}>
                      <strong>{item.observation}</strong> <span className="text-[#555E5B]">{item.impact}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <h3 className="text-sm font-semibold">Desktop checks</h3>
                <ul className="mt-1 list-inside list-disc space-y-1">
                  {desktop.findings.slice(0, 3).map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
                {audit.visionNote && <div className="mt-2 text-xs text-[#555E5B]">{audit.visionNote}</div>}
              </>
            )}
            <div className="mt-2 text-[11px] text-[#555E5B]">
              Based on the first desktop screen with site scripts disabled.
            </div>
          </div>
        </div>
      ) : (
        <p>{audit.note || "Desktop capture unavailable. Re-scan to try again."}</p>
      )}
    </section>
  );
}
