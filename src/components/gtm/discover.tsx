"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CommitteeRole,
  DiscoverStatusSnapshot,
  ScoreConfig,
  SeniorityLevel,
  SignalCategory,
} from "@/lib/gtm/discover";
import type { Item, PanelProps } from "@/lib/gtm/model";

type SubTab = "search" | "committee" | "signals" | "scoring" | "dormant";

const SIGNAL_CATEGORY_OPTIONS: Array<{ value: SignalCategory; label: string }> = [
  { value: "hiring", label: "Hiring" },
  { value: "funding", label: "Funding" },
  { value: "expansion", label: "Expansion" },
  { value: "leadership", label: "Leadership" },
  { value: "product", label: "Product / Cert" },
  { value: "tech_stack", label: "Tech Stack" },
  { value: "rfp_tender", label: "RFP / Tender" },
  { value: "dormant_recovery", label: "Dormant Recovery" },
  { value: "staleness", label: "Staleness" },
  { value: "market", label: "Market" },
];

const COMMITTEE_ROLE_OPTIONS: Array<{ value: CommitteeRole; label: string }> = [
  { value: "economic_buyer", label: "Economic Buyer" },
  { value: "champion", label: "Champion" },
  { value: "technical_evaluator", label: "Technical Evaluator" },
  { value: "executive_sponsor", label: "Executive Sponsor" },
  { value: "procurement", label: "Procurement / Blocker" },
  { value: "influencer", label: "Influencer" },
];

const SENIORITY_OPTIONS: Array<{ value: SeniorityLevel; label: string }> = [
  { value: "c_level", label: "C-Level / Founder" },
  { value: "vp", label: "VP / Head" },
  { value: "director", label: "Director" },
  { value: "manager", label: "Manager" },
  { value: "ic", label: "Individual Contributor" },
  { value: "unknown", label: "Unknown" },
];

const DEFAULT_WEIGHTS: ScoreConfig["weights"] = {
  icpFit: 30,
  signals: 25,
  committee: 15,
  momentum: 10,
  knowledge: 10,
  lookalike: 10,
};

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function bool(v: unknown): boolean {
  return v === true;
}

function strArr(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.length > 0)
    : [];
}

function shortDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function safeHref(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

export default function DiscoverPanel({
  campaign,
  role,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<SubTab>("search");
  const [feedback, setFeedback] = useState("");
  const [statusSnap, setStatusSnap] = useState<DiscoverStatusSnapshot | null>(null);

  // Search & Review state
  const [searchQuery, setSearchQuery] = useState("");
  const [lookalikeTargetId, setLookalikeTargetId] = useState("");
  const [lookalikeUrl, setLookalikeUrl] = useState("");
  const [searchIndustry, setSearchIndustry] = useState("");
  const [searchGeography, setSearchGeography] = useState("");
  const [searchMode, setSearchMode] = useState<"auto" | "local" | "provider">("auto");
  const [includeIcp, setIncludeIcp] = useState(true);
  const [includeExcluded, setIncludeExcluded] = useState(false);
  const [manualPaste, setManualPaste] = useState("");
  const [candStatusFilter, setCandStatusFilter] = useState("all");
  const [candTextFilter, setCandTextFilter] = useState("");
  const [hideExcludedCand, setHideExcludedCand] = useState(true);
  const [selectedCandIds, setSelectedCandIds] = useState<string[]>([]);
  const [researchTableId, setResearchTableId] = useState("");
  const [newResearchTableName, setNewResearchTableName] = useState("");

  // Buying Committee state
  const activeTargets = useMemo(
    () => campaign.targets.filter((t) => t.review !== "Excluded"),
    [campaign.targets],
  );
  const [committeeTargetId, setCommitteeTargetId] = useState(
    activeTargets[0]?.id ?? "",
  );
  const [rolesHint, setRolesHint] = useState(campaign.roles || "");
  const [committeeMode, setCommitteeMode] = useState<
    "auto" | "local" | "public_web" | "provider"
  >("local");
  const [enrichEmails, setEnrichEmails] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactLinkedin, setContactLinkedin] = useState("");
  const [contactSeat, setContactSeat] = useState<CommitteeRole>("champion");
  const [contactSeniority, setContactSeniority] =
    useState<SeniorityLevel>("director");
  const [contactNotes, setContactNotes] = useState("");

  // Signals & Monitors state
  const [signalTargetId, setSignalTargetId] = useState(
    activeTargets[0]?.id ?? "",
  );
  const [signalKeywords, setSignalKeywords] = useState("");
  const [signalMode, setSignalMode] = useState<
    "auto" | "local" | "public_web" | "provider"
  >("local");
  const [signalCreateSchedule, setSignalCreateSchedule] = useState(false);
  const [signalAllowPaid, setSignalAllowPaid] = useState(false);
  const [signalFilterStatus, setSignalFilterStatus] = useState("all");
  const [signalFilterCategory, setSignalFilterCategory] = useState("all");

  // Manual signal form
  const [manualSigTargetId, setManualSigTargetId] = useState(
    activeTargets[0]?.id ?? "",
  );
  const [manualSigTitle, setManualSigTitle] = useState("");
  const [manualSigUrl, setManualSigUrl] = useState("");
  const [manualSigEvidence, setManualSigEvidence] = useState("");
  const [manualSigCategory, setManualSigCategory] =
    useState<SignalCategory>("hiring");
  const [manualSigSeverity, setManualSigSeverity] = useState<
    "high" | "medium" | "low"
  >("high");

  // New Monitor Schedule form
  const [monTitle, setMonTitle] = useState("");
  const [monTargetId, setMonTargetId] = useState("");
  const [monIntervalHours, setMonIntervalHours] = useState(24);
  const [monKeywords, setMonKeywords] = useState("");
  const [monCheckPublicWeb, setMonCheckPublicWeb] = useState(false);
  const [monAllowPaid, setMonAllowPaid] = useState(false);

  // Scoring config state
  const [weights, setWeights] = useState<ScoreConfig["weights"]>(DEFAULT_WEIGHTS);
  const [recencyHalfLifeDays, setRecencyHalfLifeDays] = useState(30);
  const [staleAfterDays, setStaleAfterDays] = useState(21);
  const [historicalMaxImpact, setHistoricalMaxImpact] = useState(15);
  const [minAlertScore, setMinAlertScore] = useState(70);

  // Dormant recovery state
  const [selectedDormantIds, setSelectedDormantIds] = useState<string[]>([]);
  const [dormantChannel, setDormantChannel] = useState<"email" | "linkedin">(
    "email",
  );
  const [dormantAngle, setDormantAngle] = useState("");
  const [dormantApproval, setDormantApproval] = useState(false);
  const [dormantTask, setDormantTask] = useState(true);
  const [dormantCsvText, setDormantCsvText] = useState("");

  // Sync default selected targets when switching client
  useEffect(() => {
    const first = campaign.targets.find((t) => t.review !== "Excluded")?.id ?? "";
    setCommitteeTargetId((prev) =>
      campaign.targets.some((t) => t.id === prev) ? prev : first,
    );
    setSignalTargetId((prev) =>
      campaign.targets.some((t) => t.id === prev) ? prev : first,
    );
    setManualSigTargetId((prev) =>
      campaign.targets.some((t) => t.id === prev) ? prev : first,
    );
    setRolesHint(campaign.roles || "");
    setSelectedCandIds([]);
    setSelectedDormantIds([]);
    setFeedback("");
  }, [campaign.id, campaign.roles, campaign.targets]);

  const loadedStatusForRef = useRef("");

  // Hydrate scoring config immediately from items if already persisted
  useEffect(() => {
    const cfg = items.find((i) => i.kind === "score_config");
    if (!cfg) return;
    const rawW = (cfg.data.weights ?? {}) as Record<string, unknown>;
    setWeights({
      icpFit: num(rawW.icpFit, DEFAULT_WEIGHTS.icpFit),
      signals: num(rawW.signals, DEFAULT_WEIGHTS.signals),
      committee: num(rawW.committee, DEFAULT_WEIGHTS.committee),
      momentum: num(rawW.momentum, DEFAULT_WEIGHTS.momentum),
      knowledge: num(rawW.knowledge, DEFAULT_WEIGHTS.knowledge),
      lookalike: num(rawW.lookalike, DEFAULT_WEIGHTS.lookalike),
    });
    setRecencyHalfLifeDays(num(cfg.data.recencyHalfLifeDays, 30));
    setStaleAfterDays(num(cfg.data.staleAfterDays, 21));
    setHistoricalMaxImpact(num(cfg.data.historicalMaxImpact, 15));
    setMinAlertScore(num(cfg.data.minAlertScore, 70));
  }, [items]);

  // Load status snapshot once per client (provider readiness, research tables, historical learning)
  useEffect(() => {
    if (loadedStatusForRef.current === campaign.id) return;
    loadedStatusForRef.current = campaign.id;
    let active = true;
    void run("status", {})
      .then((res) => {
        if (!active || !res || typeof res !== "object") return;
        setStatusSnap(res as DiscoverStatusSnapshot);
      })
      .catch(() => {
        loadedStatusForRef.current = "";
      });
    return () => {
      active = false;
    };
  }, [campaign.id, run]);

  // Partition items by kind
  const candidates = useMemo(
    () => items.filter((i) => i.kind === "candidate"),
    [items],
  );
  const contacts = useMemo(
    () => items.filter((i) => i.kind === "contact"),
    [items],
  );
  const signals = useMemo(
    () => items.filter((i) => i.kind === "signal"),
    [items],
  );
  const monitors = useMemo(
    () => items.filter((i) => i.kind === "signal_monitor"),
    [items],
  );
  const scores = useMemo(
    () => items.filter((i) => i.kind === "score"),
    [items],
  );
  const dormantItems = useMemo(
    () => items.filter((i) => i.kind === "dormant"),
    [items],
  );

  const targetById = useMemo(
    () => new Map(campaign.targets.map((t) => [t.id, t])),
    [campaign.targets],
  );
  const scoreByTargetId = useMemo(() => {
    const m = new Map<string, Item>();
    for (const s of scores) {
      if (s.targetId && !m.has(s.targetId)) m.set(s.targetId, s);
    }
    return m;
  }, [scores]);

  // Filtered candidates
  const visibleCandidates = useMemo(() => {
    const q = candTextFilter.trim().toLowerCase();
    return candidates
      .filter((c) => {
        if (candStatusFilter !== "all" && c.status !== candStatusFilter) {
          return false;
        }
        if (hideExcludedCand && bool(c.data.excludedMatch)) return false;
        if (!q) return true;
        return [
          c.title,
          str(c.data.domain),
          str(c.data.evidence),
          str(c.data.industry),
          str(c.data.geography),
          str(c.data.lookalikeOf),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => num(b.data.fitScore, 0) - num(a.data.fitScore, 0));
  }, [candidates, candStatusFilter, candTextFilter, hideExcludedCand]);

  // Committee contacts for selected target
  const targetContacts = useMemo(
    () =>
      contacts.filter(
        (c) => !committeeTargetId || c.targetId === committeeTargetId,
      ),
    [contacts, committeeTargetId],
  );

  // Filtered signals
  const visibleSignals = useMemo(() => {
    return signals.filter((s) => {
      if (signalFilterStatus !== "all" && s.status !== signalFilterStatus) {
        return false;
      }
      if (
        signalFilterCategory !== "all" &&
        str(s.data.category) !== signalFilterCategory
      ) {
        return false;
      }
      return true;
    });
  }, [signals, signalFilterStatus, signalFilterCategory]);

  const alertCount = useMemo(
    () => signals.filter((s) => s.status === "alert").length,
    [signals],
  );

  // Unified dormant leads (intake + dormant items, deduped)
  const unifiedDormant = useMemo(() => {
    const rows: Array<{
      id: string;
      company: string;
      website: string;
      contactName: string;
      contactEmail: string;
      source: string;
      note: string;
      status: string;
      excludedMatch: boolean;
      targetId: string;
    }> = [];
    const seen = new Set<string>();

    for (const item of dormantItems) {
      const lid = str(item.data.leadId);
      seen.add(item.id);
      if (lid) seen.add(lid);
      rows.push({
        id: item.id,
        company: item.title,
        website: str(item.data.website),
        contactName: str(item.data.contactName),
        contactEmail: str(item.data.contactEmail),
        source: str(item.data.source),
        note: str(item.data.note),
        status: item.status || "dormant",
        excludedMatch: bool(item.data.excludedMatch),
        targetId: item.targetId,
      });
    }

    for (const d of campaign.intake?.answers.outbound.dormantLeads ?? []) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const alreadyTarget = campaign.targets.find(
        (t) =>
          t.company.toLowerCase() === d.company.toLowerCase() ||
          (d.website && t.source.toLowerCase().includes(d.website.replace(/^https?:\/\//i, "").replace(/^www\./i, "").toLowerCase())),
      );
      rows.push({
        id: d.id,
        company: d.company,
        website: d.website,
        contactName: d.contactName,
        contactEmail: d.contactEmail,
        source: d.source,
        note: d.note,
        status: alreadyTarget ? "in_campaign" : "dormant",
        excludedMatch: false,
        targetId: alreadyTarget?.id || "",
      });
    }
    return rows;
  }, [dormantItems, campaign.intake, campaign.targets]);

  async function exec(
    action: string,
    payload: unknown,
    formatSuccess: (res: Record<string, unknown>) => string,
  ) {
    setFeedback("");
    try {
      const res = (await run(action, payload)) as Record<string, unknown> | null;
      if (res && typeof res === "object") {
        setFeedback(formatSuccess(res));
      }
      // Refresh status snapshot after config/research/scoring updates
      if (
        action === "save_score_config" ||
        action === "push_research" ||
        action === "score" ||
        action === "review_candidate"
      ) {
        const snap = (await run("status", {}).catch(() => null)) as
          | DiscoverStatusSnapshot
          | null;
        if (snap) setStatusSnap(snap);
      }
    } catch {
      // Parent GtmWorkspace displays the error alert
    }
  }

  function toggleSelected(
    id: string,
    list: string[],
    setter: (next: string[]) => void,
  ) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  const targetScoreRows = useMemo(() => {
    return campaign.targets
      .map((t) => ({
        target: t,
        scoreItem: scoreByTargetId.get(t.id),
      }))
      .sort(
        (a, b) =>
          num(b.scoreItem?.data.score, -1) - num(a.scoreItem?.data.score, -1),
      );
  }, [campaign.targets, scoreByTargetId]);

  const committeeSeatCoverage = useMemo(() => {
    const present = new Set(
      targetContacts.map((c) => str(c.data.committeeRole) || "influencer"),
    );
    return COMMITTEE_ROLE_OPTIONS.map((opt) => ({
      ...opt,
      covered: present.has(opt.value),
    }));
  }, [targetContacts]);

  return (
    <div className="grid gap-4">
      {/* Top KPI & Provider Readiness Bar */}
      <section className="panel grid gap-3">
        <div className="row justify-between">
          <div className="row">
            <span className="gtm-badge">{candidates.length} candidates</span>
            <span className="gtm-badge">
              {alertCount} signal alert{alertCount === 1 ? "" : "s"}
            </span>
            <span className="gtm-badge">{contacts.length} contacts</span>
            <span className="gtm-badge">{scores.length} scored</span>
            <span className="gtm-badge subtle">
              {monitors.filter((m) => m.status === "active").length} active watch
              {monitors.filter((m) => m.status === "active").length === 1
                ? ""
                : "es"}
            </span>
            <span className="gtm-badge subtle">
              {unifiedDormant.length} dormant lead
              {unifiedDormant.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="row">
            {statusSnap ? (
              <>
                <span className="gtm-badge subtle">
                  Exa: {statusSnap.providers.exa.configured ? "ready" : "no key ($0 local)"}
                </span>
                <span className="gtm-badge subtle">
                  SerpApi: {statusSnap.providers.serpapi.configured ? "ready" : "no key"}
                </span>
                {statusSnap.budget.visible ? (
                  <span className="gtm-badge subtle">
                    Monthly left: Exa {statusSnap.budget.exaRemainingMonth} · Serp{" "}
                    {statusSnap.budget.serpapiRemainingMonth}
                  </span>
                ) : (
                  <span className="gtm-badge subtle">
                    Manager mode ($0 local &amp; review)
                  </span>
                )}
              </>
            ) : null}
          </div>
        </div>

        <div className="gtm-tabs" role="tablist" aria-label="Discover sections">
          {(
            [
              ["search", "Account & Lookalike Search"],
              ["committee", "Buying Committee"],
              ["signals", `Buying Signals${alertCount ? ` (${alertCount})` : ""}`],
              ["scoring", "Explainable Scoring"],
              ["dormant", `Dormant Recovery (${unifiedDormant.length})`],
            ] as Array<[SubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-pressed={tab === key}
              onClick={() => {
                setTab(key);
                setFeedback("");
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {feedback ? <div className="gtm-notice">{feedback}</div> : null}
      </section>

      {/* TAB 1: ACCOUNT & LOOKALIKE SEARCH + REVIEW / DEDUPE / PUSH */}
      {tab === "search" ? (
        <>
          <section className="panel grid gap-3">
            <h3>Account &amp; similar-company discovery</h3>
            <p className="muted">
              Search from query, client ICP, approved knowledge, and lookalike seed accounts.
              Works with Exa / SerpApi (admin-authorized) or strictly zero-cost client-scoped
              discovery across this client&apos;s research tables, calibration samples, dormant
              leads, and manual imports.
            </p>
            <div className="fields">
              <label>
                Search query / ICP angle
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="e.g. industrial robotics OEMs expanding in Pune"
                />
              </label>
              <label>
                Lookalike seed (campaign target)
                <select
                  value={lookalikeTargetId}
                  onChange={(e) => setLookalikeTargetId(e.target.value)}
                >
                  <option value="">None</option>
                  {activeTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Or lookalike website URL
                <input
                  value={lookalikeUrl}
                  onChange={(e) => setLookalikeUrl(e.target.value)}
                  placeholder="https://example-peer.com"
                />
              </label>
              <label>
                Industry filter
                <input
                  value={searchIndustry}
                  onChange={(e) => setSearchIndustry(e.target.value)}
                  placeholder="Automotive, CNC, MedTech..."
                />
              </label>
              <label>
                Geography filter
                <input
                  value={searchGeography}
                  onChange={(e) => setSearchGeography(e.target.value)}
                  placeholder="India, DACH, US..."
                />
              </label>
              <label>
                Discovery mode
                <select
                  value={searchMode}
                  onChange={(e) =>
                    setSearchMode(e.target.value as "auto" | "local" | "provider")
                  }
                >
                  <option value="auto">
                    Auto ({isAdmin ? "providers if configured + local" : "local $0"})
                  </option>
                  <option value="local">Local only ($0, no API keys)</option>
                  <option value="provider" disabled={!isAdmin}>
                    Paid providers only (Admin only)
                  </option>
                </select>
              </label>
            </div>
            <div className="row justify-between">
              <div className="row">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={includeIcp}
                    onChange={(e) => setIncludeIcp(e.target.checked)}
                  />
                  Blend client ICP &amp; approved knowledge
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={includeExcluded}
                    onChange={(e) => setIncludeExcluded(e.target.checked)}
                  />
                  Show exclusion-flagged matches
                </label>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void exec(
                      "search",
                      {
                        query: searchQuery,
                        lookalikeTargetId,
                        lookalikeUrl,
                        industry: searchIndustry,
                        geography: searchGeography,
                        includeIcp,
                        mode: searchMode,
                        includeExcluded,
                      },
                      (res) =>
                        `Search (${str(res.modeUsed)}): ${num(res.added)} added, ${num(res.updated)} updated, ${num(res.skippedExcluded)} excluded, ${num(res.skippedDuplicate)} duplicates.${str(res.notice) ? " " + str(res.notice) : ""}`,
                    )
                  }
                >
                  Run account search
                </button>
              </div>
            </div>

            <details>
              <summary>Paste / import candidates manually ($0 local flow)</summary>
              <div className="grid gap-2">
                <label>
                  Company &amp; Website list (CSV, TSV, or one per line: Company, https://domain.com, evidence note)
                  <textarea
                    rows={4}
                    value={manualPaste}
                    onChange={(e) => setManualPaste(e.target.value)}
                    placeholder={"Acme Robotics, https://acmerobotics.example, Expanding assembly line\nBharat Precision, https://bharatprecision.example, ISO 9001 CNC supplier"}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    disabled={busy || !manualPaste.trim()}
                    onClick={() =>
                      void exec(
                        "add_candidates",
                        { text: manualPaste },
                        (res) => {
                          setManualPaste("");
                          return `Imported ${num(res.added)} candidate(s), updated ${num(res.updated)}.`;
                        },
                      )
                    }
                  >
                    Add to review queue
                  </button>
                </div>
              </div>
            </details>
          </section>

          <section className="panel grid gap-3">
            <div className="row justify-between">
              <h3>Candidate review, dedupe &amp; push ({visibleCandidates.length})</h3>
              <div className="row">
                <button
                  type="button"
                  disabled={busy || candidates.length === 0}
                  onClick={() =>
                    void exec("dedupe_candidates", {}, (res) =>
                      `Dedupe complete: ${num(res.merged)} merged, ${num(res.flaggedExcluded)} exclusion-flagged, ${num(res.linkedExistingTargets)} linked to existing targets.`,
                    )
                  }
                >
                  Dedupe &amp; check exclusions
                </button>
                <button
                  type="button"
                  disabled={busy || selectedCandIds.length === 0}
                  onClick={() =>
                    void exec(
                      "review_candidate",
                      { ids: selectedCandIds, status: "approved" },
                      (res) => `Approved ${num(res.updated)} candidate(s).`,
                    )
                  }
                >
                  Approve selected ({selectedCandIds.length})
                </button>
                <button
                  type="button"
                  disabled={busy || selectedCandIds.length === 0}
                  onClick={() =>
                    void exec(
                      "review_candidate",
                      { ids: selectedCandIds, status: "rejected" },
                      (res) => `Rejected ${num(res.updated)} candidate(s).`,
                    )
                  }
                >
                  Reject selected
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || selectedCandIds.length === 0}
                  onClick={() =>
                    void exec(
                      "push_campaign",
                      { candidateIds: selectedCandIds },
                      (res) => {
                        const pushed = Array.isArray(res.pushed) ? res.pushed.length : 0;
                        const skipped = Array.isArray(res.skipped) ? res.skipped.length : 0;
                        setSelectedCandIds([]);
                        return `Pushed ${pushed} account(s) to campaign & scored (${skipped} skipped).`;
                      },
                    )
                  }
                >
                  Push to campaign
                </button>
              </div>
            </div>

            <div className="fields">
              <label>
                Filter text
                <input
                  value={candTextFilter}
                  onChange={(e) => setCandTextFilter(e.target.value)}
                  placeholder="Company, domain, lookalike, evidence..."
                />
              </label>
              <label>
                Status
                <select
                  value={candStatusFilter}
                  onChange={(e) => setCandStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  <option value="new">New</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="approved">Approved</option>
                  <option value="promoted">Promoted</option>
                  <option value="rejected">Rejected</option>
                </select>
              </label>
              <label className="row self-end">
                <input
                  type="checkbox"
                  checked={hideExcludedCand}
                  onChange={(e) => setHideExcludedCand(e.target.checked)}
                />
                Hide excluded matches
              </label>
            </div>

            {isAdmin ? (
              <details>
                <summary>Push selected candidates to AI Research Table (Admin only)</summary>
                <div className="fields">
                  <label>
                    Existing client research table (optional)
                    <select
                      value={researchTableId}
                      onChange={(e) => setResearchTableId(e.target.value)}
                    >
                      <option value="">Create new client-preset research table</option>
                      {(statusSnap?.researchTables ?? []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.rowCount} rows)
                        </option>
                      ))}
                    </select>
                  </label>
                  {!researchTableId ? (
                    <label>
                      New table name
                      <input
                        value={newResearchTableName}
                        onChange={(e) => setNewResearchTableName(e.target.value)}
                        placeholder="Leave blank for automatic dated name"
                      />
                    </label>
                  ) : null}
                </div>
                <div className="row mt-2">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || selectedCandIds.length === 0}
                    onClick={() =>
                      void exec(
                        "push_research",
                        {
                          candidateIds: selectedCandIds,
                          tableId: researchTableId,
                          newTableName: newResearchTableName,
                          useClientPreset: true,
                        },
                        (res) =>
                          `Pushed ${num(res.pushedCount)} candidate(s) into research table "${str(res.tableName)}" (${num(res.rowCount)} total rows).`,
                      )
                    }
                  >
                    Push {selectedCandIds.length} to AI Research
                  </button>
                </div>
              </details>
            ) : (
              <p className="muted">
                AI Research table creation and runs are restricted to administrators; managers can review, approve, dedupe, and push eligible accounts to campaign targets.
              </p>
            )}

            {visibleCandidates.length === 0 ? (
              <p className="muted">
                No candidates match the current filters. Run an account search or paste candidate URLs above.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th>Company &amp; Domain</th>
                      <th>Fit</th>
                      <th>Status</th>
                      <th>Source &amp; Evidence</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCandidates.map((c) => {
                      const url = safeHref(str(c.data.url));
                      const excluded = bool(c.data.excludedMatch);
                      const matched = strArr(c.data.matchedTerms);
                      const lookalikeOf = str(c.data.lookalikeOf);
                      return (
                        <tr key={c.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${c.title}`}
                              checked={selectedCandIds.includes(c.id)}
                              onChange={() =>
                                toggleSelected(c.id, selectedCandIds, setSelectedCandIds)
                              }
                            />
                          </td>
                          <td>
                            <div className="font-semibold">{c.title}</div>
                            {url ? (
                              <a href={url} target="_blank" rel="noreferrer">
                                {str(c.data.domain) || url}
                              </a>
                            ) : (
                              <span className="muted">{str(c.data.domain)}</span>
                            )}
                            {lookalikeOf ? (
                              <div className="muted">Lookalike of: {lookalikeOf}</div>
                            ) : null}
                            {excluded ? (
                              <div className="text-red-700 text-xs font-semibold">
                                Exclusion match (blocked from push)
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span className="gtm-badge">
                              {num(c.data.fitScore, 0)}/100
                            </span>
                          </td>
                          <td>
                            <span className="gtm-badge subtle">{c.status}</span>
                          </td>
                          <td>
                            <div>{str(c.data.evidence)}</div>
                            <div className="muted">
                              Source: {str(c.data.source)}
                              {matched.length > 0
                                ? ` · Matched: ${matched.slice(0, 5).join(", ")}`
                                : ""}
                            </div>
                          </td>
                          <td>
                            <div className="row">
                              {c.status !== "approved" && c.status !== "promoted" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "review_candidate",
                                      { id: c.id, status: "approved" },
                                      () => `Approved ${c.title}.`,
                                    )
                                  }
                                >
                                  Approve
                                </button>
                              ) : null}
                              {c.status !== "promoted" && !excluded ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "push_campaign",
                                      { candidateIds: [c.id] },
                                      (res) => {
                                        const pushed = Array.isArray(res.pushed)
                                          ? res.pushed.length
                                          : 0;
                                        return pushed > 0
                                          ? `Promoted ${c.title} to campaign & scored.`
                                          : `${c.title} was skipped (duplicate or excluded).`;
                                      },
                                    )
                                  }
                                >
                                  Push
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "remove_candidate",
                                    { id: c.id },
                                    () => `Removed ${c.title}.`,
                                  )
                                }
                              >
                                Remove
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
      ) : null}

      {/* TAB 2: BUYING COMMITTEE DISCOVERY & MANAGEMENT */}
      {tab === "committee" ? (
        <>
          <section className="panel grid gap-3">
            <h3>Buying committee discovery</h3>
            <p className="muted">
              Map decision-makers across Economic Buyer, Champion, Technical Evaluator, and Procurement seats.
              Extract contacts locally ($0) from this client&apos;s campaign notes, dormant leads, and research
              tables, probe public team pages ($0), or run admin-authorized LinkedIn search + email waterfall enrichment.
            </p>
            <div className="fields">
              <label>
                Target account
                <select
                  value={committeeTargetId}
                  onChange={(e) => setCommitteeTargetId(e.target.value)}
                >
                  <option value="">All accounts</option>
                  {activeTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Target roles hint
                <input
                  value={rolesHint}
                  onChange={(e) => setRolesHint(e.target.value)}
                  placeholder="VP Engineering, Head of Manufacturing, CTO..."
                />
              </label>
              <label>
                Discovery source
                <select
                  value={committeeMode}
                  onChange={(e) =>
                    setCommitteeMode(
                      e.target.value as "auto" | "local" | "public_web" | "provider",
                    )
                  }
                >
                  <option value="local">Local evidence only ($0)</option>
                  <option value="public_web">Local + Public website team scan ($0)</option>
                  <option value="auto">
                    Auto ({isAdmin ? "local + website + providers" : "local + website $0"})
                  </option>
                  <option value="provider" disabled={!isAdmin}>
                    Paid provider LinkedIn search (Admin only)
                  </option>
                </select>
              </label>
            </div>
            <div className="row justify-between">
              <label className="row">
                <input
                  type="checkbox"
                  checked={enrichEmails}
                  disabled={!isAdmin}
                  onChange={(e) => setEnrichEmails(e.target.checked)}
                />
                Enrich missing corporate emails via waterfall (Admin only)
              </label>
              <button
                type="button"
                className="primary"
                disabled={busy || !committeeTargetId}
                onClick={() =>
                  void exec(
                    "discover_committee",
                    {
                      targetId: committeeTargetId,
                      rolesHint,
                      mode: committeeMode,
                      enrichEmails: isAdmin && enrichEmails,
                    },
                    (res) =>
                      `Committee discovery: ${num(res.added)} added, ${num(res.updated)} updated, ${num(res.enrichedCount)} email(s) enriched. Updated score: ${num(res.score)}/100.`,
                  )
                }
              >
                Discover buying committee
              </button>
            </div>

            {committeeTargetId ? (
              <div className="row">
                {committeeSeatCoverage.map((seat) => (
                  <span
                    key={seat.value}
                    className={`gtm-badge${seat.covered ? "" : " subtle"}`}
                  >
                    {seat.covered ? "✓ " : "○ "}
                    {seat.label}
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="panel grid gap-3">
            <h3>Mapped contacts ({targetContacts.length})</h3>
            {targetContacts.length === 0 ? (
              <p className="muted">
                No buying committee contacts mapped for this view yet. Run discovery or add a contact below.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Account</th>
                      <th>Seat &amp; Seniority</th>
                      <th>Channels</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {targetContacts.map((c) => {
                      const li = safeHref(str(c.data.linkedin));
                      const t = targetById.get(c.targetId);
                      return (
                        <tr key={c.id}>
                          <td>
                            <div className="font-semibold">{c.title}</div>
                            <div className="muted">{str(c.data.role) || "—"}</div>
                          </td>
                          <td>{t?.company || c.targetId || "—"}</td>
                          <td>
                            <span className="gtm-badge">
                              {str(c.data.committeeRole).replace(/_/g, " ") || "influencer"}
                            </span>
                            <div className="muted">
                              {str(c.data.seniority).replace(/_/g, " ")}
                            </div>
                          </td>
                          <td>
                            <div>{str(c.data.email) || "No email"}</div>
                            {str(c.data.phone) ? (
                              <div className="muted">{str(c.data.phone)}</div>
                            ) : null}
                            {li ? (
                              <a href={li} target="_blank" rel="noreferrer">
                                LinkedIn
                              </a>
                            ) : null}
                          </td>
                          <td>
                            <span className="gtm-badge subtle">{c.status}</span>
                            <div className="muted">{str(c.data.source)}</div>
                          </td>
                          <td>
                            <div className="row">
                              {c.status !== "verified" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "save_contact",
                                      {
                                        id: c.id,
                                        targetId: c.targetId,
                                        name: c.title,
                                        role: str(c.data.role),
                                        email: str(c.data.email),
                                        phone: str(c.data.phone),
                                        linkedin: str(c.data.linkedin),
                                        committeeRole:
                                          (str(c.data.committeeRole) as CommitteeRole) ||
                                          "influencer",
                                        seniority:
                                          (str(c.data.seniority) as SeniorityLevel) ||
                                          "unknown",
                                        status: "verified",
                                        notes: str(c.data.notes),
                                      },
                                      () => `Marked ${c.title} verified.`,
                                    )
                                  }
                                >
                                  Verify
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "remove_contact",
                                    { id: c.id },
                                    () => `Removed ${c.title}.`,
                                  )
                                }
                              >
                                Remove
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

            <details>
              <summary>Add contact manually</summary>
              <div className="fields">
                <label>
                  Account
                  <select
                    value={committeeTargetId}
                    onChange={(e) => setCommitteeTargetId(e.target.value)}
                  >
                    <option value="">Select target</option>
                    {activeTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Full name
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Priya Nair"
                  />
                </label>
                <label>
                  Job title / role
                  <input
                    value={contactRole}
                    onChange={(e) => setContactRole(e.target.value)}
                    placeholder="VP Manufacturing Engineering"
                  />
                </label>
                <label>
                  Committee seat
                  <select
                    value={contactSeat}
                    onChange={(e) =>
                      setContactSeat(e.target.value as CommitteeRole)
                    }
                  >
                    {COMMITTEE_ROLE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Seniority
                  <select
                    value={contactSeniority}
                    onChange={(e) =>
                      setContactSeniority(e.target.value as SeniorityLevel)
                    }
                  >
                    {SENIORITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Work email
                  <input
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="priya@company.com"
                  />
                </label>
                <label>
                  Phone
                  <input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 ..."
                  />
                </label>
                <label>
                  LinkedIn URL
                  <input
                    value={contactLinkedin}
                    onChange={(e) => setContactLinkedin(e.target.value)}
                    placeholder="https://www.linkedin.com/in/..."
                  />
                </label>
                <label>
                  Notes
                  <input
                    value={contactNotes}
                    onChange={(e) => setContactNotes(e.target.value)}
                    placeholder="Technical buyer context"
                  />
                </label>
              </div>
              <div className="row mt-2">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !committeeTargetId || !contactName.trim()}
                  onClick={() =>
                    void exec(
                      "save_contact",
                      {
                        targetId: committeeTargetId,
                        name: contactName,
                        role: contactRole,
                        email: contactEmail,
                        phone: contactPhone,
                        linkedin: contactLinkedin,
                        committeeRole: contactSeat,
                        seniority: contactSeniority,
                        notes: contactNotes,
                      },
                      () => {
                        setContactName("");
                        setContactRole("");
                        setContactEmail("");
                        setContactPhone("");
                        setContactLinkedin("");
                        setContactNotes("");
                        return "Saved buying committee contact & updated account score.";
                      },
                    )
                  }
                >
                  Save contact
                </button>
              </div>
            </details>
          </section>
        </>
      ) : null}

      {/* TAB 3: CONTINUOUS BUYING SIGNALS & SCHEDULED MONITORS */}
      {tab === "signals" ? (
        <>
          <section className="panel grid gap-3">
            <h3>Run buying-signal check</h3>
            <div className="fields">
              <label>
                Target account
                <select
                  value={signalTargetId}
                  onChange={(e) => setSignalTargetId(e.target.value)}
                >
                  <option value="">Select target</option>
                  {activeTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Signal trigger keywords (comma-separated)
                <input
                  value={signalKeywords}
                  onChange={(e) => setSignalKeywords(e.target.value)}
                  placeholder="hiring, robotics, expansion, plant, RFP"
                />
              </label>
              <label>
                Signal source mode
                <select
                  value={signalMode}
                  onChange={(e) =>
                    setSignalMode(
                      e.target.value as "auto" | "local" | "public_web" | "provider",
                    )
                  }
                >
                  <option value="local">Local evidence &amp; staleness ($0)</option>
                  <option value="public_web">Local + ATS / GitHub / DNS ($0)</option>
                  <option value="auto">Auto (local + public web)</option>
                  <option value="provider" disabled={!isAdmin}>
                    Paid web signal search (Admin only)
                  </option>
                </select>
              </label>
            </div>
            <div className="row justify-between">
              <div className="row">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={signalCreateSchedule}
                    onChange={(e) => setSignalCreateSchedule(e.target.checked)}
                  />
                  Save as recurring 24h schedule
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={signalAllowPaid}
                    disabled={!isAdmin}
                    onChange={(e) => setSignalAllowPaid(e.target.checked)}
                  />
                  Authorize paid web search (Admin only)
                </label>
              </div>
              <button
                type="button"
                className="primary"
                disabled={busy || !signalTargetId}
                onClick={() =>
                  void exec(
                    "monitor",
                    {
                      targetId: signalTargetId,
                      keywords: signalKeywords
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                      mode: signalMode,
                      createSchedule: signalCreateSchedule,
                      allowPaid: isAdmin && signalAllowPaid,
                    },
                    (res) =>
                      `Signal check complete: ${num(res.created)} new signal(s) (${num(res.skippedDuplicates)} duplicates skipped). Score: ${num(res.score)}/100.`,
                  )
                }
              >
                Check buying signals
              </button>
            </div>

            <details>
              <summary>Log cited buying signal manually</summary>
              <div className="fields">
                <label>
                  Account (optional for market-wide)
                  <select
                    value={manualSigTargetId}
                    onChange={(e) => setManualSigTargetId(e.target.value)}
                  >
                    <option value="">Client-wide market signal</option>
                    {activeTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Signal headline
                  <input
                    value={manualSigTitle}
                    onChange={(e) => setManualSigTitle(e.target.value)}
                    placeholder="Opened new Pune automation plant"
                  />
                </label>
                <label>
                  Category
                  <select
                    value={manualSigCategory}
                    onChange={(e) =>
                      setManualSigCategory(e.target.value as SignalCategory)
                    }
                  >
                    {SIGNAL_CATEGORY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Severity
                  <select
                    value={manualSigSeverity}
                    onChange={(e) =>
                      setManualSigSeverity(
                        e.target.value as "high" | "medium" | "low",
                      )
                    }
                  >
                    <option value="high">High (alert)</option>
                    <option value="medium">Medium (alert)</option>
                    <option value="low">Low (info)</option>
                  </select>
                </label>
                <label>
                  Citation URL
                  <input
                    value={manualSigUrl}
                    onChange={(e) => setManualSigUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </label>
                <label>
                  Observed evidence
                  <input
                    value={manualSigEvidence}
                    onChange={(e) => setManualSigEvidence(e.target.value)}
                    placeholder="Direct quote or concrete factual observation"
                  />
                </label>
              </div>
              <div className="row mt-2">
                <button
                  type="button"
                  className="primary"
                  disabled={
                    busy || !manualSigTitle.trim() || manualSigEvidence.trim().length < 4
                  }
                  onClick={() =>
                    void exec(
                      "add_signal",
                      {
                        targetId: manualSigTargetId,
                        title: manualSigTitle,
                        url: manualSigUrl,
                        evidence: manualSigEvidence,
                        category: manualSigCategory,
                        severity: manualSigSeverity,
                      },
                      () => {
                        setManualSigTitle("");
                        setManualSigUrl("");
                        setManualSigEvidence("");
                        return "Logged cited buying signal & refreshed account score.";
                      },
                    )
                  }
                >
                  Log signal
                </button>
              </div>
            </details>
          </section>

          <section className="panel grid gap-3">
            <div className="row justify-between">
              <h3>Cited signals &amp; alerts ({visibleSignals.length})</h3>
              <div className="row">
                <select
                  aria-label="Filter signal status"
                  value={signalFilterStatus}
                  onChange={(e) => setSignalFilterStatus(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  <option value="alert">Alerts only</option>
                  <option value="acknowledged">Acknowledged</option>
                  <option value="actioned">Actioned</option>
                  <option value="dismissed">Dismissed</option>
                </select>
                <select
                  aria-label="Filter signal category"
                  value={signalFilterCategory}
                  onChange={(e) => setSignalFilterCategory(e.target.value)}
                >
                  <option value="all">All categories</option>
                  {SIGNAL_CATEGORY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {visibleSignals.length === 0 ? (
              <p className="muted">No buying signals recorded for this filter yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Signal &amp; Citation</th>
                      <th>Account</th>
                      <th>Category / Severity</th>
                      <th>Observed</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSignals.map((s) => {
                      const url = safeHref(str(s.data.url));
                      const t = targetById.get(s.targetId);
                      return (
                        <tr key={s.id}>
                          <td>
                            <div className="font-semibold">{s.title}</div>
                            <div>{str(s.data.evidence)}</div>
                            {url ? (
                              <a href={url} target="_blank" rel="noreferrer">
                                View citation
                              </a>
                            ) : (
                              <span className="muted">Source: {str(s.data.source)}</span>
                            )}
                          </td>
                          <td>{t?.company || (s.targetId ? s.targetId : "Client-wide")}</td>
                          <td>
                            <span className="gtm-badge">
                              {str(s.data.category).replace(/_/g, " ") || "market"}
                            </span>
                            <div className="muted">
                              {str(s.data.severity)} · {s.status}
                            </div>
                          </td>
                          <td>{shortDate(str(s.data.observedAt) || s.createdAt)}</td>
                          <td>
                            <div className="row">
                              {s.status === "alert" ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void exec(
                                        "update_signal",
                                        { id: s.id, status: "acknowledged" },
                                        () => "Alert acknowledged.",
                                      )
                                    }
                                  >
                                    Ack
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void exec(
                                        "update_signal",
                                        {
                                          id: s.id,
                                          status: "actioned",
                                          createTask: true,
                                        },
                                        () => "Signal escalated to open staff task.",
                                      )
                                    }
                                  >
                                    Create task
                                  </button>
                                </>
                              ) : null}
                              {s.status !== "dismissed" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "update_signal",
                                      { id: s.id, status: "dismissed" },
                                      () => "Signal dismissed & score updated.",
                                    )
                                  }
                                >
                                  Dismiss
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => go("engage")}
                              >
                                Engage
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

          <section className="panel grid gap-3">
            <div className="row justify-between">
              <h3>Continuous scheduled monitors ({monitors.length})</h3>
              <button
                type="button"
                disabled={busy || monitors.length === 0}
                onClick={() =>
                  void exec(
                    "run_monitors",
                    { force: true },
                    (res) =>
                      `Executed ${num(res.executed)} monitor(s): ${num(res.signalsCreated)} new signal(s).`,
                  )
                }
              >
                Run active monitors now
              </button>
            </div>
            <p className="muted">
              Background scheduler ticks run strictly at $0 by default. Paid search in scheduled
              monitors only executes when explicitly authorized by an administrator.
            </p>

            {monitors.length > 0 ? (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Monitor</th>
                      <th>Scope</th>
                      <th>Cadence &amp; Mode</th>
                      <th>Last / Next Run</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monitors.map((m) => {
                      const t = targetById.get(m.targetId);
                      const isPaidMon = bool(m.data.allowPaid);
                      const lockedForMgr = !isAdmin && isPaidMon;
                      return (
                        <tr key={m.id}>
                          <td>
                            <div className="font-semibold">{m.title}</div>
                            <div className="muted">
                              {strArr(m.data.keywords).join(", ") || "Default buying triggers"}
                            </div>
                          </td>
                          <td>{t ? t.company : "Top active accounts"}</td>
                          <td>
                            <span className="gtm-badge subtle">
                              Every {num(m.data.intervalHours, 24)}h · {m.status}
                            </span>
                            <div className="muted">
                              {isPaidMon
                                ? `Admin-authorized paid (${str(m.data.authorizedBy)})`
                                : bool(m.data.checkPublicWeb)
                                  ? "$0 Public ATS/Web + Local"
                                  : "$0 Local only"}
                            </div>
                          </td>
                          <td>
                            <div>{str(m.data.lastRunSummary) || "Not run yet"}</div>
                            <div className="muted">Next: {shortDate(m.due)}</div>
                          </td>
                          <td>
                            <div className="row">
                              <button
                                type="button"
                                disabled={busy || lockedForMgr}
                                onClick={() =>
                                  void exec(
                                    "toggle_monitor",
                                    { id: m.id, active: m.status !== "active" },
                                    () =>
                                      m.status === "active"
                                        ? "Monitor paused."
                                        : "Monitor resumed.",
                                  )
                                }
                              >
                                {m.status === "active" ? "Pause" : "Resume"}
                              </button>
                              <button
                                type="button"
                                disabled={busy || lockedForMgr}
                                onClick={() =>
                                  void exec(
                                    "run_monitors",
                                    { monitorId: m.id, force: true },
                                    (res) =>
                                      `Monitor ran: ${num(res.signalsCreated)} new signal(s).`,
                                  )
                                }
                              >
                                Run
                              </button>
                              <button
                                type="button"
                                disabled={busy || lockedForMgr}
                                onClick={() =>
                                  void exec(
                                    "remove_monitor",
                                    { id: m.id },
                                    () => "Monitor deleted.",
                                  )
                                }
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            <details>
              <summary>Create scheduled buying-signal monitor</summary>
              <div className="fields">
                <label>
                  Monitor name
                  <input
                    value={monTitle}
                    onChange={(e) => setMonTitle(e.target.value)}
                    placeholder="Weekly hiring & expansion watch"
                  />
                </label>
                <label>
                  Scope
                  <select
                    value={monTargetId}
                    onChange={(e) => setMonTargetId(e.target.value)}
                  >
                    <option value="">All top active campaign accounts</option>
                    {activeTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Interval (hours)
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={monIntervalHours}
                    onChange={(e) =>
                      setMonIntervalHours(Math.max(1, Number(e.target.value) || 24))
                    }
                  />
                </label>
                <label>
                  Trigger keywords (comma-separated)
                  <input
                    value={monKeywords}
                    onChange={(e) => setMonKeywords(e.target.value)}
                    placeholder="hiring, factory, ISO, funding, RFP"
                  />
                </label>
              </div>
              <div className="row justify-between mt-2">
                <div className="row">
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={monCheckPublicWeb}
                      onChange={(e) => setMonCheckPublicWeb(e.target.checked)}
                    />
                    Include $0 public ATS/GitHub/DNS checks
                  </label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={monAllowPaid}
                      disabled={!isAdmin}
                      onChange={(e) => setMonAllowPaid(e.target.checked)}
                    />
                    Authorize paid search in scheduled runs (Admin only)
                  </label>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !monTitle.trim()}
                  onClick={() =>
                    void exec(
                      "save_monitor",
                      {
                        title: monTitle,
                        targetId: monTargetId,
                        intervalHours: monIntervalHours,
                        keywords: monKeywords
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                        categories: [],
                        checkPublicWeb: monCheckPublicWeb,
                        allowPaid: isAdmin && monAllowPaid,
                        alertOnNewSignal: true,
                        active: true,
                      },
                      () => {
                        setMonTitle("");
                        setMonKeywords("");
                        return "Saved scheduled buying-signal monitor.";
                      },
                    )
                  }
                >
                  Save schedule
                </button>
              </div>
            </details>
          </section>
        </>
      ) : null}

      {/* TAB 4: EXPLAINABLE CONFIGURABLE SCORING & HISTORICAL LEARNING */}
      {tab === "scoring" ? (
        <>
          <section className="panel grid gap-3">
            <div className="row justify-between">
              <div>
                <h3>Explainable account scoring ({targetScoreRows.length})</h3>
                <p className="muted">
                  Weighted ICP fit, exponential recency decay on buying signals, committee coverage,
                  approved knowledge alignment, lookalike similarity, and client historical learning.
                </p>
              </div>
              <button
                type="button"
                className="primary"
                disabled={busy || campaign.targets.length === 0}
                onClick={() =>
                  void exec("score", { all: true }, (res) =>
                    `Scored ${num(res.scoredCount)} campaign account(s).`,
                  )
                }
              >
                Re-score all accounts
              </button>
            </div>

            {statusSnap?.historicalModel ? (
              <div className="gtm-notice grid gap-1">
                <div>
                  <strong>Historical learning:</strong>{" "}
                  {statusSnap.historicalModel.active ? "Active" : "Collecting outcomes"} (
                  {statusSnap.historicalModel.positiveCount} positive /{" "}
                  {statusSnap.historicalModel.negativeCount} negative real outcomes from deals,
                  approved/excluded targets, calibration &amp; candidate reviews).
                </div>
                {statusSnap.historicalModel.topPositiveTerms.length > 0 ? (
                  <div className="muted">
                    Positive lifts:{" "}
                    {statusSnap.historicalModel.topPositiveTerms
                      .map((t) => `${t.term} (+${t.lift})`)
                      .join(" · ")}
                  </div>
                ) : null}
                {statusSnap.historicalModel.topNegativeTerms.length > 0 ? (
                  <div className="muted">
                    Negative lifts:{" "}
                    {statusSnap.historicalModel.topNegativeTerms
                      .map((t) => `${t.term} (${t.lift})`)
                      .join(" · ")}
                  </div>
                ) : null}
              </div>
            ) : null}

            {targetScoreRows.length === 0 ? (
              <p className="muted">No campaign targets yet. Push discovered candidates to score them.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Score / Tier</th>
                      <th>Signals &amp; Recency</th>
                      <th>Historical Delta</th>
                      <th>Explanation</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {targetScoreRows.map(({ target, scoreItem }) => {
                      const sc = scoreItem ? num(scoreItem.data.score, 0) : null;
                      const tier = scoreItem ? str(scoreItem.data.tier) : "—";
                      const reasons = scoreItem ? strArr(scoreItem.data.reasons) : [];
                      const breakdown = (scoreItem?.data.breakdown ?? {}) as Record<
                        string,
                        unknown
                      >;
                      const histDelta = num(breakdown.historicalDelta, 0);
                      return (
                        <tr key={target.id}>
                          <td>
                            <div className="font-semibold">{target.company}</div>
                            <div className="muted">{target.review}</div>
                          </td>
                          <td>
                            {sc !== null ? (
                              <>
                                <span className="gtm-badge">
                                  {sc}/100 · Tier {tier}
                                </span>
                                <div className="muted">{scoreItem?.status}</div>
                              </>
                            ) : (
                              <span className="muted">Unscored</span>
                            )}
                          </td>
                          <td>
                            {scoreItem ? (
                              <>
                                <div>{num(scoreItem.data.signalCount, 0)} signal(s)</div>
                                <div className="muted">
                                  Recency:{" "}
                                  {Math.round(
                                    num(breakdown.recencyMultiplier, 0) * 100,
                                  )}
                                  % · {num(scoreItem.data.committeeCount, 0)} contact(s)
                                </div>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>
                            <span className="gtm-badge subtle">
                              {histDelta > 0 ? `+${histDelta}` : `${histDelta}`}
                            </span>
                          </td>
                          <td>
                            {reasons.length > 0 ? (
                              <details>
                                <summary>{reasons[0]}</summary>
                                <ul className="list-disc pl-4 grid gap-1 text-xs">
                                  {reasons.map((r, i) => (
                                    <li key={i}>{r}</li>
                                  ))}
                                </ul>
                              </details>
                            ) : (
                              <span className="muted">Click Score to compute breakdown.</span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "score",
                                  { targetId: target.id },
                                  () => `Re-scored ${target.company}.`,
                                )
                              }
                            >
                              Score
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel grid gap-3">
            <h3>Configure scoring weights &amp; recency decay</h3>
            <div className="fields">
              <label>
                ICP fit weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.icpFit}
                  onChange={(e) =>
                    setWeights({ ...weights, icpFit: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>
              <label>
                Buying signals weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.signals}
                  onChange={(e) =>
                    setWeights({ ...weights, signals: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>
              <label>
                Buying committee weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.committee}
                  onChange={(e) =>
                    setWeights({
                      ...weights,
                      committee: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label>
                Account momentum weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.momentum}
                  onChange={(e) =>
                    setWeights({
                      ...weights,
                      momentum: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label>
                Knowledge alignment weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.knowledge}
                  onChange={(e) =>
                    setWeights({
                      ...weights,
                      knowledge: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label>
                Lookalike similarity weight
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={weights.lookalike}
                  onChange={(e) =>
                    setWeights({
                      ...weights,
                      lookalike: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label>
                Signal recency half-life (days)
                <input
                  type="number"
                  min={7}
                  max={180}
                  value={recencyHalfLifeDays}
                  onChange={(e) =>
                    setRecencyHalfLifeDays(Math.max(7, Number(e.target.value) || 30))
                  }
                />
              </label>
              <label>
                Mark stale after (days)
                <input
                  type="number"
                  min={3}
                  max={180}
                  value={staleAfterDays}
                  onChange={(e) =>
                    setStaleAfterDays(Math.max(3, Number(e.target.value) || 21))
                  }
                />
              </label>
              <label>
                Historical learning max impact (±pts)
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={historicalMaxImpact}
                  onChange={(e) =>
                    setHistoricalMaxImpact(Math.max(0, Math.min(30, Number(e.target.value) || 0)))
                  }
                />
              </label>
              <label>
                High-priority alert score threshold
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={minAlertScore}
                  onChange={(e) =>
                    setMinAlertScore(Math.max(1, Math.min(100, Number(e.target.value) || 70)))
                  }
                />
              </label>
            </div>
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void exec(
                    "save_score_config",
                    {
                      weights,
                      recencyHalfLifeDays,
                      staleAfterDays,
                      historicalMaxImpact,
                      minAlertScore,
                      rescoreAll: true,
                    },
                    (res) =>
                      `Saved scoring model & re-scored ${num(res.rescored)} account(s).`,
                  )
                }
              >
                Save weights &amp; re-score all
              </button>
            </div>
          </section>
        </>
      ) : null}

      {/* TAB 5: DORMANT LEAD RECOVERY INTO ENGAGEMENT */}
      {tab === "dormant" ? (
        <section className="panel grid gap-3">
          <div className="row justify-between">
            <div>
              <h3>Dormant lead recovery into Engagement ({unifiedDormant.length})</h3>
              <p className="muted">
                Reactivate past enquiries by promoting non-excluded leads into campaign targets,
                mapping their contact, logging a recovery signal, scoring the account, and generating
                an un-sent draft message in Engagement for review.
              </p>
            </div>
            <div className="row">
              <button type="button" onClick={() => go("engage")}>
                Open Engagement drafts
              </button>
              <button type="button" onClick={() => go("delivery")}>
                Open Delivery approvals
              </button>
            </div>
          </div>

          <div className="fields">
            <label>
              Draft outreach channel
              <select
                value={dormantChannel}
                onChange={(e) =>
                  setDormantChannel(e.target.value as "email" | "linkedin")
                }
              >
                <option value="email">Email draft</option>
                <option value="linkedin">LinkedIn draft</option>
              </select>
            </label>
            <label>
              Custom reactivation angle (optional)
              <input
                value={dormantAngle}
                onChange={(e) => setDormantAngle(e.target.value)}
                placeholder="New Q4 engineering capacity & recent case study"
              />
            </label>
          </div>
          <div className="row justify-between">
            <div className="row">
              <label className="row">
                <input
                  type="checkbox"
                  checked={dormantTask}
                  onChange={(e) => setDormantTask(e.target.checked)}
                />
                Create staff follow-up task
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={dormantApproval}
                  onChange={(e) => setDormantApproval(e.target.checked)}
                />
                Request client copy approval (Delivery / Portal)
              </label>
            </div>
            <button
              type="button"
              className="primary"
              disabled={busy || selectedDormantIds.length === 0}
              onClick={() =>
                void exec(
                  "recover_dormant",
                  {
                    leadIds: selectedDormantIds,
                    channel: dormantChannel,
                    customAngle: dormantAngle,
                    createApproval: dormantApproval,
                    createTask: dormantTask,
                  },
                  (res) => {
                    const rec = Array.isArray(res.recovered) ? res.recovered.length : 0;
                    const sk = Array.isArray(res.skipped) ? res.skipped.length : 0;
                    setSelectedDormantIds([]);
                    return `Recovered ${rec} dormant lead(s) into campaign & Engagement drafts (${sk} skipped). Open Engage to request send approval before sending.`;
                  },
                )
              }
            >
              Recover selected ({selectedDormantIds.length}) into Engagement
            </button>
          </div>

          {unifiedDormant.length === 0 ? (
            <p className="muted">
              No dormant leads loaded yet. Import a CSV list below or add dormant leads during client onboarding.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>Select</th>
                    <th>Company &amp; Website</th>
                    <th>Contact</th>
                    <th>Prior Context</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {unifiedDormant.map((d) => {
                    const url = safeHref(d.website);
                    return (
                      <tr key={d.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select dormant lead ${d.company}`}
                            checked={selectedDormantIds.includes(d.id)}
                            disabled={d.excludedMatch}
                            onChange={() =>
                              toggleSelected(
                                d.id,
                                selectedDormantIds,
                                setSelectedDormantIds,
                              )
                            }
                          />
                        </td>
                        <td>
                          <div className="font-semibold">{d.company}</div>
                          {url ? (
                            <a href={url} target="_blank" rel="noreferrer">
                              {d.website}
                            </a>
                          ) : (
                            <span className="muted">{d.website || "No website"}</span>
                          )}
                          {d.excludedMatch ? (
                            <div className="text-red-700 text-xs font-semibold">
                              Excluded
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div>{d.contactName || "—"}</div>
                          <div className="muted">{d.contactEmail || "No email"}</div>
                        </td>
                        <td>
                          <div>{d.note || "—"}</div>
                          <div className="muted">{d.source}</div>
                        </td>
                        <td>
                          <span className="gtm-badge subtle">
                            {d.status.replace(/_/g, " ")}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <details>
            <summary>Import dormant leads (CSV / TSV paste — $0 local flow)</summary>
            <div className="grid gap-2">
              <label>
                Paste rows (Company, Website, Contact Name, Contact Email, Source, Note)
                <textarea
                  rows={4}
                  value={dormantCsvText}
                  onChange={(e) => setDormantCsvText(e.target.value)}
                  placeholder={"Company, Website, Contact, Email, Source, Note\nDelta Systems, https://deltasystems.example, Rohan Shah, rohan@deltasystems.example, Trade show, Requested quote last year"}
                />
              </label>
              <div className="row">
                <button
                  type="button"
                  disabled={busy || !dormantCsvText.trim()}
                  onClick={() =>
                    void exec(
                      "import_dormant",
                      { csvText: dormantCsvText },
                      (res) => {
                        setDormantCsvText("");
                        return `Imported ${num(res.added)} dormant lead(s) (${num(res.skippedDuplicates)} duplicates skipped).`;
                      },
                    )
                  }
                >
                  Import dormant leads
                </button>
              </div>
            </div>
          </details>
        </section>
      ) : null}
    </div>
  );
}
