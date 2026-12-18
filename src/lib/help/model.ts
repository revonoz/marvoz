import {
  GTM_SECTIONS,
  canAccessSection,
  isAgencyOnlySection,
  type SectionKey,
} from "@/lib/gtm/model";

export type GuideGroup =
  | "start"
  | "business"
  | "strategy"
  | "pipeline"
  | "delivery"
  | "platform"
  | "client";

export type CommandTab =
  | "ai"
  | "briefing"
  | "workflows"
  | "agents"
  | "approvals"
  | "analytics";

export type StaffPage =
  | "prospects"
  | "enquiries"
  | "reports"
  | "campaigns"
  | "onboarding"
  | "research"
  | "invites"
  | "vendors"
  | "managers"
  | "business"
  | "limits"
  | "ai";

export type PublicPath = "/" | "/portal" | "/room";

export type GuideRole = "admin" | "manager";

export type Guide = {
  id: string;
  group: GuideGroup;
  title: string;
  summary: string;
  steps: string[];
  note?: string;
  keywords?: string[];
  section?: SectionKey;
  tab?: CommandTab;
  page?: StaffPage;
  publicPath?: PublicPath;
  only?: GuideRole;
};

export type GuideGroupMeta = {
  id: GuideGroup;
  label: string;
  description: string;
};

export const GUIDE_GROUPS: readonly GuideGroupMeta[] = [
  {
    id: "start",
    label: "Start here",
    description: "First-shift orientation, workspaces, and daily habits",
  },
  {
    id: "business",
    label: "Marvoz Business",
    description:
      "Agency KPIs, acquisition, growth audits, proposals, proof, and inbound leads",
  },
  {
    id: "strategy",
    label: "Strategy & Demand",
    description:
      "Business DNA, demand capture, discovery signals, radar, and client context",
  },
  {
    id: "pipeline",
    label: "Pipeline & Closing",
    description:
      "Outreach, relationships, deals, meetings, buyer deal rooms, and rescue plans",
  },
  {
    id: "delivery",
    label: "Revenue & Delivery",
    description:
      "Client campaigns, onboarding, delivery settings, progress reports, and billing",
  },
  {
    id: "platform",
    label: "Platform & Settings",
    description:
      "AI Command Center, workflows, agents, research, invites, vendors, and settings",
  },
  {
    id: "client",
    label: "Client & Public Views",
    description:
      "What visitors, clients, and buyers see on the website, portal, and deal rooms",
  },
] as const;

export const ADMIN_ONLY_PAGES: readonly StaffPage[] = [
  "managers",
  "business",
  "limits",
  "ai",
] as const;

const ADMIN_ONLY_PAGE_SET: ReadonlySet<StaffPage> = new Set(ADMIN_ONLY_PAGES);

export const SECTION_LABELS: Record<SectionKey, string> = {
  founder: "Founder KPIs",
  acquisition: "Acquisition",
  audits: "Growth Audits",
  pricing: "Pricing & Proposals",
  proof: "Case Studies & Proof",
  dna: "Business DNA",
  demand: "Demand",
  discover: "Discover",
  radar: "Radar",
  knowledge: "Knowledge & Graph",
  engage: "Engage",
  relationships: "Relationships",
  sales: "Deals & Meetings",
  rooms: "Deal Rooms",
  rescue: "Deal Rescue",
  revenue: "Revenue & Reporting",
  delivery: "Delivery & Client Access",
  command: "AI Command Center",
};

export const COMMAND_TAB_LABELS: Record<CommandTab, string> = {
  ai: "AI Command Center",
  briefing: "AI Command Center · Briefing",
  workflows: "Workflows",
  agents: "AI Agents",
  approvals: "AI Command Center · Approvals",
  analytics: "AI Command Center · Analytics",
};

const COMMAND_TAB_SHORT_LABELS: Record<CommandTab, string> = {
  ai: "AI Command",
  briefing: "Briefing",
  workflows: "Workflows",
  agents: "Agents",
  approvals: "Approvals",
  analytics: "Analytics",
};

export const STAFF_PAGE_LABELS: Record<StaffPage, string> = {
  prospects: "Prospects",
  enquiries: "Enquiries",
  reports: "Company Reports",
  campaigns: "Client Campaigns",
  onboarding: "Client Onboarding",
  research: "AI Research",
  invites: "Invite Codes",
  vendors: "Data Vendors",
  managers: "Manager Access",
  business: "Business & Services",
  limits: "Usage & Limits",
  ai: "AI & API Settings",
};

export const PUBLIC_PATH_LABELS: Record<PublicPath, string> = {
  "/": "Public Website",
  "/portal": "Client Portal",
  "/room": "Buyer Deal Room",
};

const SAFE_CLIENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,47}$/;
const RESERVED_CLIENT_IDS = new Set(["launch", "constructor", "prototype"]);

export function isSafeClientId(
  value: string | null | undefined,
): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return (
    SAFE_CLIENT_ID_PATTERN.test(trimmed) && !RESERVED_CLIENT_IDS.has(trimmed)
  );
}

export function isAdminOnlyPage(page: StaffPage): boolean {
  return ADMIN_ONLY_PAGE_SET.has(page);
}

export function canAccessPage(page: StaffPage, role: GuideRole): boolean {
  return isAdminOnlyPage(page) ? role === "admin" : true;
}

export function canAccessGuide(
  guide: Guide,
  role: GuideRole,
  hasLabAccess: boolean,
): boolean {
  if (guide.only && guide.only !== role) return false;
  if (guide.section && !canAccessSection(guide.section, role, hasLabAccess)) {
    return false;
  }
  if (guide.page && !canAccessPage(guide.page, role)) {
    return false;
  }
  return true;
}

export function getGuideGroupMeta(group: GuideGroup): GuideGroupMeta {
  return GUIDE_GROUPS.find((g) => g.id === group) ?? GUIDE_GROUPS[0];
}

export function getGuideToolLabel(guide: Guide): string | null {
  if (guide.section) {
    if (guide.section === "command" && guide.tab) {
      return COMMAND_TAB_LABELS[guide.tab];
    }
    return SECTION_LABELS[guide.section];
  }
  if (guide.page) {
    return STAFF_PAGE_LABELS[guide.page];
  }
  if (guide.publicPath) {
    return PUBLIC_PATH_LABELS[guide.publicPath];
  }
  return null;
}

export function getGuideToolNames(guide: Guide): string[] {
  const names: string[] = [];
  if (guide.section) {
    names.push(SECTION_LABELS[guide.section]);
    const meta = GTM_SECTIONS.find((s) => s.key === guide.section);
    if (meta) {
      names.push(meta.title, meta.shortLabel, meta.group);
    }
    if (guide.section === "command" && guide.tab) {
      names.push(
        COMMAND_TAB_LABELS[guide.tab],
        COMMAND_TAB_SHORT_LABELS[guide.tab],
      );
    }
  }
  if (guide.page) {
    names.push(STAFF_PAGE_LABELS[guide.page]);
  }
  if (guide.publicPath) {
    names.push(PUBLIC_PATH_LABELS[guide.publicPath]);
  }
  return Array.from(new Set(names));
}

export type GuideDestination = {
  href: string;
  label: string;
  kind: "gtm" | "page" | "public";
  retainsClient: boolean;
};

export function resolveGuideDestination(
  guide: Guide,
  options: {
    role: GuideRole;
    basePath: "/admin" | "/manager";
    hasLabAccess: boolean;
    clientId?: string | null;
    growthLabId?: string | null;
  },
): GuideDestination | null {
  const { role, basePath, hasLabAccess, clientId, growthLabId } = options;
  if (!canAccessGuide(guide, role, hasLabAccess)) return null;

  const trimmedClientId = clientId?.trim() || "";
  const safeClientId = isSafeClientId(trimmedClientId) ? trimmedClientId : "";
  const isLabClient = Boolean(
    safeClientId && growthLabId && safeClientId === growthLabId,
  );

  if (guide.section) {
    const params = new URLSearchParams();
    params.set("section", guide.section);
    if (guide.section === "command" && guide.tab) {
      params.set("tab", guide.tab);
    }

    let retainsClient = false;
    if (safeClientId && !isAgencyOnlySection(guide.section)) {
      if (guide.section === "proof" || !isLabClient) {
        params.set("clientId", safeClientId);
        retainsClient = true;
      }
    }

    const label =
      guide.section === "command" && guide.tab
        ? COMMAND_TAB_LABELS[guide.tab]
        : SECTION_LABELS[guide.section];

    return {
      href: `${basePath}/gtm?${params.toString()}`,
      label,
      kind: "gtm",
      retainsClient,
    };
  }

  if (guide.page) {
    let href = `${basePath}/${guide.page}`;
    let retainsClient = false;
    if (guide.page === "campaigns" && safeClientId && !isLabClient) {
      href = `${href}?client=${encodeURIComponent(safeClientId)}`;
      retainsClient = true;
    }
    return {
      href,
      label: STAFF_PAGE_LABELS[guide.page],
      kind: "page",
      retainsClient,
    };
  }

  if (guide.publicPath) {
    return {
      href: guide.publicPath,
      label: PUBLIC_PATH_LABELS[guide.publicPath],
      kind: "public",
      retainsClient: false,
    };
  }

  return null;
}

export function buildHelpHref(
  basePath: "/admin" | "/manager",
  guideId?: string | null,
  clientId?: string | null,
): string {
  const params = new URLSearchParams();
  const cleanGuide = guideId?.trim() || "";
  if (cleanGuide) {
    params.set("guide", cleanGuide);
  }
  const cleanClient = clientId?.trim() || "";
  if (isSafeClientId(cleanClient)) {
    params.set("clientId", cleanClient);
  }
  const qs = params.toString();
  return qs ? `${basePath}/help?${qs}` : `${basePath}/help`;
}
