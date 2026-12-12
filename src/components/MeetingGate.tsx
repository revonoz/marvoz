"use client";

import { useState } from "react";
import { ArrowRight, CalendarCheck2, CheckCircle2, Lock, Mail, ShieldCheck, Sparkles, User } from "lucide-react";
import type { LockedFixTeaser } from "@/lib/types";

export function MeetingGate({
  reportId,
  companyName,
  industry,
  lockedFixCount,
  teasers,
}: {
  reportId: string;
  companyName: string;
  industry: string;
  lockedFixCount: number;
  teasers: LockedFixTeaser[];
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, email, name }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Please enter a valid work email address.");
        return;
      }
      setSubmittedEmail(email.trim().toLowerCase());
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="meeting-gate"
      className="print-break-inside-avoid relative overflow-hidden rounded-2xl border border-[#DCD9CF] bg-white p-6 sm:p-8"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#6E9B87]/40 bg-[#6E9B87]/10 px-3 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#143D32]">
            <Lock className="h-3 w-3" />
            {lockedFixCount} Prioritized Fixes Locked
          </div>
          <h2 className="mt-2 text-xl font-bold text-[#181C1B]">
            30 / 60 / 90-Day Remediation Playbook
          </h2>
          <p className="mt-1 text-xs text-[#555E5B]">
            Tailored for {companyName} ({industry}). Exact fixes, scripts, DNS records, and copy recommendations are delivered live on your strategy call.
          </p>
        </div>
      </div>

      {/* Blurred / Redacted Preview Layer */}
      <div className="relative">
        <div
          className="pointer-events-none grid select-none grid-cols-1 gap-3 opacity-70 blur-[4px] sm:grid-cols-2"
          aria-hidden="true"
        >
          {(teasers.length ? teasers.slice(0, 6) : Array.from({ length: 4 })).map((item, i) => {
            const teaser = typeof item === "object" && item !== null ? (item as LockedFixTeaser) : null;
            return (
              <div key={i} className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
                <div className="flex items-center justify-between">
                  <span className="h-4 w-16 rounded animate-gtm-shimmer" />
                  <span className="h-4 w-20 rounded animate-gtm-shimmer" />
                </div>
                <div className="mt-2.5 h-4 w-3/4 rounded bg-[#DCD9CF]" />
                <div className="mt-1.5 text-xs text-[#555E5B]">
                  {teaser ? `${teaser.phase} · ${teaser.category}` : "Prioritized remediation item"}
                </div>
                <div className="mt-3 space-y-1.5">
                  <div className="h-2.5 w-full rounded animate-gtm-shimmer" />
                  <div className="h-2.5 w-5/6 rounded animate-gtm-shimmer" />
                </div>
              </div>
            );
          })}
        </div>

        {/* Animated Lead-Capture Overlay */}
        <div className="relative z-10 -mt-32 flex justify-center sm:-mt-40">
          <div className="animate-gtm-fade-up w-full max-w-lg rounded-2xl border border-[#DCD9CF] bg-white/95 p-6 shadow-lg shadow-[#181C1B]/10 backdrop-blur-md sm:p-7">
            {submittedEmail ? (
              <div className="text-center">
                <div className="animate-gtm-check-pop mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#143D32]/10 text-[#143D32] ring-1 ring-[#6E9B87]/35">
                  <CalendarCheck2 className="h-7 w-7" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-[#181C1B]">Strategy Call Request Received</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#555E5B]">
                  We&apos;ve registered <strong>{submittedEmail}</strong> for {companyName}&apos;s custom{" "}
                  <strong>{lockedFixCount}-point remediation playbook</strong>. Our team will reach out shortly to
                  confirm your meeting time and walk through every fix live.
                </p>
                <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#6E9B87]/35 bg-[#143D32]/5 px-3 py-1 text-xs font-medium text-[#143D32]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Playbook reserved for your review call
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3.5">
                  <div className="animate-gtm-float flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#143D32] text-[#F5F4F0]">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#181C1B]">
                      Unlock All {lockedFixCount} Custom Fixes via Strategy Call
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#555E5B]">
                      Enter your work email to schedule a brief walkthrough. We&apos;ll share the exact roadmap, positioning recommendations, and technical fixes tailored to {companyName}.
                    </p>
                  </div>
                </div>

                {/* High-level teaser pills (phase + impact only — zero fixes revealed) */}
                {teasers.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {teasers.slice(0, 4).map((t, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#181C1B]"
                      >
                        <Sparkles className="h-2.5 w-2.5 text-[#6E9B87]" />
                        {t.phase}: {t.category}
                      </span>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-5 space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E9B87]" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        required
                        className="w-full rounded-xl border border-[#DCD9CF] bg-white py-2.5 pl-9 pr-3 text-xs text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                      />
                    </div>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E9B87]" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="work@company.com"
                        required
                        className="w-full rounded-xl border border-[#DCD9CF] bg-white py-2.5 pl-9 pr-3 text-xs text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="group flex w-full items-center justify-center gap-2 rounded-xl bg-[#143D32] px-4 py-3 text-sm font-semibold text-[#F5F4F0] transition hover:bg-[#0F2E26] disabled:opacity-60"
                  >
                    {submitting ? "Reserving Your Walkthrough..." : "Book Strategy Call to Unlock Fixes"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </button>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#555E5B]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#6E9B87]" />
                    No spam. Strictly for delivering your {companyName} remediation session.
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
