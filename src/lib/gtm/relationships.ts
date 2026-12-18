import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { saveSetting, setting } from "../db";
import {
  campaignDisplayName,
  clientIdSchema,
  matchesExclusion,
  newTarget,
  sourceDomain,
  type Campaign,
  type Target,
} from "../sales/campaign";
import { loadCampaignPortfolio } from "../sales/onboardingStore";
import { canAccess } from "./access";
import { computeCopyHash, findPlaceholders } from "./engage";
import type { Context, Draft, Item } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
  updateCampaign,
} from "./store";

// =============================================================================
// Public Types & Vocabulary (safe for `import type` in client components)
// =============================================================================

export const RELATIONSHIP_CATEGORIES = [
  "warm_intro",
  "champion_migration",
  "retention_risk",
  "complementary_partner",
  "supplier_ecosystem",
  "lost_deal_reopen",
  "customer_expansion",
  "multi_client_collab",
] as const;
export type RelationshipCategory = (typeof RELATIONSHIP_CATEGORIES)[number];

export const PERMISSION_STATUSES = [
  "unknown",
  "requested",
  "authorized",
  "declined",
  "withdrawn",
] as const;
export type PermissionStatus = (typeof PERMISSION_STATUSES)[number];

export const CONTACT_TYPES = [
  "champion",
  "customer",
  "advisor",
  "partner",
  "supplier",
  "connector",
  "buyer",
] as const;
export type RelationshipContactType = (typeof CONTACT_TYPES)[number];

export const EDGE_RELATIONS = [
  "knows",
  "worked_with",
  "advises",
  "supplies",
  "partners_with",
  "referred_by",
  "champion_at",
  "customer_of",
  "former_colleague",
] as const;
export type RelationshipEdgeRelation = (typeof EDGE_RELATIONS)[number];

export const PARTNER_TYPES = [
  "system_integrator",
  "agency",
  "oem",
  "technology",
  "distributor",
  "consultant",
] as const;
export type ComplementaryPartnerType = (typeof PARTNER_TYPES)[number];

export const SUPPLIER_ROLES = [
  "upstream_supplier",
  "subcontractor",
  "component_vendor",
  "logistics_partner",
  "certification_body",
  "channel_enabler",
] as const;
export type SupplierRole = (typeof SUPPLIER_ROLES)[number];

export const LOSS_REASON_BUCKETS = [
  "budget",
  "timing",
  "competitor",
  "champion_left",
  "missing_capability",
  "no_decision",
  "pricing",
  "other",
] as const;
export type LossReasonBucket = (typeof LOSS_REASON_BUCKETS)[number];

export const EXPANSION_TYPES = [
  "new_business_unit",
  "new_geography",
  "upsell_scope",
  "cross_sell_product",
  "renewal_expansion",
  "referral_from_customer",
] as const;
export type ExpansionType = (typeof EXPANSION_TYPES)[number];

export const COLLAB_TYPES = [
  "co_sell",
  "referral_swap",
  "joint_solution",
  "shared_channel",
  "bundle",
] as const;
export type CollabType = (typeof COLLAB_TYPES)[number];

export const EVENT_STATUSES = [
  "open",
  "permission_pending",
  "ready",
  "handed_off",
  "monitoring",
  "resolved",
  "dismissed",
] as const;
export type RelationshipEventStatus = (typeof EVENT_STATUSES)[number];

export const CONSENT_STATUSES = [
  "pending",
  "consented",
  "declined",
  "revoked",
] as const;
export type CollabConsentStatus = (typeof CONSENT_STATUSES)[number];

export type RelationshipGraphNode = {
  id: string;
  nodeType:
    | "client"
    | "target"
    | "contact"
    | "network_contact"
    | "partner"
    | "supplier";
  label: string;
  organization: string;
  role: string;
  email: string;
  targetId: string;
  permissionStatus: PermissionStatus;
  contactType: string;
  source: string;
  itemId: string;
};

export type RelationshipGraphEdge = {
  id: string;
  fromId: string;
  fromLabel: string;
  toId: string;
  toLabel: string;
  relation: string;
  strength: 1 | 2 | 3;
  permissionStatus: PermissionStatus;
  permissionEvidence: string;
  source: string;
  evidence: string;
  itemId: string;
};

export type IntroPathHop = {
  nodeId: string;
  label: string;
  organization: string;
  role: string;
  permissionStatus: PermissionStatus;
  relation: string;
  strength: number;
  evidence: string;
};

export type IntroPath = {
  targetId: string;
  targetLabel: string;
  hops: IntroPathHop[];
  hopCount: number;
  score: number;
  permissionReady: boolean;
  missingPermissions: string[];
  introducerNodeId: string;
  introducerLabel: string;
  introducerEmail: string;
  introducerPermission: PermissionStatus;
  introducerItemId: string;
};

export type CollabParticipant = {
  clientId: string;
  clientName: string;
  consentStatus: CollabConsentStatus;
  consentEvidence: string;
  consentedBy: string;
  consentedAt: string;
  scopeNote: string;
};

export type CollabAdminReview = {
  status: "pending" | "approved" | "rejected" | "revoked";
  conflictChecked: boolean;
  confidentialityChecked: boolean;
  reviewerNote: string;
  reviewedBy: string;
  reviewedAt: string;
};

export type MultiClientCollabRecord = {
  id: string;
  title: string;
  summary: string;
  collaborationType: CollabType;
  createdByClientId: string;
  participants: CollabParticipant[];
  adminReview: CollabAdminReview;
  status:
    | "awaiting_consent"
    | "awaiting_admin_review"
    | "approved"
    | "rejected"
    | "revoked";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type RelationshipsSummaryPayload = {
  counts: {
    totalEvents: number;
    openEvents: number;
    warmIntros: number;
    championMigrations: number;
    retentionRisks: number;
    partners: number;
    suppliers: number;
    lostDealReopens: number;
    customerExpansions: number;
    collaborations: number;
    authorizedConnectors: number;
    lostDealsMonitored: number;
    wonCustomersTracked: number;
  };
  lastRefreshAt: string;
  lastTickAt: string;
  graph: {
    nodeCount: number;
    edgeCount: number;
    authorizedConnectorCount: number;
    nodes: RelationshipGraphNode[];
    edges: RelationshipGraphEdge[];
  };
  accessibleClients: Array<{ id: string; name: string }>;
  collaborations: MultiClientCollabRecord[];
};

// =============================================================================
// Constants & Helpers
// =============================================================================

const DAILY_TICK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const TIMING_REOPEN_DAYS = 90;
const MAX_COLLAB_RECORDS = 200;
const MAX_GRAPH_PATHS = 20;
const COLLAB_INDEX_KEY = "gtm:relationships:collab_index";

function tickSettingKey(clientId: string): string {
  return `gtm:relationships:tick:${clientId}`;
}

type TickState = {
  lastTickAt?: string;
  lastRefreshAt?: string;
  lastCreated?: number;
  lastUpdated?: number;
};

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function strArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim());
}

const SECRET_PATTERN =
  /\b(?:Bearer\s+[A-Za-z0-9._~+/-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/i;

function assertNoSecrets(...values: Array<string | undefined>): void {
  for (const v of values) {
    if (v && SECRET_PATTERN.test(v)) {
      throw new Problem(
        "Secret or credential token pattern detected and rejected.",
        400,
      );
    }
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const pathLabel =
      issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `${pathLabel}${issue?.message || "Invalid request payload."}`,
      400,
    );
  }
  return parsed.data;
}

function addDaysIsoDate(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function parseIsoMs(iso: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function slug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function normalizeOrgKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(
      /\b(pvt|private|ltd|limited|inc|incorporated|llc|llp|corp|corporation|co|company|group|global|technologies|technology|solutions|services)\b/g,
      "",
    )
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function orgsMatch(a: string, b: string): boolean {
  const na = normalizeOrgKey(a);
  const nb = normalizeOrgKey(b);
  if (!na || !nb || na.length < 3 || nb.length < 3) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function findTarget(campaign: Campaign, targetId: string): Target {
  const found = campaign.targets.find((t) => t.id === targetId);
  if (!found) {
    throw new Problem("Target not found in this client workspace.", 404);
  }
  return found;
}

function findItemByIdAndKind(
  clientItems: Item[],
  kind: string,
  id: string,
  label = "Item",
): Item {
  const found = clientItems.find((i) => i.kind === kind && i.id === id);
  if (!found) {
    throw new Problem(`${label} not found in this client workspace.`, 404);
  }
  return found;
}

function safePermissionStatus(raw: unknown): PermissionStatus {
  const s = str(raw);
  if ((PERMISSION_STATUSES as readonly string[]).includes(s)) {
    return s as PermissionStatus;
  }
  return "unknown";
}

function mapTargetPermission(perm: Target["permission"]): PermissionStatus {
  switch (perm) {
    case "Agreed":
      return "authorized";
    case "Declined":
      return "declined";
    case "Withdrawn":
      return "withdrawn";
    default:
      return "unknown";
  }
}

function getHandoffs(data: Record<string, unknown>): {
  targetId: string;
  taskIds: string[];
  draftIds: string[];
  dealIds: string[];
} {
  const h = rec(data.handoffs);
  return {
    targetId: str(h.targetId),
    taskIds: strArr(h.taskIds),
    draftIds: strArr(h.draftIds),
    dealIds: strArr(h.dealIds),
  };
}

// =============================================================================
// Strict Zod Schemas
// =============================================================================

const isoDateSchema = z.union([z.literal(""), z.iso.date()]);
const optionalHttpsUrl = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .max(500)
    .pipe(z.url({ protocol: /^https$/ })),
]);
const optionalEmail = z.union([
  z.literal(""),
  z.string().trim().max(320).pipe(z.email()),
]);

const emptyPayloadSchema = z.strictObject({});

const contactSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  name: z.string().trim().min(1).max(160),
  organization: z.string().trim().min(1).max(200),
  role: z.string().trim().max(160).default(""),
  previousOrganization: z.string().trim().max(200).default(""),
  previousRole: z.string().trim().max(160).default(""),
  email: optionalEmail.default(""),
  linkedin: optionalHttpsUrl.default(""),
  contactType: z.enum(CONTACT_TYPES).default("connector"),
  targetId: z.string().trim().max(128).default(""),
  introPermission: z.enum(PERMISSION_STATUSES).default("unknown"),
  permissionEvidence: z.string().trim().max(800).default(""),
  source: z.string().trim().min(1).max(160).default("manual"),
  evidence: z.string().trim().max(1000).default(""),
  notes: z.string().trim().max(2000).default(""),
});

const contactPermissionSchema = z.strictObject({
  itemKind: z.enum(["relationship_contact", "contact"]).default("relationship_contact"),
  id: z.string().trim().min(1).max(128),
  introPermission: z.enum(PERMISSION_STATUSES),
  permissionEvidence: z.string().trim().max(800).default(""),
});

const idSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const edgeSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  fromId: z.string().trim().min(1).max(160),
  fromLabel: z.string().trim().min(1).max(160),
  toId: z.string().trim().min(1).max(160),
  toLabel: z.string().trim().min(1).max(160),
  relation: z.enum(EDGE_RELATIONS),
  strength: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  permissionStatus: z.enum(PERMISSION_STATUSES).default("unknown"),
  permissionEvidence: z.string().trim().max(800).default(""),
  targetId: z.string().trim().max(128).default(""),
  source: z.string().trim().min(1).max(160).default("manual"),
  evidence: z.string().trim().min(1).max(1000),
});

const discoverPathsSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional(),
  authorizedOnly: z.boolean().default(false),
  maxHops: z.number().int().min(1).max(4).default(3),
});

const introDraftSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  introducerNodeId: z.string().trim().min(1).max(160),
  introducerLabel: z.string().trim().min(1).max(160),
  introducerEmail: optionalEmail.default(""),
  introducerItemId: z.string().trim().max(128).default(""),
  pathSummary: z.string().trim().min(1).max(1000),
  contextNote: z.string().trim().max(1200).default(""),
  draftKind: z.enum(["warm_intro", "permission_request"]).default("warm_intro"),
  due: isoDateSchema.default(""),
});

const championMigrationSchema = z.strictObject({
  contactId: z.string().trim().max(128).optional(),
  contactKind: z.enum(["contact", "relationship_contact"]).optional(),
  championName: z.string().trim().min(1).max(160),
  championEmail: optionalEmail.default(""),
  previousOrganization: z.string().trim().min(1).max(200),
  previousRole: z.string().trim().max(160).default(""),
  previousTargetId: z.string().trim().max(128).default(""),
  newOrganization: z.string().trim().min(1).max(200),
  newWebsite: optionalHttpsUrl.default(""),
  newRole: z.string().trim().max(160).default(""),
  effectiveDate: isoDateSchema.default(""),
  evidence: z.string().trim().min(3).max(1200),
  source: z.string().trim().min(1).max(160).default("manual"),
});

const partnerSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  organization: z.string().trim().min(1).max(200),
  website: optionalHttpsUrl.default(""),
  partnerType: z.enum(PARTNER_TYPES),
  sharedIcp: z.string().trim().min(2).max(500),
  complementaryOffer: z.string().trim().min(2).max(600),
  mutualValue: z.string().trim().min(2).max(800),
  contactName: z.string().trim().max(160).default(""),
  contactEmail: optionalEmail.default(""),
  permissionStatus: z.enum(PERMISSION_STATUSES).default("unknown"),
  permissionEvidence: z.string().trim().max(800).default(""),
  evidence: z.string().trim().min(3).max(1200),
  source: z.string().trim().min(1).max(160).default("manual"),
  due: isoDateSchema.default(""),
});

const supplierSaveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  organization: z.string().trim().min(1).max(200),
  website: optionalHttpsUrl.default(""),
  supplierRole: z.enum(SUPPLIER_ROLES),
  linkedTargetId: z.string().trim().max(128).default(""),
  ecosystemOpportunity: z.string().trim().min(3).max(1000),
  contactName: z.string().trim().max(160).default(""),
  contactEmail: optionalEmail.default(""),
  permissionStatus: z.enum(PERMISSION_STATUSES).default("unknown"),
  permissionEvidence: z.string().trim().max(800).default(""),
  evidence: z.string().trim().min(3).max(1200),
  source: z.string().trim().min(1).max(160).default("manual"),
  addToGraph: z.boolean().default(true),
  due: isoDateSchema.default(""),
});

const lostDealMonitorSchema = z.strictObject({
  dealId: z.string().trim().min(1).max(128),
  changedCircumstance: z.string().trim().min(3).max(1000),
  evidence: z.string().trim().min(3).max(1200),
  source: z.string().trim().min(1).max(160).default("manual"),
  due: isoDateSchema.default(""),
});

const customerExpansionSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  dealId: z.string().trim().max(128).default(""),
  expansionType: z.enum(EXPANSION_TYPES),
  summary: z.string().trim().min(3).max(1200),
  estimatedValueInr: z.number().finite().min(0).max(1_000_000_000).nullable().default(null),
  evidence: z.string().trim().min(3).max(1200),
  source: z.string().trim().min(1).max(160).default("manual"),
  due: isoDateSchema.default(""),
});

const eventStatusSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  status: z.enum(EVENT_STATUSES),
  due: isoDateSchema.optional(),
  note: z.string().trim().max(1000).optional(),
});

const collabProposeSchema = z.strictObject({
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(10).max(1500),
  collaborationType: z.enum(COLLAB_TYPES),
  partnerClientIds: z.array(clientIdSchema).min(1).max(5),
  initialConsent: z.boolean().default(false),
  consentEvidence: z.string().trim().max(800).default(""),
  scopeNote: z.string().trim().max(500).default(""),
});

const collabConsentSchema = z.strictObject({
  collabId: z.string().trim().min(1).max(128),
  participantClientId: clientIdSchema.optional(),
  decision: z.enum(["consented", "declined", "revoked"]),
  consentEvidence: z.string().trim().max(800).default(""),
  scopeNote: z.string().trim().max(500).default(""),
});

const collabAdminReviewSchema = z.strictObject({
  collabId: z.string().trim().min(1).max(128),
  decision: z.enum(["approved", "rejected", "revoked"]),
  conflictChecked: z.boolean(),
  confidentialityChecked: z.boolean(),
  reviewerNote: z.string().trim().min(3).max(1200),
});

const handoffTargetSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(128),
  company: z.string().trim().min(1).max(200),
  source: z
    .string()
    .trim()
    .max(500)
    .pipe(z.url({ protocol: /^https$/ })),
  angle: z.string().trim().min(3).max(1200),
  buyer: z.string().trim().max(300).default(""),
});

const handoffTaskSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(2).max(240),
  owner: z.enum(["staff", "client"]).default("staff"),
  due: isoDateSchema.default(""),
  note: z.string().trim().max(2000).default(""),
});

const handoffDraftSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(128),
  channel: z.enum(["email", "linkedin", "whatsapp"]).default("email"),
  messageType: z.enum(["introduction", "outreach"]).default("introduction"),
  draftKind: z.enum(["warm_intro", "permission_request", "outreach"]).default("outreach"),
  targetId: z.string().trim().max(128).default(""),
  recipientName: z.string().trim().max(160).default(""),
  recipientEmail: optionalEmail.default(""),
  subject: z.string().trim().min(2).max(240),
  body: z.string().trim().min(10).max(8000),
});

const handoffDealSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(128),
  targetId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(2).max(200),
  value: z.number().finite().min(0).max(1_000_000_000).default(0),
  attribution: z.enum(["sourced", "influenced"]).default("influenced"),
  source: z.string().trim().min(1).max(120).default("relationships"),
  nextStep: z.string().trim().max(500).default(""),
  due: isoDateSchema.default(""),
  reopenExisting: z.boolean().default(false),
});

// =============================================================================
// Graph Construction & BFS Path Discovery (100% Client-Scoped, Local)
// =============================================================================

function buildRelationshipGraph(
  campaign: Campaign,
  clientItems: Item[],
): {
  nodes: RelationshipGraphNode[];
  edges: RelationshipGraphEdge[];
} {
  const clientNodeId = `client:${campaign.id}`;
  const clientName = campaignDisplayName(campaign);

  const nodeMap = new Map<string, RelationshipGraphNode>();
  const edges: RelationshipGraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (node: RelationshipGraphNode) => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, node);
    }
  };

  const addEdge = (edge: RelationshipGraphEdge) => {
    const key = `${edge.fromId}|${edge.relation}|${edge.toId}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(edge);
  };

  // 1. Root client node
  addNode({
    id: clientNodeId,
    nodeType: "client",
    label: clientName,
    organization: clientName,
    role: "Client Organization",
    email: "",
    targetId: "",
    permissionStatus: "authorized",
    contactType: "client",
    source: "campaign",
    itemId: "",
  });

  // 2. Campaign targets
  const targetById = new Map<string, Target>();
  for (const t of campaign.targets) {
    targetById.set(t.id, t);
    const tNodeId = `target:${t.id}`;
    addNode({
      id: tNodeId,
      nodeType: "target",
      label: t.company,
      organization: t.company,
      role: t.buyer || t.review,
      email: "",
      targetId: t.id,
      permissionStatus: mapTargetPermission(t.permission),
      contactType: "target",
      source: "campaign",
      itemId: "",
    });
  }

  // 3. Existing CRM contacts (`kind: "contact"` from Discover)
  for (const c of clientItems) {
    if (c.kind !== "contact") continue;
    const d = rec(c.data);
    const target = c.targetId ? targetById.get(c.targetId) : undefined;
    const nodeId = `contact:${c.id}`;
    const perm = safePermissionStatus(d.introPermission);
    const committeeRole = str(d.committeeRole, "contact");
    addNode({
      id: nodeId,
      nodeType: "contact",
      label: c.title,
      organization: target?.company || str(d.organization),
      role: str(d.role) || committeeRole,
      email: str(d.email),
      targetId: c.targetId,
      permissionStatus: perm,
      contactType: committeeRole,
      source: str(d.source, "discover"),
      itemId: c.id,
    });
    if (target) {
      addEdge({
        id: `auto:contact:${c.id}`,
        fromId: nodeId,
        fromLabel: c.title,
        toId: `target:${target.id}`,
        toLabel: target.company,
        relation: committeeRole === "champion" ? "champion_at" : "worked_with",
        strength: committeeRole === "champion" ? 3 : 2,
        permissionStatus: perm,
        permissionEvidence: str(d.permissionEvidence),
        source: "crm_contact",
        evidence: str(d.evidence, `Contact at ${target.company}`),
        itemId: c.id,
      });
    }
  }

  // 4. Authorized network contacts (`kind: "relationship_contact"`)
  const wonTargetIds = new Set(
    clientItems
      .filter((i) => i.kind === "deal" && i.status === "won" && i.targetId)
      .map((i) => i.targetId),
  );

  for (const rc of clientItems) {
    if (rc.kind !== "relationship_contact") continue;
    const d = rec(rc.data);
    const nodeId = `net:${rc.id}`;
    const perm = safePermissionStatus(d.introPermission);
    const org = str(d.organization);
    const cType = str(d.contactType, "connector");
    addNode({
      id: nodeId,
      nodeType: "network_contact",
      label: rc.title,
      organization: org,
      role: str(d.role),
      email: str(d.email),
      targetId: rc.targetId,
      permissionStatus: perm,
      contactType: cType,
      source: str(d.source, "manual"),
      itemId: rc.id,
    });

    // Connect client -> network contact (they are in client's relationship network)
    addEdge({
      id: `auto:client-net:${rc.id}`,
      fromId: clientNodeId,
      fromLabel: clientName,
      toId: nodeId,
      toLabel: rc.title,
      relation:
        cType === "customer"
          ? "customer_of"
          : cType === "partner"
            ? "partners_with"
            : cType === "supplier"
              ? "supplies"
              : cType === "advisor"
                ? "advises"
                : "knows",
      strength: perm === "authorized" ? 3 : 2,
      permissionStatus: perm,
      permissionEvidence: str(d.permissionEvidence),
      source: str(d.source, "manual"),
      evidence: str(d.evidence, `${rc.title} (${cType}) in client network`),
      itemId: rc.id,
    });

    // Link network contact to target if targetId or org matches
    if (rc.targetId && targetById.has(rc.targetId)) {
      const t = targetById.get(rc.targetId)!;
      addEdge({
        id: `auto:net-target:${rc.id}`,
        fromId: nodeId,
        fromLabel: rc.title,
        toId: `target:${t.id}`,
        toLabel: t.company,
        relation: cType === "champion" ? "champion_at" : "worked_with",
        strength: 3,
        permissionStatus: perm,
        permissionEvidence: str(d.permissionEvidence),
        source: str(d.source, "manual"),
        evidence: str(d.evidence, `${rc.title} works with ${t.company}`),
        itemId: rc.id,
      });
    } else if (org) {
      for (const t of campaign.targets) {
        if (orgsMatch(org, t.company)) {
          addEdge({
            id: `auto:net-org:${rc.id}:${t.id}`,
            fromId: nodeId,
            fromLabel: rc.title,
            toId: `target:${t.id}`,
            toLabel: t.company,
            relation: cType === "champion" ? "champion_at" : "worked_with",
            strength: 2,
            permissionStatus: perm,
            permissionEvidence: str(d.permissionEvidence),
            source: "org_match",
            evidence: `${rc.title} organization (${org}) matches ${t.company}`,
            itemId: rc.id,
          });
        }
      }
    }

    // If contact has previousOrganization matching a target, record former_colleague link
    const prevOrg = str(d.previousOrganization);
    if (prevOrg) {
      for (const t of campaign.targets) {
        if (orgsMatch(prevOrg, t.company)) {
          addEdge({
            id: `auto:net-prev:${rc.id}:${t.id}`,
            fromId: nodeId,
            fromLabel: rc.title,
            toId: `target:${t.id}`,
            toLabel: t.company,
            relation: "former_colleague",
            strength: 2,
            permissionStatus: perm,
            permissionEvidence: str(d.permissionEvidence),
            source: "career_history",
            evidence: `${rc.title} previously at ${prevOrg}`,
            itemId: rc.id,
          });
        }
      }
    }
  }

  // 5. Won customer targets are connected to client as customer_of
  for (const tid of wonTargetIds) {
    const t = targetById.get(tid);
    if (!t) continue;
    addEdge({
      id: `auto:won:${tid}`,
      fromId: clientNodeId,
      fromLabel: clientName,
      toId: `target:${tid}`,
      toLabel: t.company,
      relation: "customer_of",
      strength: 3,
      permissionStatus: mapTargetPermission(t.permission),
      permissionEvidence: t.permissionEvidence,
      source: "crm_won_deal",
      evidence: `Existing won customer: ${t.company}`,
      itemId: "",
    });
  }

  // 6. Explicit relationship edges (`kind: "relationship_edge"`)
  for (const e of clientItems) {
    if (e.kind !== "relationship_edge" || e.status === "withdrawn") continue;
    const d = rec(e.data);
    const fromId = str(d.fromId);
    const toId = str(d.toId);
    const fromLabel = str(d.fromLabel);
    const toLabel = str(d.toLabel);
    if (!fromId || !toId) continue;

    if (!nodeMap.has(fromId)) {
      addNode({
        id: fromId,
        nodeType: fromId.startsWith("supplier:")
          ? "supplier"
          : fromId.startsWith("partner:")
            ? "partner"
            : "network_contact",
        label: fromLabel || fromId,
        organization: fromLabel || fromId,
        role: "",
        email: "",
        targetId: "",
        permissionStatus: safePermissionStatus(d.permissionStatus),
        contactType: "connector",
        source: str(d.source, "manual"),
        itemId: e.id,
      });
    }
    if (!nodeMap.has(toId)) {
      addNode({
        id: toId,
        nodeType: toId.startsWith("supplier:")
          ? "supplier"
          : toId.startsWith("partner:")
            ? "partner"
            : "network_contact",
        label: toLabel || toId,
        organization: toLabel || toId,
        role: "",
        email: "",
        targetId: "",
        permissionStatus: "unknown",
        contactType: "connector",
        source: str(d.source, "manual"),
        itemId: e.id,
      });
    }

    const strengthRaw = num(d.strength, 2);
    const strength: 1 | 2 | 3 =
      strengthRaw >= 3 ? 3 : strengthRaw <= 1 ? 1 : 2;

    addEdge({
      id: e.id,
      fromId,
      fromLabel: fromLabel || nodeMap.get(fromId)?.label || fromId,
      toId,
      toLabel: toLabel || nodeMap.get(toId)?.label || toId,
      relation: str(d.relation, "knows"),
      strength,
      permissionStatus: safePermissionStatus(d.permissionStatus),
      permissionEvidence: str(d.permissionEvidence),
      source: str(d.source, "manual"),
      evidence: str(d.evidence),
      itemId: e.id,
    });
  }

  // 7. Knowledge graph_links (strictly client-scoped, already role-filtered)
  for (const gl of clientItems) {
    if (gl.kind !== "graph_link") continue;
    const d = rec(gl.data);
    const fromId = str(d.fromId);
    const toId = str(d.toId);
    if (!fromId || !toId) continue;
    if (!nodeMap.has(fromId) || !nodeMap.has(toId)) continue;
    addEdge({
      id: `kg:${gl.id}`,
      fromId,
      fromLabel: str(d.fromLabel) || nodeMap.get(fromId)!.label,
      toId,
      toLabel: str(d.toLabel) || nodeMap.get(toId)!.label,
      relation: str(d.relation, "related_to"),
      strength: 1,
      permissionStatus: "unknown",
      permissionEvidence: "",
      source: "knowledge_graph",
      evidence: str(d.evidence, "Linked in Knowledge graph"),
      itemId: gl.id,
    });
  }

  return { nodes: Array.from(nodeMap.values()), edges };
}

function discoverIntroPaths(
  campaign: Campaign,
  clientItems: Item[],
  options: { targetId?: string; authorizedOnly: boolean; maxHops: number },
): IntroPath[] {
  const { nodes, edges } = buildRelationshipGraph(campaign, clientItems);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const clientNodeId = `client:${campaign.id}`;

  // Undirected adjacency list for warm path traversal
  const adj = new Map<
    string,
    Array<{ neighborId: string; edge: RelationshipGraphEdge }>
  >();
  for (const e of edges) {
    if (e.permissionStatus === "declined" || e.permissionStatus === "withdrawn") {
      continue;
    }
    if (!adj.has(e.fromId)) adj.set(e.fromId, []);
    if (!adj.has(e.toId)) adj.set(e.toId, []);
    adj.get(e.fromId)!.push({ neighborId: e.toId, edge: e });
    adj.get(e.toId)!.push({ neighborId: e.fromId, edge: e });
  }

  const candidateTargets = options.targetId
    ? campaign.targets.filter((t) => t.id === options.targetId)
    : campaign.targets.filter((t) => t.review !== "Excluded");

  const results: IntroPath[] = [];

  for (const target of candidateTargets) {
    const goalNodeId = `target:${target.id}`;
    if (!nodeMap.has(goalNodeId)) continue;

    // BFS up to maxHops from clientNodeId to goalNodeId
    type QueueEntry = {
      nodeId: string;
      visited: Set<string>;
      steps: Array<{ nodeId: string; edge: RelationshipGraphEdge | null }>;
    };

    const queue: QueueEntry[] = [
      {
        nodeId: clientNodeId,
        visited: new Set([clientNodeId]),
        steps: [{ nodeId: clientNodeId, edge: null }],
      },
    ];

    let foundForTarget = 0;
    while (queue.length > 0 && foundForTarget < 5) {
      const cur = queue.shift()!;
      const depth = cur.steps.length - 1;
      if (depth >= options.maxHops) continue;

      const neighbors = adj.get(cur.nodeId) ?? [];
      for (const { neighborId, edge } of neighbors) {
        if (cur.visited.has(neighborId)) continue;
        const nextNode = nodeMap.get(neighborId);
        if (!nextNode) continue;

        // Skip declined/withdrawn intermediate connectors
        if (
          neighborId !== goalNodeId &&
          (nextNode.permissionStatus === "declined" ||
            nextNode.permissionStatus === "withdrawn")
        ) {
          continue;
        }

        const nextSteps = [...cur.steps, { nodeId: neighborId, edge }];

        if (neighborId === goalNodeId) {
          // Only keep warm paths with at least 1 intermediate connector (hopCount >= 2)
          // OR direct authorized customer_of/partner link
          const hopCount = nextSteps.length - 1;
          if (hopCount < 2) continue;

          const hops: IntroPathHop[] = nextSteps.map((s) => {
            const n = nodeMap.get(s.nodeId)!;
            return {
              nodeId: n.id,
              label: n.label,
              organization: n.organization,
              role: n.role,
              permissionStatus: n.permissionStatus,
              relation: s.edge?.relation || "",
              strength: s.edge?.strength || 0,
              evidence: s.edge?.evidence || "",
            };
          });

          // Check permissions along intermediate nodes & edges
          const intermediates = nextSteps.slice(1, -1);
          const missingPermissions: string[] = [];
          let strengthSum = 0;

          for (let i = 1; i < nextSteps.length; i++) {
            const st = nextSteps[i];
            if (st.edge) strengthSum += st.edge.strength;
          }

          for (const inter of intermediates) {
            const n = nodeMap.get(inter.nodeId)!;
            const edgePerm = inter.edge?.permissionStatus;
            const ok =
              n.permissionStatus === "authorized" || edgePerm === "authorized";
            if (!ok) {
              missingPermissions.push(n.label);
            }
          }

          const permissionReady = missingPermissions.length === 0;
          if (options.authorizedOnly && !permissionReady) continue;

          // Primary introducer is the last intermediate connector closest to the target
          const introStep = intermediates[intermediates.length - 1];
          const introNode = nodeMap.get(introStep.nodeId)!;

          const avgStrength = strengthSum / Math.max(1, hopCount);
          const score = Math.min(
            100,
            Math.round(
              (permissionReady ? 55 : 25) +
                avgStrength * 12 +
                Math.max(0, 4 - hopCount) * 8,
            ),
          );

          results.push({
            targetId: target.id,
            targetLabel: target.company,
            hops,
            hopCount,
            score,
            permissionReady,
            missingPermissions,
            introducerNodeId: introNode.id,
            introducerLabel: introNode.label,
            introducerEmail: introNode.email,
            introducerPermission: introNode.permissionStatus,
            introducerItemId: introNode.itemId,
          });
          foundForTarget++;
          continue;
        }

        const nextVisited = new Set(cur.visited);
        nextVisited.add(neighborId);
        queue.push({
          nodeId: neighborId,
          visited: nextVisited,
          steps: nextSteps,
        });
      }
    }
  }

  return results
    .sort((a, b) => {
      if (a.permissionReady !== b.permissionReady) {
        return a.permissionReady ? -1 : 1;
      }
      if (b.score !== a.score) return b.score - a.score;
      return a.hopCount - b.hopCount;
    })
    .slice(0, MAX_GRAPH_PATHS);
}

// =============================================================================
// Loss Reason Classifier & Local CRM/Signal Monitor (Refresh + Daily Tick)
// =============================================================================

function classifyLossReason(reason: string): LossReasonBucket {
  const r = reason.toLowerCase();
  if (/\b(budget|fund|freeze|frozen|capex|opex|no money|afford)\b/.test(r)) {
    return "budget";
  }
  if (/\b(timing|later|next quarter|q[1-4]|not now|delay|postpone|roadmap|busy)\b/.test(r)) {
    return "timing";
  }
  if (/\b(competitor|incumbent|chose|went with|existing vendor|alternative)\b/.test(r)) {
    return "competitor";
  }
  if (/\b(champion|sponsor|left|departed|resigned|reorg|layoff|turnover)\b/.test(r)) {
    return "champion_left";
  }
  if (/\b(feature|capability|certif|iso|compliance|missing|cannot|gap|integration)\b/.test(r)) {
    return "missing_capability";
  }
  if (/\b(price|pricing|expensive|cost|margin|discount|rate)\b/.test(r)) {
    return "pricing";
  }
  if (/\b(no decision|ghost|unresponsive|stalled|status quo|silent)\b/.test(r)) {
    return "no_decision";
  }
  return "other";
}

function upsertDeduplicatedEvent(
  clientId: string,
  existingEvents: Item[],
  dedupeKey: string,
  draft: Draft & { data: Record<string, unknown> },
  latestEvidenceMs: number,
): { action: "created" | "updated" | "skipped"; item?: Item } {
  const existing = existingEvents.find(
    (e) => str(rec(e.data).dedupeKey) === dedupeKey,
  );
  if (existing) {
    const existingData = rec(existing.data);
    // Respect manual dismissal/resolution unless genuinely newer evidence arrived
    if (existing.status === "dismissed" || existing.status === "resolved") {
      const prevEvidenceMs = parseIsoMs(str(existingData.latestEvidenceAt));
      if (latestEvidenceMs <= prevEvidenceMs) {
        return { action: "skipped" };
      }
    }
    const prevEvidence = strArr(existingData.evidence);
    const nextEvidence = strArr(draft.data.evidence);
    if (
      prevEvidence.join("|") === nextEvidence.join("|") &&
      str(existingData.text) === str(draft.data.text)
    ) {
      return { action: "skipped" };
    }

    const merged = put(
      clientId,
      {
        kind: "relationship_event",
        targetId: draft.targetId ?? existing.targetId,
        title: draft.title,
        status:
          existing.status === "handed_off" ? "handed_off" : draft.status || existing.status,
        due: draft.due ?? existing.due,
        data: {
          ...existingData,
          ...draft.data,
          dedupeKey,
          handoffs: getHandoffs(existingData),
        },
      },
      existing.id,
    );
    return { action: "updated", item: merged };
  }

  const created = put(clientId, {
    kind: "relationship_event",
    targetId: draft.targetId || "",
    title: draft.title,
    status: draft.status || "open",
    due: draft.due || "",
    data: {
      ...draft.data,
      dedupeKey,
      handoffs: { targetId: "", taskIds: [], draftIds: [], dealIds: [] },
    },
  });
  existingEvents.push(created);
  return { action: "created", item: created };
}

function refreshRelationships(
  ctx: Context,
  options: { mode: "manual" | "daily_tick" },
): {
  created: number;
  updated: number;
  scanned: {
    lostDeals: number;
    wonCustomers: number;
    signals: number;
    contacts: number;
    radarItems: number;
  };
  events: Item[];
} {
  const clientId = ctx.campaign.id;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const sourceTag = options.mode === "daily_tick" ? "daily_tick" : "crm_signals";

  // STRICT role filtering before reading any auxiliary data
  const visibleItems = filterItemsForRole(items(clientId), ctx.role);
  const existingEvents = visibleItems.filter(
    (i) => i.kind === "relationship_event",
  );
  const deals = visibleItems.filter((i) => i.kind === "deal");
  const signals = visibleItems.filter((i) => i.kind === "signal");
  const contacts = visibleItems.filter((i) => i.kind === "contact");
  const relContacts = visibleItems.filter(
    (i) => i.kind === "relationship_contact",
  );
  const messages = visibleItems.filter((i) => i.kind === "message");
  const activities = visibleItems.filter((i) => i.kind === "activity");
  const opportunities = visibleItems.filter((i) => i.kind === "opportunity");
  const passports = visibleItems.filter(
    (i) =>
      (i.kind === "passport" || i.kind === "knowledge") &&
      i.status === "approved",
  );

  const targetById = new Map(ctx.campaign.targets.map((t) => [t.id, t]));
  let created = 0;
  let updated = 0;
  const touched: Item[] = [];

  const recordResult = (res: {
    action: "created" | "updated" | "skipped";
    item?: Item;
  }) => {
    if (res.action === "created") created++;
    if (res.action === "updated") updated++;
    if (res.item) touched.push(res.item);
  };

  // -------------------------------------------------------------------------
  // 1. Lost-Deal Reason Monitoring & Reopen Triggers on Changed Circumstances
  // -------------------------------------------------------------------------
  const lostDeals = deals.filter((d) => d.status === "lost");
  for (const deal of lostDeals) {
    const dd = rec(deal.data);
    const lossReason = str(dd.lossReason, "Unspecified loss reason");
    const bucket = classifyLossReason(lossReason);
    const lostAtIso = str(dd.lostAt) || deal.updatedAt;
    const lostAtMs = parseIsoMs(lostAtIso);
    const target = deal.targetId ? targetById.get(deal.targetId) : undefined;
    const company = target?.company || deal.title;

    const evidence: string[] = [];
    let latestEvidenceMs = lostAtMs;

    // Check newer signals on this target
    for (const sig of signals) {
      if (!deal.targetId || sig.targetId !== deal.targetId) continue;
      const sd = rec(sig.data);
      const obsMs = parseIsoMs(str(sd.observedAt) || sig.createdAt);
      if (obsMs <= lostAtMs) continue;
      const cat = str(sd.category);
      const relevant =
        (bucket === "budget" && (cat === "funding" || cat === "expansion")) ||
        (bucket === "champion_left" && (cat === "leadership" || cat === "hiring")) ||
        (bucket === "timing" &&
          (cat === "rfp_tender" || cat === "expansion" || cat === "hiring" || cat === "dormant_recovery")) ||
        cat === "rfp_tender" ||
        cat === "funding" ||
        cat === "leadership" ||
        cat === "dormant_recovery";
      if (relevant) {
        evidence.push(`Signal (${cat}): ${sig.title} — ${str(sd.evidence).slice(0, 180)}`);
        if (obsMs > latestEvidenceMs) latestEvidenceMs = obsMs;
      }
    }

    // Check newer inbound messages on this target
    for (const msg of messages) {
      if (msg.status !== "received" || !deal.targetId || msg.targetId !== deal.targetId) {
        continue;
      }
      const md = rec(msg.data);
      const recMs = parseIsoMs(str(md.receivedAt) || msg.createdAt);
      if (recMs <= lostAtMs) continue;
      const intent = str(md.intent);
      if (intent === "positive" || intent === "meeting" || intent === "question" || intent === "referral") {
        evidence.push(`Inbound reply (${intent}): ${msg.title}`);
        if (recMs > latestEvidenceMs) latestEvidenceMs = recMs;
      }
    }

    // Check newer Radar opportunities on this target/company
    for (const opp of opportunities) {
      const od = rec(opp.data);
      const oppMs = parseIsoMs(str(od.discoveredAt) || opp.createdAt);
      if (oppMs <= lostAtMs) continue;
      const matches =
        (deal.targetId && opp.targetId === deal.targetId) ||
        (company && orgsMatch(str(od.organization), company));
      if (matches) {
        evidence.push(`Radar opportunity (${str(od.type)}): ${opp.title}`);
        if (oppMs > latestEvidenceMs) latestEvidenceMs = oppMs;
      }
    }

    // Check newly approved capabilities if lost due to missing_capability
    if (bucket === "missing_capability") {
      for (const p of passports) {
        const pd = rec(p.data);
        const appMs = parseIsoMs(str(pd.approvedAt) || p.updatedAt);
        if (appMs > lostAtMs) {
          evidence.push(`Approved ${p.kind} updated after loss: ${p.title}`);
          if (appMs > latestEvidenceMs) latestEvidenceMs = appMs;
        }
      }
    }

    // Check elapsed timing/budget cycle window (>= 90 days)
    const daysSinceLoss = lostAtMs > 0 ? Math.floor((now - lostAtMs) / (24 * 60 * 60 * 1000)) : 0;
    if (
      (bucket === "timing" || bucket === "budget" || bucket === "no_decision") &&
      daysSinceLoss >= TIMING_REOPEN_DAYS
    ) {
      evidence.push(
        `Timing window elapsed: ${daysSinceLoss} days since deal lost (${lostAtIso.slice(0, 10)}) with reason "${lossReason}".`,
      );
      if (now > latestEvidenceMs) latestEvidenceMs = now;
    }

    if (evidence.length === 0) continue;

    const dedupeKey = `lost_deal_reopen:${deal.id}`;
    const text = `Lost deal "${deal.title}" (${company}) lost for "${lossReason}" (${bucket}) has ${evidence.length} new circumstance trigger(s): ${evidence[0]}`;
    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: deal.targetId,
          title: `Reopen candidate: ${deal.title}`,
          status: "open",
          due: addDaysIsoDate(7),
          data: {
            category: "lost_deal_reopen",
            severity: evidence.length >= 2 ? "high" : "medium",
            text,
            source: sourceTag,
            evidence: evidence.slice(0, 8),
            latestEvidenceAt: new Date(latestEvidenceMs).toISOString(),
            reopenMeta: {
              dealId: deal.id,
              dealTitle: deal.title,
              company,
              lossReason,
              lossBucket: bucket,
              lostAt: lostAtIso,
              previousValueInr: num(dd.value, 0),
              daysSinceLoss,
            },
          },
        },
        latestEvidenceMs,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // 2. Existing Customer Expansion Triggers (Won Deals + Signals/Contacts)
  // -------------------------------------------------------------------------
  const wonDeals = deals.filter((d) => d.status === "won");
  for (const deal of wonDeals) {
    if (!deal.targetId) continue;
    const dd = rec(deal.data);
    const wonAtIso = str(dd.wonAt) || deal.updatedAt;
    const wonAtMs = parseIsoMs(wonAtIso);
    const target = targetById.get(deal.targetId);
    const company = target?.company || deal.title;

    const evidence: string[] = [];
    let latestEvidenceMs = wonAtMs;

    for (const sig of signals) {
      if (sig.targetId !== deal.targetId) continue;
      const sd = rec(sig.data);
      const obsMs = parseIsoMs(str(sd.observedAt) || sig.createdAt);
      if (obsMs <= wonAtMs) continue;
      const cat = str(sd.category);
      if (
        cat === "expansion" ||
        cat === "hiring" ||
        cat === "funding" ||
        cat === "product" ||
        cat === "rfp_tender"
      ) {
        evidence.push(`Customer signal (${cat}): ${sig.title}`);
        if (obsMs > latestEvidenceMs) latestEvidenceMs = obsMs;
      }
    }

    const newContacts = contacts.filter(
      (c) => c.targetId === deal.targetId && parseIsoMs(c.createdAt) > wonAtMs,
    );
    if (newContacts.length > 0) {
      evidence.push(
        `${newContacts.length} new stakeholder(s) identified after win: ${newContacts
          .slice(0, 3)
          .map((c) => c.title)
          .join(", ")}`,
      );
      const maxContactMs = Math.max(...newContacts.map((c) => parseIsoMs(c.createdAt)));
      if (maxContactMs > latestEvidenceMs) latestEvidenceMs = maxContactMs;
    }

    for (const msg of messages) {
      if (msg.status !== "received" || msg.targetId !== deal.targetId) continue;
      const md = rec(msg.data);
      const recMs = parseIsoMs(str(md.receivedAt) || msg.createdAt);
      if (recMs <= wonAtMs) continue;
      const intent = str(md.intent);
      if (intent === "positive" || intent === "referral" || intent === "meeting") {
        evidence.push(`Customer inbound reply (${intent}): ${msg.title}`);
        if (recMs > latestEvidenceMs) latestEvidenceMs = recMs;
      }
    }

    for (const act of activities) {
      if (act.targetId !== deal.targetId) continue;
      const actMs = parseIsoMs(act.createdAt);
      if (actMs <= wonAtMs) continue;
      const summary = str(rec(act.data).summary);
      if (/\b(expand|expansion|phase 2|second|new plant|new site|additional|upsell|cross-sell|referral)\b/i.test(summary)) {
        evidence.push(`CRM activity: ${act.title}`);
        if (actMs > latestEvidenceMs) latestEvidenceMs = actMs;
      }
    }

    if (evidence.length === 0) continue;

    const dedupeKey = `customer_expansion:${deal.targetId}`;
    const text = `Existing customer ${company} (won ${wonAtIso.slice(0, 10)}) shows ${evidence.length} expansion signal(s): ${evidence[0]}`;
    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: deal.targetId,
          title: `Expansion opportunity: ${company}`,
          status: "open",
          due: addDaysIsoDate(10),
          data: {
            category: "customer_expansion",
            severity: evidence.length >= 2 ? "high" : "medium",
            text,
            source: sourceTag,
            evidence: evidence.slice(0, 8),
            latestEvidenceAt: new Date(latestEvidenceMs).toISOString(),
            expansionMeta: {
              dealId: deal.id,
              company,
              expansionType: "upsell_scope",
              wonAt: wonAtIso,
              baselineValueInr: num(dd.value, 0),
            },
          },
        },
        latestEvidenceMs,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // 3. Champion Job Migration & Account Retention Risk (Local Signals/Bounces)
  // -------------------------------------------------------------------------
  const activeOrWonTargetIds = new Set(
    deals
      .filter((d) => d.status !== "lost" && d.targetId)
      .map((d) => d.targetId),
  );

  // 3a. Leadership change signals or bounced/role-change replies on targets with champions
  for (const sig of signals) {
    const sd = rec(sig.data);
    if (str(sd.category) !== "leadership" || !sig.targetId) continue;
    const target = targetById.get(sig.targetId);
    if (!target) continue;
    const sigText = `${sig.title} ${str(sd.evidence)}`;
    const isDeparture = /\b(left|depart|exit|resign|stepped down|joined|moved to|new role|former)\b/i.test(
      sigText,
    );
    if (!isDeparture) continue;

    const obsMs = parseIsoMs(str(sd.observedAt) || sig.createdAt);
    const backupContacts = contacts.filter((c) => c.targetId === sig.targetId).length;
    const isRetentionAccount = activeOrWonTargetIds.has(sig.targetId);

    const dedupeKey = `leadership_risk:${sig.id}`;
    const cat: RelationshipCategory = isRetentionAccount
      ? "retention_risk"
      : "champion_migration";
    const text = isRetentionAccount
      ? `Leadership departure signal at active/customer account ${target.company} (${backupContacts} recorded contact(s)). Verify sponsor continuity and multi-thread immediately.`
      : `Leadership move detected at ${target.company}: ${sig.title}. Verify whether a known champion moved into or out of this account.`;

    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: sig.targetId,
          title: isRetentionAccount
            ? `Retention risk: leadership change at ${target.company}`
            : `Champion movement signal: ${target.company}`,
          status: "open",
          due: addDaysIsoDate(3),
          data: {
            category: cat,
            severity: isRetentionAccount && backupContacts <= 1 ? "high" : "medium",
            text,
            source: sourceTag,
            evidence: [
              `Leadership signal: ${sig.title}`,
              str(sd.evidence).slice(0, 240),
              `Backup contacts at account: ${backupContacts}`,
            ].filter(Boolean),
            latestEvidenceAt: new Date(obsMs || now).toISOString(),
            migrationMeta: {
              previousOrganization: target.company,
              previousTargetId: target.id,
              backupContactsCount: backupContacts,
              signalId: sig.id,
            },
          },
        },
        obsMs || now,
      ),
    );
  }

  // 3b. Hard bounce or OOO "no longer with" message on active/won accounts
  for (const msg of messages) {
    if (msg.status !== "received" || !msg.targetId) continue;
    const md = rec(msg.data);
    const body = `${msg.title} ${str(md.body)}`;
    const indicatesLeft =
      md.isHardBounce === true ||
      /\b(no longer with|left the company|last day|moved on|no longer employed)\b/i.test(
        body,
      );
    if (!indicatesLeft) continue;
    const target = targetById.get(msg.targetId);
    if (!target) continue;

    const recMs = parseIsoMs(str(md.receivedAt) || msg.createdAt);
    const isRetentionAccount = activeOrWonTargetIds.has(msg.targetId);
    const backupContacts = contacts.filter((c) => c.targetId === msg.targetId).length;
    const senderLabel = str(md.fromName) || str(md.fromEmail) || "Account contact";

    const dedupeKey = `bounce_departure:${msg.id}`;
    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: msg.targetId,
          title: isRetentionAccount
            ? `Retention risk: ${senderLabel} unreachable at ${target.company}`
            : `Champion departure alert: ${senderLabel} (${target.company})`,
          status: "open",
          due: addDaysIsoDate(3),
          data: {
            category: isRetentionAccount ? "retention_risk" : "champion_migration",
            severity: isRetentionAccount ? "high" : "medium",
            text: `${senderLabel} at ${target.company} triggered a departure/hard-bounce signal. Check where they moved for a warm opportunity and verify backup sponsors (${backupContacts} on record).`,
            source: sourceTag,
            evidence: [
              `Message: ${msg.title}`,
              md.isHardBounce === true
                ? "Hard bounce detected on contact email"
                : "Reply text indicates contact departed",
            ],
            latestEvidenceAt: new Date(recMs || now).toISOString(),
            migrationMeta: {
              championName: senderLabel,
              championEmail: str(md.fromEmail),
              previousOrganization: target.company,
              previousTargetId: target.id,
              backupContactsCount: backupContacts,
              messageId: msg.id,
            },
          },
        },
        recMs || now,
      ),
    );
  }

  // 3c. Single-threaded won customer retention check (won deal with <= 1 recorded contact)
  for (const deal of wonDeals) {
    if (!deal.targetId) continue;
    const target = targetById.get(deal.targetId);
    if (!target) continue;
    const targetContacts = contacts.filter((c) => c.targetId === deal.targetId);
    const targetRelContacts = relContacts.filter(
      (c) => c.targetId === deal.targetId && c.status === "active",
    );
    const totalStakeholders = targetContacts.length + targetRelContacts.length;
    if (totalStakeholders > 1) continue;

    const dedupeKey = `single_threaded_customer:${deal.targetId}`;
    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: deal.targetId,
          title: `Single-threaded retention risk: ${target.company}`,
          status: "monitoring",
          due: addDaysIsoDate(14),
          data: {
            category: "retention_risk",
            severity: totalStakeholders === 0 ? "high" : "medium",
            text: `Won customer ${target.company} has only ${totalStakeholders} recorded active stakeholder(s). Multi-thread an executive sponsor or backup champion to reduce departure churn risk.`,
            source: sourceTag,
            evidence: [
              `Won deal: ${deal.title}`,
              `Active contacts on file: ${totalStakeholders}`,
            ],
            latestEvidenceAt: deal.updatedAt,
            migrationMeta: {
              previousOrganization: target.company,
              previousTargetId: target.id,
              backupContactsCount: totalStakeholders,
            },
          },
        },
        parseIsoMs(deal.updatedAt),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // 4. Complementary Partner Candidates from Existing Radar Opportunities
  // -------------------------------------------------------------------------
  const partnerOpportunities = opportunities.filter((o) => {
    const t = str(rec(o.data).type);
    return (
      (t === "channel_distributor" || t === "exhibition") &&
      o.status !== "archived" &&
      o.status !== "no_bid"
    );
  });

  for (const opp of partnerOpportunities) {
    const od = rec(opp.data);
    const org = str(od.organization) || opp.title;
    const url = str(od.url);
    if (matchesExclusion(ctx.campaign.exclusions, org, url)) continue;

    const dedupeKey = `radar_partner:${opp.id}`;
    const oppMs = parseIsoMs(str(od.discoveredAt) || opp.createdAt);
    const channelMeta = rec(rec(od.categoryMeta).channel);
    const partnerType = str(channelMeta.partnerType, "system_integrator");

    recordResult(
      upsertDeduplicatedEvent(
        clientId,
        existingEvents,
        dedupeKey,
        {
          kind: "relationship_event",
          targetId: opp.targetId || "",
          title: `Partner candidate: ${org}`,
          status: "open",
          due: addDaysIsoDate(14),
          data: {
            category: "complementary_partner",
            severity: "medium",
            text: `Radar surfaced complementary partner candidate ${org} (${partnerType}) serving ${str(od.region) || str(od.country) || "target market"}. ${str(od.summary).slice(0, 260)}`,
            source: "radar_sync",
            evidence: [
              `Radar ${str(od.type)}: ${opp.title}`,
              url ? `Source URL: ${url}` : "",
            ].filter(Boolean),
            latestEvidenceAt: new Date(oppMs || now).toISOString(),
            permissionStatus: "unknown",
            partnerMeta: {
              organization: org,
              website: url,
              partnerType,
              sharedIcp: str(od.region) || str(od.country) || ctx.campaign.market.slice(0, 140),
              complementaryOffer: str(od.summary).slice(0, 240),
              mutualValue: str(channelMeta.channelFitNotes) || "Shared ICP buyer access without competitive overlap",
              radarOpportunityId: opp.id,
            },
          },
        },
        oppMs || now,
      ),
    );
  }

  // Persist refresh / tick timestamp cleanly
  const prevTick = setting<TickState>(tickSettingKey(clientId)) ?? {};
  saveSetting(tickSettingKey(clientId), {
    ...prevTick,
    lastRefreshAt: nowIso,
    ...(options.mode === "daily_tick" ? { lastTickAt: nowIso } : {}),
    lastCreated: created,
    lastUpdated: updated,
  });

  return {
    created,
    updated,
    scanned: {
      lostDeals: lostDeals.length,
      wonCustomers: wonDeals.length,
      signals: signals.length,
      contacts: contacts.length + relContacts.length,
      radarItems: partnerOpportunities.length,
    },
    events: touched,
  };
}

// =============================================================================
// Multi-Client Collaboration Governance (Strict Consent + Admin Review)
// =============================================================================

function loadCollabIndex(): string[] {
  const raw = setting<unknown>(COLLAB_INDEX_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

function loadCollabRecord(collabId: string): MultiClientCollabRecord | null {
  const raw = setting<unknown>(`gtm:relationships:collab:${collabId}`);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as MultiClientCollabRecord;
  if (!r.id || !Array.isArray(r.participants)) return null;
  return r;
}

function computeCollabStatus(
  record: MultiClientCollabRecord,
): MultiClientCollabRecord["status"] {
  if (record.adminReview.status === "revoked") return "revoked";
  if (record.adminReview.status === "rejected") return "rejected";
  if (record.participants.some((p) => p.consentStatus === "revoked")) {
    return "revoked";
  }
  if (record.participants.some((p) => p.consentStatus === "declined")) {
    return "rejected";
  }
  const allConsented =
    record.participants.length >= 2 &&
    record.participants.every(
      (p) => p.consentStatus === "consented" && p.consentEvidence.trim().length > 0,
    );
  if (!allConsented) return "awaiting_consent";
  if (
    record.adminReview.status === "approved" &&
    record.adminReview.conflictChecked &&
    record.adminReview.confidentialityChecked
  ) {
    return "approved";
  }
  return "awaiting_admin_review";
}

function saveCollabAndSyncEvents(record: MultiClientCollabRecord): void {
  record.status = computeCollabStatus(record);
  record.updatedAt = new Date().toISOString();

  saveSetting(`gtm:relationships:collab:${record.id}`, record);

  const idx = loadCollabIndex();
  if (!idx.includes(record.id)) {
    const nextIdx = [record.id, ...idx].slice(0, MAX_COLLAB_RECORDS);
    saveSetting(COLLAB_INDEX_KEY, nextIdx);
  }

  // Sync a strictly sanitized `relationship_event` into each participating client's workspace.
  // Contains ONLY agreed collaboration title/summary, participant names, consent statuses, and review gate status.
  // NEVER writes any client's private targets, contacts, deals, or financials into another client.
  const participantSummary = record.participants
    .map((p) => `${p.clientName}: ${p.consentStatus}`)
    .join(" · ");

  const mappedStatus: RelationshipEventStatus =
    record.status === "approved"
      ? "ready"
      : record.status === "rejected" || record.status === "revoked"
        ? "dismissed"
        : "permission_pending";

  for (const participant of record.participants) {
    const existingList = items(participant.clientId, "relationship_event");
    const existing = existingList.find(
      (i) => str(rec(i.data).collabId) === record.id,
    );
    const prevData = existing ? rec(existing.data) : {};
    const draft: Draft = {
      kind: "relationship_event",
      targetId: "",
      title: `Multi-client collab: ${record.title}`,
      status:
        existing?.status === "handed_off" && record.status === "approved"
          ? "handed_off"
          : mappedStatus,
      due: "",
      data: {
        category: "multi_client_collab",
        severity: record.status === "approved" ? "medium" : "low",
        text: `${record.summary} [Status: ${record.status} | Consents: ${participantSummary} | Admin review: ${record.adminReview.status}]`,
        source: "multi_client_collab",
        evidence: [
          `Collaboration type: ${record.collaborationType}`,
          `Consents: ${participantSummary}`,
          `Admin conflict/confidentiality review: ${record.adminReview.status}`,
        ],
        permissionStatus:
          record.status === "approved"
            ? "authorized"
            : record.status === "revoked"
              ? "withdrawn"
              : record.status === "rejected"
                ? "declined"
                : "requested",
        collabId: record.id,
        collabStatus: record.status,
        handoffs: getHandoffs(prevData),
      },
    };
    if (existing) {
      put(participant.clientId, draft, existing.id);
    } else {
      put(participant.clientId, draft);
    }
  }
}

function listCollaborationsForClient(
  clientId: string,
  role: "admin" | "manager",
): MultiClientCollabRecord[] {
  const ids = loadCollabIndex();
  const out: MultiClientCollabRecord[] = [];
  for (const id of ids) {
    const recCollab = loadCollabRecord(id);
    if (!recCollab) continue;
    if (!recCollab.participants.some((p) => p.clientId === clientId)) continue;
    if (role === "admin") {
      out.push(recCollab);
      continue;
    }
    // Redact other clients' internal consent evidence details for non-admin staff
    out.push({
      ...recCollab,
      participants: recCollab.participants.map((p) =>
        p.clientId === clientId
          ? p
          : {
              ...p,
              consentEvidence: p.consentEvidence
                ? "Written consent on file"
                : "",
              consentedBy: "",
            },
      ),
    });
  }
  return out;
}

function listAccessiblePartnerClients(
  ctx: Context,
): Array<{ id: string; name: string }> {
  const portfolio = loadCampaignPortfolio();
  const all = portfolio.clients ?? [];
  const out: Array<{ id: string; name: string }> = [];
  for (const meta of all) {
    if (meta.id === ctx.campaign.id) continue;
    if (ctx.role === "admin" || canAccess(meta.id, ctx.actor)) {
      out.push({ id: meta.id, name: meta.name });
    }
  }
  return out;
}

function assertCollabApprovedForHandoff(event: Item): void {
  const ed = rec(event.data);
  if (str(ed.category) !== "multi_client_collab") return;
  const collabId = str(ed.collabId);
  const collab = collabId ? loadCollabRecord(collabId) : null;
  if (!collab) {
    throw new Problem("Multi-client collaboration record not found.", 404);
  }
  if (collab.status !== "approved") {
    const missing = collab.participants
      .filter((p) => p.consentStatus !== "consented")
      .map((p) => p.clientName);
    const reason =
      missing.length > 0
        ? `Missing client consent from: ${missing.join(", ")}.`
        : "Admin conflict and confidentiality review approval is required.";
    throw new Problem(
      `Multi-client collaboration cannot be handed off until approved. ${reason}`,
      409,
    );
  }
}

// =============================================================================
// Scheduled Daily Tick (Strictly Local, Zero Cost, No Autonomous Contact)
// =============================================================================

export async function tick(ctx: Context): Promise<void> {
  const clientId = ctx.campaign.id;
  const state = setting<TickState>(tickSettingKey(clientId));
  const lastTickMs = parseIsoMs(state?.lastTickAt || "");
  if (lastTickMs > 0 && Date.now() - lastTickMs < DAILY_TICK_INTERVAL_MS) {
    return;
  }

  const res = refreshRelationships(ctx, { mode: "daily_tick" });
  if (res.created > 0 || res.updated > 0) {
    audit(
      clientId,
      ctx.actor || "system",
      `relationships.tick:${res.created}created:${res.updated}updated`,
    );
  }
}

// =============================================================================
// Action Executor
// =============================================================================

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;
  const visibleItems = filterItemsForRole(items(clientId), ctx.role);

  switch (action) {
    case "summary": {
      parseOrThrow(emptyPayloadSchema, payload);
      const events = visibleItems.filter((i) => i.kind === "relationship_event");
      const deals = visibleItems.filter((i) => i.kind === "deal");
      const graph = buildRelationshipGraph(ctx.campaign, visibleItems);
      const tickState = setting<TickState>(tickSettingKey(clientId)) ?? {};
      const collaborations = listCollaborationsForClient(clientId, ctx.role);
      const accessibleClients = listAccessiblePartnerClients(ctx);

      const countCat = (cat: RelationshipCategory) =>
        events.filter((e) => str(rec(e.data).category) === cat).length;

      const authorizedConnectorCount = graph.nodes.filter(
        (n) =>
          (n.nodeType === "network_contact" || n.nodeType === "contact") &&
          n.permissionStatus === "authorized",
      ).length;

      const summary: RelationshipsSummaryPayload = {
        counts: {
          totalEvents: events.length,
          openEvents: events.filter(
            (e) => e.status !== "resolved" && e.status !== "dismissed",
          ).length,
          warmIntros: countCat("warm_intro"),
          championMigrations: countCat("champion_migration"),
          retentionRisks: countCat("retention_risk"),
          partners: countCat("complementary_partner"),
          suppliers: countCat("supplier_ecosystem"),
          lostDealReopens: countCat("lost_deal_reopen"),
          customerExpansions: countCat("customer_expansion"),
          collaborations: collaborations.length,
          authorizedConnectors: authorizedConnectorCount,
          lostDealsMonitored: deals.filter((d) => d.status === "lost").length,
          wonCustomersTracked: deals.filter((d) => d.status === "won").length,
        },
        lastRefreshAt: tickState.lastRefreshAt || "",
        lastTickAt: tickState.lastTickAt || "",
        graph: {
          nodeCount: graph.nodes.length,
          edgeCount: graph.edges.length,
          authorizedConnectorCount,
          nodes: graph.nodes,
          edges: graph.edges,
        },
        accessibleClients,
        collaborations,
      };
      return summary;
    }

    case "refresh": {
      parseOrThrow(emptyPayloadSchema, payload);
      const result = refreshRelationships(ctx, { mode: "manual" });
      audit(
        clientId,
        ctx.actor,
        `relationships.refresh:${result.created}created:${result.updated}updated`,
      );
      return result;
    }

    case "contact_save": {
      const input = parseOrThrow(contactSaveSchema, payload);
      assertNoSecrets(
        input.name,
        input.organization,
        input.permissionEvidence,
        input.evidence,
        input.notes,
      );
      if (input.targetId) {
        findTarget(ctx.campaign, input.targetId);
      }
      if (input.introPermission === "authorized" && !input.permissionEvidence) {
        throw new Problem(
          "Record written permission evidence before marking a contact as authorized for introductions.",
          400,
        );
      }

      const existing = input.id
        ? findItemByIdAndKind(
            visibleItems,
            "relationship_contact",
            input.id,
            "Relationship contact",
          )
        : undefined;
      const prevData = existing ? rec(existing.data) : {};
      const nowIso = new Date().toISOString();
      const permChanged =
        str(prevData.introPermission) !== input.introPermission ||
        str(prevData.permissionEvidence) !== input.permissionEvidence;

      const saved = put(
        clientId,
        {
          kind: "relationship_contact",
          targetId: input.targetId,
          title: input.name,
          status: existing?.status || "active",
          due: "",
          data: {
            organization: input.organization,
            role: input.role,
            previousOrganization: input.previousOrganization,
            previousRole: input.previousRole,
            email: input.email.toLowerCase(),
            linkedin: input.linkedin,
            contactType: input.contactType,
            introPermission: input.introPermission,
            permissionEvidence: input.permissionEvidence,
            permissionRecordedAt: permChanged
              ? nowIso
              : str(prevData.permissionRecordedAt),
            permissionRecordedBy: permChanged
              ? ctx.actor
              : str(prevData.permissionRecordedBy),
            source: input.source,
            evidence: input.evidence,
            notes: input.notes,
            updatedBy: ctx.actor,
          },
        },
        existing?.id,
      );
      audit(
        clientId,
        ctx.actor,
        existing ? "relationships.contact.update" : "relationships.contact.create",
      );
      return { contact: saved };
    }

    case "contact_permission": {
      const input = parseOrThrow(contactPermissionSchema, payload);
      assertNoSecrets(input.permissionEvidence);
      if (input.introPermission === "authorized" && !input.permissionEvidence) {
        throw new Problem(
          "Permission evidence is required to mark a contact as authorized.",
          400,
        );
      }

      const existing = findItemByIdAndKind(
        visibleItems,
        input.itemKind,
        input.id,
        "Contact",
      );
      const nowIso = new Date().toISOString();
      const saved = put(
        clientId,
        {
          kind: existing.kind,
          targetId: existing.targetId,
          title: existing.title,
          status: existing.status,
          due: existing.due,
          data: {
            ...rec(existing.data),
            introPermission: input.introPermission,
            permissionEvidence: input.permissionEvidence,
            permissionRecordedAt: nowIso,
            permissionRecordedBy: ctx.actor,
          },
        },
        existing.id,
      );
      audit(
        clientId,
        ctx.actor,
        `relationships.permission:${input.introPermission}`,
      );
      return { contact: saved };
    }

    case "contact_delete": {
      const input = parseOrThrow(idSchema, payload);
      const existing = findItemByIdAndKind(
        visibleItems,
        "relationship_contact",
        input.id,
        "Relationship contact",
      );
      remove(clientId, "relationship_contact", existing.id);
      // Clean up any edges referencing this network contact
      const nodeId = `net:${existing.id}`;
      for (const e of visibleItems) {
        if (e.kind !== "relationship_edge") continue;
        const ed = rec(e.data);
        if (str(ed.fromId) === nodeId || str(ed.toId) === nodeId) {
          remove(clientId, "relationship_edge", e.id);
        }
      }
      audit(clientId, ctx.actor, "relationships.contact.delete");
      return { deleted: existing.id };
    }

    case "edge_save": {
      const input = parseOrThrow(edgeSaveSchema, payload);
      assertNoSecrets(input.evidence, input.permissionEvidence);
      if (input.fromId === input.toId) {
        throw new Problem("Source and destination nodes must be different.", 400);
      }
      if (input.targetId) {
        findTarget(ctx.campaign, input.targetId);
      }
      if (input.permissionStatus === "authorized" && !input.permissionEvidence) {
        throw new Problem(
          "Record permission evidence before marking a relationship path authorized.",
          400,
        );
      }

      const existing = input.id
        ? findItemByIdAndKind(
            visibleItems,
            "relationship_edge",
            input.id,
            "Relationship edge",
          )
        : undefined;

      const saved = put(
        clientId,
        {
          kind: "relationship_edge",
          targetId: input.targetId,
          title: `${input.fromLabel} — ${input.relation} — ${input.toLabel}`.slice(
            0,
            240,
          ),
          status:
            input.permissionStatus === "withdrawn" ? "withdrawn" : "active",
          due: "",
          data: {
            fromId: input.fromId,
            fromLabel: input.fromLabel,
            toId: input.toId,
            toLabel: input.toLabel,
            relation: input.relation,
            strength: input.strength,
            permissionStatus: input.permissionStatus,
            permissionEvidence: input.permissionEvidence,
            source: input.source,
            evidence: input.evidence,
            updatedBy: ctx.actor,
            createdBy: existing ? str(rec(existing.data).createdBy) : ctx.actor,
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "relationships.edge.save");
      return { edge: saved };
    }

    case "edge_delete": {
      const input = parseOrThrow(idSchema, payload);
      const existing = findItemByIdAndKind(
        visibleItems,
        "relationship_edge",
        input.id,
        "Relationship edge",
      );
      remove(clientId, "relationship_edge", existing.id);
      audit(clientId, ctx.actor, "relationships.edge.delete");
      return { deleted: existing.id };
    }

    case "discover_paths": {
      const input = parseOrThrow(discoverPathsSchema, payload);
      if (input.targetId) {
        findTarget(ctx.campaign, input.targetId);
      }
      const paths = discoverIntroPaths(ctx.campaign, visibleItems, {
        targetId: input.targetId || undefined,
        authorizedOnly: input.authorizedOnly,
        maxHops: input.maxHops,
      });
      return { paths };
    }

    case "intro_draft": {
      const input = parseOrThrow(introDraftSchema, payload);
      assertNoSecrets(input.pathSummary, input.contextNote);
      const target = findTarget(ctx.campaign, input.targetId);
      if (target.review === "Excluded") {
        throw new Problem(
          "Cannot draft introductions for an excluded target.",
          400,
        );
      }

      // Check connector's real stored permission status
      const graph = buildRelationshipGraph(ctx.campaign, visibleItems);
      const introNode = graph.nodes.find((n) => n.id === input.introducerNodeId);
      const permStatus: PermissionStatus =
        introNode?.permissionStatus ?? "unknown";

      if (permStatus === "declined" || permStatus === "withdrawn") {
        throw new Problem(
          `Introduction permission for ${input.introducerLabel} is ${permStatus}. Do not draft an introduction via this contact.`,
          409,
        );
      }

      const clientName = campaignDisplayName(ctx.campaign);
      const buyerLabel = target.buyer.trim() || `the team at ${target.company}`;
      const offerSnippet =
        ctx.campaign.offer.trim().slice(0, 260) ||
        `${clientName}'s engineering and delivery capabilities`;
      const contextLine = input.contextNote
        ? ` Context: ${input.contextNote}.`
        : target.angle
          ? ` Relevant angle: ${target.angle.slice(0, 240)}.`
          : "";

      const isPermissionAsk =
        input.draftKind === "permission_request" || permStatus !== "authorized";

      const draftSubject = isPermissionAsk
        ? `Quick check before asking for an intro to ${target.company}`
        : `Forwardable intro note for ${target.company} (${clientName})`;

      const draftBody = isPermissionAsk
        ? `Hi ${input.introducerLabel},\n\nHope you are doing well. We noticed your connection with ${target.company} (${buyerLabel}) and wanted to check first whether you would be comfortable making a double opt-in introduction.${contextLine}\n\nWe work with ${clientName} on ${offerSnippet}. Completely fine to pass if the timing or fit is not right — we will only proceed with your explicit go-ahead.\n\nBest regards,\n${clientName} Team`
        : `Hi ${input.introducerLabel},\n\nThank you for agreeing to introduce us to ${buyerLabel} at ${target.company}. Here is a short forwardable note you can share if they opt in:${contextLine}\n\n"${clientName} specializes in ${offerSnippet}. We would appreciate a brief 15-minute conversation with ${target.company} to explore whether there is a practical fit."\n\nPlease only forward once ${buyerLabel} confirms they are open to connecting.\n\nBest regards,\n${clientName} Team`;

      const event = put(clientId, {
        kind: "relationship_event",
        targetId: target.id,
        title: isPermissionAsk
          ? `Permission ask: ${input.introducerLabel} → ${target.company}`
          : `Warm intro draft: ${input.introducerLabel} → ${target.company}`,
        status: permStatus === "authorized" ? "ready" : "permission_pending",
        due: input.due || addDaysIsoDate(3),
        data: {
          category: "warm_intro",
          severity: permStatus === "authorized" ? "high" : "medium",
          text: draftBody,
          source: "graph_path",
          evidence: [
            `Path: ${input.pathSummary}`,
            `Introducer permission: ${permStatus}`,
            `Target buyer permission: ${target.permission}`,
          ],
          permissionStatus: permStatus,
          introMeta: {
            introducerNodeId: input.introducerNodeId,
            introducerLabel: input.introducerLabel,
            introducerEmail: input.introducerEmail || introNode?.email || "",
            introducerItemId: input.introducerItemId || introNode?.itemId || "",
            pathSummary: input.pathSummary,
            draftKind: isPermissionAsk ? "permission_request" : "warm_intro",
            draftSubject,
            draftBody,
          },
          handoffs: { targetId: target.id, taskIds: [], draftIds: [], dealIds: [] },
        },
      });
      audit(clientId, ctx.actor, `relationships.intro_draft:${event.id}`);
      return { event };
    }

    case "champion_migration_log": {
      const input = parseOrThrow(championMigrationSchema, payload);
      assertNoSecrets(input.evidence, input.championName, input.newOrganization);
      if (input.previousTargetId) {
        findTarget(ctx.campaign, input.previousTargetId);
      }

      // Resolve previous target by ID or org name match
      const prevTarget =
        (input.previousTargetId
          ? ctx.campaign.targets.find((t) => t.id === input.previousTargetId)
          : undefined) ||
        ctx.campaign.targets.find((t) =>
          orgsMatch(t.company, input.previousOrganization),
        );

      // Update existing contact/relationship_contact if provided
      if (input.contactId && input.contactKind) {
        const existingContact = findItemByIdAndKind(
          visibleItems,
          input.contactKind,
          input.contactId,
          "Champion contact",
        );
        const cd = rec(existingContact.data);
        put(
          clientId,
          {
            kind: existingContact.kind,
            targetId: existingContact.targetId,
            title: existingContact.title,
            status: "moved",
            due: existingContact.due,
            data: {
              ...cd,
              previousOrganization: input.previousOrganization,
              previousRole: input.previousRole || str(cd.role),
              organization: input.newOrganization,
              role: input.newRole || str(cd.role),
              movedAt: input.effectiveDate || new Date().toISOString().slice(0, 10),
              migrationEvidence: input.evidence,
            },
          },
          existingContact.id,
        );
      }

      const excludedAtNewOrg = matchesExclusion(
        ctx.campaign.exclusions,
        input.newOrganization,
        input.newWebsite,
      );

      // Check if new org already exists as a campaign target
      const matchedNewTarget = ctx.campaign.targets.find((t) =>
        orgsMatch(t.company, input.newOrganization),
      );

      const migrationEvent = put(clientId, {
        kind: "relationship_event",
        targetId: matchedNewTarget?.id || "",
        title: `Champion moved: ${input.championName} → ${input.newOrganization}`,
        status: excludedAtNewOrg ? "dismissed" : "open",
        due: addDaysIsoDate(5),
        data: {
          category: "champion_migration",
          severity: excludedAtNewOrg ? "low" : "high",
          text: excludedAtNewOrg
            ? `${input.championName} moved from ${input.previousOrganization} to ${input.newOrganization} (excluded by campaign rules).`
            : `${input.championName} (${input.newRole || "Champion"}) moved from ${input.previousOrganization} to ${input.newOrganization}. Warm reconnect opportunity based on prior relationship.`,
          source: input.source,
          evidence: [
            input.evidence,
            input.effectiveDate ? `Effective date: ${input.effectiveDate}` : "",
            input.newWebsite ? `New company URL: ${input.newWebsite}` : "",
          ].filter(Boolean),
          migrationMeta: {
            championName: input.championName,
            championEmail: input.championEmail,
            previousOrganization: input.previousOrganization,
            previousRole: input.previousRole,
            previousTargetId: prevTarget?.id || "",
            newOrganization: input.newOrganization,
            newWebsite: input.newWebsite,
            newRole: input.newRole,
            effectiveDate: input.effectiveDate,
            excludedAtNewOrg,
          },
          handoffs: {
            targetId: matchedNewTarget?.id || "",
            taskIds: [],
            draftIds: [],
            dealIds: [],
          },
        },
      });

      // Automatically flag retention risk if previous organization is an active/won target
      let retentionEvent: Item | null = null;
      if (prevTarget) {
        const activeDeals = visibleItems.filter(
          (i) =>
            i.kind === "deal" &&
            i.targetId === prevTarget.id &&
            i.status !== "lost",
        );
        const remainingContacts = visibleItems.filter(
          (i) =>
            (i.kind === "contact" || i.kind === "relationship_contact") &&
            i.targetId === prevTarget.id &&
            i.id !== input.contactId &&
            i.status !== "moved",
        ).length;

        if (activeDeals.length > 0 || prevTarget.introduced) {
          retentionEvent = put(clientId, {
            kind: "relationship_event",
            targetId: prevTarget.id,
            title: `Retention risk: ${input.championName} departed ${prevTarget.company}`,
            status: "open",
            due: addDaysIsoDate(3),
            data: {
              category: "retention_risk",
              severity: remainingContacts === 0 ? "high" : "medium",
              text: `Champion ${input.championName} left ${prevTarget.company} (${activeDeals.length} active/won deal(s), ${remainingContacts} remaining stakeholder(s) recorded). Assign an account multi-threading task immediately.`,
              source: input.source,
              evidence: [
                input.evidence,
                `Affected deals: ${activeDeals.map((d) => `${d.title} (${d.status})`).join(", ") || "Introduced target"}`,
                `Remaining stakeholders at ${prevTarget.company}: ${remainingContacts}`,
              ],
              migrationMeta: {
                championName: input.championName,
                previousOrganization: prevTarget.company,
                previousTargetId: prevTarget.id,
                backupContactsCount: remainingContacts,
                relatedMigrationEventId: migrationEvent.id,
              },
              handoffs: { targetId: prevTarget.id, taskIds: [], draftIds: [], dealIds: [] },
            },
          });
        }
      }

      audit(clientId, ctx.actor, "relationships.champion_migration");
      return { migrationEvent, retentionEvent };
    }

    case "partner_save": {
      const input = parseOrThrow(partnerSaveSchema, payload);
      assertNoSecrets(
        input.organization,
        input.evidence,
        input.mutualValue,
        input.permissionEvidence,
      );
      if (
        matchesExclusion(
          ctx.campaign.exclusions,
          input.organization,
          input.website,
        )
      ) {
        throw new Problem(
          `${input.organization} matches this client's exclusion rules and cannot be added as a partner.`,
          400,
        );
      }
      if (input.permissionStatus === "authorized" && !input.permissionEvidence) {
        throw new Problem(
          "Record permission evidence before marking partner referral/co-sell permission authorized.",
          400,
        );
      }

      const existing = input.id
        ? findItemByIdAndKind(
            visibleItems,
            "relationship_event",
            input.id,
            "Partner record",
          )
        : undefined;
      const prevData = existing ? rec(existing.data) : {};

      const saved = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: existing?.targetId || "",
          title: `Partner: ${input.organization} (${input.partnerType.replace(/_/g, " ")})`,
          status:
            existing?.status ||
            (input.permissionStatus === "authorized" ? "ready" : "open"),
          due: input.due,
          data: {
            category: "complementary_partner",
            severity: "medium",
            text: `Complementary ${input.partnerType.replace(/_/g, " ")} partner ${input.organization}. Shared ICP: ${input.sharedIcp}. Offer: ${input.complementaryOffer}. Mutual value: ${input.mutualValue}`,
            source: input.source,
            evidence: [
              input.evidence,
              input.website ? `Website: ${input.website}` : "",
            ].filter(Boolean),
            permissionStatus: input.permissionStatus,
            permissionEvidence: input.permissionEvidence,
            partnerMeta: {
              organization: input.organization,
              website: input.website,
              partnerType: input.partnerType,
              sharedIcp: input.sharedIcp,
              complementaryOffer: input.complementaryOffer,
              mutualValue: input.mutualValue,
              contactName: input.contactName,
              contactEmail: input.contactEmail.toLowerCase(),
            },
            handoffs: getHandoffs(prevData),
          },
        },
        existing?.id,
      );
      audit(clientId, ctx.actor, "relationships.partner.save");
      return { event: saved };
    }

    case "supplier_save": {
      const input = parseOrThrow(supplierSaveSchema, payload);
      assertNoSecrets(
        input.organization,
        input.ecosystemOpportunity,
        input.evidence,
        input.permissionEvidence,
      );
      if (
        matchesExclusion(
          ctx.campaign.exclusions,
          input.organization,
          input.website,
        )
      ) {
        throw new Problem(
          `${input.organization} matches this client's exclusion rules.`,
          400,
        );
      }
      if (input.permissionStatus === "authorized" && !input.permissionEvidence) {
        throw new Problem(
          "Record permission evidence before marking supplier intro permission authorized.",
          400,
        );
      }
      const linkedTarget = input.linkedTargetId
        ? findTarget(ctx.campaign, input.linkedTargetId)
        : undefined;

      const existing = input.id
        ? findItemByIdAndKind(
            visibleItems,
            "relationship_event",
            input.id,
            "Supplier record",
          )
        : undefined;
      const prevData = existing ? rec(existing.data) : {};

      const saved = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: linkedTarget?.id || "",
          title: `Supplier ecosystem: ${input.organization} (${input.supplierRole.replace(/_/g, " ")})`,
          status:
            existing?.status ||
            (input.permissionStatus === "authorized" ? "ready" : "open"),
          due: input.due,
          data: {
            category: "supplier_ecosystem",
            severity: "medium",
            text: `${input.organization} (${input.supplierRole.replace(/_/g, " ")})${linkedTarget ? ` linked to ${linkedTarget.company}` : ""}: ${input.ecosystemOpportunity}`,
            source: input.source,
            evidence: [
              input.evidence,
              input.website ? `Website: ${input.website}` : "",
            ].filter(Boolean),
            permissionStatus: input.permissionStatus,
            permissionEvidence: input.permissionEvidence,
            supplierMeta: {
              organization: input.organization,
              website: input.website,
              supplierRole: input.supplierRole,
              linkedTargetId: linkedTarget?.id || "",
              linkedTargetCompany: linkedTarget?.company || "",
              ecosystemOpportunity: input.ecosystemOpportunity,
              contactName: input.contactName,
              contactEmail: input.contactEmail.toLowerCase(),
            },
            handoffs: getHandoffs(prevData),
          },
        },
        existing?.id,
      );

      // Optionally link supplier into graph so path discovery can traverse it
      let edge: Item | null = null;
      if (input.addToGraph && linkedTarget) {
        const supNodeId = `supplier:${slug(input.organization) || saved.id.slice(0, 8)}`;
        const clientNodeId = `client:${clientId}`;
        put(clientId, {
          kind: "relationship_edge",
          targetId: linkedTarget.id,
          title: `${campaignDisplayName(ctx.campaign)} — supplies — ${input.organization}`,
          status: "active",
          due: "",
          data: {
            fromId: clientNodeId,
            fromLabel: campaignDisplayName(ctx.campaign),
            toId: supNodeId,
            toLabel: input.organization,
            relation: "supplies",
            strength: 2,
            permissionStatus: input.permissionStatus,
            permissionEvidence: input.permissionEvidence,
            source: input.source,
            evidence: input.evidence,
            createdBy: ctx.actor,
            updatedBy: ctx.actor,
          },
        });
        edge = put(clientId, {
          kind: "relationship_edge",
          targetId: linkedTarget.id,
          title: `${input.organization} — supplies — ${linkedTarget.company}`,
          status: "active",
          due: "",
          data: {
            fromId: supNodeId,
            fromLabel: input.organization,
            toId: `target:${linkedTarget.id}`,
            toLabel: linkedTarget.company,
            relation: "supplies",
            strength: 2,
            permissionStatus: input.permissionStatus,
            permissionEvidence: input.permissionEvidence,
            source: input.source,
            evidence: input.evidence,
            createdBy: ctx.actor,
            updatedBy: ctx.actor,
          },
        });
      }

      audit(clientId, ctx.actor, "relationships.supplier.save");
      return { event: saved, edge };
    }

    case "lost_deal_monitor": {
      const input = parseOrThrow(lostDealMonitorSchema, payload);
      assertNoSecrets(input.changedCircumstance, input.evidence);
      const deal = findItemByIdAndKind(visibleItems, "deal", input.dealId, "Deal");
      if (deal.status !== "lost") {
        throw new Problem(
          "Only lost deals can be monitored for reopen circumstances.",
          400,
        );
      }
      const dd = rec(deal.data);
      const lossReason = str(dd.lossReason, "Unspecified loss reason");
      const bucket = classifyLossReason(lossReason);
      const target = deal.targetId
        ? ctx.campaign.targets.find((t) => t.id === deal.targetId)
        : undefined;
      const company = target?.company || deal.title;

      const event = put(clientId, {
        kind: "relationship_event",
        targetId: deal.targetId,
        title: `Reopen trigger: ${deal.title}`,
        status: "ready",
        due: input.due || addDaysIsoDate(5),
        data: {
          category: "lost_deal_reopen",
          severity: "high",
          text: `Changed circumstance on lost deal "${deal.title}" (${company}, previously lost for "${lossReason}"): ${input.changedCircumstance}`,
          source: input.source,
          evidence: [
            input.evidence,
            `Original loss reason (${bucket}): ${lossReason}`,
          ],
          latestEvidenceAt: new Date().toISOString(),
          reopenMeta: {
            dealId: deal.id,
            dealTitle: deal.title,
            company,
            lossReason,
            lossBucket: bucket,
            lostAt: str(dd.lostAt) || deal.updatedAt,
            previousValueInr: num(dd.value, 0),
            changedCircumstance: input.changedCircumstance,
          },
          handoffs: { targetId: deal.targetId, taskIds: [], draftIds: [], dealIds: [] },
        },
      });
      audit(clientId, ctx.actor, "relationships.lost_deal_monitor");
      return { event };
    }

    case "customer_expansion_log": {
      const input = parseOrThrow(customerExpansionSchema, payload);
      assertNoSecrets(input.summary, input.evidence);
      const target = findTarget(ctx.campaign, input.targetId);
      if (input.dealId) {
        findItemByIdAndKind(visibleItems, "deal", input.dealId, "Deal");
      }

      const event = put(clientId, {
        kind: "relationship_event",
        targetId: target.id,
        title: `Expansion: ${target.company} (${input.expansionType.replace(/_/g, " ")})`,
        status: "open",
        due: input.due || addDaysIsoDate(10),
        data: {
          category: "customer_expansion",
          severity: "high",
          text: `Existing customer expansion for ${target.company}: ${input.summary}`,
          source: input.source,
          evidence: [
            input.evidence,
            input.estimatedValueInr !== null
              ? `Estimated expansion value: INR ${input.estimatedValueInr.toLocaleString("en-IN")} (estimate)`
              : "",
          ].filter(Boolean),
          expansionMeta: {
            dealId: input.dealId,
            company: target.company,
            expansionType: input.expansionType,
            estimatedValueInr: input.estimatedValueInr,
          },
          handoffs: { targetId: target.id, taskIds: [], draftIds: [], dealIds: [] },
        },
      });
      audit(clientId, ctx.actor, "relationships.customer_expansion");
      return { event };
    }

    case "event_status": {
      const input = parseOrThrow(eventStatusSchema, payload);
      assertNoSecrets(input.note);
      const existing = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.id,
        "Relationship event",
      );
      const prevData = rec(existing.data);
      if (str(prevData.category) === "multi_client_collab") {
        throw new Problem(
          "Multi-client collaboration status is governed by client consents and admin review actions.",
          409,
        );
      }
      const saved = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: existing.targetId,
          title: existing.title,
          status: input.status,
          due: input.due !== undefined ? input.due : existing.due,
          data: {
            ...prevData,
            note: input.note !== undefined ? input.note : str(prevData.note),
            statusUpdatedBy: ctx.actor,
            statusUpdatedAt: new Date().toISOString(),
          },
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `relationships.event_status:${input.status}`);
      return { event: saved };
    }

    case "event_delete": {
      const input = parseOrThrow(idSchema, payload);
      const existing = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.id,
        "Relationship event",
      );
      if (str(rec(existing.data).category) === "multi_client_collab") {
        throw new Problem(
          "Multi-client collaboration records cannot be deleted directly; revoke or decline consent instead.",
          409,
        );
      }
      remove(clientId, "relationship_event", existing.id);
      audit(clientId, ctx.actor, "relationships.event_delete");
      return { deleted: existing.id };
    }

    // -----------------------------------------------------------------------
    // Multi-Client Collaboration (Strict Consent + Admin Conflict Review)
    // -----------------------------------------------------------------------
    case "collab_propose": {
      const input = parseOrThrow(collabProposeSchema, payload);
      assertNoSecrets(
        input.title,
        input.summary,
        input.consentEvidence,
        input.scopeNote,
      );
      if (input.initialConsent && !input.consentEvidence) {
        throw new Problem(
          "Written client consent evidence is required to record initial consent.",
          400,
        );
      }

      const partnerIds = Array.from(
        new Set(input.partnerClientIds.filter((id) => id !== clientId)),
      );
      if (partnerIds.length === 0) {
        throw new Problem(
          "Select at least one other client for multi-client collaboration.",
          400,
        );
      }

      const portfolio = loadCampaignPortfolio();
      const clientMap = new Map(
        (portfolio.clients ?? []).map((c) => [c.id, c.name]),
      );

      // Verify caller has access to every selected partner client (prevents probing/leakage)
      for (const pid of partnerIds) {
        if (
          !clientMap.has(pid) ||
          (ctx.role !== "admin" && !canAccess(pid, ctx.actor))
        ) {
          throw new Problem(
            "One or more selected partner clients are not accessible.",
            403,
          );
        }
      }

      const nowIso = new Date().toISOString();
      const participants: CollabParticipant[] = [
        {
          clientId,
          clientName: campaignDisplayName(ctx.campaign),
          consentStatus: input.initialConsent ? "consented" : "pending",
          consentEvidence: input.initialConsent ? input.consentEvidence : "",
          consentedBy: input.initialConsent ? ctx.actor : "",
          consentedAt: input.initialConsent ? nowIso : "",
          scopeNote: input.scopeNote,
        },
        ...partnerIds.map((pid) => ({
          clientId: pid,
          clientName: clientMap.get(pid) || pid,
          consentStatus: "pending" as const,
          consentEvidence: "",
          consentedBy: "",
          consentedAt: "",
          scopeNote: "",
        })),
      ];

      const record: MultiClientCollabRecord = {
        id: `collab-${randomUUID().slice(0, 12)}`,
        title: input.title,
        summary: input.summary,
        collaborationType: input.collaborationType,
        createdByClientId: clientId,
        participants,
        adminReview: {
          status: "pending",
          conflictChecked: false,
          confidentialityChecked: false,
          reviewerNote: "",
          reviewedBy: "",
          reviewedAt: "",
        },
        status: "awaiting_consent",
        createdBy: ctx.actor,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      saveCollabAndSyncEvents(record);
      audit(clientId, ctx.actor, `relationships.collab.propose:${record.id}`);
      return { collaboration: record };
    }

    case "collab_consent": {
      const input = parseOrThrow(collabConsentSchema, payload);
      assertNoSecrets(input.consentEvidence, input.scopeNote);
      const record = loadCollabRecord(input.collabId);
      if (
        !record ||
        !record.participants.some((p) => p.clientId === clientId)
      ) {
        throw new Problem(
          "Collaboration record not found for this client.",
          404,
        );
      }

      const targetParticipantId = input.participantClientId || clientId;
      if (targetParticipantId !== clientId && ctx.role !== "admin") {
        throw new Problem(
          "Managers can only record consent for the active client workspace. Switch to the partner client workspace to record their consent.",
          403,
        );
      }

      const participant = record.participants.find(
        (p) => p.clientId === targetParticipantId,
      );
      if (!participant) {
        throw new Problem(
          "Specified client is not a participant in this collaboration.",
          400,
        );
      }

      if (input.decision === "consented" && !input.consentEvidence.trim()) {
        throw new Problem(
          "Explicit client consent evidence (e.g. written email/approval date) is required.",
          400,
        );
      }

      const nowIso = new Date().toISOString();
      participant.consentStatus = input.decision;
      participant.consentEvidence = input.consentEvidence;
      participant.consentedBy = ctx.actor;
      participant.consentedAt = nowIso;
      if (input.scopeNote) participant.scopeNote = input.scopeNote;

      // If any client declines/revokes, invalidate prior admin approval so re-review is mandatory
      if (input.decision === "revoked" || input.decision === "declined") {
        if (record.adminReview.status === "approved") {
          record.adminReview.status = "pending";
          record.adminReview.conflictChecked = false;
          record.adminReview.confidentialityChecked = false;
        }
      }

      saveCollabAndSyncEvents(record);
      audit(
        targetParticipantId,
        ctx.actor,
        `relationships.collab.consent:${record.id}:${input.decision}`,
      );
      return { collaboration: record };
    }

    case "collab_admin_review": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Admin role is required to perform conflict and confidentiality review.",
          403,
        );
      }
      const input = parseOrThrow(collabAdminReviewSchema, payload);
      assertNoSecrets(input.reviewerNote);
      const record = loadCollabRecord(input.collabId);
      if (
        !record ||
        !record.participants.some((p) => p.clientId === clientId)
      ) {
        throw new Problem(
          "Collaboration record not found for this client.",
          404,
        );
      }

      if (input.decision === "approved") {
        const missing = record.participants.filter(
          (p) => p.consentStatus !== "consented" || !p.consentEvidence.trim(),
        );
        if (missing.length > 0) {
          throw new Problem(
            `Cannot approve collaboration before every client has recorded consent: missing ${missing
              .map((p) => p.clientName)
              .join(", ")}.`,
            409,
          );
        }
        if (!input.conflictChecked || !input.confidentialityChecked) {
          throw new Problem(
            "Both conflict check and confidentiality boundary check must be confirmed before approval.",
            400,
          );
        }
      }

      record.adminReview = {
        status: input.decision,
        conflictChecked: input.conflictChecked,
        confidentialityChecked: input.confidentialityChecked,
        reviewerNote: input.reviewerNote,
        reviewedBy: ctx.actor,
        reviewedAt: new Date().toISOString(),
      };

      saveCollabAndSyncEvents(record);
      audit(
        clientId,
        ctx.actor,
        `relationships.collab.admin_review:${record.id}:${input.decision}`,
      );
      return { collaboration: record };
    }

    // -----------------------------------------------------------------------
    // Handoffs to Existing Targets, Tasks, Drafts (Engage), and Deals (Sales)
    // -----------------------------------------------------------------------
    case "handoff_target": {
      const input = parseOrThrow(handoffTargetSchema, payload);
      assertNoSecrets(input.company, input.angle, input.buyer);
      const event = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.eventId,
        "Relationship event",
      );
      assertCollabApprovedForHandoff(event);

      if (matchesExclusion(ctx.campaign.exclusions, input.company, input.source)) {
        throw new Problem(
          `${input.company} matches this client's exclusion rules and cannot be promoted to targets.`,
          400,
        );
      }

      const incomingDomain = sourceDomain(input.source);
      let linkedTarget = ctx.campaign.targets.find(
        (t) =>
          orgsMatch(t.company, input.company) ||
          (incomingDomain && sourceDomain(t.source) === incomingDomain),
      );
      let createdNew = false;

      if (!linkedTarget) {
        const hashSuffix = createHash("sha256")
          .update(`${input.company}|${input.source}|${Date.now()}`)
          .digest("hex")
          .slice(0, 8);
        const newId = `rel-${slug(input.company).slice(0, 20) || "acct"}-${hashSuffix}`;
        const createdTarget = newTarget(
          newId,
          input.company,
          input.source,
          input.angle,
        );
        if (input.buyer) createdTarget.buyer = input.buyer;
        createdTarget.next = "Review relationship handoff and outreach plan";

        // Never nest updateCampaign and put
        const updatedCampaign = updateCampaign(clientId, (cur) => ({
          ...cur,
          targets: [...cur.targets, createdTarget],
        }));
        linkedTarget = updatedCampaign.targets.find((t) => t.id === newId);
        createdNew = true;
      }

      if (!linkedTarget) {
        throw new Problem("Could not link promoted target.", 500);
      }

      const ed = rec(event.data);
      const handoffs = getHandoffs(ed);
      handoffs.targetId = linkedTarget.id;

      const updatedEvent = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: linkedTarget.id,
          title: event.title,
          status: "handed_off",
          due: event.due,
          data: {
            ...ed,
            handoffs,
          },
        },
        event.id,
      );
      audit(
        clientId,
        ctx.actor,
        `relationships.handoff_target:${linkedTarget.id}`,
      );
      return { target: linkedTarget, createdNew, event: updatedEvent };
    }

    case "handoff_task": {
      const input = parseOrThrow(handoffTaskSchema, payload);
      assertNoSecrets(input.title, input.note);
      if (input.owner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only permitted in assisted service mode. Assign to staff or switch mode in Delivery.",
          403,
        );
      }

      const event = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.eventId,
        "Relationship event",
      );
      assertCollabApprovedForHandoff(event);

      const ed = rec(event.data);
      const task = put(clientId, {
        kind: "task",
        targetId: event.targetId,
        title: input.title,
        status: "open",
        due: input.due || addDaysIsoDate(3),
        data: {
          owner: input.owner,
          note:
            input.note ||
            `${str(ed.text).slice(0, 600)} (from Relationships: ${event.title})`,
          outcome: "",
          category: "followup",
          source: "relationships",
          relationshipEventId: event.id,
          createdBy: ctx.actor,
        },
      });

      const handoffs = getHandoffs(ed);
      if (!handoffs.taskIds.includes(task.id)) handoffs.taskIds.push(task.id);

      const updatedEvent = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: event.targetId,
          title: event.title,
          status:
            event.status === "open" || event.status === "ready"
              ? "handed_off"
              : event.status,
          due: event.due,
          data: {
            ...ed,
            handoffs,
          },
        },
        event.id,
      );
      audit(clientId, ctx.actor, `relationships.handoff_task:${task.id}`);
      return { task, event: updatedEvent };
    }

    case "handoff_draft": {
      const input = parseOrThrow(handoffDraftSchema, payload);
      assertNoSecrets(input.subject, input.body, input.recipientName);
      const event = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.eventId,
        "Relationship event",
      );
      assertCollabApprovedForHandoff(event);

      const ed = rec(event.data);
      const category = str(ed.category);
      const introMeta = rec(ed.introMeta);
      const introItemId = str(introMeta.introducerItemId);
      const liveIntroContact = introItemId
        ? visibleItems.find(
            (i) =>
              i.id === introItemId &&
              (i.kind === "relationship_contact" || i.kind === "contact"),
          )
        : undefined;
      const perm = liveIntroContact
        ? safePermissionStatus(rec(liveIntroContact.data).introPermission)
        : safePermissionStatus(ed.permissionStatus);

      // Permission gate for warm introductions: never draft a warm_intro without authorized permission
      if (category === "warm_intro") {
        if (perm === "declined" || perm === "withdrawn") {
          throw new Problem(
            `Cannot create a draft because introduction permission is ${perm}.`,
            409,
          );
        }
        if (input.draftKind === "warm_intro" && perm !== "authorized") {
          throw new Problem(
            "Connector introduction permission must be authorized before handing off a warm intro draft. Use draftKind='permission_request' to ask permission first.",
            409,
          );
        }
      }

      // Reject unresolved placeholders just like Engage
      const placeholders = [
        ...findPlaceholders(input.subject),
        ...findPlaceholders(input.body),
      ];
      if (placeholders.length > 0) {
        throw new Problem(
          `Unresolved placeholder copy detected (${placeholders.slice(0, 4).join(", ")}). Replace placeholders before creating a draft.`,
          400,
        );
      }

      const resolvedTargetId = input.targetId || event.targetId;
      if (resolvedTargetId) {
        findTarget(ctx.campaign, resolvedTargetId);
      }

      const copyHash = computeCopyHash({
        channel: input.channel,
        messageType: input.messageType,
        subject: input.subject,
        body: input.body,
      });

      const targetObj = resolvedTargetId
        ? ctx.campaign.targets.find((t) => t.id === resolvedTargetId)
        : undefined;

      // Creates a DRAFT only in Engage (`status: "draft"`, `deliveryStatus: "draft"`). NEVER sends!
      const draftMessage = put(clientId, {
        kind: "message",
        targetId: resolvedTargetId,
        title: `${
          input.draftKind === "permission_request"
            ? "Permission ask"
            : input.messageType === "introduction"
              ? "Warm intro"
              : "Relationship draft"
        } · ${targetObj?.company || input.recipientName || event.title}`.slice(
          0,
          240,
        ),
        status: "draft",
        due: "",
        data: {
          channel: input.channel,
          messageType: input.messageType,
          draftKind: input.draftKind,
          subject: input.subject,
          body: input.body,
          copyHash,
          email: input.recipientEmail.toLowerCase(),
          phone: "",
          linkedin: "",
          contactId: "",
          recipientName: input.recipientName || targetObj?.buyer || "",
          templateName: "",
          templateLanguage: "en_US",
          intent: "",
          deliveryStatus: "draft",
          approvalId: "",
          approvalStatus: "unrequested",
          source: "relationships",
          relationshipEventId: event.id,
          createdBy: ctx.actor,
        },
      });

      const handoffs = getHandoffs(ed);
      if (!handoffs.draftIds.includes(draftMessage.id)) {
        handoffs.draftIds.push(draftMessage.id);
      }

      const updatedEvent = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: event.targetId,
          title: event.title,
          status: "handed_off",
          due: event.due,
          data: {
            ...ed,
            handoffs,
          },
        },
        event.id,
      );
      audit(clientId, ctx.actor, `relationships.handoff_draft:${draftMessage.id}`);
      return { draft: draftMessage, event: updatedEvent };
    }

    case "handoff_deal": {
      const input = parseOrThrow(handoffDealSchema, payload);
      assertNoSecrets(input.title, input.nextStep);
      const event = findItemByIdAndKind(
        visibleItems,
        "relationship_event",
        input.eventId,
        "Relationship event",
      );
      assertCollabApprovedForHandoff(event);
      findTarget(ctx.campaign, input.targetId);

      const ed = rec(event.data);
      const reopenMeta = rec(ed.reopenMeta);
      const nowIso = new Date().toISOString();

      let deal: Item;
      if (
        input.reopenExisting &&
        str(ed.category) === "lost_deal_reopen" &&
        str(reopenMeta.dealId)
      ) {
        const lostDeal = findItemByIdAndKind(
          visibleItems,
          "deal",
          str(reopenMeta.dealId),
          "Lost deal",
        );
        const ld = rec(lostDeal.data);
        const prevHistory = Array.isArray(ld.stageHistory) ? ld.stageHistory : [];
        const nextData: Record<string, unknown> = {
          ...ld,
          value: input.value > 0 ? input.value : num(ld.value, 0),
          probability: 20,
          nextStep:
            input.nextStep ||
            `Reopened via Relationships: ${str(ed.text).slice(0, 220)}`,
          previousLossReason: str(ld.lossReason),
          reopenedAt: nowIso,
          reopenedBy: ctx.actor,
          relationshipEventId: event.id,
          stageHistory: [
            ...prevHistory,
            {
              stage: "qualified",
              at: nowIso,
              actor: ctx.actor,
              note: `Reopened on changed circumstances (${event.title})`,
            },
          ],
          updatedBy: ctx.actor,
        };
        delete nextData.lossReason;
        delete nextData.lostAt;

        deal = put(
          clientId,
          {
            kind: "deal",
            targetId: lostDeal.targetId || input.targetId,
            title: input.title || lostDeal.title,
            status: "qualified",
            due: input.due || addDaysIsoDate(30),
            data: nextData,
          },
          lostDeal.id,
        );
      } else {
        deal = put(clientId, {
          kind: "deal",
          targetId: input.targetId,
          title: input.title,
          status: "qualified",
          due: input.due || addDaysIsoDate(30),
          data: {
            value: input.value,
            source: input.source,
            attribution: input.attribution,
            probability: 20,
            nextStep:
              input.nextStep ||
              `Created from Relationships (${str(ed.category)}): ${event.title}`,
            notes: str(ed.text).slice(0, 1200),
            relationshipEventId: event.id,
            previousDealId: str(reopenMeta.dealId),
            stageHistory: [
              {
                stage: "qualified",
                at: nowIso,
                actor: ctx.actor,
                note: `Created from Relationships event: ${event.title}`,
              },
            ],
            createdBy: ctx.actor,
            updatedBy: ctx.actor,
          },
        });
      }

      const handoffs = getHandoffs(ed);
      if (!handoffs.dealIds.includes(deal.id)) handoffs.dealIds.push(deal.id);

      const updatedEvent = put(
        clientId,
        {
          kind: "relationship_event",
          targetId: event.targetId || input.targetId,
          title: event.title,
          status: "handed_off",
          due: event.due,
          data: {
            ...ed,
            handoffs,
          },
        },
        event.id,
      );
      audit(clientId, ctx.actor, `relationships.handoff_deal:${deal.id}`);
      return { deal, event: updatedEvent };
    }

    default:
      throw new Problem(`Unknown relationships action "${action}".`, 400);
  }
}
