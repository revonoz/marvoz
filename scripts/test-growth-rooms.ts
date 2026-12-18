import assert from "node:assert/strict";
import { db, digest } from "../src/lib/db";
import type { GtmAppTestContext } from "./test-gtm-app";

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

export async function testGrowthRooms({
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

  // 1. Resolve Growth Lab and create an isolated client with real targets
  const labInitRes = await request("/api/admin/gtm", admin);
  assert.equal(labInitRes.status, 200);
  const labInit = await readJson<{ growthLabId: string }>(labInitRes);
  const labId = labInit.growthLabId;
  assert.ok(labId);

  // Isolate room-login rate-limit bucket from any earlier test suite sharing this DB
  db().prepare("DELETE FROM limits WHERE bucket=?").run(digest("room-login:local"));

  const gammaCreateRes = await request("/api/admin/campaigns", admin, {
    action: "create_client",
    name: "Rooms Iso Client",
    website: "https://rooms-iso-client.example",
  });
  assert.equal(gammaCreateRes.status, 201);
  const gammaCreated = await readJson<{ client: { id: string } }>(
    gammaCreateRes,
  );
  const gammaId = gammaCreated.client.id;

  const campaignsRes = await request("/api/admin/campaigns", admin);
  assert.equal(campaignsRes.status, 200);
  const campaigns = await readJson<{
    portfolio: Record<string, Record<string, unknown>>;
    revisions: Record<string, number>;
  }>(campaignsRes);

  const baseTarget = {
    followUp: "",
    message: "",
    projectConfirmed: false,
    projectEvidence: "",
    permission: "Pending" as const,
    permissionEvidence: "",
    introduced: "",
    feeStatus: "Unearned" as const,
    paymentNote: "",
  };

  const targetA = {
    ...baseTarget,
    id: "room-lab-target-a",
    company: "RoomTarget Alpha Co",
    source: "https://room-alpha-target.example/about",
    angle: "Outbound pipeline bottlenecks",
    review: "Approved" as const,
    buyer: "Rohan Mehta",
    next: "Review pilot scope",
    project: "Robotics automation rollout",
  };

  const targetB = {
    ...baseTarget,
    id: "room-lab-target-b",
    company: "RoomTarget Beta Co",
    source: "https://room-beta-target.example/news",
    angle: "EU market entry",
    review: "Approved" as const,
    buyer: "Priya Nair",
    next: "Discovery call",
    project: "Clinical diagnostics GTM",
  };

  const gammaTarget = {
    ...baseTarget,
    id: "room-gamma-target-1",
    company: "RoomGamma Iso Mfg",
    source: "https://room-gamma-target.example",
    angle: "Industrial distribution",
    review: "Approved" as const,
    buyer: "Vikram Shah",
    next: "Commercial review",
    project: "Dealer expansion",
  };

  const labCampaign = campaigns.portfolio[labId];
  const existingLabTargets = Array.isArray(labCampaign.targets)
    ? (labCampaign.targets as unknown[])
    : [];
  assert.equal(
    (
      await request("/api/admin/campaigns", admin, {
        revision: campaigns.revisions[labId],
        value: {
          ...labCampaign,
          targets: [...existingLabTargets, targetA, targetB],
        },
      })
    ).status,
    200,
  );

  const gammaCampaign = campaigns.portfolio[gammaId];
  assert.equal(
    (
      await request("/api/admin/campaigns", admin, {
        revision: campaigns.revisions[gammaId],
        value: {
          ...gammaCampaign,
          targets: [gammaTarget],
        },
      })
    ).status,
    200,
  );

  // 2. Create approved content + private notes/costs on Growth Lab for targetA
  const auditGenRes = await gtmPost(admin, labId, "audits", "generate", {
    targetId: targetA.id,
    internalNotes: "secret-room-audit-internal-note",
  });
  assert.equal(auditGenRes.status, 200);
  const auditGen = await readJson<{ result: { item: { id: string } } }>(
    auditGenRes,
  );
  const auditId = auditGen.result.item.id;

  // Draft (unapproved) growth audit cannot be linked into a buyer room
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "save", {
        targetId: targetA.id,
        title: "Blocked Draft Audit Room",
        growthAuditId: auditId,
        assessment: { summary: "Draft audit check" },
        roi: {},
        pilot: {},
      })
    ).status,
    409,
  );

  assert.equal(
    (await gtmPost(admin, labId, "audits", "approve", { id: auditId })).status,
    200,
  );

  const pricingBiz = {
    businessModel: "b2b_saas",
    avgDealValueInr: 600000,
    grossMarginPct: 75,
    revenueGoalInr: 2400000,
    salesCycleDays: 45,
    targetMarket: "India B2B",
    monthlyBudgetInr: 180000,
    salesCapacity: "small_team",
    salesReadiness: "ready",
    notes: "secret-room-pricing-business-note",
  };
  const pricingRecRes = await gtmPost(admin, labId, "pricing", "recommend", {
    targetId: targetA.id,
    auditId,
    business: pricingBiz,
  });
  assert.equal(pricingRecRes.status, 200);
  const pricingRec = await readJson<{
    result: {
      mode: "managed" | "assisted";
      channels: unknown[];
      commercial: Record<string, unknown>;
      scope: string[];
      deliverables: string[];
      exclusions: string[];
      marvozResponsibilities: string[];
      clientResponsibilities: string[];
      costs: Record<string, unknown>;
    };
  }>(pricingRecRes);
  const rec = pricingRec.result;

  const pricingSaveRes = await gtmPost(admin, labId, "pricing", "save", {
    targetId: targetA.id,
    auditId,
    business: pricingBiz,
    mode: rec.mode,
    channels: rec.channels,
    commercial: { ...rec.commercial, monthlyInr: 155000 },
    scope: rec.scope,
    deliverables: rec.deliverables,
    exclusions: rec.exclusions,
    marvozResponsibilities: rec.marvozResponsibilities,
    clientResponsibilities: rec.clientResponsibilities,
    costs: {
      ...rec.costs,
      hourlyCostInr: 432198,
      aiEnrichmentCostInr: 7654321,
      otherCostInr: 9876543,
      floorMarginPct: 37,
      targetMarginPct: 53,
    },
  });
  assert.equal(pricingSaveRes.status, 200);
  const pricingSaved = await readJson<{ result: { item: { id: string } } }>(
    pricingSaveRes,
  );
  const pricingId = pricingSaved.result.item.id;

  assert.equal(
    (
      await gtmPost(admin, labId, "pricing", "approve", {
        id: pricingId,
        overrideUnviable: true,
        overrideReason: "Approved for buyer room test",
      })
    ).status,
    200,
  );

  // Published, consented case study on Gamma workspace (safe for Growth Lab proof)
  const proofGenRes = await gtmPost(admin, gammaId, "proof", "generate_asset", {
    assetType: "case_study",
    title: "Gamma Verified Proof",
  });
  assert.equal(proofGenRes.status, 200);
  const proofGen = await readJson<{ result: { assetId: string } }>(
    proofGenRes,
  );
  const caseStudyId = proofGen.result.assetId;

  assert.equal(
    (
      await gtmPost(admin, gammaId, "proof", "approve_asset", {
        id: caseStudyId,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await gtmPost(admin, gammaId, "proof", "record_external_consent", {
        id: caseStudyId,
        adminAttested: true,
        consenterName: "Vikram Shah",
        consenterTitle: "Director",
        evidenceType: "signed_email",
        evidenceRef: "Approved for buyer room reference",
        consentDate: new Date().toISOString().slice(0, 10),
        scope: {
          allowName: true,
          allowMetrics: true,
          allowQuote: true,
          allowExternalPublish: true,
          channels: ["buyer_room", "website"],
        },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await gtmPost(admin, gammaId, "proof", "publish_asset", {
        id: caseStudyId,
      })
    ).status,
    200,
  );

  // Deal + mutual plan on Growth Lab for targetA with a shared buyer step and a hidden internal step
  const dealRes = await gtmPost(admin, labId, "sales", "deal_save", {
    targetId: targetA.id,
    title: "Acme Pilot Deal",
    status: "qualified",
    value: 900000,
    notes: "secret-room-deal-internal-note",
  });
  assert.equal(dealRes.status, 200);
  const dealSaved = await readJson<{ result: { deal: { id: string } } }>(
    dealRes,
  );
  const dealId = dealSaved.result.deal.id;

  const planRes = await gtmPost(admin, labId, "rescue", "plan_save", {
    dealId,
    title: "Acme Mutual Action Plan",
    summary: "Shared 90-day pilot rollout steps.",
    steps: [
      {
        id: "step-buyer-confirm",
        title: "Confirm pilot acceptance criteria",
        stage: "Alignment",
        owner: "buyer",
        ownerLabel: "Buyer",
        shared: true,
        blocker: "secret-room-step-blocker",
      },
      {
        id: "step-internal-only",
        title: "secret-room-hidden-step",
        stage: "Internal",
        owner: "marvoz",
        ownerLabel: "Marvoz",
        shared: false,
        blocker: "secret-room-hidden-blocker",
      },
    ],
  });
  assert.equal(planRes.status, 200);
  const planSaved = await readJson<{ result: { plan: { id: string } } }>(
    planRes,
  );
  const mutualPlanId = planSaved.result.plan.id;

  // Cross-target linking protections on save
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "save", {
        targetId: targetB.id,
        title: "Cross-Target Blocked Room",
        growthAuditId: auditId,
        assessment: { summary: "Should fail cross-target" },
        roi: {},
        pilot: {},
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "save", {
        targetId: targetB.id,
        title: "Cross-Target Pricing Blocked",
        pricingItemId: pricingId,
        assessment: { summary: "Should fail cross-target pricing" },
        roi: {},
        pilot: {},
      })
    ).status,
    409,
  );

  // 3. Draft, review-hash gating, and publish Room A for real targetA
  const draftRes = await gtmPost(admin, labId, "rooms", "draft_from_context", {
    targetId: targetA.id,
    growthAuditId: auditId,
    pricingItemId: pricingId,
    mutualPlanId,
    caseStudyRefs: [{ id: caseStudyId, sourceClientId: gammaId }],
  });
  assert.equal(draftRes.status, 200);
  const draftBody = await readJson<{
    result: { aiPolished: boolean; draft: Record<string, unknown> };
  }>(draftRes);
  assert.equal(draftBody.result.aiPolished, false);

  const saveRoomARes = await gtmPost(
    admin,
    labId,
    "rooms",
    "save",
    draftBody.result.draft,
  );
  assert.equal(saveRoomARes.status, 200);
  const saveRoomABody = await readJson<{
    result: {
      room: { id: string; status: string };
      humanSummary: { snapshotHash: string; readyToPublish: boolean };
    };
  }>(saveRoomARes);
  const savedRoomA = saveRoomABody.result;
  assert.equal(savedRoomA.room.status, "draft");
  assert.equal(savedRoomA.humanSummary.readyToPublish, true);

  // Cannot issue token before publishing, nor publish with mismatched/unreviewed hash
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "issue_token", {
        roomId: savedRoomA.room.id,
        label: "Rohan Mehta",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "publish", {
        id: savedRoomA.room.id,
        reviewedSnapshotHash: "0".repeat(64),
        humanReviewed: true,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "publish", {
        id: savedRoomA.room.id,
        reviewedSnapshotHash: savedRoomA.humanSummary.snapshotHash,
        humanReviewed: false,
      })
    ).status,
    400,
  );

  const publishARes = await gtmPost(admin, labId, "rooms", "publish", {
    id: savedRoomA.room.id,
    reviewedSnapshotHash: savedRoomA.humanSummary.snapshotHash,
    humanReviewed: true,
  });
  assert.equal(publishARes.status, 200);
  const publishABody = await readJson<{ result: { room: { status: string } } }>(
    publishARes,
  );
  assert.equal(publishABody.result.room.status, "published");

  // Past expiry date rejected on token issuance
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "issue_token", {
        roomId: savedRoomA.room.id,
        label: "Past Expiry Check",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      })
    ).status,
    400,
  );

  const issueARes = await gtmPost(admin, labId, "rooms", "issue_token", {
    roomId: savedRoomA.room.id,
    label: "Rohan Mehta (Acme)",
    buyerEmail: "rohan@acme-robotics.example",
    expiresInDays: 7,
    maxUses: 3,
  });
  assert.equal(issueARes.status, 200);
  const issueABody = await readJson<{
    result: {
      token: string;
      sharePath: string;
      tokenRecord: { id: string; status: string };
    };
  }>(issueARes);
  const issuedA = issueABody.result;
  assert.match(
    issuedA.token,
    /^RM-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/,
  );
  assert.equal(issuedA.sharePath, `/room#token=${issuedA.token}`);

  const issueBRes = await gtmPost(admin, labId, "rooms", "issue_token", {
    roomId: savedRoomA.room.id,
    label: "Secondary Reviewer",
    expiresInDays: 7,
    maxUses: 2,
  });
  assert.equal(issueBRes.status, 200);
  const issueBBody = await readJson<{
    result: { token: string; tokenRecord: { id: string } };
  }>(issueBRes);
  const issuedB = issueBBody.result;

  // 4. Forged / mismatched tokens and non-buyer cookies rejected
  for (const nonBuyerCookie of [
    "",
    client,
    other,
    admin,
    "marvoz_room_session=" + "a".repeat(43),
  ]) {
    assert.equal((await request("/api/room", nonBuyerCookie)).status, 401);
    assert.equal(
      (
        await request("/api/room", nonBuyerCookie, {
          action: "ask_question",
          text: "Blocked",
        })
      ).status,
      401,
    );
    const sess = await request("/api/room/session", nonBuyerCookie);
    assert.equal(sess.status, 200);
    const sessBody = await readJson<{ authenticated: boolean }>(sess);
    assert.equal(sessBody.authenticated, false);
  }

  assert.equal(
    (await request("/api/room/session", "", { token: "forged" })).status,
    400,
  );
  assert.equal(
    (
      await request("/api/room/session", "", {
        token: "RM-AAAAA-BBBBB-CCCCC-DDDDD-EEEEE",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await request("/api/room/session", "", {
        token: process.env.ADMIN_ACCESS_CODE!,
      })
    ).status,
    401,
  );
  for (const authPath of [
    "/api/admin/auth",
    "/api/manager/auth",
    "/api/portal/session",
  ]) {
    assert.equal(
      (await request(authPath, "", { code: issuedA.token })).status,
      401,
    );
  }

  // 5. Buyer access, approved projection, and strict omission of private notes/fields
  const loginARes = await request("/api/room/session", "", {
    token: issuedA.token,
  });
  assert.equal(loginARes.status, 200);
  const roomCookieA = loginARes.headers.get("set-cookie")!.split(";")[0];

  const pageARes = await request("/room", roomCookieA);
  assert.equal(pageARes.status, 200);
  assert.doesNotMatch(await pageARes.text(), /NEXT_HTTP_ERROR_FALLBACK/);

  // Buyer room session cannot access staff or client portal APIs
  for (const forbiddenUrl of [
    "/api/admin/gtm",
    "/api/admin/campaigns",
    "/api/portal",
  ]) {
    assert.equal((await request(forbiddenUrl, roomCookieA)).status, 401);
  }

  const roomARes = await request("/api/room", roomCookieA);
  assert.equal(roomARes.status, 200);
  const roomAText = await roomARes.text();
  const roomA = JSON.parse(roomAText) as {
    targetCompany: string;
    buyerName: string;
    assessment: { growthAudit: { id: string } | null };
    commercial: {
      pricingOffer: Record<string, unknown> | null;
    };
    proof: { caseStudies: Array<{ id: string }> };
    checklist: { steps: Array<{ id: string; title: string; done: boolean }> };
    questions: Array<{ text: string }>;
  };

  assert.equal(roomA.targetCompany, "RoomTarget Alpha Co");
  assert.equal(roomA.buyerName, "Rohan Mehta");
  assert.equal(roomA.assessment.growthAudit?.id, auditId);
  assert.ok(roomA.commercial.pricingOffer);
  assert.equal(roomA.commercial.pricingOffer.id, pricingId);
  assert.equal(roomA.commercial.pricingOffer.monthlyInr, 155000);
  assert.deepEqual(Object.keys(roomA.commercial.pricingOffer).sort(), [
    "id",
    "mode",
    "monthlyInr",
    "status",
    "text",
    "title",
    "updatedAt",
  ]);
  assert.equal("costs" in roomA.commercial.pricingOffer, false);
  assert.equal(roomA.proof.caseStudies.length, 1);
  assert.equal(roomA.proof.caseStudies[0].id, caseStudyId);
  assert.equal(roomA.checklist.steps.length, 1);
  assert.equal(roomA.checklist.steps[0].id, "step-buyer-confirm");

  assert.doesNotMatch(
    roomAText,
    /secret-room-|hourlyCostInr|floorMarginPct|targetMarginPct|internalNotes|\b(432198|7654321|9876543)\b|RoomTarget Beta Co|RoomGamma Iso Mfg/,
  );

  // Buyer interactions: checklist sync, question, and opt-in engagement gate
  assert.equal(
    (
      await request("/api/room", roomCookieA, {
        action: "record_engagement",
        event: "section_view",
        section: "assessment",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/room", roomCookieA, {
        action: "toggle_checklist",
        stepId: "step-internal-only",
        done: true,
      })
    ).status,
    404,
  );

  const toggleRes = await request("/api/room", roomCookieA, {
    action: "toggle_checklist",
    stepId: "step-buyer-confirm",
    done: true,
    note: "Buyer confirmed criteria",
  });
  assert.equal(toggleRes.status, 200);
  const toggleBody = await readJson<{
    ok: boolean;
    room: { checklist: { steps: Array<{ done: boolean; buyerNote: string }> } };
  }>(toggleRes);
  assert.equal(toggleBody.ok, true);
  assert.equal(toggleBody.room.checklist.steps[0].done, true);
  assert.equal(
    toggleBody.room.checklist.steps[0].buyerNote,
    "Buyer confirmed criteria",
  );

  const askRes = await request("/api/room", roomCookieA, {
    action: "ask_question",
    text: "Can kickoff start next Monday?",
  });
  assert.equal(askRes.status, 200);
  const askBody = await readJson<{
    room: { questions: Array<{ text: string }> };
  }>(askRes);
  assert.ok(
    askBody.room.questions.some(
      (q) => q.text === "Can kickoff start next Monday?",
    ),
  );

  // 6. Client isolation: Room C on Gamma workspace + scoped manager isolation
  const saveRoomCRes = await gtmPost(admin, gammaId, "rooms", "save", {
    targetId: gammaTarget.id,
    title: "Executive Room — Gamma Mfg",
    caseStudyRefs: [{ id: caseStudyId }],
    assessment: {
      headline: "Gamma Distribution Assessment",
      summary: "Gamma-Isolated-Room-Summary",
      challenges: ["Dealer onboarding lag"],
      opportunity: "Structured dealer pipeline",
      evidence: ["Public catalog check"],
    },
    roi: { enabled: true, currency: "INR" },
    pilot: { title: "Gamma 90-Day Pilot" },
    proposalSummary: "Gamma commercial summary",
  });
  assert.equal(saveRoomCRes.status, 200);
  const saveRoomCBody = await readJson<{
    result: {
      room: { id: string };
      humanSummary: { snapshotHash: string };
    };
  }>(saveRoomCRes);
  const savedRoomC = saveRoomCBody.result;

  // Non-Lab client cannot reference a cross-client case study
  assert.equal(
    (
      await gtmPost(admin, gammaId, "rooms", "save", {
        targetId: gammaTarget.id,
        title: "Cross-Client Proof Attempt",
        caseStudyRefs: [{ id: caseStudyId, sourceClientId: labId }],
        assessment: { summary: "Blocked" },
        roi: {},
        pilot: {},
      })
    ).status,
    403,
  );

  assert.equal(
    (
      await gtmPost(admin, gammaId, "rooms", "publish", {
        id: savedRoomC.room.id,
        reviewedSnapshotHash: savedRoomC.humanSummary.snapshotHash,
        humanReviewed: true,
      })
    ).status,
    200,
  );

  const issueCRes = await gtmPost(admin, gammaId, "rooms", "issue_token", {
    roomId: savedRoomC.room.id,
    label: "Vikram Shah",
    expiresInDays: 7,
  });
  assert.equal(issueCRes.status, 200);
  const issueCBody = await readJson<{
    result: { token: string; tokenRecord: { id: string } };
  }>(issueCRes);
  const issuedC = issueCBody.result;

  const loginCRes = await request("/api/room/session", "", {
    token: issuedC.token,
  });
  assert.equal(loginCRes.status, 200);
  const roomCookieC = loginCRes.headers.get("set-cookie")!.split(";")[0];

  const roomCRes = await request("/api/room", roomCookieC);
  assert.equal(roomCRes.status, 200);
  const roomCText = await roomCRes.text();
  const roomC = JSON.parse(roomCText) as {
    targetCompany: string;
    assessment: { growthAudit: unknown };
    commercial: { pricingOffer: unknown };
  };
  assert.equal(roomC.targetCompany, "RoomGamma Iso Mfg");
  assert.equal(roomC.assessment.growthAudit, null);
  assert.equal(roomC.commercial.pricingOffer, null);
  assert.match(roomCText, /Gamma-Isolated-Room-Summary/);
  assert.doesNotMatch(
    roomCText,
    /RoomTarget Alpha Co|secret-room-|Can kickoff start next Monday/,
  );

  const gammaSummaryRes = await gtmPost(admin, gammaId, "rooms", "summary");
  assert.equal(gammaSummaryRes.status, 200);
  const gammaSummaryBody = await readJson<{
    result: {
      rooms: Array<{ room: { id: string } }>;
      tokens: Array<{ id: string }>;
    };
  }>(gammaSummaryRes);
  const gammaSummary = gammaSummaryBody.result;
  assert.equal(
    gammaSummary.rooms.some((r) => r.room.id === savedRoomA.room.id),
    false,
  );
  assert.equal(
    gammaSummary.tokens.some((t) => t.id === issuedA.tokenRecord.id),
    false,
  );

  // Manager assigned only to Gamma can manage Gamma rooms but is blocked from Growth Lab & pricing rooms
  const mgrRes = await request("/api/admin/managers", admin, {
    label: "Gamma Room Manager",
    maxUses: 3,
    expiresInDays: 7,
  });
  assert.equal(mgrRes.status, 201);
  const mgr = await readJson<{ manager: { id: string }; code: string }>(mgrRes);
  assert.equal(
    (
      await gtmPost(admin, gammaId, "delivery", "set_service", {
        managerIds: [mgr.manager.id],
      })
    ).status,
    200,
  );
  const mgrLogin = await request("/api/manager/auth", "", { code: mgr.code });
  assert.equal(mgrLogin.status, 200);
  const mgrCookie = mgrLogin.headers.get("set-cookie")!.split(";")[0];

  assert.equal(
    (await gtmPost(mgrCookie, gammaId, "rooms", "summary")).status,
    200,
  );
  assert.equal(
    (await gtmPost(mgrCookie, labId, "rooms", "summary")).status,
    403,
  );
  assert.equal(
    (
      await gtmPost(mgrCookie, gammaId, "rooms", "save", {
        targetId: gammaTarget.id,
        title: "Manager Pricing Blocked",
        pricingItemId: pricingId,
        assessment: { summary: "Blocked" },
        roi: {},
        pilot: {},
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/admin/managers",
        admin,
        { id: mgr.manager.id, revoked: true },
        "PATCH",
      )
    ).status,
    200,
  );

  // 7. Expiry & revoked access immediately invalidate same active session & re-redemption
  const loginBRes = await request("/api/room/session", "", {
    token: issuedB.token,
  });
  assert.equal(loginBRes.status, 200);
  const roomCookieB = loginBRes.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request("/api/room", roomCookieB)).status, 200);

  db()
    .prepare("UPDATE gtm_room_tokens SET expires_at=? WHERE id=?")
    .run("2020-01-01T00:00:00.000Z", issuedB.tokenRecord.id);

  assert.equal((await request("/api/room", roomCookieB)).status, 401);
  assert.equal(
    (
      await request("/api/room", roomCookieB, {
        action: "ask_question",
        text: "After expiry",
      })
    ).status,
    401,
  );
  const expiredSess = await readJson<{ authenticated: boolean }>(
    await request("/api/room/session", roomCookieB),
  );
  assert.equal(expiredSess.authenticated, false);
  assert.equal(
    (await request("/api/room/session", "", { token: issuedB.token })).status,
    401,
  );

  // Revoke tokenA -> active session roomCookieA immediately rejected
  assert.equal(
    (
      await gtmPost(admin, labId, "rooms", "revoke_token", {
        tokenId: issuedA.tokenRecord.id,
      })
    ).status,
    200,
  );
  assert.equal((await request("/api/room", roomCookieA)).status, 401);
  assert.equal(
    (
      await request("/api/room", roomCookieA, {
        action: "ask_question",
        text: "After token revoke",
      })
    ).status,
    401,
  );
  const revokedTokSess = await readJson<{ authenticated: boolean }>(
    await request("/api/room/session", roomCookieA),
  );
  assert.equal(revokedTokSess.authenticated, false);
  assert.equal(
    (await request("/api/room/session", "", { token: issuedA.token })).status,
    401,
  );

  // Revoke entire Room C -> active session roomCookieC immediately rejected
  assert.equal(
    (
      await gtmPost(admin, gammaId, "rooms", "revoke_room", {
        id: savedRoomC.room.id,
      })
    ).status,
    200,
  );
  assert.equal((await request("/api/room", roomCookieC)).status, 401);
  const revokedRoomSess = await readJson<{ authenticated: boolean }>(
    await request("/api/room/session", roomCookieC),
  );
  assert.equal(revokedRoomSess.authenticated, false);
  assert.equal(
    (await request("/api/room/session", "", { token: issuedC.token })).status,
    401,
  );
  db().prepare("DELETE FROM limits WHERE bucket=?").run(digest("room-login:local"));
}
