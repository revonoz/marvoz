"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { InviteCode, ReportSummary } from "@/lib/types";

function getInviteStatus(inv: InviteCode): {
  label: string;
  className: string;
} {
  if (inv.revoked)
    return {
      label: "Revoked",
      className: "border-red-200 bg-red-50 text-red-700",
    };
  if (inv.expiresAt && new Date(inv.expiresAt).getTime() < Date.now())
    return {
      label: "Expired",
      className: "border-amber-200 bg-amber-50 text-amber-700",
    };
  if (inv.maxUses !== null && inv.usesCount >= inv.maxUses)
    return {
      label: "Exhausted",
      className: "border-slate-200 bg-slate-100 text-slate-600",
    };
  return {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  };
}

export function InvitesModule() {
  const { expireSession, basePath } = useAdminSession();
  const [invites, setInvites] = useState<InviteCode[]>();
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("5");
  const [expiresInDays, setExpiresInDays] = useState("30");
  const [creating, setCreating] = useState(false);
  const [latestCreated, setLatestCreated] = useState<InviteCode | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/invites");
      const data = (await res.json()) as {
        invites?: InviteCode[];
        reports?: ReportSummary[];
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not load invite codes.");
      setInvites(data.invites || []);
      setReports(data.reports || []);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load invite codes.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  const countsByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of reports) {
      const code = (r.inviteCode || "LEGACY_UNKNOWN").toUpperCase();
      map.set(code, (map.get(code) || 0) + 1);
    }
    return map;
  }, [reports]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const res = await adminFetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim() || "Private Client",
          maxUses: maxUses === "unlimited" ? null : Number(maxUses),
          expiresInDays:
            expiresInDays === "never" ? null : Number(expiresInDays),
        }),
      });
      if (!res.ok) {
        setError("Could not create the invite. Check the label and try again.");
        return;
      }
      const { invite } = (await res.json()) as { invite: InviteCode };
      setLatestCreated(invite);
      setLabel("");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not create the invite. Check your connection.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleRevoke(inv: InviteCode) {
    setError("");
    try {
      const res = await adminFetch("/api/admin/invites", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: inv.id, revoked: !inv.revoked }),
      });
      if (!res.ok) throw Error();
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not update access. Reload and try again.");
    }
  }

  async function copyCode(id: string, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  const activeCount = (invites || []).filter(
    (i) => getInviteStatus(i).label === "Active",
  ).length;

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Workspace isolation</div>
          <h2>Invite codes</h2>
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#6E9B87]/35 bg-[#143D32]/5 px-5 py-3.5 text-xs text-[#143D32]">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#143D32]" />
          <span>
            <strong>Strict Client Isolation Active:</strong> Users authenticated
            with invite codes can only see audits in their assigned workspace.
            Issue a separate code for each client.
          </span>
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] font-semibold">
          <span>{activeCount} active codes</span>
          <span>{reports.length} total audits</span>
        </div>
      </div>

      <section className="sheet space-y-4">
        <div className="row">
          <Plus className="h-4 w-4 text-[#143D32]" />
          <h3>Generate New Invite Code</h3>
        </div>
        <form onSubmit={handleCreateInvite} className="fields items-end">
          <label>
            Client / Company label
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Optional label"
            />
          </label>
          <label>
            Sign-in limit
            <select
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            >
              <option value="1">1 sign-in</option>
              <option value="5">5 sign-ins</option>
              <option value="25">25 sign-ins</option>
              <option value="unlimited">Unlimited uses</option>
            </select>
          </label>
          <label>
            Expiry
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
            >
              <option value="7">Expires in 7 days</option>
              <option value="30">Expires in 30 days</option>
              <option value="90">Expires in 90 days</option>
              <option value="never">Never expires</option>
            </select>
          </label>
          <button type="submit" disabled={creating} className="gtm-btn primary">
            <KeyRound className="h-3.5 w-3.5" />
            {creating ? "Generating..." : "Generate Invite Code"}
          </button>
        </form>

        {latestCreated && (
          <div className="row justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <div>
              New code generated for <strong>{latestCreated.label}</strong>:{" "}
              <code className="ml-1 rounded bg-white px-2.5 py-1 font-mono text-sm font-bold text-[#181C1B] ring-1 ring-emerald-200">
                {latestCreated.code}
              </code>
            </div>
            <button
              type="button"
              onClick={() => copyCode(latestCreated.id, latestCreated.code)}
              className="gtm-btn primary"
            >
              {copiedId === latestCreated.id ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedId === latestCreated.id ? "Copied" : "Copy code"}
            </button>
          </div>
        )}
      </section>

      <section className="sheet space-y-4">
        <div className="row justify-between">
          <h3>Generated Invite Codes</h3>
          <small>{(invites || []).length} total</small>
        </div>

        {!invites ? (
          <p>Loading invite codes…</p>
        ) : invites.length === 0 ? (
          <p>
            No invite codes generated yet. Create one above to share access with
            a private client.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Label</th>
                  <th>Usage</th>
                  <th>Audits</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => {
                  const status = getInviteStatus(inv);
                  const auditCount =
                    countsByCode.get(inv.code.toUpperCase()) || 0;
                  return (
                    <tr key={inv.id}>
                      <td className="font-mono font-bold">{inv.code}</td>
                      <td>{inv.label}</td>
                      <td>
                        {inv.usesCount} / {inv.maxUses ?? "∞"}
                      </td>
                      <td>
                        <Link
                          href={
                            basePath +
                            "/reports?code=" +
                            encodeURIComponent(inv.code)
                          }
                        >
                          {auditCount} {auditCount === 1 ? "audit" : "audits"}
                        </Link>
                      </td>
                      <td>
                        {inv.expiresAt
                          ? new Date(inv.expiresAt).toLocaleDateString()
                          : "Never"}
                      </td>
                      <td>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${status.className}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="row justify-end">
                          <button
                            type="button"
                            onClick={() => copyCode(inv.id, inv.code)}
                            className="gtm-btn"
                          >
                            {copiedId === inv.id ? (
                              <Check className="h-3 w-3 text-emerald-700" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedId === inv.id ? "Copied" : "Copy"}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleRevoke(inv)}
                            className={`gtm-btn ${inv.revoked ? "text-emerald-800" : "text-red-700"}`}
                          >
                            {inv.revoked ? (
                              <RotateCcw className="h-3 w-3" />
                            ) : (
                              <Ban className="h-3 w-3" />
                            )}
                            {inv.revoked ? "Restore" : "Revoke"}
                          </button>
                        </div>
                      </td>
                    </tr>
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
