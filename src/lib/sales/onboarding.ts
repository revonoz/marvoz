import { z } from "zod";
import {
  PLAYBOOK_IDS,
  composePlaybooks,
  detectPlaybookFromText,
  isPlaybookId,
  type PlaybookId,
} from "../gtm/playbooks";

export const onboardingSteps = [
  {
    id: "company",
    title: "Company & Economics",
    subtitle: "Core offer, unit economics, and delivery capacity",
  },
  {
    id: "icp",
    title: "ICP & Buyers",
    subtitle: "Target markets, industries, and buying committee",
  },
  {
    id: "signals",
    title: "Signals & Rivals",
    subtitle: "Buying triggers, competitors, and disqualifiers",
  },
  {
    id: "proof",
    title: "Proof & Voice",
    subtitle: "Case studies, compliance, and brand guardrails",
  },
  {
    id: "ads",
    title: "Paid Ads & Tracking",
    subtitle: "Ad channels, budgets, keywords, and analytics tags",
  },
  {
    id: "outbound",
    title: "Outbound & Exclusions",
    subtitle: "Approved channels, sender setup, and do-not-contact list",
  },
  {
    id: "handoff",
    title: "Handoff & CRM",
    subtitle: "Technical owner, booking link, and follow-up SLA",
  },
  {
    id: "commercial",
    title: "Commercial & Sign-off",
    subtitle: "Engagement preferences and campaign authorization",
  },
] as const;

export const adsScopes = [
  "outbound_and_ads",
  "ads_only",
  "outbound_first",
] as const;
export type AdsScope = (typeof adsScopes)[number];

export const senderPreferences = [
  "marvoz_intro",
  "dedicated_domain",
  "client_mailbox",
] as const;
export const commercialModels = [
  "pay_per_qualified_lead",
  "monthly_retainer",
  "hybrid_base_plus_lead",
] as const;

export const calibrationVerdicts = [
  "unrated",
  "pursue",
  "maybe",
  "exclude",
] as const;
export type CalibrationVerdict = (typeof calibrationVerdicts)[number];

export const paidChannelOptions = [
  "LinkedIn Sponsored Content / Thought Leader Ads",
  "Google Search (High-Intent Keywords)",
  "LinkedIn Conversation / Message Ads",
  "Meta / YouTube Retargeting",
  "Programmatic / Event Geofencing (Trade Shows)",
] as const;

export const pixelOptions = [
  "Google Analytics 4 (GA4)",
  "LinkedIn Insight Tag",
  "Google Ads Conversion Tag",
  "Google Tag Manager (GTM)",
  "Meta Pixel / CAPI",
  "HubSpot / Marketo Tracking",
] as const;

export const outboundChannelOptions = [
  "Personalized Founder / Advisor Email",
  "LinkedIn Executive Outreach",
  "Exhibition / Trade Show Meeting Requests",
  "Dormant Enquiry & Past Proposal Reactivation",
] as const;

export const crmOptions = [
  "HubSpot",
  "Zoho CRM",
  "Pipedrive",
  "Salesforce",
  "Google Sheets / Airtable",
  "None yet — Marvoz workspace only",
] as const;

export const brandVoiceOptions = [
  "Technical, peer-to-peer engineering tone",
  "Direct commercial & ROI-focused",
  "Consultative & educational",
  "Executive / board-level brief",
] as const;

export const slaOptions = [
  "Same business day (under 4 hours)",
  "Within 24 hours",
  "Within 48 hours",
] as const;

export const engagementModels = [
  "Project-based NRE / Engineering",
  "Managed Service / Monthly Retainer",
  "B2B SaaS / Subscription",
  "Custom Manufacturing / Contract Supply",
  "Industrial / Product Design Studio",
  "Executive Search / Specialist Staffing",
  "Healthcare / MedTech B2B Supply or SaaS",
  "Annual Institutional License / Cohort Program",
  "Advisory Retainer / Milestone Mandate",
  "Contract Logistics / Rate-Card & SLA",
  "Commercial Lease / Built-to-Suit / Sales Mandate",
  "Corporate Contract / Event Block / Retainer",
  "Wholesale Trade Supply / Dealer Distribution",
  "D2C / Omnichannel E-Commerce",
] as const;

const short = z.string().trim().max(320);
const long = z.string().trim().max(2400);
const tagList = z.array(z.string().trim().max(160)).max(30);
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .pipe(z.url({ protocol: /^https$/ }));
const emailValidator = z.string().trim().max(320).pipe(z.email());

export const calibrationSampleSchema = z.strictObject({
  id: z.string().trim().min(1).max(60),
  company: z.string().trim().min(1).max(160),
  website: short,
  angle: long,
  verdict: z.enum(calibrationVerdicts),
  reason: z.string().trim().max(400),
});
export type CalibrationSample = z.infer<typeof calibrationSampleSchema>;

export const dormantLeadSchema = z.strictObject({
  id: z.string().trim().min(1).max(60),
  company: z.string().trim().min(1).max(160),
  website: short,
  contactName: short,
  contactEmail: short,
  source: short,
  note: z.string().trim().max(500),
});
export type DormantLead = z.infer<typeof dormantLeadSchema>;

export const intakeAnswersSchema = z.strictObject({
  company: z.strictObject({
    companyName: short,
    website: short,
    hqLocation: short,
    teamSize: short,
    industry: short,
    primaryOffer: long,
    problemSolved: long,
    engagementModel: short,
    averageDealSize: short,
    minimumProjectSize: short,
    grossMarginPct: short,
    salesCycleLength: short,
    monthlyCapacity: short,
  }),
  icp: z.strictObject({
    targetIndustries: long,
    targetGeographies: long,
    companySizeBands: short,
    technicalQualifiers: long,
    decisionMakers: long,
    economicBuyer: short,
    procurementBlockers: long,
  }),
  signals: z.strictObject({
    buyingTriggers: long,
    statusQuoAlternatives: long,
    topCompetitors: long,
    unfairAdvantage: long,
    hardDisqualifiers: long,
  }),
  proof: z.strictObject({
    caseStudies: long,
    shareableReferences: short,
    assetsLinks: long,
    certifications: short,
    execLinkedInUrls: long,
    brandVoice: short,
    messagingTaboos: long,
  }),
  ads: z.strictObject({
    adsScope: z.enum(adsScopes),
    channels: tagList,
    monthlyAdBudget: short,
    targetCplOrRoas: short,
    highIntentKeywords: long,
    negativeKeywords: long,
    landingPagesAndMagnets: long,
    installedPixels: tagList,
    adAccountAccess: short,
    creativeAssets: long,
  }),
  outbound: z.strictObject({
    approvedChannels: tagList,
    senderPreference: z.enum(senderPreferences),
    exclusions: long,
    dormantLeadsPolicy: long,
    dormantLeads: z.array(dormantLeadSchema).max(250).default([]),
  }),
  calibration: z.array(calibrationSampleSchema).max(15).default([]),
  handoff: z.strictObject({
    handoffOwnerName: short,
    handoffOwnerEmail: short,
    handoffOwnerPhone: short,
    bookingUrl: short,
    crmUsed: short,
    qualificationRule: long,
    responseSla: short,
  }),
  commercial: z.strictObject({
    preferredModel: z.enum(commercialModels),
    proposedFeeOrRetainer: short,
    monthlyOperatingCap: short,
    billingContact: short,
    kickoffNotes: long,
    submitterName: short,
    authorizedSignoff: z.boolean(),
  }),
  prefillMeta: z
    .strictObject({
      scannedDomain: z.string().max(255),
      scannedAt: z.string().max(64),
      detectedTech: z.array(z.string().max(120)).max(30),
    })
    .nullable(),
  playbookId: z.union([z.literal(""), z.enum(PLAYBOOK_IDS)]).optional(),
  secondaryPlaybookIds: z.array(z.enum(PLAYBOOK_IDS)).max(3).optional(),
  industryResponses: z
    .record(z.string().trim().min(1).max(64), z.string().trim().max(1200))
    .refine((r) => Object.keys(r).length <= 40, {
      message: "Too many tailored industry responses.",
    })
    .optional(),
});

export type IntakeAnswers = z.infer<typeof intakeAnswersSchema>;

export const intakeRecordSchema = z.strictObject({
  submittedAt: z.string().max(64),
  status: z.enum(["auto_applied", "pending_review", "reviewed"]),
  answers: intakeAnswersSchema,
});

export type IntakeRecord = z.infer<typeof intakeRecordSchema>;

export function emptyIntakeAnswers(seed?: {
  companyName?: string;
  website?: string;
  playbookId?: PlaybookId | "";
}): IntakeAnswers {
  return {
    company: {
      companyName: seed?.companyName?.trim() || "",
      website: seed?.website?.trim() || "",
      hqLocation: "",
      teamSize: "",
      industry: "",
      primaryOffer: "",
      problemSolved: "",
      engagementModel: "",
      averageDealSize: "",
      minimumProjectSize: "",
      grossMarginPct: "",
      salesCycleLength: "",
      monthlyCapacity: "",
    },
    icp: {
      targetIndustries: "",
      targetGeographies: "",
      companySizeBands: "",
      technicalQualifiers: "",
      decisionMakers: "",
      economicBuyer: "",
      procurementBlockers: "",
    },
    signals: {
      buyingTriggers: "",
      statusQuoAlternatives: "",
      topCompetitors: "",
      unfairAdvantage: "",
      hardDisqualifiers: "",
    },
    proof: {
      caseStudies: "",
      shareableReferences: "Ask before naming clients publicly",
      assetsLinks: "",
      certifications: "",
      execLinkedInUrls: "",
      brandVoice: brandVoiceOptions[0],
      messagingTaboos: "",
    },
    ads: {
      adsScope: "outbound_and_ads",
      channels: [],
      monthlyAdBudget: "",
      targetCplOrRoas: "",
      highIntentKeywords: "",
      negativeKeywords: "",
      landingPagesAndMagnets: "",
      installedPixels: [],
      adAccountAccess: "",
      creativeAssets: "",
    },
    outbound: {
      approvedChannels: [
        "Personalized Founder / Advisor Email",
        "LinkedIn Executive Outreach",
      ],
      senderPreference: "marvoz_intro",
      exclusions: "",
      dormantLeadsPolicy: "",
      dormantLeads: [],
    },
    calibration: [],
    handoff: {
      handoffOwnerName: "",
      handoffOwnerEmail: "",
      handoffOwnerPhone: "",
      bookingUrl: "",
      crmUsed: crmOptions[0],
      qualificationRule:
        "Buyer confirms an active project or budget need and agrees to an introduction.",
      responseSla: slaOptions[0],
    },
    commercial: {
      preferredModel: "pay_per_qualified_lead",
      proposedFeeOrRetainer: "",
      monthlyOperatingCap: "",
      billingContact: "",
      kickoffNotes: "",
      submitterName: "",
      authorizedSignoff: false,
    },
    prefillMeta: null,
    playbookId: seed?.playbookId ?? "",
    secondaryPlaybookIds: [],
    industryResponses: {},
  };
}

export function resolveIntakePlaybook(answers: IntakeAnswers): {
  primaryId: PlaybookId | null;
  secondaryIds: PlaybookId[];
} {
  const explicit = isPlaybookId(answers.playbookId) ? answers.playbookId : null;
  const detected =
    explicit ??
    detectPlaybookFromText(
      [
        answers.company.industry,
        answers.company.primaryOffer,
        answers.company.engagementModel,
        answers.icp.targetIndustries,
      ].join(" "),
    );
  const secondaryIds = (answers.secondaryPlaybookIds ?? []).filter(
    (id): id is PlaybookId => isPlaybookId(id) && id !== detected,
  );
  return { primaryId: detected, secondaryIds };
}

export function applyPlaybookDefaultsToIntake(
  answers: IntakeAnswers,
  primaryId: PlaybookId,
  secondaryIds: readonly PlaybookId[] = [],
  overwrite = false,
): IntakeAnswers {
  const composed = composePlaybooks(primaryId, secondaryIds);
  const pick = (current: string, suggested: string) =>
    overwrite ? suggested || current : current.trim() ? current : suggested;

  const knownOutbound = new Set<string>(outboundChannelOptions);
  const matchingOutbound = composed.channels.filter((ch) =>
    knownOutbound.has(ch),
  );
  const mergedOutbound =
    overwrite && matchingOutbound.length > 0
      ? matchingOutbound
      : answers.outbound.approvedChannels.length > 0
        ? answers.outbound.approvedChannels
        : matchingOutbound.length > 0
          ? matchingOutbound
          : answers.outbound.approvedChannels;

  return {
    ...answers,
    playbookId: composed.primaryId,
    secondaryPlaybookIds: composed.secondaryIds,
    industryResponses: answers.industryResponses ?? {},
    company: {
      ...answers.company,
      industry: pick(answers.company.industry, composed.label),
      engagementModel: pick(
        answers.company.engagementModel,
        composed.stepHints.company?.engagementModelDefault ?? "",
      ),
    },
    icp: {
      ...answers.icp,
      targetIndustries: pick(
        answers.icp.targetIndustries,
        composed.icp.industries.join(", "),
      ),
      targetGeographies: pick(
        answers.icp.targetGeographies,
        composed.icp.geographies.join(", "),
      ),
      companySizeBands: pick(
        answers.icp.companySizeBands,
        composed.icp.companySize,
      ),
      decisionMakers: pick(
        answers.icp.decisionMakers,
        composed.roles.join(", "),
      ),
      technicalQualifiers: pick(
        answers.icp.technicalQualifiers,
        composed.icp.qualifiers.join("; "),
      ),
    },
    signals: {
      ...answers.signals,
      buyingTriggers: pick(
        answers.signals.buyingTriggers,
        composed.triggers.join("; "),
      ),
      hardDisqualifiers: pick(
        answers.signals.hardDisqualifiers,
        composed.icp.disqualifiers.join("; "),
      ),
    },
    outbound: {
      ...answers.outbound,
      approvedChannels: mergedOutbound,
    },
    handoff: {
      ...answers.handoff,
      qualificationRule:
        overwrite && composed.stepHints.handoff?.qualificationRule
          ? composed.stepHints.handoff.qualificationRule
          : answers.handoff.qualificationRule ||
            composed.stepHints.handoff?.qualificationRule ||
            "",
    },
  };
}

export function validateSubmittedIntake(
  a: IntakeAnswers,
): { ok: true } | { ok: false; step: number; error: string } {
  if (!a.company.companyName.trim()) {
    return { ok: false, step: 0, error: "Enter your company name." };
  }
  if (!httpsUrl.safeParse(a.company.website).success) {
    return {
      ok: false,
      step: 0,
      error: "Enter a valid HTTPS website URL (e.g. https://company.com).",
    };
  }
  if (!a.company.primaryOffer.trim()) {
    return {
      ok: false,
      step: 0,
      error:
        "Describe the priority product or service you want Marvoz to promote.",
    };
  }
  if (!a.icp.targetIndustries.trim()) {
    return { ok: false, step: 1, error: "List your target buyer industries." };
  }
  if (!a.icp.targetGeographies.trim()) {
    return {
      ok: false,
      step: 1,
      error: "Specify the target countries or regions.",
    };
  }
  if (!a.icp.decisionMakers.trim()) {
    return {
      ok: false,
      step: 1,
      error: "List the primary decision-maker roles.",
    };
  }
  if (!a.handoff.handoffOwnerName.trim()) {
    return {
      ok: false,
      step: 6,
      error: "Enter the technical or sales handoff contact name.",
    };
  }
  if (!emailValidator.safeParse(a.handoff.handoffOwnerEmail).success) {
    return {
      ok: false,
      step: 6,
      error: "Enter a valid work email for the handoff contact.",
    };
  }
  if (
    a.handoff.bookingUrl.trim() &&
    !httpsUrl.safeParse(a.handoff.bookingUrl).success
  ) {
    return {
      ok: false,
      step: 6,
      error: "Booking link must start with https://.",
    };
  }
  if (!a.commercial.submitterName.trim()) {
    return {
      ok: false,
      step: 7,
      error: "Enter your full name to sign off the onboarding brief.",
    };
  }
  if (!a.commercial.authorizedSignoff) {
    return {
      ok: false,
      step: 7,
      error:
        "Confirm authorization so Marvoz can begin market and lead research.",
    };
  }
  return { ok: true };
}

const WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "yahoo.co.uk",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "zoho.com",
  "rediffmail.com",
  "gmx.com",
  "yandex.com",
  "mail.com",
  "fastmail.com",
  "hey.com",
]);

function detectDelimiter(text: string): "\t" | "," | ";" {
  let inQuotes = false;
  let tabs = 0;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) continue;
    if (ch === "\n" || ch === "\r") {
      if (tabs > 0 || commas > 0 || semis > 0) break;
      continue;
    }
    if (ch === "\t") tabs++;
    else if (ch === ",") commas++;
    else if (ch === ";") semis++;
  }
  if (tabs > 0) return "\t";
  if (semis > commas) return ";";
  return ",";
}

export function parseDelimitedRows(raw: string): string[][] {
  const clean = raw.replace(/^\uFEFF/, "").trim();
  if (!clean) return [];
  const delim = detectDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function extractCorporateDomain(input: string): {
  domain: string;
  wasWebmail: boolean;
} {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return { domain: "", wasWebmail: false };

  let host = trimmed;
  if (trimmed.includes("@") && !trimmed.includes("://")) {
    const parts = trimmed.split("@");
    host = parts[parts.length - 1] ?? "";
  } else {
    host = trimmed.replace(/^https?:\/\//, "");
  }
  host = host.split(/[/?#:;\s,]/)[0] ?? "";
  host = host.replace(/^www\./, "").replace(/\.$/, "");

  if (!DOMAIN_PATTERN.test(host)) {
    return { domain: "", wasWebmail: false };
  }
  if (WEBMAIL_DOMAINS.has(host)) {
    return { domain: "", wasWebmail: true };
  }
  return { domain: host, wasWebmail: false };
}

function isHeaderCell(cell: string, words: string[]): boolean {
  const norm = cell
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return words.some((w) => norm === w || norm.includes(w));
}

export function extractExclusionsFromText(
  raw: string,
  existingText = "",
): {
  mergedText: string;
  addedDomains: string[];
  addedNames: string[];
  skippedWebmail: number;
  totalRows: number;
} {
  const rows = parseDelimitedRows(raw);
  const existingTokens = existingText
    .split(/[\n,;]+/)
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, ""),
    )
    .filter(Boolean);
  const seen = new Set<string>(existingTokens);
  const existingRawLines = existingText.trim();

  const headerWords = [
    "domain",
    "website",
    "web",
    "url",
    "site",
    "company",
    "account",
    "organization",
    "organisation",
    "client",
    "name",
    "email",
    "mail",
    "reason",
    "note",
  ];
  const firstRowLooksLikeHeader =
    rows.length > 1 &&
    rows[0].some(
      (c) =>
        !c.includes("@") && !c.includes(".") && isHeaderCell(c, headerWords),
    );

  let domainCol = -1;
  let emailCol = -1;
  let companyCol = -1;
  if (firstRowLooksLikeHeader) {
    rows[0].forEach((h, idx) => {
      if (
        domainCol < 0 &&
        isHeaderCell(h, ["domain", "website", "url", "site", "web"])
      ) {
        domainCol = idx;
      } else if (emailCol < 0 && isHeaderCell(h, ["email", "e mail", "mail"])) {
        emailCol = idx;
      } else if (
        companyCol < 0 &&
        isHeaderCell(h, [
          "company",
          "account",
          "organization",
          "organisation",
          "client",
          "name",
        ])
      ) {
        companyCol = idx;
      }
    });
  }

  const startIdx = firstRowLooksLikeHeader ? 1 : 0;
  const addedDomains: string[] = [];
  const addedNames: string[] = [];
  let skippedWebmail = 0;

  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    let rowDomain = "";

    const candidateCells =
      domainCol >= 0 || emailCol >= 0
        ? [
            domainCol >= 0 ? (r[domainCol] ?? "") : "",
            emailCol >= 0 ? (r[emailCol] ?? "") : "",
          ]
        : r;

    for (const cell of candidateCells) {
      if (!cell) continue;
      const res = extractCorporateDomain(cell);
      if (res.wasWebmail) {
        skippedWebmail++;
      } else if (res.domain) {
        rowDomain = res.domain;
        break;
      }
    }

    if (!rowDomain && (domainCol >= 0 || emailCol >= 0)) {
      for (const cell of r) {
        const res = extractCorporateDomain(cell);
        if (res.domain) {
          rowDomain = res.domain;
          break;
        }
      }
    }

    if (rowDomain) {
      if (!seen.has(rowDomain)) {
        seen.add(rowDomain);
        addedDomains.push(rowDomain);
      }
      continue;
    }

    const fallbackCompany =
      companyCol >= 0
        ? (r[companyCol] ?? "")
        : (r.find((c) => {
            if (!c || c.includes("@")) return false;
            return !extractCorporateDomain(c).wasWebmail;
          }) ?? "");
    const cleanName = fallbackCompany.trim().slice(0, 120);
    if (
      cleanName &&
      !extractCorporateDomain(cleanName).wasWebmail &&
      !seen.has(cleanName.toLowerCase())
    ) {
      seen.add(cleanName.toLowerCase());
      addedNames.push(cleanName);
    }
  }

  const additions = [...addedDomains, ...addedNames];
  let mergedText = existingRawLines;
  for (const item of additions) {
    const sep = mergedText ? ", " : "";
    if (mergedText.length + sep.length + item.length > 2400) break;
    mergedText += sep + item;
  }

  return {
    mergedText,
    addedDomains,
    addedNames,
    skippedWebmail,
    totalRows: Math.max(0, rows.length - startIdx),
  };
}

export function parseDormantLeadsCsv(
  raw: string,
  existingLeads: DormantLead[] = [],
): {
  leads: DormantLead[];
  addedCount: number;
  skippedDuplicates: number;
  skippedWebmailEmails: number;
} {
  const rows = parseDelimitedRows(raw);
  if (rows.length === 0) {
    return {
      leads: [...existingLeads],
      addedCount: 0,
      skippedDuplicates: 0,
      skippedWebmailEmails: 0,
    };
  }

  const headerWords = [
    "company",
    "account",
    "organization",
    "organisation",
    "website",
    "domain",
    "url",
    "contact",
    "person",
    "name",
    "email",
    "mail",
    "source",
    "event",
    "show",
    "note",
    "project",
    "status",
  ];
  const hasHeader = rows[0].some(
    (c) => !c.includes("@") && !c.includes(".") && isHeaderCell(c, headerWords),
  );

  let companyCol = -1;
  let websiteCol = -1;
  let contactCol = -1;
  let emailCol = -1;
  let sourceCol = -1;
  let noteCol = -1;

  if (hasHeader) {
    rows[0].forEach((h, idx) => {
      if (
        companyCol < 0 &&
        isHeaderCell(h, [
          "company",
          "account",
          "organization",
          "organisation",
          "firm",
        ])
      ) {
        companyCol = idx;
      } else if (
        websiteCol < 0 &&
        isHeaderCell(h, ["website", "domain", "url", "web"])
      ) {
        websiteCol = idx;
      } else if (emailCol < 0 && isHeaderCell(h, ["email", "e mail", "mail"])) {
        emailCol = idx;
      } else if (
        contactCol < 0 &&
        isHeaderCell(h, ["contact", "person", "buyer", "lead", "name"])
      ) {
        contactCol = idx;
      } else if (
        sourceCol < 0 &&
        isHeaderCell(h, [
          "source",
          "event",
          "show",
          "exhibition",
          "campaign",
          "origin",
        ])
      ) {
        sourceCol = idx;
      } else if (
        noteCol < 0 &&
        isHeaderCell(h, [
          "note",
          "project",
          "context",
          "enquiry",
          "inquiry",
          "status",
          "comment",
        ])
      ) {
        noteCol = idx;
      }
    });
  }

  const seenKeys = new Set<string>(
    existingLeads.map((l) => {
      const dom =
        extractCorporateDomain(l.website).domain || l.company.toLowerCase();
      return `${dom}::${l.contactEmail.toLowerCase()}`;
    }),
  );

  const combined = [...existingLeads];
  let addedCount = 0;
  let skippedDuplicates = 0;
  let skippedWebmailEmails = 0;
  const startIdx = hasHeader ? 1 : 0;

  for (let i = startIdx; i < rows.length; i++) {
    if (combined.length >= 250) break;
    const r = rows[i];

    let company = companyCol >= 0 ? (r[companyCol] ?? "") : "";
    let website = websiteCol >= 0 ? (r[websiteCol] ?? "") : "";
    let contactName = contactCol >= 0 ? (r[contactCol] ?? "") : "";
    let contactEmail = emailCol >= 0 ? (r[emailCol] ?? "") : "";
    const source = sourceCol >= 0 ? (r[sourceCol] ?? "") : "";
    const note = noteCol >= 0 ? (r[noteCol] ?? "") : "";

    if (!hasHeader) {
      company = r[0] ?? "";
      for (const cell of r.slice(1)) {
        if (!contactEmail && cell.includes("@")) {
          contactEmail = cell;
        } else if (!website && extractCorporateDomain(cell).domain) {
          website = cell;
        } else if (!contactName && cell) {
          contactName = cell;
        }
      }
    }

    const emailCheck = contactEmail
      ? extractCorporateDomain(contactEmail)
      : { domain: "", wasWebmail: false };
    if (emailCheck.wasWebmail) skippedWebmailEmails++;

    let normalizedSite = "";
    const siteCheck = website
      ? extractCorporateDomain(website)
      : { domain: "", wasWebmail: false };
    if (siteCheck.domain) {
      normalizedSite = `https://${siteCheck.domain}`;
    } else if (!website && emailCheck.domain) {
      normalizedSite = `https://${emailCheck.domain}`;
    }

    const cleanCompany = company.trim().slice(0, 160);
    if (!cleanCompany) continue;

    const dedupeDomain =
      siteCheck.domain || emailCheck.domain || cleanCompany.toLowerCase();
    const dedupeKey = `${dedupeDomain}::${contactEmail.trim().toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      skippedDuplicates++;
      continue;
    }
    seenKeys.add(dedupeKey);

    combined.push({
      id: `dl_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      company: cleanCompany,
      website: normalizedSite,
      contactName: contactName.trim().slice(0, 320),
      contactEmail: contactEmail.trim().slice(0, 320),
      source: source.trim().slice(0, 320),
      note: note.trim().slice(0, 500),
    });
    addedCount++;
  }

  return {
    leads: combined,
    addedCount,
    skippedDuplicates,
    skippedWebmailEmails,
  };
}

export function onboardingStepCompletion(a: IntakeAnswers): {
  completedSteps: number[];
  missingSteps: Array<{
    index: number;
    id: string;
    title: string;
    required: boolean;
  }>;
  completedCount: number;
} {
  const checks: boolean[] = [
    Boolean(
      a.company.companyName.trim() &&
      httpsUrl.safeParse(a.company.website).success &&
      a.company.primaryOffer.trim(),
    ),
    Boolean(
      a.icp.targetIndustries.trim() &&
      a.icp.targetGeographies.trim() &&
      a.icp.decisionMakers.trim(),
    ),
    Boolean(
      a.signals.buyingTriggers.trim() ||
      a.signals.topCompetitors.trim() ||
      a.signals.unfairAdvantage.trim() ||
      a.signals.hardDisqualifiers.trim(),
    ),
    Boolean(
      a.proof.caseStudies.trim() ||
      a.proof.assetsLinks.trim() ||
      a.proof.certifications.trim() ||
      a.proof.execLinkedInUrls.trim(),
    ),
    Boolean(
      a.ads.channels.length > 0 ||
      a.ads.monthlyAdBudget.trim() ||
      a.ads.highIntentKeywords.trim() ||
      a.ads.installedPixels.length > 0 ||
      a.ads.landingPagesAndMagnets.trim(),
    ),
    Boolean(
      a.outbound.exclusions.trim() ||
      a.outbound.dormantLeadsPolicy.trim() ||
      a.outbound.dormantLeads.length > 0,
    ),
    Boolean(
      a.handoff.handoffOwnerName.trim() &&
      emailValidator.safeParse(a.handoff.handoffOwnerEmail).success,
    ),
    Boolean(
      a.commercial.submitterName.trim() && a.commercial.authorizedSignoff,
    ),
  ];

  const requiredIndices = new Set([0, 1, 6, 7]);
  const completedSteps: number[] = [];
  const missingSteps: Array<{
    index: number;
    id: string;
    title: string;
    required: boolean;
  }> = [];

  onboardingSteps.forEach((step, idx) => {
    if (checks[idx]) {
      completedSteps.push(idx);
    } else {
      missingSteps.push({
        index: idx,
        id: step.id,
        title: step.title,
        required: requiredIndices.has(idx),
      });
    }
  });

  return {
    completedSteps,
    missingSteps,
    completedCount: completedSteps.length,
  };
}

export function buildOnboardingReminderMessage(params: {
  clientName: string;
  shareUrl?: string;
  status: "draft" | "in_progress" | "submitted";
  missingSteps: Array<{ title: string; required?: boolean }>;
  calibratedCount: number;
  totalSamples: number;
  completedStepsCount: number;
}): string {
  const link = params.shareUrl?.trim() || "[Onboarding Link]";
  const name = params.clientName.trim() || "team";
  if (params.status === "submitted") {
    return `Hi ${name} team — thanks for submitting your Marvoz.ai campaign onboarding brief. We are reviewing the final details and will share our first target batch shortly.`;
  }

  const requiredMissing = params.missingSteps
    .filter((s) => s.required)
    .map((s) => s.title);
  const optionalMissing = params.missingSteps
    .filter((s) => !s.required)
    .map((s) => s.title);
  const listToMention =
    requiredMissing.length > 0 ? requiredMissing : optionalMissing.slice(0, 3);

  const calibrationNote =
    params.totalSamples > 0 && params.calibratedCount < params.totalSamples
      ? ` Please also rate the ${params.totalSamples - params.calibratedCount} remaining sample buyer account${params.totalSamples - params.calibratedCount === 1 ? "" : "s"} in Step 2.`
      : "";

  if (params.status === "draft") {
    return `Hi ${name} team — here is your private Marvoz.ai campaign onboarding link (${link}). It takes ~6-8 minutes (you can click Auto-fill from Website on Step 1) and lets us lock your ICP, exclusions, and handoff rules before outreach.${calibrationNote}`;
  }

  const remainingText =
    listToMention.length > 0
      ? `Remaining to finish: ${listToMention.join(", ")}.`
      : "Only the final Commercial Sign-off step remains.";

  return `Hi ${name} team — quick nudge on your Marvoz.ai campaign brief (${params.completedStepsCount}/${onboardingSteps.length} sections completed). ${remainingText}${calibrationNote} Resume any time with your saved draft: ${link}`;
}
