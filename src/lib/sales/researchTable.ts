import { z } from "zod";
import { freeConnectorIds } from "../dataVendorsCatalog";
import { parseDelimitedRows } from "./onboarding";
import { campaignDisplayName, type Campaign } from "./campaign";

export { freeConnectorIds };

export const columnKinds = [
  "ai_research",
  "extracted_field",
  "decision_maker",
  "email_waterfall",
  "free_connector",
  "vendor_api",
] as const;
export type ColumnKind = (typeof columnKinds)[number];

export const columnOutputTypes = [
  "boolean",
  "text",
  "number",
  "select",
  "url",
] as const;
export type ColumnOutputType = (typeof columnOutputTypes)[number];

export const modelTiers = ["fast", "deep"] as const;
export type ModelTier = (typeof modelTiers)[number];

export const searchDepths = [
  "site_only",
  "site_and_web",
  "deep_agent",
] as const;
export type SearchDepth = (typeof searchDepths)[number];

export const conditionOperators = [
  "is_true",
  "is_false",
  "equals",
  "not_equals",
  "contains",
  "not_empty",
] as const;
export type ConditionOperator = (typeof conditionOperators)[number];

export const confidenceLevels = ["High", "Medium", "Low", "None"] as const;
export type ConfidenceLevel = (typeof confidenceLevels)[number];

export const cellStatuses = [
  "idle",
  "queued",
  "running",
  "done",
  "skipped",
  "error",
] as const;
export type CellStatus = (typeof cellStatuses)[number];

export const outputFieldDefSchema = z.strictObject({
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().trim().min(1).max(80),
  path: z.string().trim().max(160).optional(),
  outputType: z.enum(["boolean", "text", "number", "url"]),
});
export type OutputFieldDef = z.infer<typeof outputFieldDefSchema>;

export const customHttpConfigSchema = z.strictObject({
  method: z.enum(["GET", "POST"]).default("GET"),
  urlTemplate: z.string().trim().min(8).max(600),
  headersJson: z.string().trim().max(2000).optional().default(""),
  bodyTemplate: z.string().trim().max(4000).optional().default(""),
  primaryPath: z.string().trim().max(160).optional().default(""),
  secretVendorId: z.string().trim().max(48).optional().default(""),
});
export type CustomHttpConfig = z.infer<typeof customHttpConfigSchema>;

export const researchConditionSchema = z.strictObject({
  columnId: z.string().trim().min(1).max(64),
  operator: z.enum(conditionOperators),
  value: z.string().trim().max(200).optional(),
});
export type ResearchCondition = z.infer<typeof researchConditionSchema>;

export const researchColumnSchema = z.strictObject({
  id: z.string().trim().min(1).max(64),
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,50}$/),
  label: z.string().trim().min(1).max(80),
  kind: z.enum(columnKinds),
  outputType: z.enum(columnOutputTypes),
  options: z.array(z.string().trim().max(80)).max(20).optional().default([]),
  modelTier: z.enum(modelTiers).default("fast"),
  searchDepth: z.enum(searchDepths).default("site_and_web"),
  prompt: z.string().trim().max(3000),
  outputFields: z.array(outputFieldDefSchema).max(8).optional().default([]),
  sourceColumnId: z.string().trim().max(64).optional(),
  sourceFieldKey: z.string().trim().max(40).optional(),
  connectorId: z.enum(freeConnectorIds).optional(),
  vendorId: z.string().trim().max(64).optional(),
  httpConfig: customHttpConfigSchema.nullable().optional(),
  condition: researchConditionSchema.nullable().optional().default(null),
});
export type ResearchColumn = z.infer<typeof researchColumnSchema>;

export const researchCitationSchema = z.strictObject({
  url: z.string().trim().max(600),
  title: z.string().trim().max(200),
  quote: z.string().trim().max(400),
});
export type ResearchCitation = z.infer<typeof researchCitationSchema>;

export const researchTraceStepSchema = z.strictObject({
  step: z.string().trim().max(80),
  tool: z.string().trim().max(60),
  detail: z.string().trim().max(320),
  durationMs: z.number().nonnegative(),
});
export type ResearchTraceStep = z.infer<typeof researchTraceStepSchema>;

export const researchPersonSchema = z.strictObject({
  fullName: z.string().trim().max(160),
  title: z.string().trim().max(160),
  linkedinUrl: z.string().trim().max(400),
  email: z.string().trim().max(320),
  emailStatus: z.string().trim().max(60),
  provider: z.string().trim().max(40),
});
export type ResearchPerson = z.infer<typeof researchPersonSchema>;

export const researchCellSchema = z.strictObject({
  status: z.enum(cellStatuses),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  displayValue: z.string().max(4000),
  fields: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    )
    .optional(),
  confidence: z.enum(confidenceLevels),
  citations: z.array(researchCitationSchema).max(12),
  person: researchPersonSchema.nullable().optional().default(null),
  trace: z.array(researchTraceStepSchema).max(20),
  modelUsed: z.string().max(80).optional(),
  costUsd: z.number().nonnegative(),
  tokens: z.number().int().nonnegative(),
  updatedAt: z.string().max(64),
  error: z.string().max(400).optional(),
});
export type ResearchCell = z.infer<typeof researchCellSchema>;

export const tableSettingsSchema = z.strictObject({
  maxRowsPerRun: z.number().int().min(1).max(500).default(50),
  maxUsdPerRun: z.number().finite().min(0).max(500).default(2),
});
export type TableSettings = z.infer<typeof tableSettingsSchema>;

export interface ResearchTableSummary {
  id: string;
  name: string;
  clientId: string;
  createdAt: string;
  updatedAt: string;
  rowCount: number;
  doneRows: number;
  activeRows: number;
  errorRows: number;
  columnCount: number;
  totalCostUsd: number;
  totalTokens: number;
}

export interface ResearchRowRecord {
  id: string;
  tableId: string;
  position: number;
  company: string;
  website: string;
  domain: string;
  meta: {
    sourceNote?: string;
    importedFrom?: string;
  };
  cells: Record<string, ResearchCell>;
  state: "idle" | "queued" | "running" | "done" | "error";
  updatedAt: number;
}

export interface ResearchTableDetail extends ResearchTableSummary {
  settings: TableSettings;
  columns: ResearchColumn[];
  rows: ResearchRowRecord[];
}

export const promptDraftSchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  outputType: z.enum(columnOutputTypes),
  modelTier: z.enum(modelTiers),
  searchDepth: z.enum(searchDepths),
  prompt: z.string().trim().min(1).max(3000),
  outputFields: z.array(outputFieldDefSchema).max(8).default([]),
});
export type PromptDraft = z.infer<typeof promptDraftSchema>;

export function slugifyColumnKey(label: string): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 44);
  return cleaned || "column";
}

export function defaultEmptyCell(): ResearchCell {
  return {
    status: "idle",
    value: null,
    displayValue: "",
    confidence: "None",
    citations: [],
    person: null,
    trace: [],
    costUsd: 0,
    tokens: 0,
    updatedAt: "",
  };
}

/** Expand {{company}}, {{website}}, {{domain}}, {{client_*}} and {{col:<key>}} variables cleanly. */
export function interpolateResearchPrompt(
  template: string,
  ctx: {
    row: { company: string; website: string; domain: string };
    cells: Record<string, ResearchCell>;
    columns: ResearchColumn[];
    campaign?: Campaign | null;
  },
): string {
  const clientName = ctx.campaign ? campaignDisplayName(ctx.campaign) : "";
  const replacements: Record<string, string> = {
    company: ctx.row.company,
    website: ctx.row.website,
    domain: ctx.row.domain,
    client_name: clientName,
    client_offer: ctx.campaign?.offer || "",
    client_market: ctx.campaign?.market || "",
    client_roles: ctx.campaign?.roles || "",
    client_proof: ctx.campaign?.proof || "",
  };

  return template.replace(/\{\{\s*([a-zA-Z0-9_.:-]+)\s*\}\}/g, (_, token) => {
    const lower = String(token).toLowerCase();
    if (lower in replacements) return replacements[lower];
    if (lower.startsWith("col:")) {
      const ref = lower.slice(4);
      const col = ctx.columns.find(
        (c) => c.key.toLowerCase() === ref || c.id.toLowerCase() === ref,
      );
      if (!col) return "";
      return ctx.cells[col.id]?.displayValue || "";
    }
    return "";
  });
}

/** Evaluate a conditional waterfall rule against the row's current completed cell map. */
export function evaluateColumnCondition(
  condition: ResearchCondition | null | undefined,
  cells: Record<string, ResearchCell>,
): { met: boolean; waitForUpstream: boolean; reason: string } {
  if (!condition) {
    return { met: true, waitForUpstream: false, reason: "" };
  }
  const upstream = cells[condition.columnId];
  if (
    !upstream ||
    upstream.status === "idle" ||
    upstream.status === "queued" ||
    upstream.status === "running"
  ) {
    return {
      met: false,
      waitForUpstream: true,
      reason: "Waiting for upstream column to finish.",
    };
  }
  if (upstream.status === "skipped" || upstream.status === "error") {
    return {
      met: false,
      waitForUpstream: false,
      reason: `Skipped because upstream column is ${upstream.status}.`,
    };
  }

  const rawText = upstream.displayValue.trim();
  const lowerText = rawText.toLowerCase();
  const isTrue =
    upstream.value === true ||
    lowerText === "true" ||
    lowerText === "yes" ||
    lowerText === "1";
  const expected = (condition.value || "").trim().toLowerCase();

  switch (condition.operator) {
    case "is_true":
      return {
        met: isTrue,
        waitForUpstream: false,
        reason: isTrue ? "" : "Condition requires upstream value = Yes/True.",
      };
    case "is_false":
      return {
        met: !isTrue,
        waitForUpstream: false,
        reason: !isTrue ? "" : "Condition requires upstream value = No/False.",
      };
    case "equals":
      return {
        met: lowerText === expected,
        waitForUpstream: false,
        reason:
          lowerText === expected
            ? ""
            : `Condition requires "${condition.value}".`,
      };
    case "not_equals":
      return {
        met: lowerText !== expected,
        waitForUpstream: false,
        reason:
          lowerText !== expected
            ? ""
            : `Skipped because value equals "${condition.value}".`,
      };
    case "contains":
      return {
        met: Boolean(expected) && lowerText.includes(expected),
        waitForUpstream: false,
        reason:
          Boolean(expected) && lowerText.includes(expected)
            ? ""
            : `Condition requires text containing "${condition.value}".`,
      };
    case "not_empty":
      return {
        met:
          rawText.length > 0 &&
          upstream.value !== null &&
          upstream.value !== false,
        waitForUpstream: false,
        reason:
          rawText.length > 0 &&
          upstream.value !== null &&
          upstream.value !== false
            ? ""
            : "Condition requires a non-empty upstream result.",
      };
  }
}

/** Synchronize 1-run multi-field extracted companion columns immediately after each parent AI column. */
export function syncExtractedFieldColumns(
  columns: ResearchColumn[],
): ResearchColumn[] {
  const baseColumns = columns.filter((c) => c.kind !== "extracted_field");
  const existingMap = new Map(columns.map((c) => [c.id, c]));
  const result: ResearchColumn[] = [];

  for (const col of baseColumns) {
    result.push(col);
    if (
      !(
        col.kind === "ai_research" ||
        col.kind === "free_connector" ||
        col.kind === "vendor_api"
      ) ||
      !col.outputFields?.length
    )
      continue;
    for (const field of col.outputFields) {
      const childId = `${col.id}__${field.key}`;
      const prev = existingMap.get(childId);
      result.push({
        id: childId,
        key: field.key,
        label: field.label,
        kind: "extracted_field",
        outputType: field.outputType,
        options: [],
        modelTier: col.modelTier,
        searchDepth: col.searchDepth,
        prompt: `Extracted field "${field.key}" from ${col.label}`,
        outputFields: [],
        sourceColumnId: col.id,
        sourceFieldKey: field.key,
        condition: prev?.condition ?? col.condition ?? null,
      });
    }
  }
  return result;
}

const DOMAIN_RX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function normalizeRowDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  let host = trimmed;
  if (trimmed.includes("@") && !trimmed.includes("://")) {
    host = trimmed.split("@").pop() || "";
  } else {
    host = trimmed.replace(/^https?:\/\//, "");
  }
  host = (host.split(/[/?#:;\s,]/)[0] || "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  return DOMAIN_RX.test(host) ? host : "";
}

/** Parse pasted domains or CSV/TSV rows into deduplicated company research rows (max 300). */
export function parseResearchRowsFromText(
  raw: string,
  existingDomains: Set<string> = new Set(),
): Array<{
  company: string;
  website: string;
  domain: string;
  sourceNote?: string;
}> {
  const rows = parseDelimitedRows(raw);
  if (rows.length === 0) return [];

  const headerWords = [
    "company",
    "account",
    "organization",
    "website",
    "domain",
    "url",
    "site",
    "note",
    "source",
  ];
  const hasHeader =
    rows.length > 1 &&
    rows[0].some((c) => {
      const norm = c
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      return !c.includes(".") && headerWords.some((w) => norm.includes(w));
    });

  let companyCol = -1;
  let websiteCol = -1;
  let noteCol = -1;
  if (hasHeader) {
    rows[0].forEach((h, i) => {
      const norm = h.toLowerCase();
      if (websiteCol < 0 && /(domain|website|url|site|web)/.test(norm)) {
        websiteCol = i;
      } else if (
        companyCol < 0 &&
        /(company|account|organization|organisation|name)/.test(norm)
      ) {
        companyCol = i;
      } else if (noteCol < 0 && /(note|source|angle|context)/.test(norm)) {
        noteCol = i;
      }
    });
  }

  const seen = new Set(Array.from(existingDomains, (d) => d.toLowerCase()));
  const out: Array<{
    company: string;
    website: string;
    domain: string;
    sourceNote?: string;
  }> = [];
  const startIdx = hasHeader ? 1 : 0;

  for (let i = startIdx; i < rows.length; i++) {
    if (out.length >= 300) break;
    const r = rows[i];

    let domain = "";
    if (websiteCol >= 0) domain = normalizeRowDomain(r[websiteCol] || "");
    if (!domain) {
      for (const cell of r) {
        const candidate = normalizeRowDomain(cell);
        if (candidate) {
          domain = candidate;
          break;
        }
      }
    }
    if (!domain) continue;
    if (seen.has(domain)) continue;
    seen.add(domain);

    let company = companyCol >= 0 ? (r[companyCol] || "").trim() : "";
    if (!company) {
      const nonDomainCell = r.find((c) => c.trim() && !normalizeRowDomain(c));
      company =
        nonDomainCell?.trim() ||
        domain.split(".")[0].replace(/^\w/, (ch) => ch.toUpperCase());
    }

    const sourceNote = noteCol >= 0 ? (r[noteCol] || "").trim() : undefined;
    out.push({
      company: company.slice(0, 160),
      website: `https://${domain}`,
      domain,
      ...(sourceNote ? { sourceNote: sourceNote.slice(0, 240) } : {}),
    });
  }

  return out;
}

/** Build the default 6-column Marvoz AI waterfall (with 1-run fan-out + Fast/Deep tiers) for a Client Campaign. */
export function buildClientPresetColumns(campaign: Campaign): ResearchColumn[] {
  const client = campaignDisplayName(campaign);
  const rawCols: ResearchColumn[] = [
    {
      id: "icp_fit",
      key: "icp_fit",
      label: `${client} ICP Fit`,
      kind: "ai_research",
      outputType: "boolean",
      options: [],
      modelTier: "fast",
      searchDepth: "site_and_web",
      prompt: `Research {{company}} ({{website}}) for ${client}. Our offer: "{{client_offer}}". Target markets: "{{client_market}}". Determine: (1) true/false whether {{company}} matches the ICP, (2) field "product_match": specific products, assembly lines, or engineering programs that fit, and (3) field "buying_signal": any recent product launch, hiring, expansion, or compliance trigger found.`,
      outputFields: [
        {
          key: "product_match",
          label: "Relevant Product / Line",
          outputType: "text",
        },
        {
          key: "buying_signal",
          label: "Buying Signal",
          outputType: "text",
        },
      ],
      condition: null,
    },
    {
      id: "decision_maker",
      key: "decision_maker",
      label: "Decision-Maker & LinkedIn",
      kind: "decision_maker",
      outputType: "text",
      options: [],
      modelTier: "fast",
      searchDepth: "site_and_web",
      prompt: `Find a current senior decision-maker at {{company}} ({{domain}}) matching roles: {{client_roles}}. Prefer active executives or engineering/manufacturing heads with a public LinkedIn URL.`,
      outputFields: [],
      condition: { columnId: "icp_fit", operator: "is_true" },
    },
    {
      id: "work_email",
      key: "work_email",
      label: "Work Email Waterfall",
      kind: "email_waterfall",
      outputType: "text",
      options: [],
      modelTier: "fast",
      searchDepth: "site_only",
      prompt: `Resolve corporate email for {{col:decision_maker}} at {{domain}} via Hunter.io -> Apollo.io waterfall.`,
      outputFields: [],
      condition: { columnId: "decision_maker", operator: "not_empty" },
    },
    {
      id: "outreach_angle",
      key: "outreach_angle",
      label: "1-Line Outreach Angle",
      kind: "ai_research",
      outputType: "text",
      options: [],
      modelTier: "deep",
      searchDepth: "site_only",
      prompt: `Using product fit "{{col:product_match}}" and signal "{{col:buying_signal}}" at {{company}}, write ONE concise, non-salesy qualification question from ${client} ("{{client_offer}}") suitable for a founder email.`,
      outputFields: [],
      condition: { columnId: "icp_fit", operator: "is_true" },
    },
  ];
  return syncExtractedFieldColumns(rawCols);
}

/** Deterministic offline fallback when generating a Marvoz AI column prompt + multi-field schema from a goal. */
export function buildDeterministicPromptDraft(
  goal: string,
  clientContext?: { name: string; offer: string; roles: string } | null,
): PromptDraft {
  const g = goal.trim();
  const lower = g.toLowerCase();
  const isBoolean =
    /\b(whether|if|does|do they|qualif|fit|is it|check if)\b/i.test(lower);
  const isNumber =
    /\b(how many|count|number of|headcount|employees|revenue)\b/i.test(lower);
  const isOutreach = /\b(email|outreach|message|angle|pitch|hook)\b/i.test(
    lower,
  );
  const outputType: ColumnOutputType = isBoolean
    ? "boolean"
    : isNumber
      ? "number"
      : "text";
  const modelTier: ModelTier = isOutreach ? "deep" : "fast";
  const searchDepth: SearchDepth =
    /\b(news|hiring|job|funding|recent|signal)\b/i.test(lower)
      ? "site_and_web"
      : isOutreach
        ? "site_only"
        : "site_and_web";

  const words = g
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join(" ");
  const label = words
    ? words.replace(/^\w/, (c) => c.toUpperCase())
    : "AI Research Check";

  const clientClause = clientContext?.offer
    ? ` Client context (${clientContext.name}): ${clientContext.offer}.`
    : "";

  const outputFields: OutputFieldDef[] = isBoolean
    ? [
        {
          key: "evidence_summary",
          label: `${label} Evidence`,
          outputType: "text",
        },
      ]
    : [];

  return {
    label,
    outputType,
    modelTier,
    searchDepth,
    prompt: `Research {{company}} ({{website}}): ${g}.${clientClause} Ground every finding strictly in crawled pages or search results with direct URLs.`,
    outputFields,
  };
}
