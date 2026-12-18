import dnsPromises from "node:dns/promises";
import net from "node:net";
import { z } from "zod";
import { detectMartechFromHtml } from "./analyzers/digitalFootprint";
import { fingerprintDnsStack, identifyMxProvider } from "./analyzers/security";
import { setting, saveSetting } from "./db";
import {
  DEFAULT_EMAIL_FINDER_ORDER,
  DEFAULT_EMAIL_VERIFIER_ORDER,
  FREE_PUBLIC_CONNECTORS,
  VENDOR_CATALOG,
  getCatalogVendor,
  vendorCategories,
  type FreeConnectorId,
  type VendorAuthPlacement,
  type VendorCatalogEntry,
} from "./dataVendorsCatalog";
import { isPrivateOrReservedIp, publicFetch } from "./publicWeb";
import { metered } from "./sales/meter";
import {
  validVendorId,
  validVendorSecret,
  vendorKey,
  vendorKeyStatus,
} from "./vault";
import { SearchError } from "./webSearch";

export type ApiFetchLike = (
  url: string,
  options?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  url?: string;
  text: () => Promise<string>;
}>;

export interface DnsLookupLike {
  resolveMx: (
    host: string,
  ) => Promise<Array<{ exchange: string; priority?: number }>>;
  resolveTxt: (host: string) => Promise<string[][]>;
}

const authPlacementSchema = z.discriminatedUnion("placement", [
  z.strictObject({
    placement: z.literal("header"),
    name: z.string().trim().min(1).max(80),
    prefix: z.string().max(40).optional(),
  }),
  z.strictObject({
    placement: z.literal("query"),
    name: z.string().trim().min(1).max(80),
  }),
  z.strictObject({
    placement: z.literal("body"),
    name: z.string().trim().min(1).max(80),
  }),
  z.strictObject({
    placement: z.literal("none"),
  }),
]);

export const customVendorSchema = z.strictObject({
  id: z
    .string()
    .trim()
    .regex(/^custom_[a-z0-9_-]{2,40}$/),
  name: z.string().trim().min(1).max(80),
  category: z.enum(vendorCategories).default("company_firmographics"),
  description: z.string().trim().max(300).optional().default(""),
  method: z.enum(["GET", "POST"]).default("GET"),
  urlTemplate: z.string().trim().min(8).max(600),
  auth: authPlacementSchema,
  headers: z
    .record(z.string().trim().max(80), z.string().trim().max(400))
    .optional(),
  bodyTemplate: z.string().trim().max(4000).optional().default(""),
  primaryPath: z.string().trim().min(1).max(160),
  primaryOutputType: z
    .enum(["boolean", "text", "number", "url"])
    .default("text"),
  estimatedUsdPerCall: z.number().finite().min(0).max(50).default(0),
  defaultOutputFields: z
    .array(
      z.strictObject({
        key: z
          .string()
          .trim()
          .regex(/^[a-z0-9_]{1,40}$/),
        label: z.string().trim().min(1).max(80),
        path: z.string().trim().min(1).max(160),
        outputType: z.enum(["boolean", "text", "number", "url"]),
      }),
    )
    .max(6)
    .optional()
    .default([]),
});
export type CustomVendorEntry = z.infer<typeof customVendorSchema>;

export const waterfallConfigSchema = z.strictObject({
  emailFinderOrder: z.array(z.string().trim().min(2).max(48)).max(25),
  emailVerifierOrder: z.array(z.string().trim().min(2).max(48)).max(25),
  enableMxPrecheck: z.boolean().default(false),
});
export type WaterfallConfig = z.infer<typeof waterfallConfigSchema>;

const FORBIDDEN_PATH_SEGMENTS = new Set([
  "__proto__",
  "prototype",
  "constructor",
]);

/** Safely traverse dot/bracket paths (e.g. "data.emails[0].value") without prototype traversal. */
export function extractByDotPath(input: unknown, pathExpr: string): unknown {
  const expr = (pathExpr || "").trim();
  if (!expr) return undefined;
  const segments = expr
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return undefined;

  let curr: unknown = input;
  for (const seg of segments) {
    if (FORBIDDEN_PATH_SEGMENTS.has(seg)) return undefined;
    if (curr === null || curr === undefined) return undefined;
    if (Array.isArray(curr)) {
      if (seg === "length") {
        curr = curr.length;
        continue;
      }
      if (!/^\d+$/.test(seg)) return undefined;
      const idx = Number(seg);
      curr = curr[idx];
      continue;
    }
    if (typeof curr === "object") {
      if (!Object.prototype.hasOwnProperty.call(curr, seg)) return undefined;
      curr = (curr as Record<string, unknown>)[seg];
      continue;
    }
    return undefined;
  }
  return curr;
}

export function formatExtractedVendorValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean"
  ) {
    return val;
  }
  if (Array.isArray(val)) {
    const items = val
      .slice(0, 8)
      .map((item) => {
        if (
          typeof item === "string" ||
          typeof item === "number" ||
          typeof item === "boolean"
        ) {
          return String(item);
        }
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const picked =
            rec.name ??
            rec.title ??
            rec.email ??
            rec.value ??
            rec.host ??
            rec.exchange ??
            rec.label;
          if (typeof picked === "string" || typeof picked === "number") {
            return String(picked);
          }
        }
        return "";
      })
      .filter(Boolean);
    return items.join(", ");
  }
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const scalar = rec.email ?? rec.name ?? rec.title ?? rec.value ?? rec.text;
    if (typeof scalar === "string" || typeof scalar === "number") {
      return scalar;
    }
    return JSON.stringify(val).slice(0, 500);
  }
  return String(val);
}

/** Validate URL synchronously against private IPs, localhost, credentials, non-HTTP schemes & custom ports. */
export function validateSafeOutboundUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new SearchError("Invalid vendor API URL.");
  }
  if (!["https:", "http:"].includes(url.protocol)) {
    throw new SearchError("Vendor API URLs must use HTTPS or HTTP.");
  }
  if (url.username || url.password || url.port) {
    throw new SearchError(
      "Vendor API URLs must not contain embedded credentials or custom ports.",
    );
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const bare = host.replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".arpa") ||
    (!host.includes(".") && !net.isIP(bare))
  ) {
    throw new SearchError("Private, localhost, or internal hosts are blocked.");
  }
  if (net.isIP(bare) && isPrivateOrReservedIp(bare)) {
    throw new SearchError("Private or reserved IP ranges are blocked.");
  }
  return url;
}

export function redactSecretText(text: string, secrets: string[]): string {
  let out = String(text || "");
  out = out.replace(
    /([?&](?:api_?key|key|apikey|token|access_token|secret|auth|api)=)[^&#\s]+/gi,
    "$1[REDACTED]",
  );
  for (const s of secrets) {
    const clean = (s || "").trim();
    if (clean.length < 4) continue;
    out = out.split(clean).join("[REDACTED]");
    const enc = encodeURIComponent(clean);
    if (enc !== clean) out = out.split(enc).join("[REDACTED]");
  }
  return out;
}

export function redactSafeUrl(
  rawUrl: string,
  secrets: string[],
  extraQueryParams: string[] = [],
): string {
  try {
    const url = new URL(rawUrl);
    const paramSet = new Set([
      "api_key",
      "apikey",
      "key",
      "token",
      "access_token",
      "secret",
      "auth",
      "api",
      ...extraQueryParams.map((p) => p.toLowerCase()),
    ]);
    for (const k of Array.from(url.searchParams.keys())) {
      if (paramSet.has(k.toLowerCase())) {
        url.searchParams.set(k, "REDACTED");
      }
    }
    return redactSecretText(url.href, secrets);
  } catch {
    return redactSecretText(rawUrl, secrets);
  }
}

export function interpolateVendorTemplate(
  template: string,
  vars: Record<string, string>,
  mode: "url" | "json" | "text",
): string {
  return (template || "").replace(
    /\{\{\s*([a-zA-Z0-9_.:-]+)\s*\}\}/g,
    (_, token) => {
      const key = String(token).toLowerCase();
      const raw = vars[key] ?? "";
      if (mode === "url") return encodeURIComponent(raw);
      if (mode === "json") return JSON.stringify(raw).slice(1, -1);
      return raw;
    },
  );
}

export function splitFullName(fullName?: string): {
  firstName: string;
  lastName: string;
} {
  const parts = (fullName || "")
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length < 2) return { firstName: parts[0] || "", lastName: "" };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
}

export function listCustomVendors(): CustomVendorEntry[] {
  const saved = setting<CustomVendorEntry[]>("custom_data_vendors");
  if (!Array.isArray(saved)) return [];
  return saved
    .map((item) => customVendorSchema.safeParse(item))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export function saveCustomVendor(
  input: CustomVendorEntry,
): CustomVendorEntry[] {
  const parsed = customVendorSchema.parse(input);
  validateSafeOutboundUrl(
    interpolateVendorTemplate(
      parsed.urlTemplate,
      {
        domain: "example.com",
        company: "Example",
        website: "https://example.com",
        first_name: "Alex",
        last_name: "Smith",
        full_name: "Alex Smith",
        email: "alex@example.com",
        linkedin_url: "https://www.linkedin.com/in/example",
      },
      "url",
    ),
  );
  const current = listCustomVendors().filter((v) => v.id !== parsed.id);
  const next = [...current, parsed].slice(0, 50);
  saveSetting("custom_data_vendors", next);
  return next;
}

export function deleteCustomVendor(id: string): CustomVendorEntry[] {
  const next = listCustomVendors().filter((v) => v.id !== id);
  saveSetting("custom_data_vendors", next);
  return next;
}

export function getWaterfallConfig(): WaterfallConfig {
  const saved = setting<Partial<WaterfallConfig>>("data_vendor_waterfalls");
  const parsed = waterfallConfigSchema.safeParse({
    emailFinderOrder: saved?.emailFinderOrder ?? [
      ...DEFAULT_EMAIL_FINDER_ORDER,
    ],
    emailVerifierOrder: saved?.emailVerifierOrder ?? [
      ...DEFAULT_EMAIL_VERIFIER_ORDER,
    ],
    enableMxPrecheck: saved?.enableMxPrecheck ?? false,
  });
  return parsed.success
    ? parsed.data
    : {
        emailFinderOrder: [...DEFAULT_EMAIL_FINDER_ORDER],
        emailVerifierOrder: [...DEFAULT_EMAIL_VERIFIER_ORDER],
        enableMxPrecheck: false,
      };
}

export function saveWaterfallConfig(input: WaterfallConfig): WaterfallConfig {
  const clean = waterfallConfigSchema.parse({
    emailFinderOrder: Array.from(new Set(input.emailFinderOrder)).filter((id) =>
      validVendorId(id),
    ),
    emailVerifierOrder: Array.from(new Set(input.emailVerifierOrder)).filter(
      (id) => validVendorId(id),
    ),
    enableMxPrecheck: Boolean(input.enableMxPrecheck),
  });
  saveSetting("data_vendor_waterfalls", clean);
  return clean;
}

export type ResolvedVendorDef = {
  id: string;
  name: string;
  category: (typeof vendorCategories)[number];
  website: string;
  description: string;
  envVar: string;
  estimatedUsdPerCall: number;
  method: "GET" | "POST";
  urlTemplate: string;
  auth: VendorAuthPlacement;
  headers?: Record<string, string>;
  bodyTemplate?: string;
  testUrl?: string;
  testMethod?: "GET" | "POST";
  primaryPath: string;
  fallbackPaths?: string[];
  primaryOutputType: "boolean" | "text" | "number" | "url";
  defaultOutputFields: Array<{
    key: string;
    label: string;
    path: string;
    outputType: "boolean" | "text" | "number" | "url";
  }>;
  isCustom: boolean;
};

export function resolveVendorDefinition(
  vendorId: string,
): ResolvedVendorDef | undefined {
  const builtIn = getCatalogVendor(vendorId);
  if (builtIn) return { ...builtIn, isCustom: false };
  const custom = listCustomVendors().find((v) => v.id === vendorId);
  if (!custom) return undefined;
  return {
    ...custom,
    website: (() => {
      try {
        return new URL(custom.urlTemplate).origin;
      } catch {
        return "";
      }
    })(),
    envVar: "",
    testUrl: undefined,
    testMethod: undefined,
    fallbackPaths: [],
    isCustom: true,
  };
}

export function getVendorsAdminSnapshot() {
  const custom = listCustomVendors().map((v) => ({
    ...v,
    status: vendorKeyStatus(v.id),
    isCustom: true as const,
  }));
  const catalog = VENDOR_CATALOG.map((v) => ({
    ...v,
    status: vendorKeyStatus(v.id, v.envVar),
    isCustom: false as const,
  }));
  const configuredCount =
    catalog.filter(
      (v) => v.status === "encrypted" || v.status === "environment",
    ).length + custom.filter((v) => v.status === "encrypted").length;

  return {
    freeConnectors: FREE_PUBLIC_CONNECTORS,
    catalog,
    customVendors: custom,
    waterfall: getWaterfallConfig(),
    configuredCount,
  };
}

export function buildVendorHttpRequest(params: {
  method: "GET" | "POST";
  urlTemplate: string;
  auth: VendorAuthPlacement;
  apiKey: string;
  headers?: Record<string, string>;
  bodyTemplate?: string;
  vars: Record<string, string>;
}): {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  secrets: string[];
  querySecretParams: string[];
} {
  const secrets = params.apiKey ? [params.apiKey] : [];
  const querySecretParams: string[] = [];
  let urlStr = interpolateVendorTemplate(
    params.urlTemplate,
    params.vars,
    "url",
  );
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  for (const [hk, hv] of Object.entries(params.headers || {})) {
    headers[hk] = interpolateVendorTemplate(hv, params.vars, "text");
  }

  let bodyStr =
    params.method === "POST" && params.bodyTemplate
      ? interpolateVendorTemplate(params.bodyTemplate, params.vars, "json")
      : undefined;

  if (params.apiKey) {
    if (params.auth.placement === "header") {
      headers[params.auth.name] = `${params.auth.prefix || ""}${params.apiKey}`;
    } else if (params.auth.placement === "query") {
      querySecretParams.push(params.auth.name);
      const u = new URL(urlStr);
      u.searchParams.set(params.auth.name, params.apiKey);
      urlStr = u.href;
    } else if (params.auth.placement === "body" && params.method === "POST") {
      const base = bodyStr ? JSON.parse(bodyStr) : {};
      base[params.auth.name] = params.apiKey;
      bodyStr = JSON.stringify(base);
    }
  }

  if (bodyStr && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  validateSafeOutboundUrl(urlStr);

  return {
    url: urlStr,
    method: params.method,
    headers,
    body: bodyStr,
    secrets,
    querySecretParams,
  };
}

export async function testVendorConnection(
  vendorId: string,
  rawApiKey?: string,
  customFetch?: ApiFetchLike,
): Promise<{ ok: boolean; status: string; message: string }> {
  const vendor = resolveVendorDefinition(vendorId);
  if (!vendor) throw new SearchError("Unknown data vendor.");

  const resolvedKey =
    (rawApiKey || "").trim() || vendorKey(vendor.id, vendor.envVar);

  if (vendor.auth.placement !== "none" && !resolvedKey) {
    throw new SearchError("Enter an API key first.");
  }
  if (resolvedKey && !validVendorSecret(resolvedKey)) {
    throw new SearchError("API key format looks invalid.");
  }

  if ((vendor.id === "hunter" || vendor.id === "apollo") && !customFetch) {
    const { testHunterKey, testApolloKey } = await import("./emailWaterfall");
    if (vendor.id === "hunter") await testHunterKey(resolvedKey);
    else await testApolloKey(resolvedKey);
    return {
      ok: true,
      status: vendorKeyStatus(vendor.id, vendor.envVar),
      message: `${vendor.name} key verified.`,
    };
  }

  const req = buildVendorHttpRequest({
    method: vendor.testUrl ? vendor.testMethod || "GET" : vendor.method,
    urlTemplate: vendor.testUrl || vendor.urlTemplate,
    auth: vendor.auth,
    apiKey: resolvedKey,
    headers: vendor.headers,
    bodyTemplate: vendor.testUrl ? undefined : vendor.bodyTemplate,
    vars: {
      domain: "example.com",
      company: "Example",
      website: "https://example.com",
      first_name: "Alex",
      last_name: "Smith",
      full_name: "Alex Smith",
      email: "alex@example.com",
      linkedin_url: "https://www.linkedin.com/in/example",
    },
  });

  const fetcher: ApiFetchLike =
    customFetch ??
    ((u, opts) =>
      publicFetch(u, {
        method: opts?.method,
        headers: opts?.headers,
        body: opts?.body,
        redirect: "manual",
        signal: opts?.signal,
      }));

  const res = await fetcher(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw new SearchError(
      `${vendor.name} could not be reached. Check network connectivity.`,
    );
  });

  if (res.status === 401 || res.status === 403) {
    throw new SearchError(`${vendor.name} rejected the API key.`);
  }
  if (res.status === 429) {
    throw new SearchError(`${vendor.name} credits or rate limit reached.`);
  }
  if (res.status >= 500) {
    throw new SearchError(
      `${vendor.name} service returned HTTP ${res.status}.`,
    );
  }

  return {
    ok: true,
    status: vendorKeyStatus(vendor.id, vendor.envVar),
    message: `${vendor.name} responded cleanly (HTTP ${res.status}).`,
  };
}

function slugifyCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 40);
}

/** Layer 1 ($0): Execute a native public-web / DNS / ATS / GitHub / HN connector. */
export async function runFreePublicConnector(params: {
  connectorId: FreeConnectorId;
  company: string;
  domain: string;
  website: string;
  roleHint?: string;
  cachedHtml?: string;
  outputFields: Array<{
    key: string;
    label: string;
    outputType: "boolean" | "text" | "number" | "url";
  }>;
  dnsLookup?: DnsLookupLike;
  apiFetch?: ApiFetchLike;
}): Promise<{
  value: string | number | boolean | null;
  displayValue: string;
  fields: Record<string, string | number | boolean | null>;
  confidence: "High" | "Medium" | "Low" | "None";
  citations: Array<{ url: string; title: string; quote: string }>;
  trace: Array<{
    step: string;
    tool: string;
    detail: string;
    durationMs: number;
  }>;
}> {
  const start = Date.now();
  const citations: Array<{ url: string; title: string; quote: string }> = [];
  const trace: Array<{
    step: string;
    tool: string;
    detail: string;
    durationMs: number;
  }> = [];
  const fetcher: ApiFetchLike =
    params.apiFetch ??
    ((u, opts) =>
      publicFetch(u, {
        method: opts?.method || "GET",
        headers: opts?.headers,
        signal: opts?.signal,
      }));

  if (params.connectorId === "free_dns_deliverability") {
    const dnsMod = params.dnsLookup ?? dnsPromises;
    const [mxSettled, txtSettled, dmarcSettled] = await Promise.allSettled([
      dnsMod.resolveMx(params.domain),
      dnsMod.resolveTxt(params.domain),
      dnsMod.resolveTxt(`_dmarc.${params.domain}`),
    ]);

    const mxHosts =
      mxSettled.status === "fulfilled"
        ? mxSettled.value
            .slice()
            .sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10))
            .map((m) => m.exchange.toLowerCase())
        : [];
    const txtStrings =
      txtSettled.status === "fulfilled"
        ? txtSettled.value.map((chunks) => chunks.join(""))
        : [];
    const dmarcStrings =
      dmarcSettled.status === "fulfilled"
        ? dmarcSettled.value.map((chunks) => chunks.join(""))
        : [];

    const hasMx = mxHosts.length > 0;
    const mailProvider = identifyMxProvider(mxHosts);
    const hasSpf = txtStrings.some((t) => /v=spf1\b/i.test(t));
    const hasDmarc = dmarcStrings.some((t) => /v=DMARC1\b/i.test(t));
    const authSummary =
      hasSpf && hasDmarc
        ? "SPF + DMARC configured"
        : hasSpf
          ? "SPF only (no DMARC)"
          : hasDmarc
            ? "DMARC only (no SPF)"
            : "No SPF or DMARC found";

    const dnsStack = fingerprintDnsStack(mxHosts, [
      ...txtStrings,
      ...dmarcStrings,
    ]);
    const martech = detectMartechFromHtml(params.cachedHtml || "");
    const htmlStack = [
      ...(martech?.crmAndMap || []),
      ...(martech?.analytics || []),
      ...(martech?.hostingCdn || []),
      ...(martech?.cmsAndFramework || []),
      ...(martech?.abmAndIntent || []),
    ];
    const combinedStack = Array.from(new Set([...dnsStack, ...htmlStack]));
    const summary = `${mailProvider} (${hasMx ? "MX ready" : "No MX"} · ${authSummary})`;

    if (params.website) {
      citations.push({
        url: params.website,
        title: `${params.company} DNS & Stack Audit`,
        quote: `${summary}; stack: ${combinedStack.slice(0, 6).join(", ") || "none detected"}`,
      });
    }
    trace.push({
      step: "DNS & Stack Check ($0)",
      tool: "free_dns_deliverability",
      detail: `${mxHosts.length} MX, ${txtStrings.length} TXT, ${combinedStack.length} stack signals`,
      durationMs: Date.now() - start,
    });

    return {
      value: summary,
      displayValue: summary,
      fields: {
        has_mx: hasMx,
        mail_provider: mailProvider,
        spf_dmarc_status: authSummary,
        detected_stack: combinedStack.slice(0, 10).join(", "),
      },
      confidence: hasMx ? "High" : "Medium",
      citations,
      trace,
    };
  }

  if (params.connectorId === "free_ats_jobs") {
    const html = params.cachedHtml || "";
    const slugSet = new Set<string>();
    const ghMatch = html.match(/boards\.greenhouse\.io\/([a-z0-9_-]+)/i);
    if (ghMatch?.[1]) slugSet.add(ghMatch[1].toLowerCase());
    const leverMatch = html.match(/jobs\.lever\.co\/([a-z0-9_-]+)/i);
    if (leverMatch?.[1]) slugSet.add(leverMatch[1].toLowerCase());

    const domSlug = params.domain
      .split(".")[0]
      ?.replace(/[^a-z0-9-]/gi, "")
      .toLowerCase();
    const compSlug = slugifyCompany(params.company);
    if (domSlug && domSlug.length >= 2) slugSet.add(domSlug);
    if (compSlug && compSlug.length >= 2) slugSet.add(compSlug);

    let atsProvider = "None detected";
    let careersUrl = "";
    let totalJobs = 0;
    const jobTitles: string[] = [];

    for (const slug of Array.from(slugSet).slice(0, 3)) {
      const ghUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`;
      const ghRes = await fetcher(ghUrl, {
        signal: AbortSignal.timeout(4500),
      }).catch(() => null);
      if (ghRes?.ok) {
        const json = (await ghRes
          .text()
          .then((t) => JSON.parse(t))
          .catch(() => null)) as {
          jobs?: Array<{ title?: string; absolute_url?: string }>;
        } | null;
        if (Array.isArray(json?.jobs) && json.jobs.length > 0) {
          atsProvider = "Greenhouse";
          totalJobs = json.jobs.length;
          careersUrl = `https://boards.greenhouse.io/${slug}`;
          for (const j of json.jobs.slice(0, 12)) {
            if (j.title) jobTitles.push(j.title);
          }
          citations.push({
            url: careersUrl,
            title: `${params.company} Greenhouse Job Board`,
            quote: `${totalJobs} open roles including ${jobTitles.slice(0, 3).join(", ")}`,
          });
          break;
        }
      }

      const leverUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
      const leverRes = await fetcher(leverUrl, {
        signal: AbortSignal.timeout(4500),
      }).catch(() => null);
      if (leverRes?.ok) {
        const arr = (await leverRes
          .text()
          .then((t) => JSON.parse(t))
          .catch(() => null)) as Array<{
          text?: string;
          hostedUrl?: string;
        }> | null;
        if (Array.isArray(arr) && arr.length > 0) {
          atsProvider = "Lever";
          totalJobs = arr.length;
          careersUrl = `https://jobs.lever.co/${slug}`;
          for (const j of arr.slice(0, 12)) {
            if (j.text) jobTitles.push(j.text);
          }
          citations.push({
            url: careersUrl,
            title: `${params.company} Lever Job Board`,
            quote: `${totalJobs} open roles including ${jobTitles.slice(0, 3).join(", ")}`,
          });
          break;
        }
      }
    }

    const roleFilterRx = new RegExp(
      (
        params.roleHint ||
        "engineer|test|hardware|embedded|robotics|manufacturing|product|design"
      )
        .split(/[,/|·\s]+/)
        .filter((w) => w.length >= 3)
        .slice(0, 8)
        .join("|") || "engineer",
      "i",
    );
    const matching = jobTitles.filter((t) => roleFilterRx.test(t));
    const displayRoles = (matching.length > 0 ? matching : jobTitles)
      .slice(0, 4)
      .join(", ");

    trace.push({
      step: "ATS Job Board Probe ($0)",
      tool: "free_ats_jobs",
      detail: `${atsProvider}: ${totalJobs} open jobs found`,
      durationMs: Date.now() - start,
    });

    return {
      value: totalJobs,
      displayValue:
        totalJobs > 0
          ? `${totalJobs} open role(s) on ${atsProvider}${displayRoles ? `: ${displayRoles}` : ""}`
          : "0 public Greenhouse/Lever roles found",
      fields: {
        ats_provider: atsProvider,
        matching_roles: displayRoles || "None",
        careers_url: careersUrl,
      },
      confidence: totalJobs > 0 ? "High" : "Low",
      citations,
      trace,
    };
  }

  // free_public_signals: GitHub org + Hacker News Algolia
  let githubOrgUrl = "";
  let publicRepos = 0;
  const ghSearchUrl = `https://api.github.com/search/users?q=${encodeURIComponent(params.company)}+type:org&per_page=1`;
  const ghSearchRes = await fetcher(ghSearchUrl, {
    headers: { "User-Agent": "Marvoz-AI-Research" },
    signal: AbortSignal.timeout(4500),
  }).catch(() => null);
  if (ghSearchRes?.ok) {
    const json = (await ghSearchRes
      .text()
      .then((t) => JSON.parse(t))
      .catch(() => null)) as {
      items?: Array<{ login?: string; html_url?: string }>;
    } | null;
    const top = json?.items?.[0];
    if (top?.login && top.html_url) {
      githubOrgUrl = top.html_url;
      const orgDetail = await fetcher(
        `https://api.github.com/users/${encodeURIComponent(top.login)}`,
        {
          headers: { "User-Agent": "Marvoz-AI-Research" },
          signal: AbortSignal.timeout(4500),
        },
      ).catch(() => null);
      if (orgDetail?.ok) {
        const od = (await orgDetail
          .text()
          .then((t) => JSON.parse(t))
          .catch(() => null)) as {
          public_repos?: number;
        } | null;
        publicRepos = Number(od?.public_repos || 0);
      }
      citations.push({
        url: githubOrgUrl,
        title: `GitHub Organization (${top.login})`,
        quote: `${publicRepos} public repositories`,
      });
    }
  }

  const hnHits: string[] = [];
  const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`"${params.company}"`)}&tags=story&hitsPerPage=3`;
  const hnRes = await fetcher(hnUrl, {
    signal: AbortSignal.timeout(4500),
  }).catch(() => null);
  if (hnRes?.ok) {
    const json = (await hnRes
      .text()
      .then((t) => JSON.parse(t))
      .catch(() => null)) as {
      hits?: Array<{ title?: string; url?: string; objectID?: string }>;
    } | null;
    for (const h of json?.hits || []) {
      if (h.title) {
        hnHits.push(h.title);
        const link =
          h.url ||
          (h.objectID
            ? `https://news.ycombinator.com/item?id=${h.objectID}`
            : "");
        if (link && citations.length < 4) {
          citations.push({
            url: link,
            title: h.title.slice(0, 160),
            quote: h.title,
          });
        }
      }
    }
  }

  const summaryParts = [
    githubOrgUrl ? `GitHub (${publicRepos} repos)` : "No GitHub org",
    hnHits.length ? `${hnHits.length} HN mention(s)` : "0 HN stories",
  ];
  trace.push({
    step: "Public Signals Lookup ($0)",
    tool: "free_public_signals",
    detail: summaryParts.join(" · "),
    durationMs: Date.now() - start,
  });

  return {
    value: summaryParts.join(" · "),
    displayValue: summaryParts.join(" · "),
    fields: {
      github_org_url: githubOrgUrl,
      public_repos: publicRepos,
      community_mentions: hnHits.slice(0, 2).join(" | "),
    },
    confidence: citations.length > 0 ? "Medium" : "Low",
    citations,
    trace,
  };
}

/** Layer 2/3: Execute any of the 78+ catalog vendors, custom vendors, or inline HTTP endpoints cleanly. */
export async function runVendorOrHttpColumn(params: {
  vendorId?: string;
  httpConfig?: {
    method: "GET" | "POST";
    urlTemplate: string;
    headersJson?: string;
    bodyTemplate?: string;
    primaryPath?: string;
    secretVendorId?: string;
  } | null;
  outputFields: Array<{
    key: string;
    label: string;
    path?: string;
    outputType: "boolean" | "text" | "number" | "url";
  }>;
  vars: Record<string, string>;
  apiFetch?: ApiFetchLike;
}): Promise<{
  status: "done" | "skipped" | "error";
  value: string | number | boolean | null;
  displayValue: string;
  fields: Record<string, string | number | boolean | null>;
  confidence: "High" | "Medium" | "Low" | "None";
  citations: Array<{ url: string; title: string; quote: string }>;
  trace: Array<{
    step: string;
    tool: string;
    detail: string;
    durationMs: number;
  }>;
  costUsd: number;
  modelUsed: string;
  error?: string;
}> {
  const start = Date.now();
  const vendor = params.vendorId
    ? resolveVendorDefinition(params.vendorId)
    : undefined;

  if (params.vendorId && !vendor && !params.httpConfig) {
    return {
      status: "error",
      value: null,
      displayValue: "Unknown vendor",
      fields: {},
      confidence: "None",
      citations: [],
      trace: [
        {
          step: "Vendor Lookup",
          tool: params.vendorId,
          detail: `Unknown vendor ID "${params.vendorId}"`,
          durationMs: 0,
        },
      ],
      costUsd: 0,
      modelUsed: params.vendorId,
      error: `Vendor "${params.vendorId}" was not found.`,
    };
  }

  let method: "GET" | "POST" = "GET";
  let urlTemplate = "";
  let auth: VendorAuthPlacement = { placement: "none" };
  let headers: Record<string, string> = {};
  let bodyTemplate: string | undefined;
  let primaryPath = "";
  let fallbackPaths: string[] = [];
  let apiKey = "";
  let toolName = vendor?.name || "Custom HTTP API";
  let costEstimate = vendor?.estimatedUsdPerCall ?? 0;

  if (vendor) {
    method = vendor.method;
    urlTemplate = vendor.urlTemplate;
    auth = vendor.auth;
    headers = { ...(vendor.headers || {}) };
    bodyTemplate = vendor.bodyTemplate;
    primaryPath = vendor.primaryPath;
    fallbackPaths = vendor.fallbackPaths || [];
    apiKey = vendorKey(vendor.id, vendor.envVar);
    if (auth.placement !== "none" && !apiKey) {
      return {
        status: "skipped",
        value: null,
        displayValue: `Skipped (configure ${vendor.name} key in Data Vendors)`,
        fields: {},
        confidence: "None",
        citations: [],
        trace: [
          {
            step: "Vendor Key Check",
            tool: vendor.id,
            detail: `${vendor.name} API key not configured ($0 skipped)`,
            durationMs: 0,
          },
        ],
        costUsd: 0,
        modelUsed: vendor.id,
      };
    }
  } else if (params.httpConfig) {
    method = params.httpConfig.method;
    urlTemplate = params.httpConfig.urlTemplate;
    bodyTemplate = params.httpConfig.bodyTemplate || undefined;
    primaryPath = params.httpConfig.primaryPath || "";
    toolName = "custom_http";
    if (params.httpConfig.headersJson?.trim()) {
      try {
        const parsedHeaders = JSON.parse(params.httpConfig.headersJson);
        if (parsedHeaders && typeof parsedHeaders === "object") {
          for (const [hk, hv] of Object.entries(
            parsedHeaders as Record<string, unknown>,
          )) {
            if (typeof hv === "string") headers[hk] = hv;
          }
        }
      } catch {
        throw new SearchError("Custom HTTP headers must be valid JSON.");
      }
    }
    if (params.httpConfig.secretVendorId?.trim()) {
      const svId = params.httpConfig.secretVendorId.trim();
      apiKey = vendorKey(svId);
      if (!apiKey) {
        return {
          status: "skipped",
          value: null,
          displayValue: `Skipped (missing key for ${svId})`,
          fields: {},
          confidence: "None",
          citations: [],
          trace: [
            {
              step: "Custom Secret Check",
              tool: svId,
              detail: `No stored secret found for ${svId}`,
              durationMs: 0,
            },
          ],
          costUsd: 0,
          modelUsed: svId,
        };
      }
    }
  }

  const varsWithSecret = {
    ...params.vars,
    ...(apiKey ? { secret: apiKey } : {}),
  };
  const built = buildVendorHttpRequest({
    method,
    urlTemplate,
    auth,
    apiKey,
    headers,
    bodyTemplate,
    vars: varsWithSecret,
  });
  const safeUrl = redactSafeUrl(
    built.url,
    built.secrets,
    built.querySecretParams,
  );

  const fetcher: ApiFetchLike =
    params.apiFetch ??
    ((u, opts) =>
      publicFetch(u, {
        method: opts?.method,
        headers: opts?.headers,
        body: opts?.body,
        redirect: "manual",
        signal: opts?.signal,
      }));

  const execCall = () =>
    fetcher(built.url, {
      method: built.method,
      headers: built.headers,
      body: built.body,
      signal: AbortSignal.timeout(10000),
    });

  const res = params.apiFetch
    ? await execCall()
    : await metered("vendors", `${toolName}|${safeUrl}`, execCall);

  const rawBody = await res.text().catch(() => "");
  if (!res.ok) {
    const cleanErr = redactSecretText(
      `HTTP ${res.status}: ${rawBody.slice(0, 180)}`,
      built.secrets,
    );
    return {
      status: "error",
      value: null,
      displayValue: `Error (${res.status})`,
      fields: {},
      confidence: "None",
      citations: [],
      trace: [
        {
          step: `${toolName} Request Failed`,
          tool: params.vendorId || "http_api",
          detail: `${safeUrl} -> ${cleanErr}`,
          durationMs: Date.now() - start,
        },
      ],
      costUsd: 0,
      modelUsed: params.vendorId || "custom_http",
      error: cleanErr,
    };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    payload = { rawText: rawBody.slice(0, 2000) };
  }

  let primaryRaw = primaryPath
    ? extractByDotPath(payload, primaryPath)
    : undefined;
  if (primaryRaw === undefined) {
    for (const fp of fallbackPaths) {
      primaryRaw = extractByDotPath(payload, fp);
      if (primaryRaw !== undefined) break;
    }
  }
  const primaryFormatted = formatExtractedVendorValue(primaryRaw);
  const fields: Record<string, string | number | boolean | null> = {};
  for (const f of params.outputFields) {
    const rawVal = extractByDotPath(payload, f.path || f.key);
    const fmt = formatExtractedVendorValue(rawVal);
    fields[f.key] =
      fmt === null || fmt === undefined
        ? null
        : f.outputType === "number"
          ? typeof fmt === "number"
            ? fmt
            : Number.isFinite(Number(fmt))
              ? Number(fmt)
              : null
          : f.outputType === "boolean"
            ? Boolean(fmt)
            : String(fmt).slice(0, 400);
  }

  const displayStr =
    primaryFormatted === null || primaryFormatted === undefined
      ? ""
      : redactSecretText(String(primaryFormatted), built.secrets);

  return {
    status: "done",
    value:
      typeof primaryFormatted === "string"
        ? displayStr
        : (primaryFormatted as number | boolean | null),
    displayValue: displayStr || "No matching field returned",
    fields,
    confidence: displayStr ? "High" : "Low",
    citations: [
      {
        url: safeUrl,
        title: `${toolName} API`,
        quote: displayStr.slice(0, 240) || "Completed API response",
      },
    ],
    trace: [
      {
        step: `${toolName} API Enrichment`,
        tool: params.vendorId || "custom_http",
        detail: `${built.method} ${safeUrl} -> ${displayStr ? "matched" : "empty"}`,
        durationMs: Date.now() - start,
      },
    ],
    costUsd: costEstimate,
    modelUsed: params.vendorId || "custom_http",
  };
}
