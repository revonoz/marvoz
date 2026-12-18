import { z } from "zod";
import { AiUnavailable, generate } from "../gemini";
import {
  campaignDisplayName,
  clientIdSchema,
  type Campaign,
} from "../sales/campaign";
import { resolveIntakePlaybook, type IntakeAnswers } from "../sales/onboarding";
import type { Context, Item } from "./model";
import {
  PLAYBOOK_IDS,
  PLAYBOOKS,
  composePlaybooks,
  detectPlaybookFromText,
  getPlaybook,
  isPlaybookId,
  type PlaybookId,
  type PlaybookObjection,
} from "./playbooks";
import {
  computeApprovalSnapshot,
  extractFeedback,
  isClientFacingApproval,
  recordDeliveryAudit,
} from "./portal";
import {
  Problem,
  filterItemsForRole,
  items,
  put,
  readCampaign,
  updateCampaign,
} from "./store";

export const MAX_DNA_TEXT_CHARS = 12_000;
export const MAX_DNA_AI_CONTEXT_CHARS = 1_400;

export interface OperationalConstraints {
  capacityNote: string;
  responseSla: string;
  deliveryModel: string;
  approvalGates: string[];
  excludedAccounts: string[];
}

export interface BusinessDnaData {
  text: string;
  playbookId: PlaybookId | "";
  secondaryPlaybookIds: PlaybookId[];
  summary: string;
  offer: string;
  problemSolved: string;
  industries: string[];
  geographies: string[];
  companySize: string;
  roles: string[];
  triggers: string[];
  channels: string[];
  queries: string[];
  qualification: string[];
  disqualifiers: string[];
  objections: PlaybookObjection[];
  entryOffers: string[];
  metrics: string[];
  compliance: string[];
  stages: string[];
  brandVoice: string;
  messagingTaboos: string[];
  operationalConstraints: OperationalConstraints;
  industryResponses: Record<string, string>;
  sourceProvenance: string[];
  version: number;
  updatedBy: string;
  approvedBy: string;
  approvedAt: string;
  approvalNote: string;
  clientApprovalId: string;
  clientReportId: string;
  campaignSyncedAt: string;
  campaignSyncedBy: string;
}

export interface CommercialConstraintsData {
  adminOnly: true;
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
  updatedBy: string;
}

export interface DnaSummaryPayload {
  dna: Item | null;
  parsed: BusinessDnaData | null;
  commercial: CommercialConstraintsData | null;
  commercialItemId: string | null;
  linkedApproval: {
    id: string;
    title: string;
    status: string;
    updatedAt: string;
    feedbackCount: number;
  } | null;
  linkedReport: {
    id: string;
    title: string;
    status: string;
    publishedAt: string;
  } | null;
  aiContextPreview: string;
  hasIntake: boolean;
  intakeStatus: string | null;
  intakePlaybookId: PlaybookId | "";
  role: "admin" | "manager";
}

const HARD_SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\b(?:sk|pk)_(?:live|test|proj|ant)-[A-Za-z0-9_-]{16,}\b/i,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp|https?):\/\/[^/\s:@]{1,64}:[^/\s@]{4,128}@/i,
  /\bauthorization\s*:\s*(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{12,}/i,
];

const KV_SECRET_PATTERN =
  /(?:^|[\s,{;"'])(?:api[_-]?key|api[_-]?secret|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|db[_-]?password|password|passwd|secret[_-]?key)\s*[:=]\s*["']?([A-Za-z0-9._/+~-]{8,})["']?/gi;

const PLACEHOLDER_SECRETS =
  /^(?:your[_-].*|example.*|placeholder.*|redacted|\*+|x+|changeme|sample.*|dummy.*|none|null)$/i;

function cleanText(input: string, maxLen: number, multiline = false): string {
  const stripped = input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "");
  if (multiline) {
    return stripped
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, maxLen);
  }
  return stripped.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function containsSecret(text: string): boolean {
  if (!text) return false;
  for (const re of HARD_SECRET_PATTERNS) {
    if (re.test(text)) return true;
  }
  KV_SECRET_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = KV_SECRET_PATTERN.exec(text)) !== null) {
    const val = match[1] ?? "";
    if (val && !PLACEHOLDER_SECRETS.test(val)) return true;
  }
  return false;
}

function redactSecrets(text: string): string {
  let out = text;
  for (const re of HARD_SECRET_PATTERNS) {
    const globalRe = new RegExp(
      re.source,
      re.flags.includes("g") ? re.flags : re.flags + "g",
    );
    out = out.replace(globalRe, "[REDACTED]");
  }
  out = out.replace(KV_SECRET_PATTERN, (full, val: string) =>
    PLACEHOLDER_SECRETS.test(val) ? full : full.replace(val, "[REDACTED]"),
  );
  return out;
}

function assertNoSecretsInValues(
  values: Array<string | string[] | Record<string, string> | undefined>,
): void {
  for (const val of values) {
    if (!val) continue;
    if (typeof val === "string") {
      if (containsSecret(val)) {
        throw new Problem(
          "Blocked: input appears to contain credentials, API keys, or private keys. Remove secrets before saving.",
          400,
        );
      }
    } else if (Array.isArray(val)) {
      for (const entry of val) {
        if (containsSecret(entry)) {
          throw new Problem(
            "Blocked: input appears to contain credentials, API keys, or private keys. Remove secrets before saving.",
            400,
          );
        }
      }
    } else {
      for (const entry of Object.values(val)) {
        if (containsSecret(entry)) {
          throw new Problem(
            "Blocked: input appears to contain credentials, API keys, or private keys. Remove secrets before saving.",
            400,
          );
        }
      }
    }
  }
}

function cleanList(
  values: readonly string[] | undefined,
  maxItems = 30,
  maxLen = 220,
): string[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const cleaned = cleanText(raw, maxLen, false);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function splitTokens(raw: string | undefined, maxItems = 25): string[] {
  if (!raw || !raw.trim()) return [];
  return cleanList(
    raw
      .split(/[\n;,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    maxItems,
    200,
  );
}

function readStr(obj: Record<string, unknown>, key: string, maxLen = 4000): string {
  const val = obj[key];
  return typeof val === "string" ? cleanText(val, maxLen, true) : "";
}

function readStrList(
  obj: Record<string, unknown>,
  key: string,
  maxItems = 30,
): string[] {
  const val = obj[key];
  if (!Array.isArray(val)) return [];
  return cleanList(
    val.filter((entry): entry is string => typeof entry === "string"),
    maxItems,
  );
}

function parseObjections(raw: unknown): PlaybookObjection[] {
  if (!Array.isArray(raw)) return [];
  const out: PlaybookObjection[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const objection =
      typeof rec.objection === "string" ? cleanText(rec.objection, 320) : "";
    const response =
      typeof rec.response === "string" ? cleanText(rec.response, 600) : "";
    if (!objection) continue;
    const key = objection.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ objection, response });
    if (out.length >= 20) break;
  }
  return out;
}

function parseResponses(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    const cleanKey = cleanText(k, 64);
    if (!cleanKey || typeof v !== "string") continue;
    const cleanVal = cleanText(v, 1000, true);
    if (!cleanVal) continue;
    out[cleanKey] = cleanVal;
    count++;
  }
  return out;
}

export function parseBusinessDna(item: Item): BusinessDnaData {
  const d = item.data ?? {};
  const rawPlaybook = typeof d.playbookId === "string" ? d.playbookId : "";
  const playbookId: PlaybookId | "" = isPlaybookId(rawPlaybook)
    ? rawPlaybook
    : "";
  const secondaryPlaybookIds = Array.isArray(d.secondaryPlaybookIds)
    ? d.secondaryPlaybookIds.filter(
        (id): id is PlaybookId => isPlaybookId(id) && id !== playbookId,
      )
    : [];

  const rawOp =
    d.operationalConstraints &&
    typeof d.operationalConstraints === "object" &&
    !Array.isArray(d.operationalConstraints)
      ? (d.operationalConstraints as Record<string, unknown>)
      : {};

  return {
    text: readStr(d, "text", MAX_DNA_TEXT_CHARS),
    playbookId,
    secondaryPlaybookIds: Array.from(new Set(secondaryPlaybookIds)).slice(0, 3),
    summary: readStr(d, "summary", 1800),
    offer: readStr(d, "offer", 2400),
    problemSolved: readStr(d, "problemSolved", 2400),
    industries: readStrList(d, "industries"),
    geographies: readStrList(d, "geographies"),
    companySize: readStr(d, "companySize", 320),
    roles: readStrList(d, "roles"),
    triggers: readStrList(d, "triggers"),
    channels: readStrList(d, "channels"),
    queries: readStrList(d, "queries"),
    qualification: readStrList(d, "qualification"),
    disqualifiers: readStrList(d, "disqualifiers"),
    objections: parseObjections(d.objections),
    entryOffers: readStrList(d, "entryOffers"),
    metrics: readStrList(d, "metrics"),
    compliance: readStrList(d, "compliance"),
    stages: readStrList(d, "stages", 16),
    brandVoice: readStr(d, "brandVoice", 320),
    messagingTaboos: readStrList(d, "messagingTaboos"),
    operationalConstraints: {
      capacityNote: readStr(rawOp, "capacityNote", 400),
      responseSla: readStr(rawOp, "responseSla", 200),
      deliveryModel: readStr(rawOp, "deliveryModel", 240),
      approvalGates: readStrList(rawOp, "approvalGates", 20),
      excludedAccounts: readStrList(rawOp, "excludedAccounts", 60),
    },
    industryResponses: parseResponses(d.industryResponses),
    sourceProvenance: readStrList(d, "sourceProvenance", 20),
    version:
      typeof d.version === "number" && Number.isFinite(d.version)
        ? Math.max(1, Math.floor(d.version))
        : 1,
    updatedBy: readStr(d, "updatedBy", 160),
    approvedBy: readStr(d, "approvedBy", 160),
    approvedAt: readStr(d, "approvedAt", 64),
    approvalNote: readStr(d, "approvalNote", 800),
    clientApprovalId: readStr(d, "clientApprovalId", 128),
    clientReportId: readStr(d, "clientReportId", 128),
    campaignSyncedAt: readStr(d, "campaignSyncedAt", 64),
    campaignSyncedBy: readStr(d, "campaignSyncedBy", 160),
  };
}

function parseCommercialConstraints(item: Item): CommercialConstraintsData {
  const d = item.data ?? {};
  return {
    adminOnly: true,
    averageDealSize: readStr(d, "averageDealSize", 240),
    minimumProjectSize: readStr(d, "minimumProjectSize", 240),
    grossMarginPct: readStr(d, "grossMarginPct", 160),
    salesCycleLength: readStr(d, "salesCycleLength", 200),
    preferredModel: readStr(d, "preferredModel", 160),
    proposedFeeOrRetainer: readStr(d, "proposedFeeOrRetainer", 320),
    monthlyOperatingCap: readStr(d, "monthlyOperatingCap", 320),
    monthlyAdBudget: readStr(d, "monthlyAdBudget", 240),
    targetCplOrRoas: readStr(d, "targetCplOrRoas", 240),
    billingContact: readStr(d, "billingContact", 320),
    commercialNotes: readStr(d, "commercialNotes", 2400),
    updatedBy: readStr(d, "updatedBy", 160),
  };
}

function compileSafeStrategyText(
  clientName: string,
  dna: Omit<
    BusinessDnaData,
    | "text"
    | "version"
    | "updatedBy"
    | "approvedBy"
    | "approvedAt"
    | "approvalNote"
    | "clientApprovalId"
    | "clientReportId"
    | "campaignSyncedAt"
    | "campaignSyncedBy"
  >,
): string {
  const lines: string[] = [];
  const pbLabel = dna.playbookId
    ? [dna.playbookId, ...dna.secondaryPlaybookIds]
        .map((id) => getPlaybook(id)?.name ?? id)
        .join(" + ")
    : "Custom Multi-Industry";

  lines.push(`# Business DNA & GTM Strategy — ${clientName}`);
  lines.push(`Playbook: ${pbLabel}`);
  if (dna.summary) lines.push(`\nExecutive Summary:\n${dna.summary}`);
  if (dna.offer) lines.push(`\nPriority Offer:\n${dna.offer}`);
  if (dna.problemSolved) lines.push(`\nCore Problem Solved:\n${dna.problemSolved}`);

  const icpLines: string[] = [];
  if (dna.industries.length)
    icpLines.push(`- Target Industries: ${dna.industries.join(", ")}`);
  if (dna.geographies.length)
    icpLines.push(`- Target Geographies: ${dna.geographies.join(", ")}`);
  if (dna.companySize) icpLines.push(`- Company Size Band: ${dna.companySize}`);
  if (dna.roles.length)
    icpLines.push(`- Decision-Maker Roles: ${dna.roles.join(", ")}`);
  if (icpLines.length) lines.push(`\nIdeal Customer Profile:\n${icpLines.join("\n")}`);

  if (dna.triggers.length) {
    lines.push(
      `\nBuying Triggers:\n${dna.triggers.map((t) => `- ${t}`).join("\n")}`,
    );
  }
  if (dna.channels.length) {
    lines.push(`\nApproved Channels: ${dna.channels.join(", ")}`);
  }
  if (dna.queries.length) {
    lines.push(
      `\nDiscovery & Research Queries:\n${dna.queries.map((q) => `- ${q}`).join("\n")}`,
    );
  }
  if (dna.qualification.length) {
    lines.push(
      `\nQualification Criteria:\n${dna.qualification.map((q) => `- ${q}`).join("\n")}`,
    );
  }
  if (dna.disqualifiers.length) {
    lines.push(
      `\nHard Disqualifiers:\n${dna.disqualifiers.map((q) => `- ${q}`).join("\n")}`,
    );
  }
  if (dna.entryOffers.length) {
    lines.push(
      `\nEntry Offers:\n${dna.entryOffers.map((e) => `- ${e}`).join("\n")}`,
    );
  }
  if (dna.objections.length) {
    lines.push(
      `\nKey Objections & Responses:\n${dna.objections
        .map((o) => `- ${o.objection}${o.response ? ` -> ${o.response}` : ""}`)
        .join("\n")}`,
    );
  }
  if (dna.stages.length) {
    lines.push(`\nPipeline Stages: ${dna.stages.join(" -> ")}`);
  }
  if (dna.metrics.length) {
    lines.push(
      `\nNorth-Star Metrics:\n${dna.metrics.map((m) => `- ${m}`).join("\n")}`,
    );
  }
  if (dna.compliance.length || dna.messagingTaboos.length || dna.brandVoice) {
    const guardrails: string[] = [];
    if (dna.brandVoice) guardrails.push(`- Brand Voice: ${dna.brandVoice}`);
    for (const c of dna.compliance) guardrails.push(`- Compliance: ${c}`);
    for (const t of dna.messagingTaboos)
      guardrails.push(`- Prohibited Claim / Taboo: ${t}`);
    lines.push(`\nCompliance & Voice Guardrails:\n${guardrails.join("\n")}`);
  }

  const op = dna.operationalConstraints;
  const opLines: string[] = [];
  if (op.deliveryModel) opLines.push(`- Delivery Model: ${op.deliveryModel}`);
  if (op.capacityNote) opLines.push(`- Capacity & Lead Time: ${op.capacityNote}`);
  if (op.responseSla) opLines.push(`- Handoff Response SLA: ${op.responseSla}`);
  if (op.approvalGates.length)
    opLines.push(`- Approval Gates: ${op.approvalGates.join("; ")}`);
  if (op.excludedAccounts.length)
    opLines.push(`- Excluded Accounts: ${op.excludedAccounts.join(", ")}`);
  if (opLines.length) {
    lines.push(
      `\nOperational Constraints (Non-Financial):\n${opLines.join("\n")}`,
    );
  }

  const responseEntries = Object.entries(dna.industryResponses);
  if (responseEntries.length > 0) {
    const qLookup = new Map<string, string>();
    for (const pb of PLAYBOOKS) {
      for (const q of pb.onboardingQuestions) {
        qLookup.set(q.id, q.label);
      }
    }
    const respLines = responseEntries.map(
      ([k, v]) => `- ${qLookup.get(k) ?? k}: ${v}`,
    );
    lines.push(`\nVertical Specifics:\n${respLines.join("\n")}`);
  }

  return cleanText(redactSecrets(lines.join("\n")), MAX_DNA_TEXT_CHARS, true);
}

/**
 * Synchronous, strictly client-scoped, approved-only, bounded Business DNA context for AI prompts.
 * Never returns draft DNA, private financial/commercial constraints, or secrets.
 */
export function dnaContext(clientId: string): string {
  const cleanClient = typeof clientId === "string" ? clientId.trim() : "";
  if (!cleanClient || !clientIdSchema.safeParse(cleanClient).success) return "";

  const approved = items(cleanClient, "business_dna")
    .filter((i) => i.status === "approved")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  if (approved.length === 0) return "";

  const dna = parseBusinessDna(approved[0]);
  const pbLabel = dna.playbookId
    ? [dna.playbookId, ...dna.secondaryPlaybookIds]
        .map((id) => getPlaybook(id)?.shortName ?? id)
        .join(" + ")
    : "Custom";

  const lines: string[] = [`Business DNA (${pbLabel}):`];
  if (dna.offer) lines.push(`Offer: ${cleanText(dna.offer, 220)}`);
  if (dna.problemSolved)
    lines.push(`Problem Solved: ${cleanText(dna.problemSolved, 180)}`);
  if (dna.industries.length)
    lines.push(`ICP Industries: ${dna.industries.slice(0, 8).join(", ")}`);
  if (dna.geographies.length)
    lines.push(`Geographies: ${dna.geographies.slice(0, 6).join(", ")}`);
  if (dna.companySize) lines.push(`Company Size: ${dna.companySize}`);
  if (dna.roles.length)
    lines.push(`Buyer Roles: ${dna.roles.slice(0, 8).join(", ")}`);
  if (dna.triggers.length)
    lines.push(`Triggers: ${dna.triggers.slice(0, 5).join("; ")}`);
  if (dna.channels.length)
    lines.push(`Channels: ${dna.channels.slice(0, 6).join(", ")}`);
  if (dna.qualification.length)
    lines.push(`Qualification: ${dna.qualification.slice(0, 4).join("; ")}`);
  if (dna.disqualifiers.length)
    lines.push(`Disqualifiers: ${dna.disqualifiers.slice(0, 4).join("; ")}`);
  if (dna.entryOffers.length)
    lines.push(`Entry Offers: ${dna.entryOffers.slice(0, 3).join("; ")}`);
  if (dna.compliance.length)
    lines.push(`Compliance: ${dna.compliance.slice(0, 4).join("; ")}`);
  if (dna.messagingTaboos.length)
    lines.push(
      `Prohibited Claims: ${dna.messagingTaboos.slice(0, 4).join("; ")}`,
    );
  if (dna.stages.length)
    lines.push(`Stages: ${dna.stages.slice(0, 8).join(" -> ")}`);
  if (dna.metrics.length)
    lines.push(`Metrics: ${dna.metrics.slice(0, 4).join(", ")}`);
  if (dna.operationalConstraints.capacityNote)
    lines.push(`Capacity: ${dna.operationalConstraints.capacityNote}`);
  if (dna.operationalConstraints.excludedAccounts.length) {
    lines.push(
      `Excluded Accounts: ${dna.operationalConstraints.excludedAccounts.slice(0, 8).join(", ")}`,
    );
  }
  if (dna.summary && lines.join("\n").length < MAX_DNA_AI_CONTEXT_CHARS - 120) {
    lines.push(`Summary: ${cleanText(dna.summary, 240)}`);
  }

  const raw = redactSecrets(lines.join("\n"))
    .replace(/\[(?:END )?APPROVED CLIENT KNOWLEDGE[^\]]*\]/gi, "")
    .trim();

  if (raw.length <= MAX_DNA_AI_CONTEXT_CHARS) return raw;
  return raw.slice(0, MAX_DNA_AI_CONTEXT_CHARS - 1).trimEnd() + "…";
}

function getLatestItem(
  clientId: string,
  kind: "business_dna" | "dna_commercial",
  id?: string,
): Item | null {
  const list = items(clientId, kind).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  if (id) {
    const match = list.find((item) => item.id === id);
    if (!match) throw new Problem("Business DNA record not found.", 404);
    return match;
  }
  return list[0] ?? null;
}

function buildPrefilledDnaFromSources(
  campaign: Campaign,
  primaryId: PlaybookId | "",
  secondaryIds: PlaybookId[],
  existing: BusinessDnaData | null,
  overwrite: boolean,
): {
  dna: Omit<
    BusinessDnaData,
    | "version"
    | "updatedBy"
    | "approvedBy"
    | "approvedAt"
    | "approvalNote"
    | "clientApprovalId"
    | "clientReportId"
    | "campaignSyncedAt"
    | "campaignSyncedBy"
  >;
} {
  const intake: IntakeAnswers | null = campaign.intake?.answers ?? null;
  const detectedFromIntake = intake ? resolveIntakePlaybook(intake) : null;
  const resolvedPrimary: PlaybookId | "" =
    primaryId ||
    detectedFromIntake?.primaryId ||
    detectPlaybookFromText(
      [campaign.offer, campaign.market, campaign.roles, campaign.proof].join(" "),
    ) ||
    "";
  const resolvedSecondaries = (
    secondaryIds.length > 0
      ? secondaryIds
      : (detectedFromIntake?.secondaryIds ?? [])
  ).filter((id): id is PlaybookId => isPlaybookId(id) && id !== resolvedPrimary);

  const composed = resolvedPrimary
    ? composePlaybooks(resolvedPrimary, resolvedSecondaries)
    : null;

  const provenance: string[] = [];
  if (composed) provenance.push(`Playbook: ${composed.label}`);
  if (campaign.intake) {
    provenance.push(
      `Onboarding intake (${campaign.intake.status}${campaign.intake.submittedAt ? `, ${campaign.intake.submittedAt.slice(0, 10)}` : ""})`,
    );
  }
  if (campaign.offer || campaign.market || campaign.roles) {
    provenance.push("Campaign brief");
  }

  const pickStr = (cur: string | undefined, next: string): string => {
    if (!overwrite && cur && cur.trim()) return cur.trim();
    return next.trim() || cur?.trim() || "";
  };
  const pickArr = (cur: string[] | undefined, next: string[]): string[] => {
    if (!overwrite && cur && cur.length > 0) return cur;
    return next.length > 0 ? next : (cur ?? []);
  };

  const offer = pickStr(
    existing?.offer,
    intake?.company.primaryOffer || campaign.offer || "",
  );
  const problemSolved = pickStr(
    existing?.problemSolved,
    intake?.company.problemSolved || "",
  );

  const industries = pickArr(
    existing?.industries,
    cleanList([
      ...splitTokens(intake?.icp.targetIndustries),
      ...(composed?.icp.industries ?? []),
    ]),
  );
  const geographies = pickArr(
    existing?.geographies,
    cleanList([
      ...splitTokens(intake?.icp.targetGeographies),
      ...splitTokens(campaign.market),
      ...(composed?.icp.geographies ?? []),
    ]),
  );
  const companySize = pickStr(
    existing?.companySize,
    intake?.icp.companySizeBands || composed?.icp.companySize || "",
  );
  const roles = pickArr(
    existing?.roles,
    cleanList([
      ...splitTokens(intake?.icp.decisionMakers),
      ...splitTokens(intake?.icp.economicBuyer),
      ...splitTokens(campaign.roles),
      ...(composed?.roles ?? []),
    ]),
  );
  const triggers = pickArr(
    existing?.triggers,
    cleanList([
      ...splitTokens(intake?.signals.buyingTriggers),
      ...(composed?.triggers ?? []),
    ]),
  );
  const channels = pickArr(
    existing?.channels,
    cleanList([
      ...(intake?.outbound.approvedChannels ?? []),
      ...(intake?.ads.channels ?? []),
      ...(composed?.channels ?? []),
    ]),
  );
  const queries = pickArr(
    existing?.queries,
    cleanList([
      ...splitTokens(intake?.ads.highIntentKeywords),
      ...(composed?.queries ?? []),
    ]),
  );
  const qualification = pickArr(
    existing?.qualification,
    cleanList([
      ...splitTokens(intake?.handoff.qualificationRule),
      ...splitTokens(intake?.icp.technicalQualifiers),
      ...(composed?.qualification ?? []),
    ]),
  );
  const disqualifiers = pickArr(
    existing?.disqualifiers,
    cleanList([
      ...splitTokens(intake?.signals.hardDisqualifiers),
      ...splitTokens(intake?.icp.procurementBlockers),
      ...(composed?.icp.disqualifiers ?? []),
    ]),
  );
  const objections: PlaybookObjection[] =
    !overwrite && existing && existing.objections.length > 0
      ? existing.objections
      : (composed?.objections ?? []);
  const entryOffers = pickArr(existing?.entryOffers, composed?.entryOffers ?? []);
  const metrics = pickArr(existing?.metrics, composed?.metrics ?? []);
  const compliance = pickArr(
    existing?.compliance,
    cleanList([
      ...splitTokens(intake?.proof.certifications),
      ...(composed?.compliance ?? []),
    ]),
  );
  const stages = pickArr(
    existing?.stages,
    composed?.stages ?? [
      "Account Qualified",
      "Discovery",
      "Technical Review",
      "Proposal",
      "Negotiation",
      "Won",
    ],
  );
  const brandVoice = pickStr(
    existing?.brandVoice,
    intake?.proof.brandVoice || "",
  );
  const messagingTaboos = pickArr(
    existing?.messagingTaboos,
    splitTokens(intake?.proof.messagingTaboos),
  );

  const excludedAccounts = pickArr(
    existing?.operationalConstraints.excludedAccounts,
    cleanList([
      ...splitTokens(intake?.outbound.exclusions, 40),
      ...splitTokens(campaign.exclusions, 40),
    ], 60),
  );

  const operationalConstraints: OperationalConstraints = {
    capacityNote: pickStr(
      existing?.operationalConstraints.capacityNote,
      intake?.company.monthlyCapacity || campaign.scope || "",
    ),
    responseSla: pickStr(
      existing?.operationalConstraints.responseSla,
      intake?.handoff.responseSla || "",
    ),
    deliveryModel: pickStr(
      existing?.operationalConstraints.deliveryModel,
      intake?.company.engagementModel || "",
    ),
    approvalGates: pickArr(
      existing?.operationalConstraints.approvalGates,
      cleanList([
        intake?.proof.shareableReferences || "",
        "Staff approval required before external outreach or client publishing",
      ]),
    ),
    excludedAccounts,
  };

  const industryResponses =
    !overwrite && existing && Object.keys(existing.industryResponses).length > 0
      ? existing.industryResponses
      : parseResponses(intake?.industryResponses ?? {});

  const clientName = campaignDisplayName(campaign);
  const summary = pickStr(
    existing?.summary,
    [
      offer
        ? `${clientName} focuses on ${cleanText(offer, 240)}.`
        : `${clientName} GTM strategy blueprint.`,
      industries.length
        ? `Target verticals: ${industries.slice(0, 4).join(", ")}.`
        : "",
      roles.length ? `Primary buyers: ${roles.slice(0, 4).join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  );

  const core = {
    playbookId: resolvedPrimary,
    secondaryPlaybookIds: resolvedSecondaries,
    summary,
    offer,
    problemSolved,
    industries,
    geographies,
    companySize,
    roles,
    triggers,
    channels,
    queries,
    qualification,
    disqualifiers,
    objections,
    entryOffers,
    metrics,
    compliance,
    stages,
    brandVoice,
    messagingTaboos,
    operationalConstraints,
    industryResponses,
    sourceProvenance: cleanList(provenance, 20),
  };

  return {
    dna: {
      ...core,
      text: compileSafeStrategyText(clientName, core),
    },
  };
}

function buildSummary(ctx: Context): DnaSummaryPayload {
  const clientId = ctx.campaign.id;
  const visible = filterItemsForRole(items(clientId), ctx.role);

  const dnaItem =
    visible
      .filter((i) => i.kind === "business_dna")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  const parsed = dnaItem ? parseBusinessDna(dnaItem) : null;

  let commercial: CommercialConstraintsData | null = null;
  let commercialItemId: string | null = null;
  if (ctx.role === "admin") {
    const commItem =
      items(clientId, "dna_commercial").sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      )[0] ?? null;
    if (commItem) {
      commercial = parseCommercialConstraints(commItem);
      commercialItemId = commItem.id;
    }
  }

  const linkedApprovalItem = parsed?.clientApprovalId
    ? visible.find(
        (i) =>
          i.id === parsed.clientApprovalId && isClientFacingApproval(i),
      ) ?? null
    : null;
  const linkedReportItem = parsed?.clientReportId
    ? visible.find(
        (i) => i.kind === "report" && i.id === parsed.clientReportId,
      ) ?? null
    : null;

  const intakePlaybook = ctx.campaign.intake?.answers
    ? resolveIntakePlaybook(ctx.campaign.intake.answers).primaryId ?? ""
    : "";

  return {
    dna: dnaItem,
    parsed,
    commercial,
    commercialItemId,
    linkedApproval: linkedApprovalItem
      ? {
          id: linkedApprovalItem.id,
          title: linkedApprovalItem.title,
          status: linkedApprovalItem.status,
          updatedAt: linkedApprovalItem.updatedAt,
          feedbackCount: extractFeedback(linkedApprovalItem.data).length,
        }
      : null,
    linkedReport: linkedReportItem
      ? {
          id: linkedReportItem.id,
          title: linkedReportItem.title,
          status: linkedReportItem.status,
          publishedAt: readStr(linkedReportItem.data, "publishedAt", 64),
        }
      : null,
    aiContextPreview: dnaContext(clientId),
    hasIntake: Boolean(ctx.campaign.intake?.answers),
    intakeStatus: ctx.campaign.intake?.status ?? null,
    intakePlaybookId: intakePlaybook,
    role: ctx.role,
  };
}

// ---------- Strict Zod Schemas ----------

const emptyPayloadSchema = z.strictObject({}).default({});

const prefillSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  playbookId: z.union([z.literal(""), z.enum(PLAYBOOK_IDS)]).optional(),
  secondaryPlaybookIds: z.array(z.enum(PLAYBOOK_IDS)).max(3).optional(),
  overwrite: z.boolean().default(false),
});

const objectionSchema = z.strictObject({
  objection: z.string().trim().min(1).max(320),
  response: z.string().trim().max(600).default(""),
});

const operationalConstraintsSchema = z.strictObject({
  capacityNote: z.string().trim().max(400).default(""),
  responseSla: z.string().trim().max(200).default(""),
  deliveryModel: z.string().trim().max(240).default(""),
  approvalGates: z.array(z.string().trim().max(200)).max(20).default([]),
  excludedAccounts: z.array(z.string().trim().max(200)).max(60).default([]),
});

const saveDnaSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  playbookId: z.union([z.literal(""), z.enum(PLAYBOOK_IDS)]).default(""),
  secondaryPlaybookIds: z.array(z.enum(PLAYBOOK_IDS)).max(3).default([]),
  summary: z.string().trim().max(1800).default(""),
  offer: z.string().trim().max(2400).default(""),
  problemSolved: z.string().trim().max(2400).default(""),
  industries: z.array(z.string().trim().max(180)).max(30).default([]),
  geographies: z.array(z.string().trim().max(180)).max(30).default([]),
  companySize: z.string().trim().max(320).default(""),
  roles: z.array(z.string().trim().max(180)).max(30).default([]),
  triggers: z.array(z.string().trim().max(240)).max(30).default([]),
  channels: z.array(z.string().trim().max(180)).max(30).default([]),
  queries: z.array(z.string().trim().max(260)).max(30).default([]),
  qualification: z.array(z.string().trim().max(260)).max(30).default([]),
  disqualifiers: z.array(z.string().trim().max(260)).max(30).default([]),
  objections: z.array(objectionSchema).max(20).default([]),
  entryOffers: z.array(z.string().trim().max(260)).max(20).default([]),
  metrics: z.array(z.string().trim().max(220)).max(20).default([]),
  compliance: z.array(z.string().trim().max(260)).max(25).default([]),
  stages: z.array(z.string().trim().max(120)).max(16).default([]),
  brandVoice: z.string().trim().max(320).default(""),
  messagingTaboos: z.array(z.string().trim().max(240)).max(20).default([]),
  operationalConstraints: operationalConstraintsSchema.default({
    capacityNote: "",
    responseSla: "",
    deliveryModel: "",
    approvalGates: [],
    excludedAccounts: [],
  }),
  industryResponses: z
    .record(z.string().trim().min(1).max(64), z.string().trim().max(1000))
    .refine((r) => Object.keys(r).length <= 40, {
      message: "Too many vertical response fields.",
    })
    .default({}),
  customText: z.string().trim().max(MAX_DNA_TEXT_CHARS).optional(),
  resetApproval: z.boolean().default(true),
});

const saveCommercialSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  averageDealSize: z.string().trim().max(240).default(""),
  minimumProjectSize: z.string().trim().max(240).default(""),
  grossMarginPct: z.string().trim().max(160).default(""),
  salesCycleLength: z.string().trim().max(200).default(""),
  preferredModel: z.string().trim().max(160).default(""),
  proposedFeeOrRetainer: z.string().trim().max(320).default(""),
  monthlyOperatingCap: z.string().trim().max(320).default(""),
  monthlyAdBudget: z.string().trim().max(240).default(""),
  targetCplOrRoas: z.string().trim().max(240).default(""),
  billingContact: z.string().trim().max(320).default(""),
  commercialNotes: z.string().trim().max(2400).default(""),
});

const approveSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  note: z.string().trim().max(800).default(""),
  syncCampaign: z.boolean().default(false),
});

const revokeSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  reason: z.string().trim().max(600).default(""),
});

const syncCampaignSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
});

const shareClientSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  mode: z.enum(["approval", "report"]),
  title: z.string().trim().max(200).default(""),
  note: z.string().trim().max(1200).default(""),
  due: z
    .union([z.literal(""), z.iso.date(), z.iso.datetime({ offset: true })])
    .default(""),
});

const aiRefineSchema = z.strictObject({
  id: z.string().trim().min(1).max(128).optional(),
  focus: z.string().trim().max(400).default(""),
});

function parseStrict<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Problem(
      issue?.message
        ? `Invalid input: ${issue.message}`
        : "Invalid Business DNA request payload.",
      400,
    );
  }
  return parsed.data;
}

function syncApprovedDnaToCampaign(
  ctx: Context,
  dnaItem: Item,
  parsed: BusinessDnaData,
): { campaign: Campaign; dna: Item } {
  if (dnaItem.status !== "approved") {
    throw new Problem(
      "Approve Business DNA before syncing to campaign strategy.",
      400,
    );
  }
  const clientId = ctx.campaign.id;
  const now = new Date().toISOString();

  // Separate transaction: update ONLY safe non-financial campaign fields
  const updatedCampaign = updateCampaign(clientId, (current) => {
    const marketText = [
      parsed.geographies.join(", "),
      parsed.industries.join(", "),
      parsed.companySize,
    ]
      .filter(Boolean)
      .join(" | ")
      .slice(0, 2400);

    const scopeText = [
      parsed.operationalConstraints.capacityNote,
      parsed.qualification.slice(0, 4).join("; "),
    ]
      .filter(Boolean)
      .join(" | ")
      .slice(0, 2400);

    const exclusionsText = cleanList(
      [
        ...splitTokens(current.exclusions, 40),
        ...parsed.operationalConstraints.excludedAccounts,
      ],
      60,
    )
      .join(", ")
      .slice(0, 2400);

    return {
      ...current,
      offer: (parsed.offer || current.offer).slice(0, 2400),
      market: marketText || current.market,
      roles: (parsed.roles.join(", ") || current.roles).slice(0, 2400),
      scope: scopeText || current.scope,
      exclusions: exclusionsText || current.exclusions,
    };
  });

  // Separate put call (never nested inside updateCampaign)
  const updatedDna = put(
    clientId,
    {
      kind: "business_dna",
      title: dnaItem.title,
      status: dnaItem.status,
      targetId: dnaItem.targetId,
      due: dnaItem.due,
      data: {
        ...dnaItem.data,
        campaignSyncedAt: now,
        campaignSyncedBy: ctx.actor,
      },
    },
    dnaItem.id,
  );

  return { campaign: updatedCampaign, dna: updatedDna };
}

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = ctx.campaign.id;
  const clientName = campaignDisplayName(ctx.campaign);
  const now = new Date().toISOString();

  switch (action) {
    case "summary": {
      parseStrict(emptyPayloadSchema, payload);
      return buildSummary(ctx);
    }

    case "prefill": {
      const input = parseStrict(prefillSchema, payload);
      const existingItem = getLatestItem(clientId, "business_dna", input.id);
      const existingParsed = existingItem ? parseBusinessDna(existingItem) : null;

      const { dna } = buildPrefilledDnaFromSources(
        ctx.campaign,
        input.playbookId ?? existingParsed?.playbookId ?? "",
        input.secondaryPlaybookIds ?? existingParsed?.secondaryPlaybookIds ?? [],
        existingParsed,
        input.overwrite,
      );

      assertNoSecretsInValues([
        dna.summary,
        dna.offer,
        dna.problemSolved,
        dna.text,
        dna.industries,
        dna.roles,
        dna.triggers,
        dna.queries,
        dna.qualification,
        dna.disqualifiers,
        dna.compliance,
        dna.industryResponses,
      ]);

      const nextVersion = existingParsed ? existingParsed.version + 1 : 1;
      const savedDna = put(
        clientId,
        {
          kind: "business_dna",
          title: existingItem?.title || `${clientName} Business DNA`,
          status: "draft",
          data: {
            ...dna,
            version: nextVersion,
            updatedBy: ctx.actor,
            approvedBy: "",
            approvedAt: "",
            approvalNote: "",
            clientApprovalId: existingParsed?.clientApprovalId ?? "",
            clientReportId: existingParsed?.clientReportId ?? "",
            campaignSyncedAt: existingParsed?.campaignSyncedAt ?? "",
            campaignSyncedBy: existingParsed?.campaignSyncedBy ?? "",
          },
        },
        existingItem?.id,
      );

      // Admin-only: separately extract private financial/commercial intake data
      if (ctx.role === "admin") {
        const fullCampaign = readCampaign(clientId);
        const intake = fullCampaign?.intake?.answers;
        if (intake || fullCampaign?.terms) {
          const existingComm = getLatestItem(clientId, "dna_commercial");
          const prevComm = existingComm
            ? parseCommercialConstraints(existingComm)
            : null;
          const pick = (cur: string | undefined, next: string) =>
            !input.overwrite && cur && cur.trim()
              ? cur.trim()
              : next.trim() || cur?.trim() || "";

          put(
            clientId,
            {
              kind: "dna_commercial",
              title: `${clientName} Private Commercial Constraints`,
              status: "private",
              data: {
                adminOnly: true,
                averageDealSize: pick(
                  prevComm?.averageDealSize,
                  intake?.company.averageDealSize ?? "",
                ),
                minimumProjectSize: pick(
                  prevComm?.minimumProjectSize,
                  intake?.company.minimumProjectSize ?? "",
                ),
                grossMarginPct: pick(
                  prevComm?.grossMarginPct,
                  intake?.company.grossMarginPct ?? "",
                ),
                salesCycleLength: pick(
                  prevComm?.salesCycleLength,
                  intake?.company.salesCycleLength ?? "",
                ),
                preferredModel: pick(
                  prevComm?.preferredModel,
                  intake?.commercial.preferredModel ?? "",
                ),
                proposedFeeOrRetainer: pick(
                  prevComm?.proposedFeeOrRetainer,
                  intake?.commercial.proposedFeeOrRetainer ?? "",
                ),
                monthlyOperatingCap: pick(
                  prevComm?.monthlyOperatingCap,
                  intake?.commercial.monthlyOperatingCap ?? "",
                ),
                monthlyAdBudget: pick(
                  prevComm?.monthlyAdBudget,
                  intake?.ads.monthlyAdBudget ?? "",
                ),
                targetCplOrRoas: pick(
                  prevComm?.targetCplOrRoas,
                  intake?.ads.targetCplOrRoas ?? "",
                ),
                billingContact: pick(
                  prevComm?.billingContact,
                  intake?.commercial.billingContact ?? "",
                ),
                commercialNotes: pick(
                  prevComm?.commercialNotes,
                  [fullCampaign?.terms, intake?.commercial.kickoffNotes]
                    .filter(Boolean)
                    .join("\n"),
                ),
                updatedBy: ctx.actor,
              },
            },
            existingComm?.id,
          );
        }
      }

      return { item: savedDna, state: buildSummary(ctx) };
    }

    case "save": {
      const input = parseStrict(saveDnaSchema, payload);
      const existingItem = getLatestItem(clientId, "business_dna", input.id);
      const existingParsed = existingItem ? parseBusinessDna(existingItem) : null;

      assertNoSecretsInValues([
        input.title,
        input.summary,
        input.offer,
        input.problemSolved,
        input.companySize,
        input.brandVoice,
        input.customText,
        input.industries,
        input.geographies,
        input.roles,
        input.triggers,
        input.channels,
        input.queries,
        input.qualification,
        input.disqualifiers,
        input.entryOffers,
        input.metrics,
        input.compliance,
        input.stages,
        input.messagingTaboos,
        input.operationalConstraints.capacityNote,
        input.operationalConstraints.responseSla,
        input.operationalConstraints.deliveryModel,
        input.operationalConstraints.approvalGates,
        input.operationalConstraints.excludedAccounts,
        input.industryResponses,
        input.objections.flatMap((o) => [o.objection, o.response]),
      ]);

      const secondaryClean = Array.from(
        new Set(
          input.secondaryPlaybookIds.filter((id) => id !== input.playbookId),
        ),
      ).slice(0, 3);

      const core = {
        playbookId: input.playbookId,
        secondaryPlaybookIds: secondaryClean,
        summary: cleanText(input.summary, 1800, true),
        offer: cleanText(input.offer, 2400, true),
        problemSolved: cleanText(input.problemSolved, 2400, true),
        industries: cleanList(input.industries),
        geographies: cleanList(input.geographies),
        companySize: cleanText(input.companySize, 320),
        roles: cleanList(input.roles),
        triggers: cleanList(input.triggers),
        channels: cleanList(input.channels),
        queries: cleanList(input.queries),
        qualification: cleanList(input.qualification),
        disqualifiers: cleanList(input.disqualifiers),
        objections: parseObjections(input.objections),
        entryOffers: cleanList(input.entryOffers, 20),
        metrics: cleanList(input.metrics, 20),
        compliance: cleanList(input.compliance, 25),
        stages: cleanList(input.stages, 16),
        brandVoice: cleanText(input.brandVoice, 320),
        messagingTaboos: cleanList(input.messagingTaboos, 20),
        operationalConstraints: {
          capacityNote: cleanText(input.operationalConstraints.capacityNote, 400),
          responseSla: cleanText(input.operationalConstraints.responseSla, 200),
          deliveryModel: cleanText(
            input.operationalConstraints.deliveryModel,
            240,
          ),
          approvalGates: cleanList(
            input.operationalConstraints.approvalGates,
            20,
          ),
          excludedAccounts: cleanList(
            input.operationalConstraints.excludedAccounts,
            60,
          ),
        },
        industryResponses: parseResponses(input.industryResponses),
        sourceProvenance: cleanList(
          [
            ...(existingParsed?.sourceProvenance ?? []),
            `Edited by ${ctx.actor} (${now.slice(0, 10)})`,
          ],
          20,
        ),
      };

      const compiledText =
        input.customText && input.customText.trim()
          ? cleanText(redactSecrets(input.customText), MAX_DNA_TEXT_CHARS, true)
          : compileSafeStrategyText(clientName, core);

      const keepApproved =
        !input.resetApproval && existingItem?.status === "approved";

      const saved = put(
        clientId,
        {
          kind: "business_dna",
          title:
            input.title || existingItem?.title || `${clientName} Business DNA`,
          status: keepApproved ? "approved" : "draft",
          data: {
            ...core,
            text: compiledText,
            version: existingParsed ? existingParsed.version + 1 : 1,
            updatedBy: ctx.actor,
            approvedBy: keepApproved ? (existingParsed?.approvedBy ?? "") : "",
            approvedAt: keepApproved ? (existingParsed?.approvedAt ?? "") : "",
            approvalNote: keepApproved
              ? (existingParsed?.approvalNote ?? "")
              : "",
            clientApprovalId: existingParsed?.clientApprovalId ?? "",
            clientReportId: existingParsed?.clientReportId ?? "",
            campaignSyncedAt: existingParsed?.campaignSyncedAt ?? "",
            campaignSyncedBy: existingParsed?.campaignSyncedBy ?? "",
          },
        },
        existingItem?.id,
      );

      return { item: saved, state: buildSummary(ctx) };
    }

    case "save_commercial": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Only administrators can manage private commercial and financial constraints.",
          403,
        );
      }
      const input = parseStrict(saveCommercialSchema, payload);
      const existingComm = getLatestItem(clientId, "dna_commercial", input.id);

      assertNoSecretsInValues([
        input.billingContact,
        input.commercialNotes,
        input.proposedFeeOrRetainer,
        input.monthlyOperatingCap,
      ]);

      const saved = put(
        clientId,
        {
          kind: "dna_commercial",
          title: `${clientName} Private Commercial Constraints`,
          status: "private",
          data: {
            adminOnly: true,
            averageDealSize: cleanText(input.averageDealSize, 240),
            minimumProjectSize: cleanText(input.minimumProjectSize, 240),
            grossMarginPct: cleanText(input.grossMarginPct, 160),
            salesCycleLength: cleanText(input.salesCycleLength, 200),
            preferredModel: cleanText(input.preferredModel, 160),
            proposedFeeOrRetainer: cleanText(input.proposedFeeOrRetainer, 320),
            monthlyOperatingCap: cleanText(input.monthlyOperatingCap, 320),
            monthlyAdBudget: cleanText(input.monthlyAdBudget, 240),
            targetCplOrRoas: cleanText(input.targetCplOrRoas, 240),
            billingContact: cleanText(input.billingContact, 320),
            commercialNotes: cleanText(input.commercialNotes, 2400, true),
            updatedBy: ctx.actor,
          },
        },
        existingComm?.id,
      );

      return { item: saved, state: buildSummary(ctx) };
    }

    case "approve": {
      const input = parseStrict(approveSchema, payload);
      const dnaItem = getLatestItem(clientId, "business_dna", input.id);
      if (!dnaItem) {
        throw new Problem(
          "Create or prefill Business DNA before approving.",
          404,
        );
      }
      const parsed = parseBusinessDna(dnaItem);
      if (
        !parsed.offer.trim() &&
        !parsed.summary.trim() &&
        parsed.industries.length === 0
      ) {
        throw new Problem(
          "Add a priority offer, summary, or target industries before approving Business DNA.",
          400,
        );
      }

      const safeText = parsed.text.trim()
        ? cleanText(redactSecrets(parsed.text), MAX_DNA_TEXT_CHARS, true)
        : compileSafeStrategyText(clientName, parsed);

      let approved = put(
        clientId,
        {
          kind: "business_dna",
          title: dnaItem.title,
          status: "approved",
          targetId: dnaItem.targetId,
          due: dnaItem.due,
          data: {
            ...dnaItem.data,
            text: safeText,
            approvedBy: ctx.actor,
            approvedAt: now,
            approvalNote: cleanText(input.note, 800, true),
          },
        },
        dnaItem.id,
      );

      if (input.syncCampaign) {
        const synced = syncApprovedDnaToCampaign(
          ctx,
          approved,
          parseBusinessDna(approved),
        );
        approved = synced.dna;
      }

      return { item: approved, state: buildSummary(ctx) };
    }

    case "revoke_approval": {
      const input = parseStrict(revokeSchema, payload);
      const dnaItem = getLatestItem(clientId, "business_dna", input.id);
      if (!dnaItem) throw new Problem("Business DNA record not found.", 404);

      const updated = put(
        clientId,
        {
          kind: "business_dna",
          title: dnaItem.title,
          status: "draft",
          targetId: dnaItem.targetId,
          due: dnaItem.due,
          data: {
            ...dnaItem.data,
            approvedBy: "",
            approvedAt: "",
            approvalNote: cleanText(input.reason, 600, true),
            updatedBy: ctx.actor,
          },
        },
        dnaItem.id,
      );

      return { item: updated, state: buildSummary(ctx) };
    }

    case "sync_campaign": {
      const input = parseStrict(syncCampaignSchema, payload);
      const dnaItem = getLatestItem(clientId, "business_dna", input.id);
      if (!dnaItem) throw new Problem("Business DNA record not found.", 404);
      const synced = syncApprovedDnaToCampaign(
        ctx,
        dnaItem,
        parseBusinessDna(dnaItem),
      );
      return { item: synced.dna, state: buildSummary(ctx) };
    }

    case "share_client": {
      const input = parseStrict(shareClientSchema, payload);
      const dnaItem = getLatestItem(clientId, "business_dna", input.id);
      if (!dnaItem) throw new Problem("Business DNA record not found.", 404);
      if (dnaItem.status !== "approved") {
        throw new Problem(
          "Staff must approve Business DNA before sharing it with the client.",
          400,
        );
      }

      const parsed = parseBusinessDna(dnaItem);
      // Always generate a strictly client-safe non-financial strategy brief
      const clientSafeText = parsed.text.trim()
        ? cleanText(redactSecrets(parsed.text), MAX_DNA_TEXT_CHARS, true)
        : compileSafeStrategyText(clientName, parsed);

      const allClientItems = items(clientId);

      if (input.mode === "approval") {
        const approvalTitle =
          input.title || `${clientName} — GTM Strategy & Business DNA Sign-off`;
        const approvalCopy = clientSafeText.slice(0, 4000);
        const approvalNote =
          input.note ||
          "Please review this non-financial GTM strategy, ICP, channels, and compliance guardrails and approve or leave feedback.";
        const snapshot = computeApprovalSnapshot({
          campaign: ctx.campaign,
          allItems: allClientItems,
          category: "general",
          targetId: "",
          assetKind: "business_dna",
          assetId: dnaItem.id,
          copy: approvalCopy,
        });

        const approvalItem = put(clientId, {
          kind: "approval",
          title: approvalTitle,
          status: "pending",
          targetId: "",
          due: input.due,
          data: {
            audience: "client",
            clientVisible: true,
            internal: false,
            category: "general",
            note: approvalNote,
            reason: "",
            copy: approvalCopy,
            assetKind: "business_dna",
            assetId: dnaItem.id,
            source: "dna",
            ...snapshot,
            requestedBy: ctx.actor,
            requestedAt: now,
            feedback: [],
          },
        });

        put(
          clientId,
          {
            kind: "business_dna",
            title: dnaItem.title,
            status: dnaItem.status,
            targetId: dnaItem.targetId,
            due: dnaItem.due,
            data: {
              ...dnaItem.data,
              clientApprovalId: approvalItem.id,
            },
          },
          dnaItem.id,
        );

        recordDeliveryAudit({
          clientId,
          actor: ctx.actor,
          actorType: ctx.role,
          action: "dna.share_approval",
          summary: `Shared approved Business DNA for client approval ("${approvalItem.title}").`,
        });

        return { item: approvalItem, state: buildSummary(ctx) };
      }

      // mode === "report"
      const reportTitle =
        input.title || `${clientName} — Approved GTM Strategy & Playbook`;
      const existingReport = parsed.clientReportId
        ? allClientItems.find(
            (i) => i.kind === "report" && i.id === parsed.clientReportId,
          )
        : undefined;

      const reportItem = put(
        clientId,
        {
          kind: "report",
          title: reportTitle,
          status: "published",
          targetId: "",
          due: "",
          data: {
            ...(existingReport?.data ?? {}),
            text: clientSafeText,
            publishedAt: now,
            publishedBy: ctx.actor,
            source: "dna",
            dnaId: dnaItem.id,
            feedback: existingReport ? extractFeedback(existingReport.data) : [],
          },
        },
        existingReport?.id,
      );

      put(
        clientId,
        {
          kind: "business_dna",
          title: dnaItem.title,
          status: dnaItem.status,
          targetId: dnaItem.targetId,
          due: dnaItem.due,
          data: {
            ...dnaItem.data,
            clientReportId: reportItem.id,
          },
        },
        dnaItem.id,
      );

      recordDeliveryAudit({
        clientId,
        actor: ctx.actor,
        actorType: ctx.role,
        action: "dna.publish_report",
        summary: `Published approved Business DNA strategy report ("${reportItem.title}").`,
      });

      return { item: reportItem, state: buildSummary(ctx) };
    }

    case "ai_refine": {
      if (ctx.role !== "admin") {
        throw new Problem(
          "Only administrators can run AI strategy refinement.",
          403,
        );
      }
      const input = parseStrict(aiRefineSchema, payload);
      const dnaItem = getLatestItem(clientId, "business_dna", input.id);
      if (!dnaItem) {
        throw new Problem(
          "Create or prefill Business DNA before refining with AI.",
          404,
        );
      }
      const parsed = parseBusinessDna(dnaItem);
      const safeCurrent = compileSafeStrategyText(clientName, parsed);

      const prompt = [
        "You are a B2B GTM strategist helping refine a client's safe, non-financial Business DNA strategy brief.",
        "STRICT RULES:",
        "- Never invent financial figures, pricing, retainers, margins, budgets, or unverified metrics.",
        "- Never fabricate certifications, case studies, or customer names.",
        "- Respect all compliance rules, taboos, and disqualifiers.",
        "- Keep output crisp, operational, and plain text (under 900 words).",
        input.focus ? `Focus requested: ${cleanText(input.focus, 300)}` : "",
        "",
        "CURRENT APPROVED/DRAFT NON-FINANCIAL DNA:",
        safeCurrent,
      ]
        .filter(Boolean)
        .join("\n");

      let modelUsed = "";
      let generatedText = "";
      try {
        const res = await generate(prompt, {
          config: { maxOutputTokens: 1200, temperature: 0.35 },
        });
        modelUsed = res.model;
        generatedText = cleanText(
          redactSecrets(res.response.text || ""),
          MAX_DNA_TEXT_CHARS,
          true,
        );
      } catch (err) {
        if (err instanceof AiUnavailable) {
          throw new Problem(err.message, 400);
        }
        throw new Problem("AI strategy refinement failed.", 502);
      }

      if (!generatedText) {
        throw new Problem("AI returned an empty strategy draft.", 502);
      }

      const updated = put(
        clientId,
        {
          kind: "business_dna",
          title: dnaItem.title,
          status: "draft",
          targetId: dnaItem.targetId,
          due: dnaItem.due,
          data: {
            ...dnaItem.data,
            text: generatedText,
            version: parsed.version + 1,
            updatedBy: ctx.actor,
            approvedBy: "",
            approvedAt: "",
            approvalNote: "",
            sourceProvenance: cleanList(
              [
                ...parsed.sourceProvenance,
                `AI draft refinement (${modelUsed}, ${now.slice(0, 10)})`,
              ],
              20,
            ),
          },
        },
        dnaItem.id,
      );

      return { item: updated, model: modelUsed, state: buildSummary(ctx) };
    }

    default:
      throw new Problem(`Unknown DNA action: ${action}`, 400);
  }
}
