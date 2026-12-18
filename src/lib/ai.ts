import type {
  AdminPlaybook,
  AiScoringResult,
  BuyingCommitteeReadiness,
  CategoryKey,
  CategoryScore,
  CompanyProfile,
  DigitalAgeResult,
  DigitalFootprintResult,
  Grade,
  GtmDimensionScore,
  GtmMotionReadiness,
  IcpProfile,
  LockedFixTeaser,
  PipelineLeakModel,
  PositioningAudit,
  ResolvedTarget,
  RoadmapItem,
  SecurityResult,
  SocialFootprintResult,
  WebsiteInfoResult,
  WebResearchResult,
} from "./types";

export const CATEGORY_WEIGHTS: Record<
  CategoryKey,
  { label: string; weight: number }
> = {
  websiteInfo: { label: "Company Fit, Positioning & Funnel", weight: 30 },
  security: { label: "Security & Email Deliverability", weight: 20 },
  digitalFootprint: { label: "Digital Footprint & MarTech", weight: 25 },
  socialFootprint: { label: "Social Footprint", weight: 15 },
  digitalAge: { label: "Digital Age & Maturity", weight: 10 },
};

export function scoreToGrade(score: number): Grade {
  if (score >= 93) return "A+";
  if (score >= 86) return "A";
  if (score >= 80) return "B+";
  if (score >= 73) return "B";
  if (score >= 66) return "C+";
  if (score >= 58) return "C";
  if (score >= 45) return "D";
  return "F";
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export interface AnalyzerBundle {
  websiteInfo: WebsiteInfoResult;
  security: SecurityResult;
  digitalFootprint: DigitalFootprintResult;
  socialFootprint: SocialFootprintResult;
  digitalAge: DigitalAgeResult;
  webResearch?: WebResearchResult;
}

interface IndustryRule {
  industry: string;
  niche: string;
  isSaas: boolean;
  keywords: RegExp;
  businessModel: string;
  salesMotion: string;
  icp: IcpProfile;
}

const INDUSTRY_RULES: IndustryRule[] = [
  {
    industry: "Embedded Systems & Hardware Engineering",
    niche: "Embedded Hardware, Firmware & PCB Design House",
    isSaas: false,
    keywords:
      /\b(embedded|firmware|pcb|stm32|esp32|nrf52|nrf53|mcu|mpu|fpga|microcontroller|hardware development|hardware design|embedded linux|iot hardware|schematic|prototyping|electronics design|design house|power supply|usb to uart|modem|gps board|hmi display)\b/i,
    businessModel: "B2B Engineering Services (NRE) & Hardware Modules",
    salesMotion: "Technical Scoping & Engineering Contract / RFQ",
    icp: {
      targetIndustries: [
        "IoT & Connected Devices",
        "Industrial Automation",
        "Automotive & EV",
        "MedTech & Wearables",
      ],
      companySize: "Startups to Mid-Market OEMs (10–1,000 employees)",
      decisionMakers: [
        "VP of Hardware Engineering",
        "CTO",
        "Head of R&D",
        "Product Engineering Director",
      ],
      buyingTriggers: [
        "New hardware product launch",
        "Board respin / chip shortage",
        "Firmware or certification bottleneck",
        "Pilot-to-production scaling",
      ],
      painPointsSolved: [
        "Long hardware R&D cycles",
        "PCB/firmware integration risk",
        "Lack of in-house embedded specialists",
      ],
      dealMotion:
        "Architecture review → NRE scope / Prototype contract (30–120 days)",
    },
  },
  {
    industry: "Manufacturing & Industrial",
    niche: "Industrial Supply / Precision Engineering",
    isSaas: false,
    keywords:
      /\b(manufactur|machining|cnc|industrial|factory|iso\s*9001|oem|tooling|fabrication|assembly|raw material|equipment|automation hardware)\b/i,
    businessModel: "B2B Manufacturing / RFQ & Contract Supply",
    salesMotion: "Consultative RFQ & Field Sales",
    icp: {
      targetIndustries: [
        "OEMs",
        "Automotive & Aerospace",
        "Industrial Distributors",
        "Construction & Infrastructure",
      ],
      companySize: "Mid-Market to Enterprise (100–5,000+ employees)",
      decisionMakers: [
        "VP of Operations",
        "Procurement Director",
        "Plant Manager",
        "Supply Chain Lead",
      ],
      buyingTriggers: [
        "Supplier consolidation",
        "Quality/ISO compliance audit",
        "Lead-time bottlenecks",
        "New facility launch",
      ],
      painPointsSolved: [
        "Inconsistent supplier quality",
        "Long procurement lead times",
        "Defect rates & compliance risk",
      ],
      dealMotion: "Multi-stakeholder RFQ / Technical spec review (60–180 days)",
    },
  },
  {
    industry: "Logistics & Supply Chain",
    niche: "Freight, Warehousing & Fulfillment",
    isSaas: false,
    keywords:
      /\b(logistics|freight|supply chain|warehouse|fulfillment|shipping|cargo|3pl|fleet|customs|trucking|distribution)\b/i,
    businessModel: "B2B Service & Contract Logistics",
    salesMotion: "Consultative Quote & Account-Based Sales",
    icp: {
      targetIndustries: [
        "E-Commerce & Retail Brands",
        "Wholesale Distributors",
        "Manufacturing",
        "CPG",
      ],
      companySize: "Mid-Market (50–2,000 employees)",
      decisionMakers: [
        "VP of Supply Chain",
        "Logistics Director",
        "COO",
        "Head of Fulfillment",
      ],
      buyingTriggers: [
        "Peak-season capacity crunch",
        "Rising freight costs",
        "Regional expansion",
        "SLA failures",
      ],
      painPointsSolved: [
        "Unpredictable transit times",
        "Poor shipment visibility",
        "High fulfillment & freight spend",
      ],
      dealMotion: "RFP / Lane-rate proposal & pilot (30–90 days)",
    },
  },
  {
    industry: "Construction & Real Estate",
    niche: "Commercial Construction / Property Services",
    isSaas: false,
    keywords:
      /\b(construction|contractor|commercial real estate|architecture|engineering firm|civil|epc|building|hvac|facility management)\b/i,
    businessModel: "Project-Based B2B Contracting",
    salesMotion: "Bid / Proposal & Relationship Sales",
    icp: {
      targetIndustries: [
        "Commercial Developers",
        "Corporate Real Estate",
        "Municipalities",
        "Healthcare Facilities",
      ],
      companySize: "Mid-Market to Enterprise (50–5,000+ employees)",
      decisionMakers: [
        "VP of Facilities",
        "Real Estate Director",
        "Project Executive",
        "CFO",
      ],
      buyingTriggers: [
        "New site build-out",
        "Renovation budget approval",
        "Safety/compliance mandate",
      ],
      painPointsSolved: [
        "Budget overruns",
        "Project timeline delays",
        "Safety & regulatory liability",
      ],
      dealMotion: "RFP / Site walkthrough & phased bid (60–180 days)",
    },
  },
  {
    industry: "Healthcare & Life Sciences",
    niche: "Clinical, MedTech & B2B Health Services",
    isSaas: false,
    keywords:
      /\b(healthcare|clinical|hospital|medical|biotech|pharma|hipaa|patient|diagnostics|life sciences|medtech)\b/i,
    businessModel: "B2B Healthcare / Enterprise Solutions",
    salesMotion: "Enterprise Compliance-Led Sales",
    icp: {
      targetIndustries: [
        "Hospital Systems",
        "Specialty Clinics",
        "Pharma & Biotech",
        "Health Insurers",
      ],
      companySize: "Mid-Market to Enterprise (100–10,000+ employees)",
      decisionMakers: [
        "Chief Medical Officer",
        "VP of Clinical Ops",
        "Compliance Officer",
        "Healthcare IT Director",
      ],
      buyingTriggers: [
        "HIPAA/compliance audit",
        "Patient throughput pressure",
        "EHR modernization",
      ],
      painPointsSolved: [
        "Regulatory exposure",
        "Operational bottlenecks",
        "Fragmented clinical workflows",
      ],
      dealMotion: "Committee review + Security/HIPAA sign-off (90–240 days)",
    },
  },
  {
    industry: "Financial & Legal Services",
    niche: "B2B Advisory, Accounting, Insurance & FinTech",
    isSaas: false,
    keywords:
      /\b(accounting|tax|audit|advisory|wealth|insurance|underwriting|law firm|legal|compliance|treasury|lending|fintech|payments|payroll)\b/i,
    businessModel: "B2B Advisory / Regulated Financial Services",
    salesMotion: "Trust-Led Consultative Sales",
    icp: {
      targetIndustries: [
        "High-Growth Startups",
        "Mid-Market Enterprises",
        "Private Equity Portfolios",
        "CFO Offices",
      ],
      companySize: "SMB to Enterprise (20–5,000+ employees)",
      decisionMakers: [
        "CFO",
        "General Counsel",
        "VP of Finance",
        "Controller",
        "Founder/CEO",
      ],
      buyingTriggers: [
        "Fundraising or M&A event",
        "Annual audit deadline",
        "Regulatory expansion",
        "Risk review",
      ],
      painPointsSolved: [
        "Audit & compliance exposure",
        "Manual financial reporting",
        "Cash-flow blind spots",
      ],
      dealMotion: "Executive consultation & proposal (30–120 days)",
    },
  },
  {
    industry: "Consulting & B2B Agency",
    niche: "Strategy, Marketing, Design & Implementation Services",
    isSaas: false,
    keywords:
      /\b(agency|consulting|consultancy|advisory|implementation|managed services|staffing|recruiting|outsourcing|bpo|studio|partners)\b/i,
    businessModel: "B2B Retainer & Project Services",
    salesMotion: "Inbound Authority & Outbound Relationship Sales",
    icp: {
      targetIndustries: [
        "B2B SaaS",
        "Mid-Market Enterprises",
        "E-Commerce",
        "Professional Services",
      ],
      companySize: "SMB to Mid-Market (15–1,000 employees)",
      decisionMakers: [
        "CMO",
        "VP of Growth",
        "VP of Sales",
        "COO",
        "Founder/CEO",
      ],
      buyingTriggers: [
        "Missed pipeline targets",
        "New product launch",
        "Leadership change",
        "Capacity gap",
      ],
      painPointsSolved: [
        "Stalled growth or lead quality",
        "Lack of specialist bandwidth",
        "Slow execution",
      ],
      dealMotion: "Discovery call → Custom proposal / Retainer (14–60 days)",
    },
  },
  {
    industry: "B2B SaaS & Software",
    niche: "Cloud Software / Digital Platform",
    isSaas: true,
    keywords:
      /\b(saas|cloud platform|subscription|dashboard|crm|erp|workflow automation|web app|developer api|rest api|sdk|free trial|analytics platform|software platform)\b/i,
    businessModel: "Subscription SaaS / Product-Led or Sales-Led",
    salesMotion: "Demo / Free Trial + Account Executive",
    icp: {
      targetIndustries: [
        "Technology & SaaS",
        "Mid-Market Digital Teams",
        "Enterprise Operations",
      ],
      companySize: "SMB to Enterprise (25–5,000+ employees)",
      decisionMakers: [
        "VP of Engineering",
        "Head of Product",
        "VP of Operations",
        "CTO",
        "RevOps Lead",
      ],
      buyingTriggers: [
        "Tool sprawl",
        "Manual spreadsheet bottlenecks",
        "Scaling headcount",
        "Security questionnaire",
      ],
      painPointsSolved: [
        "Disconnected workflows",
        "Slow team execution",
        "Lack of real-time visibility",
      ],
      dealMotion:
        "Self-serve trial or Demo → Pilot → Annual contract (14–90 days)",
    },
  },
];

const DEFAULT_RULE: IndustryRule = {
  industry: "B2B Services & Solutions",
  niche: "General Commercial B2B",
  isSaas: false,
  keywords: /.*/,
  businessModel: "B2B Commercial Sales",
  salesMotion: "Consultative Inbound & Outbound Sales",
  icp: {
    targetIndustries: [
      "Mid-Market Enterprises",
      "Growing B2B Teams",
      "Regional Commercial Operators",
    ],
    companySize: "SMB to Mid-Market (20–1,000 employees)",
    decisionMakers: [
      "Founder / CEO",
      "COO",
      "VP of Operations",
      "Department Director",
    ],
    buyingTriggers: [
      "Operational scaling",
      "Cost optimization",
      "Vendor replacement",
    ],
    painPointsSolved: [
      "Process inefficiency",
      "Inconsistent delivery",
      "Hidden operational costs",
    ],
    dealMotion: "Discovery call → Proposal / Contract (30–90 days)",
  },
};

export function classifyCompanyAndIcp(
  target: ResolvedTarget,
  info: WebsiteInfoResult,
): { companyProfile: CompanyProfile; icpProfile: IcpProfile; isSaas: boolean } {
  const corpus =
    `${info.title} ${info.metaDescription} ${info.h1.join(" ")} ${info.h2.slice(0, 6).join(" ")} ${info.heroText} ${info.aboutPageText}`.slice(
      0,
      4000,
    );

  let bestRule = DEFAULT_RULE;
  let bestScore = 0;

  for (const rule of INDUSTRY_RULES) {
    const matches = corpus.match(new RegExp(rule.keywords.source, "gi"));
    const count = matches ? matches.length : 0;
    const weighted = rule.isSaas ? count : count * 1.25;
    if (weighted > bestScore && count > 0) {
      bestScore = weighted;
      bestRule = rule;
    }
  }

  const coreOfferings = info.h2
    .filter((h) => h.length >= 6 && h.length <= 65)
    .slice(0, 4);

  const whatTheyDo =
    info.metaDescription ||
    info.h1[0] ||
    info.title ||
    `${target.companyName} operates in ${bestRule.industry} delivering B2B solutions.`;

  return {
    isSaas: bestRule.isSaas,
    companyProfile: {
      industry: bestRule.industry,
      niche: bestRule.niche,
      whatTheyDo: whatTheyDo.slice(0, 260),
      businessModel: bestRule.businessModel,
      salesMotion: bestRule.salesMotion,
      coreOfferings:
        coreOfferings.length > 0 ? coreOfferings : [bestRule.niche],
    },
    icpProfile: bestRule.icp,
  };
}

export function scoringSignals(
  info: WebsiteInfoResult,
  soc: SocialFootprintResult,
  isSaas: boolean,
) {
  const hasHighIntentCta =
    info.funnel.hasDemoCta ||
    info.funnel.hasContactCta ||
    (isSaas && info.funnel.hasTrialCta) ||
    (info.funnel.interactiveDemoTools?.length || 0) > 0;
  const highFormFriction =
    info.funnel.maxFormFields > 6 &&
    info.funnel.bookingTools.length === 0 &&
    (info.funnel.interactiveDemoTools?.length || 0) === 0;
  const verifiedExternal = soc.profiles.some(
    (p) => p.platform === "LinkedIn" && p.external && p.status === "verified",
  );
  const linkedIn = soc.linkedInOnSite ?? soc.hasLinkedIn;
  const linkedCount = soc.linkedCount ?? soc.detectedCount;
  const onSite = soc.profiles.filter(
    (p) =>
      !p.external &&
      p.status !== "unknown" &&
      p.status !== "missing" &&
      p.status !== "discovered",
  );
  const handles = onSite
    .map((p) => p.handle.toLowerCase().replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);
  const consistency =
    soc.linkedCount === undefined
      ? soc.handleConsistency
      : handles.length < 2
        ? "insufficient_data"
        : new Set(handles).size === 1
          ? "consistent"
          : "mixed";
  const brokenLinks = info.internalLinkSample.filter(
    (l) => !l.ok && l.status !== null && l.status !== 403 && l.status !== 429,
  ).length;
  return {
    hasHighIntentCta,
    highFormFriction,
    linkedIn,
    verifiedExternal,
    linkedCount,
    consistency,
    brokenLinks,
  };
}
export function businessFit(info: WebsiteInfoResult, industry: string) {
  const corpus = [
    info.title,
    info.metaDescription,
    info.heroText,
    info.aboutPageText,
    info.bodyTextSample,
  ].join(" ");
  const matched = [
    /\b(b2b|enterprise|procurement|wholesale|oem)\b/i.test(corpus) &&
      "Business purchasing language",
    /\b(businesses|companies|industrial|teams|organizations|manufacturing|suppliers)\b/i.test(
      corpus,
    ) && "Organizational audience",
    info.trust.hasCaseStudies && "Customer stories",
    info.funnel.hasDemoCta && "Demo or sales conversation",
    /talk to sales|request a quote|rfq/i.test(
      info.funnel.primaryCtas.join(" "),
    ) && "Sales or quotation request",
    industry !== DEFAULT_RULE.industry && "Recognized industry",
  ].filter(Boolean);
  const signals = matched.length;
  const consumer = /shopping cart|add to cart|free shipping|buy now/i.test(
    corpus,
  );
  const b2bConfidence = info.reachable
    ? Math.max(0, Math.min(95, signals * 18 - (consumer ? 25 : 0)))
    : 0;
  return { matched, signals, consumer, b2bConfidence };
}
export function buildDeterministicScoring(
  target: ResolvedTarget,
  data: AnalyzerBundle,
  profile?: ReturnType<typeof classifyCompanyAndIcp>,
): AiScoringResult {
  const {
    websiteInfo: info,
    security: sec,
    digitalFootprint: fp,
    socialFootprint: soc,
    digitalAge: age,
  } = data;
  const { companyProfile, icpProfile, isSaas } =
    profile || classifyCompanyAndIcp(target, info);

  const {
    hasHighIntentCta,
    highFormFriction,
    linkedIn,
    verifiedExternal,
    linkedCount,
    consistency,
    brokenLinks,
  } = scoringSignals(info, soc, isSaas);
  // --- 1. Company Intelligence, Industry Fit & GTM Funnel (30%) ---
  let infoScore = 0;
  const infoStrengths: string[] = [];
  const infoIssues: string[] = [];
  if (info.reachable) {
    infoScore += 18;
    if (info.title && info.title.length >= 10) {
      infoScore += 10;
      infoStrengths.push(
        "Clear HTML title tag configured for search and brand clarity.",
      );
    } else infoIssues.push("Missing or overly short page <title>.");
    if (info.metaDescription && info.metaDescription.length >= 40) {
      infoScore += 10;
      infoStrengths.push(
        "Descriptive meta summary present for buyer discovery.",
      );
    } else
      infoIssues.push("Meta description is missing or too brief (<40 chars).");
    if (info.h1.length === 1) infoScore += 8;
    else
      infoIssues.push(
        info.h1.length === 0
          ? "No primary <h1> headline found."
          : `Multiple <h1> tags (${info.h1.length}) dilute messaging hierarchy.`,
      );
    if (info.canonical && info.ogTitle) infoScore += 8;
    else
      infoIssues.push(
        "Incomplete canonical or Open Graph metadata for LinkedIn/B2B shares.",
      );

    // Industry-adapted conversion scoring!
    if (hasHighIntentCta) {
      infoScore += 16;
      infoStrengths.push(
        isSaas
          ? "High-intent buyer CTA detected."
          : `Industry-appropriate inquiry CTA detected for ${companyProfile.industry}.`,
      );
    } else {
      infoIssues.push(
        isSaas
          ? "No clear Demo or Free Trial CTA detected on homepage."
          : `No clear Consultation / Quote / Contact CTA found for ${companyProfile.industry} buyers.`,
      );
    }

    if (isSaas) {
      if (info.funnel.hasPublicPricing) {
        infoScore += 7;
        infoStrengths.push("Transparent public pricing detected.");
      }
    } else {
      if (info.aboutPageText.length >= 120 || info.funnel.hasContactCta) {
        infoScore += 7;
        infoStrengths.push(
          "Clear company capabilities / inquiry pathway present for consultative buyers.",
        );
      }
    }

    if (
      info.funnel.bookingTools.length > 0 ||
      (info.funnel.interactiveDemoTools?.length || 0) > 0
    ) {
      infoScore += 6;
      const instantTools = [
        ...info.funnel.bookingTools,
        ...(info.funnel.interactiveDemoTools || []),
      ];
      infoStrengths.push(
        `Instant buyer routing / interactive tour detected: ${instantTools.join(", ")}.`,
      );
    }
    if (info.funnel.embeddedFormTools?.length) {
      infoStrengths.push(
        `Embedded lead-capture form stack: ${info.funnel.embeddedFormTools.join(", ")}.`,
      );
    }
    if (highFormFriction) {
      infoScore -= 4;
      infoIssues.push(
        `High inbound form friction (${info.funnel.maxFormFields} fields without instant calendar routing).`,
      );
    }

    if (
      info.trust.hasCaseStudies ||
      info.trust.hasCustomerLogos ||
      info.trust.hasTestimonials
    ) {
      infoScore += 9;
      infoStrengths.push(
        "B2B buyer proof detected (logos, case studies, or testimonials).",
      );
    } else {
      infoIssues.push(
        "Limited visible proof signals (case studies, logos, or testimonials).",
      );
    }

    if (info.trust.complianceMarkers.length > 0 || info.trust.hasTrustCenter) {
      infoScore += 8;
      infoStrengths.push(
        `Compliance & trust markers present: ${[...info.trust.complianceMarkers, info.trust.hasTrustCenter ? "Trust Center" : ""].filter(Boolean).join(", ")}.`,
      );
    } else {
      infoIssues.push(
        "No compliance, certification, or security trust signal detected.",
      );
    }

    if (brokenLinks > 0) {
      infoScore -= Math.min(10, brokenLinks * 3);
      infoIssues.push(
        `${brokenLinks} sampled internal link(s) returned errors.`,
      );
    }
  } else {
    infoIssues.push(
      info.error ||
        "Homepage HTML could not be fetched (possible WAF/bot block or downtime).",
    );
    infoScore = 0;
  }
  infoScore = clamp(infoScore);

  // --- 2. Security & Email Deliverability (20%) ---
  let secScore = 0;
  const secStrengths: string[] = [];
  const secIssues: string[] = [];
  if (sec.isHttps) {
    secScore += 20;
    secStrengths.push("HTTPS is enabled.");
  } else secIssues.push("Site does not serve over HTTPS.");

  if (sec.redirectsToHttps) secScore += 8;
  else secIssues.push("HTTP requests do not cleanly redirect to HTTPS.");

  if (sec.tls.valid) {
    secScore += 14;
    secStrengths.push(
      `Valid TLS certificate (${sec.tls.issuer}, ${sec.tls.daysRemaining ?? "?"} days left).`,
    );
  } else
    secIssues.push(
      `TLS certificate issue: ${sec.tls.error || "invalid or expiring"}.`,
    );

  const presentHeaders = sec.headers.filter((h) => h.present);
  secScore += Math.round(
    (presentHeaders.length / Math.max(1, sec.headers.length)) * 28,
  );
  const missingHighHeaders = sec.headers.filter(
    (h) => !h.present && h.severity === "high",
  );
  if (
    sec.headers.some((h) => h.severity === "high") &&
    missingHighHeaders.length === 0
  ) {
    secStrengths.push(
      "Core high-severity security headers (HSTS & CSP) are configured.",
    );
  } else if (missingHighHeaders.length) {
    secIssues.push(
      `Missing critical HTTP security header(s): ${missingHighHeaders.length}.`,
    );
  }

  const dnsUnknown = sec.emailDeliverability.dnsUnknown || [];
  if (sec.emailDeliverability.mxRecords.length > 0) {
    secScore += 8;
    secStrengths.push(
      `Email MX configured (${sec.emailDeliverability.mxProvider}).`,
    );
  } else if (!dnsUnknown.includes("MX"))
    secIssues.push("No MX records found on root domain.");

  if ((sec.emailDeliverability.spfEstimate || 0) > 10)
    secIssues.push(
      "Nested SPF evaluation could exceed 10 DNS terms. Check actual senders.",
    );
  const spfStrict = sec.emailDeliverability.spfStrictness;
  const spfLookups = sec.emailDeliverability.spfLookupCount ?? 0;
  if (sec.emailDeliverability.hasSpf) {
    if (spfStrict === "invalid" || spfLookups > 10) {
      secScore += 2;
      secIssues.push(
        `Review SPF records and DNS evaluation limits (${spfLookups} top-level terms).`,
      );
    } else if (spfStrict === "permissive" || spfStrict === "neutral") {
      secScore += 3;
      secIssues.push(
        `Weak SPF qualifier (${spfStrict}) leaves domain open to spoofing.`,
      );
    } else {
      secScore += 7;
      secStrengths.push(
        `SPF record observed (${spfLookups ? `${spfLookups}/10 lookups, ` : ""}${spfStrict === "strict" ? "-all" : "~all"}).`,
      );
    }
  } else if (!dnsUnknown.includes("SPF"))
    secIssues.push("Missing SPF record — hurts outbound B2B deliverability.");

  if (
    sec.emailDeliverability.dmarcPolicy === "reject" ||
    sec.emailDeliverability.dmarcPolicy === "quarantine"
  ) {
    secScore += 10;
    secStrengths.push(
      `Enforced DMARC policy (p=${sec.emailDeliverability.dmarcPolicy}${sec.emailDeliverability.dmarcHasReporting ? ", rua reporting active" : ""}).`,
    );
    if (sec.emailDeliverability.dmarcHasReporting === false) {
      secIssues.push(
        "DMARC lacks aggregate reporting (rua=) to monitor spoofed outbound mail.",
      );
    }
  } else if (sec.emailDeliverability.hasDmarc) {
    secScore += 5;
    secIssues.push(
      "DMARC is monitoring-only (p=none) — spoofing risk remains.",
    );
  } else {
    if (!dnsUnknown.includes("DMARC"))
      secIssues.push(
        "Missing DMARC record — outbound deliverability and spoofing exposure.",
      );
  }

  if (sec.emailDeliverability.dkimSelectorsFound.length > 0) {
    secScore += 5;
    secStrengths.push(
      `DKIM selector(s) verified: ${sec.emailDeliverability.dkimSelectorsFound.join(", ")}.`,
    );
  } else if (!dnsUnknown.includes("DKIM"))
    secIssues.push("No common DKIM selector detected.");

  if (sec.emailDeliverability.hasMtaSts || sec.emailDeliverability.hasBimi) {
    const extras = [
      sec.emailDeliverability.hasMtaSts && "MTA-STS",
      sec.emailDeliverability.hasBimi && "BIMI brand logo",
    ].filter(Boolean);
    secStrengths.push(
      `Advanced outbound email trust active: ${extras.join(" & ")}.`,
    );
  }
  secScore = clamp(secScore);

  // --- 3. Digital Footprint & MarTech (25%) ---
  let fpScore = 0;
  const fpStrengths: string[] = [];
  const fpIssues: string[] = [];
  if (fp.hasRobotsTxt) {
    fpScore += 12;
    fpStrengths.push("robots.txt is present.");
  } else fpIssues.push("Missing robots.txt.");

  if (fp.hasSitemapXml) {
    fpScore += 12;
    fpStrengths.push("sitemap.xml is accessible.");
  } else fpIssues.push("Missing sitemap.xml.");

  if (fp.hasLlmsTxt) {
    fpScore += 12;
    fpStrengths.push("A public llms.txt file was detected.");
  } else fpIssues.push("No /llms.txt file detected.");

  const blockedAi = fp.aiCrawlers.filter((c) => !c.allowed);
  if (fp.aiCrawlers.length && blockedAi.length === 0) {
    fpScore += 10;
    fpStrengths.push(
      "AI crawlers (GPTBot, ClaudeBot, PerplexityBot) are permitted.",
    );
  } else if (blockedAi.length) {
    fpScore += 3;
    fpIssues.push(
      `AI crawler(s) blocked in robots.txt: ${blockedAi.map((b) => b.bot).join(", ")}.`,
    );
  }

  if (fp.jsonLdTypes.length > 0) {
    fpScore += 14;
    fpStrengths.push(
      `Structured data (JSON-LD) found: ${fp.jsonLdTypes.slice(0, 4).join(", ")}.`,
    );
  } else fpIssues.push("No JSON-LD structured data detected.");

  if (fp.martech.analytics.length > 0) {
    fpScore += 14;
    fpStrengths.push(
      `Analytics stack detected: ${fp.martech.analytics.join(", ")}.`,
    );
  } else fpIssues.push("No analytics tracking detected.");

  if (fp.martech.crmAndMap.length > 0) {
    fpScore += 10;
    fpStrengths.push(`CRM/MAP detected: ${fp.martech.crmAndMap.join(", ")}.`);
  }
  if (
    fp.martech.adPixels.length > 0 ||
    (fp.martech.abmAndIntent?.length || 0) > 0
  ) {
    fpScore += 8;
    if (fp.martech.adPixels.length > 0) {
      fpStrengths.push(
        `Paid acquisition pixel(s): ${fp.martech.adPixels.join(", ")}.`,
      );
    }
    if (fp.martech.abmAndIntent?.length) {
      fpStrengths.push(
        `ABM / visitor deanonymization active: ${fp.martech.abmAndIntent.join(", ")}.`,
      );
    }
  } else {
    fpIssues.push(
      "No B2B retargeting or ABM visitor deanonymization pixel detected.",
    );
  }
  if (fp.martech.consentAndCompliance?.length) {
    fpStrengths.push(
      `Enterprise privacy consent stack: ${fp.martech.consentAndCompliance.join(", ")}.`,
    );
  }

  const activeSubs = fp.subdomains.filter((s) => s.resolves);
  if (activeSubs.length >= 2) {
    fpScore += 8;
    fpStrengths.push(
      `Active GTM subdomains: ${activeSubs.map((s) => s.subdomain).join(", ")}.`,
    );
  } else if (activeSubs.length === 1) fpScore += 4;

  if (fp.contentVelocity?.status === "Active (<30d)") {
    fpScore += 4;
    fpStrengths.push("Active content velocity (updated within 30 days).");
  } else if (
    fp.contentVelocity?.status === "Stale (90-180d)" ||
    fp.contentVelocity?.status === "Dormant (180d+)"
  ) {
    fpIssues.push(
      `Content appears ${fp.contentVelocity.status.toLowerCase()} (last sitemap/RSS update: ${fp.contentVelocity.latestUpdateDate}).`,
    );
  }
  if ((fp.ctSubdomains?.length || 0) >= 3) {
    fpStrengths.push(
      `${fp.ctSubdomains!.length} SSL-verified subdomains discovered via Certificate Transparency.`,
    );
  }
  fpScore = clamp(fpScore);

  // --- 4. Social Footprint (15%) ---
  let socScore = 0;
  const socStrengths: string[] = [];
  const socIssues: string[] = [];
  if (linkedIn || verifiedExternal) {
    socScore += 45;
    socStrengths.push(
      verifiedExternal
        ? "LinkedIn profile verified by company website domain."
        : "LinkedIn company profile linked on the website.",
    );
    if (verifiedExternal)
      socIssues.push(
        "The verified LinkedIn page was not linked from the sampled website pages.",
      );
  }
  socScore += Math.min(40, linkedCount * 10);
  if (linkedCount >= 3) {
    socStrengths.push(`${linkedCount} official social channels linked.`);
  }
  if (consistency === "consistent") {
    socScore += 15;
    socStrengths.push("Consistent brand handle across linked social profiles.");
  } else if (consistency === "mixed") {
    socScore += 5;
    socIssues.push("Inconsistent handles across linked social channels.");
  }
  if (soc.linkedInSnippet?.followers) {
    socStrengths.push(
      `LinkedIn audience footprint: ${soc.linkedInSnippet.followers}.`,
    );
  }
  if (soc.githubOrg?.blogDomainVerified) {
    socStrengths.push(
      `GitHub organization verified (${soc.githubOrg.publicRepos} public repos).`,
    );
  }
  if (soc.founderLedSignal?.detected) {
    socStrengths.push(
      `Executive / founder visibility detected${soc.founderLedSignal.leaderName ? ` (${soc.founderLedSignal.leaderName})` : ""}.`,
    );
  }
  if (soc.reviewDirectories?.length) {
    socStrengths.push(
      `Third-party B2B directory presence: ${soc.reviewDirectories.map((d) => d.platform).join(", ")}.`,
    );
  }
  // Exclude the 45 profile points from the denominator when identity is unknown.
  const socialUnknown = !linkedIn && !verifiedExternal;
  socScore = clamp(socialUnknown ? (socScore * 100) / 55 : socScore);

  // --- 5. Digital Age & Maturity (10%) ---
  let ageScore = 50;
  const ageStrengths: string[] = [];
  const ageIssues: string[] = [];
  const bestAge = age.domainAgeYears ?? age.archiveAgeYears;
  if (bestAge !== null) {
    if (bestAge >= 10) {
      ageScore = 96;
      ageStrengths.push(`Veteran digital footprint (${bestAge} years).`);
    } else if (bestAge >= 5) {
      ageScore = 84;
      ageStrengths.push(`Established domain age (${bestAge} years).`);
    } else if (bestAge >= 2) {
      ageScore = 68;
      ageStrengths.push(`Growth-stage domain maturity (${bestAge} years).`);
    } else {
      ageScore = 48;
      ageIssues.push(
        `Young domain (${bestAge} years) — lower historical authority.`,
      );
    }
  } else {
    ageIssues.push("Could not verify domain age via RDAP or Wayback Machine.");
  }
  if (age.registrar) ageStrengths.push(`Registrar: ${age.registrar}.`);
  if (age.earliestArchiveDate)
    ageStrengths.push(`Earliest Wayback snapshot: ${age.earliestArchiveDate}.`);
  ageScore = clamp(ageScore);

  const categories: Record<CategoryKey, CategoryScore> = {
    websiteInfo: {
      key: "websiteInfo",
      ...CATEGORY_WEIGHTS.websiteInfo,
      score: infoScore,
      grade: scoreToGrade(infoScore),
      summary: info.reachable
        ? `Evaluated for ${companyProfile.industry}. ${info.funnel.primaryCtas.length} CTAs, ${info.keyPages.filter((p) => p.exists).length} key pages detected.`
        : "Homepage was unreachable or blocked automated inspection.",
      strengths: infoStrengths,
      issues: infoIssues,
    },
    security: {
      key: "security",
      ...CATEGORY_WEIGHTS.security,
      score: secScore,
      grade: scoreToGrade(secScore),
      summary: dnsUnknown.length
        ? "DNS checks incomplete. Email readiness unscored."
        : `${presentHeaders.length}/${sec.headers.length} security headers active. DMARC policy: ${sec.emailDeliverability.dmarcPolicy}.`,
      strengths: secStrengths,
      issues: secIssues,
    },
    digitalFootprint: {
      key: "digitalFootprint",
      ...CATEGORY_WEIGHTS.digitalFootprint,
      score: fpScore,
      grade: scoreToGrade(fpScore),
      summary: `${fp.martech.analytics.length + fp.martech.crmAndMap.length + fp.martech.adPixels.length} MarTech tools fingerprinted. llms.txt: ${fp.hasLlmsTxt ? "Yes" : "No"}.`,
      strengths: fpStrengths,
      issues: fpIssues,
    },
    socialFootprint: {
      key: "socialFootprint",
      ...CATEGORY_WEIGHTS.socialFootprint,
      score: socScore,
      grade: scoreToGrade(socScore),
      summary: `${linkedCount} social channel${linkedCount === 1 ? "" : "s"} linked on sampled pages. LinkedIn profile ${linkedIn ? "linked on site" : verifiedExternal ? "verified by domain" : "unknown"}.`,
      strengths: socStrengths,
      issues: socIssues,
    },
    digitalAge: {
      key: "digitalAge",
      ...CATEGORY_WEIGHTS.digitalAge,
      score: ageScore,
      grade: scoreToGrade(ageScore),
      summary: `Maturity tier: ${age.maturityTier}${bestAge !== null ? ` (~${bestAge} yrs)` : ""}.`,
      strengths: ageStrengths,
      issues: ageIssues,
    },
  };

  if (dnsUnknown.length) categories.security.weight = 0;
  if (bestAge === null) categories.digitalAge.weight = 0;
  if (socialUnknown)
    categories.socialFootprint.weight = linkedCount
      ? categories.socialFootprint.weight * 0.55
      : 0;
  const totalWeight = Object.values(categories).reduce(
    (sum, c) => sum + c.weight,
    0,
  );
  for (const c of Object.values(categories))
    c.weight = (c.weight * 100) / totalWeight;
  const overallScore = clamp(
    Object.values(categories).reduce(
      (acc, cat) => acc + cat.score * (cat.weight / 100),
      0,
    ),
  );
  const { signals, consumer, b2bConfidence } = businessFit(
    info,
    companyProfile.industry,
  );
  const isB2B = b2bConfidence >= 35;

  // Jargon check for diagnosis only (no rewrites exposed!)
  const jargonList = [
    "synergy",
    "revolutionary",
    "world-class",
    "next-generation",
    "cutting-edge",
    "empower",
    "unlock",
    "seamless",
    "holistic",
  ];
  const heroLower = `${info.h1.join(" ")} ${info.heroText}`.toLowerCase();
  const jargonFlags = jargonList.filter((w) => heroLower.includes(w));

  const positioningAudit: PositioningAudit = {
    fiveSecondVerdict:
      info.h1.length > 0 &&
      info.h1[0].split(" ").length >= 4 &&
      jargonFlags.length <= 1
        ? "Clear"
        : info.h1.length > 0
          ? "Somewhat Clear"
          : "Unclear",
    whatTheySell: companyProfile.whatTheyDo,
    inferredIcp: `${icpProfile.decisionMakers.slice(0, 2).join(" & ")} at ${icpProfile.companySize}`,
    differentiationNote:
      jargonFlags.length > 0
        ? `Messaging relies on generic buzzwords (${jargonFlags.join(", ")}) that weaken differentiation for ${companyProfile.industry} buyers.`
        : `Messaging aligns with ${companyProfile.industry} terminology. Compare it with how buyers describe their needs.`,
    jargonFlags,
  };

  // Build locked fix teasers ONLY — NO instructions, NO code, NO DNS snippets, NO rewrites
  const lockedFixTeasers: LockedFixTeaser[] = [];

  if (
    !dnsUnknown.includes("DMARC") &&
    (!sec.emailDeliverability.hasDmarc ||
      sec.emailDeliverability.dmarcPolicy === "none")
  ) {
    lockedFixTeasers.push({
      phase: "Week 1",
      title: "Outbound Email Authentication Gap",
      category: "Security & Deliverability",
      impact: "High",
    });
  }
  if (missingHighHeaders.length > 0) {
    lockedFixTeasers.push({
      phase: "Week 1",
      title: "Enterprise Security Header Hardening",
      category: "Security",
      impact: "High",
    });
  }
  if (verifiedExternal) {
    lockedFixTeasers.push({
      phase: "Week 1",
      title: "Add a Website Link to the Verified LinkedIn Page",
      category: "Social Footprint",
      impact: "High",
    });
  }
  if (!fp.hasLlmsTxt) {
    lockedFixTeasers.push({
      phase: "Week 1",
      title: "Missing public site summary",
      category: "Digital Footprint",
      impact: "Medium",
    });
  }
  if (jargonFlags.length > 0 || !hasHighIntentCta) {
    lockedFixTeasers.push({
      phase: "Day 30",
      title: `${companyProfile.industry} Positioning & CTA Optimization`,
      category: "Positioning & Funnel",
      impact: "High",
    });
  }
  if (!fp.jsonLdTypes.length) {
    lockedFixTeasers.push({
      phase: "Day 30",
      title: "Search & AI Entity Schema Opportunity",
      category: "Digital Footprint",
      impact: "Medium",
    });
  }
  if (fp.martech.adPixels.length === 0) {
    lockedFixTeasers.push({
      phase: "Day 30",
      title: "B2B Retargeting & Attribution Gap",
      category: "MarTech & GTM",
      impact: "Medium",
    });
  }
  if (!info.trust.hasCaseStudies || !info.trust.hasTrustCenter) {
    lockedFixTeasers.push({
      phase: "Day 90",
      title: "Enterprise Buyer Proof & Trust Architecture",
      category: "Enterprise Readiness",
      impact: "High",
    });
  }
  lockedFixTeasers.push({
    phase: "Day 90",
    title: `Custom ${companyProfile.industry} GTM Pipeline Playbook`,
    category: "GTM Strategy",
    impact: "High",
  });

  const allStrengths = Object.values(categories)
    .flatMap((c) => c.strengths)
    .slice(0, 5);
  const allIssues = Object.values(categories)
    .filter((c) => c.weight)
    .sort((a, b) => (100 - b.score) * b.weight - (100 - a.score) * a.weight)
    .flatMap((c) => c.issues.slice(0, 2))
    .slice(0, 5);

  // --- Buying-Committee & Enterprise Procurement Readiness ---
  const toVerdict = (s: number): "Ready" | "Partial" | "Blocked" =>
    s >= 75 ? "Ready" : s >= 50 ? "Partial" : "Blocked";

  const championScore = clamp(
    (positioningAudit.fiveSecondVerdict === "Clear"
      ? 40
      : positioningAudit.fiveSecondVerdict === "Somewhat Clear"
        ? 26
        : 12) +
      (info.h1.length === 1 ? 15 : 6) +
      (info.metaDescription.length >= 40 ? 15 : 5) +
      (info.funnel.hasDemoCta ||
      info.funnel.hasContactCta ||
      (isSaas && info.funnel.hasTrialCta)
        ? 30
        : 8),
  );
  const cfoScore = clamp(
    (info.trust.hasCaseStudies ? 32 : 8) +
      (info.trust.hasCustomerLogos || info.trust.hasTestimonials ? 24 : 6) +
      (info.trust.reviewBadges.length > 0 ? 16 : 4) +
      ((
        isSaas ? info.funnel.hasPublicPricing : info.aboutPageText.length >= 120
      )
        ? 28
        : 10),
  );
  const itSecScore = clamp(
    (sec.tls.valid ? 25 : 0) +
      Math.round(
        (presentHeaders.length / Math.max(1, sec.headers.length)) * 25,
      ) +
      (info.trust.hasTrustCenter || info.trust.complianceMarkers.length > 0
        ? 25
        : 0) +
      (sec.emailDeliverability.dmarcPolicy === "reject" ||
      sec.emailDeliverability.dmarcPolicy === "quarantine"
        ? 25
        : sec.emailDeliverability.hasDmarc
          ? 12
          : 0),
  );

  const growthData = info.growth || { careersPageExists: false, atsTools: [] };
  const hiringActive =
    growthData.careersPageExists || growthData.atsTools.length > 0;
  const buyingCommittee: BuyingCommitteeReadiness = {
    champion: {
      score: championScore,
      verdict: toVerdict(championScore),
      signal:
        championScore >= 75
          ? "Strong value clarity and clear next step for an internal champion."
          : "Headline clarity or CTA friction slows initial champion buy-in.",
    },
    cfo: {
      score: cfoScore,
      verdict: toVerdict(cfoScore),
      signal:
        cfoScore >= 75
          ? "Credible ROI proof and validation signals support budget approval."
          : "Limited case studies, proof badges, or scope transparency for finance review.",
    },
    itSecurity: {
      score: itSecScore,
      verdict: toVerdict(itSecScore),
      signal:
        itSecScore >= 75
          ? "Solid TLS, security headers, and compliance posture for procurement."
          : "Gaps in headers, DMARC enforcement, or trust center risk delaying IT sign-off.",
    },
    hiringSignal: {
      active: hiringActive,
      atsDetected: growthData.atsTools,
      careersPageExists: growthData.careersPageExists,
      note: hiringActive
        ? `Hiring infrastructure detected. Open positions are unverified (${[growthData.careersPageExists ? "/careers page" : "", ...growthData.atsTools].filter(Boolean).join(", ")}).`
        : "No active careers page or ATS footprint detected on homepage.",
    },
  };

  // --- Pipeline Leak / Cost-of-Inaction Model ---
  const estimatedConversionDragPct = 0;
  const spfBroken =
    sec.emailDeliverability.spfStrictness === "invalid" ||
    sec.emailDeliverability.spfStrictness === "permissive" ||
    (sec.emailDeliverability.spfLookupCount ?? 0) > 10;
  const outboundDeliverabilityRisk: PipelineLeakModel["outboundDeliverabilityRisk"] =
    dnsUnknown.length
      ? "Unknown"
      : !sec.emailDeliverability.hasSpf ||
          !sec.emailDeliverability.hasDmarc ||
          spfBroken
        ? "High"
        : sec.emailDeliverability.dmarcPolicy === "none" ||
            sec.emailDeliverability.dkimSelectorsFound.length === 0
          ? "Moderate"
          : "Low";

  const defaultDealSizeUsd = /Manufacturing|Construction|Healthcare/i.test(
    companyProfile.industry,
  )
    ? 45000
    : /Logistics|Financial|Consulting/i.test(companyProfile.industry)
      ? 25000
      : 15000;

  const leakDrivers: string[] = [];
  if (
    positioningAudit.fiveSecondVerdict !== "Clear" ||
    jargonFlags.length > 0
  ) {
    leakDrivers.push(
      "Messaging & positioning friction lowering visitor-to-inquiry conversion.",
    );
  }
  if (highFormFriction) {
    leakDrivers.push(
      `High lead-form friction (${info.funnel.maxFormFields} fields without instant calendar routing).`,
    );
  }
  if (!info.trust.hasCaseStudies || !info.trust.hasTrustCenter) {
    leakDrivers.push(
      "Missing buyer proof / compliance signals stalling mid-funnel deals.",
    );
  }
  if (
    outboundDeliverabilityRisk !== "Low" &&
    outboundDeliverabilityRisk !== "Unknown"
  ) {
    leakDrivers.push(
      spfBroken
        ? "The public SPF configuration warrants review."
        : `Outbound email deliverability exposure (${outboundDeliverabilityRisk} risk).`,
    );
  }
  if (leakDrivers.length === 0) {
    leakDrivers.push(
      "Potential gains from testing the homepage conversion path.",
    );
  }

  const pipelineLeak: PipelineLeakModel = {
    estimatedConversionDragPct,
    outboundDeliverabilityRisk,
    defaultDealSizeUsd,
    defaultMonthlyVisitors: 2500,
    drivers: leakDrivers.slice(0, 3),
  };

  // Admin-only unredacted playbook (STRICTLY stripped before serving non-admin clients!)
  const week1QuickWins: RoadmapItem[] = [];
  const day30Fixes: RoadmapItem[] = [];
  const day90Strategic: RoadmapItem[] = [];

  if (spfBroken) {
    week1QuickWins.push({
      title: "Review authorized senders and SPF evaluation",
      category: "Security & Deliverability",
      impact: "High",
      effort: "Medium",
      explanation:
        "Map current senders and nested includes with the domain administrator before changing any records.",
    });
  }
  if (
    !dnsUnknown.includes("DMARC") &&
    (!sec.emailDeliverability.hasDmarc ||
      sec.emailDeliverability.dmarcPolicy === "none")
  ) {
    week1QuickWins.push({
      title: sec.emailDeliverability.hasDmarc
        ? "Enforce DMARC Email Policy"
        : "Publish DMARC DNS Record",
      category: "Security & Deliverability",
      impact: "High",
      effort: "Low",
      explanation:
        "Review alignment and aggregate reports with the domain owner before changing policy.",
    });
  }
  if (missingHighHeaders.length > 0) {
    week1QuickWins.push({
      title: "Add Missing HTTP Security Headers",
      category: "Security",
      impact: "High",
      effort: "Low",
      explanation:
        "Enterprise buyers and security questionnaires flag missing HSTS/CSP headers immediately.",
      snippetLabel: "Example Nginx / CDN Headers",
      snippet: `add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;\nadd_header X-Content-Type-Options "nosniff" always;\nadd_header X-Frame-Options "DENY" always;\nadd_header Referrer-Policy "strict-origin-when-cross-origin" always;`,
    });
  }
  if (verifiedExternal) {
    week1QuickWins.push({
      title: "Link Official LinkedIn Company Page",
      category: "Social Footprint",
      impact: "High",
      effort: "Low",
      explanation:
        "Help buyers find the verified profile by linking it in the site footer and Organization JSON-LD.",
    });
  }
  if (!fp.hasLlmsTxt) {
    week1QuickWins.push({
      title: "Publish a site summary at /llms.txt",
      category: "Digital Footprint",
      impact: "Medium",
      effort: "Low",
      explanation:
        "Give readers a concise description of the offering and links to the main product and contact pages.",
      snippetLabel: `Starter https://${target.domain}/llms.txt`,
      snippet: `# ${target.companyName}\n\n> ${companyProfile.whatTheyDo}\n\n## Key Pages\n- [Homepage](${target.url})\n- [About](${target.url}/about)\n- [Contact](${target.url}/contact)`,
    });
  }

  if (jargonFlags.length > 0 || !hasHighIntentCta) {
    day30Fixes.push({
      title: `Sharpen ${companyProfile.industry} Hero & Primary CTA`,
      category: "Positioning & Funnel",
      impact: "High",
      effort: "Medium",
      explanation: `Name ${icpProfile.decisionMakers[0] || "the buyer"}, concrete outcome, and a friction-free primary CTA above the fold.`,
      snippetLabel: "Suggested Hero Copy Rewrite",
      snippet: `Headline: ${target.companyName}: Built for ${icpProfile.decisionMakers[0] || "B2B Teams"} in ${companyProfile.industry}\nSubheadline: Solve ${icpProfile.painPointsSolved[0]?.toLowerCase() || "operational bottlenecks"} without friction. Book a focused discovery call.`,
    });
  }
  if (!fp.jsonLdTypes.length) {
    day30Fixes.push({
      title: "Implement Organization & FAQ JSON-LD Schema",
      category: "Digital Footprint",
      impact: "Medium",
      effort: "Low",
      explanation:
        "Improves rich search snippets and strengthens entity recognition for AI answer engines.",
      snippetLabel: "HTML <head> JSON-LD Snippet",
      snippet: `<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "Organization",\n  "name": "${target.companyName}",\n  "url": "${target.url}"\n}\n</script>`,
    });
  }
  if (fp.martech.adPixels.length === 0) {
    day30Fixes.push({
      title: "Install LinkedIn Insight Tag & Conversion Tracking",
      category: "MarTech & GTM",
      impact: "Medium",
      effort: "Low",
      explanation:
        "Enables B2B company-level visitor demographics and account-based retargeting.",
    });
  }

  if (!info.trust.hasCaseStudies || !info.trust.hasTrustCenter) {
    day90Strategic.push({
      title: "Build Enterprise Proof & Trust Center",
      category: "Enterprise Readiness",
      impact: "High",
      effort: "High",
      explanation: `Publish quantified ${companyProfile.industry} case studies and a dedicated /security or compliance page.`,
    });
  }
  day90Strategic.push({
    title: `Execute ${companyProfile.industry} Outbound & AI-Search Playbook`,
    category: "GTM Strategy",
    impact: "High",
    effort: "High",
    explanation: `Target ${icpProfile.decisionMakers.slice(0, 2).join(" & ")} around triggers (${icpProfile.buyingTriggers.slice(0, 2).join(", ")}) with re-audits every quarter.`,
  });

  // --- 4-Pillar B2B GTM Motion Readiness Matrix (Inbound, Outbound/ABM, Social Authority, AI Search / GEO) ---
  const toMotionVerdict = (s: number): GtmDimensionScore["verdict"] =>
    s >= 72 ? "Strong" : s >= 48 ? "Developing" : "Needs Attention";

  const inboundScore = clamp(
    (hasHighIntentCta ? 28 : 6) +
      (positioningAudit.fiveSecondVerdict === "Clear"
        ? 22
        : positioningAudit.fiveSecondVerdict === "Somewhat Clear"
          ? 14
          : 6) +
      (info.funnel.bookingTools.length > 0 ||
      (info.funnel.interactiveDemoTools?.length || 0) > 0
        ? 18
        : 0) +
      (info.funnel.formCount > 0 ||
      (info.funnel.embeddedFormTools?.length || 0) > 0
        ? 12
        : 0) +
      ((
        isSaas
          ? info.funnel.hasPublicPricing
          : info.aboutPageText.length >= 120 || info.funnel.hasContactCta
      )
        ? 10
        : 0) +
      (info.trust.hasCaseStudies ||
      info.trust.hasCustomerLogos ||
      info.trust.hasTestimonials
        ? 10
        : 0) -
      (highFormFriction ? 10 : 0),
  );
  const inboundSignals = [
    info.funnel.ctaIntentTier ? `CTA tier: ${info.funnel.ctaIntentTier}` : "",
    info.funnel.bookingTools.length
      ? `Routing: ${info.funnel.bookingTools.join(", ")}`
      : "",
    info.funnel.interactiveDemoTools?.length
      ? `Tour: ${info.funnel.interactiveDemoTools.join(", ")}`
      : "",
    info.funnel.embeddedFormTools?.length
      ? `Forms: ${info.funnel.embeddedFormTools.join(", ")}`
      : info.funnel.formCount > 0
        ? `${info.funnel.formCount} HTML form(s)${info.funnel.maxFormFields ? ` (${info.funnel.maxFormFields} fields)` : ""}`
        : "No form detected",
  ].filter(Boolean);

  const abmTools = fp.martech.abmAndIntent || [];
  const outboundScore = clamp(
    (sec.emailDeliverability.mxRecords.length > 0 ? 14 : 0) +
      (sec.emailDeliverability.hasSpf && !spfBroken
        ? 18
        : sec.emailDeliverability.hasSpf
          ? 6
          : 0) +
      (sec.emailDeliverability.dmarcPolicy === "reject" ||
      sec.emailDeliverability.dmarcPolicy === "quarantine"
        ? 22
        : sec.emailDeliverability.hasDmarc
          ? 10
          : 0) +
      (sec.emailDeliverability.dkimSelectorsFound.length > 0 ? 12 : 0) +
      (abmTools.length > 0 ? 16 : 0) +
      (fp.martech.crmAndMap.length > 0 ? 10 : 0) +
      (fp.martech.adPixels.length > 0 ? 8 : 0),
  );
  const outboundSignals = [
    `DMARC: ${sec.emailDeliverability.dmarcPolicy}`,
    sec.emailDeliverability.hasSpf
      ? `SPF: ${sec.emailDeliverability.spfLookupCount ?? 0}/10 lookups`
      : "SPF missing",
    abmTools.length
      ? `ABM/Intent: ${abmTools.join(", ")}`
      : "No ABM tag observed",
    fp.martech.crmAndMap.length
      ? `CRM: ${fp.martech.crmAndMap.join(", ")}`
      : "",
  ].filter(Boolean);

  const reviewDirs = soc.reviewDirectories || [];
  const socialAuthScore = clamp(
    (linkedIn || verifiedExternal ? 38 : soc.hasLinkedIn ? 20 : 0) +
      Math.min(24, linkedCount * 8) +
      (consistency === "consistent" ? 10 : consistency === "mixed" ? 4 : 0) +
      (reviewDirs.length > 0 || info.trust.reviewBadges.length > 0 ? 16 : 0) +
      (soc.founderLedSignal?.detected ? 6 : 0) +
      (soc.githubOrg?.blogDomainVerified ||
      fp.contentVelocity?.status === "Active (<30d)"
        ? 6
        : 0),
  );
  const socialAuthSignals = [
    linkedIn
      ? "LinkedIn linked on-site"
      : verifiedExternal
        ? "LinkedIn domain-verified"
        : soc.hasLinkedIn
          ? "LinkedIn discovered"
          : "LinkedIn unconfirmed",
    soc.linkedInSnippet?.followers ? soc.linkedInSnippet.followers : "",
    reviewDirs.length
      ? `Reviews: ${reviewDirs.map((d) => d.platform).join(", ")}`
      : info.trust.reviewBadges.length
        ? `Badges: ${info.trust.reviewBadges.join(", ")}`
        : "No 3rd-party review badges",
    soc.founderLedSignal?.detected
      ? `Leader visibility${soc.founderLedSignal.leaderName ? `: ${soc.founderLedSignal.leaderName}` : ""}`
      : "",
  ].filter(Boolean);

  const geoScore = clamp(
    (fp.hasRobotsTxt ? 12 : 0) +
      (fp.hasSitemapXml ? 14 : 0) +
      (fp.hasLlmsTxt ? 4 : 0) +
      (fp.aiCrawlers.length && blockedAi.length === 0
        ? 20
        : fp.aiCrawlers.length
          ? 8
          : 10) +
      (fp.jsonLdTypes.length > 0 ? 18 : 0) +
      (fp.aiReadiness?.hasEntityGraph ? 16 : 0) +
      (fp.aiReadiness?.ssrReadable !== false && info.wordCount >= 80 ? 16 : 0),
  );
  const geoSignals = [
    fp.hasLlmsTxt ? "/llms.txt published" : "/llms.txt missing",
    fp.aiCrawlers.length
      ? `${fp.aiCrawlers.length - blockedAi.length}/${fp.aiCrawlers.length} AI bots allowed`
      : "Default crawler rules",
    fp.jsonLdTypes.length
      ? `Schema: ${fp.jsonLdTypes.slice(0, 3).join(", ")}`
      : "No JSON-LD schema",
    fp.contentVelocity?.status && fp.contentVelocity.status !== "Unknown"
      ? `Velocity: ${fp.contentVelocity.status}`
      : "",
  ].filter(Boolean);

  const primaryMotion =
    isSaas && info.funnel.hasTrialCta
      ? "Self-service trial observed"
      : abmTools.length
        ? "Account marketing technology observed"
        : hasHighIntentCta
          ? "Sales enquiry path observed"
          : "Sales motion unconfirmed";
  const noAuthority =
    socialUnknown &&
    !linkedCount &&
    !reviewDirs.length &&
    !soc.hasLinkedIn &&
    !info.trust.reviewBadges.length &&
    !soc.founderLedSignal?.detected;
  const gtmReadiness: GtmMotionReadiness = {
    primaryMotion,
    inboundCapture: {
      score: inboundScore,
      grade: scoreToGrade(inboundScore),
      verdict: info.reachable ? toMotionVerdict(inboundScore) : "Unknown",
      summary: !info.reachable
        ? "The buyer journey could not be inspected."
        : inboundScore >= 72
          ? "Low-friction demand capture with clear buyer routing."
          : "Review the steps from the first visit to a sales conversation.",
      signals: inboundSignals.slice(0, 4),
    },
    outboundAbm: {
      score: outboundScore,
      grade: scoreToGrade(outboundScore),
      verdict: dnsUnknown.length ? "Unknown" : toMotionVerdict(outboundScore),
      summary: dnsUnknown.length
        ? "Some DNS checks were unavailable."
        : "Infrastructure signals only. Actual campaigns, replies and inbox placement are unknown.",
      signals: dnsUnknown.length
        ? ["Incomplete checks · " + dnsUnknown.join(", ")]
        : outboundSignals.slice(0, 4),
    },
    socialAuthority: {
      score: socialAuthScore,
      grade: scoreToGrade(socialAuthScore),
      verdict: noAuthority ? "Unknown" : toMotionVerdict(socialAuthScore),
      summary: noAuthority
        ? "Insufficient public evidence for an authority assessment."
        : socialAuthScore >= 72
          ? "Credible social distribution and third-party ecosystem proof."
          : "Limited public distribution evidence. Check channel activity and customer references.",
      signals: socialAuthSignals.slice(0, 4),
    },
    aiSearchGeo: {
      score: geoScore,
      grade: scoreToGrade(geoScore),
      verdict: info.reachable ? toMotionVerdict(geoScore) : "Unknown",
      summary: !info.reachable
        ? "The website could not be inspected."
        : geoScore >= 72
          ? "Machine-readable entity schema and open AI answer-engine access."
          : "Check machine readability. Actual search visibility is unmeasured.",
      signals: geoSignals.slice(0, 4),
    },
  };

  const adminPlaybook: AdminPlaybook = {
    suggestedHeadline: `${target.companyName}: Built for ${icpProfile.decisionMakers[0] || "B2B Leaders"} in ${companyProfile.industry}`,
    suggestedSubheadline: `Help ${icpProfile.companySize} solve ${icpProfile.painPointsSolved[0]?.toLowerCase() || "operational bottlenecks"} with faster execution and proven reliability.`,
    week1QuickWins,
    day30Fixes,
    day90Strategic,
  };

  return {
    gtmReadiness,
    mode: "deterministic",
    modelUsed: "Evidence engine",
    isB2B,
    b2bConfidence,
    b2bReason: info.reachable
      ? `${signals} of 6 B2B signals detected${consumer ? " with consumer shopping signals" : ""}. ${isB2B ? "Likely B2B." : "B2B fit uncertain."}`
      : "Insufficient homepage evidence.",
    overallScore,
    grade: scoreToGrade(overallScore),
    companyProfile,
    icpProfile,
    buyingCommittee,
    pipelineLeak,
    categories,
    positioningAudit,
    executiveSummary: !isB2B
      ? "Insufficient evidence to confirm a B2B sales motion. Review the source material before relying on these estimates."
      : `${target.companyName} (${target.domain}) operates in ${companyProfile.industry} (${companyProfile.niche}) and was reviewed against industry-adjusted B2B benchmarks. The diagnostic highlights where buyers may need more clarity, proof or a simpler way to get in touch.`,
    topStrengths: allStrengths.length
      ? allStrengths
      : ["Website is publicly accessible for B2B buyers."],
    criticalGaps: allIssues.length
      ? allIssues
      : ["Opportunities identified for continued GTM optimization."],
    lockedFixCount: lockedFixTeasers.length,
    lockedFixTeasers,
    adminPlaybook,
  };
}
