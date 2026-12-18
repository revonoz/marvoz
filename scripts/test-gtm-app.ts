import assert from "node:assert/strict";
import { testGrowthApp } from "./test-growth-app";

export type RequestFn = (
  path: string,
  cookie?: string,
  data?: object,
  method?: string,
) => Promise<Response>;

export interface GtmAppTestContext {
  request: RequestFn;
  admin: string;
  client: string;
  other: string;
}

export async function testGtmApp({
  request,
  admin,
  client,
  other,
}: GtmAppTestContext): Promise<void> {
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

  // 1. Create two isolated dynamic clients (no pre-existing gtm:service setting)
  const alphaCreateRes = await request("/api/admin/campaigns", admin, {
    action: "create_client",
    name: "Alpha GTM Test",
    website: "https://alpha-gtm.example",
  });
  assert.equal(alphaCreateRes.status, 201);
  const alphaClient = (await alphaCreateRes.json()).client as { id: string };
  const alphaId = alphaClient.id;

  const betaCreateRes = await request("/api/admin/campaigns", admin, {
    action: "create_client",
    name: "Beta GTM Test",
    website: "https://beta-gtm.example",
  });
  assert.equal(betaCreateRes.status, 201);
  const betaClient = (await betaCreateRes.json()).client as { id: string };
  const betaId = betaClient.id;

  // Seed isolated onboarding links & research tables for per-client manager assignment tests
  const alphaOnboardRes = await request("/api/admin/onboarding", admin, {
    clientId: alphaId,
  });
  assert.equal(alphaOnboardRes.status, 201);
  const alphaOnboardLink = (await alphaOnboardRes.json()).link as {
    id: string;
  };

  const betaOnboardRes = await request("/api/admin/onboarding", admin, {
    clientId: betaId,
  });
  assert.equal(betaOnboardRes.status, 201);
  const betaOnboardLink = (await betaOnboardRes.json()).link as {
    id: string;
  };

  const alphaTableRes = await request("/api/admin/research", admin, {
    name: "Alpha Research Batch",
    clientId: alphaId,
    useClientPreset: false,
    seedSource: "none",
    rowsText: "Company,Website\nAlpha Prospect,https://alpha-prospect.example",
  });
  assert.equal(alphaTableRes.status, 201);
  const alphaTable = (await alphaTableRes.json()).table as {
    id: string;
    rows: Array<{ id: string }>;
  };

  const betaTableRes = await request("/api/admin/research", admin, {
    name: "Beta Research Batch",
    clientId: betaId,
    useClientPreset: false,
    seedSource: "none",
    rowsText: "Company,Website\nBeta Prospect,https://beta-prospect.example",
  });
  assert.equal(betaTableRes.status, 201);
  const betaTable = (await betaTableRes.json()).table as {
    id: string;
    rows: Array<{ id: string }>;
  };

  // Create two isolated managers
  const mgrACreateRes = await request("/api/admin/managers", admin, {
    label: "GTM Lead Alpha",
    maxUses: 5,
    expiresInDays: 30,
  });
  assert.equal(mgrACreateRes.status, 201);
  const mgrACreated = (await mgrACreateRes.json()) as {
    manager: { id: string; label: string };
    code: string;
  };

  const mgrBCreateRes = await request("/api/admin/managers", admin, {
    label: "GTM Lead Beta",
    maxUses: 5,
    expiresInDays: 30,
  });
  assert.equal(mgrBCreateRes.status, 201);
  const mgrBCreated = (await mgrBCreateRes.json()) as {
    manager: { id: string; label: string };
    code: string;
  };

  const mgrALoginRes = await request("/api/manager/auth", "", {
    code: mgrACreated.code,
  });
  assert.equal(mgrALoginRes.status, 200);
  const mgrACookie = mgrALoginRes.headers.get("set-cookie")!.split(";")[0];

  const mgrBLoginRes = await request("/api/manager/auth", "", {
    code: mgrBCreated.code,
  });
  assert.equal(mgrBLoginRes.status, 200);
  const mgrBCookie = mgrBLoginRes.headers.get("set-cookie")!.split(";")[0];

  // 2. Unauthenticated & non-staff GTM / Portal rejection
  for (const nonStaffCookie of ["", client, other]) {
    assert.equal(
      (await request("/api/admin/gtm", nonStaffCookie)).status,
      401,
    );
    assert.equal(
      (
        await request(
          `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
          nonStaffCookie,
        )
      ).status,
      401,
    );
    assert.equal(
      (await gtmPost(nonStaffCookie, alphaId, "delivery", "state")).status,
      401,
    );
  }

  for (const nonPortalCookie of ["", client, other, admin, mgrACookie]) {
    assert.equal((await request("/api/portal", nonPortalCookie)).status, 401);
    assert.equal(
      (
        await request("/api/portal", nonPortalCookie, {
          action: "decide_approval",
          approvalId: "missing",
          decision: "approved",
          reason: "",
        })
      ).status,
      401,
    );
    const sessionCheck = await request("/api/portal/session", nonPortalCookie);
    assert.equal(sessionCheck.status, 200);
    assert.equal((await sessionCheck.json()).authenticated, false);
  }

  // 3. Admin service mode is managed by default & rejects self-service
  const defaultGtmRes = await request(
    `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
    admin,
  );
  assert.equal(defaultGtmRes.status, 200);
  const defaultGtm = (await defaultGtmRes.json()) as {
    context: {
      role: string;
      service: { mode: string; managerIds: string[] };
    };
  };
  assert.equal(defaultGtm.context.role, "admin");
  assert.equal(defaultGtm.context.service.mode, "managed");
  assert.deepEqual(defaultGtm.context.service.managerIds, []);

  const defaultStateRes = await gtmPost(admin, alphaId, "delivery", "state");
  assert.equal(defaultStateRes.status, 200);
  const defaultState = (await defaultStateRes.json()).result as {
    service: { mode: string; managerIds: string[] };
    portalPath: string;
  };
  assert.equal(defaultState.service.mode, "managed");
  assert.deepEqual(defaultState.service.managerIds, []);
  assert.equal(defaultState.portalPath, "/portal");

  for (const invalidPayload of [
    { mode: "self_service" },
    { mode: "self-service" },
    {},
    { mode: "managed", selfService: true },
  ]) {
    assert.equal(
      (
        await gtmPost(
          admin,
          alphaId,
          "delivery",
          "set_service",
          invalidPayload,
        )
      ).status,
      400,
    );
  }
  assert.equal(
    (
      await gtmPost(mgrACookie, alphaId, "delivery", "set_service", {
        mode: "assisted",
      })
    ).status,
    403,
  );

  // When managerIds is empty, all active managers can access the client
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
        mgrBCookie,
      )
    ).status,
    200,
  );

  // 4. Per-client manager assignment across existing staff APIs + GTM GET/POST
  const assignAlphaRes = await gtmPost(
    admin,
    alphaId,
    "delivery",
    "set_service",
    { managerIds: [mgrACreated.manager.id] },
  );
  assert.equal(assignAlphaRes.status, 200);

  const assignBetaRes = await gtmPost(
    admin,
    betaId,
    "delivery",
    "set_service",
    { managerIds: [mgrBCreated.manager.id] },
  );
  assert.equal(assignBetaRes.status, 200);

  // GTM pages render cleanly for admin and manager
  for (const [pageUrl, cookie] of [
    [`/admin/gtm?section=delivery&clientId=${alphaId}`, admin],
    [`/manager/gtm?section=delivery&clientId=${alphaId}`, mgrACookie],
  ] as const) {
    const pageRes = await request(pageUrl, cookie);
    assert.equal(pageRes.status, 200, pageUrl);
    const pageHtml = await pageRes.text();
    assert.doesNotMatch(pageHtml, /NEXT_HTTP_ERROR_FALLBACK/);
  }

  // GTM GET/POST scoping for mgrA (allowed alpha, denied beta) and mgrB (allowed beta, denied alpha)
  const mgrAGtmListRes = await request("/api/admin/gtm", mgrACookie);
  assert.equal(mgrAGtmListRes.status, 200);
  const mgrAGtmList = (await mgrAGtmListRes.json()) as {
    clients: Array<{ id: string }>;
  };
  assert.ok(mgrAGtmList.clients.some((c) => c.id === alphaId));
  assert.equal(
    mgrAGtmList.clients.some((c) => c.id === betaId),
    false,
  );

  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(betaId)}`,
        mgrACookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await gtmPost(mgrACookie, betaId, "delivery", "state")).status,
    403,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
        mgrBCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await gtmPost(mgrBCookie, alphaId, "delivery", "state")).status,
    403,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(betaId)}`,
        mgrBCookie,
      )
    ).status,
    200,
  );

  const mgrAAlphaStateRes = await gtmPost(
    mgrACookie,
    alphaId,
    "delivery",
    "state",
  );
  assert.equal(mgrAAlphaStateRes.status, 200);
  const mgrAAlphaState = (await mgrAAlphaStateRes.json()).result as {
    managers: unknown[];
    assignedManagers: Array<{ id: string }>;
  };
  assert.deepEqual(mgrAAlphaState.managers, []);
  assert.ok(
    mgrAAlphaState.assignedManagers.some(
      (m) => m.id === mgrACreated.manager.id,
    ),
  );

  // Existing staff API: /api/admin/campaigns
  const mgrACampaignsRes = await request("/api/admin/campaigns", mgrACookie);
  assert.equal(mgrACampaignsRes.status, 200);
  const mgrACampaigns = (await mgrACampaignsRes.json()) as {
    portfolio: Record<string, { id?: string; offer?: string }>;
    revisions: Record<string, number>;
    clients: Array<{ id: string }>;
  };
  assert.ok(alphaId in mgrACampaigns.portfolio);
  assert.equal(betaId in mgrACampaigns.portfolio, false);
  assert.ok(mgrACampaigns.clients.some((c) => c.id === alphaId));
  assert.equal(
    mgrACampaigns.clients.some((c) => c.id === betaId),
    false,
  );

  const adminCampaigns = (await (
    await request("/api/admin/campaigns", admin)
  ).json()) as {
    portfolio: Record<string, Record<string, unknown>>;
    revisions: Record<string, number>;
  };
  assert.equal(
    (
      await request("/api/admin/campaigns", mgrACookie, {
        revision: adminCampaigns.revisions[betaId],
        value: adminCampaigns.portfolio[betaId],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/admin/campaigns", mgrACookie, {
        action: "resolve_intake",
        clientId: betaId,
        decision: "apply",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/admin/campaigns", mgrBCookie, {
        revision: mgrACampaigns.revisions[alphaId],
        value: mgrACampaigns.portfolio[alphaId],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/admin/campaigns", mgrACookie, {
        revision: mgrACampaigns.revisions[alphaId],
        value: {
          ...mgrACampaigns.portfolio[alphaId],
          offer: "Industrial vibration analytics",
        },
      })
    ).status,
    200,
  );

  // Existing staff API: /api/admin/onboarding
  const mgrAOnboardingRes = await request("/api/admin/onboarding", mgrACookie);
  assert.equal(mgrAOnboardingRes.status, 200);
  const mgrAOnboarding = (await mgrAOnboardingRes.json()) as {
    links: Array<{ id: string }>;
    clients: Array<{ id: string }>;
  };
  assert.ok(mgrAOnboarding.links.some((l) => l.id === alphaOnboardLink.id));
  assert.equal(
    mgrAOnboarding.links.some((l) => l.id === betaOnboardLink.id),
    false,
  );
  assert.ok(mgrAOnboarding.clients.some((c) => c.id === alphaId));
  assert.equal(
    mgrAOnboarding.clients.some((c) => c.id === betaId),
    false,
  );
  assert.equal(
    (
      await request("/api/admin/onboarding", mgrACookie, {
        clientId: betaId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/admin/onboarding",
        mgrACookie,
        { id: betaOnboardLink.id, revoked: true },
        "PATCH",
      )
    ).status,
    403,
  );
  const mgrACreateLinkRes = await request("/api/admin/onboarding", mgrACookie, {
    clientId: alphaId,
  });
  assert.equal(mgrACreateLinkRes.status, 201);
  const mgrACreatedLinkId = (await mgrACreateLinkRes.json()).link.id as string;
  assert.equal(
    (
      await request(
        "/api/admin/onboarding",
        mgrACookie,
        { id: mgrACreatedLinkId, revoked: true },
        "PATCH",
      )
    ).status,
    200,
  );

  // Existing staff API: /api/admin/research and /api/admin/research/[id]
  const mgrAResearchRes = await request("/api/admin/research", mgrACookie);
  assert.equal(mgrAResearchRes.status, 200);
  const mgrAResearch = (await mgrAResearchRes.json()) as {
    tables: Array<{ id: string }>;
    clients: Array<{ id: string }>;
  };
  assert.ok(mgrAResearch.tables.some((t) => t.id === alphaTable.id));
  assert.equal(
    mgrAResearch.tables.some((t) => t.id === betaTable.id),
    false,
  );
  assert.ok(mgrAResearch.clients.some((c) => c.id === alphaId));
  assert.equal(
    mgrAResearch.clients.some((c) => c.id === betaId),
    false,
  );

  assert.equal(
    (await request(`/api/admin/research/${betaTable.id}`, mgrACookie)).status,
    403,
  );
  assert.equal(
    (
      await request(`/api/admin/research/${betaTable.id}`, mgrACookie, {
        action: "promote_to_campaign",
        clientId: betaId,
        rowIds: [betaTable.rows[0].id],
      })
    ).status,
    403,
  );
  assert.equal(
    (await request(`/api/admin/research/${alphaTable.id}`, mgrBCookie)).status,
    403,
  );
  assert.equal(
    (await request(`/api/admin/research/${alphaTable.id}`, mgrACookie)).status,
    200,
  );
  assert.equal(
    (
      await request(`/api/admin/research/${alphaTable.id}`, mgrACookie, {
        action: "promote_to_campaign",
        clientId: alphaId,
        rowIds: [alphaTable.rows[0].id],
      })
    ).status,
    200,
  );

  // 5. Seed private financial data + draft/staff items on alphaId; verify hidden from manager & client
  const freshCampaigns = (await (
    await request("/api/admin/campaigns", admin)
  ).json()) as {
    portfolio: Record<string, Record<string, unknown>>;
    revisions: Record<string, number>;
  };
  assert.equal(
    (
      await request("/api/admin/campaigns", admin, {
        revision: freshCampaigns.revisions[alphaId],
        value: {
          ...freshCampaigns.portfolio[alphaId],
          fee: 254321,
          terms: "secret-alpha-terms-marker",
          cap: 950000,
          advance: 45678,
          expenses: 12345,
        },
      })
    ).status,
    200,
  );

  assert.equal(
    (
      await gtmPost(admin, alphaId, "revenue", "save_retainer", {
        title: "secret-alpha-retainer-marker",
        cadence: "monthly",
        amount: 88776,
        currency: "INR",
        startDate: "2026-12-01",
        renewalDate: "2027-01-01",
        notes: "private-retainer-marker",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await gtmPost(admin, alphaId, "revenue", "save_invoice", {
        title: "secret-alpha-invoice-marker",
        lineItems: [
          { description: "GTM Retainer", quantity: 1, unitPrice: 88776 },
        ],
        notes: "private-invoice-marker",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await gtmPost(admin, alphaId, "revenue", "save_expense", {
        title: "secret-alpha-expense-marker",
        category: "tool",
        date: "2026-12-10",
        amount: 11223,
        vendor: "SecretVendor",
        notes: "private-expense-marker",
      })
    ).status,
    200,
  );

  const mgrAGtmAlphaRes = await request(
    `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
    mgrACookie,
  );
  assert.equal(mgrAGtmAlphaRes.status, 200);
  const mgrAGtmAlphaText = await mgrAGtmAlphaRes.text();
  const mgrAGtmAlpha = JSON.parse(mgrAGtmAlphaText) as {
    context: {
      campaign: {
        fee: number | null;
        terms: string;
        cap: number | null;
        advance: number;
        expenses: number;
      };
    };
    items: Array<{ kind: string }>;
  };
  assert.equal(mgrAGtmAlpha.context.campaign.fee, null);
  assert.equal(mgrAGtmAlpha.context.campaign.terms, "");
  assert.equal(mgrAGtmAlpha.context.campaign.cap, null);
  assert.equal(mgrAGtmAlpha.context.campaign.advance, 0);
  assert.equal(mgrAGtmAlpha.context.campaign.expenses, 0);
  assert.equal(
    mgrAGtmAlpha.items.some((i) =>
      ["invoice", "retainer", "expense", "payment", "billing"].includes(i.kind),
    ),
    false,
  );
  assert.doesNotMatch(
    mgrAGtmAlphaText,
    /secret-alpha-(terms|retainer|invoice|expense)-marker|private-(retainer|invoice|expense)-marker/,
  );

  const mgrARevenueSummaryRes = await gtmPost(
    mgrACookie,
    alphaId,
    "revenue",
    "summary",
    {},
  );
  assert.equal(mgrARevenueSummaryRes.status, 200);
  const mgrARevenueSummary = (await mgrARevenueSummaryRes.json()).result as {
    role: string;
    profitability: unknown;
    usageSummary: unknown;
    gatewayStatus: unknown;
  };
  assert.equal(mgrARevenueSummary.role, "manager");
  assert.equal(mgrARevenueSummary.profitability, null);
  assert.equal(mgrARevenueSummary.usageSummary, null);
  assert.equal(mgrARevenueSummary.gatewayStatus, null);
  assert.equal(
    (
      await gtmPost(mgrACookie, alphaId, "revenue", "save_invoice", {
        title: "Blocked Manager Invoice",
        lineItems: [{ description: "Fee", quantity: 1, unitPrice: 1000 }],
      })
    ).status,
    403,
  );

  // Publish one report, keep one draft report, and create a staff-only task
  assert.equal(
    (
      await gtmPost(admin, alphaId, "delivery", "publish_report", {
        title: "Draft Alpha Report",
        text: "secret-draft-report-marker",
        status: "draft",
      })
    ).status,
    200,
  );
  const alphaPubReportRes = await gtmPost(
    admin,
    alphaId,
    "delivery",
    "publish_report",
    {
      title: "Monthly Alpha Report",
      text: "Safe client summary for Alpha.",
      status: "published",
    },
  );
  assert.equal(alphaPubReportRes.status, 200);
  const alphaReport = (await alphaPubReportRes.json()).result.item as {
    id: string;
  };

  const alphaStaffTaskRes = await gtmPost(
    admin,
    alphaId,
    "delivery",
    "create_task",
    {
      title: "Internal Alpha Staff Prep",
      owner: "staff",
      note: "secret-staff-task-marker",
    },
  );
  assert.equal(alphaStaffTaskRes.status, 200);
  const alphaStaffTask = (await alphaStaffTaskRes.json()).result.item as {
    id: string;
  };

  // 6. Client invite exchange & forbid staff calls and private financial data
  const alphaInviteRes = await gtmPost(
    mgrACookie,
    alphaId,
    "delivery",
    "create_invite",
    {
      label: "Alpha Executive",
      contactEmail: "exec@alpha-gtm.example",
      expiresInDays: 7,
      maxUses: 3,
    },
  );
  assert.equal(alphaInviteRes.status, 200);
  const alphaInviteResult = (await alphaInviteRes.json()).result as {
    invite: { id: string; status: string };
    code: string;
    portalPath: string;
  };
  assert.match(
    alphaInviteResult.code,
    /^PRT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/,
  );
  assert.equal(alphaInviteResult.invite.status, "active");
  assert.equal(alphaInviteResult.portalPath, "/portal");

  const betaInviteRes = await gtmPost(
    admin,
    betaId,
    "delivery",
    "create_invite",
    {
      label: "Beta Executive",
      expiresInDays: 7,
      maxUses: 2,
    },
  );
  assert.equal(betaInviteRes.status, 200);
  const betaInviteResult = (await betaInviteRes.json()).result as {
    invite: { id: string };
    code: string;
  };

  // Reject bogus and cross-type codes on portal login
  assert.equal(
    (
      await request("/api/portal/session", "", {
        code: "PRT-AAAA-BBBB-CCCC-DDDD",
      })
    ).status,
    401,
  );
  assert.equal(
    (await request("/api/portal/session", "", { code: mgrACreated.code }))
      .status,
    401,
  );
  // Reject portal invite code on admin/manager/legacy auth endpoints
  for (const authPath of ["/api/admin/auth", "/api/manager/auth", "/api/auth"]) {
    assert.equal(
      (await request(authPath, "", { code: alphaInviteResult.code })).status,
      401,
    );
  }

  // Exchange valid client portal invites
  const alphaLoginRes = await request("/api/portal/session", "", {
    code: alphaInviteResult.code,
  });
  assert.equal(alphaLoginRes.status, 200);
  const alphaPortalCookie = alphaLoginRes.headers
    .get("set-cookie")!
    .split(";")[0];
  const alphaLoginBody = (await alphaLoginRes.json()) as {
    authenticated: boolean;
    portal: {
      client: { mode: string };
      capabilities: {
        canDecideApprovals: boolean;
        canWorkTasks: boolean;
        canShareOutcomes: boolean;
      };
    };
  };
  assert.equal(alphaLoginBody.authenticated, true);
  assert.equal(alphaLoginBody.portal.client.mode, "managed");
  assert.equal(alphaLoginBody.portal.capabilities.canDecideApprovals, true);
  assert.equal(alphaLoginBody.portal.capabilities.canWorkTasks, false);
  assert.equal(alphaLoginBody.portal.capabilities.canShareOutcomes, false);

  const betaLoginRes = await request("/api/portal/session", "", {
    code: betaInviteResult.code,
  });
  assert.equal(betaLoginRes.status, 200);
  const betaPortalCookie = betaLoginRes.headers
    .get("set-cookie")!
    .split(";")[0];

  // /portal page renders for authenticated client
  const portalPageRes = await request("/portal", alphaPortalCookie);
  assert.equal(portalPageRes.status, 200);
  assert.doesNotMatch(await portalPageRes.text(), /NEXT_HTTP_ERROR_FALLBACK/);

  // Client portal session is strictly forbidden from staff APIs
  for (const [staffUrl, data] of [
    ["/api/admin/gtm", undefined],
    [`/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`, undefined],
    ["/api/admin/campaigns", undefined],
    ["/api/admin/campaigns", { action: "create_client", name: "Blocked" }],
    ["/api/admin/onboarding", undefined],
    ["/api/admin/research", undefined],
    ["/api/admin/prospects", undefined],
    ["/api/admin/invites", undefined],
    ["/api/admin/managers", undefined],
    ["/api/admin/ai-config", undefined],
    ["/api/admin/vendors", undefined],
    ["/api/leads", undefined],
  ] as const) {
    assert.equal(
      (await request(staffUrl, alphaPortalCookie, data)).status,
      401,
      staffUrl,
    );
  }
  assert.equal(
    (await gtmPost(alphaPortalCookie, alphaId, "delivery", "state")).status,
    401,
  );

  // Client projection omits private financial data, draft reports, and staff tasks
  const alphaPortalRes = await request("/api/portal", alphaPortalCookie);
  assert.equal(alphaPortalRes.status, 200);
  const alphaPortalText = await alphaPortalRes.text();
  const alphaPortalData = JSON.parse(alphaPortalText) as {
    reports: Array<{ id: string; title: string }>;
    tasks: Array<{ id: string }>;
  };
  assert.equal(alphaPortalData.reports.length, 1);
  assert.equal(alphaPortalData.reports[0].id, alphaReport.id);
  assert.doesNotMatch(
    alphaPortalText,
    /secret-alpha-(terms|retainer|invoice|expense)-marker|private-(retainer|invoice|expense)-marker|secret-draft-report-marker|secret-staff-task-marker|254321|88776|11223|45678|12345|950000/,
  );

  // Client portal rejects self-service / staff-only actions
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "set_service",
        mode: "assisted",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "create_invite",
        label: "Self Invite",
      })
    ).status,
    400,
  );

  // 7. Allow explicit decisions (approvals + report feedback in managed mode)
  const approvalCopyRes = await gtmPost(
    admin,
    alphaId,
    "delivery",
    "create_approval",
    {
      title: "Approve Alpha Messaging",
      category: "campaign_copy",
      assetKind: "campaign_template",
      copy: "Precision vibration outreach copy",
      note: "Please approve outbound copy",
    },
  );
  assert.equal(approvalCopyRes.status, 200);
  const approvalCopy = (await approvalCopyRes.json()).result.item as {
    id: string;
  };

  const approvalAudienceRes = await gtmPost(
    mgrACookie,
    alphaId,
    "delivery",
    "create_approval",
    {
      title: "Approve Alpha Audience",
      category: "audience",
      copy: "Plant Heads and Maintenance Directors",
      note: "Confirm buyer persona scope",
    },
  );
  assert.equal(approvalAudienceRes.status, 200);
  const approvalAudience = (await approvalAudienceRes.json()).result.item as {
    id: string;
  };

  // Client approves messaging copy
  const approveRes = await request("/api/portal", alphaPortalCookie, {
    action: "decide_approval",
    approvalId: approvalCopy.id,
    decision: "approved",
    reason: "Approved for launch",
  });
  assert.equal(approveRes.status, 200);
  const approveBody = (await approveRes.json()) as {
    ok: boolean;
    portal: {
      approvals: Array<{ id: string; status: string }>;
      approvedWork: Array<{ id: string }>;
    };
  };
  assert.equal(approveBody.ok, true);
  assert.equal(
    approveBody.portal.approvals.find((a) => a.id === approvalCopy.id)?.status,
    "approved",
  );
  assert.ok(
    approveBody.portal.approvedWork.some((w) => w.id === approvalCopy.id),
  );

  // Already-decided approval cannot be decided again
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "decide_approval",
        approvalId: approvalCopy.id,
        decision: "rejected",
        reason: "Changed mind",
      })
    ).status,
    409,
  );

  // Rejection requires feedback reason
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "decide_approval",
        approvalId: approvalAudience.id,
        decision: "rejected",
        reason: "",
      })
    ).status,
    400,
  );

  const rejectRes = await request("/api/portal", alphaPortalCookie, {
    action: "decide_approval",
    approvalId: approvalAudience.id,
    decision: "rejected",
    reason: "Exclude automotive tier-2 suppliers",
  });
  assert.equal(rejectRes.status, 200);

  const reportFeedbackRes = await request("/api/portal", alphaPortalCookie, {
    action: "feedback",
    itemKind: "report",
    itemId: alphaReport.id,
    text: "Helpful monthly summary",
  });
  assert.equal(reportFeedbackRes.status, 200);

  // Verify decision side effects in staff GTM workspace
  const staffAfterDecisions = (await (
    await request(
      `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
      admin,
    )
  ).json()) as {
    context: {
      campaign: { copyApproved: boolean; audienceApproved: boolean };
    };
    items: Array<{
      id: string;
      kind: string;
      status: string;
      data: Record<string, unknown>;
    }>;
  };
  assert.equal(staffAfterDecisions.context.campaign.copyApproved, true);
  assert.equal(staffAfterDecisions.context.campaign.audienceApproved, false);
  assert.ok(
    staffAfterDecisions.items.some(
      (i) =>
        i.kind === "task" &&
        i.data.owner === "staff" &&
        i.data.sourceApprovalId === approvalAudience.id,
    ),
  );

  // 8. Managed mode cannot update tasks or share outcomes
  const alphaClientTaskRes = await gtmPost(
    mgrACookie,
    alphaId,
    "delivery",
    "create_task",
    {
      title: "Confirm Alpha Case Study",
      owner: "client",
      note: "Verify logo usage rights",
    },
  );
  assert.equal(alphaClientTaskRes.status, 200);
  const alphaClientTask = (await alphaClientTaskRes.json()).result.item as {
    id: string;
  };

  const managedPortalSnap = (await (
    await request("/api/portal", alphaPortalCookie)
  ).json()) as {
    client: { mode: string };
    capabilities: { canWorkTasks: boolean; canShareOutcomes: boolean };
    tasks: unknown[];
  };
  assert.equal(managedPortalSnap.client.mode, "managed");
  assert.equal(managedPortalSnap.capabilities.canWorkTasks, false);
  assert.equal(managedPortalSnap.capabilities.canShareOutcomes, false);
  assert.deepEqual(managedPortalSnap.tasks, []);

  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "update_task",
        taskId: alphaClientTask.id,
        status: "done",
        outcome: "Approved in managed mode attempt",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "feedback",
        itemKind: "task",
        itemId: alphaClientTask.id,
        text: "Task feedback attempt in managed mode",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "share_outcome",
        title: "Managed Outcome Attempt",
        outcome: "Booked call directly",
      })
    ).status,
    403,
  );

  // Verify managed task remained untouched
  const afterManagedCheck = (await (
    await request(
      `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
      admin,
    )
  ).json()) as {
    items: Array<{ id: string; status: string; data: Record<string, unknown> }>;
  };
  const untouchedTask = afterManagedCheck.items.find(
    (i) => i.id === alphaClientTask.id,
  )!;
  assert.equal(untouchedTask.status, "open");
  assert.equal(untouchedTask.data.outcome, "");

  // 9. Assisted mode: assigned outcome is visible and cannot access other client
  assert.equal(
    (
      await gtmPost(admin, alphaId, "delivery", "set_service", {
        mode: "assisted",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await gtmPost(admin, betaId, "delivery", "set_service", {
        mode: "assisted",
      })
    ).status,
    200,
  );

  // Seed isolated items on betaId
  const betaApproval = (
    await (
      await gtmPost(admin, betaId, "delivery", "create_approval", {
        title: "beta-only-approval-marker",
        category: "general",
        note: "Beta client approval",
      })
    ).json()
  ).result.item as { id: string };
  const betaClientTask = (
    await (
      await gtmPost(admin, betaId, "delivery", "create_task", {
        title: "beta-only-task-marker",
        owner: "client",
        note: "Beta client task",
      })
    ).json()
  ).result.item as { id: string };
  const betaReport = (
    await (
      await gtmPost(admin, betaId, "delivery", "publish_report", {
        title: "beta-only-report-marker",
        text: "Confidential Beta report text.",
        status: "published",
      })
    ).json()
  ).result.item as { id: string };

  const assistedPortalSnap = (await (
    await request("/api/portal", alphaPortalCookie)
  ).json()) as {
    client: { mode: string };
    capabilities: { canWorkTasks: boolean; canShareOutcomes: boolean };
    tasks: Array<{ id: string }>;
  };
  assert.equal(assistedPortalSnap.client.mode, "assisted");
  assert.equal(assistedPortalSnap.capabilities.canWorkTasks, true);
  assert.equal(assistedPortalSnap.capabilities.canShareOutcomes, true);
  assert.ok(
    assistedPortalSnap.tasks.some((t) => t.id === alphaClientTask.id),
  );
  assert.equal(
    assistedPortalSnap.tasks.some((t) => t.id === alphaStaffTask.id),
    false,
  );

  // Even in assisted mode, client cannot update staff-owned tasks
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "update_task",
        taskId: alphaStaffTask.id,
        status: "done",
        outcome: "Should not modify staff task",
      })
    ).status,
    403,
  );

  // Client updates explicitly assigned task & shares an outcome
  const updateTaskRes = await request("/api/portal", alphaPortalCookie, {
    action: "update_task",
    taskId: alphaClientTask.id,
    status: "done",
    outcome: "alpha-assigned-outcome-marker",
    feedback: "Approved by brand team",
  });
  assert.equal(updateTaskRes.status, 200);

  const shareOutcomeRes = await request("/api/portal", alphaPortalCookie, {
    action: "share_outcome",
    title: "Alpha Buyer Intro",
    outcome: "alpha-shared-outcome-marker",
    reportId: alphaReport.id,
  });
  assert.equal(shareOutcomeRes.status, 200);

  // Verify assigned outcome is visible in staff GTM workspace & audit log
  const staffAssistedGtm = (await (
    await request(
      `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
      mgrACookie,
    )
  ).json()) as {
    items: Array<{
      id: string;
      kind: string;
      status: string;
      data: Record<string, unknown>;
    }>;
  };
  const completedClientTask = staffAssistedGtm.items.find(
    (i) => i.id === alphaClientTask.id,
  )!;
  assert.equal(completedClientTask.status, "done");
  assert.equal(
    completedClientTask.data.outcome,
    "alpha-assigned-outcome-marker",
  );
  assert.equal(completedClientTask.data.needsStaffReview, true);

  assert.ok(
    staffAssistedGtm.items.some(
      (i) =>
        i.kind === "task" &&
        i.data.owner === "staff" &&
        i.data.source === "client_outcome" &&
        i.data.outcome === "alpha-shared-outcome-marker",
    ),
  );

  const assistedDeliveryState = (
    await (await gtmPost(admin, alphaId, "delivery", "state")).json()
  ).result as { audit: Array<{ action: string }> };
  assert.ok(
    assistedDeliveryState.audit.some((a) => a.action === "task.client_update"),
  );
  assert.ok(
    assistedDeliveryState.audit.some((a) => a.action === "outcome.shared"),
  );

  // Cross-client isolation: alpha cannot read or act on beta items, and vice versa
  const alphaViewText = await (
    await request("/api/portal", alphaPortalCookie)
  ).text();
  assert.doesNotMatch(
    alphaViewText,
    /beta-only-(approval|task|report)-marker/,
  );

  for (const crossPayload of [
    {
      action: "decide_approval",
      approvalId: betaApproval.id,
      decision: "approved",
      reason: "Cross-tenant attempt",
    },
    {
      action: "update_task",
      taskId: betaClientTask.id,
      status: "done",
      outcome: "Cross-tenant attempt",
    },
    {
      action: "feedback",
      itemKind: "task",
      itemId: betaClientTask.id,
      text: "Cross-tenant feedback",
    },
    {
      action: "feedback",
      itemKind: "report",
      itemId: betaReport.id,
      text: "Cross-tenant report feedback",
    },
    {
      action: "share_outcome",
      title: "Cross-tenant outcome",
      outcome: "Cross-tenant attempt",
      reportId: betaReport.id,
    },
  ]) {
    assert.equal(
      (await request("/api/portal", alphaPortalCookie, crossPayload)).status,
      404,
    );
  }

  const betaViewText = await (
    await request("/api/portal", betaPortalCookie)
  ).text();
  assert.doesNotMatch(
    betaViewText,
    /alpha-(assigned|shared)-outcome-marker|Monthly Alpha Report|Approve Alpha Messaging/,
  );
  for (const reverseCrossPayload of [
    {
      action: "decide_approval",
      approvalId: approvalAudience.id,
      decision: "approved",
      reason: "Reverse cross-tenant attempt",
    },
    {
      action: "update_task",
      taskId: alphaClientTask.id,
      status: "open",
    },
    {
      action: "feedback",
      itemKind: "report",
      itemId: alphaReport.id,
      text: "Reverse cross-tenant feedback",
    },
  ]) {
    assert.equal(
      (await request("/api/portal", betaPortalCookie, reverseCrossPayload))
        .status,
      404,
    );
  }

  // 10. Downgrade (assisted -> managed) and invite/manager revoke take immediate effect
  assert.equal(
    (
      await gtmPost(admin, alphaId, "delivery", "set_service", {
        mode: "managed",
      })
    ).status,
    200,
  );
  const downgradedPortal = (await (
    await request("/api/portal", alphaPortalCookie)
  ).json()) as {
    client: { mode: string };
    capabilities: { canWorkTasks: boolean; canShareOutcomes: boolean };
    tasks: unknown[];
  };
  assert.equal(downgradedPortal.client.mode, "managed");
  assert.equal(downgradedPortal.capabilities.canWorkTasks, false);
  assert.equal(downgradedPortal.capabilities.canShareOutcomes, false);
  assert.deepEqual(downgradedPortal.tasks, []);

  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "update_task",
        taskId: alphaClientTask.id,
        status: "open",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "share_outcome",
        title: "Blocked After Downgrade",
        outcome: "Should fail",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "feedback",
        itemKind: "task",
        itemId: alphaClientTask.id,
        text: "Blocked after downgrade",
      })
    ).status,
    403,
  );

  // Revoke alpha portal invite -> live session and code immediately rejected
  assert.equal(
    (
      await gtmPost(mgrACookie, alphaId, "delivery", "revoke_invite", {
        inviteId: alphaInviteResult.invite.id,
      })
    ).status,
    200,
  );
  assert.equal((await request("/api/portal", alphaPortalCookie)).status, 401);
  assert.equal(
    (
      await request("/api/portal", alphaPortalCookie, {
        action: "feedback",
        itemKind: "report",
        itemId: alphaReport.id,
        text: "After invite revoke",
      })
    ).status,
    401,
  );
  assert.equal(
    (await (await request("/api/portal/session", alphaPortalCookie)).json())
      .authenticated,
    false,
  );
  assert.equal(
    (
      await request("/api/portal/session", "", {
        code: alphaInviteResult.code,
      })
    ).status,
    401,
  );

  // Reassign alpha from mgrA to mgrB -> mgrA immediately loses access across staff APIs
  assert.equal(
    (
      await gtmPost(admin, alphaId, "delivery", "set_service", {
        managerIds: [mgrBCreated.manager.id],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
        mgrACookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await gtmPost(mgrACookie, alphaId, "delivery", "state")).status,
    403,
  );
  assert.equal(
    (
      await request("/api/admin/onboarding", mgrACookie, {
        clientId: alphaId,
      })
    ).status,
    403,
  );
  assert.equal(
    (await request(`/api/admin/research/${alphaTable.id}`, mgrACookie)).status,
    403,
  );
  assert.equal(
    (
      await request(
        `/api/admin/gtm?clientId=${encodeURIComponent(alphaId)}`,
        mgrBCookie,
      )
    ).status,
    200,
  );

  await testGrowthApp({
    request,
    admin,
    client,
    other,
    mgrACookie,
    mgrAId: mgrACreated.manager.id,
    mgrBCookie,
    mgrBId: mgrBCreated.manager.id,
    alphaId,
  });

  // Revoke manager codes -> live manager sessions terminate and cannot be assigned
  assert.equal(
    (
      await request(
        "/api/admin/managers",
        admin,
        { id: mgrBCreated.manager.id, revoked: true },
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await request("/api/admin/gtm", mgrBCookie)).status, 401);
  assert.equal(
    (await gtmPost(mgrBCookie, alphaId, "delivery", "state")).status,
    401,
  );
  assert.equal(
    (
      await gtmPost(admin, alphaId, "delivery", "set_service", {
        managerIds: [mgrBCreated.manager.id],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/api/admin/managers",
        admin,
        { id: mgrACreated.manager.id, revoked: true },
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await request("/api/admin/gtm", mgrACookie)).status, 401);
}
