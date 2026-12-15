"use client";
import { useState, useEffect, useCallback } from "react";
import type { Dashboard, Detail } from "@/lib/sales/accounts";
import { providerNames, topics, stages, initialPlan, type Plan, type Policy } from "@/lib/sales/model";
import { ProspectDetail, Usage } from "./ProspectDetail";

async function api<T>(id = "", body?: unknown): Promise<T> {
  const res = await fetch(
    "/api/admin/prospects" + (id ? "?id=" + encodeURIComponent(id) : ""),
    body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Unable to load prospects.");
  return data;
}
export function ProspectWorkspace() {
  const [dash, setDash] = useState<Dashboard>(),
    [id, select] = useState(""),
    [info, setInfo] = useState<Detail>();
  const [tab, setTab] = useState("Prospects"),
    [msg, message] = useState(""),
    [busy, setBusy] = useState(false);
  const reload = useCallback(
    () =>
      api<Dashboard>()
        .then(setDash)
        .catch((e) => message(e.message)),
    [],
  );
  useEffect(() => {
    select(new URLSearchParams(window.location.search).get("report") || "");
    void reload();
  }, [reload]);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let gone = false,
      timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const data = await api<Detail>(id);
        if (gone) return;
        setInfo(data);
        if (["queued", "running"].includes(data.state)) timer = setTimeout(read, 5000);
        else void reload();
      } catch (e) {
        if (!gone) message(String(e));
      }
    }
    if (id) void read();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [id, revision, reload]);
  function go(next: string, key = "") {
    setTab(next);
    select(key);
    setInfo(undefined);
    message("");
    window.history.replaceState(null, "", key ? "/admin?report=" + encodeURIComponent(key) : "/admin");
    document.getElementById("sales")?.scrollIntoView({ block: "start" });
  }
  async function save(action: string, value: unknown) {
    setBusy(true);
    message("");
    try {
      await api("", { action, id, value, extended: action === "research" ? value : undefined });
      message(action === "research" ? "Research queued." : "Saved.");
      refresh((n) => n + 1);
      await reload();
    } catch (e) {
      message(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sales scroll-mt-24" id="sales">
      <nav className="row no-print">
        {["Prospects", "Business & services", "Usage & limits"].map((t) => (
          <button key={t} className="gtm-btn" aria-pressed={!id && tab === t} onClick={() => go(t)}>
            {t}
          </button>
        ))}
        {[
          ["admin-leads", "Enquiries"],
          ["admin-search-history", "Company reports"],
          ["admin-invites", "Invite codes"],
          ["admin-ai", "AI & API settings"],
        ].map(([anchor, label]) => (
          <a key={anchor} href={"#" + anchor} className="gtm-btn">
            {label}
          </a>
        ))}
      </nav>
      {msg && (
        <div role="status" className="no-print sticky top-16 z-10 rounded-xl bg-[#143D32] p-3 text-white">
          {msg}{" "}
          <button className="float-right" onClick={() => message("")}>
            Dismiss
          </button>
        </div>
      )}
      {id ? (
        <>
          {
            <button className="gtm-btn no-print justify-self-start" onClick={() => go("Prospects")}>
              ← All prospects
            </button>
          }
          {info ? <ProspectDetail key={id} detail={info} save={save} busy={busy} /> : <p>Loading account…</p>}
        </>
      ) : !dash ? (
        <p>Loading prospects…</p>
      ) : tab === "Prospects" ? (
        <Accounts rows={dash.accounts} open={(key) => go(tab, key)} reload={reload} />
      ) : tab === "Business & services" ? (
        <Business initial={dash.plan} save={(v) => save("plan", v)} busy={busy} />
      ) : (
        <Limits dashboard={dash} save={(v) => save("policy", v)} busy={busy} />
      )}
    </div>
  );
}
function Accounts({
  rows,
  open,
  reload,
}: {
  rows: Dashboard["accounts"];
  open: (id: string) => void;
  reload: () => void;
}) {
  const [filters, set] = useState<Record<string, string>>({}),
    [limit, more] = useState(40);
  const today = new Date().toLocaleDateString("sv-SE");
  const due = (a: (typeof rows)[number]) =>
    a.followUp && a.followUp <= today && !["Won", "Lost"].includes(a.stage);
  const bind = (k: string) => ({
    value: filters[k] || "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      set({ ...filters, [k]: e.target.value });
      more(40);
    },
  });
  const f = filters;
  const matches = rows
    .filter(
      (a) =>
        (!f.q ||
          [a.company, a.domain, a.industry, a.size, a.location]
            .join(" ")
            .toLowerCase()
            .includes(f.q.toLowerCase())) &&
        (["industry", "size", "location"] as const).every(
          (k) => !f[k] || a[k]?.toLowerCase().includes(f[k].toLowerCase()),
        ) &&
        (!f.stage || f.stage === a.stage) &&
        (!f.service || a.services.includes(f.service)) &&
        (!f.date || a.created.slice(0, 10) >= f.date) &&
        (!f.fit || (a.opportunity ?? -1) >= +f.fit) &&
        (!f.max || a.gtm <= +f.max) &&
        (!f.conf || a.confidence >= +f.conf) &&
        (!f.flag || (f.flag === "Signals" ? a.signals : f.flag === "Enquiries" ? a.enquiries : due(a))),
    )
    .sort((a, b) =>
      f.order === "Opportunity"
        ? (b.opportunity ?? -1) - (a.opportunity ?? -1)
        : b.created.localeCompare(a.created),
    );
  return (
    <>
      <div className="row justify-between">
        <div>
          <div className="kicker">Private workspace</div>
          <h2>Prospect intelligence</h2>
        </div>
        <button className="gtm-btn" onClick={reload}>
          Refresh
        </button>
      </div>
      <div className="fields">
        {[
          ["Companies", rows.length],
          ["Priority A or higher", rows.filter((a) => (a.opportunity ?? 0) >= 70).length],
          ["Enquiries", rows.reduce((n, a) => n + a.enquiries, 0)],
          ["Follow-ups due", rows.filter(due).length],
        ].map(([label, n]) => (
          <div className="sheet" key={label}>
            <small>{label}</small>
            <strong className="text-3xl text-[#143D32]">{n}</strong>
          </div>
        ))}
      </div>
      <section className="sheet space-y-4">
        <p>
          A scan identifies a company of interest. The visitor’s affiliation is unconfirmed. Activate a service and
          configure your ideal customer to start qualifying accounts.
        </p>
        <div className="fields">
          <label className="sm:col-span-2">
            Find companies
            <input {...bind("q")} placeholder="Company, domain, industry, location or size" />
          </label>
          <label>
            Stage
            <select {...bind("stage")}>
              <option value="">All stages</option>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Sort by
            <select {...bind("order")}>
              <option>Latest scan</option>
              <option>Opportunity</option>
            </select>
          </label>
        </div>
        <details>
          <summary>More filters · {matches.length} results</summary>
          <div className="fields mt-3">
            {(
              [
                ["industry", "Industry"],
                ["location", "Geography"],
                ["size", "Company size"],
              ] as const
            ).map(([k, t]) => (
              <label key={k}>
                {t}
                <input {...bind(k)} type="search" />
              </label>
            ))}
            <label>
              Matched service
              <select {...bind("service")}>
                <option value="">Any</option>
                {[...new Set(rows.flatMap((a) => a.services))].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              With
              <select {...bind("flag")}>
                <option value="">Any activity</option>
                <option>Signals</option>
                <option>Enquiries</option>
                <option>Follow-ups due</option>
              </select>
            </label>
            <label>
              Scanned since
              <input type="date" {...bind("date")} />
            </label>
            {[
              ["max", "Maximum GTM"],
              ["fit", "Minimum opportunity"],
              ["conf", "Minimum confidence"],
            ].map(([k, t]) => (
              <label key={k}>
                {t}
                <input type="number" min={0} max={100} {...bind(k)} />
              </label>
            ))}
            <button className="gtm-btn self-end" onClick={() => set({})}>
              Clear filters
            </button>
          </div>
        </details>
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {["Company", "Industry", "GTM", "Opportunity", "Confidence", "Stage", "Research", "Enquiries"].map(
                  (t) => (
                    <th key={t}>{t}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {matches.slice(0, limit).map((a) => (
                <tr key={a.id}>
                  <td>
                    <button className="font-semibold underline underline-offset-4" onClick={() => open(a.id)}>
                      {a.company || a.domain}
                    </button>
                    <small>
                      {a.domain} · {a.created.slice(0, 10)}
                    </small>
                  </td>
                  <td className="max-w-48 truncate">
                    {a.industry}
                    <small>{a.location}</small>
                  </td>
                  <td>{a.gtm}</td>
                  <td>
                    {a.opportunity ?? "—"} · {a.priority}
                  </td>
                  <td>{a.confidence}%</td>
                  <td>
                    {a.stage}
                    <small>{a.followUp}</small>
                  </td>
                  <td>{a.state}</td>
                  <td>{a.enquiries}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!matches.length && <p>{rows.length ? "No matching companies." : "Completed scans will appear here."}</p>}
        {limit < matches.length && (
          <button className="gtm-btn" onClick={() => more(limit + 40)}>
            Load more
          </button>
        )}
      </section>
    </>
  );
}
function Business({ initial, save, busy }: { initial: Plan; save: (v: Plan) => void; busy: boolean }) {
  const [p, set] = useState(initial);
  function service(i: number, patch: Partial<Plan["services"][number]>) {
    set({ ...p, services: p.services.map((s, j) => (i === j ? { ...s, ...patch } : s)) });
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save(p);
      }}
    >
      <section className="sheet space-y-4">
        <h2>Business profile</h2>
        <p>
          Separate target terms with commas. Match terms against public descriptions. Only the booking link and
          active service copy are client-facing.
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
                type={k === "minimum" ? "number" : k === "booking" ? "url" : "text"}
                min={0}
                maxLength={1800}
                required={k === "business"}
                value={p[k]}
                onChange={(e) => set({ ...p, [k]: k === "minimum" ? Number(e.target.value) : e.target.value })}
              />
            </label>
          ))}
        </div>
      </section>
      <section className="sheet space-y-3">
        <h2>Services & solutions</h2>
        <p>
          Drafts stay private. An active service appears only when a matching problem is observed. Saving updates
          existing reports too.
        </p>
        {p.services.map((s, i) => (
          <details key={i} className="rounded-xl border border-[#DCD9CF] p-4">
            <summary>
              {s.name || "New service"} · {s.active ? "Active" : "Draft"}
            </summary>
            <div className="fields my-4">
              <label>
                Problem category
                <select value={s.topic} onChange={(e) => service(i, { topic: e.target.value as typeof s.topic })}>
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
                }) as [Exclude<keyof typeof s, "topic" | "active">, string][]
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  {k === "value" ? (
                    <input
                      type="number"
                      min={0}
                      value={s.value}
                      onChange={(e) => service(i, { value: Number(e.target.value) })}
                    />
                  ) : (
                    <textarea
                      maxLength={1800}
                      rows={2}
                      required={k === "name" || (s.active && k === "description")}
                      value={s[k]}
                      onChange={(e) => service(i, { [k]: e.target.value })}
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
                  onChange={(e) => service(i, { active: e.target.checked })}
                />
                Active
              </label>
              <button
                type="button"
                className="gtm-btn"
                onClick={() => set({ ...p, services: p.services.filter((_, j) => i !== j) })}
              >
                Remove service
              </button>
            </div>
          </details>
        ))}
        <button
          type="button"
          disabled={p.services.length >= 50}
          className="gtm-btn"
          onClick={() =>
            set({
              ...p,
              services: [...p.services, { ...initialPlan.services[0], name: "New service", description: "" }],
            })
          }
        >
          + Add service
        </button>
      </section>
      <button className="gtm-btn primary" disabled={busy}>
        Save profile and services
      </button>
    </form>
  );
}
function Limits({ dashboard, save, busy }: { dashboard: Dashboard; save: (v: Policy) => void; busy: boolean }) {
  const [p, set] = useState(dashboard.policy);
  return (
    <section className="sheet space-y-4">
      <h2>Usage & limits</h2>
      <h3>This month · UTC</h3>
      <Usage rows={dashboard.usage} />
      <p>
        Limits include the diagnostic and private research. Zero calls disables a provider for scans. Cost is an
        estimate. Enter rates per request before enabling a USD limit, which blocks unpriced searches. Gemini uses
        model pricing.
      </p>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save(p);
        }}
      >
        <label>
          <input type="checkbox" checked={p.auto} onChange={(e) => set({ ...p, auto: e.target.checked })} />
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
                value={p[k]}
                onChange={(e) => set({ ...p, [k]: Number(e.target.value) })}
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
                    {{ scan: "Calls per report", month: "Calls per month", rate: "USD per call" }[t]}
                    <input
                      type="number"
                      min={0}
                      required
                      step={t === "rate" ? "any" : 1}
                      value={p[k][t]}
                      onChange={(e) => set({ ...p, [k]: { ...p[k], [t]: Number(e.target.value) } })}
                    />
                  </label>
                ),
              )}
            </div>
          </article>
        ))}
        <button disabled={busy} className="gtm-btn primary">
          Save limits
        </button>
      </form>
    </section>
  );
}
