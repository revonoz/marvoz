import { z } from "zod";
import { getStaffRole, checkRateLimit } from "@/lib/auth";
import { db, saveSetting } from "@/lib/db";
import { dashboard, detail } from "@/lib/sales/accounts";
import { planSchema, accountSchema, policySchema } from "@/lib/sales/model";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const form = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan"), value: planSchema }),
  z.object({ action: z.literal("policy"), value: policySchema }),
  z.object({
    action: z.literal("account"),
    id: z.string(),
    value: accountSchema,
  }),
  z.object({
    action: z.literal("research"),
    id: z.string(),
    extended: z.boolean(),
  }),
]);
export async function GET(req: Request) {
  const role = await getStaffRole(req);
  if (!role) return json({ error: "Admin access required." }, 401);
  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    const dash = dashboard();
    return role === "admin" ? json(dash) : json({ accounts: dash.accounts });
  }
  const item = await detail(id);
  if (!item) return json({ error: "Report unavailable." }, 404);
  return role === "admin" ? json(item) : json({ ...item, usage: [] });
}
export async function POST(req: Request) {
  const role = await getStaffRole(req);
  if (!role) return json({ error: "Admin access required." }, 401);
  if (!req.headers.get("content-type")?.includes("application/json"))
    return json({ error: "JSON required." }, 415);
  const parsed = form.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return json(
      {
        error:
          "Check the value for " + parsed.error.issues[0].path.join(".") + ".",
      },
      400,
    );
  const input = parsed.data;
  if (input.action === "plan" || input.action === "policy") {
    if (role !== "admin") {
      return json(
        {
          error:
            "Administrator access required to modify configuration and usage limits.",
        },
        403,
      );
    }
    saveSetting(
      input.action === "plan" ? "salesPlan" : "researchPolicy",
      input.value,
    );
  } else {
    const sql = db(),
      r = sql.prepare("SELECT domain FROM reports WHERE id=?").get(input.id);
    if (!r) return json({ error: "Report unavailable." }, 404);
    if (input.action === "account")
      sql
        .prepare("UPDATE prospects SET account=? WHERE domain=?")
        .run(JSON.stringify(input.value), r.domain);
    else {
      if (!checkRateLimit("extended-research", 20, 60000).allowed)
        return json({ error: "Please wait a minute." }, 429);
      if (
        !sql
          .prepare(
            "INSERT INTO private_research(report,domain,state,updated,extended) VALUES(?,?,'queued',?,?) ON CONFLICT(report) DO UPDATE SET state='queued',updated=excluded.updated,extended=excluded.extended,attempt=0 WHERE state NOT IN ('running','queued')",
          )
          .run(input.id, r.domain, Date.now(), Number(input.extended)).changes
      )
        return json({ error: "Research already in progress." }, 409);
    }
  }
  return json({ ok: true });
}
