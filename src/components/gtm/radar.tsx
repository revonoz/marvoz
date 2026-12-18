"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  FileText,
  Globe2,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target as TargetIcon,
  Trash2,
  Upload,
} from "lucide-react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type {
  BidDecisionValue,
  ExhibitionPhase,
  MarketRegion,
  OpportunityData,
  OpportunityType,
  PaidRadarProvider,
  RadarProvider,
  RadarSpendEntry,
  RadarSpendPolicy,
  RadarWatchData,
} from "@/lib/gtm/radar";

type RadarTab =
  | "opportunities"
  | "map"
  | "search"
  | "import"
  | "monitors"
  | "spend";

const TYPE_LABELS: Record<OpportunityType, string> = {
  rfq_tender: "RFQ & Tender",
  project_notice: "Project Notice",
  reverse_gtm: "Reverse GTM Problem",
  competitor_intel: "Competitor Intel",
  customer_lookalike: "Customer Lookalike",
  channel_distributor: "Channel & Distributor",
  exhibition: "Exhibition Intel",
};

const ALL_TYPES: readonly OpportunityType[] = [
  "rfq_tender",
  "project_notice",
  "reverse_gtm",
  "competitor_intel",
  "customer_lookalike",
  "channel_distributor",
  "exhibition",
];

const ALL_REGIONS: readonly MarketRegion[] = [
  "India",
  "North America",
  "Europe",
  "Middle East",
  "APAC",
  "LATAM",
  "Africa",
  "Global",
];

const PAID_PROVIDER_LIST: readonly PaidRadarProvider[] = [
  "exa",
  "serpapi",
  "firecrawl",
];

const BID_LABELS: Record<BidDecisionValue, string> = {
  undecided: "Undecided",
  bid: "Bid",
  no_bid: "No-Bid",
  watch: "Watch",
};

const PHASE_LABELS: Record<ExhibitionPhase, string> = {
  pre_event: "Pre-Event",
  live: "Live Event",
  post_event: "Post-Event",
};

const COUNTRY_COORDS: Record<
  string,
  { name: string; region: MarketRegion; x: number; y: number }
> = {
  US: { name: "United States", region: "North America", x: 195, y: 155 },
  CA: { name: "Canada", region: "North America", x: 195, y: 100 },
  MX: { name: "Mexico", region: "LATAM", x: 190, y: 205 },
  BR: { name: "Brazil", region: "LATAM", x: 315, y: 295 },
  GB: { name: "United Kingdom", region: "Europe", x: 455, y: 115 },
  DE: { name: "Germany", region: "Europe", x: 492, y: 122 },
  FR: { name: "France", region: "Europe", x: 468, y: 136 },
  NL: { name: "Netherlands", region: "Europe", x: 478, y: 116 },
  IT: { name: "Italy", region: "Europe", x: 498, y: 150 },
  ES: { name: "Spain", region: "Europe", x: 452, y: 156 },
  SE: { name: "Sweden", region: "Europe", x: 505, y: 86 },
  CH: { name: "Switzerland", region: "Europe", x: 486, y: 136 },
  PL: { name: "Poland", region: "Europe", x: 518, y: 118 },
  EU: { name: "European Union", region: "Europe", x: 488, y: 132 },
  AE: { name: "UAE", region: "Middle East", x: 612, y: 196 },
  SA: { name: "Saudi Arabia", region: "Middle East", x: 586, y: 200 },
  QA: { name: "Qatar", region: "Middle East", x: 602, y: 194 },
  OM: { name: "Oman", region: "Middle East", x: 618, y: 208 },
  IL: { name: "Israel", region: "Middle East", x: 556, y: 178 },
  IN: { name: "India", region: "India", x: 682, y: 210 },
  SG: { name: "Singapore", region: "APAC", x: 750, y: 256 },
  MY: { name: "Malaysia", region: "APAC", x: 745, y: 246 },
  ID: { name: "Indonesia", region: "APAC", x: 768, y: 274 },
  TH: { name: "Thailand", region: "APAC", x: 738, y: 226 },
  VN: { name: "Vietnam", region: "APAC", x: 756, y: 224 },
  TW: { name: "Taiwan", region: "APAC", x: 794, y: 198 },
  JP: { name: "Japan", region: "APAC", x: 836, y: 158 },
  KR: { name: "South Korea", region: "APAC", x: 806, y: 158 },
  AU: { name: "Australia", region: "APAC", x: 825, y: 334 },
  ZA: { name: "South Africa", region: "Africa", x: 532, y: 334 },
  KE: { name: "Kenya", region: "Africa", x: 568, y: 266 },
  NG: { name: "Nigeria", region: "Africa", x: 486, y: 244 },
  EG: { name: "Egypt", region: "Africa", x: 545, y: 186 },
  GLOBAL: { name: "Global", region: "Global", x: 70, y: 392 },
};

const DEFAULT_POLICY_UI: RadarSpendPolicy = {
  section: "radar",
  adminOnly: true,
  paused: false,
  dailyCallCap: 15,
  monthlyCallCap: 150,
  dailyUsdCap: 2,
  monthlyUsdCap: 25,
  allowScheduledPaid: false,
  aiExtractionEnabled: false,
  allowedProviders: ["exa", "serpapi", "firecrawl"],
  updatedBy: "",
  updatedAt: "",
};

type ProviderDiagState = {
  exa: boolean;
  serpapi: boolean;
  firecrawl: boolean;
  gemini: boolean;
} | null;

function readOpp(item: Item): OpportunityData {
  const d = item.data as Partial<OpportunityData>;
  return {
    type:
      typeof d.type === "string" && d.type in TYPE_LABELS
        ? (d.type as OpportunityType)
        : "rfq_tender",
    url: typeof d.url === "string" ? d.url : "",
    requirements: Array.isArray(d.requirements)
      ? d.requirements.filter((x): x is string => typeof x === "string")
      : [],
    country: typeof d.country === "string" && d.country ? d.country : "GLOBAL",
    region:
      typeof d.region === "string" &&
      (ALL_REGIONS as readonly string[]).includes(d.region)
        ? (d.region as MarketRegion)
        : "Global",
    city: typeof d.city === "string" ? d.city : "",
    organization: typeof d.organization === "string" ? d.organization : "",
    source: d.source || "manual_import",
    watchId: typeof d.watchId === "string" ? d.watchId : "",
    summary: typeof d.summary === "string" ? d.summary : "",
    evidence: Array.isArray(d.evidence) ? d.evidence : [],
    deadline: typeof d.deadline === "string" ? d.deadline : item.due || "",
    eligibility: d.eligibility || {
      criteria: [],
      met: [],
      gaps: [],
      status: "unknown",
    },
    estimatedValueInr:
      typeof d.estimatedValueInr === "number" ? d.estimatedValueInr : null,
    currency: typeof d.currency === "string" && d.currency ? d.currency : "INR",
    passportMatch: d.passportMatch || {
      score: 0,
      passportIds: [],
      passportCount: 0,
      matchedCapabilities: [],
      matchedCertifications: [],
      matchedGeographies: [],
      gaps: [],
      constraintFlags: [],
      approvalTriggers: [],
      rationale: "",
      evaluatedAt: "",
    },
    bidDecision: d.bidDecision || {
      decision: "undecided",
      rationale: "",
      riskFlags: [],
      decidedBy: "",
      decidedAt: "",
    },
    categoryMeta: d.categoryMeta || {},
    promotedTargetId:
      typeof d.promotedTargetId === "string" ? d.promotedTargetId : "",
    promotedTaskIds: Array.isArray(d.promotedTaskIds)
      ? d.promotedTaskIds.filter((x): x is string => typeof x === "string")
      : [],
    promotedApprovalId:
      typeof d.promotedApprovalId === "string" ? d.promotedApprovalId : "",
    promotedDealId:
      typeof d.promotedDealId === "string" ? d.promotedDealId : "",
    discoveredAt:
      typeof d.discoveredAt === "string" ? d.discoveredAt : item.createdAt,
    lastCheckedAt:
      typeof d.lastCheckedAt === "string" ? d.lastCheckedAt : item.updatedAt,
    fingerprint: typeof d.fingerprint === "string" ? d.fingerprint : "",
  };
}

function readWatch(item: Item): RadarWatchData {
  const d = item.data as Partial<RadarWatchData>;
  return {
    category:
      typeof d.category === "string" && d.category in TYPE_LABELS
        ? (d.category as OpportunityType)
        : "rfq_tender",
    query: typeof d.query === "string" ? d.query : "",
    sourceMode: (d.sourceMode as RadarProvider) || "public_url",
    urls: Array.isArray(d.urls)
      ? d.urls.filter((x): x is string => typeof x === "string")
      : [],
    includeDomains: Array.isArray(d.includeDomains)
      ? d.includeDomains.filter((x): x is string => typeof x === "string")
      : [],
    country: typeof d.country === "string" ? d.country : "",
    region:
      typeof d.region === "string" &&
      (ALL_REGIONS as readonly string[]).includes(d.region)
        ? (d.region as MarketRegion)
        : "",
    cadenceHours: typeof d.cadenceHours === "number" ? d.cadenceHours : 24,
    maxResults: typeof d.maxResults === "number" ? d.maxResults : 8,
    paidAuthorized: Boolean(d.paidAuthorized),
    authorizedBy: typeof d.authorizedBy === "string" ? d.authorizedBy : "",
    useAiExtraction: Boolean(d.useAiExtraction),
    lastRunAt: typeof d.lastRunAt === "string" ? d.lastRunAt : "",
    lastStatus: d.lastStatus || "idle",
    lastMessage: typeof d.lastMessage === "string" ? d.lastMessage : "",
    lastFoundCount: typeof d.lastFoundCount === "number" ? d.lastFoundCount : 0,
    totalFoundCount:
      typeof d.totalFoundCount === "number" ? d.totalFoundCount : 0,
    runCount: typeof d.runCount === "number" ? d.runCount : 0,
  };
}

function formatInr(val: number | null): string {
  if (val === null || !Number.isFinite(val) || val <= 0) return "—";
  if (val >= 10_000_000) return `₹${(val / 10_000_000).toFixed(2)} Cr`;
  if (val >= 100_000) return `₹${(val / 100_000).toFixed(1)} L`;
  return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

function daysUntil(isoDate: string): number | null {
  if (!isoDate) return null;
  const target = Date.parse(isoDate.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(target)) return null;
  const today = Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  return Math.round((target - today) / 86_400_000);
}

function splitLines(raw: string): string[] {
  return raw
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitStrictLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export default function RadarPanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<RadarTab>("opportunities");
  const [notice, setNotice] = useState<string>("");

  // Filters
  const [filterType, setFilterType] = useState<string>("all");
  const [filterDecision, setFilterDecision] = useState<string>("all");
  const [filterRegion, setFilterRegion] = useState<string>("all");
  const [filterCountry, setFilterCountry] = useState<string>("all");
  const [filterQuery, setFilterQuery] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>("");

  // Search form
  const [searchCategory, setSearchCategory] =
    useState<OpportunityType>("rfq_tender");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchProvider, setSearchProvider] = useState<RadarProvider>(
    isAdmin ? "auto" : "public_url",
  );
  const [searchCountry, setSearchCountry] = useState<string>("");
  const [searchDomains, setSearchDomains] = useState<string>("");
  const [searchPublicUrls, setSearchPublicUrls] = useState<string>("");
  const [searchMaxResults, setSearchMaxResults] = useState<number>(8);
  const [searchUseAi, setSearchUseAi] = useState<boolean>(false);

  // Manual import form
  const [importMode, setImportMode] = useState<"url" | "text" | "structured">(
    "text",
  );
  const [importCategory, setImportCategory] =
    useState<OpportunityType>("rfq_tender");
  const [importUrls, setImportUrls] = useState<string>("");
  const [importOrg, setImportOrg] = useState<string>("");
  const [importCountry, setImportCountry] = useState<string>("");
  const [importNotes, setImportNotes] = useState<string>("");
  const [importFormat, setImportFormat] = useState<
    "auto" | "notice" | "csv" | "rss"
  >("auto");
  const [importText, setImportText] = useState<string>("");
  const [importSourceUrl, setImportSourceUrl] = useState<string>("");
  const [importTitle, setImportTitle] = useState<string>("");
  const [importCity, setImportCity] = useState<string>("");
  const [importDeadline, setImportDeadline] = useState<string>("");
  const [importValueInr, setImportValueInr] = useState<string>("");
  const [importReqs, setImportReqs] = useState<string>("");
  const [importElig, setImportElig] = useState<string>("");
  const [importQuote, setImportQuote] = useState<string>("");

  // Watch form
  const [watchTitle, setWatchTitle] = useState<string>("");
  const [watchCategory, setWatchCategory] =
    useState<OpportunityType>("rfq_tender");
  const [watchSourceMode, setWatchSourceMode] =
    useState<RadarProvider>("public_url");
  const [watchQuery, setWatchQuery] = useState<string>("");
  const [watchUrls, setWatchUrls] = useState<string>("");
  const [watchDomains, setWatchDomains] = useState<string>("");
  const [watchCountry, setWatchCountry] = useState<string>("");
  const [watchCadence, setWatchCadence] = useState<number>(24);
  const [watchPaidAuth, setWatchPaidAuth] = useState<boolean>(false);
  const [watchUseAi, setWatchUseAi] = useState<boolean>(false);

  // Selected opportunity workbench forms
  const [bidChoice, setBidChoice] = useState<BidDecisionValue>("bid");
  const [bidRationale, setBidRationale] = useState<string>("");
  const [bidRiskFlags, setBidRiskFlags] = useState<string>("");
  const [bidRequestApproval, setBidRequestApproval] = useState<boolean>(true);
  const [bidApprovalNote, setBidApprovalNote] = useState<string>("");

  const [promoteCompany, setPromoteCompany] = useState<string>("");
  const [promoteSource, setPromoteSource] = useState<string>("");
  const [promoteBuyer, setPromoteBuyer] = useState<string>("");
  const [promoteNext, setPromoteNext] = useState<string>("");
  const [promoteCreateTask, setPromoteCreateTask] = useState<boolean>(true);
  const [promoteTaskOwner, setPromoteTaskOwner] = useState<"staff" | "client">(
    "staff",
  );

  const [actionKind, setActionKind] = useState<"task" | "approval" | "deal">(
    "task",
  );
  const [actionTitle, setActionTitle] = useState<string>("");
  const [actionNote, setActionNote] = useState<string>("");
  const [actionCopy, setActionCopy] = useState<string>("");
  const [actionOwner, setActionOwner] = useState<"staff" | "client">("staff");
  const [actionDealValue, setActionDealValue] = useState<string>("");

  const [exPhase, setExPhase] = useState<ExhibitionPhase>("pre_event");
  const [exVenue, setExVenue] = useState<string>("");
  const [exEventDate, setExEventDate] = useState<string>("");
  const [exBooths, setExBooths] = useState<string>("");
  const [exPrePlan, setExPrePlan] = useState<string>("");
  const [exPostPlan, setExPostPlan] = useState<string>("");
  const [exGenTasks, setExGenTasks] = useState<boolean>(true);

  const [manualEvQuote, setManualEvQuote] = useState<string>("");
  const [manualEvField, setManualEvField] = useState<string>("eligibility");

  // Spend controls form (admin only)
  const storedPolicyItem = useMemo(
    () =>
      items.find(
        (i) => i.kind === "budget" && i.data.section === "radar",
      ),
    [items],
  );
  const currentPolicy: RadarSpendPolicy = useMemo(() => {
    if (!storedPolicyItem) return DEFAULT_POLICY_UI;
    const d = storedPolicyItem.data as Partial<RadarSpendPolicy>;
    return {
      ...DEFAULT_POLICY_UI,
      ...d,
      allowedProviders: Array.isArray(d.allowedProviders)
        ? d.allowedProviders.filter((p): p is PaidRadarProvider =>
            (PAID_PROVIDER_LIST as readonly string[]).includes(p),
          )
        : DEFAULT_POLICY_UI.allowedProviders,
    };
  }, [storedPolicyItem]);

  const [policyDraft, setPolicyDraft] = useState<RadarSpendPolicy | null>(null);
  const effectivePolicy = policyDraft ?? currentPolicy;
  const [providerDiag, setProviderDiag] = useState<ProviderDiagState>(null);

  const opportunities = useMemo(
    () =>
      items
        .filter((i) => i.kind === "opportunity")
        .map((item) => ({ item, data: readOpp(item) })),
    [items],
  );

  const watches = useMemo(
    () =>
      items
        .filter((i) => i.kind === "radar-watch")
        .map((item) => ({ item, data: readWatch(item) })),
    [items],
  );

  const approvedPassports = useMemo(
    () =>
      items.filter(
        (i) => i.kind === "passport" && i.status.toLowerCase() === "approved",
      ),
    [items],
  );

  const spendEntries = useMemo(
    () =>
      items
        .filter((i) => i.kind === "spend" && i.data.section === "radar")
        .map((i) => ({ item: i, data: i.data as Partial<RadarSpendEntry> })),
    [items],
  );

  const spendStats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    let dailyCalls = 0;
    let monthlyCalls = 0;
    let dailyUsd = 0;
    let monthlyUsd = 0;
    for (const s of spendEntries) {
      const at = s.data.at || s.item.createdAt;
      const calls = typeof s.data.calls === "number" ? s.data.calls : 1;
      const cost = typeof s.data.costUsd === "number" ? s.data.costUsd : 0;
      if (at.startsWith(month)) {
        monthlyCalls += calls;
        monthlyUsd += cost;
      }
      if (at.startsWith(today)) {
        dailyCalls += calls;
        dailyUsd += cost;
      }
    }
    return { dailyCalls, monthlyCalls, dailyUsd, monthlyUsd };
  }, [spendEntries]);

  const filteredOpportunities = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return opportunities.filter(({ item, data }) => {
      if (filterType !== "all" && data.type !== filterType) return false;
      if (
        filterDecision !== "all" &&
        data.bidDecision.decision !== filterDecision
      )
        return false;
      if (filterRegion !== "all" && data.region !== filterRegion) return false;
      if (
        filterCountry !== "all" &&
        data.country.toUpperCase() !== filterCountry.toUpperCase()
      )
        return false;
      if (q) {
        const hay = `${item.title} ${data.organization} ${data.summary} ${data.country} ${data.region} ${data.requirements.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    opportunities,
    filterType,
    filterDecision,
    filterRegion,
    filterCountry,
    filterQuery,
  ]);

  const selectedEntry = useMemo(() => {
    if (!selectedId) return filteredOpportunities[0] ?? null;
    return (
      opportunities.find((o) => o.item.id === selectedId) ??
      filteredOpportunities[0] ??
      null
    );
  }, [opportunities, filteredOpportunities, selectedId]);

  const metrics = useMemo(() => {
    const bidReady = opportunities.filter(
      (o) => o.data.bidDecision.decision === "bid" || o.item.status === "promoted",
    ).length;
    const avgScore =
      opportunities.length > 0
        ? Math.round(
            opportunities.reduce(
              (acc, o) => acc + (o.data.passportMatch.score || 0),
              0,
            ) / opportunities.length,
          )
        : 0;
    const urgentDeadlines = opportunities.filter((o) => {
      const d = daysUntil(o.data.deadline);
      return d !== null && d >= 0 && d <= 30;
    }).length;
    const activeWatches = watches.filter((w) => w.item.status === "active").length;
    return { bidReady, avgScore, urgentDeadlines, activeWatches };
  }, [opportunities, watches]);

  // Geographic aggregations for Market Map
  const geoStats = useMemo(() => {
    const byCountry: Record<
      string,
      {
        code: string;
        name: string;
        region: MarketRegion;
        count: number;
        bidCount: number;
        scoreSum: number;
        valueInr: number;
        x: number;
        y: number;
      }
    > = {};

    const byRegion: Record<
      MarketRegion,
      { count: number; bidCount: number; scoreSum: number; valueInr: number }
    > = {
      India: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      "North America": { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      Europe: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      "Middle East": { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      APAC: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      LATAM: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      Africa: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
      Global: { count: 0, bidCount: 0, scoreSum: 0, valueInr: 0 },
    };

    for (const { item, data } of opportunities) {
      const code = data.country.toUpperCase();
      const coord = COUNTRY_COORDS[code] ?? COUNTRY_COORDS.GLOBAL;
      const key = coord === COUNTRY_COORDS.GLOBAL ? "GLOBAL" : code;
      if (!byCountry[key]) {
        byCountry[key] = {
          code: key,
          name: coord.name,
          region: coord.region,
          count: 0,
          bidCount: 0,
          scoreSum: 0,
          valueInr: 0,
          x: coord.x,
          y: coord.y,
        };
      }
      const isBid =
        data.bidDecision.decision === "bid" || item.status === "promoted";
      byCountry[key].count += 1;
      if (isBid) byCountry[key].bidCount += 1;
      byCountry[key].scoreSum += data.passportMatch.score || 0;
      byCountry[key].valueInr += data.estimatedValueInr || 0;

      const regBucket = byRegion[data.region] ?? byRegion.Global;
      regBucket.count += 1;
      if (isBid) regBucket.bidCount += 1;
      regBucket.scoreSum += data.passportMatch.score || 0;
      regBucket.valueInr += data.estimatedValueInr || 0;
    }

    return {
      countries: Object.values(byCountry).sort((a, b) => b.count - a.count),
      regions: ALL_REGIONS.map((region) => ({
        region,
        ...byRegion[region],
        avgScore:
          byRegion[region].count > 0
            ? Math.round(byRegion[region].scoreSum / byRegion[region].count)
            : 0,
      })),
    };
  }, [opportunities]);

  function syncWorkbenchFromEntry(entry: { item: Item; data: OpportunityData }) {
    setBidChoice(
      entry.data.bidDecision.decision === "undecided"
        ? "bid"
        : entry.data.bidDecision.decision,
    );
    setBidRationale(entry.data.bidDecision.rationale || "");
    setBidRiskFlags(entry.data.bidDecision.riskFlags.join("\n"));
    setBidApprovalNote("");
    setPromoteCompany(entry.data.organization || entry.item.title);
    setPromoteSource(
      entry.data.url.startsWith("http://")
        ? "https://" + entry.data.url.slice(7)
        : entry.data.url,
    );
    setPromoteBuyer("");
    setPromoteNext(
      entry.data.deadline
        ? `Prepare response before ${entry.data.deadline}`
        : "Qualify opportunity and confirm buyer contact",
    );
    const ex = entry.data.categoryMeta.exhibition;
    setExPhase(ex?.phase || "pre_event");
    setExVenue(ex?.venue || entry.data.country);
    setExEventDate(ex?.eventDate || entry.data.deadline);
    setExBooths((ex?.boothTargets || []).join("\n"));
    setExPrePlan(ex?.preEventPlan || "");
    setExPostPlan(ex?.postEventFollowUp || "");
  }

  useEffect(() => {
    setSelectedId("");
    setPolicyDraft(null);
    setProviderDiag(null);
    setNotice("");
  }, [campaign.id]);

  const activeOppId = selectedEntry?.item.id ?? "";
  useEffect(() => {
    if (!selectedEntry) return;
    syncWorkbenchFromEntry(selectedEntry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOppId]);

  async function exec(
    action: string,
    payload: unknown,
    successMessage?: string,
  ): Promise<unknown> {
    setNotice("");
    try {
      const res = await run(action, payload);
      if (successMessage) setNotice(successMessage);
      return res;
    } catch {
      // Parent GtmWorkspace displays the error alert cleanly
      return null;
    }
  }

  function applyQueryPreset(cat: OpportunityType) {
    setSearchCategory(cat);
    const offerSeed = (campaign.offer || campaign.market || campaign.name || "")
      .split(/[.\n]/)[0]
      .trim()
      .slice(0, 70);
    const presets: Record<OpportunityType, string> = {
      rfq_tender: `${offerSeed || "industrial automation"} RFQ tender procurement notice`,
      project_notice: `${offerSeed || "manufacturing plant"} capital project expansion notice`,
      reverse_gtm: `${offerSeed || "factory operations"} bottleneck OR hiring OR migration`,
      competitor_intel: `${offerSeed || "B2B"} competitor case study customer launch`,
      customer_lookalike: `${campaign.market?.slice(0, 70) || offerSeed || "enterprise"} manufacturers operations`,
      channel_distributor: `${offerSeed || "industrial"} authorized distributor system integrator partner`,
      exhibition: `${offerSeed || "manufacturing"} trade show expo exhibitor list 2027`,
    };
    setSearchQuery(presets[cat]);
  }

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = (await exec("search", {
      query: searchQuery,
      category: searchCategory,
      provider: searchProvider,
      country: searchCountry || undefined,
      includeDomains: splitLines(searchDomains),
      urls:
        searchProvider === "public_url"
          ? splitStrictLines(searchPublicUrls)
          : undefined,
      maxResults: searchMaxResults,
      useAi: isAdmin ? searchUseAi : false,
    })) as { created?: number; updated?: number; provider?: string } | null;
    if (res) {
      setNotice(
        `Radar search via ${res.provider}: ${res.created ?? 0} new, ${res.updated ?? 0} refreshed.`,
      );
      setTab("opportunities");
    }
  }

  async function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    let payload: unknown;
    if (importMode === "url") {
      payload = {
        mode: "url",
        urls: splitStrictLines(importUrls),
        category: importCategory,
        country: importCountry || undefined,
        organization: importOrg || undefined,
        notes: importNotes || undefined,
      };
    } else if (importMode === "text") {
      payload = {
        mode: "text",
        content: importText,
        format: importFormat,
        category: importCategory,
        sourceUrl: importSourceUrl || undefined,
        sourceLabel: importOrg || undefined,
        country: importCountry || undefined,
      };
    } else {
      const parsedVal = importValueInr.trim()
        ? Number(importValueInr.replace(/,/g, ""))
        : null;
      payload = {
        mode: "structured",
        title: importTitle,
        type: importCategory,
        organization: importOrg,
        url: importSourceUrl,
        country: importCountry,
        city: importCity,
        deadline: importDeadline,
        summary: importNotes,
        requirements: splitStrictLines(importReqs),
        eligibilityCriteria: splitStrictLines(importElig),
        evidenceQuote: importQuote,
        estimatedValueInr:
          parsedVal !== null && Number.isFinite(parsedVal) ? parsedVal : null,
        currency: "INR",
      };
    }
    const res = (await exec("import_source", payload)) as {
      created?: number;
      updated?: number;
    } | null;
    if (res) {
      setNotice(
        `Manual import complete: ${res.created ?? 0} created, ${res.updated ?? 0} updated.`,
      );
      setTab("opportunities");
    }
  }

  async function handleWatchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "save_watch",
      {
        title: watchTitle,
        category: watchCategory,
        query: watchQuery,
        sourceMode: watchSourceMode,
        urls: splitStrictLines(watchUrls),
        includeDomains: splitLines(watchDomains),
        country: watchCountry,
        cadenceHours: watchCadence,
        paidAuthorized: isAdmin && watchSourceMode !== "public_url" ? watchPaidAuth : false,
        useAiExtraction: isAdmin && watchPaidAuth ? watchUseAi : false,
        active: true,
      },
      "Scheduled radar monitor saved.",
    );
    if (res) {
      setWatchTitle("");
      setWatchQuery("");
      setWatchUrls("");
    }
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    const res = (await exec(
      "save_policy",
      {
        paused: effectivePolicy.paused,
        dailyCallCap: effectivePolicy.dailyCallCap,
        monthlyCallCap: effectivePolicy.monthlyCallCap,
        dailyUsdCap: effectivePolicy.dailyUsdCap,
        monthlyUsdCap: effectivePolicy.monthlyUsdCap,
        allowScheduledPaid: effectivePolicy.allowScheduledPaid,
        aiExtractionEnabled: effectivePolicy.aiExtractionEnabled,
        allowedProviders: effectivePolicy.allowedProviders,
      },
      "Radar spend controls saved.",
    )) as { providers?: ProviderDiagState } | null;
    if (res?.providers) {
      setProviderDiag(res.providers);
      setPolicyDraft(null);
    }
  }

  return (
    <div className="grid gap-4">
      {/* Summary & Navigation Strip */}
      <section className="panel grid gap-4">
        <div className="row justify-between">
          <div className="row">
            <span className="gtm-badge">
              <Radar className="w-3.5 h-3.5 mr-1" />
              {opportunities.length} Opportunities
            </span>
            <span className="gtm-badge">
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              {metrics.bidReady} Bid / Promoted
            </span>
            <span className="gtm-badge subtle">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" />
              Avg Passport Fit: {metrics.avgScore}/100
            </span>
            <span className="gtm-badge subtle">
              <Clock className="w-3.5 h-3.5 mr-1" />
              {metrics.urgentDeadlines} Due ≤30d
            </span>
            <span className="gtm-badge subtle">
              <Compass className="w-3.5 h-3.5 mr-1" />
              {metrics.activeWatches} Active Monitors
            </span>
          </div>

          <div className="row">
            <button
              type="button"
              disabled={busy || opportunities.length === 0}
              onClick={() =>
                void exec(
                  "match_passport",
                  {},
                  "Re-evaluated opportunities against approved capability passport.",
                )
              }
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Match Approved Passport
            </button>
            <button
              type="button"
              onClick={() => go("knowledge")}
            >
              Passports ({approvedPassports.length} approved)
            </button>
          </div>
        </div>

        {approvedPassports.length === 0 && (
          <div className="gtm-notice row justify-between">
            <span>
              <strong>No approved capability passport found.</strong> Approve a
              capability passport in Knowledge &amp; Graph to unlock verified
              bid eligibility and constraint checks.
            </span>
            <button type="button" onClick={() => go("knowledge")}>
              Open Knowledge &amp; Passports
            </button>
          </div>
        )}

        {notice && <div className="gtm-notice">{notice}</div>}

        <div className="gtm-tabs" role="tablist" aria-label="Radar Views">
          <button
            type="button"
            aria-pressed={tab === "opportunities"}
            onClick={() => setTab("opportunities")}
          >
            <FileText className="w-3.5 h-3.5" />
            Opportunities ({opportunities.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === "map"}
            onClick={() => setTab("map")}
          >
            <Globe2 className="w-3.5 h-3.5" />
            Market Map ({geoStats.countries.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === "search"}
            onClick={() => setTab("search")}
          >
            <Search className="w-3.5 h-3.5" />
            Search &amp; Discover
          </button>
          <button
            type="button"
            aria-pressed={tab === "import"}
            onClick={() => setTab("import")}
          >
            <Upload className="w-3.5 h-3.5" />
            Manual Import
          </button>
          <button
            type="button"
            aria-pressed={tab === "monitors"}
            onClick={() => setTab("monitors")}
          >
            <Calendar className="w-3.5 h-3.5" />
            Scheduled Monitors ({watches.length})
          </button>
          {isAdmin && (
            <button
              type="button"
              aria-pressed={tab === "spend"}
              onClick={() => {
                setTab("spend");
                if (!providerDiag) {
                  void exec("provider_status", {}).then((res) => {
                    const r = res as { providers?: ProviderDiagState } | null;
                    if (r?.providers) setProviderDiag(r.providers);
                  });
                }
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Spend Controls
            </button>
          )}
        </div>
      </section>

      {/* TAB 1: OPPORTUNITIES & WORKBENCH */}
      {tab === "opportunities" && (
        <>
          <section className="panel grid gap-3">
            <div className="row justify-between">
              <h3>Opportunity Pipeline</h3>
              <div className="row">
                <button type="button" onClick={() => setTab("import")}>
                  <Plus className="w-3.5 h-3.5" />
                  Manual Import
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setTab("search")}
                >
                  <Search className="w-3.5 h-3.5" />
                  Run Radar Search
                </button>
              </div>
            </div>

            <div className="fields">
              <label>
                Intelligence Track
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                >
                  <option value="all">All tracks ({opportunities.length})</option>
                  {ALL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Bid Decision
                <select
                  value={filterDecision}
                  onChange={(e) => setFilterDecision(e.target.value)}
                >
                  <option value="all">All decisions</option>
                  <option value="undecided">Undecided</option>
                  <option value="bid">Bid</option>
                  <option value="watch">Watch</option>
                  <option value="no_bid">No-Bid</option>
                </select>
              </label>

              <label>
                Region
                <select
                  value={filterRegion}
                  onChange={(e) => {
                    setFilterRegion(e.target.value);
                    setFilterCountry("all");
                  }}
                >
                  <option value="all">All regions</option>
                  {ALL_REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Filter Text
                <input
                  type="search"
                  placeholder="Title, buyer, requirement, country..."
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                />
              </label>
            </div>

            {filterCountry !== "all" && (
              <div className="row">
                <span className="gtm-badge">Country: {filterCountry}</span>
                <button type="button" onClick={() => setFilterCountry("all")}>
                  Clear country filter
                </button>
              </div>
            )}

            {filteredOpportunities.length === 0 ? (
              <div className="gtm-notice">
                No radar opportunities match these filters. Run a Radar Search,
                add a Scheduled Monitor, or use Manual Source Import to bring in
                RFQs, tenders, problem signals, competitor intel, channel leads,
                or exhibition lists.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Opportunity</th>
                      <th>Track</th>
                      <th>Market</th>
                      <th>Deadline</th>
                      <th>Passport Fit</th>
                      <th>Eligibility</th>
                      <th>Bid Decision</th>
                      <th>Workflow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOpportunities.map((entry) => {
                      const { item, data } = entry;
                      const isSel = selectedEntry?.item.id === item.id;
                      const days = daysUntil(data.deadline);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => {
                            setSelectedId(entry.item.id);
                            syncWorkbenchFromEntry(entry);
                          }}
                          style={{
                            cursor: "pointer",
                            background: isSel ? "var(--surface-muted)" : undefined,
                          }}
                        >
                          <td className="min-w-[220px]">
                            <div className="font-semibold text-[var(--text)]">
                              {item.title}
                            </div>
                            <div className="muted">
                              {data.organization || "Unattributed source"} ·{" "}
                              {data.evidence.length} evidence link(s)
                              {data.estimatedValueInr
                                ? ` · ${formatInr(data.estimatedValueInr)}`
                                : ""}
                            </div>
                          </td>
                          <td>
                            <span className="gtm-badge subtle">
                              {TYPE_LABELS[data.type]}
                            </span>
                          </td>
                          <td>
                            <div className="font-medium">{data.country}</div>
                            <div className="muted">{data.region}</div>
                          </td>
                          <td className="tabular-nums-strict">
                            {data.deadline || "—"}
                            {days !== null && (
                              <div className="muted">
                                {days < 0
                                  ? `${Math.abs(days)}d past`
                                  : days === 0
                                    ? "Due today"
                                    : `${days}d left`}
                              </div>
                            )}
                          </td>
                          <td className="tabular-nums-strict">
                            <span className="gtm-badge">
                              {data.passportMatch.score}/100
                            </span>
                            {data.passportMatch.constraintFlags.length > 0 && (
                              <div className="text-xs text-red-700 mt-1">
                                {data.passportMatch.constraintFlags.length} flag(s)
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="gtm-badge subtle">
                              {data.eligibility.status}
                            </span>
                          </td>
                          <td>
                            <span
                              className={
                                data.bidDecision.decision === "bid"
                                  ? "gtm-badge"
                                  : "gtm-badge subtle"
                              }
                            >
                              {BID_LABELS[data.bidDecision.decision]}
                            </span>
                          </td>
                          <td>
                            {data.promotedTargetId ? (
                              <span className="gtm-badge">Target linked</span>
                            ) : (
                              <span className="muted">{item.status}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Selected Opportunity Detail Workbench (Sibling panel — no nesting) */}
          {selectedEntry && (
            <section className="panel grid gap-4">
              {(() => {
                const { item, data } = selectedEntry;
                const link = safeHref(data.url);
                return (
                  <>
                    <div className="row justify-between items-start">
                      <div className="grid gap-1">
                        <div className="row">
                          <span className="gtm-badge">
                            {TYPE_LABELS[data.type]}
                          </span>
                          <span className="gtm-badge subtle">
                            {data.country} · {data.region}
                            {data.city ? ` (${data.city})` : ""}
                          </span>
                          <span className="gtm-badge subtle">
                            Source: {data.source}
                          </span>
                          {data.deadline && (
                            <span className="gtm-badge">
                              Deadline: {data.deadline}
                            </span>
                          )}
                          {data.estimatedValueInr && (
                            <span className="gtm-badge">
                              Est. {formatInr(data.estimatedValueInr)}
                            </span>
                          )}
                        </div>
                        <h3>{item.title}</h3>
                        <p className="muted">
                          {data.organization ? `${data.organization} — ` : ""}
                          {data.summary || "No summary recorded yet."}
                        </p>
                        {link && (
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            {link}
                          </a>
                        )}
                      </div>

                      <div className="row">
                        {link && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "enrich_url",
                                {
                                  opportunityId: item.id,
                                  mode: "public",
                                  useAi: false,
                                },
                                "Refreshed public URL evidence and re-scored passport match.",
                              )
                            }
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Fetch Public URL
                          </button>
                        )}
                        {link && isAdmin && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "enrich_url",
                                {
                                  opportunityId: item.id,
                                  mode: "firecrawl",
                                  useAi: effectivePolicy.aiExtractionEnabled,
                                },
                                "Scraped URL via Firecrawl and refreshed evidence.",
                              )
                            }
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Firecrawl Scrape
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void exec(
                              "match_passport",
                              { opportunityId: item.id },
                              "Updated capability passport match.",
                            )
                          }
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Re-match Passport
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void exec(
                              "delete_opportunity",
                              { opportunityId: item.id },
                              "Opportunity removed.",
                            ).then((res) => {
                              if (res) setSelectedId("");
                            });
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* Capability Passport Match & Eligibility */}
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="border border-[var(--border)] rounded-xl p-3 bg-[var(--bg)] grid gap-2">
                        <div className="row justify-between">
                          <strong>Approved Capability Passport Match</strong>
                          <span className="gtm-badge tabular-nums-strict">
                            {data.passportMatch.score}/100 ({data.passportMatch.passportCount} approved)
                          </span>
                        </div>
                        <p className="muted">{data.passportMatch.rationale}</p>
                        {data.passportMatch.matchedCapabilities.length > 0 && (
                          <div className="text-xs">
                            <span className="font-semibold">Matched: </span>
                            {data.passportMatch.matchedCapabilities.join(", ")}
                          </div>
                        )}
                        {data.passportMatch.matchedCertifications.length > 0 && (
                          <div className="text-xs">
                            <span className="font-semibold">
                              Certifications:{" "}
                            </span>
                            {data.passportMatch.matchedCertifications.join(", ")}
                          </div>
                        )}
                        {data.passportMatch.constraintFlags.length > 0 && (
                          <div className="gtm-alert text-xs">
                            <div className="font-semibold flex items-center gap-1 mb-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Passport Constraint Flags
                            </div>
                            <ul className="list-disc pl-4">
                              {data.passportMatch.constraintFlags.map((f, i) => (
                                <li key={i}>{f}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {data.passportMatch.gaps.length > 0 && (
                          <div className="text-xs text-[var(--text-muted)]">
                            <span className="font-semibold text-[var(--text)]">
                              Gaps to address:{" "}
                            </span>
                            {data.passportMatch.gaps.slice(0, 5).join(" • ")}
                          </div>
                        )}
                      </div>

                      <div className="border border-[var(--border)] rounded-xl p-3 bg-[var(--bg)] grid gap-2">
                        <div className="row justify-between">
                          <strong>Requirements &amp; Eligibility</strong>
                          <span className="gtm-badge subtle">
                            Status: {data.eligibility.status}
                          </span>
                        </div>
                        {data.eligibility.criteria.length > 0 ? (
                          <div className="text-xs grid gap-1">
                            <div className="font-semibold">
                              Eligibility Criteria ({data.eligibility.met.length}/
                              {data.eligibility.criteria.length} met)
                            </div>
                            <ul className="list-disc pl-4 space-y-0.5">
                              {data.eligibility.criteria.map((c, i) => {
                                const isMet = data.eligibility.met.includes(c);
                                return (
                                  <li
                                    key={i}
                                    className={
                                      isMet
                                        ? "text-[var(--accent)]"
                                        : "text-[var(--text-muted)]"
                                    }
                                  >
                                    {isMet ? "✓ " : "○ "}
                                    {c}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : (
                          <p className="muted">
                            No explicit eligibility clauses extracted yet.
                          </p>
                        )}
                        {data.requirements.length > 0 && (
                          <div className="text-xs grid gap-1">
                            <div className="font-semibold">
                              Scope / Requirements ({data.requirements.length})
                            </div>
                            <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-muted)]">
                              {data.requirements.slice(0, 6).map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Category-Specific Intelligence */}
                    {data.categoryMeta.reverseGtm && (
                      <div className="border border-[var(--border)] rounded-xl p-3 bg-[var(--bg)] grid gap-1 text-xs">
                        <div className="row justify-between">
                          <strong>Reverse GTM Problem Signals</strong>
                          <span className="gtm-badge">
                            Urgency: {data.categoryMeta.reverseGtm.urgency}
                          </span>
                        </div>
                        {data.categoryMeta.reverseGtm.painSignals.length > 0 && (
                          <div>
                            <strong>Pain signals:</strong>{" "}
                            {data.categoryMeta.reverseGtm.painSignals.join(" | ")}
                          </div>
                        )}
                        {data.categoryMeta.reverseGtm.buyerTriggers.length > 0 && (
                          <div>
                            <strong>Buyer triggers:</strong>{" "}
                            {data.categoryMeta.reverseGtm.buyerTriggers.join(" | ")}
                          </div>
                        )}
                      </div>
                    )}

                    {data.categoryMeta.competitor && (
                      <div className="border border-[var(--border)] rounded-xl p-3 bg-[var(--bg)] grid gap-1 text-xs">
                        <strong>Competitor &amp; Lookalike Signals</strong>
                        {data.categoryMeta.competitor.competitorName && (
                          <div>
                            <strong>Competitor:</strong>{" "}
                            {data.categoryMeta.competitor.competitorName}
                          </div>
                        )}
                        {data.categoryMeta.competitor.switchingTriggers.length >
                          0 && (
                          <div>
                            <strong>Switching triggers:</strong>{" "}
                            {data.categoryMeta.competitor.switchingTriggers.join(
                              " | ",
                            )}
                          </div>
                        )}
                        {data.categoryMeta.competitor.lookalikeAttributes.length >
                          0 && (
                          <div>
                            <strong>Lookalike attributes:</strong>{" "}
                            {data.categoryMeta.competitor.lookalikeAttributes.join(
                              " | ",
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {data.categoryMeta.channel && (
                      <div className="border border-[var(--border)] rounded-xl p-3 bg-[var(--bg)] grid gap-1 text-xs">
                        <div className="row justify-between">
                          <strong>Channel &amp; Distributor Profile</strong>
                          <span className="gtm-badge subtle">
                            {data.categoryMeta.channel.partnerType}
                          </span>
                        </div>
                        <div>
                          <strong>Territory:</strong>{" "}
                          {data.categoryMeta.channel.territory || data.country}
                        </div>
                        {data.categoryMeta.channel.channelFitNotes && (
                          <div className="muted">
                            {data.categoryMeta.channel.channelFitNotes}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Evidence-Linked Citations */}
                    <details open>
                      <summary>
                        Evidence-Linked Extractions ({data.evidence.length})
                      </summary>
                      <div className="grid gap-2 mt-2">
                        {data.evidence.map((ev, idx) => {
                          const evHref = safeHref(ev.url);
                          return (
                            <div
                              key={idx}
                              className="border border-[var(--border)] rounded-lg p-2.5 bg-[var(--surface)] text-xs grid gap-1"
                            >
                              <div className="row justify-between">
                                <span className="gtm-badge subtle">
                                  {ev.field}
                                </span>
                                <span className="muted">
                                  {ev.observedAt?.slice(0, 16).replace("T", " ")}
                                </span>
                              </div>
                              <p className="text-[var(--text)]">
                                &ldquo;{ev.quote}&rdquo;
                              </p>
                              {evHref && (
                                <a
                                  href={evHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {evHref}
                                </a>
                              )}
                            </div>
                          );
                        })}

                        <form
                          className="fields pt-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!manualEvQuote.trim()) return;
                            void exec(
                              "update_opportunity",
                              {
                                opportunityId: item.id,
                                evidenceQuote: manualEvQuote,
                                evidenceField: manualEvField,
                              },
                              "Evidence note attached.",
                            ).then((res) => {
                              if (res) setManualEvQuote("");
                            });
                          }}
                        >
                          <label>
                            Field Tag
                            <select
                              value={manualEvField}
                              onChange={(e) => setManualEvField(e.target.value)}
                            >
                              <option value="eligibility">Eligibility</option>
                              <option value="deadline">Deadline</option>
                              <option value="requirements">Requirements</option>
                              <option value="pricing">Budget / Value</option>
                              <option value="analyst_note">Analyst Evidence</option>
                            </select>
                          </label>
                          <label>
                            Add Verbatim Evidence Quote
                            <input
                              type="text"
                              placeholder="Paste verbatim quote from source document..."
                              value={manualEvQuote}
                              onChange={(e) => setManualEvQuote(e.target.value)}
                            />
                          </label>
                          <div className="row items-end">
                            <button type="submit" disabled={busy || !manualEvQuote.trim()}>
                              Attach Evidence
                            </button>
                          </div>
                        </form>
                      </div>
                    </details>

                    {/* Exhibition Pre/Post-Event Workflow */}
                    {data.type === "exhibition" && (
                      <details open>
                        <summary>
                          Exhibition Intelligence Workflow (
                          {PHASE_LABELS[data.categoryMeta.exhibition?.phase || "pre_event"]}
                          )
                        </summary>
                        <form
                          className="grid gap-3 mt-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void exec(
                              "exhibition_workflow",
                              {
                                opportunityId: item.id,
                                phase: exPhase,
                                venue: exVenue,
                                eventDate: exEventDate,
                                boothTargets: splitStrictLines(exBooths),
                                preEventPlan: exPrePlan,
                                postEventFollowUp: exPostPlan,
                                generateTasks: exGenTasks,
                              },
                              "Exhibition workflow updated.",
                            );
                          }}
                        >
                          <div className="fields">
                            <label>
                              Event Phase
                              <select
                                value={exPhase}
                                onChange={(e) =>
                                  setExPhase(e.target.value as ExhibitionPhase)
                                }
                              >
                                <option value="pre_event">Pre-Event Prep</option>
                                <option value="live">Live Event</option>
                                <option value="post_event">
                                  Post-Event Follow-up
                                </option>
                              </select>
                            </label>
                            <label>
                              Event Date
                              <input
                                type="date"
                                value={exEventDate}
                                onChange={(e) => setExEventDate(e.target.value)}
                              />
                            </label>
                            <label>
                              Venue / City
                              <input
                                type="text"
                                value={exVenue}
                                onChange={(e) => setExVenue(e.target.value)}
                                placeholder="e.g. Hannover Messe, Hall 5"
                              />
                            </label>
                          </div>
                          <div className="fields">
                            <label>
                              Priority Exhibitor / Booth Targets (one per line)
                              <textarea
                                rows={3}
                                value={exBooths}
                                onChange={(e) => setExBooths(e.target.value)}
                                placeholder="Acme Robotics - Booth B14&#10;Nordic Automation - Booth C22"
                              />
                            </label>
                            <label>
                              Pre-Event Plan
                              <textarea
                                rows={3}
                                value={exPrePlan}
                                onChange={(e) => setExPrePlan(e.target.value)}
                                placeholder="Pre-book executive briefings, prep technical datasheet..."
                              />
                            </label>
                            <label>
                              Post-Event Follow-up Plan
                              <textarea
                                rows={3}
                                value={exPostPlan}
                                onChange={(e) => setExPostPlan(e.target.value)}
                                placeholder="48h tailored follow-up, capability passport send, demo booking..."
                              />
                            </label>
                          </div>
                          <div className="row justify-between">
                            <label className="row">
                              <input
                                type="checkbox"
                                checked={exGenTasks}
                                onChange={(e) => setExGenTasks(e.target.checked)}
                              />
                              Generate phase action task for staff
                            </label>
                            <button
                              type="submit"
                              className="primary"
                              disabled={busy}
                            >
                              Save Exhibition Workflow
                            </button>
                          </div>
                        </form>
                      </details>
                    )}

                    {/* Bid / No-Bid Decision */}
                    <details open>
                      <summary>
                        Bid / No-Bid Gate ({BID_LABELS[data.bidDecision.decision]})
                      </summary>
                      <form
                        className="grid gap-3 mt-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void exec(
                            "decide_bid",
                            {
                              opportunityId: item.id,
                              decision: bidChoice,
                              rationale: bidRationale,
                              riskFlags: splitStrictLines(bidRiskFlags),
                              requestClientApproval:
                                bidChoice === "bid" && bidRequestApproval,
                              approvalNote:
                                bidChoice === "bid" && bidRequestApproval
                                  ? bidApprovalNote || undefined
                                  : undefined,
                            },
                            `Bid decision saved: ${BID_LABELS[bidChoice]}.`,
                          );
                        }}
                      >
                        <div className="fields">
                          <label>
                            Decision
                            <select
                              value={bidChoice}
                              onChange={(e) =>
                                setBidChoice(e.target.value as BidDecisionValue)
                              }
                            >
                              <option value="bid">Bid / Pursue</option>
                              <option value="watch">Watch / Needs Info</option>
                              <option value="no_bid">No-Bid / Disqualify</option>
                              <option value="undecided">Undecided</option>
                            </select>
                          </label>
                          <label>
                            Internal Analyst Rationale (staff-only)
                            <input
                              type="text"
                              required
                              minLength={3}
                              placeholder="Internal assessment based on passport fit, eligibility & timeline..."
                              value={bidRationale}
                              onChange={(e) => setBidRationale(e.target.value)}
                            />
                          </label>
                          <label>
                            Risk Flags (staff-only, one per line)
                            <textarea
                              rows={2}
                              placeholder="Tight deadline, EMD requirement, local partner needed..."
                              value={bidRiskFlags}
                              onChange={(e) => setBidRiskFlags(e.target.value)}
                            />
                          </label>
                        </div>
                        {bidChoice === "bid" && bidRequestApproval && (
                          <label>
                            Client-Facing Approval Request Note (shown in Client Portal)
                            <input
                              type="text"
                              placeholder="Client-safe explanation of what they are approving (no internal analyst notes)..."
                              value={bidApprovalNote}
                              onChange={(e) => setBidApprovalNote(e.target.value)}
                            />
                          </label>
                        )}
                        <div className="row justify-between">
                          <label className="row">
                            <input
                              type="checkbox"
                              checked={bidRequestApproval}
                              disabled={bidChoice !== "bid"}
                              onChange={(e) =>
                                setBidRequestApproval(e.target.checked)
                              }
                            />
                            Send client-facing bid approval request to portal
                          </label>
                          <button
                            type="submit"
                            className="primary"
                            disabled={busy || bidRationale.trim().length < 3}
                          >
                            Record Bid Decision
                          </button>
                        </div>
                        {data.bidDecision.decidedAt && (
                          <div className="muted">
                            Last decided by {data.bidDecision.decidedBy} on{" "}
                            {data.bidDecision.decidedAt.slice(0, 16).replace("T", " ")}
                          </div>
                        )}
                      </form>
                    </details>

                    {/* Opportunity -> Target & Action Workflows */}
                    <div className="grid gap-3 md:grid-cols-2">
                      <details open>
                        <summary>Promote to Campaign Target</summary>
                        <form
                          className="grid gap-2.5 mt-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void exec(
                              "promote_target",
                              {
                                opportunityId: item.id,
                                company: promoteCompany || undefined,
                                source: promoteSource || undefined,
                                buyer: promoteBuyer || undefined,
                                next: promoteNext || undefined,
                                createSignal: true,
                                createScore: true,
                                createTask: promoteCreateTask,
                                taskOwner:
                                  service.mode === "assisted"
                                    ? promoteTaskOwner
                                    : "staff",
                              },
                              "Promoted opportunity to campaign target with linked signal & score.",
                            );
                          }}
                        >
                          <label>
                            Target Company / Account
                            <input
                              type="text"
                              value={promoteCompany}
                              onChange={(e) => setPromoteCompany(e.target.value)}
                              placeholder={data.organization || item.title}
                            />
                          </label>
                          <label>
                            Target HTTPS URL (required for campaign target)
                            <input
                              type="url"
                              required
                              value={promoteSource}
                              onChange={(e) => setPromoteSource(e.target.value)}
                              placeholder="https://company-or-tender-portal.com"
                            />
                          </label>
                          <label>
                            Target Buyer / Contact (optional)
                            <input
                              type="text"
                              value={promoteBuyer}
                              onChange={(e) => setPromoteBuyer(e.target.value)}
                              placeholder="VP Procurement / Plant Head"
                            />
                          </label>
                          <label>
                            Next Step
                            <input
                              type="text"
                              value={promoteNext}
                              onChange={(e) => setPromoteNext(e.target.value)}
                            />
                          </label>
                          <div className="row">
                            <label className="row">
                              <input
                                type="checkbox"
                                checked={promoteCreateTask}
                                onChange={(e) =>
                                  setPromoteCreateTask(e.target.checked)
                                }
                              />
                              Create follow-up task
                            </label>
                            {promoteCreateTask && service.mode === "assisted" && (
                              <select
                                value={promoteTaskOwner}
                                onChange={(e) =>
                                  setPromoteTaskOwner(
                                    e.target.value as "staff" | "client",
                                  )
                                }
                                style={{ width: "auto" }}
                              >
                                <option value="staff">Staff task</option>
                                <option value="client">Client task (Assisted)</option>
                              </select>
                            )}
                          </div>
                          <div className="row justify-between">
                            <button
                              type="submit"
                              className="primary"
                              disabled={busy}
                            >
                              <TargetIcon className="w-3.5 h-3.5" />
                              {data.promotedTargetId
                                ? "Sync Linked Target"
                                : "Promote to Target"}
                            </button>
                            {data.promotedTargetId && (
                              <button
                                type="button"
                                onClick={() => go("discover")}
                              >
                                View in Discover
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </form>
                      </details>

                      <details open>
                        <summary>Create Action / Approval / Deal</summary>
                        <form
                          className="grid gap-2.5 mt-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const dv = actionDealValue.trim()
                              ? Math.round(
                                  Number(actionDealValue.replace(/,/g, "")),
                                )
                              : undefined;
                            void exec(
                              "create_action",
                              {
                                opportunityId: item.id,
                                actionKind,
                                title: actionTitle || undefined,
                                note: actionNote,
                                copy:
                                  actionKind === "approval" && actionCopy.trim()
                                    ? actionCopy
                                    : undefined,
                                owner:
                                  service.mode === "assisted"
                                    ? actionOwner
                                    : "staff",
                                dealValueInr:
                                  dv !== undefined && Number.isFinite(dv)
                                    ? dv
                                    : undefined,
                              },
                              `Created ${actionKind} linked to this opportunity.`,
                            ).then((res) => {
                              if (res) {
                                setActionTitle("");
                                setActionNote("");
                                setActionCopy("");
                              }
                            });
                          }}
                        >
                          <div className="fields">
                            <label>
                              Workflow Action
                              <select
                                value={actionKind}
                                onChange={(e) =>
                                  setActionKind(
                                    e.target.value as "task" | "approval" | "deal",
                                  )
                                }
                              >
                                <option value="task">Operational Task</option>
                                <option value="approval">
                                  Client Approval Request
                                </option>
                                <option value="deal">
                                  Open Sourced Deal (RFQ)
                                </option>
                              </select>
                            </label>
                            {actionKind === "task" && (
                              <label>
                                Assignee
                                <select
                                  value={
                                    service.mode === "assisted"
                                      ? actionOwner
                                      : "staff"
                                  }
                                  onChange={(e) =>
                                    setActionOwner(
                                      e.target.value as "staff" | "client",
                                    )
                                  }
                                  disabled={service.mode !== "assisted"}
                                >
                                  <option value="staff">Marvoz Staff</option>
                                  {service.mode === "assisted" && (
                                    <option value="client">
                                      Client (Assisted)
                                    </option>
                                  )}
                                </select>
                              </label>
                            )}
                            {actionKind === "deal" && (
                              <label>
                                Estimated Deal Value (INR)
                                <input
                                  type="number"
                                  min={0}
                                  placeholder={String(
                                    data.estimatedValueInr ?? 0,
                                  )}
                                  value={actionDealValue}
                                  onChange={(e) =>
                                    setActionDealValue(e.target.value)
                                  }
                                />
                              </label>
                            )}
                          </div>
                          <label>
                            Action Title (optional)
                            <input
                              type="text"
                              value={actionTitle}
                              onChange={(e) => setActionTitle(e.target.value)}
                              placeholder={`Default: ${item.title.slice(0, 60)}`}
                            />
                          </label>
                          <label>
                            {actionKind === "approval"
                              ? "Client-Facing Request Note (shown in Client Portal)"
                              : "Notes / Instructions"}
                            <textarea
                              rows={2}
                              value={actionNote}
                              onChange={(e) => setActionNote(e.target.value)}
                              placeholder={
                                actionKind === "approval"
                                  ? "Client-safe explanation of the approval request (no internal analyst notes)..."
                                  : "Context, deliverables, or next steps..."
                              }
                            />
                          </label>
                          {actionKind === "approval" && (
                            <label>
                              Client-Facing Opportunity Summary (optional override)
                              <textarea
                                rows={2}
                                value={actionCopy}
                                onChange={(e) => setActionCopy(e.target.value)}
                                placeholder="Leave blank to auto-generate a clean client-safe summary of title, market, deadline & scope."
                              />
                            </label>
                          )}
                          <div className="row justify-between">
                            <button type="submit" disabled={busy}>
                              Create {actionKind}
                            </button>
                            <div className="row">
                              {data.promotedDealId && (
                                <button
                                  type="button"
                                  onClick={() => go("sales")}
                                >
                                  Sales
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {data.promotedApprovalId && (
                                <button
                                  type="button"
                                  onClick={() => go("delivery")}
                                >
                                  Approvals
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </form>
                      </details>
                    </div>
                  </>
                );
              })()}
            </section>
          )}
        </>
      )}

      {/* TAB 2: MARKET OPPORTUNITY GEOGRAPHIC MAP */}
      {tab === "map" && (
        <>
          <section className="panel grid gap-3">
            <div className="row justify-between">
              <div>
                <h3>Market Opportunity Geographic Map</h3>
                <p className="muted">
                  Click any country hotspot to drill directly into opportunities
                  for that market. Marker radius scales with opportunity count.
                </p>
              </div>
              <div className="row">
                <span className="gtm-badge">Forest: Bid-Ready</span>
                <span className="gtm-badge subtle">Sage: Active Pipeline</span>
              </div>
            </div>

            <div className="border border-[var(--border)] rounded-xl bg-[var(--bg)] p-3 overflow-x-auto">
              <svg
                viewBox="0 0 960 430"
                className="w-full h-auto min-w-[640px]"
                role="img"
                aria-label="Global market opportunity geographic map"
              >
                {/* Subtle graticule */}
                <g stroke="var(--border)" strokeWidth="0.8" strokeDasharray="3 4">
                  <line x1="0" y1="110" x2="960" y2="110" />
                  <line x1="0" y1="215" x2="960" y2="215" />
                  <line x1="0" y1="320" x2="960" y2="320" />
                  <line x1="240" y1="0" x2="240" y2="430" />
                  <line x1="480" y1="0" x2="480" y2="430" />
                  <line x1="720" y1="0" x2="720" y2="430" />
                </g>

                {/* Simplified geographic landmass silhouettes */}
                <g
                  fill="var(--surface)"
                  stroke="var(--border)"
                  strokeWidth="1.2"
                >
                  {/* North America */}
                  <path d="M85,68 L260,55 L295,112 L245,175 L205,212 L162,196 L128,150 L78,108 Z" />
                  {/* South America */}
                  <path d="M248,232 L322,248 L355,295 L312,388 L272,385 L254,312 L238,265 Z" />
                  {/* Europe */}
                  <path d="M438,76 L548,68 L565,126 L530,156 L472,162 L438,142 Z" />
                  {/* Africa */}
                  <path d="M448,175 L548,172 L592,228 L552,348 L508,354 L478,278 L442,232 Z" />
                  {/* Middle East & Asia */}
                  <path d="M555,148 L630,150 L642,216 L588,225 L558,195 Z" />
                  <path d="M565,72 L840,78 L868,158 L810,218 L732,245 L675,248 L642,198 L568,142 Z" />
                  {/* SE Asia islands */}
                  <path d="M735,260 L805,266 L812,282 L738,278 Z" />
                  {/* Australia */}
                  <path d="M768,302 L862,298 L882,356 L812,368 L766,342 Z" />
                </g>

                {/* Region labels */}
                <g
                  fill="var(--text-muted)"
                  fontSize="10"
                  fontWeight="600"
                  opacity="0.7"
                >
                  <text x="145" y="135">NORTH AMERICA</text>
                  <text x="275" y="330">LATAM</text>
                  <text x="470" y="96">EUROPE</text>
                  <text x="485" y="290">AFRICA</text>
                  <text x="562" y="170">MEA</text>
                  <text x="665" y="190">INDIA</text>
                  <text x="765" y="135">APAC</text>
                </g>

                {/* Country Opportunity Hotspots */}
                {geoStats.countries.map((c) => {
                  const r = Math.min(26, 9 + Math.sqrt(c.count) * 5);
                  const fill =
                    c.bidCount > 0 ? "var(--accent)" : "var(--sage, #5a8272)";
                  return (
                    <g
                      key={c.code}
                      style={{ cursor: "pointer" }}
                      onClick={() => {
                        setFilterCountry(c.code);
                        setFilterRegion("all");
                        setTab("opportunities");
                      }}
                    >
                      <title>
                        {`${c.name} (${c.code}): ${c.count} opp(s), ${c.bidCount} bid-ready, avg fit ${Math.round(c.scoreSum / c.count)}/100`}
                      </title>
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={r + 5}
                        fill={fill}
                        opacity={0.18}
                      />
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={r}
                        fill={fill}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                      <text
                        x={c.x}
                        y={c.y + 4}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="10.5"
                        fontWeight="700"
                      >
                        {c.count}
                      </text>
                      <text
                        x={c.x}
                        y={c.y + r + 12}
                        textAnchor="middle"
                        fill="var(--text)"
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {c.code}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          <section className="panel grid gap-3">
            <h3>Regional Coverage Breakdown</h3>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>Region</th>
                    <th>Opportunities</th>
                    <th>Bid / Promoted</th>
                    <th>Avg Passport Fit</th>
                    <th>Est. Pipeline (INR)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {geoStats.regions.map((r) => (
                    <tr key={r.region}>
                      <td className="font-semibold">{r.region}</td>
                      <td className="tabular-nums-strict">{r.count}</td>
                      <td className="tabular-nums-strict">{r.bidCount}</td>
                      <td className="tabular-nums-strict">{r.avgScore}/100</td>
                      <td className="tabular-nums-strict">
                        {formatInr(r.valueInr || null)}
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={r.count === 0}
                          onClick={() => {
                            setFilterRegion(r.region);
                            setFilterCountry("all");
                            setTab("opportunities");
                          }}
                        >
                          View {r.count}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* TAB 3: SEARCH & DISCOVER */}
      {tab === "search" && (
        <section className="panel grid gap-4">
          <div className="grid gap-1">
            <h3>Multi-Track Radar Search</h3>
            <p className="muted">
              Search live web providers (Exa, SerpApi, Firecrawl) under spend
              controls, or scan explicit public tender/feed URLs at $0 cost.
            </p>
          </div>

          {!isAdmin && (
            <div className="gtm-notice">
              Managers can run $0 <strong>Public URL</strong> scans and Manual
              Source Imports. Paid web provider searches require Administrator
              authorization.
            </div>
          )}

          <div className="row">
            <span className="muted">Quick query presets:</span>
            {ALL_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={searchCategory === t}
                onClick={() => applyQueryPreset(t)}
              >
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>

          <form className="grid gap-3" onSubmit={handleSearchSubmit}>
            <div className="fields">
              <label>
                Intelligence Track
                <select
                  value={searchCategory}
                  onChange={(e) =>
                    setSearchCategory(e.target.value as OpportunityType)
                  }
                >
                  {ALL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Provider Mode
                <select
                  value={searchProvider}
                  onChange={(e) =>
                    setSearchProvider(e.target.value as RadarProvider)
                  }
                >
                  {isAdmin && <option value="auto">Auto (Configured Paid Provider)</option>}
                  {isAdmin && <option value="exa">Exa Neural Search</option>}
                  {isAdmin && <option value="serpapi">SerpApi Google Search</option>}
                  {isAdmin && <option value="firecrawl">Firecrawl Search</option>}
                  <option value="public_url">Public URL / RSS Scan ($0)</option>
                </select>
              </label>

              <label>
                Target Country / Market (optional)
                <input
                  type="text"
                  placeholder="IN, US, DE, AE, SG..."
                  value={searchCountry}
                  onChange={(e) => setSearchCountry(e.target.value)}
                />
              </label>

              <label>
                Max Results
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={searchMaxResults}
                  onChange={(e) =>
                    setSearchMaxResults(
                      Math.max(1, Math.min(20, Number(e.target.value) || 8)),
                    )
                  }
                />
              </label>
            </div>

            <label>
              Search Query
              <input
                type="text"
                required
                minLength={2}
                placeholder="e.g. robotics vision inspection RFQ tender India OR automotive tier-1 automation expansion"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>

            {searchProvider === "public_url" ? (
              <label>
                Public Portal / RSS / Atom / Notice URLs (one per line)
                <textarea
                  rows={4}
                  required
                  placeholder="https://example.gov/tenders.xml&#10;https://expo.example.com/exhibitors"
                  value={searchPublicUrls}
                  onChange={(e) => setSearchPublicUrls(e.target.value)}
                />
              </label>
            ) : (
              <label>
                Restrict to Domains (optional, comma-separated)
                <input
                  type="text"
                  placeholder="gem.gov.in, ted.europa.eu, sam.gov, ungm.org"
                  value={searchDomains}
                  onChange={(e) => setSearchDomains(e.target.value)}
                />
              </label>
            )}

            <div className="row justify-between">
              {isAdmin && searchProvider !== "public_url" ? (
                <label className="row">
                  <input
                    type="checkbox"
                    checked={searchUseAi}
                    disabled={!effectivePolicy.aiExtractionEnabled}
                    onChange={(e) => setSearchUseAi(e.target.checked)}
                  />
                  Use AI evidence extraction (grounded in approved Knowledge
                  {!effectivePolicy.aiExtractionEnabled
                    ? " — enable in Spend Controls"
                    : ""}
                  )
                </label>
              ) : (
                <span className="muted">
                  Deterministic evidence extraction &amp; approved passport
                  matching run automatically.
                </span>
              )}
              <button
                type="submit"
                className="primary"
                disabled={busy || searchQuery.trim().length < 2}
              >
                <Search className="w-3.5 h-3.5" />
                Run Radar Search
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 4: EXPLICIT MANUAL SOURCE IMPORT */}
      {tab === "import" && (
        <section className="panel grid gap-4">
          <div className="grid gap-1">
            <h3>Explicit Manual Source Import</h3>
            <p className="muted">
              Import RFQs, tender PDFs (pasted text), exhibitor CSV lists,
              distributor directories, or public portal URLs with zero paid API
              spend. Every import extracts evidence links and scores against the
              approved capability passport.
            </p>
          </div>

          <div className="row">
            <button
              type="button"
              aria-pressed={importMode === "text"}
              onClick={() => setImportMode("text")}
            >
              Paste Notice / CSV / RSS
            </button>
            <button
              type="button"
              aria-pressed={importMode === "url"}
              onClick={() => setImportMode("url")}
            >
              Fetch Public URLs
            </button>
            <button
              type="button"
              aria-pressed={importMode === "structured"}
              onClick={() => setImportMode("structured")}
            >
              Structured Analyst Entry
            </button>
          </div>

          <form className="grid gap-3" onSubmit={handleImportSubmit}>
            <div className="fields">
              <label>
                Intelligence Track
                <select
                  value={importCategory}
                  onChange={(e) =>
                    setImportCategory(e.target.value as OpportunityType)
                  }
                >
                  {ALL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Organization / Issuer / Exhibitor
                <input
                  type="text"
                  placeholder="Buyer, issuer, competitor, or partner name"
                  value={importOrg}
                  onChange={(e) => setImportOrg(e.target.value)}
                />
              </label>

              <label>
                Country / Market
                <input
                  type="text"
                  placeholder="IN, US, DE, AE, SG..."
                  value={importCountry}
                  onChange={(e) => setImportCountry(e.target.value)}
                />
              </label>
            </div>

            {importMode === "url" && (
              <>
                <label>
                  Public Source URLs (one per line, up to 10)
                  <textarea
                    rows={4}
                    required
                    placeholder="https://portal.example.com/tender/2026-441&#10;https://expo.example.com/exhibitor-feed.xml"
                    value={importUrls}
                    onChange={(e) => setImportUrls(e.target.value)}
                  />
                </label>
                <label>
                  Analyst Context Notes (optional)
                  <textarea
                    rows={2}
                    placeholder="Why this source matters or specific scope notes..."
                    value={importNotes}
                    onChange={(e) => setImportNotes(e.target.value)}
                  />
                </label>
              </>
            )}

            {importMode === "text" && (
              <>
                <div className="fields">
                  <label>
                    Input Format
                    <select
                      value={importFormat}
                      onChange={(e) =>
                        setImportFormat(
                          e.target.value as "auto" | "notice" | "csv" | "rss",
                        )
                      }
                    >
                      <option value="auto">Auto-detect (Notice / CSV / RSS)</option>
                      <option value="notice">Single Tender / RFQ / Article Notice</option>
                      <option value="csv">CSV / TSV Batch (Exhibitors, Distributors, Leads)</option>
                      <option value="rss">RSS / Atom XML</option>
                    </select>
                  </label>
                  <label>
                    Source URL (optional)
                    <input
                      type="url"
                      placeholder="https://..."
                      value={importSourceUrl}
                      onChange={(e) => setImportSourceUrl(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Source Content
                  <textarea
                    rows={7}
                    required
                    minLength={10}
                    placeholder={
                      importFormat === "csv"
                        ? "title,organization,url,country,deadline,requirements\nAutomated Vision QA RFQ,Bharat Motors,https://example.com/rfq1,IN,2027-02-15,ISO 9001; On-site installation"
                        : "Paste tender notice, RFQ scope, eligibility criteria, submission deadline, or buyer problem excerpt..."
                    }
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                  />
                </label>
              </>
            )}

            {importMode === "structured" && (
              <>
                <div className="fields">
                  <label>
                    Opportunity Title
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={importTitle}
                      onChange={(e) => setImportTitle(e.target.value)}
                      placeholder="Supply & commissioning of robotic palletizer..."
                    />
                  </label>
                  <label>
                    Source URL
                    <input
                      type="url"
                      value={importSourceUrl}
                      onChange={(e) => setImportSourceUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </label>
                  <label>
                    City
                    <input
                      type="text"
                      value={importCity}
                      onChange={(e) => setImportCity(e.target.value)}
                      placeholder="Pune, Munich, Dubai..."
                    />
                  </label>
                  <label>
                    Deadline (ISO date)
                    <input
                      type="date"
                      value={importDeadline}
                      onChange={(e) => setImportDeadline(e.target.value)}
                    />
                  </label>
                  <label>
                    Estimated Value (INR)
                    <input
                      type="number"
                      min={0}
                      value={importValueInr}
                      onChange={(e) => setImportValueInr(e.target.value)}
                      placeholder="e.g. 4500000"
                    />
                  </label>
                </div>
                <label>
                  Mandatory Verbatim Evidence Quote
                  <textarea
                    rows={2}
                    required
                    minLength={4}
                    value={importQuote}
                    onChange={(e) => setImportQuote(e.target.value)}
                    placeholder="Direct quote from source document substantiating this opportunity..."
                  />
                </label>
                <div className="fields">
                  <label>
                    Requirements (one per line)
                    <textarea
                      rows={3}
                      value={importReqs}
                      onChange={(e) => setImportReqs(e.target.value)}
                    />
                  </label>
                  <label>
                    Eligibility Criteria (one per line)
                    <textarea
                      rows={3}
                      value={importElig}
                      onChange={(e) => setImportElig(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Summary
                  <textarea
                    rows={2}
                    value={importNotes}
                    onChange={(e) => setImportNotes(e.target.value)}
                  />
                </label>
              </>
            )}

            <div className="row justify-end">
              <button type="submit" className="primary" disabled={busy}>
                <Upload className="w-3.5 h-3.5" />
                Import &amp; Match Passport
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 5: SCHEDULED MONITORS */}
      {tab === "monitors" && (
        <>
          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h3>Add Scheduled Radar Monitor</h3>
              <p className="muted">
                Scheduled ticks run automatically via the background worker with
                zero default cost. Public URL / RSS monitors run free; paid web
                monitors only execute when explicitly authorized by an
                administrator and permitted in Spend Controls.
              </p>
            </div>

            <form className="grid gap-3" onSubmit={handleWatchSubmit}>
              <div className="fields">
                <label>
                  Monitor Name
                  <input
                    type="text"
                    required
                    minLength={2}
                    placeholder="e.g. India EV Assembly RFQs"
                    value={watchTitle}
                    onChange={(e) => setWatchTitle(e.target.value)}
                  />
                </label>

                <label>
                  Intelligence Track
                  <select
                    value={watchCategory}
                    onChange={(e) =>
                      setWatchCategory(e.target.value as OpportunityType)
                    }
                  >
                    {ALL_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Source Mode
                  <select
                    value={watchSourceMode}
                    onChange={(e) =>
                      setWatchSourceMode(e.target.value as RadarProvider)
                    }
                  >
                    <option value="public_url">Public URL / RSS Feed ($0)</option>
                    {isAdmin && <option value="auto">Auto Paid Provider</option>}
                    {isAdmin && <option value="exa">Exa Search (Paid)</option>}
                    {isAdmin && <option value="serpapi">SerpApi Google (Paid)</option>}
                    {isAdmin && <option value="firecrawl">Firecrawl Search (Paid)</option>}
                  </select>
                </label>

                <label>
                  Cadence (hours)
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={watchCadence}
                    onChange={(e) =>
                      setWatchCadence(
                        Math.max(1, Math.min(720, Number(e.target.value) || 24)),
                      )
                    }
                  />
                </label>

                <label>
                  Country Focus (optional)
                  <input
                    type="text"
                    placeholder="IN, DE, US..."
                    value={watchCountry}
                    onChange={(e) => setWatchCountry(e.target.value)}
                  />
                </label>
              </div>

              <label>
                Search / Filter Query
                <input
                  type="text"
                  required={watchSourceMode !== "public_url"}
                  placeholder="Keywords to query or filter public feeds..."
                  value={watchQuery}
                  onChange={(e) => setWatchQuery(e.target.value)}
                />
              </label>

              {watchSourceMode === "public_url" ? (
                <label>
                  Public Feed / Tender Page URLs (one per line)
                  <textarea
                    rows={3}
                    required
                    placeholder="https://example.gov/tenders.xml"
                    value={watchUrls}
                    onChange={(e) => setWatchUrls(e.target.value)}
                  />
                </label>
              ) : (
                <label>
                  Include Domains (optional, comma-separated)
                  <input
                    type="text"
                    placeholder="gem.gov.in, ted.europa.eu"
                    value={watchDomains}
                    onChange={(e) => setWatchDomains(e.target.value)}
                  />
                </label>
              )}

              <div className="row justify-between">
                {isAdmin && watchSourceMode !== "public_url" ? (
                  <div className="row">
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={watchPaidAuth}
                        onChange={(e) => setWatchPaidAuth(e.target.checked)}
                      />
                      Admin-authorize paid scheduled execution
                    </label>
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={watchUseAi}
                        disabled={!watchPaidAuth}
                        onChange={(e) => setWatchUseAi(e.target.checked)}
                      />
                      Enable AI extraction
                    </label>
                  </div>
                ) : (
                  <span className="muted">
                    $0 public URL monitor — runs automatically on schedule.
                  </span>
                )}
                <button type="submit" className="primary" disabled={busy}>
                  <Plus className="w-3.5 h-3.5" />
                  Save Monitor
                </button>
              </div>
            </form>
          </section>

          <section className="panel grid gap-3">
            <h3>Active &amp; Paused Monitors ({watches.length})</h3>
            {watches.length === 0 ? (
              <p className="muted">No scheduled radar monitors configured yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Monitor</th>
                      <th>Track</th>
                      <th>Source &amp; Auth</th>
                      <th>Cadence / Next</th>
                      <th>Last Status</th>
                      <th>Found</th>
                      <th>Controls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {watches.map(({ item, data }) => {
                      const active = item.status === "active";
                      return (
                        <tr key={item.id}>
                          <td>
                            <div className="font-semibold">{item.title}</div>
                            <div className="muted">
                              {data.query || data.urls[0] || "—"}
                            </div>
                          </td>
                          <td>
                            <span className="gtm-badge subtle">
                              {TYPE_LABELS[data.category]}
                            </span>
                          </td>
                          <td>
                            <div>{data.sourceMode}</div>
                            <div className="muted">
                              {data.sourceMode === "public_url"
                                ? "$0 public"
                                : data.paidAuthorized
                                  ? "Admin paid-auth"
                                  : "Manual / unauth"}
                            </div>
                          </td>
                          <td className="tabular-nums-strict">
                            Every {data.cadenceHours}h
                            <div className="muted">
                              {item.due
                                ? item.due.slice(0, 16).replace("T", " ")
                                : "Paused"}
                            </div>
                          </td>
                          <td>
                            <span className="gtm-badge subtle">
                              {data.lastStatus}
                            </span>
                            {data.lastMessage && (
                              <div className="muted max-w-[220px] truncate">
                                {data.lastMessage}
                              </div>
                            )}
                          </td>
                          <td className="tabular-nums-strict">
                            {data.totalFoundCount} total ({data.runCount} runs)
                          </td>
                          <td>
                            <div className="row">
                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  (data.sourceMode !== "public_url" && !isAdmin)
                                }
                                onClick={() =>
                                  void exec(
                                    "run_watch",
                                    { watchId: item.id },
                                    `Executed monitor "${item.title}".`,
                                  )
                                }
                              >
                                <Play className="w-3.5 h-3.5" />
                                Run
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "toggle_watch",
                                    { watchId: item.id, active: !active },
                                    active
                                      ? "Monitor paused."
                                      : "Monitor resumed.",
                                  )
                                }
                              >
                                {active ? (
                                  <>
                                    <Pause className="w-3.5 h-3.5" />
                                    Pause
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3.5 h-3.5" />
                                    Resume
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "delete_watch",
                                    { watchId: item.id },
                                    "Monitor deleted.",
                                  )
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 6: ADMIN SPEND CONTROLS & PROVIDER DIAGNOSTICS */}
      {tab === "spend" && isAdmin && (
        <>
          <section className="panel grid gap-4">
            <div className="row justify-between">
              <div>
                <h3>Radar Spend Controls &amp; Provider Governance</h3>
                <p className="muted">
                  Hard per-client daily and monthly ceilings enforced server-side
                  before every paid Exa, SerpApi, Firecrawl, or Gemini call.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void exec("provider_status", {}).then((res) => {
                    const r = res as { providers?: ProviderDiagState } | null;
                    if (r?.providers) setProviderDiag(r.providers);
                  })
                }
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Vault Keys
              </button>
            </div>

            <div className="row">
              <span className="gtm-badge tabular-nums-strict">
                Today: {spendStats.dailyCalls}/{effectivePolicy.dailyCallCap}{" "}
                calls · ${spendStats.dailyUsd.toFixed(2)}/$
                {effectivePolicy.dailyUsdCap.toFixed(2)}
              </span>
              <span className="gtm-badge subtle tabular-nums-strict">
                Month: {spendStats.monthlyCalls}/{effectivePolicy.monthlyCallCap}{" "}
                calls · ${spendStats.monthlyUsd.toFixed(2)}/$
                {effectivePolicy.monthlyUsdCap.toFixed(2)}
              </span>
              {providerDiag && (
                <>
                  <span className="gtm-badge subtle">
                    Exa: {providerDiag.exa ? "Key Set" : "Not Set"}
                  </span>
                  <span className="gtm-badge subtle">
                    SerpApi: {providerDiag.serpapi ? "Key Set" : "Not Set"}
                  </span>
                  <span className="gtm-badge subtle">
                    Firecrawl: {providerDiag.firecrawl ? "Key Set" : "Not Set"}
                  </span>
                  <span className="gtm-badge subtle">
                    Gemini: {providerDiag.gemini ? "Key Set" : "Not Set"}
                  </span>
                </>
              )}
            </div>

            <form className="grid gap-3" onSubmit={handleSavePolicy}>
              <div className="fields">
                <label>
                  Daily Call Cap
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={effectivePolicy.dailyCallCap}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        dailyCallCap: Math.max(
                          0,
                          Math.min(500, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Monthly Call Cap
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={effectivePolicy.monthlyCallCap}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        monthlyCallCap: Math.max(
                          0,
                          Math.min(10000, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Daily USD Cap
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    max={1000}
                    value={effectivePolicy.dailyUsdCap}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        dailyUsdCap: Math.max(
                          0,
                          Math.min(1000, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Monthly USD Cap
                  <input
                    type="number"
                    step="1"
                    min={0}
                    max={10000}
                    value={effectivePolicy.monthlyUsdCap}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        monthlyUsdCap: Math.max(
                          0,
                          Math.min(10000, Number(e.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>
              </div>

              <div className="row">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={effectivePolicy.paused}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        paused: e.target.checked,
                      })
                    }
                  />
                  Pause all paid Radar calls (kill switch)
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={effectivePolicy.allowScheduledPaid}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        allowScheduledPaid: e.target.checked,
                      })
                    }
                  />
                  Allow admin-authorized scheduled paid monitors
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={effectivePolicy.aiExtractionEnabled}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...effectivePolicy,
                        aiExtractionEnabled: e.target.checked,
                      })
                    }
                  />
                  Allow Gemini AI extraction (grounded in approved knowledge)
                </label>
              </div>

              <div className="row">
                <span className="font-medium text-xs">Allowed Paid Providers:</span>
                {PAID_PROVIDER_LIST.map((prov) => {
                  const checked = effectivePolicy.allowedProviders.includes(prov);
                  return (
                    <label key={prov} className="row">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...effectivePolicy.allowedProviders, prov]
                            : effectivePolicy.allowedProviders.filter(
                                (p) => p !== prov,
                              );
                          setPolicyDraft({
                            ...effectivePolicy,
                            allowedProviders: next,
                          });
                        }}
                      />
                      {prov}
                    </label>
                  );
                })}
              </div>

              <div className="row justify-end">
                <button type="submit" className="primary" disabled={busy}>
                  Save Spend Controls
                </button>
              </div>
            </form>
          </section>

          <section className="panel grid gap-3">
            <h3>Recent Radar Spend Ledger ({spendEntries.length})</h3>
            {spendEntries.length === 0 ? (
              <p className="muted">No paid radar provider calls recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Provider</th>
                      <th>Mode</th>
                      <th>Actor</th>
                      <th>Query / Target</th>
                      <th>Est. USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spendEntries.slice(0, 30).map(({ item, data }) => (
                      <tr key={item.id}>
                        <td className="tabular-nums-strict">
                          {(data.at || item.createdAt)
                            .slice(0, 16)
                            .replace("T", " ")}
                        </td>
                        <td>{data.provider || "—"}</td>
                        <td>{data.mode || "—"}</td>
                        <td>{data.actor || "—"}</td>
                        <td className="max-w-[260px] truncate">
                          {data.query || item.title}
                        </td>
                        <td className="tabular-nums-strict">
                          ${Number(data.costUsd || 0).toFixed(4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
