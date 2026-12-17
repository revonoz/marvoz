import { z } from "zod";
import { checkRateLimit } from "@/lib/auth";
import { intakeAnswersSchema } from "@/lib/sales/onboarding";
import {
  getActiveOnboardingByToken,
  saveOnboardingDraft,
  submitOnboardingAnswers,
} from "@/lib/sales/onboardingStore";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const draftSchema = z.strictObject({
  currentStep: z.number().int().min(0).max(7),
  answers: intakeAnswersSchema,
});

const submitSchema = z.strictObject({
  answers: intakeAnswersSchema,
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const link = getActiveOnboardingByToken(token);
  if (!link)
    return json({ error: "Onboarding link not found or expired." }, 404);
  return json({
    clientName: link.clientName,
    status: link.status,
    currentStep: link.currentStep,
    submittedAt: link.submittedAt,
    answers: link.answers,
  });
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!checkRateLimit("onboard-save:" + token, 40, 60000).allowed)
    return json({ error: "Too many draft saves. Please wait a moment." }, 429);
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const parsed = draftSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Check the onboarding form values." }, 400);
  }
  const saved = saveOnboardingDraft(
    token,
    parsed.data.currentStep,
    parsed.data.answers,
  );
  if (!saved)
    return json({ error: "Onboarding link not found or expired." }, 404);
  return json({ ok: true, updatedAt: saved.updatedAt });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!checkRateLimit("onboard-submit:" + token, 10, 60000).allowed)
    return json(
      { error: "Too many submission attempts. Please wait a minute." },
      429,
    );
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  )
    return json({ error: "JSON required." }, 415);

  const parsed = submitSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: "Check the onboarding form fields and try again.", step: 0 },
      400,
    );
  }
  const result = submitOnboardingAnswers(token, parsed.data.answers);
  if (!result.ok) {
    return json(
      { error: result.error, step: result.step },
      result.notFound ? 404 : 400,
    );
  }
  return json(result);
}
