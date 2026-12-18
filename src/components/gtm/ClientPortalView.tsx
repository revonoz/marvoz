"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { MarvozDivider, MarvozMark } from "@/components/MarvozLogo";
import type { ClientPortalProjection } from "@/lib/gtm/portal";
import { PortalTip, PortalTipProvider } from "./PortalTip";

function formatInviteInput(value: string): string {
  const cleaned = value.trimStart().toUpperCase();
  const alnum = cleaned.replace(/[^A-Z0-9]/g, "");
  if (!alnum) return "";
  if (alnum.startsWith("PRT")) {
    const rest = alnum.slice(3, 19);
    const chunks = rest.match(/.{1,4}/g) ?? [];
    return chunks.length > 0 ? `PRT-${chunks.join("-")}` : "PRT-";
  }
  return cleaned.slice(0, 32);
}

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function formatDate(iso: string, useLocal: boolean): string {
  if (!iso) return "";
  const trimmed = iso.trim();
  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const monthIndex = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const check = new Date(Date.UTC(year, monthIndex, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === monthIndex &&
      check.getUTCDate() === day
    ) {
      if (!useLocal) {
        return `${MONTHS_SHORT[monthIndex]} ${day}, ${year}`;
      }
      return new Date(year, monthIndex, day).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return iso;
  if (!useLocal) {
    const d = new Date(ms);
    return `${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  }
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(iso: string, useLocal: boolean): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  if (!useLocal) {
    const d = new Date(ms);
    const hours24 = d.getUTCHours();
    const meridiem = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 || 12;
    const hh = String(hours12).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    return `${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} ${meridiem} UTC`;
  }
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ClientPortalView({
  initialPortal,
}: {
  initialPortal: ClientPortalProjection | null;
}) {
  const isHydrated = useIsHydrated();
  const [portal, setPortal] = useState<ClientPortalProjection | null>(
    initialPortal,
  );
  const [code, setCode] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Per-item form buffers
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>(
    {},
  );
  const [approvalComments, setApprovalComments] = useState<
    Record<string, string>
  >({});
  const [reportComments, setReportComments] = useState<Record<string, string>>(
    {},
  );
  const [taskOutcomes, setTaskOutcomes] = useState<Record<string, string>>({});
  const [taskComments, setTaskComments] = useState<Record<string, string>>({});

  // Assisted outcome submission form
  const [outcomeTitle, setOutcomeTitle] = useState("");
  const [outcomeText, setOutcomeText] = useState("");
  const [outcomeReportId, setOutcomeReportId] = useState("");

  async function refreshPortal() {
    setBusyKey("refresh");
    setError(null);
    try {
      const res = await fetch("/api/portal", { cache: "no-store" });
      if (res.status === 401) {
        setPortal(null);
        setError(
          "Your portal session has expired or been revoked. Sign in with an active staff-issued invite code.",
        );
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Unable to refresh portal.");
        return;
      }
      setPortal(data as ClientPortalProjection);
    } catch {
      setError("Network error while refreshing your portal.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/portal/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok || !data?.authenticated || !data?.portal) {
        setError(
          data?.error ||
            "Invalid, expired, revoked, or exhausted portal invite code.",
        );
        return;
      }
      setPortal(data.portal as ClientPortalProjection);
      setCode("");
    } catch {
      setError("Unable to verify your invitation code right now.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    setBusyKey("signout");
    try {
      await fetch("/api/portal/session", { method: "DELETE" });
    } finally {
      setPortal(null);
      setNotice(null);
      setError(null);
      setBusyKey(null);
    }
  }

  async function submitAction(
    key: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ): Promise<boolean> {
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setPortal(null);
        setError(
          data?.error ||
            "Your portal session has expired or been revoked. Please sign in again.",
        );
        return false;
      }
      if (!res.ok) {
        setError(data?.error || "Unable to complete that action.");
        // On 403 (e.g., live downgrade to Managed GTM), refresh projection immediately
        if (res.status === 403) {
          const fresh = await fetch("/api/portal", { cache: "no-store" });
          if (fresh.ok) {
            setPortal((await fresh.json()) as ClientPortalProjection);
          }
        }
        return false;
      }
      if (data?.portal) {
        setPortal(data.portal as ClientPortalProjection);
      }
      setNotice(successMessage);
      return true;
    } catch {
      setError("Network error while sending update.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  if (!portal) {
    return (
      <PortalTipProvider>
        <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
        <header className="sticky top-0 z-30 border-b border-[#DCD9CF] bg-[#F5F4F0] shadow-xs">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
                <MarvozMark className="h-7 w-7" />
              </div>
              <div>
                <span className="font-bold tracking-tight text-[#143D32]">
                  Marvoz Client Portal
                </span>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#6E9B87]">
                  Managed &amp; Assisted GTM
                </div>
              </div>
            </div>
            <Link
              href="/"
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
            >
              Private Audit Tool
            </Link>
          </div>
        </header>

        <main className="mx-auto max-w-xl px-6 py-16">
          <div className="text-center">
            <div className="mb-4 inline-flex items-center gap-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#143D32]/20 bg-white px-3.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#143D32]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Staff-Issued Client Access
              </div>
              <PortalTip
                label="About client portal access"
                text="Sign in with a team-issued code to open a temporary workspace tailored to your Managed or Assisted plan."
              />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-[#181C1B]">
              Client Service Engagement Portal
            </h1>
            <MarvozDivider className="mx-auto my-4 max-w-[160px]" />
            <p className="text-sm text-[#555E5B]">
              Dedicated workspace for active <strong>Managed GTM</strong> and{" "}
              <strong>Assisted GTM</strong> clients. Sign in with the
              invitation code issued by your Marvoz delivery team.
            </p>
          </div>

          <div className="apple-card mt-8 rounded-[22px] p-8">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#6E9B87]/30 bg-[#143D32]/5 text-[#143D32]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#181C1B]">
                  Enter Portal Invitation Code
                </h2>
                <p className="text-xs text-[#555E5B]">
                  No self-signup. Your invitation code exchanges for a secure,
                  time-limited session cookie.
                </p>
              </div>
            </div>

            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center gap-1.5">
                  <label
                    htmlFor="portal-code"
                    className="block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]"
                  >
                    Portal Invite Code
                  </label>
                  <PortalTip
                    label="About portal invite codes"
                    text="Enter the PRT code from your Marvoz team, or ask them for a fresh one if yours expired or was revoked."
                  />
                </div>
                <input
                  id="portal-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(formatInviteInput(e.target.value))}
                  placeholder="PRT-XXXX-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm tracking-wider text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="apple-press flex w-full items-center justify-center gap-2 rounded-full bg-[#143D32] px-4 py-3 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
              >
                {authLoading ? "Verifying Invitation..." : "Open Client Portal"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </main>
      </div>
      </PortalTipProvider>
    );
  }

  const pendingApprovals = portal.approvals.filter(
    (a) => a.status === "pending",
  );
  const decidedApprovals = portal.approvals.filter(
    (a) => a.status !== "pending",
  );

  return (
    <PortalTipProvider>
      <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
      <header className="sticky top-0 z-30 border-b border-[#DCD9CF] bg-[#F5F4F0] shadow-xs">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
              <MarvozMark className="h-7 w-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-[#143D32]">
                  {portal.client.name}
                </span>
                <span className="inline-flex items-center rounded-full border border-[#143D32]/25 bg-[#143D32]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#143D32]">
                  {portal.client.modeLabel}
                </span>
                <PortalTip
                  label={`About ${portal.client.modeLabel}`}
                  text={
                    portal.client.mode === "assisted"
                      ? "Assisted GTM lets you review reports, decide approvals, update assigned tasks, and share outcome updates."
                      : "Managed GTM lets you review published reports, inspect approved work, and decide on approval requests."
                  }
                />
              </div>
              <div className="text-xs text-[#555E5B]">
                Delivery Team: {portal.client.team.join(", ")} · Signed in as{" "}
                {portal.session.label}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void refreshPortal()}
                className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#555E5B]" />
                Refresh
              </button>
              <PortalTip
                label="About refreshing the portal"
                text={
                  portal.capabilities.canWorkTasks
                    ? "Use Refresh to load the latest approvals, reports, and assigned tasks from your Marvoz team."
                    : "Use Refresh to load the latest approvals, reports, and approved work from your Marvoz team."
                }
              />
            </div>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleSignOut()}
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#555E5B]" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {/* Service mode explanation & summary */}
        <section className="apple-card rounded-[20px] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl space-y-1">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6E9B87]">
                {portal.client.modeLabel} Engagement
              </div>
              <p className="text-sm text-[#555E5B]">
                {portal.client.mode === "assisted"
                  ? "Your Marvoz team coordinates execution with your team. Review published reports, approve or request revisions on deliverables, complete assigned tasks, and share outcome updates below."
                  : "Your Marvoz team manages execution end to end. Review published results, inspect approved work, and approve or request revisions on explicit requests below."}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[#555E5B]">
              <span>
                Session valid until{" "}
                {formatDate(portal.session.expiresAt, isHydrated)}
              </span>
              <PortalTip
                label="About your portal session"
                text="Your session stays active until this date, until you click Sign Out, or until your team revokes the invite code."
              />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-3.5">
              <div className="flex items-start justify-between gap-1.5">
                <div className="text-xs text-[#555E5B]">Pending Approvals</div>
                <PortalTip
                  label="About Pending Approvals"
                  text="Drafts and requests waiting for your approval or revision note below."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-[#181C1B]">
                {portal.summary.pendingApprovals}
              </div>
            </div>
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-3.5">
              <div className="flex items-start justify-between gap-1.5">
                <div className="text-xs text-[#555E5B]">Approved Items</div>
                <PortalTip
                  label="About Approved Items"
                  text="Total deliverables and requests you have already approved in this portal."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-[#143D32]">
                {portal.summary.approvedItems}
              </div>
            </div>
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-3.5">
              <div className="flex items-start justify-between gap-1.5">
                <div className="text-xs text-[#555E5B]">Published Reports</div>
                <PortalTip
                  label="About Published Reports count"
                  text="Reports published by your Marvoz team that are available to read and comment on."
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-[#181C1B]">
                {portal.summary.publishedReports}
              </div>
            </div>
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-3.5">
              <div className="flex items-start justify-between gap-1.5">
                <div className="text-xs text-[#555E5B]">
                  {portal.capabilities.canWorkTasks
                    ? "Open Assigned Tasks"
                    : "Approved Targets"}
                </div>
                <PortalTip
                  label={
                    portal.capabilities.canWorkTasks
                      ? "About Open Assigned Tasks"
                      : "About Approved Targets"
                  }
                  text={
                    portal.capabilities.canWorkTasks
                      ? "Tasks assigned to your team that have not been marked complete yet."
                      : "Target accounts approved for outreach or already contacted in your campaign."
                  }
                />
              </div>
              <div className="mt-1 text-2xl font-bold text-[#181C1B]">
                {portal.capabilities.canWorkTasks
                  ? portal.summary.openClientTasks
                  : portal.summary.approvedTargets}
              </div>
            </div>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-[#143D32]/25 bg-[#143D32]/5 px-4 py-3 text-sm text-[#143D32]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Section 1: Explicit Approval Requests */}
        <section className="apple-card space-y-4 rounded-[20px] p-6">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#143D32]" />
            <h2 className="text-lg font-bold text-[#181C1B]">
              Approval Requests
            </h2>
            <PortalTip
              label="About Approval Requests"
              text="Approve signs off with an optional note, while Request Revision requires a note and queues changes for your team."
            />
          </div>

          {pendingApprovals.length === 0 ? (
            <p className="text-sm text-[#555E5B]">
              No pending approval requests right now.
            </p>
          ) : (
            <div className="space-y-4">
              {pendingApprovals.map((app) => (
                <article
                  key={app.id}
                  className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#181C1B]">
                        {app.title}
                      </h3>
                      <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                        Pending Approval
                      </span>
                      {app.stale && (
                        <span className="inline-flex items-center gap-1">
                          <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800">
                            Outdated — Revision Required
                          </span>
                          <PortalTip
                            label="About outdated approval requests"
                            text="This item changed after the request was sent, so approval is locked until your team sends an updated request."
                          />
                        </span>
                      )}
                      <span className="rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2.5 py-0.5 text-xs text-[#555E5B]">
                        {app.category}
                      </span>
                    </div>
                    {app.due && (
                      <span className="font-mono text-xs text-[#555E5B]">
                        Due {formatDate(app.due, isHydrated)}
                      </span>
                    )}
                  </div>

                  {app.targetCompany && (
                    <div className="text-xs font-medium text-[#143D32]">
                      Target Account: {app.targetCompany}
                    </div>
                  )}

                  {app.stale && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        <strong>Content updated since request:</strong>{" "}
                        {app.staleReason} Approval is disabled until your Marvoz
                        team sends an updated request.
                      </span>
                    </div>
                  )}
                  {app.note && (
                    <p className="text-sm text-[#181C1B]">{app.note}</p>
                  )}

                  {app.copy && (
                    <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-4">
                      <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#555E5B]">
                        Draft Copy / Deliverable Preview
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#181C1B]">
                        {app.copy}
                      </pre>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor={`decision-note-${app.id}`}
                      className="mb-1 block text-xs font-medium text-[#555E5B]"
                    >
                      Feedback or Revision Note (required when requesting
                      changes)
                    </label>
                    <textarea
                      id={`decision-note-${app.id}`}
                      rows={2}
                      value={approvalNotes[app.id] ?? ""}
                      onChange={(e) =>
                        setApprovalNotes((prev) => ({
                          ...prev,
                          [app.id]: e.target.value,
                        }))
                      }
                      placeholder="Add optional approval note or explain the revision needed..."
                      className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/40 px-3 py-2 text-sm text-[#181C1B] focus:border-[#143D32] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyKey !== null || app.stale}
                      onClick={async () => {
                        const ok = await submitAction(
                          `approve-${app.id}`,
                          {
                            action: "decide_approval",
                            approvalId: app.id,
                            decision: "approved",
                            reason: (approvalNotes[app.id] ?? "").trim(),
                          },
                          `Approved "${app.title}". Your Marvoz team has been notified.`,
                        );
                        if (ok) {
                          setApprovalNotes((p) => ({ ...p, [app.id]: "" }));
                        }
                      }}
                      className="apple-press inline-flex items-center gap-1.5 rounded-full bg-[#143D32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F2E26] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {app.stale ? "Approval Blocked (Outdated)" : "Approve"}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={async () => {
                        const ok = await submitAction(
                          `reject-${app.id}`,
                          {
                            action: "decide_approval",
                            approvalId: app.id,
                            decision: "rejected",
                            reason: (approvalNotes[app.id] ?? "").trim(),
                          },
                          `Revision requested on "${app.title}". A follow-up task has been queued for your Marvoz team.`,
                        );
                        if (ok) {
                          setApprovalNotes((p) => ({ ...p, [app.id]: "" }));
                        }
                      }}
                      className="apple-press inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Request Revision
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {decidedApprovals.length > 0 && (
            <div className="space-y-3 border-t border-[#DCD9CF] pt-4">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-[#555E5B]">
                  Recent Decisions ({decidedApprovals.length})
                </h3>
                <PortalTip
                  label="About Recent Decisions and feedback"
                  text="Past decisions stay locked here, and any follow-up feedback you send is shared with your Marvoz team."
                />
              </div>
              {decidedApprovals.map((app) => (
                <div
                  key={app.id}
                  className="space-y-2 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#181C1B]">
                        {app.title}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          app.status === "approved"
                            ? "border-[#143D32]/25 bg-[#143D32]/10 text-[#143D32]"
                            : "border-red-200 bg-red-50 text-red-800"
                        }`}
                      >
                        {app.status === "approved"
                          ? "Approved"
                          : "Revision Requested"}
                      </span>
                      {app.targetCompany && (
                        <span className="text-xs text-[#555E5B]">
                          · {app.targetCompany}
                        </span>
                      )}
                    </div>
                    {app.decidedAt && (
                      <span className="font-mono text-xs text-[#555E5B]">
                        {formatDateTime(app.decidedAt, isHydrated)}
                      </span>
                    )}
                  </div>
                  {app.reason && (
                    <p className="text-xs text-[#555E5B]">
                      Decision note: {app.reason}
                    </p>
                  )}
                  {app.feedback.length > 0 && (
                    <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-2">
                      {app.feedback.map((entry, idx) => (
                        <div
                          key={`${entry.at}-${idx}`}
                          className="text-xs text-[#181C1B]"
                        >
                          <span className="font-semibold">
                            {entry.role === "client" ? entry.by : "Marvoz Team"}
                            :
                          </span>{" "}
                          {entry.text}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={approvalComments[app.id] ?? ""}
                      onChange={(e) =>
                        setApprovalComments((p) => ({
                          ...p,
                          [app.id]: e.target.value,
                        }))
                      }
                      placeholder="Add follow-up feedback..."
                      className="w-full min-w-0 flex-1 rounded-lg border border-[#DCD9CF] bg-white px-3 py-2 text-xs text-[#181C1B] focus:border-[#143D32] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={
                        busyKey !== null ||
                        !(approvalComments[app.id] ?? "").trim()
                      }
                      onClick={async () => {
                        const text = (approvalComments[app.id] ?? "").trim();
                        if (!text) return;
                        const ok = await submitAction(
                          `app-fb-${app.id}`,
                          {
                            action: "feedback",
                            itemKind: "approval",
                            itemId: app.id,
                            text,
                          },
                          "Feedback sent to your Marvoz team.",
                        );
                        if (ok) {
                          setApprovalComments((p) => ({ ...p, [app.id]: "" }));
                        }
                      }}
                      className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3.5 py-2 text-xs font-medium text-[#143D32] hover:border-[#6E9B87] disabled:opacity-50 sm:w-auto"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Send Feedback
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 2 (Assisted Mode ONLY): Assigned Client Tasks & Outcome Updates */}
        {portal.capabilities.canWorkTasks && (
          <section className="apple-card space-y-5 rounded-[20px] p-6">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-[#143D32]" />
                <h2 className="text-lg font-bold text-[#181C1B]">
                  Your Assigned Tasks &amp; Outcome Updates
                </h2>
                <PortalTip
                  label="About assigned tasks and outcomes"
                  text="Use Save Outcome to log progress while keeping a task open, Mark Complete when done, or Reopen Task if more work is needed."
                />
              </div>
              <p className="mt-1 text-xs text-[#555E5B]">
                Available in Assisted GTM mode. Work tasks explicitly assigned
                to your team and share outcomes directly into your Marvoz
                delivery workflow.
              </p>
            </div>

            {portal.tasks.length === 0 ? (
              <p className="text-sm text-[#555E5B]">
                No tasks are currently assigned to your team.
              </p>
            ) : (
              <div className="space-y-4">
                {portal.tasks.map((task) => {
                  const outcomeValue =
                    taskOutcomes[task.id] !== undefined
                      ? taskOutcomes[task.id]
                      : task.outcome;
                  return (
                    <article
                      key={task.id}
                      className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-white p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-[#181C1B]">
                            {task.title}
                          </h3>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                              task.status === "done"
                                ? "border-[#143D32]/25 bg-[#143D32]/10 text-[#143D32]"
                                : "border-amber-300 bg-amber-50 text-amber-900"
                            }`}
                          >
                            {task.status === "done" ? "Completed" : "Open"}
                          </span>
                          {task.targetCompany && (
                            <span className="text-xs text-[#143D32]">
                              · {task.targetCompany}
                            </span>
                          )}
                        </div>
                        {task.due && (
                          <span className="font-mono text-xs text-[#555E5B]">
                            Due {formatDate(task.due, isHydrated)}
                          </span>
                        )}
                      </div>

                      {task.note && (
                        <p className="text-sm text-[#555E5B]">{task.note}</p>
                      )}

                      {task.copy && (
                        <pre className="whitespace-pre-wrap rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-3 font-sans text-xs">
                          {task.copy}
                        </pre>
                      )}

                      <div className="space-y-2">
                        <label
                          htmlFor={`task-outcome-${task.id}`}
                          className="block text-xs font-medium text-[#555E5B]"
                        >
                          Outcome Update
                        </label>
                        <textarea
                          id={`task-outcome-${task.id}`}
                          rows={2}
                          value={outcomeValue}
                          onChange={(e) =>
                            setTaskOutcomes((p) => ({
                              ...p,
                              [task.id]: e.target.value,
                            }))
                          }
                          placeholder="Share the outcome, reply, or next step from your action..."
                          className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/40 px-3 py-2 text-sm focus:border-[#143D32] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={taskComments[task.id] ?? ""}
                          onChange={(e) =>
                            setTaskComments((p) => ({
                              ...p,
                              [task.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional question or note for your Marvoz team..."
                          className="w-full rounded-xl border border-[#DCD9CF] bg-white px-3 py-2 text-xs focus:border-[#143D32] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={async () => {
                            const ok = await submitAction(
                              `task-save-${task.id}`,
                              {
                                action: "update_task",
                                taskId: task.id,
                                outcome: outcomeValue,
                                ...((taskComments[task.id] ?? "").trim()
                                  ? {
                                      feedback: (
                                        taskComments[task.id] ?? ""
                                      ).trim(),
                                    }
                                  : {}),
                              },
                              `Saved outcome update for "${task.title}".`,
                            );
                            if (ok) {
                              setTaskComments((p) => ({ ...p, [task.id]: "" }));
                            }
                          }}
                          className="rounded-full border border-[#DCD9CF] bg-white px-4 py-1.5 text-xs font-semibold text-[#181C1B] hover:border-[#6E9B87] disabled:opacity-50"
                        >
                          Save Outcome
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={async () => {
                            const nextStatus =
                              task.status === "done" ? "open" : "done";
                            const ok = await submitAction(
                              `task-toggle-${task.id}`,
                              {
                                action: "update_task",
                                taskId: task.id,
                                status: nextStatus,
                                outcome: outcomeValue,
                                ...((taskComments[task.id] ?? "").trim()
                                  ? {
                                      feedback: (
                                        taskComments[task.id] ?? ""
                                      ).trim(),
                                    }
                                  : {}),
                              },
                              nextStatus === "done"
                                ? `Marked "${task.title}" complete and notified your Marvoz team.`
                                : `Reopened "${task.title}".`,
                            );
                            if (ok) {
                              setTaskComments((p) => ({ ...p, [task.id]: "" }));
                            }
                          }}
                          className="apple-press rounded-full bg-[#143D32] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0F2E26] disabled:opacity-50"
                        >
                          {task.status === "done"
                            ? "Reopen Task"
                            : "Mark Complete"}
                        </button>
                      </div>

                      {task.feedback.length > 0 && (
                        <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-2">
                          {task.feedback.map((entry, idx) => (
                            <div key={`${entry.at}-${idx}`} className="text-xs">
                              <span className="font-semibold">
                                {entry.role === "client"
                                  ? entry.by
                                  : "Marvoz Team"}
                                :
                              </span>{" "}
                              {entry.text}
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Assisted Outcome Update Form */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await submitAction(
                  "share-outcome",
                  {
                    action: "share_outcome",
                    title: outcomeTitle.trim(),
                    outcome: outcomeText.trim(),
                    reportId: outcomeReportId,
                  },
                  "Outcome update shared with your Marvoz delivery team.",
                );
                if (ok) {
                  setOutcomeTitle("");
                  setOutcomeText("");
                  setOutcomeReportId("");
                }
              }}
              className="space-y-3 rounded-2xl border border-[#143D32]/20 bg-[#143D32]/5 p-5"
            >
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-[#143D32]">
                  Share an Outcome Update
                </h3>
                <PortalTip
                  label="About sharing outcome updates"
                  text="Share buyer replies, call results, or progress outside assigned tasks so your Marvoz team can plan next steps."
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={outcomeTitle}
                  onChange={(e) => setOutcomeTitle(e.target.value)}
                  placeholder="Short headline (e.g. Warm intro call completed)"
                  required
                  className="w-full min-w-0 rounded-xl border border-[#DCD9CF] bg-white px-3 py-2 text-sm focus:border-[#143D32] focus:outline-none"
                />
                {portal.reports.length > 0 && (
                  <div className="flex w-full min-w-0 items-center gap-1.5">
                    <select
                      aria-label="Link outcome update to a published report"
                      value={outcomeReportId}
                      onChange={(e) => setOutcomeReportId(e.target.value)}
                      className="w-full min-w-0 flex-1 truncate rounded-xl border border-[#DCD9CF] bg-white px-3 py-2 text-sm focus:border-[#143D32] focus:outline-none"
                    >
                      <option value="">Not tied to a specific report</option>
                      {portal.reports.map((r) => (
                        <option key={r.id} value={r.id}>
                          Report: {r.title}
                        </option>
                      ))}
                    </select>
                    <PortalTip
                      label="About linking a report"
                      text="Select a published report to attach this update to that report's feedback thread for your team."
                    />
                  </div>
                )}
              </div>
              <textarea
                rows={2}
                value={outcomeText}
                onChange={(e) => setOutcomeText(e.target.value)}
                placeholder="Share buyer feedback, call notes, or commercial progress so your team can update next steps..."
                required
                className="w-full rounded-xl border border-[#DCD9CF] bg-white px-3 py-2 text-sm focus:border-[#143D32] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyKey !== null}
                className="apple-press rounded-full bg-[#143D32] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F2E26] disabled:opacity-50"
              >
                Send Outcome Update
              </button>
            </form>
          </section>
        )}

        {/* Section 3: Published Reports */}
        <section className="apple-card space-y-4 rounded-[20px] p-6">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#143D32]" />
            <h2 className="text-lg font-bold text-[#181C1B]">
              Published Reports
            </h2>
            <PortalTip
              label="About Published Reports"
              text="Read reports shared by your Marvoz team and use Send Feedback on any report to add questions or notes."
            />
          </div>

          {portal.reports.length === 0 ? (
            <p className="text-sm text-[#555E5B]">
              No published reports are available yet.
            </p>
          ) : (
            <div className="space-y-4">
              {portal.reports.map((rep) => (
                <article
                  key={rep.id}
                  className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#181C1B]">
                      {rep.title}
                    </h3>
                    <span className="font-mono text-xs text-[#555E5B]">
                      Published {formatDate(rep.publishedAt, isHydrated)}
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#181C1B]">
                    {rep.text}
                  </div>
                  {rep.feedback.length > 0 && (
                    <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-3">
                      <div className="text-xs font-semibold text-[#555E5B]">
                        Feedback &amp; Notes
                      </div>
                      {rep.feedback.map((entry, idx) => (
                        <div key={`${entry.at}-${idx}`} className="text-xs">
                          <span className="font-semibold">
                            {entry.role === "client" ? entry.by : "Marvoz Team"}
                            :
                          </span>{" "}
                          {entry.text}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={reportComments[rep.id] ?? ""}
                      onChange={(e) =>
                        setReportComments((p) => ({
                          ...p,
                          [rep.id]: e.target.value,
                        }))
                      }
                      placeholder="Leave feedback on this report..."
                      className="w-full min-w-0 flex-1 rounded-lg border border-[#DCD9CF] bg-white px-3 py-2 text-xs text-[#181C1B] focus:border-[#143D32] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={
                        busyKey !== null ||
                        !(reportComments[rep.id] ?? "").trim()
                      }
                      onClick={async () => {
                        const text = (reportComments[rep.id] ?? "").trim();
                        if (!text) return;
                        const ok = await submitAction(
                          `rep-fb-${rep.id}`,
                          {
                            action: "feedback",
                            itemKind: "report",
                            itemId: rep.id,
                            text,
                          },
                          "Report feedback sent to your Marvoz team.",
                        );
                        if (ok) {
                          setReportComments((p) => ({ ...p, [rep.id]: "" }));
                        }
                      }}
                      className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#DCD9CF] bg-white px-3.5 py-2 text-xs font-medium text-[#143D32] hover:border-[#6E9B87] disabled:opacity-50 sm:w-auto"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Send Feedback
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Section 4: Approved Work */}
        {portal.approvedWork.length > 0 && (
          <section className="apple-card space-y-3 rounded-[20px] p-6">
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-bold text-[#181C1B]">
                Approved Work Record
              </h2>
              <PortalTip
                label="About Approved Work Record"
                text="A read-only record of deliverables and requests you have approved, along with each approval date."
              />
            </div>
            <div className="divide-y divide-[#DCD9CF]/70">
              {portal.approvedWork.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium text-[#181C1B]">
                      {item.title}
                    </span>
                    {item.targetCompany && (
                      <span className="ml-2 text-xs text-[#555E5B]">
                        ({item.targetCompany})
                      </span>
                    )}
                    {item.summary && (
                      <div className="text-xs text-[#555E5B]">
                        {item.summary}
                      </div>
                    )}
                  </div>
                  <span className="font-mono text-xs text-[#143D32]">
                    Approved {formatDate(item.approvedAt, isHydrated)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      </div>
    </PortalTipProvider>
  );
}
