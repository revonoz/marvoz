"use client";

import { useState } from "react";
import { AlertTriangle, ArrowDown, Calculator, MailWarning, TrendingDown } from "lucide-react";
import type { PipelineLeakModel } from "@/lib/types";

function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function PipelineLeakCalculator({
  companyName,
  model,
  hideCta = false,
}: {
  companyName: string;
  model: PipelineLeakModel;
  hideCta?: boolean;
}) {
  const [dealSize, setDealSize] = useState(model.defaultDealSizeUsd);
  const [monthlyVisitors, setMonthlyVisitors] = useState(model.defaultMonthlyVisitors);

  const [conversion, setConversion] = useState(1.2);
  const [drag, setDrag] = useState(model.estimatedConversionDragPct);
  const monthlyQualifiedOpps = (monthlyVisitors * conversion) / 100;
  const lostOppsPerMonth = monthlyQualifiedOpps * (drag / 100);
  const annualPipelineAtRisk = Math.round(lostOppsPerMonth * 12 * dealSize);
  const monthlyPipelineAtRisk = Math.round(annualPipelineAtRisk / 12);

  const riskBadgeClass =
    model.outboundDeliverabilityRisk === "High"
      ? "border-red-200 bg-red-50 text-red-700"
      : model.outboundDeliverabilityRisk === "Moderate"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-emerald-200 bg-emerald-50 text-emerald-700";

  return (
    <section className="print-break-inside-avoid rounded-[24px] border border-white/10 bg-[#181C1B] p-6 text-[#F5F4F0] shadow-[0_24px_48px_-24px_rgba(24,28,27,0.45)] sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#6E9B87]/35 bg-[#6E9B87]/10 px-3 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#6E9B87]">
            <Calculator className="h-3.5 w-3.5" />
            Interactive Pipeline Leak Model
          </div>
          <h2 className="mt-2.5 text-xl font-bold tracking-tight text-[#F5F4F0]">
            Estimated Cost of Inaction for {companyName}
          </h2>
          <p className="mt-1 text-xs text-[#F5F4F0]/65">
            Adjust your deal size and monthly traffic to model the annual B2B pipeline drag from detected gaps.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeClass}`}
        >
          <MailWarning className="h-3.5 w-3.5" />
          Outbound Deliverability Risk: {model.outboundDeliverabilityRisk}
        </span>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Sliders */}
        <div className="space-y-5 lg:col-span-3">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <label htmlFor="deal-size-slider" className="font-medium text-slate-300">
                Average B2B Deal Size
              </label>
              <span className="tabular-nums rounded-full bg-white/10 px-3 py-0.5 font-mono font-bold text-[#F5F4F0]">
                {formatUsd(dealSize)}
              </span>
            </div>
            <input
              id="deal-size-slider"
              type="range"
              min={2500}
              max={250000}
              step={2500}
              value={dealSize}
              onChange={(e) => setDealSize(Number(e.target.value))}
              className="apple-slider w-full cursor-pointer"
            />
            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
              <span>$2.5k</span>
              <span>$125k</span>
              <span>$250k</span>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <label htmlFor="visitors-slider" className="font-medium text-slate-300">
                Monthly Website Visitors
              </label>
              <span className="tabular-nums rounded-full bg-white/10 px-3 py-0.5 font-mono font-bold text-[#F5F4F0]">
                {monthlyVisitors.toLocaleString()} / mo
              </span>
            </div>
            <input
              id="visitors-slider"
              type="range"
              min={500}
              max={50000}
              step={500}
              value={monthlyVisitors}
              onChange={(e) => setMonthlyVisitors(Number(e.target.value))}
              className="apple-slider w-full cursor-pointer"
            />
            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
              <span>500</span>
              <span>25,000</span>
              <span>50,000</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <label>
              Visitor to opportunity · {conversion}%
              <input
                type="range"
                min="0"
                max="10"
                step="0.1"
                className="apple-slider mt-3 w-full"
                value={conversion}
                onChange={(e) => setConversion(Number(e.target.value))}
              />
            </label>
            <label>
              Assumed drag · {drag}%
              <input
                type="range"
                min="0"
                max="50"
                step="1"
                className="apple-slider mt-3 w-full"
                value={drag}
                onChange={(e) => setDrag(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 text-xs">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" /> Primary Leakage Drivers
            </div>
            <ul className="space-y-1 text-slate-300">
              {model.drivers.map((d, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Output Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-5 text-center backdrop-blur-sm lg:col-span-2">
          <div>
            <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              <TrendingDown className="h-3.5 w-3.5 text-amber-400" />
              Est. Annual Pipeline Left on Table
            </div>
            <div className="mt-2 text-4xl font-extrabold tracking-tight text-amber-300">
              {formatUsd(annualPipelineAtRisk)}
            </div>
            <div className="mt-1 text-xs text-slate-300">
              ~{formatUsd(monthlyPipelineAtRisk)} / month · ~{drag}% assumed drag
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {!hideCta && (
              <a
                href="#meeting-gate"
                className="no-print flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-400"
              >
                Recover This Pipeline — Unlock Fixes
                <ArrowDown className="h-3.5 w-3.5" />
              </a>
            )}
            <p className="text-[10px] leading-relaxed text-slate-400">
              Planning scenario based on your inputs. The initial drag is an assumption derived from the score.
              Actual losses are unknown.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
