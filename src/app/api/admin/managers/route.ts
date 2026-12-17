import { NextResponse } from "next/server";
import { z } from "zod";
import { getStaffRole } from "@/lib/auth";
import {
  createManagerCode,
  listManagerCodes,
  setManagerCodeRevoked,
} from "@/lib/managers";

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function denyNonAdmin(request: Request): Promise<NextResponse | null> {
  const role = await getStaffRole(request);
  if (!role) return json({ error: "Admin access required." }, 401);
  if (role !== "admin") {
    return json(
      {
        error:
          "Administrator access required. Managers cannot manage manager access codes.",
      },
      403,
    );
  }
  return null;
}

const createSchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  maxUses: z.number().int().positive().max(1000000).nullish(),
  expiresInDays: z.number().int().positive().max(3650).nullish(),
});

const patchSchema = z.strictObject({
  id: z.string().trim().min(1).max(64),
  revoked: z.boolean(),
});

export async function GET(request: Request) {
  const denied = await denyNonAdmin(request);
  if (denied) return denied;
  return json({ managers: listManagerCodes() });
}

export async function POST(request: Request) {
  const denied = await denyNonAdmin(request);
  if (denied) return denied;
  try {
    const parsed = createSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return json(
        { error: "Enter a manager label and valid usage or expiry limits." },
        400,
      );
    }
    const { manager, code } = createManagerCode({
      label: parsed.data.label,
      maxUses: parsed.data.maxUses ?? null,
      expiresInDays: parsed.data.expiresInDays ?? null,
    });
    return json({ manager, code }, 201);
  } catch {
    return json({ error: "Failed to generate manager access code." }, 500);
  }
}

export async function PATCH(request: Request) {
  const denied = await denyNonAdmin(request);
  if (denied) return denied;
  try {
    const parsed = patchSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return json({ error: "id and revoked boolean are required." }, 400);
    }
    const updated = setManagerCodeRevoked(parsed.data.id, parsed.data.revoked);
    if (!updated) {
      return json({ error: "Manager code not found." }, 404);
    }
    return json({ manager: updated });
  } catch {
    return json({ error: "Failed to update manager access code." }, 500);
  }
}
