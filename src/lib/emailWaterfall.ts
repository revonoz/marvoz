import dnsPromises from "node:dns/promises";
import { fetch as undiciFetch } from "undici";
import {
  buildVendorHttpRequest,
  extractByDotPath,
  formatExtractedVendorValue,
  getWaterfallConfig,
  resolveVendorDefinition,
  splitFullName,
} from "./dataVendors";
import { metered } from "./sales/meter";
import { providerKey, vendorKey } from "./vault";
import { SearchError } from "./webSearch";

export interface EmailWaterfallResult {
  email: string;
  status: "verified" | "likely" | "not_found" | "unconfigured";
  provider: string;
  note: string;
}

type FetchLike = typeof undiciFetch;

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function testHunterKey(
  key: string,
  customFetch: FetchLike = undiciFetch,
) {
  const url = new URL("https://api.hunter.io/v2/account");
  url.searchParams.set("api_key", key);
  const res = await customFetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw new SearchError("Hunter.io could not be reached. Try again shortly.");
  });
  const data = (await res.json().catch(() => null)) as {
    data?: unknown;
  } | null;
  if (res.status === 401 || res.status === 403)
    throw new SearchError("Hunter.io rejected the key. Check your account.");
  if (res.status === 429)
    throw new SearchError("Check Hunter.io credits and rate limits.");
  if (!res.ok || !data?.data)
    throw new SearchError("Hunter.io could not validate that key.");
}

export async function testApolloKey(
  key: string,
  customFetch: FetchLike = undiciFetch,
) {
  const res = await customFetch("https://api.apollo.io/api/v1/auth/health", {
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw new SearchError("Apollo.io could not be reached. Try again shortly.");
  });
  const data = (await res.json().catch(() => null)) as {
    is_logged_in?: boolean;
    healthy?: boolean;
  } | null;
  if (res.status === 401 || res.status === 403)
    throw new SearchError("Apollo.io rejected the key. Check API permissions.");
  if (res.status === 429)
    throw new SearchError("Check Apollo.io credits and rate limits.");
  if (!res.ok || (data && data.is_logged_in === false))
    throw new SearchError("Apollo.io did not confirm an active API key.");
}

async function queryHunter(
  key: string,
  domain: string,
  fullName?: string,
  customFetch: FetchLike = undiciFetch,
): Promise<EmailWaterfallResult | null> {
  const { firstName, lastName } = splitFullName(fullName);
  return metered("hunter", `${domain}|${firstName}|${lastName}`, async () => {
    const url = new URL(
      firstName && lastName
        ? "https://api.hunter.io/v2/email-finder"
        : "https://api.hunter.io/v2/domain-search",
    );
    url.searchParams.set("domain", domain);
    url.searchParams.set("api_key", key);
    if (firstName && lastName) {
      url.searchParams.set("first_name", firstName);
      url.searchParams.set("last_name", lastName);
    } else {
      url.searchParams.set("limit", "5");
    }

    const res = await customFetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!res?.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      data?: {
        email?: string;
        score?: number;
        verification?: { status?: string };
        emails?: Array<{
          value?: string;
          confidence?: number;
          verification?: { status?: string };
        }>;
      };
    } | null;
    const d = json?.data;
    if (!d) return null;

    const email =
      (typeof d.email === "string" && d.email.trim()) ||
      (Array.isArray(d.emails) &&
        typeof d.emails[0]?.value === "string" &&
        d.emails[0].value.trim()) ||
      "";
    if (!email) return null;

    const verificationStatus =
      d.verification?.status || d.emails?.[0]?.verification?.status || "";
    const score = d.score ?? d.emails?.[0]?.confidence ?? 0;
    const status =
      verificationStatus === "valid" || score >= 80 ? "verified" : "likely";
    return {
      email: email.toLowerCase(),
      status,
      provider: "hunter",
      note: `Resolved via Hunter.io (${verificationStatus || `confidence ${score}%`})`,
    };
  });
}

async function queryApollo(
  key: string,
  domain: string,
  fullName?: string,
  roleHint?: string,
  customFetch: FetchLike = undiciFetch,
): Promise<EmailWaterfallResult | null> {
  const { firstName, lastName } = splitFullName(fullName);
  return metered("apollo", `${domain}|${firstName}|${lastName}`, async () => {
    const endpoint =
      firstName && lastName
        ? "https://api.apollo.io/api/v1/people/match"
        : "https://api.apollo.io/api/v1/mixed_people/search";
    const payload =
      firstName && lastName
        ? {
            first_name: firstName,
            last_name: lastName,
            domain,
            reveal_personal_emails: false,
          }
        : {
            q_organization_domains: domain,
            person_titles: roleHint
              ? roleHint
                  .split(/[,/|]+/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 5)
              : undefined,
            per_page: 3,
          };

    const res = await customFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      redirect: "error",
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!res?.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      person?: { email?: string; email_status?: string };
      people?: Array<{ email?: string; email_status?: string }>;
    } | null;
    const person = json?.person || json?.people?.find((p) => p?.email);
    const email = typeof person?.email === "string" ? person.email.trim() : "";
    if (!email || /email_not_unlocked/i.test(email)) return null;

    const status =
      person?.email_status?.toLowerCase() === "verified"
        ? "verified"
        : "likely";
    return {
      email: email.toLowerCase(),
      status,
      provider: "apollo",
      note: `Resolved via Apollo.io (${person?.email_status || "matched"})`,
    };
  });
}

async function queryCatalogFinder(
  vendorId: string,
  key: string,
  domain: string,
  fullName?: string,
  customFetch: FetchLike = undiciFetch,
): Promise<EmailWaterfallResult | null> {
  const vendor = resolveVendorDefinition(vendorId);
  if (!vendor || vendor.category !== "email_finder") return null;
  const { firstName, lastName } = splitFullName(fullName);
  const full = fullName?.trim() || `${firstName} ${lastName}`.trim();

  return metered(
    "vendors",
    `finder:${vendorId}|${domain}|${firstName}|${lastName}`,
    async () => {
      const req = buildVendorHttpRequest({
        method: vendor.method,
        urlTemplate: vendor.urlTemplate,
        auth: vendor.auth,
        apiKey: key,
        headers: vendor.headers,
        bodyTemplate: vendor.bodyTemplate,
        vars: {
          domain,
          company: domain,
          first_name: firstName,
          last_name: lastName,
          full_name: full,
          website: `https://${domain}`,
        },
      });
      const res = await customFetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (!res?.ok) return null;
      const json = await res.json().catch(() => null);
      if (!json) return null;

      let rawVal = extractByDotPath(json, vendor.primaryPath);
      if (rawVal === undefined && vendor.fallbackPaths?.length) {
        for (const fp of vendor.fallbackPaths) {
          rawVal = extractByDotPath(json, fp);
          if (rawVal !== undefined) break;
        }
      }
      const formatted = formatExtractedVendorValue(rawVal);
      const email =
        typeof formatted === "string" ? formatted.trim().toLowerCase() : "";
      if (!EMAIL_RX.test(email)) return null;

      return {
        email,
        status: "likely",
        provider: vendor.id,
        note: `Resolved via ${vendor.name}`,
      };
    },
  );
}

async function verifyEmailWithCatalogVendor(
  email: string,
  verifierIds: string[],
  customFetch: FetchLike = undiciFetch,
): Promise<{ verdict: "valid" | "invalid" | "unknown"; label: string }> {
  for (const vid of verifierIds) {
    const v = resolveVendorDefinition(vid);
    if (!v || v.category !== "email_verifier") continue;
    const key = vendorKey(v.id, v.envVar);
    if (!key) continue;

    const result = await metered(
      "vendors",
      `verify:${v.id}|${email}`,
      async () => {
        const req = buildVendorHttpRequest({
          method: v.method,
          urlTemplate: v.urlTemplate,
          auth: v.auth,
          apiKey: key,
          headers: v.headers,
          bodyTemplate: v.bodyTemplate,
          vars: { email },
        });
        const res = await customFetch(req.url, {
          method: req.method,
          headers: req.headers,
          body: req.body,
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        }).catch(() => null);
        if (!res?.ok) return null;
        const json = await res.json().catch(() => null);
        if (!json) return null;
        const raw = extractByDotPath(json, v.primaryPath);
        const text = String(formatExtractedVendorValue(raw) ?? "")
          .trim()
          .toLowerCase();
        if (!text) return null;
        return text;
      },
    ).catch(() => null);

    if (!result) continue;
    if (
      /^(invalid|undeliverable|bad|disposable|bounce|do_not_mail|risky)$/i.test(
        result,
      )
    ) {
      return { verdict: "invalid", label: v.name };
    }
    if (/^(valid|deliverable|ok|safe|verified)$/i.test(result)) {
      return { verdict: "valid", label: v.name };
    }
    return { verdict: "unknown", label: v.name };
  }
  return { verdict: "unknown", label: "" };
}

/**
 * Run configurable multi-vendor email finder waterfall (Hunter, Apollo, Prospeo, Findymail, LeadMagic, etc.)
 * followed by optional SMTP verification (ZeroBounce, MillionVerifier, NeverBounce, etc.) — skips at $0 if unconfigured.
 */
export async function runEmailWaterfall(
  input: { domain: string; fullName?: string; roleHint?: string },
  customFetch: FetchLike = undiciFetch,
): Promise<EmailWaterfallResult> {
  const domain = input.domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  const waterfall = getWaterfallConfig();

  const configuredFinders: Array<{ id: string; key: string }> = [];
  for (const id of waterfall.emailFinderOrder) {
    const def = resolveVendorDefinition(id);
    const key =
      id === "hunter" || id === "apollo"
        ? providerKey(id) || vendorKey(id, def?.envVar)
        : vendorKey(id, def?.envVar);
    if (key) configuredFinders.push({ id, key });
  }

  if (configuredFinders.length === 0) {
    return {
      email: "",
      status: "unconfigured",
      provider: "none",
      note: "Skipped (configure any Email Finder in AI & API settings or Data Vendors to enrich work emails).",
    };
  }

  if (waterfall.enableMxPrecheck) {
    const mx = await dnsPromises.resolveMx(domain).catch(() => []);
    if (!mx.length) {
      return {
        email: "",
        status: "not_found",
        provider: "none",
        note: `Skipped paid lookup ($0): no MX records found for ${domain}.`,
      };
    }
  }

  const configuredVerifiers = waterfall.emailVerifierOrder.filter((id) => {
    const def = resolveVendorDefinition(id);
    return Boolean(def && vendorKey(def.id, def.envVar));
  });

  for (const finder of configuredFinders) {
    let found: EmailWaterfallResult | null = null;
    if (finder.id === "hunter") {
      found = await queryHunter(
        finder.key,
        domain,
        input.fullName,
        customFetch,
      ).catch(() => null);
    } else if (finder.id === "apollo") {
      found = await queryApollo(
        finder.key,
        domain,
        input.fullName,
        input.roleHint,
        customFetch,
      ).catch(() => null);
    } else {
      found = await queryCatalogFinder(
        finder.id,
        finder.key,
        domain,
        input.fullName,
        customFetch,
      ).catch(() => null);
    }

    if (!found?.email) continue;

    if (configuredVerifiers.length > 0) {
      const check = await verifyEmailWithCatalogVendor(
        found.email,
        configuredVerifiers,
        customFetch,
      ).catch(() => ({ verdict: "unknown" as const, label: "" }));

      if (check.verdict === "invalid") {
        // Rejected by SMTP verifier — continue waterfall to next provider
        continue;
      }
      if (check.verdict === "valid") {
        return {
          ...found,
          status: "verified",
          note: `${found.note} · verified by ${check.label}`,
        };
      }
    }

    return found;
  }

  return {
    email: "",
    status: "not_found",
    provider: configuredFinders[0].id,
    note: "No verified corporate email returned by configured waterfall providers.",
  };
}
