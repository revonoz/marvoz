"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  LogOut,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { MarvozDivider, MarvozMark } from "@/components/MarvozLogo";
import { DeltaBadge, getGradeBadgeClass } from "@/components/ScoreRing";
import { BRAND } from "@/lib/brand";
import type { ProgressEvent, ProgressStepId, ReportSummary } from "@/lib/types";

const STEP_LABELS: Record<Exclude<ProgressStepId, "complete" | "error">, string> = {
  resolving: "Resolve Company / Domain",
  b2b_check: "Strict B2B & SSRF Gate",
  analyzing_info: "Website Info, Positioning & Funnel",
  analyzing_security: "Security Headers, TLS & Email Trust",
  analyzing_footprint: "Digital Footprint, MarTech & AI-Search",
  analyzing_social: "Official Social Footprint",
  analyzing_age: "Digital Age (RDAP + Wayback)",
  analyzing_web_research: "AI Web Search (News, LinkedIn & Mentions)",
  analyzing_competitors: "Head-to-Head Competitor Benchmark",
  ai_scoring: "Industry Classification, ICP & Diagnostic Score",
};

export default function HomePage() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [usingDefaultCode, setUsingDefaultCode] = useState(false);
  const [aiMode, setAiMode] = useState<"gemini" | "deterministic">("deterministic");
  const [accessCode, setAccessCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [query, setQuery] = useState("");
  const [showCompetitors, setShowCompetitors] = useState(false);
  const [competitor1, setCompetitor1] = useState("");
  const [competitor2, setCompetitor2] = useState("");

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [progress, setProgress] = useState<Partial<Record<ProgressStepId, ProgressEvent>>>({});
  const [recentReports, setRecentReports] = useState<ReportSummary[]>([]);

  async function loadReports() {
    try {
      const res = await fetch("/api/reports");
      if (res.ok) {
        const data = (await res.json()) as { reports: ReportSummary[] };
        setRecentReports(data.reports || []);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d: { authenticated: boolean; usingDefaultCode: boolean; aiMode: "gemini" | "deterministic" }) => {
        setAuthenticated(d.authenticated);
        setUsingDefaultCode(d.usingDefaultCode);
        setAiMode(d.aiMode);
        if (d.authenticated) loadReports();
      })
      .finally(() => setAuthChecked(true));
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: accessCode }),
      });
      const data = (await res.json()) as { authenticated?: boolean; error?: string };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid access code.");
        return;
      }
      setAuthenticated(true);
      setAccessCode("");
      await loadReports();
    } catch {
      setAuthError("Could not reach authentication endpoint.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLock() {
    await fetch("/api/auth", { method: "DELETE" });
    setAuthenticated(false);
    setRecentReports([]);
  }

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || scanning) return;

    setScanError("");
    setProgress({});
    setScanning(true);

    const competitors = [competitor1, competitor2].map((c) => c.trim()).filter(Boolean);

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed, competitors }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setScanError(errData.error || `Request failed (${res.status})`);
        setScanning(false);
        return;
      }

      if (!res.body) {
        setScanError("Streaming response unavailable.");
        setScanning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const clean = line.trim();
          if (!clean) continue;
          try {
            const ev = JSON.parse(clean) as ProgressEvent;
            setProgress((prev) => ({ ...prev, [ev.step]: ev }));
            if (ev.step === "error") {
              setScanError(ev.error || ev.message);
            }
            if (ev.step === "complete" && ev.reportId) {
              router.push(`/report/${ev.reportId}`);
              return;
            }
          } catch {
            // skip malformed chunk
          }
        }
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Network error during scan.");
    } finally {
      setScanning(false);
    }
  }

  const orderedSteps = Object.keys(STEP_LABELS).filter((step) => {
    if (step === "analyzing_competitors") {
      return Boolean(progress.analyzing_competitors || competitor1.trim() || competitor2.trim());
    }
    return true;
  }) as Array<Exclude<ProgressStepId, "complete" | "error">>;

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
      {/* Header */}
      <header className="border-b border-[#DCD9CF] bg-[#F5F4F0]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCD9CF] bg-white">
              <MarvozMark className="h-7 w-7" />
            </div>
            <div className="h-5 w-px bg-[#DCD9CF]" aria-hidden="true" />
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-[#6E9B87]">
              {BRAND.TAGLINE}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#6E9B87]/40 bg-[#6E9B87]/10 px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[#143D32] sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5 text-[#143D32]" />
              Strictly B2B
            </span>
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium md:inline-flex ${
                aiMode === "gemini"
                  ? "border-[#143D32]/25 bg-[#143D32]/5 text-[#143D32]"
                  : "border-[#DCD9CF] bg-white text-[#555E5B]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#6E9B87]" />
              {aiMode === "gemini" ? "Gemini AI" : "Evidence Engine"}
            </span>
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-[#ECEAE3]/60"
            >
              <Lock className="h-3.5 w-3.5 text-[#555E5B]" />
              Admin
            </Link>
            {authenticated && (
              <button
                type="button"
                onClick={handleLock}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-[#ECEAE3]/60"
              >
                <LogOut className="h-3.5 w-3.5 text-[#555E5B]" />
                Lock
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16">
        {/* Hero Headline */}
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#DCD9CF] bg-white px-3.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#555E5B]">
            <Lock className="h-3 w-3 text-[#143D32]" />
            Private Client GTM Portal
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-[#181C1B] sm:text-5xl">
            Honest B2B Digital Presence &amp; GTM Audit in 30 Seconds
          </h1>
          <MarvozDivider className="mx-auto my-5 max-w-[180px]" />
          <p className="mt-2 text-base leading-relaxed text-[#555E5B] sm:text-lg">
            Enter any B2B company name or website. We identify what they actually sell, map their Ideal Customer
            Profile, and score positioning, security, MarTech, social footprint, and digital maturity.
          </p>
        </div>

        {/* Auth Gate OR Search Bar */}
        {!authChecked ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl border border-[#DCD9CF] bg-white p-8 text-center text-sm text-[#555E5B]">
            Checking client session...
          </div>
        ) : !authenticated ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl border border-[#DCD9CF] bg-white p-8">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#6E9B87]/30 bg-[#143D32]/5 text-[#143D32]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#181C1B]">Invite Code Required</h2>
                <p className="text-xs text-[#555E5B]">Enter your private invite code (e.g. INV-XXXX-XXXX) to launch audits.</p>
              </div>
            </div>

            <form onSubmit={handleUnlock} className="space-y-4">
              <div>
                <label htmlFor="access-code" className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]">
                  Invite Code
                </label>
                <input
                  id="access-code"
                  type="text"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="INV-XXXX-XXXX"
                  autoComplete="off"
                  required
                  className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm uppercase tracking-wider text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                />
              </div>

              {authError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#143D32] px-4 py-2.5 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
              >
                {authLoading ? "Verifying..." : "Unlock Private Portal"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {usingDefaultCode && (
              <p className="mt-4 rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-center text-xs text-[#555E5B]">
                Dev default passcode: <code className="font-semibold text-[#181C1B]">B2B-VIP-2026</code> (override via{" "}
                <code>CLIENT_ACCESS_CODE</code>)
              </p>
            )}
          </div>
        ) : (
          <div className="mx-auto mt-10 max-w-3xl">
            <form
              onSubmit={handleScan}
              className="rounded-2xl border border-[#DCD9CF] bg-white p-3"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6E9B87]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Enter B2B company name or website (e.g. linear.app or Stripe)"
                    disabled={scanning}
                    className="w-full rounded-xl border border-transparent bg-[#F5F4F0] py-3.5 pl-11 pr-4 text-sm text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={scanning || !query.trim()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#143D32] px-6 py-3.5 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
                >
                  <Zap className="h-4 w-4 text-[#6E9B87]" />
                  {scanning ? "Analyzing..." : "Run Full B2B Analysis"}
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
                <button
                  type="button"
                  onClick={() => setShowCompetitors((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#555E5B] hover:text-[#143D32]"
                >
                  {showCompetitors ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  Compare Competitors (Optional, up to 2)
                </button>
                <span className="text-xs text-[#555E5B]/80">
                  Rejects personal webmail, social-only links, and non-B2B portals.
                </span>
              </div>

              {showCompetitors && (
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[#DCD9CF] pt-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={competitor1}
                    onChange={(e) => setCompetitor1(e.target.value)}
                    placeholder="Competitor 1 domain (e.g. jira.com)"
                    disabled={scanning}
                    className="rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-xs text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:bg-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={competitor2}
                    onChange={(e) => setCompetitor2(e.target.value)}
                    placeholder="Competitor 2 domain (e.g. asana.com)"
                    disabled={scanning}
                    className="rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-xs text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:bg-white focus:outline-none"
                  />
                </div>
              )}
            </form>

            {scanError && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{scanError}</span>
              </div>
            )}

            {/* Live Stepped Progress Console */}
            {(scanning || Object.keys(progress).length > 0) && (
              <div className="mt-6 rounded-2xl border border-[#DCD9CF] bg-white p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#181C1B]">Live Analysis Pipeline</h2>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#6E9B87]">Parallel execution</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {orderedSteps.map((stepId) => {
                    const ev = progress[stepId];
                    const status = ev?.status || "pending";
                    return (
                      <div
                        key={stepId}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                          status === "done"
                            ? "border-[#143D32]/25 bg-[#143D32]/5 text-[#143D32]"
                            : status === "warn"
                              ? "border-amber-200 bg-amber-50/60 text-amber-900"
                              : status === "running"
                                ? "border-[#5E8EB5]/40 bg-[#5E8EB5]/10 text-[#181C1B]"
                                : status === "error"
                                  ? "border-red-200 bg-red-50 text-red-900"
                                  : "border-[#DCD9CF]/70 bg-[#F5F4F0]/60 text-[#555E5B]/70"
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {status === "done" ? (
                            <CheckCircle2 className="h-4 w-4 text-[#143D32]" />
                          ) : status === "running" ? (
                            <Clock className="h-4 w-4 animate-spin text-[#5E8EB5]" />
                          ) : status === "warn" || status === "error" ? (
                            <AlertCircle className="h-4 w-4 text-amber-600" />
                          ) : (
                            <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#DCD9CF]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold">{STEP_LABELS[stepId]}</div>
                          {ev?.message && <div className="mt-0.5 truncate opacity-80">{ev.message}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Feature Pillars */}
            <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[
                {
                  eyebrow: "01 · Strategy",
                  title: "Industry & Niche Discovery",
                  desc: "Automatically detects what the company sells, their business model, and adapts scoring for any B2B industry.",
                },
                {
                  eyebrow: "02 · Positioning",
                  title: "Auto-Generated ICP",
                  desc: "Builds target buyer industries, company size, decision makers, buying triggers, and pain points solved.",
                },
                {
                  eyebrow: "03 · Growth",
                  title: "Security, Footprint & Trust",
                  desc: "Diagnostic scoring across TLS/DMARC, MarTech & AI-search (llms.txt), LinkedIn footprint, and domain maturity.",
                },
              ].map((item) => (
                <div key={item.title} className="rounded-xl border border-[#DCD9CF] bg-white p-5">
                  <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#6E9B87]">
                    {item.eyebrow}
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-[#181C1B]">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#555E5B]">{item.desc}</p>
                </div>
              ))}
            </div>

            {/* Recent Client Audits */}
            {recentReports.length > 0 && (
              <section className="mt-12">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#181C1B]">Your Recent Audits (Private to This Session)</h2>
                  <span className="font-mono text-xs text-[#6E9B87]">{recentReports.length} saved</span>
                </div>
                <div className="overflow-hidden rounded-2xl border border-[#DCD9CF] bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#DCD9CF] bg-[#F5F4F0] font-mono text-[11px] font-semibold uppercase tracking-wider text-[#555E5B]">
                        <tr>
                          <th className="px-5 py-3">Company</th>
                          <th className="px-5 py-3">Score</th>
                          <th className="px-5 py-3">Mode</th>
                          <th className="px-5 py-3">Date</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCD9CF]/70">
                        {recentReports.map((r) => (
                          <tr key={r.id} className="hover:bg-[#F5F4F0]/60">
                            <td className="px-5 py-3.5">
                              <div className="font-semibold text-[#181C1B]">{r.companyName}</div>
                              <div className="text-xs text-[#555E5B]">
                                {r.domain}
                                {r.competitorCount > 0 ? ` · +${r.competitorCount} comp` : ""}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getGradeBadgeClass(r.grade)}`}
                                >
                                  {r.overallScore}/100 ({r.grade})
                                </span>
                                <DeltaBadge delta={r.scoreDelta} />
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-xs text-[#555E5B]">
                              {r.mode === "gemini" ? "Gemini AI" : "Evidence Engine"}
                            </td>
                            <td className="px-5 py-3.5 font-mono text-xs text-[#555E5B]">
                              {new Date(r.createdAt).toLocaleDateString()}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <Link
                                href={`/report/${r.id}`}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#143D32] hover:text-[#6E9B87]"
                              >
                                View Report
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
