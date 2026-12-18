"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ClientHealthRow,
  FounderAssumptions,
  FounderMonthlyGoals,
  FounderSummaryResult,
  HealthRecommendation,
  StaffingSimulationResult,
} from "@/lib/gtm/founder";
import type { PanelProps } from "@/lib/gtm/model";

type FounderTab = "goals" | "finance" | "health" | "capacity";

const DEFAULT_MONTH = new Date().toISOString().slice(0, 7);

function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value}%`;
}

function formatMetricValue(
  value: number | null,
  unit: "count" | "inr",
): string {
  if (value === null) return "—";
  return unit === "inr" ? formatInr(value) : value.toLocaleString("en-IN");
}

function toInt(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function toNum(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function pillTone(status: string): string {
  switch (status) {
    case "on_track":
    case "healthy":
    case "above_target":
    case "balanced":
    case "available":
    case "low":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "behind":
    case "watch":
    case "above_floor":
    case "stretched":
    case "moderate":
    case "medium":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "at_risk":
    case "below_floor":
    case "overloaded":
    case "high":
    case "critical":
    case "renewal_due":
    case "overdue":
      return "bg-rose-50 text-rose-800 border-rose-200";
    default:
      return "bg-[var(--surface-muted)] text-[var(--text-muted)] border-[var(--border)]";
  }
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function FounderPanel({
  campaign,
  role,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<FounderTab>("goals");
  const [month, setMonth] = useState<string>(DEFAULT_MONTH);
  const [summary, setSummary] = useState<FounderSummaryResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [notice, setNotice] = useState<string>("");
  const [localError, setLocalError] = useState<string>("");

  // Editable goals state
  const [goalScope, setGoalScope] = useState<"default" | "month">("default");
  const [goalsForm, setGoalsForm] = useState<FounderMonthlyGoals | null>(null);

  // Editable assumptions state
  const [assumptionsForm, setAssumptionsForm] =
    useState<FounderAssumptions | null>(null);

  // What-if simulator state
  const [simDeltaManaged, setSimDeltaManaged] = useState<string>("2");
  const [simDeltaAssisted, setSimDeltaAssisted] = useState<string>("1");
  const [simDeltaManagers, setSimDeltaManagers] = useState<string>("0");
  const [simManagedRetainer, setSimManagedRetainer] = useState<string>("");
  const [simAssistedRetainer, setSimAssistedRetainer] = useState<string>("");
  const [simManagerSalary, setSimManagerSalary] = useState<string>("");
  const [simOverheadDelta, setSimOverheadDelta] = useState<string>("0");
  const [simToolCost, setSimToolCost] = useState<string>("");
  const [simulation, setSimulation] = useState<StaffingSimulationResult | null>(
    null,
  );

  // Health check-in form state (keyed by clientId)
  const [checkinClientId, setCheckinClientId] = useState<string>("");
  const [checkinScore, setCheckinScore] = useState<string>("4");
  const [checkinNote, setCheckinNote] = useState<string>("");

  // Task handoff confirmation state
  const [handoffDraft, setHandoffDraft] = useState<{
    clientId: string;
    clientName: string;
    mode: "managed" | "assisted";
    title: string;
    note: string;
    owner: "staff" | "client";
    due: string;
    recommendationType: "risk" | "upsell" | "capacity" | "general";
  } | null>(null);

  const loadedKeyRef = useRef<string>("");

  const applySummary = useCallback((next: FounderSummaryResult) => {
    setSummary(next);
    setGoalsForm({ ...next.goals.effective });
    setGoalScope(next.goals.isMonthOverride ? "month" : "default");
    setAssumptionsForm({ ...next.assumptions });
    setSimulation((prev) => prev ?? next.defaultSimulation);
    setSimManagedRetainer((prev) =>
      prev === "" ? String(next.assumptions.managedRetainerDefaultInr) : prev,
    );
    setSimAssistedRetainer((prev) =>
      prev === "" ? String(next.assumptions.assistedRetainerDefaultInr) : prev,
    );
    setSimManagerSalary((prev) =>
      prev === "" ? String(next.assumptions.managerMonthlySalaryInr) : prev,
    );
    setSimToolCost((prev) =>
      prev === "" ? String(next.assumptions.aiToolCostPerClientInr) : prev,
    );
    setCheckinClientId(
      (prev) => prev || next.health.clients[0]?.clientId || "",
    );
  }, []);

  const loadSummary = useCallback(
    async (targetMonth: string) => {
      if (!isAdmin) return;
      setLoading(true);
      setLocalError("");
      try {
        const res = (await run("summary", {
          month: targetMonth,
        })) as FounderSummaryResult;
        applySummary(res);
      } catch (err) {
        setLocalError(errorMessage(err, "Could not load Founder dashboard."));
      } finally {
        setLoading(false);
      }
    },
    [applySummary, isAdmin, run],
  );

  useEffect(() => {
    if (!isAdmin) return;
    const key = `${campaign.id}:${month}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    void loadSummary(month);
  }, [campaign.id, isAdmin, loadSummary, month]);

  if (!isAdmin) {
    return (
      <div className="panel" role="alert">
        <p className="muted">
          Founder financials, unit economics, and capacity controls are
          restricted to administrators in Marvoz Agency.
        </p>
      </div>
    );
  }

  async function handleSaveGoals(e: React.FormEvent) {
    e.preventDefault();
    if (!goalsForm) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("save_goals", {
        scope: goalScope,
        month,
        goals: goalsForm,
      })) as FounderSummaryResult;
      applySummary(res);
      setNotice(
        goalScope === "month"
          ? `Saved Marvoz Agency goal override for ${month}.`
          : "Saved default monthly Marvoz Agency goals.",
      );
    } catch (err) {
      setLocalError(errorMessage(err, "Could not save goals."));
    }
  }

  async function handleResetGoals() {
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("reset_goals", {
        scope: goalScope,
        month,
      })) as FounderSummaryResult;
      applySummary(res);
      setNotice(
        goalScope === "month"
          ? `Cleared ${month} goal override.`
          : "Reset default Marvoz Agency monthly goals.",
      );
    } catch (err) {
      setLocalError(errorMessage(err, "Could not reset goals."));
    }
  }

  async function handleSaveAssumptions(e: React.FormEvent) {
    e.preventDefault();
    if (!assumptionsForm) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run(
        "save_assumptions",
        assumptionsForm,
      )) as FounderSummaryResult;
      applySummary(res);
      setSimManagedRetainer(String(res.assumptions.managedRetainerDefaultInr));
      setSimAssistedRetainer(
        String(res.assumptions.assistedRetainerDefaultInr),
      );
      setSimManagerSalary(String(res.assumptions.managerMonthlySalaryInr));
      setSimToolCost(String(res.assumptions.aiToolCostPerClientInr));
      setSimulation(res.defaultSimulation);
      setNotice(
        "Saved agency capacity & margin assumptions (shared with Pricing simulator).",
      );
    } catch (err) {
      setLocalError(errorMessage(err, "Could not save assumptions."));
    }
  }

  async function handleResetAssumptions() {
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("reset_assumptions", {})) as FounderSummaryResult;
      applySummary(res);
      setSimManagedRetainer(String(res.assumptions.managedRetainerDefaultInr));
      setSimAssistedRetainer(
        String(res.assumptions.assistedRetainerDefaultInr),
      );
      setSimManagerSalary(String(res.assumptions.managerMonthlySalaryInr));
      setSimToolCost(String(res.assumptions.aiToolCostPerClientInr));
      setSimulation(res.defaultSimulation);
      setNotice("Reset agency assumptions to default values.");
    } catch (err) {
      setLocalError(errorMessage(err, "Could not reset assumptions."));
    }
  }

  async function handleSimulatePlan(e: React.FormEvent) {
    e.preventDefault();
    setLocalError("");
    setNotice("");
    try {
      const result = (await run("simulate_plan", {
        deltaManagedClients: Math.max(0, toInt(simDeltaManaged, 0)),
        deltaAssistedClients: Math.max(0, toInt(simDeltaAssisted, 0)),
        deltaManagers: toInt(simDeltaManagers, 0),
        managedRetainerInr: Math.max(0, toInt(simManagedRetainer, 60000)),
        assistedRetainerInr: Math.max(0, toInt(simAssistedRetainer, 35000)),
        managerSalaryInr: Math.max(0, toInt(simManagerSalary, 80000)),
        fixedOverheadDeltaInr: toInt(simOverheadDelta, 0),
        aiToolCostPerClientInr: Math.max(0, toInt(simToolCost, 4500)),
      })) as StaffingSimulationResult;
      setSimulation(result);
      setNotice("Updated what-if staffing & margin projection.");
    } catch (err) {
      setLocalError(errorMessage(err, "Could not run staffing simulation."));
    }
  }

  function openHandoffDraft(
    client: ClientHealthRow,
    rec: HealthRecommendation,
  ) {
    const due = new Date(Date.now() + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    setHandoffDraft({
      clientId: client.clientId,
      clientName: client.clientName,
      mode: client.mode,
      title: rec.recommendedTaskTitle,
      note: rec.recommendedTaskNote,
      owner:
        rec.recommendedOwner === "client" && client.mode === "assisted"
          ? "client"
          : "staff",
      due,
      recommendationType: rec.type,
    });
  }

  async function handleConfirmHandoff(e: React.FormEvent) {
    e.preventDefault();
    if (!handoffDraft) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("handoff_task", {
        targetClientId: handoffDraft.clientId,
        title: handoffDraft.title,
        note: handoffDraft.note,
        owner: handoffDraft.owner,
        due: handoffDraft.due,
        recommendationType: handoffDraft.recommendationType,
      })) as { clientName: string };
      setNotice(`Handed off operational task to ${res.clientName}.`);
      setHandoffDraft(null);
      await loadSummary(month);
    } catch (err) {
      setLocalError(errorMessage(err, "Could not hand off task."));
    }
  }

  async function handleLogCheckin(e: React.FormEvent) {
    e.preventDefault();
    if (!checkinClientId || !checkinNote.trim()) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("log_checkin", {
        targetClientId: checkinClientId,
        score: Math.min(5, Math.max(1, toInt(checkinScore, 4))),
        note: checkinNote.trim(),
      })) as { summary: FounderSummaryResult };
      if (res.summary) applySummary(res.summary);
      setCheckinNote("");
      setNotice("Recorded admin-only executive client health check-in.");
    } catch (err) {
      setLocalError(errorMessage(err, "Could not log client check-in."));
    }
  }

  const activeBusy = busy || loading;

  return (
    <div className="gtm">
      <div className="panel">
        <div className="row justify-between gap-3">
          <div className="gtm-subtabs" role="tablist" aria-label="Agency views">
            {(
              [
                ["goals", "Agency Goals"],
                ["finance", "Portfolio Finance"],
                ["health", "Client Health"],
                ["capacity", "Team Capacity"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                aria-current={tab === key ? "page" : undefined}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="row">
            <label className="row" style={{ gap: "0.4rem" }}>
              <span className="muted">Month</span>
              <input
                type="month"
                aria-label="Reporting month"
                value={month}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^\d{4}-\d{2}$/.test(val)) setMonth(val);
                }}
                style={{ width: "auto", marginTop: 0 }}
              />
            </label>
          </div>
        </div>

        <div className="row" style={{ marginTop: "0.75rem" }}>
          <span className="gtm-badge">Admin-only financials</span>
          {summary && (
            <span className="muted">
              As of {summary.asOf} · {summary.finance.clientCount} client(s) ·{" "}
              {summary.capacity.activeManagersCount} active manager(s)
            </span>
          )}
        </div>
      </div>

      {localError && (
        <div className="gtm-alert" role="alert">
          {localError}
        </div>
      )}
      {notice && (
        <div className="gtm-notice" role="status">
          {notice}
        </div>
      )}

      {!summary ? (
        <div className="panel">
          <p className="muted">
            {loading
              ? "Loading live Marvoz Agency and portfolio metrics…"
              : "Use Refresh at the top right to reload Agency KPIs."}
          </p>
        </div>
      ) : (
        <>
          {/* Top Executive Strip */}
          <div className="fields">
            <div className="panel">
              <div className="muted">Portfolio MRR / ARR</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                {formatInr(summary.finance.mrrInr)}
              </div>
              <div className="muted">
                ARR {formatInr(summary.finance.arrInr)} ·{" "}
                {summary.finance.payingClientCount} paying client(s)
              </div>
            </div>
            <div className="panel">
              <div className="muted">Agency Pipeline</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                {formatInr(
                  summary.finance.newPipeline.combinedAnnualizedPipelineInr,
                )}
              </div>
              <div className="muted">
                {summary.finance.newPipeline.openPricingCount} open proposal(s)
                ({formatInr(summary.finance.newPipeline.openPricingMonthlyInr)}
                /mo) · {summary.finance.newPipeline.openDealsCount} deal(s)
              </div>
            </div>
            <div className="panel">
              <div className="muted">Receivables Overdue</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                {formatInr(summary.finance.aging.totalOverdueInr)}
              </div>
              <div className="muted">
                {summary.finance.aging.overdueInvoiceCount} overdue ·{" "}
                {formatInr(summary.finance.aging.totalOutstandingInr)} total
                open
              </div>
            </div>
            <div className="panel">
              <div className="muted">Portfolio Health &amp; Capacity</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 700 }}>
                {summary.health.summary.avgScore !== null
                  ? `${summary.health.summary.avgScore}/100`
                  : "No clients"}
              </div>
              <div className="muted">
                {summary.health.summary.atRiskCount} at risk · Team util{" "}
                {formatPct(summary.capacity.teamUtilizationPct)}
              </div>
            </div>
          </div>

          {/* TAB 1: MARVOZ AGENCY GOALS */}
          {tab === "goals" && (
            <>
              <div className="panel">
                <div
                  className="row justify-between"
                  style={{ marginBottom: "0.75rem" }}
                >
                  <div>
                    <h3>Marvoz Agency — {summary.month} Goals vs Actuals</h3>
                  </div>
                  <div className="row">
                    <button type="button" onClick={() => go("acquisition")}>
                      Agency Leads
                    </button>
                    <button type="button" onClick={() => go("audits")}>
                      Growth Audits
                    </button>
                    <button type="button" onClick={() => go("pricing")}>
                      Proposals
                    </button>
                  </div>
                </div>

                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Metric</th>
                        <th>Monthly Goal</th>
                        <th>Actual</th>
                        <th>Progress</th>
                        <th>Gap</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.goals.metrics.map((row) => (
                        <tr key={row.key}>
                          <td className="gtm-cell-label">
                            <div>{row.label}</div>
                            {row.evidence && (
                              <div
                                className="muted font-normal"
                                style={{
                                  fontSize: "0.72rem",
                                  marginTop: "0.15rem",
                                }}
                              >
                                {row.evidence}
                              </div>
                            )}
                          </td>
                          <td className="gtm-cell-num">
                            {formatMetricValue(row.goal, row.unit)}
                          </td>
                          <td
                            className="gtm-cell-num"
                            style={{ fontWeight: 600 }}
                          >
                            {formatMetricValue(row.actual, row.unit)}
                          </td>
                          <td className="gtm-cell-num">
                            {formatPct(row.attainmentPct)}
                          </td>
                          <td className="gtm-cell-num">
                            {row.gap === null
                              ? "—"
                              : `${row.gap >= 0 ? "+" : ""}${formatMetricValue(
                                  row.gap,
                                  row.unit,
                                )}`}
                          </td>
                          <td className="gtm-cell-nowrap">
                            <span
                              className={`gtm-badge ${pillTone(row.status)}`}
                            >
                              {row.status.replace("_", " ")}
                            </span>
                          </td>
                          <td className="gtm-cell-nowrap">
                            <button
                              type="button"
                              onClick={() => go(row.actionSection)}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <details style={{ marginTop: "0.85rem" }}>
                  <summary>How these KPIs are calculated</summary>
                  <p className="muted">
                    Measured strictly from real Marvoz Agency activity and
                    client retainers/payments. Agency acquisition expenses are
                    tracked separately from client delivery margins with no
                    double counting.
                  </p>
                </details>

                <details style={{ marginTop: "0.65rem" }}>
                  <summary>
                    Edit Monthly Agency Goals (
                    {summary.goals.isMonthOverride
                      ? `Override active for ${summary.month}`
                      : "Using default monthly targets"}
                    )
                  </summary>
                  {goalsForm && (
                    <form onSubmit={handleSaveGoals} className="gtm">
                      <div className="row">
                        <label className="row" style={{ gap: "0.4rem" }}>
                          <span className="muted">Target scope</span>
                          <select
                            aria-label="Goal scope"
                            value={goalScope}
                            onChange={(e) => {
                              const nextScope = e.target.value as
                                "default" | "month";
                              setGoalScope(nextScope);
                              setGoalsForm(
                                nextScope === "default"
                                  ? { ...summary.goals.defaults }
                                  : { ...summary.goals.effective },
                              );
                            }}
                            style={{ width: "auto", marginTop: 0 }}
                          >
                            <option value="default">
                              Default monthly goals
                            </option>
                            <option value="month">
                              Override only {summary.month}
                            </option>
                          </select>
                        </label>
                      </div>
                      <div className="fields">
                        <label>
                          Qualified prospects / month
                          <input
                            type="number"
                            min={0}
                            value={goalsForm.qualifiedProspects}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                qualifiedProspects: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Growth audits / month
                          <input
                            type="number"
                            min={0}
                            value={goalsForm.audits}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                audits: Math.max(0, toInt(e.target.value, 0)),
                              })
                            }
                          />
                        </label>
                        <label>
                          Held meetings / month
                          <input
                            type="number"
                            min={0}
                            value={goalsForm.heldMeetings}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                heldMeetings: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Approved proposals / month
                          <input
                            type="number"
                            min={0}
                            value={goalsForm.proposals}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                proposals: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          New paying clients / month
                          <input
                            type="number"
                            min={0}
                            value={goalsForm.newPayingClients}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                newPayingClients: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Avg retainer goal (INR)
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={goalsForm.avgRetainerInr}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                avgRetainerInr: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          New monthly recurring goal (INR)
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={goalsForm.newMonthlyRecurringInr}
                            onChange={(e) =>
                              setGoalsForm({
                                ...goalsForm,
                                newMonthlyRecurringInr: Math.max(
                                  0,
                                  toInt(e.target.value, 0),
                                ),
                              })
                            }
                          />
                        </label>
                      </div>
                      <div className="row">
                        <button
                          type="submit"
                          className="primary"
                          disabled={activeBusy}
                        >
                          Save goals
                        </button>
                        <button
                          type="button"
                          disabled={activeBusy}
                          onClick={() => void handleResetGoals()}
                        >
                          Reset{" "}
                          {goalScope === "month"
                            ? "month override"
                            : "to defaults"}
                        </button>
                      </div>
                    </form>
                  )}
                </details>
              </div>

              <div className="panel">
                <h3>6-Month Marvoz Agency Funnel Trend</h3>
                <div className="gtm-table-wrap" style={{ marginTop: "0.5rem" }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Qualified</th>
                        <th>Audits</th>
                        <th>Held Meetings</th>
                        <th>Proposals</th>
                        <th>New Paying Clients</th>
                        <th>Actual New MRR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.goals.trend.map((pt) => (
                        <tr key={pt.month}>
                          <td
                            className="gtm-cell-num"
                            style={{
                              fontWeight:
                                pt.month === summary.month ? 700 : 500,
                            }}
                          >
                            {pt.month}
                          </td>
                          <td className="gtm-cell-num">
                            {pt.qualifiedProspects}
                          </td>
                          <td className="gtm-cell-num">{pt.audits}</td>
                          <td className="gtm-cell-num">{pt.heldMeetings}</td>
                          <td className="gtm-cell-num">{pt.proposals}</td>
                          <td className="gtm-cell-num">
                            {pt.newPayingClients}
                          </td>
                          <td className="gtm-cell-num">
                            {formatInr(pt.newMonthlyRecurringInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="panel">
                <h3>Agency Operational &amp; Acquisition Cost Snapshot</h3>
                <p className="muted" style={{ marginBottom: "0.75rem" }}>
                  Agency acquisition costs feed agency CAC and remain separate
                  from client billing and delivery margins.
                </p>
                <div className="fields">
                  <div>
                    <div className="muted">
                      Lab targets / qualified (all-time)
                    </div>
                    <strong>
                      {summary.labSnapshot.targetsTotal} /{" "}
                      {summary.labSnapshot.qualifiedAllTime}
                    </strong>
                  </div>
                  <div>
                    <div className="muted">Audits (approved / total)</div>
                    <strong>
                      {summary.labSnapshot.auditsApproved} /{" "}
                      {summary.labSnapshot.auditsTotal}
                    </strong>
                  </div>
                  <div>
                    <div className="muted">
                      Pricing (draft / approved / accepted)
                    </div>
                    <strong>
                      {summary.labSnapshot.pricingDraftCount} /{" "}
                      {summary.labSnapshot.pricingApprovedCount} /{" "}
                      {summary.labSnapshot.pricingAcceptedCount}
                    </strong>
                    {summary.labSnapshot.pendingConversionsCount > 0 && (
                      <div className="muted">
                        {summary.labSnapshot.pendingConversionsCount} accepted
                        pricing item(s) without an active non-Lab retainer yet
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="muted">Total Lab Acquisition Cost</div>
                    <strong>
                      {formatInr(
                        summary.labSnapshot.totalLabAcquisitionCostInr,
                      )}
                    </strong>
                    <div className="muted">
                      Direct{" "}
                      {formatInr(summary.labSnapshot.labDirectExpensesInr)} ·
                      Labor {formatInr(summary.labSnapshot.labLaborCostInr)} ·
                      AI/Vendor{" "}
                      {formatInr(summary.labSnapshot.labMeteredUsageInr)} ·
                      Launch{" "}
                      {formatInr(summary.labSnapshot.launchFounderSpentInr)}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: PORTFOLIO FINANCE */}
          {tab === "finance" && (
            <>
              <div className="panel">
                <h3>Agency P&L, Mode Split & Unit Economics</h3>
                <p className="muted" style={{ marginBottom: "0.75rem" }}>
                  Aggregates non-Lab clients only. Retainer MRR, invoices, and
                  payments are never double-counted. Estimates are explicitly
                  labelled.
                </p>
                <div className="fields">
                  <div>
                    <div className="muted">Managed GTM MRR</div>
                    <strong>{formatInr(summary.finance.managedMrrInr)}</strong>
                    <div className="muted">
                      {summary.finance.managedClientsCount} client(s)
                    </div>
                  </div>
                  <div>
                    <div className="muted">Assisted GTM MRR</div>
                    <strong>{formatInr(summary.finance.assistedMrrInr)}</strong>
                    <div className="muted">
                      {summary.finance.assistedClientsCount} client(s)
                    </div>
                  </div>
                  <div>
                    <div className="muted">
                      Accrual Revenue / Cash Collected
                    </div>
                    <strong>
                      {formatInr(
                        summary.finance.profitability.accrualRevenueInr,
                      )}{" "}
                      /{" "}
                      {formatInr(
                        summary.finance.profitability.cashCollectedInr,
                      )}
                    </strong>
                    <div className="muted">
                      Delivery cost{" "}
                      {formatInr(
                        summary.finance.profitability.clientDeliveryCostInr,
                      )}{" "}
                      · Gross margin{" "}
                      {formatPct(
                        summary.finance.profitability.trackedGrossMarginPct,
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="muted">
                      Estimated Monthly Run-Rate Profit
                    </div>
                    <strong>
                      {formatInr(
                        summary.finance.profitability.estimatedRunRateProfitInr,
                      )}
                    </strong>
                    <div className="muted">
                      Margin{" "}
                      {formatPct(
                        summary.finance.profitability.estimatedRunRateMarginPct,
                      )}{" "}
                      [Payroll{" "}
                      {formatInr(
                        summary.finance.profitability
                          .estimatedMonthlyPayrollInr,
                      )}{" "}
                      + Tools{" "}
                      {formatInr(
                        summary.finance.profitability
                          .estimatedMonthlyToolCostInr,
                      )}{" "}
                      + Overhead{" "}
                      {formatInr(
                        summary.finance.profitability.fixedOverheadInr,
                      )}
                      ]
                    </div>
                  </div>
                </div>

                <div
                  className="fields"
                  style={{
                    marginTop: "0.9rem",
                    paddingTop: "0.9rem",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div>
                    <div className="muted">CAC (Acquisition Cost)</div>
                    <strong>
                      {formatInr(summary.finance.unitEconomics.cacInr)}
                    </strong>
                    <div className="muted">
                      {summary.finance.unitEconomics.cacBasis}
                    </div>
                  </div>
                  <div>
                    <div className="muted">LTV (Lifetime Value)</div>
                    <strong>
                      {formatInr(summary.finance.unitEconomics.ltvInr)}
                    </strong>
                    <div className="muted">
                      {summary.finance.unitEconomics.ltvBasis}
                    </div>
                  </div>
                  <div>
                    <div className="muted">LTV : CAC & Payback</div>
                    <strong>
                      {summary.finance.unitEconomics.ltvToCacRatio !== null
                        ? `${summary.finance.unitEconomics.ltvToCacRatio}x`
                        : "—"}{" "}
                      ·{" "}
                      {summary.finance.unitEconomics.cacPaybackMonths !== null
                        ? `${summary.finance.unitEconomics.cacPaybackMonths} mo`
                        : "—"}
                    </strong>
                    <div className="muted">
                      ARPA {formatInr(summary.finance.unitEconomics.arpaInr)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="muted">Revenue Concentration</div>
                    <div className="row">
                      <strong>
                        Top 1:{" "}
                        {formatPct(summary.finance.concentration.top1SharePct)}
                      </strong>
                      <span
                        className={`gtm-badge ${pillTone(
                          summary.finance.concentration.riskLevel,
                        )}`}
                      >
                        {summary.finance.concentration.riskLevel.replace(
                          "_",
                          " ",
                        )}
                      </span>
                    </div>
                    <div className="muted">
                      {summary.finance.concentration.top1ClientName
                        ? `${summary.finance.concentration.top1ClientName} · Top 3: ${formatPct(
                            summary.finance.concentration.top3SharePct,
                          )} · HHI ${summary.finance.concentration.hhi ?? "—"}`
                        : "No active recurring client retainers yet."}
                    </div>
                  </div>
                </div>
              </div>

              <div className="panel">
                <h3>Renewals & Receivables Aging</h3>
                <div className="fields" style={{ marginTop: "0.5rem" }}>
                  <div>
                    <div className="muted">Renewals Overdue / ≤30d</div>
                    <strong>
                      {summary.finance.renewals.overdueCount} (
                      {formatInr(summary.finance.renewals.overdueMrrInr)}) /{" "}
                      {summary.finance.renewals.due30dCount} (
                      {formatInr(summary.finance.renewals.due30dMrrInr)})
                    </strong>
                    <div className="muted">
                      31–60d: {summary.finance.renewals.due60dCount} · 61–90d:{" "}
                      {summary.finance.renewals.due90dCount}
                    </div>
                  </div>
                  <div>
                    <div className="muted">Aging: Current / 1–30d</div>
                    <strong>
                      {formatInr(summary.finance.aging.buckets.currentInr)} /{" "}
                      {formatInr(summary.finance.aging.buckets.d1_30Inr)}
                    </strong>
                  </div>
                  <div>
                    <div className="muted">Aging: 31–60d / 61–90d / 90+d</div>
                    <strong>
                      {formatInr(summary.finance.aging.buckets.d31_60Inr)} /{" "}
                      {formatInr(summary.finance.aging.buckets.d61_90Inr)} /{" "}
                      {formatInr(summary.finance.aging.buckets.d90PlusInr)}
                    </strong>
                  </div>
                </div>

                {summary.finance.renewals.items.length > 0 && (
                  <div
                    className="gtm-table-wrap"
                    style={{ marginTop: "0.75rem" }}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Client</th>
                          <th>Retainer</th>
                          <th>Cadence</th>
                          <th>MRR</th>
                          <th>Renewal Date</th>
                          <th>Days</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.finance.renewals.items.map((r) => (
                          <tr key={r.retainerId}>
                            <td className="gtm-cell-label">{r.clientName}</td>
                            <td className="gtm-cell-prose">{r.title}</td>
                            <td className="gtm-cell-nowrap">{r.cadence}</td>
                            <td className="gtm-cell-num">
                              {formatInr(r.mrrInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {r.renewalDate || "—"}
                            </td>
                            <td className="gtm-cell-num">
                              {r.daysRemaining === null
                                ? "—"
                                : r.daysRemaining < 0
                                  ? `${Math.abs(r.daysRemaining)}d past`
                                  : `${r.daysRemaining}d`}
                            </td>
                            <td className="gtm-cell-nowrap">
                              <span
                                className={`gtm-badge ${pillTone(r.status)}`}
                              >
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {summary.finance.aging.overdueInvoices.length > 0 && (
                  <details style={{ marginTop: "0.75rem" }} open>
                    <summary>
                      Overdue Invoices (
                      {summary.finance.aging.overdueInvoices.length})
                    </summary>
                    <div className="gtm-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Client</th>
                            <th>Invoice</th>
                            <th>Due Date</th>
                            <th>Days Overdue</th>
                            <th>Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.finance.aging.overdueInvoices.map((inv) => (
                            <tr key={inv.invoiceId}>
                              <td className="gtm-cell-label">
                                {inv.clientName}
                              </td>
                              <td className="gtm-cell-prose">
                                {inv.invoiceNumber} — {inv.title}
                              </td>
                              <td className="gtm-cell-num">{inv.dueDate}</td>
                              <td className="gtm-cell-num">
                                {inv.daysOverdue}d
                              </td>
                              <td className="gtm-cell-num">
                                {formatInr(inv.balanceInr)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>

              <div className="panel">
                <h3>Profitability by Client</h3>
                {summary.finance.profitability.byClient.length === 0 ? (
                  <p className="muted">No non-Lab client workspaces yet.</p>
                ) : (
                  <div
                    className="gtm-table-wrap"
                    style={{ marginTop: "0.5rem" }}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Client</th>
                          <th>Mode</th>
                          <th>Managers</th>
                          <th>MRR</th>
                          <th>Invoiced</th>
                          <th>Collected</th>
                          <th>Delivery Cost</th>
                          <th>Logged Hrs</th>
                          <th>Accrual Profit</th>
                          <th>Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.finance.profitability.byClient.map((c) => (
                          <tr key={c.clientId}>
                            <td className="gtm-cell-label">{c.clientName}</td>
                            <td className="gtm-cell-nowrap">{c.mode}</td>
                            <td className="muted gtm-cell-prose">
                              {c.assignedManagers.length > 0
                                ? c.assignedManagers.join(", ")
                                : "Unassigned"}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(c.mrrInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(c.accrualRevenueInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(c.cashCollectedInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(c.totalTrackedCostInr)}
                            </td>
                            <td className="gtm-cell-num">{c.loggedHours}h</td>
                            <td className="gtm-cell-num">
                              {formatInr(c.accrualProfitInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatPct(c.grossMarginPct)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="panel">
                <h3>
                  Profitability by Manager (Fractional Attribution, No Double
                  Count)
                </h3>
                {summary.finance.profitability.byManager.length === 0 ? (
                  <p className="muted">
                    No active managers or assigned clients yet.
                  </p>
                ) : (
                  <div
                    className="gtm-table-wrap"
                    style={{ marginTop: "0.5rem" }}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Manager</th>
                          <th>Clients (M / A)</th>
                          <th>Attributed MRR</th>
                          <th>Revenue</th>
                          <th>Delivery Cost</th>
                          <th>Assumed Salary</th>
                          <th>Net Contribution</th>
                          <th>Net Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.finance.profitability.byManager.map((m) => (
                          <tr key={m.managerId}>
                            <td className="gtm-cell-label">{m.label}</td>
                            <td className="gtm-cell-num">
                              {m.clientCount} ({m.managedClientShare} /{" "}
                              {m.assistedClientShare})
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(m.attributedMrrInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(m.attributedAccrualRevenueInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(m.attributedDeliveryCostInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(m.assumedSalaryCostInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatInr(m.netContributionInr)}
                            </td>
                            <td className="gtm-cell-num">
                              {formatPct(m.netMarginPct)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 3: CLIENT HEALTH & ACTIONS */}
          {tab === "health" && (
            <>
              <div className="panel">
                <div className="row justify-between">
                  <div>
                    <h3>Client Health & Actionable Recommendations</h3>
                    <p className="muted">
                      Scored from real SLA breaches, 30-day GTM activity,
                      approval/portal satisfaction, renewal/billing risk, and
                      delivery governance.
                    </p>
                  </div>
                  <div className="row">
                    <span className={`gtm-badge ${pillTone("healthy")}`}>
                      {summary.health.summary.healthyCount} healthy
                    </span>
                    <span className={`gtm-badge ${pillTone("watch")}`}>
                      {summary.health.summary.watchCount} watch
                    </span>
                    <span className={`gtm-badge ${pillTone("at_risk")}`}>
                      {summary.health.summary.atRiskCount} at risk
                    </span>
                    <span className="gtm-badge subtle">
                      {summary.health.summary.totalRiskFlags} risk ·{" "}
                      {summary.health.summary.totalUpsellOpportunities} upsell
                    </span>
                  </div>
                </div>

                {handoffDraft && (
                  <form
                    onSubmit={handleConfirmHandoff}
                    className="panel"
                    style={{
                      marginTop: "0.85rem",
                      background: "var(--bg)",
                    }}
                  >
                    <div className="row justify-between">
                      <strong>
                        Confirm Task Handoff → {handoffDraft.clientName} (
                        {handoffDraft.mode})
                      </strong>
                      <button
                        type="button"
                        onClick={() => setHandoffDraft(null)}
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="fields" style={{ marginTop: "0.6rem" }}>
                      <label>
                        Task title
                        <input
                          type="text"
                          required
                          value={handoffDraft.title}
                          onChange={(e) =>
                            setHandoffDraft({
                              ...handoffDraft,
                              title: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Owner
                        <select
                          value={handoffDraft.owner}
                          onChange={(e) =>
                            setHandoffDraft({
                              ...handoffDraft,
                              owner: e.target.value as "staff" | "client",
                            })
                          }
                        >
                          <option value="staff">Staff</option>
                          {handoffDraft.mode === "assisted" && (
                            <option value="client">
                              Client (Assisted GTM)
                            </option>
                          )}
                        </select>
                      </label>
                      <label>
                        Due date
                        <input
                          type="date"
                          value={handoffDraft.due}
                          onChange={(e) =>
                            setHandoffDraft({
                              ...handoffDraft,
                              due: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <label style={{ marginTop: "0.6rem" }}>
                      Operational handoff note (no internal margins/costs)
                      <textarea
                        rows={2}
                        value={handoffDraft.note}
                        onChange={(e) =>
                          setHandoffDraft({
                            ...handoffDraft,
                            note: e.target.value,
                          })
                        }
                      />
                    </label>
                    <div className="row" style={{ marginTop: "0.6rem" }}>
                      <button
                        type="submit"
                        className="primary"
                        disabled={activeBusy}
                      >
                        Create task in {handoffDraft.clientName}
                      </button>
                    </div>
                  </form>
                )}

                {summary.health.clients.length === 0 ? (
                  <p className="muted" style={{ marginTop: "0.75rem" }}>
                    No client workspaces exist yet. Convert an agency proposal
                    or onboard a client to track portfolio health.
                  </p>
                ) : (
                  <div className="gtm" style={{ marginTop: "0.85rem" }}>
                    {summary.health.clients.map((client) => (
                      <div
                        key={client.clientId}
                        className="panel"
                        style={{ background: "var(--bg)" }}
                      >
                        <div className="row justify-between">
                          <div className="row">
                            <strong>{client.clientName}</strong>
                            <span
                              className={`gtm-badge ${pillTone(client.band)}`}
                            >
                              {client.score}/100 ·{" "}
                              {client.band.replace("_", " ")}
                            </span>
                            <span className="gtm-badge subtle">
                              {client.mode} GTM
                            </span>
                            <span className="muted">
                              MRR {formatInr(client.mrrInr)}
                            </span>
                          </div>
                          <div className="muted">
                            SLA {client.subscores.sla}/20 · Activity{" "}
                            {client.subscores.activity}/20 · Satisfaction{" "}
                            {client.subscores.satisfaction}/20 · Renewal{" "}
                            {client.subscores.renewalBilling}/20 · Delivery{" "}
                            {client.subscores.delivery}/20
                          </div>
                        </div>

                        {client.evidence.length > 0 && (
                          <div
                            className="muted"
                            style={{ marginTop: "0.45rem" }}
                          >
                            {client.evidence.join(" · ")}
                          </div>
                        )}

                        {(client.risks.length > 0 ||
                          client.upsells.length > 0) && (
                          <div
                            className="gtm-table-wrap"
                            style={{ marginTop: "0.6rem" }}
                          >
                            <table>
                              <thead>
                                <tr>
                                  <th>Type</th>
                                  <th>Recommendation</th>
                                  <th>Reason</th>
                                  <th>Est. MRR Impact</th>
                                  <th>Handoff</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[...client.risks, ...client.upsells].map(
                                  (rec) => (
                                    <tr key={rec.id}>
                                      <td className="gtm-cell-nowrap">
                                        <span
                                          className={`gtm-badge ${pillTone(
                                            rec.type === "risk"
                                              ? rec.severity
                                              : "on_track",
                                          )}`}
                                        >
                                          {rec.type} ({rec.severity})
                                        </span>
                                      </td>
                                      <td className="gtm-cell-prose">
                                        <div style={{ fontWeight: 600 }}>
                                          {rec.title}
                                        </div>
                                        <div className="muted">
                                          {rec.suggestedAction}
                                        </div>
                                      </td>
                                      <td className="muted gtm-cell-prose">
                                        {rec.reason}
                                      </td>
                                      <td className="gtm-cell-num">
                                        {rec.estimatedMrrImpactInr !== null
                                          ? `${
                                              rec.estimatedMrrImpactInr >= 0
                                                ? "+"
                                                : ""
                                            }${formatInr(
                                              rec.estimatedMrrImpactInr,
                                            )}/mo`
                                          : "—"}
                                      </td>
                                      <td className="gtm-cell-nowrap">
                                        <div className="row">
                                          <button
                                            type="button"
                                            className="primary"
                                            disabled={activeBusy}
                                            onClick={() =>
                                              openHandoffDraft(client, rec)
                                            }
                                          >
                                            Hand off task
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              go(rec.targetSection)
                                            }
                                          >
                                            Open {rec.targetSection}
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  ),
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {summary.health.clients.length > 0 && (
                  <details style={{ marginTop: "0.9rem" }}>
                    <summary>
                      Log Admin-Only Client Satisfaction Check-in
                    </summary>
                    <form onSubmit={handleLogCheckin} className="gtm">
                      <div className="fields">
                        <label>
                          Client
                          <select
                            value={checkinClientId}
                            onChange={(e) => setCheckinClientId(e.target.value)}
                          >
                            {summary.health.clients.map((c) => (
                              <option key={c.clientId} value={c.clientId}>
                                {c.clientName}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Satisfaction score (1–5)
                          <select
                            value={checkinScore}
                            onChange={(e) => setCheckinScore(e.target.value)}
                          >
                            <option value="5">5 — Promoter / expanding</option>
                            <option value="4">4 — Satisfied</option>
                            <option value="3">3 — Neutral / watch</option>
                            <option value="2">2 — Friction / unhappy</option>
                            <option value="1">
                              1 — Escalation / churn risk
                            </option>
                          </select>
                        </label>
                      </div>
                      <label>
                        Check-in evidence note
                        <textarea
                          rows={2}
                          required
                          placeholder="Summary from QBR, founder call, or sponsor email..."
                          value={checkinNote}
                          onChange={(e) => setCheckinNote(e.target.value)}
                        />
                      </label>
                      <div className="row">
                        <button
                          type="submit"
                          className="primary"
                          disabled={activeBusy}
                        >
                          Save check-in
                        </button>
                      </div>
                    </form>
                  </details>
                )}
              </div>
            </>
          )}

          {/* TAB 4: CAPACITY & WHAT-IF PLANNER */}
          {tab === "capacity" && (
            <>
              <div className="panel">
                <h3>Team Workload & Delivery Capacity</h3>
                {summary.capacity.hiringTrigger && (
                  <div className="gtm-notice" style={{ marginTop: "0.6rem" }}>
                    {summary.capacity.hiringTrigger}
                  </div>
                )}
                <div className="fields" style={{ marginTop: "0.75rem" }}>
                  <div>
                    <div className="muted">Team Utilization</div>
                    <strong>
                      {formatPct(summary.capacity.teamUtilizationPct)}
                    </strong>
                    <div className="muted">
                      {summary.capacity.totalRequiredHours}h required /{" "}
                      {summary.capacity.totalCapacityHours}h capacity
                    </div>
                  </div>
                  <div>
                    <div className="muted">Safe Headroom (≤85% util)</div>
                    <strong>
                      +{summary.capacity.headroomManagedClients} Managed OR +
                      {summary.capacity.headroomAssistedClients} Assisted
                    </strong>
                    <div className="muted">
                      {summary.capacity.activeManagersCount} active manager(s)
                    </div>
                  </div>
                  <div>
                    <div className="muted">Unassigned Clients</div>
                    <strong>{summary.capacity.unassignedClientsCount}</strong>
                    <div className="muted">
                      Assign dedicated managers in client Delivery
                    </div>
                  </div>
                </div>

                <div
                  className="gtm-table-wrap"
                  style={{ marginTop: "0.75rem" }}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Manager</th>
                        <th>Clients (M / A)</th>
                        <th>Est. Monthly Hrs</th>
                        <th>Logged Hrs (30d)</th>
                        <th>Capacity Hrs</th>
                        <th>Utilization</th>
                        <th>Status</th>
                        <th>Open Tasks / Approvals</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.capacity.managers.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="muted">
                            No managers or portfolio clients yet.
                          </td>
                        </tr>
                      ) : (
                        summary.capacity.managers.map((m) => (
                          <tr key={m.managerId}>
                            <td className="gtm-cell-label">{m.label}</td>
                            <td className="gtm-cell-num">
                              {m.assignedClientCount} ({m.managedClientShare} /{" "}
                              {m.assistedClientShare})
                            </td>
                            <td className="gtm-cell-num">
                              {m.estimatedMonthlyHours}h
                            </td>
                            <td className="gtm-cell-num">
                              {m.loggedHours30d}h
                            </td>
                            <td className="gtm-cell-num">
                              {m.capacityHours !== null
                                ? `${m.capacityHours}h`
                                : "—"}
                            </td>
                            <td className="gtm-cell-num">
                              {formatPct(m.utilizationPct)}
                            </td>
                            <td className="gtm-cell-nowrap">
                              <span
                                className={`gtm-badge ${pillTone(m.status)}`}
                              >
                                {m.status}
                              </span>
                            </td>
                            <td className="gtm-cell-num">
                              {m.openTasksCount} / {m.pendingApprovalsCount}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="panel">
                <h3>What-If Staffing & Cost Planner</h3>
                <p className="muted" style={{ marginBottom: "0.75rem" }}>
                  Model adding Managed/Assisted clients and delivery managers
                  against your live portfolio baseline. Projections never write
                  fake clients or billing items.
                </p>
                <form onSubmit={handleSimulatePlan} className="gtm">
                  <div className="fields">
                    <label>
                      Add Managed GTM clients
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={simDeltaManaged}
                        onChange={(e) => setSimDeltaManaged(e.target.value)}
                      />
                    </label>
                    <label>
                      Add Assisted GTM clients
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={simDeltaAssisted}
                        onChange={(e) => setSimDeltaAssisted(e.target.value)}
                      />
                    </label>
                    <label>
                      Add / remove managers
                      <input
                        type="number"
                        min={-20}
                        max={50}
                        value={simDeltaManagers}
                        onChange={(e) => setSimDeltaManagers(e.target.value)}
                      />
                    </label>
                    <label>
                      Managed retainer (INR/mo)
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={simManagedRetainer}
                        onChange={(e) => setSimManagedRetainer(e.target.value)}
                      />
                    </label>
                    <label>
                      Assisted retainer (INR/mo)
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={simAssistedRetainer}
                        onChange={(e) => setSimAssistedRetainer(e.target.value)}
                      />
                    </label>
                    <label>
                      Manager salary (INR/mo)
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        value={simManagerSalary}
                        onChange={(e) => setSimManagerSalary(e.target.value)}
                      />
                    </label>
                    <label>
                      Fixed overhead delta (INR/mo)
                      <input
                        type="number"
                        step={5000}
                        value={simOverheadDelta}
                        onChange={(e) => setSimOverheadDelta(e.target.value)}
                      />
                    </label>
                    <label>
                      AI & tools per client (INR/mo)
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={simToolCost}
                        onChange={(e) => setSimToolCost(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={activeBusy}
                    >
                      Run What-If Simulation
                    </button>
                  </div>
                </form>

                {simulation && (
                  <div
                    className="fields"
                    style={{
                      marginTop: "0.9rem",
                      paddingTop: "0.9rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <div>
                      <div className="muted">Projected MRR / ARR</div>
                      <strong>
                        {formatInr(simulation.projected.mrrInr)} /{" "}
                        {formatInr(simulation.projected.arrInr)}
                      </strong>
                      <div className="muted">
                        +{formatInr(simulation.projected.incrementalMrrInr)}/mo
                        new MRR · {simulation.projected.totalClients} client(s)
                      </div>
                    </div>
                    <div>
                      <div className="muted">Projected Utilization</div>
                      <strong>
                        {formatPct(simulation.projected.utilizationPct)}
                      </strong>
                      <div className="muted">
                        {simulation.projected.requiredHours}h /{" "}
                        {simulation.projected.capacityHours}h ·{" "}
                        {simulation.projected.recommendedAdditionalHires > 0
                          ? `Hire +${simulation.projected.recommendedAdditionalHires} manager(s) for ≤85%`
                          : "Within safe capacity"}
                      </div>
                    </div>
                    <div>
                      <div className="muted">Projected Monthly Cost</div>
                      <strong>
                        {formatInr(simulation.projected.totalOperatingCostInr)}
                      </strong>
                      <div className="muted">
                        Payroll {formatInr(simulation.projected.payrollCostInr)}{" "}
                        · Tools {formatInr(simulation.projected.aiToolCostInr)}{" "}
                        · Overhead{" "}
                        {formatInr(simulation.projected.fixedOverheadInr)}
                      </div>
                    </div>
                    <div>
                      <div className="muted">Projected Operating Profit</div>
                      <div className="row">
                        <strong>
                          {formatInr(simulation.projected.operatingProfitInr)} (
                          {formatPct(simulation.projected.operatingMarginPct)})
                        </strong>
                        <span
                          className={`gtm-badge ${pillTone(
                            simulation.projected.marginStatus,
                          )}`}
                        >
                          {simulation.projected.marginStatus.replace("_", " ")}
                        </span>
                      </div>
                      <div className="muted">
                        Floor {summary.assumptions.floorGrossMarginPct}% ·
                        Target {summary.assumptions.targetGrossMarginPct}%
                        {simulation.projected
                          .breakEvenNewClientsAtAvgRetainer !== null &&
                        simulation.projected.breakEvenNewClientsAtAvgRetainer >
                          0
                          ? ` · Needs +${simulation.projected.breakEvenNewClientsAtAvgRetainer} client(s) to break even`
                          : ""}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="panel">
                <details>
                  <summary>
                    Edit Agency Capacity, Cost, Margin & SLA Assumptions (shared
                    with Pricing)
                  </summary>
                  {assumptionsForm && (
                    <form onSubmit={handleSaveAssumptions} className="gtm">
                      <div className="fields">
                        <label>
                          Manager capacity (hours / month)
                          <input
                            type="number"
                            min={40}
                            max={240}
                            value={assumptionsForm.managerMonthlyCapacityHours}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                managerMonthlyCapacityHours: toInt(
                                  e.target.value,
                                  140,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Managed GTM hours / client / month
                          <input
                            type="number"
                            min={2}
                            max={160}
                            value={assumptionsForm.managedHoursPerClient}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                managedHoursPerClient: toNum(
                                  e.target.value,
                                  32,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Assisted GTM hours / client / month
                          <input
                            type="number"
                            min={2}
                            max={160}
                            value={assumptionsForm.assistedHoursPerClient}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                assistedHoursPerClient: toNum(
                                  e.target.value,
                                  16,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Manager monthly salary (INR)
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={assumptionsForm.managerMonthlySalaryInr}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                managerMonthlySalaryInr: toInt(
                                  e.target.value,
                                  80000,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Agency fixed overhead (INR / month)
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={assumptionsForm.agencyFixedOverheadInr}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                agencyFixedOverheadInr: toInt(
                                  e.target.value,
                                  40000,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          AI & tool cost / client (INR / month)
                          <input
                            type="number"
                            min={0}
                            step={500}
                            value={assumptionsForm.aiToolCostPerClientInr}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                aiToolCostPerClientInr: toInt(
                                  e.target.value,
                                  4500,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Default Managed retainer (INR)
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={assumptionsForm.managedRetainerDefaultInr}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                managedRetainerDefaultInr: toInt(
                                  e.target.value,
                                  60000,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Default Assisted retainer (INR)
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={assumptionsForm.assistedRetainerDefaultInr}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                assistedRetainerDefaultInr: toInt(
                                  e.target.value,
                                  35000,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Floor gross margin (%)
                          <input
                            type="number"
                            min={0}
                            max={95}
                            value={assumptionsForm.floorGrossMarginPct}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                floorGrossMarginPct: toNum(e.target.value, 35),
                              })
                            }
                          />
                        </label>
                        <label>
                          Target gross margin (%)
                          <input
                            type="number"
                            min={0}
                            max={95}
                            value={assumptionsForm.targetGrossMarginPct}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                targetGrossMarginPct: toNum(e.target.value, 50),
                              })
                            }
                          />
                        </label>
                        <label>
                          USD to INR rate
                          <input
                            type="number"
                            min={1}
                            max={500}
                            step={0.5}
                            value={assumptionsForm.usdToInrRate}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                usdToInrRate: toNum(e.target.value, 84),
                              })
                            }
                          />
                        </label>
                        <label>
                          Assumed client lifetime (months, LTV fallback)
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={assumptionsForm.avgClientLifetimeMonths}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                avgClientLifetimeMonths: toNum(
                                  e.target.value,
                                  9,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Approval SLA threshold (days)
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={assumptionsForm.approvalSlaDays}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                approvalSlaDays: toInt(e.target.value, 3),
                              })
                            }
                          />
                        </label>
                        <label>
                          Inbound reply SLA threshold (days)
                          <input
                            type="number"
                            min={1}
                            max={14}
                            value={assumptionsForm.replySlaDays}
                            onChange={(e) =>
                              setAssumptionsForm({
                                ...assumptionsForm,
                                replySlaDays: toInt(e.target.value, 2),
                              })
                            }
                          />
                        </label>
                      </div>
                      <div className="row">
                        <button
                          type="submit"
                          className="primary"
                          disabled={activeBusy}
                        >
                          Save assumptions
                        </button>
                        <button
                          type="button"
                          disabled={activeBusy}
                          onClick={() => void handleResetAssumptions()}
                        >
                          Reset defaults
                        </button>
                      </div>
                    </form>
                  )}
                </details>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
