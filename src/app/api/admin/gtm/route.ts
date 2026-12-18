import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getManagerSession, isAdminAuthenticated } from "@/lib/auth";
import { canAccess } from "@/lib/gtm/access";
import { ensureGrowthLab } from "@/lib/gtm/lab";
import {
  isAdminOnlySection,
  isAgencyOnlySection,
  sectionKeySchema,
  type Context,
  type SectionKey,
} from "@/lib/gtm/model";
import {
  Problem,
  audit,
  filterItemsForRole,
  items,
  readCampaign,
  sanitizeCampaignForRole,
  service,
} from "@/lib/gtm/store";
import { clientIdSchema, type Campaign } from "@/lib/sales/campaign";
import { withReport } from "@/lib/sales/meter";
import { loadCampaignPortfolio } from "@/lib/sales/onboardingStore";

const MAX_BODY_BYTES = 5 * 1024 * 1024;

type StaffIdentity =
  | { role: "admin"; actor: "admin"; managerId: null }
  | { role: "manager"; actor: string; managerId: string };

type SectionHandler = {
  execute: (
    ctx: Context,
    action: string,
    payload: unknown,
  ) => Promise<unknown>;
};

const sectionLoaders: Record<SectionKey, () => Promise<SectionHandler>> = {
  founder: () => import("@/lib/gtm/founder"),
  acquisition: () => import("@/lib/gtm/acquisition"),
  audits: () => import("@/lib/gtm/audits"),
  pricing: () => import("@/lib/gtm/pricing"),
  proof: () => import("@/lib/gtm/proof"),
  dna: () => import("@/lib/gtm/dna"),
  demand: () => import("@/lib/gtm/demand"),
  discover: () => import("@/lib/gtm/discover"),
  radar: () => import("@/lib/gtm/radar"),
  knowledge: () => import("@/lib/gtm/knowledge"),
  engage: () => import("@/lib/gtm/engage"),
  relationships: () => import("@/lib/gtm/relationships"),
  sales: () => import("@/lib/gtm/sales"),
  rooms: () => import("@/lib/gtm/rooms"),
  rescue: () => import("@/lib/gtm/rescue"),
  revenue: () => import("@/lib/gtm/revenue"),
  delivery: () => import("@/lib/gtm/delivery"),
  command: () => import("@/lib/gtm/command"),
};

const postBodySchema = z.strictObject({
  clientId: clientIdSchema,
  section: sectionKeySchema,
  action: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._:-]*$/i),
  payload: z.unknown().optional(),
});

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function resolveStaff(req: Request): Promise<StaffIdentity | null> {
  if (await isAdminAuthenticated(req)) {
    return { role: "admin", actor: "admin", managerId: null };
  }
  const manager = await getManagerSession(req);
  if (manager.authenticated) {
    return {
      role: "manager",
      actor: manager.managerId,
      managerId: manager.managerId,
    };
  }
  return null;
}

function isClientAuthorized(clientId: string, staff: StaffIdentity): boolean {
  if (staff.role === "admin") return true;
  return canAccess(clientId, staff.managerId);
}

function sanitizeProblemMessage(raw: string): string {
  const firstLine = String(raw || "")
    .split(/\r?\n/)[0]
    .trim();
  if (!firstLine) return "Request could not be completed.";
  // Defense-in-depth: never expose token-like substrings or credentials
  const redacted = firstLine
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,})\b/g, "[redacted]")
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/gi, "https://[redacted]@");
  return redacted.slice(0, 300) || "Request could not be completed.";
}

async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const lengthHeader = req.headers.get("content-length");
  if (lengthHeader) {
    const declared = Number(lengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Problem("Request payload exceeds the 5 MB limit.", 413);
    }
  }
  const reader = req.body?.getReader();
  if (!reader) {
    const text = await req.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Problem("Request payload exceeds the 5 MB limit.", 413);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Problem("Invalid JSON body.", 400);
    }
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Problem("Request payload exceeds the 5 MB limit.", 413);
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks, total).toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Problem("Invalid JSON body.", 400);
  }
}

export async function GET(req: Request) {
  try {
    const staff = await resolveStaff(req);
    if (!staff) return json({ error: "Staff access required." }, 401);

    const labId = ensureGrowthLab();
    const data = loadCampaignPortfolio();
    const allClients = data.clients ?? [];
    const accessibleClients = allClients.filter((c) =>
      isClientAuthorized(c.id, staff),
    );
    const hasLabAccess = isClientAuthorized(labId, staff);
    const visibleLabId = hasLabAccess ? labId : null;

    const url = new URL(req.url);
    const requestedClientId = url.searchParams.get("clientId")?.trim() || "";
    const rawSection = url.searchParams.get("section")?.trim() || "";

    let requestedSection: SectionKey | null = null;
    if (rawSection) {
      const parsedSection = sectionKeySchema.safeParse(rawSection);
      if (!parsedSection.success) {
        return json({ error: "Invalid GTM section." }, 400);
      }
      requestedSection = parsedSection.data;
      if (isAdminOnlySection(requestedSection) && staff.role !== "admin") {
        return json({ error: "Admin access required for this section." }, 403);
      }
      if (isAgencyOnlySection(requestedSection) && !hasLabAccess) {
        return json(
          { error: "Access denied for Marvoz Growth Lab section." },
          403,
        );
      }
    }

    const agencyOnly =
      requestedSection !== null && isAgencyOnlySection(requestedSection);

    let selectedId = "";
    if (requestedClientId) {
      const parsedId = clientIdSchema.safeParse(requestedClientId);
      if (!parsedId.success) {
        return json({ error: "Invalid client ID." }, 400);
      }
      const exists = allClients.some((c) => c.id === parsedId.data);
      if (!exists) {
        return json({ error: "Client not found." }, 404);
      }
      if (!isClientAuthorized(parsedId.data, staff)) {
        return json({ error: "Access denied for this client." }, 403);
      }
      if (agencyOnly && parsedId.data !== labId) {
        return json(
          {
            error:
              "This Marvoz Business section only operates on the Marvoz Growth Lab workspace.",
          },
          403,
        );
      }
      selectedId = parsedId.data;
    } else if (agencyOnly) {
      selectedId = labId;
    } else if (accessibleClients.length > 0) {
      const firstClient = accessibleClients.find((c) => c.id !== labId);
      selectedId = (firstClient ?? accessibleClients[0]).id;
    } else {
      return json({
        clients: [],
        context: null,
        items: [],
        growthLabId: visibleLabId,
      });
    }

    const rawCampaign = data.portfolio[selectedId] as Campaign | undefined;
    if (!rawCampaign || !("id" in rawCampaign)) {
      return json({ error: "Client not found." }, 404);
    }

    const context: Context = {
      campaign: sanitizeCampaignForRole(rawCampaign, staff.role),
      role: staff.role,
      actor: staff.actor,
      service: service(selectedId),
    };
    const visibleItems = filterItemsForRole(items(selectedId), staff.role);

    return json({
      clients: accessibleClients,
      context,
      items: visibleItems,
      growthLabId: visibleLabId,
    });
  } catch (err) {
    if (err instanceof Problem) {
      const status =
        Number.isInteger(err.status) && err.status >= 400 && err.status < 600
          ? err.status
          : 400;
      return json({ error: sanitizeProblemMessage(err.message) }, status);
    }
    return json({ error: "Could not load GTM workspace." }, 500);
  }
}

export async function POST(req: Request) {
  try {
    const staff = await resolveStaff(req);
    if (!staff) return json({ error: "Staff access required." }, 401);

    const contentType =
      req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (contentType !== "application/json") {
      return json({ error: "JSON required." }, 415);
    }

    const rawBody = await readJsonBody(req, MAX_BODY_BYTES);
    const parsed = postBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return json({ error: "Invalid GTM action request." }, 400);
    }

    const { clientId, section, action, payload } = parsed.data;
    const labId = ensureGrowthLab();
    const hasLabAccess = isClientAuthorized(labId, staff);

    if (isAdminOnlySection(section) && staff.role !== "admin") {
      return json({ error: "Admin access required for this section." }, 403);
    }
    if (isAgencyOnlySection(section) && !hasLabAccess) {
      return json(
        { error: "Access denied for Marvoz Growth Lab section." },
        403,
      );
    }

    const rawCampaign = readCampaign(clientId);
    if (!rawCampaign) {
      return json({ error: "Client not found." }, 404);
    }
    if (!isClientAuthorized(clientId, staff)) {
      return json({ error: "Access denied for this client." }, 403);
    }
    if (isAgencyOnlySection(section) && clientId !== labId) {
      return json(
        {
          error:
            "This Marvoz Business section only operates on the Marvoz Growth Lab workspace.",
        },
        403,
      );
    }

    const ctx: Context = {
      campaign: sanitizeCampaignForRole(rawCampaign, staff.role),
      role: staff.role,
      actor: staff.actor,
      service: service(clientId),
    };

    const handler = await sectionLoaders[section]();
    const reportId = `gtm:${clientId}:${randomUUID()}`;
    const result = await withReport(reportId, () =>
      handler.execute(ctx, action, payload),
    );

    audit(clientId, staff.actor, `${section}.${action}`);

    return json({ result });
  } catch (err) {
    if (err instanceof Problem) {
      const status =
        Number.isInteger(err.status) && err.status >= 400 && err.status < 600
          ? err.status
          : 400;
      return json({ error: sanitizeProblemMessage(err.message) }, status);
    }
    if (err instanceof z.ZodError) {
      return json({ error: "Invalid action input." }, 400);
    }
    if (err instanceof Error && err.message === "Research allowance reached") {
      return json({ error: "Research allowance reached." }, 429);
    }
    return json(
      { error: "Action could not be completed. Please try again." },
      500,
    );
  }
}
