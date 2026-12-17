import { geminiKey } from "@/lib/vault";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  createClientSessionToken,
  getClientSession,
  endSession,
  checkRateLimit,
  getClientIp,
  verifyAccessCode,
} from "@/lib/auth";
import { redeemInviteCode } from "@/lib/invites";

export async function GET(request: Request) {
  const session = await getClientSession(request);
  return NextResponse.json({
    authenticated: session.authenticated,
    isAdmin: session.isAdmin,
    isManager: Boolean(session.isManager),
    aiMode: geminiKey() ? "gemini" : "deterministic",
  });
}

export async function POST(request: Request) {
  if (
    !checkRateLimit("client-login:" + getClientIp(request), 20, 60000).allowed
  )
    return NextResponse.json(
      { error: "Too many attempts. Try again in a minute." },
      { status: 429 },
    );
  try {
    const body = (await request.json()) as { code?: string };
    const rawCode = (body?.code || "").trim();
    if (!rawCode || rawCode.toUpperCase() === "INV-") {
      return NextResponse.json(
        { authenticated: false, error: "Please enter your invite code." },
        { status: 400 },
      );
    }

    let validCodeLabel = "";
    if (verifyAccessCode(rawCode)) {
      validCodeLabel = "LEGACY_CLIENT_CODE";
    } else {
      const redemption = await redeemInviteCode(rawCode);
      if (!redemption.valid || !redemption.invite) {
        return NextResponse.json(
          {
            authenticated: false,
            error:
              redemption.reason ||
              "Invalid invite code. Please check your code or contact an admin.",
          },
          { status: 401 },
        );
      }
      validCodeLabel = redemption.invite.code;
    }

    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(
      AUTH_COOKIE_NAME,
      createClientSessionToken(validCodeLabel),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7, // 7 days
      },
    );
    return res;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  await endSession(AUTH_COOKIE_NAME, request);
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
