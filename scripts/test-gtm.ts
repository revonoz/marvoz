import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { db, saveSetting, setting } from "../src/lib/db";
import { execute as commandExecute } from "../src/lib/gtm/command";
import { execute as deliveryExecute } from "../src/lib/gtm/delivery";
import { execute as discoverExecute } from "../src/lib/gtm/discover";
import { execute as engageExecute } from "../src/lib/gtm/engage";
import {
  execute as knowledgeExecute,
  knowledgeFor,
} from "../src/lib/gtm/knowledge";
import type { Context, Item } from "../src/lib/gtm/model";
import {
  buildClientPortalProjection,
  executePortalAction,
  redeemPortalInvite,
} from "../src/lib/gtm/portal";
import {
  execute as revenueExecute,
  type RevenueAnalytics,
  type RevenueSummaryResult,
} from "../src/lib/gtm/revenue";
import { execute as radarExecute } from "../src/lib/gtm/radar";
import { execute as salesExecute } from "../src/lib/gtm/sales";
import {
  Problem,
  items,
  put,
  readCampaign,
  remove,
  service,
} from "../src/lib/gtm/store";
import {
  blankCampaign,
  newTarget,
  type Campaign,
  type Target,
} from "../src/lib/sales/campaign";
import { registerClientId } from "../src/lib/sales/onboardingStore";
import { testGrowthOps } from "./test-growth-ops";

function createDynamicCampaign(input: {
  id: string;
  name: string;
  website: string;
  targets: Target[];
}): Campaign {
  const campaign: Campaign = {
    ...blankCampaign(input.id, input.name, input.website),
    offer: `${input.name} industrial engineering services`,
    market: "India, USA",
    roles: "VP Engineering, Head of Procurement",
    owner: `${input.name} Owner`,
    fee: 50000,
    targets: input.targets,
  };
  saveSetting("campaign:" + input.id, { revision: 0, value: campaign });
  registerClientId(input.id);
  return campaign;
}

function makeCtx(
  clientId: string,
  role: "admin" | "manager" = "admin",
  actor = role === "admin" ? "admin:test" : "mgr-test",
): Context {
  const campaign = readCampaign(clientId);
  assert.ok(campaign, `Expected dynamic campaign ${clientId} to exist`);
  return {
    campaign,
    role,
    actor,
    service: service(clientId),
  };
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function expectItem(value: unknown, label: string): Item {
  assert.ok(
    isObjectRecord(value) &&
      typeof value.id === "string" &&
      typeof value.kind === "string",
    `Expected Item for ${label}`,
  );
  const item = value as unknown as Item;
  return item;
}

function expectItemProp(result: unknown, key: string): Item {
  assert.ok(isObjectRecord(result), `Expected result object with ${key}`);
  return expectItem(Reflect.get(result, key), key);
}

function expectNullableItemProp(result: unknown, key: string): Item | null {
  assert.ok(isObjectRecord(result), `Expected result object with ${key}`);
  const val = Reflect.get(result, key);
  return val === null ? null : expectItem(val, key);
}

async function assertProblem(
  fn: () => Promise<unknown> | unknown,
  expectedStatus: number,
  messagePattern?: RegExp,
): Promise<Problem> {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(
    caught instanceof Problem,
    `Expected Problem(${expectedStatus}), got ${caught instanceof Error ? caught.message : String(caught)}`,
  );
  assert.equal(caught.status, expectedStatus);
  if (messagePattern) {
    assert.match(caught.message, messagePattern);
  }
  return caught;
}

export async function testGtm() {
  const runTag = randomBytes(4).toString("hex");
  const clientA = `gtm-alpha-${runTag}`;
  const clientB = `gtm-beta-${runTag}`;
  const sharedTargetId = "shared-target-1";
  const betaOnlyTargetId = "beta-only-target";
  const priorRegistry = setting<{ ids?: unknown }>("campaign:__clients");

  createDynamicCampaign({
    id: clientA,
    name: "Alpha Dynamics",
    website: "https://alpha-dynamics.example",
    targets: [
      newTarget(
        sharedTargetId,
        "Apex Robotics",
        "https://apex-robotics.example",
        "PCB assembly automation",
      ),
    ],
  });

  createDynamicCampaign({
    id: clientB,
    name: "Beta Precision",
    website: "https://beta-precision.example",
    targets: [
      newTarget(
        sharedTargetId,
        "Boreal Hydraulics",
        "https://boreal-hydraulics.example",
        "Valve manifold machining",
      ),
      newTarget(
        betaOnlyTargetId,
        "Boreal Subsidiary",
        "https://boreal-sub.example",
        "Hydraulic testing bench",
      ),
    ],
  });

  try {
    // ------------------------------------------------------------------------
    // 1. Same-ID isolation including foreign item overwrite & cross-tenant ref
    // ------------------------------------------------------------------------
    const itemA = put(clientA, {
      kind: "task",
      title: "Alpha shared-target follow-up",
      targetId: sharedTargetId,
      status: "open",
      data: { owner: "staff", note: "Alpha confidential note" },
    });
    const itemB = put(clientB, {
      kind: "task",
      title: "Beta shared-target follow-up",
      targetId: sharedTargetId,
      status: "open",
      data: { owner: "staff", note: "Beta confidential note" },
    });

    assert.equal(items(clientA).length, 1);
    assert.equal(items(clientB).length, 1);
    assert.equal(items(clientA)[0].id, itemA.id);
    assert.equal(items(clientB)[0].id, itemB.id);
    assert.notEqual(itemA.id, itemB.id);

    // Foreign item overwrite via store.put must reject (404) and preserve itemA
    await assertProblem(
      () =>
        put(
          clientB,
          {
            kind: "task",
            title: "Hijacked by Beta",
            targetId: sharedTargetId,
            status: "done",
            data: { owner: "staff", note: "Tampered" },
          },
          itemA.id,
        ),
      404,
      /not found/i,
    );

    const itemAAfterOverwrite = items(clientA, "task").find(
      (i) => i.id === itemA.id,
    );
    assert.ok(itemAAfterOverwrite);
    assert.equal(itemAAfterOverwrite.title, "Alpha shared-target follow-up");
    assert.equal(itemAAfterOverwrite.status, "open");
    assert.equal(itemAAfterOverwrite.data.note, "Alpha confidential note");

    // Foreign item deletion via store.remove must reject (404) and preserve itemA
    await assertProblem(
      () => remove(clientB, "task", itemA.id),
      404,
      /not found/i,
    );
    assert.equal(items(clientA, "task").length, 1);

    // Foreign target ID reference must reject (400)
    await assertProblem(
      () =>
        put(clientA, {
          kind: "task",
          title: "Cross-tenant target attempt",
          targetId: betaOnlyTargetId,
          status: "open",
          data: { owner: "staff", note: "Should fail" },
        }),
      400,
      /target/i,
    );

    // Foreign item overwrite via section executors (sales & knowledge)
    const isolatedDealA = expectItemProp(
      await salesExecute(makeCtx(clientA), "deal_save", {
        targetId: sharedTargetId,
        title: "Alpha Shared-ID Deal",
        status: "qualified",
        value: 150000,
        source: "outbound",
        attribution: "sourced",
      }),
      "deal",
    );

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientB), "deal_stage", {
          id: isolatedDealA.id,
          status: "won",
          winNote: "Foreign hijack",
        }),
      404,
      /not found/i,
    );
    const dealAAfter = items(clientA, "deal").find(
      (d) => d.id === isolatedDealA.id,
    );
    assert.equal(dealAAfter?.status, "qualified");

    // ------------------------------------------------------------------------
    // 2. Knowledge draft vs approved / tenant retrieval
    // ------------------------------------------------------------------------
    const sharedKeyword = "zephyr-protocol-99";
    const alphaApprovedMarker = "titanium-calibrator-42";
    const betaApprovedMarker = "obsidian-manifold-77";

    const kDraft = expectItemProp(
      await knowledgeExecute(makeCtx(clientA), "ingest", {
        title: "Draft Architecture Notes",
        category: "technical_doc",
        sourceType: "manual",
        text: `Draft-only spec referencing ${sharedKeyword} and unverified-claim-draft-1.`,
        status: "draft",
        technologies: ["DraftTech"],
      }),
      "item",
    );

    const kPending = expectItemProp(
      await knowledgeExecute(makeCtx(clientA), "ingest", {
        title: "Pending Compliance Spec",
        category: "compliance",
        sourceType: "manual",
        text: `Pending review spec referencing ${sharedKeyword} and unverified-claim-pending-2.`,
        status: "pending",
      }),
      "item",
    );

    const kRejectedInit = expectItemProp(
      await knowledgeExecute(makeCtx(clientA), "ingest", {
        title: "Rejected Legacy Brochure",
        category: "product_spec",
        sourceType: "manual",
        text: `Outdated brochure referencing ${sharedKeyword} and deprecated-claim-rejected-3.`,
        status: "pending",
      }),
      "item",
    );

    await knowledgeExecute(makeCtx(clientA), "reject", {
      id: kRejectedInit.id,
      kind: "knowledge",
      reason: "Superseded by current spec",
    });

    const kApprovedPending = expectItemProp(
      await knowledgeExecute(makeCtx(clientA), "ingest", {
        title: "Approved Calibration Case Study",
        category: "case_study",
        sourceType: "manual",
        text: `Verified delivery for ${sharedKeyword} using ${alphaApprovedMarker} with 99.4% yield.`,
        status: "pending",
        technologies: ["CalibrationRig"],
      }),
      "item",
    );

    await knowledgeExecute(makeCtx(clientA), "approve", {
      id: kApprovedPending.id,
      kind: "knowledge",
      note: "Verified by engineering lead",
    });

    // Foreign knowledge item overwrite attempt by clientB must fail with 404
    await assertProblem(
      () =>
        knowledgeExecute(makeCtx(clientB), "reject", {
          id: kApprovedPending.id,
          kind: "knowledge",
          reason: "Cross-tenant sabotage",
        }),
      404,
      /not found/i,
    );

    // Draft passport should NOT appear in knowledgeFor until approved
    await knowledgeExecute(makeCtx(clientA), "save_passport", {
      title: "Alpha Capability Passport",
      summary: "Draft passport marker draft-passport-unapproved-88",
      capabilities: ["Precision Calibration"],
      approve: false,
    });
    assert.doesNotMatch(
      knowledgeFor(clientA, sharedKeyword),
      /draft-passport-unapproved-88/,
    );

    await knowledgeExecute(makeCtx(clientA), "save_passport", {
      title: "Alpha Capability Passport",
      summary: "Approved passport marker approved-passport-verified-55",
      capabilities: ["Precision Calibration"],
      approve: true,
    });

    // Tenant B approved knowledge must stay isolated from Tenant A
    const kBetaPending = expectItemProp(
      await knowledgeExecute(makeCtx(clientB), "ingest", {
        title: "Beta Hydraulic Manifold Proof",
        category: "case_study",
        sourceType: "manual",
        text: `Beta tenant verified proof with ${sharedKeyword} and ${betaApprovedMarker}.`,
        status: "pending",
      }),
      "item",
    );
    await knowledgeExecute(makeCtx(clientB), "approve", {
      id: kBetaPending.id,
      kind: "knowledge",
      note: "Approved for Beta",
    });

    const promptCtxA = knowledgeFor(clientA, sharedKeyword);
    assert.match(promptCtxA, /Approved Calibration Case Study/);
    assert.match(promptCtxA, new RegExp(alphaApprovedMarker));
    assert.match(promptCtxA, /approved-passport-verified-55/);
    assert.doesNotMatch(promptCtxA, /unverified-claim-draft-1/);
    assert.doesNotMatch(promptCtxA, /unverified-claim-pending-2/);
    assert.doesNotMatch(promptCtxA, /deprecated-claim-rejected-3/);
    assert.doesNotMatch(promptCtxA, new RegExp(betaApprovedMarker));

    const promptCtxB = knowledgeFor(clientB, sharedKeyword);
    assert.match(promptCtxB, new RegExp(betaApprovedMarker));
    assert.doesNotMatch(promptCtxB, new RegExp(alphaApprovedMarker));
    assert.doesNotMatch(promptCtxB, /approved-passport-verified-55/);

    const approvedSearchRaw = await knowledgeExecute(makeCtx(clientA), "search", {
      query: sharedKeyword,
      approvedOnly: true,
      includeGraph: false,
    });
    assert.ok(isObjectRecord(approvedSearchRaw));
    const approvedSearchA = approvedSearchRaw as {
      hits: Array<{ id: string; approved: boolean; title: string }>;
    };
    assert.equal(approvedSearchA.hits.length, 1);
    assert.equal(approvedSearchA.hits[0].id, kApprovedPending.id);
    assert.equal(approvedSearchA.hits[0].approved, true);

    const allSearchRaw = await knowledgeExecute(makeCtx(clientA), "search", {
      query: sharedKeyword,
      approvedOnly: false,
      includeGraph: false,
    });
    assert.ok(isObjectRecord(allSearchRaw));
    const allSearchA = allSearchRaw as {
      hits: Array<{ id: string; title: string }>;
    };
    const hitIdsA = new Set(allSearchA.hits.map((h) => h.id));
    assert.ok(hitIdsA.has(kDraft.id));
    assert.ok(hitIdsA.has(kPending.id));
    assert.ok(hitIdsA.has(kRejectedInit.id));
    assert.ok(hitIdsA.has(kApprovedPending.id));
    assert.ok(!hitIdsA.has(kBetaPending.id));

    const previewRaw = await knowledgeExecute(makeCtx(clientA), "preview_context", {
      query: sharedKeyword,
    });
    assert.ok(isObjectRecord(previewRaw));
    assert.equal(Reflect.get(previewRaw, "context"), promptCtxA);

    // Updating approved knowledge with resetApproval removes it from prompt retrieval
    await knowledgeExecute(makeCtx(clientA), "update", {
      id: kApprovedPending.id,
      text: `Revised spec referencing ${sharedKeyword} and ${alphaApprovedMarker} awaiting re-review.`,
      resetApproval: true,
    });
    assert.doesNotMatch(
      knowledgeFor(clientA, sharedKeyword),
      new RegExp(alphaApprovedMarker),
    );

    // ------------------------------------------------------------------------
    // 3. Deal outcome to revenue including lost vs won
    // ------------------------------------------------------------------------
    // Advance isolatedDealA -> won (500,000 INR sourced)
    await salesExecute(makeCtx(clientA), "deal_stage", {
      id: isolatedDealA.id,
      status: "won",
      value: 500000,
      winNote: "Signed annual purchase order",
    });

    // Deal 2 -> lost (requires lossReason; 300,000 INR influenced)
    const dealLostA = expectItemProp(
      await salesExecute(makeCtx(clientA), "deal_save", {
        targetId: sharedTargetId,
        title: "Alpha Line-2 Retrofit",
        status: "proposal",
        value: 300000,
        source: "partner",
        attribution: "influenced",
      }),
      "deal",
    );

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "deal_stage", {
          id: dealLostA.id,
          status: "lost",
        }),
      400,
      /loss reason/i,
    );

    await salesExecute(makeCtx(clientA), "deal_stage", {
      id: dealLostA.id,
      status: "lost",
      lossReason: "Budget frozen until Q3",
    });

    // Deal 3 -> remains open proposal (200,000 INR sourced)
    await salesExecute(makeCtx(clientA), "deal_save", {
      targetId: sharedTargetId,
      title: "Alpha Q4 Expansion",
      status: "proposal",
      value: 200000,
      source: "outbound",
      attribution: "sourced",
    });

    const revAdminRaw = await revenueExecute(
      makeCtx(clientA, "admin"),
      "summary",
      {},
    );
    assert.ok(isObjectRecord(revAdminRaw) && "analytics" in revAdminRaw);
    const revAdminA = revAdminRaw as RevenueSummaryResult;
    assert.equal(revAdminA.role, "admin");
    assert.equal(revAdminA.analytics.attribution.total.dealCount, 3);
    assert.equal(revAdminA.analytics.attribution.total.wonCount, 1);
    assert.equal(revAdminA.analytics.attribution.total.lostCount, 1);
    assert.equal(revAdminA.analytics.attribution.total.openCount, 1);
    assert.equal(revAdminA.analytics.attribution.total.wonValueInr, 500000);
    assert.equal(revAdminA.analytics.attribution.total.lostValueInr, 300000);
    assert.equal(revAdminA.analytics.attribution.total.openPipelineInr, 200000);
    assert.equal(revAdminA.analytics.attribution.total.winRatePct, 50);

    assert.equal(revAdminA.analytics.attribution.sourced.wonCount, 1);
    assert.equal(revAdminA.analytics.attribution.sourced.wonValueInr, 500000);
    assert.equal(revAdminA.analytics.attribution.sourced.openPipelineInr, 200000);
    assert.equal(revAdminA.analytics.attribution.sourced.lostValueInr, 0);
    assert.equal(revAdminA.analytics.attribution.sourced.winRatePct, 100);
    assert.equal(revAdminA.analytics.attribution.sourcedShareOfWonPct, 100);

    assert.equal(revAdminA.analytics.attribution.influenced.lostCount, 1);
    assert.equal(revAdminA.analytics.attribution.influenced.lostValueInr, 300000);
    assert.equal(revAdminA.analytics.attribution.influenced.wonValueInr, 0);
    assert.equal(revAdminA.analytics.attribution.influenced.winRatePct, 0);
    assert.equal(revAdminA.analytics.attribution.influencedShareOfWonPct, 0);

    assert.equal(revAdminA.analytics.funnel.dealsTotal, 3);
    assert.equal(revAdminA.analytics.funnel.dealsWon, 1);
    assert.equal(revAdminA.analytics.funnel.dealsLost, 1);
    assert.equal(revAdminA.analytics.funnel.overallWinRatePct, 50);

    assert.deepEqual(revAdminA.analytics.lossReasons, [
      { reason: "Budget frozen until Q3", count: 1, valueInr: 300000 },
    ]);

    // Manager summary retains safe deal analytics but suppresses billing/cost data
    const revManagerRaw = await revenueExecute(
      makeCtx(clientA, "manager"),
      "summary",
      {},
    );
    assert.ok(isObjectRecord(revManagerRaw) && "analytics" in revManagerRaw);
    const revManagerA = revManagerRaw as RevenueSummaryResult;
    assert.equal(revManagerA.role, "manager");
    assert.equal(revManagerA.profitability, null);
    assert.equal(revManagerA.usageSummary, null);
    assert.equal(revManagerA.gatewayStatus, null);
    assert.equal(revManagerA.analytics.attribution.total.wonValueInr, 500000);
    assert.equal(revManagerA.analytics.attribution.total.lostValueInr, 300000);
    assert.equal(revManagerA.analytics.funnel.dealsWon, 1);
    assert.equal(revManagerA.analytics.funnel.dealsLost, 1);

    // Report generation captures won vs lost metrics; clientB stays isolated at 0
    const revReportA = expectItem(
      await revenueExecute(makeCtx(clientA), "report", {
        title: "Alpha Outcome Report",
        period: "monthly",
      }),
      "revenue.report",
    );
    const reportMetricsRaw = revReportA.data.metrics;
    assert.ok(
      isObjectRecord(reportMetricsRaw) &&
        "attribution" in reportMetricsRaw &&
        "funnel" in reportMetricsRaw,
    );
    const reportMetrics = reportMetricsRaw as RevenueAnalytics;
    assert.equal(reportMetrics.attribution.total.wonCount, 1);
    assert.equal(reportMetrics.attribution.total.lostCount, 1);
    assert.equal(reportMetrics.funnel.dealsWon, 1);
    assert.equal(reportMetrics.funnel.dealsLost, 1);

    const revAdminBRaw = await revenueExecute(makeCtx(clientB), "summary", {});
    assert.ok(isObjectRecord(revAdminBRaw) && "analytics" in revAdminBRaw);
    const revAdminB = revAdminBRaw as RevenueSummaryResult;
    assert.equal(revAdminB.analytics.attribution.total.dealCount, 0);
    assert.equal(revAdminB.analytics.attribution.total.wonValueInr, 0);
    assert.equal(revAdminB.analytics.attribution.total.lostValueInr, 0);
    assert.equal(revAdminB.analytics.funnel.dealsTotal, 0);

    // ------------------------------------------------------------------------
    // 4. Proposal cannot export unapproved
    // ------------------------------------------------------------------------
    const draftProposal = expectItemProp(
      await salesExecute(makeCtx(clientA), "proposal_generate", {
        targetId: sharedTargetId,
        dealId: isolatedDealA.id,
        documentType: "proposal",
        currency: "INR",
        lineItems: [
          {
            description: "Calibration pilot cell",
            unit: "lump sum",
            quantity: 1,
            unitPrice: 120000,
          },
        ],
      }),
      "proposal",
    );
    assert.equal(draftProposal.status, "draft");

    // Draft proposal cannot be exported
    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "proposal_export", {
          id: draftProposal.id,
          format: "markdown",
        }),
      409,
      /approval/i,
    );

    // Pending approval proposal still cannot be exported
    const propApproval = expectItemProp(
      await salesExecute(makeCtx(clientA), "proposal_request_approval", {
        id: draftProposal.id,
        audience: "client",
        note: "Review pilot pricing before release",
      }),
      "approval",
    );
    assert.equal(propApproval.status, "pending");

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "proposal_export", {
          id: draftProposal.id,
          format: "html",
        }),
      409,
      /approval/i,
    );

    // Rejected proposal cannot be exported, and manager cannot override rejection
    await salesExecute(makeCtx(clientA), "proposal_decide", {
      id: draftProposal.id,
      decision: "rejected",
      reason: "Adjust milestone payment schedule",
    });

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "proposal_export", {
          id: draftProposal.id,
          format: "json",
        }),
      409,
      /approval/i,
    );

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA, "manager"), "proposal_decide", {
          id: draftProposal.id,
          decision: "approved",
        }),
      403,
      /admin/i,
    );

    // Once approved, export succeeds cleanly with approval stamp
    const approvedProposal = expectItemProp(
      await salesExecute(makeCtx(clientA, "admin"), "proposal_decide", {
        id: draftProposal.id,
        decision: "approved",
      }),
      "proposal",
    );
    assert.equal(approvedProposal.status, "approved");

    const exportedRaw = await salesExecute(makeCtx(clientA), "proposal_export", {
      id: draftProposal.id,
      format: "markdown",
    });
    assert.ok(isObjectRecord(exportedRaw));
    const exportedMd = exportedRaw as {
      filename: string;
      content: string;
      proposal: Item;
    };
    assert.match(exportedMd.filename, /\.md$/);
    assert.match(exportedMd.content, /Approved v1/);
    assert.equal(exportedMd.proposal.status, "approved");

    // ------------------------------------------------------------------------
    // 5. Assistant meeting consent denial
    // ------------------------------------------------------------------------
    const scheduledMeeting = expectItemProp(
      await salesExecute(makeCtx(clientA), "meeting_schedule", {
        targetId: sharedTargetId,
        dealId: isolatedDealA.id,
        title: "Technical Discovery Call",
        startAt: "2026-12-22T10:00:00Z",
        durationMinutes: 45,
      }),
      "meeting",
    );
    assert.equal(scheduledMeeting.status, "scheduled");

    const tasksBeforeDeniedTranscript = items(clientA, "task").length;
    const messagesBeforeDeniedTranscript = items(clientA, "message").length;

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "transcript_analyze", {
          targetId: sharedTargetId,
          meetingId: scheduledMeeting.id,
          dealId: isolatedDealA.id,
          consentRecorded: false,
          consentBasis: "Attendee declined recording consent",
          transcript:
            "Buyer: Please send pricing options and technical specs for the robotics fixture.",
          createActionTasks: true,
          createFollowupDraft: true,
        }),
      400,
      /consent/i,
    );

    // Denied consent must not store transcripts, create tasks/drafts, or mutate meeting
    assert.equal(items(clientA, "transcript").length, 0);
    assert.equal(items(clientA, "task").length, tasksBeforeDeniedTranscript);
    assert.equal(items(clientA, "message").length, messagesBeforeDeniedTranscript);
    assert.equal(
      items(clientA, "meeting").find((m) => m.id === scheduledMeeting.id)?.status,
      "scheduled",
    );

    // Explicit consent allows transcript analysis and creates draft + tasks
    const consentedRaw = await salesExecute(
      makeCtx(clientA),
      "transcript_analyze",
      {
        targetId: sharedTargetId,
        meetingId: scheduledMeeting.id,
        dealId: isolatedDealA.id,
        consentRecorded: true,
        consentBasis: "All attendees verbally confirmed consent at call start",
        transcript:
          "Buyer: We need ISO-9001 PCB testing fixtures by Q1. Client will send Gerber files and Marvoz team will prepare revised proposal.",
        createActionTasks: true,
        assignClientTasks: true,
        createFollowupDraft: true,
      },
    );
    assert.ok(isObjectRecord(consentedRaw));
    const consentedTranscript = expectItemProp(consentedRaw, "transcript");
    const consentedDraft = expectNullableItemProp(consentedRaw, "followupDraft");
    const tasksCreatedVal = Reflect.get(consentedRaw, "tasksCreated");
    assert.ok(Array.isArray(tasksCreatedVal));
    const consentedTasks = tasksCreatedVal.map((t) =>
      expectItem(t, "tasksCreated"),
    );

    assert.equal(consentedTranscript.data.consentRecorded, true);
    assert.equal(items(clientA, "transcript").length, 1);
    assert.ok(consentedDraft);
    assert.equal(consentedDraft.status, "draft");
    assert.equal(
      items(clientA, "meeting").find((m) => m.id === scheduledMeeting.id)?.status,
      "held",
    );

    // ------------------------------------------------------------------------
    // 6. Managed cannot receive client-owned task vs assisted can
    // ------------------------------------------------------------------------
    assert.equal(service(clientA).mode, "managed");

    // In managed mode, transcript action items never assign owner='client'
    for (const t of consentedTasks) {
      assert.equal(t.data.owner, "staff");
    }

    // In managed mode, creating a client-owned follow-up task rejects (403)
    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "followup_create", {
          targetId: sharedTargetId,
          title: "Client upload CAD drawings",
          owner: "client",
          due: "2026-12-28",
          note: "Should be blocked in managed mode",
        }),
      403,
      /assisted/i,
    );

    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "activity_log", {
          targetId: sharedTargetId,
          type: "call",
          title: "Discovery recap",
          summary: "Discussed test requirements",
          followupTitle: "Client send sample board",
          followupOwner: "client",
        }),
      403,
      /assisted/i,
    );

    // Create a client portal session to verify portal enforcement across modes
    const inviteRaw = await deliveryExecute(makeCtx(clientA), "create_invite", {
      label: "Alpha Stakeholder",
      expiresInDays: 7,
      maxUses: 5,
    });
    assert.ok(isObjectRecord(inviteRaw));
    const inviteCode = Reflect.get(inviteRaw, "code");
    assert.equal(typeof inviteCode, "string");

    const redeemed = redeemPortalInvite(inviteCode as string);
    assert.equal(redeemed.ok, true);
    if (!redeemed.ok) {
      throw new Error("Expected portal invite redemption to succeed");
    }

    const managedProjection = buildClientPortalProjection(redeemed.session);
    assert.equal(managedProjection.client.mode, "managed");
    assert.equal(managedProjection.capabilities.canWorkTasks, false);
    assert.equal(managedProjection.tasks.length, 0);

    // Switch to assisted mode via delivery handler
    await deliveryExecute(makeCtx(clientA, "admin"), "set_service", {
      mode: "assisted",
    });
    assert.equal(service(clientA).mode, "assisted");

    // In assisted mode, client-owned task creation succeeds
    const clientOwnedTask = expectItemProp(
      await salesExecute(makeCtx(clientA), "followup_create", {
        targetId: sharedTargetId,
        title: "Upload Gerber & BOM files",
        owner: "client",
        due: "2026-12-28",
        note: "Needed before final quotation",
      }),
      "task",
    );
    assert.equal(clientOwnedTask.data.owner, "client");
    assert.equal(clientOwnedTask.status, "open");

    const activityClientTask = expectNullableItemProp(
      await salesExecute(makeCtx(clientA), "activity_log", {
        targetId: sharedTargetId,
        type: "call",
        title: "Kickoff alignment",
        summary: "Client will share approved vendor list",
        followupTitle: "Share approved vendor list",
        followupOwner: "client",
      }),
      "followupTask",
    );
    assert.ok(activityClientTask);
    assert.equal(activityClientTask.data.owner, "client");

    // Portal projection in assisted mode exposes client-owned tasks and allows update
    const assistedProjection = buildClientPortalProjection(redeemed.session);
    assert.equal(assistedProjection.client.mode, "assisted");
    assert.equal(assistedProjection.capabilities.canWorkTasks, true);
    assert.ok(assistedProjection.tasks.some((t) => t.id === clientOwnedTask.id));

    const portalUpdateRes = executePortalAction(redeemed.session, {
      action: "update_task",
      taskId: clientOwnedTask.id,
      status: "done",
      outcome: "Uploaded Gerber & BOM package",
    });
    assert.equal(portalUpdateRes.itemId, clientOwnedTask.id);
    const updatedClientTask = items(clientA, "task").find(
      (t) => t.id === clientOwnedTask.id,
    );
    assert.equal(updatedClientTask?.status, "done");
    assert.equal(
      updatedClientTask?.data.outcome,
      "Uploaded Gerber & BOM package",
    );

    // Switching back to managed mode immediately revokes client task operations
    await deliveryExecute(makeCtx(clientA, "admin"), "set_service", {
      mode: "managed",
    });
    assert.equal(buildClientPortalProjection(redeemed.session).tasks.length, 0);
    await assertProblem(
      () =>
        executePortalAction(redeemed.session, {
          action: "update_task",
          taskId: activityClientTask.id,
          status: "done",
        }),
      403,
      /managed/i,
    );
    await assertProblem(
      () =>
        salesExecute(makeCtx(clientA), "followup_create", {
          targetId: sharedTargetId,
          title: "Another client task after downgrade",
          owner: "client",
        }),
      403,
      /assisted/i,
    );

    // ------------------------------------------------------------------------
    // 7. Cross-engine: Radar manual evidence -> promote -> Discover score ->
    //    Command manager paid-op block & internal approval hidden from client
    // ------------------------------------------------------------------------
    const radarImportRaw = await radarExecute(
      makeCtx(clientA, "manager"),
      "import_source",
      {
        mode: "structured",
        title: "Automated PCB Fixture Tender — Delta Motors",
        type: "rfq_tender",
        organization: "Delta Motors",
        url: "https://delta-motors.example/rfq-2026",
        country: "India",
        region: "India",
        deadline: "2027-01-15",
        summary:
          "Supply and commissioning of automated PCB fixture test rigs.",
        requirements: ["Automated PCB test fixture commissioning"],
        eligibilityCriteria: ["ISO 9001 certified supplier"],
        evidenceQuote:
          "Bidder must supply turnkey automated PCB test rigs by Q1 2027.",
        estimatedValueInr: 750000,
        currency: "INR",
      },
    );
    assert.ok(isObjectRecord(radarImportRaw));
    const oppsRaw = Reflect.get(radarImportRaw, "opportunities");
    assert.ok(Array.isArray(oppsRaw) && oppsRaw.length === 1);
    const radarOpp = expectItem(oppsRaw[0], "radar.opportunity");
    assert.equal(radarOpp.data.source, "manual_import");

    const promoteRaw = await radarExecute(
      makeCtx(clientA, "manager"),
      "promote_target",
      {
        opportunityId: radarOpp.id,
        createSignal: true,
        createScore: true,
        createTask: false,
      },
    );
    assert.ok(isObjectRecord(promoteRaw));
    const promotedTargetId = Reflect.get(promoteRaw, "targetId");
    assert.equal(typeof promotedTargetId, "string");
    assert.equal(Reflect.get(promoteRaw, "createdNewTarget"), true);
    assert.ok(
      readCampaign(clientA)?.targets.some((t) => t.id === promotedTargetId),
      "Promoted target must exist on campaign",
    );

    const discoverScoreRaw = await discoverExecute(
      makeCtx(clientA, "manager"),
      "score",
      { targetId: promotedTargetId as string },
    );
    const scoredItem = expectItemProp(discoverScoreRaw, "score");
    assert.equal(scoredItem.kind, "score");
    assert.equal(scoredItem.targetId, promotedTargetId);
    assert.equal(typeof scoredItem.data.score, "number");
    assert.ok(
      (scoredItem.data.score as number) >= 0 &&
        (scoredItem.data.score as number) <= 100,
    );
    assert.ok(
      Array.isArray(scoredItem.data.reasons) &&
        scoredItem.data.reasons.length > 0,
    );

    // Command: manager can plan a paid search, cannot execute paid op directly
    const commandPlan = expectItemProp(
      await commandExecute(makeCtx(clientA, "manager"), "plan", {
        prompt: "Run radar search for PCB test fixture tenders",
        useAi: false,
      }),
      "plan",
    );
    const planOps = Reflect.get(commandPlan.data, "operations");
    assert.ok(Array.isArray(planOps));
    const paidOp = planOps.find(
      (op): op is Record<string, unknown> =>
        isObjectRecord(op) && Reflect.get(op, "op") === "radar:search",
    );
    assert.ok(paidOp && typeof paidOp.id === "string");
    assert.equal(paidOp.requiresAdmin, true);
    assert.equal(paidOp.authorizedForRequester, false);

    await assertProblem(
      () =>
        commandExecute(makeCtx(clientA, "manager"), "execute_plan", {
          planId: commandPlan.id,
          operationIds: [paidOp.id as string],
        }),
      403,
      /admin/i,
    );

    await assertProblem(
      () =>
        commandExecute(makeCtx(clientA, "manager"), "save_workflow", {
          title: "Unauthorized Paid Manager Watch",
          status: "active",
          trigger: { type: "schedule", intervalMinutes: 60 },
          steps: [
            {
              id: "step-1",
              kind: "dispatch",
              op: "discover:search",
              queryTemplate: "robotics",
            },
          ],
        }),
      403,
      /admin/i,
    );

    // Escalated internal approval cannot be self-approved by manager or exposed to client portal
    const internalApproval = expectItemProp(
      await commandExecute(makeCtx(clientA, "manager"), "escalate_plan", {
        planId: commandPlan.id,
        operationId: paidOp.id as string,
        note: "Requires admin budget sign-off",
      }),
      "approval",
    );
    assert.equal(internalApproval.data.internal, true);
    assert.equal(internalApproval.data.adminOnly, true);
    assert.equal(internalApproval.status, "pending");

    await assertProblem(
      () =>
        commandExecute(makeCtx(clientA, "manager"), "decide_approval", {
          id: internalApproval.id,
          decision: "approved",
        }),
      403,
      /admin/i,
    );

    const portalAfterInternal = buildClientPortalProjection(redeemed.session);
    assert.equal(
      portalAfterInternal.approvals.some((a) => a.id === internalApproval.id),
      false,
      "Internal approvals must never be presented to the client portal",
    );

    await assertProblem(
      () =>
        executePortalAction(redeemed.session, {
          action: "decide_approval",
          approvalId: internalApproval.id,
          decision: "approved",
        }),
      404,
      /not found/i,
    );

    // ------------------------------------------------------------------------
    // 8. Engage offline: send without authorization rejected, reply &
    //    unsubscribe pause enrollments and suppress future contact
    // ------------------------------------------------------------------------
    const dryMailbox = expectItem(
      await engageExecute(makeCtx(clientA, "admin"), "save_mailbox", {
        title: "Alpha Dry-Run Gmail",
        provider: "gmail",
        email: "outreach@alpha-dynamics.example",
        deliveryMode: "dry_run",
        liveSendingAuthorized: false,
      }),
      "engage.mailbox",
    );
    assert.equal(dryMailbox.data.deliveryMode, "dry_run");
    assert.equal(dryMailbox.data.liveSendingAuthorized, false);

    // Enabling live sending without configured credentials must fail closed (412)
    await assertProblem(
      () =>
        engageExecute(makeCtx(clientA, "admin"), "save_mailbox", {
          title: "Unauthorized Live Gmail",
          provider: "gmail",
          email: "live@alpha-dynamics.example",
          deliveryMode: "live",
          liveSendingAuthorized: true,
        }),
      412,
      /credentials/i,
    );

    const engageSeq = expectItem(
      await engageExecute(makeCtx(clientA), "save_sequence", {
        title: "Apex Outbound Sequence",
        mailboxId: dryMailbox.id,
        messageType: "outreach",
        stopOnReply: true,
        steps: [
          {
            delayDays: 0,
            channel: "email",
            subject: "PCB assembly automation for Apex Robotics",
            body: "Sharing deterministic fixtures and automated calibration capabilities.",
          },
          {
            delayDays: 3,
            channel: "email",
            subject: "Following up on PCB fixture capacity",
            body: "Checking whether your engineering team is reviewing test rigs.",
          },
        ],
      }),
      "engage.sequence",
    );

    // Manager cannot authorize automated sequence execution
    await assertProblem(
      () =>
        engageExecute(makeCtx(clientA, "manager"), "authorize_sequence", {
          sequenceId: engageSeq.id,
        }),
      403,
      /admin/i,
    );

    // Draft outreach, approve copy, then verify send_message rejects without live mailbox auth
    const engageDraft = expectItem(
      await engageExecute(makeCtx(clientA), "draft", {
        targetId: sharedTargetId,
        channel: "email",
        messageType: "outreach",
        email: "buyer@apex-robotics.example",
        subject: "Apex Robotics PCB assembly automation",
        body: "Hello, reaching out regarding automated PCB testing fixtures.",
      }),
      "engage.draft",
    );
    const engageApproval = expectItem(
      await engageExecute(makeCtx(clientA), "request_approval", {
        messageId: engageDraft.id,
      }),
      "engage.approval",
    );
    await engageExecute(makeCtx(clientA, "admin"), "decide_approval", {
      approvalId: engageApproval.id,
      decision: "approved",
    });

    await assertProblem(
      () =>
        engageExecute(makeCtx(clientA, "manager"), "send_message", {
          messageId: engageDraft.id,
          mailboxId: dryMailbox.id,
          enforceSchedule: false,
        }),
      403,
      /authorization|dry-run/i,
    );
    assert.equal(
      items(clientA, "message").find((m) => m.id === engageDraft.id)?.status,
      "draft",
    );

    // Enroll target in sequence, then ingest an unsubscribe reply
    const unsubEmail = "buyer@apex-robotics.example";
    const unsubEnrollment = expectItem(
      await engageExecute(makeCtx(clientA), "enroll_sequence", {
        sequenceId: engageSeq.id,
        targetId: sharedTargetId,
        email: unsubEmail,
        recipientName: "Apex Buyer",
      }),
      "engage.enrollment",
    );
    assert.equal(unsubEnrollment.status, "active");

    const unsubReplyRaw = await engageExecute(
      makeCtx(clientA),
      "ingest_reply",
      {
        channel: "email",
        targetId: sharedTargetId,
        mailboxId: dryMailbox.id,
        fromEmail: unsubEmail,
        fromName: "Apex Buyer",
        subject: "Re: PCB assembly automation for Apex Robotics",
        body: "Please unsubscribe me and remove my email from future outreach.",
      },
    );
    assert.ok(isObjectRecord(unsubReplyRaw));
    const unsubMsg = expectItemProp(unsubReplyRaw, "message");
    assert.equal(unsubMsg.status, "received");
    assert.equal(unsubMsg.data.intent, "unsubscribe");
    assert.equal(Reflect.get(unsubReplyRaw, "suppressed"), true);
    assert.equal(Reflect.get(unsubReplyRaw, "stoppedEnrollments"), 1);

    assert.equal(
      items(clientA, "enrollment").find((e) => e.id === unsubEnrollment.id)
        ?.status,
      "stopped_suppression",
    );

    // Suppressed address cannot be drafted or re-enrolled (global suppression)
    await assertProblem(
      () =>
        engageExecute(makeCtx(clientA), "draft", {
          targetId: sharedTargetId,
          channel: "email",
          email: unsubEmail,
          subject: "Second attempt",
          body: "Should be blocked by suppression.",
        }),
      409,
      /suppression/i,
    );
    await assertProblem(
      () =>
        engageExecute(makeCtx(clientA), "enroll_sequence", {
          sequenceId: engageSeq.id,
          targetId: sharedTargetId,
          email: unsubEmail,
        }),
      409,
      /suppression/i,
    );
    await assertProblem(
      () =>
        engageExecute(makeCtx(clientB), "draft", {
          targetId: sharedTargetId,
          channel: "email",
          email: unsubEmail,
          subject: "Cross-campaign attempt",
          body: "Should also be blocked by global unsubscribe suppression.",
        }),
      409,
      /suppression/i,
    );

    // Non-unsubscribe positive reply stops active enrollment via stop-on-reply
    const replyEmail = "procurement@delta-motors.example";
    const replyEnrollment = expectItem(
      await engageExecute(makeCtx(clientA), "enroll_sequence", {
        sequenceId: engageSeq.id,
        targetId: promotedTargetId as string,
        email: replyEmail,
        recipientName: "Delta Procurement",
      }),
      "engage.enrollment.reply",
    );
    assert.equal(replyEnrollment.status, "active");

    const posReplyRaw = await engageExecute(makeCtx(clientA), "ingest_reply", {
      channel: "email",
      targetId: promotedTargetId as string,
      mailboxId: dryMailbox.id,
      fromEmail: replyEmail,
      fromName: "Delta Procurement",
      subject: "Re: PCB assembly automation",
      body: "Sounds relevant — let's book a call Tuesday next week to review specs.",
    });
    assert.ok(isObjectRecord(posReplyRaw));
    const posMsg = expectItemProp(posReplyRaw, "message");
    assert.equal(posMsg.data.intent, "meeting");
    assert.equal(Reflect.get(posReplyRaw, "suppressed"), false);
    assert.equal(Reflect.get(posReplyRaw, "stoppedEnrollments"), 1);
    assert.equal(
      items(clientA, "enrollment").find((e) => e.id === replyEnrollment.id)
        ?.status,
      "stopped_reply",
    );

    await testGrowthOps({
      clientA,
      clientB,
      sharedTargetId,
      betaOnlyTargetId,
    });
    console.log(
      "Passed GTM isolation, knowledge, sales, revenue, mode, cross-engine and engage tests.",
    );
  } finally {
    const sql = db();
    sql
      .prepare("DELETE FROM gtm_items WHERE client_id IN (?, ?)")
      .run(clientA, clientB);
    sql
      .prepare("DELETE FROM gtm_audit WHERE client_id IN (?, ?)")
      .run(clientA, clientB);
    try {
      sql
        .prepare("DELETE FROM gtm_portal_sessions WHERE client_id IN (?, ?)")
        .run(clientA, clientB);
      sql
        .prepare("DELETE FROM gtm_portal_invites WHERE client_id IN (?, ?)")
        .run(clientA, clientB);
      sql
        .prepare("DELETE FROM gtm_delivery_audit WHERE client_id IN (?, ?)")
        .run(clientA, clientB);
    } catch {
      // Portal tables are initialized on demand; ignore if not created
    }
    try {
      sql
        .prepare(
          "DELETE FROM gtm_engage_suppressions WHERE client_id IN (?, ?) OR source_client_id IN (?, ?)",
        )
        .run(clientA, clientB, clientA, clientB);
      sql
        .prepare("DELETE FROM gtm_engage_dispatches WHERE client_id IN (?, ?)")
        .run(clientA, clientB);
      sql
        .prepare("DELETE FROM gtm_engage_inbox_dedupe WHERE client_id IN (?, ?)")
        .run(clientA, clientB);
    } catch {
      // Engage tables are initialized on demand; ignore if not created
    }
    sql
      .prepare("DELETE FROM settings WHERE name IN (?, ?, ?, ?)")
      .run(
        `campaign:${clientA}`,
        `campaign:${clientB}`,
        `gtm:service:${clientA}`,
        `gtm:service:${clientB}`,
      );
    if (priorRegistry) {
      saveSetting("campaign:__clients", priorRegistry);
    } else {
      sql
        .prepare("DELETE FROM settings WHERE name = 'campaign:__clients'")
        .run();
    }
  }
}
