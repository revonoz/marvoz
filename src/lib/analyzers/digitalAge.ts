import type { DigitalAgeResult, ResolvedTarget } from "../types";

interface RdapResponse {
  events?: Array<{ eventAction?: string; eventDate?: string }>;
  entities?: Array<{
    roles?: string[];
    vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>];
  }>;
}

function yearsSince(isoDate: string | null): number | null {
  if (!isoDate) return null;
  const t = new Date(isoDate).getTime();
  if (Number.isNaN(t)) return null;
  const diffYears = (Date.now() - t) / (1000 * 60 * 60 * 24 * 365.25);
  return Number(Math.max(0, diffYears).toFixed(1));
}

function parseWaybackTimestamp(ts: string): string | null {
  if (!ts || ts.length < 8) return null;
  const y = ts.slice(0, 4);
  const m = ts.slice(4, 6);
  const d = ts.slice(6, 8);
  return `${y}-${m}-${d}`;
}

export async function analyzeDigitalAge(target: ResolvedTarget): Promise<DigitalAgeResult> {
  const notes: string[] = [];

  const [rdapResult, waybackResult] = await Promise.allSettled([
    fetch(`https://rdap.org/domain/${encodeURIComponent(target.rootDomain)}`, {
      headers: { Accept: "application/rdap+json, application/json" },
      signal: AbortSignal.timeout(6000),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`RDAP HTTP ${r.status}`);
      return (await r.json()) as RdapResponse;
    }),
    fetch(
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(target.rootDomain)}&output=json&limit=1&fl=timestamp`,
      { signal: AbortSignal.timeout(6000) }
    ).then(async (r) => {
      if (!r.ok) throw new Error(`Wayback HTTP ${r.status}`);
      return (await r.json()) as string[][];
    }),
  ]);

  let rdapAvailable = false;
  let registeredAt: string | null = null;
  let updatedAt: string | null = null;
  let expiresAt: string | null = null;
  let registrar: string | null = null;

  if (rdapResult.status === "fulfilled") {
    rdapAvailable = true;
    const data = rdapResult.value;
    for (const ev of data.events || []) {
      const action = (ev.eventAction || "").toLowerCase();
      if (action === "registration" && ev.eventDate) registeredAt = ev.eventDate.slice(0, 10);
      if (action === "last changed" && ev.eventDate) updatedAt = ev.eventDate.slice(0, 10);
      if (action === "expiration" && ev.eventDate) expiresAt = ev.eventDate.slice(0, 10);
    }

    const regEntity = (data.entities || []).find((e) => e.roles?.includes("registrar"));
    const fnEntry = regEntity?.vcardArray?.[1]?.find((row) => row[0] === "fn");
    if (fnEntry && typeof fnEntry[3] === "string") {
      registrar = fnEntry[3];
    }
  } else {
    notes.push("RDAP domain registration lookup unavailable for this TLD.");
  }

  let waybackAvailable = false;
  let earliestArchiveDate: string | null = null;
  if (waybackResult.status === "fulfilled") {
    const rows = waybackResult.value;
    if (Array.isArray(rows) && rows.length >= 2 && rows[1]?.[0]) {
      waybackAvailable = true;
      earliestArchiveDate = parseWaybackTimestamp(rows[1][0]);
    } else {
      notes.push("No historical Wayback Machine snapshots found.");
    }
  } else {
    notes.push("Wayback Machine CDX API timed out or returned an error.");
  }

  const domainAgeYears = yearsSince(registeredAt);
  const archiveAgeYears = yearsSince(earliestArchiveDate);
  const bestAge = domainAgeYears ?? archiveAgeYears;

  let maturityTier: DigitalAgeResult["maturityTier"] = "Unknown";
  if (bestAge !== null) {
    if (bestAge < 2) maturityTier = "Emerging (<2y)";
    else if (bestAge < 5) maturityTier = "Growth (2–5y)";
    else if (bestAge < 10) maturityTier = "Established (5–10y)";
    else maturityTier = "Veteran (10y+)";
  }

  return {
    rdapAvailable,
    registeredAt,
    updatedAt,
    expiresAt,
    registrar,
    domainAgeYears,
    waybackAvailable,
    earliestArchiveDate,
    archiveAgeYears,
    maturityTier,
    notes,
  };
}
