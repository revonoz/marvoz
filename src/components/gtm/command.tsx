"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Play,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { Item, PanelProps } from "@/lib/gtm/model";
import type { AllowedDispatchOp } from "@/lib/gtm/command";

// ---------------------------------------------------------------------------
// Constants & Pure Helpers (Client-Safe, Zero Server Imports)
// ---------------------------------------------------------------------------

type TabKey =
  "briefing" | "ai" | "workflows" | "agents" | "approvals" | "analytics";

const VALID_TAB_KEYS: Record<TabKey, true> = {
  briefing: true,
  ai: true,
  workflows: true,
  agents: true,
  approvals: true,
  analytics: true,
};

function parseTabParam(raw: string | null): TabKey {
  if (raw && Object.prototype.hasOwnProperty.call(VALID_TAB_KEYS, raw)) {
    return raw as TabKey;
  }
  return "briefing";
}

const OP_OPTIONS: Array<{
  op: AllowedDispatchOp;
  label: string;
  section: string;
  adminOnly: boolean;
  needsQuery: boolean;
}> = [
  {
    op: "discover:score",
    label: "Score Target (discover:score)",
    section: "discover",
    adminOnly: false,
    needsQuery: false,
  },
  {
    op: "engage:draft",
    label: "Draft Outreach (engage:draft)",
    section: "engage",
    adminOnly: false,
    needsQuery: false,
  },
  {
    op: "sales:prepare",
    label: "Prepare Meeting Brief (sales:prepare)",
    section: "sales",
    adminOnly: false,
    needsQuery: false,
  },
  {
    op: "revenue:report",
    label: "Draft Internal Report (revenue:report)",
    section: "revenue",
    adminOnly: false,
    needsQuery: false,
  },
  {
    op: "demand:refresh",
    label: "Refresh Buying Signals (demand:refresh)",
    section: "demand",
    adminOnly: false,
    needsQuery: false,
  },
  {
    op: "discover:search",
    label: "Discovery Search [Admin Only] (discover:search)",
    section: "discover",
    adminOnly: true,
    needsQuery: true,
  },
  {
    op: "discover:monitor",
    label: "Monitor Target Signals [Admin Only] (discover:monitor)",
    section: "discover",
    adminOnly: true,
    needsQuery: false,
  },
  {
    op: "radar:search",
    label: "Radar Opportunity Search [Admin Only] (radar:search)",
    section: "radar",
    adminOnly: true,
    needsQuery: true,
  },
];

const ADMIN_ONLY_MAP: Partial<Record<AllowedDispatchOp, true>> = {
  "discover:search": true,
  "discover:monitor": true,
  "radar:search": true,
};

const POSITIVE_INTENTS: Record<string, true> = {
  positive: true,
  meeting: true,
  referral: true,
  question: true,
};
const NON_HUMAN_INTENTS: Record<string, true> = {
  bounce: true,
  ooo: true,
};

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function isNonHuman(intent: string): boolean {
  const n = intent.trim().toLowerCase();
  return (
    NON_HUMAN_INTENTS[n] === true ||
    /\b(bounce|bounced|ooo|out of office)\b/i.test(n)
  );
}

function isPositive(intent: string): boolean {
  const n = intent.trim().toLowerCase();
  if (!n) return false;
  if (POSITIVE_INTENTS[n] === true) return true;
  if (
    /\b(unsubscribe|bounce|bounced|opt[- ]?out|spam|stop|not interested|not_now|objection|declined|negative|ooo|out of office)\b/i.test(
      n,
    )
  ) {
    return false;
  }
  return /\b(positive|interest|interested|meeting|referral|question|book|booked|demo|rfq|proposal|qualified|yes|pricing|intro|agreed)\b/i.test(
    n,
  );
}

function wilson(k: number, n: number): [number, number] {
  if (n <= 0) return [0, 0];
  const z = 1.959963984540054;
  const p = Math.max(0, Math.min(1, k / n));
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [
    Number(Math.max(0, center - margin).toFixed(4)),
    Number(Math.min(1, center + margin).toFixed(4)),
  ];
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

function twoPropPValue(k1: number, n1: number, k2: number, n2: number): number {
  if (n1 <= 0 || n2 <= 0) return 1;
  const pooled = (k1 + k2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (se === 0) return 1;
  const z = Math.abs(k1 / n1 - k2 / n2) / se;
  return Number(
    Math.max(0, Math.min(1, 1 - erfApprox(z / Math.SQRT2))).toFixed(4),
  );
}

function pct(v: number | null): string {
  return v === null ? "—" : `${(v * 100).toFixed(1)}%`;
}

function shortTime(iso: string): string {
  if (!iso) return "—";
  return iso.slice(0, 16).replace("T", " ");
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

// ---------------------------------------------------------------------------
// Local Editable Form Types
// ---------------------------------------------------------------------------

interface EditableGate {
  id: string;
  type:
    | "score_gte"
    | "score_lte"
    | "has_signal"
    | "no_recent_message"
    | "has_approved_knowledge"
    | "target_review_in"
    | "deal_stage_in";
  value: string;
}

interface EditableStep {
  id: string;
  kind: "dispatch" | "create_task" | "request_approval";
  op: AllowedDispatchOp;
  queryTemplate: string;
  taskTitle: string;
  taskOwner: "staff" | "client";
  note: string;
  requireApproval: boolean;
}

interface EditableVariant {
  id: string;
  label: string;
  guidance: string;
}

interface DryRunPreview {
  title: string;
  summary: string;
  details: Array<{ label: string; outcome: string; detail: string }>;
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export default function CommandPanel(props: PanelProps) {
  const { campaign, role, service, items, busy, run, go } = props;
  const isAdmin = role === "admin";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");

  const [tab, setTab] = useState<TabKey>(() => parseTabParam(urlTab));

  useEffect(() => {
    setTab(parseTabParam(urlTab));
  }, [urlTab]);

  function selectTab(next: TabKey) {
    setTab(next);
    if (!pathname) return;
    const params = new URLSearchParams(searchParams.toString());
    if (next === "briefing") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  // Briefing state
  const [showAcked, setShowAcked] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskTargetId, setTaskTargetId] = useState("");
  const [taskOwner, setTaskOwner] = useState<"staff" | "client">("staff");
  const [taskDue, setTaskDue] = useState("");
  const [taskNote, setTaskNote] = useState("");

  // AI Command Center state
  const [cmdPrompt, setCmdPrompt] = useState("");
  const [cmdUseAi, setCmdUseAi] = useState(false);
  const [selectedPlanOps, setSelectedPlanOps] = useState<
    Record<string, boolean>
  >({});

  // Workflow Builder state
  const [wfEditId, setWfEditId] = useState<string | null>(null);
  const [wfTitle, setWfTitle] = useState("");
  const [wfDesc, setWfDesc] = useState("");
  const [wfStatus, setWfStatus] = useState<"active" | "paused">("paused");
  const [wfTriggerType, setWfTriggerType] = useState<
    | "manual"
    | "schedule"
    | "signal"
    | "score_threshold"
    | "inbound_reply"
    | "deal_stalled"
  >("score_threshold");
  const [wfInterval, setWfInterval] = useState(0);
  const [wfSignalKw, setWfSignalKw] = useState("");
  const [wfMinScore, setWfMinScore] = useState(70);
  const [wfStalledDays, setWfStalledDays] = useState(7);
  const [wfIntentMatch, setWfIntentMatch] = useState("");
  const [wfMaxTargets, setWfMaxTargets] = useState(5);
  const [wfCooldown, setWfCooldown] = useState(1440);
  const [wfGates, setWfGates] = useState<EditableGate[]>([
    { id: "g1", type: "score_gte", value: "70" },
    { id: "g2", type: "no_recent_message", value: "7" },
  ]);
  const [wfSteps, setWfSteps] = useState<EditableStep[]>([
    {
      id: "s1",
      kind: "dispatch",
      op: "engage:draft",
      queryTemplate: "",
      taskTitle: "",
      taskOwner: "staff",
      note: "Draft outreach for high-fit target",
      requireApproval: true,
    },
  ]);
  const [wfPreview, setWfPreview] = useState<DryRunPreview | null>(null);

  // Agent Builder state
  const [agEditId, setAgEditId] = useState<string | null>(null);
  const [agTitle, setAgTitle] = useState("");
  const [agRoleTitle, setAgRoleTitle] = useState("");
  const [agSpecialty, setAgSpecialty] = useState<
    | "discovery"
    | "radar"
    | "engagement"
    | "sales"
    | "reporting"
    | "triage"
    | "demand"
  >("engagement");
  const [agInstructions, setAgInstructions] = useState("");
  const [agOps, setAgOps] = useState<AllowedDispatchOp[]>(["engage:draft"]);
  const [agMaxRun, setAgMaxRun] = useState(3);
  const [agMaxDay, setAgMaxDay] = useState(10);
  const [agMinScore, setAgMinScore] = useState(70);
  const [agSchedule, setAgSchedule] = useState(0);
  const [agRequireApproval, setAgRequireApproval] = useState(true);
  const [agStatus, setAgStatus] = useState<"active" | "paused">("paused");
  const [agPreview, setAgPreview] = useState<DryRunPreview | null>(null);

  // Approval state
  const [appTitle, setAppTitle] = useState("");
  const [appTargetId, setAppTargetId] = useState("");
  const [appDue, setAppDue] = useState("");
  const [appNote, setAppNote] = useState("");
  const [appOp, setAppOp] = useState<"" | AllowedDispatchOp>("");
  const [appQuery, setAppQuery] = useState("");
  const [decisionReasons, setDecisionReasons] = useState<
    Record<string, string>
  >({});

  // Experiment Builder & Conclude state
  const [expEditId, setExpEditId] = useState<string | null>(null);
  const [expTitle, setExpTitle] = useState("");
  const [expKey, setExpKey] = useState("");
  const [expChannel, setExpChannel] = useState("email");
  const [expMetric, setExpMetric] = useState<
    "reply_rate" | "positive_intent_rate" | "meeting_rate"
  >("reply_rate");
  const [expMinSample, setExpMinSample] = useState(20);
  const [expHypothesis, setExpHypothesis] = useState("");
  const [expVariants, setExpVariants] = useState<EditableVariant[]>([
    {
      id: "A",
      label: "Control (Problem-Led)",
      guidance: "Lead with observed operational gap.",
    },
    {
      id: "B",
      label: "Challenger (Proof-Led)",
      guidance: "Lead with concrete customer proof point.",
    },
  ]);
  const [concludeWinner, setConcludeWinner] = useState<Record<string, string>>(
    {},
  );
  const [concludeNotes, setConcludeNotes] = useState<Record<string, string>>(
    {},
  );
  const [concludeOverride, setConcludeOverride] = useState<
    Record<string, boolean>
  >({});

  async function exec(
    action: string,
    payload: unknown,
    successText?: string,
  ): Promise<unknown> {
    setFeedback(null);
    try {
      const res = await run(action, payload);
      if (successText) setFeedback({ kind: "ok", text: successText });
      return res;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Command action could not be completed.";
      setFeedback({ kind: "error", text: msg });
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Derived Live State from Store Items & Campaign
  // -------------------------------------------------------------------------

  const targetById = useMemo(() => {
    const map = new Map<string, (typeof campaign.targets)[number]>();
    for (const t of campaign.targets) map.set(t.id, t);
    return map;
  }, [campaign.targets]);

  const derived = useMemo(() => {
    const nowMs = Date.now();
    const today = new Date(nowMs).toISOString().slice(0, 10);

    const byKind = new Map<string, Item[]>();
    const latestScore = new Map<
      string,
      { score: number; reasons: string[]; updatedAt: string }
    >();
    const msgsByTarget = new Map<string, Item[]>();
    const signalsByTarget = new Map<string, Item[]>();
    const dealsByTarget = new Map<string, Item[]>();
    const meetingsByTarget = new Map<string, Item[]>();
    const proposalsByTarget = new Map<string, Item[]>();
    let approvedKnowledge = 0;

    for (const it of items) {
      const arr = byKind.get(it.kind);
      if (arr) arr.push(it);
      else byKind.set(it.kind, [it]);

      if (
        (it.kind === "knowledge" || it.kind === "passport") &&
        it.status === "approved"
      ) {
        approvedKnowledge++;
      }
      if (it.kind === "score" && it.targetId) {
        const s = asNum(it.data.score, -1);
        if (s >= 0) {
          const prev = latestScore.get(it.targetId);
          if (!prev || it.updatedAt > prev.updatedAt) {
            latestScore.set(it.targetId, {
              score: s,
              reasons: Array.isArray(it.data.reasons)
                ? it.data.reasons.filter(
                    (r): r is string => typeof r === "string",
                  )
                : [],
              updatedAt: it.updatedAt,
            });
          }
        }
      }
      if (it.targetId) {
        if (it.kind === "message") {
          const m = msgsByTarget.get(it.targetId) ?? [];
          m.push(it);
          msgsByTarget.set(it.targetId, m);
        } else if (it.kind === "signal") {
          const s = signalsByTarget.get(it.targetId) ?? [];
          s.push(it);
          signalsByTarget.set(it.targetId, s);
        } else if (it.kind === "deal") {
          const d = dealsByTarget.get(it.targetId) ?? [];
          d.push(it);
          dealsByTarget.set(it.targetId, d);
        } else if (it.kind === "meeting") {
          const mt = meetingsByTarget.get(it.targetId) ?? [];
          mt.push(it);
          meetingsByTarget.set(it.targetId, mt);
        } else if (it.kind === "proposal") {
          const pr = proposalsByTarget.get(it.targetId) ?? [];
          pr.push(it);
          proposalsByTarget.set(it.targetId, pr);
        }
      }
    }

    const ackMap = new Map<string, string>();
    for (const n of byKind.get("notification") ?? []) {
      const fp = asStr(n.data.fingerprint);
      if (fp) ackMap.set(fp, n.status);
    }

    type AlertRow = {
      fingerprint: string;
      priority: "P0" | "P1" | "P2" | "P3";
      category: string;
      title: string;
      detail: string;
      evidence: string;
      section: string;
      targetId: string;
      itemId?: string;
      adminOnly?: boolean;
      acknowledged: boolean;
    };

    const alerts: AlertRow[] = [];
    const addAlert = (a: Omit<AlertRow, "acknowledged">) => {
      const st = ackMap.get(a.fingerprint);
      if (st === "dismissed") return;
      alerts.push({ ...a, acknowledged: st === "acknowledged" });
    };

    if (approvedKnowledge === 0) {
      addAlert({
        fingerprint: "readiness:no-approved-knowledge",
        priority: "P1",
        category: "readiness",
        title: "No approved knowledge or passport context",
        detail:
          "Approve at least one knowledge or passport item so prompts reflect verified client facts.",
        evidence: "0 approved knowledge/passport items",
        section: "knowledge",
        targetId: "",
      });
    }

    const approvals = byKind.get("approval") ?? [];
    const pendingApprovals = approvals.filter((a) => a.status === "pending");
    for (const a of pendingApprovals) {
      const isInternal = asBool(a.data.internal);
      const op = asRec(a.data.operation);
      const opKey = asStr(op.op) as AllowedDispatchOp;
      const adminOnly =
        asBool(a.data.adminOnly) || ADMIN_ONLY_MAP[opKey] === true;
      const ageDays = Math.floor((nowMs - Date.parse(a.createdAt)) / 86400000);
      const overdue = a.due && a.due.slice(0, 10) < today;
      addAlert({
        fingerprint: `approval:${a.id}`,
        priority: overdue || ageDays >= 1 ? "P0" : "P1",
        category: "approval",
        title: `${isInternal ? "Internal approval" : "Client approval"} pending: ${a.title}`,
        detail: asStr(a.data.note, "Human decision required."),
        evidence: `Created ${a.createdAt.slice(0, 10)}${adminOnly ? " · Admin required" : ""}${!isInternal ? " · Client/Portal" : ""}`,
        section: isInternal ? "command" : "delivery",
        targetId: a.targetId,
        itemId: a.id,
        adminOnly,
      });
    }

    const messages = byKind.get("message") ?? [];
    const humanReceived = messages.filter(
      (m) => m.status === "received" && !isNonHuman(asStr(m.data.intent)),
    );
    for (const m of humanReceived) {
      const tMsgs = m.targetId ? (msgsByTarget.get(m.targetId) ?? []) : [];
      if (
        tMsgs.some(
          (o) =>
            (o.status === "sent" || o.status === "draft") &&
            o.createdAt > m.createdAt,
        )
      ) {
        continue;
      }
      const intent = asStr(m.data.intent, "unspecified");
      const hot = isPositive(intent);
      const target = m.targetId ? targetById.get(m.targetId) : undefined;
      addAlert({
        fingerprint: `reply:${m.id}`,
        priority: hot ? "P0" : "P1",
        category: "reply",
        title: `${hot ? "Hot reply" : "Unanswered reply"}: ${target?.company || m.title}`,
        detail: `Intent: ${intent}. Draft and review a human-approved response.`,
        evidence: `Received ${m.createdAt.slice(0, 10)} via ${asStr(m.data.channel, "inbox")}`,
        section: "engage",
        targetId: m.targetId,
        itemId: m.id,
      });
    }

    const tasks = byKind.get("task") ?? [];
    const openTasks = tasks.filter((t) => t.status === "open");
    for (const t of openTasks) {
      const d = t.due ? t.due.slice(0, 10) : "";
      const owner = asStr(t.data.owner, "staff");
      if (d && d < today) {
        addAlert({
          fingerprint: `task-overdue:${t.id}`,
          priority: "P0",
          category: "task",
          title: `Overdue ${owner} task: ${t.title}`,
          detail: asStr(t.data.note, "Action overdue."),
          evidence: `Due ${d} · Owner: ${owner}`,
          section: owner === "client" ? "delivery" : "command",
          targetId: t.targetId,
          itemId: t.id,
        });
      } else if (d === today) {
        addAlert({
          fingerprint: `task-today:${t.id}`,
          priority: "P1",
          category: "task",
          title: `Due today (${owner}): ${t.title}`,
          detail: asStr(t.data.note, "Scheduled today."),
          evidence: `Due ${d}`,
          section: owner === "client" ? "delivery" : "command",
          targetId: t.targetId,
          itemId: t.id,
        });
      }
    }

    const meetings = byKind.get("meeting") ?? [];
    for (const mtg of meetings.filter((m) => m.status === "scheduled")) {
      const d = mtg.due ? mtg.due.slice(0, 10) : "";
      const soon =
        d !== "" &&
        Date.parse(d) <= nowMs + 2 * 86400000 &&
        Date.parse(d) >= nowMs - 86400000;
      const hasProp = mtg.targetId
        ? (proposalsByTarget.get(mtg.targetId)?.length ?? 0) > 0
        : false;
      if (soon || !hasProp) {
        addAlert({
          fingerprint: `meeting:${mtg.id}`,
          priority: soon ? "P1" : "P2",
          category: "meeting",
          title: `Meeting prep: ${mtg.title}`,
          detail: hasProp
            ? "Confirm final talking points before the call."
            : "No proposal or brief attached yet.",
          evidence: `${d ? `Scheduled ${d}` : "Scheduled"} · Proposals: ${hasProp ? "yes" : "none"}`,
          section: "sales",
          targetId: mtg.targetId,
          itemId: mtg.id,
        });
      }
    }

    const deals = byKind.get("deal") ?? [];
    for (const dl of deals.filter(
      (d) => d.status !== "won" && d.status !== "lost",
    )) {
      const stale = Math.floor((nowMs - Date.parse(dl.updatedAt)) / 86400000);
      if (stale >= 7) {
        addAlert({
          fingerprint: `deal-stalled:${dl.id}`,
          priority: stale >= 14 ? "P0" : "P1",
          category: "deal",
          title: `Stalled deal (${dl.status}): ${dl.title}`,
          detail: `No progress logged for ${stale} days.`,
          evidence: `Last updated ${dl.updatedAt.slice(0, 10)}`,
          section: "sales",
          targetId: dl.targetId,
          itemId: dl.id,
        });
      }
    }

    for (const t of campaign.targets) {
      if (t.review === "Excluded") continue;
      const sc = latestScore.get(t.id);
      if (
        sc &&
        sc.score >= 70 &&
        (msgsByTarget.get(t.id)?.length ?? 0) === 0 &&
        (dealsByTarget.get(t.id)?.length ?? 0) === 0
      ) {
        addAlert({
          fingerprint: `target-ready:${t.id}`,
          priority: "P1",
          category: "target",
          title: `High-score target ready for outreach: ${t.company} (${sc.score}/100)`,
          detail: sc.reasons[0] || "Scored >= 70 with no outreach draft yet.",
          evidence: `Score ${sc.score}/100 · 0 messages`,
          section: "engage",
          targetId: t.id,
        });
      }
    }

    const draftMsgs = messages.filter((m) => m.status === "draft");
    if (draftMsgs.length > 0) {
      addAlert({
        fingerprint: `drafts-count:${draftMsgs.length}`,
        priority: "P2",
        category: "reply",
        title: `${draftMsgs.length} outreach draft(s) awaiting human review`,
        detail: "No autonomous sends — review drafts in Engagement.",
        evidence: `${draftMsgs.length} draft message(s)`,
        section: "engage",
        targetId: draftMsgs[0]?.targetId ?? "",
      });
    }

    for (const dna of byKind.get("opportunity_dna") ?? []) {
      if (dna.status !== "open") continue;
      const corr = asRec(dna.data.corroboration);
      const score = asNum(corr.score, 0);
      const conf = asStr(corr.confidence);
      if (score >= 60 && (conf === "high" || conf === "moderate")) {
        addAlert({
          fingerprint: `demand-review:${dna.id}`,
          priority: conf === "high" ? "P1" : "P2",
          category: "target",
          title: `Buying signal ready for review: ${asStr(dna.data.company, dna.title)} (${score}/100)`,
          detail: asStr(
            dna.data.next,
            "Validate or dismiss this buying signal to create tasks, sales deals, or room briefs.",
          ),
          evidence: `Confidence: ${conf} · ${asNum(corr.sourceCount, 0)} source family(ies)`,
          section: "demand",
          targetId: dna.targetId,
          itemId: dna.id,
        });
      }
      const cal = asRec(dna.data.calendarEntry);
      const expDate = asStr(cal.expectedDate);
      if (expDate) {
        const daysLeft = Math.ceil((Date.parse(expDate) - nowMs) / 86400000);
        const lead = asNum(cal.prepLeadDays, 14);
        if (daysLeft >= 0 && daysLeft <= Math.min(lead, 14)) {
          addAlert({
            fingerprint: `demand-cal:${dna.id}:${expDate}`,
            priority: daysLeft <= 7 ? "P0" : "P1",
            category: "target",
            title: `Buyer window approaching (${daysLeft}d): ${asStr(cal.title, dna.title)}`,
            detail: asStr(
              cal.recommendedPrep,
              "Begin pre-positioning before buyer deadline.",
            ),
            evidence: `Expected ${expDate} · Prep lead ${lead}d`,
            section: "demand",
            targetId: dna.targetId,
            itemId: dna.id,
          });
        }
      }
    }

    const prioOrder = { P0: 0, P1: 1, P2: 2, P3: 3 };
    alerts.sort((a, b) => {
      if (a.acknowledged !== b.acknowledged) return a.acknowledged ? 1 : -1;
      return prioOrder[a.priority] - prioOrder[b.priority];
    });

    // Experiments analysis (mirrors server exact Wilson + two-proportion z-test)
    const savedExps = byKind.get("experiment") ?? [];
    const definedKeys = new Set<string>();
    const sentMessages = messages.filter((m) => m.status === "sent");

    type ExpView = {
      id: string;
      key: string;
      title: string;
      status: string;
      channel: string;
      hypothesis: string;
      metric: "reply_rate" | "positive_intent_rate" | "meeting_rate";
      minSample: number;
      discoveredOnly: boolean;
      recordedWinner: string;
      variants: Array<{
        id: string;
        label: string;
        guidance: string;
        sent: number;
        replies: number;
        positiveReplies: number;
        meetings: number;
        metricCount: number;
        rate: number | null;
        ciLow: number;
        ciHigh: number;
      }>;
      verdict: "insufficient_sample" | "inconclusive" | "significant_winner";
      leadingVariantId: string | null;
      lift: number | null;
      pValue: number | null;
      summary: string;
    };

    const computeExp = (cfg: {
      id: string;
      key: string;
      title: string;
      status: string;
      channel: string;
      hypothesis: string;
      metric: "reply_rate" | "positive_intent_rate" | "meeting_rate";
      minSample: number;
      definedVariants: EditableVariant[];
      discoveredOnly: boolean;
      recordedWinner: string;
    }): ExpView => {
      const matchIds = new Set(
        [cfg.id, cfg.key].filter(Boolean).map((s) => s.toLowerCase()),
      );
      const expMsgs = messages.filter((m) => {
        const eid = asStr(m.data.experimentId).trim().toLowerCase();
        return eid !== "" && matchIds.has(eid);
      });
      const expSent = expMsgs.filter((m) => m.status === "sent");
      const expRecv = expMsgs.filter(
        (m) => m.status === "received" && !isNonHuman(asStr(m.data.intent)),
      );

      const vMap = new Map<
        string,
        { id: string; label: string; guidance: string; sent: Item[] }
      >();
      for (const v of cfg.definedVariants) {
        vMap.set(v.id.toLowerCase(), { ...v, sent: [] });
      }
      for (const s of expSent) {
        const rv = asStr(s.data.variant).trim();
        if (!rv) continue;
        const k = rv.toLowerCase();
        const b = vMap.get(k) ?? {
          id: rv,
          label: `Variant ${rv}`,
          guidance: "",
          sent: [],
        };
        b.sent.push(s);
        vMap.set(k, b);
      }

      const vStats = [...vMap.values()].map((b) => {
        const units = new Map<string, Item>();
        for (const s of b.sent) {
          const uk =
            s.targetId || asStr(s.data.email).trim().toLowerCase() || s.id;
          const prev = units.get(uk);
          if (!prev || s.createdAt < prev.createdAt) units.set(uk, s);
        }
        let replies = 0;
        let positiveReplies = 0;
        let mtgCount = 0;
        for (const [, sentItem] of units) {
          const sEmail = asStr(sentItem.data.email).trim().toLowerCase();
          const sThread = asStr(sentItem.data.threadId).trim();
          const vLow = b.id.toLowerCase();
          const matched = new Map<string, Item>();
          for (const r of humanReceived) {
            if (
              asStr(r.data.outboundMessageId) === sentItem.id ||
              (sThread !== "" && asStr(r.data.threadId).trim() === sThread)
            ) {
              matched.set(r.id, r);
            } else if (
              r.createdAt >= sentItem.createdAt &&
              !asStr(r.data.outboundMessageId) &&
              ((sentItem.targetId && r.targetId === sentItem.targetId) ||
                (sEmail && asStr(r.data.email).trim().toLowerCase() === sEmail))
            ) {
              matched.set(r.id, r);
            }
          }
          for (const r of expRecv) {
            if (
              asStr(r.data.variant).trim().toLowerCase() === vLow &&
              ((sentItem.targetId && r.targetId === sentItem.targetId) ||
                (sEmail && asStr(r.data.email).trim().toLowerCase() === sEmail))
            ) {
              matched.set(r.id, r);
            }
          }
          const rList = [...matched.values()];
          if (rList.length > 0) {
            replies++;
            if (rList.some((r) => isPositive(asStr(r.data.intent)))) {
              positiveReplies++;
            }
          }
          if (
            sentItem.targetId &&
            (meetings.some(
              (mt) =>
                mt.targetId === sentItem.targetId &&
                mt.status !== "cancelled" &&
                mt.createdAt >= sentItem.createdAt,
            ) ||
              deals.some(
                (dl) =>
                  dl.targetId === sentItem.targetId &&
                  dl.createdAt >= sentItem.createdAt,
              ))
          ) {
            mtgCount++;
          }
        }
        const n = units.size;
        const mc =
          cfg.metric === "positive_intent_rate"
            ? positiveReplies
            : cfg.metric === "meeting_rate"
              ? mtgCount
              : replies;
        const [ciLow, ciHigh] = wilson(mc, n);
        return {
          id: b.id,
          label: b.label,
          guidance: b.guidance,
          sent: n,
          replies,
          positiveReplies,
          meetings: mtgCount,
          metricCount: mc,
          rate: n > 0 ? Number((mc / n).toFixed(4)) : null,
          ciLow,
          ciHigh,
        };
      });

      const sorted = [...vStats].sort(
        (a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.sent - a.sent,
      );
      const top = sorted[0];
      const second = sorted[1];
      if (!top || !second) {
        return {
          ...cfg,
          variants: vStats,
          verdict: "insufficient_sample",
          leadingVariantId: null,
          lift: null,
          pValue: null,
          summary: "At least two variants with sent messages are required.",
        };
      }
      const pVal = twoPropPValue(
        top.metricCount,
        top.sent,
        second.metricCount,
        second.sent,
      );
      const lift =
        top.rate !== null && second.rate !== null
          ? Number((top.rate - second.rate).toFixed(4))
          : null;
      if (top.sent < cfg.minSample || second.sent < cfg.minSample) {
        return {
          ...cfg,
          variants: vStats,
          verdict: "insufficient_sample",
          leadingVariantId: null,
          lift,
          pValue: top.sent > 0 && second.sent > 0 ? pVal : null,
          summary: `Insufficient sample (${top.id}: n=${top.sent}, ${second.id}: n=${second.sent}; need >= ${cfg.minSample} per variant). Do not declare a winner yet.`,
        };
      }
      if (pVal < 0.05 && lift !== null && lift > 0) {
        return {
          ...cfg,
          variants: vStats,
          verdict: "significant_winner",
          leadingVariantId: top.id,
          lift,
          pValue: pVal,
          summary: `${top.label} leads ${second.label} by +${(lift * 100).toFixed(1)}pp (p=${pVal}, 95% CI ${pct(top.ciLow)}–${pct(top.ciHigh)}).`,
        };
      }
      return {
        ...cfg,
        variants: vStats,
        verdict: "inconclusive",
        leadingVariantId: null,
        lift,
        pValue: pVal,
        summary: `Inconclusive at 95% confidence (p=${pVal} >= 0.05). Continue collecting samples.`,
      };
    };

    const experiments: ExpView[] = [];
    for (const exp of savedExps) {
      const k = asStr(exp.data.key) || exp.id;
      definedKeys.add(exp.id.toLowerCase());
      definedKeys.add(k.toLowerCase());
      const vArr = Array.isArray(exp.data.variants)
        ? exp.data.variants
            .map((v) => asRec(v))
            .filter((v) => asStr(v.id))
            .map((v) => ({
              id: asStr(v.id),
              label: asStr(v.label, asStr(v.id)),
              guidance: asStr(v.guidance),
            }))
        : [];
      const mRaw = asStr(exp.data.metric, "reply_rate");
      const metric =
        mRaw === "positive_intent_rate" || mRaw === "meeting_rate"
          ? mRaw
          : "reply_rate";
      experiments.push(
        computeExp({
          id: exp.id,
          key: k,
          title: exp.title,
          status: exp.status,
          channel: asStr(exp.data.channel, "email"),
          hypothesis: asStr(exp.data.hypothesis),
          metric,
          minSample: Math.max(
            5,
            asNum(exp.data.minSample, asNum(exp.data.minSamplePerVariant, 20)),
          ),
          definedVariants: vArr,
          discoveredOnly: false,
          recordedWinner: asStr(exp.data.winner),
        }),
      );
    }

    const extraIds = new Set<string>();
    for (const m of messages) {
      const eid = asStr(m.data.experimentId).trim();
      if (eid && !definedKeys.has(eid.toLowerCase())) extraIds.add(eid);
    }
    for (const eid of extraIds) {
      experiments.push(
        computeExp({
          id: eid,
          key: eid,
          title: `Detected from Messages: ${eid}`,
          status: "active",
          channel: "mixed",
          hypothesis: "Auto-detected from engage message items.",
          metric: "reply_rate",
          minSample: 20,
          definedVariants: [],
          discoveredOnly: true,
          recordedWinner: "",
        }),
      );
    }

    // Score-band calibration
    const scoreBands = [
      { label: "85-100", min: 85, max: 100 },
      { label: "70-84", min: 70, max: 84 },
      { label: "50-69", min: 50, max: 69 },
      { label: "0-49", min: 0, max: 49 },
    ].map((b) => {
      let targets = 0;
      let replied = 0;
      let mtgs = 0;
      let won = 0;
      let lost = 0;
      for (const [tid, sc] of latestScore) {
        if (sc.score < b.min || sc.score > b.max) continue;
        targets++;
        if (
          (msgsByTarget.get(tid) ?? []).some(
            (m) => m.status === "received" && !isNonHuman(asStr(m.data.intent)),
          )
        ) {
          replied++;
        }
        if (
          (meetingsByTarget.get(tid) ?? []).some(
            (m) => m.status !== "cancelled",
          )
        ) {
          mtgs++;
        }
        const td = dealsByTarget.get(tid) ?? [];
        if (td.some((d) => d.status === "won")) won++;
        if (td.some((d) => d.status === "lost")) lost++;
      }
      const [ciLow, ciHigh] = wilson(replied, targets);
      return {
        ...b,
        targets,
        replied,
        mtgs,
        won,
        lost,
        replyRate: targets > 0 ? Number((replied / targets).toFixed(4)) : null,
        ciLow,
        ciHigh,
      };
    });

    // Channel performance
    const chMap = new Map<
      string,
      { channel: string; sent: number; replies: number; positive: number }
    >();
    for (const s of sentMessages) {
      const ch = asStr(s.data.channel, "unspecified").toLowerCase();
      const row = chMap.get(ch) ?? {
        channel: ch,
        sent: 0,
        replies: 0,
        positive: 0,
      };
      row.sent++;
      const matched = humanReceived.filter(
        (r) =>
          asStr(r.data.outboundMessageId) === s.id ||
          (r.createdAt >= s.createdAt &&
            ((s.targetId && r.targetId === s.targetId) ||
              (asStr(s.data.email) &&
                asStr(r.data.email).toLowerCase() ===
                  asStr(s.data.email).toLowerCase()))),
      );
      if (matched.length > 0) {
        row.replies++;
        if (matched.some((r) => isPositive(asStr(r.data.intent))))
          row.positive++;
      }
      chMap.set(ch, row);
    }
    const channelStats = [...chMap.values()]
      .map((c) => {
        const [ciLow, ciHigh] = wilson(c.replies, c.sent);
        return {
          ...c,
          rate: c.sent > 0 ? Number((c.replies / c.sent).toFixed(4)) : null,
          ciLow,
          ciHigh,
        };
      })
      .sort((a, b) => b.sent - a.sent);

    // Loss reasons
    const lostDeals = deals.filter((d) => d.status === "lost");
    const lossMap = new Map<string, number>();
    for (const d of lostDeals) {
      const r = asStr(d.data.lossReason).trim();
      if (r) lossMap.set(r, (lossMap.get(r) ?? 0) + 1);
    }
    const topLosses = [...lossMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    // Historical Recommendations (sample-evidence strictly required)
    type RecItem = {
      id: string;
      title: string;
      recommendation: string;
      confidence: "insufficient_data" | "low" | "moderate" | "high";
      sampleSize: number;
      evidence: string[];
      limitations: string;
      section: string;
    };
    const recommendations: RecItem[] = [];
    const highN = scoreBands[0].targets + scoreBands[1].targets;
    const highRep = scoreBands[0].replied + scoreBands[1].replied;
    const lowN = scoreBands[2].targets + scoreBands[3].targets;
    const lowRep = scoreBands[2].replied + scoreBands[3].replied;
    if (highN >= 5 && lowN >= 5) {
      const p = twoPropPValue(highRep, highN, lowRep, lowN);
      const hr = highRep / highN;
      const lr = lowRep / lowN;
      recommendations.push({
        id: "rec:score",
        title:
          hr > lr
            ? "Targets scored >= 70 show higher observed reply rates"
            : "Score >= 70 gate does not yet separate reply rates",
        recommendation:
          hr > lr
            ? "Maintain workflow outreach score gates at >= 70."
            : "Review discovery scoring criteria before enforcing a >= 70 outreach gate.",
        confidence:
          highN + lowN >= 30 && p < 0.05
            ? "high"
            : highN + lowN >= 15
              ? "moderate"
              : "low",
        sampleSize: highN + lowN,
        evidence: [
          `Score 70–100: ${highRep}/${highN} replied (${pct(hr)})`,
          `Score 0–69: ${lowRep}/${lowN} replied (${pct(lr)})`,
          `Two-proportion p=${p}`,
        ],
        limitations:
          p >= 0.05
            ? "Not statistically significant at p<0.05; directional only."
            : "Observational comparison across historical targets.",
        section: "discover",
      });
    } else {
      recommendations.push({
        id: "rec:score-insuff",
        title: "Score-threshold calibration awaiting larger sample",
        recommendation:
          "Score more targets and collect outreach replies before optimizing workflow score gates.",
        confidence: "insufficient_data",
        sampleSize: highN + lowN,
        evidence: [
          `Scored >=70: n=${highN}; Scored <70: n=${lowN} (need >=5 in both bands)`,
        ],
        limitations:
          "No threshold claim made until minimum sample coverage is met.",
        section: "discover",
      });
    }

    const compCh = channelStats.filter((c) => c.sent >= 5);
    if (compCh.length >= 2) {
      const sortedCh = [...compCh].sort(
        (a, b) => (b.rate ?? 0) - (a.rate ?? 0),
      );
      const p = twoPropPValue(
        sortedCh[0].replies,
        sortedCh[0].sent,
        sortedCh[1].replies,
        sortedCh[1].sent,
      );
      recommendations.push({
        id: "rec:channel",
        title: `Channel comparison: ${sortedCh[0].channel} vs ${sortedCh[1].channel}`,
        recommendation:
          p < 0.05
            ? `Prioritize ${sortedCh[0].channel} for first-touch outreach.`
            : `No statistically significant difference yet (p=${p}); continue testing both.`,
        confidence:
          p < 0.05 && sortedCh[0].sent + sortedCh[1].sent >= 30
            ? "high"
            : p < 0.05
              ? "moderate"
              : "low",
        sampleSize: sortedCh[0].sent + sortedCh[1].sent,
        evidence: [
          `${sortedCh[0].channel}: ${sortedCh[0].replies}/${sortedCh[0].sent} (${pct(sortedCh[0].rate)}, CI ${pct(sortedCh[0].ciLow)}–${pct(sortedCh[0].ciHigh)})`,
          `${sortedCh[1].channel}: ${sortedCh[1].replies}/${sortedCh[1].sent} (${pct(sortedCh[1].rate)}, CI ${pct(sortedCh[1].ciLow)}–${pct(sortedCh[1].ciHigh)})`,
        ],
        limitations:
          "Observational unless randomized in an active A/B experiment.",
        section: "engage",
      });
    }

    if (topLosses.length > 0) {
      recommendations.push({
        id: "rec:loss",
        title: `Top deal loss reason: "${topLosses[0][0]}" (${topLosses[0][1]}/${lostDeals.length})`,
        recommendation:
          "Capture approved counter-positioning in Knowledge and reference it in Sales prep.",
        confidence:
          lostDeals.length >= 10
            ? "moderate"
            : lostDeals.length >= 3
              ? "low"
              : "insufficient_data",
        sampleSize: lostDeals.length,
        evidence: topLosses
          .slice(0, 3)
          .map(([reason, c]) => `"${reason}": ${c}/${lostDeals.length}`),
        limitations:
          lostDeals.length < 5
            ? `Small closed-lost sample (n=${lostDeals.length}).`
            : "Derived from recorded deal lossReason entries.",
        section: "knowledge",
      });
    }

    for (const exp of experiments) {
      if (exp.verdict === "significant_winner" && exp.status === "active") {
        recommendations.push({
          id: `rec:exp:${exp.id}`,
          title: `Promote statistically significant winner (${exp.leadingVariantId}) in "${exp.title}"`,
          recommendation: `Conclude "${exp.title}" and apply variant ${exp.leadingVariantId} guidance.`,
          confidence: "high",
          sampleSize: exp.variants.reduce((acc, v) => acc + v.sent, 0),
          evidence: [exp.summary],
          limitations:
            "Confirm downstream meeting/deal quality alongside reply rate.",
          section: "command",
        });
      }
    }

    // Predictive Target Prioritization (empirical cohort ONLY when n >= 10)
    const contacted = new Set<string>();
    const engaged = new Set<string>();
    for (const s of sentMessages) {
      if (!s.targetId) continue;
      contacted.add(s.targetId);
      if (
        humanReceived.some(
          (r) => r.targetId === s.targetId && r.createdAt >= s.createdAt,
        )
      ) {
        engaged.add(s.targetId);
      }
    }

    const predictions = campaign.targets
      .filter((t) => {
        if (t.review === "Excluded") return false;
        const td = dealsByTarget.get(t.id) ?? [];
        return !td.some((d) => d.status === "won" || d.status === "lost");
      })
      .map((t) => {
        const sc = latestScore.get(t.id);
        const recentSigs = (signalsByTarget.get(t.id) ?? []).filter(
          (s) => nowMs - Date.parse(s.createdAt) <= 14 * 86400000,
        );
        const posRep = (msgsByTarget.get(t.id) ?? []).filter(
          (m) => m.status === "received" && isPositive(asStr(m.data.intent)),
        );
        const hasMtg = (meetingsByTarget.get(t.id) ?? []).some(
          (m) => m.status === "scheduled" || m.status === "held",
        );
        const td = dealsByTarget.get(t.id) ?? [];
        let readiness = 0;
        const ev: string[] = [];
        if (sc) {
          readiness += Math.round(sc.score * 0.5);
          ev.push(`Score ${sc.score}/100`);
        } else {
          ev.push("Unscored");
        }
        if (recentSigs.length > 0) {
          readiness += Math.min(20, recentSigs.length * 10);
          ev.push(`${recentSigs.length} signal(s) in 14d`);
        }
        if (posRep.length > 0) {
          readiness += 25;
          ev.push(`${posRep.length} positive reply(ies)`);
        }
        if (hasMtg) {
          readiness += 20;
          ev.push("Meeting scheduled/held");
        }
        if (td.length > 0) {
          readiness += 15;
          ev.push(`Deal: ${td[0].status}`);
        }
        readiness = Math.min(100, readiness);

        let cohortRate: number | null = null;
        let cohortCi: [number, number] | null = null;
        let cohortN = 0;
        let caveat = `Historical contacted cohort n=${contacted.size} (<10): no probability claim — ranked by observed evidence only.`;

        if (contacted.size >= 10) {
          const isHigh = (sc?.score ?? 0) >= 70;
          const cohortIds = [...contacted].filter((tid) => {
            const sv = latestScore.get(tid)?.score ?? 0;
            return isHigh ? sv >= 70 : sv < 70;
          });
          const pool = cohortIds.length >= 10 ? cohortIds : [...contacted];
          const hits = pool.filter((tid) => engaged.has(tid)).length;
          cohortN = pool.length;
          cohortRate = Number((hits / cohortN).toFixed(4));
          cohortCi = wilson(hits, cohortN);
          caveat = `Empirical historical reply rate from n=${cohortN} ${cohortIds.length >= 10 ? (isHigh ? "score>=70" : "score<70") : "client-wide"} targets.`;
        }

        return {
          targetId: t.id,
          company: t.company,
          tier: readiness >= 65 ? "High" : readiness >= 35 ? "Medium" : "Watch",
          readiness,
          cohortRate,
          cohortCi,
          cohortN,
          evidence: ev,
          caveat,
        };
      })
      .sort((a, b) => b.readiness - a.readiness)
      .slice(0, 12);

    return {
      approvedKnowledge,
      alerts,
      unreadAlerts: alerts.filter((a) => !a.acknowledged).length,
      openTasks,
      approvals,
      pendingApprovals,
      decidedApprovals: approvals.filter((a) => a.status !== "pending"),
      plans: (byKind.get("command_plan") ?? []).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
      workflows: (byKind.get("workflow") ?? []).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
      agents: (byKind.get("agent") ?? []).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
      runs: (byKind.get("workflow_run") ?? [])
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 25),
      experiments,
      scoreBands,
      channelStats,
      topLosses,
      recommendations,
      predictions,
    };
  }, [campaign.targets, items, targetById]);

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  function loadWorkflowForEdit(wf: Item) {
    const d = asRec(wf.data);
    const trig = asRec(d.trigger);
    setWfEditId(wf.id);
    setWfTitle(wf.title);
    setWfDesc(asStr(d.description));
    setWfStatus(wf.status === "active" ? "active" : "paused");
    setWfTriggerType(
      asStr(trig.type, "score_threshold") as typeof wfTriggerType,
    );
    setWfInterval(asNum(trig.intervalMinutes, 0));
    setWfSignalKw(asStr(trig.signalKeyword));
    setWfMinScore(asNum(trig.minScore, 70));
    setWfStalledDays(asNum(trig.stalledDays, 7));
    setWfIntentMatch(asStr(trig.intentMatch));
    setWfMaxTargets(asNum(d.maxTargetsPerRun, 5));
    setWfCooldown(asNum(d.cooldownMinutes, 1440));

    const gArr = Array.isArray(d.gates)
      ? d.gates.map((g) => {
          const gr = asRec(g);
          return {
            id: asStr(gr.id, uid()),
            type: asStr(gr.type, "score_gte") as EditableGate["type"],
            value: String(gr.value ?? ""),
          };
        })
      : [];
    setWfGates(gArr);

    const sArr: EditableStep[] = Array.isArray(d.steps)
      ? d.steps.map((s): EditableStep => {
          const sr = asRec(s);
          return {
            id: asStr(sr.id, uid()),
            kind: asStr(sr.kind, "dispatch") as EditableStep["kind"],
            op: asStr(sr.op, "engage:draft") as AllowedDispatchOp,
            queryTemplate: asStr(sr.queryTemplate),
            taskTitle: asStr(sr.taskTitle),
            taskOwner:
              asStr(sr.taskOwner, "staff") === "client" ? "client" : "staff",
            note: asStr(sr.note),
            requireApproval: asBool(sr.requireApproval, false),
          };
        })
      : [];
    setWfSteps(sArr.length > 0 ? sArr : wfSteps);
  }

  function resetWorkflowForm() {
    setWfEditId(null);
    setWfTitle("");
    setWfDesc("");
    setWfStatus("paused");
    setWfTriggerType("score_threshold");
    setWfInterval(0);
    setWfSignalKw("");
    setWfMinScore(70);
    setWfStalledDays(7);
    setWfIntentMatch("");
    setWfMaxTargets(5);
    setWfCooldown(1440);
    setWfGates([
      { id: uid(), type: "score_gte", value: "70" },
      { id: uid(), type: "no_recent_message", value: "7" },
    ]);
    setWfSteps([
      {
        id: uid(),
        kind: "dispatch",
        op: "engage:draft",
        queryTemplate: "",
        taskTitle: "",
        taskOwner: "staff",
        note: "",
        requireApproval: true,
      },
    ]);
  }

  async function handleSaveWorkflow(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      ...(wfEditId ? { id: wfEditId } : {}),
      title: wfTitle.trim(),
      description: wfDesc.trim(),
      status: wfStatus,
      trigger: {
        type: wfTriggerType,
        intervalMinutes: Number(wfInterval) || 0,
        signalKeyword: wfSignalKw.trim(),
        ...(wfTriggerType === "score_threshold"
          ? { minScore: Number(wfMinScore) || 0 }
          : {}),
        ...(wfTriggerType === "deal_stalled"
          ? { stalledDays: Number(wfStalledDays) || 7 }
          : {}),
        intentMatch: wfIntentMatch.trim(),
      },
      gates: wfGates.map((g) => ({
        id: g.id,
        type: g.type,
        value:
          g.type === "score_gte" ||
          g.type === "score_lte" ||
          g.type === "no_recent_message"
            ? Number(g.value) || 0
            : g.value.trim(),
      })),
      steps: wfSteps.map((s) => ({
        id: s.id,
        kind: s.kind,
        ...(s.kind === "dispatch"
          ? { op: s.op, queryTemplate: s.queryTemplate.trim() }
          : {}),
        ...(s.kind !== "dispatch"
          ? { taskTitle: s.taskTitle.trim(), taskOwner: s.taskOwner }
          : {}),
        note: s.note.trim(),
        requireApproval: s.requireApproval,
      })),
      maxTargetsPerRun: Number(wfMaxTargets) || 5,
      cooldownMinutes: Number(wfCooldown) || 1440,
    };
    const res = await exec("save_workflow", payload, "Workflow saved.");
    if (res) resetWorkflowForm();
  }

  async function handleWorkflowRun(wf: Item, dryRun: boolean) {
    const res = await exec(
      "run_workflow",
      { id: wf.id, dryRun },
      dryRun ? undefined : `Workflow "${wf.title}" completed.`,
    );
    if (res && typeof res === "object") {
      const r = asRec(res);
      const actions = Array.isArray(r.actions) ? r.actions : [];
      setWfPreview({
        title: `${dryRun ? "Dry Run" : "Run Result"}: ${wf.title}`,
        summary: asStr(r.summary),
        details: actions.map((a) => {
          const ar = asRec(a);
          return {
            label: `${asStr(ar.targetName)} · ${asStr(ar.action)}`,
            outcome: asStr(ar.outcome),
            detail: asStr(ar.detail),
          };
        }),
      });
    }
  }

  function applyDemandRefreshWorkflowPreset() {
    setWfEditId(null);
    setWfTitle("Buying Signals Auto-Refresh");
    setWfDesc(
      "Continuously updates buying signals from live signals, CRM deals, relationships, and approved Client Strategy.",
    );
    setWfStatus("active");
    setWfTriggerType("schedule");
    setWfInterval(1440);
    setWfMaxTargets(10);
    setWfCooldown(720);
    setWfGates([]);
    setWfSteps([
      {
        id: uid(),
        kind: "dispatch",
        op: "demand:refresh",
        queryTemplate: "",
        taskTitle: "",
        taskOwner: "staff",
        note: "Update buying signal confidence scores, timing decay, and future buyer calendar.",
        requireApproval: false,
      },
    ]);
  }

  function applyAgentPreset(
    preset: "scorer" | "drafter" | "prep" | "demand" | "scout",
  ) {
    setAgEditId(null);
    if (preset === "demand") {
      setAgTitle("Buying Signals Refresher");
      setAgRoleTitle("Buying Signals Agent");
      setAgSpecialty("demand");
      setAgOps(["demand:refresh"]);
      setAgMaxRun(2);
      setAgMaxDay(4);
      setAgMinScore(0);
      setAgSchedule(720);
      setAgRequireApproval(false);
      setAgInstructions(
        "Update buying signal scores, timing decay, disconfirmations, and future buyer calendar whenever live signals, CRM, or relationship events change.",
      );
    } else if (preset === "scorer") {
      setAgTitle("Fit Scoring Analyst");
      setAgRoleTitle("Discovery Scoring Agent");
      setAgSpecialty("discovery");
      setAgOps(["discover:score"]);
      setAgMaxRun(5);
      setAgMaxDay(20);
      setAgMinScore(0);
      setAgSchedule(360);
      setAgRequireApproval(false);
      setAgInstructions(
        "Score unscored targets and rescore targets with fresh signals.",
      );
    } else if (preset === "drafter") {
      setAgTitle("Outreach Draft Assistant");
      setAgRoleTitle("Engagement Drafting Agent");
      setAgSpecialty("engagement");
      setAgOps(["engage:draft"]);
      setAgMaxRun(3);
      setAgMaxDay(12);
      setAgMinScore(70);
      setAgSchedule(0);
      setAgRequireApproval(true);
      setAgInstructions(
        "Queue reviewable outreach drafts for high-fit targets (>=70) and unanswered replies.",
      );
    } else if (preset === "prep") {
      setAgTitle("Meeting & Deal Prep Coordinator");
      setAgRoleTitle("Sales Preparation Agent");
      setAgSpecialty("sales");
      setAgOps(["sales:prepare"]);
      setAgMaxRun(3);
      setAgMaxDay(10);
      setAgMinScore(0);
      setAgSchedule(0);
      setAgRequireApproval(false);
      setAgInstructions(
        "Prepare call briefs for scheduled meetings and active deals missing proposals.",
      );
    } else {
      setAgTitle("Discovery & Radar Scout");
      setAgRoleTitle("Admin-Authorized Research Scout");
      setAgSpecialty("radar");
      setAgOps(["discover:search", "radar:search"]);
      setAgMaxRun(2);
      setAgMaxDay(4);
      setAgMinScore(0);
      setAgSchedule(0);
      setAgRequireApproval(true);
      setAgInstructions(
        `${campaign.market} ${campaign.offer}`.trim() ||
          "Target ICP accounts and tenders",
      );
    }
  }

  function loadAgentForEdit(ag: Item) {
    const d = asRec(ag.data);
    setAgEditId(ag.id);
    setAgTitle(ag.title);
    setAgRoleTitle(asStr(d.roleTitle, ag.title));
    setAgSpecialty(asStr(d.specialty, "triage") as typeof agSpecialty);
    setAgInstructions(asStr(d.instructions));
    const ops = Array.isArray(d.allowedOps)
      ? d.allowedOps.filter(
          (o): o is AllowedDispatchOp => typeof o === "string",
        )
      : ["engage:draft" as AllowedDispatchOp];
    setAgOps(ops.length > 0 ? ops : ["engage:draft"]);
    setAgMaxRun(asNum(d.maxActionsPerRun, 3));
    setAgMaxDay(asNum(d.maxActionsPerDay, 10));
    setAgMinScore(asNum(d.minScoreGate, 0));
    setAgSchedule(asNum(d.scheduleMinutes, 0));
    setAgRequireApproval(asBool(d.requireApproval, true));
    setAgStatus(ag.status === "active" ? "active" : "paused");
  }

  async function handleSaveAgent(e: React.FormEvent) {
    e.preventDefault();
    if (agOps.length === 0) {
      setFeedback({
        kind: "error",
        text: "Select at least one allowlisted section action.",
      });
      return;
    }
    const res = await exec(
      "save_agent",
      {
        ...(agEditId ? { id: agEditId } : {}),
        title: agTitle.trim(),
        roleTitle: agRoleTitle.trim(),
        specialty: agSpecialty,
        instructions: agInstructions.trim(),
        allowedOps: agOps,
        maxActionsPerRun: Number(agMaxRun) || 3,
        maxActionsPerDay: Number(agMaxDay) || 10,
        minScoreGate: Number(agMinScore) || 0,
        scheduleMinutes: Number(agSchedule) || 0,
        requireApproval: agRequireApproval,
        status: agStatus,
      },
      "Bounded agent saved.",
    );
    if (res) {
      setAgEditId(null);
      setAgTitle("");
      setAgRoleTitle("");
      setAgInstructions("");
    }
  }

  async function handleAgentRun(ag: Item, dryRun: boolean) {
    const res = await exec(
      "run_agent",
      { id: ag.id, dryRun },
      dryRun ? undefined : `Agent "${ag.title}" cycle finished.`,
    );
    if (res && typeof res === "object") {
      const r = asRec(res);
      const outcomes = Array.isArray(r.outcomes) ? r.outcomes : [];
      setAgPreview({
        title: `${dryRun ? "Agent Dry Run" : "Agent Cycle"}: ${ag.title}`,
        summary: asStr(r.summary),
        details: outcomes.map((o) => {
          const or = asRec(o);
          return {
            label: `${asStr(or.targetName)} · ${asStr(or.op)}`,
            outcome: asStr(or.outcome),
            detail: asStr(or.detail),
          };
        }),
      });
    }
  }

  async function handleSaveExperiment(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "save_experiment",
      {
        ...(expEditId ? { id: expEditId } : {}),
        title: expTitle.trim(),
        key: expKey.trim(),
        channel: expChannel.trim(),
        metric: expMetric,
        minSample: Number(expMinSample) || 20,
        hypothesis: expHypothesis.trim(),
        variants: expVariants.map((v) => ({
          id: v.id.trim(),
          label: v.label.trim(),
          guidance: v.guidance.trim(),
        })),
      },
      "Experiment saved.",
    );
    if (res) {
      setExpEditId(null);
      setExpTitle("");
      setExpKey("");
      setExpHypothesis("");
    }
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const visibleAlerts = showAcked
    ? derived.alerts
    : derived.alerts.filter((a) => !a.acknowledged);

  return (
    <div className="space-y-4">
      {/* Compact Operational Strip & Sub-Navigation */}
      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="row">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-semibold">
              {isAdmin ? (
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
              )}
              Role: {isAdmin ? "Admin" : "Manager"}
            </span>
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium">
              Service: {service.mode === "assisted" ? "Assisted" : "Managed"}
            </span>
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs">
              Approved Knowledge: {derived.approvedKnowledge}
            </span>
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs">
              Gates:{" "}
              {[
                campaign.audienceApproved ? "Audience" : null,
                campaign.copyApproved ? "Copy" : null,
                campaign.termsApproved ? "Terms" : null,
              ]
                .filter(Boolean)
                .join(", ") || "None approved"}
            </span>
          </div>
          {!isAdmin && (
            <span className="muted text-xs">
              Paid searches and admin-only actions require Admin authorization.
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: "Unread Alerts",
              value: derived.unreadAlerts,
              target: "briefing" as TabKey,
            },
            {
              label: "Pending Approvals",
              value: derived.pendingApprovals.length,
              target: "approvals" as TabKey,
            },
            {
              label: "Open Tasks",
              value: derived.openTasks.length,
              target: "briefing" as TabKey,
            },
            {
              label: "Active Workflows",
              value: derived.workflows.filter((w) => w.status === "active")
                .length,
              target: "workflows" as TabKey,
            },
            {
              label: "Active Agents",
              value: derived.agents.filter((a) => a.status === "active").length,
              target: "agents" as TabKey,
            },
            {
              label: "Experiments",
              value: derived.experiments.length,
              target: "analytics" as TabKey,
            },
          ].map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() => selectTab(kpi.target)}
              className="flex flex-col items-start rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left transition hover:border-[var(--accent)]"
            >
              <span className="text-[11px] text-[var(--text-muted)]">
                {kpi.label}
              </span>
              <span className="text-lg font-bold tabular-nums">
                {kpi.value}
              </span>
            </button>
          ))}
        </div>

        <div className="row mt-3 border-t border-[var(--border)] pt-3">
          {(
            [
              {
                key: "briefing",
                label: "Daily Briefing",
                icon: Activity,
                badge: derived.unreadAlerts,
              },
              {
                key: "ai",
                label: "AI Command Center",
                icon: Sparkles,
                badge: derived.plans.filter(
                  (p) => p.status === "pending_review",
                ).length,
              },
              {
                key: "workflows",
                label: "Visual Workflows",
                icon: GitBranch,
                badge: derived.workflows.length,
              },
              {
                key: "agents",
                label: "Agent Workforce",
                icon: Bot,
                badge: derived.agents.length,
              },
              {
                key: "approvals",
                label: "Human Approvals",
                icon: CheckCircle2,
                badge: derived.pendingApprovals.length,
              },
              {
                key: "analytics",
                label: "Experiments & Optimization",
                icon: FlaskConical,
                badge: derived.experiments.length,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className={active ? "primary" : undefined}
                onClick={() => selectTab(t.key)}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                  {t.badge > 0 && (
                    <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold">
                      {t.badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium ${
              feedback.kind === "error"
                ? "border-red-300 bg-red-50 text-red-800"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* TAB 1: DAILY BRIEFING & PRIORITIZED NOTIFICATIONS                 */}
      {/* ================================================================= */}
      {tab === "briefing" && (
        <>
          <section className="panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2>Prioritized Action Queue & Notifications</h2>
                <p className="muted">
                  Real-time operational queue derived from pending approvals,
                  inbound replies, due tasks, upcoming meetings, stalled deals,
                  and high-score targets.
                </p>
              </div>
              <div className="row">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={showAcked}
                    onChange={(e) => setShowAcked(e.target.checked)}
                  />
                  Show acknowledged
                </label>
              </div>
            </div>

            {visibleAlerts.length === 0 ? (
              <p className="muted mt-3">
                No unread operational notifications. Pipeline and queues are
                clear.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {visibleAlerts.map((a) => (
                  <div
                    key={a.fingerprint}
                    className={`rounded-xl border p-3 ${
                      a.acknowledged
                        ? "border-[var(--border)] bg-[var(--bg)] opacity-75"
                        : a.priority === "P0"
                          ? "border-red-200 bg-red-50/40"
                          : "border-[var(--border)] bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="row">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              a.priority === "P0"
                                ? "bg-red-100 text-red-800"
                                : a.priority === "P1"
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {a.priority}
                          </span>
                          <span className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                            {a.category}
                          </span>
                          {a.adminOnly && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              Admin Required
                            </span>
                          )}
                          <strong className="text-sm">{a.title}</strong>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text)]">
                          {a.detail}
                        </p>
                        <p className="muted mt-0.5 text-[11px]">
                          Evidence: {a.evidence}
                        </p>
                      </div>

                      <div className="row">
                        {a.section !== "command" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => go(a.section)}
                          >
                            Open {a.section}
                          </button>
                        )}
                        {a.category === "approval" &&
                          a.section === "command" &&
                          a.itemId && (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy || (a.adminOnly && !isAdmin)}
                              onClick={() => selectTab("approvals")}
                            >
                              Review Approval
                            </button>
                          )}
                        {a.category === "task" && a.itemId && (
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "complete_task",
                                {
                                  id: a.itemId,
                                  outcome: "Completed from briefing",
                                },
                                "Task marked done.",
                              )
                            }
                          >
                            Mark Done
                          </button>
                        )}
                        {!a.acknowledged ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "ack_notification",
                                {
                                  fingerprint: a.fingerprint,
                                  title: a.title,
                                  status: "acknowledged",
                                },
                                "Notification acknowledged.",
                              )
                            }
                          >
                            Acknowledge
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec("ack_notification", {
                                fingerprint: a.fingerprint,
                                title: a.title,
                                status: "active",
                              })
                            }
                          >
                            Restore
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void exec("ack_notification", {
                              fingerprint: a.fingerprint,
                              title: a.title,
                              status: "dismissed",
                            })
                          }
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Open Tasks & Quick Follow-Up</h3>
            <p className="muted">
              Create tracked staff tasks
              {service.mode === "assisted"
                ? " or assisted client tasks"
                : " (managed clients only approve/reject explicit requests)"}
              .
            </p>
            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void exec(
                  "quick_task",
                  {
                    title: taskTitle.trim(),
                    targetId: taskTargetId,
                    owner: service.mode === "managed" ? "staff" : taskOwner,
                    due: taskDue,
                    note: taskNote.trim(),
                  },
                  "Task created.",
                ).then((res) => {
                  if (res) {
                    setTaskTitle("");
                    setTaskNote("");
                    setTaskDue("");
                  }
                });
              }}
            >
              <div className="fields">
                <label>
                  Task title
                  <input
                    required
                    minLength={2}
                    maxLength={180}
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Follow up with buyer after technical call"
                  />
                </label>
                <label>
                  Target (optional)
                  <select
                    value={taskTargetId}
                    onChange={(e) => setTaskTargetId(e.target.value)}
                  >
                    <option value="">Client-wide</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Owner
                  <select
                    value={service.mode === "managed" ? "staff" : taskOwner}
                    onChange={(e) =>
                      setTaskOwner(
                        e.target.value === "client" ? "client" : "staff",
                      )
                    }
                    disabled={service.mode === "managed"}
                  >
                    <option value="staff">Staff</option>
                    {service.mode === "assisted" && (
                      <option value="client">Client (Assisted)</option>
                    )}
                  </select>
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Note
                <input
                  value={taskNote}
                  onChange={(e) => setTaskNote(e.target.value)}
                  placeholder="Context or deliverable details"
                />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={busy || taskTitle.trim().length < 2}
              >
                Add Task
              </button>
            </form>

            {derived.openTasks.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Owner</th>
                      <th>Target</th>
                      <th>Due</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.openTasks.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.title}</strong>
                          {asStr(t.data.note) && (
                            <div className="muted text-xs">
                              {asStr(t.data.note)}
                            </div>
                          )}
                        </td>
                        <td>{asStr(t.data.owner, "staff")}</td>
                        <td>{targetById.get(t.targetId)?.company ?? "—"}</td>
                        <td>{t.due ? t.due.slice(0, 10) : "—"}</td>
                        <td>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "complete_task",
                                { id: t.id, outcome: "Marked done by staff" },
                                "Task completed.",
                              )
                            }
                          >
                            Complete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 2: CONVERSATIONAL AI COMMAND CENTER                           */}
      {/* ================================================================= */}
      {tab === "ai" && (
        <>
          <section className="panel">
            <h2>Conversational Command Center</h2>
            <p className="muted">
              Translate natural-language operational requests into strictly
              allowlisted, authorized, reviewable operations. Nothing executes
              until reviewed; managers are never granted admin rights and no
              message sends autonomously.
            </p>

            <div className="row mt-2">
              {[
                "Score unscored targets",
                "Draft outreach for top 3 targets",
                "Prepare meeting brief for upcoming meetings",
                "Draft internal revenue report",
                ...(isAdmin
                  ? [
                      `Search discovery for "${campaign.market || "B2B accounts"}"`,
                      `Search radar opportunities for "${campaign.offer || "RFPs"}"`,
                    ]
                  : []),
              ].map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setCmdPrompt(example)}
                >
                  {example}
                </button>
              ))}
            </div>

            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void exec(
                  "plan",
                  { prompt: cmdPrompt.trim(), useAi: isAdmin && cmdUseAi },
                  "Reviewable operation plan created.",
                ).then((res) => {
                  if (res) setCmdPrompt("");
                });
              }}
            >
              <label>
                Operational request
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={1200}
                  value={cmdPrompt}
                  onChange={(e) => setCmdPrompt(e.target.value)}
                  placeholder='e.g. "Score top 5 uncontacted targets and draft outreach for them" or "Prepare call briefs for stalled deals"'
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={isAdmin && cmdUseAi}
                    disabled={!isAdmin}
                    onChange={(e) => setCmdUseAi(e.target.checked)}
                  />
                  <span>
                    Use Gemini AI parser with approved knowledge context{" "}
                    {!isAdmin &&
                      "(Admin only — deterministic local planner active)"}
                  </span>
                </label>

                <button
                  type="submit"
                  className="primary"
                  disabled={busy || cmdPrompt.trim().length < 3}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5" />
                    Translate to Reviewable Plan
                  </span>
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h3>Reviewable Operation Plans ({derived.plans.length})</h3>
            {derived.plans.length === 0 ? (
              <p className="muted mt-2">
                No command plans yet. Enter a request above to generate a
                reviewable plan.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {derived.plans.map((plan) => {
                  const ops = Array.isArray(plan.data.operations)
                    ? (plan.data.operations as Array<Record<string, unknown>>)
                    : [];
                  const blocked = Array.isArray(plan.data.blockedReasons)
                    ? plan.data.blockedReasons.filter(
                        (b): b is string => typeof b === "string",
                      )
                    : [];
                  const evidence = Array.isArray(plan.data.evidence)
                    ? plan.data.evidence.filter(
                        (e): e is string => typeof e === "string",
                      )
                    : [];
                  const selectableIds = ops
                    .filter((o) => {
                      const st = asStr(o.status);
                      const reqAdmin = asBool(o.requiresAdmin);
                      return st !== "executed" && (!reqAdmin || isAdmin);
                    })
                    .map((o) => asStr(o.id));
                  const checkedIds = selectableIds.filter(
                    (id) => selectedPlanOps[`${plan.id}:${id}`] !== false,
                  );

                  return (
                    <div
                      key={plan.id}
                      className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="row">
                            <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[11px] font-semibold uppercase">
                              {plan.status}
                            </span>
                            <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[11px]">
                              parser: {asStr(plan.data.parser, "deterministic")}
                            </span>
                            <strong className="text-sm">{plan.title}</strong>
                          </div>
                          <p className="muted mt-1 text-xs">
                            {asStr(plan.data.summary)} · Requested by{" "}
                            {asStr(plan.data.requestedBy)} (
                            {shortTime(plan.createdAt)})
                          </p>
                        </div>

                        {plan.status !== "dismissed" && (
                          <div className="row">
                            {checkedIds.length > 0 && (
                              <button
                                type="button"
                                className="primary"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "execute_plan",
                                    {
                                      planId: plan.id,
                                      operationIds: checkedIds,
                                    },
                                    "Authorized plan operations executed.",
                                  )
                                }
                              >
                                Execute Selected ({checkedIds.length})
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "dismiss_plan",
                                  { id: plan.id },
                                  "Plan dismissed.",
                                )
                              }
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>

                      {blocked.length > 0 && (
                        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Policy / Scope Notices
                          </div>
                          <ul className="mt-1 list-disc pl-4">
                            {blocked.map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {ops.length > 0 && (
                        <div className="mt-3 space-y-1.5">
                          {ops.map((o) => {
                            const oid = asStr(o.id);
                            const reqAdmin = asBool(o.requiresAdmin);
                            const st = asStr(o.status, "pending");
                            const canRun = !reqAdmin || isAdmin;
                            const checked =
                              selectedPlanOps[`${plan.id}:${oid}`] !== false;
                            return (
                              <div
                                key={oid}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-xs"
                              >
                                <div className="flex items-start gap-2">
                                  {st !== "executed" && canRun && (
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) =>
                                        setSelectedPlanOps((prev) => ({
                                          ...prev,
                                          [`${plan.id}:${oid}`]:
                                            e.target.checked,
                                        }))
                                      }
                                    />
                                  )}
                                  <div>
                                    <div className="row">
                                      <strong>{asStr(o.label)}</strong>
                                      <code className="rounded bg-white px-1.5 py-0.5 text-[10px]">
                                        {asStr(o.section)}:{asStr(o.action)}
                                      </code>
                                      {reqAdmin && (
                                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                          Admin Only
                                        </span>
                                      )}
                                      <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase">
                                        {st}
                                      </span>
                                    </div>
                                    <div className="muted mt-0.5">
                                      {asStr(o.rationale)}
                                      {asStr(o.resultSummary)
                                        ? ` · ${asStr(o.resultSummary)}`
                                        : ""}
                                      {asStr(o.error)
                                        ? ` · Error: ${asStr(o.error)}`
                                        : ""}
                                    </div>
                                  </div>
                                </div>

                                {st !== "executed" && !canRun && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void exec(
                                        "escalate_plan",
                                        {
                                          planId: plan.id,
                                          operationId: oid,
                                        },
                                        "Submitted for Administrator approval.",
                                      )
                                    }
                                  >
                                    Request Admin Approval
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {evidence.length > 0 && (
                        <p className="muted mt-2 text-[11px]">
                          Context: {evidence.join(" · ")}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 3: VISUAL CONFIGURABLE WORKFLOW AUTOMATION                    */}
      {/* ================================================================= */}
      {tab === "workflows" && (
        <>
          <section className="panel">
            <h2>Visual Workflow Automation</h2>
            <p className="muted">
              Configure signal/score-gated workflows with schedules, cooldowns,
              and human approval gates. Scheduled runs execute in worker ticks
              with zero cost by default; paid/admin-only operations require
              explicit Administrator authorization.
            </p>

            {wfPreview && (
              <div className="mt-3 rounded-xl border border-[var(--accent)] bg-emerald-50/40 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong>{wfPreview.title}</strong>
                  <button type="button" onClick={() => setWfPreview(null)}>
                    Close Preview
                  </button>
                </div>
                <p className="mt-1">{wfPreview.summary}</p>
                {wfPreview.details.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {wfPreview.details.map((d, i) => (
                      <li key={i} className="rounded bg-white px-2 py-1">
                        <strong>{d.label}</strong> [{d.outcome}]: {d.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {derived.workflows.length === 0 ? (
              <p className="muted mt-3">
                No workflows configured yet. Build one below.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {derived.workflows.map((wf) => {
                  const d = asRec(wf.data);
                  const trig = asRec(d.trigger);
                  const gates = Array.isArray(d.gates)
                    ? (d.gates as Array<Record<string, unknown>>)
                    : [];
                  const steps = Array.isArray(d.steps)
                    ? (d.steps as Array<Record<string, unknown>>)
                    : [];
                  const hasAdminStep = steps.some(
                    (s) =>
                      asStr(s.kind) === "dispatch" &&
                      ADMIN_ONLY_MAP[asStr(s.op) as AllowedDispatchOp] === true,
                  );
                  const adminAuth = asBool(d.adminAuthorized);
                  const interval = asNum(trig.intervalMinutes, 0);

                  return (
                    <div
                      key={wf.id}
                      className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="row">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                wf.status === "active"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {wf.status}
                            </span>
                            <strong className="text-sm">{wf.title}</strong>
                            <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[11px]">
                              {interval > 0 ? `Every ${interval}m` : "Manual"}
                            </span>
                            {hasAdminStep && (
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  adminAuth
                                    ? "bg-emerald-100 text-emerald-900"
                                    : "bg-amber-100 text-amber-900"
                                }`}
                              >
                                {adminAuth
                                  ? "Admin Authorized"
                                  : "Needs Admin Authorization"}
                              </span>
                            )}
                          </div>
                          {asStr(d.description) && (
                            <p className="muted mt-1 text-xs">
                              {asStr(d.description)}
                            </p>
                          )}
                          <p className="muted mt-0.5 text-[11px]">
                            Runs: {asNum(d.runCount, 0)} · Max targets/run:{" "}
                            {asNum(d.maxTargetsPerRun, 5)} · Cooldown:{" "}
                            {asNum(d.cooldownMinutes, 1440)}m · Last run:{" "}
                            {shortTime(asStr(d.lastRunAt))}
                          </p>
                        </div>

                        <div className="row">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleWorkflowRun(wf, true)}
                          >
                            Dry Run
                          </button>
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() => void handleWorkflowRun(wf, false)}
                          >
                            <span className="inline-flex items-center gap-1">
                              <Play className="h-3 w-3" /> Run
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || (adminAuth && !isAdmin)}
                            onClick={() =>
                              void exec(
                                "toggle_workflow",
                                {
                                  id: wf.id,
                                  status:
                                    wf.status === "active"
                                      ? "paused"
                                      : "active",
                                },
                                `Workflow ${wf.status === "active" ? "paused" : "activated"}.`,
                              )
                            }
                          >
                            {wf.status === "active" ? "Pause" : "Activate"}
                          </button>
                          {isAdmin && hasAdminStep && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "authorize_workflow",
                                  { id: wf.id, authorized: !adminAuth },
                                  adminAuth
                                    ? "Admin authorization revoked."
                                    : "Workflow authorized by Admin.",
                                )
                              }
                            >
                              {adminAuth
                                ? "Revoke Admin Auth"
                                : "Authorize (Admin)"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || (adminAuth && !isAdmin)}
                            onClick={() => loadWorkflowForEdit(wf)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy || (adminAuth && !isAdmin)}
                            onClick={() =>
                              void exec(
                                "delete_workflow",
                                { id: wf.id },
                                "Workflow deleted.",
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Visual Node Pipeline Diagram */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs">
                        <div className="rounded-lg border border-[var(--accent)] bg-white px-2.5 py-1.5">
                          <div className="text-[10px] font-bold uppercase text-[var(--accent)]">
                            Trigger
                          </div>
                          <div className="font-medium">
                            {asStr(trig.type)}
                            {asStr(trig.type) === "score_threshold"
                              ? ` >= ${asNum(trig.minScore, 70)}`
                              : ""}
                            {asStr(trig.signalKeyword)
                              ? ` ("${asStr(trig.signalKeyword)}")`
                              : ""}
                          </div>
                        </div>

                        {gates.map((g, gi) => (
                          <div
                            key={asStr(g.id, String(gi))}
                            className="flex items-center gap-2"
                          >
                            <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            <div className="rounded-lg border border-amber-300 bg-amber-50/60 px-2.5 py-1.5">
                              <div className="text-[10px] font-bold uppercase text-amber-900">
                                Gate {gi + 1}
                              </div>
                              <div>
                                {asStr(g.type)}:{" "}
                                <strong>{String(g.value ?? "")}</strong>
                              </div>
                            </div>
                          </div>
                        ))}

                        {steps.map((s, si) => (
                          <div
                            key={asStr(s.id, String(si))}
                            className="flex items-center gap-2"
                          >
                            <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            <div className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5">
                              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Step {si + 1}
                                {asBool(s.requireApproval)
                                  ? " · Approval Gate"
                                  : ""}
                              </div>
                              <div className="font-medium">
                                {asStr(s.kind) === "dispatch"
                                  ? asStr(s.op)
                                  : asStr(s.kind)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>{wfEditId ? "Edit Workflow" : "Create Visual Workflow"}</h3>
              <button type="button" onClick={applyDemandRefreshWorkflowPreset}>
                Load Zero-Spend Demand Refresh Preset
              </button>
            </div>
            <form className="mt-3 space-y-3" onSubmit={handleSaveWorkflow}>
              <div className="fields">
                <label>
                  Workflow name
                  <input
                    required
                    minLength={2}
                    maxLength={140}
                    value={wfTitle}
                    onChange={(e) => setWfTitle(e.target.value)}
                    placeholder="High-Score Signal to Outreach Draft"
                  />
                </label>
                <label>
                  Trigger type
                  <select
                    value={wfTriggerType}
                    onChange={(e) =>
                      setWfTriggerType(e.target.value as typeof wfTriggerType)
                    }
                  >
                    <option value="score_threshold">Score Threshold</option>
                    <option value="signal">Fresh Signal</option>
                    <option value="inbound_reply">Inbound Reply</option>
                    <option value="deal_stalled">Stalled Deal</option>
                    <option value="schedule">Scheduled Sweep</option>
                    <option value="manual">Manual Only</option>
                  </select>
                </label>
                <label>
                  Schedule interval (minutes; 0 = manual)
                  <input
                    type="number"
                    min={0}
                    max={43200}
                    value={wfInterval}
                    onChange={(e) => setWfInterval(Number(e.target.value))}
                  />
                </label>
                <label>
                  Initial status
                  <select
                    value={wfStatus}
                    onChange={(e) =>
                      setWfStatus(
                        e.target.value === "active" ? "active" : "paused",
                      )
                    }
                  >
                    <option value="paused">Paused</option>
                    <option value="active">Active</option>
                  </select>
                </label>
              </div>

              <div className="fields">
                {wfTriggerType === "score_threshold" && (
                  <label>
                    Minimum score (0–100)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={wfMinScore}
                      onChange={(e) => setWfMinScore(Number(e.target.value))}
                    />
                  </label>
                )}
                {wfTriggerType === "signal" && (
                  <label>
                    Signal keyword (optional)
                    <input
                      value={wfSignalKw}
                      onChange={(e) => setWfSignalKw(e.target.value)}
                      placeholder="hiring, funding, expansion"
                    />
                  </label>
                )}
                {wfTriggerType === "deal_stalled" && (
                  <label>
                    Stalled days threshold
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={wfStalledDays}
                      onChange={(e) => setWfStalledDays(Number(e.target.value))}
                    />
                  </label>
                )}
                {wfTriggerType === "inbound_reply" && (
                  <label>
                    Intent filter (optional)
                    <input
                      value={wfIntentMatch}
                      onChange={(e) => setWfIntentMatch(e.target.value)}
                      placeholder="positive, meeting, question"
                    />
                  </label>
                )}
                <label>
                  Max targets per run (1–20)
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={wfMaxTargets}
                    onChange={(e) => setWfMaxTargets(Number(e.target.value))}
                  />
                </label>
                <label>
                  Per-target cooldown (minutes)
                  <input
                    type="number"
                    min={15}
                    max={43200}
                    value={wfCooldown}
                    onChange={(e) => setWfCooldown(Number(e.target.value))}
                  />
                </label>
              </div>

              <label>
                Description
                <input
                  value={wfDesc}
                  onChange={(e) => setWfDesc(e.target.value)}
                  placeholder="Purpose and guardrails for this automation"
                />
              </label>

              {/* Gates Builder */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="flex items-center justify-between">
                  <strong className="text-xs uppercase tracking-wide">
                    Signal & Score Gates ({wfGates.length})
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      setWfGates((prev) => [
                        ...prev,
                        { id: uid(), type: "has_signal", value: "" },
                      ])
                    }
                  >
                    <span className="inline-flex items-center gap-1">
                      <Plus className="h-3 w-3" /> Add Gate
                    </span>
                  </button>
                </div>
                <div className="mt-2 space-y-2">
                  {wfGates.map((g, idx) => (
                    <div key={g.id} className="row">
                      <select
                        value={g.type}
                        onChange={(e) =>
                          setWfGates((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    type: e.target
                                      .value as EditableGate["type"],
                                  }
                                : row,
                            ),
                          )
                        }
                      >
                        <option value="score_gte">Score &gt;=</option>
                        <option value="score_lte">Score &lt;=</option>
                        <option value="has_signal">Has Signal (keyword)</option>
                        <option value="no_recent_message">
                          No Message in N Days
                        </option>
                        <option value="has_approved_knowledge">
                          Has Approved Knowledge
                        </option>
                        <option value="target_review_in">
                          Target Review In
                        </option>
                        <option value="deal_stage_in">Deal Stage In</option>
                      </select>
                      <input
                        value={g.value}
                        onChange={(e) =>
                          setWfGates((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, value: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder="Threshold or keyword"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setWfGates((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Steps Builder */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="flex items-center justify-between">
                  <strong className="text-xs uppercase tracking-wide">
                    Action Steps ({wfSteps.length})
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      setWfSteps((prev) => [
                        ...prev,
                        {
                          id: uid(),
                          kind: "dispatch",
                          op: "sales:prepare",
                          queryTemplate: "",
                          taskTitle: "",
                          taskOwner: "staff",
                          note: "",
                          requireApproval: true,
                        },
                      ])
                    }
                  >
                    <span className="inline-flex items-center gap-1">
                      <Plus className="h-3 w-3" /> Add Step
                    </span>
                  </button>
                </div>
                <div className="mt-2 space-y-2.5">
                  {wfSteps.map((s, idx) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-[var(--border)] bg-white p-2.5"
                    >
                      <div className="fields">
                        <label>
                          Step kind
                          <select
                            value={s.kind}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        kind: e.target
                                          .value as EditableStep["kind"],
                                      }
                                    : row,
                                ),
                              )
                            }
                          >
                            <option value="dispatch">
                              Dispatch Section Action
                            </option>
                            <option value="create_task">Create Task</option>
                            <option value="request_approval">
                              Request Approval
                            </option>
                          </select>
                        </label>

                        {s.kind === "dispatch" ? (
                          <label>
                            Allowlisted operation
                            <select
                              value={s.op}
                              onChange={(e) =>
                                setWfSteps((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          op: e.target
                                            .value as AllowedDispatchOp,
                                        }
                                      : row,
                                  ),
                                )
                              }
                            >
                              {OP_OPTIONS.map((opt) => (
                                <option key={opt.op} value={opt.op}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <label>
                            Title template
                            <input
                              value={s.taskTitle}
                              onChange={(e) =>
                                setWfSteps((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, taskTitle: e.target.value }
                                      : row,
                                  ),
                                )
                              }
                              placeholder="Review {{company}}"
                            />
                          </label>
                        )}

                        {s.kind === "dispatch" &&
                          (s.op === "discover:search" ||
                            s.op === "radar:search") && (
                            <label>
                              Query template
                              <input
                                value={s.queryTemplate}
                                onChange={(e) =>
                                  setWfSteps((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            queryTemplate: e.target.value,
                                          }
                                        : row,
                                    ),
                                  )
                                }
                                placeholder="{{market}} {{offer}}"
                              />
                            </label>
                          )}

                        {s.kind === "create_task" && (
                          <label>
                            Task owner
                            <select
                              value={
                                service.mode === "managed"
                                  ? "staff"
                                  : s.taskOwner
                              }
                              disabled={service.mode === "managed"}
                              onChange={(e) =>
                                setWfSteps((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          taskOwner:
                                            e.target.value === "client"
                                              ? "client"
                                              : "staff",
                                        }
                                      : row,
                                  ),
                                )
                              }
                            >
                              <option value="staff">Staff</option>
                              {service.mode === "assisted" && (
                                <option value="client">
                                  Client (Assisted)
                                </option>
                              )}
                            </select>
                          </label>
                        )}
                      </div>

                      <div className="row mt-2 justify-between">
                        <label className="inline-flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={s.requireApproval}
                            onChange={(e) =>
                              setWfSteps((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        requireApproval: e.target.checked,
                                      }
                                    : row,
                                ),
                              )
                            }
                          />
                          Require human approval before executing step
                        </label>
                        {wfSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setWfSteps((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                          >
                            Remove Step
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="row">
                <button
                  type="submit"
                  className="primary"
                  disabled={busy || wfTitle.trim().length < 2}
                >
                  {wfEditId ? "Update Workflow" : "Save Workflow"}
                </button>
                {wfEditId && (
                  <button type="button" onClick={resetWorkflowForm}>
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          </section>

          {derived.runs.length > 0 && (
            <section className="panel">
              <h3>Recent Workflow & Agent Run Log</h3>
              <div className="mt-2 overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Time (UTC)</th>
                      <th>Automation</th>
                      <th>Status</th>
                      <th>Actor / Role</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.runs.map((r) => (
                      <tr key={r.id}>
                        <td>{shortTime(r.createdAt)}</td>
                        <td>{r.title}</td>
                        <td>{r.status}</td>
                        <td>
                          {asStr(r.data.actor, "staff")} (
                          {asStr(r.data.effectiveRole, role)})
                        </td>
                        <td>{asStr(r.data.summary)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 4: BOUNDED AGENT WORKFORCE                                    */}
      {/* ================================================================= */}
      {tab === "agents" && (
        <>
          <section className="panel">
            <h2>Bounded Agent Workforce</h2>
            <p className="muted">
              Each agent has a strict per-run and per-day action budget, an
              explicit allowlist of real section actions, and optional human
              approval gates. Paid/admin-only capabilities require Administrator
              authorization.
            </p>

            {agPreview && (
              <div className="mt-3 rounded-xl border border-[var(--accent)] bg-emerald-50/40 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong>{agPreview.title}</strong>
                  <button type="button" onClick={() => setAgPreview(null)}>
                    Close
                  </button>
                </div>
                <p className="mt-1">{agPreview.summary}</p>
                {agPreview.details.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {agPreview.details.map((d, i) => (
                      <li key={i} className="rounded bg-white px-2 py-1">
                        <strong>{d.label}</strong> [{d.outcome}]: {d.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {derived.agents.length === 0 ? (
              <p className="muted mt-3">
                No bounded agents deployed yet. Configure one below or start
                from a role preset.
              </p>
            ) : (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {derived.agents.map((ag) => {
                  const d = asRec(ag.data);
                  const ops = Array.isArray(d.allowedOps)
                    ? d.allowedOps.filter(
                        (o): o is AllowedDispatchOp => typeof o === "string",
                      )
                    : [];
                  const hasAdminOp = ops.some(
                    (o) => ADMIN_ONLY_MAP[o] === true,
                  );
                  const adminAuth = asBool(d.adminAuthorized);
                  const maxDay = asNum(d.maxActionsPerDay, 10);
                  const todayCount = asNum(d.actionsToday, 0);

                  return (
                    <div
                      key={ag.id}
                      className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="row">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                ag.status === "active"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {ag.status}
                            </span>
                            <strong className="text-sm">{ag.title}</strong>
                          </div>
                          <div className="muted text-xs">
                            {asStr(d.roleTitle)} · Specialty:{" "}
                            {asStr(d.specialty)}
                          </div>
                        </div>
                        <span className="rounded bg-[var(--bg)] px-2 py-1 text-[11px] font-semibold tabular-nums">
                          Today: {todayCount}/{maxDay}
                        </span>
                      </div>

                      <div className="row mt-2">
                        {ops.map((op) => (
                          <code
                            key={op}
                            className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px]"
                          >
                            {op}
                          </code>
                        ))}
                        {asBool(d.requireApproval) && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-900">
                            Human Approval Required
                          </span>
                        )}
                        {hasAdminOp && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              adminAuth
                                ? "bg-emerald-100 text-emerald-900"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {adminAuth
                              ? "Admin Authorized"
                              : "Needs Admin Auth"}
                          </span>
                        )}
                      </div>

                      <p className="muted mt-2 text-[11px]">
                        Cap: {asNum(d.maxActionsPerRun, 3)}/run · Min score:{" "}
                        {asNum(d.minScoreGate, 0)} · Schedule:{" "}
                        {asNum(d.scheduleMinutes, 0) > 0
                          ? `Every ${asNum(d.scheduleMinutes)}m`
                          : "Manual"}{" "}
                        · Total actions: {asNum(d.totalActions, 0)}
                      </p>
                      {asStr(d.lastSummary) && (
                        <p className="mt-1 text-xs">
                          Last run ({shortTime(asStr(d.lastRunAt))}):{" "}
                          {asStr(d.lastSummary)}
                        </p>
                      )}

                      <div className="row mt-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAgentRun(ag, true)}
                        >
                          Dry Run
                        </button>
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() => void handleAgentRun(ag, false)}
                        >
                          Run Cycle
                        </button>
                        <button
                          type="button"
                          disabled={busy || (adminAuth && !isAdmin)}
                          onClick={() =>
                            void exec(
                              "toggle_agent",
                              {
                                id: ag.id,
                                status:
                                  ag.status === "active" ? "paused" : "active",
                              },
                              `Agent ${ag.status === "active" ? "paused" : "activated"}.`,
                            )
                          }
                        >
                          {ag.status === "active" ? "Pause" : "Activate"}
                        </button>
                        {isAdmin && hasAdminOp && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "authorize_agent",
                                { id: ag.id, authorized: !adminAuth },
                                adminAuth
                                  ? "Agent admin authorization revoked."
                                  : "Agent authorized by Admin.",
                              )
                            }
                          >
                            {adminAuth ? "Revoke Auth" : "Authorize"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy || (adminAuth && !isAdmin)}
                          onClick={() => loadAgentForEdit(ag)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy || (adminAuth && !isAdmin)}
                          onClick={() =>
                            void exec(
                              "delete_agent",
                              { id: ag.id },
                              "Agent deleted.",
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>
                {agEditId ? "Edit Bounded Agent" : "Configure Bounded Agent"}
              </h3>
              <div className="row">
                <span className="muted text-xs">Prefill charter:</span>
                <button
                  type="button"
                  onClick={() => applyAgentPreset("scorer")}
                >
                  Scoring Analyst
                </button>
                <button
                  type="button"
                  onClick={() => applyAgentPreset("drafter")}
                >
                  Outreach Drafter
                </button>
                <button type="button" onClick={() => applyAgentPreset("prep")}>
                  Meeting Prep
                </button>
                <button
                  type="button"
                  onClick={() => applyAgentPreset("demand")}
                >
                  Demand Refresher (Zero-Spend)
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => applyAgentPreset("scout")}
                  >
                    Discovery/Radar Scout (Admin)
                  </button>
                )}
              </div>
            </div>

            <form className="mt-3 space-y-3" onSubmit={handleSaveAgent}>
              <div className="fields">
                <label>
                  Agent name
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={agTitle}
                    onChange={(e) => setAgTitle(e.target.value)}
                    placeholder="Outreach Draft Assistant"
                  />
                </label>
                <label>
                  Role title
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={agRoleTitle}
                    onChange={(e) => setAgRoleTitle(e.target.value)}
                    placeholder="Engagement Drafting Agent"
                  />
                </label>
                <label>
                  Specialty
                  <select
                    value={agSpecialty}
                    onChange={(e) =>
                      setAgSpecialty(e.target.value as typeof agSpecialty)
                    }
                  >
                    <option value="discovery">Discovery</option>
                    <option value="radar">Radar</option>
                    <option value="engagement">Engagement</option>
                    <option value="sales">Sales</option>
                    <option value="reporting">Reporting</option>
                    <option value="triage">Triage</option>
                    <option value="demand">Demand Intelligence</option>
                  </select>
                </label>
                <label>
                  Status
                  <select
                    value={agStatus}
                    onChange={(e) =>
                      setAgStatus(
                        e.target.value === "active" ? "active" : "paused",
                      )
                    }
                  >
                    <option value="paused">Paused</option>
                    <option value="active">Active</option>
                  </select>
                </label>
              </div>

              <div className="fields">
                <label>
                  Max actions per run (1–10)
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={agMaxRun}
                    onChange={(e) => setAgMaxRun(Number(e.target.value))}
                  />
                </label>
                <label>
                  Max actions per day (1–50)
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={agMaxDay}
                    onChange={(e) => setAgMaxDay(Number(e.target.value))}
                  />
                </label>
                <label>
                  Minimum target score gate (0–100)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={agMinScore}
                    onChange={(e) => setAgMinScore(Number(e.target.value))}
                  />
                </label>
                <label>
                  Schedule interval (minutes; 0 = manual)
                  <input
                    type="number"
                    min={0}
                    max={43200}
                    value={agSchedule}
                    onChange={(e) => setAgSchedule(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <strong className="text-xs uppercase tracking-wide">
                  Allowlisted Section Actions
                </strong>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {OP_OPTIONS.map((opt) => {
                    const checked = agOps.includes(opt.op);
                    return (
                      <label
                        key={opt.op}
                        className="inline-flex items-center gap-2 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setAgOps((prev) =>
                              e.target.checked
                                ? [...new Set([...prev, opt.op])]
                                : prev.filter((o) => o !== opt.op),
                            );
                          }}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <label>
                Operational instructions / query guidance
                <textarea
                  rows={2}
                  maxLength={800}
                  value={agInstructions}
                  onChange={(e) => setAgInstructions(e.target.value)}
                  placeholder="Scope, ICP query focus, or prioritization guidance"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={agRequireApproval}
                  onChange={(e) => setAgRequireApproval(e.target.checked)}
                />
                Require human approval before executing actions (recommended)
              </label>

              <div className="row">
                <button
                  type="submit"
                  className="primary"
                  disabled={
                    busy ||
                    agTitle.trim().length < 2 ||
                    agRoleTitle.trim().length < 2
                  }
                >
                  {agEditId ? "Update Agent" : "Save Bounded Agent"}
                </button>
                {agEditId && (
                  <button
                    type="button"
                    onClick={() => {
                      setAgEditId(null);
                      setAgTitle("");
                      setAgRoleTitle("");
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 5: HUMAN APPROVALS                                            */}
      {/* ================================================================= */}
      {tab === "approvals" && (
        <>
          <section className="panel">
            <h2>Human Approval Queue ({derived.pendingApprovals.length})</h2>
            <p className="muted">
              Review internal workflow gates, agent proposals, escalated
              command-plan operations, and internal sign-offs. Admin-only
              operations require an Administrator. Client-facing approvals are
              governed by Delivery / client portal.
            </p>

            {derived.pendingApprovals.length === 0 ? (
              <p className="muted mt-3">No pending approvals.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {derived.pendingApprovals.map((app) => {
                  const isInternal = asBool(app.data.internal);
                  const opObj = asRec(app.data.operation);
                  const opKey = asStr(opObj.op) as AllowedDispatchOp | "";
                  const reqAdmin =
                    asBool(app.data.adminOnly) ||
                    (opKey !== "" && ADMIN_ONLY_MAP[opKey] === true);
                  const canApprove = isInternal && (!reqAdmin || isAdmin);
                  const reasonVal = decisionReasons[app.id] ?? "";

                  return (
                    <div
                      key={app.id}
                      className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                    >
                      <div className="row">
                        <strong className="text-sm">{app.title}</strong>
                        {!isInternal ? (
                          <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-900">
                            Client / Portal Approval
                          </span>
                        ) : (
                          <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[10px] font-medium">
                            Internal Ops
                          </span>
                        )}
                        {reqAdmin && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                            Admin Only
                          </span>
                        )}
                        {opKey && (
                          <code className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px]">
                            {opKey}
                          </code>
                        )}
                        {app.targetId && (
                          <span className="muted text-xs">
                            Target:{" "}
                            {targetById.get(app.targetId)?.company ??
                              app.targetId}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs">{asStr(app.data.note)}</p>
                      <p className="muted mt-0.5 text-[11px]">
                        Source:{" "}
                        {asStr(
                          app.data.source,
                          isInternal ? "manual" : "delivery/portal",
                        )}{" "}
                        · Requested by {asStr(app.data.requestedBy, "staff")} ·{" "}
                        {shortTime(app.createdAt)}
                      </p>

                      {!isInternal ? (
                        <div className="mt-2.5 row">
                          <span className="muted text-xs">
                            Client-facing approval — manage via Delivery or
                            client portal.
                          </span>
                          <button type="button" onClick={() => go("delivery")}>
                            Open Delivery
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <input
                            className="max-w-sm"
                            value={reasonVal}
                            onChange={(e) =>
                              setDecisionReasons((prev) => ({
                                ...prev,
                                [app.id]: e.target.value,
                              }))
                            }
                            placeholder="Decision note / reason (optional)"
                          />
                          {opKey ? (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy || !canApprove}
                              onClick={() =>
                                void exec(
                                  "decide_approval",
                                  {
                                    id: app.id,
                                    decision: "approved",
                                    reason: reasonVal.trim(),
                                    executeNow: true,
                                  },
                                  "Approved and executed.",
                                )
                              }
                            >
                              {canApprove
                                ? "Approve & Execute"
                                : "Admin Required"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy || !canApprove}
                              onClick={() =>
                                void exec(
                                  "decide_approval",
                                  {
                                    id: app.id,
                                    decision: "approved",
                                    reason: reasonVal.trim(),
                                    executeNow: false,
                                  },
                                  "Approved.",
                                )
                              }
                            >
                              {canApprove ? "Approve" : "Admin Required"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "decide_approval",
                                {
                                  id: app.id,
                                  decision: "rejected",
                                  reason: reasonVal.trim(),
                                  executeNow: false,
                                },
                                "Approval rejected.",
                              )
                            }
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Create Explicit Approval Request</h3>
            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const opMeta = OP_OPTIONS.find((o) => o.op === appOp);
                let operation:
                  | { op: AllowedDispatchOp; payload: Record<string, unknown> }
                  | undefined;
                if (appOp && opMeta) {
                  operation = {
                    op: appOp,
                    payload: opMeta.needsQuery
                      ? { query: appQuery.trim() }
                      : appOp === "revenue:report"
                        ? {}
                        : { targetId: appTargetId },
                  };
                }
                void exec(
                  "request_approval",
                  {
                    title: appTitle.trim(),
                    targetId: appTargetId,
                    due: appDue,
                    note: appNote.trim(),
                    ...(operation ? { operation } : {}),
                  },
                  "Approval request created.",
                ).then((res) => {
                  if (res) {
                    setAppTitle("");
                    setAppNote("");
                    setAppOp("");
                    setAppQuery("");
                  }
                });
              }}
            >
              <div className="fields">
                <label>
                  Approval title
                  <input
                    required
                    minLength={2}
                    maxLength={180}
                    value={appTitle}
                    onChange={(e) => setAppTitle(e.target.value)}
                    placeholder="Approve discovery expansion query"
                  />
                </label>
                <label>
                  Target (optional)
                  <select
                    value={appTargetId}
                    onChange={(e) => setAppTargetId(e.target.value)}
                  >
                    <option value="">Client-wide</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Attach executable operation (optional)
                  <select
                    value={appOp}
                    onChange={(e) =>
                      setAppOp(e.target.value as "" | AllowedDispatchOp)
                    }
                  >
                    <option value="">None (sign-off only)</option>
                    {OP_OPTIONS.map((o) => (
                      <option key={o.op} value={o.op}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    value={appDue}
                    onChange={(e) => setAppDue(e.target.value)}
                  />
                </label>
              </div>
              {(appOp === "discover:search" || appOp === "radar:search") && (
                <label>
                  Search query for attached operation
                  <input
                    required
                    minLength={2}
                    value={appQuery}
                    onChange={(e) => setAppQuery(e.target.value)}
                    placeholder="Enterprise logistics procurement tenders"
                  />
                </label>
              )}
              <label>
                Rationale / context
                <textarea
                  rows={2}
                  required
                  minLength={2}
                  value={appNote}
                  onChange={(e) => setAppNote(e.target.value)}
                  placeholder="Why this approval is requested and expected outcome"
                />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={
                  busy ||
                  appTitle.trim().length < 2 ||
                  appNote.trim().length < 2
                }
              >
                Submit Approval Request
              </button>
            </form>

            {derived.decidedApprovals.length > 0 && (
              <details className="mt-4">
                <summary>
                  Decision History ({derived.decidedApprovals.length})
                </summary>
                <div className="mt-2 overflow-x-auto">
                  <table>
                    <thead>
                      <tr>
                        <th>Title</th>
                        <th>Status</th>
                        <th>Decided By</th>
                        <th>Execution</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {derived.decidedApprovals.map((a) => (
                        <tr key={a.id}>
                          <td>{a.title}</td>
                          <td>{a.status}</td>
                          <td>
                            {asStr(a.data.decidedBy, "—")} (
                            {shortTime(asStr(a.data.decidedAt || a.updatedAt))})
                          </td>
                          <td>
                            {asStr(a.data.executionStatus, "—")}
                            {asStr(a.data.executionError)
                              ? `: ${asStr(a.data.executionError)}`
                              : ""}
                          </td>
                          <td>{asStr(a.data.reason, "—")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 6: EXPERIMENTS, HISTORICAL OPTIMIZATION & PREDICTIONS         */}
      {/* ================================================================= */}
      {tab === "analytics" && (
        <>
          <section className="panel">
            <h2>A/B Experiment Analysis (Coordinated with Engagement)</h2>
            <p className="muted">
              Reads <code>experiment</code> items and <code>message</code> items
              tagged with <code>experimentId</code> and <code>variant</code>{" "}
              (excluding non-human <code>bounce</code> / <code>ooo</code>{" "}
              auto-replies). Uses 95% Wilson confidence intervals and
              two-proportion z-tests; refuses unsupported winner claims below
              minimum sample size or p &gt;= 0.05.
            </p>

            {derived.experiments.length === 0 ? (
              <p className="muted mt-3">
                No experiments defined or detected from messages yet. Create an
                experiment below — Engagement will automatically balance-assign
                active variants when drafting.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {derived.experiments.map((exp) => (
                  <div
                    key={exp.id}
                    className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="row">
                          <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[10px] font-bold uppercase">
                            {exp.status}
                          </span>
                          <strong className="text-sm">{exp.title}</strong>
                          <code className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px]">
                            id: {exp.key}
                          </code>
                          <span className="muted text-xs">
                            Metric: {exp.metric} · Min n/variant:{" "}
                            {exp.minSample}
                          </span>
                        </div>
                        {exp.hypothesis && (
                          <p className="muted mt-1 text-xs">
                            Hypothesis: {exp.hypothesis}
                          </p>
                        )}
                      </div>

                      {!exp.discoveredOnly && (
                        <div className="row">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setExpEditId(exp.id);
                              setExpTitle(exp.title);
                              setExpKey(exp.key === exp.id ? "" : exp.key);
                              setExpChannel(exp.channel);
                              setExpMetric(exp.metric);
                              setExpMinSample(exp.minSample);
                              setExpHypothesis(exp.hypothesis);
                              setExpVariants(
                                exp.variants.length >= 2
                                  ? exp.variants.map((v) => ({
                                      id: v.id,
                                      label: v.label,
                                      guidance: v.guidance,
                                    }))
                                  : expVariants,
                              );
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "delete_experiment",
                                { id: exp.id },
                                "Experiment deleted.",
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div
                      className={`mt-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                        exp.verdict === "significant_winner"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                          : exp.verdict === "insufficient_sample"
                            ? "border-amber-200 bg-amber-50 text-amber-950"
                            : "border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
                      }`}
                    >
                      Verdict: <strong>{exp.verdict.replace(/_/g, " ")}</strong>{" "}
                      — {exp.summary}
                      {exp.recordedWinner && (
                        <span> · Recorded winner: {exp.recordedWinner}</span>
                      )}
                    </div>

                    <div className="mt-2 overflow-x-auto">
                      <table>
                        <thead>
                          <tr>
                            <th>Variant</th>
                            <th>Sent (n)</th>
                            <th>Human Replies</th>
                            <th>Positive Intent</th>
                            <th>Meetings/Deals</th>
                            <th>Primary Rate</th>
                            <th>95% Wilson CI</th>
                          </tr>
                        </thead>
                        <tbody>
                          {exp.variants.map((v) => (
                            <tr key={v.id}>
                              <td>
                                <strong>{v.id}</strong> — {v.label}
                                {v.guidance && (
                                  <div className="muted text-[11px]">
                                    {v.guidance}
                                  </div>
                                )}
                              </td>
                              <td className="tabular-nums">{v.sent}</td>
                              <td className="tabular-nums">{v.replies}</td>
                              <td className="tabular-nums">
                                {v.positiveReplies}
                              </td>
                              <td className="tabular-nums">{v.meetings}</td>
                              <td className="font-semibold tabular-nums">
                                {pct(v.rate)}
                              </td>
                              <td className="tabular-nums">
                                {v.sent > 0
                                  ? `${pct(v.ciLow)} – ${pct(v.ciHigh)}`
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {!exp.discoveredOnly && exp.status !== "completed" && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5 text-xs">
                        <select
                          value={
                            concludeWinner[exp.id] ??
                            (exp.verdict === "significant_winner"
                              ? (exp.leadingVariantId ?? "")
                              : "")
                          }
                          onChange={(e) =>
                            setConcludeWinner((prev) => ({
                              ...prev,
                              [exp.id]: e.target.value,
                            }))
                          }
                        >
                          <option value="">Stop without winner</option>
                          {exp.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              Winner: {v.id} ({v.label})
                            </option>
                          ))}
                        </select>
                        <input
                          className="max-w-xs"
                          value={concludeNotes[exp.id] ?? ""}
                          onChange={(e) =>
                            setConcludeNotes((prev) => ({
                              ...prev,
                              [exp.id]: e.target.value,
                            }))
                          }
                          placeholder="Conclusion rationale"
                        />
                        {exp.verdict !== "significant_winner" && (
                          <label className="inline-flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={concludeOverride[exp.id] ?? false}
                              onChange={(e) =>
                                setConcludeOverride((prev) => ({
                                  ...prev,
                                  [exp.id]: e.target.checked,
                                }))
                              }
                            />
                            Manual override
                          </label>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void exec(
                              "conclude_experiment",
                              {
                                id: exp.id,
                                winner:
                                  concludeWinner[exp.id] ??
                                  (exp.verdict === "significant_winner"
                                    ? (exp.leadingVariantId ?? "")
                                    : ""),
                                notes: (concludeNotes[exp.id] ?? "").trim(),
                                manualOverride:
                                  concludeOverride[exp.id] ?? false,
                              },
                              "Experiment concluded.",
                            )
                          }
                        >
                          Conclude Experiment
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <details className="mt-4" open={expEditId !== null}>
              <summary>
                {expEditId
                  ? "Edit A/B Experiment"
                  : "Create New A/B Experiment"}
              </summary>
              <form className="mt-3 space-y-3" onSubmit={handleSaveExperiment}>
                <div className="fields">
                  <label>
                    Experiment title
                    <input
                      required
                      minLength={2}
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                      placeholder="Q1 First-Touch Value Angle Test"
                    />
                  </label>
                  <label>
                    Short key (optional)
                    <input
                      value={expKey}
                      onChange={(e) => setExpKey(e.target.value)}
                      placeholder="q1-angle-test"
                    />
                  </label>
                  <label>
                    Channel
                    <input
                      required
                      value={expChannel}
                      onChange={(e) => setExpChannel(e.target.value)}
                    />
                  </label>
                  <label>
                    Primary metric
                    <select
                      value={expMetric}
                      onChange={(e) =>
                        setExpMetric(e.target.value as typeof expMetric)
                      }
                    >
                      <option value="reply_rate">Human Reply Rate</option>
                      <option value="positive_intent_rate">
                        Positive Intent Rate
                      </option>
                      <option value="meeting_rate">Meeting / Deal Rate</option>
                    </select>
                  </label>
                  <label>
                    Minimum sample per variant (5–500)
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={expMinSample}
                      onChange={(e) => setExpMinSample(Number(e.target.value))}
                    />
                  </label>
                </div>

                <label>
                  Hypothesis
                  <input
                    required
                    minLength={3}
                    value={expHypothesis}
                    onChange={(e) => setExpHypothesis(e.target.value)}
                    placeholder="Leading with a verified customer proof point increases positive reply rate over generic problem statements."
                  />
                </label>

                <div className="space-y-2">
                  {expVariants.map((v, idx) => (
                    <div key={idx} className="fields">
                      <label>
                        Variant ID
                        <input
                          required
                          value={v.id}
                          onChange={(e) =>
                            setExpVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, id: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        Label
                        <input
                          required
                          value={v.label}
                          onChange={(e) =>
                            setExpVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, label: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        Messaging guidance (used by Engagement)
                        <input
                          value={v.guidance}
                          onChange={(e) =>
                            setExpVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, guidance: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>
                  ))}
                </div>

                <div className="row">
                  <button
                    type="submit"
                    className="primary"
                    disabled={
                      busy ||
                      expTitle.trim().length < 2 ||
                      expHypothesis.trim().length < 3
                    }
                  >
                    {expEditId ? "Update Experiment" : "Create Experiment"}
                  </button>
                  {expEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setExpEditId(null);
                        setExpTitle("");
                        setExpKey("");
                        setExpHypothesis("");
                      }}
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
              </form>
            </details>
          </section>

          <section className="panel">
            <div className="row">
              <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
              <h2>Historical Optimization & Evidence-Backed Recommendations</h2>
            </div>
            <p className="muted">
              Every insight cites exact observed sample sizes, Wilson confidence
              intervals, and explicit limitations. When sample size is
              insufficient, the engine abstains rather than fabricating claims.
            </p>

            <div className="mt-3 space-y-2.5">
              {derived.recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-[var(--border)] bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="row">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            rec.confidence === "high"
                              ? "bg-emerald-100 text-emerald-900"
                              : rec.confidence === "moderate"
                                ? "bg-blue-100 text-blue-900"
                                : "bg-amber-100 text-amber-950"
                          }`}
                        >
                          Confidence: {rec.confidence.replace(/_/g, " ")} (n=
                          {rec.sampleSize})
                        </span>
                        <strong className="text-sm">{rec.title}</strong>
                      </div>
                      <p className="mt-1 text-xs">{rec.recommendation}</p>
                      <ul className="mt-1.5 list-disc pl-4 text-xs text-[var(--text-muted)]">
                        {rec.evidence.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                      <p className="muted mt-1 text-[11px]">
                        Limitation: {rec.limitations}
                      </p>
                    </div>
                    {rec.section !== "command" && (
                      <button type="button" onClick={() => go(rec.section)}>
                        Open {rec.section}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <h3>Score-Band Calibration</h3>
                <div className="mt-2 overflow-x-auto">
                  <table>
                    <thead>
                      <tr>
                        <th>Score Band</th>
                        <th>Targets (n)</th>
                        <th>Replied</th>
                        <th>Meetings</th>
                        <th>Won/Lost</th>
                        <th>Reply Rate (95% CI)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {derived.scoreBands.map((b) => (
                        <tr key={b.label}>
                          <td>{b.label}</td>
                          <td className="tabular-nums">{b.targets}</td>
                          <td className="tabular-nums">{b.replied}</td>
                          <td className="tabular-nums">{b.mtgs}</td>
                          <td className="tabular-nums">
                            {b.won}/{b.lost}
                          </td>
                          <td className="tabular-nums">
                            {b.targets > 0
                              ? `${pct(b.replyRate)} (${pct(b.ciLow)}–${pct(b.ciHigh)})`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3>Channel Performance</h3>
                {derived.channelStats.length === 0 ? (
                  <p className="muted mt-2">
                    No sent messages recorded yet for channel analysis.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table>
                      <thead>
                        <tr>
                          <th>Channel</th>
                          <th>Sent (n)</th>
                          <th>Replies</th>
                          <th>Positive</th>
                          <th>Reply Rate (95% CI)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {derived.channelStats.map((c) => (
                          <tr key={c.channel}>
                            <td className="capitalize">{c.channel}</td>
                            <td className="tabular-nums">{c.sent}</td>
                            <td className="tabular-nums">{c.replies}</td>
                            <td className="tabular-nums">{c.positive}</td>
                            <td className="tabular-nums">
                              {pct(c.rate)} ({pct(c.ciLow)}–{pct(c.ciHigh)})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="panel">
            <h3>Predictive Target Prioritization (Sample-Grounded)</h3>
            <p className="muted">
              Active targets ranked by observed readiness evidence (fit score,
              14-day signals, positive replies, meetings, deal stage). Empirical
              reply probability is only shown when historical cohort size n
              &gt;= 10.
            </p>
            {derived.predictions.length === 0 ? (
              <p className="muted mt-2">No active open targets to rank.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Target</th>
                      <th>Tier</th>
                      <th>Readiness</th>
                      <th>Empirical Cohort Rate</th>
                      <th>Observed Evidence & Caveat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.predictions.map((p) => (
                      <tr key={p.targetId}>
                        <td>
                          <strong>{p.company}</strong>
                        </td>
                        <td>{p.tier}</td>
                        <td className="tabular-nums">{p.readiness}/100</td>
                        <td className="tabular-nums">
                          {p.cohortRate !== null && p.cohortCi
                            ? `${pct(p.cohortRate)} (CI ${pct(p.cohortCi[0])}–${pct(p.cohortCi[1])}, n=${p.cohortN})`
                            : "Insufficient cohort (n<10)"}
                        </td>
                        <td className="whitespace-normal text-xs">
                          <div>{p.evidence.join(" · ")}</div>
                          <div className="muted text-[11px]">{p.caveat}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
