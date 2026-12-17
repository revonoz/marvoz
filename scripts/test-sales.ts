import assert from "node:assert/strict";
import { scenario } from "../src/lib/scenario";
import { estimateSpf } from "../src/lib/analyzers/security";
import {
  extractAuthorityFromHits,
  extractLinkedInSerpSnippet,
} from "../src/lib/analyzers/socialDiscovery";
import { db, saveSetting, closeDb } from "../src/lib/db";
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
import type { FullReport } from "../src/lib/types";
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

  // Clean up test rows so subsequent testApp checks start from a clean slate
  db().prepare("DELETE FROM onboarding_links").run();
  db().prepare("DELETE FROM settings WHERE name LIKE 'campaign:%'").run();
  db().prepare("DELETE FROM manager_codes").run();
  db().prepare("DELETE FROM sessions WHERE admin=2").run();

  console.log(
    "Passed sales qualification, attribution, DNS, calculator, usage and research recovery tests.",
  );
}
