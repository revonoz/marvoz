import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/auth";
import {
  PORTAL_COOKIE_NAME,
  buildClientPortalProjection,
  endPortalSession,
  redeemPortalInvite,
  resolvePortalSession,
} from "@/lib/gtm/portal";

const redeemSchema = z.strictObject({
  code: z.string().trim().min(4).max(80),
});

function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
    },
  });
}

function clearPortalCookie(res: NextResponse): NextResponse {
  res.cookies.set(PORTAL_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export async function GET(request: Request) {
  const session = await resolvePortalSession(request);
  if (!session) {
    const res = json({ authenticated: false });
    if (request.headers.get("cookie")?.includes(PORTAL_COOKIE_NAME + "=")) {
      clearPortalCookie(res);
    }
    return res;
  }
  return json({
    authenticated: true,
    portal: buildClientPortalProjection(session),
  });
}

export async function POST(request: Request) {
  if (
    !checkRateLimit("portal-login:" + getClientIp(request), 15, 60000).allowed
  ) {
    return json({ error: "Too many sign-in attempts. Please wait a minute." }, 429);
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  ) {
    return json({ error: "JSON request body required." }, 415);
  }

  const parsed = redeemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: "Enter your staff-issued portal invitation code." },
      400,
    );
  }

  const redeemed = redeemPortalInvite(parsed.data.code);
  if (!redeemed.ok) {
    return json({ authenticated: false, error: redeemed.error }, 401);
  }

  const maxAge = Math.max(
    1,
    Math.floor((redeemed.expiresAtMs - Date.now()) / 1000),
  );
  const res = json({
    authenticated: true,
    portal: buildClientPortalProjection(redeemed.session),
  });
  res.cookies.set(PORTAL_COOKIE_NAME, redeemed.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  return res;
}

export async function DELETE(request: Request) {
  await endPortalSession(request);
  return clearPortalCookie(json({ authenticated: false }));
}
