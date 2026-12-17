import { NextResponse } from "next/server";
import {
  checkRateLimit,
  createManagerSessionToken,
  endSession,
  getClientIp,
  getManagerSession,
  MANAGER_COOKIE_NAME,
} from "@/lib/auth";
import { redeemManagerCode } from "@/lib/managers";

export async function GET(request: Request) {
  const session = await getManagerSession(request);
  return NextResponse.json({
    authenticated: session.authenticated,
    label: session.label,
    codePreview: session.codePreview,
  });
}

export async function POST(request: Request) {
  if (
    !checkRateLimit("manager-login:" + getClientIp(request), 20, 60000).allowed
  ) {
    return NextResponse.json(
      { error: "Too many attempts. Try again in a minute." },
      { status: 429 },
    );
  }
  try {
    const body = (await request.json()) as { code?: string };
    const code = (body?.code || "").trim();
    if (!code) {
      return NextResponse.json(
        {
          authenticated: false,
          error: "Please enter your manager access code.",
        },
        { status: 400 },
      );
    }
    const result = redeemManagerCode(code);
    if (!result.valid) {
      return NextResponse.json(
        { authenticated: false, error: result.reason },
        { status: 401 },
      );
    }

    const res = NextResponse.json({
      authenticated: true,
      label: result.manager.label,
      codePreview: result.manager.codePreview,
    });
    res.cookies.set(
      MANAGER_COOKIE_NAME,
      createManagerSessionToken(result.manager.id),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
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
  await endSession(MANAGER_COOKIE_NAME, request);
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(MANAGER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
