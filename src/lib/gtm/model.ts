import { z } from "zod";
import type { Campaign, ClientMeta } from "../sales/campaign";

export type Mode = "managed" | "assisted";

export type Service = {
  mode: Mode;
  managerIds: string[];
};

export type Item = {
  id: string;
  kind: string;
  clientId: string;
  targetId: string;
  title: string;
  status: string;
  due: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type Draft = Pick<Item, "kind" | "title"> &
  Partial<Pick<Item, "targetId" | "status" | "due" | "data">>;

export type Context = {
  campaign: Campaign;
  role: "admin" | "manager";
  actor: string;
  service: Service;
};

export type PanelProps = Context & {
  items: Item[];
  busy: boolean;
  run: (action: string, payload?: unknown) => Promise<unknown>;
  go: (section: string) => void;
};

export const SECTION_KEYS = [
  "founder",
  "acquisition",
  "audits",
  "pricing",
  "proof",
  "dna",
  "demand",
  "discover",
  "radar",
  "knowledge",
  "engage",
  "relationships",
  "sales",
  "rooms",
  "rescue",
  "revenue",
  "delivery",
  "command",
] as const;

export type SectionKey = (typeof SECTION_KEYS)[number];

export const SCHEDULED_SECTION_KEYS = [
  "discover",
  "engage",
  "radar",
  "command",
  "revenue",
  "relationships",
] as const;

export type ScheduledSectionKey = (typeof SCHEDULED_SECTION_KEYS)[number];

export type WorkspaceId = "business" | "operations" | "platform";

export type GtmSectionMeta = {
  key: SectionKey;
  title: string;
  shortLabel: string;
  description: string;
  scheduled: boolean;
  workspace: WorkspaceId;
  group: string;
  agencyOnly?: boolean;
  adminOnly?: boolean;
};

export const GTM_SECTIONS: readonly GtmSectionMeta[] = [
  {
    key: "founder",
    title: "Agency KPIs & Goals",
    shortLabel: "Agency KPIs",
    description:
      "Track Marvoz Agency pipeline, audits, held meetings, proposals, new clients, and recurring revenue.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
    adminOnly: true,
  },
  {
    key: "acquisition",
    title: "Agency Leads",
    shortLabel: "Agency Leads",
    description:
      "Score, qualify, and prioritize prospective clients for Marvoz Agency.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
  },
  {
    key: "audits",
    title: "Growth Audits",
    shortLabel: "Growth Audits",
    description:
      "Draft and approve evidence-backed growth audits for prospective agency clients.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
  },
  {
    key: "pricing",
    title: "Proposals & Pricing",
    shortLabel: "Proposals & Pricing",
    description:
      "Build and approve Managed or Assisted service proposals and monthly retainers.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
    adminOnly: true,
  },
  {
    key: "proof",
    title: "Case Studies",
    shortLabel: "Case Studies",
    description:
      "Write, approve, and publish consented client case studies and verified proof.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
  },
  {
    key: "dna",
    title: "Client Strategy",
    shortLabel: "Client Strategy",
    description:
      "Define approved ideal customers, messaging, channels, playbooks, and sales stages.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & research",
  },
  {
    key: "demand",
    title: "Buying Signals",
    shortLabel: "Buying Signals",
    description:
      "Capture account-specific buying reasons, supporting evidence, and next outreach steps.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & research",
  },
  {
    key: "discover",
    title: "Find Accounts",
    shortLabel: "Find Accounts",
    description:
      "Research target accounts, contacts, lookalikes, and buying signals.",
    scheduled: true,
    workspace: "operations",
    group: "Strategy & research",
  },
  {
    key: "radar",
    title: "Market Radar",
    shortLabel: "Market Radar",
    description:
      "Track tenders, RFPs, exhibitions, partnerships, and expansion openings.",
    scheduled: true,
    workspace: "operations",
    group: "Strategy & research",
  },
  {
    key: "knowledge",
    title: "Client Docs",
    shortLabel: "Client Docs",
    description:
      "Organize approved client notes, proof points, and capability summaries.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & research",
  },
  {
    key: "engage",
    title: "Outreach & Inbox",
    shortLabel: "Outreach & Inbox",
    description:
      "Draft outreach sequences, manage inbox threads, and review message approvals.",
    scheduled: true,
    workspace: "operations",
    group: "Outreach & deals",
  },
  {
    key: "relationships",
    title: "Relationships",
    shortLabel: "Relationships",
    description:
      "Track warm introductions, touchpoints, dormant contacts, and follow-up reminders.",
    scheduled: true,
    workspace: "operations",
    group: "Outreach & deals",
  },
  {
    key: "sales",
    title: "Deals & Meetings",
    shortLabel: "Deals & Meetings",
    description:
      "Manage qualified pipeline opportunities, scheduled meetings, and deal proposals.",
    scheduled: false,
    workspace: "operations",
    group: "Outreach & deals",
  },
  {
    key: "rooms",
    title: "Deal Rooms",
    shortLabel: "Deal Rooms",
    description:
      "Share controlled buyer rooms with approved audits, proposals, proof, and action plans.",
    scheduled: false,
    workspace: "operations",
    group: "Outreach & deals",
  },
  {
    key: "rescue",
    title: "Stalled Deals",
    shortLabel: "Stalled Deals",
    description:
      "Spot stalled deals early and assign shared action plans with clear owners and dates.",
    scheduled: false,
    workspace: "operations",
    group: "Outreach & deals",
  },
  {
    key: "delivery",
    title: "Client Portal & Tasks",
    shortLabel: "Client Portal & Tasks",
    description:
      "Configure Managed or Assisted delivery, manager access, approvals, and client tasks.",
    scheduled: false,
    workspace: "operations",
    group: "Portal & billing",
  },
  {
    key: "revenue",
    title: "Reports & Billing",
    shortLabel: "Reports & Billing",
    description:
      "Publish client progress reports and manage commercial billing.",
    scheduled: true,
    workspace: "operations",
    group: "Portal & billing",
  },
  {
    key: "command",
    title: "AI Command",
    shortLabel: "AI Command",
    description:
      "Run daily briefings, workflows, AI agents, and governed team actions.",
    scheduled: true,
    workspace: "platform",
    group: "AI & automation",
  },
] as const;

export const AGENCY_ONLY_SECTIONS = [
  "founder",
  "acquisition",
  "audits",
  "pricing",
] as const satisfies readonly SectionKey[];

export const ADMIN_ONLY_SECTIONS = [
  "founder",
  "pricing",
] as const satisfies readonly SectionKey[];

export const OPERATIONAL_DEFAULT_SECTION: SectionKey = "dna";

export const DEFAULT_SERVICE: Service = {
  mode: "managed",
  managerIds: [],
};

export const modeSchema = z.enum(["managed", "assisted"]);

export const serviceSchema = z.strictObject({
  mode: modeSchema,
  managerIds: z.array(z.string().trim().min(1).max(128)).max(200),
});

export const sectionKeySchema = z.enum(SECTION_KEYS);

const SECTION_KEY_MAP: Record<SectionKey, true> = {
  founder: true,
  acquisition: true,
  audits: true,
  pricing: true,
  proof: true,
  dna: true,
  demand: true,
  discover: true,
  radar: true,
  knowledge: true,
  engage: true,
  relationships: true,
  sales: true,
  rooms: true,
  rescue: true,
  revenue: true,
  delivery: true,
  command: true,
};

const AGENCY_ONLY_MAP: Partial<Record<SectionKey, true>> = {
  founder: true,
  acquisition: true,
  audits: true,
  pricing: true,
};

const ADMIN_ONLY_MAP: Partial<Record<SectionKey, true>> = {
  founder: true,
  pricing: true,
};

export function isSectionKey(
  value: string | null | undefined,
): value is SectionKey {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(SECTION_KEY_MAP, value)
  );
}

export function isAgencyOnlySection(key: SectionKey): boolean {
  return AGENCY_ONLY_MAP[key] === true;
}

export function isAdminOnlySection(key: SectionKey): boolean {
  return ADMIN_ONLY_MAP[key] === true;
}

export function canAccessSection(
  key: SectionKey,
  role: "admin" | "manager",
  hasLabAccess: boolean,
): boolean {
  if (isAdminOnlySection(key)) return role === "admin";
  if (isAgencyOnlySection(key)) return role === "admin" || hasLabAccess;
  return true;
}

export function getSectionMeta(key: SectionKey): GtmSectionMeta {
  return GTM_SECTIONS.find((s) => s.key === key) ?? GTM_SECTIONS[0];
}

export type GtmWorkspaceData = {
  clients: ClientMeta[];
  context: Context | null;
  items: Item[];
  growthLabId: string | null;
};
