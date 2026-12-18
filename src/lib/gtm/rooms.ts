import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { db, digest, setting, transaction } from "@/lib/db";
import { generate } from "@/lib/gemini";
import {
  campaignDisplayName,
  clientIdSchema,
  type Campaign,
  type Launch,
  type Target,
} from "@/lib/sales/campaign";
import { loadCampaignPortfolio } from "@/lib/sales/onboardingStore";
import { canAccess } from "./access";
import { knowledgeFor } from "./knowledge";
import { growthLabId } from "./lab";
import type { Context, Draft, Item } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  isAdminOnlyItem,
  items,
  put,
  readCampaign,
  remove,
} from "./store";

export const ROOM_COOKIE_NAME = "marvoz_room_session";
export const ROOM_PATH = "/room";

const TOKEN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TOKEN_REGEX =
  /^RM-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/;
const SESSION_TOKEN_REGEX = /^[a-zA-Z0-9_-]{43}$/;
const MAX_TOKEN_DAYS = 90;
const MAX_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LAST_SEEN_THROTTLE_MS = 60 * 1000;
const MAX_QUESTIONS = 100;
const MAX_ENGAGEMENT_EVENTS_PER_TOKEN = 400;

export const ROI_CURRENCIES = ["INR", "USD", "EUR"] as const;
export type RoiCurrency = (typeof ROI_CURRENCIES)[number];

export const STEP_OWNERS = ["marvoz", "client", "buyer", "joint"] as const;
export type StepOwner = (typeof STEP_OWNERS)[number];

export const STEP_STATUSES = [
  "pending",
  "in_progress",
  "blocked",
  "done",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const ENGAGEMENT_EVENTS = [
  "section_view",
  "roi_modeled",
  "faq_opened",
  "cta_clicked",
] as const;
export type EngagementEventType = (typeof ENGAGEMENT_EVENTS)[number];

export const ENGAGEMENT_SECTIONS = [
  "assessment",
  "proof",
  "roi",
  "pilot",
  "commercial",
  "checklist",
  "faqs",
  "booking",
  "questions",
] as const;
export type EngagementSectionKey = (typeof ENGAGEMENT_SECTIONS)[number];

let initializedDb: DatabaseSync | null = null;

export function ensureRoomSchema(): DatabaseSync {
  const sql = db();
  if (initializedDb === sql) return sql;
  sql.exec(`
    CREATE TABLE IF NOT EXISTS gtm_room_tokens(
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      admin_only INTEGER NOT NULL DEFAULT 0,
      token_hash TEXT UNIQUE NOT NULL,
      token_preview TEXT NOT NULL,
      label TEXT NOT NULL,
      buyer_email TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      max_uses INTEGER,
      uses_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      revoked_at TEXT,
      revoked_by TEXT,
      engagement_opt_in INTEGER NOT NULL DEFAULT 0,
      engagement_opt_in_at TEXT
    );
    CREATE INDEX IF NOT EXISTS gtm_room_tokens_room
      ON gtm_room_tokens(client_id, room_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS gtm_room_sessions(
      session_hash TEXT PRIMARY KEY,
      token_id TEXT NOT NULL REFERENCES gtm_room_tokens(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gtm_room_sessions_token
      ON gtm_room_sessions(token_id);
    CREATE INDEX IF NOT EXISTS gtm_room_sessions_room
      ON gtm_room_sessions(client_id, room_id);

    CREATE TABLE IF NOT EXISTS gtm_room_engagement(
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      token_id TEXT NOT NULL REFERENCES gtm_room_tokens(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      section_key TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gtm_room_engagement_room
      ON gtm_room_engagement(client_id, room_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS gtm_room_engagement_token
      ON gtm_room_engagement(token_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS gtm_room_audit(
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      admin_only INTEGER NOT NULL DEFAULT 0,
      actor TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gtm_room_audit_client
      ON gtm_room_audit(client_id, created_at DESC);
  `);
  initializedDb = sql;
  return sql;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CaseStudyRef {
  id: string;
  sourceClientId: string;
  consentVersionHash: string;
}

export interface SafeCaseStudyMetric {
  label: string;
  baseline: string;
  actual: string;
  delta: string;
  source: string;
}

export interface SafeCaseStudySnapshot {
  id: string;
  sourceClientId: string;
  title: string;
  assetType: string;
  text: string;
  quote: string;
  url: string;
  anonymizeClient: boolean;
  metrics: SafeCaseStudyMetric[];
  consentVersionHash: string;
}

export interface SafeGrowthAuditSnapshot {
  id: string;
  title: string;
  text: string;
  evidence: string[];
  updatedAt: string;
}

export interface SafePricingSnapshot {
  id: string;
  title: string;
  mode: "managed" | "assisted";
  monthlyInr: number;
  text: string;
  status: string;
  updatedAt: string;
}

export interface SafeProposalSnapshot {
  id: string;
  title: string;
  documentType: string;
  quoteRef: string;
  currency: string;
  totalAmount: number;
  validUntil: string;
  markdown: string;
  approvedAt: string;
}

export interface SafeChecklistStep {
  id: string;
  title: string;
  stage: string;
  owner: StepOwner;
  ownerLabel: string;
  due: string;
  done: boolean;
  status: StepStatus;
  buyerNote: string;
  updatedByBuyerAt: string;
}

export interface RoomTestimonial {
  quote: string;
  author: string;
  role: string;
  company: string;
}

export interface RoomCaseLink {
  title: string;
  url: string;
  summary: string;
}

export interface RoomAssessment {
  headline: string;
  summary: string;
  challenges: string[];
  opportunity: string;
  evidence: string[];
}

export interface RoomRoiConfig {
  enabled: boolean;
  currency: RoiCurrency;
  avgDealValue: number;
  currentMonthlyQualifiedLeads: number;
  projectedMonthlyQualifiedLeads: number;
  closeRatePercent: number;
  monthlyProgramInvestment: number;
  delayMonths: number;
  assumptionsNote: string;
}

export interface RoomPilotScope {
  title: string;
  inputs: string[];
  deliverables: string[];
  timeline: string;
  acceptanceCriteria: string[];
  expansionPath: string;
}

export interface RoomFaq {
  question: string;
  answer: string;
}

export interface RoomBookingCta {
  label: string;
  url: string;
  note: string;
}

export interface RoomQuestionEntry {
  id: string;
  role: "buyer" | "staff";
  by: string;
  text: string;
  createdAt: string;
  replyToId: string;
}

export interface BuyerRoomSnapshot {
  targetCompany: string;
  buyerName: string;
  assessment: RoomAssessment;
  growthAudit: SafeGrowthAuditSnapshot | null;
  caseStudies: SafeCaseStudySnapshot[];
  testimonials: RoomTestimonial[];
  caseLinks: RoomCaseLink[];
  roi: RoomRoiConfig;
  pilot: RoomPilotScope;
  proposalSummary: string;
  proposal: SafeProposalSnapshot | null;
  pricingOffer: SafePricingSnapshot | null;
  checklistSource: "mutual_plan" | "room";
  checklistSummary: string;
  checklist: SafeChecklistStep[];
  faqs: RoomFaq[];
  bookingCta: RoomBookingCta;
}

export interface HumanReviewAssetCheck {
  kind: "growth_audit" | "pricing" | "proposal" | "mutual_plan" | "case_study";
  id: string;
  title: string;
  status: string;
  verified: boolean;
  note: string;
}

export interface HumanReviewSummary {
  roomId: string;
  roomTitle: string;
  targetCompany: string;
  buyerName: string;
  snapshotHash: string;
  includesPricing: boolean;
  adminOnly: boolean;
  includedAssets: HumanReviewAssetCheck[];
  sectionsSummary: {
    assessmentHeadline: string;
    assessmentExcerpt: string;
    evidenceCount: number;
    caseStudyCount: number;
    testimonialCount: number;
    caseLinkCount: number;
    roiEnabled: boolean;
    roiCurrency: RoiCurrency;
    pilotInputsCount: number;
    pilotDeliverablesCount: number;
    pilotAcceptanceCount: number;
    hasProposalText: boolean;
    checklistTotal: number;
    checklistBuyerInteractive: number;
    faqCount: number;
    bookingUrl: string;
  };
  excludedFromBuyer: string[];
  blockingIssues: string[];
  readyToPublish: boolean;
}

export interface RoomTokenSummary {
  id: string;
  clientId: string;
  roomId: string;
  targetId: string;
  tokenPreview: string;
  label: string;
  buyerEmail: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number | null;
  usesCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  status: "active" | "expired" | "revoked" | "exhausted";
  activeSessionsCount: number;
  engagementOptIn: boolean;
  engagementOptInAt: string | null;
  engagementEventsCount: number;
}

export interface RoomAuditRecord {
  id: string;
  clientId: string;
  roomId: string;
  actor: string;
  actorType: "admin" | "manager" | "buyer" | "system";
  action: string;
  summary: string;
  createdAt: string;
}

export interface RoomEngagementSummary {
  optedInBuyers: number;
  totalEvents: number;
  sectionViews: Record<string, number>;
  roiModeledCount: number;
  faqOpenedCount: number;
  ctaClickedCount: number;
  lastEventAt: string | null;
}

export interface RoomSessionContext {
  clientId: string;
  roomId: string;
  targetId: string;
  tokenId: string;
  label: string;
  expiresAt: string;
  engagementOptIn: boolean;
  engagementOptInAt: string | null;
}

export interface BuyerRoomProjection {
  roomId: string;
  title: string;
  sellerName: string;
  targetCompany: string;
  buyerName: string;
  publishedAt: string;
  session: {
    label: string;
    expiresAt: string;
    engagementOptIn: boolean;
    engagementOptInAt: string | null;
  };
  assessment: RoomAssessment & {
    growthAudit: SafeGrowthAuditSnapshot | null;
  };
  proof: {
    caseStudies: SafeCaseStudySnapshot[];
    testimonials: RoomTestimonial[];
    caseLinks: RoomCaseLink[];
  };
  roi: RoomRoiConfig & {
    estimateDisclaimer: string;
  };
  pilot: RoomPilotScope;
  commercial: {
    proposalSummary: string;
    proposal: SafeProposalSnapshot | null;
    pricingOffer: SafePricingSnapshot | null;
  };
  checklist: {
    source: "mutual_plan" | "room";
    summary: string;
    steps: SafeChecklistStep[];
  };
  faqs: RoomFaq[];
  bookingCta: RoomBookingCta;
  questions: RoomQuestionEntry[];
}

// ---------------------------------------------------------------------------
// Helpers & Validators
// ---------------------------------------------------------------------------

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asStr(v: unknown, maxLen = 4000): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asStrList(v: unknown, maxItems = 30, maxLen = 400): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => asStr(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeHttpsUrl(raw: unknown): string {
  const s = asStr(raw, 500);
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `${path}${issue?.message || "Invalid room payload."}`,
      400,
    );
  }
  return parsed.data;
}

function safeGrowthLabId(): string {
  try {
    return growthLabId();
  } catch {
    return "marvoz-growth-lab";
  }
}

export function isRoomAdminOnly(item: Pick<Item, "kind" | "data">): boolean {
  if (isAdminOnlyItem(item)) return true;
  const d = rec(item.data);
  if (d.includesPricing === true) return true;
  if (asStr(d.pricingItemId, 128) !== "") return true;
  const snap = rec(d.buyerSnapshot);
  if (snap.pricingOffer && typeof snap.pricingOffer === "object") return true;
  return false;
}

function assertRoomRoleAccess(
  room: Item,
  role: "admin" | "manager",
): void {
  if (isRoomAdminOnly(room) && role !== "admin") {
    throw new Problem(
      "Pricing-linked buyer rooms and private commercial artifacts are restricted to admins.",
      403,
    );
  }
}

function requireTarget(campaign: Campaign, targetId: string): Target {
  const target = campaign.targets.find((t) => t.id === targetId);
  if (!target) {
    throw new Problem("Target not found in this client workspace.", 404);
  }
  return target;
}

function requireRoom(
  clientId: string,
  roomId: string,
  role: "admin" | "manager",
): Item {
  const room = items(clientId, "buyer_room").find((i) => i.id === roomId);
  if (!room) {
    throw new Problem("Buyer room not found.", 404);
  }
  assertRoomRoleAccess(room, role);
  return room;
}

// ---------------------------------------------------------------------------
// Live Asset Approval & Consent Verification (Fail-Closed)
// ---------------------------------------------------------------------------

function verifyLiveGrowthAudit(
  clientId: string,
  targetId: string,
  auditId: string,
): { ok: true; item: Item; snapshot: SafeGrowthAuditSnapshot } | { ok: false; reason: string } {
  const found = items(clientId, "growth_audit").find((i) => i.id === auditId);
  if (!found) {
    return { ok: false, reason: "Linked growth audit no longer exists." };
  }
  if (found.targetId !== targetId) {
    return {
      ok: false,
      reason: "Growth audit belongs to a different target (cross-target sharing blocked).",
    };
  }
  if (found.status !== "approved") {
    return {
      ok: false,
      reason: `Growth audit "${found.title}" is currently "${found.status || "draft"}" and requires approval.`,
    };
  }
  const d = rec(found.data);
  const text = asStr(d.text, 12000);
  if (!text) {
    return {
      ok: false,
      reason: `Growth audit "${found.title}" has no client-safe report text.`,
    };
  }
  return {
    ok: true,
    item: found,
    snapshot: {
      id: found.id,
      title: found.title,
      text,
      evidence: asStrList(d.evidence, 20, 400),
      updatedAt: found.updatedAt,
    },
  };
}

function verifyLivePricingOffer(
  clientId: string,
  targetId: string,
  pricingId: string,
): { ok: true; item: Item; snapshot: SafePricingSnapshot } | { ok: false; reason: string } {
  const found = items(clientId, "pricing").find((i) => i.id === pricingId);
  if (!found) {
    return { ok: false, reason: "Linked pricing offer no longer exists." };
  }
  if (found.targetId !== targetId) {
    return {
      ok: false,
      reason: "Pricing offer belongs to a different target (cross-target sharing blocked).",
    };
  }
  if (found.status !== "approved" && found.status !== "accepted") {
    return {
      ok: false,
      reason: `Pricing offer "${found.title}" is "${found.status || "draft"}" and must be approved or accepted.`,
    };
  }
  const d = rec(found.data);
  const text = asStr(d.text, 12000);
  const mode = d.mode === "assisted" ? "assisted" : "managed";
  const monthlyInr = Math.max(0, Math.round(asNum(d.monthlyInr, 0)));
  if (!text) {
    return {
      ok: false,
      reason: `Pricing offer "${found.title}" has no buyer-safe commercial proposal text.`,
    };
  }
  // Explicitly extract ONLY buyer-safe fields — never internal costs, margins, or private notes
  return {
    ok: true,
    item: found,
    snapshot: {
      id: found.id,
      title: found.title,
      mode,
      monthlyInr,
      text,
      status: found.status,
      updatedAt: found.updatedAt,
    },
  };
}

function verifyLiveProposal(
  clientId: string,
  targetId: string,
  proposalId: string,
): { ok: true; item: Item; snapshot: SafeProposalSnapshot } | { ok: false; reason: string } {
  const found = items(clientId, "proposal").find((i) => i.id === proposalId);
  if (!found) {
    return { ok: false, reason: "Linked proposal no longer exists." };
  }
  if (found.targetId !== targetId) {
    return {
      ok: false,
      reason: "Proposal belongs to a different target (cross-target sharing blocked).",
    };
  }
  const d = rec(found.data);
  const approvalId = asStr(d.approvalId, 128);
  const linkedApproval = approvalId
    ? items(clientId, "approval").find((a) => a.id === approvalId)
    : undefined;
  const approvedViaPortal = linkedApproval?.status === "approved";
  const explicitlyRejected = linkedApproval?.status === "rejected";
  if (explicitlyRejected || (found.status !== "approved" && !approvedViaPortal)) {
    return {
      ok: false,
      reason: `Proposal "${found.title}" is not currently approved.`,
    };
  }
  const markdown = asStr(d.markdown, 15000) || asStr(d.text, 15000);
  return {
    ok: true,
    item: found,
    snapshot: {
      id: found.id,
      title: found.title,
      documentType: asStr(d.documentType, 40) || "proposal",
      quoteRef: asStr(d.quoteRef, 80),
      currency: asStr(d.currency, 10) || "INR",
      totalAmount: Math.max(0, asNum(d.totalAmount, 0)),
      validUntil: found.due,
      markdown,
      approvedAt:
        asStr(d.approvedAt, 64) ||
        asStr(linkedApproval?.data.decidedAt, 64) ||
        found.updatedAt,
    },
  };
}

function extractSafeCaseStudyMetrics(raw: unknown): SafeCaseStudyMetric[] {
  if (!Array.isArray(raw)) return [];
  const out: SafeCaseStudyMetric[] = [];
  for (const entry of raw.slice(0, 12)) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const label = asStr(obj.label, 120);
    const actual = asStr(obj.actual, 120);
    if (!label && !actual) continue;
    out.push({
      label,
      baseline: asStr(obj.baseline, 120),
      actual,
      delta: asStr(obj.delta, 120),
      source: asStr(obj.source, 200),
    });
  }
  return out;
}

/**
 * Live fail-closed verification of a published, consented `case_study` item.
 * Re-verifies publication status, explicit consent, revision hash integrity,
 * revocation timestamps, and portal-backed client consent approvals on every check.
 */
export function verifyLiveCaseStudy(
  sourceClientId: string,
  caseStudyId: string,
  expectedConsentVersionHash = "",
):
  | { ok: true; item: Item; snapshot: SafeCaseStudySnapshot }
  | { ok: false; reason: string } {
  const parsedClient = clientIdSchema.safeParse(sourceClientId);
  if (!parsedClient.success) {
    return { ok: false, reason: "Invalid case study source workspace." };
  }
  const allClientItems = items(parsedClient.data);
  const found = allClientItems.find(
    (i) => i.kind === "case_study" && i.id === caseStudyId,
  );
  if (!found) {
    return { ok: false, reason: "Case study no longer exists." };
  }
  if (found.status !== "published") {
    return {
      ok: false,
      reason: `Case study "${found.title}" is "${found.status || "draft"}" (must be published).`,
    };
  }
  const d = rec(found.data);
  if (d.consent !== true) {
    return {
      ok: false,
      reason: `Case study "${found.title}" does not have active client consent.`,
    };
  }
  if (asStr(d.consentRevokedAt, 64) || asStr(d.revokedAt, 64)) {
    return {
      ok: false,
      reason: `Consent for case study "${found.title}" was revoked.`,
    };
  }

  const consentStatus = asStr(d.consentStatus, 64);
  if (consentStatus && consentStatus !== "granted") {
    return {
      ok: false,
      reason: `Case study "${found.title}" consent status is "${consentStatus}".`,
    };
  }

  const contentHash = asStr(d.contentHash, 128);
  const consentVersionHash = asStr(d.consentVersionHash, 128);
  if (contentHash && (!consentVersionHash || consentVersionHash !== contentHash)) {
    return {
      ok: false,
      reason: `Case study "${found.title}" was revised after consent and requires re-consent.`,
    };
  }
  if (
    expectedConsentVersionHash &&
    consentVersionHash &&
    consentVersionHash !== expectedConsentVersionHash
  ) {
    return {
      ok: false,
      reason: `Case study "${found.title}" consent version changed since snapshotting.`,
    };
  }

  const consentMethod = asStr(d.consentMethod, 64);
  const consentApprovalId = asStr(d.consentApprovalId, 128) || asStr(d.approvalId, 128);

  if (consentMethod === "portal_client" || consentApprovalId) {
    if (!consentApprovalId) {
      return {
        ok: false,
        reason: `Case study "${found.title}" is missing its portal consent approval record.`,
      };
    }
    const approval = allClientItems.find(
      (i) => i.kind === "approval" && i.id === consentApprovalId,
    );
    if (!approval) {
      return {
        ok: false,
        reason: `Portal consent approval for "${found.title}" no longer exists.`,
      };
    }
    const ad = rec(approval.data);
    if (
      approval.status !== "approved" ||
      asStr(ad.consentRevokedAt, 64) ||
      ad.supersededByRevision === true
    ) {
      return {
        ok: false,
        reason: `Portal consent approval for "${found.title}" is no longer approved.`,
      };
    }
    if (consentMethod === "portal_client") {
      const decidedBy = asStr(ad.decidedBy, 160);
      if (!decidedBy.startsWith("client:")) {
        return {
          ok: false,
          reason: `Portal consent approval for "${found.title}" lacks client confirmation.`,
        };
      }
      const proofContentHash = asStr(ad.proofContentHash, 128);
      if (contentHash && proofContentHash && proofContentHash !== contentHash) {
        return {
          ok: false,
          reason: `Portal consent hash for "${found.title}" no longer matches current content.`,
        };
      }
    }
  } else if (consentMethod === "admin_attested_external") {
    const prov = rec(d.consentProvenance);
    if (
      Object.keys(prov).length > 0 &&
      prov.adminAttested !== true
    ) {
      return {
        ok: false,
        reason: `External consent provenance for "${found.title}" is incomplete.`,
      };
    }
    if (contentHash && consentVersionHash !== contentHash) {
      return {
        ok: false,
        reason: `External consent hash for "${found.title}" does not match content.`,
      };
    }
  }

  const text = asStr(d.clientSafeText, 8000) || asStr(d.text, 8000);
  if (!text) {
    return {
      ok: false,
      reason: `Case study "${found.title}" has no safe text.`,
    };
  }

  return {
    ok: true,
    item: found,
    snapshot: {
      id: found.id,
      sourceClientId: parsedClient.data,
      title: found.title,
      assetType: asStr(d.assetType, 64) || "case_study",
      text,
      quote: asStr(d.quote, 1200) || asStr(d.testimonial, 1200),
      url: sanitizeHttpsUrl(d.url || d.caseUrl),
      anonymizeClient: d.anonymizeClient === true,
      metrics: extractSafeCaseStudyMetrics(d.metrics),
      consentVersionHash: consentVersionHash || contentHash,
    },
  };
}

function normalizeStepOwner(raw: unknown): StepOwner {
  const s = asStr(raw, 32).toLowerCase();
  if (s === "marvoz" || s === "client" || s === "buyer" || s === "joint") {
    return s;
  }
  if (s === "staff" || s === "agency" || s === "seller") return "marvoz";
  if (s === "prospect" || s === "customer") return "buyer";
  if (s === "both" || s === "shared") return "joint";
  return "marvoz";
}

function normalizeStepStatus(raw: unknown, done: boolean): StepStatus {
  if (done) return "done";
  const s = asStr(raw, 32).toLowerCase();
  if (s === "pending" || s === "in_progress" || s === "blocked" || s === "done") {
    return s;
  }
  return "pending";
}

function extractSafeMutualPlanSteps(rawSteps: unknown): SafeChecklistStep[] {
  if (!Array.isArray(rawSteps)) return [];
  const out: SafeChecklistStep[] = [];
  for (let i = 0; i < Math.min(rawSteps.length, 60); i++) {
    const entry = rawSteps[i];
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    // Rescue contract: snapshot ONLY steps with shared !== false
    if (obj.shared === false) continue;
    const title = asStr(obj.title, 240);
    if (!title) continue;
    const id = asStr(obj.id, 120) || `step-${i + 1}`;
    const owner = normalizeStepOwner(obj.owner);
    const done = obj.done === true || obj.status === "done";
    const status = normalizeStepStatus(obj.status, done);
    // Explicitly omit internal fields like blocker, taskId, internalNotes
    out.push({
      id,
      title,
      stage: asStr(obj.stage, 80),
      owner,
      ownerLabel: asStr(obj.ownerLabel, 80) || defaultOwnerLabel(owner),
      due: asStr(obj.due, 40),
      done,
      status,
      buyerNote: asStr(obj.buyerNote, 500),
      updatedByBuyerAt: asStr(obj.updatedByBuyerAt, 64),
    });
  }
  return out;
}

function defaultOwnerLabel(owner: StepOwner): string {
  switch (owner) {
    case "buyer":
      return "Buyer";
    case "joint":
      return "Joint";
    case "client":
      return "Client";
    default:
      return "Marvoz";
  }
}

function verifyLiveMutualPlan(
  clientId: string,
  targetId: string,
  mutualPlanId: string,
):
  | {
      ok: true;
      item: Item;
      dealId: string;
      summary: string;
      steps: SafeChecklistStep[];
    }
  | { ok: false; reason: string } {
  const found = items(clientId, "mutual_plan").find((i) => i.id === mutualPlanId);
  if (!found) {
    return { ok: false, reason: "Linked mutual action plan no longer exists." };
  }
  if (found.targetId !== targetId) {
    return {
      ok: false,
      reason: "Mutual action plan belongs to a different target (cross-target sharing blocked).",
    };
  }
  const d = rec(found.data);
  return {
    ok: true,
    item: found,
    dealId: asStr(d.dealId, 128),
    summary: asStr(d.summary, 1600),
    steps: extractSafeMutualPlanSteps(d.steps),
  };
}

function isCaseStudySourceAllowedForStaff(
  workspaceClientId: string,
  sourceClientId: string,
  ctx: Context,
): boolean {
  if (sourceClientId === workspaceClientId) return true;
  // Strictly allow cross-engagement published consented case studies ONLY inside Marvoz Growth Lab,
  // and ONLY from engagements the staff member is authorized to access!
  if (workspaceClientId !== safeGrowthLabId()) return false;
  if (ctx.role === "admin") return Boolean(readCampaign(sourceClientId));
  return Boolean(readCampaign(sourceClientId)) && canAccess(sourceClientId, ctx.actor);
}

// ---------------------------------------------------------------------------
// Snapshot & Human-Visible Summary Builder
// ---------------------------------------------------------------------------

function computeChecklistProgress(steps: SafeChecklistStep[]): {
  completed: number;
  total: number;
  lastUpdatedAt: string;
} {
  let completed = 0;
  let lastUpdatedAt = "";
  for (const s of steps) {
    if (s.done) completed += 1;
    if (s.updatedByBuyerAt && s.updatedByBuyerAt > lastUpdatedAt) {
      lastUpdatedAt = s.updatedByBuyerAt;
    }
  }
  return { completed, total: steps.length, lastUpdatedAt };
}

function extractQuestions(data: Record<string, unknown>): RoomQuestionEntry[] {
  const raw = data.questions;
  if (!Array.isArray(raw)) return [];
  const out: RoomQuestionEntry[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const id = asStr(obj.id, 120);
    const role = obj.role === "buyer" || obj.role === "staff" ? obj.role : null;
    const by = asStr(obj.by, 120);
    const text = asStr(obj.text, 2000);
    const createdAt = asStr(obj.createdAt, 64);
    if (id && role && by && text && createdAt) {
      out.push({
        id,
        role,
        by,
        text,
        createdAt,
        replyToId: asStr(obj.replyToId, 120),
      });
    }
  }
  return out.slice(-MAX_QUESTIONS);
}

function buildLiveSnapshotAndReview(
  clientId: string,
  campaign: Campaign,
  room: Item,
): {
  snapshot: BuyerRoomSnapshot;
  snapshotHash: string;
  humanSummary: HumanReviewSummary;
} {
  const target = campaign.targets.find((t) => t.id === room.targetId);
  const targetCompany = target?.company || "Selected Target";
  const buyerName = target?.buyer || "";
  const d = rec(room.data);

  const includedAssets: HumanReviewAssetCheck[] = [];
  const blockingIssues: string[] = [];

  if (!target) {
    blockingIssues.push("Selected target no longer exists in this workspace.");
  }

  // Growth Audit
  const growthAuditId = asStr(d.growthAuditId, 128);
  let growthAudit: SafeGrowthAuditSnapshot | null = null;
  if (growthAuditId) {
    const check = verifyLiveGrowthAudit(clientId, room.targetId, growthAuditId);
    if (check.ok) {
      growthAudit = check.snapshot;
      includedAssets.push({
        kind: "growth_audit",
        id: check.item.id,
        title: check.item.title,
        status: check.item.status,
        verified: true,
        note: "Approved safe client-facing growth audit report.",
      });
    } else {
      blockingIssues.push(check.reason);
      includedAssets.push({
        kind: "growth_audit",
        id: growthAuditId,
        title: "Growth Audit",
        status: "unverified",
        verified: false,
        note: check.reason,
      });
    }
  }

  // Pricing Offer (Admin only)
  const pricingItemId = asStr(d.pricingItemId, 128);
  let pricingOffer: SafePricingSnapshot | null = null;
  if (pricingItemId) {
    const check = verifyLivePricingOffer(clientId, room.targetId, pricingItemId);
    if (check.ok) {
      pricingOffer = check.snapshot;
      includedAssets.push({
        kind: "pricing",
        id: check.item.id,
        title: check.item.title,
        status: check.item.status,
        verified: true,
        note: "Admin-only approved commercial offer (buyer-safe text only; internal costs excluded).",
      });
    } else {
      blockingIssues.push(check.reason);
      includedAssets.push({
        kind: "pricing",
        id: pricingItemId,
        title: "Pricing Offer",
        status: "unverified",
        verified: false,
        note: check.reason,
      });
    }
  }

  // Proposal
  const proposalId = asStr(d.proposalId, 128);
  let proposal: SafeProposalSnapshot | null = null;
  if (proposalId) {
    const check = verifyLiveProposal(clientId, room.targetId, proposalId);
    if (check.ok) {
      proposal = check.snapshot;
      includedAssets.push({
        kind: "proposal",
        id: check.item.id,
        title: check.item.title,
        status: check.item.status,
        verified: true,
        note: "Approved commercial proposal snapshot.",
      });
    } else {
      blockingIssues.push(check.reason);
      includedAssets.push({
        kind: "proposal",
        id: proposalId,
        title: "Proposal",
        status: "unverified",
        verified: false,
        note: check.reason,
      });
    }
  }

  // Case Studies (Proof)
  const rawRefs = Array.isArray(d.caseStudyRefs) ? d.caseStudyRefs : [];
  const caseStudies: SafeCaseStudySnapshot[] = [];
  for (const rawRef of rawRefs) {
    if (!rawRef || typeof rawRef !== "object") continue;
    const obj = rawRef as Record<string, unknown>;
    const id = asStr(obj.id, 128);
    const sourceClientId = asStr(obj.sourceClientId, 64) || clientId;
    const expectedHash = asStr(obj.consentVersionHash, 128);
    if (!id) continue;
    // Enforce client isolation on non-Lab rooms
    if (clientId !== safeGrowthLabId() && sourceClientId !== clientId) {
      const reason = "Cross-client case study reference blocked.";
      blockingIssues.push(reason);
      includedAssets.push({
        kind: "case_study",
        id,
        title: "Case Study",
        status: "blocked",
        verified: false,
        note: reason,
      });
      continue;
    }
    const check = verifyLiveCaseStudy(sourceClientId, id, expectedHash);
    if (check.ok) {
      caseStudies.push(check.snapshot);
      includedAssets.push({
        kind: "case_study",
        id: check.item.id,
        title: check.item.title,
        status: check.item.status,
        verified: true,
        note: "Published with verified active client consent.",
      });
    } else {
      blockingIssues.push(check.reason);
      includedAssets.push({
        kind: "case_study",
        id,
        title: "Case Study",
        status: "unverified",
        verified: false,
        note: check.reason,
      });
    }
  }

  // Mutual Action Checklist
  const mutualPlanId = asStr(d.mutualPlanId, 128);
  let checklistSource: "mutual_plan" | "room" = "room";
  let checklistSummary = "";
  let checklist: SafeChecklistStep[] = [];
  if (mutualPlanId) {
    const check = verifyLiveMutualPlan(clientId, room.targetId, mutualPlanId);
    if (check.ok) {
      checklistSource = "mutual_plan";
      checklistSummary = check.summary;
      checklist = check.steps;
      includedAssets.push({
        kind: "mutual_plan",
        id: check.item.id,
        title: check.item.title,
        status: check.item.status || "active",
        verified: true,
        note: `${check.steps.length} shared step(s) included; internal blockers & tasks excluded.`,
      });
    } else {
      blockingIssues.push(check.reason);
      includedAssets.push({
        kind: "mutual_plan",
        id: mutualPlanId,
        title: "Mutual Action Plan",
        status: "unverified",
        verified: false,
        note: check.reason,
      });
    }
  } else {
    checklist = extractSafeMutualPlanSteps(d.customSteps);
  }

  // Structured sections from room data
  const assessmentRaw = rec(d.assessment);
  const assessment: RoomAssessment = {
    headline: asStr(assessmentRaw.headline, 240),
    summary: asStr(assessmentRaw.summary, 6000),
    challenges: asStrList(assessmentRaw.challenges, 12, 400),
    opportunity: asStr(assessmentRaw.opportunity, 4000),
    evidence: asStrList(assessmentRaw.evidence, 20, 400),
  };

  if (!assessment.summary && !growthAudit) {
    blockingIssues.push(
      "Add a personalized assessment summary or attach an approved growth audit before publishing.",
    );
  }

  const proofRaw = rec(d.proof);
  const testimonials: RoomTestimonial[] = Array.isArray(proofRaw.testimonials)
    ? proofRaw.testimonials
        .slice(0, 10)
        .map((t) => {
          const obj = rec(t);
          return {
            quote: asStr(obj.quote, 1200),
            author: asStr(obj.author, 120),
            role: asStr(obj.role, 120),
            company: asStr(obj.company, 140),
          };
        })
        .filter((t) => t.quote.length > 0)
    : [];

  const caseLinks: RoomCaseLink[] = Array.isArray(proofRaw.caseLinks)
    ? proofRaw.caseLinks
        .slice(0, 12)
        .map((l) => {
          const obj = rec(l);
          return {
            title: asStr(obj.title, 180),
            url: sanitizeHttpsUrl(obj.url),
            summary: asStr(obj.summary, 400),
          };
        })
        .filter((l) => l.title && l.url)
    : [];

  const roiRaw = rec(d.roi);
  const roiCurrency: RoiCurrency =
    roiRaw.currency === "USD" || roiRaw.currency === "EUR"
      ? roiRaw.currency
      : "INR";
  const roi: RoomRoiConfig = {
    enabled: roiRaw.enabled !== false,
    currency: roiCurrency,
    avgDealValue: Math.max(0, asNum(roiRaw.avgDealValue, 500000)),
    currentMonthlyQualifiedLeads: Math.max(
      0,
      asNum(roiRaw.currentMonthlyQualifiedLeads, 2),
    ),
    projectedMonthlyQualifiedLeads: Math.max(
      0,
      asNum(roiRaw.projectedMonthlyQualifiedLeads, 6),
    ),
    closeRatePercent: Math.min(100, Math.max(0, asNum(roiRaw.closeRatePercent, 20))),
    monthlyProgramInvestment: Math.max(
      0,
      asNum(roiRaw.monthlyProgramInvestment, 0),
    ),
    delayMonths: Math.min(24, Math.max(1, Math.round(asNum(roiRaw.delayMonths, 3)))),
    assumptionsNote:
      asStr(roiRaw.assumptionsNote, 1000) ||
      "Illustrative scenario based on buyer-adjustable pipeline assumptions. Actual outcomes depend on ICP fit, sales cycle, and execution.",
  };

  const pilotRaw = rec(d.pilot);
  const pilot: RoomPilotScope = {
    title: asStr(pilotRaw.title, 200) || "Lower-Risk Pilot Scope",
    inputs: asStrList(pilotRaw.inputs, 15, 300),
    deliverables: asStrList(pilotRaw.deliverables, 15, 300),
    timeline: asStr(pilotRaw.timeline, 2000),
    acceptanceCriteria: asStrList(pilotRaw.acceptanceCriteria, 15, 300),
    expansionPath: asStr(pilotRaw.expansionPath, 2000),
  };

  const proposalSummary = asStr(d.proposalSummary, 6000);

  const faqs: RoomFaq[] = Array.isArray(d.faqs)
    ? d.faqs
        .slice(0, 20)
        .map((f) => {
          const obj = rec(f);
          return {
            question: asStr(obj.question, 300),
            answer: asStr(obj.answer, 2000),
          };
        })
        .filter((f) => f.question && f.answer)
    : [];

  const ctaRaw = rec(d.bookingCta);
  const bookingCta: RoomBookingCta = {
    label: asStr(ctaRaw.label, 120) || "Book a working session",
    url: sanitizeHttpsUrl(ctaRaw.url),
    note: asStr(ctaRaw.note, 400),
  };

  const snapshot: BuyerRoomSnapshot = {
    targetCompany,
    buyerName,
    assessment,
    growthAudit,
    caseStudies,
    testimonials,
    caseLinks,
    roi,
    pilot,
    proposalSummary,
    proposal,
    pricingOffer,
    checklistSource,
    checklistSummary,
    checklist,
    faqs,
    bookingCta,
  };

  const snapshotHash = digest(JSON.stringify(snapshot));
  const includesPricing = Boolean(pricingItemId || pricingOffer);
  const checklistBuyerInteractive = checklist.filter(
    (s) => s.owner === "buyer" || s.owner === "joint",
  ).length;

  const humanSummary: HumanReviewSummary = {
    roomId: room.id,
    roomTitle: room.title,
    targetCompany,
    buyerName,
    snapshotHash,
    includesPricing,
    adminOnly: includesPricing,
    includedAssets,
    sectionsSummary: {
      assessmentHeadline: assessment.headline || room.title,
      assessmentExcerpt: (assessment.summary || growthAudit?.text || "").slice(
        0,
        260,
      ),
      evidenceCount:
        assessment.evidence.length + (growthAudit?.evidence.length ?? 0),
      caseStudyCount: caseStudies.length,
      testimonialCount: testimonials.length,
      caseLinkCount: caseLinks.length,
      roiEnabled: roi.enabled,
      roiCurrency: roi.currency,
      pilotInputsCount: pilot.inputs.length,
      pilotDeliverablesCount: pilot.deliverables.length,
      pilotAcceptanceCount: pilot.acceptanceCriteria.length,
      hasProposalText: Boolean(proposalSummary || proposal || pricingOffer),
      checklistTotal: checklist.length,
      checklistBuyerInteractive,
      faqCount: faqs.length,
      bookingUrl: bookingCta.url,
    },
    excludedFromBuyer: [
      "Draft, pending, rejected, or unconsented internal items",
      "Agency internal costs, margins, fee tracking, and admin-only notes",
      "Non-shared mutual plan steps, internal blockers, and staff task IDs",
      "All other targets and all other client workspaces",
      "Measurable engagement analytics (disabled until explicit buyer opt-in)",
    ],
    blockingIssues,
    readyToPublish: blockingIssues.length === 0,
  };

  return { snapshot, snapshotHash, humanSummary };
}

// ---------------------------------------------------------------------------
// Audit Logging (Never logs raw tokens or secret URLs)
// ---------------------------------------------------------------------------

export function recordRoomAudit(input: {
  clientId: string;
  roomId: string;
  adminOnly: boolean;
  actor: string;
  actorType: "admin" | "manager" | "buyer" | "system";
  action: string;
  summary: string;
}): void {
  const sql = ensureRoomSchema();
  const cleanClient = input.clientId.trim().slice(0, 64);
  const cleanRoom = input.roomId.trim().slice(0, 128);
  const cleanActor = input.actor.trim().slice(0, 160) || "unknown";
  const cleanAction = input.action.trim().slice(0, 120) || "unknown";
  // Defense-in-depth: strip any token-like strings or fragment secrets from summaries
  const cleanSummary = input.summary
    .replace(/#token=[^\s]+/gi, "#token=[redacted]")
    .replace(/RM-[A-Z0-9-]{20,}/gi, "RM-[redacted]")
    .trim()
    .slice(0, 400);
  const now = new Date().toISOString();

  sql
    .prepare(
      `INSERT INTO gtm_room_audit(id, client_id, room_id, admin_only, actor, actor_type, action, summary, created_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      crypto.randomUUID(),
      cleanClient,
      cleanRoom,
      input.adminOnly ? 1 : 0,
      cleanActor,
      input.actorType,
      cleanAction,
      cleanSummary,
      now,
    );

  audit(cleanClient, cleanActor, `rooms:${cleanAction}`);
}

function listRoomAudit(
  clientId: string,
  role: "admin" | "manager",
  hiddenRoomIds: Set<string>,
  limit = 40,
): RoomAuditRecord[] {
  const sql = ensureRoomSchema();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = sql
    .prepare(
      role === "admin"
        ? "SELECT * FROM gtm_room_audit WHERE client_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?"
        : "SELECT * FROM gtm_room_audit WHERE client_id=? AND admin_only=0 ORDER BY created_at DESC, rowid DESC LIMIT ?",
    )
    .all(clientId, safeLimit) as Record<string, unknown>[];

  const out: RoomAuditRecord[] = [];
  for (const row of rows) {
    const roomId = String(row.room_id);
    if (role !== "admin" && hiddenRoomIds.has(roomId)) continue;
    const actorType =
      row.actor_type === "admin" ||
      row.actor_type === "manager" ||
      row.actor_type === "buyer" ||
      row.actor_type === "system"
        ? row.actor_type
        : "system";
    out.push({
      id: String(row.id),
      clientId: String(row.client_id),
      roomId,
      actor: String(row.actor),
      actorType,
      action: String(row.action),
      summary: String(row.summary),
      createdAt: String(row.created_at),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Token & Session Management (Separate from Portal)
// ---------------------------------------------------------------------------

function generateRoomToken(): string {
  const block = () =>
    Array.from(
      crypto.randomBytes(5),
      (byte) => TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length],
    ).join("");
  return `RM-${block()}-${block()}-${block()}-${block()}-${block()}`;
}

export function maskRoomToken(token: string): string {
  const parts = token.split("-");
  if (parts.length !== 6) return "RM-•••••-•••••-•••••-•••••-•••••";
  return `${parts[0]}-${parts[1]}-•••••-•••••-•••••-${parts[5]}`;
}

export function normalizeRoomToken(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^RM[A-Z2-9]{25}$/.test(cleaned)) {
    const formatted = `RM-${cleaned.slice(2, 7)}-${cleaned.slice(7, 12)}-${cleaned.slice(12, 17)}-${cleaned.slice(17, 22)}-${cleaned.slice(22, 27)}`;
    return TOKEN_REGEX.test(formatted) ? formatted : "";
  }
  return "";
}

function computeTokenStatus(row: {
  revokedAt: string | null;
  expiresAt: string;
  maxUses: number | null;
  usesCount: number;
}): RoomTokenSummary["status"] {
  if (row.revokedAt) return "revoked";
  const expMs = Date.parse(row.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return "expired";
  if (row.maxUses !== null && row.usesCount >= row.maxUses) return "exhausted";
  return "active";
}

function mapTokenRow(
  row: Record<string, unknown>,
  activeSessionsCount: number,
  engagementEventsCount: number,
): RoomTokenSummary {
  const revokedAt = row.revoked_at ? String(row.revoked_at) : null;
  const expiresAt = String(row.expires_at);
  const maxUses =
    row.max_uses === null || row.max_uses === undefined
      ? null
      : Number(row.max_uses);
  const usesCount = Number(row.uses_count || 0);
  const optedIn = Number(row.engagement_opt_in || 0) === 1;

  return {
    id: String(row.id),
    clientId: String(row.client_id),
    roomId: String(row.room_id),
    targetId: String(row.target_id),
    tokenPreview: String(row.token_preview),
    label: String(row.label),
    buyerEmail: String(row.buyer_email || ""),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    expiresAt,
    maxUses,
    usesCount,
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
    revokedAt,
    revokedBy: row.revoked_by ? String(row.revoked_by) : null,
    status: computeTokenStatus({ revokedAt, expiresAt, maxUses, usesCount }),
    activeSessionsCount,
    engagementOptIn: optedIn,
    engagementOptInAt:
      optedIn && row.engagement_opt_in_at
        ? String(row.engagement_opt_in_at)
        : null,
    engagementEventsCount: optedIn ? engagementEventsCount : 0,
  };
}

function listRoomTokens(
  clientId: string,
  role: "admin" | "manager",
  hiddenRoomIds: Set<string>,
): RoomTokenSummary[] {
  const sql = ensureRoomSchema();
  const nowMs = Date.now();
  const rows = sql
    .prepare(
      role === "admin"
        ? `SELECT t.*,
            (SELECT COUNT(*) FROM gtm_room_sessions s WHERE s.token_id = t.id AND s.expires_at > ?) AS active_sessions,
            (SELECT COUNT(*) FROM gtm_room_engagement e WHERE e.token_id = t.id) AS engagement_events
           FROM gtm_room_tokens t
           WHERE t.client_id = ?
           ORDER BY t.created_at DESC, t.rowid DESC`
        : `SELECT t.*,
            (SELECT COUNT(*) FROM gtm_room_sessions s WHERE s.token_id = t.id AND s.expires_at > ?) AS active_sessions,
            (SELECT COUNT(*) FROM gtm_room_engagement e WHERE e.token_id = t.id) AS engagement_events
           FROM gtm_room_tokens t
           WHERE t.client_id = ? AND t.admin_only = 0
           ORDER BY t.created_at DESC, t.rowid DESC`,
    )
    .all(nowMs, clientId) as Record<string, unknown>[];

  const out: RoomTokenSummary[] = [];
  for (const row of rows) {
    const roomId = String(row.room_id);
    if (role !== "admin" && hiddenRoomIds.has(roomId)) continue;
    out.push(
      mapTokenRow(
        row,
        Number(row.active_sessions || 0),
        Number(row.engagement_events || 0),
      ),
    );
  }
  return out;
}

function computeRoomEngagementSummary(
  clientId: string,
  roomId: string,
): RoomEngagementSummary {
  const sql = ensureRoomSchema();
  const optedInRow = sql
    .prepare(
      "SELECT COUNT(*) AS cnt FROM gtm_room_tokens WHERE client_id=? AND room_id=? AND engagement_opt_in=1",
    )
    .get(clientId, roomId) as Record<string, unknown> | undefined;
  const optedInBuyers = Number(optedInRow?.cnt || 0);

  if (optedInBuyers === 0) {
    return {
      optedInBuyers: 0,
      totalEvents: 0,
      sectionViews: {},
      roiModeledCount: 0,
      faqOpenedCount: 0,
      ctaClickedCount: 0,
      lastEventAt: null,
    };
  }

  // Only aggregate events belonging to tokens that STILL have engagement_opt_in = 1
  const rows = sql
    .prepare(
      `SELECT e.event_type, e.section_key, e.created_at
       FROM gtm_room_engagement e
       INNER JOIN gtm_room_tokens t ON t.id = e.token_id
       WHERE e.client_id = ? AND e.room_id = ? AND t.engagement_opt_in = 1
       ORDER BY e.created_at DESC`,
    )
    .all(clientId, roomId) as Record<string, unknown>[];

  const sectionViews: Record<string, number> = {};
  let roiModeledCount = 0;
  let faqOpenedCount = 0;
  let ctaClickedCount = 0;
  let lastEventAt: string | null = null;

  for (const row of rows) {
    const type = String(row.event_type);
    const sec = String(row.section_key);
    const at = String(row.created_at);
    if (!lastEventAt || at > lastEventAt) lastEventAt = at;
    if (type === "section_view") {
      sectionViews[sec] = (sectionViews[sec] || 0) + 1;
    } else if (type === "roi_modeled") {
      roiModeledCount += 1;
    } else if (type === "faq_opened") {
      faqOpenedCount += 1;
    } else if (type === "cta_clicked") {
      ctaClickedCount += 1;
    }
  }

  return {
    optedInBuyers,
    totalEvents: rows.length,
    sectionViews,
    roiModeledCount,
    faqOpenedCount,
    ctaClickedCount,
    lastEventAt,
  };
}

function clearRoomSessions(clientId: string, roomId: string): void {
  const sql = ensureRoomSchema();
  sql
    .prepare("DELETE FROM gtm_room_sessions WHERE client_id=? AND room_id=?")
    .run(clientId, roomId);
}

function revokeAllRoomTokens(
  clientId: string,
  roomId: string,
  actor: string,
): void {
  ensureRoomSchema();
  const now = new Date().toISOString();
  transaction((sql) => {
    sql
      .prepare(
        "UPDATE gtm_room_tokens SET revoked_at=COALESCE(revoked_at, ?), revoked_by=COALESCE(revoked_by, ?) WHERE client_id=? AND room_id=?",
      )
      .run(now, actor, clientId, roomId);
    sql
      .prepare("DELETE FROM gtm_room_sessions WHERE client_id=? AND room_id=?")
      .run(clientId, roomId);
  });
}

export function redeemRoomToken(rawToken: string):
  | {
      ok: true;
      sessionToken: string;
      expiresAtMs: number;
      session: RoomSessionContext;
    }
  | { ok: false; error: string } {
  ensureRoomSchema();
  const normalized = normalizeRoomToken(rawToken);
  if (!normalized) {
    return { ok: false, error: "Invalid, expired, or revoked room access code." };
  }

  const tokenHash = digest(normalized);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const redeemed = transaction((sql) => {
    const row = sql
      .prepare("SELECT * FROM gtm_room_tokens WHERE token_hash=?")
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!row) return null;
    if (row.revoked_at) return null;

    const expMs = Date.parse(String(row.expires_at));
    if (!Number.isFinite(expMs) || expMs <= nowMs) return null;

    const maxUses =
      row.max_uses === null || row.max_uses === undefined
        ? null
        : Number(row.max_uses);
    const usesCount = Number(row.uses_count || 0);
    if (maxUses !== null && usesCount >= maxUses) return null;

    const clientId = String(row.client_id);
    const roomId = String(row.room_id);
    const targetId = String(row.target_id);
    const tokenId = String(row.id);
    const label = String(row.label);
    const engagementOptIn = Number(row.engagement_opt_in || 0) === 1;
    const engagementOptInAt =
      engagementOptIn && row.engagement_opt_in_at
        ? String(row.engagement_opt_in_at)
        : null;

    // Verify room still exists and is published inside same client + target
    const roomRow = sql
      .prepare(
        "SELECT id, status, target_id FROM gtm_items WHERE client_id=? AND kind='buyer_room' AND id=?",
      )
      .get(clientId, roomId) as Record<string, unknown> | undefined;
    if (
      !roomRow ||
      String(roomRow.status) !== "published" ||
      String(roomRow.target_id) !== targetId
    ) {
      return null;
    }

    const sessionToken = crypto.randomBytes(32).toString("base64url");
    const sessionHash = digest(sessionToken);
    const sessionExpiresMs = Math.min(expMs, nowMs + MAX_SESSION_TTL_MS);

    sql
      .prepare(
        "UPDATE gtm_room_tokens SET uses_count = uses_count + 1, last_used_at = ? WHERE id = ?",
      )
      .run(nowIso, tokenId);

    sql
      .prepare(
        `INSERT INTO gtm_room_sessions(
          session_hash, token_id, client_id, room_id, target_id, label,
          created_at, expires_at, last_seen_at
        ) VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        sessionHash,
        tokenId,
        clientId,
        roomId,
        targetId,
        label,
        nowIso,
        sessionExpiresMs,
        nowIso,
      );

    return {
      sessionToken,
      expiresAtMs: sessionExpiresMs,
      session: {
        clientId,
        roomId,
        targetId,
        tokenId,
        label,
        expiresAt: new Date(sessionExpiresMs).toISOString(),
        engagementOptIn,
        engagementOptInAt,
      } satisfies RoomSessionContext,
      tokenPreview: String(row.token_preview),
      adminOnly: Number(row.admin_only || 0) === 1,
    };
  });

  if (!redeemed) {
    return { ok: false, error: "Invalid, expired, or revoked room access code." };
  }

  // Verify campaign & target still exist outside transaction
  const campaign = readCampaign(redeemed.session.clientId);
  if (
    !campaign ||
    !campaign.targets.some((t) => t.id === redeemed.session.targetId)
  ) {
    const sql = ensureRoomSchema();
    sql
      .prepare("DELETE FROM gtm_room_sessions WHERE session_hash=?")
      .run(digest(redeemed.sessionToken));
    return { ok: false, error: "Invalid, expired, or revoked room access code." };
  }

  recordRoomAudit({
    clientId: redeemed.session.clientId,
    roomId: redeemed.session.roomId,
    adminOnly: redeemed.adminOnly,
    actor: `buyer:${redeemed.session.label}`,
    actorType: "buyer",
    action: "session.redeem",
    summary: `Buyer "${redeemed.session.label}" opened room using token ${redeemed.tokenPreview}.`,
  });

  return {
    ok: true,
    sessionToken: redeemed.sessionToken,
    expiresAtMs: redeemed.expiresAtMs,
    session: redeemed.session,
  };
}

async function readRoomCookie(request?: Request): Promise<string | undefined> {
  if (request) {
    const raw = request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((c) => c.startsWith(ROOM_COOKIE_NAME + "="))
      ?.slice(ROOM_COOKIE_NAME.length + 1);
    return raw ? decodeURIComponent(raw) : undefined;
  }
  return (await cookies()).get(ROOM_COOKIE_NAME)?.value;
}

export async function resolveRoomSession(
  request?: Request,
): Promise<RoomSessionContext | null> {
  const token = await readRoomCookie(request);
  if (!token || !SESSION_TOKEN_REGEX.test(token)) return null;

  const sql = ensureRoomSchema();
  const sessionHash = digest(token);
  const nowMs = Date.now();

  const row = sql
    .prepare(
      `SELECT s.*, t.revoked_at, t.expires_at AS token_expires_at,
              t.engagement_opt_in, t.engagement_opt_in_at
       FROM gtm_room_sessions s
       INNER JOIN gtm_room_tokens t ON t.id = s.token_id
       WHERE s.session_hash = ?`,
    )
    .get(sessionHash) as Record<string, unknown> | undefined;

  if (!row) return null;

  const sessionExpMs = Number(row.expires_at || 0);
  const tokenExpMs = Date.parse(String(row.token_expires_at || ""));
  if (
    row.revoked_at ||
    !Number.isFinite(sessionExpMs) ||
    sessionExpMs <= nowMs ||
    !Number.isFinite(tokenExpMs) ||
    tokenExpMs <= nowMs
  ) {
    sql
      .prepare("DELETE FROM gtm_room_sessions WHERE session_hash=?")
      .run(sessionHash);
    return null;
  }

  const clientId = String(row.client_id);
  const roomId = String(row.room_id);
  const targetId = String(row.target_id);

  // Re-verify live room status and target scope on EVERY request
  const room = items(clientId, "buyer_room").find((i) => i.id === roomId);
  if (!room || room.status !== "published" || room.targetId !== targetId) {
    return null;
  }

  const campaign = readCampaign(clientId);
  if (!campaign || !campaign.targets.some((t) => t.id === targetId)) {
    return null;
  }

  // Throttled last_seen_at update
  const lastSeenMs = Date.parse(String(row.last_seen_at || ""));
  if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > LAST_SEEN_THROTTLE_MS) {
    sql
      .prepare("UPDATE gtm_room_sessions SET last_seen_at=? WHERE session_hash=?")
      .run(new Date(nowMs).toISOString(), sessionHash);
  }

  const engagementOptIn = Number(row.engagement_opt_in || 0) === 1;
  return {
    clientId,
    roomId,
    targetId,
    tokenId: String(row.token_id),
    label: String(row.label),
    expiresAt: new Date(Math.min(sessionExpMs, tokenExpMs)).toISOString(),
    engagementOptIn,
    engagementOptInAt:
      engagementOptIn && row.engagement_opt_in_at
        ? String(row.engagement_opt_in_at)
        : null,
  };
}

export async function endRoomSession(request: Request): Promise<void> {
  const token = await readRoomCookie(request);
  if (!token || !SESSION_TOKEN_REGEX.test(token)) return;
  const sql = ensureRoomSchema();
  sql
    .prepare("DELETE FROM gtm_room_sessions WHERE session_hash=?")
    .run(digest(token));
}

// ---------------------------------------------------------------------------
// Live Re-Verified Buyer Room Projection (Fail-Closed on Every Access)
// ---------------------------------------------------------------------------

export function buildBuyerRoomProjection(
  session: RoomSessionContext,
): BuyerRoomProjection {
  const room = items(session.clientId, "buyer_room").find(
    (i) => i.id === session.roomId,
  );
  if (!room || room.status !== "published" || room.targetId !== session.targetId) {
    throw new Problem("This buyer room is no longer available.", 401);
  }

  const campaign = readCampaign(session.clientId);
  if (!campaign) {
    throw new Problem("This buyer room is no longer available.", 401);
  }
  const target = campaign.targets.find((t) => t.id === session.targetId);
  if (!target) {
    throw new Problem("This buyer room is no longer available.", 401);
  }

  // Re-check live token engagement opt-in state
  const sql = ensureRoomSchema();
  const tokenRow = sql
    .prepare(
      "SELECT revoked_at, expires_at, engagement_opt_in, engagement_opt_in_at FROM gtm_room_tokens WHERE id=? AND client_id=? AND room_id=?",
    )
    .get(session.tokenId, session.clientId, session.roomId) as
    | Record<string, unknown>
    | undefined;
  if (
    !tokenRow ||
    tokenRow.revoked_at ||
    Date.parse(String(tokenRow.expires_at)) <= Date.now()
  ) {
    throw new Problem("Room access has expired or been revoked.", 401);
  }

  const engagementOptIn = Number(tokenRow.engagement_opt_in || 0) === 1;
  const engagementOptInAt =
    engagementOptIn && tokenRow.engagement_opt_in_at
      ? String(tokenRow.engagement_opt_in_at)
      : null;

  const d = rec(room.data);
  const storedSnap = rec(d.buyerSnapshot);
  const { snapshot: liveSnapshot } = buildLiveSnapshotAndReview(
    session.clientId,
    campaign,
    room,
  );

  // Reconfirm every linked asset LIVE (fail-closed):
  // Serve the human-reviewed snapshot ONLY when live approval & target scope still pass!
  const growthAuditId = asStr(d.growthAuditId, 128);
  let verifiedGrowthAudit: SafeGrowthAuditSnapshot | null = null;
  if (growthAuditId && storedSnap.growthAudit && typeof storedSnap.growthAudit === "object") {
    const liveAudit = verifyLiveGrowthAudit(
      session.clientId,
      session.targetId,
      growthAuditId,
    );
    if (liveAudit.ok) {
      verifiedGrowthAudit = storedSnap.growthAudit as SafeGrowthAuditSnapshot;
    }
  }

  const pricingItemId = asStr(d.pricingItemId, 128);
  let verifiedPricingOffer: SafePricingSnapshot | null = null;
  if (pricingItemId && storedSnap.pricingOffer && typeof storedSnap.pricingOffer === "object") {
    const livePricing = verifyLivePricingOffer(
      session.clientId,
      session.targetId,
      pricingItemId,
    );
    if (livePricing.ok) {
      verifiedPricingOffer = storedSnap.pricingOffer as SafePricingSnapshot;
    }
  }

  const proposalId = asStr(d.proposalId, 128);
  let verifiedProposal: SafeProposalSnapshot | null = null;
  if (proposalId && storedSnap.proposal && typeof storedSnap.proposal === "object") {
    const liveProp = verifyLiveProposal(
      session.clientId,
      session.targetId,
      proposalId,
    );
    if (liveProp.ok) {
      verifiedProposal = storedSnap.proposal as SafeProposalSnapshot;
    }
  }

  // Case studies: strictly reconfirm live publication, active consent, hash match, AND portal approval!
  const verifiedCaseStudies: SafeCaseStudySnapshot[] = [];
  const rawRefs = Array.isArray(d.caseStudyRefs) ? d.caseStudyRefs : [];
  for (const rawRef of rawRefs) {
    if (!rawRef || typeof rawRef !== "object") continue;
    const obj = rawRef as Record<string, unknown>;
    const id = asStr(obj.id, 128);
    const sourceClientId = asStr(obj.sourceClientId, 64) || session.clientId;
    const expectedHash = asStr(obj.consentVersionHash, 128);
    if (!id) continue;
    if (
      session.clientId !== safeGrowthLabId() &&
      sourceClientId !== session.clientId
    ) {
      continue;
    }
    const liveCase = verifyLiveCaseStudy(sourceClientId, id, expectedHash);
    if (liveCase.ok) {
      verifiedCaseStudies.push(liveCase.snapshot);
    }
  }

  // Mutual plan checklist: live progress for snapshotted/shared steps only
  const mutualPlanId = asStr(d.mutualPlanId, 128);
  let checklistSource: "mutual_plan" | "room" = "room";
  let checklistSummary = liveSnapshot.checklistSummary;
  let checklistSteps: SafeChecklistStep[] = liveSnapshot.checklist;
  if (mutualPlanId) {
    const livePlan = verifyLiveMutualPlan(
      session.clientId,
      session.targetId,
      mutualPlanId,
    );
    if (livePlan.ok) {
      checklistSource = "mutual_plan";
      checklistSummary = livePlan.summary;
      checklistSteps = livePlan.steps;
    } else {
      checklistSource = "room";
      checklistSteps = [];
    }
  }

  const sellerName =
    session.clientId === safeGrowthLabId()
      ? "Marvoz"
      : campaignDisplayName(campaign);

  return {
    roomId: room.id,
    title: room.title,
    sellerName,
    targetCompany: target.company,
    buyerName: target.buyer || "",
    publishedAt: asStr(d.publishedAt, 64) || room.updatedAt,
    session: {
      label: session.label,
      expiresAt: session.expiresAt,
      engagementOptIn,
      engagementOptInAt,
    },
    assessment: {
      ...liveSnapshot.assessment,
      growthAudit: verifiedGrowthAudit,
    },
    proof: {
      caseStudies: verifiedCaseStudies,
      testimonials: liveSnapshot.testimonials,
      caseLinks: liveSnapshot.caseLinks,
    },
    roi: {
      ...liveSnapshot.roi,
      estimateDisclaimer:
        "Illustrative estimates only — figures update dynamically from your inputs and are not guaranteed outcomes.",
    },
    pilot: liveSnapshot.pilot,
    commercial: {
      proposalSummary: liveSnapshot.proposalSummary,
      proposal: verifiedProposal,
      pricingOffer: verifiedPricingOffer,
    },
    checklist: {
      source: checklistSource,
      summary: checklistSummary,
      steps: checklistSteps,
    },
    faqs: liveSnapshot.faqs,
    bookingCta: liveSnapshot.bookingCta,
    questions: extractQuestions(d),
  };
}

// ---------------------------------------------------------------------------
// Buyer Actions on /api/room (Strictly Scoped to Session's Room & Target)
// ---------------------------------------------------------------------------

const buyerAskQuestionSchema = z.strictObject({
  action: z.literal("ask_question"),
  text: z.string().trim().min(2).max(2000),
});

const buyerToggleChecklistSchema = z.strictObject({
  action: z.literal("toggle_checklist"),
  stepId: z.string().trim().min(1).max(120),
  done: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

const buyerEngagementConsentSchema = z.strictObject({
  action: z.literal("set_engagement_consent"),
  optIn: z.boolean(),
});

const buyerRecordEngagementSchema = z.strictObject({
  action: z.literal("record_engagement"),
  event: z.enum(ENGAGEMENT_EVENTS),
  section: z.enum(ENGAGEMENT_SECTIONS),
});

const buyerActionSchema = z.discriminatedUnion("action", [
  buyerAskQuestionSchema,
  buyerToggleChecklistSchema,
  buyerEngagementConsentSchema,
  buyerRecordEngagementSchema,
]);

export function executeBuyerRoomAction(
  session: RoomSessionContext,
  rawPayload: unknown,
): { action: string; detail: string } {
  const input = parseOrThrow(buyerActionSchema, rawPayload);
  const room = items(session.clientId, "buyer_room").find(
    (i) => i.id === session.roomId,
  );
  if (!room || room.status !== "published" || room.targetId !== session.targetId) {
    throw new Problem("This buyer room is no longer available.", 401);
  }
  const roomAdminOnly = isRoomAdminOnly(room);
  const d = rec(room.data);
  const now = new Date().toISOString();

  switch (input.action) {
    case "ask_question": {
      const existing = extractQuestions(d);
      const entry: RoomQuestionEntry = {
        id: crypto.randomUUID(),
        role: "buyer",
        by: session.label,
        text: input.text,
        createdAt: now,
        replyToId: "",
      };
      const updatedQuestions = [...existing, entry].slice(-MAX_QUESTIONS);
      put(
        session.clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: room.status,
          due: room.due,
          data: {
            ...d,
            questions: updatedQuestions,
            lastBuyerQuestionAt: now,
          },
        },
        room.id,
      );
      recordRoomAudit({
        clientId: session.clientId,
        roomId: room.id,
        adminOnly: roomAdminOnly,
        actor: `buyer:${session.label}`,
        actorType: "buyer",
        action: "buyer.question",
        summary: `Buyer "${session.label}" submitted a question.`,
      });
      return { action: "ask_question", detail: entry.id };
    }

    case "toggle_checklist": {
      const mutualPlanId = asStr(d.mutualPlanId, 128);
      let updatedSteps: SafeChecklistStep[] = [];
      let matchedStepTitle = "";

      if (mutualPlanId) {
        const plan = items(session.clientId, "mutual_plan").find(
          (i) => i.id === mutualPlanId && i.targetId === room.targetId,
        );
        if (!plan) {
          throw new Problem("Linked mutual action plan is no longer available.", 404);
        }
        const pd = rec(plan.data);
        const rawSteps = Array.isArray(pd.steps) ? pd.steps : [];
        let foundIndex = -1;
        for (let i = 0; i < rawSteps.length; i++) {
          const s = rec(rawSteps[i]);
          const sid = asStr(s.id, 120) || `step-${i + 1}`;
          if (sid === input.stepId) {
            foundIndex = i;
            break;
          }
        }
        if (foundIndex < 0) {
          throw new Problem("Checklist step not found.", 404);
        }
        const targetStep = rec(rawSteps[foundIndex]);
        if (targetStep.shared === false) {
          throw new Problem("Checklist step not found.", 404);
        }
        const owner = normalizeStepOwner(targetStep.owner);
        if (owner !== "buyer" && owner !== "joint") {
          throw new Problem(
            "Only buyer-owned or joint action steps can be updated from the buyer room.",
            403,
          );
        }
        matchedStepTitle = asStr(targetStep.title, 200);

        // Sync back to mutual_plan preserving ALL other data & step fields per Rescue contract
        const nextRawSteps = rawSteps.map((entry, idx) => {
          if (idx !== foundIndex) return entry;
          const cur = rec(entry);
          return {
            ...cur,
            done: input.done,
            status: input.done ? "done" : "pending",
            completedAt: input.done ? now : "",
            updatedByBuyerAt: now,
            buyerNote:
              input.note !== undefined ? input.note : asStr(cur.buyerNote, 500),
          };
        });

        // Sequential top-level put (never nested transactions)
        put(
          session.clientId,
          {
            kind: "mutual_plan",
            targetId: plan.targetId,
            title: plan.title,
            status: plan.status,
            due: plan.due,
            data: {
              ...pd,
              steps: nextRawSteps,
              lastBuyerProgressAt: now,
            },
          },
          plan.id,
        );

        updatedSteps = extractSafeMutualPlanSteps(nextRawSteps);
      } else {
        const currentSteps = extractSafeMutualPlanSteps(d.customSteps);
        const foundIndex = currentSteps.findIndex((s) => s.id === input.stepId);
        if (foundIndex < 0) {
          throw new Problem("Checklist step not found.", 404);
        }
        const step = currentSteps[foundIndex];
        if (step.owner !== "buyer" && step.owner !== "joint") {
          throw new Problem(
            "Only buyer-owned or joint action steps can be updated from the buyer room.",
            403,
          );
        }
        matchedStepTitle = step.title;
        updatedSteps = currentSteps.map((s, idx) =>
          idx !== foundIndex
            ? s
            : {
                ...s,
                done: input.done,
                status: input.done ? "done" : "pending",
                buyerNote: input.note !== undefined ? input.note : s.buyerNote,
                updatedByBuyerAt: now,
              },
        );
      }

      const progress = computeChecklistProgress(updatedSteps);
      const prevSnap = rec(d.buyerSnapshot);
      put(
        session.clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: room.status,
          due: room.due,
          data: {
            ...d,
            ...(mutualPlanId ? {} : { customSteps: updatedSteps }),
            buyerSnapshot: {
              ...prevSnap,
              checklist: updatedSteps,
            },
            buyerChecklistProgress: progress,
            lastBuyerProgressAt: now,
          },
        },
        room.id,
      );

      recordRoomAudit({
        clientId: session.clientId,
        roomId: room.id,
        adminOnly: roomAdminOnly,
        actor: `buyer:${session.label}`,
        actorType: "buyer",
        action: "buyer.checklist",
        summary: `Buyer "${session.label}" marked "${matchedStepTitle.slice(0, 80)}" as ${input.done ? "completed" : "open"}.`,
      });
      return { action: "toggle_checklist", detail: input.stepId };
    }

    case "set_engagement_consent": {
      const sql = ensureRoomSchema();
      transaction((tx) => {
        tx.prepare(
          "UPDATE gtm_room_tokens SET engagement_opt_in=?, engagement_opt_in_at=? WHERE id=? AND client_id=? AND room_id=?",
        ).run(
          input.optIn ? 1 : 0,
          input.optIn ? now : null,
          session.tokenId,
          session.clientId,
          session.roomId,
        );
        if (!input.optIn) {
          tx.prepare("DELETE FROM gtm_room_engagement WHERE token_id=?").run(
            session.tokenId,
          );
        }
      });

      recordRoomAudit({
        clientId: session.clientId,
        roomId: room.id,
        adminOnly: roomAdminOnly,
        actor: `buyer:${session.label}`,
        actorType: "buyer",
        action: input.optIn ? "buyer.engagement_opt_in" : "buyer.engagement_opt_out",
        summary: input.optIn
          ? `Buyer "${session.label}" opted in to engagement tracking.`
          : `Buyer "${session.label}" opted out of engagement tracking (history cleared).`,
      });
      void sql;
      return {
        action: "set_engagement_consent",
        detail: input.optIn ? "opted_in" : "opted_out",
      };
    }

    case "record_engagement": {
      const sql = ensureRoomSchema();
      const row = sql
        .prepare(
          "SELECT engagement_opt_in FROM gtm_room_tokens WHERE id=? AND client_id=? AND room_id=?",
        )
        .get(session.tokenId, session.clientId, session.roomId) as
        | Record<string, unknown>
        | undefined;
      if (!row || Number(row.engagement_opt_in || 0) !== 1) {
        throw new Problem(
          "Measurable engagement tracking is disabled until you explicitly opt in.",
          403,
        );
      }

      const countRow = sql
        .prepare("SELECT COUNT(*) AS cnt FROM gtm_room_engagement WHERE token_id=?")
        .get(session.tokenId) as Record<string, unknown> | undefined;
      if (Number(countRow?.cnt || 0) < MAX_ENGAGEMENT_EVENTS_PER_TOKEN) {
        sql
          .prepare(
            `INSERT INTO gtm_room_engagement(id, client_id, room_id, token_id, event_type, section_key, created_at)
             VALUES(?,?,?,?,?,?,?)`,
          )
          .run(
            crypto.randomUUID(),
            session.clientId,
            session.roomId,
            session.tokenId,
            input.event,
            input.section,
            now,
          );
      }
      return { action: "record_engagement", detail: `${input.event}:${input.section}` };
    }
  }
}

// ---------------------------------------------------------------------------
// Staff GTM Section Actions (strict Zod per action)
// ---------------------------------------------------------------------------

const httpsOrEmptySchema = z
  .string()
  .trim()
  .max(500)
  .refine((val) => val === "" || sanitizeHttpsUrl(val) !== "", {
    message: "URL must be a valid https:// link.",
  });

const isoDateOrEmpty = z.union([z.literal(""), z.iso.date()]);

const caseStudyRefSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  sourceClientId: clientIdSchema.optional(),
  consentVersionHash: z.string().trim().max(128).optional(),
});

const testimonialSchema = z.strictObject({
  quote: z.string().trim().min(1).max(1200),
  author: z.string().trim().max(120).default(""),
  role: z.string().trim().max(120).default(""),
  company: z.string().trim().max(140).default(""),
});

const caseLinkSchema = z.strictObject({
  title: z.string().trim().min(1).max(180),
  url: z
    .string()
    .trim()
    .min(8)
    .max(500)
    .refine((val) => sanitizeHttpsUrl(val) !== "", {
      message: "Case link URL must use https://.",
    }),
  summary: z.string().trim().max(400).default(""),
});

const assessmentSchema = z.strictObject({
  headline: z.string().trim().max(240).default(""),
  summary: z.string().trim().max(6000).default(""),
  challenges: z.array(z.string().trim().min(1).max(400)).max(12).default([]),
  opportunity: z.string().trim().max(4000).default(""),
  evidence: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
});

const roiSchema = z.strictObject({
  enabled: z.boolean().default(true),
  currency: z.enum(ROI_CURRENCIES).default("INR"),
  avgDealValue: z.number().finite().min(0).max(1_000_000_000).default(500000),
  currentMonthlyQualifiedLeads: z.number().finite().min(0).max(10000).default(2),
  projectedMonthlyQualifiedLeads: z.number().finite().min(0).max(10000).default(6),
  closeRatePercent: z.number().finite().min(0).max(100).default(20),
  monthlyProgramInvestment: z.number().finite().min(0).max(100_000_000).default(0),
  delayMonths: z.number().int().min(1).max(24).default(3),
  assumptionsNote: z.string().trim().max(1000).default(""),
});

const pilotSchema = z.strictObject({
  title: z.string().trim().max(200).default("Lower-Risk Pilot Scope"),
  inputs: z.array(z.string().trim().min(1).max(300)).max(15).default([]),
  deliverables: z.array(z.string().trim().min(1).max(300)).max(15).default([]),
  timeline: z.string().trim().max(2000).default(""),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(300)).max(15).default([]),
  expansionPath: z.string().trim().max(2000).default(""),
});

const faqSchema = z.strictObject({
  question: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(2000),
});

const bookingCtaSchema = z.strictObject({
  label: z.string().trim().max(120).default("Book a working session"),
  url: httpsOrEmptySchema.default(""),
  note: z.string().trim().max(400).default(""),
});

const customStepSchema = z.strictObject({
  id: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(240),
  stage: z.string().trim().max(80).default("Alignment"),
  owner: z.enum(STEP_OWNERS).default("joint"),
  ownerLabel: z.string().trim().max(80).optional(),
  due: isoDateOrEmpty.default(""),
  done: z.boolean().default(false),
});

const summarySchema = z.strictObject({});

const draftFromContextSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  growthAuditId: z.string().trim().max(128).default(""),
  pricingItemId: z.string().trim().max(128).default(""),
  proposalId: z.string().trim().max(128).default(""),
  mutualPlanId: z.string().trim().max(128).default(""),
  caseStudyRefs: z.array(caseStudyRefSchema).max(12).default([]),
  useAi: z.boolean().default(false),
});

const saveRoomSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  targetId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(200),
  due: isoDateOrEmpty.default(""),
  dealId: z.string().trim().max(128).default(""),
  growthAuditId: z.string().trim().max(128).default(""),
  pricingItemId: z.string().trim().max(128).default(""),
  proposalId: z.string().trim().max(128).default(""),
  mutualPlanId: z.string().trim().max(128).default(""),
  caseStudyRefs: z.array(caseStudyRefSchema).max(12).default([]),
  assessment: assessmentSchema,
  proof: z
    .strictObject({
      testimonials: z.array(testimonialSchema).max(10).default([]),
      caseLinks: z.array(caseLinkSchema).max(12).default([]),
    })
    .default({ testimonials: [], caseLinks: [] }),
  roi: roiSchema,
  pilot: pilotSchema,
  proposalSummary: z.string().trim().max(6000).default(""),
  faqs: z.array(faqSchema).max(20).default([]),
  bookingCta: bookingCtaSchema.default({
    label: "Book a working session",
    url: "",
    note: "",
  }),
  customSteps: z.array(customStepSchema).max(40).default([]),
});

const idOnlySchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const publishRoomSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  reviewedSnapshotHash: z.string().trim().min(16).max(128),
  humanReviewed: z.literal(true),
});

const issueTokenSchema = z.strictObject({
  roomId: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(80),
  buyerEmail: z
    .union([z.literal(""), z.string().trim().max(200).pipe(z.email())])
    .default(""),
  expiresInDays: z.number().int().min(1).max(MAX_TOKEN_DAYS).optional(),
  expiresAt: z.string().trim().max(64).optional(),
  maxUses: z.number().int().min(1).max(100).nullable().optional(),
});

const revokeTokenSchema = z.strictObject({
  tokenId: z.string().trim().min(1).max(128),
});

const replyQuestionSchema = z.strictObject({
  roomId: z.string().trim().min(1).max(128),
  questionId: z.string().trim().max(128).default(""),
  text: z.string().trim().min(1).max(2000),
});

const syncMutualPlanSchema = z.strictObject({
  roomId: z.string().trim().min(1).max(128),
});

function collectEligibleAssets(ctx: Context) {
  const clientId = ctx.campaign.id;
  const isLab = clientId === safeGrowthLabId();
  const visibleItems = filterItemsForRole(items(clientId), ctx.role);

  const growthAudits = visibleItems
    .filter((i) => i.kind === "growth_audit" && i.status === "approved")
    .map((i) => ({
      id: i.id,
      targetId: i.targetId,
      title: i.title,
      status: i.status,
      updatedAt: i.updatedAt,
      excerpt: asStr(i.data.text, 240),
    }));

  // Pricing offers are STRICTLY admin-only
  const pricingOffers =
    ctx.role === "admin"
      ? visibleItems
          .filter(
            (i) =>
              i.kind === "pricing" &&
              (i.status === "approved" || i.status === "accepted"),
          )
          .map((i) => ({
            id: i.id,
            targetId: i.targetId,
            title: i.title,
            status: i.status,
            mode: i.data.mode === "assisted" ? "assisted" : "managed",
            monthlyInr: Math.max(0, Math.round(asNum(i.data.monthlyInr, 0))),
            updatedAt: i.updatedAt,
          }))
      : [];

  const approvalById = new Map<string, Item>();
  for (const a of visibleItems) {
    if (a.kind === "approval") approvalById.set(a.id, a);
  }

  const proposals = visibleItems
    .filter((i) => {
      if (i.kind !== "proposal") return false;
      const approvalId = asStr(i.data.approvalId, 128);
      const linked = approvalId ? approvalById.get(approvalId) : undefined;
      if (linked?.status === "rejected") return false;
      return i.status === "approved" || linked?.status === "approved";
    })
    .map((i) => ({
      id: i.id,
      targetId: i.targetId,
      title: i.title,
      status: i.status,
      documentType: asStr(i.data.documentType, 40) || "proposal",
      currency: asStr(i.data.currency, 10) || "INR",
      totalAmount: Math.max(0, asNum(i.data.totalAmount, 0)),
      dealId: asStr(i.data.dealId, 128),
      updatedAt: i.updatedAt,
    }));

  const mutualPlans = visibleItems
    .filter((i) => i.kind === "mutual_plan")
    .map((i) => ({
      id: i.id,
      targetId: i.targetId,
      title: i.title,
      status: i.status || "active",
      dealId: asStr(i.data.dealId, 128),
      sharedStepsCount: extractSafeMutualPlanSteps(i.data.steps).length,
      updatedAt: i.updatedAt,
    }));

  // Case studies: current workspace always; plus authorized engagements ONLY when operating in Growth Lab
  const candidateClients: Array<{ id: string; name: string }> = [
    { id: clientId, name: campaignDisplayName(ctx.campaign) },
  ];
  if (isLab) {
    const portfolio = loadCampaignPortfolio();
    for (const c of portfolio.clients ?? []) {
      if (c.id === clientId) continue;
      if (ctx.role === "admin" || canAccess(c.id, ctx.actor)) {
        candidateClients.push({ id: c.id, name: c.name || c.id });
      }
    }
  }

  const caseStudies: Array<{
    id: string;
    sourceClientId: string;
    sourceClientName: string;
    title: string;
    assetType: string;
    quote: string;
    url: string;
    consentVersionHash: string;
    updatedAt: string;
  }> = [];

  for (const source of candidateClients) {
    const rawCases = filterItemsForRole(
      items(source.id, "case_study"),
      ctx.role,
    );
    for (const cs of rawCases) {
      const verified = verifyLiveCaseStudy(source.id, cs.id);
      if (!verified.ok) continue;
      caseStudies.push({
        id: cs.id,
        sourceClientId: source.id,
        sourceClientName: source.name,
        title: verified.snapshot.title,
        assetType: verified.snapshot.assetType,
        quote: verified.snapshot.quote,
        url: verified.snapshot.url,
        consentVersionHash: verified.snapshot.consentVersionHash,
        updatedAt: cs.updatedAt,
      });
    }
  }

  return {
    isGrowthLab: isLab,
    growthAudits,
    pricingOffers,
    proposals,
    mutualPlans,
    caseStudies,
  };
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  ensureRoomSchema();
  const clientId = ctx.campaign.id;

  switch (action) {
    case "summary": {
      parseOrThrow(summarySchema, payload ?? {});
      const allRooms = items(clientId, "buyer_room");
      const hiddenRoomIds = new Set<string>();
      const visibleRooms: Item[] = [];
      for (const room of allRooms) {
        if (isRoomAdminOnly(room) && ctx.role !== "admin") {
          hiddenRoomIds.add(room.id);
        } else {
          visibleRooms.push(room);
        }
      }

      const tokens = listRoomTokens(clientId, ctx.role, hiddenRoomIds);
      const roomSummaries = visibleRooms.map((room) => {
        const { humanSummary } = buildLiveSnapshotAndReview(
          clientId,
          ctx.campaign,
          room,
        );
        const roomTokens = tokens.filter((t) => t.roomId === room.id);
        const engagement = computeRoomEngagementSummary(clientId, room.id);
        const questions = extractQuestions(rec(room.data));
        const buyerQuestions = questions.filter((q) => q.role === "buyer").length;
        return {
          room,
          humanSummary,
          activeTokensCount: roomTokens.filter((t) => t.status === "active").length,
          activeSessionsCount: roomTokens.reduce(
            (sum, t) => sum + t.activeSessionsCount,
            0,
          ),
          buyerQuestionsCount: buyerQuestions,
          engagement,
        };
      });

      const isLab = clientId === safeGrowthLabId();
      const defaultBookingUrl = isLab
        ? sanitizeHttpsUrl(
            setting<{ value?: Launch }>("campaign:launch")?.value?.booking,
          )
        : "";

      return {
        isGrowthLab: isLab,
        role: ctx.role,
        defaultBookingUrl,
        rooms: roomSummaries,
        eligibleAssets: collectEligibleAssets(ctx),
        tokens,
        audit: listRoomAudit(clientId, ctx.role, hiddenRoomIds, 40),
      };
    }

    case "draft_from_context": {
      const input = parseOrThrow(draftFromContextSchema, payload);
      const target = requireTarget(ctx.campaign, input.targetId);

      if (input.pricingItemId && ctx.role !== "admin") {
        throw new Problem(
          "Only an admin can attach pricing offers to a buyer room.",
          403,
        );
      }

      let growthAuditSnap: SafeGrowthAuditSnapshot | null = null;
      if (input.growthAuditId) {
        const check = verifyLiveGrowthAudit(
          clientId,
          target.id,
          input.growthAuditId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
        growthAuditSnap = check.snapshot;
      }

      let pricingSnap: SafePricingSnapshot | null = null;
      if (input.pricingItemId) {
        const check = verifyLivePricingOffer(
          clientId,
          target.id,
          input.pricingItemId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
        pricingSnap = check.snapshot;
      }

      let proposalSnap: SafeProposalSnapshot | null = null;
      if (input.proposalId) {
        const check = verifyLiveProposal(clientId, target.id, input.proposalId);
        if (!check.ok) throw new Problem(check.reason, 409);
        proposalSnap = check.snapshot;
      }

      let mutualPlanSteps: SafeChecklistStep[] = [];
      let linkedDealId = "";
      if (input.mutualPlanId) {
        const check = verifyLiveMutualPlan(
          clientId,
          target.id,
          input.mutualPlanId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
        mutualPlanSteps = check.steps;
        linkedDealId = check.dealId;
      }

      const validCaseRefs: CaseStudyRef[] = [];
      for (const ref of input.caseStudyRefs) {
        const src = ref.sourceClientId || clientId;
        if (!isCaseStudySourceAllowedForStaff(clientId, src, ctx)) {
          throw new Problem("Unauthorized case study source workspace.", 403);
        }
        const check = verifyLiveCaseStudy(src, ref.id);
        if (!check.ok) throw new Problem(check.reason, 409);
        validCaseRefs.push({
          id: check.item.id,
          sourceClientId: src,
          consentVersionHash: check.snapshot.consentVersionHash,
        });
      }

      // Grounded non-financial context: approved business_dna + approved knowledge
      const visibleItems = filterItemsForRole(items(clientId), ctx.role);
      const approvedDna = visibleItems.find(
        (i) => i.kind === "business_dna" && i.status === "approved",
      );
      const dnaSnippet = approvedDna ? asStr(approvedDna.data.text, 600) : "";
      const approvedKnowledge = knowledgeFor(
        clientId,
        `${target.company} ${target.project || ""} ${target.angle || ""}`,
      ).slice(0, 800);

      const sellerName =
        clientId === safeGrowthLabId()
          ? "Marvoz"
          : campaignDisplayName(ctx.campaign);

      const evidence: string[] = [];
      if (target.source) evidence.push(`Public source: ${target.source}`);
      if (target.projectEvidence) {
        evidence.push(`Project evidence: ${target.projectEvidence}`);
      }
      if (growthAuditSnap) {
        for (const e of growthAuditSnap.evidence.slice(0, 6)) {
          evidence.push(e);
        }
      }

      const challenges: string[] = [];
      if (target.angle) challenges.push(target.angle);
      if (target.project) {
        challenges.push(`Active initiative noted: ${target.project}`);
      }
      if (challenges.length === 0) {
        challenges.push(
          "Confirm top pipeline bottlenecks and buyer qualification gaps during our kickoff review.",
        );
      }

      let summaryText = growthAuditSnap
        ? growthAuditSnap.text.slice(0, 1800)
        : [
            `Prepared for ${target.company}${target.buyer ? ` (${target.buyer})` : ""} by ${sellerName}.`,
            target.angle ? `Focus area: ${target.angle}` : "",
            target.project ? `Relevant project context: ${target.project}` : "",
            dnaSnippet ? `Alignment context: ${dnaSnippet}` : "",
            !target.angle && !target.project && !dnaSnippet
              ? "Add verified target findings and evidence before publishing."
              : "",
          ]
            .filter(Boolean)
            .join("\n\n");

      let opportunityText =
        ctx.service.mode === "assisted"
          ? "Structured Assisted GTM collaboration combining curated research, verified target qualification, and shared weekly execution checkpoints."
          : "Managed GTM execution covering buyer research, verified signal monitoring, compliant outreach workflows, and executive pipeline reviews.";

      let aiPolished = false;
      if (input.useAi) {
        if (ctx.role !== "admin") {
          throw new Problem("AI draft refinement is restricted to admins.", 403);
        }
        // Never include pricing/costs/private financials in AI prompts
        const prompt = [
          `Write a concise, factual buyer-safe assessment summary (2 short paragraphs, no invented metrics or guarantees) for ${target.company} from ${sellerName}.`,
          `Use ONLY the verified facts below:`,
          `Target angle: ${target.angle || "Not specified"}`,
          `Project context: ${target.project || "Not specified"}`,
          growthAuditSnap
            ? `Approved growth audit excerpt:\n${growthAuditSnap.text.slice(0, 1500)}`
            : "",
          approvedKnowledge
            ? `Approved knowledge:\n${approvedKnowledge}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        try {
          const { response } = await generate(prompt, {
            config: { temperature: 0.2, maxOutputTokens: 1024 },
            timeout: 20_000,
          });
          const aiText = response?.text?.trim() || "";
          if (aiText) {
            summaryText = aiText.slice(0, 5000);
            aiPolished = true;
          }
        } catch {
          // Keep deterministic grounded summary when AI is unavailable or returns no text
        }
      }

      const defaultBookingUrl =
        clientId === safeGrowthLabId()
          ? sanitizeHttpsUrl(
              setting<{ value?: Launch }>("campaign:launch")?.value?.booking,
            )
          : "";
      const serviceModeLabel =
        pricingSnap?.mode === "assisted" || ctx.service.mode === "assisted"
          ? "Assisted GTM"
          : "Managed GTM";

      const draftPayload = {
        targetId: target.id,
        title: `Executive Room — ${target.company}`,
        due: "",
        dealId: linkedDealId,
        growthAuditId: input.growthAuditId,
        pricingItemId: input.pricingItemId,
        proposalId: input.proposalId,
        mutualPlanId: input.mutualPlanId,
        caseStudyRefs: validCaseRefs.map(({ id, sourceClientId }) => ({
          id,
          sourceClientId,
        })),
        assessment: {
          headline: `Personalized GTM Assessment for ${target.company}`,
          summary: summaryText,
          challenges,
          opportunity: opportunityText,
          evidence,
        },
        proof: {
          testimonials: [],
          caseLinks: [],
        },
        roi: {
          enabled: true,
          currency: "INR" as RoiCurrency,
          avgDealValue: 500000,
          currentMonthlyQualifiedLeads: 2,
          projectedMonthlyQualifiedLeads: 6,
          closeRatePercent: 20,
          monthlyProgramInvestment:
            pricingSnap && ctx.role === "admin" ? pricingSnap.monthlyInr : 0,
          delayMonths: 3,
          assumptionsNote:
            "Illustrative estimate only. Adjust deal size, qualified pipeline volume, close rate, and delay window to test scenarios.",
        },
        pilot: {
          title: `90-Day Lower-Risk ${serviceModeLabel} Pilot`,
          inputs: [
            "Approved ICP boundaries, target geographies, and exclusion list",
            "Approved product/service positioning and verified proof points",
            "Weekly 30-minute review stakeholder",
          ],
          deliverables: [
            "Verified target account shortlist with evidence-backed buying signals",
            "Human-approved buyer outreach sequences and messaging pack",
            "Qualified buyer meetings, structured call notes, and mutual action plan",
          ],
          timeline:
            "Weeks 1–2: ICP calibration & message approval · Weeks 3–8: Controlled outreach & qualification · Weeks 9–12: Pipeline review & expansion decision",
          acceptanceCriteria: [
            "100% of external outreach and case claims reviewed and approved before use",
            "Weekly progress and pipeline attribution report reviewed jointly",
            "Clear go / no-go decision at Day 90 based on verified qualified conversations",
          ],
          expansionPath: `Upon meeting pilot acceptance criteria, transition smoothly into ongoing ${serviceModeLabel} with expanded segment coverage and shared quarterly targets.`,
        },
        proposalSummary: proposalSnap
          ? `Approved ${proposalSnap.documentType} (${proposalSnap.quoteRef || proposalSnap.title}) attached below for executive review.`
          : pricingSnap
            ? `Approved ${serviceModeLabel} commercial offer attached below.`
            : "Scope, pilot milestones, and commercial structure summarized for alignment before formal contracting.",
        faqs: [
          {
            question: "How does human approval work before any outreach goes out?",
            answer:
              "Every messaging sequence, target list, and external claim requires explicit human review before activation. Nothing is sent automatically without sign-off.",
          },
          {
            question: "What is the difference between Managed GTM and Assisted GTM?",
            answer:
              "Managed GTM gives you end-to-end execution by the Marvoz delivery team with executive approvals. Assisted GTM pairs Marvoz research and orchestration with shared client-owned follow-up tasks.",
          },
          {
            question: "How is our data protected?",
            answer:
              "Each workspace and private buyer room is isolated with expiring, revocable access tokens, human-reviewed snapshots, and opt-in-only engagement tracking.",
          },
        ],
        bookingCta: {
          label: "Book a 30-minute working session",
          url: defaultBookingUrl,
          note: defaultBookingUrl
            ? "Pick a time to walk through the pilot scope and answer stakeholder questions."
            : "Add your HTTPS scheduling link to activate direct booking.",
        },
        customSteps:
          mutualPlanSteps.length > 0
            ? []
            : [
                {
                  id: "step-review-assessment",
                  title: "Review assessment and confirm priority ICP segments",
                  stage: "Alignment",
                  owner: "buyer" as StepOwner,
                  ownerLabel: "Buyer",
                  due: "",
                  done: false,
                },
                {
                  id: "step-confirm-pilot",
                  title: "Confirm pilot inputs, deliverables, and acceptance criteria",
                  stage: "Scope",
                  owner: "joint" as StepOwner,
                  ownerLabel: "Joint",
                  due: "",
                  done: false,
                },
                {
                  id: "step-kickoff",
                  title: "Schedule kickoff and activate weekly review cadence",
                  stage: "Launch",
                  owner: "marvoz" as StepOwner,
                  ownerLabel: "Marvoz",
                  due: "",
                  done: false,
                },
              ],
      };

      return { draft: draftPayload, aiPolished };
    }

    case "save": {
      const input = parseOrThrow(saveRoomSchema, payload);
      const target = requireTarget(ctx.campaign, input.targetId);

      let existing: Item | undefined;
      if (input.id) {
        existing = requireRoom(clientId, input.id, ctx.role);
        if (existing.targetId !== target.id) {
          throw new Problem(
            "Target cannot be changed on an existing buyer room (no cross-target sharing).",
            400,
          );
        }
      }

      if (input.pricingItemId && ctx.role !== "admin") {
        throw new Problem(
          "Only an admin can attach pricing offers to a buyer room.",
          403,
        );
      }

      // Validate EVERY linked asset strictly on save (same client, same target, approved/consented)
      if (input.growthAuditId) {
        const check = verifyLiveGrowthAudit(
          clientId,
          target.id,
          input.growthAuditId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
      }

      if (input.pricingItemId) {
        const check = verifyLivePricingOffer(
          clientId,
          target.id,
          input.pricingItemId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
      }

      if (input.proposalId) {
        const check = verifyLiveProposal(clientId, target.id, input.proposalId);
        if (!check.ok) throw new Problem(check.reason, 409);
      }

      let resolvedDealId = input.dealId;
      if (input.mutualPlanId) {
        const check = verifyLiveMutualPlan(
          clientId,
          target.id,
          input.mutualPlanId,
        );
        if (!check.ok) throw new Problem(check.reason, 409);
        if (!resolvedDealId && check.dealId) resolvedDealId = check.dealId;
      }

      const verifiedCaseRefs: CaseStudyRef[] = [];
      for (const ref of input.caseStudyRefs) {
        const src = ref.sourceClientId || clientId;
        if (!isCaseStudySourceAllowedForStaff(clientId, src, ctx)) {
          throw new Problem(
            "Case study source workspace is not authorized for this room.",
            403,
          );
        }
        const check = verifyLiveCaseStudy(src, ref.id);
        if (!check.ok) throw new Problem(check.reason, 409);
        if (!verifiedCaseRefs.some((x) => x.id === check.item.id && x.sourceClientId === src)) {
          verifiedCaseRefs.push({
            id: check.item.id,
            sourceClientId: src,
            consentVersionHash: check.snapshot.consentVersionHash,
          });
        }
      }

      const existingData = existing ? rec(existing.data) : {};
      const existingQuestions = extractQuestions(existingData);
      const existingCustomSteps = extractSafeMutualPlanSteps(
        existingData.customSteps,
      );
      const existingCustomById = new Map(existingCustomSteps.map((s) => [s.id, s]));

      const cleanCustomSteps: SafeChecklistStep[] = input.customSteps.map(
        (s, idx) => {
          const sid = s.id || `step-${idx + 1}`;
          const prev = existingCustomById.get(sid);
          return {
            id: sid,
            title: s.title,
            stage: s.stage,
            owner: s.owner,
            ownerLabel: s.ownerLabel || defaultOwnerLabel(s.owner),
            due: s.due,
            done: s.done,
            status: s.done ? "done" : "pending",
            buyerNote: prev?.buyerNote || "",
            updatedByBuyerAt: prev?.updatedByBuyerAt || "",
          };
        },
      );

      const includesPricing = Boolean(input.pricingItemId);
      const baseData: Record<string, unknown> = {
        adminOnly: includesPricing,
        visibility: includesPricing ? "admin" : "staff",
        includesPricing,
        dealId: resolvedDealId,
        growthAuditId: input.growthAuditId,
        pricingItemId: input.pricingItemId,
        proposalId: input.proposalId,
        mutualPlanId: input.mutualPlanId,
        caseStudyRefs: verifiedCaseRefs,
        assessment: input.assessment,
        proof: input.proof,
        roi: input.roi,
        pilot: input.pilot,
        proposalSummary: input.proposalSummary,
        faqs: input.faqs,
        bookingCta: {
          label: input.bookingCta.label || "Book a working session",
          url: sanitizeHttpsUrl(input.bookingCta.url),
          note: input.bookingCta.note || "",
        },
        customSteps: cleanCustomSteps,
        questions: existingQuestions,
        lastBuyerProgressAt: asStr(existingData.lastBuyerProgressAt, 64),
        createdBy: asStr(existingData.createdBy, 120) || ctx.actor,
        updatedBy: ctx.actor,
      };

      const previewItem: Item = {
        id: existing?.id || "pending",
        kind: "buyer_room",
        clientId,
        targetId: target.id,
        title: input.title,
        status: existing?.status || "draft",
        due: input.due,
        data: baseData,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const { snapshot, snapshotHash } = buildLiveSnapshotAndReview(
        clientId,
        ctx.campaign,
        previewItem,
      );

      const prevHash = asStr(existingData.snapshotHash, 128);
      const contentChanged = !existing || prevHash !== snapshotHash;
      // Editing content on a published room reverts to draft to enforce fresh human-visible review
      const nextStatus =
        existing?.status === "published" && !contentChanged
          ? "published"
          : "draft";

      const draft: Draft = {
        kind: "buyer_room",
        targetId: target.id,
        title: input.title,
        status: nextStatus,
        due: input.due,
        data: {
          ...baseData,
          buyerSnapshot: snapshot,
          buyerChecklistProgress: computeChecklistProgress(snapshot.checklist),
          snapshotHash,
          reviewedSnapshotHash: contentChanged
            ? ""
            : asStr(existingData.reviewedSnapshotHash, 128),
          reviewedBy: contentChanged ? "" : asStr(existingData.reviewedBy, 120),
          reviewedAt: contentChanged ? "" : asStr(existingData.reviewedAt, 64),
          publishedAt:
            nextStatus === "published" ? asStr(existingData.publishedAt, 64) : "",
          publishedBy:
            nextStatus === "published"
              ? asStr(existingData.publishedBy, 120)
              : "",
        },
      };

      const saved = put(clientId, draft, existing?.id);

      // Keep gtm_room_tokens and gtm_room_audit admin_only aligned if pricing flag changed
      if (includesPricing) {
        const sql = ensureRoomSchema();
        sql
          .prepare(
            "UPDATE gtm_room_tokens SET admin_only=1 WHERE client_id=? AND room_id=?",
          )
          .run(clientId, saved.id);
        sql
          .prepare(
            "UPDATE gtm_room_audit SET admin_only=1 WHERE client_id=? AND room_id=?",
          )
          .run(clientId, saved.id);
      }
      if (existing?.status === "published" && nextStatus !== "published") {
        clearRoomSessions(clientId, saved.id);
      }

      const review = buildLiveSnapshotAndReview(clientId, ctx.campaign, saved);
      recordRoomAudit({
        clientId,
        roomId: saved.id,
        adminOnly: includesPricing,
        actor: ctx.actor,
        actorType: ctx.role,
        action: existing ? "room.update" : "room.create",
        summary: `${existing ? "Updated" : "Created"} buyer room "${saved.title}" for ${target.company}${includesPricing ? " (admin-only pricing attached)" : ""}.`,
      });

      return { room: saved, humanSummary: review.humanSummary };
    }

    case "preview_summary": {
      const input = parseOrThrow(idOnlySchema, payload);
      const room = requireRoom(clientId, input.id, ctx.role);
      const review = buildLiveSnapshotAndReview(clientId, ctx.campaign, room);
      return { room, humanSummary: review.humanSummary };
    }

    case "publish": {
      const input = parseOrThrow(publishRoomSchema, payload);
      const room = requireRoom(clientId, input.id, ctx.role);
      const review = buildLiveSnapshotAndReview(clientId, ctx.campaign, room);

      if (review.humanSummary.blockingIssues.length > 0) {
        throw new Problem(
          `Cannot publish room: ${review.humanSummary.blockingIssues[0]}`,
          409,
        );
      }
      if (input.reviewedSnapshotHash !== review.snapshotHash) {
        throw new Problem(
          "Room content or linked assets changed since review. Review the latest human-visible summary before publishing.",
          409,
        );
      }

      const d = rec(room.data);
      const now = new Date().toISOString();
      const includesPricing = review.humanSummary.includesPricing;
      if (includesPricing && ctx.role !== "admin") {
        throw new Problem(
          "Only an admin can publish a pricing-linked buyer room.",
          403,
        );
      }

      const published = put(
        clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: "published",
          due: room.due,
          data: {
            ...d,
            adminOnly: includesPricing,
            visibility: includesPricing ? "admin" : "staff",
            includesPricing,
            buyerSnapshot: review.snapshot,
            buyerChecklistProgress: computeChecklistProgress(
              review.snapshot.checklist,
            ),
            snapshotHash: review.snapshotHash,
            reviewedSnapshotHash: review.snapshotHash,
            reviewedBy: ctx.actor,
            reviewedAt: now,
            publishedAt: now,
            publishedBy: ctx.actor,
          },
        },
        room.id,
      );

      recordRoomAudit({
        clientId,
        roomId: published.id,
        adminOnly: includesPricing,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "room.publish",
        summary: `Human-reviewed and published room "${published.title}" (${review.humanSummary.includedAssets.length} linked asset(s)).`,
      });

      return { room: published, humanSummary: review.humanSummary };
    }

    case "unpublish": {
      const input = parseOrThrow(idOnlySchema, payload);
      const room = requireRoom(clientId, input.id, ctx.role);
      const d = rec(room.data);
      const updated = put(
        clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: "draft",
          due: room.due,
          data: {
            ...d,
            publishedAt: "",
            publishedBy: "",
          },
        },
        room.id,
      );
      clearRoomSessions(clientId, room.id);
      recordRoomAudit({
        clientId,
        roomId: room.id,
        adminOnly: isRoomAdminOnly(room),
        actor: ctx.actor,
        actorType: ctx.role,
        action: "room.unpublish",
        summary: `Unpublished room "${room.title}" and closed active buyer sessions.`,
      });
      return { room: updated };
    }

    case "revoke_room": {
      const input = parseOrThrow(idOnlySchema, payload);
      const room = requireRoom(clientId, input.id, ctx.role);
      const d = rec(room.data);
      const now = new Date().toISOString();
      const updated = put(
        clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: "revoked",
          due: room.due,
          data: {
            ...d,
            revokedAt: now,
            revokedBy: ctx.actor,
          },
        },
        room.id,
      );
      revokeAllRoomTokens(clientId, room.id, ctx.actor);
      recordRoomAudit({
        clientId,
        roomId: room.id,
        adminOnly: isRoomAdminOnly(room),
        actor: ctx.actor,
        actorType: ctx.role,
        action: "room.revoke",
        summary: `Revoked room "${room.title}" and invalidated all access tokens and sessions.`,
      });
      return { room: updated };
    }

    case "delete": {
      const input = parseOrThrow(idOnlySchema, payload);
      const room = requireRoom(clientId, input.id, ctx.role);
      const adminOnly = isRoomAdminOnly(room);
      revokeAllRoomTokens(clientId, room.id, ctx.actor);
      remove(clientId, "buyer_room", room.id);
      recordRoomAudit({
        clientId,
        roomId: room.id,
        adminOnly,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "room.delete",
        summary: `Deleted buyer room "${room.title}".`,
      });
      return { deleted: true, id: room.id };
    }

    case "issue_token": {
      const input = parseOrThrow(issueTokenSchema, payload);
      const room = requireRoom(clientId, input.roomId, ctx.role);
      if (room.status !== "published") {
        throw new Problem(
          "Review the human-visible summary and publish this room before issuing buyer access.",
          409,
        );
      }

      const review = buildLiveSnapshotAndReview(clientId, ctx.campaign, room);
      if (review.humanSummary.blockingIssues.length > 0) {
        throw new Problem(
          `Cannot issue buyer token: ${review.humanSummary.blockingIssues[0]}`,
          409,
        );
      }

      const nowMs = Date.now();
      let expiresAtIso: string;
      if (input.expiresAt) {
        const parsedMs = Date.parse(input.expiresAt);
        if (!Number.isFinite(parsedMs) || parsedMs <= nowMs) {
          throw new Problem("Token expiry must be in the future.", 400);
        }
        if (parsedMs > nowMs + MAX_TOKEN_DAYS * 86400_000) {
          throw new Problem(
            `Token expiry cannot exceed ${MAX_TOKEN_DAYS} days.`,
            400,
          );
        }
        expiresAtIso = new Date(parsedMs).toISOString();
      } else {
        const days = input.expiresInDays ?? 14;
        expiresAtIso = new Date(nowMs + days * 86400_000).toISOString();
      }

      const maxUses =
        input.maxUses === undefined || input.maxUses === null
          ? null
          : input.maxUses;
      const roomAdminOnly = isRoomAdminOnly(room);

      const issued = transaction((sql) => {
        let token = generateRoomToken();
        for (let i = 0; i < 16; i++) {
          const exists = sql
            .prepare("SELECT 1 FROM gtm_room_tokens WHERE token_hash=?")
            .get(digest(token));
          if (!exists) break;
          token = generateRoomToken();
        }
        const id = crypto.randomUUID();
        const createdAt = new Date(nowMs).toISOString();
        const preview = maskRoomToken(token);

        sql
          .prepare(
            `INSERT INTO gtm_room_tokens(
              id, client_id, room_id, target_id, admin_only, token_hash,
              token_preview, label, buyer_email, created_by, created_at,
              expires_at, max_uses, uses_count, last_used_at, revoked_at,
              revoked_by, engagement_opt_in, engagement_opt_in_at
            ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,NULL,NULL,NULL,0,NULL)`,
          )
          .run(
            id,
            clientId,
            room.id,
            room.targetId,
            roomAdminOnly ? 1 : 0,
            digest(token),
            preview,
            input.label,
            input.buyerEmail || "",
            ctx.actor,
            createdAt,
            expiresAtIso,
            maxUses,
          );

        const tokenRecord: RoomTokenSummary = {
          id,
          clientId,
          roomId: room.id,
          targetId: room.targetId,
          tokenPreview: preview,
          label: input.label,
          buyerEmail: input.buyerEmail || "",
          createdBy: ctx.actor,
          createdAt,
          expiresAt: expiresAtIso,
          maxUses,
          usesCount: 0,
          lastUsedAt: null,
          revokedAt: null,
          revokedBy: null,
          status: "active",
          activeSessionsCount: 0,
          engagementOptIn: false,
          engagementOptInAt: null,
          engagementEventsCount: 0,
        };
        return { token, tokenRecord };
      });

      recordRoomAudit({
        clientId,
        roomId: room.id,
        adminOnly: roomAdminOnly,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "token.issue",
        summary: `Issued private room token for "${issued.tokenRecord.label}" (${issued.tokenRecord.tokenPreview}), expires ${issued.tokenRecord.expiresAt.slice(0, 10)}.`,
      });

      // Return raw token & fragment share path ONCE — never persisted or logged
      return {
        token: issued.token,
        sharePath: `${ROOM_PATH}#token=${issued.token}`,
        tokenRecord: issued.tokenRecord,
      };
    }

    case "revoke_token": {
      const input = parseOrThrow(revokeTokenSchema, payload);
      const sql = ensureRoomSchema();
      const row = sql
        .prepare("SELECT * FROM gtm_room_tokens WHERE id=? AND client_id=?")
        .get(input.tokenId, clientId) as Record<string, unknown> | undefined;
      if (!row) {
        throw new Problem("Room access token not found.", 404);
      }
      const roomId = String(row.room_id);
      const tokenAdminOnly = Number(row.admin_only || 0) === 1;
      const room = items(clientId, "buyer_room").find((i) => i.id === roomId);
      if ((tokenAdminOnly || (room && isRoomAdminOnly(room))) && ctx.role !== "admin") {
        throw new Problem(
          "Pricing-linked buyer room tokens are restricted to admins.",
          403,
        );
      }

      const now = new Date().toISOString();
      const updated = transaction((tx) => {
        tx.prepare(
          "UPDATE gtm_room_tokens SET revoked_at=?, revoked_by=? WHERE id=? AND client_id=?",
        ).run(now, ctx.actor, input.tokenId, clientId);
        tx.prepare("DELETE FROM gtm_room_sessions WHERE token_id=?").run(
          input.tokenId,
        );
        const fresh = tx
          .prepare("SELECT * FROM gtm_room_tokens WHERE id=? AND client_id=?")
          .get(input.tokenId, clientId) as Record<string, unknown>;
        return mapTokenRow(fresh, 0, 0);
      });

      recordRoomAudit({
        clientId,
        roomId,
        adminOnly: tokenAdminOnly || Boolean(room && isRoomAdminOnly(room)),
        actor: ctx.actor,
        actorType: ctx.role,
        action: "token.revoke",
        summary: `Revoked buyer room token "${updated.label}" (${updated.tokenPreview}).`,
      });

      return { tokenRecord: updated };
    }

    case "reply_question": {
      const input = parseOrThrow(replyQuestionSchema, payload);
      const room = requireRoom(clientId, input.roomId, ctx.role);
      const d = rec(room.data);
      const existing = extractQuestions(d);
      const now = new Date().toISOString();
      const reply: RoomQuestionEntry = {
        id: crypto.randomUUID(),
        role: "staff",
        by: ctx.role === "admin" ? "Marvoz Advisory" : `Team (${ctx.actor})`,
        text: input.text,
        createdAt: now,
        replyToId: input.questionId || "",
      };
      const updatedQuestions = [...existing, reply].slice(-MAX_QUESTIONS);
      const saved = put(
        clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: room.status,
          due: room.due,
          data: {
            ...d,
            questions: updatedQuestions,
            lastStaffReplyAt: now,
          },
        },
        room.id,
      );

      recordRoomAudit({
        clientId,
        roomId: room.id,
        adminOnly: isRoomAdminOnly(room),
        actor: ctx.actor,
        actorType: ctx.role,
        action: "question.reply",
        summary: `Posted staff reply in room "${room.title}".`,
      });

      return { room: saved, reply };
    }

    case "sync_mutual_plan": {
      const input = parseOrThrow(syncMutualPlanSchema, payload);
      const room = requireRoom(clientId, input.roomId, ctx.role);
      const d = rec(room.data);
      const mutualPlanId = asStr(d.mutualPlanId, 128);
      if (!mutualPlanId) {
        throw new Problem("This room does not have a linked mutual action plan.", 400);
      }
      const check = verifyLiveMutualPlan(clientId, room.targetId, mutualPlanId);
      if (!check.ok) throw new Problem(check.reason, 409);

      const prevSnap = rec(d.buyerSnapshot);
      const saved = put(
        clientId,
        {
          kind: "buyer_room",
          targetId: room.targetId,
          title: room.title,
          status: room.status,
          due: room.due,
          data: {
            ...d,
            buyerSnapshot: {
              ...prevSnap,
              checklistSource: "mutual_plan",
              checklistSummary: check.summary,
              checklist: check.steps,
            },
            buyerChecklistProgress: computeChecklistProgress(check.steps),
          },
        },
        room.id,
      );
      return { room: saved, checklist: check.steps };
    }

    default:
      throw new Problem(`Unknown rooms action: ${action}`, 400);
  }
}
