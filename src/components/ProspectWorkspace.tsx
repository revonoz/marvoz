"use client";
import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { Dashboard, Detail } from "@/lib/sales/accounts";
import { stages } from "@/lib/sales/model";
import { ProspectDetail } from "./ProspectDetail";

async function api<T>(id = "", body?: unknown): Promise<T> {
  const res = await adminFetch(
    "/api/admin/prospects" + (id ? "?id=" + encodeURIComponent(id) : ""),
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Unable to load prospects.");
  return data;
}

export function ProspectWorkspace() {
  const { expireSession, basePath } = useAdminSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const id = searchParams.get("report") || "";
  const [dash, setDash] = useState<Dashboard>();
  const [info, setInfo] = useState<Detail>();
  const [msg, message] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);

  const reload = useCallback(
    () =>
      api<Dashboard>()
        .then(setDash)
        .catch((e) => {
          if (e instanceof AdminUnauthorizedError) expireSession();
          else message(e.message);
        }),
    [expireSession],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const data = await api<Detail>(id);
        if (gone) return;
        setInfo(data);
        if (["queued", "running"].includes(data.state))
          timer = setTimeout(read, 5000);
        else void reload();
      } catch (e) {
        if (gone) return;
        if (e instanceof AdminUnauthorizedError) expireSession();
        else message(String(e));
      }
    }
    if (id) {
      setInfo(undefined);
      void read();
    }
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [id, revision, reload, expireSession]);

  function open(key = "") {
    setInfo(undefined);
    message("");
    router.replace(
      key
        ? `${basePath}/prospects?report=` + encodeURIComponent(key)
        : `${basePath}/prospects`,
      { scroll: false },
    );
    document.getElementById("sales")?.scrollIntoView({ block: "start" });
  }

  async function save(action: string, value: unknown) {
    setBusy(true);
    message("");
    try {
      await api("", {
        action,
        id,
        value,
        extended: action === "research" ? value : undefined,
      });
      message(action === "research" ? "Research queued." : "Saved.");
      refresh((n) => n + 1);
      await reload();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else message(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sales scroll-mt-24" id="sales">
      {msg && (
        <div
          role="status"
          className="no-print sticky top-16 z-10 rounded-xl bg-[#143D32] p-3 text-white"
        >
          {msg}{" "}
          <button
            type="button"
            className="float-right"
            onClick={() => message("")}
          >
            Dismiss
          </button>
        </div>
      )}
      {id ? (
        <>
          <button
            type="button"
            className="gtm-btn no-print justify-self-start"
            onClick={() => open("")}
          >
            ← All prospects
          </button>
          {info ? (
            <ProspectDetail key={id} detail={info} save={save} busy={busy} />
          ) : (
            <p>Loading account…</p>
          )}
        </>
      ) : !dash ? (
        <p>Loading prospects…</p>
      ) : (
        <Accounts
          rows={dash.accounts}
          open={(key) => open(key)}
          reload={reload}
        />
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
  const [filters, set] = useState<Record<string, string>>({});
  const [limit, more] = useState(40);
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
        (!f.flag ||
          (f.flag === "Signals"
            ? a.signals
            : f.flag === "Enquiries"
              ? a.enquiries
              : due(a))),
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
        <button type="button" className="gtm-btn" onClick={reload}>
          Refresh
        </button>
      </div>
      <div className="fields">
        {[
          ["Companies", rows.length],
          [
            "Priority A or higher",
            rows.filter((a) => (a.opportunity ?? 0) >= 70).length,
          ],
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
          A scan identifies a company of interest. The visitor’s affiliation is
          unconfirmed. Activate a service and configure your ideal customer to
          start qualifying accounts.
        </p>
        <div className="fields">
          <label className="sm:col-span-2">
            Find companies
            <input
              {...bind("q")}
              placeholder="Company, domain, industry, location or size"
            />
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
            <button
              type="button"
              className="gtm-btn self-end"
              onClick={() => set({})}
            >
              Clear filters
            </button>
          </div>
        </details>
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {[
                  "Company",
                  "Industry",
                  "GTM",
                  "Opportunity",
                  "Confidence",
                  "Stage",
                  "Research",
                  "Enquiries",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matches.slice(0, limit).map((a) => (
                <tr key={a.id}>
                  <td>
                    <button
                      type="button"
                      className="font-semibold underline underline-offset-4"
                      onClick={() => open(a.id)}
                    >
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
        {!matches.length && (
          <p>
            {rows.length
              ? "No matching companies."
              : "Completed scans will appear here."}
          </p>
        )}
        {limit < matches.length && (
          <button
            type="button"
            className="gtm-btn"
            onClick={() => more(limit + 40)}
          >
            Load more
          </button>
        )}
      </section>
    </>
  );
}
