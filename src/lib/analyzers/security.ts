import { publicFetch, publicAddress } from "../publicWeb";
import dns from "dns/promises";
import tls from "tls";
import type { ResolvedTarget, SecurityHeaderCheck, SecurityResult } from "../types";

const SECURITY_HEADERS: Array<{
  name: string;
  headerKey: string;
  recommended: string;
  severity: "high" | "medium" | "low";
}> = [
  {
    name: "Strict-Transport-Security (HSTS)",
    headerKey: "strict-transport-security",
    recommended: "max-age=31536000; includeSubDomains; preload",
    severity: "high",
  },
  {
    name: "Content-Security-Policy (CSP)",
    headerKey: "content-security-policy",
    recommended: "default-src 'self'; frame-ancestors 'none';",
    severity: "high",
  },
  {
    name: "X-Frame-Options",
    headerKey: "x-frame-options",
    recommended: "DENY or SAMEORIGIN",
    severity: "medium",
  },
  {
    name: "X-Content-Type-Options",
    headerKey: "x-content-type-options",
    recommended: "nosniff",
    severity: "medium",
  },
  {
    name: "Referrer-Policy",
    headerKey: "referrer-policy",
    recommended: "strict-origin-when-cross-origin",
    severity: "low",
  },
  {
    name: "Permissions-Policy",
    headerKey: "permissions-policy",
    recommended: "camera=(), microphone=(), geolocation=()",
    severity: "low",
  },
];

async function checkTlsCert(hostname: string): Promise<SecurityResult["tls"]> {
  const ip = await publicAddress(hostname);
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: ip.address,
        port: 443,
        servername: hostname,
        timeout: 6000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const authorized = socket.authorized;
          const protocol = socket.getProtocol() || "unknown";
          const validTo = cert?.valid_to || "";
          const issuerObj = cert?.issuer as Record<string, string> | undefined;
          const issuer = issuerObj?.O || issuerObj?.CN || "Unknown Issuer";
          const daysRemaining = validTo
            ? Math.floor((new Date(validTo).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          socket.end();
          resolve({
            valid: Boolean(authorized && (daysRemaining === null || daysRemaining > 0)),
            issuer,
            validTo,
            daysRemaining,
            protocol,
          });
        } catch (err) {
          socket.end();
          resolve({
            valid: false,
            issuer: "",
            validTo: "",
            daysRemaining: null,
            protocol: "",
            error: err instanceof Error ? err.message : "TLS inspection failed",
          });
        }
      },
    );

    socket.on("timeout", () => {
      socket.destroy();
      resolve({
        valid: false,
        issuer: "",
        validTo: "",
        daysRemaining: null,
        protocol: "",
        error: "TLS connection timed out",
      });
    });

    socket.on("error", (err) => {
      socket.destroy();
      resolve({
        valid: false,
        issuer: "",
        validTo: "",
        daysRemaining: null,
        protocol: "",
        error: err.message,
      });
    });
  });
}

async function checkHttpToHttpsRedirect(hostname: string): Promise<boolean> {
  try {
    const res = await publicFetch(`http://${hostname}`, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
    });
    const loc = res.headers.get("location") || "";
    return res.status >= 300 && res.status < 400 && loc.toLowerCase().startsWith("https://");
  } catch {
    return false;
  }
}

function identifyMxProvider(records: string[]): string {
  const joined = records.join(" ").toLowerCase();
  if (!joined) return "None detected";
  if (joined.includes("google") || joined.includes("aspmx.l.google")) return "Google Workspace";
  if (joined.includes("outlook.com") || joined.includes("protection.outlook")) return "Microsoft 365";
  if (joined.includes("pphosted.com") || joined.includes("proofpoint")) return "Proofpoint";
  if (joined.includes("mimecast")) return "Mimecast";
  if (joined.includes("zoho")) return "Zoho Mail";
  if (joined.includes("protonmail")) return "Proton Mail";
  if (joined.includes("fastmail")) return "Fastmail";
  return "Custom / Other";
}

const DNS_STACK_RULES: Array<{ label: string; regex: RegExp }> = [
  // Email & workspace
  { label: "Google Workspace", regex: /google-site-verification|aspmx\.l\.google|_spf\.google\.com/i },
  { label: "Microsoft 365", regex: /\bms=ms\d+|outlook\.com|protection\.outlook/i },
  { label: "Zoho Mail", regex: /zoho-verification|zoho\.(com|in|eu)/i },
  { label: "Proton Mail", regex: /protonmail-verification|protonmail/i },
  { label: "Mimecast", regex: /mimecast/i },
  { label: "Proofpoint", regex: /pphosted\.com|proofpoint/i },
  // CRM / Marketing / Outbound mailers
  { label: "HubSpot", regex: /hubspot|hs-domain-verification|hubspotemail/i },
  { label: "Salesforce", regex: /salesforce|exacttarget|_spf\.salesforce/i },
  { label: "Pardot", regex: /pardot/i },
  { label: "SendGrid", regex: /sendgrid\.net|sendgrid/i },
  { label: "Mailgun", regex: /mailgun\.org|mailgun/i },
  { label: "Postmark", regex: /postmarkapp\.com|mtasv\.net/i },
  { label: "Mailchimp", regex: /mcsv\.net|mandrillapp\.com|mailchimp/i },
  { label: "Klaviyo", regex: /klaviyo/i },
  { label: "Brevo", regex: /sendinblue|brevo/i },
  { label: "Amazon SES", regex: /amazonses\.com/i },
  // Productivity / Cloud / Trust
  { label: "Atlassian", regex: /atlassian-domain-verification/i },
  { label: "Notion", regex: /notion-domain-verification/i },
  { label: "Slack", regex: /slack-domain-verification/i },
  { label: "Zoom", regex: /zoom_verify/i },
  { label: "DocuSign", regex: /docusign/i },
  { label: "Miro", regex: /miro-verification/i },
  { label: "Figma", regex: /figma-domain-verification/i },
  { label: "Dropbox", regex: /dropbox-domain-verification/i },
  { label: "Stripe", regex: /stripe-verification/i },
  { label: "Cloudflare", regex: /cloudflare-verify/i },
  { label: "Apple Business", regex: /apple-domain-verification/i },
  { label: "Facebook Business", regex: /facebook-domain-verification/i },
  { label: "LinkedIn Domain Verified", regex: /linkedin-domain-verification/i },
];

export function fingerprintDnsStack(mxRecords: string[], txtRecords: string[]): string[] {
  const combined = [...mxRecords, ...txtRecords].join(" \n ");
  if (!combined.trim()) return [];
  const found: string[] = [];
  for (const rule of DNS_STACK_RULES) {
    if (rule.regex.test(combined)) {
      found.push(rule.label);
    }
  }
  return found;
}

const DKIM_SELECTORS = [
  "google",
  "selector1",
  "selector2",
  "k1",
  "k2",
  "k3",
  "s1",
  "s2",
  "default",
  "hs1",
  "hs2",
  "m1",
  "pm",
  "smtpapi",
  "em",
  "dkim",
  "mail",
  "protonmail",
  "zendesk1",
];

export function parseSpfPosture(spfRecord: string): {
  lookupCount: number;
  strictness: NonNullable<SecurityResult["emailDeliverability"]["spfStrictness"]>;
} {
  const trimmed = spfRecord.trim();
  if (!trimmed || !/^v=spf1\b/i.test(trimmed)) {
    return { lookupCount: 0, strictness: "missing" };
  }
  const tokens = trimmed.split(/\s+/).slice(1);
  let lookupCount = 0;
  let strictness: NonNullable<SecurityResult["emailDeliverability"]["spfStrictness"]> = "neutral";
  for (const raw of tokens) {
    const token = raw.toLowerCase();
    // RFC 7208 mechanisms/modifiers that trigger DNS lookups (limit is 10)
    if (
      /^[+?~-]?(?:include:|a(?::|\/|$)|mx(?::|\/|$)|ptr(?::|$)|exists:)/.test(token) ||
      /^redirect=/.test(token)
    ) {
      lookupCount += 1;
    }
    if (token === "-all") strictness = "strict";
    else if (token === "~all") strictness = "softfail";
    else if (token === "?all") strictness = "neutral";
    else if (token === "+all" || token === "all") strictness = "permissive";
  }
  if (lookupCount > 10) {
    return { lookupCount, strictness: "invalid" };
  }
  return { lookupCount, strictness };
}

export function parseDmarcDetails(dmarcRecord: string): {
  policy: SecurityResult["emailDeliverability"]["dmarcPolicy"];
  hasReporting: boolean;
  pct: number | null;
  subdomainPolicy?: string;
} {
  if (!dmarcRecord || !/^v=dmarc1\b/i.test(dmarcRecord.trim())) {
    return { policy: "missing", hasReporting: false, pct: null };
  }
  const policyMatch = dmarcRecord.match(/(?:^|;\s*)p\s*=\s*(none|quarantine|reject)\b/i);
  const spMatch = dmarcRecord.match(/(?:^|;\s*)sp\s*=\s*(none|quarantine|reject)\b/i);
  const pctMatch = dmarcRecord.match(/(?:^|;\s*)pct\s*=\s*(\d{1,3})\b/i);
  const hasReporting = /(?:^|;\s*)rua\s*=\s*mailto:/i.test(dmarcRecord);
  return {
    policy: policyMatch ? (policyMatch[1].toLowerCase() as "none" | "quarantine" | "reject") : "none",
    hasReporting,
    pct: pctMatch ? Math.min(100, Math.max(0, Number(pctMatch[1]))) : null,
    subdomainPolicy: spMatch ? spMatch[1].toLowerCase() : undefined,
  };
}

export async function analyzeSecurity(
  target: ResolvedTarget,
  responseHeaders?: Headers,
  finalUrl?: string,
): Promise<SecurityResult> {
  const isHttps = (finalUrl || target.url).toLowerCase().startsWith("https://");

  const [tlsResult, redirectsToHttps, mxRes, txtRes, dmarcRes, mtaStsRes, bimiRes, dkimRes] = await Promise.all([
    checkTlsCert(target.domain),
    checkHttpToHttpsRedirect(target.domain),
    dns.resolveMx(target.rootDomain).catch(() => []),
    dns.resolveTxt(target.rootDomain).catch(() => []),
    dns.resolveTxt(`_dmarc.${target.rootDomain}`).catch(() => []),
    dns.resolveTxt(`_mta-sts.${target.rootDomain}`).catch(() => []),
    dns.resolveTxt(`default._bimi.${target.rootDomain}`).catch(() => []),
    Promise.all(
      DKIM_SELECTORS.map(async (sel) => {
        try {
          const recs = await dns.resolveTxt(`${sel}._domainkey.${target.rootDomain}`);
          const joined = recs.map((r) => r.join("")).join(" ");
          return joined.toLowerCase().includes("v=dkim1") || joined.length > 20 ? sel : null;
        } catch {
          try {
            const cname = await dns.resolveCname(`${sel}._domainkey.${target.rootDomain}`);
            return cname.length > 0 ? sel : null;
          } catch {
            return null;
          }
        }
      }),
    ),
  ]);

  let headersToInspect = responseHeaders;
  if (!headersToInspect) {
    try {
      const r = await publicFetch(target.url, {
        method: "HEAD",
        redirect: "follow",
        signal: AbortSignal.timeout(5000),
      });
      headersToInspect = r.headers;
    } catch {
      headersToInspect = new Headers();
    }
  }

  const headers: SecurityHeaderCheck[] = SECURITY_HEADERS.map((spec) => {
    const val = headersToInspect?.get(spec.headerKey) || "";
    return {
      name: spec.name,
      present: Boolean(val.trim()),
      value: val.slice(0, 160),
      recommended: spec.recommended,
      severity: spec.severity,
    };
  });

  const mxRecords = mxRes
    .sort((a, b) => a.priority - b.priority)
    .map((r) => r.exchange)
    .slice(0, 5);
  const mxProvider = identifyMxProvider(mxRecords);

  const flatTxt = txtRes.map((chunks) => chunks.join(""));
  const spfRecord = flatTxt.find((t) => t.toLowerCase().startsWith("v=spf1")) || "";
  const spfParsed = parseSpfPosture(spfRecord);

  const flatDmarc = dmarcRes.map((chunks) => chunks.join(""));
  const dmarcRecord = flatDmarc.find((t) => t.toLowerCase().startsWith("v=dmarc1")) || "";
  const dmarcParsed = parseDmarcDetails(dmarcRecord);

  const hasMtaSts = mtaStsRes.map((c) => c.join("")).some((t) => /^v=stsv1\b/i.test(t.trim()));
  const hasBimi = bimiRes.map((c) => c.join("")).some((t) => /^v=bimi1\b/i.test(t.trim()));

  const dkimSelectorsFound = dkimRes.filter(Boolean) as string[];
  const dnsTechStack = fingerprintDnsStack(mxRecords, flatTxt);

  return {
    isHttps,
    redirectsToHttps,
    tls: tlsResult,
    headers,
    emailDeliverability: {
      mxRecords,
      mxProvider,
      hasSpf: Boolean(spfRecord),
      spfRecord,
      spfLookupCount: spfParsed.lookupCount,
      spfStrictness: spfParsed.strictness,
      hasDmarc: Boolean(dmarcRecord),
      dmarcRecord,
      dmarcPolicy: dmarcParsed.policy,
      dmarcHasReporting: dmarcParsed.hasReporting,
      dmarcPct: dmarcParsed.pct,
      dmarcSubdomainPolicy: dmarcParsed.subdomainPolicy,
      dkimSelectorsFound,
      hasMtaSts,
      hasBimi,
    },
    dnsTechStack,
  };
}
