import { getManagerSession, isAdminAuthenticated } from "@/lib/auth";
import { canAccess } from "@/lib/gtm/access";
import { growthLabId, isGrowthLab } from "@/lib/gtm/lab";
import { getGuidesForStaff } from "@/lib/help/catalog";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(req: Request) {
  try {
    const role = new URL(req.url).searchParams.get("role")?.trim() || "";

    if (role === "admin") {
      if (!(await isAdminAuthenticated(req))) {
        return json({ error: "Admin access required." }, 401);
      }
      const guides = getGuidesForStaff("admin", true);
      return json({ guides });
    }

    if (role === "manager") {
      const manager = await getManagerSession(req);
      if (!manager.authenticated) {
        return json({ error: "Manager access required." }, 401);
      }
      const labId = growthLabId();
      const hasLabAccess =
        isGrowthLab(labId) && canAccess(labId, manager.managerId);
      const guides = getGuidesForStaff("manager", hasLabAccess);
      return json({ guides });
    }

    const isAdmin = await isAdminAuthenticated(req);
    const manager = isAdmin ? null : await getManagerSession(req);
    if (!isAdmin && !manager?.authenticated) {
      return json({ error: "Staff access required." }, 401);
    }

    return json({ error: "Specify role=admin or role=manager." }, 400);
  } catch {
    return json({ error: "Could not load Knowledge Base guides." }, 500);
  }
}
