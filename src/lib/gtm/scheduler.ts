import { randomUUID } from "node:crypto";
import type { Campaign } from "../sales/campaign";
import { withReport } from "../sales/meter";
import { loadCampaignPortfolio } from "../sales/onboardingStore";
import { isGrowthLab } from "./lab";
import {
  SCHEDULED_SECTION_KEYS,
  isAdminOnlySection,
  isAgencyOnlySection,
  type Context,
  type ScheduledSectionKey,
} from "./model";
import { sanitizeCampaignForRole, service } from "./store";

type ScheduledModule = {
  tick?: (ctx: Context) => Promise<void>;
};

const scheduledLoaders: Record<
  ScheduledSectionKey,
  () => Promise<ScheduledModule>
> = {
  discover: () => import("./discover"),
  engage: () => import("./engage"),
  radar: () => import("./radar"),
  command: () => import("./command"),
  revenue: () => import("./revenue"),
  relationships: () => import("./relationships"),
};

const TICK_INTERVAL_MS = 60_000;

type SchedulerState = {
  lastRunByClient: Map<string, number>;
  running: boolean;
};

function getSchedulerState(): SchedulerState {
  const g = globalThis as typeof globalThis & {
    marvozGtmScheduler?: SchedulerState;
  };
  if (!g.marvozGtmScheduler) {
    g.marvozGtmScheduler = {
      lastRunByClient: new Map<string, number>(),
      running: false,
    };
  }
  return g.marvozGtmScheduler;
}

/**
 * Runs scheduled GTM ticks at most once per minute per client asynchronously.
 * Uses actor='system' with non-admin role='manager' so scheduled jobs never
 * elevate privileges or bypass admin authorization gates.
 */
export async function runGtmTicks(options?: {
  force?: boolean;
  now?: number;
}): Promise<number> {
  const state = getSchedulerState();
  if (state.running) return 0;
  state.running = true;

  let tickedClients = 0;
  try {
    const now = options?.now ?? Date.now();
    const force = Boolean(options?.force);
    const data = loadCampaignPortfolio();
    const allClients = data.clients ?? [];

    // Prune stale client timestamps no longer in portfolio
    const activeIds = new Set(allClients.map((c) => c.id));
    for (const id of state.lastRunByClient.keys()) {
      if (!activeIds.has(id)) state.lastRunByClient.delete(id);
    }

    for (const client of allClients) {
      const last = state.lastRunByClient.get(client.id) ?? 0;
      if (!force && now - last < TICK_INTERVAL_MS) continue;
      state.lastRunByClient.set(client.id, now);

      const rawCampaign = data.portfolio[client.id] as Campaign | undefined;
      if (!rawCampaign || !("id" in rawCampaign)) continue;

      const ctx: Context = {
        campaign: sanitizeCampaignForRole(rawCampaign, "manager"),
        role: "manager",
        actor: "system",
        service: service(client.id),
      };

      for (const section of SCHEDULED_SECTION_KEYS) {
        if (isAdminOnlySection(section)) continue;
        if (isAgencyOnlySection(section) && !isGrowthLab(client.id)) continue;
        try {
          const mod = await scheduledLoaders[section]();
          if (typeof mod.tick !== "function") continue;
          const reportId = `gtm:${client.id}:${randomUUID()}`;
          await withReport(reportId, () => mod.tick!(ctx));
        } catch {
          console.error(`GTM scheduled tick failed for section: ${section}`);
        }
      }
      tickedClients += 1;
    }
  } finally {
    state.running = false;
  }

  return tickedClients;
}
