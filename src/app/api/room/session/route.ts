import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/auth";
import {
  ROOM_COOKIE_NAME,
  buildBuyerRoomProjection,
  endRoomSession,
  redeemRoomToken,
  resolveRoomSession,
} from "@/lib/gtm/rooms";

const redeemSchema = z.strictObject({
  token: z.string().trim().min(8).max(120),
});

function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function clearRoomCookie(res: NextResponse): NextResponse {
  res.cookies.set(ROOM_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export async function GET(request: Request) {
  const session = await resolveRoomSession(request);
  if (!session) {
    const res = json({ authenticated: false }, 200);
    if (request.headers.get("cookie")?.includes(ROOM_COOKIE_NAME + "=")) {
      clearRoomCookie(res);
    }
    return res;
  }
  try {
    const room = buildBuyerRoomProjection(session);
    return json({ authenticated: true, room }, 200);
  } catch {
    const res = json({ authenticated: false }, 200);
    return clearRoomCookie(res);
  }
}

export async function POST(request: Request) {
  if (
    !checkRateLimit("room-login:" + getClientIp(request), 15, 60000).allowed
  ) {
    return json(
      {
        authenticated: false,
        error: "Too many access attempts. Please wait a minute.",
      },
      429,
    );
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return json({ error: "JSON request body required." }, 415);
  }

  const parsed = redeemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { authenticated: false, error: "Enter a valid room access code." },
      400,
    );
  }

  const redeemed = redeemRoomToken(parsed.data.token);
  if (!redeemed.ok) {
    return json({ authenticated: false, error: redeemed.error }, 401);
  }

  let room;
  try {
    room = buildBuyerRoomProjection(redeemed.session);
  } catch {
    return json(
      {
        authenticated: false,
        error: "Invalid, expired, or revoked room access code.",
      },
      401,
    );
  }

  const maxAge = Math.max(
    1,
    Math.floor((redeemed.expiresAtMs - Date.now()) / 1000),
  );
  const res = json({ authenticated: true, room }, 200);
  res.cookies.set(ROOM_COOKIE_NAME, redeemed.sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  return res;
}

export async function DELETE(request: Request) {
  await endRoomSession(request);
  const res = json({ authenticated: false }, 200);
  return clearRoomCookie(res);
}
