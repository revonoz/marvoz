import { z } from "zod";
import { canAccess, getStaffIdentity } from "@/lib/gtm/access";
import { clientIdSchema } from "@/lib/sales/campaign";
import {
  researchColumnSchema,
  tableSettingsSchema,
} from "@/lib/sales/researchTable";
import {
  deleteResearchTable,
  getResearchTable,
  promoteRowsToCampaign,
  queueResearchRun,
  stopResearchRun,
  updateResearchTable,
} from "@/lib/sales/researchStore";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const patchSchema = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  clientId: z.union([z.literal(""), clientIdSchema]).optional(),
  settings: tableSettingsSchema.partial().optional(),
  columns: z.array(researchColumnSchema).max(30).optional(),
  addRowsText: z.string().max(150000).optional(),
  seedSource: z.enum(["targets", "dormant"]).optional(),
  deleteRowIds: z.array(z.string().min(1).max(64)).max(300).optional(),
});

const postActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("run"),
    mode: z.enum([
      "test_3",
      "all_pending",
      "selected",
      "column",
      "single_cell",
    ]),
    rowIds: z.array(z.string().min(1).max(64)).max(300).optional(),
    columnId: z.string().min(1).max(64).optional(),
  }),
  z.strictObject({
    action: z.literal("stop"),
  }),
  z.strictObject({
    action: z.literal("promote_to_campaign"),
    clientId: clientIdSchema,
    rowIds: z.array(z.string().min(1).max(64)).min(1).max(200),
    angleColumnId: z.string().max(64).optional(),
    buyerColumnId: z.string().max(64).optional(),
  }),
]);

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffIdentity(req);
  if (!staff) {
    return json({ error: "Admin or manager access required." }, 401);
  }
  const { id } = await params;
  const table = getResearchTable(id);
  if (!table) return json({ error: "Research table not found." }, 404);
  if (
    staff.role === "manager" &&
    (!table.clientId || !canAccess(table.clientId, staff.managerId))
  ) {
    return json(
      { error: "You do not have access to this research table." },
      403,
    );
  }
  return json({ table });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  if (staff.role !== "admin") {
    return json(
      {
        error:
          "Administrator access required to modify AI research columns or rows.",
      },
      403,
    );
  }
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return json({ error: "JSON required." }, 415);
  }

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: "Check column definitions, prompts, or table settings." },
      400,
    );
  }
  const { id } = await params;
  const updated = updateResearchTable(id, parsed.data);
  if (!updated) return json({ error: "Research table not found." }, 404);
  return json({ table: updated });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  if (staff.role !== "admin") {
    return json(
      { error: "Administrator access required to delete AI research tables." },
      403,
    );
  }
  const { id } = await params;
  const deleted = deleteResearchTable(id);
  if (!deleted) return json({ error: "Research table not found." }, 404);
  return json({ ok: true });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin or manager access required." }, 401);
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return json({ error: "JSON required." }, 415);
  }

  const parsed = postActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Invalid research table action." }, 400);
  }

  const { id } = await params;
  const data = parsed.data;

  if (data.action === "promote_to_campaign") {
    const table = getResearchTable(id);
    if (!table) return json({ error: "Research table not found." }, 404);
    if (staff.role === "manager") {
      if (!table.clientId || !canAccess(table.clientId, staff.managerId)) {
        return json(
          { error: "You do not have access to this research table." },
          403,
        );
      }
      if (!canAccess(data.clientId, staff.managerId)) {
        return json(
          { error: "You do not have access to the target client campaign." },
          403,
        );
      }
      if (table.clientId !== data.clientId) {
        return json(
          {
            error:
              "Managers can only promote rows into the research table's assigned client campaign.",
          },
          403,
        );
      }
    }
    try {
      const result = promoteRowsToCampaign(id, data);
      return json({ ok: true, ...result });
    } catch (e) {
      return json(
        {
          error:
            e instanceof Error ? e.message : "Could not push rows to campaign.",
        },
        400,
      );
    }
  }

  // Run & stop agent actions are strictly Admin-only
  if (staff.role !== "admin") {
    return json(
      {
        error:
          "Administrator access required to run or stop Marvoz AI research batches.",
      },
      403,
    );
  }

  if (data.action === "stop") {
    const stopped = stopResearchRun(id);
    return json({ ok: true, stopped, table: getResearchTable(id) });
  }

  const queued = queueResearchRun(id, data);
  if (!queued) return json({ error: "Research table not found." }, 404);
  return json({ ok: true, ...queued, table: getResearchTable(id) });
}
