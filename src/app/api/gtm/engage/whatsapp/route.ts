import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { processWhatsAppWebhookPayload } from "@/lib/gtm/engage";
import { verifyWhatsAppWebhookSignature } from "@/lib/gtm/engageProviders";
import { resolveProviderCredentials } from "@/lib/gtm/engageVault";
import { clientIdSchema } from "@/lib/sales/campaign";

export const runtime = "nodejs";

function safeTokenCompare(expected: string, actual: string): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Meta WhatsApp Business webhook verification handshake.
 * Query: ?clientId=<id>&hub.mode=subscribe&hub.verify_token=<token>&hub.challenge=<challenge>
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawClientId = url.searchParams.get("clientId")?.trim() || "";
  const parsedClient = clientIdSchema.safeParse(rawClientId);
  if (!parsedClient.success) {
    return NextResponse.json({ error: "Invalid clientId." }, { status: 400 });
  }

  const mode = url.searchParams.get("hub.mode");
  const verifyToken = url.searchParams.get("hub.verify_token") || "";
  const challenge = url.searchParams.get("hub.challenge") || "";
  if (mode !== "subscribe" || !verifyToken || !challenge) {
    return NextResponse.json({ error: "Invalid verification request." }, { status: 400 });
  }

  const resolved = resolveProviderCredentials(parsedClient.data, "whatsapp");
  const expectedToken = resolved?.credentials.webhookVerifyToken?.trim() || "";
  if (!expectedToken || !safeTokenCompare(expectedToken, verifyToken)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  return new NextResponse(challenge, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Signed Meta WhatsApp Business webhook ingestion (inbound replies, opt-outs, delivery/failed statuses).
 * Fails closed unless X-Hub-Signature-256 validates against the client's configured appSecret.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const rawClientId = url.searchParams.get("clientId")?.trim() || "";
  const parsedClient = clientIdSchema.safeParse(rawClientId);
  if (!parsedClient.success) {
    return NextResponse.json({ error: "Invalid clientId." }, { status: 400 });
  }

  const resolved = resolveProviderCredentials(parsedClient.data, "whatsapp");
  const appSecret = resolved?.credentials.appSecret?.trim() || "";
  if (!appSecret) {
    return NextResponse.json(
      { error: "WhatsApp webhook signature verification is not configured for this client." },
      { status: 403 },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyWhatsAppWebhookSignature(rawBody, signature, appSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = processWhatsAppWebhookPayload(parsedClient.data, body);
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to process WhatsApp webhook event." },
      { status: 500 },
    );
  }
}
