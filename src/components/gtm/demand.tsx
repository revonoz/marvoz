"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type {
  CorroborationBreakdown,
  CrossIndustryMappingEntry,
  DemandContact,
  DemandHypothesis,
  DemandPattern,
  DisconfirmationCategory,
  DisconfirmationEntry,
  FutureCalendarEntry,
  ObservedFact,
  OpportunityDnaData,
} from "@/lib/gtm/demand";

// ---------------------------------------------------------------------------
// Constants & Pure Client Helpers
// ---------------------------------------------------------------------------

type DemandTab = "opportunities" | "events" | "calendar" | "mappings";

const PATTERN_OPTIONS: Array<{ value: DemandPattern; label: string }> = [
  { value: "product_lifecycle", label: "Product Lifecycle" },
  { value: "award_subcontracting", label: "Award & Subcontracting" },
  { value: "hiring_outsourcing", label: "Hiring & Outsourcing" },
  { value: "displacement", label: "Incumbent Displacement" },
  { value: "champion_moves", label: "Champion Moves" },
  { value: "regulatory_deadlines", label: "Regulatory Deadlines" },
  { value: "future_buyer_calendar", label: "Future Buyer Calendar" },
  { value: "cross_industry_mapping", label: "Cross-Industry Mapping" },
];

const PATTERN_LABEL_MAP: Record<DemandPattern, string> = Object.fromEntries(
  PATTERN_OPTIONS.map((p) => [p.value, p.label]),
) as Record<DemandPattern, string>;

const DISCONFIRM_OPTIONS: Array<{
  value: DisconfirmationCategory;
  label: string;
}> = [
  { value: "no_budget", label: "No Budget" },
  { value: "wrong_timing", label: "Wrong Timing" },
  { value: "incumbent_locked", label: "Incumbent Locked" },
  { value: "not_outsourcing", label: "Not Outsourcing" },
  { value: "champion_left", label: "Champion Left" },
  { value: "scope_mismatch", label: "Scope Mismatch" },
  { value: "excluded", label: "Excluded Account" },
  { value: "other", label: "Other Disconfirmation" },
];

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asStrList(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
}

function shortDate(iso: string): string {
  return iso ? iso.slice(0, 10) : "—";
}

function daysUntilIso(iso: string, nowMs: number): number {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 0;
  return Math.ceil((ts - nowMs) / 86400000);
}

function addDaysIso(iso: string, delta: number): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts + delta * 86400000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Main Panel Component
// ---------------------------------------------------------------------------

export default function DemandPanel(props: PanelProps) {
  const { campaign, service, items, busy, run, go } = props;
  const isAssisted = service.mode === "assisted";

  const [tab, setTab] = useState<DemandTab>("opportunities");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [patternFilter, setPatternFilter] = useState<string>("all");
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  // Per-card validation / rejection / disconfirmation UI state
  const [activeActionCard, setActiveActionCard] = useState<{
    id: string;
    mode: "validate" | "reject" | "disconfirm";
  } | null>(null);
  const [valNote, setValNote] = useState("");
  const [valCreateTask, setValCreateTask] = useState(true);
  const [valTaskTitle, setValTaskTitle] = useState("");
  const [valTaskOwner, setValTaskOwner] = useState<"staff" | "client">("staff");
  const [valTaskDue, setValTaskDue] = useState("");
  const [valPromoteSales, setValPromoteSales] = useState(true);
  const [valDealTitle, setValDealTitle] = useState("");
  const [valDealValue, setValDealValue] = useState("");
  const [valRoomHandoff, setValRoomHandoff] = useState(false);

  const [rejCategory, setRejCategory] =
    useState<DisconfirmationCategory>("wrong_timing");
  const [rejReason, setRejReason] = useState("");
  const [rejCreateTask, setRejCreateTask] = useState(false);
  const [rejRevisitDate, setRejRevisitDate] = useState("");

  const [disCategory, setDisCategory] =
    useState<DisconfirmationCategory>("wrong_timing");
  const [disReason, setDisReason] = useState("");
  const [disSource, setDisSource] = useState("staff_review");

  // Log Event form state
  const [evTargetId, setEvTargetId] = useState("");
  const [evTitle, setEvTitle] = useState("");
  const [evPattern, setEvPattern] = useState<DemandPattern>(
    "regulatory_deadlines",
  );
  const [evObservedAt, setEvObservedAt] = useState("");
  const [evDeadlineDate, setEvDeadlineDate] = useState("");
  const [evPrepLeadDays, setEvPrepLeadDays] = useState(30);
  const [evSource, setEvSource] = useState("");
  const [evUrl, setEvUrl] = useState("");
  const [evEvidence, setEvEvidence] = useState("");
  const [evBudgetSignal, setEvBudgetSignal] = useState("");
  const [evOutsourcingSignal, setEvOutsourcingSignal] = useState("");
  const [evContactName, setEvContactName] = useState("");
  const [evContactRole, setEvContactRole] = useState("");
  const [evCrossFrom, setEvCrossFrom] = useState("");
  const [evCrossTo, setEvCrossTo] = useState("");

  // Cross-Industry Map form state
  const [mapEditId, setMapEditId] = useState<string | null>(null);
  const [mapTitle, setMapTitle] = useState("");
  const [mapSourceInd, setMapSourceInd] = useState("");
  const [mapTargetInd, setMapTargetInd] = useState("");
  const [mapSharedNeed, setMapSharedNeed] = useState("");
  const [mapKeywords, setMapKeywords] = useState("");
  const [mapRoles, setMapRoles] = useState("");
  const [mapProof, setMapProof] = useState("");
  const [mapPilot, setMapPilot] = useState("");

  // Auto-Refresh workflow settings
  const [wfInterval, setWfInterval] = useState(1440);
  const [wfMaxTargets, setWfMaxTargets] = useState(10);

  async function exec(
    action: string,
    payload: unknown,
    successText?: string,
  ): Promise<unknown> {
    setFeedback(null);
    try {
      const res = await run(action, payload);
      if (successText) setFeedback({ kind: "ok", text: successText });
      return res;
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Action failed.",
      });
      return null;
    }
  }

  // Derived data computed cleanly from existing items & campaign
  const derived = useMemo(() => {
    const nowMs = Date.now();
    const opportunities = items
      .filter((i) => i.kind === "opportunity_dna")
      .sort((a, b) => {
        const sa = asNum(asRec(a.data.corroboration).score, 0);
        const sb = asNum(asRec(b.data.corroboration).score, 0);
        if (sb !== sa) return sb - sa;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    const events = items.filter((i) => i.kind === "demand_event");
    const crossMaps = items.filter((i) => i.kind === "cross_industry_map");
    const approvedDna = items.find(
      (i) => i.kind === "business_dna" && i.status === "approved",
    );
    const refreshWf = items.find((w) => {
      if (w.kind !== "workflow") return false;
      const steps = Array.isArray(w.data.steps)
        ? (w.data.steps as Array<Record<string, unknown>>)
        : [];
      return (
        w.data.demandAutoRefresh === true ||
        steps.some(
          (s) =>
            asStr(s.kind) === "dispatch" && asStr(s.op) === "demand:refresh",
        )
      );
    });

    const feedCounts = {
      signals: items.filter((i) => i.kind === "signal").length,
      crm: items.filter(
        (i) =>
          i.kind === "deal" ||
          i.kind === "activity" ||
          i.kind === "meeting" ||
          i.kind === "crm_sync",
      ).length,
      relationships: items.filter((i) => i.kind === "relationship_event")
        .length,
      radar: items.filter((i) => i.kind === "opportunity").length,
      events: events.length,
    };

    // Build Future Buyer Calendar from opportunity_dna + demand_event
    const calMap = new Map<string, FutureCalendarEntry>();
    const targetById = new Map(campaign.targets.map((t) => [t.id, t]));
    for (const dna of opportunities) {
      const cal = dna.data.calendarEntry as
        FutureCalendarEntry | null | undefined;
      if (cal && typeof cal === "object" && cal.expectedDate) {
        const dUntil = daysUntilIso(cal.expectedDate, nowMs);
        const lead = asNum(cal.prepLeadDays, 14);
        calMap.set(cal.id, {
          ...cal,
          daysUntil: dUntil,
          prepStatus:
            dUntil < 0
              ? "overdue"
              : dUntil <= lead
                ? "prep_now"
                : dUntil <= lead + 30
                  ? "upcoming"
                  : "future",
        });
      }
    }
    for (const ev of events) {
      const dt = (asStr(ev.data.deadlineDate) || ev.due).slice(0, 10);
      if (!dt) continue;
      const id = `cal:event:${ev.id}`;
      if (calMap.has(id)) continue;
      const dUntil = daysUntilIso(dt, nowMs);
      const lead = asNum(ev.data.prepLeadDays, 30);
      const pat = asStr(
        ev.data.pattern,
        "future_buyer_calendar",
      ) as DemandPattern;
      calMap.set(id, {
        id,
        targetId: ev.targetId,
        company: targetById.get(ev.targetId)?.company || "Market Cohort",
        eventType:
          pat === "regulatory_deadlines"
            ? "regulatory_deadline"
            : pat === "product_lifecycle"
              ? "product_milestone"
              : "procurement_cycle",
        pattern: pat,
        title: ev.title,
        expectedDate: dt,
        prepLeadDays: lead,
        prepStartDate: addDaysIso(dt, -lead),
        daysUntil: dUntil,
        prepStatus:
          dUntil < 0
            ? "overdue"
            : dUntil <= lead
              ? "prep_now"
              : dUntil <= lead + 30
                ? "upcoming"
                : "future",
        source: asStr(ev.data.source, "demand_event"),
        recommendedPrep: `Begin prep ${lead}d ahead of ${dt}.`,
      });
    }
    const calendar = [...calMap.values()].sort((a, b) =>
      a.expectedDate.localeCompare(b.expectedDate),
    );

    return {
      opportunities,
      events,
      crossMaps,
      approvedDna,
      refreshWf,
      feedCounts,
      calendar,
      counts: {
        total: opportunities.length,
        open: opportunities.filter((o) => o.status === "open").length,
        validated: opportunities.filter((o) => o.status === "validated").length,
        stale: opportunities.filter((o) => o.status === "stale").length,
        rejected: opportunities.filter((o) => o.status === "rejected").length,
        highConf: opportunities.filter(
          (o) => asStr(asRec(o.data.corroboration).confidence) === "high",
        ).length,
      },
    };
  }, [items, campaign.targets]);

  const filteredOpportunities = useMemo(() => {
    return derived.opportunities.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (patternFilter !== "all") {
        const pats = asStrList(item.data.patterns);
        if (!pats.includes(patternFilter)) return false;
      }
      return true;
    });
  }, [derived.opportunities, statusFilter, patternFilter]);

  function openValidateForm(dnaItem: Item) {
    const d = dnaItem.data as Partial<OpportunityDnaData>;
    const company = asStr(d.company, dnaItem.title);
    setActiveActionCard({ id: dnaItem.id, mode: "validate" });
    setValNote("");
    setValCreateTask(true);
    setValTaskTitle(`Execute validated demand play: ${company}`);
    setValTaskOwner("staff");
    setValTaskDue("");
    setValPromoteSales(Boolean(dnaItem.targetId));
    setValDealTitle(asStr(d.pilotOffer?.title, `${company} Pilot`));
    setValDealValue(
      d.budgetEvidence?.estimatedValueInr
        ? String(d.budgetEvidence.estimatedValueInr)
        : "",
    );
    setValRoomHandoff(false);
  }

  function openRejectForm(dnaItem: Item) {
    setActiveActionCard({ id: dnaItem.id, mode: "reject" });
    setRejCategory("wrong_timing");
    setRejReason("");
    setRejCreateTask(false);
    setRejRevisitDate("");
  }

  function openDisconfirmForm(dnaItem: Item) {
    setActiveActionCard({ id: dnaItem.id, mode: "disconfirm" });
    setDisCategory("wrong_timing");
    setDisReason("");
    setDisSource("staff_review");
  }

  async function handleValidateSubmit(e: React.FormEvent, dnaItem: Item) {
    e.preventDefault();
    const parsedVal = Number(valDealValue);
    const res = await exec(
      "validate",
      {
        id: dnaItem.id,
        note: valNote.trim(),
        createTask: valCreateTask,
        taskTitle: valTaskTitle.trim(),
        taskOwner: isAssisted ? valTaskOwner : "staff",
        taskDue: valTaskDue.trim(),
        promoteToSales: Boolean(dnaItem.targetId) && valPromoteSales,
        dealTitle: valDealTitle.trim(),
        dealValue: Number.isFinite(parsedVal) && parsedVal >= 0 ? parsedVal : 0,
        prepareRoomHandoff: valRoomHandoff,
      },
      "Opportunity DNA validated and downstream handoffs persisted.",
    );
    if (res) setActiveActionCard(null);
  }

  async function handleRejectSubmit(e: React.FormEvent, dnaItem: Item) {
    e.preventDefault();
    const res = await exec(
      "reject",
      {
        id: dnaItem.id,
        category: rejCategory,
        reason: rejReason.trim(),
        createFollowUpTask: rejCreateTask,
        revisitDate: rejRevisitDate.trim(),
      },
      "Opportunity DNA rejected and disconfirmation recorded.",
    );
    if (res) setActiveActionCard(null);
  }

  async function handleDisconfirmSubmit(e: React.FormEvent, dnaItem: Item) {
    e.preventDefault();
    const res = await exec(
      "add_disconfirmation",
      {
        id: dnaItem.id,
        category: disCategory,
        reason: disReason.trim(),
        source: disSource.trim() || "staff_review",
      },
      "Disconfirmation recorded and corroboration score recalculated.",
    );
    if (res) setActiveActionCard(null);
  }

  async function handleLogEvent(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "log_event",
      {
        targetId: evTargetId,
        title: evTitle.trim(),
        pattern: evPattern,
        observedAt: evObservedAt.trim(),
        deadlineDate: evDeadlineDate.trim(),
        prepLeadDays: Number(evPrepLeadDays) || 30,
        source: evSource.trim(),
        url: evUrl.trim(),
        evidence: evEvidence.trim(),
        budgetSignal: evBudgetSignal.trim(),
        outsourcingSignal: evOutsourcingSignal.trim(),
        contactName: evContactName.trim(),
        contactRole: evContactRole.trim(),
        crossIndustryFrom: evCrossFrom.trim(),
        crossIndustryTo: evCrossTo.trim(),
      },
      "Observed demand event logged and Opportunity DNA refreshed.",
    );
    if (res) {
      setEvTitle("");
      setEvSource("");
      setEvUrl("");
      setEvEvidence("");
      setEvBudgetSignal("");
      setEvOutsourcingSignal("");
      setEvContactName("");
      setEvContactRole("");
      setEvCrossFrom("");
      setEvCrossTo("");
      setTab("opportunities");
    }
  }

  async function handleSaveCrossMap(e: React.FormEvent) {
    e.preventDefault();
    const keywords = mapKeywords
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const roles = mapRoles
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (keywords.length === 0) {
      setFeedback({
        kind: "error",
        text: "Provide at least one comma-separated trigger keyword.",
      });
      return;
    }
    const res = await exec(
      "save_cross_industry",
      {
        ...(mapEditId ? { id: mapEditId } : {}),
        title: mapTitle.trim(),
        sourceIndustry: mapSourceInd.trim(),
        targetIndustry: mapTargetInd.trim(),
        sharedNeed: mapSharedNeed.trim(),
        triggerKeywords: keywords,
        targetRoles: roles,
        transferableProof: mapProof.trim(),
        pilotOfferTemplate: mapPilot.trim(),
        active: true,
      },
      "Cross-industry mapping saved.",
    );
    if (res) {
      setMapEditId(null);
      setMapTitle("");
      setMapSourceInd("");
      setMapTargetInd("");
      setMapSharedNeed("");
      setMapKeywords("");
      setMapRoles("");
      setMapProof("");
      setMapPilot("");
    }
  }

  function loadMapForEdit(item: Item) {
    setMapEditId(item.id);
    setMapTitle(item.title);
    setMapSourceInd(asStr(item.data.sourceIndustry));
    setMapTargetInd(asStr(item.data.targetIndustry));
    setMapSharedNeed(asStr(item.data.sharedNeed));
    setMapKeywords(asStrList(item.data.triggerKeywords).join(", "));
    setMapRoles(asStrList(item.data.targetRoles).join(", "));
    setMapProof(asStr(item.data.transferableProof));
    setMapPilot(asStr(item.data.pilotOfferTemplate));
  }

  const wfActive = derived.refreshWf?.status === "active";
  const wfCurrentInterval = derived.refreshWf
    ? asNum(asRec(derived.refreshWf.data.trigger).intervalMinutes, 0)
    : 0;

  return (
    <div className="space-y-4">
      {/* Operational Status Strip & Controls */}
      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="row">
            <span className="gtm-badge">
              Client Strategy:{" "}
              {derived.approvedDna
                ? `Approved (${derived.approvedDna.title})`
                : "Not approved"}
            </span>
            {derived.opportunities.length > 0 && (
              <span className="gtm-badge subtle">
                {derived.counts.total} buying signal(s) tracked
              </span>
            )}
          </div>

          <div className="row">
            {!derived.approvedDna && (
              <button type="button" onClick={() => go("dna")}>
                Set up Client Strategy
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() =>
                void exec(
                  "refresh",
                  { refreshSource: "manual" },
                  "Buying signals updated from active account evidence.",
                )
              }
            >
              <Sparkles className="h-3.5 w-3.5" />
              Find Opportunities
            </button>
          </div>
        </div>

        <details className="mt-3">
          <summary className="text-xs">
            Data sources &amp; auto-refresh details
          </summary>
          <div className="row mt-2 text-xs text-[var(--text-muted)]">
            <span className="gtm-badge subtle">
              Sources: {derived.feedCounts.signals} signals ·{" "}
              {derived.feedCounts.crm} CRM · {derived.feedCounts.relationships}{" "}
              relationships · {derived.feedCounts.radar} radar ·{" "}
              {derived.feedCounts.events} logged events
            </span>
            <span className="gtm-badge subtle">
              Auto-Refresh:{" "}
              {derived.refreshWf
                ? `${wfActive ? "Active" : "Paused"}${wfCurrentInterval > 0 ? ` (every ${wfCurrentInterval}m)` : ""}`
                : "Not configured"}
            </span>
          </div>
        </details>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: "Buying Signals",
              value: derived.counts.total,
              target: "opportunities" as DemandTab,
            },
            {
              label: "High Confidence",
              value: derived.counts.highConf,
              target: "opportunities" as DemandTab,
            },
            {
              label: "Validated",
              value: derived.counts.validated,
              target: "opportunities" as DemandTab,
            },
            {
              label: "Aging / Stale",
              value: derived.counts.stale,
              target: "opportunities" as DemandTab,
            },
            {
              label: "Buyer Calendar",
              value: derived.calendar.length,
              target: "calendar" as DemandTab,
            },
            {
              label: "Cross-Industry",
              value: derived.crossMaps.length,
              target: "mappings" as DemandTab,
            },
          ].map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() => setTab(kpi.target)}
              className="flex flex-col items-start rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-left"
            >
              <span className="text-[11px] text-[var(--text-muted)]">
                {kpi.label}
              </span>
              <span className="text-lg font-bold tabular-nums">
                {kpi.value}
              </span>
            </button>
          ))}
        </div>

        <div className="gtm-subtabs mt-3">
          {(
            [
              {
                key: "opportunities",
                label: "Buying Signals",
                icon: Sparkles,
                count: derived.counts.total,
              },
              {
                key: "events",
                label: "Log Demand Events",
                icon: Plus,
                count: derived.events.length,
              },
              {
                key: "calendar",
                label: "Future Buyer Calendar",
                icon: Calendar,
                count: derived.calendar.length,
              },
              {
                key: "mappings",
                label: "Cross-Industry & Auto-Refresh",
                icon: GitBranch,
                count: derived.crossMaps.length,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setTab(t.key)}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label} ({t.count})
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={
              feedback.kind === "error" ? "gtm-alert mt-3" : "gtm-notice mt-3"
            }
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* TAB 1: BUYING SIGNALS                                             */}
      {/* ================================================================= */}
      {tab === "opportunities" && (
        <section className="panel space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3>Buying Signals Queue</h3>
              <p className="muted">
                Spot why target accounts may buy now based on live signals, CRM
                history, and approved Client Strategy.
              </p>
            </div>
            {derived.opportunities.length > 0 && (
              <div className="row">
                <label>
                  Status
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="all">All ({derived.counts.total})</option>
                    <option value="open">Open ({derived.counts.open})</option>
                    <option value="validated">
                      Validated ({derived.counts.validated})
                    </option>
                    <option value="stale">
                      Stale ({derived.counts.stale})
                    </option>
                    <option value="rejected">
                      Rejected ({derived.counts.rejected})
                    </option>
                  </select>
                </label>
                <label>
                  Demand pattern
                  <select
                    value={patternFilter}
                    onChange={(e) => setPatternFilter(e.target.value)}
                  >
                    <option value="all">All 8 patterns</option>
                    {PATTERN_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {filteredOpportunities.length === 0 ? (
            <div className="gtm-notice space-y-3">
              <p>
                {derived.opportunities.length === 0
                  ? "No buying signals generated yet. Scan your existing account research, signals, and CRM notes to surface new opportunities."
                  : "No buying signals match the current filter."}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void exec(
                      "refresh",
                      { refreshSource: "manual" },
                      "Buying signals updated from active account evidence.",
                    )
                  }
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Find Opportunities
                </button>
                <button type="button" onClick={() => setTab("events")}>
                  Log Observed Event
                </button>
                {derived.opportunities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setPatternFilter("all");
                    }}
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOpportunities.map((item) => {
                const d = item.data as Partial<OpportunityDnaData>;
                const corr = d.corroboration;
                const timing = d.timing;
                const decay = d.decay;
                const budget = d.budgetEvidence;
                const outsourcing = d.outsourcing;
                const pilot = d.pilotOffer;
                const rec = d.recommendedAction;
                const dnaAlign = d.dnaAlignment;
                const val = d.validation;
                const observedFacts: ObservedFact[] = Array.isArray(
                  d.observedFacts,
                )
                  ? d.observedFacts
                  : [];
                const hypotheses: DemandHypothesis[] = Array.isArray(
                  d.hypotheses,
                )
                  ? d.hypotheses
                  : [];
                const disconfirmations: DisconfirmationEntry[] = Array.isArray(
                  d.disconfirmations,
                )
                  ? d.disconfirmations
                  : [];
                const contacts: DemandContact[] = Array.isArray(d.contacts)
                  ? d.contacts
                  : [];
                const buyerRoles = Array.isArray(d.buyerRoles)
                  ? d.buyerRoles
                  : [];
                const breakdown: CorroborationBreakdown[] = Array.isArray(
                  corr?.breakdown,
                )
                  ? corr.breakdown
                  : [];
                const patterns = asStrList(d.patterns) as DemandPattern[];
                const crossMap = d.crossIndustryMapping as
                  CrossIndustryMappingEntry | null | undefined;
                const score = asNum(corr?.score, 0);
                const conf = asStr(corr?.confidence, "insufficient");
                const isCardAction = activeActionCard?.id === item.id;

                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-[var(--border)] bg-white p-4 space-y-3"
                  >
                    {/* Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="row">
                          <span
                            className={`gtm-badge ${
                              item.status === "rejected" ||
                              item.status === "stale"
                                ? "subtle"
                                : ""
                            }`}
                          >
                            {item.status.toUpperCase()}
                          </span>
                          <strong className="text-base">
                            {asStr(d.company, item.title)}
                          </strong>
                          <span className="gtm-badge">
                            Corroboration: {score}/100 ({conf})
                          </span>
                          {timing && (
                            <span className="gtm-badge subtle">
                              <Clock className="mr-1 h-3 w-3" />
                              {timing.urgency.replace("_", " ")} ·{" "}
                              {timing.decayStatus}
                            </span>
                          )}
                          {asNum(corr?.crmSignalCount, 0) > 0 && (
                            <span className="gtm-badge subtle">
                              CRM: {corr?.crmSignalCount}
                            </span>
                          )}
                          {asNum(corr?.relationshipSignalCount, 0) > 0 && (
                            <span className="gtm-badge subtle">
                              Relationships: {corr?.relationshipSignalCount}
                            </span>
                          )}
                        </div>
                        <div className="row">
                          {patterns.map((p) => (
                            <span
                              key={p}
                              className="rounded bg-[var(--bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                            >
                              {PATTERN_LABEL_MAP[p] ?? p}
                            </span>
                          ))}
                          {disconfirmations.length > 0 && (
                            <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                              {disconfirmations.length} disconfirmation(s)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="row">
                        {item.targetId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "refresh",
                                {
                                  targetId: item.targetId,
                                  refreshSource: "manual",
                                },
                                `Refreshed ${asStr(d.company, item.title)} ($0).`,
                              )
                            }
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Refresh
                          </button>
                        )}
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() => openValidateForm(item)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Validate
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openRejectForm(item)}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openDisconfirmForm(item)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Disconfirm
                        </button>
                      </div>
                    </div>

                    {/* Strict Evidence vs Hypothesis Separation */}
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                        <div className="flex items-center justify-between">
                          <strong className="text-xs uppercase tracking-wide text-[var(--accent)]">
                            Observed Evidence ({observedFacts.length})
                          </strong>
                          <span className="muted text-[11px]">
                            Decay factor: {decay ? decay.decayFactor : "—"}{" "}
                            (half-life {decay?.halfLifeDays ?? 30}d)
                          </span>
                        </div>
                        {observedFacts.length === 0 ? (
                          <p className="muted mt-1.5">
                            No observed signals recorded yet — abstaining from
                            corroborated claims.
                          </p>
                        ) : (
                          <ul className="mt-1.5 space-y-1 text-xs">
                            {observedFacts.slice(0, 5).map((f) => (
                              <li key={f.id}>
                                <strong>[{f.sourceLabel}]</strong> {f.summary}{" "}
                                <span className="muted">
                                  ({shortDate(f.observedAt)} ·{" "}
                                  {f.isFutureWindow
                                    ? "upcoming window"
                                    : `${f.ageDays}d old`}
                                  {" · "}wt {f.decayedWeight}/{f.weight})
                                </span>
                                {f.url && (
                                  <>
                                    {" "}
                                    <a
                                      href={f.url}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Source
                                    </a>
                                  </>
                                )}
                              </li>
                            ))}
                            {observedFacts.length > 5 && (
                              <li className="muted">
                                +{observedFacts.length - 5} more observed
                                fact(s)
                              </li>
                            )}
                          </ul>
                        )}
                      </div>

                      <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                        <strong className="text-xs uppercase tracking-wide text-amber-900">
                          Working Hypotheses (Unverified Until Validated)
                        </strong>
                        <ul className="mt-1.5 space-y-1.5 text-xs">
                          {hypotheses.map((h) => (
                            <li key={h.id}>
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-950">
                                {h.status} · {h.confidence}
                              </span>{" "}
                              {h.statement}
                              <div className="muted text-[11px]">
                                Basis: {h.basis}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Recommended Action + Handoff Links */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-xs">
                      <div>
                        <strong>Recommended Next Action:</strong>{" "}
                        {rec?.action || asStr(d.next)}
                        {rec?.rationale && (
                          <span className="muted"> — {rec.rationale}</span>
                        )}
                      </div>
                      <div className="row">
                        {rec?.targetSection && (
                          <button
                            type="button"
                            onClick={() => go(rec.targetSection)}
                          >
                            Open {rec.targetSection}
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                        {val?.dealId && (
                          <button type="button" onClick={() => go("sales")}>
                            Open Sales Deal
                          </button>
                        )}
                        {val?.roomReady && (
                          <button type="button" onClick={() => go("rooms")}>
                            Open Deal Room
                          </button>
                        )}
                      </div>
                    </div>

                    {val && val.status !== "pending" && (
                      <div className="gtm-notice text-xs">
                        <strong>
                          {val.status === "validated"
                            ? "Validated"
                            : "Rejected"}
                        </strong>{" "}
                        by {val.decidedBy || "staff"} on{" "}
                        {shortDate(val.decidedAt)}
                        {val.note ? ` — "${val.note}"` : ""}
                        {val.taskId ? ` · Task created` : ""}
                        {val.dealId ? ` · Sales deal linked` : ""}
                        {val.proposalId
                          ? ` · Buyer-safe pilot draft created (approve in Sales to share in Deal Rooms)`
                          : ""}
                      </div>
                    )}

                    {/* Inline Progressive Validation / Rejection / Disconfirmation Forms */}
                    {isCardAction && activeActionCard.mode === "validate" && (
                      <form
                        className="rounded-xl border border-[var(--accent)] bg-[var(--bg)] p-3 space-y-3"
                        onSubmit={(e) => void handleValidateSubmit(e, item)}
                      >
                        <div className="flex items-center justify-between">
                          <strong>
                            Validate Buying Signal &amp; Next Steps
                          </strong>
                          <button
                            type="button"
                            onClick={() => setActiveActionCard(null)}
                          >
                            Cancel
                          </button>
                        </div>
                        <label>
                          Validation note (observed confirmation or rationale)
                          <input
                            value={valNote}
                            onChange={(e) => setValNote(e.target.value)}
                            placeholder="Confirmed capacity gap on intro call; pilot scope aligned"
                          />
                        </label>
                        <div className="fields">
                          <label className="row">
                            <input
                              type="checkbox"
                              checked={valCreateTask}
                              onChange={(e) =>
                                setValCreateTask(e.target.checked)
                              }
                            />
                            Create follow-up task
                          </label>
                          {item.targetId && (
                            <label className="row">
                              <input
                                type="checkbox"
                                checked={valPromoteSales}
                                onChange={(e) =>
                                  setValPromoteSales(e.target.checked)
                                }
                              />
                              Promote to Sales deal & CRM activity
                            </label>
                          )}
                          <label className="row">
                            <input
                              type="checkbox"
                              checked={valRoomHandoff}
                              onChange={(e) =>
                                setValRoomHandoff(e.target.checked)
                              }
                            />
                            Draft buyer-safe pilot brief for Deal Rooms
                          </label>
                        </div>

                        {valCreateTask && (
                          <div className="fields">
                            <label>
                              Task title
                              <input
                                value={valTaskTitle}
                                onChange={(e) =>
                                  setValTaskTitle(e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Task owner
                              <select
                                value={isAssisted ? valTaskOwner : "staff"}
                                disabled={!isAssisted}
                                onChange={(e) =>
                                  setValTaskOwner(
                                    e.target.value === "client"
                                      ? "client"
                                      : "staff",
                                  )
                                }
                              >
                                <option value="staff">Staff</option>
                                {isAssisted && (
                                  <option value="client">
                                    Client (Assisted mode)
                                  </option>
                                )}
                              </select>
                            </label>
                            <label>
                              Due date
                              <input
                                type="date"
                                value={valTaskDue}
                                onChange={(e) => setValTaskDue(e.target.value)}
                              />
                            </label>
                          </div>
                        )}

                        {item.targetId && valPromoteSales && (
                          <div className="fields">
                            <label>
                              Sales deal title
                              <input
                                value={valDealTitle}
                                onChange={(e) =>
                                  setValDealTitle(e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Estimated deal value (INR, optional)
                              <input
                                type="number"
                                min={0}
                                value={valDealValue}
                                onChange={(e) =>
                                  setValDealValue(e.target.value)
                                }
                                placeholder="0"
                              />
                            </label>
                          </div>
                        )}

                        <div className="row">
                          <button
                            type="submit"
                            className="primary"
                            disabled={busy}
                          >
                            Confirm Validation & Persist Handoffs
                          </button>
                          <span className="muted">
                            Deal Room drafts stay in draft until explicitly
                            approved before external sharing.
                          </span>
                        </div>
                      </form>
                    )}

                    {isCardAction && activeActionCard.mode === "reject" && (
                      <form
                        className="rounded-xl border border-red-200 bg-red-50/40 p-3 space-y-3"
                        onSubmit={(e) => void handleRejectSubmit(e, item)}
                      >
                        <div className="flex items-center justify-between">
                          <strong>Dismiss Buying Signal</strong>
                          <button
                            type="button"
                            onClick={() => setActiveActionCard(null)}
                          >
                            Cancel
                          </button>
                        </div>
                        <div className="fields">
                          <label>
                            Disconfirmation category
                            <select
                              value={rejCategory}
                              onChange={(e) =>
                                setRejCategory(
                                  e.target.value as DisconfirmationCategory,
                                )
                              }
                            >
                              {DISCONFIRM_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Reason (required)
                            <input
                              required
                              minLength={3}
                              value={rejReason}
                              onChange={(e) => setRejReason(e.target.value)}
                              placeholder="Buyer confirmed 2-year incumbent lock-in until FY28"
                            />
                          </label>
                        </div>
                        <div className="fields">
                          <label className="row">
                            <input
                              type="checkbox"
                              checked={rejCreateTask}
                              onChange={(e) =>
                                setRejCreateTask(e.target.checked)
                              }
                            />
                            Schedule staff revisit task
                          </label>
                          {rejCreateTask && (
                            <label>
                              Revisit date
                              <input
                                type="date"
                                value={rejRevisitDate}
                                onChange={(e) =>
                                  setRejRevisitDate(e.target.value)
                                }
                              />
                            </label>
                          )}
                        </div>
                        <button
                          type="submit"
                          className="primary"
                          disabled={busy}
                        >
                          Confirm Rejection & Log Disconfirmation
                        </button>
                      </form>
                    )}

                    {isCardAction && activeActionCard.mode === "disconfirm" && (
                      <form
                        className="rounded-xl border border-amber-300 bg-amber-50/40 p-3 space-y-3"
                        onSubmit={(e) => void handleDisconfirmSubmit(e, item)}
                      >
                        <div className="flex items-center justify-between">
                          <strong>Add Disconfirming Evidence</strong>
                          <button
                            type="button"
                            onClick={() => setActiveActionCard(null)}
                          >
                            Cancel
                          </button>
                        </div>
                        <div className="fields">
                          <label>
                            Category
                            <select
                              value={disCategory}
                              onChange={(e) =>
                                setDisCategory(
                                  e.target.value as DisconfirmationCategory,
                                )
                              }
                            >
                              {DISCONFIRM_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Source
                            <input
                              value={disSource}
                              onChange={(e) => setDisSource(e.target.value)}
                              placeholder="discovery_call, crm, public_filing"
                            />
                          </label>
                        </div>
                        <label>
                          Observed disconfirming fact
                          <input
                            required
                            minLength={3}
                            value={disReason}
                            onChange={(e) => setDisReason(e.target.value)}
                            placeholder="Hiring freeze announced for Q2; external vendor spend paused"
                          />
                        </label>
                        <button
                          type="submit"
                          className="primary"
                          disabled={busy}
                        >
                          Record Disconfirmation & Recalculate Score
                        </button>
                      </form>
                    )}

                    {/* Progressive Disclosure: Full Buying Signal Details */}
                    <details>
                      <summary>
                        Full Buying Signal Details (Strategy, Buyer Roles,
                        Timing, Outsourcing, Budget, Pilot Offer &amp; Scoring)
                      </summary>
                      <div className="space-y-3 text-xs">
                        <div className="grid gap-3 md:grid-cols-3">
                          <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                            <strong>Client Strategy Alignment</strong>
                            <p className="muted mt-1">{dnaAlign?.rationale}</p>
                            {crossMap && (
                              <p className="mt-1">
                                <strong>Cross-Industry Bridge:</strong>{" "}
                                {crossMap.sourceIndustry} →{" "}
                                {crossMap.targetIndustry} ({crossMap.sharedNeed}
                                )
                              </p>
                            )}
                          </div>

                          <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                            <strong>Timing & Outsourcing</strong>
                            <p className="mt-1">
                              Window: {timing?.windowStart || "—"} to{" "}
                              {timing?.windowEnd || "—"}
                            </p>
                            <p className="muted">{timing?.rationale}</p>
                            <p className="mt-1">
                              <strong>
                                Outsourcing ({outsourcing?.likelihood}):
                              </strong>{" "}
                              {outsourcing?.makeVsBuyNote}
                            </p>
                          </div>

                          <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                            <strong>Budget Evidence ({budget?.status})</strong>
                            <p className="muted mt-1">{budget?.sourceNote}</p>
                            {budget?.estimatedValueInr ? (
                              <p className="mt-1 font-semibold">
                                Observed estimate: INR{" "}
                                {budget.estimatedValueInr.toLocaleString(
                                  "en-IN",
                                )}
                              </p>
                            ) : null}
                            {budget?.signals?.length ? (
                              <ul className="mt-1 list-disc pl-4">
                                {budget.signals.map((s, idx) => (
                                  <li key={idx}>{s}</li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                            <strong>
                              Buyer Roles & Contacts ({contacts.length} mapped)
                            </strong>
                            <ul className="mt-1 space-y-1">
                              {buyerRoles.map((r, idx) => (
                                <li key={idx}>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      r.coverage === "covered"
                                        ? "bg-emerald-100 text-emerald-900"
                                        : "bg-slate-100 text-slate-700"
                                    }`}
                                  >
                                    {r.coverage}
                                  </span>{" "}
                                  <strong>{r.role}</strong>
                                  {r.contactName
                                    ? ` — ${r.contactName}`
                                    : " — unmapped"}
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                            <strong>Pilot Offer ({pilot?.deliveryMode})</strong>
                            <p className="mt-1 font-semibold">{pilot?.title}</p>
                            <p className="muted">{pilot?.scope}</p>
                            <p className="mt-1">
                              <strong>Duration:</strong> {pilot?.duration}
                            </p>
                            <p>
                              <strong>Proof:</strong> {pilot?.proofPoint}
                            </p>
                            <p>
                              <strong>CTA:</strong> {pilot?.cta}
                            </p>
                          </div>
                        </div>

                        <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong>
                              Transparent Corroboration Breakdown (Score {score}
                              /100 · Raw {corr?.rawScore ?? score}/100)
                            </strong>
                            <span className="muted">{decay?.note}</span>
                          </div>
                          <div className="gtm-table-wrap mt-2">
                            <table>
                              <thead>
                                <tr>
                                  <th>Factor</th>
                                  <th>Points</th>
                                  <th>Detail</th>
                                </tr>
                              </thead>
                              <tbody>
                                {breakdown.map((b, idx) => (
                                  <tr key={idx}>
                                    <td>{b.factor}</td>
                                    <td className="font-semibold">
                                      {b.points > 0 ? `+${b.points}` : b.points}
                                    </td>
                                    <td>{b.detail}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {disconfirmations.length > 0 && (
                            <div className="mt-2 rounded-lg border border-red-200 bg-red-50/40 p-2">
                              <strong className="inline-flex items-center gap-1 text-red-900">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Active Disconfirmations (
                                {disconfirmations.length})
                              </strong>
                              <ul className="mt-1 list-disc pl-4">
                                {disconfirmations.map((dis) => (
                                  <li key={dis.id}>
                                    <strong>[{dis.category}]</strong>{" "}
                                    {dis.reason}{" "}
                                    <span className="muted">
                                      (-{dis.penalty} pts · {dis.source} ·{" "}
                                      {shortDate(dis.recordedAt)})
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </div>
                    </details>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: LOG OBSERVED DEMAND EVENTS                                 */}
      {/* ================================================================= */}
      {tab === "events" && (
        <>
          <section className="panel">
            <h3>Log Observed Demand Event</h3>
            <p className="muted">
              Record concrete client or market events (product lifecycle, award
              subcontracting, hiring/outsourcing, incumbent displacement,
              champion moves, regulatory deadlines, buyer calendar windows, or
              cross-industry triggers). Linked targets refresh automatically
              with zero spend.
            </p>
            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => void handleLogEvent(e)}
            >
              <div className="fields">
                <label>
                  Target account (optional for market-wide deadlines)
                  <select
                    value={evTargetId}
                    onChange={(e) => setEvTargetId(e.target.value)}
                  >
                    <option value="">Market / Cohort-wide event</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company} ({t.review})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Demand pattern
                  <select
                    value={evPattern}
                    onChange={(e) =>
                      setEvPattern(e.target.value as DemandPattern)
                    }
                  >
                    {PATTERN_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Event title
                  <input
                    required
                    minLength={3}
                    maxLength={200}
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                    placeholder="ISO/CBAM audit deadline or Tier-1 EPC award"
                  />
                </label>
                <label>
                  Source attribution
                  <input
                    required
                    minLength={2}
                    maxLength={160}
                    value={evSource}
                    onChange={(e) => setEvSource(e.target.value)}
                    placeholder="Regulatory gazette, press release, CRM call"
                  />
                </label>
              </div>

              <label>
                Observed evidence (stick strictly to verifiable facts)
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={evEvidence}
                  onChange={(e) => setEvEvidence(e.target.value)}
                  placeholder="Quote or summarize what was actually observed, avoiding speculation."
                />
              </label>

              <div className="fields">
                <label>
                  Observed date (defaults today)
                  <input
                    type="date"
                    value={evObservedAt}
                    onChange={(e) => setEvObservedAt(e.target.value)}
                  />
                </label>
                <label>
                  Deadline / buyer window date (optional)
                  <input
                    type="date"
                    value={evDeadlineDate}
                    onChange={(e) => setEvDeadlineDate(e.target.value)}
                  />
                </label>
                <label>
                  Prep lead time (days before deadline)
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={evPrepLeadDays}
                    onChange={(e) => setEvPrepLeadDays(Number(e.target.value))}
                  />
                </label>
                <label>
                  Evidence URL (optional)
                  <input
                    type="url"
                    value={evUrl}
                    onChange={(e) => setEvUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </label>
              </div>

              <details>
                <summary>
                  Optional Structured Signals (Budget, Outsourcing, Contact,
                  Cross-Industry)
                </summary>
                <div className="fields">
                  <label>
                    Budget signal
                    <input
                      value={evBudgetSignal}
                      onChange={(e) => setEvBudgetSignal(e.target.value)}
                      placeholder="Approved capex INR 12 Cr for line expansion"
                    />
                  </label>
                  <label>
                    Outsourcing indicator
                    <input
                      value={evOutsourcingSignal}
                      onChange={(e) => setEvOutsourcingSignal(e.target.value)}
                      placeholder="Seeking external tier-2 fabrication partner"
                    />
                  </label>
                  <label>
                    Contact name
                    <input
                      value={evContactName}
                      onChange={(e) => setEvContactName(e.target.value)}
                      placeholder="VP Operations"
                    />
                  </label>
                  <label>
                    Contact role
                    <input
                      value={evContactRole}
                      onChange={(e) => setEvContactRole(e.target.value)}
                      placeholder="Head of Procurement"
                    />
                  </label>
                  <label>
                    Cross-industry source
                    <input
                      value={evCrossFrom}
                      onChange={(e) => setEvCrossFrom(e.target.value)}
                      placeholder="Automotive Precision"
                    />
                  </label>
                  <label>
                    Cross-industry target
                    <input
                      value={evCrossTo}
                      onChange={(e) => setEvCrossTo(e.target.value)}
                      placeholder="EV Powertrain / Aerospace"
                    />
                  </label>
                </div>
              </details>

              <div className="row">
                <button type="submit" className="primary" disabled={busy}>
                  <Plus className="h-3.5 w-3.5" />
                  Log Observed Event & Refresh DNA
                </button>
                <button type="button" onClick={() => go("discover")}>
                  Open Discover Signals
                </button>
                <button type="button" onClick={() => go("sales")}>
                  Open Sales / CRM
                </button>
                <button type="button" onClick={() => go("relationships")}>
                  Open Relationships
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h3>Logged Demand Events ({derived.events.length})</h3>
            {derived.events.length === 0 ? (
              <p className="muted mt-2">
                No manual demand events logged yet. Signals from Discover,
                Radar, Sales/CRM, and Relationships also feed the engine
                automatically.
              </p>
            ) : (
              <div className="gtm-table-wrap mt-3">
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Pattern</th>
                      <th>Account</th>
                      <th>Deadline</th>
                      <th>Source</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.events.map((ev) => {
                      const target = campaign.targets.find(
                        (t) => t.id === ev.targetId,
                      );
                      const pat = asStr(ev.data.pattern) as DemandPattern;
                      return (
                        <tr key={ev.id}>
                          <td>
                            <strong>{ev.title}</strong>
                            <div className="muted">
                              {asStr(ev.data.evidence)}
                            </div>
                          </td>
                          <td>{PATTERN_LABEL_MAP[pat] ?? pat}</td>
                          <td>{target?.company ?? "Market-wide"}</td>
                          <td>
                            {shortDate(asStr(ev.data.deadlineDate) || ev.due)}
                          </td>
                          <td>{asStr(ev.data.source)}</td>
                          <td>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "delete_event",
                                  { id: ev.id },
                                  "Demand event removed.",
                                )
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 3: FUTURE BUYER CALENDAR                                      */}
      {/* ================================================================= */}
      {tab === "calendar" && (
        <section className="panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3>Future Buyer Calendar</h3>
              <p className="muted">
                Forward-looking regulatory deadlines, procurement cycles,
                renewal windows, exhibitions, product milestones, and champion
                check-ins with pre-positioning lead times.
              </p>
            </div>
            <button type="button" onClick={() => setTab("events")}>
              <Plus className="h-3.5 w-3.5" />
              Add Calendar / Regulatory Deadline
            </button>
          </div>

          {derived.calendar.length === 0 ? (
            <p className="muted mt-3">
              No upcoming buyer calendar dates detected yet. Log a regulatory
              deadline, renewal window, or follow-up date to populate prep
              windows.
            </p>
          ) : (
            <div className="gtm-table-wrap mt-3">
              <table>
                <thead>
                  <tr>
                    <th>Expected Date</th>
                    <th>Prep Start</th>
                    <th>Status</th>
                    <th>Account / Cohort</th>
                    <th>Event & Pattern</th>
                    <th>Recommended Prep</th>
                  </tr>
                </thead>
                <tbody>
                  {derived.calendar.map((entry) => (
                    <tr key={entry.id}>
                      <td className="font-semibold">{entry.expectedDate}</td>
                      <td>{entry.prepStartDate}</td>
                      <td>
                        <span
                          className={`gtm-badge ${
                            entry.prepStatus === "future" ? "subtle" : ""
                          }`}
                        >
                          {entry.prepStatus === "overdue"
                            ? `${Math.abs(entry.daysUntil)}d overdue`
                            : entry.prepStatus === "prep_now"
                              ? `Prep now (${entry.daysUntil}d)`
                              : `In ${entry.daysUntil}d`}
                        </span>
                      </td>
                      <td>{entry.company}</td>
                      <td>
                        <strong>{entry.title}</strong>
                        <div className="muted">
                          {PATTERN_LABEL_MAP[entry.pattern] ?? entry.pattern} ·{" "}
                          {entry.source}
                        </div>
                      </td>
                      <td>{entry.recommendedPrep}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 4: CROSS-INDUSTRY MAPPINGS & ZERO-SPEND AUTO-REFRESH          */}
      {/* ================================================================= */}
      {tab === "mappings" && (
        <>
          <section className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3>Ongoing Automatic Refresh (Zero-Spend Command Workflow)</h3>
                <p className="muted">
                  Opt-in Command workflow that runs <code>demand:refresh</code>{" "}
                  on schedule to recompute corroboration, time decay,
                  CRM/relationship feeds, and buyer calendar alerts without
                  external API spend.
                </p>
              </div>
              <button type="button" onClick={() => go("command")}>
                Open Command Workflows
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {derived.refreshWf && (
              <div className="gtm-notice text-xs">
                <strong>{derived.refreshWf.title}</strong> · Status:{" "}
                <strong>{derived.refreshWf.status}</strong> · Interval:{" "}
                {wfCurrentInterval > 0 ? `${wfCurrentInterval} min` : "manual"}{" "}
                · Runs: {asNum(derived.refreshWf.data.runCount, 0)} · Last run:{" "}
                {shortDate(asStr(derived.refreshWf.data.lastRunAt))}
              </div>
            )}

            <div className="fields">
              <label>
                Refresh cadence
                <select
                  value={wfInterval}
                  onChange={(e) => setWfInterval(Number(e.target.value))}
                >
                  <option value={360}>Every 6 hours</option>
                  <option value={720}>Every 12 hours</option>
                  <option value={1440}>Daily (24 hours)</option>
                  <option value={10080}>Weekly</option>
                </select>
              </label>
              <label>
                Max targets per scheduled run
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={wfMaxTargets}
                  onChange={(e) => setWfMaxTargets(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void exec(
                    "setup_refresh_workflow",
                    {
                      intervalMinutes: wfInterval,
                      activate: true,
                      maxTargetsPerRun: wfMaxTargets,
                    },
                    "Zero-spend Opportunity DNA auto-refresh workflow activated.",
                  )
                }
              >
                <Layers className="h-3.5 w-3.5" />
                Save & Activate Zero-Spend Auto-Refresh
              </button>
              {derived.refreshWf && wfActive && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void exec(
                      "setup_refresh_workflow",
                      {
                        intervalMinutes: wfInterval,
                        activate: false,
                        maxTargetsPerRun: wfMaxTargets,
                      },
                      "Auto-refresh workflow paused.",
                    )
                  }
                >
                  Pause Auto-Refresh
                </button>
              )}
            </div>
          </section>

          <section className="panel space-y-3">
            <h3>
              {mapEditId
                ? "Edit Cross-Industry Mapping Rule"
                : "Cross-Industry Mapping Rules"}
            </h3>
            <p className="muted">
              Map proven capabilities and proof from one industry in your
              approved Business DNA to adjacent industries sharing the same
              operational trigger. Matched accounts surface clearly labelled
              cross-industry hypotheses.
            </p>

            <form
              className="space-y-3"
              onSubmit={(e) => void handleSaveCrossMap(e)}
            >
              <div className="fields">
                <label>
                  Rule name
                  <input
                    required
                    minLength={3}
                    value={mapTitle}
                    onChange={(e) => setMapTitle(e.target.value)}
                    placeholder="Auto Precision -> EV & Aerospace Subcontracting"
                  />
                </label>
                <label>
                  Source industry (proven capability)
                  <input
                    required
                    minLength={2}
                    value={mapSourceInd}
                    onChange={(e) => setMapSourceInd(e.target.value)}
                    placeholder="Automotive Precision"
                  />
                </label>
                <label>
                  Target industry (adjacent demand)
                  <input
                    required
                    minLength={2}
                    value={mapTargetInd}
                    onChange={(e) => setMapTargetInd(e.target.value)}
                    placeholder="EV Powertrain / Aerospace"
                  />
                </label>
                <label>
                  Trigger keywords (comma-separated)
                  <input
                    required
                    value={mapKeywords}
                    onChange={(e) => setMapKeywords(e.target.value)}
                    placeholder="npi, tooling, aluminum housing, as9100, tier-1"
                  />
                </label>
              </div>

              <div className="fields">
                <label>
                  Shared operational need
                  <input
                    required
                    minLength={4}
                    value={mapSharedNeed}
                    onChange={(e) => setMapSharedNeed(e.target.value)}
                    placeholder="Tight-tolerance prototype-to-production ramp under strict QA"
                  />
                </label>
                <label>
                  Target buyer roles (comma-separated, optional)
                  <input
                    value={mapRoles}
                    onChange={(e) => setMapRoles(e.target.value)}
                    placeholder="VP Manufacturing, Head of Sourcing"
                  />
                </label>
              </div>

              <div className="fields">
                <label>
                  Transferable proof point (optional)
                  <input
                    value={mapProof}
                    onChange={(e) => setMapProof(e.target.value)}
                    placeholder="Published zero-defect Tier-1 delivery case study"
                  />
                </label>
                <label>
                  Pilot offer template (optional)
                  <input
                    value={mapPilot}
                    onChange={(e) => setMapPilot(e.target.value)}
                    placeholder="3-week first-article qualification batch"
                  />
                </label>
              </div>

              <div className="row">
                <button type="submit" className="primary" disabled={busy}>
                  {mapEditId ? "Update Mapping Rule" : "Save Mapping Rule"}
                </button>
                {mapEditId && (
                  <button
                    type="button"
                    onClick={() => {
                      setMapEditId(null);
                      setMapTitle("");
                      setMapSourceInd("");
                      setMapTargetInd("");
                      setMapSharedNeed("");
                      setMapKeywords("");
                      setMapRoles("");
                      setMapProof("");
                      setMapPilot("");
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            {derived.crossMaps.length > 0 && (
              <div className="gtm-table-wrap mt-3">
                <table>
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>Bridge</th>
                      <th>Triggers</th>
                      <th>Transferable Proof</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.crossMaps.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong>{m.title}</strong>
                          <div className="muted">
                            {asStr(m.data.sharedNeed)}
                          </div>
                        </td>
                        <td>
                          {asStr(m.data.sourceIndustry)} →{" "}
                          {asStr(m.data.targetIndustry)}
                        </td>
                        <td>{asStrList(m.data.triggerKeywords).join(", ")}</td>
                        <td>{asStr(m.data.transferableProof) || "—"}</td>
                        <td>
                          <div className="row">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => loadMapForEdit(m)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "delete_cross_industry",
                                  { id: m.id },
                                  "Cross-industry mapping deleted.",
                                )
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
