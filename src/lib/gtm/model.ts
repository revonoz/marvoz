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
    title: "Founder dashboard & agency KPIs",
    shortLabel: "Founder KPIs",
    description:
      "Track monthly Growth Lab pipeline, audits, held meetings, proposals, new clients, and actual MRR.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
    adminOnly: true,
  },
  {
    key: "acquisition",
    title: "Agency acquisition & qualification",
    shortLabel: "Acquisition",
    description:
      "Score, qualify, and prioritize Marvoz agency prospects inside the Growth Lab.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
  },
  {
    key: "audits",
    title: "Growth audits & tear-downs",
    shortLabel: "Growth audits",
    description:
      "Draft and approve evidence-backed, client-facing growth audits for agency prospects.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
  },
  {
    key: "pricing",
    title: "Commercial pricing & proposals",
    shortLabel: "Pricing",
    description:
      "Build and approve managed or assisted GTM commercial proposals and retainers.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
    agencyOnly: true,
    adminOnly: true,
  },
  {
    key: "proof",
    title: "Case studies & verified proof",
    shortLabel: "Proof",
    description:
      "Author, approve, and publish consented client case studies across engagements.",
    scheduled: false,
    workspace: "business",
    group: "Agency growth",
  },
  {
    key: "dna",
    title: "Business DNA & GTM strategy",
    shortLabel: "Business DNA",
    description:
      "Define approved non-financial ICP, channels, roles, triggers, stages, and metrics.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & demand",
  },
  {
    key: "demand",
    title: "Demand capture & opportunity DNA",
    shortLabel: "Demand",
    description:
      "Capture account-specific buying hypotheses, evidence, and next demand actions.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & demand",
  },
  {
    key: "discover",
    title: "Discovery & signals",
    shortLabel: "Discover",
    description:
      "Track buying signals, account scoring, contacts, and ICP candidates.",
    scheduled: true,
    workspace: "operations",
    group: "Strategy & demand",
  },
  {
    key: "radar",
    title: "Opportunity radar",
    shortLabel: "Radar",
    description:
      "Monitor tenders, RFPs, partnerships, and expansion opportunities.",
    scheduled: true,
    workspace: "operations",
    group: "Strategy & demand",
  },
  {
    key: "knowledge",
    title: "Knowledge & graph",
    shortLabel: "Knowledge",
    description:
      "Curate approved client context, proof points, and GTM passports.",
    scheduled: false,
    workspace: "operations",
    group: "Strategy & demand",
  },
  {
    key: "engage",
    title: "Engagement & inbox",
    shortLabel: "Engage",
    description:
      "Draft outreach sequences, manage inbox threads, and review approvals.",
    scheduled: true,
    workspace: "operations",
    group: "Pipeline & closing",
  },
  {
    key: "relationships",
    title: "Relationships & touchpoint log",
    shortLabel: "Relationships",
    description:
      "Track multi-channel relationship events, warm introductions, and follow-up reminders.",
    scheduled: true,
    workspace: "operations",
    group: "Pipeline & closing",
  },
  {
    key: "sales",
    title: "Deals & meetings",
    shortLabel: "Sales",
    description:
      "Manage qualified pipeline, scheduled meetings, and deal proposals.",
    scheduled: false,
    workspace: "operations",
    group: "Pipeline & closing",
  },
  {
    key: "rooms",
    title: "Buyer deal rooms & sharing",
    shortLabel: "Deal rooms",
    description:
      "Share controlled snapshots of approved audits, proposals, proof, and mutual plans.",
    scheduled: false,
    workspace: "operations",
    group: "Pipeline & closing",
  },
  {
    key: "rescue",
    title: "Deal rescue & mutual plans",
    shortLabel: "Deal rescue",
    description:
      "Recover stalled deals with shared mutual action plans, owners, and due dates.",
    scheduled: false,
    workspace: "operations",
    group: "Pipeline & closing",
  },
  {
    key: "revenue",
    title: "Revenue & reporting",
    shortLabel: "Revenue",
    description:
      "Publish client progress reports and manage commercial billing.",
    scheduled: true,
    workspace: "operations",
    group: "Delivery & billing",
  },
  {
    key: "delivery",
    title: "Delivery & client access",
    shortLabel: "Delivery",
    description:
      "Configure managed or assisted delivery, manager assignments, and client tasks.",
    scheduled: false,
    workspace: "operations",
    group: "Delivery & billing",
  },
  {
    key: "command",
    title: "Command center & agents",
    shortLabel: "Command",
    description:
      "Coordinate client workflows, operator checklists, and governed agent actions.",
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
