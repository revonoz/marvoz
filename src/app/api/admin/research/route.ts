import { z } from "zod";
import {
  canAccess,
  filterPortfolioForStaff,
  getOwnCampaign,
  getStaffIdentity,
} from "@/lib/gtm/access";
import { clientIdSchema } from "@/lib/sales/campaign";
import { generatePromptWithAi } from "@/lib/sales/researchEngine";
import {
  createResearchTable,
  listResearchTables,
} from "@/lib/sales/researchStore";
import { loadCampaignPortfolio } from "@/lib/sales/onboardingStore";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const generatePromptSchema = z.strictObject({
  action: z.literal("generate_prompt"),
  goal: z.string().trim().min(3).max(500),
  clientId: clientIdSchema.optional(),
});

const createTableSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  clientId: clientIdSchema.optional(),
  useClientPreset: z.boolean().optional(),
  seedSource: z.enum(["none", "targets", "dormant"]).optional(),
  rowsText: z.string().max(150000).optional(),
});

export async function GET(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) {
    return json({ error: "Admin or manager access required." }, 401);
  }
  const allTables = listResearchTables();
  const tables =
    staff.role === "manager"
      ? allTables.filter(
          (t) => Boolean(t.clientId) && canAccess(t.clientId, staff.managerId),
        )
      : allTables;
  const scoped = filterPortfolioForStaff(loadCampaignPortfolio(), staff);
  return json({
    tables,
    clients: scoped.clients ?? [],
  });
}

export async function POST(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  if (staff.role !== "admin") {
    return json(
      {
        error:
          "Administrator access required to create AI research tables or generate prompts.",
      },
      403,
    );
  }
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return json({ error: "JSON required." }, 415);
  }

  const rawBody = await req.json().catch(() => null);
  if (
    rawBody &&
    typeof rawBody === "object" &&
    "action" in rawBody &&
    rawBody.action === "generate_prompt"
  ) {
    const parsed = generatePromptSchema.safeParse(rawBody);
    if (!parsed.success) {
      return json({ error: "Enter a clear research goal (3–500 chars)." }, 400);
    }
    const campaign = parsed.data.clientId
      ? getOwnCampaign(loadCampaignPortfolio().portfolio, parsed.data.clientId)
      : null;
    const draft = await generatePromptWithAi(parsed.data.goal, campaign);
    return json({ draft });
  }

  const parsed = createTableSchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      { error: "Provide a table name and valid configuration." },
      400,
    );
  }
  try {
    const table = createResearchTable(parsed.data);
    return json({ table }, 201);
  } catch (e) {
    return json(
      {
        error:
          e instanceof Error ? e.message : "Could not create research table.",
      },
      400,
    );
  }
}
