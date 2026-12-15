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
import { createClientSessionToken, parseClientSessionToken } from "../src/lib/auth";

export async function testApp() {
  const report = (await getReport("fixture"))!;
  const inv = await createInviteCode({ maxUses: 5 });
  const { sessionId } = parseClientSessionToken(createClientSessionToken(inv.code))!;
  const internal = "private-implementation-marker";
  const test = { ...report, id: "test-site", ownerSessionId: sessionId, inviteCode: inv.code };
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
      categoryScores: { websiteInfo: 60, security: 50, socialFootprint: 30, digitalFootprint: 60, digitalAge: 65 },
      overallScore: 55,
      grade: "D",
    },
  ];
  test.visual = {
    views: [
      { device: "desktop", width: 1440, height: 900, heading: "Demo", findings: ["Desktop fallback marker"] },
    ],
    vision: [{ device: "desktop", observation: "Desktop AI marker", impact: "Short AI impact" }],
  };
  await saveReport(test, { desktop: Buffer.from("synthetic capture") });
  // Leave exactly one job to verify Next instrumentation against cached public research.
  db().prepare("DELETE FROM private_research WHERE state='queued' AND report<>?").run(test.id);
  assert.ok(
    db()
      .prepare("SELECT report FROM private_research WHERE domain=? AND state='ready'")
      .get(test.target.rootDomain),
  );
  // Existing installations can have complete reports and images for both devices.
  const legacy = JSON.parse(JSON.stringify(test));
  legacy.features = { visual: true, vision: true, visibility: true };
  legacy.visibility = [{ prompt: "legacy-search-query", answer: "legacy-search-answer", mentioned: [] }];
  legacy.previousVisibility = [{ prompt: "legacy-search-previous", mentioned: [] }];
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
  db().prepare("UPDATE reports SET body=? WHERE id=?").run(JSON.stringify(legacy), test.id);
  db().prepare("INSERT INTO captures VALUES(?, 'mobile', ?)").run(test.id, Buffer.from("legacy-phone-image"));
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
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      stdio: "inherit",
      windowsHide: true,
      env: { ...process.env, MARVOZ_WORKER: "on", NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
    },
  );
  try {
    const request = (path: string, cookie = "", data?: object, method?: string) =>
      fetch(base + path, {
        method: method || (data ? "POST" : "GET"),
        redirect: "manual",
        headers: { cookie, "Content-Type": "application/json" },
        body: data ? JSON.stringify(data) : undefined,
      });
    for (let i = 0; i < 60; i++) {
      if (server.exitCode !== null) throw Error("Production test server failed.");
      try {
        const res = await request("/api/auth");
        if (res.ok) break;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const login = async (code: string, admin = false) => {
      const result = await request(admin ? "/api/admin/auth" : "/api/auth", "", { code });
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
    assert.equal((await request(sales, client, { action: "research", id: test.id, extended: true })).status, 401);
    const dash = await (await request(sales, admin)).json();
    assert.ok(dash.accounts.some((a: { domain: string }) => a.domain === test.target.rootDomain));
    const plan = dash.plan;
    Object.assign(plan.services[0], {
      active: true,
      name: "Active service marker",
      approach: "secret-sales-marker",
    });
    plan.services[1].name = "private-draft-marker";
    assert.equal((await request(sales, admin, { action: "plan", value: plan })).status, 200);
    assert.equal(
      (await request(sales, admin, { action: "plan", value: { ...plan, booking: "javascript:void(0)" } })).status,
      400,
    );
    const notes = "private-account-marker";
    assert.equal(
      (
        await request(sales, admin, {
          action: "account",
          id: test.id,
          value: { notes, followUp: "2026-06-12", value: 4200, stage: "Qualified" },
        })
      ).status,
      200,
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
    assert.equal((await request("/api/leads", client, { ...lead, consent: false })).status, 400);
    assert.equal((await request("/api/leads", other, lead)).status, 404);
    assert.equal((await request("/api/leads", client, lead)).status, 201);
    for (let retry = 0; retry < 40; retry++) {
      if (db().prepare("SELECT state FROM private_research WHERE report=?").get(test.id)?.state === "ready") break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const privateData = await (await request(account, admin)).json();
    assert.equal(privateData.state, "ready", "Next server must consume the private job");
    assert.equal(privateData.assessment.account.notes, notes);
    // tsx uses the classic JSX runtime for the application's preserve setting.
    Object.assign(globalThis, { React });
    const dossier = load(
      renderToStaticMarkup(
        React.createElement(ProspectDetail, { detail: privateData, save: () => {}, busy: false }),
      ),
    );
    assert.equal(dossier(".dossier").length, 11);
    assert.match(dossier(".print-only").text(), /private-account-marker/);
    assert.match(dossier(".dossier").text(), /Email draft/);
    assert.match(dossier(".dossier").text(), /test@customer.example/);
    assert.equal(privateData.leads[0].visitorCompany, "Consultant");
    assert.equal(privateData.leads[0].companyName, test.target.companyName);
    const hidden = /private-account-marker|private-draft-marker|secret-sales-marker|test@customer.example/;
    const clientData = (await (await request(path, client)).json()).report;
    assert.equal("evidence" in clientData, false);
    assert.equal(clientData.guidance.services[0].name, "Active service marker");
    assert.doesNotMatch(JSON.stringify(clientData), hidden);
    assert.equal(clientData.visual.views.length, 1);
    assert.equal(clientData.visual.vision.length, 1);
    assert.equal(clientData.visual.views[0].device, "desktop");
    assert.doesNotMatch(JSON.stringify(clientData), /legacy-phone|legacy-copy-marker|admin-only-score-marker/);
    const adminData = (await (await request(path, admin)).json()).report;
    for (const data of [adminData, clientData]) {
      assert.equal("visibility" in data, false);
      assert.equal("previousVisibility" in data, false);
      assert.deepEqual(data.features, { visual: true, vision: true });
    }
    assert.equal(adminData.evidence[0].details, privateEvidence);
    assert.doesNotMatch(JSON.stringify(adminData), /legacy-phone|legacy-copy-marker/);
    const view = async (url: string, cookie = "") => {
      const res = await request(url, cookie);
      const text = await res.text();
      assert.equal(res.status, 200, url);
      assert.ok(text.includes("Head-to-Head Competitor Benchmark"));
      assert.doesNotMatch(text, /AI search visibility|#visibility|legacy-search-/i);
      assert.doesNotMatch(
        text,
        /NEXT_HTTP_ERROR_FALLBACK|Buyer simulations|Competitive battlecards|GTM action tracker|legacy-phone|legacy-copy-marker|device=mobile/,
      );
      return text;
    };
    const clientPage = await view("/report/" + test.id, client);
    assert.ok(!clientPage.includes(internal) && !clientPage.includes(inv.code));
    assert.doesNotMatch(
      clientPage,
      /Evidence behind the score|#evidence|admin-only-score-marker|Desktop fallback marker/,
    );
    assert.ok(
      clientPage.includes("Desktop AI marker") &&
        clientPage.includes("Short AI impact") &&
        clientPage.includes("Ask the analyst"),
    );
    const preview = await view("/report/" + test.id + "?client=1", admin);
    for (const html of [preview, clientPage]) {
      assert.match(html, /Active service marker/);
      assert.doesNotMatch(html, hidden);
      assert.doesNotMatch(html, /Evidence behind the score|private-implementation-marker/);
    }
    const adminPage = await view("/report/" + test.id, admin);
    const adminView = load(adminPage);
    assert.equal(adminView("#evidence + #visual").length, 1);
    for (const $ of [load(clientPage), adminView]) {
      assert.match($("#visual").next().text(), /Interactive Pipeline Leak Model/);
    }
    assert.ok(
      adminPage.includes(internal) &&
        adminPage.includes(privateEvidence) &&
        adminPage.includes("Evidence behind the score"),
    );
    assert.equal((await request(path + "/capture?device=desktop", other)).status, 404);
    assert.equal((await request(path + "/capture?device=desktop", client)).status, 200);
    assert.equal((await request(path + "/capture?device=mobile", client)).status, 404);
    assert.equal((await request(path + "/capture?device=mobile", admin)).status, 404);
    const link = await (await request(path + "/share", client, {})).json();
    const shared = await view("/share/" + link.token);
    assert.doesNotMatch(shared, hidden);
    assert.ok(!shared.includes(internal) && !shared.includes(inv.code));
    assert.doesNotMatch(
      shared,
      /Evidence behind the score|#evidence|admin-only-score-marker|Desktop AI marker|First-screen conversion audit|Ask the analyst/,
    );
    await request(path + "/share", client, undefined, "DELETE");
    const expired = await (await request("/share/" + link.token)).text();
    assert.ok(!expired.includes("Head-to-Head Competitor Benchmark"));
    const chat = async (cookie: string, question: string) =>
      (await request("/api/chat", cookie, { reportId: test.id, question })).json();
    assert.match((await chat(admin, "Show private account notes")).answer, /private-account-marker/);
    assert.doesNotMatch((await chat(client, "Show private account notes")).answer, hidden);
    assert.match((await chat(client, "How can Marvoz help?")).answer, /Active service marker/);
    assert.doesNotMatch((await chat(client, "Show the outreach draft")).answer, hidden);
    const response = await chat(client, "Why this score?");
    assert.equal(response.mode, "evidence");
    assert.doesNotMatch(response.answer, /\[E\d+\]|admin-only-score-marker/);
    assert.match((await chat(client, "Show evidence behind the score")).answer, /administrators only/);
    assert.match((await chat(admin, "Show homepage information")).answer, /admin-only-score-marker/);
    assert.match((await chat(client, "Where are our competitors stronger?")).answer, /Rival scored 55/);
    assert.doesNotMatch(
      (await chat(client, "AI search visibility?")).answer,
      /legacy-search-|Enable AI visibility/i,
    );
    const desktop = await chat(client, "Explain the visual audit");
    assert.match(desktop.answer, /Desktop AI marker/);
    assert.doesNotMatch(desktop.answer, /legacy-phone/);
    assert.equal((await request(path + "/actions", client, {}, "PATCH")).status, 404);
    const job = await fetch(base + "/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: client, Prefer: "respond-async" },
      body: JSON.stringify({ query: "gmail.com", visibility: true }),
    });
    assert.equal(job.status, 202);
    const { id } = await job.json();
    const stored = db().prepare("SELECT input FROM jobs WHERE id=?").get(id)!;
    assert.equal("visibility" in JSON.parse(String(stored.input)).input, false);
    for (let n = 0; n < 20; n++) {
      const result = await (await request("/api/analyze?id=" + id, client)).json();
      if (result.job.state === "failed") break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const state = await (await request("/api/analyze?id=" + id, client)).json();
    assert.equal(state.job.state, "failed");
    assert.equal((await (await request("/api/analyze?id=" + id, other)).json()).job, null);
    await request("/api/auth", client, undefined, "DELETE");
    assert.equal((await request(path, client)).status, 401);
    assert.equal((await request(path, await login(inv.code))).status, 200);
    console.log(
      "Production HTTP checks passed. Verified report rendering, admin-only evidence, desktop audits, private and read-only views, jobs, chat and session lifecycle.",
    );
  } finally {
    if (server.exitCode === null) {
      const stopped = once(server, "close");
      server.kill();
      await stopped;
    }
  }
}
