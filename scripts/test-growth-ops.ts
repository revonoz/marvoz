import assert from "node:assert/strict";
import { db, saveSetting, setting } from "../src/lib/db";
import { createManagerCode } from "../src/lib/managers";
import { execute as demandExecute } from "../src/lib/gtm/demand";
import { execute as deliveryExecute } from "../src/lib/gtm/delivery";
import { dnaContext, execute as dnaExecute } from "../src/lib/gtm/dna";
import { knowledgeFor } from "../src/lib/gtm/knowledge";
import type { Context, Item, Service } from "../src/lib/gtm/model";
import { executePortalAction, redeemPortalInvite } from "../src/lib/gtm/portal";
import {
  execute as proofExecute,
  isCaseStudyLiveConsented,
} from "../src/lib/gtm/proof";
import { execute as relationshipsExecute } from "../src/lib/gtm/relationships";
import { execute as rescueExecute } from "../src/lib/gtm/rescue";
import { execute as salesExecute } from "../src/lib/gtm/sales";
import {
  Problem,
  items,
  readCampaign,
  service,
  updateCampaign,
} from "../src/lib/gtm/store";
import {
  campaignSchema,
  newTarget,
  type Campaign,
} from "../src/lib/sales/campaign";
import {
  applyPlaybookDefaultsToIntake,
  emptyIntakeAnswers,
  intakeRecordSchema,
  resolveIntakePlaybook,
} from "../src/lib/sales/onboarding";

function makeCtx(
  clientId: string,
  role: "admin" | "manager" = "admin",
  actor = role === "admin" ? "admin:test" : "mgr-test",
): Context {
  const campaign = readCampaign(clientId);
  assert.ok(campaign, `Expected campaign ${clientId} to exist`);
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

function asRecord(value: unknown, label: string): Record<string, unknown> {
  assert.ok(isObjectRecord(value), `Expected object record for ${label}`);
  return value;
}

function asArray(value: unknown, label: string): unknown[] {
  assert.ok(Array.isArray(value), `Expected array for ${label}`);
  return value;
}

function asStr(value: unknown, label: string): string {
  assert.equal(typeof value, "string", `Expected string for ${label}`);
  return String(value);
}

function asNum(value: unknown, label: string): number {
  assert.equal(typeof value, "number", `Expected number for ${label}`);
  return Number(value);
}

function expectItem(value: unknown, label: string): Item {
  const rec = asRecord(value, label);
  assert.equal(typeof rec.id, "string", `Expected Item.id for ${label}`);
  assert.equal(typeof rec.kind, "string", `Expected Item.kind for ${label}`);
  return value as Item;
}

function expectItemProp(result: unknown, key: string): Item {
  const rec = asRecord(result, `result.${key}`);
  return expectItem(Reflect.get(rec, key), key);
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

export async function testGrowthOps(fixtures: {
  clientA: string;
  clientB: string;
  sharedTargetId: string;
  betaOnlyTargetId: string;
}) {
  const { clientA, clientB, sharedTargetId, betaOnlyTargetId } = fixtures;

  const priorCampaignA = setting<{ revision?: number; value?: Campaign }>(
    `campaign:${clientA}`,
  );
  const priorCampaignB = setting<{ revision?: number; value?: Campaign }>(
    `campaign:${clientB}`,
  );
  const priorServiceA = setting<Service>(`gtm:service:${clientA}`);
  const priorServiceB = setting<Service>(`gtm:service:${clientB}`);
  const createdCollabIds: string[] = [];
  const createdManagerIds: string[] = [];
  const freshTargetId = "growth-ops-fresh-target";

  try {
    updateCampaign(clientA, (cur) => {
      if (cur.targets.some((t) => t.id === freshTargetId)) return cur;
      return {
        ...cur,
        targets: [
          ...cur.targets,
          newTarget(
            freshTargetId,
            "Zenith MedDevices",
            "https://zenith-meddevices.example",
            "Automated diagnostic assembly fixtures",
          ),
        ],
      };
    });
    // ------------------------------------------------------------------------
    // 1. Non-engineering playbook & legacy intake compatibility
    // ------------------------------------------------------------------------
    const legacyBase = emptyIntakeAnswers({
      companyName: "Beta Health Systems",
      website: "https://beta-health.example",
    });
    const legacyAnswersRaw: Record<string, unknown> = {
      ...legacyBase,
      company: {
        ...legacyBase.company,
        industry: "Healthcare & Hospital Diagnostics",
        primaryOffer:
          "HIPAA-compliant hospital diagnostic triage and clinic patient intake software",
        problemSolved:
          "Manual diagnostic routing delays clinic turnaround and clinician handoffs.",
        engagementModel: "Annual SaaS + implementation",
        averageDealSize: "INR 12,00,000",
        grossMarginPct: "78%",
      },
      icp: {
        ...legacyBase.icp,
        targetIndustries: "Multi-specialty Hospitals, Diagnostic Clinics",
        targetGeographies: "India, UAE",
        decisionMakers:
          "Chief Medical Officer, CIO, Hospital Operations Director",
      },
      commercial: {
        ...legacyBase.commercial,
        preferredModel: "monthly_retainer",
        proposedFeeOrRetainer: "INR 1,80,000/month private retainer",
        monthlyOperatingCap: "INR 45,000",
        billingContact: "cfo@beta-health.example",
        submitterName: "Dr. Rao",
        authorizedSignoff: true,
      },
    };
    delete legacyAnswersRaw.playbookId;
    delete legacyAnswersRaw.secondaryPlaybookIds;
    delete legacyAnswersRaw.industryResponses;

    const parsedLegacyIntake = intakeRecordSchema.parse({
      submittedAt: "2026-12-01T10:00:00Z",
      status: "reviewed",
      answers: legacyAnswersRaw,
    });
    assert.equal(parsedLegacyIntake.answers.playbookId, undefined);

    const detected = resolveIntakePlaybook(parsedLegacyIntake.answers);
    assert.equal(detected.primaryId, "healthcare");

    const appliedLegacy = applyPlaybookDefaultsToIntake(
      parsedLegacyIntake.answers,
      "healthcare",
      [],
      false,
    );
    assert.equal(appliedLegacy.playbookId, "healthcare");
    assert.equal(
      appliedLegacy.company.primaryOffer,
      "HIPAA-compliant hospital diagnostic triage and clinic patient intake software",
    );
    assert.match(appliedLegacy.signals.buyingTriggers, /hospital|nabh|hipaa/i);

    const campaignB = readCampaign(clientB);
    assert.ok(campaignB);
    const validatedCampaignB = campaignSchema.parse({
      ...campaignB,
      intake: parsedLegacyIntake,
    });
    saveSetting(`campaign:${clientB}`, {
      revision: (priorCampaignB?.revision ?? 0) + 1,
      value: validatedCampaignB,
    });

    // ------------------------------------------------------------------------
    // 2. Draft vs approved DNA effect (dnaContext, knowledgeFor, Demand, Rescue)
    // ------------------------------------------------------------------------
    const prefillRaw = await dnaExecute(makeCtx(clientB, "admin"), "prefill", {});
    const draftDna = expectItemProp(prefillRaw, "item");
    assert.equal(draftDna.kind, "business_dna");
    assert.equal(draftDna.status, "draft");
    assert.equal(draftDna.data.playbookId, "healthcare");

    // Private commercial constraints stay admin-only
    const commItemsB = items(clientB, "dna_commercial");
    assert.equal(commItemsB.length, 1);
    assert.equal(commItemsB[0].data.adminOnly, true);

    const mgrDnaSummary = asRecord(
      await dnaExecute(makeCtx(clientB, "manager"), "summary", {}),
      "dna.manager.summary",
    );
    assert.equal(mgrDnaSummary.commercial, null);
    await assertProblem(
      () =>
        dnaExecute(makeCtx(clientB, "manager"), "save_commercial", {
          proposedFeeOrRetainer: "INR 99,000",
        }),
      403,
      /admin/i,
    );

    // Draft DNA must NOT enter dnaContext, knowledgeFor, campaign sync, or client sharing
    assert.equal(dnaContext(clientB), "");
    assert.doesNotMatch(
      knowledgeFor(clientB, "hospital diagnostic triage"),
      /Business DNA/i,
    );
    await assertProblem(
      () => dnaExecute(makeCtx(clientB, "admin"), "sync_campaign", {}),
      400,
      /approve/i,
    );
    await assertProblem(
      () =>
        dnaExecute(makeCtx(clientB, "admin"), "share_client", {
          mode: "report",
        }),
      400,
      /approve/i,
    );

    const betaDeal = expectItemProp(
      await salesExecute(makeCtx(clientB), "deal_save", {
        targetId: betaOnlyTargetId,
        title: "Hospital Diagnostic Triage Pilot",
        status: "qualified",
        value: 450000,
        source: "outbound",
        attribution: "sourced",
      }),
      "deal",
    );

    const draftDemandSummary = asRecord(
      await demandExecute(makeCtx(clientB), "summary", {}),
      "demand.draft.summary",
    );
    assert.notEqual(
      asRecord(draftDemandSummary.dna, "demand.draft.dna").status,
      "approved",
    );

    const draftRescuePlan = asRecord(
      await rescueExecute(makeCtx(clientB), "plan_generate", {
        dealId: betaDeal.id,
        includeGapSteps: false,
      }),
      "rescue.draft.plan",
    );
    assert.equal(draftRescuePlan.stagesSource, "default");

    // Approve DNA -> downstream modules immediately consume non-financial DNA only
    const approveRaw = await dnaExecute(makeCtx(clientB, "admin"), "approve", {
      note: "Approved healthcare DNA",
      syncCampaign: true,
    });
    const approvedDna = expectItemProp(approveRaw, "item");
    assert.equal(approvedDna.status, "approved");

    const activeDnaText = dnaContext(clientB);
    assert.match(activeDnaText, /Business DNA \(Healthcare\)/);
    assert.match(activeDnaText, /HIPAA-compliant hospital diagnostic triage/);
    assert.doesNotMatch(activeDnaText, /1,80,000|78%|cfo@beta-health/);

    const knowledgePromptB = knowledgeFor(clientB, "hospital diagnostic triage");
    assert.match(knowledgePromptB, /Business DNA \(Healthcare\)/);
    assert.doesNotMatch(knowledgePromptB, /1,80,000|cfo@beta-health/);

    assert.equal(
      readCampaign(clientB)?.offer,
      "HIPAA-compliant hospital diagnostic triage and clinic patient intake software",
    );

    const approvedDemandRefresh = asRecord(
      await demandExecute(makeCtx(clientB), "refresh", {
        targetId: betaOnlyTargetId,
      }),
      "demand.approved.refresh",
    );
    const refreshedItems = asArray(
      approvedDemandRefresh.items,
      "demand.approved.items",
    );
    assert.equal(refreshedItems.length, 1);
    const betaOpp = expectItem(refreshedItems[0], "demand.betaOpp");
    assert.equal(
      asRecord(betaOpp.data.dnaAlignment, "betaOpp.dnaAlignment").dnaStatus,
      "approved",
    );

    const approvedRescuePlanRaw = asRecord(
      await rescueExecute(makeCtx(clientB), "plan_generate", {
        dealId: betaDeal.id,
        overwrite: true,
        includeGapSteps: false,
      }),
      "rescue.approved.plan",
    );
    assert.equal(approvedRescuePlanRaw.stagesSource, "approved_dna");
    const approvedRescuePlan = expectItemProp(approvedRescuePlanRaw, "plan");
    const hcSteps = asArray(approvedRescuePlan.data.steps, "hc.steps");
    assert.ok(
      hcSteps.some(
        (s) => asRecord(s, "hc.step").stage === "Operational / Clinical Intro",
      ),
    );

    // Revoking approval immediately withdraws dnaContext
    await dnaExecute(makeCtx(clientB, "admin"), "revoke_approval", {
      reason: "Updating compliance guardrails",
    });
    assert.equal(dnaContext(clientB), "");

    // ------------------------------------------------------------------------
    // 3. Opportunity hypothesis vs validation (demand.ts)
    // ------------------------------------------------------------------------
    // Earlier unsubscribe reply + lost deal on sharedTargetId must stay surfaced as automatic disconfirmations
    const sharedRefreshRaw = asRecord(
      await demandExecute(makeCtx(clientA), "refresh", {
        targetId: sharedTargetId,
      }),
      "demand.shared.refresh",
    );
    const sharedItems = asArray(sharedRefreshRaw.items, "demand.shared.items");
    assert.equal(sharedItems.length, 1);
    const sharedOpp = expectItem(sharedItems[0], "demand.sharedOpp");
    const sharedDisconfirmations = asArray(
      sharedOpp.data.disconfirmations,
      "shared.disconfirmations",
    );
    assert.ok(
      sharedDisconfirmations.some((entry) => {
        const rec = asRecord(entry, "shared.disconfirmation");
        return (
          rec.automatic === true &&
          rec.source === "engage:inbox" &&
          rec.category === "wrong_timing" &&
          rec.penalty === 20
        );
      }),
      "Expected earlier unsubscribe reply on sharedTargetId to preserve automatic disconfirmation",
    );
    assert.ok(
      asArray(sharedOpp.data.hypotheses, "shared.hypotheses").every(
        (h) => asRecord(h, "shared.hypothesis").status === "disconfirmed",
      ),
    );

    // Fresh target with zero prior signals/replies starts with clean unverified hypotheses
    const loggedDemandRaw = await demandExecute(makeCtx(clientA), "log_event", {
      targetId: freshTargetId,
      title: "ISO 13485 automated QA cutoff at Zenith MedDevices",
      pattern: "regulatory_deadlines",
      observedAt: "2026-12-10",
      deadlineDate: "2027-02-15",
      prepLeadDays: 30,
      source: "Trade compliance bulletin",
      evidence:
        "Zenith MedDevices published a Q1 2027 automated diagnostic test compliance RFQ.",
      budgetSignal: "Q1 QA automation capex approved",
      outsourcingSignal: "External vendor RFQ issued",
    });
    const oppDna = expectItemProp(loggedDemandRaw, "opportunityDna");
    assert.equal(oppDna.status, "open");

    const observedFacts = asArray(oppDna.data.observedFacts, "observedFacts");
    const initialHypotheses = asArray(oppDna.data.hypotheses, "hypotheses");
    const initialValidation = asRecord(oppDna.data.validation, "validation");
    const initialCalendar = asRecord(oppDna.data.calendarEntry, "calendarEntry");
    const initialDisconfirmations = asArray(
      oppDna.data.disconfirmations,
      "initial.disconfirmations",
    );
    const initialScore = asNum(
      asRecord(oppDna.data.corroboration, "corroboration").score,
      "corroboration.score",
    );

    assert.ok(observedFacts.length >= 1);
    assert.ok(initialHypotheses.length >= 1);
    assert.equal(initialDisconfirmations.length, 0);
    assert.ok(
      initialHypotheses.every(
        (h) => asRecord(h, "hypothesis").status === "unverified",
      ),
    );
    assert.equal(initialValidation.status, "pending");
    assert.equal(initialValidation.dealId, "");
    assert.equal(initialValidation.taskId, "");
    assert.equal(initialValidation.proposalId, "");
    assert.equal(initialCalendar.expectedDate, "2027-02-15");

    const disconfirmedRaw = await demandExecute(
      makeCtx(clientA),
      "add_disconfirmation",
      {
        id: oppDna.id,
        category: "wrong_timing",
        reason: "Internal QA lead requested a two-week onboarding deferral",
      },
    );
    const disconfirmedOpp = expectItemProp(disconfirmedRaw, "opportunityDna");
    const disconfirmations = asArray(
      disconfirmedOpp.data.disconfirmations,
      "disconfirmations",
    );
    const disconfirmedScore = asNum(
      asRecord(disconfirmedOpp.data.corroboration, "disconfirmed.corroboration")
        .score,
      "disconfirmed.score",
    );
    assert.ok(
      disconfirmations.some((entry) => {
        const rec = asRecord(entry, "disconfirmation");
        return (
          rec.automatic === false &&
          rec.category === "wrong_timing" &&
          rec.penalty === 20
        );
      }),
    );
    assert.ok(disconfirmedScore < initialScore);

    // Client-owned task blocked in managed mode during validation
    await assertProblem(
      () =>
        demandExecute(makeCtx(clientA), "validate", {
          id: oppDna.id,
          createTask: true,
          taskOwner: "client",
        }),
      403,
      /assisted/i,
    );

    const validatedRaw = await demandExecute(makeCtx(clientA), "validate", {
      id: oppDna.id,
      note: "VP Engineering confirmed Q1 QA compliance pilot scope",
      createTask: true,
      taskOwner: "staff",
      promoteToSales: true,
      dealTitle: "Zenith QA Compliance Pilot",
      dealValue: 350000,
      prepareRoomHandoff: true,
    });
    const validatedOpp = expectItemProp(validatedRaw, "opportunityDna");
    const validatedTask = expectItemProp(validatedRaw, "task");
    const validatedDeal = expectItemProp(validatedRaw, "deal");
    const validatedProposal = expectItemProp(validatedRaw, "proposal");

    assert.equal(validatedOpp.status, "validated");
    assert.equal(
      asRecord(validatedOpp.data.validation, "validated.validation").status,
      "validated",
    );
    assert.ok(
      asArray(validatedOpp.data.hypotheses, "validated.hypotheses").every(
        (h) => asRecord(h, "validated.hypothesis").status === "validated",
      ),
    );
    assert.equal(validatedTask.data.owner, "staff");
    assert.equal(validatedDeal.status, "qualified");
    assert.equal(validatedDeal.data.source, "demand_engine");
    assert.equal(validatedProposal.status, "draft");
    assert.equal(validatedProposal.data.roomCandidate, true);
    assert.doesNotMatch(
      asStr(validatedProposal.data.text, "validatedProposal.text"),
      /onboarding deferral/i,
    );

    // Unlinked market rumor cannot promote to Sales and can be rejected with revisit task
    const marketEventRaw = await demandExecute(makeCtx(clientA), "log_event", {
      title: "Unconfirmed line expansion rumor",
      pattern: "hiring_outsourcing",
      source: "Trade forum",
      evidence:
        "Anonymous post citing potential vendor search without buyer name.",
    });
    const marketOpp = expectItemProp(marketEventRaw, "opportunityDna");

    await assertProblem(
      () =>
        demandExecute(makeCtx(clientA), "validate", {
          id: marketOpp.id,
          promoteToSales: true,
        }),
      400,
      /target/i,
    );

    const rejectedRaw = await demandExecute(makeCtx(clientA), "reject", {
      id: marketOpp.id,
      category: "no_budget",
      reason: "No confirmed budget owner or RFQ",
      createFollowUpTask: true,
      revisitDate: "2027-03-01",
    });
    const rejectedOpp = expectItemProp(rejectedRaw, "opportunityDna");
    const revisitTask = expectItemProp(rejectedRaw, "task");
    assert.equal(rejectedOpp.status, "rejected");
    assert.equal(
      asRecord(rejectedOpp.data.validation, "rejected.validation").roomReady,
      false,
    );
    assert.ok(
      asArray(rejectedOpp.data.hypotheses, "rejected.hypotheses").every(
        (h) => asRecord(h, "rejected.hypothesis").status === "disconfirmed",
      ),
    );
    assert.equal(revisitTask.status, "open");

    // ------------------------------------------------------------------------
    // 4. Relationship consent & tenant boundary (relationships.ts)
    // ------------------------------------------------------------------------
    const connectorRes = await relationshipsExecute(
      makeCtx(clientA),
      "contact_save",
      {
        name: "Nikhil Verma",
        organization: "MedTech Alliance",
        role: "Advisor",
        contactType: "connector",
        targetId: freshTargetId,
        introPermission: "unknown",
        source: "linkedin",
        evidence: "Co-presented with Zenith MedDevices VP Engineering",
      },
    );
    const connector = expectItemProp(connectorRes, "contact");

    const introEventRes = await relationshipsExecute(
      makeCtx(clientA),
      "intro_draft",
      {
        targetId: freshTargetId,
        introducerNodeId: `net:${connector.id}`,
        introducerLabel: "Nikhil Verma",
        introducerItemId: connector.id,
        pathSummary: "Alpha Dynamics -> Nikhil Verma -> Zenith MedDevices",
        draftKind: "warm_intro",
      },
    );
    const introEvent = expectItemProp(introEventRes, "event");
    assert.equal(introEvent.status, "permission_pending");

    // Warm intro handoff blocked while connector permission is unknown
    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA), "handoff_draft", {
          eventId: introEvent.id,
          channel: "email",
          messageType: "introduction",
          draftKind: "warm_intro",
          subject: "Quick intro to Zenith MedDevices",
          body: "Hi Nikhil, could you please forward this note to Zenith MedDevices?",
        }),
      409,
      /authorized/i,
    );

    // Declined connector permission blocks both intro_draft and handoff_draft
    await relationshipsExecute(makeCtx(clientA), "contact_permission", {
      itemKind: "relationship_contact",
      id: connector.id,
      introPermission: "declined",
      permissionEvidence: "Connector prefers not to introduce right now",
    });
    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA), "intro_draft", {
          targetId: freshTargetId,
          introducerNodeId: `net:${connector.id}`,
          introducerLabel: "Nikhil Verma",
          introducerItemId: connector.id,
          pathSummary: "Alpha -> Nikhil Verma -> Zenith MedDevices",
          draftKind: "warm_intro",
        }),
      409,
      /declined/i,
    );
    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA), "handoff_draft", {
          eventId: introEvent.id,
          channel: "email",
          messageType: "introduction",
          draftKind: "warm_intro",
          subject: "Quick intro to Zenith MedDevices",
          body: "Hi Nikhil, could you please forward this note to Zenith MedDevices?",
        }),
      409,
      /declined/i,
    );

    // Foreign-tenant contact_permission attempt rejects 404
    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientB, "admin"), "contact_permission", {
          itemKind: "relationship_contact",
          id: connector.id,
          introPermission: "authorized",
          permissionEvidence: "Cross-tenant authorization attempt",
        }),
      404,
      /not found/i,
    );

    // Authorizing connector unlocks warm_intro draft handoff
    await relationshipsExecute(makeCtx(clientA), "contact_permission", {
      itemKind: "relationship_contact",
      id: connector.id,
      introPermission: "authorized",
      permissionEvidence: "Connector agreed by email on 2026-12-12",
    });
    const warmDraftRes = await relationshipsExecute(
      makeCtx(clientA),
      "handoff_draft",
      {
        eventId: introEvent.id,
        channel: "email",
        messageType: "introduction",
        draftKind: "warm_intro",
        subject: "Forwardable intro note for Zenith MedDevices",
        body: "Hi Nikhil, thanks for offering to connect us with Zenith MedDevices.",
      },
    );
    const warmDraft = expectItemProp(warmDraftRes, "draft");
    assert.equal(warmDraft.status, "draft");

    // Multi-client collaboration tenant boundary + dual consent + admin review
    const otherMgr = createManagerCode({ label: "Beta Dedicated Manager" });
    createdManagerIds.push(otherMgr.manager.id);
    await deliveryExecute(makeCtx(clientB, "admin"), "set_service", {
      managerIds: [otherMgr.manager.id],
    });

    await assertProblem(
      () =>
        relationshipsExecute(
          makeCtx(clientA, "manager", "mgr-test"),
          "collab_propose",
          {
            title: "Joint MedTech Briefing",
            summary:
              "Co-hosted technical session for hospital procurement teams.",
            collaborationType: "co_sell",
            partnerClientIds: [clientB],
            initialConsent: true,
            consentEvidence: "Alpha written approval 2026-12-12",
          },
        ),
      403,
      /not accessible/i,
    );

    const mgrSummaryA = asRecord(
      await relationshipsExecute(
        makeCtx(clientA, "manager", "mgr-test"),
        "summary",
        {},
      ),
      "rel.mgrSummary",
    );
    const accessibleClients = asArray(
      mgrSummaryA.accessibleClients,
      "rel.accessibleClients",
    );
    assert.ok(
      !accessibleClients.some(
        (c) => asRecord(c, "accessibleClient").id === clientB,
      ),
    );

    const proposeRes = asRecord(
      await relationshipsExecute(makeCtx(clientA, "admin"), "collab_propose", {
        title: "Joint MedTech Briefing",
        summary: "Co-hosted technical session for hospital procurement teams.",
        collaborationType: "co_sell",
        partnerClientIds: [clientB],
        initialConsent: true,
        consentEvidence: "Alpha written approval 2026-12-12",
      }),
      "rel.collab_propose",
    );
    const proposedCollab = asRecord(
      proposeRes.collaboration,
      "proposed.collaboration",
    );
    const collabId = asStr(proposedCollab.id, "collabId");
    createdCollabIds.push(collabId);
    assert.equal(proposedCollab.status, "awaiting_consent");

    const collabEventA = items(clientA, "relationship_event").find(
      (i) => i.data.collabId === collabId,
    );
    assert.ok(collabEventA);

    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA, "admin"), "collab_admin_review", {
          collabId,
          decision: "approved",
          conflictChecked: true,
          confidentialityChecked: true,
          reviewerNote: "Attempting approval before partner consent",
        }),
      409,
      /consent/i,
    );

    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA, "admin"), "handoff_task", {
          eventId: collabEventA.id,
          title: "Prepare joint webinar outline",
          owner: "staff",
        }),
      409,
      /approved/i,
    );

    // Manager on clientA cannot record consent for partner clientB
    await assertProblem(
      () =>
        relationshipsExecute(
          makeCtx(clientA, "manager", "mgr-test"),
          "collab_consent",
          {
            collabId,
            participantClientId: clientB,
            decision: "consented",
            consentEvidence: "Attempted cross-tenant consent",
          },
        ),
      403,
      /workspace/i,
    );

    const betaConsentRes = asRecord(
      await relationshipsExecute(makeCtx(clientB, "admin"), "collab_consent", {
        collabId,
        decision: "consented",
        consentEvidence: "Beta written consent 2026-12-12",
      }),
      "rel.betaConsent",
    );
    assert.equal(
      asRecord(betaConsentRes.collaboration, "beta.collaboration").status,
      "awaiting_admin_review",
    );

    await assertProblem(
      () =>
        relationshipsExecute(
          makeCtx(clientA, "manager", "mgr-test"),
          "collab_admin_review",
          {
            collabId,
            decision: "approved",
            conflictChecked: true,
            confidentialityChecked: true,
            reviewerNote: "Manager cannot approve",
          },
        ),
      403,
      /admin/i,
    );

    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA, "admin"), "collab_admin_review", {
          collabId,
          decision: "approved",
          conflictChecked: false,
          confidentialityChecked: true,
          reviewerNote: "Missing conflict check",
        }),
      400,
      /conflict/i,
    );

    const approvedCollabRes = asRecord(
      await relationshipsExecute(
        makeCtx(clientA, "admin"),
        "collab_admin_review",
        {
          collabId,
          decision: "approved",
          conflictChecked: true,
          confidentialityChecked: true,
          reviewerNote: "Conflict and confidentiality checks verified",
        },
      ),
      "rel.approvedCollab",
    );
    assert.equal(
      asRecord(approvedCollabRes.collaboration, "approved.collaboration")
        .status,
      "approved",
    );

    const collabTaskRes = await relationshipsExecute(
      makeCtx(clientA, "admin"),
      "handoff_task",
      {
        eventId: collabEventA.id,
        title: "Prepare joint webinar outline",
        owner: "staff",
      },
    );
    expectItemProp(collabTaskRes, "task");

    // Partner revoking consent invalidates approval and blocks further handoffs
    const revokedCollabRes = asRecord(
      await relationshipsExecute(makeCtx(clientB, "admin"), "collab_consent", {
        collabId,
        decision: "revoked",
        consentEvidence: "Beta legal paused co-marketing",
      }),
      "rel.revokedCollab",
    );
    const revokedCollab = asRecord(
      revokedCollabRes.collaboration,
      "revoked.collaboration",
    );
    assert.equal(revokedCollab.status, "revoked");
    assert.equal(
      asRecord(revokedCollab.adminReview, "revoked.adminReview").status,
      "pending",
    );

    await assertProblem(
      () =>
        relationshipsExecute(makeCtx(clientA, "admin"), "handoff_task", {
          eventId: collabEventA.id,
          title: "Post-revocation handoff",
          owner: "staff",
        }),
      409,
      /approved/i,
    );

    // ------------------------------------------------------------------------
    // 5. Proof export consent rejection (proof.ts + portal.ts)
    // ------------------------------------------------------------------------
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_portfolio", {
          format: "markdown",
        }),
      400,
      /no published/i,
    );

    const genProofRes = asRecord(
      await proofExecute(makeCtx(clientA), "generate_asset", {
        assetType: "case_study",
        title: "Alpha PCB Automation Case Study",
        anonymizeClient: false,
      }),
      "proof.generate_asset",
    );
    const assetId = asStr(genProofRes.assetId, "assetId");

    // Draft proof cannot be exported
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_asset", {
          id: assetId,
          format: "markdown",
        }),
      403,
      /drafts cannot be exported|published/i,
    );

    // Staff-approved proof without client consent cannot be published or exported
    await proofExecute(makeCtx(clientA), "approve_asset", {
      id: assetId,
      reviewNote: "Evidence checked by staff",
    });
    await assertProblem(
      () => proofExecute(makeCtx(clientA), "publish_asset", { id: assetId }),
      403,
      /consent/i,
    );
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_asset", {
          id: assetId,
          format: "markdown",
        }),
      403,
      /published/i,
    );

    // Pending portal consent request still blocks publish/export; internal staff approval bypass fails closed
    const reqConsent1 = asRecord(
      await proofExecute(makeCtx(clientA), "request_consent", {
        id: assetId,
        note: "Please approve external case study copy",
        createTrackingTask: false,
      }),
      "proof.request_consent.1",
    );
    const approvalId1 = asStr(reqConsent1.approvalId, "approvalId1");

    await deliveryExecute(makeCtx(clientA, "admin"), "resolve_approval", {
      id: approvalId1,
      status: "approved",
      staffResolution: "Attempting internal bypass",
    });
    await assertProblem(
      () => proofExecute(makeCtx(clientA), "publish_asset", { id: assetId }),
      403,
      /staff|portal|client/i,
    );

    // Create portal invite -> client rejects consent -> publish/export blocked
    const inviteRes = asRecord(
      await deliveryExecute(makeCtx(clientA, "admin"), "create_invite", {
        label: "Alpha Proof Signer",
        expiresInDays: 7,
        maxUses: 5,
      }),
      "delivery.create_invite",
    );
    const redeemed = redeemPortalInvite(asStr(inviteRes.code, "invite.code"));
    assert.equal(redeemed.ok, true);
    if (!redeemed.ok) throw new Error("Expected portal invite to redeem");

    await proofExecute(makeCtx(clientA), "update_asset", {
      id: assetId,
      title: "Anonymized PCB Automation Case Study",
      text: "Verified pilot metrics from an industrial PCB manufacturer engagement.",
      anonymizeClient: true,
    });
    await proofExecute(makeCtx(clientA), "approve_asset", {
      id: assetId,
      reviewNote: "Anonymized copy approved",
    });
    const reqConsent2 = asRecord(
      await proofExecute(makeCtx(clientA), "request_consent", {
        id: assetId,
        note: "Approve anonymized version",
        createTrackingTask: false,
      }),
      "proof.request_consent.2",
    );
    const approvalId2 = asStr(reqConsent2.approvalId, "approvalId2");

    executePortalAction(redeemed.session, {
      action: "decide_approval",
      approvalId: approvalId2,
      decision: "rejected",
      reason: "Include source reference label",
    });
    await assertProblem(
      () => proofExecute(makeCtx(clientA), "publish_asset", { id: assetId }),
      403,
      /rejected/i,
    );
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_asset", {
          id: assetId,
          format: "markdown",
        }),
      403,
      /published/i,
    );

    // Client approves revised version -> publish & export succeed; editing or revoking invalidates export
    await proofExecute(makeCtx(clientA), "update_asset", {
      id: assetId,
      title: "Anonymized PCB Automation Case Study (Cited)",
      text: "Verified pilot metrics from an industrial PCB manufacturer engagement with CRM source citation.",
      anonymizeClient: true,
    });
    await proofExecute(makeCtx(clientA), "approve_asset", {
      id: assetId,
      reviewNote: "Citation added",
    });
    const reqConsent3 = asRecord(
      await proofExecute(makeCtx(clientA), "request_consent", {
        id: assetId,
        note: "Approve cited anonymized case study",
        createTrackingTask: false,
      }),
      "proof.request_consent.3",
    );
    const approvalId3 = asStr(reqConsent3.approvalId, "approvalId3");

    executePortalAction(redeemed.session, {
      action: "decide_approval",
      approvalId: approvalId3,
      decision: "approved",
      reason: "Approved for external decks",
    });
    await proofExecute(makeCtx(clientA), "publish_asset", { id: assetId });

    const publishedCaseStudy = items(clientA, "case_study").find(
      (i) => i.id === assetId,
    );
    assert.ok(publishedCaseStudy);
    assert.equal(isCaseStudyLiveConsented(clientA, publishedCaseStudy), true);

    const exportRes = asRecord(
      await proofExecute(makeCtx(clientA), "export_asset", {
        id: assetId,
        format: "markdown",
      }),
      "proof.export_asset",
    );
    const exportObj = asRecord(exportRes.export, "export");
    assert.equal(exportObj.consentMethod, "portal_client");
    assert.match(
      asStr(exportObj.content, "export.content"),
      /Consent provenance: portal_client/,
    );

    // Editing published content immediately invalidates consent and blocks export
    await proofExecute(makeCtx(clientA), "update_asset", {
      id: assetId,
      title: "Anonymized PCB Automation Case Study (Edited)",
      text: "Post-publish modified text that lacks consent for the new hash.",
      anonymizeClient: true,
    });
    const invalidatedCaseStudy = items(clientA, "case_study").find(
      (i) => i.id === assetId,
    );
    assert.ok(invalidatedCaseStudy);
    assert.equal(invalidatedCaseStudy.status, "draft");
    assert.equal(
      invalidatedCaseStudy.data.consentStatus,
      "invalidated_by_revision",
    );
    assert.equal(isCaseStudyLiveConsented(clientA, invalidatedCaseStudy), false);
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_asset", {
          id: assetId,
          format: "markdown",
        }),
      403,
      /published/i,
    );

    // Manager cannot attest external consent; admin attestation + revoke_consent enforces takedown
    await proofExecute(makeCtx(clientA), "approve_asset", { id: assetId });
    await assertProblem(
      () =>
        proofExecute(
          makeCtx(clientA, "manager"),
          "record_external_consent",
          {
            id: assetId,
            adminAttested: true,
            consenterName: "A. Mehta",
            consenterTitle: "VP Ops",
            evidenceType: "signed_email",
            evidenceRef: "Email dated 2026-12-14",
            consentDate: "2026-12-14",
            scope: {
              allowName: false,
              allowMetrics: true,
              allowQuote: false,
              allowExternalPublish: true,
              channels: ["sales_deck"],
            },
          },
        ),
      403,
      /admin/i,
    );
    await proofExecute(makeCtx(clientA, "admin"), "record_external_consent", {
      id: assetId,
      adminAttested: true,
      consenterName: "A. Mehta",
      consenterTitle: "VP Ops",
      evidenceType: "signed_email",
      evidenceRef: "Email dated 2026-12-14",
      consentDate: "2026-12-14",
      scope: {
        allowName: false,
        allowMetrics: true,
        allowQuote: false,
        allowExternalPublish: true,
        channels: ["sales_deck"],
      },
    });
    await proofExecute(makeCtx(clientA), "publish_asset", { id: assetId });
    await proofExecute(makeCtx(clientA), "revoke_consent", {
      id: assetId,
      reason: "Client requested pause on public deck",
    });
    await assertProblem(
      () =>
        proofExecute(makeCtx(clientA), "export_asset", {
          id: assetId,
          format: "markdown",
        }),
      403,
      /published/i,
    );

    // ------------------------------------------------------------------------
    // 6. Rescue plan ownership in managed vs assisted (rescue.ts)
    // ------------------------------------------------------------------------
    assert.equal(service(clientA).mode, "managed");
    const rescueDeal = expectItemProp(
      await salesExecute(makeCtx(clientA), "deal_save", {
        targetId: freshTargetId,
        title: "Zenith Turnkey Test Bench Rescue Deal",
        status: "proposal",
        value: 280000,
        source: "outbound",
        attribution: "sourced",
      }),
      "deal",
    );

    await rescueExecute(makeCtx(clientA), "assess_deal", {
      dealId: rescueDeal.id,
      dimensions: {
        technical_fit: {
          status: "gap",
          note: "Needs lab safety validation",
        },
      },
    });

    const managedPlanRes = await rescueExecute(
      makeCtx(clientA),
      "plan_generate",
      {
        dealId: rescueDeal.id,
        includeGapSteps: true,
        overwrite: true,
      },
    );
    const managedPlan = expectItemProp(managedPlanRes, "plan");
    const managedSteps = asArray(managedPlan.data.steps, "managed.steps");
    assert.ok(managedSteps.length >= 5);
    assert.ok(
      managedSteps.every((s) => asRecord(s, "managed.step").owner !== "client"),
    );
    const managedTechStepRaw = managedSteps.find(
      (s) =>
        asRecord(s, "managed.step").stage === "Technical & Proof Validation" &&
        asStr(asRecord(s, "managed.step").title, "step.title").startsWith(
          "Technical & Proof Validation",
        ),
    );
    const managedTechStep = asRecord(managedTechStepRaw, "managedTechStep");
    assert.equal(managedTechStep.owner, "joint");
    const managedGapTechStepRaw = managedSteps.find((s) =>
      asStr(asRecord(s, "managed.gapStep").title, "gapStep.title").includes(
        "technical fit",
      ),
    );
    const managedGapTechStep = asRecord(
      managedGapTechStepRaw,
      "managedGapTechStep",
    );
    assert.equal(managedGapTechStep.owner, "marvoz");

    // Client-owned tasks blocked in managed mode (both create and update)
    await assertProblem(
      () =>
        rescueExecute(makeCtx(clientA), "task_create", {
          dealId: rescueDeal.id,
          title: "Client upload plant spec",
          owner: "client",
          note: "Blocked in managed mode",
        }),
      403,
      /assisted/i,
    );
    const staffRescueTask = expectItemProp(
      await rescueExecute(makeCtx(clientA), "task_create", {
        dealId: rescueDeal.id,
        title: "Marvoz prepare technical proof pack",
        owner: "staff",
        note: "Assigned to Marvoz staff",
        mutualPlanId: managedPlan.id,
        stepId: asStr(managedTechStep.id, "managedTechStep.id"),
      }),
      "task",
    );
    await assertProblem(
      () =>
        rescueExecute(makeCtx(clientA), "task_update", {
          taskId: staffRescueTask.id,
          owner: "client",
        }),
      403,
      /assisted/i,
    );

    // Switch to assisted mode -> mutual plan assigns client-owned steps & client tasks link cleanly
    await deliveryExecute(makeCtx(clientA, "admin"), "set_service", {
      mode: "assisted",
    });
    assert.equal(service(clientA).mode, "assisted");

    const assistedPlanRes = await rescueExecute(
      makeCtx(clientA),
      "plan_generate",
      {
        dealId: rescueDeal.id,
        includeGapSteps: true,
        overwrite: true,
      },
    );
    const assistedPlan = expectItemProp(assistedPlanRes, "plan");
    const assistedSteps = asArray(assistedPlan.data.steps, "assisted.steps");
    const assistedClientStepRaw = assistedSteps.find(
      (s) => asRecord(s, "assisted.step").owner === "client",
    );
    assert.ok(
      assistedClientStepRaw,
      "Expected assisted mutual plan to assign client-owned milestone steps",
    );
    const assistedClientStep = asRecord(
      assistedClientStepRaw,
      "assistedClientStep",
    );
    const assistedClientStepId = asStr(
      assistedClientStep.id,
      "assistedClientStep.id",
    );

    const clientRescueTask = expectItemProp(
      await rescueExecute(makeCtx(clientA), "task_create", {
        dealId: rescueDeal.id,
        title: "Client confirm test-bench power specs",
        owner: "client",
        note: "Assigned to client in assisted mode",
        mutualPlanId: assistedPlan.id,
        stepId: assistedClientStepId,
      }),
      "task",
    );
    assert.equal(clientRescueTask.data.owner, "client");

    const updatedPlan = items(clientA, "mutual_plan").find(
      (p) => p.id === assistedPlan.id,
    );
    assert.ok(updatedPlan);
    const linkedStepRaw = asArray(
      updatedPlan.data.steps,
      "updatedPlan.steps",
    ).find((s) => asRecord(s, "updatedPlan.step").id === assistedClientStepId);
    assert.equal(
      asRecord(linkedStepRaw, "linkedStep").taskId,
      clientRescueTask.id,
    );

    // Downgrade back to managed mode -> client-owned task creation is blocked again
    await deliveryExecute(makeCtx(clientA, "admin"), "set_service", {
      mode: "managed",
    });
    await assertProblem(
      () =>
        rescueExecute(makeCtx(clientA), "task_create", {
          dealId: rescueDeal.id,
          title: "Client task after downgrade",
          owner: "client",
          note: "Should fail once returned to managed",
        }),
      403,
      /assisted/i,
    );
  } finally {
    const sql = db();
    if (priorCampaignA) {
      saveSetting(`campaign:${clientA}`, priorCampaignA);
    }
    if (priorCampaignB) {
      saveSetting(`campaign:${clientB}`, priorCampaignB);
    }
    if (priorServiceA) {
      saveSetting(`gtm:service:${clientA}`, priorServiceA);
    } else {
      sql
        .prepare("DELETE FROM settings WHERE name = ?")
        .run(`gtm:service:${clientA}`);
    }
    if (priorServiceB) {
      saveSetting(`gtm:service:${clientB}`, priorServiceB);
    } else {
      sql
        .prepare("DELETE FROM settings WHERE name = ?")
        .run(`gtm:service:${clientB}`);
    }
    for (const collabId of createdCollabIds) {
      sql
        .prepare("DELETE FROM settings WHERE name = ?")
        .run(`gtm:relationships:collab:${collabId}`);
    }
    for (const mgrId of createdManagerIds) {
      sql.prepare("DELETE FROM manager_codes WHERE id = ?").run(mgrId);
    }
    sql
      .prepare("DELETE FROM settings WHERE name IN (?, ?, ?)")
      .run(
        `gtm:relationships:tick:${clientA}`,
        `gtm:relationships:tick:${clientB}`,
        "gtm:relationships:collab_index",
      );
  }
}
