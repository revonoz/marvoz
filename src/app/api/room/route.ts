import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/auth";
import {
  ROOM_COOKIE_NAME,
  buildBuyerRoomProjection,
  executeBuyerRoomAction,
  resolveRoomSession,
} from "@/lib/gtm/rooms";
import { Problem } from "@/lib/gtm/store";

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

function unauthorized(request: Request): NextResponse {
  const res = json(
    {
      error:
        "Room access expired, revoked, or unavailable. Enter an active access code to continue.",
    },
    401,
  );
  if (request.headers.get("cookie")?.includes(ROOM_COOKIE_NAME + "=")) {
    res.cookies.set(ROOM_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return res;
}

export async function GET(request: Request) {
  const session = await resolveRoomSession(request);
  if (!session) return unauthorized(request);

  if (!checkRateLimit("room-read:" + session.tokenId, 120, 60000).allowed) {
    return json({ error: "Too many requests. Please wait a moment." }, 429);
  }

  try {
    return json(buildBuyerRoomProjection(session));
  } catch (err) {
    if (err instanceof Problem) {
      if (err.status === 401) return unauthorized(request);
      return json({ error: err.message }, err.status);
    }
    return json({ error: "Unable to load buyer room." }, 500);
  }
}

export async function POST(request: Request) {
  const session = await resolveRoomSession(request);
  if (!session) return unauthorized(request);

  if (!checkRateLimit("room-action:" + session.tokenId, 60, 60000).allowed) {
    return json({ error: "Too many requests. Please wait a moment." }, 429);
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return json({ error: "JSON request body required." }, 415);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  try {
    const result = executeBuyerRoomAction(session, body);
    const room = buildBuyerRoomProjection(session);
    return json({ ok: true, result, room });
  } catch (err) {
    if (err instanceof Problem) {
      if (err.status === 401) return unauthorized(request);
      return json({ error: err.message }, err.status);
    }
    return json({ error: "Unable to process room action." }, 500);
  }
}
