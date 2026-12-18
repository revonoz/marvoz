"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DeliveryStatePayload } from "@/lib/gtm/delivery";
import type { Item, Mode, PanelProps } from "@/lib/gtm/model";
import type { FeedbackEntry, PortalInviteSummary } from "@/lib/gtm/portal";

type TaskFilter = "all" | "staff" | "client" | "review";

function readString(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === "string" ? val : "";
}

function readFeedback(data: Record<string, unknown>): FeedbackEntry[] {
  const raw = data.feedback;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is FeedbackEntry =>
      Boolean(entry) &&
      typeof entry === "object" &&
      typeof (entry as FeedbackEntry).text === "string",
  );
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function badgeClass(tone: "green" | "amber" | "red" | "neutral"): string {
  if (tone === "green")
    return "inline-flex items-center rounded-full border border-[#143D32]/25 bg-[#143D32]/10 px-2.5 py-0.5 text-xs font-medium text-[#143D32]";
  if (tone === "amber")
    return "inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900";
  if (tone === "red")
    return "inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800";
  return "inline-flex items-center rounded-full border border-[#DCD9CF] bg-[#F5F4F0] px-2.5 py-0.5 text-xs font-medium text-[#555E5B]";
}

export default function DeliveryPanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const [deliveryState, setDeliveryState] =
    useState<DeliveryStatePayload | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loadedClientRef = useRef<string>("");

  // Admin service settings state
  const [modeDraft, setModeDraft] = useState<Mode>(service.mode);
  const [managerIdsDraft, setManagerIdsDraft] = useState<string[]>(
    service.managerIds,
  );

  // Invite form state
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteDays, setInviteDays] = useState("14");
  const [inviteMaxUses, setInviteMaxUses] = useState("");
  const [issuedInvite, setIssuedInvite] = useState<{
    code: string;
    label: string;
    portalPath: string;
    expiresAt: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Approval form state
  const [approvalTitle, setApprovalTitle] = useState("");
  const [approvalCategory, setApprovalCategory] = useState<
    | "target"
    | "copy"
    | "campaign_copy"
    | "message"
    | "proposal"
    | "audience"
    | "terms"
    | "general"
  >("copy");
  const [approvalTargetId, setApprovalTargetId] = useState("");
  const [approvalAssetValue, setApprovalAssetValue] = useState("");
  const [approvalDue, setApprovalDue] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  const [approvalCopy, setApprovalCopy] = useState("");
  const [approvalReplies, setApprovalReplies] = useState<
    Record<string, string>
  >({});
  const [approvalResolutions, setApprovalResolutions] = useState<
    Record<string, string>
  >({});

  // Task form state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskOwner, setTaskOwner] = useState<"staff" | "client">("staff");
  const [taskTargetId, setTaskTargetId] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [taskNote, setTaskNote] = useState("");
  const [taskCopy, setTaskCopy] = useState("");
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [taskOutcomes, setTaskOutcomes] = useState<Record<string, string>>({});
  const [taskReplies, setTaskReplies] = useState<Record<string, string>>({});

  // Report form state
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [reportText, setReportText] = useState("");
  const [reportStatus, setReportStatus] = useState<"published" | "draft">(
    "published",
  );

  useEffect(() => {
    setModeDraft(service.mode);
    setManagerIdsDraft(service.managerIds);
  }, [service.mode, service.managerIds]);

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    setIssuedInvite(null);
    setLocalError(null);
    setNotice(null);
    let cancelled = false;
    run("state", {})
      .then((res) => {
        if (cancelled) return;
        const data = res as DeliveryStatePayload | undefined;
        if (data && typeof data === "object" && "invites" in data) {
          setDeliveryState(data);
          setModeDraft(data.service.mode);
          setManagerIdsDraft(data.service.managerIds);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLocalError(
            err instanceof Error
              ? err.message
              : "Failed to load delivery state.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campaign.id, run]);

  const targetNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of campaign.targets) {
      map.set(t.id, t.company);
    }
    return map;
  }, [campaign.targets]);

  const approvals = useMemo(
    () =>
      items.filter((i) => {
        if (i.kind !== "approval") return false;
        const d = i.data;
        if (
          d.internal === true ||
          d.adminOnly === true ||
          d.visibility === "admin" ||
          d.audience === "staff"
        ) {
          return false;
        }
        const src = typeof d.source === "string" ? d.source : "";
        if (src === "command" || src === "command_plan" || src === "workflow") {
          return false;
        }
        if (typeof d.workflowId === "string" && d.workflowId.trim()) {
          return false;
        }
        if (d.operation !== undefined) return false;
        return d.clientVisible === true || d.audience === "client";
      }),
    [items],
  );
  const tasks = useMemo(() => items.filter((i) => i.kind === "task"), [items]);
  const reports = useMemo(
    () => items.filter((i) => i.kind === "report"),
    [items],
  );
  const messageDrafts = useMemo(
    () => items.filter((i) => i.kind === "message"),
    [items],
  );
  const proposals = useMemo(
    () => items.filter((i) => i.kind === "proposal"),
    [items],
  );

  const filteredTasks = useMemo(() => {
    if (taskFilter === "staff") {
      return tasks.filter((t) => t.data.owner !== "client");
    }
    if (taskFilter === "client") {
      return tasks.filter((t) => t.data.owner === "client");
    }
    if (taskFilter === "review") {
      return tasks.filter(
        (t) => t.status === "open" && t.data.needsStaffReview === true,
      );
    }
    return tasks;
  }, [tasks, taskFilter]);

  const liveService = deliveryState?.service ?? service;
  const isGrowthLab = deliveryState?.isGrowthLab === true;

  useEffect(() => {
    if (isGrowthLab && taskOwner === "client") {
      setTaskOwner("staff");
    }
  }, [isGrowthLab, taskOwner]);

  async function exec<T = unknown>(
    action: string,
    payload: unknown,
    successMsg?: string,
  ): Promise<T | null> {
    setLocalError(null);
    setNotice(null);
    try {
      const res = (await run(action, payload)) as T & {
        state?: DeliveryStatePayload;
      };
      if (res && typeof res === "object" && "state" in res && res.state) {
        setDeliveryState(res.state);
        setModeDraft(res.state.service.mode);
        setManagerIdsDraft(res.state.service.managerIds);
      }
      if (successMsg) setNotice(successMsg);
      return res;
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Delivery action failed.",
      );
      return null;
    }
  }

  function handleAssetSelect(value: string) {
    setApprovalAssetValue(value);
    if (!value) return;
    if (value === "campaign_template") {
      setApprovalCategory("campaign_copy");
      if (!approvalCopy.trim() && campaign.template.trim()) {
        setApprovalCopy(campaign.template);
      }
      return;
    }
    if (value === "target_copy") {
      setApprovalCategory("copy");
      const target = campaign.targets.find((t) => t.id === approvalTargetId);
      if (target && !approvalCopy.trim() && target.message.trim()) {
        setApprovalCopy(target.message);
      }
      return;
    }
    const [kind, id] = value.split(":");
    if (kind === "message" && id) {
      const msg = messageDrafts.find((m) => m.id === id);
      if (msg) {
        setApprovalCategory("message");
        if (msg.targetId) setApprovalTargetId(msg.targetId);
        const body = readString(msg.data, "body");
        if (body) setApprovalCopy(body);
        if (!approvalTitle.trim()) {
          setApprovalTitle(`Approve outreach copy: ${msg.title}`);
        }
      }
    } else if (kind === "proposal" && id) {
      const prop = proposals.find((p) => p.id === id);
      if (prop) {
        setApprovalCategory("proposal");
        if (prop.targetId) setApprovalTargetId(prop.targetId);
        const text = readString(prop.data, "text");
        if (text) setApprovalCopy(text);
        if (!approvalTitle.trim()) {
          setApprovalTitle(`Approve proposal: ${prop.title}`);
        }
      }
    }
  }

  async function handleSaveService(e: React.FormEvent) {
    e.preventDefault();
    if (isGrowthLab) {
      await exec(
        "set_service",
        { managerIds: managerIdsDraft },
        "Growth Lab manager assignments updated.",
      );
      return;
    }
    await exec(
      "set_service",
      { mode: modeDraft, managerIds: managerIdsDraft },
      "Service mode and manager assignments updated (live on client portal).",
    );
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    const days = Number(inviteDays);
    const maxUsesNum = inviteMaxUses.trim() ? Number(inviteMaxUses) : null;
    const res = await exec<{
      invite: PortalInviteSummary;
      code: string;
      portalPath: string;
    }>(
      "create_invite",
      {
        label: inviteLabel,
        contactEmail: inviteEmail,
        expiresInDays: Number.isFinite(days) ? Math.floor(days) : 14,
        maxUses:
          maxUsesNum !== null && Number.isFinite(maxUsesNum)
            ? Math.floor(maxUsesNum)
            : null,
      },
      "Client portal invitation created. Share the code securely — it will not be shown again.",
    );
    if (res?.code) {
      setIssuedInvite({
        code: res.code,
        label: res.invite.label,
        portalPath: res.portalPath,
        expiresAt: res.invite.expiresAt,
      });
      setCopiedCode(false);
      setInviteLabel("");
      setInviteEmail("");
      setInviteMaxUses("");
    }
  }

  async function handleCreateApproval(e: React.FormEvent) {
    e.preventDefault();
    let assetKind:
      "message" | "proposal" | "campaign_template" | "target_copy" | undefined;
    let assetId = "";
    if (approvalAssetValue === "campaign_template") {
      assetKind = "campaign_template";
    } else if (approvalAssetValue === "target_copy") {
      assetKind = "target_copy";
    } else if (approvalAssetValue.includes(":")) {
      const [k, id] = approvalAssetValue.split(":");
      if (k === "message" || k === "proposal") {
        assetKind = k;
        assetId = id;
      }
    }

    const res = await exec(
      "create_approval",
      {
        title: approvalTitle,
        category: approvalCategory,
        targetId: approvalTargetId,
        ...(assetKind ? { assetKind } : {}),
        assetId,
        copy: approvalCopy,
        note: approvalNote,
        due: approvalDue,
      },
      "Approval request published to the client portal.",
    );
    if (res) {
      setApprovalTitle("");
      setApprovalNote("");
      setApprovalCopy("");
      setApprovalDue("");
      setApprovalAssetValue("");
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "create_task",
      {
        title: taskTitle,
        owner: taskOwner,
        targetId: taskTargetId,
        note: taskNote,
        copy: taskCopy,
        due: taskDue,
      },
      `Created ${taskOwner} task.`,
    );
    if (res) {
      setTaskTitle("");
      setTaskNote("");
      setTaskCopy("");
      setTaskDue("");
    }
  }

  async function handlePublishReport(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "publish_report",
      {
        ...(editingReportId ? { id: editingReportId } : {}),
        title: reportTitle,
        text: reportText,
        status: reportStatus,
      },
      reportStatus === "published"
        ? "Client report published to portal."
        : "Client report saved as draft.",
    );
    if (res) {
      setEditingReportId(null);
      setReportTitle("");
      setReportText("");
      setReportStatus("published");
    }
  }

  function startEditReport(report: Item) {
    setEditingReportId(report.id);
    setReportTitle(report.title);
    setReportText(readString(report.data, "text"));
    setReportStatus(report.status === "published" ? "published" : "draft");
  }

  const pendingReviewCount = tasks.filter(
    (t) => t.status === "open" && t.data.needsStaffReview === true,
  ).length;

  return (
    <div className="min-w-0 space-y-4">
      {localError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {localError}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#143D32]/25 bg-[#143D32]/5 px-4 py-3 text-sm text-[#143D32]">
          {notice}
        </div>
      )}

      {/* 1. Service Mode & Manager Assignment */}
      <section className="panel space-y-4">
        <div className="row justify-between">
          <div>
            <h3>Service Mode &amp; Team Assignment</h3>
            <p className="muted">
              Only Managed GTM and Assisted GTM engagements are supported. Mode
              changes apply immediately on active client portal sessions.
            </p>
          </div>
          <div className="row">
            {isGrowthLab && (
              <span className={badgeClass("amber")}>
                Private Agency Workspace
              </span>
            )}
            <span
              className={badgeClass(
                liveService.mode === "assisted" ? "green" : "neutral",
              )}
            >
              Live Mode:{" "}
              {liveService.mode === "assisted" ? "Assisted GTM" : "Managed GTM"}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void exec("state", {})}
            >
              Refresh Delivery
            </button>
          </div>
        </div>

        {role === "admin" ? (
          <form onSubmit={handleSaveService} className="space-y-4">
            <div className="fields">
              {isGrowthLab ? (
                <div>
                  <span className="block text-xs font-medium text-[#181C1B]">
                    Engagement Mode
                  </span>
                  <div className="mt-1 rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/60 px-3 py-2 text-xs text-[#181C1B]">
                    <strong>Managed (Internal Agency Workspace)</strong>
                  </div>
                  <p className="muted mt-1 text-xs">
                    Marvoz Agency stays in internal Managed mode so external
                    client tasks and Assisted portal workflows cannot target
                    agency workspaces. External client engagements support both
                    Managed GTM and Assisted GTM.
                  </p>
                </div>
              ) : (
                <label>
                  Engagement Mode
                  <select
                    value={modeDraft}
                    onChange={(e) => setModeDraft(e.target.value as Mode)}
                    disabled={busy}
                  >
                    <option value="managed">
                      Managed GTM — safe results + explicit approvals only
                    </option>
                    <option value="assisted">
                      Assisted GTM — approvals + assigned client tasks &amp;
                      outcome updates
                    </option>
                  </select>
                </label>
              )}

              <div>
                <span className="block text-xs font-medium text-[#181C1B]">
                  Assigned Delivery Managers
                </span>
                <p className="muted mt-1 text-xs">
                  {isGrowthLab
                    ? "Leave all unchecked to keep Marvoz Agency admin-only. Managers have no access unless explicitly selected here."
                    : "Leave all unchecked to allow every active manager. Select specific managers to restrict this client to that team."}
                </p>
                {deliveryState && deliveryState.managers.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {deliveryState.managers.map((mgr) => {
                      const checked = managerIdsDraft.includes(mgr.id);
                      return (
                        <label
                          key={mgr.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/60 px-3 py-1.5 text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={busy || (mgr.revoked && !checked)}
                            onChange={(e) => {
                              setManagerIdsDraft((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, mgr.id]))
                                  : prev.filter((id) => id !== mgr.id),
                              );
                            }}
                          />
                          <span>
                            {mgr.label}{" "}
                            <span className="muted">({mgr.codePreview})</span>
                            {mgr.revoked ? " [revoked]" : ""}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted mt-2 text-xs">
                    No manager access codes configured yet. All admins retain
                    access.
                  </p>
                )}
              </div>
            </div>

            <div className="row">
              <button type="submit" className="primary" disabled={busy}>
                {isGrowthLab
                  ? "Save Team Assignment"
                  : "Save Service & Team Settings"}
              </button>
              {!isGrowthLab &&
                modeDraft === "managed" &&
                liveService.mode === "assisted" && (
                  <span className="muted text-xs">
                    Downgrading to Managed GTM immediately disables client task
                    and outcome writes on active sessions.
                  </span>
                )}
            </div>
          </form>
        ) : (
          <div className="space-y-2 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3 text-sm">
            <div>
              <strong>Assigned Team:</strong>{" "}
              {deliveryState?.assignedManagers.length
                ? deliveryState.assignedManagers.map((m) => m.label).join(", ")
                : isGrowthLab
                  ? "Admin-only (explicit assignment required)"
                  : "All active managers"}
            </div>
            <p className="muted text-xs">
              Only administrators can switch between Managed GTM and Assisted
              GTM or change manager assignments.
            </p>
          </div>
        )}
      </section>

      {/* 2. Client Portal Invitations */}
      {isGrowthLab ? (
        <section className="panel space-y-2">
          <div className="row justify-between">
            <h3>Client Portal Invitations</h3>
            <span className={badgeClass("neutral")}>Internal Workspace</span>
          </div>
          <p className="muted text-sm">
            Marvoz Agency is a private internal workspace. External client
            portal invitations, onboarding links, and external client logins are
            disabled here. Use team assignment above to grant specific managers
            access.
          </p>
        </section>
      ) : (
        <section className="panel space-y-4">
          <div className="row justify-between">
            <div>
              <h3>Client Portal Invitations</h3>
              <p className="muted">
                Separate client portal at{" "}
                <a
                  href={deliveryState?.portalPath || "/portal"}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono underline"
                >
                  {deliveryState?.portalPath || "/portal"}
                </a>
                . Codes are never placed in URLs and exchange for HttpOnly
                session cookies.
              </p>
            </div>
          </div>

          {issuedInvite && (
            <div className="space-y-2 rounded-xl border border-[#143D32]/30 bg-[#143D32]/5 p-4 text-sm">
              <div className="row justify-between">
                <strong className="text-[#143D32]">
                  One-time invitation code for {issuedInvite.label}
                </strong>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(issuedInvite.code);
                    setCopiedCode(true);
                  }}
                >
                  {copiedCode ? "Copied" : "Copy Code"}
                </button>
              </div>
              <div className="font-mono text-base font-semibold tracking-wider text-[#181C1B]">
                {issuedInvite.code}
              </div>
              <p className="muted text-xs">
                Share this code directly with the client and instruct them to
                sign in at <code>{issuedInvite.portalPath}</code>. Expires{" "}
                {formatDate(issuedInvite.expiresAt)}. Only a cryptographic hash
                is stored — this code cannot be viewed again.
              </p>
            </div>
          )}

          <form onSubmit={handleCreateInvite} className="space-y-3">
            <div className="fields">
              <label>
                Recipient / Invite Label
                <input
                  type="text"
                  value={inviteLabel}
                  onChange={(e) => setInviteLabel(e.target.value)}
                  placeholder="e.g. Acme VP Sales"
                  maxLength={80}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Contact Email (optional, staff note)
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="client@company.com"
                  disabled={busy}
                />
              </label>
              <label>
                Expires In (days)
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={inviteDays}
                  onChange={(e) => setInviteDays(e.target.value)}
                  required
                  disabled={busy}
                />
              </label>
              <label>
                Max Redemptions (optional)
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={inviteMaxUses}
                  onChange={(e) => setInviteMaxUses(e.target.value)}
                  placeholder="Unlimited until expiry"
                  disabled={busy}
                />
              </label>
            </div>
            <div className="row">
              <button type="submit" className="primary" disabled={busy}>
                Generate Portal Invite
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Code Preview</th>
                  <th>Status</th>
                  <th>Uses / Sessions</th>
                  <th>Expires</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {deliveryState?.invites.length ? (
                  deliveryState.invites.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <div className="font-medium">{inv.label}</div>
                        {inv.contactEmail && (
                          <div className="muted text-xs">
                            {inv.contactEmail}
                          </div>
                        )}
                      </td>
                      <td className="font-mono text-xs">{inv.codePreview}</td>
                      <td>
                        <span
                          className={badgeClass(
                            inv.status === "active"
                              ? "green"
                              : inv.status === "revoked"
                                ? "red"
                                : "amber",
                          )}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="text-xs">
                        {inv.usesCount}
                        {inv.maxUses !== null ? ` / ${inv.maxUses}` : ""} uses ·{" "}
                        {inv.activeSessionsCount} active
                      </td>
                      <td className="text-xs">{formatDate(inv.expiresAt)}</td>
                      <td>
                        {inv.status !== "revoked" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "revoke_invite",
                                { inviteId: inv.id },
                                `Revoked invite "${inv.label}" and ended active sessions.`,
                              )
                            }
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="muted text-xs">
                            Revoked {formatDate(inv.revokedAt)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      No client portal invitations issued yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3. Approval Requests (Targets & Copy) */}
      <section className="panel space-y-4">
        <div className="row justify-between">
          <div>
            <h3>Client Approval Requests (Targets &amp; Copy)</h3>
            <p className="muted">
              Client approvals update campaign gates, target status, and linked
              drafts. Client rejections automatically create an open staff
              revision task.
            </p>
          </div>
          <div className="row">
            <button type="button" onClick={() => go("engage")} disabled={busy}>
              Open Engage
            </button>
            <button type="button" onClick={() => go("sales")} disabled={busy}>
              Open Sales
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateApproval} className="space-y-3">
          <div className="fields">
            <label>
              Approval Title
              <input
                type="text"
                value={approvalTitle}
                onChange={(e) => setApprovalTitle(e.target.value)}
                placeholder="e.g. Approve outreach copy for Precision Hydraulics"
                required
                disabled={busy}
              />
            </label>
            <label>
              Category
              <select
                value={approvalCategory}
                onChange={(e) =>
                  setApprovalCategory(e.target.value as typeof approvalCategory)
                }
                disabled={busy}
              >
                <option value="copy">Outreach / Target Copy</option>
                <option value="target">Target Account Approval</option>
                <option value="campaign_copy">Campaign Master Template</option>
                <option value="message">Draft Message</option>
                <option value="proposal">Proposal</option>
                <option value="audience">Target Audience Gate</option>
                <option value="terms">Engagement Terms Gate</option>
                <option value="general">General Deliverable</option>
              </select>
            </label>
            <label>
              Linked Target (optional)
              <select
                value={approvalTargetId}
                onChange={(e) => setApprovalTargetId(e.target.value)}
                disabled={busy}
              >
                <option value="">No specific target</option>
                {campaign.targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.company} ({t.review})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Linked Copy / Draft Asset (optional)
              <select
                value={approvalAssetValue}
                onChange={(e) => handleAssetSelect(e.target.value)}
                disabled={busy}
              >
                <option value="">None (manual copy below)</option>
                <option value="campaign_template">
                  Campaign Template Copy
                </option>
                <option value="target_copy">Selected Target Draft Copy</option>
                {messageDrafts.map((m) => (
                  <option key={m.id} value={`message:${m.id}`}>
                    Message: {m.title} ({m.status})
                  </option>
                ))}
                {proposals.map((p) => (
                  <option key={p.id} value={`proposal:${p.id}`}>
                    Proposal: {p.title} ({p.status})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Due Date (optional)
              <input
                type="date"
                value={approvalDue}
                onChange={(e) => setApprovalDue(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          <label>
            Review Request Note (shown to client)
            <textarea
              rows={2}
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Explain what the client should verify and approve."
              required
              disabled={busy}
            />
          </label>
          <label>
            Copy / Asset Preview for Client Approval (optional)
            <textarea
              rows={3}
              value={approvalCopy}
              onChange={(e) => setApprovalCopy(e.target.value)}
              placeholder="Paste or edit the exact safe copy/proposal text the client will review."
              disabled={busy}
            />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              Send Approval Request to Portal
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {approvals.length === 0 ? (
            <p className="muted text-sm">
              No approval requests created for this client yet.
            </p>
          ) : (
            approvals.map((app) => {
              const targetCompany = app.targetId
                ? targetNames.get(app.targetId) || app.targetId
                : "";
              const note = readString(app.data, "note");
              const copy = readString(app.data, "copy");
              const reason = readString(app.data, "reason");
              const category = readString(app.data, "category") || "general";
              const staffResolution = readString(app.data, "staffResolution");
              const feedback = readFeedback(app.data);
              const staleReason = deliveryState?.staleApprovals?.[app.id] || "";

              return (
                <div
                  key={app.id}
                  className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-4"
                >
                  <div className="row justify-between">
                    <div className="row">
                      <strong>{app.title}</strong>
                      <span
                        className={badgeClass(
                          app.status === "approved"
                            ? "green"
                            : app.status === "rejected"
                              ? "red"
                              : "amber",
                        )}
                      >
                        {app.status}
                      </span>
                      {staleReason && (
                        <span className={badgeClass("red")}>
                          Outdated snapshot
                        </span>
                      )}
                      <span className={badgeClass("neutral")}>{category}</span>
                      {targetCompany && (
                        <span className="muted text-xs">
                          Target: {targetCompany}
                        </span>
                      )}
                      {app.due && (
                        <span className="muted text-xs">Due: {app.due}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void exec(
                          "delete_item",
                          { kind: "approval", id: app.id },
                          "Approval request deleted.",
                        )
                      }
                    >
                      Delete
                    </button>
                  </div>

                  {staleReason && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      <strong>Outdated Request:</strong> {staleReason} Refresh
                      snapshot below before client or staff approval.
                    </div>
                  )}

                  {note && <p className="text-sm">{note}</p>}

                  {copy && (
                    <details>
                      <summary className="text-xs">View attached copy</summary>
                      <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-[#DCD9CF] bg-[#F5F4F0] p-3 font-sans text-xs">
                        {copy}
                      </pre>
                    </details>
                  )}

                  {reason && (
                    <div className="rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/70 px-3 py-2 text-xs">
                      <strong>Client Decision Note:</strong> {reason}
                    </div>
                  )}

                  {staffResolution && (
                    <div className="rounded-lg border border-[#143D32]/20 bg-[#143D32]/5 px-3 py-2 text-xs text-[#143D32]">
                      <strong>Staff Resolution:</strong> {staffResolution}
                    </div>
                  )}

                  {feedback.length > 0 && (
                    <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-2">
                      <span className="muted text-xs font-medium">
                        Feedback Thread
                      </span>
                      {feedback.map((entry, idx) => (
                        <div key={`${entry.at}-${idx}`} className="text-xs">
                          <span className="font-semibold">
                            [{entry.role}] {entry.by}:
                          </span>{" "}
                          {entry.text}{" "}
                          <span className="muted">
                            ({formatDate(entry.at)})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <details>
                    <summary className="text-xs">
                      Staff track / resolve / respond
                    </summary>
                    <div className="mt-2 space-y-2">
                      <div className="fields">
                        <label>
                          Staff Resolution Note
                          <input
                            type="text"
                            value={approvalResolutions[app.id] ?? ""}
                            onChange={(e) =>
                              setApprovalResolutions((prev) => ({
                                ...prev,
                                [app.id]: e.target.value,
                              }))
                            }
                            placeholder="Record how team handled client feedback"
                            disabled={busy}
                          />
                        </label>
                        <label>
                          Reply to Client Thread (visible on portal)
                          <input
                            type="text"
                            value={approvalReplies[app.id] ?? ""}
                            onChange={(e) =>
                              setApprovalReplies((prev) => ({
                                ...prev,
                                [app.id]: e.target.value,
                              }))
                            }
                            placeholder="Share updated context with client"
                            disabled={busy}
                          />
                        </label>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            const res = await exec(
                              "resolve_approval",
                              {
                                id: app.id,
                                ...(approvalResolutions[app.id]?.trim()
                                  ? {
                                      staffResolution:
                                        approvalResolutions[app.id].trim(),
                                    }
                                  : {}),
                                ...(approvalReplies[app.id]?.trim()
                                  ? { feedback: approvalReplies[app.id].trim() }
                                  : {}),
                              },
                              "Approval updated.",
                            );
                            if (res) {
                              setApprovalResolutions((p) => ({
                                ...p,
                                [app.id]: "",
                              }));
                              setApprovalReplies((p) => ({
                                ...p,
                                [app.id]: "",
                              }));
                            }
                          }}
                        >
                          Save Note / Reply
                        </button>
                        {app.status !== "pending" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "resolve_approval",
                                {
                                  id: app.id,
                                  status: "pending",
                                  ...(approvalReplies[app.id]?.trim()
                                    ? {
                                        feedback:
                                          approvalReplies[app.id].trim(),
                                      }
                                    : {}),
                                },
                                "Reopened approval request for client review.",
                              )
                            }
                          >
                            Reopen for Client
                          </button>
                        )}
                        {app.status === "pending" && staleReason && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void exec(
                                "resolve_approval",
                                {
                                  id: app.id,
                                  status: "pending",
                                  ...(approvalReplies[app.id]?.trim()
                                    ? {
                                        feedback:
                                          approvalReplies[app.id].trim(),
                                      }
                                    : {}),
                                },
                                "Refreshed approval snapshot with latest content for client review.",
                              )
                            }
                          >
                            Refresh Snapshot for Client
                          </button>
                        )}
                        {app.status === "pending" && (
                          <button
                            type="button"
                            disabled={busy || Boolean(staleReason)}
                            onClick={() =>
                              void exec(
                                "resolve_approval",
                                {
                                  id: app.id,
                                  status: "approved",
                                  staffResolution:
                                    approvalResolutions[app.id]?.trim() ||
                                    "Approved via staff confirmation.",
                                },
                                "Marked approval as approved.",
                              )
                            }
                          >
                            Mark Approved
                          </button>
                        )}
                      </div>
                    </div>
                  </details>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 4. Delivery Tasks & Client Outcomes */}
      <section className="panel space-y-4">
        <div className="row justify-between">
          <div>
            <h3>Delivery Tasks &amp; Client Outcomes</h3>
            <p className="muted">
              Assign internal staff follow-ups or Assisted GTM client tasks.
              Client rejections, feedback, and outcome updates automatically
              surface in the staff review queue.
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className={taskFilter === "all" ? "primary" : ""}
              onClick={() => setTaskFilter("all")}
            >
              All ({tasks.length})
            </button>
            <button
              type="button"
              className={taskFilter === "review" ? "primary" : ""}
              onClick={() => setTaskFilter("review")}
            >
              Needs Review ({pendingReviewCount})
            </button>
            <button
              type="button"
              className={taskFilter === "staff" ? "primary" : ""}
              onClick={() => setTaskFilter("staff")}
            >
              Staff
            </button>
            <button
              type="button"
              className={taskFilter === "client" ? "primary" : ""}
              onClick={() => setTaskFilter("client")}
            >
              Client
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateTask} className="space-y-3">
          <div className="fields">
            <label>
              Task Title
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="e.g. Confirm warm intro with Acme engineering head"
                required
                disabled={busy}
              />
            </label>
            <label>
              Owner
              <select
                value={isGrowthLab ? "staff" : taskOwner}
                onChange={(e) =>
                  setTaskOwner(e.target.value as "staff" | "client")
                }
                disabled={busy || isGrowthLab}
              >
                <option value="staff">Staff (internal team)</option>
                {!isGrowthLab && (
                  <option value="client">Client (Assisted GTM portal)</option>
                )}
              </select>
            </label>
            <label>
              Linked Target (optional)
              <select
                value={taskTargetId}
                onChange={(e) => setTaskTargetId(e.target.value)}
                disabled={busy}
              >
                <option value="">No specific target</option>
                {campaign.targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.company}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Due Date (optional)
              <input
                type="date"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          {taskOwner === "client" && liveService.mode === "managed" && (
            <p className="muted text-xs">
              Note: This client is currently in Managed GTM mode. Client-owned
              tasks stay hidden and non-actionable on the portal until an
              administrator enables Assisted GTM.
            </p>
          )}
          <label>
            Instructions / Context
            <textarea
              rows={2}
              value={taskNote}
              onChange={(e) => setTaskNote(e.target.value)}
              placeholder="Clear instructions or context for this task."
              required
              disabled={busy}
            />
          </label>
          <label>
            Reference Copy (optional)
            <textarea
              rows={2}
              value={taskCopy}
              onChange={(e) => setTaskCopy(e.target.value)}
              placeholder="Optional talking points or approved draft copy."
              disabled={busy}
            />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              Create Task
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {filteredTasks.length === 0 ? (
            <p className="muted text-sm">No tasks match the selected filter.</p>
          ) : (
            filteredTasks.map((task) => {
              const owner = task.data.owner === "client" ? "client" : "staff";
              const targetCompany = task.targetId
                ? targetNames.get(task.targetId) || task.targetId
                : "";
              const note = readString(task.data, "note");
              const outcome = readString(task.data, "outcome");
              const needsReview = task.data.needsStaffReview === true;
              const feedback = readFeedback(task.data);

              return (
                <div
                  key={task.id}
                  className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-4"
                >
                  <div className="row justify-between">
                    <div className="row">
                      <strong>{task.title}</strong>
                      <span
                        className={badgeClass(
                          task.status === "done" ? "green" : "amber",
                        )}
                      >
                        {task.status}
                      </span>
                      <span className={badgeClass("neutral")}>
                        owner: {owner}
                      </span>
                      {needsReview && task.status === "open" && (
                        <span className={badgeClass("red")}>
                          Client update — review
                        </span>
                      )}
                      {targetCompany && (
                        <span className="muted text-xs">
                          Target: {targetCompany}
                        </span>
                      )}
                      {task.due && (
                        <span className="muted text-xs">Due: {task.due}</span>
                      )}
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void exec(
                            "resolve_task",
                            {
                              id: task.id,
                              status: task.status === "done" ? "open" : "done",
                            },
                            task.status === "done"
                              ? "Task reopened."
                              : "Task resolved.",
                          )
                        }
                      >
                        {task.status === "done" ? "Reopen" : "Mark Done"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void exec(
                            "delete_item",
                            { kind: "task", id: task.id },
                            "Task removed.",
                          )
                        }
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {note && <p className="text-sm">{note}</p>}

                  {outcome && (
                    <div className="rounded-lg border border-[#143D32]/20 bg-[#143D32]/5 px-3 py-2 text-xs text-[#143D32]">
                      <strong>Outcome:</strong> {outcome}
                    </div>
                  )}

                  {feedback.length > 0 && (
                    <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-2">
                      {feedback.map((entry, idx) => (
                        <div key={`${entry.at}-${idx}`} className="text-xs">
                          <span className="font-semibold">
                            [{entry.role}] {entry.by}:
                          </span>{" "}
                          {entry.text}{" "}
                          <span className="muted">
                            ({formatDate(entry.at)})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <details>
                    <summary className="text-xs">
                      Update outcome / reply
                    </summary>
                    <div className="mt-2 space-y-2">
                      <div className="fields">
                        <label>
                          Outcome Summary
                          <input
                            type="text"
                            value={taskOutcomes[task.id] ?? outcome}
                            onChange={(e) =>
                              setTaskOutcomes((prev) => ({
                                ...prev,
                                [task.id]: e.target.value,
                              }))
                            }
                            placeholder="Record result or resolution"
                            disabled={busy}
                          />
                        </label>
                        <label>
                          Staff Comment
                          <input
                            type="text"
                            value={taskReplies[task.id] ?? ""}
                            onChange={(e) =>
                              setTaskReplies((prev) => ({
                                ...prev,
                                [task.id]: e.target.value,
                              }))
                            }
                            placeholder="Add note to thread"
                            disabled={busy}
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          const res = await exec(
                            "resolve_task",
                            {
                              id: task.id,
                              ...(taskOutcomes[task.id] !== undefined
                                ? { outcome: taskOutcomes[task.id] }
                                : {}),
                              ...(taskReplies[task.id]?.trim()
                                ? { feedback: taskReplies[task.id].trim() }
                                : {}),
                            },
                            "Task updated.",
                          );
                          if (res) {
                            setTaskReplies((p) => ({ ...p, [task.id]: "" }));
                          }
                        }}
                      >
                        Save Update
                      </button>
                    </div>
                  </details>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 5. Approved Work & Published Client Reports */}
      <section className="panel space-y-4">
        <h3>Approved Work (Visible to Assigned Team)</h3>
        <div className="row">
          <span
            className={badgeClass(
              campaign.audienceApproved ? "green" : "neutral",
            )}
          >
            Audience: {campaign.audienceApproved ? "Approved" : "Pending"}
          </span>
          <span
            className={badgeClass(campaign.termsApproved ? "green" : "neutral")}
          >
            Terms: {campaign.termsApproved ? "Approved" : "Pending"}
          </span>
          <span
            className={badgeClass(campaign.copyApproved ? "green" : "neutral")}
          >
            Campaign Copy: {campaign.copyApproved ? "Approved" : "Pending"}
          </span>
          <span className={badgeClass("neutral")}>
            Approved Targets:{" "}
            {deliveryState?.approvedWork.approvedTargets.length ??
              campaign.targets.filter(
                (t) => t.review === "Approved" || t.review === "Contacted",
              ).length}
          </span>
          <span className={badgeClass("neutral")}>
            Client-Approved Drafts:{" "}
            {deliveryState?.approvedWork.approvedMessages.length ?? 0}
          </span>
          <span className={badgeClass("neutral")}>
            Approved Proposals:{" "}
            {deliveryState?.approvedWork.approvedProposals.length ?? 0}
          </span>
        </div>

        {deliveryState &&
          deliveryState.approvedWork.approvedTargets.length > 0 && (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>Approved Target</th>
                    <th>Stage</th>
                    <th>Next Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveryState.approvedWork.approvedTargets.map((t) => (
                    <tr key={t.id}>
                      <td className="font-medium">{t.company}</td>
                      <td>
                        <span className={badgeClass("green")}>{t.review}</span>
                      </td>
                      <td className="text-xs">{t.next || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        <hr className="border-[#DCD9CF]" />

        <div>
          <h3>Published Client Reports</h3>
          <p className="muted">
            Only reports with status <code>published</code> are projected to the
            client portal. Draft reports remain internal.
          </p>
        </div>

        <form onSubmit={handlePublishReport} className="space-y-3">
          <div className="fields">
            <label>
              Report Title
              <input
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder="e.g. Weekly GTM Progress — Week 4"
                required
                disabled={busy}
              />
            </label>
            <label>
              Visibility
              <select
                value={reportStatus}
                onChange={(e) =>
                  setReportStatus(e.target.value as "published" | "draft")
                }
                disabled={busy}
              >
                <option value="published">Published (visible on portal)</option>
                <option value="draft">Draft (staff only)</option>
              </select>
            </label>
          </div>
          <label>
            Safe Client Report Text
            <textarea
              rows={4}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Write client-safe results, completed milestones, and next priorities. Do not include internal costs or unverified data."
              required
              disabled={busy}
            />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              {editingReportId ? "Update Report" : "Save Report"}
            </button>
            {editingReportId && (
              <button
                type="button"
                onClick={() => {
                  setEditingReportId(null);
                  setReportTitle("");
                  setReportText("");
                  setReportStatus("published");
                }}
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>

        <div className="space-y-2">
          {reports.length === 0 ? (
            <p className="muted text-sm">No client reports yet.</p>
          ) : (
            reports.map((rep) => {
              const feedback = readFeedback(rep.data);
              return (
                <div
                  key={rep.id}
                  className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-3"
                >
                  <div className="row justify-between">
                    <div className="row">
                      <strong>{rep.title}</strong>
                      <span
                        className={badgeClass(
                          rep.status === "published" ? "green" : "neutral",
                        )}
                      >
                        {rep.status}
                      </span>
                      <span className="muted text-xs">
                        Updated {formatDate(rep.updatedAt)}
                      </span>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEditReport(rep)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void exec(
                            "publish_report",
                            {
                              id: rep.id,
                              title: rep.title,
                              text: readString(rep.data, "text"),
                              status:
                                rep.status === "published"
                                  ? "draft"
                                  : "published",
                            },
                            rep.status === "published"
                              ? "Report unpublished (moved to draft)."
                              : "Report published to client portal.",
                          )
                        }
                      >
                        {rep.status === "published" ? "Unpublish" : "Publish"}
                      </button>
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-xs text-[#555E5B]">
                    {readString(rep.data, "text").slice(0, 400)}
                  </p>
                  {feedback.length > 0 && (
                    <div className="space-y-1 border-t border-[#DCD9CF]/70 pt-2">
                      <span className="muted text-xs font-medium">
                        Client Feedback ({feedback.length})
                      </span>
                      {feedback.map((entry, idx) => (
                        <div key={`${entry.at}-${idx}`} className="text-xs">
                          <span className="font-semibold">
                            [{entry.role}] {entry.by}:
                          </span>{" "}
                          {entry.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 6. Durable Audit Log */}
      <section className="panel space-y-3">
        <details>
          <summary>
            Durable Delivery &amp; Portal Audit Trail (
            {deliveryState?.audit.length ?? 0} recent events)
          </summary>
          <div className="mt-3 overflow-x-auto">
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
                {deliveryState?.audit.length ? (
                  deliveryState.audit.map((entry) => (
                    <tr key={entry.id}>
                      <td className="text-xs">{formatDate(entry.createdAt)}</td>
                      <td className="text-xs">
                        <span className={badgeClass("neutral")}>
                          {entry.actorType}
                        </span>{" "}
                        {entry.actor}
                      </td>
                      <td className="font-mono text-xs">{entry.action}</td>
                      <td className="text-xs">{entry.summary}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      No audit events recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </div>
  );
}
