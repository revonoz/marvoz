import { createHash } from "node:crypto";
import { load as loadHtml } from "cheerio";
import { z } from "zod";
import { AiUnavailable, generate } from "../gemini";
import { publicFetch } from "../publicWeb";
import {
  matchesExclusion,
  newTarget,
  sourceDomain,
  type Campaign,
} from "../sales/campaign";
import { metered, policy as meterPolicy } from "../sales/meter";
import { googleProfiles } from "../serpApi";
import { providerKey } from "../vault";
import { providerRequest, requestSearch, SearchError } from "../webSearch";
import { knowledgeFor, type PassportData } from "./knowledge";
import type { Context, Draft, Item } from "./model";
import {
  Problem,
  audit,
  items,
  put,
  remove,
  updateCampaign,
} from "./store";

export const OPPORTUNITY_TYPES = [
  "rfq_tender",
  "project_notice",
  "reverse_gtm",
  "competitor_intel",
  "customer_lookalike",
  "channel_distributor",
  "exhibition",
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const OPPORTUNITY_STATUSES = [
  "new",
  "reviewing",
  "bid",
  "no_bid",
  "promoted",
  "archived",
] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const BID_DECISIONS = [
  "undecided",
  "bid",
  "no_bid",
  "watch",
] as const;
export type BidDecisionValue = (typeof BID_DECISIONS)[number];

export const PAID_PROVIDERS = ["exa", "serpapi", "firecrawl"] as const;
export type PaidRadarProvider = (typeof PAID_PROVIDERS)[number];

export const RADAR_PROVIDERS = [
  "auto",
  "exa",
  "serpapi",
  "firecrawl",
  "public_url",
] as const;
export type RadarProvider = (typeof RADAR_PROVIDERS)[number];

export const EXHIBITION_PHASES = ["pre_event", "live", "post_event"] as const;
export type ExhibitionPhase = (typeof EXHIBITION_PHASES)[number];

export const REGIONS = [
  "India",
  "North America",
  "Europe",
  "Middle East",
  "APAC",
  "LATAM",
  "Africa",
  "Global",
] as const;
export type MarketRegion = (typeof REGIONS)[number];

export type EvidenceLink = {
  url: string;
  quote: string;
  field: string;
  observedAt: string;
};

export type EligibilityStatus =
  | "eligible"
  | "partial"
  | "ineligible"
  | "unknown";

export type EligibilityAssessment = {
  criteria: string[];
  met: string[];
  gaps: string[];
  status: EligibilityStatus;
};

export type PassportMatchResult = {
  score: number;
  passportIds: string[];
  passportCount: number;
  matchedCapabilities: string[];
  matchedCertifications: string[];
  matchedGeographies: string[];
  gaps: string[];
  constraintFlags: string[];
  approvalTriggers: string[];
  rationale: string;
  evaluatedAt: string;
};

export type BidDecision = {
  decision: BidDecisionValue;
  rationale: string;
  riskFlags: string[];
  decidedBy: string;
  decidedAt: string;
};

export type ReverseGtmMeta = {
  painSignals: string[];
  buyerTriggers: string[];
  incumbentStack: string;
  urgency: "high" | "medium" | "low";
};

export type CompetitorLookalikeMeta = {
  competitorName: string;
  lookalikeAttributes: string[];
  switchingTriggers: string[];
  sharedSignals: string[];
};

export type ChannelDistributorMeta = {
  partnerType: "distributor" | "reseller" | "system_integrator" | "oem" | "agency";
  territory: string;
  existingBrands: string[];
  channelFitNotes: string;
};

export type ExhibitionMeta = {
  phase: ExhibitionPhase;
  eventName: string;
  eventDate: string;
  venue: string;
  exhibitorListUrl: string;
  boothTargets: string[];
  preEventPlan: string;
  postEventFollowUp: string;
};

export type CategoryMeta = {
  reverseGtm?: ReverseGtmMeta;
  competitor?: CompetitorLookalikeMeta;
  channel?: ChannelDistributorMeta;
  exhibition?: ExhibitionMeta;
};

export type OpportunityData = {
  type: OpportunityType;
  url: string;
  requirements: string[];
  country: string;
  region: MarketRegion;
  city: string;
  organization: string;
  source:
    | "exa"
    | "serpapi"
    | "firecrawl"
    | "public_url"
    | "manual_import"
    | "watch";
  watchId: string;
  summary: string;
  evidence: EvidenceLink[];
  deadline: string;
  eligibility: EligibilityAssessment;
  estimatedValueInr: number | null;
  currency: string;
  passportMatch: PassportMatchResult;
  bidDecision: BidDecision;
  categoryMeta: CategoryMeta;
  promotedTargetId: string;
  promotedTaskIds: string[];
  promotedApprovalId: string;
  promotedDealId: string;
  discoveredAt: string;
  lastCheckedAt: string;
  fingerprint: string;
};

export type RadarWatchStatus =
  | "idle"
  | "ok"
  | "skipped_budget"
  | "skipped_unauth"
  | "error";

export type RadarWatchData = {
  category: OpportunityType;
  query: string;
  sourceMode: RadarProvider;
  urls: string[];
  includeDomains: string[];
  country: string;
  region: MarketRegion | "";
  cadenceHours: number;
  maxResults: number;
  paidAuthorized: boolean;
  authorizedBy: string;
  useAiExtraction: boolean;
  lastRunAt: string;
  lastStatus: RadarWatchStatus;
  lastMessage: string;
  lastFoundCount: number;
  totalFoundCount: number;
  runCount: number;
};

export type RadarSpendPolicy = {
  section: "radar";
  adminOnly: true;
  paused: boolean;
  dailyCallCap: number;
  monthlyCallCap: number;
  dailyUsdCap: number;
  monthlyUsdCap: number;
  allowScheduledPaid: boolean;
  aiExtractionEnabled: boolean;
  allowedProviders: PaidRadarProvider[];
  updatedBy: string;
  updatedAt: string;
};

export type RadarSpendEntry = {
  section: "radar";
  adminOnly: true;
  provider: PaidRadarProvider | "gemini";
  calls: number;
  costUsd: number;
  mode: "search" | "enrich" | "watch" | "tick" | "ai_extract";
  query: string;
  actor: string;
  at: string;
};

export const DEFAULT_RADAR_POLICY: RadarSpendPolicy = {
  section: "radar",
  adminOnly: true,
  paused: false,
  dailyCallCap: 15,
  monthlyCallCap: 150,
  dailyUsdCap: 2.0,
  monthlyUsdCap: 25.0,
  allowScheduledPaid: false,
  aiExtractionEnabled: false,
  allowedProviders: ["exa", "serpapi", "firecrawl"],
  updatedBy: "",
  updatedAt: "",
};

const DEFAULT_PROVIDER_COST_USD: Record<PaidRadarProvider | "gemini", number> = {
  exa: 0.01,
  serpapi: 0.015,
  firecrawl: 0.02,
  gemini: 0.01,
};

type CountryEntry = {
  code: string;
  name: string;
  region: MarketRegion;
  aliases: string[];
};

const COUNTRY_CATALOG: readonly CountryEntry[] = [
  { code: "IN", name: "India", region: "India", aliases: ["india", "bharat", "bengaluru", "bangalore", "mumbai", "delhi", "hyderabad", "pune", "chennai", "noida", "gurugram", "ahmedabad", "kolkata", "gem.gov.in", "eprocure.gov.in", "inr", "crore", "lakh"] },
  { code: "US", name: "United States", region: "North America", aliases: ["united states", "usa", "u.s.", "u.s.a", "sam.gov", "california", "texas", "new york", "chicago", "boston", "detroit", "seattle", "washington"] },
  { code: "CA", name: "Canada", region: "North America", aliases: ["canada", "toronto", "vancouver", "montreal", "ottawa", "buyandsell.gc.ca", "canadabuys"] },
  { code: "MX", name: "Mexico", region: "LATAM", aliases: ["mexico", "monterrey", "guadalajara", "ciudad de mexico"] },
  { code: "BR", name: "Brazil", region: "LATAM", aliases: ["brazil", "brasil", "sao paulo", "rio de janeiro"] },
  { code: "GB", name: "United Kingdom", region: "Europe", aliases: ["united kingdom", "uk", "u.k.", "britain", "england", "london", "manchester", "find-tender.service.gov.uk", "contractsfinder"] },
  { code: "DE", name: "Germany", region: "Europe", aliases: ["germany", "deutschland", "berlin", "munich", "munchen", "frankfurt", "hannover", "stuttgart", "dusseldorf", "hamburg"] },
  { code: "FR", name: "France", region: "Europe", aliases: ["france", "paris", "lyon", "toulouse", "marseille", "boamp.fr"] },
  { code: "NL", name: "Netherlands", region: "Europe", aliases: ["netherlands", "holland", "amsterdam", "rotterdam", "eindhoven", "tenderned"] },
  { code: "IT", name: "Italy", region: "Europe", aliases: ["italy", "italia", "milan", "milano", "rome", "turin", "bologna"] },
  { code: "ES", name: "Spain", region: "Europe", aliases: ["spain", "espana", "madrid", "barcelona", "bilbao"] },
  { code: "SE", name: "Sweden", region: "Europe", aliases: ["sweden", "stockholm", "gothenburg"] },
  { code: "CH", name: "Switzerland", region: "Europe", aliases: ["switzerland", "zurich", "geneva", "basel"] },
  { code: "PL", name: "Poland", region: "Europe", aliases: ["poland", "warsaw", "krakow"] },
  { code: "EU", name: "European Union", region: "Europe", aliases: ["european union", "ted.europa.eu", "europe", "eu tender"] },
  { code: "AE", name: "United Arab Emirates", region: "Middle East", aliases: ["uae", "u.a.e", "united arab emirates", "dubai", "abu dhabi", "sharjah", "gitex"] },
  { code: "SA", name: "Saudi Arabia", region: "Middle East", aliases: ["saudi arabia", "riyadh", "jeddah", "dammam", "neom", "aramco", "etimad"] },
  { code: "QA", name: "Qatar", region: "Middle East", aliases: ["qatar", "doha"] },
  { code: "OM", name: "Oman", region: "Middle East", aliases: ["oman", "muscat"] },
  { code: "IL", name: "Israel", region: "Middle East", aliases: ["israel", "tel aviv"] },
  { code: "SG", name: "Singapore", region: "APAC", aliases: ["singapore", "gebiz"] },
  { code: "JP", name: "Japan", region: "APAC", aliases: ["japan", "tokyo", "osaka", "nagoya"] },
  { code: "KR", name: "South Korea", region: "APAC", aliases: ["south korea", "korea", "seoul", "busan"] },
  { code: "AU", name: "Australia", region: "APAC", aliases: ["australia", "sydney", "melbourne", "brisbane", "tenders.gov.au", "austender"] },
  { code: "MY", name: "Malaysia", region: "APAC", aliases: ["malaysia", "kuala lumpur", "penang"] },
  { code: "ID", name: "Indonesia", region: "APAC", aliases: ["indonesia", "jakarta", "surabaya"] },
  { code: "VN", name: "Vietnam", region: "APAC", aliases: ["vietnam", "ho chi minh", "hanoi"] },
  { code: "TH", name: "Thailand", region: "APAC", aliases: ["thailand", "bangkok"] },
  { code: "TW", name: "Taiwan", region: "APAC", aliases: ["taiwan", "taipei", "hsinchu"] },
  { code: "ZA", name: "South Africa", region: "Africa", aliases: ["south africa", "johannesburg", "cape town", "pretoria"] },
  { code: "KE", name: "Kenya", region: "Africa", aliases: ["kenya", "nairobi"] },
  { code: "NG", name: "Nigeria", region: "Africa", aliases: ["nigeria", "lagos", "abuja"] },
  { code: "EG", name: "Egypt", region: "Africa", aliases: ["egypt", "cairo"] },
  { code: "GLOBAL", name: "Global", region: "Global", aliases: ["global", "worldwide", "international", "ungm"] },
];

const COUNTRY_BY_CODE: Record<string, CountryEntry> = Object.fromEntries(
  COUNTRY_CATALOG.map((c) => [c.code, c]),
);

const CATEGORY_QUERY_HINTS: Record<OpportunityType, string> = {
  rfq_tender: "RFQ OR tender OR RFP OR procurement notice",
  project_notice: "project notice OR capital project OR plant expansion OR contract award",
  reverse_gtm: "struggling OR bottleneck OR seeking vendor OR RFP OR hiring OR outage OR migration",
  competitor_intel: "case study OR customer OR launch OR pricing OR partnership OR review",
  customer_lookalike: "manufacturer OR enterprise OR operations OR automation OR engineering",
  channel_distributor: "distributor OR reseller OR system integrator OR channel partner OR dealer",
  exhibition: "exhibitor list OR trade show OR expo OR conference OR booth",
};

const STOP_WORDS: Record<string, true> = {
  the: true, and: true, for: true, with: true, that: true, this: true,
  from: true, have: true, will: true, your: true, their: true, about: true,
  into: true, over: true, under: true, more: true, than: true, also: true,
  been: true, must: true, shall: true, should: true, including: true,
  required: true, minimum: true, years: true, company: true, services: true,
  solutions: true, system: true, systems: true, project: true, tender: true,
  notice: true, opportunity: true, client: true, business: true, global: true,
  market: true, supply: true,
};

const opportunityTypeSchema = z.enum(OPPORTUNITY_TYPES);
const opportunityStatusSchema = z.enum(OPPORTUNITY_STATUSES);
const bidDecisionSchema = z.enum(BID_DECISIONS);
const paidProviderSchema = z.enum(PAID_PROVIDERS);
const radarProviderSchema = z.enum(RADAR_PROVIDERS);
const exhibitionPhaseSchema = z.enum(EXHIBITION_PHASES);
const regionSchema = z.enum(REGIONS);
const isoDateSchema = z.union([z.literal(""), z.iso.date()]);
const dueSchema = z.union([
  z.literal(""),
  z.iso.date(),
  z.iso.datetime({ offset: true }),
]);

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((val) => {
    try {
      const u = new URL(val);
      return (
        (u.protocol === "https:" || u.protocol === "http:") &&
        !u.username &&
        !u.password &&
        !u.port
      );
    } catch {
      return false;
    }
  }, "Provide a valid public http(s) URL without credentials or custom ports.");

const optionalUrlSchema = z.union([z.literal(""), safeHttpUrlSchema]);

const searchPayloadSchema = z.strictObject({
  query: z.string().trim().min(2).max(500),
  category: opportunityTypeSchema.optional(),
  provider: radarProviderSchema.optional(),
  country: z.string().trim().max(80).optional(),
  region: regionSchema.optional(),
  includeDomains: z.array(z.string().trim().min(3).max(120)).max(20).optional(),
  urls: z.array(safeHttpUrlSchema).max(10).optional(),
  maxResults: z.number().int().min(1).max(20).optional(),
  useAi: z.boolean().optional(),
});

const importUrlPayloadSchema = z.strictObject({
  mode: z.literal("url"),
  urls: z.array(safeHttpUrlSchema).min(1).max(10),
  category: opportunityTypeSchema.default("rfq_tender"),
  country: z.string().trim().max(80).optional(),
  region: regionSchema.optional(),
  organization: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const importTextPayloadSchema = z.strictObject({
  mode: z.literal("text"),
  content: z.string().trim().min(10).max(150_000),
  format: z.enum(["auto", "notice", "csv", "rss"]).default("auto"),
  category: opportunityTypeSchema.default("rfq_tender"),
  sourceUrl: optionalUrlSchema.optional(),
  sourceLabel: z.string().trim().max(200).optional(),
  country: z.string().trim().max(80).optional(),
  region: regionSchema.optional(),
});

const categoryMetaInputSchema = z
  .strictObject({
    reverseGtm: z
      .strictObject({
        painSignals: z.array(z.string().trim().min(1).max(240)).max(15).default([]),
        buyerTriggers: z.array(z.string().trim().min(1).max(240)).max(15).default([]),
        incumbentStack: z.string().trim().max(240).default(""),
        urgency: z.enum(["high", "medium", "low"]).default("medium"),
      })
      .optional(),
    competitor: z
      .strictObject({
        competitorName: z.string().trim().max(200).default(""),
        lookalikeAttributes: z.array(z.string().trim().min(1).max(200)).max(15).default([]),
        switchingTriggers: z.array(z.string().trim().min(1).max(240)).max(15).default([]),
        sharedSignals: z.array(z.string().trim().min(1).max(240)).max(15).default([]),
      })
      .optional(),
    channel: z
      .strictObject({
        partnerType: z
          .enum(["distributor", "reseller", "system_integrator", "oem", "agency"])
          .default("distributor"),
        territory: z.string().trim().max(200).default(""),
        existingBrands: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
        channelFitNotes: z.string().trim().max(1000).default(""),
      })
      .optional(),
    exhibition: z
      .strictObject({
        phase: exhibitionPhaseSchema.default("pre_event"),
        eventName: z.string().trim().max(240).default(""),
        eventDate: isoDateSchema.default(""),
        venue: z.string().trim().max(240).default(""),
        exhibitorListUrl: optionalUrlSchema.default(""),
        boothTargets: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
        preEventPlan: z.string().trim().max(2000).default(""),
        postEventFollowUp: z.string().trim().max(2000).default(""),
      })
      .optional(),
  })
  .optional();

const importStructuredPayloadSchema = z.strictObject({
  mode: z.literal("structured"),
  title: z.string().trim().min(2).max(400),
  type: opportunityTypeSchema,
  organization: z.string().trim().max(200).default(""),
  url: optionalUrlSchema.default(""),
  country: z.string().trim().max(80).default(""),
  region: regionSchema.optional(),
  city: z.string().trim().max(120).default(""),
  deadline: isoDateSchema.default(""),
  summary: z.string().trim().max(4000).default(""),
  requirements: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  eligibilityCriteria: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  evidenceQuote: z.string().trim().min(4).max(1200),
  estimatedValueInr: z.number().nonnegative().max(1e12).nullable().optional(),
  currency: z.string().trim().max(12).default("INR"),
  categoryMeta: categoryMetaInputSchema,
});

const importSourcePayloadSchema = z.discriminatedUnion("mode", [
  importUrlPayloadSchema,
  importTextPayloadSchema,
  importStructuredPayloadSchema,
]);

const enrichUrlPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  mode: z.enum(["public", "firecrawl"]).default("public"),
  useAi: z.boolean().default(false),
});

const updateOpportunityPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(2).max(400).optional(),
  status: opportunityStatusSchema.optional(),
  organization: z.string().trim().max(200).optional(),
  url: optionalUrlSchema.optional(),
  country: z.string().trim().max(80).optional(),
  region: regionSchema.optional(),
  city: z.string().trim().max(120).optional(),
  deadline: isoDateSchema.optional(),
  summary: z.string().trim().max(4000).optional(),
  requirements: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  eligibilityCriteria: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  estimatedValueInr: z.number().nonnegative().max(1e12).nullable().optional(),
  currency: z.string().trim().max(12).optional(),
  evidenceQuote: z.string().trim().min(4).max(1200).optional(),
  evidenceField: z.string().trim().min(1).max(80).optional(),
  categoryMeta: categoryMetaInputSchema,
});

const matchPassportPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128).optional(),
});

const decideBidPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  decision: bidDecisionSchema,
  rationale: z.string().trim().min(3).max(2000),
  riskFlags: z.array(z.string().trim().min(1).max(200)).max(15).default([]),
  requestClientApproval: z.boolean().default(false),
  approvalNote: z.string().trim().max(1500).optional(),
  approvalCopy: z.string().trim().max(3000).optional(),
});

const promoteTargetPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  company: z.string().trim().min(1).max(180).optional(),
  source: z.string().trim().max(400).optional(),
  angle: z.string().trim().max(1200).optional(),
  buyer: z.string().trim().max(200).optional(),
  next: z.string().trim().max(400).optional(),
  createSignal: z.boolean().default(true),
  createScore: z.boolean().default(true),
  createTask: z.boolean().default(false),
  taskOwner: z.enum(["staff", "client"]).default("staff"),
  taskNote: z.string().trim().max(1200).optional(),
});

const createActionPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  actionKind: z.enum(["task", "approval", "deal"]),
  title: z.string().trim().min(2).max(400).optional(),
  note: z.string().trim().max(2000).default(""),
  copy: z.string().trim().max(3000).optional(),
  owner: z.enum(["staff", "client"]).default("staff"),
  due: dueSchema.optional(),
  dealStage: z.enum(["qualified", "meeting", "rfq", "proposal"]).default("rfq"),
  dealValueInr: z.number().int().min(0).max(1e12).optional(),
});

const exhibitionWorkflowPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
  phase: exhibitionPhaseSchema,
  eventName: z.string().trim().min(2).max(240).optional(),
  eventDate: isoDateSchema.optional(),
  venue: z.string().trim().max(240).optional(),
  exhibitorListUrl: optionalUrlSchema.optional(),
  boothTargets: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  preEventPlan: z.string().trim().max(2000).optional(),
  postEventFollowUp: z.string().trim().max(2000).optional(),
  generateTasks: z.boolean().default(false),
});

const saveWatchPayloadSchema = z.strictObject({
  watchId: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(2).max(200),
  category: opportunityTypeSchema,
  query: z.string().trim().max(400).default(""),
  sourceMode: radarProviderSchema.default("public_url"),
  urls: z.array(safeHttpUrlSchema).max(10).default([]),
  includeDomains: z.array(z.string().trim().min(3).max(120)).max(20).default([]),
  country: z.string().trim().max(80).default(""),
  region: z.union([z.literal(""), regionSchema]).default(""),
  cadenceHours: z.number().int().min(1).max(720).default(24),
  maxResults: z.number().int().min(1).max(20).default(8),
  paidAuthorized: z.boolean().default(false),
  useAiExtraction: z.boolean().default(false),
  active: z.boolean().default(true),
});

const watchIdPayloadSchema = z.strictObject({
  watchId: z.string().trim().min(1).max(128),
});

const toggleWatchPayloadSchema = z.strictObject({
  watchId: z.string().trim().min(1).max(128),
  active: z.boolean(),
});

const deleteOpportunityPayloadSchema = z.strictObject({
  opportunityId: z.string().trim().min(1).max(128),
});

const savePolicyPayloadSchema = z.strictObject({
  paused: z.boolean(),
  dailyCallCap: z.number().int().min(0).max(500),
  monthlyCallCap: z.number().int().min(0).max(10000),
  dailyUsdCap: z.number().finite().min(0).max(1000),
  monthlyUsdCap: z.number().finite().min(0).max(10000),
  allowScheduledPaid: z.boolean(),
  aiExtractionEnabled: z.boolean(),
  allowedProviders: z.array(paidProviderSchema).max(3),
});

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `${path}${issue?.message || "Invalid radar request payload."}`,
      400,
    );
  }
  return parsed.data;
}

function cleanText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function uniqueStrings(list: string[], max = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const clean = cleanText(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.port) {
      return "";
    }
    u.hash = "";
    const dropParams = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "fbclid", "gclid"];
    for (const p of dropParams) u.searchParams.delete(p);
    return u.href;
  } catch {
    return "";
  }
}

function opportunityFingerprint(url: string, title: string, org: string): string {
  const norm = normalizeUrl(url);
  if (norm) return createHash("sha256").update("url:" + norm.toLowerCase()).digest("hex").slice(0, 24);
  const basis = `${cleanText(title).toLowerCase()}|${cleanText(org).toLowerCase()}`;
  return createHash("sha256").update("txt:" + basis).digest("hex").slice(0, 24);
}

function resolveCountryAndRegion(
  explicitCountry?: string,
  explicitRegion?: MarketRegion | "",
  textForInference = "",
  urlForInference = "",
): { country: string; region: MarketRegion } {
  const rawCountry = cleanText(explicitCountry || "");
  if (rawCountry) {
    const upper = rawCountry.toUpperCase();
    const byCode = COUNTRY_BY_CODE[upper];
    if (byCode) {
      return {
        country: byCode.code,
        region: explicitRegion || byCode.region,
      };
    }
    const lower = rawCountry.toLowerCase();
    for (const entry of COUNTRY_CATALOG) {
      if (
        entry.name.toLowerCase() === lower ||
        entry.aliases.some((a) => a === lower)
      ) {
        return {
          country: entry.code,
          region: explicitRegion || entry.region,
        };
      }
    }
    return {
      country: rawCountry.slice(0, 60),
      region: explicitRegion || "Global",
    };
  }

  const haystack = `${urlForInference} ${textForInference}`.toLowerCase();
  for (const entry of COUNTRY_CATALOG) {
    if (entry.code === "GLOBAL") continue;
    for (const alias of entry.aliases) {
      if (alias.includes(".")) {
        if (haystack.includes(alias)) {
          return {
            country: entry.code,
            region: explicitRegion || entry.region,
          };
        }
      } else {
        const re = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        if (re.test(haystack)) {
          return {
            country: entry.code,
            region: explicitRegion || entry.region,
          };
        }
      }
    }
  }

  if (explicitRegion) {
    const fallbackCode =
      explicitRegion === "India"
        ? "IN"
        : explicitRegion === "North America"
          ? "US"
          : explicitRegion === "Europe"
            ? "EU"
            : explicitRegion === "Middle East"
              ? "AE"
              : explicitRegion === "APAC"
                ? "SG"
                : "GLOBAL";
    return { country: fallbackCode, region: explicitRegion };
  }

  return { country: "GLOBAL", region: "Global" };
}

const MONTH_MAP: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

function validIsoDate(y: number, m: number, d: number): string {
  if (y < 2020 || y > 2040 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return "";
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function extractDeadlineFromText(text: string): { date: string; quote: string } {
  const sentences = text.split(/(?<=[.!?;\n])\s+/).filter(Boolean);
  const deadlineContext =
    /\b(deadline|due|closing|submission|last date|bid end|close date|closes|valid until|event date|dates?)\b/i;

  const tryExtractDate = (segment: string): string => {
    // 1) YYYY-MM-DD
    const iso = segment.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
    if (iso) {
      const parsed = validIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
      if (parsed) return parsed;
    }
    // 2) DD Mon YYYY (e.g. 15 Jan 2027)
    const dmyText = segment.match(
      /\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[\s,-]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[,\s-]+(20\d{2})\b/i,
    );
    if (dmyText) {
      const m = Number(MONTH_MAP[dmyText[2].toLowerCase()] || 0);
      const parsed = validIsoDate(Number(dmyText[3]), m, Number(dmyText[1]));
      if (parsed) return parsed;
    }
    // 3) Mon DD, YYYY (e.g. Jan 15, 2027)
    const mdyText = segment.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[,\s]+(20\d{2})\b/i,
    );
    if (mdyText) {
      const m = Number(MONTH_MAP[mdyText[1].toLowerCase()] || 0);
      const parsed = validIsoDate(Number(mdyText[3]), m, Number(mdyText[2]));
      if (parsed) return parsed;
    }
    // 4) DD/MM/YYYY or DD-MM-YYYY
    const dmyNum = segment.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/);
    if (dmyNum) {
      const parsed = validIsoDate(Number(dmyNum[3]), Number(dmyNum[2]), Number(dmyNum[1]));
      if (parsed) return parsed;
    }
    return "";
  };

  for (const s of sentences) {
    if (!deadlineContext.test(s)) continue;
    const found = tryExtractDate(s);
    if (found) return { date: found, quote: cleanText(s).slice(0, 280) };
  }
  const fallback = tryExtractDate(text);
  if (fallback) {
    const idx = text.indexOf(fallback.slice(0, 4));
    const snippet = cleanText(text.slice(Math.max(0, idx - 80), idx + 140));
    return { date: fallback, quote: snippet.slice(0, 280) };
  }
  return { date: "", quote: "" };
}

function extractEstimatedValue(text: string): {
  valueInr: number | null;
  currency: string;
  quote: string;
} {
  // INR crore / lakh / Rs / INR
  const croreMatch = text.match(/(?:INR|Rs\.?|₹)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:cr(?:ore)?s?)\b/i);
  if (croreMatch) {
    const num = Math.round(Number(croreMatch[1]) * 10_000_000);
    if (Number.isFinite(num) && num > 0) {
      return { valueInr: num, currency: "INR", quote: cleanText(croreMatch[0]) };
    }
  }
  const lakhMatch = text.match(/(?:INR|Rs\.?|₹)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:lakhs?|lacs?)\b/i);
  if (lakhMatch) {
    const num = Math.round(Number(lakhMatch[1]) * 100_000);
    if (Number.isFinite(num) && num > 0) {
      return { valueInr: num, currency: "INR", quote: cleanText(lakhMatch[0]) };
    }
  }
  const inrMatch = text.match(/(?:INR|Rs\.?|₹)\s*([0-9][0-9,]{3,})(?:\.[0-9]+)?/i);
  if (inrMatch) {
    const num = Math.round(Number(inrMatch[1].replace(/,/g, "")));
    if (Number.isFinite(num) && num > 0) {
      return { valueInr: num, currency: "INR", quote: cleanText(inrMatch[0]) };
    }
  }
  const usdMatch = text.match(/(?:USD|\$)\s*([0-9]+(?:\.[0-9]+)?)\s*(million|m|billion|b|k)?\b/i);
  if (usdMatch) {
    const base = Number(usdMatch[1]);
    const unit = (usdMatch[2] || "").toLowerCase();
    const mult =
      unit === "billion" || unit === "b"
        ? 1_000_000_000
        : unit === "million" || unit === "m"
          ? 1_000_000
          : unit === "k"
            ? 1_000
            : 1;
    if (Number.isFinite(base) && base * mult >= 1000) {
      return {
        valueInr: Math.round(base * mult * 84),
        currency: "USD",
        quote: cleanText(usdMatch[0]),
      };
    }
  }
  const eurMatch = text.match(/(?:EUR|€)\s*([0-9]+(?:\.[0-9]+)?)\s*(million|m|billion|b|k)?\b/i);
  if (eurMatch) {
    const base = Number(eurMatch[1]);
    const unit = (eurMatch[2] || "").toLowerCase();
    const mult =
      unit === "billion" || unit === "b"
        ? 1_000_000_000
        : unit === "million" || unit === "m"
          ? 1_000_000
          : unit === "k"
            ? 1_000
            : 1;
    if (Number.isFinite(base) && base * mult >= 1000) {
      return {
        valueInr: Math.round(base * mult * 91),
        currency: "EUR",
        quote: cleanText(eurMatch[0]),
      };
    }
  }
  return { valueInr: null, currency: "INR", quote: "" };
}

function extractRequirementsAndEligibility(text: string): {
  requirements: string[];
  eligibilityCriteria: string[];
  evidenceQuotes: Array<{ field: string; quote: string }>;
} {
  const segments = text
    .split(/[\n•●▪]+|(?<=[.!?])\s+/)
    .map(cleanText)
    .filter((s) => s.length >= 16 && s.length <= 360);

  const reqPattern =
    /\b(scope|deliverable|requirement|supply|install|integrate|deploy|automate|manufacture|provide|maintenance|specification|sla|support|commissioning|integration|solution|capability)\b/i;
  const eligPattern =
    /\b(eligib|iso\s*\d+|soc\s*2|ce\s*mark|ul\s*listed|iatf|as9100|turnover|experience|minimum\s+\d+|emd|earnest money|pre-?qualification|oem|authorized|local\s+presence|gst|registered|clearance|certified|certification|bidder\s+must|vendor\s+must)\b/i;

  const requirements: string[] = [];
  const eligibilityCriteria: string[] = [];
  const evidenceQuotes: Array<{ field: string; quote: string }> = [];

  for (const seg of segments) {
    if (eligPattern.test(seg) && eligibilityCriteria.length < 10) {
      eligibilityCriteria.push(seg.slice(0, 260));
      if (evidenceQuotes.filter((e) => e.field === "eligibility").length < 3) {
        evidenceQuotes.push({ field: "eligibility", quote: seg.slice(0, 280) });
      }
    } else if (reqPattern.test(seg) && requirements.length < 10) {
      requirements.push(seg.slice(0, 260));
      if (evidenceQuotes.filter((e) => e.field === "requirements").length < 3) {
        evidenceQuotes.push({ field: "requirements", quote: seg.slice(0, 280) });
      }
    }
  }

  return {
    requirements: uniqueStrings(requirements, 12),
    eligibilityCriteria: uniqueStrings(eligibilityCriteria, 12),
    evidenceQuotes,
  };
}

function extractCategoryMetaFromText(
  type: OpportunityType,
  title: string,
  text: string,
  url: string,
  country: string,
): CategoryMeta {
  const sentences = text
    .split(/[\n•]+|(?<=[.!?])\s+/)
    .map(cleanText)
    .filter((s) => s.length >= 12);

  if (type === "reverse_gtm") {
    const painMatches = sentences
      .filter((s) =>
        /\b(bottleneck|downtime|delay|manual|error|defect|costly|struggl|shortage|compliance|audit|outage|legacy|slow|backlog|churn|complaint)\b/i.test(
          s,
        ),
      )
      .slice(0, 5)
      .map((s) => s.slice(0, 220));
    const triggerMatches = sentences
      .filter((s) =>
        /\b(hiring|expanding|new plant|series [a-d]|funding|acquisition|migration|rfp|deadline|mandate|regulation)\b/i.test(
          s,
        ),
      )
      .slice(0, 5)
      .map((s) => s.slice(0, 220));
    const urgency: "high" | "medium" | "low" =
      /\b(urgent|immediate|deadline|critical|outage|mandate|q[1-4])\b/i.test(text)
        ? "high"
        : painMatches.length >= 2 || triggerMatches.length >= 2
          ? "medium"
          : "low";
    return {
      reverseGtm: {
        painSignals: uniqueStrings(painMatches, 6),
        buyerTriggers: uniqueStrings(triggerMatches, 6),
        incumbentStack: "",
        urgency,
      },
    };
  }

  if (type === "competitor_intel" || type === "customer_lookalike") {
    const switching = sentences
      .filter((s) =>
        /\b(price increase|support|alternative|switch|migrating|contract|renewal|launch|acquired|discontinued)\b/i.test(
          s,
        ),
      )
      .slice(0, 4)
      .map((s) => s.slice(0, 220));
    const shared = sentences
      .filter((s) =>
        /\b(customer|case study|deployed|partnered|plant|factory|warehouse|enterprise|fleet)\b/i.test(
          s,
        ),
      )
      .slice(0, 4)
      .map((s) => s.slice(0, 220));
    return {
      competitor: {
        competitorName: type === "competitor_intel" ? title.slice(0, 120) : "",
        lookalikeAttributes: uniqueStrings(shared, 6),
        switchingTriggers: uniqueStrings(switching, 6),
        sharedSignals: uniqueStrings([...shared, ...switching], 6),
      },
    };
  }

  if (type === "channel_distributor") {
    const partnerType: ChannelDistributorMeta["partnerType"] =
      /\bsystem integrator|\bsi\b|\bautomation integrator/i.test(text)
        ? "system_integrator"
        : /\boem\b|original equipment/i.test(text)
          ? "oem"
          : /\breseller|\bvar\b/i.test(text)
            ? "reseller"
            : /\bagency|\bconsultant/i.test(text)
              ? "agency"
              : "distributor";
    return {
      channel: {
        partnerType,
        territory: country,
        existingBrands: [],
        channelFitNotes: cleanText(text).slice(0, 360),
      },
    };
  }

  if (type === "exhibition") {
    const dl = extractDeadlineFromText(text);
    const today = new Date().toISOString().slice(0, 10);
    const phase: ExhibitionPhase =
      dl.date && dl.date < today ? "post_event" : "pre_event";
    return {
      exhibition: {
        phase,
        eventName: title.slice(0, 200),
        eventDate: dl.date,
        venue: country,
        exhibitorListUrl: url,
        boothTargets: [],
        preEventPlan: "",
        postEventFollowUp: "",
      },
    };
  }

  return {};
}

function tokenizeKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s+-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS[w]);
  return uniqueStrings(words, 200);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string").map(cleanText).filter(Boolean);
}

function evaluatePassportMatch(
  clientId: string,
  campaign: Campaign,
  opp: {
    title: string;
    summary: string;
    organization: string;
    country: string;
    region: MarketRegion;
    requirements: string[];
    eligibilityCriteria: string[];
    estimatedValueInr: number | null;
  },
): { passportMatch: PassportMatchResult; eligibility: EligibilityAssessment } {
  const now = new Date().toISOString();
  const approvedPassports = items(clientId, "passport").filter(
    (p) => p.status.toLowerCase() === "approved",
  );
  const oppText = [
    opp.title,
    opp.summary,
    opp.organization,
    opp.country,
    opp.region,
    ...opp.requirements,
    ...opp.eligibilityCriteria,
  ]
    .join(" ")
    .toLowerCase();
  const oppTokens = new Set(tokenizeKeywords(oppText));

  if (approvedPassports.length === 0) {
    // Provide baseline campaign context note without fabricating an approved passport match
    const campaignTokens = tokenizeKeywords(
      `${campaign.offer} ${campaign.market} ${campaign.proof}`,
    );
    const softHits = campaignTokens.filter((t) => oppTokens.has(t)).slice(0, 6);
    const baselineScore = Math.min(45, softHits.length * 7);
    return {
      passportMatch: {
        score: baselineScore,
        passportIds: [],
        passportCount: 0,
        matchedCapabilities: softHits,
        matchedCertifications: [],
        matchedGeographies: [],
        gaps: [
          "No approved capability passport exists yet — approve a passport in Knowledge & Graph to enable verified bid eligibility scoring.",
          ...opp.eligibilityCriteria.slice(0, 5),
        ],
        constraintFlags: ["Unverified: missing approved capability passport"],
        approvalTriggers: ["Approve capability passport before bid commitment"],
        rationale:
          softHits.length > 0
            ? `No approved capability passport found. Preliminary campaign keyword overlap (${softHits.join(", ")}) only.`
            : "No approved capability passport found for this client.",
        evaluatedAt: now,
      },
      eligibility: {
        criteria: opp.eligibilityCriteria,
        met: [],
        gaps:
          opp.eligibilityCriteria.length > 0
            ? opp.eligibilityCriteria
            : ["Approve a capability passport to verify eligibility."],
        status: "unknown",
      },
    };
  }

  const capabilities: string[] = [];
  const certifications: string[] = [];
  const geographies: string[] = [];
  const passportTextParts: string[] = [];
  const excludedGeos: string[] = [];
  const excludedClients: string[] = [];
  const excludedIndustries: string[] = [];
  const approvalRules: string[] = [];
  let minDealValueInr: number | null = null;

  for (const p of approvedPassports) {
    const d = p.data as Partial<PassportData> & Record<string, unknown>;
    if (typeof d.text === "string" && d.text.trim()) passportTextParts.push(d.text);
    if (typeof d.summary === "string" && d.summary.trim()) passportTextParts.push(d.summary);
    capabilities.push(
      ...asStringArray(d.capabilities),
      ...asStringArray(d.products),
      ...asStringArray(d.technologies),
      ...asStringArray(d.industries),
      ...asStringArray(d.deliveryModels),
    );
    certifications.push(...asStringArray(d.certifications));
    geographies.push(...asStringArray(d.geographies));

    const c = d.constraints as Partial<PassportData["constraints"]> | undefined;
    if (c && typeof c === "object") {
      excludedGeos.push(...asStringArray(c.excludedGeographies));
      excludedClients.push(...asStringArray(c.excludedClients));
      excludedIndustries.push(...asStringArray(c.excludedIndustries));
      approvalRules.push(...asStringArray(c.approvalRequiredFor));
      if (
        typeof c.minDealValueInr === "number" &&
        Number.isFinite(c.minDealValueInr) &&
        c.minDealValueInr > 0
      ) {
        minDealValueInr =
          minDealValueInr === null
            ? c.minDealValueInr
            : Math.max(minDealValueInr, c.minDealValueInr);
      }
    }
  }

  const uniqueCaps = uniqueStrings(capabilities, 60);
  const uniqueCerts = uniqueStrings(certifications, 40);
  const uniqueGeos = uniqueStrings(geographies, 40);
  const passportTokens = new Set(
    tokenizeKeywords(
      `${passportTextParts.join(" ")} ${uniqueCaps.join(" ")} ${uniqueCerts.join(" ")} ${uniqueGeos.join(" ")}`,
    ),
  );

  const phraseMatches = (phrase: string): boolean => {
    const lower = phrase.toLowerCase();
    if (oppText.includes(lower)) return true;
    const toks = tokenizeKeywords(lower);
    if (toks.length === 0) return false;
    const hitCount = toks.filter((t) => oppTokens.has(t)).length;
    return hitCount >= Math.max(1, Math.ceil(toks.length * 0.6));
  };

  const matchedCapabilities = uniqueCaps.filter(phraseMatches);
  const matchedCertifications = uniqueCerts.filter((cert) =>
    oppText.includes(cert.toLowerCase()),
  );

  const countryEntry = COUNTRY_BY_CODE[opp.country.toUpperCase()];
  const geoLabels = [
    opp.country.toLowerCase(),
    opp.region.toLowerCase(),
    ...(countryEntry ? [countryEntry.name.toLowerCase()] : []),
  ];
  const matchedGeographies = uniqueGeos.filter((g) => {
    const gl = g.toLowerCase();
    return (
      gl === "global" ||
      gl === "worldwide" ||
      geoLabels.some((label) => gl.includes(label) || label.includes(gl))
    );
  });

  // Evaluate hard constraints
  const constraintFlags: string[] = [];
  for (const eg of uniqueStrings(excludedGeos, 20)) {
    const egl = eg.toLowerCase();
    if (geoLabels.some((l) => l && (egl.includes(l) || l.includes(egl)))) {
      constraintFlags.push(`Excluded geography in passport: ${eg}`);
    }
  }
  for (const ec of uniqueStrings(excludedClients, 20)) {
    if (
      opp.organization.toLowerCase().includes(ec.toLowerCase()) ||
      opp.title.toLowerCase().includes(ec.toLowerCase())
    ) {
      constraintFlags.push(`Excluded client in passport: ${ec}`);
    }
  }
  for (const ei of uniqueStrings(excludedIndustries, 20)) {
    if (oppText.includes(ei.toLowerCase())) {
      constraintFlags.push(`Excluded industry in passport: ${ei}`);
    }
  }
  if (
    minDealValueInr !== null &&
    opp.estimatedValueInr !== null &&
    opp.estimatedValueInr < minDealValueInr
  ) {
    constraintFlags.push(
      `Estimated value (₹${opp.estimatedValueInr.toLocaleString("en-IN")}) below passport minimum (₹${minDealValueInr.toLocaleString("en-IN")})`,
    );
  }
  if (
    opp.organization &&
    matchesExclusion(campaign.exclusions, opp.organization, opp.title)
  ) {
    constraintFlags.push("Matches campaign exclusion rules");
  }

  const approvalTriggers = uniqueStrings(
    approvalRules.filter((rule) => phraseMatches(rule)),
    10,
  );

  // Evaluate eligibility criteria against approved passport
  const metCriteria: string[] = [];
  const gapCriteria: string[] = [];
  for (const crit of opp.eligibilityCriteria) {
    const cToks = tokenizeKeywords(crit);
    const certHit = uniqueCerts.some((cert) =>
      crit.toLowerCase().includes(cert.toLowerCase()),
    );
    const overlap = cToks.filter((t) => passportTokens.has(t)).length;
    if (certHit || (cToks.length > 0 && overlap / cToks.length >= 0.4)) {
      metCriteria.push(crit);
    } else {
      gapCriteria.push(crit);
    }
  }

  // Requirement coverage
  let reqMet = 0;
  const reqGaps: string[] = [];
  for (const req of opp.requirements) {
    const rToks = tokenizeKeywords(req);
    const overlap = rToks.filter((t) => passportTokens.has(t)).length;
    if (rToks.length > 0 && overlap / rToks.length >= 0.35) {
      reqMet += 1;
    } else if (reqGaps.length < 5) {
      reqGaps.push(req);
    }
  }

  // Compute transparent 0-100 score
  let score = 20; // Base for having an approved passport
  const tokenHits = Array.from(oppTokens).filter((t) => passportTokens.has(t));
  score += Math.min(25, matchedCapabilities.length * 8 + Math.min(10, tokenHits.length * 2));
  if (opp.requirements.length > 0) {
    score += Math.round((reqMet / opp.requirements.length) * 25);
  } else if (tokenHits.length >= 3) {
    score += 12;
  }
  if (opp.eligibilityCriteria.length > 0) {
    score += Math.round((metCriteria.length / opp.eligibilityCriteria.length) * 20);
  } else {
    score += 10;
  }
  if (matchedGeographies.length > 0 || uniqueGeos.length === 0) {
    score += 10;
  }
  if (matchedCertifications.length > 0) {
    score += Math.min(10, matchedCertifications.length * 5);
  }
  if (constraintFlags.length > 0) {
    score = Math.max(0, score - constraintFlags.length * 30);
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  let eligibilityStatus: EligibilityStatus = "unknown";
  if (constraintFlags.length > 0) {
    eligibilityStatus = "ineligible";
  } else if (opp.eligibilityCriteria.length > 0) {
    const ratio = metCriteria.length / opp.eligibilityCriteria.length;
    eligibilityStatus = ratio >= 0.75 ? "eligible" : ratio > 0 ? "partial" : "ineligible";
  } else if (score >= 65) {
    eligibilityStatus = "eligible";
  } else if (score >= 40) {
    eligibilityStatus = "partial";
  }

  const allGaps = uniqueStrings([...gapCriteria, ...reqGaps], 10);
  const rationaleParts: string[] = [];
  if (matchedCapabilities.length > 0) {
    rationaleParts.push(
      `Matched ${matchedCapabilities.length} approved capability item(s): ${matchedCapabilities.slice(0, 4).join(", ")}.`,
    );
  }
  if (matchedCertifications.length > 0) {
    rationaleParts.push(
      `Certifications verified: ${matchedCertifications.join(", ")}.`,
    );
  }
  if (matchedGeographies.length > 0) {
    rationaleParts.push(
      `Geography aligned (${matchedGeographies.slice(0, 3).join(", ")}).`,
    );
  }
  if (constraintFlags.length > 0) {
    rationaleParts.push(`Constraints flagged: ${constraintFlags.join("; ")}.`);
  }
  if (allGaps.length > 0) {
    rationaleParts.push(`${allGaps.length} requirement/eligibility gap(s) need review.`);
  }
  if (rationaleParts.length === 0) {
    rationaleParts.push(
      `Evaluated against ${approvedPassports.length} approved capability passport(s); limited direct overlap detected.`,
    );
  }

  return {
    passportMatch: {
      score,
      passportIds: approvedPassports.map((p) => p.id),
      passportCount: approvedPassports.length,
      matchedCapabilities: uniqueStrings(
        matchedCapabilities.length > 0 ? matchedCapabilities : tokenHits.slice(0, 6),
        12,
      ),
      matchedCertifications,
      matchedGeographies,
      gaps: allGaps,
      constraintFlags,
      approvalTriggers,
      rationale: rationaleParts.join(" "),
      evaluatedAt: now,
    },
    eligibility: {
      criteria: opp.eligibilityCriteria,
      met: metCriteria,
      gaps: gapCriteria,
      status: eligibilityStatus,
    },
  };
}

export function readRadarPolicy(clientId: string): RadarSpendPolicy {
  const item = items(clientId, "budget").find((i) => i.data.section === "radar");
  if (!item) return { ...DEFAULT_RADAR_POLICY };
  const d = item.data;
  const rawAllowed = Array.isArray(d.allowedProviders)
    ? d.allowedProviders.filter((p): p is PaidRadarProvider =>
        (PAID_PROVIDERS as readonly string[]).includes(String(p)),
      )
    : DEFAULT_RADAR_POLICY.allowedProviders;
  return {
    section: "radar",
    adminOnly: true,
    paused: Boolean(d.paused),
    dailyCallCap:
      typeof d.dailyCallCap === "number" && Number.isFinite(d.dailyCallCap)
        ? Math.max(0, Math.floor(d.dailyCallCap))
        : DEFAULT_RADAR_POLICY.dailyCallCap,
    monthlyCallCap:
      typeof d.monthlyCallCap === "number" && Number.isFinite(d.monthlyCallCap)
        ? Math.max(0, Math.floor(d.monthlyCallCap))
        : DEFAULT_RADAR_POLICY.monthlyCallCap,
    dailyUsdCap:
      typeof d.dailyUsdCap === "number" && Number.isFinite(d.dailyUsdCap)
        ? Math.max(0, d.dailyUsdCap)
        : DEFAULT_RADAR_POLICY.dailyUsdCap,
    monthlyUsdCap:
      typeof d.monthlyUsdCap === "number" && Number.isFinite(d.monthlyUsdCap)
        ? Math.max(0, d.monthlyUsdCap)
        : DEFAULT_RADAR_POLICY.monthlyUsdCap,
    allowScheduledPaid: Boolean(d.allowScheduledPaid),
    aiExtractionEnabled: Boolean(d.aiExtractionEnabled),
    allowedProviders: rawAllowed,
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : "",
    updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : item.updatedAt,
  };
}

function summarizeRadarSpend(clientId: string) {
  const now = new Date();
  const dayPrefix = now.toISOString().slice(0, 10);
  const monthPrefix = now.toISOString().slice(0, 7);
  const spendItems = items(clientId, "spend").filter(
    (i) => i.data.section === "radar",
  );
  let dailyCalls = 0;
  let monthlyCalls = 0;
  let dailyUsd = 0;
  let monthlyUsd = 0;

  for (const entry of spendItems) {
    const at = typeof entry.data.at === "string" ? entry.data.at : entry.createdAt;
    const calls = typeof entry.data.calls === "number" ? entry.data.calls : 1;
    const cost = typeof entry.data.costUsd === "number" ? entry.data.costUsd : 0;
    if (at.startsWith(monthPrefix)) {
      monthlyCalls += calls;
      monthlyUsd += cost;
    }
    if (at.startsWith(dayPrefix)) {
      dailyCalls += calls;
      dailyUsd += cost;
    }
  }

  return {
    dailyCalls,
    monthlyCalls,
    dailyUsd: Number(dailyUsd.toFixed(4)),
    monthlyUsd: Number(monthlyUsd.toFixed(4)),
  };
}

function estimatedProviderCost(provider: PaidRadarProvider | "gemini"): number {
  const globalRate = meterPolicy()[provider]?.rate;
  if (typeof globalRate === "number" && globalRate > 0) return globalRate;
  return DEFAULT_PROVIDER_COST_USD[provider];
}

function checkRadarSpendOrReason(
  clientId: string,
  provider: PaidRadarProvider | "gemini",
  calls = 1,
): { ok: true; estimatedUsd: number } | { ok: false; reason: string } {
  const pol = readRadarPolicy(clientId);
  if (pol.paused) {
    return { ok: false, reason: "Radar paid spend is currently paused by an administrator." };
  }
  if (
    provider !== "gemini" &&
    !pol.allowedProviders.includes(provider)
  ) {
    return {
      ok: false,
      reason: `Provider "${provider}" is disabled in Radar spend controls.`,
    };
  }
  if (provider === "gemini" && !pol.aiExtractionEnabled) {
    return {
      ok: false,
      reason: "AI extraction is disabled in Radar spend controls.",
    };
  }
  const usage = summarizeRadarSpend(clientId);
  const estCost = Number((estimatedProviderCost(provider) * calls).toFixed(4));
  if (usage.dailyCalls + calls > pol.dailyCallCap) {
    return {
      ok: false,
      reason: `Radar daily call cap reached (${usage.dailyCalls}/${pol.dailyCallCap}).`,
    };
  }
  if (usage.monthlyCalls + calls > pol.monthlyCallCap) {
    return {
      ok: false,
      reason: `Radar monthly call cap reached (${usage.monthlyCalls}/${pol.monthlyCallCap}).`,
    };
  }
  if (usage.dailyUsd + estCost > pol.dailyUsdCap) {
    return {
      ok: false,
      reason: `Radar daily USD cap reached ($${usage.dailyUsd.toFixed(2)}/$${pol.dailyUsdCap.toFixed(2)}).`,
    };
  }
  if (usage.monthlyUsd + estCost > pol.monthlyUsdCap) {
    return {
      ok: false,
      reason: `Radar monthly USD cap reached ($${usage.monthlyUsd.toFixed(2)}/$${pol.monthlyUsdCap.toFixed(2)}).`,
    };
  }
  return { ok: true, estimatedUsd: estCost };
}

function recordRadarSpend(
  clientId: string,
  entry: Omit<RadarSpendEntry, "section" | "adminOnly" | "at">,
): void {
  const now = new Date().toISOString();
  put(clientId, {
    kind: "spend",
    title: `Radar ${entry.provider} (${entry.mode})`,
    status: "recorded",
    due: "",
    targetId: "",
    data: {
      section: "radar",
      adminOnly: true,
      ...entry,
      query: entry.query.slice(0, 240),
      at: now,
    },
  });
}

function buildAdminDiagnostics(clientId: string) {
  return {
    providers: {
      exa: Boolean(providerKey("exa")),
      serpapi: Boolean(providerKey("serpapi")),
      firecrawl: Boolean(providerKey("firecrawl")),
      gemini: Boolean(providerKey("gemini")),
    },
    policy: readRadarPolicy(clientId),
    spendSummary: summarizeRadarSpend(clientId),
  };
}

function resolvePaidProvider(
  requested: RadarProvider,
  allowed: PaidRadarProvider[],
): { provider: PaidRadarProvider; key: string } {
  const candidates: PaidRadarProvider[] =
    requested === "auto"
      ? (["exa", "serpapi", "firecrawl"] as const).filter((p) =>
          allowed.includes(p),
        )
      : requested === "public_url"
        ? []
        : allowed.includes(requested)
          ? [requested]
          : [];

  if (candidates.length === 0) {
    throw new Problem(
      "Requested web search provider is not allowed under Radar spend controls.",
      403,
    );
  }

  for (const p of candidates) {
    const key = providerKey(p);
    if (key) return { provider: p, key };
  }

  throw new Problem(
    "No enabled search provider key (Exa, SerpApi, or Firecrawl) is configured in Vault. Configure keys in Admin settings or use Manual Source Import / Public URL Fetch.",
    400,
  );
}

type RawRadarHit = {
  url: string;
  title: string;
  snippet: string;
  organization?: string;
  publishedAt?: string;
};

async function firecrawlSearch(
  key: string,
  query: string,
  limit: number,
): Promise<RawRadarHit[]> {
  return metered("firecrawl", JSON.stringify({ op: "search", query, limit }), async () => {
    const res = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ query, limit }),
    }).catch(() => {
      throw new SearchError("Firecrawl search timed out or could not connect.");
    });

    if (!res.ok) {
      throw new SearchError(
        [401, 403].includes(res.status)
          ? "Firecrawl rejected the API key."
          : [402, 429].includes(res.status)
            ? "Firecrawl credits or rate limit reached."
            : "Firecrawl search service is unavailable.",
      );
    }

    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const rawList = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray((payload?.data as Record<string, unknown> | undefined)?.web)
        ? ((payload?.data as Record<string, unknown>).web as unknown[])
        : [];

    const hits: RawRadarHit[] = [];
    const seen = new Set<string>();
    for (const row of rawList) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const norm = typeof r.url === "string" ? normalizeUrl(r.url) : "";
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      hits.push({
        url: norm,
        title:
          typeof r.title === "string" && r.title.trim()
            ? cleanText(r.title).slice(0, 260)
            : new URL(norm).hostname,
        snippet: cleanText(
          typeof r.description === "string"
            ? r.description
            : typeof r.markdown === "string"
              ? r.markdown
              : "",
        ).slice(0, 900),
      });
      if (hits.length >= limit) break;
    }
    return hits;
  });
}

function buildEffectiveSearchQuery(
  query: string,
  category?: OpportunityType,
  country?: string,
  includeDomains?: string[],
  provider?: PaidRadarProvider,
): string {
  const parts = [cleanText(query)];
  if (category && !query.toLowerCase().includes(category.replace("_", " "))) {
    const hint = CATEGORY_QUERY_HINTS[category];
    if (hint && query.length < 180) {
      parts.push(`(${hint})`);
    }
  }
  if (country && country !== "GLOBAL") {
    const entry = COUNTRY_BY_CODE[country.toUpperCase()];
    parts.push(entry ? entry.name : country);
  }
  if (
    provider === "serpapi" &&
    includeDomains &&
    includeDomains.length > 0
  ) {
    const siteExpr = includeDomains
      .slice(0, 5)
      .map((d) => `site:${d.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")}`)
      .join(" OR ");
    parts.push(`(${siteExpr})`);
  }
  return parts.join(" ").slice(0, 480);
}

async function runPaidWebSearch(params: {
  clientId: string;
  actor: string;
  mode: "search" | "watch" | "tick";
  query: string;
  category?: OpportunityType;
  requestedProvider: RadarProvider;
  country?: string;
  includeDomains?: string[];
  maxResults: number;
}): Promise<{ provider: PaidRadarProvider; hits: RawRadarHit[]; effectiveQuery: string }> {
  const pol = readRadarPolicy(params.clientId);
  const { provider, key } = resolvePaidProvider(
    params.requestedProvider,
    pol.allowedProviders,
  );
  const spendCheck = checkRadarSpendOrReason(params.clientId, provider, 1);
  if (!spendCheck.ok) {
    throw new Problem(spendCheck.reason, 429);
  }

  const effectiveQuery = buildEffectiveSearchQuery(
    params.query,
    params.category,
    params.country,
    params.includeDomains,
    provider,
  );

  let hits: RawRadarHit[] = [];
  try {
    if (provider === "exa") {
      const cleanDomains = params.includeDomains?.length
        ? params.includeDomains.map((d) =>
            d.replace(/^https?:\/\//i, "").replace(/\/.*$/, ""),
          )
        : undefined;
      const rows = await requestSearch(
        key,
        effectiveQuery,
        params.maxResults,
        cleanDomains,
      );
      hits = rows.map((r) => ({
        url: r.url,
        title: r.title,
        snippet: r.description,
      }));
    } else if (provider === "serpapi") {
      const rows = await googleProfiles(key, effectiveQuery);
      hits = rows.slice(0, params.maxResults).map((r) => ({
        url: r.url,
        title: r.title,
        snippet: r.description,
        publishedAt: r.date,
      }));
    } else {
      hits = await firecrawlSearch(key, effectiveQuery, params.maxResults);
    }
  } catch (err) {
    if (err instanceof SearchError) {
      throw new Problem(err.message, 502);
    }
    throw new Problem(
      "Web search provider request failed. Verify provider configuration and spend allowance.",
      502,
    );
  }

  recordRadarSpend(params.clientId, {
    provider,
    calls: 1,
    costUsd: spendCheck.estimatedUsd,
    mode: params.mode,
    query: effectiveQuery,
    actor: params.actor,
  });

  return { provider, hits, effectiveQuery };
}

function parseRssOrAtomFeed(xml: string, feedUrl: string): RawRadarHit[] {
  const $ = loadHtml(xml, { xmlMode: true });
  const hits: RawRadarHit[] = [];
  const seen = new Set<string>();

  $("item").each((_, el) => {
    const title = cleanText($(el).find("title").first().text());
    const rawLink = cleanText($(el).find("link").first().text());
    const desc = cleanText(
      loadHtml($(el).find("description").first().text() || "").text(),
    );
    const pubDate = cleanText($(el).find("pubDate").first().text());
    const link = normalizeUrl(rawLink) || normalizeUrl(feedUrl);
    if (!title || seen.has(`${link}|${title}`)) return;
    seen.add(`${link}|${title}`);
    hits.push({
      url: link,
      title: title.slice(0, 260),
      snippet: desc.slice(0, 1200),
      publishedAt: pubDate || undefined,
    });
  });

  if (hits.length === 0) {
    $("entry").each((_, el) => {
      const title = cleanText($(el).find("title").first().text());
      const rawLink =
        $(el).find("link[href]").first().attr("href") ||
        cleanText($(el).find("link").first().text());
      const desc = cleanText(
        loadHtml(
          $(el).find("summary").first().text() ||
            $(el).find("content").first().text() ||
            "",
        ).text(),
      );
      const updated = cleanText(
        $(el).find("updated").first().text() ||
          $(el).find("published").first().text(),
      );
      const link = normalizeUrl(rawLink || "") || normalizeUrl(feedUrl);
      if (!title || seen.has(`${link}|${title}`)) return;
      seen.add(`${link}|${title}`);
      hits.push({
        url: link,
        title: title.slice(0, 260),
        snippet: desc.slice(0, 1200),
        publishedAt: updated || undefined,
      });
    });
  }

  return hits.slice(0, 20);
}

function extractHtmlDocument(html: string, pageUrl: string): RawRadarHit {
  const $ = loadHtml(html);
  $("script, style, noscript, svg, nav, footer").remove();
  const title = cleanText(
    $("meta[property='og:title']").attr("content") ||
      $("title").first().text() ||
      $("h1").first().text() ||
      new URL(pageUrl).hostname,
  ).slice(0, 260);
  const metaDesc = cleanText(
    $("meta[name='description']").attr("content") ||
      $("meta[property='og:description']").attr("content") ||
      "",
  );
  const bodyText = cleanText($("main, article, body").first().text() || "").slice(
    0,
    5000,
  );
  const org = cleanText(
    $("meta[property='og:site_name']").attr("content") ||
      new URL(pageUrl).hostname.replace(/^www\./, ""),
  ).slice(0, 160);
  return {
    url: pageUrl,
    title,
    snippet: [metaDesc, bodyText].filter(Boolean).join("\n").slice(0, 5000),
    organization: org,
  };
}

async function fetchPublicUrlHits(urls: string[]): Promise<RawRadarHit[]> {
  const allHits: RawRadarHit[] = [];
  for (const rawUrl of urls.slice(0, 10)) {
    const clean = normalizeUrl(rawUrl);
    if (!clean) continue;
    let res;
    try {
      res = await publicFetch(
        clean,
        {
          headers: {
            "User-Agent": "MarvozRadarBot/1.0 (+https://marvoz.com)",
            Accept:
              "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, application/json, text/plain;q=0.9",
          },
          signal: AbortSignal.timeout(10000),
        },
        1_500_000,
      );
    } catch {
      continue;
    }
    if (!res.ok) continue;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const rawText = await res.text();
    const trimmed = rawText.trim();
    if (!trimmed) continue;

    if (
      contentType.includes("xml") ||
      trimmed.startsWith("<?xml") ||
      trimmed.includes("<rss") ||
      trimmed.includes("<feed")
    ) {
      const feedHits = parseRssOrAtomFeed(trimmed, res.url);
      if (feedHits.length > 0) {
        allHits.push(...feedHits);
        continue;
      }
    }

    if (contentType.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        const list = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).items)
            ? ((parsed as Record<string, unknown>).items as unknown[])
            : [parsed];
        for (const entry of list.slice(0, 20)) {
          if (!entry || typeof entry !== "object") continue;
          const obj = entry as Record<string, unknown>;
          const title = cleanText(
            String(obj.title || obj.name || obj.subject || new URL(res.url).hostname),
          ).slice(0, 260);
          const link =
            normalizeUrl(String(obj.url || obj.link || "")) || res.url;
          const desc = cleanText(
            String(obj.description || obj.summary || obj.body || JSON.stringify(obj)),
          ).slice(0, 2000);
          allHits.push({ url: link, title, snippet: desc });
        }
        continue;
      } catch {
        // Fall through to plain text/HTML
      }
    }

    if (contentType.includes("html") || /<html|<body|<head/i.test(trimmed.slice(0, 600))) {
      allHits.push(extractHtmlDocument(trimmed, res.url));
    } else {
      allHits.push({
        url: res.url,
        title: new URL(res.url).hostname,
        snippet: cleanText(trimmed).slice(0, 4000),
      });
    }
  }
  return allHits;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

type ManualParsedEntry = {
  title: string;
  organization: string;
  url: string;
  country: string;
  deadline: string;
  summary: string;
  requirements: string[];
  rawText: string;
};

function parseManualTextImport(
  content: string,
  format: "auto" | "notice" | "csv" | "rss",
  fallbackUrl: string,
  fallbackLabel: string,
): ManualParsedEntry[] {
  const trimmed = content.trim();
  if (
    format === "rss" ||
    (format === "auto" && (trimmed.includes("<rss") || trimmed.includes("<feed") || trimmed.includes("<item>")))
  ) {
    const feedHits = parseRssOrAtomFeed(trimmed, fallbackUrl);
    if (feedHits.length > 0) {
      return feedHits.map((h) => ({
        title: h.title,
        organization: h.organization || fallbackLabel,
        url: h.url,
        country: "",
        deadline: "",
        summary: h.snippet.slice(0, 1200),
        requirements: [],
        rawText: `${h.title}\n${h.snippet}`,
      }));
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const looksCsv =
    format === "csv" ||
    (format === "auto" &&
      lines.length >= 2 &&
      ((lines[0].includes(",") &&
        /\b(title|name|tender|company|organization|exhibitor|url|country|deadline)\b/i.test(
          lines[0],
        )) ||
        lines[0].includes("\t")));

  if (looksCsv) {
    const delimiter = lines[0].includes("\t") ? "\t" : ",";
    const headers = parseCsvLine(lines[0], delimiter).map((h) =>
      h.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    );
    const colIndex = (candidates: string[]) =>
      headers.findIndex((h) => candidates.some((c) => h.includes(c)));

    const iTitle = colIndex(["title", "tender", "opportunity", "project", "event", "name"]);
    const iOrg = colIndex(["org", "company", "buyer", "issuer", "exhibitor", "partner", "distributor"]);
    const iUrl = colIndex(["url", "link", "website", "source"]);
    const iCountry = colIndex(["country", "region", "location", "territory"]);
    const iDeadline = colIndex(["deadline", "due", "closing", "date"]);
    const iSummary = colIndex(["summary", "desc", "note", "scope", "detail", "problem"]);
    const iReq = colIndex(["req", "eligib", "spec"]);

    const entries: ManualParsedEntry[] = [];
    for (const rowLine of lines.slice(1, 51)) {
      const cols = parseCsvLine(rowLine, delimiter);
      const title =
        (iTitle >= 0 ? cols[iTitle] : cols[0]) ||
        (iOrg >= 0 ? cols[iOrg] : "") ||
        "";
      if (!title.trim()) continue;
      const org = (iOrg >= 0 ? cols[iOrg] : "") || fallbackLabel;
      const url =
        normalizeUrl((iUrl >= 0 ? cols[iUrl] : "") || "") ||
        normalizeUrl(fallbackUrl);
      const country = iCountry >= 0 ? cols[iCountry] || "" : "";
      const deadlineRaw = iDeadline >= 0 ? cols[iDeadline] || "" : "";
      const dl = extractDeadlineFromText(deadlineRaw);
      const summary =
        (iSummary >= 0 ? cols[iSummary] : "") ||
        cols.filter(Boolean).join(" | ").slice(0, 800);
      const reqs =
        iReq >= 0 && cols[iReq]
          ? cols[iReq]
              .split(/[;|]+/)
              .map(cleanText)
              .filter(Boolean)
          : [];
      entries.push({
        title: cleanText(title).slice(0, 320),
        organization: cleanText(org).slice(0, 200),
        url,
        country: cleanText(country),
        deadline: dl.date,
        summary: cleanText(summary).slice(0, 2000),
        requirements: reqs,
        rawText: rowLine,
      });
    }
    if (entries.length > 0) return entries;
  }

  // Single notice/document paste
  const firstLine = cleanText(lines[0] || fallbackLabel || "Imported Opportunity").slice(0, 260);
  const urlInText = trimmed.match(/https?:\/\/[^\s)>"']+/i)?.[0] || "";
  const resolvedUrl = normalizeUrl(fallbackUrl) || normalizeUrl(urlInText);
  return [
    {
      title: firstLine,
      organization: fallbackLabel,
      url: resolvedUrl,
      country: "",
      deadline: "",
      summary: cleanText(trimmed).slice(0, 1500),
      requirements: [],
      rawText: trimmed,
    },
  ];
}

async function maybeAiExtractOpportunity(
  clientId: string,
  actor: string,
  category: OpportunityType,
  hit: RawRadarHit,
): Promise<{
  title?: string;
  organization?: string;
  summary?: string;
  deadline?: string;
  country?: string;
  requirements?: string[];
  eligibilityCriteria?: string[];
  evidenceQuotes?: Array<{ field: string; quote: string }>;
} | null> {
  if (!providerKey("gemini")) return null;
  const spendCheck = checkRadarSpendOrReason(clientId, "gemini", 1);
  if (!spendCheck.ok) return null;

  const approvedKnowledge = knowledgeFor(
    clientId,
    `${category} ${hit.title} ${hit.snippet.slice(0, 300)}`,
  );

  const prompt = [
    "Extract structured B2B GTM radar intelligence as strict JSON only.",
    "Never invent facts; every requirement, eligibility item, and deadline MUST come verbatim from the source text.",
    `Category: ${category}`,
    `Source URL: ${hit.url || "manual"}`,
    `Title: ${hit.title}`,
    `Text:\n${hit.snippet.slice(0, 3500)}`,
    approvedKnowledge
      ? `\nApproved Client Capability Context (for relevance only, do not treat as source facts):\n${approvedKnowledge.slice(0, 1500)}`
      : "",
    '\nReturn JSON object: {"title":string,"organization":string,"summary":string,"deadline":"YYYY-MM-DD or empty","country":"ISO-2 or country name","requirements":string[],"eligibilityCriteria":string[],"evidenceQuotes":[{"field":string,"quote":string}]}',
  ].join("\n");

  try {
    const out = await generate(prompt, {
      config: { responseMimeType: "application/json", maxOutputTokens: 900 },
      timeout: 15000,
    });
    recordRadarSpend(clientId, {
      provider: "gemini",
      calls: 1,
      costUsd: spendCheck.estimatedUsd,
      mode: "ai_extract",
      query: hit.title.slice(0, 180),
      actor,
    });
    const raw = (out.response.text || "").trim();
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const deadlineCandidate =
      typeof parsed.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.deadline.trim())
        ? parsed.deadline.trim()
        : "";
    const quotes = Array.isArray(parsed.evidenceQuotes)
      ? parsed.evidenceQuotes
          .filter(
            (q): q is { field: string; quote: string } =>
              Boolean(q) &&
              typeof q === "object" &&
              typeof (q as Record<string, unknown>).field === "string" &&
              typeof (q as Record<string, unknown>).quote === "string",
          )
          .slice(0, 6)
      : [];
    return {
      title: typeof parsed.title === "string" ? cleanText(parsed.title).slice(0, 300) : undefined,
      organization:
        typeof parsed.organization === "string"
          ? cleanText(parsed.organization).slice(0, 180)
          : undefined,
      summary:
        typeof parsed.summary === "string" ? cleanText(parsed.summary).slice(0, 1500) : undefined,
      deadline: deadlineCandidate || undefined,
      country: typeof parsed.country === "string" ? cleanText(parsed.country).slice(0, 60) : undefined,
      requirements: asStringArray(parsed.requirements).slice(0, 12),
      eligibilityCriteria: asStringArray(parsed.eligibilityCriteria).slice(0, 12),
      evidenceQuotes: quotes,
    };
  } catch (err) {
    if (err instanceof AiUnavailable) return null;
    return null;
  }
}

async function buildAndUpsertOpportunity(params: {
  clientId: string;
  campaign: Campaign;
  actor: string;
  type: OpportunityType;
  source: OpportunityData["source"];
  watchId?: string;
  title: string;
  organization?: string;
  url?: string;
  country?: string;
  region?: MarketRegion;
  city?: string;
  deadline?: string;
  summary?: string;
  rawText: string;
  requirements?: string[];
  eligibilityCriteria?: string[];
  evidence?: EvidenceLink[];
  estimatedValueInr?: number | null;
  currency?: string;
  categoryMeta?: CategoryMeta;
  useAi?: boolean;
}): Promise<{ item: Item; created: boolean }> {
  const now = new Date().toISOString();
  const normUrl = normalizeUrl(params.url || "");
  const combinedText = `${params.title}\n${params.summary || ""}\n${params.rawText}`;

  const aiExtracted = params.useAi
    ? await maybeAiExtractOpportunity(params.clientId, params.actor, params.type, {
        url: normUrl,
        title: params.title,
        snippet: combinedText,
      })
    : null;

  const detDeadline = extractDeadlineFromText(combinedText);
  const detValue = extractEstimatedValue(combinedText);
  const detReqElig = extractRequirementsAndEligibility(combinedText);

  const finalTitle = cleanText(aiExtracted?.title || params.title).slice(0, 400);
  const finalOrg = cleanText(
    params.organization ||
      aiExtracted?.organization ||
      (normUrl ? new URL(normUrl).hostname.replace(/^www\./, "") : ""),
  ).slice(0, 200);

  const finalDeadline =
    params.deadline || aiExtracted?.deadline || detDeadline.date || "";
  const geo = resolveCountryAndRegion(
    params.country || aiExtracted?.country,
    params.region,
    combinedText,
    normUrl,
  );
  const finalRequirements = uniqueStrings(
    [
      ...(params.requirements || []),
      ...(aiExtracted?.requirements || []),
      ...detReqElig.requirements,
    ],
    18,
  );
  const finalEligCriteria = uniqueStrings(
    [
      ...(params.eligibilityCriteria || []),
      ...(aiExtracted?.eligibilityCriteria || []),
      ...detReqElig.eligibilityCriteria,
    ],
    15,
  );
  const finalValue =
    params.estimatedValueInr !== undefined
      ? params.estimatedValueInr
      : detValue.valueInr;
  const finalCurrency = params.currency || detValue.currency || "INR";
  const finalSummary = cleanText(
    params.summary || aiExtracted?.summary || params.rawText,
  ).slice(0, 2000);

  const evidenceLinks: EvidenceLink[] = [...(params.evidence || [])];
  if (detDeadline.quote && finalDeadline) {
    evidenceLinks.push({
      url: normUrl,
      quote: detDeadline.quote,
      field: "deadline",
      observedAt: now,
    });
  }
  if (detValue.quote) {
    evidenceLinks.push({
      url: normUrl,
      quote: detValue.quote,
      field: "estimatedValue",
      observedAt: now,
    });
  }
  for (const eq of detReqElig.evidenceQuotes) {
    evidenceLinks.push({
      url: normUrl,
      quote: eq.quote,
      field: eq.field,
      observedAt: now,
    });
  }
  for (const eq of aiExtracted?.evidenceQuotes || []) {
    evidenceLinks.push({
      url: normUrl,
      quote: cleanText(eq.quote).slice(0, 300),
      field: cleanText(eq.field).slice(0, 60) || "extract",
      observedAt: now,
    });
  }
  if (evidenceLinks.length === 0) {
    evidenceLinks.push({
      url: normUrl,
      quote: cleanText(params.rawText || finalSummary || finalTitle).slice(0, 320),
      field: "source",
      observedAt: now,
    });
  }

  // Deduplicate evidence links by field+quote
  const dedupEvidence: EvidenceLink[] = [];
  const seenEv = new Set<string>();
  for (const ev of evidenceLinks) {
    const key = `${ev.field}|${ev.quote.toLowerCase().slice(0, 120)}`;
    if (seenEv.has(key) || !ev.quote.trim()) continue;
    seenEv.add(key);
    dedupEvidence.push({
      url: ev.url,
      quote: cleanText(ev.quote).slice(0, 400),
      field: cleanText(ev.field).slice(0, 60) || "source",
      observedAt: ev.observedAt || now,
    });
    if (dedupEvidence.length >= 15) break;
  }

  const inferredMeta = extractCategoryMetaFromText(
    params.type,
    finalTitle,
    combinedText,
    normUrl,
    geo.country,
  );
  const categoryMeta: CategoryMeta = {
    ...inferredMeta,
    ...(params.categoryMeta || {}),
  };

  const { passportMatch, eligibility } = evaluatePassportMatch(
    params.clientId,
    params.campaign,
    {
      title: finalTitle,
      summary: finalSummary,
      organization: finalOrg,
      country: geo.country,
      region: geo.region,
      requirements: finalRequirements,
      eligibilityCriteria: finalEligCriteria,
      estimatedValueInr: finalValue,
    },
  );

  const fp = opportunityFingerprint(normUrl, finalTitle, finalOrg);
  const existing = items(params.clientId, "opportunity").find((it) => {
    const d = it.data as Partial<OpportunityData>;
    if (d.fingerprint && d.fingerprint === fp) return true;
    if (normUrl && typeof d.url === "string" && normalizeUrl(d.url) === normUrl) {
      return true;
    }
    return false;
  });

  if (existing) {
    const prev = existing.data as Partial<OpportunityData>;
    const mergedEvidence = [...(Array.isArray(prev.evidence) ? prev.evidence : []), ...dedupEvidence].slice(0, 20);
    const updatedData: OpportunityData = {
      type: (prev.type as OpportunityType) || params.type,
      url: normUrl || (typeof prev.url === "string" ? prev.url : ""),
      requirements: uniqueStrings(
        [...asStringArray(prev.requirements), ...finalRequirements],
        20,
      ),
      country: geo.country !== "GLOBAL" ? geo.country : (prev.country || geo.country),
      region: geo.region !== "Global" ? geo.region : (prev.region || geo.region),
      city: params.city || prev.city || "",
      organization: finalOrg || prev.organization || "",
      source: prev.source || params.source,
      watchId: params.watchId || prev.watchId || "",
      summary: finalSummary.length > (prev.summary?.length || 0) ? finalSummary : (prev.summary || finalSummary),
      evidence: mergedEvidence,
      deadline: finalDeadline || prev.deadline || "",
      eligibility,
      estimatedValueInr:
        finalValue !== null ? finalValue : (prev.estimatedValueInr ?? null),
      currency: finalCurrency || prev.currency || "INR",
      passportMatch,
      bidDecision: prev.bidDecision || {
        decision: "undecided",
        rationale: "",
        riskFlags: [],
        decidedBy: "",
        decidedAt: "",
      },
      categoryMeta: {
        ...(prev.categoryMeta || {}),
        ...categoryMeta,
      },
      promotedTargetId: prev.promotedTargetId || "",
      promotedTaskIds: Array.isArray(prev.promotedTaskIds) ? prev.promotedTaskIds : [],
      promotedApprovalId: prev.promotedApprovalId || "",
      promotedDealId: prev.promotedDealId || "",
      discoveredAt: prev.discoveredAt || existing.createdAt,
      lastCheckedAt: now,
      fingerprint: fp,
    };
    const saved = put(
      params.clientId,
      {
        kind: "opportunity",
        title: existing.title || finalTitle,
        status: existing.status || "new",
        due: updatedData.deadline || existing.due || "",
        targetId: existing.targetId,
        data: updatedData,
      },
      existing.id,
    );
    return { item: saved, created: false };
  }

  const data: OpportunityData = {
    type: params.type,
    url: normUrl,
    requirements: finalRequirements,
    country: geo.country,
    region: geo.region,
    city: params.city || "",
    organization: finalOrg,
    source: params.source,
    watchId: params.watchId || "",
    summary: finalSummary,
    evidence: dedupEvidence,
    deadline: finalDeadline,
    eligibility,
    estimatedValueInr: finalValue,
    currency: finalCurrency,
    passportMatch,
    bidDecision: {
      decision: "undecided",
      rationale: "",
      riskFlags: passportMatch.constraintFlags,
      decidedBy: "",
      decidedAt: "",
    },
    categoryMeta,
    promotedTargetId: "",
    promotedTaskIds: [],
    promotedApprovalId: "",
    promotedDealId: "",
    discoveredAt: now,
    lastCheckedAt: now,
    fingerprint: fp,
  };

  const saved = put(params.clientId, {
    kind: "opportunity",
    title: finalTitle,
    status: "new",
    due: finalDeadline,
    targetId: "",
    data,
  });
  return { item: saved, created: true };
}

function getOpportunityOrThrow(clientId: string, opportunityId: string): Item {
  const found = items(clientId, "opportunity").find((i) => i.id === opportunityId);
  if (!found) throw new Problem("Opportunity not found.", 404);
  return found;
}

function getWatchOrThrow(clientId: string, watchId: string): Item {
  const found = items(clientId, "radar-watch").find((i) => i.id === watchId);
  if (!found) throw new Problem("Radar monitor watch not found.", 404);
  return found;
}

const CLIENT_APPROVAL_TYPE_LABELS: Record<OpportunityType, string> = {
  rfq_tender: "RFQ / Tender",
  project_notice: "Project Notice",
  reverse_gtm: "Buyer Opportunity",
  competitor_intel: "Market Opportunity",
  customer_lookalike: "Target Account Opportunity",
  channel_distributor: "Channel / Distributor Opportunity",
  exhibition: "Exhibition / Trade Show",
};

function buildClientApprovalData(
  item: Item,
  opp: OpportunityData,
  options: { note?: string; copy?: string; requestSummary: string },
): Record<string, unknown> {
  const cleanNote = cleanText(options.note || "") || options.requestSummary;
  const copyLines = [
    `Opportunity: ${item.title}`,
    `Category: ${CLIENT_APPROVAL_TYPE_LABELS[opp.type]}`,
    opp.organization ? `Organization: ${opp.organization}` : "",
    opp.country && opp.country !== "GLOBAL"
      ? `Market: ${opp.country}${opp.city ? ` (${opp.city})` : ""} — ${opp.region}`
      : `Market: ${opp.region}`,
    opp.deadline ? `Deadline: ${opp.deadline}` : "",
    opp.url ? `Source: ${opp.url}` : "",
    opp.requirements.length > 0
      ? `Key scope: ${opp.requirements.slice(0, 4).join("; ")}`
      : "",
  ].filter(Boolean);
  const cleanCopy =
    cleanText(options.copy || "") || copyLines.join("\n").slice(0, 2800);

  return {
    audience: "client",
    internal: false,
    assetKind: "general",
    category: "radar_opportunity",
    note: cleanNote.slice(0, 1500),
    copy: cleanCopy,
    opportunityId: item.id,
    opportunityType: opp.type,
  };
}

function normalizeOpportunityData(item: Item): OpportunityData {
  const d = item.data as Partial<OpportunityData>;
  const now = new Date().toISOString();
  return {
    type: (OPPORTUNITY_TYPES as readonly string[]).includes(String(d.type))
      ? (d.type as OpportunityType)
      : "rfq_tender",
    url: typeof d.url === "string" ? d.url : "",
    requirements: asStringArray(d.requirements),
    country: typeof d.country === "string" && d.country ? d.country : "GLOBAL",
    region: (REGIONS as readonly string[]).includes(String(d.region))
      ? (d.region as MarketRegion)
      : "Global",
    city: typeof d.city === "string" ? d.city : "",
    organization: typeof d.organization === "string" ? d.organization : "",
    source: d.source || "manual_import",
    watchId: typeof d.watchId === "string" ? d.watchId : "",
    summary: typeof d.summary === "string" ? d.summary : "",
    evidence: Array.isArray(d.evidence) ? (d.evidence as EvidenceLink[]) : [],
    deadline: typeof d.deadline === "string" ? d.deadline : item.due || "",
    eligibility: d.eligibility || {
      criteria: [],
      met: [],
      gaps: [],
      status: "unknown",
    },
    estimatedValueInr:
      typeof d.estimatedValueInr === "number" ? d.estimatedValueInr : null,
    currency: typeof d.currency === "string" && d.currency ? d.currency : "INR",
    passportMatch: d.passportMatch || {
      score: 0,
      passportIds: [],
      passportCount: 0,
      matchedCapabilities: [],
      matchedCertifications: [],
      matchedGeographies: [],
      gaps: [],
      constraintFlags: [],
      approvalTriggers: [],
      rationale: "",
      evaluatedAt: now,
    },
    bidDecision: d.bidDecision || {
      decision: "undecided",
      rationale: "",
      riskFlags: [],
      decidedBy: "",
      decidedAt: "",
    },
    categoryMeta: d.categoryMeta || {},
    promotedTargetId: typeof d.promotedTargetId === "string" ? d.promotedTargetId : "",
    promotedTaskIds: asStringArray(d.promotedTaskIds),
    promotedApprovalId:
      typeof d.promotedApprovalId === "string" ? d.promotedApprovalId : "",
    promotedDealId: typeof d.promotedDealId === "string" ? d.promotedDealId : "",
    discoveredAt: typeof d.discoveredAt === "string" ? d.discoveredAt : item.createdAt,
    lastCheckedAt: typeof d.lastCheckedAt === "string" ? d.lastCheckedAt : item.updatedAt,
    fingerprint: typeof d.fingerprint === "string" ? d.fingerprint : "",
  };
}

function normalizeWatchData(item: Item): RadarWatchData {
  const d = item.data as Partial<RadarWatchData>;
  return {
    category: (OPPORTUNITY_TYPES as readonly string[]).includes(String(d.category))
      ? (d.category as OpportunityType)
      : "rfq_tender",
    query: typeof d.query === "string" ? d.query : "",
    sourceMode: (RADAR_PROVIDERS as readonly string[]).includes(String(d.sourceMode))
      ? (d.sourceMode as RadarProvider)
      : "public_url",
    urls: asStringArray(d.urls),
    includeDomains: asStringArray(d.includeDomains),
    country: typeof d.country === "string" ? d.country : "",
    region: (REGIONS as readonly string[]).includes(String(d.region))
      ? (d.region as MarketRegion)
      : "",
    cadenceHours:
      typeof d.cadenceHours === "number" && Number.isFinite(d.cadenceHours)
        ? Math.max(1, Math.min(720, Math.floor(d.cadenceHours)))
        : 24,
    maxResults:
      typeof d.maxResults === "number" && Number.isFinite(d.maxResults)
        ? Math.max(1, Math.min(20, Math.floor(d.maxResults)))
        : 8,
    paidAuthorized: Boolean(d.paidAuthorized),
    authorizedBy: typeof d.authorizedBy === "string" ? d.authorizedBy : "",
    useAiExtraction: Boolean(d.useAiExtraction),
    lastRunAt: typeof d.lastRunAt === "string" ? d.lastRunAt : "",
    lastStatus: (d.lastStatus as RadarWatchStatus) || "idle",
    lastMessage: typeof d.lastMessage === "string" ? d.lastMessage : "",
    lastFoundCount:
      typeof d.lastFoundCount === "number" ? d.lastFoundCount : 0,
    totalFoundCount:
      typeof d.totalFoundCount === "number" ? d.totalFoundCount : 0,
    runCount: typeof d.runCount === "number" ? d.runCount : 0,
  };
}

async function executeWatchInternal(
  ctx: Context,
  watchItem: Item,
  mode: "watch" | "tick",
): Promise<{
  status: RadarWatchStatus;
  message: string;
  created: number;
  updated: number;
}> {
  const clientId = ctx.campaign.id;
  const w = normalizeWatchData(watchItem);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextDue = new Date(nowMs + w.cadenceHours * 3_600_000).toISOString();

  const updateWatchState = (
    status: RadarWatchStatus,
    message: string,
    foundCount = 0,
    didRun = false,
  ) => {
    const nextData: RadarWatchData = {
      ...w,
      lastRunAt: didRun ? nowIso : w.lastRunAt,
      lastStatus: status,
      lastMessage: message.slice(0, 300),
      lastFoundCount: foundCount,
      totalFoundCount: w.totalFoundCount + foundCount,
      runCount: didRun ? w.runCount + 1 : w.runCount,
    };
    put(
      clientId,
      {
        kind: "radar-watch",
        title: watchItem.title,
        status: watchItem.status,
        due: watchItem.status === "active" ? nextDue : "",
        targetId: watchItem.targetId,
        data: nextData,
      },
      watchItem.id,
    );
  };

  if (w.sourceMode === "public_url") {
    if (w.urls.length === 0) {
      updateWatchState("error", "No public URLs configured on watch.");
      return {
        status: "error",
        message: "No public URLs configured on watch.",
        created: 0,
        updated: 0,
      };
    }
    const hits = await fetchPublicUrlHits(w.urls);
    const queryTokens = tokenizeKeywords(w.query);
    const filtered =
      queryTokens.length > 0
        ? hits.filter((h) => {
            const hay = `${h.title} ${h.snippet}`.toLowerCase();
            return queryTokens.some((t) => hay.includes(t));
          })
        : hits;
    const selected = (filtered.length > 0 ? filtered : hits).slice(0, w.maxResults);

    let created = 0;
    let updated = 0;
    for (const hit of selected) {
      const res = await buildAndUpsertOpportunity({
        clientId,
        campaign: ctx.campaign,
        actor: ctx.actor,
        type: w.category,
        source: "watch",
        watchId: watchItem.id,
        title: hit.title,
        organization: hit.organization,
        url: hit.url,
        country: w.country || undefined,
        region: w.region || undefined,
        rawText: hit.snippet || hit.title,
        useAi: false,
      });
      if (res.created) created++;
      else updated++;
    }
    const msg = `Checked ${w.urls.length} public source(s): ${created} new, ${updated} refreshed.`;
    updateWatchState("ok", msg, created, true);
    return { status: "ok", message: msg, created, updated };
  }

  // Paid web provider watch: strict admin authorization required!
  const pol = readRadarPolicy(clientId);
  if (mode === "tick") {
    if (!pol.allowScheduledPaid || !w.paidAuthorized || w.authorizedBy !== "admin") {
      const msg =
        "Skipped paid scheduled monitor: requires admin authorization and enabled scheduled paid spend.";
      updateWatchState("skipped_unauth", msg);
      return { status: "skipped_unauth", message: msg, created: 0, updated: 0 };
    }
  } else if (ctx.role !== "admin") {
    throw new Problem(
      "Administrator authorization is required to run paid radar monitors.",
      403,
    );
  }

  if (pol.paused) {
    const msg = "Skipped: Radar paid spend is paused.";
    updateWatchState("skipped_budget", msg);
    return { status: "skipped_budget", message: msg, created: 0, updated: 0 };
  }

  if (!w.query.trim()) {
    updateWatchState("error", "Watch query is required for web search monitors.");
    return {
      status: "error",
      message: "Watch query is required for web search monitors.",
      created: 0,
      updated: 0,
    };
  }

  try {
    const result = await runPaidWebSearch({
      clientId,
      actor: ctx.actor,
      mode,
      query: w.query,
      category: w.category,
      requestedProvider: w.sourceMode,
      country: w.country || undefined,
      includeDomains: w.includeDomains,
      maxResults: w.maxResults,
    });
    const allowAi =
      w.useAiExtraction &&
      w.authorizedBy === "admin" &&
      pol.aiExtractionEnabled;
    let created = 0;
    let updated = 0;
    for (const hit of result.hits) {
      const res = await buildAndUpsertOpportunity({
        clientId,
        campaign: ctx.campaign,
        actor: ctx.actor,
        type: w.category,
        source: result.provider,
        watchId: watchItem.id,
        title: hit.title,
        organization: hit.organization,
        url: hit.url,
        country: w.country || undefined,
        region: w.region || undefined,
        rawText: hit.snippet || hit.title,
        useAi: allowAi,
      });
      if (res.created) created++;
      else updated++;
    }
    const msg = `${result.provider}: ${created} new, ${updated} refreshed from ${result.hits.length} hit(s).`;
    updateWatchState("ok", msg, created, true);
    return { status: "ok", message: msg, created, updated };
  } catch (err) {
    const status: RadarWatchStatus =
      err instanceof Problem && err.status === 429
        ? "skipped_budget"
        : "error";
    const msg =
      err instanceof Problem
        ? err.message
        : "Scheduled radar monitor failed.";
    updateWatchState(status, msg);
    if (mode === "watch") throw err;
    return { status, message: msg, created: 0, updated: 0 };
  }
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;

  switch (action) {
    case "search": {
      const input = parseOrThrow(searchPayloadSchema, payload);
      const category: OpportunityType = input.category || "rfq_tender";
      const maxResults = input.maxResults ?? 8;

      // Free explicit public URL scan mode (allowed for both admin and manager)
      if (
        input.provider === "public_url" ||
        (input.urls && input.urls.length > 0 && !input.provider)
      ) {
        const urls = input.urls || [];
        if (urls.length === 0) {
          throw new Problem(
            "Provide at least one public URL when searching with public_url mode.",
            400,
          );
        }
        const hits = await fetchPublicUrlHits(urls);
        const queryTokens = tokenizeKeywords(input.query);
        const matched =
          queryTokens.length > 0
            ? hits.filter((h) => {
                const hay = `${h.title} ${h.snippet}`.toLowerCase();
                return queryTokens.some((t) => hay.includes(t));
              })
            : hits;
        const selected = (matched.length > 0 ? matched : hits).slice(
          0,
          maxResults,
        );
        const created: Item[] = [];
        const updated: Item[] = [];
        for (const hit of selected) {
          const res = await buildAndUpsertOpportunity({
            clientId,
            campaign: ctx.campaign,
            actor: ctx.actor,
            type: category,
            source: "public_url",
            title: hit.title,
            organization: hit.organization,
            url: hit.url,
            country: input.country,
            region: input.region,
            rawText: hit.snippet || hit.title,
            useAi: false,
          });
          if (res.created) created.push(res.item);
          else updated.push(res.item);
        }
        audit(clientId, ctx.actor, "radar.search.public_url");
        return {
          provider: "public_url",
          query: input.query,
          category,
          fetched: selected.length,
          created: created.length,
          updated: updated.length,
          opportunities: [...created, ...updated],
        };
      }

      // Paid web provider search: strictly admin-only
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator authorization is required to run paid web radar searches. Use Manual Source Import or Public URL mode instead.",
          403,
        );
      }

      const pol = readRadarPolicy(clientId);
      const allowAi = Boolean(input.useAi && pol.aiExtractionEnabled);
      const searchResult = await runPaidWebSearch({
        clientId,
        actor: ctx.actor,
        mode: "search",
        query: input.query,
        category,
        requestedProvider: input.provider || "auto",
        country: input.country,
        includeDomains: input.includeDomains,
        maxResults,
      });

      const created: Item[] = [];
      const updated: Item[] = [];
      for (const hit of searchResult.hits) {
        const res = await buildAndUpsertOpportunity({
          clientId,
          campaign: ctx.campaign,
          actor: ctx.actor,
          type: category,
          source: searchResult.provider,
          title: hit.title,
          organization: hit.organization,
          url: hit.url,
          country: input.country,
          region: input.region,
          rawText: hit.snippet || hit.title,
          useAi: allowAi,
        });
        if (res.created) created.push(res.item);
        else updated.push(res.item);
      }

      audit(clientId, ctx.actor, `radar.search.${searchResult.provider}`);
      return {
        provider: searchResult.provider,
        query: searchResult.effectiveQuery,
        category,
        fetched: searchResult.hits.length,
        created: created.length,
        updated: updated.length,
        opportunities: [...created, ...updated],
      };
    }

    case "import_source": {
      const input = parseOrThrow(importSourcePayloadSchema, payload);
      const created: Item[] = [];
      const updated: Item[] = [];

      if (input.mode === "url") {
        const hits = await fetchPublicUrlHits(input.urls);
        if (hits.length === 0) {
          throw new Problem(
            "Could not extract readable content from the provided public URL(s). Verify the URLs are publicly reachable or paste the source text directly.",
            400,
          );
        }
        for (const hit of hits) {
          const res = await buildAndUpsertOpportunity({
            clientId,
            campaign: ctx.campaign,
            actor: ctx.actor,
            type: input.category,
            source: "public_url",
            title: hit.title,
            organization: input.organization || hit.organization,
            url: hit.url,
            country: input.country,
            region: input.region,
            summary: input.notes
              ? `${input.notes}\n${hit.snippet}`.slice(0, 2000)
              : undefined,
            rawText: `${hit.snippet}\n${input.notes || ""}`,
            useAi: false,
          });
          if (res.created) created.push(res.item);
          else updated.push(res.item);
        }
        audit(clientId, ctx.actor, "radar.import.url");
        return {
          mode: "url",
          created: created.length,
          updated: updated.length,
          opportunities: [...created, ...updated],
        };
      }

      if (input.mode === "text") {
        const entries = parseManualTextImport(
          input.content,
          input.format,
          input.sourceUrl || "",
          input.sourceLabel || "",
        );
        if (entries.length === 0) {
          throw new Problem("No valid opportunity rows could be parsed from input.", 400);
        }
        for (const entry of entries) {
          const res = await buildAndUpsertOpportunity({
            clientId,
            campaign: ctx.campaign,
            actor: ctx.actor,
            type: input.category,
            source: "manual_import",
            title: entry.title,
            organization: entry.organization,
            url: entry.url,
            country: input.country || entry.country,
            region: input.region,
            deadline: entry.deadline,
            summary: entry.summary,
            requirements: entry.requirements,
            rawText: entry.rawText,
            useAi: false,
          });
          if (res.created) created.push(res.item);
          else updated.push(res.item);
        }
        audit(clientId, ctx.actor, "radar.import.text");
        return {
          mode: "text",
          created: created.length,
          updated: updated.length,
          opportunities: [...created, ...updated],
        };
      }

      // Structured manual entry
      const now = new Date().toISOString();
      const res = await buildAndUpsertOpportunity({
        clientId,
        campaign: ctx.campaign,
        actor: ctx.actor,
        type: input.type,
        source: "manual_import",
        title: input.title,
        organization: input.organization,
        url: input.url,
        country: input.country,
        region: input.region,
        city: input.city,
        deadline: input.deadline,
        summary: input.summary,
        rawText: `${input.title}\n${input.summary}\n${input.evidenceQuote}`,
        requirements: input.requirements,
        eligibilityCriteria: input.eligibilityCriteria,
        evidence: [
          {
            url: normalizeUrl(input.url),
            quote: input.evidenceQuote,
            field: "manual_evidence",
            observedAt: now,
          },
        ],
        estimatedValueInr: input.estimatedValueInr ?? null,
        currency: input.currency,
        categoryMeta: input.categoryMeta,
        useAi: false,
      });
      audit(clientId, ctx.actor, "radar.import.structured");
      return {
        mode: "structured",
        created: res.created ? 1 : 0,
        updated: res.created ? 0 : 1,
        opportunities: [res.item],
      };
    }

    case "enrich_url": {
      const input = parseOrThrow(enrichUrlPayloadSchema, payload);
      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const d = normalizeOpportunityData(item);
      if (!d.url) {
        throw new Problem("This opportunity has no source URL to fetch.", 400);
      }

      let rawContent = "";
      let pageTitle = item.title;

      if (input.mode === "firecrawl" || input.useAi) {
        if (ctx.role !== "admin") {
          throw new Problem(
            "Administrator authorization is required for paid Firecrawl or AI extraction.",
            403,
          );
        }
      }

      if (input.mode === "firecrawl") {
        const key = providerKey("firecrawl");
        if (!key) {
          throw new Problem("Firecrawl key is not configured in Vault.", 400);
        }
        const spendCheck = checkRadarSpendOrReason(clientId, "firecrawl", 1);
        if (!spendCheck.ok) throw new Problem(spendCheck.reason, 429);
        try {
          const scraped = (await providerRequest("firecrawl", key, {
            url: d.url,
            formats: ["markdown"],
          })) as { data?: { markdown?: string; metadata?: { title?: string } } };
          rawContent = cleanText(scraped?.data?.markdown || "").slice(0, 8000);
          if (scraped?.data?.metadata?.title) {
            pageTitle = cleanText(scraped.data.metadata.title).slice(0, 300);
          }
          recordRadarSpend(clientId, {
            provider: "firecrawl",
            calls: 1,
            costUsd: spendCheck.estimatedUsd,
            mode: "enrich",
            query: d.url,
            actor: ctx.actor,
          });
        } catch (err) {
          throw new Problem(
            err instanceof SearchError
              ? err.message
              : "Firecrawl could not scrape this URL.",
            502,
          );
        }
      } else {
        const hits = await fetchPublicUrlHits([d.url]);
        if (hits.length === 0) {
          throw new Problem(
            "Could not fetch public content from this URL. Try pasting text manually.",
            400,
          );
        }
        rawContent = hits.map((h) => h.snippet).join("\n").slice(0, 8000);
        pageTitle = hits[0].title || pageTitle;
      }

      const pol = readRadarPolicy(clientId);
      const allowAi = Boolean(
        input.useAi && ctx.role === "admin" && pol.aiExtractionEnabled,
      );
      const updated = await buildAndUpsertOpportunity({
        clientId,
        campaign: ctx.campaign,
        actor: ctx.actor,
        type: d.type,
        source: d.source,
        watchId: d.watchId,
        title: pageTitle,
        organization: d.organization,
        url: d.url,
        country: d.country !== "GLOBAL" ? d.country : undefined,
        region: d.region !== "Global" ? d.region : undefined,
        city: d.city,
        deadline: d.deadline || undefined,
        summary: d.summary || undefined,
        rawText: rawContent || d.summary || item.title,
        requirements: d.requirements,
        eligibilityCriteria: d.eligibility.criteria,
        estimatedValueInr: d.estimatedValueInr,
        currency: d.currency,
        categoryMeta: d.categoryMeta,
        useAi: allowAi,
      });
      audit(clientId, ctx.actor, `radar.enrich.${input.mode}`);
      return { opportunity: updated.item };
    }

    case "update_opportunity": {
      const input = parseOrThrow(updateOpportunityPayloadSchema, payload);
      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const prev = normalizeOpportunityData(item);
      const now = new Date().toISOString();

      const nextUrl =
        input.url !== undefined ? normalizeUrl(input.url) : prev.url;
      const geo =
        input.country !== undefined || input.region !== undefined
          ? resolveCountryAndRegion(
              input.country ?? prev.country,
              input.region ?? prev.region,
              input.summary ?? prev.summary,
              nextUrl,
            )
          : { country: prev.country, region: prev.region };

      const nextTitle = input.title ?? item.title;
      const nextOrg = input.organization ?? prev.organization;
      const nextSummary = input.summary ?? prev.summary;
      const nextReqs = input.requirements ?? prev.requirements;
      const nextEligCriteria =
        input.eligibilityCriteria ?? prev.eligibility.criteria;
      const nextDeadline = input.deadline ?? prev.deadline;
      const nextValue =
        input.estimatedValueInr !== undefined
          ? input.estimatedValueInr
          : prev.estimatedValueInr;

      const nextEvidence = [...prev.evidence];
      if (input.evidenceQuote) {
        nextEvidence.unshift({
          url: nextUrl,
          quote: input.evidenceQuote,
          field: input.evidenceField || "analyst_note",
          observedAt: now,
        });
      }

      const { passportMatch, eligibility } = evaluatePassportMatch(
        clientId,
        ctx.campaign,
        {
          title: nextTitle,
          summary: nextSummary,
          organization: nextOrg,
          country: geo.country,
          region: geo.region,
          requirements: nextReqs,
          eligibilityCriteria: nextEligCriteria,
          estimatedValueInr: nextValue,
        },
      );

      const nextData: OpportunityData = {
        ...prev,
        url: nextUrl,
        organization: nextOrg,
        country: geo.country,
        region: geo.region,
        city: input.city ?? prev.city,
        deadline: nextDeadline,
        summary: nextSummary,
        requirements: nextReqs,
        eligibility,
        estimatedValueInr: nextValue,
        currency: input.currency ?? prev.currency,
        evidence: nextEvidence.slice(0, 20),
        passportMatch,
        categoryMeta: input.categoryMeta
          ? { ...prev.categoryMeta, ...input.categoryMeta }
          : prev.categoryMeta,
        lastCheckedAt: now,
        fingerprint: opportunityFingerprint(nextUrl, nextTitle, nextOrg),
      };

      const saved = put(
        clientId,
        {
          kind: "opportunity",
          title: nextTitle,
          status: input.status ?? item.status,
          due: nextDeadline,
          targetId: item.targetId,
          data: nextData,
        },
        item.id,
      );
      audit(clientId, ctx.actor, "radar.opportunity.update");
      return { opportunity: saved };
    }

    case "match_passport": {
      const input = parseOrThrow(matchPassportPayloadSchema, payload ?? {});
      const targets = input.opportunityId
        ? [getOpportunityOrThrow(clientId, input.opportunityId)]
        : items(clientId, "opportunity").filter((i) => i.status !== "archived");

      const updated: Item[] = [];
      let totalScore = 0;
      let passportCount = 0;

      for (const it of targets) {
        const prev = normalizeOpportunityData(it);
        const { passportMatch, eligibility } = evaluatePassportMatch(
          clientId,
          ctx.campaign,
          {
            title: it.title,
            summary: prev.summary,
            organization: prev.organization,
            country: prev.country,
            region: prev.region,
            requirements: prev.requirements,
            eligibilityCriteria: prev.eligibility.criteria,
            estimatedValueInr: prev.estimatedValueInr,
          },
        );
        passportCount = passportMatch.passportCount;
        totalScore += passportMatch.score;
        const saved = put(
          clientId,
          {
            kind: "opportunity",
            title: it.title,
            status: it.status,
            due: it.due,
            targetId: it.targetId,
            data: {
              ...prev,
              passportMatch,
              eligibility,
              lastCheckedAt: passportMatch.evaluatedAt,
            },
          },
          it.id,
        );
        updated.push(saved);
      }

      audit(clientId, ctx.actor, "radar.passport.match");
      return {
        evaluated: updated.length,
        passportCount,
        averageScore:
          updated.length > 0 ? Math.round(totalScore / updated.length) : 0,
        opportunities: updated,
      };
    }

    case "decide_bid": {
      const input = parseOrThrow(decideBidPayloadSchema, payload);
      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const prev = normalizeOpportunityData(item);
      const now = new Date().toISOString();

      const nextStatus: OpportunityStatus =
        input.decision === "bid"
          ? prev.promotedTargetId
            ? "promoted"
            : "bid"
          : input.decision === "no_bid"
            ? "no_bid"
            : input.decision === "watch"
              ? "reviewing"
              : "new";

      let approvalItem: Item | null = null;
      if (input.requestClientApproval && input.decision === "bid") {
        approvalItem = put(clientId, {
          kind: "approval",
          title: `Bid approval: ${item.title}`.slice(0, 400),
          status: "pending",
          due: prev.deadline || item.due || "",
          targetId: item.targetId || item.id,
          data: buildClientApprovalData(item, prev, {
            note: input.approvalNote,
            copy: input.approvalCopy,
            requestSummary: `Please review and confirm whether you would like Marvoz to pursue this ${CLIENT_APPROVAL_TYPE_LABELS[prev.type].toLowerCase()}: ${item.title}.`,
          }),
        });
      }

      const saved = put(
        clientId,
        {
          kind: "opportunity",
          title: item.title,
          status: nextStatus,
          due: item.due,
          targetId: item.targetId,
          data: {
            ...prev,
            bidDecision: {
              decision: input.decision,
              rationale: input.rationale,
              riskFlags: uniqueStrings(
                [...prev.passportMatch.constraintFlags, ...input.riskFlags],
                15,
              ),
              decidedBy: ctx.actor,
              decidedAt: now,
            },
            promotedApprovalId: approvalItem?.id || prev.promotedApprovalId,
          },
        },
        item.id,
      );

      audit(clientId, ctx.actor, `radar.bid.${input.decision}`);
      return { opportunity: saved, approval: approvalItem };
    }

    case "promote_target": {
      const input = parseOrThrow(promoteTargetPayloadSchema, payload);
      if (input.createTask && input.taskOwner === "client" && ctx.service.mode !== "assisted") {
        throw new Problem(
          "Client-assigned tasks are only available in Assisted service mode. Assign to staff instead.",
          400,
        );
      }

      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const prev = normalizeOpportunityData(item);
      const company = cleanText(
        input.company || prev.organization || item.title,
      ).slice(0, 180);
      const rawSource = cleanText(input.source || prev.url || "");
      let source = "";
      if (rawSource) {
        try {
          const parsedUrl = new URL(
            rawSource.startsWith("http://")
              ? "https://" + rawSource.slice(7)
              : rawSource,
          );
          if (parsedUrl.protocol === "https:" && !parsedUrl.username && !parsedUrl.password) {
            source = parsedUrl.href.slice(0, 500);
          }
        } catch {
          source = "";
        }
      }
      if (!source) {
        throw new Problem(
          "An HTTPS source URL (company website or opportunity link) is required to promote an opportunity to a campaign target.",
          400,
        );
      }
      const angle = cleanText(
        input.angle ||
          `${prev.type.replace(/_/g, " ").toUpperCase()}: ${item.title}${prev.deadline ? ` (Due ${prev.deadline})` : ""}. ${prev.passportMatch.rationale}`,
      ).slice(0, 1200);

      if (matchesExclusion(ctx.campaign.exclusions, company, source)) {
        throw new Problem(
          `Cannot promote "${company}": matches client campaign exclusions.`,
          400,
        );
      }

      const targetDomain = sourceDomain(source);
      let targetId = prev.promotedTargetId;
      let createdNewTarget = false;

      const updatedCampaign = updateCampaign(clientId, (cur) => {
        const existingTarget = cur.targets.find((t) => {
          if (targetId && t.id === targetId) return true;
          if (targetDomain && sourceDomain(t.source) === targetDomain) return true;
          return t.company.trim().toLowerCase() === company.toLowerCase();
        });
        if (existingTarget) {
          targetId = existingTarget.id;
          return cur;
        }
        if (cur.targets.length >= 200) {
          throw new Problem(
            "Campaign target limit (200) reached. Archive or remove targets before promoting more.",
            400,
          );
        }
        const slug =
          company
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 24) || "target";
        const newId = `rad-${slug}-${item.id.slice(0, 6)}`;
        const t = newTarget(newId, company, source, angle);
        t.buyer = input.buyer || "";
        t.next =
          input.next ||
          (prev.deadline
            ? `Prepare response before ${prev.deadline}`
            : "Qualify opportunity and confirm buyer contact");
        t.project = item.title.slice(0, 500);
        t.projectEvidence = prev.evidence[0]?.quote
          ? `${prev.evidence[0].quote}${prev.url ? ` (${prev.url})` : ""}`.slice(0, 1200)
          : prev.url;
        targetId = t.id;
        createdNewTarget = true;
        return {
          ...cur,
          targets: [...cur.targets, t],
        };
      });

      const createdItems: Item[] = [];
      const now = new Date().toISOString();

      if (input.createSignal) {
        createdItems.push(
          put(clientId, {
            kind: "signal",
            title: `Radar signal: ${item.title}`.slice(0, 400),
            status: "verified",
            due: prev.deadline || "",
            targetId,
            data: {
              url: prev.url,
              evidence: prev.evidence[0]?.quote || prev.summary || item.title,
              observedAt: prev.discoveredAt || now,
              opportunityId: item.id,
              opportunityType: prev.type,
              country: prev.country,
            },
          }),
        );
      }

      if (input.createScore) {
        const reasons = uniqueStrings(
          [
            prev.passportMatch.rationale,
            ...prev.passportMatch.matchedCapabilities.map((c) => `Capability: ${c}`),
            ...prev.passportMatch.constraintFlags.map((f) => `Risk: ${f}`),
          ],
          8,
        );
        createdItems.push(
          put(clientId, {
            kind: "score",
            title: `Capability match: ${company}`.slice(0, 400),
            status: "scored",
            due: "",
            targetId,
            data: {
              score: prev.passportMatch.score,
              reasons: reasons.length > 0 ? reasons : ["Evaluated by Opportunity Radar"],
              opportunityId: item.id,
            },
          }),
        );
      }

      const taskIds = [...prev.promotedTaskIds];
      if (input.createTask) {
        const task = put(clientId, {
          kind: "task",
          title: `Follow up: ${item.title}`.slice(0, 400),
          status: "open",
          due: prev.deadline || "",
          targetId,
          data: {
            owner: input.taskOwner,
            note:
              input.taskNote ||
              `Converted from Radar (${prev.type}). Passport score: ${prev.passportMatch.score}/100.${prev.url ? ` Source: ${prev.url}` : ""}`,
            opportunityId: item.id,
          },
        });
        createdItems.push(task);
        taskIds.push(task.id);
      }

      const savedOpp = put(
        clientId,
        {
          kind: "opportunity",
          title: item.title,
          status: "promoted",
          due: item.due,
          targetId,
          data: {
            ...prev,
            promotedTargetId: targetId,
            promotedTaskIds: uniqueStrings(taskIds, 20),
          },
        },
        item.id,
      );

      audit(clientId, ctx.actor, "radar.promote.target");
      return {
        opportunity: savedOpp,
        targetId,
        createdNewTarget,
        targetCount: updatedCampaign.targets.length,
        createdItems,
      };
    }

    case "create_action": {
      const input = parseOrThrow(createActionPayloadSchema, payload);
      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const prev = normalizeOpportunityData(item);
      const linkedTargetId = item.targetId || item.id;

      if (
        input.actionKind === "task" &&
        input.owner === "client" &&
        ctx.service.mode !== "assisted"
      ) {
        throw new Problem(
          "Client-assigned tasks are only permitted in Assisted service mode. In Managed mode, assign tasks to staff or request an approval.",
          400,
        );
      }

      let created: Item;
      const nextData: OpportunityData = { ...prev };

      if (input.actionKind === "task") {
        created = put(clientId, {
          kind: "task",
          title: input.title || `Action: ${item.title}`.slice(0, 400),
          status: "open",
          due: input.due ?? prev.deadline ?? "",
          targetId: linkedTargetId,
          data: {
            owner: input.owner,
            note:
              input.note ||
              `Radar ${prev.type} action for ${prev.organization || item.title}.${prev.url ? ` Source: ${prev.url}` : ""}`,
            opportunityId: item.id,
            opportunityType: prev.type,
          },
        });
        nextData.promotedTaskIds = uniqueStrings(
          [...prev.promotedTaskIds, created.id],
          30,
        );
      } else if (input.actionKind === "approval") {
        created = put(clientId, {
          kind: "approval",
          title: input.title || `Approval: ${item.title}`.slice(0, 400),
          status: "pending",
          due: input.due ?? prev.deadline ?? "",
          targetId: linkedTargetId,
          data: buildClientApprovalData(item, prev, {
            note: input.note,
            copy: input.copy,
            requestSummary: `Please review and approve proceeding with ${item.title}.`,
          }),
        });
        nextData.promotedApprovalId = created.id;
      } else {
        created = put(clientId, {
          kind: "deal",
          title: input.title || item.title,
          status: input.dealStage,
          due: input.due ?? prev.deadline ?? "",
          targetId: linkedTargetId,
          data: {
            value: input.dealValueInr ?? prev.estimatedValueInr ?? 0,
            source: `radar:${prev.type}`,
            attribution: "sourced",
            notes: input.note || prev.summary.slice(0, 800),
            opportunityId: item.id,
            url: prev.url,
            country: prev.country,
          },
        });
        nextData.promotedDealId = created.id;
      }

      const savedOpp = put(
        clientId,
        {
          kind: "opportunity",
          title: item.title,
          status: item.status === "new" ? "reviewing" : item.status,
          due: item.due,
          targetId: item.targetId,
          data: nextData,
        },
        item.id,
      );

      audit(clientId, ctx.actor, `radar.action.${input.actionKind}`);
      return { opportunity: savedOpp, created };
    }

    case "exhibition_workflow": {
      const input = parseOrThrow(exhibitionWorkflowPayloadSchema, payload);
      const item = getOpportunityOrThrow(clientId, input.opportunityId);
      const prev = normalizeOpportunityData(item);
      const curEx = prev.categoryMeta.exhibition || {
        phase: "pre_event" as ExhibitionPhase,
        eventName: item.title,
        eventDate: prev.deadline,
        venue: prev.country,
        exhibitorListUrl: prev.url,
        boothTargets: [],
        preEventPlan: "",
        postEventFollowUp: "",
      };

      const nextEx: ExhibitionMeta = {
        phase: input.phase,
        eventName: input.eventName ?? curEx.eventName,
        eventDate: input.eventDate ?? curEx.eventDate,
        venue: input.venue ?? curEx.venue,
        exhibitorListUrl: input.exhibitorListUrl ?? curEx.exhibitorListUrl,
        boothTargets: input.boothTargets ?? curEx.boothTargets,
        preEventPlan: input.preEventPlan ?? curEx.preEventPlan,
        postEventFollowUp: input.postEventFollowUp ?? curEx.postEventFollowUp,
      };

      const generatedTasks: Item[] = [];
      const linkedTargetId = item.targetId || item.id;
      if (input.generateTasks) {
        if (input.phase === "pre_event") {
          const targetsList = nextEx.boothTargets.slice(0, 8);
          const task = put(clientId, {
            kind: "task",
            title: `Pre-event prep: ${nextEx.eventName}`.slice(0, 400),
            status: "open",
            due: nextEx.eventDate || prev.deadline || "",
            targetId: linkedTargetId,
            data: {
              owner: "staff",
              note: [
                nextEx.preEventPlan || "Book pre-event meetings with priority exhibitors/attendees.",
                targetsList.length > 0
                  ? `Priority booths/targets: ${targetsList.join(", ")}`
                  : "",
              ]
                .filter(Boolean)
                .join("\n"),
              opportunityId: item.id,
              phase: "pre_event",
            },
          });
          generatedTasks.push(task);
        } else if (input.phase === "post_event") {
          const targetsList = nextEx.boothTargets.slice(0, 8);
          const task = put(clientId, {
            kind: "task",
            title: `Post-event follow-up: ${nextEx.eventName}`.slice(0, 400),
            status: "open",
            due: "",
            targetId: linkedTargetId,
            data: {
              owner: "staff",
              note: [
                nextEx.postEventFollowUp || "Execute 48h post-event recap and meeting follow-ups.",
                targetsList.length > 0
                  ? `Booth contacts to follow up: ${targetsList.join(", ")}`
                  : "",
              ]
                .filter(Boolean)
                .join("\n"),
              opportunityId: item.id,
              phase: "post_event",
            },
          });
          generatedTasks.push(task);
        }
      }

      const savedOpp = put(
        clientId,
        {
          kind: "opportunity",
          title: item.title,
          status: item.status === "new" ? "reviewing" : item.status,
          due: nextEx.eventDate || item.due,
          targetId: item.targetId,
          data: {
            ...prev,
            type: "exhibition",
            deadline: nextEx.eventDate || prev.deadline,
            categoryMeta: {
              ...prev.categoryMeta,
              exhibition: nextEx,
            },
            promotedTaskIds: uniqueStrings(
              [...prev.promotedTaskIds, ...generatedTasks.map((t) => t.id)],
              30,
            ),
          },
        },
        item.id,
      );

      audit(clientId, ctx.actor, `radar.exhibition.${input.phase}`);
      return { opportunity: savedOpp, generatedTasks };
    }

    case "save_watch": {
      const input = parseOrThrow(saveWatchPayloadSchema, payload);
      const isPaidSource = input.sourceMode !== "public_url";

      if (input.sourceMode === "public_url" && input.urls.length === 0) {
        throw new Problem(
          "Provide at least one public URL to monitor in Public URL mode.",
          400,
        );
      }
      if (isPaidSource && !input.query.trim()) {
        throw new Problem(
          "Provide a search query for web provider monitoring.",
          400,
        );
      }
      if ((input.paidAuthorized || input.useAiExtraction) && ctx.role !== "admin") {
        throw new Problem(
          "Only an administrator can authorize paid scheduled monitoring or AI extraction.",
          403,
        );
      }

      const existing = input.watchId
        ? getWatchOrThrow(clientId, input.watchId)
        : undefined;
      const prev = existing ? normalizeWatchData(existing) : null;

      // Enforce strict admin authorization boundary: managers can never keep or escalate paid auth
      const paidAuthorized =
        ctx.role === "admin" && isPaidSource ? input.paidAuthorized : false;
      const authorizedBy = paidAuthorized ? "admin" : "";
      const useAiExtraction =
        ctx.role === "admin" && paidAuthorized ? input.useAiExtraction : false;

      const nextDue = input.active
        ? new Date(Date.now() + input.cadenceHours * 3_600_000).toISOString()
        : "";

      const data: RadarWatchData = {
        category: input.category,
        query: input.query,
        sourceMode: input.sourceMode,
        urls: input.urls.map(normalizeUrl).filter(Boolean),
        includeDomains: input.includeDomains,
        country: input.country,
        region: input.region,
        cadenceHours: input.cadenceHours,
        maxResults: input.maxResults,
        paidAuthorized,
        authorizedBy,
        useAiExtraction,
        lastRunAt: prev?.lastRunAt || "",
        lastStatus: prev?.lastStatus || "idle",
        lastMessage: prev?.lastMessage || "",
        lastFoundCount: prev?.lastFoundCount || 0,
        totalFoundCount: prev?.totalFoundCount || 0,
        runCount: prev?.runCount || 0,
      };

      const saved = put(
        clientId,
        {
          kind: "radar-watch",
          title: input.title,
          status: input.active ? "active" : "paused",
          due: nextDue,
          targetId: existing?.targetId || "",
          data,
        },
        existing?.id,
      );

      audit(clientId, ctx.actor, existing ? "radar.watch.update" : "radar.watch.create");
      return { watch: saved };
    }

    case "toggle_watch": {
      const input = parseOrThrow(toggleWatchPayloadSchema, payload);
      const watch = getWatchOrThrow(clientId, input.watchId);
      const d = normalizeWatchData(watch);
      if (d.sourceMode !== "public_url" && input.active && ctx.role !== "admin" && d.paidAuthorized) {
        throw new Problem(
          "Only an administrator can activate paid scheduled radar monitors.",
          403,
        );
      }
      const nextDue = input.active
        ? new Date(Date.now() + d.cadenceHours * 3_600_000).toISOString()
        : "";
      const saved = put(
        clientId,
        {
          kind: "radar-watch",
          title: watch.title,
          status: input.active ? "active" : "paused",
          due: nextDue,
          targetId: watch.targetId,
          data: d,
        },
        watch.id,
      );
      audit(clientId, ctx.actor, input.active ? "radar.watch.resume" : "radar.watch.pause");
      return { watch: saved };
    }

    case "delete_watch": {
      const input = parseOrThrow(watchIdPayloadSchema, payload);
      remove(clientId, "radar-watch", input.watchId);
      audit(clientId, ctx.actor, "radar.watch.delete");
      return { deleted: input.watchId };
    }

    case "run_watch": {
      const input = parseOrThrow(watchIdPayloadSchema, payload);
      const watch = getWatchOrThrow(clientId, input.watchId);
      const result = await executeWatchInternal(ctx, watch, "watch");
      audit(clientId, ctx.actor, "radar.watch.run");
      return result;
    }

    case "delete_opportunity": {
      const input = parseOrThrow(deleteOpportunityPayloadSchema, payload);
      remove(clientId, "opportunity", input.opportunityId);
      audit(clientId, ctx.actor, "radar.opportunity.delete");
      return { deleted: input.opportunityId };
    }

    case "save_policy": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator access required to update Radar spend controls.",
          403,
        );
      }
      const input = parseOrThrow(savePolicyPayloadSchema, payload);
      const existing = items(clientId, "budget").find(
        (i) => i.data.section === "radar",
      );
      const now = new Date().toISOString();
      const policyData: RadarSpendPolicy = {
        section: "radar",
        adminOnly: true,
        paused: input.paused,
        dailyCallCap: input.dailyCallCap,
        monthlyCallCap: input.monthlyCallCap,
        dailyUsdCap: Number(input.dailyUsdCap.toFixed(2)),
        monthlyUsdCap: Number(input.monthlyUsdCap.toFixed(2)),
        allowScheduledPaid: input.allowScheduledPaid,
        aiExtractionEnabled: input.aiExtractionEnabled,
        allowedProviders: Array.from(new Set(input.allowedProviders)),
        updatedBy: ctx.actor,
        updatedAt: now,
      };
      const draft: Draft = {
        kind: "budget",
        title: "Radar spend controls",
        status: input.paused ? "paused" : "active",
        due: "",
        targetId: "",
        data: policyData,
      };
      const saved = put(clientId, draft, existing?.id);
      audit(clientId, ctx.actor, "radar.policy.save");
      return {
        item: saved,
        ...buildAdminDiagnostics(clientId),
      };
    }

    case "provider_status": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Administrator access required to view Radar provider & spend diagnostics.",
          403,
        );
      }
      return buildAdminDiagnostics(clientId);
    }

    default:
      throw new Problem(`Unknown radar action: ${action}`, 400);
  }
}

/**
 * Scheduled per-minute radar tick (invoked by Core scheduler with actor='system', role='manager').
 * Incurs ZERO cost by default: only active watches that are due run, and paid providers only run
 * when BOTH the client's admin spend policy allows scheduled paid runs AND the watch was explicitly
 * authorized by an administrator.
 */
export async function tick(ctx: Context): Promise<void> {
  const clientId = ctx.campaign.id;
  const nowMs = Date.now();
  const dueWatches = items(clientId, "radar-watch").filter((w) => {
    if (w.status !== "active") return false;
    if (!w.due) return true;
    const dueMs = Date.parse(w.due);
    return Number.isNaN(dueMs) || dueMs <= nowMs;
  });

  if (dueWatches.length === 0) return;

  for (const watch of dueWatches.slice(0, 2)) {
    try {
      const res = await executeWatchInternal(ctx, watch, "tick");
      if (res.status === "ok") {
        audit(clientId, ctx.actor, "radar.tick.watch");
      }
    } catch {
      // Errors are isolated per watch so one source never blocks other scheduled work
    }
  }
}
