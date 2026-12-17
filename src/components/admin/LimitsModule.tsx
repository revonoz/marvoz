"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import { Usage } from "@/components/ProspectDetail";
import type { Dashboard } from "@/lib/sales/accounts";
import { providerNames, type Policy } from "@/lib/sales/model";

export function LimitsModule() {
  const { expireSession } = useAdminSession();
  const [usage, setUsage] = useState<Dashboard["usage"]>([]);
  const [policy, setPolicy] = useState<Policy>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/prospects");
      const data = (await res.json()) as Partial<Dashboard> & {
        error?: string;
      };
      if (!res.ok || !data.policy)
        throw Error(data.error || "Unable to load usage and limits.");
      setUsage(data.usage || []);
      setPolicy(data.policy);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Unable to load usage and limits.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!policy) return;
    setBusy(true);
    setMsg("");
    setError("");
    try {
      const res = await adminFetch("/api/admin/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "policy", value: policy }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw Error(data.error || "Could not save limits.");
      setMsg("Saved.");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Could not save limits.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Cost controls</div>
          <h2>Usage &amp; limits</h2>
        </div>
        <button type="button" className="gtm-btn" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {msg && (
        <div
          role="status"
          className="no-print sticky top-16 z-10 rounded-xl bg-[#143D32] p-3 text-white"
        >
          {msg}{" "}
          <button
            type="button"
            className="float-right"
            onClick={() => setMsg("")}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {!policy ? (
        <p>Loading usage &amp; limits…</p>
      ) : (
        <section className="sheet space-y-4">
          <h3>This month · UTC</h3>
          <Usage rows={usage} />
          <p>
            Limits include the diagnostic and private research. Zero calls
            disables a provider for scans. Cost is an estimate. Enter rates per
            request before enabling a USD limit, which blocks unpriced searches.
            Gemini uses model pricing.
          </p>
          <form className="space-y-4" onSubmit={save}>
            <label>
              <input
                type="checkbox"
                checked={policy.auto}
                onChange={(e) => {
                  setPolicy({ ...policy, auto: e.target.checked });
                  setMsg("");
                }}
              />
              Automatically research new scans
            </label>
            <div className="fields">
              {(["hours", "maxTokens", "maxCost"] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      hours: "Cache hours",
                      maxCost: "USD per report (0 unlimited)",
                      maxTokens: "Gemini tokens per report",
                    }[k]
                  }
                  <input
                    type="number"
                    min={0}
                    required
                    step={k === "maxCost" ? "any" : 1}
                    value={policy[k]}
                    onChange={(e) => {
                      setPolicy({ ...policy, [k]: Number(e.target.value) });
                      setMsg("");
                    }}
                  />
                </label>
              ))}
            </div>
            {providerNames.map((k) => (
              <article key={k}>
                <h3 className="capitalize">{k}</h3>
                <div className="fields">
                  {(["scan", "month", "rate"] as const).map((t) =>
                    t === "rate" && k === "gemini" ? null : (
                      <label key={t}>
                        {
                          {
                            scan: "Calls per report",
                            month: "Calls per month",
                            rate: "USD per call",
                          }[t]
                        }
                        <input
                          type="number"
                          min={0}
                          required
                          step={t === "rate" ? "any" : 1}
                          value={policy[k][t]}
                          onChange={(e) => {
                            setPolicy({
                              ...policy,
                              [k]: {
                                ...policy[k],
                                [t]: Number(e.target.value),
                              },
                            });
                            setMsg("");
                          }}
                        />
                      </label>
                    ),
                  )}
                </div>
              </article>
            ))}
            <button type="submit" disabled={busy} className="gtm-btn primary">
              {busy ? "Saving…" : "Save limits"}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
