"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "@/lib/gtm/model";
import type {
  ConsentScope,
  ExternalConsentEvidenceType,
  ProofAssetType,
  ProofAssetView,
  ProofSummaryPayload,
  ReferralPartnerView,
  ReferralRelationship,
  ReferralStatus,
} from "@/lib/gtm/proof";

const PROOF_ASSET_TYPES: readonly ProofAssetType[] = [
  "case_study",
  "one_pager",
  "linkedin_post",
  "founder_post",
  "slide_deck",
  "testimonial_draft",
  "referral_draft",
];

const PROOF_ASSET_LABELS: Record<ProofAssetType, string> = {
  case_study: "Case study",
  one_pager: "Executive one-pager",
  linkedin_post: "LinkedIn post",
  founder_post: "Founder story",
  slide_deck: "Slide deck",
  testimonial_draft: "Testimonial draft",
  referral_draft: "Referral ask draft",
};

const REFERRAL_RELATIONSHIPS: readonly ReferralRelationship[] = [
  "client_champion",
  "agency_partner",
  "advisor",
  "ecosystem_partner",
  "past_buyer",
];

const REFERRAL_STATUSES: readonly ReferralStatus[] = [
  "identified",
  "invited",
  "active",
  "intro_made",
  "converted",
  "paused",
];

const EXTERNAL_CONSENT_EVIDENCE_TYPES: readonly ExternalConsentEvidenceType[] =
  [
    "signed_email",
    "signed_pdf",
    "contract_clause",
    "recorded_call",
    "written_message",
  ];

type ProofTab =
  "overview" | "assets" | "portfolio" | "benchmarks" | "referrals";
type TimelineFilter =
  | "all"
  | "audit"
  | "baseline"
  | "campaign"
  | "experiment"
  | "meeting"
  | "proposal"
  | "deal"
  | "feedback";

const RELATIONSHIP_LABELS: Record<ReferralRelationship, string> = {
  client_champion: "Client champion",
  agency_partner: "Agency partner",
  advisor: "Advisor",
  ecosystem_partner: "Ecosystem partner",
  past_buyer: "Past buyer",
};

const REFERRAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  identified: "Identified",
  invited: "Invited",
  active: "Active",
  intro_made: "Intro made",
  converted: "Converted",
  paused: "Paused",
};

const EVIDENCE_TYPE_LABELS: Record<ExternalConsentEvidenceType, string> = {
  signed_email: "Signed / confirmed email",
  signed_pdf: "Signed PDF / release form",
  contract_clause: "Contract / MSA publicity clause",
  recorded_call: "Recorded call confirmation",
  written_message: "Written message (Slack / WhatsApp / LinkedIn)",
};

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.round(parsed));
}

function parseOptionalFloat(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed * 10) / 10));
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function triggerDownload(filename: string, mimeType: string, content: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function consentStatusLabel(
  status: ProofAssetView["liveConsent"]["status"],
): string {
  switch (status) {
    case "granted":
      return "Client consented";
    case "pending_client":
      return "Pending client portal";
    case "rejected":
      return "Client rejected";
    case "revoked":
      return "Consent revoked";
    case "invalidated_by_revision":
      return "Revised — re-consent required";
    case "staff_bypass_blocked":
      return "Blocked — staff decision not valid consent";
    default:
      return "No consent";
  }
}

export default function ProofPanel({
  campaign,
  role,
  busy,
  run,
  go,
}: PanelProps) {
  const [summary, setSummary] = useState<ProofSummaryPayload | null>(null);
  const [tab, setTab] = useState<ProofTab>("overview");
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all");
  const loadedClientRef = useRef<string>("");

  // Baseline form state
  const [baseDate, setBaseDate] = useState("");
  const [baseSource, setBaseSource] = useState("");
  const [baseAuditScore, setBaseAuditScore] = useState("");
  const [baseAuditGrade, setBaseAuditGrade] = useState("");
  const [baseAuditDate, setBaseAuditDate] = useState("");
  const [baseQualified, setBaseQualified] = useState("");
  const [baseMeetings, setBaseMeetings] = useState("");
  const [baseReplyRate, setBaseReplyRate] = useState("");
  const [baseWinRate, setBaseWinRate] = useState("");
  const [baseCycleDays, setBaseCycleDays] = useState("");
  const [basePipeline, setBasePipeline] = useState("");
  const [baseNotes, setBaseNotes] = useState("");

  // Asset generator state
  const [genType, setGenType] = useState<ProofAssetType>("case_study");
  const [genTitle, setGenTitle] = useState("");
  const [genAnonymize, setGenAnonymize] = useState(false);
  const [genAudienceLabel, setGenAudienceLabel] = useState("");
  const [genAngle, setGenAngle] = useState("");
  const [genEvidenceIds, setGenEvidenceIds] = useState<string[]>([]);
  const [genUseAi, setGenUseAi] = useState(false);

  // Selected asset & editor state
  const [selectedAssetId, setSelectedAssetId] = useState<string>("");
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [editQuote, setEditQuote] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editAnonymize, setEditAnonymize] = useState(false);
  const [editAudienceLabel, setEditAudienceLabel] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  // Portal consent request state
  const [consentNote, setConsentNote] = useState(
    "Please review this exact version and confirm permission to use it as a published Marvoz proof asset.",
  );
  const [consentDue, setConsentDue] = useState("");
  const [consentTask, setConsentTask] = useState(true);
  const [consentScope, setConsentScope] = useState<ConsentScope>({
    allowName: true,
    allowMetrics: true,
    allowQuote: false,
    allowExternalPublish: true,
    channels: ["website", "sales_deck", "buyer_room", "linkedin"],
  });

  // Admin-only external consent state
  const [extConsenterName, setExtConsenterName] = useState("");
  const [extConsenterTitle, setExtConsenterTitle] = useState("");
  const [extConsenterEmail, setExtConsenterEmail] = useState("");
  const [extEvidenceType, setExtEvidenceType] =
    useState<ExternalConsentEvidenceType>("signed_email");
  const [extEvidenceRef, setExtEvidenceRef] = useState("");
  const [extConsentDate, setExtConsentDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [extNote, setExtNote] = useState("");
  const [extAttested, setExtAttested] = useState(false);

  // Revocation state
  const [revokeReason, setRevokeReason] = useState("");

  // Export preview state
  const [exportPreview, setExportPreview] = useState<{
    filename: string;
    content: string;
  } | null>(null);

  // Referral partner form state
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partnerName, setPartnerName] = useState("");
  const [partnerCompany, setPartnerCompany] = useState("");
  const [partnerRole, setPartnerRole] = useState("");
  const [partnerEmail, setPartnerEmail] = useState("");
  const [partnerRel, setPartnerRel] =
    useState<ReferralRelationship>("client_champion");
  const [partnerStatus, setPartnerStatus] =
    useState<ReferralStatus>("identified");
  const [partnerWarmIntros, setPartnerWarmIntros] = useState("0");
  const [partnerQualifiedIntros, setPartnerQualifiedIntros] = useState("0");
  const [partnerConvertedDeals, setPartnerConvertedDeals] = useState("0");
  const [partnerTerms, setPartnerTerms] = useState("");
  const [partnerDraftId, setPartnerDraftId] = useState("");
  const [partnerNextStep, setPartnerNextStep] = useState("");
  const [partnerDue, setPartnerDue] = useState("");
  const [partnerNotes, setPartnerNotes] = useState("");
  const [partnerCreateTask, setPartnerCreateTask] = useState(false);

  function hydrateBaselineForm(data: ProofSummaryPayload) {
    const src = data.baseline.id ? data.baseline : data.suggestedBaseline;
    setBaseDate(src.capturedAt || new Date().toISOString().slice(0, 10));
    setBaseSource(src.sourceSummary || "");
    setBaseAuditScore(
      src.auditScore !== null && src.auditScore !== undefined
        ? String(src.auditScore)
        : "",
    );
    setBaseAuditGrade(src.auditGrade || "");
    setBaseAuditDate(src.auditDate || "");
    setBaseQualified(
      src.monthlyQualifiedLeads !== null &&
        src.monthlyQualifiedLeads !== undefined
        ? String(src.monthlyQualifiedLeads)
        : "",
    );
    setBaseMeetings(
      src.monthlyMeetings !== null && src.monthlyMeetings !== undefined
        ? String(src.monthlyMeetings)
        : "",
    );
    setBaseReplyRate(
      src.replyRatePct !== null && src.replyRatePct !== undefined
        ? String(src.replyRatePct)
        : "",
    );
    setBaseWinRate(
      src.winRatePct !== null && src.winRatePct !== undefined
        ? String(src.winRatePct)
        : "",
    );
    setBaseCycleDays(
      src.avgSalesCycleDays !== null && src.avgSalesCycleDays !== undefined
        ? String(src.avgSalesCycleDays)
        : "",
    );
    setBasePipeline(
      src.activePipelineInr !== null && src.activePipelineInr !== undefined
        ? String(src.activePipelineInr)
        : "",
    );
    setBaseNotes(src.notes || "");
  }

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    setLocalError(null);
    setNotice(null);
    setExportPreview(null);
    setSelectedAssetId("");
    let cancelled = false;

    run("summary", {})
      .then((res) => {
        if (cancelled) return;
        const data = res as ProofSummaryPayload | undefined;
        if (data && typeof data === "object" && "actuals" in data) {
          setSummary(data);
          hydrateBaselineForm(data);
          if (data.assets.length > 0) {
            setSelectedAssetId(data.assets[0].id);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLocalError(
          err instanceof Error
            ? err.message
            : "Unable to load proof workspace.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [campaign.id, run]);

  const activeAsset: ProofAssetView | null = useMemo(() => {
    if (!summary || summary.assets.length === 0) return null;
    return (
      summary.assets.find((a) => a.id === selectedAssetId) ?? summary.assets[0]
    );
  }, [summary, selectedAssetId]);

  useEffect(() => {
    if (!activeAsset) return;
    setEditTitle(activeAsset.title);
    setEditText(activeAsset.text);
    setEditQuote(activeAsset.quote);
    setEditUrl(activeAsset.url);
    setEditAnonymize(activeAsset.anonymizeClient);
    setEditAudienceLabel(activeAsset.audienceLabel);
    setConsentScope(activeAsset.liveConsent.scope);
    setReviewNote(activeAsset.staffReviewNote || "");
  }, [activeAsset]);

  const filteredTimeline = useMemo(() => {
    if (!summary) return [];
    if (timelineFilter === "all") return summary.timeline;
    return summary.timeline.filter((e) => e.category === timelineFilter);
  }, [summary, timelineFilter]);

  async function execAction(
    action: string,
    payload: Record<string, unknown>,
    successMsg?: string,
  ): Promise<Record<string, unknown> | null> {
    setLocalError(null);
    setNotice(null);
    try {
      const res = (await run(action, payload)) as Record<
        string,
        unknown
      > | null;
      if (res && typeof res === "object" && "summary" in res) {
        const nextSummary = res.summary as ProofSummaryPayload;
        setSummary(nextSummary);
        if (typeof res.assetId === "string" && res.assetId) {
          setSelectedAssetId(res.assetId);
        }
      }
      if (successMsg) setNotice(successMsg);
      return res;
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Action could not be completed.",
      );
      return null;
    }
  }

  async function handleSaveBaseline(e: React.FormEvent) {
    e.preventDefault();
    await execAction(
      "capture_baseline",
      {
        capturedAt: baseDate,
        sourceSummary: baseSource,
        auditScore: parseOptionalFloat(baseAuditScore),
        auditGrade: baseAuditGrade.trim(),
        auditDate: baseAuditDate.trim(),
        monthlyQualifiedLeads: parseOptionalInt(baseQualified),
        monthlyMeetings: parseOptionalInt(baseMeetings),
        replyRatePct: parseOptionalFloat(baseReplyRate),
        winRatePct: parseOptionalFloat(baseWinRate),
        avgSalesCycleDays: parseOptionalInt(baseCycleDays),
        activePipelineInr: parseOptionalInt(basePipeline),
        notes: baseNotes.trim(),
      },
      "Baseline snapshot saved.",
    );
  }

  async function handleGenerateAsset(
    override?: Partial<{
      assetType: ProofAssetType;
      anonymizeClient: boolean;
      evidenceIds: string[];
      milestoneKey: string;
    }>,
  ) {
    const typeToUse = override?.assetType ?? genType;
    const res = await execAction(
      "generate_asset",
      {
        assetType: typeToUse,
        title: override ? "" : genTitle.trim(),
        anonymizeClient: override?.anonymizeClient ?? genAnonymize,
        audienceLabel: override ? "" : genAudienceLabel.trim(),
        customAngle: override ? "" : genAngle.trim(),
        ...(override?.evidenceIds && override.evidenceIds.length > 0
          ? { evidenceIds: override.evidenceIds }
          : genEvidenceIds.length > 0
            ? { evidenceIds: genEvidenceIds }
            : {}),
        milestoneKey: override?.milestoneKey ?? "",
        useAiPolish: role === "admin" && !override ? genUseAi : false,
      },
      `Generated ${PROOF_ASSET_LABELS[typeToUse]} draft linked to verified evidence.`,
    );
    if (res) {
      setTab("assets");
      if (!override) {
        setGenTitle("");
        setGenAngle("");
      }
    }
  }

  async function handleSaveAssetEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAsset) return;
    const res = await execAction(
      "update_asset",
      {
        id: activeAsset.id,
        title: editTitle.trim(),
        text: editText.trim(),
        quote: editQuote.trim(),
        url: editUrl.trim(),
        anonymizeClient: editAnonymize,
        audienceLabel: editAudienceLabel.trim(),
      },
      "Asset saved.",
    );
    if (res && res.revised === true) {
      setNotice(
        `Saved as v${String(res.version)}. Content changed — prior approval/consent was invalidated and fresh review + client consent are required.`,
      );
    }
  }

  async function handleApproveAsset() {
    if (!activeAsset) return;
    await execAction(
      "approve_asset",
      { id: activeAsset.id, reviewNote: reviewNote.trim() },
      `Staff review approved for v${activeAsset.version}. Ready for client consent.`,
    );
  }

  async function handleRequestConsent(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAsset) return;
    await execAction(
      "request_consent",
      {
        id: activeAsset.id,
        note: consentNote.trim(),
        due: consentDue.trim(),
        scope: consentScope,
        createTrackingTask: consentTask,
      },
      "Client consent request sent via portal approval queue.",
    );
  }

  async function handleRecordExternalConsent(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAsset || role !== "admin") return;
    if (!extAttested) {
      setLocalError(
        "Confirm explicit admin attestation of externally documented client consent.",
      );
      return;
    }
    const res = await execAction(
      "record_external_consent",
      {
        id: activeAsset.id,
        adminAttested: true,
        consenterName: extConsenterName.trim(),
        consenterTitle: extConsenterTitle.trim(),
        consenterEmail: extConsenterEmail.trim(),
        evidenceType: extEvidenceType,
        evidenceRef: extEvidenceRef.trim(),
        consentDate: extConsentDate.trim(),
        scope: consentScope,
        note: extNote.trim(),
      },
      "Externally documented client consent recorded with provenance.",
    );
    if (res) {
      setExtAttested(false);
      setExtEvidenceRef("");
      setExtNote("");
    }
  }

  async function handlePublishAsset() {
    if (!activeAsset) return;
    await execAction(
      "publish_asset",
      { id: activeAsset.id },
      "Asset published with verified client consent.",
    );
  }

  async function handleRevokeConsent(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAsset) return;
    const res = await execAction(
      "revoke_consent",
      { id: activeAsset.id, reason: revokeReason.trim() },
      "Consent revoked immediately. Asset unpublished, portal approval invalidated, and takedown task opened.",
    );
    if (res) {
      setRevokeReason("");
      setExportPreview(null);
    }
  }

  async function handleExportAsset(
    format: "markdown" | "slides_json" | "slides_html" | "social_copy",
  ) {
    if (!activeAsset) return;
    const res = await execAction("export_asset", {
      id: activeAsset.id,
      format,
    });
    const exp = res?.export as
      { filename: string; mimeType: string; content: string } | undefined;
    if (exp) {
      triggerDownload(exp.filename, exp.mimeType, exp.content);
      setExportPreview({ filename: exp.filename, content: exp.content });
      setNotice(`Exported ${exp.filename} (verified live client consent).`);
    }
  }

  async function handleExportCollection(
    action: "export_portfolio" | "export_benchmarks",
    format: "markdown" | "json",
  ) {
    const res = await execAction(action, { format });
    const exp = res?.export as
      { filename: string; mimeType: string; content: string } | undefined;
    if (exp) {
      triggerDownload(exp.filename, exp.mimeType, exp.content);
      setNotice(`Downloaded ${exp.filename}.`);
    }
  }

  function loadPartnerIntoForm(p: ReferralPartnerView) {
    setEditingPartnerId(p.id);
    setPartnerName(p.partnerName);
    setPartnerCompany(p.company);
    setPartnerRole(p.role);
    setPartnerEmail(p.email);
    setPartnerRel(p.relationshipType);
    setPartnerStatus(p.status);
    setPartnerWarmIntros(String(p.warmIntrosMade));
    setPartnerQualifiedIntros(String(p.qualifiedIntros));
    setPartnerConvertedDeals(String(p.convertedDeals));
    setPartnerTerms(p.commissionOrTermNote);
    setPartnerDraftId(p.linkedDraftId);
    setPartnerNextStep(p.nextStep);
    setPartnerDue(p.due);
    setPartnerNotes(p.notes);
    setPartnerCreateTask(false);
  }

  function resetPartnerForm() {
    setEditingPartnerId(null);
    setPartnerName("");
    setPartnerCompany("");
    setPartnerRole("");
    setPartnerEmail("");
    setPartnerRel("client_champion");
    setPartnerStatus("identified");
    setPartnerWarmIntros("0");
    setPartnerQualifiedIntros("0");
    setPartnerConvertedDeals("0");
    setPartnerTerms("");
    setPartnerDraftId("");
    setPartnerNextStep("");
    setPartnerDue("");
    setPartnerNotes("");
    setPartnerCreateTask(false);
  }

  async function handleSavePartner(e: React.FormEvent) {
    e.preventDefault();
    const res = await execAction(
      "save_referral_partner",
      {
        ...(editingPartnerId ? { id: editingPartnerId } : {}),
        partnerName: partnerName.trim(),
        company: partnerCompany.trim(),
        role: partnerRole.trim(),
        email: partnerEmail.trim(),
        relationshipType: partnerRel,
        status: partnerStatus,
        warmIntrosMade: parseOptionalInt(partnerWarmIntros) ?? 0,
        qualifiedIntros: parseOptionalInt(partnerQualifiedIntros) ?? 0,
        convertedDeals: parseOptionalInt(partnerConvertedDeals) ?? 0,
        commissionOrTermNote: partnerTerms.trim(),
        linkedDraftId: partnerDraftId,
        nextStep: partnerNextStep.trim(),
        due: partnerDue.trim(),
        notes: partnerNotes.trim(),
        createTask: partnerCreateTask,
      },
      editingPartnerId
        ? "Referral partner updated."
        : "Referral partner added.",
    );
    if (res) resetPartnerForm();
  }

  if (!summary) {
    return (
      <div className="panel">
        {localError ? (
          <div role="alert" className="gtm-alert">
            {localError}
          </div>
        ) : (
          <p className="muted">
            Loading proof evidence, timeline, and consent status…
          </p>
        )}
      </div>
    );
  }

  const activeSuggestions = summary.milestones.filter(
    (m) => m.status !== "dismissed",
  );
  const dismissedSuggestions = summary.milestones.filter(
    (m) => m.status === "dismissed",
  );
  const referralDraftOptions = summary.assets.filter(
    (a) => a.assetType === "referral_draft",
  );

  return (
    <div className="gtm">
      {localError ? (
        <div role="alert" className="gtm-alert">
          {localError}
        </div>
      ) : null}
      {notice ? <div className="gtm-notice">{notice}</div> : null}

      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="gtm-tabs" role="tablist" aria-label="Proof views">
            <button
              type="button"
              aria-pressed={tab === "overview"}
              onClick={() => setTab("overview")}
            >
              Timeline &amp; Baseline ({summary.timeline.length})
            </button>
            <button
              type="button"
              aria-pressed={tab === "assets"}
              onClick={() => setTab("assets")}
            >
              Assets &amp; Consent ({summary.assets.length})
            </button>
            <button
              type="button"
              aria-pressed={tab === "portfolio"}
              onClick={() => setTab("portfolio")}
            >
              Portfolio ({summary.portfolio.length})
            </button>
            <button
              type="button"
              aria-pressed={tab === "benchmarks"}
              onClick={() => setTab("benchmarks")}
            >
              Benchmarks
            </button>
            <button
              type="button"
              aria-pressed={tab === "referrals"}
              onClick={() => setTab("referrals")}
            >
              Referrals ({summary.referralPartners.length})
            </button>
          </div>
          <div className="row">
            {summary.isGrowthLab ? (
              <span className="gtm-badge">Marvoz Agency</span>
            ) : null}
            <button
              type="button"
              onClick={() => go("delivery")}
              disabled={busy}
            >
              Client Portal &amp; Approvals
            </button>
            <button type="button" onClick={() => go("rooms")} disabled={busy}>
              Share via Rooms
            </button>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: OVERVIEW, MILESTONES, BASELINE & MEASURABLE TIMELINE          */}
      {/* ==================================================================== */}
      {tab === "overview" ? (
        <>
          <div className="panel">
            <div className="fields">
              <div>
                <span className="muted">Qualified / Introduced</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.actuals.targetsQualified} /{" "}
                  {summary.actuals.targetsIntroduced}
                </div>
                <span className="muted">
                  of {summary.actuals.targetsActive} active targets
                </span>
              </div>
              <div>
                <span className="muted">Meetings Held</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.actuals.meetingsHeld}
                </div>
                <span className="muted">
                  {summary.actuals.meetingsScheduled} scheduled ·{" "}
                  {summary.actuals.proposalsApproved} proposals approved
                </span>
              </div>
              <div>
                <span className="muted">Deals Won / Pipeline</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.actuals.dealsWon} won (
                  {formatInr(summary.actuals.wonValueInr)})
                </div>
                <span className="muted">
                  {formatInr(summary.actuals.openPipelineInr)} open ·{" "}
                  {summary.actuals.winRatePct !== null
                    ? `${summary.actuals.winRatePct}% win rate`
                    : "win rate N/A"}
                </span>
              </div>
              <div>
                <span className="muted">Published Consented Proof</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {
                    summary.assets.filter(
                      (a) => a.status === "published" && a.liveConsent.valid,
                    ).length
                  }{" "}
                  / {summary.assets.length}
                </div>
                <span className="muted">
                  {summary.evidencePool.length} verified evidence records
                </span>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>Milestone-Triggered Suggestions</h3>
              <span className="muted">
                Triggered automatically from real engagement milestones
              </span>
            </div>
            {activeSuggestions.length === 0 ? (
              <p className="muted" style={{ marginTop: "0.5rem" }}>
                No new proof milestones triggered yet. Complete audits, qualify
                accounts, run experiments, hold buyer meetings, or close deals
                to surface timely proof recommendations.
              </p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gap: "0.75rem",
                  marginTop: "0.75rem",
                }}
              >
                {activeSuggestions.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "12px",
                      padding: "0.85rem",
                    }}
                  >
                    <div
                      className="row"
                      style={{ justifyContent: "space-between" }}
                    >
                      <strong>{m.title}</strong>
                      <div className="row">
                        <span className="gtm-badge subtle">
                          {PROOF_ASSET_LABELS[m.suggestedAssetType]}
                        </span>
                        <span className="gtm-badge subtle">{m.status}</span>
                      </div>
                    </div>
                    <p className="muted" style={{ margin: "0.4rem 0 0.65rem" }}>
                      {m.reason}
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          handleGenerateAsset({
                            assetType: m.suggestedAssetType,
                            anonymizeClient: m.recommendedAnonymized,
                            evidenceIds: m.evidenceIds,
                            milestoneKey: m.milestoneKey,
                          })
                        }
                      >
                        Draft {PROOF_ASSET_LABELS[m.suggestedAssetType]}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          execAction(
                            "milestone_action",
                            {
                              milestoneKey: m.milestoneKey,
                              mode: "create_task",
                            },
                            "Created staff task in existing task queue.",
                          )
                        }
                      >
                        Create staff task
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          execAction("milestone_action", {
                            milestoneKey: m.milestoneKey,
                            mode: "dismiss",
                          })
                        }
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {dismissedSuggestions.length > 0 ? (
              <details style={{ marginTop: "0.85rem" }}>
                <summary>
                  Dismissed suggestions ({dismissedSuggestions.length})
                </summary>
                <div style={{ display: "grid", gap: "0.5rem" }}>
                  {dismissedSuggestions.map((m) => (
                    <div
                      key={m.id}
                      className="row"
                      style={{ justifyContent: "space-between" }}
                    >
                      <span className="muted">{m.title}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          execAction("milestone_action", {
                            milestoneKey: m.milestoneKey,
                            mode: "restore",
                          })
                        }
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
          </div>

          <div className="panel">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>Baseline vs. Measurable Actuals</h3>
              <span className="muted">
                {summary.baseline.id
                  ? `Baseline captured ${summary.baseline.capturedAt} by ${summary.baseline.capturedBy}`
                  : "No baseline locked yet — unrecorded baselines abstain"}
              </span>
            </div>

            <div className="gtm-table-wrap" style={{ marginTop: "0.75rem" }}>
              <table>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Baseline</th>
                    <th>Actual</th>
                    <th>Delta</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.deltas.map((row) => (
                    <tr key={row.label}>
                      <td>
                        <strong>{row.label}</strong>
                      </td>
                      <td>{row.baseline}</td>
                      <td>{row.actual}</td>
                      <td>{row.delta}</td>
                      <td className="muted">{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details
              style={{ marginTop: "0.85rem" }}
              open={!summary.baseline.id}
            >
              <summary>
                {summary.baseline.id
                  ? "Update recorded baseline snapshot"
                  : "Capture starting baseline snapshot"}
              </summary>
              <form
                onSubmit={handleSaveBaseline}
                style={{ display: "grid", gap: "0.8rem" }}
              >
                <p className="muted">
                  Leave any unmeasured baseline metric blank to abstain rather
                  than estimate.
                </p>
                <div className="fields">
                  <label>
                    Baseline date
                    <input
                      type="date"
                      required
                      value={baseDate}
                      onChange={(e) => setBaseDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Source summary
                    <input
                      type="text"
                      required
                      value={baseSource}
                      onChange={(e) => setBaseSource(e.target.value)}
                      placeholder="e.g. Kickoff audit + CRM export"
                    />
                  </label>
                  <label>
                    Starting audit score (0–100)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="1"
                      value={baseAuditScore}
                      onChange={(e) => setBaseAuditScore(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting audit grade
                    <input
                      type="text"
                      value={baseAuditGrade}
                      onChange={(e) => setBaseAuditGrade(e.target.value)}
                      placeholder="e.g. C+"
                    />
                  </label>
                  <label>
                    Starting qualified leads / mo
                    <input
                      type="number"
                      min={0}
                      value={baseQualified}
                      onChange={(e) => setBaseQualified(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting buyer meetings / mo
                    <input
                      type="number"
                      min={0}
                      value={baseMeetings}
                      onChange={(e) => setBaseMeetings(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting reply rate (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={baseReplyRate}
                      onChange={(e) => setBaseReplyRate(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting win rate (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={baseWinRate}
                      onChange={(e) => setBaseWinRate(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting avg cycle (days)
                    <input
                      type="number"
                      min={1}
                      value={baseCycleDays}
                      onChange={(e) => setBaseCycleDays(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                  <label>
                    Starting buyer pipeline (INR)
                    <input
                      type="number"
                      min={0}
                      value={basePipeline}
                      onChange={(e) => setBasePipeline(e.target.value)}
                      placeholder="Blank = not recorded"
                    />
                  </label>
                </div>
                <label>
                  Baseline context notes
                  <textarea
                    rows={2}
                    value={baseNotes}
                    onChange={(e) => setBaseNotes(e.target.value)}
                    placeholder="Document how baseline numbers were verified (CRM export, kickoff call, audit date)..."
                  />
                </label>
                <div className="row">
                  <button type="submit" className="primary" disabled={busy}>
                    Save Baseline Snapshot
                  </button>
                </div>
              </form>
            </details>
          </div>

          <div className="panel">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>Measurable Evidence Timeline</h3>
              <div className="gtm-tabs">
                {(
                  [
                    "all",
                    "audit",
                    "baseline",
                    "campaign",
                    "experiment",
                    "meeting",
                    "proposal",
                    "deal",
                    "feedback",
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={timelineFilter === cat}
                    onClick={() => setTimelineFilter(cat)}
                  >
                    {cat === "all" ? "All" : cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredTimeline.length === 0 ? (
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                No verified timeline events match this filter yet.
              </p>
            ) : (
              <div className="gtm-table-wrap" style={{ marginTop: "0.75rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Milestone / Event</th>
                      <th>Evidence Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTimeline.map((ev) => (
                      <tr key={ev.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{ev.date}</td>
                        <td>
                          <span className="gtm-badge subtle">
                            {ev.category}
                          </span>
                        </td>
                        <td>
                          <strong>{ev.title}</strong>
                        </td>
                        <td className="muted">{ev.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* ==================================================================== */}
      {/* TAB 2: PROOF ASSETS, HUMAN REVIEW & CLIENT CONSENT WORKBENCH         */}
      {/* ==================================================================== */}
      {tab === "assets" ? (
        <>
          <div className="panel">
            <h3>Generate Evidence-Linked Proof Draft</h3>
            <p className="muted" style={{ margin: "0.3rem 0 0.75rem" }}>
              Every generated draft cites verified engagement records only.
              Drafts cannot be published or exported until staff review and
              exact-version client consent are completed.
            </p>
            <div className="fields">
              <label>
                Asset format
                <select
                  value={genType}
                  onChange={(e) => {
                    const next = e.target.value as ProofAssetType;
                    setGenType(next);
                    if (next === "linkedin_post" || next === "founder_post") {
                      setGenAnonymize(true);
                    }
                  }}
                >
                  {PROOF_ASSET_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {PROOF_ASSET_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Optional custom title
                <input
                  type="text"
                  value={genTitle}
                  onChange={(e) => setGenTitle(e.target.value)}
                  placeholder="Auto-generated if left blank"
                />
              </label>
              <label>
                Focus angle (optional)
                <input
                  type="text"
                  value={genAngle}
                  onChange={(e) => setGenAngle(e.target.value)}
                  placeholder="e.g. Fast time-to-first-meeting in new export market"
                />
              </label>
              <label>
                Anonymized descriptor (when anonymized)
                <input
                  type="text"
                  value={genAudienceLabel}
                  onChange={(e) => setGenAudienceLabel(e.target.value)}
                  placeholder="e.g. Mid-market industrial OEM"
                />
              </label>
            </div>
            <div className="row" style={{ marginTop: "0.75rem" }}>
              <label className="row" style={{ gap: "0.35rem" }}>
                <input
                  type="checkbox"
                  checked={genAnonymize}
                  onChange={(e) => setGenAnonymize(e.target.checked)}
                />
                Anonymize client name
              </label>
              {role === "admin" ? (
                <label className="row" style={{ gap: "0.35rem" }}>
                  <input
                    type="checkbox"
                    checked={genUseAi}
                    onChange={(e) => setGenUseAi(e.target.checked)}
                  />
                  Admin explicit AI polish (evidence-locked)
                </label>
              ) : null}
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => handleGenerateAsset()}
              >
                Generate Grounded Draft
              </button>
            </div>

            {summary.evidencePool.length > 0 ? (
              <details style={{ marginTop: "0.75rem" }}>
                <summary>
                  Filter linked evidence ({genEvidenceIds.length || "all"}{" "}
                  selected of {summary.evidencePool.length})
                </summary>
                <div style={{ display: "grid", gap: "0.4rem" }}>
                  {summary.evidencePool.map((ev) => {
                    const checked = genEvidenceIds.includes(ev.id);
                    return (
                      <label key={ev.id} className="row">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setGenEvidenceIds((prev) =>
                              e.target.checked
                                ? [...prev, ev.id]
                                : prev.filter((x) => x !== ev.id),
                            )
                          }
                        />
                        <span>
                          <strong>[{ev.id}]</strong> ({ev.date}) {ev.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </details>
            ) : null}
          </div>

          {summary.assets.length === 0 ? (
            <div className="panel">
              <p className="muted">
                No proof assets created for this engagement yet. Generate a
                grounded case study, one-pager, slide deck, social post,
                testimonial, or referral draft above.
              </p>
            </div>
          ) : (
            <>
              <div className="panel">
                <h3>Engagement Proof Assets ({summary.assets.length})</h3>
                <div
                  className="gtm-table-wrap"
                  style={{ marginTop: "0.65rem" }}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Asset</th>
                        <th>Format</th>
                        <th>Status</th>
                        <th>Live Consent</th>
                        <th>Version</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.assets.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <strong>{a.title}</strong>
                            <div className="muted">
                              {a.anonymizeClient
                                ? `Anonymized (${a.audienceLabel})`
                                : "Named client"}{" "}
                              · {a.evidence.length} evidence links
                            </div>
                          </td>
                          <td>{PROOF_ASSET_LABELS[a.assetType]}</td>
                          <td>
                            <span
                              className={
                                a.status === "published"
                                  ? "gtm-badge"
                                  : "gtm-badge subtle"
                              }
                            >
                              {a.status}
                            </span>
                          </td>
                          <td>
                            <span
                              className={
                                a.liveConsent.status === "granted"
                                  ? "gtm-badge"
                                  : "gtm-badge subtle"
                              }
                            >
                              {consentStatusLabel(a.liveConsent.status)}
                            </span>
                          </td>
                          <td>v{a.version}</td>
                          <td>
                            <button
                              type="button"
                              aria-pressed={activeAsset?.id === a.id}
                              onClick={() => {
                                setSelectedAssetId(a.id);
                                setExportPreview(null);
                              }}
                            >
                              {activeAsset?.id === a.id ? "Editing" : "Open"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {activeAsset ? (
                <div className="panel">
                  <div
                    className="row"
                    style={{ justifyContent: "space-between" }}
                  >
                    <div>
                      <h3>
                        {activeAsset.title}{" "}
                        <span className="muted">
                          (v{activeAsset.version} · hash{" "}
                          {activeAsset.contentHash.slice(0, 10)})
                        </span>
                      </h3>
                      <p className="muted">
                        Format: {PROOF_ASSET_LABELS[activeAsset.assetType]} ·
                        Generation: {activeAsset.generationMode}
                        {activeAsset.generationModel
                          ? ` (${activeAsset.generationModel})`
                          : ""}
                      </p>
                    </div>
                    <div className="row">
                      <span
                        className={
                          activeAsset.staffApprovalCurrent
                            ? "gtm-badge"
                            : "gtm-badge subtle"
                        }
                      >
                        {activeAsset.staffApprovalCurrent
                          ? `Staff approved (${activeAsset.staffApprovedBy})`
                          : "Needs staff review"}
                      </span>
                      <span
                        className={
                          activeAsset.liveConsent.status === "granted"
                            ? "gtm-badge"
                            : "gtm-badge subtle"
                        }
                      >
                        {consentStatusLabel(activeAsset.liveConsent.status)}
                      </span>
                    </div>
                  </div>

                  {/* Live Consent Warning / Provenance Banner */}
                  {activeAsset.liveConsent.status === "staff_bypass_blocked" ||
                  activeAsset.liveConsent.status === "revoked" ||
                  activeAsset.liveConsent.status ===
                    "invalidated_by_revision" ? (
                    <div
                      role="alert"
                      className="gtm-alert"
                      style={{ marginTop: "0.75rem" }}
                    >
                      {activeAsset.liveConsent.reason}
                    </div>
                  ) : (
                    <div
                      className="gtm-notice"
                      style={{ marginTop: "0.75rem" }}
                    >
                      <strong>Consent status:</strong>{" "}
                      {activeAsset.liveConsent.reason}
                    </div>
                  )}

                  {/* Governance Controls: Review -> Consent -> Publish & Export -> Revoke */}
                  <div
                    style={{
                      display: "grid",
                      gap: "0.75rem",
                      marginTop: "0.85rem",
                    }}
                  >
                    {/* Step 1: Human Staff Approval */}
                    <div className="row">
                      <label style={{ flex: "1 1 240px" }}>
                        Staff review note
                        <input
                          type="text"
                          value={reviewNote}
                          onChange={(e) => setReviewNote(e.target.value)}
                          placeholder="Verified metrics and client-safe wording"
                        />
                      </label>
                      <button
                        type="button"
                        className={
                          !activeAsset.staffApprovalCurrent ? "primary" : ""
                        }
                        disabled={busy}
                        onClick={handleApproveAsset}
                      >
                        {activeAsset.staffApprovalCurrent
                          ? `Re-confirm Staff Review (v${activeAsset.version})`
                          : `1. Approve Staff Review (v${activeAsset.version})`}
                      </button>
                      <button
                        type="button"
                        className={
                          activeAsset.staffApprovalCurrent &&
                          activeAsset.liveConsent.valid &&
                          activeAsset.status !== "published"
                            ? "primary"
                            : ""
                        }
                        disabled={
                          busy ||
                          !activeAsset.staffApprovalCurrent ||
                          !activeAsset.liveConsent.valid
                        }
                        onClick={handlePublishAsset}
                      >
                        {activeAsset.status === "published"
                          ? "Re-sync Published Provenance"
                          : "3. Publish Consented Asset"}
                      </button>
                    </div>

                    {/* Step 2A: Portal Client Consent Request */}
                    <details>
                      <summary>
                        2A. Request client consent via portal approval
                      </summary>
                      <form
                        onSubmit={handleRequestConsent}
                        style={{ display: "grid", gap: "0.7rem" }}
                      >
                        <p className="muted">
                          Creates a client-facing approval in the invite-only
                          portal bound to exact hash{" "}
                          <code>{activeAsset.contentHash.slice(0, 12)}</code>.
                          Only an actual client decision in the portal grants
                          consent.
                        </p>
                        <div className="fields">
                          <label>
                            Client request note
                            <input
                              type="text"
                              required
                              value={consentNote}
                              onChange={(e) => setConsentNote(e.target.value)}
                            />
                          </label>
                          <label>
                            Target response date
                            <input
                              type="date"
                              value={consentDue}
                              onChange={(e) => setConsentDue(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="row">
                          <label className="row" style={{ gap: "0.3rem" }}>
                            <input
                              type="checkbox"
                              checked={consentScope.allowName}
                              onChange={(e) =>
                                setConsentScope((s) => ({
                                  ...s,
                                  allowName: e.target.checked,
                                }))
                              }
                            />
                            Permit company name
                          </label>
                          <label className="row" style={{ gap: "0.3rem" }}>
                            <input
                              type="checkbox"
                              checked={consentScope.allowMetrics}
                              onChange={(e) =>
                                setConsentScope((s) => ({
                                  ...s,
                                  allowMetrics: e.target.checked,
                                }))
                              }
                            />
                            Permit verified metrics
                          </label>
                          <label className="row" style={{ gap: "0.3rem" }}>
                            <input
                              type="checkbox"
                              checked={consentScope.allowQuote}
                              onChange={(e) =>
                                setConsentScope((s) => ({
                                  ...s,
                                  allowQuote: e.target.checked,
                                }))
                              }
                            />
                            Permit quote attribution
                          </label>
                          <label className="row" style={{ gap: "0.3rem" }}>
                            <input
                              type="checkbox"
                              checked={consentScope.allowExternalPublish}
                              onChange={(e) =>
                                setConsentScope((s) => ({
                                  ...s,
                                  allowExternalPublish: e.target.checked,
                                }))
                              }
                            />
                            Permit external publish / export
                          </label>
                          <label className="row" style={{ gap: "0.3rem" }}>
                            <input
                              type="checkbox"
                              checked={consentTask}
                              onChange={(e) => setConsentTask(e.target.checked)}
                            />
                            Create staff tracking task
                          </label>
                        </div>
                        <div className="row">
                          <button
                            type="submit"
                            className="primary"
                            disabled={busy || !activeAsset.staffApprovalCurrent}
                          >
                            Send Portal Consent Request
                          </button>
                          <button type="button" onClick={() => go("delivery")}>
                            Open Delivery / Portal Invites
                          </button>
                        </div>
                      </form>
                    </details>

                    {/* Step 2B: Admin-Only Externally Documented Consent Attestation */}
                    {role === "admin" ? (
                      <details>
                        <summary>
                          2B. Admin attestation: record externally documented
                          client consent
                        </summary>
                        <form
                          onSubmit={handleRecordExternalConsent}
                          style={{ display: "grid", gap: "0.7rem" }}
                        >
                          <p className="muted">
                            Admin only. Use when the client provided written
                            approval outside the portal (e.g., signed PDF,
                            confirmed email, MSA publicity clause). Bound to
                            exact version hash{" "}
                            <code>{activeAsset.contentHash.slice(0, 12)}</code>.
                          </p>
                          <div className="fields">
                            <label>
                              Client signatory name
                              <input
                                type="text"
                                required
                                value={extConsenterName}
                                onChange={(e) =>
                                  setExtConsenterName(e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Signatory title / role
                              <input
                                type="text"
                                required
                                value={extConsenterTitle}
                                onChange={(e) =>
                                  setExtConsenterTitle(e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Signatory email (optional)
                              <input
                                type="email"
                                value={extConsenterEmail}
                                onChange={(e) =>
                                  setExtConsenterEmail(e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Evidence type
                              <select
                                value={extEvidenceType}
                                onChange={(e) =>
                                  setExtEvidenceType(
                                    e.target
                                      .value as ExternalConsentEvidenceType,
                                  )
                                }
                              >
                                {EXTERNAL_CONSENT_EVIDENCE_TYPES.map((et) => (
                                  <option key={et} value={et}>
                                    {EVIDENCE_TYPE_LABELS[et]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Document / email / call reference
                              <input
                                type="text"
                                required
                                value={extEvidenceRef}
                                onChange={(e) =>
                                  setExtEvidenceRef(e.target.value)
                                }
                                placeholder="e.g. Signed email from VP Sales on 2026-12-10, msg-id #..."
                              />
                            </label>
                            <label>
                              Consent date
                              <input
                                type="date"
                                required
                                value={extConsentDate}
                                onChange={(e) =>
                                  setExtConsentDate(e.target.value)
                                }
                              />
                            </label>
                          </div>
                          <label>
                            Attestation notes
                            <input
                              type="text"
                              value={extNote}
                              onChange={(e) => setExtNote(e.target.value)}
                              placeholder="Any conditions or channel limits noted by client"
                            />
                          </label>
                          <label className="row" style={{ gap: "0.4rem" }}>
                            <input
                              type="checkbox"
                              checked={extAttested}
                              onChange={(e) => setExtAttested(e.target.checked)}
                            />
                            I attest that the client explicitly consented to
                            this exact asset version via the documented external
                            evidence above.
                          </label>
                          <div className="row">
                            <button
                              type="submit"
                              className="primary"
                              disabled={
                                busy || !activeAsset.staffApprovalCurrent
                              }
                            >
                              Record Admin-Attested Consent
                            </button>
                          </div>
                        </form>
                      </details>
                    ) : null}

                    {/* Export & Controlled Sharing */}
                    <div className="row">
                      <button
                        type="button"
                        disabled={
                          busy ||
                          activeAsset.status !== "published" ||
                          !activeAsset.liveConsent.valid
                        }
                        onClick={() => handleExportAsset("markdown")}
                      >
                        Export Markdown
                      </button>
                      <button
                        type="button"
                        disabled={
                          busy ||
                          activeAsset.status !== "published" ||
                          !activeAsset.liveConsent.valid
                        }
                        onClick={() => handleExportAsset("social_copy")}
                      >
                        Export Plain / Social Copy
                      </button>
                      {activeAsset.assetType === "slide_deck" ||
                      activeAsset.slides.length > 0 ? (
                        <>
                          <button
                            type="button"
                            disabled={
                              busy ||
                              activeAsset.status !== "published" ||
                              !activeAsset.liveConsent.valid
                            }
                            onClick={() => handleExportAsset("slides_html")}
                          >
                            Export Printable Slide Deck (HTML)
                          </button>
                          <button
                            type="button"
                            disabled={
                              busy ||
                              activeAsset.status !== "published" ||
                              !activeAsset.liveConsent.valid
                            }
                            onClick={() => handleExportAsset("slides_json")}
                          >
                            Export Slides JSON
                          </button>
                        </>
                      ) : null}
                      {activeAsset.status !== "published" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            execAction(
                              "delete_asset",
                              { id: activeAsset.id },
                              "Draft deleted.",
                            )
                          }
                        >
                          Delete Draft
                        </button>
                      ) : null}
                    </div>

                    {exportPreview ? (
                      <details open>
                        <summary>
                          Exported preview: {exportPreview.filename}
                        </summary>
                        <pre
                          style={{
                            whiteSpace: "pre-wrap",
                            fontSize: "0.78rem",
                            maxHeight: "260px",
                            overflowY: "auto",
                          }}
                        >
                          {exportPreview.content}
                        </pre>
                      </details>
                    ) : null}

                    {/* Revoke Consent */}
                    {activeAsset.status === "published" ||
                    activeAsset.liveConsent.valid ||
                    activeAsset.consentApprovalId ? (
                      <details>
                        <summary>Revoke client consent &amp; unpublish</summary>
                        <form
                          onSubmit={handleRevokeConsent}
                          style={{ display: "grid", gap: "0.65rem" }}
                        >
                          <p className="muted">
                            Immediately reverts asset to draft, clears approved
                            version hash, invalidates the linked portal approval
                            (so buyer rooms omit it live), and opens a takedown
                            verification task.
                          </p>
                          <label>
                            Revocation reason
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={revokeReason}
                              onChange={(e) => setRevokeReason(e.target.value)}
                              placeholder="e.g. Client requested withdrawal after leadership change"
                            />
                          </label>
                          <div className="row">
                            <button type="submit" disabled={busy}>
                              Revoke Consent Now
                            </button>
                          </div>
                        </form>
                      </details>
                    ) : null}
                  </div>

                  {/* Asset Editor */}
                  <form
                    onSubmit={handleSaveAssetEdit}
                    style={{
                      display: "grid",
                      gap: "0.75rem",
                      marginTop: "1rem",
                      paddingTop: "1rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <div className="fields">
                      <label>
                        Asset title
                        <input
                          type="text"
                          required
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                        />
                      </label>
                      <label>
                        Public URL (optional, HTTPS)
                        <input
                          type="url"
                          value={editUrl}
                          onChange={(e) => setEditUrl(e.target.value)}
                          placeholder="https://..."
                        />
                      </label>
                      <label>
                        Anonymized descriptor
                        <input
                          type="text"
                          value={editAudienceLabel}
                          onChange={(e) => setEditAudienceLabel(e.target.value)}
                        />
                      </label>
                    </div>
                    <label className="row" style={{ gap: "0.35rem" }}>
                      <input
                        type="checkbox"
                        checked={editAnonymize}
                        onChange={(e) => setEditAnonymize(e.target.checked)}
                      />
                      Anonymize client name in published output
                    </label>
                    <label>
                      Client-safe copy (Markdown)
                      <textarea
                        rows={11}
                        required
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                      />
                    </label>
                    <label>
                      Optional client quote / testimonial
                      <textarea
                        rows={2}
                        value={editQuote}
                        onChange={(e) => setEditQuote(e.target.value)}
                        placeholder="Requires quote attribution permission in client consent scope"
                      />
                    </label>
                    <div className="row">
                      <button type="submit" className="primary" disabled={busy}>
                        Save Changes
                      </button>
                      <span className="muted">
                        Editing an approved or published asset increments its
                        version and invalidates prior consent.
                      </span>
                    </div>
                  </form>

                  {/* Structured Slide Preview */}
                  {activeAsset.slides.length > 0 ? (
                    <details style={{ marginTop: "0.85rem" }} open>
                      <summary>
                        Slide-Ready Presentation ({activeAsset.slides.length}{" "}
                        slides)
                      </summary>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                          gap: "0.75rem",
                        }}
                      >
                        {activeAsset.slides.map((s) => (
                          <div
                            key={s.slideNumber}
                            style={{
                              border: "1px solid var(--border)",
                              borderRadius: "10px",
                              padding: "0.75rem",
                              background: "var(--surface)",
                            }}
                          >
                            <div className="muted">
                              Slide {s.slideNumber} · {s.title}
                            </div>
                            <strong>{s.headline}</strong>
                            {s.metricCallout ? (
                              <div style={{ margin: "0.35rem 0" }}>
                                <span className="gtm-badge">
                                  {s.metricCallout}
                                </span>
                              </div>
                            ) : null}
                            <ul
                              style={{
                                margin: "0.4rem 0",
                                paddingLeft: "1.1rem",
                                fontSize: "0.78rem",
                              }}
                            >
                              {s.bullets.map((b, i) => (
                                <li key={i}>{b}</li>
                              ))}
                            </ul>
                            {s.evidenceIds.length > 0 ? (
                              <div className="muted">
                                Evidence: {s.evidenceIds.join(", ")}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}

                  {/* Linked Evidence & Consent History */}
                  <details style={{ marginTop: "0.85rem" }}>
                    <summary>
                      Linked Evidence ({activeAsset.evidence.length}) &amp;
                      Consent Provenance History (
                      {activeAsset.consentHistory.length})
                    </summary>
                    {activeAsset.evidence.length > 0 ? (
                      <div className="gtm-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Date</th>
                              <th>Source</th>
                              <th>Evidence</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeAsset.evidence.map((ev) => (
                              <tr key={ev.id}>
                                <td>
                                  <strong>{ev.id}</strong>
                                </td>
                                <td>{ev.date || "—"}</td>
                                <td>{ev.sourceKind}</td>
                                <td>
                                  {ev.label}
                                  <div className="muted">{ev.detail}</div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="muted">No evidence records linked.</p>
                    )}

                    {activeAsset.consentHistory.length > 0 ? (
                      <div
                        className="gtm-table-wrap"
                        style={{ marginTop: "0.75rem" }}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th>At</th>
                              <th>Event</th>
                              <th>Actor</th>
                              <th>Version</th>
                              <th>Detail</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeAsset.consentHistory.map((h, idx) => (
                              <tr key={`${h.at}-${idx}`}>
                                <td>{h.at.slice(0, 16).replace("T", " ")}</td>
                                <td>
                                  <span className="gtm-badge subtle">
                                    {h.event}
                                  </span>
                                </td>
                                <td>{h.by}</td>
                                <td>v{h.version}</td>
                                <td className="muted">{h.detail}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </details>
                </div>
              ) : null}
            </>
          )}
        </>
      ) : null}

      {/* ==================================================================== */}
      {/* TAB 3: SCOPED PUBLISHED & CONSENTED PORTFOLIO                        */}
      {/* ==================================================================== */}
      {tab === "portfolio" ? (
        <div className="panel">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h3>Consented Proof Portfolio</h3>
              <p className="muted">
                {role === "admin"
                  ? "Shows only published assets with active, non-revoked client consent across the agency."
                  : "Shows only published, live-consented assets across engagements assigned to you."}
              </p>
            </div>
            <div className="row">
              <button
                type="button"
                disabled={busy || summary.portfolio.length === 0}
                onClick={() =>
                  handleExportCollection("export_portfolio", "markdown")
                }
              >
                Export Portfolio (MD)
              </button>
              <button
                type="button"
                disabled={busy || summary.portfolio.length === 0}
                onClick={() =>
                  handleExportCollection("export_portfolio", "json")
                }
              >
                Export JSON
              </button>
              <button type="button" onClick={() => go("rooms")}>
                Add to Buyer Room
              </button>
            </div>
          </div>

          {summary.portfolio.length === 0 ? (
            <p className="muted" style={{ marginTop: "0.75rem" }}>
              No published, client-consented assets are currently available in
              your authorized portfolio. Drafts, unconsented assets, and revoked
              items are automatically excluded.
            </p>
          ) : (
            <div
              style={{
                display: "grid",
                gap: "0.75rem",
                marginTop: "0.85rem",
              }}
            >
              {summary.portfolio.map((card) => (
                <div
                  key={`${card.clientId}-${card.id}`}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "12px",
                    padding: "0.9rem",
                  }}
                >
                  <div
                    className="row"
                    style={{ justifyContent: "space-between" }}
                  >
                    <strong>{card.title}</strong>
                    <div className="row">
                      <span className="gtm-badge">
                        {PROOF_ASSET_LABELS[card.assetType]}
                      </span>
                      <span className="gtm-badge subtle">
                        {card.anonymizeClient
                          ? `Anonymized: ${card.clientLabel}`
                          : card.clientLabel}
                      </span>
                      <span className="gtm-badge subtle">
                        {card.consentMethod === "portal_client"
                          ? "Portal consent"
                          : "Admin-attested consent"}
                      </span>
                    </div>
                  </div>
                  <p className="muted" style={{ margin: "0.45rem 0" }}>
                    {card.summary}
                  </p>
                  {card.quote ? (
                    <blockquote
                      style={{
                        margin: "0.4rem 0",
                        paddingLeft: "0.75rem",
                        borderLeft: "2px solid var(--accent)",
                        fontStyle: "italic",
                      }}
                    >
                      &ldquo;{card.quote}&rdquo;
                    </blockquote>
                  ) : null}
                  <div className="row muted">
                    <span>Published {card.publishedAt.slice(0, 10)}</span>
                    <span>v{card.version}</span>
                    {card.url ? (
                      <a href={card.url} target="_blank" rel="noreferrer">
                        Public link
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ==================================================================== */}
      {/* TAB 4: ANONYMIZED BENCHMARKS WITH AGGREGATION THRESHOLD (>= 3)       */}
      {/* ==================================================================== */}
      {tab === "benchmarks" ? (
        <div className="panel">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h3>Anonymized Benchmarks</h3>
              <p className="muted">{summary.benchmarks.scopeNote}</p>
            </div>
            <div className="row">
              <span className="gtm-badge subtle">
                Cohort: {summary.benchmarks.eligibleCohortCount} / min{" "}
                {summary.benchmarks.minCohortThreshold}
              </span>
              <button
                type="button"
                disabled={busy || summary.benchmarks.suppressed}
                onClick={() =>
                  handleExportCollection("export_benchmarks", "markdown")
                }
              >
                Export Benchmarks (MD)
              </button>
              <button
                type="button"
                disabled={busy || summary.benchmarks.suppressed}
                onClick={() =>
                  handleExportCollection("export_benchmarks", "json")
                }
              >
                Export JSON
              </button>
            </div>
          </div>

          {summary.benchmarks.suppressed ? (
            <div className="gtm-notice" style={{ marginTop: "0.85rem" }}>
              <strong>Benchmarks suppressed (privacy threshold):</strong>{" "}
              {summary.benchmarks.suppressionReason}
            </div>
          ) : (
            <>
              <div className="gtm-table-wrap" style={{ marginTop: "0.85rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th>Sample Size</th>
                      <th>Median</th>
                      <th>Mean</th>
                      <th>Governance Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.benchmarks.metrics.map((m) => (
                      <tr key={m.key}>
                        <td>
                          <strong>{m.label}</strong>
                        </td>
                        <td>{m.sampleSize}</td>
                        <td>
                          {m.suppressed
                            ? "Suppressed"
                            : `${m.median} ${m.unit}`}
                        </td>
                        <td>
                          {m.suppressed ? "Suppressed" : `${m.mean} ${m.unit}`}
                        </td>
                        <td className="muted">{m.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {summary.benchmarks.industryCohorts.length > 0 ? (
                <div
                  style={{ marginTop: "1rem", display: "grid", gap: "0.75rem" }}
                >
                  <h3>
                    Industry Cohorts (Threshold ≥{" "}
                    {summary.benchmarks.minCohortThreshold})
                  </h3>
                  {summary.benchmarks.industryCohorts.map((bucket) => (
                    <details key={bucket.industry}>
                      <summary>
                        {bucket.industry} ({bucket.cohortCount} engagements)
                      </summary>
                      <div className="gtm-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Metric</th>
                              <th>Sample</th>
                              <th>Median</th>
                              <th>Mean</th>
                            </tr>
                          </thead>
                          <tbody>
                            {bucket.metrics.map((m) => (
                              <tr key={m.key}>
                                <td>{m.label}</td>
                                <td>{m.sampleSize}</td>
                                <td>
                                  {m.suppressed
                                    ? "Suppressed"
                                    : `${m.median} ${m.unit}`}
                                </td>
                                <td>
                                  {m.suppressed
                                    ? "Suppressed"
                                    : `${m.mean} ${m.unit}`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* ==================================================================== */}
      {/* TAB 5: REFERRAL PARTNER PIPELINE & LINKED WORKFLOWS                  */}
      {/* ==================================================================== */}
      {tab === "referrals" ? (
        <>
          <div className="panel">
            <div className="fields">
              <div>
                <span className="muted">Referral Partners</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.referralStats.totalPartners}
                </div>
              </div>
              <div>
                <span className="muted">Active / Converting</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.referralStats.activePartners}
                </div>
              </div>
              <div>
                <span className="muted">Warm Intros Made</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.referralStats.warmIntrosMade}
                </div>
              </div>
              <div>
                <span className="muted">Converted Deals</span>
                <div style={{ fontSize: "1.15rem", fontWeight: 650 }}>
                  {summary.referralStats.convertedDeals}
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <details
              open={
                Boolean(editingPartnerId) ||
                summary.referralPartners.length === 0
              }
            >
              <summary>
                {editingPartnerId
                  ? "Edit referral partner"
                  : "Add referral partner to pipeline"}
              </summary>
              <form
                onSubmit={handleSavePartner}
                style={{ display: "grid", gap: "0.75rem" }}
              >
                <div className="fields">
                  <label>
                    Partner / Champion name
                    <input
                      type="text"
                      required
                      value={partnerName}
                      onChange={(e) => setPartnerName(e.target.value)}
                    />
                  </label>
                  <label>
                    Company
                    <input
                      type="text"
                      required
                      value={partnerCompany}
                      onChange={(e) => setPartnerCompany(e.target.value)}
                    />
                  </label>
                  <label>
                    Role / Title
                    <input
                      type="text"
                      value={partnerRole}
                      onChange={(e) => setPartnerRole(e.target.value)}
                    />
                  </label>
                  <label>
                    Email (optional)
                    <input
                      type="email"
                      value={partnerEmail}
                      onChange={(e) => setPartnerEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    Relationship type
                    <select
                      value={partnerRel}
                      onChange={(e) =>
                        setPartnerRel(e.target.value as ReferralRelationship)
                      }
                    >
                      {REFERRAL_RELATIONSHIPS.map((r) => (
                        <option key={r} value={r}>
                          {RELATIONSHIP_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Pipeline stage
                    <select
                      value={partnerStatus}
                      onChange={(e) =>
                        setPartnerStatus(e.target.value as ReferralStatus)
                      }
                    >
                      {REFERRAL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {REFERRAL_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Warm intros made
                    <input
                      type="number"
                      min={0}
                      value={partnerWarmIntros}
                      onChange={(e) => setPartnerWarmIntros(e.target.value)}
                    />
                  </label>
                  <label>
                    Qualified intros
                    <input
                      type="number"
                      min={0}
                      value={partnerQualifiedIntros}
                      onChange={(e) =>
                        setPartnerQualifiedIntros(e.target.value)
                      }
                    />
                  </label>
                  <label>
                    Converted deals
                    <input
                      type="number"
                      min={0}
                      value={partnerConvertedDeals}
                      onChange={(e) => setPartnerConvertedDeals(e.target.value)}
                    />
                  </label>
                  <label>
                    Linked referral ask draft
                    <select
                      value={partnerDraftId}
                      onChange={(e) => setPartnerDraftId(e.target.value)}
                    >
                      <option value="">None</option>
                      {referralDraftOptions.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title} ({d.status})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Next follow-up action
                    <input
                      type="text"
                      value={partnerNextStep}
                      onChange={(e) => setPartnerNextStep(e.target.value)}
                      placeholder="e.g. Share two-line referral blurb after QBR"
                    />
                  </label>
                  <label>
                    Follow-up due date
                    <input
                      type="date"
                      value={partnerDue}
                      onChange={(e) => setPartnerDue(e.target.value)}
                    />
                  </label>
                </div>
                <div className="fields">
                  <label>
                    Partnership / reciprocity note (non-privileged)
                    <input
                      type="text"
                      value={partnerTerms}
                      onChange={(e) => setPartnerTerms(e.target.value)}
                      placeholder="e.g. Mutual warm intro exchange / advisory circle"
                    />
                  </label>
                  <label>
                    Notes
                    <input
                      type="text"
                      value={partnerNotes}
                      onChange={(e) => setPartnerNotes(e.target.value)}
                    />
                  </label>
                </div>
                <div className="row">
                  <label className="row" style={{ gap: "0.35rem" }}>
                    <input
                      type="checkbox"
                      checked={partnerCreateTask}
                      onChange={(e) => setPartnerCreateTask(e.target.checked)}
                    />
                    Create staff follow-up task
                  </label>
                  <button type="submit" className="primary" disabled={busy}>
                    {editingPartnerId ? "Update Partner" : "Save Partner"}
                  </button>
                  {editingPartnerId ? (
                    <button type="button" onClick={resetPartnerForm}>
                      Cancel Edit
                    </button>
                  ) : null}
                </div>
              </form>
            </details>

            {summary.referralPartners.length > 0 ? (
              <div className="gtm-table-wrap" style={{ marginTop: "0.85rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Partner</th>
                      <th>Relationship</th>
                      <th>Stage</th>
                      <th>Intros / Qualified / Won</th>
                      <th>Next Step</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.referralPartners.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.partnerName}</strong>
                          <div className="muted">
                            {p.company}
                            {p.role ? ` · ${p.role}` : ""}
                          </div>
                        </td>
                        <td>{RELATIONSHIP_LABELS[p.relationshipType]}</td>
                        <td>
                          <span className="gtm-badge subtle">
                            {REFERRAL_STATUS_LABELS[p.status]}
                          </span>
                        </td>
                        <td>
                          {p.warmIntrosMade} / {p.qualifiedIntros} /{" "}
                          {p.convertedDeals}
                        </td>
                        <td>
                          {p.nextStep || "—"}
                          {p.due ? (
                            <div className="muted">Due {p.due}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="row">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => loadPartnerIntoForm(p)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                execAction(
                                  "delete_referral_partner",
                                  { id: p.id },
                                  "Referral partner removed.",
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
            ) : null}
          </div>

          {summary.linkedTasks.length > 0 ||
          summary.linkedApprovals.length > 0 ? (
            <div className="panel">
              <h3>Linked Proof Tasks &amp; Portal Consent Approvals</h3>
              <div className="fields" style={{ marginTop: "0.65rem" }}>
                <div>
                  <span className="muted">
                    Proof tasks ({summary.linkedTasks.length})
                  </span>
                  {summary.linkedTasks.length === 0 ? (
                    <p className="muted">No proof tasks open.</p>
                  ) : (
                    <ul style={{ paddingLeft: "1.1rem", margin: "0.4rem 0" }}>
                      {summary.linkedTasks.slice(0, 8).map((t) => (
                        <li key={t.id}>
                          <strong>{t.title}</strong> ({t.status}
                          {t.due ? ` · due ${t.due}` : ""})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <span className="muted">
                    Client portal consent requests (
                    {summary.linkedApprovals.length})
                  </span>
                  {summary.linkedApprovals.length === 0 ? (
                    <p className="muted">No portal consent requests yet.</p>
                  ) : (
                    <ul style={{ paddingLeft: "1.1rem", margin: "0.4rem 0" }}>
                      {summary.linkedApprovals.slice(0, 8).map((a) => (
                        <li key={a.id}>
                          <strong>{a.title}</strong> ({a.status}
                          {a.decidedBy ? ` · by ${a.decidedBy}` : ""})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
