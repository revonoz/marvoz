import { z } from "zod";
import { checkRateLimit } from "@/lib/auth";
import {
  getActiveOnboardingByToken,
  prefillOnboardingFromWebsite,
  recordOnboardingPrefill,
} from "@/lib/sales/onboardingStore";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const schema = z.strictObject({
  website: z.string().trim().min(3).max(500),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const link = getActiveOnboardingByToken(token);
  if (!link)
    return json({ error: "Onboarding link not found or expired." }, 404);
  if (!checkRateLimit("onboard-prefill:" + link.id, 6, 300000).allowed)
    return json(
      { error: "Website prefill limit reached. Please wait a few minutes." },
      429,
    );
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Enter a valid website URL or domain." }, 400);
  }
  try {
    const prefill = await prefillOnboardingFromWebsite(parsed.data.website);
    recordOnboardingPrefill(
      token,
      prefill.prefillMeta?.scannedDomain || parsed.data.website,
    );
    return json({ prefill });
  } catch (e) {
    return json(
      {
        error: e instanceof Error ? e.message : "Could not scan that website.",
      },
      400,
    );
  }
}
