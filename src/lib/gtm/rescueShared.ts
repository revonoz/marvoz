export const HEALTH_DIMENSION_KEYS = [
  "requirement",
  "authority",
  "purchasing_process",
  "budget",
  "timeline",
  "competitor",
  "proof_gaps",
  "technical_fit",
  "buyer_commitment",
] as const;

export type HealthDimensionKey = (typeof HEALTH_DIMENSION_KEYS)[number];
export type DimensionStatus = "verified" | "partial" | "gap" | "unknown";
export type HealthBand = "healthy" | "watch" | "at_risk" | "critical" | "closed";
export type SignalCategory = "activity" | "objection" | "postponement";
export type Severity = "low" | "medium" | "high";
export type PlanOwner = "marvoz" | "client" | "buyer" | "joint";
export type PlanStatus = "draft" | "active" | "at_risk" | "completed";
export type StepStatus = "pending" | "in_progress" | "blocked" | "done";
export type AccountabilityParty = "marvoz" | "client" | "buyer";
export type CompetitorThreat = "none" | "low" | "medium" | "high" | "unknown";

export const DIMENSION_LABELS: Record<HealthDimensionKey, string> = {
  requirement: "Requirement Clarity",
  authority: "Buyer Authority & Committee",
  purchasing_process: "Purchasing & Legal Process",
  budget: "Budget & Commercial Alignment",
  timeline: "Timeline & Close Readiness",
  competitor: "Competitive Landscape",
  proof_gaps: "Proof & Reference Gaps",
  technical_fit: "Technical Fit & Feasibility",
  buyer_commitment: "Buyer Commitment",
};
