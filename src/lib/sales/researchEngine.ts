import { load as loadHtml } from "cheerio";
import { estimateCostUsd, getAiConfig } from "../aiConfig";
import { extractRootDomain } from "../analyzers/resolve";
import { fetchPageHtml } from "../analyzers/websiteInfo";
import {
  runEmailWaterfall,
  type EmailWaterfallResult,
} from "../emailWaterfall";
import {
  runFreePublicConnector,
  runVendorOrHttpColumn,
  splitFullName,
  type ApiFetchLike,
  type DnsLookupLike,
} from "../dataVendors";
import { AiUnavailable, generate } from "../gemini";
import { googleProfiles } from "../serpApi";
import { siteCrawl } from "../siteCrawl";
import { geminiKey, providerKey, validKey } from "../vault";
import { webSearch } from "../webSearch";
import { campaignDisplayName, type Campaign } from "./campaign";
import {
  buildDeterministicPromptDraft,
  defaultEmptyCell,
  evaluateColumnCondition,
  interpolateResearchPrompt,
  promptDraftSchema,
  type ResearchCell,
  type ResearchCitation,
  type ResearchColumn,
  type ResearchPerson,
  type ResearchTraceStep,
  type ColumnOutputType,
  type PromptDraft,
} from "./researchTable";
import { companyFields, publicUrl } from "./research";

export interface SearchHit {
  url: string;
  title: string;
  description: string;
}

export interface ResearchEngineDeps {
  fetchPage?: (url: string) => Promise<{
    ok: boolean;
    url: string;
    html: string;
    markdown?: string;
  }>;
  searchWeb?: (query: string) => Promise<{
    provider: string;
    hits: SearchHit[];
  }>;
  generateJson?: (params: {
    prompt: string;
    model: string;
    useSearchGrounding: boolean;
  }) => Promise<{
    text: string;
    tokens: number;
    costUsd: number;
    groundingUrls?: Array<{ url: string; title: string }>;
  }>;
  emailLookup?: (input: {
    domain: string;
    fullName?: string;
    roleHint?: string;
  }) => Promise<EmailWaterfallResult>;
  apiFetch?: ApiFetchLike;
  dnsLookup?: DnsLookupLike;
}

interface EvidenceSource {
  index: number;
  url: string;
  title: string;
  text: string;
  kind: "site" | "subpage" | "search";
}

interface SiteCacheEntry {
  homeUrl: string;
  homeHtml?: string;
  sources: EvidenceSource[];
  links: Array<{ url: string; text: string }>;
  fetchedUrls: Set<string>;
}

const cleanText = (s: string) => s.replace(/\s+/g, " ").trim();

function extractPageDetails(
  html: string,
  baseUrl: string,
  markdown?: string,
): {
  title: string;
  text: string;
  internalLinks: Array<{ url: string; text: string }>;
} {
  const $ = loadHtml(html || "");
  const title = cleanText(
    $("title").first().text() || $("h1").first().text() || baseUrl,
  ).slice(0, 180);

  const root = extractRootDomain(new URL(baseUrl).hostname);
  const internalLinks: Array<{ url: string; text: string }> = [];
  const seen = new Set<string>([baseUrl.replace(/\/$/, "")]);

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (
      !href ||
      href.startsWith("#") ||
      /^(mailto:|tel:|javascript:)/i.test(href)
    )
      return;
    try {
      const u = new URL(href, baseUrl);
      if (
        !["http:", "https:"].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.port ||
        extractRootDomain(u.hostname) !== root
      )
        return;
      const cleanHref = (u.origin + u.pathname).replace(/\/$/, "");
      if (
        seen.has(cleanHref) ||
        /\.(pdf|jpg|jpeg|png|webp|svg|zip|mp4)$/i.test(cleanHref)
      )
        return;
      seen.add(cleanHref);
      const anchorText = cleanText($(el).text()).slice(0, 100);
      internalLinks.push({ url: u.origin + u.pathname, text: anchorText });
    } catch {
      // ignore invalid URLs
    }
  });

  if (markdown && markdown.trim().length > 200) {
    return {
      title,
      text: cleanText(markdown).slice(0, 3500),
      internalLinks,
    };
  }

  $("script, style, noscript, svg").remove();
  const metaDesc = cleanText(
    $('meta[name="description"]').attr("content") || "",
  );
  const body = cleanText($("body").text());
  const combined = cleanText([metaDesc, body].filter(Boolean).join(" — "));
  return {
    title,
    text: combined.slice(0, 3500),
    internalLinks,
  };
}

const HIGH_SIGNAL_PATHS = [
  "product",
  "solution",
  "capabilit",
  "service",
  "industr",
  "application",
  "career",
  "job",
  "news",
  "press",
  "blog",
  "about",
  "team",
  "leadership",
  "case-stud",
  "customer",
  "certif",
  "manufacturing",
  "engineering",
];

function rankCandidateLinks(
  links: Array<{ url: string; text: string }>,
  promptText: string,
  maxLinks: number,
): string[] {
  const promptWords = promptText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  const scored = links.map((link) => {
    const hay = (link.url + " " + link.text).toLowerCase();
    let score = 0;
    for (const pat of HIGH_SIGNAL_PATHS) {
      if (hay.includes(pat)) score += 3;
    }
    for (const w of promptWords) {
      if (hay.includes(w)) score += 2;
    }
    return { url: link.url, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .filter((s) => s.score > 0)
    .slice(0, maxLinks)
    .map((s) => s.url);
}

function buildSearchQuery(
  company: string,
  domain: string,
  col: ResearchColumn,
  campaign?: Campaign | null,
): string {
  const safeCompany = `"${company.replace(/["\r\n]/g, " ").trim()}"`;
  if (col.kind === "decision_maker") {
    const roleTerms = (
      campaign?.roles || "VP Engineering, CTO, Head of Operations"
    )
      .split(/[,/|·]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((r) => `"${r}"`)
      .join(" OR ");
    return `site:linkedin.com/in ${safeCompany} (${roleTerms || '"VP" OR "Director" OR "Head"'})`;
  }
  const keywords = col.prompt
    .replace(/\{\{[^}]+\}\}/g, " ")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 5 &&
        !/^(research|whether|determine|extract|specific|company|website|concise|question|active|recent|matches)$/i.test(
          w,
        ),
    )
    .slice(0, 5)
    .join(" ");
  return `${safeCompany} ${domain} ${keywords}`.trim();
}

function coerceTypedValue(
  raw: unknown,
  outputType: ColumnOutputType,
): { value: string | number | boolean | null; displayValue: string } {
  if (raw === null || raw === undefined) {
    return { value: null, displayValue: "" };
  }
  if (outputType === "boolean") {
    const boolVal =
      typeof raw === "boolean"
        ? raw
        : /^(true|yes|1|match|fit)$/i.test(String(raw).trim());
    return { value: boolVal, displayValue: boolVal ? "Yes" : "No" };
  }
  if (outputType === "number") {
    const n =
      typeof raw === "number"
        ? raw
        : Number(String(raw).replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(n)) {
      return { value: n, displayValue: String(n) };
    }
    return { value: null, displayValue: String(raw).slice(0, 200) };
  }
  if (outputType === "url") {
    const s = String(raw).trim();
    const u = publicUrl(s);
    return {
      value: u ? u.href : s.slice(0, 500),
      displayValue: u ? u.href : s.slice(0, 500),
    };
  }
  const text = String(raw).trim().slice(0, 4000);
  return { value: text, displayValue: text };
}

function parseJsonPayload(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        const parsed = JSON.parse(cleaned.slice(first, last + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildValidatedCitations(
  sourceIndexes: unknown,
  quoteRaw: unknown,
  sources: EvidenceSource[],
  groundingUrls?: Array<{ url: string; title: string }>,
): ResearchCitation[] {
  const byIndex = new Map(sources.map((s) => [s.index, s]));
  const quote =
    typeof quoteRaw === "string" ? cleanText(quoteRaw).slice(0, 380) : "";
  const out: ResearchCitation[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(sourceIndexes)) {
    for (const idx of sourceIndexes) {
      const n = Number(idx);
      const src = byIndex.get(n);
      if (src && publicUrl(src.url) && !seenUrls.has(src.url)) {
        seenUrls.add(src.url);
        out.push({
          url: src.url,
          title: src.title.slice(0, 180) || src.url,
          quote: quote || src.text.slice(0, 220),
        });
      }
    }
  }

  for (const g of groundingUrls || []) {
    if (out.length >= 4) break;
    if (publicUrl(g.url) && !seenUrls.has(g.url)) {
      seenUrls.add(g.url);
      out.push({
        url: g.url,
        title: cleanText(g.title || g.url).slice(0, 180),
        quote: quote || "Grounded via Google Search.",
      });
    }
  }

  if (out.length === 0 && sources.length > 0) {
    const first = sources[0];
    if (publicUrl(first.url)) {
      out.push({
        url: first.url,
        title: first.title.slice(0, 180) || first.url,
        quote: quote || first.text.slice(0, 220),
      });
    }
  }

  return out.slice(0, 6);
}

function deterministicFallbackExtraction(
  row: { company: string; website: string; domain: string },
  col: ResearchColumn,
  promptText: string,
  sources: EvidenceSource[],
  campaign?: Campaign | null,
): {
  value: string | number | boolean | null;
  displayValue: string;
  fields: Record<string, string | number | boolean | null>;
  confidence: ResearchCell["confidence"];
  citations: ResearchCitation[];
  person: ResearchPerson | null;
} {
  const combined = sources.map((s) => s.text).join(" \n ");
  const firstCitation = sources[0]
    ? [
        {
          url: sources[0].url,
          title: sources[0].title,
          quote: sources[0].text.slice(0, 220),
        },
      ]
    : [];

  if (col.kind === "decision_maker") {
    const linkedInHit = sources.find((s) => /linkedin\.com\/in\//i.test(s.url));
    if (linkedInHit) {
      const parts = linkedInHit.title.split(/\s*[-|–]\s*/);
      const fullName = cleanText(parts[0] || "Decision Maker").slice(0, 100);
      const title = cleanText(parts[1] || campaign?.roles || "").slice(0, 120);
      return {
        value: `${fullName}${title ? ` — ${title}` : ""}`,
        displayValue: `${fullName}${title ? ` — ${title}` : ""}`,
        fields: {},
        confidence: "Medium",
        citations: [
          {
            url: linkedInHit.url,
            title: linkedInHit.title,
            quote: linkedInHit.text.slice(0, 220),
          },
        ],
        person: {
          fullName,
          title,
          linkedinUrl: linkedInHit.url,
          email: "",
          emailStatus: "",
          provider: "",
        },
      };
    }
    return {
      value: null,
      displayValue: "No public LinkedIn decision-maker snippet found",
      fields: {},
      confidence: "Low",
      citations: firstCitation,
      person: null,
    };
  }

  const hintWords = (
    (campaign?.offer || "") +
    " " +
    (campaign?.market || "") +
    " " +
    promptText
  )
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5)
    .filter(
      (w, idx, arr) =>
        arr.indexOf(w) === idx &&
        !/^(research|whether|company|website|concise|question|client|offer|target|determine|buying|signal|product)$/i.test(
          w,
        ),
    );
  const matchedTerms = hintWords
    .filter((w) => combined.toLowerCase().includes(w))
    .slice(0, 5);
  const extractedSignals = companyFields(combined);
  const isFit = matchedTerms.length >= 2;

  const fields: Record<string, string | number | boolean | null> = {};
  for (const def of col.outputFields || []) {
    if (def.key === "product_match") {
      fields[def.key] = matchedTerms.length
        ? `Matched page terms: ${matchedTerms.join(", ")}`
        : sources[0]?.title || "General B2B website match unclear";
    } else if (def.key === "buying_signal") {
      fields[def.key] = extractedSignals[0]
        ? `${extractedSignals[0].title}: ${cleanText(extractedSignals[0].detail).slice(0, 140)}`
        : "No explicit deterministic trigger matched (configure Gemini for deep synthesis)";
    } else {
      fields[def.key] =
        def.outputType === "boolean"
          ? isFit
          : cleanText(sources[0]?.text || "").slice(0, 160);
    }
  }

  if (col.outputType === "boolean") {
    return {
      value: isFit,
      displayValue: isFit ? "Yes" : "No",
      fields,
      confidence: sources.length > 0 ? "Medium" : "None",
      citations: firstCitation,
      person: null,
    };
  }

  const textAns = matchedTerms.length
    ? `Observed on ${row.domain} (${matchedTerms.join(", ")}). Is this an active project priority for your team?`
    : cleanText(sources[0]?.text || "No crawled text available.").slice(0, 220);

  return {
    value: textAns,
    displayValue: textAns,
    fields,
    confidence: sources.length > 0 ? "Low" : "None",
    citations: firstCitation,
    person: null,
  };
}

/** Generate a Marvoz AI column prompt and suggested multi-field schema from a plain-English goal. */
export async function generatePromptWithAi(
  goal: string,
  campaign?: Campaign | null,
  customGenerate?: ResearchEngineDeps["generateJson"],
): Promise<PromptDraft> {
  const clientCtx = campaign
    ? {
        name: campaignDisplayName(campaign),
        offer: campaign.offer,
        roles: campaign.roles,
      }
    : null;
  const fallback = buildDeterministicPromptDraft(goal, clientCtx);

  if (!customGenerate && !validKey(geminiKey())) {
    return fallback;
  }

  try {
    const config = await getAiConfig();
    const metaPrompt = [
      "You are designing a Marvoz AI web-research column inside a B2B GTM table.",
      `User research goal: "${goal.trim()}"`,
      clientCtx
        ? `Client context: ${clientCtx.name} — Offer: "${clientCtx.offer}". Roles: "${clientCtx.roles}".`
        : "No specific client preset attached.",
      "Available template variables: {{company}}, {{website}}, {{domain}}, {{client_name}}, {{client_offer}}, {{client_market}}, {{client_roles}}.",
      'Return strict JSON with keys: {"label": string, "outputType": "boolean"|"text"|"number"|"select"|"url", "modelTier": "fast"|"deep", "searchDepth": "site_only"|"site_and_web"|"deep_agent", "prompt": string, "outputFields": [{"key": string_snake_case, "label": string, "outputType": "boolean"|"text"|"number"|"url"}]}.',
      'Use modelTier="fast" for qualification/extraction and "deep" for nuanced synthesis or outreach copywriting. Use up to 2 outputFields when extracting multiple facts from one crawl saves calls.',
    ].join("\n");

    let text = "";
    if (customGenerate) {
      const res = await customGenerate({
        prompt: metaPrompt,
        model: config.fallbackModel,
        useSearchGrounding: false,
      });
      text = res.text;
    } else {
      const { response } = await generate(metaPrompt, {
        model: config.fallbackModel,
        config: {
          responseMimeType: "application/json",
          maxOutputTokens: 800,
        },
      });
      text = response.text || "";
    }

    const parsedJson = parseJsonPayload(text);
    const validated = promptDraftSchema.safeParse(parsedJson);
    return validated.success ? validated.data : fallback;
  } catch {
    return fallback;
  }
}

/** Execute target Marvoz AI columns for one company row with per-row crawl caching, conditional waterfalls & 1-run fan-out. */
export async function executeResearchRow(params: {
  row: { id: string; company: string; website: string; domain: string };
  initialCells: Record<string, ResearchCell>;
  columns: ResearchColumn[];
  targetColumnIds: Set<string>;
  campaign?: Campaign | null;
  deps?: ResearchEngineDeps;
}): Promise<{
  cells: Record<string, ResearchCell>;
  rowCostUsd: number;
  rowTokens: number;
}> {
  const workingCells: Record<string, ResearchCell> = { ...params.initialCells };
  const crawler = params.deps?.fetchPage ? null : siteCrawl(params.row.website);
  let rowCostUsd = 0;
  let rowTokens = 0;

  let cachedSite: SiteCacheEntry | null = null;
  const searchCache = new Map<
    string,
    { provider: string; hits: SearchHit[] }
  >();

  const loadSiteBase = async (): Promise<{
    entry: SiteCacheEntry;
    trace: ResearchTraceStep[];
  }> => {
    if (cachedSite) {
      return {
        entry: cachedSite,
        trace: [
          {
            step: "Reuse crawled site",
            tool: "row_cache",
            detail: `Reused ${cachedSite.sources.length} cached page(s) for ${params.row.domain}`,
            durationMs: 0,
          },
        ],
      };
    }

    const start = Date.now();
    const trace: ResearchTraceStep[] = [];
    const fetched = params.deps?.fetchPage
      ? await params.deps.fetchPage(params.row.website)
      : await crawler!.homepage(10000).then((p) => ({
          ok: p.ok,
          url: p.finalUrl,
          html: p.html,
          markdown: p.markdown,
        }));

    const sources: EvidenceSource[] = [];
    const links: Array<{ url: string; text: string }> = [];
    const fetchedUrls = new Set<string>();

    if (fetched.ok && (fetched.html || fetched.markdown)) {
      const info = extractPageDetails(
        fetched.html,
        fetched.url || params.row.website,
        fetched.markdown,
      );
      const u = fetched.url || params.row.website;
      fetchedUrls.add(u);
      sources.push({
        index: 1,
        url: u,
        title: info.title,
        text: info.text,
        kind: "site",
      });
      links.push(...info.internalLinks);
      trace.push({
        step: "Read homepage",
        tool: crawler ? "siteCrawl" : "fetchPage",
        detail: `Loaded ${u} (${info.text.length} chars, ${info.internalLinks.length} links)`,
        durationMs: Date.now() - start,
      });
    } else {
      trace.push({
        step: "Read homepage",
        tool: "siteCrawl",
        detail: `Homepage ${params.row.website} unreachable; using search evidence`,
        durationMs: Date.now() - start,
      });
    }

    cachedSite = {
      homeUrl: params.row.website,
      homeHtml: (fetched.html || "").slice(0, 250000),
      sources,
      links,
      fetchedUrls,
    };
    return { entry: cachedSite, trace };
  };

  const readRelevantSubpages = async (
    site: SiteCacheEntry,
    promptHint: string,
    maxSubpages: number,
    trace: ResearchTraceStep[],
  ) => {
    const candidates = rankCandidateLinks(
      site.links,
      promptHint,
      maxSubpages,
    ).filter((u) => !site.fetchedUrls.has(u));
    if (candidates.length === 0) return;

    const start = Date.now();
    const fetchedList = await Promise.all(
      candidates.map(async (u) => {
        try {
          return params.deps?.fetchPage
            ? await params.deps.fetchPage(u)
            : await crawler!.page(u).then((p) => ({
                ok: p.ok,
                url: p.finalUrl,
                html: p.html,
                markdown: p.markdown,
              }));
        } catch {
          return null;
        }
      }),
    );

    let added = 0;
    for (const page of fetchedList) {
      if (!page?.ok || (!page.html && !page.markdown)) continue;
      if (site.fetchedUrls.has(page.url)) continue;
      site.fetchedUrls.add(page.url);
      const info = extractPageDetails(page.html, page.url, page.markdown);
      site.sources.push({
        index: site.sources.length + 1,
        url: page.url,
        title: info.title,
        text: info.text,
        kind: "subpage",
      });
      added++;
    }
    if (added > 0) {
      trace.push({
        step: "Explore subpages",
        tool: "siteCrawl",
        detail: `Read ${added} high-signal subpage(s)`,
        durationMs: Date.now() - start,
      });
    }
  };

  const runSearchForQuery = async (
    query: string,
    preferSerpApi: boolean,
  ): Promise<{ provider: string; hits: SearchHit[] }> => {
    const cached = searchCache.get(query);
    if (cached) return cached;

    if (params.deps?.searchWeb) {
      const res = await params.deps.searchWeb(query);
      searchCache.set(query, res);
      return res;
    }

    const serpKey = providerKey("serpapi");
    const exaRes = !preferSerpApi
      ? await webSearch(query).catch(() => undefined)
      : undefined;
    if (exaRes?.hits?.length) {
      const res = { provider: "exa", hits: exaRes.hits };
      searchCache.set(query, res);
      return res;
    }
    if (serpKey) {
      const hits = await googleProfiles(serpKey, query).catch(() => []);
      if (hits.length) {
        const res = { provider: "serpapi", hits };
        searchCache.set(query, res);
        return res;
      }
    }
    if (preferSerpApi) {
      const exaFallback = await webSearch(query).catch(() => undefined);
      if (exaFallback?.hits?.length) {
        const res = { provider: "exa", hits: exaFallback.hits };
        searchCache.set(query, res);
        return res;
      }
    }
    const empty = { provider: "none", hits: [] };
    searchCache.set(query, empty);
    return empty;
  };

  const setFanOutSkippedOrError = (
    parentCol: ResearchColumn,
    status: "skipped" | "error",
    message: string,
    now: string,
  ) => {
    for (const child of params.columns) {
      if (
        child.kind === "extracted_field" &&
        child.sourceColumnId === parentCol.id
      ) {
        workingCells[child.id] = {
          ...defaultEmptyCell(),
          status,
          displayValue: message,
          error: status === "error" ? message : undefined,
          updatedAt: now,
        };
      }
    }
  };

  const fanOutExtractedFields = (col: ResearchColumn, now: string) => {
    const parentCell = workingCells[col.id];
    if (!parentCell) return;
    for (const child of params.columns) {
      if (
        child.kind === "extracted_field" &&
        child.sourceColumnId === col.id &&
        child.sourceFieldKey
      ) {
        const rawChildVal = parentCell.fields?.[child.sourceFieldKey] ?? null;
        const childCoerced = coerceTypedValue(rawChildVal, child.outputType);
        workingCells[child.id] = {
          status: "done",
          value: childCoerced.value,
          displayValue: childCoerced.displayValue,
          confidence: parentCell.confidence,
          citations: parentCell.citations,
          person: null,
          trace: [
            {
              step: "1-Run Fan-Out",
              tool: parentCell.modelUsed || col.kind,
              detail: `Extracted alongside "${col.label}" at $0 incremental cost`,
              durationMs: 0,
            },
          ],
          modelUsed: parentCell.modelUsed,
          costUsd: 0,
          tokens: 0,
          updatedAt: now,
        };
      }
    }
  };

  for (const col of params.columns) {
    if (col.kind === "extracted_field") continue;
    if (!params.targetColumnIds.has(col.id)) continue;

    const now = new Date().toISOString();
    const condCheck = evaluateColumnCondition(col.condition, workingCells);
    if (!condCheck.met) {
      const skipMsg = condCheck.reason || "Condition not met";
      workingCells[col.id] = {
        ...defaultEmptyCell(),
        status: "skipped",
        displayValue: skipMsg,
        trace: [
          {
            step: "Condition Gate",
            tool: "waterfall",
            detail: `${skipMsg} ($0 skipped)`,
            durationMs: 0,
          },
        ],
        updatedAt: now,
      };
      setFanOutSkippedOrError(col, "skipped", skipMsg, now);
      continue;
    }

    if (col.kind === "email_waterfall") {
      const stepStart = Date.now();
      let upstreamPerson: ResearchPerson | null = null;
      for (const c of params.columns) {
        const cell = workingCells[c.id];
        if (c.kind === "decision_maker" && cell?.person?.fullName) {
          upstreamPerson = cell.person;
          break;
        }
      }
      const res = await (params.deps?.emailLookup ?? runEmailWaterfall)({
        domain: params.row.domain,
        fullName: upstreamPerson?.fullName,
        roleHint: params.campaign?.roles,
      });

      const nextPerson: ResearchPerson | null = upstreamPerson
        ? {
            ...upstreamPerson,
            email: res.email,
            emailStatus: res.status,
            provider: res.provider,
          }
        : res.email
          ? {
              fullName: "",
              title: "",
              linkedinUrl: "",
              email: res.email,
              emailStatus: res.status,
              provider: res.provider,
            }
          : null;

      workingCells[col.id] = {
        status: "done",
        value: res.email || null,
        displayValue: res.email || res.note,
        confidence:
          res.status === "verified"
            ? "High"
            : res.status === "likely"
              ? "Medium"
              : "None",
        citations: [],
        person: nextPerson,
        trace: [
          {
            step: "Work Email Waterfall",
            tool: res.provider,
            detail: res.note,
            durationMs: Date.now() - stepStart,
          },
        ],
        modelUsed: res.provider,
        costUsd: 0,
        tokens: 0,
        updatedAt: now,
      };
      continue;
    }

    if (col.kind === "free_connector") {
      try {
        const connectorId = col.connectorId || "free_dns_deliverability";
        let cachedHtml = (cachedSite as SiteCacheEntry | null)?.homeHtml;
        if (cachedHtml === undefined && connectorId !== "free_public_signals") {
          const siteBase = await loadSiteBase().catch(() => null);
          cachedHtml = siteBase?.entry.homeHtml;
        }
        const freeRes = await runFreePublicConnector({
          connectorId,
          company: params.row.company,
          domain: params.row.domain,
          website: params.row.website,
          roleHint: params.campaign?.roles,
          cachedHtml,
          outputFields: col.outputFields || [],
          dnsLookup: params.deps?.dnsLookup,
          apiFetch: params.deps?.apiFetch,
        });
        workingCells[col.id] = {
          status: "done",
          value: freeRes.value,
          displayValue: freeRes.displayValue,
          fields: freeRes.fields,
          confidence: freeRes.confidence,
          citations: freeRes.citations,
          person: null,
          trace: freeRes.trace,
          modelUsed: connectorId,
          costUsd: 0,
          tokens: 0,
          updatedAt: now,
        };
        fanOutExtractedFields(col, now);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Public connector failed.";
        workingCells[col.id] = {
          ...defaultEmptyCell(),
          status: "error",
          displayValue: "Error",
          error: msg.slice(0, 380),
          updatedAt: now,
        };
        setFanOutSkippedOrError(col, "error", "Connector failed", now);
      }
      continue;
    }

    if (col.kind === "vendor_api") {
      try {
        let upstreamPerson: ResearchPerson | null = null;
        let upstreamEmail = "";
        for (const c of params.columns) {
          const cell = workingCells[c.id];
          if (c.kind === "decision_maker" && cell?.person && !upstreamPerson) {
            upstreamPerson = cell.person;
          }
          if (
            c.kind === "email_waterfall" &&
            cell?.person?.email &&
            !upstreamEmail
          ) {
            upstreamEmail = cell.person.email;
          }
        }
        const { firstName, lastName } = splitFullName(
          upstreamPerson?.fullName || "",
        );
        const vars: Record<string, string> = {
          company: params.row.company,
          website: params.row.website,
          domain: params.row.domain,
          full_name: upstreamPerson?.fullName || "",
          first_name: firstName,
          last_name: lastName,
          linkedin_url: upstreamPerson?.linkedinUrl || "",
          email: upstreamEmail || upstreamPerson?.email || "",
        };
        for (const c of params.columns) {
          const val = workingCells[c.id]?.displayValue || "";
          vars[`col:${c.key.toLowerCase()}`] = val;
          vars[`col:${c.id.toLowerCase()}`] = val;
        }

        const vRes = await runVendorOrHttpColumn({
          vendorId: col.vendorId,
          httpConfig: col.httpConfig,
          outputFields: col.outputFields || [],
          vars,
          apiFetch: params.deps?.apiFetch,
        });

        rowCostUsd += vRes.costUsd;
        workingCells[col.id] = {
          status: vRes.status,
          value: vRes.value,
          displayValue: vRes.displayValue,
          fields: vRes.fields,
          confidence: vRes.confidence,
          citations: vRes.citations,
          person: null,
          trace: vRes.trace,
          modelUsed: vRes.modelUsed,
          costUsd: vRes.costUsd,
          tokens: 0,
          updatedAt: now,
          ...(vRes.error ? { error: vRes.error } : {}),
        };
        if (vRes.status === "done") {
          fanOutExtractedFields(col, now);
        } else {
          setFanOutSkippedOrError(col, vRes.status, vRes.displayValue, now);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Data vendor call failed.";
        workingCells[col.id] = {
          ...defaultEmptyCell(),
          status: "error",
          displayValue: "Error",
          error: msg.slice(0, 380),
          trace: [
            {
              step: "Data Vendor Guard",
              tool: col.vendorId || "vendor_api",
              detail: msg.slice(0, 300),
              durationMs: 0,
            },
          ],
          updatedAt: now,
        };
        setFanOutSkippedOrError(col, "error", msg.slice(0, 120), now);
      }
      continue;
    }

    // ai_research or decision_maker
    try {
      const interpolatedPrompt = interpolateResearchPrompt(col.prompt, {
        row: params.row,
        cells: workingCells,
        columns: params.columns,
        campaign: params.campaign,
      });

      const { entry: site, trace } = await loadSiteBase();
      const maxSubpages =
        col.searchDepth === "deep_agent"
          ? 3
          : col.searchDepth === "site_only"
            ? 2
            : 2;
      await readRelevantSubpages(site, interpolatedPrompt, maxSubpages, trace);

      const cellSources: EvidenceSource[] = site.sources.map((s) => ({ ...s }));
      if (col.searchDepth !== "site_only") {
        const searchStart = Date.now();
        const query = buildSearchQuery(
          params.row.company,
          params.row.domain,
          col,
          params.campaign,
        );
        const searchRes = await runSearchForQuery(
          query,
          col.kind === "decision_maker",
        );
        for (const hit of searchRes.hits.slice(0, 5)) {
          cellSources.push({
            index: cellSources.length + 1,
            url: hit.url,
            title: hit.title,
            text: hit.description,
            kind: "search",
          });
        }
        trace.push({
          step: "Search external web",
          tool: searchRes.provider,
          detail:
            searchRes.hits.length > 0
              ? `Found ${searchRes.hits.length} hit(s) for query`
              : "No search API key configured / zero hits",
          durationMs: Date.now() - searchStart,
        });
      }

      const aiConfig = await getAiConfig();
      const chosenModel =
        col.modelTier === "deep"
          ? aiConfig.activeModel
          : aiConfig.fallbackModel;
      const canRunLlm =
        Boolean(params.deps?.generateJson) || validKey(geminiKey());

      if (!canRunLlm) {
        const det = deterministicFallbackExtraction(
          params.row,
          col,
          interpolatedPrompt,
          cellSources,
          params.campaign,
        );
        trace.push({
          step: "Synthesize result",
          tool: "deterministic",
          detail:
            "Gemini API key not configured — used grounded keyword/entity extraction",
          durationMs: 0,
        });
        workingCells[col.id] = {
          status: "done",
          value: det.value,
          displayValue: det.displayValue,
          fields: det.fields,
          confidence: det.confidence,
          citations: det.citations,
          person: det.person,
          trace,
          modelUsed: "deterministic",
          costUsd: 0,
          tokens: 0,
          updatedAt: now,
        };
      } else {
        const evidenceBlock = cellSources
          .slice(0, 8)
          .map(
            (s) =>
              `[S${s.index}] URL: ${s.url}\nTitle: ${s.title}\nExcerpt: ${s.text.slice(0, 1800)}`,
          )
          .join("\n\n");

        const extraFieldsSpec = (col.outputFields || []).length
          ? `Also populate "fields" object with keys: ${col.outputFields
              .map((f) => `"${f.key}" (${f.outputType}: ${f.label})`)
              .join(", ")}.`
          : `"fields": {}`;

        const personSpec =
          col.kind === "decision_maker"
            ? `Populate "person": {"fullName": string, "title": string, "linkedinUrl": string (ONLY if exact URL appeared in [S1]..[Sn]), "email": "", "emailStatus": "", "provider": ""} or null.`
            : `"person": null`;

        const llmPrompt = [
          `Company: ${params.row.company} (${params.row.website})`,
          `Task: ${interpolatedPrompt}`,
          `Primary output type: ${col.outputType}${col.options?.length ? ` (allowed values: ${col.options.join(", ")})` : ""}.`,
          `Rules: Ground EVERY claim strictly in the Evidence Sources below (or verified search results). Return ONLY strict JSON:`,
          `{"value": ${col.outputType === "boolean" ? "boolean" : col.outputType === "number" ? "number" : "string"}, "fields": {...}, "confidence": "High"|"Medium"|"Low", "sourceIndexes": [1], "quote": "short verbatim evidence phrase", ${personSpec}}`,
          extraFieldsSpec,
          evidenceBlock
            ? `\nEvidence Sources:\n${evidenceBlock}`
            : "\nNo pre-fetched sources.",
        ].join("\n");

        const llmStart = Date.now();
        const useSearchGrounding =
          col.searchDepth !== "site_only" &&
          cellSources.filter((s) => s.kind === "search").length === 0;

        let rawText = "";
        let tokens = 0;
        let costUsd = 0;
        let modelUsed = chosenModel;
        let groundingUrls: Array<{ url: string; title: string }> = [];

        if (params.deps?.generateJson) {
          const genRes = await params.deps.generateJson({
            prompt: llmPrompt,
            model: chosenModel,
            useSearchGrounding,
          });
          rawText = genRes.text;
          tokens = genRes.tokens;
          costUsd = genRes.costUsd;
          groundingUrls = genRes.groundingUrls || [];
        } else {
          const { response, model } = await fetchGenerateWithCost(
            llmPrompt,
            chosenModel,
            useSearchGrounding,
          );
          rawText = response.text;
          tokens = response.tokens;
          costUsd = response.costUsd;
          modelUsed = model;
          groundingUrls = response.groundingUrls;
        }

        const json = parseJsonPayload(rawText) || {};
        const coerced = coerceTypedValue(json.value ?? rawText, col.outputType);
        const citations = buildValidatedCitations(
          json.sourceIndexes,
          json.quote,
          cellSources,
          groundingUrls,
        );
        const confRaw = String(json.confidence || "");
        const confidence: ResearchCell["confidence"] =
          confRaw === "High" || confRaw === "Medium" || confRaw === "Low"
            ? confRaw
            : citations.length > 0
              ? "Medium"
              : "Low";

        const parsedFields: Record<string, string | number | boolean | null> =
          {};
        const rawFields =
          json.fields &&
          typeof json.fields === "object" &&
          !Array.isArray(json.fields)
            ? (json.fields as Record<string, unknown>)
            : {};
        for (const fDef of col.outputFields || []) {
          const fCoerced = coerceTypedValue(
            rawFields[fDef.key],
            fDef.outputType,
          );
          parsedFields[fDef.key] = fCoerced.value;
        }

        let extractedPerson: ResearchPerson | null = null;
        if (col.kind === "decision_maker") {
          const allowedUrls = new Set([
            ...cellSources.map((s) => s.url),
            ...groundingUrls.map((g) => g.url),
          ]);
          const rp =
            json.person && typeof json.person === "object"
              ? (json.person as Record<string, unknown>)
              : null;
          const rawLi =
            typeof rp?.linkedinUrl === "string" ? rp.linkedinUrl.trim() : "";
          const verifiedLi = allowedUrls.has(rawLi)
            ? rawLi
            : cellSources.find((s) => /linkedin\.com\/in\//i.test(s.url))
                ?.url || "";
          const fullName =
            typeof rp?.fullName === "string"
              ? rp.fullName.trim().slice(0, 140)
              : coerced.displayValue.split("—")[0]?.trim() || "";
          const title =
            typeof rp?.title === "string" ? rp.title.trim().slice(0, 140) : "";
          if (fullName) {
            extractedPerson = {
              fullName,
              title,
              linkedinUrl: verifiedLi,
              email: "",
              emailStatus: "",
              provider: "",
            };
          }
        }

        trace.push({
          step: "Extract & verify",
          tool: modelUsed,
          detail: `Tier=${col.modelTier} · ${citations.length} verified citation(s) · ${tokens} tokens`,
          durationMs: Date.now() - llmStart,
        });

        rowCostUsd += costUsd;
        rowTokens += tokens;

        workingCells[col.id] = {
          status: "done",
          value: coerced.value,
          displayValue: coerced.displayValue,
          fields: parsedFields,
          confidence,
          citations,
          person: extractedPerson,
          trace,
          modelUsed,
          costUsd,
          tokens,
          updatedAt: now,
        };
      }

      // Feature #1: Auto-populate linked 1-run companion extracted_field columns at $0 extra cost
      fanOutExtractedFields(col, now);
    } catch (e) {
      const msg =
        e instanceof AiUnavailable
          ? e.message
          : e instanceof Error
            ? e.message
            : "Agent execution failed.";
      workingCells[col.id] = {
        ...defaultEmptyCell(),
        status: "error",
        displayValue: "Error",
        error: msg.slice(0, 380),
        trace: [
          {
            step: "Error",
            tool: col.kind,
            detail: msg.slice(0, 300),
            durationMs: 0,
          },
        ],
        updatedAt: now,
      };
      setFanOutSkippedOrError(col, "error", "Parent run failed", now);
    }
  }

  return {
    cells: workingCells,
    rowCostUsd: Number(rowCostUsd.toFixed(6)),
    rowTokens,
  };
}

async function fetchGenerateWithCost(
  prompt: string,
  model: string,
  useSearch: boolean,
): Promise<{
  response: {
    text: string;
    tokens: number;
    costUsd: number;
    groundingUrls: Array<{ url: string; title: string }>;
  };
  model: string;
}> {
  const { response, model: usedModel } = await generate(prompt, {
    model,
    search: useSearch,
    config: {
      responseMimeType: "application/json",
      maxOutputTokens: 1400,
    },
    timeout: 25000,
  });
  const meta = response.usageMetadata;
  const inputTokens = meta?.promptTokenCount ?? Math.ceil(prompt.length / 4);
  const outputTokens = meta?.totalTokenCount
    ? Math.max(0, meta.totalTokenCount - inputTokens)
    : (meta?.candidatesTokenCount ??
      Math.ceil((response.text || "").length / 4));
  const queriesUsed = useSearch
    ? Math.max(
        1,
        response.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ||
          0,
      )
    : 0;
  const costUsd =
    estimateCostUsd(usedModel, inputTokens, outputTokens) + queriesUsed * 0.014;
  const chunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const groundingUrls = chunks
    .map((c) => c.web)
    .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
    .map((w) => ({ url: w.uri, title: w.title || w.uri }));

  return {
    model: usedModel,
    response: {
      text: response.text || "",
      tokens: inputTokens + outputTokens,
      costUsd: Number(costUsd.toFixed(6)),
      groundingUrls,
    },
  };
}
