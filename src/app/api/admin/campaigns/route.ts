import { z } from "zod";
import { setting, saveSetting, transaction } from "@/lib/db";
import {
  canAccess,
  canStaffAccess,
  filterPortfolioForStaff,
  getStaffIdentity,
} from "@/lib/gtm/access";
import { isGrowthLab } from "@/lib/gtm/lab";
import { sanitizeCampaignForRole } from "@/lib/gtm/store";
import {
  campaignSchema,
  clientIds,
  clientIdSchema,
  updateSchema,
  type Campaign,
  type ClientId,
} from "@/lib/sales/campaign";
import {
  campaignExists,
  createDynamicClient,
  loadCampaignPortfolio,
  registerClientId,
  resolveCampaignIntake,
} from "@/lib/sales/onboardingStore";
import { seedCampaign } from "@/lib/sales/pilotSeeds";

function isFoundingId(id: string): id is ClientId {
  return (clientIds as readonly string[]).includes(id);
}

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
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  return json(filterPortfolioForStaff(loadCampaignPortfolio(), staff));
}

export async function POST(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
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
          staff.role === "manager" ? staff.managerId : undefined,
        );
        return json(
          {
            client: sanitizeCampaignForRole(client, staff.role),
            ...filterPortfolioForStaff(loadCampaignPortfolio(), staff),
          },
          201,
        );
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
      if (isGrowthLab(parsed.data.clientId)) {
        return json(
          {
            error:
              "Marvoz Growth Lab is an internal agency workspace and does not accept external onboarding intake.",
          },
          403,
        );
      }
      if (!canStaffAccess(staff, parsed.data.clientId)) {
        return json(
          { error: "You do not have access to this client campaign." },
          403,
        );
      }
      try {
        const resolved = resolveCampaignIntake(
          parsed.data.clientId,
          parsed.data.decision,
        );
        return json({
          revision: resolved.revision,
          value: sanitizeCampaignForRole(resolved.value, staff.role),
        });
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
  if (!("id" in value) && staff.role !== "admin") {
    return json(
      {
        error:
          "Administrator access required to modify Marvoz technical setup.",
      },
      403,
    );
  }
  return transaction(() => {
    if ("id" in value) {
      if (staff.role === "manager") {
        if (!campaignExists(value.id)) {
          return json(
            { error: "Managers cannot create campaigns via direct update." },
            403,
          );
        }
        if (!canAccess(value.id, staff.managerId)) {
          return json(
            { error: "You do not have access to this client campaign." },
            403,
          );
        }
      }
      if (isGrowthLab(value.id)) {
        if (!campaignExists(value.id)) {
          return json(
            {
              error:
                "Marvoz Growth Lab must be initialized before direct campaign updates.",
            },
            409,
          );
        }
        if (value.intake !== undefined && value.intake !== null) {
          return json(
            {
              error:
                "Marvoz Growth Lab is an internal agency workspace and cannot attach client onboarding intake.",
            },
            400,
          );
        }
      }
    }

    const name = "campaign:" + key;
    const currentStored = setting<{ revision: number; value: Campaign }>(name);
    if ((currentStored?.revision ?? 0) !== revision)
      return json(
        {
          error:
            "This record changed elsewhere. Copy your edits and reload before saving.",
        },
        409,
      );

    let nextValue = value;
    if ("id" in value && staff.role === "manager") {
      const existingCampaign =
        currentStored?.value ??
        (isFoundingId(value.id) ? seedCampaign(value.id) : null);
      if (!existingCampaign) {
        return json({ error: "Client campaign not found." }, 404);
      }
      const existingTargetsById = new Map(
        existingCampaign.targets.map((t) => [t.id, t]),
      );
      const mergedTargets = value.targets.map((t) => {
        const prev = existingTargetsById.get(t.id);
        if (!prev) {
          return {
            ...t,
            feeStatus: "Unearned" as const,
            paymentNote: "",
          };
        }
        const preserveIntroduced =
          prev.feeStatus === "Earned" ||
          prev.feeStatus === "Invoiced" ||
          prev.feeStatus === "Paid";
        return {
          ...t,
          introduced:
            preserveIntroduced && !t.introduced ? prev.introduced : t.introduced,
          feeStatus: prev.feeStatus,
          paymentNote: prev.paymentNote,
        };
      });
      const candidate: Campaign = {
        ...value,
        fee: existingCampaign.fee,
        terms: existingCampaign.terms,
        cap: existingCampaign.cap,
        advance: existingCampaign.advance,
        expenses: existingCampaign.expenses,
        targets: mergedTargets,
      };
      const reparsed = campaignSchema.safeParse(candidate);
      if (!reparsed.success) {
        const issue = reparsed.error.issues[0];
        return json(
          {
            error:
              issue?.code === "custom"
                ? issue.message
                : "Check the campaign fields, dates and HTTPS links.",
          },
          400,
        );
      }
      nextValue = reparsed.data;
    }

    const saved = { revision: revision + 1, value: nextValue };
    saveSetting(name, saved);
    if ("id" in nextValue) {
      registerClientId(nextValue.id);
      return json({
        revision: saved.revision,
        value: sanitizeCampaignForRole(nextValue, staff.role),
      });
    }
    return json(saved);
  });

}
