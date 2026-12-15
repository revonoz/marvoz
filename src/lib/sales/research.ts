import { load } from "cheerio";
import { publicFetch } from "../publicWeb";
import { extractRootDomain } from "../analyzers/resolve";
import { providerKey } from "../vault";
import { googleProfiles } from "../serpApi";
import { webSearch, providerRequest } from "../webSearch";
import type { FullReport } from "../types";
import type { Fact, Dataset } from "./model";

type Group = Fact["group"];
export function publishedDate(text: string, checked: string) {
  const value = text.match(
    /^(?:[A-Z][a-z]{2,8} \d{1,2}, \d{4}|\d{4}-\d\d-\d\d|\d{1,2} [A-Z][a-z]{2,8} \d{4})/,
  )?.[0];
  if (value) {
    const time = Date.parse(value + " 00:00 UTC");
    if (Number.isFinite(time)) return new Date(time).toISOString().slice(0, 10);
  }
  const relative = text.match(/^(\d+)\s+(hour|day|week|month|year)s? ago\b/i);
  if (!relative) return;
  const days =
    Number(relative[1]) *
    ({ hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 }[relative[2].toLowerCase()] || 0);
  if (days > 36500) return;
  return new Date(Date.parse(checked) - days * 86400000).toISOString().slice(0, 10);
}
const businessFields = [
  [
    "Founding or incorporation reference",
    /\b(?:incorporated|established|founded)(?:\s+in|\s+on)?\s*[:\-]?\s*(?:[a-z0-9, ]{1,22}\s+)?(?:18|19|20)\d\d\b/i,
  ],
  [
    "Reported team size",
    /\b(?:[\d,]{1,8}\s*[-–]\s*)?[\d,]{1,8}\+?\s+(?:employees|team members|staff|professionals)\b/i,
  ],
  ["Revenue reference", /\b(?:annual revenue|turnover|net sales)\b/i],
  ["Ownership reference", /\b(?:subsidiary of|parent company|acquired by|a division of|wholly owned)\b/i],
  [
    "International presence",
    /\b(?:exports? to|offices in|global locations|international markets|countries served)\b/i,
  ],
  ["Customer reference", /\b(?:our customers include|clients include|our clients|customer story|case study)\b/i],
  [
    "Public business contact",
    /\b(?:info|sales|contact|office|business|enquiries|hello|support)@[\w.-]+\.[a-z]{2,}\b/i,
  ],
  ["Certification", /\b(?:ISO\s*\d{4,5}|AS\s*9100|IATF\s*16949|SOC\s*2)\b/i],
  [
    "Procurement",
    /\b(?:tenders?|contract awards?|public procurement|request for quotation|vendor registration)\b/i,
  ],
] as const;
export function companyFields(text: string) {
  return businessFields.flatMap(([title, pattern]) => {
    const m = pattern.exec(text);
    return m ? [{ title, detail: text.slice(Math.max(0, m.index - 45), m.index + m[0].length + 120) }] : [];
  });
}
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export function publicUrl(raw: string) {
  try {
    const u = new URL(raw);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port) return u;
  } catch {
    return;
  }
}
export function matchesAccount(r: FullReport, title: string, text: string, url: string) {
  const u = publicUrl(url);
  if (!u) return false;
  const brand = r.target.companyName
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const line = " " + (title + " " + text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
  const domain = r.target.rootDomain;
  return (
    extractRootDomain(u.hostname) === domain ||
    (title + " " + text)
      .toLowerCase()
      .split(/[^a-z0-9.-]/)
      .some((t) => t.replace(/^www\./, "").replace(/\.$/, "") === domain) ||
    (brand.length >= 5 && line.includes(" " + brand + " "))
  );
}
export function baseFacts(r: FullReport) {
  const facts: Fact[] = [],
    { websiteInfo: w, webResearch: web, digitalFootprint: d, socialFootprint: s } = r.analyzers;
  const add = (
    group: Group,
    title: string,
    detail?: string,
    url = w.finalUrl,
    status: Fact["status"] = "Observed",
    source = "Website",
    date?: string,
  ) => {
    if (detail && publicUrl(url))
      facts.push({
        group,
        title,
        detail: clean(detail).slice(0, 800),
        url,
        source,
        status,
        observed: r.createdAt,
        date,
      });
  };
  add("Company", "Website identity", w.brandName || w.title);
  add("Company", "Offer", w.metaDescription || w.heroText);
  add("Company", "Capabilities", w.aboutPageText);
  add("Company", "Certifications mentioned", w.trust?.complianceMarkers?.join(", "));
  for (const field of companyFields(w.bodyTextSample || "")) add("Company", field.title, field.detail);
  for (const tool of r.analyzers.security.dnsTechStack || [])
    add(
      "Technology",
      "DNS reference · " + tool,
      "DNS association only, active use unknown.",
      r.target.url,
      "Inferred",
      "DNS",
    );
  for (const tool of w.growth?.atsTools || []) add("Technology", "Recruiting integration", tool);
  for (const item of s.reviewDirectories || [])
    add("Customer reviews", item.platform, item.ratingOrDetail || item.title, item.url, "Discovered", "Directory");
  for (const [label, value] of Object.entries(d.martech || {}))
    if (Array.isArray(value)) add("Technology", label.replace(/([A-Z])/g, " $1"), value.join(", "));
  add(
    "Technology",
    "Buyer routing",
    [...(w.funnel.bookingTools || []), ...(w.funnel.chatTools || []), ...(w.funnel.embeddedFormTools || [])].join(
      ", ",
    ),
  );
  for (const p of s.profiles)
    if (p.url)
      add(
        "Social",
        p.platform,
        p.status +
          " · " +
          (p.note || "") +
          (p.platform === "LinkedIn" && s.linkedInSnippet?.followers ? " · " + s.linkedInSnippet.followers : ""),
        p.url,
        p.status === "verified" ? "Observed" : "Discovered",
        "Profile",
      );
  const leader = s.founderLedSignal;
  if (leader?.leaderUrl)
    add("Leadership", "Possible executive", leader.leaderName, leader.leaderUrl, "Discovered", "Research");
  if (web?.available) {
    for (const item of web.recentNews || [])
      if (item.url && matchesAccount(r, item.title, item.summary, item.url))
        add("Market", item.title, item.summary, item.url, "Discovered", "Web research", item.date);
    for (const item of web.sources || [])
      if (item.description && matchesAccount(r, item.title, item.description, item.url))
        add("Market", item.title, item.description, item.url, "Discovered", web.searchProvider || "Web");
  }
  return facts;
}
const directories =
  /^(?:g2\.com|capterra\.com|clutch\.co|goodfirms\.co|trustpilot\.com|trustradius\.com|designrush\.com|indiamart\.com|thomasnet\.com|pcbdirectory\.com)$/;
export async function enrich(r: FullReport, extended = false, request = publicFetch): Promise<Dataset> {
  const facts = baseFacts(r),
    failures: string[] = [],
    checked = new Date().toISOString();
  const { rootDomain, companyName } = r.target;
  const home = r.analyzers.websiteInfo.finalUrl;
  const firstParty = (url: string) => {
    const u = publicUrl(url);
    return !!u && extractRootDomain(u.hostname) === rootDomain;
  };
  const add = (
    group: Group,
    title: string,
    detail: string,
    url: string,
    source: string,
    status: Fact["status"] = "Discovered",
    date?: string,
  ) => {
    if (!detail || !publicUrl(url) || facts.some((f) => f.url === url && f.group === group && f.title === title))
      return;
    facts.push({
      group,
      title: clean(title).slice(0, 170),
      detail: clean(detail).slice(0, 850),
      url,
      source,
      status,
      observed: checked,
      date,
    });
  };
  const key = providerKey("serpapi");
  const brand = '"' + companyName.replace(/["\r\n]/g, " ") + '" ';
  const tasks: [Group, string][] = [
    [
      "Customer reviews",
      "reviews (site:clutch.co OR site:g2.com OR site:capterra.com OR site:trustpilot.com OR site:goodfirms.co OR site:pcbdirectory.com OR site:indiamart.com)",
    ],
    ["Leadership", "(founder OR CEO OR director OR sales) site:linkedin.com/in"],
    ["Hiring", "(jobs OR hiring) (sales OR marketing OR engineer)"],
    ["Social", "(site:linkedin.com/posts OR site:youtube.com/watch OR site:instagram.com/p)"],
    ["Expansion", "(launches OR opens OR partnership OR expansion OR funding)"],
    [
      "Advertising",
      "(site:adstransparency.google.com OR site:facebook.com/ads/library OR site:linkedin.com/ad-library)",
    ],
    ["Employer reviews", "(site:glassdoor.com OR site:ambitionbox.com) reviews"],
  ];
  if (extended)
    tasks.push(
      ["Expansion", "(appoints OR joins as OR promoted to) (head OR director OR CEO)"],
      ["Technology", "(implementing OR migrating OR adopting) (CRM OR Hubspot OR Salesforce)"],
      ["Market", "(tender OR procurement OR exhibition OR distributor OR contract award)"],
      [
        "Leadership",
        "(chief OR head OR VP OR director) (marketing OR sales OR revenue OR engineering) site:linkedin.com/in",
      ],
      ["Expansion", "(foreign markets OR exports OR overseas OR new facility OR acquisition OR subsidiary)"],
      ["Company", "incorporation registration annual report CIN"],
      ["Documents", "filetype:pdf catalogue OR brochure OR datasheet"],
    );
  async function find(group: Group, q: string) {
    try {
      const query = brand + q;
      let source = "Google via SerpApi";
      let hits: Awaited<ReturnType<typeof googleProfiles>> = [];
      if (key)
        try {
          hits = await googleProfiles(key, query);
        } catch {
          failures.push(group + " Google search failed or reached its limit.");
        }
      if (!hits.length && providerKey("exa") && group !== "Advertising") {
        source = "Exa";
        hits = (await webSearch(query))?.hits || [];
      }
      if (!hits.length) {
        failures.push(group + " · no search results available.");
        return;
      }
      for (const hit of hits.slice(0, 8)) {
        const { title, url, description } = hit,
          u = publicUrl(url);
        if (!u || !matchesAccount(r, title, description, url)) continue;
        const host = extractRootDomain(u.hostname),
          text = title + " " + description;
        if (
          group === "Leadership" &&
          (host !== "linkedin.com" ||
            !u.pathname.startsWith("/in/") ||
            !/\b(founder|director|head|president|chief|CEO|VP)\b/i.test(text))
        )
          continue;
        if (group === "Customer reviews" && (!directories.test(host) || !matchesAccount(r, title, "", url)))
          continue;
        if (group === "Employer reviews" && !["glassdoor.com", "ambitionbox.com"].includes(host)) continue;
        if (group === "Social" && !["instagram.com", "linkedin.com", "youtube.com"].includes(host)) continue;
        if (group === "Hiring" && !/\b(hiring|openings?|vacanc|jobs?|recruit|careers?)\b/i.test(text)) continue;
        if (
          group === "Advertising" &&
          !/adstransparency\.google\.com|facebook\.com\/ads\/library|linkedin\.com\/ad-library/.test(
            u.hostname + u.pathname,
          )
        )
          continue;
        const kind =
          group === "Expansion"
            ? /appoint|joins as|promoted to/i.test(text)
              ? "Leadership"
              : /raised|funding|investment round/i.test(text)
                ? "Funding"
                : /partner|collaborat/i.test(text)
                  ? "Partners"
                  : /launch|unveil/i.test(text)
                    ? "Products"
                    : /expan|office|new market/i.test(text)
                      ? "Expansion"
                      : "Market"
            : group;
        const date = publishedDate(hit.date || description, hit.checked || checked);
        add(kind, title, description || title, url, source, "Discovered", date);
        if (group === "Company")
          for (const field of companyFields(description))
            add("Company", field.title, field.detail, url, source, "Discovered", date);
      }
    } catch {
      failures.push(group + " search unavailable");
    }
  }
  const more = new Map<string, Group>();
  const docs = new Set<string>();
  async function page(url: string, kind: Group) {
    if (!firstParty(url)) return;
    try {
      const response = await request(url, { signal: AbortSignal.timeout(6000) });
      if (!response.ok || !firstParty(response.url) || !response.headers.get("content-type")?.includes("html"))
        throw Error();
      const $ = load(await response.text());
      $("script,style,svg,noscript").remove();
      $("p,li,div,section,header,footer,address,br,a,h1,h2,h3,td").before(" ").after(" ");
      const text = clean($("body").text());
      if (kind !== "Company")
        add(kind, $("title").text() || kind, text, response.url, "Company website", "Observed");
      for (const field of companyFields(text))
        add("Company", field.title, field.detail, response.url, "Company website", "Observed");
      const legal = text.match(
        /(?:©|copyright)\s*(?:\d{4}(?:[-–]\d{4})?\s*)?([^©|]{2,100}?\b(?:private limited|pvt\.? ltd\.?|limited|inc\.?|llc|gmbh|ltd\.?))\b/i,
      );
      if (legal) add("Company", "Published legal name", legal[1], response.url, "Website footer", "Observed");
      const reg = text.match(/\b(?:CIN|LLPIN|company registration number|GSTIN)\s*[:#-]?\s*[A-Z0-9-]{6,24}\b/i);
      if (reg) add("Company", "Registration reference", reg[0], response.url, "Company website", "Observed");
      $("a[href]").each((_, el) => {
        let u: URL;
        try {
          u = new URL($(el).attr("href")!, response.url);
        } catch {
          return;
        }
        if (!firstParty(u.href)) return;
        const href = u.origin + u.pathname;
        const title = clean($(el).text()).slice(0, 100);
        if (/\.pdf$/i.test(u.pathname)) {
          docs.add(href);
          add("Documents", title || "Linked PDF", u.pathname, href, "Company website", "Observed");
          return;
        }
        if (url !== home || href === home || more.has(href)) return;
        const label = u.pathname + " " + title;
        const group = /career|vacanc|jobs|open.positions/i.test(label)
          ? "Hiring"
          : /partner|distributor|event|exhibition|procurement|tender/i.test(label)
            ? "Partners"
            : /leadership|team|management/i.test(label)
              ? "Leadership"
              : /brochure|catalog|datasheet|resources/i.test(label)
                ? "Documents"
                : /about|contact|locations/i.test(label)
                  ? "Company"
                  : undefined;
        if (group) more.set(href, group);
      });
      for (const addr of $("address").toArray().slice(0, 3))
        add("Company", "Published address", $(addr).text(), url, "Company website", "Observed");
      for (const tool of [
        "Salesforce",
        "HubSpot",
        "Apollo.io",
        "Outreach.io",
        "Smartlead",
        "Salesloft",
        "Zoho",
        "Pipedrive",
        "ZoomInfo",
        "Marketo",
        "Clay.com",
        "ActiveCampaign",
        "Zapier",
        "Intercom",
        "Zendesk",
        "Freshdesk",
        "Drift",
        "Clearbit",
        "Demandbase",
        "6sense",
        "Leadfeeder",
        "Pardot",
        "Segment",
        "Klaviyo",
        "Mailchimp",
      ])
        if (text.toLowerCase().includes(tool.toLowerCase()))
          add(
            "Technology",
            tool + " mentioned",
            text.slice(
              Math.max(0, text.toLowerCase().indexOf(tool.toLowerCase()) - 55),
              text.toLowerCase().indexOf(tool.toLowerCase()) + 100,
            ),
            url,
            "Company website",
            "Observed",
          );
    } catch {
      failures.push("Could not read " + url.slice(0, 160));
    }
  }
  await page(home, "Company");
  await Promise.all(
    [...more]
      .sort((a, b) => Number(b[1] === "Hiring") - Number(a[1] === "Hiring"))
      .slice(0, extended ? 6 : 3)
      .map(([url, g]) => page(url, g)),
  );
  if (!providerKey("firecrawl") && docs.size)
    failures.push("Document links found. PDF text extraction needs Firecrawl.");
  if (!key) failures.push("SerpApi unavailable. Search coverage is limited.");
  for (let i = 0; i < tasks.length; i += 3) await Promise.all(tasks.slice(i, i + 3).map(([g, q]) => find(g, q)));
  if (providerKey("exa")) {
    const extra = await webSearch(
      brand + rootDomain + " products distributors customer case studies product releases",
    );
    if (!extra) failures.push("Exa returned no additional sources.");
    for (const h of extra?.hits || [])
      if (matchesAccount(r, h.title, h.description, h.url)) add("Market", h.title, h.description, h.url, "Exa");
    if (extended)
      for (const c of r.competitors.filter((c) => !c.error && c.domain).slice(0, 2)) {
        const results = await webSearch(c.domain + " customer proof case studies pricing demo booking", [
          c.domain,
        ]);
        for (const h of results?.hits.slice(0, 3) || []) {
          const u = publicUrl(h.url);
          if (u && extractRootDomain(u.hostname) === extractRootDomain(c.domain))
            add(
              "Market",
              "Competitor · " + c.companyName + " · " + h.title,
              h.description || h.title,
              h.url,
              "Exa",
            );
        }
      }
  }
  const fire = providerKey("firecrawl");
  if (fire)
    for (const url of [...docs].slice(0, extended ? 3 : 1)) {
      try {
        const result = await providerRequest("firecrawl", fire, {
          url,
          formats: ["markdown"],
          onlyMainContent: true,
          timeout: 12000,
        });
        const data = result?.data;
        if (!data?.markdown || !firstParty(data.metadata?.url || data.metadata?.sourceURL || url)) throw Error();
        add("Documents", "PDF extract", String(data.markdown), url, "Firecrawl", "Observed");
        for (const field of companyFields(clean(String(data.markdown).slice(0, 80000))))
          add("Company", field.title, field.detail, url, "Firecrawl", "Observed");
      } catch {
        failures.push("PDF extraction unavailable for " + url.slice(0, 160));
      }
    }
  return { facts, checked, failures, extended };
}
