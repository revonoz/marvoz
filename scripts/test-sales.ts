import assert from "node:assert/strict";
import { scenario } from "../src/lib/scenario";
import { estimateSpf } from "../src/lib/analyzers/security";
import { extractAuthorityFromHits, extractLinkedInSerpSnippet } from "../src/lib/analyzers/socialDiscovery";
import { db, saveSetting, closeDb } from "../src/lib/db";
import { defaultPolicy, initialPlan, initialAccount, guidance, type Dataset } from "../src/lib/sales/model";
import { assess } from "../src/lib/sales/insights";
import { withReport, metered, usage } from "../src/lib/sales/meter";
import { matchesAccount, baseFacts, enrich, publishedDate } from "../src/lib/sales/research";
import { runNext } from "../src/lib/sales/worker";
import { dashboard, detail } from "../src/lib/sales/accounts";
import { buildDeterministicScoring } from "../src/lib/ai";
import type { FullReport } from "../src/lib/types";
export async function testSales(r: FullReport) {
  assert.deepEqual(scenario(2000, 40, 10, 10000, 2, 3), { rate: 0.25, delta: 5, pipeline: 50000 });
  assert.equal(scenario(100, 0, 0, 10, 0, 1), null);
  assert.equal(scenario(100, 10, 11, 1000, 1, 3), null);
  assert.equal(scenario(100, 10, 5, 1000, 2, 1)?.delta, -0.5);
  const bad = [
    { url: "https://www.linkedin.com/company/other", title: "Other Inc", description: "22,000 followers" },
  ];
  assert.equal(extractLinkedInSerpSnippet(bad, "https://www.linkedin.com/company/example"), undefined);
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
  assert.equal(matchesAccount(r, "Elsewhere", "An unrelated result", "https://other.org/"), false);
  assert.deepEqual(await estimateSpf("v=spf1 include:vendor.org mx -all", async () => [["v=spf1 a mx -all"]]), {
    count: 4,
    incomplete: false,
  });
  assert.ok((await estimateSpf("v=spf1 include:loop.org", async () => [["v=spf1 include:loop.org"]])).incomplete);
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
  assert.equal(publishedDate("3 days ago", "2026-04-04T06:00:00Z"), "2026-04-01");
  assert.equal(publishedDate("Mar 12, 2026", "2026-04-04T06:00:00Z"), "2026-03-12");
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
  assert.ok(acquired.facts.some((f) => f.title === "Published address" && f.detail.includes("Pune")));
  assert.ok(acquired.facts.some((f) => f.title === "Founding or incorporation reference"));
  assert.ok(acquired.facts.some((f) => f.group === "Hiring"));
  assert.ok(acquired.facts.some((f) => f.group === "Technology" && f.title.includes("HubSpot")));
  assert.ok(acquired.facts.some((f) => f.url.endsWith("line.pdf")));
  assert.ok(!acquired.facts.some((f) => f.url.includes("elsewhere.invalid")));
  const data: Dataset = { facts: baseFacts(sample), failures: [], extended: false, checked: sample.createdAt };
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
  assert.equal(assess(sample, data, { ...p, exclude: r.target.rootDomain }, initialAccount).priority, "Excluded");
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
    await assert.rejects(() => metered("exa", "new", async () => ++calls), /allowance/);
    await assert.rejects(() => metered("firecrawl", "unpriced", async () => ++calls), /allowance/);
  });
  assert.equal(calls, 1);
  assert.equal(usage("meter-test").find((x) => x.status === "cached")?.calls, 1);
  saveSetting("researchPolicy", defaultPolicy);
  const old = "scan-2";
  db()
    .prepare("UPDATE private_research SET state='ready',body=?,updated=? WHERE report=?")
    .run(JSON.stringify(data), Date.now(), old);
  db().prepare("UPDATE private_research SET state='running',updated=0 WHERE report=?").run(r.id);
  closeDb();
  assert.ok(await runNext());
  assert.equal((await detail(r.id))?.state, "ready");
  assert.equal(dashboard().accounts.filter((a) => a.domain === r.target.rootDomain).length, 1);
  console.log("Passed sales qualification, attribution, DNS, calculator, usage and research recovery tests.");
}
