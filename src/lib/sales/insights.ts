import type { FullReport } from "../types";
import { barriers, type Dataset, type Plan, type Topic, type Fact, type Account } from "./model";
const words = (v: string) =>
  v
    .split(/[,;\n]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
const has = (v: string, t: string) => words(v).some((w) => t.toLowerCase().includes(w));
const round = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
const age = (date?: string) => (date ? Math.floor((Date.now() - Date.parse(date)) / 86400000) : NaN);
export function assess(r: FullReport, data: Dataset, p: Plan, account: Account) {
  const { facts } = data,
    w = r.analyzers.websiteInfo,
    web = r.analyzers.webResearch;
  const social = facts.filter((f) => f.group === "Social");
  const company = r.target.companyName,
    industry = r.scoring.companyProfile.industry;
  const location = web?.headquarters || facts.find((f) => f.title === "Published address")?.detail || "";
  const corpus = [company, industry, location, r.target.rootDomain, w.metaDescription, web?.fundingOrScale].join(
    " ",
  );
  const gaps = barriers(r);
  const conflictingNames = [
    ...new Set(facts.filter((f) => f.title === "Published legal name").map((f) => f.detail.toLowerCase().trim())),
  ];
  const conflicts =
    conflictingNames.length > 1 ? ["Different legal names found. Confirm the entity before qualification."] : [];
  const identity = Boolean(w.brandName && w.reachable && !conflicts.length);
  const sourceReliable = facts.some(
    (f) => f.status === "Observed" && ["Company website", "Website"].includes(f.source) && f.group === "Company",
  );
  const people = facts.filter((f) => f.group === "Leadership" && /linkedin\.com\/in\//.test(f.url));
  const triggers: Partial<Record<Fact["group"], [Topic, string, string]>> = {
    Hiring: [
      "Outbound",
      "Potential team investment",
      "Check whether the role is still open and what the team needs.",
    ],
    Expansion: ["Expansion", "Possible market entry", "Confirm which regions and buyers are priorities."],
    Leadership: [
      "Outbound",
      "Possible leadership change",
      "Verify the new remit and start date before suggesting any changes.",
    ],
    Technology: [
      "Outbound",
      "Technology investment",
      "Confirm whether this is a planned rollout or a required skill.",
    ],
    "Customer reviews": [
      "Trust",
      "Customer concern",
      "Confirm the issue with independent reviews before drawing conclusions.",
    ],
    Products: ["Positioning", "Product announcement", "Ask how the team plans to reach early customers."],
    Partners: ["Expansion", "Potential channel investment", "Check whether the partnership is current."],
    Advertising: [
      "Inbound",
      "Advertising listing",
      "Verify the advertiser and campaign dates before mentioning it.",
    ],
    Funding: ["Expansion", "Investment announcement", "Confirm funding closed and ask about growth priorities."],
  };
  const signals = facts
    .flatMap((f) => {
      const rule = triggers[f.group];
      if (!rule) return [];
      const t = f.title + " " + f.detail;
      if (
        f.group === "Partners" &&
        !/partnership with|partners with|partnered|signed|agreement|collaborat/i.test(t)
      )
        return [];
      if (f.group === "Leadership" && !/joins as|appoint|named|promoted/i.test(t)) return [];
      if (f.group === "Technology" && !/implementing|migrat|roll.?out|adopted/i.test(t)) return [];
      if (f.group === "Customer reviews" && (!f.date || !/\b(delays?|unreliable|disappointing|poor)\b/i.test(t)))
        return [];
      if (f.group === "Hiring" && !/hiring|open positions?|vacanc|job openings?|apply now/i.test(t)) return [];
      if (f.group === "Funding" && !/rais(ed|es)|secured|closed|funding round/i.test(t)) return [];
      const days = age(f.date);
      return [{ ...f, topic: rule[0], reason: rule[1], question: rule[2], recent: days >= 0 && days <= 90 }];
    })
    .sort((a, b) => Number(b.recent) - Number(a.recent));
  const recent = signals.filter((s) => s.recent);
  const coverage = [
    ["Identity", identity],
    ["Source reliability", sourceReliable],
    [
      "Independent corroboration",
      r.analyzers.socialFootprint?.profiles?.some((s) => s.external && s.status === "verified") || false,
    ],
    ["Research breadth", new Set(facts.map((f) => f.group)).size >= 6 && !data.failures.length],
    ["Observation freshness", age(r.createdAt) >= 0 && age(r.createdAt) <= 30],
  ] as const;
  const confidence = coverage.reduce((n, [, met], i) => n + (met ? [25, 25, 20, 15, 15][i] : 0), 0);
  const excluded = has(p.exclude, corpus);
  const size = facts.find((f) => f.title === "Reported team size")?.detail || web?.fundingOrScale || "";
  const fitChecks = [
    [p.industries, industry],
    [p.countries, location],
    [p.size, size],
  ].filter(([want]) => want.trim());
  const fit = fitChecks.length
    ? fitChecks.filter(([want, value]) => has(want, value)).length / fitChecks.length
    : 0;
  const services = p.services
    .filter((s) => s.active)
    .map((s) => {
      const gap = gaps.find((b) => b.topic === s.topic);
      const events = signals.filter((e) => e.topic === s.topic || has(s.triggers, e.title + " " + e.detail));
      const budgetFit = !p.minimum || !s.value || s.value >= p.minimum;
      const points = round(
        (gap ? 45 : 0) +
          (events.some((e) => e.recent) ? 25 : events.length ? 8 : 0) +
          fit * 15 +
          (has(s.ideal, corpus) ? 15 : 0),
      );
      return { ...s, points, gap, events: events.slice(0, 2), budgetFit };
    })
    .filter((s) => s.gap || s.events.length)
    .sort((a, b) => b.points - a.points);
  const best = services.find((s) => s.budgetFit);
  const roles = best?.buyers || p.roles || "Commercial lead or founder";
  const investment = recent.some((s) => s.group === "Funding");
  const components = [
    { name: "Seller fit", points: Math.round(fit * 25), max: 25 },
    { name: "Matched problem", points: best?.gap ? 25 : 0, max: 25 },
    { name: "Recent signal", points: best?.events.some((e) => e.recent) ? 20 : 0, max: 20 },
    { name: "Investment signal", points: investment ? 10 : 0, max: 10 },
    {
      name: "Relevant public role",
      points: people.some((f) => has(roles, f.title + " " + f.detail)) ? 10 : 0,
      max: 10,
    },
    { name: "Evidence quality", points: round(confidence / 10), max: 10 },
  ];
  const opportunity = excluded
    ? 0
    : !best ||
        !identity ||
        !sourceReliable ||
        !p.services.some((s) => s.active) ||
        !fitChecks.length ||
        confidence < 50
      ? null
      : components.reduce((n, c) => n + c.points, 0);
  const priority = excluded
    ? "Excluded"
    : opportunity === null
      ? "Unqualified"
      : opportunity >= 85
        ? "A+"
        : opportunity >= 70
          ? "A"
          : opportunity >= 55
            ? "B"
            : opportunity >= 40
              ? "C"
              : "D";
  const risks = [
    ...conflicts,
    !identity ? "Website identity unconfirmed." : "",
    excluded ? "Matches a configured exclusion. Do not approach." : "",
    !best ? "No eligible service match. Review the offering before outreach." : "",
    !fitChecks.length ? "Set a target industry, geography or size." : "",
    !location ? "Location unconfirmed." : "",
    !people.length ? "Decision-maker identity unconfirmed." : "",
    !recent.length ? "No dated trigger in the last 90 days." : "",
    "Actual purchasing budget and intent are unknown.",
  ].filter(Boolean);
  const why = best?.gap?.finding || "No matched diagnostic gap. Validate needs before contact.";
  const trigger = best?.events.find((e) => e.recent);
  const question = trigger?.question || "What would make improving this area a priority this quarter?";
  const brief = [
    ["Why this account", why],
    [
      "Why now",
      trigger
        ? trigger.title + " · " + trigger.date + " · " + trigger.url
        : "No recent matched trigger. Confirm timing first.",
    ],
    ["Recommended service", best ? best.name + " · " + best.description : "No eligible service match."],
    ["Suggested buyer", roles + " (role hypothesis)"],
    [
      "Next step",
      excluded
        ? "Excluded from outreach."
        : opportunity === null || !best
          ? "Qualify the account before contact."
          : "Confirm the buyer and check the evidence before outreach.",
    ],
    [
      "Email draft",
      "Hello, I was looking at " +
        company +
        " and had a question about " +
        (best?.topic.toLowerCase() || "customer acquisition") +
        ". " +
        (best?.gap ? "On the public site, " + best.gap.finding.replace(/^./, (c) => c.toLowerCase()) : "") +
        " How does your team handle this today? " +
        (best ? p.business + " works on " + best.name + ". Would a short discussion be useful?" : ""),
    ],
    [
      "LinkedIn draft",
      "I’m researching how " +
        industry +
        " teams approach " +
        (best?.topic.toLowerCase() || "growth") +
        ". I’d value your perspective at " +
        company +
        ". Open to connecting?",
    ],
    [
      "First call",
      "Verify responsibility for " +
        (best?.topic || "growth") +
        ". Ask for a recent example before proposing a solution.",
    ],
    [
      "Discovery questions",
      [
        question,
        "Which customer segment matters most?",
        "Where do qualified enquiries slow down?",
        "What have you already tried?",
        "Who owns the decision and how will you measure success?",
      ].join("\n"),
    ],
    [
      "Objection and follow-up",
      "If an existing team owns this, ask whether a second opinion would help. Follow up only with permission and the agreed next step.",
    ],
    [
      "Positioning",
      [p.positioning, p.difference].filter(Boolean).join(" · ") || "No seller positioning configured.",
    ],
    ["Implementation approach", best?.approach || "Confirm the scope with the account owner."],
    ["Relevant proof", best?.caseStudy || p.proof || "No approved reference supplied."],
  ];
  if (excluded) brief.splice(brief.findIndex(([title]) => title === "Email draft"));
  const reviewPages = new Map<string, Fact>();
  for (const fact of facts)
    if (fact.group === "Customer reviews" || fact.group === "Employer reviews") {
      const key = fact.group + fact.url.split(/[?#]/)[0].replace(/\/$/, "");
      if (!reviewPages.has(key) || fact.date || fact.detail.length > reviewPages.get(key)!.detail.length)
        reviewPages.set(key, fact);
    }
  const reviews = [...reviewPages.values()].map((f) => {
    const t = f.title + " " + f.detail;
    return {
      ...f,
      rating: t.match(/\b[1-5](?:\.\d)?\s*(?:\/\s*5|stars?|out of 5)/i)?.[0],
      count: t.match(/[\d,]+\s+reviews?\b/i)?.[0],
      tone: /poor|delay|slow|complaint|unreliable|disappoint/i.test(t)
        ? "Possible concern"
        : /excellent|responsive|recommend|outstanding/i.test(t)
          ? "Positive language"
          : "Unclassified",
    };
  });
  const themes = [
    ["Delivery", "delivery|delay|turnaround|on.time"],
    ["Support", "support|response|responsive"],
    ["Quality", "quality|reliable|reliability"],
    ["Pricing", "cost|pricing|expensive|affordable"],
  ].map(([label, pattern]) => {
    const regex = new RegExp(pattern, "i");
    const sample = reviews.filter((f) => f.group === "Customer reviews" && regex.test(f.detail));
    return {
      label,
      mentioned: regex.test([w.metaDescription, w.heroText, w.bodyTextSample].join(" ")),
      sample: sample.length,
      concerns: sample.filter((f) => f.tone === "Possible concern").length,
    };
  });
  const indicators = reviews.filter(
    (f) => f.group === "Customer reviews" && age(f.date) >= 0 && age(f.date) <= 180,
  );
  const periods = [0, 90].map((start) => {
    const sample = indicators.filter(
      (f) => age(f.date) >= (start === 0 ? 0 : start + 1) && age(f.date) <= start + 90,
    );
    return { start, count: sample.length, concerns: sample.filter((f) => f.tone === "Possible concern").length };
  });
  const posts = social.filter((f) => f.source === "Google via SerpApi" || f.source === "Exa");
  const activity = [30, 90, 180].map((days) => ({
    days,
    count: posts.filter((f) => age(f.date) >= 0 && age(f.date) <= days).length,
  }));
  const content = posts.map((f) => ({
    ...f,
    engagement: [...f.detail.matchAll(/\b[\d,.]+[kKmM]?\s+(?:likes|reactions|comments|views|shares)\b/gi)].map(
      (m) => m[0],
    ),
    theme: /hiring|careers/i.test(f.detail)
      ? "Hiring"
      : /customer|case study/i.test(f.detail)
        ? "Customer story"
        : /launch|demo|product/i.test(f.detail)
          ? "Product"
          : /conference|event/i.test(f.detail)
            ? "Event"
            : "Other",
  }));
  return {
    company,
    conflicts,
    periods,
    industry,
    location,
    size,
    confidence,
    coverage,
    opportunity,
    components,
    priority,
    risks,
    signals,
    services,
    brief,
    people,
    reviews,
    themes,
    activity,
    content,
    roles,
    account,
  };
}
