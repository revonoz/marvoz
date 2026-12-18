"use client";

import { runScan, loadJob } from "@/lib/scanClient";
import { useEffect, useState, useRef } from "react";
import Image from "next/image";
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

const STEP_LABELS: Record<
  Exclude<ProgressStepId, "complete" | "error">,
  string
> = {
  resolving: "Resolve Company / Domain",
  b2b_check: "Public Website Check",
  analyzing_info: "Website Info, Positioning & Funnel",
  analyzing_security: "Security Headers, TLS & Email Trust",
  analyzing_footprint: "Digital Footprint & MarTech",
  analyzing_social: "Official Social Footprint",
  analyzing_age: "Digital Age (RDAP + Wayback)",
  analyzing_web_research: "AI Web Search (News, LinkedIn & Mentions)",
  analyzing_competitors: "Head-to-Head Competitor Benchmark",
  visual: "Desktop conversion audit",
  ai_scoring: "Industry Classification, ICP & Diagnostic Score",
};

function formatAccessCodeInput(value: string) {
  const trimmedStart = value.replace(/^\s+/, "");
  if (/^inv-/i.test(trimmedStart)) {
    return "INV-" + trimmedStart.replace(/^(?:inv-\s*)+/i, "").toUpperCase();
  }
  return trimmedStart;
}

export default function HomePage() {
  const router = useRouter();
  const scanController = useRef<AbortController | null>(null);
  useEffect(() => () => scanController.current?.abort(), []);
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [aiMode, setAiMode] = useState<"gemini" | "deterministic">(
    "deterministic",
  );
  const [accessCode, setAccessCode] = useState("INV-");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [query, setQuery] = useState("");
  const [showCompetitors, setShowCompetitors] = useState(false);
  const [competitor1, setCompetitor1] = useState("");
  const [competitor2, setCompetitor2] = useState("");

  const [vision, setVision] = useState(false);
  const [visual, setVisual] = useState(true);
  const [discover, setDiscover] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [progress, setProgress] = useState<
    Partial<Record<ProgressStepId, ProgressEvent>>
  >({});
  const [recentReports, setRecentReports] = useState<ReportSummary[]>([]);

  const [hasMore, setHasMore] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  async function loadReports(offset = 0) {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/reports?offset=" + offset);
      if (res.ok) {
        const data = (await res.json()) as {
          reports: ReportSummary[];
          hasMore: boolean;
        };
        setRecentReports((old) =>
          offset ? [...old, ...data.reports] : data.reports,
        );
        setHasMore(data.hasMore);
      }
    } catch {
      setScanError("Unable to load audit history.");
    } finally {
      setLoadingHistory(false);
    }
  }

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then(
        (d: { authenticated: boolean; aiMode: "gemini" | "deterministic" }) => {
          setAuthenticated(d.authenticated);

          setAiMode(d.aiMode);
          if (d.authenticated) loadReports();
        },
      )
      .catch(() => setAuthError("Unable to check session. Retry signing in."))
      .finally(() => setAuthChecked(true));
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    const trimmedCode = accessCode.trim();
    if (!trimmedCode || trimmedCode.toUpperCase() === "INV-") {
      setAuthError("Please enter your invite code.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmedCode }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid access code.");
        return;
      }
      setAuthenticated(true);
      setAccessCode("INV-");
      await loadReports();
    } catch {
      setAuthError("Could not reach authentication endpoint.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLock() {
    scanController.current?.abort();
    await Promise.all(
      ["/api/auth", "/api/admin/auth"].map((url) =>
        fetch(url, { method: "DELETE" }),
      ),
    );
    setQuery("");
    setCompetitor1("");
    setCompetitor2("");
    setProgress({});
    setScanError("");
    setScanning(false);
    setAuthenticated(false);
    setAccessCode("INV-");
    setRecentReports([]);
  }

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || scanning) return;

    scanController.current = new AbortController();
    setScanError("");
    setProgress({});
    setScanning(true);

    try {
      const id = await runScan(
        {
          query: trimmed,
          competitors: showCompetitors
            ? [competitor1, competitor2].map((t) => t.trim()).filter(Boolean)
            : [],
          visual,
          vision: visual && vision,
          discover,
        },
        setProgress,
        scanController.current.signal,
      );
      router.push("/report/" + id);
    } catch (e) {
      if (!scanController.current?.signal.aborted)
        setScanError(
          e instanceof Error ? e.message : "Unable to scan. Please retry.",
        );
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    const signal = controller.signal;
    loadJob(undefined, signal)
      .then(async (job) => {
        if (
          !job ||
          !["queued", "running"].includes(job.state) ||
          signal.aborted
        )
          return;
        setScanning(true);
        try {
          const id = await runScan(job.id, setProgress, signal);
          if (!signal.aborted) router.push("/report/" + id);
        } finally {
          if (!signal.aborted) setScanning(false);
        }
      })
      .catch((e) => {
        if (!signal.aborted) setScanError(e.message);
      });
    return () => controller.abort();
  }, [authenticated, router]);

  const orderedSteps = Object.keys(STEP_LABELS).filter((step) => {
    if (step === "visual") return visual || !!progress.visual;
    if (step === "analyzing_competitors") {
      return Boolean(
        progress.analyzing_competitors ||
        discover ||
        (showCompetitors && (competitor1.trim() || competitor2.trim())),
      );
    }
    return true;
  }) as Array<Exclude<ProgressStepId, "complete" | "error">>;

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
      {/* Header */}
      <header className="apple-chrome sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
              <MarvozMark className="h-7 w-7" />
            </div>
            <span className="font-bold tracking-tight text-[#143D32]">
              Marvoz.ai
            </span>
            <div className="h-5 w-px bg-[#DCD9CF]" aria-hidden="true" />
            <div className="hidden sm:block font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-[#6E9B87]">
              {BRAND.TAGLINE}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#6E9B87]/35 bg-[#6E9B87]/10 px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[#143D32] sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5 text-[#143D32]" />
              Strictly B2B
            </span>
            {aiMode === "gemini" ? (
              <span className="gemini-badge hidden shrink-0 items-center gap-1.5 rounded-full py-[5px] pr-3 pl-2.5 text-[13px] leading-[18px] font-semibold tracking-tight text-[#263449] md:inline-flex">
                <Image
                  src="/gemini.svg"
                  width={18}
                  height={18}
                  alt=""
                  unoptimized
                />
                Gemini AI
              </span>
            ) : (
              <span className="hidden items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-white/80 px-3 py-1 font-mono text-[11px] font-medium text-[#555E5B] md:inline-flex">
                <Sparkles className="h-3.5 w-3.5 text-[#6E9B87]" />
                Evidence Engine
              </span>
            )}
            <Link
              href="/portal"
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-3.5 py-1.5 text-xs font-semibold text-[#143D32] hover:border-[#143D32]/45 hover:bg-[#143D32]/10"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#143D32]" />
              Client Portal
            </Link>
            <Link
              href="/manager"
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-white"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#555E5B]" />
              Manager
            </Link>
            <Link
              href="/admin"
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-white"
            >
              <Lock className="h-3.5 w-3.5 text-[#555E5B]" />
              Admin
            </Link>
            {authenticated && (
              <button
                type="button"
                onClick={handleLock}
                className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] hover:bg-white"
              >
                <LogOut className="h-3.5 w-3.5 text-[#555E5B]" />
                Lock
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16 sm:py-20">
        {/* Hero Headline */}
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#181C1B]/10 bg-white/80 px-3.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#555E5B] shadow-xs">
            <Lock className="h-3 w-3 text-[#143D32]" />
            Private B2B Audit Tool
          </div>
          <h1 className="text-[clamp(2.25rem,4.5vw,3.35rem)] font-bold tracking-[-0.028em] leading-[1.08] text-[#181C1B]">
            Evidence-backed B2B GTM intelligence on any company
          </h1>
          <MarvozDivider className="mx-auto my-5 max-w-[180px]" />
          <p className="mt-2 text-base leading-relaxed text-[#555E5B] sm:text-lg">
            Private diagnostic audit workspace for B2B positioning, ICP fit,
            security, MarTech, social footprint, and digital maturity.
          </p>
          <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#DCD9CF] bg-white/85 px-4 py-2.5 text-xs text-[#555E5B]">
            <span>
              <strong className="text-[#143D32]">
                Managed GTM &amp; Assisted GTM clients:
              </strong>{" "}
              service engagements are invite-only (no self-service). Use your
              staff-issued portal code at
            </span>
            <Link
              href="/portal"
              className="inline-flex items-center gap-1 font-semibold text-[#143D32] underline underline-offset-2 hover:text-[#0F2E26]"
            >
              Client Service Portal
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {/* Auth Gate OR Search Bar */}
        {!authChecked ? (
          <div className="apple-card mx-auto mt-10 max-w-md rounded-[20px] p-8 text-center text-sm text-[#555E5B]">
            Checking client session...
          </div>
        ) : !authenticated ? (
          <div className="apple-card mx-auto mt-10 max-w-md rounded-[22px] p-8">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#6E9B87]/30 bg-[#143D32]/5 text-[#143D32]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#181C1B]">
                  Audit Invite Code Required
                </h2>
                <p className="text-xs text-[#555E5B]">
                  Enter your staff-issued audit invite (e.g. INV-XXXX) to run
                  private B2B diagnostic scans. Service engagement clients use{" "}
                  <Link
                    href="/portal"
                    className="font-semibold text-[#143D32] underline underline-offset-2"
                  >
                    /portal
                  </Link>{" "}
                  with a PRT code.
                </p>
              </div>
            </div>

            <form onSubmit={handleUnlock} className="space-y-4">
              <div>
                <label
                  htmlFor="access-code"
                  className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]"
                >
                  Invite Code
                </label>
                <input
                  id="access-code"
                  type="text"
                  value={accessCode}
                  onChange={(e) =>
                    setAccessCode(formatAccessCodeInput(e.target.value))
                  }
                  onFocus={(e) => {
                    if (e.currentTarget.value === "INV-")
                      e.currentTarget.setSelectionRange(4, 4);
                  }}
                  placeholder="INV-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm tracking-wider text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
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
                className="apple-press flex w-full items-center justify-center gap-2 rounded-full bg-[#143D32] px-4 py-3 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
              >
                {authLoading ? "Verifying..." : "Unlock Private Portal"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        ) : (
          <div className="mx-auto mt-10 max-w-3xl">
            <form
              onSubmit={handleScan}
              className="apple-card rounded-[22px] p-2.5"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6E9B87]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Enter B2B company name or website (e.g. linear.app or Stripe)"
                    disabled={scanning}
                    className="w-full rounded-[16px] border border-transparent bg-[#F5F4F0] py-3.5 pl-12 pr-4 text-sm text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15 disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={scanning || !query.trim()}
                  className="apple-press inline-flex items-center justify-center gap-2 rounded-[16px] bg-[#143D32] px-6 py-3.5 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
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
                  {showCompetitors ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  Compare Competitors (Optional, up to 2)
                </button>
                <span className="text-xs text-[#555E5B]/80">
                  Use official company domains.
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
              <fieldset
                disabled={scanning}
                className="mt-4 grid gap-2 border-t border-[#DCD9CF] px-1 pt-4 text-xs sm:grid-cols-2"
              >
                {[
                  {
                    label: "Desktop audit",
                    text: "First-screen conversion check",
                    value: visual,
                    change: setVisual,
                  },
                  {
                    label: "Find competitors",
                    text: "Fill up to two benchmark slots",
                    value: discover,
                    change: setDiscover,
                  },
                ].map((option, i) => (
                  <label
                    key={option.label}
                    className="flex cursor-pointer items-start gap-2 rounded-xl bg-[#F5F4F0] p-3 has-checked:bg-[#E4EFE8]"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-[#143D32]"
                      checked={option.value}
                      disabled={i > 0 && aiMode !== "gemini"}
                      onChange={(e) => option.change(e.target.checked)}
                    />
                    <span>
                      <strong>{option.label}</strong>
                      <span className="mt-1 block text-[11px] text-[#555E5B]">
                        {i > 0 && aiMode !== "gemini"
                          ? "Requires a Gemini key"
                          : option.text}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {aiMode === "gemini" && visual && (
                <label className="mt-3 flex items-center gap-2 px-1 text-xs">
                  <input
                    className="accent-[#143D32]"
                    disabled={scanning}
                    type="checkbox"
                    checked={vision}
                    onChange={(e) => setVision(e.target.checked)}
                  />{" "}
                  Send the desktop screenshot to Gemini for a brief conversion
                  analysis
                </label>
              )}
              <p className="mt-3 px-2 pb-1 text-[11px] text-[#555E5B]">
                Marvoz uses search, crawling and AI providers to research public
                company information. We retain the report and a private company
                record for sales review until deleted. A scan does not subscribe
                you to outreach. Contact details are optional and used to
                respond to your request.
              </p>
            </form>

            {scanError && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{scanError}</span>
              </div>
            )}

            {/* Live Stepped Progress Console */}
            {(scanning || Object.keys(progress).length > 0) && (
              <div className="apple-card mt-6 rounded-[20px] p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#181C1B]">
                    Live Analysis Pipeline
                  </h2>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#6E9B87]">
                    Runs in the background
                  </span>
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
                          <div className="font-semibold">
                            {STEP_LABELS[stepId]}
                          </div>
                          {ev?.message && (
                            <div className="mt-0.5 truncate opacity-80">
                              {ev.message}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Recent Client Audits */}
            {recentReports.length > 0 && (
              <section className="mt-12">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#181C1B]">
                    Your workspace audits
                  </h2>
                  <span className="font-mono text-xs text-[#6E9B87]">
                    {recentReports.length} shown
                  </span>
                </div>
                <div className="apple-card overflow-hidden rounded-[20px]">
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
                              <div className="font-semibold text-[#181C1B]">
                                {r.companyName}
                              </div>
                              <div className="text-xs text-[#555E5B]">
                                {r.domain}
                                {r.competitorCount > 0
                                  ? ` · +${r.competitorCount} comp`
                                  : ""}
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`tabular-nums inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getGradeBadgeClass(r.grade)}`}
                                >
                                  {r.overallScore}/100 ({r.grade})
                                </span>
                                <DeltaBadge delta={r.scoreDelta} />
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-xs text-[#555E5B]">
                              {r.mode === "gemini"
                                ? "Gemini AI"
                                : "Evidence Engine"}
                            </td>
                            <td className="tabular-nums px-5 py-3.5 font-mono text-xs text-[#555E5B]">
                              {new Date(r.createdAt).toLocaleDateString()}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <Link
                                href={`/report/${r.id}`}
                                className="apple-press inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[#143D32] hover:bg-[#143D32]/5 hover:text-[#0F2E26]"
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
                {hasMore && (
                  <button
                    className="gtm-btn mt-3"
                    disabled={loadingHistory}
                    onClick={() => loadReports(recentReports.length)}
                  >
                    Show older audits
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
