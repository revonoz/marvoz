import dns from "dns/promises";
import net from "net";
import type { ResolvedTarget } from "../types";

const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "zoho.com",
  "yandex.com",
  "mail.com",
  "gmx.com",
]);

const SOCIAL_NETWORK_DOMAINS = new Set([
  "facebook.com",
  "fb.com",
  "instagram.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "pinterest.com",
  "snapchat.com",
  "threads.net",
  "discord.com",
  "t.me",
  "whatsapp.com",
]);

const PERSONAL_BLOG_DOMAINS = new Set([
  "medium.com",
  "substack.com",
  "blogspot.com",
  "wordpress.com",
  "wixsite.com",
  "weebly.com",
  "tumblr.com",
  "github.io",
  "notion.site",
  "carrd.co",
  "linktr.ee",
  "beehiiv.com",
]);

const OBVIOUS_B2C_DOMAINS = new Set([
  "netflix.com",
  "spotify.com",
  "twitch.tv",
  "ebay.com",
  "etsy.com",
  "airbnb.com",
  "uber.com",
  "doordash.com",
  "disneyplus.com",
  "hulu.com",
  "roblox.com",
  "steampowered.com",
  "wikipedia.org",
]);

const MULTI_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.in",
  "net.in",
  "org.in",
  "co.jp",
  "com.br",
  "co.nz",
  "com.sg",
  "co.za",
  "com.mx",
]);

export function extractRootDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const parts = clean.split(".");
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").toLowerCase();

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const v4Mapped = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const target = v4Mapped ? v4Mapped[1] : clean;

  if (net.isIPv4(target)) {
    const [a, b] = target.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(target)) {
    if (target === "::" || target === "::1") return true;
    if (target.startsWith("fc") || target.startsWith("fd")) return true; // ULA
    if (target.startsWith("fe8") || target.startsWith("fe9") || target.startsWith("fea") || target.startsWith("feb")) {
      return true; // link-local
    }
    return false;
  }

  return false;
}

export function validateB2BDomain(domain: string): { allowed: boolean; reason?: string } {
  const host = domain.toLowerCase().replace(/^www\./, "").trim();
  const root = extractRootDomain(host);

  if (!host || !host.includes(".")) {
    return { allowed: false, reason: "Please enter a valid B2B company website or company name." };
  }

  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || net.isIP(host)) {
    return { allowed: false, reason: "Localhost, internal hostnames, and raw IP addresses are not permitted." };
  }

  if (FREE_WEBMAIL_DOMAINS.has(root) || FREE_WEBMAIL_DOMAINS.has(host)) {
    return {
      allowed: false,
      reason: `Free webmail domain (${root}) rejected. This tool is strictly for B2B company websites.`,
    };
  }

  if (SOCIAL_NETWORK_DOMAINS.has(root) || SOCIAL_NETWORK_DOMAINS.has(host)) {
    return {
      allowed: false,
      reason: `Social network URL (${root}) rejected. Please enter the company's own official B2B website.`,
    };
  }

  if (
    PERSONAL_BLOG_DOMAINS.has(root) ||
    Array.from(PERSONAL_BLOG_DOMAINS).some((d) => host === d || host.endsWith(`.${d}`))
  ) {
    return {
      allowed: false,
      reason: `Personal blog or free site host (${root}) rejected. Please enter a dedicated B2B company domain.`,
    };
  }

  if (OBVIOUS_B2C_DOMAINS.has(root)) {
    return {
      allowed: false,
      reason: `${root} appears to be a consumer/entertainment portal rather than a B2B company website.`,
    };
  }

  return { allowed: true };
}

export async function assertSafePublicHost(hostname: string): Promise<void> {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (clean === "localhost" || clean.endsWith(".local") || clean.endsWith(".internal")) {
    throw new Error("Local or internal hostnames are blocked for security reasons.");
  }

  if (net.isIP(clean)) {
    if (isPrivateOrReservedIp(clean)) {
      throw new Error("Private or loopback IP addresses are blocked for security reasons.");
    }
    throw new Error("Raw IP addresses are not allowed. Please enter a domain name.");
  }

  try {
    const records = await dns.lookup(clean, { all: true });
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(`Domain ${clean} resolves to a private/reserved IP address and cannot be scanned.`);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("private/reserved")) throw err;
    // Allow DNS lookup failures to be handled downstream by reachability checks
  }
}

function titleCaseFromDomain(rootDomain: string): string {
  const name = rootDomain.split(".")[0] || rootDomain;
  return name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function looksLikeDomainOrUrl(input: string): boolean {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.includes(" ")) return false;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);
}

export async function resolveTarget(rawInput: string): Promise<ResolvedTarget> {
  const input = rawInput.trim();
  if (!input) {
    throw new Error("Please enter a company name or website URL.");
  }

  // Handle email pasted accidentally
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input)) {
    const emailDomain = input.split("@")[1].toLowerCase();
    const b2b = validateB2BDomain(emailDomain);
    if (!b2b.allowed) throw new Error(b2b.reason);
    const rootDomain = extractRootDomain(emailDomain);
    await assertSafePublicHost(emailDomain);
    return {
      input,
      domain: emailDomain,
      rootDomain,
      url: `https://${emailDomain}`,
      companyName: titleCaseFromDomain(rootDomain),
      resolvedFromName: false,
    };
  }

  if (looksLikeDomainOrUrl(input) || input.startsWith("http://") || input.startsWith("https://")) {
    const withProtocol = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      throw new Error("Invalid URL format. Try entering a domain like acme.com.");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Only HTTP and HTTPS website URLs are supported.");
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const b2b = validateB2BDomain(hostname);
    if (!b2b.allowed) throw new Error(b2b.reason);
    await assertSafePublicHost(hostname);

    const rootDomain = extractRootDomain(hostname);
    return {
      input,
      domain: hostname,
      rootDomain,
      url: `https://${hostname}`,
      companyName: titleCaseFromDomain(rootDomain),
      resolvedFromName: false,
    };
  }

  // Company name lookup via Clearbit Autocomplete (no key required)
  try {
    const res = await fetch(
      `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(input)}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (res.ok) {
      const suggestions = (await res.json()) as Array<{ name: string; domain: string }>;
      const valid = suggestions.find((s) => s.domain && validateB2BDomain(s.domain).allowed);
      if (valid) {
        const hostname = valid.domain.toLowerCase().replace(/^www\./, "");
        await assertSafePublicHost(hostname);
        return {
          input,
          domain: hostname,
          rootDomain: extractRootDomain(hostname),
          url: `https://${hostname}`,
          companyName: valid.name || titleCaseFromDomain(hostname),
          resolvedFromName: true,
        };
      }
    }
  } catch {
    // Fallback below
  }

  // Fallback: probe common B2B TLDs
  const slug = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!slug) {
    throw new Error("Could not resolve a domain from that company name. Please enter the website URL.");
  }

  const candidates = [`${slug}.com`, `${slug}.io`, `${slug}.ai`, `${slug}.co`];
  const probeResults = await Promise.allSettled(
    candidates.map(async (domain) => {
      await assertSafePublicHost(domain);
      const res = await fetch(`https://${domain}`, {
        method: "HEAD",
        redirect: "follow",
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok || (res.status >= 300 && res.status < 405)) {
        return domain;
      }
      throw new Error("Not reachable");
    })
  );

  const hit = probeResults.find((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled");
  if (hit) {
    const hostname = hit.value;
    const b2b = validateB2BDomain(hostname);
    if (!b2b.allowed) throw new Error(b2b.reason);
    return {
      input,
      domain: hostname,
      rootDomain: extractRootDomain(hostname),
      url: `https://${hostname}`,
      companyName: input.trim(),
      resolvedFromName: true,
    };
  }

  throw new Error(
    `Could not automatically find the official website for "${input}". Please enter the full domain (e.g., example.com).`
  );
}
