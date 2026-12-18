import { getManagerSession, isAdminAuthenticated } from "@/lib/auth";
import { setting } from "@/lib/db";
import { canAccess } from "@/lib/gtm/access";
import { ensureGrowthLab, isGrowthLab } from "@/lib/gtm/lab";
import type { Item, Mode } from "@/lib/gtm/model";
import { filterItemsForRole, items, service } from "@/lib/gtm/store";
import { listLeads } from "@/lib/leads";
import { qualified, type Campaign } from "@/lib/sales/campaign";
import { loadCampaignPortfolio } from "@/lib/sales/onboardingStore";

export interface OverviewApprovalItem {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  category: string;
  due: string;
  createdAt: string;
}

export interface OverviewTaskItem {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  status: string;
  owner: string;
  due: string;
  overdue: boolean;
  updatedAt: string;
}

export interface OverviewDealItem {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  stage: string;
  reason: string;
  updatedAt: string;
}

export interface OverviewEnquiryItem {
  id: string;
  name: string;
  company: string;
  email: string;
  createdAt: string;
}

export interface OverviewClientSummary {
  id: string;
  name: string;
  mode: Mode;
  pendingApprovalsCount: number;
  openTasksCount: number;
  activeDealsCount: number;
  stalledDealsCount: number;
  hasStrategy: boolean;
  strategyApproved: boolean;
  updatedAt: string;
}

export interface OverviewAgencySummary {
  qualifiedLeadsCount: number;
  auditsCount: number;
  pendingAuditsCount: number;
  activeClientsCount: number;
  monthlyRetainerInr: number | null;
}

export interface OverviewPayload {
  role: "admin" | "manager";
  hasLabAccess: boolean;
  growthLabId: string | null;
  attention: {
    pendingApprovalsTotal: number;
    pendingApprovals: OverviewApprovalItem[];
    dueTasksTotal: number;
    overdueTasksTotal: number;
    dueTasks: OverviewTaskItem[];
    stalledDealsTotal: number;
    stalledDeals: OverviewDealItem[];
    enquiriesTotal: number;
    recentEnquiries: OverviewEnquiryItem[];
  };
  clients: OverviewClientSummary[];
  agency: OverviewAgencySummary | null;
}

type StaffIdentity =
  { role: "admin"; managerId: null } | { role: "manager"; managerId: string };

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function resolveStaff(req: Request): Promise<StaffIdentity | null> {
  if (await isAdminAuthenticated(req)) {
    return { role: "admin", managerId: null };
  }
  const manager = await getManagerSession(req);
  if (manager.authenticated) {
    return { role: "manager", managerId: manager.managerId };
  }
  return null;
}

function isAuthorized(clientId: string, staff: StaffIdentity): boolean {
  if (staff.role === "admin") return true;
  return canAccess(clientId, staff.managerId);
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function readUsdToInrRate(): number {
  const raw = setting<Record<string, unknown>>("gtm:founder:assumptions");
  const rate = num(raw?.usdToInrRate, 84);
  return rate > 0 ? rate : 84;
}

function normalizeRetainerMrrInr(item: Item, usdToInrRate: number): number {
  const cadence = str(item.data.cadence, "monthly").toLowerCase();
  const rawAmount = num(item.data.amount, 0);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return 0;
  const currency = str(item.data.currency, "INR").toUpperCase();
  const amount =
    currency === "USD"
      ? Math.round(rawAmount * usdToInrRate)
      : Math.round(rawAmount);
  if (cadence === "monthly") return amount;
  if (cadence === "quarterly") return Math.round(amount / 3);
  if (cadence === "annual") return Math.round(amount / 12);
  return 0;
}

const CLOSED_TASK_STATUSES: Readonly<Record<string, true>> = {
  done: true,
  completed: true,
  cancelled: true,
  closed: true,
};

export async function GET(req: Request) {
  try {
    const staff = await resolveStaff(req);
    if (!staff) return json({ error: "Staff access required." }, 401);

    const labId = ensureGrowthLab();
    const hasLabAccess = isAuthorized(labId, staff);
    const visibleLabId = hasLabAccess ? labId : null;

    const portfolio = loadCampaignPortfolio();
    const allClients = portfolio.clients ?? [];
    const today = new Date().toISOString().slice(0, 10);
    const staleThresholdMs = Date.now() - 14 * 86_400_000;
    const usdToInr = staff.role === "admin" ? readUsdToInrRate() : 84;

    const pendingApprovals: OverviewApprovalItem[] = [];
    const openTasks: OverviewTaskItem[] = [];
    const stalledDeals: OverviewDealItem[] = [];
    const clientSummaries: OverviewClientSummary[] = [];

    let overdueTasksTotal = 0;
    let monthlyRetainerInr = 0;

    for (const meta of allClients) {
      if (isGrowthLab(meta.id)) continue;
      if (!isAuthorized(meta.id, staff)) continue;

      const svc = service(meta.id);
      const visibleItems = filterItemsForRole(items(meta.id), staff.role);

      let clientPendingApprovals = 0;
      let clientOpenTasks = 0;
      let clientActiveDeals = 0;
      let clientStalledDeals = 0;
      let hasStrategy = false;
      let strategyApproved = false;
      let latestUpdatedAt = "";

      const dealHealthByDealId = new Map<string, Item>();
      for (const it of visibleItems) {
        if (it.updatedAt > latestUpdatedAt) latestUpdatedAt = it.updatedAt;
        if (it.kind === "deal_health") {
          const dealId = str(it.data.dealId);
          if (dealId) dealHealthByDealId.set(dealId, it);
        }
      }

      for (const it of visibleItems) {
        if (it.kind === "business_dna") {
          hasStrategy = true;
          if (it.status === "approved") strategyApproved = true;
        }

        if (it.kind === "approval" && it.status === "pending") {
          clientPendingApprovals += 1;
          pendingApprovals.push({
            id: it.id,
            clientId: meta.id,
            clientName: meta.name,
            title: it.title,
            category: str(it.data.category, "general"),
            due: it.due,
            createdAt: it.createdAt,
          });
        }

        if (
          it.kind === "task" &&
          !CLOSED_TASK_STATUSES[it.status.toLowerCase()]
        ) {
          clientOpenTasks += 1;
          const dueDay = it.due.slice(0, 10);
          const overdue = Boolean(dueDay && dueDay < today);
          if (overdue) overdueTasksTotal += 1;
          openTasks.push({
            id: it.id,
            clientId: meta.id,
            clientName: meta.name,
            title: it.title,
            status: it.status || "open",
            owner: str(it.data.owner, "staff"),
            due: it.due,
            overdue,
            updatedAt: it.updatedAt,
          });
        }

        if (it.kind === "deal") {
          const st = it.status.toLowerCase();
          if (st !== "won" && st !== "lost") {
            clientActiveDeals += 1;
            const health = dealHealthByDealId.get(it.id);
            const band = str(health?.data.band).toLowerCase();
            const isAtRisk = band === "critical" || band === "at_risk";
            const updatedMs = Date.parse(it.updatedAt || it.createdAt);
            const isUntouched =
              Number.isFinite(updatedMs) && updatedMs < staleThresholdMs;

            if (isAtRisk || isUntouched) {
              clientStalledDeals += 1;
              stalledDeals.push({
                id: it.id,
                clientId: meta.id,
                clientName: meta.name,
                title: it.title,
                stage: it.status || "qualified",
                reason: isAtRisk
                  ? `Needs review (${band === "critical" ? "high risk" : "at risk"})`
                  : "No activity in 14+ days",
                updatedAt: it.updatedAt,
              });
            }
          }
        }

        if (
          staff.role === "admin" &&
          it.kind === "retainer" &&
          (it.status === "active" || it.status === "renewal_due")
        ) {
          monthlyRetainerInr += normalizeRetainerMrrInr(it, usdToInr);
        }
      }

      clientSummaries.push({
        id: meta.id,
        name: meta.name,
        mode: svc.mode,
        pendingApprovalsCount: clientPendingApprovals,
        openTasksCount: clientOpenTasks,
        activeDealsCount: clientActiveDeals,
        stalledDealsCount: clientStalledDeals,
        hasStrategy,
        strategyApproved,
        updatedAt: latestUpdatedAt,
      });
    }

    pendingApprovals.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    openTasks.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (a.due && b.due && a.due !== b.due) return a.due.localeCompare(b.due);
      if (a.due && !b.due) return -1;
      if (!a.due && b.due) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    stalledDeals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    clientSummaries.sort((a, b) => {
      const scoreA =
        a.pendingApprovalsCount * 3 +
        a.stalledDealsCount * 2 +
        a.openTasksCount;
      const scoreB =
        b.pendingApprovalsCount * 3 +
        b.stalledDealsCount * 2 +
        b.openTasksCount;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.name.localeCompare(b.name);
    });

    const allLeads = await listLeads(-1);
    const recentEnquiries: OverviewEnquiryItem[] = allLeads
      .slice(0, 5)
      .map((l) => ({
        id: l.id,
        name: l.name,
        company: l.visitorCompany || l.companyName,
        email: l.email,
        createdAt: l.createdAt,
      }));

    let agency: OverviewAgencySummary | null = null;
    if (hasLabAccess) {
      const labItems = filterItemsForRole(items(labId), staff.role);
      const labCampaign = portfolio.portfolio[labId] as Campaign | undefined;
      const qualifiedSet = new Set<string>(
        labItems
          .filter((i) => i.kind === "acquisition" && i.status === "qualified")
          .map((i) => i.targetId || i.id),
      );
      if (labCampaign && Array.isArray(labCampaign.targets)) {
        for (const t of labCampaign.targets) {
          if (qualified(t)) qualifiedSet.add(t.id);
        }
      }
      const labAudits = labItems.filter((i) => i.kind === "growth_audit");
      const pendingAuditsCount = labAudits.filter(
        (i) => i.status !== "approved" && i.status !== "archived",
      ).length;

      agency = {
        qualifiedLeadsCount: qualifiedSet.size,
        auditsCount: labAudits.length,
        pendingAuditsCount,
        activeClientsCount: clientSummaries.length,
        monthlyRetainerInr: staff.role === "admin" ? monthlyRetainerInr : null,
      };
    }

    const body: OverviewPayload = {
      role: staff.role,
      hasLabAccess,
      growthLabId: visibleLabId,
      attention: {
        pendingApprovalsTotal: pendingApprovals.length,
        pendingApprovals: pendingApprovals.slice(0, 8),
        dueTasksTotal: openTasks.length,
        overdueTasksTotal,
        dueTasks: openTasks.slice(0, 8),
        stalledDealsTotal: stalledDeals.length,
        stalledDeals: stalledDeals.slice(0, 5),
        enquiriesTotal: allLeads.length,
        recentEnquiries,
      },
      clients: clientSummaries,
      agency,
    };

    return json(body);
  } catch {
    return json({ error: "Could not load today's overview." }, 500);
  }
}
