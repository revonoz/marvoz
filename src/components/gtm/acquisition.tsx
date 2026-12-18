"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AcquisitionItemData,
  AcquisitionProgram,
  AcquisitionSource,
  AcquisitionStatus,
  AcquisitionSummary,
  ConfirmationStatus,
  EvidenceBasis,
  UrgencyTimeline,
} from "@/lib/gtm/acquisition";
import type { Item, Mode, PanelProps } from "@/lib/gtm/model";

type ViewTab = "funnel" | "intake";

const SOURCE_LABELS: Record<AcquisitionSource, string> = {
  audit_report: "Prospect Audit",
  enquiry: "Enquiry",
  signal: "Lab Signal",
  candidate: "Lab Candidate",
  lab_target: "Lab Target",
  live_discovery: "Live Discovery",
  manual: "Manual",
};

const PROGRAM_OPTIONS: Array<{ value: AcquisitionProgram; label: string }> = [
  { value: "acquisition", label: "Acquisition Program" },
  { value: "market_entry", label: "Market Entry Program" },
  { value: "dormant_recovery", label: "Dormant Recovery Program" },
  { value: "readiness", label: "GTM Readiness Program" },
];

const STATUS_LABELS: Record<AcquisitionStatus, string> = {
  review: "In Review",
  qualified: "Qualified",
  excluded: "Excluded",
};

const TIMELINE_LABELS: Record<UrgencyTimeline, string> = {
  "": "Not set",
  immediate_30d: "Immediate (< 30 days)",
  quarter_90d: "This quarter (30–90 days)",
  later: "Later (90+ days)",
  none: "No active timeline",
};

function safeHref(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function basisLabel(basis: EvidenceBasis | ConfirmationStatus): string {
  if (basis === "confirmed") return "Confirmed";
  if (basis === "estimated") return "Estimated";
  return "Unconfirmed";
}

function formatInr(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return "Not recorded";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function asAcquisitionData(item: Item): AcquisitionItemData {
  return item.data as unknown as AcquisitionItemData;
}

type QualifyDraft = {
  status: AcquisitionStatus;
  decisionRationale: string;
  nextStep: string;
  followUpDate: string;
  createFollowUpTask: boolean;
  industry: string;
  geography: string;
  needSummary: string;
  growthNotes: string;
  buyerName: string;
  buyerRole: string;
  buyerEmail: string;
  buyerPhone: string;
  buyerLinkedin: string;
  affordabilityStatus: ConfirmationStatus;
  confirmedBudgetInr: string;
  affordabilityNote: string;
  urgencyStatus: ConfirmationStatus;
  confirmedTimeline: UrgencyTimeline;
  urgencyNote: string;
  modeOverride: "auto" | Mode;
  programOverride: "auto" | AcquisitionProgram;
};

function draftFromItem(item: Item): QualifyDraft {
  const d = asAcquisitionData(item);
  return {
    status: (item.status as AcquisitionStatus) || "review",
    decisionRationale: d.decisionRationale || "",
    nextStep: d.nextStep || "",
    followUpDate: item.due || d.followUpDate || "",
    createFollowUpTask: false,
    industry: d.industry || "",
    geography: d.geography || "",
    needSummary: d.needSummary || "",
    growthNotes: d.growthNotes || "",
    buyerName: d.buyer?.name || "",
    buyerRole: d.buyer?.role || "",
    buyerEmail: d.buyer?.email || "",
    buyerPhone: d.buyer?.phone || "",
    buyerLinkedin: d.buyer?.linkedin || "",
    affordabilityStatus: d.affordability?.status || "unknown",
    confirmedBudgetInr:
      d.affordability?.confirmedBudgetInr !== null &&
      d.affordability?.confirmedBudgetInr !== undefined
        ? String(d.affordability.confirmedBudgetInr)
        : "",
    affordabilityNote: d.affordability?.confirmedNote || "",
    urgencyStatus: d.urgency?.status || "unknown",
    confirmedTimeline: d.urgency?.confirmedTimeline || "",
    urgencyNote: d.urgency?.confirmedNote || "",
    modeOverride: d.modeOverride || "auto",
    programOverride: d.programOverride || "auto",
  };
}

export default function AcquisitionPanel({
  campaign,
  role,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const [tab, setTab] = useState<ViewTab>("funnel");
  const [summary, setSummary] = useState<AcquisitionSummary | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AcquisitionStatus>(
    "all",
  );
  const [sourceFilter, setSourceFilter] = useState<"all" | AcquisitionSource>(
    "all",
  );
  const [industryFilter, setIndustryFilter] = useState("");
  const [geoFilter, setGeoFilter] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | Mode>("all");
  const [programFilter, setProgramFilter] = useState<
    "all" | AcquisitionProgram
  >("all");
  const [minScore, setMinScore] = useState(0);
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);

  // Selection & detail state
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [qualifyDraft, setQualifyDraft] = useState<QualifyDraft | null>(null);
  const [handoffNote, setHandoffNote] = useState("");
  const [followUpOutcome, setFollowUpOutcome] = useState("");
  const [followUpNextStep, setFollowUpNextStep] = useState("");
  const [followUpNextDate, setFollowUpNextDate] = useState("");
  const [followUpTaskId, setFollowUpTaskId] = useState("");

  // Intake: existing sources sync
  const [ingestSources, setIngestSources] = useState<
    Array<"audit_report" | "enquiry" | "signal" | "candidate" | "lab_target">
  >(["audit_report", "enquiry", "signal", "candidate", "lab_target"]);
  const [ingestIndustry, setIngestIndustry] = useState("");
  const [ingestGeo, setIngestGeo] = useState("");

  // Intake: manual company entry
  const [manualCompany, setManualCompany] = useState("");
  const [manualWebsite, setManualWebsite] = useState("");
  const [manualIndustry, setManualIndustry] = useState("");
  const [manualGeo, setManualGeo] = useState("");
  const [manualSize, setManualSize] = useState("");
  const [manualNeed, setManualNeed] = useState("");
  const [manualGrowth, setManualGrowth] = useState("");
  const [manualSourceNote, setManualSourceNote] = useState("Manual entry");
  const [manualBuyerName, setManualBuyerName] = useState("");
  const [manualBuyerRole, setManualBuyerRole] = useState("");
  const [manualBuyerEmail, setManualBuyerEmail] = useState("");
  const [manualBuyerPhone, setManualBuyerPhone] = useState("");
  const [manualBuyerLinkedin, setManualBuyerLinkedin] = useState("");
  const [manualAffStatus, setManualAffStatus] =
    useState<ConfirmationStatus>("unknown");
  const [manualAffBudget, setManualAffBudget] = useState("");
  const [manualAffNote, setManualAffNote] = useState("");
  const [manualUrgStatus, setManualUrgStatus] =
    useState<ConfirmationStatus>("unknown");
  const [manualUrgTimeline, setManualUrgTimeline] =
    useState<UrgencyTimeline>("");
  const [manualUrgNote, setManualUrgNote] = useState("");
  const [manualNextStep, setManualNextStep] = useState("");
  const [manualFollowUp, setManualFollowUp] = useState("");
  const [manualPromote, setManualPromote] = useState(false);

  // Intake: admin-authorized live discovery
  const [liveQuery, setLiveQuery] = useState("");
  const [liveIndustry, setLiveIndustry] = useState("");
  const [liveGeo, setLiveGeo] = useState("");
  const [liveProvider, setLiveProvider] = useState<"auto" | "exa" | "serpapi">(
    "auto",
  );
  const [liveLimit, setLiveLimit] = useState(8);
  const [liveAuthorized, setLiveAuthorized] = useState(false);

  // Run summary ONCE on mount (never loop; run() already refreshes workspace GET)
  const initializedRef = useRef<string>("");
  useEffect(() => {
    if (initializedRef.current === campaign.id) return;
    initializedRef.current = campaign.id;
    run("summary", {})
      .then((res) => {
        if (res && typeof res === "object") {
          setSummary(res as AcquisitionSummary);
        }
      })
      .catch(() => {});
  }, [campaign.id, run]);

  const acquisitionItems = useMemo(() => {
    return items
      .filter((it) => it.kind === "acquisition")
      .sort((a, b) => {
        const scoreDiff =
          (asAcquisitionData(b).score ?? 0) - (asAcquisitionData(a).score ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [items]);

  const openLabTasks = useMemo(
    () => items.filter((it) => it.kind === "task" && it.status === "open"),
    [items],
  );

  const observedIndustries = useMemo(() => {
    const set = new Set<string>();
    for (const it of acquisitionItems) {
      const ind = asAcquisitionData(it).industry?.trim();
      if (ind) set.add(ind);
    }
    return Array.from(set).sort();
  }, [acquisitionItems]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const indQ = industryFilter.trim().toLowerCase();
    const geoQ = geoFilter.trim().toLowerCase();

    return acquisitionItems.filter((it) => {
      const d = asAcquisitionData(it);
      if (statusFilter !== "all" && it.status !== statusFilter) return false;
      if (sourceFilter !== "all" && !(d.sources ?? []).includes(sourceFilter)) {
        return false;
      }
      if (modeFilter !== "all" && d.recommendedMode !== modeFilter) {
        return false;
      }
      if (programFilter !== "all" && d.recommendedProgram !== programFilter) {
        return false;
      }
      if (minScore > 0 && (d.score ?? 0) < minScore) return false;
      if (
        confirmedOnly &&
        d.affordability?.status !== "confirmed" &&
        d.urgency?.status !== "confirmed"
      ) {
        return false;
      }
      const due = it.due || d.followUpDate || "";
      if (
        dueOnly &&
        (!due || due.slice(0, 10) > todayIso || it.status === "excluded")
      ) {
        return false;
      }
      if (indQ && !(d.industry || "").toLowerCase().includes(indQ)) {
        return false;
      }
      if (geoQ && !(d.geography || "").toLowerCase().includes(geoQ)) {
        return false;
      }
      if (q) {
        const hay = [
          it.title,
          d.domain,
          d.industry,
          d.geography,
          d.service,
          d.buyer?.name,
          d.buyer?.email,
          d.nextStep,
          ...(d.reasons ?? []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    acquisitionItems,
    search,
    statusFilter,
    sourceFilter,
    industryFilter,
    geoFilter,
    modeFilter,
    programFilter,
    minScore,
    confirmedOnly,
    dueOnly,
    todayIso,
  ]);

  const selectedItem = useMemo(
    () => acquisitionItems.find((it) => it.id === selectedId) ?? null,
    [acquisitionItems, selectedId],
  );

  const selectedRelatedTasks = useMemo(() => {
    if (!selectedItem) return [];
    return openLabTasks.filter(
      (t) =>
        (selectedItem.targetId && t.targetId === selectedItem.targetId) ||
        t.data?.acquisitionItemId === selectedItem.id,
    );
  }, [openLabTasks, selectedItem]);

  const selectAccount = useCallback((item: Item) => {
    setSelectedId(item.id);
    setQualifyDraft(draftFromItem(item));
    setHandoffNote(asAcquisitionData(item).auditHandoff?.note || "");
    setFollowUpOutcome("");
    setFollowUpNextStep("");
    setFollowUpNextDate("");
    setFollowUpTaskId("");
  }, []);

  const stats = useMemo(() => {
    let qualified = 0;
    let review = 0;
    let excluded = 0;
    let promoted = 0;
    let handedOff = 0;
    let followUpsDue = 0;
    for (const it of acquisitionItems) {
      const d = asAcquisitionData(it);
      if (it.status === "qualified") qualified++;
      else if (it.status === "excluded") excluded++;
      else review++;
      if (it.targetId) promoted++;
      if (d.auditHandoff?.handedOffAt) handedOff++;
      const due = it.due || d.followUpDate || "";
      if (due && due.slice(0, 10) <= todayIso && it.status !== "excluded") {
        followUpsDue++;
      }
    }
    return {
      total: acquisitionItems.length,
      qualified,
      review,
      excluded,
      promoted,
      handedOff,
      followUpsDue,
    };
  }, [acquisitionItems, todayIso]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleIngestSource = (
    src: "audit_report" | "enquiry" | "signal" | "candidate" | "lab_target",
  ) => {
    setIngestSources((prev) =>
      prev.includes(src) ? prev.filter((s) => s !== src) : [...prev, src],
    );
  };

  async function onSyncExisting(sourcesOverride?: typeof ingestSources) {
    const activeSources = sourcesOverride ?? ingestSources;
    if (activeSources.length === 0) {
      setFeedback({ kind: "err", text: "Select at least one source to sync." });
      return;
    }
    setFeedback(null);
    try {
      const res = (await run("ingest", {
        sources: activeSources,
        industryFilter: ingestIndustry.trim(),
        geographyFilter: ingestGeo.trim(),
        limit: 50,
      })) as {
        added: number;
        updated: number;
        skippedExistingClients: number;
        skippedFiltered: number;
      };
      setFeedback({
        kind: "ok",
        text: `Synced existing sources: ${res.added} added, ${res.updated} updated${res.skippedExistingClients ? ` (${res.skippedExistingClients} active client domain(s) excluded for privacy)` : ""}.`,
      });
      setTab("funnel");
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not sync sources.",
      });
    }
  }

  async function onAddManual(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const budgetNum =
      manualAffBudget.trim() !== "" ? Number(manualAffBudget.trim()) : null;
    if (budgetNum !== null && (!Number.isInteger(budgetNum) || budgetNum < 0)) {
      setFeedback({
        kind: "err",
        text: "Confirmed budget must be a non-negative whole INR amount.",
      });
      return;
    }
    try {
      const res = (await run("add_manual", {
        company: manualCompany.trim(),
        website: manualWebsite.trim(),
        industry: manualIndustry.trim(),
        geography: manualGeo.trim(),
        companySize: manualSize.trim(),
        needSummary: manualNeed.trim(),
        growthNotes: manualGrowth.trim(),
        sourceNote: manualSourceNote.trim() || "Manual entry",
        buyerName: manualBuyerName.trim(),
        buyerRole: manualBuyerRole.trim(),
        buyerEmail: manualBuyerEmail.trim(),
        buyerPhone: manualBuyerPhone.trim(),
        buyerLinkedin: manualBuyerLinkedin.trim(),
        affordabilityStatus: manualAffStatus,
        confirmedBudgetInr: budgetNum,
        affordabilityNote: manualAffNote.trim(),
        urgencyStatus: manualUrgStatus,
        confirmedTimeline: manualUrgTimeline,
        urgencyNote: manualUrgNote.trim(),
        nextStep: manualNextStep.trim(),
        followUpDate: manualFollowUp,
        promoteToCampaign: manualPromote,
      })) as { item: Item; merged: boolean; promotedTargetId: string };

      setManualCompany("");
      setManualWebsite("");
      setManualIndustry("");
      setManualGeo("");
      setManualSize("");
      setManualNeed("");
      setManualGrowth("");
      setManualBuyerName("");
      setManualBuyerRole("");
      setManualBuyerEmail("");
      setManualBuyerPhone("");
      setManualBuyerLinkedin("");
      setManualAffStatus("unknown");
      setManualAffBudget("");
      setManualAffNote("");
      setManualUrgStatus("unknown");
      setManualUrgTimeline("");
      setManualUrgNote("");
      setManualNextStep("");
      setManualFollowUp("");
      setManualPromote(false);

      selectAccount(res.item);
      setTab("funnel");
      setFeedback({
        kind: "ok",
        text: `${res.merged ? "Merged into existing" : "Added"} ${res.item.title}${res.promotedTargetId ? " and promoted to Lab targets" : ""}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not add company.",
      });
    }
  }

  async function onLiveDiscover(e: React.FormEvent) {
    e.preventDefault();
    if (role !== "admin" || !liveAuthorized) return;
    setFeedback(null);
    try {
      const res = (await run("discover_live", {
        authorizeLiveSearch: true,
        query: liveQuery.trim(),
        industry: liveIndustry.trim(),
        geography: liveGeo.trim(),
        provider: liveProvider,
        limit: liveLimit,
      })) as {
        added: number;
        updated: number;
        skippedExistingClients: number;
        providersUsed: string[];
      };
      setLiveAuthorized(false);
      setTab("funnel");
      setFeedback({
        kind: "ok",
        text: `Live search (${res.providersUsed.join(", ")}) complete: ${res.added} added, ${res.updated} updated${res.skippedExistingClients ? `, ${res.skippedExistingClients} active client(s) excluded` : ""}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Live discovery search failed.",
      });
    }
  }

  async function onSaveQualification(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem || !qualifyDraft) return;
    setFeedback(null);
    const budgetNum =
      qualifyDraft.confirmedBudgetInr.trim() !== ""
        ? Number(qualifyDraft.confirmedBudgetInr.trim())
        : null;
    if (budgetNum !== null && (!Number.isInteger(budgetNum) || budgetNum < 0)) {
      setFeedback({
        kind: "err",
        text: "Confirmed budget must be a non-negative whole INR amount.",
      });
      return;
    }

    try {
      const res = (await run("qualify", {
        id: selectedItem.id,
        status: qualifyDraft.status,
        decisionRationale: qualifyDraft.decisionRationale.trim(),
        nextStep: qualifyDraft.nextStep.trim(),
        followUpDate: qualifyDraft.followUpDate,
        createFollowUpTask: qualifyDraft.createFollowUpTask,
        industry: qualifyDraft.industry.trim(),
        geography: qualifyDraft.geography.trim(),
        needSummary: qualifyDraft.needSummary.trim(),
        growthNotes: qualifyDraft.growthNotes.trim(),
        buyerName: qualifyDraft.buyerName.trim(),
        buyerRole: qualifyDraft.buyerRole.trim(),
        buyerEmail: qualifyDraft.buyerEmail.trim(),
        buyerPhone: qualifyDraft.buyerPhone.trim(),
        buyerLinkedin: qualifyDraft.buyerLinkedin.trim(),
        affordabilityStatus: qualifyDraft.affordabilityStatus,
        confirmedBudgetInr: budgetNum,
        affordabilityNote: qualifyDraft.affordabilityNote.trim(),
        urgencyStatus: qualifyDraft.urgencyStatus,
        confirmedTimeline: qualifyDraft.confirmedTimeline,
        urgencyNote: qualifyDraft.urgencyNote.trim(),
        modeOverride: qualifyDraft.modeOverride,
        programOverride: qualifyDraft.programOverride,
      })) as { item: Item; taskId: string; promotionNote: string };

      setQualifyDraft(draftFromItem(res.item));
      setFeedback({
        kind: "ok",
        text: `Saved qualification (${STATUS_LABELS[qualifyDraft.status]}). ${res.promotionNote}${res.taskId ? " Created Lab follow-up task." : ""}`.trim(),
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not save qualification decision.",
      });
    }
  }

  async function onPromoteIds(ids: string[]) {
    if (ids.length === 0) return;
    setFeedback(null);
    try {
      const res = (await run("promote", { ids })) as {
        promoted: Array<{ company: string }>;
        linkedExisting: Array<{ company: string }>;
        skipped: Array<{ company: string; reason: string }>;
      };
      setCheckedIds((prev) => prev.filter((id) => !ids.includes(id)));
      const parts: string[] = [];
      if (res.promoted.length) parts.push(`${res.promoted.length} promoted`);
      if (res.linkedExisting.length) {
        parts.push(
          `${res.linkedExisting.length} linked to existing Lab target`,
        );
      }
      if (res.skipped.length) {
        parts.push(`${res.skipped.length} skipped (${res.skipped[0].reason})`);
      }
      setFeedback({
        kind:
          res.skipped.length &&
          !res.promoted.length &&
          !res.linkedExisting.length
            ? "err"
            : "ok",
        text: `Campaign promotion: ${parts.join(", ") || "no changes"}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not promote targets.",
      });
    }
  }

  async function onHandoffAudit(id: string, note: string, navigate: boolean) {
    setFeedback(null);
    try {
      await run("handoff_audit", { id, note: note.trim(), createTask: true });
      setFeedback({
        kind: "ok",
        text: "Handed off to Growth Audits (Lab target linked and audit task ready).",
      });
      if (navigate) {
        go("audits");
      }
    } catch (err) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Could not hand off to Audits.",
      });
    }
  }

  async function onCompleteFollowUp(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem || !followUpOutcome.trim()) return;
    setFeedback(null);
    try {
      const res = (await run("complete_followup", {
        id: selectedItem.id,
        outcome: followUpOutcome.trim(),
        nextStep: followUpNextStep.trim(),
        nextFollowUpDate: followUpNextDate,
        taskId: followUpTaskId,
      })) as { item: Item };
      setQualifyDraft(draftFromItem(res.item));
      setFollowUpOutcome("");
      setFollowUpNextStep("");
      setFollowUpNextDate("");
      setFollowUpTaskId("");
      setFeedback({ kind: "ok", text: "Follow-up outcome recorded." });
    } catch (err) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not log follow-up outcome.",
      });
    }
  }

  async function onRecompute(id?: string) {
    setFeedback(null);
    try {
      const res = (await run("recompute", id ? { id } : {})) as {
        updatedCount: number;
      };
      setFeedback({
        kind: "ok",
        text: `Re-evaluated Marvoz 25/20/20/15/10/10 rubric for ${res.updatedCount} account(s).`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not refresh scores.",
      });
    }
  }

  async function onRemoveItem(id: string) {
    if (role !== "admin") return;
    setFeedback(null);
    try {
      await run("remove", { id });
      if (selectedId === id) {
        setSelectedId("");
        setQualifyDraft(null);
      }
      setCheckedIds((prev) => prev.filter((x) => x !== id));
      setFeedback({ kind: "ok", text: "Acquisition record removed." });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not remove record.",
      });
    }
  }

  const selectedData = selectedItem ? asAcquisitionData(selectedItem) : null;

  return (
    <div className="gtm">
      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={feedback.kind === "err" ? "gtm-alert" : "gtm-notice"}
        >
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Top Operational Strip */}
      <div className="panel">
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "flex-start" }}
        >
          <div className="row">
            <span className="gtm-badge">Leads: {stats.total}</span>
            <span className="gtm-badge">Qualified: {stats.qualified}</span>
            {stats.review > 0 && (
              <span className="gtm-badge subtle">
                In Review: {stats.review}
              </span>
            )}
            {stats.followUpsDue > 0 && (
              <span className="gtm-badge">
                Follow-ups Due: {stats.followUpsDue}
              </span>
            )}
          </div>

          <div
            className="gtm-subtabs"
            role="tablist"
            aria-label="Agency Leads views"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "funnel"}
              aria-current={tab === "funnel" ? "page" : undefined}
              onClick={() => setTab("funnel")}
            >
              Lead Pipeline ({stats.total})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "intake"}
              aria-current={tab === "intake" ? "page" : undefined}
              onClick={() => setTab("intake")}
            >
              Add or Import Leads
            </button>
          </div>
        </div>

        <details style={{ marginTop: ".75rem" }}>
          <summary>How lead scoring works</summary>
          <p className="muted">
            Leads are scored out of 100 based on current evidence across Need
            (25), Commercial Growth (20), Affordability (20), Urgency (15),
            Decision-Maker Access (10), and Recurring Fit (10). Active client
            domains are excluded automatically
            {summary
              ? ` (${summary.availableSources.existingClientDomainsGuarded} client domain(s) protected).`
              : "."}
          </p>
        </details>
      </div>

      {/* VIEW 1: FUNNEL & QUALIFICATION */}
      {tab === "funnel" && (
        <>
          <div className="panel">
            {acquisitionItems.length > 0 && (
              <>
                <div className="fields">
                  <label>
                    Search funnel
                    <input
                      type="search"
                      placeholder="Company, domain, buyer, reason…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>

                  <label>
                    Status
                    <select
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(
                          e.target.value as "all" | AcquisitionStatus,
                        )
                      }
                    >
                      <option value="all">All statuses</option>
                      <option value="review">In Review</option>
                      <option value="qualified">Qualified</option>
                      <option value="excluded">Excluded</option>
                    </select>
                  </label>

                  <label>
                    Source
                    <select
                      value={sourceFilter}
                      onChange={(e) =>
                        setSourceFilter(
                          e.target.value as "all" | AcquisitionSource,
                        )
                      }
                    >
                      <option value="all">All sources</option>
                      {Object.entries(SOURCE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    ICP Industry
                    <input
                      list="acq-industries"
                      placeholder="Any industry…"
                      value={industryFilter}
                      onChange={(e) => setIndustryFilter(e.target.value)}
                    />
                    <datalist id="acq-industries">
                      {observedIndustries.map((ind) => (
                        <option key={ind} value={ind} />
                      ))}
                    </datalist>
                  </label>

                  <label>
                    Target Market / Geo
                    <input
                      placeholder="India, US, Europe…"
                      value={geoFilter}
                      onChange={(e) => setGeoFilter(e.target.value)}
                    />
                  </label>

                  <label>
                    Recommended Mode
                    <select
                      value={modeFilter}
                      onChange={(e) =>
                        setModeFilter(e.target.value as "all" | Mode)
                      }
                    >
                      <option value="all">Managed & Assisted</option>
                      <option value="managed">Managed GTM</option>
                      <option value="assisted">Assisted GTM</option>
                    </select>
                  </label>

                  <label>
                    Recommended Program
                    <select
                      value={programFilter}
                      onChange={(e) =>
                        setProgramFilter(
                          e.target.value as "all" | AcquisitionProgram,
                        )
                      }
                    >
                      <option value="all">All programs</option>
                      {PROGRAM_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Min Fit Score
                    <select
                      value={String(minScore)}
                      onChange={(e) => setMinScore(Number(e.target.value))}
                    >
                      <option value="0">Any score (0+)</option>
                      <option value="35">35+ / 100</option>
                      <option value="55">55+ / 100</option>
                      <option value="70">70+ / 100</option>
                    </select>
                  </label>
                </div>

                <div
                  className="row"
                  style={{
                    marginTop: ".75rem",
                    justifyContent: "space-between",
                  }}
                >
                  <div className="row">
                    <label
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      <input
                        type="checkbox"
                        checked={confirmedOnly}
                        onChange={(e) => setConfirmedOnly(e.target.checked)}
                      />
                      Confirmed affordability or urgency only
                    </label>
                    <label
                      style={{ display: "inline-flex", alignItems: "center" }}
                    >
                      <input
                        type="checkbox"
                        checked={dueOnly}
                        onChange={(e) => setDueOnly(e.target.checked)}
                      />
                      Follow-ups due
                    </label>
                  </div>

                  <div className="row">
                    {checkedIds.length > 0 && (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => onPromoteIds(checkedIds)}
                      >
                        Promote Selected ({checkedIds.length}) to Lab Targets
                      </button>
                    )}
                    {acquisitionItems.length > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRecompute()}
                      >
                        Refresh Scores
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {filteredItems.length === 0 ? (
              <div
                className="gtm-notice"
                style={
                  acquisitionItems.length > 0
                    ? { marginTop: "1rem" }
                    : undefined
                }
              >
                {acquisitionItems.length === 0 ? (
                  <div
                    className="row"
                    style={{ justifyContent: "space-between", gap: "1rem" }}
                  >
                    <div>
                      <strong>No agency leads added yet</strong>
                      <p className="muted" style={{ marginTop: "0.2rem" }}>
                        Import prospective businesses from existing Company
                        Reports, inbound Enquiries, and signals, or add a
                        prospect manually.
                      </p>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          onSyncExisting([
                            "audit_report",
                            "enquiry",
                            "signal",
                            "candidate",
                            "lab_target",
                          ])
                        }
                      >
                        Sync Existing Sources
                      </button>
                      <button type="button" onClick={() => setTab("intake")}>
                        Add Lead Manually
                      </button>
                    </div>
                  </div>
                ) : (
                  <span>
                    No accounts match your active ICP/market filters (
                    {acquisitionItems.length} total in funnel).
                  </span>
                )}
              </div>
            ) : (
              <div className="gtm-table-wrap" style={{ marginTop: ".9rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all visible prospects"
                          checked={
                            filteredItems.length > 0 &&
                            filteredItems.every((i) =>
                              checkedIds.includes(i.id),
                            )
                          }
                          onChange={(e) =>
                            setCheckedIds(
                              e.target.checked
                                ? filteredItems.map((i) => i.id)
                                : [],
                            )
                          }
                        />
                      </th>
                      <th>Company & Sources</th>
                      <th>Fit Rubric</th>
                      <th>Affordability / Urgency</th>
                      <th>Recommended Offer</th>
                      <th>Decision & Follow-up</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((item) => {
                      const d = asAcquisitionData(item);
                      const href = safeHref(d.website);
                      const isSelected = selectedId === item.id;
                      const due = item.due || d.followUpDate || "";
                      const isOverdue =
                        Boolean(due) &&
                        due.slice(0, 10) <= todayIso &&
                        item.status !== "excluded";

                      return (
                        <tr
                          key={item.id}
                          style={
                            isSelected
                              ? { background: "var(--surface-muted)" }
                              : undefined
                          }
                        >
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${item.title}`}
                              checked={checkedIds.includes(item.id)}
                              onChange={() => toggleCheck(item.id)}
                            />
                          </td>
                          <td>
                            <strong>{item.title}</strong>
                            <div className="muted">
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {d.domain || d.website}
                                </a>
                              ) : (
                                d.domain
                              )}
                              {d.industry ? ` · ${d.industry}` : ""}
                              {d.geography ? ` · ${d.geography}` : ""}
                            </div>
                            <div
                              className="row"
                              style={{ marginTop: ".3rem", gap: ".3rem" }}
                            >
                              {(d.sources ?? []).map((src) => (
                                <span key={src} className="gtm-badge subtle">
                                  {SOURCE_LABELS[src] || src}
                                </span>
                              ))}
                              {item.targetId && (
                                <span className="gtm-badge">Lab Target</span>
                              )}
                              {d.auditHandoff?.handedOffAt && (
                                <span className="gtm-badge">Audits Ready</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <strong>{d.score ?? 0} / 100</strong>
                            <div className="muted">
                              Confirmed: {d.confirmedPoints ?? 0} · Est:{" "}
                              {d.estimatedPoints ?? 0}
                            </div>
                            {d.snapshot?.auditOverallScore !== null &&
                              d.snapshot?.auditOverallScore !== undefined && (
                                <div className="muted">
                                  Audit: {d.snapshot.auditOverallScore}/100 (
                                  {d.snapshot.auditGrade || "—"})
                                </div>
                              )}
                          </td>
                          <td>
                            <div>
                              <span
                                className={
                                  d.affordability?.status === "confirmed"
                                    ? "gtm-badge"
                                    : "gtm-badge subtle"
                                }
                              >
                                Affordability:{" "}
                                {basisLabel(
                                  d.affordability?.status || "unknown",
                                )}
                              </span>
                            </div>
                            <div style={{ marginTop: ".3rem" }}>
                              <span
                                className={
                                  d.urgency?.status === "confirmed"
                                    ? "gtm-badge"
                                    : "gtm-badge subtle"
                                }
                              >
                                Urgency:{" "}
                                {basisLabel(d.urgency?.status || "unknown")}
                              </span>
                            </div>
                          </td>
                          <td>
                            <strong>{d.service || "—"}</strong>
                            {d.buyer?.name && (
                              <div className="muted">
                                Contact: {d.buyer.name}
                                {d.buyer.role ? ` (${d.buyer.role})` : ""}
                              </div>
                            )}
                          </td>
                          <td>
                            <span
                              className={
                                item.status === "qualified"
                                  ? "gtm-badge"
                                  : "gtm-badge subtle"
                              }
                            >
                              {STATUS_LABELS[
                                (item.status as AcquisitionStatus) || "review"
                              ] || item.status}
                            </span>
                            {d.nextStep && (
                              <div
                                className="muted"
                                style={{ marginTop: ".25rem" }}
                              >
                                {d.nextStep}
                              </div>
                            )}
                            {due && (
                              <div
                                className="muted"
                                style={{
                                  fontWeight: isOverdue ? 650 : 400,
                                  color: isOverdue
                                    ? "#991b1b"
                                    : "var(--text-muted)",
                                }}
                              >
                                Follow-up: {due.slice(0, 10)}
                                {isOverdue ? " (due)" : ""}
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="row" style={{ gap: ".35rem" }}>
                              <button
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => selectAccount(item)}
                              >
                                {isSelected ? "Editing" : "Evaluate"}
                              </button>
                              {!item.targetId && item.status !== "excluded" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => onPromoteIds([item.id])}
                                >
                                  Promote
                                </button>
                              )}
                              {item.status !== "excluded" &&
                                (d.auditHandoff?.handedOffAt ? (
                                  <button
                                    type="button"
                                    onClick={() => go("audits")}
                                  >
                                    Open Audits
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      onHandoffAudit(item.id, "", true)
                                    }
                                  >
                                    Hand off to Audits
                                  </button>
                                ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* SELECTED ACCOUNT: 25/20/20/15/10/10 RUBRIC & QUALIFICATION EDITOR */}
          {selectedItem && selectedData && qualifyDraft && (
            <div className="panel">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                }}
              >
                <div>
                  <h3>
                    {selectedItem.title} — {selectedData.score}/100 Fit Rubric
                  </h3>
                  <p className="muted">
                    Confirmed evidence: {selectedData.confirmedPoints} pts ·
                    Estimated proxies: {selectedData.estimatedPoints} pts ·
                    Recommended: <strong>{selectedData.service}</strong>
                    {selectedItem.targetId
                      ? ` · Lab Target ID: ${selectedItem.targetId}`
                      : " · Not yet promoted to Lab targets"}
                  </p>
                </div>
                <div className="row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRecompute(selectedItem.id)}
                  >
                    Refresh Score
                  </button>
                  {!selectedItem.targetId &&
                    selectedItem.status !== "excluded" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onPromoteIds([selectedItem.id])}
                      >
                        Promote to Lab Targets
                      </button>
                    )}
                  {selectedItem.status !== "excluded" && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        onHandoffAudit(selectedItem.id, handoffNote, true)
                      }
                    >
                      {selectedData.auditHandoff?.handedOffAt
                        ? "Update & Open Audits"
                        : "Hand off to Audits"}
                    </button>
                  )}
                  {role === "admin" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRemoveItem(selectedItem.id)}
                    >
                      Remove
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId("");
                      setQualifyDraft(null);
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>

              <p className="muted" style={{ marginTop: ".45rem" }}>
                {selectedData.recommendationRationale} (Rubric score is not a
                forecast.)
              </p>

              {/* 6-Dimension Evidence Table */}
              <div className="gtm-table-wrap" style={{ marginTop: ".85rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Dimension</th>
                      <th>Score</th>
                      <th>Basis</th>
                      <th>Explanation & Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedData.dimensions ?? []).map((dim) => (
                      <tr key={dim.key}>
                        <td>
                          <strong>{dim.label}</strong>
                        </td>
                        <td>
                          {dim.score} / {dim.weight}
                        </td>
                        <td>
                          <span
                            className={
                              dim.basis === "confirmed"
                                ? "gtm-badge"
                                : "gtm-badge subtle"
                            }
                          >
                            {basisLabel(dim.basis)}
                          </span>
                        </td>
                        <td>
                          <div>{dim.explanation}</div>
                          {dim.evidence.length > 0 && (
                            <ul
                              className="muted"
                              style={{
                                margin: ".3rem 0 0 1.1rem",
                                listStyle: "disc",
                              }}
                            >
                              {dim.evidence.map((ev, idx) => {
                                const link = safeHref(ev.url);
                                return (
                                  <li key={idx}>
                                    <strong>{ev.source}</strong> ({ev.basis}):{" "}
                                    {ev.detail}{" "}
                                    {link && (
                                      <a
                                        href={link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        source
                                      </a>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Qualification Decision & Confirmed vs Estimated Form */}
              <form
                onSubmit={onSaveQualification}
                style={{ marginTop: "1rem", display: "grid", gap: ".9rem" }}
              >
                <div className="fields">
                  <label>
                    Qualification Decision
                    <select
                      value={qualifyDraft.status}
                      onChange={(e) =>
                        setQualifyDraft({
                          ...qualifyDraft,
                          status: e.target.value as AcquisitionStatus,
                        })
                      }
                    >
                      <option value="review">In Review</option>
                      <option value="qualified">
                        Qualified (auto-promotes to Lab Targets)
                      </option>
                      <option value="excluded">Excluded</option>
                    </select>
                  </label>

                  <label>
                    Next Step
                    <input
                      placeholder="e.g. Run growth audit & confirm Q1 budget with founder"
                      value={qualifyDraft.nextStep}
                      onChange={(e) =>
                        setQualifyDraft({
                          ...qualifyDraft,
                          nextStep: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label>
                    Follow-up Date
                    <input
                      type="date"
                      value={qualifyDraft.followUpDate}
                      onChange={(e) =>
                        setQualifyDraft({
                          ...qualifyDraft,
                          followUpDate: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>

                <label>
                  Decision Rationale
                  <textarea
                    rows={2}
                    placeholder="Why qualify, keep in review, or exclude…"
                    value={qualifyDraft.decisionRationale}
                    onChange={(e) =>
                      setQualifyDraft({
                        ...qualifyDraft,
                        decisionRationale: e.target.value,
                      })
                    }
                  />
                </label>

                {/* Separated Confirmed vs Estimated Affordability & Urgency */}
                <div className="fields">
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "12px",
                      padding: ".8rem",
                      background: "var(--bg)",
                    }}
                  >
                    <strong>
                      Affordability (max 20 — Confirmed vs Estimated)
                    </strong>
                    <p className="muted" style={{ margin: ".3rem 0 .6rem" }}>
                      Estimated proxy band:{" "}
                      <strong>
                        {selectedData.affordability?.estimatedBand || "unknown"}
                      </strong>
                      {selectedData.affordability?.estimatedSignals?.length
                        ? ` (${selectedData.affordability.estimatedSignals.slice(0, 2).join("; ")})`
                        : " (no public proxies)"}
                      . Estimates cap at 13/20 until confirmed.
                    </p>
                    <div className="fields">
                      <label>
                        Affordability Status
                        <select
                          value={qualifyDraft.affordabilityStatus}
                          onChange={(e) =>
                            setQualifyDraft({
                              ...qualifyDraft,
                              affordabilityStatus: e.target
                                .value as ConfirmationStatus,
                            })
                          }
                        >
                          <option value="unknown">Unconfirmed / Unknown</option>
                          <option value="estimated">Estimated only</option>
                          <option value="confirmed">
                            Confirmed with prospect
                          </option>
                        </select>
                      </label>
                      <label>
                        Confirmed Monthly Budget (INR)
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          placeholder="e.g. 120000"
                          value={qualifyDraft.confirmedBudgetInr}
                          onChange={(e) =>
                            setQualifyDraft({
                              ...qualifyDraft,
                              confirmedBudgetInr: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <label style={{ marginTop: ".55rem" }}>
                      Confirmed Affordability Evidence
                      <input
                        placeholder="Required if Confirmed without INR figure (e.g. Founder confirmed ₹1.5L/mo retainer room)"
                        value={qualifyDraft.affordabilityNote}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            affordabilityNote: e.target.value,
                          })
                        }
                      />
                    </label>
                    {selectedData.affordability?.status === "confirmed" && (
                      <p className="muted" style={{ marginTop: ".35rem" }}>
                        Recorded confirmed budget:{" "}
                        {formatInr(
                          selectedData.affordability.confirmedBudgetInr,
                        )}
                      </p>
                    )}
                  </div>

                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "12px",
                      padding: ".8rem",
                      background: "var(--bg)",
                    }}
                  >
                    <strong>Urgency (max 15 — Confirmed vs Estimated)</strong>
                    <p className="muted" style={{ margin: ".3rem 0 .6rem" }}>
                      Estimated timing signals:{" "}
                      {selectedData.urgency?.estimatedSignals?.length
                        ? selectedData.urgency.estimatedSignals
                            .slice(0, 2)
                            .join("; ")
                        : "None observed"}
                      . Estimates cap at 9/15 until confirmed.
                    </p>
                    <div className="fields">
                      <label>
                        Urgency Status
                        <select
                          value={qualifyDraft.urgencyStatus}
                          onChange={(e) =>
                            setQualifyDraft({
                              ...qualifyDraft,
                              urgencyStatus: e.target
                                .value as ConfirmationStatus,
                            })
                          }
                        >
                          <option value="unknown">Unconfirmed / Unknown</option>
                          <option value="estimated">Estimated only</option>
                          <option value="confirmed">
                            Confirmed with prospect
                          </option>
                        </select>
                      </label>
                      <label>
                        Confirmed Buying Timeline
                        <select
                          value={qualifyDraft.confirmedTimeline}
                          onChange={(e) =>
                            setQualifyDraft({
                              ...qualifyDraft,
                              confirmedTimeline: e.target
                                .value as UrgencyTimeline,
                            })
                          }
                        >
                          {Object.entries(TIMELINE_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label style={{ marginTop: ".55rem" }}>
                      Confirmed Urgency Evidence
                      <input
                        placeholder="e.g. Wants outbound live before Q2 trade show"
                        value={qualifyDraft.urgencyNote}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            urgencyNote: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                </div>

                {/* Progressive Disclosure: Discovery Notes, Buyer & Offer Override */}
                <details>
                  <summary>
                    Discovery notes, decision-maker contact & offer overrides
                  </summary>
                  <div className="fields">
                    <label>
                      Industry
                      <input
                        value={qualifyDraft.industry}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            industry: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Market / Geography
                      <input
                        value={qualifyDraft.geography}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            geography: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Delivery Mode Override
                      <select
                        value={qualifyDraft.modeOverride}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            modeOverride: e.target.value as "auto" | Mode,
                          })
                        }
                      >
                        <option value="auto">
                          Auto ({selectedData.recommendedMode})
                        </option>
                        <option value="managed">Managed GTM</option>
                        <option value="assisted">Assisted GTM</option>
                      </select>
                    </label>
                    <label>
                      Program Override
                      <select
                        value={qualifyDraft.programOverride}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            programOverride: e.target.value as
                              "auto" | AcquisitionProgram,
                          })
                        }
                      >
                        <option value="auto">Auto (evidence-based)</option>
                        {PROGRAM_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Decision-Maker Name
                      <input
                        value={qualifyDraft.buyerName}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            buyerName: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Role / Title
                      <input
                        value={qualifyDraft.buyerRole}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            buyerRole: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Email
                      <input
                        type="email"
                        value={qualifyDraft.buyerEmail}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            buyerEmail: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Phone
                      <input
                        value={qualifyDraft.buyerPhone}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            buyerPhone: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      LinkedIn URL (https://…)
                      <input
                        type="url"
                        placeholder="https://www.linkedin.com/in/…"
                        value={qualifyDraft.buyerLinkedin}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            buyerLinkedin: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="fields" style={{ marginTop: ".65rem" }}>
                    <label>
                      Confirmed Need Notes
                      <textarea
                        rows={2}
                        value={qualifyDraft.needSummary}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            needSummary: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Commercial Growth Notes
                      <textarea
                        rows={2}
                        value={qualifyDraft.growthNotes}
                        onChange={(e) =>
                          setQualifyDraft({
                            ...qualifyDraft,
                            growthNotes: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                </details>

                <div
                  className="row"
                  style={{ justifyContent: "space-between" }}
                >
                  <label
                    style={{ display: "inline-flex", alignItems: "center" }}
                  >
                    <input
                      type="checkbox"
                      checked={qualifyDraft.createFollowUpTask}
                      onChange={(e) =>
                        setQualifyDraft({
                          ...qualifyDraft,
                          createFollowUpTask: e.target.checked,
                        })
                      }
                    />
                    Also create an open Lab staff follow-up task
                  </label>
                  <button type="submit" className="primary" disabled={busy}>
                    Save Qualification & Re-score
                  </button>
                </div>
              </form>

              {/* Progressive Disclosure: Audit Handoff & Follow-up Log */}
              <div
                style={{
                  display: "grid",
                  gap: ".75rem",
                  marginTop: ".9rem",
                }}
              >
                <details>
                  <summary>
                    Hand off to Growth Audits
                    {selectedData.auditHandoff?.handedOffAt
                      ? ` (handed off ${selectedData.auditHandoff.handedOffAt.slice(0, 10)})`
                      : ""}
                  </summary>
                  <p className="muted" style={{ marginBottom: ".55rem" }}>
                    Links this prospect to Growth Lab targets (deduped), creates
                    an audit preparation task, and passes only public/domain and
                    safe prospect evidence to Audits.
                  </p>
                  <div className="fields">
                    <label>
                      Audit Handoff Brief / Focus
                      <input
                        placeholder="e.g. Focus on US market entry conversion & outbound readiness"
                        value={handoffNote}
                        onChange={(e) => setHandoffNote(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="row" style={{ marginTop: ".6rem" }}>
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || selectedItem.status === "excluded"}
                      onClick={() =>
                        onHandoffAudit(selectedItem.id, handoffNote, true)
                      }
                    >
                      Save Handoff & Open Audits
                    </button>
                    {selectedData.auditHandoff?.handedOffAt && (
                      <button type="button" onClick={() => go("audits")}>
                        Go to Audits
                      </button>
                    )}
                  </div>
                </details>

                <details>
                  <summary>
                    Follow-up outcome log (
                    {selectedData.followUpLog?.length ?? 0})
                  </summary>
                  <form
                    onSubmit={onCompleteFollowUp}
                    style={{ display: "grid", gap: ".65rem" }}
                  >
                    <div className="fields">
                      <label>
                        Follow-up Outcome
                        <input
                          required
                          placeholder="e.g. Spoke with VP Sales — requested Growth Audit next Tuesday"
                          value={followUpOutcome}
                          onChange={(e) => setFollowUpOutcome(e.target.value)}
                        />
                      </label>
                      <label>
                        Next Step
                        <input
                          placeholder="Updated next step…"
                          value={followUpNextStep}
                          onChange={(e) => setFollowUpNextStep(e.target.value)}
                        />
                      </label>
                      <label>
                        Next Follow-up Date
                        <input
                          type="date"
                          value={followUpNextDate}
                          onChange={(e) => setFollowUpNextDate(e.target.value)}
                        />
                      </label>
                      {selectedRelatedTasks.length > 0 && (
                        <label>
                          Mark Open Lab Task Done (optional)
                          <select
                            value={followUpTaskId}
                            onChange={(e) => setFollowUpTaskId(e.target.value)}
                          >
                            <option value="">None</option>
                            {selectedRelatedTasks.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.title}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="row">
                      <button type="submit" disabled={busy}>
                        Log Follow-up Outcome
                      </button>
                    </div>
                  </form>

                  {(selectedData.followUpLog ?? []).length > 0 && (
                    <ul
                      className="muted"
                      style={{
                        margin: ".7rem 0 0 1.1rem",
                        listStyle: "disc",
                      }}
                    >
                      {(selectedData.followUpLog ?? []).map((entry, idx) => (
                        <li key={idx}>
                          <strong>{entry.at.slice(0, 10)}</strong> (
                          {entry.actor}
                          ): {entry.outcome}
                          {entry.nextStep ? ` · Next: ${entry.nextStep}` : ""}
                          {entry.nextFollowUpDate
                            ? ` (Due ${entry.nextFollowUpDate})`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </div>
            </div>
          )}
        </>
      )}

      {/* VIEW 2: INTAKE & SOURCES */}
      {tab === "intake" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          {/* 1. Zero-Cost Sync from Existing Agency & Lab Sources */}
          <div className="panel">
            <h3>Sync Existing Agency Sources</h3>
            <p className="muted" style={{ marginTop: ".25rem" }}>
              Consolidates Marvoz public prospect audit reports, consented
              enquiries, and Growth Lab signals/candidates/targets into one
              deduped funnel. Other clients&apos; private workspace data is
              never read.
            </p>

            <div className="row" style={{ marginTop: ".75rem" }}>
              {(
                [
                  [
                    "audit_report",
                    `Prospect Audits (${summary?.availableSources.auditReports ?? "…"})`,
                  ],
                  [
                    "enquiry",
                    `Consented Enquiries (${summary?.availableSources.enquiries ?? "…"})`,
                  ],
                  [
                    "signal",
                    `Lab Signals (${summary?.availableSources.labSignals ?? "…"})`,
                  ],
                  [
                    "candidate",
                    `Lab Candidates (${summary?.availableSources.labCandidates ?? "…"})`,
                  ],
                  [
                    "lab_target",
                    `Lab Targets (${summary?.availableSources.labTargets ?? campaign.targets.length})`,
                  ],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  style={{ display: "inline-flex", alignItems: "center" }}
                >
                  <input
                    type="checkbox"
                    checked={ingestSources.includes(key)}
                    onChange={() => toggleIngestSource(key)}
                  />
                  {label}
                </label>
              ))}
            </div>

            <div className="fields" style={{ marginTop: ".75rem" }}>
              <label>
                Optional ICP Industry Filter
                <input
                  placeholder="e.g. Manufacturing, SaaS, Engineering"
                  value={ingestIndustry}
                  onChange={(e) => setIngestIndustry(e.target.value)}
                />
              </label>
              <label>
                Optional Target Market / Geo Filter
                <input
                  placeholder="e.g. India, Europe, North America"
                  value={ingestGeo}
                  onChange={(e) => setIngestGeo(e.target.value)}
                />
              </label>
            </div>

            <div className="row" style={{ marginTop: ".8rem" }}>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => onSyncExisting()}
              >
                Sync & Score Selected Sources
              </button>
            </div>
          </div>

          {/* 2. Manual Company Entry */}
          <div className="panel">
            <h3>Add Prospect Company Manually</h3>
            <p className="muted" style={{ marginTop: ".25rem" }}>
              Enter a prospect from referrals, events, or outbound research.
              Deduplicates automatically by root domain and evaluates the
              25/20/20/15/10/10 fit rubric.
            </p>

            <form
              onSubmit={onAddManual}
              style={{ marginTop: ".75rem", display: "grid", gap: ".8rem" }}
            >
              <div className="fields">
                <label>
                  Company Name *
                  <input
                    required
                    placeholder="Acme Industrial Systems"
                    value={manualCompany}
                    onChange={(e) => setManualCompany(e.target.value)}
                  />
                </label>
                <label>
                  Company Website *
                  <input
                    required
                    placeholder="https://acme-systems.com"
                    value={manualWebsite}
                    onChange={(e) => setManualWebsite(e.target.value)}
                  />
                </label>
                <label>
                  Industry
                  <input
                    placeholder="Precision Engineering, B2B SaaS…"
                    value={manualIndustry}
                    onChange={(e) => setManualIndustry(e.target.value)}
                  />
                </label>
                <label>
                  Target Market / Geography
                  <input
                    placeholder="India / Export to EU"
                    value={manualGeo}
                    onChange={(e) => setManualGeo(e.target.value)}
                  />
                </label>
                <label>
                  Source Note
                  <input
                    placeholder="Founder referral, trade show, inbound call…"
                    value={manualSourceNote}
                    onChange={(e) => setManualSourceNote(e.target.value)}
                  />
                </label>
                <label>
                  Next Step
                  <input
                    placeholder="Schedule discovery call"
                    value={manualNextStep}
                    onChange={(e) => setManualNextStep(e.target.value)}
                  />
                </label>
                <label>
                  Follow-up Date
                  <input
                    type="date"
                    value={manualFollowUp}
                    onChange={(e) => setManualFollowUp(e.target.value)}
                  />
                </label>
              </div>

              <label>
                Documented GTM Need (optional)
                <textarea
                  rows={2}
                  placeholder="Observed GTM bottleneck or buyer-stated challenge…"
                  value={manualNeed}
                  onChange={(e) => setManualNeed(e.target.value)}
                />
              </label>

              <details>
                <summary>
                  Optional buyer contact, growth notes & confirmed affordability
                  / urgency
                </summary>
                <div className="fields">
                  <label>
                    Company Size Band
                    <input
                      placeholder="e.g. 50–200 employees"
                      value={manualSize}
                      onChange={(e) => setManualSize(e.target.value)}
                    />
                  </label>
                  <label>
                    Buyer Name
                    <input
                      value={manualBuyerName}
                      onChange={(e) => setManualBuyerName(e.target.value)}
                    />
                  </label>
                  <label>
                    Buyer Role
                    <input
                      value={manualBuyerRole}
                      onChange={(e) => setManualBuyerRole(e.target.value)}
                    />
                  </label>
                  <label>
                    Buyer Email
                    <input
                      type="email"
                      value={manualBuyerEmail}
                      onChange={(e) => setManualBuyerEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    Buyer Phone
                    <input
                      value={manualBuyerPhone}
                      onChange={(e) => setManualBuyerPhone(e.target.value)}
                    />
                  </label>
                  <label>
                    Buyer LinkedIn (https://…)
                    <input
                      type="url"
                      value={manualBuyerLinkedin}
                      onChange={(e) => setManualBuyerLinkedin(e.target.value)}
                    />
                  </label>
                  <label>
                    Affordability Status
                    <select
                      value={manualAffStatus}
                      onChange={(e) =>
                        setManualAffStatus(e.target.value as ConfirmationStatus)
                      }
                    >
                      <option value="unknown">Unconfirmed / Unknown</option>
                      <option value="estimated">Estimated only</option>
                      <option value="confirmed">Confirmed with prospect</option>
                    </select>
                  </label>
                  <label>
                    Confirmed Monthly Budget (INR)
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={manualAffBudget}
                      onChange={(e) => setManualAffBudget(e.target.value)}
                    />
                  </label>
                  <label>
                    Confirmed Affordability Note
                    <input
                      value={manualAffNote}
                      onChange={(e) => setManualAffNote(e.target.value)}
                    />
                  </label>
                  <label>
                    Urgency Status
                    <select
                      value={manualUrgStatus}
                      onChange={(e) =>
                        setManualUrgStatus(e.target.value as ConfirmationStatus)
                      }
                    >
                      <option value="unknown">Unconfirmed / Unknown</option>
                      <option value="estimated">Estimated only</option>
                      <option value="confirmed">Confirmed with prospect</option>
                    </select>
                  </label>
                  <label>
                    Confirmed Timeline
                    <select
                      value={manualUrgTimeline}
                      onChange={(e) =>
                        setManualUrgTimeline(e.target.value as UrgencyTimeline)
                      }
                    >
                      {Object.entries(TIMELINE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Confirmed Urgency Note
                    <input
                      value={manualUrgNote}
                      onChange={(e) => setManualUrgNote(e.target.value)}
                    />
                  </label>
                </div>
                <label style={{ marginTop: ".6rem" }}>
                  Commercial Growth Notes
                  <textarea
                    rows={2}
                    placeholder="Expansion plans, new product lines, hiring…"
                    value={manualGrowth}
                    onChange={(e) => setManualGrowth(e.target.value)}
                  />
                </label>
              </details>

              <div className="row" style={{ justifyContent: "space-between" }}>
                <label style={{ display: "inline-flex", alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={manualPromote}
                    onChange={(e) => setManualPromote(e.target.checked)}
                  />
                  Promote immediately to Marvoz Agency target list
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  Add & Evaluate Company
                </button>
              </div>
            </form>
          </div>

          {/* 3. Explicit Admin-Authorized Live External Discovery */}
          <div className="panel">
            <h3>Automatic Live Discovery (Explicit Admin Authorization)</h3>
            {role !== "admin" ? (
              <p className="muted" style={{ marginTop: ".35rem" }}>
                Live external discovery search via configured providers (Exa /
                SerpApi) requires administrator authorization. Assigned Lab
                managers can sync existing sources, enter companies manually,
                qualify prospects, promote to Lab targets, and hand off to
                Audits.
              </p>
            ) : (
              <>
                <p className="muted" style={{ marginTop: ".25rem" }}>
                  Runs metered live search against existing configured providers
                  only when explicitly authorized below. Never runs on page
                  load; automatically excludes active Marvoz clients and Lab
                  exclusions.
                </p>

                {summary?.liveDiscovery.allowed && (
                  <div className="row" style={{ marginTop: ".55rem" }}>
                    <span className="gtm-badge subtle">
                      Exa:{" "}
                      {summary.liveDiscovery.providers.exa.configured
                        ? `Configured (${summary.liveDiscovery.providers.exa.remainingMonth} left this month)`
                        : "Not configured"}
                    </span>
                    <span className="gtm-badge subtle">
                      SerpApi:{" "}
                      {summary.liveDiscovery.providers.serpapi.configured
                        ? `Configured (${summary.liveDiscovery.providers.serpapi.remainingMonth} left this month)`
                        : "Not configured"}
                    </span>
                  </div>
                )}

                <form
                  onSubmit={onLiveDiscover}
                  style={{
                    marginTop: ".75rem",
                    display: "grid",
                    gap: ".8rem",
                  }}
                >
                  <div className="fields">
                    <label>
                      Search Query
                      <input
                        placeholder="e.g. Indian industrial robotics OEM expanding to Europe"
                        value={liveQuery}
                        onChange={(e) => setLiveQuery(e.target.value)}
                      />
                    </label>
                    <label>
                      ICP Industry
                      <input
                        placeholder="e.g. Industrial Automation, B2B SaaS"
                        value={liveIndustry}
                        onChange={(e) => setLiveIndustry(e.target.value)}
                      />
                    </label>
                    <label>
                      Target Market / Geography
                      <input
                        placeholder="e.g. India, Europe, US"
                        value={liveGeo}
                        onChange={(e) => setLiveGeo(e.target.value)}
                      />
                    </label>
                    <label>
                      Provider
                      <select
                        value={liveProvider}
                        onChange={(e) =>
                          setLiveProvider(
                            e.target.value as "auto" | "exa" | "serpapi",
                          )
                        }
                      >
                        <option value="auto">Auto (configured provider)</option>
                        <option value="exa">Exa</option>
                        <option value="serpapi">SerpApi</option>
                      </select>
                    </label>
                    <label>
                      Max Results (1–15)
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={liveLimit}
                        onChange={(e) =>
                          setLiveLimit(
                            Math.min(
                              15,
                              Math.max(1, Number(e.target.value) || 8),
                            ),
                          )
                        }
                      />
                    </label>
                  </div>

                  <label
                    style={{ display: "inline-flex", alignItems: "center" }}
                  >
                    <input
                      type="checkbox"
                      checked={liveAuthorized}
                      onChange={(e) => setLiveAuthorized(e.target.checked)}
                    />
                    I explicitly authorize this live external discovery search
                    within configured monthly provider limits.
                  </label>

                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !liveAuthorized}
                    >
                      Run Admin-Authorized Live Search
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
