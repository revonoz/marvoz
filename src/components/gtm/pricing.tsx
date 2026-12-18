"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Mode, PanelProps } from "@/lib/gtm/model";
import type {
  AdjustmentSuggestion,
  AgencyCapacitySnapshot,
  BillingCadence,
  BusinessInputs,
  BusinessModel,
  ChannelPlanEntry,
  CommercialTerms,
  CostInputs,
  IncentiveType,
  PricingAssumptions,
  PricingProposalSummary,
  PricingRecommendationResult,
  PricingSummaryResult,
  ProfitabilitySimulation,
  SalesCapacity,
  SalesReadiness,
  SimulationFlag,
} from "@/lib/gtm/pricing";

type TabId = "builder" | "proposals" | "settings";

const BUSINESS_MODEL_OPTIONS: Array<{ value: BusinessModel; label: string }> = [
  { value: "b2b_saas", label: "B2B SaaS / Software" },
  { value: "services_agency", label: "B2B Services / Consulting" },
  { value: "manufacturing_industrial", label: "Manufacturing & Industrial" },
  { value: "enterprise_tech", label: "Enterprise Tech / Systems" },
  { value: "distribution_wholesale", label: "Distribution & Wholesale" },
  { value: "healthcare_medtech", label: "Healthcare & MedTech" },
  { value: "fintech_bfsi", label: "FinTech & BFSI" },
  { value: "other", label: "Other B2B Commercial" },
];

const SALES_CAPACITY_OPTIONS: Array<{ value: SalesCapacity; label: string }> = [
  { value: "none", label: "No dedicated sales team" },
  { value: "founder_led", label: "Founder-led sales" },
  { value: "small_team", label: "Small sales team (1–4 reps)" },
  { value: "established_team", label: "Established sales team (5+ reps)" },
];

const SALES_READINESS_OPTIONS: Array<{ value: SalesReadiness; label: string }> =
  [
    { value: "early", label: "Early (needs ICP, messaging & workflow)" },
    { value: "developing", label: "Developing (partial CRM & collateral)" },
    { value: "ready", label: "Ready (CRM, case proof & closing motion live)" },
  ];

const INCENTIVE_TYPE_OPTIONS: Array<{ value: IncentiveType; label: string }> = [
  { value: "none", label: "None" },
  { value: "per_qualified_meeting", label: "Per Qualified Meeting" },
  { value: "per_intro", label: "Per Verified Introduction" },
  { value: "milestone_bonus", label: "Pipeline Milestone Bonus" },
  { value: "revenue_share_pct", label: "Revenue Share (%)" },
];

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function roundToThousand(n: number): number {
  return n <= 0 ? 0 : Math.ceil(n / 1000) * 1000;
}

function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

function joinLines(list: string[]): string {
  return list.join("\n");
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultBusiness(): BusinessInputs {
  return {
    businessModel: "b2b_saas",
    avgDealValueInr: 600_000,
    grossMarginPct: 70,
    revenueGoalInr: 12_000_000,
    salesCycleDays: 60,
    targetMarket: "Mid-market & Enterprise B2B buyers",
    monthlyBudgetInr: 0,
    salesCapacity: "founder_led",
    salesReadiness: "developing",
    notes: "",
  };
}

function defaultCommercial(): CommercialTerms {
  return {
    setupFeeInr: 60_000,
    monthlyInr: 180_000,
    billingCadence: "monthly",
    durationMonths: 6,
    incentive: {
      enabled: false,
      type: "none",
      amountInr: 0,
      ratePct: 0,
      trigger: "",
      capInr: null,
    },
  };
}

function defaultCosts(assumptions?: PricingAssumptions | null): CostInputs {
  const capHrs = assumptions?.managerMonthlyCapacityHours ?? 140;
  const salary = assumptions?.managerMonthlySalaryInr ?? 80_000;
  const hourly = Math.max(
    500,
    Math.round(((salary / Math.max(1, capHrs)) * 1.35) / 50) * 50,
  );
  return {
    deliveryHoursPerMonth: assumptions?.managedHoursPerClient ?? 32,
    hourlyCostInr: hourly,
    setupHours: 18,
    aiEnrichmentCostInr: assumptions?.aiToolCostPerClientInr ?? 4_500,
    toolsCostInr: 6_000,
    outreachCostInr: 5_000,
    contentCostInr: 8_000,
    otherCostInr: 0,
    assignedManagerId: "",
    floorMarginPct: assumptions?.floorGrossMarginPct ?? 35,
    targetMarginPct: assumptions?.targetGrossMarginPct ?? 50,
  };
}

function defaultChannels(): ChannelPlanEntry[] {
  return [
    {
      channel: "Account-Based Outbound Email",
      role: "primary",
      cadence: "3-touch personalized sequence",
      monthlyVolume: "60 researched accounts / month",
      owner: "marvoz",
    },
    {
      channel: "LinkedIn Decision-Maker Outreach",
      role: "primary",
      cadence: "Executive connection + follow-up",
      monthlyVolume: "40 buyer conversations / month",
      owner: "marvoz",
    },
    {
      channel: "Buying-Signal & Trigger Monitoring",
      role: "primary",
      cadence: "Weekly curated signal alerts",
      monthlyVolume: "20 trigger alerts / month",
      owner: "marvoz",
    },
  ];
}

function simulateLive(params: {
  mode: Mode;
  commercial: CommercialTerms;
  costs: CostInputs;
  capacity: AgencyCapacitySnapshot | null;
  business: BusinessInputs;
  hasApprovedAudit: boolean;
}): ProfitabilitySimulation {
  const { mode, commercial, costs, capacity, business, hasApprovedAudit } =
    params;
  const duration = Math.max(1, commercial.durationMonths);
  const monthlyLaborCostInr = Math.round(
    costs.deliveryHoursPerMonth * costs.hourlyCostInr,
  );
  const nonLabor =
    costs.aiEnrichmentCostInr +
    costs.toolsCostInr +
    costs.outreachCostInr +
    costs.contentCostInr +
    costs.otherCostInr;
  const monthlyDirectCostInr = monthlyLaborCostInr + nonLabor;
  const setupLaborCostInr = Math.round(costs.setupHours * costs.hourlyCostInr);
  const amortizedSetupCostInr = Math.round(setupLaborCostInr / duration);
  const amortizedSetupRevenueInr = Math.round(
    commercial.setupFeeInr / duration,
  );

  const monthlyGrossProfitInr = commercial.monthlyInr - monthlyDirectCostInr;
  const monthlyGrossMarginPct =
    commercial.monthlyInr > 0
      ? round1((monthlyGrossProfitInr / commercial.monthlyInr) * 100)
      : -100;

  const termTotalRevenueInr =
    commercial.setupFeeInr + commercial.monthlyInr * duration;
  const termTotalCostInr = setupLaborCostInr + monthlyDirectCostInr * duration;
  const termGrossProfitInr = termTotalRevenueInr - termTotalCostInr;
  const termGrossMarginPct =
    termTotalRevenueInr > 0
      ? round1((termGrossProfitInr / termTotalRevenueInr) * 100)
      : -100;

  const effectiveHourlyYieldInr =
    costs.deliveryHoursPerMonth > 0
      ? Math.round(
          (commercial.monthlyInr - nonLabor) / costs.deliveryHoursPerMonth,
        )
      : 0;

  const floorDiv = Math.max(0.05, 1 - costs.floorMarginPct / 100);
  const targetDiv = Math.max(0.05, 1 - costs.targetMarginPct / 100);
  const minMonthlyForFloorInr = roundToThousand(
    monthlyDirectCostInr / floorDiv,
  );
  const targetMonthlyInr = roundToThousand(monthlyDirectCostInr / targetDiv);
  const recommendedSetupMinInr =
    setupLaborCostInr > 0 ? roundToThousand(setupLaborCostInr / floorDiv) : 0;

  const maxLaborAtFloor =
    commercial.monthlyInr * (1 - costs.floorMarginPct / 100) - nonLabor;
  const maxHoursAtCurrentPrice =
    costs.hourlyCostInr > 0 && maxLaborAtFloor > 0
      ? Math.floor(maxLaborAtFloor / costs.hourlyCostInr)
      : 0;

  const assignedMgr =
    costs.assignedManagerId && capacity
      ? capacity.activeManagers.find((m) => m.id === costs.assignedManagerId)
      : undefined;
  const capacityScopeLabel = assignedMgr
    ? `Manager: ${assignedMgr.label}`
    : capacity && capacity.totalActiveManagers > 0
      ? `Agency pool (${capacity.totalActiveManagers} active managers)`
      : "No active managers configured";
  const currentCommittedHours = assignedMgr
    ? assignedMgr.committedHours
    : (capacity?.totalCommittedHours ?? 0);
  const capacityHours = assignedMgr
    ? assignedMgr.capacityHours
    : (capacity?.totalCapacityHours ?? 0);
  const projectedCommittedHours = round1(
    currentCommittedHours + costs.deliveryHoursPerMonth,
  );
  const currentUtilizationPct =
    capacityHours > 0
      ? round1((currentCommittedHours / capacityHours) * 100)
      : 0;
  const projectedUtilizationPct =
    capacityHours > 0
      ? round1((projectedCommittedHours / capacityHours) * 100)
      : 100;

  const capacityOverloaded = capacityHours > 0 && projectedUtilizationPct > 100;
  const capacityWarning =
    capacityHours === 0 ||
    (!capacityOverloaded && projectedUtilizationPct > 85);
  const exceedsStatedBudget =
    business.monthlyBudgetInr > 0 &&
    commercial.monthlyInr > business.monthlyBudgetInr;

  const contrib = business.avgDealValueInr * (business.grossMarginPct / 100);
  const requiredDealsToBreakEven =
    contrib > 0 ? Math.max(1, Math.ceil(termTotalRevenueInr / contrib)) : null;

  const flags: SimulationFlag[] = [];
  const suggestions: AdjustmentSuggestion[] = [];

  if (monthlyGrossProfitInr <= 0 || termGrossProfitInr <= 0) {
    flags.push({
      severity: "blocker",
      code: "negative_margin",
      message: `Unviable: negative gross profit (${formatInr(monthlyGrossProfitInr)}/mo).`,
    });
  } else if (
    monthlyGrossMarginPct < costs.floorMarginPct ||
    termGrossMarginPct < costs.floorMarginPct
  ) {
    flags.push({
      severity: "blocker",
      code: "below_floor_margin",
      message: `Unviable: margin (${monthlyGrossMarginPct}% monthly / ${termGrossMarginPct}% term) is below the ${costs.floorMarginPct}% floor.`,
    });
  }

  if (capacityOverloaded) {
    flags.push({
      severity: "blocker",
      code: "capacity_overloaded",
      message: `Capacity blocker: ${capacityScopeLabel} reaches ${projectedUtilizationPct}% (${projectedCommittedHours}h / ${capacityHours}h).`,
    });
  } else if (capacityHours === 0) {
    flags.push({
      severity: "warning",
      code: "no_active_managers",
      message: "No active managers found in Platform Team.",
    });
  } else if (capacityWarning) {
    flags.push({
      severity: "warning",
      code: "capacity_tight",
      message: `Tight capacity: ${capacityScopeLabel} reaches ${projectedUtilizationPct}% utilization.`,
    });
  }

  if (setupLaborCostInr > 0 && commercial.setupFeeInr < setupLaborCostInr) {
    flags.push({
      severity: "warning",
      code: "setup_underpriced",
      message: `Setup fee (${formatInr(commercial.setupFeeInr)}) is below setup labor cost (${formatInr(setupLaborCostInr)}).`,
    });
  }

  if (exceedsStatedBudget) {
    flags.push({
      severity: "warning",
      code: "budget_mismatch",
      message: `Monthly retainer (${formatInr(commercial.monthlyInr)}) exceeds prospect's stated budget (${formatInr(business.monthlyBudgetInr)}).`,
    });
  }

  if (commercial.durationMonths * 30 < business.salesCycleDays * 1.5) {
    flags.push({
      severity: "warning",
      code: "short_term_vs_cycle",
      message: `${commercial.durationMonths}-month term is short for a ${business.salesCycleDays}-day sales cycle.`,
    });
  }

  if (!hasApprovedAudit) {
    flags.push({
      severity: "warning",
      code: "missing_approved_audit",
      message:
        "No approved Growth Audit linked; proposal abstains from audit findings.",
    });
  }

  if (
    monthlyGrossMarginPct < costs.floorMarginPct &&
    minMonthlyForFloorInr > commercial.monthlyInr
  ) {
    suggestions.push({
      code: "raise_to_floor",
      label: `Raise retainer to ${formatInr(minMonthlyForFloorInr)}/mo`,
      detail: `Clears ${costs.floorMarginPct}% floor margin at ${costs.deliveryHoursPerMonth}h/mo.`,
      patch: { monthlyInr: minMonthlyForFloorInr },
    });
  }
  if (
    monthlyGrossMarginPct < costs.targetMarginPct &&
    targetMonthlyInr > commercial.monthlyInr
  ) {
    suggestions.push({
      code: "raise_to_target",
      label: `Price to target (${formatInr(targetMonthlyInr)}/mo)`,
      detail: `Hits ${costs.targetMarginPct}% target gross margin.`,
      patch: { monthlyInr: targetMonthlyInr },
    });
  }
  if (
    mode === "managed" &&
    (monthlyGrossMarginPct < costs.floorMarginPct ||
      capacityOverloaded ||
      exceedsStatedBudget)
  ) {
    const assistedHours = Math.max(
      8,
      Math.round(costs.deliveryHoursPerMonth * 0.55),
    );
    suggestions.push({
      code: "switch_assisted",
      label: `Switch to Assisted GTM (${assistedHours}h/mo)`,
      detail:
        "Shifts execution tasks to client team, reducing Marvoz delivery hours ~45%.",
      patch: { mode: "assisted", deliveryHoursPerMonth: assistedHours },
    });
  }
  if (
    monthlyGrossMarginPct < costs.floorMarginPct &&
    maxHoursAtCurrentPrice >= 8 &&
    maxHoursAtCurrentPrice < costs.deliveryHoursPerMonth
  ) {
    suggestions.push({
      code: "trim_hours",
      label: `Trim scope to ${maxHoursAtCurrentPrice}h/mo`,
      detail: `Keeps price at ${formatInr(commercial.monthlyInr)} while meeting ${costs.floorMarginPct}% floor.`,
      patch: { deliveryHoursPerMonth: maxHoursAtCurrentPrice },
    });
  }
  if (recommendedSetupMinInr > commercial.setupFeeInr) {
    suggestions.push({
      code: "raise_setup",
      label: `Raise setup to ${formatInr(recommendedSetupMinInr)}`,
      detail: `Covers ${costs.setupHours}h setup at ${costs.floorMarginPct}% floor margin.`,
      patch: { setupFeeInr: recommendedSetupMinInr },
    });
  }
  if (commercial.durationMonths * 30 < business.salesCycleDays * 1.5) {
    const suggestedMonths = Math.min(
      12,
      Math.max(3, Math.ceil((business.salesCycleDays * 1.5) / 30)),
    );
    suggestions.push({
      code: "extend_duration",
      label: `Extend term to ${suggestedMonths}m`,
      detail: `Matches ${business.salesCycleDays}-day sales cycle.`,
      patch: { durationMonths: suggestedMonths },
    });
  }

  const viable =
    monthlyGrossProfitInr > 0 &&
    termGrossProfitInr > 0 &&
    monthlyGrossMarginPct >= costs.floorMarginPct &&
    termGrossMarginPct >= costs.floorMarginPct &&
    !capacityOverloaded;

  return {
    viable,
    monthlyLaborCostInr,
    monthlyDirectCostInr,
    setupLaborCostInr,
    amortizedSetupCostInr,
    amortizedSetupRevenueInr,
    monthlyGrossProfitInr,
    monthlyGrossMarginPct,
    termTotalRevenueInr,
    termTotalCostInr,
    termGrossProfitInr,
    termGrossMarginPct,
    effectiveHourlyYieldInr,
    minMonthlyForFloorInr,
    targetMonthlyInr,
    recommendedSetupMinInr,
    maxHoursAtCurrentPrice,
    capacityScopeLabel,
    currentCommittedHours,
    projectedCommittedHours,
    capacityHours,
    currentUtilizationPct,
    projectedUtilizationPct,
    capacityOverloaded,
    capacityWarning,
    exceedsStatedBudget,
    requiredDealsToBreakEven,
    flags,
    suggestions,
  };
}

export default function PricingPanel({
  campaign,
  role,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<TabId>("builder");
  const [summary, setSummary] = useState<PricingSummaryResult | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Builder / Editor state
  const [editingId, setEditingId] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [targetId, setTargetId] = useState<string>("");
  const [auditId, setAuditId] = useState<string>("");
  const [business, setBusiness] = useState<BusinessInputs>(defaultBusiness);
  const [mode, setMode] = useState<Mode>("managed");
  const [channels, setChannels] = useState<ChannelPlanEntry[]>(defaultChannels);
  const [commercial, setCommercial] =
    useState<CommercialTerms>(defaultCommercial);
  const [costs, setCosts] = useState<CostInputs>(() => defaultCosts(null));
  const [scopeText, setScopeText] = useState<string>(
    "ICP calibration & messaging architecture\nTarget research & verified buying-signal tracking\nApproval-gated multi-channel outreach execution\nWeekly reviews & monthly attribution reporting",
  );
  const [deliverablesText, setDeliverablesText] = useState<string>(
    "Approved GTM Playbook & ICP Target List\nWeekly Signal Digest & Approval Queue\nMonthly Client-Safe Performance Report",
  );
  const [exclusionsText, setExclusionsText] = useState<string>(
    "Paid advertising media spend\nThird-party CRM or software licenses\nLegal contract drafting or guaranteed revenue closes",
  );
  const [marvozRespText, setMarvozRespText] = useState<string>(
    "Own research, buying-signal discovery, copy drafting, and workflow governance\nEnforce approval gates before external outreach",
  );
  const [clientRespText, setClientRespText] = useState<string>(
    "Approve ICP targets and messaging within 48 business hours\nProvide authorized sender access and timely sales call feedback",
  );
  const [proposalText, setProposalText] = useState<string>("");
  const [rationale, setRationale] = useState<string[]>([]);
  const [missingData, setMissingData] = useState<string[]>([]);

  // Proposal inspector & workflow state
  const [selectedProposalId, setSelectedProposalId] = useState<string>("");
  const [draftEditText, setDraftEditText] = useState<string>("");
  const [polishTone, setPolishTone] = useState<
    "executive" | "consultative" | "concise"
  >("executive");
  const [polishFocus, setPolishFocus] = useState<string>("");
  const [overrideUnviable, setOverrideUnviable] = useState<boolean>(false);
  const [overrideReason, setOverrideReason] = useState<string>("");
  const [acceptClientSigner, setAcceptClientSigner] = useState<string>("");
  const [acceptNote, setAcceptNote] = useState<string>("");
  const [acceptStartDate, setAcceptStartDate] = useState<string>(todayIso);
  const [acceptExistingClientId, setAcceptExistingClientId] =
    useState<string>("");
  const [acceptManagers, setAcceptManagers] = useState<string[]>([]);
  const [acceptCreateOnboarding, setAcceptCreateOnboarding] =
    useState<boolean>(true);
  const [acceptCreateRetainer, setAcceptCreateRetainer] =
    useState<boolean>(true);

  // Settings form state (synced with Founder)
  const [settingsDraft, setSettingsDraft] = useState<PricingAssumptions | null>(
    null,
  );

  const loadedForRef = useRef<string>("");

  async function refreshSummary(
    silent = false,
  ): Promise<PricingSummaryResult | null> {
    if (!isAdmin) return null;
    try {
      const res = (await run("summary", {})) as
        PricingSummaryResult | undefined;
      if (res && typeof res === "object") {
        setSummary(res);
        setSettingsDraft(res.assumptions);
        setTargetId((prev) => {
          if (
            prev &&
            res.prospects.some(
              (p) => p.targetId === prev && p.acquisitionStatus !== "excluded",
            )
          ) {
            return prev;
          }
          const firstEligible = res.prospects.find(
            (p) => p.acquisitionStatus !== "excluded",
          );
          if (firstEligible) {
            setAuditId(
              firstEligible.latestApprovedAuditId ||
                firstEligible.latestAuditId ||
                "",
            );
          }
          return firstEligible?.targetId ?? "";
        });
        if (!editingId) {
          setCosts((prev) => ({
            ...prev,
            floorMarginPct: res.assumptions.floorGrossMarginPct,
            targetMarginPct: res.assumptions.targetGrossMarginPct,
          }));
        }
        setSelectedProposalId((prev) => {
          if (prev && res.proposals.some((p) => p.id === prev)) return prev;
          return res.proposals[0]?.id ?? "";
        });
        return res;
      }
    } catch (err) {
      if (!silent) {
        setNotice({
          kind: "err",
          text:
            err instanceof Error
              ? err.message
              : "Could not load pricing workspace.",
        });
      }
    }
    return null;
  }

  useEffect(() => {
    if (!isAdmin) return;
    if (loadedForRef.current === campaign.id) return;
    loadedForRef.current = campaign.id;
    void refreshSummary(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id, isAdmin]);

  const eligibleProspects = useMemo(
    () =>
      (summary?.prospects ?? []).filter(
        (p) => p.acquisitionStatus !== "excluded",
      ),
    [summary],
  );

  const selectedProspect = useMemo(
    () => eligibleProspects.find((p) => p.targetId === targetId) ?? null,
    [eligibleProspects, targetId],
  );

  const selectedAudit = useMemo(
    () => selectedProspect?.audits.find((a) => a.id === auditId) ?? null,
    [selectedProspect, auditId],
  );

  const selectedProposal: PricingProposalSummary | null = useMemo(
    () => summary?.proposals.find((p) => p.id === selectedProposalId) ?? null,
    [summary, selectedProposalId],
  );

  useEffect(() => {
    if (selectedProposal) {
      setDraftEditText(selectedProposal.text);
      setOverrideUnviable(false);
      setOverrideReason("");
      setAcceptClientSigner(selectedProposal.acceptedByClient || "");
      setAcceptExistingClientId(selectedProposal.convertedClientId || "");
      setAcceptManagers(
        selectedProposal.costs.assignedManagerId
          ? [selectedProposal.costs.assignedManagerId]
          : [],
      );
    }
  }, [selectedProposal?.id, selectedProposal?.updatedAt]);

  const liveSim = useMemo(
    () =>
      simulateLive({
        mode,
        commercial,
        costs,
        capacity: summary?.capacity ?? null,
        business,
        hasApprovedAudit: Boolean(
          selectedAudit && selectedAudit.status === "approved",
        ),
      }),
    [mode, commercial, costs, summary?.capacity, business, selectedAudit],
  );

  if (!isAdmin) {
    return (
      <section className="panel">
        <div className="gtm-alert" role="alert">
          Pricing, profitability simulation, and internal cost structures are
          restricted to Marvoz administrators inside Growth Lab.
        </div>
      </section>
    );
  }

  function handleSelectProspect(nextTargetId: string) {
    setTargetId(nextTargetId);
    const prospect = eligibleProspects.find((p) => p.targetId === nextTargetId);
    if (prospect) {
      setAuditId(
        prospect.latestApprovedAuditId || prospect.latestAuditId || "",
      );
      if (prospect.angle && !editingId) {
        setBusiness((b) => ({ ...b, targetMarket: prospect.angle }));
      }
    } else {
      setAuditId("");
    }
  }

  function loadProposalIntoBuilder(p: PricingProposalSummary) {
    setEditingId(p.status === "accepted" ? "" : p.id);
    setTitle(p.title);
    setTargetId(p.targetId);
    setAuditId(p.auditId);
    setBusiness(p.business);
    setMode(p.mode);
    setChannels(p.channels.length > 0 ? p.channels : defaultChannels());
    setCommercial(p.commercial);
    setCosts(p.costs);
    setScopeText(joinLines(p.scope));
    setDeliverablesText(joinLines(p.deliverables));
    setExclusionsText(joinLines(p.exclusions));
    setMarvozRespText(joinLines(p.marvozResponsibilities));
    setClientRespText(joinLines(p.clientResponsibilities));
    setProposalText(p.text);
    setRationale([]);
    setMissingData([]);
    setTab("builder");
    setNotice({
      kind: "ok",
      text:
        p.status === "accepted"
          ? `Loaded accepted v${p.version} as a template. Saving will create a new draft unless you use Revise.`
          : `Loaded ${p.title} (v${p.version}) into Builder.`,
    });
  }

  function resetBuilder() {
    setEditingId("");
    setTitle("");
    setBusiness(defaultBusiness());
    setMode("managed");
    setChannels(defaultChannels());
    setCommercial(defaultCommercial());
    setCosts(defaultCosts(summary?.assumptions));
    setProposalText("");
    setRationale([]);
    setMissingData([]);
    setNotice(null);
  }

  async function handleRecommend() {
    if (!targetId) {
      setNotice({ kind: "err", text: "Select a prospect first." });
      return;
    }
    setNotice(null);
    try {
      const rec = (await run("recommend", {
        targetId,
        auditId,
        business,
        assignedManagerId: costs.assignedManagerId,
      })) as PricingRecommendationResult;
      setMode(rec.mode);
      setAuditId(rec.auditId);
      setChannels(rec.channels);
      setCommercial(rec.commercial);
      setCosts(rec.costs);
      setScopeText(joinLines(rec.scope));
      setDeliverablesText(joinLines(rec.deliverables));
      setExclusionsText(joinLines(rec.exclusions));
      setMarvozRespText(joinLines(rec.marvozResponsibilities));
      setClientRespText(joinLines(rec.clientResponsibilities));
      setProposalText(rec.proposalText);
      setRationale(rec.rationale);
      setMissingData(rec.missingData);
      setNotice({
        kind: "ok",
        text: `Recommended ${rec.mode === "managed" ? "Managed GTM" : "Assisted GTM"} at ${formatInr(rec.commercial.monthlyInr)}/mo + ${formatInr(rec.commercial.setupFeeInr)} setup.`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Recommendation failed.",
      });
    }
  }

  function applySuggestion(s: AdjustmentSuggestion) {
    if (s.patch.mode) setMode(s.patch.mode);
    if (s.patch.monthlyInr !== undefined) {
      setCommercial((c) => ({ ...c, monthlyInr: s.patch.monthlyInr! }));
    }
    if (s.patch.setupFeeInr !== undefined) {
      setCommercial((c) => ({ ...c, setupFeeInr: s.patch.setupFeeInr! }));
    }
    if (s.patch.durationMonths !== undefined) {
      setCommercial((c) => ({ ...c, durationMonths: s.patch.durationMonths! }));
    }
    if (s.patch.deliveryHoursPerMonth !== undefined) {
      setCosts((c) => ({
        ...c,
        deliveryHoursPerMonth: s.patch.deliveryHoursPerMonth!,
      }));
    }
    setNotice({
      kind: "ok",
      text: `Applied adjustment: ${s.label}. Save draft to update proposal text.`,
    });
  }

  async function handleSaveBuilder(regenerateText = false) {
    if (!targetId) {
      setNotice({ kind: "err", text: "Select a prospect first." });
      return;
    }
    const scope = parseLines(scopeText);
    const deliverables = parseLines(deliverablesText);
    const exclusions = parseLines(exclusionsText);
    const marvozResponsibilities = parseLines(marvozRespText);
    const clientResponsibilities = parseLines(clientRespText);
    if (
      !scope.length ||
      !deliverables.length ||
      !exclusions.length ||
      !marvozResponsibilities.length ||
      !clientResponsibilities.length
    ) {
      setNotice({
        kind: "err",
        text: "Scope, deliverables, exclusions, and both responsibility lists require at least one item.",
      });
      return;
    }
    setNotice(null);
    try {
      const res = (await run("save", {
        ...(editingId ? { id: editingId } : {}),
        targetId,
        auditId,
        ...(title.trim() ? { title: title.trim() } : {}),
        business,
        mode,
        channels: channels.filter((c) => c.channel.trim().length >= 2),
        commercial,
        scope,
        deliverables,
        exclusions,
        marvozResponsibilities,
        clientResponsibilities,
        costs,
        text: regenerateText ? "" : proposalText,
        regenerateText,
      })) as { proposal: PricingProposalSummary; invalidated: boolean };
      setEditingId(res.proposal.id);
      setTitle(res.proposal.title);
      setProposalText(res.proposal.text);
      setSelectedProposalId(res.proposal.id);
      await refreshSummary(true);
      setTab("proposals");
      setNotice({
        kind: "ok",
        text: res.invalidated
          ? `Saved ${res.proposal.title} (v${res.proposal.version}). Prior approval was invalidated — review and re-approve.`
          : `Saved ${res.proposal.title} (v${res.proposal.version}).`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not save proposal.",
      });
    }
  }

  async function handleSaveProposalTextOnly() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("save", {
        id: selectedProposal.id,
        targetId: selectedProposal.targetId,
        auditId: selectedProposal.auditId,
        title: selectedProposal.title,
        business: selectedProposal.business,
        mode: selectedProposal.mode,
        channels: selectedProposal.channels,
        commercial: selectedProposal.commercial,
        scope: selectedProposal.scope,
        deliverables: selectedProposal.deliverables,
        exclusions: selectedProposal.exclusions,
        marvozResponsibilities: selectedProposal.marvozResponsibilities,
        clientResponsibilities: selectedProposal.clientResponsibilities,
        costs: selectedProposal.costs,
        text: draftEditText,
        regenerateText: false,
      })) as { proposal: PricingProposalSummary; invalidated: boolean };
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: res.invalidated
          ? `Proposal text saved (v${res.proposal.version}). Prior approval invalidated; re-approval required.`
          : `Proposal text updated (v${res.proposal.version}).`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not update proposal text.",
      });
    }
  }

  async function handleRegenerateSelectedText() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("save", {
        id: selectedProposal.id,
        targetId: selectedProposal.targetId,
        auditId: selectedProposal.auditId,
        title: selectedProposal.title,
        business: selectedProposal.business,
        mode: selectedProposal.mode,
        channels: selectedProposal.channels,
        commercial: selectedProposal.commercial,
        scope: selectedProposal.scope,
        deliverables: selectedProposal.deliverables,
        exclusions: selectedProposal.exclusions,
        marvozResponsibilities: selectedProposal.marvozResponsibilities,
        clientResponsibilities: selectedProposal.clientResponsibilities,
        costs: selectedProposal.costs,
        regenerateText: true,
      })) as { proposal: PricingProposalSummary; invalidated: boolean };
      setDraftEditText(res.proposal.text);
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: res.invalidated
          ? `Regenerated safe proposal markdown (v${res.proposal.version}); prior approval invalidated.`
          : `Regenerated safe proposal markdown (v${res.proposal.version}).`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Could not regenerate proposal.",
      });
    }
  }

  async function handlePolishGemini() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("polish_proposal", {
        id: selectedProposal.id,
        tone: polishTone,
        focus: polishFocus,
      })) as { model: string; proposal: PricingProposalSummary };
      setDraftEditText(res.proposal.text);
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: `Proposal polished via Gemini (${res.model}) using client-safe fields only. Review and approve before sharing.`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Gemini polish unavailable.",
      });
    }
  }

  async function handleApprove() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("approve", {
        id: selectedProposal.id,
        overrideUnviable,
        overrideReason,
      })) as { proposal: PricingProposalSummary };
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: `Approved ${res.proposal.title} (v${res.proposal.version}). Ready for controlled Rooms sharing or versioned acceptance.`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Approval failed.",
      });
    }
  }

  async function handleInvalidate() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("invalidate", {
        id: selectedProposal.id,
        reason: "Revoked by admin for commercial revision",
      })) as { proposal: PricingProposalSummary };
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: `Approval revoked. Moved to draft v${res.proposal.version}.`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Could not invalidate approval.",
      });
    }
  }

  async function handleAccept() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("accept", {
        id: selectedProposal.id,
        expectedVersion: selectedProposal.version,
        acceptedByClient: acceptClientSigner,
        acceptanceNote: acceptNote,
        startDate: acceptStartDate || todayIso(),
        assignedManagerIds: acceptManagers,
        existingClientId: acceptExistingClientId,
        createOnboarding: acceptCreateOnboarding,
        createRetainer: acceptCreateRetainer,
      })) as {
        convertedClientId: string;
        convertedClientName: string;
        retainerId: string;
        onboardingPath: string;
        charged: boolean;
      };
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: `Accepted v${selectedProposal.version} → paid client '${res.convertedClientName}' (${res.convertedClientId}). ${res.retainerId ? "Active retainer created." : ""} ${res.onboardingPath ? `Onboarding link ready (${res.onboardingPath}).` : ""} No payment charged.`,
      });
    } catch (err) {
      await refreshSummary(true);
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Acceptance failed.",
      });
    }
  }

  async function handleRevise() {
    if (!selectedProposal) return;
    setNotice(null);
    try {
      const res = (await run("revise", {
        id: selectedProposal.id,
        reason: `Revision from v${selectedProposal.version}`,
      })) as { proposal: PricingProposalSummary };
      await refreshSummary(true);
      setSelectedProposalId(res.proposal.id);
      loadProposalIntoBuilder(res.proposal);
      setNotice({
        kind: "ok",
        text: `Created draft revision v${res.proposal.version} linked to prior version.`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not create revision.",
      });
    }
  }

  async function handleDeleteDraft(id: string) {
    setNotice(null);
    try {
      await run("delete", { id });
      if (editingId === id) resetBuilder();
      await refreshSummary(true);
      setNotice({ kind: "ok", text: "Draft pricing proposal deleted." });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not delete proposal.",
      });
    }
  }

  async function handleSaveSettings() {
    if (!settingsDraft) return;
    setNotice(null);
    try {
      await run("save_settings", settingsDraft);
      await refreshSummary(true);
      setNotice({
        kind: "ok",
        text: "Shared capacity and margin assumptions saved (synced with Founder).",
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Could not save assumptions.",
      });
    }
  }

  const proposals = summary?.proposals ?? [];
  const draftCount = proposals.filter((p) => p.status === "draft").length;
  const approvedCount = proposals.filter((p) => p.status === "approved").length;
  const acceptedCount = proposals.filter((p) => p.status === "accepted").length;

  return (
    <div className="gtm">
      {/* Top Admin Status Bar & Tabs */}
      <section className="panel">
        <div
          className="row"
          style={{ justifyContent: "space-between", marginBottom: ".75rem" }}
        >
          <div className="row">
            <span className="gtm-badge">Admin Only · Marvoz Agency</span>
            <span className="gtm-badge subtle">
              Proposals: {draftCount} draft · {approvedCount} approved ·{" "}
              {acceptedCount} accepted
            </span>
          </div>
          <div className="row">
            <button type="button" onClick={() => go("acquisition")}>
              Agency Leads
            </button>
            <button type="button" onClick={() => go("audits")}>
              Growth Audits
            </button>
            <button type="button" onClick={() => go("rooms")}>
              Deal Rooms
            </button>
            <button type="button" onClick={() => go("founder")}>
              Agency KPIs
            </button>
          </div>
        </div>

        <div className="gtm-tabs" role="tablist" aria-label="Pricing views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "builder"}
            aria-pressed={tab === "builder"}
            onClick={() => setTab("builder")}
          >
            Builder & Simulator
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "proposals"}
            aria-pressed={tab === "proposals"}
            onClick={() => setTab("proposals")}
          >
            Proposals & Approvals ({proposals.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "settings"}
            aria-pressed={tab === "settings"}
            onClick={() => setTab("settings")}
          >
            Capacity & Assumptions
          </button>
        </div>
      </section>

      {notice && (
        <div
          className={notice.kind === "err" ? "gtm-alert" : "gtm-notice"}
          role="status"
        >
          {notice.text}
        </div>
      )}

      {/* TAB 1: BUILDER & INTERACTIVE PROFITABILITY SIMULATOR */}
      {tab === "builder" && (
        <>
          {eligibleProspects.length === 0 ? (
            <section className="panel">
              <h3>No qualified agency leads yet</h3>
              <p className="muted">
                Qualify at least one prospective client in Agency Leads before
                building proposals and pricing.
              </p>
              <div className="row" style={{ marginTop: ".75rem" }}>
                <button
                  type="button"
                  className="primary"
                  onClick={() => go("acquisition")}
                >
                  Open Agency Leads
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* Step 1: Prospect, Audit & Business Inputs */}
              <section className="panel">
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: ".65rem",
                  }}
                >
                  <h3>1. Prospect, Audit & Business Inputs</h3>
                  <div className="row">
                    {editingId && (
                      <button type="button" onClick={resetBuilder}>
                        New Draft
                      </button>
                    )}
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !targetId}
                      onClick={() => void handleRecommend()}
                    >
                      Generate Recommendation
                    </button>
                  </div>
                </div>

                <div className="fields">
                  <label>
                    Prospect (Marvoz Agency)
                    <select
                      value={targetId}
                      onChange={(e) => handleSelectProspect(e.target.value)}
                    >
                      <option value="">Select prospect…</option>
                      {eligibleProspects.map((p) => (
                        <option key={p.targetId} value={p.targetId}>
                          {p.company} [{p.acquisitionStatus}
                          {p.acquisitionScore !== null
                            ? ` · ${p.acquisitionScore}`
                            : ""}
                          ]
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Linked Growth Audit (optional)
                    <select
                      value={auditId}
                      onChange={(e) => setAuditId(e.target.value)}
                      disabled={!selectedProspect}
                    >
                      <option value="">None (abstain from audit claims)</option>
                      {(selectedProspect?.audits ?? []).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.status} · {a.evidenceCount} evidence)
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Business Model
                    <select
                      value={business.businessModel}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          businessModel: e.target.value as BusinessModel,
                        }))
                      }
                    >
                      {BUSINESS_MODEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Target Market / ICP
                    <input
                      type="text"
                      value={business.targetMarket}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          targetMarket: e.target.value,
                        }))
                      }
                      placeholder="e.g. India & MENA mid-market OEMs"
                    />
                  </label>

                  <label>
                    Avg Deal Value (INR)
                    <input
                      type="number"
                      min={0}
                      step={25000}
                      value={business.avgDealValueInr}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          avgDealValueInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Client Gross Margin (%)
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={business.grossMarginPct}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          grossMarginPct: Math.min(
                            100,
                            Math.max(1, Number(e.target.value) || 1),
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    12-Month Revenue Goal (INR)
                    <input
                      type="number"
                      min={0}
                      step={500000}
                      value={business.revenueGoalInr}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          revenueGoalInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Typical Sales Cycle (Days)
                    <input
                      type="number"
                      min={7}
                      max={730}
                      value={business.salesCycleDays}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          salesCycleDays: Math.min(
                            730,
                            Math.max(7, Number(e.target.value) || 30),
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Stated Monthly Budget (INR, 0 = unknown)
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={business.monthlyBudgetInr}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          monthlyBudgetInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Existing Sales Capacity
                    <select
                      value={business.salesCapacity}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          salesCapacity: e.target.value as SalesCapacity,
                        }))
                      }
                    >
                      {SALES_CAPACITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Sales Readiness
                    <select
                      value={business.salesReadiness}
                      onChange={(e) =>
                        setBusiness((b) => ({
                          ...b,
                          salesReadiness: e.target.value as SalesReadiness,
                        }))
                      }
                    >
                      {SALES_READINESS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Proposal Title (optional)
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Auto-generated if left blank"
                    />
                  </label>
                </div>

                {selectedProspect && (
                  <div className="row" style={{ marginTop: ".75rem" }}>
                    <span className="gtm-badge">
                      Qualification: {selectedProspect.acquisitionStatus}
                    </span>
                    {selectedProspect.acquisitionService && (
                      <span className="gtm-badge subtle">
                        Acquisition Service:{" "}
                        {selectedProspect.acquisitionService}
                      </span>
                    )}
                    <span className="gtm-badge subtle">
                      Audit:{" "}
                      {selectedAudit
                        ? `${selectedAudit.title} (${selectedAudit.status})`
                        : "None attached"}
                    </span>
                    {!selectedAudit && (
                      <button type="button" onClick={() => go("audits")}>
                        Create Growth Audit
                      </button>
                    )}
                  </div>
                )}

                {(rationale.length > 0 || missingData.length > 0) && (
                  <div
                    style={{
                      marginTop: ".75rem",
                      display: "grid",
                      gap: ".5rem",
                    }}
                  >
                    {rationale.length > 0 && (
                      <div className="gtm-notice">
                        <strong>Recommendation Rationale:</strong>{" "}
                        {rationale.join(" · ")}
                      </div>
                    )}
                    {missingData.length > 0 && (
                      <div className="gtm-alert">
                        <strong>Data Gaps / Abstentions:</strong>{" "}
                        {missingData.join(" · ")}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Step 2: Commercial Offer & Interactive Profitability Simulator */}
              <section className="panel">
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    marginBottom: ".65rem",
                  }}
                >
                  <h3>
                    2. Commercial Package & Interactive Profitability Simulator
                    (Admin-Only)
                  </h3>
                  <span
                    className="gtm-badge"
                    style={
                      liveSim.viable
                        ? {
                            background: "#ecfdf5",
                            color: "#065f46",
                            borderColor: "#a7f3d0",
                          }
                        : {
                            background: "#fef2f2",
                            color: "#991b1b",
                            borderColor: "#fecaca",
                          }
                    }
                  >
                    {liveSim.viable
                      ? "Viable Engagement"
                      : "Unviable — Adjust Price or Scope"}
                  </span>
                </div>

                {/* Live KPI summary row */}
                <div
                  className="fields"
                  style={{
                    marginBottom: ".85rem",
                    padding: ".75rem",
                    borderRadius: "12px",
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                  }}
                >
                  <div>
                    <div className="muted">Monthly Direct Cost (Est.)</div>
                    <strong>
                      {formatInr(liveSim.monthlyDirectCostInr)}/mo
                    </strong>
                    <div className="muted">
                      Labor {formatInr(liveSim.monthlyLaborCostInr)}
                    </div>
                  </div>
                  <div>
                    <div className="muted">Monthly Gross Profit & Margin</div>
                    <strong>
                      {formatInr(liveSim.monthlyGrossProfitInr)} (
                      {liveSim.monthlyGrossMarginPct}%)
                    </strong>
                    <div className="muted">
                      Floor {costs.floorMarginPct}% · Target{" "}
                      {costs.targetMarginPct}%
                    </div>
                  </div>
                  <div>
                    <div className="muted">
                      Term Total ({commercial.durationMonths}m + Setup)
                    </div>
                    <strong>
                      {formatInr(liveSim.termTotalRevenueInr)} (
                      {liveSim.termGrossMarginPct}% margin)
                    </strong>
                    <div className="muted">
                      Yield {formatInr(liveSim.effectiveHourlyYieldInr)}/hr
                      {liveSim.requiredDealsToBreakEven !== null
                        ? ` · Client BE: ~${liveSim.requiredDealsToBreakEven} deal(s)`
                        : ""}
                    </div>
                  </div>
                  <div>
                    <div className="muted">{liveSim.capacityScopeLabel}</div>
                    <strong>
                      {liveSim.currentUtilizationPct}% →{" "}
                      {liveSim.projectedUtilizationPct}%
                    </strong>
                    <div className="muted">
                      {liveSim.projectedCommittedHours}h /{" "}
                      {liveSim.capacityHours}h monthly
                    </div>
                  </div>
                </div>

                {/* Commercial terms */}
                <div className="fields">
                  <label>
                    Service Mode
                    <select
                      value={mode}
                      onChange={(e) => setMode(e.target.value as Mode)}
                    >
                      <option value="managed">Managed GTM</option>
                      <option value="assisted">Assisted GTM</option>
                    </select>
                  </label>

                  <label>
                    Monthly Retainer (INR)
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={commercial.monthlyInr}
                      onChange={(e) =>
                        setCommercial((c) => ({
                          ...c,
                          monthlyInr: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </label>

                  <label>
                    One-Time Setup Fee (INR)
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={commercial.setupFeeInr}
                      onChange={(e) =>
                        setCommercial((c) => ({
                          ...c,
                          setupFeeInr: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Duration (Months)
                    <input
                      type="number"
                      min={1}
                      max={36}
                      value={commercial.durationMonths}
                      onChange={(e) =>
                        setCommercial((c) => ({
                          ...c,
                          durationMonths: Math.min(
                            36,
                            Math.max(1, Number(e.target.value) || 1),
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Billing Cadence
                    <select
                      value={commercial.billingCadence}
                      onChange={(e) =>
                        setCommercial((c) => ({
                          ...c,
                          billingCadence: e.target.value as BillingCadence,
                        }))
                      }
                    >
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                    </select>
                  </label>

                  <label>
                    Assigned Manager (Capacity Check)
                    <select
                      value={costs.assignedManagerId}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          assignedManagerId: e.target.value,
                        }))
                      }
                    >
                      <option value="">
                        Agency pool (all active managers)
                      </option>
                      {(summary?.capacity.activeManagers ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.committedHours}h / {m.capacityHours}h ·{" "}
                          {m.utilizationPct}%)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Internal Delivery Cost Drivers */}
                <div className="fields" style={{ marginTop: ".85rem" }}>
                  <label>
                    Delivery Hours / Month
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={costs.deliveryHoursPerMonth}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          deliveryHoursPerMonth: Math.max(
                            1,
                            Number(e.target.value) || 1,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Internal Hourly Cost (INR)
                    <input
                      type="number"
                      min={100}
                      step={50}
                      value={costs.hourlyCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          hourlyCostInr: Math.max(
                            100,
                            Number(e.target.value) || 100,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    One-Time Setup Hours
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={costs.setupHours}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          setupHours: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </label>

                  <label>
                    AI & Enrichment Cost / Mo (INR)
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={costs.aiEnrichmentCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          aiEnrichmentCostInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Tools & Data Stack / Mo (INR)
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={costs.toolsCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          toolsCostInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Outreach Infra / Mo (INR)
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={costs.outreachCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          outreachCostInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Content & Creative / Mo (INR)
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={costs.contentCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          contentCostInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Other Direct Cost / Mo (INR)
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={costs.otherCostInr}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          otherCostInr: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Floor Margin (%)
                    <input
                      type="number"
                      min={5}
                      max={90}
                      value={costs.floorMarginPct}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          floorMarginPct: Math.min(
                            90,
                            Math.max(5, Number(e.target.value) || 5),
                          ),
                        }))
                      }
                    />
                  </label>

                  <label>
                    Target Margin (%)
                    <input
                      type="number"
                      min={10}
                      max={95}
                      value={costs.targetMarginPct}
                      onChange={(e) =>
                        setCosts((c) => ({
                          ...c,
                          targetMarginPct: Math.min(
                            95,
                            Math.max(10, Number(e.target.value) || 10),
                          ),
                        }))
                      }
                    />
                  </label>
                </div>

                {/* Viability Flags & One-Click Adjustment Suggestions */}
                {liveSim.flags.length > 0 && (
                  <div
                    style={{
                      marginTop: ".85rem",
                      display: "grid",
                      gap: ".45rem",
                    }}
                  >
                    {liveSim.flags.map((f) => (
                      <div
                        key={f.code}
                        className={
                          f.severity === "blocker" ? "gtm-alert" : "gtm-notice"
                        }
                      >
                        <strong>
                          {f.severity === "blocker" ? "Blocker: " : "Note: "}
                        </strong>
                        {f.message}
                      </div>
                    ))}
                  </div>
                )}

                {liveSim.suggestions.length > 0 && (
                  <div style={{ marginTop: ".75rem" }}>
                    <div className="muted" style={{ marginBottom: ".4rem" }}>
                      Suggested Price / Scope Adjustments (click to apply):
                    </div>
                    <div className="row">
                      {liveSim.suggestions.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          title={s.detail}
                          onClick={() => applySuggestion(s)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Progressive Disclosure: Optional Performance Incentive */}
                <details style={{ marginTop: ".85rem" }}>
                  <summary>
                    Optional Performance Incentive (
                    {commercial.incentive.enabled
                      ? commercial.incentive.type.replace(/_/g, " ")
                      : "Disabled"}
                    )
                  </summary>
                  <div className="fields">
                    <label>
                      <input
                        type="checkbox"
                        checked={commercial.incentive.enabled}
                        onChange={(e) =>
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              enabled: e.target.checked,
                              type:
                                e.target.checked && c.incentive.type === "none"
                                  ? "per_qualified_meeting"
                                  : c.incentive.type,
                            },
                          }))
                        }
                      />
                      Enable performance incentive
                    </label>
                    <label>
                      Incentive Type
                      <select
                        value={commercial.incentive.type}
                        disabled={!commercial.incentive.enabled}
                        onChange={(e) =>
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              type: e.target.value as IncentiveType,
                            },
                          }))
                        }
                      >
                        {INCENTIVE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Fixed Amount (INR)
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        disabled={!commercial.incentive.enabled}
                        value={commercial.incentive.amountInr}
                        onChange={(e) =>
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              amountInr: Math.max(
                                0,
                                Number(e.target.value) || 0,
                              ),
                            },
                          }))
                        }
                      />
                    </label>
                    <label>
                      Rate (%)
                      <input
                        type="number"
                        min={0}
                        max={50}
                        step={0.5}
                        disabled={!commercial.incentive.enabled}
                        value={commercial.incentive.ratePct}
                        onChange={(e) =>
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              ratePct: Math.min(
                                50,
                                Math.max(0, Number(e.target.value) || 0),
                              ),
                            },
                          }))
                        }
                      />
                    </label>
                    <label>
                      Cap (INR, 0 = uncapped)
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        disabled={!commercial.incentive.enabled}
                        value={commercial.incentive.capInr ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              capInr: val > 0 ? val : null,
                            },
                          }));
                        }}
                      />
                    </label>
                    <label>
                      Trigger Condition
                      <input
                        type="text"
                        disabled={!commercial.incentive.enabled}
                        value={commercial.incentive.trigger}
                        onChange={(e) =>
                          setCommercial((c) => ({
                            ...c,
                            incentive: {
                              ...c.incentive,
                              trigger: e.target.value,
                            },
                          }))
                        }
                        placeholder="e.g. Per buyer-confirmed ICP meeting"
                      />
                    </label>
                  </div>
                </details>

                {/* Progressive Disclosure: Channel Plan */}
                <details style={{ marginTop: ".65rem" }}>
                  <summary>Channel Plan ({channels.length} channels)</summary>
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Channel</th>
                          <th>Priority</th>
                          <th>Cadence</th>
                          <th>Monthly Volume</th>
                          <th>Owner</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {channels.map((ch, idx) => (
                          <tr key={idx}>
                            <td>
                              <input
                                type="text"
                                aria-label={`Channel ${idx + 1} name`}
                                value={ch.channel}
                                onChange={(e) =>
                                  setChannels((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? { ...row, channel: e.target.value }
                                        : row,
                                    ),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <select
                                aria-label={`Channel ${idx + 1} priority`}
                                value={ch.role}
                                onChange={(e) =>
                                  setChannels((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            role: e.target.value as
                                              "primary" | "secondary",
                                          }
                                        : row,
                                    ),
                                  )
                                }
                              >
                                <option value="primary">Primary</option>
                                <option value="secondary">Secondary</option>
                              </select>
                            </td>
                            <td>
                              <input
                                type="text"
                                aria-label={`Channel ${idx + 1} cadence`}
                                value={ch.cadence}
                                onChange={(e) =>
                                  setChannels((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? { ...row, cadence: e.target.value }
                                        : row,
                                    ),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                aria-label={`Channel ${idx + 1} volume`}
                                value={ch.monthlyVolume}
                                onChange={(e) =>
                                  setChannels((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            monthlyVolume: e.target.value,
                                          }
                                        : row,
                                    ),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <select
                                aria-label={`Channel ${idx + 1} owner`}
                                value={ch.owner}
                                onChange={(e) =>
                                  setChannels((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            owner: e.target.value as
                                              "marvoz" | "client" | "shared",
                                          }
                                        : row,
                                    ),
                                  )
                                }
                              >
                                <option value="marvoz">Marvoz</option>
                                <option value="client">Client</option>
                                <option value="shared">Shared</option>
                              </select>
                            </td>
                            <td>
                              <button
                                type="button"
                                disabled={channels.length <= 1}
                                onClick={() =>
                                  setChannels((list) =>
                                    list.filter((_, i) => i !== idx),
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
                  <div className="row" style={{ marginTop: ".55rem" }}>
                    <button
                      type="button"
                      disabled={channels.length >= 12}
                      onClick={() =>
                        setChannels((list) => [
                          ...list,
                          {
                            channel: "Partner & Referral Introductions",
                            role: "secondary",
                            cadence: "Monthly warm intros",
                            monthlyVolume: "10–15 warm intros / month",
                            owner: mode === "managed" ? "marvoz" : "shared",
                          },
                        ])
                      }
                    >
                      + Add Channel
                    </button>
                  </div>
                </details>

                {/* Progressive Disclosure: Scope, Deliverables, Exclusions & Responsibilities */}
                <details style={{ marginTop: ".65rem" }}>
                  <summary>
                    Scope, Deliverables, Exclusions & Responsibilities
                  </summary>
                  <div className="fields">
                    <label>
                      Scope (one per line)
                      <textarea
                        rows={4}
                        value={scopeText}
                        onChange={(e) => setScopeText(e.target.value)}
                      />
                    </label>
                    <label>
                      Deliverables (one per line)
                      <textarea
                        rows={4}
                        value={deliverablesText}
                        onChange={(e) => setDeliverablesText(e.target.value)}
                      />
                    </label>
                    <label>
                      Explicit Exclusions (one per line)
                      <textarea
                        rows={4}
                        value={exclusionsText}
                        onChange={(e) => setExclusionsText(e.target.value)}
                      />
                    </label>
                    <label>
                      Marvoz Responsibilities (one per line)
                      <textarea
                        rows={4}
                        value={marvozRespText}
                        onChange={(e) => setMarvozRespText(e.target.value)}
                      />
                    </label>
                    <label>
                      Client Responsibilities (one per line)
                      <textarea
                        rows={4}
                        value={clientRespText}
                        onChange={(e) => setClientRespText(e.target.value)}
                      />
                    </label>
                  </div>
                </details>

                <div
                  className="row"
                  style={{
                    marginTop: ".9rem",
                    justifyContent: "space-between",
                  }}
                >
                  <span className="muted">
                    Internal costs, hours, and margins stay admin-only and are
                    never included in client-facing proposal text.
                  </span>
                  <div className="row">
                    <button
                      type="button"
                      disabled={busy || !targetId}
                      onClick={() => void handleSaveBuilder(false)}
                    >
                      {editingId ? "Update Draft" : "Save Proposal Draft"}
                    </button>
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !targetId}
                      onClick={() => void handleSaveBuilder(true)}
                    >
                      Save & Generate Safe Proposal
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* TAB 2: PROPOSALS, APPROVAL GATE, ROOMS SHARING & VERSIONED ACCEPTANCE */}
      {tab === "proposals" && (
        <>
          <section className="panel">
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                marginBottom: ".65rem",
              }}
            >
              <h3>Commercial Proposals</h3>
              <button
                type="button"
                className="primary"
                onClick={() => setTab("builder")}
              >
                + New Pricing Draft
              </button>
            </div>

            {proposals.length === 0 ? (
              <p className="muted">
                No pricing proposals saved yet. Build a package in Builder &
                Simulator to generate a client-safe commercial proposal.
              </p>
            ) : (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Proposal</th>
                      <th>Mode</th>
                      <th>Commercials</th>
                      <th>Margin (Admin)</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {proposals.map((p) => (
                      <tr
                        key={p.id}
                        style={
                          p.id === selectedProposalId
                            ? { background: "var(--surface-muted)" }
                            : undefined
                        }
                      >
                        <td>
                          <strong>{p.company}</strong>
                          <div className="muted">
                            v{p.version} · {p.title}
                          </div>
                        </td>
                        <td>{p.mode === "managed" ? "Managed" : "Assisted"}</td>
                        <td>
                          <strong>{formatInr(p.monthlyInr)}/mo</strong>
                          <div className="muted">
                            Setup {formatInr(p.setupFeeInr)} ·{" "}
                            {p.durationMonths}m
                          </div>
                        </td>
                        <td>
                          <strong>{p.simulation.monthlyGrossMarginPct}%</strong>
                          <div className="muted">
                            {p.simulation.viable ? "Viable" : "Unviable"} ·{" "}
                            {p.costs.deliveryHoursPerMonth}h/mo
                          </div>
                        </td>
                        <td>
                          <span className="gtm-badge">
                            {p.status}
                            {p.freshness.stale ? " (stale)" : ""}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            <button
                              type="button"
                              onClick={() => setSelectedProposalId(p.id)}
                            >
                              Inspect
                            </button>
                            {p.status !== "accepted" && (
                              <button
                                type="button"
                                onClick={() => loadProposalIntoBuilder(p)}
                              >
                                Edit Terms
                              </button>
                            )}
                            {p.status === "draft" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteDraft(p.id)}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {selectedProposal && (
            <section className="panel">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  marginBottom: ".65rem",
                }}
              >
                <div>
                  <h3>
                    {selectedProposal.title} (v{selectedProposal.version})
                  </h3>
                  <div className="muted">
                    {selectedProposal.company} ·{" "}
                    {selectedProposal.mode === "managed"
                      ? "Managed GTM"
                      : "Assisted GTM"}{" "}
                    · {formatInr(selectedProposal.monthlyInr)}/mo +{" "}
                    {formatInr(selectedProposal.setupFeeInr)} setup ·{" "}
                    {selectedProposal.durationMonths} months
                  </div>
                </div>
                <div className="row">
                  <span className="gtm-badge">
                    Status: {selectedProposal.status}
                  </span>
                  {selectedProposal.status === "approved" &&
                    !selectedProposal.freshness.stale && (
                      <button
                        type="button"
                        className="primary"
                        onClick={() => go("rooms")}
                      >
                        Share Safely in Rooms
                      </button>
                    )}
                  {selectedProposal.status !== "draft" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRevise()}
                    >
                      New Revision (v{selectedProposal.version + 1})
                    </button>
                  )}
                </div>
              </div>

              {selectedProposal.freshness.stale && (
                <div className="gtm-alert" style={{ marginBottom: ".75rem" }}>
                  <strong>Approval Stale:</strong>{" "}
                  {selectedProposal.freshness.reason} Re-approval is required
                  before sharing or recording acceptance.
                </div>
              )}

              {selectedProposal.invalidationReason &&
                selectedProposal.status === "draft" && (
                  <div
                    className="gtm-notice"
                    style={{ marginBottom: ".75rem" }}
                  >
                    <strong>Previous Approval Invalidated:</strong>{" "}
                    {selectedProposal.invalidationReason}
                  </div>
                )}

              {/* Client-Safe Proposal Text Editor */}
              <label>
                Client-Safe Commercial Proposal (Markdown — safe for Rooms
                snapshot; zero internal costs)
                <textarea
                  rows={14}
                  value={draftEditText}
                  disabled={selectedProposal.status === "accepted"}
                  onChange={(e) => setDraftEditText(e.target.value)}
                />
              </label>

              {selectedProposal.status !== "accepted" && (
                <div
                  className="row"
                  style={{
                    marginTop: ".65rem",
                    justifyContent: "space-between",
                  }}
                >
                  <div className="row">
                    <button
                      type="button"
                      disabled={busy || draftEditText === selectedProposal.text}
                      onClick={() => void handleSaveProposalTextOnly()}
                    >
                      Save Text Changes
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRegenerateSelectedText()}
                    >
                      Regenerate from Terms
                    </button>
                  </div>
                  <div className="row">
                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: ".35rem",
                      }}
                    >
                      Tone
                      <select
                        value={polishTone}
                        onChange={(e) =>
                          setPolishTone(
                            e.target.value as
                              "executive" | "consultative" | "concise",
                          )
                        }
                        style={{ marginTop: 0, width: "auto" }}
                      >
                        <option value="executive">Executive</option>
                        <option value="consultative">Consultative</option>
                        <option value="concise">Concise</option>
                      </select>
                    </label>
                    <input
                      type="text"
                      aria-label="Optional Gemini polish focus"
                      value={polishFocus}
                      onChange={(e) => setPolishFocus(e.target.value)}
                      placeholder="Optional polish focus…"
                      style={{ marginTop: 0, width: "200px" }}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePolishGemini()}
                    >
                      Polish with Gemini (Explicit)
                    </button>
                  </div>
                </div>
              )}

              {selectedProposal.aiPolishedAt && (
                <p className="muted" style={{ marginTop: ".4rem" }}>
                  Last Gemini polish:{" "}
                  {selectedProposal.aiPolishedAt.slice(0, 16).replace("T", " ")}{" "}
                  ({selectedProposal.aiModel}) — client-safe fields only.
                </p>
              )}

              {/* Approval Gate */}
              {selectedProposal.status !== "accepted" && (
                <div
                  style={{
                    marginTop: "1rem",
                    paddingTop: ".85rem",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <h3>Admin Approval Gate</h3>
                  <p className="muted" style={{ marginBottom: ".6rem" }}>
                    Admin margin check:{" "}
                    {selectedProposal.simulation.monthlyGrossMarginPct}% monthly
                    / {selectedProposal.simulation.termGrossMarginPct}% term
                    (floor {selectedProposal.costs.floorMarginPct}%).{" "}
                    {selectedProposal.simulation.viable
                      ? "Passes profitability & capacity checks."
                      : "Flagged unviable — adjust terms or supply an explicit admin override."}
                  </p>

                  {!selectedProposal.simulation.viable && (
                    <div className="fields" style={{ marginBottom: ".65rem" }}>
                      <label>
                        <input
                          type="checkbox"
                          checked={overrideUnviable}
                          onChange={(e) =>
                            setOverrideUnviable(e.target.checked)
                          }
                        />
                        Explicitly override unviable engagement flag (admin
                        decision)
                      </label>
                      <label>
                        Admin Override Reason (required if overriding)
                        <input
                          type="text"
                          disabled={!overrideUnviable}
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="e.g. Strategic lighthouse logo with expansion commitment"
                        />
                      </label>
                    </div>
                  )}

                  <div className="row">
                    {(selectedProposal.status === "draft" ||
                      selectedProposal.freshness.stale) && (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void handleApprove()}
                      >
                        Approve Proposal (v{selectedProposal.version})
                      </button>
                    )}
                    {selectedProposal.status === "approved" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleInvalidate()}
                      >
                        Invalidate Approval
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Versioned Acceptance -> Paid Client Onboarding & Retainer Workflow */}
              {selectedProposal.status === "approved" &&
                !selectedProposal.freshness.stale && (
                  <div
                    style={{
                      marginTop: "1rem",
                      paddingTop: ".85rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <h3>
                      Versioned Acceptance → Paid Client Onboarding & Retainer
                      (No Charge)
                    </h3>
                    <p className="muted" style={{ marginBottom: ".65rem" }}>
                      Recording client acceptance for v
                      {selectedProposal.version} provisions the client
                      workspace, generates an onboarding intake link, and
                      creates an active retainer record with no automated
                      billing or charge.
                    </p>

                    <div className="fields">
                      <label>
                        Client Signer / Approver
                        <input
                          type="text"
                          value={acceptClientSigner}
                          onChange={(e) =>
                            setAcceptClientSigner(e.target.value)
                          }
                          placeholder="e.g. VP Sales / Founder name"
                        />
                      </label>
                      <label>
                        Retainer Start Date
                        <input
                          type="date"
                          value={acceptStartDate}
                          onChange={(e) => setAcceptStartDate(e.target.value)}
                        />
                      </label>
                      <label>
                        Target Workspace (Blank = create new paid client)
                        <select
                          value={acceptExistingClientId}
                          onChange={(e) =>
                            setAcceptExistingClientId(e.target.value)
                          }
                        >
                          <option value="">
                            Create new paid client workspace
                          </option>
                          {(summary?.existingClients ?? []).map((c) => (
                            <option key={c.id} value={c.id}>
                              Existing: {c.name} ({c.id})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Acceptance Reference / Note
                        <input
                          type="text"
                          value={acceptNote}
                          onChange={(e) => setAcceptNote(e.target.value)}
                          placeholder="e.g. Confirmed via Deal Room / Email"
                        />
                      </label>
                    </div>

                    {(summary?.capacity.activeManagers.length ?? 0) > 0 && (
                      <div style={{ marginTop: ".65rem" }}>
                        <div
                          className="muted"
                          style={{ marginBottom: ".35rem" }}
                        >
                          Assign Delivery Managers to New Client Workspace:
                        </div>
                        <div className="row">
                          {(summary?.capacity.activeManagers ?? []).map((m) => {
                            const checked = acceptManagers.includes(m.id);
                            return (
                              <label
                                key={m.id}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setAcceptManagers((prev) =>
                                      e.target.checked
                                        ? [...prev, m.id]
                                        : prev.filter((id) => id !== m.id),
                                    )
                                  }
                                />
                                {m.label} ({m.utilizationPct}%)
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="row" style={{ marginTop: ".65rem" }}>
                      <label
                        style={{ display: "inline-flex", alignItems: "center" }}
                      >
                        <input
                          type="checkbox"
                          checked={acceptCreateOnboarding}
                          onChange={(e) =>
                            setAcceptCreateOnboarding(e.target.checked)
                          }
                        />
                        Generate client onboarding link & kickoff task
                      </label>
                      <label
                        style={{ display: "inline-flex", alignItems: "center" }}
                      >
                        <input
                          type="checkbox"
                          checked={acceptCreateRetainer}
                          onChange={(e) =>
                            setAcceptCreateRetainer(e.target.checked)
                          }
                        />
                        Create active retainer record (auto-invoice off, no
                        charge)
                      </label>
                    </div>

                    <div className="row" style={{ marginTop: ".75rem" }}>
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void handleAccept()}
                      >
                        Record Acceptance (v{selectedProposal.version}) & Launch
                        Onboarding
                      </button>
                    </div>
                  </div>
                )}

              {/* Accepted Outcome Summary */}
              {selectedProposal.status === "accepted" && (
                <div className="gtm-notice" style={{ marginTop: "1rem" }}>
                  <strong>
                    Accepted Snapshot (v
                    {selectedProposal.acceptedVersion ??
                      selectedProposal.version}
                    )
                  </strong>
                  <div>
                    Accepted at{" "}
                    {selectedProposal.acceptedAt.slice(0, 16).replace("T", " ")}{" "}
                    by {selectedProposal.acceptedBy}
                    {selectedProposal.acceptedByClient
                      ? ` · Client signer: ${selectedProposal.acceptedByClient}`
                      : ""}
                  </div>
                  <div>
                    Paid Client Workspace:{" "}
                    <strong>{selectedProposal.convertedClientName}</strong> (
                    <code>{selectedProposal.convertedClientId}</code>)
                    {selectedProposal.retainerId
                      ? ` · Retainer ID: ${selectedProposal.retainerId}`
                      : ""}
                    {selectedProposal.onboardingPath
                      ? ` · Onboarding Path: ${selectedProposal.onboardingPath}`
                      : ""}
                  </div>
                  <div className="muted">
                    No automatic payment was charged. Use Client Operations →
                    Revenue to draft invoices manually when ready.
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* TAB 3: CAPACITY & SHARED ASSUMPTIONS */}
      {tab === "settings" && summary && settingsDraft && (
        <>
          <section className="panel">
            <h3>Live Manager Capacity (Observed)</h3>
            <p className="muted" style={{ marginBottom: ".65rem" }}>
              {summary.capacity.observedBasis}
            </p>
            {summary.capacity.activeManagers.length === 0 ? (
              <div className="gtm-notice">
                No active manager access codes found. Create managers in
                Platform Management → Team to track per-manager delivery
                capacity.
              </div>
            ) : (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Manager</th>
                      <th>Active Retainer Clients</th>
                      <th>Committed Hours / Mo</th>
                      <th>Capacity Hours / Mo</th>
                      <th>Utilization</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.capacity.activeManagers.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong>{m.label}</strong>
                        </td>
                        <td>{m.activeClientCount}</td>
                        <td>{m.committedHours}h</td>
                        <td>{m.capacityHours}h</td>
                        <td>
                          <span className="gtm-badge">{m.utilizationPct}%</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h3>
              Shared Agency Capacity & Margin Assumptions (Synced with Founder)
            </h3>
            <p className="muted" style={{ marginBottom: ".75rem" }}>
              Admin-only planning baselines shared between Pricing and Founder
              Cockpit. Changes here affect floor-margin checks and capacity
              projections.
            </p>
            <div className="fields">
              <label>
                Manager Monthly Capacity (Hours)
                <input
                  type="number"
                  min={20}
                  max={400}
                  value={settingsDraft.managerMonthlyCapacityHours}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            managerMonthlyCapacityHours:
                              Number(e.target.value) || 140,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Default Managed Hours / Client
                <input
                  type="number"
                  min={4}
                  max={200}
                  value={settingsDraft.managedHoursPerClient}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            managedHoursPerClient: Number(e.target.value) || 32,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Default Assisted Hours / Client
                <input
                  type="number"
                  min={2}
                  max={150}
                  value={settingsDraft.assistedHoursPerClient}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            assistedHoursPerClient:
                              Number(e.target.value) || 16,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Manager Monthly Salary Baseline (INR)
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={settingsDraft.managerMonthlySalaryInr}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            managerMonthlySalaryInr:
                              Number(e.target.value) || 0,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Agency Fixed Overhead / Mo (INR)
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={settingsDraft.agencyFixedOverheadInr}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            agencyFixedOverheadInr: Number(e.target.value) || 0,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Default AI & Tool Cost / Client (INR)
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={settingsDraft.aiToolCostPerClientInr}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            aiToolCostPerClientInr: Number(e.target.value) || 0,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Floor Gross Margin (%)
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={settingsDraft.floorGrossMarginPct}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            floorGrossMarginPct: Number(e.target.value) || 35,
                          }
                        : s,
                    )
                  }
                />
              </label>
              <label>
                Target Gross Margin (%)
                <input
                  type="number"
                  min={10}
                  max={95}
                  value={settingsDraft.targetGrossMarginPct}
                  onChange={(e) =>
                    setSettingsDraft((s) =>
                      s
                        ? {
                            ...s,
                            targetGrossMarginPct: Number(e.target.value) || 50,
                          }
                        : s,
                    )
                  }
                />
              </label>
            </div>
            <div className="row" style={{ marginTop: ".85rem" }}>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void handleSaveSettings()}
              >
                Save Assumptions
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
