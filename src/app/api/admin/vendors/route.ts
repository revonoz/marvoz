import { z } from "zod";
import { checkRateLimit, isStaffAuthenticated } from "@/lib/auth";
import {
  customVendorSchema,
  deleteCustomVendor,
  getVendorsAdminSnapshot,
  resolveVendorDefinition,
  saveCustomVendor,
  saveWaterfallConfig,
  testVendorConnection,
  waterfallConfigSchema,
} from "@/lib/dataVendors";
import {
  storeVendorKey,
  validVendorId,
  validVendorSecret,
  vendorKeyStatus,
} from "@/lib/vault";
import { SearchError } from "@/lib/webSearch";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

const postSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("save_key"),
    vendorId: z.string().trim().min(2).max(48),
    apiKey: z.string().trim().min(8).max(512),
    testBeforeSave: z.boolean().optional(),
  }),
  z.strictObject({
    action: z.literal("test_key"),
    vendorId: z.string().trim().min(2).max(48),
    apiKey: z.string().trim().max(512).optional(),
  }),
  z.strictObject({
    action: z.literal("remove_key"),
    vendorId: z.string().trim().min(2).max(48),
  }),
  z.strictObject({
    action: z.literal("save_waterfall"),
    waterfall: waterfallConfigSchema,
  }),
  z.strictObject({
    action: z.literal("save_custom_vendor"),
    vendor: customVendorSchema,
    apiKey: z.string().trim().max(512).optional(),
  }),
  z.strictObject({
    action: z.literal("delete_custom_vendor"),
    vendorId: z.string().trim().min(2).max(48),
  }),
]);

export async function GET(req: Request) {
  if (!(await isStaffAuthenticated(req))) {
    return json({ error: "Admin or manager access required." }, 401);
  }
  return json(getVendorsAdminSnapshot());
}

export async function POST(req: Request) {
  if (!(await isStaffAuthenticated(req))) {
    return json({ error: "Admin or manager access required." }, 401);
  }
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return json({ error: "JSON required." }, 415);
  }

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Invalid data vendor request payload." }, 400);
  }
  const body = parsed.data;

  try {
    if (body.action === "save_key") {
      if (
        !validVendorId(body.vendorId) ||
        !resolveVendorDefinition(body.vendorId)
      ) {
        return json({ error: "Unknown vendor identifier." }, 400);
      }
      if (!validVendorSecret(body.apiKey)) {
        return json(
          { error: "Use a valid API key (8–512 non-space characters)." },
          400,
        );
      }
      if (body.testBeforeSave) {
        if (!checkRateLimit("vendor-key-" + body.vendorId, 15, 60000).allowed) {
          return json({ error: "Too many key tests. Retry shortly." }, 429);
        }
        await testVendorConnection(body.vendorId, body.apiKey);
      }
      storeVendorKey(body.vendorId, body.apiKey);
      const def = resolveVendorDefinition(body.vendorId);
      return json({
        ok: true,
        status: vendorKeyStatus(body.vendorId, def?.envVar),
        snapshot: getVendorsAdminSnapshot(),
      });
    }

    if (body.action === "test_key") {
      if (
        !validVendorId(body.vendorId) ||
        !resolveVendorDefinition(body.vendorId)
      ) {
        return json({ error: "Unknown vendor identifier." }, 400);
      }
      if (!checkRateLimit("vendor-key-" + body.vendorId, 15, 60000).allowed) {
        return json({ error: "Too many key tests. Retry shortly." }, 429);
      }
      const res = await testVendorConnection(body.vendorId, body.apiKey);
      return json(res);
    }

    if (body.action === "remove_key") {
      if (!validVendorId(body.vendorId)) {
        return json({ error: "Unknown vendor identifier." }, 400);
      }
      storeVendorKey(body.vendorId, null);
      const def = resolveVendorDefinition(body.vendorId);
      return json({
        ok: true,
        status: vendorKeyStatus(body.vendorId, def?.envVar),
        snapshot: getVendorsAdminSnapshot(),
      });
    }

    if (body.action === "save_waterfall") {
      saveWaterfallConfig(body.waterfall);
      return json({ ok: true, snapshot: getVendorsAdminSnapshot() });
    }

    if (body.action === "save_custom_vendor") {
      saveCustomVendor(body.vendor);
      if (body.apiKey && body.apiKey.trim()) {
        storeVendorKey(body.vendor.id, body.apiKey.trim());
      }
      return json({ ok: true, snapshot: getVendorsAdminSnapshot() });
    }

    // delete_custom_vendor
    deleteCustomVendor(body.vendorId);
    if (validVendorId(body.vendorId)) storeVendorKey(body.vendorId, null);
    return json({ ok: true, snapshot: getVendorsAdminSnapshot() });
  } catch (e) {
    return json(
      {
        error:
          e instanceof SearchError || e instanceof Error
            ? e.message
            : "Could not complete data vendor operation.",
      },
      400,
    );
  }
}
