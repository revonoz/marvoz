"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type {
  CollabType,
  ComplementaryPartnerType,
  ExpansionType,
  IntroPath,
  MultiClientCollabRecord,
  PermissionStatus,
  RelationshipCategory,
  RelationshipContactType,
  RelationshipEdgeRelation,
  RelationshipEventStatus,
  RelationshipsSummaryPayload,
  SupplierRole,
} from "@/lib/gtm/relationships";

type TabKey =
  | "overview"
  | "graph"
  | "champions"
  | "ecosystem"
  | "lifecycle"
  | "collab";

type HandoffMode = "target" | "task" | "draft" | "deal" | null;

const CATEGORY_LABELS: Record<RelationshipCategory, string> = {
  warm_intro: "Warm Intro",
  champion_migration: "Champion Move",
  retention_risk: "Retention Risk",
  complementary_partner: "Partner",
  supplier_ecosystem: "Supplier",
  lost_deal_reopen: "Lost-Deal Reopen",
  customer_expansion: "Customer Expansion",
  multi_client_collab: "Multi-Client Collab",
};

const PERMISSION_OPTIONS: Array<{ value: PermissionStatus; label: string }> = [
  { value: "unknown", label: "Unknown" },
  { value: "requested", label: "Requested" },
  { value: "authorized", label: "Authorized" },
  { value: "declined", label: "Declined" },
  { value: "withdrawn", label: "Withdrawn" },
];

const CONTACT_TYPE_OPTIONS: Array<{
  value: RelationshipContactType;
  label: string;
}> = [
  { value: "connector", label: "Connector" },
  { value: "champion", label: "Champion" },
  { value: "customer", label: "Customer" },
  { value: "advisor", label: "Advisor" },
  { value: "partner", label: "Partner" },
  { value: "supplier", label: "Supplier" },
  { value: "buyer", label: "Buyer" },
];

const EDGE_RELATION_OPTIONS: Array<{
  value: RelationshipEdgeRelation;
  label: string;
}> = [
  { value: "knows", label: "Knows" },
  { value: "worked_with", label: "Worked with" },
  { value: "former_colleague", label: "Former colleague" },
  { value: "champion_at", label: "Champion at" },
  { value: "customer_of", label: "Customer of" },
  { value: "advises", label: "Advises" },
  { value: "partners_with", label: "Partners with" },
  { value: "supplies", label: "Supplies" },
  { value: "referred_by", label: "Referred by" },
];

const PARTNER_TYPE_OPTIONS: Array<{
  value: ComplementaryPartnerType;
  label: string;
}> = [
  { value: "system_integrator", label: "System Integrator" },
  { value: "agency", label: "Complementary Agency" },
  { value: "oem", label: "OEM" },
  { value: "technology", label: "Technology Partner" },
  { value: "distributor", label: "Distributor" },
  { value: "consultant", label: "Advisory / Consultant" },
];

const SUPPLIER_ROLE_OPTIONS: Array<{ value: SupplierRole; label: string }> = [
  { value: "upstream_supplier", label: "Upstream Supplier" },
  { value: "subcontractor", label: "Subcontractor" },
  { value: "component_vendor", label: "Component Vendor" },
  { value: "logistics_partner", label: "Logistics Partner" },
  { value: "certification_body", label: "Certification Body" },
  { value: "channel_enabler", label: "Channel Enabler" },
];

const EXPANSION_TYPE_OPTIONS: Array<{ value: ExpansionType; label: string }> = [
  { value: "upsell_scope", label: "Scope Upsell" },
  { value: "new_business_unit", label: "New Business Unit" },
  { value: "new_geography", label: "New Geography / Plant" },
  { value: "cross_sell_product", label: "Cross-Sell Offering" },
  { value: "renewal_expansion", label: "Renewal Expansion" },
  { value: "referral_from_customer", label: "Customer Referral" },
];

const COLLAB_TYPE_OPTIONS: Array<{ value: CollabType; label: string }> = [
  { value: "co_sell", label: "Co-sell" },
  { value: "referral_swap", label: "Mutual Referral" },
  { value: "joint_solution", label: "Joint Solution" },
  { value: "shared_channel", label: "Shared Channel" },
  { value: "bundle", label: "Bundled Offering" },
];

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function strArr(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
}

function formatShortDate(iso: string): string {
  if (!iso) return "Not yet";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function permissionBadgeStyle(status: string): string {
  if (status === "authorized" || status === "consented" || status === "approved") {
    return "border-[#6E9B87] bg-[#E3F1EA] text-[#143D32]";
  }
  if (status === "declined" || status === "withdrawn" || status === "revoked" || status === "rejected") {
    return "border-[#E2A59B] bg-[#FDECEA] text-[#8C2D19]";
  }
  if (status === "requested" || status === "pending" || status === "awaiting_consent" || status === "awaiting_admin_review") {
    return "border-[#E0B973] bg-[#FEF5E7] text-[#8A5300]";
  }
  return "";
}

export default function RelationshipsPanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const [tab, setTab] = useState<TabKey>("overview");
  const [summary, setSummary] = useState<RelationshipsSummaryPayload | null>(null);
  const [localError, setLocalError] = useState("");
  const [notice, setNotice] = useState("");
  const loadedClientRef = useRef("");

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("active");

  // Path discovery state
  const [pathTargetId, setPathTargetId] = useState("");
  const [pathAuthorizedOnly, setPathAuthorizedOnly] = useState(false);
  const [discoveredPaths, setDiscoveredPaths] = useState<IntroPath[]>([]);

  // Contact form state
  const [contactName, setContactName] = useState("");
  const [contactOrg, setContactOrg] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactPrevOrg, setContactPrevOrg] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactType, setContactType] =
    useState<RelationshipContactType>("connector");
  const [contactTargetId, setContactTargetId] = useState("");
  const [contactPerm, setContactPerm] = useState<PermissionStatus>("unknown");
  const [contactPermEvidence, setContactPermEvidence] = useState("");
  const [contactEvidence, setContactEvidence] = useState("");

  // Inline permission editor state keyed by `${kind}:${id}`
  const [permDrafts, setPermDrafts] = useState<
    Record<string, { status: PermissionStatus; evidence: string }>
  >({});

  // Edge form state
  const [edgeFromId, setEdgeFromId] = useState("");
  const [edgeToId, setEdgeToId] = useState("");
  const [edgeRelation, setEdgeRelation] =
    useState<RelationshipEdgeRelation>("knows");
  const [edgeStrength, setEdgeStrength] = useState<1 | 2 | 3>(2);
  const [edgePerm, setEdgePerm] = useState<PermissionStatus>("unknown");
  const [edgePermEvidence, setEdgePermEvidence] = useState("");
  const [edgeEvidence, setEdgeEvidence] = useState("");

  // Champion migration form state
  const [migContactRef, setMigContactRef] = useState("");
  const [migName, setMigName] = useState("");
  const [migEmail, setMigEmail] = useState("");
  const [migPrevOrg, setMigPrevOrg] = useState("");
  const [migPrevTargetId, setMigPrevTargetId] = useState("");
  const [migNewOrg, setMigNewOrg] = useState("");
  const [migNewWebsite, setMigNewWebsite] = useState("");
  const [migNewRole, setMigNewRole] = useState("");
  const [migDate, setMigDate] = useState("");
  const [migEvidence, setMigEvidence] = useState("");

  // Partner form state
  const [partnerOrg, setPartnerOrg] = useState("");
  const [partnerWebsite, setPartnerWebsite] = useState("");
  const [partnerType, setPartnerType] =
    useState<ComplementaryPartnerType>("system_integrator");
  const [partnerSharedIcp, setPartnerSharedIcp] = useState("");
  const [partnerOffer, setPartnerOffer] = useState("");
  const [partnerValue, setPartnerValue] = useState("");
  const [partnerContact, setPartnerContact] = useState("");
  const [partnerEmail, setPartnerEmail] = useState("");
  const [partnerPerm, setPartnerPerm] = useState<PermissionStatus>("unknown");
  const [partnerPermEvidence, setPartnerPermEvidence] = useState("");
  const [partnerEvidence, setPartnerEvidence] = useState("");

  // Supplier form state
  const [supOrg, setSupOrg] = useState("");
  const [supWebsite, setSupWebsite] = useState("");
  const [supRole, setSupRole] = useState<SupplierRole>("upstream_supplier");
  const [supLinkedTargetId, setSupLinkedTargetId] = useState("");
  const [supOpportunity, setSupOpportunity] = useState("");
  const [supPerm, setSupPerm] = useState<PermissionStatus>("unknown");
  const [supPermEvidence, setSupPermEvidence] = useState("");
  const [supEvidence, setSupEvidence] = useState("");
  const [supAddGraph, setSupAddGraph] = useState(true);

  // Lost deal monitor form state
  const [lostDealId, setLostDealId] = useState("");
  const [lostCircumstance, setLostCircumstance] = useState("");
  const [lostEvidence, setLostEvidence] = useState("");

  // Customer expansion form state
  const [expTargetId, setExpTargetId] = useState("");
  const [expType, setExpType] = useState<ExpansionType>("upsell_scope");
  const [expSummary, setExpSummary] = useState("");
  const [expValue, setExpValue] = useState("");
  const [expEvidence, setExpEvidence] = useState("");

  // Multi-client collab propose state
  const [collabTitle, setCollabTitle] = useState("");
  const [collabType, setCollabType] = useState<CollabType>("co_sell");
  const [collabSummary, setCollabSummary] = useState("");
  const [collabPartnerIds, setCollabPartnerIds] = useState<string[]>([]);
  const [collabInitialConsent, setCollabInitialConsent] = useState(false);
  const [collabConsentEvidence, setCollabConsentEvidence] = useState("");
  const [collabScopeNote, setCollabScopeNote] = useState("");

  // Per-collab consent & admin review inputs
  const [consentInputs, setConsentInputs] = useState<
    Record<string, { evidence: string; scopeNote: string; participantId: string }>
  >({});
  const [reviewInputs, setReviewInputs] = useState<
    Record<string, { conflict: boolean; confidentiality: boolean; note: string }>
  >({});

  // Active handoff drawer state
  const [handoffEventId, setHandoffEventId] = useState<string | null>(null);
  const [handoffMode, setHandoffMode] = useState<HandoffMode>(null);
  const [hfTargetCompany, setHfTargetCompany] = useState("");
  const [hfTargetUrl, setHfTargetUrl] = useState("");
  const [hfTargetAngle, setHfTargetAngle] = useState("");
  const [hfTargetBuyer, setHfTargetBuyer] = useState("");
  const [hfTaskTitle, setHfTaskTitle] = useState("");
  const [hfTaskOwner, setHfTaskOwner] = useState<"staff" | "client">("staff");
  const [hfTaskDue, setHfTaskDue] = useState("");
  const [hfTaskNote, setHfTaskNote] = useState("");
  const [hfDraftChannel, setHfDraftChannel] = useState<
    "email" | "linkedin" | "whatsapp"
  >("email");
  const [hfDraftKind, setHfDraftKind] = useState<
    "warm_intro" | "permission_request" | "outreach"
  >("outreach");
  const [hfDraftRecipient, setHfDraftRecipient] = useState("");
  const [hfDraftEmail, setHfDraftEmail] = useState("");
  const [hfDraftSubject, setHfDraftSubject] = useState("");
  const [hfDraftBody, setHfDraftBody] = useState("");
  const [hfDealTargetId, setHfDealTargetId] = useState("");
  const [hfDealTitle, setHfDealTitle] = useState("");
  const [hfDealValue, setHfDealValue] = useState("");
  const [hfDealReopen, setHfDealReopen] = useState(false);
  const [hfDealNextStep, setHfDealNextStep] = useState("");

  const loadSummary = useCallback(async () => {
    try {
      const res = (await run("summary", {})) as
        | RelationshipsSummaryPayload
        | undefined;
      if (res && typeof res === "object" && "counts" in res) {
        setSummary(res);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not load relationships summary.",
      );
    }
  }, [run]);

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    setLocalError("");
    setNotice("");
    setDiscoveredPaths([]);
    setHandoffEventId(null);
    setHandoffMode(null);
    void loadSummary();
  }, [campaign.id, loadSummary]);

  const execAction = useCallback(
    async (
      action: string,
      payload: unknown,
      successMsg: string,
      refreshSummaryAfter = true,
    ) => {
      setLocalError("");
      setNotice("");
      try {
        const res = await run(action, payload);
        if (successMsg) setNotice(successMsg);
        if (refreshSummaryAfter) {
          const sumRes = (await run("summary", {})) as
            | RelationshipsSummaryPayload
            | undefined;
          if (sumRes && typeof sumRes === "object" && "counts" in sumRes) {
            setSummary(sumRes);
          }
        }
        return res;
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : "Action could not be completed.",
        );
        return null;
      }
    },
    [run],
  );

  const targetNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of campaign.targets) map.set(t.id, t.company);
    return map;
  }, [campaign.targets]);

  const events = useMemo(
    () => items.filter((i) => i.kind === "relationship_event"),
    [items],
  );
  const relContacts = useMemo(
    () => items.filter((i) => i.kind === "relationship_contact"),
    [items],
  );
  const crmContacts = useMemo(
    () => items.filter((i) => i.kind === "contact"),
    [items],
  );
  const relEdges = useMemo(
    () => items.filter((i) => i.kind === "relationship_edge"),
    [items],
  );
  const lostDeals = useMemo(
    () => items.filter((i) => i.kind === "deal" && i.status === "lost"),
    [items],
  );
  const wonDeals = useMemo(
    () => items.filter((i) => i.kind === "deal" && i.status === "won"),
    [items],
  );

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      const cat = str(rec(e.data).category);
      if (categoryFilter !== "all" && cat !== categoryFilter) return false;
      if (statusFilter === "active") {
        return e.status !== "resolved" && e.status !== "dismissed";
      }
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      return true;
    });
  }, [events, categoryFilter, statusFilter]);

  const openHandoff = useCallback(
    (event: Item, mode: Exclude<HandoffMode, null>) => {
      const ed = rec(event.data);
      const cat = str(ed.category);
      const mig = rec(ed.migrationMeta);
      const partner = rec(ed.partnerMeta);
      const sup = rec(ed.supplierMeta);
      const intro = rec(ed.introMeta);
      const reopen = rec(ed.reopenMeta);
      const exp = rec(ed.expansionMeta);

      setHandoffEventId(event.id);
      setHandoffMode(mode);

      if (mode === "target") {
        setHfTargetCompany(
          str(mig.newOrganization) ||
            str(partner.organization) ||
            str(sup.organization) ||
            "",
        );
        setHfTargetUrl(
          str(mig.newWebsite) || str(partner.website) || str(sup.website) || "",
        );
        setHfTargetAngle(str(ed.text).slice(0, 300));
        setHfTargetBuyer(
          str(mig.championName) ||
            str(partner.contactName) ||
            str(sup.contactName) ||
            "",
        );
      } else if (mode === "task") {
        setHfTaskTitle(`Follow up: ${event.title}`.slice(0, 200));
        setHfTaskOwner("staff");
        setHfTaskDue(event.due || "");
        setHfTaskNote(str(ed.text).slice(0, 600));
      } else if (mode === "draft") {
        const perm = str(ed.permissionStatus);
        const isWarm = cat === "warm_intro";
        setHfDraftChannel("email");
        setHfDraftKind(
          isWarm
            ? perm === "authorized"
              ? "warm_intro"
              : "permission_request"
            : "outreach",
        );
        setHfDraftRecipient(
          str(intro.introducerLabel) ||
            str(mig.championName) ||
            str(partner.contactName) ||
            str(sup.contactName) ||
            "",
        );
        setHfDraftEmail(
          str(intro.introducerEmail) ||
            str(mig.championEmail) ||
            str(partner.contactEmail) ||
            str(sup.contactEmail) ||
            "",
        );
        setHfDraftSubject(
          str(intro.draftSubject) || `Follow-up: ${event.title}`.slice(0, 180),
        );
        setHfDraftBody(str(intro.draftBody) || str(ed.text));
      } else if (mode === "deal") {
        setHfDealTargetId(
          event.targetId || campaign.targets[0]?.id || "",
        );
        setHfDealTitle(
          str(reopen.dealTitle) ||
            (str(exp.company) ? `${str(exp.company)} — Expansion` : event.title),
        );
        const defaultVal =
          typeof reopen.previousValueInr === "number"
            ? String(reopen.previousValueInr)
            : typeof exp.estimatedValueInr === "number"
              ? String(exp.estimatedValueInr)
              : "";
        setHfDealValue(defaultVal);
        setHfDealReopen(cat === "lost_deal_reopen" && Boolean(str(reopen.dealId)));
        setHfDealNextStep(`Next step from Relationships: ${event.title}`);
      }
    },
    [campaign.targets],
  );

  const renderEventCard = (event: Item) => {
    const ed = rec(event.data);
    const cat = str(ed.category) as RelationshipCategory;
    const catLabel = CATEGORY_LABELS[cat] || cat || "Event";
    const severity = str(ed.severity, "medium");
    const perm = str(ed.permissionStatus);
    const evidence = strArr(ed.evidence);
    const handoffs = rec(ed.handoffs);
    const hfTargetId = str(handoffs.targetId) || event.targetId;
    const hfTaskIds = strArr(handoffs.taskIds);
    const hfDraftIds = strArr(handoffs.draftIds);
    const hfDealIds = strArr(handoffs.dealIds);
    const isCollab = cat === "multi_client_collab";
    const collabApproved = !isCollab || str(ed.collabStatus) === "approved";
    const isHandoffOpen = handoffEventId === event.id && handoffMode !== null;

    return (
      <div
        key={event.id}
        className="panel"
        style={{ padding: "14px 16px", display: "grid", gap: ".6rem" }}
      >
        <div className="row justify-between">
          <div className="row">
            <span className="gtm-badge">{catLabel}</span>
            <span className="gtm-badge subtle">{event.status.replace(/_/g, " ")}</span>
            {severity === "high" && (
              <span className="gtm-badge border-[#E2A59B] bg-[#FDECEA] text-[#8C2D19]">
                High priority
              </span>
            )}
            {perm && (
              <span className={`gtm-badge ${permissionBadgeStyle(perm)}`}>
                Permission: {perm}
              </span>
            )}
            {hfTargetId && targetNames.has(hfTargetId) && (
              <span className="gtm-badge subtle">
                Target: {targetNames.get(hfTargetId)}
              </span>
            )}
          </div>
          <span className="muted">
            Source: {str(ed.source, "local")}
            {event.due ? ` · Due ${event.due}` : ""}
          </span>
        </div>

        <div>
          <strong>{event.title}</strong>
          <p className="muted" style={{ marginTop: ".3rem", whiteSpace: "pre-line" }}>
            {str(ed.text)}
          </p>
        </div>

        {evidence.length > 0 && (
          <ul
            className="muted"
            style={{ margin: 0, paddingLeft: "1.1rem", fontSize: ".76rem" }}
          >
            {evidence.slice(0, 5).map((ev, idx) => (
              <li key={idx}>{ev}</li>
            ))}
          </ul>
        )}

        {/* Existing handoff links */}
        {(hfTargetId || hfTaskIds.length > 0 || hfDraftIds.length > 0 || hfDealIds.length > 0) && (
          <div className="row" style={{ fontSize: ".76rem" }}>
            <span className="muted">Linked handoffs:</span>
            {hfTargetId && (
              <button type="button" onClick={() => go("discover")}>
                Target ({targetNames.get(hfTargetId) || hfTargetId})
              </button>
            )}
            {hfTaskIds.length > 0 && (
              <button type="button" onClick={() => go("delivery")}>
                Tasks ({hfTaskIds.length})
              </button>
            )}
            {hfDraftIds.length > 0 && (
              <button type="button" onClick={() => go("engage")}>
                Drafts ({hfDraftIds.length})
              </button>
            )}
            {hfDealIds.length > 0 && (
              <button type="button" onClick={() => go("sales")}>
                Deals ({hfDealIds.length})
              </button>
            )}
          </div>
        )}

        {/* Action row */}
        <div className="row">
          {!event.targetId && !isCollab && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openHandoff(event, "target")}
            >
              Promote to Target
            </button>
          )}
          <button
            type="button"
            disabled={busy || !collabApproved}
            onClick={() => openHandoff(event, "task")}
          >
            Create Task
          </button>
          <button
            type="button"
            disabled={busy || !collabApproved}
            onClick={() => openHandoff(event, "draft")}
          >
            Hand off to Draft
          </button>
          <button
            type="button"
            disabled={busy || !collabApproved || campaign.targets.length === 0}
            onClick={() => openHandoff(event, "deal")}
          >
            {cat === "lost_deal_reopen" ? "Reopen / Create Deal" : "Create Deal"}
          </button>
          {!isCollab && event.status !== "resolved" && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execAction(
                  "event_status",
                  { id: event.id, status: "resolved" satisfies RelationshipEventStatus },
                  "Marked event resolved.",
                )
              }
            >
              Resolve
            </button>
          )}
          {!isCollab && event.status !== "dismissed" && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execAction(
                  "event_status",
                  { id: event.id, status: "dismissed" satisfies RelationshipEventStatus },
                  "Dismissed event.",
                )
              }
            >
              Dismiss
            </button>
          )}
        </div>

        {/* Inline progressive-disclosure handoff drawer */}
        {isHandoffOpen && (
          <div
            style={{
              borderTop: "1px solid var(--border)",
              paddingTop: ".75rem",
              display: "grid",
              gap: ".65rem",
            }}
          >
            {handoffMode === "target" && (
              <>
                <strong>Promote to Campaign Target</strong>
                <div className="fields">
                  <label>
                    Company name
                    <input
                      value={hfTargetCompany}
                      onChange={(e) => setHfTargetCompany(e.target.value)}
                      placeholder="Acme Precision Ltd"
                    />
                  </label>
                  <label>
                    Company HTTPS URL
                    <input
                      value={hfTargetUrl}
                      onChange={(e) => setHfTargetUrl(e.target.value)}
                      placeholder="https://example.com"
                    />
                  </label>
                  <label>
                    Known buyer / champion (optional)
                    <input
                      value={hfTargetBuyer}
                      onChange={(e) => setHfTargetBuyer(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Relationship angle
                  <textarea
                    rows={2}
                    value={hfTargetAngle}
                    onChange={(e) => setHfTargetAngle(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !hfTargetCompany.trim() || !hfTargetUrl.trim()}
                    onClick={async () => {
                      const res = await execAction(
                        "handoff_target",
                        {
                          eventId: event.id,
                          company: hfTargetCompany.trim(),
                          source: hfTargetUrl.trim(),
                          angle: hfTargetAngle.trim() || event.title,
                          buyer: hfTargetBuyer.trim(),
                        },
                        "Promoted to campaign targets.",
                      );
                      if (res) {
                        setHandoffEventId(null);
                        setHandoffMode(null);
                      }
                    }}
                  >
                    Confirm Target Promotion
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoffEventId(null);
                      setHandoffMode(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {handoffMode === "task" && (
              <>
                <strong>Create Follow-up Task</strong>
                <div className="fields">
                  <label>
                    Task title
                    <input
                      value={hfTaskTitle}
                      onChange={(e) => setHfTaskTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Owner
                    <select
                      value={hfTaskOwner}
                      onChange={(e) =>
                        setHfTaskOwner(e.target.value as "staff" | "client")
                      }
                    >
                      <option value="staff">Staff</option>
                      {service.mode === "assisted" && (
                        <option value="client">Client (Assisted mode)</option>
                      )}
                    </select>
                  </label>
                  <label>
                    Due date
                    <input
                      type="date"
                      value={hfTaskDue}
                      onChange={(e) => setHfTaskDue(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Note
                  <textarea
                    rows={2}
                    value={hfTaskNote}
                    onChange={(e) => setHfTaskNote(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !hfTaskTitle.trim()}
                    onClick={async () => {
                      const res = await execAction(
                        "handoff_task",
                        {
                          eventId: event.id,
                          title: hfTaskTitle.trim(),
                          owner: hfTaskOwner,
                          due: hfTaskDue,
                          note: hfTaskNote.trim(),
                        },
                        "Task created in Delivery / Sales.",
                      );
                      if (res) {
                        setHandoffEventId(null);
                        setHandoffMode(null);
                      }
                    }}
                  >
                    Save Task
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoffEventId(null);
                      setHandoffMode(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {handoffMode === "draft" && (
              <>
                <strong>Hand off to Engage Draft (never sends autonomously)</strong>
                <div className="fields">
                  <label>
                    Channel
                    <select
                      value={hfDraftChannel}
                      onChange={(e) =>
                        setHfDraftChannel(
                          e.target.value as "email" | "linkedin" | "whatsapp",
                        )
                      }
                    >
                      <option value="email">Email</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="whatsapp">WhatsApp</option>
                    </select>
                  </label>
                  <label>
                    Draft type
                    <select
                      value={hfDraftKind}
                      onChange={(e) =>
                        setHfDraftKind(
                          e.target.value as
                            | "warm_intro"
                            | "permission_request"
                            | "outreach",
                        )
                      }
                    >
                      <option value="permission_request">
                        Permission request (ask connector first)
                      </option>
                      <option value="warm_intro">
                        Warm introduction (requires authorized permission)
                      </option>
                      <option value="outreach">Relationship outreach</option>
                    </select>
                  </label>
                  <label>
                    Recipient name
                    <input
                      value={hfDraftRecipient}
                      onChange={(e) => setHfDraftRecipient(e.target.value)}
                    />
                  </label>
                  <label>
                    Recipient email (optional)
                    <input
                      type="email"
                      value={hfDraftEmail}
                      onChange={(e) => setHfDraftEmail(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Subject
                  <input
                    value={hfDraftSubject}
                    onChange={(e) => setHfDraftSubject(e.target.value)}
                  />
                </label>
                <label>
                  Message body (no placeholders)
                  <textarea
                    rows={4}
                    value={hfDraftBody}
                    onChange={(e) => setHfDraftBody(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !hfDraftSubject.trim() || !hfDraftBody.trim()}
                    onClick={async () => {
                      const res = await execAction(
                        "handoff_draft",
                        {
                          eventId: event.id,
                          channel: hfDraftChannel,
                          messageType:
                            hfDraftKind === "warm_intro"
                              ? "introduction"
                              : "outreach",
                          draftKind: hfDraftKind,
                          targetId: event.targetId,
                          recipientName: hfDraftRecipient.trim(),
                          recipientEmail: hfDraftEmail.trim(),
                          subject: hfDraftSubject.trim(),
                          body: hfDraftBody.trim(),
                        },
                        "Saved draft in Engage for staff review and approval.",
                      );
                      if (res) {
                        setHandoffEventId(null);
                        setHandoffMode(null);
                      }
                    }}
                  >
                    Save Draft to Engage
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoffEventId(null);
                      setHandoffMode(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {handoffMode === "deal" && (
              <>
                <strong>Hand off to Sales Deal</strong>
                <div className="fields">
                  <label>
                    Target account
                    <select
                      value={hfDealTargetId}
                      onChange={(e) => setHfDealTargetId(e.target.value)}
                    >
                      <option value="">Select target…</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Deal title
                    <input
                      value={hfDealTitle}
                      onChange={(e) => setHfDealTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Estimated value (INR)
                    <input
                      type="number"
                      min={0}
                      value={hfDealValue}
                      onChange={(e) => setHfDealValue(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Next step
                  <input
                    value={hfDealNextStep}
                    onChange={(e) => setHfDealNextStep(e.target.value)}
                  />
                </label>
                {cat === "lost_deal_reopen" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={hfDealReopen}
                      onChange={(e) => setHfDealReopen(e.target.checked)}
                    />
                    Reopen original lost deal directly (instead of creating a new deal)
                  </label>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !hfDealTargetId || !hfDealTitle.trim()}
                    onClick={async () => {
                      const res = await execAction(
                        "handoff_deal",
                        {
                          eventId: event.id,
                          targetId: hfDealTargetId,
                          title: hfDealTitle.trim(),
                          value: hfDealValue ? Number(hfDealValue) : 0,
                          attribution:
                            cat === "customer_expansion" || cat === "lost_deal_reopen"
                              ? "sourced"
                              : "influenced",
                          source: `relationships:${cat}`,
                          nextStep: hfDealNextStep.trim(),
                          reopenExisting: hfDealReopen,
                        },
                        hfDealReopen
                          ? "Lost deal reopened in Sales."
                          : "Qualified deal created in Sales.",
                      );
                      if (res) {
                        setHandoffEventId(null);
                        setHandoffMode(null);
                      }
                    }}
                  >
                    Confirm Deal Handoff
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoffEventId(null);
                      setHandoffMode(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const graphNodes = summary?.graph.nodes ?? [];
  const collaborations: MultiClientCollabRecord[] = summary?.collaborations ?? [];
  const accessibleClients = summary?.accessibleClients ?? [];

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {localError && (
        <div role="alert" className="gtm-alert">
          {localError}
        </div>
      )}
      {notice && <div className="gtm-notice">{notice}</div>}

      {/* Top Status & Refresh Bar */}
      <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
        <div className="row justify-between">
          <div className="row">
            <span className="gtm-badge">
              Open signals: {summary?.counts.openEvents ?? events.filter((e) => e.status !== "resolved" && e.status !== "dismissed").length}
            </span>
            <span className="gtm-badge subtle">
              Authorized connectors: {summary?.counts.authorizedConnectors ?? 0}
            </span>
            <span className="gtm-badge subtle">
              Lost deals monitored: {summary?.counts.lostDealsMonitored ?? lostDeals.length}
            </span>
            <span className="gtm-badge subtle">
              Won customers: {summary?.counts.wonCustomersTracked ?? wonDeals.length}
            </span>
            <span className="gtm-badge subtle">
              Collaborations: {summary?.counts.collaborations ?? collaborations.length}
            </span>
          </div>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() =>
              void execAction(
                "refresh",
                {},
                "Refreshed relationship triggers from local CRM, deals, contacts, and signals.",
              )
            }
          >
            Refresh from CRM &amp; Signals
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Local CRM &amp; signal scan only (no autonomous sends or external spend).
          Last refresh: {formatShortDate(summary?.lastRefreshAt || "")} · Daily
          scheduler tick: {formatShortDate(summary?.lastTickAt || "")}.
        </p>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="gtm-tabs" role="tablist" aria-label="Relationships views">
        {(
          [
            ["overview", "Overview & Handoffs"],
            ["graph", "Graph & Warm Intros"],
            ["champions", "Champions & Retention"],
            ["ecosystem", "Partners & Suppliers"],
            ["lifecycle", "Reopen & Expansion"],
            ["collab", "Multi-Client Collab"],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Overview & Handoffs */}
      {tab === "overview" && (
        <div style={{ display: "grid", gap: ".85rem" }}>
          <div className="panel">
            <div className="fields">
              <label>
                Category
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="all">All categories ({events.length})</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="active">Active (open / ready / monitoring / handed off)</option>
                  <option value="all">All statuses</option>
                  <option value="open">Open</option>
                  <option value="permission_pending">Permission pending</option>
                  <option value="ready">Ready</option>
                  <option value="handed_off">Handed off</option>
                  <option value="resolved">Resolved</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </label>
            </div>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="panel">
              <p className="muted" style={{ margin: 0 }}>
                No relationship events match these filters yet. Click{" "}
                <strong>Refresh from CRM &amp; Signals</strong> to scan lost deals,
                won customers, leadership signals, and Radar partners, or log an
                authorized contact, champion move, partner, or supplier in the tabs
                above.
              </p>
            </div>
          ) : (
            filteredEvents.map(renderEventCard)
          )}
        </div>
      )}

      {/* TAB 2: Graph & Warm Intros */}
      {tab === "graph" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          {/* Path Discovery */}
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Warm Intro Path Discovery</h3>
            <p className="muted" style={{ margin: 0 }}>
              Finds multi-hop paths from your authorized network to target accounts.
              Hops without explicit permission are flagged so you can request
              permission before drafting an introduction.
            </p>
            <div className="fields">
              <label>
                Target account
                <select
                  value={pathTargetId}
                  onChange={(e) => setPathTargetId(e.target.value)}
                >
                  <option value="">All non-excluded targets</option>
                  {campaign.targets
                    .filter((t) => t.review !== "Excluded")
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                </select>
              </label>
              <div style={{ alignSelf: "end" }}>
                <label>
                  <input
                    type="checkbox"
                    checked={pathAuthorizedOnly}
                    onChange={(e) => setPathAuthorizedOnly(e.target.checked)}
                  />
                  Authorized connectors only
                </label>
              </div>
            </div>
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={async () => {
                  const res = (await execAction(
                    "discover_paths",
                    {
                      ...(pathTargetId ? { targetId: pathTargetId } : {}),
                      authorizedOnly: pathAuthorizedOnly,
                      maxHops: 3,
                    },
                    "",
                    false,
                  )) as { paths?: IntroPath[] } | null;
                  if (res?.paths) {
                    setDiscoveredPaths(res.paths);
                    setNotice(
                      res.paths.length > 0
                        ? `Found ${res.paths.length} warm path(s).`
                        : "No warm paths found yet. Add authorized contacts and relationship edges below.",
                    );
                  }
                }}
              >
                Discover Intro Paths
              </button>
            </div>

            {discoveredPaths.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Path</th>
                      <th>Permission Gate</th>
                      <th>Score</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {discoveredPaths.map((p, idx) => {
                      const pathText = p.hops
                        .map((h, hi) =>
                          hi === 0 ? h.label : `—(${h.relation})→ ${h.label}`,
                        )
                        .join(" ");
                      return (
                        <tr key={`${p.targetId}-${p.introducerNodeId}-${idx}`}>
                          <td>{p.targetLabel}</td>
                          <td>{pathText}</td>
                          <td>
                            {p.permissionReady ? (
                              <span
                                className={`gtm-badge ${permissionBadgeStyle("authorized")}`}
                              >
                                Permission ready
                              </span>
                            ) : (
                              <span
                                className={`gtm-badge ${permissionBadgeStyle("requested")}`}
                              >
                                Needs permission: {p.missingPermissions.join(", ")}
                              </span>
                            )}
                          </td>
                          <td>{p.score}</td>
                          <td>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void execAction(
                                  "intro_draft",
                                  {
                                    targetId: p.targetId,
                                    introducerNodeId: p.introducerNodeId,
                                    introducerLabel: p.introducerLabel,
                                    introducerEmail: p.introducerEmail,
                                    introducerItemId: p.introducerItemId,
                                    pathSummary: pathText,
                                    draftKind: p.permissionReady
                                      ? "warm_intro"
                                      : "permission_request",
                                  },
                                  p.permissionReady
                                    ? "Warm intro draft event created (review & hand off to Engage)."
                                    : "Permission ask draft created (request connector consent first).",
                                )
                              }
                            >
                              {p.permissionReady
                                ? "Draft Warm Intro"
                                : "Draft Permission Ask"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Authorized Contacts & Permissions */}
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Authorized Contacts &amp; Permission Tracking</h3>
            <details>
              <summary>Add authorized network contact / connector</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    Full name
                    <input
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Asha Verma"
                    />
                  </label>
                  <label>
                    Current organization
                    <input
                      value={contactOrg}
                      onChange={(e) => setContactOrg(e.target.value)}
                      placeholder="Apex Industrial"
                    />
                  </label>
                  <label>
                    Role / title
                    <input
                      value={contactRole}
                      onChange={(e) => setContactRole(e.target.value)}
                      placeholder="VP Operations"
                    />
                  </label>
                  <label>
                    Previous organization (optional)
                    <input
                      value={contactPrevOrg}
                      onChange={(e) => setContactPrevOrg(e.target.value)}
                    />
                  </label>
                  <label>
                    Email (optional)
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    Relationship type
                    <select
                      value={contactType}
                      onChange={(e) =>
                        setContactType(e.target.value as RelationshipContactType)
                      }
                    >
                      {CONTACT_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Linked campaign target (optional)
                    <select
                      value={contactTargetId}
                      onChange={(e) => setContactTargetId(e.target.value)}
                    >
                      <option value="">None</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Intro permission status
                    <select
                      value={contactPerm}
                      onChange={(e) =>
                        setContactPerm(e.target.value as PermissionStatus)
                      }
                    >
                      {PERMISSION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="fields">
                  <label>
                    Permission evidence (required if Authorized)
                    <input
                      value={contactPermEvidence}
                      onChange={(e) => setContactPermEvidence(e.target.value)}
                      placeholder="Email confirmation on 2026-12-10"
                    />
                  </label>
                  <label>
                    Relationship evidence / context
                    <input
                      value={contactEvidence}
                      onChange={(e) => setContactEvidence(e.target.value)}
                      placeholder="Worked together on 2025 plant rollout"
                    />
                  </label>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !contactName.trim() || !contactOrg.trim()}
                    onClick={async () => {
                      const res = await execAction(
                        "contact_save",
                        {
                          name: contactName.trim(),
                          organization: contactOrg.trim(),
                          role: contactRole.trim(),
                          previousOrganization: contactPrevOrg.trim(),
                          email: contactEmail.trim(),
                          contactType,
                          targetId: contactTargetId,
                          introPermission: contactPerm,
                          permissionEvidence: contactPermEvidence.trim(),
                          evidence: contactEvidence.trim(),
                          source: "manual",
                        },
                        "Saved authorized network contact.",
                      );
                      if (res) {
                        setContactName("");
                        setContactOrg("");
                        setContactRole("");
                        setContactPrevOrg("");
                        setContactEmail("");
                        setContactPerm("unknown");
                        setContactPermEvidence("");
                        setContactEvidence("");
                      }
                    }}
                  >
                    Save Contact
                  </button>
                </div>
              </div>
            </details>

            {relContacts.length === 0 && crmContacts.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No contacts on record yet. Add an authorized network contact above or
                discover buying committee contacts in{" "}
                <button type="button" onClick={() => go("discover")}>
                  Discover
                </button>
                .
              </p>
            ) : (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Organization / Role</th>
                      <th>Type</th>
                      <th>Intro Permission</th>
                      <th>Update Permission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...relContacts.map((c) => ({
                        item: c,
                        kind: "relationship_contact" as const,
                      })),
                      ...crmContacts.map((c) => ({
                        item: c,
                        kind: "contact" as const,
                      })),
                    ].map(({ item, kind }) => {
                      const d = rec(item.data);
                      const key = `${kind}:${item.id}`;
                      const curPerm = (str(d.introPermission) || "unknown") as PermissionStatus;
                      const draft = permDrafts[key] ?? {
                        status: curPerm,
                        evidence: str(d.permissionEvidence),
                      };
                      const org =
                        str(d.organization) ||
                        (item.targetId ? targetNames.get(item.targetId) || "" : "");
                      return (
                        <tr key={key}>
                          <td>
                            <strong>{item.title}</strong>
                            {str(d.email) && (
                              <div className="muted">{str(d.email)}</div>
                            )}
                          </td>
                          <td>
                            {org || "—"}
                            {str(d.role) && (
                              <div className="muted">{str(d.role)}</div>
                            )}
                          </td>
                          <td>
                            {kind === "relationship_contact"
                              ? str(d.contactType, "connector")
                              : str(d.committeeRole, "crm contact")}
                          </td>
                          <td>
                            <span
                              className={`gtm-badge ${permissionBadgeStyle(curPerm)}`}
                            >
                              {curPerm}
                            </span>
                            {str(d.permissionEvidence) && (
                              <div className="muted">
                                {str(d.permissionEvidence)}
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="row">
                              <select
                                aria-label={`Permission status for ${item.title}`}
                                value={draft.status}
                                onChange={(e) =>
                                  setPermDrafts((prev) => ({
                                    ...prev,
                                    [key]: {
                                      ...draft,
                                      status: e.target.value as PermissionStatus,
                                    },
                                  }))
                                }
                                style={{ width: "auto", marginTop: 0 }}
                              >
                                {PERMISSION_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                aria-label={`Permission evidence for ${item.title}`}
                                value={draft.evidence}
                                onChange={(e) =>
                                  setPermDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...draft, evidence: e.target.value },
                                  }))
                                }
                                placeholder="Permission evidence"
                                style={{ width: "170px", marginTop: 0 }}
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void execAction(
                                    "contact_permission",
                                    {
                                      itemKind: kind,
                                      id: item.id,
                                      introPermission: draft.status,
                                      permissionEvidence: draft.evidence.trim(),
                                    },
                                    `Updated permission for ${item.title}.`,
                                  )
                                }
                              >
                                Save
                              </button>
                              {kind === "relationship_contact" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void execAction(
                                      "contact_delete",
                                      { id: item.id },
                                      `Removed ${item.title}.`,
                                    )
                                  }
                                >
                                  Remove
                                </button>
                              )}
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

          {/* Relationship Edges */}
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Relationship Graph Edges ({relEdges.length} curated)</h3>
            <details>
              <summary>Connect two contacts or targets in graph</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    From node
                    <select
                      value={edgeFromId}
                      onChange={(e) => setEdgeFromId(e.target.value)}
                    >
                      <option value="">Select source node…</option>
                      {graphNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label} ({n.nodeType})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Relation
                    <select
                      value={edgeRelation}
                      onChange={(e) =>
                        setEdgeRelation(
                          e.target.value as RelationshipEdgeRelation,
                        )
                      }
                    >
                      {EDGE_RELATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    To node
                    <select
                      value={edgeToId}
                      onChange={(e) => setEdgeToId(e.target.value)}
                    >
                      <option value="">Select destination node…</option>
                      {graphNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label} ({n.nodeType})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Strength (1–3)
                    <select
                      value={String(edgeStrength)}
                      onChange={(e) =>
                        setEdgeStrength(Number(e.target.value) as 1 | 2 | 3)
                      }
                    >
                      <option value="3">3 — Strong direct</option>
                      <option value="2">2 — Moderate</option>
                      <option value="1">1 — Light / indirect</option>
                    </select>
                  </label>
                  <label>
                    Intro permission
                    <select
                      value={edgePerm}
                      onChange={(e) =>
                        setEdgePerm(e.target.value as PermissionStatus)
                      }
                    >
                      {PERMISSION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Permission evidence (if Authorized)
                    <input
                      value={edgePermEvidence}
                      onChange={(e) => setEdgePermEvidence(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Relationship evidence (required)
                  <input
                    value={edgeEvidence}
                    onChange={(e) => setEdgeEvidence(e.target.value)}
                    placeholder="Former teammates at XYZ Robotics (2022–2025)"
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy || !edgeFromId || !edgeToId || !edgeEvidence.trim()
                    }
                    onClick={async () => {
                      const fromNode = graphNodes.find((n) => n.id === edgeFromId);
                      const toNode = graphNodes.find((n) => n.id === edgeToId);
                      if (!fromNode || !toNode) return;
                      const res = await execAction(
                        "edge_save",
                        {
                          fromId: fromNode.id,
                          fromLabel: fromNode.label,
                          toId: toNode.id,
                          toLabel: toNode.label,
                          relation: edgeRelation,
                          strength: edgeStrength,
                          permissionStatus: edgePerm,
                          permissionEvidence: edgePermEvidence.trim(),
                          targetId: toNode.targetId || fromNode.targetId || "",
                          evidence: edgeEvidence.trim(),
                          source: "manual",
                        },
                        "Saved relationship graph edge.",
                      );
                      if (res) {
                        setEdgeEvidence("");
                        setEdgePermEvidence("");
                      }
                    }}
                  >
                    Save Edge
                  </button>
                </div>
              </div>
            </details>

            {relEdges.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Connection</th>
                      <th>Strength</th>
                      <th>Permission</th>
                      <th>Evidence</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {relEdges.map((e) => {
                      const ed = rec(e.data);
                      return (
                        <tr key={e.id}>
                          <td>{e.title}</td>
                          <td>{String(ed.strength ?? 2)}/3</td>
                          <td>
                            <span
                              className={`gtm-badge ${permissionBadgeStyle(str(ed.permissionStatus))}`}
                            >
                              {str(ed.permissionStatus, "unknown")}
                            </span>
                          </td>
                          <td>{str(ed.evidence)}</td>
                          <td>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void execAction(
                                  "edge_delete",
                                  { id: e.id },
                                  "Removed graph edge.",
                                )
                              }
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Champions & Retention */}
      {tab === "champions" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Champion Job Migration &amp; Account Retention</h3>
            <details>
              <summary>Log a champion job change</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    Existing contact (optional)
                    <select
                      value={migContactRef}
                      onChange={(e) => {
                        const v = e.target.value;
                        setMigContactRef(v);
                        if (!v) return;
                        const [kind, id] = v.split(":");
                        const found =
                          kind === "relationship_contact"
                            ? relContacts.find((c) => c.id === id)
                            : crmContacts.find((c) => c.id === id);
                        if (found) {
                          const fd = rec(found.data);
                          setMigName(found.title);
                          setMigEmail(str(fd.email));
                          setMigPrevOrg(
                            str(fd.organization) ||
                              targetNames.get(found.targetId) ||
                              "",
                          );
                          setMigPrevTargetId(found.targetId);
                        }
                      }}
                    >
                      <option value="">Manual entry</option>
                      {relContacts.map((c) => (
                        <option key={c.id} value={`relationship_contact:${c.id}`}>
                          {c.title} ({str(rec(c.data).organization)})
                        </option>
                      ))}
                      {crmContacts.map((c) => (
                        <option key={c.id} value={`contact:${c.id}`}>
                          {c.title} ({targetNames.get(c.targetId) || "CRM"})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Champion name
                    <input
                      value={migName}
                      onChange={(e) => setMigName(e.target.value)}
                    />
                  </label>
                  <label>
                    Previous company
                    <input
                      value={migPrevOrg}
                      onChange={(e) => setMigPrevOrg(e.target.value)}
                    />
                  </label>
                  <label>
                    Previous campaign target (optional)
                    <select
                      value={migPrevTargetId}
                      onChange={(e) => setMigPrevTargetId(e.target.value)}
                    >
                      <option value="">Auto-match by company name</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    New company
                    <input
                      value={migNewOrg}
                      onChange={(e) => setMigNewOrg(e.target.value)}
                    />
                  </label>
                  <label>
                    New company HTTPS URL (optional)
                    <input
                      value={migNewWebsite}
                      onChange={(e) => setMigNewWebsite(e.target.value)}
                      placeholder="https://newcompany.com"
                    />
                  </label>
                  <label>
                    New role
                    <input
                      value={migNewRole}
                      onChange={(e) => setMigNewRole(e.target.value)}
                    />
                  </label>
                  <label>
                    Effective date
                    <input
                      type="date"
                      value={migDate}
                      onChange={(e) => setMigDate(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Evidence &amp; source note (required)
                  <textarea
                    rows={2}
                    value={migEvidence}
                    onChange={(e) => setMigEvidence(e.target.value)}
                    placeholder="Confirmed on call / press release / LinkedIn profile update"
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy ||
                      !migName.trim() ||
                      !migPrevOrg.trim() ||
                      !migNewOrg.trim() ||
                      !migEvidence.trim()
                    }
                    onClick={async () => {
                      const [cKind, cId] = migContactRef.split(":");
                      const res = await execAction(
                        "champion_migration_log",
                        {
                          ...(cId &&
                          (cKind === "contact" ||
                            cKind === "relationship_contact")
                            ? { contactId: cId, contactKind: cKind }
                            : {}),
                          championName: migName.trim(),
                          championEmail: migEmail.trim(),
                          previousOrganization: migPrevOrg.trim(),
                          previousTargetId: migPrevTargetId,
                          newOrganization: migNewOrg.trim(),
                          newWebsite: migNewWebsite.trim(),
                          newRole: migNewRole.trim(),
                          effectiveDate: migDate,
                          evidence: migEvidence.trim(),
                          source: "manual",
                        },
                        "Logged champion migration (and checked previous account retention risk).",
                      );
                      if (res) {
                        setMigContactRef("");
                        setMigName("");
                        setMigEmail("");
                        setMigPrevOrg("");
                        setMigPrevTargetId("");
                        setMigNewOrg("");
                        setMigNewWebsite("");
                        setMigNewRole("");
                        setMigDate("");
                        setMigEvidence("");
                      }
                    }}
                  >
                    Record Champion Move
                  </button>
                </div>
              </div>
            </details>
          </div>

          {events.filter((e) => {
            const c = str(rec(e.data).category);
            return c === "champion_migration" || c === "retention_risk";
          }).length === 0 ? (
            <div className="panel">
              <p className="muted" style={{ margin: 0 }}>
                No champion migrations or retention risk alerts yet.
              </p>
            </div>
          ) : (
            events
              .filter((e) => {
                const c = str(rec(e.data).category);
                return c === "champion_migration" || c === "retention_risk";
              })
              .map(renderEventCard)
          )}
        </div>
      )}

      {/* TAB 4: Complementary Partners & Supplier Ecosystem */}
      {tab === "ecosystem" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Complementary Partnerships &amp; Supplier Ecosystem</h3>
            <details>
              <summary>Add complementary partner (non-competing ICP overlap)</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    Partner organization
                    <input
                      value={partnerOrg}
                      onChange={(e) => setPartnerOrg(e.target.value)}
                    />
                  </label>
                  <label>
                    Website (HTTPS, optional)
                    <input
                      value={partnerWebsite}
                      onChange={(e) => setPartnerWebsite(e.target.value)}
                      placeholder="https://partner.com"
                    />
                  </label>
                  <label>
                    Partner type
                    <select
                      value={partnerType}
                      onChange={(e) =>
                        setPartnerType(
                          e.target.value as ComplementaryPartnerType,
                        )
                      }
                    >
                      {PARTNER_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Shared ICP segment
                    <input
                      value={partnerSharedIcp}
                      onChange={(e) => setPartnerSharedIcp(e.target.value)}
                      placeholder="Mid-market automotive Tier-1 plants in EU"
                    />
                  </label>
                  <label>
                    Complementary offer
                    <input
                      value={partnerOffer}
                      onChange={(e) => setPartnerOffer(e.target.value)}
                    />
                  </label>
                  <label>
                    Mutual value proposition
                    <input
                      value={partnerValue}
                      onChange={(e) => setPartnerValue(e.target.value)}
                    />
                  </label>
                  <label>
                    Contact name (optional)
                    <input
                      value={partnerContact}
                      onChange={(e) => setPartnerContact(e.target.value)}
                    />
                  </label>
                  <label>
                    Contact email (optional)
                    <input
                      type="email"
                      value={partnerEmail}
                      onChange={(e) => setPartnerEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    Co-sell / referral permission
                    <select
                      value={partnerPerm}
                      onChange={(e) =>
                        setPartnerPerm(e.target.value as PermissionStatus)
                      }
                    >
                      {PERMISSION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Permission evidence (if Authorized)
                    <input
                      value={partnerPermEvidence}
                      onChange={(e) => setPartnerPermEvidence(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Evidence / fit rationale
                  <input
                    value={partnerEvidence}
                    onChange={(e) => setPartnerEvidence(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy ||
                      !partnerOrg.trim() ||
                      !partnerSharedIcp.trim() ||
                      !partnerOffer.trim() ||
                      !partnerValue.trim() ||
                      !partnerEvidence.trim()
                    }
                    onClick={async () => {
                      const res = await execAction(
                        "partner_save",
                        {
                          organization: partnerOrg.trim(),
                          website: partnerWebsite.trim(),
                          partnerType,
                          sharedIcp: partnerSharedIcp.trim(),
                          complementaryOffer: partnerOffer.trim(),
                          mutualValue: partnerValue.trim(),
                          contactName: partnerContact.trim(),
                          contactEmail: partnerEmail.trim(),
                          permissionStatus: partnerPerm,
                          permissionEvidence: partnerPermEvidence.trim(),
                          evidence: partnerEvidence.trim(),
                          source: "manual",
                        },
                        "Saved complementary partner.",
                      );
                      if (res) {
                        setPartnerOrg("");
                        setPartnerWebsite("");
                        setPartnerSharedIcp("");
                        setPartnerOffer("");
                        setPartnerValue("");
                        setPartnerContact("");
                        setPartnerEmail("");
                        setPartnerPerm("unknown");
                        setPartnerPermEvidence("");
                        setPartnerEvidence("");
                      }
                    }}
                  >
                    Save Partner
                  </button>
                </div>
              </div>
            </details>

            <details>
              <summary>Add supplier / ecosystem node</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    Supplier organization
                    <input
                      value={supOrg}
                      onChange={(e) => setSupOrg(e.target.value)}
                    />
                  </label>
                  <label>
                    Website (HTTPS, optional)
                    <input
                      value={supWebsite}
                      onChange={(e) => setSupWebsite(e.target.value)}
                      placeholder="https://supplier.com"
                    />
                  </label>
                  <label>
                    Ecosystem role
                    <select
                      value={supRole}
                      onChange={(e) => setSupRole(e.target.value as SupplierRole)}
                    >
                      {SUPPLIER_ROLE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Linked target account (optional)
                    <select
                      value={supLinkedTargetId}
                      onChange={(e) => setSupLinkedTargetId(e.target.value)}
                    >
                      <option value="">None</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Intro permission
                    <select
                      value={supPerm}
                      onChange={(e) =>
                        setSupPerm(e.target.value as PermissionStatus)
                      }
                    >
                      {PERMISSION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Permission evidence (if Authorized)
                    <input
                      value={supPermEvidence}
                      onChange={(e) => setSupPermEvidence(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Ecosystem opportunity / referral angle
                  <input
                    value={supOpportunity}
                    onChange={(e) => setSupOpportunity(e.target.value)}
                  />
                </label>
                <label>
                  Evidence / provenance
                  <input
                    value={supEvidence}
                    onChange={(e) => setSupEvidence(e.target.value)}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={supAddGraph}
                    onChange={(e) => setSupAddGraph(e.target.checked)}
                  />
                  Link supplier to target in relationship graph for path discovery
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy ||
                      !supOrg.trim() ||
                      !supOpportunity.trim() ||
                      !supEvidence.trim()
                    }
                    onClick={async () => {
                      const res = await execAction(
                        "supplier_save",
                        {
                          organization: supOrg.trim(),
                          website: supWebsite.trim(),
                          supplierRole: supRole,
                          linkedTargetId: supLinkedTargetId,
                          ecosystemOpportunity: supOpportunity.trim(),
                          permissionStatus: supPerm,
                          permissionEvidence: supPermEvidence.trim(),
                          evidence: supEvidence.trim(),
                          addToGraph: supAddGraph,
                          source: "manual",
                        },
                        "Saved supplier ecosystem record.",
                      );
                      if (res) {
                        setSupOrg("");
                        setSupWebsite("");
                        setSupLinkedTargetId("");
                        setSupOpportunity("");
                        setSupPerm("unknown");
                        setSupPermEvidence("");
                        setSupEvidence("");
                      }
                    }}
                  >
                    Save Supplier Node
                  </button>
                </div>
              </div>
            </details>
          </div>

          {events.filter((e) => {
            const c = str(rec(e.data).category);
            return c === "complementary_partner" || c === "supplier_ecosystem";
          }).length === 0 ? (
            <div className="panel">
              <p className="muted" style={{ margin: 0 }}>
                No complementary partners or supplier nodes yet. Add one above or
                run Refresh to pull channel/exhibition candidates from Radar.
              </p>
            </div>
          ) : (
            events
              .filter((e) => {
                const c = str(rec(e.data).category);
                return (
                  c === "complementary_partner" || c === "supplier_ecosystem"
                );
              })
              .map(renderEventCard)
          )}
        </div>
      )}

      {/* TAB 5: Lost-Deal Reopen & Customer Expansion */}
      {tab === "lifecycle" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Lost-Deal Reopen Monitor ({lostDeals.length} lost deal(s))</h3>
            {lostDeals.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No lost deals found in Sales for this client yet.
              </p>
            ) : (
              <details>
                <summary>Log changed circumstance on a lost deal</summary>
                <div style={{ display: "grid", gap: ".75rem" }}>
                  <div className="fields">
                    <label>
                      Lost deal
                      <select
                        value={lostDealId}
                        onChange={(e) => setLostDealId(e.target.value)}
                      >
                        <option value="">Select lost deal…</option>
                        {lostDeals.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.title} — {str(rec(d.data).lossReason, "No reason")}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Changed circumstance
                      <input
                        value={lostCircumstance}
                        onChange={(e) => setLostCircumstance(e.target.value)}
                        placeholder="New funding round / incumbent renewal window / ISO cert completed"
                      />
                    </label>
                  </div>
                  <label>
                    Evidence
                    <input
                      value={lostEvidence}
                      onChange={(e) => setLostEvidence(e.target.value)}
                    />
                  </label>
                  <div className="row">
                    <button
                      type="button"
                      className="primary"
                      disabled={
                        busy ||
                        !lostDealId ||
                        !lostCircumstance.trim() ||
                        !lostEvidence.trim()
                      }
                      onClick={async () => {
                        const res = await execAction(
                          "lost_deal_monitor",
                          {
                            dealId: lostDealId,
                            changedCircumstance: lostCircumstance.trim(),
                            evidence: lostEvidence.trim(),
                            source: "manual",
                          },
                          "Logged reopen trigger for lost deal.",
                        );
                        if (res) {
                          setLostDealId("");
                          setLostCircumstance("");
                          setLostEvidence("");
                        }
                      }}
                    >
                      Create Reopen Trigger
                    </button>
                  </div>
                </div>
              </details>
            )}
          </div>

          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <h3>Existing Customer Expansion ({wonDeals.length} won deal(s))</h3>
            <details>
              <summary>Log expansion opportunity for an existing customer</summary>
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div className="fields">
                  <label>
                    Customer account
                    <select
                      value={expTargetId}
                      onChange={(e) => setExpTargetId(e.target.value)}
                    >
                      <option value="">Select account…</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Expansion type
                    <select
                      value={expType}
                      onChange={(e) =>
                        setExpType(e.target.value as ExpansionType)
                      }
                    >
                      {EXPANSION_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Estimated value (INR, optional)
                    <input
                      type="number"
                      min={0}
                      value={expValue}
                      onChange={(e) => setExpValue(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Expansion summary
                  <input
                    value={expSummary}
                    onChange={(e) => setExpSummary(e.target.value)}
                    placeholder="Second manufacturing site commissioning in Q2"
                  />
                </label>
                <label>
                  Evidence
                  <input
                    value={expEvidence}
                    onChange={(e) => setExpEvidence(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      busy ||
                      !expTargetId ||
                      !expSummary.trim() ||
                      !expEvidence.trim()
                    }
                    onClick={async () => {
                      const matchedWon = wonDeals.find(
                        (d) => d.targetId === expTargetId,
                      );
                      const res = await execAction(
                        "customer_expansion_log",
                        {
                          targetId: expTargetId,
                          dealId: matchedWon?.id || "",
                          expansionType: expType,
                          summary: expSummary.trim(),
                          estimatedValueInr: expValue ? Number(expValue) : null,
                          evidence: expEvidence.trim(),
                          source: "manual",
                        },
                        "Logged customer expansion opportunity.",
                      );
                      if (res) {
                        setExpTargetId("");
                        setExpSummary("");
                        setExpValue("");
                        setExpEvidence("");
                      }
                    }}
                  >
                    Save Expansion Opportunity
                  </button>
                </div>
              </div>
            </details>
          </div>

          {events
            .filter((e) => {
              const c = str(rec(e.data).category);
              return c === "lost_deal_reopen" || c === "customer_expansion";
            })
            .map(renderEventCard)}
        </div>
      )}

      {/* TAB 6: Multi-Client Collaboration (Strict Consent + Admin Review) */}
      {tab === "collab" && (
        <div style={{ display: "grid", gap: "1rem" }}>
          <div className="gtm-notice">
            <strong>Strict Multi-Client Governance:</strong> Collaborations share
            only the agreed summary below — never contacts, targets, deals, or
            financials across clients. Every participating client must record
            explicit written consent AND an Admin must complete conflict and
            confidentiality review before any handoff is unlocked.
          </div>

          <div className="panel" style={{ display: "grid", gap: ".75rem" }}>
            <details>
              <summary>Propose multi-client collaboration</summary>
              {accessibleClients.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  No other accessible client workspaces are available for
                  collaboration.
                </p>
              ) : (
                <div style={{ display: "grid", gap: ".75rem" }}>
                  <div className="fields">
                    <label>
                      Collaboration title
                      <input
                        value={collabTitle}
                        onChange={(e) => setCollabTitle(e.target.value)}
                        placeholder="Joint automation + vision inspection package"
                      />
                    </label>
                    <label>
                      Collaboration type
                      <select
                        value={collabType}
                        onChange={(e) =>
                          setCollabType(e.target.value as CollabType)
                        }
                      >
                        {COLLAB_TYPE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    Safe shared collaboration scope (do not include confidential client data)
                    <textarea
                      rows={2}
                      value={collabSummary}
                      onChange={(e) => setCollabSummary(e.target.value)}
                    />
                  </label>
                  <div>
                    <span style={{ fontSize: ".78rem", fontWeight: 550 }}>
                      Partner client(s) (authorized workspaces only)
                    </span>
                    <div className="row" style={{ marginTop: ".35rem" }}>
                      {accessibleClients.map((c) => {
                        const checked = collabPartnerIds.includes(c.id);
                        return (
                          <label key={c.id} style={{ display: "inline-flex", alignItems: "center" }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setCollabPartnerIds((prev) =>
                                  e.target.checked
                                    ? [...prev, c.id]
                                    : prev.filter((id) => id !== c.id),
                                )
                              }
                            />
                            {c.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={collabInitialConsent}
                      onChange={(e) => setCollabInitialConsent(e.target.checked)}
                    />
                    Record written consent for the current client now
                  </label>
                  {collabInitialConsent && (
                    <div className="fields">
                      <label>
                        Written consent evidence (required)
                        <input
                          value={collabConsentEvidence}
                          onChange={(e) =>
                            setCollabConsentEvidence(e.target.value)
                          }
                          placeholder="Email approval from founder on 2026-12-15"
                        />
                      </label>
                      <label>
                        Scope boundaries / restrictions (optional)
                        <input
                          value={collabScopeNote}
                          onChange={(e) => setCollabScopeNote(e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                  <div className="row">
                    <button
                      type="button"
                      className="primary"
                      disabled={
                        busy ||
                        !collabTitle.trim() ||
                        collabSummary.trim().length < 10 ||
                        collabPartnerIds.length === 0
                      }
                      onClick={async () => {
                        const res = await execAction(
                          "collab_propose",
                          {
                            title: collabTitle.trim(),
                            summary: collabSummary.trim(),
                            collaborationType: collabType,
                            partnerClientIds: collabPartnerIds,
                            initialConsent: collabInitialConsent,
                            consentEvidence: collabConsentEvidence.trim(),
                            scopeNote: collabScopeNote.trim(),
                          },
                          "Proposed multi-client collaboration (awaiting all client consents and admin review).",
                        );
                        if (res) {
                          setCollabTitle("");
                          setCollabSummary("");
                          setCollabPartnerIds([]);
                          setCollabInitialConsent(false);
                          setCollabConsentEvidence("");
                          setCollabScopeNote("");
                        }
                      }}
                    >
                      Propose Collaboration
                    </button>
                  </div>
                </div>
              )}
            </details>
          </div>

          {collaborations.length === 0 ? (
            <div className="panel">
              <p className="muted" style={{ margin: 0 }}>
                No multi-client collaborations for this workspace yet.
              </p>
            </div>
          ) : (
            collaborations.map((col) => {
              const ci = consentInputs[col.id] ?? {
                evidence: "",
                scopeNote: "",
                participantId: campaign.id,
              };
              const ri = reviewInputs[col.id] ?? {
                conflict: col.adminReview.conflictChecked,
                confidentiality: col.adminReview.confidentialityChecked,
                note: col.adminReview.reviewerNote,
              };
              const allConsented = col.participants.every(
                (p) => p.consentStatus === "consented",
              );
              const linkedEvent = events.find(
                (e) => str(rec(e.data).collabId) === col.id,
              );

              return (
                <div
                  key={col.id}
                  className="panel"
                  style={{ display: "grid", gap: ".75rem" }}
                >
                  <div className="row justify-between">
                    <div className="row">
                      <strong>{col.title}</strong>
                      <span className="gtm-badge subtle">
                        {col.collaborationType.replace(/_/g, " ")}
                      </span>
                      <span
                        className={`gtm-badge ${permissionBadgeStyle(col.status)}`}
                      >
                        {col.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <span className="muted">
                      Updated {formatShortDate(col.updatedAt)}
                    </span>
                  </div>

                  <p className="muted" style={{ margin: 0 }}>
                    {col.summary}
                  </p>

                  {/* Participant consent table */}
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Client</th>
                          <th>Consent Status</th>
                          <th>Consent Evidence</th>
                          <th>Scope Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {col.participants.map((p) => (
                          <tr key={p.clientId}>
                            <td>
                              {p.clientName}
                              {p.clientId === campaign.id ? " (current)" : ""}
                            </td>
                            <td>
                              <span
                                className={`gtm-badge ${permissionBadgeStyle(p.consentStatus)}`}
                              >
                                {p.consentStatus}
                              </span>
                            </td>
                            <td>{p.consentEvidence || "—"}</td>
                            <td>{p.scopeNote || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Record client consent */}
                  <details>
                    <summary>Record or revoke client consent</summary>
                    <div style={{ display: "grid", gap: ".65rem" }}>
                      <div className="fields">
                        {role === "admin" && (
                          <label>
                            Client participant
                            <select
                              value={ci.participantId}
                              onChange={(e) =>
                                setConsentInputs((prev) => ({
                                  ...prev,
                                  [col.id]: {
                                    ...ci,
                                    participantId: e.target.value,
                                  },
                                }))
                              }
                            >
                              {col.participants.map((p) => (
                                <option key={p.clientId} value={p.clientId}>
                                  {p.clientName}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label>
                          Written consent evidence (required to consent)
                          <input
                            value={ci.evidence}
                            onChange={(e) =>
                              setConsentInputs((prev) => ({
                                ...prev,
                                [col.id]: { ...ci, evidence: e.target.value },
                              }))
                            }
                            placeholder="Written client email approval + date"
                          />
                        </label>
                        <label>
                          Scope / confidentiality boundary note
                          <input
                            value={ci.scopeNote}
                            onChange={(e) =>
                              setConsentInputs((prev) => ({
                                ...prev,
                                [col.id]: { ...ci, scopeNote: e.target.value },
                              }))
                            }
                          />
                        </label>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          className="primary"
                          disabled={busy || !ci.evidence.trim()}
                          onClick={() =>
                            void execAction(
                              "collab_consent",
                              {
                                collabId: col.id,
                                ...(role === "admin"
                                  ? { participantClientId: ci.participantId }
                                  : {}),
                                decision: "consented",
                                consentEvidence: ci.evidence.trim(),
                                scopeNote: ci.scopeNote.trim(),
                              },
                              "Recorded client consent.",
                            )
                          }
                        >
                          Record Consent
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void execAction(
                              "collab_consent",
                              {
                                collabId: col.id,
                                ...(role === "admin"
                                  ? { participantClientId: ci.participantId }
                                  : {}),
                                decision: "declined",
                                consentEvidence: ci.evidence.trim(),
                              },
                              "Declined collaboration.",
                            )
                          }
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void execAction(
                              "collab_consent",
                              {
                                collabId: col.id,
                                ...(role === "admin"
                                  ? { participantClientId: ci.participantId }
                                  : {}),
                                decision: "revoked",
                                consentEvidence: ci.evidence.trim(),
                              },
                              "Revoked client consent and paused collaboration.",
                            )
                          }
                        >
                          Revoke Consent
                        </button>
                      </div>
                    </div>
                  </details>

                  {/* Admin conflict & confidentiality review */}
                  <div
                    style={{
                      borderTop: "1px solid var(--border)",
                      paddingTop: ".65rem",
                      display: "grid",
                      gap: ".5rem",
                    }}
                  >
                    <div className="row">
                      <strong>Admin Conflict &amp; Confidentiality Review:</strong>
                      <span
                        className={`gtm-badge ${permissionBadgeStyle(col.adminReview.status)}`}
                      >
                        {col.adminReview.status}
                      </span>
                      {col.adminReview.reviewedBy && (
                        <span className="muted">
                          by {col.adminReview.reviewedBy} on{" "}
                          {formatShortDate(col.adminReview.reviewedAt)}
                        </span>
                      )}
                    </div>
                    {col.adminReview.reviewerNote && (
                      <p className="muted" style={{ margin: 0 }}>
                        Review note: {col.adminReview.reviewerNote}
                      </p>
                    )}

                    {role === "admin" ? (
                      <details>
                        <summary>Complete admin conflict &amp; confidentiality review</summary>
                        <div style={{ display: "grid", gap: ".6rem" }}>
                          <label>
                            <input
                              type="checkbox"
                              checked={ri.conflict}
                              onChange={(e) =>
                                setReviewInputs((prev) => ({
                                  ...prev,
                                  [col.id]: { ...ri, conflict: e.target.checked },
                                }))
                              }
                            />
                            Verified no competitive conflict or exclusion overlap across participating clients
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={ri.confidentiality}
                              onChange={(e) =>
                                setReviewInputs((prev) => ({
                                  ...prev,
                                  [col.id]: {
                                    ...ri,
                                    confidentiality: e.target.checked,
                                  },
                                }))
                              }
                            />
                            Verified confidentiality boundaries and zero unapproved data sharing
                          </label>
                          <label>
                            Admin review note (required)
                            <input
                              value={ri.note}
                              onChange={(e) =>
                                setReviewInputs((prev) => ({
                                  ...prev,
                                  [col.id]: { ...ri, note: e.target.value },
                                }))
                              }
                              placeholder="Reviewed scopes, no overlap in buyer exclusions or pricing"
                            />
                          </label>
                          <div className="row">
                            <button
                              type="button"
                              className="primary"
                              disabled={
                                busy ||
                                !allConsented ||
                                !ri.conflict ||
                                !ri.confidentiality ||
                                ri.note.trim().length < 3
                              }
                              onClick={() =>
                                void execAction(
                                  "collab_admin_review",
                                  {
                                    collabId: col.id,
                                    decision: "approved",
                                    conflictChecked: ri.conflict,
                                    confidentialityChecked: ri.confidentiality,
                                    reviewerNote: ri.note.trim(),
                                  },
                                  "Approved multi-client collaboration after conflict & confidentiality review.",
                                )
                              }
                            >
                              Approve Collaboration
                            </button>
                            <button
                              type="button"
                              disabled={busy || ri.note.trim().length < 3}
                              onClick={() =>
                                void execAction(
                                  "collab_admin_review",
                                  {
                                    collabId: col.id,
                                    decision: "rejected",
                                    conflictChecked: ri.conflict,
                                    confidentialityChecked: ri.confidentiality,
                                    reviewerNote: ri.note.trim(),
                                  },
                                  "Rejected collaboration.",
                                )
                              }
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={busy || ri.note.trim().length < 3}
                              onClick={() =>
                                void execAction(
                                  "collab_admin_review",
                                  {
                                    collabId: col.id,
                                    decision: "revoked",
                                    conflictChecked: ri.conflict,
                                    confidentialityChecked: ri.confidentiality,
                                    reviewerNote: ri.note.trim(),
                                  },
                                  "Revoked admin approval.",
                                )
                              }
                            >
                              Revoke Approval
                            </button>
                          </div>
                        </div>
                      </details>
                    ) : (
                      <p className="muted" style={{ margin: 0 }}>
                        Admin role is required to approve conflict and
                        confidentiality review.
                      </p>
                    )}
                  </div>

                  {/* Gated handoff link */}
                  {col.status === "approved" && linkedEvent && (
                    <div className="row">
                      <button
                        type="button"
                        onClick={() => {
                          setTab("overview");
                          setCategoryFilter("multi_client_collab");
                          openHandoff(linkedEvent, "task");
                        }}
                      >
                        Hand off Approved Collaboration
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
