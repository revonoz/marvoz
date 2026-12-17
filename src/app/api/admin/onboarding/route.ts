import { z } from "zod";
import { isStaffAuthenticated } from "@/lib/auth";
import { clientIdSchema } from "@/lib/sales/campaign";
import {
  createOnboardingLink,
  listOnboardingLinks,
  loadCampaignPortfolio,
  setOnboardingLinkRevoked,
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
  if (!(await isStaffAuthenticated(req)))
    return json({ error: "Admin access required." }, 401);
  return json({
    links: listOnboardingLinks(),
    clients: loadCampaignPortfolio().clients ?? [],
  });
}

export async function POST(req: Request) {
  if (!(await isStaffAuthenticated(req)))
    return json({ error: "Admin access required." }, 401);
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
  try {
    const link = createOnboardingLink(parsed.data);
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
  if (!(await isStaffAuthenticated(req)))
    return json({ error: "Admin access required." }, 401);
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
  const link = setOnboardingLinkRevoked(parsed.data.id, parsed.data.revoked);
  if (!link) return json({ error: "Onboarding link not found." }, 404);
  return json({ link });
}
