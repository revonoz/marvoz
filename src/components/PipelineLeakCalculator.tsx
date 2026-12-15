"use client";
import { useState } from "react";
import type { PipelineLeakModel } from "@/lib/types";
import { scenario } from "@/lib/scenario";
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export function PipelineLeakCalculator({
  model,
  companyName,
  hideCta,
}: {
  model: PipelineLeakModel;
  companyName: string;
  hideCta?: boolean;
}) {
  const [inputs, set] = useState(["2000", "40", "10", String(model.defaultDealSizeUsd || 5000), "2", "3"]);
  const [visitors, enquiries, qualified, value, current, target] = inputs.map(Number);
  const result = scenario(visitors, enquiries, qualified, value, current, target);
  function edit(i: number, v: string) {
    const next = [...inputs];
    next[i] = v;
    if (i < 2 && +next[0] > 0) next[4] = String(+((+next[1] / +next[0]) * 100).toFixed(5));
    set(next);
  }
  return (
    <section className="sales rounded-2xl border border-[#DCD9CF] bg-white p-6 sm:p-8">
      <div>
        <div className="kicker">Interactive Pipeline Leak Model</div>
        <h2>What could a better enquiry rate mean for {companyName}?</h2>
        <p>
          Replace the illustrative monthly numbers with your own. Current rate follows visitors and enquiries until
          you override it. Both rates measure visitors who enquire.
        </p>
      </div>
      <div className="fields">
        {[
          "Monthly visitors",
          "Monthly enquiries",
          "Qualified opportunities",
          "Average deal (USD)",
          "Current rate (%)",
          "Target rate (%)",
        ].map((label, i) => (
          <label key={i}>
            {label}
            <input
              type="number"
              min={0}
              step={i < 3 ? 1 : "any"}
              max={i >= 4 ? 100 : 1e10}
              value={inputs[i]}
              onChange={(e) => edit(i, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div aria-live="polite">
        {result && inputs.every(Boolean) ? (
          <div className="rounded-xl bg-[#143D32] p-5 text-white">
            <div className="fields">
              {[
                [
                  "Qualification rate",
                  result.rate.toLocaleString("en-US", { style: "percent", maximumFractionDigits: 1 }),
                ],
                ["Change in opportunities", result.delta.toFixed(1)],
                ["Change in monthly pipeline", usd.format(result.pipeline)],
              ].map(([label, n]) => (
                <div key={label}>
                  <span className="text-xs text-white/80">{label}</span>
                  <div className="text-2xl font-semibold">{n}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p>
            Enter positive visitor and enquiry counts. Enquiries cannot exceed visitors, and qualified
            opportunities cannot exceed enquiries. Use rates from 0 to 100%.
          </p>
        )}
      </div>
      <small>
        Scenario only. Visitors × change in enquiry rate × observed qualification rate × average deal size. This
        assumes a stable qualification rate and estimates potential pipeline, not revenue or lost sales. Inputs
        stay on this page.
      </small>
      {!hideCta && (
        <a className="gtm-btn justify-self-start no-print" href="#meeting-gate">
          Discuss the assumptions
        </a>
      )}
    </section>
  );
}
