import { z } from "zod";
import {
  canAccess,
  canStaffAccess,
  filterPortfolioForStaff,
  getStaffIdentity,
} from "@/lib/gtm/access";
import { isGrowthLab } from "@/lib/gtm/lab";
import { clientIdSchema } from "@/lib/sales/campaign";
import {
  createOnboardingLink,
  listOnboardingLinks,
  loadCampaignPortfolio,
  setOnboardingLinkRevokedForStaff,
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

const sampleInputSchema = z.strictObject({
  company: z.string().trim().min(1).max(160),
  website: optionalHttpsUrl.optional().default(""),
  angle: z.string().trim().max(400).optional(),
});

const createSchema = z
  .strictObject({
    clientId: clientIdSchema.optional(),
    clientName: z.string().trim().min(1).max(120).optional(),
    website: optionalHttpsUrl.optional().default(""),
    forceNew: z.boolean().optional(),
    samples: z.array(sampleInputSchema).max(15).optional(),
  })
  .refine((v) => Boolean(v.clientId || v.clientName), {
    message: "Select an existing client or enter a new client name.",
  });

const patchSchema = z.strictObject({
  id: z.string().min(1).max(64),
  revoked: z.boolean(),
});

export async function GET(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  const allLinks = listOnboardingLinks();
  const links =
    staff.role === "manager"
      ? allLinks.filter((l) => canAccess(l.clientId, staff.managerId))
      : allLinks;
  const scoped = filterPortfolioForStaff(loadCampaignPortfolio(), staff);
  return json({
    links,
    clients: (scoped.clients ?? []).filter((c) => !isGrowthLab(c.id)),
  });
}

export async function POST(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return json(
      {
        error:
          issue.code === "custom"
            ? issue.message
            : "Provide a client name or ID and a valid HTTPS website (or leave website blank).",
      },
      400,
    );
  }
  if (parsed.data.clientId && isGrowthLab(parsed.data.clientId)) {
    return json(
      {
        error:
          "Client onboarding is disabled for Marvoz Growth Lab (private internal agency workspace).",
      },
      403,
    );
  }
  if (parsed.data.clientId && !canStaffAccess(staff, parsed.data.clientId)) {
    return json(
      { error: "You do not have access to this client campaign." },
      403,
    );
  }

  try {
    const link = createOnboardingLink({
      ...parsed.data,
      ownerManagerId: staff.role === "manager" ? staff.managerId : undefined,
    });
    return json({ link }, 201);
  } catch (e) {
    return json(
      {
        error:
          e instanceof Error ? e.message : "Could not create onboarding link.",
      },
      400,
    );
  }
}

export async function PATCH(req: Request) {
  const staff = await getStaffIdentity(req);
  if (!staff) return json({ error: "Admin access required." }, 401);
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: "Provide an onboarding link ID and revoked boolean." },
      400,
    );
  }
  const result = setOnboardingLinkRevokedForStaff(
    parsed.data.id,
    parsed.data.revoked,
    staff.role === "manager"
      ? (clientId) => canAccess(clientId, staff.managerId)
      : undefined,
  );
  if (result.status === "not_found")
    return json({ error: "Onboarding link not found." }, 404);
  if (result.status === "forbidden")
    return json(
      { error: "You do not have access to this client's onboarding link." },
      403,
    );
  return json({ link: result.link });
}
