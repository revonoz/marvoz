"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { Dashboard } from "@/lib/sales/accounts";
import { initialPlan, topics, type Plan } from "@/lib/sales/model";

export function BusinessModule() {
  const { expireSession } = useAdminSession();
  const [plan, setPlan] = useState<Plan>();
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
      if (!res.ok || !data.plan)
        throw Error(data.error || "Unable to load business configuration.");
      setPlan(data.plan);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error
            ? e.message
            : "Unable to load business configuration.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  function updateService(
    index: number,
    patch: Partial<Plan["services"][number]>,
  ) {
    if (!plan) return;
    setPlan({
      ...plan,
      services: plan.services.map((s, i) =>
        i === index ? { ...s, ...patch } : s,
      ),
    });
    setMsg("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!plan) return;
    setBusy(true);
    setMsg("");
    setError("");
    try {
      const res = await adminFetch("/api/admin/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "plan", value: plan }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok)
        throw Error(data.error || "Could not save profile and services.");
      setMsg("Saved.");
      await load();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error
            ? e.message
            : "Could not save profile and services.",
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Seller configuration</div>
          <h2>Business &amp; services</h2>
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

      {!plan ? (
        <p>Loading business configuration…</p>
      ) : (
        <form className="space-y-4" onSubmit={save}>
          <section className="sheet space-y-4">
            <h3>Business profile</h3>
            <p>
              Separate target terms with commas. Match terms against public
              descriptions. Only the booking link and active service copy are
              client-facing.
            </p>
            <div className="fields">
              {(
                Object.entries({
                  business: "Business name",
                  positioning: "Positioning",
                  industries: "Target industries",
                  countries: "Markets or countries",
                  size: "Company size terms",
                  roles: "Buyer roles",
                  minimum: "Minimum project (USD)",
                  difference: "Differentiators",
                  proof: "Case studies",
                  exclude: "Exclusions",
                  booking: "HTTPS booking URL",
                }) as [Exclude<keyof Plan, "services">, string][]
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    type={
                      k === "minimum"
                        ? "number"
                        : k === "booking"
                          ? "url"
                          : "text"
                    }
                    min={0}
                    maxLength={1800}
                    required={k === "business"}
                    value={plan[k]}
                    onChange={(e) => {
                      setPlan({
                        ...plan,
                        [k]:
                          k === "minimum"
                            ? Number(e.target.value)
                            : e.target.value,
                      });
                      setMsg("");
                    }}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="sheet space-y-3">
            <h3>Services &amp; solutions</h3>
            <p>
              Drafts stay private. An active service appears only when a
              matching problem is observed. Saving updates existing reports too.
            </p>
            {plan.services.map((s, i) => (
              <details
                key={i}
                className="rounded-xl border border-[#DCD9CF] p-4"
              >
                <summary>
                  {s.name || "New service"} · {s.active ? "Active" : "Draft"}
                </summary>
                <div className="fields my-4">
                  <label>
                    Problem category
                    <select
                      value={s.topic}
                      onChange={(e) =>
                        updateService(i, {
                          topic: e.target.value as (typeof topics)[number],
                        })
                      }
                    >
                      {topics.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  {(
                    Object.entries({
                      name: "Public name",
                      description: "Public description",
                      cta: "Public CTA",
                      ideal: "Ideal customer criteria",
                      buyers: "Buyer roles",
                      triggers: "Trigger terms",
                      value: "Typical project (USD)",
                      approach: "Implementation approach",
                      caseStudy: "Relevant case studies",
                    }) as [
                      Exclude<keyof typeof s, "topic" | "active">,
                      string,
                    ][]
                  ).map(([k, label]) => (
                    <label key={k}>
                      {label}
                      {k === "value" ? (
                        <input
                          type="number"
                          min={0}
                          value={s.value}
                          onChange={(e) =>
                            updateService(i, { value: Number(e.target.value) })
                          }
                        />
                      ) : (
                        <textarea
                          maxLength={1800}
                          rows={2}
                          required={
                            k === "name" || (s.active && k === "description")
                          }
                          value={s[k]}
                          onChange={(e) =>
                            updateService(i, { [k]: e.target.value })
                          }
                        />
                      )}
                    </label>
                  ))}
                </div>
                <div className="row justify-between">
                  <label>
                    <input
                      type="checkbox"
                      checked={s.active}
                      onChange={(e) =>
                        updateService(i, { active: e.target.checked })
                      }
                    />
                    Active
                  </label>
                  <button
                    type="button"
                    className="gtm-btn"
                    onClick={() => {
                      setPlan({
                        ...plan,
                        services: plan.services.filter((_, j) => i !== j),
                      });
                      setMsg("");
                    }}
                  >
                    Remove service
                  </button>
                </div>
              </details>
            ))}
            <button
              type="button"
              disabled={plan.services.length >= 50}
              className="gtm-btn"
              onClick={() => {
                setPlan({
                  ...plan,
                  services: [
                    ...plan.services,
                    {
                      ...initialPlan.services[0],
                      name: "New service",
                      description: "",
                    },
                  ],
                });
                setMsg("");
              }}
            >
              + Add service
            </button>
          </section>

          <button type="submit" className="gtm-btn primary" disabled={busy}>
            {busy ? "Saving…" : "Save profile and services"}
          </button>
        </form>
      )}
    </div>
  );
}
