export const PLAYBOOK_IDS = [
  "b2b_saas",
  "manufacturing",
  "it_services",
  "recruitment",
  "healthcare",
  "education",
  "professional_services",
  "logistics",
  "real_estate",
  "hospitality",
  "wholesale",
  "d2c_ecommerce",
] as const;

export type PlaybookId = (typeof PLAYBOOK_IDS)[number];

export type PlaybookQuestionStep =
  | "company"
  | "icp"
  | "signals"
  | "proof"
  | "outbound"
  | "handoff";

export interface PlaybookQuestion {
  id: string;
  step: PlaybookQuestionStep;
  label: string;
  placeholder: string;
  helper?: string;
  type: "text" | "textarea" | "select";
  options?: readonly string[];
}

export interface PlaybookObjection {
  objection: string;
  response: string;
}

export interface PlaybookStepHints {
  company?: {
    primaryOfferPlaceholder?: string;
    problemSolvedPlaceholder?: string;
    engagementModelDefault?: string;
  };
  icp?: {
    targetIndustriesPlaceholder?: string;
    decisionMakersPlaceholder?: string;
    qualifiersPlaceholder?: string;
    blockersPlaceholder?: string;
  };
  signals?: {
    buyingTriggersPlaceholder?: string;
    disqualifiersPlaceholder?: string;
  };
  proof?: {
    caseStudiesPlaceholder?: string;
    certificationsPlaceholder?: string;
    complianceNote?: string;
  };
  ads?: {
    keywordsPlaceholder?: string;
  };
  outbound?: {
    complianceNote?: string;
  };
  handoff?: {
    qualificationRule?: string;
  };
}

export interface IndustryPlaybook {
  id: PlaybookId;
  name: string;
  shortName: string;
  tagline: string;
  keywords: readonly string[];
  onboardingQuestions: readonly PlaybookQuestion[];
  stepHints: PlaybookStepHints;
  icp: {
    industries: readonly string[];
    geographies: readonly string[];
    companySize: string;
    qualifiers: readonly string[];
    disqualifiers: readonly string[];
  };
  triggers: readonly string[];
  channels: readonly string[];
  roles: readonly string[];
  queries: readonly string[];
  qualification: readonly string[];
  objections: readonly PlaybookObjection[];
  entryOffers: readonly string[];
  metrics: readonly string[];
  compliance: readonly string[];
  stages: readonly string[];
}

export interface ComposedPlaybook {
  primaryId: PlaybookId;
  secondaryIds: PlaybookId[];
  label: string;
  onboardingQuestions: PlaybookQuestion[];
  stepHints: PlaybookStepHints;
  icp: {
    industries: string[];
    geographies: string[];
    companySize: string;
    qualifiers: string[];
    disqualifiers: string[];
  };
  triggers: string[];
  channels: string[];
  roles: string[];
  queries: string[];
  qualification: string[];
  objections: PlaybookObjection[];
  entryOffers: string[];
  metrics: string[];
  compliance: string[];
  stages: string[];
}

export const PLAYBOOKS: readonly IndustryPlaybook[] = [
  {
    id: "b2b_saas",
    name: "B2B SaaS",
    shortName: "B2B SaaS",
    tagline: "Recurring software, workflow platforms, and API products",
    keywords: [
      "saas",
      "software",
      "cloud",
      "subscription",
      "platform",
      "api",
      "devtools",
      "crm",
      "erp",
      "analytics",
      "martech",
      "fintech",
      "cybersecurity",
      "workflow",
    ],
    onboardingQuestions: [
      {
        id: "saas_deployment_motion",
        step: "company",
        label: "Primary GTM & onboarding motion",
        placeholder: "Select how buyers adopt your software",
        type: "select",
        options: [
          "Sales-led demo & pilot",
          "Product-led trial + sales assist",
          "Enterprise security & procurement led",
          "Channel / implementation partner led",
        ],
      },
      {
        id: "saas_stack_dependencies",
        step: "icp",
        label: "Required tech stack or ecosystem integrations",
        placeholder: "e.g. Salesforce, HubSpot, AWS, Snowflake, SAP, Slack",
        helper: "Used to build technographic search queries and qualification checks.",
        type: "text",
      },
      {
        id: "saas_switching_event",
        step: "signals",
        label: "What forces buyers off spreadsheets or incumbent tools?",
        placeholder: "e.g. Audit failure, renewal price hike, headcount scaling past 100",
        type: "textarea",
      },
      {
        id: "saas_security_posture",
        step: "proof",
        label: "Security & enterprise readiness credentials",
        placeholder: "e.g. SOC 2 Type II, ISO 27001, SSO/SAML, EU data residency",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Automated RevOps attribution platform for mid-market B2B teams",
        problemSolvedPlaceholder: "e.g. Manual reporting across CRM and billing delays forecast accuracy by 2 weeks",
        engagementModelDefault: "B2B SaaS / Subscription",
      },
      icp: {
        targetIndustriesPlaceholder: "FinTech, B2B SaaS, Mid-Market Tech, Financial Services...",
        decisionMakersPlaceholder: "VP RevOps, Head of Product, CTO, VP Sales, IT Security Lead",
        qualifiersPlaceholder: "Uses HubSpot or Salesforce, 20+ active seats, cloud-first stack",
        blockersPlaceholder: "SOC 2 questionnaire, SSO requirement, annual contract lock-in with incumbent",
      },
      signals: {
        buyingTriggersPlaceholder: "Series A/B funding, new VP hire, competitor outage/price hike, G2 category research",
        disqualifiersPlaceholder: "Pre-revenue startups, on-premise-only legacy enterprises, <10 seats",
      },
      proof: {
        caseStudiesPlaceholder: "Cut onboarding time by 42% and saved 18 hrs/week for a 300-seat FinTech team",
        certificationsPlaceholder: "SOC 2 Type II, ISO 27001, GDPR DPA",
        complianceNote: "Verify security/Uptime/ROI metrics before citing; never promise unshipped roadmap features.",
      },
      ads: {
        keywordsPlaceholder: "salesforce attribution software, alternative to [competitor], automated compliance workflow",
      },
      outbound: {
        complianceNote: "Honor GDPR/CAN-SPAM/DPDP opt-outs immediately; avoid automated scraping of gated communities.",
      },
      handoff: {
        qualificationRule: "Target matches required tech stack, confirms active workflow pain, and agrees to a tailored walkthrough.",
      },
    },
    icp: {
      industries: ["B2B Software", "FinTech", "Digital Services", "Mid-Market Enterprises"],
      geographies: ["North America", "UK & Western Europe", "India Tier-1 Hubs", "APAC"],
      companySize: "50–1,000 employees (Series A to Mid-Market)",
      qualifiers: [
        "Compatible core stack (CRM/ERP/cloud ecosystem)",
        "Dedicated functional owner or ops team",
        "Minimum seat or usage volume to justify annual contract",
      ],
      disqualifiers: [
        "Very early micro-teams without software budget",
        "Strict air-gapped on-premise environments if cloud-only",
        "Multi-year locked incumbent contracts with >12 months remaining",
      ],
    },
    triggers: [
      "Recent funding round or rapid headcount growth in target department",
      "New functional VP/Head hired in last 90 days",
      "Job postings mentioning manual workflows or legacy competitor tools",
      "Compliance deadline, security audit, or incumbent renewal window",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Google Search (High-Intent Keywords)",
      "Partner / Ecosystem Co-selling",
    ],
    roles: ["VP / Head of Function", "CTO / VP Engineering", "RevOps / IT Operations Lead", "CFO / Procurement"],
    queries: [
      "site:linkedin.com/jobs \"RevOps\" OR \"Operations Manager\" \"Salesforce\" hiring",
      "\"Series A\" OR \"Series B\" software company scaling operations team",
      "\"alternative to\" OR \"migrating from\" incumbent SaaS category review",
    ],
    qualification: [
      "Confirmed stack compatibility and integration path",
      "Named champion with measurable cost/time pain",
      "Target implementation window within 90 days",
      "Security and data residency requirements feasible",
    ],
    objections: [
      {
        objection: "We already have a tool or built this internally.",
        response: "Share a focused benchmark comparing maintenance overhead and time-to-value via a 2-week sandbox pilot.",
      },
      {
        objection: "Security review and migration will take too long.",
        response: "Provide pre-completed security pack (SOC 2/ISO/DPA) and a zero-downtime parallel migration plan.",
      },
    ],
    entryOffers: [
      "15-minute workflow benchmark & ROI diagnostic",
      "Guided 14-day sandbox pilot with real sample data",
      "Integration & security architecture readiness review",
    ],
    metrics: [
      "Qualified demo-to-pilot conversion rate",
      "SQL to closed-won win rate",
      "Sales cycle days & payback efficiency",
      "Net dollar retention / expansion readiness",
    ],
    compliance: [
      "GDPR, CAN-SPAM, and DPDP outreach consent & opt-out hygiene",
      "No unverified SLA, uptime, or security certification claims",
      "Subprocessor and data residency transparency before pilot",
    ],
    stages: ["Discovery", "Demo / Scoping", "Technical & Security Review", "Pilot / POC", "Commercial Negotiation", "Won / Live"],
  },
  {
    id: "manufacturing",
    name: "Manufacturing & Industrial",
    shortName: "Manufacturing",
    tagline: "Precision engineering, OEM components, machinery, and industrial automation",
    keywords: [
      "manufactur",
      "industrial",
      "oem",
      "cnc",
      "machining",
      "factory",
      "plant",
      "automation",
      "robotics",
      "pcb",
      "embedded",
      "hardware",
      "tooling",
      "fabrication",
      "automotive",
      "aerospace",
    ],
    onboardingQuestions: [
      {
        id: "mfg_production_type",
        step: "company",
        label: "Manufacturing / engineering capability profile",
        placeholder: "Select primary production model",
        type: "select",
        options: [
          "Build-to-print contract manufacturing",
          "Custom industrial machinery / automation cells",
          "Embedded hardware / PCB & test systems",
          "High-volume OEM components & assemblies",
        ],
      },
      {
        id: "mfg_moq_leadtime",
        step: "icp",
        label: "MOQ, batch tolerances & standard lead times",
        placeholder: "e.g. Prototypes 2 weeks, production MOQ 500 units, +/-0.01mm tolerance",
        type: "text",
      },
      {
        id: "mfg_quality_certs",
        step: "proof",
        label: "Plant quality systems & export compliance",
        placeholder: "e.g. ISO 9001:2015, IATF 16949, AS9100, RoHS, CE/UL, PPAP Level 3",
        type: "text",
      },
      {
        id: "mfg_export_restrictions",
        step: "outbound",
        label: "Export controls, geographies, or onsite commissioning limits",
        placeholder: "e.g. No ITAR/defense items; remote commissioning + partner support in EU/US",
        type: "textarea",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Automated end-of-line test fixtures and precision CNC sub-assemblies for OEMs",
        problemSolvedPlaceholder: "e.g. Supplier delays, scrap rates, and slow NRE turnaround stall new product ramps",
        engagementModelDefault: "Custom Manufacturing / Contract Supply",
      },
      icp: {
        targetIndustriesPlaceholder: "Automotive Tier-1, Industrial IoT, MedTech OEMs, Aerospace, Energy Equipment...",
        decisionMakersPlaceholder: "VP Manufacturing, Plant Director, Head of Procurement, Commodity Manager, R&D Lead",
        qualifiersPlaceholder: "Multi-SKU production lines, active supplier diversification, ISO/IATF vendor onboarding",
        blockersPlaceholder: "PPAP/FAI validation cycles, vendor audit schedules, ITAR or local-content rules",
      },
      signals: {
        buyingTriggersPlaceholder: "New plant expansion, new hardware product launch, trade show exhibiting, supplier quality recall",
        disqualifiersPlaceholder: "One-off hobbyists, pure software companies, defense/ITAR restricted programs",
      },
      proof: {
        caseStudiesPlaceholder: "Cut inspection cycle time by 58% and reduced scrap by 3.2% for a German Tier-1 plant",
        certificationsPlaceholder: "ISO 9001, IATF 16949, CE, RoHS, UL panel shop",
        complianceNote: "Never commit to tolerances, PPAP dates, or fixed lead times prior to drawing/BOM review.",
      },
      ads: {
        keywordsPlaceholder: "precision CNC supplier India, automated PCB test fixture OEM, custom vision inspection cell",
      },
      outbound: {
        complianceNote: "Respect NDA boundaries on OEM customer names, drawings, and proprietary BOM details.",
      },
      handoff: {
        qualificationRule: "Buyer shares an active part family, RFQ, or production line requirement and agrees to a technical review.",
      },
    },
    icp: {
      industries: ["Industrial Equipment OEMs", "Automotive Tier-1/Tier-2", "Electronics & IoT Hardware", "Energy & Process Plants"],
      geographies: ["USA (Midwest/West Coast)", "DACH Germany", "UK & Northern Europe", "India Industrial Corridors"],
      companySize: "100–5,000 employees / $15M–$500M revenue",
      qualifiers: [
        "Active production lines or hardware product roadmap",
        "Repeat annual volume or multi-line automation budget",
        "Open to qualified global/regional specialist suppliers",
      ],
      disqualifiers: [
        "Hobbyist or single prototype requests with no production path",
        "Export-controlled defense programs outside certified scope",
        "Commodity lowest-price tenders with zero engineering differentiation",
      ],
    },
    triggers: [
      "Plant expansion, new assembly line announcement, or capex filing",
      "Exhibiting new hardware at industrial trade fairs (Hannover Messe, Embedded World, IMTS)",
      "Hiring manufacturing, test, or supplier quality engineers",
      "Supply-chain reshoring / China+1 vendor qualification initiatives",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Exhibition / Trade Show Meeting Requests",
      "Dormant Enquiry & Past Proposal Reactivation",
    ],
    roles: ["VP Manufacturing / Operations", "Head of Supplier Quality / Sourcing", "Plant Manager", "Head of R&D / Test Engineering"],
    queries: [
      "\"new manufacturing facility\" OR \"plant expansion\" OEM industrial automation",
      "exhibitor list \"Embedded World\" OR \"Hannover Messe\" hardware industrial",
      "\"Supplier Quality Engineer\" OR \"Commodity Manager\" hiring automotive medical device",
    ],
    qualification: [
      "Drawing, BOM, or line specification available for feasibility review",
      "Volume and annual spend meet minimum project threshold",
      "Quality certification and delivery geography aligned",
      "Technical owner and sourcing sponsor engaged",
    ],
    objections: [
      {
        objection: "Switching an approved production vendor is risky.",
        response: "Propose a low-risk second-source pilot or non-critical SKU first-article sample (FAI/PPAP) before volume transition.",
      },
      {
        objection: "How do you handle remote support and quality assurance?",
        response: "Share inspection reports, pre-dispatch factory acceptance test (FAT) video protocol, and spare-parts SLA.",
      },
    ],
    entryOffers: [
      "DFM / BOM manufacturability & cost-down review",
      "First-article sample (FAI) or feasibility proof-of-concept",
      "Cycle-time & inspection bottleneck audit",
    ],
    metrics: [
      "Qualified RFQs received per month",
      "Sample / FAI approval rate",
      "RFQ-to-PO conversion rate",
      "Repeat production order value",
    ],
    compliance: [
      "Strict NDA handling for CAD drawings, Gerber files, and BOMs",
      "Accurate certification scope (ISO/IATF/AS9100/RoHS/CE) — never overclaim",
      "Export control and country-of-origin transparency",
    ],
    stages: ["Signal / Account Qualified", "Technical Discovery", "Drawing / RFQ Received", "Sample / FAI / FAT", "Vendor Approval & PO", "Repeat Production"],
  },
  {
    id: "it_services",
    name: "IT Services & Engineering",
    shortName: "IT Services",
    tagline: "Custom software, cloud modernization, AI/data engineering, and managed IT",
    keywords: [
      "it services",
      "software development",
      "system integrator",
      "msp",
      "managed it",
      "cloud consulting",
      "data engineering",
      "devops",
      "digital transformation",
      "erp implementation",
      "app development",
      "outsourcing",
      "engineering services",
    ],
    onboardingQuestions: [
      {
        id: "it_core_practices",
        step: "company",
        label: "Core technical practices & partner tiers",
        placeholder: "e.g. AWS Advanced Partner, Databricks, .NET/React modernization, ServiceNow",
        type: "text",
      },
      {
        id: "it_engagement_structure",
        step: "company",
        label: "Preferred delivery engagement structure",
        placeholder: "Select how you prefer to staff engagements",
        type: "select",
        options: [
          "Dedicated product/engineering pods",
          "Fixed-scope discovery + build milestones",
          "Managed services & SLA support",
          "Cloud/data migration & modernization sprints",
        ],
      },
      {
        id: "it_timezone_overlap",
        step: "handoff",
        label: "Working time-zone overlap & onshore/offshore policy",
        placeholder: "e.g. 4-hour US EST overlap, optional onshore solution architect",
        type: "text",
      },
      {
        id: "it_ip_security",
        step: "proof",
        label: "IP ownership, ISO/SOC security & clean-room practices",
        placeholder: "e.g. 100% client IP transfer, ISO 27001, VDI/zero-trust dev environments",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Legacy ERP-to-cloud modernization and AI data pipeline engineering pods",
        problemSolvedPlaceholder: "e.g. Internal engineering backlogs and legacy tech debt delay product launches by quarters",
        engagementModelDefault: "Project-based NRE / Engineering",
      },
      icp: {
        targetIndustriesPlaceholder: "BFSI, Healthcare IT, Logistics, Retail Tech, Mid-Market SaaS...",
        decisionMakersPlaceholder: "CTO, CIO, VP Engineering, Head of Data, Digital Transformation Director",
        qualifiersPlaceholder: "Legacy systems needing modernization, open engineering roles >60 days, cloud migration budget",
        blockersPlaceholder: "MSA/vendor empanelment, offshore data access rules, procurement rate-card approvals",
      },
      signals: {
        buyingTriggersPlaceholder: "Unfilled senior engineering roles, M&A system consolidation, cloud cost spikes, new CIO/CTO",
        disqualifiersPlaceholder: "Sub-$15k brochure websites, pure body-shopping lowest-rate auctions",
      },
      proof: {
        caseStudiesPlaceholder: "Migrated 40TB legacy warehouse to Snowflake in 14 weeks, reducing infra spend by 34%",
        certificationsPlaceholder: "ISO 27001, SOC 2, AWS/Azure/GCP Partner badges",
        complianceNote: "Do not cite client logos or confidential architectures without written release.",
      },
      ads: {
        keywordsPlaceholder: "cloud modernization partner, dedicated data engineering team, legacy app migration agency",
      },
      outbound: {
        complianceNote: "Position domain-specific engineering outcomes; avoid generic staff-augmentation spam.",
      },
      handoff: {
        qualificationRule: "Buyer has a defined roadmap initiative, target timeline, and agrees to a solution-architect scoping call.",
      },
    },
    icp: {
      industries: ["FinTech & BFSI", "Healthcare Tech", "Logistics & Supply Chain", "Mid-Market Enterprises"],
      geographies: ["USA", "UK & Europe", "Middle East (UAE/KSA)", "Australia & Singapore"],
      companySize: "100–2,500 employees / $20M–$500M revenue",
      qualifiers: [
        "Active digital, cloud, data, or product roadmap",
        "Internal tech leadership able to sponsor external partners",
        "Budget for multi-month delivery or managed SLA",
      ],
      disqualifiers: [
        "One-off low-budget brochure sites or micro-tasks",
        "Strict domestic-only clearance mandates if offshore delivery",
        "Unfunded idea-stage founders without engineering budget",
      ],
    },
    triggers: [
      "Senior engineering/cloud roles open for 60+ days",
      "Post-acquisition IT and ERP consolidation",
      "Cloud migration, AI adoption, or legacy end-of-life mandate",
      "New CTO, CIO, or VP Engineering appointed",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Cloud / Platform Partner Co-sell",
      "Dormant Enquiry & Past Proposal Reactivation",
    ],
    roles: ["CTO / CIO", "VP Engineering", "Head of Data & AI", "IT Director / Enterprise Architect"],
    queries: [
      "\"migrating from\" legacy ERP OR mainframe \"cloud modernization\"",
      "site:linkedin.com/jobs \"Principal Cloud Architect\" OR \"Staff Data Engineer\" 60 days",
      "\"new CIO\" OR \"new CTO\" mid-market enterprise digital transformation",
    ],
    qualification: [
      "Specific technical initiative and business deadline identified",
      "Architecture complexity matches core practice strengths",
      "Delivery model (offshore/hybrid) and security posture accepted",
      "Budget sponsor and technical evaluator aligned",
    ],
    objections: [
      {
        objection: "We have had bad experiences with offshore delivery quality.",
        response: "Start with a 2-week paid architecture & discovery sprint led by a principal architect with clear acceptance criteria.",
      },
      {
        objection: "We already have an incumbent SI.",
        response: "Position as a specialized pod for a stalled backlog stream where speed and senior domain depth beat generalist benches.",
      },
    ],
    entryOffers: [
      "2-week architecture, cloud cost, or tech-debt diagnostic",
      "Fixed-scope prototype / AI readiness proof of value",
      "Security & delivery velocity benchmark workshop",
    ],
    metrics: [
      "Discovery-to-SOW conversion rate",
      "Qualified technical scoping calls per month",
      "Average engagement duration & account expansion",
      "Proposal win rate",
    ],
    compliance: [
      "Client IP assignment and clean-room code governance",
      "Data privacy (GDPR/SOC 2/ISO 27001) for production access",
      "Accurate representation of partner tiers and team locations",
    ],
    stages: ["Target Qualified", "Architect Discovery", "Discovery Sprint / Scoping", "SOW & MSA Review", "Kickoff / Active Pod", "Account Expansion"],
  },
  {
    id: "recruitment",
    name: "Recruitment & Staffing",
    shortName: "Recruitment",
    tagline: "Executive search, niche technical hiring, RPO, and contract staffing",
    keywords: [
      "recruit",
      "staffing",
      "talent",
      "headhunt",
      "executive search",
      "rpo",
      "hiring",
      "placement",
      "manpower",
      "hr consulting",
      "contract staffing",
    ],
    onboardingQuestions: [
      {
        id: "rec_specialty_roles",
        step: "company",
        label: "Hard-to-fill role families & seniority focus",
        placeholder: "e.g. Embedded firmware leads, VP Sales, clinical nurses, SAP architects",
        type: "text",
      },
      {
        id: "rec_service_model",
        step: "company",
        label: "Primary staffing model",
        placeholder: "Select your primary placement model",
        type: "select",
        options: [
          "Retained executive search",
          "Contingent specialist permanent hiring",
          "Contract / staff augmentation",
          "Embedded RPO / volume hiring",
        ],
      },
      {
        id: "rec_replacement_guarantee",
        step: "proof",
        label: "Time-to-shortlist SLA & replacement guarantee",
        placeholder: "e.g. First calibrated shortlist in 7 days; 90-day replacement guarantee",
        type: "text",
      },
      {
        id: "rec_offlimits_policy",
        step: "outbound",
        label: "Off-limits / non-poaching rules for active clients",
        placeholder: "e.g. Never source candidates from active clients for 12 months",
        type: "textarea",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Specialist embedded & robotics leadership search with 10-day calibrated shortlists",
        problemSolvedPlaceholder: "e.g. Critical roles stay unfilled for 4+ months, stalling product delivery and revenue targets",
        engagementModelDefault: "Executive Search / Specialist Staffing",
      },
      icp: {
        targetIndustriesPlaceholder: "DeepTech, GCCs, FinTech, Healthcare Systems, Industrial Manufacturing...",
        decisionMakersPlaceholder: "VP Talent Acquisition, CHRO, Hiring Manager (VP Eng/Sales), Founder/CEO",
        qualifiersPlaceholder: "5+ open specialist roles, GCC expansion, funded hiring ramp, roles open >45 days",
        blockersPlaceholder: "Preferred Supplier List (PSL) freeze, internal TA mandate, procurement fee caps",
      },
      signals: {
        buyingTriggersPlaceholder: "New GCC/office launch, Series A–C funding, reposted senior jobs >45 days, executive departures",
        disqualifiersPlaceholder: "Hiring freezes, unpaid intern sourcing, ultra-low-margin general labor bids",
      },
      proof: {
        caseStudiesPlaceholder: "Filled 14 principal engineers for a Bengaluru GCC in 60 days with 94% offer acceptance",
        certificationsPlaceholder: "Labour/staffing licenses, ISO 9001, background verification compliance",
        complianceNote: "Respect candidate privacy (GDPR/DPDP) and never share identifiable candidate resumes without consent.",
      },
      ads: {
        keywordsPlaceholder: "executive search firm [vertical], niche engineering recruiters, RPO partner for GCC",
      },
      outbound: {
        complianceNote: "Do not disclose confidential client search mandates or identifiable candidate details in cold outreach.",
      },
      handoff: {
        qualificationRule: "Hiring leader confirms active urgent requisition(s), target budget band, and agrees to a brief intake call.",
      },
    },
    icp: {
      industries: ["Global Capability Centers (GCCs)", "High-Growth Tech & FinTech", "Manufacturing & Engineering", "Healthcare & Life Sciences"],
      geographies: ["India Metro Hubs", "USA", "UK & Europe", "UAE / Singapore"],
      companySize: "50–5,000 employees with active specialist hiring",
      qualifiers: [
        "Multiple open specialist or leadership roles",
        "Roles reposted or unfilled for 30–60+ days",
        "Direct access to hiring manager or TA head",
      ],
      disqualifiers: [
        "Active layoff or hiring freeze",
        "Closed PSL with zero exception budget",
        "Unrealistic below-market compensation expectations",
      ],
    },
    triggers: [
      "New office or Global Capability Center (GCC) launch",
      "Funding announcement paired with rapid team expansion",
      "Critical leadership or niche technical jobs open 45+ days",
      "Leadership turnover or newly won enterprise contract needing rapid staffing",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Hiring-Signal Triggered Outreach",
      "Dormant Enquiry & Past Proposal Reactivation",
    ],
    roles: ["Head of Talent Acquisition", "CHRO / People Director", "Functional Hiring VP (CTO/CRO/COO)", "Founder / Managing Director"],
    queries: [
      "\"Global Capability Center\" OR \"new engineering hub\" hiring launch",
      "site:linkedin.com/jobs \"Principal\" OR \"VP\" reposted specialist vertical",
      "\"head of talent\" scaling team funding announcement",
    ],
    qualification: [
      "Approved headcount and realistic market salary band",
      "Direct briefing with hiring manager possible",
      "Clear interview process and feedback SLA",
      "Commercial terms and guarantee window aligned",
    ],
    objections: [
      {
        objection: "We have an internal TA team and don't use agencies.",
        response: "Focus strictly on passive leadership or niche roles open 45+ days where inbound job boards fail, starting with one benchmark shortlist.",
      },
      {
        objection: "We already have a full Preferred Supplier List (PSL).",
        response: "Offer a market talent-map and compensation benchmark on their hardest unfilled role to earn a trial spot.",
      },
    ],
    entryOffers: [
      "Live passive-talent market map & compensation benchmark for 1 critical role",
      "Anonymized 3-profile calibrated candidate snapshot within 5 business days",
      "Hiring funnel & interview drop-off diagnostic",
    ],
    metrics: [
      "New qualified mandates / requisitions won",
      "CV-to-interview ratio",
      "Time-to-shortlist & offer acceptance rate",
      "90-day retention & repeat client share",
    ],
    compliance: [
      "Strict candidate consent & data privacy (DPDP/GDPR) before profile sharing",
      "Equal opportunity & non-discriminatory job specification standards",
      "Honoring client off-limits / non-solicitation agreements",
    ],
    stages: ["Hiring Signal Verified", "TA / Hiring Manager Call", "Role Intake & Terms", "Shortlist Calibration", "Interviews & Offer", "Joined & Guarantee Tracked"],
  },
  {
    id: "healthcare",
    name: "Healthcare & MedTech",
    shortName: "Healthcare",
    tagline: "Clinics, diagnostics, medical devices, digital health, and pharma services",
    keywords: [
      "health",
      "medical",
      "medtech",
      "clinic",
      "hospital",
      "pharma",
      "diagnostic",
      "biotech",
      "patient",
      "telehealth",
      "ehr",
      "hipaa",
      "dental",
      "healthcare",
    ],
    onboardingQuestions: [
      {
        id: "hc_buyer_segment",
        step: "company",
        label: "Primary healthcare buyer & setting",
        placeholder: "Select who purchases your offering",
        type: "select",
        options: [
          "Hospital networks & health systems",
          "Specialty clinics & diagnostic chains",
          "Pharma, biotech & CRO organizations",
          "Medical device OEMs & distributors",
        ],
      },
      {
        id: "hc_regulatory_clearances",
        step: "proof",
        label: "Regulatory approvals & clinical validation status",
        placeholder: "e.g. FDA 510(k), CE MDR, CDSCO, NABH/NABL, HIPAA BAA, ISO 13485",
        type: "text",
      },
      {
        id: "hc_clinical_workflow",
        step: "icp",
        label: "Clinical / EHR workflow integration requirements",
        placeholder: "e.g. HL7/FHIR, Epic/Cerner, PACS/DICOM, standalone benchtop device",
        type: "text",
      },
      {
        id: "hc_claims_boundary",
        step: "outbound",
        label: "Approved medical/clinical claim boundaries",
        placeholder: "e.g. Operational efficiency claims only; no unapproved diagnostic outcome promises",
        type: "textarea",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Automated diagnostic workflow platform & ISO 13485 monitoring devices for hospitals",
        problemSolvedPlaceholder: "e.g. Clinician burnout, fragmented diagnostic turnaround, and claim denials reduce throughput",
        engagementModelDefault: "Healthcare / MedTech B2B Supply or SaaS",
      },
      icp: {
        targetIndustriesPlaceholder: "Multi-specialty Hospitals, Diagnostic Chains, Outpatient Clinics, Pharma CROs...",
        decisionMakersPlaceholder: "Chief Medical Officer, Hospital Operations Director, Biomedical Head, CIO, Procurement",
        qualifiersPlaceholder: "50+ beds or multi-center chain, active digital/equipment upgrade, accredited facility",
        blockersPlaceholder: "Clinical committee review, HIPAA/DPDP BAA, biomedical safety testing, annual capex cycle",
      },
      signals: {
        buyingTriggersPlaceholder: "New hospital wing/center launch, NABH/JCI accreditation drive, EHR upgrade, clinical trial expansion",
        disqualifiersPlaceholder: "Single-doctor practices without institutional budget, uncertified gray-market buyers",
      },
      proof: {
        caseStudiesPlaceholder: "Reduced radiology report turnaround by 38% across a 12-center diagnostic network",
        certificationsPlaceholder: "ISO 13485, HIPAA BAA, CDSCO/FDA/CE MDR, NABH/NABL",
        complianceNote: "Every clinical or patient outcome claim must cite approved studies or validated operational metrics.",
      },
      ads: {
        keywordsPlaceholder: "hospital workflow automation, ISO 13485 medical device supplier, diagnostic lab integration",
      },
      outbound: {
        complianceNote: "Zero PHI in outreach or AI prompts; strictly follow medical advertising & anti-kickback regulations.",
      },
      handoff: {
        qualificationRule: "Clinical or operational leader confirms active workflow/equipment need and approves an evaluation review.",
      },
    },
    icp: {
      industries: ["Hospital Networks", "Diagnostic & Pathology Chains", "Specialty Clinics", "Pharma & Clinical Research"],
      geographies: ["India Tier-1/Tier-2 Medical Hubs", "USA", "UK / EU", "GCC Healthcare Corridors"],
      companySize: "Multi-site clinics, 50+ bed hospitals, or mid-to-large life sciences firms",
      qualifiers: [
        "Accredited clinical operations with structured procurement",
        "Dedicated medical, biomedical, or IT evaluation stakeholder",
        "Regulatory clearance matches buyer jurisdiction",
      ],
      disqualifiers: [
        "Jurisdictions where required device/clinical clearance is not yet obtained",
        "Direct consumer/patient outreach when product is B2B/prescription-gated",
      ],
    },
    triggers: [
      "New hospital wing, specialty clinic chain expansion, or acquisition",
      "Accreditation / digital health compliance initiative (NABH, JCI, ABDM, HIPAA)",
      "New Chief Medical Information Officer or Hospital Operations Head",
      "Medical conference participation or published clinical/quality initiative",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Medical Association & Conference Meeting Requests",
      "Clinical Champion / Distributor Co-selling",
    ],
    roles: ["Medical Director / CMO", "Hospital COO / Operations Head", "Head of Biomedical Engineering", "Healthcare CIO / Procurement Lead"],
    queries: [
      "\"new hospital\" OR \"diagnostic center expansion\" multi-specialty network",
      "\"NABH\" OR \"digital health\" hospital modernization CIO hiring",
      "\"clinical operations\" OR \"biomedical engineering\" healthcare procurement tender",
    ],
    qualification: [
      "Jurisdictional regulatory clearance verified for buyer location",
      "Clinical sponsor and administrative/procurement buyer identified",
      "IT/EHR or biomedical integration prerequisites confirmed",
      "Evaluation protocol and pilot success metrics agreed",
    ],
    objections: [
      {
        objection: "Clinicians don't have bandwidth for another workflow disruption.",
        response: "Propose a low-burden single-department pilot with white-glove onboarding and zero changes to existing clinical charting.",
      },
      {
        objection: "Compliance, privacy, and biomedical approval take months.",
        response: "Deliver the complete regulatory, BAA/DPDP, and clinical validation dossier upfront on call one.",
      },
    ],
    entryOffers: [
      "Departmental workflow & turnaround-time benchmark",
      "30-day controlled clinical or single-center evaluation pilot",
      "Regulatory & integration readiness briefing for IT/biomedical teams",
    ],
    metrics: [
      "Qualified clinical/operations evaluations booked",
      "Pilot-to-network rollout conversion rate",
      "Compliance/BAA clearance cycle time",
      "Multi-site expansion accounts",
    ],
    compliance: [
      "Never store or transmit patient PHI in GTM workspaces or AI prompts",
      "Strict adherence to FDA/CE MDR/CDSCO/HIPAA/DPDP medical claims rules",
      "Anti-kickback and ethical healthcare promotion boundaries",
    ],
    stages: ["Account Verified", "Operational / Clinical Intro", "Compliance & IT Review", "Controlled Pilot", "Committee & Procurement", "Network Rollout"],
  },
  {
    id: "education",
    name: "Education & EdTech",
    shortName: "Education",
    tagline: "Universities, K-12 groups, corporate L&D, coaching networks, and EdTech",
    keywords: [
      "education",
      "edtech",
      "university",
      "college",
      "school",
      "k-12",
      "k12",
      "learning",
      "lms",
      "training",
      "l&d",
      "upskilling",
      "curriculum",
      "campus",
      "academy",
    ],
    onboardingQuestions: [
      {
        id: "edu_segment",
        step: "company",
        label: "Primary education buyer segment",
        placeholder: "Select your target education institutions",
        type: "select",
        options: [
          "Higher Education (Universities & Colleges)",
          "K-12 School Groups & Trusts",
          "Corporate L&D & Enterprise Upskilling",
          "Test Prep, Vocational & Bootcamp Networks",
        ],
      },
      {
        id: "edu_buying_calendar",
        step: "signals",
        label: "Academic or corporate L&D budget & intake windows",
        placeholder: "e.g. Jan–Apr curriculum budgeting for July academic session; Q4 L&D planning",
        type: "text",
      },
      {
        id: "edu_lms_accreditation",
        step: "icp",
        label: "LMS / accreditation alignment needed",
        placeholder: "e.g. SCORM/LTI, Canvas/Moodle/Blackboard, NAAC/AICTE/NEP alignment",
        type: "text",
      },
      {
        id: "edu_student_privacy",
        step: "proof",
        label: "Student/minor data privacy & outcome proof",
        placeholder: "e.g. FERPA/COPPA/DPDP compliant; verified placement or completion lift",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Hands-on industry labs & LMS assessment platform for engineering colleges",
        problemSolvedPlaceholder: "e.g. Low student placement readiness and outdated curriculum hurt admissions & accreditation",
        engagementModelDefault: "Annual Institutional License / Cohort Program",
      },
      icp: {
        targetIndustriesPlaceholder: "Private Universities, K-12 School Chains, Enterprise L&D Teams, Vocational Institutes...",
        decisionMakersPlaceholder: "Dean / Provost, Principal / Trustee, Head of Placements, VP L&D, EdTech IT Head",
        qualifiersPlaceholder: "1,000+ enrolled learners or 5+ campuses, active accreditation or placement mandate",
        blockersPlaceholder: "Academic senate approval, fixed annual budget cycle, IT/LMS single sign-on",
      },
      signals: {
        buyingTriggersPlaceholder: "New campus launch, NAAC/accreditation cycle, curriculum overhaul, corporate AI upskilling mandate",
        disqualifiersPlaceholder: "Single tutors without institutional backing, non-budgeted freebie requests",
      },
      proof: {
        caseStudiesPlaceholder: "Improved campus placement readiness by 31% across 4,500 students in 2 semesters",
        certificationsPlaceholder: "FERPA, COPPA, DPDP, SCORM/LTI 1.3 certified",
        complianceNote: "Never make guaranteed job placement or unverified exam-rank claims; protect student data.",
      },
      ads: {
        keywordsPlaceholder: "university lab modernization partner, corporate AI upskilling program, school LMS platform",
      },
      outbound: {
        complianceNote: "Never contact minors directly; respect institutional procurement and academic calendars.",
      },
      handoff: {
        qualificationRule: "Academic or L&D leader confirms learner cohort size, upcoming intake term, and agrees to a curriculum demo.",
      },
    },
    icp: {
      industries: ["Higher Education Institutions", "K-12 School Groups", "Corporate L&D Departments", "Vocational & Skill Networks"],
      geographies: ["India Education Hubs", "Middle East", "USA & UK", "Southeast Asia"],
      companySize: "Multi-campus groups, 1,000+ students, or 500+ employee corporate L&D",
      qualifiers: [
        "Active learner cohort size justifying institutional rollout",
        "Alignment with upcoming academic term or L&D fiscal calendar",
        "Faculty or L&D champion available for pilot cohort",
      ],
      disqualifiers: [
        "Individual consumer enquiries if B2B institutional model",
        "Institutions mid-term with locked curriculum and zero pilot budget",
      ],
    },
    triggers: [
      "Accreditation review, ranking push, or new degree/program launch",
      "New campus opening or institutional leadership appointment",
      "Enterprise digital/AI workforce reskilling announcement",
      "Pre-semester budget planning window (3–5 months ahead of term)",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Education Summits & Academic Roundtables",
      "Google Search (High-Intent Keywords)",
    ],
    roles: ["Vice Chancellor / Provost / Dean", "School Trust Director / Principal", "Head of Corporate L&D / CLO", "Placement & Industry Relations Director"],
    queries: [
      "\"new campus\" OR \"accreditation\" university launching AI OR engineering program",
      "\"Chief Learning Officer\" OR \"Head of L&D\" enterprise upskilling initiative",
      "K-12 school group expanding campuses curriculum modernization",
    ],
    qualification: [
      "Cohort size and multi-year renewal potential confirmed",
      "Target rollout semester or corporate quarter identified",
      "Academic/faculty and administrative budget buyers aligned",
      "LMS/IT and student privacy requirements verified",
    ],
    objections: [
      {
        objection: "Faculty are already stretched and won't adopt a complex new system.",
        response: "Include turnkey faculty enablement, co-taught kickoff workshops, and seamless LMS integration.",
      },
      {
        objection: "Our budget is locked until next academic year.",
        response: "Launch a small funded 1-cohort pilot this term to build internal outcome proof before annual budget sign-off.",
      },
    ],
    entryOffers: [
      "1-cohort / 1-department pilot with measurable learner scorecard",
      "Curriculum & skill-gap benchmark workshop for faculty or L&D leaders",
      "Accreditation & placement readiness audit",
    ],
    metrics: [
      "Institutional demos & pilot cohorts launched",
      "Learner completion & outcome lift",
      "Pilot-to-campus/enterprise expansion rate",
      "Annual institutional renewal rate",
    ],
    compliance: [
      "FERPA, COPPA, GDPR, and DPDP protection for learner/minor data",
      "No deceptive placement, salary, or guaranteed grade claims",
      "Transparent accreditation and certification recognition statements",
    ],
    stages: ["Institution Qualified", "Academic / L&D Discovery", "Curriculum Demo", "Pilot Cohort", "Committee & Budget Sign-off", "Full Campus / Enterprise Rollout"],
  },
  {
    id: "professional_services",
    name: "Professional Services",
    shortName: "Prof. Services",
    tagline: "Management consulting, legal, accounting, tax, audit, architecture, and advisory",
    keywords: [
      "consulting",
      "advisory",
      "legal",
      "law firm",
      "accounting",
      "cpa",
      "chartered accountant",
      "tax",
      "audit",
      "architecture",
      "agency",
      "valuation",
      "compliance advisory",
      "fractional cfo",
    ],
    onboardingQuestions: [
      {
        id: "ps_practice_pillars",
        step: "company",
        label: "Core advisory practices & partner specialization",
        placeholder: "e.g. Cross-border M&A tax, SOC 2 readiness, fractional CFO, IP litigation",
        type: "text",
      },
      {
        id: "ps_trigger_events",
        step: "signals",
        label: "Corporate milestones that trigger a mandate",
        placeholder: "e.g. Fundraising due diligence, cross-border entity setup, statutory audit rotation",
        type: "textarea",
      },
      {
        id: "ps_conflict_checks",
        step: "outbound",
        label: "Conflict-of-interest & regulatory solicitation rules",
        placeholder: "e.g. Bar council / ICAI advertising restrictions; mandatory conflict check before engagement",
        type: "textarea",
      },
      {
        id: "ps_partner_thought_leadership",
        step: "proof",
        label: "Partner credentials, publications, or speaking topics",
        placeholder: "e.g. Published CFO guides, regulatory briefings, alumni/industry panelist",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Cross-border transfer pricing, M&A due diligence, and fractional CFO advisory",
        problemSolvedPlaceholder: "e.g. Costly regulatory penalties, delayed fundraising closes, and generalist firm handoffs",
        engagementModelDefault: "Advisory Retainer / Milestone Mandate",
      },
      icp: {
        targetIndustriesPlaceholder: "VC/PE Portfolio Companies, Cross-Border Subsidiaries, Mid-Market Family Businesses...",
        decisionMakersPlaceholder: "CEO / Managing Partner, CFO, General Counsel, Board Audit Chair, PE Operating Partner",
        qualifiersPlaceholder: "Cross-border entities, upcoming transaction/audit, revenue $5M–$250M",
        blockersPlaceholder: "Incumbent relationship inertia, conflict checks, board/committee vendor sign-off",
      },
      signals: {
        buyingTriggersPlaceholder: "M&A or funding round, international subsidiary setup, regulatory rule change, CFO/GC hire",
        disqualifiersPlaceholder: "Personal tax/consumer disputes, conflicted counterparties, ultra-small compliance filings",
      },
      proof: {
        caseStudiesPlaceholder: "Guided 12 cross-border acquisitions with zero post-close tax adjustments (anonymized)",
        certificationsPlaceholder: "Licensed practice credentials, ISO 27001, specialist certifications",
        complianceNote: "Respect bar/accounting body solicitation & advertising rules; keep client matters strictly confidential.",
      },
      ads: {
        keywordsPlaceholder: "cross-border tax advisory, fractional CFO for SaaS, M&A due diligence firm",
      },
      outbound: {
        complianceNote: "Lead with educational briefings and peer insights; strictly observe professional solicitation ethics.",
      },
      handoff: {
        qualificationRule: "Executive confirms an upcoming mandate or advisory review, clears conflict check, and requests partner intro.",
      },
    },
    icp: {
      industries: ["PE/VC-Backed Growth Firms", "Cross-Border Mid-Market Enterprises", "Financial & Real Assets", "Family-Owned Industrial Groups"],
      geographies: ["Primary Licensed Jurisdictions", "Cross-Border Corridors (US/UK/EU/India/UAE)"],
      companySize: "25–2,000 employees / $5M–$300M revenue",
      qualifiers: [
        "Complex multi-entity, regulatory, or transaction need",
        "Direct C-suite, board, or General Counsel access",
        "Clean conflict-of-interest clearance",
      ],
      disqualifiers: [
        "Conflicted counterparties or restricted jurisdictions",
        "Commoditized low-value personal/micro filings",
      ],
    },
    triggers: [
      "Fundraising, M&A, restructuring, or IPO preparation",
      "New international subsidiary incorporation or market entry",
      "New regulatory mandate, tax law change, or statutory audit rotation",
      "Appointment of a new CFO, General Counsel, or PE Operating Partner",
    ],
    channels: [
      "Executive Thought-Leadership Briefings",
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Referral & Ecosystem Partner Introductions (VCs, Bankers, Lawyers)",
    ],
    roles: ["CFO / Finance Director", "General Counsel / Chief Legal Officer", "CEO / Founder", "PE/VC Operating Partner"],
    queries: [
      "\"subsidiary\" OR \"expanding into\" market entry CFO General Counsel",
      "\"Series B\" OR \"private equity\" acquisition mid-market company",
      "regulatory compliance deadline industry briefing CFO roundtable",
    ],
    qualification: [
      "Conflict check cleared with zero counterparty overlap",
      "Jurisdiction and specialty practice match the matter",
      "Decision-making executive engaged directly",
      "Scope, timeline, and retainer/fee structure aligned",
    ],
    objections: [
      {
        objection: "We have worked with our Big-4 / incumbent firm for years.",
        response: "Position as an agile specialist for a specific transaction or second-opinion review with senior partner attention.",
      },
      {
        objection: "We aren't sure what this engagement will cost.",
        response: "Offer a fixed-fee Phase-1 diagnostic or readiness memo with clear deliverables before any ongoing retainer.",
      },
    ],
    entryOffers: [
      "Fixed-scope regulatory / transaction readiness diagnostic",
      "Executive briefing or board-level benchmark session",
      "Confidential second-opinion review of an active issue",
    ],
    metrics: [
      "Partner-level executive briefings held",
      "Mandate proposal win rate",
      "Average engagement value & realization",
      "Annual retainer & referral expansion rate",
    ],
    compliance: [
      "Professional body advertising & solicitation rules (Bar Council, ICAI, AICPA, SRA)",
      "Mandatory conflict-of-interest screening before sharing advice",
      "Absolute client privilege and anonymized matter references",
    ],
    stages: ["Trigger / Referral Identified", "Executive Briefing", "Conflict Check & Scoping", "Engagement Letter Sent", "Active Mandate", "Retainer / Referral Partner"],
  },
  {
    id: "logistics",
    name: "Logistics & Supply Chain",
    shortName: "Logistics",
    tagline: "3PL/4PL, freight forwarding, cold chain, warehousing, fleet, and customs",
    keywords: [
      "logistics",
      "supply chain",
      "freight",
      "3pl",
      "4pl",
      "warehous",
      "cold chain",
      "shipping",
      "customs",
      "cargo",
      "fleet",
      "fulfillment",
      "transport",
      "port",
    ],
    onboardingQuestions: [
      {
        id: "log_service_lanes",
        step: "company",
        label: "Core lanes, modes & warehouse footprint",
        placeholder: "e.g. India–EU air/ocean FCL, cold-chain 2–8C hubs in Mumbai/Chennai/Delhi",
        type: "text",
      },
      {
        id: "log_cargo_profile",
        step: "icp",
        label: "Target cargo types & volume minimums",
        placeholder: "e.g. Palletized pharma/electronics, min 20 TEUs/mo or 5,000 sq ft WMS",
        type: "text",
      },
      {
        id: "log_compliance_certs",
        step: "proof",
        label: "Customs, cold-chain & transport certifications",
        placeholder: "e.g. AEO Tier-2, IATA, GDP cold-chain, ISO 9001, bonded warehouse license",
        type: "text",
      },
      {
        id: "log_wms_visibility",
        step: "handoff",
        label: "Tracking, EDI/API & ERP integration capabilities",
        placeholder: "e.g. Real-time GPS/temp telemetry, SAP/Shopify/EDI ASN integration",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Temperature-controlled 3PL warehousing and bonded air/ocean freight forwarding",
        problemSolvedPlaceholder: "e.g. Customs delays, cold-chain excursions, and poor OTIF visibility drive costly penalties",
        engagementModelDefault: "Contract Logistics / Rate-Card & SLA",
      },
      icp: {
        targetIndustriesPlaceholder: "Pharma Exporters, Automotive OEMs, FMCG, Electronics Importers, D2C Brands...",
        decisionMakersPlaceholder: "VP Supply Chain, Head of Logistics, Import/Export Manager, Operations Director",
        qualifiersPlaceholder: "Recurring monthly container/pallet volume, multi-region distribution, SLA-sensitive cargo",
        blockersPlaceholder: "Annual freight RFQ windows, WMS integration effort, incumbent carrier credit terms",
      },
      signals: {
        buyingTriggersPlaceholder: "New export corridor, plant/DC opening, port congestion complaints, annual freight tender",
        disqualifiersPlaceholder: "Single ad-hoc parcel shipments, hazardous classes outside license scope",
      },
      proof: {
        caseStudiesPlaceholder: "Improved OTIF from 88% to 98.6% and cut customs clearance dwell time by 26 hours",
        certificationsPlaceholder: "AEO, IATA, GDP, ISO 9001, Bonded Warehouse",
        complianceNote: "Do not guarantee carrier spot rates or transit times without lane & fuel surcharge validation.",
      },
      ads: {
        keywordsPlaceholder: "GDP cold chain 3PL India, bonded warehouse Mumbai, electronics air freight forwarder",
      },
      outbound: {
        complianceNote: "Verify dangerous-goods, customs licensing, and insurance liability limits before quoting.",
      },
      handoff: {
        qualificationRule: "Shipper shares active lane/volume profile, service pain points, and agrees to a lane benchmark or RFQ review.",
      },
    },
    icp: {
      industries: ["Pharma & Nutraceuticals", "Industrial & Auto Components", "Consumer Goods & Retail", "Cross-Border E-Commerce"],
      geographies: ["Major Port/Airport Corridors", "Domestic Trunk Routes", "Cross-Border Trade Lanes"],
      companySize: "Mid-Market to Enterprise shippers with recurring monthly volume",
      qualifiers: [
        "Recurring monthly TEU, air tonnage, or pallet storage volume",
        "High cost of failure (OTIF penalties, spoilage, customs delays)",
        "Open to multi-carrier benchmarking or regional 3PL diversification",
      ],
      disqualifiers: [
        "One-off personal cargo or micro-shipments",
        "Restricted hazmat/sanctioned lanes outside licensed authority",
      ],
    },
    triggers: [
      "Export/import expansion into new trade corridors",
      "New factory, regional depot, or retail channel launch",
      "Peak season readiness or annual freight RFQ cycle",
      "Hiring Supply Chain / Logistics / EXIM Manager",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "Trade & Freight Expo Meetings",
      "Dormant Enquiry & Past Proposal Reactivation",
    ],
    roles: ["VP Supply Chain", "Head of Logistics & Distribution", "EXIM / Trade Compliance Manager", "Procurement / Operations Director"],
    queries: [
      "\"exporting to\" OR \"new warehouse\" pharma OR automotive manufacturer",
      "site:linkedin.com/jobs \"EXIM Manager\" OR \"Head of Logistics\" hiring",
      "\"cold chain\" OR \"3PL\" supply chain expansion trade news",
    ],
    qualification: [
      "Origin-destination lanes and monthly volume quantified",
      "Cargo specs (temp, weight, customs class) within licensed scope",
      "Current SLA gaps or contract renewal window identified",
      "Credit, insurance, and WMS/EDI expectations clear",
    ],
    objections: [
      {
        objection: "We lock our freight contracts annually and only review in Q4.",
        response: "Request inclusion as a qualified backup carrier on 1 secondary lane now so OTIF data earns a seat in the annual RFQ.",
      },
      {
        objection: "Your rate card looks slightly above our current broker.",
        response: "Compare landed cost including detention, demurrage, customs dwell time, and OTIF penalty avoidance.",
      },
    ],
    entryOffers: [
      "Free lane-level transit, dwell-time & landed-cost benchmark",
      "Secondary-lane trial (30 days) with live telemetry dashboard",
      "Customs & warehousing bottleneck diagnostic",
    ],
    metrics: [
      "Qualified lane RFQs / volume assessments",
      "Trial-to-contract lane conversion rate",
      "OTIF & dwell-time SLA performance",
      "Monthly recurring lane volume & wallet share",
    ],
    compliance: [
      "Customs, AEO, IATA, GDP, and dangerous-goods licensing accuracy",
      "Sanctions/denied-party screening on cross-border corridors",
      "Clear liability, Incoterms, and cargo insurance disclosures",
    ],
    stages: ["Shipper Qualified", "Lane & Volume Discovery", "Rate & SLA Proposal", "Trial Shipment / Pilot", "Annual Contract / SOP", "Multi-Lane Expansion"],
  },
  {
    id: "real_estate",
    name: "Real Estate & Commercial Property",
    shortName: "Real Estate",
    tagline: "Commercial leasing, industrial parks, developers, PropTech, and brokerage",
    keywords: [
      "real estate",
      "property",
      "commercial leasing",
      "developer",
      "proptech",
      "warehousing park",
      "office space",
      "coworking",
      "rera",
      "brokerage",
      "cre",
      "industrial park",
      "township",
    ],
    onboardingQuestions: [
      {
        id: "re_asset_class",
        step: "company",
        label: "Primary property asset class & transaction focus",
        placeholder: "Select your primary real estate vertical",
        type: "select",
        options: [
          "Commercial office / flexible workspace leasing",
          "Industrial, logistics & Grade-A warehouse parks",
          "Residential / luxury developer sales & channel partners",
          "PropTech / facility & asset management solutions",
        ],
      },
      {
        id: "re_micro_markets",
        step: "icp",
        label: "Exact micro-markets, sq ft bands & possession timelines",
        placeholder: "e.g. Bengaluru ORR & Whitefield, 10,000–150,000 sq ft, ready-to-move / Q3 handover",
        type: "text",
      },
      {
        id: "re_regulatory_ids",
        step: "proof",
        label: "RERA / green building & title compliance details",
        placeholder: "e.g. RERA registration numbers, LEED Gold / IGBC Platinum, OC received",
        type: "text",
      },
      {
        id: "re_site_visit_flow",
        step: "handoff",
        label: "Site visit scheduling & broker co-operation policy",
        placeholder: "e.g. Private site tours within 24h; IPC/channel partner registration rules",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Grade-A managed office floors and built-to-suit industrial parks for expanding firms",
        problemSolvedPlaceholder: "e.g. Long fit-out lead times, unclear title/compliance, and fragmented broker sourcing delay occupancy",
        engagementModelDefault: "Commercial Lease / Built-to-Suit / Sales Mandate",
      },
      icp: {
        targetIndustriesPlaceholder: "GCCs, IT/SaaS Firms, 3PL Operators, Manufacturing Units, Retail Chains, HNI Investors...",
        decisionMakersPlaceholder: "Head of Workplace / CRE, CFO, Admin & Facilities Director, Expansion Head, IPC Advisors",
        qualifiersPlaceholder: "Headcount growth >50 seats, lease expiry in 6–12 months, regional hub launch",
        blockersPlaceholder: "Board capex sign-off, legal due diligence, existing lease lock-in penalties",
      },
      signals: {
        buyingTriggersPlaceholder: "Funding round, new city entry, GCC setup, lease renewal window, warehouse capacity crunch",
        disqualifiersPlaceholder: "Tiny short-term sublets below minimum sq ft, unverified brokers without mandate",
      },
      proof: {
        caseStudiesPlaceholder: "Delivered 85,000 sq ft LEED Gold built-to-suit GCC campus in 120 days",
        certificationsPlaceholder: "RERA registered, LEED/IGBC Green Building, Occupancy Certificate (OC)",
        complianceNote: "Include mandatory RERA/statutory disclosures where required; never misstate carpet area or possession dates.",
      },
      ads: {
        keywordsPlaceholder: "Grade A office space Whitefield, built to suit warehouse park Pune, managed office 200 seats",
      },
      outbound: {
        complianceNote: "Observe RERA advertising standards, DND/telemarketing rules, and truthful yield/possession claims.",
      },
      handoff: {
        qualificationRule: "Tenant/buyer confirms micro-market, area/seat requirement, target move-in window, and schedules a site visit.",
      },
    },
    icp: {
      industries: ["Global Capability Centers & Tech", "3PL & E-Commerce Fulfillment", "Light Manufacturing", "Institutional & HNI Investors"],
      geographies: ["Target Metro Micro-Markets & Industrial Corridors"],
      companySize: "Expanding enterprises (50+ seats / 10,000+ sq ft) or qualified channel partners",
      qualifiers: [
        "Requirement fits available micro-market and area band",
        "Target occupancy or acquisition within 3–12 months",
        "Direct corporate real estate lead or mandated advisor",
      ],
      disqualifiers: [
        "Below minimum floorplate/ticket size",
        "Speculative enquiries without authority or budget",
      ],
    },
    triggers: [
      "New city / GCC expansion or major hiring spree announced",
      "Series A–C funding creating urgent headcount space need",
      "Upcoming commercial lease expiry (6–12 months out)",
      "New manufacturing or fulfillment corridor opening",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "IPC & Channel Partner Network Outreach",
      "Google Search (High-Intent Keywords)",
    ],
    roles: ["Head of Corporate Real Estate / Workplace", "CFO / Admin Director", "VP Operations / Expansion", "IPC Tenant-Rep Director"],
    queries: [
      "\"expanding in\" OR \"new office\" metro city hiring 100 employees",
      "\"Global Capability Center\" OR \"regional hub\" announcement target city",
      "\"Head of Workplace\" OR \"Real Estate\" hiring corporate expansion",
    ],
    qualification: [
      "Area (sq ft / seats) and preferred micro-market confirmed",
      "Move-in timeline and lease tenure/budget range aligned",
      "Fit-out, power/loading, or ESG/LEED specs matched",
      "Site visit booked with decision stakeholder",
    ],
    objections: [
      {
        objection: "We still have 9 months left on our current lease.",
        response: "Map fit-out and negotiation lead times (typically 4–6 months) and offer a confidential micro-market rent & availability comp.",
      },
      {
        objection: "We only work through our global IPC broker.",
        response: "Provide a clean broker-protected asset dossier and coordinate directly with their appointed tenant-rep team.",
      },
    ],
    entryOffers: [
      "Custom micro-market availability, rent & fit-out benchmark deck",
      "Curated 3-property private site tour with test-fit floorplan",
      "Lease-versus-managed-office total occupancy cost comparison",
    ],
    metrics: [
      "Qualified site visits completed",
      "LOI / Term-sheet conversion rate",
      "Sq ft leased or units closed per quarter",
      "Pipeline weighted occupancy value",
    ],
    compliance: [
      "RERA registration, OC/CC status, and accurate carpet-vs-super-area disclosures",
      "No guaranteed rental yield or speculative appreciation promises",
      "DND / telecom & email consent compliance",
    ],
    stages: ["Expansion Signal Verified", "Requirement Brief", "Shortlist & Test-Fit", "Site Visit", "LOI / Term Sheet", "Lease / Deed Executed"],
  },
  {
    id: "hospitality",
    name: "Hospitality & Travel",
    shortName: "Hospitality",
    tagline: "Hotels, resorts, MICE venues, corporate travel, restaurants, and hospitality tech",
    keywords: [
      "hospitality",
      "hotel",
      "resort",
      "travel",
      "mice",
      "banquet",
      "restaurant",
      "catering",
      "tourism",
      "f&b",
      "venue",
      "corporate travel",
      "retreat",
    ],
    onboardingQuestions: [
      {
        id: "hosp_revenue_stream",
        step: "company",
        label: "Priority hospitality revenue stream to grow",
        placeholder: "Select your highest-priority segment",
        type: "select",
        options: [
          "Corporate room blocks & negotiated annual accounts",
          "MICE, offsites, conferences & wedding buyouts",
          "B2B travel agents, DMCs & OTA direct-booking shift",
          "Hospitality SaaS / F&B supply to hotels & chains",
        ],
      },
      {
        id: "hosp_inventory_seasons",
        step: "icp",
        label: "Key inventory, room/banquet capacity & shoulder seasons",
        placeholder: "e.g. 120 keys, 400-pax ballroom; focus on Mon–Thu corporate & May–Sep shoulder dates",
        type: "text",
      },
      {
        id: "hosp_amenities_creds",
        step: "proof",
        label: "Differentiators, ratings & hospitality compliance",
        placeholder: "e.g. 4.7★ Google/TripAdvisor, FSSAI, fire/safety certified, airport proximity, EV charging",
        type: "text",
      },
      {
        id: "hosp_booking_turnaround",
        step: "handoff",
        label: "Proposal & date-hold turnaround SLA for group RFPs",
        placeholder: "e.g. Custom MICE banquet & room-block quote within 4 business hours",
        type: "text",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. All-inclusive corporate offsites, annual corporate room rates, and 400-pax MICE venues",
        problemSolvedPlaceholder: "e.g. Mid-week occupancy gaps, high OTA commissions, and slow group RFP coordination",
        engagementModelDefault: "Corporate Contract / Event Block / Retainer",
      },
      icp: {
        targetIndustriesPlaceholder: "IT/Consulting Firms, Pharma Conferences, Event Agencies, Corporate Travel Desks, DMCs...",
        decisionMakersPlaceholder: "Head of Admin & Travel, HR / Events Lead, MICE Agency Director, Procurement Manager",
        qualifiersPlaceholder: "Frequent regional travel, quarterly team offsites (30+ pax), annual conference calendar",
        blockersPlaceholder: "Corporate travel policy rate caps, vendor onboarding, seasonal date conflicts",
      },
      signals: {
        buyingTriggersPlaceholder: "Quarterly sales kickoffs, annual pharma/tech conferences, new corporate office nearby, seasonal retreat planning",
        disqualifiersPlaceholder: "Single-room bargain hunters, unconfirmed dates with zero event budget",
      },
      proof: {
        caseStudiesPlaceholder: "Hosted 320-person annual tech leadership summit with 98% guest CSAT and zero AV downtime",
        certificationsPlaceholder: "FSSAI, star classification, fire/safety & sustainability certifications",
        complianceNote: "Quote transparent taxes, cancellation slabs, and blackout dates upfront.",
      },
      ads: {
        keywordsPlaceholder: "corporate offsite resort near [city], conference hotel 300 guests, corporate hotel rate program",
      },
      outbound: {
        complianceNote: "Avoid spammy consumer blasts; focus on B2B corporate travel, HR/events, and trade partners.",
      },
      handoff: {
        qualificationRule: "Planner confirms event/travel dates, guest or room-night volume, and requests a tailored venue/rate proposal.",
      },
    },
    icp: {
      industries: ["IT & Consulting Enterprises", "Pharma & Medical Associations", "MICE & Event Agencies", "Corporate Travel Management Companies (TMCs)"],
      geographies: ["Source Feeder Cities (2–5 hr drive/flight)", "Regional Corporate Parks", "Inbound Trade Corridors"],
      companySize: "200+ employee corporations or established MICE/DMC agencies",
      qualifiers: [
        "Recurring corporate room nights (50+/yr) or group events (30+ pax)",
        "Mid-week or shoulder-season booking potential",
        "Dedicated admin, HR, or event procurement owner",
      ],
      disqualifiers: [
        "Single leisure room enquiries (handled via direct booking engine)",
        "Events exceeding property capacity or outside licensed F&B scope",
      ],
    },
    triggers: [
      "Annual kickoff, dealer meet, or leadership offsite season (Q1/Q3/Q4)",
      "New enterprise campus or project office opening nearby",
      "Industry trade fair or association conference announced in region",
      "Corporate travel policy annual RFP renewal window",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "LinkedIn Executive Outreach",
      "MICE / TMC Partner Outreach",
      "Google Search (High-Intent Keywords)",
    ],
    roles: ["Admin & Corporate Travel Head", "HR / Employee Engagement & Events Lead", "MICE Agency Account Director", "Association Conference Chair"],
    queries: [
      "\"annual conference\" OR \"dealer meet\" target city corporate events",
      "\"corporate travel manager\" OR \"workplace events\" feeder city hiring",
      "MICE event management agency corporate offsites regional hub",
    ],
    qualification: [
      "Preferred dates, room nights, or banquet pax count confirmed",
      "Budget per delegate / room-night cap aligns with property ADR",
      "AV, F&B, and transport logistics feasible",
      "Recce / site inspection or corporate rate-card call booked",
    ],
    objections: [
      {
        objection: "We already have contracted hotels near our office.",
        response: "Position as their preferred offsite/MICE or overflow partner with complimentary meeting upgrades and flexible cancellation.",
      },
      {
        objection: "Online portals show cheaper rates.",
        response: "Highlight corporate value-adds (early check-in, breakfast, GST invoicing, flexible attrition, dedicated concierge) unavailable on OTAs.",
      },
    ],
    entryOffers: [
      "Complimentary venue recce & curated menu tasting for event planners",
      "Preferred mid-week corporate rate card with flexible cancellation",
      "Turnkey offsite package calculator (rooms + conference + AV + dining)",
    ],
    metrics: [
      "Qualified MICE / corporate RFPs per month",
      "Direct corporate room nights & mid-week occupancy lift",
      "RFP-to-confirmed-booking conversion rate",
      "Repeat corporate account & agency bookings",
    ],
    compliance: [
      "Transparent GST/tax, service charge, and attrition/cancellation terms",
      "FSSAI, fire safety, and liquor/event licensing accuracy",
      "Privacy protection for guest and corporate delegate lists",
    ],
    stages: ["Account / Event Identified", "Planner Discovery", "Tailored Proposal Sent", "Site Recce / Tasting", "Contract & Deposit", "Hosted & Repeat Account"],
  },
  {
    id: "wholesale",
    name: "Wholesale & B2B Distribution",
    shortName: "Wholesale",
    tagline: "Distributors, stockists, trade supply, B2B marketplaces, and bulk merchandise",
    keywords: [
      "wholesale",
      "distribut",
      "stockist",
      "dealer",
      "trade supply",
      "bulk",
      "b2b commerce",
      "importer",
      "exporter",
      "trading",
      "reseller",
      "merchandise",
      "fmcg distribution",
    ],
    onboardingQuestions: [
      {
        id: "wh_catalog_moq",
        step: "company",
        label: "SKU catalog depth, MOQ & case-pack rules",
        placeholder: "e.g. 450 industrial safety SKUs, MOQ ₹50,000 per order, 24h dispatch from 3 hubs",
        type: "text",
      },
      {
        id: "wh_buyer_tier",
        step: "icp",
        label: "Target trade buyer tier",
        placeholder: "Select your primary wholesale customer type",
        type: "select",
        options: [
          "Regional sub-distributors & stockists",
          "Multi-outlet retail chains & modern trade",
          "Institutional / HoReCa / corporate bulk buyers",
          "Export importers & private-label buyers",
        ],
      },
      {
        id: "wh_credit_fulfillment",
        step: "handoff",
        label: "Dispatch SLA, sample policy & trade credit boundaries",
        placeholder: "e.g. Same-day dispatch, paid sample kits credited on first PO, KYC before credit terms",
        type: "text",
      },
      {
        id: "wh_channel_conflict",
        step: "outbound",
        label: "Protected territories or exclusive dealers to exclude",
        placeholder: "e.g. Exclusive distributor in Gujarat — do not pitch direct retailers there",
        type: "textarea",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Direct factory-backed wholesale supply of certified electrical & industrial safety SKUs",
        problemSolvedPlaceholder: "e.g. Frequent stockouts, inconsistent quality, and slow restocking hurt dealer margins",
        engagementModelDefault: "Wholesale Trade Supply / Dealer Distribution",
      },
      icp: {
        targetIndustriesPlaceholder: "Retail Chains, Regional Stockists, Hardware Dealers, HoReCa Groups, Export Importers...",
        decisionMakersPlaceholder: "Category Buyer, Merchandising Head, Purchase Manager, Distributor Proprietor",
        qualifiersPlaceholder: "Active storefront/warehouse network, recurring monthly reorder cadence, GST/trade license",
        blockersPlaceholder: "Credit-period demands, shelf-space listing fees, exclusive territory overlaps",
      },
      signals: {
        buyingTriggersPlaceholder: "New store/branch openings, seasonal inventory build-up, competitor stockouts, trade fair sourcing",
        disqualifiersPlaceholder: "Single-unit retail consumers, buyers outside serviced territories, poor credit history",
      },
      proof: {
        caseStudiesPlaceholder: "99.1% fill-rate across 180 retail outlets with 48-hour replenishment turnaround",
        certificationsPlaceholder: "BIS, ISI, FSSAI, ISO 9001, authorized brand distributor letter",
        complianceNote: "Never promise unauthorized brand exclusivity or unapproved trade credit days.",
      },
      ads: {
        keywordsPlaceholder: "wholesale [product] supplier India, bulk distributor [category], private label exporter",
      },
      outbound: {
        complianceNote: "Respect existing exclusive territory agreements and MRP/MAP pricing policies.",
      },
      handoff: {
        qualificationRule: "Trade buyer confirms business license/store network, SKU category interest, and requests catalog/sample kit.",
      },
    },
    icp: {
      industries: ["Multi-Store Retail & Modern Trade", "Regional Distributors & Stockists", "Institutional & HoReCa Buyers", "Overseas Importers"],
      geographies: ["Serviced Domestic Regions", "Target Export Countries"],
      companySize: "Established trade buyers with recurring monthly reorder volume",
      qualifiers: [
        "Valid trade registration / GST / importer credentials",
        "Meets minimum order quantity (MOQ) and reorder cadence",
        "No conflict with exclusive regional dealers",
      ],
      disqualifiers: [
        "Individual retail/single-piece consumers",
        "Protected territories with exclusive existing distributors",
      ],
    },
    triggers: [
      "New retail outlet expansion or regional warehouse launch",
      "Pre-festive / seasonal inventory procurement window",
      "Exhibiting or sourcing at category trade fairs",
      "Supply disruption or margin squeeze from current wholesaler",
    ],
    channels: [
      "Personalized Founder / Advisor Email",
      "WhatsApp / Direct Trade Catalog Outreach (Permissioned)",
      "Trade Exhibition & Dealer Meet Outreach",
      "Dormant Enquiry & Past Proposal Reactivation",
    ],
    roles: ["Category Buyer / Merchandising Head", "Purchase Manager", "Distributor Owner / Managing Partner", "Import Sourcing Director"],
    queries: [
      "\"expanding stores\" OR \"new outlets\" retail chain target category",
      "importer OR distributor directory target product category",
      "trade expo exhibitor list wholesale buyers category",
    ],
    qualification: [
      "Category fit and recurring monthly volume verified",
      "Territory clear of exclusive channel conflict",
      "MOQ, fulfillment lead time, and KYC/payment terms accepted",
      "Sample kit or trial order agreed",
    ],
    objections: [
      {
        objection: "We already have suppliers and don't want to hold extra inventory.",
        response: "Start with top 5 fast-moving SKUs at low trial MOQ backed by guaranteed 48-hour replenishment.",
      },
      {
        objection: "We need 60–90 days credit from order one.",
        response: "Begin with prepaid/LC trial orders for the first 2 dispatches, unlocking tiered credit after KYC and reorder history.",
      },
    ],
    entryOffers: [
      "Curated trade catalog + margin/fill-rate comparison sheet",
      "Trial sample kit (credited against first wholesale PO)",
      "Top-10 fast-mover replenishment starter assortment",
    ],
    metrics: [
      "New active wholesale accounts opened",
      "Sample-to-first-PO conversion rate",
      "30/60/90-day reorder rate & average order value",
      "Fill rate & on-time dispatch SLA",
    ],
    compliance: [
      "Territory exclusivity and MAP/MRP brand policy enforcement",
      "Mandatory trade KYC, GST/tax, and product safety markings (BIS/FSSAI/CE)",
      "Accurate authorization claims for branded vs private-label goods",
    ],
    stages: ["Trade Account Verified", "Catalog & Margin Intro", "Sample / Assortment Review", "KYC & Trial PO", "First Dispatch", "Recurring Reorder Account"],
  },
  {
    id: "d2c_ecommerce",
    name: "D2C & E-Commerce",
    shortName: "D2C / E-Comm",
    tagline: "Direct-to-consumer brands, digital storefronts, omnichannel retail, and subscriptions",
    keywords: [
      "d2c",
      "ecommerce",
      "e-commerce",
      "shopify",
      "consumer brand",
      "direct to consumer",
      "retail brand",
      "marketplace",
      "amazon",
      "quick commerce",
      "subscription box",
      "apparel",
      "beauty",
      "wellness",
    ],
    onboardingQuestions: [
      {
        id: "d2c_growth_channel_mix",
        step: "company",
        label: "Primary sales channels & storefront stack",
        placeholder: "e.g. Shopify storefront + Amazon/Nykaa + Blinkit/Zepto quick-commerce",
        type: "text",
      },
      {
        id: "d2c_growth_priority",
        step: "company",
        label: "Primary GTM growth focus for Marvoz",
        placeholder: "Select your top growth objective",
        type: "select",
        options: [
          "Paid acquisition & conversion optimization (Meta/Google/Marketplace)",
          "B2B corporate gifting, bulk & retail channel expansion",
          "Retention, CRM lifecycle & subscription repeat lift",
          "Creator / affiliate & retail partner partnerships",
        ],
      },
      {
        id: "d2c_hero_skus",
        step: "icp",
        label: "Hero SKUs, bundle hooks & repeat purchase cadence",
        placeholder: "e.g. Flagship starter kit (30-day refill), 42% repeat at day 45",
        type: "text",
      },
      {
        id: "d2c_ad_compliance",
        step: "proof",
        label: "Category ad-policy & claim restrictions",
        placeholder: "e.g. FSSAI/ASCI compliant wellness claims; no before/after Meta policy violations",
        type: "textarea",
      },
    ],
    stepHints: {
      company: {
        primaryOfferPlaceholder: "e.g. Hero consumer product line scaling paid acquisition, retail partnerships, and corporate bulk orders",
        problemSolvedPlaceholder: "e.g. Rising CAC, flat repeat purchase rates, and over-reliance on single ad platforms squeeze contribution margin",
        engagementModelDefault: "D2C / Omnichannel E-Commerce",
      },
      icp: {
        targetIndustriesPlaceholder: "Target consumer cohorts + B2B retail stockists, corporate gifting desks, quick-commerce category buyers...",
        decisionMakersPlaceholder: "Consumers (paid/lifecycle) + Retail Category Buyers, Corporate Gifting/HR Leads, Creator Partners",
        qualifiersPlaceholder: "High-intent category shoppers, repeat-fit demographics, or multi-store/corporate bulk buyers",
        blockersPlaceholder: "Ad platform disapprovals, high COD/RTO returns, marketplace margin compression",
      },
      signals: {
        buyingTriggersPlaceholder: "Festive/seasonal gifting windows, category search spikes, retail assortment resets, creator trends",
        disqualifiersPlaceholder: "Unserviceable pin codes, high-RTO segments, non-compliant ad claims",
      },
      proof: {
        caseStudiesPlaceholder: "4.8★ across 2,400 verified reviews, 38% 60-day repeat rate, featured in 40+ specialty stores",
        certificationsPlaceholder: "FSSAI, dermatologically tested, organic/cruelty-free, BIS",
        complianceNote: "Follow ASCI/FTC/Meta/Google ad policies strictly; verify every review count and efficacy claim.",
      },
      ads: {
        keywordsPlaceholder: "buy [hero product] online, best [category] starter kit, corporate gifting [brand category]",
      },
      outbound: {
        complianceNote: "Use outbound strictly for B2B retail/corporate/creator partners; keep consumer messaging opt-in only.",
      },
      handoff: {
        qualificationRule: "Retail/corporate partner confirms order volume & listing criteria, or paid funnel hits qualified conversion event.",
      },
    },
    icp: {
      industries: ["High-Intent Consumer Cohorts", "Specialty Retail & Quick-Commerce", "Corporate Gifting & Employee Perks", "Creator / Affiliate Networks"],
      geographies: ["Serviceable Metro & Tier-1/2 Pin Codes", "Cross-Border D2C Markets"],
      companySize: "Direct consumers (paid/lifecycle) + mid-to-large B2B retail/gifting partners",
      qualifiers: [
        "Healthy unit economics after shipping, returns/RTO, and acquisition cost",
        "Verified review proof and clear hero-SKU differentiation",
        "Pixel, CAPI, and attribution hygiene in place",
      ],
      disqualifiers: [
        "Unprofitable discount-only cohorts with high return/RTO rates",
        "Unserviceable delivery regions or restricted ad categories",
      ],
    },
    triggers: [
      "Seasonal/festive buying and corporate gifting peaks",
      "Quick-commerce and specialty retail category resets",
      "High-intent search & competitor comparison demand",
      "Post-purchase replenishment window (30/45/60 days)",
    ],
    channels: [
      "Meta / YouTube Retargeting",
      "Google Search (High-Intent Keywords)",
      "Email / WhatsApp Lifecycle & Retention (Opt-in)",
      "B2B Retail, Quick-Commerce & Corporate Gifting Outreach",
    ],
    roles: ["End Consumer (Paid/Lifecycle)", "Retail / Quick-Commerce Category Manager", "Corporate HR / Gifting Lead", "Creator / Affiliate Partner"],
    queries: [
      "\"corporate gifting\" OR \"employee welcome kit\" HR admin procurement",
      "specialty retail chain OR quick commerce category manager onboarding brand",
      "high-intent product comparison search queries hero category",
    ],
    qualification: [
      "Attribution tracking (GA4, Meta CAPI, Google Ads) verified",
      "Landing page conversion and bundle AOV readiness checked",
      "For B2B/retail: minimum order quantity and margin structure aligned",
      "Creative and product claims cleared against platform policies",
    ],
    objections: [
      {
        objection: "Why buy direct when similar products are cheaper on marketplaces?",
        response: "Lead with exclusive starter bundles, verified freshness/authenticity guarantee, and first-order trial assurance.",
      },
      {
        objection: "Retail buyer worries the brand lacks consumer pull.",
        response: "Share verified review ratings, repeat purchase data, and regional digital demand/search volume.",
      },
    ],
    entryOffers: [
      "Hero starter bundle / trial pack with clear value anchor",
      "Corporate gifting sample box for HR/admin teams",
      "Retail sell-through pilot pack with co-marketing support",
    ],
    metrics: [
      "Blended MER / ROAS & CAC payback",
      "Landing-page conversion rate & AOV",
      "30/60/90-day repeat purchase & LTV",
      "B2B retail / corporate bulk orders closed",
    ],
    compliance: [
      "FTC / ASCI truth-in-advertising, influencer disclosure & verified review rules",
      "Meta/Google category ad policies (health, wellness, cosmetics)",
      "Strict opt-in consent for consumer email/SMS/WhatsApp marketing (DPDP/GDPR)",
    ],
    stages: ["Audience / Partner Qualified", "Offer / Creative Ready", "Traffic / Partner Outreach", "Sample / Conversion", "First Order / Listing", "Repeat & Retention"],
  },
] as const;

const PLAYBOOK_MAP: Readonly<Record<PlaybookId, IndustryPlaybook>> =
  Object.fromEntries(PLAYBOOKS.map((p) => [p.id, p])) as Record<
    PlaybookId,
    IndustryPlaybook
  >;

export function isPlaybookId(
  value: string | null | undefined,
): value is PlaybookId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(PLAYBOOK_MAP, value)
  );
}

export function getPlaybook(
  id: string | null | undefined,
): IndustryPlaybook | null {
  if (!isPlaybookId(id)) return null;
  return PLAYBOOK_MAP[id];
}

export function detectPlaybookFromText(text: string): PlaybookId | null {
  const hay = (text || "").toLowerCase().trim();
  if (!hay) return null;
  let bestId: PlaybookId | null = null;
  let bestScore = 0;

  for (const pb of PLAYBOOKS) {
    let score = 0;
    for (const kw of pb.keywords) {
      if (hay.includes(kw)) {
        score += kw.length >= 8 ? 3 : 2;
      }
    }
    if (hay.includes(pb.name.toLowerCase()) || hay.includes(pb.shortName.toLowerCase())) {
      score += 5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = pb.id;
    }
  }
  return bestScore > 0 ? bestId : null;
}

function dedupeStrings(lists: ReadonlyArray<readonly string[]>, max = 30): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export function composePlaybooks(
  primaryId: PlaybookId,
  secondaryIds: readonly PlaybookId[] = [],
): ComposedPlaybook {
  const primary = PLAYBOOK_MAP[primaryId];
  const uniqueSecondaries: PlaybookId[] = [];
  for (const sid of secondaryIds) {
    if (sid !== primaryId && isPlaybookId(sid) && !uniqueSecondaries.includes(sid)) {
      uniqueSecondaries.push(sid);
    }
  }
  const all = [primary, ...uniqueSecondaries.map((id) => PLAYBOOK_MAP[id])];

  const seenQ = new Set<string>();
  const questions: PlaybookQuestion[] = [];
  for (const pb of all) {
    for (const q of pb.onboardingQuestions) {
      if (seenQ.has(q.id)) continue;
      seenQ.add(q.id);
      questions.push(q);
    }
  }

  const seenObj = new Set<string>();
  const objections: PlaybookObjection[] = [];
  for (const pb of all) {
    for (const obj of pb.objections) {
      const key = obj.objection.toLowerCase();
      if (seenObj.has(key)) continue;
      seenObj.add(key);
      objections.push({ ...obj });
    }
  }

  return {
    primaryId,
    secondaryIds: uniqueSecondaries,
    label: all.map((p) => p.shortName).join(" + "),
    onboardingQuestions: questions,
    stepHints: primary.stepHints,
    icp: {
      industries: dedupeStrings(all.map((p) => p.icp.industries)),
      geographies: dedupeStrings(all.map((p) => p.icp.geographies)),
      companySize: primary.icp.companySize,
      qualifiers: dedupeStrings(all.map((p) => p.icp.qualifiers)),
      disqualifiers: dedupeStrings(all.map((p) => p.icp.disqualifiers)),
    },
    triggers: dedupeStrings(all.map((p) => p.triggers)),
    channels: dedupeStrings(all.map((p) => p.channels)),
    roles: dedupeStrings(all.map((p) => p.roles)),
    queries: dedupeStrings(all.map((p) => p.queries)),
    qualification: dedupeStrings(all.map((p) => p.qualification)),
    objections,
    entryOffers: dedupeStrings(all.map((p) => p.entryOffers)),
    metrics: dedupeStrings(all.map((p) => p.metrics)),
    compliance: dedupeStrings(all.map((p) => p.compliance)),
    stages: [...primary.stages],
  };
}
