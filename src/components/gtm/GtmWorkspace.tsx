"use client";

import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import {
  GTM_SECTIONS,
  OPERATIONAL_DEFAULT_SECTION,
  canAccessSection,
  getSectionMeta,
  isAdminOnlySection,
  isAgencyOnlySection,
  isSectionKey,
  type GtmSectionMeta,
  type GtmWorkspaceData,
  type PanelProps,
  type SectionKey,
  type WorkspaceId,
} from "@/lib/gtm/model";

function PanelLoading({ label = "Loading module…" }: { label?: string }) {
  return (
    <div className="panel">
      <p className="muted">{label}</p>
    </div>
  );
}

const SectionPanels: Record<SectionKey, ComponentType<PanelProps>> = {
  founder: dynamic(() => import("@/components/gtm/founder"), {
    loading: () => <PanelLoading />,
  }),
  acquisition: dynamic(() => import("@/components/gtm/acquisition"), {
    loading: () => <PanelLoading />,
  }),
  audits: dynamic(() => import("@/components/gtm/audits"), {
    loading: () => <PanelLoading />,
  }),
  pricing: dynamic(() => import("@/components/gtm/pricing"), {
    loading: () => <PanelLoading />,
  }),
  proof: dynamic(() => import("@/components/gtm/proof"), {
    loading: () => <PanelLoading />,
  }),
  dna: dynamic(() => import("@/components/gtm/dna"), {
    loading: () => <PanelLoading />,
  }),
  demand: dynamic(() => import("@/components/gtm/demand"), {
    loading: () => <PanelLoading />,
  }),
  discover: dynamic(() => import("@/components/gtm/discover"), {
    loading: () => <PanelLoading />,
  }),
  radar: dynamic(() => import("@/components/gtm/radar"), {
    loading: () => <PanelLoading />,
  }),
  knowledge: dynamic(() => import("@/components/gtm/knowledge"), {
    loading: () => <PanelLoading />,
  }),
  engage: dynamic(() => import("@/components/gtm/engage"), {
    loading: () => <PanelLoading />,
  }),
  relationships: dynamic(() => import("@/components/gtm/relationships"), {
    loading: () => <PanelLoading />,
  }),
  sales: dynamic(() => import("@/components/gtm/sales"), {
    loading: () => <PanelLoading />,
  }),
  rooms: dynamic(() => import("@/components/gtm/rooms"), {
    loading: () => <PanelLoading />,
  }),
  rescue: dynamic(() => import("@/components/gtm/rescue"), {
    loading: () => <PanelLoading />,
  }),
  revenue: dynamic(() => import("@/components/gtm/revenue"), {
    loading: () => <PanelLoading />,
  }),
  delivery: dynamic(() => import("@/components/gtm/delivery"), {
    loading: () => <PanelLoading />,
  }),
  command: dynamic(() => import("@/components/gtm/command"), {
    loading: () => <PanelLoading />,
  }),
};

const COMMAND_TABS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "briefing", label: "Briefing" },
  { key: "ai", label: "AI Command" },
  { key: "workflows", label: "Workflows" },
  { key: "agents", label: "Agents" },
  { key: "approvals", label: "Approvals" },
  { key: "analytics", label: "Analytics" },
];

const VALID_COMMAND_TABS = new Set(COMMAND_TABS.map((t) => t.key));

const WORKSPACE_LABELS: ReadonlyArray<{ id: WorkspaceId; label: string }> = [
  { id: "business", label: "Marvoz Business" },
  { id: "operations", label: "Client Operations" },
  { id: "platform", label: "Platform Management" },
];

type ErrorBoundaryProps = {
  children: ReactNode;
  resetKey: string;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

class SectionErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="gtm-alert">
          <div className="row justify-between">
            <span>This GTM section encountered a display error.</span>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function GtmWorkspace() {
  const {
    role,
    basePath,
    growthLabId: sessionGrowthLabId,
    setGrowthLabId,
    expireSession,
  } = useAdminSession();
  const router = useRouter();
  const pathname = usePathname() || `${basePath}/gtm`;
  const searchParams = useSearchParams();

  const rawSection = searchParams.get("section")?.trim() || "";
  const urlClientId = searchParams.get("clientId")?.trim() || "";
  const rawTab = searchParams.get("tab")?.trim() || "";
  const activeCommandTab = VALID_COMMAND_TABS.has(rawTab) ? rawTab : "briefing";

  const [data, setData] = useState<GtmWorkspaceData | null>(null);
  const [selectedClientId, setSelectedClientId] = useState(urlClientId);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const knownLabId = data ? data.growthLabId : (sessionGrowthLabId ?? null);
  const hasLabAccess = role === "admin" || Boolean(knownLabId);

  const activeSection: SectionKey = useMemo(() => {
    if (isSectionKey(rawSection)) {
      if (isAdminOnlySection(rawSection) && role !== "admin") {
        return OPERATIONAL_DEFAULT_SECTION;
      }
      if (data !== null && !canAccessSection(rawSection, role, hasLabAccess)) {
        return OPERATIONAL_DEFAULT_SECTION;
      }
      return rawSection;
    }
    if (role === "admin") {
      if (!urlClientId) return "founder";
      if (knownLabId && urlClientId === knownLabId) return "founder";
    }
    return OPERATIONAL_DEFAULT_SECTION;
  }, [rawSection, role, data, hasLabAccess, urlClientId, knownLabId]);

  const loadSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeClientRef = useRef(urlClientId);
  const loadedClientRef = useRef<string | null>(null);
  const lastNonLabClientRef = useRef("");
  const explicitLabSelectionRef = useRef(false);
  const hasDataRef = useRef(false);
  const clientsRef = useRef<GtmWorkspaceData["clients"]>([]);
  const knownLabIdRef = useRef<string | null>(knownLabId);
  knownLabIdRef.current = knownLabId;
  const pendingActionsRef = useRef(0);
  const activeSectionRef = useRef<SectionKey>(activeSection);
  activeSectionRef.current = activeSection;
  const activeCommandTabRef = useRef<string>(
    VALID_COMMAND_TABS.has(rawTab) ? rawTab : "",
  );
  activeCommandTabRef.current = VALID_COMMAND_TABS.has(rawTab) ? rawTab : "";
  const currentQueryRef = useRef(searchParams.toString());
  currentQueryRef.current = searchParams.toString();

  const syncQuery = useCallback(
    (
      nextSection: SectionKey,
      nextClientId: string,
      options?: { push?: boolean; tab?: string },
    ) => {
      const params = new URLSearchParams();
      params.set("section", nextSection);
      if (nextSection === "command") {
        const nextTab =
          options?.tab !== undefined ? options.tab : activeCommandTabRef.current;
        if (nextTab && VALID_COMMAND_TABS.has(nextTab)) {
          params.set("tab", nextTab);
        }
      }
      if (nextClientId) params.set("clientId", nextClientId);
      const nextQuery = params.toString();
      if (nextQuery !== currentQueryRef.current) {
        currentQueryRef.current = nextQuery;
        const target = `${pathname}?${nextQuery}`;
        if (options?.push) {
          router.push(target, { scroll: false });
        } else {
          router.replace(target, { scroll: false });
        }
      }
    },
    [pathname, router],
  );

  const loadWorkspace = useCallback(
    async (
      requestedClientId: string,
      options?: {
        section?: SectionKey;
        allowFallback?: boolean;
        quiet?: boolean;
      },
    ): Promise<boolean> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++loadSeqRef.current;
      const requestedSection = options?.section;

      if (!options?.quiet) {
        if (hasDataRef.current) setSwitching(true);
        else setLoading(true);
      }

      const params = new URLSearchParams();
      if (requestedClientId) params.set("clientId", requestedClientId);
      if (requestedSection && isAgencyOnlySection(requestedSection)) {
        params.set("section", requestedSection);
      }
      const query = params.toString() ? `?${params.toString()}` : "";

      try {
        const res = await adminFetch(`/api/admin/gtm${query}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== loadSeqRef.current) {
          return false;
        }

        if (
          (res.status === 403 || res.status === 404 || res.status === 400) &&
          options?.allowFallback
        ) {
          if (requestedSection && isAgencyOnlySection(requestedSection)) {
            setNotice(
              "That Marvoz Business module requires administrator or Growth Lab access. Opened Client Operations.",
            );
            activeSectionRef.current = OPERATIONAL_DEFAULT_SECTION;
            return loadWorkspace("", {
              section: OPERATIONAL_DEFAULT_SECTION,
              allowFallback: false,
              quiet: options?.quiet,
            });
          }
          if (requestedClientId) {
            setNotice(
              "Requested client was unavailable or unassigned. Loaded your accessible workspace.",
            );
            return loadWorkspace("", {
              allowFallback: false,
              quiet: options?.quiet,
            });
          }
        }

        const body = (await res.json().catch(() => null)) as
          | (GtmWorkspaceData & { error?: string })
          | null;

        if (controller.signal.aborted || seq !== loadSeqRef.current) {
          return false;
        }

        if (!res.ok || !body) {
          setError(body?.error || "Could not load GTM workspace.");
          return false;
        }

        const resolvedLabId =
          typeof body.growthLabId === "string" && body.growthLabId
            ? body.growthLabId
            : null;
        knownLabIdRef.current = resolvedLabId;
        setGrowthLabId?.(resolvedLabId);

        const nextClients = Array.isArray(body.clients) ? body.clients : [];
        clientsRef.current = nextClients;

        const resolvedClientId = body.context?.campaign.id ?? "";
        if (resolvedClientId && resolvedClientId !== resolvedLabId) {
          lastNonLabClientRef.current = resolvedClientId;
        }
        loadedClientRef.current = resolvedClientId;
        activeClientRef.current = resolvedClientId;
        hasDataRef.current = true;
        setSelectedClientId(resolvedClientId);
        setData({
          clients: nextClients,
          context: body.context ?? null,
          items: Array.isArray(body.items) ? body.items : [],
          growthLabId: resolvedLabId,
        });

        let finalSection = activeSectionRef.current;
        const resolvedHasLabAccess =
          role === "admin" || Boolean(resolvedLabId);
        if (!canAccessSection(finalSection, role, resolvedHasLabAccess)) {
          finalSection = OPERATIONAL_DEFAULT_SECTION;
          activeSectionRef.current = finalSection;
          setNotice(
            "That Marvoz Business module requires administrator or Growth Lab access. Opened Client Operations.",
          );
        }
        syncQuery(finalSection, resolvedClientId);
        return true;
      } catch (err) {
        if (controller.signal.aborted || seq !== loadSeqRef.current) {
          return false;
        }
        if (err instanceof AdminUnauthorizedError) {
          expireSession();
          return false;
        }
        setError("Could not reach the GTM workspace service.");
        return false;
      } finally {
        if (!controller.signal.aborted && seq === loadSeqRef.current) {
          setLoading(false);
          setSwitching(false);
        }
      }
    },
    [expireSession, role, setGrowthLabId, syncQuery],
  );

  // StrictMode-safe initial load + URL/back-forward/section/client sync
  useEffect(() => {
    const labId = knownLabIdRef.current;
    if (rawSection && isSectionKey(rawSection)) {
      if (isAdminOnlySection(rawSection) && role !== "admin") {
        setNotice(
          "That module is administrator-only. Opened your operational workspace.",
        );
        syncQuery(OPERATIONAL_DEFAULT_SECTION, urlClientId);
        return;
      }
      if (
        hasDataRef.current &&
        !canAccessSection(rawSection, role, role === "admin" || Boolean(labId))
      ) {
        setNotice(
          "That Marvoz Business module requires administrator or Growth Lab access. Opened Client Operations.",
        );
        syncQuery(OPERATIONAL_DEFAULT_SECTION, urlClientId);
        return;
      }
    }

    const agencyOnly = isAgencyOnlySection(activeSection);

    if (agencyOnly) {
      explicitLabSelectionRef.current = false;
      if (hasDataRef.current && labId && loadedClientRef.current === labId) {
        activeClientRef.current = labId;
        setSelectedClientId(labId);
        if (urlClientId !== labId || rawSection !== activeSection) {
          syncQuery(activeSection, labId);
        }
        return;
      }
      const targetId = labId ?? "";
      activeClientRef.current = targetId;
      setSelectedClientId(targetId);
      void loadWorkspace(targetId, {
        section: activeSection,
        allowFallback: true,
      });
      return () => {
        abortRef.current?.abort();
      };
    }

    // Non-agency section (Client Operations, Proof, Platform Command)
    if (urlClientId) {
      if (labId && urlClientId !== labId) {
        lastNonLabClientRef.current = urlClientId;
        explicitLabSelectionRef.current = false;
      }
      if (hasDataRef.current && loadedClientRef.current === urlClientId) {
        activeClientRef.current = urlClientId;
        setSelectedClientId(urlClientId);
        if (rawSection !== activeSection) {
          syncQuery(activeSection, urlClientId);
        }
        return;
      }
      activeClientRef.current = urlClientId;
      setSelectedClientId(urlClientId);
      void loadWorkspace(urlClientId, { allowFallback: true });
      return () => {
        abortRef.current?.abort();
      };
    }

    // Non-agency section with NO explicit clientId in URL
    if (hasDataRef.current && loadedClientRef.current) {
      const currentLoaded = loadedClientRef.current;
      const onAutoLab =
        Boolean(labId) &&
        currentLoaded === labId &&
        !explicitLabSelectionRef.current;

      if (onAutoLab) {
        const fallbackNonLab =
          (lastNonLabClientRef.current &&
            clientsRef.current.some(
              (c) => c.id === lastNonLabClientRef.current,
            ) &&
            lastNonLabClientRef.current) ||
          clientsRef.current.find((c) => c.id !== labId)?.id ||
          "";

        if (fallbackNonLab && fallbackNonLab !== currentLoaded) {
          activeClientRef.current = fallbackNonLab;
          setSelectedClientId(fallbackNonLab);
          void loadWorkspace(fallbackNonLab, { allowFallback: true });
          return () => {
            abortRef.current?.abort();
          };
        }
      }

      activeClientRef.current = currentLoaded;
      setSelectedClientId(currentLoaded);
      syncQuery(activeSection, currentLoaded);
      return;
    }

    // Initial mount with no loaded data yet
    activeClientRef.current = "";
    setSelectedClientId("");
    void loadWorkspace("", { allowFallback: true });
    return () => {
      abortRef.current?.abort();
    };
  }, [urlClientId, rawSection, activeSection, role, loadWorkspace, syncQuery]);

  const pickNonLabClientId = useCallback((): string => {
    const labId = knownLabIdRef.current;
    const list = clientsRef.current;
    if (
      lastNonLabClientRef.current &&
      lastNonLabClientRef.current !== labId &&
      list.some((c) => c.id === lastNonLabClientRef.current)
    ) {
      return lastNonLabClientRef.current;
    }
    return list.find((c) => c.id !== labId)?.id ?? "";
  }, []);

  const handleClientChange = useCallback(
    (nextClientId: string) => {
      if (!nextClientId) return;
      const labId = knownLabIdRef.current;
      const isSelectingLab = Boolean(labId && nextClientId === labId);
      const currentSection = activeSectionRef.current;

      // Selecting an ordinary client while on an agency-only section leaves Lab cleanly
      const nextSection: SectionKey =
        isAgencyOnlySection(currentSection) && !isSelectingLab
          ? OPERATIONAL_DEFAULT_SECTION
          : currentSection;

      if (
        nextClientId === activeClientRef.current &&
        nextSection === currentSection
      ) {
        return;
      }

      setError("");
      setNotice("");
      if (isSelectingLab) {
        explicitLabSelectionRef.current = true;
      } else {
        explicitLabSelectionRef.current = false;
        lastNonLabClientRef.current = nextClientId;
      }
      activeSectionRef.current = nextSection;
      activeClientRef.current = nextClientId;
      setSelectedClientId(nextClientId);
      syncQuery(nextSection, nextClientId, { push: true });
    },
    [syncQuery],
  );

  // Used by panels (e.g. go('rooms') from Lab) and in-workspace section buttons
  const go = useCallback(
    (nextSection: string) => {
      if (!isSectionKey(nextSection)) return;
      const labId = knownLabIdRef.current;
      const currentHasLab = role === "admin" || Boolean(labId);
      if (!canAccessSection(nextSection, role, currentHasLab)) return;

      setError("");
      setNotice("");
      const currentClient =
        activeClientRef.current || loadedClientRef.current || selectedClientId;

      if (isAgencyOnlySection(nextSection)) {
        if (currentClient && currentClient !== labId) {
          lastNonLabClientRef.current = currentClient;
        }
        explicitLabSelectionRef.current = false;
        const targetLab = labId ?? "";
        activeSectionRef.current = nextSection;
        activeClientRef.current = targetLab;
        setSelectedClientId(targetLab);
        syncQuery(nextSection, targetLab, { push: true });
        return;
      }

      // Preserve current engagement (including Lab when panels call go('rooms'))
      activeSectionRef.current = nextSection;
      syncQuery(nextSection, currentClient, { push: true });
    },
    [role, selectedClientId, syncQuery],
  );

  const handleWorkspaceSwitch = useCallback(
    (wsId: WorkspaceId) => {
      setError("");
      setNotice("");
      const labId = knownLabIdRef.current;
      const currentHasLab = role === "admin" || Boolean(labId);

      if (wsId === "business") {
        const targetSection: SectionKey =
          role === "admin"
            ? "founder"
            : currentHasLab
              ? "acquisition"
              : "proof";
        go(targetSection);
        return;
      }

      const targetSection: SectionKey =
        wsId === "platform" ? "command" : OPERATIONAL_DEFAULT_SECTION;
      const currentClient =
        activeClientRef.current || loadedClientRef.current || selectedClientId;
      const shouldLeaveAutoLab =
        Boolean(labId) &&
        currentClient === labId &&
        !explicitLabSelectionRef.current;
      const nextClient = shouldLeaveAutoLab
        ? pickNonLabClientId() || currentClient
        : currentClient;

      activeSectionRef.current = targetSection;
      activeClientRef.current = nextClient;
      setSelectedClientId(nextClient);
      syncQuery(targetSection, nextClient, {
        push: true,
        tab: wsId === "platform" ? "ai" : undefined,
      });
    },
    [go, pickNonLabClientId, role, selectedClientId, syncQuery],
  );

  const handleSectionButtonClick = useCallback(
    (section: GtmSectionMeta) => {
      const labId = knownLabIdRef.current;
      if (section.agencyOnly) {
        go(section.key);
        return;
      }
      setError("");
      setNotice("");
      const currentClient =
        activeClientRef.current || loadedClientRef.current || selectedClientId;
      const shouldLeaveAutoLab =
        section.workspace !== "business" &&
        Boolean(labId) &&
        currentClient === labId &&
        !explicitLabSelectionRef.current;
      const nextClient = shouldLeaveAutoLab
        ? pickNonLabClientId() || currentClient
        : currentClient;

      activeSectionRef.current = section.key;
      activeClientRef.current = nextClient;
      setSelectedClientId(nextClient);
      syncQuery(section.key, nextClient, { push: true });
    },
    [go, pickNonLabClientId, selectedClientId, syncQuery],
  );

  const run = useCallback(
    async (action: string, payload?: unknown): Promise<unknown> => {
      const targetClientId = data?.context?.campaign.id ?? "";
      const targetSection = activeSectionRef.current;
      const labId = knownLabIdRef.current;

      if (
        !targetClientId ||
        targetClientId !== activeClientRef.current ||
        (isAgencyOnlySection(targetSection) && targetClientId !== labId)
      ) {
        const message = "Client workspace is switching. Please retry.";
        setError(message);
        throw new Error(message);
      }

      setError("");
      pendingActionsRef.current += 1;
      setActionBusy(true);

      try {
        const res = await adminFetch("/api/admin/gtm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId: targetClientId,
            section: targetSection,
            action,
            payload,
          }),
        });

        const body = (await res.json().catch(() => null)) as {
          result?: unknown;
          error?: string;
        } | null;

        if (!res.ok) {
          const message =
            (typeof body?.error === "string" && body.error) ||
            "Action could not be completed.";
          setError(message);
          throw new Error(message);
        }

        if (activeClientRef.current === targetClientId) {
          await loadWorkspace(targetClientId, {
            section: isAgencyOnlySection(targetSection)
              ? targetSection
              : undefined,
            allowFallback: false,
            quiet: true,
          });
        }

        return body?.result;
      } catch (err) {
        if (err instanceof AdminUnauthorizedError) {
          expireSession();
          const message = "Session expired. Please sign in again.";
          setError(message);
          throw new Error(message);
        }
        if (err instanceof Error) {
          setError(err.message || "Action could not be completed.");
          throw err;
        }
        const message = "Could not reach the GTM service.";
        setError(message);
        throw new Error(message);
      } finally {
        pendingActionsRef.current = Math.max(0, pendingActionsRef.current - 1);
        if (pendingActionsRef.current === 0) {
          setActionBusy(false);
        }
      }
    },
    [data?.context?.campaign.id, expireSession, loadWorkspace],
  );

  const sectionMeta = getSectionMeta(activeSection);
  const activeWorkspace = sectionMeta.workspace;
  const ActivePanel = SectionPanels[activeSection];
  const context = data?.context ?? null;
  const clients = data?.clients ?? [];
  const isAgencySection = isAgencyOnlySection(activeSection);
  const isLabContext = Boolean(
    context && knownLabId && context.campaign.id === knownLabId,
  );

  // Strict data-bleed barrier: never render a panel with another client's data during transitions
  const expectedClientId = isAgencySection
    ? knownLabId
    : selectedClientId || context?.campaign.id || null;
  const isClientTransitioning = Boolean(
    !context ||
      (isAgencySection && (!knownLabId || context.campaign.id !== knownLabId)) ||
      (selectedClientId && context.campaign.id !== selectedClientId) ||
      (expectedClientId && context.campaign.id !== expectedClientId),
  );
  const busy = actionBusy || switching || isClientTransitioning;

  const accessibleWorkspaceSections = useMemo(
    () =>
      GTM_SECTIONS.filter(
        (s) =>
          s.workspace === activeWorkspace &&
          canAccessSection(s.key, role, hasLabAccess),
      ),
    [activeWorkspace, role, hasLabAccess],
  );

  const groupedWorkspaceSections = useMemo(() => {
    const groups: Array<{ name: string; items: GtmSectionMeta[] }> = [];
    for (const sec of accessibleWorkspaceSections) {
      let bucket = groups.find((g) => g.name === sec.group);
      if (!bucket) {
        bucket = { name: sec.group, items: [] };
        groups.push(bucket);
      }
      bucket.items.push(sec);
    }
    return groups;
  }, [accessibleWorkspaceSections]);

  return (
    <div className="gtm">
      <div className="panel">
        <div className="row justify-between gap-3">
          <div className="row min-w-0 flex-1 gap-3">
            {clients.length > 0 && (
              <label className="gtm-client-picker">
                {isAgencySection
                  ? "Client workspace (switches out of Growth Lab)"
                  : "Client workspace"}
                <select
                  aria-label="Client workspace"
                  value={selectedClientId || context?.campaign.id || ""}
                  disabled={loading}
                  onChange={(e) => handleClientChange(e.target.value)}
                >
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {context && (
              <div className="row gap-2 sm:pt-4">
                <span className="gtm-badge">
                  {isLabContext
                    ? "Internal Growth Lab"
                    : context.service.mode === "assisted"
                      ? "Assisted delivery"
                      : "Managed delivery"}
                </span>
                <span className="gtm-badge subtle">
                  {context.role === "admin" ? "Admin" : "Manager"}
                </span>
              </div>
            )}
          </div>

          <div className="row gap-2">
            <button
              type="button"
              disabled={loading || switching}
              onClick={() => {
                setError("");
                setNotice("");
                void loadWorkspace(
                  isAgencySection
                    ? (knownLabIdRef.current ?? "")
                    : activeClientRef.current || selectedClientId,
                  {
                    section: isAgencySection ? activeSection : undefined,
                    allowFallback: true,
                  },
                );
              }}
            >
              <RefreshCw
                size={14}
                className={switching ? "animate-spin" : undefined}
              />
              Refresh
            </button>
          </div>
        </div>

        <div className="gtm-nav-shell mt-4">
          <div
            role="group"
            aria-label="GTM workspaces"
            className="gtm-ws-strip"
          >
            {WORKSPACE_LABELS.map((ws) => {
              const isCurrent = ws.id === activeWorkspace;
              return (
                <button
                  key={ws.id}
                  type="button"
                  aria-pressed={isCurrent}
                  onClick={() => handleWorkspaceSwitch(ws.id)}
                >
                  {ws.label}
                </button>
              );
            })}
          </div>

          <nav aria-label="GTM workspace modules" className="gtm-nav-groups">
            {activeWorkspace === "platform" ? (
              <div className="gtm-nav-group">
                <span className="gtm-nav-group-label">Command center views</span>
                <div className="gtm-tabs">
                  {COMMAND_TABS.map((ct) => {
                    const isCurrent =
                      activeSection === "command" && activeCommandTab === ct.key;
                    return (
                      <button
                        key={ct.key}
                        type="button"
                        aria-current={isCurrent ? "page" : undefined}
                        aria-pressed={isCurrent}
                        onClick={() => {
                          setError("");
                          activeSectionRef.current = "command";
                          syncQuery(
                            "command",
                            activeClientRef.current || selectedClientId,
                            { push: true, tab: ct.key },
                          );
                        }}
                      >
                        {ct.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              groupedWorkspaceSections.map((group) => (
                <div key={group.name} className="gtm-nav-group">
                  {groupedWorkspaceSections.length > 1 && (
                    <span className="gtm-nav-group-label">{group.name}</span>
                  )}
                  <div className="gtm-tabs">
                    {group.items.map((section) => {
                      const isActive = section.key === activeSection;
                      return (
                        <button
                          key={section.key}
                          type="button"
                          aria-current={isActive ? "page" : undefined}
                          aria-pressed={isActive}
                          onClick={() => handleSectionButtonClick(section)}
                        >
                          {section.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </nav>
        </div>
      </div>

      {notice && (
        <div role="status" className="gtm-notice row justify-between">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice("")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="gtm-alert row justify-between">
          <span className="row gap-2">
            <AlertCircle size={16} />
            {error}
          </span>
          <button
            type="button"
            aria-label="Dismiss alert"
            onClick={() => setError("")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="panel">
          <p className="muted">Loading GTM operating system…</p>
        </div>
      ) : clients.length === 0 || !context ? (
        <div className="panel space-y-3">
          <h2>No authorized client campaigns</h2>
          <p className="muted">
            {role === "manager"
              ? "No client campaigns are currently assigned to your manager account. Ask an administrator to assign access in Delivery & client access."
              : "Create a client campaign to begin operating managed or assisted GTM workflows."}
          </p>
          <div className="row">
            <Link href={`${basePath}/campaigns`} className="gtm-btn primary">
              Open client campaigns
            </Link>
          </div>
        </div>
      ) : isClientTransitioning ? (
        <PanelLoading
          label={
            isAgencySection
              ? "Switching to Marvoz Growth Lab…"
              : "Switching client workspace…"
          }
        />
      ) : (
        <>
          <header className="gtm-section-header min-w-0">
            <h2>{sectionMeta.title}</h2>
            <p className="muted">{sectionMeta.description}</p>
          </header>

          <SectionErrorBoundary
            resetKey={`${activeSection}:${context.campaign.id}`}
          >
            <ActivePanel
              key={`${activeSection}:${context.campaign.id}`}
              campaign={context.campaign}
              role={context.role}
              actor={context.actor}
              service={context.service}
              items={data?.items ?? []}
              busy={busy}
              run={run}
              go={go}
            />
          </SectionErrorBoundary>
        </>
      )}
    </div>
  );
}
