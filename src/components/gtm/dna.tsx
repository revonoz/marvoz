"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BusinessDnaData,
  CommercialConstraintsData,
  DnaSummaryPayload,
} from "@/lib/gtm/dna";
import type { PanelProps } from "@/lib/gtm/model";
import {
  PLAYBOOKS,
  composePlaybooks,
  isPlaybookId,
  type PlaybookId,
  type PlaybookObjection,
} from "@/lib/gtm/playbooks";

interface DnaFormState {
  title: string;
  playbookId: PlaybookId | "";
  secondaryPlaybookIds: PlaybookId[];
  summary: string;
  offer: string;
  problemSolved: string;
  industriesText: string;
  geographiesText: string;
  companySize: string;
  rolesText: string;
  triggersText: string;
  channelsText: string;
  queriesText: string;
  qualificationText: string;
  disqualifiersText: string;
  objections: PlaybookObjection[];
  entryOffersText: string;
  metricsText: string;
  complianceText: string;
  stagesText: string;
  brandVoice: string;
  messagingTaboosText: string;
  capacityNote: string;
  responseSla: string;
  deliveryModel: string;
  approvalGatesText: string;
  excludedAccountsText: string;
  industryResponses: Record<string, string>;
  customText: string;
  useCustomText: boolean;
}

interface CommercialFormState {
  averageDealSize: string;
  minimumProjectSize: string;
  grossMarginPct: string;
  salesCycleLength: string;
  preferredModel: string;
  proposedFeeOrRetainer: string;
  monthlyOperatingCap: string;
  monthlyAdBudget: string;
  targetCplOrRoas: string;
  billingContact: string;
  commercialNotes: string;
}

function linesToArray(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function commasToArray(raw: string): string[] {
  return raw
    .split(/[,\n;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function emptyDnaForm(clientName: string): DnaFormState {
  return {
    title: `${clientName} Business DNA`,
    playbookId: "",
    secondaryPlaybookIds: [],
    summary: "",
    offer: "",
    problemSolved: "",
    industriesText: "",
    geographiesText: "",
    companySize: "",
    rolesText: "",
    triggersText: "",
    channelsText: "",
    queriesText: "",
    qualificationText: "",
    disqualifiersText: "",
    objections: [],
    entryOffersText: "",
    metricsText: "",
    complianceText: "",
    stagesText: "",
    brandVoice: "",
    messagingTaboosText: "",
    capacityNote: "",
    responseSla: "",
    deliveryModel: "",
    approvalGatesText: "",
    excludedAccountsText: "",
    industryResponses: {},
    customText: "",
    useCustomText: false,
  };
}

function dnaToForm(title: string, parsed: BusinessDnaData): DnaFormState {
  return {
    title,
    playbookId: parsed.playbookId,
    secondaryPlaybookIds: parsed.secondaryPlaybookIds,
    summary: parsed.summary,
    offer: parsed.offer,
    problemSolved: parsed.problemSolved,
    industriesText: parsed.industries.join(", "),
    geographiesText: parsed.geographies.join(", "),
    companySize: parsed.companySize,
    rolesText: parsed.roles.join(", "),
    triggersText: parsed.triggers.join("\n"),
    channelsText: parsed.channels.join("\n"),
    queriesText: parsed.queries.join("\n"),
    qualificationText: parsed.qualification.join("\n"),
    disqualifiersText: parsed.disqualifiers.join("\n"),
    objections: parsed.objections.map((o) => ({ ...o })),
    entryOffersText: parsed.entryOffers.join("\n"),
    metricsText: parsed.metrics.join("\n"),
    complianceText: parsed.compliance.join("\n"),
    stagesText: parsed.stages.join(", "),
    brandVoice: parsed.brandVoice,
    messagingTaboosText: parsed.messagingTaboos.join("\n"),
    capacityNote: parsed.operationalConstraints.capacityNote,
    responseSla: parsed.operationalConstraints.responseSla,
    deliveryModel: parsed.operationalConstraints.deliveryModel,
    approvalGatesText: parsed.operationalConstraints.approvalGates.join("\n"),
    excludedAccountsText:
      parsed.operationalConstraints.excludedAccounts.join(", "),
    industryResponses: { ...parsed.industryResponses },
    customText: parsed.text,
    useCustomText: false,
  };
}

function emptyCommercialForm(): CommercialFormState {
  return {
    averageDealSize: "",
    minimumProjectSize: "",
    grossMarginPct: "",
    salesCycleLength: "",
    preferredModel: "",
    proposedFeeOrRetainer: "",
    monthlyOperatingCap: "",
    monthlyAdBudget: "",
    targetCplOrRoas: "",
    billingContact: "",
    commercialNotes: "",
  };
}

function commercialToForm(
  data: CommercialConstraintsData | null,
): CommercialFormState {
  if (!data) return emptyCommercialForm();
  return {
    averageDealSize: data.averageDealSize,
    minimumProjectSize: data.minimumProjectSize,
    grossMarginPct: data.grossMarginPct,
    salesCycleLength: data.salesCycleLength,
    preferredModel: data.preferredModel,
    proposedFeeOrRetainer: data.proposedFeeOrRetainer,
    monthlyOperatingCap: data.monthlyOperatingCap,
    monthlyAdBudget: data.monthlyAdBudget,
    targetCplOrRoas: data.targetCplOrRoas,
    billingContact: data.billingContact,
    commercialNotes: data.commercialNotes,
  };
}

export default function DnaPanel({
  campaign,
  role,
  busy,
  run,
  go,
}: PanelProps) {
  const clientName = campaign.name?.trim() || campaign.id;
  const loadedClientRef = useRef<string>("");

  const [state, setState] = useState<DnaSummaryPayload | null>(null);
  const [form, setForm] = useState<DnaFormState>(() => emptyDnaForm(clientName));
  const [commercialForm, setCommercialForm] = useState<CommercialFormState>(
    emptyCommercialForm,
  );
  const [overwritePrefill, setOverwritePrefill] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [shareTitle, setShareTitle] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [shareDue, setShareDue] = useState("");
  const [aiFocus, setAiFocus] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function hydrateFromSummary(summary: DnaSummaryPayload) {
    setState(summary);
    if (summary.dna && summary.parsed) {
      setForm(dnaToForm(summary.dna.title, summary.parsed));
      setApprovalNote(summary.parsed.approvalNote);
    } else {
      const fresh = emptyDnaForm(clientName);
      if (summary.intakePlaybookId) {
        fresh.playbookId = summary.intakePlaybookId;
      }
      setForm(fresh);
      setApprovalNote("");
    }
    setCommercialForm(commercialToForm(summary.commercial));
  }

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    let cancelled = false;
    setLocalError(null);
    setNotice(null);

    run("summary", {})
      .then((res) => {
        if (cancelled) return;
        if (res && typeof res === "object") {
          hydrateFromSummary(res as DnaSummaryPayload);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLocalError(
          err instanceof Error ? err.message : "Could not load Business DNA.",
        );
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id]);

  const activeComposed = useMemo(
    () =>
      form.playbookId
        ? composePlaybooks(form.playbookId, form.secondaryPlaybookIds)
        : null,
    [form.playbookId, form.secondaryPlaybookIds],
  );

  const dnaItem = state?.dna ?? null;
  const parsedDna = state?.parsed ?? null;
  const isApproved = dnaItem?.status === "approved";

  async function invokeAction(
    action: string,
    payload: unknown,
    successMessage: string,
  ) {
    setLocalError(null);
    setNotice(null);
    try {
      const res = (await run(action, payload)) as {
        state?: DnaSummaryPayload;
        model?: string;
      } | null;
      if (res?.state) {
        hydrateFromSummary(res.state);
      }
      setNotice(
        res?.model ? `${successMessage} (${res.model})` : successMessage,
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Action could not be completed.",
      );
    }
  }

  function applyBlueprintToForm(replaceAll: boolean) {
    if (!activeComposed) return;
    setForm((prev) => {
      const pick = (cur: string, next: string) =>
        replaceAll ? next : cur.trim() ? cur : next;
      return {
        ...prev,
        industriesText: pick(
          prev.industriesText,
          activeComposed.icp.industries.join(", "),
        ),
        geographiesText: pick(
          prev.geographiesText,
          activeComposed.icp.geographies.join(", "),
        ),
        companySize: pick(prev.companySize, activeComposed.icp.companySize),
        rolesText: pick(prev.rolesText, activeComposed.roles.join(", ")),
        triggersText: pick(
          prev.triggersText,
          activeComposed.triggers.join("\n"),
        ),
        channelsText: pick(
          prev.channelsText,
          activeComposed.channels.join("\n"),
        ),
        queriesText: pick(prev.queriesText, activeComposed.queries.join("\n")),
        qualificationText: pick(
          prev.qualificationText,
          activeComposed.qualification.join("\n"),
        ),
        disqualifiersText: pick(
          prev.disqualifiersText,
          activeComposed.icp.disqualifiers.join("\n"),
        ),
        objections:
          replaceAll || prev.objections.length === 0
            ? activeComposed.objections.map((o) => ({ ...o }))
            : prev.objections,
        entryOffersText: pick(
          prev.entryOffersText,
          activeComposed.entryOffers.join("\n"),
        ),
        metricsText: pick(prev.metricsText, activeComposed.metrics.join("\n")),
        complianceText: pick(
          prev.complianceText,
          activeComposed.compliance.join("\n"),
        ),
        stagesText: pick(prev.stagesText, activeComposed.stages.join(", ")),
        deliveryModel: pick(
          prev.deliveryModel,
          activeComposed.stepHints.company?.engagementModelDefault ?? "",
        ),
      };
    });
    setNotice(
      `Loaded ${activeComposed.label} playbook into editor (${replaceAll ? "replaced fields" : "filled empty fields"}). Save draft to persist.`,
    );
  }

  function handleSaveDna() {
    void invokeAction(
      "save",
      {
        id: dnaItem?.id,
        title: form.title.trim() || `${clientName} Business DNA`,
        playbookId: form.playbookId,
        secondaryPlaybookIds: form.secondaryPlaybookIds,
        summary: form.summary,
        offer: form.offer,
        problemSolved: form.problemSolved,
        industries: commasToArray(form.industriesText),
        geographies: commasToArray(form.geographiesText),
        companySize: form.companySize,
        roles: commasToArray(form.rolesText),
        triggers: linesToArray(form.triggersText),
        channels: linesToArray(form.channelsText),
        queries: linesToArray(form.queriesText),
        qualification: linesToArray(form.qualificationText),
        disqualifiers: linesToArray(form.disqualifiersText),
        objections: form.objections.filter((o) => o.objection.trim()),
        entryOffers: linesToArray(form.entryOffersText),
        metrics: linesToArray(form.metricsText),
        compliance: linesToArray(form.complianceText),
        stages: commasToArray(form.stagesText),
        brandVoice: form.brandVoice,
        messagingTaboos: linesToArray(form.messagingTaboosText),
        operationalConstraints: {
          capacityNote: form.capacityNote,
          responseSla: form.responseSla,
          deliveryModel: form.deliveryModel,
          approvalGates: linesToArray(form.approvalGatesText),
          excludedAccounts: commasToArray(form.excludedAccountsText),
        },
        industryResponses: form.industryResponses,
        customText: form.useCustomText ? form.customText : undefined,
        resetApproval: true,
      },
      "Business DNA draft saved (review & approve to activate AI context).",
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {localError && (
        <div role="alert" className="gtm-alert">
          {localError}
        </div>
      )}
      {notice && (
        <div role="status" className="gtm-notice">
          {notice}
        </div>
      )}

      {/* 1. Status & Orchestration Strip */}
      <section className="panel" style={{ display: "grid", gap: ".85rem" }}>
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "flex-start" }}
        >
          <div style={{ display: "grid", gap: ".35rem" }}>
            <div className="row">
              <span className="gtm-badge">
                {!dnaItem
                  ? "Not configured"
                  : isApproved
                    ? "Approved · Active in AI"
                    : "Draft · Pending Staff Approval"}
              </span>
              {activeComposed && (
                <span className="gtm-badge subtle">
                  Playbook: {activeComposed.label}
                </span>
              )}
              {parsedDna && (
                <span className="gtm-badge subtle">v{parsedDna.version}</span>
              )}
              {state?.hasIntake && (
                <span className="gtm-badge subtle">
                  Onboarding intake:{" "}
                  {state.intakeStatus === "auto_applied"
                    ? "Applied"
                    : state.intakeStatus === "pending_review"
                      ? "Pending review"
                      : state.intakeStatus === "reviewed"
                        ? "Reviewed"
                        : "Available"}
                </span>
              )}
            </div>
            <p className="muted">
              {isApproved
                ? `Approved by ${parsedDna?.approvedBy || "staff"}${parsedDna?.approvedAt ? ` on ${new Date(parsedDna.approvedAt).toLocaleDateString()}` : ""}. Approved non-financial strategy is active across Discovery, Engagement, Radar, Sales, and Command.`
                : "Draft strategy is never used in AI prompts or client materials until staff approves it. Commercial costs and budgets stay private."}
            </p>
          </div>

          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void invokeAction(
                  "prefill",
                  {
                    id: dnaItem?.id,
                    playbookId: form.playbookId,
                    secondaryPlaybookIds: form.secondaryPlaybookIds,
                    overwrite: overwritePrefill,
                  },
                  "Prefilled Business DNA draft from playbook, intake, and campaign brief.",
                )
              }
            >
              Prefill from Intake / Brief
            </button>
            {dnaItem && !isApproved && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void invokeAction(
                    "approve",
                    {
                      id: dnaItem.id,
                      note: approvalNote,
                      syncCampaign: false,
                    },
                    "Business DNA approved and activated in AI context.",
                  )
                }
              >
                Approve DNA
              </button>
            )}
            {dnaItem && isApproved && (
              <>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void invokeAction(
                      "sync_campaign",
                      { id: dnaItem.id },
                      "Synced approved non-financial strategy to campaign brief.",
                    )
                  }
                >
                  Sync to Campaign Strategy
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void invokeAction(
                      "revoke_approval",
                      { id: dnaItem.id, reason: "Returned to draft for edits" },
                      "Moved Business DNA back to draft (removed from AI context).",
                    )
                  }
                >
                  Move to Draft
                </button>
              </>
            )}
          </div>
        </div>

        <div className="row" style={{ justifyContent: "space-between" }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: ".35rem",
              fontWeight: 400,
            }}
          >
            <input
              type="checkbox"
              checked={overwritePrefill}
              onChange={(e) => setOverwritePrefill(e.target.checked)}
            />
            Overwrite existing fields when prefilling
          </label>
          <div className="row">
            <button type="button" onClick={() => go("knowledge")}>
              Open Knowledge
            </button>
            <button type="button" onClick={() => go("discover")}>
              Open Discovery
            </button>
            <button type="button" onClick={() => go("delivery")}>
              Open Delivery &amp; Portal
            </button>
          </div>
        </div>

        {parsedDna?.campaignSyncedAt && (
          <p className="muted">
            Last synced to campaign brief on{" "}
            {new Date(parsedDna.campaignSyncedAt).toLocaleString()} by{" "}
            {parsedDna.campaignSyncedBy || "staff"}.
          </p>
        )}
      </section>

      {/* 2. Composable Playbook & Editable Strategy */}
      <section className="panel" style={{ display: "grid", gap: "1rem" }}>
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <h3>Composable Industry Playbook &amp; Core Strategy</h3>
            <p className="muted">
              Select 1 primary vertical from 12 industry playbooks and
              optionally blend up to 2 secondary verticals. Edit any field
              freely.
            </p>
          </div>
          {activeComposed && (
            <div className="row">
              <button
                type="button"
                disabled={busy}
                onClick={() => applyBlueprintToForm(false)}
              >
                Fill Empty from Playbook
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => applyBlueprintToForm(true)}
              >
                Replace with Playbook
              </button>
            </div>
          )}
        </div>

        <div className="fields">
          <label>
            Strategy Title
            <input
              value={form.title}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, title: e.target.value }))
              }
              placeholder={`${clientName} Business DNA`}
            />
          </label>

          <label>
            Primary Industry Playbook (12 Verticals)
            <select
              value={form.playbookId}
              onChange={(e) => {
                const next = isPlaybookId(e.target.value) ? e.target.value : "";
                setForm((prev) => ({
                  ...prev,
                  playbookId: next,
                  secondaryPlaybookIds: prev.secondaryPlaybookIds.filter(
                    (id) => id !== next,
                  ),
                }));
              }}
            >
              <option value="">Custom / General Multi-Industry</option>
              {PLAYBOOKS.map((pb) => (
                <option key={pb.id} value={pb.id}>
                  {pb.name} — {pb.tagline}
                </option>
              ))}
            </select>
          </label>

          <label>
            Brand Voice &amp; Outreach Tone
            <input
              value={form.brandVoice}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, brandVoice: e.target.value }))
              }
              placeholder="Consultative, evidence-backed, executive brief..."
            />
          </label>
        </div>

        {form.playbookId && (
          <details>
            <summary>
              Compose Secondary Playbooks ({form.secondaryPlaybookIds.length}/2)
            </summary>
            <div className="row" style={{ marginTop: ".5rem" }}>
              {PLAYBOOKS.filter((pb) => pb.id !== form.playbookId).map((pb) => {
                const active = form.secondaryPlaybookIds.includes(pb.id);
                return (
                  <button
                    key={pb.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setForm((prev) => {
                        const has = prev.secondaryPlaybookIds.includes(pb.id);
                        const next = has
                          ? prev.secondaryPlaybookIds.filter(
                              (id) => id !== pb.id,
                            )
                          : prev.secondaryPlaybookIds.length < 2
                            ? [...prev.secondaryPlaybookIds, pb.id]
                            : prev.secondaryPlaybookIds;
                        return { ...prev, secondaryPlaybookIds: next };
                      })
                    }
                  >
                    {pb.shortName}
                  </button>
                );
              })}
            </div>
          </details>
        )}

        <div className="fields">
          <label>
            Priority Offer (Safe Non-Financial)
            <textarea
              rows={3}
              value={form.offer}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, offer: e.target.value }))
              }
              placeholder="Core product, service, or capability to lead GTM with..."
            />
          </label>

          <label>
            Core Business Problem Solved
            <textarea
              rows={3}
              value={form.problemSolved}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, problemSolved: e.target.value }))
              }
              placeholder="Urgent buyer bottleneck, cost of inaction, or operational pain..."
            />
          </label>
        </div>

        <label>
          Executive Strategy Summary
          <textarea
            rows={2}
            value={form.summary}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, summary: e.target.value }))
            }
            placeholder="Concise positioning statement used for AI grounding and client review..."
          />
        </label>

        {/* Progressive disclosure sections */}
        <details open>
          <summary>ICP, Buyer Roles &amp; Buying Triggers</summary>
          <div style={{ display: "grid", gap: ".85rem" }}>
            <div className="fields">
              <label>
                Target Industries (comma-separated)
                <input
                  value={form.industriesText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      industriesText: e.target.value,
                    }))
                  }
                  placeholder="B2B SaaS, FinTech, Mid-Market Enterprises"
                />
              </label>
              <label>
                Target Geographies (comma-separated)
                <input
                  value={form.geographiesText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      geographiesText: e.target.value,
                    }))
                  }
                  placeholder="North America, UK, India Tier-1"
                />
              </label>
              <label>
                Target Company Size Band
                <input
                  value={form.companySize}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      companySize: e.target.value,
                    }))
                  }
                  placeholder="50–1,000 employees"
                />
              </label>
            </div>
            <label>
              Decision-Maker &amp; Economic Buyer Roles (comma-separated)
              <input
                value={form.rolesText}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, rolesText: e.target.value }))
                }
                placeholder="VP Operations, CTO, Procurement Director"
              />
            </label>
            <label>
              Observable Buying Triggers (one per line)
              <textarea
                rows={4}
                value={form.triggersText}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, triggersText: e.target.value }))
                }
                placeholder="New facility launch&#10;Leadership hire in last 90 days&#10;Compliance audit window"
              />
            </label>
          </div>
        </details>

        <details>
          <summary>
            Channels, Discovery Queries, Qualification &amp; Pipeline Stages
          </summary>
          <div style={{ display: "grid", gap: ".85rem" }}>
            <div className="fields">
              <label>
                Approved Channels (one per line)
                <textarea
                  rows={4}
                  value={form.channelsText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      channelsText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Discovery &amp; Research Queries (one per line)
                <textarea
                  rows={4}
                  value={form.queriesText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      queriesText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <div className="fields">
              <label>
                Qualification Criteria (one per line)
                <textarea
                  rows={4}
                  value={form.qualificationText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      qualificationText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Hard Disqualifiers (one per line)
                <textarea
                  rows={4}
                  value={form.disqualifiersText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      disqualifiersText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <label>
              Pipeline / Deal Stages (comma-separated in order)
              <input
                value={form.stagesText}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, stagesText: e.target.value }))
                }
                placeholder="Discovery, Scoping, Technical Review, Pilot, Proposal, Won"
              />
            </label>
          </div>
        </details>

        <details>
          <summary>
            Entry Offers, Objections, Metrics &amp; Compliance Guardrails
          </summary>
          <div style={{ display: "grid", gap: ".85rem" }}>
            <div className="fields">
              <label>
                Entry Offers / Diagnostic Hooks (one per line)
                <textarea
                  rows={3}
                  value={form.entryOffersText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      entryOffersText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                North-Star GTM Metrics (one per line)
                <textarea
                  rows={3}
                  value={form.metricsText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      metricsText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <div className="fields">
              <label>
                Regulatory &amp; Outreach Compliance Rules (one per line)
                <textarea
                  rows={3}
                  value={form.complianceText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      complianceText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Messaging Taboos / Prohibited Claims (one per line)
                <textarea
                  rows={3}
                  value={form.messagingTaboosText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      messagingTaboosText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>

            <div style={{ display: "grid", gap: ".55rem" }}>
              <div
                className="row"
                style={{ justifyContent: "space-between" }}
              >
                <strong>Common Objections &amp; Grounded Responses</strong>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      objections: [
                        ...prev.objections,
                        { objection: "", response: "" },
                      ],
                    }))
                  }
                >
                  + Add Objection
                </button>
              </div>
              {form.objections.length === 0 ? (
                <p className="muted">
                  No objections captured yet. Load a playbook or add one above.
                </p>
              ) : (
                form.objections.map((obj, idx) => (
                  <div
                    key={idx}
                    className="fields"
                    style={{
                      padding: ".65rem",
                      border: "1px solid var(--border)",
                      borderRadius: "10px",
                      background: "var(--surface)",
                    }}
                  >
                    <label>
                      Buyer Objection #{idx + 1}
                      <input
                        value={obj.objection}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            objections: prev.objections.map((item, i) =>
                              i === idx
                                ? { ...item, objection: e.target.value }
                                : item,
                            ),
                          }))
                        }
                      />
                    </label>
                    <label>
                      Recommended Response
                      <input
                        value={obj.response}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            objections: prev.objections.map((item, i) =>
                              i === idx
                                ? { ...item, response: e.target.value }
                                : item,
                            ),
                          }))
                        }
                      />
                    </label>
                    <div className="row" style={{ alignItems: "flex-end" }}>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            objections: prev.objections.filter(
                              (_, i) => i !== idx,
                            ),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </details>

        <details>
          <summary>Operational Constraints (Non-Financial)</summary>
          <div style={{ display: "grid", gap: ".85rem" }}>
            <div className="fields">
              <label>
                Delivery / Business Model
                <input
                  value={form.deliveryModel}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      deliveryModel: e.target.value,
                    }))
                  }
                  placeholder="Managed service, annual license, contract supply..."
                />
              </label>
              <label>
                Capacity &amp; Lead-Time Guardrail
                <input
                  value={form.capacityNote}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      capacityNote: e.target.value,
                    }))
                  }
                  placeholder="e.g. Max 3 new client onboardings per month"
                />
              </label>
              <label>
                Handoff Response SLA
                <input
                  value={form.responseSla}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      responseSla: e.target.value,
                    }))
                  }
                  placeholder="Same business day (under 4 hours)"
                />
              </label>
            </div>
            <div className="fields">
              <label>
                Required Approval Gates (one per line)
                <textarea
                  rows={3}
                  value={form.approvalGatesText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      approvalGatesText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Excluded Accounts / Do-Not-Contact (comma-separated)
                <textarea
                  rows={3}
                  value={form.excludedAccountsText}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      excludedAccountsText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
          </div>
        </details>

        {activeComposed && activeComposed.onboardingQuestions.length > 0 && (
          <details>
            <summary>
              Tailored {activeComposed.label} Intake Answers (
              {Object.keys(form.industryResponses).length})
            </summary>
            <div className="fields">
              {activeComposed.onboardingQuestions.map((q) => (
                <label key={q.id}>
                  {q.label}
                  <input
                    value={form.industryResponses[q.id] ?? ""}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        industryResponses: {
                          ...prev.industryResponses,
                          [q.id]: e.target.value,
                        },
                      }))
                    }
                    placeholder={q.placeholder}
                  />
                </label>
              ))}
            </div>
          </details>
        )}

        <details>
          <summary>Client-facing strategy &amp; optional AI draft</summary>
          <div style={{ display: "grid", gap: ".75rem" }}>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: ".35rem",
                fontWeight: 400,
              }}
            >
              <input
                type="checkbox"
                checked={form.useCustomText}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    useCustomText: e.target.checked,
                  }))
                }
              />
              Edit the client-facing strategy directly instead of generating it
              from the fields above
            </label>
            <label>
              Client-facing strategy brief
              <textarea
                rows={8}
                value={form.customText}
                disabled={!form.useCustomText}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, customText: e.target.value }))
                }
                placeholder="Generated automatically on save unless manual editing is enabled..."
              />
            </label>
            {role === "admin" && dnaItem && (
              <div className="row">
                <input
                  style={{ flex: "1 1 240px", marginTop: 0 }}
                  aria-label="Optional AI refinement focus"
                  value={aiFocus}
                  onChange={(e) => setAiFocus(e.target.value)}
                  placeholder="Optional focus for AI refinement (e.g. tighten enterprise compliance angle)"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void invokeAction(
                      "ai_refine",
                      { id: dnaItem.id, focus: aiFocus },
                      "Generated AI strategy draft for staff review.",
                    )
                  }
                >
                  Draft Positioning with AI (Admin)
                </button>
              </div>
            )}
          </div>
        </details>

        <div className="fields" style={{ alignItems: "end" }}>
          <label>
            Staff Approval Note (recorded on approval)
            <input
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Verified ICP, compliance guardrails, and exclusions with delivery lead"
            />
          </label>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={handleSaveDna}
            >
              Save Business DNA Draft
            </button>
          </div>
        </div>
      </section>

      {/* 3. Client Review & Safe Sharing Gate */}
      <section className="panel" style={{ display: "grid", gap: ".85rem" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h3>Client Review &amp; Portal Publishing</h3>
            <p className="muted">
              Share only staff-approved, non-financial Business DNA to the
              invite-only Client Portal as an approval request or published
              strategy report. Private commercial data is never included.
            </p>
          </div>
          <button type="button" onClick={() => go("delivery")}>
            Manage Portal &amp; Approvals
          </button>
        </div>

        {(state?.linkedApproval || state?.linkedReport) && (
          <div className="gtm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Shared item</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {state.linkedApproval && (
                  <tr>
                    <td>Client Approval</td>
                    <td>{state.linkedApproval.title}</td>
                    <td>
                      <span className="gtm-badge">
                        {state.linkedApproval.status}
                      </span>
                    </td>
                    <td>
                      {state.linkedApproval.feedbackCount} feedback note(s) ·
                      Updated{" "}
                      {new Date(
                        state.linkedApproval.updatedAt,
                      ).toLocaleDateString()}
                    </td>
                  </tr>
                )}
                {state.linkedReport && (
                  <tr>
                    <td>Portal Report</td>
                    <td>{state.linkedReport.title}</td>
                    <td>
                      <span className="gtm-badge">
                        {state.linkedReport.status}
                      </span>
                    </td>
                    <td>
                      {state.linkedReport.publishedAt
                        ? `Published ${new Date(state.linkedReport.publishedAt).toLocaleDateString()}`
                        : "Draft"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {!isApproved ? (
          <div className="gtm-notice">
            Approve Business DNA above to unlock Client Approval requests and
            Portal Strategy Report publishing.
          </div>
        ) : (
          <div style={{ display: "grid", gap: ".75rem" }}>
            <div className="fields">
              <label>
                Client-Facing Title (optional)
                <input
                  value={shareTitle}
                  onChange={(e) => setShareTitle(e.target.value)}
                  placeholder={`${clientName} — GTM Strategy & Business DNA`}
                />
              </label>
              <label>
                Review Note for Client (for approval requests)
                <input
                  value={shareNote}
                  onChange={(e) => setShareNote(e.target.value)}
                  placeholder="Confirm target ICP, approved channels, and messaging guardrails."
                />
              </label>
              <label>
                Review Due Date (optional)
                <input
                  type="date"
                  value={shareDue}
                  onChange={(e) => setShareDue(e.target.value)}
                />
              </label>
            </div>
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void invokeAction(
                    "share_client",
                    {
                      id: dnaItem?.id,
                      mode: "approval",
                      title: shareTitle,
                      note: shareNote,
                      due: shareDue,
                    },
                    "Sent approved Business DNA to Client Portal for client approval.",
                  )
                }
              >
                Request Client Approval
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void invokeAction(
                    "share_client",
                    {
                      id: dnaItem?.id,
                      mode: "report",
                      title: shareTitle,
                      note: shareNote,
                    },
                    "Published approved Business DNA strategy report to Client Portal.",
                  )
                }
              >
                Publish Client Strategy Report
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Private Commercial & Financial Constraints (Admin-Only) */}
      <section className="panel" style={{ display: "grid", gap: ".85rem" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h3>Private Commercial &amp; Financial Constraints</h3>
            <p className="muted">
              Only admins can see these costs and budgets. They’re excluded from
              client materials, buyer rooms, and AI prompts.
            </p>
          </div>
          <span className="gtm-badge subtle">
            Admin only · Private
          </span>
        </div>

        {role !== "admin" ? (
          <div className="gtm-notice">
            Only admins can view commercial and financial details (deal size,
            fees, margins, ad budgets, and operating caps). They’re excluded
            from client materials and AI prompts.
          </div>
        ) : (
          <details>
            <summary>
              Edit Private Commercial Constraints (
              {state?.commercialItemId ? "Saved" : "Not set"})
            </summary>
            <div style={{ display: "grid", gap: ".85rem" }}>
              <div className="fields">
                <label>
                  Average Deal Size
                  <input
                    value={commercialForm.averageDealSize}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        averageDealSize: e.target.value,
                      }))
                    }
                    placeholder="e.g. $35,000 / ₹25L"
                  />
                </label>
                <label>
                  Minimum Project / Contract Size
                  <input
                    value={commercialForm.minimumProjectSize}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        minimumProjectSize: e.target.value,
                      }))
                    }
                    placeholder="e.g. $10,000+"
                  />
                </label>
                <label>
                  Gross Margin Band
                  <input
                    value={commercialForm.grossMarginPct}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        grossMarginPct: e.target.value,
                      }))
                    }
                    placeholder="e.g. 45–60%"
                  />
                </label>
                <label>
                  Typical Sales Cycle Length
                  <input
                    value={commercialForm.salesCycleLength}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        salesCycleLength: e.target.value,
                      }))
                    }
                    placeholder="e.g. 4–8 weeks"
                  />
                </label>
                <label>
                  Preferred Commercial Model
                  <input
                    value={commercialForm.preferredModel}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        preferredModel: e.target.value,
                      }))
                    }
                    placeholder="Monthly retainer or hybrid"
                  />
                </label>
                <label>
                  Proposed Fee / Retainer
                  <input
                    value={commercialForm.proposedFeeOrRetainer}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        proposedFeeOrRetainer: e.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Monthly Operating Cap
                  <input
                    value={commercialForm.monthlyOperatingCap}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        monthlyOperatingCap: e.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Monthly Media / Ad Budget
                  <input
                    value={commercialForm.monthlyAdBudget}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        monthlyAdBudget: e.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Target CPL / CPA / ROAS
                  <input
                    value={commercialForm.targetCplOrRoas}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        targetCplOrRoas: e.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Billing / Finance Contact
                  <input
                    value={commercialForm.billingContact}
                    onChange={(e) =>
                      setCommercialForm((prev) => ({
                        ...prev,
                        billingContact: e.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <label>
                Internal Commercial Notes
                <textarea
                  rows={3}
                  value={commercialForm.commercialNotes}
                  onChange={(e) =>
                    setCommercialForm((prev) => ({
                      ...prev,
                      commercialNotes: e.target.value,
                    }))
                  }
                />
              </label>
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void invokeAction(
                      "save_commercial",
                      {
                        id: state?.commercialItemId ?? undefined,
                        ...commercialForm,
                      },
                      "Saved private commercial details.",
                    )
                  }
                >
                  Save Private Commercial Details
                </button>
              </div>
            </div>
          </details>
        )}
      </section>

      {/* 5. Approved AI Context */}
      <section className="panel">
        <details>
          <summary>Approved AI context</summary>
          {state?.aiContextPreview ? (
            <pre
              style={{
                whiteSpace: "pre-wrap",
                fontSize: ".78rem",
                lineHeight: 1.5,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                padding: ".75rem",
                margin: 0,
              }}
            >
              {state.aiContextPreview}
            </pre>
          ) : (
            <p className="muted">
              No approved AI context yet. Save and approve this Business DNA to
              include the non-financial strategy in AI prompts across the
              workspace.
            </p>
          )}
          {parsedDna && parsedDna.sourceProvenance.length > 0 && (
            <p className="muted" style={{ marginTop: ".55rem" }}>
              Sources: {parsedDna.sourceProvenance.join(" · ")}
            </p>
          )}
        </details>
      </section>
    </div>
  );
}
