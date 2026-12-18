import { z } from "zod";
import type { FullReport } from "../types";
export const stages = [
  "New",
  "Research completed",
  "Qualified",
  "Contacted",
  "Meeting booked",
  "Proposal sent",
  "Won",
  "Lost",
  "Nurture",
] as const;
export const topics = [
  "Inbound",
  "Positioning",
  "Outbound",
  "Social",
  "Trust",
  "Discoverability",
  "Expansion",
] as const;
export type Topic = (typeof topics)[number];
const field = z.string().trim().max(1800);
const amount = z.number().finite().nonnegative().max(1e10);
export const serviceSchema = z.object({
  name: field.min(1),
  description: field,
  topic: z.enum(topics),
  active: z.boolean(),
  ideal: field,
  triggers: field,
  buyers: field,
  value: amount,
  approach: field,
  caseStudy: field,
  cta: field,
});
export const planSchema = z.object({
  business: field.min(1),
  positioning: field,
  industries: field,
  countries: field,
  size: field,
  minimum: amount,
  roles: field,
  difference: field,
  proof: field,
  exclude: field,
  booking: z.union([
    z.literal(""),
    z
      .string()
      .url()
      .max(500)
      .regex(/^https:\/\//i),
  ]),
  services: z.array(serviceSchema).max(50),
});
export type Plan = z.infer<typeof planSchema>;
export const initialPlan: Plan = {
  business: "Marvoz",
  positioning: "",
  industries: "",
  countries: "",
  size: "",
  minimum: 0,
  roles: "",
  difference: "",
  proof: "",
  exclude: "",
  booking: "",
  services: topics.map((topic, i) => ({
    topic,
    name: [
      "Conversion optimization",
      "GTM strategy",
      "Outbound infrastructure",
      "LinkedIn strategy",
      "Customer proof",
      "Digital discoverability",
      "Market entry",
    ][i],
    description: [
      "Map the enquiry journey and simplify the steps between interest and a conversation.",
      "Clarify the audience, business problem and reasons to choose your offer.",
      "Review sending infrastructure and the workflow for qualifying accounts.",
      "Build a publishing plan around real buyer questions and product demonstrations.",
      "Turn documented outcomes into credible case studies for buyers.",
      "Improve how customers and search systems find and understand your products.",
      "Test demand in a new segment with a targeted account list.",
    ][i],
    active: false,
    ideal: "",
    triggers: "",
    buyers: "",
    value: 0,
    approach: "",
    caseStudy: "",
    cta: "",
  })),
};
export const accountSchema = z.object({
  stage: z.enum(stages),
  notes: z.string().max(12000),
  followUp: z.union([z.literal(""), z.iso.date()]),
  value: amount,
});
export type Account = z.infer<typeof accountSchema>;
export const initialAccount: Account = {
  stage: "New",
  notes: "",
  followUp: "",
  value: 0,
};
export type Barrier = {
  topic: Topic;
  finding: string;
  impact: string;
  help: string;
};
export type Guidance = {
  barriers: Barrier[];
  services: { name: string; description: string; cta: string; topic: Topic }[];
  booking: string;
  tracking: boolean;
  automation: boolean;
  coverage: string;
};
export function barriers(r: FullReport): Barrier[] {
  const {
    websiteInfo: w,
    security: s,
    socialFootprint: soc,
    digitalFootprint: d,
  } = r.analyzers;
  const f = w.funnel,
    m = s.emailDeliverability;
  const list: Barrier[] = [];
  function add(topic: Topic, finding: string, impact: string, help: string) {
    if (!list.some((b) => b.topic === topic))
      list.push({ topic, finding, impact, help });
  }
  if (!w.reachable) return list;
  if (
    !f.hasTrialCta &&
    !f.hasDemoCta &&
    !f.hasContactCta &&
    !f.bookingTools.length &&
    !f.formCount &&
    !f.chatTools?.length &&
    !f.interactiveDemoTools?.length
  )
    add(
      "Inbound",
      "No direct enquiry, trial or demo route appeared on the sampled pages.",
      "An interested buyer may have to search for a next step.",
      "We can review how a qualified buyer reaches your team.",
    );
  if (
    f.maxFormFields > 6 &&
    !f.bookingTools.length &&
    !f.interactiveDemoTools?.length
  )
    add(
      "Inbound",
      "A potential enquiry form has " + f.maxFormFields + " visible controls.",
      "A longer form may discourage early enquiries. Optional fields and actual completion rates need checking.",
      "We can review which details your team needs at first contact.",
    );
  if (
    r.scoring.positioningAudit &&
    r.scoring.positioningAudit.fiveSecondVerdict !== "Clear"
  )
    add(
      "Positioning",
      "The opening message leaves the buyer or use case unclear.",
      "Visitors may struggle to judge whether your offer fits their project.",
      "We can test your opening message against the questions buyers ask first.",
    );
  if (!w.trust.hasCaseStudies && !w.trust.hasTestimonials)
    add(
      "Trust",
      "We could not locate a case study or testimonial on the sampled buyer journey.",
      "A buyer building a shortlist may need more evidence before requesting a quote.",
      "We can identify which customer outcomes would support the buying decision.",
    );
  if (
    !m.dnsUnknown?.length &&
    (!m.hasDmarc ||
      !m.hasSpf ||
      ["permissive", "invalid", "neutral"].includes(m.spfStrictness || "") ||
      (m.spfEstimate || 0) > 10)
  )
    add(
      "Outbound",
      "Public email authentication records warrant review.",
      "Sender identity can be harder to validate. These checks cannot measure inbox placement.",
      "We can review your sending setup and agree on safe validation steps.",
    );
  if (
    soc.hasLinkedIn &&
    soc.linkedInOnSite === false &&
    soc.profiles.some(
      (p) => p.platform === "LinkedIn" && p.status === "verified",
    )
  )
    add(
      "Social",
      "Your verified LinkedIn page was not linked on the sampled website pages.",
      "Visitors may miss company updates when checking your credentials.",
      "We can connect your website and company profile around a consistent buyer journey.",
    );
  if (!w.metaDescription || !w.title || !d.jsonLdTypes?.length)
    add(
      "Discoverability",
      "The homepage has incomplete search metadata or structured data.",
      "Search services may have less context about your business.",
      "We can review how your company and offers are described across discovery channels.",
    );
  return list.slice(0, 5);
}
export function guidance(r: FullReport, p: Plan): Guidance {
  const gaps = barriers(r);
  const services = gaps
    .flatMap((g) =>
      p.services
        .filter((s) => s.topic === g.topic && s.active && s.description)
        .slice(0, 1),
    )
    .slice(0, 5)
    .map(({ name, description, cta, topic }) => ({
      name,
      description,
      cta,
      topic,
    }));
  const stack = r.analyzers.digitalFootprint.martech;
  return {
    tracking: !!(stack?.adPixels?.length || stack?.abmAndIntent?.length),
    automation: !!stack?.crmAndMap?.length,
    barriers: gaps,
    services,
    booking: p.booking,
    coverage: Object.values(r.scoring.categories).some((c) => !c.weight)
      ? "Partial coverage. Some checks were inconclusive."
      : "Based on public signals. Sales results are unmeasured.",
  };
}
export const groups = [
  "Company",
  "Documents",
  "Technology",
  "Hiring",
  "Social",
  "Leadership",
  "Customer reviews",
  "Employer reviews",
  "Advertising",
  "Expansion",
  "Funding",
  "Partners",
  "Products",
  "Market",
] as const;
export type Fact = {
  group: (typeof groups)[number];
  title: string;
  detail: string;
  url: string;
  source: string;
  observed: string;
  date?: string;
  status: "Observed" | "Discovered" | "Inferred";
};
export type Dataset = {
  facts: Fact[];
  failures: string[];
  checked: string;
  extended: boolean;
};
export const providerNames = [
  "serpapi",
  "exa",
  "firecrawl",
  "gemini",
  "hunter",
  "apollo",
  "vendors",
] as const;
export type Provider = (typeof providerNames)[number];
const cap = z.number().int().min(0).max(10000000);
const limits = z.object({ scan: cap, month: cap, rate: amount });
const defaultEmailLimits = { scan: 25, month: 500, rate: 0 };
const defaultVendorLimits = { scan: 100, month: 2000, rate: 0 };
export const policySchema = z.object({
  auto: z.boolean(),
  hours: cap,
  maxCost: amount,
  maxTokens: cap,
  serpapi: limits,
  exa: limits,
  firecrawl: limits,
  gemini: limits,
  hunter: limits.default(defaultEmailLimits),
  apollo: limits.default(defaultEmailLimits),
  vendors: limits.default(defaultVendorLimits),
});
export type Policy = z.infer<typeof policySchema>;
export const defaultPolicy: Policy = {
  auto: true,
  hours: 24,
  maxCost: 0,
  maxTokens: 150000,
  serpapi: { scan: 24, month: 500, rate: 0 },
  exa: { scan: 18, month: 500, rate: 0 },
  firecrawl: { scan: 15, month: 500, rate: 0 },
  gemini: { scan: 12, month: 500, rate: 0 },
  hunter: { scan: 25, month: 500, rate: 0 },
  apollo: { scan: 25, month: 500, rate: 0 },
  vendors: { scan: 100, month: 2000, rate: 0 },
};
