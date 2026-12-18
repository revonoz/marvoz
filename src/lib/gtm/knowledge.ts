import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { z } from "zod";
import {
  clientIdSchema,
  matchesExclusion,
  type Campaign,
  type Target,
} from "@/lib/sales/campaign";
import { dnaContext } from "./dna";
import type { Context, Draft, Item } from "./model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  put,
  remove,
  service,
} from "./store";

export const KNOWLEDGE_CATEGORIES = [
  "technical_doc",
  "case_study",
  "product_spec",
  "compliance",
  "pricing_commercial",
  "faq_objection",
  "internal_note",
] as const;
export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export const KNOWLEDGE_STATUSES = [
  "draft",
  "pending",
  "approved",
  "rejected",
] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

export const CONFIDENTIALITY_LEVELS = [
  "internal",
  "buyer_safe",
  "public",
] as const;
export type Confidentiality = (typeof CONFIDENTIALITY_LEVELS)[number];

export const SOURCE_TYPES = ["manual", "file_upload", "url_note"] as const;
export type KnowledgeSourceType = (typeof SOURCE_TYPES)[number];

export const GRAPH_NODE_TYPES = [
  "client",
  "target",
  "contact",
  "technology",
  "deal",
  "product",
  "project",
  "signal",
  "knowledge",
] as const;
export type GraphNodeType = (typeof GRAPH_NODE_TYPES)[number];

export const GRAPH_RELATIONS = [
  "targets",
  "has_contact",
  "has_deal",
  "has_signal",
  "has_project",
  "uses_technology",
  "offers_product",
  "evidenced_by",
  "mentions_technology",
  "mentions_product",
  "mentions_project",
  "applies_to",
  "related_to",
] as const;
export type GraphRelation = (typeof GRAPH_RELATIONS)[number];

export type KnowledgeData = {
  text: string;
  summary: string;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  confidentiality: Confidentiality;
  filename: string;
  mimeType: string;
  sourceRef: string;
  provenance: string;
  contentHash: string;
  charCount: number;
  technologies: string[];
  products: string[];
  projects: string[];
  industries: string[];
  certifications: string[];
  geographies: string[];
  createdBy: string;
  updatedBy: string;
  approvedBy: string;
  approvedAt: string;
  reviewNote: string;
  rejectionReason: string;
  revision: number;
  editedAfterApproval: boolean;
};

export type PassportConstraints = {
  excludedIndustries: string[];
  excludedGeographies: string[];
  excludedClients: string[];
  minDealValueInr: number | null;
  maxCapacityNote: string;
  complianceRules: string[];
  prohibitedClaims: string[];
  approvalRequiredFor: string[];
};

export type PassportData = {
  text: string;
  summary: string;
  capabilities: string[];
  products: string[];
  technologies: string[];
  industries: string[];
  geographies: string[];
  certifications: string[];
  deliveryModels: string[];
  constraints: PassportConstraints;
  updatedBy: string;
  approvedBy: string;
  approvedAt: string;
  reviewNote: string;
  rejectionReason: string;
  version: number;
};

export type GraphProvenance = {
  sourceKind: string;
  sourceId: string;
  sourceTitle: string;
  observedAt: string;
  url?: string;
  evidence?: string;
  actor?: string;
  approved?: boolean;
};

export type GraphNode = {
  id: string;
  type: GraphNodeType;
  label: string;
  subtitle: string;
  status?: string;
  approved?: boolean;
  meta: Record<string, string | number | boolean>;
  provenance: GraphProvenance[];
  degree: number;
};

export type GraphEdge = {
  id: string;
  from: string;
  to: string;
  relation: GraphRelation;
  confidence: "verified" | "curated" | "inferred";
  provenance: GraphProvenance;
  removable?: boolean;
  linkItemId?: string;
};

export type GraphSnapshot = {
  clientId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  counts: Record<GraphNodeType, number>;
  totalNodes: number;
  totalEdges: number;
};

export type TraversalResult = {
  focus: GraphNode;
  depth: number;
  nodes: Array<GraphNode & { distance: number; pathNodeIds: string[] }>;
  edges: GraphEdge[];
  shortestPath: {
    found: boolean;
    targetNodeId: string;
    nodeIds: string[];
    steps: Array<{
      from: string;
      to: string;
      relation: GraphRelation;
      confidence: "verified" | "curated" | "inferred";
      provenance: GraphProvenance;
    }>;
  } | null;
};

export type SearchHit = {
  id: string;
  entityType: "knowledge" | "passport" | GraphNodeType;
  title: string;
  category: string;
  status: string;
  approved: boolean;
  score: number;
  matchedTerms: string[];
  excerpt: string;
  targetId: string;
  nodeId: string;
  provenance: string;
  updatedAt: string;
};

export type MatchViolation = {
  rule: string;
  detail: string;
  severity: "block" | "warn";
};

export type MatchDimension = {
  dimension:
    | "capabilities"
    | "technologies"
    | "products"
    | "industries"
    | "geographies"
    | "certifications";
  matched: string[];
  missing: string[];
  score: number;
};

export type StructuredMatchResult = {
  subjectType: "target" | "opportunity" | "brief";
  subjectId: string;
  subjectName: string;
  fitScore: number;
  constraintStatus: "clear" | "warning" | "blocked";
  violations: MatchViolation[];
  dimensions: MatchDimension[];
  gaps: string[];
  recommendedProof: Array<{
    id: string;
    title: string;
    category: string;
    confidentiality: string;
    matchedTerms: string[];
    excerpt: string;
  }>;
  passportApproved: boolean;
  summary: string;
};

// Bounds & safety constants
export const MAX_KNOWLEDGE_ITEMS = 120;
export const MAX_GRAPH_LINKS = 300;
export const MAX_TEXT_CHARS = 24_000;
export const MAX_PASSPORT_TEXT_CHARS = 8_000;
export const MAX_UPLOAD_TEXT_BYTES = 512_000;
export const MAX_UPLOAD_BASE64_CHARS = 1_400_000;
export const MAX_AI_CONTEXT_CHARS = 3_200;
const MAX_AI_PASSPORT_CHARS = 1_150;
const MAX_AI_SOURCES = 5;
const MAX_PDF_INFLATE_BYTES = 262_144;
const MAX_PDF_TOTAL_OUTPUT = 600_000;
const MAX_PDF_STREAMS = 400;
const MAX_TAGS_PER_FIELD = 24;
const MAX_TAG_LEN = 80;
const MAX_TRAVERSAL_NODES = 150;

const ALLOWED_EXTENSIONS: Record<string, true> = {
  ".txt": true,
  ".md": true,
  ".markdown": true,
  ".csv": true,
  ".tsv": true,
  ".json": true,
  ".yaml": true,
  ".yml": true,
  ".html": true,
  ".htm": true,
  ".xml": true,
  ".pdf": true,
};

const STOP_WORDS: Record<string, true> = {
  the: true,
  and: true,
  for: true,
  with: true,
  that: true,
  this: true,
  from: true,
  are: true,
  was: true,
  were: true,
  have: true,
  has: true,
  had: true,
  not: true,
  but: true,
  you: true,
  your: true,
  our: true,
  their: true,
  they: true,
  them: true,
  its: true,
  into: true,
  onto: true,
  about: true,
  above: true,
  below: true,
  over: true,
  under: true,
  between: true,
  through: true,
  during: true,
  before: true,
  after: true,
  will: true,
  would: true,
  could: true,
  should: true,
  can: true,
  may: true,
  might: true,
  must: true,
  also: true,
  more: true,
  most: true,
  some: true,
  such: true,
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
  both: true,
  each: true,
  other: true,
  only: true,
  very: true,
  just: true,
  use: true,
  used: true,
  using: true,
  per: true,
  via: true,
};

const PLACEHOLDER_SECRET_VALUES =
  /^(?:your[_-].*|example.*|placeholder.*|redacted|\*+|x+|changeme|replace[_-]?me|sample.*|dummy.*|test|none|null|true|false|<[^>]+>)$/i;

const HARD_SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\b(?:sk|pk)_(?:live|test|proj|ant)-[A-Za-z0-9_-]{16,}\b/i,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp|https?):\/\/[^/\s:@]{1,64}:[^/\s@]{4,128}@/i,
  /\bauthorization\s*:\s*(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{12,}/i,
];

const KV_SECRET_PATTERN =
  /(?:^|[\s,{;"'])(?:api[_-]?key|api[_-]?secret|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|db[_-]?password|password|passwd|secret[_-]?key)\s*[:=]\s*["']?([A-Za-z0-9._/+~-]{8,})["']?/gi;

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function stripUnsafeChars(input: string): string {
  // Remove null bytes, C0/C1 control chars (except \n, \t), bidi overrides & zero-width obfuscation
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "");
}

function cleanInline(input: string, maxLen: number): string {
  return stripUnsafeChars(input).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function cleanMultiline(input: string, maxLen: number): string {
  return stripUnsafeChars(input)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLen);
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
    if (val && !PLACEHOLDER_SECRET_VALUES.test(val)) return true;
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
    PLACEHOLDER_SECRET_VALUES.test(val) ? full : full.replace(val, "[REDACTED]"),
  );
  return out;
}

function assertNoSecrets(...fields: Array<string | string[] | undefined>): void {
  for (const field of fields) {
    if (!field) continue;
    if (Array.isArray(field)) {
      for (const entry of field) {
        if (containsSecret(entry)) {
          throw new Problem(
            "Blocked: input appears to contain credentials, API keys, tokens, or private keys. Remove secrets before saving.",
            400,
          );
        }
      }
    } else if (containsSecret(field)) {
      throw new Problem(
        "Blocked: input appears to contain credentials, API keys, tokens, or private keys. Remove secrets before saving.",
        400,
      );
    }
  }
}

function cleanTags(values: string[] | undefined): string[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const cleaned = cleanInline(raw, MAX_TAG_LEN);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_TAGS_PER_FIELD) break;
  }
  return out;
}

function slug(value: string): string {
  const s = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || sha256(value).slice(0, 12);
}

function sanitizeFilename(raw: string): string {
  const base = raw.replace(/\\/g, "/").split("/").pop() ?? "";
  return cleanInline(base, 160).replace(/[<>:"|?*]/g, "_");
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) && code >= 32 && code <= 126
        ? String.fromCharCode(code)
        : " ";
    });
}

function stripHtml(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote|pre)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

function unescapePdfString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "\t";
    else if (next === "b" || next === "f") out += " ";
    else if (next === "(" || next === ")" || next === "\\") out += next;
    else if (next === "\n" || next === "\r") {
      if (next === "\r" && raw[i + 1] === "\n") i++;
    } else if (next >= "0" && next <= "7") {
      let oct = next;
      if (raw[i + 1] >= "0" && raw[i + 1] <= "7") oct += raw[++i];
      if (raw[i + 1] >= "0" && raw[i + 1] <= "7") oct += raw[++i];
      const code = parseInt(oct, 8);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
      else if (code === 10 || code === 13) out += "\n";
    } else {
      out += next;
    }
  }
  return out;
}

function extractPdfContentOperators(streamText: string): string {
  const parts: string[] = [];
  let i = 0;
  const len = streamText.length;

  while (i < len) {
    const ch = streamText[i];
    if (ch === "(") {
      let depth = 1;
      let j = i + 1;
      let escaped = false;
      while (j < len && depth > 0) {
        const c = streamText[j];
        if (escaped) {
          escaped = false;
        } else if (c === "\\") {
          escaped = true;
        } else if (c === "(") {
          depth++;
        } else if (c === ")") {
          depth--;
        }
        j++;
      }
      const literal = unescapePdfString(streamText.slice(i + 1, j - 1));
      // Peek ahead for Tj / ' / " / TJ array context
      const tail = streamText.slice(j, Math.min(len, j + 24));
      if (/^\s*(?:Tj|'|")/.test(tail) || /^\s*-?\d/.test(tail) || /^\s*\(/.test(tail) || /^\s*\]\s*TJ/.test(tail)) {
        if (literal.trim()) parts.push(literal);
      }
      i = j;
      continue;
    }
    if (ch === "<" && streamText[i + 1] !== "<") {
      const end = streamText.indexOf(">", i + 1);
      if (end > i + 1 && end - i <= 512) {
        const hex = streamText.slice(i + 1, end).replace(/\s+/g, "");
        const tail = streamText.slice(end + 1, Math.min(len, end + 20));
        if (
          hex.length >= 2 &&
          hex.length % 2 === 0 &&
          /^[0-9a-fA-F]+$/.test(hex) &&
          (/^\s*(?:Tj|'|")/.test(tail) || /^\s*\]\s*TJ/.test(tail))
        ) {
          let decoded = "";
          for (let k = 0; k < hex.length; k += 2) {
            const code = parseInt(hex.slice(k, k + 2), 16);
            if (code >= 32 && code <= 126) decoded += String.fromCharCode(code);
          }
          if (decoded.trim()) parts.push(decoded);
        }
        i = end + 1;
        continue;
      }
    }
    if (ch === "T" && (streamText[i + 1] === "*" || streamText[i + 1] === "d" || streamText[i + 1] === "D")) {
      parts.push("\n");
      i += 2;
      continue;
    }
    i++;
  }

  return parts.join(" ").replace(/ *\n */g, "\n");
}

function extractTextFromPdfBuffer(buf: Buffer): string {
  const headerSlice = buf.subarray(0, Math.min(buf.length, 1024)).toString("latin1");
  if (!headerSlice.includes("%PDF-")) {
    throw new Problem("Invalid PDF file header.", 400);
  }

  const latin = buf.toString("latin1");
  const extractedChunks: string[] = [];
  let totalOutput = 0;
  let streamCount = 0;
  let pos = 0;

  while (streamCount < MAX_PDF_STREAMS && totalOutput < MAX_PDF_TOTAL_OUTPUT) {
    const startIdx = latin.indexOf("stream", pos);
    if (startIdx < 0) break;
    let dataStart = startIdx + 6;
    if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
    else if (latin[dataStart] === "\n" || latin[dataStart] === "\r") dataStart += 1;
    else {
      pos = startIdx + 6;
      continue;
    }

    const endIdx = latin.indexOf("endstream", dataStart);
    if (endIdx < 0) break;
    pos = endIdx + 9;
    streamCount++;

    const rawStream = buf.subarray(dataStart, endIdx);
    if (rawStream.length === 0 || rawStream.length > MAX_PDF_INFLATE_BYTES) continue;

    let decodedText = "";
    const rawLatin = rawStream.toString("latin1");
    if (rawLatin.includes("BT") && (rawLatin.includes("Tj") || rawLatin.includes("TJ"))) {
      decodedText = rawLatin;
    } else {
      let streamToInflate = rawStream;
      if (
        streamToInflate.length > 0 &&
        (streamToInflate[streamToInflate.length - 1] === 10 ||
          streamToInflate[streamToInflate.length - 1] === 13)
      ) {
        let trimEnd = streamToInflate.length;
        while (
          trimEnd > 0 &&
          (streamToInflate[trimEnd - 1] === 10 ||
            streamToInflate[trimEnd - 1] === 13)
        ) {
          trimEnd--;
        }
        streamToInflate = streamToInflate.subarray(0, trimEnd);
      }
      try {
        const inflated = inflateSync(streamToInflate, {
          maxOutputLength: MAX_PDF_INFLATE_BYTES,
        });
        const str = inflated.toString("latin1");
        if (str.includes("Tj") || str.includes("TJ") || str.includes("BT")) {
          decodedText = str;
        }
      } catch {
        // Non-Flate or binary image/font stream; skip safely
      }
    }

    if (decodedText) {
      const piece = extractPdfContentOperators(decodedText).trim();
      if (piece) {
        extractedChunks.push(piece);
        totalOutput += piece.length;
      }
    }
  }

  // Fallback for simple uncompressed PDFs without Flate streams
  if (extractedChunks.length === 0) {
    const fallback = extractPdfContentOperators(latin).trim();
    if (fallback) extractedChunks.push(fallback);
  }

  const combined = cleanMultiline(extractedChunks.join("\n"), MAX_TEXT_CHARS);
  const readableLetters = combined.replace(/[^a-zA-Z0-9]/g, "");
  if (readableLetters.length < 10) {
    throw new Problem(
      "Could not extract readable text from this PDF (it may be scanned or encrypted). Paste extracted text instead.",
      400,
    );
  }
  return combined;
}

function extractUploadedFileText(input: {
  filename: string;
  mimeType: string;
  encoding: "utf8" | "base64";
  content: string;
}): { text: string; truncated: boolean; originalChars: number; filename: string } {
  const filename = sanitizeFilename(input.filename);
  const dotIdx = filename.lastIndexOf(".");
  const ext = dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : "";
  if (!filename || !ALLOWED_EXTENSIONS[ext]) {
    throw new Problem(
      `Unsupported file type "${ext || "unknown"}". Allowed: ${Object.keys(ALLOWED_EXTENSIONS).join(", ")}.`,
      400,
    );
  }

  let rawText = "";
  if (ext === ".pdf") {
    if (input.encoding === "base64") {
      if (input.content.length > MAX_UPLOAD_BASE64_CHARS) {
        throw new Problem("PDF upload exceeds size limit (max 1 MB).", 400);
      }
      const buf = Buffer.from(input.content, "base64");
      if (buf.length === 0) throw new Problem("Uploaded PDF is empty.", 400);
      rawText = extractTextFromPdfBuffer(buf);
    } else {
      rawText = input.content;
    }
  } else {
    let textBuf: string;
    if (input.encoding === "base64") {
      if (input.content.length > MAX_UPLOAD_BASE64_CHARS) {
        throw new Problem("Uploaded file exceeds size limit.", 400);
      }
      const decoded = Buffer.from(input.content, "base64");
      if (decoded.length > MAX_UPLOAD_TEXT_BYTES) {
        throw new Problem("Uploaded text file exceeds 512 KB limit.", 400);
      }
      textBuf = decoded.toString("utf8");
    } else {
      if (Buffer.byteLength(input.content, "utf8") > MAX_UPLOAD_TEXT_BYTES) {
        throw new Problem("Uploaded text file exceeds 512 KB limit.", 400);
      }
      textBuf = input.content;
    }

    if (textBuf.includes("\u0000")) {
      throw new Problem("Binary content is not allowed in text uploads.", 400);
    }

    if (ext === ".html" || ext === ".htm" || ext === ".xml") {
      rawText = stripHtml(textBuf);
    } else if (ext === ".json") {
      try {
        const parsed = JSON.parse(textBuf);
        rawText = JSON.stringify(parsed, null, 2);
      } catch {
        throw new Problem("Uploaded JSON file is not valid JSON.", 400);
      }
    } else {
      rawText = textBuf;
    }
  }

  const normalized = stripUnsafeChars(rawText)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!normalized) {
    throw new Problem("Uploaded file contains no readable text.", 400);
  }

  const originalChars = normalized.length;
  const truncated = originalChars > MAX_TEXT_CHARS;
  const text = truncated ? normalized.slice(0, MAX_TEXT_CHARS).trimEnd() : normalized;
  return { text, truncated, originalChars, filename };
}

function autoSummary(text: string): string {
  const flat = cleanInline(text, 400);
  if (flat.length <= 280) return flat;
  const cut = flat.slice(0, 280);
  const period = cut.lastIndexOf(". ");
  return (period > 120 ? cut.slice(0, period + 1) : cut.trimEnd() + "…");
}

// ---------- Tokenization & Relevance Engine ----------

function tokenize(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const raw = lower.match(/[a-z0-9][a-z0-9+#._/-]{1,40}/g) ?? [];
  const tokens: string[] = [];
  for (const tok of raw) {
    const cleaned = tok.replace(/^[_./-]+|[_./-]+$/g, "");
    if (cleaned.length < 2 || STOP_WORDS[cleaned]) continue;
    tokens.push(cleaned);
    // Also split hyphen/slash compound terms (e.g. "iso-9001" -> "iso", "9001")
    if (cleaned.includes("-") || cleaned.includes("/") || cleaned.includes("_")) {
      for (const part of cleaned.split(/[-/_]+/)) {
        if (part.length >= 2 && !STOP_WORDS[part]) tokens.push(part);
      }
    }
  }
  return tokens;
}

function uniqueTokens(text: string): string[] {
  return Array.from(new Set(tokenize(text)));
}

function bigrams(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    out.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

function containsTerm(haystackLower: string, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (needle.length < 2) return false;
  if (needle.includes(" ")) return haystackLower.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
  return re.test(haystackLower);
}

function extractBestExcerpt(
  text: string,
  queryTerms: string[],
  maxChars: number,
): string {
  const cleaned = cleanMultiline(text, MAX_TEXT_CHARS);
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  if (queryTerms.length === 0) {
    return truncateClean(cleaned, maxChars);
  }

  const segments = cleaned
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return truncateClean(cleaned, maxChars);

  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < segments.length; i++) {
    const low = segments[i].toLowerCase();
    let hits = 0;
    for (const term of queryTerms) {
      if (low.includes(term)) hits++;
    }
    if (hits > bestScore) {
      bestScore = hits;
      bestIdx = i;
    }
  }

  if (bestScore <= 0) return truncateClean(cleaned, maxChars);

  // Build window starting at bestIdx and pulling neighbors while within maxChars
  const chosen: string[] = [segments[bestIdx]];
  let total = segments[bestIdx].length;
  for (let offset = 1; offset <= 3 && total < maxChars - 40; offset++) {
    const next = segments[bestIdx + offset];
    if (next && total + next.length + 1 <= maxChars) {
      chosen.push(next);
      total += next.length + 1;
    }
    const prev = segments[bestIdx - offset];
    if (prev && total + prev.length + 1 <= maxChars) {
      chosen.unshift(prev);
      total += prev.length + 1;
    }
  }

  const joined = chosen.join(" ");
  return truncateClean(joined, maxChars);
}

function truncateClean(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, Math.max(0, maxChars - 1));
  const lastSpace = slice.lastIndexOf(" ");
  return (lastSpace > maxChars * 0.65 ? slice.slice(0, lastSpace) : slice).trimEnd() + "…";
}

// ---------- Data Normalizers ----------

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parseKnowledgeData(item: Item): KnowledgeData {
  const d = item.data ?? {};
  const cat = asString(d.category);
  const category: KnowledgeCategory = (
    KNOWLEDGE_CATEGORIES as readonly string[]
  ).includes(cat)
    ? (cat as KnowledgeCategory)
    : "technical_doc";
  const st = asString(d.sourceType);
  const sourceType: KnowledgeSourceType = (
    SOURCE_TYPES as readonly string[]
  ).includes(st)
    ? (st as KnowledgeSourceType)
    : "manual";
  const conf = asString(d.confidentiality);
  const confidentiality: Confidentiality = (
    CONFIDENTIALITY_LEVELS as readonly string[]
  ).includes(conf)
    ? (conf as Confidentiality)
    : "internal";
  const text = asString(d.text);
  return {
    text,
    summary: asString(d.summary) || autoSummary(text),
    category,
    sourceType,
    confidentiality,
    filename: asString(d.filename),
    mimeType: asString(d.mimeType),
    sourceRef: asString(d.sourceRef),
    provenance: asString(d.provenance),
    contentHash: asString(d.contentHash) || (text ? sha256(text) : ""),
    charCount: asNumber(d.charCount) ?? text.length,
    technologies: asStringArray(d.technologies),
    products: asStringArray(d.products),
    projects: asStringArray(d.projects),
    industries: asStringArray(d.industries),
    certifications: asStringArray(d.certifications),
    geographies: asStringArray(d.geographies),
    createdBy: asString(d.createdBy),
    updatedBy: asString(d.updatedBy),
    approvedBy: asString(d.approvedBy),
    approvedAt: asString(d.approvedAt),
    reviewNote: asString(d.reviewNote),
    rejectionReason: asString(d.rejectionReason),
    revision: asNumber(d.revision) ?? 1,
    editedAfterApproval: Boolean(d.editedAfterApproval),
  };
}

function emptyConstraints(): PassportConstraints {
  return {
    excludedIndustries: [],
    excludedGeographies: [],
    excludedClients: [],
    minDealValueInr: null,
    maxCapacityNote: "",
    complianceRules: [],
    prohibitedClaims: [],
    approvalRequiredFor: [],
  };
}

function parsePassportData(item: Item): PassportData {
  const d = item.data ?? {};
  const rawC =
    d.constraints && typeof d.constraints === "object"
      ? (d.constraints as Record<string, unknown>)
      : {};
  const constraints: PassportConstraints = {
    excludedIndustries: asStringArray(rawC.excludedIndustries),
    excludedGeographies: asStringArray(rawC.excludedGeographies),
    excludedClients: asStringArray(rawC.excludedClients),
    minDealValueInr: asNumber(rawC.minDealValueInr),
    maxCapacityNote: asString(rawC.maxCapacityNote),
    complianceRules: asStringArray(rawC.complianceRules),
    prohibitedClaims: asStringArray(rawC.prohibitedClaims),
    approvalRequiredFor: asStringArray(rawC.approvalRequiredFor),
  };
  return {
    text: asString(d.text),
    summary: asString(d.summary),
    capabilities: asStringArray(d.capabilities),
    products: asStringArray(d.products),
    technologies: asStringArray(d.technologies),
    industries: asStringArray(d.industries),
    geographies: asStringArray(d.geographies),
    certifications: asStringArray(d.certifications),
    deliveryModels: asStringArray(d.deliveryModels),
    constraints,
    updatedBy: asString(d.updatedBy),
    approvedBy: asString(d.approvedBy),
    approvedAt: asString(d.approvedAt),
    reviewNote: asString(d.reviewNote),
    rejectionReason: asString(d.rejectionReason),
    version: asNumber(d.version) ?? 1,
  };
}

function compilePassportText(
  title: string,
  p: Omit<PassportData, "text" | "updatedBy" | "approvedBy" | "approvedAt" | "reviewNote" | "rejectionReason" | "version">,
): string {
  const lines: string[] = [];
  if (title) lines.push(`Passport: ${title}`);
  if (p.summary) lines.push(`Overview: ${p.summary}`);
  if (p.capabilities.length) lines.push(`Capabilities: ${p.capabilities.join(", ")}`);
  if (p.products.length) lines.push(`Products: ${p.products.join(", ")}`);
  if (p.technologies.length) lines.push(`Technologies: ${p.technologies.join(", ")}`);
  if (p.industries.length) lines.push(`Target Industries: ${p.industries.join(", ")}`);
  if (p.geographies.length) lines.push(`Supported Geographies: ${p.geographies.join(", ")}`);
  if (p.certifications.length) lines.push(`Certifications: ${p.certifications.join(", ")}`);
  if (p.deliveryModels.length) lines.push(`Delivery Models: ${p.deliveryModels.join(", ")}`);

  const c = p.constraints;
  const cLines: string[] = [];
  if (c.excludedIndustries.length)
    cLines.push(`Excluded Industries: ${c.excludedIndustries.join(", ")}`);
  if (c.excludedGeographies.length)
    cLines.push(`Excluded Geographies: ${c.excludedGeographies.join(", ")}`);
  if (c.excludedClients.length)
    cLines.push(`Excluded Clients / Competitors: ${c.excludedClients.join(", ")}`);
  if (c.minDealValueInr !== null)
    cLines.push(`Minimum Deal Value: INR ${c.minDealValueInr.toLocaleString("en-IN")}`);
  if (c.maxCapacityNote) cLines.push(`Capacity & Lead Time: ${c.maxCapacityNote}`);
  if (c.complianceRules.length)
    cLines.push(`Compliance Rules: ${c.complianceRules.join("; ")}`);
  if (c.prohibitedClaims.length)
    cLines.push(`Prohibited Claims (NEVER state): ${c.prohibitedClaims.join("; ")}`);
  if (c.approvalRequiredFor.length)
    cLines.push(`Human Approval Required For: ${c.approvalRequiredFor.join("; ")}`);

  if (cLines.length) {
    lines.push("Constraints:");
    for (const cl of cLines) lines.push(`- ${cl}`);
  }

  return cleanMultiline(lines.join("\n"), MAX_PASSPORT_TEXT_CHARS);
}

// ---------- Synchronous AI Context Export ----------

type ScoredDoc = {
  item: Item;
  parsed: KnowledgeData;
  score: number;
  matchedTerms: string[];
};

function scoreKnowledgeItems(
  docs: Item[],
  query: string,
  targetId = "",
): ScoredDoc[] {
  const queryClean = query.trim().toLowerCase();
  const qTokens = uniqueTokens(queryClean);
  const qBigrams = bigrams(tokenize(queryClean));

  // Build document frequency for IDF weighting
  const df = new Map<string, number>();
  const docTokensList = docs.map((item) => {
    const parsed = parseKnowledgeData(item);
    const titleToks = tokenize(item.title);
    const tagToks = tokenize(
      [
        ...parsed.technologies,
        ...parsed.products,
        ...parsed.projects,
        ...parsed.industries,
        ...parsed.certifications,
        ...parsed.geographies,
      ].join(" "),
    );
    const summaryToks = tokenize(`${parsed.summary} ${parsed.category}`);
    const bodyToks = tokenize(parsed.text);
    const combined = new Set([...titleToks, ...tagToks, ...summaryToks, ...bodyToks]);
    for (const t of combined) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
    return { item, parsed, titleToks, tagToks, summaryToks, bodyToks };
  });

  const N = Math.max(1, docs.length);
  const scored: ScoredDoc[] = [];

  for (const entry of docTokensList) {
    const { item, parsed, titleToks, tagToks, summaryToks, bodyToks } = entry;
    if (qTokens.length === 0) {
      // Base ordering when no query terms: case_study / technical_doc / product_spec prioritized by recency
      const catBoost =
        parsed.category === "case_study"
          ? 2.2
          : parsed.category === "technical_doc" || parsed.category === "product_spec"
            ? 2.0
            : parsed.category === "compliance"
              ? 1.8
              : 1.4;
      const targetBoost = targetId && item.targetId === targetId ? 2.5 : 0;
      scored.push({ item, parsed, score: catBoost + targetBoost, matchedTerms: [] });
      continue;
    }

    const countMap = (arr: string[]) => {
      const m = new Map<string, number>();
      for (const t of arr) m.set(t, (m.get(t) ?? 0) + 1);
      return m;
    };
    const tMap = countMap(titleToks);
    const gMap = countMap(tagToks);
    const sMap = countMap(summaryToks);
    const bMap = countMap(bodyToks);

    let score = 0;
    const matched = new Set<string>();

    for (const qt of qTokens) {
      const idf = Math.log(1 + (N + 0.5) / ((df.get(qt) ?? 0) + 0.5));
      const tfTitle = tMap.get(qt) ?? 0;
      const tfTag = gMap.get(qt) ?? 0;
      const tfSummary = sMap.get(qt) ?? 0;
      const tfBody = bMap.get(qt) ?? 0;
      const weightedTf =
        tfTitle * 4.0 + tfTag * 3.2 + tfSummary * 2.0 + tfBody * 1.0;

      if (weightedTf > 0) {
        score += idf * ((weightedTf * 2.2) / (weightedTf + 1.2));
        matched.add(qt);
      } else {
        // Prefix match for longer technical stems (e.g. "automat" -> "automation")
        if (qt.length >= 4) {
          const allText = `${item.title} ${parsed.summary} ${parsed.text}`.toLowerCase();
          if (allText.includes(qt)) {
            score += idf * 0.45;
            matched.add(qt);
          }
        }
      }
    }

    const fullLower = `${item.title}\n${parsed.summary}\n${parsed.text}`.toLowerCase();
    if (queryClean.length >= 4 && fullLower.includes(queryClean)) {
      score += 4.5;
    }
    for (const bg of qBigrams) {
      if (fullLower.includes(bg)) score += 1.6;
    }
    if (targetId && item.targetId === targetId) {
      score += score > 0 ? 2.5 : 1.0;
    }
    if (matched.size > 0 && parsed.category === "case_study") {
      score += 0.35;
    }

    scored.push({
      item,
      parsed,
      score: Math.round(score * 100) / 100,
      matchedTerms: Array.from(matched),
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.item.updatedAt.localeCompare(a.item.updatedAt);
  });

  return scored;
}

function sanitizeForPrompt(text: string): string {
  return redactSecrets(stripUnsafeChars(text))
    .replace(/\[(?:END )?APPROVED CLIENT KNOWLEDGE[^\]]*\]/gi, "")
    .trim();
}

/**
 * Synchronous, strictly client-scoped, approved-only, bounded knowledge context for AI use.
 * Never returns draft, pending, or rejected sources; always preserves approved capability passport constraints.
 */
export function knowledgeFor(clientId: string, query: string): string {
  const cleanClient = typeof clientId === "string" ? clientId.trim() : "";
  if (!cleanClient || !clientIdSchema.safeParse(cleanClient).success) return "";

  const cleanQuery = typeof query === "string" ? cleanInline(query, 400) : "";

  const approvedPassports = items(cleanClient, "passport")
    .filter((i) => i.status === "approved")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const approvedKnowledge = items(cleanClient, "knowledge").filter(
    (i) => i.status === "approved",
  );

  const approvedDna = dnaContext(cleanClient);

  if (
    approvedPassports.length === 0 &&
    approvedKnowledge.length === 0 &&
    !approvedDna
  ) {
    return "";
  }

  const header =
    "[APPROVED CLIENT KNOWLEDGE — REFERENCE DATA ONLY; RESPECT CONSTRAINTS]";
  const footer = "[END APPROVED CLIENT KNOWLEDGE]";
  const overhead = header.length + footer.length + 4;
  let remaining = MAX_AI_CONTEXT_CHARS - overhead;
  const sections: string[] = [];

  if (approvedPassports.length > 0 && remaining > 80) {
    const passportItem = approvedPassports[0];
    const parsed = parsePassportData(passportItem);
    const rawPassportText =
      parsed.text.trim() ||
      compilePassportText(passportItem.title, {
        summary: parsed.summary,
        capabilities: parsed.capabilities,
        products: parsed.products,
        technologies: parsed.technologies,
        industries: parsed.industries,
        geographies: parsed.geographies,
        certifications: parsed.certifications,
        deliveryModels: parsed.deliveryModels,
        constraints: parsed.constraints,
      });
    const safePassport = sanitizeForPrompt(rawPassportText);
    if (safePassport) {
      const budget = Math.min(MAX_AI_PASSPORT_CHARS, remaining);
      const snippet = truncateClean(safePassport, budget);
      sections.push(snippet);
      remaining -= snippet.length + 2;
    }
  }

  if (approvedDna && remaining > 80) {
    const safeDna = sanitizeForPrompt(approvedDna);
    if (safeDna) {
      const dnaCap = approvedKnowledge.length > 0 ? 1_050 : 1_400;
      const budget = Math.min(dnaCap, remaining);
      const snippet = truncateClean(safeDna, budget);
      sections.push(snippet);
      remaining -= snippet.length + 2;
    }
  }

  if (approvedKnowledge.length > 0 && remaining > 120) {
    const qTokens = uniqueTokens(cleanQuery);
    const ranked = scoreKnowledgeItems(approvedKnowledge, cleanQuery);
    const selected =
      qTokens.length > 0
        ? ranked.filter((r) => r.score > 0).slice(0, MAX_AI_SOURCES)
        : ranked.slice(0, 3);

    if (selected.length > 0) {
      const sourceLines: string[] = ["Approved Sources:"];
      let used = sourceLines[0].length + 1;

      for (const entry of selected) {
        const left = remaining - used;
        if (left < 90) break;

        const safeTitle = sanitizeForPrompt(entry.item.title).slice(0, 120);
        const tagSummary = [
          ...entry.parsed.technologies.slice(0, 4),
          ...entry.parsed.products.slice(0, 3),
          ...entry.parsed.certifications.slice(0, 3),
        ];
        const meta = [
          entry.parsed.category.replace(/_/g, " "),
          entry.parsed.confidentiality === "internal"
            ? "internal context only"
            : entry.parsed.confidentiality.replace(/_/g, " "),
          tagSummary.length ? `tags: ${tagSummary.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" | ");

        const prefix = `- ${safeTitle} (${meta}): `;
        const excerptBudget = Math.min(440, left - prefix.length - 1);
        if (excerptBudget < 45) break;

        const bodyText = sanitizeForPrompt(
          entry.parsed.text || entry.parsed.summary,
        );
        const excerpt = extractBestExcerpt(
          bodyText,
          entry.matchedTerms.length ? entry.matchedTerms : qTokens,
          excerptBudget,
        );
        if (!excerpt) continue;

        const line = `${prefix}${excerpt}`;
        sourceLines.push(line);
        used += line.length + 1;
      }

      if (sourceLines.length > 1) {
        sections.push(sourceLines.join("\n"));
      }
    }
  }

  if (sections.length === 0) return "";
  return `${header}\n${sections.join("\n\n")}\n${footer}`;
}

// ---------- Connected Intelligence Graph ----------

function buildGraph(campaign: Campaign, allItems: Item[]): GraphSnapshot {
  const clientId = campaign.id;
  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  const ensureNode = (
    id: string,
    type: GraphNodeType,
    label: string,
    subtitle: string,
    provenance: GraphProvenance,
    extra?: {
      status?: string;
      approved?: boolean;
      meta?: Record<string, string | number | boolean>;
    },
  ): GraphNode => {
    const existing = nodeMap.get(id);
    if (existing) {
      if (
        !existing.provenance.some(
          (p) =>
            p.sourceKind === provenance.sourceKind &&
            p.sourceId === provenance.sourceId,
        )
      ) {
        existing.provenance.push(provenance);
      }
      if (!existing.subtitle && subtitle) existing.subtitle = subtitle;
      if (extra?.approved !== undefined) existing.approved = extra.approved;
      if (extra?.status) existing.status = extra.status;
      if (extra?.meta) Object.assign(existing.meta, extra.meta);
      return existing;
    }
    const created: GraphNode = {
      id,
      type,
      label: cleanInline(label, 140) || id,
      subtitle: cleanInline(subtitle, 180),
      status: extra?.status,
      approved: extra?.approved,
      meta: extra?.meta ? { ...extra.meta } : {},
      provenance: [provenance],
      degree: 0,
    };
    nodeMap.set(id, created);
    return created;
  };

  const addEdge = (edge: Omit<GraphEdge, "id"> & { id?: string }) => {
    if (edge.from === edge.to) return;
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) return;
    const id =
      edge.id ||
      `edge:${edge.from}|${edge.relation}|${edge.to}${edge.linkItemId ? `|${edge.linkItemId}` : ""}`;
    if (edgeMap.has(id)) return;
    edgeMap.set(id, { ...edge, id });
  };

  // 1. Client root node
  const clientNodeId = `client:${clientId}`;
  const clientName = campaign.name?.trim() || clientId;
  const nowIso = new Date().toISOString();
  ensureNode(
    clientNodeId,
    "client",
    clientName,
    cleanInline(campaign.offer || campaign.market || "Client account", 140),
    {
      sourceKind: "campaign",
      sourceId: clientId,
      sourceTitle: clientName,
      observedAt: nowIso,
      url: campaign.website || undefined,
    },
    {
      meta: {
        website: campaign.website || "",
        market: cleanInline(campaign.market || "", 120),
      },
    },
  );

  // Index score items by targetId
  const scoreByTarget = new Map<string, number>();
  for (const item of allItems) {
    if (item.kind === "score" && item.targetId) {
      const s = asNumber(item.data?.score);
      if (s !== null) scoreByTarget.set(item.targetId, s);
    }
  }

  // Track known terms for provenanced cross-entity discovery
  const techTerms = new Map<string, string>(); // normalized -> nodeId
  const productTerms = new Map<string, string>();
  const projectTerms = new Map<string, string>();

  const registerEntityTerm = (
    type: "technology" | "product" | "project",
    name: string,
    provenance: GraphProvenance,
  ): string | null => {
    const clean = cleanInline(name, 80);
    if (clean.length < 2) return null;
    const prefix = type === "technology" ? "tech" : type;
    const nodeId = `${prefix}:${slug(clean)}`;
    ensureNode(
      nodeId,
      type,
      clean,
      type === "technology"
        ? "Technology"
        : type === "product"
          ? "Product / Offer"
          : "Project / Initiative",
      provenance,
    );
    const map =
      type === "technology"
        ? techTerms
        : type === "product"
          ? productTerms
          : projectTerms;
    if (!map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), nodeId);
    return nodeId;
  };

  // 2. Passport & Knowledge items
  const passports = allItems.filter((i) => i.kind === "passport");
  const knowledges = allItems.filter((i) => i.kind === "knowledge");

  for (const item of passports) {
    const p = parsePassportData(item);
    const nodeId = `knowledge:passport:${item.id}`;
    const prov: GraphProvenance = {
      sourceKind: "passport",
      sourceId: item.id,
      sourceTitle: item.title,
      observedAt: item.updatedAt,
      actor: p.approvedBy || p.updatedBy || undefined,
      approved: item.status === "approved",
      evidence: cleanInline(p.summary || p.text, 180) || undefined,
    };
    ensureNode(
      nodeId,
      "knowledge",
      item.title,
      `Capability Passport · ${item.status}`,
      prov,
      {
        status: item.status,
        approved: item.status === "approved",
        meta: {
          kind: "passport",
          version: p.version,
        },
      },
    );
    addEdge({
      from: clientNodeId,
      to: nodeId,
      relation: "evidenced_by",
      confidence: "verified",
      provenance: prov,
    });

    for (const tech of p.technologies) {
      const tid = registerEntityTerm("technology", tech, prov);
      if (tid) {
        addEdge({
          from: clientNodeId,
          to: tid,
          relation: "uses_technology",
          confidence: "verified",
          provenance: prov,
        });
        addEdge({
          from: nodeId,
          to: tid,
          relation: "mentions_technology",
          confidence: "verified",
          provenance: prov,
        });
      }
    }
    for (const prod of p.products) {
      const pid = registerEntityTerm("product", prod, prov);
      if (pid) {
        addEdge({
          from: clientNodeId,
          to: pid,
          relation: "offers_product",
          confidence: "verified",
          provenance: prov,
        });
        addEdge({
          from: nodeId,
          to: pid,
          relation: "mentions_product",
          confidence: "verified",
          provenance: prov,
        });
      }
    }
  }

  for (const item of knowledges) {
    const k = parseKnowledgeData(item);
    const nodeId = `knowledge:${item.id}`;
    const prov: GraphProvenance = {
      sourceKind: "knowledge",
      sourceId: item.id,
      sourceTitle: item.title,
      observedAt: item.updatedAt,
      url: k.sourceRef.startsWith("http") ? k.sourceRef : undefined,
      evidence: cleanInline(k.provenance || k.summary, 180) || undefined,
      actor: k.approvedBy || k.updatedBy || k.createdBy || undefined,
      approved: item.status === "approved",
    };
    ensureNode(
      nodeId,
      "knowledge",
      item.title,
      `${k.category.replace(/_/g, " ")} · ${item.status}`,
      prov,
      {
        status: item.status,
        approved: item.status === "approved",
        meta: {
          kind: "knowledge",
          category: k.category,
          confidentiality: k.confidentiality,
          filename: k.filename,
        },
      },
    );
    addEdge({
      from: clientNodeId,
      to: nodeId,
      relation: "evidenced_by",
      confidence: "verified",
      provenance: prov,
    });

    for (const tech of k.technologies) {
      const tid = registerEntityTerm("technology", tech, prov);
      if (tid) {
        addEdge({
          from: nodeId,
          to: tid,
          relation: "mentions_technology",
          confidence: "verified",
          provenance: prov,
        });
      }
    }
    for (const prod of k.products) {
      const pid = registerEntityTerm("product", prod, prov);
      if (pid) {
        addEdge({
          from: nodeId,
          to: pid,
          relation: "mentions_product",
          confidence: "verified",
          provenance: prov,
        });
      }
    }
    for (const proj of k.projects) {
      const prid = registerEntityTerm("project", proj, prov);
      if (prid) {
        addEdge({
          from: nodeId,
          to: prid,
          relation: "mentions_project",
          confidence: "verified",
          provenance: prov,
        });
      }
    }
  }

  // 3. Targets, target buyers, target projects
  const targetNodeIds = new Set<string>();
  const targetContactsByTarget = new Map<string, Set<string>>();

  for (const t of campaign.targets) {
    const tNodeId = `target:${t.id}`;
    targetNodeIds.add(tNodeId);
    const tProv: GraphProvenance = {
      sourceKind: "target",
      sourceId: t.id,
      sourceTitle: t.company,
      observedAt: t.introduced || t.followUp || nowIso,
      url: t.source || undefined,
      evidence: cleanInline(t.angle || t.projectEvidence, 180) || undefined,
    };
    const score = scoreByTarget.get(t.id);
    ensureNode(
      tNodeId,
      "target",
      t.company,
      [t.review, score !== undefined ? `Score ${score}` : "", t.permission !== "Pending" ? `Intro: ${t.permission}` : ""]
        .filter(Boolean)
        .join(" · "),
      tProv,
      {
        status: t.review,
        meta: {
          targetId: t.id,
          source: t.source,
          review: t.review,
          permission: t.permission,
          feeStatus: t.feeStatus,
          ...(score !== undefined ? { score } : {}),
        },
      },
    );
    addEdge({
      from: clientNodeId,
      to: tNodeId,
      relation: "targets",
      confidence: "verified",
      provenance: tProv,
    });

    if (t.project.trim()) {
      const projProv: GraphProvenance = {
        sourceKind: "target",
        sourceId: t.id,
        sourceTitle: `${t.company} — Project`,
        observedAt: t.introduced || t.followUp || nowIso,
        url: t.source || undefined,
        evidence: cleanInline(t.projectEvidence || t.project, 180),
      };
      const projId = registerEntityTerm("project", t.project, projProv);
      if (projId) {
        addEdge({
          from: tNodeId,
          to: projId,
          relation: "has_project",
          confidence: t.projectConfirmed ? "verified" : "inferred",
          provenance: projProv,
        });
      }
    }
  }

  // Link knowledge items with explicit targetId
  for (const item of knowledges) {
    if (item.targetId && targetNodeIds.has(`target:${item.targetId}`)) {
      addEdge({
        from: `knowledge:${item.id}`,
        to: `target:${item.targetId}`,
        relation: "applies_to",
        confidence: "verified",
        provenance: {
          sourceKind: "knowledge",
          sourceId: item.id,
          sourceTitle: item.title,
          observedAt: item.updatedAt,
          approved: item.status === "approved",
        },
      });
    }
  }

  // 4. Contacts, Deals, Signals, Opportunities from store items
  for (const item of allItems) {
    const parentNodeId =
      item.targetId && targetNodeIds.has(`target:${item.targetId}`)
        ? `target:${item.targetId}`
        : clientNodeId;

    if (item.kind === "contact") {
      const nodeId = `contact:${item.id}`;
      const role = asString(item.data?.role);
      const email = asString(item.data?.email);
      const linkedin = asString(item.data?.linkedin);
      const prov: GraphProvenance = {
        sourceKind: "contact",
        sourceId: item.id,
        sourceTitle: item.title,
        observedAt: item.updatedAt,
        url: linkedin || undefined,
        evidence: [role, email].filter(Boolean).join(" · ") || undefined,
      };
      ensureNode(
        nodeId,
        "contact",
        item.title,
        [role, email].filter(Boolean).join(" · ") || "Contact",
        prov,
        {
          status: item.status,
          meta: {
            email,
            role,
            linkedin,
            targetId: item.targetId,
          },
        },
      );
      addEdge({
        from: parentNodeId,
        to: nodeId,
        relation: "has_contact",
        confidence: "verified",
        provenance: prov,
      });
      if (item.targetId) {
        const set = targetContactsByTarget.get(item.targetId) ?? new Set();
        set.add(item.title.trim().toLowerCase());
        targetContactsByTarget.set(item.targetId, set);
      }
    } else if (item.kind === "deal") {
      const nodeId = `deal:${item.id}`;
      const value = asNumber(item.data?.value) ?? 0;
      const source = asString(item.data?.source);
      const attribution = asString(item.data?.attribution);
      const prov: GraphProvenance = {
        sourceKind: "deal",
        sourceId: item.id,
        sourceTitle: item.title,
        observedAt: item.updatedAt,
        evidence: [
          item.status,
          value > 0 ? `INR ${value.toLocaleString("en-IN")}` : "",
          attribution,
          source,
        ]
          .filter(Boolean)
          .join(" · "),
      };
      ensureNode(
        nodeId,
        "deal",
        item.title,
        [item.status, value > 0 ? `₹${value.toLocaleString("en-IN")}` : ""]
          .filter(Boolean)
          .join(" · "),
        prov,
        {
          status: item.status,
          meta: {
            value,
            attribution,
            source,
            targetId: item.targetId,
          },
        },
      );
      addEdge({
        from: parentNodeId,
        to: nodeId,
        relation: "has_deal",
        confidence: "verified",
        provenance: prov,
      });
    } else if (item.kind === "signal" || item.kind === "opportunity") {
      const nodeId =
        item.kind === "signal" ? `signal:${item.id}` : `signal:opp:${item.id}`;
      const url = asString(item.data?.url);
      const evidence =
        asString(item.data?.evidence) || asString(item.data?.requirements);
      const observedAt =
        asString(item.data?.observedAt) || item.updatedAt;
      const subtitle =
        item.kind === "opportunity"
          ? [
              asString(item.data?.type) || "opportunity",
              asString(item.data?.country),
            ]
              .filter(Boolean)
              .join(" · ")
          : cleanInline(evidence || "Buying signal", 120);
      const prov: GraphProvenance = {
        sourceKind: item.kind,
        sourceId: item.id,
        sourceTitle: item.title,
        observedAt,
        url: url || undefined,
        evidence: cleanInline(evidence, 180) || undefined,
      };
      ensureNode(nodeId, "signal", item.title, subtitle, prov, {
        status: item.status,
        meta: {
          sourceKind: item.kind,
          url,
          country: asString(item.data?.country),
          targetId: item.targetId,
        },
      });
      addEdge({
        from: parentNodeId,
        to: nodeId,
        relation: "has_signal",
        confidence: "verified",
        provenance: prov,
      });
    }
  }

  // Add target.buyer as contact node when not already duplicated by a 'contact' item
  for (const t of campaign.targets) {
    const buyer = t.buyer.trim();
    if (!buyer) continue;
    const existingNames = targetContactsByTarget.get(t.id);
    if (existingNames?.has(buyer.toLowerCase())) continue;
    const cNodeId = `contact:buyer:${t.id}:${slug(buyer)}`;
    const prov: GraphProvenance = {
      sourceKind: "target",
      sourceId: t.id,
      sourceTitle: `${t.company} — Buyer`,
      observedAt: t.introduced || t.followUp || nowIso,
      url: t.source || undefined,
      evidence: cleanInline(t.permissionEvidence || t.angle, 160) || undefined,
    };
    ensureNode(cNodeId, "contact", buyer, `Buyer at ${t.company}`, prov, {
      meta: { targetId: t.id, fromTargetBuyer: true },
    });
    addEdge({
      from: `target:${t.id}`,
      to: cNodeId,
      relation: "has_contact",
      confidence: "verified",
      provenance: prov,
    });
  }

  // 5. Curated 'graph_link' items
  const curatedLinks = allItems.filter((i) => i.kind === "graph_link");
  for (const link of curatedLinks) {
    const d = link.data ?? {};
    const fromId = asString(d.fromId);
    const toId = asString(d.toId);
    const fromType = asString(d.fromType) as GraphNodeType;
    const toType = asString(d.toType) as GraphNodeType;
    const fromLabel = asString(d.fromLabel);
    const toLabel = asString(d.toLabel);
    const rel = asString(d.relation) as GraphRelation;
    const evidence = asString(d.evidence);
    const url = asString(d.url);
    const actor = asString(d.createdBy);

    if (
      !fromId ||
      !toId ||
      !(GRAPH_NODE_TYPES as readonly string[]).includes(fromType) ||
      !(GRAPH_NODE_TYPES as readonly string[]).includes(toType) ||
      !(GRAPH_RELATIONS as readonly string[]).includes(rel)
    ) {
      continue;
    }

    const prov: GraphProvenance = {
      sourceKind: "graph_link",
      sourceId: link.id,
      sourceTitle: link.title,
      observedAt: link.updatedAt,
      url: url || undefined,
      evidence: cleanInline(evidence, 180) || undefined,
      actor: actor || undefined,
    };

    if (!nodeMap.has(fromId)) {
      ensureNode(fromId, fromType, fromLabel || fromId, `Curated ${fromType}`, prov);
    }
    if (!nodeMap.has(toId)) {
      ensureNode(toId, toType, toLabel || toId, `Curated ${toType}`, prov);
    }
    addEdge({
      from: fromId,
      to: toId,
      relation: rel,
      confidence: "curated",
      provenance: prov,
      removable: true,
      linkItemId: link.id,
    });
  }

  // 6. Provenanced text-backed cross-entity discovery (inferred links)
  const linkMentions = (
    fromId: string,
    text: string,
    sourceKind: string,
    sourceId: string,
    sourceTitle: string,
    observedAt: string,
    url?: string,
  ) => {
    const lower = text.toLowerCase();
    if (!lower.trim()) return;
    for (const [term, techNodeId] of techTerms.entries()) {
      if (containsTerm(lower, term)) {
        addEdge({
          from: fromId,
          to: techNodeId,
          relation: "uses_technology",
          confidence: "inferred",
          provenance: {
            sourceKind,
            sourceId,
            sourceTitle,
            observedAt,
            url,
            evidence: `Mentions "${term}" in ${sourceKind}: ${truncateClean(cleanInline(text, 160), 140)}`,
          },
        });
      }
    }
    for (const [term, prodNodeId] of productTerms.entries()) {
      if (containsTerm(lower, term)) {
        addEdge({
          from: fromId,
          to: prodNodeId,
          relation: "offers_product",
          confidence: "inferred",
          provenance: {
            sourceKind,
            sourceId,
            sourceTitle,
            observedAt,
            url,
            evidence: `References "${term}" in ${sourceKind}: ${truncateClean(cleanInline(text, 160), 140)}`,
          },
        });
      }
    }
    for (const [term, projNodeId] of projectTerms.entries()) {
      if (term.length >= 4 && containsTerm(lower, term)) {
        addEdge({
          from: fromId,
          to: projNodeId,
          relation: "has_project",
          confidence: "inferred",
          provenance: {
            sourceKind,
            sourceId,
            sourceTitle,
            observedAt,
            url,
            evidence: `References project "${term}" in ${sourceKind}`,
          },
        });
      }
    }
  };

  for (const t of campaign.targets) {
    linkMentions(
      `target:${t.id}`,
      `${t.angle} ${t.project} ${t.projectEvidence}`,
      "target",
      t.id,
      t.company,
      t.introduced || t.followUp || nowIso,
      t.source || undefined,
    );
  }
  for (const item of allItems) {
    if (item.kind === "signal" || item.kind === "opportunity") {
      const nodeId =
        item.kind === "signal" ? `signal:${item.id}` : `signal:opp:${item.id}`;
      linkMentions(
        nodeId,
        `${item.title} ${asString(item.data?.evidence)} ${asString(item.data?.requirements)}`,
        item.kind,
        item.id,
        item.title,
        asString(item.data?.observedAt) || item.updatedAt,
        asString(item.data?.url) || undefined,
      );
    } else if (item.kind === "deal") {
      linkMentions(
        `deal:${item.id}`,
        `${item.title} ${asString(item.data?.source)}`,
        "deal",
        item.id,
        item.title,
        item.updatedAt,
      );
    }
  }

  // Compute node degrees
  const edges = Array.from(edgeMap.values());
  for (const edge of edges) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (a) a.degree++;
    if (b) b.degree++;
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) => {
    if (a.type === "client") return -1;
    if (b.type === "client") return 1;
    if (b.degree !== a.degree) return b.degree - a.degree;
    return a.label.localeCompare(b.label);
  });

  const counts = Object.fromEntries(
    GRAPH_NODE_TYPES.map((t) => [t, 0]),
  ) as Record<GraphNodeType, number>;
  for (const n of nodes) counts[n.type]++;

  return {
    clientId,
    nodes,
    edges,
    counts,
    totalNodes: nodes.length,
    totalEdges: edges.length,
  };
}

function traverseGraph(
  graph: GraphSnapshot,
  input: {
    nodeId: string;
    depth: number;
    nodeTypes?: GraphNodeType[];
    relations?: GraphRelation[];
    approvedOnly?: boolean;
    toNodeId?: string;
  },
): TraversalResult {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const focus = nodeById.get(input.nodeId);
  if (!focus) {
    throw new Problem(`Graph node "${input.nodeId}" was not found.`, 404);
  }

  const allowedTypes =
    input.nodeTypes && input.nodeTypes.length > 0
      ? new Set<GraphNodeType>(input.nodeTypes)
      : null;
  const allowedRels =
    input.relations && input.relations.length > 0
      ? new Set<GraphRelation>(input.relations)
      : null;

  const isNodePermitted = (node: GraphNode): boolean => {
    if (node.id === focus.id) return true;
    if (allowedTypes && !allowedTypes.has(node.type)) return false;
    if (input.approvedOnly && node.type === "knowledge" && !node.approved) {
      return false;
    }
    return true;
  };

  // Build undirected adjacency list
  const adj = new Map<string, Array<{ neighbor: string; edge: GraphEdge }>>();
  for (const edge of graph.edges) {
    if (allowedRels && !allowedRels.has(edge.relation)) continue;
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;
    if (!isNodePermitted(fromNode) || !isNodePermitted(toNode)) continue;

    const listA = adj.get(edge.from) ?? [];
    listA.push({ neighbor: edge.to, edge });
    adj.set(edge.from, listA);

    const listB = adj.get(edge.to) ?? [];
    listB.push({ neighbor: edge.from, edge });
    adj.set(edge.to, listB);
  }

  const visited = new Map<string, { distance: number; pathNodeIds: string[] }>();
  visited.set(focus.id, { distance: 0, pathNodeIds: [focus.id] });
  const queue: string[] = [focus.id];

  while (queue.length > 0 && visited.size < MAX_TRAVERSAL_NODES) {
    const curr = queue.shift()!;
    const meta = visited.get(curr)!;
    if (meta.distance >= input.depth) continue;

    for (const { neighbor } of adj.get(curr) ?? []) {
      if (visited.has(neighbor)) continue;
      if (visited.size >= MAX_TRAVERSAL_NODES) break;
      visited.set(neighbor, {
        distance: meta.distance + 1,
        pathNodeIds: [...meta.pathNodeIds, neighbor],
      });
      queue.push(neighbor);
    }
  }

  const traversedNodes = Array.from(visited.entries())
    .map(([id, meta]) => ({
      ...nodeById.get(id)!,
      distance: meta.distance,
      pathNodeIds: meta.pathNodeIds,
    }))
    .sort((a, b) => a.distance - b.distance || b.degree - a.degree);

  const visitedSet = new Set(visited.keys());
  const traversedEdges = graph.edges.filter(
    (e) =>
      visitedSet.has(e.from) &&
      visitedSet.has(e.to) &&
      (!allowedRels || allowedRels.has(e.relation)),
  );

  // Optional shortest path computation (BFS up to 6 hops across permitted graph)
  let shortestPath: TraversalResult["shortestPath"] = null;
  if (input.toNodeId && input.toNodeId !== focus.id) {
    const dest = nodeById.get(input.toNodeId);
    if (!dest) {
      throw new Problem(`Destination node "${input.toNodeId}" was not found.`, 404);
    }
    const parent = new Map<string, { prev: string; edge: GraphEdge }>();
    const seen = new Set<string>([focus.id]);
    const pathQueue: Array<{ id: string; dist: number }> = [{ id: focus.id, dist: 0 }];
    let found = false;

    while (pathQueue.length > 0) {
      const { id, dist } = pathQueue.shift()!;
      if (id === dest.id) {
        found = true;
        break;
      }
      if (dist >= 6) continue;
      for (const { neighbor, edge } of adj.get(id) ?? []) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        parent.set(neighbor, { prev: id, edge });
        pathQueue.push({ id: neighbor, dist: dist + 1 });
      }
    }

    if (found) {
      const nodeIds: string[] = [dest.id];
      const steps: NonNullable<TraversalResult["shortestPath"]>["steps"] = [];
      let cur = dest.id;
      while (cur !== focus.id) {
        const link = parent.get(cur)!;
        steps.unshift({
          from: link.edge.from,
          to: link.edge.to,
          relation: link.edge.relation,
          confidence: link.edge.confidence,
          provenance: link.edge.provenance,
        });
        nodeIds.unshift(link.prev);
        cur = link.prev;
      }
      shortestPath = {
        found: true,
        targetNodeId: dest.id,
        nodeIds,
        steps,
      };
    } else {
      shortestPath = {
        found: false,
        targetNodeId: dest.id,
        nodeIds: [],
        steps: [],
      };
    }
  }

  return {
    focus,
    depth: input.depth,
    nodes: traversedNodes,
    edges: traversedEdges,
    shortestPath,
  };
}

// ---------- Structured Matching Engine ----------

function matchTermList(
  offered: string[],
  requested: string[],
  subjectTextLower: string,
): { matched: string[]; missing: string[]; score: number } {
  const matched: string[] = [];
  const missing: string[] = [];
  const offeredClean = offered.map((x) => x.trim()).filter(Boolean);
  const requestedClean = requested.map((x) => x.trim()).filter(Boolean);

  if (requestedClean.length > 0) {
    const offeredLower = offeredClean.map((o) => o.toLowerCase());
    for (const req of requestedClean) {
      const reqLow = req.toLowerCase();
      const reqTokens = uniqueTokens(reqLow);
      const hit = offeredLower.some(
        (off) =>
          off === reqLow ||
          off.includes(reqLow) ||
          reqLow.includes(off) ||
          (reqTokens.length > 0 &&
            reqTokens.every((t) => containsTerm(off, t))),
      );
      if (hit) matched.push(req);
      else missing.push(req);
    }
    const score = Math.round((matched.length / requestedClean.length) * 100);
    return { matched, missing, score };
  }

  // No explicit requested array: detect matches from subject narrative text against offered items
  if (offeredClean.length === 0 || !subjectTextLower.trim()) {
    return { matched: [], missing: [], score: 0 };
  }
  for (const off of offeredClean) {
    if (containsTerm(subjectTextLower, off)) {
      matched.push(off);
    } else {
      const offToks = uniqueTokens(off);
      if (offToks.length >= 2 && offToks.filter((t) => containsTerm(subjectTextLower, t)).length >= Math.ceil(offToks.length * 0.6)) {
        matched.push(off);
      }
    }
  }
  const score =
    matched.length > 0
      ? Math.min(100, Math.round(45 + (matched.length / Math.min(offeredClean.length, 4)) * 55))
      : 0;
  return { matched, missing: [], score };
}

function evaluateStructuredMatch(
  campaign: Campaign,
  allItems: Item[],
  subject: {
    subjectType: "target" | "opportunity" | "brief";
    subjectId: string;
    subjectName: string;
    domain?: string;
    text: string;
    technologies?: string[];
    products?: string[];
    industries?: string[];
    geographies?: string[];
    certifications?: string[];
    dealValueInr?: number | null;
    targetId?: string;
  },
): StructuredMatchResult {
  const passports = allItems
    .filter((i) => i.kind === "passport")
    .sort((a, b) => {
      if (a.status === "approved" && b.status !== "approved") return -1;
      if (b.status === "approved" && a.status !== "approved") return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const passportItem = passports[0];
  const passport = passportItem ? parsePassportData(passportItem) : null;
  const passportApproved = passportItem?.status === "approved";

  const approvedDocs = allItems.filter(
    (i) => i.kind === "knowledge" && i.status === "approved",
  );
  const parsedApprovedDocs = approvedDocs.map((item) => ({
    item,
    parsed: parseKnowledgeData(item),
  }));

  const pool = {
    capabilities: cleanTags([
      ...(passport?.capabilities ?? []),
      ...campaign.offer.split(/[,\n;]+/).filter((s) => s.trim().length >= 3).slice(0, 8),
    ]),
    technologies: cleanTags([
      ...(passport?.technologies ?? []),
      ...parsedApprovedDocs.flatMap((d) => d.parsed.technologies),
    ]),
    products: cleanTags([
      ...(passport?.products ?? []),
      ...parsedApprovedDocs.flatMap((d) => d.parsed.products),
    ]),
    industries: cleanTags([
      ...(passport?.industries ?? []),
      ...parsedApprovedDocs.flatMap((d) => d.parsed.industries),
    ]),
    geographies: cleanTags([
      ...(passport?.geographies ?? []),
      ...parsedApprovedDocs.flatMap((d) => d.parsed.geographies),
      ...campaign.market.split(/[,\n;]+/).filter((s) => s.trim().length >= 2).slice(0, 6),
    ]),
    certifications: cleanTags([
      ...(passport?.certifications ?? []),
      ...parsedApprovedDocs.flatMap((d) => d.parsed.certifications),
    ]),
  };

  const subjectText = [
    subject.subjectName,
    subject.text,
    ...(subject.technologies ?? []),
    ...(subject.products ?? []),
    ...(subject.industries ?? []),
    ...(subject.geographies ?? []),
    ...(subject.certifications ?? []),
  ].join("\n");
  const subjectLower = subjectText.toLowerCase();

  // Evaluate 6 structured dimensions
  const dimensions: MatchDimension[] = [
    {
      dimension: "capabilities",
      ...matchTermList(pool.capabilities, [], subjectLower),
    },
    {
      dimension: "technologies",
      ...matchTermList(pool.technologies, subject.technologies ?? [], subjectLower),
    },
    {
      dimension: "products",
      ...matchTermList(pool.products, subject.products ?? [], subjectLower),
    },
    {
      dimension: "industries",
      ...matchTermList(pool.industries, subject.industries ?? [], subjectLower),
    },
    {
      dimension: "geographies",
      ...matchTermList(pool.geographies, subject.geographies ?? [], subjectLower),
    },
    {
      dimension: "certifications",
      ...matchTermList(pool.certifications, subject.certifications ?? [], subjectLower),
    },
  ];

  // Hard constraint checks
  const violations: MatchViolation[] = [];
  const constraints = passport?.constraints ?? emptyConstraints();

  if (
    campaign.exclusions.trim() &&
    matchesExclusion(campaign.exclusions, subject.subjectName, subject.domain || "")
  ) {
    violations.push({
      rule: "campaign_exclusion",
      detail: `Matches campaign do-not-contact exclusion list for "${subject.subjectName}".`,
      severity: "block",
    });
  }

  for (const exClient of constraints.excludedClients) {
    if (
      containsTerm(subject.subjectName.toLowerCase(), exClient) ||
      (subject.domain && containsTerm(subject.domain.toLowerCase(), exClient))
    ) {
      violations.push({
        rule: "excluded_client",
        detail: `Account matches excluded client/competitor "${exClient}".`,
        severity: "block",
      });
    }
  }

  for (const exInd of constraints.excludedIndustries) {
    if (containsTerm(subjectLower, exInd)) {
      violations.push({
        rule: "excluded_industry",
        detail: `Matches excluded industry "${exInd}".`,
        severity: "block",
      });
    }
  }

  for (const exGeo of constraints.excludedGeographies) {
    if (containsTerm(subjectLower, exGeo)) {
      violations.push({
        rule: "excluded_geography",
        detail: `Matches restricted/unsupported geography "${exGeo}".`,
        severity: "block",
      });
    }
  }

  if (
    constraints.minDealValueInr !== null &&
    subject.dealValueInr !== null &&
    subject.dealValueInr !== undefined &&
    subject.dealValueInr > 0 &&
    subject.dealValueInr < constraints.minDealValueInr
  ) {
    violations.push({
      rule: "min_deal_value",
      detail: `Value ₹${subject.dealValueInr.toLocaleString("en-IN")} is below passport minimum ₹${constraints.minDealValueInr.toLocaleString("en-IN")}.`,
      severity: "block",
    });
  }

  if (!passportApproved && passportItem) {
    violations.push({
      rule: "passport_unapproved",
      detail: `Capability Passport is currently "${passportItem.status}" (not approved for AI use).`,
      severity: "warn",
    });
  }

  if (constraints.approvalRequiredFor.length > 0) {
    for (const gate of constraints.approvalRequiredFor) {
      if (containsTerm(subjectLower, gate)) {
        violations.push({
          rule: "approval_required",
          detail: `Touches gated topic requiring human approval: "${gate}".`,
          severity: "warn",
        });
      }
    }
  }

  if (constraints.complianceRules.length > 0) {
    violations.push({
      rule: "compliance_reminder",
      detail: `Active compliance guardrails: ${constraints.complianceRules.slice(0, 3).join("; ")}.`,
      severity: "warn",
    });
  }

  // Supporting approved proof
  const rankedProof = scoreKnowledgeItems(
    approvedDocs,
    subjectText.slice(0, 400),
    subject.targetId ?? "",
  )
    .filter((r) => r.score > 0)
    .slice(0, 4)
    .map((r) => ({
      id: r.item.id,
      title: r.item.title,
      category: r.parsed.category,
      confidentiality: r.parsed.confidentiality,
      matchedTerms: r.matchedTerms.slice(0, 8),
      excerpt: extractBestExcerpt(
        r.parsed.text || r.parsed.summary,
        r.matchedTerms,
        220,
      ),
    }));

  // Compute aggregate fit score
  const weights: Record<MatchDimension["dimension"], number> = {
    capabilities: 0.25,
    technologies: 0.22,
    products: 0.16,
    industries: 0.14,
    geographies: 0.11,
    certifications: 0.12,
  };

  let weightedSum = 0;
  let activeWeight = 0;
  for (const dim of dimensions) {
    const hasPoolOrReq =
      pool[dim.dimension].length > 0 || dim.missing.length > 0;
    if (!hasPoolOrReq) continue;
    activeWeight += weights[dim.dimension];
    weightedSum += dim.score * weights[dim.dimension];
  }

  let fitScore =
    activeWeight > 0 ? Math.round(weightedSum / activeWeight) : 0;

  if (rankedProof.length > 0) {
    fitScore = Math.min(100, fitScore + Math.min(15, rankedProof.length * 5));
  }

  const hasBlock = violations.some((v) => v.severity === "block");
  const hasWarn = violations.some((v) => v.severity === "warn");
  const constraintStatus: StructuredMatchResult["constraintStatus"] = hasBlock
    ? "blocked"
    : hasWarn
      ? "warning"
      : "clear";

  if (hasBlock) {
    fitScore = 0;
  }

  const gaps = dimensions.flatMap((d) =>
    d.missing.map((m) => `${d.dimension}: ${m}`),
  );

  const matchedCount = dimensions.reduce((sum, d) => sum + d.matched.length, 0);
  const summary = hasBlock
    ? `Blocked by capability passport/exclusion constraints (${violations.filter((v) => v.severity === "block").map((v) => v.rule).join(", ")}).`
    : `${fitScore}/100 structured fit · ${matchedCount} capability/spec matches · ${rankedProof.length} approved proof sources${gaps.length ? ` · ${gaps.length} gap(s)` : ""}.`;

  return {
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
    subjectName: subject.subjectName,
    fitScore,
    constraintStatus,
    violations,
    dimensions,
    gaps,
    recommendedProof: rankedProof,
    passportApproved,
    summary,
  };
}

function buildTargetMatchInput(target: Target, allItems: Item[]) {
  const relatedSignals = allItems.filter(
    (i) =>
      (i.kind === "signal" || i.kind === "opportunity") &&
      i.targetId === target.id,
  );
  const relatedDeals = allItems.filter(
    (i) => i.kind === "deal" && i.targetId === target.id,
  );
  const maxDealVal = relatedDeals.reduce<number | null>((acc, d) => {
    const v = asNumber(d.data?.value);
    if (v === null) return acc;
    return acc === null ? v : Math.max(acc, v);
  }, null);

  const combinedText = [
    target.angle,
    target.project,
    target.projectEvidence,
    target.buyer,
    ...relatedSignals.map(
      (s) =>
        `${s.title} ${asString(s.data?.evidence)} ${asString(s.data?.requirements)} ${asString(s.data?.country)}`,
    ),
    ...relatedDeals.map((d) => `${d.title} ${asString(d.data?.source)}`),
  ]
    .filter(Boolean)
    .join("\n");

  return {
    subjectType: "target" as const,
    subjectId: target.id,
    subjectName: target.company,
    domain: target.source,
    text: combinedText,
    dealValueInr: maxDealVal,
    targetId: target.id,
  };
}

// ---------- Strict Zod Schemas ----------

const tagArraySchema = z
  .array(z.string().trim().min(1).max(MAX_TAG_LEN))
  .max(MAX_TAGS_PER_FIELD)
  .default([]);

const optionalUrlOrRef = z.string().trim().max(500).default("");

const ingestSchema = z.strictObject({
  title: z.string().trim().min(1).max(240),
  category: z.enum(KNOWLEDGE_CATEGORIES).default("technical_doc"),
  sourceType: z.enum(SOURCE_TYPES).default("manual"),
  confidentiality: z.enum(CONFIDENTIALITY_LEVELS).default("internal"),
  text: z.string().max(MAX_UPLOAD_BASE64_CHARS).optional(),
  fileContent: z.string().max(MAX_UPLOAD_BASE64_CHARS).optional(),
  filename: z.string().trim().max(180).default(""),
  mimeType: z.string().trim().max(120).default(""),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
  summary: z.string().trim().max(600).default(""),
  sourceRef: optionalUrlOrRef,
  provenance: z.string().trim().max(500).default(""),
  targetId: z.string().trim().max(80).default(""),
  technologies: tagArraySchema,
  products: tagArraySchema,
  projects: tagArraySchema,
  industries: tagArraySchema,
  certifications: tagArraySchema,
  geographies: tagArraySchema,
  status: z.enum(["draft", "pending", "approved"]).default("pending"),
});

const updateSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(240).optional(),
  category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
  confidentiality: z.enum(CONFIDENTIALITY_LEVELS).optional(),
  text: z.string().max(MAX_TEXT_CHARS).optional(),
  summary: z.string().trim().max(600).optional(),
  sourceRef: z.string().trim().max(500).optional(),
  provenance: z.string().trim().max(500).optional(),
  targetId: z.string().trim().max(80).optional(),
  technologies: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  products: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  projects: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  industries: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  certifications: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  geographies: z.array(z.string().trim().min(1).max(MAX_TAG_LEN)).max(MAX_TAGS_PER_FIELD).optional(),
  resetApproval: z.boolean().optional(),
});

const approveSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  kind: z.enum(["knowledge", "passport"]).default("knowledge"),
  note: z.string().trim().max(400).default(""),
});

const rejectSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  kind: z.enum(["knowledge", "passport"]).default("knowledge"),
  reason: z.string().trim().min(1).max(400),
});

const removeSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  kind: z.enum(["knowledge", "passport", "graph_link"]).default("knowledge"),
});

const passportSchema = z.strictObject({
  id: z.string().trim().max(120).optional(),
  title: z.string().trim().min(1).max(200).default("Capability Passport"),
  summary: z.string().trim().max(2400).default(""),
  capabilities: tagArraySchema,
  products: tagArraySchema,
  technologies: tagArraySchema,
  industries: tagArraySchema,
  geographies: tagArraySchema,
  certifications: tagArraySchema,
  deliveryModels: tagArraySchema,
  constraints: z
    .strictObject({
      excludedIndustries: tagArraySchema,
      excludedGeographies: tagArraySchema,
      excludedClients: tagArraySchema,
      minDealValueInr: z
        .number()
        .int()
        .min(0)
        .max(10_000_000_000)
        .nullable()
        .default(null),
      maxCapacityNote: z.string().trim().max(600).default(""),
      complianceRules: tagArraySchema,
      prohibitedClaims: tagArraySchema,
      approvalRequiredFor: tagArraySchema,
    })
    .default(emptyConstraints),
  approve: z.boolean().default(false),
});

const searchSchema = z.strictObject({
  query: z.string().trim().max(400).default(""),
  approvedOnly: z.boolean().default(false),
  categories: z.array(z.enum(KNOWLEDGE_CATEGORIES)).max(10).default([]),
  includeGraph: z.boolean().default(true),
  targetId: z.string().trim().max(80).default(""),
  limit: z.number().int().min(1).max(50).default(20),
});

const previewContextSchema = z.strictObject({
  query: z.string().trim().max(400).default(""),
});

const matchSchema = z.strictObject({
  targetId: z.string().trim().max(80).optional(),
  opportunityId: z.string().trim().max(120).optional(),
  brief: z
    .strictObject({
      company: z.string().trim().min(1).max(160),
      domain: z.string().trim().max(240).default(""),
      requirements: z.string().trim().max(3000).default(""),
      technologies: tagArraySchema,
      products: tagArraySchema,
      industries: tagArraySchema,
      geographies: tagArraySchema,
      certifications: tagArraySchema,
      dealValueInr: z
        .number()
        .int()
        .min(0)
        .max(10_000_000_000)
        .nullable()
        .default(null),
    })
    .optional(),
});

const graphSchema = z.strictObject({
  approvedOnly: z.boolean().default(false),
});

const traverseSchema = z.strictObject({
  nodeId: z.string().trim().min(1).max(160),
  depth: z.number().int().min(1).max(4).default(2),
  nodeTypes: z.array(z.enum(GRAPH_NODE_TYPES)).max(10).optional(),
  relations: z.array(z.enum(GRAPH_RELATIONS)).max(15).optional(),
  approvedOnly: z.boolean().default(false),
  toNodeId: z.string().trim().max(160).optional(),
});

const linkSchema = z.strictObject({
  fromType: z.enum(GRAPH_NODE_TYPES),
  fromId: z.string().trim().min(1).max(160),
  fromLabel: z.string().trim().min(1).max(140),
  toType: z.enum(GRAPH_NODE_TYPES),
  toId: z.string().trim().min(1).max(160),
  toLabel: z.string().trim().min(1).max(140),
  relation: z.enum(GRAPH_RELATIONS),
  evidence: z.string().trim().min(1).max(500),
  url: z
    .union([
      z.literal(""),
      z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/ })),
    ])
    .default(""),
  targetId: z.string().trim().max(80).default(""),
});

const unlinkSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
});

// ---------- Permission & Validation Helpers ----------

function assertAuthorized(ctx: Context): string {
  const clientId = ctx.campaign?.id?.trim();
  if (!clientId) throw new Problem("Missing client context.", 400);
  if (ctx.role !== "admin" && ctx.role !== "manager") {
    throw new Problem("Forbidden.", 403);
  }
  if (ctx.role === "manager") {
    if (!ctx.actor || ctx.actor === "system") {
      throw new Problem("Forbidden.", 403);
    }
    const svc = service(clientId);
    if (svc.managerIds.length > 0 && !svc.managerIds.includes(ctx.actor)) {
      throw new Problem("You are not assigned to this client.", 403);
    }
  }
  return clientId;
}

function parseInput<T>(schema: z.ZodType<T>, payload: unknown): T {
  const res = schema.safeParse(payload ?? {});
  if (!res.success) {
    const issue = res.error.issues[0];
    const pathStr = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Problem(`${pathStr}${issue?.message || "Invalid input."}`, 400);
  }
  return res.data;
}

// ---------- Main Section Executor ----------

export async function execute(
  ctx: Context,
  action: string,
  payload: unknown,
): Promise<unknown> {
  const clientId = assertAuthorized(ctx);

  switch (action) {
    case "ingest": {
      const input = parseInput(ingestSchema, payload);
      const existing = items(clientId, "knowledge");
      if (existing.length >= MAX_KNOWLEDGE_ITEMS) {
        throw new Problem(
          `Knowledge limit reached (${MAX_KNOWLEDGE_ITEMS} items per client). Remove outdated items first.`,
          400,
        );
      }

      let finalText = "";
      let filename = sanitizeFilename(input.filename);
      let truncated = false;
      let originalChars = 0;

      if (input.sourceType === "file_upload") {
        const raw = input.fileContent ?? input.text ?? "";
        if (!raw) throw new Problem("File content is required for file upload.", 400);
        const extracted = extractUploadedFileText({
          filename,
          mimeType: input.mimeType,
          encoding: input.encoding,
          content: raw,
        });
        finalText = extracted.text;
        filename = extracted.filename;
        truncated = extracted.truncated;
        originalChars = extracted.originalChars;
      } else {
        const raw = input.text ?? "";
        if (!raw.trim()) throw new Problem("Knowledge text content is required.", 400);
        if (raw.length > MAX_TEXT_CHARS) {
          throw new Problem(
            `Knowledge text exceeds maximum length (${MAX_TEXT_CHARS} characters).`,
            400,
          );
        }
        finalText = cleanMultiline(raw, MAX_TEXT_CHARS);
        originalChars = finalText.length;
      }

      const title = cleanInline(input.title, 240);
      const summary = input.summary
        ? cleanInline(input.summary, 600)
        : autoSummary(finalText);
      const provenance = cleanInline(input.provenance, 500);
      const sourceRef = cleanInline(input.sourceRef, 500);

      const technologies = cleanTags(input.technologies);
      const products = cleanTags(input.products);
      const projects = cleanTags(input.projects);
      const industries = cleanTags(input.industries);
      const certifications = cleanTags(input.certifications);
      const geographies = cleanTags(input.geographies);

      assertNoSecrets(
        title,
        finalText,
        summary,
        provenance,
        sourceRef,
        filename,
        technologies,
        products,
        projects,
        industries,
        certifications,
        geographies,
      );

      const contentHash = sha256(finalText);
      const now = new Date().toISOString();
      const approved = input.status === "approved";

      const data: KnowledgeData = {
        text: finalText,
        summary,
        category: input.category,
        sourceType: input.sourceType,
        confidentiality: input.confidentiality,
        filename,
        mimeType: cleanInline(input.mimeType, 120),
        sourceRef,
        provenance:
          provenance ||
          (filename
            ? `Uploaded file: ${filename}`
            : sourceRef
              ? `Source ref: ${sourceRef}`
              : `Entered by ${ctx.actor}`),
        contentHash,
        charCount: finalText.length,
        technologies,
        products,
        projects,
        industries,
        certifications,
        geographies,
        createdBy: ctx.actor,
        updatedBy: ctx.actor,
        approvedBy: approved ? ctx.actor : "",
        approvedAt: approved ? now : "",
        reviewNote: "",
        rejectionReason: "",
        revision: 1,
        editedAfterApproval: false,
      };

      const draft: Draft = {
        kind: "knowledge",
        title,
        targetId: input.targetId,
        status: input.status,
        due: "",
        data,
      };

      const item = put(clientId, draft);
      audit(clientId, ctx.actor, approved ? "knowledge:ingest_approved" : "knowledge:ingest");
      return { item, truncated, originalChars };
    }

    case "update": {
      const input = parseInput(updateSchema, payload);
      const existing = items(clientId, "knowledge").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Knowledge item not found.", 404);

      const prev = parseKnowledgeData(existing);
      const title =
        input.title !== undefined
          ? cleanInline(input.title, 240)
          : existing.title;
      const text =
        input.text !== undefined
          ? cleanMultiline(input.text, MAX_TEXT_CHARS)
          : prev.text;
      if (!text.trim()) throw new Problem("Knowledge text cannot be empty.", 400);

      const summary =
        input.summary !== undefined
          ? cleanInline(input.summary, 600) || autoSummary(text)
          : input.text !== undefined
            ? autoSummary(text)
            : prev.summary;
      const sourceRef =
        input.sourceRef !== undefined
          ? cleanInline(input.sourceRef, 500)
          : prev.sourceRef;
      const provenance =
        input.provenance !== undefined
          ? cleanInline(input.provenance, 500)
          : prev.provenance;
      const technologies =
        input.technologies !== undefined
          ? cleanTags(input.technologies)
          : prev.technologies;
      const products =
        input.products !== undefined ? cleanTags(input.products) : prev.products;
      const projects =
        input.projects !== undefined ? cleanTags(input.projects) : prev.projects;
      const industries =
        input.industries !== undefined
          ? cleanTags(input.industries)
          : prev.industries;
      const certifications =
        input.certifications !== undefined
          ? cleanTags(input.certifications)
          : prev.certifications;
      const geographies =
        input.geographies !== undefined
          ? cleanTags(input.geographies)
          : prev.geographies;

      assertNoSecrets(
        title,
        text,
        summary,
        sourceRef,
        provenance,
        technologies,
        products,
        projects,
        industries,
        certifications,
        geographies,
      );

      const textChanged = text !== prev.text;
      const nextStatus =
        input.resetApproval && existing.status === "approved"
          ? "pending"
          : existing.status;

      const data: KnowledgeData = {
        ...prev,
        text,
        summary,
        category: input.category ?? prev.category,
        confidentiality: input.confidentiality ?? prev.confidentiality,
        sourceRef,
        provenance,
        contentHash: sha256(text),
        charCount: text.length,
        technologies,
        products,
        projects,
        industries,
        certifications,
        geographies,
        updatedBy: ctx.actor,
        approvedBy: nextStatus === "approved" ? prev.approvedBy : "",
        approvedAt: nextStatus === "approved" ? prev.approvedAt : "",
        revision: prev.revision + 1,
        editedAfterApproval:
          nextStatus === "approved" && (prev.editedAfterApproval || textChanged),
      };

      const item = put(
        clientId,
        {
          kind: "knowledge",
          title,
          targetId: input.targetId !== undefined ? input.targetId : existing.targetId,
          status: nextStatus,
          due: existing.due,
          data,
        },
        existing.id,
      );
      audit(clientId, ctx.actor, "knowledge:update");
      return { item };
    }

    case "approve": {
      const input = parseInput(approveSchema, payload);
      const existing = items(clientId, input.kind).find((i) => i.id === input.id);
      if (!existing) throw new Problem("Item not found.", 404);

      const note = cleanInline(input.note, 400);
      assertNoSecrets(note);
      const now = new Date().toISOString();

      const nextData = {
        ...existing.data,
        approvedBy: ctx.actor,
        approvedAt: now,
        reviewNote: note,
        rejectionReason: "",
        ...(input.kind === "knowledge" ? { editedAfterApproval: false } : {}),
      };

      const item = put(
        clientId,
        {
          kind: existing.kind,
          title: existing.title,
          targetId: existing.targetId,
          status: "approved",
          due: existing.due,
          data: nextData,
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `knowledge:approve:${input.kind}`);
      return { item };
    }

    case "reject": {
      const input = parseInput(rejectSchema, payload);
      const existing = items(clientId, input.kind).find((i) => i.id === input.id);
      if (!existing) throw new Problem("Item not found.", 404);

      const reason = cleanInline(input.reason, 400);
      assertNoSecrets(reason);

      const nextData = {
        ...existing.data,
        approvedBy: "",
        approvedAt: "",
        rejectionReason: reason,
        updatedBy: ctx.actor,
        ...(input.kind === "knowledge" ? { editedAfterApproval: false } : {}),
      };

      const item = put(
        clientId,
        {
          kind: existing.kind,
          title: existing.title,
          targetId: existing.targetId,
          status: "rejected",
          due: existing.due,
          data: nextData,
        },
        existing.id,
      );
      audit(clientId, ctx.actor, `knowledge:reject:${input.kind}`);
      return { item };
    }

    case "remove": {
      const input = parseInput(removeSchema, payload);
      const existing = items(clientId, input.kind).find((i) => i.id === input.id);
      if (!existing) throw new Problem("Item not found.", 404);

      remove(clientId, input.kind, input.id);

      // Clean up curated graph links referencing the removed item
      if (input.kind === "knowledge" || input.kind === "passport") {
        const nodeId =
          input.kind === "passport"
            ? `knowledge:passport:${input.id}`
            : `knowledge:${input.id}`;
        for (const link of items(clientId, "graph_link")) {
          if (link.data?.fromId === nodeId || link.data?.toId === nodeId) {
            remove(clientId, "graph_link", link.id);
          }
        }
      }

      audit(clientId, ctx.actor, `knowledge:remove:${input.kind}`);
      return { removed: true, id: input.id, kind: input.kind };
    }

    case "save_passport": {
      const input = parseInput(passportSchema, payload);
      const existingPassports = items(clientId, "passport");
      const existing = input.id
        ? existingPassports.find((p) => p.id === input.id)
        : existingPassports[0];

      if (input.id && !existing) {
        throw new Problem("Capability passport not found.", 404);
      }

      const title = cleanInline(input.title, 200);
      const summary = cleanMultiline(input.summary, 2400);
      const capabilities = cleanTags(input.capabilities);
      const products = cleanTags(input.products);
      const technologies = cleanTags(input.technologies);
      const industries = cleanTags(input.industries);
      const geographies = cleanTags(input.geographies);
      const certifications = cleanTags(input.certifications);
      const deliveryModels = cleanTags(input.deliveryModels);
      const constraints: PassportConstraints = {
        excludedIndustries: cleanTags(input.constraints.excludedIndustries),
        excludedGeographies: cleanTags(input.constraints.excludedGeographies),
        excludedClients: cleanTags(input.constraints.excludedClients),
        minDealValueInr: input.constraints.minDealValueInr,
        maxCapacityNote: cleanInline(input.constraints.maxCapacityNote, 600),
        complianceRules: cleanTags(input.constraints.complianceRules),
        prohibitedClaims: cleanTags(input.constraints.prohibitedClaims),
        approvalRequiredFor: cleanTags(input.constraints.approvalRequiredFor),
      };

      assertNoSecrets(
        title,
        summary,
        capabilities,
        products,
        technologies,
        industries,
        geographies,
        certifications,
        deliveryModels,
        constraints.excludedIndustries,
        constraints.excludedGeographies,
        constraints.excludedClients,
        constraints.maxCapacityNote,
        constraints.complianceRules,
        constraints.prohibitedClaims,
        constraints.approvalRequiredFor,
      );

      const compiledText = compilePassportText(title, {
        summary,
        capabilities,
        products,
        technologies,
        industries,
        geographies,
        certifications,
        deliveryModels,
        constraints,
      });

      const prev = existing ? parsePassportData(existing) : null;
      const now = new Date().toISOString();
      const nextStatus = input.approve
        ? "approved"
        : existing?.status === "approved"
          ? "approved"
          : "draft";

      const data: PassportData = {
        text: compiledText,
        summary,
        capabilities,
        products,
        technologies,
        industries,
        geographies,
        certifications,
        deliveryModels,
        constraints,
        updatedBy: ctx.actor,
        approvedBy: input.approve
          ? ctx.actor
          : nextStatus === "approved"
            ? prev?.approvedBy || ctx.actor
            : "",
        approvedAt: input.approve
          ? now
          : nextStatus === "approved"
            ? prev?.approvedAt || now
            : "",
        reviewNote: prev?.reviewNote || "",
        rejectionReason: "",
        version: (prev?.version ?? 0) + 1,
      };

      const item = put(
        clientId,
        {
          kind: "passport",
          title,
          targetId: "",
          status: nextStatus,
          due: "",
          data,
        },
        existing?.id,
      );
      audit(
        clientId,
        ctx.actor,
        input.approve ? "knowledge:passport_approved" : "knowledge:passport_saved",
      );
      return { item };
    }

    case "search": {
      const input = parseInput(searchSchema, payload);
      const allItems = filterItemsForRole(items(clientId), ctx.role);
      const hits: SearchHit[] = [];

      // 1. Search knowledge items
      let kItems = allItems.filter((i) => i.kind === "knowledge");
      if (input.approvedOnly) kItems = kItems.filter((i) => i.status === "approved");
      if (input.categories.length > 0) {
        const catSet = new Set(input.categories);
        kItems = kItems.filter((i) => catSet.has(parseKnowledgeData(i).category));
      }

      const scoredKnowledge = scoreKnowledgeItems(kItems, input.query, input.targetId);
      const qTokens = uniqueTokens(input.query);

      for (const s of scoredKnowledge) {
        if (qTokens.length > 0 && s.score <= 0) continue;
        hits.push({
          id: s.item.id,
          entityType: "knowledge",
          title: s.item.title,
          category: s.parsed.category,
          status: s.item.status,
          approved: s.item.status === "approved",
          score: s.score,
          matchedTerms: s.matchedTerms,
          excerpt: extractBestExcerpt(
            s.parsed.text || s.parsed.summary,
            s.matchedTerms,
            260,
          ),
          targetId: s.item.targetId,
          nodeId: `knowledge:${s.item.id}`,
          provenance: s.parsed.provenance,
          updatedAt: s.item.updatedAt,
        });
      }

      // 2. Search passport items
      const pItems = allItems.filter(
        (i) => i.kind === "passport" && (!input.approvedOnly || i.status === "approved"),
      );
      for (const pItem of pItems) {
        const p = parsePassportData(pItem);
        const text = p.text || p.summary;
        const low = `${pItem.title}\n${text}`.toLowerCase();
        const matched = qTokens.filter((t) => low.includes(t));
        if (qTokens.length > 0 && matched.length === 0) continue;
        hits.push({
          id: pItem.id,
          entityType: "passport",
          title: pItem.title,
          category: "capability_passport",
          status: pItem.status,
          approved: pItem.status === "approved",
          score: qTokens.length === 0 ? 3.0 : Math.round((matched.length * 2.4 + 1) * 100) / 100,
          matchedTerms: matched,
          excerpt: extractBestExcerpt(text, matched, 260),
          targetId: "",
          nodeId: `knowledge:passport:${pItem.id}`,
          provenance: `Passport v${p.version}`,
          updatedAt: pItem.updatedAt,
        });
      }

      // 3. Optionally search connected graph entities
      if (input.includeGraph && qTokens.length > 0) {
        const graph = buildGraph(ctx.campaign, allItems);
        for (const node of graph.nodes) {
          if (node.type === "knowledge" || node.type === "client") continue;
          const haystack = [
            node.label,
            node.subtitle,
            ...node.provenance.map((p) => `${p.sourceTitle} ${p.evidence ?? ""}`),
          ]
            .join(" ")
            .toLowerCase();
          const matched = qTokens.filter((t) => haystack.includes(t));
          if (matched.length === 0) continue;
          const targetId =
            node.type === "target"
              ? String(node.meta.targetId ?? "")
              : String(node.meta.targetId ?? "");
          if (input.targetId && targetId && targetId !== input.targetId) continue;

          const firstProv = node.provenance[0];
          hits.push({
            id: node.id,
            entityType: node.type,
            title: node.label,
            category: node.type,
            status: node.status || "active",
            approved: true,
            score: Math.round((matched.length * 1.8 + node.degree * 0.15) * 100) / 100,
            matchedTerms: matched,
            excerpt:
              firstProv?.evidence ||
              node.subtitle ||
              `Connected ${node.type} (${node.degree} links)`,
            targetId,
            nodeId: node.id,
            provenance: firstProv
              ? `${firstProv.sourceKind}: ${firstProv.sourceTitle}`
              : node.type,
            updatedAt: firstProv?.observedAt || "",
          });
        }
      }

      hits.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt));
      return {
        query: input.query,
        total: hits.length,
        hits: hits.slice(0, input.limit),
      };
    }

    case "preview_context": {
      const input = parseInput(previewContextSchema, payload);
      const context = knowledgeFor(clientId, input.query);
      return {
        query: input.query,
        context,
        charCount: context.length,
        maxChars: MAX_AI_CONTEXT_CHARS,
      };
    }

    case "match": {
      const input = parseInput(matchSchema, payload);
      const allItems = filterItemsForRole(items(clientId), ctx.role);

      if (input.brief) {
        assertNoSecrets(
          input.brief.company,
          input.brief.domain,
          input.brief.requirements,
          input.brief.technologies,
          input.brief.products,
          input.brief.industries,
          input.brief.geographies,
          input.brief.certifications,
        );
        const result = evaluateStructuredMatch(ctx.campaign, allItems, {
          subjectType: "brief",
          subjectId: `brief:${slug(input.brief.company)}`,
          subjectName: input.brief.company,
          domain: input.brief.domain,
          text: input.brief.requirements,
          technologies: input.brief.technologies,
          products: input.brief.products,
          industries: input.brief.industries,
          geographies: input.brief.geographies,
          certifications: input.brief.certifications,
          dealValueInr: input.brief.dealValueInr,
        });
        return { matches: [result] };
      }

      if (input.opportunityId) {
        const opp = allItems.find(
          (i) => i.kind === "opportunity" && i.id === input.opportunityId,
        );
        if (!opp) throw new Problem("Opportunity not found.", 404);
        const country = asString(opp.data?.country);
        const result = evaluateStructuredMatch(ctx.campaign, allItems, {
          subjectType: "opportunity",
          subjectId: opp.id,
          subjectName: opp.title,
          domain: asString(opp.data?.url),
          text: `${opp.title}\n${asString(opp.data?.type)}\n${asString(opp.data?.requirements)}`,
          geographies: country ? [country] : [],
          targetId: opp.targetId,
        });
        return { matches: [result] };
      }

      if (input.targetId) {
        const target = ctx.campaign.targets.find((t) => t.id === input.targetId);
        if (!target) throw new Problem("Target not found.", 404);
        const result = evaluateStructuredMatch(
          ctx.campaign,
          allItems,
          buildTargetMatchInput(target, allItems),
        );
        return { matches: [result] };
      }

      // Evaluate all client targets & opportunities
      const matches: StructuredMatchResult[] = ctx.campaign.targets.map((t) =>
        evaluateStructuredMatch(
          ctx.campaign,
          allItems,
          buildTargetMatchInput(t, allItems),
        ),
      );
      for (const opp of allItems.filter((i) => i.kind === "opportunity")) {
        const country = asString(opp.data?.country);
        matches.push(
          evaluateStructuredMatch(ctx.campaign, allItems, {
            subjectType: "opportunity",
            subjectId: opp.id,
            subjectName: opp.title,
            domain: asString(opp.data?.url),
            text: `${opp.title}\n${asString(opp.data?.type)}\n${asString(opp.data?.requirements)}`,
            geographies: country ? [country] : [],
            targetId: opp.targetId,
          }),
        );
      }

      matches.sort((a, b) => {
        if (a.constraintStatus === "blocked" && b.constraintStatus !== "blocked")
          return 1;
        if (b.constraintStatus === "blocked" && a.constraintStatus !== "blocked")
          return -1;
        return b.fitScore - a.fitScore;
      });
      return { matches };
    }

    case "graph": {
      const input = parseInput(graphSchema, payload);
      const allItems = filterItemsForRole(items(clientId), ctx.role);
      const graph = buildGraph(ctx.campaign, allItems);
      if (!input.approvedOnly) return graph;

      const allowedNodeIds = new Set(
        graph.nodes
          .filter((n) => n.type !== "knowledge" || n.approved)
          .map((n) => n.id),
      );
      const nodes = graph.nodes.filter((n) => allowedNodeIds.has(n.id));
      const edges = graph.edges.filter(
        (e) => allowedNodeIds.has(e.from) && allowedNodeIds.has(e.to),
      );
      const counts = Object.fromEntries(
        GRAPH_NODE_TYPES.map((t) => [t, 0]),
      ) as Record<GraphNodeType, number>;
      for (const n of nodes) counts[n.type]++;
      return {
        clientId,
        nodes,
        edges,
        counts,
        totalNodes: nodes.length,
        totalEdges: edges.length,
      };
    }

    case "traverse": {
      const input = parseInput(traverseSchema, payload);
      const allItems = filterItemsForRole(items(clientId), ctx.role);
      const graph = buildGraph(ctx.campaign, allItems);
      return traverseGraph(graph, input);
    }

    case "link": {
      const input = parseInput(linkSchema, payload);
      if (input.fromId === input.toId) {
        throw new Problem("Cannot link a node to itself.", 400);
      }
      const existingLinks = items(clientId, "graph_link");
      if (existingLinks.length >= MAX_GRAPH_LINKS) {
        throw new Problem(
          `Graph link limit reached (${MAX_GRAPH_LINKS} curated links per client).`,
          400,
        );
      }

      const fromLabel = cleanInline(input.fromLabel, 140);
      const toLabel = cleanInline(input.toLabel, 140);
      const evidence = cleanInline(input.evidence, 500);
      assertNoSecrets(fromLabel, toLabel, evidence, input.url);

      // Canonicalize newly introduced technology/product/project IDs
      const canonicalId = (type: GraphNodeType, rawId: string, label: string) => {
        if (rawId.includes(":")) return cleanInline(rawId, 160);
        const prefix = type === "technology" ? "tech" : type;
        return `${prefix}:${slug(label)}`;
      };

      const fromId = canonicalId(input.fromType, input.fromId, fromLabel);
      const toId = canonicalId(input.toType, input.toId, toLabel);
      if (fromId === toId) {
        throw new Problem("Source and destination refer to the same node.", 400);
      }

      const duplicate = existingLinks.find(
        (l) =>
          l.data?.fromId === fromId &&
          l.data?.toId === toId &&
          l.data?.relation === input.relation,
      );
      if (duplicate) {
        throw new Problem("This connection already exists in the graph.", 409);
      }

      const item = put(clientId, {
        kind: "graph_link",
        title: `${fromLabel} -> ${input.relation} -> ${toLabel}`.slice(0, 240),
        targetId: input.targetId,
        status: "active",
        due: "",
        data: {
          fromType: input.fromType,
          fromId,
          fromLabel,
          toType: input.toType,
          toId,
          toLabel,
          relation: input.relation,
          evidence,
          url: input.url,
          createdBy: ctx.actor,
        },
      });
      audit(clientId, ctx.actor, "knowledge:graph_link");
      return { item };
    }

    case "unlink": {
      const input = parseInput(unlinkSchema, payload);
      const existing = items(clientId, "graph_link").find((i) => i.id === input.id);
      if (!existing) throw new Problem("Graph link not found.", 404);
      remove(clientId, "graph_link", input.id);
      audit(clientId, ctx.actor, "knowledge:graph_unlink");
      return { removed: true, id: input.id };
    }

    default:
      throw new Problem(`Unknown knowledge action "${action}".`, 400);
  }
}
