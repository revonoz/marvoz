"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Ban,
  Check,
  Copy,
  Eye,
  Link2,
  MessageSquare,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { ClientMeta } from "@/lib/sales/campaign";
import type { OnboardingLinkSummary } from "@/lib/sales/onboardingStore";

export function OnboardingModule() {
  const { expireSession, basePath } = useAdminSession();
  const [links, setLinks] = useState<OnboardingLinkSummary[]>();
  const [clients, setClients] = useState<ClientMeta[]>([]);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [clientId, setClientId] = useState("");
  const [forceNew, setForceNew] = useState(false);
  const [clientName, setClientName] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [latestLink, setLatestLink] = useState<OnboardingLinkSummary | null>(
    null,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sampleInputs, setSampleInputs] = useState<
    Array<{ company: string; website: string; angle: string }>
  >([]);
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/onboarding");
      const data = (await res.json()) as {
        links?: OnboardingLinkSummary[];
        clients?: ClientMeta[];
        error?: string;
      };
      if (!res.ok)
        throw Error(data.error || "Could not load onboarding links.");
      setLinks(data.links || []);
      const list = data.clients || [];
      setClients(list);
      setClientId((prev) =>
        prev && list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? ""),
      );
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load onboarding links.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  function shareUrl(token: string) {
    if (typeof window === "undefined") return `/onboard/${token}`;
    return `${window.location.origin}/onboard/${token}`;
  }

  async function copyUrl(id: string, token: string) {
    try {
      await navigator.clipboard.writeText(shareUrl(token));
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  async function copyReminder(link: OnboardingLinkSummary) {
    try {
      const msg = link.reminderPreview.replace(
        "[Onboarding Link]",
        shareUrl(link.token),
      );
      await navigator.clipboard.writeText(msg);
      setCopiedId("rem-" + link.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const cleanSamples = sampleInputs
        .map((s) => ({
          company: s.company.trim(),
          website: s.website.trim(),
          angle: s.angle.trim(),
        }))
        .filter((s) => s.company.length > 0);

      const payload =
        mode === "existing"
          ? {
              clientId,
              forceNew,
              ...(cleanSamples.length ? { samples: cleanSamples } : {}),
            }
          : {
              clientName: clientName.trim(),
              website: website.trim(),
              ...(cleanSamples.length ? { samples: cleanSamples } : {}),
            };
      const res = await adminFetch("/api/admin/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        link?: OnboardingLinkSummary;
        error?: string;
      };
      if (!res.ok || !data.link)
        throw Error(data.error || "Could not create onboarding link.");
      setLatestLink(data.link);
      setClientName("");
      setWebsite("");
      setForceNew(false);
      setSampleInputs([]);
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not create onboarding link.",
        );
    } finally {
      setBusy(false);
    }
  }

  async function toggleRevoked(link: OnboardingLinkSummary) {
    setError("");
    try {
      const res = await adminFetch("/api/admin/onboarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: link.id, revoked: !link.revoked }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok)
        throw Error(data.error || "Could not update onboarding link.");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not update onboarding link.",
        );
    }
  }

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Client intake links</div>
          <h2>Client onboarding</h2>
        </div>
        <button type="button" className="gtm-btn" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <section className="sheet space-y-4">
        <div className="row justify-between">
          <div>
            <h3>Create Onboarding Link</h3>
            <p>
              Send a private 8-step GTM &amp; Paid Ads intake link. Submissions
              auto-sync into Client campaigns (or queue for review when a
              campaign already has active fees or approvals).
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className="gtm-btn"
              aria-pressed={mode === "existing"}
              onClick={() => setMode("existing")}
            >
              Existing client
            </button>
            <button
              type="button"
              className="gtm-btn"
              aria-pressed={mode === "new"}
              onClick={() => setMode("new")}
            >
              <Plus className="h-3.5 w-3.5" /> New client
            </button>
          </div>
        </div>

        <form onSubmit={handleCreate} className="fields items-end">
          {mode === "existing" ? (
            <>
              <label>
                Select client campaign
                <select
                  value={clientId}
                  disabled={clients.length === 0}
                  onChange={(e) => setClientId(e.target.value)}
                >
                  {clients.length === 0 ? (
                    <option value="">No assigned clients available</option>
                  ) : (
                    clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.website ? ` (${c.website})` : ""}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="py-2">
                <input
                  type="checkbox"
                  checked={forceNew}
                  onChange={(e) => setForceNew(e.target.checked)}
                />
                Generate a fresh link even if an open draft exists
              </label>
            </>
          ) : (
            <>
              <label>
                New client name *
                <input
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Acme Robotics"
                />
              </label>
              <label>
                Website (HTTPS, optional)
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://acmerobotics.com"
                />
              </label>
            </>
          )}
          <div className="col-span-full space-y-2 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3">
            <div className="row justify-between">
              <div className="text-xs">
                <strong className="text-[#143D32]">
                  Sample Buyer Calibration Accounts ({sampleInputs.length}/5)
                </strong>
                <span className="ml-2 text-[#555E5B]">
                  {mode === "existing"
                    ? "Leave blank to auto-seed up to 3 accounts from Target accounts."
                    : "Optional example buyers for the client to rate in Step 2."}
                </span>
              </div>
              {sampleInputs.length < 5 && (
                <button
                  type="button"
                  className="gtm-btn text-xs"
                  onClick={() =>
                    setSampleInputs((prev) => [
                      ...prev,
                      { company: "", website: "", angle: "" },
                    ])
                  }
                >
                  <Plus className="h-3 w-3" /> Add sample buyer
                </button>
              )}
            </div>
            {sampleInputs.map((row, idx) => (
              <div
                key={idx}
                className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto] items-center"
              >
                <input
                  value={row.company}
                  onChange={(e) =>
                    setSampleInputs((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, company: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="Sample company *"
                />
                <input
                  value={row.website}
                  onChange={(e) =>
                    setSampleInputs((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, website: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="https://example.com"
                />
                <input
                  value={row.angle}
                  onChange={(e) =>
                    setSampleInputs((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, angle: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="Why we picked this sample"
                />
                <button
                  type="button"
                  aria-label="Remove sample buyer"
                  className="gtm-btn text-red-700"
                  onClick={() =>
                    setSampleInputs((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={busy || (mode === "existing" && !clientId)}
            className="gtm-btn primary"
          >
            <Link2 className="h-3.5 w-3.5" />
            {busy
              ? "Creating…"
              : mode === "new"
                ? "Create client & link"
                : "Generate onboarding link"}
          </button>
        </form>

        {latestLink && (
          <div className="row justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
            <div className="min-w-0">
              <strong>{latestLink.clientName}</strong> link ready:{" "}
              <code className="break-all rounded bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-emerald-200">
                {shareUrl(latestLink.token)}
              </code>
            </div>
            <div className="row">
              <button
                type="button"
                className="gtm-btn primary"
                onClick={() =>
                  void copyUrl("latest-" + latestLink.id, latestLink.token)
                }
              >
                {copiedId === "latest-" + latestLink.id ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === "latest-" + latestLink.id
                  ? "Copied"
                  : "Copy link"}
              </button>
              <a
                href={`/onboard/${latestLink.token}`}
                target="_blank"
                rel="noopener noreferrer"
                className="gtm-btn"
              >
                Preview page <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        )}
      </section>

      <section className="sheet space-y-4">
        <div className="row justify-between">
          <h3>Active &amp; Submitted Onboarding Links</h3>
          <small>{(links || []).length} total</small>
        </div>

        {!links ? (
          <p>Loading onboarding links…</p>
        ) : links.length === 0 ? (
          <p>
            No onboarding links generated yet. Create one above to invite a
            client.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Status &amp; Funnel</th>
                  <th>Sync</th>
                  <th>Updated</th>
                  <th>Submitted</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {links.map((l) => {
                  const statusLabel = l.revoked
                    ? "Revoked"
                    : l.status === "submitted"
                      ? "Submitted"
                      : l.status === "in_progress"
                        ? `In progress (Step ${l.currentStep + 1}/8)`
                        : "Draft";
                  const badgeCls = l.revoked
                    ? "border-red-200 bg-red-50 text-red-700"
                    : l.status === "submitted"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : l.status === "in_progress"
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-slate-200 bg-slate-100 text-slate-600";
                  const isExpanded = expandedActivityId === l.id;
                  return (
                    <Fragment key={l.id}>
                      <tr>
                        <td>
                          <span className="font-semibold">{l.clientName}</span>
                          <small className="font-mono">{l.clientId}</small>
                        </td>
                        <td>
                          <div className="space-y-1">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}
                            >
                              {statusLabel}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#555E5B]">
                              <span
                                className="inline-flex items-center gap-1 font-mono"
                                title={
                                  l.openedAt
                                    ? `First opened ${new Date(l.openedAt).toLocaleString()}`
                                    : "Client has not opened this link yet"
                                }
                              >
                                <Eye className="h-3 w-3" />
                                {l.openCount > 0
                                  ? `Opened ${l.openCount}×`
                                  : "Unopened"}
                              </span>
                              <span>·</span>
                              <span className="font-mono">
                                {l.completedStepsCount}/8 done
                              </span>
                              {l.totalSamples > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono">
                                    {l.calibratedCount}/{l.totalSamples} rated
                                  </span>
                                </>
                              )}
                              {l.dormantLeadsCount > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono">
                                    {l.dormantLeadsCount} dormant
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          {l.syncMode === "pending_review"
                            ? "Pending review"
                            : l.syncMode === "auto_applied"
                              ? "Auto-applied"
                              : "—"}
                        </td>
                        <td>{new Date(l.updatedAt).toLocaleString()}</td>
                        <td>
                          {l.submittedAt
                            ? new Date(l.submittedAt).toLocaleString()
                            : "—"}
                        </td>
                        <td className="text-right">
                          <div className="row justify-end">
                            {!l.revoked && (
                              <>
                                <button
                                  type="button"
                                  className="gtm-btn"
                                  onClick={() => void copyUrl(l.id, l.token)}
                                >
                                  {copiedId === l.id ? (
                                    <Check className="h-3 w-3 text-emerald-700" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  {copiedId === l.id ? "Copied" : "Copy link"}
                                </button>
                                {l.status !== "submitted" && (
                                  <button
                                    type="button"
                                    className="gtm-btn"
                                    onClick={() => void copyReminder(l)}
                                  >
                                    {copiedId === "rem-" + l.id ? (
                                      <Check className="h-3 w-3 text-emerald-700" />
                                    ) : (
                                      <MessageSquare className="h-3 w-3" />
                                    )}
                                    {copiedId === "rem-" + l.id
                                      ? "Copied nudge"
                                      : "Copy reminder"}
                                  </button>
                                )}
                                <a
                                  href={`/onboard/${l.token}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="gtm-btn"
                                >
                                  Open <ArrowUpRight className="h-3 w-3" />
                                </a>
                              </>
                            )}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              className="gtm-btn"
                              onClick={() =>
                                setExpandedActivityId(isExpanded ? null : l.id)
                              }
                            >
                              <Activity className="h-3 w-3" />
                              Activity ({l.events.length})
                            </button>
                            <Link
                              href={`${basePath}/campaigns?client=${encodeURIComponent(l.clientId)}`}
                              className="gtm-btn"
                            >
                              Campaign
                            </Link>
                            <button
                              type="button"
                              onClick={() => void toggleRevoked(l)}
                              className={`gtm-btn ${l.revoked ? "text-emerald-800" : "text-red-700"}`}
                            >
                              {l.revoked ? (
                                <RotateCcw className="h-3 w-3" />
                              ) : (
                                <Ban className="h-3 w-3" />
                              )}
                              {l.revoked ? "Restore" : "Revoke"}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="bg-[#F5F4F0]/60 p-3.5">
                            <div className="space-y-3 text-xs">
                              {l.missingSteps.length > 0 &&
                                l.status !== "submitted" && (
                                  <div className="rounded-lg border border-[#DCD9CF] bg-white p-2.5">
                                    <div className="font-semibold text-[#143D32]">
                                      Remaining sections:{" "}
                                      {l.missingSteps
                                        .map((s) => s.title)
                                        .join(", ")}
                                    </div>
                                    <div className="mt-1 text-[11px] text-[#555E5B]">
                                      Reminder copy:{" "}
                                      {l.reminderPreview.replace(
                                        "[Onboarding Link]",
                                        shareUrl(l.token),
                                      )}
                                    </div>
                                  </div>
                                )}
                              <div>
                                <div className="mb-1.5 font-semibold text-[#181C1B]">
                                  Funnel activity timeline
                                </div>
                                {l.events.length === 0 ? (
                                  <p className="text-[#555E5B]">
                                    No activity events recorded yet.
                                  </p>
                                ) : (
                                  <ul className="space-y-1">
                                    {[...l.events].reverse().map((ev) => (
                                      <li
                                        key={ev.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#DCD9CF]/70 bg-white px-2.5 py-1.5"
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="rounded bg-[#143D32]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#143D32]">
                                            {ev.type}
                                          </span>
                                          <span>{ev.detail}</span>
                                        </div>
                                        <span className="font-mono text-[10px] text-[#555E5B]">
                                          {new Date(ev.at).toLocaleString()}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
