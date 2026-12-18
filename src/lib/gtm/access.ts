import { getManagerSession, isAdminAuthenticated } from "@/lib/auth";
import { setting } from "@/lib/db";
import { isGrowthLab } from "@/lib/gtm/lab";
import { sanitizeCampaignForRole } from "@/lib/gtm/store";
import {
  clientIdSchema,
  type Campaign,
  type CampaignData,
  type ClientMeta,
  type ScopedCampaignData,
  type ScopedPortfolio,
} from "@/lib/sales/campaign";

export type StaffIdentity =
  | { role: "admin"; managerId: null }
  | { role: "manager"; managerId: string };

interface StoredServiceConfig {
  mode?: unknown;
  managerIds?: unknown;
}

export function hasOwnKey(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function getOwnCampaign(
  portfolio: ScopedPortfolio,
  clientId: string,
): Campaign | null {
  if (!clientId || clientId === "launch") return null;
  if (!clientIdSchema.safeParse(clientId).success) return null;
  if (!hasOwnKey(portfolio, clientId)) return null;
  const entry = portfolio[clientId];
  if (!entry || typeof entry !== "object" || !("targets" in entry)) {
    return null;
  }
  return entry;
}

/**
 * Determine whether a manager can access a client workspace.
 * Reads `gtm:service:<clientId>`:
 * - For normal client workspaces: an empty or absent `managerIds` list allows all
 *   authenticated managers; a non-empty list restricts access to listed manager IDs.
 * - For Marvoz Growth Lab (private agency workspace): fail-closed — absent or empty
 *   `managerIds` DENIES all managers; explicit admin assignment is required.
 */
export function canAccess(clientId: string, managerId: string): boolean {
  const parsedId = clientIdSchema.safeParse(clientId);
  if (!parsedId.success) return false;
  const cleanManagerId =
    typeof managerId === "string" ? managerId.trim() : "";
  if (!cleanManagerId) return false;

  const lab = isGrowthLab(parsedId.data);
  const stored = setting<StoredServiceConfig>("gtm:service:" + parsedId.data);
  if (!stored || typeof stored !== "object" || !Array.isArray(stored.managerIds)) {
    return !lab;
  }
  const assigned = stored.managerIds
    .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    .map((id) => id.trim());
  if (assigned.length === 0) return !lab;
  return assigned.includes(cleanManagerId);
}

export async function getStaffIdentity(
  request?: Request,
): Promise<StaffIdentity | null> {
  if (await isAdminAuthenticated(request)) {
    return { role: "admin", managerId: null };
  }
  const manager = await getManagerSession(request);
  if (manager.authenticated) {
    return { role: "manager", managerId: manager.managerId };
  }
  return null;
}

export function canStaffAccess(
  staff: StaffIdentity,
  clientId: string,
): boolean {
  if (!clientIdSchema.safeParse(clientId).success) return false;
  if (staff.role === "admin") return true;
  return canAccess(clientId, staff.managerId);
}

export function filterPortfolioForStaff(
  data: CampaignData,
  staff: StaffIdentity,
): ScopedCampaignData {
  if (staff.role === "admin") return data;

  const safeLaunch = { ...data.portfolio.launch, founderSpent: 0 };
  const portfolio: Record<string, ScopedPortfolio["launch"] | Campaign> = {
    launch: safeLaunch,
  };
  const revisions: Record<string, number> = {
    launch: hasOwnKey(data.revisions, "launch") ? data.revisions.launch : 0,
  };
  const clients: ClientMeta[] = [];

  if (Array.isArray(data.clients)) {
    for (const meta of data.clients) {
      if (!canAccess(meta.id, staff.managerId)) continue;
      const campaign = getOwnCampaign(data.portfolio, meta.id);
      if (!campaign) continue;
      portfolio[meta.id] = sanitizeCampaignForRole(campaign, staff.role);
      revisions[meta.id] = hasOwnKey(data.revisions, meta.id)
        ? data.revisions[meta.id]
        : 0;
      clients.push(meta);
    }
  } else {
    for (const id of Object.keys(data.portfolio)) {
      if (id === "launch" || !canAccess(id, staff.managerId)) continue;
      const campaign = getOwnCampaign(data.portfolio, id);
      if (!campaign) continue;
      portfolio[id] = sanitizeCampaignForRole(campaign, staff.role);
      revisions[id] = hasOwnKey(data.revisions, id) ? data.revisions[id] : 0;
    }
  }

  return {
    portfolio: portfolio as ScopedPortfolio,
    revisions,
    clients,
  };
}
