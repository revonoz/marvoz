import { NextResponse } from "next/server";
import { applySignedUnsubscribe } from "@/lib/gtm/engage";

export const runtime = "nodejs";

function extractToken(request: Request): string {
  const url = new URL(request.url);
  return url.searchParams.get("t")?.trim() || "";
}

export async function GET(request: Request) {
  const token = extractToken(request);
  const result = applySignedUnsubscribe(token);
  if (!result.ok) {
    return new NextResponse(
      `<!doctype html><html lang="en"><body style="font-family:system-ui,sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#181C1B"><h2>Invalid unsubscribe link</h2><p>This unsubscribe link is invalid or has expired.</p></body></html>`,
      {
        status: 400,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
  return new NextResponse(
    `<!doctype html><html lang="en"><body style="font-family:system-ui,sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#181C1B"><h2>Unsubscribed</h2><p>Your address has been added to our suppression list and all active outreach sequences have been stopped.</p></body></html>`,
    {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: Request) {
  const token = extractToken(request);
  const result = applySignedUnsubscribe(token);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    { ok: true, suppressed: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
