"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Info,
  Link2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import {
  GUIDE_GROUPS,
  buildHelpHref,
  getGuideGroupMeta,
  getGuideToolLabel,
  getGuideToolNames,
  isSafeClientId,
  resolveGuideDestination,
  type Guide,
  type GuideGroup,
} from "@/lib/help/model";

type IndexedGuide = {
  guide: Guide;
  toolLabel: string | null;
  searchText: string;
};

type GuideSectionBucket = {
  group: GuideGroup;
  label: string;
  description: string;
  items: IndexedGuide[];
};

function buildSearchText(guide: Guide): string {
  const groupMeta = getGuideGroupMeta(guide.group);
  const parts = [
    guide.title,
    guide.summary,
    ...guide.steps,
    guide.note ?? "",
    ...(guide.keywords ?? []),
    groupMeta.label,
    groupMeta.description,
    ...getGuideToolNames(guide),
  ];
  return parts.join(" ").toLowerCase();
}

export function KnowledgeBase() {
  const { role, basePath, growthLabId, expireSession } = useAdminSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [guides, setGuides] = useState<Guide[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<GuideGroup | "all">("all");
  const [mobileIndexOpen, setMobileIndexOpen] = useState(false);
  const [dismissedNoticeFor, setDismissedNoticeFor] = useState<string | null>(
    null,
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const articleHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const itemLinkRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const copyTimerRef = useRef<number | null>(null);

  const requestedGuideId = searchParams.get("guide")?.trim() || "";
  const rawClientId = searchParams.get("clientId")?.trim() || "";
  const preservedClientId = useMemo(() => {
    if (!isSafeClientId(rawClientId)) return null;
    if (growthLabId && rawClientId === growthLabId) return null;
    return rawClientId;
  }, [rawClientId, growthLabId]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const res = await adminFetch(`/api/admin/help?role=${role}`, {
          signal,
        });
        const data = (await res.json()) as {
          guides?: unknown;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Could not load Knowledge Base.");
        }
        if (!Array.isArray(data.guides)) {
          throw new Error("Could not read Knowledge Base guides.");
        }
        if (!signal?.aborted) {
          setGuides(data.guides as Guide[]);
        }
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof AdminUnauthorizedError) {
          expireSession();
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : "Could not load Knowledge Base.",
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [role, expireSession],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
    };
  }, [load]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Press "/" anywhere outside an input to focus the search box.
  useEffect(() => {
    function handleGlobalKeyDown(event: globalThis.KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  const indexedGuides = useMemo<IndexedGuide[]>(() => {
    if (!guides) return [];
    const byGroup = new Map<GuideGroup, IndexedGuide[]>();
    for (const meta of GUIDE_GROUPS) {
      byGroup.set(meta.id, []);
    }
    for (const guide of guides) {
      const bucket = byGroup.get(guide.group);
      const entry: IndexedGuide = {
        guide,
        toolLabel: getGuideToolLabel(guide),
        searchText: buildSearchText(guide),
      };
      if (bucket) {
        bucket.push(entry);
      }
    }
    const ordered: IndexedGuide[] = [];
    for (const meta of GUIDE_GROUPS) {
      const entries = byGroup.get(meta.id);
      if (entries) ordered.push(...entries);
    }
    return ordered;
  }, [guides]);

  const availableGroups = useMemo(() => {
    const counts = new Map<GuideGroup, number>();
    for (const item of indexedGuides) {
      counts.set(item.guide.group, (counts.get(item.guide.group) ?? 0) + 1);
    }
    return GUIDE_GROUPS.filter((g) => (counts.get(g.id) ?? 0) > 0).map(
      (g) => ({
        ...g,
        count: counts.get(g.id) ?? 0,
      }),
    );
  }, [indexedGuides]);

  const effectiveGroupFilter: GuideGroup | "all" = useMemo(() => {
    if (groupFilter === "all") return "all";
    return availableGroups.some((g) => g.id === groupFilter)
      ? groupFilter
      : "all";
  }, [groupFilter, availableGroups]);

  const searchTokens = useMemo(
    () =>
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [query],
  );

  const filteredItems = useMemo(() => {
    return indexedGuides.filter((item) => {
      if (
        effectiveGroupFilter !== "all" &&
        item.guide.group !== effectiveGroupFilter
      ) {
        return false;
      }
      if (searchTokens.length === 0) return true;
      return searchTokens.every((token) => item.searchText.includes(token));
    });
  }, [indexedGuides, effectiveGroupFilter, searchTokens]);

  const groupedFiltered = useMemo<GuideSectionBucket[]>(() => {
    const map = new Map<GuideGroup, IndexedGuide[]>();
    for (const item of filteredItems) {
      const list = map.get(item.guide.group);
      if (list) list.push(item);
      else map.set(item.guide.group, [item]);
    }
    const buckets: GuideSectionBucket[] = [];
    for (const meta of GUIDE_GROUPS) {
      const items = map.get(meta.id);
      if (items && items.length > 0) {
        buckets.push({
          group: meta.id,
          label: meta.label,
          description: meta.description,
          items,
        });
      }
    }
    return buckets;
  }, [filteredItems]);

  const flatFiltered = useMemo(
    () => groupedFiltered.flatMap((bucket) => bucket.items),
    [groupedFiltered],
  );

  const defaultEntry = useMemo<IndexedGuide | null>(() => {
    const firstStart = indexedGuides.find((i) => i.guide.group === "start");
    return firstStart ?? indexedGuides[0] ?? null;
  }, [indexedGuides]);

  const exactRequestedEntry = useMemo<IndexedGuide | null>(() => {
    if (!requestedGuideId) return null;
    return indexedGuides.find((i) => i.guide.id === requestedGuideId) ?? null;
  }, [indexedGuides, requestedGuideId]);

  const isUnavailableRequest = Boolean(
    guides && requestedGuideId && !exactRequestedEntry,
  );
  const showUnavailableNotice =
    isUnavailableRequest && dismissedNoticeFor !== requestedGuideId;

  const activeEntry = exactRequestedEntry ?? defaultEntry;
  const activeGuide = activeEntry?.guide ?? null;

  const hasLabAccess = useMemo(() => {
    if (role === "admin") return true;
    if (growthLabId) return true;
    return Boolean(
      guides?.some(
        (g) => g.section === "acquisition" || g.section === "audits",
      ),
    );
  }, [role, growthLabId, guides]);

  const activeDestination = useMemo(() => {
    if (!activeGuide) return null;
    return resolveGuideDestination(activeGuide, {
      role,
      basePath,
      hasLabAccess,
      clientId: preservedClientId,
      growthLabId,
    });
  }, [activeGuide, role, basePath, hasLabAccess, preservedClientId, growthLabId]);

  const activeOrderedIndex = useMemo(() => {
    if (!activeGuide) return -1;
    return indexedGuides.findIndex((i) => i.guide.id === activeGuide.id);
  }, [indexedGuides, activeGuide]);

  const previousGuide =
    activeOrderedIndex > 0 ? indexedGuides[activeOrderedIndex - 1].guide : null;
  const nextGuide =
    activeOrderedIndex >= 0 && activeOrderedIndex < indexedGuides.length - 1
      ? indexedGuides[activeOrderedIndex + 1].guide
      : null;

  const relatedInGroup = useMemo(() => {
    if (!activeGuide) return [];
    return indexedGuides
      .filter(
        (i) =>
          i.guide.group === activeGuide.group && i.guide.id !== activeGuide.id,
      )
      .slice(0, 4);
  }, [indexedGuides, activeGuide]);

  const isFiltering =
    searchTokens.length > 0 || effectiveGroupFilter !== "all";
  const showIndexFirstOnMobile = searchTokens.length > 0 || mobileIndexOpen;

  function resetSearchAndFilters() {
    setQuery("");
    setGroupFilter("all");
    searchInputRef.current?.focus();
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (query) {
        event.preventDefault();
        setQuery("");
      } else {
        searchInputRef.current?.blur();
      }
      return;
    }
    if (event.key === "ArrowDown" && flatFiltered.length > 0) {
      event.preventDefault();
      setMobileIndexOpen(true);
      itemLinkRefs.current[0]?.focus();
      return;
    }
    if (
      event.key === "Enter" &&
      searchTokens.length > 0 &&
      flatFiltered.length > 0
    ) {
      event.preventDefault();
      const first = flatFiltered[0].guide;
      const href = buildHelpHref(basePath, first.id, preservedClientId);
      setMobileIndexOpen(false);
      if (activeGuide?.id !== first.id) {
        router.push(href, { scroll: false });
      }
      window.requestAnimationFrame(() => {
        articleHeadingRef.current?.focus();
      });
    }
  }

  function handleIndexKeyDown(
    event: KeyboardEvent<HTMLAnchorElement>,
    index: number,
  ) {
    const total = flatFiltered.length;
    if (total === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (index + 1) % total;
      itemLinkRefs.current[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = (index - 1 + total) % total;
      itemLinkRefs.current[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      itemLinkRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      itemLinkRefs.current[total - 1]?.focus();
    }
  }

  async function handleCopyGuideLink() {
    if (!activeGuide || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}${buildHelpHref(basePath, activeGuide.id, null)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
      }, 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const activeGroupMeta = activeGuide
    ? getGuideGroupMeta(activeGuide.group)
    : null;

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <section className="rounded-2xl border border-[#DCD9CF] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#143D32]">
              Staff Training
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#181C1B]">
              Knowledge Base
            </h1>
            <p className="mt-1 text-sm text-[#555E5B]">
              Plain, task-focused guides for every tool available in your
              workspace.
            </p>
          </div>
          {guides && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1 text-xs font-medium text-[#181C1B]">
                <BookOpen className="h-3.5 w-3.5 text-[#143D32]" />
                <span>
                  {role === "admin" ? "Admin guides" : "Manager guides"}
                </span>
                <span className="font-mono text-[11px] text-[#555E5B] tabular-nums">
                  · {indexedGuides.length}
                </span>
              </span>
            </div>
          )}
        </div>

        <div className="mt-4">
          <label htmlFor="kb-search" className="sr-only">
            Search Knowledge Base guides
          </label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#555E5B]"
            />
            <input
              ref={searchInputRef}
              id="kb-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search guides, tools, or tasks (e.g. onboarding, deal room, audit)..."
              autoComplete="off"
              spellCheck={false}
              style={{
                marginTop: 0,
                paddingTop: "0.625rem",
                paddingBottom: "0.625rem",
                paddingLeft: "2.5rem",
                paddingRight: query ? "2.5rem" : "0.9rem",
              }}
              className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/55 py-2.5 text-sm text-[#181C1B] placeholder:text-[#555E5B]/70 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#555E5B] transition-colors hover:bg-[#ECEAE3] hover:text-[#181C1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#555E5B]">
            <div aria-live="polite">
              {guides ? (
                isFiltering ? (
                  <span>
                    Showing{" "}
                    <strong className="font-semibold text-[#181C1B] tabular-nums">
                      {flatFiltered.length}
                    </strong>{" "}
                    of{" "}
                    <span className="tabular-nums">{indexedGuides.length}</span>{" "}
                    guides
                  </span>
                ) : (
                  <span>
                    Browse by area below or type multiple words to narrow
                    results.
                  </span>
                )
              ) : (
                <span>Loading workspace guides…</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {isFiltering && (
                <button
                  type="button"
                  onClick={resetSearchAndFilters}
                  className="font-semibold text-[#143D32] underline underline-offset-2 hover:text-[#0F2E26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
                >
                  Reset filters
                </button>
              )}
              <span className="hidden font-mono text-[11px] text-[#555E5B]/85 sm:inline">
                Press / to search · ↑ ↓ to move
              </span>
            </div>
          </div>
        </div>

        {/* Group filter strip */}
        {availableGroups.length > 1 && (
          <div
            role="group"
            aria-label="Filter guides by section"
            className="mt-4 flex flex-wrap gap-1.5 border-t border-[#DCD9CF] pt-3.5"
          >
            <button
              type="button"
              aria-pressed={effectiveGroupFilter === "all"}
              onClick={() => setGroupFilter("all")}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35 ${
                effectiveGroupFilter === "all"
                  ? "border-[#143D32] bg-[#143D32] text-white"
                  : "border-[#DCD9CF] bg-[#F5F4F0] text-[#181C1B] hover:border-[#143D32]/45 hover:bg-white hover:text-[#143D32]"
              }`}
            >
              All ({indexedGuides.length})
            </button>
            {availableGroups.map((group) => {
              const active = effectiveGroupFilter === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGroupFilter(group.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35 ${
                    active
                      ? "border-[#143D32] bg-[#143D32] text-white"
                      : "border-[#DCD9CF] bg-[#F5F4F0] text-[#181C1B] hover:border-[#143D32]/45 hover:bg-white hover:text-[#143D32]"
                  }`}
                >
                  {group.label}{" "}
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? "text-white/80" : "text-[#555E5B]"
                    }`}
                  >
                    {group.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Graceful recovery notice for restricted or invalid guide URLs */}
      {showUnavailableNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-xl border border-[#DCD9CF] bg-[#ECEAE3]/75 px-4 py-3 text-sm text-[#181C1B]"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#143D32]" />
            <span>
              That guide is not available for your workspace. Showing the
              default guide instead.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedNoticeFor(requestedGuideId)}
            aria-label="Dismiss notice"
            className="rounded-lg p-1 text-[#555E5B] hover:bg-white hover:text-[#181C1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Error state with Retry */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="gtm-btn"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Loading state */}
      {loading && !guides ? (
        <div className="grid gap-5 md:grid-cols-[270px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
          <div className="rounded-2xl border border-[#DCD9CF] bg-white p-4">
            <div className="animate-gtm-shimmer h-4 w-28 rounded-md" />
            <div className="mt-4 space-y-2.5">
              <div className="animate-gtm-shimmer h-9 rounded-xl" />
              <div className="animate-gtm-shimmer h-9 rounded-xl" />
              <div className="animate-gtm-shimmer h-9 rounded-xl" />
              <div className="animate-gtm-shimmer h-9 rounded-xl" />
            </div>
          </div>
          <div className="rounded-2xl border border-[#DCD9CF] bg-white p-6">
            <div className="animate-gtm-shimmer h-4 w-24 rounded-md" />
            <div className="animate-gtm-shimmer mt-3 h-7 w-2/3 rounded-md" />
            <div className="animate-gtm-shimmer mt-3 h-4 w-full rounded-md" />
            <div className="animate-gtm-shimmer mt-2 h-4 w-5/6 rounded-md" />
            <div className="mt-6 space-y-3 border-t border-[#DCD9CF] pt-5">
              <div className="animate-gtm-shimmer h-12 rounded-xl" />
              <div className="animate-gtm-shimmer h-12 rounded-xl" />
              <div className="animate-gtm-shimmer h-12 rounded-xl" />
            </div>
          </div>
        </div>
      ) : guides && indexedGuides.length === 0 ? (
        <section className="rounded-2xl border border-[#DCD9CF] bg-white p-8 text-center">
          <p className="text-sm text-[#555E5B]">
            No guides are currently available for your workspace.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="gtm-btn mt-4"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload guides
          </button>
        </section>
      ) : guides ? (
        <>
          {/* Mobile quick toggle between active guide and index */}
          <div className="md:hidden">
            <button
              type="button"
              aria-expanded={showIndexFirstOnMobile}
              onClick={() => setMobileIndexOpen((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-xl border border-[#DCD9CF] bg-white px-4 py-2.5 text-xs font-semibold text-[#181C1B] shadow-xs hover:border-[#143D32]/45"
            >
              <span>
                {showIndexFirstOnMobile
                  ? "Show current guide first"
                  : `Browse all guides (${flatFiltered.length})`}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-[#143D32] transition-transform ${
                  showIndexFirstOnMobile ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <div className="grid items-start gap-5 md:grid-cols-[270px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
            {/* Left column: Grouped browsable index */}
            <aside
              aria-label="Guide directory"
              className={`rounded-2xl border border-[#DCD9CF] bg-white p-3.5 shadow-xs md:sticky md:top-20 md:order-1 md:max-h-[calc(100vh-6.5rem)] md:overflow-y-auto ${
                showIndexFirstOnMobile ? "order-1" : "order-2"
              }`}
            >
              {flatFiltered.length === 0 ? (
                <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4 text-center">
                  <div className="text-sm font-semibold text-[#181C1B]">
                    No matching guides
                  </div>
                  <p className="mt-1 text-xs text-[#555E5B]">
                    {query.trim()
                      ? `Nothing matched "${query.trim()}". Try fewer words or a tool name.`
                      : "No guides in this section match the current filter."}
                  </p>
                  <button
                    type="button"
                    onClick={resetSearchAndFilters}
                    className="gtm-btn primary mt-3"
                  >
                    Reset search
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {(() => {
                    let flatIndex = 0;
                    return groupedFiltered.map((bucket) => (
                      <section
                        key={bucket.group}
                        aria-label={bucket.label}
                        className="space-y-1"
                      >
                        <div className="flex items-center justify-between px-2 pb-1">
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#555E5B]">
                            {bucket.label}
                          </span>
                          <span className="font-mono text-[10px] text-[#555E5B] tabular-nums">
                            {bucket.items.length}
                          </span>
                        </div>
                        <ul className="space-y-1">
                          {bucket.items.map((item) => {
                            const currentIndex = flatIndex++;
                            const isActive = activeGuide?.id === item.guide.id;
                            const href = buildHelpHref(
                              basePath,
                              item.guide.id,
                              preservedClientId,
                            );
                            return (
                              <li key={item.guide.id}>
                                <Link
                                  ref={(el) => {
                                    itemLinkRefs.current[currentIndex] = el;
                                  }}
                                  href={href}
                                  scroll={false}
                                  onClick={() => {
                                    setMobileIndexOpen(false);
                                    setDismissedNoticeFor(null);
                                  }}
                                  onKeyDown={(e) =>
                                    handleIndexKeyDown(e, currentIndex)
                                  }
                                  aria-current={isActive ? "page" : undefined}
                                  style={{
                                    textDecoration: "none",
                                    color: isActive ? "#FFFFFF" : "#181C1B",
                                  }}
                                  className={`block rounded-xl px-2.5 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/40 ${
                                    isActive
                                      ? "bg-[#143D32] shadow-xs"
                                      : "hover:bg-[#F5F4F0]"
                                  }`}
                                >
                                  <div className="text-[13px] font-semibold leading-snug">
                                    {item.guide.title}
                                  </div>
                                  {item.toolLabel && (
                                    <div
                                      className={`mt-0.5 text-[11px] leading-tight ${
                                        isActive
                                          ? "text-white/75"
                                          : "text-[#555E5B]"
                                      }`}
                                    >
                                      {item.toolLabel}
                                    </div>
                                  )}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ));
                  })()}
                </div>
              )}
            </aside>

            {/* Right column: Active guide reading surface */}
            <section
              aria-labelledby="kb-article-title"
              className={`rounded-2xl border border-[#DCD9CF] bg-white p-5 shadow-xs sm:p-7 md:order-2 ${
                showIndexFirstOnMobile ? "order-2" : "order-1"
              }`}
            >
              {activeGuide ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {activeGroupMeta && (
                        <span className="inline-flex items-center rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#143D32]">
                          {activeGroupMeta.label}
                        </span>
                      )}
                      {activeEntry?.toolLabel && (
                        <span className="inline-flex items-center rounded-full border border-[#DCD9CF] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#555E5B]">
                          {activeEntry.toolLabel}
                        </span>
                      )}
                      {activeGuide.only === "admin" && (
                        <span className="inline-flex items-center rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-2.5 py-0.5 text-[11px] font-medium text-[#143D32]">
                          Admin only
                        </span>
                      )}
                      {activeGuide.only === "manager" && (
                        <span className="inline-flex items-center rounded-full border border-[#143D32]/25 bg-[#143D32]/5 px-2.5 py-0.5 text-[11px] font-medium text-[#143D32]">
                          Manager guide
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyGuideLink()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2.5 py-1 text-[11px] font-medium text-[#555E5B] transition-colors hover:border-[#143D32]/40 hover:bg-white hover:text-[#181C1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#143D32]" />
                          <span className="text-[#143D32]">Link copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Copy link</span>
                        </>
                      )}
                    </button>
                  </div>

                  <h2
                    id="kb-article-title"
                    ref={articleHeadingRef}
                    tabIndex={-1}
                    className="mt-3 text-xl font-bold tracking-tight text-[#181C1B] focus:outline-none sm:text-2xl"
                  >
                    {activeGuide.title}
                  </h2>

                  <p className="mt-2.5 text-sm leading-relaxed text-[#555E5B] sm:text-[15px]">
                    {activeGuide.summary}
                  </p>

                  {activeDestination && (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <Link
                        href={activeDestination.href}
                        className="gtm-btn primary apple-press"
                      >
                        <span>Open {activeDestination.label}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      </Link>
                      {activeDestination.retainsClient && (
                        <span className="text-xs text-[#555E5B]">
                          Opens with your current client selected
                        </span>
                      )}
                    </div>
                  )}

                  <div className="my-6 border-t border-[#DCD9CF]" />

                  <div>
                    <h3
                      style={{ fontSize: "0.7rem" }}
                      className="font-mono font-semibold uppercase tracking-[0.12em] text-[#143D32]"
                    >
                      Steps
                    </h3>
                    <ol className="mt-3 space-y-3">
                      {activeGuide.steps.map((step, idx) => (
                        <li
                          key={`${activeGuide.id}-step-${idx}`}
                          className="flex items-start gap-3 rounded-xl border border-[#DCD9CF]/80 bg-[#F5F4F0]/45 px-3.5 py-3 text-sm leading-relaxed text-[#181C1B]"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#DCD9CF] bg-white font-mono text-xs font-semibold text-[#143D32] tabular-nums"
                          >
                            {idx + 1}
                          </span>
                          <span className="min-w-0 flex-1">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {activeGuide.note && (
                    <div className="mt-5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
                      <div className="flex items-start gap-2.5">
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#143D32]" />
                        <div className="min-w-0 text-sm leading-relaxed text-[#181C1B]">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#143D32]">
                            Important note
                          </div>
                          <div className="mt-1">{activeGuide.note}</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {relatedInGroup.length > 0 && (
                    <div className="mt-6 border-t border-[#DCD9CF] pt-5">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#555E5B]">
                        More in {activeGroupMeta?.label}
                      </div>
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                        {relatedInGroup.map((rel) => (
                          <Link
                            key={rel.guide.id}
                            href={buildHelpHref(
                              basePath,
                              rel.guide.id,
                              preservedClientId,
                            )}
                            scroll={false}
                            onClick={() => setDismissedNoticeFor(null)}
                            style={{
                              textDecoration: "none",
                              color: "#181C1B",
                            }}
                            className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/55 px-3 py-2.5 transition-colors hover:border-[#143D32]/45 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
                          >
                            <div className="text-xs font-semibold text-[#181C1B]">
                              {rel.guide.title}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#555E5B]">
                              {rel.guide.summary}
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Sequential Previous / Next navigation */}
                  {(previousGuide || nextGuide) && (
                    <nav
                      aria-label="Guide pagination"
                      className="mt-6 grid gap-2.5 border-t border-[#DCD9CF] pt-5 sm:grid-cols-2"
                    >
                      {previousGuide ? (
                        <Link
                          href={buildHelpHref(
                            basePath,
                            previousGuide.id,
                            preservedClientId,
                          )}
                          scroll={false}
                          onClick={() => setDismissedNoticeFor(null)}
                          style={{
                            textDecoration: "none",
                            color: "#181C1B",
                          }}
                          className="flex items-center gap-2.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/55 px-3.5 py-2.5 transition-colors hover:border-[#143D32]/45 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
                        >
                          <ArrowLeft className="h-4 w-4 shrink-0 text-[#143D32]" />
                          <span className="min-w-0">
                            <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#555E5B]">
                              Previous
                            </span>
                            <span className="block truncate text-xs font-semibold text-[#181C1B]">
                              {previousGuide.title}
                            </span>
                          </span>
                        </Link>
                      ) : (
                        <div />
                      )}

                      {nextGuide && (
                        <Link
                          href={buildHelpHref(
                            basePath,
                            nextGuide.id,
                            preservedClientId,
                          )}
                          scroll={false}
                          onClick={() => setDismissedNoticeFor(null)}
                          style={{
                            textDecoration: "none",
                            color: "#181C1B",
                          }}
                          className="flex items-center justify-end gap-2.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/55 px-3.5 py-2.5 text-right transition-colors hover:border-[#143D32]/45 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143D32]/35"
                        >
                          <span className="min-w-0">
                            <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#555E5B]">
                              Next
                            </span>
                            <span className="block truncate text-xs font-semibold text-[#181C1B]">
                              {nextGuide.title}
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-[#143D32]" />
                        </Link>
                      )}
                    </nav>
                  )}
                </>
              ) : null}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
