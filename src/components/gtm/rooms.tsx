"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type {
  HumanReviewSummary,
  RoiCurrency,
  RoomAuditRecord,
  RoomEngagementSummary,
  RoomQuestionEntry,
  RoomTokenSummary,
  StepOwner,
} from "@/lib/gtm/rooms";

type TabId = "rooms" | "builder" | "review" | "access" | "questions";

interface RoomListEntry {
  room: Item;
  humanSummary: HumanReviewSummary;
  activeTokensCount: number;
  activeSessionsCount: number;
  buyerQuestionsCount: number;
  engagement: RoomEngagementSummary;
}

interface EligibleAssets {
  isGrowthLab: boolean;
  growthAudits: Array<{
    id: string;
    targetId: string;
    title: string;
    status: string;
    updatedAt: string;
    excerpt: string;
  }>;
  pricingOffers: Array<{
    id: string;
    targetId: string;
    title: string;
    status: string;
    mode: "managed" | "assisted";
    monthlyInr: number;
    updatedAt: string;
  }>;
  proposals: Array<{
    id: string;
    targetId: string;
    title: string;
    status: string;
    documentType: string;
    currency: string;
    totalAmount: number;
    dealId: string;
    updatedAt: string;
  }>;
  mutualPlans: Array<{
    id: string;
    targetId: string;
    title: string;
    status: string;
    dealId: string;
    sharedStepsCount: number;
    updatedAt: string;
  }>;
  caseStudies: Array<{
    id: string;
    sourceClientId: string;
    sourceClientName: string;
    title: string;
    assetType: string;
    quote: string;
    url: string;
    consentVersionHash: string;
    updatedAt: string;
  }>;
}

interface SummaryPayload {
  isGrowthLab: boolean;
  role: "admin" | "manager";
  defaultBookingUrl: string;
  rooms: RoomListEntry[];
  eligibleAssets: EligibleAssets;
  tokens: RoomTokenSummary[];
  audit: RoomAuditRecord[];
}

interface BuilderState {
  id: string;
  targetId: string;
  title: string;
  due: string;
  dealId: string;
  growthAuditId: string;
  pricingItemId: string;
  proposalId: string;
  mutualPlanId: string;
  caseStudyKeys: string[]; // "sourceClientId::id"
  headline: string;
  summary: string;
  challengesText: string;
  opportunity: string;
  evidenceText: string;
  testimonialsText: string; // "quote | author | role | company" per line
  caseLinksText: string; // "title | https://url | summary" per line
  roiEnabled: boolean;
  roiCurrency: RoiCurrency;
  avgDealValue: number;
  currentMonthlyQualifiedLeads: number;
  projectedMonthlyQualifiedLeads: number;
  closeRatePercent: number;
  monthlyProgramInvestment: number;
  delayMonths: number;
  assumptionsNote: string;
  pilotTitle: string;
  pilotInputsText: string;
  pilotDeliverablesText: string;
  pilotTimeline: string;
  pilotAcceptanceText: string;
  pilotExpansionPath: string;
  proposalSummary: string;
  faqsText: string; // "Q: ...\nA: ..." or "question || answer" per line
  bookingLabel: string;
  bookingUrl: string;
  bookingNote: string;
  customStepsText: string; // "title | owner | stage | due" per line
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function emptyBuilder(
  defaultTargetId: string,
  defaultBookingUrl: string,
): BuilderState {
  return {
    id: "",
    targetId: defaultTargetId,
    title: "",
    due: "",
    dealId: "",
    growthAuditId: "",
    pricingItemId: "",
    proposalId: "",
    mutualPlanId: "",
    caseStudyKeys: [],
    headline: "",
    summary: "",
    challengesText: "",
    opportunity: "",
    evidenceText: "",
    testimonialsText: "",
    caseLinksText: "",
    roiEnabled: true,
    roiCurrency: "INR",
    avgDealValue: 500000,
    currentMonthlyQualifiedLeads: 2,
    projectedMonthlyQualifiedLeads: 6,
    closeRatePercent: 20,
    monthlyProgramInvestment: 0,
    delayMonths: 3,
    assumptionsNote:
      "Illustrative scenario based on buyer-adjustable assumptions; not guaranteed outcomes.",
    pilotTitle: "90-Day Lower-Risk Pilot Scope",
    pilotInputsText: "",
    pilotDeliverablesText: "",
    pilotTimeline: "",
    pilotAcceptanceText: "",
    pilotExpansionPath: "",
    proposalSummary: "",
    faqsText: "",
    bookingLabel: "Book a 30-minute working session",
    bookingUrl: defaultBookingUrl,
    bookingNote: "",
    customStepsText: "",
  };
}

function roomToBuilder(room: Item): BuilderState {
  const d = asRec(room.data);
  const assessment = asRec(d.assessment);
  const proof = asRec(d.proof);
  const roi = asRec(d.roi);
  const pilot = asRec(d.pilot);
  const cta = asRec(d.bookingCta);

  const refs = Array.isArray(d.caseStudyRefs) ? d.caseStudyRefs : [];
  const caseStudyKeys = refs
    .map((r) => {
      const obj = asRec(r);
      const id = asStr(obj.id);
      const src = asStr(obj.sourceClientId) || room.clientId;
      return id ? `${src}::${id}` : "";
    })
    .filter(Boolean);

  const testimonials = Array.isArray(proof.testimonials)
    ? proof.testimonials
        .map((t) => {
          const o = asRec(t);
          return [
            asStr(o.quote),
            asStr(o.author),
            asStr(o.role),
            asStr(o.company),
          ]
            .filter((x, idx) => idx === 0 || x)
            .join(" | ");
        })
        .filter(Boolean)
        .join("\n")
    : "";

  const caseLinks = Array.isArray(proof.caseLinks)
    ? proof.caseLinks
        .map((l) => {
          const o = asRec(l);
          return [asStr(o.title), asStr(o.url), asStr(o.summary)]
            .filter(Boolean)
            .join(" | ");
        })
        .filter(Boolean)
        .join("\n")
    : "";

  const faqs = Array.isArray(d.faqs)
    ? d.faqs
        .map((f) => {
          const o = asRec(f);
          return `${asStr(o.question)} || ${asStr(o.answer)}`;
        })
        .filter((s) => s !== " || ")
        .join("\n")
    : "";

  const customSteps = Array.isArray(d.customSteps)
    ? d.customSteps
        .map((s) => {
          const o = asRec(s);
          return [
            asStr(o.title),
            asStr(o.owner, "joint"),
            asStr(o.stage, "Alignment"),
            asStr(o.due),
          ].join(" | ");
        })
        .filter(Boolean)
        .join("\n")
    : "";

  const cur =
    roi.currency === "USD" || roi.currency === "EUR" ? roi.currency : "INR";

  return {
    id: room.id,
    targetId: room.targetId,
    title: room.title,
    due: room.due ? room.due.slice(0, 10) : "",
    dealId: asStr(d.dealId),
    growthAuditId: asStr(d.growthAuditId),
    pricingItemId: asStr(d.pricingItemId),
    proposalId: asStr(d.proposalId),
    mutualPlanId: asStr(d.mutualPlanId),
    caseStudyKeys,
    headline: asStr(assessment.headline),
    summary: asStr(assessment.summary),
    challengesText: Array.isArray(assessment.challenges)
      ? assessment.challenges.map(String).join("\n")
      : "",
    opportunity: asStr(assessment.opportunity),
    evidenceText: Array.isArray(assessment.evidence)
      ? assessment.evidence.map(String).join("\n")
      : "",
    testimonialsText: testimonials,
    caseLinksText: caseLinks,
    roiEnabled: roi.enabled !== false,
    roiCurrency: cur,
    avgDealValue: asNum(roi.avgDealValue, 500000),
    currentMonthlyQualifiedLeads: asNum(roi.currentMonthlyQualifiedLeads, 2),
    projectedMonthlyQualifiedLeads: asNum(
      roi.projectedMonthlyQualifiedLeads,
      6,
    ),
    closeRatePercent: asNum(roi.closeRatePercent, 20),
    monthlyProgramInvestment: asNum(roi.monthlyProgramInvestment, 0),
    delayMonths: asNum(roi.delayMonths, 3),
    assumptionsNote: asStr(roi.assumptionsNote),
    pilotTitle: asStr(pilot.title, "90-Day Lower-Risk Pilot Scope"),
    pilotInputsText: Array.isArray(pilot.inputs)
      ? pilot.inputs.map(String).join("\n")
      : "",
    pilotDeliverablesText: Array.isArray(pilot.deliverables)
      ? pilot.deliverables.map(String).join("\n")
      : "",
    pilotTimeline: asStr(pilot.timeline),
    pilotAcceptanceText: Array.isArray(pilot.acceptanceCriteria)
      ? pilot.acceptanceCriteria.map(String).join("\n")
      : "",
    pilotExpansionPath: asStr(pilot.expansionPath),
    proposalSummary: asStr(d.proposalSummary),
    faqsText: faqs,
    bookingLabel: asStr(cta.label, "Book a working session"),
    bookingUrl: asStr(cta.url),
    bookingNote: asStr(cta.note),
    customStepsText: customSteps,
  };
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function RoomsPanel({
  campaign,
  role,
  busy,
  run,
  go,
}: PanelProps) {
  const [tab, setTab] = useState<TabId>("rooms");
  const [summaryData, setSummaryData] = useState<SummaryPayload | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const defaultTargetId = campaign.targets[0]?.id ?? "";
  const defaultBookingUrl = summaryData?.defaultBookingUrl ?? "";

  const [builder, setBuilder] = useState<BuilderState>(() =>
    emptyBuilder(defaultTargetId, ""),
  );
  const [useAiDraft, setUseAiDraft] = useState(false);

  // Selected room for review / access / questions
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [reviewSummary, setReviewSummary] = useState<HumanReviewSummary | null>(
    null,
  );
  const [humanConfirmed, setHumanConfirmed] = useState(false);

  // Token issuance state
  const [tokenLabel, setTokenLabel] = useState("");
  const [tokenEmail, setTokenEmail] = useState("");
  const [tokenDays, setTokenDays] = useState(14);
  const [tokenMaxUses, setTokenMaxUses] = useState("");
  const [issuedSecret, setIssuedSecret] = useState<{
    token: string;
    sharePath: string;
    label: string;
  } | null>(null);

  // Staff reply state
  const [replyText, setReplyText] = useState("");

  const runRef = useRef(run);
  runRef.current = run;

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const res = (await runRef.current("summary", {})) as SummaryPayload;
      if (res && Array.isArray(res.rooms)) {
        setSummaryData(res);
      }
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Could not load buyer rooms.",
      });
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  // Load summary ONCE on mount and when workspace client changes
  const lastLoadedClientRef = useRef<string>("");
  useEffect(() => {
    if (lastLoadedClientRef.current === campaign.id) return;
    lastLoadedClientRef.current = campaign.id;
    setIssuedSecret(null);
    setReviewSummary(null);
    setSelectedRoomId("");
    setBuilder(emptyBuilder(campaign.targets[0]?.id ?? "", ""));
    void loadSummary();
  }, [campaign.id, campaign.targets, loadSummary]);

  const targetMap = useMemo(() => {
    const m = new Map<string, (typeof campaign.targets)[number]>();
    for (const t of campaign.targets) m.set(t.id, t);
    return m;
  }, [campaign.targets]);

  const roomsList = summaryData?.rooms ?? [];
  const eligible = summaryData?.eligibleAssets;

  const activeRoomEntry = useMemo(() => {
    if (!roomsList.length) return null;
    return (
      roomsList.find((r) => r.room.id === selectedRoomId) ??
      roomsList[0] ??
      null
    );
  }, [roomsList, selectedRoomId]);

  const targetAudits = useMemo(
    () =>
      (eligible?.growthAudits ?? []).filter(
        (a) => a.targetId === builder.targetId,
      ),
    [eligible, builder.targetId],
  );
  const targetPricing = useMemo(
    () =>
      role === "admin"
        ? (eligible?.pricingOffers ?? []).filter(
            (p) => p.targetId === builder.targetId,
          )
        : [],
    [eligible, builder.targetId, role],
  );
  const targetProposals = useMemo(
    () =>
      (eligible?.proposals ?? []).filter(
        (p) => p.targetId === builder.targetId,
      ),
    [eligible, builder.targetId],
  );
  const targetMutualPlans = useMemo(
    () =>
      (eligible?.mutualPlans ?? []).filter(
        (m) => m.targetId === builder.targetId,
      ),
    [eligible, builder.targetId],
  );

  async function handleDraftFromContext() {
    if (!builder.targetId) return;
    setNotice(null);
    try {
      const caseStudyRefs = builder.caseStudyKeys
        .map((k) => {
          const [sourceClientId, id] = k.split("::");
          if (!id) return null;
          return sourceClientId ? { id, sourceClientId } : { id };
        })
        .filter(
          (x): x is { id: string; sourceClientId?: string } => x !== null,
        );

      const res = (await run("draft_from_context", {
        targetId: builder.targetId,
        growthAuditId: builder.growthAuditId,
        pricingItemId: role === "admin" ? builder.pricingItemId : "",
        proposalId: builder.proposalId,
        mutualPlanId: builder.mutualPlanId,
        caseStudyRefs,
        useAi: role === "admin" && useAiDraft,
      })) as { draft?: Record<string, unknown> };

      const draft = asRec(res?.draft);
      if (!draft.title) return;

      const assessment = asRec(draft.assessment);
      const roi = asRec(draft.roi);
      const pilot = asRec(draft.pilot);
      const cta = asRec(draft.bookingCta);
      const faqs = Array.isArray(draft.faqs) ? draft.faqs : [];
      const steps = Array.isArray(draft.customSteps) ? draft.customSteps : [];
      const draftCaseRefs = Array.isArray(draft.caseStudyRefs)
        ? draft.caseStudyRefs
            .map((r) => {
              const o = asRec(r);
              const id = asStr(o.id);
              const src = asStr(o.sourceClientId) || campaign.id;
              return id ? `${src}::${id}` : "";
            })
            .filter(Boolean)
        : null;

      setBuilder((prev) => ({
        ...prev,
        title: asStr(draft.title, prev.title),
        dealId: asStr(draft.dealId, prev.dealId),
        caseStudyKeys: draftCaseRefs ?? prev.caseStudyKeys,
        headline: asStr(assessment.headline),
        summary: asStr(assessment.summary),
        challengesText: Array.isArray(assessment.challenges)
          ? assessment.challenges.map(String).join("\n")
          : "",
        opportunity: asStr(assessment.opportunity),
        evidenceText: Array.isArray(assessment.evidence)
          ? assessment.evidence.map(String).join("\n")
          : "",
        roiEnabled: roi.enabled !== false,
        roiCurrency:
          roi.currency === "USD" || roi.currency === "EUR"
            ? roi.currency
            : "INR",
        avgDealValue: asNum(roi.avgDealValue, 500000),
        currentMonthlyQualifiedLeads: asNum(
          roi.currentMonthlyQualifiedLeads,
          2,
        ),
        projectedMonthlyQualifiedLeads: asNum(
          roi.projectedMonthlyQualifiedLeads,
          6,
        ),
        closeRatePercent: asNum(roi.closeRatePercent, 20),
        monthlyProgramInvestment: asNum(roi.monthlyProgramInvestment, 0),
        delayMonths: asNum(roi.delayMonths, 3),
        assumptionsNote: asStr(roi.assumptionsNote),
        pilotTitle: asStr(pilot.title, prev.pilotTitle),
        pilotInputsText: Array.isArray(pilot.inputs)
          ? pilot.inputs.map(String).join("\n")
          : "",
        pilotDeliverablesText: Array.isArray(pilot.deliverables)
          ? pilot.deliverables.map(String).join("\n")
          : "",
        pilotTimeline: asStr(pilot.timeline),
        pilotAcceptanceText: Array.isArray(pilot.acceptanceCriteria)
          ? pilot.acceptanceCriteria.map(String).join("\n")
          : "",
        pilotExpansionPath: asStr(pilot.expansionPath),
        proposalSummary: asStr(draft.proposalSummary),
        faqsText: faqs
          .map((f) => {
            const o = asRec(f);
            return `${asStr(o.question)} || ${asStr(o.answer)}`;
          })
          .join("\n"),
        bookingLabel: asStr(cta.label, prev.bookingLabel),
        bookingUrl: asStr(cta.url, prev.bookingUrl),
        bookingNote: asStr(cta.note),
        customStepsText: steps
          .map((s) => {
            const o = asRec(s);
            return [
              asStr(o.title),
              asStr(o.owner, "joint"),
              asStr(o.stage, "Alignment"),
              asStr(o.due),
            ].join(" | ");
          })
          .join("\n"),
      }));

      setNotice({
        kind: "ok",
        text: "Draft populated from verified approved context. Review and save before publishing.",
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not generate draft.",
      });
    }
  }

  async function handleSaveRoom(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);

    const testimonials = splitLines(builder.testimonialsText)
      .map((line) => {
        const [quote = "", author = "", roleLabel = "", company = ""] = line
          .split("|")
          .map((p) => p.trim());
        return { quote, author, role: roleLabel, company };
      })
      .filter((t) => t.quote);

    const caseLinks = splitLines(builder.caseLinksText)
      .map((line) => {
        const [title = "", url = "", summary = ""] = line
          .split("|")
          .map((p) => p.trim());
        return { title, url, summary };
      })
      .filter((l) => l.title && l.url);

    const faqs = splitLines(builder.faqsText)
      .map((line) => {
        const [question = "", answer = ""] = line
          .split("||")
          .map((p) => p.trim());
        return { question, answer };
      })
      .filter((f) => f.question && f.answer);

    const customSteps = splitLines(builder.customStepsText)
      .map((line, idx) => {
        const [
          title = "",
          rawOwner = "joint",
          stage = "Alignment",
          rawDue = "",
        ] = line.split("|").map((p) => p.trim());
        const owner: StepOwner =
          rawOwner === "marvoz" ||
          rawOwner === "client" ||
          rawOwner === "buyer" ||
          rawOwner === "joint"
            ? rawOwner
            : "joint";
        const due = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : "";
        return {
          id: `step-${idx + 1}`,
          title,
          owner,
          stage: stage || "Alignment",
          due,
          done: false,
        };
      })
      .filter((s) => s.title);

    const caseStudyRefs = builder.caseStudyKeys
      .map((k) => {
        const [sourceClientId, id] = k.split("::");
        if (!id) return null;
        return sourceClientId ? { id, sourceClientId } : { id };
      })
      .filter((x): x is { id: string; sourceClientId?: string } => x !== null);

    const cleanDue = /^\d{4}-\d{2}-\d{2}$/.test(builder.due.trim())
      ? builder.due.trim()
      : "";

    try {
      const res = (await run("save", {
        ...(builder.id ? { id: builder.id } : {}),
        targetId: builder.targetId,
        title: builder.title.trim(),
        due: cleanDue,
        dealId: builder.dealId.trim(),
        growthAuditId: builder.growthAuditId,
        pricingItemId: role === "admin" ? builder.pricingItemId : "",
        proposalId: builder.proposalId,
        mutualPlanId: builder.mutualPlanId,
        caseStudyRefs,
        assessment: {
          headline: builder.headline.trim(),
          summary: builder.summary.trim(),
          challenges: splitLines(builder.challengesText),
          opportunity: builder.opportunity.trim(),
          evidence: splitLines(builder.evidenceText),
        },
        proof: { testimonials, caseLinks },
        roi: {
          enabled: builder.roiEnabled,
          currency: builder.roiCurrency,
          avgDealValue: builder.avgDealValue,
          currentMonthlyQualifiedLeads: builder.currentMonthlyQualifiedLeads,
          projectedMonthlyQualifiedLeads:
            builder.projectedMonthlyQualifiedLeads,
          closeRatePercent: builder.closeRatePercent,
          monthlyProgramInvestment: builder.monthlyProgramInvestment,
          delayMonths: builder.delayMonths,
          assumptionsNote: builder.assumptionsNote.trim(),
        },
        pilot: {
          title: builder.pilotTitle.trim() || "Lower-Risk Pilot Scope",
          inputs: splitLines(builder.pilotInputsText),
          deliverables: splitLines(builder.pilotDeliverablesText),
          timeline: builder.pilotTimeline.trim(),
          acceptanceCriteria: splitLines(builder.pilotAcceptanceText),
          expansionPath: builder.pilotExpansionPath.trim(),
        },
        proposalSummary: builder.proposalSummary.trim(),
        faqs,
        bookingCta: {
          label: builder.bookingLabel.trim() || "Book a working session",
          url: builder.bookingUrl.trim(),
          note: builder.bookingNote.trim(),
        },
        customSteps,
      })) as { room: Item; humanSummary: HumanReviewSummary };

      setBuilder((prev) => ({ ...prev, id: res.room.id }));
      setSelectedRoomId(res.room.id);
      setReviewSummary(res.humanSummary);
      setHumanConfirmed(false);
      setTab("review");
      setNotice({
        kind: "ok",
        text: "Room draft saved. Review the human-visible summary below before publishing.",
      });
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not save room.",
      });
    }
  }

  async function openReviewForRoom(roomId: string) {
    setSelectedRoomId(roomId);
    setHumanConfirmed(false);
    setNotice(null);
    try {
      const res = (await run("preview_summary", { id: roomId })) as {
        humanSummary: HumanReviewSummary;
      };
      setReviewSummary(res.humanSummary);
      setTab("review");
    } catch (err) {
      setNotice({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not build review summary.",
      });
    }
  }

  async function handlePublishRoom() {
    if (!reviewSummary || !humanConfirmed) return;
    setNotice(null);
    try {
      const res = (await run("publish", {
        id: reviewSummary.roomId,
        reviewedSnapshotHash: reviewSummary.snapshotHash,
        humanReviewed: true,
      })) as { humanSummary: HumanReviewSummary };
      setReviewSummary(res.humanSummary);
      setHumanConfirmed(false);
      setNotice({
        kind: "ok",
        text: "Buyer room published. You can now issue expiring private access tokens in Access & Engagement.",
      });
      setTab("access");
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not publish room.",
      });
    }
  }

  async function handleIssueToken(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoomEntry) return;
    setNotice(null);
    setIssuedSecret(null);
    try {
      const parsedMaxUses = tokenMaxUses.trim()
        ? Number(tokenMaxUses.trim())
        : null;
      const res = (await run("issue_token", {
        roomId: activeRoomEntry.room.id,
        label: tokenLabel.trim(),
        buyerEmail: tokenEmail.trim(),
        expiresInDays: tokenDays,
        maxUses: parsedMaxUses,
      })) as {
        token: string;
        sharePath: string;
        tokenRecord: RoomTokenSummary;
      };

      setIssuedSecret({
        token: res.token,
        sharePath: res.sharePath,
        label: res.tokenRecord.label,
      });
      setTokenLabel("");
      setTokenEmail("");
      setTokenMaxUses("");
      setNotice({
        kind: "ok",
        text: "Private access token generated. Copy the link or code now — it is shown once and never stored in plain text.",
      });
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not issue token.",
      });
    }
  }

  async function handleRevokeToken(tokenId: string) {
    setNotice(null);
    try {
      await run("revoke_token", { tokenId });
      setNotice({
        kind: "ok",
        text: "Token revoked and all active buyer sessions terminated.",
      });
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not revoke token.",
      });
    }
  }

  async function handleRoomLifecycle(
    action: "unpublish" | "revoke_room" | "delete",
    roomId: string,
    label: string,
  ) {
    setNotice(null);
    try {
      await run(action, { id: roomId });
      if (action === "delete" && selectedRoomId === roomId) {
        setSelectedRoomId("");
        setReviewSummary(null);
      }
      setNotice({ kind: "ok", text: label });
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    }
  }

  async function handleReplyQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoomEntry || !replyText.trim()) return;
    setNotice(null);
    try {
      await run("reply_question", {
        roomId: activeRoomEntry.room.id,
        text: replyText.trim(),
      });
      setReplyText("");
      setNotice({ kind: "ok", text: "Reply posted to the buyer room." });
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not post reply.",
      });
    }
  }

  function copyToClipboard(text: string, label: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setNotice({ kind: "ok", text: `${label} copied to clipboard.` });
      });
    }
  }

  const fullShareUrl =
    issuedSecret && typeof window !== "undefined"
      ? `${window.location.origin}${issuedSecret.sharePath}`
      : (issuedSecret?.sharePath ?? "");

  const activeQuestions: RoomQuestionEntry[] = useMemo(() => {
    if (!activeRoomEntry) return [];
    const raw = asRec(activeRoomEntry.room.data).questions;
    return Array.isArray(raw) ? (raw as RoomQuestionEntry[]) : [];
  }, [activeRoomEntry]);

  const activeTokens = useMemo(
    () =>
      (summaryData?.tokens ?? []).filter(
        (t) => !activeRoomEntry || t.roomId === activeRoomEntry.room.id,
      ),
    [summaryData, activeRoomEntry],
  );

  if (campaign.targets.length === 0) {
    return (
      <div className="panel">
        <h3>No targets in this workspace yet</h3>
        <p className="muted">
          Add or qualify a target first before building a private buyer room.
        </p>
        <div className="row" style={{ marginTop: "0.75rem" }}>
          <button
            type="button"
            className="primary"
            onClick={() => go("discover")}
          >
            Go to Discovery
          </button>
          <button type="button" onClick={() => go("sales")}>
            Go to Deals
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="gtm">
      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          className={notice.kind === "err" ? "gtm-alert" : "gtm-notice"}
        >
          {notice.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div
            className="gtm-tabs"
            role="tablist"
            aria-label="Buyer room views"
          >
            {(
              [
                ["rooms", `Rooms (${roomsList.length})`],
                ["builder", builder.id ? "Edit Room" : "New Room"],
                ["review", "Human Review & Publish"],
                ["access", "Access & Engagement"],
                ["questions", "Questions & Progress"],
              ] as Array<[TabId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="row">
            {summaryData?.isGrowthLab && (
              <span className="gtm-badge">Marvoz Agency</span>
            )}
            <button
              type="button"
              disabled={busy || loadingSummary}
              onClick={() => void loadSummary()}
            >
              {loadingSummary ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: Rooms Overview */}
      {tab === "rooms" && (
        <div className="panel">
          <div
            className="row"
            style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}
          >
            <div>
              <h3>Private Buyer Rooms</h3>
              <p className="muted">
                Review each room before sharing an expiring link at{" "}
                <code>/room</code>. Buyers don&apos;t get access to the client
                portal.
                {role !== "admin"
                  ? " Pricing-linked rooms are admin-only and hidden from manager views."
                  : ""}
              </p>
            </div>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setBuilder(emptyBuilder(defaultTargetId, defaultBookingUrl));
                setTab("builder");
              }}
            >
              Create Buyer Room
            </button>
          </div>

          {roomsList.length === 0 ? (
            <div className="gtm-notice">
              No private buyer rooms created yet for this workspace. Create one
              to assemble a target&apos;s personalized assessment, verified
              proof, pilot scope, ROI estimator, and mutual action checklist.
            </div>
          ) : (
            <div className="gtm-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Room &amp; Target</th>
                    <th>Status</th>
                    <th>Linked Assets</th>
                    <th>Access &amp; Opt-In Engagement</th>
                    <th>Questions</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {roomsList.map((entry) => {
                    const target = targetMap.get(entry.room.targetId);
                    const isPricingLinked = entry.humanSummary.includesPricing;
                    return (
                      <tr key={entry.room.id}>
                        <td>
                          <strong>{entry.room.title}</strong>
                          <div className="muted">
                            {target?.company || entry.room.targetId}
                            {target?.buyer ? ` · ${target.buyer}` : ""}
                          </div>
                          {isPricingLinked && (
                            <span className="gtm-badge">
                              Admin-only Pricing
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="gtm-badge">
                            {entry.room.status || "draft"}
                          </span>
                          {entry.humanSummary.blockingIssues.length > 0 && (
                            <div className="muted" style={{ color: "#991b1b" }}>
                              {entry.humanSummary.blockingIssues.length} review
                              issue(s)
                            </div>
                          )}
                        </td>
                        <td>
                          <div>
                            {entry.humanSummary.includedAssets.length} linked
                          </div>
                          <div className="muted">
                            Checklist:{" "}
                            {entry.humanSummary.sectionsSummary.checklistTotal}{" "}
                            step(s)
                          </div>
                        </td>
                        <td>
                          <div>
                            {entry.activeTokensCount} active token(s) ·{" "}
                            {entry.activeSessionsCount} session(s)
                          </div>
                          <div className="muted">
                            {entry.engagement.optedInBuyers > 0
                              ? `${entry.engagement.optedInBuyers} opted in · ${entry.engagement.totalEvents} event(s)`
                              : "Engagement: no opt-in yet"}
                          </div>
                        </td>
                        <td>{entry.buyerQuestionsCount}</td>
                        <td>
                          <div className="row">
                            <button
                              type="button"
                              onClick={() => {
                                setBuilder(roomToBuilder(entry.room));
                                setSelectedRoomId(entry.room.id);
                                setTab("builder");
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={
                                entry.room.status !== "published"
                                  ? "primary"
                                  : undefined
                              }
                              onClick={() =>
                                void openReviewForRoom(entry.room.id)
                              }
                            >
                              Review
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRoomId(entry.room.id);
                                setTab("access");
                              }}
                            >
                              Access
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRoomId(entry.room.id);
                                setTab("questions");
                              }}
                            >
                              Q&amp;A
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Room Builder */}
      {tab === "builder" && (
        <form onSubmit={handleSaveRoom} className="panel">
          <div
            className="row"
            style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}
          >
            <h3>{builder.id ? "Edit Buyer Room Draft" : "Build Buyer Room"}</h3>
            <div className="row">
              {role === "admin" && (
                <label className="row" style={{ fontSize: "0.78rem" }}>
                  <input
                    type="checkbox"
                    checked={useAiDraft}
                    onChange={(e) => setUseAiDraft(e.target.checked)}
                  />
                  Refine summary with AI (admin explicit)
                </label>
              )}
              <button
                type="button"
                disabled={busy || !builder.targetId}
                onClick={() => void handleDraftFromContext()}
              >
                Draft from approved context
              </button>
            </div>
          </div>

          <div className="fields" style={{ marginBottom: "1rem" }}>
            <label>
              Target account (strictly scoped)
              <select
                required
                disabled={Boolean(builder.id)}
                value={builder.targetId}
                onChange={(e) =>
                  setBuilder((prev) => ({
                    ...prev,
                    targetId: e.target.value,
                    growthAuditId: "",
                    pricingItemId: "",
                    proposalId: "",
                    mutualPlanId: "",
                  }))
                }
              >
                {campaign.targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.company}
                    {t.buyer ? ` (${t.buyer})` : ""}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Room title
              <input
                type="text"
                required
                placeholder="Executive Deal Room — Company Name"
                value={builder.title}
                onChange={(e) =>
                  setBuilder((prev) => ({ ...prev, title: e.target.value }))
                }
              />
            </label>

            <label>
              Target decision / kickoff date (optional)
              <input
                type="date"
                value={builder.due}
                onChange={(e) =>
                  setBuilder((prev) => ({ ...prev, due: e.target.value }))
                }
              />
            </label>
          </div>

          {/* Approved Assets Picker */}
          <details open style={{ marginBottom: "0.85rem" }}>
            <summary>
              Approved Assets Snapshot (same target only; live re-verified on
              buyer access)
            </summary>
            <div className="fields">
              <label>
                Approved Growth Audit
                <select
                  value={builder.growthAuditId}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      growthAuditId: e.target.value,
                    }))
                  }
                >
                  <option value="">None attached</option>
                  {targetAudits.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({a.status})
                    </option>
                  ))}
                </select>
              </label>

              {role === "admin" && (
                <label>
                  Approved Pricing Offer (Admin-only — marks room admin-only)
                  <select
                    value={builder.pricingItemId}
                    onChange={(e) =>
                      setBuilder((prev) => ({
                        ...prev,
                        pricingItemId: e.target.value,
                      }))
                    }
                  >
                    <option value="">None attached</option>
                    {targetPricing.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.mode}, ₹
                        {p.monthlyInr.toLocaleString("en-IN")}/mo · {p.status})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                Approved Proposal / SOW
                <select
                  value={builder.proposalId}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      proposalId: e.target.value,
                    }))
                  }
                >
                  <option value="">None attached</option>
                  {targetProposals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.documentType})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Mutual Action Plan (shared steps only)
                <select
                  value={builder.mutualPlanId}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      mutualPlanId: e.target.value,
                    }))
                  }
                >
                  <option value="">Use custom room checklist</option>
                  {targetMutualPlans.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.sharedStepsCount} shared steps)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {builder.pricingItemId && role === "admin" && (
              <div className="gtm-notice" style={{ marginTop: "0.6rem" }}>
                Attaching a pricing offer marks this buyer room and its tokens
                as <strong>admin-only</strong>. Only buyer-safe commercial text
                is snapshotted; internal costs and margins are excluded.
              </div>
            )}

            <div style={{ marginTop: "0.75rem" }}>
              <div className="muted" style={{ marginBottom: "0.35rem" }}>
                Published, consented case studies (re-verified live on every
                buyer request):
              </div>
              {(eligible?.caseStudies ?? []).length === 0 ? (
                <div className="row">
                  <span className="muted">
                    No published consented case studies available yet.
                  </span>
                  <button type="button" onClick={() => go("proof")}>
                    Open Proof
                  </button>
                </div>
              ) : (
                <div className="row">
                  {(eligible?.caseStudies ?? []).map((cs) => {
                    const key = `${cs.sourceClientId}::${cs.id}`;
                    const checked = builder.caseStudyKeys.includes(key);
                    return (
                      <label key={key} className="gtm-badge">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setBuilder((prev) => ({
                              ...prev,
                              caseStudyKeys: e.target.checked
                                ? [...prev.caseStudyKeys, key]
                                : prev.caseStudyKeys.filter((k) => k !== key),
                            }))
                          }
                        />
                        {cs.title} ({cs.sourceClientName})
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="row" style={{ marginTop: "0.75rem" }}>
              <button type="button" onClick={() => go("audits")}>
                Growth Audits
              </button>
              {role === "admin" && (
                <button type="button" onClick={() => go("pricing")}>
                  Pricing Offers
                </button>
              )}
              <button type="button" onClick={() => go("sales")}>
                Proposals
              </button>
              <button type="button" onClick={() => go("rescue")}>
                Mutual Plans
              </button>
            </div>
          </details>

          {/* Assessment */}
          <details open style={{ marginBottom: "0.85rem" }}>
            <summary>Personalized Assessment</summary>
            <div className="fields">
              <label>
                Assessment headline
                <input
                  type="text"
                  value={builder.headline}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      headline: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <label style={{ marginTop: "0.6rem" }}>
              Executive assessment summary
              <textarea
                rows={4}
                value={builder.summary}
                onChange={(e) =>
                  setBuilder((prev) => ({ ...prev, summary: e.target.value }))
                }
              />
            </label>
            <div className="fields" style={{ marginTop: "0.6rem" }}>
              <label>
                Key challenges / observations (one per line)
                <textarea
                  rows={3}
                  value={builder.challengesText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      challengesText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Verified evidence &amp; sources (one per line)
                <textarea
                  rows={3}
                  value={builder.evidenceText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      evidenceText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <label style={{ marginTop: "0.6rem" }}>
              Tailored opportunity / recommended approach
              <textarea
                rows={3}
                value={builder.opportunity}
                onChange={(e) =>
                  setBuilder((prev) => ({
                    ...prev,
                    opportunity: e.target.value,
                  }))
                }
              />
            </label>
          </details>

          {/* Proof, Testimonials & Links */}
          <details style={{ marginBottom: "0.85rem" }}>
            <summary>Curated Testimonials &amp; HTTPS Case Links</summary>
            <div className="fields">
              <label>
                Testimonials (one per line: Quote | Author | Role | Company)
                <textarea
                  rows={3}
                  placeholder="Clear execution and verified pipeline | Priya Nair | VP Sales | Acme Industrial"
                  value={builder.testimonialsText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      testimonialsText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Case links (one per line: Title | https://url | Short summary)
                <textarea
                  rows={3}
                  placeholder="Export Pipeline Case Study | https://marvoz.ai/cases/export | 14 qualified intros in 90 days"
                  value={builder.caseLinksText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      caseLinksText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
          </details>

          {/* ROI & Cost of Inaction */}
          <details style={{ marginBottom: "0.85rem" }}>
            <summary>
              Configurable ROI &amp; Cost-of-Inaction Defaults (labelled as
              estimates)
            </summary>
            <label style={{ marginBottom: "0.6rem" }}>
              <input
                type="checkbox"
                checked={builder.roiEnabled}
                onChange={(e) =>
                  setBuilder((prev) => ({
                    ...prev,
                    roiEnabled: e.target.checked,
                  }))
                }
              />
              Enable interactive ROI &amp; cost-of-inaction calculator for buyer
            </label>
            {builder.roiEnabled && (
              <>
                <div className="fields">
                  <label>
                    Currency
                    <select
                      value={builder.roiCurrency}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          roiCurrency: e.target.value as RoiCurrency,
                        }))
                      }
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                    </select>
                  </label>
                  <label>
                    Default avg deal value
                    <input
                      type="number"
                      min={0}
                      value={builder.avgDealValue}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          avgDealValue: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Current qualified opps / mo
                    <input
                      type="number"
                      min={0}
                      value={builder.currentMonthlyQualifiedLeads}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          currentMonthlyQualifiedLeads:
                            Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Projected qualified opps / mo
                    <input
                      type="number"
                      min={0}
                      value={builder.projectedMonthlyQualifiedLeads}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          projectedMonthlyQualifiedLeads:
                            Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Est. close rate (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={builder.closeRatePercent}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          closeRatePercent: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Default delay window (months)
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={builder.delayMonths}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          delayMonths: Math.max(
                            1,
                            Math.min(24, Number(e.target.value) || 3),
                          ),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Optional monthly investment
                    <input
                      type="number"
                      min={0}
                      value={builder.monthlyProgramInvestment}
                      onChange={(e) =>
                        setBuilder((prev) => ({
                          ...prev,
                          monthlyProgramInvestment: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                </div>
                <label style={{ marginTop: "0.6rem" }}>
                  Assumptions note (displayed alongside estimate disclaimer)
                  <input
                    type="text"
                    value={builder.assumptionsNote}
                    onChange={(e) =>
                      setBuilder((prev) => ({
                        ...prev,
                        assumptionsNote: e.target.value,
                      }))
                    }
                  />
                </label>
              </>
            )}
          </details>

          {/* Lower-Risk Pilot Scope */}
          <details style={{ marginBottom: "0.85rem" }}>
            <summary>
              Lower-Risk Pilot Scope (Inputs, Deliverables, Timeline,
              Acceptance, Expansion)
            </summary>
            <label>
              Pilot title
              <input
                type="text"
                value={builder.pilotTitle}
                onChange={(e) =>
                  setBuilder((prev) => ({
                    ...prev,
                    pilotTitle: e.target.value,
                  }))
                }
              />
            </label>
            <div className="fields" style={{ marginTop: "0.6rem" }}>
              <label>
                Buyer inputs required (one per line)
                <textarea
                  rows={3}
                  value={builder.pilotInputsText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      pilotInputsText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Concrete deliverables (one per line)
                <textarea
                  rows={3}
                  value={builder.pilotDeliverablesText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      pilotDeliverablesText: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Acceptance criteria (one per line)
                <textarea
                  rows={3}
                  value={builder.pilotAcceptanceText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      pilotAcceptanceText: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <div className="fields" style={{ marginTop: "0.6rem" }}>
              <label>
                Pilot timeline
                <textarea
                  rows={2}
                  value={builder.pilotTimeline}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      pilotTimeline: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Expansion path after pilot
                <textarea
                  rows={2}
                  value={builder.pilotExpansionPath}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      pilotExpansionPath: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
          </details>

          {/* Proposal Summary, FAQs, Booking CTA & Custom Checklist */}
          <details style={{ marginBottom: "0.85rem" }}>
            <summary>
              Proposal Summary, FAQs, Booking CTA &amp; Checklist
            </summary>
            <label>
              Buyer-safe proposal summary
              <textarea
                rows={3}
                value={builder.proposalSummary}
                onChange={(e) =>
                  setBuilder((prev) => ({
                    ...prev,
                    proposalSummary: e.target.value,
                  }))
                }
              />
            </label>
            <label style={{ marginTop: "0.6rem" }}>
              FAQs (one per line: Question || Answer)
              <textarea
                rows={3}
                placeholder="How do approvals work? || Every message and claim requires explicit sign-off."
                value={builder.faqsText}
                onChange={(e) =>
                  setBuilder((prev) => ({ ...prev, faqsText: e.target.value }))
                }
              />
            </label>
            <div className="fields" style={{ marginTop: "0.6rem" }}>
              <label>
                Booking CTA label
                <input
                  type="text"
                  value={builder.bookingLabel}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      bookingLabel: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Booking CTA URL (https:// only)
                <input
                  type="url"
                  placeholder="https://cal.com/..."
                  value={builder.bookingUrl}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      bookingUrl: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Booking CTA note
                <input
                  type="text"
                  value={builder.bookingNote}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      bookingNote: e.target.value,
                    }))
                  }
                />
              </label>
            </div>
            {!builder.mutualPlanId && (
              <label style={{ marginTop: "0.6rem" }}>
                Custom checklist steps (one per line: Title |
                buyer/joint/marvoz/client | Stage | YYYY-MM-DD)
                <textarea
                  rows={3}
                  value={builder.customStepsText}
                  onChange={(e) =>
                    setBuilder((prev) => ({
                      ...prev,
                      customStepsText: e.target.value,
                    }))
                  }
                />
              </label>
            )}
          </details>

          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              Save Draft &amp; Preview Human Summary
            </button>
            <button type="button" onClick={() => setTab("rooms")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Human-Visible Summary & Publish Gate */}
      {tab === "review" && (
        <div className="panel">
          <h3>Human-Visible Summary Before Publishing</h3>
          {roomsList.length > 0 && (
            <div className="row" style={{ margin: "0.65rem 0" }}>
              <label style={{ minWidth: "240px" }}>
                Select room to review
                <select
                  value={
                    reviewSummary?.roomId || activeRoomEntry?.room.id || ""
                  }
                  onChange={(e) => void openReviewForRoom(e.target.value)}
                >
                  {roomsList.map((r) => (
                    <option key={r.room.id} value={r.room.id}>
                      {r.room.title} ({r.room.status})
                    </option>
                  ))}
                </select>
              </label>
              {activeRoomEntry && (
                <button
                  type="button"
                  onClick={() =>
                    void openReviewForRoom(activeRoomEntry.room.id)
                  }
                >
                  Refresh Live Verification
                </button>
              )}
            </div>
          )}

          {!reviewSummary && activeRoomEntry ? (
            <div className="gtm-notice">
              <button
                type="button"
                className="primary"
                onClick={() => void openReviewForRoom(activeRoomEntry.room.id)}
              >
                Load Human-Visible Summary for &ldquo;
                {activeRoomEntry.room.title}&rdquo;
              </button>
            </div>
          ) : !reviewSummary ? (
            <p className="muted">
              Save a room draft first to review before publishing.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "0.85rem" }}>
              <div className="row">
                <span className="gtm-badge">
                  Target: {reviewSummary.targetCompany}
                </span>
                {reviewSummary.includesPricing && (
                  <span className="gtm-badge">
                    Admin-Only Commercial Pricing
                  </span>
                )}
                <span className="gtm-badge subtle">
                  Snapshot: {reviewSummary.snapshotHash.slice(0, 12)}
                </span>
              </div>

              {reviewSummary.blockingIssues.length > 0 && (
                <div role="alert" className="gtm-alert">
                  <strong>Publishing blocked until resolved:</strong>
                  <ul style={{ margin: "0.35rem 0 0 1.2rem" }}>
                    {reviewSummary.blockingIssues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <strong>Included Buyer-Safe Sections</strong>
                <ul className="muted" style={{ margin: "0.35rem 0 0 1.2rem" }}>
                  <li>
                    Assessment:{" "}
                    {reviewSummary.sectionsSummary.assessmentHeadline}
                    {reviewSummary.sectionsSummary.assessmentExcerpt
                      ? ` — "${reviewSummary.sectionsSummary.assessmentExcerpt}…"`
                      : ""}
                  </li>
                  <li>
                    Proof: {reviewSummary.sectionsSummary.caseStudyCount}{" "}
                    consented case study snapshot(s),{" "}
                    {reviewSummary.sectionsSummary.testimonialCount}{" "}
                    testimonial(s),{" "}
                    {reviewSummary.sectionsSummary.caseLinkCount} HTTPS link(s)
                  </li>
                  <li>
                    ROI / Cost of Inaction:{" "}
                    {reviewSummary.sectionsSummary.roiEnabled
                      ? `Enabled (${reviewSummary.sectionsSummary.roiCurrency}, explicitly labelled as illustrative estimates)`
                      : "Disabled"}
                  </li>
                  <li>
                    Pilot Scope:{" "}
                    {reviewSummary.sectionsSummary.pilotInputsCount} input(s),{" "}
                    {reviewSummary.sectionsSummary.pilotDeliverablesCount}{" "}
                    deliverable(s),{" "}
                    {reviewSummary.sectionsSummary.pilotAcceptanceCount}{" "}
                    acceptance criteria
                  </li>
                  <li>
                    Checklist: {reviewSummary.sectionsSummary.checklistTotal}{" "}
                    shared step(s) (
                    {reviewSummary.sectionsSummary.checklistBuyerInteractive}{" "}
                    buyer-interactive) · FAQs:{" "}
                    {reviewSummary.sectionsSummary.faqCount} · Booking CTA:{" "}
                    {reviewSummary.sectionsSummary.bookingUrl || "None"}
                  </li>
                </ul>
              </div>

              {reviewSummary.includedAssets.length > 0 && (
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Linked Asset</th>
                        <th>Kind</th>
                        <th>Live Check</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reviewSummary.includedAssets.map((asset) => (
                        <tr key={`${asset.kind}:${asset.id}`}>
                          <td>{asset.title}</td>
                          <td>{asset.kind}</td>
                          <td>
                            <span className="gtm-badge">
                              {asset.verified ? "Verified" : "Blocked"}
                            </span>
                          </td>
                          <td className="muted">{asset.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="gtm-notice">
                <strong>Explicitly Excluded from Buyer View:</strong>
                <ul style={{ margin: "0.3rem 0 0 1.2rem" }}>
                  {reviewSummary.excludedFromBuyer.map((ex, idx) => (
                    <li key={idx}>{ex}</li>
                  ))}
                </ul>
              </div>

              <label>
                <input
                  type="checkbox"
                  checked={humanConfirmed}
                  disabled={!reviewSummary.readyToPublish}
                  onChange={(e) => setHumanConfirmed(e.target.checked)}
                />
                I have reviewed this exact buyer-safe summary and approve
                publishing snapshot{" "}
                <code>{reviewSummary.snapshotHash.slice(0, 12)}</code>.
              </label>

              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={
                    busy || !reviewSummary.readyToPublish || !humanConfirmed
                  }
                  onClick={() => void handlePublishRoom()}
                >
                  Confirm &amp; Publish Buyer Room
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleRoomLifecycle(
                      "unpublish",
                      reviewSummary.roomId,
                      "Room unpublished and active buyer sessions closed.",
                    )
                  }
                >
                  Unpublish
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleRoomLifecycle(
                      "revoke_room",
                      reviewSummary.roomId,
                      "Room revoked and all tokens invalidated.",
                    )
                  }
                >
                  Revoke All Access
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleRoomLifecycle(
                      "delete",
                      reviewSummary.roomId,
                      "Buyer room deleted.",
                    )
                  }
                >
                  Delete Room
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Access Tokens & Opt-In Engagement */}
      {tab === "access" && (
        <div className="panel" style={{ display: "grid", gap: "1rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h3>Expiring Private Links &amp; Opt-In Engagement</h3>
              <p className="muted">
                Share expiring private links or access codes for published
                rooms. Links can be revoked anytime and are shown only once.
              </p>
            </div>
            {roomsList.length > 0 && (
              <label style={{ minWidth: "220px" }}>
                Room
                <select
                  value={activeRoomEntry?.room.id ?? ""}
                  onChange={(e) => {
                    setSelectedRoomId(e.target.value);
                    setIssuedSecret(null);
                  }}
                >
                  {roomsList.map((r) => (
                    <option key={r.room.id} value={r.room.id}>
                      {r.room.title} ({r.room.status})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {!activeRoomEntry ? (
            <p className="muted">Create and publish a buyer room first.</p>
          ) : (
            <>
              {activeRoomEntry.room.status !== "published" ? (
                <div className="gtm-notice">
                  This room is currently{" "}
                  <strong>{activeRoomEntry.room.status}</strong>. Review the
                  human-visible summary and publish it before issuing private
                  buyer access.{" "}
                  <button
                    type="button"
                    onClick={() =>
                      void openReviewForRoom(activeRoomEntry.room.id)
                    }
                  >
                    Review &amp; Publish
                  </button>
                </div>
              ) : (
                <form onSubmit={handleIssueToken}>
                  <div className="fields">
                    <label>
                      Buyer / stakeholder label
                      <input
                        type="text"
                        required
                        placeholder="e.g. Priya Nair — VP Operations"
                        value={tokenLabel}
                        onChange={(e) => setTokenLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      Buyer email (optional metadata, no email sent)
                      <input
                        type="email"
                        placeholder="buyer@company.com"
                        value={tokenEmail}
                        onChange={(e) => setTokenEmail(e.target.value)}
                      />
                    </label>
                    <label>
                      Expires in (days, 1–90)
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={tokenDays}
                        onChange={(e) =>
                          setTokenDays(
                            Math.max(
                              1,
                              Math.min(90, Number(e.target.value) || 14),
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Max uses (optional)
                      <input
                        type="number"
                        min={1}
                        max={100}
                        placeholder="Unlimited until expiry"
                        value={tokenMaxUses}
                        onChange={(e) => setTokenMaxUses(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="row" style={{ marginTop: "0.65rem" }}>
                    <button type="submit" className="primary" disabled={busy}>
                      Generate Private Access Link &amp; Code
                    </button>
                  </div>
                </form>
              )}

              {issuedSecret && (
                <div className="gtm-notice" role="status">
                  <strong>
                    One-time private credentials for {issuedSecret.label} (shown
                    once, never stored in plain text):
                  </strong>
                  <div style={{ marginTop: "0.45rem" }}>
                    <div>
                      Access Code: <code>{issuedSecret.token}</code>
                    </div>
                    <div style={{ marginTop: "0.25rem" }}>
                      Private Fragment Link: <code>{fullShareUrl}</code>
                    </div>
                  </div>
                  <div className="row" style={{ marginTop: "0.55rem" }}>
                    <button
                      type="button"
                      className="primary"
                      onClick={() =>
                        copyToClipboard(fullShareUrl, "Private room link")
                      }
                    >
                      Copy Private Link
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(issuedSecret.token, "Room access code")
                      }
                    >
                      Copy Access Code
                    </button>
                  </div>
                </div>
              )}

              {/* Opt-In Engagement Summary */}
              <div className="gtm-notice">
                <strong>Measurable Engagement (Opt-In Only):</strong>{" "}
                {activeRoomEntry.engagement.optedInBuyers === 0 ? (
                  <span>
                    No buyers have opted in to engagement tracking for this
                    room.
                  </span>
                ) : (
                  <span>
                    {activeRoomEntry.engagement.optedInBuyers} opted-in buyer(s)
                    · {activeRoomEntry.engagement.totalEvents} event(s) · ROI
                    modeled: {activeRoomEntry.engagement.roiModeledCount} · FAQs
                    opened: {activeRoomEntry.engagement.faqOpenedCount} ·
                    Booking CTA clicks:{" "}
                    {activeRoomEntry.engagement.ctaClickedCount} · Last
                    activity:{" "}
                    {formatDate(activeRoomEntry.engagement.lastEventAt)}
                  </span>
                )}
              </div>

              {/* Tokens Table */}
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Stakeholder</th>
                      <th>Token Preview</th>
                      <th>Status</th>
                      <th>Expires</th>
                      <th>Uses / Sessions</th>
                      <th>Engagement Consent</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeTokens.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="muted">
                          No access tokens issued yet for this room.
                        </td>
                      </tr>
                    ) : (
                      activeTokens.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.label}</strong>
                            {t.buyerEmail && (
                              <div className="muted">{t.buyerEmail}</div>
                            )}
                          </td>
                          <td>
                            <code>{t.tokenPreview}</code>
                          </td>
                          <td>
                            <span className="gtm-badge">{t.status}</span>
                          </td>
                          <td>{formatDate(t.expiresAt)}</td>
                          <td>
                            {t.usesCount}
                            {t.maxUses ? `/${t.maxUses}` : ""} ·{" "}
                            {t.activeSessionsCount} active
                          </td>
                          <td>
                            {t.engagementOptIn
                              ? `Opted in (${t.engagementEventsCount} events)`
                              : "Not opted in"}
                          </td>
                          <td>
                            {t.status === "active" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRevokeToken(t.id)}
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Room Audit Log */}
              {(summaryData?.audit ?? []).length > 0 && (
                <details>
                  <summary>
                    Recent Room Security &amp; Activity Audit (no secrets or
                    URLs logged)
                  </summary>
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Actor</th>
                          <th>Action</th>
                          <th>Summary</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(summaryData?.audit ?? []).slice(0, 20).map((a) => (
                          <tr key={a.id}>
                            <td>{formatDate(a.createdAt)}</td>
                            <td>{a.actor}</td>
                            <td>
                              <code>{a.action}</code>
                            </td>
                            <td>{a.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 5: Buyer Questions & Mutual Progress */}
      {tab === "questions" && (
        <div className="panel" style={{ display: "grid", gap: "1rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3>Buyer Questions &amp; Mutual Checklist Progress</h3>
            <div className="row">
              {roomsList.length > 0 && (
                <select
                  aria-label="Select room"
                  value={activeRoomEntry?.room.id ?? ""}
                  onChange={(e) => setSelectedRoomId(e.target.value)}
                >
                  {roomsList.map((r) => (
                    <option key={r.room.id} value={r.room.id}>
                      {r.room.title}
                    </option>
                  ))}
                </select>
              )}
              {activeRoomEntry &&
                asStr(asRec(activeRoomEntry.room.data).mutualPlanId) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await run("sync_mutual_plan", {
                          roomId: activeRoomEntry.room.id,
                        });
                        setNotice({
                          kind: "ok",
                          text: "Synced shared steps from linked mutual action plan.",
                        });
                        await loadSummary();
                      } catch (err) {
                        setNotice({
                          kind: "err",
                          text:
                            err instanceof Error
                              ? err.message
                              : "Could not sync mutual plan.",
                        });
                      }
                    }}
                  >
                    Sync Mutual Plan
                  </button>
                )}
              <button type="button" onClick={() => go("rescue")}>
                Open Mutual Plans
              </button>
            </div>
          </div>

          {!activeRoomEntry ? (
            <p className="muted">No buyer rooms available yet.</p>
          ) : (
            <>
              <div className="gtm-notice">
                Buyer checklist progress:{" "}
                <strong>
                  {asNum(
                    asRec(
                      asRec(activeRoomEntry.room.data).buyerChecklistProgress,
                    ).completed,
                    0,
                  )}{" "}
                  /{" "}
                  {asNum(
                    asRec(
                      asRec(activeRoomEntry.room.data).buyerChecklistProgress,
                    ).total,
                    0,
                  )}
                </strong>{" "}
                completed
                {asStr(asRec(activeRoomEntry.room.data).lastBuyerProgressAt)
                  ? ` · Last buyer update: ${formatDate(asStr(asRec(activeRoomEntry.room.data).lastBuyerProgressAt))}`
                  : ""}
              </div>

              {activeQuestions.length === 0 ? (
                <p className="muted">
                  No buyer questions yet. Questions submitted on{" "}
                  <code>/room</code> appear here automatically.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "0.55rem" }}>
                  {activeQuestions.map((q) => (
                    <div key={q.id} className="gtm-notice">
                      <div
                        className="row"
                        style={{ justifyContent: "space-between" }}
                      >
                        <strong>
                          {q.by} ({q.role === "buyer" ? "Buyer" : "Staff"})
                        </strong>
                        <span className="muted">{formatDate(q.createdAt)}</span>
                      </div>
                      <p
                        style={{ marginTop: "0.35rem", whiteSpace: "pre-line" }}
                      >
                        {q.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleReplyQuestion}>
                <label>
                  Reply to buyer in this room
                  <textarea
                    rows={3}
                    required
                    placeholder="Write a clear, buyer-safe response…"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                </label>
                <div className="row" style={{ marginTop: "0.55rem" }}>
                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !replyText.trim()}
                  >
                    Post Staff Reply
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
