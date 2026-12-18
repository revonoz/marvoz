"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Item, Mode, PanelProps } from "@/lib/gtm/model";
import type {
  AuditDimensionKey,
  AuditsSummaryResult,
  EvidenceCategory,
  GrowthAuditData,
  RoadmapAction,
  RoadmapPhase,
  ScenarioAssumptions,
  ScenarioCase,
  ScenarioCurrency,
  ServiceRecommendation,
  SuppliedEvidence,
} from "@/lib/gtm/audits";

type TabKey = "sources" | "analysis" | "scenarios" | "plan" | "artifact";

const DIMENSION_ORDER: readonly AuditDimensionKey[] = [
  "segmentsGeographies",
  "proofTrust",
  "buyerObjections",
  "conversionFunnel",
  "nurtureRecovery",
  "partnerships",
] as const;

const EVIDENCE_CATEGORY_LABELS: Record<EvidenceCategory, string> = {
  segments_geographies: "Segments & Geographies",
  proof_trust: "Proof & Trust",
  objections: "Buyer Objections",
  conversion_funnel: "Conversion & Funnel",
  nurture_recovery: "Nurture & Recovery",
  partnerships: "Partnerships & Channels",
  commercial_context: "Commercial Context",
};

const PHASE_LABELS: Record<RoadmapPhase, string> = {
  days_1_30: "Days 1–30 · Foundation & Quick Fixes",
  days_31_60: "Days 31–60 · Proof, Outbound & Nurture",
  days_61_90: "Days 61–90 · Segment Expansion & Partnerships",
};

const CLIENT_DISCLAIMER =
  "Illustrative planning estimate based on editable assumptions — NOT verified financial losses, audited funnel metrics, or guaranteed revenue. Confirm baseline traffic, conversion rates, and deal values directly with the prospect.";

const DEFAULT_ASSUMPTIONS: ScenarioAssumptions = {
  currency: "INR",
  monthlyTrafficOrReach: 2000,
  currentLeadRatePct: 1.2,
  leadToQualifiedPct: 30,
  qualifiedToWonPct: 20,
  avgDealValue: 400_000,
  recoveryLiftPct: 25,
  nurtureRecoveryDealsPerQuarter: 1,
  outboundMeetingsPerMonth: 4,
  assumptionsNote:
    "Editable baseline assumptions for scenario modeling only. Confirm actual metrics with the prospect.",
};

function formatCurrency(amount: number, currency: ScenarioCurrency): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return currency === "USD"
    ? `$${rounded.toLocaleString("en-US")}`
    : `₹${rounded.toLocaleString("en-IN")}`;
}

function computeScenarioPreview(a: ScenarioAssumptions) {
  const baseMonthlyLeads =
    (a.monthlyTrafficOrReach * a.currentLeadRatePct) / 100;
  const baseMonthlyQualified = (baseMonthlyLeads * a.leadToQualifiedPct) / 100;
  const winRate = a.qualifiedToWonPct / 100;

  const specs: Array<{
    key: ScenarioCase["key"];
    label: string;
    mult: number;
  }> = [
    { key: "conservative", label: "Conservative (0.5×)", mult: 0.5 },
    { key: "base", label: "Base Assumptions (1.0×)", mult: 1.0 },
    { key: "upside", label: "Upside (1.5×)", mult: 1.5 },
  ];

  const cases: ScenarioCase[] = specs.map(({ key, label, mult }) => {
    const funnelQual =
      baseMonthlyQualified * ((a.recoveryLiftPct * mult) / 100);
    const funnelPipe = funnelQual * a.avgDealValue;
    const outboundQual = a.outboundMeetingsPerMonth * mult;
    const outboundPipe = outboundQual * a.avgDealValue;
    const nurtureQtr = a.nurtureRecoveryDealsPerQuarter * mult * a.avgDealValue;
    const qtrRev = (funnelPipe + outboundPipe) * winRate * 3 + nurtureQtr;
    return {
      key,
      label,
      multiplier: mult,
      baselineMonthlyQualified: Number(baseMonthlyQualified.toFixed(2)),
      incrementalMonthlyQualified: Number(
        (funnelQual + outboundQual).toFixed(2),
      ),
      funnelIncrementalMonthlyPipeline: Math.round(funnelPipe),
      outboundIncrementalMonthlyPipeline: Math.round(outboundPipe),
      nurtureQuarterlyRevenue: Math.round(nurtureQtr),
      incrementalQuarterlyRevenue: Math.round(qtrRev),
      incrementalAnnualRevenue: Math.round(qtrRev * 4),
    };
  });

  const liftStepsPct = [
    Math.max(5, Math.round(a.recoveryLiftPct * 0.5)),
    Math.max(10, Math.round(a.recoveryLiftPct)),
    Math.max(15, Math.round(a.recoveryLiftPct * 1.5)),
  ];
  const dealValueSteps = [
    Math.max(0, Math.round(a.avgDealValue * 0.75)),
    Math.max(0, Math.round(a.avgDealValue)),
    Math.max(0, Math.round(a.avgDealValue * 1.25)),
  ];

  const rows = liftStepsPct.map((liftPct) => ({
    liftPct,
    cells: dealValueSteps.map((dealValue) => {
      const funnelQual = baseMonthlyQualified * (liftPct / 100);
      const totalPipe = (funnelQual + a.outboundMeetingsPerMonth) * dealValue;
      const annualRev =
        (totalPipe * winRate * 3 +
          a.nurtureRecoveryDealsPerQuarter * dealValue) *
        4;
      return {
        liftPct,
        dealValue,
        incrementalAnnualRevenue: Math.round(annualRev),
      };
    }),
  }));

  return { cases, liftStepsPct, dealValueSteps, rows };
}

function parseNonNeg(raw: string, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, n);
}

export default function AuditsPanel({
  campaign,
  role,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<TabKey>("sources");
  const [summary, setSummary] = useState<AuditsSummaryResult | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string>("");
  const [selectedAuditId, setSelectedAuditId] = useState<string>("");
  const [selectedReportId, setSelectedReportId] = useState<string>("");
  const [selectedOppIds, setSelectedOppIds] = useState<string[]>([]);
  const [currency, setCurrency] = useState<ScenarioCurrency>("INR");
  const [notice, setNotice] = useState("");
  const [localError, setLocalError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Supplied evidence draft state
  const [evCategory, setEvCategory] =
    useState<EvidenceCategory>("conversion_funnel");
  const [evTitle, setEvTitle] = useState("");
  const [evDetail, setEvDetail] = useState("");
  const [evSource, setEvSource] = useState("Discovery call");
  const [evUrl, setEvUrl] = useState("");
  const [suppliedList, setSuppliedList] = useState<SuppliedEvidence[]>([]);

  // Scenario assumptions draft state
  const [assumptions, setAssumptions] =
    useState<ScenarioAssumptions>(DEFAULT_ASSUMPTIONS);

  // Plan & service recommendation draft state
  const [roadmapDraft, setRoadmapDraft] = useState<RoadmapAction[]>([]);
  const [recDraft, setRecDraft] = useState<ServiceRecommendation>({
    mode: "managed",
    headline: "",
    rationale: "",
    scopeModules: [],
    bookingUrl: "",
    bookingCtaLabel: "Book a 20-minute Growth Audit Walkthrough",
  });
  const [scopeModulesInput, setScopeModulesInput] = useState("");

  // Add custom roadmap item form state
  const [newActPhase, setNewActPhase] = useState<RoadmapPhase>("days_1_30");
  const [newActTitle, setNewActTitle] = useState("");
  const [newActCategory, setNewActCategory] = useState("Conversion & Funnel");
  const [newActOwner, setNewActOwner] =
    useState<RoadmapAction["owner"]>("joint");
  const [newActRationale, setNewActRationale] = useState("");
  const [newActOutcome, setNewActOutcome] = useState("");

  // Safe artifact editor & pricing handoff state
  const [titleDraft, setTitleDraft] = useState("");
  const [textDraft, setTextDraft] = useState("");
  const [internalNotesDraft, setInternalNotesDraft] = useState("");
  const [aiFocus, setAiFocus] = useState("");
  const [handoffScope, setHandoffScope] = useState("");
  const [handoffNotes, setHandoffNotes] = useState("");

  const loadedClientRef = useRef<string>("");

  const refreshSummary = useCallback(
    async (targetId?: string) => {
      try {
        const res = (await run("summary", targetId ? { targetId } : {})) as
          AuditsSummaryResult | undefined;
        if (res && Array.isArray(res.targets)) {
          setSummary(res);
          setSelectedTargetId((prev) => {
            if (prev && res.targets.some((t) => t.id === prev)) return prev;
            return res.targets[0]?.id ?? "";
          });
        }
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : "Could not load audits summary.",
        );
      }
    },
    [run],
  );

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    void refreshSummary();
  }, [campaign.id, refreshSummary]);

  const audits = useMemo(
    () =>
      items
        .filter((i) => i.kind === "growth_audit")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [items],
  );

  const targets = useMemo(() => summary?.targets ?? [], [summary]);
  const selectedTarget = useMemo(
    () => targets.find((t) => t.id === selectedTargetId) ?? targets[0] ?? null,
    [targets, selectedTargetId],
  );

  const targetAudits = useMemo(
    () =>
      selectedTarget
        ? audits.filter((a) => a.targetId === selectedTarget.id)
        : audits,
    [audits, selectedTarget],
  );

  const activeAudit: Item | null = useMemo(() => {
    if (selectedAuditId) {
      const found = audits.find((a) => a.id === selectedAuditId);
      if (found && (!selectedTarget || found.targetId === selectedTarget.id)) {
        return found;
      }
    }
    return targetAudits[0] ?? null;
  }, [audits, selectedAuditId, selectedTarget, targetAudits]);

  const activeData = activeAudit
    ? (activeAudit.data as unknown as GrowthAuditData)
    : null;

  // Sync editor buffers only when active target or activeAudit identity/version changes
  const syncedKeyRef = useRef<string>("");
  useEffect(() => {
    const key = activeAudit
      ? `${activeAudit.id}:${activeAudit.updatedAt}`
      : `empty:${selectedTarget?.id ?? ""}`;
    if (syncedKeyRef.current === key) return;
    syncedKeyRef.current = key;

    if (!activeAudit || !activeData) {
      setSuppliedList([]);
      setSelectedOppIds([]);
      setSelectedReportId(selectedTarget?.matchedReports[0]?.id ?? "");
      setAssumptions(DEFAULT_ASSUMPTIONS);
      setCurrency("INR");
      setRoadmapDraft([]);
      setRecDraft({
        mode: "managed",
        headline: selectedTarget
          ? `Recommended: Marvoz Managed GTM for ${selectedTarget.company}`
          : "",
        rationale: "",
        scopeModules: [],
        bookingUrl: summary?.bookingDefault ?? "",
        bookingCtaLabel: "Book a 20-minute Growth Audit Walkthrough",
      });
      setScopeModulesInput("");
      setTitleDraft("");
      setTextDraft("");
      setInternalNotesDraft("");
      setHandoffScope("");
      setHandoffNotes("");
      setConfirmDelete(false);
      return;
    }

    setSelectedAuditId(activeAudit.id);
    setSelectedReportId(
      activeData.matchedReportId || selectedTarget?.matchedReports[0]?.id || "",
    );
    setSelectedOppIds(activeData.connectedOpportunityIds ?? []);
    setSuppliedList(activeData.suppliedEvidence ?? []);
    const nextAssumptions =
      activeData.financialScenario?.assumptions ?? DEFAULT_ASSUMPTIONS;
    setAssumptions(nextAssumptions);
    setCurrency(nextAssumptions.currency);
    setRoadmapDraft(activeData.roadmap ?? []);
    const nextRec: ServiceRecommendation = activeData.recommendation ?? {
      mode: "managed",
      headline: `Recommended: Marvoz Managed GTM for ${activeData.company || ""}`,
      rationale: "",
      scopeModules: [],
      bookingUrl: summary?.bookingDefault ?? "",
      bookingCtaLabel: "Book a 20-minute Growth Audit Walkthrough",
    };
    setRecDraft(nextRec);
    setScopeModulesInput((nextRec.scopeModules ?? []).join("\n"));
    setTitleDraft(activeAudit.title);
    setTextDraft(activeData.text ?? "");
    setInternalNotesDraft(activeData.internalNotes ?? "");
    setHandoffScope(
      activeData.pricingHandoff?.scopeSummary ||
        (nextRec.scopeModules ?? []).join(" · "),
    );
    setHandoffNotes(activeData.pricingHandoff?.notes ?? "");
    setConfirmDelete(false);
  }, [activeAudit, activeData, selectedTarget, summary?.bookingDefault]);

  const liveScenario = useMemo(
    () => computeScenarioPreview(assumptions),
    [assumptions],
  );

  const sortedOpportunities = useMemo(() => {
    const list = summary?.opportunities ?? [];
    if (!selectedTarget) return list;
    return [...list].sort((a, b) => {
      const aMatch =
        a.targetId === selectedTarget.id ||
        a.suggestedForTarget ||
        a.title.toLowerCase().includes(selectedTarget.company.toLowerCase());
      const bMatch =
        b.targetId === selectedTarget.id ||
        b.suggestedForTarget ||
        b.title.toLowerCase().includes(selectedTarget.company.toLowerCase());
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [summary?.opportunities, selectedTarget]);

  const handleGenerate = async () => {
    if (!selectedTarget) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("generate", {
        ...(activeAudit && activeAudit.targetId === selectedTarget.id
          ? { id: activeAudit.id }
          : {}),
        targetId: selectedTarget.id,
        ...(selectedReportId ? { reportId: selectedReportId } : {}),
        opportunityIds: selectedOppIds,
        suppliedEvidence: suppliedList,
        currency,
        bookingUrl: recDraft.bookingUrl || summary?.bookingDefault || "",
        bookingCtaLabel:
          recDraft.bookingCtaLabel ||
          "Book a 20-minute Growth Audit Walkthrough",
        internalNotes: internalNotesDraft,
      })) as { item?: Item } | undefined;
      if (res?.item) {
        setSelectedAuditId(res.item.id);
        setNotice(
          `Generated growth audit for ${selectedTarget.company} from matched sources (no external calls required).`,
        );
        setTab("analysis");
      }
      await refreshSummary(selectedTarget.id);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not generate growth audit.",
      );
    }
  };

  const handleAddSuppliedEvidence = () => {
    setLocalError("");
    if (!evTitle.trim() || !evDetail.trim() || !evSource.trim()) {
      setLocalError("Add title, detail, and source for supplied evidence.");
      return;
    }
    if (evUrl.trim() && !/^https:\/\//i.test(evUrl.trim())) {
      setLocalError("Evidence URL must start with https:// (or leave blank).");
      return;
    }
    const nextItem: SuppliedEvidence = {
      id: `ev-${Date.now()}`,
      category: evCategory,
      title: evTitle.trim(),
      detail: evDetail.trim(),
      source: evSource.trim(),
      url: evUrl.trim(),
      observedAt: new Date().toISOString().slice(0, 10),
    };
    setSuppliedList((prev) => [...prev, nextItem]);
    setEvTitle("");
    setEvDetail("");
    setEvUrl("");
  };

  const handleSaveSources = async () => {
    if (!activeAudit) {
      await handleGenerate();
      return;
    }
    setLocalError("");
    setNotice("");
    try {
      await run("save", {
        id: activeAudit.id,
        suppliedEvidence: suppliedList,
        opportunityIds: selectedOppIds,
        reanalyze: true,
        regenerateText: true,
      });
      setNotice("Updated evidence & opportunities and refreshed analysis.");
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not save evidence.",
      );
    }
  };

  const handleSaveScenarios = async () => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    try {
      await run("save", {
        id: activeAudit.id,
        assumptions,
        regenerateText: true,
      });
      setNotice(
        "Saved editable scenario assumptions and refreshed the safe client-facing report.",
      );
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : "Could not save scenario assumptions.",
      );
    }
  };

  const handleSavePlanAndService = async () => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    const modules = scopeModulesInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const updatedRec: ServiceRecommendation = {
      ...recDraft,
      scopeModules: modules,
    };
    try {
      await run("save", {
        id: activeAudit.id,
        roadmap: roadmapDraft,
        recommendation: updatedRec,
        regenerateText: true,
      });
      setNotice(
        "Saved 90-day plan & service recommendation and updated draft report.",
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not save 90-day plan.",
      );
    }
  };

  const handleAddRoadmapAction = () => {
    setLocalError("");
    if (
      !newActTitle.trim() ||
      !newActRationale.trim() ||
      !newActOutcome.trim()
    ) {
      setLocalError("Fill in action title, rationale, and expected outcome.");
      return;
    }
    const next: RoadmapAction = {
      id: `act-custom-${Date.now()}`,
      phase: newActPhase,
      title: newActTitle.trim(),
      category: newActCategory.trim() || "Growth",
      owner: newActOwner,
      rationale: newActRationale.trim(),
      expectedOutcome: newActOutcome.trim(),
      sources: ["Staff plan edit"],
    };
    setRoadmapDraft((prev) => [...prev, next]);
    setNewActTitle("");
    setNewActRationale("");
    setNewActOutcome("");
  };

  const handleSaveArtifact = async (regenerateText = false) => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    const modules = scopeModulesInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await run("save", {
        id: activeAudit.id,
        title: titleDraft.trim() || activeAudit.title,
        ...(regenerateText ? { regenerateText: true } : { text: textDraft }),
        recommendation: { ...recDraft, scopeModules: modules },
        internalNotes: internalNotesDraft,
      });
      setNotice(
        regenerateText
          ? "Regenerated client-safe report from current analysis & scenarios (status: draft)."
          : "Saved draft artifact. Review and approve before sharing via Rooms.",
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not save artifact.",
      );
    }
  };

  const handleApprove = async () => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    try {
      // Save latest text edits first if modified, then explicitly approve
      if (
        textDraft.trim() !== (activeData?.text ?? "").trim() ||
        titleDraft.trim() !== activeAudit.title
      ) {
        await run("save", {
          id: activeAudit.id,
          title: titleDraft.trim() || activeAudit.title,
          text: textDraft,
          internalNotes: internalNotesDraft,
        });
      }
      await run("approve", {
        id: activeAudit.id,
        bookingUrl: recDraft.bookingUrl,
        bookingCtaLabel: recDraft.bookingCtaLabel,
      });
      setNotice(
        "Growth audit approved. You can now attach it as a buyer-safe snapshot in Rooms.",
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not approve growth audit.",
      );
    }
  };

  const handleReopen = async () => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    try {
      await run("reopen", { id: activeAudit.id });
      setNotice("Audit reopened as draft for editing.");
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not reopen audit.",
      );
    }
  };

  const handlePolishAi = async () => {
    if (!activeAudit || !isAdmin) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("polish_ai", {
        id: activeAudit.id,
        ...(aiFocus.trim() ? { focus: aiFocus.trim() } : {}),
      })) as { model?: string } | undefined;
      setNotice(
        `AI draft refreshed${res?.model ? ` (${res.model})` : ""}. Review carefully and approve before sharing.`,
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Optional AI polish failed.",
      );
    }
  };

  const handleHandoffPricing = async (openPricingAfter: boolean) => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    try {
      const res = (await run("handoff_pricing", {
        id: activeAudit.id,
        recommendedMode: recDraft.mode,
        scopeSummary: handoffScope.trim(),
        notes: handoffNotes.trim(),
      })) as { canOpenPricing?: boolean } | undefined;
      if (openPricingAfter && res?.canOpenPricing) {
        go("pricing");
        return;
      }
      setNotice(
        "Pricing handoff recorded and queued as an open Marvoz Agency task for proposal preparation.",
      );
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : "Could not complete pricing handoff.",
      );
    }
  };

  const handleDeleteAudit = async () => {
    if (!activeAudit) return;
    setLocalError("");
    setNotice("");
    try {
      await run("delete", { id: activeAudit.id });
      setSelectedAuditId("");
      setConfirmDelete(false);
      setNotice("Growth audit deleted.");
      await refreshSummary(selectedTarget?.id);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not delete audit.",
      );
    }
  };

  if (targets.length === 0 && summary) {
    return (
      <div className="panel">
        <p className="muted">
          No prospect targets in Marvoz Agency yet. Add or qualify target
          accounts first, then generate evidence-backed Growth Audits here.
        </p>
        <div className="row" style={{ marginTop: "0.85rem" }}>
          <button
            type="button"
            className="primary"
            onClick={() => go("acquisition")}
          >
            Open Agency Leads
          </button>
          <button type="button" onClick={() => go("discover")}>
            Find Accounts
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="gtm">
      {localError ? (
        <div role="alert" className="gtm-alert">
          {localError}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="gtm-notice">
          {notice}
        </div>
      ) : null}

      {/* Target & Source Match Selector */}
      <section
        className="panel"
        aria-label="Target selection and audit controls"
      >
        <div className="fields">
          <label>
            Marvoz Agency target account
            <select
              value={selectedTarget?.id ?? ""}
              disabled={busy || targets.length === 0}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTargetId(nextId);
                setSelectedAuditId("");
                setNotice("");
                setLocalError("");
                const nextTarget = targets.find((t) => t.id === nextId);
                setSelectedReportId(nextTarget?.matchedReports[0]?.id ?? "");
              }}
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.company} ({t.domain || "no domain"})
                  {t.latestAuditStatus ? ` · ${t.latestAuditStatus}` : ""}
                </option>
              ))}
            </select>
          </label>

          <label>
            Matched Digital Audit report
            <select
              value={selectedReportId}
              disabled={
                busy ||
                !selectedTarget ||
                selectedTarget.matchedReports.length === 0
              }
              onChange={(e) => setSelectedReportId(e.target.value)}
            >
              {selectedTarget && selectedTarget.matchedReports.length > 0 ? (
                selectedTarget.matchedReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.createdAt.slice(0, 10)} · {r.overallScore}/100 ({r.grade}
                    ) · {r.competitorCount} peer(s)
                    {r.hasSalesResearch ? " · +Research" : ""}
                  </option>
                ))
              ) : (
                <option value="">
                  No digital audit report matched for domain
                </option>
              )}
            </select>
          </label>

          <label>
            Scenario currency
            <select
              value={currency}
              disabled={busy}
              onChange={(e) => {
                const nextCur = e.target.value as ScenarioCurrency;
                setCurrency(nextCur);
                setAssumptions((prev) => ({ ...prev, currency: nextCur }));
              }}
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
            </select>
          </label>
        </div>

        {selectedTarget ? (
          <div
            className="row"
            style={{ marginTop: "0.85rem", justifyContent: "space-between" }}
          >
            <div className="row">
              <span className="gtm-badge">
                Digital Audits: {selectedTarget.matchedReports.length}
              </span>
              <span className="gtm-badge subtle">
                Sales Research:{" "}
                {selectedTarget.matchedReports.some((r) => r.hasSalesResearch)
                  ? "Ready"
                  : "Not found"}
              </span>
              <span className="gtm-badge subtle">
                Lab Research Rows: {selectedTarget.labResearchRowCount}
              </span>
              {selectedTarget.acquisition ? (
                <span className="gtm-badge subtle">
                  Acquisition: {selectedTarget.acquisition.status}
                  {selectedTarget.acquisition.score !== null
                    ? ` (${selectedTarget.acquisition.score})`
                    : ""}
                </span>
              ) : null}
              {activeAudit ? (
                <span className="gtm-badge">
                  Audit Status: {activeAudit.status.toUpperCase()}
                </span>
              ) : (
                <span className="gtm-badge subtle">No Audit Generated Yet</span>
              )}
            </div>

            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy || !selectedTarget}
                onClick={handleGenerate}
              >
                {activeAudit
                  ? "Rebuild Audit from Sources"
                  : "Generate Growth Audit"}
              </button>
              {activeAudit?.status === "approved" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => go("rooms")}
                >
                  Share via Rooms
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Sub-navigation tabs */}
      <nav className="gtm-tabs" aria-label="Growth audit sections">
        {(
          [
            ["sources", "1. Sources & Evidence"],
            ["analysis", "2. Leakage & Competitors"],
            ["scenarios", "3. Financial Scenarios"],
            ["plan", "4. 90-Day Plan & Service"],
            ["artifact", "5. Safe Artifact & Handoff"],
          ] as Array<[TabKey, string]>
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
      </nav>

      {/* TAB 1: Sources, Optional Opportunities & Supplied Evidence */}
      {tab === "sources" ? (
        <div className="gtm">
          <section className="panel">
            <h3>Connected Evidence & Optional Lab Opportunities</h3>
            <p className="muted">
              Only records matching <strong>{selectedTarget?.company}</strong> (
              {selectedTarget?.domain || "no domain"}) and Marvoz Agency items
              are connected. No other client workspaces are read.
            </p>

            {sortedOpportunities.length > 0 ? (
              <div style={{ marginTop: "0.75rem" }}>
                <p className="muted" style={{ marginBottom: "0.45rem" }}>
                  Select optional Marvoz Agency opportunities (Market Radar /
                  Buying Signals) to fold into missing segments, partnerships,
                  and the 90-day plan:
                </p>
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Include</th>
                        <th>Opportunity</th>
                        <th>Type</th>
                        <th>Region / Sector</th>
                        <th>Match</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedOpportunities.map((opp) => {
                        const checked = selectedOppIds.includes(opp.id);
                        return (
                          <tr key={opp.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Connect opportunity ${opp.title}`}
                                checked={checked}
                                onChange={(e) => {
                                  setSelectedOppIds((prev) =>
                                    e.target.checked
                                      ? [...prev, opp.id]
                                      : prev.filter((id) => id !== opp.id),
                                  );
                                }}
                              />
                            </td>
                            <td>
                              <strong>{opp.title}</strong>
                              {opp.summary ? (
                                <div className="muted">{opp.summary}</div>
                              ) : null}
                            </td>
                            <td>{opp.type}</td>
                            <td>
                              {[opp.region, opp.sector]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </td>
                            <td>
                              {opp.suggestedForTarget ? (
                                <span className="gtm-badge">Suggested</span>
                              ) : (
                                <span className="muted">Optional</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="muted" style={{ marginTop: "0.6rem" }}>
                No active Marvoz Agency opportunities yet. You can add
                opportunities in{" "}
                <button type="button" onClick={() => go("radar")}>
                  Market Radar
                </button>{" "}
                or{" "}
                <button type="button" onClick={() => go("demand")}>
                  Buying Signals
                </button>
                .
              </p>
            )}
          </section>

          <section className="panel">
            <h3>Supplied Evidence (Discovery Notes, Proof, Objections)</h3>
            <p className="muted">
              Add verified observations directly from discovery calls, prospect
              materials, or manual checks. Every entry is cited with its source.
            </p>

            {suppliedList.length > 0 ? (
              <div className="gtm-table-wrap" style={{ marginTop: "0.65rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Dimension</th>
                      <th>Finding</th>
                      <th>Source</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliedList.map((ev) => (
                      <tr key={ev.id}>
                        <td>{EVIDENCE_CATEGORY_LABELS[ev.category]}</td>
                        <td>
                          <strong>{ev.title}</strong>
                          <div className="muted">{ev.detail}</div>
                        </td>
                        <td>
                          {ev.source}
                          {ev.url ? (
                            <div>
                              <a href={ev.url} target="_blank" rel="noreferrer">
                                Reference
                              </a>
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setSuppliedList((prev) =>
                                prev.filter((item) => item.id !== ev.id),
                              )
                            }
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted" style={{ marginTop: "0.5rem" }}>
                No manual evidence added yet.
              </p>
            )}

            <details
              style={{ marginTop: "0.85rem" }}
              open={suppliedList.length === 0}
            >
              <summary>Add supplied evidence entry</summary>
              <div className="fields">
                <label>
                  Dimension
                  <select
                    value={evCategory}
                    onChange={(e) =>
                      setEvCategory(e.target.value as EvidenceCategory)
                    }
                  >
                    {Object.entries(EVIDENCE_CATEGORY_LABELS).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Source label
                  <input
                    type="text"
                    value={evSource}
                    placeholder="e.g. Discovery call, LinkedIn review, RFP brief"
                    onChange={(e) => setEvSource(e.target.value)}
                  />
                </label>
                <label>
                  Reference URL (optional HTTPS)
                  <input
                    type="url"
                    value={evUrl}
                    placeholder="https://..."
                    onChange={(e) => setEvUrl(e.target.value)}
                  />
                </label>
              </div>
              <div className="fields" style={{ marginTop: "0.7rem" }}>
                <label>
                  Observation title
                  <input
                    type="text"
                    value={evTitle}
                    placeholder="e.g. Demo request form requires 9 mandatory fields"
                    onChange={(e) => setEvTitle(e.target.value)}
                  />
                </label>
                <label>
                  Evidence detail
                  <textarea
                    rows={2}
                    value={evDetail}
                    placeholder="Concrete factual observation with context"
                    onChange={(e) => setEvDetail(e.target.value)}
                  />
                </label>
              </div>
              <div className="row" style={{ marginTop: "0.75rem" }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAddSuppliedEvidence}
                >
                  Add Evidence Row
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !selectedTarget}
                  onClick={handleSaveSources}
                >
                  {activeAudit
                    ? "Save Sources & Re-Analyze"
                    : "Generate Audit with Sources"}
                </button>
              </div>
            </details>
          </section>
        </div>
      ) : null}

      {/* TAB 2: 6-Dimension Growth/Leakage Analysis & Competitors */}
      {tab === "analysis" ? (
        activeAudit && activeData ? (
          <div className="gtm">
            <section className="panel">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div>
                  <h3>Growth & Leakage Analysis — {activeData.company}</h3>
                  <p className="muted">
                    Grounded in {activeData.sources?.length ?? 0} cited
                    source(s). Dimensions without verified observations
                    explicitly abstain.
                  </p>
                </div>
                <div className="row">
                  {activeData.matchedReportScore !== null ? (
                    <span className="gtm-badge">
                      Audit Score: {activeData.matchedReportScore}/100 (
                      {activeData.matchedReportGrade})
                    </span>
                  ) : (
                    <span className="gtm-badge subtle">
                      No Digital Audit Linked
                    </span>
                  )}
                  <span className="gtm-badge subtle">
                    Peers: {activeData.competitorCount}
                  </span>
                  <span className="gtm-badge subtle">
                    Research Facts: {activeData.researchFactCount}
                  </span>
                </div>
              </div>
            </section>

            <div className="fields">
              {DIMENSION_ORDER.map((dimKey) => {
                const dim = activeData.findings?.[dimKey];
                if (!dim) return null;
                return (
                  <article key={dimKey} className="panel">
                    <div
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        marginBottom: "0.4rem",
                      }}
                    >
                      <h3>{dim.label}</h3>
                      <span
                        className={
                          dim.status === "abstained"
                            ? "gtm-badge subtle"
                            : "gtm-badge"
                        }
                      >
                        {dim.status}
                      </span>
                    </div>
                    <p className="muted">{dim.summary}</p>

                    {dim.gaps.length > 0 ? (
                      <div style={{ marginTop: "0.65rem" }}>
                        <strong>Observed Gaps</strong>
                        <ul
                          style={{
                            marginTop: "0.35rem",
                            paddingLeft: "1.1rem",
                          }}
                        >
                          {dim.gaps.map((g, idx) => (
                            <li key={idx} style={{ marginBottom: "0.45rem" }}>
                              <strong>
                                [{g.severity.toUpperCase()}] {g.title}:
                              </strong>{" "}
                              {g.detail}
                              {g.sources.length > 0 ? (
                                <div className="muted">
                                  Source: {g.sources.join("; ")}
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {dim.opportunities.length > 0 ? (
                      <div style={{ marginTop: "0.65rem" }}>
                        <strong>Actionable Levers</strong>
                        <ul
                          style={{
                            marginTop: "0.35rem",
                            paddingLeft: "1.1rem",
                          }}
                        >
                          {dim.opportunities.map((o, idx) => (
                            <li key={idx} style={{ marginBottom: "0.45rem" }}>
                              <strong>{o.title}:</strong> {o.detail}
                              {o.sources.length > 0 ? (
                                <div className="muted">
                                  Source: {o.sources.join("; ")}
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            {activeData.competitorBenchmark?.competitorCount > 0 ? (
              <section className="panel">
                <h3>Competitor Benchmark Comparison</h3>
                <p className="muted">
                  Peer average score:{" "}
                  {activeData.competitorBenchmark.avgCompetitorScore ?? "N/A"}
                  /100 vs. {activeData.company}:{" "}
                  {activeData.competitorBenchmark.targetScore ?? "N/A"}/100.
                </p>
                {activeData.competitorBenchmark.capabilityGaps.length > 0 ? (
                  <ul style={{ margin: "0.55rem 0", paddingLeft: "1.1rem" }}>
                    {activeData.competitorBenchmark.capabilityGaps.map(
                      (g, i) => (
                        <li key={i}>{g}</li>
                      ),
                    )}
                  </ul>
                ) : null}
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Competitor</th>
                        <th>Domain</th>
                        <th>Score</th>
                        <th>Observed Advantages vs. Target</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeData.competitorBenchmark.competitors.map((c) => (
                        <tr key={c.domain}>
                          <td>
                            <strong>{c.companyName}</strong>
                          </td>
                          <td>{c.domain}</td>
                          <td>
                            {c.overallScore}/100 ({c.grade})
                          </td>
                          <td>
                            {c.advantages.length > 0
                              ? c.advantages.join(", ")
                              : "No clear capability gap detected"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            <details>
              <summary>
                Cited Evidence Sources ({activeData.sources?.length ?? 0})
              </summary>
              <ul style={{ paddingLeft: "1.1rem" }}>
                {(activeData.sources ?? []).map((src) => (
                  <li key={src.id} style={{ marginBottom: "0.3rem" }}>
                    {src.label}
                    {src.url ? (
                      <>
                        {" "}
                        —{" "}
                        <a href={src.url} target="_blank" rel="noreferrer">
                          {src.url}
                        </a>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : (
          <div className="panel">
            <p className="muted">
              Generate a Growth Audit for{" "}
              {selectedTarget?.company ?? "this target"} to inspect the
              6-dimension leakage analysis and peer benchmark.
            </p>
            <div className="row" style={{ marginTop: "0.75rem" }}>
              <button
                type="button"
                className="primary"
                disabled={busy || !selectedTarget}
                onClick={handleGenerate}
              >
                Generate Growth Audit
              </button>
            </div>
          </div>
        )
      ) : null}

      {/* TAB 3: Interactive Financial & Sensitivity Scenarios */}
      {tab === "scenarios" ? (
        <div className="gtm">
          <div role="note" className="gtm-notice">
            <strong>
              Assumption-Based Scenario Model (Not Verified Losses):
            </strong>{" "}
            {CLIENT_DISCLAIMER}
          </div>

          <section className="panel">
            <h3>Editable Planning Assumptions</h3>
            <div className="fields" style={{ marginTop: "0.65rem" }}>
              <label>
                Currency
                <select
                  value={assumptions.currency}
                  onChange={(e) => {
                    const nextCur = e.target.value as ScenarioCurrency;
                    setCurrency(nextCur);
                    setAssumptions((p) => ({ ...p, currency: nextCur }));
                  }}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </label>

              <label>
                Monthly website visitors / ICP reach
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  step={100}
                  value={assumptions.monthlyTrafficOrReach}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      monthlyTrafficOrReach: parseNonNeg(
                        e.target.value,
                        p.monthlyTrafficOrReach,
                        10_000_000,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Current enquiry rate (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={assumptions.currentLeadRatePct}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      currentLeadRatePct: parseNonNeg(
                        e.target.value,
                        p.currentLeadRatePct,
                        100,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Enquiry → Qualified rate (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={assumptions.leadToQualifiedPct}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      leadToQualifiedPct: parseNonNeg(
                        e.target.value,
                        p.leadToQualifiedPct,
                        100,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Qualified → Won rate (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={assumptions.qualifiedToWonPct}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      qualifiedToWonPct: parseNonNeg(
                        e.target.value,
                        p.qualifiedToWonPct,
                        100,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Average deal value ({assumptions.currency})
                <input
                  type="number"
                  min={0}
                  max={1000000000}
                  step={assumptions.currency === "USD" ? 500 : 25000}
                  value={assumptions.avgDealValue}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      avgDealValue: parseNonNeg(
                        e.target.value,
                        p.avgDealValue,
                        1_000_000_000,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Assumed conversion lift (%)
                <input
                  type="number"
                  min={0}
                  max={300}
                  step={5}
                  value={assumptions.recoveryLiftPct}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      recoveryLiftPct: parseNonNeg(
                        e.target.value,
                        p.recoveryLiftPct,
                        300,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Assumed outbound qualified meetings / mo
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  value={assumptions.outboundMeetingsPerMonth}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      outboundMeetingsPerMonth: parseNonNeg(
                        e.target.value,
                        p.outboundMeetingsPerMonth,
                        500,
                      ),
                    }))
                  }
                />
              </label>

              <label>
                Assumed nurture / dormant deals recovered / qtr
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={0.5}
                  value={assumptions.nurtureRecoveryDealsPerQuarter}
                  onChange={(e) =>
                    setAssumptions((p) => ({
                      ...p,
                      nurtureRecoveryDealsPerQuarter: parseNonNeg(
                        e.target.value,
                        p.nurtureRecoveryDealsPerQuarter,
                        500,
                      ),
                    }))
                  }
                />
              </label>
            </div>

            <label style={{ marginTop: "0.75rem" }}>
              Assumptions note (included in client-facing report)
              <input
                type="text"
                value={assumptions.assumptionsNote}
                onChange={(e) =>
                  setAssumptions((p) => ({
                    ...p,
                    assumptionsNote: e.target.value,
                  }))
                }
              />
            </label>

            <div className="row" style={{ marginTop: "0.85rem" }}>
              <button
                type="button"
                className="primary"
                disabled={busy || !activeAudit}
                onClick={handleSaveScenarios}
              >
                Save Assumptions & Update Report
              </button>
              {!activeAudit ? (
                <span className="muted">
                  Generate the audit first to persist custom scenario
                  assumptions.
                </span>
              ) : null}
            </div>
          </section>

          <section className="panel">
            <h3>
              Conservative / Base / Upside Scenarios (Illustrative Estimates)
            </h3>
            <div className="gtm-table-wrap" style={{ marginTop: "0.55rem" }}>
              <table>
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>+Qualified / Mo</th>
                    <th>Funnel Pipeline / Mo</th>
                    <th>Outbound Pipeline / Mo</th>
                    <th>Nurture Recovery / Qtr</th>
                    <th>Est. Quarterly Upside</th>
                    <th>Est. Annual Upside</th>
                  </tr>
                </thead>
                <tbody>
                  {liveScenario.cases.map((c) => (
                    <tr key={c.key}>
                      <td>
                        <strong>{c.label}</strong>
                      </td>
                      <td>+{c.incrementalMonthlyQualified}</td>
                      <td>
                        {formatCurrency(
                          c.funnelIncrementalMonthlyPipeline,
                          assumptions.currency,
                        )}
                      </td>
                      <td>
                        {formatCurrency(
                          c.outboundIncrementalMonthlyPipeline,
                          assumptions.currency,
                        )}
                      </td>
                      <td>
                        {formatCurrency(
                          c.nurtureQuarterlyRevenue,
                          assumptions.currency,
                        )}
                      </td>
                      <td>
                        {formatCurrency(
                          c.incrementalQuarterlyRevenue,
                          assumptions.currency,
                        )}
                      </td>
                      <td>
                        <strong>
                          {formatCurrency(
                            c.incrementalAnnualRevenue,
                            assumptions.currency,
                          )}
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h3>
              Sensitivity Matrix (Conversion Lift % × Deal Value → Annual
              Estimate)
            </h3>
            <p className="muted">
              Shows how illustrative annual upside varies across deal sizes and
              conversion lift assumptions (not verified losses).
            </p>
            <div className="gtm-table-wrap" style={{ marginTop: "0.55rem" }}>
              <table>
                <thead>
                  <tr>
                    <th>Assumed Lift %</th>
                    {liveScenario.dealValueSteps.map((dv) => (
                      <th key={dv}>
                        Deal {formatCurrency(dv, assumptions.currency)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {liveScenario.rows.map((row) => (
                    <tr key={row.liftPct}>
                      <td>
                        <strong>+{row.liftPct}% lift</strong>
                      </td>
                      {row.cells.map((cell) => (
                        <td key={cell.dealValue}>
                          {formatCurrency(
                            cell.incrementalAnnualRevenue,
                            assumptions.currency,
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 4: Personalized 90-Day Action Plan & Service Recommendation */}
      {tab === "plan" ? (
        activeAudit ? (
          <div className="gtm">
            <section className="panel">
              <h3>
                Service Recommendation (Marvoz Managed GTM / Assisted GTM)
              </h3>
              <div className="fields" style={{ marginTop: "0.65rem" }}>
                <label>
                  Recommended service model
                  <select
                    value={recDraft.mode}
                    onChange={(e) =>
                      setRecDraft((p) => ({
                        ...p,
                        mode: e.target.value as Mode,
                      }))
                    }
                  >
                    <option value="managed">
                      Managed GTM (End-to-end execution)
                    </option>
                    <option value="assisted">
                      Assisted GTM (Co-pilot with client team)
                    </option>
                  </select>
                </label>

                <label>
                  Recommendation headline
                  <input
                    type="text"
                    value={recDraft.headline}
                    onChange={(e) =>
                      setRecDraft((p) => ({ ...p, headline: e.target.value }))
                    }
                  />
                </label>

                <label>
                  Booking CTA label (shown in safe report & Rooms)
                  <input
                    type="text"
                    value={recDraft.bookingCtaLabel}
                    onChange={(e) =>
                      setRecDraft((p) => ({
                        ...p,
                        bookingCtaLabel: e.target.value,
                      }))
                    }
                  />
                </label>

                <label>
                  Booking CTA URL (HTTPS, optional)
                  <input
                    type="url"
                    placeholder="https://cal.com/..."
                    value={recDraft.bookingUrl}
                    onChange={(e) =>
                      setRecDraft((p) => ({
                        ...p,
                        bookingUrl: e.target.value,
                      }))
                    }
                  />
                </label>
              </div>

              <div className="fields" style={{ marginTop: "0.7rem" }}>
                <label>
                  Recommendation rationale
                  <textarea
                    rows={3}
                    value={recDraft.rationale}
                    onChange={(e) =>
                      setRecDraft((p) => ({ ...p, rationale: e.target.value }))
                    }
                  />
                </label>

                <label>
                  Suggested scope modules (one per line)
                  <textarea
                    rows={3}
                    value={scopeModulesInput}
                    onChange={(e) => setScopeModulesInput(e.target.value)}
                  />
                </label>
              </div>
            </section>

            <section className="panel">
              <h3>Personalized 90-Day Action Plan</h3>
              {(
                ["days_1_30", "days_31_60", "days_61_90"] as RoadmapPhase[]
              ).map((phase) => {
                const list = roadmapDraft.filter((r) => r.phase === phase);
                return (
                  <div key={phase} style={{ marginTop: "0.85rem" }}>
                    <strong>{PHASE_LABELS[phase]}</strong>
                    {list.length === 0 ? (
                      <p className="muted">
                        No actions scheduled in this phase.
                      </p>
                    ) : (
                      <div
                        className="gtm-table-wrap"
                        style={{ marginTop: "0.4rem" }}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th>Action</th>
                              <th>Owner</th>
                              <th>Expected Outcome</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {list.map((act) => (
                              <tr key={act.id}>
                                <td>
                                  <strong>{act.title}</strong>
                                  <div className="muted">
                                    [{act.category}] {act.rationale}
                                  </div>
                                  {act.sources.length > 0 ? (
                                    <div className="muted">
                                      Sources: {act.sources.join("; ")}
                                    </div>
                                  ) : null}
                                </td>
                                <td>{act.owner}</td>
                                <td>{act.expectedOutcome}</td>
                                <td>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setRoadmapDraft((prev) =>
                                        prev.filter((r) => r.id !== act.id),
                                      )
                                    }
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}

              <details style={{ marginTop: "0.9rem" }}>
                <summary>Add custom 90-day action</summary>
                <div className="fields">
                  <label>
                    Phase
                    <select
                      value={newActPhase}
                      onChange={(e) =>
                        setNewActPhase(e.target.value as RoadmapPhase)
                      }
                    >
                      <option value="days_1_30">Days 1–30</option>
                      <option value="days_31_60">Days 31–60</option>
                      <option value="days_61_90">Days 61–90</option>
                    </select>
                  </label>
                  <label>
                    Category
                    <input
                      type="text"
                      value={newActCategory}
                      onChange={(e) => setNewActCategory(e.target.value)}
                    />
                  </label>
                  <label>
                    Owner
                    <select
                      value={newActOwner}
                      onChange={(e) =>
                        setNewActOwner(e.target.value as RoadmapAction["owner"])
                      }
                    >
                      <option value="marvoz">Marvoz</option>
                      <option value="client">Client</option>
                      <option value="joint">Joint</option>
                    </select>
                  </label>
                </div>
                <div className="fields" style={{ marginTop: "0.65rem" }}>
                  <label>
                    Action title
                    <input
                      type="text"
                      value={newActTitle}
                      onChange={(e) => setNewActTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Rationale
                    <input
                      type="text"
                      value={newActRationale}
                      onChange={(e) => setNewActRationale(e.target.value)}
                    />
                  </label>
                  <label>
                    Expected outcome
                    <input
                      type="text"
                      value={newActOutcome}
                      onChange={(e) => setNewActOutcome(e.target.value)}
                    />
                  </label>
                </div>
                <div className="row" style={{ marginTop: "0.7rem" }}>
                  <button type="button" onClick={handleAddRoadmapAction}>
                    Add Action
                  </button>
                </div>
              </details>

              <div className="row" style={{ marginTop: "0.9rem" }}>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={handleSavePlanAndService}
                >
                  Save 90-Day Plan & Refresh Report
                </button>
              </div>
            </section>
          </div>
        ) : (
          <div className="panel">
            <p className="muted">
              Generate a Growth Audit first to customize the 90-day action plan
              and Marvoz service recommendation.
            </p>
          </div>
        )
      ) : null}

      {/* TAB 5: Safe Personalized Artifact Editor, Approval, Rooms & Pricing Handoff */}
      {tab === "artifact" ? (
        activeAudit && activeData ? (
          <div className="gtm">
            <section className="panel">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  marginBottom: "0.6rem",
                }}
              >
                <div>
                  <h3>Buyer-Safe Personalized Report Artifact</h3>
                  <p className="muted">
                    Only this approved text is eligible for snapshot sharing in
                    Rooms. Internal notes and agency costs are never included.
                  </p>
                </div>
                <span className="gtm-badge">
                  {activeAudit.status === "approved"
                    ? `Approved (${activeData.approvedAt?.slice(0, 10) || "ready"})`
                    : "Draft — Needs Approval"}
                </span>
              </div>

              <label>
                Artifact title
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                />
              </label>

              <label style={{ marginTop: "0.75rem" }}>
                Client-safe Growth Audit report (Markdown / plain text)
                <textarea
                  rows={16}
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                />
              </label>

              <div className="row" style={{ marginTop: "0.85rem" }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveArtifact(false)}
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveArtifact(true)}
                >
                  Regenerate from Analysis
                </button>
                {activeAudit.status !== "approved" ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={handleApprove}
                  >
                    Approve for Rooms Sharing
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => go("rooms")}
                    >
                      Share via Rooms
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReopen}
                    >
                      Reopen as Draft
                    </button>
                  </>
                )}
              </div>

              {isAdmin ? (
                <details style={{ marginTop: "0.85rem" }}>
                  <summary>
                    Optional AI executive polish (admin explicit)
                  </summary>
                  <p className="muted">
                    Uses configured Gemini model only when explicitly clicked.
                    All deterministic workflows work without any AI key.
                  </p>
                  <div className="row" style={{ marginTop: "0.55rem" }}>
                    <label style={{ flex: "1 1 240px" }}>
                      Optional instruction
                      <input
                        type="text"
                        placeholder="e.g. Tighten executive summary for manufacturing CFO"
                        value={aiFocus}
                        onChange={(e) => setAiFocus(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePolishAi}
                    >
                      Polish Safe Draft with AI
                    </button>
                  </div>
                </details>
              ) : null}

              <details style={{ marginTop: "0.85rem" }}>
                <summary>
                  Internal staff notes (excluded from client artifact)
                </summary>
                <label>
                  Staff preparation notes
                  <textarea
                    rows={3}
                    value={internalNotesDraft}
                    onChange={(e) => setInternalNotesDraft(e.target.value)}
                  />
                </label>
              </details>
            </section>

            {/* Approval & Room Sharing Summary */}
            <section className="panel">
              <h3>Controlled Sharing via Rooms (with Booking CTA)</h3>
              <p className="muted">
                Booking CTA included in report:{" "}
                <strong>{recDraft.bookingCtaLabel}</strong>
                {recDraft.bookingUrl
                  ? ` (${recDraft.bookingUrl})`
                  : " (no URL set — prospect replies in Room)"}
                .
              </p>
              {activeAudit.status === "approved" ? (
                <div className="row" style={{ marginTop: "0.65rem" }}>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => go("rooms")}
                  >
                    Open Rooms to Share Approved Snapshot
                  </button>
                </div>
              ) : (
                <p className="muted" style={{ marginTop: "0.4rem" }}>
                  Approve the buyer-safe artifact above before attaching it to a
                  private buyer Room.
                </p>
              )}
            </section>

            {/* Pricing Handoff */}
            <section className="panel">
              <h3>Hand Off to Commercial Pricing</h3>
              <p className="muted">
                Passes recommended service model (
                {recDraft.mode === "managed" ? "Managed GTM" : "Assisted GTM"}),
                scope summary, and assumption context into Marvoz Agency pricing
                workflow.
              </p>
              {activeData.pricingHandoff ? (
                <div className="gtm-notice" style={{ marginTop: "0.6rem" }}>
                  Last handed off on{" "}
                  {activeData.pricingHandoff.handedOffAt.slice(0, 10)} by{" "}
                  {activeData.pricingHandoff.handedOffBy} (
                  {activeData.pricingHandoff.recommendedMode === "managed"
                    ? "Managed GTM"
                    : "Assisted GTM"}
                  ).
                </div>
              ) : null}
              <div className="fields" style={{ marginTop: "0.65rem" }}>
                <label>
                  Scope summary for pricing
                  <input
                    type="text"
                    value={handoffScope}
                    onChange={(e) => setHandoffScope(e.target.value)}
                  />
                </label>
                <label>
                  Commercial handoff notes (staff only)
                  <input
                    type="text"
                    placeholder="e.g. Prospect asked for 90-day pilot pricing in INR"
                    value={handoffNotes}
                    onChange={(e) => setHandoffNotes(e.target.value)}
                  />
                </label>
              </div>
              <div
                className="row"
                style={{ marginTop: "0.8rem", justifyContent: "space-between" }}
              >
                <div className="row">
                  {isAdmin ? (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => handleHandoffPricing(true)}
                    >
                      Hand Off & Open Pricing
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => handleHandoffPricing(false)}
                    >
                      Hand Off to Admin for Pricing
                    </button>
                  )}
                </div>

                {!confirmDelete ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete Audit
                  </button>
                ) : (
                  <div className="row">
                    <span className="muted">Delete this audit?</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDeleteAudit}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : (
          <div className="panel">
            <p className="muted">
              Generate a Growth Audit first to edit the safe client-facing
              report, approve for Rooms sharing, or hand off to Pricing.
            </p>
          </div>
        )
      ) : null}
    </div>
  );
}
