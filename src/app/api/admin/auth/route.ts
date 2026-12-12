import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  isAdminAuthenticated,
  isUsingDefaultAdminCode,
  verifyAdminCode,
} from "@/lib/auth";

export async function GET(request: Request) {
  const authenticated = await isAdminAuthenticated(request);
  return NextResponse.json({
    authenticated,
    usingDefaultAdminCode: isUsingDefaultAdminCode(),
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { code?: string };
    const code = (body?.code || "").trim();
    if (!code || !verifyAdminCode(code)) {
      return NextResponse.json(
        { authenticated: false, error: "Invalid admin code. Enter your assigned DEV-XXXX code." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(ADMIN_COOKIE_NAME, createAdminSessionToken(), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
