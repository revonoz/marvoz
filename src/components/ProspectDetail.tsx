"use client";
import { useState } from "react";
import type { Detail } from "@/lib/sales/accounts";
import { stages, type Fact, type Account, barriers } from "@/lib/sales/model";
import { CopySnippetButton } from "./ReportControls";
import { EvidencePanel } from "./Intelligence";
import { useAdminSession } from "@/components/admin/AdminShell";

export function Usage({ rows }: { rows: Detail["usage"] }) {
  return rows.length ? (
    <div className="overflow-auto">
      <table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>Status</th>
            <th>Calls</th>
            <th>Tokens</th>
            <th>Estimated USD</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.provider + row.status}>
              <td>{row.provider}</td>
              <td>{row.status}</td>
              <td>{row.calls}</td>
              <td>{row.tokens}</td>
              <td>{row.cost || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No recorded usage.</p>
  );
}
const tabs = [
  "Sales overview",
  "Company data",
  "Documents & markets",
  "Technology",
  "Social",
  "Reviews",
  "Buying signals",
  "Decision-makers",
  "Service matches",
  "Sales brief",
  "Evidence & costs",
];
function Source({ f }: { f: Fact }) {
  return (
    <small>
      {f.status} · {f.date && "Published " + f.date + " · "}Checked{" "}
      {f.observed.slice(0, 10)} ·{" "}
      <a href={f.url} target="_blank" rel="noreferrer">
        {f.source} ↗
      </a>
    </small>
  );
}
function records(facts: Fact[]) {
  return facts.length ? (
    facts.map((f, i) => (
      <article key={i}>
        <div className="kicker">{f.group}</div>
        <strong>{f.title}</strong>
        <p>{f.detail}</p>
        <Source f={f} />
      </article>
    ))
  ) : (
    <p>Insufficient public evidence in this sample.</p>
  );
}
export function ProspectDetail({
  detail,
  save,
  busy,
}: {
  detail: Detail;
  save: (action: string, v: unknown) => void;
  busy: boolean;
}) {
  const { basePath, role } = useAdminSession();
  const isAdmin = role === "admin";
  const displayTabs = tabs.map((t, i) =>
    i === 10 && !isAdmin ? "Evidence" : t,
  );
  const { assessment: a, report: r, state, data, leads, usage } = detail;
  const [account, set] = useState<Account>(a.account);
  const [tab, choose] = useState(0);
  const subset = (...names: Fact["group"][]) =>
    data.facts.filter((f) => names.includes(f.group));
  const processing = ["queued", "running"].includes(state);
  const play = r.scoring.adminPlaybook;
  const web = r.analyzers.webResearch;
  const problems = barriers(r);
  const signals = (count?: number) =>
    a.signals.length ? (
      a.signals.slice(0, count).map((s, i) => (
        <article key={i}>
          <small>
            {s.reason} · {s.recent ? "Last 90 days" : "Older or undated"}
          </small>
          <strong>{s.title}</strong>
          <p>{s.detail}</p>
          <p>{s.question}</p>
          <Source f={s} />
        </article>
      ))
    ) : (
      <p>No qualifying events were found in the sample.</p>
    );
  const panel = (i: number, children: React.ReactNode) => (
    <section className="sheet dossier space-y-4" hidden={tab !== i}>
      <h3>{displayTabs[i]}</h3>
      {children}
    </section>
  );
  return (
    <>
      <div className="row justify-between">
        <div>
          <div className="kicker">
            Private intelligence · {r.target.rootDomain}
          </div>
          <h2>{a.company}</h2>
          <p>
            {a.industry} · {a.location || "Location unconfirmed"} · {state} ·{" "}
            {data.checked.slice(0, 10)}
          </p>
        </div>
        <div className="row no-print">
          <a className="gtm-btn" href={"/report/" + r.id + "?client=1"}>
            Client report & PDF
          </a>
          <a className="gtm-btn" href={"/report/" + r.id}>
            {isAdmin ? "Admin audit & analyst" : "Full audit & analyst"}
          </a>
          <button className="gtm-btn primary" onClick={() => window.print()}>
            Private PDF
          </button>
        </div>
      </div>
      <div className="fields">
        {[
          ["GTM readiness", r.scoring.overallScore],
          ["Sales opportunity", a.opportunity ?? "—"],
          ["Research confidence", a.confidence + "%"],
          ["Priority", a.priority],
        ].map(([label, n]) => (
          <div className="sheet" key={label}>
            <small>{label}</small>
            <strong className="text-2xl">{n}</strong>
          </div>
        ))}
      </div>
      <div className="row no-print">
        {displayTabs.map((t, i) => (
          <button
            key={t}
            className="gtm-btn"
            aria-pressed={tab === i}
            onClick={() => choose(i)}
          >
            {t}
          </button>
        ))}
      </div>
      {panel(
        0,
        <>
          <div className="row no-print">
            <button
              className="gtm-btn"
              disabled={busy || processing}
              onClick={() => save("research", false)}
            >
              Research account
            </button>
            <button
              className="gtm-btn"
              disabled={busy || processing}
              onClick={() => save("research", true)}
            >
              Run extended research
            </button>
            <small>
              {processing
                ? "Updating automatically…"
                : "Uses provider allowances. Check limits before running."}
            </small>
          </div>
          <div className="fields">
            <article>
              <strong>Recommended services</strong>
              <p>
                {a.services
                  .filter((s) => s.budgetFit)
                  .slice(0, 3)
                  .map((s) => s.name)
                  .join(", ") || "No qualifying match"}
              </p>
              <strong>Buyer hypothesis</strong>
              <p>{a.roles}</p>
              <strong>Next step</strong>
              <p>{a.brief.find(([title]) => title === "Next step")?.[1]}</p>
            </article>
            <article>
              <strong>Qualification risks</strong>
              {a.risks.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </article>
          </div>
          <h3>Priority problems</h3>
          {problems.length ? (
            problems.slice(0, 3).map((b) => (
              <p key={b.topic}>
                <strong>{b.topic}</strong> · {b.finding}
              </p>
            ))
          ) : (
            <p>No confirmed priority barriers.</p>
          )}
          <h3>Top signals</h3>
          {signals(3)}
          <h3>Account management</h3>
          <div className="no-print space-y-3">
            <div className="fields">
              <label>
                Stage
                <select
                  value={account.stage}
                  onChange={(e) =>
                    set({
                      ...account,
                      stage: e.target.value as Account["stage"],
                    })
                  }
                >
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Follow-up date
                <input
                  type="date"
                  value={account.followUp}
                  onChange={(e) =>
                    set({ ...account, followUp: e.target.value })
                  }
                />
              </label>
              <label>
                Opportunity value (USD)
                <input
                  type="number"
                  min={0}
                  value={account.value}
                  onChange={(e) =>
                    set({ ...account, value: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <label>
              Private notes
              <textarea
                rows={4}
                maxLength={12000}
                value={account.notes}
                onChange={(e) => set({ ...account, notes: e.target.value })}
              />
            </label>
            <button
              className="gtm-btn primary"
              disabled={busy}
              onClick={() => save("account", account)}
            >
              Save account
            </button>
          </div>
          <p className="print-only whitespace-pre-wrap">
            {account.stage} · USD {account.value} · {account.followUp}{" "}
            {account.notes}
          </p>
          <h3>Visitor enquiries · affiliation unverified</h3>
          {!leads.length && <p>No enquiries yet.</p>}
          {leads.map((l) => (
            <article key={l.id}>
              <strong>
                {l.requestType || "Enquiry"} · {l.name} · {l.role} ·{" "}
                {l.visitorCompany}
              </strong>
              <p>{l.challenge}</p>
              <p>
                {l.email} · {l.phone} · {l.preference} · {l.preferredTime}
              </p>
              <small>
                {l.createdAt} ·{" "}
                {l.consent
                  ? "Contact requested"
                  : "Historical record. Confirm permission."}
              </small>
            </article>
          ))}
        </>,
      )}
      {panel(
        1,
        <>
          <p>
            Company research · {r.createdAt.slice(0, 10)}. Confirm name matches
            against the domain before use.
          </p>
          {web?.available && (
            <article>
              <strong>Research summary · inferred, verify with sources</strong>
              <p>{web.companyOverview}</p>
              <p>
                {[web.headquarters, web.foundedYear, a.size]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {web.sources
                ?.filter((s) => /^https?:\/\//i.test(s.url))
                .map((s, i) => (
                  <small key={i}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.title}
                    </a>
                  </small>
                ))}
            </article>
          )}
          {records(subset("Company", "Funding"))}
        </>,
      )}
      {panel(
        2,
        <>
          <h3>Company scan history</h3>
          <p>
            Compare page titles, buyer actions and profile observations across
            the latest ten scans. Changes in coverage can also affect scores.
          </p>
          {detail.history.map((item) => (
            <article key={item.id}>
              <a
                href={
                  basePath + "/prospects?report=" + encodeURIComponent(item.id)
                }
              >
                {item.created.slice(0, 10)} · GTM {item.score}
              </a>
              <p>
                {[item.title, item.intent, item.followers]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </article>
          ))}
          <h3>Public documents and market signals</h3>
          {records(
            subset("Documents", "Partners", "Products", "Market", "Expansion"),
          )}
        </>,
      )}
      {panel(
        3,
        <>
          <p>
            Script detections and job mentions do not establish active use,
            campaign volume or conversion performance.
          </p>
          {records(subset("Technology", "Hiring", "Advertising"))}
        </>,
      )}
      {panel(
        4,
        <>
          <p>
            Indexed samples with dates ·{" "}
            {a.activity
              .map((t) => t.days + " days / " + t.count + " results")
              .join(" · ")}
            . Search coverage cannot establish posting frequency.
          </p>
          {records(subset("Social").filter((f) => f.source === "Profile"))}
          <h3>Content sample</h3>
          {records(
            a.content.map((f) => ({
              ...f,
              title: [f.theme, ...f.engagement, f.title].join(" · "),
            })),
          )}
          <h3>Competitor social footprint</h3>
          {r.competitors
            .filter((c) => !c.error)
            .map((c) => (
              <p key={c.domain}>
                {c.companyName} ·{" "}
                {c.socialUnverified
                  ? "Unverified"
                  : c.categoryScores.socialFootprint + " / 100"}
              </p>
            ))}
        </>,
      )}
      {panel(
        5,
        <>
          <p>
            Website claims compared with customer search snippets. A snippet can
            summarize multiple reviews. Check source, identity and dates before
            drawing conclusions.
          </p>
          <p>
            {a.periods
              .map(
                (x) =>
                  (x.start ? "Previous 90 days" : "Last 90 days") +
                  " · " +
                  x.concerns +
                  " potential concerns across " +
                  x.count +
                  " dated results",
              )
              .join(". ")}
            . Small or incomplete samples cannot establish a trend.
          </p>
          {a.themes.map((t) => (
            <p key={t.label}>
              <strong>{t.label}</strong> ·{" "}
              {t.mentioned ? "Website mentions" : "No website mention"} ·{" "}
              {t.sample} results · {t.concerns} possible concerns
            </p>
          ))}
          {(["Customer reviews", "Employer reviews"] as const).map((g) => (
            <div key={g}>
              <h3>{g}</h3>
              {records(
                a.reviews
                  .filter((f) => f.group === g)
                  .map((f) => ({
                    ...f,
                    title: [f.tone, f.rating, f.count, f.title]
                      .filter(Boolean)
                      .join(" · "),
                  })),
              )}
            </div>
          ))}
        </>,
      )}
      {panel(
        6,
        <>
          <p>
            These events suggest questions to investigate. None establishes
            intent to buy.
          </p>
          {signals()}
        </>,
      )}
      {panel(
        7,
        <>
          <p>
            Suggested roles · {a.roles}. Confirm current employment and decision
            authority. Profile matches are candidates.
          </p>
          {records(subset("Leadership"))}
        </>,
      )}
      {panel(
        8,
        <>
          <p>
            Provisional opportunity score · {a.priority}. Low confidence or
            missing seller configuration prevents qualification.
          </p>
          {a.components.map((c) => (
            <div key={c.name} className="row justify-between">
              <span>{c.name}</span>
              <strong>
                {c.points} / {c.max}
              </strong>
            </div>
          ))}
          {!a.services.length && <p>No active services matched.</p>}
          {a.services.map((s, i) => (
            <article key={i}>
              <h3>
                {s.name} · {s.points}/100
              </h3>
              <p>
                {s.budgetFit
                  ? "Within configured range"
                  : "Below project minimum"}{" "}
                ·{" "}
                {s.events.some((e) => e.recent)
                  ? "Recent trigger"
                  : "Urgency unconfirmed"}{" "}
                · {s.value ? "USD " + s.value : "Value unset"}
              </p>
              <p>{s.gap?.finding}</p>
              <p>{s.approach}</p>
              {s.events.map((e, j) => (
                <div key={j}>
                  {e.title}
                  <Source f={e} />
                </div>
              ))}
            </article>
          ))}
        </>,
      )}
      {panel(
        9,
        <>
          <p>
            Drafts only. Validate claims, identity and permission before
            approaching anyone.
          </p>
          {a.brief.map(([title, text]) => (
            <article key={title}>
              <div className="row justify-between">
                <strong>{title}</strong>
                <CopySnippetButton text={text} />
              </div>
              <p className="whitespace-pre-line">{text}</p>
            </article>
          ))}
          {play &&
            [play.week1QuickWins, play.day30Fixes, play.day90Strategic].map(
              (items, i) => (
                <div key={i}>
                  <h3>{["Week 1", "Day 30", "Day 90"][i]}</h3>
                  {items?.map((t, j) => (
                    <article key={j}>
                      <strong>{t.title}</strong>
                      <p>{t.explanation}</p>
                    </article>
                  ))}
                </div>
              ),
            )}
        </>,
      )}
      {panel(
        10,
        <>
          <h3>Research confidence</h3>
          {a.coverage.map(([name, met], i) => (
            <p key={name}>
              {name} · {met ? [25, 25, 20, 15, 15][i] : 0} /{" "}
              {[25, 25, 20, 15, 15][i]}
            </p>
          ))}
          <h3>Conflicting evidence</h3>
          {a.conflicts.length ? (
            a.conflicts.map((s) => <p key={s}>{s}</p>)
          ) : (
            <p>No contradictory legal names detected in sampled sources.</p>
          )}
          <h3>Coverage limitations</h3>
          {data.failures.length ? (
            data.failures.map((f, i) => <p key={i}>{f}</p>)
          ) : (
            <p>No failures recorded.</p>
          )}
          {isAdmin && <Usage rows={usage} />}
          <EvidencePanel report={r} />
        </>,
      )}
    </>
  );
}
