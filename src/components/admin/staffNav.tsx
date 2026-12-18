"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Award,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  ChevronDown,
  ClipboardList,
  Compass,
  Cpu,
  Database,
  FileCheck2,
  FileSearch,
  Gauge,
  GitBranch,
  Handshake,
  Home,
  KeyRound,
  Layers,
  Receipt,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  OPERATIONAL_DEFAULT_SECTION,
  isAgencyOnlySection,
  isSectionKey,
  type SectionKey,
  type WorkspaceId,
} from "@/lib/gtm/model";
import { isSafeClientId } from "@/lib/help/model";

export type StaffRole = "admin" | "manager";
export type StaffBasePath = "/admin" | "/manager";

export type StaffNavItem = {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  workspace: WorkspaceId;
  subGroup?: "inbound";
  preserveClientId?: "none" | "nonLab" | "any";
  gtmSections?: readonly SectionKey[];
  commandTabs?: readonly string[];
  excludeCommandTabs?: readonly string[];
};

export type StaffWorkspace = {
  id: WorkspaceId;
  title: string;
  shortTitle: string;
  subtitle: string;
  landingHref: string;
  items: StaffNavItem[];
};

export function resolveEffectiveGtmSection(
  rawSection: string | null | undefined,
  urlClientId: string,
  role: StaffRole,
  growthLabId: string | null,
): SectionKey {
  if (isSectionKey(rawSection)) return rawSection;
  if (role === "admin") {
    if (!urlClientId) return "founder";
    if (growthLabId && urlClientId === growthLabId) return "founder";
  }
  return OPERATIONAL_DEFAULT_SECTION;
}

export function buildStaffWorkspaces(
  role: StaffRole,
  basePath: StaffBasePath,
  hasLabAccess: boolean,
): StaffWorkspace[] {
  const isAdmin = role === "admin";
  const gtmBase = `${basePath}/gtm`;

  const businessItems: StaffNavItem[] = [];
  if (isAdmin) {
    businessItems.push({
      id: "founder",
      label: "Agency KPIs",
      href: `${gtmBase}?section=founder`,
      icon: TrendingUp,
      workspace: "business",
      preserveClientId: "none",
      gtmSections: ["founder"],
    });
  }
  if (isAdmin || hasLabAccess) {
    businessItems.push(
      {
        id: "acquisition",
        label: "Agency Leads",
        href: `${gtmBase}?section=acquisition`,
        icon: UserPlus,
        workspace: "business",
        preserveClientId: "none",
        gtmSections: ["acquisition"],
      },
      {
        id: "audits",
        label: "Growth Audits",
        href: `${gtmBase}?section=audits`,
        icon: FileCheck2,
        workspace: "business",
        preserveClientId: "none",
        gtmSections: ["audits"],
      },
    );
  }
  if (isAdmin) {
    businessItems.push({
      id: "pricing",
      label: "Proposals & Pricing",
      href: `${gtmBase}?section=pricing`,
      icon: Receipt,
      workspace: "business",
      preserveClientId: "none",
      gtmSections: ["pricing"],
    });
  }
  businessItems.push(
    {
      id: "proof",
      label: "Case Studies",
      href: `${gtmBase}?section=proof`,
      icon: Award,
      workspace: "business",
      preserveClientId: "any",
      gtmSections: ["proof"],
    },
    {
      id: "prospects",
      label: "Prospects",
      href: `${basePath}/prospects`,
      icon: Building2,
      workspace: "business",
      subGroup: "inbound",
    },
    {
      id: "enquiries",
      label: "Enquiries",
      href: `${basePath}/enquiries`,
      icon: Users,
      workspace: "business",
      subGroup: "inbound",
    },
    {
      id: "reports",
      label: "Company Reports",
      href: `${basePath}/reports`,
      icon: FileSearch,
      workspace: "business",
      subGroup: "inbound",
    },
  );

  const operationsItems: StaffNavItem[] = [
    {
      id: "campaigns",
      label: "Campaigns",
      href: `${basePath}/campaigns`,
      icon: Target,
      workspace: "operations",
    },
    {
      id: "onboarding",
      label: "Onboarding",
      href: `${basePath}/onboarding`,
      icon: ClipboardList,
      workspace: "operations",
    },
    {
      id: "strategy",
      label: "Strategy & Research",
      href: `${gtmBase}?section=dna`,
      icon: Compass,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["dna", "demand", "discover", "radar", "knowledge"],
    },
    {
      id: "pipeline",
      label: "Outreach & Deals",
      href: `${gtmBase}?section=sales`,
      icon: Handshake,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["engage", "relationships", "sales", "rooms", "rescue"],
    },
    {
      id: "delivery",
      label: "Portal & Billing",
      href: `${gtmBase}?section=delivery`,
      icon: Layers,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["delivery", "revenue"],
    },
    {
      id: "research",
      label: "AI Research",
      href: `${basePath}/research`,
      icon: Sparkles,
      workspace: "operations",
    },
  ];

  const platformItems: StaffNavItem[] = [
    {
      id: "command-ai",
      label: "AI Command",
      href: `${gtmBase}?section=command&tab=ai`,
      icon: Bot,
      workspace: "platform",
      preserveClientId: "nonLab",
      gtmSections: ["command"],
      excludeCommandTabs: ["workflows", "agents"],
    },
    {
      id: "command-workflows",
      label: "Workflows",
      href: `${gtmBase}?section=command&tab=workflows`,
      icon: GitBranch,
      workspace: "platform",
      preserveClientId: "nonLab",
      gtmSections: ["command"],
      commandTabs: ["workflows"],
    },
    {
      id: "command-agents",
      label: "AI Agents",
      href: `${gtmBase}?section=command&tab=agents`,
      icon: Cpu,
      workspace: "platform",
      preserveClientId: "nonLab",
      gtmSections: ["command"],
      commandTabs: ["agents"],
    },
    {
      id: "vendors",
      label: "Data Vendors",
      href: `${basePath}/vendors`,
      icon: Database,
      workspace: "platform",
    },
    {
      id: "invites",
      label: "Invite Codes",
      href: `${basePath}/invites`,
      icon: KeyRound,
      workspace: "platform",
    },
  ];

  if (isAdmin) {
    platformItems.push(
      {
        id: "managers",
        label: "Team Access",
        href: "/admin/managers",
        icon: ShieldCheck,
        workspace: "platform",
      },
      {
        id: "business",
        label: "Business Setup",
        href: "/admin/business",
        icon: Briefcase,
        workspace: "platform",
      },
      {
        id: "limits",
        label: "Usage Limits",
        href: "/admin/limits",
        icon: Gauge,
        workspace: "platform",
      },
      {
        id: "ai",
        label: "AI & API Keys",
        href: "/admin/ai",
        icon: SlidersHorizontal,
        workspace: "platform",
      },
    );
  }

  const businessLanding = isAdmin
    ? `${gtmBase}?section=founder`
    : hasLabAccess
      ? `${gtmBase}?section=acquisition`
      : `${gtmBase}?section=proof`;

  return [
    {
      id: "operations",
      title: "Client Work",
      shortTitle: "Client Work",
      subtitle: "Delivery & pipeline",
      landingHref: `${basePath}/campaigns`,
      items: operationsItems,
    },
    {
      id: "business",
      title: "Our Agency",
      shortTitle: "Our Agency",
      subtitle: "Marvoz growth",
      landingHref: businessLanding,
      items: businessItems,
    },
    {
      id: "platform",
      title: "Settings & AI",
      shortTitle: "Settings & AI",
      subtitle: isAdmin ? "AI, team & config" : "AI, vendors & invites",
      landingHref: `${gtmBase}?section=command&tab=ai`,
      items: platformItems,
    },
  ];
}

export function isNavItemActive(
  item: StaffNavItem,
  pathname: string,
  searchParams: URLSearchParams,
  basePath: StaffBasePath,
  role: StaffRole,
  growthLabId: string | null,
): boolean {
  const gtmPath = `${basePath}/gtm`;
  if (item.gtmSections && item.gtmSections.length > 0) {
    if (pathname !== gtmPath) return false;
    const urlClientId = searchParams.get("clientId")?.trim() || "";
    const effectiveSection = resolveEffectiveGtmSection(
      searchParams.get("section"),
      urlClientId,
      role,
      growthLabId,
    );
    if (!item.gtmSections.includes(effectiveSection)) return false;

    if (effectiveSection === "command") {
      const rawTab = searchParams.get("tab")?.trim() || "";
      if (item.commandTabs && item.commandTabs.length > 0) {
        return item.commandTabs.includes(rawTab);
      }
      if (item.excludeCommandTabs && item.excludeCommandTabs.length > 0) {
        return !item.excludeCommandTabs.includes(rawTab);
      }
    }
    return true;
  }

  const baseHref = item.href.split("?")[0];
  return pathname === baseHref || pathname.startsWith(baseHref + "/");
}

function buildNavHref(
  item: StaffNavItem,
  currentClientId: string,
  currentSection: SectionKey | null,
  growthLabId: string | null,
): string {
  if (
    !currentClientId ||
    !item.preserveClientId ||
    item.preserveClientId === "none"
  ) {
    return item.href;
  }
  if (item.preserveClientId === "nonLab") {
    if (growthLabId && currentClientId === growthLabId) {
      return item.href;
    }
    if (currentSection && isAgencyOnlySection(currentSection)) {
      return item.href;
    }
  }
  const sep = item.href.includes("?") ? "&" : "?";
  return `${item.href}${sep}clientId=${encodeURIComponent(currentClientId)}`;
}

function isOverviewPath(pathname: string, basePath: StaffBasePath): boolean {
  const overviewPath = `${basePath}/overview`;
  return (
    pathname === basePath ||
    pathname === overviewPath ||
    pathname.startsWith(overviewPath + "/")
  );
}

function isHelpPath(pathname: string, basePath: StaffBasePath): boolean {
  const helpPath = `${basePath}/help`;
  return pathname === helpPath || pathname.startsWith(helpPath + "/");
}

function buildHelpNavHref(
  basePath: StaffBasePath,
  currentClientId: string,
  currentSection: SectionKey | null,
  growthLabId: string | null,
): string {
  const base = `${basePath}/help`;
  if (!isSafeClientId(currentClientId)) return base;
  if (growthLabId && currentClientId === growthLabId) return base;
  if (currentSection && isAgencyOnlySection(currentSection)) return base;
  return `${base}?clientId=${encodeURIComponent(currentClientId)}`;
}

export function StaffActiveSubtitle({
  role,
  basePath,
  hasLabAccess,
  growthLabId,
  fallback,
}: {
  role: StaffRole;
  basePath: StaffBasePath;
  hasLabAccess: boolean;
  growthLabId: string | null;
  fallback: string;
}) {
  const pathname = usePathname() || basePath;
  const searchParams = useSearchParams();
  if (isOverviewPath(pathname, basePath)) {
    return <>Today Overview</>;
  }
  if (isHelpPath(pathname, basePath)) {
    return <>Help Guide</>;
  }
  const workspaces = buildStaffWorkspaces(role, basePath, hasLabAccess);

  for (const ws of workspaces) {
    const matched = ws.items.find((item) =>
      isNavItemActive(
        item,
        pathname,
        searchParams,
        basePath,
        role,
        growthLabId,
      ),
    );
    if (matched) {
      return (
        <>
          {ws.title} · {matched.label}
        </>
      );
    }
  }
  return <>{fallback}</>;
}

export function StaffNavigationSidebar({
  role,
  basePath,
  hasLabAccess,
  growthLabId,
  navLabel,
}: {
  role: StaffRole;
  basePath: StaffBasePath;
  hasLabAccess: boolean;
  growthLabId: string | null;
  navLabel: string;
}) {
  const pathname = usePathname() || basePath;
  const searchParams = useSearchParams();

  const workspaces = buildStaffWorkspaces(role, basePath, hasLabAccess);
  const operationsWs = workspaces.find((w) => w.id === "operations")!;
  const businessWs = workspaces.find((w) => w.id === "business")!;
  const platformWs = workspaces.find((w) => w.id === "platform")!;

  const currentClientId = searchParams.get("clientId")?.trim() || "";
  const gtmPath = `${basePath}/gtm`;
  const currentSection =
    pathname === gtmPath
      ? resolveEffectiveGtmSection(
          searchParams.get("section"),
          currentClientId,
          role,
          growthLabId,
        )
      : null;

  const overviewActive = isOverviewPath(pathname, basePath);
  const helpActive = isHelpPath(pathname, basePath);
  const helpHref = buildHelpNavHref(
    basePath,
    currentClientId,
    currentSection,
    growthLabId,
  );

  const isInPlatform = platformWs.items.some((item) =>
    isNavItemActive(item, pathname, searchParams, basePath, role, growthLabId),
  );
  const isInBusiness = businessWs.items.some((item) =>
    isNavItemActive(item, pathname, searchParams, basePath, role, growthLabId),
  );

  const [settingsOpen, setSettingsOpen] = useState(isInPlatform);
  useEffect(() => {
    if (isInPlatform) {
      setSettingsOpen(true);
    }
  }, [isInPlatform]);

  const activePrimaryMode: "operations" | "business" = isInBusiness
    ? "business"
    : "operations";
  const activeModeWs =
    activePrimaryMode === "business" ? businessWs : operationsWs;

  const primaryItems = activeModeWs.items.filter((i) => !i.subGroup);
  const inboundItems = activeModeWs.items.filter(
    (i) => i.subGroup === "inbound",
  );

  function renderNavItem(item: StaffNavItem) {
    const Icon = item.icon;
    const active = isNavItemActive(
      item,
      pathname,
      searchParams,
      basePath,
      role,
      growthLabId,
    );
    const href = buildNavHref(
      item,
      currentClientId,
      currentSection,
      growthLabId,
    );
    return (
      <Link
        key={item.id}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs leading-snug transition-colors ${
          active
            ? "bg-[#143D32] font-semibold text-white shadow-xs"
            : "font-medium text-[#181C1B]/85 hover:bg-[#F5F4F0] hover:text-[#143D32]"
        }`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  }

  return (
    <nav
      aria-label={navLabel}
      className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-white p-3 shadow-xs lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
    >
      {/* Top Pinned Home Link */}
      <Link
        href={`${basePath}/overview`}
        aria-current={overviewActive ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-colors ${
          overviewActive
            ? "bg-[#143D32] font-semibold text-white shadow-xs"
            : "border border-[#DCD9CF] bg-[#F5F4F0] font-semibold text-[#181C1B] hover:border-[#6E9B87] hover:bg-white hover:text-[#143D32]"
        }`}
      >
        <Home className="h-3.5 w-3.5 shrink-0" />
        <span>Today</span>
      </Link>

      {/* Clean 2-Way Mode Switcher */}
      <div
        role="group"
        aria-label="Workspace mode"
        className="grid grid-cols-2 gap-1 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-1"
      >
        {[operationsWs, businessWs].map((ws) => {
          const isSelected =
            !overviewActive &&
            !helpActive &&
            !isInPlatform &&
            ws.id === activePrimaryMode;
          return (
            <Link
              key={ws.id}
              href={ws.landingHref}
              aria-current={isSelected ? "true" : undefined}
              className={`flex items-center justify-center rounded-lg px-2 py-1.5 text-center text-[11px] font-semibold transition-colors ${
                isSelected
                  ? "bg-[#143D32] text-white shadow-xs"
                  : "text-[#181C1B]/80 hover:bg-white hover:text-[#143D32]"
              }`}
            >
              {ws.title}
            </Link>
          );
        })}
      </div>

      {/* Active Mode Links ONLY */}
      <div className="space-y-2.5">
        <section aria-label={activeModeWs.title} className="space-y-1">
          <div className="px-2.5 pt-0.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#555E5B]">
              {activeModeWs.title}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
            {primaryItems.map(renderNavItem)}
          </div>
        </section>

        {inboundItems.length > 0 && (
          <section aria-label="Inbound & Scans" className="space-y-1 pt-1">
            <div className="px-2.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#555E5B]">
                Inbound &amp; Scans
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
              {inboundItems.map(renderNavItem)}
            </div>
          </section>
        )}
      </div>

      {/* Compact Utility Drawer: Settings & AI + Help Guide */}
      <div className="space-y-1.5 border-t border-[#ECEAE3] pt-2.5">
        <button
          type="button"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((prev) => !prev)}
          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors ${
            isInPlatform
              ? "bg-[#143D32]/10 text-[#143D32]"
              : "text-[#181C1B]/85 hover:bg-[#F5F4F0] hover:text-[#143D32]"
          }`}
        >
          <span className="flex items-center gap-2">
            <Settings2 className="h-3.5 w-3.5 shrink-0" />
            <span>Settings &amp; AI</span>
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              settingsOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {settingsOpen && (
          <div className="grid grid-cols-2 gap-1 pl-1 sm:grid-cols-3 lg:grid-cols-1">
            {platformWs.items.map(renderNavItem)}
          </div>
        )}

        <Link
          href={helpHref}
          aria-current={helpActive ? "page" : undefined}
          className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors ${
            helpActive
              ? "bg-[#143D32] font-semibold text-white shadow-xs"
              : "font-semibold text-[#181C1B]/85 hover:bg-[#F5F4F0] hover:text-[#143D32]"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <BookOpen
              className={`h-3.5 w-3.5 shrink-0 ${
                helpActive ? "text-white" : "text-[#143D32]"
              }`}
            />
            <span className="truncate">Help Guide</span>
          </span>
          <span
            className={`shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] ${
              helpActive ? "text-white/80" : "text-[#555E5B]"
            }`}
          >
            Docs
          </span>
        </Link>
      </div>
    </nav>
  );
}
