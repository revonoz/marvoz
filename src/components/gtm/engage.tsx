"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Item, PanelProps } from "@/lib/gtm/model";

type EngageTab =
  | "inbox"
  | "drafts"
  | "sequences"
  | "tasks"
  | "mailboxes"
  | "compliance";

type CredentialStatusSummary = {
  provider: "gmail" | "microsoft365" | "whatsapp";
  configured: boolean;
  source: string;
  envPrefix: string;
  requiredEnvVars: string[];
  configuredFields: string[];
};

type MailboxHealthReport = {
  mailboxId: string;
  title: string;
  provider: "gmail" | "microsoft365" | "whatsapp";
  address: string;
  status: string;
  deliveryMode: "dry_run" | "live";
  liveSendingAuthorized: boolean;
  inboundSyncEnabled: boolean;
  authorizedByAdmin: boolean;
  credentialConfigured: boolean;
  credentialSource: string;
  usage: {
    sentTodayUtc: number;
    sentLast24h: number;
    sentLastHour: number;
    lastSentAt: string;
    totalSent: number;
    totalBounced: number;
    totalFailed: number;
    totalUncertain: number;
  };
  effectiveDailyLimit: number;
  dailyLimit: number;
  hourlyLimit: number;
  minGapSeconds: number;
  remainingToday: number;
  remainingThisHour: number;
  bounceRatePct: number;
  replyRatePct: number;
  unsubscribeCount: number;
  healthStatus: string;
  pausedReason: string;
  withinScheduleNow: boolean;
  lastSyncAt: string;
  lastSyncError: string;
};

type SuppressionRow = {
  id: string;
  scope: "global" | "client";
  clientId: string;
  kind: "email" | "domain" | "phone" | "target";
  value: string;
  reason: string;
  sourceClientId: string;
  note: string;
  createdBy: string;
  createdAt: string;
};

type ExperimentStat = {
  id: string;
  title: string;
  status: string;
  winner: string;
  variants: Array<{
    id: string;
    label: string;
    sent: number;
    replies: number;
    positive: number;
    replyRatePct: number;
    positiveRatePct: number;
  }>;
};

type EngageStatusPayload = {
  killSwitchActive: boolean;
  credentials: CredentialStatusSummary[];
  mailboxes: MailboxHealthReport[];
  suppressions: SuppressionRow[];
  experiments: ExperimentStat[];
};

type StepDraft = {
  delayDays: number;
  channel: "email" | "whatsapp" | "linkedin" | "phone";
  subject: string;
  body: string;
  templateName: string;
  templateLanguage: string;
  taskOwner: "staff" | "client";
};

const WEEKDAYS: ReadonlyArray<{ idx: number; label: string }> = [
  { idx: 1, label: "Mon" },
  { idx: 2, label: "Tue" },
  { idx: 3, label: "Wed" },
  { idx: 4, label: "Thu" },
  { idx: 5, label: "Fri" },
  { idx: 6, label: "Sat" },
  { idx: 0, label: "Sun" },
];

const INBOUND_INTENTS = [
  "positive",
  "meeting",
  "referral",
  "question",
  "objection",
  "not_now",
  "unsubscribe",
  "bounce",
  "ooo",
  "neutral",
] as const;

const PLACEHOLDER_RE =
  /\[[^\]\r\n]{1,80}\]|\{\{[^}\r\n]{1,80}\}\}|<(?!(?:https?:\/\/|mailto:))[A-Za-z_][A-Za-z0-9_\s-]{1,48}>|\b(?:TBD|TODO|FIXME|PLACEHOLDER)\b/;

function strField(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === "string" ? val : "";
}

function shortDate(iso: string): string {
  if (!iso) return "—";
  return iso.length >= 16 ? iso.slice(0, 16).replace("T", " ") : iso;
}

function isTargetQualifiedForIntro(target: PanelProps["campaign"]["targets"][number]): boolean {
  return (
    target.review !== "Excluded" &&
    target.projectConfirmed &&
    target.permission === "Agreed" &&
    Boolean(
      target.buyer.trim() &&
        target.project.trim() &&
        target.projectEvidence.trim() &&
        target.permissionEvidence.trim(),
    )
  );
}

export default function EngagePanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<EngageTab>("inbox");
  const [statusData, setStatusData] = useState<EngageStatusPayload | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [feedback, setFeedback] = useState<string>("");
  const loadedClientRef = useRef<string>("");

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = (await run("status", {})) as EngageStatusPayload | undefined;
      if (res && typeof res === "object") {
        setStatusData(res);
      }
    } catch {
      // Parent workspace surfaces alert; keep UI resilient.
    } finally {
      setStatusLoading(false);
    }
  }, [run]);

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    void refreshStatus();
  }, [campaign.id, refreshStatus]);

  const exec = useCallback(
    async (
      action: string,
      payload: unknown,
      successMsg: string,
      alsoRefreshStatus = false,
    ) => {
      setFeedback("");
      try {
        const res = await run(action, payload);
        setFeedback(successMsg);
        if (alsoRefreshStatus) {
          const st = (await run("status", {})) as EngageStatusPayload | undefined;
          if (st && typeof st === "object") setStatusData(st);
        }
        return res;
      } catch {
        return undefined;
      }
    },
    [run],
  );

  // Derived collections from shared items
  const messages = useMemo(
    () => items.filter((i) => i.kind === "message"),
    [items],
  );
  const inboundMessages = useMemo(
    () => messages.filter((m) => m.status === "received"),
    [messages],
  );
  const draftMessages = useMemo(
    () => messages.filter((m) => m.status === "draft"),
    [messages],
  );
  const sentMessages = useMemo(
    () => messages.filter((m) => m.status === "sent"),
    [messages],
  );
  const sequences = useMemo(
    () => items.filter((i) => i.kind === "sequence"),
    [items],
  );
  const enrollments = useMemo(
    () => items.filter((i) => i.kind === "enrollment"),
    [items],
  );
  const mailboxes = useMemo(
    () => items.filter((i) => i.kind === "mailbox"),
    [items],
  );
  const contacts = useMemo(
    () => items.filter((i) => i.kind === "contact"),
    [items],
  );
  const approvals = useMemo(
    () =>
      items.filter(
        (i) =>
          i.kind === "approval" &&
          i.data.scope === "engage" &&
          i.data.audience === "engage" &&
          i.data.internal !== true,
      ),
    [items],
  );
  const experiments = useMemo(
    () => items.filter((i) => i.kind === "experiment"),
    [items],
  );
  const whatsappConsents = useMemo(
    () => items.filter((i) => i.kind === "whatsapp_consent"),
    [items],
  );
  const manualTasks = useMemo(
    () =>
      items.filter(
        (i) =>
          i.kind === "task" &&
          (i.data.channel === "linkedin" || i.data.channel === "phone"),
      ),
    [items],
  );

  const targetById = useMemo(() => {
    const map: Record<string, PanelProps["campaign"]["targets"][number]> = {};
    for (const t of campaign.targets) map[t.id] = t;
    return map;
  }, [campaign.targets]);

  const approvalById = useMemo(() => {
    const map: Record<string, Item> = {};
    for (const a of approvals) map[a.id] = a;
    return map;
  }, [approvals]);

  const openManualTasks = manualTasks.filter((t) => t.status === "open");
  const activeEnrollments = enrollments.filter((e) => e.status === "active");
  const positiveReplies = inboundMessages.filter((m) =>
    ["positive", "meeting", "referral", "question"].includes(
      strField(m.data, "intent"),
    ),
  );
  const humanReplies = inboundMessages.filter(
    (m) =>
      strField(m.data, "intent") !== "bounce" &&
      strField(m.data, "intent") !== "ooo",
  );

  // ---------------------------------------------------------------------------
  // Tab 1: Inbox state
  // ---------------------------------------------------------------------------
  const [inboxChannelFilter, setInboxChannelFilter] = useState<string>("all");
  const [inboxIntentFilter, setInboxIntentFilter] = useState<string>("all");
  const [replyChannel, setReplyChannel] = useState<"email" | "whatsapp" | "linkedin" | "phone">("email");
  const [replyTargetId, setReplyTargetId] = useState<string>("");
  const [replyFromEmail, setReplyFromEmail] = useState<string>("");
  const [replyFromPhone, setReplyFromPhone] = useState<string>("");
  const [replyFromName, setReplyFromName] = useState<string>("");
  const [replySubject, setReplySubject] = useState<string>("");
  const [replyBody, setReplyBody] = useState<string>("");

  const filteredInbox = useMemo(() => {
    return inboundMessages.filter((m) => {
      if (inboxChannelFilter !== "all" && strField(m.data, "channel") !== inboxChannelFilter) {
        return false;
      }
      if (inboxIntentFilter !== "all" && strField(m.data, "intent") !== inboxIntentFilter) {
        return false;
      }
      return true;
    });
  }, [inboundMessages, inboxChannelFilter, inboxIntentFilter]);

  // ---------------------------------------------------------------------------
  // Tab 2: Drafts & Send state
  // ---------------------------------------------------------------------------
  const firstEligibleTargetId = useMemo(() => {
    const ok = campaign.targets.find(
      (t) =>
        t.review !== "Excluded" &&
        t.permission !== "Declined" &&
        t.permission !== "Withdrawn",
    );
    return ok?.id || campaign.targets[0]?.id || "";
  }, [campaign.targets]);

  const [draftTargetId, setDraftTargetId] = useState<string>(firstEligibleTargetId);
  const [draftContactId, setDraftContactId] = useState<string>("");
  const [draftChannel, setDraftChannel] = useState<"email" | "whatsapp" | "linkedin" | "phone">("email");
  const [draftMessageType, setDraftMessageType] = useState<"outreach" | "introduction">("outreach");
  const [draftExperimentId, setDraftExperimentId] = useState<string>("");
  const [draftTemplateName, setDraftTemplateName] = useState<string>("");
  const [draftUseAi, setDraftUseAi] = useState<boolean>(false);

  const [editingDraftId, setEditingDraftId] = useState<string>("");
  const [editSubject, setEditSubject] = useState<string>("");
  const [editBody, setEditBody] = useState<string>("");
  const [editEmail, setEditEmail] = useState<string>("");
  const [editPhone, setEditPhone] = useState<string>("");
  const [editTemplateName, setEditTemplateName] = useState<string>("");
  const [sendMailboxByMsg, setSendMailboxByMsg] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!draftTargetId || !targetById[draftTargetId]) {
      setDraftTargetId(firstEligibleTargetId);
    }
  }, [draftTargetId, firstEligibleTargetId, targetById]);

  const selectedDraftTarget = draftTargetId ? targetById[draftTargetId] : undefined;
  const targetContacts = useMemo(
    () => contacts.filter((c) => !draftTargetId || c.targetId === draftTargetId),
    [contacts, draftTargetId],
  );

  // ---------------------------------------------------------------------------
  // Tab 3: Sequences & Schedules state
  // ---------------------------------------------------------------------------
  const [seqTitle, setSeqTitle] = useState<string>("");
  const [seqMailboxId, setSeqMailboxId] = useState<string>("");
  const [seqMessageType, setSeqMessageType] = useState<"outreach" | "introduction">("outreach");
  const [seqExperimentId, setSeqExperimentId] = useState<string>("");
  const [seqStopOnReply, setSeqStopOnReply] = useState<boolean>(true);
  const [seqStopOnDomainReply, setSeqStopOnDomainReply] = useState<boolean>(false);
  const [seqTimezone, setSeqTimezone] = useState<string>("UTC");
  const [seqDays, setSeqDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [seqStartHour, setSeqStartHour] = useState<number>(9);
  const [seqEndHour, setSeqEndHour] = useState<number>(18);
  const [seqSteps, setSeqSteps] = useState<StepDraft[]>([
    {
      delayDays: 0,
      channel: "email",
      subject: "",
      body: "",
      templateName: "",
      templateLanguage: "en_US",
      taskOwner: "staff",
    },
  ]);

  const [enrollSeqId, setEnrollSeqId] = useState<string>("");
  const [enrollTargetId, setEnrollTargetId] = useState<string>("");
  const [enrollEmail, setEnrollEmail] = useState<string>("");
  const [enrollPhone, setEnrollPhone] = useState<string>("");

  // ---------------------------------------------------------------------------
  // Tab 4: Manual Tasks (LinkedIn / Phone) state
  // ---------------------------------------------------------------------------
  const [taskTargetId, setTaskTargetId] = useState<string>(firstEligibleTargetId);
  const [taskChannel, setTaskChannel] = useState<"linkedin" | "phone">("linkedin");
  const [taskOwner, setTaskOwner] = useState<"staff" | "client">("staff");
  const [taskTitle, setTaskTitle] = useState<string>("");
  const [taskScript, setTaskScript] = useState<string>("");
  const [taskPhone, setTaskPhone] = useState<string>("");
  const [taskLinkedin, setTaskLinkedin] = useState<string>("");
  const [taskDue, setTaskDue] = useState<string>("");
  const [taskOutcomeDraft, setTaskOutcomeDraft] = useState<
    Record<string, { outcomeType: string; outcome: string }>
  >({});

  // ---------------------------------------------------------------------------
  // Tab 5: Mailboxes, Credentials & WhatsApp Opt-In state
  // ---------------------------------------------------------------------------
  const [mbTitle, setMbTitle] = useState<string>("");
  const [mbProvider, setMbProvider] = useState<"gmail" | "microsoft365" | "whatsapp">("gmail");
  const [mbEmail, setMbEmail] = useState<string>("");
  const [mbFromName, setMbFromName] = useState<string>("");
  const [mbPhone, setMbPhone] = useState<string>("");
  const [mbDailyLimit, setMbDailyLimit] = useState<number>(25);
  const [mbHourlyLimit, setMbHourlyLimit] = useState<number>(8);
  const [mbMinGap, setMbMinGap] = useState<number>(120);
  const [mbWarmup, setMbWarmup] = useState<boolean>(true);
  const [mbTimezone, setMbTimezone] = useState<string>("UTC");
  const [mbStartHour, setMbStartHour] = useState<number>(9);
  const [mbEndHour, setMbEndHour] = useState<number>(18);
  const [mbDeliveryMode, setMbDeliveryMode] = useState<"dry_run" | "live">("dry_run");
  const [mbLiveAuth, setMbLiveAuth] = useState<boolean>(false);
  const [mbSyncEnabled, setMbSyncEnabled] = useState<boolean>(false);

  // Admin vault credential form (write-only, cleared immediately on submit)
  const [credProvider, setCredProvider] = useState<"gmail" | "microsoft365" | "whatsapp">("gmail");
  const [credMailboxId, setCredMailboxId] = useState<string>("");
  const [credTenantId, setCredTenantId] = useState<string>("");
  const [credClientId, setCredClientId] = useState<string>("");
  const [credClientSecret, setCredClientSecret] = useState<string>("");
  const [credRefreshToken, setCredRefreshToken] = useState<string>("");
  const [credSenderEmail, setCredSenderEmail] = useState<string>("");
  const [credWaToken, setCredWaToken] = useState<string>("");
  const [credWaPhoneId, setCredWaPhoneId] = useState<string>("");
  const [credWaBizId, setCredWaBizId] = useState<string>("");
  const [credWaVerifyToken, setCredWaVerifyToken] = useState<string>("");
  const [credWaAppSecret, setCredWaAppSecret] = useState<string>("");

  // WhatsApp opt-in form
  const [waOptPhone, setWaOptPhone] = useState<string>("");
  const [waOptName, setWaOptName] = useState<string>("");
  const [waOptTargetId, setWaOptTargetId] = useState<string>("");
  const [waOptStatus, setWaOptStatus] = useState<"opted_in" | "opted_out">("opted_in");
  const [waOptSource, setWaOptSource] = useState<string>("");
  const [waOptEvidence, setWaOptEvidence] = useState<string>("");

  // ---------------------------------------------------------------------------
  // Tab 6: Suppressions & Experiments state
  // ---------------------------------------------------------------------------
  const [suppScope, setSuppScope] = useState<"global" | "client">("global");
  const [suppKind, setSuppKind] = useState<"email" | "domain" | "phone" | "target">("email");
  const [suppValue, setSuppValue] = useState<string>("");
  const [suppReason, setSuppReason] = useState<
    "unsubscribe" | "bounce" | "complaint" | "withdrawn" | "excluded" | "do_not_contact" | "manual"
  >("do_not_contact");
  const [suppNote, setSuppNote] = useState<string>("");

  const [expTitle, setExpTitle] = useState<string>("");
  const [expMetric, setExpMetric] = useState<string>("positive_reply_rate");
  const [expMinSample, setExpMinSample] = useState<number>(25);
  const [expVarALabel, setExpVarALabel] = useState<string>("Direct technical question");
  const [expVarAGuidance, setExpVarAGuidance] = useState<string>(
    "Lead with a concise question about active revision bottlenecks.",
  );
  const [expVarBLabel, setExpVarBLabel] = useState<string>("Proof-first case study");
  const [expVarBGuidance, setExpVarBGuidance] = useState<string>(
    "Lead with concrete engineering delivery proof before asking for scope.",
  );

  // ===========================================================================
  // Render
  // ===========================================================================

  return (
    <div className="grid gap-4">
      {/* Top KPI & Safety Status Strip */}
      <div className="panel space-y-3">
        <div className="row justify-between">
          <div className="row gap-2">
            <span className="gtm-badge">
              Audience: {campaign.audienceApproved ? "Approved" : "Unapproved"}
            </span>
            <span className="gtm-badge">
              Copy: {campaign.copyApproved ? "Approved" : "Unapproved"}
            </span>
            <span className="gtm-badge subtle">
              Sent: {sentMessages.length}
            </span>
            <span className="gtm-badge subtle">
              Replies: {humanReplies.length} ({positiveReplies.length} positive)
            </span>
            <span className="gtm-badge subtle">
              Active enrollments: {activeEnrollments.length}
            </span>
            <span className="gtm-badge subtle">
              Open manual tasks: {openManualTasks.length}
            </span>
            <span className="gtm-badge subtle">
              Suppressions: {statusData?.suppressions.length ?? "—"}
            </span>
            {statusData?.killSwitchActive && (
              <span className="gtm-badge" style={{ borderColor: "#fecaca", color: "#991b1b", background: "#fef2f2" }}>
                Kill switch active (live send blocked)
              </span>
            )}
          </div>
          <div className="row gap-2">
            <button
              type="button"
              disabled={busy || statusLoading}
              onClick={() => void refreshStatus()}
            >
              {statusLoading ? "Refreshing…" : "Refresh health"}
            </button>
            <button
              type="button"
              onClick={() => go("command")}
            >
              Command analytics
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="row gap-2" role="tablist" aria-label="Engagement views">
          {(
            [
              ["inbox", `Unified Inbox (${inboundMessages.length})`],
              ["drafts", `Drafts & Send (${draftMessages.length})`],
              ["sequences", `Sequences (${sequences.length})`],
              ["tasks", `LinkedIn / Phone (${openManualTasks.length})`],
              ["mailboxes", `Mailboxes & Health (${mailboxes.length})`],
              ["compliance", `Suppressions & A/B (${experiments.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-pressed={tab === key}
              aria-selected={tab === key}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {feedback && (
          <div role="status" className="gtm-notice row justify-between">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback("")}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: UNIFIED INBOX, CLASSIFICATION, FOLLOW-UPS & ACTION ROUTING     */}
      {/* ===================================================================== */}
      {tab === "inbox" && (
        <>
          <div className="panel space-y-3">
            <div className="row justify-between">
              <h3>Unified Inbox & Triage</h3>
              <div className="row gap-2">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void exec(
                      "sync_inbox",
                      { force: true },
                      "Inbound mailbox sync completed.",
                      true,
                    )
                  }
                >
                  Sync authorized mailboxes
                </button>
              </div>
            </div>

            <div className="fields">
              <label>
                Channel filter
                <select
                  value={inboxChannelFilter}
                  onChange={(e) => setInboxChannelFilter(e.target.value)}
                >
                  <option value="all">All channels</option>
                  <option value="email">Email (Gmail / M365)</option>
                  <option value="whatsapp">WhatsApp Business</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="phone">Phone</option>
                </select>
              </label>
              <label>
                Intent filter
                <select
                  value={inboxIntentFilter}
                  onChange={(e) => setInboxIntentFilter(e.target.value)}
                >
                  <option value="all">All intents</option>
                  {INBOUND_INTENTS.map((intent) => (
                    <option key={intent} value={intent}>
                      {intent}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <details>
              <summary>Record inbound reply manually (Email / WhatsApp / LinkedIn / Phone)</summary>
              <form
                className="space-y-3 mt-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await exec(
                    "ingest_reply",
                    {
                      channel: replyChannel,
                      targetId: replyTargetId,
                      fromEmail: replyFromEmail,
                      fromPhone: replyFromPhone,
                      fromName: replyFromName,
                      subject: replySubject,
                      body: replyBody,
                    },
                    "Inbound reply logged, classified, linked to outbound variant, and stop-on-reply applied.",
                    true,
                  );
                  if (res) {
                    setReplySubject("");
                    setReplyBody("");
                  }
                }}
              >
                <div className="fields">
                  <label>
                    Channel
                    <select
                      value={replyChannel}
                      onChange={(e) =>
                        setReplyChannel(
                          e.target.value as "email" | "whatsapp" | "linkedin" | "phone",
                        )
                      }
                    >
                      <option value="email">Email</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="phone">Phone</option>
                    </select>
                  </label>
                  <label>
                    Target account (optional — auto-linked if matched)
                    <select
                      value={replyTargetId}
                      onChange={(e) => setReplyTargetId(e.target.value)}
                    >
                      <option value="">Auto-detect from sender / thread</option>
                      {campaign.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.company} ({t.review})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Sender email
                    <input
                      type="email"
                      value={replyFromEmail}
                      onChange={(e) => setReplyFromEmail(e.target.value)}
                      placeholder="buyer@company.com"
                    />
                  </label>
                  <label>
                    Sender phone (E.164)
                    <input
                      type="text"
                      value={replyFromPhone}
                      onChange={(e) => setReplyFromPhone(e.target.value)}
                      placeholder="+14155550199"
                    />
                  </label>
                  <label>
                    Sender name
                    <input
                      type="text"
                      value={replyFromName}
                      onChange={(e) => setReplyFromName(e.target.value)}
                    />
                  </label>
                  <label>
                    Subject
                    <input
                      type="text"
                      value={replySubject}
                      onChange={(e) => setReplySubject(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Reply body
                  <textarea
                    rows={3}
                    required
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Paste the buyer reply verbatim…"
                  />
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  Log & classify reply
                </button>
              </form>
            </details>
          </div>

          <div className="panel space-y-3">
            <h3>Inbound Messages ({filteredInbox.length})</h3>
            {filteredInbox.length === 0 ? (
              <p className="muted">
                No inbound messages match this filter yet. Sync authorized Gmail/M365 mailboxes, connect the signed WhatsApp webhook, or log a manual reply above.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredInbox.map((msg) => {
                  const intent = strField(msg.data, "intent") || "neutral";
                  const channel = strField(msg.data, "channel") || "email";
                  const variant = strField(msg.data, "variant");
                  const variantLabel = strField(msg.data, "variantLabel");
                  const triageStatus = strField(msg.data, "triageStatus") || "open";
                  const target = msg.targetId ? targetById[msg.targetId] : undefined;
                  const suggested = msg.data.suggestedFollowup as
                    | { subject?: string; body?: string }
                    | undefined;
                  const routedTo = msg.data.routedTo as
                    | { route?: string; itemKind?: string; at?: string }
                    | undefined;

                  return (
                    <div
                      key={msg.id}
                      className="rounded-xl border border-[var(--border)] p-4 space-y-2.5 bg-[var(--bg)]"
                    >
                      <div className="row justify-between">
                        <div className="row gap-2">
                          <strong>{msg.title}</strong>
                          <span className="gtm-badge">{channel}</span>
                          <span className="gtm-badge">{intent}</span>
                          {variant && (
                            <span className="gtm-badge subtle">
                              A/B: {variantLabel || variant}
                            </span>
                          )}
                          {target && (
                            <span className="gtm-badge subtle">{target.company}</span>
                          )}
                          <span className="gtm-badge subtle">{triageStatus}</span>
                        </div>
                        <span className="muted">
                          {strField(msg.data, "email") || strField(msg.data, "phone")} ·{" "}
                          {shortDate(strField(msg.data, "receivedAt") || msg.createdAt)}
                        </span>
                      </div>

                      <p className="whitespace-pre-wrap text-[0.84rem]">
                        {strField(msg.data, "body")}
                      </p>

                      {suggested?.body && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-1">
                          <div className="row justify-between">
                            <span className="text-xs font-semibold text-[var(--accent)]">
                              Suggested follow-up ({strField(msg.data, "suggestedAction") || "draft_reply"})
                            </span>
                            <div className="row gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "suggest_followup",
                                    { messageId: msg.id, useAi: false },
                                    "Refreshed follow-up suggestion from approved knowledge.",
                                  )
                                }
                              >
                                Refresh
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "suggest_followup",
                                      { messageId: msg.id, useAi: true },
                                      "Generated AI follow-up suggestion using approved knowledge.",
                                    )
                                  }
                                >
                                  AI Suggest
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="muted whitespace-pre-wrap">{suggested.body}</p>
                        </div>
                      )}

                      <div className="row justify-between pt-1">
                        <div className="row gap-2">
                          <select
                            aria-label="Override intent"
                            value={intent}
                            disabled={busy}
                            onChange={(e) =>
                              void exec(
                                "classify_message",
                                {
                                  messageId: msg.id,
                                  intentOverride: e.target.value,
                                },
                                `Updated classification to ${e.target.value}.`,
                                true,
                              )
                            }
                            style={{ width: "auto", marginTop: 0 }}
                          >
                            {INBOUND_INTENTS.map((opt) => (
                              <option key={opt} value={opt}>
                                Intent: {opt}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "draft_reply" },
                                "Created reply draft in Drafts & Send.",
                              )
                            }
                          >
                            Draft reply
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "create_meeting" },
                                "Routed to Sales: scheduled meeting item created.",
                              )
                            }
                          >
                            Schedule meeting
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "create_deal" },
                                "Routed to Sales: qualified deal created.",
                              )
                            }
                          >
                            Create deal
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "create_task" },
                                "Created follow-up task.",
                              )
                            }
                          >
                            Follow-up task
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "suppress" },
                                "Added cross-campaign suppression and stopped sequences.",
                                true,
                              )
                            }
                          >
                            Suppress
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "route_inbox_action",
                                { messageId: msg.id, route: "archive" },
                                "Marked inbox thread resolved.",
                              )
                            }
                          >
                            Resolve
                          </button>
                        </div>
                        {routedTo?.route && (
                          <span className="muted">
                            Routed: {routedTo.route} ({shortDate(routedTo.at || "")})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: DRAFTS, APPROVALS & AUTHORIZED SENDING                         */}
      {/* ===================================================================== */}
      {tab === "drafts" && (
        <>
          <div className="panel space-y-3">
            <h3>Generate Outreach or Agreed Introduction Draft</h3>
            <p className="muted">
              Outreach requires approved campaign audience & copy; Agreed Introductions additionally require a qualified target with confirmed project, buyer permission &ldquo;Agreed&rdquo;, and evidence for both. Unresolved placeholders like [device] are strictly rejected.
            </p>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                await exec(
                  "draft",
                  {
                    targetId: draftTargetId,
                    contactId: draftContactId || undefined,
                    channel: draftChannel,
                    messageType: draftMessageType,
                    experimentId: draftExperimentId || undefined,
                    templateName: draftTemplateName || undefined,
                    useAi: isAdmin ? draftUseAi : false,
                  },
                  "Draft generated with placeholder validation and A/B variant assignment.",
                );
              }}
            >
              <div className="fields">
                <label>
                  Target account
                  <select
                    required
                    value={draftTargetId}
                    onChange={(e) => {
                      setDraftTargetId(e.target.value);
                      setDraftContactId("");
                    }}
                  >
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company} · {t.review}
                        {isTargetQualifiedForIntro(t) ? " · Qualified for Intro" : ""}
                        {t.permission === "Declined" || t.permission === "Withdrawn"
                          ? ` · ${t.permission}`
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Contact (optional)
                  <select
                    value={draftContactId}
                    onChange={(e) => setDraftContactId(e.target.value)}
                  >
                    <option value="">Auto-match target contact</option>
                    {targetContacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({strField(c.data, "email") || strField(c.data, "phone") || "no address"})
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Message type
                  <select
                    value={draftMessageType}
                    onChange={(e) =>
                      setDraftMessageType(e.target.value as "outreach" | "introduction")
                    }
                  >
                    <option value="outreach">Outreach (prospecting / follow-up)</option>
                    <option value="introduction">
                      Agreed Introduction (qualified targets only)
                    </option>
                  </select>
                </label>

                <label>
                  Channel
                  <select
                    value={draftChannel}
                    onChange={(e) =>
                      setDraftChannel(
                        e.target.value as "email" | "whatsapp" | "linkedin" | "phone",
                      )
                    }
                  >
                    <option value="email">Email (Gmail / M365)</option>
                    <option value="whatsapp">WhatsApp Business (opt-in only)</option>
                    <option value="linkedin">LinkedIn (manual draft)</option>
                    <option value="phone">Phone (manual script)</option>
                  </select>
                </label>

                <label>
                  A/B Experiment (optional)
                  <select
                    value={draftExperimentId}
                    onChange={(e) => setDraftExperimentId(e.target.value)}
                  >
                    <option value="">Auto-use active experiment</option>
                    {experiments.map((exp) => (
                      <option key={exp.id} value={exp.id}>
                        {exp.title} ({exp.status})
                      </option>
                    ))}
                  </select>
                </label>

                {draftChannel === "whatsapp" && (
                  <label>
                    Approved WhatsApp template name
                    <input
                      type="text"
                      value={draftTemplateName}
                      onChange={(e) => setDraftTemplateName(e.target.value)}
                      placeholder="e.g. marvoz_intro_v1"
                    />
                  </label>
                )}
              </div>

              {selectedDraftTarget &&
                draftMessageType === "introduction" &&
                !isTargetQualifiedForIntro(selectedDraftTarget) && (
                  <div className="gtm-alert">
                    {selectedDraftTarget.company} is not yet qualified for an agreed introduction (requires confirmed project, buyer permission &ldquo;Agreed&rdquo;, and evidence for both).
                  </div>
                )}

              <div className="row justify-between">
                {isAdmin ? (
                  <label className="row gap-2">
                    <input
                      type="checkbox"
                      checked={draftUseAi}
                      onChange={(e) => setDraftUseAi(e.target.checked)}
                    />
                    Use Gemini AI with approved knowledge (admin-authorized paid call)
                  </label>
                ) : (
                  <span className="muted">
                    Uses approved campaign template & verified knowledge (zero AI spend).
                  </span>
                )}
                <button
                  type="submit"
                  className="primary"
                  disabled={busy || !draftTargetId}
                >
                  Generate draft
                </button>
              </div>
            </form>
          </div>

          <div className="panel space-y-3">
            <h3>Draft Queue ({draftMessages.length})</h3>
            {draftMessages.length === 0 ? (
              <p className="muted">No drafts waiting for review or send.</p>
            ) : (
              <div className="space-y-3">
                {draftMessages.map((msg) => {
                  const channel = strField(msg.data, "channel") || "email";
                  const messageType = strField(msg.data, "messageType") || "outreach";
                  const subject = strField(msg.data, "subject");
                  const body = strField(msg.data, "body");
                  const hasPlaceholder =
                    PLACEHOLDER_RE.test(subject) || PLACEHOLDER_RE.test(body);
                  const approvalId = strField(msg.data, "approvalId");
                  const linkedApproval = approvalId ? approvalById[approvalId] : undefined;
                  const approvalState =
                    strField(msg.data, "approvalStatus") === "stale"
                      ? "stale"
                      : linkedApproval?.status || strField(msg.data, "approvalStatus") || "unrequested";
                  const matchingMailboxes = mailboxes.filter((mb) =>
                    channel === "whatsapp"
                      ? mb.data.provider === "whatsapp"
                      : mb.data.provider === "gmail" || mb.data.provider === "microsoft365",
                  );
                  const selectedMbId =
                    sendMailboxByMsg[msg.id] || matchingMailboxes[0]?.id || "";
                  const isEditing = editingDraftId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className="rounded-xl border border-[var(--border)] p-4 space-y-2.5 bg-[var(--bg)]"
                    >
                      <div className="row justify-between">
                        <div className="row gap-2">
                          <strong>{msg.title}</strong>
                          <span className="gtm-badge">
                            {messageType === "introduction" ? "Agreed Intro" : "Outreach"}
                          </span>
                          <span className="gtm-badge subtle">{channel}</span>
                          <span className="gtm-badge subtle">
                            Approval: {approvalState}
                          </span>
                          {strField(msg.data, "variant") && (
                            <span className="gtm-badge subtle">
                              Variant: {strField(msg.data, "variantLabel") || strField(msg.data, "variant")}
                            </span>
                          )}
                          {hasPlaceholder && (
                            <span
                              className="gtm-badge"
                              style={{ borderColor: "#fecaca", color: "#991b1b", background: "#fef2f2" }}
                            >
                              Unresolved placeholders
                            </span>
                          )}
                        </div>
                        <span className="muted">
                          To: {strField(msg.data, "email") || strField(msg.data, "phone") || "Missing recipient"}
                        </span>
                      </div>

                      {isEditing ? (
                        <form
                          className="space-y-2.5"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const res = await exec(
                              "update_draft",
                              {
                                messageId: msg.id,
                                subject: editSubject,
                                body: editBody,
                                email: editEmail,
                                phone: editPhone,
                                templateName: editTemplateName,
                              },
                              "Draft saved. Any copy change invalidates prior approval.",
                            );
                            if (res) setEditingDraftId("");
                          }}
                        >
                          <div className="fields">
                            <label>
                              Subject
                              <input
                                type="text"
                                value={editSubject}
                                onChange={(e) => setEditSubject(e.target.value)}
                              />
                            </label>
                            <label>
                              Recipient email
                              <input
                                type="email"
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                              />
                            </label>
                            <label>
                              Recipient phone (E.164)
                              <input
                                type="text"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                              />
                            </label>
                            {channel === "whatsapp" && (
                              <label>
                                WhatsApp template name
                                <input
                                  type="text"
                                  value={editTemplateName}
                                  onChange={(e) => setEditTemplateName(e.target.value)}
                                />
                              </label>
                            )}
                          </div>
                          <label>
                            Message body
                            <textarea
                              rows={5}
                              required
                              value={editBody}
                              onChange={(e) => setEditBody(e.target.value)}
                            />
                          </label>
                          <div className="row gap-2">
                            <button type="submit" className="primary" disabled={busy}>
                              Save changes
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDraftId("")}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          {subject && (
                            <p className="text-xs font-semibold">Subject: {subject}</p>
                          )}
                          <p className="whitespace-pre-wrap text-[0.84rem]">{body}</p>
                        </>
                      )}

                      <div className="row justify-between pt-1">
                        <div className="row gap-2">
                          {!isEditing && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setEditingDraftId(msg.id);
                                setEditSubject(subject);
                                setEditBody(body);
                                setEditEmail(strField(msg.data, "email"));
                                setEditPhone(strField(msg.data, "phone"));
                                setEditTemplateName(strField(msg.data, "templateName"));
                              }}
                            >
                              Edit copy
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busy || hasPlaceholder}
                            onClick={() =>
                              void exec(
                                "request_approval",
                                { messageId: msg.id },
                                "Approval request created and bound to current copy hash.",
                              )
                            }
                          >
                            Request approval
                          </button>

                          {linkedApproval && linkedApproval.status === "pending" && (
                            <>
                              <button
                                type="button"
                                disabled={busy || approvalState === "stale"}
                                onClick={() =>
                                  void exec(
                                    "decide_approval",
                                    { approvalId: linkedApproval.id, decision: "approved" },
                                    "Draft approval confirmed.",
                                  )
                                }
                              >
                                Approve copy
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "decide_approval",
                                    {
                                      approvalId: linkedApproval.id,
                                      decision: "rejected",
                                      reason: "Rejected in engage review",
                                    },
                                    "Draft approval rejected.",
                                  )
                                }
                              >
                                Reject
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "delete_draft",
                                { messageId: msg.id },
                                "Draft removed.",
                              )
                            }
                          >
                            Delete
                          </button>
                        </div>

                        {(channel === "email" || channel === "whatsapp") && (
                          <div className="row gap-2">
                            <select
                              aria-label="Sending mailbox"
                              value={selectedMbId}
                              onChange={(e) =>
                                setSendMailboxByMsg((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.value,
                                }))
                              }
                              style={{ width: "auto", marginTop: 0 }}
                            >
                              {matchingMailboxes.length === 0 ? (
                                <option value="">No matching mailbox</option>
                              ) : (
                                matchingMailboxes.map((mb) => (
                                  <option key={mb.id} value={mb.id}>
                                    {mb.title} ({strField(mb.data, "deliveryMode") || "dry_run"})
                                  </option>
                                ))
                              )}
                            </select>
                            <button
                              type="button"
                              className="primary"
                              disabled={
                                busy ||
                                !selectedMbId ||
                                approvalState !== "approved" ||
                                hasPlaceholder
                              }
                              onClick={() =>
                                void exec(
                                  "send_message",
                                  {
                                    messageId: msg.id,
                                    mailboxId: selectedMbId,
                                    enforceSchedule: true,
                                  },
                                  "Authorized message dispatched via provider.",
                                  true,
                                )
                              }
                            >
                              Send authorized
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="panel space-y-3">
            <h3>Sent Messages Log ({sentMessages.length})</h3>
            {sentMessages.length === 0 ? (
              <p className="muted">No outbound messages have been sent for this client yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Sent at</th>
                      <th>Type</th>
                      <th>Channel</th>
                      <th>Recipient</th>
                      <th>Subject / Title</th>
                      <th>A/B Variant</th>
                      <th>Delivery</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sentMessages.slice(0, 40).map((m) => (
                      <tr key={m.id}>
                        <td>{shortDate(strField(m.data, "sentAt") || m.updatedAt)}</td>
                        <td>
                          {strField(m.data, "messageType") === "introduction"
                            ? "Agreed Intro"
                            : "Outreach"}
                        </td>
                        <td>{strField(m.data, "channel")}</td>
                        <td>{strField(m.data, "email") || strField(m.data, "phone") || "—"}</td>
                        <td>{strField(m.data, "subject") || m.title}</td>
                        <td>{strField(m.data, "variantLabel") || strField(m.data, "variant") || "—"}</td>
                        <td>{strField(m.data, "deliveryStatus") || "sent"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: SEQUENCES, SCHEDULES & ENROLLMENTS                             */}
      {/* ===================================================================== */}
      {tab === "sequences" && (
        <>
          <div className="panel space-y-3">
            <h3>Build Approved Multi-Channel Sequence</h3>
            <p className="muted">
              Sequences support Email, opt-in WhatsApp, LinkedIn manual tasks, and Phone manual tasks. Editing steps invalidates prior approval; automated execution requires fresh copy-hash approval AND explicit admin authorization.
            </p>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await exec(
                  "save_sequence",
                  {
                    title: seqTitle,
                    mailboxId: seqMailboxId,
                    messageType: seqMessageType,
                    experimentId: seqExperimentId,
                    stopOnReply: seqStopOnReply,
                    stopOnDomainReply: seqStopOnDomainReply,
                    schedule: {
                      timezone: seqTimezone,
                      days: seqDays,
                      startHour: seqStartHour,
                      endHour: seqEndHour,
                      blackoutDates: [],
                    },
                    steps: seqSteps,
                  },
                  "Sequence saved as draft. Request approval before admin activation.",
                );
                if (res) setSeqTitle("");
              }}
            >
              <div className="fields">
                <label>
                  Sequence name
                  <input
                    type="text"
                    required
                    value={seqTitle}
                    onChange={(e) => setSeqTitle(e.target.value)}
                    placeholder="e.g. US Industrial Sensor Engineering Outreach"
                  />
                </label>
                <label>
                  Message type
                  <select
                    value={seqMessageType}
                    onChange={(e) =>
                      setSeqMessageType(e.target.value as "outreach" | "introduction")
                    }
                  >
                    <option value="outreach">Outreach</option>
                    <option value="introduction">Agreed Introduction (qualified only)</option>
                  </select>
                </label>
                <label>
                  Sending mailbox
                  <select
                    value={seqMailboxId}
                    onChange={(e) => setSeqMailboxId(e.target.value)}
                  >
                    <option value="">Manual-only / select mailbox</option>
                    {mailboxes.map((mb) => (
                      <option key={mb.id} value={mb.id}>
                        {mb.title} ({strField(mb.data, "provider")})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  A/B Experiment (optional)
                  <select
                    value={seqExperimentId}
                    onChange={(e) => setSeqExperimentId(e.target.value)}
                  >
                    <option value="">Auto-assign active experiment</option>
                    {experiments.map((exp) => (
                      <option key={exp.id} value={exp.id}>
                        {exp.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Schedule timezone (IANA)
                  <input
                    type="text"
                    value={seqTimezone}
                    onChange={(e) => setSeqTimezone(e.target.value)}
                    placeholder="UTC or America/New_York"
                  />
                </label>
                <label>
                  Start hour (0–23)
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={seqStartHour}
                    onChange={(e) => setSeqStartHour(Number(e.target.value))}
                  />
                </label>
                <label>
                  End hour (1–24)
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={seqEndHour}
                    onChange={(e) => setSeqEndHour(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="row gap-3">
                <span className="text-xs font-semibold">Sending days:</span>
                {WEEKDAYS.map((d) => {
                  const checked = seqDays.includes(d.idx);
                  return (
                    <label key={d.idx} className="row gap-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSeqDays((prev) =>
                            checked
                              ? prev.length > 1
                                ? prev.filter((x) => x !== d.idx)
                                : prev
                              : [...prev, d.idx],
                          )
                        }
                      />
                      {d.label}
                    </label>
                  );
                })}
                <label className="row gap-1 ml-2">
                  <input
                    type="checkbox"
                    checked={seqStopOnReply}
                    onChange={(e) => setSeqStopOnReply(e.target.checked)}
                  />
                  Stop on reply
                </label>
                <label className="row gap-1">
                  <input
                    type="checkbox"
                    checked={seqStopOnDomainReply}
                    onChange={(e) => setSeqStopOnDomainReply(e.target.checked)}
                  />
                  Stop entire domain on reply
                </label>
              </div>

              <div className="space-y-3">
                {seqSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2"
                  >
                    <div className="row justify-between">
                      <strong>Step {idx + 1}</strong>
                      {seqSteps.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSeqSteps((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove step
                        </button>
                      )}
                    </div>
                    <div className="fields">
                      <label>
                        Delay days
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={step.delayDays}
                          onChange={(e) =>
                            setSeqSteps((prev) =>
                              prev.map((s, i) =>
                                i === idx
                                  ? { ...s, delayDays: Number(e.target.value) }
                                  : s,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        Channel
                        <select
                          value={step.channel}
                          onChange={(e) =>
                            setSeqSteps((prev) =>
                              prev.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      channel: e.target.value as StepDraft["channel"],
                                    }
                                  : s,
                              ),
                            )
                          }
                        >
                          <option value="email">Email</option>
                          <option value="whatsapp">WhatsApp (opt-in)</option>
                          <option value="linkedin">LinkedIn (manual task)</option>
                          <option value="phone">Phone (manual task)</option>
                        </select>
                      </label>
                      {step.channel === "email" && (
                        <label>
                          Email subject
                          <input
                            type="text"
                            required
                            value={step.subject}
                            onChange={(e) =>
                              setSeqSteps((prev) =>
                                prev.map((s, i) =>
                                  i === idx ? { ...s, subject: e.target.value } : s,
                                ),
                              )
                            }
                          />
                        </label>
                      )}
                      {step.channel === "whatsapp" && (
                        <label>
                          Approved template name
                          <input
                            type="text"
                            value={step.templateName}
                            onChange={(e) =>
                              setSeqSteps((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, templateName: e.target.value }
                                    : s,
                                ),
                              )
                            }
                          />
                        </label>
                      )}
                      {(step.channel === "linkedin" || step.channel === "phone") && (
                        <label>
                          Task owner
                          <select
                            value={step.taskOwner}
                            onChange={(e) =>
                              setSeqSteps((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? {
                                        ...s,
                                        taskOwner: e.target.value as "staff" | "client",
                                      }
                                    : s,
                                ),
                              )
                            }
                          >
                            <option value="staff">Marvoz staff</option>
                            {service.mode === "assisted" && (
                              <option value="client">Client (Assisted mode)</option>
                            )}
                          </select>
                        </label>
                      )}
                    </div>
                    <label>
                      Step copy / script (no unresolved placeholders)
                      <textarea
                        rows={3}
                        required
                        value={step.body}
                        onChange={(e) =>
                          setSeqSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, body: e.target.value } : s,
                            ),
                          )
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>

              <div className="row justify-between">
                <button
                  type="button"
                  disabled={seqSteps.length >= 10}
                  onClick={() =>
                    setSeqSteps((prev) => [
                      ...prev,
                      {
                        delayDays: 3,
                        channel: "email",
                        subject: "",
                        body: "",
                        templateName: "",
                        templateLanguage: "en_US",
                        taskOwner: "staff",
                      },
                    ])
                  }
                >
                  Add step
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  Save sequence
                </button>
              </div>
            </form>
          </div>

          <div className="panel space-y-3">
            <h3>Sequences ({sequences.length})</h3>
            {sequences.length === 0 ? (
              <p className="muted">No sequences configured yet.</p>
            ) : (
              <div className="space-y-3">
                {sequences.map((seq) => {
                  const steps = Array.isArray(seq.data.steps)
                    ? (seq.data.steps as StepDraft[])
                    : [];
                  const approvalId = strField(seq.data, "approvalId");
                  const linkedApproval = approvalId ? approvalById[approvalId] : undefined;
                  const adminAuth = seq.data.adminAuthorized === true;
                  return (
                    <div
                      key={seq.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2"
                    >
                      <div className="row justify-between">
                        <div className="row gap-2">
                          <strong>{seq.title}</strong>
                          <span className="gtm-badge">{seq.status}</span>
                          <span className="gtm-badge subtle">
                            {steps.length} step{steps.length === 1 ? "" : "s"}
                          </span>
                          <span className="gtm-badge subtle">
                            Approval: {linkedApproval?.status || "none"}
                          </span>
                          <span className="gtm-badge subtle">
                            Admin authorized: {adminAuth ? "Yes" : "No"}
                          </span>
                        </div>
                        <div className="row gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "request_approval",
                                { sequenceId: seq.id },
                                "Sequence approval requested.",
                              )
                            }
                          >
                            Request approval
                          </button>
                          {linkedApproval?.status === "pending" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "decide_approval",
                                  { approvalId: linkedApproval.id, decision: "approved" },
                                  "Sequence copy approved.",
                                )
                              }
                            >
                              Approve sequence
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy || linkedApproval?.status !== "approved"}
                              onClick={() =>
                                void exec(
                                  "authorize_sequence",
                                  { sequenceId: seq.id },
                                  "Sequence authorized and activated for scheduled execution.",
                                )
                              }
                            >
                              Authorize & activate
                            </button>
                          )}
                          {seq.status === "active" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "pause_sequence",
                                  { sequenceId: seq.id },
                                  "Sequence paused.",
                                )
                              }
                            >
                              Pause
                            </button>
                          )}
                        </div>
                      </div>
                      {strField(seq.data, "pausedReason") && (
                        <p className="muted">{strField(seq.data, "pausedReason")}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="panel space-y-3">
            <h3>Enroll Target & Manage Enrollments ({enrollments.length})</h3>
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault();
                await exec(
                  "enroll_sequence",
                  {
                    sequenceId: enrollSeqId || sequences[0]?.id || "",
                    targetId: enrollTargetId || firstEligibleTargetId,
                    email: enrollEmail || undefined,
                    phone: enrollPhone || undefined,
                  },
                  "Target enrolled with A/B variant assignment and schedule window.",
                );
              }}
            >
              <label>
                Sequence
                <select
                  required
                  value={enrollSeqId || sequences[0]?.id || ""}
                  onChange={(e) => setEnrollSeqId(e.target.value)}
                >
                  <option value="">Select sequence</option>
                  {sequences.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.status})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Target
                <select
                  required
                  value={enrollTargetId || firstEligibleTargetId}
                  onChange={(e) => setEnrollTargetId(e.target.value)}
                >
                  {campaign.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company} ({t.review})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Recipient email
                <input
                  type="email"
                  value={enrollEmail}
                  onChange={(e) => setEnrollEmail(e.target.value)}
                  placeholder="buyer@company.com"
                />
              </label>
              <label>
                Recipient phone (for WhatsApp/Phone)
                <input
                  type="text"
                  value={enrollPhone}
                  onChange={(e) => setEnrollPhone(e.target.value)}
                  placeholder="+14155550199"
                />
              </label>
              <div className="row items-end">
                <button
                  type="submit"
                  className="primary"
                  disabled={busy || sequences.length === 0}
                >
                  Enroll target
                </button>
              </div>
            </form>

            {enrollments.length > 0 && (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Enrollment</th>
                      <th>Status</th>
                      <th>Step</th>
                      <th>Recipient</th>
                      <th>Variant</th>
                      <th>Next due</th>
                      <th>Stop reason</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrollments.map((enr) => (
                      <tr key={enr.id}>
                        <td>{enr.title}</td>
                        <td>{enr.status}</td>
                        <td>
                          {Number(enr.data.nextStepIndex || 0)} /{" "}
                          {Number(enr.data.totalSteps || 0)}
                        </td>
                        <td>
                          {strField(enr.data, "email") ||
                            strField(enr.data, "phone") ||
                            "—"}
                        </td>
                        <td>
                          {strField(enr.data, "variantLabel") ||
                            strField(enr.data, "variant") ||
                            "—"}
                        </td>
                        <td>{shortDate(enr.due)}</td>
                        <td>{strField(enr.data, "stopReason") || "—"}</td>
                        <td>
                          {enr.status === "active" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void exec(
                                  "stop_enrollment",
                                  { enrollmentId: enr.id },
                                  "Enrollment stopped.",
                                )
                              }
                            >
                              Stop
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: LINKEDIN & PHONE MANUAL TASKS                                  */}
      {/* ===================================================================== */}
      {tab === "tasks" && (
        <>
          <div className="panel space-y-3">
            <h3>Create LinkedIn / Phone Manual Outreach Task</h3>
            <p className="muted">
              LinkedIn and phone outreach run as explicit human-executed tasks (never automated scraping or unsolicited auto-dialing).
              {service.mode === "managed"
                ? " Managed mode restricts ownership to Marvoz staff."
                : " Assisted mode allows assigning explicit tasks to staff or client."}
            </p>
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await exec(
                  "create_manual_task",
                  {
                    targetId: taskTargetId,
                    channel: taskChannel,
                    owner: service.mode === "assisted" ? taskOwner : "staff",
                    title: taskTitle,
                    script: taskScript,
                    phone: taskPhone,
                    linkedin: taskLinkedin,
                    due: taskDue,
                  },
                  "Manual outreach task created.",
                );
                if (res) {
                  setTaskTitle("");
                  setTaskScript("");
                }
              }}
            >
              <div className="fields">
                <label>
                  Target
                  <select
                    required
                    value={taskTargetId}
                    onChange={(e) => setTaskTargetId(e.target.value)}
                  >
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company} ({t.review})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Channel
                  <select
                    value={taskChannel}
                    onChange={(e) =>
                      setTaskChannel(e.target.value as "linkedin" | "phone")
                    }
                  >
                    <option value="linkedin">LinkedIn DM / Connect</option>
                    <option value="phone">Phone call</option>
                  </select>
                </label>
                <label>
                  Owner
                  <select
                    value={service.mode === "assisted" ? taskOwner : "staff"}
                    disabled={service.mode !== "assisted"}
                    onChange={(e) =>
                      setTaskOwner(e.target.value as "staff" | "client")
                    }
                  >
                    <option value="staff">Marvoz staff</option>
                    {service.mode === "assisted" && (
                      <option value="client">Client (Assisted)</option>
                    )}
                  </select>
                </label>
                <label>
                  Task title
                  <input
                    type="text"
                    required
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="e.g. Call manufacturing test lead at Monnit"
                  />
                </label>
                <label>
                  Phone (optional)
                  <input
                    type="text"
                    value={taskPhone}
                    onChange={(e) => setTaskPhone(e.target.value)}
                    placeholder="+1..."
                  />
                </label>
                <label>
                  LinkedIn URL (optional)
                  <input
                    type="url"
                    value={taskLinkedin}
                    onChange={(e) => setTaskLinkedin(e.target.value)}
                    placeholder="https://www.linkedin.com/in/..."
                  />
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
                Call / DM script (no unresolved placeholders)
                <textarea
                  rows={3}
                  required
                  value={taskScript}
                  onChange={(e) => setTaskScript(e.target.value)}
                  placeholder="Write concrete talking points or DM copy…"
                />
              </label>
              <button type="submit" className="primary" disabled={busy}>
                Create manual task
              </button>
            </form>
          </div>

          <div className="panel space-y-3">
            <h3>Manual Outreach Tasks ({manualTasks.length})</h3>
            {manualTasks.length === 0 ? (
              <p className="muted">No LinkedIn or phone tasks yet.</p>
            ) : (
              <div className="space-y-3">
                {manualTasks.map((t) => {
                  const draftOutcome = taskOutcomeDraft[t.id] || {
                    outcomeType: "connected",
                    outcome: "",
                  };
                  return (
                    <div
                      key={t.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2"
                    >
                      <div className="row justify-between">
                        <div className="row gap-2">
                          <strong>{t.title}</strong>
                          <span className="gtm-badge">{strField(t.data, "channel")}</span>
                          <span className="gtm-badge subtle">
                            Owner: {strField(t.data, "owner") || "staff"}
                          </span>
                          <span className="gtm-badge subtle">{t.status}</span>
                        </div>
                        <span className="muted">Due: {t.due || "—"}</span>
                      </div>
                      <p className="whitespace-pre-wrap text-[0.84rem]">
                        {strField(t.data, "script") || strField(t.data, "note")}
                      </p>
                      {t.status === "open" ? (
                        <div className="row gap-2">
                          <select
                            aria-label="Outcome type"
                            value={draftOutcome.outcomeType}
                            onChange={(e) =>
                              setTaskOutcomeDraft((prev) => ({
                                ...prev,
                                [t.id]: {
                                  ...draftOutcome,
                                  outcomeType: e.target.value,
                                },
                              }))
                            }
                            style={{ width: "auto", marginTop: 0 }}
                          >
                            <option value="connected">Connected</option>
                            <option value="voicemail">Voicemail</option>
                            <option value="replied_positive">Replied positive</option>
                            <option value="replied_objection">Replied objection</option>
                            <option value="meeting_booked">Meeting booked</option>
                            <option value="no_answer">No answer</option>
                            <option value="wrong_number">Wrong number</option>
                            <option value="opted_out">Opted out (auto-suppress)</option>
                          </select>
                          <input
                            type="text"
                            placeholder="Record outcome details…"
                            value={draftOutcome.outcome}
                            onChange={(e) =>
                              setTaskOutcomeDraft((prev) => ({
                                ...prev,
                                [t.id]: { ...draftOutcome, outcome: e.target.value },
                              }))
                            }
                            style={{ flex: 1, minWidth: 220, marginTop: 0 }}
                          />
                          <button
                            type="button"
                            className="primary"
                            disabled={busy || !draftOutcome.outcome.trim()}
                            onClick={() =>
                              void exec(
                                "complete_manual_task",
                                {
                                  taskId: t.id,
                                  outcomeType: draftOutcome.outcomeType,
                                  outcome: draftOutcome.outcome.trim(),
                                },
                                "Manual task completed and outcome recorded.",
                                true,
                              )
                            }
                          >
                            Complete task
                          </button>
                        </div>
                      ) : (
                        <p className="muted">
                          Outcome ({strField(t.data, "outcomeType")}):{" "}
                          {strField(t.data, "outcome")}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: MAILBOXES, CREDENTIALS, DELIVERY HEALTH & WHATSAPP OPT-IN      */}
      {/* ===================================================================== */}
      {tab === "mailboxes" && (
        <>
          <div className="panel space-y-3">
            <h3>Delivery Health & Per-Mailbox Limits</h3>
            {!statusData || statusData.mailboxes.length === 0 ? (
              <p className="muted">
                No mailboxes configured yet. Admins can add Gmail, Microsoft 365, or WhatsApp Business accounts below.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Mailbox</th>
                      <th>Provider</th>
                      <th>Health</th>
                      <th>Mode / Auth</th>
                      <th>Credentials</th>
                      <th>Today / Limit</th>
                      <th>Hour / Limit</th>
                      <th>Bounce %</th>
                      <th>Reply %</th>
                      <th>Schedule</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statusData.mailboxes.map((mb) => (
                      <tr key={mb.mailboxId}>
                        <td>
                          <strong>{mb.title}</strong>
                          <div className="muted">{mb.address}</div>
                          {mb.pausedReason && (
                            <div className="muted" style={{ color: "#991b1b" }}>
                              {mb.pausedReason}
                            </div>
                          )}
                          {mb.lastSyncError && (
                            <div className="muted" style={{ color: "#991b1b" }}>
                              Sync error: {mb.lastSyncError}
                            </div>
                          )}
                        </td>
                        <td>{mb.provider}</td>
                        <td>
                          <span className="gtm-badge">{mb.healthStatus}</span>
                        </td>
                        <td>
                          {mb.deliveryMode} ·{" "}
                          {mb.liveSendingAuthorized ? "send:yes" : "send:no"} ·{" "}
                          {mb.inboundSyncEnabled ? "sync:yes" : "sync:no"}
                        </td>
                        <td>
                          {mb.credentialConfigured
                            ? `OK (${mb.credentialSource})`
                            : `Missing (${mb.credentialSource})`}
                        </td>
                        <td>
                          {mb.usage.sentTodayUtc} / {mb.effectiveDailyLimit} (cap{" "}
                          {mb.dailyLimit})
                        </td>
                        <td>
                          {mb.usage.sentLastHour} / {mb.hourlyLimit}
                        </td>
                        <td>{mb.bounceRatePct}%</td>
                        <td>{mb.replyRatePct}%</td>
                        <td>{mb.withinScheduleNow ? "In window" : "Outside"}</td>
                        <td>
                          <div className="row gap-1">
                            {mb.status === "active" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "pause_mailbox",
                                    { mailboxId: mb.mailboxId },
                                    "Mailbox paused.",
                                    true,
                                  )
                                }
                              >
                                Pause
                              </button>
                            ) : (
                              isAdmin && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void exec(
                                      "resume_mailbox",
                                      { mailboxId: mb.mailboxId },
                                      "Mailbox resumed.",
                                      true,
                                    )
                                  }
                                >
                                  Resume
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {isAdmin ? (
            <>
              <div className="panel space-y-3">
                <h3>Configure Mailbox & Sending Authorization (Admin Only)</h3>
                <p className="muted">
                  Mailboxes default to dry-run and fail closed. Enabling live sending requires valid per-client encrypted vault credentials or UTF-8 hex environment credentials first.
                </p>
                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await exec(
                      "save_mailbox",
                      {
                        title: mbTitle,
                        provider: mbProvider,
                        email: mbProvider === "whatsapp" ? "" : mbEmail,
                        fromName: mbFromName,
                        phoneNumber: mbProvider === "whatsapp" ? mbPhone : "",
                        dailyLimit: mbDailyLimit,
                        hourlyLimit: mbHourlyLimit,
                        minGapSeconds: mbMinGap,
                        warmupEnabled: mbWarmup,
                        schedule: {
                          timezone: mbTimezone,
                          days: [1, 2, 3, 4, 5],
                          startHour: mbStartHour,
                          endHour: mbEndHour,
                          blackoutDates: [],
                        },
                        deliveryMode: mbDeliveryMode,
                        liveSendingAuthorized: mbLiveAuth,
                        inboundSyncEnabled: mbSyncEnabled,
                      },
                      "Mailbox saved with admin authorization state.",
                      true,
                    );
                    if (res) setMbTitle("");
                  }}
                >
                  <div className="fields">
                    <label>
                      Mailbox label
                      <input
                        type="text"
                        required
                        value={mbTitle}
                        onChange={(e) => setMbTitle(e.target.value)}
                        placeholder="e.g. CAPUF Primary Gmail"
                      />
                    </label>
                    <label>
                      Provider
                      <select
                        value={mbProvider}
                        onChange={(e) =>
                          setMbProvider(
                            e.target.value as "gmail" | "microsoft365" | "whatsapp",
                          )
                        }
                      >
                        <option value="gmail">Gmail (OAuth2)</option>
                        <option value="microsoft365">Microsoft 365 (Graph)</option>
                        <option value="whatsapp">WhatsApp Business Cloud</option>
                      </select>
                    </label>
                    {mbProvider !== "whatsapp" ? (
                      <>
                        <label>
                          Sender email
                          <input
                            type="email"
                            required
                            value={mbEmail}
                            onChange={(e) => setMbEmail(e.target.value)}
                            placeholder="outreach@client.com"
                          />
                        </label>
                        <label>
                          From name
                          <input
                            type="text"
                            value={mbFromName}
                            onChange={(e) => setMbFromName(e.target.value)}
                          />
                        </label>
                      </>
                    ) : (
                      <label>
                        WhatsApp Business phone (E.164)
                        <input
                          type="text"
                          required
                          value={mbPhone}
                          onChange={(e) => setMbPhone(e.target.value)}
                          placeholder="+919876543210"
                        />
                      </label>
                    )}
                    <label>
                      Daily limit (1–200)
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={mbDailyLimit}
                        onChange={(e) => setMbDailyLimit(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Hourly limit (1–50)
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={mbHourlyLimit}
                        onChange={(e) => setMbHourlyLimit(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Min gap seconds (15–3600)
                      <input
                        type="number"
                        min={15}
                        max={3600}
                        value={mbMinGap}
                        onChange={(e) => setMbMinGap(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Schedule timezone
                      <input
                        type="text"
                        value={mbTimezone}
                        onChange={(e) => setMbTimezone(e.target.value)}
                      />
                    </label>
                    <label>
                      Start hour
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={mbStartHour}
                        onChange={(e) => setMbStartHour(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      End hour
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={mbEndHour}
                        onChange={(e) => setMbEndHour(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Delivery mode
                      <select
                        value={mbDeliveryMode}
                        onChange={(e) =>
                          setMbDeliveryMode(e.target.value as "dry_run" | "live")
                        }
                      >
                        <option value="dry_run">Dry-run (safe default — blocks sends)</option>
                        <option value="live">Live (requires credentials + authorization)</option>
                      </select>
                    </label>
                  </div>
                  <div className="row gap-4">
                    <label className="row gap-1">
                      <input
                        type="checkbox"
                        checked={mbWarmup}
                        onChange={(e) => setMbWarmup(e.target.checked)}
                      />
                      Gradual warmup ramp
                    </label>
                    <label className="row gap-1">
                      <input
                        type="checkbox"
                        checked={mbLiveAuth}
                        onChange={(e) => setMbLiveAuth(e.target.checked)}
                      />
                      Authorize live sending
                    </label>
                    <label className="row gap-1">
                      <input
                        type="checkbox"
                        checked={mbSyncEnabled}
                        onChange={(e) => setMbSyncEnabled(e.target.checked)}
                      />
                      Authorize scheduled inbound sync
                    </label>
                  </div>
                  <button type="submit" className="primary" disabled={busy}>
                    Save mailbox
                  </button>
                </form>
              </div>

              <div className="panel space-y-3">
                <h3>Encrypted Per-Client Credentials Vault & Hex Env Reference (Admin Only)</h3>
                <p className="muted">
                  Credentials are encrypted at rest with AES-256-GCM derived from MARVOZ_SECRET or read from collision-free UTF-8 hex environment variables. Secrets are never stored in GTM items or returned to the browser.
                </p>

                {statusData && (
                  <div className="overflow-x-auto">
                    <table>
                      <thead>
                        <tr>
                          <th>Provider</th>
                          <th>Status</th>
                          <th>Source</th>
                          <th>Per-client env vars (UTF-8 hex suffix)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statusData.credentials.map((c) => (
                          <tr key={c.provider}>
                            <td>{c.provider}</td>
                            <td>
                              <span className="gtm-badge">
                                {c.configured ? "Configured" : "Not configured"}
                              </span>
                            </td>
                            <td>{c.source}</td>
                            <td className="font-mono text-xs">
                              {c.requiredEnvVars.join(", ")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const creds =
                      credProvider === "gmail"
                        ? {
                            clientId: credClientId,
                            clientSecret: credClientSecret,
                            refreshToken: credRefreshToken,
                            senderEmail: credSenderEmail || undefined,
                          }
                        : credProvider === "microsoft365"
                          ? {
                              tenantId: credTenantId,
                              clientId: credClientId,
                              clientSecret: credClientSecret,
                              refreshToken: credRefreshToken,
                              senderEmail: credSenderEmail || undefined,
                            }
                          : {
                              accessToken: credWaToken,
                              phoneNumberId: credWaPhoneId,
                              businessAccountId: credWaBizId || undefined,
                              webhookVerifyToken: credWaVerifyToken || undefined,
                              appSecret: credWaAppSecret || undefined,
                            };

                    const res = await exec(
                      "set_credentials",
                      {
                        provider: credProvider,
                        mailboxId: credMailboxId || undefined,
                        credentials: creds,
                      },
                      "Encrypted credentials stored in client vault.",
                      true,
                    );
                    if (res) {
                      setCredClientSecret("");
                      setCredRefreshToken("");
                      setCredWaToken("");
                      setCredWaAppSecret("");
                      setCredWaVerifyToken("");
                    }
                  }}
                >
                  <div className="fields">
                    <label>
                      Provider
                      <select
                        value={credProvider}
                        onChange={(e) =>
                          setCredProvider(
                            e.target.value as "gmail" | "microsoft365" | "whatsapp",
                          )
                        }
                      >
                        <option value="gmail">Gmail OAuth2</option>
                        <option value="microsoft365">Microsoft 365 OAuth2</option>
                        <option value="whatsapp">WhatsApp Business Cloud</option>
                      </select>
                    </label>
                    <label>
                      Scope (client default or specific mailbox)
                      <select
                        value={credMailboxId}
                        onChange={(e) => setCredMailboxId(e.target.value)}
                      >
                        <option value="">Client default</option>
                        {mailboxes
                          .filter((m) => m.data.provider === credProvider)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.title}
                            </option>
                          ))}
                      </select>
                    </label>

                    {credProvider === "microsoft365" && (
                      <label>
                        Tenant ID
                        <input
                          type="text"
                          required
                          value={credTenantId}
                          onChange={(e) => setCredTenantId(e.target.value)}
                        />
                      </label>
                    )}

                    {credProvider !== "whatsapp" ? (
                      <>
                        <label>
                          OAuth Client ID
                          <input
                            type="text"
                            required
                            value={credClientId}
                            onChange={(e) => setCredClientId(e.target.value)}
                          />
                        </label>
                        <label>
                          OAuth Client Secret
                          <input
                            type="password"
                            required
                            autoComplete="off"
                            value={credClientSecret}
                            onChange={(e) => setCredClientSecret(e.target.value)}
                          />
                        </label>
                        <label>
                          OAuth Refresh Token
                          <input
                            type="password"
                            required
                            autoComplete="off"
                            value={credRefreshToken}
                            onChange={(e) => setCredRefreshToken(e.target.value)}
                          />
                        </label>
                        <label>
                          Sender Email (optional override)
                          <input
                            type="email"
                            value={credSenderEmail}
                            onChange={(e) => setCredSenderEmail(e.target.value)}
                          />
                        </label>
                      </>
                    ) : (
                      <>
                        <label>
                          Permanent / System Access Token
                          <input
                            type="password"
                            required
                            autoComplete="off"
                            value={credWaToken}
                            onChange={(e) => setCredWaToken(e.target.value)}
                          />
                        </label>
                        <label>
                          Phone Number ID
                          <input
                            type="text"
                            required
                            value={credWaPhoneId}
                            onChange={(e) => setCredWaPhoneId(e.target.value)}
                          />
                        </label>
                        <label>
                          Business Account ID (optional)
                          <input
                            type="text"
                            value={credWaBizId}
                            onChange={(e) => setCredWaBizId(e.target.value)}
                          />
                        </label>
                        <label>
                          Webhook Verify Token (for GET verify)
                          <input
                            type="password"
                            autoComplete="off"
                            value={credWaVerifyToken}
                            onChange={(e) => setCredWaVerifyToken(e.target.value)}
                          />
                        </label>
                        <label>
                          Meta App Secret (for X-Hub-Signature-256)
                          <input
                            type="password"
                            autoComplete="off"
                            value={credWaAppSecret}
                            onChange={(e) => setCredWaAppSecret(e.target.value)}
                          />
                        </label>
                      </>
                    )}
                  </div>
                  <div className="row gap-2">
                    <button type="submit" className="primary" disabled={busy}>
                      Encrypt & store credentials
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void exec(
                          "set_credentials",
                          {
                            provider: credProvider,
                            mailboxId: credMailboxId || undefined,
                            clear: true,
                          },
                          "Vault credentials cleared and disabled.",
                          true,
                        )
                      }
                    >
                      Clear / disable slot
                    </button>
                  </div>
                </form>
              </div>
            </>
          ) : (
            <div className="panel">
              <p className="muted">
                Mailbox live-sending authorization and encrypted provider credentials are admin-only. Managers can inspect live delivery health and pause mailboxes for safety.
              </p>
            </div>
          )}

          {/* WhatsApp Business Opt-In Registry */}
          <div className="panel space-y-3">
            <h3>WhatsApp Business Opt-In Consent Registry ({whatsappConsents.length})</h3>
            <p className="muted">
              WhatsApp Business sends strictly fail closed without a recorded opt-in and evidence. Recording an opt-out automatically adds a cross-campaign global phone suppression.
            </p>
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await exec(
                  "record_whatsapp_optin",
                  {
                    phone: waOptPhone,
                    recipientName: waOptName,
                    targetId: waOptTargetId,
                    optInStatus: waOptStatus,
                    optInSource: waOptSource,
                    optInEvidence: waOptEvidence,
                  },
                  `Recorded WhatsApp ${waOptStatus} consent.`,
                  true,
                );
                if (res) {
                  setWaOptPhone("");
                  setWaOptEvidence("");
                }
              }}
            >
              <label>
                Phone (E.164)
                <input
                  type="text"
                  required
                  value={waOptPhone}
                  onChange={(e) => setWaOptPhone(e.target.value)}
                  placeholder="+14155550199"
                />
              </label>
              <label>
                Contact name
                <input
                  type="text"
                  value={waOptName}
                  onChange={(e) => setWaOptName(e.target.value)}
                />
              </label>
              <label>
                Target (optional)
                <select
                  value={waOptTargetId}
                  onChange={(e) => setWaOptTargetId(e.target.value)}
                >
                  <option value="">None</option>
                  {campaign.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.company}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Consent status
                <select
                  value={waOptStatus}
                  onChange={(e) =>
                    setWaOptStatus(e.target.value as "opted_in" | "opted_out")
                  }
                >
                  <option value="opted_in">Opted in</option>
                  <option value="opted_out">Opted out (suppress)</option>
                </select>
              </label>
              <label>
                Source
                <input
                  type="text"
                  required
                  value={waOptSource}
                  onChange={(e) => setWaOptSource(e.target.value)}
                  placeholder="e.g. Website form / email consent"
                />
              </label>
              <label>
                Evidence
                <input
                  type="text"
                  required
                  value={waOptEvidence}
                  onChange={(e) => setWaOptEvidence(e.target.value)}
                  placeholder="Timestamped proof or reply excerpt"
                />
              </label>
              <div className="row items-end">
                <button type="submit" className="primary" disabled={busy}>
                  Save consent
                </button>
              </div>
            </form>

            {whatsappConsents.length > 0 && (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Phone</th>
                      <th>Name</th>
                      <th>Status</th>
                      <th>Source</th>
                      <th>Evidence</th>
                      <th>Last inbound (24h window)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {whatsappConsents.map((c) => (
                      <tr key={c.id}>
                        <td>{strField(c.data, "phone")}</td>
                        <td>{strField(c.data, "recipientName") || "—"}</td>
                        <td>
                          <span className="gtm-badge">
                            {strField(c.data, "optInStatus")}
                          </span>
                        </td>
                        <td>{strField(c.data, "optInSource")}</td>
                        <td>{strField(c.data, "optInEvidence")}</td>
                        <td>{shortDate(strField(c.data, "lastInboundAt"))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: CROSS-CAMPAIGN SUPPRESSIONS & A/B EXPERIMENTS                  */}
      {/* ===================================================================== */}
      {tab === "compliance" && (
        <>
          <div className="panel space-y-3">
            <h3>Cross-Campaign & Client Suppression List</h3>
            <p className="muted">
              Global suppressions apply across every client campaign automatically and immediately stop matching active sequence enrollments.
            </p>
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await exec(
                  "add_suppression",
                  {
                    scope: suppScope,
                    kind: suppKind,
                    value: suppValue,
                    reason: suppReason,
                    note: suppNote,
                  },
                  "Suppression recorded and active enrollments stopped.",
                  true,
                );
                if (res) {
                  setSuppValue("");
                  setSuppNote("");
                }
              }}
            >
              <label>
                Scope
                <select
                  value={suppScope}
                  onChange={(e) =>
                    setSuppScope(e.target.value as "global" | "client")
                  }
                >
                  <option value="global">Global (cross-campaign)</option>
                  <option value="client">Client-only</option>
                </select>
              </label>
              <label>
                Match kind
                <select
                  value={suppKind}
                  onChange={(e) =>
                    setSuppKind(
                      e.target.value as "email" | "domain" | "phone" | "target",
                    )
                  }
                >
                  <option value="email">Email address</option>
                  <option value="domain">Domain</option>
                  <option value="phone">Phone (E.164)</option>
                  <option value="target">Target ID</option>
                </select>
              </label>
              <label>
                Value
                <input
                  type="text"
                  required
                  value={suppValue}
                  onChange={(e) => setSuppValue(e.target.value)}
                  placeholder="buyer@domain.com or domain.com"
                />
              </label>
              <label>
                Reason
                <select
                  value={suppReason}
                  onChange={(e) =>
                    setSuppReason(e.target.value as typeof suppReason)
                  }
                >
                  <option value="unsubscribe">Unsubscribe</option>
                  <option value="bounce">Hard bounce</option>
                  <option value="complaint">Spam complaint</option>
                  <option value="withdrawn">Permission withdrawn</option>
                  <option value="excluded">Excluded account</option>
                  <option value="do_not_contact">Do not contact</option>
                  <option value="manual">Manual</option>
                </select>
              </label>
              <label>
                Note
                <input
                  type="text"
                  value={suppNote}
                  onChange={(e) => setSuppNote(e.target.value)}
                />
              </label>
              <div className="row items-end">
                <button type="submit" className="primary" disabled={busy}>
                  Add suppression
                </button>
              </div>
            </form>

            {statusData && statusData.suppressions.length > 0 ? (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th>Kind</th>
                      <th>Value</th>
                      <th>Reason</th>
                      <th>Note</th>
                      <th>Added</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statusData.suppressions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <span className="gtm-badge">
                            {s.scope === "global" ? "Cross-campaign" : "Client"}
                          </span>
                        </td>
                        <td>{s.kind}</td>
                        <td>{s.value}</td>
                        <td>{s.reason}</td>
                        <td>{s.note || "—"}</td>
                        <td>{shortDate(s.createdAt)}</td>
                        <td>
                          {(isAdmin || s.scope === "client") &&
                            s.reason !== "unsubscribe" &&
                            s.reason !== "complaint" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void exec(
                                    "remove_suppression",
                                    { suppressionId: s.id },
                                    "Suppression removed.",
                                    true,
                                  )
                                }
                              >
                                Remove
                              </button>
                            )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No suppressions recorded yet.</p>
            )}
          </div>

          <div className="panel space-y-3">
            <h3>A/B Experiments & Linked Reply Performance</h3>
            <p className="muted">
              Engage deterministically assigns balanced A/B variants per target and copies experiment/variant metadata onto linked replies so Command Center analytics report real conversion rates.
            </p>

            {statusData && statusData.experiments.length > 0 && (
              <div className="space-y-3">
                {statusData.experiments.map((exp) => (
                  <div
                    key={exp.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2"
                  >
                    <div className="row justify-between">
                      <strong>{exp.title}</strong>
                      <div className="row gap-2">
                        <span className="gtm-badge">{exp.status}</span>
                        {exp.winner && (
                          <span className="gtm-badge">Winner: {exp.winner}</span>
                        )}
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table>
                        <thead>
                          <tr>
                            <th>Variant</th>
                            <th>Sent</th>
                            <th>Replies (excl. OOO/bounce)</th>
                            <th>Reply %</th>
                            <th>Positive intent</th>
                            <th>Positive %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {exp.variants.map((v) => (
                            <tr key={v.id}>
                              <td>
                                {v.label} ({v.id})
                              </td>
                              <td>{v.sent}</td>
                              <td>{v.replies}</td>
                              <td>{v.replyRatePct}%</td>
                              <td>{v.positive}</td>
                              <td>{v.positiveRatePct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <details>
              <summary>Create A/B Experiment</summary>
              <form
                className="space-y-3 mt-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await exec(
                    "save_experiment",
                    {
                      title: expTitle,
                      status: "active",
                      metric: expMetric,
                      minSample: expMinSample,
                      variants: [
                        { id: "A", label: expVarALabel, guidance: expVarAGuidance },
                        { id: "B", label: expVarBLabel, guidance: expVarBGuidance },
                      ],
                    },
                    "A/B experiment created and active for draft/sequence variant assignment.",
                    true,
                  );
                  if (res) setExpTitle("");
                }}
              >
                <div className="fields">
                  <label>
                    Experiment name
                    <input
                      type="text"
                      required
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                      placeholder="e.g. Technical Question vs Case Study Hook"
                    />
                  </label>
                  <label>
                    Metric
                    <select
                      value={expMetric}
                      onChange={(e) => setExpMetric(e.target.value)}
                    >
                      <option value="positive_reply_rate">Positive reply rate</option>
                      <option value="reply_rate">Overall reply rate</option>
                      <option value="meeting_rate">Meeting booking rate</option>
                    </select>
                  </label>
                  <label>
                    Min sample per variant
                    <input
                      type="number"
                      min={5}
                      max={5000}
                      value={expMinSample}
                      onChange={(e) => setExpMinSample(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Variant A label
                    <input
                      type="text"
                      required
                      value={expVarALabel}
                      onChange={(e) => setExpVarALabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Variant A guidance
                    <input
                      type="text"
                      value={expVarAGuidance}
                      onChange={(e) => setExpVarAGuidance(e.target.value)}
                    />
                  </label>
                  <label>
                    Variant B label
                    <input
                      type="text"
                      required
                      value={expVarBLabel}
                      onChange={(e) => setExpVarBLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Variant B guidance
                    <input
                      type="text"
                      value={expVarBGuidance}
                      onChange={(e) => setExpVarBGuidance(e.target.value)}
                    />
                  </label>
                </div>
                <button type="submit" className="primary" disabled={busy}>
                  Create experiment
                </button>
              </form>
            </details>
          </div>
        </>
      )}
    </div>
  );
}
