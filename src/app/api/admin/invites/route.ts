import { z } from "zod";
import { NextResponse } from "next/server";
import { isStaffAuthenticated } from "@/lib/auth";
import {
  createInviteCode,
  listInviteCodes,
  setInviteRevoked,
} from "@/lib/invites";
import { listLeads } from "@/lib/leads";
import { listAllReportsForAdmin } from "@/lib/storage";

export async function GET(request: Request) {
  if (!(await isStaffAuthenticated(request))) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 401 },
    );
  }
  const url = new URL(request.url);
  const inviteCode = url.searchParams.get("inviteCode") || undefined;
  const [invites, leads, reports] = await Promise.all([
    listInviteCodes(),
    listLeads(-1),
    listAllReportsForAdmin(-1, inviteCode),
  ]);
  return NextResponse.json({ invites, leads, reports });
}

export async function POST(request: Request) {
  if (!(await isStaffAuthenticated(request))) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 401 },
    );
  }
  try {
    const parsed = z
      .object({
        label: z.string().max(80).optional(),
        maxUses: z.number().int().positive().max(1000000).nullish(),
        expiresInDays: z.number().int().positive().max(3650).nullish(),
      })
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json(
        { error: "Check the label, usage limit and expiry." },
        { status: 400 },
      );
    const body = parsed.data;
    const invite = await createInviteCode({
      label: body.label,
      maxUses: body.maxUses ?? null,
      expiresInDays: body.expiresInDays ?? null,
    });
    return NextResponse.json({ invite }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to generate invite code." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  if (!(await isStaffAuthenticated(request))) {
    return NextResponse.json(
      { error: "Admin access required." },
      { status: 401 },
    );
  }
  try {
    const body = (await request.json()) as { id?: string; revoked?: boolean };
    if (!body.id || typeof body.revoked !== "boolean") {
      return NextResponse.json(
        { error: "id and revoked boolean are required." },
        { status: 400 },
      );
    }
    const updated = await setInviteRevoked(body.id, body.revoked);
    if (!updated) {
      return NextResponse.json(
        { error: "Invite code not found." },
        { status: 404 },
      );
    }
    return NextResponse.json({ invite: updated });
  } catch {
    return NextResponse.json(
      { error: "Failed to update invite code." },
      { status: 500 },
    );
  }
}
