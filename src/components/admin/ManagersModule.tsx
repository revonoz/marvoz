"use client";

import { useCallback, useEffect, useState } from "react";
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
import type { ManagerCodeRecord } from "@/lib/types";

function getManagerStatus(mgr: ManagerCodeRecord): {
  label: string;
  className: string;
} {
  if (mgr.revoked)
    return {
      label: "Revoked",
      className: "border-red-200 bg-red-50 text-red-700",
    };
  if (mgr.expiresAt && new Date(mgr.expiresAt).getTime() < Date.now())
    return {
      label: "Expired",
      className: "border-amber-200 bg-amber-50 text-amber-700",
    };
  if (mgr.maxUses !== null && mgr.usesCount >= mgr.maxUses)
    return {
      label: "Exhausted",
      className: "border-slate-200 bg-slate-100 text-slate-600",
    };
  return {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  };
}

export function ManagersModule() {
  const { expireSession } = useAdminSession();
  const [managers, setManagers] = useState<ManagerCodeRecord[]>();
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("unlimited");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [creating, setCreating] = useState(false);
  const [latestCreated, setLatestCreated] = useState<{
    manager: ManagerCodeRecord;
    code: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/managers");
      const data = (await res.json()) as {
        managers?: ManagerCodeRecord[];
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not load manager codes.");
      setManagers(data.managers || []);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load manager codes.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) {
      setError("Enter a manager name or team role label.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const res = await adminFetch("/api/admin/managers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim(),
          maxUses: maxUses === "unlimited" ? null : Number(maxUses),
          expiresInDays:
            expiresInDays === "never" ? null : Number(expiresInDays),
        }),
      });
      const data = (await res.json()) as {
        manager?: ManagerCodeRecord;
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.manager || !data.code) {
        setError(data.error || "Could not generate manager code.");
        return;
      }
      setLatestCreated({ manager: data.manager, code: data.code });
      setLabel("");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not create manager code. Check your connection.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleRevoke(mgr: ManagerCodeRecord) {
    setError("");
    try {
      const res = await adminFetch("/api/admin/managers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: mgr.id, revoked: !mgr.revoked }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw Error(data.error || "Could not update status.");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not update manager access. Reload and retry.");
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  const activeCount = (managers || []).filter(
    (m) => getManagerStatus(m).label === "Active",
  ).length;

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Admin-only access control</div>
          <h2>Manager access</h2>
        </div>
        <div className="row">
          <Link href="/manager" target="_blank" className="gtm-btn">
            Open Manager Portal
          </Link>
          <button type="button" className="gtm-btn" onClick={() => void load()}>
            Refresh
          </button>
        </div>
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
            <strong>Role Boundary Active:</strong> Managers authenticate at{" "}
            <code>/manager</code> with access to GTM Operations and Portal &amp;
            Audits. Configuration settings (Business &amp; Services, Usage &amp;
            Limits, AI &amp; API Settings, Technical Launch Setup, and Manager
            Code generation) remain restricted to Admins.
          </span>
        </div>
        <div className="font-mono text-[11px] font-semibold">
          {activeCount} active codes
        </div>
      </div>

      <section className="sheet space-y-4">
        <div className="row">
          <Plus className="h-4 w-4 text-[#143D32]" />
          <h3>Generate New Manager Access Code</h3>
        </div>
        <form onSubmit={handleCreate} className="fields items-end">
          <label>
            Manager name / label *
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Ops Lead — Priyanka"
            />
          </label>
          <label>
            Sign-in limit
            <select
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            >
              <option value="unlimited">Unlimited sign-ins</option>
              <option value="25">25 sign-ins</option>
              <option value="5">5 sign-ins</option>
              <option value="1">1 sign-in</option>
            </select>
          </label>
          <label>
            Expiry
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
            >
              <option value="90">Expires in 90 days</option>
              <option value="30">Expires in 30 days</option>
              <option value="7">Expires in 7 days</option>
              <option value="never">Never expires</option>
            </select>
          </label>
          <button type="submit" disabled={creating} className="gtm-btn primary">
            <KeyRound className="h-3.5 w-3.5" />
            {creating ? "Generating..." : "Generate Manager Code"}
          </button>
        </form>

        {latestCreated && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                One-time code generated for{" "}
                <strong>{latestCreated.manager.label}</strong>:{" "}
                <code className="ml-1 rounded bg-white px-2.5 py-1 font-mono text-sm font-bold text-[#181C1B] ring-1 ring-emerald-200">
                  {latestCreated.code}
                </code>
              </div>
              <div className="row">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      "code-" + latestCreated.manager.id,
                      latestCreated.code,
                    )
                  }
                  className="gtm-btn primary"
                >
                  {copiedKey === "code-" + latestCreated.manager.id ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "code-" + latestCreated.manager.id
                    ? "Copied code"
                    : "Copy code"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const origin =
                      typeof window !== "undefined"
                        ? window.location.origin
                        : "";
                    void copyText(
                      "details-" + latestCreated.manager.id,
                      `Marvoz.ai Manager Dashboard\nURL: ${origin}/manager\nAccess code: ${latestCreated.code}`,
                    );
                  }}
                  className="gtm-btn"
                >
                  {copiedKey === "details-" + latestCreated.manager.id ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "details-" + latestCreated.manager.id
                    ? "Copied login info"
                    : "Copy login details"}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-emerald-900">
              Save or send this code now — only a cryptographic hash is stored
              in the database, so this plaintext code cannot be revealed again
              later.
            </p>
          </div>
        )}
      </section>

      <section className="sheet space-y-4">
        <div className="row justify-between">
          <h3>Issued Manager Codes</h3>
          <small>{(managers || []).length} total</small>
        </div>

        {!managers ? (
          <p>Loading manager codes…</p>
        ) : managers.length === 0 ? (
          <p>
            No manager access codes generated yet. Create one above to grant a
            manager scoped access at <code>/manager</code>.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Manager / Label</th>
                  <th>Masked Code</th>
                  <th>Sign-ins</th>
                  <th>Last used</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {managers.map((mgr) => {
                  const status = getManagerStatus(mgr);
                  return (
                    <tr key={mgr.id}>
                      <td>
                        <span className="font-semibold">{mgr.label}</span>
                        <small>
                          Created {new Date(mgr.createdAt).toLocaleDateString()}
                        </small>
                      </td>
                      <td className="font-mono font-semibold">
                        {mgr.codePreview}
                      </td>
                      <td>
                        {mgr.usesCount} / {mgr.maxUses ?? "∞"}
                      </td>
                      <td>
                        {mgr.lastUsedAt
                          ? new Date(mgr.lastUsedAt).toLocaleString()
                          : "Never"}
                      </td>
                      <td>
                        {mgr.expiresAt
                          ? new Date(mgr.expiresAt).toLocaleDateString()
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
                        <button
                          type="button"
                          onClick={() => void toggleRevoke(mgr)}
                          className={`gtm-btn ${mgr.revoked ? "text-emerald-800" : "text-red-700"}`}
                        >
                          {mgr.revoked ? (
                            <RotateCcw className="h-3 w-3" />
                          ) : (
                            <Ban className="h-3 w-3" />
                          )}
                          {mgr.revoked ? "Restore" : "Revoke"}
                        </button>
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
