export type Grade = "A+" | "A" | "B+" | "B" | "C+" | "C" | "D" | "F";

export type CategoryKey =
  | "websiteInfo"
  | "security"
  | "digitalFootprint"
  | "socialFootprint"
  | "digitalAge";

export interface AnalysisRequest {
  query: string;
  competitors?: string[];
  discover?: boolean;
  visual?: boolean;
  vision?: boolean;
  rescanOf?: string;
}

export interface ResolvedTarget {
  input: string;
  domain: string;
  rootDomain: string;
  url: string;
  companyName: string;
  resolvedFromName: boolean;
}

export type ProgressStepId =
  | "resolving"
  | "b2b_check"
  | "analyzing_info"
  | "analyzing_security"
  | "analyzing_footprint"
  | "analyzing_social"
  | "analyzing_age"
  | "analyzing_web_research"
  | "analyzing_competitors"
  | "visual"
  | "ai_scoring"
  | "complete"
  | "error";

export interface ProgressEvent {
  step: ProgressStepId;
  status: "running" | "done" | "warn" | "error";
  message: string;
  reportId?: string;
  error?: string;
}

export interface KeyPageProbe {
  path: string;
  url: string;
  exists: boolean;
  status: number | null;
}

export interface BrokenLinkSample {
  url: string;
  status: number | null;
  ok: boolean;
}

export interface WebsiteInfoResult {
  contentSource?: "direct" | "firecrawl";
  brandName?: string;
  reachable: boolean;
  statusCode: number | null;
  finalUrl: string;
  error?: string;
  title: string;
  metaDescription: string;
  canonical: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  h1: string[];
  h2: string[];
  h3Count: number;
  heroText: string;
  bodyTextSample: string;
  aboutPageText: string;
  wordCount: number;
  totalImages: number;
  imagesWithAlt: number;
  altCoveragePct: number;
  keyPages: KeyPageProbe[];
  internalLinkSample: BrokenLinkSample[];
  funnel: {
    primaryCtas: string[];
    hasDemoCta: boolean;
    hasTrialCta: boolean;
    hasContactCta: boolean;
    hasPublicPricing: boolean;
    bookingTools: string[];
    chatTools: string[];
    formCount: number;
    maxFormFields: number;
    embeddedFormTools?: string[];
    interactiveDemoTools?: string[];
    ctaIntentTier?: "High-Intent" | "Consultative" | "Passive" | "Missing";
    frictionLevel?: "Low" | "Moderate" | "High";
  };
  trust: {
    hasCaseStudies: boolean;
    hasCustomerLogos: boolean;
    reviewBadges: string[];
    complianceMarkers: string[];
    hasTrustCenter: boolean;
    hasTestimonials: boolean;
  };
  growth: {
    careersPageExists: boolean;
    atsTools: string[];
    hiringFocus?:
      "GTM & Sales" | "Engineering & Product" | "Balanced" | "Unverified";
  };
}

export interface SecurityHeaderCheck {
  name: string;
  present: boolean;
  value: string;
  recommended: string;
  severity: "high" | "medium" | "low";
}

export interface SecurityResult {
  isHttps: boolean;
  redirectsToHttps: boolean;
  tls: {
    valid: boolean;
    issuer: string;
    validTo: string;
    daysRemaining: number | null;
    protocol: string;
    error?: string;
  };
  headers: SecurityHeaderCheck[];
  emailDeliverability: {
    mxRecords: string[];
    mxProvider: string;
    hasSpf: boolean;
    spfRecord: string;
    dnsUnknown?: string[];
    spfEstimate?: number;
    spfIncomplete?: boolean;
    spfLookupCount?: number;
    spfStrictness?:
      "strict" | "softfail" | "neutral" | "permissive" | "invalid" | "missing";
    hasDmarc: boolean;
    dmarcRecord: string;
    dmarcPolicy: "none" | "quarantine" | "reject" | "missing";
    dmarcHasReporting?: boolean;
    dmarcPct?: number | null;
    dmarcSubdomainPolicy?: string;
    dkimSelectorsFound: string[];
    hasMtaSts?: boolean;
    hasBimi?: boolean;
  };
  dnsTechStack?: string[];
  error?: string;
}

export interface AiCrawlerStatus {
  bot: string;
  allowed: boolean;
  rule: string;
}

export interface SubdomainProbe {
  subdomain: string;
  host: string;
  resolves: boolean;
}

export interface ContentVelocity {
  latestUpdateDate: string | null;
  daysSinceLastUpdate: number | null;
  updatesLast90Days: number;
  totalDatedUrls: number;
  hasRssFeed: boolean;
  status:
    | "Active (<30d)"
    | "Moderate (30-90d)"
    | "Stale (90-180d)"
    | "Dormant (180d+)"
    | "Unknown";
}

export interface DigitalFootprintResult {
  hasRobotsTxt: boolean;
  hasSitemapXml: boolean;
  hasLlmsTxt: boolean;
  aiCrawlers: AiCrawlerStatus[];
  jsonLdTypes: string[];
  martech: {
    crmAndMap: string[];
    analytics: string[];
    adPixels: string[];
    hostingCdn: string[];
    cmsAndFramework: string[];
    abmAndIntent?: string[];
    consentAndCompliance?: string[];
  };
  aiReadiness?: {
    ssrReadable: boolean;
    hasEntityGraph: boolean;
    allowedBotsCount: number;
    totalBotsChecked: number;
  };
  subdomains: SubdomainProbe[];
  ctSubdomains?: string[];
  contentVelocity?: ContentVelocity;
  error?: string;
}

export interface SocialProfile {
  external?: boolean;
  sourceUrl?: string;
  platform:
    | "LinkedIn"
    | "X / Twitter"
    | "YouTube"
    | "GitHub"
    | "Instagram"
    | "Facebook";
  url: string;
  handle: string;
  status:
    | "verified"
    | "discovered"
    | "bot_protected"
    | "unreachable"
    | "missing"
    | "unknown";
  statusCode: number | null;
  note: string;
}

export interface MarketAuthorityProfile {
  platform: string;
  url: string;
  title: string;
  ratingOrDetail?: string;
}

export interface SocialFootprintResult {
  profiles: SocialProfile[];
  detectedCount: number;
  hasLinkedIn: boolean;
  linkedCount?: number;
  linkedInOnSite?: boolean;
  checkedAt?: string;
  handleConsistency: "consistent" | "mixed" | "insufficient_data";
  notes: string[];
  linkedInSnippet?: {
    followers?: string;
    summary?: string;
  };
  githubOrg?: {
    publicRepos: number;
    followers?: number;
    blogDomainVerified: boolean;
  };
  founderLedSignal?: {
    detected: boolean;
    leaderName?: string;
    leaderUrl?: string;
  };
  reviewDirectories?: MarketAuthorityProfile[];
}

export interface DigitalAgeResult {
  rdapAvailable: boolean;
  registeredAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
  registrar: string | null;
  domainAgeYears: number | null;
  waybackAvailable: boolean;
  earliestArchiveDate: string | null;
  archiveAgeYears: number | null;
  maturityTier:
    | "Emerging (<2y)"
    | "Growth (2–5y)"
    | "Established (5–10y)"
    | "Veteran (10y+)"
    | "Unknown";
  notes: string[];
}

export interface WebResearchNewsItem {
  title: string;
  date?: string;
  source?: string;
  summary: string;
  url?: string;
}

export interface WebResearchSource {
  description?: string;
  title: string;
  url: string;
}

export interface WebResearchResult {
  searchProvider?: "firecrawl" | "exa";
  available: boolean;
  reason?: string;
  modelUsed?: string;
  companyOverview: string;
  foundedYear?: string;
  headquarters?: string;
  leadership?: string[];
  fundingOrScale?: string;
  linkedin: {
    profileUrl?: string;
    followerEstimate?: string;
    activitySummary: string;
    recentPostsOrThemes: string[];
  };
  discoveredSocialUrls: Array<{
    platform: SocialProfile["platform"];
    url: string;
  }>;
  recentNews: WebResearchNewsItem[];
  thirdPartyMentions: string[];
  searchQueriesUsed: string[];
  sources: WebResearchSource[];
}

export interface CategoryScore {
  key: CategoryKey;
  label: string;
  weight: number;
  score: number;
  grade: Grade;
  summary: string;
  strengths: string[];
  issues: string[];
}

export interface RoadmapItem {
  title: string;
  category: string;
  impact: "High" | "Medium" | "Low";
  effort: "Low" | "Medium" | "High";
  explanation: string;
  snippet?: string;
  snippetLabel?: string;
}

export interface CompanyProfile {
  industry: string;
  niche: string;
  whatTheyDo: string;
  businessModel: string;
  salesMotion: string;
  coreOfferings: string[];
}

export interface IcpProfile {
  targetIndustries: string[];
  companySize: string;
  decisionMakers: string[];
  buyingTriggers: string[];
  painPointsSolved: string[];
  dealMotion: string;
}

export interface CommitteeMemberScore {
  score: number;
  verdict: "Ready" | "Partial" | "Blocked";
  signal: string;
}

export interface BuyingCommitteeReadiness {
  champion: CommitteeMemberScore;
  cfo: CommitteeMemberScore;
  itSecurity: CommitteeMemberScore;
  hiringSignal: {
    active: boolean;
    atsDetected: string[];
    careersPageExists: boolean;
    note: string;
  };
}

export interface PipelineLeakModel {
  estimatedConversionDragPct: number;
  outboundDeliverabilityRisk: "Unknown" | "Low" | "Moderate" | "High";
  defaultDealSizeUsd: number;
  defaultMonthlyVisitors: number;
  drivers: string[];
}

export interface AdminPlaybook {
  suggestedHeadline: string;
  suggestedSubheadline: string;
  week1QuickWins: RoadmapItem[];
  day30Fixes: RoadmapItem[];
  day90Strategic: RoadmapItem[];
}

export interface LockedFixTeaser {
  phase: "Week 1" | "Day 30" | "Day 90";
  title: string;
  category: string;
  impact: "High" | "Medium" | "Low";
}

export interface LeadSubmission {
  visitorCompany?: string;
  role?: string;
  phone?: string;
  challenge?: string;
  preference?: string;
  preferredTime?: string;
  requestType?: string;
  consent?: boolean;
  id: string;
  reportId: string;
  domain: string;
  companyName: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface InviteCode {
  id: string;
  code: string;
  label: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
  revoked: boolean;
}

export interface ManagerCodeRecord {
  id: string;
  codePreview: string;
  label: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
  lastUsedAt: string | null;
  revoked: boolean;
}

export interface PositioningAudit {
  fiveSecondVerdict: "Clear" | "Somewhat Clear" | "Unclear";
  whatTheySell: string;
  inferredIcp: string;
  differentiationNote: string;
  jargonFlags: string[];
}

export interface GtmDimensionScore {
  score: number;
  grade: Grade;
  verdict: "Unknown" | "Strong" | "Developing" | "Needs Attention";
  summary: string;
  signals: string[];
}

export interface GtmMotionReadiness {
  primaryMotion: string;
  inboundCapture: GtmDimensionScore;
  outboundAbm: GtmDimensionScore;
  socialAuthority: GtmDimensionScore;
  aiSearchGeo: GtmDimensionScore;
}

export interface CompetitorCapabilities {
  selfServeBooking: boolean;
  publicPricing: boolean;
  buyerProof: boolean;
  enforcedDmarc: boolean;
  abmOrAdPixels: boolean;
  activeContent: boolean;
  aiCrawlerReady: boolean;
}

export interface AiScoringResult {
  gtmReadiness?: GtmMotionReadiness;
  mode: "gemini" | "deterministic";
  modelUsed: string;
  isB2B: boolean;
  b2bConfidence: number;
  b2bReason: string;
  overallScore: number;
  grade: Grade;
  companyProfile: CompanyProfile;
  icpProfile: IcpProfile;
  buyingCommittee: BuyingCommitteeReadiness;
  pipelineLeak: PipelineLeakModel;
  categories: Record<CategoryKey, CategoryScore>;
  positioningAudit: PositioningAudit;
  executiveSummary: string;
  topStrengths: string[];
  criticalGaps: string[];
  lockedFixCount: number;
  lockedFixTeasers: LockedFixTeaser[];
  adminPlaybook?: AdminPlaybook; // STRICTLY stripped on server before returning to non-admin clients
}

export interface CompetitorSummary {
  input: string;
  domain: string;
  companyName: string;
  overallScore: number;
  grade: Grade;
  categoryScores: Record<CategoryKey, number>;
  highlights: string[];
  discoverySource?: string;
  emailUnverified?: boolean;
  ageUnverified?: boolean;
  socialUnverified?: boolean;
  capabilities?: CompetitorCapabilities;
  error?: string;
}

export interface FullReport {
  guidance?: import("./sales/model").Guidance;
  id: string;
  createdAt: string;
  ownerSessionId?: string;
  inviteCode?: string;
  target: ResolvedTarget;
  previousReportId?: string;
  previousScore?: number;
  scoreDelta?: number;
  analyzers: {
    websiteInfo: WebsiteInfoResult;
    security: SecurityResult;
    digitalFootprint: DigitalFootprintResult;
    socialFootprint: SocialFootprintResult;
    digitalAge: DigitalAgeResult;
    webResearch?: WebResearchResult;
  };
  scoring: Omit<AiScoringResult, "buyingCommittee"> & {
    buyingCommittee?: BuyingCommitteeReadiness;
  };
  competitors: CompetitorSummary[];
  evidence?: Evidence[]; // Admin-only score breakdown.
  visual?: VisualAudit;
  features?: Pick<AnalysisRequest, "discover" | "visual" | "vision">;
  previousCategories?: Partial<Record<CategoryKey, number>>;
  discoveryNote?: string;
}

export interface ReportSummary {
  id: string;
  createdAt: string;
  domain: string;
  companyName: string;
  overallScore: number;
  grade: Grade;
  mode: "gemini" | "deterministic";
  scoreDelta?: number;
  competitorCount: number;
  inviteCode?: string;
  industry?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiModelConfig {
  activeModel: string;
  fallbackModel: string;
  creditBudgetUsd: number;
  estimatedSpentUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalAiCalls: number;
  lastStatus: "ok" | "depleted" | "error" | "unconfigured";
  lastError?: string;
  lastUpdatedAt?: string;
}

export interface GeminiModelOption {
  id: string;
  displayName: string;
  description: string;
}

export type Confidence = "Verified" | "Discovered" | "Inferred" | "Unknown";
export interface Evidence {
  id: string;
  category: CategoryKey;
  title: string;
  status: Confidence;
  details: string;
  source: string;
  observed: string;
  impact: string;
}
export interface ViewAudit {
  device: "desktop";
  width: number;
  height: number;
  heading: string;
  findings: string[];
}
export interface VisualAudit {
  views: ViewAudit[];
  note?: string;
  vision?: { device: "desktop"; observation: string; impact: string }[];
  visionNote?: string;
}
