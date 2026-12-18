import { createHmac, hkdfSync, randomUUID, timingSafeEqual } from "node:crypto";
import {
  redactSecrets,
  type GmailCredentials,
  type Microsoft365Credentials,
  type WhatsAppCredentials,
} from "./engageVault";

export class ProviderCallError extends Error {
  readonly code: string;
  readonly uncertain: boolean;
  readonly httpStatus: number;

  constructor(
    message: string,
    options: { code: string; uncertain?: boolean; httpStatus?: number },
  ) {
    super(redactSecrets(message));
    this.name = "ProviderCallError";
    this.code = options.code;
    this.uncertain = Boolean(options.uncertain);
    this.httpStatus = options.httpStatus ?? 502;
  }
}

export type OutboundEmailParams = {
  fromEmail: string;
  fromName?: string;
  toEmail: string;
  subject: string;
  body: string;
  marvozMessageId: string;
  inReplyTo?: string;
  references?: string;
  threadId?: string;
  unsubscribeUrl?: string;
};

export type ProviderSendResult = {
  providerMessageId: string;
  threadId: string;
  internetMessageId: string;
};

export type InboundProviderMessage = {
  provider: "gmail" | "microsoft365" | "whatsapp";
  providerMessageId: string;
  internetMessageId: string;
  threadId: string;
  inReplyTo: string;
  references: string;
  fromEmail: string;
  fromName: string;
  fromPhone: string;
  toEmail: string;
  subject: string;
  body: string;
  receivedAt: string;
  isAutoSubmitted: boolean;
  isDsnBounce: boolean;
  bounceRecipient: string;
};

const REQUEST_TIMEOUT_MS = 15_000;

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\x00]+/g, " ").trim();
}

function encodeMimeWord(text: string): string {
  const clean = sanitizeHeaderValue(text);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function formatAddress(email: string, name?: string): string {
  const cleanEmail = sanitizeHeaderValue(email);
  const cleanName = sanitizeHeaderValue(name || "");
  if (!cleanName) return cleanEmail;
  const safeName = cleanName.replace(/"/g, "'");
  return `${encodeMimeWord(safeName)} <${cleanEmail}>`;
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseEmailAddressHeader(raw: string): { email: string; name: string } {
  const clean = raw.trim();
  const angle = clean.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>/);
  if (angle) {
    return {
      name: angle[1].replace(/^["']|["']$/g, "").trim(),
      email: angle[2].trim().toLowerCase(),
    };
  }
  const bare = clean.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
  return {
    name: "",
    email: bare ? bare[1].toLowerCase() : "",
  };
}

function extractBounceRecipient(body: string, headers: Map<string, string>): string {
  const failed = headers.get("x-failed-recipients") || headers.get("final-recipient");
  if (failed) {
    const match = failed.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
    if (match) return match[1].toLowerCase();
  }
  const finalLine = body.match(
    /(?:Final-Recipient|Original-Recipient|Action:\s*failed[\s\S]{0,160}?Recipient)\s*:\s*(?:rfc822;)?\s*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i,
  );
  if (finalLine) return finalLine[1].toLowerCase();
  const generic = body.match(
    /(?:address not found|user unknown|mailbox unavailable|delivery to the following recipient failed|undeliverable)[\s\S]{0,180}?([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i,
  );
  return generic ? generic[1].toLowerCase() : "";
}

async function fetchJsonSafe(
  url: string,
  init: RequestInit,
  options: { codePrefix: string; uncertainOnNetwork: boolean },
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text().catch(() => "");
    let data: Record<string, unknown> = {};
    if (text) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = { raw: text.slice(0, 200) };
      }
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    const aborted =
      err instanceof Error &&
      (err.name === "AbortError" || /abort|timeout/i.test(err.message));
    throw new ProviderCallError(
      aborted
        ? `${options.codePrefix} request timed out.`
        : `${options.codePrefix} network error.`,
      {
        code: aborted ? `${options.codePrefix}_timeout` : `${options.codePrefix}_network`,
        uncertain: options.uncertainOnNetwork,
        httpStatus: 504,
      },
    );
  } finally {
    clearTimeout(timer);
  }
}

export function buildRfc2822Email(params: OutboundEmailParams): {
  raw: string;
  internetMessageId: string;
} {
  const domainPart = params.fromEmail.split("@")[1]?.replace(/[^A-Za-z0-9.-]/g, "") || "marvoz.local";
  const internetMessageId = `<marvoz-${randomUUID()}@${domainPart}>`;
  const headers: string[] = [
    `From: ${formatAddress(params.fromEmail, params.fromName)}`,
    `To: ${sanitizeHeaderValue(params.toEmail)}`,
    `Subject: ${encodeMimeWord(params.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${internetMessageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    `X-Marvoz-Message-Id: ${sanitizeHeaderValue(params.marvozMessageId)}`,
  ];
  if (params.inReplyTo) {
    headers.push(`In-Reply-To: ${sanitizeHeaderValue(params.inReplyTo)}`);
  }
  if (params.references) {
    headers.push(`References: ${sanitizeHeaderValue(params.references)}`);
  }
  if (params.unsubscribeUrl) {
    headers.push(`List-Unsubscribe: <${sanitizeHeaderValue(params.unsubscribeUrl)}>`);
    headers.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
  }
  const normalizedBody = params.body.replace(/\r?\n/g, "\r\n");
  return {
    raw: `${headers.join("\r\n")}\r\n\r\n${normalizedBody}`,
    internetMessageId,
  };
}

// =============================================================================
// Gmail API (OAuth2 Refresh + Send + Inbound Sync)
// =============================================================================

async function getGmailAccessToken(creds: GmailCredentials): Promise<string> {
  const form = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: creds.refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetchJsonSafe(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
    { codePrefix: "gmail_oauth", uncertainOnNetwork: false },
  );
  if (!res.ok || typeof res.data.access_token !== "string" || !res.data.access_token) {
    throw new ProviderCallError(
      `Gmail OAuth token exchange failed (HTTP ${res.status}). Check client credentials and refresh token.`,
      { code: "gmail_oauth_failed", uncertain: false, httpStatus: 502 },
    );
  }
  return res.data.access_token;
}

export async function sendGmailMessage(
  creds: GmailCredentials,
  params: OutboundEmailParams,
): Promise<ProviderSendResult> {
  const accessToken = await getGmailAccessToken(creds);
  const fromEmail = creds.senderEmail || params.fromEmail;
  const { raw, internetMessageId } = buildRfc2822Email({
    ...params,
    fromEmail,
  });

  const payload: Record<string, string> = {
    raw: toBase64Url(raw),
  };
  if (params.threadId) payload.threadId = params.threadId;

  const res = await fetchJsonSafe(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    { codePrefix: "gmail_send", uncertainOnNetwork: true },
  );

  if (!res.ok) {
    throw new ProviderCallError(
      `Gmail send rejected (HTTP ${res.status}).`,
      {
        code: `gmail_send_${res.status}`,
        uncertain: res.status >= 500,
        httpStatus: res.status >= 500 ? 502 : 400,
      },
    );
  }

  return {
    providerMessageId: String(res.data.id || ""),
    threadId: String(res.data.threadId || params.threadId || ""),
    internetMessageId,
  };
}

type GmailPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
};

function extractGmailBody(payload?: GmailPart): { text: string; isMultipartReport: boolean } {
  if (!payload) return { text: "", isMultipartReport: false };
  let isMultipartReport = (payload.mimeType || "").toLowerCase().includes("multipart/report");
  let plain = "";
  let html = "";

  const walk = (part: GmailPart) => {
    const mime = (part.mimeType || "").toLowerCase();
    if (mime.includes("multipart/report") || mime.includes("delivery-status")) {
      isMultipartReport = true;
    }
    if (part.body?.data) {
      if (mime === "text/plain" || mime === "message/delivery-status") {
        const decoded = fromBase64Url(part.body.data);
        plain += (plain ? "\n" : "") + decoded;
      } else if (mime === "text/html" && !html) {
        html = fromBase64Url(part.body.data);
      }
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  return {
    text: (plain || stripHtmlToText(html)).trim().slice(0, 8000),
    isMultipartReport,
  };
}

export async function syncGmailInbound(
  creds: GmailCredentials,
  options: { sinceIso?: string; maxResults?: number } = {},
): Promise<InboundProviderMessage[]> {
  const accessToken = await getGmailAccessToken(creds);
  const maxResults = Math.min(Math.max(options.maxResults ?? 25, 1), 50);
  const queryParts = ["-in:sent", "-in:drafts"];
  if (options.sinceIso) {
    const sec = Math.floor(Date.parse(options.sinceIso) / 1000) - 60;
    if (Number.isFinite(sec) && sec > 0) {
      queryParts.push(`after:${sec}`);
    }
  }
  const listUrl =
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=` +
    encodeURIComponent(queryParts.join(" "));

  const listRes = await fetchJsonSafe(
    listUrl,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    { codePrefix: "gmail_list", uncertainOnNetwork: false },
  );
  if (!listRes.ok) {
    throw new ProviderCallError(
      `Gmail inbox sync failed (HTTP ${listRes.status}).`,
      { code: `gmail_list_${listRes.status}`, uncertain: false, httpStatus: 502 },
    );
  }

  const rawList = Array.isArray(listRes.data.messages)
    ? (listRes.data.messages as Array<{ id?: string }>)
    : [];
  const results: InboundProviderMessage[] = [];

  for (const entry of rawList) {
    if (!entry?.id) continue;
    const msgRes = await fetchJsonSafe(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(entry.id)}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      { codePrefix: "gmail_get", uncertainOnNetwork: false },
    );
    if (!msgRes.ok) continue;

    const payload = msgRes.data.payload as
      | (GmailPart & { headers?: Array<{ name?: string; value?: string }> })
      | undefined;
    const headerMap = new Map<string, string>();
    for (const h of payload?.headers ?? []) {
      if (h?.name && h?.value) {
        headerMap.set(h.name.toLowerCase(), h.value);
      }
    }

    const fromParsed = parseEmailAddressHeader(headerMap.get("from") || "");
    const toParsed = parseEmailAddressHeader(headerMap.get("to") || "");
    const { text, isMultipartReport } = extractGmailBody(payload);
    const autoSubmitted = (headerMap.get("auto-submitted") || "").toLowerCase();
    const isAutoSubmitted =
      (autoSubmitted !== "" && autoSubmitted !== "no") ||
      Boolean(headerMap.get("x-autoreply")) ||
      Boolean(headerMap.get("x-autorespond"));
    const isDsnBounce =
      isMultipartReport ||
      /mailer-daemon|postmaster@/i.test(fromParsed.email) ||
      /delivery status notification|undeliverable|mail delivery failed/i.test(
        headerMap.get("subject") || "",
      );

    const internalDateMs = Number(msgRes.data.internalDate || 0);
    const receivedAt =
      internalDateMs > 0
        ? new Date(internalDateMs).toISOString()
        : new Date().toISOString();

    results.push({
      provider: "gmail",
      providerMessageId: String(msgRes.data.id || entry.id),
      internetMessageId: (headerMap.get("message-id") || "").trim(),
      threadId: String(msgRes.data.threadId || ""),
      inReplyTo: (headerMap.get("in-reply-to") || "").trim(),
      references: (headerMap.get("references") || "").trim(),
      fromEmail: fromParsed.email,
      fromName: fromParsed.name,
      fromPhone: "",
      toEmail: toParsed.email,
      subject: (headerMap.get("subject") || "").trim(),
      body: text,
      receivedAt,
      isAutoSubmitted,
      isDsnBounce,
      bounceRecipient: isDsnBounce ? extractBounceRecipient(text, headerMap) : "",
    });
  }

  return results;
}

// =============================================================================
// Microsoft 365 / Microsoft Graph (OAuth2 Refresh + Send + Inbound Sync)
// =============================================================================

async function getMicrosoft365AccessToken(
  creds: Microsoft365Credentials,
): Promise<string> {
  const form = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: creds.refreshToken,
    grant_type: "refresh_token",
    scope: "https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/Mail.Read offline_access",
  });
  const res = await fetchJsonSafe(
    `https://login.microsoftonline.com/${encodeURIComponent(creds.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
    { codePrefix: "m365_oauth", uncertainOnNetwork: false },
  );
  if (!res.ok || typeof res.data.access_token !== "string" || !res.data.access_token) {
    throw new ProviderCallError(
      `Microsoft 365 OAuth token exchange failed (HTTP ${res.status}). Check tenant, client credentials, and refresh token.`,
      { code: "m365_oauth_failed", uncertain: false, httpStatus: 502 },
    );
  }
  return res.data.access_token;
}

export async function sendMicrosoft365Message(
  creds: Microsoft365Credentials,
  params: OutboundEmailParams,
): Promise<ProviderSendResult> {
  const accessToken = await getMicrosoft365AccessToken(creds);
  const customHeaders: Array<{ name: string; value: string }> = [
    { name: "X-Marvoz-Message-Id", value: sanitizeHeaderValue(params.marvozMessageId) },
  ];
  if (params.inReplyTo) {
    customHeaders.push({ name: "In-Reply-To", value: sanitizeHeaderValue(params.inReplyTo) });
  }
  if (params.unsubscribeUrl) {
    customHeaders.push({
      name: "List-Unsubscribe",
      value: `<${sanitizeHeaderValue(params.unsubscribeUrl)}>`,
    });
    customHeaders.push({
      name: "List-Unsubscribe-Post",
      value: "List-Unsubscribe=One-Click",
    });
  }

  // Create draft first to obtain deterministic Graph ID, conversationId, and internetMessageId.
  const draftRes = await fetchJsonSafe(
    "https://graph.microsoft.com/v1.0/me/messages",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subject: sanitizeHeaderValue(params.subject),
        body: { contentType: "Text", content: params.body },
        toRecipients: [{ emailAddress: { address: sanitizeHeaderValue(params.toEmail) } }],
        internetMessageHeaders: customHeaders,
      }),
    },
    { codePrefix: "m365_draft", uncertainOnNetwork: false },
  );

  if (!draftRes.ok || typeof draftRes.data.id !== "string") {
    throw new ProviderCallError(
      `Microsoft 365 message creation failed (HTTP ${draftRes.status}).`,
      { code: `m365_draft_${draftRes.status}`, uncertain: false, httpStatus: 502 },
    );
  }

  const draftId = draftRes.data.id;
  const sendRes = await fetchJsonSafe(
    `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(draftId)}/send`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    { codePrefix: "m365_send", uncertainOnNetwork: true },
  );

  if (!sendRes.ok) {
    throw new ProviderCallError(
      `Microsoft 365 send rejected (HTTP ${sendRes.status}).`,
      {
        code: `m365_send_${sendRes.status}`,
        uncertain: sendRes.status >= 500,
        httpStatus: sendRes.status >= 500 ? 502 : 400,
      },
    );
  }

  return {
    providerMessageId: draftId,
    threadId: String(draftRes.data.conversationId || params.threadId || ""),
    internetMessageId: String(draftRes.data.internetMessageId || ""),
  };
}

export async function syncMicrosoft365Inbound(
  creds: Microsoft365Credentials,
  options: { sinceIso?: string; maxResults?: number } = {},
): Promise<InboundProviderMessage[]> {
  const accessToken = await getMicrosoft365AccessToken(creds);
  const top = Math.min(Math.max(options.maxResults ?? 25, 1), 50);
  const params = new URLSearchParams({
    $top: String(top),
    $orderby: "receivedDateTime desc",
    $select:
      "id,internetMessageId,conversationId,subject,from,toRecipients,receivedDateTime,body,bodyPreview,internetMessageHeaders",
  });
  if (options.sinceIso) {
    const parsed = Date.parse(options.sinceIso);
    if (Number.isFinite(parsed)) {
      const safeSince = new Date(parsed - 60_000).toISOString();
      params.set("$filter", `receivedDateTime ge ${safeSince}`);
    }
  }

  const res = await fetchJsonSafe(
    `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    { codePrefix: "m365_sync", uncertainOnNetwork: false },
  );

  if (!res.ok) {
    throw new ProviderCallError(
      `Microsoft 365 inbox sync failed (HTTP ${res.status}).`,
      { code: `m365_sync_${res.status}`, uncertain: false, httpStatus: 502 },
    );
  }

  const list = Array.isArray(res.data.value)
    ? (res.data.value as Array<Record<string, unknown>>)
    : [];
  const results: InboundProviderMessage[] = [];

  for (const item of list) {
    const headers = new Map<string, string>();
    const rawHeaders = Array.isArray(item.internetMessageHeaders)
      ? (item.internetMessageHeaders as Array<{ name?: string; value?: string }>)
      : [];
    for (const h of rawHeaders) {
      if (h?.name && h?.value) headers.set(h.name.toLowerCase(), h.value);
    }

    const fromObj = item.from as
      | { emailAddress?: { address?: string; name?: string } }
      | undefined;
    const toArr = Array.isArray(item.toRecipients)
      ? (item.toRecipients as Array<{ emailAddress?: { address?: string } }>)
      : [];
    const bodyObj = item.body as { contentType?: string; content?: string } | undefined;
    const rawBody =
      bodyObj?.contentType?.toLowerCase() === "html"
        ? stripHtmlToText(bodyObj.content || "")
        : String(bodyObj?.content || item.bodyPreview || "");

    const fromEmail = (fromObj?.emailAddress?.address || "").trim().toLowerCase();
    const subject = String(item.subject || "").trim();
    const autoSubmitted = (headers.get("auto-submitted") || "").toLowerCase();
    const isAutoSubmitted =
      (autoSubmitted !== "" && autoSubmitted !== "no") ||
      Boolean(headers.get("x-autoreply")) ||
      Boolean(headers.get("x-autorespond"));
    const isDsnBounce =
      /mailer-daemon|postmaster@/i.test(fromEmail) ||
      /undeliverable|delivery has failed|delivery status notification/i.test(subject);

    results.push({
      provider: "microsoft365",
      providerMessageId: String(item.id || ""),
      internetMessageId: String(item.internetMessageId || ""),
      threadId: String(item.conversationId || ""),
      inReplyTo: (headers.get("in-reply-to") || "").trim(),
      references: (headers.get("references") || "").trim(),
      fromEmail,
      fromName: String(fromObj?.emailAddress?.name || "").trim(),
      fromPhone: "",
      toEmail: (toArr[0]?.emailAddress?.address || "").trim().toLowerCase(),
      subject,
      body: rawBody.trim().slice(0, 8000),
      receivedAt: String(item.receivedDateTime || new Date().toISOString()),
      isAutoSubmitted,
      isDsnBounce,
      bounceRecipient: isDsnBounce ? extractBounceRecipient(rawBody, headers) : "",
    });
  }

  return results;
}

// =============================================================================
// WhatsApp Business Cloud API (Opt-in Template / 24h Window Reply + Webhook Verify)
// =============================================================================

export type OutboundWhatsAppParams = {
  toPhone: string;
  mode: "template" | "text";
  body?: string;
  templateName?: string;
  templateLanguage?: string;
  templateParams?: string[];
};

export async function sendWhatsAppMessage(
  creds: WhatsAppCredentials,
  params: OutboundWhatsAppParams,
): Promise<ProviderSendResult> {
  const digits = params.toPhone.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 16) {
    throw new ProviderCallError("Invalid WhatsApp recipient phone number.", {
      code: "whatsapp_invalid_phone",
      uncertain: false,
      httpStatus: 400,
    });
  }

  let bodyPayload: Record<string, unknown>;
  if (params.mode === "template") {
    if (!params.templateName?.trim()) {
      throw new ProviderCallError(
        "WhatsApp business-initiated sends require an approved template name.",
        { code: "whatsapp_missing_template", uncertain: false, httpStatus: 400 },
      );
    }
    const components =
      params.templateParams && params.templateParams.length > 0
        ? [
            {
              type: "body",
              parameters: params.templateParams.map((text) => ({
                type: "text",
                text,
              })),
            },
          ]
        : undefined;
    bodyPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: digits,
      type: "template",
      template: {
        name: params.templateName.trim(),
        language: { code: (params.templateLanguage || "en_US").trim() },
        ...(components ? { components } : {}),
      },
    };
  } else {
    bodyPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: digits,
      type: "text",
      text: {
        preview_url: false,
        body: (params.body || "").trim(),
      },
    };
  }

  const res = await fetchJsonSafe(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(creds.phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyPayload),
    },
    { codePrefix: "whatsapp_send", uncertainOnNetwork: true },
  );

  if (!res.ok) {
    throw new ProviderCallError(
      `WhatsApp Cloud API send rejected (HTTP ${res.status}).`,
      {
        code: `whatsapp_send_${res.status}`,
        uncertain: res.status >= 500,
        httpStatus: res.status >= 500 ? 502 : 400,
      },
    );
  }

  const messages = Array.isArray(res.data.messages)
    ? (res.data.messages as Array<{ id?: string }>)
    : [];
  const providerMessageId = String(messages[0]?.id || "");
  return {
    providerMessageId,
    threadId: `wa:+${digits}`,
    internetMessageId: providerMessageId,
  };
}

export function verifyWhatsAppWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const match = signatureHeader.trim().match(/^sha256=([0-9a-f]{64})$/i);
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const actual = Buffer.from(match[1], "hex");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

// =============================================================================
// Signed Unsubscribe Token (RFC 8058 One-Click)
// =============================================================================

function unsubscribeHmacKey(): Buffer | null {
  const secret = process.env.MARVOZ_SECRET || "";
  if (secret.length < 32) return null;
  return Buffer.from(
    hkdfSync("sha256", secret, "marvoz-gtm-unsubscribe-v1", "unsubscribe-token", 32),
  );
}

export type UnsubscribeTokenPayload = {
  c: string; // clientId
  e: string; // normalized email
  m: string; // messageId
  s: "global" | "client";
  t: number; // issued unix sec
};

export function createUnsubscribeToken(input: {
  clientId: string;
  email: string;
  messageId?: string;
  scope?: "global" | "client";
}): string | null {
  const key = unsubscribeHmacKey();
  if (!key) return null;
  const payload: UnsubscribeTokenPayload = {
    c: input.clientId,
    e: input.email.trim().toLowerCase(),
    m: input.messageId || "",
    s: input.scope ?? "global",
    t: Math.floor(Date.now() / 1000),
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyUnsubscribeToken(
  token: string,
): UnsubscribeTokenPayload | null {
  const key = unsubscribeHmacKey();
  if (!key || !token) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = createHmac("sha256", key).update(encoded).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<UnsubscribeTokenPayload>;
    if (
      typeof parsed.c !== "string" ||
      typeof parsed.e !== "string" ||
      !parsed.e.includes("@") ||
      (parsed.s !== "global" && parsed.s !== "client") ||
      typeof parsed.t !== "number"
    ) {
      return null;
    }
    // Tokens remain valid for 365 days so recipients can always unsubscribe reliably.
    const ageSec = Math.floor(Date.now() / 1000) - parsed.t;
    if (ageSec < -300 || ageSec > 365 * 24 * 3600) return null;
    return {
      c: parsed.c,
      e: parsed.e.toLowerCase(),
      m: typeof parsed.m === "string" ? parsed.m : "",
      s: parsed.s,
      t: parsed.t,
    };
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(token: string | null): string {
  if (!token) return "";
  const base = (
    process.env.MARVOZ_PUBLIC_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?/.test(base)) return "";
  return `${base}/api/gtm/engage/unsubscribe?t=${encodeURIComponent(token)}`;
}
