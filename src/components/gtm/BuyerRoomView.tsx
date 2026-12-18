"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  HelpCircle,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { MarvozDivider, MarvozMark } from "@/components/MarvozLogo";
import type {
  BuyerRoomProjection,
  EngagementEventType,
  EngagementSectionKey,
  RoiCurrency,
} from "@/lib/gtm/rooms";

function formatMoney(amount: number, currency: RoiCurrency | string): string {
  const code = currency === "USD" || currency === "EUR" ? currency : "INR";
  return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(iso: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCodeInput(value: string): string {
  const cleaned = value.trimStart().toUpperCase();
  const alnum = cleaned.replace(/[^A-Z0-9]/g, "");
  if (!alnum) return "";
  if (alnum.startsWith("RM")) {
    const body = alnum.slice(2, 27);
    const groups: string[] = [];
    for (let i = 0; i < body.length; i += 5) {
      groups.push(body.slice(i, i + 5));
    }
    return groups.length > 0 ? `RM-${groups.join("-")}` : "RM-";
  }
  return cleaned.slice(0, 40);
}

export function BuyerRoomView({
  initialRoom,
}: {
  initialRoom: BuyerRoomProjection | null;
}) {
  const [room, setRoom] = useState<BuyerRoomProjection | null>(initialRoom);
  const [code, setCode] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Interactive ROI inputs (initialized from staff config)
  const [avgDealValue, setAvgDealValue] = useState(
    initialRoom?.roi.avgDealValue ?? 500000,
  );
  const [currentLeads, setCurrentLeads] = useState(
    initialRoom?.roi.currentMonthlyQualifiedLeads ?? 2,
  );
  const [projectedLeads, setProjectedLeads] = useState(
    initialRoom?.roi.projectedMonthlyQualifiedLeads ?? 6,
  );
  const [closeRate, setCloseRate] = useState(
    initialRoom?.roi.closeRatePercent ?? 20,
  );
  const [delayMonths, setDelayMonths] = useState(
    initialRoom?.roi.delayMonths ?? 3,
  );
  const [monthlyInvestment, setMonthlyInvestment] = useState(
    initialRoom?.roi.monthlyProgramInvestment ?? 0,
  );

  // Question & checklist note inputs
  const [questionText, setQuestionText] = useState("");
  const [stepNotes, setStepNotes] = useState<Record<string, string>>({});

  const fragmentHandledRef = useRef(false);
  const roiPingedRef = useRef(false);

  // Sync ROI defaults when room changes
  const syncedRoomIdRef = useRef<string | null>(initialRoom?.roomId ?? null);
  useEffect(() => {
    if (!room) return;
    if (syncedRoomIdRef.current !== room.roomId) {
      syncedRoomIdRef.current = room.roomId;
      setAvgDealValue(room.roi.avgDealValue);
      setCurrentLeads(room.roi.currentMonthlyQualifiedLeads);
      setProjectedLeads(room.roi.projectedMonthlyQualifiedLeads);
      setCloseRate(room.roi.closeRatePercent);
      setDelayMonths(room.roi.delayMonths);
      setMonthlyInvestment(room.roi.monthlyProgramInvestment);
    }
  }, [room]);

  // Exchange URL fragment token (#token=...) over POST without ever sending token in query string
  useEffect(() => {
    if (fragmentHandledRef.current) return;
    fragmentHandledRef.current = true;

    const rawHash = window.location.hash;
    if (!rawHash || rawHash.length < 2) return;

    const params = new URLSearchParams(rawHash.slice(1));
    const fragmentToken = (
      params.get("token") ||
      params.get("code") ||
      ""
    ).trim();

    // Immediately scrub secret fragment from address bar / history
    try {
      window.history.replaceState(null, "", window.location.pathname);
    } catch {
      // ignore
    }

    if (!fragmentToken) return;

    let cancelled = false;
    setAuthLoading(true);
    setError(null);
    setNotice(null);

    fetch("/api/room/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: fragmentToken }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data?.authenticated || !data?.room) {
          setRoom(null);
          setError(
            data?.error ||
              "This private room link is invalid, expired, or has been revoked.",
          );
          return;
        }
        setRoom(data.room as BuyerRoomProjection);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Unable to verify room access right now.");
        }
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Only fire measurable engagement when buyer has explicitly opted in
  function trackEngagementIfOptedIn(
    event: EngagementEventType,
    section: EngagementSectionKey,
  ) {
    if (!room?.session.engagementOptIn) return;
    void fetch("/api/room", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "record_engagement", event, section }),
    }).catch(() => {});
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/room/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authenticated || !data?.room) {
        setError(
          data?.error || "Invalid, expired, or revoked room access code.",
        );
        return;
      }
      setRoom(data.room as BuyerRoomProjection);
      setCode("");
    } catch {
      setError("Unable to verify your access code right now.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    setBusyKey("signout");
    try {
      await fetch("/api/room/session", { method: "DELETE" });
    } finally {
      setRoom(null);
      setError(null);
      setNotice(null);
      setBusyKey(null);
    }
  }

  async function refreshRoom() {
    setBusyKey("refresh");
    setError(null);
    try {
      const res = await fetch("/api/room", { cache: "no-store" });
      if (res.status === 401) {
        setRoom(null);
        setError(
          "Your room access has expired or been revoked. Enter an active access code to continue.",
        );
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Unable to refresh room.");
        return;
      }
      setRoom(data as BuyerRoomProjection);
    } catch {
      setError("Network error while refreshing room.");
    } finally {
      setBusyKey(null);
    }
  }

  async function postBuyerAction(
    key: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ): Promise<boolean> {
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setRoom(null);
        setError(
          data?.error ||
            "Your room access has expired or been revoked. Enter an active code to continue.",
        );
        return false;
      }
      if (!res.ok) {
        setError(data?.error || "Unable to complete that update.");
        return false;
      }
      if (data?.room) {
        setRoom(data.room as BuyerRoomProjection);
      }
      setNotice(successMsg);
      return true;
    } catch {
      setError("Network error while saving update.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  const roiCalc = useMemo(() => {
    const deltaLeads = Math.max(0, projectedLeads - currentLeads);
    const rate = Math.min(100, Math.max(0, closeRate)) / 100;
    const incrementalMonthlyDeals = deltaLeads * rate;
    const incrementalMonthlyRevenue = incrementalMonthlyDeals * avgDealValue;
    const incrementalAnnualRevenue = incrementalMonthlyRevenue * 12;
    const costOfInactionSelected = incrementalMonthlyRevenue * delayMonths;
    const costOfInaction1m = incrementalMonthlyRevenue * 1;
    const costOfInaction3m = incrementalMonthlyRevenue * 3;
    const costOfInaction6m = incrementalMonthlyRevenue * 6;
    const annualInvestment = monthlyInvestment * 12;
    const netAnnualEstimate = incrementalAnnualRevenue - annualInvestment;
    const paybackMonths =
      monthlyInvestment > 0 && incrementalMonthlyRevenue > 0
        ? monthlyInvestment / incrementalMonthlyRevenue
        : null;
    return {
      deltaLeads,
      incrementalMonthlyDeals,
      incrementalMonthlyRevenue,
      incrementalAnnualRevenue,
      costOfInactionSelected,
      costOfInaction1m,
      costOfInaction3m,
      costOfInaction6m,
      annualInvestment,
      netAnnualEstimate,
      paybackMonths,
    };
  }, [
    avgDealValue,
    currentLeads,
    projectedLeads,
    closeRate,
    delayMonths,
    monthlyInvestment,
  ]);

  function onRoiInputChange(setter: (v: number) => void, raw: string) {
    const parsed = Number(raw);
    setter(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
    if (!roiPingedRef.current && room?.session.engagementOptIn) {
      roiPingedRef.current = true;
      trackEngagementIfOptedIn("roi_modeled", "roi");
    }
  }

  // Unauthenticated private access gate (zero leakage of client/target data)
  if (!room) {
    return (
      <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
        <header className="sticky top-0 z-30 border-b border-[#DCD9CF] bg-[#F5F4F0] shadow-xs">
          <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              <MarvozMark className="h-8 w-8" />
              <div>
                <div className="text-sm font-semibold tracking-tight text-[#143D32]">
                  Marvoz Private Buyer Room
                </div>
                <div className="text-xs text-[#5A6360]">
                  Private · Expiring · Token-Verified
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-lg px-4 py-12 sm:px-6">
          <div className="rounded-2xl border border-[#DCD9CF] bg-white p-6 shadow-xs sm:p-8">
            <div className="mb-4 flex items-center gap-2 text-[#143D32]">
              <Lock className="h-5 w-5" />
              <h1 className="text-lg font-semibold">
                Enter your private room access code
              </h1>
            </div>
            <p className="mb-5 text-sm leading-relaxed text-[#5A6360]">
              This deal room is private and accessible only with an active,
              time-limited access link or code issued for your team.
            </p>

            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSignIn} className="space-y-4">
              <label className="block text-xs font-semibold text-[#181C1B]">
                Room access code
                <input
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="RM-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                  value={code}
                  onChange={(e) => setCode(formatCodeInput(e.target.value))}
                  disabled={authLoading}
                  className="mt-1.5 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2.5 font-mono text-sm text-[#181C1B] focus:border-[#143D32] focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={authLoading || code.trim().length < 8}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#143D32] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1b4e40] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {authLoading ? "Verifying access…" : "Open Private Room"}
              </button>
            </form>

            <MarvozDivider className="my-6" />

            <p className="text-xs leading-relaxed text-[#5A6360]">
              Access codes expire automatically and can be revoked at any time.
              Reading analytics remain off unless you explicitly opt in inside
              the room.
            </p>
          </div>
        </main>
      </div>
    );
  }

  const completedSteps = room.checklist.steps.filter((s) => s.done).length;
  const totalSteps = room.checklist.steps.length;

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
      <header className="sticky top-0 z-30 border-b border-[#DCD9CF] bg-[#F5F4F0]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <MarvozMark className="h-8 w-8" />
            <div>
              <div className="text-sm font-semibold text-[#143D32]">
                {room.title}
              </div>
              <div className="text-xs text-[#5A6360]">
                Prepared by {room.sellerName} for {room.targetCompany}
                {room.buyerName ? ` · ${room.buyerName}` : ""}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-[#DCD9CF] bg-white px-3 py-1 text-[#5A6360]">
              Guest: {room.session.label} · Expires{" "}
              {formatDate(room.session.expiresAt)}
            </span>
            <button
              type="button"
              onClick={refreshRoom}
              disabled={busyKey !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-white px-3 py-1.5 font-medium text-[#143D32] hover:border-[#6E9B87] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busyKey !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-white px-3 py-1.5 font-medium text-[#181C1B] hover:border-[#6E9B87] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#6E9B87]/50 bg-[#EEF4F1] p-3.5 text-sm text-[#143D32]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Opt-in Engagement Consent Control */}
        <section className="rounded-2xl border border-[#DCD9CF] bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                <ShieldCheck className="h-4 w-4" />
                Privacy &amp; Engagement Preference
              </div>
              <p className="text-xs text-[#5A6360]">
                {room.session.engagementOptIn
                  ? "You opted in to share section reading progress and calculator/CTA interactions with the team. You can turn this off anytime to clear history."
                  : "Engagement tracking is OFF by default. No views or clicks are measured unless you explicitly opt in below."}
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                postBuyerAction(
                  "consent",
                  {
                    action: "set_engagement_consent",
                    optIn: !room.session.engagementOptIn,
                  },
                  !room.session.engagementOptIn
                    ? "Engagement progress sharing enabled."
                    : "Engagement tracking disabled and prior history cleared.",
                )
              }
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                room.session.engagementOptIn
                  ? "border border-[#DCD9CF] bg-[#F5F4F0] text-[#181C1B] hover:border-[#6E9B87]"
                  : "bg-[#143D32] text-white hover:bg-[#1b4e40]"
              }`}
            >
              {room.session.engagementOptIn
                ? "Turn off & clear tracking"
                : "Opt in to share reading progress"}
            </button>
          </div>
        </section>

        {/* Quick Section Jump Navigation */}
        <nav
          aria-label="Room sections"
          className="flex flex-wrap gap-2 text-xs"
        >
          {(
            [
              ["assessment", "Assessment"],
              ["proof", "Proof & Cases"],
              ...(room.roi.enabled ? [["roi", "ROI & Cost of Inaction"]] : []),
              ["pilot", "Pilot Scope"],
              ["commercial", "Proposal & Offer"],
              ["checklist", `Action Plan (${completedSteps}/${totalSteps})`],
              ["faqs", "FAQs"],
              ["questions", `Questions (${room.questions.length})`],
            ] as Array<[EngagementSectionKey, string]>
          ).map(([id, label]) => (
            <a
              key={id}
              href={`#section-${id}`}
              onClick={() => trackEngagementIfOptedIn("section_view", id)}
              className="rounded-full border border-[#DCD9CF] bg-white px-3.5 py-1.5 font-medium text-[#143D32] no-underline hover:border-[#6E9B87]"
            >
              {label}
            </a>
          ))}
        </nav>

        {/* 1. Personalized Assessment + Approved Growth Audit */}
        <section
          id="section-assessment"
          className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-[#143D32]">
              {room.assessment.headline || `Assessment for ${room.targetCompany}`}
            </h2>
            <span className="rounded-full bg-[#EEF4F1] px-3 py-1 text-xs font-medium text-[#143D32]">
              Human-Reviewed Snapshot
            </span>
          </div>

          {room.assessment.summary && (
            <p className="whitespace-pre-line text-sm leading-relaxed text-[#181C1B]">
              {room.assessment.summary}
            </p>
          )}

          {room.assessment.challenges.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5A6360]">
                Key Observations &amp; Priorities
              </h3>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#181C1B]">
                {room.assessment.challenges.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {room.assessment.opportunity && (
            <div className="mt-4 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                Recommended Approach
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-[#181C1B]">
                {room.assessment.opportunity}
              </p>
            </div>
          )}

          {room.assessment.evidence.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#5A6360]">
                Verified Evidence &amp; Sources
              </h3>
              <ul className="space-y-1 text-xs text-[#5A6360]">
                {room.assessment.evidence.map((e, i) => (
                  <li key={i}>• {e}</li>
                ))}
              </ul>
            </div>
          )}

          {room.assessment.growthAudit && (
            <div className="mt-5 rounded-xl border border-[#6E9B87]/40 bg-[#F8FAF9] p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#143D32]">
                  <FileText className="h-4 w-4" />
                  {room.assessment.growthAudit.title}
                </div>
                <span className="text-xs text-[#5A6360]">
                  Approved Growth Audit · Updated{" "}
                  {formatDate(room.assessment.growthAudit.updatedAt)}
                </span>
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-[#181C1B]">
                {room.assessment.growthAudit.text}
              </p>
              {room.assessment.growthAudit.evidence.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-[#DCD9CF] pt-2 text-xs text-[#5A6360]">
                  {room.assessment.growthAudit.evidence.map((ev, i) => (
                    <li key={i}>• {ev}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* 2. Proof, Testimonials & Case Links */}
        {(room.proof.caseStudies.length > 0 ||
          room.proof.testimonials.length > 0 ||
          room.proof.caseLinks.length > 0) && (
          <section
            id="section-proof"
            className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
          >
            <h2 className="mb-4 text-lg font-semibold text-[#143D32]">
              Verified Proof, Testimonials &amp; Case Studies
            </h2>

            {room.proof.caseStudies.length > 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                {room.proof.caseStudies.map((cs) => (
                  <article
                    key={`${cs.sourceClientId}:${cs.id}`}
                    className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4"
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#143D32]">
                        {cs.title}
                      </h3>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#5A6360]">
                        Consented Proof
                      </span>
                    </div>
                    <p className="whitespace-pre-line text-xs leading-relaxed text-[#181C1B]">
                      {cs.text}
                    </p>
                    {cs.quote && (
                      <blockquote className="mt-3 border-l-2 border-[#6E9B87] pl-3 text-xs italic text-[#181C1B]">
                        &ldquo;{cs.quote}&rdquo;
                      </blockquote>
                    )}
                    {cs.metrics.length > 0 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {cs.metrics.map((m, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-[#DCD9CF] bg-white p-2 text-xs"
                          >
                            <div className="font-semibold text-[#143D32]">
                              {m.label}
                            </div>
                            <div className="text-[#181C1B]">
                              {m.actual}
                              {m.delta ? ` (${m.delta})` : ""}
                            </div>
                            {m.source && (
                              <div className="text-[11px] text-[#5A6360]">
                                Source: {m.source}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {cs.url && (
                      <a
                        href={cs.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#143D32] underline"
                      >
                        Read full case reference
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </article>
                ))}
              </div>
            )}

            {room.proof.testimonials.length > 0 && (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {room.proof.testimonials.map((t, i) => (
                  <blockquote
                    key={i}
                    className="rounded-xl border border-[#DCD9CF] bg-[#F8FAF9] p-4"
                  >
                    <p className="text-sm italic leading-relaxed text-[#181C1B]">
                      &ldquo;{t.quote}&rdquo;
                    </p>
                    {(t.author || t.role || t.company) && (
                      <footer className="mt-2 text-xs font-medium text-[#5A6360]">
                        — {[t.author, t.role, t.company].filter(Boolean).join(", ")}
                      </footer>
                    )}
                  </blockquote>
                ))}
              </div>
            )}

            {room.proof.caseLinks.length > 0 && (
              <div className="mt-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5A6360]">
                  Reference Links
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {room.proof.caseLinks.map((link, i) => (
                    <a
                      key={i}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3 text-xs no-underline hover:border-[#6E9B87]"
                    >
                      <div>
                        <div className="font-semibold text-[#143D32]">
                          {link.title}
                        </div>
                        {link.summary && (
                          <p className="mt-0.5 text-[#5A6360]">{link.summary}</p>
                        )}
                      </div>
                      <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#143D32]" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 3. Configurable ROI & Cost-of-Inaction Calculator */}
        {room.roi.enabled && (
          <section
            id="section-roi"
            className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-[#143D32]" />
                <h2 className="text-lg font-semibold text-[#143D32]">
                  Interactive ROI &amp; Cost-of-Inaction Estimator
                </h2>
              </div>
              <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                Illustrative Estimate Only
              </span>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-[#5A6360]">
              {room.roi.estimateDisclaimer} {room.roi.assumptionsNote}
            </p>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block text-xs font-semibold text-[#181C1B]">
                Average deal value ({room.roi.currency})
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={avgDealValue}
                  onChange={(e) =>
                    onRoiInputChange(setAvgDealValue, e.target.value)
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#181C1B]">
                Current qualified opps / month
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={currentLeads}
                  onChange={(e) =>
                    onRoiInputChange(setCurrentLeads, e.target.value)
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#181C1B]">
                Target qualified opps / month
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={projectedLeads}
                  onChange={(e) =>
                    onRoiInputChange(setProjectedLeads, e.target.value)
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#181C1B]">
                Estimated close rate (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={closeRate}
                  onChange={(e) =>
                    onRoiInputChange(setCloseRate, e.target.value)
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#181C1B]">
                Delay window (months)
                <input
                  type="number"
                  min={1}
                  max={24}
                  step={1}
                  value={delayMonths}
                  onChange={(e) =>
                    onRoiInputChange(
                      (v) => setDelayMonths(Math.max(1, Math.min(24, Math.round(v)))),
                      e.target.value,
                    )
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-[#181C1B]">
                Monthly program investment ({room.roi.currency})
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={monthlyInvestment}
                  onChange={(e) =>
                    onRoiInputChange(setMonthlyInvestment, e.target.value)
                  }
                  className="mt-1 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3.5">
                <div className="text-[11px] font-semibold uppercase text-[#5A6360]">
                  Est. Monthly Impact
                </div>
                <div className="mt-1 text-lg font-bold text-[#143D32]">
                  {formatMoney(
                    roiCalc.incrementalMonthlyRevenue,
                    room.roi.currency,
                  )}
                </div>
                <div className="text-[11px] text-[#5A6360]">
                  +{roiCalc.deltaLeads} opps/mo × {closeRate}% close (estimate)
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-amber-900">
                  Est. Cost of {delayMonths}-Mo Delay
                </div>
                <div className="mt-1 text-lg font-bold text-amber-950">
                  {formatMoney(
                    roiCalc.costOfInactionSelected,
                    room.roi.currency,
                  )}
                </div>
                <div className="text-[11px] text-amber-900">
                  1m: {formatMoney(roiCalc.costOfInaction1m, room.roi.currency)} ·
                  3m: {formatMoney(roiCalc.costOfInaction3m, room.roi.currency)} ·
                  6m: {formatMoney(roiCalc.costOfInaction6m, room.roi.currency)}
                </div>
              </div>

              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3.5">
                <div className="text-[11px] font-semibold uppercase text-[#5A6360]">
                  Est. 12-Month Impact
                </div>
                <div className="mt-1 text-lg font-bold text-[#143D32]">
                  {formatMoney(
                    roiCalc.incrementalAnnualRevenue,
                    room.roi.currency,
                  )}
                </div>
                <div className="text-[11px] text-[#5A6360]">
                  Gross illustrative revenue impact
                </div>
              </div>

              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3.5">
                <div className="text-[11px] font-semibold uppercase text-[#5A6360]">
                  Est. Payback / Net
                </div>
                <div className="mt-1 text-lg font-bold text-[#143D32]">
                  {roiCalc.paybackMonths !== null
                    ? `${roiCalc.paybackMonths.toFixed(1)} mo`
                    : "Enter investment"}
                </div>
                <div className="text-[11px] text-[#5A6360]">
                  {monthlyInvestment > 0
                    ? `Net 12m est.: ${formatMoney(roiCalc.netAnnualEstimate, room.roi.currency)}`
                    : "Optional monthly investment"}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. Lower-Risk Pilot Scope */}
        <section
          id="section-pilot"
          className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
        >
          <h2 className="mb-4 text-lg font-semibold text-[#143D32]">
            {room.pilot.title || "Lower-Risk Pilot Scope"}
          </h2>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                Inputs Required
              </h3>
              {room.pilot.inputs.length > 0 ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm">
                  {room.pilot.inputs.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5A6360]">
                  Confirmed during pilot kickoff.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                Deliverables
              </h3>
              {room.pilot.deliverables.length > 0 ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm">
                  {room.pilot.deliverables.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5A6360]">
                  Finalized in the approved scope below.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                Acceptance Criteria
              </h3>
              {room.pilot.acceptanceCriteria.length > 0 ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm">
                  {room.pilot.acceptanceCriteria.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5A6360]">
                  Mutually agreed prior to launch.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4 space-y-3">
              <div>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                  Timeline
                </h3>
                <p className="whitespace-pre-line text-sm">
                  {room.pilot.timeline || "Defined jointly at kickoff."}
                </p>
              </div>
              <div>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#143D32]">
                  Expansion Path
                </h3>
                <p className="whitespace-pre-line text-sm">
                  {room.pilot.expansionPath ||
                    "Scale smoothly into ongoing Managed or Assisted GTM upon meeting acceptance criteria."}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Proposal & Commercial Offer */}
        {(room.commercial.proposalSummary ||
          room.commercial.proposal ||
          room.commercial.pricingOffer) && (
          <section
            id="section-commercial"
            className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-[#143D32]">
              Proposal &amp; Commercial Scope
            </h2>

            {room.commercial.proposalSummary && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-[#181C1B]">
                {room.commercial.proposalSummary}
              </p>
            )}

            {room.commercial.pricingOffer && (
              <div className="rounded-xl border border-[#6E9B87]/40 bg-[#F8FAF9] p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#143D32]">
                      {room.commercial.pricingOffer.title}
                    </h3>
                    <div className="text-xs text-[#5A6360]">
                      {room.commercial.pricingOffer.mode === "assisted"
                        ? "Assisted GTM"
                        : "Managed GTM"}{" "}
                      · Monthly Retainer:{" "}
                      {formatMoney(
                        room.commercial.pricingOffer.monthlyInr,
                        "INR",
                      )}
                    </div>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-[#143D32]">
                    Approved Offer
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-[#181C1B]">
                  {room.commercial.pricingOffer.text}
                </p>
              </div>
            )}

            {room.commercial.proposal && (
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#143D32]">
                      {room.commercial.proposal.title}
                    </h3>
                    <div className="text-xs text-[#5A6360]">
                      {room.commercial.proposal.documentType.toUpperCase()}
                      {room.commercial.proposal.quoteRef
                        ? ` · Ref ${room.commercial.proposal.quoteRef}`
                        : ""}
                      {room.commercial.proposal.totalAmount > 0
                        ? ` · Total ${formatMoney(
                            room.commercial.proposal.totalAmount,
                            room.commercial.proposal.currency,
                          )}`
                        : ""}
                      {room.commercial.proposal.validUntil
                        ? ` · Valid until ${formatDate(room.commercial.proposal.validUntil)}`
                        : ""}
                    </div>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-[#143D32]">
                    Approved
                  </span>
                </div>
                {room.commercial.proposal.markdown && (
                  <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-[#DCD9CF] bg-white p-3 font-sans text-xs leading-relaxed text-[#181C1B]">
                    {room.commercial.proposal.markdown}
                  </pre>
                )}
              </div>
            )}
          </section>
        )}

        {/* 6. Mutual Action Checklist */}
        <section
          id="section-checklist"
          className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[#143D32]" />
              <h2 className="text-lg font-semibold text-[#143D32]">
                Mutual Action Checklist
              </h2>
            </div>
            <span className="rounded-full bg-[#EEF4F1] px-3 py-1 text-xs font-semibold text-[#143D32]">
              {completedSteps} of {totalSteps} completed
            </span>
          </div>

          {room.checklist.summary && (
            <p className="mb-4 text-sm text-[#5A6360]">
              {room.checklist.summary}
            </p>
          )}

          {room.checklist.steps.length === 0 ? (
            <p className="text-sm text-[#5A6360]">
              No shared milestones listed yet. Ask a question below to propose
              next steps.
            </p>
          ) : (
            <div className="space-y-3">
              {room.checklist.steps.map((step) => {
                const canBuyerUpdate =
                  step.owner === "buyer" || step.owner === "joint";
                const draftNote =
                  stepNotes[step.id] !== undefined
                    ? stepNotes[step.id]
                    : step.buyerNote;
                return (
                  <div
                    key={step.id}
                    className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {canBuyerUpdate ? (
                          <input
                            type="checkbox"
                            aria-label={`Mark "${step.title}" completed`}
                            checked={step.done}
                            disabled={busyKey !== null}
                            onChange={(e) =>
                              postBuyerAction(
                                `step:${step.id}`,
                                {
                                  action: "toggle_checklist",
                                  stepId: step.id,
                                  done: e.target.checked,
                                  note: draftNote,
                                },
                                `Updated "${step.title}".`,
                              )
                            }
                            className="mt-1 h-4 w-4 accent-[#143D32]"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`mt-1 inline-block h-3.5 w-3.5 rounded-full border ${
                              step.done
                                ? "border-[#143D32] bg-[#143D32]"
                                : "border-[#6E9B87] bg-white"
                            }`}
                          />
                        )}
                        <div>
                          <div
                            className={`text-sm font-medium ${
                              step.done
                                ? "text-[#5A6360] line-through"
                                : "text-[#181C1B]"
                            }`}
                          >
                            {step.title}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-2 text-xs text-[#5A6360]">
                            <span className="rounded-full bg-white px-2 py-0.5 font-medium text-[#143D32]">
                              Owner: {step.ownerLabel}
                            </span>
                            {step.stage && <span>Stage: {step.stage}</span>}
                            {step.due && <span>Due: {formatDate(step.due)}</span>}
                            {!canBuyerUpdate && <span>(Team-owned)</span>}
                          </div>
                          {step.updatedByBuyerAt && (
                            <div className="mt-1 text-[11px] text-[#5A6360]">
                              Updated {formatDateTime(step.updatedByBuyerAt)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {canBuyerUpdate && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6">
                        <input
                          type="text"
                          aria-label={`Progress note for ${step.title}`}
                          placeholder="Optional progress note for the team…"
                          value={draftNote}
                          onChange={(e) =>
                            setStepNotes((prev) => ({
                              ...prev,
                              [step.id]: e.target.value,
                            }))
                          }
                          className="min-w-[200px] flex-1 rounded-lg border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() =>
                            postBuyerAction(
                              `step-note:${step.id}`,
                              {
                                action: "toggle_checklist",
                                stepId: step.id,
                                done: step.done,
                                note: draftNote,
                              },
                              `Saved note for "${step.title}".`,
                            )
                          }
                          className="rounded-full border border-[#DCD9CF] bg-white px-3 py-1.5 text-xs font-semibold text-[#143D32] hover:border-[#6E9B87] disabled:opacity-50"
                        >
                          Save note
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 7. FAQs */}
        {room.faqs.length > 0 && (
          <section
            id="section-faqs"
            className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
          >
            <div className="mb-3 flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-[#143D32]" />
              <h2 className="text-lg font-semibold text-[#143D32]">
                Frequently Asked Questions
              </h2>
            </div>
            <div className="space-y-2.5">
              {room.faqs.map((faq, idx) => (
                <details
                  key={idx}
                  onToggle={(e) => {
                    if ((e.currentTarget as HTMLDetailsElement).open) {
                      trackEngagementIfOptedIn("faq_opened", "faqs");
                    }
                  }}
                  className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-3.5"
                >
                  <summary className="cursor-pointer text-sm font-semibold text-[#181C1B]">
                    {faq.question}
                  </summary>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#5A6360]">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>
        )}

        {/* 8. Booking CTA */}
        {room.bookingCta.url && (
          <section
            id="section-booking"
            className="rounded-2xl border border-[#143D32]/25 bg-[#143D32] p-5 text-white sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-base font-semibold">
                  <Calendar className="h-5 w-5 text-[#6E9B87]" />
                  Ready to align on next steps?
                </div>
                {room.bookingCta.note && (
                  <p className="text-sm text-white/80">
                    {room.bookingCta.note}
                  </p>
                )}
              </div>
              <a
                href={room.bookingCta.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEngagementIfOptedIn("cta_clicked", "booking")}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#143D32] no-underline hover:bg-[#F5F4F0]"
              >
                {room.bookingCta.label || "Book a working session"}
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </section>
        )}

        {/* 9. Buyer Questions & Team Replies */}
        <section
          id="section-questions"
          className="rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:p-6"
        >
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-[#143D32]" />
            <h2 className="text-lg font-semibold text-[#143D32]">
              Questions &amp; Feedback
            </h2>
          </div>

          {room.questions.length > 0 ? (
            <div className="mb-4 space-y-2.5">
              {room.questions.map((q) => (
                <div
                  key={q.id}
                  className={`rounded-xl border p-3.5 text-sm ${
                    q.role === "staff"
                      ? "border-[#6E9B87]/50 bg-[#EEF4F1]"
                      : "border-[#DCD9CF] bg-[#F5F4F0]"
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6360]">
                    <span className="font-semibold text-[#143D32]">
                      {q.by} ({q.role === "staff" ? "Team reply" : "Buyer"})
                    </span>
                    <span>{formatDateTime(q.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-line text-[#181C1B]">{q.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mb-4 text-sm text-[#5A6360]">
              Have a question about scope, timeline, or deliverables? Post it
              here and our team will respond directly in this room.
            </p>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!questionText.trim()) return;
              const ok = await postBuyerAction(
                "question",
                { action: "ask_question", text: questionText.trim() },
                "Question sent to the team.",
              );
              if (ok) setQuestionText("");
            }}
            className="space-y-3"
          >
            <label className="block text-xs font-semibold text-[#181C1B]">
              Ask a question or share feedback
              <textarea
                rows={3}
                required
                placeholder="Ask about pilot inputs, timeline, stakeholder alignment, or commercial terms…"
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                disabled={busyKey !== null}
                className="mt-1.5 block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] p-3 text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={busyKey !== null || questionText.trim().length < 2}
              className="rounded-full bg-[#143D32] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1b4e40] disabled:opacity-50"
            >
              Send Question
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
