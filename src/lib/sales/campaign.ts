import { z } from "zod";
import { BRAND } from "../brand";
import {
  emptyIntakeAnswers,
  intakeAnswersSchema,
  intakeRecordSchema,
  type CalibrationSample,
  type DormantLead,
  type IntakeAnswers,
} from "./onboarding";

export const clientNames = {
  capuf: "CAPUF",
  mowito: "Mowito",
  empoise: "Empoise",
};
export const clientIds = ["capuf", "mowito", "empoise"] as const;
export type ClientId = (typeof clientIds)[number];
export const clientIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{1,47}$/)
  .refine((s) => s !== "launch" && s !== "constructor" && s !== "prototype", {
    message: "Reserved client ID.",
  });
export const founderLimit = 50000;
export const firstReleaseLimit = 10000;
export const feeStatuses = [
  "Unearned",
  "Earned",
  "Invoiced",
  "Paid",
  "Waived",
] as const;
export type FeeStatus = (typeof feeStatuses)[number];
const note = z.string().trim().max(2400);
const money = z.number().int().min(0).max(1_000_000_000);
const date = z.union([z.literal(""), z.iso.date()]);
const url = z
  .string()
  .trim()
  .max(500)
  .pipe(z.url({ protocol: /^https$/ }));
const email = z.string().trim().max(320).pipe(z.email());
export const launchSchema = z
  .strictObject({
    positioning: note,
    email,
    booking: z.union([z.literal(""), url]),
    domainVerified: z.boolean(),
    inboxTested: z.boolean(),
    bookingTested: z.boolean(),
    invoicingReady: z.boolean(),
    founderSpent: money,
  })
  .superRefine((v, ctx) => {
    if (v.bookingTested && !v.booking)
      ctx.addIssue({
        code: "custom",
        message: "Add an HTTPS booking link before marking it tested.",
      });
  });
export const initialLaunch: Launch = {
  positioning:
    "Marvoz helps Indian engineering companies find international buyers with active projects and arrange introductions with their permission.",
  email: BRAND.SUPPORT_EMAIL,
  booking: "",
  domainVerified: false,
  inboxTested: false,
  bookingTested: false,
  invoicingReady: false,
  founderSpent: 0,
};
export type Launch = z.infer<typeof launchSchema>;
const targetSchema = z
  .strictObject({
    id: z.string().min(1).max(64),
    company: note.min(1),
    source: url,
    angle: note,
    review: z.enum(["Research", "Approved", "Contacted", "Excluded"]),
    buyer: note,
    next: note,
    followUp: date,
    message: note,
    project: note,
    projectConfirmed: z.boolean(),
    projectEvidence: note,
    permission: z.enum(["Pending", "Agreed", "Declined", "Withdrawn"]),
    permissionEvidence: note,
    introduced: date,
    feeStatus: z.enum(feeStatuses),
    paymentNote: note,
  })
  .superRefine((v, ctx) => {
    if (v.projectConfirmed && (!v.project || !v.projectEvidence || !v.buyer))
      ctx.addIssue({
        code: "custom",
        message:
          "Add the buyer, project and confirmation evidence for " +
          v.company +
          ".",
      });
    if (v.permission === "Agreed" && (!v.buyer || !v.permissionEvidence))
      ctx.addIssue({
        code: "custom",
        message:
          "Record the buyer and their introduction permission for " +
          v.company +
          ".",
      });
    if (
      v.introduced &&
      !(
        qualified(v) ||
        (v.permission === "Withdrawn" &&
          v.projectConfirmed &&
          v.permissionEvidence)
      )
    )
      ctx.addIssue({
        code: "custom",
        message:
          "An introduction needs both buyer confirmations for " +
          v.company +
          ".",
      });
    if (
      (v.feeStatus === "Earned" ||
        v.feeStatus === "Invoiced" ||
        v.feeStatus === "Paid") &&
      !v.introduced
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Record the introduction date before marking the fee " +
          v.feeStatus.toLowerCase() +
          " for " +
          v.company +
          ".",
      });
    if (
      (v.feeStatus === "Invoiced" || v.feeStatus === "Paid") &&
      !v.paymentNote
    )
      ctx.addIssue({
        code: "custom",
        message: "Add the invoice or payment reference for " + v.company + ".",
      });
  });
export type Target = z.infer<typeof targetSchema>;
export function qualified(t: Target): boolean {
  return (
    t.review !== "Excluded" &&
    t.projectConfirmed &&
    t.permission === "Agreed" &&
    !!(
      t.buyer.trim() &&
      t.project.trim() &&
      t.projectEvidence.trim() &&
      t.permissionEvidence.trim()
    )
  );
}
export function newTarget(
  id: string,
  company: string,
  source: string,
  angle: string,
): Target {
  return {
    id,
    company,
    source,
    angle,
    review: "Research",
    buyer: "",
    next: "Review fit with client",
    followUp: "",
    message: "",
    project: "",
    projectConfirmed: false,
    projectEvidence: "",
    permission: "Pending",
    permissionEvidence: "",
    introduced: "",
    feeStatus: "Unearned",
    paymentNote: "",
  };
}
export const campaignSchema = z
  .strictObject({
    id: clientIdSchema,
    name: z.string().trim().min(1).max(120).optional(),
    website: z.union([z.literal(""), url]).optional(),
    offer: note,
    market: note,
    roles: note,
    proof: note,
    exclusions: note,
    owner: note,
    scope: note,
    fee: money.nullable(),
    terms: note,
    cap: money.nullable(),
    advance: money,
    expenses: money,
    audienceApproved: z.boolean(),
    termsApproved: z.boolean(),
    copyApproved: z.boolean(),
    template: note,
    targets: z.array(targetSchema).max(200),
    intake: intakeRecordSchema.nullable().optional(),
  })
  .refine(
    (c) => new Set(c.targets.map((t) => t.id)).size === c.targets.length,
    {
      message: "Each target needs its own ID.",
    },
  );
export type Campaign = z.infer<typeof campaignSchema>;
export type ClientMeta = { id: string; name: string; website: string };
const recordSchema = z.union([campaignSchema, launchSchema]);
export type Portfolio = {
  launch: Launch;
  capuf: Campaign;
  mowito: Campaign;
  empoise: Campaign;
} & Record<string, Launch | Campaign>;
export type ScopedPortfolio = {
  launch: Launch;
  capuf?: Campaign;
  mowito?: Campaign;
  empoise?: Campaign;
} & Record<string, Launch | Campaign | undefined>;
export type Section = keyof Portfolio & string;
const revision = z.number().int().nonnegative();
export const updateSchema = z.strictObject({ revision, value: recordSchema });
export type CampaignData = {
  portfolio: Portfolio;
  revisions: Record<string, number>;
  clients?: ClientMeta[];
};
export type ScopedCampaignData = {
  portfolio: ScopedPortfolio;
  revisions: Record<string, number>;
  clients?: ClientMeta[];
};

export function campaignDisplayName(c: { id: string; name?: string }): string {
  const knownName = Object.prototype.hasOwnProperty.call(clientNames, c.id)
    ? (clientNames as Record<string, string>)[c.id]
    : undefined;
  return c.name?.trim() || knownName || c.id;
}

export function portfolioCampaigns(p: ScopedPortfolio): Campaign[] {
  const result: Campaign[] = [];
  for (const [key, value] of Object.entries(p)) {
    if (key !== "launch" && value && "id" in value) result.push(value);
  }
  return result;
}

export function isCampaignLocked(c: Campaign): boolean {
  return (
    c.audienceApproved ||
    c.termsApproved ||
    c.copyApproved ||
    c.fee !== null ||
    c.targets.some(
      (t) => t.review !== "Research" || t.projectConfirmed || !!t.introduced,
    )
  );
}

export function blankCampaign(
  id: string,
  name: string,
  website = "",
): Campaign {
  return {
    id,
    name: name.trim() || id,
    website: website.trim(),
    offer: "",
    market: "",
    roles: "",
    proof: "",
    exclusions: "",
    owner: "",
    scope: "",
    fee: null,
    terms: "",
    cap: null,
    advance: 0,
    expenses: 0,
    audienceApproved: false,
    termsApproved: false,
    copyApproved: false,
    template: `I saw [recent signal or product]. Is your team actively reviewing [problem]? I work with ${name.trim() || id} on [offer]. Would a brief introduction be helpful?`,
    targets: [],
    intake: null,
  };
}

export function seedCalibrationFromTargets(c: Campaign): CalibrationSample[] {
  return c.targets
    .filter((t) => t.review !== "Excluded")
    .slice(0, 3)
    .map((t) => ({
      id: t.id,
      company: t.company,
      website: t.source,
      angle: t.angle,
      verdict:
        t.review === "Approved" ? ("pursue" as const) : ("unrated" as const),
      reason: "",
    }));
}

export function intakeFromCampaign(c: Campaign): IntakeAnswers {
  if (c.intake?.answers) {
    const parsed = intakeAnswersSchema.safeParse(c.intake.answers);
    const cloned = structuredClone(
      parsed.success ? parsed.data : c.intake.answers,
    );
    if (!cloned.calibration || cloned.calibration.length === 0) {
      cloned.calibration = seedCalibrationFromTargets(c);
    }
    return cloned;
  }
  const base = emptyIntakeAnswers({
    companyName: campaignDisplayName(c),
    website: c.website || "",
  });
  base.company.primaryOffer = c.offer;
  base.company.minimumProjectSize = c.scope;
  base.icp.targetGeographies = c.market;
  base.icp.decisionMakers = c.roles;
  base.proof.caseStudies = c.proof;
  base.outbound.exclusions = c.exclusions;
  base.handoff.handoffOwnerName = c.owner;
  base.calibration = seedCalibrationFromTargets(c);
  return base;
}

export function applyIntakeToCampaign(c: Campaign, a: IntakeAnswers): Campaign {
  const scopeParts = [
    a.company.minimumProjectSize && "Min: " + a.company.minimumProjectSize,
    a.company.monthlyCapacity && "Capacity: " + a.company.monthlyCapacity,
    a.icp.technicalQualifiers,
  ].filter(Boolean);
  const marketParts = [
    a.icp.targetGeographies,
    a.icp.targetIndustries,
    a.icp.companySizeBands,
  ].filter(Boolean);
  const roleParts = [a.icp.decisionMakers, a.icp.economicBuyer].filter(Boolean);
  const proofParts = [
    a.proof.caseStudies,
    a.proof.certifications,
    a.proof.assetsLinks,
  ].filter(Boolean);
  const ownerParts = [
    a.handoff.handoffOwnerName,
    a.handoff.handoffOwnerEmail,
    a.handoff.handoffOwnerPhone,
  ].filter(Boolean);

  const samples = a.calibration ?? [];
  const matchedSampleIds = new Set<string>();
  const excludedTokens: string[] = [];

  const updatedTargets: Target[] = c.targets.map((t) => {
    const tDom = sourceDomain(t.source);
    const sample = samples.find(
      (s) => s.id === t.id || (tDom && sourceDomain(s.website) === tDom),
    );
    if (!sample) return t;
    matchedSampleIds.add(sample.id);
    if (sample.verdict === "unrated") return t;
    const reasonText = sample.reason.trim();
    if (sample.verdict === "pursue") {
      return {
        ...t,
        review: t.review === "Contacted" ? "Contacted" : "Approved",
        next: reasonText
          ? `[Client Pursue] ${reasonText}`.slice(0, 2400)
          : t.next,
      };
    }
    if (sample.verdict === "exclude") {
      excludedTokens.push(tDom || t.company);
      return {
        ...t,
        review: "Excluded",
        next: reasonText
          ? `[Client Excluded] ${reasonText}`.slice(0, 2400)
          : "Excluded during onboarding calibration",
      };
    }
    return {
      ...t,
      next: reasonText ? `[Client Maybe] ${reasonText}`.slice(0, 2400) : t.next,
    };
  });

  const usedIds = new Set(updatedTargets.map((t) => t.id));
  for (const s of samples) {
    if (matchedSampleIds.has(s.id) || s.verdict === "unrated") continue;
    const sDom = sourceDomain(s.website);
    if (s.verdict === "exclude") {
      excludedTokens.push(sDom || s.company);
      continue;
    }
    if (s.verdict === "pursue" && updatedTargets.length < 200) {
      const validUrl = url.safeParse(s.website);
      if (!validUrl.success) continue;
      let tid = `${c.id}-cal-${updatedTargets.length + 1}`;
      while (usedIds.has(tid)) tid += "x";
      usedIds.add(tid);
      const added = newTarget(tid, s.company, validUrl.data, s.angle || "");
      updatedTargets.push({
        ...added,
        review: "Approved",
        next: s.reason.trim()
          ? `[Client Pursue] ${s.reason.trim()}`.slice(0, 2400)
          : added.next,
      });
    }
  }

  let mergedExclusions = (a.outbound.exclusions || c.exclusions || "").trim();
  for (const tok of excludedTokens) {
    const cleanTok = tok.trim();
    if (!cleanTok) continue;
    if (mergedExclusions.toLowerCase().includes(cleanTok.toLowerCase()))
      continue;
    const sep = mergedExclusions ? ", " : "";
    if (mergedExclusions.length + sep.length + cleanTok.length > 2400) break;
    mergedExclusions += sep + cleanTok;
  }

  return {
    ...c,
    name: a.company.companyName || campaignDisplayName(c),
    website: a.company.website || c.website || "",
    offer: a.company.primaryOffer || c.offer,
    market: marketParts.join(" · ") || c.market,
    roles: roleParts.join(" · ") || c.roles,
    proof: proofParts.join(" | ") || c.proof,
    scope: scopeParts.join(" · ") || c.scope,
    owner: ownerParts.join(" · ") || c.owner,
    exclusions: mergedExclusions || "None",
    targets: updatedTargets,
  };
}

export function targetFromDormantLead(
  lead: DormantLead,
  clientId: string,
  existingTargets: Target[] = [],
): Target | null {
  const rawSite = lead.website.trim();
  const emailDomain = lead.contactEmail.includes("@")
    ? (lead.contactEmail.split("@").pop()?.trim().toLowerCase() ?? "")
    : "";
  const candidateUrl = rawSite
    ? /^https?:\/\//i.test(rawSite)
      ? rawSite.replace(/^http:\/\//i, "https://")
      : `https://${rawSite}`
    : emailDomain &&
        !/^(gmail|googlemail|yahoo|outlook|hotmail|live|msn|icloud|proton|protonmail|zoho)\./i.test(
          emailDomain,
        )
      ? `https://${emailDomain}`
      : "";

  const validUrl = url.safeParse(candidateUrl);
  if (!validUrl.success) return null;

  const dom = sourceDomain(validUrl.data);
  if (dom && existingTargets.some((t) => sourceDomain(t.source) === dom)) {
    return null;
  }

  const existingIds = new Set(existingTargets.map((t) => t.id));
  let n = existingTargets.length + 1;
  let nextId = `${clientId}-dormant-${n}`;
  while (existingIds.has(nextId)) {
    n++;
    nextId = `${clientId}-dormant-${n}`;
  }

  const angleParts = [
    lead.source
      ? `Dormant enquiry (${lead.source})`
      : "Dormant enquiry reactivation",
    lead.note,
  ].filter(Boolean);
  const buyerParts = [lead.contactName, lead.contactEmail]
    .filter(Boolean)
    .join(" · ");

  const target = newTarget(
    nextId,
    lead.company,
    validUrl.data,
    angleParts.join(" — ").slice(0, 2400),
  );
  return {
    ...target,
    buyer: buyerParts.slice(0, 2400),
    next: "Review dormant enquiry context and reactivate with client",
  };
}

export function sourceDomain(source: string): string {
  try {
    return new URL(source.trim()).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function sharedClients(
  portfolio: ScopedPortfolio,
  current: string,
  source: string,
): string[] {
  const dom = sourceDomain(source);
  if (!dom) return [];
  return portfolioCampaigns(portfolio)
    .filter(
      (c) =>
        c.id !== current &&
        c.targets.some(
          (t) => t.review !== "Excluded" && sourceDomain(t.source) === dom,
        ),
    )
    .map((c) => c.id);
}

const ignoredExclusions = new Set(["none", "n/a", "nil", "tbd"]);

export function matchesExclusion(
  exclusions: string,
  company: string,
  source: string,
): boolean {
  const dom = sourceDomain(source);
  const comp = company.trim().toLowerCase();
  for (const raw of exclusions.split(/[,;\n]+/)) {
    const tok = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    if (!tok || tok.length < 3 || ignoredExclusions.has(tok)) continue;
    if (
      (dom && (dom === tok || dom.endsWith("." + tok))) ||
      (comp && (comp === tok || comp.includes(tok)))
    )
      return true;
  }
  return false;
}

export function introductionDraft(
  clientName: string,
  owner: string,
  t: Target,
): string {
  const buyerName = t.buyer.split(/[,\n·—-]/)[0]?.trim() || "[buyer]";
  const ownerName = owner.split(/[,\n·—-]/)[0]?.trim() || "[technical owner]";
  const summary = t.project.trim() || "[approved project summary]";
  return `Hi ${buyerName} and ${ownerName}, connecting you as agreed. ${buyerName} (${t.company}) confirmed a project: ${summary}. ${ownerName} leads technical discussions at ${clientName}. Could you agree a time to discuss next steps?`;
}

export function campaignFinancials(c: Campaign) {
  const qualifiedCount = c.targets.filter(qualified).length;
  const introducedCount = c.targets.filter((t) => !!t.introduced).length;
  const earnedCount = c.targets.filter(
    (t) =>
      t.feeStatus === "Earned" ||
      t.feeStatus === "Invoiced" ||
      t.feeStatus === "Paid",
  ).length;
  const invoicedCount = c.targets.filter(
    (t) => t.feeStatus === "Invoiced" || t.feeStatus === "Paid",
  ).length;
  const paidCount = c.targets.filter((t) => t.feeStatus === "Paid").length;
  return {
    qualifiedCount,
    introducedCount,
    earnedCount,
    invoicedCount,
    paidCount,
    earnedInr: c.fee !== null ? earnedCount * c.fee : null,
    invoicedInr: c.fee !== null ? invoicedCount * c.fee : null,
    paidInr: c.fee !== null ? paidCount * c.fee : null,
  };
}

export function portfolioSummary(p: ScopedPortfolio) {
  let qualifiedTotal = 0;
  let introducedTotal = 0;
  let earnedCountTotal = 0;
  let invoicedCountTotal = 0;
  let paidCountTotal = 0;
  let earnedInrTotal = 0;
  let invoicedInrTotal = 0;
  let paidInrTotal = 0;
  let unpricedEarnedCount = 0;
  let advancesTotal = 0;
  let clientExpensesTotal = 0;
  const campaigns = portfolioCampaigns(p);
  for (const c of campaigns) {
    const f = campaignFinancials(c);
    qualifiedTotal += f.qualifiedCount;
    introducedTotal += f.introducedCount;
    earnedCountTotal += f.earnedCount;
    invoicedCountTotal += f.invoicedCount;
    paidCountTotal += f.paidCount;
    if (f.earnedInr !== null) earnedInrTotal += f.earnedInr;
    else unpricedEarnedCount += f.earnedCount;
    if (f.invoicedInr !== null) invoicedInrTotal += f.invoicedInr;
    if (f.paidInr !== null) paidInrTotal += f.paidInr;
    advancesTotal += c.advance;
    clientExpensesTotal += c.expenses;
  }
  return {
    qualifiedTotal,
    introducedTotal,
    earnedCountTotal,
    invoicedCountTotal,
    paidCountTotal,
    earnedInrTotal,
    invoicedInrTotal,
    paidInrTotal,
    unpricedEarnedCount,
    advancesTotal,
    clientExpensesTotal,
    founderSpent: p.launch.founderSpent,
    founderRemaining: founderLimit - p.launch.founderSpent,
  };
}

export function readiness(c: Campaign) {
  return [
    {
      label: "Client approved the offer, market and buyer roles",
      done: !!(
        c.audienceApproved &&
        c.offer.trim() &&
        c.market.trim() &&
        c.roles.trim()
      ),
    },
    {
      label: "Technical contact and exclusions recorded",
      done: !!(c.owner.trim() && c.exclusions.trim()),
    },
    {
      label: "Fee, terms and cost ceiling agreed",
      done: !!(c.termsApproved && c.fee && c.terms.trim() && c.cap !== null),
    },
    {
      label: "Client approved the outreach copy",
      done: !!(c.copyApproved && c.template.trim()),
    },
    {
      label: "Five or more accounts approved",
      done:
        new Set(
          c.targets
            .filter((t) => t.review === "Approved" || t.review === "Contacted")
            .map((t) => sourceDomain(t.source))
            .filter(Boolean),
        ).size >= 5,
    },
  ];
}
