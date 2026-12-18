import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProspectDetail } from "../src/components/ProspectDetail";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { load } from "cheerio";
import { db } from "../src/lib/db";
import { getReport, saveReport } from "../src/lib/storage";
import { createInviteCode } from "../src/lib/invites";
import {
  createClientSessionToken,
  parseClientSessionToken,
} from "../src/lib/auth";
import { testGtmApp } from "./test-gtm-app";
import { testGrowthRooms } from "./test-growth-rooms";

export async function testApp() {
  const report = (await getReport("fixture"))!;
  const inv = await createInviteCode({ maxUses: 5 });
  const { sessionId } = parseClientSessionToken(
    createClientSessionToken(inv.code),
  )!;
  const internal = "private-implementation-marker";
  const test = {
    ...report,
    id: "test-site",
    ownerSessionId: sessionId,
    inviteCode: inv.code,
  };
  test.scoring.adminPlaybook!.suggestedHeadline = internal;
  Object.assign(test.analyzers.websiteInfo, { reachable: true });
  Object.assign(test.analyzers.websiteInfo.funnel, {
    hasDemoCta: false,
    hasTrialCta: false,
    hasContactCta: false,
    bookingTools: [],
    formCount: 0,
    chatTools: [],
    interactiveDemoTools: [],
  });
  const privateEvidence = "admin-only-score-marker";
  test.evidence![0].details = privateEvidence;
  test.competitors = [
    {
      input: "rival.example",
      domain: "rival.example",
      companyName: "Rival",
      highlights: [],
      categoryScores: {
        websiteInfo: 60,
        security: 50,
        socialFootprint: 30,
        digitalFootprint: 60,
        digitalAge: 65,
      },
      overallScore: 55,
      grade: "D",
      capabilities: {
        selfServeBooking: true,
        publicPricing: true,
        buyerProof: true,
        enforcedDmarc: true,
        abmOrAdPixels: true,
        activeContent: true,
        aiCrawlerReady: true,
      },
    },
  ];
  test.visual = {
    views: [
      {
        device: "desktop",
        width: 1440,
        height: 900,
        heading: "Demo",
        findings: ["Desktop fallback marker"],
      },
    ],
    vision: [
      {
        device: "desktop",
        observation: "Desktop AI marker",
        impact: "Short AI impact",
      },
    ],
  };
  await saveReport(test, { desktop: Buffer.from("synthetic capture") });
  // Leave exactly one job to verify Next instrumentation against cached public research.
  db()
    .prepare("DELETE FROM private_research WHERE state='queued' AND report<>?")
    .run(test.id);
  assert.ok(
    db()
      .prepare(
        "SELECT report FROM private_research WHERE domain=? AND state='ready'",
      )
      .get(test.target.rootDomain),
  );
  // Existing installations can have complete reports and images for both devices.
  const legacy = JSON.parse(JSON.stringify(test));
  legacy.features = { visual: true, vision: true, visibility: true };
  legacy.visibility = [
    {
      prompt: "legacy-search-query",
      answer: "legacy-search-answer",
      mentioned: [],
    },
  ];
  legacy.previousVisibility = [
    { prompt: "legacy-search-previous", mentioned: [] },
  ];
  legacy.visual.views.unshift({
    device: "mobile",
    width: 390,
    height: 844,
    heading: "Phone",
    findings: ["legacy-phone-check"],
  });
  legacy.visual.vision.unshift({
    device: "mobile",
    observation: "legacy-phone-observation",
    impact: "legacy-phone-impact",
  });
  legacy.competitors[0].headline = "legacy-copy-marker";
  db()
    .prepare("UPDATE reports SET body=? WHERE id=?")
    .run(JSON.stringify(legacy), test.id);
  db()
    .prepare("INSERT INTO captures VALUES(?, 'mobile', ?)")
    .run(test.id, Buffer.from("legacy-phone-image"));
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (!address || typeof address === "string") throw Error("No test port");
  const port = address.port;
  listener.close();
  await once(listener, "close");
  const base = "http://127.0.0.1:" + port;
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        MARVOZ_WORKER: "on",
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  try {
    const request = (
      path: string,
      cookie = "",
      data?: object,
      method?: string,
    ) =>
      fetch(base + path, {
        method: method || (data ? "POST" : "GET"),
        redirect: "manual",
        headers: { cookie, "Content-Type": "application/json" },
        body: data ? JSON.stringify(data) : undefined,
      });
    for (let i = 0; i < 60; i++) {
      if (server.exitCode !== null)
        throw Error("Production test server failed.");
      try {
        const res = await request("/api/auth");
        if (res.ok) break;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const login = async (code: string, admin = false) => {
      const result = await request(
        admin ? "/api/admin/auth" : "/api/auth",
        "",
        { code },
      );
      assert.equal(result.status, 200);
      return result.headers.get("set-cookie")!.split(";")[0];
    };
    const admin = await login(process.env.ADMIN_ACCESS_CODE!, true);
    const client = await login(inv.code);
    const other = await login(process.env.CLIENT_ACCESS_CODE!);
    assert.equal((await request("/api/admin/ai-config", client)).status, 401);
    const config = await (await request("/api/admin/ai-config", admin)).json();
    assert.equal(config.apiKeyConfigured, false);
    const path = "/api/reports/" + test.id;
    assert.equal((await request(path, other)).status, 404);
    const sales = "/api/admin/prospects",
      account = sales + "?id=" + test.id;
    assert.equal((await request(sales, client)).status, 401);
    assert.equal((await request(account, other)).status, 401);
    assert.equal(
      (
        await request(sales, client, {
          action: "research",
          id: test.id,
          extended: true,
        })
      ).status,
      401,
    );
    const dash = await (await request(sales, admin)).json();
    assert.ok(
      dash.accounts.some(
        (a: { domain: string }) => a.domain === test.target.rootDomain,
      ),
    );
    const plan = dash.plan;
    Object.assign(plan.services[0], {
      active: true,
      name: "Active service marker",
      approach: "secret-sales-marker",
    });
    plan.services[1].name = "private-draft-marker";
    assert.equal(
      (await request(sales, admin, { action: "plan", value: plan })).status,
      200,
    );
    assert.equal(
      (
        await request(sales, admin, {
          action: "plan",
          value: { ...plan, booking: "javascript:void(0)" },
        })
      ).status,
      400,
    );
    const notes = "private-account-marker";
    assert.equal(
      (
        await request(sales, admin, {
          action: "account",
          id: test.id,
          value: {
            notes,
            followUp: "2026-06-12",
            value: 4200,
            stage: "Qualified",
          },
        })
      ).status,
      200,
    );
    const campaignsUrl = "/api/admin/campaigns";
    for (const cookie of ["", client, other]) {
      assert.equal((await request(campaignsUrl, cookie)).status, 401);
      assert.equal(
        (await request(campaignsUrl, cookie, { revision: 0, value: {} }))
          .status,
        401,
      );
    }
    const campaignsRes = await request(campaignsUrl, admin);
    assert.equal(campaignsRes.status, 200);
    assert.match(campaignsRes.headers.get("cache-control") || "", /no-store/);
    const campaigns = await campaignsRes.json();
    assert.equal(campaigns.portfolio.launch.email, "hello@marvoz.ai");
    assert.equal(campaigns.portfolio.capuf.targets.length, 10);
    assert.equal(campaigns.portfolio.mowito.targets.length, 10);
    assert.equal(campaigns.portfolio.empoise.targets.length, 10);
    const updatedCapuf = {
      ...campaigns.portfolio.capuf,
      exclusions: "private-capuf-campaign-marker",
      fee: 15000,
      targets: [
        {
          ...campaigns.portfolio.capuf.targets[0],
          review: "Contacted",
          buyer: "Pat Buyer, Test Lead",
          project: "Automated fixture upgrade",
          projectConfirmed: true,
          projectEvidence: "2026-12-18 buyer email",
          permission: "Agreed",
          permissionEvidence: "2026-12-19 buyer email",
          introduced: "2026-12-20",
          feeStatus: "Paid",
          paymentNote: "INV-001",
        },
        ...campaigns.portfolio.capuf.targets.slice(1),
      ],
    };
    const saveCapuf = await request(campaignsUrl, admin, {
      revision: campaigns.revisions.capuf,
      value: updatedCapuf,
    });
    assert.equal(saveCapuf.status, 200);
    const savedCapuf = await saveCapuf.json();
    assert.equal(savedCapuf.revision, 1);
    assert.equal(
      (await request(campaignsUrl, admin, { revision: 0, value: updatedCapuf }))
        .status,
      409,
      "Stale revision must be rejected",
    );
    assert.equal(
      (
        await request(campaignsUrl, admin, {
          revision: 1,
          value: {
            ...updatedCapuf,
            targets: [
              updatedCapuf.targets[0],
              { ...updatedCapuf.targets[1], introduced: "2026-12-21" },
              ...updatedCapuf.targets.slice(2),
            ],
          },
        })
      ).status,
      400,
    );
    const updatedEmpoise = {
      ...campaigns.portfolio.empoise,
      targets: [
        {
          ...campaigns.portfolio.empoise.targets[0],
          source: "https://www.monnit.com/",
          angle: "empoise-only-note",
        },
        ...campaigns.portfolio.empoise.targets.slice(1),
      ],
    };
    assert.equal(
      (
        await request(campaignsUrl, admin, {
          revision: campaigns.revisions.empoise,
          value: updatedEmpoise,
        })
      ).status,
      200,
    );
    const reloadedCampaigns = await (await request(campaignsUrl, admin)).json();
    assert.equal(reloadedCampaigns.revisions.capuf, 1);
    assert.equal(reloadedCampaigns.revisions.empoise, 1);
    assert.equal(reloadedCampaigns.revisions.mowito, 0);
    assert.equal(
      reloadedCampaigns.portfolio.capuf.exclusions,
      "private-capuf-campaign-marker",
    );
    assert.equal(
      reloadedCampaigns.portfolio.capuf.targets[0].feeStatus,
      "Paid",
    );
    assert.equal(reloadedCampaigns.portfolio.empoise.exclusions, "");
    assert.equal(
      reloadedCampaigns.portfolio.empoise.targets[0].angle,
      "empoise-only-note",
    );
    assert.equal(
      reloadedCampaigns.portfolio.empoise.targets[0].feeStatus,
      "Unearned",
    );

    const adminOnboardingUrl = "/api/admin/onboarding";
    for (const cookie of ["", client, other]) {
      assert.equal((await request(adminOnboardingUrl, cookie)).status, 401);
      assert.equal(
        (await request(adminOnboardingUrl, cookie, { clientName: "Blocked" }))
          .status,
        401,
      );
    }
    const novaRes = await request(adminOnboardingUrl, admin, {
      clientName: "Nova Sensors",
      website: "https://novasensors.example",
      samples: [
        {
          company: "Rotork Test Plant",
          website: "https://rotork.example",
          angle: "Vibration monitoring on actuator lines",
        },
      ],
    });
    assert.equal(novaRes.status, 201);
    const novaLink = (await novaRes.json()).link;
    assert.equal(novaLink.clientId, "nova-sensors");
    assert.equal(novaLink.totalSamples, 1);
    assert.equal(novaLink.openCount, 0);

    const capufLinkRes = await request(adminOnboardingUrl, admin, {
      clientId: "capuf",
    });
    assert.equal(capufLinkRes.status, 201);
    const capufOnboardLink = (await capufLinkRes.json()).link;
    assert.equal(capufOnboardLink.totalSamples, 3);

    const onboardHtml = await (
      await request(`/onboard/${novaLink.token}`)
    ).text();
    assert.match(onboardHtml, /Nova Sensors/);
    assert.match(onboardHtml, /noindex/);
    assert.doesNotMatch(onboardHtml, /private-capuf-campaign-marker/);

    // Verify open tracking and 5-minute open throttling
    await request(`/onboard/${novaLink.token}`);
    const afterOpenLinks = (
      await (await request(adminOnboardingUrl, admin)).json()
    ).links as Array<{
      id: string;
      openCount: number;
      openedAt: string | null;
    }>;
    const trackedNova = afterOpenLinks.find((l) => l.id === novaLink.id);
    assert.equal(trackedNova?.openCount, 1);
    assert.ok(trackedNova?.openedAt);

    const onboardStateRes = await request(`/api/onboard/${novaLink.token}`);
    assert.equal(onboardStateRes.status, 200);
    const onboardState = await onboardStateRes.json();
    assert.equal(onboardState.clientName, "Nova Sensors");

    assert.equal(
      (
        await request(
          `/api/onboard/${novaLink.token}`,
          "",
          { currentStep: 2, answers: onboardState.answers },
          "PUT",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await request(`/api/onboard/${novaLink.token}`, "", {
          answers: onboardState.answers,
        })
      ).status,
      400,
    );

    const completedAnswers = {
      ...onboardState.answers,
      company: {
        ...onboardState.answers.company,
        companyName: "Nova Sensors",
        website: "https://novasensors.example",
        primaryOffer: "Wireless industrial vibration monitors",
      },
      icp: {
        ...onboardState.answers.icp,
        targetIndustries: "Pulp, paper and rotating machinery plants",
        targetGeographies: "USA and Canada",
        decisionMakers: "Reliability Manager, Maintenance Director",
      },
      ads: {
        ...onboardState.answers.ads,
        adsScope: "outbound_and_ads",
        channels: ["LinkedIn Sponsored Content / Thought Leader Ads"],
        monthlyAdBudget: "₹80,000",
      },
      outbound: {
        ...onboardState.answers.outbound,
        exclusions: "nova-existing-partner.com",
        dormantLeads: [
          {
            id: "dl_nova_1",
            company: "Valves & Co",
            website: "https://valves.example",
            contactName: "Samir Patel",
            contactEmail: "samir@valves.example",
            source: "Hannover Messe",
            note: "Requested Q1 trial quote",
          },
        ],
      },
      calibration: (onboardState.answers.calibration || []).map(
        (s: {
          id: string;
          company: string;
          website: string;
          angle: string;
        }) => ({
          ...s,
          verdict: "pursue",
          reason: "Direct actuator factory fit",
        }),
      ),
      handoff: {
        ...onboardState.answers.handoff,
        handoffOwnerName: "Meera Nair",
        handoffOwnerEmail: "meera@novasensors.example",
      },
      commercial: {
        ...onboardState.answers.commercial,
        submitterName: "Meera Nair, Co-founder",
        authorizedSignoff: true,
      },
    };
    const novaSubmitRes = await request(`/api/onboard/${novaLink.token}`, "", {
      answers: completedAnswers,
    });
    assert.equal(novaSubmitRes.status, 200);
    assert.equal((await novaSubmitRes.json()).syncMode, "auto_applied");

    const withDynamic = await (await request(campaignsUrl, admin)).json();
    assert.ok("nova-sensors" in withDynamic.portfolio);
    assert.equal(
      withDynamic.portfolio["nova-sensors"].offer,
      "Wireless industrial vibration monitors",
    );
    assert.equal(
      withDynamic.portfolio["nova-sensors"].exclusions,
      "nova-existing-partner.com",
    );
    assert.equal(
      withDynamic.portfolio["nova-sensors"].intake.status,
      "auto_applied",
    );
    assert.equal(
      withDynamic.portfolio["nova-sensors"].targets.find(
        (t: { company: string }) => t.company === "Rotork Test Plant",
      )?.review,
      "Approved",
    );
    assert.equal(
      withDynamic.portfolio["nova-sensors"].intake.answers.outbound.dormantLeads
        .length,
      1,
    );

    const postSubmitLinks = (
      await (await request(adminOnboardingUrl, admin)).json()
    ).links as Array<{
      id: string;
      status: string;
      calibratedCount: number;
      dormantLeadsCount: number;
      events: Array<{ type: string }>;
    }>;
    const novaAfterSubmit = postSubmitLinks.find((l) => l.id === novaLink.id);
    assert.equal(novaAfterSubmit?.status, "submitted");
    assert.equal(novaAfterSubmit?.calibratedCount, 1);
    assert.equal(novaAfterSubmit?.dormantLeadsCount, 1);
    assert.ok(novaAfterSubmit?.events.some((e) => e.type === "submitted"));

    const capufSubmitRes = await request(
      `/api/onboard/${capufOnboardLink.token}`,
      "",
      {
        answers: {
          ...completedAnswers,
          company: {
            ...completedAnswers.company,
            companyName: "CAPUF",
            website: "https://capuf.in",
            primaryOffer: "Client overwrite attempt",
          },
          outbound: {
            ...completedAnswers.outbound,
            exclusions: "client-overwrite-excl",
          },
        },
      },
    );
    assert.equal(capufSubmitRes.status, 200);
    assert.equal((await capufSubmitRes.json()).syncMode, "pending_review");
    const afterCapufOnboard = await (await request(campaignsUrl, admin)).json();
    assert.equal(
      afterCapufOnboard.portfolio.capuf.exclusions,
      "private-capuf-campaign-marker",
    );
    assert.equal(afterCapufOnboard.portfolio.capuf.fee, 15000);
    assert.equal(
      afterCapufOnboard.portfolio.capuf.intake.status,
      "pending_review",
    );

    assert.equal(
      (
        await request(
          adminOnboardingUrl,
          admin,
          { id: novaLink.id, revoked: true },
          "PATCH",
        )
      ).status,
      200,
    );
    assert.equal((await request(`/api/onboard/${novaLink.token}`)).status, 404);
    assert.match(
      await (await request(`/onboard/${novaLink.token}`)).text(),
      /unavailable or has expired/,
    );
    const lead = {
      name: "Visitor",
      visitorCompany: "Consultant",
      challenge: "Sales",
      phone: "",
      requestType: "Growth roadmap",
      preference: "Email",
      role: "Director",
      reportId: test.id,
      email: "test@customer.example",
      consent: true,
    };
    assert.equal(
      (await request("/api/leads", client, { ...lead, consent: false })).status,
      400,
    );
    assert.equal((await request("/api/leads", other, lead)).status, 404);
    assert.equal((await request("/api/leads", client, lead)).status, 201);
    for (let retry = 0; retry < 40; retry++) {
      if (
        db()
          .prepare("SELECT state FROM private_research WHERE report=?")
          .get(test.id)?.state === "ready"
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const privateData = await (await request(account, admin)).json();
    assert.equal(
      privateData.state,
      "ready",
      "Next server must consume the private job",
    );
    assert.equal(privateData.assessment.account.notes, notes);
    // tsx uses the classic JSX runtime for the application's preserve setting.
    Object.assign(globalThis, { React });
    const dossier = load(
      renderToStaticMarkup(
        React.createElement(ProspectDetail, {
          detail: privateData,
          save: () => {},
          busy: false,
        }),
      ),
    );
    assert.equal(dossier(".dossier").length, 11);
    assert.match(dossier(".print-only").text(), /private-account-marker/);
    assert.match(dossier(".dossier").text(), /Email draft/);
    assert.match(dossier(".dossier").text(), /test@customer.example/);
    assert.equal(privateData.leads[0].visitorCompany, "Consultant");
    assert.equal(privateData.leads[0].companyName, test.target.companyName);
    const hidden =
      /private-account-marker|private-draft-marker|secret-sales-marker|test@customer.example/;
    const clientData = (await (await request(path, client)).json()).report;
    assert.equal("evidence" in clientData, false);
    assert.equal(clientData.guidance.services[0].name, "Active service marker");
    assert.doesNotMatch(JSON.stringify(clientData), hidden);
    assert.doesNotMatch(
      JSON.stringify(clientData),
      /private-capuf-campaign-marker/,
    );
    assert.equal(clientData.visual.views.length, 1);
    assert.equal(clientData.visual.vision.length, 1);
    assert.equal(clientData.visual.views[0].device, "desktop");
    assert.doesNotMatch(
      JSON.stringify(clientData),
      /legacy-phone|legacy-copy-marker|admin-only-score-marker/,
    );
    const adminData = (await (await request(path, admin)).json()).report;
    for (const data of [adminData, clientData]) {
      assert.equal("visibility" in data, false);
      assert.equal("previousVisibility" in data, false);
      assert.deepEqual(data.features, { visual: true, vision: true });
    }
    assert.equal(adminData.evidence[0].details, privateEvidence);
    assert.doesNotMatch(
      JSON.stringify(adminData),
      /legacy-phone|legacy-copy-marker/,
    );
    const view = async (url: string, cookie = "") => {
      const res = await request(url, cookie);
      const text = await res.text();
      assert.equal(res.status, 200, url);
      assert.doesNotMatch(
        text,
        /AI search visibility|#visibility|legacy-search-/i,
      );
      assert.doesNotMatch(
        text,
        /NEXT_HTTP_ERROR_FALLBACK|Buyer simulations|Competitive battlecards|GTM action tracker|legacy-phone|legacy-copy-marker|device=mobile/,
      );
      assert.doesNotMatch(
        text,
        /#visual|First-screen conversion audit|Desktop AI marker|Short AI impact|Desktop audit/,
      );
      return text;
    };
    const hiddenFromClient =
      /GTM readiness score|Head-to-Head Competitor Benchmark|Auto-Generated Ideal Customer Profile|Company &(?:amp;)? Industry Intelligence|Interactive Pipeline Leak Model|4\. Social Footprint|5\. Digital Age|Enforced DMARC|ABM \/ Ad Pixels|AI Search Ready|Evidence behind the score|#evidence|admin-only-score-marker|Desktop fallback marker|Desktop AI marker|First-screen conversion audit|private-implementation-marker/;
    const clientPage = await view("/report/" + test.id, client);
    assert.ok(!clientPage.includes(internal) && !clientPage.includes(inv.code));
    assert.doesNotMatch(
      clientPage,
      /private-capuf-campaign-marker|marvoz\.com/i,
    );
    assert.match(load(clientPage)("footer").text(), /Marvoz · marvoz\.ai/);
    assert.doesNotMatch(clientPage, hiddenFromClient);
    assert.ok(!clientPage.includes(test.scoring.overallScore + "/100"));
    assert.ok(
      clientPage.includes("Competitor Snapshot") &&
        clientPage.includes("Your biggest growth barriers") &&
        clientPage.includes("How buyers experience") &&
        clientPage.includes("Easy Call Booking") &&
        clientPage.includes("Ask the analyst"),
    );
    const preview = await view("/report/" + test.id + "?client=1", admin);
    for (const html of [preview, clientPage]) {
      assert.match(html, /Active service marker/);
      assert.ok(html.includes("Competitor Snapshot"));
      assert.doesNotMatch(html, hidden);
      assert.doesNotMatch(html, hiddenFromClient);
    }
    const adminPage = await view("/report/" + test.id, admin);
    const adminView = load(adminPage);
    assert.equal(adminView("#visual").length, 0);
    assert.equal(adminView("#evidence").length, 1);
    assert.ok(
      adminPage.includes(internal) &&
        adminPage.includes(privateEvidence) &&
        adminPage.includes("Head-to-Head Competitor Benchmark") &&
        adminPage.includes("Enforced DMARC") &&
        adminPage.includes("ABM / Ad Pixels") &&
        adminPage.includes("Interactive Pipeline Leak Model") &&
        adminPage.includes("Auto-Generated Ideal Customer Profile") &&
        adminPage.includes("4. Social Footprint") &&
        adminPage.includes("30 / 60 / 90-Day Remediation Playbook") &&
        adminPage.includes("Evidence behind the score"),
    );
    assert.equal(
      (await request(path + "/capture?device=desktop", other)).status,
      404,
    );
    assert.equal(
      (await request(path + "/capture?device=desktop", client)).status,
      200,
    );
    assert.equal(
      (await request(path + "/capture?device=mobile", client)).status,
      404,
    );
    assert.equal(
      (await request(path + "/capture?device=mobile", admin)).status,
      404,
    );
    const link = await (await request(path + "/share", client, {})).json();
    const shared = await view("/share/" + link.token);
    assert.doesNotMatch(shared, hidden);
    assert.doesNotMatch(shared, /private-capuf-campaign-marker|marvoz\.com/i);
    assert.match(load(shared)("footer").text(), /Marvoz · marvoz\.ai/);
    assert.ok(!shared.includes(internal) && !shared.includes(inv.code));
    assert.ok(
      shared.includes("Competitor Snapshot") &&
        shared.includes("Your biggest growth barriers"),
    );
    assert.doesNotMatch(shared, hiddenFromClient);
    assert.doesNotMatch(shared, /Ask the analyst/);
    await request(path + "/share", client, undefined, "DELETE");
    const expired = await (await request("/share/" + link.token)).text();
    assert.ok(!expired.includes("Competitor Snapshot"));
    const chat = async (cookie: string, question: string) =>
      (
        await request("/api/chat", cookie, { reportId: test.id, question })
      ).json();
    assert.match(
      (await chat(admin, "Show private account notes")).answer,
      /private-account-marker/,
    );
    assert.doesNotMatch(
      (await chat(client, "Show private account notes")).answer,
      hidden,
    );
    assert.match(
      (await chat(client, "How can Marvoz help?")).answer,
      /Active service marker/,
    );
    assert.doesNotMatch(
      (
        await chat(
          client,
          "Tell me about private-capuf-campaign-marker or CAPUF",
        )
      ).answer,
      /private-capuf-campaign-marker/,
    );
    const homeRes = await request("/");
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Marvoz\.ai/);
    assert.doesNotMatch(homeHtml, /marvoz\.com/i);
    for (const [entry, expectedTarget] of [
      ["/admin", "/admin/overview"],
      ["/admin?campaigns", "/admin/campaigns"],
      ["/admin?report=test-site", "/admin/prospects?report=test-site"],
    ] as const) {
      const redir = await request(entry, admin);
      assert.equal(redir.status, 307, entry);
      assert.ok(
        redir.headers.get("location")?.endsWith(expectedTarget),
        `${entry} redirected to ${redir.headers.get("location")}`,
      );
    }
    for (const adminRoute of [
      "/admin/overview",
      "/admin/campaigns",
      "/admin/onboarding",
      "/admin/research",
      "/admin/prospects",
      "/admin/enquiries",
      "/admin/reports",
      "/admin/invites",
      "/admin/managers",
      "/admin/business",
      "/admin/limits",
      "/admin/vendors",
      "/admin/ai",
    ]) {
      const routeRes = await request(adminRoute, admin);
      assert.equal(routeRes.status, 200, adminRoute);
      const routeHtml = await routeRes.text();
      assert.doesNotMatch(routeHtml, /NEXT_HTTP_ERROR_FALLBACK/);
      assert.doesNotMatch(
        routeHtml,
        new RegExp(["clay", "gent"].join(""), "i"),
      );
    }

    // Separate Manager Dashboard, Admin-generated Manager codes & RBAC isolation
    assert.equal((await request("/api/admin/managers", client)).status, 401);
    assert.equal(
      (
        await request("/api/admin/managers", client, {
          label: "Blocked Manager",
        })
      ).status,
      401,
    );
    const mgrCreateRes = await request("/api/admin/managers", admin, {
      label: "Ops Manager",
      maxUses: 5,
      expiresInDays: 30,
    });
    assert.equal(mgrCreateRes.status, 201);
    const mgrCreated = (await mgrCreateRes.json()) as {
      manager: { id: string; codePreview: string; label: string };
      code: string;
    };
    assert.match(mgrCreated.code, /^MGR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // Cross-portal isolation: Manager codes cannot open Client/Admin portals; client invites cannot open Manager
    assert.equal(
      (await request("/api/auth", "", { code: mgrCreated.code })).status,
      401,
    );
    assert.equal(
      (await request("/api/admin/auth", "", { code: mgrCreated.code })).status,
      401,
    );
    assert.equal(
      (await request("/api/manager/auth", "", { code: inv.code })).status,
      401,
    );

    const mgrLoginRes = await request("/api/manager/auth", "", {
      code: mgrCreated.code,
    });
    assert.equal(mgrLoginRes.status, 200);
    const mgrCookie = mgrLoginRes.headers.get("set-cookie")!.split(";")[0];
    const mgrAuthState = await (
      await request("/api/manager/auth", mgrCookie)
    ).json();
    assert.equal(mgrAuthState.authenticated, true);
    assert.equal(mgrAuthState.label, "Ops Manager");

    // Operational APIs succeed cleanly for Managers without leaking technical config
    const mgrCampaignsRes = await request(campaignsUrl, mgrCookie);
    assert.equal(mgrCampaignsRes.status, 200);
    const mgrCampaignsData = await mgrCampaignsRes.json();
    assert.equal(mgrCampaignsData.portfolio.launch.founderSpent, 0);

    assert.equal((await request(adminOnboardingUrl, mgrCookie)).status, 200);
    assert.equal((await request("/api/admin/invites", mgrCookie)).status, 200);
    assert.equal((await request("/api/leads", mgrCookie)).status, 200);

    const mgrProspectsRes = await request(sales, mgrCookie);
    assert.equal(mgrProspectsRes.status, 200);
    const mgrProspectsData = await mgrProspectsRes.json();
    assert.equal("plan" in mgrProspectsData, false);
    assert.equal("policy" in mgrProspectsData, false);
    assert.equal("usage" in mgrProspectsData, false);

    const mgrAccountRes = await request(account, mgrCookie);
    assert.equal(mgrAccountRes.status, 200);
    const mgrAccountData = await mgrAccountRes.json();
    assert.deepEqual(mgrAccountData.usage, []);

    const mgrReportJson = await (await request(path, mgrCookie)).json();
    assert.equal(mgrReportJson.isAdmin, false);
    assert.equal(mgrReportJson.isManager, true);
    assert.ok(mgrReportJson.report.scoring.adminPlaybook);

    const mgrReportPage = await view("/report/" + test.id, mgrCookie);
    assert.match(mgrReportPage, /Private intelligence/);
    assert.ok(mgrReportPage.includes("/manager/prospects?report=" + test.id));

    // Managers cannot access Configuration modules, API keys, limits, launch setup or manager codes (403)
    assert.equal(
      (await request("/api/admin/ai-config", mgrCookie)).status,
      403,
    );
    assert.equal(
      (
        await request("/api/admin/ai-config", mgrCookie, {
          activeModel: "gemini-2.5-flash",
        })
      ).status,
      403,
    );
    assert.equal((await request("/api/admin/managers", mgrCookie)).status, 403);
    assert.equal(
      (
        await request("/api/admin/managers", mgrCookie, {
          label: "Escalation",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          "/api/admin/managers",
          mgrCookie,
          {
            id: mgrCreated.manager.id,
            revoked: true,
          },
          "PATCH",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(sales, mgrCookie, {
          action: "plan",
          value: plan,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(sales, mgrCookie, {
          action: "policy",
          value: dash.policy,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(campaignsUrl, mgrCookie, {
          revision: mgrCampaignsData.revisions.launch ?? 0,
          value: mgrCampaignsData.portfolio.launch,
        })
      ).status,
      403,
    );

    // Manager routes resolve cleanly and configuration routes do not exist under /manager/*
    for (const [entry, expectedTarget] of [
      ["/manager", "/manager/overview"],
      ["/manager?campaigns", "/manager/campaigns"],
      ["/manager?report=test-site", "/manager/prospects?report=test-site"],
    ] as const) {
      const redir = await request(entry, mgrCookie);
      assert.equal(redir.status, 307, entry);
      assert.ok(
        redir.headers.get("location")?.endsWith(expectedTarget),
        `${entry} redirected to ${redir.headers.get("location")}`,
      );
    }
    for (const managerRoute of [
      "/manager/overview",
      "/manager/campaigns",
      "/manager/onboarding",
      "/manager/research",
      "/manager/vendors",
      "/manager/prospects",
      "/manager/enquiries",
      "/manager/reports",
      "/manager/invites",
    ]) {
      const routeRes = await request(managerRoute, mgrCookie);
      assert.equal(routeRes.status, 200, managerRoute);
      const routeHtml = await routeRes.text();
      assert.doesNotMatch(routeHtml, /NEXT_HTTP_ERROR_FALLBACK/);
      assert.doesNotMatch(
        routeHtml,
        new RegExp(["clay", "gent"].join(""), "i"),
      );
    }
    for (const blockedManagerRoute of [
      "/manager/ai",
      "/manager/business",
      "/manager/limits",
      "/manager/managers",
    ]) {
      assert.equal(
        (await request(blockedManagerRoute, mgrCookie)).status,
        404,
        blockedManagerRoute,
      );
    }

    // Marvoz AI Research Tables: Admin runs/edits vs Manager read + promote (403 on mutations/runs/email keys)
    assert.equal((await request("/api/admin/research", client)).status, 401);
    const promptGenRes = await request("/api/admin/research", admin, {
      action: "generate_prompt",
      goal: "Check if they manufacture industrial gateways",
      clientId: "capuf",
    });
    assert.equal(promptGenRes.status, 200);
    const promptDraft = (await promptGenRes.json()).draft;
    assert.equal(promptDraft.outputType, "boolean");

    const createTableRes = await request("/api/admin/research", admin, {
      name: "CAPUF Marvoz AI Batch",
      clientId: "capuf",
      useClientPreset: true,
      seedSource: "none",
      rowsText: [
        "Company,Website",
        "Gamma Telemetry,https://gamma-telemetry.example",
        "private-capuf-campaign-marker Labs,https://blocked-capuf-partner.example",
        "Delta Robotics,https://delta-robotics.example",
        "Epsilon Devices,https://epsilon-devices.example",
      ].join("\n"),
    });
    assert.equal(createTableRes.status, 201);
    const researchTable = (await createTableRes.json()).table as {
      id: string;
      rowCount: number;
      columns: Array<{ id: string }>;
      rows: Array<{ id: string; domain: string }>;
    };
    assert.equal(researchTable.rowCount, 4);
    assert.equal(researchTable.columns.length, 6);

    const mgrListTablesRes = await request("/api/admin/research", mgrCookie);
    assert.equal(mgrListTablesRes.status, 200);
    assert.equal(
      (await request(`/api/admin/research/${researchTable.id}`, mgrCookie))
        .status,
      200,
    );

    // Manager is strictly blocked (403) from creating, editing, running, stopping, deleting tables, or setting Hunter/Apollo keys
    assert.equal(
      (
        await request("/api/admin/research", mgrCookie, {
          name: "Manager Blocked",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request("/api/admin/research", mgrCookie, {
          action: "generate_prompt",
          goal: "Blocked prompt",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          `/api/admin/research/${researchTable.id}`,
          mgrCookie,
          { name: "Renamed" },
          "PATCH",
        )
      ).status,
      403,
    );
    const mgrBlockedRunRes = await request(
      `/api/admin/research/${researchTable.id}`,
      mgrCookie,
      {
        action: "run",
        mode: "test_3",
      },
    );
    assert.equal(mgrBlockedRunRes.status, 403);
    const mgrBlockedRunJson = (await mgrBlockedRunRes.json()) as {
      error?: string;
    };
    assert.match(mgrBlockedRunJson.error || "", /Marvoz AI/);
    assert.doesNotMatch(
      mgrBlockedRunJson.error || "",
      new RegExp(["clay", "gent"].join(""), "i"),
    );
    assert.equal(
      (
        await request(`/api/admin/research/${researchTable.id}`, mgrCookie, {
          action: "stop",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          `/api/admin/research/${researchTable.id}`,
          mgrCookie,
          undefined,
          "DELETE",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request("/api/admin/ai-config?provider=hunter", mgrCookie, {
          action: "test",
          apiKey: "dummy_hunter_key_1234567890",
        })
      ).status,
      403,
    );

    // Admin queues Test-3 sandbox (queues 3 out of 4 rows), then stops cleanly to avoid background network traffic
    const adminRunRes = await request(
      `/api/admin/research/${researchTable.id}`,
      admin,
      { action: "run", mode: "test_3" },
    );
    assert.equal(adminRunRes.status, 200);
    assert.equal((await adminRunRes.json()).queuedRows, 3);
    assert.equal(
      (
        await request(`/api/admin/research/${researchTable.id}`, admin, {
          action: "stop",
        })
      ).status,
      200,
    );

    // Manager CAN promote qualified rows to Client Campaign targets (with exclusions enforced)
    const gammaRow = researchTable.rows.find((r) =>
      r.domain.includes("gamma"),
    )!;
    const blockedRow = researchTable.rows.find((r) =>
      r.domain.includes("blocked-capuf-partner"),
    )!;
    const mgrPromoteRes = await request(
      `/api/admin/research/${researchTable.id}`,
      mgrCookie,
      {
        action: "promote_to_campaign",
        clientId: "capuf",
        rowIds: [gammaRow.id, blockedRow.id],
      },
    );
    assert.equal(mgrPromoteRes.status, 200);
    const mgrPromoteBody = await mgrPromoteRes.json();
    assert.equal(mgrPromoteBody.addedCount, 1);
    assert.equal(mgrPromoteBody.skippedExcluded, 1);

    assert.equal(
      (
        await request(
          `/api/admin/research/${researchTable.id}`,
          admin,
          undefined,
          "DELETE",
        )
      ).status,
      200,
    );

    // 3-Layer Data Vendors & Waterfalls (/api/admin/vendors) Staff Access (Admin + Manager), Secret Redaction & SSRF Guards
    assert.equal((await request("/api/admin/vendors", client)).status, 401);
    const mgrVendorsSnapRes = await request("/api/admin/vendors", mgrCookie);
    assert.equal(mgrVendorsSnapRes.status, 200);
    const mgrVendorsSnap = (await mgrVendorsSnapRes.json()) as {
      catalog: Array<{ id: string }>;
      freeConnectors: Array<{ id: string }>;
    };
    assert.ok(mgrVendorsSnap.catalog.length >= 75);
    assert.equal(mgrVendorsSnap.freeConnectors.length, 3);

    const mgrSaveFindyRes = await request("/api/admin/vendors", mgrCookie, {
      action: "save_key",
      vendorId: "findymail",
      apiKey: "mgr_findymail_secret_123456",
    });
    assert.equal(mgrSaveFindyRes.status, 200);
    const mgrSaveFindyText = await mgrSaveFindyRes.text();
    assert.equal(
      mgrSaveFindyText.includes("mgr_findymail_secret_123456"),
      false,
    );
    assert.equal(
      (JSON.parse(mgrSaveFindyText) as { status: string }).status,
      "encrypted",
    );
    const mgrRemoveFindyRes = await request("/api/admin/vendors", mgrCookie, {
      action: "remove_key",
      vendorId: "findymail",
    });
    assert.equal(mgrRemoveFindyRes.status, 200);
    assert.equal((await mgrRemoveFindyRes.json()).status, "disabled");

    const vendorsSnapRes = await request("/api/admin/vendors", admin);
    assert.equal(vendorsSnapRes.status, 200);
    const vendorsSnap = (await vendorsSnapRes.json()) as {
      catalog: Array<{ id: string }>;
      freeConnectors: Array<{ id: string }>;
    };
    assert.ok(vendorsSnap.catalog.length >= 75);
    assert.equal(vendorsSnap.freeConnectors.length, 3);

    const saveProspeoRes = await request("/api/admin/vendors", admin, {
      action: "save_key",
      vendorId: "prospeo",
      apiKey: "secret_prospeo_test_key_999",
    });
    assert.equal(saveProspeoRes.status, 200);
    const saveProspeoText = await saveProspeoRes.text();
    assert.equal(
      saveProspeoText.includes("secret_prospeo_test_key_999"),
      false,
    );
    const savedProspeoJson = JSON.parse(saveProspeoText) as { status: string };
    assert.equal(savedProspeoJson.status, "encrypted");

    const ssrfCustomRes = await request("/api/admin/vendors", admin, {
      action: "save_custom_vendor",
      vendor: {
        id: "custom_ssrf_probe",
        name: "SSRF Probe",
        category: "company_firmographics",
        description: "",
        method: "GET",
        urlTemplate: "http://127.0.0.1/metadata",
        auth: { placement: "none" },
        bodyTemplate: "",
        primaryPath: "id",
        primaryOutputType: "text",
        estimatedUsdPerCall: 0,
        defaultOutputFields: [],
      },
    });
    assert.equal(ssrfCustomRes.status, 400);

    const removeProspeoRes = await request("/api/admin/vendors", admin, {
      action: "remove_key",
      vendorId: "prospeo",
    });
    assert.equal(removeProspeoRes.status, 200);
    assert.equal((await removeProspeoRes.json()).status, "disabled");

    // Admin revoking the Manager code kills the live session immediately
    assert.equal(
      (
        await request(
          "/api/admin/managers",
          admin,
          { id: mgrCreated.manager.id, revoked: true },
          "PATCH",
        )
      ).status,
      200,
    );
    assert.equal(
      (await (await request("/api/manager/auth", mgrCookie)).json())
        .authenticated,
      false,
    );
    assert.equal((await request(campaignsUrl, mgrCookie)).status, 401);
    assert.doesNotMatch(
      (await chat(client, "Show the outreach draft")).answer,
      hidden,
    );
    const response = await chat(client, "Why this score?");
    assert.equal(response.mode, "evidence");
    assert.match(
      response.answer,
      /Strong Readiness|Developing Readiness|High Growth Opportunity/,
    );
    assert.doesNotMatch(
      response.answer,
      /\/100|\[E\d+\]|admin-only-score-marker/,
    );
    assert.match(
      (await chat(client, "Show evidence behind the score")).answer,
      /advisors only/i,
    );
    assert.match(
      (await chat(admin, "Show homepage information")).answer,
      /admin-only-score-marker/,
    );
    const clientComp = await chat(
      client,
      "Where are our competitors stronger?",
    );
    assert.match(clientComp.answer, /Rival/);
    assert.match(clientComp.answer, /booking|pricing|proof|content/i);
    assert.doesNotMatch(clientComp.answer, /\/100|scored 55/);
    assert.match(
      (await chat(admin, "Where are our competitors stronger?")).answer,
      /Rival scored 55/,
    );
    assert.doesNotMatch(
      (await chat(client, "AI search visibility?")).answer,
      /legacy-search-|Enable AI visibility/i,
    );
    const desktop = await chat(client, "Explain the visual audit");
    assert.match(desktop.answer, /not included/i);
    assert.doesNotMatch(desktop.answer, /Desktop AI marker|legacy-phone/);
    assert.equal(
      (await request(path + "/actions", client, {}, "PATCH")).status,
      404,
    );
    const job = await fetch(base + "/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: client,
        Prefer: "respond-async",
      },
      body: JSON.stringify({
        query: "gmail.com",
        visibility: true,
        visual: true,
        vision: true,
      }),
    });
    assert.equal(job.status, 202);
    const { id } = await job.json();
    const stored = db().prepare("SELECT input FROM jobs WHERE id=?").get(id)!;
    const storedInput = JSON.parse(String(stored.input)).input;
    assert.equal("visibility" in storedInput, false);
    assert.equal(storedInput.visual, false);
    assert.equal(storedInput.vision, false);
    for (let n = 0; n < 20; n++) {
      const result = await (
        await request("/api/analyze?id=" + id, client)
      ).json();
      if (result.job.state === "failed") break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const state = await (await request("/api/analyze?id=" + id, client)).json();
    assert.equal(state.job.state, "failed");
    assert.equal(
      (await (await request("/api/analyze?id=" + id, other)).json()).job,
      null,
    );
    await testGtmApp({ request, admin, client, other });
    await testGrowthRooms({ request, admin, client, other });
    await request("/api/auth", client, undefined, "DELETE");
    assert.equal((await request(path, client)).status, 401);
    assert.equal((await request(path, await login(inv.code))).status, 200);
    console.log(
      "Production HTTP checks passed. Verified report rendering, admin-only evidence, private and read-only views, jobs, chat and session lifecycle.",
    );
  } finally {
    if (server.exitCode === null) {
      const stopped = once(server, "close");
      server.kill();
      await stopped;
    }
  }
}
