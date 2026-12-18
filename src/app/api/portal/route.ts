import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/auth";
import {
  PORTAL_COOKIE_NAME,
  buildClientPortalProjection,
  executePortalAction,
  resolvePortalSession,
} from "@/lib/gtm/portal";
import { Problem, service } from "@/lib/gtm/store";

function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
    },
  });
}

function unauthorized(request: Request): NextResponse {
  const res = json(
    { error: "Portal session expired or revoked. Sign in with your invite code." },
    401,
  );
  if (request.headers.get("cookie")?.includes(PORTAL_COOKIE_NAME + "=")) {
    res.cookies.set(PORTAL_COOKIE_NAME, "", {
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
  const session = await resolvePortalSession(request);
  if (!session) return unauthorized(request);
  try {
    return json(buildClientPortalProjection(session));
  } catch (err) {
    if (err instanceof Problem) {
      return json({ error: err.message }, err.status);
    }
    return json({ error: "Unable to load client portal." }, 500);
  }
}

export async function POST(request: Request) {
  const session = await resolvePortalSession(request);
  if (!session) return unauthorized(request);

  if (!checkRateLimit("portal-action:" + session.inviteId, 60, 60000).allowed) {
    return json({ error: "Too many requests. Please wait a moment." }, 429);
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  ) {
    return json({ error: "JSON request body required." }, 415);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  try {
    const result = executePortalAction(session, body);
    const liveService = service(session.clientId);
    const portal = buildClientPortalProjection({
      ...session,
      service: liveService,
      mode: liveService.mode,
    });
    return json({ ok: true, result, portal });
  } catch (err) {
    if (err instanceof Problem) {
      return json(
        {
          error: err.message,
          mode: service(session.clientId).mode,
        },
        err.status,
      );
    }
    return json({ error: "Unable to process portal action." }, 500);
  }
}
