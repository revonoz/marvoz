import assert from "node:assert/strict";
import {
  ADMIN_ONLY_SECTIONS,
  SECTION_KEYS,
  canAccessSection,
} from "../src/lib/gtm/model";
import type { RequestFn } from "./test-gtm-app";

export interface GrowthAppTestContext {
  request: RequestFn;
  admin: string;
  client: string;
  other: string;
  mgrACookie: string;
  mgrAId: string;
  mgrBCookie: string;
  mgrBId: string;
  alphaId: string;
}

export async function testGrowthApp({
  request,
  admin,
  client,
  other,
  mgrACookie,
  mgrAId,
  mgrBCookie,
  alphaId,
}: GrowthAppTestContext): Promise<void> {
  const gtmPost = (
    cookie: string,
    clientId: string,
    section: string,
    action: string,
    payload: unknown = {},
  ) =>
    request("/api/admin/gtm", cookie, {
      clientId,
      section,
      action,
      payload,
    });

  type HelpGuide = {
    id: string;
    title: string;
    summary: string;
    steps: string[];
    section?: string;
    page?: string;
    publicPath?: string;
    only?: "admin" | "manager";
  };

  const SHARED_STAFF_PAGES = [
    "overview",
    "prospects",
    "enquiries",
    "reports",
    "campaigns",
    "onboarding",
    "research",
    "invites",
    "vendors",
  ] as const;

  const ADMIN_ONLY_STAFF_PAGES = [
    "managers",
    "business",
    "limits",
    "ai",
  ] as const;

  const assertHelpGuides = async (
    cookie: string,
    role: "admin" | "manager",
    hasLabAccess: boolean,
  ): Promise<HelpGuide[]> => {
    const res = await request(`/api/admin/help?role=${role}`, cookie);
    assert.equal(res.status, 200);
    const cacheControl = res.headers.get("cache-control") ?? "";
    assert.match(cacheControl, /\bprivate\b/i);
    assert.match(cacheControl, /\bno-store\b/i);

    const body = (await res.json()) as { guides?: unknown };
    assert.ok(Array.isArray(body.guides) && body.guides.length > 0);
    const guides = body.guides as HelpGuide[];

    const ids = new Set<string>();
    for (const g of guides) {
      assert.ok(typeof g.id === "string" && g.id.trim().length > 0);
      assert.ok(!ids.has(g.id), `Duplicate help guide id: ${g.id}`);
      ids.add(g.id);
      assert.ok(typeof g.title === "string" && g.title.trim().length > 0);
      assert.ok(typeof g.summary === "string" && g.summary.trim().length > 0);
      assert.ok(
        Array.isArray(g.steps) &&
          g.steps.length > 0 &&
          g.steps.every((s) => typeof s === "string" && s.trim().length > 0),
      );
      if (g.section !== undefined) {
        assert.ok(
          (SECTION_KEYS as readonly string[]).includes(g.section),
          `Unknown help guide section: ${g.section}`,
        );
      }
      if (g.page !== undefined) {
        assert.ok(typeof g.page === "string" && g.page.trim().length > 0);
      }
      if (g.publicPath !== undefined) {
        assert.ok(
          typeof g.publicPath === "string" && g.publicPath.startsWith("/"),
        );
      }
      if (g.only !== undefined) {
        assert.ok(g.only === "admin" || g.only === "manager");
      }
    }

    assert.ok(
      guides.some(
        (g) => typeof g.publicPath === "string" && g.publicPath.startsWith("/"),
      ),
      "Help response must include client help guide(s) with publicPath",
    );

    const allowedSections = SECTION_KEYS.filter((k) =>
      canAccessSection(k, role, hasLabAccess),
    );
    for (const sec of allowedSections) {
      assert.ok(
        guides.some((g) => g.section === sec),
        `Missing help guide for allowed GTM section ${sec} (role=${role}, lab=${hasLabAccess})`,
      );
    }

    for (const page of SHARED_STAFF_PAGES) {
      assert.ok(
        guides.some((g) => g.page === page),
        `Missing help guide for shared staff page ${page}`,
      );
    }

    if (role === "admin") {
      assert.ok(guides.every((g) => g.only !== "manager"));
      for (const page of ADMIN_ONLY_STAFF_PAGES) {
        assert.ok(
          guides.some((g) => g.page === page),
          `Missing help guide for admin staff page ${page}`,
        );
      }
    } else {
      assert.ok(guides.every((g) => g.only !== "admin"));
      for (const adminSec of ADMIN_ONLY_SECTIONS) {
        assert.equal(
          guides.some((g) => g.section === adminSec),
          false,
          `Manager help must not expose admin-only section ${adminSec}`,
        );
      }
      for (const adminPage of ADMIN_ONLY_STAFF_PAGES) {
        assert.equal(
          guides.some((g) => g.page === adminPage),
          false,
          `Manager help must not expose admin-only page ${adminPage}`,
        );
      }
      if (!hasLabAccess) {
        for (const labSec of ["acquisition", "audits"] as const) {
          assert.equal(
            guides.some((g) => g.section === labSec),
            false,
            `Unassigned manager help must not expose Lab section ${labSec}`,
          );
        }
      }
    }

    return guides;
  };

  // 1. Lab provisioning is idempotent & appears once in admin GTM GET
  const labInitRes1 = await request("/api/admin/gtm", admin);
  assert.equal(labInitRes1.status, 200);
  const labInit1 = (await labInitRes1.json()) as {
    growthLabId: string | null;
    clients: Array<{ id: string; name: string }>;
  };
  assert.ok(labInit1.growthLabId, "Admin GTM GET must expose growthLabId");
  const labId = labInit1.growthLabId;
  assert.equal(
    labInit1.clients.filter((c) => c.id === labId).length,
    1,
    "Growth Lab must appear once in admin clients",
  );

  const labInitRes2 = await request("/api/admin/gtm", admin);
  assert.equal(labInitRes2.status, 200);
  const labInit2 = (await labInitRes2.json()) as {
    growthLabId: string | null;
    clients: Array<{ id: string }>;
  };
  assert.equal(labInit2.growthLabId, labId);
  assert.equal(labInit2.clients.filter((c) => c.id === labId).length, 1);

  // 2. Lab is private to staff & excludes non-staff, unassigned managers, and non-Lab workspaces
  for (const nonStaff of ["", client, other]) {
    assert.equal(
      (
        await request(
          `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
          nonStaff,
        )
      ).status,
      401,
    );
    assert.equal(
      (await request("/api/admin/gtm?section=founder", nonStaff)).status,
      401,
    );
    assert.equal(
      (await gtmPost(nonStaff, labId, "acquisition", "summary")).status,
      401,
    );
    for (const helpRole of ["admin", "manager"] as const) {
      assert.equal(
        (await request(`/api/admin/help?role=${helpRole}`, nonStaff)).status,
        401,
      );
    }
    assert.equal((await request("/api/admin/overview", nonStaff)).status, 401);
  }

  const adminOverviewRes = await request("/api/admin/overview", admin);
  assert.equal(adminOverviewRes.status, 200);
  const adminOverview = (await adminOverviewRes.json()) as {
    role: string;
    hasLabAccess: boolean;
    clients: Array<{ id: string }>;
    agency: { monthlyRetainerInr: number | null } | null;
  };
  assert.equal(adminOverview.role, "admin");
  assert.equal(adminOverview.hasLabAccess, true);
  assert.ok(adminOverview.agency !== null);
  assert.equal(typeof adminOverview.agency?.monthlyRetainerInr, "number");
  assert.equal(
    adminOverview.clients.some((c) => c.id === labId),
    false,
    "Overview clients list must keep Growth Lab separate from external clients",
  );

  await assertHelpGuides(admin, "admin", true);

  for (const unassignedMgr of [mgrACookie, mgrBCookie]) {
    const mgrOverviewRes = await request("/api/admin/overview", unassignedMgr);
    assert.equal(mgrOverviewRes.status, 200);
    const mgrOverview = (await mgrOverviewRes.json()) as {
      role: string;
      hasLabAccess: boolean;
      clients: Array<{ id: string }>;
      agency: unknown;
    };
    assert.equal(mgrOverview.role, "manager");
    assert.equal(mgrOverview.hasLabAccess, false);
    assert.equal(mgrOverview.agency, null);
    assert.equal(
      mgrOverview.clients.some((c) => c.id === labId),
      false,
    );
    const upgradeHelpRes = await request(
      "/api/admin/help?role=admin",
      unassignedMgr,
    );
    assert.ok(
      upgradeHelpRes.status === 401 || upgradeHelpRes.status === 403,
      `Manager must not upgrade help role via query (got ${upgradeHelpRes.status})`,
    );
    await assertHelpGuides(unassignedMgr, "manager", false);
    await assertHelpGuides(`${admin}; ${unassignedMgr}`, "manager", false);
    const mgrGetRes = await request("/api/admin/gtm", unassignedMgr);
    assert.equal(mgrGetRes.status, 200);
    const mgrGet = (await mgrGetRes.json()) as {
      growthLabId: string | null;
      clients: Array<{ id: string }>;
    };
    assert.equal(mgrGet.growthLabId, null);
    assert.equal(
      mgrGet.clients.some((c) => c.id === labId),
      false,
    );
    assert.equal(
      (
        await request(
          `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
          unassignedMgr,
        )
      ).status,
      403,
    );
    for (const sec of ["acquisition", "audits", "founder", "pricing"]) {
      assert.equal(
        (await request(`/api/admin/gtm?section=${sec}`, unassignedMgr)).status,
        403,
      );
      assert.equal(
        (await gtmPost(unassignedMgr, labId, sec, "summary")).status,
        403,
      );
    }
  }

  for (const agencySec of ["acquisition", "audits", "founder", "pricing"]) {
    assert.equal(
      (
        await request(
          `/api/admin/gtm?section=${agencySec}&clientId=${encodeURIComponent(alphaId)}`,
          admin,
        )
      ).status,
      403,
    );
    assert.equal(
      (await gtmPost(admin, alphaId, agencySec, "summary")).status,
      403,
    );
  }

  // 3. Lab has no assisted mode, portal invites, or onboarding
  const labDeliveryRes = await gtmPost(admin, labId, "delivery", "state");
  assert.equal(labDeliveryRes.status, 200);
  const labDelivery = (await labDeliveryRes.json()).result as {
    isGrowthLab: boolean;
    service: { mode: string; managerIds: string[] };
    invites: unknown[];
  };
  assert.equal(labDelivery.isGrowthLab, true);
  assert.equal(labDelivery.service.mode, "managed");
  assert.deepEqual(labDelivery.invites, []);

  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "set_service", {
        mode: "assisted",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "create_invite", {
        label: "Blocked Lab Invite",
        expiresInDays: 7,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "revoke_invite", {
        inviteId: "nonexistent",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/admin/onboarding", admin, {
        clientId: labId,
      })
    ).status,
    403,
  );
  const adminOnboardListRes = await request("/api/admin/onboarding", admin);
  assert.equal(adminOnboardListRes.status, 200);
  const adminOnboardList = (await adminOnboardListRes.json()) as {
    clients: Array<{ id: string }>;
  };
  assert.equal(
    adminOnboardList.clients.some((c) => c.id === labId),
    false,
  );

  // 4. Baseline Founder summary before pipeline changes (assumptions vs actuals)
  const baseFounderRes = await gtmPost(admin, labId, "founder", "summary", {});
  assert.equal(baseFounderRes.status, 200);
  const baseFounder = (await baseFounderRes.json()).result as {
    month: string;
    asOf: string;
    goals: {
      metrics: Array<{
        key: string;
        actual: number | null;
        status: string;
      }>;
    };
    finance: {
      mrrInr: number;
      payingClientCount: number;
      unitEconomics: {
        lifetimeSource: "measured" | "assumed";
      };
    };
    assumptions: { managedRetainerDefaultInr: number };
  };
  const metricActual = (
    rows: Array<{ key: string; actual: number | null }>,
    key: string,
  ) => rows.find((r) => r.key === key)?.actual ?? null;

  const baseMonth = baseFounder.month;
  const baseAsOf = baseFounder.asOf;
  const baseMrr = baseFounder.finance.mrrInr;
  const basePayingClients = baseFounder.finance.payingClientCount;
  const baseNewClients =
    metricActual(baseFounder.goals.metrics, "newPayingClients") ?? 0;
  const baseNewMrr =
    metricActual(baseFounder.goals.metrics, "newMonthlyRecurringInr") ?? 0;
  assert.equal(baseFounder.finance.unitEconomics.lifetimeSource, "assumed");

  const simPlanRes = await gtmPost(admin, labId, "founder", "simulate_plan", {
    deltaManagedClients: 2,
    deltaAssistedClients: 0,
    deltaManagers: 1,
  });
  assert.equal(simPlanRes.status, 200);
  const simPlan = (await simPlanRes.json()).result as {
    baseline: { mrrInr: number };
    projected: { mrrInr: number; incrementalMrrInr: number };
  };
  assert.equal(simPlan.baseline.mrrInr, baseMrr);
  assert.ok(simPlan.projected.incrementalMrrInr > 0);
  assert.equal(
    simPlan.projected.mrrInr,
    baseMrr + simPlan.projected.incrementalMrrInr,
  );

  // 5. Assign mgrA explicitly -> can access Acquisition/Audits & qualify offline prospect; Founder & Pricing stay blocked
  const assignRes = await gtmPost(admin, labId, "delivery", "set_service", {
    managerIds: [mgrAId],
  });
  assert.equal(assignRes.status, 200);
  const assignResult = (await assignRes.json()).result as {
    service: { mode: string; managerIds: string[] };
  };
  assert.equal(assignResult.service.mode, "managed");
  assert.deepEqual(assignResult.service.managerIds, [mgrAId]);

  // Unassigned mgrB remains blocked
  const mgrBGetRes = await request("/api/admin/gtm", mgrBCookie);
  assert.equal(mgrBGetRes.status, 200);
  const mgrBGet = (await mgrBGetRes.json()) as { growthLabId: string | null };
  assert.equal(mgrBGet.growthLabId, null);
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
        mgrBCookie,
      )
    ).status,
    403,
  );

  // Assigned mgrA sees Lab & allowed sections, still blocked from Founder & Pricing
  const mgrAGetAfterRes = await request("/api/admin/gtm", mgrACookie);
  assert.equal(mgrAGetAfterRes.status, 200);
  const mgrAGetAfter = (await mgrAGetAfterRes.json()) as {
    growthLabId: string | null;
    clients: Array<{ id: string }>;
  };
  assert.equal(mgrAGetAfter.growthLabId, labId);
  assert.ok(mgrAGetAfter.clients.some((c) => c.id === labId));

  assert.equal(
    (await request("/api/admin/gtm?section=acquisition", mgrACookie)).status,
    200,
  );
  assert.equal(
    (await request("/api/admin/gtm?section=audits", mgrACookie)).status,
    200,
  );
  for (const adminSec of ["founder", "pricing"]) {
    assert.equal(
      (await request(`/api/admin/gtm?section=${adminSec}`, mgrACookie)).status,
      403,
    );
    assert.equal(
      (await gtmPost(mgrACookie, labId, adminSec, "summary")).status,
      403,
    );
  }

  // Help API reflects Lab assignment for mgrA (including with both cookies) while mgrB stays filtered
  const mgrAUpgradeHelpRes = await request(
    "/api/admin/help?role=admin",
    mgrACookie,
  );
  assert.ok(
    mgrAUpgradeHelpRes.status === 401 || mgrAUpgradeHelpRes.status === 403,
  );
  await assertHelpGuides(mgrACookie, "manager", true);
  await assertHelpGuides(`${admin}; ${mgrACookie}`, "manager", true);
  await assertHelpGuides(mgrBCookie, "manager", false);
  await assertHelpGuides(`${admin}; ${mgrBCookie}`, "manager", false);

  // Overview API respects Lab assignment while keeping retainer MRR admin-only
  const mgrAOverviewRes = await request("/api/admin/overview", mgrACookie);
  assert.equal(mgrAOverviewRes.status, 200);
  const mgrAOverview = (await mgrAOverviewRes.json()) as {
    role: string;
    hasLabAccess: boolean;
    agency: { monthlyRetainerInr: number | null } | null;
  };
  assert.equal(mgrAOverview.role, "manager");
  assert.equal(mgrAOverview.hasLabAccess, true);
  assert.ok(mgrAOverview.agency !== null);
  assert.equal(mgrAOverview.agency?.monthlyRetainerInr, null);

  const mgrBOverviewRes = await request("/api/admin/overview", mgrBCookie);
  assert.equal(mgrBOverviewRes.status, 200);
  const mgrBOverview = (await mgrBOverviewRes.json()) as {
    role: string;
    hasLabAccess: boolean;
    agency: unknown;
  };
  assert.equal(mgrBOverview.role, "manager");
  assert.equal(mgrBOverview.hasLabAccess, false);
  assert.equal(mgrBOverview.agency, null);

  // Manager ingests offline audit report (example.com) and qualifies prospect
  const ingestRes = await gtmPost(mgrACookie, labId, "acquisition", "ingest", {
    sources: ["audit_report"],
    limit: 20,
  });
  assert.equal(ingestRes.status, 200);
  const ingestResult = (await ingestRes.json()).result as {
    totalProcessed: number;
  };
  assert.ok(ingestResult.totalProcessed >= 1);

  const manualRes = await gtmPost(
    mgrACookie,
    labId,
    "acquisition",
    "add_manual",
    {
      company: "Example Corp",
      website: "https://example.com",
      industry: "B2B Software",
      geography: "India",
      needSummary: "Inbound lead capture and outbound pipeline gaps.",
      buyerName: "Asha Rao",
      buyerRole: "VP Sales",
      buyerEmail: "asha@example.com",
      affordabilityStatus: "confirmed",
      confirmedBudgetInr: 180_000,
      urgencyStatus: "confirmed",
      confirmedTimeline: "immediate_30d",
      promoteToCampaign: false,
    },
  );
  assert.equal(manualRes.status, 200);
  const acqItem = (await manualRes.json()).result.item as { id: string };

  const qualifyRes = await gtmPost(
    mgrACookie,
    labId,
    "acquisition",
    "qualify",
    {
      id: acqItem.id,
      status: "qualified",
      decisionRationale:
        "Offline digital audit confirms funnel gaps and ₹1.8L/mo budget.",
      nextStep: "Prepare growth audit and schedule walkthrough",
      followUpDate: baseAsOf,
      createFollowUpTask: true,
    },
  );
  assert.equal(qualifyRes.status, 200);
  const qualifyResult = (await qualifyRes.json()).result as {
    item: { id: string; status: string };
    targetId: string;
  };
  assert.equal(qualifyResult.item.status, "qualified");
  assert.ok(qualifyResult.targetId);
  const labTargetId = qualifyResult.targetId;

  // 6. Revoking Lab assignment immediately blocks the same active manager session
  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "set_service", {
        managerIds: [],
      })
    ).status,
    200,
  );
  const mgrARevokedGetRes = await request("/api/admin/gtm", mgrACookie);
  assert.equal(mgrARevokedGetRes.status, 200);
  const mgrARevokedGet = (await mgrARevokedGetRes.json()) as {
    growthLabId: string | null;
    clients: Array<{ id: string }>;
  };
  assert.equal(mgrARevokedGet.growthLabId, null);
  assert.equal(
    mgrARevokedGet.clients.some((c) => c.id === labId),
    false,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
        mgrACookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await request("/api/admin/gtm?section=acquisition", mgrACookie)).status,
    403,
  );
  assert.equal(
    (await gtmPost(mgrACookie, labId, "acquisition", "summary")).status,
    403,
  );
  assert.equal(
    (await gtmPost(mgrACookie, labId, "audits", "summary")).status,
    403,
  );
  await assertHelpGuides(mgrACookie, "manager", false);
  await assertHelpGuides(`${admin}; ${mgrACookie}`, "manager", false);

  // 7. Acquisition -> Audit -> Pricing simulation/approval/commitments (offline evidence)
  const handoffAuditRes = await gtmPost(
    admin,
    labId,
    "acquisition",
    "handoff_audit",
    {
      id: acqItem.id,
      note: "Draft evidence-backed growth audit from offline report",
      createTask: true,
    },
  );
  assert.equal(handoffAuditRes.status, 200);

  const auditGenRes = await gtmPost(admin, labId, "audits", "generate", {
    targetId: labTargetId,
    suppliedEvidence: [
      {
        category: "conversion_funnel",
        title: "No direct demo booking flow",
        detail: "Primary landing journey lacks self-serve booking route.",
        source: "Offline Digital Audit",
        url: "https://example.com",
      },
    ],
    currency: "INR",
    internalNotes: "secret-lab-audit-internal-note",
  });
  assert.equal(auditGenRes.status, 200);
  const generatedAudit = (await auditGenRes.json()).result.item as {
    id: string;
    status: string;
    data: {
      text: string;
      financialScenario: {
        disclaimer: string;
        results: { isVerifiedLoss: boolean };
      };
    };
  };
  assert.equal(generatedAudit.status, "draft");
  assert.equal(
    generatedAudit.data.financialScenario.results.isVerifiedLoss,
    false,
  );
  assert.match(generatedAudit.data.text, /Illustrative planning estimate/i);
  assert.doesNotMatch(
    generatedAudit.data.text,
    /private-implementation-marker|admin-only-score-marker|secret-lab-audit-internal-note/,
  );

  const auditApproveRes = await gtmPost(admin, labId, "audits", "approve", {
    id: generatedAudit.id,
  });
  assert.equal(auditApproveRes.status, 200);
  assert.equal((await auditApproveRes.json()).result.item.status, "approved");

  assert.equal(
    (
      await gtmPost(admin, labId, "audits", "handoff_pricing", {
        id: generatedAudit.id,
        recommendedMode: "managed",
        notes: "Ready for Managed GTM commercial proposal",
      })
    ).status,
    200,
  );

  // Record a held Lab discovery meeting in current month for Founder KPI tracking
  const meetingRes = await gtmPost(admin, labId, "sales", "meeting_schedule", {
    targetId: labTargetId,
    title: "Example Corp Growth Audit Walkthrough",
    startAt: `${baseAsOf}T10:00:00.000Z`,
    durationMinutes: 30,
    attendees: [{ name: "Asha Rao", email: "asha@example.com" }],
    status: "held",
    provider: "ics",
    syncCalendar: false,
  });
  assert.equal(meetingRes.status, 200);

  // Pricing recommend + unviable simulation guard + viable approval + commitment acceptance
  const businessInput = {
    businessModel: "b2b_saas" as const,
    avgDealValueInr: 600_000,
    grossMarginPct: 72,
    revenueGoalInr: 12_000_000,
    salesCycleDays: 60,
    targetMarket: "India & APAC Mid-Market B2B",
    monthlyBudgetInr: 200_000,
    salesCapacity: "founder_led" as const,
    salesReadiness: "developing" as const,
    notes: "secret-pricing-business-note-marker",
  };

  const recommendRes = await gtmPost(admin, labId, "pricing", "recommend", {
    targetId: labTargetId,
    auditId: generatedAudit.id,
    business: businessInput,
    assignedManagerId: mgrAId,
  });
  assert.equal(recommendRes.status, 200);
  const rec = (await recommendRes.json()).result as {
    mode: "managed" | "assisted";
    channels: Array<{
      channel: string;
      role: "primary" | "secondary";
      cadence: string;
      monthlyVolume: string;
      owner: "marvoz" | "client" | "shared";
    }>;
    commercial: {
      setupFeeInr: number;
      monthlyInr: number;
      billingCadence: "monthly" | "quarterly";
      durationMonths: number;
      incentive: {
        enabled: boolean;
        type: string;
        amountInr: number;
        ratePct: number;
        trigger: string;
        capInr: number | null;
      };
    };
    scope: string[];
    deliverables: string[];
    exclusions: string[];
    marvozResponsibilities: string[];
    clientResponsibilities: string[];
    costs: {
      deliveryHoursPerMonth: number;
      hourlyCostInr: number;
      setupHours: number;
      aiEnrichmentCostInr: number;
      toolsCostInr: number;
      outreachCostInr: number;
      contentCostInr: number;
      otherCostInr: number;
      assignedManagerId: string;
      floorMarginPct: number;
      targetMarginPct: number;
    };
    simulation: { viable: boolean };
    proposalText: string;
  };
  assert.equal(rec.mode, "managed");
  assert.doesNotMatch(rec.proposalText, /hourlyCostInr|floorMarginPct/);

  // Simulate unviable below-floor pricing
  const unviableSimRes = await gtmPost(admin, labId, "pricing", "simulate", {
    targetId: labTargetId,
    auditId: generatedAudit.id,
    mode: "managed",
    commercial: { ...rec.commercial, monthlyInr: 15_000 },
    costs: { ...rec.costs, deliveryHoursPerMonth: 40, hourlyCostInr: 1_000 },
    business: businessInput,
  });
  assert.equal(unviableSimRes.status, 200);
  const unviableSim = (await unviableSimRes.json()).result as {
    viable: boolean;
    flags: Array<{ severity: string; code: string }>;
  };
  assert.equal(unviableSim.viable, false);
  assert.ok(
    unviableSim.flags.some(
      (f) =>
        f.severity === "blocker" &&
        (f.code === "negative_margin" || f.code === "below_floor_margin"),
    ),
  );

  const unviableSaveRes = await gtmPost(admin, labId, "pricing", "save", {
    targetId: labTargetId,
    auditId: generatedAudit.id,
    business: businessInput,
    mode: "managed",
    channels: rec.channels,
    commercial: { ...rec.commercial, monthlyInr: 15_000 },
    scope: rec.scope,
    deliverables: rec.deliverables,
    exclusions: rec.exclusions,
    marvozResponsibilities: rec.marvozResponsibilities,
    clientResponsibilities: rec.clientResponsibilities,
    costs: { ...rec.costs, deliveryHoursPerMonth: 40, hourlyCostInr: 1_000 },
    regenerateText: true,
  });
  assert.equal(unviableSaveRes.status, 200);
  const draftProposalId = (await unviableSaveRes.json()).result.proposal
    .id as string;

  // Unviable approval without override reason is rejected
  assert.equal(
    (
      await gtmPost(admin, labId, "pricing", "approve", {
        id: draftProposalId,
      })
    ).status,
    400,
  );

  // Save viable commitment terms and approve
  const viableCommercial = {
    ...rec.commercial,
    setupFeeInr: 50_000,
    monthlyInr: 180_000,
    durationMonths: 6,
    billingCadence: "monthly" as const,
  };
  const viableCosts = {
    ...rec.costs,
    deliveryHoursPerMonth: 24,
    hourlyCostInr: 1_000,
    aiEnrichmentCostInr: 5_000,
    toolsCostInr: 5_000,
    outreachCostInr: 5_000,
    contentCostInr: 5_000,
    otherCostInr: 0,
    floorMarginPct: 40,
    targetMarginPct: 55,
  };
  const viableSaveRes = await gtmPost(admin, labId, "pricing", "save", {
    id: draftProposalId,
    targetId: labTargetId,
    auditId: generatedAudit.id,
    business: businessInput,
    mode: "managed",
    channels: rec.channels,
    commercial: viableCommercial,
    scope: rec.scope,
    deliverables: rec.deliverables,
    exclusions: rec.exclusions,
    marvozResponsibilities: rec.marvozResponsibilities,
    clientResponsibilities: rec.clientResponsibilities,
    costs: viableCosts,
    regenerateText: true,
  });
  assert.equal(viableSaveRes.status, 200);
  const viableSave = (await viableSaveRes.json()).result as {
    proposal: { id: string; version: number; simulation: { viable: boolean } };
  };
  assert.equal(viableSave.proposal.simulation.viable, true);

  const approvePricingRes = await gtmPost(admin, labId, "pricing", "approve", {
    id: viableSave.proposal.id,
  });
  assert.equal(approvePricingRes.status, 200);
  const approvedPricing = (await approvePricingRes.json()).result.proposal as {
    id: string;
    status: string;
    version: number;
    monthlyInr: number;
  };
  assert.equal(approvedPricing.status, "approved");

  // Unaccepted approved pricing is pipeline only — MUST NOT count as actual MRR or paying client
  const preAcceptFounderRes = await gtmPost(
    admin,
    labId,
    "founder",
    "summary",
    {
      month: baseMonth,
    },
  );
  assert.equal(preAcceptFounderRes.status, 200);
  const preAcceptFounder = (await preAcceptFounderRes.json()).result as {
    finance: {
      mrrInr: number;
      newPipeline: { openPricingCount: number; openPricingMonthlyInr: number };
    };
    goals: { metrics: Array<{ key: string; actual: number | null }> };
  };
  assert.ok(preAcceptFounder.finance.newPipeline.openPricingCount >= 1);
  assert.ok(
    preAcceptFounder.finance.newPipeline.openPricingMonthlyInr >= 180_000,
  );
  assert.equal(preAcceptFounder.finance.mrrInr, baseMrr);
  assert.equal(
    metricActual(preAcceptFounder.goals.metrics, "newPayingClients"),
    baseNewClients,
  );
  assert.equal(
    metricActual(preAcceptFounder.goals.metrics, "newMonthlyRecurringInr"),
    baseNewMrr,
  );

  // Version mismatch on accept -> 409; valid accept -> creates converted client + active retainer (no charge)
  assert.equal(
    (
      await gtmPost(admin, labId, "pricing", "accept", {
        id: approvedPricing.id,
        expectedVersion: approvedPricing.version + 1,
      })
    ).status,
    409,
  );

  const acceptRes = await gtmPost(admin, labId, "pricing", "accept", {
    id: approvedPricing.id,
    expectedVersion: approvedPricing.version,
    acceptedByClient: "Asha Rao",
    acceptanceNote:
      "Signed 6-month Managed GTM commitment — secret-pricing-accept-marker",
    startDate: baseAsOf,
    assignedManagerIds: [mgrAId],
    createOnboarding: true,
    createRetainer: true,
  });
  assert.equal(acceptRes.status, 200);
  const acceptResult = (await acceptRes.json()).result as {
    charged: boolean;
    convertedClientId: string;
    retainerId: string;
    onboardingLinkId: string;
    proposal: {
      status: string;
      acceptanceHistory: Array<{ monthlyInr: number; mode: string }>;
    };
  };
  assert.equal(acceptResult.charged, false);
  assert.ok(acceptResult.convertedClientId);
  assert.ok(acceptResult.retainerId);
  assert.ok(acceptResult.onboardingLinkId);
  assert.equal(acceptResult.proposal.status, "accepted");
  assert.equal(acceptResult.proposal.acceptanceHistory.length, 1);
  assert.equal(acceptResult.proposal.acceptanceHistory[0].monthlyInr, 180_000);

  // Accepted proposal is immutable (re-accept or delete -> 409)
  assert.equal(
    (
      await gtmPost(admin, labId, "pricing", "accept", {
        id: approvedPricing.id,
        expectedVersion: approvedPricing.version,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "pricing", "delete", {
        id: approvedPricing.id,
      })
    ).status,
    409,
  );

  // 8. Founder goal actuals vs unverified assumptions reflect converted commitment
  const saveGoalsRes = await gtmPost(admin, labId, "founder", "save_goals", {
    scope: "month",
    month: baseMonth,
    goals: {
      qualifiedProspects: 2,
      audits: 1,
      heldMeetings: 1,
      proposals: 1,
      newPayingClients: 1,
      avgRetainerInr: 180_000,
      newMonthlyRecurringInr: 180_000,
    },
  });
  assert.equal(saveGoalsRes.status, 200);
  const postFounder = (await saveGoalsRes.json()).result as {
    goals: {
      isMonthOverride: boolean;
      metrics: Array<{ key: string; actual: number | null; status: string }>;
    };
    finance: { mrrInr: number; payingClientCount: number };
  };
  assert.equal(postFounder.goals.isMonthOverride, true);
  assert.ok(
    (metricActual(postFounder.goals.metrics, "qualifiedProspects") ?? 0) >= 1,
  );
  assert.ok((metricActual(postFounder.goals.metrics, "audits") ?? 0) >= 1);
  assert.ok(
    (metricActual(postFounder.goals.metrics, "heldMeetings") ?? 0) >= 1,
  );
  assert.ok((metricActual(postFounder.goals.metrics, "proposals") ?? 0) >= 1);
  assert.equal(
    metricActual(postFounder.goals.metrics, "newPayingClients"),
    baseNewClients + 1,
  );
  assert.equal(
    metricActual(postFounder.goals.metrics, "newMonthlyRecurringInr"),
    baseNewMrr + 180_000,
  );
  assert.ok(metricActual(postFounder.goals.metrics, "avgRetainerInr") !== null);
  assert.equal(postFounder.finance.mrrInr, baseMrr + 180_000);
  assert.ok(postFounder.finance.payingClientCount >= basePayingClients + 1);

  assert.equal(
    (
      await gtmPost(admin, labId, "founder", "reset_goals", {
        scope: "month",
        month: baseMonth,
      })
    ).status,
    200,
  );

  // 9. No manager data leaks in GTM GET for Lab or converted client
  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "set_service", {
        managerIds: [mgrAId],
      })
    ).status,
    200,
  );

  const mgrALabGtmRes = await request(
    `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
    mgrACookie,
  );
  assert.equal(mgrALabGtmRes.status, 200);
  const mgrALabText = await mgrALabGtmRes.text();
  const mgrALabGtm = JSON.parse(mgrALabText) as {
    context: {
      campaign: {
        fee: number | null;
        terms: string;
        cap: number | null;
        advance: number;
        expenses: number;
        targets: Array<{ feeStatus: string; paymentNote: string }>;
      };
    };
    items: Array<{ kind: string }>;
  };
  assert.equal(mgrALabGtm.context.campaign.fee, null);
  assert.equal(mgrALabGtm.context.campaign.terms, "");
  assert.equal(mgrALabGtm.context.campaign.cap, null);
  assert.equal(mgrALabGtm.context.campaign.advance, 0);
  assert.equal(mgrALabGtm.context.campaign.expenses, 0);
  for (const t of mgrALabGtm.context.campaign.targets) {
    assert.equal(t.feeStatus, "Unearned");
    assert.equal(t.paymentNote, "");
  }
  assert.equal(
    mgrALabGtm.items.some((i) =>
      [
        "pricing",
        "retainer",
        "invoice",
        "expense",
        "payment",
        "billing",
        "founder_checkin",
      ].includes(i.kind),
    ),
    false,
  );
  assert.doesNotMatch(
    mgrALabText,
    /secret-pricing-business-note-marker|secret-pricing-accept-marker|secret-alpha-|private-implementation-marker|admin-only-score-marker/,
  );

  const mgrAConvertedGtmRes = await request(
    `/api/admin/gtm?clientId=${encodeURIComponent(acceptResult.convertedClientId)}`,
    mgrACookie,
  );
  assert.equal(mgrAConvertedGtmRes.status, 200);
  const mgrAConvertedText = await mgrAConvertedGtmRes.text();
  const mgrAConvertedGtm = JSON.parse(mgrAConvertedText) as {
    items: Array<{ kind: string }>;
  };
  assert.equal(
    mgrAConvertedGtm.items.some((i) =>
      ["retainer", "invoice", "expense", "payment", "billing"].includes(i.kind),
    ),
    false,
  );
  assert.doesNotMatch(
    mgrAConvertedText,
    /secret-pricing-accept-marker|secret-pricing-business-note-marker/,
  );

  // Cleanly revoke Lab assignment before test-gtm-app.ts revokes manager codes
  assert.equal(
    (
      await gtmPost(admin, labId, "delivery", "set_service", {
        managerIds: [],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(labId)}`,
        mgrACookie,
      )
    ).status,
    403,
  );
}
