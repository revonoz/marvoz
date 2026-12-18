"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "@/lib/gtm/model";
import {
  DIMENSION_LABELS,
  HEALTH_DIMENSION_KEYS,
  type AccountabilityParty,
  type CompetitorThreat,
  type DimensionStatus,
  type HealthBand,
  type HealthDimensionKey,
  type PlanOwner,
  type PlanStatus,
  type Severity,
  type SignalCategory,
  type StepStatus,
} from "@/lib/gtm/rescueShared";
import type { DealRescueReport, RescueSummaryPayload } from "@/lib/gtm/rescue";

type WorkspaceTab = "health" | "plan" | "accountability" | "outcomes";
type PortfolioFilter = "all" | "risk" | "overdue" | "planned";

const BAND_META: Record<
  HealthBand,
  { label: string; bg: string; fg: string; border: string }
> = {
  critical: {
    label: "Critical",
    bg: "#FEF2F2",
    fg: "#991B1B",
    border: "#FECACA",
  },
  at_risk: {
    label: "At Risk",
    bg: "#FFF7ED",
    fg: "#9A3412",
    border: "#FED7AA",
  },
  watch: {
    label: "Watch",
    bg: "#FEFCE8",
    fg: "#854D0E",
    border: "#FEF08A",
  },
  healthy: {
    label: "Healthy",
    bg: "#ECFDF5",
    fg: "#065F46",
    border: "#A7F3D0",
  },
  closed: {
    label: "Closed",
    bg: "#F3F4F6",
    fg: "#374151",
    border: "#E5E7EB",
  },
};

const DIM_STATUS_META: Record<
  DimensionStatus,
  { label: string; bg: string; fg: string }
> = {
  verified: { label: "Verified", bg: "#ECFDF5", fg: "#065F46" },
  partial: { label: "Partial", bg: "#FEFCE8", fg: "#854D0E" },
  gap: { label: "Gap / Risk", bg: "#FEF2F2", fg: "#991B1B" },
  unknown: { label: "No Evidence", bg: "#F3F4F6", fg: "#4B5563" },
};

const OWNER_LABELS: Record<PlanOwner, string> = {
  marvoz: "Marvoz",
  client: "Client",
  buyer: "Buyer",
  joint: "Joint",
};

const PARTY_LABELS: Record<AccountabilityParty, string> = {
  marvoz: "Marvoz",
  client: "Client",
  buyer: "Buyer",
};

function pillStyle(bg: string, fg: string, border?: string) {
  return {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 8px",
    borderRadius: "999px",
    fontSize: "0.72rem",
    fontWeight: 600,
    background: bg,
    color: fg,
    border: border ? `1px solid ${border}` : undefined,
    whiteSpace: "nowrap" as const,
  };
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function shortDate(iso: string): string {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

function isRescueSummary(value: unknown): value is RescueSummaryPayload {
  return Boolean(
    value &&
    typeof value === "object" &&
    Array.isArray((value as RescueSummaryPayload).deals) &&
    (value as RescueSummaryPayload).portfolio,
  );
}

export default function RescuePanel({
  campaign,
  role,
  service,
  busy,
  run,
  go,
}: PanelProps) {
  const [summary, setSummary] = useState<RescueSummaryPayload | null>(null);
  const [loadingInit, setLoadingInit] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [filter, setFilter] = useState<PortfolioFilter>("all");
  const [selectedDealId, setSelectedDealId] = useState<string>("");
  const [tab, setTab] = useState<WorkspaceTab>("health");

  // Deal next step form
  const [nextStepText, setNextStepText] = useState("");
  const [nextStepDue, setNextStepDue] = useState("");
  const [nextStepOutcome, setNextStepOutcome] = useState("");
  const [nextStepLogAct, setNextStepLogAct] = useState(true);

  // Dimension assessment form
  const [assessDimKey, setAssessDimKey] =
    useState<HealthDimensionKey>("requirement");
  const [assessDimStatus, setAssessDimStatus] =
    useState<DimensionStatus>("verified");
  const [assessDimNote, setAssessDimNote] = useState("");

  // Competitor & recovery notes
  const [compName, setCompName] = useState("");
  const [compThreat, setCompThreat] = useState<CompetitorThreat>("unknown");
  const [compAdvantage, setCompAdvantage] = useState("");
  const [recoveryNotes, setRecoveryNotes] = useState("");

  // Manual warning signal form
  const [warnCategory, setWarnCategory] = useState<SignalCategory>("objection");
  const [warnSeverity, setWarnSeverity] = useState<Severity>("high");
  const [warnTitle, setWarnTitle] = useState("");
  const [warnDetail, setWarnDetail] = useState("");

  // Plan generation & step add form
  const [planCloseDate, setPlanCloseDate] = useState("");
  const [planIncludeGaps, setPlanIncludeGaps] = useState(true);
  const [newStepTitle, setNewStepTitle] = useState("");
  const [newStepStage, setNewStepStage] = useState("");
  const [newStepOwner, setNewStepOwner] = useState<PlanOwner>("marvoz");
  const [newStepOwnerLabel, setNewStepOwnerLabel] = useState("");
  const [newStepDue, setNewStepDue] = useState("");
  const [newStepShared, setNewStepShared] = useState(true);
  const [syncNextStepOnToggle, setSyncNextStepOnToggle] = useState(false);

  // Blocker form
  const [blkTitle, setBlkTitle] = useState("");
  const [blkParty, setBlkParty] = useState<AccountabilityParty>("buyer");
  const [blkNamedOwner, setBlkNamedOwner] = useState("");
  const [blkSeverity, setBlkSeverity] = useState<Severity>("high");
  const [blkDue, setBlkDue] = useState("");
  const [blkStepId, setBlkStepId] = useState("");
  const [blkResolutionDrafts, setBlkResolutionDrafts] = useState<
    Record<string, string>
  >({});

  // Task form
  const [taskTitle, setTaskTitle] = useState("");
  const [taskOwner, setTaskOwner] = useState<"staff" | "client">("staff");
  const [taskDue, setTaskDue] = useState("");
  const [taskNote, setTaskNote] = useState("");
  const [taskStepId, setTaskStepId] = useState("");
  const [taskBlockerId, setTaskBlockerId] = useState("");
  const [taskOutcomeDrafts, setTaskOutcomeDrafts] = useState<
    Record<string, string>
  >({});

  const loadedClientRef = useRef<string>("");

  const loadSummary = useCallback(async () => {
    setLoadingInit(true);
    try {
      const res = await run("summary", {});
      if (isRescueSummary(res)) {
        setSummary(res);
        setSelectedDealId((prev) =>
          res.deals.some((d) => d.dealId === prev)
            ? prev
            : (res.deals[0]?.dealId ?? ""),
        );
      }
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not load deal rescue data.",
      });
    } finally {
      setLoadingInit(false);
    }
  }, [run]);

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    setSummary(null);
    setSelectedDealId("");
    setNotice(null);
    void loadSummary();
  }, [campaign.id, loadSummary]);

  const act = useCallback(
    async (
      action: string,
      payload: unknown,
      successText?: string,
    ): Promise<Record<string, unknown> | null> => {
      setNotice(null);
      try {
        const res = (await run(action, payload)) as Record<
          string,
          unknown
        > | null;
        if (res && isRescueSummary(res.summary)) {
          const nextSummary = res.summary;
          setSummary(nextSummary);
          setSelectedDealId((prev) =>
            nextSummary.deals.some((d) => d.dealId === prev)
              ? prev
              : (nextSummary.deals[0]?.dealId ?? ""),
          );
        }
        if (successText) setNotice({ kind: "ok", text: successText });
        return res;
      } catch (err) {
        setNotice({
          kind: "err",
          text:
            err instanceof Error
              ? err.message
              : "Action could not be completed.",
        });
        return null;
      }
    },
    [run],
  );

  const deals = summary?.deals ?? [];
  const filteredDeals = useMemo(() => {
    if (filter === "risk") {
      return deals.filter((d) => d.band === "critical" || d.band === "at_risk");
    }
    if (filter === "overdue") {
      return deals.filter((d) => d.sla.totalOverdue > 0);
    }
    if (filter === "planned") {
      return deals.filter((d) => d.mutualPlan !== null);
    }
    return deals;
  }, [deals, filter]);

  const selectedDeal: DealRescueReport | null = useMemo(
    () =>
      deals.find((d) => d.dealId === selectedDealId) ??
      filteredDeals[0] ??
      deals[0] ??
      null,
    [deals, filteredDeals, selectedDealId],
  );

  // Sync deal-bound input defaults when switching selected deal
  const syncedDealIdRef = useRef<string>("");
  useEffect(() => {
    if (!selectedDeal) return;
    if (syncedDealIdRef.current === selectedDeal.dealId) return;
    syncedDealIdRef.current = selectedDeal.dealId;
    setNextStepText(selectedDeal.nextStep);
    setNextStepDue(selectedDeal.due);
    setNextStepOutcome("");
    setCompName(selectedDeal.competitor.name);
    setCompThreat(selectedDeal.competitor.threat);
    setCompAdvantage(selectedDeal.competitor.advantage);
    setRecoveryNotes(selectedDeal.recoveryNotes);
    setPlanCloseDate(selectedDeal.mutualPlan?.due || selectedDeal.due || "");
    const firstDim = selectedDeal.dimensions[0];
    if (firstDim) {
      setAssessDimKey(firstDim.key);
      setAssessDimStatus(firstDim.operatorStatus ?? firstDim.status);
      setAssessDimNote(firstDim.operatorNote ?? "");
    }
    if (service.mode !== "assisted") {
      setTaskOwner("staff");
    }
  }, [selectedDeal, service.mode]);

  const assistedMode = (summary?.serviceMode ?? service.mode) === "assisted";
  const dna = summary?.approvedDna;
  const portfolio = summary?.portfolio;

  function selectDimensionForEdit(
    deal: DealRescueReport,
    key: HealthDimensionKey,
  ) {
    setAssessDimKey(key);
    const dim = deal.dimensions.find((d) => d.key === key);
    if (dim) {
      setAssessDimStatus(dim.operatorStatus ?? dim.status);
      setAssessDimNote(dim.operatorNote ?? "");
    }
  }

  async function handleSaveNextStep(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal || !nextStepText.trim()) return;
    await act(
      "update_deal_next_step",
      {
        dealId: selectedDeal.dealId,
        nextStep: nextStepText.trim(),
        due: nextStepDue,
        logActivity: nextStepLogAct,
        outcomeNote: nextStepOutcome.trim(),
      },
      "Updated actual deal next step.",
    );
    setNextStepOutcome("");
  }

  async function handleSaveDimension(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal) return;
    await act(
      "assess_deal",
      {
        dealId: selectedDeal.dealId,
        dimensions: {
          [assessDimKey]: {
            status: assessDimStatus,
            note: assessDimNote.trim(),
          },
        },
      },
      `Saved assessment for ${DIMENSION_LABELS[assessDimKey]}.`,
    );
  }

  async function handleSaveCompetitorAndNotes(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal) return;
    await act(
      "assess_deal",
      {
        dealId: selectedDeal.dealId,
        competitor: {
          name: compName.trim(),
          threat: compThreat,
          advantage: compAdvantage.trim(),
        },
        recoveryNotes: recoveryNotes.trim(),
      },
      "Saved competitive intel and recovery rationale.",
    );
  }

  async function handleAddWarning(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal || !warnTitle.trim()) return;
    const res = await act(
      "assess_deal",
      {
        dealId: selectedDeal.dealId,
        warningNote: {
          category: warnCategory,
          severity: warnSeverity,
          title: warnTitle.trim(),
          detail: warnDetail.trim(),
        },
      },
      "Recorded warning signal on deal.",
    );
    if (res) {
      setWarnTitle("");
      setWarnDetail("");
    }
  }

  async function handleGeneratePlan(overwrite = false) {
    if (!selectedDeal) return;
    await act(
      "plan_generate",
      {
        dealId: selectedDeal.dealId,
        targetCloseDate: planCloseDate || selectedDeal.due || "",
        includeGapSteps: planIncludeGaps,
        overwrite,
      },
      overwrite
        ? "Rebuilt mutual action plan."
        : "Generated adaptive mutual action plan.",
    );
  }

  async function handleAddStep(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal?.mutualPlan || !newStepTitle.trim()) return;
    const plan = selectedDeal.mutualPlan;
    const existingSteps = plan.steps.map((s) => ({
      id: s.id,
      title: s.title,
      stage: s.stage,
      owner: s.owner,
      ownerLabel: s.ownerLabel,
      due: s.due,
      done: s.done,
      status: s.status,
      shared: s.shared,
      blocker: s.blocker,
      taskId: s.taskId,
    }));
    const res = await act(
      "plan_save",
      {
        id: plan.id,
        dealId: selectedDeal.dealId,
        title: plan.title,
        status: plan.status,
        due: plan.due,
        summary: plan.summary,
        steps: [
          ...existingSteps,
          {
            title: newStepTitle.trim(),
            stage: newStepStage.trim() || dna?.stages[0] || "Execution",
            owner: newStepOwner,
            ownerLabel: newStepOwnerLabel.trim(),
            due: newStepDue,
            done: false,
            status: "pending" as StepStatus,
            shared: newStepShared,
            blocker: "",
            taskId: "",
          },
        ],
      },
      "Added milestone to mutual action plan.",
    );
    if (res) {
      setNewStepTitle("");
      setNewStepOwnerLabel("");
      setNewStepDue("");
    }
  }

  async function handlePlanStatusChange(nextStatus: PlanStatus) {
    if (!selectedDeal?.mutualPlan) return;
    const plan = selectedDeal.mutualPlan;
    await act(
      "plan_save",
      {
        id: plan.id,
        dealId: selectedDeal.dealId,
        title: plan.title,
        status: nextStatus,
        due: plan.due,
        summary: plan.summary,
        steps: plan.steps.map((s) => ({
          id: s.id,
          title: s.title,
          stage: s.stage,
          owner: s.owner,
          ownerLabel: s.ownerLabel,
          due: s.due,
          done: s.done,
          status: s.status,
          shared: s.shared,
          blocker: s.blocker,
          taskId: s.taskId,
        })),
      },
      `Plan status updated to ${nextStatus}.`,
    );
  }

  async function handleAddBlocker(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal || !blkTitle.trim() || !blkNamedOwner.trim()) return;
    const res = await act(
      "blocker_save",
      {
        dealId: selectedDeal.dealId,
        title: blkTitle.trim(),
        party: blkParty,
        namedOwner: blkNamedOwner.trim(),
        severity: blkSeverity,
        status: "open",
        due: blkDue,
        resolution: "",
        stepId: blkStepId,
        taskId: "",
      },
      "Recorded named blocker.",
    );
    if (res) {
      setBlkTitle("");
      setBlkNamedOwner("");
      setBlkDue("");
      setBlkStepId("");
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDeal || !taskTitle.trim() || !taskNote.trim()) return;
    const safeOwner: "staff" | "client" =
      taskOwner === "client" && assistedMode ? "client" : "staff";
    const res = await act(
      "task_create",
      {
        dealId: selectedDeal.dealId,
        title: taskTitle.trim(),
        owner: safeOwner,
        due: taskDue,
        note: taskNote.trim(),
        mutualPlanId: selectedDeal.mutualPlan?.id || "",
        stepId: taskStepId,
        blockerId: taskBlockerId,
      },
      `Created ${safeOwner === "client" ? "client" : "Marvoz staff"} task.`,
    );
    if (res) {
      setTaskTitle("");
      setTaskDue("");
      setTaskNote("");
      setTaskStepId("");
      setTaskBlockerId("");
    }
  }

  return (
    <div className="gtm">
      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          className="panel"
          style={{
            borderColor: notice.kind === "err" ? "#FCA5A5" : "#A7F3D0",
            background: notice.kind === "err" ? "#FEF2F2" : "#ECFDF5",
            color: notice.kind === "err" ? "#991B1B" : "#065F46",
            padding: "10px 14px",
          }}
        >
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Portfolio KPI & Deal Selector */}
      <section className="panel">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}
        >
          <div className="row">
            <span style={pillStyle("#ECEAE3", "#143D32")}>
              Mode: {assistedMode ? "Assisted GTM" : "Managed GTM"}
            </span>
            <span style={pillStyle("#F3F4F6", "#374151")}>
              Active Deals: {portfolio?.activeDeals ?? 0}
            </span>
            <span
              style={pillStyle(
                (portfolio?.criticalCount ?? 0) +
                  (portfolio?.atRiskCount ?? 0) >
                  0
                  ? "#FEF2F2"
                  : "#ECFDF5",
                (portfolio?.criticalCount ?? 0) +
                  (portfolio?.atRiskCount ?? 0) >
                  0
                  ? "#991B1B"
                  : "#065F46",
              )}
            >
              At Risk / Critical:{" "}
              {(portfolio?.criticalCount ?? 0) + (portfolio?.atRiskCount ?? 0)}
            </span>
            <span style={pillStyle("#F3F4F6", "#374151")}>
              Mutual Plans: {portfolio?.plansCount ?? 0} (Rooms:{" "}
              {portfolio?.sharedInRoomsCount ?? 0})
            </span>
            <span
              style={pillStyle(
                (portfolio?.overdueSlaTotal ?? 0) > 0 ? "#FFF7ED" : "#ECFDF5",
                (portfolio?.overdueSlaTotal ?? 0) > 0 ? "#9A3412" : "#065F46",
              )}
            >
              Overdue SLAs: {portfolio?.overdueSlaTotal ?? 0} (M:
              {portfolio?.marvozOverdue ?? 0} · C:
              {portfolio?.clientOverdue ?? 0} · B:{portfolio?.buyerOverdue ?? 0}
              )
            </span>
            <span style={pillStyle("#F3F4F6", "#374151")}>
              Outcomes: {portfolio?.outcomesRecordedCount ?? 0}
            </span>
          </div>
          <div className="row">
            <button
              type="button"
              onClick={() => void loadSummary()}
              disabled={busy || loadingInit}
            >
              {loadingInit ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={() => go("rooms")}>
              Buyer Rooms
            </button>
            <button type="button" onClick={() => go("sales")}>
              Sales Deals
            </button>
          </div>
        </div>

        <div className="row" style={{ marginBottom: "0.75rem" }}>
          {(
            [
              ["all", `All (${deals.length})`],
              [
                "risk",
                `Critical & At Risk (${deals.filter((d) => d.band === "critical" || d.band === "at_risk").length})`,
              ],
              [
                "overdue",
                `Overdue SLA (${deals.filter((d) => d.sla.totalOverdue > 0).length})`,
              ],
              [
                "planned",
                `With Mutual Plan (${deals.filter((d) => d.mutualPlan !== null).length})`,
              ],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {loadingInit && !summary ? (
          <p className="muted">Evaluating active deals and SLA timelines…</p>
        ) : deals.length === 0 ? (
          <div style={{ padding: "0.75rem 0" }}>
            <p className="muted" style={{ marginBottom: "0.65rem" }}>
              No deals recorded for this client yet. Create a qualified deal in
              Sales to track deal health, warning signals, mutual action plans,
              and overdue SLAs.
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => go("sales")}
            >
              Open Sales to Create Deal
            </button>
          </div>
        ) : filteredDeals.length === 0 ? (
          <p className="muted">No deals match the current filter.</p>
        ) : (
          <div className="gtm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Deal &amp; Account</th>
                  <th>Stage</th>
                  <th>Health (Est.)</th>
                  <th>Signals (A/O/P)</th>
                  <th>Mutual Plan &amp; Room</th>
                  <th>Overdue SLA</th>
                  <th>Current Next Step</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredDeals.map((d) => {
                  const bm = BAND_META[d.band];
                  const isSelected = selectedDeal?.dealId === d.dealId;
                  const publishedRooms = d.rooms.filter(
                    (r) => r.status === "published",
                  ).length;
                  return (
                    <tr
                      key={d.dealId}
                      style={isSelected ? { background: "#F0F5F2" } : undefined}
                    >
                      <td>
                        <strong>{d.title}</strong>
                        <div className="muted">
                          {d.company}
                          {d.value > 0 ? ` · ${formatInr(d.value)}` : ""}
                        </div>
                      </td>
                      <td>
                        <span style={pillStyle("#ECEAE3", "#181C1B")}>
                          {d.stage}
                        </span>
                        <div className="muted">Due: {shortDate(d.due)}</div>
                      </td>
                      <td>
                        <span style={pillStyle(bm.bg, bm.fg, bm.border)}>
                          {bm.label} · {d.healthScore}/100
                        </span>
                        <div className="muted">{d.coveragePct}% evidence</div>
                      </td>
                      <td>
                        <span>
                          {d.signalCounts.activity} / {d.signalCounts.objection}{" "}
                          / {d.signalCounts.postponement}
                        </span>
                        <div className="muted">
                          {d.signalCounts.total} total
                        </div>
                      </td>
                      <td>
                        {d.mutualPlan ? (
                          <>
                            <span>
                              {d.mutualPlan.completedSteps}/
                              {d.mutualPlan.totalSteps} done (
                              {d.mutualPlan.status})
                            </span>
                            <div className="muted">
                              {publishedRooms > 0
                                ? `Shared in ${publishedRooms} room(s)`
                                : `${d.mutualPlan.sharedSteps} room-ready step(s)`}
                            </div>
                          </>
                        ) : (
                          <span className="muted">No plan yet</span>
                        )}
                      </td>
                      <td>
                        {d.sla.totalOverdue > 0 ? (
                          <span style={pillStyle("#FEF2F2", "#991B1B")}>
                            {d.sla.totalOverdue} overdue
                          </span>
                        ) : (
                          <span className="muted">On track</span>
                        )}
                      </td>
                      <td style={{ maxWidth: "240px" }}>
                        {d.nextStep ? (
                          <span>{d.nextStep}</span>
                        ) : (
                          <span className="muted">Not set</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={isSelected ? "primary" : undefined}
                          onClick={() => setSelectedDealId(d.dealId)}
                        >
                          {isSelected ? "Inspecting" : "Inspect"}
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

      {/* Selected Deal Workspace */}
      {selectedDeal && (
        <section className="panel">
          <div
            className="row"
            style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}
          >
            <div>
              <h3>
                {selectedDeal.title}{" "}
                <span className="muted" style={{ fontWeight: 400 }}>
                  · {selectedDeal.company}
                </span>
              </h3>
              <p className="muted">
                Stage: <strong>{selectedDeal.stage}</strong> · Close target:{" "}
                <strong>{shortDate(selectedDeal.due)}</strong> ·{" "}
                <span
                  style={pillStyle(
                    BAND_META[selectedDeal.band].bg,
                    BAND_META[selectedDeal.band].fg,
                    BAND_META[selectedDeal.band].border,
                  )}
                >
                  {BAND_META[selectedDeal.band].label}{" "}
                  {selectedDeal.healthScore}/100 (est.,{" "}
                  {selectedDeal.coveragePct}% evidence)
                </span>
              </p>
            </div>
            <div className="row">
              {(
                [
                  ["health", "Health & Recovery"],
                  [
                    "plan",
                    `Mutual Plan (${selectedDeal.mutualPlan ? `${selectedDeal.mutualPlan.completedSteps}/${selectedDeal.mutualPlan.totalSteps}` : "0"})`,
                  ],
                  [
                    "accountability",
                    `Accountability & SLA (${selectedDeal.sla.totalOverdue})`,
                  ],
                  [
                    "outcomes",
                    `Outcomes (${selectedDeal.outcomes.taskOutcomes.length + selectedDeal.outcomes.buyerUpdates.length + selectedDeal.outcomes.resolvedBlockers.length})`,
                  ],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* ================================================================= */}
          {/* TAB 1: HEALTH & REASONED RECOVERY                                 */}
          {/* ================================================================= */}
          {tab === "health" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              {/* Reasoned Recovery Summary + Update Actual Deal Next Step */}
              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "12px",
                  padding: "14px",
                  background: "var(--bg)",
                }}
              >
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: "0.5rem",
                  }}
                >
                  <strong>{selectedDeal.recoverySummary.headline}</strong>
                  <div className="row">
                    {role === "admin" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            "recovery_synthesize",
                            { dealId: selectedDeal.dealId, useAi: true },
                            "Generated AI recovery brief.",
                          )
                        }
                      >
                        Synthesize AI Brief
                      </button>
                    )}
                    {!selectedDeal.mutualPlan && (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => {
                          setTab("plan");
                          void handleGeneratePlan(false);
                        }}
                      >
                        Generate Mutual Plan
                      </button>
                    )}
                  </div>
                </div>

                <div className="fields" style={{ marginTop: "0.5rem" }}>
                  <div>
                    <div className="muted" style={{ fontWeight: 600 }}>
                      Top Risk Drivers
                    </div>
                    {selectedDeal.recoverySummary.topRisks.length === 0 ? (
                      <p className="muted">No active risk drivers flagged.</p>
                    ) : (
                      <ul style={{ margin: "0.35rem 0 0 1.1rem", padding: 0 }}>
                        {selectedDeal.recoverySummary.topRisks.map((r, idx) => (
                          <li key={idx} style={{ marginBottom: "0.25rem" }}>
                            {r}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <div className="muted" style={{ fontWeight: 600 }}>
                      Reasoned Recovery Moves
                    </div>
                    <ul style={{ margin: "0.35rem 0 0 1.1rem", padding: 0 }}>
                      {selectedDeal.recoverySummary.recommendedNextSteps.map(
                        (step, idx) => (
                          <li key={idx} style={{ marginBottom: "0.35rem" }}>
                            <span>{step}</span>{" "}
                            <button
                              type="button"
                              style={{
                                padding: "2px 8px",
                                fontSize: "0.72rem",
                              }}
                              onClick={() =>
                                setNextStepText(step.slice(0, 480))
                              }
                            >
                              Use as Next Step
                            </button>
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                </div>

                {selectedDeal.recoverySummary.aiBrief && (
                  <div
                    style={{
                      marginTop: "0.75rem",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div className="muted" style={{ marginBottom: "0.35rem" }}>
                      AI Recovery Brief (
                      {selectedDeal.recoverySummary.aiModel || "Gemini"} ·{" "}
                      {shortDate(selectedDeal.recoverySummary.aiGeneratedAt)})
                    </div>
                    <div style={{ whiteSpace: "pre-wrap" }}>
                      {selectedDeal.recoverySummary.aiBrief}
                    </div>
                  </div>
                )}

                {/* Update Actual Deal Next Step */}
                <form
                  onSubmit={handleSaveNextStep}
                  style={{
                    marginTop: "0.85rem",
                    paddingTop: "0.85rem",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div className="fields">
                    <label>
                      Actual Deal Next Step (updates Sales CRM deal)
                      <input
                        type="text"
                        value={nextStepText}
                        onChange={(e) => setNextStepText(e.target.value)}
                        placeholder="e.g., Confirm technical sign-off with VP Ops on Friday"
                        required
                      />
                    </label>
                    <label>
                      Target Close Date
                      <input
                        type="date"
                        value={nextStepDue}
                        onChange={(e) => setNextStepDue(e.target.value)}
                      />
                    </label>
                    <label>
                      Outcome / Rationale Note (optional)
                      <input
                        type="text"
                        value={nextStepOutcome}
                        onChange={(e) => setNextStepOutcome(e.target.value)}
                        placeholder="Logged to deal activity history"
                      />
                    </label>
                  </div>
                  <div
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      marginTop: "0.6rem",
                    }}
                  >
                    <label
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      <input
                        type="checkbox"
                        checked={nextStepLogAct}
                        onChange={(e) => setNextStepLogAct(e.target.checked)}
                      />
                      Log recovery activity on deal timeline
                    </label>
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !nextStepText.trim()}
                    >
                      Save Deal Next Step
                    </button>
                  </div>
                </form>
              </div>

              {/* Warning Signals: Activity, Objection, Postponement */}
              <div>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: "0.5rem",
                  }}
                >
                  <h3>Warning Signals ({selectedDeal.signalCounts.total})</h3>
                  <div className="row">
                    <span style={pillStyle("#F3F4F6", "#374151")}>
                      Activity: {selectedDeal.signalCounts.activity}
                    </span>
                    <span style={pillStyle("#FEF2F2", "#991B1B")}>
                      Objection: {selectedDeal.signalCounts.objection}
                    </span>
                    <span style={pillStyle("#FFF7ED", "#9A3412")}>
                      Postponement: {selectedDeal.signalCounts.postponement}
                    </span>
                  </div>
                </div>

                {selectedDeal.signals.length === 0 ? (
                  <p className="muted">
                    No activity, objection, or postponement warning signals
                    detected from current records.
                  </p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Severity</th>
                          <th>Signal</th>
                          <th>Source</th>
                          <th>Observed</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.signals.map((sig) => (
                          <tr key={sig.id}>
                            <td>
                              <span style={pillStyle("#ECEAE3", "#181C1B")}>
                                {sig.category}
                              </span>
                            </td>
                            <td>
                              <span
                                style={pillStyle(
                                  sig.severity === "high"
                                    ? "#FEF2F2"
                                    : sig.severity === "medium"
                                      ? "#FFF7ED"
                                      : "#F3F4F6",
                                  sig.severity === "high"
                                    ? "#991B1B"
                                    : sig.severity === "medium"
                                      ? "#9A3412"
                                      : "#374151",
                                )}
                              >
                                {sig.severity}
                              </span>
                            </td>
                            <td>
                              <strong>{sig.title}</strong>
                              {sig.detail && (
                                <div className="muted">{sig.detail}</div>
                              )}
                            </td>
                            <td className="muted">{sig.source}</td>
                            <td className="muted">
                              {shortDate(sig.observedAt)}
                            </td>
                            <td>
                              {sig.manual && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(
                                      "assess_deal",
                                      {
                                        dealId: selectedDeal.dealId,
                                        clearWarningId: sig.id,
                                      },
                                      "Dismissed warning signal.",
                                    )
                                  }
                                >
                                  Clear
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <details style={{ marginTop: "0.6rem" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                    Log observed warning signal
                  </summary>
                  <form
                    onSubmit={handleAddWarning}
                    style={{ marginTop: "0.6rem" }}
                  >
                    <div className="fields">
                      <label>
                        Category
                        <select
                          value={warnCategory}
                          onChange={(e) =>
                            setWarnCategory(e.target.value as SignalCategory)
                          }
                        >
                          <option value="objection">Objection</option>
                          <option value="postponement">Postponement</option>
                          <option value="activity">Activity / Silence</option>
                        </select>
                      </label>
                      <label>
                        Severity
                        <select
                          value={warnSeverity}
                          onChange={(e) =>
                            setWarnSeverity(e.target.value as Severity)
                          }
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </label>
                      <label>
                        Signal Summary
                        <input
                          type="text"
                          value={warnTitle}
                          onChange={(e) => setWarnTitle(e.target.value)}
                          placeholder="e.g., Buyer pushed legal review to next month"
                          required
                        />
                      </label>
                      <label>
                        Evidence / Context
                        <input
                          type="text"
                          value={warnDetail}
                          onChange={(e) => setWarnDetail(e.target.value)}
                          placeholder="Call note, email quote, or stakeholder detail"
                        />
                      </label>
                    </div>
                    <div className="row" style={{ marginTop: "0.6rem" }}>
                      <button
                        type="submit"
                        className="primary"
                        disabled={busy || !warnTitle.trim()}
                      >
                        Record Warning Signal
                      </button>
                    </div>
                  </form>
                </details>
              </div>

              {/* 9-Dimension Health Breakdown */}
              <div>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: "0.5rem",
                  }}
                >
                  <h3>9-Dimension Deal Health &amp; Evidence</h3>
                  <div className="row">
                    <button type="button" onClick={() => go("proof")}>
                      Proof Assets
                    </button>
                    <button type="button" onClick={() => go("knowledge")}>
                      Knowledge
                    </button>
                  </div>
                </div>
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Dimension</th>
                        <th>Status</th>
                        <th>Recorded Evidence &amp; Sources</th>
                        <th>Gap &amp; Recovery Move</th>
                        <th>Edit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedDeal.dimensions.map((dim) => {
                        const meta = DIM_STATUS_META[dim.status];
                        return (
                          <tr key={dim.key}>
                            <td>
                              <strong>{dim.label}</strong>
                            </td>
                            <td>
                              <span style={pillStyle(meta.bg, meta.fg)}>
                                {meta.label}
                              </span>
                            </td>
                            <td>
                              {dim.evidence.length === 0 ? (
                                <span className="muted">
                                  No evidence recorded (abstaining)
                                </span>
                              ) : (
                                dim.evidence.slice(0, 3).map((ev, i) => (
                                  <div
                                    key={i}
                                    style={{ marginBottom: "0.2rem" }}
                                  >
                                    <strong>{ev.source}:</strong> {ev.detail}
                                  </div>
                                ))
                              )}
                            </td>
                            <td>
                              {dim.gap ? (
                                <>
                                  <div>{dim.gap}</div>
                                  <div className="muted">
                                    Move: {dim.recoveryAction}
                                  </div>
                                </>
                              ) : (
                                <span className="muted">
                                  {dim.recoveryAction}
                                </span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                onClick={() =>
                                  selectDimensionForEdit(selectedDeal, dim.key)
                                }
                              >
                                Assess
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Inline Dimension & Competitor Assessment */}
                <details style={{ marginTop: "0.75rem" }} open>
                  <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                    Record Dimension Evidence, Competitor &amp; Recovery Notes
                  </summary>
                  <div className="fields" style={{ marginTop: "0.65rem" }}>
                    <form onSubmit={handleSaveDimension}>
                      <div style={{ display: "grid", gap: "0.6rem" }}>
                        <label>
                          Dimension
                          <select
                            value={assessDimKey}
                            onChange={(e) =>
                              selectDimensionForEdit(
                                selectedDeal,
                                e.target.value as HealthDimensionKey,
                              )
                            }
                          >
                            {HEALTH_DIMENSION_KEYS.map((k) => (
                              <option key={k} value={k}>
                                {DIMENSION_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Evidence Status
                          <select
                            value={assessDimStatus}
                            onChange={(e) =>
                              setAssessDimStatus(
                                e.target.value as DimensionStatus,
                              )
                            }
                          >
                            <option value="verified">Verified</option>
                            <option value="partial">Partial</option>
                            <option value="gap">Gap / Risk</option>
                            <option value="unknown">No Evidence</option>
                          </select>
                        </label>
                        <label>
                          Grounded Note / Source Evidence
                          <textarea
                            rows={2}
                            value={assessDimNote}
                            onChange={(e) => setAssessDimNote(e.target.value)}
                            placeholder="Record factual buyer statement, stakeholder name, or missing prerequisite"
                          />
                        </label>
                        <div>
                          <button
                            type="submit"
                            className="primary"
                            disabled={busy}
                          >
                            Save Dimension Assessment
                          </button>
                        </div>
                      </div>
                    </form>

                    <form onSubmit={handleSaveCompetitorAndNotes}>
                      <div style={{ display: "grid", gap: "0.6rem" }}>
                        <label>
                          Competitor / Alternative
                          <input
                            type="text"
                            value={compName}
                            onChange={(e) => setCompName(e.target.value)}
                            placeholder="e.g., Incumbent vendor or in-house team"
                          />
                        </label>
                        <label>
                          Competitive Threat
                          <select
                            value={compThreat}
                            onChange={(e) =>
                              setCompThreat(e.target.value as CompetitorThreat)
                            }
                          >
                            <option value="unknown">Unknown</option>
                            <option value="none">None / Sole source</option>
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                          </select>
                        </label>
                        <label>
                          Differentiation / Counter-play
                          <input
                            type="text"
                            value={compAdvantage}
                            onChange={(e) => setCompAdvantage(e.target.value)}
                            placeholder="Verified proof or delivery advantage"
                          />
                        </label>
                        <label>
                          Recovery Rationale Notes
                          <textarea
                            rows={2}
                            value={recoveryNotes}
                            onChange={(e) => setRecoveryNotes(e.target.value)}
                            placeholder="Internal deal recovery strategy notes"
                          />
                        </label>
                        <div>
                          <button
                            type="submit"
                            className="primary"
                            disabled={busy}
                          >
                            Save Competitor &amp; Notes
                          </button>
                        </div>
                      </div>
                    </form>
                  </div>
                </details>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 2: ADAPTIVE MUTUAL ACTION PLAN                                */}
          {/* ================================================================= */}
          {tab === "plan" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              {/* Approved DNA Status & Rooms Sync Banner */}
              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "12px",
                  padding: "12px 14px",
                  background: "var(--bg)",
                }}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between" }}
                >
                  <div>
                    <strong>Approved Client Strategy Stages: </strong>
                    {dna?.available ? (
                      <span>
                        {dna.title} ({dna.stages.join(" → ")})
                      </span>
                    ) : (
                      <span className="muted">
                        No approved Client Strategy stages yet — using default
                        B2B closing stages.
                      </span>
                    )}
                  </div>
                  <div className="row">
                    {!dna?.available && (
                      <button type="button" onClick={() => go("dna")}>
                        Set up Client Strategy
                      </button>
                    )}
                    <button
                      type="button"
                      className="primary"
                      onClick={() => go("rooms")}
                    >
                      Share Milestones in Buyer Rooms
                    </button>
                  </div>
                </div>

                {selectedDeal.rooms.length > 0 && (
                  <div
                    className="row"
                    style={{
                      marginTop: "0.6rem",
                      paddingTop: "0.6rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    {selectedDeal.rooms.map((rm) => (
                      <span
                        key={rm.id}
                        style={pillStyle(
                          rm.status === "published" ? "#ECFDF5" : "#F3F4F6",
                          rm.status === "published" ? "#065F46" : "#374151",
                        )}
                      >
                        Room: {rm.title} ({rm.status}) · Buyer checklist{" "}
                        {rm.buyerChecklistProgress.completed}/
                        {rm.buyerChecklistProgress.total}
                        {rm.unansweredBuyerQuestions > 0
                          ? ` · ${rm.unansweredBuyerQuestions} unanswered Q`
                          : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {!selectedDeal.mutualPlan ? (
                <div
                  style={{
                    border: "1px dashed var(--border)",
                    borderRadius: "12px",
                    padding: "16px",
                  }}
                >
                  <p className="muted" style={{ marginBottom: "0.75rem" }}>
                    No Mutual Action Plan created for{" "}
                    <strong>{selectedDeal.title}</strong> yet. Generate an
                    adaptive plan keyed to this deal using{" "}
                    {dna?.available
                      ? `approved DNA stages (${dna.stages.length} stages)`
                      : "default closing stages"}{" "}
                    plus open qualification gaps.
                  </p>
                  <div className="fields" style={{ marginBottom: "0.75rem" }}>
                    <label>
                      Target Close Date
                      <input
                        type="date"
                        value={planCloseDate}
                        onChange={(e) => setPlanCloseDate(e.target.value)}
                      />
                    </label>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        paddingTop: "1.4rem",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={planIncludeGaps}
                        onChange={(e) => setPlanIncludeGaps(e.target.checked)}
                      />
                      Include recovery milestones for open risk gaps
                    </label>
                  </div>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => void handleGeneratePlan(false)}
                  >
                    Generate Adaptive Mutual Action Plan
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className="row"
                    style={{ justifyContent: "space-between" }}
                  >
                    <div className="row">
                      <strong>{selectedDeal.mutualPlan.title}</strong>
                      <span style={pillStyle("#ECEAE3", "#143D32")}>
                        {selectedDeal.mutualPlan.completedSteps}/
                        {selectedDeal.mutualPlan.totalSteps} completed
                      </span>
                      <span style={pillStyle("#F3F4F6", "#374151")}>
                        Buyer steps:{" "}
                        {selectedDeal.mutualPlan.buyerCompletedSteps}/
                        {selectedDeal.mutualPlan.buyerTotalSteps}
                      </span>
                      <span style={pillStyle("#F3F4F6", "#374151")}>
                        Source:{" "}
                        {selectedDeal.mutualPlan.stagesSource === "approved_dna"
                          ? "Approved DNA"
                          : "Default stages"}
                      </span>
                      {selectedDeal.mutualPlan.lastBuyerProgressAt && (
                        <span style={pillStyle("#ECFDF5", "#065F46")}>
                          Buyer updated:{" "}
                          {shortDate(
                            selectedDeal.mutualPlan.lastBuyerProgressAt,
                          )}
                        </span>
                      )}
                    </div>
                    <div className="row">
                      <label
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                        }}
                      >
                        Plan Status
                        <select
                          style={{ width: "auto", marginTop: 0 }}
                          value={selectedDeal.mutualPlan.status}
                          disabled={busy}
                          onChange={(e) =>
                            void handlePlanStatusChange(
                              e.target.value as PlanStatus,
                            )
                          }
                        >
                          <option value="draft">Draft</option>
                          <option value="active">Active</option>
                          <option value="at_risk">At Risk</option>
                          <option value="completed">Completed</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGeneratePlan(false)}
                      >
                        Adapt Missing DNA / Gap Steps
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            "plan_delete",
                            { planId: selectedDeal.mutualPlan?.id },
                            "Deleted mutual action plan.",
                          )
                        }
                      >
                        Delete Plan
                      </button>
                    </div>
                  </div>

                  <div className="row">
                    <label
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      <input
                        type="checkbox"
                        checked={syncNextStepOnToggle}
                        onChange={(e) =>
                          setSyncNextStepOnToggle(e.target.checked)
                        }
                      />
                      Auto-sync next open milestone to actual Deal Next Step on
                      check
                    </label>
                  </div>

                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Done</th>
                          <th>Milestone &amp; Stage</th>
                          <th>Owner</th>
                          <th>Due / SLA</th>
                          <th>Status</th>
                          <th>Room Sharing</th>
                          <th>Task / Buyer Update</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.mutualPlan.steps.map((step) => (
                          <tr key={step.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Complete ${step.title}`}
                                checked={step.done}
                                disabled={busy}
                                onChange={(e) =>
                                  void act(
                                    "plan_step_update",
                                    {
                                      planId: selectedDeal.mutualPlan?.id,
                                      stepId: step.id,
                                      done: e.target.checked,
                                      syncDealNextStep: syncNextStepOnToggle,
                                    },
                                    e.target.checked
                                      ? "Milestone completed."
                                      : "Milestone reopened.",
                                  )
                                }
                              />
                            </td>
                            <td>
                              <div
                                style={{
                                  textDecoration: step.done
                                    ? "line-through"
                                    : undefined,
                                }}
                              >
                                <strong>{step.title}</strong>
                              </div>
                              <div className="muted">Stage: {step.stage}</div>
                              {step.blocker && (
                                <div
                                  style={{
                                    color: "#991B1B",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  Blocker: {step.blocker}
                                </div>
                              )}
                            </td>
                            <td>
                              <select
                                aria-label={`Owner for ${step.title}`}
                                value={step.owner}
                                disabled={busy}
                                style={{ marginTop: 0, minWidth: "96px" }}
                                onChange={(e) =>
                                  void act("plan_step_update", {
                                    planId: selectedDeal.mutualPlan?.id,
                                    stepId: step.id,
                                    owner: e.target.value as PlanOwner,
                                  })
                                }
                              >
                                <option value="marvoz">Marvoz</option>
                                <option value="client">Client</option>
                                <option value="buyer">Buyer</option>
                                <option value="joint">Joint</option>
                              </select>
                              {step.ownerLabel && (
                                <div className="muted">{step.ownerLabel}</div>
                              )}
                            </td>
                            <td>
                              <input
                                type="date"
                                aria-label={`Due date for ${step.title}`}
                                value={step.due}
                                disabled={busy}
                                style={{ marginTop: 0, minWidth: "130px" }}
                                onChange={(e) =>
                                  void act("plan_step_update", {
                                    planId: selectedDeal.mutualPlan?.id,
                                    stepId: step.id,
                                    due: e.target.value,
                                  })
                                }
                              />
                              {step.overdue && (
                                <div style={{ marginTop: "4px" }}>
                                  <span style={pillStyle("#FEF2F2", "#991B1B")}>
                                    {step.daysOverdue}d overdue
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              <select
                                aria-label={`Status for ${step.title}`}
                                value={step.status}
                                disabled={busy}
                                style={{ marginTop: 0, minWidth: "112px" }}
                                onChange={(e) =>
                                  void act("plan_step_update", {
                                    planId: selectedDeal.mutualPlan?.id,
                                    stepId: step.id,
                                    status: e.target.value as StepStatus,
                                  })
                                }
                              >
                                <option value="pending">Pending</option>
                                <option value="in_progress">In Progress</option>
                                <option value="blocked">Blocked</option>
                                <option value="done">Done</option>
                              </select>
                            </td>
                            <td>
                              <button
                                type="button"
                                disabled={busy}
                                aria-pressed={step.shared}
                                onClick={() =>
                                  void act("plan_step_update", {
                                    planId: selectedDeal.mutualPlan?.id,
                                    stepId: step.id,
                                    shared: !step.shared,
                                  })
                                }
                              >
                                {step.shared ? "Shared in Room" : "Internal"}
                              </button>
                            </td>
                            <td>
                              {step.updatedByBuyerAt && (
                                <div style={{ marginBottom: "4px" }}>
                                  <span style={pillStyle("#ECFDF5", "#065F46")}>
                                    Buyer updated{" "}
                                    {shortDate(step.updatedByBuyerAt)}
                                  </span>
                                  {step.buyerNote && (
                                    <div className="muted">
                                      &ldquo;{step.buyerNote}&rdquo;
                                    </div>
                                  )}
                                </div>
                              )}
                              {step.taskId ? (
                                <span style={pillStyle("#ECEAE3", "#143D32")}>
                                  Task ({step.linkedTaskOwner || "staff"}):{" "}
                                  {step.linkedTaskStatus || "linked"}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTaskTitle(step.title.slice(0, 200));
                                    setTaskDue(step.due);
                                    setTaskNote(
                                      `Linked to mutual plan stage "${step.stage}" for ${selectedDeal.company}.`,
                                    );
                                    setTaskStepId(step.id);
                                    setTaskOwner(
                                      step.owner === "client" && assistedMode
                                        ? "client"
                                        : "staff",
                                    );
                                    setTab("accountability");
                                  }}
                                >
                                  Link Task
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <details>
                    <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                      Add milestone to Mutual Action Plan
                    </summary>
                    <form
                      onSubmit={handleAddStep}
                      style={{ marginTop: "0.65rem" }}
                    >
                      <div className="fields">
                        <label>
                          Milestone Title
                          <input
                            type="text"
                            value={newStepTitle}
                            onChange={(e) => setNewStepTitle(e.target.value)}
                            placeholder="e.g., Security & vendor registration sign-off"
                            required
                          />
                        </label>
                        <label>
                          DNA Stage
                          <input
                            type="text"
                            value={newStepStage}
                            onChange={(e) => setNewStepStage(e.target.value)}
                            placeholder={dna?.stages[0] || "Procurement"}
                          />
                        </label>
                        <label>
                          Owner Party
                          <select
                            value={newStepOwner}
                            onChange={(e) =>
                              setNewStepOwner(e.target.value as PlanOwner)
                            }
                          >
                            <option value="marvoz">Marvoz</option>
                            <option value="client">Client</option>
                            <option value="buyer">Buyer</option>
                            <option value="joint">Joint</option>
                          </select>
                        </label>
                        <label>
                          Named Owner (optional)
                          <input
                            type="text"
                            value={newStepOwnerLabel}
                            onChange={(e) =>
                              setNewStepOwnerLabel(e.target.value)
                            }
                            placeholder="e.g., VP Engineering / Procurement Lead"
                          />
                        </label>
                        <label>
                          Due Date
                          <input
                            type="date"
                            value={newStepDue}
                            onChange={(e) => setNewStepDue(e.target.value)}
                          />
                        </label>
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            paddingTop: "1.4rem",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={newStepShared}
                            onChange={(e) => setNewStepShared(e.target.checked)}
                          />
                          Share milestone in Buyer Rooms
                        </label>
                      </div>
                      <div className="row" style={{ marginTop: "0.65rem" }}>
                        <button
                          type="submit"
                          className="primary"
                          disabled={busy || !newStepTitle.trim()}
                        >
                          Add Milestone
                        </button>
                      </div>
                    </form>
                  </details>
                </>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 3: ACCOUNTABILITY, NAMED BLOCKERS, TASKS & OVERDUE SLA        */}
          {/* ================================================================= */}
          {tab === "accountability" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              {/* Three-Party SLA Strip */}
              <div className="fields">
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">Marvoz Overdue SLA</div>
                  <strong style={{ fontSize: "1.2rem" }}>
                    {selectedDeal.sla.marvozOverdue}
                  </strong>
                </div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">Client Overdue SLA</div>
                  <strong style={{ fontSize: "1.2rem" }}>
                    {selectedDeal.sla.clientOverdue}
                  </strong>
                </div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">Buyer / Joint Overdue SLA</div>
                  <strong style={{ fontSize: "1.2rem" }}>
                    {selectedDeal.sla.buyerOverdue}
                  </strong>
                </div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">SLA Breaches (4+ days)</div>
                  <strong
                    style={{
                      fontSize: "1.2rem",
                      color:
                        selectedDeal.sla.criticalBreaches > 0
                          ? "#991B1B"
                          : undefined,
                    }}
                  >
                    {selectedDeal.sla.criticalBreaches}
                  </strong>
                </div>
              </div>

              {/* Overdue SLA Queue */}
              {selectedDeal.sla.items.length > 0 && (
                <div>
                  <h3>Overdue SLA Items</h3>
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Item</th>
                          <th>Responsible Party</th>
                          <th>Due</th>
                          <th>Overdue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.sla.items.map((item) => (
                          <tr key={`${item.kind}-${item.id}`}>
                            <td>{item.kind}</td>
                            <td>{item.title}</td>
                            <td>{OWNER_LABELS[item.party]}</td>
                            <td>{shortDate(item.due)}</td>
                            <td>
                              <span
                                style={pillStyle(
                                  item.severity === "breach"
                                    ? "#FEF2F2"
                                    : "#FFF7ED",
                                  item.severity === "breach"
                                    ? "#991B1B"
                                    : "#9A3412",
                                )}
                              >
                                {item.daysOverdue}d (
                                {item.severity === "breach"
                                  ? "SLA breach"
                                  : "Warning"}
                                )
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Named Blockers across Marvoz, Client, Buyer */}
              <div>
                <h3>Named Blockers ({selectedDeal.blockers.length})</h3>
                {selectedDeal.blockers.length === 0 ? (
                  <p className="muted">
                    No named blockers logged for this deal.
                  </p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Blocker</th>
                          <th>Party &amp; Named Owner</th>
                          <th>Severity</th>
                          <th>Due / SLA</th>
                          <th>Status &amp; Resolution</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.blockers.map((blk) => (
                          <tr key={blk.id}>
                            <td>
                              <strong>{blk.title}</strong>
                            </td>
                            <td>
                              <span style={pillStyle("#ECEAE3", "#181C1B")}>
                                {PARTY_LABELS[blk.party]}
                              </span>{" "}
                              {blk.namedOwner}
                            </td>
                            <td>{blk.severity}</td>
                            <td>
                              {shortDate(blk.due)}
                              {blk.overdue && (
                                <div>
                                  <span style={pillStyle("#FEF2F2", "#991B1B")}>
                                    {blk.daysOverdue}d late
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              {blk.status === "resolved" ? (
                                <div>
                                  <span style={pillStyle("#ECFDF5", "#065F46")}>
                                    Resolved
                                  </span>
                                  {blk.resolution && (
                                    <div className="muted">
                                      {blk.resolution}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  aria-label={`Resolution for ${blk.title}`}
                                  style={{ marginTop: 0 }}
                                  value={
                                    blkResolutionDrafts[blk.id] ??
                                    blk.resolution
                                  }
                                  onChange={(e) =>
                                    setBlkResolutionDrafts((prev) => ({
                                      ...prev,
                                      [blk.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Resolution note…"
                                />
                              )}
                            </td>
                            <td>
                              <div className="row">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(
                                      "blocker_save",
                                      {
                                        dealId: selectedDeal.dealId,
                                        id: blk.id,
                                        title: blk.title,
                                        party: blk.party,
                                        namedOwner: blk.namedOwner,
                                        severity: blk.severity,
                                        status:
                                          blk.status === "resolved"
                                            ? "open"
                                            : "resolved",
                                        due: blk.due,
                                        resolution:
                                          blkResolutionDrafts[blk.id] ??
                                          blk.resolution,
                                        stepId: blk.stepId,
                                        taskId: blk.taskId,
                                      },
                                      blk.status === "resolved"
                                        ? "Reopened blocker."
                                        : "Resolved blocker.",
                                    )
                                  }
                                >
                                  {blk.status === "resolved"
                                    ? "Reopen"
                                    : "Resolve"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(
                                      "blocker_delete",
                                      {
                                        dealId: selectedDeal.dealId,
                                        blockerId: blk.id,
                                      },
                                      "Removed blocker.",
                                    )
                                  }
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <details style={{ marginTop: "0.6rem" }}>
                  <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                    Add named blocker
                  </summary>
                  <form
                    onSubmit={handleAddBlocker}
                    style={{ marginTop: "0.6rem" }}
                  >
                    <div className="fields">
                      <label>
                        Blocker Description
                        <input
                          type="text"
                          value={blkTitle}
                          onChange={(e) => setBlkTitle(e.target.value)}
                          placeholder="e.g., Waiting on buyer InfoSec questionnaire review"
                          required
                        />
                      </label>
                      <label>
                        Responsible Party
                        <select
                          value={blkParty}
                          onChange={(e) =>
                            setBlkParty(e.target.value as AccountabilityParty)
                          }
                        >
                          <option value="marvoz">Marvoz</option>
                          <option value="client">Client</option>
                          <option value="buyer">Buyer</option>
                        </select>
                      </label>
                      <label>
                        Named Owner
                        <input
                          type="text"
                          value={blkNamedOwner}
                          onChange={(e) => setBlkNamedOwner(e.target.value)}
                          placeholder="e.g., Priya Nair (Procurement)"
                          required
                        />
                      </label>
                      <label>
                        Severity
                        <select
                          value={blkSeverity}
                          onChange={(e) =>
                            setBlkSeverity(e.target.value as Severity)
                          }
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </label>
                      <label>
                        SLA Target Date
                        <input
                          type="date"
                          value={blkDue}
                          onChange={(e) => setBlkDue(e.target.value)}
                        />
                      </label>
                      {selectedDeal.mutualPlan && (
                        <label>
                          Linked Milestone (optional)
                          <select
                            value={blkStepId}
                            onChange={(e) => setBlkStepId(e.target.value)}
                          >
                            <option value="">None</option>
                            {selectedDeal.mutualPlan.steps.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="row" style={{ marginTop: "0.6rem" }}>
                      <button
                        type="submit"
                        className="primary"
                        disabled={
                          busy || !blkTitle.trim() || !blkNamedOwner.trim()
                        }
                      >
                        Save Named Blocker
                      </button>
                    </div>
                  </form>
                </details>
              </div>

              {/* Linked Staff / Client Tasks */}
              <div>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: "0.4rem",
                  }}
                >
                  <h3>
                    Linked Staff &amp; Client Tasks (
                    {selectedDeal.linkedTasks.length})
                  </h3>
                  {!assistedMode && (
                    <div className="row">
                      <span className="muted">
                        Managed GTM: client tasks require Assisted mode.
                      </span>
                      <button type="button" onClick={() => go("delivery")}>
                        Delivery Mode
                      </button>
                    </div>
                  )}
                </div>

                {selectedDeal.linkedTasks.length === 0 ? (
                  <p className="muted">
                    No rescue tasks linked to this deal yet.
                  </p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Task &amp; Note</th>
                          <th>Owner</th>
                          <th>Due / SLA</th>
                          <th>Outcome</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.linkedTasks.map((t) => (
                          <tr key={t.id}>
                            <td>
                              <strong>{t.title}</strong>
                              {t.note && <div className="muted">{t.note}</div>}
                            </td>
                            <td>
                              <span
                                style={pillStyle(
                                  t.owner === "client" ? "#EFF6FF" : "#ECEAE3",
                                  t.owner === "client" ? "#1E40AF" : "#143D32",
                                )}
                              >
                                {t.owner === "client"
                                  ? "Client (Portal)"
                                  : "Marvoz Staff"}
                              </span>
                            </td>
                            <td>
                              {shortDate(t.due)}
                              {t.overdue && (
                                <div>
                                  <span style={pillStyle("#FEF2F2", "#991B1B")}>
                                    {t.daysOverdue}d late
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              <input
                                type="text"
                                aria-label={`Outcome for ${t.title}`}
                                style={{ marginTop: 0 }}
                                value={taskOutcomeDrafts[t.id] ?? t.outcome}
                                onChange={(e) =>
                                  setTaskOutcomeDrafts((prev) => ({
                                    ...prev,
                                    [t.id]: e.target.value,
                                  }))
                                }
                                placeholder="Record outcome…"
                              />
                            </td>
                            <td>
                              <div className="row">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(
                                      "task_update",
                                      {
                                        taskId: t.id,
                                        status:
                                          t.status === "done" ? "open" : "done",
                                        outcome:
                                          taskOutcomeDrafts[t.id] ?? t.outcome,
                                      },
                                      t.status === "done"
                                        ? "Task reopened."
                                        : "Task completed with outcome.",
                                    )
                                  }
                                >
                                  {t.status === "done" ? "Reopen" : "Mark Done"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <details style={{ marginTop: "0.6rem" }} open>
                  <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                    Create linked rescue task
                  </summary>
                  <form
                    onSubmit={handleCreateTask}
                    style={{ marginTop: "0.6rem" }}
                  >
                    <div className="fields">
                      <label>
                        Task Title
                        <input
                          type="text"
                          value={taskTitle}
                          onChange={(e) => setTaskTitle(e.target.value)}
                          placeholder="e.g., Share ISO certificate & compliance deck"
                          required
                        />
                      </label>
                      <label>
                        Task Owner
                        <select
                          value={
                            taskOwner === "client" && assistedMode
                              ? "client"
                              : "staff"
                          }
                          onChange={(e) =>
                            setTaskOwner(e.target.value as "staff" | "client")
                          }
                        >
                          <option value="staff">Marvoz Staff</option>
                          <option value="client" disabled={!assistedMode}>
                            Client (Assisted GTM only)
                          </option>
                        </select>
                      </label>
                      <label>
                        Due Date
                        <input
                          type="date"
                          value={taskDue}
                          onChange={(e) => setTaskDue(e.target.value)}
                        />
                      </label>
                      <label>
                        Instructions / Note
                        <input
                          type="text"
                          value={taskNote}
                          onChange={(e) => setTaskNote(e.target.value)}
                          placeholder="Context and expected deliverable"
                          required
                        />
                      </label>
                      {selectedDeal.mutualPlan && (
                        <label>
                          Link to Milestone (optional)
                          <select
                            value={taskStepId}
                            onChange={(e) => setTaskStepId(e.target.value)}
                          >
                            <option value="">None</option>
                            {selectedDeal.mutualPlan.steps.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {selectedDeal.blockers.length > 0 && (
                        <label>
                          Link to Blocker (optional)
                          <select
                            value={taskBlockerId}
                            onChange={(e) => setTaskBlockerId(e.target.value)}
                          >
                            <option value="">None</option>
                            {selectedDeal.blockers
                              .filter((b) => b.status === "open")
                              .map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.title} ({b.namedOwner})
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="row" style={{ marginTop: "0.6rem" }}>
                      <button
                        type="submit"
                        className="primary"
                        disabled={busy || !taskTitle.trim() || !taskNote.trim()}
                      >
                        Create Linked Task
                      </button>
                    </div>
                  </form>
                </details>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 4: SURFACED OUTCOMES & BUYER ROOM SYNC                        */}
          {/* ================================================================= */}
          {tab === "outcomes" && (
            <div style={{ display: "grid", gap: "1rem" }}>
              <div className="fields">
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">Active Deal Next Step</div>
                  <div>
                    <strong>
                      {selectedDeal.outcomes.dealNextStep || "Not set"}
                    </strong>
                  </div>
                  {selectedDeal.outcomes.dealNextStepUpdatedAt && (
                    <div className="muted">
                      Updated{" "}
                      {shortDate(selectedDeal.outcomes.dealNextStepUpdatedAt)}
                    </div>
                  )}
                </div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "12px",
                  }}
                >
                  <div className="muted">Mutual Plan Progress</div>
                  <strong>
                    {selectedDeal.outcomes.completedSteps} /{" "}
                    {selectedDeal.outcomes.totalSteps} milestones completed
                  </strong>
                </div>
              </div>

              <div>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: "0.4rem",
                  }}
                >
                  <h3>
                    Buyer Room Updates (
                    {selectedDeal.outcomes.buyerUpdates.length})
                  </h3>
                  <button type="button" onClick={() => go("rooms")}>
                    Open Buyer Rooms
                  </button>
                </div>
                {selectedDeal.outcomes.buyerUpdates.length === 0 ? (
                  <p className="muted">
                    No buyer checklist updates received from Buyer Rooms yet.
                  </p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Milestone</th>
                          <th>Buyer Status</th>
                          <th>Buyer Note</th>
                          <th>Updated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.outcomes.buyerUpdates.map((u) => (
                          <tr key={u.stepId}>
                            <td>{u.title}</td>
                            <td>
                              <span
                                style={pillStyle(
                                  u.done ? "#ECFDF5" : "#FEFCE8",
                                  u.done ? "#065F46" : "#854D0E",
                                )}
                              >
                                {u.done ? "Completed by Buyer" : "Reopened"}
                              </span>
                            </td>
                            <td>{u.buyerNote || "—"}</td>
                            <td className="muted">
                              {shortDate(u.updatedByBuyerAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {selectedDeal.rooms.some(
                  (r) => r.recentBuyerQuestions.length > 0,
                ) && (
                  <div style={{ marginTop: "0.65rem" }}>
                    <div className="muted" style={{ fontWeight: 600 }}>
                      Recent Buyer Questions in Rooms
                    </div>
                    <ul style={{ margin: "0.35rem 0 0 1.1rem", padding: 0 }}>
                      {selectedDeal.rooms
                        .flatMap((r) => r.recentBuyerQuestions)
                        .map((q) => (
                          <li key={q.id}>
                            <strong>{q.by}:</strong> {q.text}{" "}
                            <span className="muted">
                              ({shortDate(q.createdAt)})
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>

              <div>
                <h3>
                  Staff &amp; Client Task Outcomes (
                  {selectedDeal.outcomes.taskOutcomes.length})
                </h3>
                {selectedDeal.outcomes.taskOutcomes.length === 0 ? (
                  <p className="muted">No task outcomes recorded yet.</p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Task</th>
                          <th>Owner</th>
                          <th>Status</th>
                          <th>Outcome</th>
                          <th>Updated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.outcomes.taskOutcomes.map((to) => (
                          <tr key={to.taskId}>
                            <td>{to.title}</td>
                            <td>
                              {to.owner === "client"
                                ? "Client (Portal)"
                                : "Marvoz Staff"}
                            </td>
                            <td>{to.status}</td>
                            <td>{to.outcome || "Completed"}</td>
                            <td className="muted">{shortDate(to.updatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <h3>
                  Resolved Blockers (
                  {selectedDeal.outcomes.resolvedBlockers.length})
                </h3>
                {selectedDeal.outcomes.resolvedBlockers.length === 0 ? (
                  <p className="muted">No resolved blockers recorded yet.</p>
                ) : (
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Blocker</th>
                          <th>Party &amp; Owner</th>
                          <th>Resolution</th>
                          <th>Resolved</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedDeal.outcomes.resolvedBlockers.map((rb) => (
                          <tr key={rb.id}>
                            <td>{rb.title}</td>
                            <td>
                              {PARTY_LABELS[rb.party]} · {rb.namedOwner}
                            </td>
                            <td>{rb.resolution || "Resolved"}</td>
                            <td className="muted">{shortDate(rb.updatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
