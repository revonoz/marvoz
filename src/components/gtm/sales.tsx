"use client";

import { useMemo, useState } from "react";
import type { Item, PanelProps } from "@/lib/gtm/model";

type TabId = "deals" | "activities" | "meetings" | "intel" | "proposals" | "crm";
type DealStage = "qualified" | "meeting" | "rfq" | "proposal" | "won" | "lost";
type DealAttribution = "sourced" | "influenced";
type CalendarProvider = "ics" | "google" | "microsoft";
type DocumentType = "proposal" | "sow" | "quotation";
type CrmProvider = "hubspot" | "zoho" | "salesforce";

interface LineItemDraft {
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

interface IntegrationStatusResult {
  clientId: string;
  envSuffix: string;
  liveEnabled: boolean;
  serviceMode: "managed" | "assisted";
  calendar: {
    ics: { configured: boolean; mode: string };
    google: { configured: boolean; mode: string; envKey: string };
    microsoft: { configured: boolean; mode: string; envKey: string };
  };
  crm: {
    hubspot: { configured: boolean; mode: string; envKey: string };
    zoho: { configured: boolean; mode: string; envKey: string; domainEnvKey: string };
    salesforce: { configured: boolean; mode: string; envKey: string; instanceEnvKey: string };
  };
}

const DEAL_STAGES: DealStage[] = [
  "qualified",
  "meeting",
  "rfq",
  "proposal",
  "won",
  "lost",
];

const STAGE_LABELS: Record<DealStage, string> = {
  qualified: "Qualified",
  meeting: "Meeting",
  rfq: "RFQ / Scope",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
};

const ACTIVITY_TYPES = [
  "call",
  "email",
  "meeting",
  "whatsapp",
  "linkedin",
  "rfq",
  "demo",
  "followup",
  "note",
] as const;

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "deals", label: "Deals & Pipeline" },
  { id: "activities", label: "Activities & Follow-ups" },
  { id: "meetings", label: "Meetings & Calendar" },
  { id: "intel", label: "Briefings & Transcripts" },
  { id: "proposals", label: "Proposals / SOW / Quotes" },
  { id: "crm", label: "CRM Sync" },
];

function asStr(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNum(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asStrList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)).filter(Boolean) : [];
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatCurrency(amount: number, currency: string): string {
  const code = currency === "USD" || currency === "EUR" ? currency : "INR";
  return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 0,
  }).format(amount);
}

function hexEnvSuffix(clientId: string): string {
  const bytes = new TextEncoder().encode(clientId);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function downloadFile(filename: string, content: string, contentType: string) {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function parseAttendees(raw: string): Array<{ name?: string; email: string }> {
  return raw
    .split(/[\n,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = entry.match(/^(.+?)\s*<([^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)>$/);
      if (m) {
        return { name: m[1].trim(), email: m[2].trim() };
      }
      return { email: entry };
    });
}

function defaultMeetingInputValue(): string {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}

export default function SalesPanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const [tab, setTab] = useState<TabId>("deals");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [statusInfo, setStatusInfo] = useState<IntegrationStatusResult | null>(null);

  const targets = campaign.targets;
  const defaultTargetId = targets[0]?.id ?? "";

  const targetMap = useMemo(() => {
    const map = new Map<string, (typeof targets)[number]>();
    for (const t of targets) map.set(t.id, t);
    return map;
  }, [targets]);

  const deals = useMemo(() => items.filter((i) => i.kind === "deal"), [items]);
  const meetings = useMemo(() => items.filter((i) => i.kind === "meeting"), [items]);
  const proposals = useMemo(() => items.filter((i) => i.kind === "proposal"), [items]);
  const tasks = useMemo(() => items.filter((i) => i.kind === "task"), [items]);
  const approvals = useMemo(() => items.filter((i) => i.kind === "approval"), [items]);
  const activities = useMemo(() => items.filter((i) => i.kind === "activity"), [items]);
  const briefs = useMemo(() => items.filter((i) => i.kind === "brief"), [items]);
  const transcripts = useMemo(() => items.filter((i) => i.kind === "transcript"), [items]);
  const contacts = useMemo(() => items.filter((i) => i.kind === "contact"), [items]);
  const crmLogs = useMemo(() => items.filter((i) => i.kind === "crm_sync"), [items]);
  const approvedKnowledgeCount = useMemo(
    () =>
      items.filter(
        (i) => (i.kind === "knowledge" || i.kind === "passport") && i.status === "approved",
      ).length,
    [items],
  );

  const approvalById = useMemo(() => {
    const map = new Map<string, Item>();
    for (const a of approvals) map.set(a.id, a);
    return map;
  }, [approvals]);

  const metrics = useMemo(() => {
    let activePipeline = 0;
    let weightedPipeline = 0;
    let wonTotal = 0;
    let wonSourced = 0;
    let wonInfluenced = 0;
    let lostCount = 0;
    for (const d of deals) {
      const val = asNum(d.data.value, 0);
      const prob = asNum(d.data.probability, 30);
      if (d.status === "won") {
        wonTotal += val;
        if (asStr(d.data.attribution, "sourced") === "influenced") {
          wonInfluenced += val;
        } else {
          wonSourced += val;
        }
      } else if (d.status === "lost") {
        lostCount++;
      } else {
        activePipeline += val;
        weightedPipeline += Math.round((val * prob) / 100);
      }
    }
    const scheduledMeetings = meetings.filter((m) => m.status === "scheduled").length;
    const heldMeetings = meetings.filter((m) => m.status === "held").length;
    const approvedProposals = proposals.filter((p) => {
      const linked = approvalById.get(asStr(p.data.approvalId));
      return p.status === "approved" || linked?.status === "approved";
    }).length;
    const openFollowups = tasks.filter((t) => t.status !== "done").length;
    const clientOutcomes = tasks.filter(
      (t) => asStr(t.data.owner) === "client" && asStr(t.data.outcome).trim().length > 0,
    ).length;

    return {
      activePipeline,
      weightedPipeline,
      wonTotal,
      wonSourced,
      wonInfluenced,
      lostCount,
      scheduledMeetings,
      heldMeetings,
      approvedProposals,
      openFollowups,
      clientOutcomes,
    };
  }, [deals, meetings, proposals, tasks, approvalById]);

  const envSuffix = useMemo(() => hexEnvSuffix(campaign.id), [campaign.id]);

  // Deal form state
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [editingDealId, setEditingDealId] = useState<string>("");
  const [dealTargetId, setDealTargetId] = useState<string>(defaultTargetId);
  const [dealTitle, setDealTitle] = useState<string>("");
  const [dealValue, setDealValue] = useState<string>("0");
  const [dealStage, setDealStage] = useState<DealStage>("qualified");
  const [dealSource, setDealSource] = useState<string>("outbound");
  const [dealAttribution, setDealAttribution] = useState<DealAttribution>("sourced");
  const [dealDue, setDealDue] = useState<string>("");
  const [dealContactId, setDealContactId] = useState<string>("");
  const [dealNextStep, setDealNextStep] = useState<string>("");
  const [dealLossReason, setDealLossReason] = useState<string>("");
  const [dealWinNote, setDealWinNote] = useState<string>("");
  const [dealNotes, setDealNotes] = useState<string>("");
  const [lossPromptDeal, setLossPromptDeal] = useState<{ id: string; title: string; reason: string } | null>(null);

  // Activity & follow-up form state
  const [actTargetId, setActTargetId] = useState<string>(defaultTargetId);
  const [actDealId, setActDealId] = useState<string>("");
  const [actType, setActType] = useState<(typeof ACTIVITY_TYPES)[number]>("call");
  const [actTitle, setActTitle] = useState<string>("");
  const [actSummary, setActSummary] = useState<string>("");
  const [actOutcome, setActOutcome] = useState<string>("");
  const [actContactEmail, setActContactEmail] = useState<string>("");
  const [actFollowupTitle, setActFollowupTitle] = useState<string>("");
  const [actFollowupDue, setActFollowupDue] = useState<string>("");
  const [actFollowupOwner, setActFollowupOwner] = useState<"staff" | "client">("staff");

  const [fuTargetId, setFuTargetId] = useState<string>(defaultTargetId);
  const [fuDealId, setFuDealId] = useState<string>("");
  const [fuTitle, setFuTitle] = useState<string>("");
  const [fuDue, setFuDue] = useState<string>("");
  const [fuOwner, setFuOwner] = useState<"staff" | "client">("staff");
  const [fuNote, setFuNote] = useState<string>("");
  const [taskOutcomeDrafts, setTaskOutcomeDrafts] = useState<Record<string, string>>({});

  // Meeting form state
  const [mtgTargetId, setMtgTargetId] = useState<string>(defaultTargetId);
  const [mtgDealId, setMtgDealId] = useState<string>("");
  const [mtgTitle, setMtgTitle] = useState<string>("");
  const [mtgStart, setMtgStart] = useState<string>(defaultMeetingInputValue);
  const [mtgDuration, setMtgDuration] = useState<string>("30");
  const [mtgTimezone, setMtgTimezone] = useState<string>("Asia/Kolkata");
  const [mtgLocation, setMtgLocation] = useState<string>("");
  const [mtgAttendees, setMtgAttendees] = useState<string>("");
  const [mtgProvider, setMtgProvider] = useState<CalendarProvider>("ics");
  const [mtgAgenda, setMtgAgenda] = useState<string>("");
  const [mtgSyncCalendar, setMtgSyncCalendar] = useState<boolean>(false);
  const [mtgAdvanceDeal, setMtgAdvanceDeal] = useState<boolean>(true);

  // Brief & Transcript state
  const [prepTargetId, setPrepTargetId] = useState<string>(defaultTargetId);
  const [prepDealId, setPrepDealId] = useState<string>("");
  const [prepMeetingId, setPrepMeetingId] = useState<string>("");
  const [prepObjective, setPrepObjective] = useState<string>("");
  const [prepUseAi, setPrepUseAi] = useState<boolean>(false);

  const [trTargetId, setTrTargetId] = useState<string>(defaultTargetId);
  const [trMeetingId, setTrMeetingId] = useState<string>("");
  const [trDealId, setTrDealId] = useState<string>("");
  const [trTitle, setTrTitle] = useState<string>("");
  const [trConsent, setTrConsent] = useState<boolean>(false);
  const [trConsentBasis, setTrConsentBasis] = useState<string>(
    "All attendees verbally confirmed recording and transcript analysis consent at call start.",
  );
  const [trText, setTrText] = useState<string>("");
  const [trCreateTasks, setTrCreateTasks] = useState<boolean>(true);
  const [trAssignClientTasks, setTrAssignClientTasks] = useState<boolean>(false);
  const [trCreateFollowup, setTrCreateFollowup] = useState<boolean>(true);
  const [trUseAi, setTrUseAi] = useState<boolean>(false);

  // Proposal / SOW / Quote state
  const [propTargetId, setPropTargetId] = useState<string>(defaultTargetId);
  const [propDealId, setPropDealId] = useState<string>("");
  const [propDocType, setPropDocType] = useState<DocumentType>("proposal");
  const [propTitle, setPropTitle] = useState<string>("");
  const [propCurrency, setPropCurrency] = useState<"INR" | "USD" | "EUR">("INR");
  const [propValidUntil, setPropValidUntil] = useState<string>("");
  const [propTax, setPropTax] = useState<string>("18");
  const [propTimeline, setPropTimeline] = useState<string>("");
  const [propScope, setPropScope] = useState<string>("");
  const [propAssumptions, setPropAssumptions] = useState<string>("");
  const [propUseAi, setPropUseAi] = useState<boolean>(false);
  const [propLines, setPropLines] = useState<LineItemDraft[]>([
    { description: "", unit: "engagement", quantity: 1, unitPrice: 0 },
  ]);
  const [editingProposal, setEditingProposal] = useState<{
    id: string;
    title: string;
    markdown: string;
  } | null>(null);
  const [rejectProposalDraft, setRejectProposalDraft] = useState<{
    id: string;
    title: string;
    reason: string;
  } | null>(null);

  // CRM sync state
  const [crmProvider, setCrmProvider] = useState<CrmProvider>("hubspot");
  const [crmAuthorized, setCrmAuthorized] = useState<boolean>(false);
  const [crmSelectedDealIds, setCrmSelectedDealIds] = useState<string[]>([]);
  const [crmLastResult, setCrmLastResult] = useState<Record<string, unknown> | null>(null);

  async function act<T = unknown>(
    action: string,
    payload: unknown,
    successText?: string,
  ): Promise<T | null> {
    setNotice(null);
    try {
      const res = (await run(action, payload)) as T;
      if (successText) setNotice({ kind: "ok", text: successText });
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Action failed.";
      setNotice({ kind: "err", text: msg });
      return null;
    }
  }

  function resetDealForm() {
    setEditingDealId("");
    setDealTitle("");
    setDealValue("0");
    setDealStage("qualified");
    setDealSource("outbound");
    setDealAttribution("sourced");
    setDealDue("");
    setDealContactId("");
    setDealNextStep("");
    setDealLossReason("");
    setDealWinNote("");
    setDealNotes("");
  }

  function startEditDeal(d: Item) {
    setEditingDealId(d.id);
    setDealTargetId(d.targetId || defaultTargetId);
    setDealTitle(d.title);
    setDealValue(String(asNum(d.data.value, 0)));
    setDealStage(
      (DEAL_STAGES.includes(d.status as DealStage) ? d.status : "qualified") as DealStage,
    );
    setDealSource(asStr(d.data.source, "outbound"));
    setDealAttribution(
      asStr(d.data.attribution, "sourced") === "influenced" ? "influenced" : "sourced",
    );
    setDealDue(d.due);
    setDealContactId(asStr(d.data.contactId));
    setDealNextStep(asStr(d.data.nextStep));
    setDealLossReason(asStr(d.data.lossReason));
    setDealWinNote(asStr(d.data.winNote));
    setDealNotes(asStr(d.data.notes));
  }

  const filteredDeals = useMemo(
    () => (stageFilter === "all" ? deals : deals.filter((d) => d.status === stageFilter)),
    [deals, stageFilter],
  );

  const effectiveDealTargetId = dealTargetId || defaultTargetId;
  const effectiveActTargetId = actTargetId || defaultTargetId;
  const effectiveMtgTargetId = mtgTargetId || defaultTargetId;
  const effectivePrepTargetId = prepTargetId || defaultTargetId;
  const effectiveTrTargetId = trTargetId || defaultTargetId;
  const effectivePropTargetId = propTargetId || defaultTargetId;

  const proposalPreviewTotals = useMemo(() => {
    const valid = propLines.filter((l) => l.description.trim().length > 0);
    const subtotal = Math.round(
      valid.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0),
    );
    const rate = Math.max(0, Math.min(50, Number(propTax) || 0));
    const tax = Math.round((subtotal * rate) / 100);
    return { subtotal, tax, total: subtotal + tax };
  }, [propLines, propTax]);

  return (
    <div className="space-y-4">
      {/* KPI & Cross-Section Overview */}
      <section className="panel">
        <div className="row justify-between items-center mb-3">
          <div>
            <h2>Sales Pipeline, Meetings &amp; Commercial Execution</h2>
            <p className="muted">
              Service mode: <strong>{service.mode === "assisted" ? "Assisted" : "Managed"}</strong>{" "}
              &middot;{" "}
              {service.mode === "assisted"
                ? "Clients can approve proposals AND complete assigned portal tasks with outcome updates."
                : "Clients see safe results and can approve/reject explicit approval requests only."}
            </p>
          </div>
          <div className="row">
            <button type="button" onClick={() => go("knowledge")}>
              Knowledge ({approvedKnowledgeCount} approved)
            </button>
            <button type="button" onClick={() => go("engage")}>
              Engage Drafts
            </button>
            <button type="button" onClick={() => go("revenue")}>
              Revenue &amp; Attribution
            </button>
            <button type="button" onClick={() => go("delivery")}>
              Delivery &amp; Portal
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
            <div className="muted text-xs">Active Pipeline</div>
            <div className="text-lg font-semibold">{formatInr(metrics.activePipeline)}</div>
            <div className="muted text-xs">Weighted: {formatInr(metrics.weightedPipeline)}</div>
          </div>
          <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
            <div className="muted text-xs">Won Revenue</div>
            <div className="text-lg font-semibold text-[var(--accent)]">
              {formatInr(metrics.wonTotal)}
            </div>
            <div className="muted text-xs">
              Sourced {formatInr(metrics.wonSourced)} &middot; Influenced{" "}
              {formatInr(metrics.wonInfluenced)}
            </div>
          </div>
          <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
            <div className="muted text-xs">Meetings</div>
            <div className="text-lg font-semibold">
              {metrics.scheduledMeetings} scheduled / {metrics.heldMeetings} held
            </div>
            <div className="muted text-xs">{transcripts.length} consented transcripts</div>
          </div>
          <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
            <div className="muted text-xs">Proposals / SOW / Quotes</div>
            <div className="text-lg font-semibold">
              {metrics.approvedProposals} / {proposals.length} approved
            </div>
            <div className="muted text-xs">Export gated on human sign-off</div>
          </div>
          <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
            <div className="muted text-xs">Follow-ups &amp; Portal Outcomes</div>
            <div className="text-lg font-semibold">{metrics.openFollowups} open</div>
            <div className="muted text-xs">{metrics.clientOutcomes} client portal outcomes</div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`mt-3 p-3 rounded border text-sm ${
              notice.kind === "err"
                ? "border-red-300 bg-red-50 text-red-900"
                : "border-[var(--sage)] bg-[var(--surface-muted)] text-[var(--text)]"
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="row mt-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={tab === t.id ? "primary" : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {targets.length === 0 && (
        <section className="panel">
          <h3>No targets configured for this client yet</h3>
          <p className="muted">
            Deals, meetings, briefings, and proposals link directly to client targets. Add targets in
            Discovery or Campaigns first to unlock full target-linked workflows.
          </p>
          <div className="row mt-2">
            <button type="button" className="primary" onClick={() => go("discover")}>
              Go to Discovery
            </button>
          </div>
        </section>
      )}

      {/* TAB 1: DEALS & PIPELINE */}
      {tab === "deals" && (
        <>
          <section className="panel">
            <div className="row justify-between items-center mb-3">
              <div>
                <h3>{editingDealId ? "Edit Target-Linked Deal" : "New Target-Linked Deal"}</h3>
                <p className="muted">
                  All deal values are tracked in INR with explicit source and revenue attribution
                  (sourced vs influenced).
                </p>
              </div>
              {editingDealId && (
                <button type="button" onClick={resetDealForm}>
                  Cancel Edit
                </button>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!effectiveDealTargetId) {
                  setNotice({ kind: "err", text: "Select a client target for this deal." });
                  return;
                }
                const saved = await act(
                  "deal_save",
                  {
                    ...(editingDealId ? { id: editingDealId } : {}),
                    targetId: effectiveDealTargetId,
                    title: dealTitle,
                    status: dealStage,
                    value: Number(dealValue) || 0,
                    source: dealSource,
                    attribution: dealAttribution,
                    due: dealDue,
                    contactId: dealContactId || undefined,
                    nextStep: dealNextStep || undefined,
                    lossReason: dealStage === "lost" ? dealLossReason : undefined,
                    winNote: dealStage === "won" ? dealWinNote : undefined,
                    notes: dealNotes || undefined,
                  },
                  editingDealId ? "Deal updated." : "Deal created and linked to target.",
                );
                if (saved) resetDealForm();
              }}
            >
              <div className="fields">
                <label>
                  Target Account
                  <select
                    value={effectiveDealTargetId}
                    onChange={(e) => setDealTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Deal Title
                  <input
                    value={dealTitle}
                    onChange={(e) => setDealTitle(e.target.value)}
                    placeholder="e.g. Precision Machining Pilot — Batch 1"
                    required
                  />
                </label>

                <label>
                  Value (INR)
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={dealValue}
                    onChange={(e) => setDealValue(e.target.value)}
                    required
                  />
                </label>

                <label>
                  Stage / Outcome
                  <select
                    value={dealStage}
                    onChange={(e) => setDealStage(e.target.value as DealStage)}
                  >
                    {DEAL_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Attribution (Revenue tie-in)
                  <select
                    value={dealAttribution}
                    onChange={(e) => setDealAttribution(e.target.value as DealAttribution)}
                  >
                    <option value="sourced">Sourced by Marvoz</option>
                    <option value="influenced">Influenced by Marvoz</option>
                  </select>
                </label>

                <label>
                  Source Channel
                  <input
                    value={dealSource}
                    onChange={(e) => setDealSource(e.target.value)}
                    placeholder="outbound, radar, referral, inbound..."
                    required
                  />
                </label>

                <label>
                  Target Close / Next Date
                  <input
                    type="date"
                    value={dealDue}
                    onChange={(e) => setDealDue(e.target.value)}
                  />
                </label>

                <label>
                  Primary Contact (optional)
                  <select
                    value={dealContactId}
                    onChange={(e) => setDealContactId(e.target.value)}
                  >
                    <option value="">None linked</option>
                    {contacts
                      .filter((c) => !effectiveDealTargetId || c.targetId === effectiveDealTargetId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} {asStr(c.data.role) ? `(${asStr(c.data.role)})` : ""}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              <div className="fields mt-3">
                <label>
                  Next Step
                  <input
                    value={dealNextStep}
                    onChange={(e) => setDealNextStep(e.target.value)}
                    placeholder="e.g. Confirm technical spec sheet & book scoping call"
                  />
                </label>

                {dealStage === "lost" && (
                  <label>
                    Loss Reason (required)
                    <input
                      value={dealLossReason}
                      onChange={(e) => setDealLossReason(e.target.value)}
                      placeholder="e.g. Price variance, incumbent retained, timeline deferred"
                      required
                    />
                  </label>
                )}

                {dealStage === "won" && (
                  <label>
                    Win Summary / PO Reference
                    <input
                      value={dealWinNote}
                      onChange={(e) => setDealWinNote(e.target.value)}
                      placeholder="e.g. PO received, kickoff scheduled"
                    />
                  </label>
                )}
              </div>

              <label className="block mt-3">
                Commercial Notes
                <textarea
                  rows={2}
                  value={dealNotes}
                  onChange={(e) => setDealNotes(e.target.value)}
                  placeholder="Key buyer context, commercial constraints, competitors..."
                />
              </label>

              <div className="row mt-3">
                <button type="submit" className="primary" disabled={busy || targets.length === 0}>
                  {editingDealId ? "Save Deal Changes" : "Create Deal"}
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <div className="row justify-between items-center mb-3">
              <h3>Active &amp; Closed Deals ({filteredDeals.length})</h3>
              <div className="row">
                <button
                  type="button"
                  className={stageFilter === "all" ? "primary" : undefined}
                  onClick={() => setStageFilter("all")}
                >
                  All ({deals.length})
                </button>
                {DEAL_STAGES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={stageFilter === s ? "primary" : undefined}
                    onClick={() => setStageFilter(s)}
                  >
                    {STAGE_LABELS[s]} ({deals.filter((d) => d.status === s).length})
                  </button>
                ))}
              </div>
            </div>

            {lossPromptDeal && (
              <div className="p-3 mb-3 rounded border border-amber-300 bg-amber-50">
                <div className="font-medium text-sm mb-2">
                  Record Loss Reason for &ldquo;{lossPromptDeal.title}&rdquo;
                </div>
                <div className="row">
                  <input
                    className="flex-1"
                    value={lossPromptDeal.reason}
                    onChange={(e) =>
                      setLossPromptDeal({ ...lossPromptDeal, reason: e.target.value })
                    }
                    placeholder="Why was this deal lost?"
                  />
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !lossPromptDeal.reason.trim()}
                    onClick={async () => {
                      const ok = await act(
                        "deal_stage",
                        {
                          id: lossPromptDeal.id,
                          status: "lost",
                          lossReason: lossPromptDeal.reason.trim(),
                        },
                        "Deal marked lost with recorded reason.",
                      );
                      if (ok) setLossPromptDeal(null);
                    }}
                  >
                    Confirm Lost
                  </button>
                  <button type="button" onClick={() => setLossPromptDeal(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {filteredDeals.length === 0 ? (
              <p className="muted">No deals in this stage yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Deal</th>
                      <th>Value (INR)</th>
                      <th>Stage</th>
                      <th>Attribution &amp; Source</th>
                      <th>Close / Due</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDeals.map((d) => {
                      const target = targetMap.get(d.targetId);
                      const extIds =
                        d.data.externalIds && typeof d.data.externalIds === "object"
                          ? Object.keys(d.data.externalIds as Record<string, unknown>)
                          : [];
                      return (
                        <tr key={d.id}>
                          <td>{target?.company || d.targetId || "Unlinked"}</td>
                          <td>
                            <div className="font-medium">{d.title}</div>
                            {asStr(d.data.nextStep) && (
                              <div className="muted text-xs">Next: {asStr(d.data.nextStep)}</div>
                            )}
                            {d.status === "lost" && asStr(d.data.lossReason) && (
                              <div className="text-xs text-red-700">
                                Loss: {asStr(d.data.lossReason)}
                              </div>
                            )}
                            {extIds.length > 0 && (
                              <div className="muted text-xs">CRM: {extIds.join(", ")}</div>
                            )}
                          </td>
                          <td>{formatInr(asNum(d.data.value, 0))}</td>
                          <td>
                            <select
                              aria-label={`Stage for ${d.title}`}
                              value={d.status}
                              disabled={busy}
                              onChange={(e) => {
                                const nextStage = e.target.value as DealStage;
                                if (nextStage === "lost") {
                                  setLossPromptDeal({
                                    id: d.id,
                                    title: d.title,
                                    reason: asStr(d.data.lossReason),
                                  });
                                  return;
                                }
                                void act(
                                  "deal_stage",
                                  { id: d.id, status: nextStage },
                                  `Moved "${d.title}" to ${STAGE_LABELS[nextStage]}.`,
                                );
                              }}
                            >
                              {DEAL_STAGES.map((s) => (
                                <option key={s} value={s}>
                                  {STAGE_LABELS[s]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <div>{asStr(d.data.attribution, "sourced")}</div>
                            <div className="muted text-xs">{asStr(d.data.source, "outbound")}</div>
                          </td>
                          <td>{d.due || "—"}</td>
                          <td>
                            <div className="row">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setPrepTargetId(d.targetId);
                                  setPrepDealId(d.id);
                                  setTab("intel");
                                }}
                              >
                                Prepare
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setMtgTargetId(d.targetId);
                                  setMtgDealId(d.id);
                                  setMtgTitle(`Discovery & Scoping: ${target?.company || d.title}`);
                                  setTab("meetings");
                                }}
                              >
                                Meet
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setPropTargetId(d.targetId);
                                  setPropDealId(d.id);
                                  setPropLines([
                                    {
                                      description: d.title,
                                      unit: "engagement",
                                      quantity: 1,
                                      unitPrice: asNum(d.data.value, 0),
                                    },
                                  ]);
                                  setTab("proposals");
                                }}
                              >
                                Proposal
                              </button>
                              <button type="button" onClick={() => startEditDeal(d)}>
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  void act("deal_delete", { id: d.id }, `Deleted "${d.title}".`);
                                }}
                              >
                                Delete
                              </button>
                            </div>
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

      {/* TAB 2: ACTIVITIES & FOLLOW-UPS */}
      {tab === "activities" && (
        <>
          <section className="panel">
            <h3>Log Sales Activity</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await act(
                  "activity_log",
                  {
                    targetId: effectiveActTargetId,
                    dealId: actDealId || undefined,
                    type: actType,
                    title: actTitle,
                    summary: actSummary,
                    outcome: actOutcome || undefined,
                    contactEmail: actContactEmail || undefined,
                    followupTitle: actFollowupTitle || undefined,
                    followupDue: actFollowupDue || undefined,
                    followupOwner:
                      service.mode === "assisted" ? actFollowupOwner : "staff",
                  },
                  "Sales activity logged.",
                );
                if (ok) {
                  setActTitle("");
                  setActSummary("");
                  setActOutcome("");
                  setActFollowupTitle("");
                }
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    value={effectiveActTargetId}
                    onChange={(e) => setActTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Linked Deal (optional)
                  <select value={actDealId} onChange={(e) => setActDealId(e.target.value)}>
                    <option value="">None</option>
                    {deals
                      .filter((d) => !effectiveActTargetId || d.targetId === effectiveActTargetId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Activity Type
                  <select
                    value={actType}
                    onChange={(e) =>
                      setActType(e.target.value as (typeof ACTIVITY_TYPES)[number])
                    }
                  >
                    {ACTIVITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Subject / Title
                  <input
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    placeholder="e.g. Technical call with VP Engineering"
                    required
                  />
                </label>

                <label>
                  Contact Email (optional)
                  <input
                    type="email"
                    value={actContactEmail}
                    onChange={(e) => setActContactEmail(e.target.value)}
                    placeholder="buyer@company.com"
                  />
                </label>

                <label>
                  Outcome
                  <input
                    value={actOutcome}
                    onChange={(e) => setActOutcome(e.target.value)}
                    placeholder="e.g. Requested revised unit pricing"
                  />
                </label>
              </div>

              <label className="block mt-3">
                Summary
                <textarea
                  rows={2}
                  value={actSummary}
                  onChange={(e) => setActSummary(e.target.value)}
                  placeholder="Key discussion notes, stakeholder feedback, requirements..."
                  required
                />
              </label>

              <div className="fields mt-3">
                <label>
                  Optional Follow-up Task
                  <input
                    value={actFollowupTitle}
                    onChange={(e) => setActFollowupTitle(e.target.value)}
                    placeholder="Leave blank if no follow-up needed"
                  />
                </label>
                <label>
                  Follow-up Due Date
                  <input
                    type="date"
                    value={actFollowupDue}
                    onChange={(e) => setActFollowupDue(e.target.value)}
                  />
                </label>
                <label>
                  Follow-up Owner
                  <select
                    value={service.mode === "assisted" ? actFollowupOwner : "staff"}
                    onChange={(e) =>
                      setActFollowupOwner(e.target.value as "staff" | "client")
                    }
                  >
                    <option value="staff">Staff (Marvoz)</option>
                    {service.mode === "assisted" && (
                      <option value="client">Client (Portal Task — Assisted)</option>
                    )}
                  </select>
                </label>
              </div>

              <div className="row mt-3">
                <button type="submit" className="primary" disabled={busy || targets.length === 0}>
                  Log Activity
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h3>Create Follow-up / Action Item Task</h3>
            <p className="muted mb-3">
              {service.mode === "assisted"
                ? "Assisted mode active: you may assign tasks to the Client so they can complete them and post outcome updates in the Portal."
                : "Managed mode active: tasks are staff-owned. Switch to Assisted in Delivery to assign tasks directly to client users."}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await act(
                  "followup_create",
                  {
                    targetId: fuTargetId,
                    dealId: fuDealId || undefined,
                    title: fuTitle,
                    due: fuDue,
                    owner: service.mode === "assisted" ? fuOwner : "staff",
                    note: fuNote,
                    category: "followup",
                  },
                  "Follow-up task created.",
                );
                if (ok) {
                  setFuTitle("");
                  setFuNote("");
                }
              }}
            >
              <div className="fields">
                <label>
                  Target (optional)
                  <select value={fuTargetId} onChange={(e) => setFuTargetId(e.target.value)}>
                    <option value="">General / All</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Deal (optional)
                  <select value={fuDealId} onChange={(e) => setFuDealId(e.target.value)}>
                    <option value="">None</option>
                    {deals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Task Title
                  <input
                    value={fuTitle}
                    onChange={(e) => setFuTitle(e.target.value)}
                    placeholder="e.g. Share updated compliance certificate with buyer"
                    required
                  />
                </label>
                <label>
                  Due Date
                  <input
                    type="date"
                    value={fuDue}
                    onChange={(e) => setFuDue(e.target.value)}
                  />
                </label>
                <label>
                  Owner
                  <select
                    value={service.mode === "assisted" ? fuOwner : "staff"}
                    onChange={(e) => setFuOwner(e.target.value as "staff" | "client")}
                  >
                    <option value="staff">Staff</option>
                    {service.mode === "assisted" && (
                      <option value="client">Client (Portal)</option>
                    )}
                  </select>
                </label>
                <label>
                  Note / Instructions
                  <input
                    value={fuNote}
                    onChange={(e) => setFuNote(e.target.value)}
                    placeholder="Context for assignee"
                  />
                </label>
              </div>
              <div className="row mt-3">
                <button type="submit" className="primary" disabled={busy}>
                  Add Follow-up Task
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h3>Follow-ups &amp; Client Portal Outcomes ({tasks.length})</h3>
            {tasks.length === 0 ? (
              <p className="muted">No follow-up tasks yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Owner</th>
                      <th>Target</th>
                      <th>Due</th>
                      <th>Status &amp; Portal Outcome</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((t) => {
                      const owner = asStr(t.data.owner, "staff");
                      const outcome = asStr(t.data.outcome);
                      const draftOutcome = taskOutcomeDrafts[t.id] ?? outcome;
                      return (
                        <tr key={t.id}>
                          <td>
                            <div className="font-medium">{t.title}</div>
                            {asStr(t.data.note) && (
                              <div className="muted text-xs">{asStr(t.data.note)}</div>
                            )}
                          </td>
                          <td>
                            <span
                              className={
                                owner === "client"
                                  ? "font-semibold text-[var(--accent)]"
                                  : undefined
                              }
                            >
                              {owner === "client" ? "Client (Portal)" : "Staff"}
                            </span>
                          </td>
                          <td>{targetMap.get(t.targetId)?.company || "—"}</td>
                          <td>{t.due || "—"}</td>
                          <td>
                            <div className="text-xs font-medium uppercase">{t.status}</div>
                            {outcome && (
                              <div className="text-xs mt-1 p-1.5 rounded bg-[var(--surface-muted)] border border-[var(--border)]">
                                <strong>Outcome:</strong> {outcome}
                              </div>
                            )}
                            <input
                              className="mt-1 text-xs"
                              value={draftOutcome}
                              onChange={(e) =>
                                setTaskOutcomeDrafts({
                                  ...taskOutcomeDrafts,
                                  [t.id]: e.target.value,
                                })
                              }
                              placeholder="Record outcome..."
                            />
                          </td>
                          <td>
                            <div className="row">
                              <button
                                type="button"
                                className={t.status === "open" ? "primary" : undefined}
                                disabled={busy}
                                onClick={() => {
                                  void act(
                                    "followup_complete",
                                    {
                                      id: t.id,
                                      status: t.status === "done" ? "open" : "done",
                                      outcome: draftOutcome,
                                    },
                                    t.status === "done"
                                      ? "Task reopened."
                                      : "Follow-up marked done.",
                                  );
                                }}
                              >
                                {t.status === "done" ? "Reopen" : "Mark Done"}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  void act("followup_delete", { id: t.id }, "Task deleted.");
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Recent Activity Log ({activities.length})</h3>
            {activities.length === 0 ? (
              <p className="muted">No sales activities logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Target</th>
                      <th>Title &amp; Summary</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activities.map((a) => (
                      <tr key={a.id}>
                        <td>{a.due || a.createdAt.slice(0, 10)}</td>
                        <td className="uppercase text-xs">{asStr(a.data.type, "note")}</td>
                        <td>{targetMap.get(a.targetId)?.company || "—"}</td>
                        <td>
                          <div className="font-medium">{a.title}</div>
                          <div className="muted text-xs">{asStr(a.data.summary)}</div>
                        </td>
                        <td>{asStr(a.data.outcome) || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 3: MEETINGS & CALENDAR */}
      {tab === "meetings" && (
        <>
          <section className="panel">
            <div className="row justify-between items-center mb-3">
              <div>
                <h3>Schedule Meeting (ICS, Google Calendar, Microsoft Graph)</h3>
                <p className="muted">
                  Every meeting produces a standards-compliant RFC 5545 <code>.ics</code> invite.
                  Per-client Google/Microsoft tokens use suffix <code>{envSuffix}</code> (no live
                  external calls during development).
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await act<IntegrationStatusResult>(
                    "status",
                    {},
                    "Loaded per-client calendar & CRM provider status.",
                  );
                  if (res) setStatusInfo(res);
                }}
              >
                Check Calendar Status
              </button>
            </div>

            {statusInfo && (
              <div className="row mb-3 text-xs">
                <span className="p-2 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                  ICS: <strong>ready (local)</strong>
                </span>
                <span className="p-2 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                  Google: <strong>{statusInfo.calendar.google.mode}</strong> (
                  <code>{statusInfo.calendar.google.envKey}</code>)
                </span>
                <span className="p-2 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                  Microsoft: <strong>{statusInfo.calendar.microsoft.mode}</strong> (
                  <code>{statusInfo.calendar.microsoft.envKey}</code>)
                </span>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await act<{ meeting: Item; ics: string }>(
                  "meeting_schedule",
                  {
                    targetId: effectiveMtgTargetId,
                    dealId: mtgDealId || undefined,
                    title: mtgTitle,
                    startAt: mtgStart,
                    durationMinutes: Number(mtgDuration) || 30,
                    timezone: mtgTimezone,
                    location: mtgLocation,
                    attendees: parseAttendees(mtgAttendees),
                    agenda: mtgAgenda,
                    provider: mtgProvider,
                    syncCalendar: mtgSyncCalendar,
                    advanceDeal: mtgAdvanceDeal,
                  },
                  "Meeting scheduled and ICS invite generated.",
                );
                if (res) {
                  setMtgTitle("");
                  setMtgAgenda("");
                }
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    value={effectiveMtgTargetId}
                    onChange={(e) => setMtgTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Linked Deal (optional)
                  <select value={mtgDealId} onChange={(e) => setMtgDealId(e.target.value)}>
                    <option value="">None</option>
                    {deals
                      .filter((d) => !effectiveMtgTargetId || d.targetId === effectiveMtgTargetId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Meeting Title
                  <input
                    value={mtgTitle}
                    onChange={(e) => setMtgTitle(e.target.value)}
                    placeholder="e.g. Technical Discovery — Acme Corp"
                    required
                  />
                </label>

                <label>
                  Start Date &amp; Time (UTC)
                  <input
                    type="datetime-local"
                    value={mtgStart}
                    onChange={(e) => setMtgStart(e.target.value)}
                    required
                  />
                </label>

                <label>
                  Duration (minutes)
                  <input
                    type="number"
                    min={10}
                    max={480}
                    value={mtgDuration}
                    onChange={(e) => setMtgDuration(e.target.value)}
                  />
                </label>

                <label>
                  Timezone
                  <input
                    value={mtgTimezone}
                    onChange={(e) => setMtgTimezone(e.target.value)}
                    placeholder="Asia/Kolkata"
                  />
                </label>

                <label>
                  Location / Video Link
                  <input
                    value={mtgLocation}
                    onChange={(e) => setMtgLocation(e.target.value)}
                    placeholder="https://meet.google.com/... or office address"
                  />
                </label>

                <label>
                  Calendar Provider
                  <select
                    value={mtgProvider}
                    onChange={(e) => setMtgProvider(e.target.value as CalendarProvider)}
                  >
                    <option value="ics">ICS Invite (Universal Local)</option>
                    <option value="google">Google Calendar (Per-client Env + ICS)</option>
                    <option value="microsoft">Microsoft Graph Calendar (Per-client Env + ICS)</option>
                  </select>
                </label>
              </div>

              <label className="block mt-3">
                Attendees (comma-separated emails or &ldquo;Name &lt;email&gt;&rdquo;)
                <input
                  value={mtgAttendees}
                  onChange={(e) => setMtgAttendees(e.target.value)}
                  placeholder="Jane Doe <jane@buyer.com>, founder@client.com"
                />
              </label>

              <label className="block mt-3">
                Agenda
                <textarea
                  rows={2}
                  value={mtgAgenda}
                  onChange={(e) => setMtgAgenda(e.target.value)}
                  placeholder="Topics to cover, specs to confirm, stakeholders joining..."
                />
              </label>

              <div className="row mt-3">
                {mtgProvider !== "ics" && (
                  <label className="row items-center">
                    <input
                      type="checkbox"
                      checked={mtgSyncCalendar}
                      onChange={(e) => setMtgSyncCalendar(e.target.checked)}
                    />
                    Push to configured {mtgProvider} calendar (when live integrations enabled)
                  </label>
                )}
                <label className="row items-center">
                  <input
                    type="checkbox"
                    checked={mtgAdvanceDeal}
                    onChange={(e) => setMtgAdvanceDeal(e.target.checked)}
                  />
                  Advance qualified deal to Meeting stage
                </label>
              </div>

              <div className="row mt-3">
                <button type="submit" className="primary" disabled={busy || targets.length === 0}>
                  Schedule Meeting &amp; Build ICS
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h3>Scheduled &amp; Past Meetings ({meetings.length})</h3>
            {meetings.length === 0 ? (
              <p className="muted">No meetings scheduled yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Meeting &amp; Target</th>
                      <th>Provider / Sync</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meetings.map((m) => {
                      const sync =
                        m.data.calendarSync && typeof m.data.calendarSync === "object"
                          ? (m.data.calendarSync as Record<string, unknown>)
                          : {};
                      return (
                        <tr key={m.id}>
                          <td>
                            <div>{m.due ? m.due.replace("T", " ").slice(0, 16) : "—"}</div>
                            <div className="muted text-xs">
                              {asNum(m.data.durationMinutes, 30)}m ({asStr(m.data.timezone, "UTC")})
                            </div>
                          </td>
                          <td>
                            <div className="font-medium">{m.title}</div>
                            <div className="muted text-xs">
                              {targetMap.get(m.targetId)?.company || "—"}
                              {asStr(m.data.location) ? ` · ${asStr(m.data.location)}` : ""}
                            </div>
                          </td>
                          <td>
                            <div className="uppercase text-xs">{asStr(m.data.provider, "ics")}</div>
                            <div className="muted text-xs">{asStr(sync.note || sync.status)}</div>
                          </td>
                          <td>
                            <select
                              aria-label={`Meeting status for ${m.title}`}
                              value={m.status}
                              disabled={busy}
                              onChange={(e) => {
                                void act(
                                  "meeting_update",
                                  { id: m.id, status: e.target.value },
                                  `Meeting marked ${e.target.value}.`,
                                );
                              }}
                            >
                              <option value="scheduled">Scheduled</option>
                              <option value="held">Held</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </td>
                          <td>
                            <div className="row">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const res = await act<{
                                    filename: string;
                                    contentType: string;
                                    ics: string;
                                  }>("meeting_ics", { id: m.id });
                                  if (res?.ics) {
                                    downloadFile(res.filename, res.ics, res.contentType);
                                    setNotice({ kind: "ok", text: `Downloaded ${res.filename}.` });
                                  }
                                }}
                              >
                                Download .ics
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPrepTargetId(m.targetId);
                                  setPrepMeetingId(m.id);
                                  setPrepDealId(asStr(m.data.dealId));
                                  setTab("intel");
                                }}
                              >
                                Brief
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTrTargetId(m.targetId);
                                  setTrMeetingId(m.id);
                                  setTrDealId(asStr(m.data.dealId));
                                  setTrTitle(`Transcript: ${m.title}`);
                                  setTab("intel");
                                }}
                              >
                                Transcript
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  void act("meeting_delete", { id: m.id }, "Meeting deleted.");
                                }}
                              >
                                Delete
                              </button>
                            </div>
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

      {/* TAB 4: BRIEFINGS (PREPARE) & CONSENTED TRANSCRIPT ANALYSIS */}
      {tab === "intel" && (
        <>
          <section className="panel">
            <h3>Prepare Target &amp; Meeting Briefing</h3>
            <p className="muted mb-3">
              Common <code>prepare</code> action — synthesizes approved client knowledge (
              {approvedKnowledgeCount} approved items), signals, contacts, opportunities, and deal
              context into an executive call briefing.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await act(
                  "prepare",
                  {
                    targetId: effectivePrepTargetId,
                    dealId: prepDealId || undefined,
                    meetingId: prepMeetingId || undefined,
                    objective: prepObjective || undefined,
                    useAi: role === "admin" ? prepUseAi : false,
                  },
                  "Target briefing generated.",
                );
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    value={effectivePrepTargetId}
                    onChange={(e) => setPrepTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Linked Deal (optional)
                  <select value={prepDealId} onChange={(e) => setPrepDealId(e.target.value)}>
                    <option value="">Auto / Latest</option>
                    {deals
                      .filter((d) => !effectivePrepTargetId || d.targetId === effectivePrepTargetId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Linked Meeting (optional)
                  <select
                    value={prepMeetingId}
                    onChange={(e) => setPrepMeetingId(e.target.value)}
                  >
                    <option value="">None</option>
                    {meetings
                      .filter(
                        (m) => !effectivePrepTargetId || m.targetId === effectivePrepTargetId,
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Call Objective (optional)
                  <input
                    value={prepObjective}
                    onChange={(e) => setPrepObjective(e.target.value)}
                    placeholder="e.g. Confirm RFQ tolerances and commercial decision maker"
                  />
                </label>
              </div>

              <div className="row mt-3 items-center">
                {role === "admin" && (
                  <label className="row items-center">
                    <input
                      type="checkbox"
                      checked={prepUseAi}
                      onChange={(e) => setPrepUseAi(e.target.checked)}
                    />
                    Enhance with Gemini AI (admin only, live mode)
                  </label>
                )}
                <button type="submit" className="primary" disabled={busy || targets.length === 0}>
                  Prepare Briefing
                </button>
              </div>
            </form>

            {briefs.length > 0 && (
              <div className="mt-4 space-y-2">
                {briefs.slice(0, 6).map((b, idx) => (
                  <details key={b.id} open={idx === 0}>
                    <summary>
                      <strong>{b.title}</strong> &middot;{" "}
                      {b.data.knowledgeApplied ? "Approved knowledge grounded" : "Campaign context"}{" "}
                      &middot; {b.updatedAt.slice(0, 10)}
                    </summary>
                    <pre className="mt-2 p-3 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-xs whitespace-pre-wrap overflow-x-auto">
                      {asStr(b.data.markdown)}
                    </pre>
                  </details>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Consented Meeting Transcript Analysis</h3>
            <p className="muted mb-3">
              Extracts executive briefing, buyer requirements, risks/objections, action items (as
              tasks), and a follow-up email draft (saved to Engage as <code>draft</code> — never
              auto-sent). Explicit attendee consent is mandatory.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await act(
                  "transcript_analyze",
                  {
                    targetId: effectiveTrTargetId,
                    meetingId: trMeetingId || undefined,
                    dealId: trDealId || undefined,
                    title: trTitle || undefined,
                    consentRecorded: trConsent,
                    consentBasis: trConsentBasis,
                    transcript: trText,
                    createActionTasks: trCreateTasks,
                    assignClientTasks:
                      service.mode === "assisted" ? trAssignClientTasks : false,
                    createFollowupDraft: trCreateFollowup,
                    useAi: role === "admin" ? trUseAi : false,
                  },
                  "Consented transcript analyzed. Requirements, action items, and follow-up draft created.",
                );
                if (res) {
                  setTrText("");
                  setTrConsent(false);
                }
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    value={effectiveTrTargetId}
                    onChange={(e) => setTrTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Meeting (optional)
                  <select value={trMeetingId} onChange={(e) => setTrMeetingId(e.target.value)}>
                    <option value="">None linked</option>
                    {meetings
                      .filter((m) => !effectiveTrTargetId || m.targetId === effectiveTrTargetId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Deal (optional)
                  <select value={trDealId} onChange={(e) => setTrDealId(e.target.value)}>
                    <option value="">None linked</option>
                    {deals
                      .filter((d) => !effectiveTrTargetId || d.targetId === effectiveTrTargetId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Analysis Title (optional)
                  <input
                    value={trTitle}
                    onChange={(e) => setTrTitle(e.target.value)}
                    placeholder="e.g. Technical Scoping Call Transcript"
                  />
                </label>
              </div>

              <div className="p-3 mt-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                <label className="row items-center font-medium">
                  <input
                    type="checkbox"
                    checked={trConsent}
                    onChange={(e) => setTrConsent(e.target.checked)}
                    required
                  />
                  I confirm explicit attendee consent was obtained for recording and analyzing this
                  meeting transcript.
                </label>
                <label className="block mt-2">
                  Consent Basis / Evidence
                  <input
                    value={trConsentBasis}
                    onChange={(e) => setTrConsentBasis(e.target.value)}
                    required
                  />
                </label>
              </div>

              <label className="block mt-3">
                Meeting Transcript
                <textarea
                  rows={6}
                  value={trText}
                  onChange={(e) => setTrText(e.target.value)}
                  placeholder={"Speaker A: We need ISO-certified delivery for 500 units by Q2...\nSpeaker B: We will send the quotation and capability deck by Friday..."}
                  required
                />
              </label>

              <div className="row mt-3">
                <label className="row items-center">
                  <input
                    type="checkbox"
                    checked={trCreateTasks}
                    onChange={(e) => setTrCreateTasks(e.target.checked)}
                  />
                  Create follow-up tasks from action items
                </label>
                {service.mode === "assisted" && (
                  <label className="row items-center">
                    <input
                      type="checkbox"
                      checked={trAssignClientTasks}
                      onChange={(e) => setTrAssignClientTasks(e.target.checked)}
                    />
                    Assign client-owned items to Portal (Assisted)
                  </label>
                )}
                <label className="row items-center">
                  <input
                    type="checkbox"
                    checked={trCreateFollowup}
                    onChange={(e) => setTrCreateFollowup(e.target.checked)}
                  />
                  Save follow-up email draft in Engage
                </label>
                {role === "admin" && (
                  <label className="row items-center">
                    <input
                      type="checkbox"
                      checked={trUseAi}
                      onChange={(e) => setTrUseAi(e.target.checked)}
                    />
                    AI summary refinement (admin, live mode)
                  </label>
                )}
              </div>

              <div className="row mt-3">
                <button
                  type="submit"
                  className="primary"
                  disabled={busy || !trConsent || targets.length === 0}
                >
                  Analyze Consented Transcript
                </button>
              </div>
            </form>

            {transcripts.length > 0 && (
              <div className="mt-4 space-y-3">
                {transcripts.slice(0, 6).map((tr, idx) => {
                  const reqs = asStrList(tr.data.requirements);
                  const signals = asStrList(tr.data.buyingSignals);
                  const risks = asStrList(tr.data.objectionsAndRisks);
                  const followup =
                    tr.data.followupDraft && typeof tr.data.followupDraft === "object"
                      ? (tr.data.followupDraft as Record<string, unknown>)
                      : null;
                  return (
                    <details key={tr.id} open={idx === 0}>
                      <summary>
                        <strong>{tr.title}</strong> &middot; Consent verified &middot;{" "}
                        {reqs.length} requirements &middot; {tr.createdAt.slice(0, 10)}
                      </summary>
                      <div className="mt-2 space-y-2 text-sm">
                        <p>{asStr(tr.data.briefing)}</p>
                        <p className="muted text-xs">
                          Consent basis: {asStr(tr.data.consentBasis)}
                        </p>
                        {reqs.length > 0 && (
                          <div>
                            <strong>Requirements Captured</strong>
                            <ul className="list-disc pl-5">
                              {reqs.map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {signals.length > 0 && (
                          <div>
                            <strong>Buying Signals</strong>
                            <ul className="list-disc pl-5">
                              {signals.map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {risks.length > 0 && (
                          <div>
                            <strong>Objections &amp; Risks</strong>
                            <ul className="list-disc pl-5">
                              {risks.map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {followup && (
                          <div className="p-3 rounded bg-[var(--surface-muted)] border border-[var(--border)]">
                            <div className="row justify-between items-center mb-1">
                              <strong>Follow-up Draft: {asStr(followup.subject)}</strong>
                              <button type="button" onClick={() => go("engage")}>
                                Review in Engage
                              </button>
                            </div>
                            <pre className="text-xs whitespace-pre-wrap">
                              {asStr(followup.body)}
                            </pre>
                          </div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 5: PROPOSALS / SOW / QUOTATIONS */}
      {tab === "proposals" && (
        <>
          <section className="panel">
            <div className="row justify-between items-center mb-3">
              <div>
                <h3>Generate Proposal, SOW, or Quotation</h3>
                <p className="muted">
                  Grounded in actual approved client knowledge ({approvedKnowledgeCount} approved
                  knowledge/passport entries) and captured requirements. Human approval is required
                  before export.
                </p>
              </div>
              {approvedKnowledgeCount === 0 && (
                <button type="button" onClick={() => go("knowledge")}>
                  Approve Knowledge First
                </button>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanedLines = propLines
                  .filter((l) => l.description.trim().length > 0)
                  .map((l) => ({
                    description: l.description.trim(),
                    unit: l.unit.trim() || "lump sum",
                    quantity: Math.max(0.01, Number(l.quantity) || 1),
                    unitPrice: Math.max(0, Number(l.unitPrice) || 0),
                  }));
                const ok = await act(
                  "proposal_generate",
                  {
                    targetId: effectivePropTargetId,
                    dealId: propDealId || undefined,
                    documentType: propDocType,
                    title: propTitle || undefined,
                    currency: propCurrency,
                    validUntil: propValidUntil || undefined,
                    taxRatePercent: Number(propTax) || 0,
                    timeline: propTimeline || undefined,
                    customScope: propScope || undefined,
                    assumptions: propAssumptions || undefined,
                    lineItems: cleanedLines.length > 0 ? cleanedLines : undefined,
                    useAi: role === "admin" ? propUseAi : false,
                  },
                  "Commercial document draft generated with approved client knowledge.",
                );
                if (ok) {
                  setPropTitle("");
                  setPropScope("");
                }
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    value={effectivePropTargetId}
                    onChange={(e) => setPropTargetId(e.target.value)}
                    required
                  >
                    <option value="">Select target...</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Linked Deal (optional)
                  <select value={propDealId} onChange={(e) => setPropDealId(e.target.value)}>
                    <option value="">None</option>
                    {deals
                      .filter((d) => !effectivePropTargetId || d.targetId === effectivePropTargetId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title} ({formatInr(asNum(d.data.value, 0))})
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Document Type
                  <select
                    value={propDocType}
                    onChange={(e) => setPropDocType(e.target.value as DocumentType)}
                  >
                    <option value="proposal">Proposal</option>
                    <option value="sow">Statement of Work (SOW)</option>
                    <option value="quotation">Commercial Quotation</option>
                  </select>
                </label>

                <label>
                  Document Title (optional)
                  <input
                    value={propTitle}
                    onChange={(e) => setPropTitle(e.target.value)}
                    placeholder="Auto-generated if left blank"
                  />
                </label>

                <label>
                  Currency
                  <select
                    value={propCurrency}
                    onChange={(e) => setPropCurrency(e.target.value as "INR" | "USD" | "EUR")}
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </label>

                <label>
                  Tax / GST (%)
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={propTax}
                    onChange={(e) => setPropTax(e.target.value)}
                  />
                </label>

                <label>
                  Valid Until
                  <input
                    type="date"
                    value={propValidUntil}
                    onChange={(e) => setPropValidUntil(e.target.value)}
                  />
                </label>

                <label>
                  Timeline
                  <input
                    value={propTimeline}
                    onChange={(e) => setPropTimeline(e.target.value)}
                    placeholder="e.g. 6 weeks from PO receipt"
                  />
                </label>
              </div>

              <div className="mt-3">
                <div className="row justify-between items-center mb-2">
                  <strong className="text-sm">Commercial Line Items</strong>
                  <button
                    type="button"
                    onClick={() =>
                      setPropLines([
                        ...propLines,
                        { description: "", unit: "unit", quantity: 1, unitPrice: 0 },
                      ])
                    }
                  >
                    + Add Line Item
                  </button>
                </div>
                <div className="space-y-2">
                  {propLines.map((line, idx) => (
                    <div key={idx} className="fields">
                      <label>
                        Description
                        <input
                          value={line.description}
                          onChange={(e) => {
                            const next = [...propLines];
                            next[idx] = { ...line, description: e.target.value };
                            setPropLines(next);
                          }}
                          placeholder="Deliverable or work package"
                        />
                      </label>
                      <label>
                        Qty
                        <input
                          type="number"
                          min={0.01}
                          step={1}
                          value={line.quantity}
                          onChange={(e) => {
                            const next = [...propLines];
                            next[idx] = { ...line, quantity: Number(e.target.value) };
                            setPropLines(next);
                          }}
                        />
                      </label>
                      <label>
                        Unit
                        <input
                          value={line.unit}
                          onChange={(e) => {
                            const next = [...propLines];
                            next[idx] = { ...line, unit: e.target.value };
                            setPropLines(next);
                          }}
                        />
                      </label>
                      <label>
                        Unit Rate ({propCurrency})
                        <input
                          type="number"
                          min={0}
                          step={100}
                          value={line.unitPrice}
                          onChange={(e) => {
                            const next = [...propLines];
                            next[idx] = { ...line, unitPrice: Number(e.target.value) };
                            setPropLines(next);
                          }}
                        />
                      </label>
                      {propLines.length > 1 && (
                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => setPropLines(propLines.filter((_, i) => i !== idx))}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="muted text-xs mt-2">
                  Preview: Subtotal {formatCurrency(proposalPreviewTotals.subtotal, propCurrency)} +
                  Tax {formatCurrency(proposalPreviewTotals.tax, propCurrency)} ={" "}
                  <strong>{formatCurrency(proposalPreviewTotals.total, propCurrency)}</strong>
                </div>
              </div>

              <div className="fields mt-3">
                <label>
                  Custom Scope &amp; Deliverables
                  <textarea
                    rows={3}
                    value={propScope}
                    onChange={(e) => setPropScope(e.target.value)}
                    placeholder="Specific deliverables, acceptance criteria, or technical inclusions..."
                  />
                </label>
                <label>
                  Assumptions &amp; Exclusions
                  <textarea
                    rows={3}
                    value={propAssumptions}
                    onChange={(e) => setPropAssumptions(e.target.value)}
                    placeholder="Client dependencies, shipping terms, change-order assumptions..."
                  />
                </label>
              </div>

              <div className="row mt-3 items-center">
                {role === "admin" && (
                  <label className="row items-center">
                    <input
                      type="checkbox"
                      checked={propUseAi}
                      onChange={(e) => setPropUseAi(e.target.checked)}
                    />
                    Polish phrasing with Gemini AI (admin, live mode)
                  </label>
                )}
                <button type="submit" className="primary" disabled={busy || targets.length === 0}>
                  Generate Draft
                </button>
              </div>
            </form>
          </section>

          {editingProposal && (
            <section className="panel">
              <h3>Edit Document (Resets Approval Until Re-Approved)</h3>
              <label className="block mb-2">
                Title
                <input
                  value={editingProposal.title}
                  onChange={(e) =>
                    setEditingProposal({ ...editingProposal, title: e.target.value })
                  }
                />
              </label>
              <label className="block">
                Markdown Content
                <textarea
                  rows={12}
                  value={editingProposal.markdown}
                  onChange={(e) =>
                    setEditingProposal({ ...editingProposal, markdown: e.target.value })
                  }
                />
              </label>
              <div className="row mt-3">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await act(
                      "proposal_save",
                      editingProposal,
                      "Proposal updated (new version saved as draft pending human approval).",
                    );
                    if (ok) setEditingProposal(null);
                  }}
                >
                  Save Revision
                </button>
                <button type="button" onClick={() => setEditingProposal(null)}>
                  Cancel
                </button>
              </div>
            </section>
          )}

          {rejectProposalDraft && (
            <section className="panel">
              <h3>Record Rejection Reason for &ldquo;{rejectProposalDraft.title}&rdquo;</h3>
              <div className="row">
                <input
                  className="flex-1"
                  value={rejectProposalDraft.reason}
                  onChange={(e) =>
                    setRejectProposalDraft({ ...rejectProposalDraft, reason: e.target.value })
                  }
                  placeholder="Required: what needs revision?"
                />
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !rejectProposalDraft.reason.trim()}
                  onClick={async () => {
                    const ok = await act(
                      "proposal_decide",
                      {
                        id: rejectProposalDraft.id,
                        decision: "rejected",
                        reason: rejectProposalDraft.reason.trim(),
                      },
                      "Proposal marked rejected for revision.",
                    );
                    if (ok) setRejectProposalDraft(null);
                  }}
                >
                  Confirm Rejection
                </button>
                <button type="button" onClick={() => setRejectProposalDraft(null)}>
                  Cancel
                </button>
              </div>
            </section>
          )}

          <section className="panel">
            <h3>Proposals, SOWs &amp; Quotations ({proposals.length})</h3>
            {proposals.length === 0 ? (
              <p className="muted">No commercial documents drafted yet.</p>
            ) : (
              <div className="space-y-3">
                {proposals.map((p) => {
                  const linkedApproval = approvalById.get(asStr(p.data.approvalId));
                  const isApproved =
                    p.status === "approved" || linkedApproval?.status === "approved";
                  const currency = asStr(p.data.currency, "INR");
                  const docType = asStr(p.data.documentType, "proposal").toUpperCase();
                  return (
                    <div
                      key={p.id}
                      className="p-3 rounded border border-[var(--border)] bg-[var(--surface)]"
                    >
                      <div className="row justify-between items-start">
                        <div>
                          <div className="font-semibold">
                            [{docType}] {p.title} (v{asNum(p.data.version, 1)})
                          </div>
                          <div className="muted text-xs">
                            Target: {targetMap.get(p.targetId)?.company || "—"} &middot; Total:{" "}
                            <strong>{formatCurrency(asNum(p.data.totalAmount, 0), currency)}</strong>{" "}
                            &middot; Valid until: {p.due || "—"} &middot;{" "}
                            {p.data.knowledgeApplied
                              ? "Grounded in approved knowledge"
                              : "Campaign fields only"}
                          </div>
                          <div className="text-xs mt-1">
                            Status: <strong>{isApproved ? "APPROVED" : p.status.toUpperCase()}</strong>
                            {linkedApproval && (
                              <>
                                {" "}
                                &middot; Portal Approval:{" "}
                                <strong>{linkedApproval.status.toUpperCase()}</strong>
                                {asStr(linkedApproval.data.reason) && (
                                  <span> — {asStr(linkedApproval.data.reason)}</span>
                                )}
                              </>
                            )}
                            {asStr(p.data.approvedBy) && (
                              <span className="muted">
                                {" "}
                                (by {asStr(p.data.approvedBy)})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="row">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setEditingProposal({
                                id: p.id,
                                title: p.title,
                                markdown: asStr(p.data.markdown),
                              })
                            }
                          >
                            Edit
                          </button>
                          {!isApproved && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  void act(
                                    "proposal_request_approval",
                                    { id: p.id, audience: "client" },
                                    "Sent to Client Portal for explicit approval.",
                                  );
                                }}
                              >
                                Request Portal Approval
                              </button>
                              <button
                                type="button"
                                className="primary"
                                disabled={busy}
                                onClick={() => {
                                  void act(
                                    "proposal_decide",
                                    { id: p.id, decision: "approved" },
                                    `Approved "${p.title}". Export is now unlocked.`,
                                  );
                                }}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setRejectProposalDraft({
                                    id: p.id,
                                    title: p.title,
                                    reason: "",
                                  })
                                }
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {isApproved && (
                            <>
                              <button
                                type="button"
                                className="primary"
                                disabled={busy}
                                onClick={async () => {
                                  const res = await act<{
                                    filename: string;
                                    contentType: string;
                                    content: string;
                                  }>("proposal_export", { id: p.id, format: "html" });
                                  if (res?.content) {
                                    downloadFile(res.filename, res.content, res.contentType);
                                    setNotice({ kind: "ok", text: `Exported ${res.filename}.` });
                                  }
                                }}
                              >
                                Export HTML
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const res = await act<{
                                    filename: string;
                                    contentType: string;
                                    content: string;
                                  }>("proposal_export", { id: p.id, format: "markdown" });
                                  if (res?.content) {
                                    downloadFile(res.filename, res.content, res.contentType);
                                    setNotice({ kind: "ok", text: `Exported ${res.filename}.` });
                                  }
                                }}
                              >
                                Export .md
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const res = await act<{
                                    filename: string;
                                    contentType: string;
                                    content: string;
                                  }>("proposal_export", { id: p.id, format: "json" });
                                  if (res?.content) {
                                    downloadFile(res.filename, res.content, res.contentType);
                                    setNotice({ kind: "ok", text: `Exported ${res.filename}.` });
                                  }
                                }}
                              >
                                Export JSON
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              void act("proposal_delete", { id: p.id }, "Document deleted.");
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      <details className="mt-2">
                        <summary>Preview Document Markdown</summary>
                        <pre className="mt-2 p-3 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-xs whitespace-pre-wrap overflow-x-auto">
                          {asStr(p.data.markdown)}
                        </pre>
                      </details>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 6: CRM INTEGRATIONS */}
      {tab === "crm" && (
        <>
          <section className="panel">
            <div className="row justify-between items-center mb-3">
              <div>
                <h3>CRM Integrations (HubSpot, Zoho CRM, Salesforce)</h3>
                <p className="muted">
                  Strictly isolated per client tenant (<code>{campaign.id}</code> &rarr; env suffix{" "}
                  <code>{envSuffix}</code>). Zero shared credentials or cross-tenant mixing. Push
                  requires admin authorization.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await act<IntegrationStatusResult>(
                    "status",
                    {},
                    "Checked per-client CRM integration configuration.",
                  );
                  if (res) setStatusInfo(res);
                }}
              >
                Check CRM Config
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4 text-xs">
              <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="font-semibold text-sm">HubSpot</div>
                <div>
                  Env: <code>MARVOZ_CRM_HUBSPOT_TOKEN_{envSuffix}</code>
                </div>
                <div className="muted mt-1">
                  Status: {statusInfo ? statusInfo.crm.hubspot.mode : "Click Check CRM Config"}
                </div>
              </div>
              <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="font-semibold text-sm">Zoho CRM</div>
                <div>
                  Env: <code>MARVOZ_CRM_ZOHO_TOKEN_{envSuffix}</code>
                </div>
                <div className="muted mt-1">
                  Status: {statusInfo ? statusInfo.crm.zoho.mode : "Click Check CRM Config"}
                </div>
              </div>
              <div className="p-3 rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="font-semibold text-sm">Salesforce</div>
                <div>
                  Env: <code>MARVOZ_CRM_SALESFORCE_TOKEN_{envSuffix}</code>
                </div>
                <div>
                  Instance: <code>MARVOZ_CRM_SALESFORCE_INSTANCE_{envSuffix}</code>
                </div>
                <div className="muted mt-1">
                  Status: {statusInfo ? statusInfo.crm.salesforce.mode : "Click Check CRM Config"}
                </div>
              </div>
            </div>

            <div className="fields">
              <label>
                Target CRM Provider
                <select
                  value={crmProvider}
                  onChange={(e) => setCrmProvider(e.target.value as CrmProvider)}
                >
                  <option value="hubspot">HubSpot</option>
                  <option value="zoho">Zoho CRM</option>
                  <option value="salesforce">Salesforce</option>
                </select>
              </label>

              <label>
                Deals to Sync (leave all unchecked to sync all {deals.length} deals of this client)
                <div className="max-h-32 overflow-y-auto p-2 rounded border border-[var(--border)] bg-[var(--surface)] space-y-1">
                  {deals.length === 0 ? (
                    <span className="muted text-xs">No deals for this client yet.</span>
                  ) : (
                    deals.map((d) => {
                      const checked = crmSelectedDealIds.includes(d.id);
                      return (
                        <label key={d.id} className="row items-center text-xs">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setCrmSelectedDealIds(
                                e.target.checked
                                  ? [...crmSelectedDealIds, d.id]
                                  : crmSelectedDealIds.filter((id) => id !== d.id),
                              )
                            }
                          />
                          {d.title} ({d.status}, {formatInr(asNum(d.data.value, 0))})
                        </label>
                      );
                    })
                  )}
                </div>
              </label>
            </div>

            {role === "admin" ? (
              <label className="row items-center mt-3 text-sm">
                <input
                  type="checkbox"
                  checked={crmAuthorized}
                  onChange={(e) => setCrmAuthorized(e.target.checked)}
                />
                I authorize pushing deals strictly for client <strong>{campaign.id}</strong> to{" "}
                <strong>{crmProvider.toUpperCase()}</strong> (no live external calls unless{" "}
                <code>MARVOZ_LIVE_INTEGRATIONS=1</code>).
              </label>
            ) : (
              <p className="muted mt-3">
                Managers can run dry-run previews. Live/authorized CRM pushes require an Admin.
              </p>
            )}

            <div className="row mt-3">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await act<Record<string, unknown>>(
                    "crm_sync",
                    {
                      provider: crmProvider,
                      direction: "dry_run",
                      dealIds: crmSelectedDealIds.length > 0 ? crmSelectedDealIds : undefined,
                      authorized: false,
                    },
                    `Generated ${crmProvider.toUpperCase()} dry-run sync preview.`,
                  );
                  if (res) setCrmLastResult(res);
                }}
              >
                Dry-Run Preview
              </button>
              {role === "admin" && (
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !crmAuthorized}
                  onClick={async () => {
                    const res = await act<Record<string, unknown>>(
                      "crm_sync",
                      {
                        provider: crmProvider,
                        direction: "push",
                        dealIds: crmSelectedDealIds.length > 0 ? crmSelectedDealIds : undefined,
                        authorized: crmAuthorized,
                      },
                      `Executed authorized ${crmProvider.toUpperCase()} sync for ${campaign.id}.`,
                    );
                    if (res) {
                      setCrmLastResult(res);
                      setCrmAuthorized(false);
                    }
                  }}
                >
                  Run Authorized Push
                </button>
              )}
            </div>

            {crmLastResult && (
              <details className="mt-4" open>
                <summary>Latest Sync Output</summary>
                <pre className="mt-2 p-3 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-xs whitespace-pre-wrap overflow-x-auto">
                  {JSON.stringify(crmLastResult, null, 2)}
                </pre>
              </details>
            )}
          </section>

          <section className="panel">
            <h3>CRM Sync Audit History ({crmLogs.length})</h3>
            {crmLogs.length === 0 ? (
              <p className="muted">No CRM sync runs recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {crmLogs.slice(0, 10).map((log) => (
                  <details key={log.id}>
                    <summary>
                      <strong>{log.title}</strong> &middot; Mode:{" "}
                      <code>{asStr(log.data.mode)}</code> &middot; Tenant:{" "}
                      <code>{asStr(log.data.tenantId)}</code> &middot; {log.createdAt.slice(0, 16)}
                    </summary>
                    <pre className="mt-2 p-3 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-xs whitespace-pre-wrap overflow-x-auto">
                      {JSON.stringify(log.data.payloadPreview ?? log.data.results, null, 2)}
                    </pre>
                  </details>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
