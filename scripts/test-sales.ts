import assert from "node:assert/strict";
import { scenario } from "../src/lib/scenario";
import { estimateSpf } from "../src/lib/analyzers/security";
import {
  extractAuthorityFromHits,
  extractLinkedInSerpSnippet,
} from "../src/lib/analyzers/socialDiscovery";
import { db, saveSetting, setting, closeDb } from "../src/lib/db";
import {
  defaultPolicy,
  initialPlan,
  initialAccount,
  guidance,
  type Dataset,
} from "../src/lib/sales/model";
import { assess } from "../src/lib/sales/insights";
import { withReport, metered, usage } from "../src/lib/sales/meter";
import {
  matchesAccount,
  baseFacts,
  enrich,
  publishedDate,
} from "../src/lib/sales/research";
import { runNext } from "../src/lib/sales/worker";
import { dashboard, detail } from "../src/lib/sales/accounts";
import { buildDeterministicScoring } from "../src/lib/ai";
import { BRAND } from "../src/lib/brand";
import {
  campaignFinancials,
  clientIds,
  initialLaunch,
  introductionDraft,
  matchesExclusion,
  newTarget,
  portfolioSummary,
  qualified,
  readiness,
  sharedClients,
  targetFromDormantLead,
  updateSchema,
  type Portfolio,
} from "../src/lib/sales/campaign";
import {
  emptyIntakeAnswers,
  extractExclusionsFromText,
  parseDelimitedRows,
  parseDormantLeadsCsv,
  validateSubmittedIntake,
} from "../src/lib/sales/onboarding";
import {
  createOnboardingLink,
  getActiveOnboardingByToken,
  listOnboardingLinks,
  loadCampaignPortfolio,
  prefillOnboardingFromWebsite,
  recordOnboardingOpen,
  recordOnboardingPrefill,
  resolveCampaignIntake,
  saveOnboardingDraft,
  setOnboardingLinkRevoked,
  submitOnboardingAnswers,
} from "../src/lib/sales/onboardingStore";
import { seedCampaign } from "../src/lib/sales/pilotSeeds";
import {
  createManagerCode,
  listManagerCodes,
  normalizeManagerCode,
  redeemManagerCode,
  setManagerCodeRevoked,
} from "../src/lib/managers";
import {
  createManagerSessionToken,
  getManagerSession,
  getStaffRole,
} from "../src/lib/auth";
import {
  evaluateColumnCondition,
  interpolateResearchPrompt,
  parseResearchRowsFromText,
} from "../src/lib/sales/researchTable";
import { generatePromptWithAi } from "../src/lib/sales/researchEngine";
import {
  createResearchTable,
  getResearchTable,
  listResearchTables,
  promoteRowsToCampaign,
  queueResearchRun,
  runNextResearchRow,
  updateResearchTable,
} from "../src/lib/sales/researchStore";
import { executeResearchRow } from "../src/lib/sales/researchEngine";
import { runEmailWaterfall } from "../src/lib/emailWaterfall";
import {
  FREE_PUBLIC_CONNECTORS,
  VENDOR_CATALOG,
} from "../src/lib/dataVendorsCatalog";
import {
  extractByDotPath,
  redactSecretText,
  redactSafeUrl,
  runVendorOrHttpColumn,
} from "../src/lib/dataVendors";
import { storeVendorKey, vendorKey, vendorKeyStatus } from "../src/lib/vault";
import type { FullReport } from "../src/lib/types";
import { testGtm } from "./test-gtm";
export async function testSales(r: FullReport) {
  assert.deepEqual(scenario(2000, 40, 10, 10000, 2, 3), {
    rate: 0.25,
    delta: 5,
    pipeline: 50000,
  });
  assert.equal(scenario(100, 0, 0, 10, 0, 1), null);
  assert.equal(scenario(100, 10, 11, 1000, 1, 3), null);
  assert.equal(scenario(100, 10, 5, 1000, 2, 1)?.delta, -0.5);
  const bad = [
    {
      url: "https://www.linkedin.com/company/other",
      title: "Other Inc",
      description: "22,000 followers",
    },
  ];
  assert.equal(
    extractLinkedInSerpSnippet(bad, "https://www.linkedin.com/company/example"),
    undefined,
  );
  assert.equal(extractLinkedInSerpSnippet(bad), undefined);
  assert.equal(
    extractAuthorityFromHits(
      [
        {
          url: "https://clutch.co/profile/other",
          title: "Different company",
          description: r.target.companyName + " alternative · 4.5 stars",
        },
      ],
      r.target,
    ).reviewDirectories.length,
    0,
  );
  assert.equal(
    matchesAccount(r, "Elsewhere", "An unrelated result", "https://other.org/"),
    false,
  );
  assert.deepEqual(
    await estimateSpf("v=spf1 include:vendor.org mx -all", async () => [
      ["v=spf1 a mx -all"],
    ]),
    {
      count: 4,
      incomplete: false,
    },
  );
  assert.ok(
    (
      await estimateSpf("v=spf1 include:loop.org", async () => [
        ["v=spf1 include:loop.org"],
      ])
    ).incomplete,
  );
  const sample = structuredClone(r);
  sample.createdAt = new Date().toISOString();
  const { websiteInfo: w, security: s } = sample.analyzers;
  s.emailDeliverability.dnsUnknown = ["SPF"];
  sample.scoring = buildDeterministicScoring(sample.target, sample.analyzers);
  assert.equal(sample.scoring.categories.security.weight, 0);
  assert.equal(sample.scoring.gtmReadiness?.outboundAbm.verdict, "Unknown");
  w.brandName = "Fixture";
  w.reachable = true;
  Object.assign(w.funnel, {
    hasTrialCta: false,
    hasDemoCta: false,
    hasContactCta: false,
    bookingTools: [],
    formCount: 0,
    chatTools: [],
    interactiveDemoTools: [],
  });
  assert.equal(
    publishedDate("3 days ago", "2026-04-04T06:00:00Z"),
    "2026-04-01",
  );
  assert.equal(
    publishedDate("Mar 12, 2026", "2026-04-04T06:00:00Z"),
    "2026-03-12",
  );
  const acquired = await enrich(sample, true, async (url) => {
    const html =
      '<title>Company</title><address>Office 7, Pune</address><a href="/careers">Careers</a><a href="/line.pdf">Catalog</a><a href="https://elsewhere.invalid/report.pdf">Unrelated</a><p>Founded in 2010. We are hiring and implementing HubSpot. © 2026 Example Limited</p>';
    return {
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/html" }),
      text: async () => html,
      url,
      buffer: Buffer.from(html),
    };
  });
  assert.ok(
    acquired.facts.some(
      (f) => f.title === "Published address" && f.detail.includes("Pune"),
    ),
  );
  assert.ok(
    acquired.facts.some(
      (f) => f.title === "Founding or incorporation reference",
    ),
  );
  assert.ok(acquired.facts.some((f) => f.group === "Hiring"));
  assert.ok(
    acquired.facts.some(
      (f) => f.group === "Technology" && f.title.includes("HubSpot"),
    ),
  );
  assert.ok(acquired.facts.some((f) => f.url.endsWith("line.pdf")));
  assert.ok(!acquired.facts.some((f) => f.url.includes("elsewhere.invalid")));
  const data: Dataset = {
    facts: baseFacts(sample),
    failures: [],
    extended: false,
    checked: sample.createdAt,
  };
  data.facts.push({
    group: "Company",
    title: "Identity",
    detail: "Same domain",
    url: sample.target.url,
    status: "Observed",
    source: "Company website",
    observed: sample.createdAt,
  });
  const p = structuredClone(initialPlan);
  p.industries = sample.scoring.companyProfile.industry;
  assert.equal(guidance(sample, p).services.length, 0);
  assert.equal(assess(sample, data, p, initialAccount).opportunity, null);
  p.services[0].active = true;
  p.services[0].approach = "internal-only";
  assert.equal(guidance(sample, p).services.length, 1);
  assert.equal(
    assess(
      sample,
      {
        ...data,
        facts: [
          ...data.facts,
          ...["ABC Inc", "XYZ Corp"].map((name) => ({
            ...data.facts[0],
            title: "Published legal name",
            detail: name,
          })),
        ],
      },
      p,
      initialAccount,
    ).opportunity,
    null,
  );
  assert.doesNotMatch(JSON.stringify(guidance(sample, p)), /internal-only/);
  assert.ok((assess(sample, data, p, initialAccount).opportunity ?? 0) >= 50);
  assert.equal(
    assess(sample, data, { ...p, exclude: r.target.rootDomain }, initialAccount)
      .priority,
    "Excluded",
  );
  const policy = structuredClone(defaultPolicy);
  policy.exa.scan = 1;
  policy.exa.rate = 0.05;
  policy.maxCost = 0.05;
  saveSetting("researchPolicy", policy);
  let calls = 0;
  await withReport("meter-test", async () => {
    const call = () => metered("exa", "query", async () => ++calls);
    assert.equal(await call(), 1);
    assert.equal(await call(), 1);
    await assert.rejects(
      () => metered("exa", "new", async () => ++calls),
      /allowance/,
    );
    await assert.rejects(
      () => metered("firecrawl", "unpriced", async () => ++calls),
      /allowance/,
    );
  });
  assert.equal(calls, 1);
  assert.equal(
    usage("meter-test").find((x) => x.status === "cached")?.calls,
    1,
  );
  saveSetting("researchPolicy", defaultPolicy);
  const old = "scan-2";
  db()
    .prepare(
      "UPDATE private_research SET state='ready',body=?,updated=? WHERE report=?",
    )
    .run(JSON.stringify(data), Date.now(), old);
  db()
    .prepare(
      "UPDATE private_research SET state='running',updated=0 WHERE report=?",
    )
    .run(r.id);
  closeDb();
  assert.ok(await runNext());
  assert.equal((await detail(r.id))?.state, "ready");
  assert.equal(
    dashboard().accounts.filter((a) => a.domain === r.target.rootDomain).length,
    1,
  );

  // Phase 1 Marvoz.ai multi-client campaigns & qualification/payment rules
  assert.equal(BRAND.DOMAIN, "marvoz.ai");
  assert.equal(BRAND.SUPPORT_EMAIL, "hello@marvoz.ai");
  for (const id of clientIds) {
    const seeded = seedCampaign(id);
    assert.equal(seeded.targets.length, 10, id + " should seed 10 candidates");
    assert.equal(
      updateSchema.safeParse({ revision: 0, value: seeded }).success,
      true,
      id + " seed valid",
    );
    assert.equal(seeded.targets.filter(qualified).length, 0);
    assert.equal(seeded.targets.filter((t) => !!t.introduced).length, 0);
    assert.equal(readiness(seeded).filter((step) => step.done).length, 0);
  }
  const trimmedLaunch = updateSchema.parse({
    revision: 0,
    value: {
      ...initialLaunch,
      email: "  hello@marvoz.ai  ",
      booking: "  https://cal.com/marvoz  ",
      bookingTested: true,
    },
  });
  assert.ok("email" in trimmedLaunch.value);
  assert.equal(trimmedLaunch.value.email, "hello@marvoz.ai");
  assert.equal(trimmedLaunch.value.booking, "https://cal.com/marvoz");
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: { ...initialLaunch, booking: "http://cal.com/marvoz" },
    }).success,
    false,
  );
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: { ...initialLaunch, booking: "javascript:alert(1)" },
    }).success,
    false,
  );
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: { ...initialLaunch, booking: "", bookingTested: true },
    }).success,
    false,
  );

  const capuf = seedCampaign("capuf");
  const baseTarget = capuf.targets[0];
  assert.equal(qualified({ ...baseTarget, review: "Approved" }), false);
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [
          { ...baseTarget, projectConfirmed: true },
          ...capuf.targets.slice(1),
        ],
      },
    }).success,
    false,
  );
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [
          { ...baseTarget, permission: "Agreed" },
          ...capuf.targets.slice(1),
        ],
      },
    }).success,
    false,
  );
  const projectOnly = {
    ...baseTarget,
    buyer: "Pat Lee, Test Lead",
    project: "Gateway fixture",
    projectConfirmed: true,
    projectEvidence: "2026-12-18 email",
  };
  assert.equal(qualified(projectOnly), false);
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [
          { ...projectOnly, introduced: "2026-12-20" },
          ...capuf.targets.slice(1),
        ],
      },
    }).success,
    false,
  );
  const permissionOnly = {
    ...baseTarget,
    buyer: "Pat Lee, Test Lead",
    permission: "Agreed" as const,
    permissionEvidence: "2026-12-19 email",
  };
  assert.equal(qualified(permissionOnly), false);
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [
          { ...permissionOnly, introduced: "2026-12-20" },
          ...capuf.targets.slice(1),
        ],
      },
    }).success,
    false,
  );
  const bothConfirmed = {
    ...projectOnly,
    permission: "Agreed" as const,
    permissionEvidence: "2026-12-19 email",
  };
  assert.equal(qualified(bothConfirmed), true);
  assert.equal(qualified({ ...bothConfirmed, review: "Excluded" }), false);
  const introducedTarget = { ...bothConfirmed, introduced: "2026-12-20" };
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [introducedTarget, ...capuf.targets.slice(1)],
      },
    }).success,
    true,
  );
  const withdrawnAfterIntro = {
    ...introducedTarget,
    permission: "Withdrawn" as const,
    permissionEvidence: "2026-12-22 email withdrawing intro",
  };
  assert.equal(qualified(withdrawnAfterIntro), false);
  assert.equal(
    updateSchema.safeParse({
      revision: 0,
      value: {
        ...capuf,
        targets: [withdrawnAfterIntro, ...capuf.targets.slice(1)],
      },
    }).success,
    true,
  );

  for (const status of ["Earned", "Invoiced", "Paid"] as const) {
    assert.equal(
      updateSchema.safeParse({
        revision: 0,
        value: {
          ...capuf,
          targets: [
            { ...bothConfirmed, feeStatus: status },
            ...capuf.targets.slice(1),
          ],
        },
      }).success,
      false,
      status + " requires introduction date",
    );
  }
  for (const status of ["Invoiced", "Paid"] as const) {
    assert.equal(
      updateSchema.safeParse({
        revision: 0,
        value: {
          ...capuf,
          targets: [
            { ...introducedTarget, feeStatus: status, paymentNote: "" },
            ...capuf.targets.slice(1),
          ],
        },
      }).success,
      false,
      status + " requires payment reference",
    );
  }
  const paidTarget = {
    ...introducedTarget,
    review: "Contacted" as const,
    feeStatus: "Paid" as const,
    paymentNote: "INV-001 ₹15,000 paid",
  };
  const paidCapuf = {
    ...capuf,
    fee: 15000,
    cap: 5000,
    advance: 5000,
    expenses: 1800,
    owner: "Asha, VP Engineering",
    exclusions: "ExistingCo, swift-excluded.com",
    terms: "Net 15 days on valid intro",
    audienceApproved: true,
    termsApproved: true,
    copyApproved: true,
    targets: [
      paidTarget,
      ...capuf.targets
        .slice(1, 5)
        .map((t) => ({ ...t, review: "Approved" as const })),
      ...capuf.targets.slice(5),
    ],
  };
  assert.equal(
    updateSchema.safeParse({ revision: 0, value: paidCapuf }).success,
    true,
  );
  assert.equal(readiness(paidCapuf).filter((step) => step.done).length, 5);
  assert.equal(
    readiness({
      ...paidCapuf,
      targets: paidCapuf.targets.map((t, i) =>
        i < 5
          ? {
              ...t,
              source: "https://monnit.com/p/" + i,
              review: "Approved" as const,
            }
          : t,
      ),
    }).filter((step) => step.done).length,
    4,
    "Five distinct domains are required for readiness",
  );
  assert.match(
    introductionDraft("CAPUF", paidCapuf.owner, paidTarget),
    /Pat Lee.*Monnit.*Gateway fixture.*Asha/,
  );

  const mowito = seedCampaign("mowito");
  const empoise = seedCampaign("empoise");
  empoise.targets.unshift(
    newTarget(
      "overlap-1",
      "Monnit",
      "https://www.monnit.com/sensors",
      "Enclosure check",
    ),
  );
  const portfolio: Portfolio = {
    launch: { ...initialLaunch, founderSpent: 4200 },
    capuf: paidCapuf,
    mowito: { ...mowito, advance: 2500, expenses: 600 },
    empoise: {
      ...empoise,
      targets: [
        {
          ...bothConfirmed,
          id: "unpriced-1",
          introduced: "2026-12-21",
          feeStatus: "Earned",
        },
        ...empoise.targets.slice(1),
      ],
    },
  };
  assert.deepEqual(sharedClients(portfolio, "capuf", capuf.targets[0].source), [
    "empoise",
  ]);
  assert.deepEqual(
    sharedClients(portfolio, "capuf", mowito.targets[0].source),
    ["mowito"],
  );
  assert.equal(
    matchesExclusion(
      "monnit.com, Existing Account",
      "Monnit",
      "https://www.monnit.com/",
    ),
    true,
  );
  assert.equal(
    matchesExclusion("None", "Monnit", "https://www.monnit.com/"),
    false,
  );
  const capFin = campaignFinancials(paidCapuf);
  assert.equal(capFin.qualifiedCount, 1);
  assert.equal(capFin.introducedCount, 1);
  assert.equal(capFin.paidInr, 15000);
  const summary = portfolioSummary(portfolio);
  assert.equal(summary.paidInrTotal, 15000);
  assert.equal(summary.invoicedInrTotal, 15000);
  assert.equal(summary.earnedInrTotal, 15000);
  assert.equal(summary.unpricedEarnedCount, 1);
  assert.equal(summary.advancesTotal, 7500);
  assert.equal(summary.clientExpensesTotal, 2400);
  assert.equal(summary.founderSpent, 4200);
  assert.equal(summary.founderRemaining, 45800);

  // Client onboarding intake validation, offline website prefill, dynamic clients & safe auto-sync
  const intakeDraft = emptyIntakeAnswers();
  assert.deepEqual(validateSubmittedIntake(intakeDraft).ok, false);
  intakeDraft.company.companyName = "Vertex Automation";
  intakeDraft.company.website = "https://vertex.example";
  intakeDraft.company.primaryOffer = "Robotic assembly and vision cells";
  assert.equal(
    (validateSubmittedIntake(intakeDraft) as { step: number }).step,
    1,
  );
  intakeDraft.icp.targetIndustries = "Automotive Tier-1 suppliers";
  intakeDraft.icp.targetGeographies = "USA and Germany";
  intakeDraft.icp.decisionMakers = "Plant Automation Head, Quality Manager";
  assert.equal(
    (validateSubmittedIntake(intakeDraft) as { step: number }).step,
    6,
  );
  intakeDraft.handoff.handoffOwnerName = "Kiran Rao";
  intakeDraft.handoff.handoffOwnerEmail = "kiran@vertex.example";
  assert.equal(
    (validateSubmittedIntake(intakeDraft) as { step: number }).step,
    7,
  );
  intakeDraft.commercial.submitterName = "Kiran Rao, Founder";
  intakeDraft.commercial.authorizedSignoff = true;
  assert.equal(validateSubmittedIntake(intakeDraft).ok, true);

  const prefill = await prefillOnboardingFromWebsite(
    "https://example.com",
    async (url) => ({
      ok: true,
      status: 200,
      finalUrl: url,
      headers: new Headers(),
      html: '<html><head><title>Example Embedded — Hardware &amp; PCB Design</title><meta name="description" content="Custom embedded firmware and PCB test fixtures for IoT OEMs."/></head><body><h1>Embedded Hardware &amp; PCB Design</h1><p>ISO 9001 certified hardware engineering house for industrial IoT gateways and STM32 firmware.</p><script src="https://js.hsforms.net/forms/v2.js"></script><script src="https://snap.licdn.com/li.lms-analytics/insight.min.js"></script></body></html>',
    }),
  );
  assert.match(prefill.company?.industry || "", /Embedded/i);
  assert.ok(prefill.ads?.installedPixels.includes("LinkedIn Insight Tag"));
  assert.ok(
    prefill.ads?.installedPixels.includes("HubSpot / Marketo Tracking"),
  );
  assert.equal(prefill.handoff?.crmUsed, "HubSpot");
  assert.ok(prefill.prefillMeta?.detectedTech.includes("LinkedIn Insight Tag"));

  const newLink = createOnboardingLink({
    clientName: "Vertex Automation",
    website: "https://vertex.example",
  });
  assert.equal(newLink.clientId, "vertex-automation");
  assert.ok(listOnboardingLinks().some((l) => l.token === newLink.token));
  assert.ok(getActiveOnboardingByToken(newLink.token));
  assert.ok(saveOnboardingDraft(newLink.token, 4, intakeDraft));
  intakeDraft.outbound.exclusions = "ExistingPartner";
  intakeDraft.ads.channels = [
    "LinkedIn Sponsored Content / Thought Leader Ads",
  ];
  intakeDraft.ads.monthlyAdBudget = "₹60,000";
  const autoRes = submitOnboardingAnswers(newLink.token, intakeDraft);
  assert.equal(autoRes.ok, true);
  if (autoRes.ok) assert.equal(autoRes.syncMode, "auto_applied");
  const afterNew = loadCampaignPortfolio();
  assert.ok("vertex-automation" in afterNew.portfolio);
  const vertex = afterNew.portfolio["vertex-automation"];
  assert.ok("id" in vertex);
  assert.equal(vertex.offer, "Robotic assembly and vision cells");
  assert.equal(vertex.exclusions, "ExistingPartner");
  assert.equal(vertex.intake?.status, "auto_applied");
  assert.equal(portfolioSummary(afterNew.portfolio).founderRemaining, 50000);

  // Locked campaign protects negotiated fees/exclusions and queues client updates for review
  saveSetting("campaign:capuf", {
    revision: 1,
    value: { ...paidCapuf, exclusions: "LockedExcl" },
  });
  const capufLink = createOnboardingLink({ clientId: "capuf" });
  const capufIntake = emptyIntakeAnswers({
    companyName: "CAPUF",
    website: "https://capuf.in",
  });
  capufIntake.company.primaryOffer = "Updated PCB testing from client";
  capufIntake.icp.targetIndustries = "Industrial IoT";
  capufIntake.icp.targetGeographies = "USA";
  capufIntake.icp.decisionMakers = "Test Engineering Lead";
  capufIntake.outbound.exclusions = "ClientNewExcl";
  capufIntake.handoff.handoffOwnerName = "Asha";
  capufIntake.handoff.handoffOwnerEmail = "asha@capuf.in";
  capufIntake.commercial.submitterName = "CAPUF Founder";
  capufIntake.commercial.authorizedSignoff = true;
  const lockedRes = submitOnboardingAnswers(capufLink.token, capufIntake);
  assert.equal(lockedRes.ok, true);
  if (lockedRes.ok) assert.equal(lockedRes.syncMode, "pending_review");
  const afterLocked = loadCampaignPortfolio().portfolio.capuf;
  assert.equal(afterLocked.fee, 15000);
  assert.equal(afterLocked.exclusions, "LockedExcl");
  assert.equal(afterLocked.intake?.status, "pending_review");
  const applied = resolveCampaignIntake("capuf", "apply");
  assert.equal(applied.value.offer, "Updated PCB testing from client");
  assert.equal(applied.value.exclusions, "ClientNewExcl");
  assert.equal(applied.value.fee, 15000);
  assert.equal(applied.value.intake?.status, "auto_applied");

  assert.equal(setOnboardingLinkRevoked(newLink.id, true)?.revoked, true);
  assert.equal(getActiveOnboardingByToken(newLink.token), null);

  // Onboarding Phase 2: CSV/TSV parsers, calibration sync, dormant promotion, open throttling & webhooks
  const parsedCsv = parseDelimitedRows(
    '\uFEFF"Company, Inc",Website,Email\r\n"Acme ""Robots""",https://www.acme.com/about,alice@acme.com\r\nPersonal, ,bob@gmail.com',
  );
  assert.equal(parsedCsv.length, 3);
  assert.equal(parsedCsv[1][0], 'Acme "Robots"');

  const exclRes = extractExclusionsFromText(
    "Company,Website,Email\nExisting Corp,https://existing.com/home,ops@existing.com\n,,john@gmail.com\nBosch India,,sam@gmail.com\nOnly Name Inc,,\nDup,existing.com,",
    "already.io",
  );
  assert.deepEqual(exclRes.addedDomains, ["existing.com"]);
  assert.deepEqual(exclRes.addedNames, ["Bosch India", "Only Name Inc"]);
  assert.equal(exclRes.skippedWebmail, 2);
  assert.match(
    exclRes.mergedText,
    /already\.io, existing\.com, Bosch India, Only Name Inc/,
  );
  assert.doesNotMatch(exclRes.mergedText, /gmail\.com/);

  const dormantRes = parseDormantLeadsCsv(
    "Company\tWebsite\tContact\tEmail\tSource\tNote\nDelta IoT\tdeltaiot.example\tAria\taria@deltaiot.example\tEmbedded World\tNeed jig quote\nDelta IoT\thttps://deltaiot.example\tAria\taria@deltaiot.example\tDup\tDup row\nWebmail Co\t\tSam\tsam@yahoo.com\tExpo\tFollow up",
  );
  assert.equal(dormantRes.addedCount, 2);
  assert.equal(dormantRes.skippedDuplicates, 1);
  assert.equal(dormantRes.skippedWebmailEmails, 1);
  assert.equal(dormantRes.leads[0].website, "https://deltaiot.example");
  assert.equal(dormantRes.leads[1].website, "");

  const promoted = targetFromDormantLead(dormantRes.leads[0], "capuf", []);
  assert.ok(promoted);
  assert.equal(promoted.source, "https://deltaiot.example");
  assert.equal(
    targetFromDormantLead(dormantRes.leads[0], "capuf", [promoted]),
    null,
  );
  assert.equal(targetFromDormantLead(dormantRes.leads[1], "capuf", []), null);

  // Clean before funnel/webhook test on fresh link
  const prevWebhook = process.env.LEAD_WEBHOOK_URL;
  const origFetch = globalThis.fetch;
  const webhookPayloads: string[] = [];
  process.env.LEAD_WEBHOOK_URL = "https://webhook.example/marvoz";
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    webhookPayloads.push(String(init?.body || ""));
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  try {
    const calLink = createOnboardingLink({
      clientName: "Zenith Drives",
      website: "https://zenithdrives.example",
      samples: [
        {
          company: "Pursue Buyer",
          website: "https://pursuebuyer.example",
          angle: "Motion control fit",
        },
        {
          company: "Exclude Buyer",
          website: "https://excludebuyer.example",
          angle: "Existing partner",
        },
      ],
    });
    assert.equal(calLink.totalSamples, 2);
    assert.equal(calLink.openCount, 0);
    assert.match(calLink.reminderPreview, /Auto-fill from Website/);

    const open1 = recordOnboardingOpen(calLink.token);
    assert.equal(open1?.openCount, 1);
    assert.ok(open1?.openedAt);
    const open2 = recordOnboardingOpen(calLink.token);
    assert.equal(open2?.openCount, 1);
    assert.equal(open2?.events.filter((e) => e.type === "opened").length, 1);

    recordOnboardingPrefill(calLink.token, "zenithdrives.example");
    const calDraft = structuredClone(calLink.answers);
    calDraft.company.primaryOffer = "Servo drives & motion controllers";
    saveOnboardingDraft(calLink.token, 1, calDraft);
    saveOnboardingDraft(calLink.token, 1, calDraft);
    const afterCoalesce = listOnboardingLinks().find(
      (l) => l.id === calLink.id,
    );
    assert.ok(afterCoalesce);
    assert.equal(
      afterCoalesce.events.filter((e) => e.type === "draft_saved").length,
      1,
    );
    assert.match(afterCoalesce.reminderPreview, /ICP & Buyers/);

    calDraft.icp.targetIndustries = "Factory automation";
    calDraft.icp.targetGeographies = "USA";
    calDraft.icp.decisionMakers = "VP Engineering";
    calDraft.handoff.handoffOwnerName = "Rohan";
    calDraft.handoff.handoffOwnerEmail = "rohan@zenithdrives.example";
    calDraft.commercial.submitterName = "Rohan";
    calDraft.commercial.authorizedSignoff = true;
    calDraft.outbound.exclusions = "secret-internal-partner.example";
    calDraft.outbound.dormantLeads = [dormantRes.leads[0]];
    calDraft.calibration[0].verdict = "pursue";
    calDraft.calibration[0].reason = "Strong OEM match";
    calDraft.calibration[1].verdict = "exclude";
    calDraft.calibration[1].reason = "Existing distributor";

    const calSubmit = submitOnboardingAnswers(calLink.token, calDraft);
    assert.equal(calSubmit.ok, true);
    const zenithCampaign = loadCampaignPortfolio().portfolio["zenith-drives"];
    assert.ok(zenithCampaign && "targets" in zenithCampaign);
    assert.equal(
      zenithCampaign.targets.find((t) => t.company === "Pursue Buyer")?.review,
      "Approved",
    );
    assert.match(zenithCampaign.exclusions, /excludebuyer\.example/);

    assert.equal(webhookPayloads.length, 2);
    const joinedWebhooks = webhookPayloads.join("\n");
    assert.match(joinedWebhooks, /onboarding\.first_opened/);
    assert.match(joinedWebhooks, /onboarding\.submitted/);
    assert.doesNotMatch(joinedWebhooks, /secret-internal-partner\.example/);
    assert.doesNotMatch(joinedWebhooks, /aria@deltaiot\.example/);
    assert.doesNotMatch(joinedWebhooks, new RegExp(calLink.token));
  } finally {
    globalThis.fetch = origFetch;
    if (prevWebhook === undefined) delete process.env.LEAD_WEBHOOK_URL;
    else process.env.LEAD_WEBHOOK_URL = prevWebhook;
  }

  // Manager access codes: hashed issuance, normalization, redemption & revocation
  const createdMgr = createManagerCode({
    label: "Ops Lead",
    maxUses: 1,
    expiresInDays: 30,
  });
  assert.match(createdMgr.code, /^MGR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(listManagerCodes()[0].id, createdMgr.manager.id);
  assert.equal(
    normalizeManagerCode(createdMgr.code.replace(/-/g, "").toLowerCase()),
    createdMgr.code,
  );
  const firstRedeem = redeemManagerCode(createdMgr.code.toLowerCase());
  assert.equal(firstRedeem.valid, true);
  assert.equal(redeemManagerCode(createdMgr.code).valid, false); // exhausted maxUses=1

  const unlimitedMgr = createManagerCode({
    label: "Campaign Manager",
    maxUses: null,
    expiresInDays: null,
  });
  const mgrSessionToken = createManagerSessionToken(unlimitedMgr.manager.id);
  const fakeReq = new Request("http://127.0.0.1/api/manager/auth", {
    headers: { cookie: `gtm_manager_session=${mgrSessionToken}` },
  });
  assert.equal((await getManagerSession(fakeReq)).authenticated, true);
  assert.equal(await getStaffRole(fakeReq), "manager");

  // Revoking immediately deletes live session and invalidates subsequent checks
  assert.equal(
    setManagerCodeRevoked(unlimitedMgr.manager.id, true)?.revoked,
    true,
  );
  assert.equal((await getManagerSession(fakeReq)).authenticated, false);
  assert.equal(await getStaffRole(fakeReq), null);
  assert.equal(redeemManagerCode(unlimitedMgr.code).valid, false);

  // Marvoz AI Research Tables: interpolation, waterfalls, 1-run fan-out, citation guard, test_3, email waterfall & promotion
  const presetTable = createResearchTable({
    name: "CAPUF Marvoz AI Unit",
    clientId: "capuf",
    useClientPreset: true,
    seedSource: "none",
    rowsText: [
      "Company,Website",
      "Monnit,https://monnit.com",
      "BadFit Bakery,https://bakery.example",
      "Delta Automation,https://deltaauto.example",
      "Fourth Plant,https://fourthplant.example",
    ].join("\n"),
  });
  assert.equal(presetTable.rowCount, 4);
  assert.equal(presetTable.columns.length, 6); // 4 base + 2 fanned-out companion columns
  assert.ok(
    presetTable.columns.some(
      (c) =>
        c.kind === "extracted_field" && c.sourceFieldKey === "buying_signal",
    ),
  );
  assert.equal(
    listResearchTables().some((t) => t.id === presetTable.id),
    true,
  );

  // Interpolation & condition checks
  assert.match(
    interpolateResearchPrompt(
      "Check {{company}} at {{domain}} for {{client_offer}}",
      {
        row: {
          company: "Monnit",
          website: "https://monnit.com",
          domain: "monnit.com",
        },
        cells: {},
        columns: presetTable.columns,
        campaign: seedCampaign("capuf"),
      },
    ),
    /Monnit at monnit\.com/,
  );
  assert.equal(evaluateColumnCondition(null, {}).met, true);
  assert.equal(
    evaluateColumnCondition({ columnId: "icp_fit", operator: "is_true" }, {})
      .waitForUpstream,
    true,
  );

  // Multi-step mock execution verifying #1 1-run fan-out, #3 Fast/Deep model selection, Citation Guard & Condition Skip
  const modelsCalled: Array<{ col: string; model: string }> = [];
  let dmSearchCalls = 0;
  let emailCalls = 0;
  const mockDeps = {
    fetchPage: async (url: string) => ({
      ok: true,
      url,
      html: url.includes("monnit.com")
        ? '<html><title>Monnit IoT Gateways</title><body><a href="/products">Products</a><p>Industrial LoRaWAN gateways and automated PCB production lines.</p></body></html>'
        : "<html><title>Bakery</title><body><p>Artisanal sourdough bread and pastries.</p></body></html>",
    }),
    searchWeb: async (q: string) => {
      if (q.includes("linkedin.com/in")) dmSearchCalls++;
      return {
        provider: "exa",
        hits: q.includes("monnit")
          ? [
              {
                url: "https://www.linkedin.com/in/jane-monnit-vp",
                title: "Jane Doe - VP Engineering - Monnit",
                description: "Leads hardware test engineering at Monnit.",
              },
            ]
          : [],
      };
    },
    generateJson: async ({
      prompt,
      model,
    }: {
      prompt: string;
      model: string;
    }) => {
      if (prompt.includes("Determine:")) {
        modelsCalled.push({ col: "icp_fit", model });
        const fit = prompt.includes("Monnit") || prompt.includes("Delta");
        return {
          text: JSON.stringify({
            value: fit,
            fields: {
              product_match: fit ? "Ethernet & ALTA Wireless Gateways" : "None",
              buying_signal: fit ? "Launched new gateway hardware" : "",
            },
            confidence: "High",
            sourceIndexes: [1, 999], // index 999 is non-existent and must be dropped
            quote: fit ? "LoRaWAN gateways" : "sourdough bread",
          }),
          tokens: 150,
          costUsd: 0.0002,
          groundingUrls: [],
        };
      }
      if (prompt.includes("decision-maker")) {
        modelsCalled.push({ col: "decision_maker", model });
        return {
          text: JSON.stringify({
            value: "Jane Doe — VP Engineering",
            fields: {},
            confidence: "High",
            sourceIndexes: [2],
            quote: "Leads hardware test engineering",
            person: {
              fullName: "Jane Doe",
              title: "VP Engineering",
              linkedinUrl: "https://www.linkedin.com/in/jane-monnit-vp",
              email: "",
              emailStatus: "",
              provider: "",
            },
          }),
          tokens: 110,
          costUsd: 0.00015,
        };
      }
      modelsCalled.push({ col: "outreach_angle", model });
      return {
        text: JSON.stringify({
          value:
            "Saw Monnit's gateway expansion — who owns production test fixtures?",
          fields: {},
          confidence: "High",
          sourceIndexes: [1],
          quote: "automated PCB production lines",
        }),
        tokens: 90,
        costUsd: 0.001,
      };
    },
    emailLookup: async ({
      domain,
      fullName,
    }: {
      domain: string;
      fullName?: string;
    }) => {
      emailCalls++;
      return {
        email: fullName ? `jane@${domain}` : "",
        status: "verified" as const,
        provider: "hunter" as const,
        note: "Verified via mock Hunter",
      };
    },
  };

  // Unconfigured email waterfall returns $0 unconfigured safely
  assert.equal(
    (await runEmailWaterfall({ domain: "monnit.com" })).status,
    "unconfigured",
  );

  // Feature #2: queue test_3 only queues 3 rows out of 4
  const test3Queue = queueResearchRun(presetTable.id, {
    mode: "test_3",
    kick: false,
  });
  assert.equal(test3Queue?.queuedRows, 3);

  while (await runNextResearchRow(mockDeps)) {
    // drain 3 queued rows with injected offline deps
  }

  const afterRun = getResearchTable(presetTable.id)!;
  const monnitRow = afterRun.rows.find((r) => r.domain === "monnit.com")!;
  const bakeryRow = afterRun.rows.find((r) => r.domain === "bakery.example")!;
  const fourthRow = afterRun.rows.find(
    (r) => r.domain === "fourthplant.example",
  )!;

  assert.equal(fourthRow.state, "idle"); // test_3 did not run row 4
  assert.equal(monnitRow.cells.icp_fit.value, true);
  assert.equal(monnitRow.cells.icp_fit__product_match.status, "done");
  assert.equal(
    monnitRow.cells.icp_fit__product_match.displayValue,
    "Ethernet & ALTA Wireless Gateways",
  );
  assert.equal(monnitRow.cells.icp_fit__product_match.costUsd, 0); // 1-run fan-out costs $0 extra
  assert.equal(monnitRow.cells.icp_fit.citations.length, 1); // index 999 was filtered out
  assert.equal(monnitRow.cells.work_email.displayValue, "jane@monnit.com");
  assert.match(monnitRow.cells.outreach_angle.displayValue, /test fixtures/);

  // Feature #3: Fast vs Deep model tier separation verified
  assert.equal(
    modelsCalled.find((m) => m.col === "icp_fit")?.model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    modelsCalled.find((m) => m.col === "outreach_angle")?.model,
    "gemini-3.1-pro-preview",
  );

  // Condition gate skipped Bakery's downstream decision_maker, email & outreach_angle ($0 wasted)
  assert.equal(bakeryRow.cells.icp_fit.value, false);
  assert.equal(bakeryRow.cells.decision_maker.status, "skipped");
  assert.equal(bakeryRow.cells.work_email.status, "skipped");
  assert.equal(bakeryRow.cells.outreach_angle.status, "skipped");
  assert.equal(emailCalls, 2); // only Monnit & Delta ran email lookup, not Bakery
  assert.equal(dmSearchCalls, 2);

  // Feature #2 Prompt Generator works cleanly (both offline fallback and mocked AI)
  const offlineDraft = await generatePromptWithAi(
    "Check if they make battery sensors",
    seedCampaign("capuf"),
  );
  assert.equal(offlineDraft.outputType, "boolean");
  assert.ok(offlineDraft.outputFields.length >= 1);

  // Row CSV importer & Campaign Target promotion (dedupe + exclusion check)
  assert.equal(
    parseResearchRowsFromText("acme.com\nacme.com\nbeta.io").length,
    2,
  );
  saveSetting("campaign:capuf", {
    revision: 0,
    value: { ...seedCampaign("capuf"), exclusions: "bakery.example" },
  });
  const promo = promoteRowsToCampaign(presetTable.id, {
    clientId: "capuf",
    rowIds: [monnitRow.id, bakeryRow.id, fourthRow.id],
  });
  assert.equal(promo.skippedDuplicates, 1); // monnit.com already seeded in capuf
  assert.equal(promo.skippedExcluded, 1); // bakery.example excluded
  assert.equal(promo.addedCount, 1); // fourthplant.example added
  const capufAfterPromo = setting<{
    value: { targets: Array<{ id: string; source: string; next: string }> };
  }>("campaign:capuf");
  const fourthTarget = capufAfterPromo?.value.targets.find((t) =>
    t.source.includes("fourthplant.example"),
  );
  assert.ok(fourthTarget);
  assert.ok(fourthTarget.id.startsWith("capuf-ai-"));
  assert.match(fourthTarget.next, /Marvoz AI/);
  assert.doesNotMatch(
    fourthTarget.next,
    new RegExp(["clay", "gent"].join(""), "i"),
  );

  // 3-Layer Data Vendor Hub (78+ Vendors, $0 Connectors, Multi-Vendor Waterfall, SSRF & Redaction)
  assert.ok(VENDOR_CATALOG.length >= 75);
  assert.equal(VENDOR_CATALOG.length, 78);
  assert.equal(
    new Set(VENDOR_CATALOG.map((v) => v.id)).size,
    VENDOR_CATALOG.length,
  );
  assert.equal(FREE_PUBLIC_CONNECTORS.length, 3);

  assert.equal(
    extractByDotPath(
      { data: { emails: [{ email: "hi@monnit.com" }] } },
      "data.emails[0].email",
    ),
    "hi@monnit.com",
  );
  assert.equal(extractByDotPath({ safe: 1 }, "__proto__.polluted"), undefined);
  assert.equal(
    redactSecretText("error calling secret_key_999", ["secret_key_999"]),
    "error calling [REDACTED]",
  );
  assert.equal(
    redactSafeUrl(
      "https://api.vendor.com/v1?api_key=abc12345&domain=monnit.com",
      ["abc12345"],
    ).includes("abc12345"),
    false,
  );

  // Encrypted Vault storage for arbitrary vendor keys (zero plaintext leaks in SQLite)
  storeVendorKey("prospeo", "prospeo_test_secret_123456");
  storeVendorKey("zerobounce", "zb_test_secret_123456");
  assert.equal(vendorKey("prospeo"), "prospeo_test_secret_123456");
  assert.equal(vendorKeyStatus("prospeo"), "encrypted");
  assert.equal(
    JSON.stringify(db().prepare("SELECT * FROM settings").all()).includes(
      "prospeo_test_secret_123456",
    ),
    false,
  );

  // Multi-vendor email finder waterfall + SMTP verifier gate
  const wfRes = await runEmailWaterfall(
    { domain: "monnit.com", fullName: "Alex Rivera" },
    (async (url: string | URL) => {
      const s = String(url);
      if (s.includes("prospeo.io")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ response: { email: "alex@monnit.com" } }),
        };
      }
      if (s.includes("zerobounce.net")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "valid" }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }) as unknown as typeof import("undici").fetch,
  );
  assert.equal(wfRes.email, "alex@monnit.com");
  assert.equal(wfRes.status, "verified");
  assert.equal(wfRes.provider, "prospeo");
  assert.match(wfRes.note, /ZeroBounce/);

  // Layer 1 ($0 Connectors), Layer 3 (BYOK Catalog Fan-Out + Unconfigured Skip) & SSRF block
  storeVendorKey("pdl_company", "pdl_test_secret_987654");
  const vendorTable = createResearchTable({
    name: "Vendor Hub Unit Table",
    useClientPreset: false,
    seedSource: "none",
    rowsText: "Company,Website\nMonnit,https://monnit.com",
  });
  const dnsCol = FREE_PUBLIC_CONNECTORS[0];
  const atsCol = FREE_PUBLIC_CONNECTORS[1];
  const pdlDef = VENDOR_CATALOG.find((v) => v.id === "pdl_company")!;
  updateResearchTable(vendorTable.id, {
    columns: [
      {
        id: "col_dns",
        key: "dns_check",
        label: dnsCol.shortName,
        kind: "free_connector",
        connectorId: "free_dns_deliverability",
        outputType: "text",
        options: [],
        modelTier: "fast",
        searchDepth: "site_only",
        prompt: "DNS check",
        outputFields: dnsCol.defaultOutputFields,
        condition: null,
      },
      {
        id: "col_ats",
        key: "ats_check",
        label: atsCol.shortName,
        kind: "free_connector",
        connectorId: "free_ats_jobs",
        outputType: "number",
        options: [],
        modelTier: "fast",
        searchDepth: "site_only",
        prompt: "ATS jobs check",
        outputFields: atsCol.defaultOutputFields,
        condition: null,
      },
      {
        id: "col_pdl",
        key: "pdl_company",
        label: pdlDef.name,
        kind: "vendor_api",
        vendorId: "pdl_company",
        outputType: "text",
        options: [],
        modelTier: "fast",
        searchDepth: "site_only",
        prompt: "PDL Company lookup",
        outputFields: pdlDef.defaultOutputFields,
        condition: null,
      },
      {
        id: "col_ssrf",
        key: "ssrf_guard",
        label: "SSRF Test",
        kind: "vendor_api",
        outputType: "text",
        options: [],
        modelTier: "fast",
        searchDepth: "site_only",
        prompt: "SSRF probe",
        httpConfig: {
          method: "GET",
          urlTemplate: "http://127.0.0.1/internal-secret",
          headersJson: "",
          bodyTemplate: "",
          primaryPath: "secret",
          secretVendorId: "",
        },
        outputFields: [],
        condition: null,
      },
    ],
  });
  const updatedVendorTable = getResearchTable(vendorTable.id)!;
  const vendorRowExec = await executeResearchRow({
    row: updatedVendorTable.rows[0],
    initialCells: {},
    columns: updatedVendorTable.columns,
    targetColumnIds: new Set(["col_dns", "col_ats", "col_pdl", "col_ssrf"]),
    deps: {
      fetchPage: async (u) => ({
        ok: true,
        url: u,
        html: '<script src="https://assets.apollo.io/tracker.js"></script><a href="https://boards.greenhouse.io/monnit">Jobs</a>',
      }),
      dnsLookup: {
        resolveMx: async () => [
          { exchange: "aspmx.l.google.com", priority: 1 },
        ],
        resolveTxt: async (h) =>
          h.startsWith("_dmarc")
            ? [["v=DMARC1; p=reject"]]
            : [["v=spf1 include:_spf.google.com -all"]],
      },
      apiFetch: async (url) => {
        if (url.includes("boards-api.greenhouse.io")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                jobs: [{ title: "Senior PCB Test Engineer" }],
              }),
          };
        }
        if (url.includes("peopledatalabs.com")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                summary: "Wireless IoT sensors and gateways",
                employee_count: 145,
                industry: "Industrial Machinery",
                location: { country: "United States" },
              }),
          };
        }
        return { ok: false, status: 404, text: async () => "{}" };
      },
    },
  });
  assert.equal(vendorRowExec.cells.col_dns.costUsd, 0);
  assert.equal(
    vendorRowExec.cells.col_dns__mail_provider.displayValue,
    "Google Workspace",
  );
  assert.equal(vendorRowExec.cells.col_ats.value, 1);
  assert.match(
    vendorRowExec.cells.col_ats__matching_roles.displayValue,
    /Senior PCB Test Engineer/,
  );
  assert.equal(
    vendorRowExec.cells.col_pdl.displayValue,
    "Wireless IoT sensors and gateways",
  );
  assert.equal(vendorRowExec.cells.col_pdl__employee_count.value, 145);
  assert.equal(vendorRowExec.cells.col_ssrf.status, "error");
  assert.match(vendorRowExec.cells.col_ssrf.error || "", /blocked/i);

  // Removing PDL key skips cleanly at $0 without errors
  storeVendorKey("pdl_company", null);
  const skippedPdl = await runVendorOrHttpColumn({
    vendorId: "pdl_company",
    outputFields: [],
    vars: { domain: "monnit.com", company: "Monnit" },
  });
  assert.equal(skippedPdl.status, "skipped");
  assert.equal(skippedPdl.costUsd, 0);

  // Clean up test rows so subsequent testApp checks start from a clean slate
  db().prepare("DELETE FROM research_rows").run();
  db().prepare("DELETE FROM research_tables").run();
  db().prepare("DELETE FROM onboarding_links").run();
  db()
    .prepare(
      "DELETE FROM settings WHERE name LIKE 'campaign:%' OR name LIKE 'vendor_key:%' OR name IN ('custom_data_vendors','data_vendor_waterfalls')",
    )
    .run();
  db().prepare("DELETE FROM manager_codes").run();
  db().prepare("DELETE FROM sessions WHERE admin=2").run();

  console.log(
    "Passed sales qualification, attribution, DNS, calculator, usage and research recovery tests.",
  );

  await testGtm();
}
