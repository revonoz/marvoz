import { createHash } from "node:crypto";
import { load as loadHtml } from "cheerio";
import { z } from "zod";
import { extractRootDomain, validateB2BDomain } from "../analyzers/resolve";
import { runFreePublicConnector } from "../dataVendors";
import { db } from "../db";
import { runEmailWaterfall } from "../emailWaterfall";
import { publicFetch } from "../publicWeb";
import {
  campaignDisplayName,
  matchesExclusion,
  newTarget,
  qualified,
  sourceDomain,
  targetFromDormantLead,
  type Campaign,
  type Target,
} from "../sales/campaign";
import { metered, policy, usage } from "../sales/meter";
import {
  parseDelimitedRows,
  parseDormantLeadsCsv,
  type DormantLead,
} from "../sales/onboarding";
import { publishedDate, publicUrl } from "../sales/research";
import {
  createResearchTable,
  getResearchTable,
  listResearchTables,
  updateResearchTable,
} from "../sales/researchStore";
import { googleProfiles } from "../serpApi";
import { keyStatus, providerKey } from "../vault";
import { requestSearch } from "../webSearch";
import { knowledgeFor } from "./knowledge";
import type { Context, Item } from "./model";
import { computeApprovalSnapshot } from "./portal";
import { Problem, audit, items, put, remove, updateCampaign } from "./store";

// ---------------------------------------------------------------------------
// Public Types & Constants (safe for `import type` in client components)
// ---------------------------------------------------------------------------

export const SIGNAL_CATEGORIES = [
  "hiring",
  "funding",
  "expansion",
  "leadership",
  "product",
  "tech_stack",
  "rfp_tender",
  "dormant_recovery",
  "staleness",
  "market",
] as const;
export type SignalCategory = (typeof SIGNAL_CATEGORIES)[number];

export const COMMITTEE_ROLES = [
  "economic_buyer",
  "champion",
  "technical_evaluator",
  "executive_sponsor",
  "procurement",
  "influencer",
] as const;
export type CommitteeRole = (typeof COMMITTEE_ROLES)[number];

export const SENIORITY_LEVELS = [
  "c_level",
  "vp",
  "director",
  "manager",
  "ic",
  "unknown",
] as const;
export type SeniorityLevel = (typeof SENIORITY_LEVELS)[number];

export type ScoreConfig = {
  version: number;
  weights: {
    icpFit: number;
    signals: number;
    committee: number;
    momentum: number;
    knowledge: number;
    lookalike: number;
  };
  recencyHalfLifeDays: number;
  staleAfterDays: number;
  historicalMaxImpact: number;
  minAlertScore: number;
  categoryWeights: Record<SignalCategory, number>;
  updatedBy: string;
  updatedAt: string;
};

export type HistoricalModelSummary = {
  positiveCount: number;
  negativeCount: number;
  active: boolean;
  topPositiveTerms: Array<{ term: string; lift: number }>;
  topNegativeTerms: Array<{ term: string; lift: number }>;
};

export type DiscoverStatusSnapshot = {
  role: "admin" | "manager";
  providers: {
    exa: { configured: boolean; status: string };
    serpapi: { configured: boolean; status: string };
    emailWaterfall: { configured: boolean; providers: string[] };
  };
  budget:
    | {
        visible: true;
        exaRemainingMonth: number;
        serpapiRemainingMonth: number;
        maxCost: number;
      }
    | { visible: false };
  researchTables: Array<{ id: string; name: string; rowCount: number }>;
  scoreConfig: ScoreConfig;
  historicalModel: HistoricalModelSummary;
};

export const DEFAULT_CATEGORY_WEIGHTS: Record<SignalCategory, number> = {
  hiring: 1.2,
  funding: 1.35,
  expansion: 1.25,
  leadership: 1.15,
  product: 1.0,
  tech_stack: 0.9,
  rfp_tender: 1.45,
  dormant_recovery: 1.15,
  staleness: 0.15,
  market: 0.8,
};

export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  version: 1,
  weights: {
    icpFit: 30,
    signals: 25,
    committee: 15,
    momentum: 10,
    knowledge: 10,
    lookalike: 10,
  },
  recencyHalfLifeDays: 30,
  staleAfterDays: 21,
  historicalMaxImpact: 15,
  minAlertScore: 70,
  categoryWeights: { ...DEFAULT_CATEGORY_WEIGHTS },
  updatedBy: "",
  updatedAt: "",
};

const MAX_CANDIDATES_PER_SEARCH = 25;
const MAX_TICK_MONITORS = 3;
const MAX_TICK_SCORE_REFRESH = 5;
const SCORE_REFRESH_AGE_MS = 24 * 60 * 60 * 1000;

const STOP_WORDS: Record<string, true> = {
  the: true,
  and: true,
  for: true,
  with: true,
  from: true,
  that: true,
  this: true,
  have: true,
  will: true,
  your: true,
  our: true,
  are: true,
  was: true,
  were: true,
  been: true,
  being: true,
  into: true,
  about: true,
  over: true,
  under: true,
  their: true,
  they: true,
  them: true,
  more: true,
  most: true,
  some: true,
  such: true,
  only: true,
  also: true,
  than: true,
  then: true,
  when: true,
  where: true,
  which: true,
  while: true,
  what: true,
  who: true,
  how: true,
  all: true,
  any: true,
  can: true,
  not: true,
  but: true,
  out: true,
  new: true,
  use: true,
  using: true,
  used: true,
  company: true,
  companies: true,
  business: true,
  solutions: true,
  services: true,
  inc: true,
  ltd: true,
  llc: true,
  pvt: true,
  private: true,
  limited: true,
  corp: true,
  group: true,
  global: true,
  official: true,
  website: true,
  home: true,
  page: true,
  https: true,
  http: true,
  www: true,
  com: true,
};

const DIRECTORY_OR_JUNK_DOMAINS: Record<string, true> = {
  "g2.com": true,
  "capterra.com": true,
  "clutch.co": true,
  "goodfirms.co": true,
  "trustpilot.com": true,
  "trustradius.com": true,
  "crunchbase.com": true,
  "pitchbook.com": true,
  "zoominfo.com": true,
  "apollo.io": true,
  "dnb.com": true,
  "owler.com": true,
  "tracxn.com": true,
  "zaubacorp.com": true,
  "tofler.in": true,
  "glassdoor.com": true,
  "ambitionbox.com": true,
  "indeed.com": true,
  "naukri.com": true,
  "indiamart.com": true,
  "justdial.com": true,
  "thomasnet.com": true,
  "bloomberg.com": true,
  "reuters.com": true,
  "techcrunch.com": true,
  "forbes.com": true,
  "businesswire.com": true,
  "prnewswire.com": true,
  "globenewswire.com": true,
  "economictimes.indiatimes.com": true,
  "livemint.com": true,
  "moneycontrol.com": true,
  "github.com": true,
  "news.ycombinator.com": true,
  "amazon.com": true,
  "google.com": true,
  "apple.com": true,
  "microsoft.com": true,
};

const HARD_SECRET_PATTERNS: RegExp[] = [
  /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{25,}|gho_[A-Za-z0-9]{25,}|AIza[0-9A-Za-z\-_]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /(?:^|[\s,{;"'])(?:api[_-]?key|api[_-]?secret|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|password|passwd|secret[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9._/+~-]{12,}["']?/i,
];

// ---------------------------------------------------------------------------
// Helpers: Sanitization, Secrets, Normalization, Tokenization
// ---------------------------------------------------------------------------

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function cleanText(input: unknown, maxLen = 500): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(input: unknown, maxLen = 2400): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maxLen);
}

function containsSecret(text: string): boolean {
  if (!text) return false;
  return HARD_SECRET_PATTERNS.some((rx) => rx.test(text));
}

function assertNoSecrets(...fields: Array<string | string[] | undefined>): void {
  for (const field of fields) {
    if (!field) continue;
    const list = Array.isArray(field) ? field : [field];
    for (const val of list) {
      if (containsSecret(val)) {
        throw new Problem(
          "Secrets, API keys, tokens, or passwords cannot be stored in discovery items.",
          400,
        );
      }
    }
  }
}

function normalizeWebsiteUrl(raw: string): { url: string; domain: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;
  const parsed = publicUrl(withProto);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const root = extractRootDomain(host);
  if (!root || !root.includes(".")) return null;
  return {
    url: `https://${host}`,
    domain: root,
  };
}

function normalizeCitationUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const parsed = publicUrl(trimmed);
  if (!parsed) return "";
  return parsed.href.slice(0, 600);
}

function companyNameFromDomain(domain: string): string {
  const base = domain.split(".")[0] || domain;
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ")
    .slice(0, 120);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        !Object.prototype.hasOwnProperty.call(STOP_WORDS, w) &&
        !/^\d+$/.test(w),
    );
}

function uniqueTokens(text: string): string[] {
  return Array.from(new Set(tokenize(text)));
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asNumber(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asBoolean(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

function parseInput<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(
      `Invalid input: ${path}${issue?.message || "check submitted fields."}`,
      400,
    );
  }
  return parsed.data;
}

function assertStaff(ctx: Context): void {
  if (!ctx?.campaign?.id) {
    throw new Problem("Client campaign context is required.", 400);
  }
  if (ctx.role !== "admin" && ctx.role !== "manager") {
    throw new Problem("Staff access required.", 403);
  }
}

function assertAdmin(ctx: Context, message: string): void {
  assertStaff(ctx);
  if (ctx.role !== "admin") {
    throw new Problem(message, 403);
  }
}

// ---------------------------------------------------------------------------
// Provider Budget & Allowance Guard (never exposes secrets)
// ---------------------------------------------------------------------------

function remainingMonthlyAllowance(provider: "exa" | "serpapi"): number {
  const p = policy();
  const limit = p[provider].month;
  if (limit <= 0 || p[provider].scan <= 0) return 0;
  const rows = usage();
  const used = rows
    .filter(
      (r) =>
        r.provider === provider &&
        r.status !== "cached" &&
        r.status !== "limited",
    )
    .reduce((sum, r) => sum + Number(r.calls || 0), 0);
  return Math.max(0, limit - used);
}

function canCallPaidProvider(provider: "exa" | "serpapi"): boolean {
  if (!providerKey(provider)) return false;
  return remainingMonthlyAllowance(provider) > 0;
}

async function exaFindSimilar(
  key: string,
  seedUrl: string,
  excludeDomain: string,
  limit: number,
): Promise<Array<{ url: string; title: string; description: string }>> {
  const payload = {
    url: seedUrl,
    numResults: Math.min(Math.max(limit, 1), 15),
    excludeDomains: excludeDomain ? [excludeDomain] : undefined,
    contents: { highlights: true },
  };
  return metered("exa", "findSimilar|" + JSON.stringify(payload), async () => {
    const res = await fetch("https://api.exa.ai/findSimilar", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify(payload),
    }).catch(() => {
      throw new Error("Search provider timed out or could not connect.");
    });
    if (!res.ok) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? "Search provider rejected credentials."
          : res.status === 402 || res.status === 429
            ? "Search provider credit or rate limit reached."
            : "Search provider unavailable.",
      );
    }
    const data = (await res.json().catch(() => null)) as {
      results?: Array<{
        url?: unknown;
        title?: unknown;
        highlights?: unknown;
      }>;
    } | null;
    const rows = Array.isArray(data?.results) ? data.results : [];
    const hits: Array<{ url: string; title: string; description: string }> = [];
    const seen = new Set<string>();
    for (const item of rows) {
      if (typeof item?.url !== "string") continue;
      const u = publicUrl(item.url);
      if (!u || seen.has(u.href)) continue;
      seen.add(u.href);
      const desc = Array.isArray(item.highlights)
        ? item.highlights.filter((x): x is string => typeof x === "string").join(" ")
        : "";
      hits.push({
        url: u.href,
        title: typeof item.title === "string" ? cleanText(item.title, 200) : u.hostname,
        description: cleanText(desc, 500),
      });
    }
    return hits;
  });
}

// ---------------------------------------------------------------------------
// ICP Context & Score Config Helpers
// ---------------------------------------------------------------------------

type IcpCorpus = {
  keywords: string[];
  industries: string[];
  geographies: string[];
  roles: string[];
  disqualifiers: string[];
  knowledgeText: string;
};

function extractIcpCorpus(campaign: Campaign, extraQuery = ""): IcpCorpus {
  const intake = campaign.intake?.answers;
  const industryText = [intake?.icp.targetIndustries, campaign.market]
    .filter(Boolean)
    .join(" ");
  const geoText = [intake?.icp.targetGeographies, campaign.market]
    .filter(Boolean)
    .join(" ");
  const rolesText = [
    campaign.roles,
    intake?.icp.decisionMakers,
    intake?.icp.economicBuyer,
  ]
    .filter(Boolean)
    .join(" ");
  const coreText = [
    extraQuery,
    campaign.offer,
    campaign.market,
    campaign.scope,
    campaign.proof,
    intake?.company.primaryOffer,
    intake?.company.problemSolved,
    intake?.icp.targetIndustries,
    intake?.icp.technicalQualifiers,
    intake?.signals.buyingTriggers,
  ]
    .filter(Boolean)
    .join(" ");

  const knowledgeText = knowledgeFor(campaign.id, coreText.slice(0, 350));

  const disqualifiers = [
    intake?.signals.hardDisqualifiers || "",
    intake?.icp.procurementBlockers || "",
  ]
    .join("\n")
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 4);

  return {
    keywords: uniqueTokens(`${coreText} ${knowledgeText}`).slice(0, 60),
    industries: uniqueTokens(industryText).slice(0, 20),
    geographies: uniqueTokens(geoText).slice(0, 20),
    roles: rolesText
      .split(/[,;\n/|·]+/)
      .map((r) => r.trim())
      .filter((r) => r.length >= 2)
      .slice(0, 15),
    disqualifiers: disqualifiers.slice(0, 15),
    knowledgeText,
  };
}

function loadScoreConfig(clientId: string): { config: ScoreConfig; itemId?: string } {
  const existing = items(clientId, "score_config")[0];
  if (!existing) {
    return { config: { ...DEFAULT_SCORE_CONFIG, categoryWeights: { ...DEFAULT_CATEGORY_WEIGHTS } } };
  }
  const d = existing.data;
  const rawW = (d.weights && typeof d.weights === "object" ? d.weights : {}) as Record<string, unknown>;
  const rawCat = (d.categoryWeights && typeof d.categoryWeights === "object"
    ? d.categoryWeights
    : {}) as Record<string, unknown>;

  const categoryWeights = { ...DEFAULT_CATEGORY_WEIGHTS };
  for (const cat of SIGNAL_CATEGORIES) {
    const val = rawCat[cat];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0 && val <= 3) {
      categoryWeights[cat] = val;
    }
  }

  return {
    itemId: existing.id,
    config: {
      version: Math.max(1, Math.round(asNumber(d.version, 1))),
      weights: {
        icpFit: Math.max(0, Math.min(100, asNumber(rawW.icpFit, DEFAULT_SCORE_CONFIG.weights.icpFit))),
        signals: Math.max(0, Math.min(100, asNumber(rawW.signals, DEFAULT_SCORE_CONFIG.weights.signals))),
        committee: Math.max(0, Math.min(100, asNumber(rawW.committee, DEFAULT_SCORE_CONFIG.weights.committee))),
        momentum: Math.max(0, Math.min(100, asNumber(rawW.momentum, DEFAULT_SCORE_CONFIG.weights.momentum))),
        knowledge: Math.max(0, Math.min(100, asNumber(rawW.knowledge, DEFAULT_SCORE_CONFIG.weights.knowledge))),
        lookalike: Math.max(0, Math.min(100, asNumber(rawW.lookalike, DEFAULT_SCORE_CONFIG.weights.lookalike))),
      },
      recencyHalfLifeDays: Math.max(
        7,
        Math.min(180, Math.round(asNumber(d.recencyHalfLifeDays, DEFAULT_SCORE_CONFIG.recencyHalfLifeDays))),
      ),
      staleAfterDays: Math.max(
        3,
        Math.min(180, Math.round(asNumber(d.staleAfterDays, DEFAULT_SCORE_CONFIG.staleAfterDays))),
      ),
      historicalMaxImpact: Math.max(
        0,
        Math.min(30, Math.round(asNumber(d.historicalMaxImpact, DEFAULT_SCORE_CONFIG.historicalMaxImpact))),
      ),
      minAlertScore: Math.max(
        1,
        Math.min(100, Math.round(asNumber(d.minAlertScore, DEFAULT_SCORE_CONFIG.minAlertScore))),
      ),
      categoryWeights,
      updatedBy: asString(d.updatedBy),
      updatedAt: asString(d.updatedAt || existing.updatedAt),
    },
  };
}

// ---------------------------------------------------------------------------
// Historical Learning Model (strictly from client's real outcomes)
// ---------------------------------------------------------------------------

type TrainedHistoricalModel = {
  summary: HistoricalModelSummary;
  tokenLift: Map<string, number>;
};

function trainHistoricalModel(
  campaign: Campaign,
  allItems: Item[],
): TrainedHistoricalModel {
  const posDocs: string[][] = [];
  const negDocs: string[][] = [];

  const targetById = new Map(campaign.targets.map((t) => [t.id, t]));
  const signalsByTarget = new Map<string, string[]>();
  for (const item of allItems) {
    if (item.kind === "signal" && item.targetId) {
      const list = signalsByTarget.get(item.targetId) ?? [];
      list.push(`${item.title} ${asString(item.data.category)} ${asString(item.data.evidence)}`);
      signalsByTarget.set(item.targetId, list);
    }
  }

  // 1. Deals (strongest ground truth: won vs lost)
  for (const item of allItems) {
    if (item.kind !== "deal") continue;
    const t = item.targetId ? targetById.get(item.targetId) : undefined;
    const sigText = item.targetId ? (signalsByTarget.get(item.targetId) ?? []).join(" ") : "";
    const text = [
      item.title,
      t?.company,
      t?.angle,
      t?.project,
      asString(item.data.source),
      asString(item.data.lossReason),
      sigText,
    ]
      .filter(Boolean)
      .join(" ");
    const tokens = uniqueTokens(text);
    if (!tokens.length) continue;
    if (item.status === "won") {
      posDocs.push(tokens, tokens); // double weight for closed-won
    } else if (item.status === "lost") {
      negDocs.push(tokens, tokens);
    }
  }

  // 2. Campaign targets (Approved/Qualified/Introduced vs Excluded)
  for (const t of campaign.targets) {
    const sigText = (signalsByTarget.get(t.id) ?? []).join(" ");
    const tokens = uniqueTokens(`${t.company} ${t.angle} ${t.project} ${sigText}`);
    if (!tokens.length) continue;
    if (t.review === "Excluded") {
      negDocs.push(tokens);
    } else if (qualified(t) || t.review === "Approved" || Boolean(t.introduced)) {
      posDocs.push(tokens);
    }
  }

  // 3. Onboarding calibration samples
  for (const sample of campaign.intake?.answers.calibration ?? []) {
    const tokens = uniqueTokens(`${sample.company} ${sample.angle} ${sample.reason}`);
    if (!tokens.length) continue;
    if (sample.verdict === "pursue") posDocs.push(tokens);
    else if (sample.verdict === "exclude") negDocs.push(tokens);
  }

  // 4. Reviewed candidates (approved/promoted vs rejected)
  for (const item of allItems) {
    if (item.kind !== "candidate") continue;
    const tokens = uniqueTokens(
      `${item.title} ${asString(item.data.industry)} ${asString(item.data.geography)} ${asString(item.data.evidence)} ${asString(item.data.reviewNote)}`,
    );
    if (!tokens.length) continue;
    if (item.status === "approved" || item.status === "promoted") {
      posDocs.push(tokens);
    } else if (item.status === "rejected") {
      negDocs.push(tokens);
    }
  }

  const posCount = posDocs.length;
  const negCount = negDocs.length;
  const tokenLift = new Map<string, number>();

  if (posCount + negCount < 2) {
    return {
      summary: {
        positiveCount: posCount,
        negativeCount: negCount,
        active: false,
        topPositiveTerms: [],
        topNegativeTerms: [],
      },
      tokenLift,
    };
  }

  const posFreq = new Map<string, number>();
  const negFreq = new Map<string, number>();
  const vocab = new Set<string>();

  for (const doc of posDocs) {
    for (const tok of doc) {
      vocab.add(tok);
      posFreq.set(tok, (posFreq.get(tok) ?? 0) + 1);
    }
  }
  for (const doc of negDocs) {
    for (const tok of doc) {
      vocab.add(tok);
      negFreq.set(tok, (negFreq.get(tok) ?? 0) + 1);
    }
  }

  // Smoothed log-odds lift per token
  for (const tok of vocab) {
    const p = posFreq.get(tok) ?? 0;
    const n = negFreq.get(tok) ?? 0;
    if (p + n < 2 && !(posCount >= 1 && negCount >= 1 && p + n >= 1)) continue;
    const pRate = (p + 0.5) / (posCount + 1);
    const nRate = (n + 0.5) / (negCount + 1);
    const lift = Math.log(pRate / nRate);
    if (Math.abs(lift) >= 0.25) {
      tokenLift.set(tok, Number(lift.toFixed(3)));
    }
  }

  const entries = Array.from(tokenLift.entries()).map(([term, lift]) => ({
    term,
    lift,
  }));
  const topPositiveTerms = entries
    .filter((e) => e.lift > 0)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, 8);
  const topNegativeTerms = entries
    .filter((e) => e.lift < 0)
    .sort((a, b) => a.lift - b.lift)
    .slice(0, 8);

  return {
    summary: {
      positiveCount: posCount,
      negativeCount: negCount,
      active: tokenLift.size > 0,
      topPositiveTerms,
      topNegativeTerms,
    },
    tokenLift,
  };
}

// ---------------------------------------------------------------------------
// Strictly Client-Scoped Research Evidence (never reads unscoped agency data)
// ---------------------------------------------------------------------------

function loadClientResearchRows(clientId: string, domainFilter?: string) {
  const sql = db();
  const rows = domainFilter
    ? (sql
        .prepare(
          `SELECT rr.company, rr.website, rr.domain, rr.meta, rr.cells, rr.updated_at, rt.name AS tableName
           FROM research_rows rr
           JOIN research_tables rt ON rr.table_id = rt.id
           WHERE rt.client_id = ? AND LOWER(rr.domain) = ?
           ORDER BY rr.updated_at DESC
           LIMIT 20`,
        )
        .all(clientId, domainFilter.toLowerCase()) as Array<Record<string, unknown>>)
    : (sql
        .prepare(
          `SELECT rr.company, rr.website, rr.domain, rr.meta, rr.cells, rr.updated_at, rt.name AS tableName
           FROM research_rows rr
           JOIN research_tables rt ON rr.table_id = rt.id
           WHERE rt.client_id = ?
           ORDER BY rr.updated_at DESC
           LIMIT 100`,
        )
        .all(clientId) as Array<Record<string, unknown>>);

  return rows.map((r) => {
    let sourceNote = "";
    let cellSummaries: string[] = [];
    let citations: Array<{ url: string; title: string; quote: string }> = [];
    try {
      const meta = JSON.parse(String(r.meta || "{}")) as Record<string, unknown>;
      sourceNote = cleanText(meta.sourceNote, 300);
    } catch {
      sourceNote = "";
    }
    try {
      const cells = JSON.parse(String(r.cells || "{}")) as Record<
        string,
        Record<string, unknown>
      >;
      for (const cell of Object.values(cells)) {
        if (!cell || typeof cell !== "object") continue;
        const dv = cleanText(cell.displayValue, 220);
        if (dv && cell.status === "done") cellSummaries.push(dv);
        if (Array.isArray(cell.citations)) {
          for (const c of cell.citations.slice(0, 3)) {
            if (!c || typeof c !== "object") continue;
            const cr = c as Record<string, unknown>;
            const cu = normalizeCitationUrl(asString(cr.url));
            if (cu) {
              citations.push({
                url: cu,
                title: cleanText(cr.title, 140),
                quote: cleanText(cr.quote, 260),
              });
            }
          }
        }
      }
    } catch {
      cellSummaries = [];
    }
    return {
      company: cleanText(r.company, 140),
      website: cleanText(r.website, 400),
      domain: cleanText(r.domain, 140).toLowerCase(),
      tableName: cleanText(r.tableName, 120),
      sourceNote,
      cellSummaries: cellSummaries.slice(0, 8),
      citations: citations.slice(0, 8),
      updatedAt:
        typeof r.updated_at === "number"
          ? new Date(r.updated_at).toISOString()
          : new Date().toISOString(),
    };
  });
}

// ---------------------------------------------------------------------------
// Candidate Fit Scoring & Deduplication
// ---------------------------------------------------------------------------

type RawCandidate = {
  company: string;
  url: string;
  domain: string;
  evidence: string;
  source:
    | "exa"
    | "exa_similar"
    | "serpapi"
    | "local_research"
    | "local_dormant"
    | "local_calibration"
    | "manual";
  sourceType: "provider" | "local" | "manual";
  query: string;
  lookalikeOf: string;
  industry: string;
  geography: string;
  citations: Array<{ url: string; title: string; snippet: string }>;
};

function computeCandidateFit(
  raw: RawCandidate,
  icp: IcpCorpus,
  lookalikeTokens: string[],
  queryTokens: string[],
  historical: TrainedHistoricalModel,
): { fitScore: number; matchedTerms: string[] } {
  const hay = uniqueTokens(
    `${raw.company} ${raw.domain} ${raw.industry} ${raw.geography} ${raw.evidence} ${raw.citations.map((c) => `${c.title} ${c.snippet}`).join(" ")}`,
  );
  const haySet = new Set(hay);

  const matchedQuery = queryTokens.filter((t) => haySet.has(t));
  const matchedIcp = icp.keywords.filter((t) => haySet.has(t));
  const matchedLookalike = lookalikeTokens.filter((t) => haySet.has(t));

  let score = 20;
  if (queryTokens.length > 0) {
    score += Math.min(28, Math.round((matchedQuery.length / Math.min(queryTokens.length, 6)) * 28));
  } else {
    score += 10;
  }
  if (icp.keywords.length > 0) {
    score += Math.min(26, Math.round((matchedIcp.length / Math.min(icp.keywords.length, 8)) * 26));
  }
  if (lookalikeTokens.length > 0) {
    score += Math.min(18, Math.round((matchedLookalike.length / Math.min(lookalikeTokens.length, 6)) * 18));
  }
  if (raw.source === "exa_similar") score += 10;
  if (raw.citations.length > 0) score += 5;

  // Hard disqualifier check
  const fullLower = `${raw.company} ${raw.evidence} ${raw.industry}`.toLowerCase();
  for (const dq of icp.disqualifiers) {
    if (dq && fullLower.includes(dq)) {
      score -= 22;
      break;
    }
  }

  // Historical learning lift
  if (historical.summary.active) {
    let liftSum = 0;
    for (const tok of hay) {
      liftSum += historical.tokenLift.get(tok) ?? 0;
    }
    score += Math.max(-12, Math.min(12, Math.round(liftSum * 4)));
  }

  const matchedTerms = Array.from(
    new Set([...matchedQuery, ...matchedLookalike, ...matchedIcp]),
  ).slice(0, 10);

  return {
    fitScore: Math.max(0, Math.min(100, Math.round(score))),
    matchedTerms,
  };
}

function upsertCandidates(
  ctx: Context,
  rawList: RawCandidate[],
  options: {
    includeExcluded: boolean;
    icp: IcpCorpus;
    lookalikeTokens: string[];
    queryTokens: string[];
    historical: TrainedHistoricalModel;
  },
): {
  added: number;
  updated: number;
  skippedExcluded: number;
  skippedDuplicate: number;
  candidates: Item[];
} {
  const clientId = ctx.campaign.id;
  const ownDomain = ctx.campaign.website ? sourceDomain(ctx.campaign.website) : "";
  const targetByDomain = new Map<string, Target>();
  for (const t of ctx.campaign.targets) {
    const dom = sourceDomain(t.source);
    if (dom) targetByDomain.set(dom, t);
  }

  const existingCandidates = items(clientId, "candidate");
  const candidateByDomain = new Map<string, Item>();
  for (const c of existingCandidates) {
    const dom = asString(c.data.domain) || sourceDomain(asString(c.data.url));
    if (dom && !candidateByDomain.has(dom)) {
      candidateByDomain.set(dom, c);
    }
  }

  let added = 0;
  let updated = 0;
  let skippedExcluded = 0;
  let skippedDuplicate = 0;
  const touched: Item[] = [];
  const seenBatchDomains = new Set<string>();

  for (const raw of rawList) {
    const dom = raw.domain.toLowerCase();
    if (!dom || seenBatchDomains.has(dom)) continue;
    if (ownDomain && dom === ownDomain) continue;
    if (Object.prototype.hasOwnProperty.call(DIRECTORY_OR_JUNK_DOMAINS, dom)) {
      continue;
    }
    const b2b = validateB2BDomain(dom);
    if (!b2b.allowed) continue;

    seenBatchDomains.add(dom);

    const excludedMatch = matchesExclusion(
      ctx.campaign.exclusions,
      raw.company,
      raw.url,
    );
    if (excludedMatch && !options.includeExcluded) {
      skippedExcluded++;
      continue;
    }

    const existingTarget = targetByDomain.get(dom);
    const { fitScore, matchedTerms } = computeCandidateFit(
      raw,
      options.icp,
      options.lookalikeTokens,
      options.queryTokens,
      options.historical,
    );

    const existingCand = candidateByDomain.get(dom);
    if (existingCand) {
      // Merge new citations/evidence without clobbering manual review status
      const prevCitations = Array.isArray(existingCand.data.citations)
        ? (existingCand.data.citations as Array<{
            url: string;
            title: string;
            snippet: string;
          }>)
        : [];
      const citeMap = new Map<string, { url: string; title: string; snippet: string }>();
      for (const c of [...prevCitations, ...raw.citations]) {
        if (c?.url && !citeMap.has(c.url)) citeMap.set(c.url, c);
      }
      const prevMatched = asStringArray(existingCand.data.matchedTerms);
      const mergedMatched = Array.from(new Set([...prevMatched, ...matchedTerms])).slice(0, 12);
      const prevFit = asNumber(existingCand.data.fitScore, 0);

      const saved = put(
        clientId,
        {
          kind: "candidate",
          title: existingCand.title || raw.company,
          targetId: existingCand.targetId || (existingTarget ? existingTarget.id : ""),
          status: existingCand.status || "new",
          due: existingCand.due,
          data: {
            ...existingCand.data,
            url: asString(existingCand.data.url) || raw.url,
            domain: dom,
            evidence:
              asString(existingCand.data.evidence) || raw.evidence,
            lookalikeOf: asString(existingCand.data.lookalikeOf) || raw.lookalikeOf,
            industry: asString(existingCand.data.industry) || raw.industry,
            geography: asString(existingCand.data.geography) || raw.geography,
            matchedTerms: mergedMatched,
            fitScore: Math.max(prevFit, fitScore),
            excludedMatch,
            exclusionReason: excludedMatch
              ? "Matches campaign exclusion list."
              : "",
            duplicateOfTargetId: existingTarget ? existingTarget.id : "",
            citations: Array.from(citeMap.values()).slice(0, 10),
          },
        },
        existingCand.id,
      );
      candidateByDomain.set(dom, saved);
      updated++;
      touched.push(saved);
      continue;
    }

    if (existingTarget && raw.sourceType !== "manual") {
      skippedDuplicate++;
      continue;
    }

    const created = put(clientId, {
      kind: "candidate",
      title: cleanText(raw.company, 160) || companyNameFromDomain(dom),
      targetId: existingTarget ? existingTarget.id : "",
      status: existingTarget ? "promoted" : "new",
      data: {
        url: raw.url,
        domain: dom,
        evidence: cleanText(raw.evidence, 800) || `Discovered via ${raw.source}`,
        source: raw.source,
        sourceType: raw.sourceType,
        query: cleanText(raw.query, 240),
        lookalikeOf: cleanText(raw.lookalikeOf, 160),
        matchedTerms,
        industry: cleanText(raw.industry, 120),
        geography: cleanText(raw.geography, 120),
        fitScore,
        excludedMatch,
        exclusionReason: excludedMatch
          ? "Matches campaign exclusion list."
          : "",
        duplicateOfTargetId: existingTarget ? existingTarget.id : "",
        citations: raw.citations.slice(0, 8),
        reviewedBy: "",
        reviewNote: "",
        promotedTargetId: existingTarget ? existingTarget.id : "",
        researchTableId: "",
      },
    });
    candidateByDomain.set(dom, created);
    added++;
    touched.push(created);
  }

  return {
    added,
    updated,
    skippedExcluded,
    skippedDuplicate,
    candidates: touched,
  };
}

// ---------------------------------------------------------------------------
// Buying Committee Helpers
// ---------------------------------------------------------------------------

function classifyCommitteeRole(
  roleTitle: string,
  campaign: Campaign,
): { committeeRole: CommitteeRole; seniority: SeniorityLevel } {
  const r = roleTitle.toLowerCase();
  const econHint = (campaign.intake?.answers.icp.economicBuyer || "").toLowerCase();

  let seniority: SeniorityLevel = "unknown";
  if (/\b(ceo|cfo|cto|coo|cio|cmo|cro|cpo|chief|founder|co-founder|managing director|president|owner)\b/.test(r)) {
    seniority = "c_level";
  } else if (/\b(vp|vice president|svp|evp|head of|general manager)\b/.test(r)) {
    seniority = "vp";
  } else if (/\b(director|principal|lead)\b/.test(r)) {
    seniority = "director";
  } else if (/\b(manager|supervisor|team lead)\b/.test(r)) {
    seniority = "manager";
  } else if (r.length >= 3) {
    seniority = "ic";
  }

  let committeeRole: CommitteeRole = "influencer";
  if (/\b(procurement|purchasing|sourcing|supply chain|buyer|vendor|legal|compliance)\b/.test(r)) {
    committeeRole = "procurement";
  } else if (
    /\b(cfo|ceo|president|managing director|owner|founder|vp finance|finance director)\b/.test(r) ||
    (econHint && r && econHint.includes(r))
  ) {
    committeeRole = seniority === "c_level" ? "economic_buyer" : "executive_sponsor";
  } else if (
    /\b(cto|vp engineering|head of engineering|architect|r&d|technical|embedded|robotics|manufacturing|quality|plant|operations|product)\b/.test(r)
  ) {
    committeeRole =
      seniority === "vp" || seniority === "c_level"
        ? "champion"
        : "technical_evaluator";
  } else if (/\b(vp|head of|director|growth|sales|marketing|strategy|business development)\b/.test(r)) {
    committeeRole = "champion";
  }

  return { committeeRole, seniority };
}

function parseBuyerLine(
  raw: string,
): { name: string; role: string; email: string } | null {
  const clean = cleanText(raw, 260);
  if (!clean || clean.length < 2) return null;
  const emailMatch = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].toLowerCase() : "";
  const withoutEmail = email ? clean.replace(emailMatch![0], "").trim() : clean;
  const parts = withoutEmail
    .split(/\s*[·|,—–-]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const name = parts[0] || (email ? email.split("@")[0] : "");
  const role = parts.slice(1).join(" · ").slice(0, 140);
  if (!name || name.length < 2) return null;
  return { name: name.slice(0, 120), role, email };
}

function parseLinkedInTitle(rawTitle: string): { name: string; role: string } | null {
  const cleaned = cleanText(rawTitle, 200)
    .replace(/\s*\|\s*LinkedIn.*$/i, "")
    .trim();
  if (!cleaned) return null;
  const parts = cleaned.split(/\s*[-–—|]\s*/).filter(Boolean);
  const name = parts[0]?.trim() || "";
  if (!name || name.length < 3 || /\b(jobs|hiring|linkedin|careers)\b/i.test(name)) {
    return null;
  }
  const role = parts[1]?.trim() || "";
  return { name: name.slice(0, 120), role: role.slice(0, 160) };
}

async function scanPublicWebsiteForTeam(
  baseUrl: string,
  domain: string,
): Promise<
  Array<{
    name: string;
    role: string;
    email: string;
    linkedin: string;
    evidenceUrl: string;
    evidence: string;
  }>
> {
  const found: Array<{
    name: string;
    role: string;
    email: string;
    linkedin: string;
    evidenceUrl: string;
    evidence: string;
  }> = [];
  const seenKeys = new Set<string>();
  const origin = new URL(baseUrl).origin;
  const pagesToCheck = [
    origin,
    `${origin}/about`,
    `${origin}/team`,
    `${origin}/leadership`,
    `${origin}/contact`,
  ];

  for (const pageUrl of pagesToCheck) {
    const res = await publicFetch(pageUrl, {
      signal: AbortSignal.timeout(4500),
    }).catch(() => null);
    if (!res?.ok) continue;
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("html")) continue;
    const html = await res.text().catch(() => "");
    if (!html) continue;

    const $ = loadHtml(html);

    // LinkedIn person profiles linked directly on official site
    $('a[href*="linkedin.com/in/"]').each((_, el) => {
      const href = normalizeCitationUrl($(el).attr("href") || "");
      if (!href || seenKeys.has(href)) return;
      const nearby = cleanText($(el).closest("div,li,section,article").text(), 220);
      const anchor = cleanText($(el).text(), 100);
      const candidateText = anchor && !/linkedin/i.test(anchor) ? anchor : nearby;
      const parsed = parseBuyerLine(candidateText);
      const name = parsed?.name || href.split("/in/")[1]?.replace(/[-_/]+/g, " ").trim() || "";
      if (!name || name.length < 3) return;
      seenKeys.add(href);
      found.push({
        name: name.slice(0, 120),
        role: parsed?.role || "Leadership / Team",
        email: "",
        linkedin: href,
        evidenceUrl: res.url || pageUrl,
        evidence: cleanText(nearby || `Linked on ${pageUrl}`, 260),
      });
    });

    // Corporate mailto emails on official site
    $('a[href^="mailto:"]').each((_, el) => {
      const rawMail = ($(el).attr("href") || "")
        .replace(/^mailto:/i, "")
        .split("?")[0]
        .trim()
        .toLowerCase();
      if (
        !rawMail ||
        !rawMail.includes("@") ||
        !rawMail.endsWith(`@${domain}`) ||
        seenKeys.has(rawMail)
      ) {
        return;
      }
      const localPart = rawMail.split("@")[0] || "";
      if (/^(info|support|help|noreply|no-reply|privacy|legal|abuse|admin)$/.test(localPart)) {
        return;
      }
      seenKeys.add(rawMail);
      const label = cleanText($(el).closest("div,li,p,section").text(), 180);
      const name = localPart
        .split(/[._-]+/)
        .filter(Boolean)
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
        .join(" ");
      found.push({
        name: name.slice(0, 120) || localPart,
        role: /^(sales|hello|contact|partnerships|bd)$/i.test(localPart)
          ? "Commercial / Partnerships Inbox"
          : "Published Corporate Contact",
        email: rawMail,
        linkedin: "",
        evidenceUrl: res.url || pageUrl,
        evidence: label || `Published on ${pageUrl}`,
      });
    });

    if (found.length >= 8) break;
  }

  return found.slice(0, 10);
}

// ---------------------------------------------------------------------------
// Buying Signal Collection & Deduplication
// ---------------------------------------------------------------------------

function inferSignalCategory(text: string): SignalCategory {
  const lower = text.toLowerCase();
  if (/\b(rfp|rfq|tender|procurement|bid|solicitation)\b/.test(lower)) return "rfp_tender";
  if (/\b(hiring|open roles?|job|careers?|greenhouse|lever|vacanc|recruit)\b/.test(lower)) return "hiring";
  if (/\b(raised|funding|series [a-e]|seed round|investment|valuation|acquired|acquisition)\b/.test(lower)) return "funding";
  if (/\b(new plant|new factory|new office|expansion|expanding|facility|entered .* market)\b/.test(lower)) return "expansion";
  if (/\b(appointed|joins as|named vp|named chief|promoted to|new cto|new ceo|new head of|leadership)\b/.test(lower)) return "leadership";
  if (/\b(launch|launched|unveil|new product|release|patent|iso\s*\d|certification)\b/.test(lower)) return "product";
  if (/\b(salesforce|hubspot|greenhouse|aws|azure|shopify|sap|oracle|stack|mx ready|dmarc)\b/.test(lower)) return "tech_stack";
  return "market";
}

function inferSignalSeverity(category: SignalCategory, text: string): "high" | "medium" | "low" {
  if (category === "rfp_tender" || category === "funding" || category === "expansion") {
    return "high";
  }
  if (category === "hiring" || category === "leadership" || category === "dormant_recovery") {
    return /\b(vp|director|head|chief|1[0-9]|[2-9][0-9]|urgent|confirmed)\b/i.test(text)
      ? "high"
      : "medium";
  }
  if (category === "staleness") return "medium";
  return "low";
}

type SignalCandidate = {
  targetId: string;
  title: string;
  url: string;
  evidence: string;
  observedAt: string;
  category: SignalCategory;
  severity: "high" | "medium" | "low";
  source: string;
  monitorId?: string;
};

function saveUniqueSignals(
  clientId: string,
  incoming: SignalCandidate[],
  alertOnNew = true,
): { created: Item[]; skipped: number } {
  const existing = items(clientId, "signal");
  const seenKeys = new Set<string>();
  for (const s of existing) {
    const dk = asString(s.data.dedupeKey);
    if (dk) seenKeys.add(dk);
    const fallbackKey = sha256(
      `${s.targetId}|${asString(s.data.category)}|${asString(s.data.url).toLowerCase()}|${s.title.toLowerCase()}`,
    );
    seenKeys.add(fallbackKey);
  }

  const created: Item[] = [];
  let skipped = 0;

  for (const sig of incoming) {
    const cleanTitle = cleanText(sig.title, 200);
    const cleanEvidence = cleanText(sig.evidence, 900);
    if (!cleanTitle || !cleanEvidence) continue;
    if (containsSecret(cleanTitle) || containsSecret(cleanEvidence)) continue;

    const cleanUrl = normalizeCitationUrl(sig.url);
    const dedupeKey = sha256(
      `${sig.targetId}|${sig.category}|${cleanUrl.toLowerCase()}|${cleanTitle.toLowerCase()}`,
    );
    if (seenKeys.has(dedupeKey)) {
      skipped++;
      continue;
    }
    seenKeys.add(dedupeKey);

    const status =
      alertOnNew && (sig.severity === "high" || sig.severity === "medium")
        ? "alert"
        : "acknowledged";

    const saved = put(clientId, {
      kind: "signal",
      targetId: sig.targetId,
      title: cleanTitle,
      status,
      data: {
        url: cleanUrl,
        evidence: cleanEvidence,
        observedAt: sig.observedAt || new Date().toISOString(),
        category: sig.category,
        severity: sig.severity,
        source: sig.source,
        dedupeKey,
        monitorId: sig.monitorId || "",
        acknowledgedBy: "",
      },
    });
    created.push(saved);
  }

  return { created, skipped };
}

async function collectSignalsForTarget(params: {
  ctx: Context;
  target: Target;
  keywords: string[];
  categories?: SignalCategory[];
  checkPublicWeb: boolean;
  allowPaid: boolean;
  monitorId?: string;
}): Promise<{ signals: SignalCandidate[]; sourcesChecked: string[]; paidUsed: boolean }> {
  const { ctx, target, keywords, checkPublicWeb, allowPaid, monitorId } = params;
  const domain = sourceDomain(target.source);
  const nowIso = new Date().toISOString();
  const collected: SignalCandidate[] = [];
  const sourcesChecked: string[] = [];
  let paidUsed = false;

  // 1. Strictly client-scoped local research evidence ($0)
  if (domain) {
    const rRows = loadClientResearchRows(ctx.campaign.id, domain);
    if (rRows.length > 0) {
      sourcesChecked.push("local_research");
      for (const rr of rRows.slice(0, 2)) {
        for (const c of rr.citations.slice(0, 3)) {
          const text = `${c.title} ${c.quote}`;
          const category = inferSignalCategory(text);
          if (params.categories?.length && !params.categories.includes(category)) continue;
          collected.push({
            targetId: target.id,
            title: c.title || `Research finding (${rr.tableName})`,
            url: c.url,
            evidence: c.quote || rr.cellSummaries.join(" · "),
            observedAt: rr.updatedAt,
            category,
            severity: inferSignalSeverity(category, text),
            source: "local_research",
            monitorId,
          });
        }
      }
    }
  }

  // Local follow-up / staleness check ($0)
  if (target.followUp && /^\d{4}-\d{2}-\d{2}$/.test(target.followUp)) {
    const dueMs = Date.parse(`${target.followUp}T23:59:59.000Z`);
    if (Number.isFinite(dueMs) && dueMs < Date.now() && !target.introduced && target.review !== "Excluded") {
      if (!params.categories?.length || params.categories.includes("staleness")) {
        collected.push({
          targetId: target.id,
          title: `Follow-up overdue for ${target.company} (${target.followUp})`,
          url: target.source,
          evidence: `Scheduled follow-up date ${target.followUp} passed. Next step: ${target.next || "review account"}.`,
          observedAt: nowIso,
          category: "staleness",
          severity: "medium",
          source: "scheduler",
          monitorId,
        });
      }
    }
  }

  // 2. Zero-cost public connectors ($0): Greenhouse/Lever ATS, GitHub/HN, DNS/Stack
  if (checkPublicWeb && domain) {
    const wantHiring = !params.categories?.length || params.categories.includes("hiring");
    const wantPublic =
      !params.categories?.length ||
      params.categories.includes("product") ||
      params.categories.includes("market");
    const wantTech = !params.categories?.length || params.categories.includes("tech_stack");

    if (wantHiring) {
      sourcesChecked.push("free_ats_jobs");
      const ats = await runFreePublicConnector({
        connectorId: "free_ats_jobs",
        company: target.company,
        domain,
        website: target.source,
        roleHint: keywords.join(" ") || ctx.campaign.roles,
        outputFields: [],
      }).catch(() => null);
      if (ats && typeof ats.value === "number" && ats.value > 0) {
        const cite = ats.citations[0];
        collected.push({
          targetId: target.id,
          title: `${ats.value} active open role(s) at ${target.company}`,
          url: cite?.url || asString(ats.fields.careers_url) || target.source,
          evidence: ats.displayValue,
          observedAt: nowIso,
          category: "hiring",
          severity: ats.value >= 5 ? "high" : "medium",
          source: "free_ats_jobs",
          monitorId,
        });
      }
    }

    if (wantPublic) {
      sourcesChecked.push("free_public_signals");
      const pub = await runFreePublicConnector({
        connectorId: "free_public_signals",
        company: target.company,
        domain,
        website: target.source,
        outputFields: [],
      }).catch(() => null);
      if (pub && pub.citations.length > 0) {
        for (const cite of pub.citations.slice(0, 2)) {
          const cat = inferSignalCategory(`${cite.title} ${cite.quote}`);
          collected.push({
            targetId: target.id,
            title: cite.title,
            url: cite.url,
            evidence: cite.quote,
            observedAt: nowIso,
            category: cat,
            severity: "low",
            source: "free_public_signals",
            monitorId,
          });
        }
      }
    }

    if (wantTech) {
      sourcesChecked.push("free_dns_deliverability");
      const dnsInfo = await runFreePublicConnector({
        connectorId: "free_dns_deliverability",
        company: target.company,
        domain,
        website: target.source,
        outputFields: [],
      }).catch(() => null);
      if (dnsInfo && dnsInfo.displayValue) {
        const stack = asString(dnsInfo.fields.detected_stack);
        if (stack) {
          collected.push({
            targetId: target.id,
            title: `Tech & mail infrastructure detected for ${target.company}`,
            url: target.source,
            evidence: `${dnsInfo.displayValue}. Stack: ${stack}`,
            observedAt: nowIso,
            category: "tech_stack",
            severity: "low",
            source: "free_dns_deliverability",
            monitorId,
          });
        }
      }
    }
  }

  // 3. Paid web signal providers (ONLY when explicitly authorized!)
  if (allowPaid) {
    const triggerTerms =
      keywords.length > 0
        ? keywords.slice(0, 4).join(" OR ")
        : "hiring OR funding OR expansion OR launch OR partnership OR RFP";
    const query = `"${target.company}" ${domain ? `OR "${domain}"` : ""} (${triggerTerms})`;

    if (canCallPaidProvider("exa")) {
      const key = providerKey("exa");
      sourcesChecked.push("exa");
      paidUsed = true;
      const hits = await requestSearch(key, query, 6).catch(() => []);
      for (const hit of hits.slice(0, 5)) {
        const text = `${hit.title} ${hit.description}`;
        if (
          !text.toLowerCase().includes(target.company.toLowerCase().split(" ")[0] || "") &&
          (!domain || !hit.url.toLowerCase().includes(domain))
        ) {
          continue;
        }
        const category = inferSignalCategory(text);
        if (params.categories?.length && !params.categories.includes(category)) continue;
        const pub = publishedDate(hit.description, nowIso);
        collected.push({
          targetId: target.id,
          title: hit.title,
          url: hit.url,
          evidence: hit.description || hit.title,
          observedAt: pub ? `${pub}T00:00:00.000Z` : nowIso,
          category,
          severity: inferSignalSeverity(category, text),
          source: "exa",
          monitorId,
        });
      }
    } else if (canCallPaidProvider("serpapi")) {
      const key = providerKey("serpapi");
      sourcesChecked.push("serpapi");
      paidUsed = true;
      const hits = await googleProfiles(key, query).catch(() => []);
      for (const hit of hits.slice(0, 5)) {
        const text = `${hit.title} ${hit.description}`;
        const category = inferSignalCategory(text);
        if (params.categories?.length && !params.categories.includes(category)) continue;
        const pub = publishedDate(hit.date || hit.description, hit.checked || nowIso);
        collected.push({
          targetId: target.id,
          title: hit.title,
          url: hit.url,
          evidence: hit.description || hit.title,
          observedAt: pub ? `${pub}T00:00:00.000Z` : nowIso,
          category,
          severity: inferSignalSeverity(category, text),
          source: "serpapi",
          monitorId,
        });
      }
    }
  }

  return { signals: collected, sourcesChecked, paidUsed };
}

// ---------------------------------------------------------------------------
// Explainable Configurable Scoring Engine with Recency & Historical Learning
// ---------------------------------------------------------------------------

function scoreTargetOrCandidate(params: {
  campaign: Campaign;
  allItems: Item[];
  targetId: string;
  config: ScoreConfig;
  historical: TrainedHistoricalModel;
  nowMs?: number;
}): Item {
  const { campaign, allItems, targetId, config, historical } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const target = campaign.targets.find((t) => t.id === targetId);
  const candItem = !target
    ? allItems.find((i) => i.kind === "candidate" && i.id === targetId)
    : undefined;

  if (!target && !candItem) {
    throw new Problem("Target or candidate not found for this client.", 404);
  }

  const company = target ? target.company : candItem!.title;
  const website = target ? target.source : asString(candItem!.data.url);
  const domain = sourceDomain(website);
  const angle = target ? target.angle : asString(candItem!.data.evidence);

  const icp = extractIcpCorpus(campaign, `${company} ${angle}`);
  const targetSignals = allItems.filter(
    (i) => i.kind === "signal" && i.targetId === targetId && i.status !== "dismissed",
  );
  const targetContacts = allItems.filter(
    (i) => i.kind === "contact" && i.targetId === targetId && i.status !== "archived",
  );
  const targetDeals = allItems.filter(
    (i) => i.kind === "deal" && i.targetId === targetId,
  );
  const targetMeetings = allItems.filter(
    (i) => i.kind === "meeting" && i.targetId === targetId && i.status !== "cancelled",
  );
  const approvedKnowledge = allItems.filter(
    (i) => (i.kind === "knowledge" || i.kind === "passport") && i.status === "approved",
  );

  const clientResearchCorpus = domain
    ? loadClientResearchRows(campaign.id, domain)
        .slice(0, 2)
        .map((r) => `${r.sourceNote} ${r.cellSummaries.join(" ")}`)
        .join(" ")
    : "";
  const subjectCorpus = [
    company,
    domain,
    angle,
    target?.project || "",
    target?.projectEvidence || "",
    target?.buyer || "",
    clientResearchCorpus,
    ...targetSignals.map((s) => `${s.title} ${asString(s.data.evidence)} ${asString(s.data.category)}`),
    ...targetContacts.map((c) => `${c.title} ${asString(c.data.role)}`),
  ]
    .filter(Boolean)
    .join(" ");

  const subjectTokens = uniqueTokens(subjectCorpus);
  const subjectSet = new Set(subjectTokens);

  const totalWeight = Math.max(
    1,
    config.weights.icpFit +
      config.weights.signals +
      config.weights.committee +
      config.weights.momentum +
      config.weights.knowledge +
      config.weights.lookalike,
  );
  const scale = (rawFraction: number, weight: number) =>
    Math.max(0, Math.min(1, rawFraction)) * ((weight / totalWeight) * 100);

  const reasons: string[] = [];

  // 1. ICP Fit
  const matchedIcp = icp.keywords.filter((k) => subjectSet.has(k));
  const icpRatio =
    icp.keywords.length > 0
      ? Math.min(1, matchedIcp.length / Math.min(icp.keywords.length, 8))
      : 0.5;
  let icpPoints = scale(icpRatio, config.weights.icpFit);
  const subjectLower = subjectCorpus.toLowerCase();
  const hitDisqualifier = icp.disqualifiers.find((dq) => dq && subjectLower.includes(dq));
  const isExcluded =
    (target && target.review === "Excluded") ||
    matchesExclusion(campaign.exclusions, company, website);

  if (isExcluded) {
    icpPoints = 0;
    reasons.push("Excluded: matches client exclusion list or marked Excluded.");
  } else if (hitDisqualifier) {
    icpPoints = Math.max(0, icpPoints * 0.35);
    reasons.push(`ICP risk: matches hard disqualifier ("${hitDisqualifier}").`);
  } else if (matchedIcp.length > 0) {
    reasons.push(
      `ICP fit (+${Math.round(icpPoints)}): matches ${matchedIcp.slice(0, 5).join(", ")}.`,
    );
  } else {
    reasons.push(`ICP fit (+${Math.round(icpPoints)}): limited ICP keyword overlap yet.`);
  }

  // 2. Buying Signals + Exponential Recency Decay
  let weightedSignalSum = 0;
  let freshestMs = 0;
  let recencySum = 0;
  const freshCategories: string[] = [];

  for (const sig of targetSignals) {
    const obsStr = asString(sig.data.observedAt) || sig.createdAt;
    const obsMs = Date.parse(obsStr);
    const ageDays = Number.isFinite(obsMs)
      ? Math.max(0, (nowMs - obsMs) / 86_400_000)
      : config.recencyHalfLifeDays;
    if (Number.isFinite(obsMs) && obsMs > freshestMs) freshestMs = obsMs;

    const decay = Math.pow(0.5, ageDays / config.recencyHalfLifeDays);
    const catRaw = asString(sig.data.category) as SignalCategory;
    const catWeight = config.categoryWeights[catRaw] ?? 0.8;
    const sevBoost =
      asString(sig.data.severity) === "high"
        ? 1.3
        : asString(sig.data.severity) === "medium"
          ? 1.0
          : 0.65;

    weightedSignalSum += decay * catWeight * sevBoost;
    recencySum += decay;
    if (ageDays <= config.staleAfterDays && catRaw && catRaw !== "staleness") {
      freshCategories.push(catRaw);
    }
  }

  const avgRecency =
    targetSignals.length > 0 ? Number((recencySum / targetSignals.length).toFixed(2)) : 0;
  const signalFraction = Math.min(1, weightedSignalSum / 3.2);
  const signalPoints = scale(signalFraction, config.weights.signals);

  if (targetSignals.length > 0) {
    const uniqueCats = Array.from(new Set(freshCategories)).slice(0, 4);
    reasons.push(
      `Buying signals (+${Math.round(signalPoints)}): ${targetSignals.length} signal(s), avg recency ${Math.round(avgRecency * 100)}% (half-life ${config.recencyHalfLifeDays}d)${uniqueCats.length ? ` — ${uniqueCats.join(", ")}` : ""}.`,
    );
  } else {
    reasons.push("Buying signals (+0): no cited buying signals logged yet.");
  }

  // 3. Buying Committee Coverage
  const committeeRolesPresent = new Set(
    targetContacts.map((c) => asString(c.data.committeeRole) || "influencer"),
  );
  const verifiedContacts = targetContacts.filter(
    (c) => asString(c.data.verification) === "verified" || Boolean(asString(c.data.email)),
  );
  let committeeFraction = 0;
  if (targetContacts.length > 0) {
    committeeFraction += Math.min(0.45, targetContacts.length * 0.18);
    if (
      committeeRolesPresent.has("economic_buyer") ||
      committeeRolesPresent.has("executive_sponsor")
    ) {
      committeeFraction += 0.25;
    }
    if (
      committeeRolesPresent.has("champion") ||
      committeeRolesPresent.has("technical_evaluator")
    ) {
      committeeFraction += 0.2;
    }
    if (verifiedContacts.length > 0) {
      committeeFraction += 0.15;
    }
  } else if (target?.buyer.trim()) {
    committeeFraction = 0.25;
  }
  const committeePoints = scale(committeeFraction, config.weights.committee);
  reasons.push(
    targetContacts.length > 0
      ? `Buying committee (+${Math.round(committeePoints)}): ${targetContacts.length} contact(s), ${verifiedContacts.length} with email/verified.`
      : target?.buyer.trim()
        ? `Buying committee (+${Math.round(committeePoints)}): buyer noted on target, needs structured committee mapping.`
        : "Buying committee (+0): no decision-makers mapped yet.",
  );

  // 4. Account Momentum & Qualification
  let momentumFraction = 0;
  if (target) {
    if (target.review === "Approved") momentumFraction += 0.3;
    if (target.projectConfirmed) momentumFraction += 0.3;
    if (target.permission === "Agreed") momentumFraction += 0.25;
    if (target.introduced) momentumFraction += 0.2;
  }
  if (targetMeetings.length > 0) momentumFraction += 0.25;
  if (targetDeals.some((d) => d.status !== "lost")) momentumFraction += 0.25;
  const momentumPoints = scale(momentumFraction, config.weights.momentum);
  if (momentumPoints > 0) {
    reasons.push(`Account momentum (+${Math.round(momentumPoints)}): active qualification/pipeline progression.`);
  }

  // 5. Knowledge & Passport Alignment
  const knowledgeTokens = uniqueTokens(
    [
      icp.knowledgeText,
      ...approvedKnowledge.map((k) => `${k.title} ${asString(k.data.text)}`),
    ].join(" "),
  );
  const matchedKnowledge = knowledgeTokens.filter((t) => subjectSet.has(t));
  const knowledgeFraction =
    knowledgeTokens.length > 0
      ? Math.min(1, matchedKnowledge.length / Math.min(knowledgeTokens.length, 6))
      : 0;
  const knowledgePoints = scale(knowledgeFraction, config.weights.knowledge);
  if (approvedKnowledge.length > 0) {
    reasons.push(
      `Knowledge alignment (+${Math.round(knowledgePoints)}): ${matchedKnowledge.length} term match(es) against approved client knowledge/passport.`,
    );
  }

  // 6. Lookalike / Calibration Fit
  const positiveReferenceCorpus = [
    ...(campaign.intake?.answers.calibration ?? [])
      .filter((s) => s.verdict === "pursue")
      .map((s) => `${s.company} ${s.angle}`),
    ...campaign.targets
      .filter((t) => t.id !== targetId && (t.review === "Approved" || qualified(t)))
      .map((t) => `${t.company} ${t.angle}`),
  ].join(" ");
  const lookalikeTokens = uniqueTokens(positiveReferenceCorpus);
  const matchedLookalike = lookalikeTokens.filter((t) => subjectSet.has(t));
  const lookalikeFraction =
    lookalikeTokens.length > 0
      ? Math.min(1, matchedLookalike.length / Math.min(lookalikeTokens.length, 6))
      : 0;
  const lookalikePoints = scale(lookalikeFraction, config.weights.lookalike);
  if (matchedLookalike.length > 0) {
    reasons.push(
      `Lookalike similarity (+${Math.round(lookalikePoints)}): shares ${matchedLookalike.slice(0, 4).join(", ")} with approved/pursue accounts.`,
    );
  }

  // 7. Historical Learning Delta (signed adjustment bounded by historicalMaxImpact)
  let historicalDelta = 0;
  if (historical.summary.active && config.historicalMaxImpact > 0) {
    let rawLift = 0;
    const posMatched: string[] = [];
    const negMatched: string[] = [];
    for (const tok of subjectTokens) {
      const lift = historical.tokenLift.get(tok);
      if (!lift) continue;
      rawLift += lift;
      if (lift > 0) posMatched.push(tok);
      else negMatched.push(tok);
    }
    const scaled = Math.round(
      Math.tanh(rawLift / 3.5) * config.historicalMaxImpact,
    );
    historicalDelta = Math.max(
      -config.historicalMaxImpact,
      Math.min(config.historicalMaxImpact, scaled),
    );
    if (historicalDelta !== 0) {
      const dir = historicalDelta > 0 ? `+${historicalDelta}` : `${historicalDelta}`;
      const sampleTerms =
        historicalDelta > 0
          ? posMatched.slice(0, 4).join(", ")
          : negMatched.slice(0, 4).join(", ");
      reasons.push(
        `Historical learning (${dir}): learned from ${historical.summary.positiveCount} positive / ${historical.summary.negativeCount} negative outcomes${sampleTerms ? ` (${sampleTerms})` : ""}.`,
      );
    }
  } else {
    reasons.push(
      `Historical learning (0): ${historical.summary.positiveCount + historical.summary.negativeCount}/2 labeled outcomes recorded so far.`,
    );
  }

  let totalScore = Math.round(
    icpPoints +
      signalPoints +
      committeePoints +
      momentumPoints +
      knowledgePoints +
      lookalikePoints +
      historicalDelta,
  );
  if (isExcluded) totalScore = 0;
  totalScore = Math.max(0, Math.min(100, totalScore));

  const tier: "A" | "B" | "C" | "D" =
    totalScore >= 75 ? "A" : totalScore >= 55 ? "B" : totalScore >= 35 ? "C" : "D";

  const isStale =
    targetSignals.length > 0 &&
    freshestMs > 0 &&
    (nowMs - freshestMs) / 86_400_000 > config.staleAfterDays;

  if (isStale) {
    reasons.push(
      `Recency warning: latest buying signal is over ${config.staleAfterDays} days old.`,
    );
  }

  const existingScore = allItems.find(
    (i) => i.kind === "score" && i.targetId === targetId,
  );

  const draft = {
    kind: "score",
    targetId,
    title: `${company} — Score ${totalScore} (Tier ${tier})`,
    status: isStale ? "stale" : "fresh",
    data: {
      score: totalScore,
      tier,
      reasons: reasons.slice(0, 10),
      breakdown: {
        icpFit: Math.round(icpPoints),
        signalStrength: Math.round(signalPoints),
        recencyMultiplier: avgRecency,
        committeeCoverage: Math.round(committeePoints),
        momentum: Math.round(momentumPoints),
        knowledgeAlignment: Math.round(knowledgePoints),
        lookalikeFit: Math.round(lookalikePoints),
        historicalDelta,
      },
      signalCount: targetSignals.length,
      freshestSignalAt: freshestMs > 0 ? new Date(freshestMs).toISOString() : "",
      committeeCount: targetContacts.length,
      historicalSamples: {
        positive: historical.summary.positiveCount,
        negative: historical.summary.negativeCount,
      },
      computedAt: nowIso,
      configVersion: config.version,
    },
  };

  return existingScore
    ? put(campaign.id, draft, existingScore.id)
    : put(campaign.id, draft);
}

// ---------------------------------------------------------------------------
// Strict Zod Schemas for All Actions
// ---------------------------------------------------------------------------

const searchPayloadSchema = z.strictObject({
  query: z.string().trim().max(400).default(""),
  lookalikeUrl: z.string().trim().max(400).optional().default(""),
  lookalikeTargetId: z.string().trim().max(128).optional().default(""),
  industry: z.string().trim().max(120).optional().default(""),
  geography: z.string().trim().max(120).optional().default(""),
  includeIcp: z.boolean().optional().default(true),
  mode: z.enum(["auto", "provider", "local"]).optional().default("auto"),
  providers: z.array(z.enum(["exa", "serpapi"])).max(2).optional(),
  limit: z.number().int().min(1).max(MAX_CANDIDATES_PER_SEARCH).optional().default(10),
  includeExcluded: z.boolean().optional().default(false),
});

const addCandidatesSchema = z.strictObject({
  text: z.string().max(120_000).optional().default(""),
  entries: z
    .array(
      z.strictObject({
        company: z.string().trim().min(1).max(160),
        website: z.string().trim().min(3).max(400),
        evidence: z.string().trim().max(800).optional().default(""),
        industry: z.string().trim().max(120).optional().default(""),
        geography: z.string().trim().max(120).optional().default(""),
      }),
    )
    .max(50)
    .optional(),
});

const reviewCandidateSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  ids: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  status: z.enum(["new", "reviewed", "approved", "rejected"]),
  note: z.string().trim().max(600).optional(),
  industry: z.string().trim().max(120).optional(),
  geography: z.string().trim().max(120).optional(),
});

const pushCampaignSchema = z.strictObject({
  candidateIds: z.array(z.string().trim().min(1).max(128)).min(1).max(30),
  angleOverride: z.string().trim().max(1000).optional().default(""),
  requireApproved: z.boolean().optional().default(false),
});

const pushResearchSchema = z.strictObject({
  candidateIds: z.array(z.string().trim().min(1).max(128)).max(50).optional().default([]),
  targetIds: z.array(z.string().trim().min(1).max(128)).max(50).optional().default([]),
  tableId: z.string().trim().max(128).optional().default(""),
  newTableName: z.string().trim().max(120).optional().default(""),
  useClientPreset: z.boolean().optional().default(true),
});

const discoverCommitteeSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  rolesHint: z.string().trim().max(300).optional().default(""),
  mode: z.enum(["auto", "local", "public_web", "provider"]).optional().default("auto"),
  enrichEmails: z.boolean().optional().default(false),
});

const saveContactSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  targetId: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(160),
  role: z.string().trim().max(160).optional().default(""),
  email: z.string().trim().max(320).optional().default(""),
  phone: z.string().trim().max(60).optional().default(""),
  linkedin: z.string().trim().max(400).optional().default(""),
  committeeRole: z.enum(COMMITTEE_ROLES).optional().default("influencer"),
  seniority: z.enum(SENIORITY_LEVELS).optional().default("unknown"),
  status: z.enum(["identified", "verified", "engaged", "archived"]).optional().default("identified"),
  notes: z.string().trim().max(800).optional().default(""),
});

const removeItemSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
});

const monitorPayloadSchema = z.strictObject({
  targetId: z.string().trim().min(1).max(128),
  keywords: z.array(z.string().trim().min(1).max(100)).max(12).optional().default([]),
  categories: z.array(z.enum(SIGNAL_CATEGORIES)).max(10).optional(),
  mode: z.enum(["auto", "local", "public_web", "provider"]).optional().default("auto"),
  createSchedule: z.boolean().optional().default(false),
  intervalHours: z.number().int().min(1).max(720).optional().default(24),
  allowPaid: z.boolean().optional().default(false),
});

const saveMonitorSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  targetId: z.string().trim().max(128).optional().default(""),
  title: z.string().trim().min(1).max(160),
  intervalHours: z.number().int().min(1).max(720).default(24),
  keywords: z.array(z.string().trim().min(1).max(100)).max(12).default([]),
  categories: z.array(z.enum(SIGNAL_CATEGORIES)).max(10).default([]),
  checkPublicWeb: z.boolean().default(false),
  allowPaid: z.boolean().default(false),
  alertOnNewSignal: z.boolean().default(true),
  active: z.boolean().default(true),
});

const toggleMonitorSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  active: z.boolean(),
});

const runMonitorsSchema = z.strictObject({
  monitorId: z.string().trim().max(128).optional().default(""),
  force: z.boolean().optional().default(false),
});

const addSignalSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  title: z.string().trim().min(2).max(220),
  url: z.string().trim().max(600).optional().default(""),
  evidence: z.string().trim().min(4).max(1200),
  observedAt: z.string().trim().max(40).optional().default(""),
  category: z.enum(SIGNAL_CATEGORIES).optional().default("market"),
  severity: z.enum(["high", "medium", "low"]).optional().default("medium"),
});

const updateSignalSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  status: z.enum(["alert", "acknowledged", "actioned", "dismissed"]),
  createTask: z.boolean().optional().default(false),
  taskNote: z.string().trim().max(500).optional().default(""),
});

const scorePayloadSchema = z.strictObject({
  targetId: z.string().trim().max(128).optional().default(""),
  all: z.boolean().optional().default(false),
});

const saveScoreConfigSchema = z.strictObject({
  weights: z.strictObject({
    icpFit: z.number().int().min(0).max(100),
    signals: z.number().int().min(0).max(100),
    committee: z.number().int().min(0).max(100),
    momentum: z.number().int().min(0).max(100),
    knowledge: z.number().int().min(0).max(100),
    lookalike: z.number().int().min(0).max(100),
  }),
  recencyHalfLifeDays: z.number().int().min(7).max(180),
  staleAfterDays: z.number().int().min(3).max(180),
  historicalMaxImpact: z.number().int().min(0).max(30),
  minAlertScore: z.number().int().min(1).max(100),
  categoryWeights: z
    .partialRecord(z.enum(SIGNAL_CATEGORIES), z.number().min(0).max(3))
    .optional(),
  rescoreAll: z.boolean().optional().default(true),
});

const importDormantSchema = z.strictObject({
  csvText: z.string().max(150_000).optional().default(""),
  lead: z
    .strictObject({
      company: z.string().trim().min(1).max(160),
      website: z.string().trim().max(400).optional().default(""),
      contactName: z.string().trim().max(160).optional().default(""),
      contactEmail: z.string().trim().max(320).optional().default(""),
      source: z.string().trim().max(160).optional().default("Manual dormant entry"),
      note: z.string().trim().max(500).optional().default(""),
    })
    .optional(),
});

const recoverDormantSchema = z.strictObject({
  leadIds: z.array(z.string().trim().min(1).max(128)).min(1).max(20),
  channel: z.enum(["email", "linkedin"]).optional().default("email"),
  customAngle: z.string().trim().max(600).optional().default(""),
  createApproval: z.boolean().optional().default(false),
  createTask: z.boolean().optional().default(true),
});

// ---------------------------------------------------------------------------
// Action Implementations
// ---------------------------------------------------------------------------

function handleStatus(ctx: Context): DiscoverStatusSnapshot {
  const clientId = ctx.campaign.id;
  const all = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, all);

  const exaStat = keyStatus("exa");
  const serpStat = keyStatus("serpapi");
  const wfProviders: string[] = [];
  if (providerKey("hunter")) wfProviders.push("hunter");
  if (providerKey("apollo")) wfProviders.push("apollo");

  const tables = listResearchTables()
    .filter((t) => t.clientId === clientId)
    .slice(0, 30)
    .map((t) => ({ id: t.id, name: t.name, rowCount: t.rowCount }));

  const p = policy();
  return {
    role: ctx.role,
    providers: {
      exa: { configured: Boolean(providerKey("exa")), status: exaStat },
      serpapi: { configured: Boolean(providerKey("serpapi")), status: serpStat },
      emailWaterfall: { configured: wfProviders.length > 0, providers: wfProviders },
    },
    budget:
      ctx.role === "admin"
        ? {
            visible: true,
            exaRemainingMonth: remainingMonthlyAllowance("exa"),
            serpapiRemainingMonth: remainingMonthlyAllowance("serpapi"),
            maxCost: p.maxCost,
          }
        : { visible: false },
    researchTables: tables,
    scoreConfig: config,
    historicalModel: historical.summary,
  };
}

async function handleSearch(ctx: Context, payload: unknown) {
  const input = parseInput(searchPayloadSchema, payload);
  assertNoSecrets(input.query, input.lookalikeUrl, input.industry, input.geography);

  if (input.mode === "provider") {
    assertAdmin(ctx, "Administrator access required for paid provider account search.");
  }

  const clientId = ctx.campaign.id;
  const allItems = items(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allItems);

  // Resolve lookalike seed (explicit URL or existing campaign target)
  let seedUrl = "";
  let seedDomain = "";
  let seedLabel = "";
  let seedCorpus = "";

  if (input.lookalikeTargetId) {
    const t = ctx.campaign.targets.find((x) => x.id === input.lookalikeTargetId);
    if (!t) throw new Problem("Lookalike target not found in this campaign.", 404);
    seedUrl = t.source;
    seedDomain = sourceDomain(t.source);
    seedLabel = t.company;
    const seedRows = seedDomain ? loadClientResearchRows(clientId, seedDomain) : [];
    const seedSignals = allItems
      .filter((i) => i.kind === "signal" && i.targetId === t.id)
      .map((s) => `${s.title} ${asString(s.data.evidence)}`)
      .join(" ");
    seedCorpus = `${t.company} ${t.angle} ${t.project} ${seedSignals} ${seedRows.map((r) => r.cellSummaries.join(" ")).join(" ")}`;
  } else if (input.lookalikeUrl) {
    const norm = normalizeWebsiteUrl(input.lookalikeUrl);
    if (!norm) {
      throw new Problem("Enter a valid public https:// lookalike website URL or domain.", 400);
    }
    const b2b = validateB2BDomain(norm.domain);
    if (!b2b.allowed) {
      throw new Problem(b2b.reason || "Lookalike domain must be a valid B2B website.", 400);
    }
    seedUrl = norm.url;
    seedDomain = norm.domain;
    seedLabel = companyNameFromDomain(norm.domain);
    const seedRows = loadClientResearchRows(clientId, norm.domain);
    seedCorpus = `${seedLabel} ${norm.domain} ${seedRows.map((r) => `${r.sourceNote} ${r.cellSummaries.join(" ")}`).join(" ")}`;
  }

  const combinedQuery = [input.query, input.industry, input.geography]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (!combinedQuery && !seedUrl && !input.includeIcp) {
    throw new Problem(
      "Provide a search query, lookalike domain/target, or enable ICP matching.",
      400,
    );
  }

  const icp = extractIcpCorpus(ctx.campaign, combinedQuery);
  const queryTokens = uniqueTokens(combinedQuery);
  const lookalikeTokens = uniqueTokens(seedCorpus).slice(0, 30);

  const rawCandidates: RawCandidate[] = [];
  const providersUsed: string[] = [];
  let modeUsed: "provider+local" | "local" = "local";
  let notice = "";

  // 1. Genuine Provider-Backed Search (admin-only, metered, spend-checked)
  const wantProviders =
    input.mode !== "local" && ctx.role === "admin";
  const allowExa =
    wantProviders &&
    (!input.providers || input.providers.includes("exa")) &&
    canCallPaidProvider("exa");
  const allowSerp =
    wantProviders &&
    (!input.providers || input.providers.includes("serpapi")) &&
    canCallPaidProvider("serpapi");

  if (input.mode === "provider" && !allowExa && !allowSerp) {
    throw new Problem(
      "No paid search provider (Exa or SerpApi) is configured with remaining monthly allowance. Use Local Discovery mode or configure keys in AI & API Settings.",
      400,
    );
  }

  const effectiveSearchQuery = [
    combinedQuery,
    input.includeIcp && !combinedQuery
      ? [
          ctx.campaign.intake?.answers.icp.targetIndustries || ctx.campaign.market,
          ctx.campaign.offer,
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 180)
      : "",
    input.includeIcp && input.geography ? input.geography : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (allowExa) {
    const exaKey = providerKey("exa");
    if (seedUrl) {
      providersUsed.push("exa_similar");
      modeUsed = "provider+local";
      const simHits = await exaFindSimilar(
        exaKey,
        seedUrl,
        seedDomain,
        input.limit,
      ).catch(() => []);
      for (const hit of simHits) {
        const norm = normalizeWebsiteUrl(hit.url);
        if (!norm || norm.domain === seedDomain) continue;
        rawCandidates.push({
          company:
            cleanText(hit.title.split(/[|\-–—:]/)[0], 110) ||
            companyNameFromDomain(norm.domain),
          url: norm.url,
          domain: norm.domain,
          evidence:
            hit.description ||
            `Similar company to ${seedLabel || seedDomain} via Exa FindSimilar.`,
          source: "exa_similar",
          sourceType: "provider",
          query: combinedQuery || `similar:${seedDomain}`,
          lookalikeOf: seedLabel || seedDomain,
          industry: input.industry,
          geography: input.geography,
          citations: [{ url: hit.url, title: hit.title, snippet: hit.description }],
        });
      }
    }

    if (effectiveSearchQuery) {
      providersUsed.push("exa");
      modeUsed = "provider+local";
      const exaHits = await requestSearch(
        exaKey,
        `${effectiveSearchQuery} official website`,
        input.limit,
      ).catch(() => []);
      for (const hit of exaHits) {
        const norm = normalizeWebsiteUrl(hit.url);
        if (!norm) continue;
        rawCandidates.push({
          company:
            cleanText(hit.title.split(/[|\-–—:]/)[0], 110) ||
            companyNameFromDomain(norm.domain),
          url: norm.url,
          domain: norm.domain,
          evidence: hit.description || hit.title,
          source: "exa",
          sourceType: "provider",
          query: effectiveSearchQuery,
          lookalikeOf: seedLabel || seedDomain,
          industry: input.industry,
          geography: input.geography,
          citations: [{ url: hit.url, title: hit.title, snippet: hit.description }],
        });
      }
    }
  }

  if (allowSerp) {
    const serpKey = providerKey("serpapi");
    const serpQuery = seedLabel
      ? `"similar to ${seedLabel}" OR "${seedLabel}" alternatives ${effectiveSearchQuery}`.trim()
      : `${effectiveSearchQuery} B2B company`.trim();
    if (serpQuery) {
      providersUsed.push("serpapi");
      modeUsed = "provider+local";
      const serpHits = await googleProfiles(serpKey, serpQuery).catch(() => []);
      for (const hit of serpHits) {
        const norm = normalizeWebsiteUrl(hit.url);
        if (!norm || norm.domain === seedDomain) continue;
        rawCandidates.push({
          company:
            cleanText(hit.title.split(/[|\-–—:]/)[0], 110) ||
            companyNameFromDomain(norm.domain),
          url: norm.url,
          domain: norm.domain,
          evidence: hit.description || hit.title,
          source: "serpapi",
          sourceType: "provider",
          query: serpQuery,
          lookalikeOf: seedLabel || seedDomain,
          industry: input.industry,
          geography: input.geography,
          citations: [{ url: hit.url, title: hit.title, snippet: hit.description }],
        });
      }
    }
  }

  if (input.mode === "auto" && providersUsed.length === 0) {
    notice =
      ctx.role !== "admin"
        ? "Ran zero-cost client-scoped local discovery (paid providers require administrator authorization)."
        : "No Exa/SerpApi keys active or allowance available; ran zero-cost client-scoped discovery across this client's research tables, dormant leads, and calibration lookalikes.";
  }

  // 2. Genuine No-Key Client-Scoped Local Discovery Flow (strictly within this client!)
  const matchTokens = uniqueTokens(
    [
      combinedQuery,
      seedCorpus,
      input.includeIcp ? icp.keywords.slice(0, 24).join(" ") : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  const matchSet = new Set(matchTokens);
  let localMatches = 0;

  // 2a. Client-scoped research table rows
  const clientRows = loadClientResearchRows(ctx.campaign.id);
  for (const r of clientRows) {
    if (!r.domain || (seedDomain && r.domain === seedDomain)) continue;
    const corpus = `${r.company} ${r.domain} ${r.sourceNote} ${r.cellSummaries.join(" ")}`;
    const matched = uniqueTokens(corpus).filter((t) => matchSet.has(t));
    if (matchTokens.length > 0 && matched.length === 0) continue;
    const norm = normalizeWebsiteUrl(r.website || r.domain);
    if (!norm) continue;
    localMatches++;
    rawCandidates.push({
      company: r.company || companyNameFromDomain(norm.domain),
      url: norm.url,
      domain: norm.domain,
      evidence:
        r.cellSummaries[0] ||
        r.sourceNote ||
        `From client research table "${r.tableName}"`,
      source: "local_research",
      sourceType: "local",
      query: combinedQuery || "ICP research table",
      lookalikeOf: seedLabel || seedDomain,
      industry: input.industry,
      geography: input.geography,
      citations:
        r.citations.length > 0
          ? r.citations.map((c) => ({
              url: c.url,
              title: c.title,
              snippet: c.quote,
            }))
          : [{ url: norm.url, title: r.company, snippet: r.sourceNote }],
    });
  }

  // 2c. Client's dormant leads & calibration pursue samples
  for (const d of ctx.campaign.intake?.answers.outbound.dormantLeads ?? []) {
    const norm = normalizeWebsiteUrl(d.website);
    if (!norm || (seedDomain && norm.domain === seedDomain)) continue;
    const corpus = `${d.company} ${d.source} ${d.note}`;
    const matched = uniqueTokens(corpus).filter((t) => matchSet.has(t));
    if (queryTokens.length > 0 && matched.length === 0) continue;
    localMatches++;
    rawCandidates.push({
      company: d.company,
      url: norm.url,
      domain: norm.domain,
      evidence: `Dormant client lead (${d.source || "historical"}): ${d.note || "past enquiry"}`,
      source: "local_dormant",
      sourceType: "local",
      query: combinedQuery || "dormant leads",
      lookalikeOf: seedLabel || seedDomain,
      industry: input.industry,
      geography: input.geography,
      citations: [{ url: norm.url, title: d.company, snippet: d.note }],
    });
  }

  for (const cal of ctx.campaign.intake?.answers.calibration ?? []) {
    if (cal.verdict !== "pursue") continue;
    const norm = normalizeWebsiteUrl(cal.website);
    if (!norm || (seedDomain && norm.domain === seedDomain)) continue;
    const corpus = `${cal.company} ${cal.angle} ${cal.reason}`;
    const matched = uniqueTokens(corpus).filter((t) => matchSet.has(t));
    if (queryTokens.length > 0 && matched.length === 0) continue;
    localMatches++;
    rawCandidates.push({
      company: cal.company,
      url: norm.url,
      domain: norm.domain,
      evidence: `Calibration pursue sample: ${cal.angle || cal.reason}`,
      source: "local_calibration",
      sourceType: "local",
      query: combinedQuery || "calibration lookalike",
      lookalikeOf: seedLabel || seedDomain,
      industry: input.industry,
      geography: input.geography,
      citations: [{ url: norm.url, title: cal.company, snippet: cal.angle }],
    });
  }

  const saved = upsertCandidates(ctx, rawCandidates.slice(0, input.limit * 2), {
    includeExcluded: input.includeExcluded,
    icp,
    lookalikeTokens,
    queryTokens,
    historical,
  });

  audit(
    clientId,
    ctx.actor,
    `discover:search:${modeUsed}:${saved.added}added:${saved.updated}updated`,
  );

  return {
    ...saved,
    modeUsed,
    providersUsed,
    localMatches,
    notice,
  };
}

function handleAddCandidates(ctx: Context, payload: unknown) {
  const input = parseInput(addCandidatesSchema, payload);
  assertNoSecrets(input.text);
  const clientId = ctx.campaign.id;
  const allItems = items(clientId);
  const icp = extractIcpCorpus(ctx.campaign);
  const historical = trainHistoricalModel(ctx.campaign, allItems);

  const rawList: RawCandidate[] = [];
  const rejectedLines: string[] = [];

  if (input.entries?.length) {
    for (const entry of input.entries) {
      assertNoSecrets(entry.company, entry.website, entry.evidence);
      const norm = normalizeWebsiteUrl(entry.website);
      if (!norm) {
        rejectedLines.push(`${entry.company}: invalid website URL`);
        continue;
      }
      const b2b = validateB2BDomain(norm.domain);
      if (!b2b.allowed) {
        rejectedLines.push(`${entry.company}: ${b2b.reason}`);
        continue;
      }
      rawList.push({
        company: entry.company,
        url: norm.url,
        domain: norm.domain,
        evidence: entry.evidence || "Added manually to discovery queue.",
        source: "manual",
        sourceType: "manual",
        query: "manual_entry",
        lookalikeOf: "",
        industry: entry.industry,
        geography: entry.geography,
        citations: [{ url: norm.url, title: entry.company, snippet: entry.evidence }],
      });
    }
  }

  if (input.text.trim()) {
    const rows = parseDelimitedRows(input.text);
    for (const cols of rows.slice(0, 60)) {
      const joined = cols.join(" ").trim();
      if (!joined) continue;
      // Find whichever cell looks like a domain/URL
      let norm: { url: string; domain: string } | null = null;
      let urlIdx = -1;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i].trim();
        if (/\.[a-z]{2,}/i.test(c) && !c.includes("@") && !/\s/.test(c)) {
          norm = normalizeWebsiteUrl(c);
          if (norm) {
            urlIdx = i;
            break;
          }
        }
      }
      if (!norm) {
        if (!/^company|website|domain|url$/i.test(cols[0]?.trim() || "")) {
          rejectedLines.push(`Skipped "${joined.slice(0, 60)}" (no valid domain)`);
        }
        continue;
      }
      const b2b = validateB2BDomain(norm.domain);
      if (!b2b.allowed) {
        rejectedLines.push(`${norm.domain}: ${b2b.reason}`);
        continue;
      }
      const otherCols = cols.filter((_, idx) => idx !== urlIdx).map((s) => s.trim()).filter(Boolean);
      const company = otherCols[0] || companyNameFromDomain(norm.domain);
      const evidence = otherCols.slice(1).join(" · ") || "Imported into discovery queue.";
      rawList.push({
        company,
        url: norm.url,
        domain: norm.domain,
        evidence,
        source: "manual",
        sourceType: "manual",
        query: "manual_import",
        lookalikeOf: "",
        industry: "",
        geography: "",
        citations: [{ url: norm.url, title: company, snippet: evidence }],
      });
    }
  }

  if (rawList.length === 0 && rejectedLines.length === 0) {
    throw new Problem("Provide at least one company and website URL to add.", 400);
  }

  const saved = upsertCandidates(ctx, rawList, {
    includeExcluded: true,
    icp,
    lookalikeTokens: [],
    queryTokens: [],
    historical,
  });

  audit(clientId, ctx.actor, `discover:add_candidates:${saved.added}`);
  return { ...saved, rejectedLines: rejectedLines.slice(0, 15) };
}

function handleReviewCandidate(ctx: Context, payload: unknown) {
  const input = parseInput(reviewCandidateSchema, payload);
  assertNoSecrets(input.note, input.industry, input.geography);
  const targetIds = Array.from(
    new Set([...(input.ids ?? []), ...(input.id ? [input.id] : [])]),
  );
  if (targetIds.length === 0) {
    throw new Problem("Select at least one candidate to review.", 400);
  }

  const clientId = ctx.campaign.id;
  const existing = new Map(items(clientId, "candidate").map((i) => [i.id, i]));
  const updatedItems: Item[] = [];

  for (const id of targetIds) {
    const item = existing.get(id);
    if (!item) throw new Problem(`Candidate not found (${id}).`, 404);
    const saved = put(
      clientId,
      {
        kind: "candidate",
        title: item.title,
        targetId: item.targetId,
        status: input.status,
        due: item.due,
        data: {
          ...item.data,
          reviewedBy: ctx.actor,
          reviewNote:
            input.note !== undefined
              ? input.note
              : asString(item.data.reviewNote),
          industry:
            input.industry !== undefined
              ? input.industry
              : asString(item.data.industry),
          geography:
            input.geography !== undefined
              ? input.geography
              : asString(item.data.geography),
        },
      },
      item.id,
    );
    updatedItems.push(saved);
  }

  audit(clientId, ctx.actor, `discover:review:${input.status}:${updatedItems.length}`);
  return { updated: updatedItems.length, candidates: updatedItems };
}

function handleDedupeCandidates(ctx: Context) {
  const clientId = ctx.campaign.id;
  const candidates = items(clientId, "candidate");
  const targetByDomain = new Map<string, Target>();
  for (const t of ctx.campaign.targets) {
    const dom = sourceDomain(t.source);
    if (dom) targetByDomain.set(dom, t);
  }

  const primaryByDomain = new Map<string, Item>();
  let merged = 0;
  let flaggedExcluded = 0;
  let linkedExistingTargets = 0;

  for (const cand of candidates) {
    const dom = (
      asString(cand.data.domain) || sourceDomain(asString(cand.data.url))
    ).toLowerCase();
    if (!dom) continue;

    const existingPrimary = primaryByDomain.get(dom);
    if (existingPrimary) {
      // Merge citations into primary & remove duplicate candidate
      const primaryCites = Array.isArray(existingPrimary.data.citations)
        ? (existingPrimary.data.citations as Array<{ url: string; title: string; snippet: string }>)
        : [];
      const dupCites = Array.isArray(cand.data.citations)
        ? (cand.data.citations as Array<{ url: string; title: string; snippet: string }>)
        : [];
      const citeMap = new Map<string, { url: string; title: string; snippet: string }>();
      for (const c of [...primaryCites, ...dupCites]) {
        if (c?.url && !citeMap.has(c.url)) citeMap.set(c.url, c);
      }
      const bestFit = Math.max(
        asNumber(existingPrimary.data.fitScore, 0),
        asNumber(cand.data.fitScore, 0),
      );
      const updatedPrimary = put(
        clientId,
        {
          kind: "candidate",
          title: existingPrimary.title,
          targetId: existingPrimary.targetId || cand.targetId,
          status:
            existingPrimary.status === "promoted" || cand.status === "promoted"
              ? "promoted"
              : existingPrimary.status === "approved" || cand.status === "approved"
                ? "approved"
                : existingPrimary.status,
          due: existingPrimary.due,
          data: {
            ...existingPrimary.data,
            fitScore: bestFit,
            citations: Array.from(citeMap.values()).slice(0, 10),
          },
        },
        existingPrimary.id,
      );
      primaryByDomain.set(dom, updatedPrimary);
      remove(clientId, "candidate", cand.id);
      merged++;
      continue;
    }

    const excludedMatch = matchesExclusion(
      ctx.campaign.exclusions,
      cand.title,
      asString(cand.data.url),
    );
    const existingTarget = targetByDomain.get(dom);
    if (excludedMatch) flaggedExcluded++;
    if (existingTarget && !cand.targetId) linkedExistingTargets++;

    const refreshed = put(
      clientId,
      {
        kind: "candidate",
        title: cand.title,
        targetId: cand.targetId || (existingTarget ? existingTarget.id : ""),
        status: existingTarget ? "promoted" : cand.status,
        due: cand.due,
        data: {
          ...cand.data,
          domain: dom,
          excludedMatch,
          exclusionReason: excludedMatch ? "Matches campaign exclusion list." : "",
          duplicateOfTargetId: existingTarget ? existingTarget.id : "",
          promotedTargetId: existingTarget
            ? existingTarget.id
            : asString(cand.data.promotedTargetId),
        },
      },
      cand.id,
    );
    primaryByDomain.set(dom, refreshed);
  }

  audit(clientId, ctx.actor, `discover:dedupe:${merged}merged`);
  return { merged, flaggedExcluded, linkedExistingTargets };
}

function handlePushCampaign(ctx: Context, payload: unknown) {
  const input = parseInput(pushCampaignSchema, payload);
  assertNoSecrets(input.angleOverride);

  const clientId = ctx.campaign.id;
  const candMap = new Map(items(clientId, "candidate").map((i) => [i.id, i]));
  const selected = input.candidateIds.map((id) => {
    const c = candMap.get(id);
    if (!c) throw new Problem(`Candidate not found (${id}).`, 404);
    return c;
  });

  const pushed: Array<{ candidateId: string; targetId: string; company: string }> = [];
  const skipped: Array<{ candidateId: string; company: string; reason: string }> = [];

  const updatedCampaign = updateCampaign(clientId, (current) => {
    const existingDomains = new Set(
      current.targets.map((t) => sourceDomain(t.source)).filter(Boolean),
    );
    const existingIds = new Set(current.targets.map((t) => t.id));
    const nextTargets = [...current.targets];

    for (const cand of selected) {
      if (input.requireApproved && cand.status !== "approved") {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: "Candidate must be approved before promotion.",
        });
        continue;
      }
      if (cand.status === "rejected") {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: "Rejected candidates cannot be promoted.",
        });
        continue;
      }
      const norm = normalizeWebsiteUrl(asString(cand.data.url));
      if (!norm) {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: "Invalid website URL.",
        });
        continue;
      }
      const b2b = validateB2BDomain(norm.domain);
      if (!b2b.allowed) {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: b2b.reason || "Invalid B2B domain.",
        });
        continue;
      }
      if (matchesExclusion(current.exclusions, cand.title, norm.url)) {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: "Blocked by client exclusion list.",
        });
        continue;
      }
      if (existingDomains.has(norm.domain)) {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: `Domain ${norm.domain} already exists in campaign targets.`,
        });
        continue;
      }
      if (nextTargets.length >= 200) {
        skipped.push({
          candidateId: cand.id,
          company: cand.title,
          reason: "Campaign reached maximum 200 targets.",
        });
        continue;
      }

      let n = nextTargets.length + 1;
      let targetId = `${clientId}-disc-${n}`;
      while (existingIds.has(targetId)) {
        n++;
        targetId = `${clientId}-disc-${n}`;
      }
      existingIds.add(targetId);
      existingDomains.add(norm.domain);

      const angle = cleanText(
        input.angleOverride ||
          asString(cand.data.evidence) ||
          `Discovered account (${asString(cand.data.source) || "discover"})`,
        2200,
      );
      nextTargets.push(newTarget(targetId, cand.title.slice(0, 160), norm.url, angle));
      pushed.push({ candidateId: cand.id, targetId, company: cand.title });
    }

    return { ...current, targets: nextTargets };
  });

  // Update promoted candidate items + compute initial score (outside updateCampaign tx)
  const { config } = loadScoreConfig(clientId);
  let freshItems = items(clientId);
  const historical = trainHistoricalModel(updatedCampaign, freshItems);

  for (const entry of pushed) {
    const cand = candMap.get(entry.candidateId)!;
    put(
      clientId,
      {
        kind: "candidate",
        title: cand.title,
        targetId: entry.targetId,
        status: "promoted",
        due: cand.due,
        data: {
          ...cand.data,
          promotedTargetId: entry.targetId,
          duplicateOfTargetId: entry.targetId,
        },
      },
      cand.id,
    );
  }

  freshItems = items(clientId);
  for (const entry of pushed) {
    scoreTargetOrCandidate({
      campaign: updatedCampaign,
      allItems: freshItems,
      targetId: entry.targetId,
      config,
      historical,
    });
  }

  audit(clientId, ctx.actor, `discover:push_campaign:${pushed.length}`);
  return { pushed, skipped };
}

function handlePushResearch(ctx: Context, payload: unknown) {
  assertAdmin(
    ctx,
    "Administrator access required to create or update AI research tables.",
  );
  const input = parseInput(pushResearchSchema, payload);
  assertNoSecrets(input.newTableName);

  const clientId = ctx.campaign.id;
  const candMap = new Map(items(clientId, "candidate").map((i) => [i.id, i]));
  const targetMap = new Map(ctx.campaign.targets.map((t) => [t.id, t]));

  const lines: string[] = [];
  const pushedCandidateIds: string[] = [];
  const skipped: Array<{ name: string; reason: string }> = [];
  const seenDomains = new Set<string>();

  for (const cid of input.candidateIds) {
    const c = candMap.get(cid);
    if (!c) throw new Problem(`Candidate not found (${cid}).`, 404);
    const norm = normalizeWebsiteUrl(asString(c.data.url));
    if (!norm || seenDomains.has(norm.domain)) {
      skipped.push({ name: c.title, reason: "Invalid or duplicate domain." });
      continue;
    }
    if (matchesExclusion(ctx.campaign.exclusions, c.title, norm.url)) {
      skipped.push({ name: c.title, reason: "Blocked by client exclusion list." });
      continue;
    }
    seenDomains.add(norm.domain);
    const note = cleanText(asString(c.data.evidence), 160).replace(/[\t\r\n]/g, " ");
    lines.push(`${c.title.replace(/[\t\r\n]/g, " ")}\t${norm.url}\t${note}`);
    pushedCandidateIds.push(c.id);
  }

  for (const tid of input.targetIds) {
    const t = targetMap.get(tid);
    if (!t) throw new Problem(`Campaign target not found (${tid}).`, 404);
    const norm = normalizeWebsiteUrl(t.source);
    if (!norm || seenDomains.has(norm.domain)) {
      skipped.push({ name: t.company, reason: "Invalid or duplicate domain." });
      continue;
    }
    if (t.review === "Excluded" || matchesExclusion(ctx.campaign.exclusions, t.company, norm.url)) {
      skipped.push({ name: t.company, reason: "Excluded account." });
      continue;
    }
    seenDomains.add(norm.domain);
    const note = cleanText(t.angle, 160).replace(/[\t\r\n]/g, " ");
    lines.push(`${t.company.replace(/[\t\r\n]/g, " ")}\t${norm.url}\t${note}`);
  }

  if (lines.length === 0) {
    throw new Problem(
      "No eligible non-excluded accounts selected to push to research.",
      400,
    );
  }

  const rowsText = lines.join("\n");
  let tableId = "";
  let tableName = "";
  let rowCount = 0;

  if (input.tableId) {
    const existing = getResearchTable(input.tableId);
    if (!existing) throw new Problem("Research table not found.", 404);
    if (existing.clientId !== clientId) {
      throw new Problem("Research table must belong to this client.", 403);
    }
    const updated = updateResearchTable(existing.id, {
      addRowsText: rowsText,
    });
    if (!updated) throw new Problem("Could not update research table.", 500);
    tableId = updated.id;
    tableName = updated.name;
    rowCount = updated.rowCount;
  } else {
    const name =
      input.newTableName ||
      `${campaignDisplayName(ctx.campaign)} — Discovery (${new Date().toISOString().slice(0, 10)})`;
    const created = createResearchTable({
      name,
      clientId,
      useClientPreset: input.useClientPreset,
      rowsText,
    });
    tableId = created.id;
    tableName = created.name;
    rowCount = created.rowCount;
  }

  for (const cid of pushedCandidateIds) {
    const c = candMap.get(cid)!;
    put(
      clientId,
      {
        kind: "candidate",
        title: c.title,
        targetId: c.targetId,
        status: c.status === "new" ? "reviewed" : c.status,
        due: c.due,
        data: { ...c.data, researchTableId: tableId },
      },
      c.id,
    );
  }

  audit(clientId, ctx.actor, `discover:push_research:${tableId}:${lines.length}`);
  return { tableId, tableName, pushedCount: lines.length, rowCount, skipped };
}

async function handleDiscoverCommittee(ctx: Context, payload: unknown) {
  const input = parseInput(discoverCommitteeSchema, payload);
  assertNoSecrets(input.rolesHint);

  if (input.mode === "provider" || input.enrichEmails) {
    assertAdmin(
      ctx,
      "Administrator access required for paid contact discovery and email waterfall enrichment.",
    );
  }

  const clientId = ctx.campaign.id;
  const target = ctx.campaign.targets.find((t) => t.id === input.targetId);
  const candItem = !target
    ? items(clientId, "candidate").find((i) => i.id === input.targetId)
    : undefined;
  if (!target && !candItem) {
    throw new Problem("Target or candidate not found for this client.", 404);
  }

  const company = target ? target.company : candItem!.title;
  const website = target ? target.source : asString(candItem!.data.url);
  const domain = sourceDomain(website);
  const icp = extractIcpCorpus(ctx.campaign);
  const roleHint =
    input.rolesHint || icp.roles.slice(0, 4).join(", ") || "VP, Director, Head";

  type DiscoveredPerson = {
    name: string;
    role: string;
    email: string;
    phone: string;
    linkedin: string;
    source: string;
    evidence: string;
    evidenceUrl: string;
    verification: "unverified" | "mx_checked" | "verified" | "not_found" | "manual";
  };

  const discovered: DiscoveredPerson[] = [];
  const sourcesChecked: string[] = ["local"];

  // 1. Local target buyer & dormant leads & SQLite prospect leadership facts ($0)
  if (target?.buyer.trim()) {
    for (const seg of target.buyer.split(/\n|;/)) {
      const parsed = parseBuyerLine(seg);
      if (parsed) {
        discovered.push({
          name: parsed.name,
          role: parsed.role || "Campaign Buyer Contact",
          email: parsed.email,
          phone: "",
          linkedin: "",
          source: "local",
          evidence: `Recorded on campaign target ${target.company}.`,
          evidenceUrl: target.source,
          verification: parsed.email ? "unverified" : "unverified",
        });
      }
    }
  }

  // Dormant leads matching this company/domain
  for (const dl of ctx.campaign.intake?.answers.outbound.dormantLeads ?? []) {
    const dlDom = sourceDomain(dl.website);
    if (
      (domain && dlDom === domain) ||
      dl.company.trim().toLowerCase() === company.trim().toLowerCase()
    ) {
      if (dl.contactName || dl.contactEmail) {
        discovered.push({
          name: dl.contactName || dl.contactEmail.split("@")[0] || "Dormant Contact",
          role: dl.source ? `Dormant Enquiry (${dl.source})` : "Dormant Contact",
          email: dl.contactEmail.toLowerCase(),
          phone: "",
          linkedin: "",
          source: "dormant_lead",
          evidence: dl.note || "Recorded in client dormant enquiry list.",
          evidenceUrl: dl.website || website,
          verification: "unverified",
        });
      }
    }
  }

  // Strictly client-scoped research rows & signals for this target domain ($0)
  if (domain) {
    const rRows = loadClientResearchRows(clientId, domain);
    for (const rr of rRows.slice(0, 3)) {
      for (const c of rr.citations) {
        if (!c.url.includes("linkedin.com/in/")) continue;
        const parsed = parseLinkedInTitle(c.title);
        if (!parsed) continue;
        discovered.push({
          name: parsed.name,
          role: parsed.role || "Decision Maker",
          email: "",
          phone: "",
          linkedin: c.url,
          source: "local",
          evidence: c.quote || c.title,
          evidenceUrl: c.url,
          verification: "unverified",
        });
      }
    }
  }

  // 2. Zero-cost public website team/leadership scan ($0)
  if ((input.mode === "public_web" || input.mode === "auto") && website && domain) {
    sourcesChecked.push("public_web");
    const webTeam = await scanPublicWebsiteForTeam(website, domain).catch(() => []);
    for (const p of webTeam) {
      discovered.push({
        name: p.name,
        role: p.role,
        email: p.email,
        phone: "",
        linkedin: p.linkedin,
        source: "website",
        evidence: p.evidence,
        evidenceUrl: p.evidenceUrl,
        verification: "unverified",
      });
    }
  }

  // 3. Paid provider people discovery (admin-only, metered)
  if (
    ctx.role === "admin" &&
    (input.mode === "provider" || input.mode === "auto")
  ) {
    const roleTerms = roleHint
      .split(/[,;/|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4)
      .map((r) => `"${r}"`)
      .join(" OR ");
    const peopleQuery = `site:linkedin.com/in "${company}" ${roleTerms ? `(${roleTerms})` : ""}`.trim();

    if (canCallPaidProvider("exa")) {
      sourcesChecked.push("exa");
      const hits = await requestSearch(
        providerKey("exa"),
        peopleQuery,
        6,
        ["linkedin.com"],
      ).catch(() => []);
      for (const hit of hits) {
        if (!hit.url.includes("linkedin.com/in/")) continue;
        const parsed = parseLinkedInTitle(hit.title);
        if (!parsed) continue;
        discovered.push({
          name: parsed.name,
          role: parsed.role || "Decision Maker",
          email: "",
          phone: "",
          linkedin: hit.url,
          source: "provider_search",
          evidence: hit.description || hit.title,
          evidenceUrl: hit.url,
          verification: "unverified",
        });
      }
    } else if (canCallPaidProvider("serpapi")) {
      sourcesChecked.push("serpapi");
      const hits = await googleProfiles(providerKey("serpapi"), peopleQuery).catch(
        () => [],
      );
      for (const hit of hits) {
        if (!hit.url.includes("linkedin.com/in/")) continue;
        const parsed = parseLinkedInTitle(hit.title);
        if (!parsed) continue;
        discovered.push({
          name: parsed.name,
          role: parsed.role || "Decision Maker",
          email: "",
          phone: "",
          linkedin: hit.url,
          source: "provider_search",
          evidence: hit.description || hit.title,
          evidenceUrl: hit.url,
          verification: "unverified",
        });
      }
    }
  }

  // Dedupe & upsert contacts
  const existingContacts = items(clientId, "contact").filter(
    (c) => c.targetId === input.targetId,
  );
  const byEmail = new Map<string, Item>();
  const byLinkedin = new Map<string, Item>();
  const byName = new Map<string, Item>();

  for (const c of existingContacts) {
    const em = asString(c.data.email).toLowerCase();
    const li = asString(c.data.linkedin).toLowerCase();
    if (em) byEmail.set(em, c);
    if (li) byLinkedin.set(li, c);
    byName.set(c.title.toLowerCase(), c);
  }

  let added = 0;
  let updated = 0;
  let enrichedCount = 0;
  const touched: Item[] = [];

  for (const person of discovered.slice(0, 12)) {
    const cleanName = cleanText(person.name, 140);
    if (!cleanName || containsSecret(cleanName)) continue;
    const cleanEmail = person.email.trim().toLowerCase();
    const cleanLi = normalizeCitationUrl(person.linkedin);

    const existing =
      (cleanEmail ? byEmail.get(cleanEmail) : undefined) ||
      (cleanLi ? byLinkedin.get(cleanLi.toLowerCase()) : undefined) ||
      byName.get(cleanName.toLowerCase());

    let finalEmail = cleanEmail || asString(existing?.data.email);
    let verification: string = person.verification;
    let extraNote = person.evidence;

    // Optional admin-authorized email waterfall enrichment
    if (
      input.enrichEmails &&
      ctx.role === "admin" &&
      !finalEmail &&
      domain &&
      enrichedCount < 5
    ) {
      const wf = await runEmailWaterfall({
        domain,
        fullName: cleanName,
        roleHint: person.role || roleHint,
      }).catch(() => null);
      if (wf?.email) {
        finalEmail = wf.email.toLowerCase();
        verification = wf.status === "verified" ? "verified" : "mx_checked";
        extraNote = `${extraNote} · ${wf.note}`.slice(0, 600);
        enrichedCount++;
      }
    }

    const { committeeRole, seniority } = classifyCommitteeRole(
      person.role || asString(existing?.data.role),
      ctx.campaign,
    );

    const draft = {
      kind: "contact",
      targetId: input.targetId,
      title: cleanName,
      status:
        verification === "verified"
          ? "verified"
          : existing?.status || "identified",
      data: {
        email: finalEmail,
        role: cleanText(person.role || asString(existing?.data.role), 160),
        phone: asString(existing?.data.phone) || person.phone,
        linkedin: cleanLi || asString(existing?.data.linkedin),
        committeeRole: asString(existing?.data.committeeRole) || committeeRole,
        seniority: asString(existing?.data.seniority) || seniority,
        verification:
          asString(existing?.data.verification) === "verified"
            ? "verified"
            : verification,
        source: person.source,
        evidence: cleanText(extraNote, 600),
        evidenceUrl: normalizeCitationUrl(person.evidenceUrl) || asString(existing?.data.evidenceUrl),
        notes: asString(existing?.data.notes),
      },
    };

    const saved = existing
      ? put(clientId, draft, existing.id)
      : put(clientId, draft);

    if (existing) updated++;
    else added++;
    touched.push(saved);

    if (finalEmail) byEmail.set(finalEmail, saved);
    if (cleanLi) byLinkedin.set(cleanLi.toLowerCase(), saved);
    byName.set(cleanName.toLowerCase(), saved);
  }

  // Re-score target to reflect updated buying committee coverage
  const allFresh = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allFresh);
  const updatedScore = scoreTargetOrCandidate({
    campaign: ctx.campaign,
    allItems: allFresh,
    targetId: input.targetId,
    config,
    historical,
  });

  audit(
    clientId,
    ctx.actor,
    `discover:committee:${input.targetId}:${added}added:${enrichedCount}enriched`,
  );

  return {
    added,
    updated,
    enrichedCount,
    sourcesChecked,
    contacts: touched,
    score: updatedScore.data.score,
  };
}

function handleSaveContact(ctx: Context, payload: unknown) {
  const input = parseInput(saveContactSchema, payload);
  assertNoSecrets(input.name, input.role, input.email, input.phone, input.linkedin, input.notes);

  if (input.email && !z.email().safeParse(input.email).success) {
    throw new Problem("Enter a valid contact email address.", 400);
  }
  const cleanLi = input.linkedin ? normalizeCitationUrl(input.linkedin) : "";
  if (input.linkedin && !cleanLi) {
    throw new Problem("Enter a valid https:// LinkedIn profile URL.", 400);
  }

  const clientId = ctx.campaign.id;
  const existing = input.id
    ? items(clientId, "contact").find((i) => i.id === input.id)
    : undefined;
  if (input.id && !existing) {
    throw new Problem("Contact not found.", 404);
  }

  const inferred = classifyCommitteeRole(input.role, ctx.campaign);
  const saved = put(
    clientId,
    {
      kind: "contact",
      targetId: input.targetId,
      title: input.name,
      status: input.status,
      data: {
        ...(existing?.data ?? {}),
        email: input.email.toLowerCase(),
        role: input.role,
        phone: input.phone,
        linkedin: cleanLi,
        committeeRole: input.committeeRole || inferred.committeeRole,
        seniority:
          input.seniority !== "unknown" ? input.seniority : inferred.seniority,
        verification:
          input.status === "verified"
            ? "verified"
            : asString(existing?.data.verification) || "manual",
        source: asString(existing?.data.source) || "manual",
        evidence: asString(existing?.data.evidence) || "Entered by Marvoz staff.",
        evidenceUrl: asString(existing?.data.evidenceUrl),
        notes: input.notes,
      },
    },
    existing?.id,
  );

  // Refresh score for target
  const allFresh = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allFresh);
  scoreTargetOrCandidate({
    campaign: ctx.campaign,
    allItems: allFresh,
    targetId: input.targetId,
    config,
    historical,
  });

  audit(clientId, ctx.actor, `discover:save_contact:${saved.id}`);
  return { contact: saved };
}

function handleRemoveContact(ctx: Context, payload: unknown) {
  const input = parseInput(removeItemSchema, payload);
  const clientId = ctx.campaign.id;
  const existing = items(clientId, "contact").find((i) => i.id === input.id);
  if (!existing) throw new Problem("Contact not found.", 404);
  remove(clientId, "contact", input.id);
  audit(clientId, ctx.actor, `discover:remove_contact:${input.id}`);
  return { removed: input.id };
}

async function handleMonitor(ctx: Context, payload: unknown) {
  const input = parseInput(monitorPayloadSchema, payload);
  assertNoSecrets(input.keywords);

  if (input.mode === "provider" || input.allowPaid) {
    assertAdmin(
      ctx,
      "Administrator access required for paid buying-signal monitoring.",
    );
  }

  const clientId = ctx.campaign.id;
  const target = ctx.campaign.targets.find((t) => t.id === input.targetId);
  if (!target) {
    throw new Problem("Campaign target not found for monitoring.", 404);
  }

  const checkPublicWeb = input.mode === "public_web" || input.mode === "auto";
  const allowPaid =
    ctx.role === "admin" &&
    (input.mode === "provider" || (input.mode === "auto" && input.allowPaid));

  let monitorItem: Item | undefined;
  if (input.createSchedule) {
    const nextDue = new Date(
      Date.now() + input.intervalHours * 3_600_000,
    ).toISOString();
    const existingMon = items(clientId, "signal_monitor").find(
      (m) => m.targetId === target.id,
    );
    if (
      existingMon &&
      ctx.role !== "admin" &&
      (asBoolean(existingMon.data.allowPaid) || asBoolean(existingMon.data.adminAuthorized))
    ) {
      throw new Problem(
        "Administrator access required to modify an admin-authorized paid monitor.",
        403,
      );
    }
    const adminAuthorized = ctx.role === "admin" && input.allowPaid;
    monitorItem = put(
      clientId,
      {
        kind: "signal_monitor",
        targetId: target.id,
        title: `Signal watch: ${target.company}`,
        status: "active",
        due: nextDue,
        data: {
          intervalHours: input.intervalHours,
          keywords: input.keywords,
          categories: input.categories ?? [],
          checkPublicWeb,
          allowPaid: adminAuthorized,
          adminAuthorized,
          authorizedBy: adminAuthorized ? ctx.actor : "",
          authorizedAt: adminAuthorized ? new Date().toISOString() : "",
          alertOnNewSignal: true,
          lastRunAt: new Date().toISOString(),
          lastRunSummary: "Scheduled via monitor action",
          lastSignalCount: 0,
          createdBy: asString(existingMon?.data.createdBy) || ctx.actor,
        },
      },
      existingMon?.id,
    );
  }

  const collected = await collectSignalsForTarget({
    ctx,
    target,
    keywords: input.keywords,
    categories: input.categories,
    checkPublicWeb,
    allowPaid,
    monitorId: monitorItem?.id,
  });

  const saved = saveUniqueSignals(clientId, collected.signals, true);

  if (monitorItem) {
    put(
      clientId,
      {
        kind: "signal_monitor",
        targetId: monitorItem.targetId,
        title: monitorItem.title,
        status: monitorItem.status,
        due: monitorItem.due,
        data: {
          ...monitorItem.data,
          lastRunAt: new Date().toISOString(),
          lastSignalCount: saved.created.length,
          lastRunSummary: `${saved.created.length} new signal(s) via ${collected.sourcesChecked.join(", ") || "local"}`,
        },
      },
      monitorItem.id,
    );
  }

  // Re-score target
  const allFresh = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allFresh);
  const scoreItem = scoreTargetOrCandidate({
    campaign: ctx.campaign,
    allItems: allFresh,
    targetId: target.id,
    config,
    historical,
  });

  audit(
    clientId,
    ctx.actor,
    `discover:monitor:${target.id}:${saved.created.length}new`,
  );

  return {
    targetId: target.id,
    created: saved.created.length,
    skippedDuplicates: saved.skipped,
    sourcesChecked: collected.sourcesChecked,
    paidUsed: collected.paidUsed,
    signals: saved.created,
    score: scoreItem.data.score,
    monitorId: monitorItem?.id || "",
  };
}

function handleSaveMonitor(ctx: Context, payload: unknown) {
  const input = parseInput(saveMonitorSchema, payload);
  assertNoSecrets(input.title, input.keywords);

  if (input.allowPaid) {
    assertAdmin(
      ctx,
      "Administrator access required to authorize paid scheduled signal monitoring.",
    );
  }

  const clientId = ctx.campaign.id;
  const existing = input.id
    ? items(clientId, "signal_monitor").find((m) => m.id === input.id)
    : undefined;
  if (input.id && !existing) {
    throw new Problem("Signal monitor not found.", 404);
  }
  if (
    existing &&
    ctx.role !== "admin" &&
    (asBoolean(existing.data.allowPaid) || asBoolean(existing.data.adminAuthorized))
  ) {
    throw new Problem(
      "Administrator access required to modify an admin-authorized paid monitor.",
      403,
    );
  }

  const nowIso = new Date().toISOString();
  const nextDue = new Date(
    Date.now() + input.intervalHours * 3_600_000,
  ).toISOString();
  const adminAuthorized = ctx.role === "admin" && input.allowPaid;

  const saved = put(
    clientId,
    {
      kind: "signal_monitor",
      targetId: input.targetId,
      title: input.title,
      status: input.active ? "active" : "paused",
      due: existing?.due && input.active ? existing.due : nextDue,
      data: {
        intervalHours: input.intervalHours,
        keywords: input.keywords,
        categories: input.categories,
        checkPublicWeb: input.checkPublicWeb,
        allowPaid: adminAuthorized,
        adminAuthorized,
        authorizedBy: adminAuthorized ? ctx.actor : "",
        authorizedAt: adminAuthorized ? nowIso : "",
        alertOnNewSignal: input.alertOnNewSignal,
        lastRunAt: asString(existing?.data.lastRunAt),
        lastRunSummary: asString(existing?.data.lastRunSummary) || "Scheduled",
        lastSignalCount: asNumber(existing?.data.lastSignalCount, 0),
        createdBy: asString(existing?.data.createdBy) || ctx.actor,
      },
    },
    existing?.id,
  );

  audit(clientId, ctx.actor, `discover:save_monitor:${saved.id}`);
  return { monitor: saved };
}

function handleToggleMonitor(ctx: Context, payload: unknown) {
  const input = parseInput(toggleMonitorSchema, payload);
  const clientId = ctx.campaign.id;
  const existing = items(clientId, "signal_monitor").find(
    (m) => m.id === input.id,
  );
  if (!existing) throw new Problem("Signal monitor not found.", 404);

  if (
    ctx.role !== "admin" &&
    (asBoolean(existing.data.allowPaid) || asBoolean(existing.data.adminAuthorized))
  ) {
    throw new Problem(
      "Administrator access required to change an admin-authorized paid monitor.",
      403,
    );
  }

  const intervalHours = Math.max(1, asNumber(existing.data.intervalHours, 24));
  const nextDue = input.active
    ? existing.due || new Date(Date.now() + intervalHours * 3_600_000).toISOString()
    : existing.due;

  const saved = put(
    clientId,
    {
      kind: "signal_monitor",
      targetId: existing.targetId,
      title: existing.title,
      status: input.active ? "active" : "paused",
      due: nextDue,
      data: existing.data,
    },
    existing.id,
  );

  audit(
    clientId,
    ctx.actor,
    `discover:toggle_monitor:${saved.id}:${saved.status}`,
  );
  return { monitor: saved };
}

function handleRemoveMonitor(ctx: Context, payload: unknown) {
  const input = parseInput(removeItemSchema, payload);
  const clientId = ctx.campaign.id;
  const existing = items(clientId, "signal_monitor").find(
    (m) => m.id === input.id,
  );
  if (!existing) throw new Problem("Signal monitor not found.", 404);
  if (
    ctx.role !== "admin" &&
    (asBoolean(existing.data.allowPaid) || asBoolean(existing.data.adminAuthorized))
  ) {
    throw new Problem(
      "Administrator access required to delete an admin-authorized paid monitor.",
      403,
    );
  }
  remove(clientId, "signal_monitor", input.id);
  audit(clientId, ctx.actor, `discover:remove_monitor:${input.id}`);
  return { removed: input.id };
}

async function runMonitorsInternal(
  ctx: Context,
  options: { monitorId?: string; force?: boolean; maxMonitors?: number },
): Promise<{ executed: number; signalsCreated: number; paidRuns: number }> {
  const clientId = ctx.campaign.id;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const monitors = items(clientId, "signal_monitor").filter((m) => {
    if (options.monitorId) return m.id === options.monitorId;
    if (m.status !== "active") return false;
    // Prevent managers from triggering or advancing admin-authorized paid schedules
    if (
      ctx.actor !== "system" &&
      ctx.role !== "admin" &&
      (asBoolean(m.data.allowPaid) || asBoolean(m.data.adminAuthorized))
    ) {
      return false;
    }
    if (options.force) return true;
    if (!m.due) return true;
    const dueMs = Date.parse(m.due);
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  });

  const cap = options.maxMonitors ?? monitors.length;
  let executed = 0;
  let signalsCreated = 0;
  let paidRuns = 0;
  const rescoreTargets = new Set<string>();

  for (const mon of monitors.slice(0, cap)) {
    const intervalHours = Math.max(1, Math.min(720, asNumber(mon.data.intervalHours, 24)));
    const keywords = asStringArray(mon.data.keywords);
    const categories = asStringArray(mon.data.categories).filter((c): c is SignalCategory =>
      (SIGNAL_CATEGORIES as readonly string[]).includes(c),
    );
    const checkPublicWeb = asBoolean(mon.data.checkPublicWeb, false);
    const alertOnNew = asBoolean(mon.data.alertOnNewSignal, true);

    // Paid execution strictly requires admin-authorized flag OR live admin caller.
    // Manager-created monitors NEVER have adminAuthorized=true and NEVER bypass spend gates.
    const adminAuthorized =
      asBoolean(mon.data.allowPaid, false) &&
      asBoolean(mon.data.adminAuthorized, false) &&
      asString(mon.data.authorizedBy).length > 0;
    const allowPaid =
      adminAuthorized && (ctx.actor === "system" || ctx.role === "admin");

    const targetsToCheck = mon.targetId
      ? ctx.campaign.targets.filter((t) => t.id === mon.targetId && t.review !== "Excluded")
      : ctx.campaign.targets.filter((t) => t.review !== "Excluded").slice(0, 5);

    let monSignals = 0;
    const sourcesUsed = new Set<string>();

    for (const target of targetsToCheck) {
      const res = await collectSignalsForTarget({
        ctx,
        target,
        keywords,
        categories: categories.length ? categories : undefined,
        checkPublicWeb,
        allowPaid,
        monitorId: mon.id,
      });
      if (res.paidUsed) paidRuns++;
      for (const s of res.sourcesChecked) sourcesUsed.add(s);

      const saved = saveUniqueSignals(clientId, res.signals, alertOnNew);
      monSignals += saved.created.length;
      if (saved.created.length > 0) {
        rescoreTargets.add(target.id);
      }
    }

    const nextDue = new Date(nowMs + intervalHours * 3_600_000).toISOString();
    put(
      clientId,
      {
        kind: "signal_monitor",
        targetId: mon.targetId,
        title: mon.title,
        status: mon.status,
        due: nextDue,
        data: {
          ...mon.data,
          lastRunAt: nowIso,
          lastSignalCount: monSignals,
          lastRunSummary: `${monSignals} new signal(s) across ${targetsToCheck.length} account(s) [${Array.from(sourcesUsed).join(", ") || "local"}]`,
        },
      },
      mon.id,
    );

    executed++;
    signalsCreated += monSignals;
  }

  if (rescoreTargets.size > 0) {
    const allFresh = items(clientId);
    const { config } = loadScoreConfig(clientId);
    const historical = trainHistoricalModel(ctx.campaign, allFresh);
    for (const tid of rescoreTargets) {
      scoreTargetOrCandidate({
        campaign: ctx.campaign,
        allItems: allFresh,
        targetId: tid,
        config,
        historical,
        nowMs,
      });
    }
  }

  return { executed, signalsCreated, paidRuns };
}

async function handleRunMonitors(ctx: Context, payload: unknown) {
  const input = parseInput(runMonitorsSchema, payload);
  if (input.monitorId) {
    const mon = items(ctx.campaign.id, "signal_monitor").find(
      (m) => m.id === input.monitorId,
    );
    if (!mon) throw new Problem("Signal monitor not found.", 404);
    if (asBoolean(mon.data.allowPaid) && ctx.role !== "admin") {
      throw new Problem(
        "Administrator access required to manually run a paid signal monitor.",
        403,
      );
    }
  }
  const result = await runMonitorsInternal(ctx, {
    monitorId: input.monitorId || undefined,
    force: input.force || Boolean(input.monitorId),
  });
  audit(
    ctx.campaign.id,
    ctx.actor,
    `discover:run_monitors:${result.executed}:${result.signalsCreated}new`,
  );
  return result;
}

function handleAddSignal(ctx: Context, payload: unknown) {
  const input = parseInput(addSignalSchema, payload);
  assertNoSecrets(input.title, input.url, input.evidence);

  const clientId = ctx.campaign.id;
  if (input.url && !normalizeCitationUrl(input.url)) {
    throw new Problem("Citation URL must be a valid public https:// URL.", 400);
  }
  const observedAt =
    input.observedAt && Number.isFinite(Date.parse(input.observedAt))
      ? new Date(Date.parse(input.observedAt)).toISOString()
      : new Date().toISOString();

  const saved = saveUniqueSignals(
    clientId,
    [
      {
        targetId: input.targetId,
        title: input.title,
        url: input.url,
        evidence: input.evidence,
        observedAt,
        category: input.category,
        severity: input.severity,
        source: "manual",
      },
    ],
    true,
  );

  if (saved.created.length === 0) {
    throw new Problem("An identical buying signal is already recorded.", 409);
  }

  if (input.targetId) {
    const allFresh = items(clientId);
    const { config } = loadScoreConfig(clientId);
    const historical = trainHistoricalModel(ctx.campaign, allFresh);
    scoreTargetOrCandidate({
      campaign: ctx.campaign,
      allItems: allFresh,
      targetId: input.targetId,
      config,
      historical,
    });
  }

  audit(clientId, ctx.actor, `discover:add_signal:${saved.created[0].id}`);
  return { signal: saved.created[0] };
}

function handleUpdateSignal(ctx: Context, payload: unknown) {
  const input = parseInput(updateSignalSchema, payload);
  assertNoSecrets(input.taskNote);

  const clientId = ctx.campaign.id;
  const sig = items(clientId, "signal").find((s) => s.id === input.id);
  if (!sig) throw new Problem("Signal not found.", 404);

  const updated = put(
    clientId,
    {
      kind: "signal",
      targetId: sig.targetId,
      title: sig.title,
      status: input.status,
      due: sig.due,
      data: {
        ...sig.data,
        acknowledgedBy: ctx.actor,
      },
    },
    sig.id,
  );

  let task: Item | null = null;
  if (input.createTask) {
    task = put(clientId, {
      kind: "task",
      targetId: sig.targetId,
      title: `Act on signal: ${sig.title}`.slice(0, 480),
      status: "open",
      due: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      data: {
        owner: "staff",
        note:
          input.taskNote ||
          `${asString(sig.data.evidence)} ${asString(sig.data.url)}`.trim(),
        signalId: sig.id,
      },
    });
  }

  if (sig.targetId && input.status === "dismissed") {
    const allFresh = items(clientId);
    const { config } = loadScoreConfig(clientId);
    const historical = trainHistoricalModel(ctx.campaign, allFresh);
    scoreTargetOrCandidate({
      campaign: ctx.campaign,
      allItems: allFresh,
      targetId: sig.targetId,
      config,
      historical,
    });
  }

  audit(clientId, ctx.actor, `discover:signal:${input.status}:${sig.id}`);
  return { signal: updated, task };
}

function handleScore(ctx: Context, payload: unknown) {
  const input = parseInput(scorePayloadSchema, payload);
  const clientId = ctx.campaign.id;
  const allItems = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allItems);

  if (input.targetId) {
    const scored = scoreTargetOrCandidate({
      campaign: ctx.campaign,
      allItems,
      targetId: input.targetId,
      config,
      historical,
    });
    audit(clientId, ctx.actor, `discover:score:${input.targetId}:${scored.data.score}`);
    return {
      score: scored,
      historicalModel: historical.summary,
    };
  }

  if (!input.all) {
    throw new Problem("Provide targetId or set all=true to score all campaign targets.", 400);
  }

  const results: Item[] = [];
  for (const target of ctx.campaign.targets) {
    const scored = scoreTargetOrCandidate({
      campaign: ctx.campaign,
      allItems,
      targetId: target.id,
      config,
      historical,
    });
    results.push(scored);
  }

  audit(clientId, ctx.actor, `discover:score_all:${results.length}`);
  return {
    scoredCount: results.length,
    scores: results,
    historicalModel: historical.summary,
  };
}

function handleSaveScoreConfig(ctx: Context, payload: unknown) {
  const input = parseInput(saveScoreConfigSchema, payload);
  const sum =
    input.weights.icpFit +
    input.weights.signals +
    input.weights.committee +
    input.weights.momentum +
    input.weights.knowledge +
    input.weights.lookalike;
  if (sum <= 0) {
    throw new Problem("At least one scoring weight must be greater than zero.", 400);
  }

  const clientId = ctx.campaign.id;
  const current = loadScoreConfig(clientId);
  const nextVersion = current.itemId ? current.config.version + 1 : 1;
  const nowIso = new Date().toISOString();

  const nextCategoryWeights: Record<SignalCategory, number> = {
    ...current.config.categoryWeights,
    ...(input.categoryWeights ?? {}),
  };

  const nextConfig: ScoreConfig = {
    version: nextVersion,
    weights: input.weights,
    recencyHalfLifeDays: input.recencyHalfLifeDays,
    staleAfterDays: input.staleAfterDays,
    historicalMaxImpact: input.historicalMaxImpact,
    minAlertScore: input.minAlertScore,
    categoryWeights: nextCategoryWeights,
    updatedBy: ctx.actor,
    updatedAt: nowIso,
  };

  put(
    clientId,
    {
      kind: "score_config",
      title: "Account Scoring Model",
      status: "active",
      data: nextConfig as unknown as Record<string, unknown>,
    },
    current.itemId,
  );

  let rescored = 0;
  if (input.rescoreAll) {
    const allItems = items(clientId);
    const historical = trainHistoricalModel(ctx.campaign, allItems);
    for (const target of ctx.campaign.targets) {
      scoreTargetOrCandidate({
        campaign: ctx.campaign,
        allItems,
        targetId: target.id,
        config: nextConfig,
        historical,
      });
      rescored++;
    }
  }

  audit(clientId, ctx.actor, `discover:score_config:v${nextVersion}`);
  return { scoreConfig: nextConfig, rescored };
}

function handleImportDormant(ctx: Context, payload: unknown) {
  const input = parseInput(importDormantSchema, payload);
  assertNoSecrets(
    input.csvText,
    input.lead?.company,
    input.lead?.website,
    input.lead?.contactName,
    input.lead?.contactEmail,
    input.lead?.note,
  );

  const clientId = ctx.campaign.id;
  const existingDormantItems = items(clientId, "dormant");
  const existingKeys = new Set<string>();
  for (const d of ctx.campaign.intake?.answers.outbound.dormantLeads ?? []) {
    existingKeys.add(`${d.company.toLowerCase()}|${sourceDomain(d.website)}`);
  }
  for (const item of existingDormantItems) {
    existingKeys.add(
      `${item.title.toLowerCase()}|${sourceDomain(asString(item.data.website))}`,
    );
  }

  const parsedLeads: DormantLead[] = [];
  if (input.csvText.trim()) {
    const res = parseDormantLeadsCsv(input.csvText, []);
    parsedLeads.push(...res.leads);
  }
  if (input.lead) {
    const norm = input.lead.website
      ? normalizeWebsiteUrl(input.lead.website)
      : null;
    parsedLeads.push({
      id: `manual-${Date.now()}`,
      company: input.lead.company,
      website: norm?.url || input.lead.website,
      contactName: input.lead.contactName,
      contactEmail: input.lead.contactEmail.toLowerCase(),
      source: input.lead.source,
      note: input.lead.note,
    });
  }

  if (parsedLeads.length === 0) {
    throw new Problem("Provide valid dormant lead rows or fields to import.", 400);
  }

  const created: Item[] = [];
  let skippedDuplicates = 0;

  for (const lead of parsedLeads.slice(0, 60)) {
    const dom = sourceDomain(lead.website);
    const key = `${lead.company.toLowerCase()}|${dom}`;
    if (existingKeys.has(key)) {
      skippedDuplicates++;
      continue;
    }
    existingKeys.add(key);

    const excludedMatch = matchesExclusion(
      ctx.campaign.exclusions,
      lead.company,
      lead.website,
    );

    const saved = put(clientId, {
      kind: "dormant",
      title: lead.company,
      status: "dormant",
      data: {
        leadId: lead.id,
        website: lead.website,
        domain: dom,
        contactName: lead.contactName,
        contactEmail: lead.contactEmail.toLowerCase(),
        source: lead.source,
        note: lead.note,
        excludedMatch,
        recoveredAt: "",
        messageId: "",
      },
    });
    created.push(saved);
  }

  audit(clientId, ctx.actor, `discover:import_dormant:${created.length}`);
  return { added: created.length, skippedDuplicates, items: created };
}

function buildDormantRecoveryDraft(
  campaign: Campaign,
  lead: {
    company: string;
    contactName: string;
    source: string;
    note: string;
  },
  customAngle: string,
): { subject: string; body: string } {
  const clientName = campaignDisplayName(campaign);
  const firstName =
    lead.contactName.trim().split(/\s+/)[0] || "there";
  const kb = knowledgeFor(
    campaign.id,
    `${lead.company} ${lead.note} ${campaign.offer}`,
  );
  const proofSnippet = campaign.proof
    ? cleanText(campaign.proof, 200)
    : kb
      ? "recent verified client delivery outcomes"
      : "";
  const angle =
    customAngle ||
    lead.note ||
    (lead.source
      ? `your earlier enquiry via ${lead.source}`
      : "our earlier conversation");

  const subject = `Reconnecting on ${lead.company} & ${clientName}`;
  const lines = [
    `Hi ${firstName},`,
    "",
    `I am reaching back out regarding ${angle}.`,
    campaign.offer
      ? `${clientName} continues to help teams with ${cleanText(campaign.offer, 220)}.`
      : `${clientName} has new capacity available this quarter.`,
    proofSnippet ? `Recent proof: ${proofSnippet}.` : "",
    "Is this back on your team's active roadmap, or would a quick 15-minute technical check-in be useful?",
    "",
    `Best regards,`,
    campaign.owner || `${clientName} GTM Team`,
  ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  return { subject, body: lines.join("\n") };
}

function handleRecoverDormant(ctx: Context, payload: unknown) {
  const input = parseInput(recoverDormantSchema, payload);
  assertNoSecrets(input.customAngle);

  const clientId = ctx.campaign.id;
  const dormantItems = items(clientId, "dormant");
  const dormantItemById = new Map<string, Item>();
  for (const di of dormantItems) {
    dormantItemById.set(di.id, di);
    const lid = asString(di.data.leadId);
    if (lid) dormantItemById.set(lid, di);
  }
  const intakeDormantById = new Map(
    (ctx.campaign.intake?.answers.outbound.dormantLeads ?? []).map((d) => [d.id, d]),
  );

  type ResolvedLead = {
    sourceKey: string;
    dormantItem?: Item;
    lead: DormantLead;
  };

  const resolved: ResolvedLead[] = [];
  for (const id of input.leadIds) {
    const item = dormantItemById.get(id);
    if (item) {
      resolved.push({
        sourceKey: item.id,
        dormantItem: item,
        lead: {
          id: asString(item.data.leadId) || item.id,
          company: item.title,
          website: asString(item.data.website),
          contactName: asString(item.data.contactName),
          contactEmail: asString(item.data.contactEmail),
          source: asString(item.data.source),
          note: asString(item.data.note),
        },
      });
      continue;
    }
    const intakeLead = intakeDormantById.get(id);
    if (intakeLead) {
      resolved.push({ sourceKey: intakeLead.id, lead: intakeLead });
      continue;
    }
    throw new Problem(`Dormant lead not found (${id}).`, 404);
  }

  const recovered: Array<{
    leadId: string;
    company: string;
    targetId: string;
    contactId: string;
    signalId: string;
    messageId: string;
    approvalId: string;
    taskId: string;
  }> = [];
  const skipped: Array<{ leadId: string; company: string; reason: string }> = [];

  // Phase 1: Ensure targets exist in campaign (respecting exclusions & domain dedupe)
  const targetIdByLeadKey = new Map<string, string>();
  const updatedCampaign = updateCampaign(clientId, (current) => {
    const nextTargets = [...current.targets];
    for (const entry of resolved) {
      const { lead } = entry;
      const norm = normalizeWebsiteUrl(lead.website);
      if (!norm) {
        skipped.push({
          leadId: lead.id,
          company: lead.company,
          reason: "Dormant lead requires a valid public website URL.",
        });
        continue;
      }
      const b2b = validateB2BDomain(norm.domain);
      if (!b2b.allowed) {
        skipped.push({
          leadId: lead.id,
          company: lead.company,
          reason: b2b.reason || "Invalid B2B domain.",
        });
        continue;
      }
      if (matchesExclusion(current.exclusions, lead.company, norm.url)) {
        skipped.push({
          leadId: lead.id,
          company: lead.company,
          reason: "Blocked by client exclusion list.",
        });
        continue;
      }

      const existingTarget = nextTargets.find(
        (t) => sourceDomain(t.source) === norm.domain,
      );
      if (existingTarget) {
        if (existingTarget.review === "Excluded") {
          skipped.push({
            leadId: lead.id,
            company: lead.company,
            reason: "Existing campaign target is marked Excluded.",
          });
          continue;
        }
        targetIdByLeadKey.set(entry.sourceKey, existingTarget.id);
        continue;
      }

      if (nextTargets.length >= 200) {
        skipped.push({
          leadId: lead.id,
          company: lead.company,
          reason: "Campaign reached maximum 200 targets.",
        });
        continue;
      }

      const built = targetFromDormantLead(
        { ...lead, website: norm.url },
        clientId,
        nextTargets,
      );
      if (!built) {
        skipped.push({
          leadId: lead.id,
          company: lead.company,
          reason: "Could not convert dormant lead into target.",
        });
        continue;
      }
      nextTargets.push(built);
      targetIdByLeadKey.set(entry.sourceKey, built.id);
    }
    return { ...current, targets: nextTargets };
  });

  // Phase 2: Create contact, cited signal, draft engagement message (never sent!), optional approval/task, score
  const nowIso = new Date().toISOString();
  const { config } = loadScoreConfig(clientId);

  for (const entry of resolved) {
    const targetId = targetIdByLeadKey.get(entry.sourceKey);
    if (!targetId) continue;
    const { lead } = entry;

    // Contact
    let contactId = "";
    if (lead.contactName || lead.contactEmail) {
      const existingContact = items(clientId, "contact").find(
        (c) =>
          c.targetId === targetId &&
          ((lead.contactEmail &&
            asString(c.data.email).toLowerCase() ===
              lead.contactEmail.toLowerCase()) ||
            c.title.toLowerCase() === lead.contactName.toLowerCase()),
      );
      const cSaved = put(
        clientId,
        {
          kind: "contact",
          targetId,
          title: lead.contactName || lead.contactEmail.split("@")[0] || lead.company,
          status: existingContact?.status || "identified",
          data: {
            ...(existingContact?.data ?? {}),
            email: lead.contactEmail.toLowerCase(),
            role: asString(existingContact?.data.role) || "Prior Enquiry Contact",
            phone: asString(existingContact?.data.phone),
            linkedin: asString(existingContact?.data.linkedin),
            committeeRole: asString(existingContact?.data.committeeRole) || "champion",
            seniority: asString(existingContact?.data.seniority) || "unknown",
            verification: asString(existingContact?.data.verification) || "unverified",
            source: "dormant_lead",
            evidence: lead.note || `Dormant lead from ${lead.source || "intake"}`,
            evidenceUrl: normalizeCitationUrl(lead.website),
            notes: asString(existingContact?.data.notes),
          },
        },
        existingContact?.id,
      );
      contactId = cSaved.id;
    }

    // Cited signal
    const sigRes = saveUniqueSignals(
      clientId,
      [
        {
          targetId,
          title: `Dormant lead reactivated: ${lead.company}`,
          url: lead.website,
          evidence:
            [
              lead.source ? `Original source: ${lead.source}.` : "",
              lead.note || "Queued for engagement reactivation.",
            ]
              .filter(Boolean)
              .join(" "),
          observedAt: nowIso,
          category: "dormant_recovery",
          severity: "high",
          source: "dormant_lead",
        },
      ],
      true,
    );
    const signalId = sigRes.created[0]?.id || "";

    // Draft message for Engagement (strictly status='draft', NEVER auto-sent!).
    // Staff route to Engage to request internal send approval via Engage's request_approval contract.
    const draftCopy = buildDormantRecoveryDraft(
      updatedCampaign,
      lead,
      input.customAngle,
    );
    const msgItem = put(clientId, {
      kind: "message",
      targetId,
      title: `Dormant recovery draft — ${lead.company}`,
      status: "draft",
      data: {
        channel: input.channel,
        messageType: "outreach",
        email: lead.contactEmail.toLowerCase(),
        subject: draftCopy.subject,
        body: draftCopy.body,
        intent: "dormant_recovery",
        requiresApproval: true,
        recoveredLeadId: lead.id,
        contactId,
      },
    });

    // Optional client-facing copy approval via Delivery / Client Portal contract
    // (never creates orphan internal approvals).
    let approvalId = "";
    if (input.createApproval) {
      const copyPreview = draftCopy.body.slice(0, 4000);
      const snapshot = computeApprovalSnapshot({
        campaign: updatedCampaign,
        allItems: items(clientId),
        category: "message",
        targetId,
        assetKind: "message",
        assetId: msgItem.id,
        copy: copyPreview,
      });
      const appr = put(clientId, {
        kind: "approval",
        targetId,
        title: `Approve dormant reactivation copy: ${lead.company}`,
        status: "pending",
        data: {
          audience: "client",
          clientVisible: true,
          internal: false,
          category: "message",
          assetKind: "message",
          assetId: msgItem.id,
          copy: copyPreview,
          note: `Please review the dormant reactivation ${input.channel} copy for ${lead.company}${lead.contactName ? ` (${lead.contactName})` : ""} before staff requests send approval in Engage.`,
          reason: "",
          ...snapshot,
          requestedBy: ctx.actor,
          requestedAt: nowIso,
          feedback: [],
        },
      });
      approvalId = appr.id;
    }

    let taskId = "";
    if (input.createTask) {
      const tsk = put(clientId, {
        kind: "task",
        targetId,
        title: `Review & request Engage send approval for ${lead.company}`,
        status: "open",
        due: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
        data: {
          owner: "staff",
          note: `Dormant recovery draft created in Engage (${input.channel}). Open Engage to review copy and trigger Engage's request_approval workflow before sending.${approvalId ? " Client copy approval also queued in Delivery." : ""}`,
          messageId: msgItem.id,
          ...(approvalId ? { deliveryApprovalId: approvalId } : {}),
        },
      });
      taskId = tsk.id;
    }

    // Mark dormant item as recovered if stored as an item
    if (entry.dormantItem) {
      put(
        clientId,
        {
          kind: "dormant",
          title: entry.dormantItem.title,
          targetId,
          status: "recovered",
          due: entry.dormantItem.due,
          data: {
            ...entry.dormantItem.data,
            recoveredAt: nowIso,
            messageId: msgItem.id,
          },
        },
        entry.dormantItem.id,
      );
    }

    // Compute fresh score
    const allFresh = items(clientId);
    const historical = trainHistoricalModel(updatedCampaign, allFresh);
    scoreTargetOrCandidate({
      campaign: updatedCampaign,
      allItems: allFresh,
      targetId,
      config,
      historical,
    });

    recovered.push({
      leadId: lead.id,
      company: lead.company,
      targetId,
      contactId,
      signalId,
      messageId: msgItem.id,
      approvalId,
      taskId,
    });
  }

  audit(clientId, ctx.actor, `discover:recover_dormant:${recovered.length}`);
  return { recovered, skipped };
}

// ---------------------------------------------------------------------------
// Public Section Executor & Scheduled Tick
// ---------------------------------------------------------------------------

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  assertStaff(ctx);

  switch (action) {
    case "status":
    case "overview":
      return handleStatus(ctx);
    case "search":
      return handleSearch(ctx, payload);
    case "add_candidates":
      return handleAddCandidates(ctx, payload);
    case "review_candidate":
      return handleReviewCandidate(ctx, payload);
    case "remove_candidate": {
      const input = parseInput(removeItemSchema, payload);
      remove(ctx.campaign.id, "candidate", input.id);
      audit(ctx.campaign.id, ctx.actor, `discover:remove_candidate:${input.id}`);
      return { removed: input.id };
    }
    case "dedupe_candidates":
      return handleDedupeCandidates(ctx);
    case "push_campaign":
      return handlePushCampaign(ctx, payload);
    case "push_research":
      return handlePushResearch(ctx, payload);
    case "discover_committee":
      return handleDiscoverCommittee(ctx, payload);
    case "save_contact":
      return handleSaveContact(ctx, payload);
    case "remove_contact":
      return handleRemoveContact(ctx, payload);
    case "monitor":
      return handleMonitor(ctx, payload);
    case "save_monitor":
      return handleSaveMonitor(ctx, payload);
    case "toggle_monitor":
      return handleToggleMonitor(ctx, payload);
    case "remove_monitor":
      return handleRemoveMonitor(ctx, payload);
    case "run_monitors":
      return handleRunMonitors(ctx, payload);
    case "add_signal":
      return handleAddSignal(ctx, payload);
    case "update_signal":
      return handleUpdateSignal(ctx, payload);
    case "score":
      return handleScore(ctx, payload);
    case "save_score_config":
      return handleSaveScoreConfig(ctx, payload);
    case "import_dormant":
      return handleImportDormant(ctx, payload);
    case "recover_dormant":
      return handleRecoverDormant(ctx, payload);
    default:
      throw new Problem(`Unknown discover action: ${action}`, 400);
  }
}

/**
 * Scheduled per-minute worker hook (ctx.actor='system', ctx.role='manager').
 * Strictly zero-cost by default: only executes due active monitors (and paid
 * providers ONLY when explicitly admin-authorized on that monitor), plus $0
 * local recency decay refresh on scores older than 24 hours.
 */
export async function tick(ctx: Context): Promise<void> {
  if (!ctx?.campaign?.id) return;
  const clientId = ctx.campaign.id;
  const nowMs = Date.now();

  // 1. Run due scheduled buying-signal monitors (bounded, zero cost by default)
  const monResult = await runMonitorsInternal(ctx, {
    force: false,
    maxMonitors: MAX_TICK_MONITORS,
  });
  if (monResult.executed > 0) {
    audit(
      clientId,
      ctx.actor,
      `discover:tick:monitors:${monResult.executed}:${monResult.signalsCreated}new`,
    );
  }

  // 2. Refresh recency decay on aged existing scores ($0 local compute only)
  const existingScores = items(clientId, "score");
  if (existingScores.length === 0) return;

  const staleScores = existingScores.filter((s) => {
    const computedAt = Date.parse(asString(s.data.computedAt) || s.updatedAt);
    return !Number.isFinite(computedAt) || nowMs - computedAt >= SCORE_REFRESH_AGE_MS;
  });

  if (staleScores.length === 0) return;

  const allItems = items(clientId);
  const { config } = loadScoreConfig(clientId);
  const historical = trainHistoricalModel(ctx.campaign, allItems);
  let refreshed = 0;

  for (const s of staleScores.slice(0, MAX_TICK_SCORE_REFRESH)) {
    if (!s.targetId) continue;
    const existsTarget = ctx.campaign.targets.some((t) => t.id === s.targetId);
    const existsCand = allItems.some(
      (i) => i.kind === "candidate" && i.id === s.targetId,
    );
    if (!existsTarget && !existsCand) continue;
    scoreTargetOrCandidate({
      campaign: ctx.campaign,
      allItems,
      targetId: s.targetId,
      config,
      historical,
      nowMs,
    });
    refreshed++;
  }

  if (refreshed > 0) {
    audit(clientId, ctx.actor, `discover:tick:rescore:${refreshed}`);
  }
}
