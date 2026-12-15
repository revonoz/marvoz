import { detail } from "./accounts";

// Private lookups stay local. Their answers are excluded from subsequent provider prompts.
export async function privateAnswer(id: string, q: string) {
  const match =
    /prospect|opportunity score|qualification|service match|sales (?:brief|strategy|opportunity)|outreach|draft|decision.maker|buying signal|trigger|private|research confidence|follow.up|notes|account stage|leadership|budget|research cost|hiring|review themes|customer reviews|funding|contacts|documents|advertising|reputation|service fit|research sources|enquiries|founder|\bCEO\b|company size|headquarters|address|revenue|employee|technolog|registration|incorporat|engagement|social activity|company data|employer review|legal name|partnership|expansion/i;
  if (!match.test(q)) return;
  const item = await detail(id);
  if (!item) return;
  const { assessment: a, data, usage, leads } = item;
  const describe = (t: string) =>
    a.brief
      .filter(([k]) => k.toLowerCase().includes(t))
      .map((row) => row.join(" · "))
      .join("\n");
  if (/follow.up|notes|account stage/i.test(q))
    return [a.account.stage, a.account.followUp, a.account.notes].filter(Boolean).join("\n");
  if (/enquiries|contacts/i.test(q))
    return (
      leads
        .map((l) => [l.requestType, l.name, l.visitorCompany, l.preference, l.challenge].join(" · "))
        .join("\n") || "No enquiries on file."
    );
  if (/budget|cost/i.test(q))
    return (
      "Estimated provider charges in USD (unpriced calls excluded) · " +
      usage.reduce((n, v) => n + v.cost, 0).toFixed(4) +
      ". The prospect’s budget is unknown."
    );
  if (/draft|outreach|sales brief|sales strategy/i.test(q))
    return (
      describe(/linkedin/i.test(q) ? "linkedin" : /email/i.test(q) ? "email" : "") ||
      "Account excluded from outreach."
    );
  if (/decision.maker|leadership|founder|\bCEO\b/i.test(q))
    return ["Buyer hypothesis · " + a.roles, ...a.people.map((f) => f.title + " " + f.url)].join("\n");
  if (/buying signal|trigger/i.test(q))
    return (
      a.signals
        .slice(0, 6)
        .map((s) => [s.reason, s.title, s.question, s.url].join(" · "))
        .join("\n") || "No supported buying signals in this sample."
    );
  if (/social activity|engagement/i.test(q))
    return [
      ...a.activity.map((v) => v.days + " days · " + v.count + " dated results"),
      ...a.content.slice(0, 5).map((f) => [f.theme, ...f.engagement, f.url].join(" · ")),
    ].join("\n");
  if (
    /hiring|review|funding|documents|advertising|reputation|sources|company size|headquarters|address|revenue|employee|technolog|registration|incorporat|company data|legal name|partnership|expansion/i.test(
      q,
    )
  ) {
    const terms = q
      .toLowerCase()
      .split(/\W+/)
      .filter(
        (t) =>
          t.length > 3 &&
          !["what", "about", "company", "their", "show", "which", "have", "with", "from"].includes(t),
      );
    if (/company size|employees/i.test(q)) terms.push("team size");
    if (/headquarters/i.test(q)) terms.push("address");
    if (/company data/i.test(q)) terms.push("company");
    return (
      data.facts
        .filter(
          (f) =>
            /sources/i.test(q) ||
            terms.some((t) =>
              [f.group, f.title, f.detail]
                .join(" ")
                .toLowerCase()
                .includes(t === "reputation" ? "reviews" : t),
            ),
        )
        .slice(0, 6)
        .map((f) => [f.status, f.title, f.detail.slice(0, 180), f.url].join(" · "))
        .join("\n") || "Insufficient source material."
    );
  }
  return [
    "Opportunity " +
      (a.opportunity ?? "unscored") +
      " · " +
      a.priority +
      " · research confidence " +
      a.confidence +
      "%",
    a.components.map((c) => c.name + " " + c.points + "/" + c.max).join(", "),
    ...a.services.map((s) => s.name + " " + s.points + "/100 · " + (s.gap?.finding || "Event match")),
    ...a.risks,
  ].join("\n");
}
