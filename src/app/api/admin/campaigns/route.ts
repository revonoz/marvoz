import { z } from "zod";
import { getStaffRole } from "@/lib/auth";
import { setting, saveSetting, transaction } from "@/lib/db";
import { clientIdSchema, updateSchema } from "@/lib/sales/campaign";
import {
  createDynamicClient,
  loadCampaignPortfolio,
  registerClientId,
  resolveCampaignIntake,
} from "@/lib/sales/onboardingStore";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const optionalHttpsUrl = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .max(500)
    .pipe(z.url({ protocol: /^https$/ })),
]);

const createClientSchema = z.strictObject({
  action: z.literal("create_client"),
  name: z.string().trim().min(1).max(120),
  website: optionalHttpsUrl.optional().default(""),
});

const resolveIntakeSchema = z.strictObject({
  action: z.literal("resolve_intake"),
  clientId: clientIdSchema,
  decision: z.enum(["apply", "dismiss"]),
});

export async function GET(req: Request) {
  const role = await getStaffRole(req);
  if (!role) return json({ error: "Admin access required." }, 401);
  const data = loadCampaignPortfolio();
  if (role !== "admin") {
    data.portfolio.launch = { ...data.portfolio.launch, founderSpent: 0 };
  }
  return json(data);
}

export async function POST(req: Request) {
  const role = await getStaffRole(req);
  if (!role) return json({ error: "Admin access required." }, 401);
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const body = await req.json().catch(() => null);
  if (body && typeof body === "object" && "action" in body) {
    if (body.action === "create_client") {
      const parsed = createClientSchema.safeParse(body);
      if (!parsed.success) {
        return json(
          {
            error:
              "Enter a client name and valid HTTPS website (or leave website blank).",
          },
          400,
        );
      }
      try {
        const client = createDynamicClient(
          parsed.data.name,
          parsed.data.website,
        );
        return json({ client, ...loadCampaignPortfolio() }, 201);
      } catch (e) {
        return json(
          {
            error: e instanceof Error ? e.message : "Could not create client.",
          },
          400,
        );
      }
    }
    if (body.action === "resolve_intake") {
      const parsed = resolveIntakeSchema.safeParse(body);
      if (!parsed.success) {
        return json({ error: "Invalid intake action." }, 400);
      }
      try {
        return json(
          resolveCampaignIntake(parsed.data.clientId, parsed.data.decision),
        );
      } catch (e) {
        return json(
          {
            error: e instanceof Error ? e.message : "Could not update intake.",
          },
          400,
        );
      }
    }
    return json({ error: "Unknown campaign action." }, 400);
  }

  const result = updateSchema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    return json(
      {
        error:
          issue.code === "custom"
            ? issue.message
            : "Check the campaign fields, dates and HTTPS links.",
      },
      400,
    );
  }
  const { value, revision } = result.data;
  const key = "id" in value ? value.id : "launch";
  if (!("id" in value) && role !== "admin") {
    return json(
      {
        error:
          "Administrator access required to modify Marvoz technical setup.",
      },
      403,
    );
  }
  return transaction(() => {
    const name = "campaign:" + key;
    if ((setting<{ revision: number }>(name)?.revision ?? 0) !== revision)
      return json(
        {
          error:
            "This record changed elsewhere. Copy your edits and reload before saving.",
        },
        409,
      );
    const saved = { revision: revision + 1, value };
    saveSetting(name, saved);
    if ("id" in value) registerClientId(value.id);
    return json(saved);
  });
}
