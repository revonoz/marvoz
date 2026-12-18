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
  KeyRound,
  Layers,
  Receipt,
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
      label: "Founder KPIs",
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
        label: "Acquisition",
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
      label: "Pricing & Proposals",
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
      label: "Case Studies & Proof",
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
    },
    {
      id: "enquiries",
      label: "Enquiries",
      href: `${basePath}/enquiries`,
      icon: Users,
      workspace: "business",
    },
    {
      id: "reports",
      label: "Company Reports",
      href: `${basePath}/reports`,
      icon: FileSearch,
      workspace: "business",
    },
  );

  const operationsItems: StaffNavItem[] = [
    {
      id: "campaigns",
      label: "Client Campaigns",
      href: `${basePath}/campaigns`,
      icon: Target,
      workspace: "operations",
    },
    {
      id: "onboarding",
      label: "Client Onboarding",
      href: `${basePath}/onboarding`,
      icon: ClipboardList,
      workspace: "operations",
    },
    {
      id: "strategy",
      label: "Strategy & Demand",
      href: `${gtmBase}?section=dna`,
      icon: Compass,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["dna", "demand", "discover", "radar", "knowledge"],
    },
    {
      id: "pipeline",
      label: "Pipeline & Deal Rooms",
      href: `${gtmBase}?section=sales`,
      icon: Handshake,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["engage", "relationships", "sales", "rooms", "rescue"],
    },
    {
      id: "delivery",
      label: "Revenue & Delivery",
      href: `${gtmBase}?section=delivery`,
      icon: Layers,
      workspace: "operations",
      preserveClientId: "nonLab",
      gtmSections: ["revenue", "delivery"],
    },
    {
      id: "research",
      label: "AI Research",
      href: `${basePath}/research`,
      icon: Sparkles,
      workspace: "operations",
    },
    {
      id: "invites",
      label: "Invite Codes",
      href: `${basePath}/invites`,
      icon: KeyRound,
      workspace: "operations",
    },
  ];

  const platformItems: StaffNavItem[] = [
    {
      id: "command-ai",
      label: "AI Command Center",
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
  ];

  if (isAdmin) {
    platformItems.push(
      {
        id: "managers",
        label: "Manager Access",
        href: "/admin/managers",
        icon: ShieldCheck,
        workspace: "platform",
      },
      {
        id: "business",
        label: "Business & Services",
        href: "/admin/business",
        icon: Briefcase,
        workspace: "platform",
      },
      {
        id: "limits",
        label: "Usage & Limits",
        href: "/admin/limits",
        icon: Gauge,
        workspace: "platform",
      },
      {
        id: "ai",
        label: "AI & API Settings",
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
      id: "business",
      title: "Marvoz Business",
      shortTitle: "Business",
      subtitle: "Agency growth",
      landingHref: businessLanding,
      items: businessItems,
    },
    {
      id: "operations",
      title: "Client Operations",
      shortTitle: "Client Ops",
      subtitle: "Service delivery",
      landingHref: `${basePath}/campaigns`,
      items: operationsItems,
    },
    {
      id: "platform",
      title: "Platform Management",
      shortTitle: "Platform",
      subtitle: isAdmin ? "AI, team & settings" : "AI, workflows & vendors",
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
  if (!currentClientId || !item.preserveClientId || item.preserveClientId === "none") {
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
  if (isHelpPath(pathname, basePath)) {
    return <>Knowledge Base</>;
  }
  const workspaces = buildStaffWorkspaces(role, basePath, hasLabAccess);

  for (const ws of workspaces) {
    const matched = ws.items.find((item) =>
      isNavItemActive(item, pathname, searchParams, basePath, role, growthLabId),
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
  const searchKey = searchParams.toString();
  const [mobileShowAll, setMobileShowAll] = useState(false);

  useEffect(() => {
    setMobileShowAll(false);
  }, [pathname, searchKey]);

  const workspaces = buildStaffWorkspaces(role, basePath, hasLabAccess);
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

  const helpActive = isHelpPath(pathname, basePath);
  const helpHref = buildHelpNavHref(
    basePath,
    currentClientId,
    currentSection,
    growthLabId,
  );

  let activeWorkspaceId: WorkspaceId | null = null;
  for (const ws of workspaces) {
    if (
      ws.items.some((item) =>
        isNavItemActive(item, pathname, searchParams, basePath, role, growthLabId),
      )
    ) {
      activeWorkspaceId = ws.id;
      break;
    }
  }
  if (!activeWorkspaceId && !helpActive) {
    activeWorkspaceId = "operations";
  }

  return (
    <nav
      aria-label={navLabel}
      className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-white p-3 shadow-xs lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
    >
      <div
        role="group"
        aria-label="Workspaces"
        className="grid grid-cols-3 gap-1 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-1 lg:grid-cols-1"
      >
        {workspaces.map((ws) => {
          const isCurrentWs = ws.id === activeWorkspaceId;
          return (
            <Link
              key={ws.id}
              href={ws.landingHref}
              onClick={() => setMobileShowAll(false)}
              aria-current={isCurrentWs ? "true" : undefined}
              className={`flex flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center transition-colors lg:items-start lg:px-2.5 lg:text-left ${
                isCurrentWs
                  ? "bg-[#143D32] text-white shadow-xs"
                  : "text-[#181C1B]/85 hover:bg-white hover:text-[#143D32]"
              }`}
            >
              <span className="whitespace-nowrap text-[11px] font-semibold leading-tight lg:whitespace-normal">
                <span className="lg:hidden">{ws.shortTitle}</span>
                <span className="hidden lg:inline">{ws.title}</span>
              </span>
              <span
                className={`hidden text-[10px] leading-tight lg:block ${
                  isCurrentWs ? "text-white/75" : "text-[#555E5B]"
                }`}
              >
                {ws.subtitle}
              </span>
            </Link>
          );
        })}
      </div>

      <Link
        href={helpHref}
        onClick={() => setMobileShowAll(false)}
        aria-current={helpActive ? "page" : undefined}
        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
          helpActive
            ? "border-[#143D32] bg-[#143D32] font-semibold text-white shadow-xs"
            : "border-[#DCD9CF] bg-[#F5F4F0] font-semibold text-[#181C1B] hover:border-[#143D32]/45 hover:bg-white hover:text-[#143D32]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <BookOpen
            className={`h-3.5 w-3.5 shrink-0 ${
              helpActive ? "text-white" : "text-[#143D32]"
            }`}
          />
          <span className="truncate">Knowledge Base</span>
        </span>
        <span
          className={`shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] ${
            helpActive ? "text-white/80" : "text-[#555E5B]"
          }`}
        >
          Guide
        </span>
      </Link>

      <div className="space-y-3">
        {workspaces.map((ws) => {
          const isCurrentWs = ws.id === activeWorkspaceId;
          const hiddenOnMobile = !isCurrentWs && !mobileShowAll;
          return (
            <section
              key={ws.id}
              aria-label={ws.title}
              className={hiddenOnMobile ? "hidden lg:block" : "block"}
            >
              <div className="flex items-center justify-between px-2.5 pb-1">
                <span
                  className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                    isCurrentWs ? "text-[#143D32]" : "text-[#555E5B]"
                  }`}
                >
                  {ws.title}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
                {ws.items.map((item) => {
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
                      onClick={() => setMobileShowAll(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-start gap-2 rounded-xl px-2.5 py-1.5 text-xs leading-snug transition-colors lg:items-center ${
                        active
                          ? "bg-[#143D32] font-semibold text-white"
                          : "font-medium text-[#181C1B]/85 hover:bg-[#F5F4F0] hover:text-[#143D32]"
                      }`}
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 lg:mt-0" />
                      <span className="break-normal">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <button
        type="button"
        aria-expanded={mobileShowAll}
        onClick={() => setMobileShowAll((prev) => !prev)}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#143D32]/25 bg-[#F5F4F0] px-3 py-2 text-xs font-semibold text-[#143D32] hover:border-[#143D32]/50 hover:bg-white lg:hidden"
      >
        <span>
          {mobileShowAll
            ? activeWorkspaceId
              ? "Collapse to active workspace"
              : "Hide workspace routes"
            : "All workspaces & routes"}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${
            mobileShowAll ? "rotate-180" : ""
          }`}
        />
      </button>
    </nav>
  );
}
