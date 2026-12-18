export const vendorCategories = [
  "email_finder",
  "email_verifier",
  "people_contact",
  "company_firmographics",
  "technographics",
  "signals_intent",
] as const;
export type VendorCategory = (typeof vendorCategories)[number];

export const VENDOR_CATEGORY_LABELS: Record<VendorCategory, string> = {
  email_finder: "Work Email Finders",
  email_verifier: "SMTP & Deliverability Verifiers",
  people_contact: "People, LinkedIn & Direct Dials",
  company_firmographics: "Company Firmographics & Registries",
  technographics: "Technographics, Traffic & DNS",
  signals_intent: "Buying Signals, Hiring, News & Patents",
};

export const freeConnectorIds = [
  "free_dns_deliverability",
  "free_ats_jobs",
  "free_public_signals",
] as const;
export type FreeConnectorId = (typeof freeConnectorIds)[number];

export interface FreeConnectorFieldDef {
  key: string;
  label: string;
  outputType: "boolean" | "text" | "number" | "url";
}

export interface FreePublicConnectorDef {
  id: FreeConnectorId;
  label: string;
  shortName: string;
  description: string;
  primaryOutputType: "boolean" | "text" | "number" | "url";
  defaultOutputFields: FreeConnectorFieldDef[];
}

export const FREE_PUBLIC_CONNECTORS: FreePublicConnectorDef[] = [
  {
    id: "free_dns_deliverability",
    label: "DNS, MX, Mail Host & Tech Stack ($0)",
    shortName: "DNS & Tech Stack ($0)",
    description:
      "Resolves live MX/TXT DNS records, mail provider (Google Workspace, Microsoft 365, etc.), SPF/DMARC health, and 40+ website stack fingerprints at $0 cost.",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "has_mx", label: "MX Ready", outputType: "boolean" },
      { key: "mail_provider", label: "Mail Host", outputType: "text" },
      {
        key: "spf_dmarc_status",
        label: "Email Auth",
        outputType: "text",
      },
      {
        key: "detected_stack",
        label: "Detected Tech Stack",
        outputType: "text",
      },
    ],
  },
  {
    id: "free_ats_jobs",
    label: "Greenhouse & Lever Live Hiring ($0)",
    shortName: "Live ATS Jobs ($0)",
    description:
      "Queries public Greenhouse & Lever job boards for open engineering, manufacturing, or product roles matching campaign buyers.",
    primaryOutputType: "number",
    defaultOutputFields: [
      { key: "ats_provider", label: "ATS Platform", outputType: "text" },
      {
        key: "matching_roles",
        label: "Relevant Open Roles",
        outputType: "text",
      },
      { key: "careers_url", label: "Public Job Board URL", outputType: "url" },
    ],
  },
  {
    id: "free_public_signals",
    label: "GitHub & Public Tech Mentions ($0)",
    shortName: "GitHub & Public Signals ($0)",
    description:
      "Checks GitHub organizations and Hacker News public engineering mentions to spot active hardware/software build velocity at $0.",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "github_org_url", label: "GitHub Org", outputType: "url" },
      { key: "public_repos", label: "Public Repos", outputType: "number" },
      {
        key: "community_mentions",
        label: "Recent Tech Mentions",
        outputType: "text",
      },
    ],
  },
];

export type VendorAuthPlacement =
  | { placement: "header"; name: string; prefix?: string }
  | { placement: "query"; name: string }
  | { placement: "body"; name: string }
  | { placement: "none" };

export interface VendorOutputFieldDef {
  key: string;
  label: string;
  path: string;
  outputType: "boolean" | "text" | "number" | "url";
}

export interface VendorCatalogEntry {
  id: string;
  name: string;
  category: VendorCategory;
  website: string;
  description: string;
  envVar: string;
  estimatedUsdPerCall: number;
  method: "GET" | "POST";
  urlTemplate: string;
  auth: VendorAuthPlacement;
  headers?: Record<string, string>;
  bodyTemplate?: string;
  testUrl?: string;
  testMethod?: "GET" | "POST";
  primaryPath: string;
  fallbackPaths?: string[];
  primaryOutputType: "boolean" | "text" | "number" | "url";
  defaultOutputFields: VendorOutputFieldDef[];
}

export const DEFAULT_EMAIL_FINDER_ORDER = [
  "hunter",
  "apollo",
  "prospeo",
  "findymail",
  "leadmagic",
  "anymailfinder",
  "tomba",
  "snov",
  "dropcontact",
  "icypeas",
] as const;

export const DEFAULT_EMAIL_VERIFIER_ORDER = [
  "zerobounce",
  "millionverifier",
  "neverbounce",
  "emailable",
  "bouncer",
  "kickbox",
  "clearout",
  "reoon",
  "debounce",
] as const;

export const VENDOR_CATALOG: VendorCatalogEntry[] = [
  // =========================================================================
  // 1. Work Email Finders (16 vendors)
  // =========================================================================
  {
    id: "hunter",
    name: "Hunter.io",
    category: "email_finder",
    website: "https://hunter.io",
    description: "Find and verify executive work emails by domain + full name.",
    envVar: "HUNTER_API_KEY",
    estimatedUsdPerCall: 0.015,
    method: "GET",
    urlTemplate:
      "https://api.hunter.io/v2/email-finder?domain={{domain}}&first_name={{first_name}}&last_name={{last_name}}",
    auth: { placement: "query", name: "api_key" },
    testUrl: "https://api.hunter.io/v2/account",
    testMethod: "GET",
    primaryPath: "data.email",
    fallbackPaths: ["data.emails.0.value"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "email_score",
        label: "Confidence Score",
        path: "data.score",
        outputType: "number",
      },
      {
        key: "email_status",
        label: "Hunter Status",
        path: "data.verification.status",
        outputType: "text",
      },
    ],
  },
  {
    id: "apollo",
    name: "Apollo.io",
    category: "email_finder",
    website: "https://www.apollo.io",
    description: "Match contacts and work emails from Apollo's B2B directory.",
    envVar: "APOLLO_API_KEY",
    estimatedUsdPerCall: 0.015,
    method: "POST",
    urlTemplate: "https://api.apollo.io/api/v1/people/match",
    auth: { placement: "header", name: "x-api-key" },
    bodyTemplate:
      '{"first_name":"{{first_name}}","last_name":"{{last_name}}","domain":"{{domain}}","reveal_personal_emails":false}',
    testUrl: "https://api.apollo.io/api/v1/auth/health",
    testMethod: "GET",
    primaryPath: "person.email",
    fallbackPaths: ["people.0.email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "person_title",
        label: "Matched Title",
        path: "person.title",
        outputType: "text",
      },
      {
        key: "email_status",
        label: "Apollo Status",
        path: "person.email_status",
        outputType: "text",
      },
    ],
  },
  {
    id: "prospeo",
    name: "Prospeo",
    category: "email_finder",
    website: "https://prospeo.io",
    description: "High-accuracy LinkedIn and domain email finder.",
    envVar: "PROSPEO_API_KEY",
    estimatedUsdPerCall: 0.012,
    method: "POST",
    urlTemplate: "https://api.prospeo.io/email-finder",
    auth: { placement: "header", name: "X-KEY" },
    bodyTemplate:
      '{"first_name":"{{first_name}}","last_name":"{{last_name}}","company":"{{domain}}"}',
    testUrl: "https://api.prospeo.io/account-information",
    testMethod: "POST",
    primaryPath: "response.email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "email_status",
        label: "Prospeo Status",
        path: "response.email_status",
        outputType: "text",
      },
      {
        key: "email_type",
        label: "Address Type",
        path: "response.email_type",
        outputType: "text",
      },
    ],
  },
  {
    id: "findymail",
    name: "Findymail",
    category: "email_finder",
    website: "https://www.findymail.com",
    description: "Verified B2B email discovery with built-in SMTP validation.",
    envVar: "FINDYMAIL_API_KEY",
    estimatedUsdPerCall: 0.015,
    method: "POST",
    urlTemplate: "https://app.findymail.com/api/search/name",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"name":"{{full_name}}","domain":"{{domain}}"}',
    primaryPath: "contact.email",
    fallbackPaths: ["email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "contact_name",
        label: "Matched Name",
        path: "contact.name",
        outputType: "text",
      },
    ],
  },
  {
    id: "dropcontact",
    name: "Dropcontact",
    category: "email_finder",
    website: "https://www.dropcontact.com",
    description: "GDPR-compliant algorithmic B2B email & company enrichment.",
    envVar: "DROPCONTACT_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "POST",
    urlTemplate: "https://api.dropcontact.io/batch",
    auth: { placement: "header", name: "X-Access-Token" },
    bodyTemplate:
      '{"data":[{"first_name":"{{first_name}}","last_name":"{{last_name}}","website":"{{domain}}"}],"siren":false}',
    primaryPath: "data.0.email.0.email",
    fallbackPaths: ["request_id"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "qualification",
        label: "Dropcontact Qual",
        path: "data.0.email.0.qualification",
        outputType: "text",
      },
    ],
  },
  {
    id: "snov",
    name: "Snov.io",
    category: "email_finder",
    website: "https://snov.io",
    description:
      "Domain email search and prospect enrichment via Bearer token.",
    envVar: "SNOV_ACCESS_TOKEN",
    estimatedUsdPerCall: 0.012,
    method: "POST",
    urlTemplate: "https://api.snov.io/v1/get-emails-from-name",
    auth: { placement: "body", name: "access_token" },
    bodyTemplate:
      '{"firstName":"{{first_name}}","lastName":"{{last_name}}","domain":"{{domain}}"}',
    primaryPath: "data.emails.0.email",
    fallbackPaths: ["email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "email_status",
        label: "Snov Status",
        path: "data.emails.0.emailStatus",
        outputType: "text",
      },
    ],
  },
  {
    id: "leadmagic",
    name: "LeadMagic",
    category: "email_finder",
    website: "https://leadmagic.io",
    description:
      "Pay-only-on-valid-email enrichment with catch-all resolution.",
    envVar: "LEADMAGIC_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "POST",
    urlTemplate: "https://api.leadmagic.io/email-finder",
    auth: { placement: "header", name: "X-API-Key" },
    bodyTemplate:
      '{"first_name":"{{first_name}}","last_name":"{{last_name}}","domain":"{{domain}}"}',
    testUrl: "https://api.leadmagic.io/credits",
    testMethod: "POST",
    primaryPath: "email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "email_status",
        label: "Verification Status",
        path: "status",
        outputType: "text",
      },
      {
        key: "mx_provider",
        label: "MX Provider",
        path: "mx_provider",
        outputType: "text",
      },
    ],
  },
  {
    id: "icypeas",
    name: "Icypeas",
    category: "email_finder",
    website: "https://www.icypeas.com",
    description: "Catch-all friendly B2B email finder for EU/US markets.",
    envVar: "ICYPEAS_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "POST",
    urlTemplate: "https://app.icypeas.com/api/email-search",
    auth: { placement: "header", name: "Authorization" },
    bodyTemplate:
      '{"firstname":"{{first_name}}","lastname":"{{last_name}}","domainOrCompany":"{{domain}}"}',
    primaryPath: "item.results.emails.0.email",
    fallbackPaths: ["item.status"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "certainty",
        label: "Certainty",
        path: "item.results.emails.0.certainty",
        outputType: "text",
      },
    ],
  },
  {
    id: "anymailfinder",
    name: "Anymail finder",
    category: "email_finder",
    website: "https://anymailfinder.com",
    description:
      "Server-verified corporate email finder (charged only on hits).",
    envVar: "ANYMAILFINDER_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "POST",
    urlTemplate: "https://api.anymailfinder.com/v5.0/search/person.json",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"full_name":"{{full_name}}","domain":"{{domain}}"}',
    primaryPath: "results.email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "validation",
        label: "Validation Class",
        path: "results.validation",
        outputType: "text",
      },
    ],
  },
  {
    id: "voilanorbert",
    name: "VoilaNorbert",
    category: "email_finder",
    website: "https://www.voilanorbert.com",
    description: "Classic corporate email finder and verification API.",
    envVar: "VOILANORBERT_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "POST",
    urlTemplate: "https://api.voilanorbert.com/2018-01-08/search/name",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"name":"{{full_name}}","domain":"{{domain}}"}',
    primaryPath: "email.email",
    fallbackPaths: ["email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "score",
        label: "Confidence Score",
        path: "email.score",
        outputType: "number",
      },
    ],
  },
  {
    id: "tomba",
    name: "Tomba",
    category: "email_finder",
    website: "https://tomba.io",
    description: "Domain email discovery and company contact search.",
    envVar: "TOMBA_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate:
      "https://api.tomba.io/v1/email-finder?domain={{domain}}&first_name={{first_name}}&last_name={{last_name}}",
    auth: { placement: "header", name: "X-Tomba-Key" },
    testUrl: "https://api.tomba.io/v1/me",
    testMethod: "GET",
    primaryPath: "data.email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "score",
        label: "Confidence Score",
        path: "data.score",
        outputType: "number",
      },
    ],
  },
  {
    id: "skrapp",
    name: "Skrapp.io",
    category: "email_finder",
    website: "https://skrapp.io",
    description: "B2B contact email finder by executive name + company domain.",
    envVar: "SKRAPP_API_KEY",
    estimatedUsdPerCall: 0.012,
    method: "GET",
    urlTemplate:
      "https://api.skrapp.io/api/v2/find?firstName={{first_name}}&lastName={{last_name}}&domain={{domain}}",
    auth: { placement: "header", name: "X-Access-Key" },
    primaryPath: "email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "accuracy",
        label: "Accuracy",
        path: "accuracy",
        outputType: "number",
      },
    ],
  },
  {
    id: "getprospect",
    name: "GetProspect",
    category: "email_finder",
    website: "https://getprospect.com",
    description: "B2B email lookup paired with company domain filtering.",
    envVar: "GETPROSPECT_API_KEY",
    estimatedUsdPerCall: 0.012,
    method: "GET",
    urlTemplate:
      "https://api.getprospect.com/public/v1/insights/contact?name={{full_name}}&company={{domain}}",
    auth: { placement: "header", name: "apiKey" },
    primaryPath: "email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "title",
        label: "Job Title",
        path: "position",
        outputType: "text",
      },
    ],
  },
  {
    id: "minelead",
    name: "Minelead",
    category: "email_finder",
    website: "https://minelead.io",
    description:
      "Lightweight pay-as-you-go email finder for SMB/mid-market domains.",
    envVar: "MINELEAD_API_KEY",
    estimatedUsdPerCall: 0.008,
    method: "GET",
    urlTemplate:
      "https://api.minelead.io/v1/finder/?domain={{domain}}&first_name={{first_name}}&last_name={{last_name}}",
    auth: { placement: "query", name: "key" },
    primaryPath: "email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "confidence",
        label: "Confidence",
        path: "confidence",
        outputType: "number",
      },
    ],
  },
  {
    id: "enrow",
    name: "Enrow",
    category: "email_finder",
    website: "https://www.enrow.io",
    description: "Waterfall-grade European & US work email discovery API.",
    envVar: "ENROW_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "POST",
    urlTemplate: "https://api.enrow.io/email/find/single",
    auth: { placement: "header", name: "x-api-key" },
    bodyTemplate: '{"fullname":"{{full_name}}","company_domain":"{{domain}}"}',
    primaryPath: "email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "status",
        label: "Enrow Status",
        path: "qualification",
        outputType: "text",
      },
    ],
  },
  {
    id: "fullenrich",
    name: "FullEnrich",
    category: "email_finder",
    website: "https://fullenrich.com",
    description: "Meta-waterfall API aggregating 15+ contact data vendors.",
    envVar: "FULLENRICH_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "POST",
    urlTemplate: "https://app.fullenrich.com/api/v1/contact/enrich/bulk",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate:
      '{"name":"Marvoz Lookup","datas":[{"firstname":"{{first_name}}","lastname":"{{last_name}}","domain":"{{domain}}","enrich_fields":["contact.emails"]}]}',
    primaryPath: "enrichment_id",
    fallbackPaths: ["data.0.contact_info.most_probable_work_email.email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "phone",
        label: "Phone",
        path: "data.0.contact_info.most_probable_phone.number",
        outputType: "text",
      },
    ],
  },

  // =========================================================================
  // 2. SMTP & Deliverability Verifiers (12 vendors)
  // =========================================================================
  {
    id: "zerobounce",
    name: "ZeroBounce",
    category: "email_verifier",
    website: "https://www.zerobounce.net",
    description:
      "Enterprise SMTP validation, catch-all detection & abuse flagging.",
    envVar: "ZEROBOUNCE_API_KEY",
    estimatedUsdPerCall: 0.006,
    method: "GET",
    urlTemplate: "https://api.zerobounce.net/v2/validate?email={{email}}",
    auth: { placement: "query", name: "api_key" },
    testUrl: "https://api.zerobounce.net/v2/getcredits",
    testMethod: "GET",
    primaryPath: "status",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "sub_status",
        label: "Sub-Status",
        path: "sub_status",
        outputType: "text",
      },
      {
        key: "smtp_provider",
        label: "SMTP Host",
        path: "smtp_provider",
        outputType: "text",
      },
    ],
  },
  {
    id: "millionverifier",
    name: "MillionVerifier",
    category: "email_verifier",
    website: "https://www.millionverifier.com",
    description: "Ultra-low-cost real-time SMTP email verification.",
    envVar: "MILLIONVERIFIER_API_KEY",
    estimatedUsdPerCall: 0.002,
    method: "GET",
    urlTemplate:
      "https://api.millionverifier.com/api/v3/?email={{email}}&timeout=10",
    auth: { placement: "query", name: "api" },
    primaryPath: "result",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "quality", label: "Quality", path: "quality", outputType: "text" },
      {
        key: "free_mail",
        label: "Free Provider",
        path: "free",
        outputType: "boolean",
      },
    ],
  },
  {
    id: "neverbounce",
    name: "NeverBounce",
    category: "email_verifier",
    website: "https://neverbounce.com",
    description: "Real-time SMTP check returning valid/invalid/catchall flags.",
    envVar: "NEVERBOUNCE_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate:
      "https://api.neverbounce.com/v4.2/single/check?email={{email}}",
    auth: { placement: "query", name: "key" },
    testUrl: "https://api.neverbounce.com/v4.2/account/info",
    testMethod: "GET",
    primaryPath: "result",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "flags", label: "Flags", path: "flags", outputType: "text" },
    ],
  },
  {
    id: "debounce",
    name: "DeBounce",
    category: "email_verifier",
    website: "https://debounce.io",
    description: "Fast single-email SMTP, disposable, and role-account filter.",
    envVar: "DEBOUNCE_API_KEY",
    estimatedUsdPerCall: 0.002,
    method: "GET",
    urlTemplate: "https://api.debounce.io/v1/?email={{email}}",
    auth: { placement: "query", name: "api" },
    primaryPath: "debounce.result",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "reason",
        label: "Reason",
        path: "debounce.reason",
        outputType: "text",
      },
      {
        key: "send_transactional",
        label: "Safe to Send",
        path: "debounce.send_transactional",
        outputType: "text",
      },
    ],
  },
  {
    id: "emailable",
    name: "Emailable",
    category: "email_verifier",
    website: "https://emailable.com",
    description: "High-speed deliverability scoring with accept-all reasoning.",
    envVar: "EMAILABLE_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate: "https://api.emailable.com/v1/verify?email={{email}}",
    auth: { placement: "query", name: "apiKey" },
    testUrl: "https://api.emailable.com/v1/account",
    testMethod: "GET",
    primaryPath: "state",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "score",
        label: "Deliverability Score",
        path: "score",
        outputType: "number",
      },
      { key: "reason", label: "Reason", path: "reason", outputType: "text" },
    ],
  },
  {
    id: "bouncer",
    name: "Bouncer",
    category: "email_verifier",
    website: "https://www.usebouncer.com",
    description: "EU-hosted GDPR-strict email verifier with toxicity check.",
    envVar: "BOUNCER_API_KEY",
    estimatedUsdPerCall: 0.004,
    method: "GET",
    urlTemplate: "https://api.usebouncer.com/v1.1/email/verify?email={{email}}",
    auth: { placement: "header", name: "x-api-key" },
    testUrl: "https://api.usebouncer.com/v1.1/credits",
    testMethod: "GET",
    primaryPath: "status",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "reason", label: "Reason", path: "reason", outputType: "text" },
    ],
  },
  {
    id: "kickbox",
    name: "Kickbox",
    category: "email_verifier",
    website: "https://kickbox.com",
    description: "Deliverability verification & Sendex reputation scoring.",
    envVar: "KICKBOX_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate: "https://api.kickbox.com/v2/verify?email={{email}}",
    auth: { placement: "query", name: "apikey" },
    primaryPath: "result",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "sendex",
        label: "Sendex Score",
        path: "sendex",
        outputType: "number",
      },
      { key: "reason", label: "Reason", path: "reason", outputType: "text" },
    ],
  },
  {
    id: "clearout",
    name: "Clearout",
    category: "email_verifier",
    website: "https://clearout.io",
    description: "Guaranteed SMTP validation and catch-all risk classifier.",
    envVar: "CLEAROUT_API_KEY",
    estimatedUsdPerCall: 0.004,
    method: "POST",
    urlTemplate: "https://api.clearout.io/v2/email_verify/instant",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"email":"{{email}}"}',
    primaryPath: "data.status",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "safe_to_send",
        label: "Safe to Send",
        path: "data.safe_to_send",
        outputType: "text",
      },
    ],
  },
  {
    id: "mailgun_validate",
    name: "Mailgun Validate",
    category: "email_verifier",
    website: "https://www.mailgun.com/products/inbox/email-validation/",
    description: "Mailgun MX, mailbox verification & typo risk scoring.",
    envVar: "MAILGUN_API_KEY",
    estimatedUsdPerCall: 0.008,
    method: "GET",
    urlTemplate:
      "https://api.mailgun.net/v4/address/validate?address={{email}}",
    auth: { placement: "header", name: "Authorization", prefix: "Basic " },
    primaryPath: "result",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "risk", label: "Risk Level", path: "risk", outputType: "text" },
    ],
  },
  {
    id: "abstract_email",
    name: "Abstract Email Validation",
    category: "email_verifier",
    website:
      "https://www.abstractapi.com/api/email-verification-validation-api",
    description: "Developer-friendly SMTP + MX + quality score lookup.",
    envVar: "ABSTRACT_EMAIL_API_KEY",
    estimatedUsdPerCall: 0.004,
    method: "GET",
    urlTemplate: "https://emailvalidation.abstractapi.com/v1/?email={{email}}",
    auth: { placement: "query", name: "api_key" },
    primaryPath: "deliverability",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "quality_score",
        label: "Quality Score",
        path: "quality_score",
        outputType: "number",
      },
    ],
  },
  {
    id: "verifalia",
    name: "Verifalia",
    category: "email_verifier",
    website: "https://verifalia.com",
    description: "High-accuracy multi-pass SMTP email verification.",
    envVar: "VERIFALIA_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "POST",
    urlTemplate: "https://api.verifalia.com/v2.5/email-validations",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"entries":[{"inputData":"{{email}}"}]}',
    primaryPath: "entries.data.0.classification",
    fallbackPaths: ["overview.status"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "status",
        label: "Verifalia Status",
        path: "entries.data.0.status",
        outputType: "text",
      },
    ],
  },
  {
    id: "reoon",
    name: "Reoon Email Verifier",
    category: "email_verifier",
    website: "https://www.reoon.com",
    description:
      "Fast B2B inbox verifier optimized for Microsoft 365 & Google.",
    envVar: "REOON_API_KEY",
    estimatedUsdPerCall: 0.002,
    method: "GET",
    urlTemplate:
      "https://emailverifier.reoon.com/api/v1/verify?email={{email}}&mode=power",
    auth: { placement: "query", name: "key" },
    testUrl: "https://emailverifier.reoon.com/api/v1/check-account-balance",
    testMethod: "GET",
    primaryPath: "status",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "is_safe_to_send",
        label: "Safe to Send",
        path: "is_safe_to_send",
        outputType: "boolean",
      },
    ],
  },

  // =========================================================================
  // 3. People, LinkedIn & Direct Dials (16 vendors)
  // =========================================================================
  {
    id: "pdl_person",
    name: "People Data Labs (Person)",
    category: "people_contact",
    website: "https://www.peopledatalabs.com",
    description:
      "Rich person career history, LinkedIn profile, and role seniority.",
    envVar: "PDL_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "GET",
    urlTemplate:
      "https://api.peopledatalabs.com/v5/person/enrich?name={{full_name}}&company={{domain}}&profile={{linkedin_url}}",
    auth: { placement: "header", name: "X-Api-Key" },
    primaryPath: "data.job_title",
    fallbackPaths: ["data.work_email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "linkedin_url",
        label: "LinkedIn Profile",
        path: "data.linkedin_url",
        outputType: "url",
      },
      {
        key: "work_email",
        label: "PDL Email",
        path: "data.work_email",
        outputType: "text",
      },
    ],
  },
  {
    id: "lusha",
    name: "Lusha",
    category: "people_contact",
    website: "https://www.lusha.com",
    description: "Direct phone numbers and verified B2B decision-maker emails.",
    envVar: "LUSHA_API_KEY",
    estimatedUsdPerCall: 0.12,
    method: "GET",
    urlTemplate:
      "https://api.lusha.com/person?firstName={{first_name}}&lastName={{last_name}}&company={{domain}}",
    auth: { placement: "header", name: "api_key" },
    testUrl: "https://api.lusha.com/account/usage",
    testMethod: "GET",
    primaryPath: "data.emailAddresses.0.email",
    fallbackPaths: ["data.phoneNumbers.0.internationalNumber"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "direct_phone",
        label: "Direct Phone",
        path: "data.phoneNumbers.0.internationalNumber",
        outputType: "text",
      },
      {
        key: "job_title",
        label: "Lusha Title",
        path: "data.jobTitle",
        outputType: "text",
      },
    ],
  },
  {
    id: "rocketreach",
    name: "RocketReach",
    category: "people_contact",
    website: "https://rocketreach.co",
    description: "Lookup executive emails, direct phones, and social URLs.",
    envVar: "ROCKETREACH_API_KEY",
    estimatedUsdPerCall: 0.08,
    method: "GET",
    urlTemplate:
      "https://api.rocketreach.co/api/v2/person/lookup?name={{full_name}}&current_employer={{company}}&linkedin_url={{linkedin_url}}",
    auth: { placement: "header", name: "Api-Key" },
    testUrl: "https://api.rocketreach.co/api/v2/account",
    testMethod: "GET",
    primaryPath: "current_work_email",
    fallbackPaths: ["emails.0.email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "phone",
        label: "Direct Phone",
        path: "phones.0.number",
        outputType: "text",
      },
      {
        key: "title",
        label: "Current Title",
        path: "current_title",
        outputType: "text",
      },
    ],
  },
  {
    id: "contactout",
    name: "ContactOut",
    category: "people_contact",
    website: "https://contactout.com",
    description: "LinkedIn profile to verified work email and phone lookup.",
    envVar: "CONTACTOUT_API_KEY",
    estimatedUsdPerCall: 0.06,
    method: "GET",
    urlTemplate:
      "https://api.contactout.com/v1/people/linkedin?profile={{linkedin_url}}",
    auth: { placement: "header", name: "token" },
    primaryPath: "profile.work_email.0",
    fallbackPaths: ["profile.email.0"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "phone",
        label: "Phone Number",
        path: "profile.phone.0",
        outputType: "text",
      },
    ],
  },
  {
    id: "kaspr",
    name: "Kaspr",
    category: "people_contact",
    website: "https://www.kaspr.io",
    description: "EU & North America LinkedIn phone and work email enrichment.",
    envVar: "KASPR_API_KEY",
    estimatedUsdPerCall: 0.08,
    method: "POST",
    urlTemplate: "https://api.developers.kaspr.io/profile/linkedin",
    auth: { placement: "header", name: "authorization", prefix: "Bearer " },
    bodyTemplate:
      '{"id":"{{linkedin_url}}","name":"{{full_name}}","dataToGet":["phone","workEmail"]}',
    primaryPath: "profile.professionalEmail",
    fallbackPaths: ["profile.phone"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "phone",
        label: "Mobile / Direct Dial",
        path: "profile.phone",
        outputType: "text",
      },
    ],
  },
  {
    id: "cognism",
    name: "Cognism",
    category: "people_contact",
    website: "https://www.cognism.com",
    description:
      "GDPR-checked US/EMEA diamond-verified direct dials and contacts.",
    envVar: "COGNISM_API_KEY",
    estimatedUsdPerCall: 0.15,
    method: "POST",
    urlTemplate: "https://app.cognism.com/api/search/contact/redeem",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate:
      '{"firstName":"{{first_name}}","lastName":"{{last_name}}","domain":"{{domain}}"}',
    primaryPath: "results.0.email.address",
    fallbackPaths: ["results.0.mobilePhoneNumbers.0.number"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "mobile_phone",
        label: "Mobile Number",
        path: "results.0.mobilePhoneNumbers.0.number",
        outputType: "text",
      },
    ],
  },
  {
    id: "zoominfo",
    name: "ZoomInfo",
    category: "people_contact",
    website: "https://www.zoominfo.com",
    description: "Enterprise contact & org-chart enrichment (BYOK JWT/token).",
    envVar: "ZOOMINFO_API_KEY",
    estimatedUsdPerCall: 0.18,
    method: "POST",
    urlTemplate: "https://api.zoominfo.com/enrich/contact",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate:
      '{"matchPersonInput":[{"fullName":"{{full_name}}","companyName":"{{company}}","companyWebsite":"{{domain}}"}],"outputFields":["firstName","lastName","jobTitle","email","directPhone"]}',
    primaryPath: "data.result.0.data.0.email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "direct_phone",
        label: "Direct Phone",
        path: "data.result.0.data.0.directPhone",
        outputType: "text",
      },
    ],
  },
  {
    id: "seamless",
    name: "Seamless.AI",
    category: "people_contact",
    website: "https://seamless.ai",
    description: "Real-time AI contact search & mobile number research.",
    envVar: "SEAMLESS_API_KEY",
    estimatedUsdPerCall: 0.08,
    method: "POST",
    urlTemplate: "https://api.seamless.ai/api/client/v1/contacts/search",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"name":"{{full_name}}","domain":"{{domain}}"}',
    primaryPath: "contacts.0.email",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "phone",
        label: "Phone",
        path: "contacts.0.phone",
        outputType: "text",
      },
    ],
  },
  {
    id: "signalhire",
    name: "SignalHire",
    category: "people_contact",
    website: "https://www.signalhire.com",
    description: "Candidate and executive contact phone + email discovery.",
    envVar: "SIGNALHIRE_API_KEY",
    estimatedUsdPerCall: 0.08,
    method: "POST",
    urlTemplate: "https://www.signalhire.com/api/v1/candidate/search",
    auth: { placement: "header", name: "apikey" },
    bodyTemplate: '{"items":["{{linkedin_url}}"]}',
    primaryPath: "requestId",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "status",
        label: "Lookup Status",
        path: "status",
        outputType: "text",
      },
    ],
  },
  {
    id: "pipl",
    name: "Pipl",
    category: "people_contact",
    website: "https://pipl.com",
    description:
      "Identity graph resolution across social handles, names & emails.",
    envVar: "PIPL_API_KEY",
    estimatedUsdPerCall: 0.1,
    method: "GET",
    urlTemplate:
      "https://api.pipl.com/search/?first_name={{first_name}}&last_name={{last_name}}&email={{email}}",
    auth: { placement: "query", name: "key" },
    primaryPath: "person.emails.0.address",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "job",
        label: "Primary Job",
        path: "person.jobs.0.display",
        outputType: "text",
      },
    ],
  },
  {
    id: "fullcontact",
    name: "FullContact",
    category: "people_contact",
    website: "https://www.fullcontact.com",
    description:
      "Identity resolution converting email/domain to executive bios.",
    envVar: "FULLCONTACT_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "POST",
    urlTemplate: "https://api.fullcontact.com/v3/person.enrich",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"email":"{{email}}","fullName":"{{full_name}}"}',
    primaryPath: "fullName",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "linkedin",
        label: "LinkedIn",
        path: "linkedin",
        outputType: "url",
      },
      { key: "title", label: "Title", path: "title", outputType: "text" },
    ],
  },
  {
    id: "proxycurl",
    name: "Proxycurl",
    category: "people_contact",
    website: "https://nubela.co/proxycurl",
    description: "Structured LinkedIn Person & Company profile data API.",
    envVar: "PROXYCURL_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate:
      "https://nubela.co/proxycurl/api/v2/linkedin?url={{linkedin_url}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "headline",
    primaryOutputType: "text",
    defaultOutputFields: [
      { key: "city", label: "Location", path: "city", outputType: "text" },
      {
        key: "connections",
        label: "Connections",
        path: "connections",
        outputType: "number",
      },
    ],
  },
  {
    id: "scrapin",
    name: "ScrapIn",
    category: "people_contact",
    website: "https://www.scrapin.io",
    description:
      "Real-time LinkedIn profile, follower, and company headcount API.",
    envVar: "SCRAPIN_API_KEY",
    estimatedUsdPerCall: 0.015,
    method: "GET",
    urlTemplate:
      "https://api.scrapin.io/enrichment/profile?linkedInUrl={{linkedin_url}}",
    auth: { placement: "query", name: "apikey" },
    primaryPath: "person.headline",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "location",
        label: "Location",
        path: "person.location",
        outputType: "text",
      },
      {
        key: "followers",
        label: "Followers",
        path: "person.followerCount",
        outputType: "number",
      },
    ],
  },
  {
    id: "reversecontact",
    name: "Reverse Contact",
    category: "people_contact",
    website: "https://www.reversecontact.com",
    description:
      "Reverse-enrich any corporate email into full LinkedIn profile.",
    envVar: "REVERSECONTACT_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate: "https://api.reversecontact.com/enrichment?email={{email}}",
    auth: { placement: "query", name: "apikey" },
    primaryPath: "person.linkedInUrl",
    primaryOutputType: "url",
    defaultOutputFields: [
      {
        key: "headline",
        label: "Headline",
        path: "person.headline",
        outputType: "text",
      },
    ],
  },
  {
    id: "swordfish",
    name: "Swordfish AI",
    category: "people_contact",
    website: "https://swordfish.ai",
    description:
      "Cell phone & personal/business email finder across technical profiles.",
    envVar: "SWORDFISH_API_KEY",
    estimatedUsdPerCall: 0.09,
    method: "POST",
    urlTemplate: "https://api.swordfish.ai/api/v1/person",
    auth: { placement: "header", name: "apiKey" },
    bodyTemplate:
      '{"firstName":"{{first_name}}","lastName":"{{last_name}}","company":"{{company}}"}',
    primaryPath: "person.phones.0.phone",
    fallbackPaths: ["person.emails.0.email"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "email",
        label: "Email",
        path: "person.emails.0.email",
        outputType: "text",
      },
    ],
  },
  {
    id: "forager",
    name: "Forager.ai",
    category: "people_contact",
    website: "https://www.forager.ai",
    description: "High-accuracy LinkedIn contact, title & phone lookup API.",
    envVar: "FORAGER_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "POST",
    urlTemplate: "https://api-v1.forager.ai/api/datastorage/v1/person_lookup/",
    auth: { placement: "header", name: "X-API-KEY" },
    bodyTemplate: '{"linkedin_public_id":"{{linkedin_url}}"}',
    primaryPath: "headline",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "work_email",
        label: "Email",
        path: "emails.0",
        outputType: "text",
      },
    ],
  },

  // =========================================================================
  // 4. Company Firmographics & Registries (16 vendors)
  // =========================================================================
  {
    id: "pdl_company",
    name: "People Data Labs (Company)",
    category: "company_firmographics",
    website: "https://www.peopledatalabs.com",
    description:
      "Company headcount, industry, founded year, HQ & LinkedIn URL.",
    envVar: "PDL_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "GET",
    urlTemplate:
      "https://api.peopledatalabs.com/v5/company/enrich?website={{domain}}",
    auth: { placement: "header", name: "X-Api-Key" },
    primaryPath: "summary",
    fallbackPaths: ["industry"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employee_count",
        label: "Headcount",
        path: "employee_count",
        outputType: "number",
      },
      {
        key: "industry",
        label: "Industry",
        path: "industry",
        outputType: "text",
      },
      {
        key: "hq_country",
        label: "HQ Country",
        path: "location.country",
        outputType: "text",
      },
    ],
  },
  {
    id: "apollo_org",
    name: "Apollo Organization",
    category: "company_firmographics",
    website: "https://www.apollo.io",
    description:
      "Apollo firmographics, revenue estimates, headcount & department splits.",
    envVar: "APOLLO_API_KEY",
    estimatedUsdPerCall: 0.015,
    method: "GET",
    urlTemplate:
      "https://api.apollo.io/api/v1/organizations/enrich?domain={{domain}}",
    auth: { placement: "header", name: "x-api-key" },
    testUrl: "https://api.apollo.io/api/v1/auth/health",
    testMethod: "GET",
    primaryPath: "organization.short_description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Employees",
        path: "organization.estimated_num_employees",
        outputType: "number",
      },
      {
        key: "industry",
        label: "Industry",
        path: "organization.industry",
        outputType: "text",
      },
    ],
  },
  {
    id: "clearbit_company",
    name: "Clearbit (Breeze Intelligence)",
    category: "company_firmographics",
    website: "https://clearbit.com",
    description: "Industry taxonomy, tags, employee metrics, and tech stack.",
    envVar: "CLEARBIT_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "GET",
    urlTemplate:
      "https://company.clearbit.com/v2/companies/find?domain={{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Employees",
        path: "metrics.employees",
        outputType: "number",
      },
      {
        key: "sector",
        label: "Sector",
        path: "category.industry",
        outputType: "text",
      },
    ],
  },
  {
    id: "diffbot",
    name: "Diffbot Knowledge Graph",
    category: "company_firmographics",
    website: "https://www.diffbot.com",
    description:
      "AI-crawled knowledge graph of global B2B manufacturers & tech.",
    envVar: "DIFFBOT_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate:
      "https://kg.diffbot.com/kg/v3/enhance?type=Organization&url={{domain}}&name={{company}}",
    auth: { placement: "query", name: "token" },
    primaryPath: "data.0.entity.description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Employees",
        path: "data.0.entity.nbEmployees",
        outputType: "number",
      },
      {
        key: "revenue",
        label: "Est. Revenue",
        path: "data.0.entity.revenue.value",
        outputType: "number",
      },
    ],
  },
  {
    id: "ocean",
    name: "Ocean.io",
    category: "company_firmographics",
    website: "https://www.ocean.io",
    description: "Lookalike B2B company discovery & niche industrial keywords.",
    envVar: "OCEAN_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "POST",
    urlTemplate: "https://api.ocean.io/v2/enrich/company",
    auth: { placement: "header", name: "x-api-token" },
    bodyTemplate: '{"domain":"{{domain}}"}',
    primaryPath: "company.description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "size",
        label: "Company Size",
        path: "company.companySize",
        outputType: "text",
      },
      {
        key: "industries",
        label: "Industries",
        path: "company.industries",
        outputType: "text",
      },
    ],
  },
  {
    id: "coresignal",
    name: "Coresignal",
    category: "company_firmographics",
    website: "https://coresignal.com",
    description:
      "Public workforce analytics, department growth & employee counts.",
    envVar: "CORESIGNAL_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "GET",
    urlTemplate:
      "https://api.coresignal.com/cdapi/v1/linkedin/company/collect/{{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Headcount",
        path: "employees_count",
        outputType: "number",
      },
      {
        key: "specialties",
        label: "Specialties",
        path: "specialities",
        outputType: "text",
      },
    ],
  },
  {
    id: "crustdata",
    name: "Crustdata",
    category: "company_firmographics",
    website: "https://crustdata.com",
    description:
      "Real-time headcount growth, web traffic & R&D hiring velocity.",
    envVar: "CRUSTDATA_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "GET",
    urlTemplate:
      "https://api.crustdata.com/screener/company?company_domain={{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Token " },
    primaryPath: "0.company_name",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "headcount",
        label: "Headcount",
        path: "0.headcount",
        outputType: "number",
      },
      {
        key: "growth_6m",
        label: "6M Growth %",
        path: "0.headcount_growth_6m_percent",
        outputType: "number",
      },
    ],
  },
  {
    id: "crunchbase",
    name: "Crunchbase",
    category: "company_firmographics",
    website: "https://www.crunchbase.com",
    description: "Venture funding rounds, investors, acquisitions & HQ data.",
    envVar: "CRUNCHBASE_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "POST",
    urlTemplate: "https://api.crunchbase.com/api/v4/searches/organizations",
    auth: { placement: "header", name: "X-cb-user-key" },
    bodyTemplate:
      '{"field_ids":["identifier","short_description","funding_total","num_employees_enum"],"query":[{"type":"predicate","field_id":"website_url","operator_id":"contains","values":["{{domain}}"]}],"limit":1}',
    primaryPath: "entities.0.properties.short_description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "funding_usd",
        label: "Total Funding USD",
        path: "entities.0.properties.funding_total.value_usd",
        outputType: "number",
      },
      {
        key: "employees_band",
        label: "Employees Band",
        path: "entities.0.properties.num_employees_enum",
        outputType: "text",
      },
    ],
  },
  {
    id: "dealroom",
    name: "Dealroom.co",
    category: "company_firmographics",
    website: "https://dealroom.co",
    description: "Global startup, deep-tech, hardware & EU funding database.",
    envVar: "DEALROOM_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "POST",
    urlTemplate: "https://api.dealroom.co/api/v2/companies",
    auth: { placement: "header", name: "Authorization", prefix: "Basic " },
    bodyTemplate:
      '{"fields":"name,tagline,total_funding,employees","must":{"website_domain":"{{domain}}"}}',
    primaryPath: "items.0.tagline",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "funding",
        label: "Total Funding",
        path: "items.0.total_funding",
        outputType: "number",
      },
    ],
  },
  {
    id: "harmonic",
    name: "Harmonic.ai",
    category: "company_firmographics",
    website: "https://www.harmonic.ai",
    description:
      "Stealth & early-stage founder, funding & traction intelligence.",
    envVar: "HARMONIC_API_KEY",
    estimatedUsdPerCall: 0.05,
    method: "POST",
    urlTemplate: "https://api.harmonic.ai/companies?website_domain={{domain}}",
    auth: { placement: "header", name: "apikey" },
    primaryPath: "description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "stage",
        label: "Funding Stage",
        path: "stage",
        outputType: "text",
      },
      {
        key: "headcount",
        label: "Headcount",
        path: "headcount",
        outputType: "number",
      },
    ],
  },
  {
    id: "brandfetch",
    name: "Brandfetch",
    category: "company_firmographics",
    website: "https://brandfetch.com",
    description:
      "Clean official brand description, social links, HQ & logo data.",
    envVar: "BRANDFETCH_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate: "https://api.brandfetch.io/v2/brands/{{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "company_name",
        label: "Verified Brand Name",
        path: "name",
        outputType: "text",
      },
      {
        key: "industries",
        label: "Industry Tags",
        path: "company.industries",
        outputType: "text",
      },
    ],
  },
  {
    id: "abstract_company",
    name: "Abstract Company Enrichment",
    category: "company_firmographics",
    website: "https://www.abstractapi.com/api/company-enrichment",
    description: "Fast affordable firmographics, SIC/NAICS & annual revenue.",
    envVar: "ABSTRACT_COMPANY_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate:
      "https://companyenrichment.abstractapi.com/v1/?domain={{domain}}",
    auth: { placement: "query", name: "api_key" },
    primaryPath: "industry",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Employees",
        path: "employees_count",
        outputType: "number",
      },
      { key: "country", label: "Country", path: "country", outputType: "text" },
    ],
  },
  {
    id: "companyenrich",
    name: "CompanyEnrich",
    category: "company_firmographics",
    website: "https://companyenrich.com",
    description: "Low-cost B2B domain firmographics, keywords & social URLs.",
    envVar: "COMPANYENRICH_API_KEY",
    estimatedUsdPerCall: 0.008,
    method: "GET",
    urlTemplate:
      "https://api.companyenrich.com/companies/enrich?domain={{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "employees",
        label: "Employees",
        path: "employees",
        outputType: "text",
      },
      {
        key: "linkedin_url",
        label: "Company LinkedIn",
        path: "socials.linkedin_url",
        outputType: "url",
      },
    ],
  },
  {
    id: "thecompaniesapi",
    name: "The Companies API",
    category: "company_firmographics",
    website: "https://www.thecompaniesapi.com",
    description:
      "Firmographics, business model & detected SaaS/hardware categories.",
    envVar: "THECOMPANIESAPI_TOKEN",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate: "https://api.thecompaniesapi.com/v2/companies/{{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Basic " },
    primaryPath: "about.description",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "total_employees",
        label: "Employees Band",
        path: "about.totalEmployees",
        outputType: "text",
      },
      {
        key: "industry",
        label: "Primary Industry",
        path: "about.industry",
        outputType: "text",
      },
    ],
  },
  {
    id: "opencorporates",
    name: "OpenCorporates Registry",
    category: "company_firmographics",
    website: "https://opencorporates.com",
    description:
      "Official corporate incorporation filings, directors & jurisdiction.",
    envVar: "OPENCORPORATES_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate:
      "https://api.opencorporates.com/v0.4/companies/search?q={{company}}&per_page=1",
    auth: { placement: "query", name: "api_token" },
    primaryPath: "results.companies.0.company.current_status",
    fallbackPaths: ["results.companies.0.company.jurisdiction_code"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "jurisdiction",
        label: "Jurisdiction",
        path: "results.companies.0.company.jurisdiction_code",
        outputType: "text",
      },
      {
        key: "registry_url",
        label: "Registry Record",
        path: "results.companies.0.company.opencorporates_url",
        outputType: "url",
      },
    ],
  },
  {
    id: "gleif_lei",
    name: "GLEIF Global LEI Registry",
    category: "company_firmographics",
    website: "https://www.gleif.org",
    description:
      "Global Legal Entity Identifier verification (works with/without token).",
    envVar: "GLEIF_API_KEY",
    estimatedUsdPerCall: 0,
    method: "GET",
    urlTemplate:
      "https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]={{company}}&page[size]=1",
    auth: { placement: "none" },
    primaryPath: "data.0.attributes.entity.legalName.name",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "lei_code",
        label: "LEI Code",
        path: "data.0.id",
        outputType: "text",
      },
      {
        key: "country",
        label: "Legal Country",
        path: "data.0.attributes.entity.legalAddress.country",
        outputType: "text",
      },
    ],
  },

  // =========================================================================
  // 5. Technographics, Traffic & DNS (8 vendors)
  // =========================================================================
  {
    id: "builtwith",
    name: "BuiltWith",
    category: "technographics",
    website: "https://builtwith.com",
    description:
      "Full website hardware, e-commerce, analytics & SaaS technology profile.",
    envVar: "BUILTWITH_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "GET",
    urlTemplate: "https://api.builtwith.com/v21/api.json?LOOKUP={{domain}}",
    auth: { placement: "query", name: "KEY" },
    primaryPath: "Results.0.Result.Paths.0.Technologies",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "spend_usd",
        label: "Est. Monthly Tech Spend",
        path: "Results.0.Result.Spend",
        outputType: "number",
      },
    ],
  },
  {
    id: "wappalyzer",
    name: "Wappalyzer",
    category: "technographics",
    website: "https://www.wappalyzer.com",
    description:
      "Live technology stack lookup across frameworks, CRMs & IoT tooling.",
    envVar: "WAPPALYZER_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate:
      "https://api.wappalyzer.com/v2/lookup/?urls=https://{{domain}}",
    auth: { placement: "header", name: "x-api-key" },
    primaryPath: "0.technologies",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "tech_count",
        label: "Stack Count",
        path: "0.technologies.length",
        outputType: "number",
      },
    ],
  },
  {
    id: "whatruns",
    name: "WhatRuns",
    category: "technographics",
    website: "https://www.whatruns.com",
    description: "Quick technology detection across web & analytics stacks.",
    envVar: "WHATRUNS_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "POST",
    urlTemplate: "https://www.whatruns.com/api/v1/get_site_apps",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"hostname":"{{domain}}"}',
    primaryPath: "apps",
    primaryOutputType: "text",
    defaultOutputFields: [],
  },
  {
    id: "storeleads",
    name: "Store Leads",
    category: "technographics",
    website: "https://storeleads.app",
    description:
      "D2C / hardware storefront traffic, shipping carriers & SKU counts.",
    envVar: "STORELEADS_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate: "https://storeleads.app/json/api/v1/all/domain/{{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "domain.platform",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "monthly_visits",
        label: "Est. Monthly Visits",
        path: "domain.estimated_visits",
        outputType: "number",
      },
    ],
  },
  {
    id: "similarweb",
    name: "Similarweb",
    category: "technographics",
    website: "https://www.similarweb.com",
    description:
      "Monthly web traffic, top countries & buyer engagement trends.",
    envVar: "SIMILARWEB_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "GET",
    urlTemplate:
      "https://api.similarweb.com/v1/website/{{domain}}/total-traffic-and-engagement/visits?granularity=monthly&main_domain_only=false",
    auth: { placement: "query", name: "api_key" },
    primaryPath: "visits.0.visits",
    primaryOutputType: "number",
    defaultOutputFields: [
      {
        key: "global_rank",
        label: "Global Rank",
        path: "meta.request.domain",
        outputType: "text",
      },
    ],
  },
  {
    id: "semrush",
    name: "Semrush Domain Analytics",
    category: "technographics",
    website: "https://www.semrush.com",
    description:
      "Organic search traffic, ad keywords & paid search spend estimates.",
    envVar: "SEMRUSH_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "GET",
    urlTemplate:
      "https://api.semrush.com/?type=domain_ranks&export_columns=Dn,Rk,Or,Ot,Oc,Ad,At,Ac&domain={{domain}}&database=us",
    auth: { placement: "query", name: "key" },
    primaryPath: "rawText",
    primaryOutputType: "text",
    defaultOutputFields: [],
  },
  {
    id: "ahrefs",
    name: "Ahrefs Domain Rating",
    category: "technographics",
    website: "https://ahrefs.com",
    description: "Domain authority, backlink health & organic search traffic.",
    envVar: "AHREFS_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "GET",
    urlTemplate:
      "https://api.ahrefs.com/v3/site-explorer/domain-rating?target={{domain}}",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    primaryPath: "domain_rating.domain_rating",
    primaryOutputType: "number",
    defaultOutputFields: [
      {
        key: "ahrefs_rank",
        label: "Ahrefs Rank",
        path: "domain_rating.ahrefs_rank",
        outputType: "number",
      },
    ],
  },
  {
    id: "securitytrails",
    name: "SecurityTrails DNS",
    category: "technographics",
    website: "https://securitytrails.com",
    description:
      "Historical DNS records, mail servers & infrastructure subdomains.",
    envVar: "SECURITYTRAILS_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate: "https://api.securitytrails.com/v1/domain/{{domain}}",
    auth: { placement: "header", name: "APIKEY" },
    testUrl: "https://api.securitytrails.com/v1/ping",
    testMethod: "GET",
    primaryPath: "alexa_rank",
    fallbackPaths: ["hostname"],
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "mx_hosts",
        label: "MX Hosts",
        path: "current_dns.mx.values",
        outputType: "text",
      },
    ],
  },

  // =========================================================================
  // 6. Buying Signals, Hiring, News & Patents (10 vendors)
  // =========================================================================
  {
    id: "predictleads",
    name: "PredictLeads",
    category: "signals_intent",
    website: "https://predictleads.com",
    description:
      "B2B buying signals: job openings, product launches, partnerships & tech.",
    envVar: "PREDICTLEADS_API_KEY",
    estimatedUsdPerCall: 0.04,
    method: "GET",
    urlTemplate:
      "https://predictleads.com/api/v3/companies/{{domain}}/job_openings?limit=5",
    auth: { placement: "header", name: "X-Api-Key" },
    primaryPath: "data.0.attributes.title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "signal_url",
        label: "Signal Source",
        path: "data.0.attributes.url",
        outputType: "url",
      },
    ],
  },
  {
    id: "theirstack",
    name: "TheirStack",
    category: "signals_intent",
    website: "https://theirstack.com",
    description:
      "Tech stack signals mined across live global job descriptions.",
    envVar: "THEIRSTACK_API_KEY",
    estimatedUsdPerCall: 0.03,
    method: "POST",
    urlTemplate: "https://api.theirstack.com/v1/jobs/search",
    auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
    bodyTemplate: '{"company_domain_or":["{{domain}}"],"limit":5}',
    primaryPath: "data.0.job_title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "tech_slugs",
        label: "Hiring Tech Stack",
        path: "data.0.technology_slugs",
        outputType: "text",
      },
      {
        key: "job_url",
        label: "Job Link",
        path: "data.0.url",
        outputType: "url",
      },
    ],
  },
  {
    id: "fantastic_jobs",
    name: "Fantastic Jobs API",
    category: "signals_intent",
    website: "https://fantastic.jobs",
    description:
      "Aggregated ATS career postings across Greenhouse, Lever & Ashby.",
    envVar: "FANTASTIC_JOBS_API_KEY",
    estimatedUsdPerCall: 0.02,
    method: "GET",
    urlTemplate:
      "https://active-jobs-db.p.rapidapi.com/active-ats-7d?organization_filter={{company}}",
    auth: { placement: "header", name: "x-rapidapi-key" },
    primaryPath: "0.title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "job_url",
        label: "Job Posting URL",
        path: "0.url",
        outputType: "url",
      },
    ],
  },
  {
    id: "newsapi",
    name: "NewsAPI.org",
    category: "signals_intent",
    website: "https://newsapi.org",
    description:
      "Global press announcements, product launches & trade show coverage.",
    envVar: "NEWSAPI_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate:
      'https://newsapi.org/v2/everything?q="{{company}}"&sortBy=publishedAt&pageSize=3',
    auth: { placement: "header", name: "X-Api-Key" },
    primaryPath: "articles.0.title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "article_url",
        label: "Latest News Link",
        path: "articles.0.url",
        outputType: "url",
      },
      {
        key: "published_at",
        label: "Published Date",
        path: "articles.0.publishedAt",
        outputType: "text",
      },
    ],
  },
  {
    id: "gnews",
    name: "GNews API",
    category: "signals_intent",
    website: "https://gnews.io",
    description:
      "Clean press & regional trade news headlines for target companies.",
    envVar: "GNEWS_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate: 'https://gnews.io/api/v4/search?q="{{company}}"&max=3',
    auth: { placement: "query", name: "apikey" },
    primaryPath: "articles.0.title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "news_url",
        label: "News URL",
        path: "articles.0.url",
        outputType: "url",
      },
    ],
  },
  {
    id: "newscatcher",
    name: "NewsCatcher",
    category: "signals_intent",
    website: "https://www.newscatcherapi.com",
    description: "High-signal B2B press & expansion announcements filter.",
    envVar: "NEWSCATCHER_API_KEY",
    estimatedUsdPerCall: 0.01,
    method: "GET",
    urlTemplate:
      'https://api.newscatcherapi.com/v2/search?q="{{company}}"&page_size=3',
    auth: { placement: "header", name: "x-api-key" },
    primaryPath: "articles.0.title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "news_url",
        label: "News URL",
        path: "articles.0.link",
        outputType: "url",
      },
    ],
  },
  {
    id: "patentsview",
    name: "USPTO PatentsView",
    category: "signals_intent",
    website: "https://patentsview.org",
    description: "Hardware, IoT & manufacturing R&D patents filed in the US.",
    envVar: "PATENTSVIEW_API_KEY",
    estimatedUsdPerCall: 0,
    method: "GET",
    urlTemplate:
      'https://search.patentsview.org/api/v1/patent/?q={"_text_any":{"assignees.assignee_organization":"{{company}}"}}&o={"size":3}',
    auth: { placement: "header", name: "X-Api-Key" },
    primaryPath: "patents.0.patent_title",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "patent_date",
        label: "Grant Date",
        path: "patents.0.patent_date",
        outputType: "text",
      },
    ],
  },
  {
    id: "zenrows",
    name: "ZenRows Scraper",
    category: "signals_intent",
    website: "https://www.zenrows.com",
    description:
      "Anti-bot protected page scraping for JS-heavy product portals.",
    envVar: "ZENROWS_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate: "https://api.zenrows.com/v1/?url={{website}}&js_render=true",
    auth: { placement: "query", name: "apikey" },
    primaryPath: "rawText",
    primaryOutputType: "text",
    defaultOutputFields: [],
  },
  {
    id: "scrapingbee",
    name: "ScrapingBee",
    category: "signals_intent",
    website: "https://www.scrapingbee.com",
    description:
      "Headless browser scraping for difficult manufacturer catalogs.",
    envVar: "SCRAPINGBEE_API_KEY",
    estimatedUsdPerCall: 0.005,
    method: "GET",
    urlTemplate:
      "https://app.scrapingbee.com/api/v1/?url={{website}}&render_js=true",
    auth: { placement: "query", name: "api_key" },
    primaryPath: "rawText",
    primaryOutputType: "text",
    defaultOutputFields: [],
  },
  {
    id: "apify",
    name: "Apify Actor Runner",
    category: "signals_intent",
    website: "https://apify.com",
    description:
      "Trigger serverless scrapers for G2, LinkedIn, Trade Shows & Maps.",
    envVar: "APIFY_API_TOKEN",
    estimatedUsdPerCall: 0.02,
    method: "POST",
    urlTemplate:
      "https://api.apify.com/v2/acts/apify~website-content-crawler/run-sync-get-dataset-items",
    auth: { placement: "query", name: "token" },
    bodyTemplate: '{"startUrls":[{"url":"{{website}}"}],"maxCrawlPages":3}',
    testUrl: "https://api.apify.com/v2/users/me",
    testMethod: "GET",
    primaryPath: "0.text",
    primaryOutputType: "text",
    defaultOutputFields: [
      {
        key: "title",
        label: "Page Title",
        path: "0.metadata.title",
        outputType: "text",
      },
    ],
  },
];

export function getCatalogVendor(
  vendorId: string,
): VendorCatalogEntry | undefined {
  return VENDOR_CATALOG.find((v) => v.id === vendorId);
}
